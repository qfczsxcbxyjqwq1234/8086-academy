import { useEffect, useMemo, useState } from 'react';
import { boardIndex, memoryBoard, validateMemoryBoard } from '../circuit/board.ts';
import { CircuitCanvas } from '../circuit/CircuitCanvas.tsx';
import { hex, hexh, phases, type Phase } from '../circuit/experiment.ts';
import { Inspector } from '../circuit/Inspector.tsx';
import { filters, type Filter, type Selection } from '../circuit/interaction.ts';
import { defaultLayout, type Layout } from '../circuit/layout.ts';
import { indexCircuit, validateCircuit, type Circuit } from '../circuit/model.ts';
import { PackageView } from '../circuit/PackageView.tsx';
import type { Motion } from '../circuit/propagation.ts';
import { teachingFrame } from './bus.ts';
import { accessNames, ioOutcomeNames, type Access, type Entry } from './types.ts';

const issues = [...validateCircuit(memoryBoard), ...validateMemoryBoard(memoryBoard)];
const empty = new Set<string>();
const layoutName = 'academy8086.memory-board.layout.v1';
function loadLayout(circuit = memoryBoard, key = layoutName): Layout {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    const locations = Object.fromEntries(circuit.instances.map((instance, i) =>
      [instance.ref, defaultLayout[instance.ref] ?? {x: i < 13 ? 1850 : 2170, y: 60 + ((i - 11 + 3) % 3) * 400}]));
    return Object.fromEntries(Object.entries(locations).map(([ref, fallback]) => [ref,
      Number.isFinite(saved[ref]?.x) && Number.isFinite(saved[ref]?.y) ? saved[ref] : fallback]));
  } catch { return defaultLayout; }
}

type BusFrame = ReturnType<typeof teachingFrame>;

export function EventChooser({ entry, eventIndex, choose, disabled }: {
  entry?: Entry; eventIndex: number; choose: (index: number) => void; disabled?: boolean;
}) {
  return <label className="event-select">本步总线事件 <select aria-label="总线事件" disabled={disabled} value={eventIndex} onChange={e => choose(Number(e.target.value))}>
    <option value={-1}>无选中事件</option>
    {entry?.access.map((event, i) => <option key={i} value={i}>
      {accessNames[event.kind]} · {hexh(event.address, event.kind.startsWith('io') ? 4 : 5)}
    </option>)}
  </select></label>;
}

export function Waveform({ frame, setPhase }: { frame: BusFrame; setPhase: (phase: Phase) => void }) {
  const { phase, waveform } = frame;
  const start = 57;
  const column = 107;
  return <svg className="bench-wave" viewBox={`0 0 500 ${30 + waveform.length * 23}`} role="img" aria-label="T1 到 T4 总线教学波形">
    <title>按所选板的 Intel 读写周期排列的教学波形，横向边沿无时间比例</title>
    {phases.map((key, i) => <g key={key} onClick={() => setPhase(key)} className="bench-wave-phase">
      <rect className={phase === key ? 'wave-current' : ''} x={start + i * column} width={column} y="0" height={28 + waveform.length * 23} />
      <line x1={start + i * column} x2={start + i * column} y1="0" y2={28 + waveform.length * 23} />
      <text x={start + (i + .5) * column} y="16" textAnchor="middle">{key}</text>
    </g>)}
    {waveform.map(({ id, label, states: shape }, row) => {
      const y = 39 + row * 23;
      const level = (value: number) => y - value * 9;
      const paths = shape.map((states, i) => {
        const x = start + i * column;
        const edges = states.slice(1).map((value, j) => 'H' + (x + column * (j + 1) / states.length) + 'V' + level(value));
        return 'M' + x + ' ' + level(states[0]) + edges.join('') + 'H' + (x + column);
      });
      return <g key={id} data-signal={id} data-level={frame.signals[id]} className="bench-wave-signal"><text x="6" y={y}>{label}</text><path d={paths.join(' ')} /></g>;
    })}
  </svg>;
}

