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
const errors = [];
const external = [];
const record = {};
try {
  page.setDefaultTimeout(12_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await context.route(/^https?:\/\/(?!(?:127\.0\.0\.1|localhost|(?:tauri|ipc)\.localhost)(?=[:/]|$))/, async route => {
    external.push(route.request().url());
    await route.abort('internetdisconnected');
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const top = name => page.getByRole('navigation', { name: '学习平台' }).getByRole('button', { name, exact: true });
  const shot = name => page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled' });
  const waitText = (locator, value) => locator.filter({ hasText: value }).waitFor();
  const lesson = id => page.locator('[data-lesson-id="' + id + '"]:visible');
  const notes = page.getByRole('textbox', { name: '本节学习笔记' });
  const ax = page.locator('[data-register="ax"] b');
  const openSignals = () => button(/地址、数据和控制如何一起完成读写/).first().click();

  await page.reload();
  await page.getByRole('heading', { name: '学习首页' }).waitFor();
  assert.equal((await page.getByTestId('dashboard-completed').textContent()).replace(/\s/g, ''), '0/35');
  await top('课程中心').click();
  assert.equal(await page.locator('.chapter-rail button').count(), 10);
  assert.equal(await page.locator('.lesson-row').count(), 15);
  await shot('02-courses');
  const counts = [82, 121, 256, 155, 78, 98, 44, 180, 63, 55];
  for (const [index, count] of counts.entries()) {
    await page.locator('.chapter-rail button').nth(index).click();
    await button('展开页码索引').click();
    assert.equal(await page.locator('.page-grid button').count(), count);
  }
  record.index = counts.reduce((sum, count) => sum + count);
  await page.getByRole('searchbox', { name: '搜索知识点' }).fill('BIU');
  await button(/引脚复用、取指队列与 8086 内部数据流/).click();
  await lesson('core-flow').waitFor();
  const graph = lesson('core-flow').locator('.architecture-graph');
  await graph.getByRole('button', { name: 'BIU', exact: true }).click();
  const alu = graph.getByRole('button', { name: 'ALU', exact: true });
  await alu.click();
  assert.equal(await alu.getAttribute('aria-pressed'), 'true');
  await button('☆ 收藏').click();
  await notes.fill('验证笔记：先观察 BIU，再观察 ALU。');
  await lesson('core-flow').locator('.architecture-graph').scrollIntoViewIfNeeded();
  await shot('03-knowledge');
  await button('标记学完').click();
  await page.reload();
  await waitText(page.getByTestId('dashboard-completed'), /1\s*\/\s*35/);
  await button('继续上次学习 →').click();
  await lesson('core-flow').waitFor();
  assert.match(await notes.inputValue(), /先观察 BIU/);
  await button('★ 已收藏').waitFor();
  await openSignals();
  await lesson('signals').waitFor();
  record.progress = '1/35; notes and favorite restored after WebView reload';

  await button('查看原始课件 ↗').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: '第 25 页' }).waitFor();
  await dialog.locator('.source-transcript').waitFor();
  assert.match(await dialog.locator('.source-transcript').textContent(), /总线/);
  await button('在 PowerPoint 定位原页 ↗').click();
  await waitText(dialog.getByRole('status'), 'PowerPoint 已定位到第 25 页');
  const source = await promisify(execFile)('powershell.exe', ['-NoLogo', '-NoProfile', '-STA',
    '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('./native-source-check.ps1', import.meta.url)), '-Chapter', '1', '-Page', '25'], { timeout: 14_000, windowsHide: true });
  record.source = source.stdout.trim();
  if (process.env.ACADEMY_LOCAL_TRANSCRIPT) {
    const input = dialog.getByLabel('导入原文索引');
    await input.setInputFiles({ name: 'bad-version.json', mimeType: 'application/json', buffer: Buffer.from('{"version":0}') });
    await waitText(dialog.locator('.source-import'), '无法读取索引');
    await input.setInputFiles(process.env.ACADEMY_LOCAL_TRANSCRIPT);
    await waitText(dialog.locator('.source-import'), '已导入 PPT-index.local.json');
    record.import = 'rejects wrong version; imports and keeps original page text visible';
  }
  await shot('04-source');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  const sample = page.locator('[data-example="ch3-28-1"]:visible');
  await sample.scrollIntoViewIfNeeded();
  await shot('03b-lesson-lab');
  await sample.getByRole('button', {name: '一键运行', exact: true}).click();
  await waitText(ax, 'A55A');
  await waitText(page.getByTestId('bench-status'), /到达程序末尾|HLT 停机/);
  record.teacher = { example: 'ch3-28-1', ax: await ax.innerText() };
  await shot('05-teacher-example');
  await button('← 返回上次知识点').click();
  await lesson('signals').waitFor();
  await sample.getByRole('button', { name: '运行并查看硬件' }).click();
  await waitText(ax, 'A55A');
  await page.locator('.bench-board [data-net="RD"].is-live').waitFor({ state: 'attached' });
  assert.equal(await page.locator('.bench-board [data-chip]').count(), 11);
  await shot('06-circuit');
  record.board = { devices: 11, activeNet: 'RD', address: '10030h' };

  await top('复习中心').click();
  await button('随堂题').click();
  const quiz = page.locator('[data-quiz]').filter({ has: page.locator('.quiz-options') }).first();
  await quiz.locator('.quiz-options button').last().click();
  await quiz.getByRole('button', { name: '检查答案' }).click();
  await waitText(quiz.getByRole('status'), '再想一步');
  await button('错题 1').click();
  assert.equal(await page.locator('[data-quiz]').count(), 1);
  await page.locator('[data-quiz] .quiz-options button').first().click();
  await button('检查答案').click();
  await waitText(page.locator('[data-quiz] [role="status"]'), '回答正确');
  await button('汇编练习').click();
  for (const [id, program] of [
    ['memory', 'MOV AL,[BX]\nADD AL,1\nMOV [BX],AL\nHLT'],
    ['add', 'ADD AL,BL\nHLT'],
    ['xor', 'XOR AX,BX\nHLT'],
  ]) {
    const assignment = page.locator('[data-assignment="' + id + '"]');
    await assignment.getByRole('textbox').fill(program);
    await assignment.getByRole('button', { name: '真实模拟器判分' }).click();
    await waitText(assignment.getByRole('status'), '全部用例通过');
    assert.equal(await assignment.locator('[role="status"] p b').count(), 3);
  }
  await shot('07-review-simulator');
  const assignment = page.locator('[data-assignment="memory"]');
  await assignment.getByRole('textbox').fill('MOV AL,5BH\nHLT');
  await assignment.getByRole('button', { name: '真实模拟器判分' }).click();
  await waitText(assignment.getByRole('status'), '还有用例未通过');
  assert.equal(await assignment.locator('[role="status"] p b').filter({ hasText: '未通过' }).count(), 3);
  record.grading = '3 exercises x 3 real CPU inputs, 3 rejected fixed-answer inputs';
  await top('实验工作台').click();
  await waitText(ax, 'A55A');
  await top('学习首页').click();
  const programs = page.locator('.activity-sub + .activity-row');
  await waitText(programs, '到达程序末尾');
  assert.equal(await page.locator('.dashboard-favs button').count(), 1);
  await shot('01-dashboard');
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(JSON.stringify({ ...record, errors, external }, null, 2));
} finally {
  writeFileSync(join(evidence, 'phase5.json'), JSON.stringify({ ...record, errors, external }, null, 2) + '\n');
  await browser.close();
}
