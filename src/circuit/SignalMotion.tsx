import { useEffect, useRef, type RefObject } from 'react';
import { signalLegend, type Motion, type SignalKind } from './propagation.ts';

export function useMotionClock(svg: RefObject<SVGSVGElement | null>, motion?: Motion) {
  const command = useRef<number>(0);
  useEffect(() => {
    const canvas = svg.current;
    if (!canvas || !motion) return;
    canvas.setCurrentTime(motion.playing ? 0 : .34/motion.speed);
  }, [svg, motion?.key, motion?.speed, motion?.effects]);
  useEffect(() => {
    const canvas = svg.current;
    if (!canvas || !motion) return;
    if (motion.playing && motion.effects !== 'off' && !matchMedia('(prefers-reduced-motion: reduce)').matches) canvas.unpauseAnimations();
    else canvas.pauseAnimations();
    if (motion.command.revision !== command.current) {
      command.current = motion.command.revision;
      if (motion.command.action === 'replay') canvas.setCurrentTime(0);
      else canvas.setCurrentTime(canvas.getCurrentTime() + 1 / 12);
    }
  }, [svg, motion]);
}

export function Pulse({ path, kind, order, motion }: { path: string; kind: SignalKind; order: number; motion: Motion }) {
  const period = 2.1 / motion.speed;
  const travel = 0.86 / motion.speed;
  const start = order * 0.47 / motion.speed;
  const shape = signalLegend[kind];
  return <g aria-hidden="true" className="signal-pulse" style={{color: shape.color}} data-signal-kind={kind}>
    {kind === 'address' ? <path d="M-8 0 0 -6 8 0 0 6Z" /> :
      kind === 'control' ? <rect x="-6" y="-5" width="12" height="10" rx="1"/> :
      kind.startsWith('io') ? <circle r="6" fill={kind === 'io-read' ? '#0d2033' : undefined}/> :
      kind === 'internal' ? <path d="M-8 0 0 -6 8 0 0 6Z" fill="#112235"/> :
      <path d="M-7 -6 8 0-7 6-3 0Z" />}
    <animateMotion path={path} dur={period + 's'} begin={start + 's'} repeatCount="indefinite" rotate="auto"
      keyPoints="0;1;1" keyTimes={'0;' + travel / period + ';1'} calcMode="linear" />
    <animate attributeName="opacity" values="0;1;1;0;0" keyTimes={'0;.06;' + (travel / period - .05) + ';' + travel / period + ';1'}
      dur={period + 's'} begin={start + 's'} repeatCount="indefinite"/>
  </g>;
}
