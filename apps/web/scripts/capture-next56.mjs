// Isolated local SIM visual regression; never contacts an external provider.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const web = path.join(root, "apps/web");
const out = process.env.ORBIT_VISUAL_OUT || path.join(root, "review_workspace/next56");
fs.mkdirSync(out,{recursive:true});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),"gt-c3-qa-"));
const api = spawn("python", ["-m","scripts.radar_qa",tmp],{cwd:root,stdio:["pipe","pipe","pipe"]});
const next = spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port","3475"],{
  cwd:web,env:{...process.env,NEXT_TELEMETRY_DISABLED:"1"},stdio:["ignore","pipe","pipe"]
});
for(const [proc,name] of [[api,"api"],[next,"next"]]){
  const stream=fs.createWriteStream(path.join(out,name+".log"));
  proc.stdout.pipe(stream,{end:false});proc.stderr.pipe(stream,{end:false});
}
const report={mode:"actual Next.js local fixture, isolated API",checks:[],screens:[],pageErrors:[],httpErrors:[]};
const write=()=>fs.writeFileSync(path.join(out,"summary.json"),JSON.stringify(report,null,2));
let browser;
async function check(name,fn){try{await fn();report.checks.push({name,pass:true});}catch(e){report.checks.push({name,pass:false,error:String(e)});console.error(name,String(e));}write();}
const pause=(ms)=>new Promise(r=>setTimeout(r,ms));
const base="http://127.0.0.1:3475/orbit?mode=fixture";
try{
  for(let i=0;i<180;i++){
    if(await fetch("http://127.0.0.1:8000/api/account/radar").catch(()=>null) && await fetch(base).catch(()=>null))break;
    if(i===179)throw Error("Local API/web startup failed");
    await pause(500);
  }
  browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE || undefined,
    channel:process.env.CHROME_EXECUTABLE ? undefined : "chrome",args:["--enable-unsafe-swiftshader","--no-sandbox"]});
  report.browser=browser.version();
  const p=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:"reduce"});
  p.setDefaultTimeout(20000);
  p.on("pageerror",e=>{report.pageErrors.push(String(e));write();});
  p.on("response",r=>{if(r.status()>=400&&!r.url().includes("favicon"))report.httpErrors.push([r.status(),r.url()]);});
  let writes=0;p.on("request",r=>{if(r.method()==="POST")writes++});
  const go=async(params="",ready=".home56-launches")=>{await p.goto(base+params);await p.locator(ready).first().waitFor();};
  const snap=async(name,full=false)=>{
    await p.waitForTimeout(120);
    await p.screenshot({path:path.join(out,name+".png"),fullPage:full,animations:"disabled",style:"nextjs-portal { display: none !important; }"});
    report.screens.push({name,width:await p.evaluate(()=>innerWidth),scrollWidth:await p.evaluate(()=>document.documentElement.scrollWidth)});
  };
  const dimensions=async()=>{
    const boxes=await p.locator(".home56-launch").evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}}));
    assert.equal(boxes.length,2);
    assert(Math.abs(boxes[0].w-boxes[1].w)<1 && Math.abs(boxes[0].h-boxes[1].h)<1,JSON.stringify(boxes));
    assert(boxes[0].right<=boxes[1].x||boxes[0].bottom<=boxes[1].y, "launch overlap");
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"page overflow");
    report.boxes??=[];report.boxes.push({width:await p.evaluate(()=>innerWidth),boxes});
    report.tokens??=[];report.tokens.push(await p.locator(".home56-launch").first().evaluate(e=>{
      const c=getComputedStyle(e);return {width:innerWidth,padding:c.padding,borderRadius:c.borderRadius,background:c.backgroundColor,font:c.font,fontSize:c.fontSize,gap:c.gap,color:c.color};
    }));
  };
  await go();
  for(const w of [360,390,768,1024,1440,1920])await check("Home equal cards "+w,async()=>{await p.setViewportSize({width:w,height:900});await dimensions();await snap("Home"+w,true);});
  await check("Home Korean light",async()=>{await p.setViewportSize({width:1024,height:900});await p.getByLabel("Theme",{exact:true}).click();await p.getByLabel("Language",{exact:true}).click();await dimensions();await snap("Home1024-KO-light",true);});
  await check("Home links",async()=>{await p.setViewportSize({width:1440,height:960});await go();assert.equal(await p.locator(".home56 .fi-brief a").count(),3);await p.locator(".home56 .fi-brief a").first().click();await p.locator(".fi-pane.main").waitFor();await snap("Lens-company");});
  const lens="&desk=Markets&lens=aur-us&layout=Company";
  const cursor=()=>p.locator(".fi-pane").evaluateAll(es=>es.map(e=>Number(e.dataset.cursor)));
  const range=()=>p.locator(".fi-pane").evaluateAll(es=>es.map(e=>e.dataset.range));
  await check("Crosshair and tooltip / no hover writes",async()=>{await go(lens,".fi-pane.main");const u=p.url(),n=writes;await p.getByLabel("Price chart",{exact:true}).hover({position:{x:120,y:50}});await p.waitForTimeout(160);const c=await cursor();assert.equal(c[0],c[1]);assert.equal(writes,n);assert.equal(p.url(),u);assert.match(await p.locator(".fi-tooltip").innerText(),/UTC.*|SIM close/s);await snap("Lens-crosshair");});
  await check("Legend toggle/solo/reset and brush zoom",async()=>{await go(lens,".fi-pane.main");await p.getByRole("button",{name:"3D",exact:true}).click();const r=await range();await p.getByRole("button",{name:"Use viewport",exact:true}).click();await p.getByLabel("Brush start").press("ArrowRight");await p.getByRole("button",{name:"Zoom to brush",exact:true}).click();const after=await range();assert.notDeepEqual(after,r);await p.getByRole("button",{name:"Solo SMA 20",exact:true}).click();await p.getByRole("button",{name:"Reset legend",exact:true}).click();assert.deepEqual(await range(),after);await snap("Lens-brush");});
  await check("Drill down/filing/source and navigation",async()=>{await go(lens,".fi-pane.main");await p.locator(".fi-kpi").click();await p.locator(".fi-source").waitFor();const u=p.url();await p.getByRole("button",{name:"Related exposures →",exact:true}).click();await p.locator(".fi-edge").first().waitFor();await p.goBack();await p.locator(".fi-source").waitFor();assert.equal(p.url(),u);await snap("Lens-source");});
  await check("Sparkline provenance and delta",async()=>{await go(lens,".fi-pane.main");const titles=await p.locator(".fi-symbol svg.fi-spark title").allTextContents();assert(titles.length>=2&&titles.every(t=>t.includes("UTC")&&t.includes("independent scale")&&t.includes("SIM")));assert.match(await p.locator(".fi-tooltip").innerText(),/Δ/);await snap("Lens-sparkline");});
  await check("Local research time changes cite availability",async()=>{await go(lens,".fi-pane.main");const u=p.url(),before=await p.locator(".fi-asof").innerText();await p.getByLabel("Previous research hour").click();assert.notEqual(await p.locator(".fi-asof").innerText(),before);assert.notEqual(p.url(),u);await p.getByLabel("Next research hour").click();assert.equal(await p.locator(".fi-asof").innerText(),before);});
  await check("Mobile Lens layout",async()=>{await p.setViewportSize({width:390,height:900});await go(lens,".fi-pane.main");await snap("Lens390",true);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.getByRole("button",{name:"List",exact:true}).click();await snap("Lens-list390",true);await p.getByRole("button",{name:"Info",exact:true}).click();await snap("Lens-info390",true);});
  await check("Invalid link recovery",async()=>{await go("&desk=Markets&lens=nonexistent",".fi-empty");await snap("Lens-invalid");assert.equal(await p.locator(".fi-empty a").count(),2);});
  for(const desk of ["Markets","Radar","Studio","Lab","World","Portfolio","Memory","Copilot","Profile"]){
    await check("screen "+desk,async()=>{await p.setViewportSize({width:1440,height:960});await go("&desk="+desk,".nx main, .nx section.box");await p.waitForTimeout(500);await snap(desk+"1440");});
  }
}finally{
  write();
  await browser?.close();api.stdin.end("stop\n");next.kill("SIGTERM");
  await Promise.race([once(api,"exit"),pause(2500)]);api.kill();
}
if(report.checks.some(c=>!c.pass)||report.pageErrors.length)process.exitCode=1;
