import { useState, type CSSProperties } from 'react';
import { hex, hexh } from '../circuit/experiment.ts';
import { accessNames, ioOutcomeNames, type Build, type Entry, type Probe, type Registers } from './types.ts';

import { Icon } from '../ui/Icon.tsx';
import { Splitter } from './IdeLayout.tsx';

const flagInfo = [
  ['CF', 0, '无符号进位或借位'], ['PF', 2, '结果低字节中 1 的个数为偶数'],
  ['AF', 4, '低四位之间有进位或借位'], ['ZF', 6, '结果为零'],
  ['SF', 7, '结果最高位为 1'], ['TF', 8, '允许单步陷阱'], ['IF', 9, '允许可屏蔽外部中断'],
  ['DF', 10, '字符串指令更新 SI/DI 的方向'], ['OF', 11, '有符号运算结果超出当前位宽'],
] as const;
const arithmetic = new Set(['ADD', 'ADC', 'SUB', 'SBB', 'CMP', 'INC', 'DEC', 'NEG']);
const logic = new Set(['AND', 'OR', 'XOR', 'TEST']);
export function instructionKind(entry?: Entry) {
  const mnemonic = entry?.instruction.trim().split(/\s+/)[0]?.toUpperCase() ?? '';
  if (/^(PUSH|POP|CALL|RET|IRET|INT)/.test(mnemonic)) return 'stack';
  if (/^(J|LOOP|HLT)/.test(mnemonic)) return 'branch';
  if (mnemonic === 'IN' || mnemonic === 'OUT') return 'io';
  if (arithmetic.has(mnemonic) || logic.has(mnemonic) || /^(MUL|DIV|I?DIV|I?MUL|SH|SA|RO|RC)/.test(mnemonic)) return 'alu';
  if (entry?.access.some(event => event.kind === 'read' || event.kind === 'write')) return 'memory';
  return 'transfer';
}
function flagExplanation(entry?: Entry) {
  if (!entry) return '选择时间轴中的一条指令可查看位变化。';
  const mnemonic = entry.instruction.trim().split(/\s+/)[0]?.toUpperCase();
  if (arithmetic.has(mnemonic) || logic.has(mnemonic)) {
    const reasons: Record<string, [string, string]> = {
      CF: ['无进位或借位', '出现进位或借位'], PF: ['结果低字节的 1 为奇数', '结果低字节的 1 为偶数'],
      AF: ['低四位无进借位', '低四位发生进借位'], ZF: ['本次结果非零', '本次结果为零'],
      SF: ['结果最高位为 0', '结果最高位为 1'], OF: ['有符号运算未溢出', '有符号运算溢出'],
    };
    const logical = logic.has(mnemonic);
    const changes = flagInfo.flatMap(([name, bit]) => {
      const before = (entry.before.flags >> bit) & 1;
      const after = (entry.after.flags >> bit) & 1;
      if (before === after || !reasons[name]) return [];
      const meaning = logical && name === 'AF' ? '8086 对该位未定义' :
        logical && (name === 'CF' || name === 'OF') ? '逻辑运算清零该位' : reasons[name][after];
      return [name + ' ' + before + '→' + after + '，' + meaning];
    });
    const basis = mnemonic === 'CMP' ? 'CMP 用减法结果设置算术标志，操作数保持原值。'
      : logical ? '逻辑运算更新 SF、ZF、PF，并清零 CF 与 OF。AF 未定义。'
        : '按运算结果设置算术标志。INC 和 DEC 保持 CF。';
    return changes.length ? changes.join('。') + '。' + basis : basis;
  }
  if (/^(CL|ST|CM|POP|SAH|IRET|INT)/.test(mnemonic))
    return '此类指令可直接改变控制位、恢复 FLAGS，或在进入中断时清除 TF / IF。上方列出核心实测的每一位。';
  if (instructionKind(entry) === 'alu') return '标志的定义取决于指令和计数或操作数位宽。硬件未定义位只显示核心观测。';
  return '上方的位来自 MartyPC 的指令前后快照。';
}
const registerInfo: Record<string, string> = {
  ax: '累加器，可分为 AH、AL', bx: '基址或数据寄存器，可分为 BH、BL',
  cx: '计数或数据寄存器，可分为 CH、CL', dx: '数据或 I/O 端口寄存器，可分为 DH、DL',
  cs: '代码段', ds: '默认数据段', ss: '堆栈段', es: '附加数据段',
  ip: '指令偏移', sp: '堆栈顶偏移', bp: '基指针', si: '源变址', di: '目的变址',
};
export function CpuPanel({ state, entry, formatControl = false, split, resize, snapshotLabel }: { state?: Probe; entry?: Entry; snapshotLabel?: string; formatControl?: boolean; split?: number; resize?: (value: number) => void }) {
  const [binary, setBinary] = useState(false);
  const format = (value: number, bytes = 2) => binary && formatControl
    ? value.toString(2).padStart(bytes * 8, '0') : hex(value, bytes * 2);
  const registers = entry?.after ?? state?.registers;
  function field(name: keyof Registers, big = false) {
    const previous = entry?.before[name];
    const value = registers?.[name];
    const changed = previous !== undefined && value !== previous;
    return <div key={changed ? name + entry?.sequence : name} className={'reg-cell' + (changed ? ' changed' : '')} data-register={name} title={registerInfo[name]}>
      <div><span>{name.toUpperCase()}</span><b>{value === undefined ? '····' : format(value)}</b></div>
      {changed && <small>{format(previous)} → {format(value!)}</small>}
      {big && value !== undefined && <small>{name[0].toUpperCase()}H {format(value >> 8, 1)}　{name[0].toUpperCase()}L {format(value & 255, 1)}</small>}
    </div>;
  }
  return <section className="bench-panel cpu-panel" aria-label="CPU 状态">
    <header className="panel-bar"><strong><Icon name="chip" size={15}/>CPU 状态</strong>{snapshotLabel && <span>{snapshotLabel}</span>}{formatControl && <button aria-pressed={binary} onClick={() => setBinary(value => !value)}>{binary ? "二进制" : "十六进制"}</button>}<code>{registers ? hex(registers.cs, 4) + ':' + hex(registers.ip, 4) : '····:····'}</code></header>
    <div className={'cpu-scroll' + (split ? ' cpu-split' : '')} style={split ? {'--reg-fr': split + 'fr', '--flag-fr': (100-split) + 'fr'} as CSSProperties : undefined}>
      <div className="reg-container"><div className="register-group">通用寄存器</div><div className="reg-grid">
        {(['ax', 'bx', 'cx', 'dx'] as const).map(name => field(name, true))}
        </div><div className="register-group">段寄存器</div><div className="reg-grid">
        {(['cs', 'ds', 'ss', 'es'] as const).map(name => field(name))}
      </div><div className="register-group">指针与变址</div><div className="reg-grid">
        {(['ip', 'sp', 'bp', 'si', 'di'] as const).map(name => field(name))}
      </div></div>
      {split && resize && <Splitter name="调整寄存器和 FLAGS" axis="y" value={split} min={43} max={82} resize={resize} />}
      <div className="flag-container"><div className="flags-heading"><strong>FLAGS</strong><code>{registers ? hex(registers.flags, 4) + 'h' : '—'}</code></div>
      <div className="flag-grid">{flagInfo.map(([name, bit, description]) => {
        const value = registers && (registers.flags >> bit) & 1;
        const before = entry && (entry.before.flags >> bit) & 1;
        const changed = !!entry && before !== value;
        return <div key={name} data-flag={name} className={changed ? 'changed' : ''} title={description}>
          <span>{name}</span><b>{registers ? changed ? before + '→' + value : value : '—'}</b>
        </div>;
      })}</div>
      <p className="flag-help">{flagExplanation(entry)}</p></div>
    </div>
  </section>;
}

