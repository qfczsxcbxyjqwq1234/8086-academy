import { useEffect, useState } from 'react';
import { boardIndex, decodeBank, memoryBoard, validateMemoryBoard } from './circuit/board.ts';
import { CircuitCanvas } from './circuit/CircuitCanvas.tsx';
import { hex, hexh, makeFrames, phases, waveform, type Frame, type MemoryRead } from './circuit/experiment.ts';
import { Inspector } from './circuit/Inspector.tsx';
import { filters, type Filter, type Selection } from './circuit/interaction.ts';
import { defaultLayout, type Layout } from './circuit/layout.ts';
import { validateCircuit } from './circuit/model.ts';
import { executeMemoryRead } from './circuit/nativeExperiment.ts';
import { PackageView } from './circuit/PackageView.tsx';

const views = [['schematic', '完整连接'], ['dynamic', '动态总线'], ['pinout', '真实引脚']] as const;
type View = typeof views[number][0];
const issues = [...validateCircuit(memoryBoard), ...validateMemoryBoard(memoryBoard)];
const noActivity = new Set<string>();
const layoutKey = 'academy8086.memory-board.layout.v1';

function savedLayout(): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey) ?? '{}');
    return Object.fromEntries(Object.entries(defaultLayout).map(([ref, at]) => [
      ref, Number.isFinite(saved[ref]?.x) && Number.isFinite(saved[ref]?.y) ? saved[ref] : at,
    ]));
  } catch { return defaultLayout; }
}

function Timing({ frame, phase, setPhase }: { frame?: Frame; phase: number; setPhase: (phase: number) => void }) {
  const signalIds = ['ALE', 'RD', 'DEN', 'DTR', 'MIO', 'WR', 'MEMSEL', 'CS_LO', 'CS_HI'];
  return <section className="timing" aria-label="读周期时序">
    <div className="phase-steps">
      {phases.map((name, i) => <button key={name} disabled={!frame} aria-pressed={!!frame && phase === i}
        onClick={() => setPhase(i)}>{name}<span>{['地址', '换向', '采样', '释放'][i]}</span></button>)}
      <svg className="waveform" viewBox="0 0 178 44" aria-label="ALE、RD#、DEN# 教学波形，边沿位置无比例">
        {frame && <rect x={29 + phase * 36} y="1" width="36" height="42" rx="2" />}
        {[29, 65, 101, 137, 173].map(x => <line key={x} x1={x} y1="1" x2={x} y2="43" />)}
        {Object.entries(waveform).map(([id, shapes], row) => {
          const y = 11 + row * 13;
          const yOf = (value: number) => y - value * 6;
          const points = shapes.map((shape, i) => {
            const x = 29 + i * 36;
            const transitions = shape.slice(1).map((value, j) =>
              `H${x + 36 * (j + 1) / shape.length}V${yOf(value)}`).join('');
            return `M${x},${yOf(shape[0])}${transitions}H${x + 36}`;
          });
          return <g key={id}><text x="2" y={y}>{boardIndex.nets.get(id)?.name}</text>{frame && <path d={points.join(' ')} />}</g>;
        })}
      </svg>
    </div>
    <div className="timing-detail">
      <div className="small-heading"><strong>{frame?.title ?? '等待执行'}</strong><span>Intel 最小模式教学模型</span></div>
      <p>{frame?.detail ?? '执行预置指令后，可逐个查看地址锁存、总线换向、数据返回与释放。'}</p>
      {frame?.flow && <div className="flow" data-testid="signal-flow"><strong>{frame.flow.value}</strong>
        <span>{frame.flow.from}</span><b>→</b><span>{frame.flow.through}</span><b>→</b><span>{frame.flow.to}</span></div>}
      <dl className="signal-table">
        {signalIds.map(id => <div key={id}><dt>{boardIndex.nets.get(id)?.name}</dt><dd>{frame?.signals[id] ?? '—'}</dd></div>)}
      </dl>
    </div>
    <div className="capture">
      <div className="small-heading"><strong>MartyPC 原始观测</strong><span>Intel8086</span></div>
      <dl>
        <div><dt>本拍总线状态</dt><dd data-testid="raw-bus">{frame?.raw.busState ?? '—'}</dd></div>
        <div><dt>周期刻度</dt><dd>{frame?.raw.tick ?? '—'}</dd></div>
        <div><dt>核心数据总线</dt><dd>{frame ? hexh(frame.raw.dataBus, 4) : '—'}</dd></div>
        <div><dt>核心读命令</dt><dd data-testid="raw-rd">{frame ? frame.raw.memoryReadCommandLow ? '低' : '高' : '—'}</dd></div>
      </dl>
    </div>
  </section>;
}

