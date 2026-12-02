import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { Diagnostic } from '../workbench/types.ts';
import { assignments, chapterLessons, chapterNumber, lessons, quizzes, type Quiz } from './content/index.ts';
import type { Attempt, Learning } from './progress.ts';

export function QuizCard({ quiz, attempt, record }: {
  quiz: Quiz; attempt?: Attempt; record: (id: string, status: Attempt['status']) => void;
}) {
  const [choice, setChoice] = useState<number>();
  const [response, setResponse] = useState('');
  const [checked, setChecked] = useState(false);
  const short = quiz.correct === null;
  const result = checked ? short ? '已自查' : choice === quiz.correct ? '回答正确' : '再想一步' : '';
  function submit() {
    record(quiz.id, short ? 'reviewed' : choice === quiz.correct ? 'correct' : 'incorrect');
    setChecked(true);
  }
  return <article className="quiz-card" data-quiz={quiz.id}>
    <header><span className="tag">{quiz.kind}</span><span className="muted">AI 补充练习</span>
      {!!attempt?.misses && <small>曾错 {attempt.misses} 次</small>}</header>
    <h3>{quiz.prompt}</h3>
    {short ? <textarea aria-label="简答自查" placeholder="先写下自己的解释" value={response}
      onChange={event => { setResponse(event.target.value); setChecked(false); }} /> : <div className="quiz-options">
      {quiz.choices.map((label, index) => <button key={label} aria-pressed={choice === index} onClick={() => {
        setChoice(index); setChecked(false);
      }}>{label}</button>)}</div>}
    <button disabled={checked || (short ? !response.trim() : choice === undefined)} onClick={submit}>
      {short ? '查看要点并自查' : '检查答案'}</button>
    {checked && <div className={'quiz-feedback ' + (result === '再想一步' ? 'incorrect' : 'correct')} role="status">
      <strong>{result}</strong><p>{quiz.explanation}</p></div>}
  </article>;
}

interface CourseGrade {
  passed: boolean;
  diagnostics: Diagnostic[];
  cases: { name: string; passed: boolean; detail: string; steps: number }[];
}
function AssignmentCard({ item, learning }: { item: typeof assignments[number]; learning: Learning }) {
  const [source, setSource] = useState(item.starter);
  const [grade, setGrade] = useState<CourseGrade>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setError(''); setGrade(undefined);
    try {
      const received = await invoke<CourseGrade>('grade_course_program', { exercise: item.id, source });
      setGrade(received);
      learning.record('asm:' + item.id, received.passed ? 'correct' : 'incorrect');
    } catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  }
  return <article className="quiz-card assignment" data-assignment={item.id}>
    <header><span className="tag">汇编练习</span><span className="muted">AI 补充练习 · JWasm / MartyPC</span></header>
    <h3>{item.title}</h3><p>{item.prompt}</p>
    <textarea aria-label={item.title + '代码'} value={source}
      onChange={event => { setSource(event.target.value); setGrade(undefined); }} disabled={busy} spellCheck={false} />
    <button className="accent-button" disabled={busy || !source.trim()} onClick={() => void submit()}>{busy ? '正在运行用例…' : '真实模拟器判分'}</button>
    {error && <p className="quiz-feedback incorrect" role="alert">{error}</p>}
    {grade && <div role="status" className={'quiz-feedback ' + (grade.passed ? 'correct' : 'incorrect')}>
      <strong>{grade.passed ? '全部用例通过' : '还有用例未通过'}</strong>
      {grade.diagnostics.map((diagnostic, i) => <p key={i}>{diagnostic.line ? '第 ' + diagnostic.line + ' 行 · ' : ''}{diagnostic.message}</p>)}
      {grade.cases.map(result => <p key={result.name}>
        <b>{result.passed ? '通过' : '未通过'}</b> · {result.name} · {result.steps} 步。{result.detail}</p>)}
    </div>}
  </article>;
}

