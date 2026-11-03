import test from 'node:test';
import assert from 'node:assert/strict';
import {didComplete,makeConfettiFlight} from '../celebration.js';
test('celebrate only an incomplete-to-all-completed transition',()=>{assert.equal(didComplete({done:2,total:3},{done:3,total:3}),true);assert.equal(didComplete({done:0,total:1},{done:1,total:1}),true);assert.equal(didComplete({done:3,total:3},{done:3,total:3}),false);assert.equal(didComplete({done:3,total:3},{done:2,total:3}),false);});
test('zero tasks and rounded 100% do not trigger celebration',()=>{assert.equal(didComplete({done:0,total:0},{done:0,total:0}),false);assert.equal(didComplete({done:198,total:200},{done:199,total:200}),false);assert.equal(didComplete({done:199,total:200},{done:200,total:200}),true);});
test('paper keeps falling until beyond the bottom on phone, tablet and desktop',()=>{
  for(const [width,height] of [[390,844],[1024,1366],[1363,936],[320,480]])for(const value of [0,.2,.5,.999]){
    const x=width/2,y=16,f=makeConfettiFlight({x,y,width,height,random:()=>value});
    assert.equal(f.points[0].x,0);assert.equal(f.points[0].y,0);
    assert.ok(f.points.at(-1).y+y>height+40);
    for(let i=1;i<f.points.length;i++)assert.ok(f.points[i].y>f.points[i-1].y,'no pause or reversal while falling');
    assert.ok(f.duration>=3200&&f.duration<=4900);
  }
});
