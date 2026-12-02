import { pins8086 } from '../diagrams/pins8086.ts';
import type { Part, PinDefinition, PinDirection, Polarity, Source } from './model.ts';

const intel = 'https://bitsavers.trailing-edge.com/components/intel/8086/9800722-03_The_8086_Family_Users_Manual_Oct79.pdf';
const intelDoc = (location: string): Source => ({ title: 'Intel 8086 Family User’s Manual (1979)', location, url: intel });
export const busReference = intelDoc('图 4-7、图 4-12，印刷页 4-6、4-9');
export const laneReference = intelDoc('第 2 章物理存储器组织与 BHE#/A0 字节组选通');

const pin = (number: number, name: string, direction: PinDirection, description: string,
  polarity: Polarity = name.includes('#') ? 'low' : 'level'): PinDefinition =>
  ({ number, name, direction, polarity, description });
const gnd = (n: number) => pin(n, 'GND', 'power', '0 V 电源参考。');
const vcc = (n: number) => pin(n, 'VCC', 'power', '+5 V 电源。');
const input = (n: number, name: string, description: string, polarity?: Polarity) => pin(n, name, 'input', description, polarity);
const output = (n: number, name: string, description: string, polarity?: Polarity) => pin(n, name, 'output', description, polarity);
const part = (model: string, count: number, source: Source, pins: PinDefinition[], pkg = `DIP-${count}`): Part =>
  ({ model, package: pkg, pinCount: count, source, pins: pins.sort((a, b) => a.number - b.number) });
const series = (count: number, fn: (i: number) => PinDefinition) => Array.from({ length: count }, (_, i) => fn(i));

export const intel8086 = part('Intel 8086', 40, intelDoc('图 2-1、附录 B-1，最小模式'), pins8086.map(({ number, min }) =>
  pin(number, min.name, min.direction, min.description, min.activeLow ? 'low' : ['ALE', 'READY', 'RESET'].includes(min.name) ? 'high' : 'level')));

export const intel8282 = part('Intel 8282', 20, intelDoc('附录 B-59–B-60，封装图与功能说明'), [
  ...series(8, i => input(i + 1, `DI${i}`, `第 ${i} 位输入。STB 为高时透明，下降后保留数据。`)),
  input(9, 'OE#', '低电平使能输出。板上固定为低。'), gnd(10),
  input(11, 'STB', '高电平透明，下降沿关窗。由 8086 的 ALE 驱动。', 'high'),
  ...series(8, i => output(19 - i, `DO${i}`, `第 ${i} 位锁存输出。OE# 为低时驱动相应的地址网络。`)), vcc(20),
]);

export const intel8286 = part('Intel 8286', 20, intelDoc('附录 B-71–B-72，封装图与 T 真值'), [
  ...series(8, i => pin(i + 1, `A${i}`, 'bidirectional', `CPU 侧第 ${i} 位。读周期由 B 侧经本器件驱动。`)),
  input(9, 'OE#', '低电平使能收发器，由 DEN# 驱动。高电平释放输出。'), gnd(10),
  input(11, 'T', '1 为 A→B，0 为 B→A。由 8086 的 DT/R 直接驱动。'),
  ...series(8, i => pin(19 - i, `B${i}`, 'bidirectional', `系统数据总线侧第 ${i} 位。`)), vcc(20),
]);

