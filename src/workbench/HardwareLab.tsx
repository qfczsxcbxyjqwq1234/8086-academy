import { useEffect, useMemo, useRef, useState } from 'react';
import { executableProfile, hardwareProfiles, ppiPorts, validPpiBase,
  type HardwareKind, type HardwareSelection } from '../circuit/profiles.ts';
import type { Circuit } from '../circuit/model.ts';
import { Icon } from '../ui/Icon.tsx';
import { hexh } from '../circuit/experiment.ts';
import type { Access, Probe } from './types.ts';

export function analyzeRequirements(source: string) {
  let dx: number | undefined;
  const ports = new Set<number>();
  const ops = new Set<string>();
  let unknown = 0, memory = false, interrupts = false;
  const immediate = (value: string | undefined) => {
    if (!value) return undefined;
    if (/^[0-9a-f]+h$/i.test(value)) return parseInt(value, 16) & 0xffff;
    if (/^\d+$/.test(value)) return Number(value) & 0xffff;
    return undefined;
  };
  for (const raw of source.split(/\r?\n/)) {
    const text = raw.split(/[;；]/, 1)[0].trim();
    if (!text) continue;
    const label = /^\w+:/.test(text);
    if (label) dx = undefined;
    const line = text.replace(/^\w+:\s*/, '').toUpperCase();
    const match = /^([A-Z][A-Z0-9]*)\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, op, argument] = match;
    const operands = argument.split(',').map(value => value.trim());
    ops.add(op);
    if (['IN','OUT'].includes(op)) {
      const port = operands[op === 'IN' ? 1 : 0];
      const address = port === 'DX' ? dx : immediate(port);
      if (address !== undefined) ports.add(address); else unknown++;
    }
    if (/^(?:INT|INTO)$/.test(op)) interrupts = true;
    if (op !== 'LEA' && argument.includes('[') || /^(?:PUSH|POP|CALL|RET|LDS|LES|MOVS|STOS|LODS|CMPS|SCAS)/.test(op)) memory = true;
    if (op === 'MOV' && operands[0] === 'DX') dx = immediate(operands[1]);
    else if (/^J|^LOOP|^CALL|^INT|^RET|^(?:I?MUL|I?DIV|CWD)$/.test(op) ||
      op !== 'OUT' && /^(?:D[XLH])$/.test(operands[0] ?? '') ||
      op === 'XCHG' && /^(?:D[XLH])$/.test(operands[1] ?? '')) dx = undefined;
  }
  return { ops: [...ops], ports: [...ports], unknown, memory, interrupts };
}

const key = 'academy8086.hardware.v1';
export function loadHardware(): { active: HardwareSelection; saved: HardwareSelection[] } {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null');
    const valid = (item: HardwareSelection | null) => item && typeof item.id === 'string' &&
      typeof item.name === 'string' && executableProfile(item.kind) && validPpiBase(item.base) &&
      Number.isInteger(item.switches) && item.switches >= 0 && item.switches <= 255;
    if (stored) return { active: valid(stored.active) ? stored.active : hardwareProfiles[0],
      saved: Array.isArray(stored.saved) ? stored.saved.filter(valid).slice(0,16) : [] };
  } catch { /* recover from damaged local state */ }
  return { active: hardwareProfiles[0], saved: [] };
}
export function persistHardware(active: HardwareSelection, saved: HardwareSelection[]) {
  try { localStorage.setItem(key, JSON.stringify({ active, saved })); } catch { /* storage quota */ }
}
const names = ['PA','PB','PC','控制字'];
export const ppiDemo = (base: number) => '; 8255A：PA 输出、PB 输入，控制寄存器在基址 + 6\n' +
  ['MOV DX,' + '0' + (base+6).toString(16) + 'H', 'MOV AL,82H', 'OUT DX,AL',
    'MOV DX,'+'0'+base.toString(16)+'H', 'MOV AL,5AH', 'OUT DX,AL',
    'MOV DX,'+'0'+(base+2).toString(16)+'H', 'IN AL,DX', 'HLT'].join('\n') + '\n';

export function PpiMonitor({ state, base, snapshotLabel = '实时状态' }: {
  state: NonNullable<Probe['ppi']>; base: number; snapshotLabel?: string;
}) {
  const out = state.latch[0] & ~state.inputMask[0];
  return <div className="ppi-monitor" aria-label={snapshotLabel === '实时状态' ? '8255A 实时状态' : '8255A · ' + snapshotLabel}>
    <strong>8255A · Mode 0 · CW {hexh(state.control)} · {snapshotLabel}</strong>
    {names.slice(0,3).map((name, i) => <span key={name}>
      {name} {hexh(base+i*2,4)} · 输入掩码 {hexh(state.inputMask[i])} · 数据 {hexh((state.inputs[i]&state.inputMask[i])|(state.latch[i]&~state.inputMask[i]))}
    </span>)}
    <span className="ppi-leds" aria-label="PA 逻辑 LED">
      {Array.from({length:8},(_,i) => <i key={i} data-led-on={(out & (0x80>>i)) !== 0}
        title={'PA' + (7-i)}>{out & (0x80>>i) ? '●' : '○'}</i>)}
    </span>
  </div>;
}

