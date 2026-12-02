import { useState, type ReactNode } from 'react';
import { SystemDiagram } from './SystemDiagrams.tsx';
import type { Graphic } from './content/index.ts';

const hex = (n: number, pad = 2) => n.toString(16).toUpperCase().padStart(pad, '0') + 'H';
type Node = { label: string; sub: string; x: number; y: number; w: number; description: string };

const cpu: Node[] = [
  { label: 'BIU', sub: '总线接口部件', x: 49, y: 75, w: 162, description: '输入有 EU 的访存请求、段与偏移以及外部数据。输出物理地址、控制信号和预取字节。相关寄存器有 CS、DS、SS、ES、IP。' },
  { label: '指令队列', sub: '最多 6 字节', x: 49, y: 159, w: 162, description: 'BIU 添入指令字节，EU 按顺序取出。控制转移后旧预取字节失效。' },
  { label: 'EU', sub: '执行部件', x: 345, y: 75, w: 162, description: '从队列取指令字节，译码并调度。输出寄存器更新或对 BIU 的读写请求。' },
  { label: 'ALU', sub: '算术逻辑单元', x: 345, y: 159, w: 162, description: '接收操作数，计算算术或逻辑结果。相关指令还更新 CF、OF、ZF 等标志。' },
  { label: '寄存器', sub: '操作数与状态', x: 345, y: 243, w: 162, description: '通用寄存器保存操作数与结果。FLAGS 反映状态，SP、BP、SI、DI 常用于寻址或堆栈。' },
];
const system: Node[] = [
  { label: 'CPU', sub: '取指 · 译码 · 执行', x: 49, y: 78, w: 168, description: '按机器指令工作，通过总线发出访问，读取或写入寄存器、内存和外设。' },
  { label: '主存', sub: 'ROM / RAM', x: 343, y: 48, w: 170, description: '保存指令和数据。读周期由被选中的存储器向 CPU 送数据。' },
  { label: 'I/O 接口', sub: '设备控制与状态', x: 343, y: 157, w: 170, description: '连接 CPU 与外设，负责数据、状态和控制信号的交接。' },
  { label: '外设', sub: '输入与输出', x: 343, y: 247, w: 170, description: '通过接口发送输入、接收输出或报告状态。' },
];
const layers: Node[] = [
  { label: '芯片 / 局部', sub: '8086 AD0–AD15', x: 42, y: 53, w: 220, description: '看 CPU 邻近的真实连接，例如 8086 的 AD 引脚到 8282 与 8286。' },
  { label: '板级 / 系统', sub: '扩展槽与模块', x: 162, y: 146, w: 220, description: '看主板和扩展模块之间约定的电气与时序，例如课件中的 ISA。' },
  { label: '外部 / 设备', sub: '系统至外设', x: 302, y: 238, w: 220, description: '看机器之间或机器与设备之间的连接，例如课件中的 RS-232。' },
];

function Graph({ kind }: { kind: 'cpu' | 'system' | 'layers' }) {
  const nodes = kind === 'cpu' ? cpu : kind === 'layers' ? layers : system;
  const [active, setActive] = useState(0);
  const routes = kind === 'cpu' ? ['M130 133 V159','M211 187 H278 V103 H345','M426 133 V159','M440 217 V243','M410 243 V217'] :
    kind === 'layers' ? ['M150 111 v17 h120 v18','M272 204 v17 h140 v17'] :
    ['M217 104 H280 V76 H343','M217 105 H280 V187 H343','M428 215 V247'];
  const scores = kind === 'cpu' ? [[0, 1], [1, 2], [2, 3], [3, 4], [3, 4]] :
    kind === 'layers' ? [[0, 1], [1, 2]] : [[0, 1], [0, 2], [2, 3]];
  return <div className="learn-graphic graph-box">
    <div className="graphic-label">{kind === 'cpu' ? '8086 / 内部结构示意' : kind === 'layers' ? 'BUS / 连接层次' : 'SYSTEM / 存储程序结构'}</div>
    <svg viewBox="0 0 562 323" role="group" aria-label="可点击工程结构图" className="architecture-graph">
      <rect className="graph-outline" x="24" y="23" width="514" height="287" rx="12" />
      {kind === 'cpu' && <><text className="graph-tag" x="54" y="54">BUS INTERFACE</text><text className="graph-tag" x="350" y="54">EXECUTION</text></>}
      {routes.map((path, i) => <path key={path} d={path} className={scores[i]?.includes(active) ? 'route-lit' : 'route-idle'} />)}
      {nodes.map((node, index) => <g key={node.label} className={active === index ? 'graph-node graph-selected' : 'graph-node'} role="button"
        aria-label={node.label} aria-pressed={active === index} tabIndex={0} onClick={() => setActive(index)}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setActive(index); } }}>
        <rect x={node.x} y={node.y} width={node.w} height="58" rx="8" />
        <circle cx={node.x + node.w - 14} cy={node.y + 14} r="3" />
        <text x={node.x + 15} y={node.y + 24}>{node.label}</text>
        <text x={node.x + 15} y={node.y + 44} className="graph-node-sub">{node.sub}</text>
      </g>)}
    </svg>
    <div className="graphic-caption" aria-live="polite"><b>{nodes[active].label}</b><span>{nodes[active].description}</span></div>
  </div>;
}

