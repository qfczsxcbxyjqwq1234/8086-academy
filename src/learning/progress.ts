import { useCallback, useEffect, useState } from 'react';
import { lessons, type RunRecord } from './content/index.ts';

export interface Attempt { attempts: number; misses: number; status: 'correct' | 'incorrect' | 'reviewed' }
export interface LearningState {
  last: string | null;
  completed: string[];
  favorites: string[];
  notes: Record<string, string>;
  answers: Record<string, Attempt>;
  activity: RunRecord[];
}
const key = 'academy8086.learning.v1';
const empty: LearningState = { last: null, completed: [], favorites: [], notes: {}, answers: {}, activity: [] };
const known = new Set(lessons.map(lesson => lesson.id));

function fromStorage(): LearningState {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<LearningState> | null;
    if (!saved) return empty;
    const list = (values?: string[]) => Array.isArray(values) ? [...new Set(values.filter(id => known.has(id)))] : [];
    return {
      last: typeof saved.last === 'string' && known.has(saved.last) ? saved.last : null,
      completed: list(saved.completed), favorites: list(saved.favorites),
      notes: Object.fromEntries(Object.entries(saved.notes ?? {}).filter(([id, text]) => known.has(id) && typeof text === 'string')),
      answers: Object.fromEntries(Object.entries(saved.answers ?? {}).filter(([, attempt]) => attempt
        && Number.isInteger(attempt.attempts) && Number.isInteger(attempt.misses)
        && ['correct', 'incorrect', 'reviewed'].includes(attempt.status))),
      activity: Array.isArray(saved.activity) ? saved.activity.filter(item => item && typeof item.id === 'string'
        && typeof item.title === 'string' && Number.isFinite(item.at)).slice(0, 16) : [],
    };
  } catch { return empty; }
}

export function useLearning() {
  const [state, setState] = useState(fromStorage);
  const [saveError, setSaveError] = useState('');
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(state)); setSaveError(''); }
    catch { setSaveError('学习记录暂时无法写入本机，当前窗口仍可使用。'); }
  }, [state]);
  const open = useCallback((id: string) => setState(prev => ({ ...prev, last: id })), []);
  const toggle = useCallback((field: 'completed' | 'favorites', id: string) => setState(prev => ({
    ...prev, [field]: prev[field].includes(id) ? prev[field].filter(item => item !== id) : [...prev[field], id],
  })), []);
  const note = useCallback((id: string, text: string) => setState(prev => ({ ...prev, notes: { ...prev.notes, [id]: text } })), []);
  const record = useCallback((id: string, status: Attempt['status']) => setState(prev => {
    const before = prev.answers[id];
    return { ...prev, answers: { ...prev.answers, [id]: {
      status, attempts: (before?.attempts ?? 0) + 1,
      misses: (before?.misses ?? 0) + Number(status === 'incorrect'),
    } } };
  }), []);
  const onActivity = useCallback((item: RunRecord) => setState(prev => {
    if (prev.activity[0]?.id === item.id && prev.activity[0].status === item.status) return prev;
    return { ...prev, activity: [item, ...prev.activity.filter(entry => entry.id !== item.id)].slice(0, 16) };
  }), []);
  return { state, open, toggle, note, record, onActivity, saveError };
}
export type Learning = ReturnType<typeof useLearning>;
