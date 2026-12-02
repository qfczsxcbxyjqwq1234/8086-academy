export type Mode = 'min' | 'max';
type Direction = 'input' | 'output' | 'bidirectional' | 'power';
export type Signal = {
  name: string;
  direction: Direction;
  activeLow?: boolean;
  description: string;
};
export type Pin = { number: number; min: Signal; max: Signal };

const signal = (name: string, direction: Direction, description: string, activeLow = false): Signal =>
  ({ name, direction, description, activeLow });
const common = (number: number, definition: Signal): Pin =>
  ({ number, min: definition, max: definition });
const multiplexed = (number: number, min: Signal, max: Signal): Pin =>
  ({ number, min, max });
const ground = signal('GND', 'power', '电源参考地。器件有两个 GND 引脚。');
const addressData = (number: number, bit: number) => common(number,
  signal(`AD${bit}`, 'bidirectional',
    `T1 输出地址位 A${bit}。其余数据相位承载 D${bit}，读周期由外部设备驱动，写周期由 CPU 驱动。`));
const addressStatus = (number: number, address: number, status: number, detail: string) =>
  common(number, signal(`A${address}/S${status}`, 'output',
    `存储器周期的 T1 输出地址位 A${address}。随后输出 S${status}。${detail}`));
const status = (bit: number) => signal(`S${bit}`, 'output', '最大模式总线状态位。8288 结合 S2、S1、S0 译码总线命令。');
const requestGrant = (bit: number) => signal(`RQ/GT${bit}#`, 'bidirectional',
  `最大模式总线请求和允许共用的低有效脉冲线。RQ/GT0 优先级高于 RQ/GT1。`, true);

// Intel 8086 Family User’s Manual, October 1979, Fig. 2-1 and Appendix B.
export const pins8086: Pin[] = [
  common(1, ground),
  ...Array.from({ length: 15 }, (_, i) => addressData(i + 2, 14 - i)),
  common(17, signal('NMI', 'input', '不可屏蔽中断请求。上升沿触发，使用固定的 2 型向量。')),
  common(18, signal('INTR', 'input', '可屏蔽中断请求。CPU 在允许响应时发起中断响应。')),
  common(19, signal('CLK', 'input', '处理器时钟输入。由外部时钟发生器提供。')),
  common(20, ground),
  common(21, signal('RESET', 'input', '高有效复位输入，初始化处理器并重新开始取指。')),
  common(22, signal('READY', 'input', '高电平表示设备就绪。未就绪时可延长总线周期。')),
  common(23, signal('TEST#', 'input', 'WAIT 指令检查此输入。低电平允许继续，高电平令处理器等待。', true)),
  multiplexed(24, signal('INTA#', 'output', '最小模式的中断响应信号，低有效。', true),
    signal('QS1', 'output', '最大模式指令队列状态高位，与 QS0 组合表示队列操作。')),
  multiplexed(25, signal('ALE', 'output', 'T1 内的高电平脉冲使外部地址锁存器透明，脉冲结束后保留地址。'),
    signal('QS0', 'output', '最大模式指令队列状态低位，与 QS1 组合表示队列操作。')),
  multiplexed(26, signal('DEN#', 'output', '外部数据收发器使能，低有效。', true), status(0)),
  multiplexed(27, signal('DT/R', 'output', '外部数据收发方向。高电平表示 CPU 发送，低电平表示 CPU 接收。'), status(1)),
  multiplexed(28, signal('M/IO', 'output', '选择总线周期类型。高电平表示存储器，低电平表示 I/O。'), status(2)),
  multiplexed(29, signal('WR#', 'output', '最小模式的写控制输出，低有效。', true),
    signal('LOCK#', 'output', '锁定总线的低有效信号，提示外部总线主控方延后获取总线。', true)),
  multiplexed(30, signal('HLDA', 'output', 'CPU 对保持总线请求的应答输出。'), requestGrant(1)),
  multiplexed(31, signal('HOLD', 'input', '其他总线主控方提出的保持总线请求。'), requestGrant(0)),
  common(32, signal('RD#', 'output', '读控制输出，低有效。所选存储器或 I/O 设备在读周期驱动数据。', true)),
  common(33, signal('MN/MX', 'input', '工作模式选择。高电平为最小模式，低电平为最大模式。')),
  common(34, signal('BHE#/S7', 'output', 'T1 的 BHE# 低电平选通高字节数据组 D8–D15，与 A0 一起确定字节组。随后输出 S7。', true)),
  addressStatus(35, 19, 6, 'S6 为低电平。'),
  addressStatus(36, 18, 5, 'S5 反映中断允许标志 IF。'),
  addressStatus(37, 17, 4, 'S4 与 S3 表示访问所使用的段。'),
  addressStatus(38, 16, 3, 'S3 与 S4 表示访问所使用的段。'),
  addressData(39, 15),
  common(40, signal('VCC', 'power', '芯片的 +5 V 工作电源。')),
];

export const directionNames: Record<Direction, string> = {
  input: '输入', output: '输出', bidirectional: '双向', power: '电源',
};
