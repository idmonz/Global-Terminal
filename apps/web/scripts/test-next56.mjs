import test from "node:test";
import assert from "node:assert/strict";
import { sparkWindow } from "../src/components/next/visual-series.ts";
import { readFileSync } from "node:fs";
test("missing slots break the sparkline, never interpolate", () => {
  const v = sparkWindow([{t:0,c:100},{t:3600,c:102},{t:7200,c:null},{t:10800,c:104},{t:18000,c:99}],3600,104,32);
  assert.equal(v.count,4);
  assert.equal(v.missing,2);
  assert.equal((v.path.match(/M/g)||[]).length,3);
  assert.equal((v.path.match(/L/g)||[]).length,1);
  assert.equal(v.min,99);
  assert.equal(v.max,104);
});
test("empty, all missing and nonfinite produce no geometry", () => {
  for (const rows of [[],[{t:0,c:null}],[{t:0,c:Infinity}]]) {
    assert.equal(sparkWindow(rows,1,104,32).path,"");
    assert.equal(sparkWindow(rows,1,104,32).count,0);
  }
});
test("flat line plotted at center and singleton does not create fake gap", () => {
  assert.equal(sparkWindow([{t:0,c:5}],1,104,32).missing,0);
  assert.equal(sparkWindow([{t:0,c:5},{t:1,c:5}],1,104,32).path,"M2.00 16.00L102.00 16.00");
});
test("time spacing reflects missing slots rather than collapsing",()=>{
  const w=sparkWindow([{t:0,c:0},{t:2,c:10}],1,104,32);
  assert.equal(w.path,"M2.00 30.00M102.00 2.00");
});
test("Home launch controls share layout and semantic original actions",()=>{
  const source=readFileSync(new URL("../src/components/next/Home.tsx",import.meta.url),"utf8");
  const css=readFileSync(new URL("../src/components/next/home-tokens.css",import.meta.url),"utf8");
  assert.match(source,/className="home56-launches"/);
  assert.match(source,/className="launch54 home56-launch"/);
  assert.match(source,/className="long53 home56-launch"/);
  assert.match(source,/new CustomEvent\("orbit-long"\)/);
  assert.match(css,/grid-auto-rows: 1fr/);
  assert.match(css,/container-type: inline-size/);
});

test("invalid time ordering or scale fails closed",()=>{
  assert.equal(sparkWindow([{t:NaN,c:1},{t:1,c:2}],1,104,32).path,"");
  assert.equal(sparkWindow([{t:1,c:1},{t:1,c:2}],1,104,32).path,"");
  assert.equal(sparkWindow([{t:0,c:1}],0,104,32).path,"");
});
