import { endpointKey, type Instance, type PinDefinition } from './model.ts';

export type Point = { x: number; y: number };
export type Layout = Record<string, Point>;
type Side = 'left' | 'right';
export type Anchor = Point & { ref: string; side: Side; pin: PinDefinition };
export interface Symbol extends Point {
  instance: Instance;
  width: number;
  height: number;
  anchors: Anchor[];
}

export const defaultLayout: Layout = {
  U1: { x: 102, y: 383 }, U2: { x: 102, y: 58 },
  U3: { x: 472, y: 90 }, U4: { x: 472, y: 430 }, U5: { x: 472, y: 760 },
  U6: { x: 875, y: 426 }, U7: { x: 875, y: 766 },
  U8: { x: 875, y: 70 }, U9: { x: 1202, y: 70 },
  U10: { x: 1500, y: 378 }, U11: { x: 1500, y: 770 },
  U12: { x: 1900, y: 423 }, U13: { x: 1510, y: 62 }, U14: { x: 1900, y: 62 },
  U20: { x: 1850, y: 62 }, U21: { x: 1850, y: 445 },
};

export const boardView = { x: 0, y: 0, w: 1830, h: 1215 };
const width = 216;
const lead = 21;
const pitch = 17;
const pinSequence = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

function splitPins(instance: Instance): [PinDefinition[], PinDefinition[]] {
  const part = instance.part;
  const pick = (names: string[]) => names.flatMap(name => part.pins.filter(pin => pin.name === name));
  const sides: Partial<Record<string, string[][]>> = {
    U1: [
      ['VCC', 'GND', 'CLK', 'READY', 'RESET', 'TEST#', 'MN/MX', 'NMI', 'INTR', 'HOLD', 'HLDA', 'INTA#', 'ALE', 'DEN#', 'DT/R', 'RD#', 'WR#', 'M/IO',
        'QS0', 'QS1', 'S0#', 'S1#', 'S2#', 'LOCK#', 'RQ/GT0#', 'RQ/GT1#'],
      [...pinSequence('AD', 16), 'A16/S3', 'A17/S4', 'A18/S5', 'A19/S6', 'BHE#/S7'],
    ],
    U12: [
      [...pinSequence('D', 8), 'A0', 'A1', 'RD#', 'WR#', 'CS#', 'RESET', 'VCC', 'GND'],
      [...pinSequence('PA', 8), ...pinSequence('PB', 8), ...pinSequence('PC', 8)],
    ],
    U13: [[...pinSequence('P', 8), 'OE#', 'GND'], [...pinSequence('Q', 8), 'EQ#', 'VCC']],
    U14: [[...pinSequence('P', 8), 'OE#', 'GND'], [...pinSequence('Q', 8), 'EQ#', 'VCC']],
    U2: [
      ['VCC', 'GND', 'EFI', 'F/C', 'CSYNC', 'RES#', 'AEN1#', 'RDY1', 'AEN2#', 'RDY2'],
      ['CLK', 'READY', 'RESET', 'PCLK', 'OSC', 'X1', 'X2', 'TNK'],
    ],
  };
  const selected = sides[instance.ref] ?? (
    part.model.endsWith('8282') ? [[...pinSequence('DI', 8), 'STB', 'OE#', 'GND'], [...pinSequence('DO', 8), 'VCC']] :
    part.model.endsWith('8286') ? [[...pinSequence('A', 8), 'OE#', 'T', 'GND'], [...pinSequence('B', 8), 'VCC']] :
    part.model.startsWith('HM') ? [[...pinSequence('A', 15), 'CS#', 'OE#', 'WE#'], [...pinSequence('I/O', 8), 'VCC', 'VSS']] :
    part.model.includes('138') ? [['A', 'B', 'C', 'G1', 'G2A#', 'G2B#', 'VCC', 'GND'], Array.from({ length: 8 }, (_, i) => `Y${i}#`)] :
    part.model.includes('32') ? [['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B', 'GND'],
      ['1Y', '2Y', '3Y', '4Y', 'VCC']] : [[], []]
  );
  const left = pick(selected[0]);
  const right = pick(selected[1]);
  const used = new Set([...left, ...right].map(pin => pin.number));
  // Library parts can render with the default sorting before a custom layout is defined.
  for (const pin of part.pins) if (!used.has(pin.number)) (pin.direction === 'output' ? right : left).push(pin);
  return [left, right];
}

