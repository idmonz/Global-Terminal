import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root=fileURLToPath(new URL("../../../",import.meta.url));
const out=process.env.ORBIT_VISUAL_OUT || path.join(root,"review_workspace/phase57_visual");
fs.mkdirSync(out,{recursive:true});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gt-c3-qa-"));
const api=spawn("python",["-m","scripts.radar_qa",tmp],{cwd:root,stdio:["pipe","pipe","pipe"]});
const next=spawn(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port","3475"],{cwd:path.join(root,"apps/web"),env:{...process.env,NEXT_TELEMETRY_DISABLED:"1"},stdio:["ignore","pipe","pipe"]});
for(const [proc,name] of [[api,"api"],[next,"next"]]){
  const stream=fs.createWriteStream(path.join(out,name+".log"));proc.stdout.pipe(stream);proc.stderr.pipe(stream);
}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let browser;
const report={mode:"local production build; SIM fixture, isolated temporary API",viewports:[],checks:[],errors:[],httpErrors:[]};
const write=()=>fs.writeFileSync(path.join(out,"summary.json"),JSON.stringify(report,null,2));
try {
  const base="http://127.0.0.1:3475/orbit?mode=fixture";
  for(let i=0;i<100;i++){
    const a=await fetch("http://127.0.0.1:8000/api/account/radar").catch(()=>null),b=await fetch(base).catch(()=>null);
    if(a&&b?.ok)break;
    if(api.exitCode!==null || next.exitCode!==null || i===99)throw Error("startup failed: "+api.exitCode+" "+next.exitCode);
    await pause(500);
  }
  browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||undefined,channel:process.env.CHROME_EXECUTABLE?undefined:"chrome",args:["--no-sandbox","--enable-unsafe-swiftshader"]});
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:"reduce"});
  page.on("pageerror",e=>report.errors.push(String(e)));
  page.on("response",r=>{if(r.status()>=400&&!r.url().includes("favicon"))report.httpErrors.push([r.status(),r.url()])});
  await page.goto(base);await page.locator(".home56-launches").waitFor();await page.waitForTimeout(350);
  const measure=async()=>page.locator(".home56").evaluate(e=>{
    const rect=x=>{const r=x.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,w:r.width,h:r.height}};
    const nodes=[...e.querySelectorAll(".home56-primary,.home56-market,.home56-related,.home56-log,.home56-cop")];
    const cards=nodes.map(x=>({name:x.className.match(/home56-\w+/)[0],...rect(x),scrollWidth:x.scrollWidth,clientWidth:x.clientWidth,scrollHeight:x.scrollHeight,clientHeight:x.clientHeight,
      contentBottom:Math.max(...[...x.children].map(c=>c.getBoundingClientRect().bottom))}));
    const left=Math.min(...cards.map(r=>r.left)),right=Math.max(...cards.map(r=>r.right)),top=Math.min(...cards.map(r=>r.top)),bottom=Math.max(...cards.map(r=>r.bottom));
    const area=(right-left)*(bottom-top),sum=cards.reduce((s,r)=>s+r.w*r.h,0);
    const vis=cards.reduce((s,r)=>s+Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0))*r.w,0);
    const overlap=cards.some((a,i)=>cards.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1));
    const launch=[...e.querySelectorAll(".home56-launch")].map(rect),quote=e.querySelector(".home56-market .quote"),row=quote?.getBoundingClientRect();
    return {width:innerWidth,height:innerHeight,pageHeight:document.documentElement.scrollHeight,scrollWidth:document.documentElement.scrollWidth,bottom,canvasGapPct:100*(1-sum/area),firstViewportCoveragePct:100*vis/(Math.max(1,innerHeight-top)*(right-left)),overlap,cards,launch,rowHeight:row?.height,worldRows:[...e.querySelectorAll(".home57-world-group .line")].filter(x=>x.getClientRects().length>0).length,density:e.dataset.density||"legacy"};
  });
  const snap=async(name,fullPage=true)=>{await page.screenshot({path:path.join(out,name+".png"),fullPage,animations:"disabled"});};
  for(const [w,h] of [[360,800],[390,844],[768,1024],[1024,768],[1280,720],[1440,900],[1920,1080],[2560,1440]]){
    await page.setViewportSize({width:w,height:h});await page.waitForTimeout(100);
    const m=await measure();report.viewports.push(m);await snap("Home-"+w+"x"+h);write();
  }
  if(!process.env.ORBIT_BASELINE){
    const test=async(name,fn)=>{try{await fn();report.checks.push({name,pass:true});}catch(e){report.checks.push({name,pass:false,error:String(e)});}write();};
    for(const m of report.viewports)await test("Geometry "+m.width+"x"+m.height,async()=>{
      assert.equal(m.cards.length,5);
      assert(m.scrollWidth<=m.width+1,"document horizontal overflow");
      assert(!m.overlap,"panel overlap");
      assert(m.cards.every(x=>x.scrollWidth<=x.clientWidth+1),"panel horizontal overflow");
      assert(m.canvasGapPct<=12,"internal grid gaps: "+m.canvasGapPct);
      assert(m.launch.length===2&&Math.abs(m.launch[0].w-m.launch[1].w)<1&&Math.abs(m.launch[0].h-m.launch[1].h)<1,"launch geometry");
      assert(m.launch[0].right<=m.launch[1].left||m.launch[0].bottom<=m.launch[1].top,"launcher overlap");
      if(m.width>=1440)assert(m.bottom<=m.height,"desktop guest first screen exceeds viewport: "+m.bottom);
    });
    await page.setViewportSize({width:1440,height:900});
    const select=page.getByLabel("Content density",{exact:true});
    await test("Density preference: auto / comfortable / compact",async()=>{
      await select.selectOption("comfortable");await page.waitForTimeout(100);const comfortable=await measure();await snap("Comfortable-1440x900");
      await select.selectOption("compact");await page.waitForTimeout(100);const compact=await measure();await snap("Compact-1440x900");
      report.density={comfortable,compact};
      assert(compact.rowHeight<comfortable.rowHeight,"row height didn't adapt");
      assert(compact.bottom<comfortable.bottom,"content height didn't adapt");
      assert.equal(await page.locator(".home56-market .quote").count(),6);
      await page.reload();await select.waitFor();assert.equal(await select.inputValue(),"compact");
      await select.selectOption("auto");
    });
    await test("Auto reacts to height at equal width",async()=>{
      await page.setViewportSize({width:1440,height:1100}); const tall=await measure();
      await page.setViewportSize({width:1440,height:720}); const short=await measure();
      assert(short.rowHeight<tall.rowHeight,"height breakpoint did not alter rows");
      report.autoHeight={tall,short};await snap("Auto-short-1440x720");
    });
    await test("Read order and market chart nonblank",async()=>{
      await page.setViewportSize({width:1440,height:900});const m=await measure();
      assert.deepEqual(m.cards.map(r=>r.name),["home56-primary","home56-market","home56-cop","home56-related","home56-log"]);
      assert((await page.locator(".home57-preview .trend path").getAttribute("d")).includes("L"));
      assert.equal(await page.locator(".home56 .fi-brief a").count(),3);
      assert.equal(await page.locator(".home57-preview-asof").count(),1);
      await page.locator(".home56-launch").first().focus(); assert(await page.locator(".home56-launch").first().evaluate(e=>getComputedStyle(e).outlineStyle!=="none"));await page.keyboard.press("Tab");assert(await page.locator(".home56-launch").last().evaluate(e=>document.activeElement===e));
    });
    await test("Korean light compact tablet",async()=>{
      await page.setViewportSize({width:1024,height:768});await page.getByLabel("Theme",{exact:true}).click();await page.getByLabel("Language",{exact:true}).click();
      await page.getByLabel("정보 밀도",{exact:true}).selectOption("compact");
      const m=await measure();assert(m.scrollWidth<=m.width+1&&m.cards.every(c=>c.scrollWidth<=c.clientWidth+1));
      await snap("Home-KO-light-1024x768");
      await page.getByLabel("정보 밀도",{exact:true}).selectOption("auto");await page.getByLabel("Language",{exact:true}).click();await page.getByLabel("Theme",{exact:true}).click();
    });
    await test("Connected data link and return",async()=>{
      await page.setViewportSize({width:1440,height:900});await page.locator(".home56 .fi-brief a").first().click();
      await page.locator(".fi-pane.main").waitFor(); await page.goBack();await page.locator(".home56-launches").waitFor();
    });
    await test("Adaptive visible world scenarios and market grid",async()=>{
      await page.setViewportSize({width:1440,height:900});const compact=await measure();
      await page.setViewportSize({width:2560,height:1440});const large=await measure();
      assert(large.worldRows>compact.worldRows,"large workspace did not reveal more available scenarios");
      assert.equal(await page.locator(".universe-quotes").evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(" ").length),2);
      report.adaptiveContent={compactRows:compact.worldRows,largeRows:large.worldRows};
    });
    await test("Mobile touch target constraints",async()=>{
      await page.setViewportSize({width:390,height:844});const m=await measure();
      assert(m.rowHeight>=44);assert(m.launch.every(x=>x.h>=44));
    });
  }
} finally {write();await browser?.close();if(!api.stdin.destroyed)api.stdin.end("stop\n");next.kill("SIGTERM");await pause(700);api.kill();}
if(report.checks.some(x=>!x.pass)||report.errors.length||report.httpErrors.length)process.exitCode=1;
