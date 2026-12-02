import { endpointKey, indexCircuit, type Bus, type Circuit, type Endpoint, type Instance, type Kind, type Net, type NoConnect, type Polarity, type Source } from './model.ts';
import { busReference, decoder, intel8086, intel8282, intel8284, intel8286, laneReference, orGates, sram } from './parts.ts';

const instances: Instance[] = [
  { ref: 'U1', part: intel8086, role: '最小模式 CPU' },
  { ref: 'U2', part: intel8284, role: '时钟、复位、就绪' },
  { ref: 'U3', part: intel8282, role: 'AD0–AD7 地址锁存' },
  { ref: 'U4', part: intel8282, role: 'AD8–AD15 地址锁存' },
  { ref: 'U5', part: intel8282, role: '高位地址、BHE# 锁存' },
  { ref: 'U6', part: intel8286, role: '低 8 位数据缓冲' },
  { ref: 'U7', part: intel8286, role: '高 8 位数据缓冲' },
  { ref: 'U8', part: decoder, role: '10000h–1FFFFh 地址译码' },
  { ref: 'U9', part: orGates, role: '高低字节片选合成' },
  { ref: 'U10', part: sram, role: '低字节 SRAM · 偶地址' },
  { ref: 'U11', part: sram, role: '高字节 SRAM · 奇地址' },
];
const partByRef = new Map(instances.map(instance => [instance.ref, instance.part]));

function end(ref: string, name: string): Endpoint {
  const pin = partByRef.get(ref)?.pins.find(candidate => candidate.name === name);
  if (!pin) throw new Error(`Unknown board terminal ${ref}.${name}`);
  return { ref, pin: pin.number };
}
const at = (ref: string, pin: number): Endpoint => ({ ref, pin });
const net = (id: string, name: string, kind: Kind, terminals: Endpoint[],
  polarity: Polarity = 'level', source: Source = busReference, external?: string): Net => ({
  id, name, kind, terminals, width: 1, polarity, source, external,
  direction: kind === 'power' ? 'supply' : terminals.some(({ ref, pin }) =>
    partByRef.get(ref)?.pins.find(terminal => terminal.number === pin)?.direction === 'bidirectional') ? 'two-way' : 'one-way',
});
const bus = (id: string, name: string, kind: Kind, list: Net[]): Bus => ({
  id, name, kind, bits: list.map(item => item.id), width: list.length,
});
const series = (count: number, fn: (index: number) => Net) => Array.from({ length: count }, (_, i) => fn(i));
const local = series(16, bit => net(`AD${bit}`, `AD${bit}`, 'mux', [
  end('U1', `AD${bit}`), end(bit < 8 ? 'U3' : 'U4', `DI${bit % 8}`), end(bit < 8 ? 'U6' : 'U7', `A${bit % 8}`),
]));
const statusAddress = series(4, bit => {
  const name = `A${bit + 16}/S${bit + 3}`;
  return net(`AS${bit + 16}`, name, 'mux', [end('U1', name), end('U5', `DI${bit}`)]);
});
const address = series(20, bit => {
  const latch = end(bit < 8 ? 'U3' : bit < 16 ? 'U4' : 'U5', `DO${bit % 8}`);
  const loads = bit === 0 ? [end('U9', '1B')] :
    bit <= 15 ? [end('U10', `A${bit - 1}`), end('U11', `A${bit - 1}`)] :
      [end('U8', ['A', 'B', 'C', 'G2A#'][bit - 16])];
  return net(`LA${bit}`, `LA${bit}`, 'address', [latch, ...loads], 'level', bit === 0 ? laneReference : busReference);
});
const data = series(16, bit => net(`D${bit}`, `D${bit}`, 'data', [
  end(bit < 8 ? 'U6' : 'U7', `B${bit % 8}`), end(bit < 8 ? 'U10' : 'U11', `I/O${bit % 8}`),
], 'level', laneReference));

