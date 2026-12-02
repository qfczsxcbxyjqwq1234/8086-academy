import { useMemo, useState } from 'react';
import { Workspace } from '../workbench/Workspace.tsx';
import { assignments, chapterLessons, chapterNumber, chapters, examples, experiments, launchExperiment, lessons, pageCount, pageIndex, quizzes,
  type Action, type Knowledge, type Launch, type Target } from './content/index.ts';
import type { Lesson as Example } from '../workbench/CourseLibrary.tsx';
import { Diagram } from './Diagrams.tsx';
import { useLearning, type Learning, type LearningState } from './progress.ts';
import { QuizCard, Review } from './Review.tsx';
import { SourceDialog, useTranscript, type SourceLocation } from './Sources.tsx';
import './learning.css';
import { Icon } from '../ui/Icon.tsx';
import brandMark from '../ui/brand.svg';
import processorImage from '../ui/processor.jpg';

type OpenSource = (location: SourceLocation) => void;
type OpenLab = (launch: Launch) => void;
type OpenLesson = (id: string) => void;
type Screen = 'home' | 'courses' | 'lesson' | 'review' | 'workbench';
const first = lessons[0];
const firstChapter = chapters[0];
const ranges = (pages: Knowledge['pages']) => pages.map(([from, to]) => from === to ? String(from) : from + '–' + to).join('、');
const conditionText = (values: Record<string, number | undefined>) => Object.entries(values).filter(([, value]) => value !== undefined)
  .map(([name, value]) => name.toUpperCase() + '=' + value?.toString(16).toUpperCase().padStart(4, '0') + 'H').join(' · ');
const searchTerms = (value: string) => value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
const matches = (terms: string[], fields: unknown[]) => terms.every(term => fields.join(' ').toLocaleLowerCase().includes(term));

