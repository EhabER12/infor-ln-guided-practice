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
  const question='إزاي أراجع Mapping قبل Posting؟';
  const reply={answer:'راجع ربط الحسابات الأول، وبعدها راجع الحركات قبل الترحيل.',steps:[
    {title:'افتح Mapping Scheme',detail:'راجع حساب الأستاذ العام والأبعاد المرتبطة بكل نوع حركة.'},
    {title:'راجع Integration Transactions',detail:'اتأكد إن الحركات متربطة بالحسابات الصح، وراجع أي أخطاء ظاهرة.'},
    {title:'راجع النتيجة قبل Posting',detail:'قارن الحسابات والمبالغ المتوقعة، وبعد التأكد تقدر تكمل خطوة الترحيل بنفسك.'}
  ],notes:['Mapping بيحدد الربط، وPosting بيرحّل الحركة للأستاذ العام.'],grounded:true,citations:[{title:'SECRET_GUIDE.pdf',page:42,version:'SECRET_VERSION',excerpt:'SECRET_EXCERPT'}]};
  async function mock(payload){await evaluate(`window.fetch=async(url,options)=>{window.testRequests.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>(${JSON.stringify(payload)})};};`);}
  async function submit(text=question){await evaluate(`document.querySelector('#lnAssistantInput').value=${JSON.stringify(text)};document.querySelector('.ln-assistant-composer').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));`);await sleep(50);}
  async function reset(){await evaluate('document.querySelector(".ln-assistant-chat-head .btn").click()');}
  async function absentMetadata(){
    assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-layout aside,.ln-assistant-source,.ln-assistant-grounding,.ln-assistant-library,.ln-assistant-model").length'),0);
    assert.equal(await evaluate('/SECRET_|PDF|OpenRouter|Nemotron|10\\.4\\.1|Training assistant/.test(document.querySelector(".ln-assistant-layout").parentElement.textContent)'),false);
    assert.equal(await evaluate('document.querySelector(".ln-assistant-layout").outerHTML.includes("SECRET_")'),false);
  }
  await evaluate('window.testRequests=[]');await mock(reply);await submit();
  assert.equal(await evaluate('document.querySelectorAll("ol.ln-assistant-steps>li").length'),3);
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-notes li").length'),1);
  assert.equal(await evaluate('document.querySelector(".ln-assistant-steps h3 bdi").dir'),'ltr');
  assert.equal(await evaluate('document.querySelector(".ln-assistant-steps li:last-child p").textContent'),reply.steps[2].detail);
  assert.deepEqual(await evaluate('testRequests[0].body.history'),[]);
  assert.deepEqual(await evaluate('Object.keys(testRequests[0].body).sort()'),['history','message','page']);
  assert.equal(await evaluate('testRequests[0].url'),'https://infor-assistant-api.ehabrashedmassoud.workers.dev/chat');
  assert.equal(await evaluate('testRequests[0].body.page'),'start');
  await absentMetadata();await shot('assistant-success-desktop');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await shot('assistant-success-wide');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await submit('والخطوة التانية معناها إيه؟');
  const history=await evaluate('testRequests.at(-1).body.history');
  assert.equal(history.length,2);
  for(const step of reply.steps){assert(history[1].content.includes(step.title));assert(history[1].content.includes(step.detail));}
  assert(history[1].content.includes(reply.notes[0]));assert(!JSON.stringify(history).includes('SECRET_'));
  await reset();
  // A clarification and a legacy answer need no empty step or note sections.
  for(const payload of [{answer:'أنت في أنهي شاشة؟ وقفت عند أنهي خطوة؟',steps:[],notes:[],grounded:false,citations:[]},{answer:'Mapping بيربط الحركة بالحساب المناسب.',grounded:true,citations:reply.citations}]){
    await mock(payload);await submit();assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-steps,.ln-assistant-notes").length'),0);await absentMetadata();await reset();
  }
  // Every model-controlled text field remains inert, including step headings.
  const hostile='<img src=x onerror="window.assistantUnsafe=true"><script>unsafe()</script>';
  await mock({answer:hostile,steps:[{title:hostile,detail:hostile}],notes:[hostile],citations:reply.citations});await submit();
  for(const selector of ['.ln-assistant-message.assistant .ln-assistant-answer','.ln-assistant-steps h3','.ln-assistant-steps p','.ln-assistant-notes li'])assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`),hostile);
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-transcript img,.ln-assistant-transcript script").length'),0);
  assert.equal(await evaluate('!!window.assistantUnsafe'),false);await reset();
  // Reject malformed or excessive structured blocks gracefully, preserving input.
  for(const patch of [{steps:null},{steps:[{}]},{steps:[{title:1,detail:'x'}]},{steps:[{title:'x'.repeat(121),detail:'x'}]},{steps:[{title:'x',detail:'x'.repeat(1601)}]},{steps:Array(9).fill({title:'x',detail:'x'})},{notes:'bad'},{notes:[null]},{notes:Array(7).fill('x')},{notes:['x'.repeat(1101)]},{answer:'x'.repeat(6001)}]){
    await mock({...reply,...patch});await submit();
    assert.equal(await evaluate('document.querySelector(".ln-assistant-error").hidden'),false);
    assert.equal(await evaluate('document.querySelector("#lnAssistantInput").value'),question);
    assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-message").length'),0);await reset();
  }
  // History retains structure and obeys both bounds.
  const longReply={answer:'overview '.repeat(300),steps:Array.from({length:8},(_,i)=>({title:'step '+(i+1),detail:String(i+1).repeat(1300)})),notes:Array.from({length:6},(_,i)=>'note '+(i+1)+' '+String(i+1).repeat(800))};
  await mock(longReply);for(let i=0;i<5;i++)await submit('follow up '+i);
  assert.equal(await evaluate('document.querySelector(".ln-assistant-message.assistant:last-child .ln-assistant-answer").textContent'),longReply.answer);
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-message.assistant:last-child .ln-assistant-steps>li").length'),8);
  assert.equal(await evaluate('document.querySelector(".ln-assistant-message.assistant:last-child .ln-assistant-steps>li:last-child p").textContent.length'),1300);
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-message.assistant:last-child .ln-assistant-notes li").length'),6);
  const bounded=await evaluate('testRequests.at(-1).body.history');
  assert.equal(bounded.length,6);assert(bounded.every(item=>item.content.length<=2000));
  assert.equal(bounded.at(-1).content.length,2000);
  for(let i=1;i<=8;i++)assert(bounded.at(-1).content.includes(i+'. step '+i),'each action survives detailed-history compression');
  for(let i=1;i<=6;i++)assert(bounded.at(-1).content.includes('note '+i),'each note survives detailed-history compression');
  await reset();
  await evaluate(`window.fetch=async()=>({ok:false,json:async()=>({error:{code:'UNAVAILABLE'}})});`);await submit();
  assert.equal(await evaluate('document.querySelector(".ln-assistant-error").hidden'),false);
  assert.equal(await evaluate('document.querySelector("#lnAssistantInput").value'),question);await shot('assistant-error-desktop');
  await mock(reply);await evaluate('document.querySelector(".ln-assistant-error .btn").click()');await sleep(50);
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-message.assistant").length'),1);await reset();
  // Delayed mock ignores abort, exercising stale-response guards after stop and clear.
  await evaluate('window.fetch=()=>new Promise(resolve=>window.resolveStale=resolve)');await submit();
  assert.equal(await evaluate('document.querySelector(".ln-assistant-transcript").getAttribute("aria-busy")'),'true');await shot('assistant-loading-desktop');
  await evaluate('document.querySelector(".ln-assistant-compose-controls .btn:not(.primary)").click()');
  assert.equal(await evaluate('document.querySelector("#lnAssistantInput").value'),question);
  await evaluate(`window.resolveStale({ok:true,json:async()=>(${JSON.stringify(reply)})})`);await sleep(50);
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-message").length'),0);
  await reset();await evaluate('window.fetch=()=>new Promise(resolve=>window.resolveStale=resolve)');await submit();await reset();
  await evaluate(`window.resolveStale({ok:true,json:async()=>(${JSON.stringify(reply)})})`);await sleep(50);
  assert.equal(await evaluate('document.querySelectorAll(".ln-assistant-message").length'),0);
  assert.equal(await evaluate('document.querySelector("#lnAssistantInput").value'),'');
  // Enter submits while Shift+Enter leaves composition alone.
  await mock(reply);const requestCount=await evaluate('testRequests.length');
  await evaluate(`document.querySelector('#lnAssistantInput').value='keyboard';document.querySelector('#lnAssistantInput').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}));`);
  assert.equal(await evaluate('testRequests.length'),requestCount);
  await evaluate(`document.querySelector('#lnAssistantInput').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));`);await sleep(50);
  assert.equal(await evaluate('testRequests.length'),requestCount+1);await reset();
  // Picking a starter only fills the question, and does not send automatically.
  const countBeforeStarter=await evaluate('testRequests.length');
  await evaluate('document.querySelector(".ln-assistant-starter").click()');assert.equal(await evaluate('testRequests.length'),countBeforeStarter);
  assert(await evaluate('document.querySelector("#lnAssistantInput").value.length>0'));await reset();
  await evaluate('workspace.go("invoice")');assert.equal(await evaluate('document.querySelector(".ln-assistant-launcher").hidden'),false);
  await evaluate('document.querySelector(".ln-assistant-launcher").click()');assert.equal(await evaluate('workspace.active()'),'assistant');
  assert.equal(await evaluate('JSON.stringify(state)'),before,'assistant leaves accounting data unchanged');
  await absentMetadata();
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await shot('assistant-empty-wide');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS structured steps/notes, metadata absent, inert text, legacy/clarification, malformed limits, full bounded history, retry/stop/clear stale guards, keyboard, launcher and unchanged accounting state; screenshots '+output);
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{socket?.close();browser.kill();});