const control: Net[] = [
  net('BHE_CPU', 'BHE#/S7', 'mux', [end('U1', 'BHE#/S7'), end('U5', 'DI4')], 'low', laneReference),
  net('LBHE', 'LBHE#', 'address', [end('U5', 'DO4'), end('U9', '2B')], 'low', laneReference),
  net('ALE', 'ALE', 'control', [end('U1', 'ALE'), ...['U3', 'U4', 'U5'].map(ref => end(ref, 'STB'))], 'high'),
  net('RD', 'RD#', 'control', [end('U1', 'RD#'), end('U10', 'OE#'), end('U11', 'OE#')], 'low'),
  net('WR', 'WR#', 'control', [end('U1', 'WR#'), end('U10', 'WE#'), end('U11', 'WE#')], 'low'),
  net('MIO', 'M/IO', 'control', [end('U1', 'M/IO'), end('U8', 'G1')], 'high'),
  net('DEN', 'DEN#', 'control', [end('U1', 'DEN#'), ...['U6', 'U7'].map(ref => end(ref, 'OE#'))], 'low'),
  net('DTR', 'DT/R', 'control', [end('U1', 'DT/R'), ...['U6', 'U7'].map(ref => end(ref, 'T'))]),
  net('MEMSEL', 'MEMSEL#', 'control', [end('U8', 'Y1#'), end('U9', '1A'), end('U9', '2A')], 'low', decoder.source),
  net('CS_LO', 'CS_LO#', 'control', [end('U9', '1Y'), end('U10', 'CS#')], 'low', orGates.source),
  net('CS_HI', 'CS_HI#', 'control', [end('U9', '2Y'), end('U11', 'CS#')], 'low', orGates.source),
  ...['CLK', 'READY', 'RESET'].map(signal =>
    net(signal, signal, signal === 'CLK' ? 'clock' : 'control', [end('U2', signal), end('U1', signal)],
      signal === 'CLK' ? 'level' : 'high', intel8284.source)),
  net('CLOCK_IN', 'EFI · 15 MHz', 'clock', [end('U2', 'EFI')], 'level', intel8284.source, '板外 15 MHz TTL 时钟'),
  net('RESET_IN', 'RES_IN#', 'control', [end('U2', 'RES#')], 'low', intel8284.source, '板外低有效复位输入'),
];
const VCC = net('VCC', '+5V', 'power', [
  ...instances.map(item => end(item.ref, 'VCC')),
  end('U1', 'MN/MX'), end('U2', 'F/C'), end('U2', 'RDY1'), end('U2', 'AEN2#'),
], 'level', busReference, '稳压 +5 V');
const ground = net('GND', 'GND', 'power', [
  ...instances.flatMap(({ ref, part }) => part.pins.filter(pin => pin.name === 'GND' || pin.name === 'VSS').map(pin => at(ref, pin.number))),
  ...['NMI', 'INTR', 'HOLD', 'TEST#'].map(name => end('U1', name)),
  ...['CSYNC', 'AEN1#', 'RDY2'].map(name => end('U2', name)),
  ...['U3', 'U4', 'U5'].map(ref => end(ref, 'OE#')),
  ...['DI5', 'DI6', 'DI7'].map(name => end('U5', name)),
  end('U8', 'G2B#'),
  ...['3A', '3B', '4A', '4B'].map(name => end('U9', name)),
], 'level', busReference, '电源地');

function open(ref: string, names: string[], reason: string): NoConnect[] {
  return names.map(name => ({ endpoint: end(ref, name), reason }));
}
const noConnects = [
  ...open('U1', ['INTA#', 'HLDA'], '实验板未接中断控制器或外部总线主控。'),
  ...open('U2', ['PCLK', 'OSC'], '实验未使用此时钟输出。'),
  ...open('U2', ['TNK', 'X1', 'X2'], '选择外部 EFI 时，晶体和泛音回路端留空。'),
  ...open('U5', ['DO5', 'DO6', 'DO7'], '高位地址与高字节使能只占该锁存器的五位。'),
  ...open('U8', ['Y0#', 'Y2#', 'Y3#', 'Y4#', 'Y5#', 'Y6#', 'Y7#'], '对应地址段未装存储器。'),
  ...open('U9', ['3Y', '4Y'], '未用门的输入固定为低，输出留空。'),
];

export const memoryBoard: Circuit = {
  title: '8086 最小模式 · 64 KiB 双存储体',
  instances,
  nets: [...local, ...statusAddress, ...address, ...data, ...control, VCC, ground],
  buses: [
    bus('ad', 'AD[15:0]', 'mux', local),
    bus('status', 'A[19:16] / S[6:3]', 'mux', statusAddress),
    bus('addr', 'LA[19:0]', 'address', address),
    bus('data', 'D[15:0]', 'data', data),
  ],
  noConnects,
};
export const boardIndex = indexCircuit(memoryBoard);

