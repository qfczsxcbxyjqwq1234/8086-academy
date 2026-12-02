import { useState, type ReactNode } from 'react';

const digits = (value: number, width: number) => value.toString(16).toUpperCase().padStart(width, '0') + 'H';
const parse = (value: string) => Number.parseInt(value, 16);
function HexInput({ name, value, set, width }: { name: string; value: string; set: (text: string) => void; width: number }) {
  return <label>{name}<input aria-label={name} value={value} maxLength={width}
    onChange={event => { if (/^[0-9a-f]*$/i.test(event.target.value)) set(event.target.value.toUpperCase()); }} /></label>;
}
function Panel({ name, children }: { name: string; children: ReactNode }) {
  return <div className="learn-graphic experiment-widget"><div className="graphic-label">{name} · 教学模型</div>{children}</div>;
}
function Readout({ title, children }: { title: string; children: ReactNode }) {
  return <div className="graphic-caption" aria-live="polite"><b>{title}</b><span>{children}</span></div>;
}
const led = (value: string | number) => <code className="system-led">{value}</code>;

function Addresses() {
  const [segment, setSegment] = useState('1000');
  const [offset, setOffset] = useState('0030');
  const base = parse(segment) * 16;
  const result = base + parse(offset);
  return <Panel name="地址加法器">
    <div className="graphic-form">
      <HexInput name="段值" value={segment} set={setSegment} width={4}/>
      <HexInput name="偏移" value={offset} set={setOffset} width={4}/>
      <button onClick={() => { setSegment('1001'); setOffset('0020'); }}>相同物理地址</button>
      <button onClick={() => { setSegment('FFFF'); setOffset('0010'); }}>20 位回绕</button>
    </div>
    <svg className="system-trace" viewBox="0 0 560 128" role="img" aria-label="段值左移和地址加法">
      <path d="M124 41 H256 L290 64 H522 M124 94 H256 L290 64"/>
      <circle cx="290" cy="64" r="16"/>
      <text x="25" y="45">段值 × 10H</text><text x="25" y="99">16 位偏移</text>
      <text x="284" y="68">+</text><text x="342" y="48">20 位地址输出</text>
    </svg>
    <Readout title="物理地址">{segment && offset ? digits(base, 5) + ' + ' + digits(parse(offset), 4) + ' → ' + digits(result & 0xfffff, 5) : '输入十六进制段值与偏移。'}</Readout>
  </Panel>;
}
function Queue() {
  const [capacity, setCapacity] = useState(6);
  const [bytes, setBytes] = useState<number[]>([]);
  const [sequence, setSequence] = useState(0x100);
  const [status, setStatus] = useState('选择预取，把下一批代码字节送入队列。');
  const free = capacity - bytes.length;
  const amount = capacity === 6 && sequence % 2 === 0 ? 2 : 1;
  return <Panel name="BIU 预取 / EU 消费">
    <div className="graphic-buttons">
      {[6, 4].map(value => <button key={value} aria-pressed={capacity === value} onClick={() => { setCapacity(value); setBytes([]); setSequence(0x100); }}>
        {value === 6 ? '8086' : '8088'}</button>)}
      <button disabled={free < (capacity === 6 ? 2 : 1)} onClick={() => {
        setBytes([...bytes, ...Array.from({ length: amount }, (_, index) => sequence + index)]);
        setSequence(sequence + amount); setStatus('BIU 把代码字节送入队尾。格子显示代码偏移。');
      }}>预取</button>
      <button disabled={!bytes.length} onClick={() => { setBytes(bytes.slice(1)); setStatus('EU 从队头消费一个代码字节。'); }}>取走一字节</button>
      <button onClick={() => { setBytes([]); setSequence(sequence < 0x200 ? 0x203 : 0x100); setStatus('转移使旧预取失效。新偏移处重新填充队列。'); }}>模拟跳转</button>
    </div>
    <div className="system-cells">{Array.from({ length: capacity }, (_, index) => <div key={index}>
      <small>{index === 0 ? '队头 → EU' : '槽位 ' + (index + 1)}</small>{led(bytes[index] === undefined ? '空' : digits(bytes[index],4))}
    </div>)}</div>
    <Readout title={bytes.length + ' / ' + capacity}>{status} 总线争用与时钟不在本图模拟。</Readout>
  </Panel>;
}
function Registers() {
  const [high, setHigh] = useState('12');
  const [low, setLow] = useState('34');
  return <Panel name="AX 字节视图">
    <div className="graphic-form"><HexInput name="AH（高字节）" value={high} set={setHigh} width={2}/>
      <HexInput name="AL（低字节）" value={low} set={setLow} width={2}/></div>
    <div className="system-cells">{[high, low].map((value, index) =>
      <div key={index}><small>{index === 0 ? '位 15–8' : '位 7–0'}</small>{led(value ? parse(value).toString(2).padStart(8, '0') : '—')}</div>)}</div>
    <Readout title="AX">{high && low ? digits(parse(high) * 256 + parse(low),4) : '填写 AH 和 AL。'}</Readout>
  </Panel>;
}
const commands = [
  ['中断应答','INTA#'], ['I/O 读','IORC#'], ['I/O 写','IOWC# / AIOWC#'], ['停机','无数据传输命令'],
  ['代码取指','MRDC#'], ['存储器读','MRDC#'], ['存储器写','MWTC# / AMWC#'], ['无总线操作','无数据传输命令'],
];
const cpuPins = [[24,'INTA#','QS1'],[25,'ALE','QS0'],[26,'DEN#','S0'],[27,'DT/R','S1'],[28,'M/IO','S2'],[29,'WR#','LOCK#'],[30,'HLDA','RQ/GT1#'],[31,'HOLD','RQ/GT0#']];
function Mode() {
  const [mode, setMode] = useState(false);
  const [opcode, setCode] = useState(5);
  return <Panel name="最小 / 最大模式对照">
    <div className="graphic-buttons"><button aria-pressed={!mode} onClick={() => setMode(false)}>最小模式</button>
      <button aria-pressed={mode} onClick={() => setMode(true)}>最大模式</button></div>
    <div className="system-cells">{cpuPins.map(([pin, min, max]) => <div key={pin}>
      <small>{pin} 脚</small>{led(mode ? max : min)}</div>)}</div>
    {mode ? <><div className="graphic-buttons" aria-label="8288 状态">{commands.map((row, i) =>
      <button key={row[0]} aria-pressed={opcode === i} onClick={() => setCode(i)}>{i.toString(2).padStart(3,'0')}</button>)}</div>
      <Readout title={commands[opcode][0]}>{led(commands[opcode][1])} S2/S1/S0 到命令的译码，实际输出仍受 8288 配置与定时。</Readout></>
      : <Readout title="MN/MX = 1">CPU 直接输出基本控制信号。完整最小模式电路可用于追踪上述引脚。</Readout>}
  </Panel>;
}
function Lane() {
  const [a, setA] = useState(0);
  const [b, setB] = useState(0);
  return <Panel name="双字节存储体">
    <div className="graphic-buttons"><button onClick={() => setA(1-a)}>A0 = {a}</button>
      <button onClick={() => setB(1-b)}>BHE# = {b}</button></div>
    <svg className="system-trace" viewBox="0 0 560 137" role="img" aria-label="高低字节数据线">
      <path className={a === 0 ? 'active' : ''} d="M89 66 H191 V35 H463" />
      <path className={b === 0 ? 'active' : ''} d="M89 66 H191 V103 H463" />
      <text x="25" y="70">8086</text><text x="230" y="28">D7–D0</text><text x="230" y="95">D15–D8</text>
      <text x="470" y="38">低字节组</text><text x="470" y="107">高字节组</text>
    </svg>
    <Readout title="选通结果">{['两组同时选通', '仅低字节组', '仅高字节组', '不选任何组'][a * 2 + b]}。完整片选还取决于地址译码和周期类型。</Readout>
  </Panel>;
}
function LogicParts({ latch }: { latch: boolean }) {
  const [input, setInput] = useState(0);
  const [saved, setSaved] = useState(0);
  const [enabled, setEnabled] = useState(true);
  const [drive, setDrive] = useState(true);
  const [variant, setVariant] = useState(false);
  const [pull, setPull] = useState(false);
  const [other, setOther] = useState('Z');
  const output = latch ? (variant || !enabled ? saved : input) : input;
  const chipOut = drive ? String(output) : 'Z';
  const wire = chipOut !== 'Z' && other !== 'Z' && chipOut !== other ? '争用' :
    chipOut !== 'Z' ? chipOut : other !== 'Z' ? other : pull ? '1（弱上拉）' : '浮空';
  function changeInput() {
    const next = 1 - input; setInput(next);
    if (latch && enabled && !variant) setSaved(next);
  }
  function changeGate() {
    if (!variant && enabled) setSaved(input);
    setEnabled(!enabled);
  }
  return <Panel name={latch ? 'D 触发器与 8282 透明锁存' : '8286 三态与线路偏置'}>
    <div className="graphic-buttons">
      <button onClick={changeInput}>{latch ? 'D' : '驱动输入'} = {input}</button>
      {latch ? <><button onClick={() => { setVariant(!variant); setSaved(input); }}>{variant ? '边沿 D 触发器' : '8282 透明锁存'}</button>
        {variant ? <button onClick={() => setSaved(input)}>产生上升沿</button>
          : <button onClick={changeGate}>STB = {Number(enabled)}</button>}</> :
        <button onClick={() => setVariant(!variant)}>T = {Number(!variant)} · {variant ? 'B→A' : 'A→B'}</button>}
      <button onClick={() => setDrive(!drive)}>OE# = {Number(!drive)}</button>
      {!latch && <><button aria-pressed={pull} onClick={() => setPull(!pull)}>弱上拉</button>
        <label>其他驱动 <select value={other} onChange={event => setOther(event.target.value)}><option>Z</option><option>0</option><option>1</option></select></label></>}
    </div>
    <div className="system-cells"><div><small>输入端</small>{led(input)}</div>
      <div><small>{latch ? '保存的 Q' : '传输方向'}</small>{led(latch ? output : variant ? 'B→A' : 'A→B')}</div>
      <div><small>芯片引脚输出</small>{led(chipOut)}</div>
      {!latch && <div><small>共享线状态</small>{led(wire)}</div>}</div>
    <Readout title={latch ? '判断采样' : '判断驱动'}>{latch ? '改变 D 后观察 Q；关闭输出允许时，可保留内部 Q。' :
      '禁用后输出为 Z。另一端和弱上拉仍可决定导线电平。'}</Readout>
  </Panel>;
}
function Timing({ waits }: { waits: boolean }) {
  const [count, setCount] = useState(0);
  const [operation, setOperation] = useState(0);
  const [selected, setSelected] = useState(0);
  const kind = ['存储器读','存储器写','I/O 读','I/O 写'];
  const write = (operation & 1) === 1;
  const t = ['T1','T2','T3', ...Array.from({length: count}, (_, i) => 'Tw' + (i + 1)), 'T4'];
  const cell = 455 / t.length;
  const label = selected === 0 ? 'ALE 脉冲与地址锁存。' : selected === 1 ? (write ? 'CPU 驱动写数据并建立写命令。' : '准备接收外部读数据。') :
    selected === t.length-1 ? '结束读写，释放对应控制。' : selected === 2 ? '典型数据传输阶段。' : '等待 READY，保持这一次访问条件。';
  return <Panel name="8086 最小模式波形">
    <div className="graphic-buttons">{kind.map((name,i) => <button aria-pressed={operation===i} key={name} onClick={() => setOperation(i)}>{name}</button>)}
      {waits && <label>额外 Tw <input type="range" aria-label="等待拍数" min="0" max="3" value={count}
        onChange={event => { setCount(Number(event.target.value)); setSelected(0); }} />{count}</label>}</div>
    <svg className="system-trace system-wave" viewBox="0 0 555 145" role="img" aria-label="带相位的读写波形">
      <rect x={83+selected*cell} y={0} width={cell} height={141} />
      {t.map((phase,i) => <g key={phase}><line x1={83+i*cell} x2={83+i*cell} y1={0} y2={141}/><text x={88+i*cell} y={17}>{phase}</text></g>)}
      <text x={20} y={43}>ALE</text><text x={20} y={76}>{write ? 'WR#' : 'RD#'}</text><text x={20} y={115}>AD</text>
      <path className="active" d={'M83 55 h'+cell*.15+' v-17 h'+cell*.6+' v17 H538'}/>
      <path d={'M83 68 H'+(83+cell*1.24)+' v17 H'+(538-cell*.21)+' v-17 H538'}/>
      <path d={'M83 108 l7 -8 h'+(cell-14)+' l7 8 -7 8 h-'+(cell-14)+' Z'}/>
      {(() => { const start = 83+cell*(write?1.2:2.15); return <path className="active" d={'M'+start+' 108 l7 -8 H'+(531-cell*.19)+' l7 8 -7 8 H'+(start+7)+' Z'}/>; })()}
      <text x={90} y={135}>地址</text><text x={230} y={135}>{write ? 'CPU → 外部' : '外部 → CPU'} · {operation > 1 ? 'M/IO=0' : 'M/IO=1'}</text>
    </svg>
    <div className="graphic-buttons">{t.map((phase,i) => <button key={phase} aria-pressed={selected===i} onClick={() => setSelected(i)}>{phase}</button>)}</div>
    <Readout title={t[selected]}>{label}</Readout>
  </Panel>;
}
function Endian() {
  const [low, setLow] = useState('12');
  const [high, setHigh] = useState('34');
  const [odd, setOdd] = useState(false);
  return <Panel name="小端字与总线拍">
    <div className="graphic-form"><HexInput name="首地址字节" value={low} set={setLow} width={2}/>
      <HexInput name="下一个地址字节" value={high} set={setHigh} width={2}/>
      <button aria-pressed={odd} onClick={() => setOdd(!odd)}>{odd ? '奇地址起点' : '偶地址起点'}</button></div>
    <div className="system-cells">
      <div><small>首地址</small>{led(odd ? '10031H · 高通道' : '10030H · 低通道')}</div>
      <div><small>下一个地址</small>{led(odd ? '10032H · 低通道' : '10031H · 高通道')}</div>
      <div><small>访问次数</small>{led(odd ? 2 : 1)}</div>
    </div>
    <Readout title="读出的字">{low && high ? digits(parse(high)*256+parse(low),4) : '填写两个字节。'}</Readout>
  </Panel>;
}
export function SystemDiagram({ kind }: { kind: string }) {
  switch (kind) {
    case 'segment': return <Addresses />;
    case 'queue': return <Queue />;
    case 'registers': return <Registers />;
    case 'mode': return <Mode />;
    case 'lane': return <Lane />;
    case 'logic-base': return <LogicParts latch={false} />;
    case 'latch': return <LogicParts latch />;
    case 'wait': return <Timing waits />;
    case 'bus2': return <Timing waits={false} />;
    case 'endian': return <Endian />;
    default: return null;
  }
}