export function HardwareLab({ current, saved, circuit, source, built, observed, close, apply, save, demo, parallel }: {
  current: HardwareSelection; saved: HardwareSelection[]; circuit: Circuit; source: string; built: boolean;
  observed: readonly Access[]; close: () => void; apply: (profile: HardwareSelection) => void;
  save: (profile: HardwareSelection) => void; demo: (profile: HardwareSelection) => void; parallel: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  const all = [...hardwareProfiles, ...saved];
  const [choice, setChoice] = useState(current);
  const [base, setBase] = useState(choice.base.toString(16).toUpperCase());
  const [switches, setSwitches] = useState(choice.switches.toString(16).toUpperCase());
  const [name, setName] = useState('');
  const summary = useMemo(() => analyzeRequirements(source), [source]);
  const runtime = new Map(observed.filter(access => access.kind.startsWith('io')).map(access => [access.address, access.device]));
  const ports = [...new Set([...summary.ports, ...runtime.keys()])];
  const ppi = all.find(profile => profile.kind === 'ppi' && ports.length && ports.every(port => ppiPorts(profile.base).includes(port)));
  const activePorts = current.kind === 'ppi' ? ppiPorts(current.base) : [];
  const mapped = (port: number) => activePorts.includes(port) ? '8255A ' + names[activePorts.indexOf(port)] :
    parallel && [0x378,0x379,0x37a].includes(port) ? 'MartyPC LPT' : '未配置';
  const candidate = {...choice, base: Number.parseInt(base,16), switches: Number.parseInt(switches,16)};
  const valid = executableProfile(choice.kind) && (choice.kind !== 'ppi' || /^[\da-f]{1,4}$/i.test(base) &&
    validPpiBase(candidate.base) && /^[\da-f]{1,2}$/i.test(switches));
  function choose(profile: HardwareSelection) {
    setChoice(profile); setBase(profile.base.toString(16).toUpperCase()); setSwitches(profile.switches.toString(16).toUpperCase());
  }
  return <dialog className="hardware-lab" ref={dialog} aria-label="硬件实验室" onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2><Icon name="chip" size={22}/>硬件实验室</h2><button onClick={close}>关闭</button></header>
    <div className="board-summary"><div><small>已连接实验板</small><strong>当前 · {current.name}</strong></div>
      <div><small>器件</small><strong>{circuit.instances.length}</strong></div>
      <div><small>网络</small><strong>{circuit.nets.length}</strong></div></div>
    <p className="board-address">SRAM　10000h–1FFFFh　·　{current.kind === 'max' ? 'MN/MX#=0 · 8288' : 'MN/MX#=1'}</p>
    <div className="hardware-columns">
      <div><h3>实验板配置</h3>
        <select aria-label="实验板配置" value={choice.id} onChange={e => choose(all.find(profile => profile.id === e.target.value)!)}>
          {all.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        </select>

        {!executableProfile(choice.kind) && <p>此实验板处于规划阶段，外设、地址译码和设备时钟尚未接入。</p>}
        {choice.kind === 'ppi' && <>
          <label>偶地址寄存器基址 <input aria-label="8255A 基址" value={base} onChange={event => setBase(event.target.value)} /></label>
          <label>PB 开关输入 <input aria-label="PB 开关输入" value={switches} onChange={event => setSwitches(event.target.value)} /></label>
          {valid ? <p>{ppiPorts(candidate.base).map((port,i) => names[i] + ' ' + hexh(port,4)).join(' · ')}</p>
            : <p>基址为 0000–FFF8h 内 8 的倍数，PB 输入为一个十六进制字节。</p>}
        </>}
        <div className="hardware-buttons"><button disabled={!valid} onClick={() => apply(candidate)}>应用并重新初始化</button>
          {choice.kind === 'ppi' && <button disabled={!valid} onClick={() => demo(candidate)}>装载 8255A 实验</button>}</div>
        {valid && <label>自定义板名称 <input aria-label="自定义板名称" maxLength={35} value={name} onChange={event => setName(event.target.value)} />
          <button disabled={!name.trim()} onClick={() => { const record = {...candidate, id:'saved-'+Date.now(), name:name.trim()}; save(record); choose(record); }}>保存自定义板</button></label>}
      </div>
      <div><h3>程序的硬件需求</h3>
        <p>{built ? '已编译程序 · 静态分析与实际观测分列' : '源码预览 · 编译后可结合实际执行记录核对'}</p>
        <p>{summary.memory ? '包含内存或堆栈表达式' : '未识别显式操作数访存'} · {summary.interrupts ? '含中断，检查向量和运行环境' : '未识别显式中断'}</p>
        <p>{summary.ops.slice(0,20).join(' · ') || '等待输入源码'}</p>
        <ul>{ports.map(port => <li key={port} data-host-port={port}>{hexh(port,4)} · {mapped(port)}
          {runtime.has(port) && ' · 实测 ' + (runtime.get(port) ?? '无设备')}</li>)}</ul>
        {!!summary.unknown && <p>有 {summary.unknown} 处端口需运行后确认。</p>}
        {ppi ? <p>建议 · {ppi.name} <button onClick={() => choose(ppi)}>选用推荐配置</button></p> :
          <p>{ports.some(port => mapped(port) === '未配置') ? '存在未配置端口。请核对实验板或修改基址。'
            : '可按实验目的选择最小或最大模式。'}</p>}
        <details><summary>当前器件与连接</summary><ul>{circuit.instances.map(item => <li key={item.ref}>{item.ref} {item.part.model} · {item.role}</li>)}</ul>
          <p>在完整电路检查器中可按网络查看实际对端引脚。</p></details>
      </div>
    </div>
  </dialog>;
}
