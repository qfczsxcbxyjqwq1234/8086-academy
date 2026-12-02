import { useState } from 'react';
import { directionNames, pins8086, type Mode, type Pin } from './pins8086';

const directionMarks = { input: 'I', output: 'O', bidirectional: 'I/O', power: 'P' };

export function PinoutView() {
  const [mode, setMode] = useState<Mode>('min');
  const [selected, setSelected] = useState(25);
  const [hovered, setHovered] = useState<number>();
  const [zoom, setZoom] = useState(100);
  const activeNumber = hovered ?? selected;
  const active = pins8086[activeNumber - 1][mode];

  function renderPin(pin: Pin) {
    const left = pin.number <= 20;
    const row = left ? pin.number - 1 : 40 - pin.number;
    const y = 54 + row * 23;
    const body = left ? 230 : 430;
    const definition = pin[mode];
    const label = `引脚 ${pin.number} ${definition.name} ${directionNames[definition.direction]}`;
    const isSelected = selected === pin.number;

    return (
      <g
        key={pin.number}
        className={`pin ${isSelected ? 'pin-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={label}
        aria-pressed={isSelected}
        data-pin={pin.number}
        onClick={() => setSelected(pin.number)}
        onPointerEnter={() => setHovered(pin.number)}
        onPointerLeave={() => setHovered(undefined)}
        onFocus={() => setHovered(pin.number)}
        onBlur={() => setHovered(undefined)}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setSelected(pin.number);
          }
        }}
      >
        <title>{label}。{definition.description}</title>
        <rect className="pin-hit" x={left ? 14 : 431} y={y - 13} width={215} height={22} rx={4} />
        <path className="pin-lead" d={left
          ? `M${body} ${y - 5}h-29l-12 4v5h41z`
          : `M${body} ${y - 5}h29l12 4v5h-41z`} />
        <text className="pin-number" x={left ? 181 : 479} y={y + 3} textAnchor={left ? 'end' : 'start'}>{pin.number}</text>
        <text className="pin-name" x={left ? 146 : 513} y={y + 3} textAnchor={left ? 'end' : 'start'}>{definition.name}</text>
        <text className="pin-direction" x={left ? 48 : 613} y={y + 3} textAnchor="middle">{directionMarks[definition.direction]}</text>
      </g>
    );
  }

  return (
    <section className="diagram-panel" aria-label="8086 引脚图">
      <div className="diagram-toolbar">
        <div className="segmented" aria-label="工作模式">
          <button aria-pressed={mode === 'min'} onClick={() => setMode('min')}>最小模式</button>
          <button aria-pressed={mode === 'max'} onClick={() => setMode('max')}>最大模式</button>
        </div>
        <div className="zoom" aria-label="缩放">
          <button aria-label="缩小引脚图" onClick={() => setZoom(Math.max(75, zoom - 25))} disabled={zoom === 75}>−</button>
          <button aria-label="恢复引脚图缩放" onClick={() => setZoom(100)}>{zoom}%</button>
          <button aria-label="放大引脚图" onClick={() => setZoom(Math.min(175, zoom + 25))} disabled={zoom === 175}>+</button>
        </div>
      </div>
      <div className="pin-stage">
        <div className="drawing-scroll">
          <svg className="pin-drawing" viewBox="0 0 660 524"
            style={{ width: `min(${zoom}%, ${Math.round(650 * zoom / 100)}px)` }} aria-label="Intel 8086 DIP-40 顶视图">
            <defs>
              <linearGradient id="dip-shell" x2="1" y2="1">
                <stop offset="0" stopColor="#263243" /><stop offset=".5" stopColor="#171e2b" /><stop offset="1" stopColor="#101622" />
              </linearGradient>
              <linearGradient id="dip-lead" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="#a5b4c5" /><stop offset="1" stopColor="#465b72" />
              </linearGradient>
            </defs>
            <path d="M238 31H307a23 23 0 0 0 46 0h69a8 8 0 0 1 8 8v458a8 8 0 0 1-8 8H238a8 8 0 0 1-8-8V39a8 8 0 0 1 8-8Z"
              fill="url(#dip-shell)" stroke="#64768b" strokeWidth="1.2" />
            <path d="M241 42h60m58 0h60v452H241V42" className="chip-inset" />
            <circle cx="253" cy="55" r="4" fill="#81cfda" />
            <g className="dip-etch" textAnchor="middle">
              <text x="330" y="227">INTEL</text>
              <text x="330" y="273" className="dip-model">8086</text>
              <text x="330" y="301">DIP-40 · TOP VIEW</text>
            </g>
            {pins8086.map(renderPin)}
          </svg>
        </div>
        <aside className="pin-information" aria-label="引脚详情" aria-live="polite">
          <div className="information-caption">引脚 {activeNumber} <span>{hovered && hovered !== selected ? '预览' : '已选中'}</span></div>
          <h2>{active.name}</h2>
          <div className="signal-class">{directionNames[active.direction]}{active.activeLow ? ' · # 标记低有效' : ''}</div>
          <p>{active.description}</p>
          <div className="pin-legend">I 输入 · O 输出 · I/O 双向 · P 电源</div>
          <p className="source-note">Intel 8086 Family User’s Manual<br />图 2-1、附录 B</p>
        </aside>
      </div>
    </section>
  );
}
