import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { boardIndex, memoryBoard } from './board.ts';
import { boardView, buildSymbols, bundledAnchors, indexAnchors, routeSpine, type Anchor, type Layout, type Point } from './layout.ts';
import { endpointKey, indexCircuit, type Circuit, type Kind } from './model.ts';
import { matchesLayer, type Filter, type Selection } from './interaction.ts';
import { Pulse, useMotionClock } from './SignalMotion.tsx';
import { flowPlan, isParticipating, propagationPath, type Motion } from './propagation.ts';
import type { Access } from '../workbench/types.ts';
import type { Phase } from './experiment.ts';

type View = typeof boardView;
type Drag = { mode: 'pan' | 'chip'; id: number; start: Point; view: View; ref?: string; original?: Point };
const preferredSpines: Record<string, number> = {
  ad: 392, status: 352, addr: 1391, data: 1150, BHE_CPU: 344, LBHE: 738,
  ALE: 43, RD: 75, WR: 60, MIO: 96, DEN: 797, DTR: 819, CLK: 18,
  RESET: 34, READY: 51, MEMSEL: 1150, CS_LO: 1454, CS_HI: 1468,
};
const colors: Record<Kind, string> = {
  mux: 'var(--ui-violet)', address: 'var(--ui-blue)', data: 'var(--ui-teal)', control: 'var(--ui-accent-text)',
  power: 'var(--ui-muted)', clock: 'var(--ui-clock)',
};
const activate = (event: KeyboardEvent<SVGGElement>, fn: () => void) => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fn(); }
};

interface Props {
  circuit?: Circuit; event?: Access; motion?: Motion;
  layout: Layout; moveChip: (ref: string, at: Point) => void; resetLayout: () => void;
  selection: Selection; select: (selection: Selection) => void; filter: Filter;
  expanded: ReadonlySet<string>; toggleBus: (id: string) => void; active: ReadonlySet<string>;
  phase?: Phase;
  activeChips?: ReadonlySet<string>;
  dataDirection?: 'read' | 'write';
}