const history = [
  ['1946', 'ENIAC', '早期电子计算机', '由庞大的电子线路承担运算。课件用它作为计算机发展概况的起点。'],
  ['1971', '4004', '4 位微处理器', '将处理器功能集成到芯片上。第 72 页展示器件与计算器应用。'],
  ['1978', '8086', '16 位阶段', '20 位地址，16 位外部数据总线。第 74 页展示后续 8088 与 IBM PC 的联系。'],
  ['32 位阶段', '80386', '后续 x86', '课件以 80386 与后续机型说明微型机的发展。'],
];

function Evolution() {
  const [selected, setSelected] = useState(0);
  const current = history[selected];
  return <div className="learn-graphic experiment-widget">
    <div className="graphic-label">计算机发展时间线</div>
    <div className="evolution-timeline">{history.map(([year, chip], index) => <button key={chip} aria-pressed={index === selected}
      onClick={() => setSelected(index)}><small>{year}</small><strong>{chip}</strong></button>)}</div>
    <div className="graphic-caption"><b>{current[2]}</b><span>{current[3]}</span></div>
  </div>;
}

function BusDemo() {
  const [mode, setMode] = useState<'read' | 'write'>('read');
  const [phase, setPhase] = useState(0);
  const phases = ['T1 · 地址', 'T2 · 命令', 'T3 · 数据', 'T4 · 结束'];
  const write = mode === 'write';
  const desc = [
    'CPU 给出地址，ALE 为地址锁存提供控制。', write ? '写命令有效，CPU 一侧准备驱动数据。' : '读命令有效，目标被选中并准备驱动线路。',
    write ? 'CPU 经数据收发器向 SRAM 传送待写数据。' : 'SRAM 经数据收发器把数据返回 CPU。', '控制信号撤销，本次访问结束。',
  ];
  return <div className="learn-graphic experiment-widget">
    <div className="graphic-label">最小模式 / 无等待状态 / 教学示意</div>
    <div className="graphic-buttons"><button aria-pressed={!write} onClick={() => setMode('read')}>存储器读</button>
      <button aria-pressed={write} onClick={() => setMode('write')}>存储器写</button></div>
    <svg viewBox="0 0 560 151" role="img" aria-label="总线三组信号示意" className="architecture-graph">
      {[['地 址', 34], ['控 制', 76], ['数 据', 118]].map(([name, y], index) => <g key={name}>
        <text x="85" y={Number(y) + 5} className="graph-tag" textAnchor="middle">{name}</text>
        <line x1="140" x2="500" y1={y} y2={y} className={index === Math.min(2, phase) && phase < 3 ? 'route-lit' : 'route-idle'} />
        <text className="bus-token" x={index === 0 || write || index === 1 ? 464 : 152} y={Number(y) - 6}>
          {index === 0 ? '10030H' : index === 1 ? write ? 'WR#' : 'RD#' : phase === 2 ? write ? '→ 5B' : '5A ←' : 'Z'}
        </text>
      </g>)}
    </svg>
    <div className="graphic-buttons">{phases.map((label, index) => <button key={label} aria-pressed={phase === index}
      onClick={() => setPhase(index)}>{label}</button>)}</div>
    <div className="graphic-caption" aria-live="polite"><b>{phases[phase]}</b><span>{desc[phase]}</span></div>
  </div>;
}

