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
  await evaluate(`workspace.go("invoice");document.querySelector("#newInvoice").click()`);
  assert.deepEqual(await evaluate(`[...document.querySelectorAll("#page-invoice .ln-header-column")].map(column=>[...column.querySelectorAll('.erp-group')].filter(el=>!el.hidden).map(el=>el.querySelector('h3').textContent))`),[['Amounts','Details'],['General','Tax Details','Miscellaneous']]);
  assert.equal(await evaluate(`document.querySelector("#purchaseOrder").disabled`),true,'Cost invoice does not select an order');
  await set('#netAmount','100');
  assert.equal(await evaluate(`document.querySelector("#apUnassigned").value`),'100.00 SAR');
  await evaluate(`document.querySelector('[data-purchase-line-tab="tax"]').click()`);
  assert.equal(await evaluate(`document.querySelector("#lnSupplementalLines").hidden`),false);
  assert.match(await evaluate(`document.querySelector("#lnSupplementalLines").textContent`),/15.00/);
  await evaluate(`document.querySelector('[data-purchase-line-tab="transactions"]').click()`);
  await checkToolbar('invoice');
  assert.equal(await evaluate(`document.querySelector('#helpDock-invoice').checkVisibility()`),false,'Field helper is collapsed by default');
  await shot('purchase-entry-desktop');
  await evaluate(`document.querySelector('[data-ap-header-tab="payment"]').click();document.querySelector("#newInvoice").click()`);
  assert.equal(await evaluate(`document.querySelector('[data-ap-pane="amounts"]').hidden`),false,'new invoice restores Invoice Data');
  await set('#invoiceType','po');
  assert.equal(await evaluate(`document.querySelector("#purchaseOrder").disabled`),false);
  assert.equal(await evaluate(`document.querySelector("#poPanel").hidden`),false);
  await evaluate(`window.lnWorkflow.registerPurchaseInvoice({type:"cost",supplier:"BP-1001",external:"INQUIRY-UI",date:today(),due:datePlus(today(),30),net:10000,taxRate:15,tax:1500,total:11500,lines:[{account:accounts[0],amount:10000}],holdReason:"Review required"});workspace.go("inquiry");selectedInquiry=state.invoices.at(-1).id;renderInquiry()`);
  assert.equal(await evaluate(`document.querySelector("[data-pay]").disabled`),true,'held invoice cannot start payment');
  assert.equal(await evaluate(`[...document.querySelectorAll("#inquiryDetail input")].every(el=>el.readOnly)`),true,'Inquiry is read only');
  assert.equal(await evaluate(`document.querySelectorAll("[data-inquiry-tab]").length`),5);
  await evaluate(`document.querySelector('[data-inquiry-tab="1"]').click()`);
  assert.match(await evaluate(`document.querySelector('[data-inquiry-pane="1"]').textContent`),/Payment Eligibility/);
  await evaluate(`document.querySelector('[data-inquiry-tab="0"]').click()`);
  await checkToolbar('inquiry');
  await shot('purchase-inquiry-desktop');
  for(const width of [1440,1920]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:width===1440?960:1080,deviceScaleFactor:1,mobile:false});
    await evaluate('workspace.go("invoice");document.getElementById("newInvoice").click()');
    await checkToolbar('invoice');await shot('native-cost-'+width);
    const positions=await evaluate('(()=>{const left=document.querySelector(".ln-header-column:first-child").getBoundingClientRect(),right=document.querySelector(".ln-header-column:last-child").getBoundingClientRect();return{left:left.x,right:right.x,toolbar:document.querySelector("#page-invoice .page-head").getBoundingClientRect().height};})()');
    assert(positions.left<positions.right);assert(positions.toolbar<60,'native toolbar stays one row');
    await set('#invoiceType','po');await shot('native-po-'+width);
    await evaluate('workspace.go("ap-inquiry")');await shot('native-open-entries-'+width);
  }
  await evaluate('workspace.go("inquiry")');
  await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:844,deviceScaleFactor:1,mobile:true});
  await sleep(100);await shot('purchase-inquiry-mobile');
  await checkToolbar('inquiry');
  assert.equal(await evaluate(`document.documentElement.scrollWidth<=window.innerWidth`),true,'inquiry has no page overflow');
  await evaluate(`workspace.go("invoice");document.querySelector("#newInvoice").click()`);
  await sleep(100);await shot('purchase-entry-mobile');
  await checkToolbar('invoice');
  assert.equal(await evaluate(`document.documentElement.scrollWidth<=window.innerWidth`),true,'entry has no page overflow');
  await cdp('Emulation.setDeviceMetricsOverride',{width:768,height:960,deviceScaleFactor:1,mobile:false});
  await sleep(100);await checkToolbar('invoice');await shot('purchase-entry-tablet');
  await evaluate(`workspace.go("inquiry")`);await sleep(100);await checkToolbar('inquiry');await shot('purchase-inquiry-tablet');
  await evaluate(`window.lnWorkflow.registerPurchaseInvoice({type:"cost",supplier:"BP-1001",external:"INQUIRY-RELOAD",date:today(),due:datePlus(today(),30),net:10000,taxRate:15,tax:1500,total:11500,lines:[{account:accounts[0],amount:10000}]})`);
  await cdp('Page.reload');await sleep(400);
  await evaluate(`workspace.go("inquiry");selectedInquiry=state.invoices.find(i=>i.external==='INQUIRY-RELOAD').id;renderInquiry()`);
  assert.equal(await evaluate(`document.querySelector('[data-pay]').disabled`),false,'eligible saved invoice can start payment after reload and inquiry navigation');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS LN purchase session layout, cost/PO mode, line tabs, inquiry read-only/hold eligibility and mobile containment');

}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{socket?.close();browser.kill();await sleep(250);const resolved=path.resolve(profile);const tempRoot=path.resolve(os.tmpdir())+path.sep;if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-tutorial-qa-')){try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}});