export function MemoryPanel({ state, entry, build, jump, error, current, staged = false, snapshotLabel }: {
  state?: Probe; entry?: Entry; build?: Build; jump: (query: string) => void; error?: string; current?: number; staged?: boolean; snapshotLabel?: string;
}) {
  const [tab, setTab] = useState<'hex' | 'stack' | 'access'>('hex');
  const [query, setQuery] = useState('1000:0030');
  const touched = new Map<number, { kind: string; before: number; after: number }>();
  for (const event of entry?.access ?? []) for (const value of event.memory) {
    touched.set(value.address, { ...value, kind: event.kind });
  }
  const stack = new Set(state?.stack.flatMap(([, address]) => [address, (address + 1) & 0xfffff]));
  const start = state?.memoryStart ?? 0;
  const programStart = build?.imageStart ?? 0;
  function region(address: number) {
    if (stack.has(address)) return 'stack';
    const point = build?.points.find(item => item.address === address);
    if (point?.data) return 'data';
    if (address >= programStart && address < programStart + (build?.imageLength ?? 0)) {
      const recent = build?.points.filter(candidate => candidate.address <= address).at(-1);
      return recent?.data ? 'data' : 'code';
    }
    return touched.has(address) ? 'data' : '';
  }
  return <section className="bench-panel memory-panel" aria-label="内存与堆栈">
    <header className="panel-bar"><nav aria-label="内存工具">
      {([['hex', '内存'], ['stack', '堆栈'], ['access', '访问记录']] as const).map(([id, label]) =>
        <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>)}</nav>{snapshotLabel && tab !== 'access' && <span>{snapshotLabel}</span>}</header>
    {tab === 'hex' && <>
      <form className="memory-jump" onSubmit={event => { event.preventDefault(); jump(query); }}>
        <input aria-label="内存地址" value={query} onChange={e => setQuery(e.target.value)} placeholder="物理地址或段:偏移" />
        <button>跳转</button><small>{state ? hexh(start, 5) : '等待装载'}{current !== undefined && ' · 访问 ' + hexh(current, 5)}</small>
      </form>
      {error && <p className="memory-error" role="alert">{error}</p>}
      <div className="hex-legend">{staged && <b>指令执行前 · 高亮为当前访问</b>}<span>代码</span><span>数据</span><span>栈</span><span>读</span><span>写入</span></div>
      {state && <div className="hex-scroll">
        <table className="hex-table"><thead><tr><th>地址</th>{Array.from({ length: 16 }, (_, i) => <th key={i}>{hex(i, 1)}</th>)}<th>ASCII</th></tr></thead>
          <tbody>{Array.from({ length: 16 }, (_, i) => {
            const offset = i * 16;
            const line = state.memory.slice(offset, offset + 16);
            return <tr key={i}><th>{hex(start + offset, 5)}</th>{line.map((byte, j) => {
              const address = start + offset + j;
              const mark = touched.get(address);
              const title = mark ? (mark.kind === 'write' ? '写入 ' : '读取 ') + hex(mark.before) + ' → ' + hex(mark.after) +
                (entry?.line ? ' · 第 ' + entry.line + ' 行' : '') : hexh(address, 5);
              return <td key={j} data-address={hex(address, 5)} className={region(address) + (mark ? ' mem-' + mark.kind : '')}
                title={title}>{hex(byte)}</td>;
            })}<td className="ascii">{line.map(byte => byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '·').join('')}</td></tr>;
          })}</tbody></table>
      </div>}
    </>}
    {tab === 'stack' && <div className="hex-scroll stack-scroll"><p>{state ? 'SS:SP = ' + hex(state.registers.ss, 4) + ':' + hex(state.registers.sp, 4) : '等待装载'}</p>
      <table className="stack-table"><thead><tr><th>偏移</th><th>物理位置</th><th>字</th></tr></thead>
        <tbody>{state?.stack.map(([off, address, value], i) => <tr key={off} data-stack={i}>
          <td>{i === 0 ? 'SP → ' : ''}{hexh(off, 4)}</td><td>{hexh(address, 5)}</td><td>{hexh(value, 4)}</td></tr>)}</tbody></table></div>}
    {tab === 'access' && <div className="hex-scroll access-scroll">
      {(entry?.access ?? []).filter(event => event.kind !== 'fetch').map((event, i) =>
        <div key={i}><strong>{accessNames[event.kind]} · {hexh(event.address, event.kind.startsWith('io') ? 4 : 5)}</strong>
          <small>{event.segment} · {event.width * 8} 位 · {hexh(event.value, event.width * 2)}</small>
          {event.ioLanes?.map(lane => <code key={lane.port}>{hexh(lane.port, 4)} · {lane.lane === 'low' ? 'D7–D0' : 'D15–D8'}
            {' · ' + hexh(lane.value) + ' · ' + ioOutcomeNames[lane.outcome]}{lane.device && ' · ' + lane.device}</code>)}
          {event.memory.map(byte => <code key={byte.address}>{hexh(byte.address, 5)}　{hex(byte.before)} → {hex(byte.after)}</code>)}
        </div>)}
      {!entry?.access.some(event => event.kind !== 'fetch') && <p>当前指令没有操作数访存或端口访问。</p>}
    </div>}
  </section>;
}

