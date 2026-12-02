import type { Endpoint, Kind } from './model.ts';

export type Selection = { type: 'chip'; id: string } | { type: 'pin'; endpoint: Endpoint } |
  { type: 'net'; id: string } | { type: 'bus'; id: string };
export const filters = [
  ['full', '完整'], ['address', '地址'], ['data', '数据'], ['control', '控制'],
  ['trace', '单信号'], ['active', '活动路径'],
] as const;
export type Filter = typeof filters[number][0];
export const kindNames: Record<Kind, string> = {
  mux: '复用信号', address: '地址', data: '数据', control: '控制', clock: '时钟', power: '电源',
};

export function matchesLayer(kind: Kind, filter: Filter) {
  return filter === 'full' || (filter === 'address' && ['mux', 'address'].includes(kind)) ||
    (filter === 'data' && ['data', 'mux'].includes(kind)) ||
    (filter === 'control' && ['control', 'clock', 'power'].includes(kind));
}
