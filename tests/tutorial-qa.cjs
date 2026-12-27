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
  await cdp('Runtime.enable');await cdp('Page.enable');
  const readyDeadline=Date.now()+45000;
  let ready=false;
  while(Date.now()<readyDeadline){
    if(await evaluate('typeof workspace!=="undefined"&&typeof window.lnTutorial?.inspect==="function"&&!!document.querySelector("[data-ln-tutorial-flow]")')){ready=true;break;}
    await sleep(100);
  }
  assert(ready,'Application did not initialize guided practice within 45 seconds');
  assert.equal(await evaluate('workspace.active()'),'start','startup opens Guided Practice');
  assert.equal(await evaluate("document.querySelectorAll('[data-ln-tutorial-flow]').length"),9,'six existing workflows and three finance workflows are shown');
  assert.equal(await evaluate("document.querySelector('.ln-start-page')?.lang"),'ar','start page declares Arabic content');

  async function assertFocusedTarget(flow, route, selector) {
    await evaluate('window.lnTutorial.start('+JSON.stringify(flow)+')');
    await sleep(120);
    const state=await evaluate('window.lnTutorial.inspect()');
    assert.equal(state.route,route,flow+' opens the expected first session');
    assert.equal(state.canAdvance,false,flow+' requires creating a new training document');
    assert(await evaluate('(()=>{const t=document.querySelector('+JSON.stringify('#page-'+route+' '+selector)+');return !!t&&!t.closest("[hidden]")&&t.classList.contains("ln-tutorial-target")})()'),flow+' first step points at a visible control');
    assert(await evaluate('(()=>{const p=document.querySelector(".ln-tutorial-pointer");return !!p&&!p.hidden})()'),flow+' draws a pointer beside the target');
    assert(await evaluate('(()=>{const c=document.querySelector(".ln-tutorial-coach");return !!c&&!c.hidden})()'),flow+' displays its instruction card');
  }

  async function ui(code) {
    await evaluate('(()=>{const page=document.querySelector("#page-"+workspace.active());const click=selector=>{const el=page.querySelector(selector);if(!el||el.disabled||el.closest("[hidden]"))throw Error("Unavailable "+selector);el.click();};const set=(selector,value)=>{const el=page.querySelector(selector);if(!el||el.disabled)throw Error("Missing "+selector);if(el.type==="checkbox")el.checked=value;else el.value=value;el.dispatchEvent(new Event("change",{bubbles:true}));};'+code+'})()');
  }
  async function step(target,code='') {
    const before=await evaluate('lnTutorial.inspect()');
    assert.equal(before.target,target,before.flowId+' step '+before.stepIndex);
    assert.equal(await evaluate('!!document.querySelector(".ln-tutorial-target")'),true,'visible target: '+before.title);
    if(!before.canAdvance){await evaluate('lnTutorial.next()');assert.equal((await evaluate('lnTutorial.inspect()')).stepIndex,before.stepIndex,'cannot skip '+before.title);}
    if(code)await ui(code);
    await sleep(60);
    const after=await evaluate('lnTutorial.inspect()');
    if(after.stepIndex===before.stepIndex){assert.equal(after.canAdvance,true,'action completes '+before.title+' '+JSON.stringify(await evaluate('({finance:document.querySelector("[data-finance-error]")?.textContent,invoice:document.querySelector("#invoiceError")?.textContent})')));await evaluate('lnTutorial.next()');}
    else assert.equal(after.stepIndex,before.stepIndex+1,'action advances exactly one instruction');
    await sleep(60);
  }
  for(const flow of ['purchase-po','purchase-cost']){
    await assertFocusedTarget(flow,'invoice','#newInvoice');
    await step('#newInvoice',`click("#newInvoice");`);
    await step('#invoiceType','set("#invoiceType",'+JSON.stringify(flow==='purchase-po'?'po':'cost')+');');
    await step('#invoiceSupplier','set("#invoiceSupplier","BP-1002");set("#supplierInvoice",'+JSON.stringify('TUTORIAL-'+flow)+');');
    if(flow==='purchase-po'){
      await step('#purchaseOrder',`const el=page.querySelector("#purchaseOrder");set("#purchaseOrder",[...el.options].find(o=>o.value)?.value);`);
    }else{
      await step('#netAmount',`set("#netAmount","100");`);
      await step('#lineBody',`const el=page.querySelector(".line-account");set(".line-account",[...el.options].find(o=>o.value)?.value);set(".line-amount","100");`);
    }
    await step('[type="submit"][form="invoiceForm"]',`click('[type="submit"][form="invoiceForm"]');`);
    if(flow==='purchase-po'){
      await step('dynamic',`click('[data-po-command="order"]');const source=document.querySelector('#poMatchingDialog [data-po-source]:not(:disabled)');source.click();const amount=document.querySelector('#poMatchingDialog [data-po-amount]');amount.value=decimal(state.invoices.at(-1).net);document.querySelector('#poMatchingDialog [data-po-command="match"]').click();document.querySelector('#poMatchingDialog [data-po-command="close"]').click();`);
      await step('[data-po-command="approve"]',`click('[data-po-command="approve"]');`);
    }
    await step('[data-ws-action="finalize-selected"]',`lnWorkflow.openFinalization({invoiceId:state.invoices.at(-1).id});document.querySelector('#page-finalization [data-ws-action="finalize-selected"]').click();document.querySelector('#wsFinalizeDevice [data-ws-action="continue-finalize"]').click();document.querySelector('#wsAuditReport [data-ws-action="close-report"]').click();`);
    await step('#page-ap-inquiry .ws-table-wrap');
    await step('dynamic',`document.querySelector(".ln-tutorial-target").click();`);
    await step('#wsBankType');await step('#wsParty');await step('#wsInvoice');
    await step('#wsBankAmount',`set("#wsBankAmount","50");`);
    await step('[data-ws-action="add"]',`click('[data-ws-action="add"]');`);
    await step('[data-ws-action="finalize"]',`click('[data-ws-action="finalize"]');`);
    await step('#wsFinalizeDevice [data-ws-action="continue-finalize"]',`click('[data-ws-action="continue-finalize"]');`);
    await step('#page-ap-inquiry .ws-table-wrap');
    assert.equal(await evaluate('lnTutorial.inspect().completed'),true,flow+' completes after payment posting');
    assert.equal(await evaluate('balance(state.invoices.at(-1))'),await evaluate('state.invoices.at(-1).total-5000'),'partial payment leaves remaining balance');
  }
  await assertFocusedTarget('customer-receipt','sales','.ws-document-title');
  await step('#page-sales .ws-document-title',`click('[data-ws-action="new"]');`);
  await step('#wsSalesCustomer',`set("#wsSalesSoldTo","CU-1001");`);
  await step('[data-ws-action="line"]',`click('[data-ws-action="line"]');`);
  await step('[data-ws-action^="line-details:"]',`click('[data-ws-action^="line-details:"]');`);
  await step('#wsLineNet',`set("#wsLineDescription","Tutorial service");set("#wsLineNet","100");`);
  await step('#wsManualLineDialog [data-ws-action="save-line"]',`click('[data-ws-action="save-line"]');`);
  await step('[data-ws-action="save"]',`click('[data-ws-action="save"]');`);
  await step('[data-sales-select]',`set("[data-sales-select]",true);`);
  await step('[data-ws-action="confirm"]',`click('[data-ws-action="confirm"]');`);
  await step('[data-ws-action="create"]',`click('[data-ws-action="create"]');`);
  await step('#wsCompose',`set("#wsCompose",true);set("#wsPrint",false);set("#wsPost",false);`);
  await step('[data-ws-action="process"]',`click('[data-ws-action="process"]');`);
  await step('#wsPrint',`set("#wsPrint",true);set("#wsPost",false);set("#wsPrintType","Original");`);
  await step('[data-ws-action="process"]',`click('[data-ws-action="process"]');document.querySelector(".ws-billing-output[open] button")?.click();`);
  await step('#wsPost',`set("#wsPost",true);`);
  await step('[data-ws-action="process"]',`click('[data-ws-action="process"]');`);
  await step('dynamic',`document.querySelector(".ln-tutorial-target").click();`);
  await step('[data-ws-action="finalize"]',`click('[data-ws-action="finalize"]');`);
  await step('#wsFinalizeDevice [data-ws-action="continue-finalize"]',`click('[data-ws-action="continue-finalize"]');`);
  assert.equal(await evaluate('lnWorkflow.salesFinancialState(state.receivables.invoices.at(-1)).status'),'Finalized','guide finalizes sales GL separately');
  assert.equal(await evaluate('arBalance(state.receivables.invoices.at(-1))'),11500,'sales GL finalization leaves customer balance outstanding');
  await step('#page-ar-inquiry .ws-table-wrap');
  await step('dynamic',`document.querySelector(".ln-tutorial-target").click();`);
  await step('#wsBankType');await step('#wsInvoice');
  await step('#wsBankAmount',`set("#wsBankAmount","100");`);
  await step('[data-ws-action="add"]',`click('[data-ws-action="add"]');`);
  await step('[data-ws-action="finalize"]',`click('[data-ws-action="finalize"]');`);
  await step('#wsFinalizeDevice [data-ws-action="continue-finalize"]',`click('[data-ws-action="continue-finalize"]');`);
  await step('#page-ar-inquiry .ws-table-wrap');
  assert.equal(await evaluate('lnTutorial.inspect().completed'),true,'customer flow finishes after posted receipt');
  assert.equal(await evaluate('state.receivables.receipts.at(-1).invoice'),await evaluate('state.receivables.invoices.at(-1).id'),'receipt belongs to training invoice');
  await assertFocusedTarget('warehouse-project','warehouse-orders','[data-ws-action="new"]');
  await step('#page-warehouse-orders .ws-head .toolbar [data-ws-action="new"]',`click('[data-ws-action="new"]');`);
  await step('#wh-type',`set("#wh-type","issue");`);
  await step('#wh-to',`set("#wh-to","PRJ-002");`);
  await step('[data-wh-field="orderType"]',`set('[data-wh-field="orderType"]',"PRJ-SHP");set("#wh-reference","TUTORIAL-PROJECT");`);
  await step('#wh-from');
  await step('[data-line="0"][data-prop="item"]',`set('[data-line="0"][data-prop="qty"]',"1");`);
  await step('[data-ws-action="save"]',`click('[data-ws-action="save"]');`);
  await step('[data-ws-action="activate"]',`click('[data-ws-action="activate"]');`);
  await step('dynamic',`const el=document.querySelector(".ln-tutorial-target");el.checked=true;el.dispatchEvent(new Event("change",{bubbles:true}));`);
  await step('[data-ws-action="generate-advice"]',`click('[data-ws-action="generate-advice"]');`);
  await step('dynamic',`const el=document.querySelector(".ln-tutorial-target");el.checked=true;el.dispatchEvent(new Event("change",{bubbles:true}));`);
  await step('[data-ws-action="release-advice"]',`click('[data-ws-action="release-advice"]');`);
  await step('[data-wh-stage-action="pick"]',`click('[data-wh-stage-action="pick"]');`);
  await step('[data-wh-stage-action="shipment"]',`click('[data-wh-stage-action="shipment"]');`);
  await step('[data-ws-action="confirm-shipment"]',`click('[data-ws-action="confirm-shipment"]');`);
  await step('dynamic');
  assert.equal(await evaluate('lnTutorial.inspect().completed'),true,'warehouse flow finishes after shipment confirmation');
  assert.equal(await evaluate('state.workspace.warehouse.orders.find(o=>o.reference==="TUTORIAL-PROJECT").status'),'Shipped');
  await evaluate('lnTutorial.start("finance-types")');await sleep(100);
  await step('#finCategory');
  await step('[data-fin-action="save-type"]',`click('[data-fin-action="save-type"]');`);
  await step('[data-fin-action="save-defaults"]',`click('[data-fin-action="save-defaults"]');`);
  await step('#apTransactionType');
  assert.equal(await evaluate('lnTutorial.inspect().completed'),true,'type setup guide reaches the live invoice selector');
  await evaluate('lnTutorial.start("credit-note")');await sleep(100);
  await step('#finCreditSide');
  await step('[data-fin-action="register-credit"]',`set('#finCreditReason','Tutorial allowance');set('#finCreditNet','10');click('[data-fin-action="register-credit"]');`);
  await step('[data-fin-action="post-credit"]',`click('[data-fin-action="post-credit"]');`);
  await step('[data-fin-action="finalize-credit"]',`click('[data-fin-action="finalize-credit"]');`);
  await step('.ws-panel');
  assert.equal(await evaluate('lnTutorial.inspect().completed'),true,'credit guide requires real register, post and finalize actions');
  assert.equal(await evaluate('lnFinanceEngine.data().creditNotes.at(-1).status'),'Finalized');
  await evaluate('lnTutorial.start("integration")');await sleep(100);
  await step('.finance-guide');
  await step('[data-fin-action="map"]',`click('[data-fin-action="map"]');`);
  await step('[data-fin-action="post"]',`click('[data-fin-action="post"]');`);
  await step('[data-fin-action="finalize"]',`click('[data-fin-action="finalize"]');`);
  await step('.ws-panel');
  assert.equal(await evaluate('lnTutorial.inspect().completed'),true,'integration guide requires actual mapped, posted and finalized warehouse source');
  assert.equal(await evaluate('lnFinanceEngine.data().integrations.at(-1).status'),'Finalized');
  await evaluate('lnTutorial.start("finance-types");lnTutorial.next()');await sleep(80);
  assert.equal(await evaluate('lnTutorial.inspect().canAdvance'),false,'restarting setup requires a new save action');
  await evaluate('lnTutorial.exit()');
  await evaluate('lnTutorial.start("purchase-cost");document.querySelector("#newInvoice").click();lnTutorial.next();lnTutorial.back()');
  assert.equal(await evaluate('lnTutorial.inspect().target'),'#newInvoice','back returns to the previous instruction');
  await evaluate('lnTutorial.next()');
  assert.equal(await evaluate('lnTutorial.inspect().target'),'#invoiceType','next returns from the previous instruction');
  await evaluate('document.querySelector("#netAmount").dispatchEvent(new Event("input",{bubbles:true}));lnTutorial.exit()');
  await sleep(60);
  assert.equal(await evaluate('workspace.active()'),'start','exit returns to process selection');
  assert.equal(await evaluate('document.querySelectorAll(".ln-tutorial-target").length'),0,'exit clears the highlighted control');
  await evaluate('lnTutorial.start("customer-receipt")');
  assert.equal(await evaluate('lnTutorial.inspect().canAdvance'),false,'restarting requires a new sales invoice');
  await evaluate('lnTutorial.exit()');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS seven complete guided flows, action gates and restart baselines, supplier/customer settlements, project shipment, finance configuration, credit and integration lifecycles');
}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{socket?.close();browser.kill();await sleep(250);const resolved=path.resolve(profile);const tempRoot=path.resolve(os.tmpdir())+path.sep;if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-tutorial-qa-')){try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}});
