import { invoke, isTauri } from '@tauri-apps/api/core';
import type { MemoryRead } from './experiment.ts';

export async function executeMemoryRead(odd: boolean): Promise<MemoryRead> {
  if (!isTauri()) throw new Error('请用 Windows 桌面应用运行 MartyPC。');
  return invoke<MemoryRead>('execute_memory_read', { odd });
}
