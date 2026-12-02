import { useState, type KeyboardEvent } from 'react';
import { boardIndex } from './board.ts';
import { endpointKey, type Instance, type PinDirection } from './model.ts';
import type { Selection } from './interaction.ts';

export const directions: Record<PinDirection, string> = {
  input: '输入', output: '输出', bidirectional: '双向', power: '电源', analog: '模拟端', nc: '不接',
};
const markers: Record<PinDirection, string> = {
  input: 'IN', output: 'OUT', bidirectional: 'I/O', power: 'PWR', analog: 'ANA', nc: 'NC',
};

export function PackageView({ instance, selection, select }: {
  instance: Instance; selection: Selection; select: (selection: Selection) => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<number>();
  const { part, ref } = instance;
  const count = part.pinCount / 2;
  const height = 164 + (count - 1) * 25;
  const hovered = part.pins.find(pin => pin.number === hover);
  return <div className="package-shell">
    <div className="package-toolbar">
      <span>封装顶视图 · 从定位点逆时针编号</span>
      <div><button aria-label="缩小封装" onClick={() => setZoom(z => Math.max(0.7, z - 0.2))}>−</button>
        <button aria-label="还原封装比例" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
        <button aria-label="放大封装" onClick={() => setZoom(z => Math.min(2.6, z + 0.2))}>+</button></div>
    </div>
    <div className="package-scroller" onWheel={event => {
      if (event.ctrlKey) setZoom(z => Math.min(2.6, Math.max(0.7, z + (event.deltaY < 0 ? .15 : -.15))));
    }}>
      <svg className="dip-view" width={650 * zoom} height={height * zoom} viewBox={`0 0 650 ${height}`}
        aria-label={`${ref} ${part.model} ${part.package} 完整引脚`}>
        <defs>
          <linearGradient id="dip-ceramic" x2="0" y2="1">
            <stop offset="0" stopColor="#303a48" /><stop offset=".48" stopColor="#141b25" /><stop offset="1" stopColor="#222c37" />
          </linearGradient>
          <linearGradient id="dip-lead" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#e1edf6" /><stop offset=".5" stopColor="#8092aa" /><stop offset="1" stopColor="#3e5268" />
          </linearGradient>
        </defs>
        <rect x="243" y="44" width="164" height={height - 89} rx="11" fill="#06090f" />
        <path d={`M252 32H300a25 21 0 0 0 50 0H398q11 0 11 11V${height - 56}q0 11-11 11H252q-11 0-11-11V43q0-11 11-11Z`}
          fill="url(#dip-ceramic)" stroke="#596a7d" strokeWidth="2" />
        <rect x="251" y="58" width="148" height={height - 118} rx="6" fill="none" stroke="#43505f" />
        <circle cx="267" cy="72" r="6" fill="#617080" stroke="#0b1119" strokeWidth="2" />
        <text x="325" y={height / 2 - 15} className="dip-model" textAnchor="middle">{part.model}</text>
        <text x="325" y={height / 2 + 11} className="dip-ref" textAnchor="middle">{ref} · {part.package}</text>
        {part.pins.map(pin => {
          const left = pin.number <= count;
          const index = left ? pin.number - 1 : part.pinCount - pin.number;
          const y = 81 + index * 25;
          const endpoint = { ref, pin: pin.number };
          const key = endpointKey(endpoint);
          const net = boardIndex.byPin.get(key);
          const selected = selection.type === 'pin' && endpointKey(selection.endpoint) === key ||
            selection.type === 'net' && selection.id === net?.id ||
            selection.type === 'bus' && !!net && boardIndex.buses.get(selection.id)?.bits.includes(net.id);
          const choose = () => select({ type: 'pin', endpoint });
          function onKey(event: KeyboardEvent<SVGGElement>) {
            if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); }
          }
          return <g key={pin.number} data-package-pin={key} className={`dip-pin ${selected ? 'chosen' : ''}`} role="button"
            tabIndex={0} aria-label={`${ref} 引脚 ${pin.number} ${pin.name}`} onClick={choose} onKeyDown={onKey}
            onPointerEnter={() => setHover(pin.number)} onPointerLeave={() => setHover(undefined)}
            onFocus={() => setHover(pin.number)} onBlur={() => setHover(undefined)}>
            <title>{directions[pin.direction]} · {pin.description}</title>
            <rect className="dip-hit" x={left ? 43 : 404} y={y - 11} width="203" height="22" rx="4" />
            <path className="dip-metal" d={left ? `M247 ${y - 6}h-30l-11 4v5l11 3h30Z` : `M403 ${y - 6}h30l11 4v5l-11 3h-30Z`} />
            {pin.polarity === 'low' && <circle cx={left ? 200 : 450} cy={y} r="3.8" className="dip-low" />}
            <text className="dip-pin-num" x={left ? 258 : 392} y={y + 4} textAnchor={left ? 'start' : 'end'}>{pin.number}</text>
            <text className="dip-pin-name" x={left ? 190 : 460} y={y + 4} textAnchor={left ? 'end' : 'start'}>{pin.name}</text>
            <text className="dip-pin-dir" x={left ? 52 : 598} y={y + 3} textAnchor={left ? 'start' : 'end'}>{markers[pin.direction]}</text>
          </g>;
        })}
      </svg>
    </div>
    <p className="package-foot">{hovered ? `${hovered.number} · ${hovered.name} · ${directions[hovered.direction]}　${hovered.description}` :
      '空心圆和 # 表示低有效。选择引脚可在检查器中查看网络及对端。'}</p>
  </div>;
}