function ProgressBar({ done, total }: { done: number; total: number }) {
  return <div className="learn-progress" role="progressbar" aria-label="学习进度" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
    <span style={{ width: (100 * done / total) + '%' }} /></div>;
}
function Dashboard({ state, open, courses, review, bench, launch }: {
  state: LearningState; open: OpenLesson; courses: () => void; review: () => void; bench: () => void; launch: OpenLab;
}) {
  const started = lessons.find(item => item.id === state.last);
  const reading = started ? chapters.find(chapter => chapter.id === started.chapter) ?? firstChapter : firstChapter;
  const resume = started;
  const undone = quizzes.length + assignments.length - Object.values(state.answers)
    .filter(item => item.status === 'correct' || item.status === 'reviewed').length;
  const programs = state.activity.filter(item => item.status !== '已打开');
  const labs = state.activity.filter(item => item.kind === 'lab');
  return <section className="dashboard page-scroll">
    <div className="content-width">
      <header className="dashboard-intro"><div><h1>学习首页</h1></div>
        <button className="open-bench" onClick={bench}><Icon name="terminal" size={16}/>打开实验工作台<Icon name="arrow" size={15}/></button></header>
      <div className="learn-hero"><div className="hero-copy">
        <span className="eyebrow">{chapterNumber[reading.id]} / {reading.title}</span>
        <h2>理解一台微机<br/>如何运转</h2>
        <p>从寄存器里的一个字节出发，沿着内存、总线和接口找到数据的去向。在工作台中逐步验证每一次读写。</p>
        {resume && <p className="resume-title">上次学习 · {resume.title}</p>}
        <div className="hero-actions"><button className="accent-button" onClick={() => open(resume?.id ?? first.id)}>
          {resume ? '继续上次学习' : '开始第一章'} <span>→</span></button><button onClick={courses}>浏览课程路线</button></div>
      </div><div className="hero-plate"><img src={processorImage} alt="" /></div></div>
      <div className="dashboard-stats">
        <section><small><Icon name="book" size={16}/>已上线课程进度</small><strong data-testid="dashboard-completed">{state.completed.length}<em> / {lessons.length}</em></strong>
          <ProgressBar done={state.completed.length} total={lessons.length}/></section>
        <section><small><Icon name="layers" size={16}/>课件路线</small><strong>{chapters.length}<em> 章</em></strong><p>{pageCount.toLocaleString('en-US')} 页已建立索引</p></section>
        <section><small><Icon name="flag" size={16}/>待掌握或自查的练习</small><strong>{undone}<em> 道</em></strong><button onClick={review}>进入复习 →</button></section>
        <section><small><Icon name="bookmark" size={16}/>已收藏知识点</small><strong>{state.favorites.length}<em> 个</em></strong><p>{Object.values(state.notes).filter(note => note.trim()).length} 条学习笔记</p></section>
      </div>
      <div className="dashboard-bottom">
        <section className="learn-panel"><header><h2>{resume ? '最近学习' : '入门知识点'}</h2><button onClick={courses}>课程中心 →</button></header>
          {resume ? <button className="activity-row" onClick={() => open(resume.id)}><span><strong>{resume.title}</strong>
            <small>{chapterNumber[resume.chapter]} · {resume.minutes} 分钟</small></span><b>→</b></button> : lessons.slice(0, 3).map(item => <button className="launch-row" key={item.id} onClick={() => open(item.id)}>
            <Icon name="book" size={17}/><strong>{item.title}</strong><small>{item.minutes} 分钟</small><Icon name="chevron" size={13}/></button>)}
          {state.favorites.length > 0 && <div className="dashboard-favs"><h3>收藏知识点</h3>{lessons.filter(l => state.favorites.includes(l.id))
            .slice(0, 4).map(l => <button key={l.id} onClick={() => open(l.id)}>☆ {l.title}</button>)}</div>}
        </section>
        <section className="learn-panel"><header><h2>{labs.length ? '最近实验' : '硬件实验入口'}</h2><button onClick={bench}>工作台 →</button></header>
          {labs.length ? labs.slice(0, 3).map(item => <div className="activity-row" key={item.id}>
            <span><strong>{item.title}</strong><small>{new Date(item.at).toLocaleString('zh-CN', { hour12: false })}</small></span><small>{item.status}</small>
          </div>) : ['board', 'pins'].map(id => {
            const lab = experiments.get(id)!;
            return <button className="launch-row" key={id} onClick={() => launch(launchExperiment(lab, 'edit'))}>
              <Icon name={id === 'pins' ? 'chip' : 'layers'} size={17}/><strong>{lab.name}</strong><Icon name="arrow" size={14}/></button>;
          })}
          <h3 className="activity-sub">最近运行的汇编程序</h3>
          {programs.length ? programs.slice(0, 3).map(item => <div className="activity-row" key={item.id}>
            <strong>{item.title}</strong><small>{item.status}</small></div>) :
            <p className="muted">在工作台运行汇编程序后生成记录。</p>}
        </section>
      </div>
    </div>
  </section>;
}

