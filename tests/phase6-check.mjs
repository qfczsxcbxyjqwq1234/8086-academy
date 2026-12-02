import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const [playwrightDir, target, evidence] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(resolve(playwrightDir, 'index.mjs')).href);
const browser = await chromium.connectOverCDP(target.replace(/^cdp:/, ''));
const context = browser.contexts()[0];
const page = context.pages()[0];
const errors = [], external = [];
const results = {};
try {
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await context.route(/^https?:\/\/(?!(?:127\.0\.0\.1|localhost|(?:tauri|ipc)\.localhost)(?=[:/]|$))/, route => {
    external.push(route.request().url()); return route.abort('internetdisconnected');
  });
  await page.reload();
  await page.getByRole('heading', { name: '学习首页' }).waitFor();
  await page.evaluate(() => localStorage.setItem('academy8086.learning.v1', JSON.stringify({
    last: 'signals', completed: ['signals'], favorites: ['signals'], notes: { signals: '0.5 升级样本' },
    answers: { 'orientation-1': { status: 'incorrect', attempts: 1, misses: 1 } }, activity: [],
  })));
  await page.reload();
  const button = name => page.getByRole('button', { name, exact: true });
  const top = name => page.getByRole('navigation', { name: '学习平台' }).getByRole('button', { name, exact: true });
  const wait = (sel, value) => (typeof sel === 'string' ? page.locator(sel) : sel).filter({ hasText: value }).waitFor();
  const shot = file => page.screenshot({ path: join(evidence, file + '.png'), animations: 'disabled' });
  await wait(page.getByTestId('dashboard-completed'), /1\s*\/\s*35/);
  await button('继续上次学习 →').click();
  const note = page.getByRole('textbox', { name: '本节学习笔记' });
  await note.waitFor();
  assert.equal(await note.inputValue(), '0.5 升级样本');
  await button('★ 已收藏').waitFor();
  await top('复习中心').click();
  await button('错题 1').click();
  assert.equal(await page.locator('[data-quiz="orientation-1"]').count(), 1);
  results.compatibility = '0.5 stable storage key, completed, favorites, notes, answers and last lesson';

  await top('课程中心').click();
  await page.locator('.chapter-rail button').nth(1).click();
  const topics = page.locator('.lesson-row');
  assert.equal(await topics.count(), 20);
  await shot('01-chapter-two');
  await topics.filter({ hasText: '让同一偏移读取 DS 或 ES' }).click();
  await page.getByRole('heading', { name: '学习目标' }).waitFor();
  await wait('.lesson-reading', '方言差异已核验');
  const ds = page.locator('[data-example="ch2-31-1"]');
  const es = page.locator('[data-example="ch2-31-2"]');
  assert.equal(await ds.getByRole('button', { name: '一键运行' }).isDisabled(), true);
  assert.match(await ds.locator('pre').innerText(), /MOV AX,\[2000H\]/);
  await button('查看原始课件 ↗').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: '第 31 页' }).waitFor();
  await wait(dialog.locator('.source-transcript'), 'MOV AX,ES:[2000H]');
  await button('在 PowerPoint 定位原页 ↗').click();
  await dialog.getByRole('status').waitFor({ timeout: 30000 });
  assert.match(await dialog.getByRole('status').innerText(), /PowerPoint 已定位到第 31 页/);
  const ppt = await promisify(execFile)('powershell.exe', ['-NoLogo','-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',
    fileURLToPath(new URL('./native-source-check.ps1', import.meta.url)), '-Chapter','2','-Page','31'], { timeout: 14000, windowsHide: true });
  results.source = ppt.stdout.trim();
  await shot('02-source');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await es.getByRole('button', { name: '运行并查看硬件' }).click();
  await wait('[data-register="ax"] b', '5678');
  await wait('.joint-events', '16000h');
  await shot('03-real-es');
  await button('← 返回上次知识点').click();
  await page.locator('[data-lab="system-ds"]').getByRole('button').click();
  await wait(page.getByTestId('bench-status'), '已装载');
  await button('电路单步').click();
  await wait('.joint-events', '12000h');
  await button('单步').click();
  await wait('[data-register="ax"] b', '1234');
  results.originalExample = 'ES 16000h AX 5678h; DS adaptation 12000h AX 1234h; original locked from one-click due to dialect';

  await button('← 返回上次知识点').click();
  await page.locator('.lesson-rail button').filter({ hasText: '慢速器件与 READY 等待' }).click();
  const waits = page.getByRole('slider', { name: '等待拍数' });
  await waits.press('ArrowRight');
  await waits.press('ArrowRight');
  await button('Tw2').click();
  await wait('.graphic-caption', '等待 READY');
  await shot('04-ready-diagram');
  await button('标记学完').click();
  await top('学习首页').click();
  await wait(page.getByTestId('dashboard-completed'), /2\s*\/\s*35/);
  await top('复习中心').click();
  await page.getByLabel('复习章节').selectOption('ch2');
  await button('随堂题').click();
  assert.equal(await page.locator('[data-quiz]').count(), 40);
  await button('汇编练习').click();
  const assignment = page.locator('[data-assignment="segword"]');
  await assignment.getByRole('textbox').fill('MOV AX,[BX]\nHLT');
  await assignment.getByRole('button').click();
  await wait(assignment.getByRole('status'), '全部用例通过');
  assert.equal(await assignment.locator('[role="status"] p b').count(), 3);
  await shot('05-segment-assignment');
  results.grade = '3 actual MartyPC cases, aligned and unaligned addresses';
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(JSON.stringify({ ...results, errors, external }, null, 2));
} finally {
  writeFileSync(join(evidence, 'phase6.json'), JSON.stringify({ ...results, errors, external }, null, 2) + '\n');
  await browser.close();
}
