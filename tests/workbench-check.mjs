import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [playwrightDir, target, evidenceDir] = process.argv.slice(2);
if (!playwrightDir || !target || !evidenceDir) throw new Error('Usage: node tests/workbench-check.mjs PlaywrightCoreDir URL-or-CDP-endpoint EvidenceDir');
const { chromium } = await import(pathToFileURL(resolve(playwrightDir, 'index.mjs')).href);
const desktop = target.startsWith('cdp:');
const browser = desktop ? await chromium.connectOverCDP(target.slice(4)) :
  await chromium.launch({ channel: process.env.ACADEMY_BROWSER_CHANNEL ?? 'msedge', headless: true });
const errors = [];
const failed = [];
const external = [];
mkdirSync(evidenceDir, { recursive: true });

try {
  const context = desktop ? browser.contexts()[0] : await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = desktop ? context.pages().find(p => p.url().includes('tauri.localhost')) ?? context.pages()[0] : await context.newPage();
  assert.ok(page, 'No application target');
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('requestfailed', request => failed.push({ url: request.url(), error: request.failure()?.errorText }));
  await context.route(/^https?:\/\/(?!(?:127\.0\.0\.1|localhost|(?:tauri|ipc)\.localhost)(?=[:/]|$))/, async route => {
    external.push(route.request().url());
    await route.abort('internetdisconnected');
  });
  if (desktop) await page.reload();
  else await page.goto(target);

  await page.waitForSelector('.learning-shell, .workspace, .academy');
  const workbench = page.getByRole('button', { name: '实验工作台', exact: true });
  if (await workbench.count()) await workbench.click();
  const legacy = page.getByRole('button', { name: '固定读实验', exact: true });
  const isLegacyPane = await legacy.count() > 0;
  if (isLegacyPane) await legacy.click();
  const panel = page.locator(isLegacyPane ? '.legacy-window' : '.academy');

  const button = (name) => panel.getByRole('button', { name, exact: true });
  const pin = key => panel.locator(`[data-pin-key="${key}"]`);
  const net = id => panel.locator(`[data-net="${id}"]`);
  const chip = id => panel.locator(`[data-chip="${id}"]`);
  const text = name => panel.getByTestId(name).innerText();
  const pressed = locator => locator.getAttribute('aria-pressed');
  const inspect = panel.getByRole('complementary', { name: '电路检查器' });
  const selectChip = panel.getByRole('combobox', { name: '选择器件' });
  const selectNet = panel.getByRole('combobox', { name: '查找网络' });
  const canvas = panel.locator('.eda-canvas');
  await canvas.waitFor();
  assert.equal(await panel.locator('[data-chip]').count(), 11);
  assert.match(await text('erc'), /网表校验通过/);
  await page.screenshot({ path: join(evidenceDir, 'full-schematic.png') });

  await pin('U1:16').click();
  assert.equal(await text('selected-net'), 'AD0');
  assert.equal(await inspect.locator('[data-endpoint]').count(), 2);
  assert.match(await inspect.locator('[data-endpoint="U3:1"]').innerText(), /DI0/);
  assert.match(await inspect.locator('[data-endpoint="U6:1"]').innerText(), /A0/);
  assert.equal(await panel.locator('.eda-pin.is-selected').count(), 3);
  await button('追踪网络').click();
  assert.equal(await panel.locator('.wire-layer [data-net]').count(), 1);
  await button('完整').click();
  const adToggle = panel.locator('[data-bus-toggle="ad"]');
  await adToggle.click();
  assert.equal(await adToggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await panel.locator('.wire-layer [data-net^="AD"]').count(), 16);
  await net('AD4').focus();
  await page.keyboard.press('Enter');
  assert.equal(await text('selected-net'), 'AD4');
  await adToggle.click();
  await pin('U3:19').click();
  assert.equal(await text('selected-net'), 'LA0');
  assert.match(await inspect.locator('[data-endpoint="U9:2"]').innerText(), /1B/);
  await button('地址').click();
  assert.equal(await net('RD').count(), 0);
  await button('控制').click();
  assert.equal(await net('RD').count(), 1);
  assert.equal(await net('data').count(), 0);
  await button('数据').click();
  assert.equal(await net('data').count(), 1);
  assert.equal(await net('RD').count(), 0);
  await button('完整').click();

  const initialView = await canvas.getAttribute('viewBox');
  await button('放大画布').click();
  assert.notEqual(await canvas.getAttribute('viewBox'), initialView);
  await button('恢复布局').click();
  const canvasBox = await canvas.boundingBox();
  await page.mouse.move(canvasBox.x + 12, canvasBox.y + 15);
  await page.mouse.down();
  await page.mouse.move(canvasBox.x + 58, canvasBox.y + 40, { steps: 8 });
  await page.mouse.up();
  assert.notEqual(await canvas.getAttribute('viewBox'), initialView);
  await button('恢复布局').click();

  const originalX = await chip('U3').getAttribute('data-x');
  const handle = await chip('U3').locator('.chip-body').boundingBox();
  await page.mouse.move(handle.x + handle.width * .5, handle.y + 12);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width * .5 + 24, handle.y + 29, { steps: 9 });
  await page.mouse.up();
  assert.notEqual(await chip('U3').getAttribute('data-x'), originalX);
  await pin('U1:16').click();
  assert.equal(await text('selected-net'), 'AD0');
  assert.equal(await inspect.locator('[data-endpoint="U3:1"]').count(), 1);
  await button('恢复布局').click();
  assert.equal(await chip('U3').getAttribute('data-x'), originalX);

  await button('真实引脚').click();
  for (const [ref, count] of Object.entries({ U1: 40, U2: 18, U3: 20, U4: 20, U5: 20, U6: 20, U7: 20, U8: 16, U9: 14, U10: 28, U11: 28 })) {
    await selectChip.selectOption(ref);
    const keys = await panel.locator('[data-package-pin]').evaluateAll(pins => pins.map(p => p.getAttribute('data-package-pin')));
    assert.deepEqual(keys, Array.from({ length: count }, (_, i) => `${ref}:${i + 1}`));
  }
  await selectChip.selectOption('U2');
  const tank = panel.locator('[data-package-pin="U2:15"]');
  await tank.hover();
  assert.match(await panel.locator('.package-foot').innerText(), /TNK/);
  await tank.click();
  assert.match(await inspect.innerText(), /有意留空/);
  await selectChip.selectOption('U1');
  const rdPin = panel.locator('[data-package-pin="U1:32"]');
  await rdPin.click();
  assert.match(await inspect.innerText(), /低有效/);
  const beforeZoom = (await panel.locator('.dip-view').boundingBox()).width;
  await button('放大封装').click();
  assert.ok((await panel.locator('.dip-view').boundingBox()).width > beforeZoom);
  await button('还原封装比例').click();
  await page.screenshot({ path: join(evidenceDir, 'pinout.png') });
  await button('追踪网络').click();
  assert.equal(await net('RD').count(), 1);

  const runs = [];
  if (desktop) {
    const stage = index => panel.getByRole('button', { name: new RegExp(`^T${index} `) });
    const lamps = panel.locator('.signal-table');
    const selectedPhase = index => page.waitForFunction(i => document.querySelector('.phase-steps button[aria-pressed=true]')?.textContent?.startsWith(`T${i}`), index);
    for (const [preset, address, read, bank, a0bhe, transceiver, liveData] of [
      ['even', '10030h', '5Ah', 'U10', 'A0=0 · BHE#=1', 'U6', 'D0'],
      ['odd', '10031h', 'A5h', 'U11', 'A0=1 · BHE#=0', 'U7', 'D8'],
    ]) {
      await panel.getByRole('combobox', { name: '地址预置' }).selectOption(preset);
      await panel.getByRole('button', { name: /执行指令/ }).click();
      await panel.getByTestId('address').filter({ hasText: address }).waitFor();
      assert.match(await text('access'), new RegExp(read));
      assert.match(await text('bank'), new RegExp(`${bank}.*0018h`));
      assert.equal(await text('a0bhe'), a0bhe);
      assert.equal(await text('csip'), '1000:0100');
      await selectedPhase(1);
      assert.equal(await text('raw-bus'), 'MEMR');
      assert.match(await lamps.innerText(), /0 → 1 → 0/);
      await button('单步').click();
      await selectedPhase(2);
      assert.match(await lamps.innerText(), /1 → 0/);
      await stage(3).click();
      await selectedPhase(3);
      assert.equal(await text('raw-rd'), '低');
      assert.match(await text('signal-flow'), new RegExp(`${bank}.*?${transceiver}.*?U1`, 's'));
      await selectNet.selectOption(liveData);
      assert.ok(await net(liveData).evaluate(g => g.classList.contains('is-live')));
      assert.match(await inspect.innerText(), new RegExp(transceiver));
      assert.match(await inspect.innerText(), new RegExp(bank));
      if (preset === 'even') await page.screenshot({ path: join(evidenceDir, 'dynamic-T3.png') });
      await button('播放').click();
      await button('暂停').click();
      assert.equal(await pressed(stage(3)), 'true');
      await button('播放').click();
      await selectedPhase(4);
      assert.equal(await text('csip'), '1000:0100 → 1000:0102');
      assert.equal(await text('al'), `00h → ${read}`);
      runs.push({ preset, address, bank: await text('bank'), a0bhe, al: await text('al'), csip: await text('csip') });
      await panel.getByRole('button', { name: /重新执行/ }).click();
      await selectedPhase(1);
    }
    await button('复位').click();
    assert.equal(await text('address'), '—');
  }
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
  const result = { url: page.url(), desktop, browser: browser.version(), chips: 11, nets: 74, runs,
    tested: ['bus expansion and net selection', 'terminal tracing', 'layer filters', 'zoom and pan',
      'drag and preserve nets', 'all DIP pinouts', ...(desktop ? ['MartyPC even/odd reads', 'T1–T4 and playback'] : [])],
    external, errors, failed };
  writeFileSync(join(evidenceDir, 'workbench.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