export function App() {
  const [view, setView] = useState<View>('schematic');
  const [selection, setSelection] = useState<Selection>({ type: 'chip', id: 'U1' });
  const [chip, setChip] = useState('U1');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState<Filter>('full');
  const [layout, setLayout] = useState<Layout>(savedLayout);
  const [odd, setOdd] = useState(false);
  const [read, setRead] = useState<MemoryRead>();
  const [frames, setFrames] = useState<Frame[]>([]);
  const [phase, setPhase] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const frame = frames[phase];
  const bank = read && decodeBank(read.address, read.capture[0].highByteEnabled ? 0 : 1);
  const ready = frames.length > 0;
  const finished = phase === phases.length - 1;
  const before = read?.before;
  const after = read?.after;
  const startedAfter = finished && after;

  useEffect(() => {
    try { localStorage.setItem(layoutKey, JSON.stringify(layout)); } catch { /* session layout remains usable */ }
  }, [layout]);
  useEffect(() => {
    if (!playing) return;
    if (finished) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setPhase(phase + 1), 1050);
    return () => window.clearTimeout(timer);
  }, [playing, phase, finished]);

  function select(next: Selection) {
    setSelection(next);
    if (next.type === 'chip') setChip(next.id);
    if (next.type === 'pin') setChip(next.endpoint.ref);
    if (next.type === 'chip' && filter === 'trace') setFilter('full');
  }
  function toggleBus(id: string) {
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function selectPhase(index: number) { setPlaying(false); setPhase(index); }
  function clear() { setRead(undefined); setFrames([]); setPhase(0); setPlaying(false); setError(undefined); }
  async function execute() {
    setBusy(true);
    clear();
    setView('dynamic');
    setFilter('active');
    try {
      const result = await executeMemoryRead(odd);
      setFrames(makeFrames(result));
      setRead(result);
    } catch (reason) {
      setError(`执行失败 · ${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setBusy(false);
    }
  }
  function startPlayback() {
    if (finished) setPhase(0);
    setPlaying(true);
  }

  return <main className="academy">
    <header className="app-bar">
      <div className="brand"><div className="brand-icon" aria-hidden="true">86</div><div><strong>8086 Academy</strong><span>电路实验工作台</span></div></div>
      <div className="board-name"><strong>最小模式存储器读周期</strong><span>64 KiB SRAM　/　双字节存储体</span></div>
      <div className="engine-badge"><i /> MartyPC · Intel8086</div>
    </header>
    <section className="control-bar" aria-label="实验控制">
      <div className="instruction"><span>预置指令</span><code>MOV AL, [BX]</code><small>8A 07</small></div>
      <label className="preset"><span>地址预置</span><select aria-label="地址预置" value={odd ? 'odd' : 'even'} disabled={busy}
        onChange={event => { clear(); setFilter('full'); setOdd(event.target.value === 'odd'); }}>
        <option value="even">BX = 0030h · 偶地址</option><option value="odd">BX = 0031h · 奇地址</option></select></label>
      <div className="playback">
        <button className="primary" disabled={busy} onClick={execute}>{busy ? '执行中…' : ready ? '↻ 重新执行' : '▶ 执行指令'}</button>
        <button disabled={!ready || playing} onClick={startPlayback}>播放</button>
        <button disabled={!playing} onClick={() => setPlaying(false)}>暂停</button>
        <button disabled={!ready || finished} onClick={() => selectPhase(phase + 1)}>单步</button>
        <button disabled={!ready || busy} onClick={() => { clear(); setFilter('full'); }}>复位</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </section>
    <div className="register-bar" aria-label="执行结果">
      <div><span>CS:IP</span><strong data-testid="csip">{before ? `${hex(before.cs, 4)}:${hex(before.ip, 4)}` : '1000:0100'}
        {startedAfter ? ` → ${hex(startedAfter.cs, 4)}:${hex(startedAfter.ip, 4)}` : ''}</strong></div>
      <div><span>物理地址</span><strong data-testid="address">{read ? hexh(read.address, 5) : '—'}</strong></div>
      <div><span>读事件</span><strong data-testid="access">{read ? `MEMR · ${hexh(read.value)}` : '—'}</strong></div>
      <div><span>SRAM · 片内地址</span><strong data-testid="bank">{bank ? `${bank.low === 0 ? 'U10 低字节' : 'U11 高字节'} · ${hexh(bank.row, 4)}` : '—'}</strong></div>
      <div><span>字节组选通</span><strong data-testid="a0bhe">{bank ? `A0=${bank.a0} · BHE#=${bank.bhe}` : '—'}</strong></div>
      <div><span>AL · 核心寄存器</span><strong data-testid="al">{startedAfter ? `${hexh(before!.al)} → ${hexh(startedAfter.al)}` : before ? hexh(before.al) : '—'}</strong></div>
    </div>
    <section className="work-area" aria-label="实验工作区">
      <div className="work-main">
        <div className="view-bar">
          <nav aria-label="电路视图">{views.map(([id, title]) => <button key={id} aria-pressed={view === id}
            onClick={() => { setView(id); if (id === 'schematic' && filter === 'active') setFilter('full'); }}>{title}</button>)}</nav>
          {view === 'pinout' ? <span className="mini-legend">DIP · 顶视图</span> :
            <div className="layers" aria-label="网络图层">{filters.map(([id, name]) => <button key={id}
              aria-pressed={filter === id} disabled={id === 'active' && !ready}
              onClick={() => setFilter(id)}>{name}</button>)}</div>}
        </div>
        {view !== 'pinout' && <div className="bus-bar">
          {memoryBoard.buses.map(bus => <button key={bus.id} data-bus-toggle={bus.id} aria-expanded={expanded.has(bus.id)}
            title={`${expanded.has(bus.id) ? '收起' : '展开'} ${bus.name}`}
            onClick={() => { select({ type: 'bus', id: bus.id }); toggleBus(bus.id); }}>
            {expanded.has(bus.id) ? '▾' : '▸'} {bus.name}</button>)}
          <span>同名网络标签相连 · 交叉无节点时不连</span>
        </div>}
        <div className={`canvas-area ${view === 'pinout' ? 'package-open' : ''}`} hidden={view === 'pinout'}>
          <CircuitCanvas layout={layout} moveChip={(ref, point) => setLayout(current => ({ ...current, [ref]: point }))}
            resetLayout={() => setLayout(defaultLayout)} selection={selection} select={select} filter={filter}
            expanded={expanded} toggleBus={toggleBus} active={view === 'dynamic' ? frame?.active ?? noActivity : noActivity}
            phase={view === 'dynamic' ? frame?.phase : undefined} />
        </div>
        {view === 'pinout' && <div className="canvas-area package-open"><PackageView key={chip}
          instance={boardIndex.instances.get(chip)!} selection={selection} select={select} /></div>}
        {view === 'dynamic' && <Timing frame={frame} phase={phase} setPhase={selectPhase} />}
      </div>
      <Inspector chip={chip} selection={selection} select={select} expanded={expanded} toggleBus={toggleBus} issues={issues}
        trace={() => { if (view === 'pinout') setView('schematic'); setFilter('trace'); }}
        openPackage={() => setView('pinout')} frame={frame} />
    </section>
    <footer className="status-bar"><span>DS = 1000h{read && `　·　实验 RAM ${read.ram.map(([address, value]) =>
      `${hexh(address, 5)}=${hexh(value)}`).join(' / ')}`}</span>
      <span>波形源 · Intel 1979 图 4-7　 |　接线源 · 图 4-12 与器件数据手册</span></footer>
  </main>;
}
