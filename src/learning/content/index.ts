import outlineData from './outline.json';
import pageData from './page-index.json';
import lessonsData from './chapter-one.json';
import twoData from './chapter-two.json';
import twoQuizzes from './chapter-two-quizzes.json';
import quizzesData from './quizzes.json';
import experimentsData from './experiments.json';
import assignmentsData from './assignments.json';
import { course, type Lesson as WorkbenchExample } from '../../workbench/CourseLibrary.tsx';
import { defaultSetup, defaultSource, portSource, type Setup } from '../../workbench/types.ts';

export type Graphic = 'system' | 'history' | 'bus' | 'layers' | 'cpu' | 'radix' | 'bits' | 'alu' | 'characters' | 'logic' | 'segment' | 'queue' | 'registers' | 'mode' | 'lane' | 'bus2' | 'logic-base' | 'latch' | 'wait' | 'endian' | 'board-link';
export type Target = 'editor' | 'cpu' | 'bus' | 'board' | 'package' | 'joint';
export type Action = 'edit' | 'prepare' | 'step' | 'run';
export interface Launch {
  id: string;
  title: string;
  target: Target;
  action: Action;
  example?: WorkbenchExample;
  source?: string;
  setup?: Setup;
}
export interface RunRecord { id: string; title: string; kind: 'program' | 'lab'; at: number; status: string }
export interface Page { page: number; title: string; originalTitle: string; figures: boolean; review: boolean }
export interface Knowledge {
  id: string; chapter: string; goals?: string[]; exampleNote?: string | null; title: string; section: number; minutes: number;
  pages: [number, number][]; figurePages: number[]; relatedSources?: [string, number][];
  visual: Graphic; why: string; plain: string; principle: string[];
  terms: [string, string][]; exam: string[]; extension: string;
  examples: string[]; labs: string[]; task: string;
}
export interface Quiz {
  id: string; lesson: string; kind: '选择' | '判断' | '简答';
  prompt: string; choices: string[]; correct: number | null; explanation: string;
}
export interface Experiment {
  id: string; name: string; detail: string; target: Target;
  example?: string; sample?: 'memory' | 'port' | 'flags' | 'ascii' | 'sys-read' | 'sys-stack' | 'sys-ds' | 'sys-odd';
}
export const chapters = outlineData as { id: string; number: string; title: string; summary: string; sections: [string, number][] }[];
export const pageIndex = pageData as Record<string, { file: string; pages: Page[] }>;
export const lessons = [
  ...lessonsData.map(item => ({ ...item, chapter: 'ch1' })),
  ...twoData.map(item => ({ ...item, chapter: 'ch2' })),
] as Knowledge[];
export const chapterNumber: Record<string, string> = { ch1: '第一章', ch2: '第二章' };
export const chapterLessons = (chapter: string) => lessons.filter(lesson => lesson.chapter === chapter);
export const examples = new Map(course.entries.map(item => [item.id, item]));
export const experiments = new Map((experimentsData as Experiment[]).map(item => [item.id, item]));
export const assignments = assignmentsData;
export const quizzes: Quiz[] = ([...quizzesData, ...twoQuizzes] as [string, Quiz['kind'], string, string[], number | null, string][])
  .map(([lesson, kind, prompt, choices, correct, explanation], index) => ({
    id: lesson + '-' + (index + 1), lesson, kind, prompt, choices, correct, explanation,
  }));
export const pageCount = Object.values(pageIndex).reduce((total, deck) => total + deck.pages.length, 0);

const demos: Record<NonNullable<Experiment['sample']>, { source: string; setup: Setup }> = {
  memory: { source: defaultSource, setup: defaultSetup },
  port: { source: portSource, setup: { registers: {}, memory: [], parallelPort: true } },
  flags: { source: 'MOV AL, 7FH\nADD AL, 1\nMOV AL, 0FFH\nADD AL, 1\nHLT\n', setup: { registers: {}, memory: [] } },
  'sys-read': { source: 'MOV AL,[BX]\nHLT\n', setup: defaultSetup },
  'sys-stack': { source: 'MOV AX,1234H\nPUSH AX\nPOP BX\nHLT\n', setup: { registers: { ss: 0x1000, sp: 0xfffe }, memory: [] } },
  'sys-ds': { source: '; AI 配套实验：用显式段前缀表达课件意图\nMOV AX,DS:[2000H]\nHLT\n',
    setup: { registers: { ds: 0x1000, es: 0x1400 }, memory: [[0x12000, 0x34], [0x12001, 0x12], [0x16000, 0x78], [0x16001, 0x56]] } },
  'sys-odd': { source: 'MOV AX,[BX]\nHLT\n', setup: { registers: { ds: 0x1000, bx: 0x31 }, memory: [[0x10031, 0x78], [0x10032, 0x56]] } },
  ascii: { source: 'MOV AL, 41H\nMOV BYTE PTR [BX], AL\nHLT\n', setup: defaultSetup },
};

export function launchExperiment(item: Experiment, action: Action): Launch {
  return {
    id: item.id, title: item.name, target: item.target, action: item.target === 'joint' ? 'prepare' : action,
    example: item.example ? examples.get(item.example) : undefined,
    ...(item.sample ? demos[item.sample] : {}),
  };
}
