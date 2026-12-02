export const wordRegisters = ['ax', 'bx', 'cx', 'dx', 'cs', 'ds', 'ss', 'es', 'ip', 'sp', 'bp', 'si', 'di', 'flags'] as const;
export type Registers = Record<typeof wordRegisters[number], number>;
export interface Setup {
  registers: Partial<Registers>;
  memory: [number, number][];
  flags?: number;
  parallelPort?: boolean;
  ppi?: { base: number; switches: number };
}
export interface Diagnostic { line: number | null; error: boolean; message: string }
export interface SourcePoint { address: number; line: number; data: boolean }
export interface Probe {
  registers: Registers; nextLine: number | null; repeating: boolean; memoryStart: number; memory: number[];
  ppi?: { control: number; latch: number[]; inputs: number[]; inputMask: number[]; error: string | null } | null;
  stack: [number, number, number][]; portValue: number | null; status: string; note: string | null;
}
export interface RawCycle {
  phase: string; tick: number; address: number; busState: string; dataBus: number; ale: boolean;
  highByteEnabled: boolean; readActive: boolean; writeActive: boolean;
}
export interface IoLane {
  port: number; lane: 'low' | 'high'; value: number; device: string | null;
  outcome: 'handled' | 'unmapped' | 'rejected' | 'outside-board';
}
export const ioOutcomeNames: Record<IoLane['outcome'], string> = {
  handled: '已响应', unmapped: '未接入', rejected: '外设拒绝', 'outside-board': '核心处理 · 板外',
};
export interface Access {
  kind: 'read' | 'write' | 'fetch' | 'io-read' | 'io-write';
  address: number; width: number; value: number; bhe: 0 | 1; segment: string;
  memory: { address: number; before: number; after: number }[];
  recorded: RawCycle[]; device: string | null; ioLanes?: IoLane[];
}
export interface Entry {
  sequence: number; instructionId: number; instructionCs: number; instructionIp: number;
  repeatIteration: number | null; line: number | null; instruction: string; bytes: number[]; before: Registers; after: Registers;
  access: Access[]; ramWrites: Access['memory']; cycles: number; repeat: boolean;
}
export interface Build {
  diagnostics: Diagnostic[]; format: string; imageStart: number | null; imageLength: number;
  points: SourcePoint[]; state: Probe | null;
}
export interface Step { entry: Entry | null; state: Probe }
export const accessNames: Record<Access['kind'], string> = {
  read: 'MEMR 读', write: 'MEMW 写', fetch: 'CODE 预取', 'io-read': 'IOR 读端口', 'io-write': 'IOW 写端口',
};
export const defaultSource = 'MOV AX, 1000H\nMOV DS, AX\nMOV BX, 0030H\nMOV AL, [BX]\nADD AL, 1\nMOV [BX], AL\nHLT\n';
export const defaultSetup: Setup = { registers: { ds: 0x1000, bx: 0x0030 }, memory: [[0x10030, 0x5a], [0x10031, 0xa5]] };
export const portSource = 'MOV DX, 0378H\nMOV AL, 5AH\nOUT DX, AL\nXOR AL, AL\nIN AL, DX\nHLT\n';

export function parseHex(value: string, max: number) {
  const text = value.trim().replace(/^0x/i, '').replace(/h$/i, '');
  if (!/^[\da-f]+$/i.test(text)) throw new Error('请输入十六进制值');
  const number = Number.parseInt(text, 16);
  if (number > max) throw new Error('十六进制值超出范围');
  return number;
}

export function locationOf(value: string) {
  const values = value.split(':');
  if (values.length === 1) return parseHex(values[0], 0xfffff);
  if (values.length !== 2) throw new Error('请输入物理地址或 段:偏移');
  return ((parseHex(values[0], 0xffff) << 4) + parseHex(values[1], 0xffff)) & 0xfffff;
}
