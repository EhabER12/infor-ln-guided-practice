/* Browser checks for guided practice navigation and step targeting. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawn} = require('node:child_process');

const entry = path.resolve(__dirname, '..', 'index.html');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ln-tutorial-qa-'));
const executable = process.env.CHROME_PATH || path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe');
const browser = spawn(executable, ['--headless=new','--disable-gpu','--remote-debugging-port=0','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--window-size=1440,960',pathToFileURL(entry).href], {windowsHide:true,stdio:'ignore'});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;

async function main() {
  let launchError;
  browser.on('error', error => {launchError=error;});
  const portFile=path.join(profile,'DevToolsActivePort');
  for(let i=0;i<80&&!fs.existsSync(portFile);i++){if(launchError)throw launchError;await sleep(150);}
  assert(fs.existsSync(portFile),'Chrome debugging endpoint did not start');
  const port=fs.readFileSync(portFile,'utf8').split(/\r?\n/)[0];
  let tab;
  for(let i=0;i<40&&!tab;i++){const tabs=await(await fetch('http://127.0.0.1:'+port+'/json')).json();tab=tabs.find(candidate=>candidate.type==='page'&&candidate.url===pathToFileURL(entry).href);if(!tab)await sleep(100);}
  assert(tab,'Training page did not open');
  socket=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let serial=0;const waiting=new Map();const errors=[];
  socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);if(waiting.has(message.id)){waiting.get(message.id)(message);waiting.delete(message.id);}});
  async function cdp(method,params={}){const id=++serial;const result=new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{waiting.delete(id);reject(new Error('CDP timeout: '+method));},12000);waiting.set(id,message=>{clearTimeout(timeout);resolve(message);});});socket.send(JSON.stringify({id,method,params}));const response=await result;if(response.error)throw new Error(JSON.stringify(response.error));return response.result;}
  async function evaluate(expression){const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;}
  await cdp('Runtime.enable');await cdp('Page.enable');await sleep(250);

  const output=process.env.LN_QA_SCREENSHOTS;
  async function shot(name){if(!output)return;fs.mkdirSync(output,{recursive:true});const r=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(r.data,'base64'));}
  async function set(selector,value){await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));})()`);}
  async function checkToolbar(page){
    const result=await evaluate(`(()=>{const buttons=[...document.querySelectorAll('#page-${page} .page-head button')].filter(el=>el.getClientRects().length);return buttons.every((el,n)=>{const a=el.getBoundingClientRect();return buttons.slice(n+1).every(other=>{const b=other.getBoundingClientRect();return Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1;});})})()`);
    assert.equal(result,true,page+' toolbar commands do not overlap');
  }

  await evaluate(`window.lnTutorial.start('project-create')`);
  assert.equal(await evaluate(`window.lnTutorial.inspect().title`),'افتح تعريف مشروع جديد','guide preserves Arabic text');
  assert.equal(await evaluate(`document.querySelector('.ln-tutorial-body p').textContent.includes('???')`),false,'guide text is not corrupted');
  assert.equal(await evaluate(`window.lnTutorial.inspect().canAdvance`),false,'new project requires actual New action');
  await evaluate(`document.querySelector('#prj-new').click();window.lnTutorial.next()`);
  assert.equal(await evaluate(`window.lnTutorial.inspect().canAdvance`),false,'identity is required');
  await set('#prj-id','PRJ-NEW');await set('#prj-name','New Construction Site');
  await evaluate(`window.lnTutorial.next();window.lnTutorial.next()`);
  await sleep(100);await shot('project-guided-desktop');
  assert.equal(await evaluate(`window.lnTutorial.inspect().canAdvance`),false,'partner action gate');
  await set('#prj-partner','CU-1001');await evaluate(`window.lnTutorial.next();document.querySelector('[data-project-tab="Planning"]').click();window.lnTutorial.next()`);
  await set('#prj-planning','Backward');await set('#prj-start','2026-12-20');await set('#prj-finish','2026-12-19');
  assert.equal(await evaluate(`window.lnProjects.save()`),false,'reject reversed dates');
  await set('#prj-finish','2026-12-30');
  await evaluate(`window.lnTutorial.next()`);
  assert.equal(await evaluate(`window.lnTutorial.inspect().canAdvance`),false,'Save is distinct from form entry');
  await evaluate(`document.querySelector('#prj-save').click()`);
  assert.equal(await evaluate(`window.lnProjects.all().find(p=>p.id==='PRJ-NEW').status`),'Free');
  await evaluate(`window.lnTutorial.next()`);
  assert.equal(await evaluate(`window.lnTutorial.inspect().canAdvance`),false,'activation is separate');
  await evaluate(`document.querySelector('#prj-activate').click();window.lnTutorial.next();window.lnTutorial.next()`);
  assert.equal(await evaluate(`window.lnTutorial.inspect().completed`),true,'all guided creation steps complete');
  await evaluate(`workspace.go('warehouse-orders');document.querySelector('[data-ws-action="new"]').click()`);
  assert.equal(await evaluate(`!!document.querySelector('#wh-to option[value="PRJ-NEW"]')`),true,'Active project appears as warehouse issue target');
  await evaluate(`workspace.go('projects');window.lnProjects.newProject()`);
  await set('#prj-id','PRJ-NEW');await set('#prj-name','Duplicate');
  assert.equal(await evaluate(`window.lnProjects.save()`),false,'duplicate ID rejected');
  await set('#prj-id','PRJ-FREE');
  await evaluate(`window.lnProjects.save()`);
  assert.equal(await evaluate(`window.lnProjects.active().some(p=>p.id==='PRJ-FREE')`),false,'Free projects cannot be operational targets');
  assert.equal(await evaluate(`window.lnProjects.activate()`),false,'activation requires project BP definition');
  await set('#prj-partner','CU-1001');
  await evaluate(`document.querySelector('[data-project-tab="Planning"]').click();document.querySelector('#prj-pegging').click();window.lnProjects.save()`);
  assert.equal(await evaluate(`window.lnProjects.activate()`),false,'pegged project activation requires planning group');
  await set('#prj-planningGroup','PG2000');await evaluate(`window.lnProjects.save();window.lnProjects.activate()`);
  await evaluate(`workspace.go('projects');document.querySelector('[data-project-open="PRJ-NEW"]').click()`);
  await evaluate(`document.querySelector('[data-project-tab="General"]').click()`);
  await shot('project-desktop');
  await cdp('Page.reload');await sleep(450);
  assert.equal(await evaluate(`window.lnProjects.all().find(p=>p.id==='PRJ-NEW').status`),'Active','project persists after reload');
  await evaluate(`workspace.go('invoice');document.querySelector('#newInvoice').click()`);
  assert.equal(await evaluate(`[...document.querySelectorAll('.line-dimension option')].some(o=>o.value.startsWith('PRJ-NEW'))`),true,'project available for expense allocation');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS project definition, validation, Free/Active gates, guided flow, persistence and operational selection');

}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{socket?.close();browser.kill();await sleep(250);const resolved=path.resolve(profile);const tempRoot=path.resolve(os.tmpdir())+path.sep;if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-tutorial-qa-')){try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}});
