import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [pw,target,evidence]=process.argv.slice(2);
const {chromium}=await import(pathToFileURL(resolve(pw,'index.mjs')).href);
const browser=await chromium.connectOverCDP(target.replace(/^cdp:/,''));
try {
  const page=browser.contexts()[0].pages()[0], button=name=>page.getByRole('button',{name,exact:true});
  await button('实验工作台').click();await button('联合调试').click();
  const get=async name=>Number(await page.getByRole('separator',{name,exact:true}).getAttribute('aria-valuenow'));
  const sizes={width:await get('拖动调节电路宽度'),editor:await get('调整编辑器与寄存器'),
    bottom:await get('调整上方工作区和内存'),log:await get('调整内存与执行日志宽度')};
  assert.deepEqual(sizes,JSON.parse(readFileSync(join(evidence,'phase61.json'),'utf-8')).layout);
  assert.equal(await page.getByLabel('布局预设').inputValue(),'debug');
  await button('硬件实验室').click();
  assert.match(await page.getByLabel('硬件实验室').innerText(),/当前 · 课堂 8255/);
  writeFileSync(join(evidence,'restarted.json'),JSON.stringify({sizes,profile:'课堂 8255'},null,2));
  console.log('Separate Windows process restored the hardware and dock layout.');
} finally {await browser.close();}
