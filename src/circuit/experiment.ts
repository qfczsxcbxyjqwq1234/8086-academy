import { decodeBank } from './board.ts';

export const phases = ['T1', 'T2', 'T3', 'T4'] as const;
export type Phase = typeof phases[number];
export interface Snapshot {
  cs: number; ip: number; ds: number; bx: number; ax: number; al: number; flags: number;
}
export interface Capture {
  phase: Phase; tick: number; address: number; busState: string; dataBus: number;
  highByteEnabled: boolean; memoryReadCommandLow: boolean;
}
export interface MemoryRead {
  engine: string; bytes: [number, number]; before: Snapshot; after: Snapshot;
  address: number; value: number; ram: [number, number][]; capture: Capture[];
}
export interface Frame {
  phase: Phase; title: string; detail: string; active: ReadonlySet<string>;
  signals: Record<string, string>; raw: Capture; flow?: { from: string; through: string; to: string; value: string };
}
export const hex = (value: number, digits = 2) => value.toString(16).toUpperCase().padStart(digits, '0');
export const hexh = (value: number, digits = 2) => `${hex(value, digits)}h`;
export const bitsOf = (value: number, bit: number) => String((value >> bit) & 1);
export const waveform = {
  ALE: [[0, 1, 0], [0], [0], [0]],
  RD: [[1], [1, 0], [0], [0, 1]],
  DEN: [[1], [1, 0], [0], [0, 1]],
} as const;

export function makeFrames(read: MemoryRead): Frame[] {
  if (read.capture.length !== phases.length || read.capture.some((r, i) => r.phase !== phases[i])) {
    throw new Error('缺少可用的 MartyPC T1–T4 记录');
  }
  const bank = decodeBank(read.address, read.capture[0].highByteEnabled ? 0 : 1);
  const first = bank.high === 0 ? 8 : 0;
  const selected = bank.high === 0 ? 'CS_HI' : 'CS_LO';
  const lane = Array.from({ length: 8 }, (_, i) => first + i);
  const local = Array.from({ length: 16 }, (_, i) => `AD${i}`);
  const stable = Array.from({ length: 20 }, (_, i) => `LA${i}`);
  const upper = Array.from({ length: 4 }, (_, i) => `AS${i + 16}`);
  const decode = ['MIO', 'LBHE', 'MEMSEL', selected];
  const descriptions = [
    ['送出地址并锁存', '8086 把地址送到复用引脚。ALE 高时 8282 透明，ALE 下降后保留地址与 BHE#，译码器和字节组选通随锁存值建立。'],
    ['切换为读方向', 'CPU 释放 AD。DT/R 处于接收方向，DEN# 使能两个 8286。RD# 拉低，已选中的 SRAM 开始驱动自己的数据字节。'],
    ['数据返回 CPU', '选中的 SRAM 字节已有效，从 D 经 8286 的 B→A 传到对应的 AD 字节。8086 在无等待状态的 T3 末采样。'],
    ['结束读周期', 'RD# 与 DEN# 释放，SRAM 和 8286 停止驱动。锁存输出保持；在当前地址与 M/IO 保持时，片选可继续为低。'],
  ];
  return read.capture.map((raw, index) => {
    const firstPhase = index === 0;
    const dataPhase = index === 2;
    const ending = index === 3;
    const signals: Record<string, string> = {
      ALE: waveform.ALE[index].join(' → '),
      RD: waveform.RD[index].join(' → '),
      WR: '1', MIO: '1 · 存储器',
      DEN: waveform.DEN[index].join(' → '),
      DTR: firstPhase ? '建立 0 · 接收' : '0 · B → A',
      BHE_CPU: firstPhase ? String(bank.bhe) : '复用为 S7',
      LBHE: String(bank.bhe), MEMSEL: String(bank.memsel),
      CS_LO: String(bank.low), CS_HI: String(bank.high),
      CLK: '5 MHz · 时序参考', CLOCK_IN: '15 MHz',
      READY: '1 · 无等待', RESET: '0', RESET_IN: '1 · 已释放',
      VCC: '+5 V', GND: '0 V',
    };
    for (let i = 0; i < 20; i++) {
      signals[`LA${i}`] = bitsOf(read.address, i) + (firstPhase ? ' · ALE 下降后' : ' · 保持');
      if (i < 16) {
        const chosen = lane.includes(i);
        const value = bitsOf(read.value, i % 8);
        signals[`AD${i}`] = firstPhase ? bitsOf(read.address, i) + ' · 地址' :
          ending ? '释放 · 高阻窗口' : chosen ? dataPhase ? value + ' · 数据' : '方向切换，数据建立中' : '无本周期有效数据';
        signals[`D${i}`] = !chosen || firstPhase ? 'Z · SRAM 未驱动' :
          ending ? '释放为 Z' : dataPhase ? value + ' · 数据' : '输出建立中';
      } else {
        signals[`AS${i}`] = firstPhase ? bitsOf(read.address, i) + ' · 地址' : `复用为 S${i - 13}`;
      }
    }
    const active = new Set(firstPhase ? [...local, ...upper, ...stable, ...decode, 'BHE_CPU', 'ALE'] :
      index === 1 ? [...decode, 'RD', 'DEN', 'DTR', 'READY'] :
        dataPhase ? [...lane.flatMap(i => [`D${i}`, `AD${i}`]), ...decode, 'RD', 'DEN', 'DTR'] :
          ['RD', 'DEN', selected]);
    const flow = firstPhase ? { from: 'U1 · 8086', through: 'U3 / U4 / U5 · 8282', to: '地址总线 / 字节组选通', value: hexh(read.address, 5) } :
      dataPhase ? { from: first ? 'U11 · 高字节 SRAM' : 'U10 · 低字节 SRAM',
        through: first ? 'U7 · 8286 B→A' : 'U6 · 8286 B→A', to: 'U1 · 8086', value: hexh(read.value) } : undefined;
    return { phase: raw.phase, title: descriptions[index][0], detail: descriptions[index][1], active, signals, raw, flow };
  });
}