export function BusPanel({ event, frame, setPhase, entry, circuit, playing, togglePlay, phaseLocked, playLocked }: {
  event?: Access; frame?: BusFrame; setPhase: (phase: Phase) => void; entry?: Entry;
  circuit: Circuit; playing: boolean; togglePlay: () => void; phaseLocked: boolean; playLocked: boolean;
}) {
  const phase = frame?.phase;
  return <section className="bench-panel bus-panel" aria-label="总线时序">
    <header className="panel-bar"><strong>{frame?.title ?? '总线时序'}</strong><span>{circuit.title} · 教学模型</span></header>
    {!frame || !event ? <div className="empty-panel">选择一项真实总线事件。取指预取可以手动查看。</div> : <div className="bus-content">
      <div className="bus-phases">{phases.map(key => <button aria-pressed={phase === key} key={key}
        disabled={phaseLocked} onClick={() => setPhase(key)}>{key}</button>)}
        <button disabled={playLocked && !playing} onClick={togglePlay}>{playing ? '暂停时序' : '播放时序'}</button></div>
      <div className="bus-summary">
        <div><span>源代码</span><strong>{entry?.line ? '第 ' + entry.line + ' 行' : '未映射'}</strong></div>
        <div><span>总线数值</span><strong>{hexh(event.value, event.width * 2)}</strong></div>
        <div><span>A0 / BHE#</span><strong data-testid="bus-banks">{frame.bank.a0} / {frame.bank.bhe}</strong></div>
        <div><span>目标</span><strong>{frame.destination}{frame.row !== undefined && ' · 片内 ' + hexh(frame.row, 4)}</strong></div>
      </div>
      {entry && !frame.io && <p className="address-calc">
        {(() => {
          const name = /Stack/i.test(event.segment) ? 'ss' : /Extra/i.test(event.segment) ? 'es' : /Code/i.test(event.segment) ? 'cs' : 'ds';
          const segment = name === 'cs' ? entry.instructionCs : entry.before[name];
          const base = segment << 4;
          const offset = (event.address - base) & 0xfffff;
          return offset <= 0xffff
            ? name.toUpperCase() + ':' + hex(offset, 4) + ' → (' + hex(segment, 4) + 'h × 10h + ' + hexh(offset, 4) + ') mod 100000h = ' + hexh(event.address, 5)
            : '读取到的物理地址 ' + hexh(event.address, 5) + ' · ' + event.segment;
        })()}
      </p>}
      <div className="bus-path">{frame.paths.map((path, index) => <span key={path}>{index > 0 && ' → '}{path}</span>)}</div>
      <Waveform frame={frame} setPhase={setPhase} />
      {event.ioLanes?.map(lane => <p key={lane.port} className="address-calc">
        {hexh(lane.port, 4)} · {lane.lane === 'low' ? 'D7–D0' : 'D15–D8'} · {hexh(lane.value)} · {ioOutcomeNames[lane.outcome]}
        {lane.device && ' · ' + lane.device}</p>)}
      <div className="bus-comparison">
        <div className="signal-grid"><h3>板级信号</h3>
          {[...frame.waveform.map(({ id, label }) => ({ id, label })),
            ...circuit.nets.filter(net => ['CS_LO', 'CS_HI', 'PPI_CS', 'PPI_MATCH'].includes(net.id) && frame.signals[net.id])
              .map(net => ({ id: net.id, label: net.name }))].map(({ id, label }) => <div key={id}>
            <span>{label}</span><code data-logic={frame.signals[id]}>{frame.signals[id]}</code></div>)}</div>
        <div className="raw-block"><h3>MartyPC 周期观测</h3>
          {frame.raw ? <dl><dt>拍号 / 状态</dt><dd>{frame.raw.tick} · {frame.raw.busState}</dd>
            <dt>物理地址字段</dt><dd>{hexh(frame.raw.address, 5)}</dd>
            <dt>核心数据总线</dt><dd>{hexh(frame.raw.dataBus, 4)}</dd>
            <dt>读命令 / 写命令</dt><dd>{frame.raw.readActive ? '激活' : '释放'} / {frame.raw.writeActive ? '激活' : '释放'}</dd>
            <dt>ALE / 高位组选通</dt><dd>{Number(frame.raw.ale)} / {Number(frame.raw.highByteEnabled)}</dd></dl>
            : <p>核心在此指令窗口中未留下该拍记录。</p>}
        </div>
      </div>
    </div>}
  </section>;
}

