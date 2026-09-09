import assert from 'node:assert/strict';
import { cardRect, sourceCardRect, TITLE } from '../app/src/camera-geometry.ts';
for (const [vw,vh,w,h] of [[1920,1080,375,500],[1080,1920,375,500],[1280,720,812,375],[640,480,320,426]]) {
  const guide=cardRect(w,h), source=sourceCardRect(vw,vh,w,h);
  const scale=Math.max(w/vw,h/vh);
  for(const [a,b] of [
    [source.x*scale-(vw*scale-w)/2,guide.x],
    [source.y*scale-(vh*scale-h)/2,guide.y],
    [source.w*scale,guide.w],[source.h*scale,guide.h],
    [(source.x+source.w*TITLE.x)*scale-(vw*scale-w)/2,guide.x+guide.w*TITLE.x],
    [(source.y+source.h*TITLE.y)*scale-(vh*scale-h)/2,guide.y+guide.h*TITLE.y],
  ]) assert.ok(Math.abs(a-b)<1e-8);
  assert.ok(source.x>=0 && source.y>=0 && source.x+source.w<=vw && source.y+source.h<=vh);
}
assert.throws(()=>sourceCardRect(0,1080,375,500));
assert.throws(()=>sourceCardRect(1080,1920,0,500));
console.log('PASS: guide/title projection for 4 camera aspect ratios; rejects unready video.');
