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
  for(let ready=0;ready<100&&!await evaluate('!!window.lnPrinting');ready++)await sleep(100);
  await evaluate(`window.lnTutorial.start('print-documents')`);
  assert.equal(await evaluate(`window.lnTutorial.inspect().canAdvance`),false);
  const id=await evaluate('state.invoices[0].id');
  await set('#ln-print-record',id);
  await evaluate('window.lnTutorial.next()');
  const before=await evaluate('JSON.stringify(state)');
  await evaluate('document.querySelector("#ln-print-preview").click()');
  assert.equal(await evaluate('JSON.stringify(state)'),before,'preview is read only');
  assert.match(await evaluate('document.querySelector(".ln-report[open] .ln-report-paper").textContent'),/Registered and Matched/);
  assert.match(await evaluate('document.querySelector("dialog[open] tbody td:nth-child(5)").textContent'),/Transactions Entered|Approved/,'canonical purchase registration');
  assert.equal(await evaluate('document.querySelector("dialog[open] tbody td:nth-child(8)").textContent'),await evaluate('(state.invoices[0].total/100).toFixed(2)+" SAR"'),'supplier total source');
  await shot('purchase-print-preview');
  await evaluate('document.querySelector("dialog[open] [data-report-close]").click();window.lnTutorial.next()');
  assert.equal(await evaluate('window.lnTutorial.inspect().stepIndex'),2);
  await evaluate('document.querySelector("#ln-print-preview").click();window.print=()=>{window.testPrintCalls=(window.testPrintCalls||0)+1};document.querySelector("dialog[open] [data-report-print]").click()');
  assert.equal(await evaluate('window.testPrintCalls'),1,'actual print command invokes browser print');
  await cdp('Emulation.setEmulatedMedia',{media:'print'});
  assert.equal(await evaluate('document.querySelector(".ws-navigation").getClientRects().length'),0,'print hides application chrome');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".ln-report[open] .dialog-actions")).display'),'none','print hides buttons');
  const pdf=await cdp('Page.printToPDF',{printBackground:true,preferCSSPageSize:true});
  if(output)fs.writeFileSync(path.join(output,'purchase-report.pdf'),Buffer.from(pdf.data,'base64'));
  assert(Buffer.from(pdf.data,'base64').length>1500,'PDF contains actual report');
  await cdp('Emulation.setEmulatedMedia',{media:''});
  await evaluate('document.querySelector("dialog[open] [data-report-close]").click();window.lnTutorial.next()');
  assert.equal(await evaluate('window.lnTutorial.inspect().completed'),true);
  assert.equal(await evaluate('JSON.stringify(state)'),before,'printing does not post/settle');
  await evaluate(`workspace.go('billing');const db=workspace.data().finance;db.sales.push({id:'MSI-PRINT',customer:'CU-1001',soldTo:'CU-1001',paymentTerms:'30',lines:[{number:10,net:'100',tax:15,status:'Ready to Print',description:'Print QA'}]});db.billing.push({id:'IB-PRINT',date:today(),status:'Ready to Print',invoiceIds:['MSI-PRINT'],entries:[{manualId:'MSI-PRINT',line:10}],documents:[{manualId:'MSI-PRINT',lineNumbers:[10],temporaryNumber:'TMP-PRINT',number:'',date:today()}]});workspace.go('billing');`);
  const ar=await evaluate('state.receivables.invoices.length');
  await evaluate(`window.lnPrinting.show('sales','IB-PRINT');window.lnPrinting.preview()`);
  assert.match(await evaluate('document.querySelector(".ws-billing-output[open]").textContent'),/TMP-PRINT/);
  assert.equal(await evaluate('workspace.data().finance.billing.at(-1).documents[0].number'),'');
  await evaluate(`document.querySelector('dialog[open] [data-report-close]').click();workspace.go('billing');document.querySelector('#wsPrintType').value='Original';document.querySelector('#wsPost').checked=false;document.querySelector('[data-ws-action=process]').click()`);
  const number=await evaluate('workspace.data().finance.billing.at(-1).documents[0].number');assert.match(number,/SI-/);
  assert.equal(await evaluate('state.receivables.invoices.length'),ar,'Original output not posting');
  await evaluate(`document.querySelector('dialog[open] [data-report-close]').click();window.lnPrinting.show('sales','IB-PRINT');window.lnPrinting.preview()`);
  assert.match(await evaluate('document.querySelector(".ws-billing-output[open]").textContent'),new RegExp(number));
  assert.equal(await evaluate('state.receivables.invoices.length'),ar,'reprint adds no receivable');
  await shot('sales-print-preview');
  await evaluate('document.querySelector("dialog[open] [data-report-close]").click();window.lnPrinting.show("packing")');
  assert.equal(await evaluate('document.querySelector("#ln-print-preview").disabled'),true,'no unconfirmed packing slips');
  await evaluate(`workspace.go('transactions');workspace.data().finance.batches.push({id:'BATCH-PRINT',status:'Finalized',finalizationRun:'RUN-PRINT',finalized:today(),lines:[],documents:[],nextLine:1});window.lnPrinting.show('bank','BATCH-PRINT')`);
  const bankBefore=await evaluate('JSON.stringify(state)');
  await evaluate('window.lnPrinting.preview()');
  assert.match(await evaluate('document.querySelector("dialog[open] .ln-report-paper").textContent'),/RUN-PRINT/);
  assert.equal(await evaluate('JSON.stringify(state)'),bankBefore,'audit reopening does not finalize twice');
  await evaluate(`document.querySelector('dialog[open] [data-report-close]').click();workspace.go('shipments');const wh=workspace.data().warehouse;wh.orders.push({id:'WH-PRINT',from:'CHANGED',to:'CHANGED',lines:[{item:'BOLT-M10',qty:999}]});wh.shipments.push({id:'SHP-PRINT',order:'WH-PRINT',status:'Confirmed',date:today(),printSnapshot:{from:'WH-MAIN',to:'PRJ-001',lines:[{item:'BOLT-M10',qty:7,unit:'pcs'}]}});window.lnPrinting.show('packing','SHP-PRINT')`);
  const packingBefore=await evaluate('JSON.stringify(state)');
  await evaluate('window.lnPrinting.preview()');
  const packing=await evaluate('document.querySelector("dialog[open] .ln-report-paper").textContent');
  assert.match(packing,/WH-MAIN/);assert.match(packing,/PRJ-001/);assert(!packing.includes('999'),'uses shipped snapshot not changed order');
  assert.equal(await evaluate('document.querySelector("dialog[open] tbody td:nth-child(4)").textContent'),'7');
  assert.equal(await evaluate('JSON.stringify(state)'),packingBefore,'packing preview preserves stock and shipment');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS print preview purity, guided request, browser print/PDF, draft-original-reprint identities and eligibility');


}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{socket?.close();browser.kill();await sleep(250);const resolved=path.resolve(profile);const tempRoot=path.resolve(os.tmpdir())+path.sep;if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-tutorial-qa-')){try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}});
