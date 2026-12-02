import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [pw, target, evidence] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(resolve(pw, 'index.mjs')).href);
const browser = await chromium.connectOverCDP(target.replace(/^cdp:/, ''));
const page = browser.contexts()[0].pages()[0];
const button = name => page.getByRole('button', { name, exact: true });
const checks = {};
async function snap(name) {
  await page.mouse.move(1, 1);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(170);
  await page.screenshot({ path: join(evidence, name + '.png') });
}
try {
  await page.setViewportSize({width: 1500, height: 960});
  await button('学习首页').waitFor();
  await snap('01-home');
  await button('课程中心').click();
  await snap('04-courses');
  await button('实验工作台').click();
  await button('联合调试').click();
  await button('编译并装载').click();
  await page.getByTestId('bench-status').filter({hasText:'已装载'}).waitFor();
  for (let i=1; i<=6; i++) {
    await button('单步').click();
    await page.getByTestId('history-count').filter({hasText:i + ' 步'}).waitFor();
  }
  await snap('02-joint');
  await button('汇编工作台').click();
  await button('专注布局').click();
  await button('完整电路').click();
  await snap('03-circuit');
  await button('并排布局').click();
  await button('汇编编辑器').click();
  await page.locator('.bench-right').screenshot({path:join(evidence,'05-state.png')});
  await button('硬件实验室').click();
  await snap('06-hardware');
  await button('关闭').click();
  await button('真实引脚').click();
  await snap('07-dip');
  await button('课程中心').click();
  await page.locator('.lesson-row').first().click();
  await snap('08-lesson');
  await button('实验工作台').click();
  checks.steps = await page.getByTestId('history-count').innerText();
  assert.equal(checks.steps,'6 步');
  checks.window = await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
  writeFileSync(join(evidence,'gallery.json'),JSON.stringify(checks,null,2));
} finally { await browser.close(); }
