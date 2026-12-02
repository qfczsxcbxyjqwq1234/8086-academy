import { phases, type Phase } from '../circuit/experiment.ts';
import { memoryBoard } from '../circuit/board.ts';
import { boardIndex } from '../circuit/board.ts';
import { indexCircuit } from '../circuit/model.ts';
import type { Circuit } from '../circuit/model.ts';
import { teachingFrame } from './bus.ts';
import { wordRegisters, type Access, type Entry, type Probe } from './types.ts';

export interface TimelineEvent {
  id: string;
  instructionId: number;
  sourceLine: number | null;
  bytes: number[];
  cs: number;
  ip: number;
  mnemonic: string;
  kind: 'instruction' | Access['kind'];
  source: 'MartyPC' | '教学时序模型';
  cycle?: number;
  phase?: Phase;
  access?: Access;
  observed?: ReturnType<typeof teachingFrame>['raw'];
  activeNets: string[];
  activeChips: string[];
  frame?: ReturnType<typeof teachingFrame>;
  affectedRegisters: string[];
  changedFlags: number;
}

function instructionInfo(entry: Entry) {
  return {
    instructionId: entry.instructionId, sourceLine: entry.line, bytes: entry.bytes,
    cs: entry.instructionCs, ip: entry.instructionIp, mnemonic: entry.instruction,
    affectedRegisters: wordRegisters.filter(name => name !== 'flags' && entry.before[name] !== entry.after[name]),
    changedFlags: entry.before.flags ^ entry.after.flags,
  };
}

const circuitIndices = new WeakMap<Circuit, ReturnType<typeof indexCircuit>>();
function circuitIndex(circuit: Circuit) {
  if (circuit === memoryBoard) return boardIndex;
  const cached = circuitIndices.get(circuit);
  if (cached) return cached;
  const index = indexCircuit(circuit);
  circuitIndices.set(circuit, index);
  return index;
}

export function accessFrame(entry: Entry, cycle: number, phase: Phase, circuit: Circuit): TimelineEvent {
  const access = entry.access[cycle];
  const frame = teachingFrame(access, phase, circuit);
  const activeNets = [...frame.active];
  const { nets } = circuitIndex(circuit);
  const activeChips = [...new Set(activeNets.flatMap(net =>
    nets.get(net)?.terminals.map(endpoint => endpoint.ref) ?? []))];
  return { ...instructionInfo(entry), affectedRegisters: [], changedFlags: 0,
    id: entry.sequence + ':' + cycle + ':' + phase, kind: access.kind, source: '教学时序模型',
    cycle, phase, access, observed: frame.raw, activeNets, activeChips, frame };
}

export function executionEvents(entry: Entry, circuit: Circuit = memoryBoard, includeFetch = true): TimelineEvent[] {
  const instruction = instructionInfo(entry);
  const cycles = entry.access.flatMap((access, cycle) =>
    includeFetch || access.kind !== 'fetch' ? phases.map(phase => accessFrame(entry, cycle, phase, circuit)) : []);
  return [...cycles, { ...instruction, id: entry.sequence + ':commit', kind: 'instruction', source: 'MartyPC', activeNets: [], activeChips: [] }];
}

export type Replay = { entry: Entry; before: Probe; after: Probe; events: TimelineEvent[]; cursor: number };

export function prepareReplay(entry: Entry, before: Probe, after: Probe, includeFetch: boolean, circuit?: Circuit): Replay {
  return { entry, before, after,
    events: executionEvents(entry, circuit, includeFetch), cursor: 0 };
}

export function nextCursor(replay: Replay, granularity: 'phase' | 'cycle') {
  if (granularity === 'phase') return replay.cursor + 1;
  const cycle = replay.events[replay.cursor]?.cycle;
  if (cycle === undefined) return replay.cursor + 1;
  const next = replay.events.findIndex((event, index) => index > replay.cursor && event.cycle !== cycle);
  return next < 0 ? replay.events.length : next;
}

// The native step has already run. Reconstruct its entry-side memory window from
// recorded write diffs when browsing a window fetched after the native step.
export function replayProbe(replay: Replay, window: Probe = replay.after): Probe {
  const memory = [...window.memory];
  const writes = replay.entry.ramWrites;
  for (let i = writes.length - 1; i >= 0; i--) {
    const byte = writes[i];
    const offset = (byte.address - window.memoryStart) & 0xfffff;
    if (offset < memory.length) memory[offset] = byte.before;
  }
  return { ...replay.before, memoryStart: window.memoryStart, memory };
}