export function CircuitCanvas(props: Props) {
  const { circuit = memoryBoard, event, motion, layout, moveChip, resetLayout, selection, select, filter, expanded, toggleBus, active, phase, activeChips, dataDirection = 'read' } = props;
  const [view, setView] = useState<View>(() => circuit.instances.length > 11 ? {...boardView,w:2290} : boardView);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  useMotionClock(svg, motion);
  const index = useMemo(() => circuit === memoryBoard ? boardIndex : indexCircuit(circuit), [circuit]);
  const flows = useMemo(() => flowPlan(circuit, active, event, phase), [circuit, active, event, phase]);
  const liveRefs = new Set([...flows.values()].flatMap(flow => flow.flatMap(direction => [direction.from, direction.to])));
  const symbols = useMemo(() => buildSymbols(circuit.instances, layout), [circuit, layout]);
  const anchors = useMemo(() => indexAnchors(symbols), [symbols]);
  const bitGroups = useMemo(() => new Map(circuit.buses.flatMap(bus =>
    bus.bits.map((id, bit) => [id, { bus, bit }] as const))), [circuit]);
  const selectedNet = selection.type === 'net' ? selection.id :
    selection.type === 'pin' ? index.byPin.get(endpointKey(selection.endpoint))?.id : undefined;
  const selectedBus = selection.type === 'bus' ? selection.id : undefined;
  const selectedChip = selection.type === 'chip' ? selection.id : undefined;
  const isSelected = (id: string) => selectedNet === id || (!!selectedBus && bitGroups.get(id)?.bus.id === selectedBus);
  const visible = (kind: Kind, id: string) => id === selectedNet ||
    (filter === 'trace' ? isSelected(id) : filter === 'active' ? active.has(id) : matchesLayer(kind, filter));

  function fromClient(event: { clientX: number; clientY: number }) {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }
  function zoom(multiplier: number, center = { x: view.x + view.w / 2, y: view.y + view.h / 2 }) {
    const factor = Math.min(4800, Math.max(315, view.w * multiplier)) / view.w;
    setView({ x: center.x - (center.x - view.x) * factor, y: center.y - (center.y - view.y) * factor,
      w: view.w * factor, h: view.h * factor });
  }
  function begin(event: PointerEvent, ref?: string) {
    if (event.button !== 0) return;
    event.stopPropagation();
    const symbol = ref && symbols.find(item => item.instance.ref === ref);
    if (ref) select({ type: 'chip', id: ref });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { mode: symbol ? 'chip' : 'pan', id: event.pointerId,
      start: fromClient(event), view, ref, original: symbol ? { x: symbol.x, y: symbol.y } : undefined };
  }
  function moving(event: PointerEvent) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const at = fromClient(event);
    if (current.mode === 'chip' && current.ref && current.original) {
      moveChip(current.ref, { x: Math.round(current.original.x + at.x - current.start.x),
        y: Math.round(current.original.y + at.y - current.start.y) });
    } else {
      setView({ ...current.view, x: view.x - at.x + current.start.x, y: view.y - at.y + current.start.y });
    }
  }
  function fit() {
    const x = Math.min(0, ...symbols.map(s => s.x - 100));
    const y = Math.min(0, ...symbols.map(s => s.y - 50));
    const w = Math.max(boardView.w, ...symbols.map(s => s.x + s.width + 97)) - x;
    const h = Math.max(boardView.h, ...symbols.map(s => s.y + s.height + 54)) - y;
    setView({ x, y, w, h });
  }

  function label(point: Anchor | Point, name: string, offset: number) {
    const left = 'side' in point && point.side === 'left';
    const x = point.x + (left ? -offset : offset);
    return <g transform={`translate(${x} ${point.y})`}>
      <path className="short-wire" d={`M${left ? offset : -offset} 0H0`} />
      <text className="wire-label" x={left ? -3 : 3} y={-3} textAnchor={left ? 'end' : 'start'}>{name}</text>
    </g>;
  }
  function drawWire(id: string, name: string, kind: Kind, points: Anchor[], bundled: boolean,
    highlighted: boolean, live: boolean, onSelect: () => void, onExpand?: () => void, memberIds = [id]) {
    if (!points.length) return null;
    const trunks = bundled ? bundledAnchors(points) : points;
    const average = trunks.reduce((sum, point) => sum + point.x, 0) / trunks.length;
    const bit = bitGroups.get(id);
    const preferred = bit ? (preferredSpines[bit.bus.id] ?? average) + (bit.bit - (bit.bus.width - 1) / 2) * 4.3 :
      preferredSpines[id.replace(/-live$/, '')] ?? average;
    const local = kind === 'power' || trunks.length < 2;
    const route = local ? { paths: [], joins: [], labelled: trunks, legs: [] } : routeSpine(trunks, preferred, symbols);
    const tags = route.labelled.length === trunks.length || route.paths.length < 2 ? trunks : route.labelled;
    const caption = route.joins[0];
    const captionLift = ({ CLK: 15, READY: 0, RESET: 7, DEN: 2, DTR: 12 } as Record<string, number>)[id] ?? 0;
    function flowDirection(ref: string) {
      if (event) return 0;
      if (phase === 'T1' && kind === 'mux') return ref === 'U1' ? 1 : ['U3', 'U4', 'U5'].includes(ref) ? -1 : 0;
      if (phase === 'T1' && kind === 'address') return ['U3', 'U4', 'U5'].includes(ref) ? 1 : -1;
      const direction = dataDirection === 'write' ? -1 : 1;
      if (phase === 'T3' && kind === 'data') return ['U10', 'U11'].includes(ref) ? direction : -direction;
      if (phase === 'T3' && kind === 'mux') return ['U6', 'U7'].includes(ref) ? direction : ref === 'U1' ? -direction : 0;
      return 0;
    }
    const prop = motion && motion.effects !== 'off' && live ? memberIds.flatMap(netId => flows.get(netId) ?? []) : [];
    const pairs = [...new Map(prop.map(flow => [flow.from + ':' + flow.to + ':' + flow.kind, flow])).values()];
    const pulses = pairs.slice(0, motion?.effects === 'low' && !highlighted ? 1 : 8).flatMap(flow => {
      const source = route.legs.find(leg => (leg.end as Anchor).ref === flow.from);
      const sink = route.legs.find(leg => (leg.end as Anchor).ref === flow.to);
      return source && sink ? [{ ...flow, path: propagationPath(source, sink) }] : [];
    });
    return <g key={id} className={`eda-net ${bundled ? 'bundled' : ''} ${highlighted ? 'is-selected' : ''} ${live ? 'is-live' : ''}`}
      style={{ color: live ? "var(--ui-orange-deep)" : colors[kind] }} data-net={id} role="button" tabIndex={0}
      aria-label={bundled ? `总线 ${name}` : `网络 ${name}`}
      onPointerDown={event => event.stopPropagation()} onClick={onSelect}
      onKeyDown={event => activate(event, onSelect)} onDoubleClick={onExpand}>
      <title>{name}{bundled ? ' · 双击展开位线' : ''}</title>
      {route.paths.map((path, i) => <g key={i}><path className="wire-visible" d={path} /><path className="wire-hit" d={path} /></g>)}
      {route.joins.map(p => <circle key={p.y} className="junction" cx={p.x} cy={p.y} r={bundled ? 4.5 : 2.7} />)}
      {live && route.legs.map(({ end, bend }, i) => {
        const direction = flowDirection((end as Anchor).ref);
        const distance = Math.hypot(bend.x - end.x, bend.y - end.y);
        if (!direction || distance < 23) return null;
        const position = (fraction: number) =>
          `${end.x + (bend.x - end.x) * fraction} ${end.y + (bend.y - end.y) * fraction}`;
        return <path key={i} className="wire-arrow" d={`M${position(direction === 1 ? .29 : .69)}L${position(direction === 1 ? .69 : .29)}`}
          markerEnd="url(#eda-arrow)" />;
      })}
      {motion && pulses.map(flow => <g key={motion.key + ':' + flow.from + ':' + flow.to + ':' + flow.kind}
        data-flow-from={flow.from} data-flow-to={flow.to} data-flow-net={id} pointerEvents="none">
        <Pulse path={flow.path} kind={flow.kind} order={flow.order} motion={motion} />
      </g>)}
      {bundled && bundledAnchors(points).map((point, index) => <path key={index} className="bus-comb"
        d={`M${point.x} ${point.top}V${point.bottom}`} />)}
      {tags.map((point, i) => <g key={i}>{label(point as Anchor, name, kind === 'power' ? 7 : 12)}</g>)}
      {!local && caption && (!bit || highlighted || live || bundled) && <text className="wire-label spine-label"
        transform={`translate(${caption.x + 4} ${caption.y - 7 - captionLift})`}>{name}</text>}
    </g>;
  }

  return <div className="schematic-shell">
    <svg ref={svg} className="eda-canvas" aria-label="8086 完整电路画布"
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      onPointerDown={event => begin(event)} onPointerMove={moving}
      onPointerUp={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
      onWheel={event => zoom(event.deltaY < 0 ? 0.84 : 1.19, fromClient(event))}>
      <defs>
        <pattern id="eda-grid" width="19" height="19" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="0.8" fill="var(--ui-grid)" />
        </pattern>
        <linearGradient id="body-color" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--ui-panel)" /><stop offset="1" stopColor="var(--ui-subtle)" />
        </linearGradient>
        <marker id="eda-arrow" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" refX="7" refY="4" orient="auto">
          <path d="M0 0l8 4-8 4Z" fill="var(--ui-orange-deep)" />
        </marker>
      </defs>
      <rect x={view.x - view.w} y={view.y - view.h} width={view.w * 3} height={view.h * 3} fill="url(#eda-grid)" />
      <g className="wire-layer">
        {circuit.buses.filter(bus => !expanded.has(bus.id)).map(bus => {
          const shown = bus.bits.filter(id => visible(bus.kind, id));
          if (!shown.length || filter === 'trace' && selectedNet) return null;
          const representative = filter === 'active' ? shown : bus.bits;
          const points = representative.flatMap(id => index.nets.get(id)!.terminals.map(end => anchors.get(endpointKey(end))!));
          const liveBits = shown.filter(id => active.has(id));
          const partial = liveBits.length > 0 && liveBits.length < bus.width;
          const selectBus = () => select({ type: 'bus', id: bus.id });
          const expand = () => toggleBus(bus.id);
          const liveCaption = `${bus.name} · ${liveBits.length} 位活动`;
          const drawn = drawWire(bus.id, filter === 'active' && partial ? liveCaption : bus.name, bus.kind, points, true,
            selectedBus === bus.id, !!liveBits.length && (!partial || filter === 'active'), selectBus, expand, liveBits);
          if (!partial || filter === 'active' || filter === 'trace') return drawn;
          const livePoints = liveBits.flatMap(id => index.nets.get(id)!.terminals.map(end => anchors.get(endpointKey(end))!));
          return [drawn, drawWire(`${bus.id}-live`, liveCaption, bus.kind, livePoints, true,
            selectedBus === bus.id, true, selectBus, expand, liveBits)];
        })}
        {circuit.nets.map(net => {
          const group = bitGroups.get(net.id);
          if (!visible(net.kind, net.id) || (group && !expanded.has(group.bus.id) && net.id !== selectedNet)) return null;
          return drawWire(net.id, net.name, net.kind, net.terminals.map(end => anchors.get(endpointKey(end))!),
            false, isSelected(net.id), active.has(net.id), () => select({ type: 'net', id: net.id }));
        })}
      </g>
      {symbols.map(({ instance, x, y, width, height, anchors: pins }) => <g key={instance.ref}
        data-chip={instance.ref} data-x={x} data-y={y} className={'eda-symbol' + (selectedChip === instance.ref ? ' chosen' : '') + ((activeChips?.has(instance.ref) || liveRefs.has(instance.ref)) && isParticipating(instance.ref,event) ? ' is-live-chip' : '')}>
        <g className="chip-body" role="button" tabIndex={0} aria-label={`选择或移动 ${instance.ref} ${instance.part.model}`}
          onPointerDown={event => begin(event, instance.ref)} onKeyDown={event => activate(event, () => select({ type: 'chip', id: instance.ref }))}>
          <rect x={x} y={y} width={width} height={height} rx="8" />
          <path d={`M${x} ${y + 49}h${width}`} />
          <text className="chip-ref" x={x + 11} y={y + 20}>{instance.ref}</text>
          <text className="chip-name" x={x + 45} y={y + 20}>{instance.part.model}</text>
          <text className="chip-role" x={x + 11} y={y + 37}>{instance.role}</text>
        </g>
        {pins.map(({ pin, side, x: ax, y: ay }) => {
          const endpoint = { ref: instance.ref, pin: pin.number };
          const key = endpointKey(endpoint);
          const net = index.byPin.get(key);
          const selected = selection.type === 'pin' && endpointKey(selection.endpoint) === key;
          const emphasized = selected || (net && isSelected(net.id));
          const live = net && active.has(net.id);
          const left = side === 'left';
          const edge = left ? x : x + width;
          const numberX = left ? x + 5 : x + width - 5;
          const nameX = left ? x + 24 : x + width - 24;
          const onSelect = () => select({ type: 'pin', endpoint });
          return <g key={pin.number} className={`eda-pin ${emphasized ? 'is-selected' : ''} ${live ? 'is-live' : ''}`}
            data-pin-key={key} style={{ color: net && visible(net.kind, net.id) ? colors[net.kind] : 'var(--ui-muted)' }}
            role="button" tabIndex={0} aria-label={`${instance.ref} 引脚 ${pin.number} ${pin.name}`}
            onPointerDown={event => event.stopPropagation()} onClick={onSelect}
            onKeyDown={event => activate(event, onSelect)}>
            <title>{instance.ref}.{pin.number} {pin.name} · {net?.name ?? '未连接'} · {pin.description}</title>
            <rect className="pin-hit" x={left ? ax - 3 : edge - 90} y={ay - 7} width="114" height="14" rx="3" />
            <path className="pin-lead" d={`M${ax} ${ay}H${edge}`} />
            {net ? <circle className="pin-contact" cx={ax} cy={ay} r={emphasized ? 4.4 : 2.9} /> :
              <path className="pin-nc" d={`M${ax - 3} ${ay - 3}l6 6m0 -6l-6 6`} />}
            {pin.polarity === 'low' && <circle className="active-bubble" cx={edge + (left ? -4 : 4)} cy={ay} r="3.1" />}
            <text className="pin-number" x={numberX} y={ay + 3.5} textAnchor={left ? 'start' : 'end'}>{pin.number}</text>
            <text className="pin-text" x={nameX} y={ay + 3.5} textAnchor={left ? 'start' : 'end'}>{pin.name}</text>
          </g>;
        })}
      </g>)}
    </svg>
    <div className="canvas-controls">
      <button aria-label="放大画布" onClick={() => zoom(0.78)}>+</button>
      <button aria-label="缩小画布" onClick={() => zoom(1.28)}>−</button>
      <button onClick={fit}>适配</button>
      <span data-testid="canvas-zoom">{Math.round(boardView.w / view.w * 100)}%</span>
      <button onClick={() => { resetLayout(); setView(boardView); }}>恢复布局</button>
    </div>
    <div className="canvas-hint">拖动画布平移 · 拖动器件移动 · 滚轮缩放 · 双击总线展开</div>
  </div>;
}
