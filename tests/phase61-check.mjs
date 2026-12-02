import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [pw,target,evidence] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(resolve(pw,'index.mjs')).href);
const browser = await chromium.connectOverCDP(target.replace(/^cdp:/,''));
const context=browser.contexts()[0], page=context.pages()[0];
const errors=[], external=[], results={};
try {
  page.setDefaultTimeout(12000);
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', msg=>{if(msg.type()==='error') errors.push(msg.text());});
  await context.route(/^https?:\/\/(?!(?:127\.0\.0\.1|localhost|(?:tauri|ipc)\.localhost)(?=[:/]|$))/, route=>{
    external.push(route.request().url()); return route.abort('internetdisconnected');
  });
  await page.reload();
  const button=name=>page.getByRole('button',{name,exact:true});
  const wait=(loc,text)=>(typeof loc==='string'?page.locator(loc):loc).filter({hasText:text}).waitFor();
  const status=page.getByTestId('bench-status'), count=page.getByTestId('history-count'), cycle=page.getByTestId('sync-cycle');
  const ax=page.locator('[data-register="ax"] b'), board=page.locator('.joint-board .bench-board');
  const canvas=board.locator('svg.eda-canvas'), editor=page.locator('.monaco-editor textarea');
  const wire=(from,to)=>board.locator('[data-flow-from="'+from+'"][data-flow-to="'+to+'"]').first();
  const attach=loc=>loc.waitFor({state:'attached'});
  const live=net=>board.locator('[data-net="'+net+'"].is-live');
  const mem=addr=>page.locator('[data-address="'+addr+'"]');
  const shot=name=>page.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});
  const step=()=>button('单步').click();
  const phase=async key=>{await button('电路单步').click(); await wait(cycle,key);};
  const t3=async()=>{await phase('T1');await phase('T2');await phase('T3');};
  const steps=async i=>await wait(count,new RegExp('^'+i+' 步$'));
  const marker=name=>page.getByRole('separator',{name,exact:true});
  await button('实验工作台').click();await button('联合调试').click();
  async function compile(source){
    await editor.focus();await page.keyboard.press('Control+A');await page.keyboard.insertText(source);
    await button('编译并装载').click();await wait(status,'已装载');await steps(0);
  }
  await compile('MOV AX,BX\nADD AX,BX\nHLT');
  await step();await wait(ax,/^0030$/);
  await page.getByRole('img',{name:'CPU 内部 · 寄存器数据通路'}).waitFor();
  assert.equal(await board.locator('[data-flow-from]').count(),0);
  await step();await wait(ax,/^0060$/);
  await page.getByRole('img',{name:'CPU 内部 · ALU'}).waitFor();
  assert.equal(await board.locator('[data-flow-from]').count(),0);
  results.internal='MOV and ADD internal only';
  await compile('MOV AL,[BX]\nHLT');
  await phase('T1');await attach(wire('U1','U3'));await shot('01-address');
  await phase('T2');await phase('T3');await attach(wire('U10','U6'));await attach(wire('U6','U1'));
  assert.equal(await board.locator('[data-chip="U11"].is-live-chip').count(),0);
  const path=wire('U10','U6').locator('animateMotion');
  const time=()=>canvas.evaluate(el=>el.getCurrentTime());
  await page.getByLabel('传播速度').selectOption('2');
  await button('暂停信号').click();
  const paused=await time();
  await new Promise(done=>setTimeout(done,250));assert.equal(await time(),paused);
  const particle=wire('U10','U6').locator('[data-signal-kind="read"]');
  const position=()=>particle.evaluate(el=>{const mat=el.getCTM();return [mat.e,mat.f];});
  const initialPosition=await position();
  await button('单帧').click();assert.ok(await time()>paused);
  assert.notDeepEqual(await position(),initialPosition);
  assert.equal(await ax.innerText(),'0000');
  const oldPath=await path.getAttribute('path');
  async function dragElement(loc,dx,dy){const rect=await loc.boundingBox();assert.ok(rect);
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:6});await page.mouse.up();}
  await dragElement(board.locator('[data-chip="U10"] .chip-body > rect'),18,16);
  assert.notEqual(await path.getAttribute('path'),oldPath);
  await page.getByLabel('动画效果').selectOption('off');
  assert.equal(await board.locator('[data-signal-kind]').count(),0);
  await page.getByLabel('动画效果').selectOption('full');
  await button('重播信号').click();await shot('02-read');
  await phase('T4');assert.equal(await board.locator('[data-signal-kind="read"]').count(),0);
  await step();await wait(ax,/^005A$/);
  results.read='10030h→AL 5Ah; stop, frame, rerouted SVG path';
  await compile('MOV AL,5BH\nMOV [BX],AL\nHLT');
  await step();await steps(1);await t3();
  await attach(wire('U1','U6'));await attach(wire('U6','U10'));await attach(live('WR'));
  assert.equal(await mem('10030').innerText(),'5A');await step();await wait(mem('10030'),'5B');await shot('03-write');
  results.write='WR#; 5Ah→5Bh';
  await compile('MOV BX,0031H\nMOV AX,[BX]\nHLT');
  await step();await steps(1);await t3();await attach(wire('U11','U7'));
  await button('周期单步').click();await wait(cycle,'T1');await phase('T2');await phase('T3');
  await attach(wire('U10','U6'));await wait('.joint-events','10032h');await step();await wait(ax,'00A5');
  results.odd='10031h U11→U7; 10032h U10→U6';
  await compile('MOV AL,[BX]\nMOV [BX],AL\nHLT');
  await button('硬件实验室').click();await page.getByLabel('实验板配置').selectOption('max');
  await button('应用并重新初始化').click();await wait(status,'已装载');await steps(0);
  assert.equal(await board.locator('[data-chip]').count(),13);
  await wait(board.getByTestId('erc'),'网表校验通过');
  await t3();await attach(live('MRDC'));await attach(wire('U20','U10'));
  assert.equal(await board.locator('[data-net="MIO"]').count(),0);await shot('04-maximum');
  await step();await wait(ax,'005A');await t3();
  if (!await live('MWTC').count()) {
    await button('周期单步').click();await wait(cycle,'T1');await phase('T2');await phase('T3');
  }
  await attach(live('MWTC'));await step();await steps(2);
  results.maximum='8086 flag strap and independent 8288 nets; MRDC# / MWTC#';
  await compile('MOV DX,0300H\nOUT DX,AL\nHLT');
  await button('硬件实验室').click();await button('选用推荐配置').click();
  assert.equal(await page.getByLabel('实验板配置').inputValue(),'ppi');
  await page.getByLabel('8255A 基址').fill('320');await page.getByLabel('PB 开关输入').fill('3C');
  await page.getByLabel('自定义板名称').fill('课堂 8255');await button('保存自定义板').click();
  await button('装载 8255A 实验').click();await wait(status,'已装载');
  assert.equal(await board.locator('[data-chip]').count(),14);
  await wait(board.getByTestId('erc'),'网表校验通过');
  for(let i=1;i<=5;i++){await step();await steps(i);}
  await t3();await attach(wire('U6','U12'));await attach(live('PPI_CS'));
  assert.equal(await board.locator('[data-chip="U10"].is-live-chip,[data-chip="U11"].is-live-chip').count(),0);
  await step();
  await wait('[aria-label="8255A 实时状态"]','5Ah');assert.equal(await page.locator('[data-led-on="true"]').count(),4);
  await step();await steps(7);await t3();await attach(wire('U12','U6'));await step();await wait(ax,/^003C$/);await shot('05-ppi');
  await compile('MOV DX,0321H\nOUT DX,AL\nHLT');await step();await steps(1);await step();
  await wait(status,'未接入的端口');assert.equal(await live('PPI_CS').count(),0);
  await button('硬件实验室').click();await wait('[data-host-port="801"]','未配置');await shot('06-hardware-lab');
  await button('关闭').click();
  results.ppi='0320h PA=5Ah; PB=3Ch in AL; unconfigured 0321h reported';
  await page.getByLabel('布局预设').selectOption('debug');
  async function drag(name,dx,dy){const loc=marker(name);const before=Number(await loc.getAttribute('aria-valuenow'));
    await dragElement(loc,dx,dy);const after=Number(await loc.getAttribute('aria-valuenow'));assert.notEqual(after,before,name);return after;}
  const handles = {width:'拖动调节电路宽度',editor:'调整编辑器与寄存器',bottom:'调整上方工作区和内存',log:'调整内存与执行日志宽度'};
  await drag(handles.width,62,0); await drag(handles.editor,0,34);
  await drag(handles.bottom,0,-24); await drag(handles.log,36,0);
  results.layout = Object.fromEntries(await Promise.all(Object.entries(handles).map(async ([id,name]) =>
    [id, Number(await marker(name).getAttribute('aria-valuenow'))])));
  await page.getByLabel('最大化面板').selectOption('log');await page.locator('.joint-editor').waitFor({state:'hidden'});
  await page.getByLabel('最大化面板').selectOption('');await page.locator('.joint-editor').waitFor();await shot('07-custom-layout');
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log(JSON.stringify({...results,errors,external},null,2));
} catch (error) {
  console.error(await page.locator('.bench-notice, .joint-events, .joint-board .bus-bar').allInnerTexts());
  await page.screenshot({path:join(evidence,'failure.png'),animations:'disabled'});
  throw error;
} finally {
  writeFileSync(join(evidence,'phase61.json'),JSON.stringify({...results,errors,external},null,2)+'\n');
  await browser.close();
}
