export type PinDirection = 'input' | 'output' | 'bidirectional' | 'power' | 'analog' | 'nc';
export type Polarity = 'low' | 'high' | 'level';
export type Kind = 'mux' | 'address' | 'data' | 'control' | 'clock' | 'power';

export interface Source {
  title: string;
  location: string;
  url: string;
}

export interface PinDefinition {
  number: number;
  name: string;
  direction: PinDirection;
  polarity: Polarity;
  description: string;
}

export interface Part {
  model: string;
  package: string;
  pinCount: number;
  pins: readonly PinDefinition[];
  source: Source;
}

export interface Instance {
  ref: string;
  part: Part;
  role: string;
}

export interface Endpoint {
  ref: string;
  pin: number;
}

export interface Net {
  id: string;
  name: string;
  kind: Kind;
  direction: 'one-way' | 'two-way' | 'supply';
  polarity: Polarity;
  width: 1;
  terminals: readonly Endpoint[];
  source: Source;
  external?: string;
}

export interface Bus {
  id: string;
  name: string;
  kind: Kind;
  width: number;
  bits: readonly string[];
}

export interface NoConnect {
  endpoint: Endpoint;
  reason: string;
}

export interface Circuit {
  title: string;
  instances: readonly Instance[];
  nets: readonly Net[];
  buses: readonly Bus[];
  noConnects: readonly NoConnect[];
}

export const endpointKey = ({ ref, pin }: Endpoint) => `${ref}:${pin}`;

export function indexCircuit(board: Circuit) {
  return {
    instances: new Map(board.instances.map(item => [item.ref, item])),
    nets: new Map(board.nets.map(net => [net.id, net])),
    buses: new Map(board.buses.map(bus => [bus.id, bus])),
    byPin: new Map(board.nets.flatMap(net => net.terminals.map(end => [endpointKey(end), net] as const))),
    noConnects: new Map(board.noConnects.map(item => [endpointKey(item.endpoint), item.reason])),
  };
}

export function validateCircuit(board: Circuit): string[] {
  const problems: string[] = [];
  const { instances, nets, byPin } = indexCircuit(board);
  const seenPins = new Set<string>();
  const markedOpen = new Set<string>();
  if (instances.size !== board.instances.length) problems.push('重复器件位号');
  if (nets.size !== board.nets.length) problems.push('重复网络名称');
  const getPin = (end: Endpoint) => instances.get(end.ref)?.part.pins.find(pin => pin.number === end.pin);
  for (const instance of board.instances) {
    const numbers = new Set(instance.part.pins.map(pin => pin.number));
    if (numbers.size !== instance.part.pinCount || instance.part.pins.length !== instance.part.pinCount ||
      instance.part.pins.some(pin => !Number.isInteger(pin.number) || pin.number < 1 || pin.number > instance.part.pinCount)) {
      problems.push(`${instance.ref} 封装编号不完整或重复`);
    }
  }
  for (const net of board.nets) {
    if (!net.terminals.length || (net.terminals.length === 1 && !net.external)) problems.push(`${net.id} 缺少对端`);
    let hardDrivers = 0;
    let bidirectional = 0;
    for (const end of net.terminals) {
      const key = endpointKey(end);
      if (seenPins.has(key)) problems.push(`${key} 重复连接`);
      seenPins.add(key);
      const pin = getPin(end);
      if (!pin) { problems.push(`${net.id} 指向不存在的引脚 ${key}`); continue; }
      if (pin.direction === 'nc') problems.push(`${key} 的 NC 脚已接线`);
      if (pin.direction === 'output') hardDrivers++;
      if (pin.direction === 'bidirectional') bidirectional++;
      if (pin.direction === 'power' && (net.kind !== 'power' || net.id !== (pin.name === 'VCC' ? 'VCC' : 'GND'))) {
        problems.push(`${key} 接错电源网络`);
      }
      if (pin.polarity !== 'level' && net.polarity !== 'level' && pin.polarity !== net.polarity) {
        problems.push(`${key} 与 ${net.id} 的有效电平不一致`);
      }
    }
    if (hardDrivers > 1 || (net.kind === 'power' && (hardDrivers || bidirectional))) problems.push(`${net.id} 有输出冲突`);
    if (!hardDrivers && !bidirectional && !net.external) problems.push(`${net.id} 没有信号驱动`);
  }
  for (const { endpoint, reason } of board.noConnects) {
    const key = endpointKey(endpoint);
    const pin = getPin(endpoint);
    if (!pin || !reason || markedOpen.has(key) || byPin.has(key)) problems.push(`${key} 的开路标记无效或重复`);
    if (pin?.direction === 'input' || pin?.direction === 'power') problems.push(`${key} 的输入或电源悬空`);
    markedOpen.add(key);
  }
  for (const { ref, part } of board.instances) {
    for (const { number } of part.pins) {
      const key = endpointKey({ ref, pin: number });
      if (!seenPins.has(key) && !markedOpen.has(key)) problems.push(`${key} 悬空且未明确标记`);
    }
  }
  const usedBits = new Set<string>();
  const usedBuses = new Set<string>();
  for (const bus of board.buses) {
    if (usedBuses.has(bus.id) || bus.bits.length !== bus.width || bus.width < 1) problems.push(`${bus.id} 的位宽或编号无效`);
    usedBuses.add(bus.id);
    for (const id of bus.bits) {
      if (usedBits.has(id) || nets.get(id)?.kind !== bus.kind) problems.push(`${bus.id} 的信号 ${id} 重复或类型不符`);
      usedBits.add(id);
    }
  }
  return problems;
}
