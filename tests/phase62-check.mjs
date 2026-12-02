import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [pw, target, evidence] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(resolve(pw, 'index.mjs')).href);
const browser = await chromium.connectOverCDP(target.replace(/^cdp:/, ''));
const page = browser.contexts()[0].pages()[0];
const button = name => page.getByRole('button', { name, exact: true });
const benchStatus = page.getByTestId('bench-status');
const count = number => page.getByTestId('history-count').filter({ hasText: new RegExp('^' + number + ' 步$') }).waitFor();
const cycle = phase => page.getByTestId('sync-cycle').filter({ hasText: phase }).waitFor();
const memory = address => page.locator('[data-address="' + address + '"]').innerText();
const ax = () => page.locator('[data-register="ax"] b').innerText();
const wait = (selector, value) => page.locator(selector).filter({ hasText: value }).waitFor();
const results = {};
try {
  page.setDefaultTimeout(12000);
  const editor = page.locator('.monaco-editor textarea');
  async function compile(source) {
    await editor.focus();
    await page.keyboard.press('Control+A');
    await page.keyboard.insertText(source);
    await button('编译并装载').click();
    await benchStatus.filter({ hasText: '已装载' }).waitFor();
    await count(0);
  }
  async function switchBoard(kind) {
    await button('硬件实验室').click();
    await page.getByLabel('实验板配置').selectOption(kind);
    await button('应用并重新初始化').click();
    await benchStatus.filter({ hasText: '已装载' }).waitFor();
    await count(0);
  }
  await button('实验工作台').click();
  await button('联合调试').click();
  await compile('MOV BYTE PTR [BX],5BH\nHLT');
  await switchBoard('max');
  await button('电路单步').click();
  await cycle('T1');
  await button('汇编工作台').click();
  await button('总线时序').click();
  assert.equal(await page.locator('.bus-phases [aria-pressed="true"]').innerText(), 'T1');
  assert.equal(await page.locator('.bus-panel [data-signal="MWTC"]').count(), 1);
  assert.equal(await page.locator('.bus-panel [data-signal="WR"]').count(), 0);
  assert.equal(await memory('10030'), '5A');
  await button('联合调试').click();
  await cycle('T1');
  await button('电路单步').click();
  await cycle('T2');
  assert.equal(await page.locator('.joint-wave [data-signal="MWTC"]').getAttribute('data-level'), '1');
  assert.equal(await page.locator('.joint-wave [data-signal="AMWC"]').getAttribute('data-level'), '1 → 0');
  assert.equal(await page.locator('.joint-board [data-net="MWTC"].is-live').count(), 0);
  await button('电路单步').click();
  await cycle('T3');
  await page.locator('.joint-board [data-net="MWTC"].is-live').waitFor({ state: 'attached' });
  await page.locator('.joint-board [data-flow-from="U6"][data-flow-to="U10"]').first().waitFor({ state: 'attached' });
  assert.equal(await memory('10030'), '5A');
  await button('单步').click();
  await count(1);
  assert.equal(await memory('10030'), '5B');
  await button('重置').click();
  await count(0);
  assert.equal(await memory('10030'), '5A');
  assert.equal(await page.locator('.joint-wave').count(), 0);
  await switchBoard('min');
  assert.equal(await page.locator('.joint-board [data-chip="U20"]').count(), 0);
  results.maximum = 'T1 survives switching views; T2 AMWC only; T3 MWTC and SRAM particle; reset and board reload';

  await compile('MOV CX,3\nMOV SI,30H\nMOV DI,40H\nREP MOVSB\nINC AX\nHLT');
  await page.locator('.monaco-editor textarea').focus();
  await page.keyboard.press('Control+Home');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F9');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F9');
  for(let i = 1; i <= 3; i++) { await button('单步').click(); await count(i); }
  await page.getByLabel('连续运行速度').selectOption('375');
  await button('运行').click();
  await wait('.bench-notice', '断点 · 第 4 行');
  await count(3);
  await button('运行').click();
  await count(4);
  await button('暂停').click();
  await page.waitForTimeout(475);
  await count(4);
  assert.equal(await page.locator('[data-register="cx"] b').innerText(), '0002');
  assert.equal(await page.locator('[data-register="si"] b').innerText(), '0031');
  assert.equal(await page.locator('[data-register="di"] b').innerText(), '0041');
  assert.equal(await memory('10040'), '5A');
  await wait('[data-testid="current-entry"]', '第 4 行');
  await wait('[data-testid="current-entry"]', 'REP 第 1 次');
  await button('运行').click();
  await wait('.bench-notice', '断点 · 第 5 行');
  await count(6);
  assert.equal(await page.locator('[data-register="cx"] b').innerText(), '0000');
  assert.equal(await page.locator('[data-register="si"] b').innerText(), '0033');
  assert.equal(await page.locator('[data-register="di"] b').innerText(), '0043');
  assert.equal(await memory('10041'), 'A5');
  assert.equal(await ax(), '0000');
  await button('运行').click();
  await count(8);
  assert.equal(await ax(), '0001');
  results.rep = 'REP breakpoint stops before iteration 1; pause after iteration 1; three iterations before next source breakpoint; resume through HLT';

  await compile('MOV DX,0300H\nMOV AX,5512H\nOUT DX,AX\nHLT');
  await switchBoard('ppi');
  for(let i=1;i<=3;i++){ await button('单步').click(); await count(i); }
  await wait('.bench-notice', '部分提交');
  await button('汇编工作台').click();
  await button('总线时序').click();
  await wait('.bus-panel', /0300h.*D7–D0.*12h.*已响应/);
  await wait('.bus-panel', /0301h.*D15–D8.*55h.*未接入/);
  results.io = 'word I/O lists both lanes and preserves partial effects';
  writeFileSync(join(evidence, 'phase62.json'), JSON.stringify(results, null, 2));
} finally { await browser.close(); }