const teachingPaths = {
  alu: ['操作数', 'ALU', '结果寄存器', 'FLAGS'],
  transfer: ['源操作数', '内部数据通路', '目标操作数'],
  memory: ['有效地址', 'BIU', '外部总线', '操作数'],
  stack: ['SS:SP', 'BIU 地址生成', '堆栈字', 'SP / 控制流'],
  branch: ['条件 / FLAGS', '执行单元', 'CS:IP', '指令队列'],
  io: ['DX / 立即数', 'I/O 总线周期', 'AL / AX', '端口设备'],
};
export function CpuFlow({ entry, port }: { entry?: Entry; port?: number | null }) {
  const kind = instructionKind(entry);
  const changed = entry && Object.keys(entry.before).filter(name => entry.before[name as keyof Registers] !== entry.after[name as keyof Registers]);
  return <section className="bench-panel flow-panel">
    <header className="panel-bar"><strong>8086 内部数据流</strong><span>教学路径</span></header>
    {entry ? <div className="flow-content">
      <code>{entry.instruction}</code><div className="flow-boxes">
        {teachingPaths[kind].map((part, i) => <div key={part}>{i > 0 && <span aria-hidden>→</span>}<b>{part}</b></div>)}
      </div>
      <dl><dt>核心寄存器变化</dt><dd>{changed?.map(name => name.toUpperCase()).join(' · ') || '无'}</dd>
        <dt>操作数总线活动</dt><dd>{entry.access.filter(e => e.kind !== 'fetch').map(e => accessNames[e.kind]).join(' · ') || '无'}</dd>
        {kind === 'io' && <><dt>MartyPC LPT 数据寄存器</dt><dd>{port == null ? '未接入' : hexh(port)}</dd></>}</dl>
    </div> : <div className="empty-panel">执行一条指令后查看数据流。</div>}
  </section>;
}
