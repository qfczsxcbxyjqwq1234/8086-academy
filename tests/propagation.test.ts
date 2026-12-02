import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryBoard } from '../src/circuit/board.ts';
import { indexCircuit, validateCircuit } from '../src/circuit/model.ts';
import { hardwareProfiles, makePpi, maximumBoard, ppiPorts, validPpiBase } from '../src/circuit/profiles.ts';
import { flowPlan, propagationPath } from '../src/circuit/propagation.ts';
import { routeSpine } from '../src/circuit/layout.ts';
import { teachingFrame } from '../src/workbench/bus.ts';
import type { Access } from '../src/workbench/types.ts';

const access = (kind: Access['kind'], address=0x10030, bhe: 0|1=1, device: string|null=null): Access =>
  ({kind,address,bhe,device,width:1,value:0x5a,segment:'Data',memory:[],recorded:[]});

test('read and write use opposite directions on the exact same SRAMS and 8286 nets',()=>{
  const read=access('read'), write=access('write');
  const a=flowPlan(memoryBoard,teachingFrame(read,'T1').active,read,'T1');
  assert.deepEqual(a.get('AD0')?.map(({from,to})=>[from,to]),[['U1','U3']]);
  for(const [event,from,to] of [[read,'U10','U6'],[write,'U6','U10']] as const){
    const d=flowPlan(memoryBoard,teachingFrame(event,'T3').active,event,'T3').get('D0')?.[0];
    assert.deepEqual([d?.from,d?.to],[from,to]);
  }
  assert.equal(flowPlan(memoryBoard,teachingFrame(read,'T4').active,read,'T4').get('D0'),undefined);
  const odd=access('read',0x10031,0);
  assert.equal(flowPlan(memoryBoard,teachingFrame(odd,'T3').active,odd,'T3').get('D8')?.[0].from,'U11');
});

test('both branches share the same routed spine and moving an endpoint updates the pulse path',()=>{
  const a={x:12,y:50}, b={x:90,y:70};
  const path=(end: typeof b) => {
    const route=routeSpine([a,end],40,[]);
    return propagationPath(route.legs[0],route.legs[1]);
  };
  assert.equal(path(b),'M12 50L40 50L40 70L90 70');
  assert.equal(path({x:100,y:60}),'M12 50L40 50L40 60L100 60');
});

test('8288 supplies memory commands and 8255A low-byte decode uses configured jumpers',()=>{
  assert.equal(hardwareProfiles.length,5);
  assert.deepEqual(validateCircuit(maximumBoard),[]);
  const {nets,byPin}=indexCircuit(maximumBoard);
  assert.equal(byPin.get('U1:33')?.id,'GND');
  assert.equal(nets.get('RD'),undefined);
  assert.equal(nets.get('MRDC')?.terminals[0].ref,'U20');
  assert.equal(nets.get('DEN_HIGH')?.terminals[0].pin,16);
  assert.ok(teachingFrame(access('read'),'T3',maximumBoard).active.has('MRDC'));
  for(const base of [0x300,0x320]){
    const board=makePpi(base);
    assert.deepEqual(validateCircuit(board),[]);
    assert.deepEqual(ppiPorts(base),[base,base+2,base+4,base+6]);
    const ports=indexCircuit(board).byPin;
    assert.equal(ports.get('U12:34')?.id,'D0');
    for(const [ref,bits] of [['U13',[0,3,4,5,6,7,8,9]],['U14',[10,11,12,13,14,15,-1,-1]]] as const){
      bits.forEach((bit,i)=>assert.equal(ports.get(ref+':'+[3,5,7,9,12,14,16,18][i])?.id,bit>=0&&(base>>bit)&1?'VCC':'GND'));
    }
    const attached=access('io-read',base,1,'8255A Mode 0');
    assert.ok(teachingFrame(attached,'T3',board).active.has('PPI_CS'));
    assert.equal(flowPlan(board,teachingFrame(attached,'T3',board).active,attached,'T3').get('D0')?.[0].from,'U12');
    const opened=access('io-read',base+1,0);
    assert.equal(teachingFrame(opened,'T3',board).active.has('PPI_CS'),false);
  }
  assert.equal(validPpiBase(0x301),false);
});
