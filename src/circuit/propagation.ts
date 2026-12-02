import type { Circuit, Net } from './model.ts';
import type { Phase } from './experiment.ts';
import type { Access } from '../workbench/types.ts';
import type { Point } from './layout.ts';

export type SignalKind = 'address' | 'read' | 'write' | 'control' | 'io-read' | 'io-write' | 'internal';
export interface Flow { from: string; to: string; kind: SignalKind; order: number; }
export interface Motion {
  key: string;
  speed: number;
  playing: boolean;
  command: { revision: number; action: 'replay' | 'frame' };
  effects: 'full' | 'low' | 'off';
}
export const signalLegend: Record<SignalKind, { label: string; mark: string; color: string }> = {
  address: { label: '地址', mark: '◆', color: 'var(--ui-blue)' },
  read: { label: '读取', mark: '◀', color: 'var(--ui-teal)' },
  write: { label: '写入', mark: '▶', color: 'var(--ui-accent-text)' },
  control: { label: '控制', mark: '■', color: 'var(--ui-clock)' },
  'io-read': { label: 'I/O 读', mark: '○', color: 'var(--ui-violet)' },
  'io-write': { label: 'I/O 写', mark: '●', color: 'var(--ui-red)' },
  internal: { label: 'CPU 内部', mark: '◇', color: 'var(--ui-secondary)' },
};

export function isParticipating(ref: string, event: Access | undefined) {
  if (!event) return false;
  if (ref === 'U12') return event.kind.startsWith('io-') && event.device === '8255A Mode 0';
  if (ref !== 'U10' && ref !== 'U11') return true;
  const memory = !event.kind.startsWith('io-') && event.address >= 0x10000 && event.address <= 0x1ffff;
  return memory && (ref === 'U10' ? (event.address & 1) === 0 : event.bhe === 0);
}

export function flowPlan(circuit: Circuit, active: ReadonlySet<string>, event: Access | undefined, phase?: Phase) {
  const result = new Map<string, Flow[]>();
  if (!event || !phase) return result;
  const io = event.kind.startsWith('io-');
  const write = event.kind.endsWith('write');
  const dataKind = io ? write ? 'io-write' : 'io-read' : write ? 'write' : 'read';
  const inputs = /^(U3|U4|U5)$/;
  const buffer = /^(U6|U7)$/;
  const destination = ['U10','U11','U12'].filter(ref => isParticipating(ref,event));
  const waitingForWrite = !io && write && phase === 'T2' && circuit.nets.some(net => net.id === 'MWTC') && !active.has('MWTC');
  const parts = new Map(circuit.instances.map(item => [item.ref, item.part]));
  const strobe = (net: Net) => net.terminals.find(e => parts.get(e.ref)?.pins[e.pin - 1]?.direction === 'output');
  function add(net: Net, from: string | undefined, targets: string[], kind: SignalKind, order: number) {
    if (!from) return;
    const flows = [...new Set(targets)].filter(to => to !== from).map(to => ({ from, to, kind, order }));
    if (flows.length) result.set(net.id, flows);
  }
  for (const net of circuit.nets) {
    if (!active.has(net.id)) continue;
    const refs = net.terminals.map(e => e.ref);
    const transceiver = refs.find(ref => buffer.test(ref));
    if (phase === 'T1' && net.kind === 'mux') {
      add(net, 'U1', refs.filter(ref => inputs.test(ref)), 'address', 0);
    } else if (net.kind === 'address' && phase === 'T1') {
      const sinks = refs.filter(ref => !/^U1[01]$/.test(ref) || destination.includes(ref));
      add(net, strobe(net)?.ref, sinks, 'address', 1);
    } else if (phase !== 'T1' && phase !== 'T4' && net.kind === 'data') {
      for (const end of refs.filter(ref => !waitingForWrite && destination.includes(ref))) {
        add(net, write ? transceiver : end, write ? [end] : transceiver ? [transceiver] : [], dataKind, write ? 1 : 0);
      }
    } else if (phase !== 'T1' && phase !== 'T4' && net.kind === 'mux' && transceiver && (write || destination.length)) {
      add(net, write ? 'U1' : transceiver, [write ? transceiver : 'U1'], dataKind, write ? 0 : 1);
    } else if (net.kind === 'control') {
      add(net, strobe(net)?.ref, refs, 'control', ['CS_LO', 'CS_HI', 'PPI_CS'].includes(net.id) ? 2 : 0);
    }
  }
  return result;
}

type Leg = { end: Point; bend: Point; spine: Point };
export function propagationPath(source: Leg, target: Leg): string {
  const coordinates = [source.end, source.bend, source.spine, target.spine, target.bend, target.end];
  return coordinates.filter((at, index) => !index || at.x !== coordinates[index - 1].x || at.y !== coordinates[index - 1].y)
    .map((at, index) => (index ? 'L' : 'M') + at.x + ' ' + at.y).join('');
}
