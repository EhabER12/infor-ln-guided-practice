/* Browser checks for guided practice navigation and step targeting. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawn} = require('node:child_process');

const entry = path.resolve(__dirname, '..', 'index.html');
const entryUrl=process.env.LN_QA_URL||pathToFileURL(entry).href;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ln-invoice-fields-qa-'));
const executable = process.env.CHROME_PATH || path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe');
const browser = spawn(executable, ['--headless=new','--disable-gpu','--remote-debugging-port=0','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--window-size=1440,960',entryUrl], {windowsHide:true,stdio:'ignore'});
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
  for(let i=0;i<40&&!tab;i++){const tabs=await(await fetch('http://127.0.0.1:'+port+'/json')).json();tab=tabs.find(candidate=>candidate.type==='page'&&candidate.url===entryUrl);if(!tab)await sleep(100);}
  assert(tab,'Training page did not open');
  socket=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let serial=0;const waiting=new Map();const errors=[];
  socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);if(waiting.has(message.id)){waiting.get(message.id)(message);waiting.delete(message.id);}});
  async function cdp(method,params={}){const id=++serial;const result=new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{waiting.delete(id);reject(new Error('CDP timeout: '+method));},12000);waiting.set(id,message=>{clearTimeout(timeout);resolve(message);});});socket.send(JSON.stringify({id,method,params}));const response=await result;if(response.error)throw new Error(JSON.stringify(response.error));return response.result;}
  async function evaluate(expression){const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;}
  await cdp('Runtime.enable');await cdp('Page.enable');
  const readinessDeadline=Date.now()+20000;
  let readiness;
  while(Date.now()<readinessDeadline){
    try{
      readiness=await evaluate(`({ready:document.readyState==='complete'&&typeof workspace!=='undefined'&&typeof workspace.go==='function'&&typeof window.lnWorkflow?.registerPurchaseInvoice==='function'&&typeof window.refreshPurchaseSession==='function'&&!!document.querySelector('#apSourceGroup')&&!!document.querySelector('[data-purchase-line-tab="transactions"]'),documentState:document.readyState,workspace:typeof workspace,workflow:typeof window.lnWorkflow,url:location.href})`);
      if(readiness.ready)break;
    }catch(error){readiness={error:error.message};}
    await sleep(100);
  }
  assert(readiness?.ready,'Invoice page did not finish initializing within 20 seconds: '+JSON.stringify(readiness));

  const output=process.env.LN_QA_SCREENSHOTS;
  async function shot(name){if(!output)return;fs.mkdirSync(output,{recursive:true});const r=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(r.data,'base64'));}
  async function set(selector,value){await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(value)};el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));})()`);}
  async function checkToolbar(page){
    const result=await evaluate(`(()=>{const buttons=[...document.querySelectorAll('#page-${page} .page-head button')].filter(el=>el.getClientRects().length);return buttons.every((el,n)=>{const a=el.getBoundingClientRect();return buttons.slice(n+1).every(other=>{const b=other.getBoundingClientRect();return Math.min(a.right,b.right)-Math.max(a.left,b.left)<=1||Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)<=1;});})})()`);
    assert.equal(result,true,page+' toolbar commands do not overlap');
  }
  await evaluate(`workspace.go('invoice');newInvoice()`);
  const view=()=>evaluate(`(()=>{const visible=id=>document.getElementById(id).checkVisibility();return {type:invoiceType.value,source:visible('apSourceGroup'),sourceDisabled:purchaseOrder.disabled,packing:visible('apPackingSlip'),packingDisabled:apPackingSlip.disabled,sourceAction:document.querySelector('#page-invoice .page-head [data-modal="po"]').checkVisibility(),tabs:[...document.querySelectorAll('[data-purchase-line-tab]')].filter(el=>el.checkVisibility()).map(el=>el.dataset.purchaseLineTab),active:document.querySelector('[data-purchase-line-tab][aria-selected="true"]').dataset.purchaseLineTab,distribution:visible('distributionPanel'),matching:visible('poPanel'),heading:document.querySelector('#apSourceGroup h3').textContent,mode:visible('matchingMode'),receipt:visible('receiptAction'),freightPlaceholders:['apLoad','apShipment','apFreightCluster'].some(visible)}})()`);
  assert.deepEqual(await view(),{type:'cost',source:false,sourceDisabled:true,packing:false,packingDisabled:true,sourceAction:false,tabs:['transactions','tax','schedule'],active:'transactions',distribution:true,matching:false,heading:'Source',mode:false,receipt:false,freightPlaceholders:false});
  await set('#invoiceSupplier','BP-1002');await set('#supplierInvoice','DRAFT-KEEP');await set('#invoiceReference','Draft reference');await set('#netAmount','75');
  await set('#invoiceType','po');await set('#purchaseOrder','PO-1001');await set('#apPackingSlip','PACK-KEEP');
  await evaluate(`document.querySelector('#matchOrder').click()`);
  assert.equal(await evaluate(`matched.id`),'PO-1001');
  await set('#taxCode','0');
  assert.equal(await evaluate(`apPackingSlip.value`),'PACK-KEEP','ordinary totals refresh preserves source reference');
  assert.equal(await evaluate(`matched.id`),'PO-1001','tax refresh preserves match');
  await evaluate(`document.querySelector('[data-purchase-line-tab="tax"]').click()`);
  await set('#invoiceType','freight');
  let current=await view();
  assert.equal(current.heading,'Freight Order');assert.equal(current.packing,false);assert.equal(current.mode,false);assert.equal(current.receipt,false);assert.equal(current.active,'matched');assert.equal(current.matching,true);assert.deepEqual(current.tabs,['tax','matched','schedule']);
  assert.deepEqual(await evaluate(`[purchaseOrder.value,apPackingSlip.value,matched,supplierInvoice.value,invoiceReference.value]`),['','',null,'DRAFT-KEEP','Draft reference']);
  await set('#invoiceType','landed');current=await view();assert.equal(current.heading,'Landed Costs');assert.equal(current.packing,false);assert.equal(current.receipt,false);assert.equal(current.source,true);
  await set('#invoiceType','po');await set('#purchaseOrder','PO-1001');await set('#apPackingSlip','STALE');await evaluate(`document.querySelector('#matchOrder').click()`);
  await set('#invoiceType','cost');
  assert.deepEqual(await evaluate(`[purchaseOrder.value,apPackingSlip.value,matched]`),['','',null]);
  assert.equal((await view()).active,'transactions');
  await set('#invoiceType','po');await set('#purchaseOrder','PO-1001');await set('#apPackingSlip','STALE-SUPPLIER');await evaluate(`document.querySelector('#matchOrder').click()`);
  await set('#invoiceSupplier','BP-1003');
  assert.deepEqual(await evaluate(`[purchaseOrder.value,apPackingSlip.value,matched]`),['','',null],'supplier change clears every source reference');
  await evaluate(`newInvoice()`);assert.equal((await view()).source,false);
  await shot('cost-fields-desktop');

  // Register each actual form path and verify its saved source/distribution, not just visibility.
  for(const [type,supplier,source] of [['cost','BP-1001',null],['po','BP-1002','PO-1001'],['freight','BP-1003','FO-1001'],['landed','BP-1002','LC-1001']]){
    await evaluate(`newInvoice()`);await set('#invoiceType',type);await set('#invoiceSupplier',supplier);await set('#supplierInvoice','FIELDS-'+type);await set('#invoiceReference','Type-specific '+type);
    if(source)await set('#purchaseOrder',source);
    await set('#netAmount','100');
    if(type==='cost'){
      await evaluate(`document.querySelector('.line-account').value=accounts[0];document.querySelector('.line-dimension').value=dimensions[0]`);await set('.line-amount','100');
    }else{
      if(type==='po')await set('#apPackingSlip','PACK-SAVED');
      await evaluate(`document.querySelector('#matchOrder').click()`);
      assert.equal(await evaluate(`matched.amount`),10000);
    }
    await checkToolbar('invoice');await shot(type+'-fields-desktop');
    await evaluate(`document.querySelector('#invoiceForm').requestSubmit()`);
    const invoice=await evaluate(`state.invoices.find(i=>i.external===${JSON.stringify('FIELDS-'+type)})`);
    assert(invoice,await evaluate(`invoiceError.textContent`));assert.equal(invoice.type,type);assert.equal(invoice.net,10000);assert.equal(invoice.total,11500);assert.equal(invoice.poId,source);
    assert.equal(invoice.packingSlip,type==='po'?'PACK-SAVED':'');assert.equal(invoice.lines.length,type==='cost'?1:0);
    await evaluate(`workspace.go('inquiry');selectedInquiry=${JSON.stringify(invoice.id)};renderInquiry()`);
    assert.equal(await evaluate(`[...document.querySelectorAll('#inquiryDetail [data-inquiry-pane="0"] h3')].some(el=>['Order','Freight Order','Landed Costs'].includes(el.textContent))`),type!=='cost');
    await evaluate(`workspace.go('invoice')`);
  }
  const normalized=await evaluate(`window.lnWorkflow.registerPurchaseInvoice({type:'cost',supplier:'BP-1001',external:'FIELDS-NORMALIZED',date:today(),due:datePlus(today(),30),net:10000,taxRate:15,tax:1500,total:11500,lines:[{account:accounts[0],amount:10000}],poId:'PO-1001',matchMode:'receipt',packingSlip:'STALE',load:'STALE',shipment:'STALE',freightCluster:'STALE'})`);
  assert.equal(normalized.poId,null);assert.equal(normalized.matchMode,null);assert.equal(normalized.packingSlip,'');assert.equal(normalized.load,'');assert.equal(normalized.shipment,'');assert.equal(normalized.freightCluster,'');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS invoice fields: four type paths, hidden/disabled sources, tab transitions, supplier reset, preserved drafts, saved invoice metadata and inquiry');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{socket?.close();browser.kill();await sleep(250);const resolved=path.resolve(profile);const tempRoot=path.resolve(os.tmpdir())+path.sep;if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-invoice-fields-qa-')){try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}});