function ChapterRail({ chosen, pick, learning }: { chosen: string; pick: (id: string) => void; learning: LearningState }) {
  return <aside className="chapter-rail"><h2>课程章节</h2>
    {chapters.map(item => <button aria-pressed={item.id === chosen} key={item.id} onClick={() => pick(item.id)}>
      <span className="chapter-number">{item.number}</span><span><strong>{item.title}</strong>
        <small>{chapterLessons(item.id).length ? chapterLessons(item.id).filter(lesson => learning.completed.includes(lesson.id)).length + ' / ' + chapterLessons(item.id).length + ' 已学' : pageIndex[item.id].pages.length + ' 页 · 课件导读'}</small></span>
    </button>)}
  </aside>;
}
function ExampleCard({ example, launch, source, joint = false }: { example: Example; launch: OpenLab; source: OpenSource; joint?: boolean }) {
  const deck = Object.entries(pageIndex).find(([, item]) => item.file === example.file)?.[0];
  const ready = example.readiness === 'run';
  const target: Target = joint ? 'joint' : example.id === 'ch3-28-1' ? 'board' : 'cpu';
  function send(action: Action, target: Target) {
    launch({ id: example.id, title: example.name, example, target, action });
  }
  return <article className="course-example" data-example={example.id}>
    <header><div><span className={'tag ' + (ready ? 'teal' : '')}>{ready ? '已实跑 · 老师课件' : example.verification}</span>
      <h3>{example.name}</h3></div>
      {deck && <button onClick={() => source({ chapter: deck, page: example.page })}>课件第 {example.page} 页 ↗</button>}</header>
    <pre><code>{example.original}</code></pre>
    {ready ? <div className="example-detail"><span>装载条件{example.initialization && conditionText(example.initialization.registers) ?
      ' · ' + conditionText(example.initialization.registers) : ' · 使用工作台默认值'}</span>
      {example.initialization?.memory.length ? <span>{example.initialization.memory.map(([address, value]) =>
        '[' + address.toString(16).toUpperCase() + 'H]=' + value.toString(16).toUpperCase().padStart(2, '0') + 'H').join(' · ')}</span> : null}
      {example.expected && <span>验收结果 · {example.expected}</span>}</div> :
      <div className="example-detail"><p>{example.reason || '当前状态为待核验。'}</p>{example.expected && <span>目标 · {example.expected}</span>}</div>}
    <footer><button className="accent-button" disabled={!ready} onClick={() => send('run', 'editor')}>一键运行</button>
      <button disabled={!ready} onClick={() => send('step', 'editor')}>一键单步</button>
      <button onClick={() => send('edit', 'editor')}>载入编辑器</button>
      <button disabled={!ready} onClick={() => send('run', target)}>运行并查看硬件</button></footer>
  </article>;
}

function CourseCenter({ chapterId, pick, learning, open, source, launch }: {
  chapterId: string; pick: (id: string) => void; learning: LearningState; open: OpenLesson; source: OpenSource; launch: OpenLab;
}) {
  const [query, setQuery] = useState('');
  const [expandedPages, setExpandedPages] = useState(false);
  const chapter = chapters.find(item => item.id === chapterId) ?? firstChapter;
  const deck = pageIndex[chapter.id];
  const chapterTopics = chapterLessons(chapter.id);
  const completed = chapterTopics.filter(item => learning.completed.includes(item.id)).length;
  const published = chapterTopics.length > 0;
  const keywords = searchTerms(query);
  const results = useMemo(() => {
    const terms = searchTerms(query);
    return {
      lessons: lessons.filter(item => matches(terms, [item.title, item.why, ...item.terms.flat(), ...item.exam])),
      sections: chapters.flatMap(item => item.sections.filter(([title]) => matches(terms, [item.title, title]))
        .map(([title, page]) => ({ item, title, page }))),
      pages: Object.entries(pageIndex).flatMap(([id, item]) => item.pages.filter(page =>
        matches(terms, [item.file, page.title, page.originalTitle, '第 ' + page.page + ' 页']))
        .map(page => ({ id, page }))).slice(0, 40),
    };
  }, [query]);
  const related = [...examples.values()].filter(item => item.file === deck.file && item.readiness === 'run').slice(0, 4);
  function pickChapter(id: string) { setQuery(''); setExpandedPages(false); pick(id); }
  return <div className="course-layout">
    <ChapterRail chosen={chapter.id} pick={pickChapter} learning={learning} />
    <section className="course-center page-scroll" key={chapter.id} aria-label="课程中心">
      <div className="content-width">
        <div className="page-intro"><h1>课程中心</h1>
          <p>第一章与第二章已完整发布。其余课件可按老师的节次浏览并打开原页。</p></div>
        <label className="course-search-box"><Icon name="search" size={17}/><span>搜索课程</span>
          <input type="search" aria-label="搜索知识点" placeholder="知识点、章节或页码" value={query} onChange={event => setQuery(event.target.value)} /></label>
        {keywords.length ? <div className="search-results">
          <h2>知识点 · {results.lessons.length}</h2>
          {results.lessons.map(item => <button key={item.id} onClick={() => open(item.id)}><strong>{item.title}</strong><span>{chapterNumber[item.chapter]} · {ranges(item.pages)} 页 →</span></button>)}
          <h2>章节导读与原始页</h2>
          {results.sections.map(({ item, title, page }, index) => <button key={item.id + index}
            onClick={() => source({ chapter: item.id, page })}><strong>{title}</strong><span>第 {item.number} 章 · {page} 页 ↗</span></button>)}
          {results.pages.map(({ id, page }) => <button key={id + page.page} onClick={() => source({ chapter: id, page: page.page })}>
            <strong>{page.originalTitle || page.title || '原始幻灯片'}</strong><span>{chapters.find(ch => ch.id === id)?.number} 章 · {page.page} 页 ↗</span></button>)}
          {!results.lessons.length && !results.sections.length && !results.pages.length && <p className="muted">没有找到相符的知识点或页码。</p>}
        </div> : <>
          <section className="chapter-banner">
            <div className="chapter-badge">{chapter.number}</div><div><small>{published ? '完整交互章节' : '课件导读'}</small>
              <h2>{chapter.title}</h2><p>{chapter.summary}</p></div>
            <div className="chapter-progress"><b>{published ? completed + ' / ' + chapterTopics.length : deck.pages.length + ' 页'}</b>
              {published && <ProgressBar done={completed} total={chapterTopics.length}/>}</div>
          </section>
          {chapter.sections.map(([title, page], index) => <section className="section-block" key={title}>
            <header><h3>{title}</h3><button onClick={() => source({ chapter: chapter.id, page })}>从第 {page} 页查看 ↗</button></header>
            {published && chapterTopics.filter(item => item.section === index).map(item => <button className="lesson-row" key={item.id}
              onClick={() => open(item.id)}><span className={learning.completed.includes(item.id) ? 'lesson-dot done' : 'lesson-dot'} />
              <strong>{item.title}</strong><small>{learning.completed.includes(item.id) ? '已学习' : '未学习'} · {item.minutes} 分钟</small><b>→</b></button>)}
          </section>)}
          <section className="section-block page-directory"><header><h3>全部 {deck.pages.length} 张原页</h3>
            <button onClick={() => setExpandedPages(value => !value)}>{expandedPages ? '收起' : '展开页码索引'}</button></header>
            {expandedPages && <div className="page-grid">{deck.pages.map(page => <button key={page.page}
              onClick={() => source({ chapter: chapter.id, page: page.page })}>{page.page}{page.review ? ' · 待核' : ''}</button>)}</div>}
          </section>
          {related.length > 0 && <section className="section-block"><header><h3>本章已验证例题</h3></header>
            {related.map(item => <ExampleCard key={item.id} example={item} launch={launch} source={source}/>)}</section>}
        </>}
      </div>
    </section>
  </div>;
}

