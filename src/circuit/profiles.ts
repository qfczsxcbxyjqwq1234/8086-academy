import { memoryBoard } from './board.ts';
import { busReference } from './parts.ts';
import { pins8086 } from '../diagrams/pins8086.ts';
import type { Circuit, Endpoint, Instance, Net, Part, PinDefinition, PinDirection, Source } from './model.ts';

export type HardwareKind = 'min' | 'max' | 'ppi' | 'timer' | 'combined';
export type HardwareSelection = { id: string; name: string; kind: HardwareKind; base: number; switches: number };
export const hardwareProfiles: HardwareSelection[] = [
  { id: 'min', kind: 'min', name: '8086 最小模式 · 双 SRAM', base: 0x300, switches: 0xa5 },
  { id: 'max', kind: 'max', name: '8086 最大模式 · 8288 + 双 SRAM', base: 0x300, switches: 0xa5 },
  { id: 'ppi', kind: 'ppi', name: '8086 + 8255A · Mode 0', base: 0x300, switches: 0xa5 },
  { id: 'timer', kind: 'timer', name: '8086 + 8253 · 规划', base: 0x40, switches: 0 },
  { id: 'combined', kind: 'combined', name: '多外设实验板 · 规划', base: 0x300, switches: 0 },
];
export const executableProfile = (kind: HardwareKind) => kind === 'min' || kind === 'max' || kind === 'ppi';
export const validPpiBase = (base: number) => Number.isInteger(base) && base >= 0 && base <= 0xfff8 && (base & 7) === 0;
export const ppiPorts = (base: number) => [base, base + 2, base + 4, base + 6];

const refDoc = (title: string, url: string, location: string): Source => ({ title, url, location });
const intelMax = refDoc('Intel 8086 Family User’s Manual (1979)', 'https://www.inf.pucrs.br/~calazans/undergrad/orgcomp_EC/mat_microproc/intel-8086_family_Users_Manual.pdf#page=153', '表 4-1、图 4-14 至 4-15');
const controllerDoc = refDoc('Fujitsu MBL8288 器件手册', 'https://datasheet4u.com/pdf/1320992/MBL8288.pdf#page=1', '图 2 与引脚说明；对照 Intel 8288 系统图');
const ppiDoc = refDoc('Intel 8255A Peripheral Design Handbook', 'https://bitsavers.trailing-edge.com/components/intel/_dataBooks/1979_Intel_Peripheral_Design_Handbook.pdf#page=57', '8255A 引脚配置与 Mode 0 / BSR');
const cmpDoc = refDoc('TI CD74HCT688 数据表', 'https://www.ti.com/lit/ds/symlink/cd74hct688.pdf', 'DIP-20 与比较器真值表');
const inverterDoc = refDoc('TI SN74HCT04 数据表', 'https://www.ti.com/lit/ds/symlink/sn74hct04.pdf#page=3', 'DIP-14 引脚');
const rows = (n: number) => Array.from({length: n}, (_, i) => i);
const end = (ref: string, pin: number): Endpoint => ({ ref, pin });

function makePart(model: string, names: string[], source: Source, direction: (name: string) => PinDirection): Part {
  const pins: PinDefinition[] = names.map((name,i) => ({ number: i + 1, name, direction: direction(name),
    polarity: name.endsWith('#') ? 'low' : name === 'DEN' || name === 'ALE' ? 'high' : 'level',
    description: name === 'VCC' ? '+5 V' : name === 'GND' ? '0 V' :
      name.includes('#') ? name + ' · 低有效' : name + ' · ' + model,
  }));
  return { model, pinCount: pins.length, package: 'DIP-' + pins.length, source, pins };
}
const power = (name: string) => ['VCC', 'GND'].includes(name);
const cpuMax: Part = { ...memoryBoard.instances[0].part, model: 'Intel 8086 · MAX', source: intelMax,
  pins: pins8086.map(({number, max}) => ({
    number, name: max.name, direction: max.direction, description: max.description,
    polarity: max.activeLow ? 'low' : ['READY', 'RESET'].includes(max.name) ? 'high' : 'level',
  })),
};
const intel8288 = makePart('Intel 8288', ['IOB','CLK','S1#','DT/R','ALE','AEN#','MRDC#','AMWC#','MWTC#','GND',
  'IOWC#','AIOWC#','IORC#','INTA#','CEN','DEN','MCE/PDEN','S2#','S0#','VCC'], controllerDoc,
  name => power(name) ? 'power' : ['IOB','CLK','S1#','AEN#','CEN','S2#','S0#'].includes(name) ? 'input' : 'output');