export function decodeBank(address: number, bhe: 0 | 1, memory = true) {
  const a0 = (address & 1) as 0 | 1;
  const code = (address >> 16) & 7;
  const window = memory && !(address & 0x80000) && code === 1;
  const memsel = window ? 0 : 1;
  const low = (memsel | a0) as 0 | 1;
  const high = (memsel | bhe) as 0 | 1;
  return { a0, bhe, memsel, low, high, row: (address >> 1) & 0x7fff };
}

export function validateMemoryBoard(board: Circuit) {
  const { nets, byPin } = indexCircuit(board);
  const issues: string[] = [];
  function requireNet(id: string, ends: Endpoint[]) {
    const want = ends.map(endpointKey).sort().join(',');
    const found = nets.get(id)?.terminals.map(endpointKey).sort().join(',');
    if (want !== found) issues.push(`${id} 的板级接线和规定引脚不符`);
  }
  for (let bit = 0; bit < 16; bit++) {
    requireNet(`AD${bit}`, [at('U1', bit === 15 ? 39 : 16 - bit),
      at(bit < 8 ? 'U3' : 'U4', bit % 8 + 1), at(bit < 8 ? 'U6' : 'U7', bit % 8 + 1)]);
    const sramPins = [11, 12, 13, 15, 16, 17, 18, 19];
    requireNet(`D${bit}`, [at(bit < 8 ? 'U6' : 'U7', 19 - bit % 8), at(bit < 8 ? 'U10' : 'U11', sramPins[bit % 8])]);
  }
  const ramAddress = [10, 9, 8, 7, 6, 5, 4, 3, 25, 24, 21, 23, 2, 26, 1];
  for (let bit = 1; bit <= 15; bit++) {
    requireNet(`LA${bit}`, [at(bit < 8 ? 'U3' : 'U4', 19 - bit % 8), at('U10', ramAddress[bit - 1]), at('U11', ramAddress[bit - 1])]);
  }
  requireNet('LA0', [at('U3', 19), at('U9', 2)]);
  requireNet('BHE_CPU', [at('U1', 34), at('U5', 5)]);
  requireNet('LBHE', [at('U5', 15), at('U9', 5)]);
  requireNet('MEMSEL', [at('U8', 14), at('U9', 1), at('U9', 4)]);
  requireNet('CS_LO', [at('U9', 3), at('U10', 20)]);
  requireNet('CS_HI', [at('U9', 6), at('U11', 20)]);
  requireNet('RD', [at('U1', 32), at('U10', 22), at('U11', 22)]);
  requireNet('WR', [at('U1', 29), at('U10', 27), at('U11', 27)]);
  requireNet('MIO', [at('U1', 28), at('U8', 6)]);
  requireNet('ALE', [at('U1', 25), at('U3', 11), at('U4', 11), at('U5', 11)]);
  requireNet('DEN', [at('U1', 26), at('U6', 9), at('U7', 9)]);
  requireNet('DTR', [at('U1', 27), at('U6', 11), at('U7', 11)]);
  requireNet('CLK', [at('U2', 8), at('U1', 19)]);
  requireNet('RESET', [at('U2', 10), at('U1', 21)]);
  requireNet('READY', [at('U2', 5), at('U1', 22)]);
  requireNet('CLOCK_IN', [at('U2', 14)]);
  requireNet('RESET_IN', [at('U2', 11)]);
  for (const [id, ends] of [
    ['VCC', [at('U1', 33), at('U2', 13), at('U2', 4), at('U2', 7)]],
    ['GND', [at('U1', 17), at('U1', 18), at('U1', 23), at('U1', 31), at('U2', 1), at('U2', 3), at('U2', 6),
      at('U3', 9), at('U4', 9), at('U5', 9), at('U5', 6), at('U5', 7), at('U5', 8), at('U8', 5),
      at('U9', 9), at('U9', 10), at('U9', 12), at('U9', 13)]],
  ] as const) for (const endpoint of ends) {
    const key = endpointKey(endpoint);
    if (byPin.get(key)?.id !== id) issues.push(`${key} 的固定电平应接 ${id}`);
  }
  for (let bit = 0; bit < 4; bit++) {
    requireNet(`AS${16 + bit}`, [at('U1', 38 - bit), at('U5', bit + 1)]);
    requireNet(`LA${16 + bit}`, [at('U5', 19 - bit), at('U8', bit + 1)]);
  }
  return issues;
}