function LessonPage({ item, learning, open, source, launch, all, review }: {
  item: Knowledge; learning: Learning; open: OpenLesson; source: OpenSource; launch: OpenLab; all: () => void; review: () => void;
}) {
  const chapter = chapters.find(itemChapter => itemChapter.id === item.chapter) ?? firstChapter;
  const isSystems = chapter.id === 'ch2';
  const chapterTopics = chapterLessons(chapter.id);
  const index = chapterTopics.indexOf(item);
  const done = learning.state.completed.includes(item.id);
  const saved = learning.state.favorites.includes(item.id);
  const references = new Set(item.pages.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i)));
  const verified = item.examples.flatMap(id => { const example = examples.get(id); return example ? [example] : []; });
  const related = [chapterTopics[index - 1], chapterTopics[index + 1]].filter(Boolean);
  return <div className="lesson-layout">
    <aside className="lesson-rail"><button onClick={all}>← 课程中心</button><h2>{chapterNumber[chapter.id]}</h2><p>{chapter.title}</p>
      {chapterTopics.map((value, i) => <button key={value.id} aria-current={item.id === value.id ? 'page' : undefined} onClick={() => open(value.id)}>
        <small>{String(i + 1).padStart(2, '0')}</small><span>{value.title}</span>
        {learning.state.completed.includes(value.id) && <b aria-label="已学习">✓</b>}</button>)}</aside>
    <article className="lesson-reading page-scroll" aria-label="知识点教学" data-lesson-id={item.id}>
      <div className="reading-inner">
        <header className="reading-header">
          <div className="eyebrow">{chapterNumber[chapter.id]} / {chapter.sections[item.section][0]}</div>
          <h1>{item.title}</h1>
          <div className="lesson-tools"><span>{item.minutes} 分钟 · AI 补充讲解</span>
            <button aria-pressed={saved} onClick={() => learning.toggle('favorites', item.id)}>{saved ? '★ 已收藏' : '☆ 收藏'}</button>
            <button onClick={() => source({ chapter: chapter.id, page: item.pages[0][0] })}>查看原始课件 ↗</button></div>
        </header>
        {item.goals && <section className="lesson-goals"><h2>学习目标</h2><ul>{item.goals.map(goal => <li key={goal}>{goal}</li>)}</ul></section>}
        <section className="reading-section"><h2>为什么要学这个？</h2><p>{item.why}</p></section>
        <section className="plain-language"><h2>大白话解释</h2><p>{item.plain}</p></section>
        <section className="reading-section"><h2>正式原理</h2>{item.principle.map(p => <p key={p}>{p}</p>)}</section>
        <section className="reading-section"><h2>图形与操作</h2>
          {item.visual === 'board-link' ? <div className="learn-graphic experiment-widget">
            <p>在完整网表上沿 AD、LA 和 D 分层追踪各芯片的对应引脚。可以展开总线、拖动并放大。</p>
            <button className="accent-button" onClick={() => launch(launchExperiment(experiments.get('system-board')!, 'edit'))}>打开完整连接图 →</button>
          </div> : <Diagram kind={item.visual} lesson={item.id} />}</section>
        <section className="reading-section sources-section"><h2>老师课件与页码</h2><p>{pageIndex[chapter.id].file} · {ranges(item.pages)} 页</p>
          <div className="source-chips">{[...references].map(page => <button key={page} onClick={() => source({ chapter: chapter.id, page })}>
            {page} 页{item.figurePages.includes(page) ? ' · 图' : ''}</button>)}
          {item.relatedSources?.map(([chapter, page]) => <button key={chapter + page} onClick={() => source({ chapter, page })}>
            章节 {chapters.find(ch => ch.id === chapter)?.number} · {page} 页</button>)}</div>
        </section>
        <section className="reading-section"><h2>汇编代码示例</h2>
          {verified.length === 0 && <p>{item.exampleNote || '本节可使用下方的配套实验。已核验的课件汇编例题见相关知识点。'}</p>}
          {verified.map(example => <ExampleCard key={example.id} example={example} launch={launch} source={source} joint={isSystems}/>)}</section>
        <section id="lesson-labs" className="reading-section"><h2>动手实验</h2><p>{item.task}</p>
          <div className="lab-grid">{item.labs.map(id => {
            const lab = experiments.get(id)!;
            return <article key={id} data-lab={id}><strong>{lab.name}</strong><p>{lab.detail}</p>
              <button onClick={() => launch(launchExperiment(lab, 'run'))}>{lab.target === 'joint' && (lab.example || lab.sample) ? '装载联合调试' : lab.example || lab.sample ? '运行实验' : '打开实验'} →</button></article>;
          })}</div>
        </section>
        <section className="reading-section extension-box"><span className="tag">AI 补充拓展</span><p>{item.extension}</p></section>
        <section id="lesson-practice" className="reading-section"><h2>自我检查</h2>
          {quizzes.filter(quiz => quiz.lesson === item.id).map(quiz =>
            <QuizCard key={quiz.id} quiz={quiz} attempt={learning.state.answers[quiz.id]} record={learning.record} />)}
        </section>
        <footer className="lesson-footer"><button className="accent-button" aria-pressed={done}
          onClick={() => learning.toggle('completed', item.id)}>{done ? '✓ 已标记学完' : '标记学完'}</button>
          <button onClick={index < chapterTopics.length - 1 ? () => open(chapterTopics[index + 1].id) : review}>
            {index < chapterTopics.length - 1 ? '下一知识点' : '进入复习中心'} →</button></footer>
      </div>
    </article>
    <aside className="lesson-context"><h2>本节提示</h2>
      <section><h3>考试重点</h3><ul>{item.exam.map(point => <li key={point}>{point}</li>)}</ul></section>
      <section><h3>术语</h3><dl>{item.terms.map(([term, definition]) => <div key={term}><dt>{term}</dt><dd>{definition}</dd></div>)}</dl></section>
      <section><h3>相关知识点</h3>{related.map(value => <button key={value.id} onClick={() => open(value.id)}>{value.title} →</button>)}</section>
      <section><h3>学习笔记</h3><textarea aria-label="本节学习笔记" value={learning.state.notes[item.id] ?? ''} maxLength={6000}
        placeholder="记下实验里的现象、疑问或易错点" onChange={event => learning.note(item.id, event.target.value)} />
        <small>{learning.saveError || '自动保存到本机'}</small></section>
    </aside>
  </div>;
}

