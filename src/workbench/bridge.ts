import { invoke } from '@tauri-apps/api/core';
import type { Build, Probe, Setup, Step } from './types.ts';

export const bridge = {
  compile: (source: string, setup: Setup, memory: number) => invoke<Build>('bench_compile', { source, setup, memory }),
  step: (memory: number) => invoke<Step>('bench_step', { memory }),
  reset: (memory: number) => invoke<Probe>('bench_reset', { memory }),
  probe: (memory: number) => invoke<Probe>('bench_probe', { memory }),
  save: (source: string, name: string) => invoke<string | null>('save_source', { source, name }),
  openPage: (file: string, page: number) => invoke<void>('open_course_page', { file, page }),
};
