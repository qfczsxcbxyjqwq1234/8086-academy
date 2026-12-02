import { useRef } from 'react';
import { Pulse, useMotionClock } from '../circuit/SignalMotion.tsx';
import { signalLegend, type Motion } from '../circuit/propagation.ts';
import type { Entry } from './types.ts';
import { instructionKind } from './StatePanels.tsx';

export function SignalLegend() {
  return <div className="signal-legend" aria-label="传播图例"><b>逻辑信号 · 教学模型</b>
    {Object.values(signalLegend).map(item => <span key={item.label}><strong style={{color: item.color}}>{item.mark}</strong>{item.label}</span>)}
    <span>电流与电子漂移需独立电路模型</span>
  </div>;
}

export function InternalPath({ entry, motion }: { entry: Entry; motion: Motion }) {
  const svg = useRef<SVGSVGElement>(null);
  useMotionClock(svg, motion);
  const alu = instructionKind(entry) === 'alu';
  const text = alu ? ['源操作数', 'ALU', '结果与 FLAGS'] : ['源操作数', '寄存器数据通路', '目标状态'];
  const path = 'M126 26H218M356 26H438';
  return <div className="internal-path"><svg ref={svg} viewBox="0 0 575 54" role="img" aria-label={'CPU 内部 · ' + text[1]}>
    <path d={path} className="internal-line" />
    {text.map((label, index) => <g key={label}>
      <rect x={5 + index * 216} y="9" width="126" height="35" rx="5" fill="var(--ui-subtle)" stroke="var(--ui-stroke)"/>
      <text x={68 + index * 216} y="31" textAnchor="middle">{label}</text>
    </g>)}
    {motion.effects !== 'off' && <>
      <Pulse key={motion.key + 'a'} path="M130 26H221" kind="internal" order={0} motion={motion} />
      <Pulse key={motion.key + 'b'} path="M347 26H437" kind="internal" order={1} motion={motion} />
    </>}
  </svg></div>;
}