export function LearningApp() {
  const learning = useLearning();
  const transcript = useTranscript();
  const [screen, setScreen] = useState<Screen>('home');
  const [chapter, setChapter] = useState('ch1');
  const [reviewChapter, setReviewChapter] = useState('ch1');
  const [lesson, setLesson] = useState(learning.state.last ?? first.id);
  const [location, setLocation] = useState<SourceLocation>();
  const [request, setRequest] = useState<Launch>();
  const [workbenchMounted, setWorkbenchMounted] = useState(false);
  function open(id: string) { setLesson(id); learning.open(id); setScreen('lesson'); }
  function bench() { setWorkbenchMounted(true); setScreen('workbench'); }
  function launch(value: Launch) { setRequest(value); bench(); }
  const active = lessons.find(item => item.id === lesson) ?? first;
  const pages = [['home', '学习首页'], ['courses', '课程中心'], ['review', '复习中心'], ['workbench', '实验工作台']] as const;
  const pageName = screen === 'lesson' ? '课程中心' : pages.find(([id]) => id === screen)?.[1];
  return <div className={'learning-shell screen-' + screen}>
    <aside className="learning-top">
      <button className="academy-brand" onClick={() => setScreen('home')} aria-label="8086 Academy 首页">
        <img className="brand-mark" src={brandMark} alt=""/><strong>8086 Academy</strong></button>
      <nav aria-label="学习平台">{pages.map(([id, label]) => <button key={id} aria-label={label} title={label}
        aria-pressed={screen === id || id === 'courses' && screen === 'lesson'}
        onClick={id === 'workbench' ? bench : () => setScreen(id)}><Icon name={id}/><span>{label}</span></button>)}</nav>
      <div className="rail-foot"><i/><span>本地工作区</span><code>0.6.2</code></div>
    </aside>
    <header className="studio-bar"><div className="studio-crumb"><Icon name="layers" size={16}/>
      <span>8086 Academy</span><Icon name="chevron" size={12}/><strong>{pageName}</strong>
      {screen === 'lesson' && <><Icon name="chevron" size={12}/><span>{active.title}</span></>}</div>
      <span className="studio-platform"><i/>Windows 本地版</span></header>
    <main className="learning-body">
      {screen === 'home' && <Dashboard state={learning.state} open={open} courses={() => setScreen('courses')} review={() => setScreen('review')} bench={bench} launch={launch}/>}
      {screen === 'courses' && <CourseCenter chapterId={chapter} pick={setChapter} learning={learning.state} open={open} source={setLocation} launch={launch}/>}
      {screen === 'lesson' && <LessonPage key={active.id} item={active} learning={learning} open={open}
        source={setLocation} launch={launch} all={() => { setChapter(active.chapter); setScreen('courses'); }} review={() => { setReviewChapter(active.chapter); setScreen('review'); }}/>}
      {screen === 'review' && <Review learning={learning} openLesson={open} chapterId={reviewChapter} chooseChapter={setReviewChapter} />}
      {workbenchMounted && <section className="embedded-workbench" hidden={screen !== 'workbench'} aria-label="实验工作台内容">
        <Workspace request={request} onActivity={learning.onActivity}
          returnToLesson={learning.state.last ? () => open(learning.state.last!) : undefined} />
      </section>}
    </main>
    {location && <SourceDialog location={location} change={setLocation} close={() => setLocation(undefined)} transcript={transcript} />}
  </div>;
}
