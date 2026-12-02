import test from 'node:test';
import assert from 'node:assert/strict';
import { available, SessionAdapter, unavailable, type EmulatorBackend, type Registers } from '../src/emulator/adapter.ts';

function backend(): EmulatorBackend {
  const registers = { ax: 0, bx: 0, cx: 0, dx: 0, si: 0, di: 0, bp: 0, sp: 0, cs: 0, ds: 0, es: 0, ss: 0, ip: 0 };
  return {
    eventSupport: { memory: false, port: false, interrupt: false, bus: false },
    reset() { registers.ip = 0; },
    load(program) { registers.ip = program.entry.ip; },
    step() { registers.ip++; return { halted: false, events: [] }; },
    registers: () => available(registers as Registers),
    flags: () => unavailable('No FLAGS in this test backend'),
    stack: () => unavailable('No stack in this test backend'),
    memory: () => unavailable('No RAM in this test backend'),
  };
}
const executable = { bytes: new Uint8Array([0x90]), entry: { cs: 0, ip: 0x100 } };

test('unsupported capabilities are explicit and instruction snapshots are detached', async () => {
  const adapter = new SessionAdapter(backend());
  assert.equal((await adapter.assemble('nop')).supported, false);
  adapter.load(executable);
  adapter.step();
  const [event] = adapter.getExecutionEvents().events;
  assert.equal(event.type, 'instruction');
  if (event.type !== 'instruction') throw new Error('Missing instruction event');
  assert.equal(event.before.ip, 0x100);
  assert.equal(event.after.ip, 0x101);
  assert.equal(event.beforeFlags.supported, false);
  assert.equal(adapter.getMemory(0, 1).supported, false);
  assert.equal(adapter.getStack().supported, false);
  assert.equal(adapter.eventSupport.bus, false);
});

test('pause cancels an in-flight run and reset invalidates its events', async () => {
  const adapter = new SessionAdapter(backend());
  adapter.load(executable);
  const running = adapter.run({ maxSteps: 100, batchSize: 1 });
  adapter.pause();
  assert.equal((await running).status, 'paused');
  assert.equal(adapter.getExecutionState().steps, 1);
  const { cursor } = adapter.getExecutionEvents();
  adapter.reset();
  assert.equal(adapter.getExecutionEvents(cursor).gap, true);
  assert.equal(adapter.getExecutionEvents().events.length, 0);
  assert.equal((await adapter.run({ maxSteps: 3 })).steps, 3);
});

test('bounded timeline reports a gap for older cursors', () => {
  const adapter = new SessionAdapter(backend(), undefined, 1);
  adapter.load(executable);
  const before = adapter.getExecutionEvents().cursor;
  adapter.step();
  adapter.step();
  const result = adapter.getExecutionEvents(before);
  assert.equal(result.gap, true);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].step, 2);
});
