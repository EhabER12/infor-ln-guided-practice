/* Assistant browser invariants. API responses are mocked, not a live model test. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawn} = require('node:child_process');

const entry = path.resolve(__dirname, '..', 'index.html');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ln-assistant-qa-'));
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
  const output=process.env.LN_QA_SCREENSHOTS; if(output)fs.mkdirSync(path.resolve(output),{recursive:true});
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await evaluate('workspace.go("assistant")');
  async function shot(name){if(!output)return;const image=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(image.data,'base64'));}
  await shot('assistant-empty-desktop');
  const before=await evaluate('JSON.stringify(state)');
  const question='ما الفرق بين Mapping و Posting؟';
  await evaluate(`window.testRequests=[];window.fetch=async(url,options)=>{window.testRequests.push(JSON.parse(options.body));return {ok:true,json:async()=>({answer:'Mapping يحدد حسابات الأستاذ العام المناسبة لحركات التكامل.\\n\\nPosting يرحّل حركات التكامل إلى General Ledger بعد ربطها بالحسابات ومراجعتها.\\n\\nفي التدريب: راجع Mapping Scheme أولًا، ثم Integration Transactions قبل الترحيل.',grounded:true,citations:[{id:'opaque-id',title:'Infor LN Financials — Integration Mapping',version:'10.4.1',page:42,kind:'pdf',excerpt:'Use the mapping scheme to define how integration transactions are mapped to ledger accounts and dimensions.'},{id:'notes',title:'شروحات المحاكي',version:'Training',page:null,kind:'training',section:'Integration Transactions',excerpt:'راجع الحسابات والأبعاد قبل تنفيذ الترحيل في المحاكي.'}]})};};document.querySelector('#lnAssistantInput').value=${JSON.stringify(question)};document.querySelector('.ln-assistant-composer').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
  await sleep(100);
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-source").length'),2);
  assert.deepEqual(await evaluate('testRequests[0].history'),[]);
  assert.deepEqual(await evaluate('Object.keys(testRequests[0]).sort()'),['history','message','page']);
  assert.equal(await evaluate('document.querySelector(".ln-assistant-source-title").textContent.startsWith("[1]")'),true);
  assert.equal(await evaluate('testRequests[0].page'),'start');
  assert.equal(await evaluate('JSON.stringify(state)'),before,'no accounting data mutation');
  await shot('assistant-success-desktop');
  await evaluate('document.querySelector(".ln-assistant-source").open=true');await shot('assistant-source-expanded-desktop');
  await evaluate(`window.fetch=async()=>({ok:false,json:async()=>({error:{code:'UNAVAILABLE'}})});document.querySelector('#lnAssistantInput').value='هل أحتاج إلى Shipment؟';document.querySelector('.ln-assistant-composer').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
  await sleep(100);
  assert(await evaluate('!document.querySelector(".ln-assistant-error").hidden'));
  assert.equal(await evaluate('document.querySelector("#lnAssistantInput").value'),'هل أحتاج إلى Shipment؟');await shot('assistant-error-desktop');
  await evaluate(`window.fetch=async()=>new Promise(()=>{});document.querySelector('.ln-assistant-error .btn').click();`);await sleep(100);
  assert.equal(await evaluate('document.querySelector(".ln-assistant-transcript").getAttribute("aria-busy")'),'true');await shot('assistant-loading-desktop');
  await evaluate('document.querySelector(".ln-assistant-chat-head .btn").click()');assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-message").length'),0);
  await evaluate('workspace.go("invoice")');assert.equal(await evaluate('document.querySelector(".ln-assistant-launcher").hidden'),false);
  await evaluate('document.querySelector(".ln-assistant-launcher").click()');assert.equal(await evaluate('workspace.active()'),'assistant');
  // Model text and references must never become executable HTML.
  await evaluate(`window.fetch=async(url,options)=>{window.testRequests.push(JSON.parse(options.body));return {ok:true,json:async()=>({answer:'<img src=x onerror="window.assistantUnsafe=true"> [1]',grounded:true,citations:[{id:'x',title:'<script>unsafe</script>',version:'test',page:1,kind:'pdf',excerpt:'<img src=x onerror="window.assistantUnsafe=true">'}]})};};`);
  for(let i=0;i<5;i++){
    await evaluate(`document.querySelector('#lnAssistantInput').value='test '+${i};document.querySelector('.ln-assistant-composer').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);
    await sleep(60);
  }
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-transcript img,.ln-assistant-transcript script").length'),0);
  assert.equal(await evaluate('!!window.assistantUnsafe'),false);
  assert.equal(await evaluate('testRequests.at(-1).history.length'),6);
  assert.equal(await evaluate('JSON.stringify(state)'),before,'chat and citations leave accounting data unchanged');
  await evaluate('document.querySelector(".ln-assistant-chat-head .btn").click()');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await shot('assistant-empty-wide');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS mocked success, source cards, error retention, preceding history, read-only state, loading, clear abort and launcher; screenshots '+output);
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{socket?.close();browser.kill();});
