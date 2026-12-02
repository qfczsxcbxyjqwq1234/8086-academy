import { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import type { Diagnostic } from './workbench/types.ts';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

monaco.languages.register({ id: 'asm8086' });
monaco.languages.setMonarchTokensProvider('asm8086', {
  ignoreCase: true,
  tokenizer: {
    root: [
      [/;.*$/, 'comment'],
      [/(?:\.(?:8086|model|data|code|stack)\b|\b(?:org|db|dw|segment|ends|assume|end|equ|proc|endp)\b)/i, 'keyword.directive'],
      [/\b(?:rep|repe|repne|repz|repnz|movsb|movsw|stosb|stosw|cmpsb|cmpsw|scasb|scasw|lodsb|lodsw|mov|lea|xchg|add|adc|sub|sbb|inc|dec|cmp|test|and|or|xor|not|shl|shr|sar|rol|ror|push|pop|call|ret|jmp|j[a-z]{1,3}|loop|in|out|int|iret|hlt)\b/i, 'keyword'],
      [/\b(?:[abcd][lhx]|[scde]s|[bs]p|[sd]i|ip)\b/i, 'type'],
      [/\b(?:[0-9][0-9a-f]*h|\d+)\b/i, 'number'],
      [/[\[\],]/, 'delimiter'],
    ],
  },
});
monaco.editor.defineTheme('academy-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'keyword', foreground: '94460F' },
    { token: 'keyword.directive', foreground: '7E4794' },
    { token: 'type', foreground: '146C75' },
    { token: 'number', foreground: '305D98' },
    { token: 'comment', foreground: '647466' },
  ],
  colors: {
    'editor.background': '#FFFFFF',
    'editorLineNumber.foreground': '#697480',
    'editorLineNumber.activeForeground': '#9B430B',
    'editor.lineHighlightBackground': '#F5F6F8',
  },
});

interface EditorProps {
  source: string;
  onChange: (value: string) => void;
  breakpoint: (line: number) => void;
  breakpoints: ReadonlySet<number>;
  activeLine?: number | null;
  nextLine?: number | null;
  diagnostics: Diagnostic[];
  locked: boolean;
}
export function AssemblyEditor(props: EditorProps) {
  const { source, breakpoints, activeLine, nextLine, diagnostics, locked } = props;
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const decorations = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    if (!container.current) return;
    const model = monaco.editor.createModel(latest.current.source, 'asm8086');
    const editor = monaco.editor.create(container.current, {
      model,
      theme: 'academy-light',
      automaticLayout: true,
      minimap: { enabled: false },
      padding: { top: 12, bottom: 10 },
      fontFamily: '"IBM Plex Mono", Consolas, monospace',
      fontSize: 14,
      lineHeight: 22,
      lineNumbersMinChars: 3,
      ariaLabel: '8086 汇编源代码',
      scrollBeyondLastLine: false,
      glyphMargin: true,
      folding: false,
      wordWrap: 'off',
      fixedOverflowWidgets: true,
    });
    instance.current = editor;
    decorations.current = editor.createDecorationsCollection();
    const change = editor.onDidChangeModelContent(() => {
      const actual = editor.getValue();
      if (latest.current.source !== actual) latest.current.onChange(actual);
    });
    const toggle = editor.onMouseDown(event => {
      if (event.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && event.target.position) {
        latest.current.breakpoint(event.target.position.lineNumber);
      }
    });
    editor.addAction({ id: 'academy-breakpoint', label: '切换断点', keybindings: [monaco.KeyCode.F9],
      run: () => latest.current.breakpoint(editor.getPosition()?.lineNumber ?? 1) });
    return () => {
      change.dispose();
      toggle.dispose();
      editor.dispose();
      model.dispose();
      instance.current = null;
      decorations.current = null;
    };
  }, []);
  useEffect(() => {
    const editor = instance.current;
    if (editor && editor.getValue() !== source) editor.setValue(source);
  }, [source]);
  useEffect(() => {
    instance.current?.updateOptions({ readOnly: locked });
  }, [locked]);
  useEffect(() => {
    const editor = instance.current;
    const model = editor?.getModel();
    if (!model) return;
    const values: monaco.editor.IModelDeltaDecoration[] = [];
    const add = (line: number, options: monaco.editor.IModelDecorationOptions) => {
      if (line <= model.getLineCount()) values.push({ range: new monaco.Range(line, 1, line, 1), options });
    };
    for (const line of breakpoints) add(line, { glyphMarginClassName: 'bench-breakpoint' });
    if (activeLine) add(activeLine, { isWholeLine: true, className: 'bench-executed-line' });
    if (nextLine && nextLine !== activeLine) add(nextLine, {
      isWholeLine: true, className: 'bench-next-line', linesDecorationsClassName: 'bench-next-marker',
    });
    decorations.current?.set(values);
    const target = activeLine ?? nextLine;
    if (target && target <= model.getLineCount()) editor?.revealLineInCenterIfOutsideViewport(target);
  }, [activeLine, nextLine, breakpoints, source]);
  useEffect(() => {
    const model = instance.current?.getModel();
    if (!model) return;
    monaco.editor.setModelMarkers(model, 'jwasm', diagnostics.flatMap(diagnostic => {
      const line = diagnostic.line;
      if (!line || line > model.getLineCount()) return [];
      return [{ startLineNumber: line, endLineNumber: line, startColumn: 1, endColumn: model.getLineMaxColumn(line),
        message: diagnostic.message, severity: diagnostic.error ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning }];
    }));
  }, [diagnostics]);

  return <div className="editor-container" ref={container} />;
}
