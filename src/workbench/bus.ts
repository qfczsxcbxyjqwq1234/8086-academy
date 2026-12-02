import type { Circuit } from '../circuit/model.ts';
import { decodeBank } from '../circuit/board.ts';
import { bitsOf, hexh, phases, type Phase } from '../circuit/experiment.ts';
import { accessNames, type Access } from './types.ts';

const high = [[1], [1], [1], [1]];
const earlyCommand = [[1], [1, 0], [0], [0, 1]];
// Intel 8086 data sheet, fig. 231455-16. Ordinary 8288 write
// commands start one full T-state after the advanced outputs.
const ordinaryWrite = [[1], [1], [1, 0], [0, 1]];

export function busWaveforms(write: boolean, io: boolean, maximum: boolean) {
  const readId = maximum ? io ? 'IORC' : 'MRDC' : 'RD';
  const writeId = maximum ? io ? 'IOWC' : 'MWTC' : 'WR';
  const den = write ? [[1], [0], [0], [0, 1]] : earlyCommand;
  const signal = (id: string, label: string, states: number[][]) => ({ id, label, states });
  return [
    signal('ALE', 'ALE', [[0, 1, 0], [0], [0], [0]]),
    signal(readId, readId + '#', write ? high : earlyCommand),
    signal(writeId, writeId + '#', write ? maximum ? ordinaryWrite : earlyCommand : high),
    ...(maximum ? [signal(io ? 'AIOWC' : 'AMWC', io ? 'AIOWC#' : 'AMWC#', write ? earlyCommand : high)] : []),
    signal('DEN', 'DEN#', den),
    signal('DTR', 'DT/R', phases.map(() => [Number(write)])),
    maximum ? signal('DEN_HIGH', 'DEN', den.map(points => points.map(level => 1 - level)))
      : signal('MIO', 'M/IO', phases.map(() => [Number(!io)])),
  ];
}

export function teachingFrame(event: Access, phase: Phase, circuit?: Circuit) {
  const io = event.kind.startsWith('io');
  const write = event.kind.endsWith('write');
  const max = circuit?.instances.some(instance => instance.ref === 'U20') ?? false;
  const ppi = io && event.device === '8255A Mode 0' && circuit?.instances.some(instance => instance.ref === 'U12');
  const bank = decodeBank(event.address, event.bhe, !io);
  const lanes = Array.from({ length: 16 }, (_, i) => i).filter(i => i < 8 ? bank.a0 === 0 : bank.bhe === 0);
  const addressPhase = phase === 'T1';
  const valid = phase === 'T3' || write && phase === 'T2';
  const action = max ? (io ? write ? 'IOWC' : 'IORC' : write ? 'MWTC' : 'MRDC') : write ? 'WR' : 'RD';
  const waveform = busWaveforms(write, io, max);
  const sample = Object.fromEntries(waveform.map(({ id, states }) => [id, states[phases.indexOf(phase)]]));
  const attached = bank.memsel === 0;
  const raw = event.recorded.find(row => row.phase === phase);
  const selection = [bank.low === 0 ? 'CS_LO' : '', bank.high === 0 ? 'CS_HI' : ''].filter(Boolean);
  const signals: Record<string, string> = {
    ...Object.fromEntries(Object.entries(sample).map(([id, levels]) => [id, levels.join(' → ')])),
    MIO: io ? '0 · I/O' : '1 · 存储器',
    DTR: write ? '1 · A → B' : '0 · B → A',
    READY: '1 · 无等待',
    CLK: '教学时序参考',
    BHE_CPU: addressPhase ? String(bank.bhe) : 'S7',
    LBHE: String(bank.bhe),
    MEMSEL: String(bank.memsel),
    CS_LO: String(bank.low), CS_HI: String(bank.high),
  };
  const active = new Set(max ? phase === 'T4' ? [] : ['S0', 'S1', 'S2'] : phase === 'T4' ? [] : ['MIO']);
  if (attached && phase !== 'T4') ['MEMSEL', ...selection].forEach(id => active.add(id));
  if (ppi && phase !== 'T4') ['PPI_MATCH', 'PPI_CS'].forEach(id => active.add(id));
  if (max) {
    const status = event.kind === 'fetch' ? 4 : io ? write ? 2 : 1 : write ? 6 : 5;
    for (let bit = 0; bit < 3; bit++) signals['S' + bit] = phase === 'T4' ? '1 · 被动' : phase === 'T3' ? bitsOf(status, bit) + ' → 1 · 准备结束' : bitsOf(status, bit) + ' · 状态码';
    if (sample.DEN_HIGH.includes(1)) active.add('DEN_HIGH');
  }
  if (ppi) {
    signals.PPI_MATCH = '0';
    signals.PPI_CS = phase === 'T4' ? '0 · 锁存地址和 I/O 资格保持时' : '0';
  }
  if (addressPhase) {
    ['ALE', 'BHE_CPU', 'LBHE'].forEach(id => active.add(id));
  } else {
    if (sample[action].includes(0)) active.add(action);
    if (sample.DEN.includes(0)) active.add('DEN');
    if (phase !== 'T4') active.add('DTR');
  }
  for (let i = 0; i < 20; i++) {
    const addressBit = bitsOf(event.address, i);
    signals['LA' + i] = addressBit + ' · 锁存';
    if (addressPhase) active.add('LA' + i);
    if (i >= 16) {
      signals['AS' + i] = addressPhase ? addressBit : '状态复用';
      if (addressPhase) active.add('AS' + i);
      continue;
    }
    const ioLane = event.ioLanes?.find(lane => lane.lane === (i < 8 ? 'low' : 'high'));
    const selected = lanes.includes(i) && (write || !ioLane ||
      ioLane.outcome === 'handled' || ioLane.outcome === 'outside-board');
    const dataBit = bitsOf(event.value, event.width === 2 ? i : i % 8);
    signals['AD' + i] = addressPhase ? addressBit + ' · 地址' :
      valid && selected ? dataBit + ' · 数据' : phase === 'T4' ? '释放' : '尚无本拍有效数据';
    signals['D' + i] = valid && selected ? dataBit + ' · 数据' :
      phase === 'T4' ? '停止驱动' : '尚无本拍有效数据';
    if (addressPhase || valid && selected) active.add('AD' + i);
    if (valid && selected) active.add('D' + i);
  }
  const bankNames = [bank.low === 0 ? 'U10 低字节' : '', bank.high === 0 ? 'U11 高字节' : ''].filter(Boolean).join(' + ');
  const destination = io ? (ppi ? 'U12 8255A' : event.device ?? '未接入的外部端口') : attached ? bankNames : '板外地址';
  const dataPath = write ? ['8086', '8286 A→B', destination] : [destination, '8286 B→A', '8086'];
  const paths = addressPhase ? (max ? ['8086 状态线', '8288 ALE', '8282 地址锁存'] : ['8086', '8282', '锁存地址与译码']) : phase === 'T4'
    ? [action + '# 释放，8286 数据路径结束']
    : max && write && phase === 'T2' ? ['8086', '8286 A→B', action + '# 尚未生效'] : dataPath;
  const title = accessNames[event.kind] + ' · ' + hexh(event.address, io ? 4 : 5);
  if (circuit) for (const id of [...active]) if (!circuit.nets.some(net => net.id === id)) active.delete(id);
  return { phase, raw, signals, active, title, paths, bank, attached, destination, write, io, waveform,
    row: io || !attached ? undefined : bank.row };
}