export function BoardPanel({ packageOnly, event, frame, setPackage, activeChips, circuit = memoryBoard, boardId = '', motion }: {
  circuit?: Circuit; boardId?: string; motion?: Motion;
  packageOnly: boolean; event?: Access; frame?: BusFrame; setPackage: (open: boolean) => void; activeChips?: ReadonlySet<string>;
}) {
  const storage = boardId ? layoutName + '.' + boardId : layoutName;
  const index = useMemo(() => circuit === memoryBoard ? boardIndex : indexCircuit(circuit), [circuit]);
  const faults = useMemo(() => circuit === memoryBoard ? issues : validateCircuit(circuit), [circuit]);
  const [selection, setSelection] = useState<Selection>({ type: 'chip', id: 'U1' });
  const [chip, setChip] = useState('U1');
  const [layout, setLayout] = useState(() => loadLayout(circuit, storage));
  const [filter, setFilter] = useState<Filter>('full');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  function select(next: Selection) {
    setSelection(next);
    if (next.type === 'chip') { setChip(next.id); if (filter === 'trace') setFilter('full'); }
    if (next.type === 'pin') setChip(next.endpoint.ref);
  }
  function toggleBus(id: string) {
    const change = new Set(expanded);
    if (change.has(id)) change.delete(id);
    else change.add(id);
    setExpanded(change);
  }
  useEffect(() => { try { localStorage.setItem(storage, JSON.stringify(layout)); } catch { /* local storage may be disabled */ } }, [layout, storage]);
  return <div className="work-area bench-board">
    <div className="work-main">
      <div className="view-bar"><strong>{packageOnly ? '器件封装' : circuit.title}</strong>
        {!packageOnly && <div className="layers" aria-label="网络图层">{filters.map(([id, name]) =>
          <button key={id} aria-pressed={filter === id} disabled={id === 'active' && !frame}
            onClick={() => setFilter(id)}>{name}</button>)}</div>}</div>
      {!packageOnly && <div className="bus-bar">{circuit.buses.map(bus =>
        <button key={bus.id} data-bus-toggle={bus.id} aria-expanded={expanded.has(bus.id)} onClick={() => {
          select({ type: 'bus', id: bus.id }); toggleBus(bus.id);
        }}>{expanded.has(bus.id) ? '▾ ' : '▸ '}{bus.name}</button>)}
        {frame && <span title={frame.paths.join(' → ')}>{frame.title} · {frame.phase}</span>}</div>}
      {!packageOnly && motion && frame && <div className="signal-route" data-testid="signal-route">{frame.paths.join(' → ')}</div>}
      <div className="canvas-area" hidden={packageOnly}>
        <CircuitCanvas circuit={circuit} event={event} motion={motion} layout={layout} moveChip={(ref, point) => setLayout(layout => ({ ...layout, [ref]: point }))}
          resetLayout={() => setLayout(loadLayout(circuit, '__academy_layout_defaults__'))} selection={selection} select={select} filter={frame || filter !== 'active' ? filter : 'full'}
          expanded={expanded} toggleBus={toggleBus} active={frame?.active ?? empty} phase={frame?.phase} activeChips={activeChips}
          dataDirection={frame?.write ? 'write' : 'read'} />
      </div>
      {packageOnly && <div className="canvas-area package-open"><PackageView key={chip}
        instance={index.instances.get(chip)!} selection={selection} select={select} /></div>}
    </div>
    <Inspector circuit={circuit} chip={chip} selection={selection} select={select} expanded={expanded} toggleBus={toggleBus} issues={faults}
      trace={() => { setPackage(false); setFilter('trace'); }} openPackage={() => setPackage(true)} frame={frame} />
  </div>;
}
