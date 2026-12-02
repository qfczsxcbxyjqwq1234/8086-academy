import { useMemo, useState } from 'react';
import data from './course-library.json';
import { bridge } from './bridge.ts';
import type { Setup } from './types.ts';
import { hexh } from '../circuit/experiment.ts';

export interface Lesson {
  id: string; chapter: string; file: string; page: number; slideTitle: string; name: string;
  original: string; context: string; sourceType: string; shape: string; confidence: number | null;
  keywords: string[]; topics: string[]; difficulty: string; complete: boolean; readiness: string;
  requiresDevice: boolean; verification: string; reason: string; initialization: Setup | null; expected: string | null;
}
export const course = data as unknown as { chapters: { key: string; name: string; file: string; pages: number }[];
  entries: Lesson[]; stats: Record<string, number> };

export function CourseLibrary({ load, selected, choose, notice }: {
  load: (entry: Lesson, action: 'edit' | 'run' | 'step') => void;
  selected?: Lesson; choose: (lesson: Lesson) => void; notice: (message: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [chapter, setChapter] = useState('');
  const [mode, setMode] = useState('any');
  const [limit, setLimit] = useState(65);
  const list = useMemo(() => {
    const queryTerms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    return course.entries.filter(item => {
      if (chapter && item.file !== chapter) return false;
      if (mode === 'run' && item.readiness !== 'run') return false;
      if (mode === 'complete' && !item.complete) return false;
      if (mode === 'ocr' && item.sourceType !== 'ocr') return false;
      const content = [item.chapter, item.file, item.page, '第 ' + item.page + ' 页', item.name,
        item.slideTitle, item.original, item.keywords.join(' '), item.topics.join(' '),
        item.difficulty, item.complete ? '完整程序' : '教学片段', item.requiresDevice ? '外设' : ''].join(' ').toLocaleLowerCase();
      return queryTerms.every(term => content.includes(term));
    });
  }, [query, chapter, mode]);
  const item = selected && list.some(candidate => candidate.id === selected.id) ? selected : list[0];
  function sourcePage(entry: Lesson) {
    void bridge.openPage(entry.file, entry.page).catch(reason => notice(String(reason)));
  }
  return <section className="course-library bench-panel" aria-label="课程代码库">
    <div className="course-search">
      <div className="panel-bar"><strong>课程代码库</strong><small>{course.stats.pages} 页 · {course.entries.length} 条</small></div>
      <input aria-label="搜索课程代码" value={query} onChange={e => { setQuery(e.target.value); setLimit(65); }} placeholder="搜索 ADD、MOV AL、知识点或页码" />
      <div className="course-filters"><select aria-label="课程章节" value={chapter} onChange={e => { setChapter(e.target.value); setLimit(65); }}>
        <option value="">全部章节</option>{course.chapters.map(c => <option value={c.file} key={c.key}>{c.name} · {c.pages} 页</option>)}</select>
        <select aria-label="实验类型" value={mode} onChange={e => { setMode(e.target.value); setLimit(65); }}>
          <option value="any">所有代码</option><option value="run">已配置实验</option><option value="complete">程序候选</option>
          <option value="ocr">待核验 OCR</option></select></div>
      <p className="results">{list.length} 条结果</p>
      <div className="course-results">
        {list.slice(0, limit).map(entry => <button key={entry.id} data-lesson={entry.id}
          aria-pressed={item?.id === entry.id} onClick={() => choose(entry)}>
          <b>{entry.name}</b><span>{entry.chapter} · {entry.page} 页 · {entry.readiness === 'run' ? '可运行' :
            entry.sourceType === 'ocr' ? 'OCR' : entry.readiness === 'dos' ? '需 DOS' : '待核验'}</span>
        </button>)}
        {limit < list.length && <button onClick={() => setLimit(current => current + 65)}>显示更多</button>}
      </div>
    </div>
    {item ? <article className="lesson-detail" aria-label="课件代码详情">
      <div className="lesson-overline">{item.chapter} · 第 {item.page} 页 · {item.verification}</div>
      <h2>{item.name}</h2>
      <p className="lesson-file">{item.file}</p>
      <p>{item.slideTitle}</p>
      <div className="lesson-tags">{[item.complete ? '程序候选' : '教学片段', item.difficulty, ...item.topics,
        item.requiresDevice ? '外设' : '', item.sourceType === 'ocr' ? 'OCR 候选' : item.sourceType === 'table' ? '原生表格' : '原生文本']
        .filter(Boolean).map(tag => <span key={tag}>{tag}</span>)}</div>
      <div className="lesson-actions">
        <button className="bench-primary" disabled={item.readiness !== 'run'} onClick={() => load(item, 'run')}>一键运行</button>
        <button disabled={item.readiness !== 'run'} onClick={() => load(item, 'step')}>单步学习</button>
        <button onClick={() => load(item, 'edit')}>载入编辑器</button>
        <button onClick={() => sourcePage(item)}>查看原页 ↗</button>
      </div>
      <p className="lesson-reason">{item.reason}</p>
      <div className="lesson-code"><h3>课件代码摘录</h3><pre>{item.original}</pre></div>
      {item.sourceType === 'ocr' && <p>识别置信度 {item.confidence == null ? '未提供' : Math.round(item.confidence * 100) + '%'} · 来自 {item.shape}</p>}
      {item.expected && <div className="lesson-setup"><h3>工作台补充配置与预期</h3>
        <p>{Object.entries(item.initialization?.registers ?? {}).map(([reg, value]) => reg.toUpperCase() + '=' + hexh(value, 4)).join(' · ') || '使用装载器默认寄存器'}</p>
        {!!item.initialization?.memory.length && <p>{item.initialization.memory.map(([address, value]) => hexh(address, 5) + '=' + hexh(value)).join(' · ')}</p>}
        <p>{item.expected}</p>
      </div>}
      {item.context && <details className="lesson-context"><summary>查看同一对象的课件上下文</summary><pre>{item.context}</pre></details>}
      {item.readiness === 'run' && <details className="lesson-context"><summary>关联练习 · 改动一个初始条件</summary>
        <p>运行并记录结果。随后改变一个设置或操作数，重新编译并对照寄存器、标志或访问记录。</p>
        <button onClick={() => load(item, 'edit')}>打开例题并修改</button></details>}
    </article> : <div className="empty-panel">没有匹配的例题。</div>}
  </section>;
}