const inverter = makePart('SN74HCT04', ['1A','1Y','2A','2Y','3A','3Y','GND','4Y','4A','5Y','5A','6Y','6A','VCC'],
  inverterDoc, name => power(name) ? 'power' : name.endsWith('A') ? 'input' : 'output');
const comparator = makePart('CD74HCT688', ['OE#','P0','Q0','P1','Q1','P2','Q2','P3','Q3','GND',
  'P4','Q4','P5','Q5','P6','Q6','P7','Q7','EQ#','VCC'], cmpDoc,
  name => power(name) ? 'power' : name === 'EQ#' ? 'output' : 'input');
const ppi = makePart('Intel 8255A', ['PA3','PA2','PA1','PA0','RD#','CS#','GND','A1','A0','PC7','PC6','PC5','PC4',
  'PC0','PC1','PC2','PC3','PB0','PB1','PB2','PB3','PB4','PB5','PB6','PB7','VCC',
  'D7','D6','D5','D4','D3','D2','D1','D0','RESET','WR#','PA7','PA6','PA5','PA4'], ppiDoc,
  name => power(name) ? 'power' : /^(P[ABC]|D)/.test(name) ? 'bidirectional' : 'input');

const control = (id: string, name: string, terminals: Endpoint[], source: Source, external?: string): Net => ({
  id, name, kind: 'control', terminals, polarity: name.endsWith('#') ? 'low' : 'level', width: 1, source, direction: 'one-way', external,
});
export function makeMaximum(): Circuit {
  const instances: Instance[] = [{ ...memoryBoard.instances[0], part: cpuMax, role: '最大模式 · 8288 命令' },
    ...memoryBoard.instances.slice(1), { ref: 'U20', part: intel8288, role: 'S2#–S0# 状态译码' },
    { ref: 'U21', part: inverter, role: 'DEN → DEN#，驱动 8286' }];
  const nets = memoryBoard.nets.filter(item => item.id !== 'MIO').map(item => {
    const keep = item.terminals.filter(e => e.ref !== 'U1');
    switch (item.id) {
      case 'ALE': return { ...item, terminals: [end('U20',5), ...keep], source: intelMax };
      case 'DTR': return { ...item, terminals: [end('U20',4), ...keep], source: intelMax };
      case 'DEN': return { ...item, terminals: [end('U21',2), ...keep], source: inverterDoc };
      case 'RD': return control('MRDC', 'MRDC#', [end('U20',7), ...keep], intelMax);
      case 'WR': return control('MWTC', 'MWTC#', [end('U20',9), ...keep], intelMax);
      case 'CLK': return { ...item, terminals: [...item.terminals, end('U20',2)] };
      case 'VCC': return { ...item, terminals: [...item.terminals.filter(e => e.ref !== 'U1' || e.pin !== 33),
        end('U8',6), end('U20',15), end('U20',20), end('U21',14)] };
      case 'GND': return { ...item, terminals: [...item.terminals.filter(e => e.ref !== 'U1' || e.pin !== 31),
        end('U1',33), end('U20',1), end('U20',6), end('U20',10), ...[3,5,7,9,11,13].map(pin => end('U21',pin))] };
      default: return item;
    }
  });
  nets.push(...[19,3,18].map((pin,i) => control('S'+i,'S'+i+'#',[end('U1',26+i),end('U20',pin)],intelMax)),
    control('DEN_HIGH','DEN',[end('U20',16),end('U21',1)],controllerDoc),
    ...[30,31].map((pin,i) => ({ ...control('RQGT'+i, 'RQ/GT'+(1-i)+'#', [end('U1',pin)],intelMax,'上拉保持无请求 · 单主控板'),
      direction:'two-way' as const })));
  const opens = (ref: string, pins: number[], reason: string) => pins.map(pin => ({ endpoint: end(ref, pin), reason }));
  return { ...memoryBoard, title: '8086 最大模式 · 8288 / 双 SRAM', instances, nets,
    noConnects: [...memoryBoard.noConnects.filter(item => item.endpoint.ref !== 'U1'),
      ...opens('U1',[24,25,29,32],'最大模式单主控板未接队列监视、锁定观察端及 CPU 局部 RD#。'),
      ...opens('U20',[8,11,12,13,14,17],'当前板为独立 SRAM 系统，此命令或级联输出未连接。'),
      ...opens('U21',[4,6,8,10,12],'未使用的反相器，其输入已下拉。')],
  };
}