const bases = [2, 8, 10, 16] as const;
const baseNames = ['二进制', '八进制', '十进制', '十六进制'];
function magnitude(text: string, base: number) {
  const cleaned = text.trim().toUpperCase();
  if (!/^-?[0-9A-F]+(?:\.[0-9A-F]+)?$/.test(cleaned) || cleaned.length > 30) return;
  const negative = cleaned.startsWith('-');
  const [whole, fraction = ''] = cleaned.replace(/^-/, '').split('.');
  const digits = Array.from(whole + fraction, value => parseInt(value, 16));
  if (digits.some(value => value >= base)) return;
  const radix = BigInt(base);
  return { top: digits.reduce((current, digit) => current * radix + BigInt(digit), 0n),
    bottom: radix ** BigInt(fraction.length), negative };
}
function asBase(ratio: NonNullable<ReturnType<typeof magnitude>>, base: number) {
  const radix = BigInt(base);
  let remainder = ratio.top % ratio.bottom;
  let fraction = '';
  for (let i = 0; remainder && i < 20; i++) {
    const part = remainder * radix;
    fraction += (part / ratio.bottom).toString(base);
    remainder = part % ratio.bottom;
  }
  return (ratio.negative && ratio.top !== 0n ? '-' : '') + (ratio.top / ratio.bottom).toString(base).toUpperCase() +
    (fraction ? '.' + fraction.toUpperCase() : '') + (remainder ? '…' : '');
}
function Radix() {
  const [value, setValue] = useState('117.8125');
  const [base, setBase] = useState(10);
  const ratio = magnitude(value, base);
  return <div className="learn-graphic experiment-widget">
    <div className="graphic-label">位权与进制</div>
    <div className="graphic-form"><label>原始值 <input aria-label="进制原始值" value={value} onChange={event => setValue(event.target.value)} /></label>
      <label>原始基数 <select aria-label="原始基数" value={base} onChange={event => setBase(Number(event.target.value))}>
        {bases.map((option, i) => <option value={option} key={option}>{baseNames[i]}</option>)}</select></label></div>
    <div className="graphic-buttons"><button onClick={() => { setBase(2); setValue('101.11'); }}>101.11B</button>
      <button onClick={() => { setBase(8); setValue('34.6'); }}>34.6O</button>
      <button onClick={() => { setBase(10); setValue('6.25'); }}>6.25D</button></div>
    {ratio ? <div className="graphic-metrics" aria-live="polite">{bases.map((key, i) => <div key={key}><small>{baseNames[i]}</small><b>{asBase(ratio, key)}</b></div>)}</div>
      : <p className="graphic-caption">输入当前进制允许使用的数字。小数请使用半角点。</p>}
  </div>;
}