export function Review({ learning, openLesson, chapterId, chooseChapter }: { learning: Learning; openLesson: (id: string) => void; chapterId: string; chooseChapter: (id: string) => void }) {
  const [filter, setFilter] = useState<'summary' | 'practice' | 'misses' | 'favorites' | 'asm'>('summary');
  const [kind, setKind] = useState('全部题型');
  const { state } = learning;
  const topics = chapterLessons(chapterId);
  const ids = new Set(topics.map(lesson => lesson.id));
  const chapterAssignments = assignments.filter(item => ids.has(item.lesson));
  const wrongCount = Object.values(state.answers).filter(attempt => attempt.misses > 0).length;
  const shown = quizzes.filter(quiz => ids.has(quiz.lesson) && (filter === 'practice' || (state.answers[quiz.id]?.misses ?? 0) > 0) &&
    (kind === '全部题型' || quiz.kind === kind));
  const wrongAssignments = chapterAssignments.filter(item => (state.answers['asm:' + item.id]?.misses ?? 0) > 0);
  return <section className="review-page page-scroll">
    <div className="content-width">
      <div className="page-intro"><span className="eyebrow">{chapterNumber[chapterId]} / 复习中心</span><h1>把知识放回实验里</h1>
        <p>按课件范围回顾知识。选择题和判断题记录结果，简答题用于自查。</p></div>
      <div className="review-tabs">
        <label>章节 <select aria-label="复习章节" value={chapterId} onChange={event => chooseChapter(event.target.value)}>
          <option value="ch1">第一章 · 微型计算机概述</option><option value="ch2">第二章 · 8086 微处理器及其系统结构</option>
        </select></label>
        {([['summary', '知识总结'], ['practice', '随堂题'], ['asm', '汇编练习'], ['misses', '错题 ' + wrongCount], ['favorites', '收藏']] as const)
          .map(([id, name]) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{name}</button>)}
      </div>
      {filter === 'summary' && <div className="review-summary">
        <h2>本章考试重点 <small>{chapterId === 'ch2' ? '课件第 2、113 页' : '课件第 16、71 页'}</small></h2>
        {topics.map((lesson, index) => <article className="review-outline" key={lesson.id}>
          <span className="lesson-order">{String(index + 1).padStart(2, '0')}</span><div><h3>{lesson.title}</h3>
            <ul>{lesson.exam.map(point => <li key={point}>{point}</li>)}</ul></div>
          <button onClick={() => openLesson(lesson.id)}>{state.completed.includes(lesson.id) ? '回顾' : '学习'} →</button>
        </article>)}
      </div>}
      {(filter === 'practice' || filter === 'misses') && <>
        <div className="review-filter"><label>题型 <select aria-label="练习题型" value={kind} onChange={event => setKind(event.target.value)}>
          {['全部题型', '选择', '判断', '简答'].map(item => <option key={item}>{item}</option>)}</select></label>
          <span>{shown.length} 道随堂题</span></div>
        <div className="quiz-grid">{shown.map(quiz => <QuizCard key={quiz.id} quiz={quiz}
          attempt={state.answers[quiz.id]} record={learning.record} />)}</div>
        {filter === 'misses' && wrongAssignments.map(item => <AssignmentCard key={item.id} item={item} learning={learning} />)}
        {!shown.length && !(filter === 'misses' && wrongAssignments.length) && <p className="quiet-panel">当前没有符合条件的错题。</p>}
      </>}
      {filter === 'asm' && chapterAssignments.map(item => <AssignmentCard key={item.id} item={item} learning={learning} />)}
      {filter === 'favorites' && <div className="review-summary">
        {lessons.filter(item => state.favorites.includes(item.id)).map(item => <article className="review-outline" key={item.id}>
          <div><h3>{item.title}</h3><p>{state.notes[item.id] || item.why}</p></div>
          <button onClick={() => openLesson(item.id)}>打开知识点 →</button></article>)}
        {!state.favorites.length && <p className="quiet-panel">在任一知识点点击「收藏」即可出现在这里。</p>}
      </div>}
    </div>
  </section>;
}
