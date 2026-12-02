import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const [playwrightDir, target, evidenceDir] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(resolve(playwrightDir, 'index.mjs')).href);
const browser = await chromium.connectOverCDP(target.replace(/^cdp:/, ''));
const context = browser.contexts()[0];
const page = context.pages()[0];
const errors = [];
const external = [];
mkdirSync(evidenceDir, { recursive: true });
try {
  await context.route(/^https?:\/\/(?!(?:127\.0\.0\.1|localhost|(?:tauri|ipc)\.localhost)(?=[:/]|$))/, async route => {
    external.push(route.request().url());
    await route.abort('internetdisconnected');
  });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.setDefaultTimeout(12000);
  await page.reload();
  const button = name => page.getByRole('button', { name, exact: true });
  const waitText = (locator, text) => locator.filter({ hasText: text }).waitFor();
  const status = page.getByTestId('bench-status');
  const stepCount = page.getByTestId('history-count');
  const ax = page.locator('[data-register="ax"] b');
  const mem = hex => page.locator('[data-address="' + hex + '"]');
  const shot = name => page.screenshot({ path: join(evidenceDir, name + '.png') });
  const verifyPage = (...args) => promisify(execFile)('powershell.exe', ['-NoLogo', '-NoProfile', '-STA',
    '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('./native-course-check.ps1', import.meta.url)), ...args], {
    timeout: 14000, windowsHide: true,
  });

  await page.waitForSelector('.learning-shell, .workspace');
  if (await button('实验工作台').count()) await button('实验工作台').click();
  await page.locator('.monaco-editor .view-lines').waitFor();
  const editor = page.locator('.monaco-editor textarea');
  await editor.focus();
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F9');
  await page.locator('.bench-breakpoint').waitFor();
  assert.equal(await page.locator('.bench-breakpoint').count(), 1);
  await button('编译并装载').click();
  await waitText(status, '已装载');
  assert.equal(await mem('10030').innerText(), '5A');
  await button('运行').click();
  await waitText(page.locator('.bench-notice'), '断点 · 第 4 行');
  assert.equal(await stepCount.innerText(), '3 步');
  await button('单步').click();
  await waitText(stepCount, '4 步');
  assert.match(await page.getByTestId('current-entry').innerText(), /第 4 行.*MOV/i);
  assert.equal(await ax.innerText(), '105A');
  assert.match(await mem('10030').getAttribute('class'), /mem-read/);
  await button('单步').click();
  await waitText(stepCount, '5 步');
  assert.match(await page.locator('.flag-help').innerText(), /运算结果/);
  await button('CPU 结构').click();
  assert.match(await page.locator('.flow-boxes').innerText(), /ALU/);
  await button('单步').click();
  await waitText(stepCount, '6 步');
  assert.equal(await mem('10030').innerText(), '5B');
  assert.match(await mem('10030').getAttribute('title'), /5A → 5B.*第 6 行/);
  await button('总线时序').click();
  assert.match(await page.locator('.bus-path').innerText(), /8086.*8286 A→B.*U10/s);
  assert.equal(await page.getByTestId('bus-banks').innerText(), '0 / 1');
  assert.match(await page.locator('.signal-grid').innerText(), /WR#\s+0/);
  await shot('bus-write');
  await button('完整电路').click();
  await button('专注布局').click();
  assert.equal(await page.locator('.bench-board [data-chip]').count(), 11);
  assert.ok(await page.locator('.bench-board [data-net="WR"]').evaluate(g => g.classList.contains('is-live')));
  await shot('board-write');
  await button('真实引脚').click();
  assert.equal(await page.locator('[data-package-pin]').count(), 40);
  await button('汇编编辑器').click();
  await button('并排布局').click();
  await shot('editor-read-write');
  await button('运行').click();
  await waitText(status, 'HLT 停机');
  assert.equal(await stepCount.innerText(), '7 步');

  await editor.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('MOV AX,1000H\nMOV DS,AX\nMOV BX,0031H\nMOV AL,[BX]\nADD AL,2\nMOV [BX],AL\nHLT');
  await page.locator('.monaco-editor .view-lines').filter({ hasText: '0031H' }).waitFor();
  await page.getByText('装载初始条件', { exact: true }).click();
  await page.getByRole('textbox', { name: '初始内存' }).fill('10030=5A\n10031=90');
  await button('编译并装载').click();
  await waitText(status, '已装载');
  await button('运行').click();
  if (await page.locator('.bench-breakpoint').count()) {
    await waitText(page.locator('.bench-notice'), '断点 · 第 4 行');
    await button('运行').click();
  }
  await waitText(status, 'HLT 停机');
  assert.equal(await ax.innerText(), '1092');
  assert.equal(await mem('10031').innerText(), '92');
  await button('重置').click();
  await waitText(status, '已装载');
  assert.equal(await mem('10031').innerText(), '90');

  const fileInput = page.locator('input[type=file]');
  await fileInput.setInputFiles({ name: 'stack-branch.asm', mimeType: 'text/plain',
    buffer: Buffer.from('MOV AX, 1234H\nCALL subroutine\nHLT\nsubroutine:\nPUSH AX\nPOP BX\nCMP BX,1234H\nJNE done\nINC AX\ndone: RET') });
  await waitText(page.locator('.editor-panel .panel-bar'), 'stack-branch.asm');
  await button('编译并装载').click();
  await waitText(status, '已装载');
  await button('单步').click();
  await waitText(stepCount, '1 步');
  await button('单步').click();
  await waitText(stepCount, '2 步');
  await button('堆栈').click();
  assert.match(await page.locator('[data-stack="0"]').innerText(), /FFFCh/i);
  await button('运行').click();
  await waitText(status, 'HLT 停机');
  assert.equal(await ax.innerText(), '1235');
  assert.match(await page.locator('[data-register="bx"]').innerText(), /1234/);

  await button('LPT 端口读回').click();
  await button('编译并装载').click();
  await waitText(status, '已装载');
  await button('运行').click();
  await waitText(status, 'HLT 停机');
  assert.equal(await ax.innerText(), '005A');
  await page.locator('.timeline-items button').filter({ hasText: /#3 OUT/i }).click();
  await button('总线时序').click();
  assert.match(await page.locator('.bus-summary').innerText(), /MartyPC LPT/);

  await button('课程代码库').click();
  await page.getByRole('textbox', { name: '搜索课程代码' }).fill('循环累加');
  await waitText(page.getByRole('article', { name: '课件代码详情' }), '第 122 页');
  await shot('course-example');
  await button('一键运行').click();
  await waitText(status, 'HLT 停机');
  assert.equal(await ax.innerText(), '000F');
  await button('恢复课件原文').click();
  await waitText(page.locator('.editor-origin'), '122 页');
  assert.match(await page.locator('.monaco-editor .view-lines').innerText(), /loop\s+lop/i);
  if (process.env.ACADEMY_SAVED_SOURCE) {
    const saved = process.env.ACADEMY_SAVED_SOURCE;
    assert.match(readFileSync(saved, 'utf8'), /MOV \[BX\], AL/);
    await fileInput.setInputFiles(saved);
    await waitText(page.locator('.editor-panel .panel-bar'), basename(saved));
    const setup = page.getByRole('textbox', { name: '初始内存' });
    if (!(await setup.isVisible())) await page.getByText('装载初始条件', { exact: true }).click();
    await setup.fill('10030=5A');
    await button('编译并装载').click();
    await waitText(status, '已装载');
    await button('运行').click();
    await waitText(status, 'HLT 停机');
    assert.equal(await ax.innerText(), '105B');
  }

  await fileInput.setInputFiles({ name: 'pause-test.asm', mimeType: 'text/plain', buffer: Buffer.from('start: INC AX\nJMP start') });
  await waitText(page.locator('.editor-panel .panel-bar'), 'pause-test.asm');
  await button('编译并装载').click();
  await waitText(status, '已装载');
  await button('运行').click();
  await page.waitForFunction(() => Number.parseInt(document.querySelector('[data-testid="history-count"]').textContent, 10) >= 4);
  await button('暂停').click();
  await page.waitForTimeout(210);
  const pausedAt = await stepCount.innerText();
  await page.waitForTimeout(250);
  assert.equal(await stepCount.innerText(), pausedAt);
  await button('单步').click();
  await waitText(stepCount, Number.parseInt(pausedAt, 10) + 1 + ' 步');

  await fileInput.setInputFiles({ name: 'invalid.asm', mimeType: 'text/plain', buffer: Buffer.from('NOP\nMOV AX,') });
  await button('编译并装载').click();
  await waitText(page.locator('.problems'), '第 2 行');
  assert.match(await page.locator('.problems').innerText(), /Error/);
  await fileInput.setInputFiles({ name: 'dos.asm', mimeType: 'text/plain', buffer: Buffer.from('INT 21H\nHLT') });
  await button('编译并装载').click();
  await waitText(status, '已装载');
  await button('运行').click();
  await waitText(page.locator('.bench-notice'), 'INT 21h');
  assert.equal(await status.innerText(), '执行错误');
  if (process.env.ACADEMY_VERIFY_COURSE_PAGE === '1') {
    await button('课程代码库').click();
    await page.getByRole('textbox', { name: '搜索课程代码' }).fill('循环累加');
    await waitText(page.getByRole('article', { name: '课件代码详情' }), '第 122 页');
    await button('查看原页 ↗').click();
    await verifyPage('-Page', '122');
  }
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  const result = {
    browser: browser.version(), external, errors, defaults: { address: '10030h', before: '5Ah', after: '5Bh' },
    edited: { address: '10031h', before: '90h', after: '92h' },
    checked: ['breakpoint, continue, step', 'Monaco edits, source-line map and errors', 'initial RAM and reset',
      'CPU registers, flags, RAM and CALL/PUSH/POP stack', 'MEMW bus visualization and Phase 3 netlist',
      'MartyPC LPT OUT and IN', 'editable local .asm load', 'PPT slide 122 original and one-click run',
      'pause and resume', 'unsupported DOS interrupt',
      ...(process.env.ACADEMY_SAVED_SOURCE ? ['reopened and executed the source saved through the Windows dialog'] : []),
      ...(process.env.ACADEMY_VERIFY_COURSE_PAGE === '1' ? ['PowerPoint opens exact original page'] : [])], courseAX: '000Fh',
  };
  writeFileSync(join(evidenceDir, 'phase4-check.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
