import { useRef, type PointerEvent } from 'react';

export const presetNames = { study: '学习模式', code: '编程模式', circuit: '电路观察模式', debug: '调试模式' };
export type Preset = keyof typeof presetNames;
export type Sizes = { width: number; editor: number; bottom: number; log: number; flags: number; wave: number };
export const presets: Record<Preset, Sizes> = {
  study: { width: 40, editor: 51, bottom: 29, log: 36, flags: 67, wave: 101 },
  code: { width: 54, editor: 63, bottom: 26, log: 29, flags: 65, wave: 93 },
  circuit: { width: 31, editor: 51, bottom: 26, log: 32, flags: 65, wave: 101 },
  debug: { width: 36, editor: 42, bottom: 36, log: 42, flags: 69, wave: 111 },
};
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export function Splitter({ name, axis, value, min, max, resize, className = '' }: {
  name: string; axis: 'x' | 'y'; value: number; min: number; max: number;
  resize: (value: number) => void; className?: string;
}) {
  const drag = useRef<{coordinate:number; value:number; extent:number} | undefined>(undefined);
  const measured = (event: PointerEvent<HTMLDivElement>) => {
    const coordinate = axis === 'x' ? event.clientX : event.clientY;
    if (event.type === 'pointerdown') {
      if (event.button !== 0) return;
      const panel = event.currentTarget.parentElement!.getBoundingClientRect();
      drag.current = {coordinate,value,extent:axis === 'x' ? panel.width : panel.height};
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (!event.currentTarget.hasPointerCapture(event.pointerId) || !drag.current?.extent) return;
    const delta = (coordinate-drag.current.coordinate)*100/drag.current.extent;
    resize(clamp(drag.current.value + delta,min,max));
  };
  return <div className={'ide-split ' + (axis === 'x' ? 'ide-split-x ' : 'ide-split-y ') + className}
    role="separator" aria-label={name} aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(value)} tabIndex={0}
    onPointerDown={measured} onPointerMove={measured}
    onKeyDown={event => {
      const direction = axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
      const index = direction.indexOf(event.key);
      if (index < 0) return;
      event.preventDefault();
      resize(clamp(value + (index === 0 ? -2 : 2), min, max));
    }} />;
}
