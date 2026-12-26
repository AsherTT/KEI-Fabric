// Run from the repo root. Only demo text and screenshots are recorded. See docs/design/README.md.
const fs = require('node:fs'), path = require('node:path')
const {pathToFileURL} = require('node:url')
const {chromium} = require(process.env.KEI_PLAYWRIGHT || '@playwright/test')
if (!process.argv[2]) throw Error('Specify an evidence directory')
const out = path.resolve(process.argv[2])
const base = path.resolve('frontend/prototypes')
fs.mkdirSync(out,{recursive:true})
process.env.TMP = process.env.TEMP = out
const results = {}
const errors=[]
async function checkSidebar(browser){
 const p=await browser.newPage({viewport:{width:2048,height:1012},deviceScaleFactor:1.25,reducedMotion:'reduce'})
 try{
  await p.goto(pathToFileURL(path.join(base,'workspace','index.html')).href+'#assistants')
  const side=p.locator('.sidebar')
  await side.waitFor()
  await p.evaluate(()=>document.fonts.ready)
  for(const height of [1152,1080,1073,1072,1050,1012,1001,1000,977,976,901,900,825,824,810,801,800,781,780,768]){
   await p.setViewportSize({width:2048,height})
   const excess=await side.evaluate(el=>el.scrollHeight-el.clientHeight)
   if(excess>0)errors.push(['sidebar',height,excess])
  }
 }finally{await p.close()}
}
async function check(browser,width,height,lang){
 const key=width+'-'+lang
 const pages=results[key]={}
 const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce'})
 const c=await p.context().newCDPSession(p)
 const cmd=(method,params)=>c.send(method,params)
 await cmd('DOM.enable');await cmd('CSS.enable')
 p.setDefaultTimeout(4500)
 p.on('pageerror',e=>errors.push([key,e.message]))
 const loc=s=>p.locator(s)
 const click=async s=>loc(s).first().click()
 const open=async (dir,params,selector)=>{
   await p.goto(pathToFileURL(path.join(base,dir,'index.html')).href+'?lang='+lang+params,{waitUntil:'domcontentloaded'})
   await loc(selector).first().waitFor()
 }
 async function record(name){
   await p.evaluate(async()=>{document.body.offsetWidth;await document.fonts.ready})
   const data=await p.evaluate(()=>{
     const sizes={},nodes=[],overflow=[],side=document.querySelector('.sidebar')
     for(const el of document.querySelectorAll('body *:not(svg *)')){
       if(!el.getClientRects().length)continue
       const txt=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim()||el.placeholder||el.value&&el.tagName==='INPUT'&&el.value
       if(!txt)continue
       const style=getComputedStyle(el)
       if(!parseFloat(style.fontSize)||style.visibility==='hidden')continue
       const size=parseFloat(style.fontSize)
       const label=el.tagName+'.'+el.className+' '+String(txt).slice(0,28)
       ;(sizes[size]??=[]).push(label)
       if(el.clientWidth>1&&el.scrollWidth>el.clientWidth+3&&!['visible'].includes(style.overflowX)) overflow.push(label)
       if(!el.placeholder){el.setAttribute('data-font-audit','');nodes.push(label)}
     }
     return {sizes,nodes,overflow,excess:Math.max(document.documentElement.scrollWidth-innerWidth,side?side.scrollWidth-side.clientWidth:0)}
   })
   const fallback=[]
   {
     const doc=await cmd('DOM.getDocument')
     const {nodeIds}=await cmd('DOM.querySelectorAll',{nodeId:doc.root.nodeId,selector:'[data-font-audit]'})
     await Promise.all(nodeIds.map(async(nodeId,j)=>{
       const {fonts}=await cmd('CSS.getPlatformFontsForNode',{nodeId})
       for(const f of fonts)if(!f.isCustomFont)fallback.push([data.nodes[j],f.familyName,f.glyphCount])
     }))
   }
   await p.evaluate(()=>document.querySelectorAll('[data-font-audit]').forEach(el=>el.removeAttribute('data-font-audit')))
   delete data.nodes
   pages[name]={...data,fallback,height:await p.evaluate(()=>document.documentElement.scrollHeight)}
   if(data.excess>1||fallback.length||data.overflow.length)errors.push([key,name,data.excess,fallback,data.overflow])
   if(['home','login','register','P01','P02','P03','P04','P05','P06','P07','P08','P09','P10','detail','editor'].includes(name)){
     await p.screenshot({path:path.join(out,key+'-'+name+'.png')})
   }
 }
 try{
   await open('homepage','','#hero-title')
   await p.waitForTimeout(300)
   await record('home')
   await click('[data-open-demo]');await record('home-demo')
   await p.keyboard.press('Escape')
   await loc('#studio').scrollIntoViewIfNeeded();await record('studio')
   await open('login','','#submit');await record('login')
   await open('login','&mode=register','#name');await record('register')
   await click('#submit');await record('invalid')
   await open('workspace','#overview','.dashboard');await record('P01')
   await open('workspace','#runs/new','.method');await record('P02')
   await click('.createFields .pick');await record('questions');await p.keyboard.press('Escape')
   await loc('.method button').nth(1).click();await record('import')
   await loc('.method button').nth(2).click();await record('trial')
   await loc('.method button').first().click();await click('.previewSubmit button');await loc('.checkHeading').waitFor();await record('result')
   await open('workspace','#sets','.setCard');await record('P03')
   await loc('.setFooter button').last().click();await record('page2')
   await loc('.setSearch input').fill('zzzzzzz');await record('empty')
   await open('workspace','#sets/annual','.detail4');await record('P04')
   await loc('.switch4 button').last().click();await record('table')
   await open('workspace','#criteria','.card5');await record('P05')
   await click('.card5 .tiny');await loc('.standard').waitFor();await record('detail')
   await click('.head4 .ghost');await loc('.popup').waitFor();await record('history')
   await p.keyboard.press('Escape')
   await click('.head4 .action');await loc('.form5').waitFor();await record('editor')
   await open('workspace','#assistants','.version');await record('P06')
   await click('.trial');await loc('.reviewHub .well').first().waitFor();await record('trial-result')
   await click('.reviewHub .area .foot .link');await loc('.water').waitFor();await record('trace')
   await open('workspace','#runs','.tile7');await record('P07')
   await loc('.tools7 .seg7 button').nth(2).click();await record('attention')
   await loc('.filter7 input').fill('zzzzzzz');await record('no-runs')
   await open('workspace','#runs/trial','.p8map');await record('P08')
   await click('.reviewBtn');await loc('.p8sheet').waitFor();await record('trial-source')
   await p.keyboard.press('Escape')
   await loc('.comboBar button').last().click();await loc('.p8chart').waitFor();await record('trial-time')
   await open('workspace','#analysis/report','.bars9');await record('P09')
   await click('.visual9 .nSeg button');await loc('.solid9').waitFor();await record('report-pie')
   await loc('.nav9 button').last().click();await loc('.nGrid').waitFor();await record('report-map')
   await loc('.mode9 button').last().click();await loc('.nTable').waitFor();await record('report-list')
   await open('workspace','#analysis/diagnosis/FIN-08','.dxNetwork');await record('P10')
   await click('.mixUnder .mixDetails .dxSeg button:last-child');await record('diagnosis-answer')
   await loc('.mixHead .dxSeg button').nth(1).click();await record('diagnosis-time')
   await loc('.mixHead .dxSeg button').nth(2).click();await record('diagnosis-cost')
   await open('workspace','#analysis/diagnosis/FIN-32','.dxNetwork');await record('diagnosis-missing')
   await open('workspace','&state=error#criteria','.blank');await record('error')
   if(width===1440&&lang==='zh'){
     const files=[]
     for(const dir of ['homepage','login','workspace','workspace/src']){
       for(const file of fs.readdirSync(path.join(base,dir))){
         if(/\.(html|jsx?|tsx|css)$/.test(file)&&file!=='workspace.js')files.push(path.join(base,dir,file))
       }
     }
     const chars=[...new Set(files.flatMap(file=>fs.readFileSync(file,'utf8').match(/[^\x00-\x7f]/gu)||[]))]
     await p.evaluate(async chars=>{
       const probe=document.createElement('div')
       probe.id='type-coverage'
       for(const ch of chars){const el=document.createElement('span');el.textContent=ch;probe.append(el)}
       document.body.append(probe)
       await document.fonts.ready
     },chars)
     const doc=await cmd('DOM.getDocument')
     const {nodeIds}=await cmd('DOM.querySelectorAll',{nodeId:doc.root.nodeId,selector:'#type-coverage span'})
     const misses=[]
     await Promise.all(nodeIds.map(async(nodeId,n)=>{
       const {fonts}=await cmd('CSS.getPlatformFontsForNode',{nodeId})
       if(!fonts.length||fonts.some(f=>!f.isCustomFont))misses.push(chars[n])
     }))
     console.log('source characters',chars.length,'missing',misses.join(''))
     if(misses.length)errors.push(['missing characters',misses])
   }
   const sizes=[...new Set(Object.values(pages).flatMap(r=>Object.keys(r.sizes)))]
   if(sizes.length>8)errors.push([key,'type scale',sizes])
   const fb=Object.values(pages).flatMap(r=>r.fallback)
   console.log(key,'sizes',sizes.sort((a,b)=>a-b).join(' '),'fallback',fb.length,'page overflow',Object.keys(pages).filter(k=>pages[k].excess>1))
 }finally{await p.close()}
}
;(async()=>{
 const browser=await chromium.launch({channel:'msedge',ignoreDefaultArgs:['--hide-scrollbars'],args:['--disable-background-networking']})
 try{
  const views=process.argv.includes('--quick')?[[1440,900,'zh'],[360,780,'en']]:[[1920,1080,'zh'],[1440,900,'zh'],[1366,768,'zh'],[360,780,'zh'],[1920,1080,'en'],[1440,900,'en'],[1366,768,'en'],[360,780,'en']]
  await checkSidebar(browser)
  for(let j=0;j<views.length;j+=2)await Promise.all(views.slice(j,j+2).map(v=>check(browser,...v)))
   if(errors.length){console.error(errors.slice(0,4));process.exitCode=1}
 }finally{fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results));await browser.close()}
})()
