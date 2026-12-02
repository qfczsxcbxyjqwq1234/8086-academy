import assert from 'node:assert/strict';
import test from 'node:test';
import { maximumBoard, makePpi } from '../src/circuit/profiles.ts';
import { indexCircuit } from '../src/circuit/model.ts';
import { flowPlan } from '../src/circuit/propagation.ts';
import { teachingFrame } from '../src/workbench/bus.ts';
import type { Access } from '../src/workbench/types.ts';

const write: Access = { kind: 'write', address: 0x10030, width: 1, bhe: 1, value: 0x5a,
  segment: 'Data', recorded: [], memory: [], device: null };

test('8288 ordinary writes reach SRAM in T3 while advanced writes begin in T2', () => {
  assert.deepEqual(indexCircuit(maximumBoard).nets.get('MWTC')?.terminals,
    [{ ref: 'U20', pin: 9 }, { ref: 'U10', pin: 27 }, { ref: 'U11', pin: 27 }]);
  const t2 = teachingFrame(write, 'T2', maximumBoard);
  assert.equal(t2.signals.MWTC, '1');
  assert.equal(t2.signals.AMWC, '1 → 0');
  assert.ok(!t2.active.has('MWTC'));
  assert.ok(!t2.active.has('AMWC')); // pin 8 has no load
  assert.ok(!flowPlan(maximumBoard, t2.active, write, 'T2').has('D0'));
  assert.ok(flowPlan(maximumBoard, t2.active, write, 'T2').has('AD0'));
  const t3 = teachingFrame(write, 'T3', maximumBoard);
  assert.equal(t3.signals.MWTC, '1 → 0');
  assert.ok(t3.active.has('MWTC'));
  assert.ok(flowPlan(maximumBoard, t3.active, write, 'T3').get('D0')?.some(f => f.to === 'U10'));
  assert.equal(teachingFrame(write, 'T2').signals.WR, '1 → 0');
  for (const [kind, command, advance] of [['io-write','IOWC','AIOWC'], ['write','MWTC','AMWC']] as const) {
    assert.equal(teachingFrame({ ...write, kind }, 'T2', maximumBoard).signals[command], '1');
    assert.equal(teachingFrame({ ...write, kind }, 'T2', maximumBoard).signals[advance], '1 → 0');
  }
});

test('8255A word cycle shows the responding low lane and independent chip select', () => {
  const ppi = makePpi(0x300);
  const event: Access = { ...write, kind: 'io-write', address: 0x300, width: 2, bhe: 0, value: 0x5512, device: '8255A Mode 0',
    ioLanes: [
      { port: 0x300, lane: 'low', outcome: 'handled', value: 0x12, device: '8255A Mode 0' },
      { port: 0x301, lane: 'high', outcome: 'unmapped', value: 0x55, device: null },
    ] };
  const t3 = teachingFrame(event, 'T3', ppi);
  const flow = flowPlan(ppi, t3.active, event, 'T3');
  assert.ok(flow.get('D0')?.some(f => f.to === 'U12'));
  assert.ok(!flow.has('D8'));
  assert.equal(teachingFrame(event, 'T4', ppi).signals.PPI_CS, '0 · 锁存地址和 I/O 资格保持时');
});

