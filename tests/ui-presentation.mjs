import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [pw, target, evidence] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(resolve(pw, 'index.mjs')).href);
const browser = await chromium.connectOverCDP(target.replace(/^cdp:/, ''));
const page = browser.contexts()[0].pages()[0];
const button = name => page.getByRole('button', { name, exact:true });
const results = {};
async function fits(selector) {
  const box = await page.locator(selector).first().boundingBox();
  const { width, height } = await page.evaluate(() => ({ width:innerWidth, height:innerHeight }));
  assert.ok(box && box.width > 1 && box.height > 1 && box.x >= -1 && box.y >= -1 &&
    box.x + box.width <= width+1 && box.y + box.height <= height+1, selector+' '+JSON.stringify(box));
}
try {
  await page.setViewportSize({width:1000,height:670});
  await button('学习首页').waitFor();
  await fits('.open-bench');
  assert.ok(await page.locator('.hero-plate img').evaluate(img => img.complete && img.naturalWidth > 0));
  await button('打开实验工作台').click();
  await button('联合调试').click();
  await fits('.bench-toolbar'); await fits('.joint-column-split'); await fits('.bench-timeline');
  await page.emulateMedia({ reducedMotion:'reduce' });
  await button('编译并装载').click();
  for (let i=1;i<=6;i++) {
    await button('单步').click();
    await page.getByTestId('history-count').filter({hasText:i+' 步'}).waitFor();
    if(i===4) {
      const ax=page.locator('[data-register=ax]');
      assert.match(await ax.getAttribute('class'),/changed/);
      assert.equal(await ax.locator('b').innerText(),'105A');
      assert.equal(await ax.evaluate(el=>getComputedStyle(el).animationName),'none');
    }
  }
  const cell=page.locator('td[data-address="10030"]');
  assert.equal(await cell.innerText(),'5B');
  assert.match(await cell.getAttribute('class'),/mem-write/);
  assert.ok(await page.locator('.joint-log [data-kind="write"]').count() > 0);
  assert.ok(await page.locator('.monaco-editor .bench-executed-line').count() > 0);
  assert.equal(await page.locator('.monaco-editor .monaco-editor-background').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  await button('硬件实验室').click();
  const dialog = page.getByRole('dialog',{name:'硬件实验室'});
  assert.ok(await dialog.evaluate(el=>el.matches(':modal') && el.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await button('课程中心').click();
  await page.getByLabel('搜索知识点').fill('___no_such_lesson___');
  await page.getByText('没有找到相符的知识点或页码。',{exact:true}).waitFor();
  await button('实验工作台').click();
  assert.equal(await cell.innerText(),'5B');
  for(const [width,height] of [[1280,800],[1500,960]]) {
    await page.setViewportSize({width,height});
    await fits('.joint-column-split'); await fits('.bench-timeline'); await fits('.cpu-panel');
  }
  results.views=['1000×670','1280×800','1500×960'];
  results.states='AX change + reduced motion, 5B write, Monaco highlight, modal focus/Escape, empty course search, navigation preserves state';
  writeFileSync(join(evidence,'ui-presentation.json'),JSON.stringify(results,null,2));
} finally { await browser.close(); }