export const intel8284 = part('Intel 8284', 18, intelDoc('附录 B-63–B-68，封装、复位、READY 及 EFI'), [
  input(1, 'CSYNC', '多时钟发生器的同步输入。此板为单发生器。', 'high'),
  output(2, 'PCLK', '外围时钟输出，为 CLK 的一半。'),
  input(3, 'AEN1#', '低电平使 RDY1 通道参与 READY 合成。'),
  input(4, 'RDY1', '第一就绪通道。板上以高电平表示静态就绪。', 'high'),
  output(5, 'READY', '同步后的处理器就绪输出。', 'high'),
  input(6, 'RDY2', '第二就绪通道，板上禁用。', 'high'),
  input(7, 'AEN2#', '低电平使能第二就绪通道。'),
  output(8, 'CLK', '8086 系统时钟。EFI 配置下为外部频率的三分之一。'), gnd(9),
  output(10, 'RESET', '同步后的高有效复位输出。', 'high'),
  input(11, 'RES#', '低有效复位输入，接板外的复位源。'),
  output(12, 'OSC', '内部振荡器输出。'),
  input(13, 'F/C', '高电平选择 EFI，低电平选择晶体。'),
  input(14, 'EFI', '外部 TTL 频率输入。此板选择 15 MHz。'),
  pin(15, 'TNK', 'analog', '原版 8284 的泛音晶体回路端。使用外部 EFI 时不连接。'),
  pin(16, 'X2', 'analog', '内部振荡器晶体端。EFI 模式不接。'),
  pin(17, 'X1', 'analog', '内部振荡器晶体端。EFI 模式不接。'), vcc(18),
]);

export const decoder = part('SN74HCT138N', 16, {
  title: 'Texas Instruments SNx4HCT138', location: '§4 DIP 引脚，表 7-1 译码真值',
  url: 'https://www.ti.com/lit/ds/symlink/sn74hct138.pdf',
}, [
  ...['A', 'B', 'C'].map((name, i) => input(i + 1, name, `译码输入 ${name}，A 为最低位。`)),
  input(4, 'G2A#', '低有效使能。接锁存后的 A19。'), input(5, 'G2B#', '低有效使能。固定为低。'),
  input(6, 'G1', '高有效使能，由 M/IO 选择存储器周期。', 'high'),
  ...[15, 14, 13, 12, 11, 10, 9, 7].map((n, i) => output(n, `Y${i}#`, `使能且选码为 ${i} 时输出低电平。`)),
  gnd(8), vcc(16),
]);

export const orGates = part('SN74HCT32N', 14, {
  title: 'Texas Instruments SNx4HCT32', location: '§4 DIP 引脚与 §7 正逻辑 OR',
  url: 'https://www.ti.com/lit/ds/symlink/sn74hct32.pdf',
}, [
  ...[[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]].flatMap(([a, b, y], i) => [
    input(a, `${i + 1}A`, `第 ${i + 1} 个 OR 门输入 A。`),
    input(b, `${i + 1}B`, `第 ${i + 1} 个 OR 门输入 B。`),
    output(y, `${i + 1}Y`, `正逻辑 OR 输出。仅两输入都低时输出低。`),
  ]),
  gnd(7), vcc(14),
]);

export const sram = part('HM62256BLP-7', 28, {
  title: 'Hitachi HM62256B Series', location: 'p2 DP-28 封装，p5 读写真值与输入电平',
  url: 'https://dtsheet.com/doc/466943/hitachi-hm62256blfp-7t',
}, [
  ...[10, 9, 8, 7, 6, 5, 4, 3, 25, 24, 21, 23, 2, 26, 1].map((n, i) =>
    input(n, `A${i}`, `片内地址第 ${i} 位。接板上锁存后的 A${i + 1}。`)),
  ...[11, 12, 13, 15, 16, 17, 18, 19].map((n, i) =>
    pin(n, `I/O${i}`, 'bidirectional', `片内字节数据第 ${i} 位。读时向其对应的系统数据位输出。`)),
  input(20, 'CS#', '低有效片选。地址窗口有效且本字节组被选中才拉低。'),
  input(22, 'OE#', '读输出使能，低有效。接 RD#。'),
  input(27, 'WE#', '写使能，低有效。接 WR#。'),
  pin(14, 'VSS', 'power', '存储器参考地 0 V。'), vcc(28),
], 'DP-28 · 600 mil');

export const componentLibrary = [intel8086, intel8284, intel8282, intel8286, decoder, orGates, sram];
