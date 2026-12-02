import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { bridge } from '../workbench/bridge.ts';
import { chapters, pageIndex } from './content/index.ts';

type Transcript = { version: 1; decks: Record<string, { file: string; pages: string[] }> };
export interface SourceLocation { chapter: string; page: number }
const storageKey = 'academy8086.local-transcript.v1';
const limit = 6_000_000;

function validate(value: string): Transcript {
  if (value.length > limit) throw new Error('原文索引超过 6 MB。');
  const data = JSON.parse(value.replace(/^\uFEFF/, '')) as Partial<Transcript> | null;
  if (data?.version !== 1 || !data.decks || Object.keys(data.decks).length === 0) {
    throw new Error('无法读取索引。请选择本课程的 PPT-index.local.json。');
  }
  for (const [id, deck] of Object.entries(data.decks)) {
    const definition = pageIndex[id];
    if (!definition || deck?.file !== definition.file || !Array.isArray(deck.pages) ||
      deck.pages.length !== definition.pages.length || deck.pages.some(page => typeof page !== 'string')) {
      throw new Error('原文索引的课件文件或页序与本课程不符。');
    }
  }
  return data as Transcript;
}

export function useTranscript() {
  const [data, setData] = useState<Transcript | undefined>(() => {
    try {
      const local = localStorage.getItem(storageKey);
      return local ? validate(local) : undefined;
    } catch { return undefined; }
  });
  const [origin, setOrigin] = useState(data ? '已加载本地原文索引' : '未加载原文索引');
  const [error, setError] = useState('');
  const imported = useRef(!!data);
  useEffect(() => {
    if (!isTauri() || imported.current) return;
    let cancelled = false;
    void invoke<string | null>('local_course_transcript').then(text => {
      if (!cancelled && !imported.current && text) {
        setData(validate(text));
        setOrigin('已加载同目录原文索引');
      }
    }).catch(reason => { if (!cancelled) setError(String(reason)); });
    return () => { cancelled = true; };
  }, []);

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > limit) throw new Error('原文索引超过 6 MB。');
      const text = await file.text();
      const next = validate(text);
      imported.current = true;
      setData(next);
      setOrigin('已导入 ' + file.name);
      try { localStorage.setItem(storageKey, text); setError(''); }
      catch { setError('本窗口已导入。系统未能保存本地索引副本。'); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  }
  return { data, origin, error, importFile };
}
export type TranscriptAccess = ReturnType<typeof useTranscript>;

export function SourceDialog({ location, close, change, transcript }: {
  location: SourceLocation; close: () => void; change: (loc: SourceLocation) => void; transcript: TranscriptAccess;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const deck = pageIndex[location.chapter];
  const page = deck.pages[location.page - 1];
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const chapter = chapters.find(item => item.id === location.chapter);
  const raw = transcript.data?.decks[location.chapter]?.pages[location.page - 1];
  useEffect(() => { if (dialog.current && !dialog.current.open) dialog.current.showModal(); }, []);
  useEffect(() => { setStatus(''); }, [location.chapter, location.page]);
  async function openPpt() {
    setBusy(true);
    try {
      await bridge.openPage(deck.file, location.page);
      setStatus('PowerPoint 已定位到第 ' + location.page + ' 页。');
    } catch (reason) { setStatus(String(reason)); }
    finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="source-dialog" aria-labelledby="source-heading" onCancel={event => {
    event.preventDefault(); close();
  }}>
    <div className="source-dialog-inner">
      <header><div><span className="eyebrow">原始课件 / {chapter?.number}</span>
        <h2 id="source-heading">第 {location.page} 页</h2></div><button onClick={close} aria-label="关闭原始课件">关闭</button></header>
      <p className="source-file">{deck.file}</p>
      <p className="source-title">{page.originalTitle || page.title || '本页没有可识别的标题'}</p>
      <div className="source-actions">
        <button className="accent-button" onClick={() => void openPpt()} disabled={busy}>在 PowerPoint 定位原页 ↗</button>
        <button disabled={busy || location.page <= 1} onClick={() => change({ ...location, page: location.page - 1 })}>上一页</button>
        <button disabled={busy || location.page >= deck.pages.length} onClick={() => change({ ...location, page: location.page + 1 })}>下一页</button>
      </div>
      {status && <p className="source-status" role="status">{status}</p>}
      {page.figures && <p className="source-status">原始图示请在此页的 PowerPoint 中查看。</p>}
      {page.review && <p className="source-status">文字或图示索引需核验，请对照原页。</p>}
      <h3>课件文字提取</h3>
      {raw ? <pre className="source-transcript">{raw}</pre> : <p className="muted">
        {raw === '' ? '本页没有可提取的原生正文。' : '可在下方导入本地原文索引。'}
      </p>}
      <div className="source-import">
        <label>导入原文索引 <input aria-label="导入原文索引" type="file" accept=".json,application/json" onChange={transcript.importFile} /></label>
        <span>{transcript.error || transcript.origin}</span>
      </div>
    </div>
  </dialog>;
}