export function makePpi(base: number): Circuit {
  if (!validPpiBase(base)) throw new Error('8255A 基址需按 8 对齐');
  const instances: Instance[] = [...memoryBoard.instances,
    { ref:'U12', part:ppi, role:'Mode 0 · PA LED / PB 开关 / PC' },
    { ref:'U13', part:comparator, role:'A9–A3、A0、I/O 资格比较' },
    { ref:'U14', part:comparator, role:'A15–A10 · 完整端口译码' }];
  const added = new Map<string, Endpoint[]>();
  const append = (id: string, ...items: Endpoint[]) => added.set(id,[...(added.get(id) ?? []), ...items]);
  const pairs = [2,4,6,8,11,13,15,17];
  for (const [ref, addressBits] of [['U13',[0,3,4,5,6,7,8,9]],['U14',[10,11,12,13,14,15,-1,-1]]] as const) {
    addressBits.forEach((bit,i) => {
      append(bit < 0 ? 'GND' : 'LA' + bit, end(ref,pairs[i]));
      append(bit > 0 && ((base >> bit)&1) ? 'VCC' : 'GND', end(ref,pairs[i]+1));
    });
    append('VCC',end(ref,20)); append('GND',end(ref,10));
  }
  rows(8).forEach(bit => append('D'+bit,end('U12',34-bit)));
  append('MIO',end('U13',1)); append('RD',end('U12',5)); append('WR',end('U12',36));
  append('LA1',end('U12',9)); append('LA2',end('U12',8));
  append('RESET',end('U12',35)); append('VCC',end('U12',26)); append('GND',end('U12',7));
  const nets: Net[] = memoryBoard.nets.map(net => added.has(net.id) ? {
    ...net, polarity: net.id === 'MIO' ? 'level' : net.polarity,
    terminals: [...net.terminals,...added.get(net.id)!],
  } : net);
  nets.push(control('PPI_MATCH','PPI_MATCH#',[end('U13',19),end('U14',1)],cmpDoc),
    control('PPI_CS','PPI_CS#',[end('U14',19),end('U12',6)],cmpDoc));
  for (const terminal of ppi.pins.filter(pin => /^P[ABC]/.test(pin.name))) {
    const usage = terminal.name.startsWith('PA') ? '板外逻辑 LED 观察端，实际 LED 需驱动和限流' :
      terminal.name.startsWith('PB') ? '板外开关数字输入' : '板外端口观察端，未接负载，由模型给定输入电平';
    nets.push({...control(terminal.name, terminal.name, [end('U12',terminal.number)], ppiDoc, usage), direction:'two-way'});
  }
  return {...memoryBoard,title:'8086 + Intel 8255A · 低字节 I/O',instances,nets};
}
export const maximumBoard = makeMaximum();
export function activeCircuit(profile: HardwareSelection) {
  return profile.kind === 'max' ? maximumBoard : profile.kind === 'ppi' ? makePpi(profile.base) : memoryBoard;
}
export { busReference };
