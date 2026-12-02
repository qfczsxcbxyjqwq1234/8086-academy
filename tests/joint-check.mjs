import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [playwrightDir, target, evidence] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(resolve(playwrightDir, 'index.mjs')).href);
const browser = await chromium.connectOverCDP(target.replace(/^cdp:/, ''));
const context = browser.contexts()[0];
const page = context.pages()[0];
const errors = [], external = [], results = [];
try {
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await context.route(/^https?:\/\/(?!(?:127\.0\.0\.1|localhost|(?:tauri|ipc)\.localhost)(?=[:/]|$))/, route => {
    external.push(route.request().url()); return route.abort('internetdisconnected');
  });
  await page.reload();
  const button = name => page.getByRole('button', { name, exact: true });
  const wait = (sel, value) => (typeof sel === 'string' ? page.locator(sel) : sel).filter({ hasText: value }).waitFor();
  const history = page.getByTestId('history-count');
  const current = page.getByTestId('current-entry');
  const stage = page.getByTestId('sync-stage');
  const ax = page.locator('[data-register="ax"] b');
  const memory = page.locator('[data-address="10030"]');
  const active = () => page.locator('.bench-board .eda-net.is-live').count();
  await button('实验工作台').click();
  await button('联合调试').click();
  const css = '.joint-grid';
  for (const area of ['.editor-panel', '.cpu-panel', '.memory-panel', '.bench-board']) {
    await page.locator(css + ' ' + area).waitFor();
  }
  assert.equal(await page.locator('.bench-board [data-chip]').count(), 11);
  const editor = page.locator('.monaco-editor textarea');
  async function load(code) {
    await editor.focus();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(code);
    await button('编译并装载').click();
    await wait(page.getByTestId('bench-status'), '已装载');
    await wait(history, /^0 步$/);
  }
  const step = () => button('单步').click();
  const pin = () => button('电路单步').click();
  const clear = async () => {
    await button('重置').click();
    await wait(history, /^0 步$/);
    await wait(ax, /^0000$/);
    assert.equal(await active(), 0);
  };
  async function pausedAt(phase) {
    await wait(page.getByTestId('sync-cycle'), phase);
    await wait(stage, '指令前快照');
    const timeline = await page.getByTestId('sync-cycle').innerText();
    await button('播放电路').click();
    await button('暂停回放').click();
    await new Promise(done => setTimeout(done, 350));
    assert.equal(await page.getByTestId('sync-cycle').innerText(), timeline);
  }
  for (const [kind, operation, value, before, prefix] of [
    ['read', 'MOV AL,[BX]', '105A', '1000', 'MOV AX,1000H\nMOV DS,AX\nMOV BX,0030H'],
    ['write', 'MOV [BX],AL', '105B', '105B', 'MOV AX,1000H\nMOV DS,AX\nMOV BX,0030H\nMOV AL,5BH'],
  ]) {
    const firstCount = prefix.split('\n').length;
    await load(prefix + '\n' + operation + '\nHLT');
    for (let i = 0; i < firstCount; i++) { await step(); await wait(history, new RegExp('^' + (i + 1) + ' 步$')); }
    await step();
    await wait(ax, new RegExp('^' + value + '$'));
    await wait(history, new RegExp('^' + (firstCount + 1) + ' 步$'));
    await page.locator('.bench-board [data-net="' + (kind === 'read' ? 'RD' : 'WR') + '"].is-live').waitFor({ state: 'attached' });
    assert.equal(await memory.innerText(), kind === 'read' ? '5A' : '5B');
    await clear();
    for (let i = 0; i < firstCount; i++) { await pin(); await wait(history, new RegExp('^' + (i + 1) + ' 步$')); }
    await pin();
    await pausedAt('T1');
    await wait(current, '第 ' + (firstCount + 1) + ' 行');
    assert.equal(await ax.innerText(), before);
    assert.equal(await memory.innerText(), '5A');
    await page.locator('.bench-board [data-net="ALE"].is-live').waitFor({ state: 'attached' });
    await pin(); await wait(page.getByTestId('sync-cycle'), 'T2');
    await button('播放电路').click();
    await wait(page.getByTestId('sync-cycle'), 'T3');
    await button('暂停回放').click();
    assert.equal(await ax.innerText(), before);
    assert.equal(await memory.innerText(), '5A');
    if (kind === 'write') await page.screenshot({ path: join(evidence, '02-write-T3.png'), animations: 'disabled' });
    await pin(); await wait(page.getByTestId('sync-cycle'), 'T4');
    await step();
    await wait(history, new RegExp('^' + (firstCount + 1) + ' 步$'));
    await wait(ax, new RegExp('^' + value + '$'));
    assert.equal(await memory.innerText(), kind === 'read' ? '5A' : '5B');
    await clear();
    results.push({ kind, result: value, checked: ['instruction step', 'T1–T4', 'pause/resume', 'mode switch', 'RAM', 'reset'] });
  }
  for (const [name, code, value, explanation] of [
    ['transfer', 'MOV AX,1234H\nMOV BX,5678H\nMOV CX,AX\nHLT', '1234', '指令执行'],
    ['alu', 'MOV AX,0005H\nMOV BX,0003H\nADD AX,BX\nHLT', '0008', 'ALU 运算'],
  ]) {
    await load(code);
    await step(); await wait(history, /^1 步$/);
    await pin(); await wait(history, /^2 步$/);
    await pin(); await wait(history, /^3 步$/);
    await wait(ax, value);
    await wait('.joint-events', explanation);
    assert.equal(await active(), 0);
    assert.equal(await memory.innerText(), '5A');
    if (name === 'transfer') await wait('[data-register="cx"] b', '1234');
    if (name === 'alu') assert.equal(await page.locator('[data-flag="CF"] b').innerText(), '0');
    await button('播放电路').click();
    await button('暂停回放').click();
    assert.match(await history.innerText(), /^3 步$/);
    await button('播放电路').click();
    await wait(page.getByTestId('bench-status'), 'HLT 停机');
    await wait(history, /^4 步$/);
    await clear();
    await pin(); await wait(history, /^1 步$/);
    await step(); await wait(history, /^2 步$/);
    await step(); await wait(history, /^3 步$/);
    await wait(ax, value);
    assert.equal(await active(), 0);
    await clear();
    results.push({ name, result: value, checked: ['instruction step', 'circuit step', 'mode switch', 'pause/resume', 'no operand bus', 'reset'] });
  }
  await load('MOV AX,[BX]\nHLT');
  const separator = page.getByRole('separator', { name: '拖动调节电路宽度' });
  const oldSize = Number(await separator.getAttribute('aria-valuenow'));
  await separator.press('ArrowRight');
  assert.ok(Number(await separator.getAttribute('aria-valuenow')) > oldSize);
  const position = await separator.boundingBox();
  await page.mouse.move(position.x + position.width / 2, position.y + 40);
  await page.mouse.down();
  await page.mouse.move(position.x + 45, position.y + 40, { steps: 5 });
  await page.mouse.up();
  const savedSize = Number(await separator.getAttribute('aria-valuenow'));
  assert.ok(savedSize > oldSize + 2);
  await button('内存').first().click();
  await page.locator('.joint-grid .memory-panel').waitFor({ state: 'hidden' });
  await button('内存').first().click();
  await button('全屏实验').click();
  await page.locator('.joint-fullscreen').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.joint-fullscreen').waitFor({ state: 'hidden' });
  await button('十六进制').click();
  await wait(ax, '0000000000000000');
  await button('二进制').click();
  await pin(); await wait(page.getByTestId('sync-cycle'), 'T1');
  await pin(); await wait(page.getByTestId('sync-cycle'), 'T2');
  await pin(); await wait(page.getByTestId('sync-cycle'), 'T3');
  await page.locator('.joint-wave summary').click();
  await page.getByRole('img', { name: 'T1 到 T4 总线教学波形' }).waitFor();
  await page.locator('.joint-wave summary').click();
  await page.screenshot({ path: join(evidence, '01-four-panel-T3.png'), animations: 'disabled' });
  await pin(); await wait(page.getByTestId('sync-cycle'), 'T4');
  await pin(); await wait(ax, 'A55A');
  await page.screenshot({ path: join(evidence, '03-instruction-committed.png'), animations: 'disabled' });
  await load('MOV BX,0031H\nMOV AX,[BX]\nHLT');
  await step(); await wait(history, /^1 步$/);
  await pin(); await wait(page.getByTestId('sync-cycle'), 'T1');
  await wait('.joint-events', '10031h');
  await button('周期单步').click(); await wait('.joint-events', '10032h');
  assert.equal(await memory.innerText(), '5A');
  await button('周期单步').click(); await wait(history, /^2 步$/);
  await wait(ax, /^00A5$/);
  await clear();
  await page.getByRole('checkbox', { name: '预取' }).check();
  await pin(); await wait('.joint-events', 'BIU 预取');
  await wait('.joint-events strong', 'CODE 预取');
  await step(); await wait(history, /^1 步$/);
  await clear();
  results.push({ name: 'odd-word-and-prefetch', result: '10031h+10032h; CODE separate', checked: ['cycle step', 'independent fetch', 'reset'] });
  await page.reload();
  await button('实验工作台').click();
  await button('联合调试').click();
  assert.equal(Number(await page.getByRole('separator', { name: '拖动调节电路宽度' }).getAttribute('aria-valuenow')), savedSize);
  results.push({ name: 'layout', result: 'drag width persists after reload; fold, fullscreen, binary and wave checked' });
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(JSON.stringify({ results, errors, external }, null, 2));
} finally {
  writeFileSync(join(evidence, 'joint.json'), JSON.stringify({ results, errors, external }, null, 2) + '\n');
  await browser.close();
}
