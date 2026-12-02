import assert from 'node:assert/strict';
import test from 'node:test';
import { boardIndex, decodeBank, memoryBoard, validateMemoryBoard } from '../src/circuit/board.ts';
import { makeFrames, type MemoryRead } from '../src/circuit/experiment.ts';
import { buildSymbols, defaultLayout, indexAnchors } from '../src/circuit/layout.ts';
import { endpointKey, validateCircuit } from '../src/circuit/model.ts';

test('all 11 DIP instances and 74 single-bit electrical nets pass board and generic ERC', () => {
  assert.equal(memoryBoard.instances.length, 11);
  assert.equal(memoryBoard.nets.length, 74);
  assert.deepEqual(validateCircuit(memoryBoard), []);
  assert.deepEqual(validateMemoryBoard(memoryBoard), []);
  for (const bus of memoryBoard.buses) assert.equal(bus.width, bus.bits.length);
  assert.equal(boardIndex.instances.get('U2')?.part.pins[14].name, 'TNK');
  assert.deepEqual(boardIndex.nets.get('AD0')?.terminals.map(endpointKey), ['U1:16', 'U3:1', 'U6:1']);
  assert.deepEqual(boardIndex.nets.get('LA0')?.terminals.map(endpointKey), ['U3:19', 'U9:2']);
  assert.equal(boardIndex.nets.get('AD0')?.direction, 'two-way');
  assert.equal(boardIndex.nets.get('AS16')?.direction, 'one-way');
  assert.equal(boardIndex.nets.get('BHE_CPU')?.direction, 'one-way');
});

test('ERC finds missing loads, duplicate endpoints, illegal pins and swapped data lines', () => {
  const board = structuredClone(memoryBoard);
  board.nets = board.nets.map(net => {
    if (net.id === 'AD0') return { ...net, terminals: [...net.terminals, net.terminals[0], { ref: 'U6', pin: 99 }] };
    if (net.id === 'LA0') return { ...net, terminals: [net.terminals[0]] };
    if (net.id === 'D0') return { ...net, terminals: [net.terminals[0], { ref: 'U11', pin: 11 }] };
    return net;
  });
  const report = validateCircuit(board).join('\n');
  assert.match(report, /U1:16 重复连接/);
  assert.match(report, /不存在的引脚 U6:99/);
  assert.match(report, /U9:2 悬空/);
  assert.match(report, /U11:11 重复连接/);
  assert.ok(validateMemoryBoard(board).some(error => error.startsWith('D0 ')));
});

test('decoder distinguishes byte lanes, aligned word, other regions and port cycles', () => {
  assert.deepEqual(decodeBank(0x10030, 1), { a0: 0, bhe: 1, low: 0, high: 1, memsel: 0, row: 0x18 });
  assert.deepEqual(decodeBank(0x10031, 0), { a0: 1, bhe: 0, low: 1, high: 0, memsel: 0, row: 0x18 });
  assert.equal(decodeBank(0x10030, 0).high, 0);
  assert.equal(decodeBank(0x11fff, 1).low, 1);
  for (const [address, memory] of [[0x20030, true], [0x90030, true], [0x10030, false]] as const) {
    const bank = decodeBank(address, 0, memory);
    assert.deepEqual([bank.memsel, bank.low, bank.high], [1, 1, 1]);
  }
});

test('moving symbols recomputes their pin endpoints and preserves electrical connectivity', () => {
  const original = indexAnchors(buildSymbols(memoryBoard.instances, defaultLayout));
  const shifted = indexAnchors(buildSymbols(memoryBoard.instances, { ...defaultLayout, U3: { x: 700, y: 115 } }));
  assert.notEqual(original.get('U3:1')?.x, shifted.get('U3:1')?.x);
  assert.equal(original.get('U1:16')?.x, shifted.get('U1:16')?.x);
  assert.equal(boardIndex.byPin.get('U3:1'), boardIndex.byPin.get('U1:16'));
});

test('teaching phases derive the correct byte lane and never fabricate an unused data byte', () => {
  for (const odd of [false, true]) {
    const address = odd ? 0x10031 : 0x10030;
    const value = odd ? 0xa5 : 0x5a;
    const regs = { cs: 0x1000, ip: 0x100, ds: 0x1000, bx: address & 0xffff, ax: 0x1200, al: 0, flags: 2 };
    const fixture: MemoryRead = { engine: 'test fixture', bytes: [0x8a, 0x07], before: regs,
      after: { ...regs, ip: 0x102, ax: 0x1200 + value, al: value }, address, value, ram: [[address, value]],
      capture: (['T1', 'T2', 'T3', 'T4'] as const).map((phase, tick) => ({
        phase, tick, address, busState: 'MEMR', dataBus: odd ? value << 8 : value,
        highByteEnabled: odd, memoryReadCommandLow: tick === 2,
      })) };
    const [t1, t2, t3, t4] = makeFrames(fixture);
    assert.equal(t1.signals.ALE, '0 → 1 → 0');
    assert.equal(t2.signals.DEN, '1 → 0');
    assert.equal(t3.signals[odd ? 'CS_HI' : 'CS_LO'], '0');
    assert.equal(t3.signals[odd ? 'CS_LO' : 'CS_HI'], '1');
    assert.equal(t3.signals[odd ? 'D0' : 'D8'], 'Z · SRAM 未驱动');
    assert.equal(t3.active.has(odd ? 'AD8' : 'AD0'), true);
    assert.equal(t3.active.has(odd ? 'D0' : 'D8'), false);
    assert.equal(t4.signals.RD, '0 → 1');
    assert.equal(t4.signals[odd ? 'CS_HI' : 'CS_LO'], '0');
    assert.throws(() => makeFrames({ ...fixture, capture: [] }));
  }
});
