export type Register = 'ax' | 'bx' | 'cx' | 'dx' | 'si' | 'di' | 'bp' | 'sp' | 'cs' | 'ds' | 'es' | 'ss' | 'ip';
export type Registers = Readonly<Record<Register, number>>;
export type FlagWord = { value: number; definedMask?: number };
export type Capability<T> = { supported: true; value: T } | { supported: false; reason: string };
export const available = <T>(value: T): Capability<T> => ({ supported: true, value });
export const unavailable = (reason: string): Capability<never> => ({ supported: false, reason });

export type Address = { cs: number; ip: number };
export type Diagnostic = { line?: number; message: string };
export type Executable = {
  bytes: Uint8Array;
  entry: Address;
  sourceMap?: ReadonlyArray<{ offset: number; line: number }>;
};
export type AssemblyResult =
  | { ok: true; program: Executable; diagnostics: Diagnostic[] }
  | { ok: false; diagnostics: Diagnostic[] };
export type ExecutionEvent =
  | { type: 'instruction'; before: Registers; after: Registers; beforeFlags: Capability<FlagWord>; afterFlags: Capability<FlagWord> }
  | { type: 'memory'; access: 'read' | 'write'; address: number; width: 8 | 16; value: number }
  | { type: 'port'; access: 'read' | 'write'; port: number; width: 8 | 16; value: number }
  | { type: 'interrupt'; vector: number; origin: 'software' | 'external' | 'exception' }
  | { type: 'bus'; cycle: 'fetch' | 'memory-read' | 'memory-write' | 'io-read' | 'io-write' | 'interrupt-ack'; address: number; width?: 8 | 16; value?: number; tick?: number };
export type HardwareEvent = Exclude<ExecutionEvent, { type: 'instruction' }>;
export type RecordedEvent = ExecutionEvent & { sequence: number; step: number; session: number };
export type EventCursor = { session: number; sequence: number };
export type EventBatch = { events: RecordedEvent[]; cursor: EventCursor; gap: boolean };
export type EventSupport = Readonly<Record<HardwareEvent['type'], boolean>>;
export type EngineStep = { halted: boolean; events: HardwareEvent[] };
export type StackEntry = { offset: number; physical: number; value: number };
export type ExecutionState = { status: 'empty' | 'ready' | 'running' | 'paused' | 'halted' | 'error'; steps: number; session: number; error?: string };

export interface EmulatorBackend {
  readonly eventSupport: EventSupport;
  reset(): void;
  load(program: Executable): void;
  step(): EngineStep;
  registers(): Capability<Registers>;
  flags(): Capability<FlagWord>;
  memory(address: number, count: number): Capability<Uint8Array>;
  stack(count: number): Capability<StackEntry[]>;
}
export interface AssemblerService {
  assemble(source: string): Promise<AssemblyResult>;
}
export interface EmulatorAdapter {
  readonly eventSupport: EventSupport;
  assemble(source: string): Promise<Capability<AssemblyResult>>;
  load(program: Executable): void;
  reset(): void;
  step(): EngineStep;
  run(options?: { maxSteps?: number; batchSize?: number }): Promise<ExecutionState>;
  pause(): void;
  getRegisters(): Capability<Registers>;
  getFlags(): Capability<FlagWord>;
  getMemory(address: number, count: number): Capability<Uint8Array>;
  getStack(count?: number): Capability<StackEntry[]>;
  getExecutionState(): ExecutionState;
  getExecutionEvents(after?: EventCursor): EventBatch;
}

export class SessionAdapter implements EmulatorAdapter {
  private backend: EmulatorBackend;
  private assembler: AssemblerService | undefined;
  private retainedSteps: number;
  private loaded: Executable | undefined;
  private state: ExecutionState = { status: 'empty', steps: 0, session: 0 };
  private timeline: RecordedEvent[][] = [];
  private sequence = 0;
  private runToken = 0;

