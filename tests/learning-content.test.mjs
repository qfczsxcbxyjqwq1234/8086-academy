import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = file => JSON.parse(readFileSync(new URL('../src/' + file, import.meta.url), 'utf8'));
const data = file => read('learning/content/' + file + '.json');
const chapters = data('outline');
const pages = data('page-index');
const lessons = [...data('chapter-one').map(l => ({ ...l, chapter: 'ch1' })),
  ...data('chapter-two').map(l => ({ ...l, chapter: 'ch2' }))];
const labs = data('experiments');
const quizzes = [...data('quizzes'), ...data('chapter-two-quizzes')];
const assignments = data('assignments');
const library = read('workbench/course-library.json');
const examples = new Map(library.entries.map(entry => [entry.id, entry]));

test('ten course maps use the physical page order and the existing library file names', () => {
  assert.deepEqual(chapters.map(chapter => chapter.id), Object.keys(pages));
  assert.equal(chapters.length, 10);
  assert.equal(Object.values(pages).reduce((total, item) => total + item.pages.length, 0), 1132);
  for (const chapter of chapters) {
    const deck = pages[chapter.id];
    assert.equal(library.chapters.find(item => item.file === deck.file).pages, deck.pages.length);
    deck.pages.forEach((page, index) => assert.equal(page.page, index + 1));
    chapter.sections.forEach(([, page]) => assert.ok(deck.pages[page - 1]));
  }
});

test('all 203 published chapter pages are traced and each activity resolves to its source', () => {
  const mapped = new Map([['ch1', new Set()], ['ch2', new Set()]]);
  assert.equal(lessons.length, 35);
  assert.equal(new Set(lessons.map(lesson => lesson.id)).size, lessons.length);
  for (const lesson of lessons) {
    const inLesson = new Set();
    assert.ok(chapters.find(chapter => chapter.id === lesson.chapter).sections[lesson.section]);
    for (const [start, end] of lesson.pages) {
      assert.ok(start > 0 && end >= start && end <= pages[lesson.chapter].pages.length);
      for (let page = start; page <= end; page++) inLesson.add(page);
    }
    for (const figure of lesson.figurePages) assert.ok(inLesson.has(figure), lesson.id + ' figure ' + figure);
    inLesson.forEach(page => mapped.get(lesson.chapter).add(page));
    if (lesson.chapter === 'ch2') assert.ok(lesson.goals.length >= 2);
    for (const [chapter, page] of lesson.relatedSources ?? []) assert.ok(pages[chapter]?.pages[page - 1]);
    for (const id of lesson.labs) assert.ok(labs.some(lab => lab.id === id), id);
    for (const id of lesson.examples) {
      const example = examples.get(id);
      assert.ok(example, id);
      if (example.readiness !== 'run') assert.ok(example.reason && example.verification, id);
    }
    assert.equal(quizzes.filter(([id]) => id === lesson.id).length, 2);
  }
  assert.equal(mapped.get('ch1').size, 82);
  assert.equal(mapped.get('ch2').size, 121);
  for (const lab of labs) {
    if (lab.example) assert.equal(examples.get(lab.example)?.readiness, 'run', lab.id);
    assert.ok(lessons.some(lesson => lesson.labs.includes(lab.id)), lab.id);
  }
  assert.equal(assignments.length, 4);
  assignments.forEach(item => assert.ok(lessons.some(lesson => lesson.id === item.lesson)));
});
