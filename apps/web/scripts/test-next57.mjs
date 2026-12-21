import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const home=readFileSync(new URL("../src/components/next/Home.tsx",import.meta.url),"utf8");
const css=readFileSync(new URL("../src/components/next/home-tokens.css",import.meta.url),"utf8");
test("density adapts to viewport height and actual component width",()=>{
  assert.match(css,/max-height: 980px/);assert.match(css,/@container \(min-width: 685px\)/);
  assert.match(css,/@container \(max-width: 345px\)/);assert.match(css,/grid-auto-rows: 1fr/);
  assert.match(home,/aria-label=\{l\("Content density", "정보 밀도"\)\}/);assert.match(home,/sessionStorage.setItem\("orbit.home.density"/);
});
test("mobile and desktop layouts use complete purposeful tracks",()=>{
  assert.match(css,/"primary primary primary primary primary market market market market cop cop cop"/);
  assert.match(css,/"related related related related related log log log log log log log"/);
  assert.match(css,/"primary" "market" "cop" "related" "log"/);
  assert.match(css,/min-height: 44px/);
});
test("preview is from completed available bars; revision cannot pretend to be applied",()=>{
  assert.match(home,/pricePreview = p.revision \? \[\] : bars\(d.asset, p.t, previewFrame\).slice\(-90\)/);
  assert.match(home,/Original snapshot preview hidden/);assert.match(home,/pricePreview.at\(-1\)!\[0\]/);
  assert.match(home,/Independent scale/);
});