export function buildSymbols(instances: readonly Instance[], layout: Layout) {
  return instances.map(instance => {
    const point = layout[instance.ref] ?? defaultLayout[instance.ref] ?? { x: 0, y: 0 };
    const [left, right] = splitPins(instance);
    const height = 69 + pitch * Math.max(left.length, right.length);
    const anchors = [left, right].flatMap((pins, side) =>
      pins.map((pin, index): Anchor => ({
        x: point.x + (side ? width + lead : -lead), y: point.y + 61 + index * pitch,
        ref: instance.ref, side: side ? 'right' : 'left', pin,
      })));
    return { ...point, instance, width, height, anchors };
  });
}

export function indexAnchors(symbols: Symbol[]) {
  return new Map(symbols.flatMap(symbol => symbol.anchors.map(anchor =>
    [endpointKey({ ref: anchor.ref, pin: anchor.pin.number }), anchor] as const)));
}

function crossesHorizontal(a: number, b: number, y: number, symbols: Symbol[]) {
  return symbols.some(s => y >= s.y - 5 && y <= s.y + s.height + 5 &&
    Math.max(a, b) > s.x - 5 && Math.min(a, b) < s.x + s.width + 5);
}

function crossesVertical(x: number, a: number, b: number, symbols: Symbol[]) {
  return symbols.some(s => x >= s.x - 5 && x <= s.x + s.width + 5 &&
    Math.max(a, b) > s.y - 5 && Math.min(a, b) < s.y + s.height + 5);
}

export function bundledAnchors(points: Anchor[]) {
  const groups = new Map<string, Anchor[]>();
  for (const point of points) {
    const key = `${point.ref}:${point.side}`;
    const group = groups.get(key) ?? [];
    group.push(point);
    groups.set(key, group);
  }
  return Array.from(groups.values(), list => ({
    ...list[0], y: list.reduce((total, point) => total + point.y, 0) / list.length,
    top: Math.min(...list.map(point => point.y)), bottom: Math.max(...list.map(point => point.y)),
  }));
}

export function routeSpine(ends: Point[], preferredX: number, symbols: Symbol[]) {
  const legs: { end: Point; bend: Point; spine: Point }[] = [];
  if (ends.length < 2) return { paths: [], joins: [], labelled: [] as Point[], legs };
  const candidates = [preferredX, ...symbols.flatMap(s => [s.x - 33, s.x + s.width + 33])];
  const x = candidates.sort((a, b) => Math.abs(a - preferredX) - Math.abs(b - preferredX))
    .find(candidate => !symbols.some(s => candidate >= s.x - 7 && candidate <= s.x + s.width + 7)) ?? preferredX;
  const attached: number[] = [];
  const paths: string[] = [];
  const labelled: Point[] = [];
  for (const end of ends) {
    if (!crossesHorizontal(end.x, x, end.y, symbols)) {
      paths.push(`M${end.x} ${end.y}H${x}`);
      legs.push({ end, bend: { x, y: end.y }, spine: { x, y: end.y } });
      attached.push(end.y);
      continue;
    }
    const channel = symbols.flatMap(s => [s.y - 20, s.y + s.height + 20])
      .sort((a, b) => Math.abs(a - end.y) - Math.abs(b - end.y))
      .find(y => !crossesVertical(end.x, end.y, y, symbols) && !crossesHorizontal(end.x, x, y, symbols));
    if (channel === undefined) { labelled.push(end); continue; }
    paths.push(`M${end.x} ${end.y}V${channel}H${x}`);
    legs.push({ end, bend: { x: end.x, y: channel }, spine: { x, y: channel } });
    attached.push(channel);
  }
  if (attached.length > 1) paths.push(`M${x} ${Math.min(...attached)}V${Math.max(...attached)}`);
  return { paths, joins: Array.from(new Set(attached), y => ({ x, y })), labelled, legs };
}
