const paths = {
  home: 'M3 10 12 3l9 7v10h-6v-6H9v6H3Z',
  courses: 'M3 4h4q3 0 5 2 2-2 5-2h4v15h-4q-3 0-5 2-2-2-5-2H3ZM12 6v15',
  review: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
  workbench: 'M3 4h18v16H3ZM3 9h18m-8 0v11m-7-8 2 2-2 2',
  chip: 'M6 6h12v12H6ZM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4',
  layers: 'm3 8 9-5 9 5-9 5Zm0 5 9 5 9-5m-18 5 9 5 9-5',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  folder: 'M3 6h6l2 2h10v12H3Z',
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 5 6 6',
  book: 'M5 4h14v16H6q-2 0-2-2V6q0-2 2-2m-1 12h14M8 8h7',
  flag: 'M5 21V4q3-2 7 0t7 0v10q-3 2-7 0t-7 0',
  bookmark: 'M6 3h12v18l-6-4-6 4Z',
  file: 'M5 3h9l5 5v13H5ZM14 3v6h5',
  compile: 'm8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16',
  step: 'm5 5 10 7-10 7Zm13 0v14',
  run: 'm6 4 14 8-14 8Z',
  pause: 'M8 5v14m8-14v14',
  reset: 'M4 11a8 8 0 1 1 1 6M4 4v7h7',
  save: 'M4 4h13l3 3v13H4ZM8 4v6h8V4M8 20v-6h8v6',
  terminal: 'M3 4h18v16H3Zm4 5 3 3-3 3m6 0h4',
  memory: 'M2 6h20v10H2Zm4 10v3m4-3v3m4-3v3m4-3v3M6 9v4m4-4v4m4-4v4m4-4v4',
  chevron: 'm9 5 7 7-7 7',
} as const;

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" focusable="false" className="ui-icon" width={size} height={size}
    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