function Bits({ start }: { start: number }) {
  const [value, setValue] = useState(start);
  const signed = value >= 128 ? value - 256 : value;
  const magnitude = value & 127;
  const signedMagnitude = value >= 128 ? '-' + magnitude : String(magnitude);
  const ones = value >= 128 ? '-' + (255 - value) : String(value);
  const isBcd = (value >> 4) < 10 && (value & 15) < 10;
  return <div className="learn-graphic experiment-widget">
    <div className="graphic-label">8 位位模式 / 点击翻转</div>
    <div className="bit-buttons">{Array.from({ length: 8 }, (_, index) => 7 - index).map(bit => <button key={bit}
      aria-label={'第 ' + bit + ' 位'} aria-pressed={Boolean(value & (1 << bit))} onClick={() => setValue(value ^ (1 << bit))}>
      <small>b{bit}</small><strong>{value >> bit & 1}</strong></button>)}</div>
    <div className="graphic-buttons"><button onClick={() => setValue(210)}>D2H</button>
      <button onClick={() => setValue(66)}>42H</button><button onClick={() => setValue(175)}>AFH</button></div>
    <div className="graphic-metrics" aria-live="polite"><Metric name="十六进制">{hex(value)}</Metric><Metric name="无符号">{value}</Metric>
      <Metric name="原码">{signedMagnitude}</Metric><Metric name="反码">{ones}</Metric>
      <Metric name="补码">{signed}</Metric><Metric name="压缩 BCD">{isBcd ? '' + (value >> 4) + (value & 15) : '非法'}</Metric></div>
  </div>;
}
function Metric({ name, children }: { name: string; children: ReactNode }) {
  return <div><small>{name}</small><b>{children}</b></div>;
}
function HexCalc({ logic }: { logic: boolean }) {
  const [a, setA] = useState(logic ? '00FF' : '7F');
  const [b, setB] = useState(logic ? '5555' : '01');
  const [op, setOp] = useState('XOR');
  const valid = new RegExp('^[0-9a-f]{1,' + (logic ? 4 : 2) + '}$', 'i');
  const x = parseInt(a, 16), y = parseInt(b, 16);
  const result = logic ? (op === 'AND' ? x & y : op === 'OR' ? x | y : op === 'NOT' ? ~x : x ^ y) & 65535 : (x + y) & 255;
  const overflow = ((x ^ y) & 128) === 0 && ((x ^ result) & 128) !== 0;
  return <div className="learn-graphic experiment-widget">
    <div className="graphic-label">{logic ? '按位逻辑 / 16 位' : 'ALU / 8 位教学计算'}</div>
    <div className="graphic-form"><label>操作数 A <input aria-label="操作数 A" value={a} onChange={event => setA(event.target.value)} /></label>
      <b>{logic ? op : '+'}</b><label>操作数 B <input aria-label="操作数 B" disabled={logic && op === 'NOT'} value={b} onChange={event => setB(event.target.value)} /></label></div>
    <div className="graphic-buttons">{logic ? ['AND', 'OR', 'XOR', 'NOT'].map(item => <button key={item} aria-pressed={op === item}
      onClick={() => setOp(item)}>{item}</button>) : <><button onClick={() => { setA('7F'); setB('01'); }}>7FH ＋ 01H</button>
      <button onClick={() => { setA('FF'); setB('01'); }}>FFH ＋ 01H</button></>}</div>
    {valid.test(a) && (logic && op === 'NOT' || valid.test(b)) ? <div className="graphic-metrics" aria-live="polite">
      <Metric name="结果">{hex(result, logic ? 4 : 2)}</Metric>
      {logic ? <Metric name="按位结果">{result.toString(2).padStart(16, '0').match(/.{4}/g)?.join(' ')}</Metric>
        : <><Metric name="CF">{Number(x + y > 255)}</Metric><Metric name="OF">{Number(overflow)}</Metric><Metric name="ZF">{Number(result === 0)}</Metric></>}</div>
      : <p className="graphic-caption">请输入有效的十六进制操作数。</p>}
  </div>;
}
function Characters({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  const character = Array.from(value)[0];
  const point = character?.codePointAt(0) ?? 0;
  const bytes = Array.from(new TextEncoder().encode(character ?? ''), byte => hex(byte)).join(' ');
  return <div className="learn-graphic experiment-widget">
    <div className="graphic-label">字符 / 编码 / 字节</div>
    <div className="graphic-form"><label>输入一个字符 <input aria-label="字符输入" value={value}
      onChange={event => setValue(event.target.value)} /></label>
      <div className="graphic-buttons"><button onClick={() => setValue('A')}>A</button><button onClick={() => setValue('中')}>中</button>
      <button onClick={() => setValue('\n')}>LF</button><button onClick={() => setValue('\r')}>CR</button></div></div>
    <div className="graphic-metrics"><Metric name="Unicode">{character ? 'U+' + point.toString(16).toUpperCase().padStart(4, '0') : '—'}</Metric>
      <Metric name="ASCII">{character && point < 128 ? hex(point) : '—'}</Metric><Metric name="UTF-8 字节">{bytes || '—'}</Metric></div>
  </div>;
}
export function Diagram({ kind, lesson }: { kind: Graphic; lesson?: string }) {
  if (kind === 'system' || kind === 'cpu' || kind === 'layers') return <Graph kind={kind} />;
  if (kind === 'history') return <Evolution />;
  if (kind === 'bus') return <BusDemo />;
  if (kind === 'radix') return <Radix />;
  if (kind === 'bits') return <Bits start={lesson === 'decimal' ? 66 : 210} />;
  if (kind === 'characters') return <Characters initial={lesson === 'chinese' ? '中' : 'A'} />;
  if (kind === 'logic' || kind === 'alu') return <HexCalc logic={kind === 'logic'} />;
  return <SystemDiagram kind={kind} />;
}