  constructor(backend: EmulatorBackend, assembler?: AssemblerService, retainedSteps = 256) {
    if (!Number.isSafeInteger(retainedSteps) || retainedSteps < 1) throw new RangeError('Invalid event history size');
    this.backend = backend;
    this.assembler = assembler;
    this.retainedSteps = retainedSteps;
  }

  get eventSupport() { return this.backend.eventSupport; }

  async assemble(source: string): Promise<Capability<AssemblyResult>> {
    return this.assembler ? available(await this.assembler.assemble(source)) : unavailable('No assembler installed for this session');
  }

  load(program: Executable) {
    this.loaded = {
      bytes: program.bytes.slice(),
      entry: { ...program.entry },
      sourceMap: program.sourceMap?.map(mapping => ({ ...mapping })),
    };
    this.reset();
  }

  reset() {
    this.runToken++;
    this.timeline = [];
    this.sequence = 0;
    this.state = { status: 'empty', steps: 0, session: this.state.session + 1 };
    try {
      this.backend.reset();
      if (this.loaded) {
        this.backend.load(this.loaded);
        this.state.status = 'ready';
      }
    } catch (error) {
      this.fail(error);
      throw error;
    }
  }

  step() {
    if (this.state.status !== 'ready' && this.state.status !== 'paused') {
      throw new Error(`Cannot step while ${this.state.status}`);
    }
    return this.advance();
  }

  async run({ maxSteps = 100_000, batchSize = 64 } = {}) {
    if (this.state.status !== 'ready' && this.state.status !== 'paused') {
      throw new Error(`Cannot run while ${this.state.status}`);
    }
    if (![maxSteps, batchSize].every(n => Number.isSafeInteger(n) && n > 0) || batchSize > 1024) {
      throw new RangeError('Invalid run budget or batch size');
    }

    const token = ++this.runToken;
    this.state.status = 'running';
    for (let i = 0; i < maxSteps && this.state.status === 'running' && this.runToken === token; i++) {
      this.advance();
      if ((i + 1) % batchSize === 0 && this.state.status === 'running') {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    }
    if (this.state.status === 'running' && this.runToken === token) this.state.status = 'paused';
    return this.getExecutionState();
  }

  pause() {
    if (this.state.status === 'running') {
      this.runToken++;
      this.state.status = 'paused';
    }
  }

  getRegisters() { return this.backend.registers(); }
  getFlags() { return this.backend.flags(); }
  getMemory(address: number, count: number) { return this.backend.memory(address, count); }
  getStack(count = 8) { return this.backend.stack(count); }
  getExecutionState() { return { ...this.state }; }

  getExecutionEvents(after?: EventCursor): EventBatch {
    const events = this.timeline.flat();
    const wrongSession = after !== undefined && after.session !== this.state.session;
    const first = events[0]?.sequence ?? this.sequence + 1;
    const gap = wrongSession || (after !== undefined && after.sequence < first - 1);
    const since = !after || gap ? 0 : after.sequence;
    return {
      events: structuredClone(events.filter(event => event.sequence > since)),
      cursor: { session: this.state.session, sequence: this.sequence },
      gap,
    };
  }

  private advance(): EngineStep {
    try {
      const before = structuredClone(this.getRegisters());
      const beforeFlags = structuredClone(this.getFlags());
      const result = this.backend.step();
      const after = this.getRegisters();
      const afterFlags = this.getFlags();
      this.state.steps++;
      if (result.halted) this.state.status = 'halted';
      const events: ExecutionEvent[] = [...result.events];
      if (before.supported && after.supported) {
        events.push({ type: 'instruction', before: before.value, after: after.value, beforeFlags, afterFlags });
      }
      this.timeline.push(structuredClone(events.map(event => ({
        ...event, sequence: ++this.sequence, step: this.state.steps, session: this.state.session,
      }))));
      if (this.timeline.length > this.retainedSteps) this.timeline.shift();
      return result;
    } catch (error) {
      this.fail(error);
      throw error;
    }
  }

  private fail(error: unknown) {
    this.state.status = 'error';
    this.state.error = error instanceof Error ? error.message : String(error);
  }
}
