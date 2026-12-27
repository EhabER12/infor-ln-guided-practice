/* End-to-end workflow checks. Run with Node 22+ and Chrome installed. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawn} = require('node:child_process');

const entry = path.resolve(__dirname, '..', 'index.html');
const entryURL = process.env.LN_QA_URL || pathToFileURL(entry).href;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ln-workflow-qa-'));
const executable = process.env.CHROME_PATH || path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe');
const output = process.env.LN_QA_SCREENSHOTS;
if (output) fs.mkdirSync(path.resolve(output), {recursive: true});
const browser = spawn(executable, [
  '--headless=new', '--disable-gpu', '--remote-debugging-port=0', '--no-first-run',
  '--no-default-browser-check', '--user-data-dir=' + profile, '--window-size=1440,960',
  entryURL
], {windowsHide: true, stdio: 'ignore'});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let socket;

async function main() {
  let launchError;
  browser.on('error', error => {launchError = error;});
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 80 && !fs.existsSync(portFile); i++) {
    if (launchError) throw launchError;
    await sleep(150);
  }
  assert(fs.existsSync(portFile), 'Chrome debugging endpoint did not start');
  const port = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
  let tab;
  for (let i = 0; i < 40 && !tab; i++) {
    const tabs = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
    tab = tabs.find(candidate => candidate.type === 'page' && candidate.url === entryURL);
    if (!tab) await sleep(100);
  }
  assert(tab, 'Training page did not open');
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, {once: true});
    socket.addEventListener('error', reject, {once: true});
  });
  let serial = 0;
  const waiting = new Map();
  const errors = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    if (waiting.has(message.id)) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    }
  });
  async function cdp(method, params = {}) {
    const id = ++serial;
    const result = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {waiting.delete(id); reject(new Error('CDP timeout: ' + method));}, 12000);
      waiting.set(id, message => {clearTimeout(timeout); resolve(message);});
    });
    socket.send(JSON.stringify({id, method, params}));
    const response = await result;
    if (response.error) throw new Error(JSON.stringify(response.error));
    return response.result;
  }
  async function evaluate(expression) {
    const result = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  async function ui(expression) {
    return evaluate(`(() => {
      const page = () => document.querySelector('main > section:not([hidden])');
      const click = selector => {const element=page().querySelector(selector); if(!element||element.disabled)throw Error('Unavailable '+selector);element.click();};
      const set = (selector,value) => {const element=page().querySelector(selector);if(!element)throw Error('Missing '+selector);if(element.type==='checkbox')element.checked=value;else element.value=value;element.dispatchEvent(new Event('change',{bubbles:true}));};
      const action = name => {if(name.startsWith('batch:')){click('[data-ws-action="batch-lookup"]');const filter=page().querySelector('#wsHideFinalizedBatches');filter.checked=false;filter.dispatchEvent(new Event('change',{bubbles:true}));}click('[data-ws-action='+JSON.stringify(name)+']');};
      return (${expression})();
    })()`);
  }
  async function shot(name) {
    if (!output) return;
    for(let i=0;i<70&&await evaluate('!document.getElementById("toast").classList.contains("hidden")');i++)await sleep(100);
    await sleep(80);
    const capture = await cdp('Page.captureScreenshot', {format: 'png'});
    fs.writeFileSync(path.join(path.resolve(output), name + '.png'), Buffer.from(capture.data, 'base64'));
  }
  const j=JSON.stringify;
  const active=()=>evaluate('workspace.active()');
  async function mouse(selector){
    const point=await evaluate(`(()=>{const e=Array.from(document.querySelectorAll(${j(selector)})).find(e=>e.getClientRects().length&&!e.closest("details:not([open])"));if(!e||e.disabled)throw Error('Unavailable '+${j(selector)});e.scrollIntoView({block:'center',inline:'center'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);if(!e.contains(hit))throw Error('Obstructed '+${j(selector)});return{x,y};})()`);
    await cdp('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  }
  const nav=id=>mouse('[data-ws-nav="'+id+'"]');
  const command=async name=>mouse('#page-'+await active()+' [data-ws-action="'+name+'"]');
  const set=(selector,value)=>evaluate(`(()=>{const e=Array.from(document.querySelectorAll(${j(selector)})).find(e=>e.getClientRects().length&&!e.closest("details:not([open])"));if(!e||e.disabled)throw Error('Unavailable '+${j(selector)});if(e.type==='checkbox')e.checked=${j(value)};else e.value=${j(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  async function chooseCash(){
    assert.equal(await evaluate('document.querySelector("#wsTypeDraft select").tagName'),'SELECT');
    assert.match(await evaluate('document.querySelector("#wsTypeDraft select").textContent'),/CSH.*Cash/);
    // Open the visible native dropdown with an actual mouse event, then commit its option.
    await mouse('#wsTypeDraft select');
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await set('#wsTypeDraft select','CSH');
    await mouse('#wsTypeRow [data-ws-action="open-bank"]');
    assert.equal(await active(),'batch-bank');
  }
  async function finalize(commandName='finalize',cancel=false){
    await command(commandName);assert(await evaluate('document.getElementById("wsFinalizeDevice").open'));
    if(cancel){const before=await evaluate('JSON.stringify(state)');await command('cancel-finalize');assert.equal(await evaluate('JSON.stringify(state)'),before);await command(commandName);}
    await command('continue-finalize');assert(await evaluate('document.getElementById("wsAuditReport").open'),await evaluate('document.querySelector("#page-"+workspace.active()+" [data-finance-error]")?.textContent'));
    await command('close-report');
  }
  async function bankLine(type,party,invoice,amount){
    await set('#wsBankType',type);await set('#wsParty',party);
    assert(await evaluate('Array.from(document.getElementById("wsInvoice").options).some(o=>o.value==='+j(invoice)+')'),'new posted source offered in Bank');
    await set('#wsInvoice',invoice);await set('#wsBankAmount',amount);await set('#wsBankReference','FORM-JOURNEY-'+invoice);
    await shot(type==='payment'?'04-new-cost-payment':'09-posted-sales-receipt');
    await command('save-exit');assert.equal(await active(),'transactions');
  }
  await cdp('Runtime.enable');await cdp('Page.enable');
  const readyExpression='document.readyState==="complete"&&typeof workspace!=="undefined"&&typeof workspace.active==="function"&&!!window.lnWorkflow&&!!window.lnFinanceEngine&&!!window.lnTutorial&&(()=>{const nav=document.querySelector("[data-ws-nav=transactions]");return !!nav&&!nav.disabled&&nav.getClientRects().length>0;})()';
  const readyDeadline=Date.now()+45000;
  let ready=false;
  while(Date.now()<readyDeadline){
    if(await evaluate(readyExpression)){ready=true;break;}
    await sleep(100);
  }
  assert(ready,'Application did not initialize with visible Transactions navigation within 45 seconds');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await nav('transactions');
  await shot('00-empty-batch-visible-entry');
  const empty=await evaluate('document.getElementById("wsBatchNumber").value');
  assert(await evaluate('Array.from(document.querySelectorAll("[data-type-filter]")).every(e=>e.placeholder.startsWith("Filter"))'));
  await set('[data-type-filter="1"]','Cash');
  assert.equal(await evaluate('state.workspace.finance.batches.find(b=>b.id==='+j(empty)+').transactionTypes.length'),0,'filters never create data');
  await nav('batch-bank');assert.equal(await active(),'transactions');
  assert.equal(await evaluate('document.activeElement.id'),'wsTypeCode');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),empty);
  await chooseCash();await shot('01-cash-entry-without-shortcut');
  // Create a new cost invoice through the actual Purchase Invoice form.
  await nav('invoice');await mouse('#newInvoice');
  await set('#invoiceType','cost');await set('#invoiceSupplier','BP-1001');await set('#supplierInvoice','FORM-JOURNEY-ELECTRICITY');
  await set('#netAmount','4000');await set('#taxCode','15');
  await set('#lineBody .line-account','610100 — Electricity Expense');await set('#lineBody .line-dimension','ADMIN — Administration');await set('#lineBody .line-amount','4000');
  await mouse('#page-invoice button[form="invoiceForm"]');
  const cost=await evaluate('state.invoices.find(i=>i.external==="FORM-JOURNEY-ELECTRICITY")');assert(cost,'real Cost Invoice form saved');assert.equal(cost.total,460000);
  const payments=await evaluate('state.payments.length');
  await nav('finalization');
  await mouse('[name="finalizationBatch"][value="'+cost.registrationBatchId+'"]');
  await shot('02-cost-dedicated-finalization');await finalize('finalize-selected',true);
  assert(await evaluate('state.invoices.find(i=>i.id==='+j(cost.id)+').registrationFinalized'));
  assert.equal(await evaluate('state.payments.length'),payments,'registration finalize does not pay supplier');
  assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+j(cost.id)+'))'),460000);
  await nav('transactions');await command('new');await shot('03-new-cash-dropdown');await chooseCash();
  await bankLine('payment','BP-1001',cost.id,'4600');
  assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+j(cost.id)+'))'),460000,'saved payment remains pending');
  await finalize('finalize',true);
  assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+j(cost.id)+'))'),0);
  await shot('05-cost-payment-finalized');
  // Manual Sales form, Confirm, Compose, Original print, and only then Post.
  await nav('sales');await command('new');await set('#wsSalesSoldTo','CU-1001');await set('#wsSalesReference','FORM-JOURNEY-SALES');await command('save');await command('line');
  await set('[data-sales-desc]','Form journey service');await set('[data-sales-net]','2000');await set('[data-sales-tax]','15');await command('save');await command('confirm');await command('create');
  const manual=await evaluate('state.workspace.finance.sales.find(d=>d.reference==="FORM-JOURNEY-SALES")');assert(manual);
  await set('#wsPrint',false);await set('#wsPost',false);await command('process');
  assert.equal(await evaluate('state.workspace.finance.sales.find(d=>d.id==='+j(manual.id)+').status'),'Ready to Print');
  assert.equal(await evaluate('state.receivables.invoices.some(i=>i.manualId==='+j(manual.id)+')'),false);
  await shot('06-sales-composed-not-receivable');
  const billing=await evaluate('document.getElementById("wsBillingID").value');
  await set('#wsPrint',true);await set('#wsPost',false);await set('#wsPrintType','Original');await command('process');
  await mouse('.ws-billing-output[open] button');
  const number=await evaluate('state.workspace.finance.sales.find(d=>d.id==='+j(manual.id)+').finalInvoice');assert(number);
  assert.equal(await evaluate('state.receivables.invoices.some(i=>i.manualId==='+j(manual.id)+')'),false,'Original print alone creates no AR open item');
  // Check actual Receipt dropdown before Post, not only the AR state.
  await nav('transactions');await command('new');await chooseCash();await set('#wsBankType','receipt');await set('#wsParty','CU-1001');
  assert.equal(await evaluate('Array.from(document.getElementById("wsInvoice").options).some(o=>o.value==='+j(number)+')'),false,'printed unposted invoice excluded from Bank Receipt');
  await nav('billing');await command('open:'+billing);await set('#wsPost',true);await command('process');
  const sales=await evaluate('state.receivables.invoices.find(i=>i.manualId==='+j(manual.id)+')');assert(sales);assert.equal(sales.id,number);assert.equal(sales.total,230000);assert(sales.typeCode);
  const financial=await evaluate('lnWorkflow.salesFinancialState('+j(sales.id)+')');
  assert(financial.batchId,'Post creates a financial batch for sales');
  assert.equal(financial.status,'Ready');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+j('sales-invoice:'+sales.id)+').status'),'Posted','Post does not finalize GL');
  assert.equal(await evaluate('lnFinanceEngine.ledgerHistory().some(j=>j.sourceKey==='+j('sales-invoice:'+sales.id)+')'),false,'Batch Processing keeps pending sales out of finalized ledger history');
  await shot('07-sales-posted');
  await nav('transactions');await command('new');await chooseCash();
  await bankLine('receipt','CU-1001',sales.id,'1000');
  const receiptBatch=await evaluate('document.getElementById("wsBatchNumber").value');
  assert.equal(await evaluate('arBalance(state.receivables.invoices.find(i=>i.id==='+j(sales.id)+'))'),230000,'saved receipt remains pending');
  assert.equal(await evaluate('lnWorkflow.pendingForInvoice("ar",'+j(sales.id)+')'),100000,'receipt can be entered against Posted AR before invoice GL finalization');
  const settlementBefore=await evaluate('JSON.stringify({receipts:state.receivables.receipts,payments:state.payments,bank:state.workspace.finance.journal})');
  await nav('finalization');
  await mouse('[name="finalizationBatch"][value="'+financial.batchId+'"]');
  await shot('08-sales-financial-batch-ready');
  await finalize('finalize-selected',true);
  assert.equal(await evaluate('lnWorkflow.salesFinancialState('+j(sales.id)+').status'),'Finalized');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+j('sales-invoice:'+sales.id)+').status'),'Finalized');
  assert.equal(await evaluate('state.workspace.finance.billing.find(b=>b.id==='+j(billing)+').status'),'Posted','financial finalization retains operational Posted status');
  assert.equal(await evaluate('JSON.stringify({receipts:state.receivables.receipts,payments:state.payments,bank:state.workspace.finance.journal})'),settlementBefore,'sales financial finalization moves no cash and records no receipt');
  assert.equal(await evaluate('arBalance(state.receivables.invoices.find(i=>i.id==='+j(sales.id)+'))'),230000);
  await evaluate('lnWorkflow.openReview("ar",'+j(sales.id)+')');
  await shot('08b-sales-inquiry-pending');
  const inquiry=await evaluate('document.getElementById("page-ar-inquiry").textContent');
  assert.match(inquiry,/Posted/);assert.match(inquiry,/Finalized/);assert(inquiry.includes(financial.batchId));
  await evaluate('workspace.go("transactions")');
  await ui('()=>action('+j('batch:'+receiptBatch)+')');
  await finalize();assert.equal(await evaluate('arBalance(state.receivables.invoices.find(i=>i.id==='+j(sales.id)+'))'),130000);
  await evaluate('lnWorkflow.openReview("ar",'+j(sales.id)+')');
  assert.match(await evaluate('document.getElementById("page-ar-inquiry").textContent'),/Partially paid/);
  await shot('09b-sales-inquiry-partially-paid');
  await nav('transactions');await command('new');await chooseCash();
  await bankLine('receipt','CU-1001',sales.id,'1300');await finalize();
  assert.equal(await evaluate('arBalance(state.receivables.invoices.find(i=>i.id==='+j(sales.id)+'))'),0);
  await evaluate('lnWorkflow.openReview("ar",'+j(sales.id)+')');
  assert.match(await evaluate('document.getElementById("page-ar-inquiry").textContent'),/Paid/);
  await shot('10b-sales-inquiry-paid');
  await evaluate('lnWorkflow.openSalesBatch('+j(sales.id)+')');
  assert.equal(await evaluate('document.querySelector("#page-transactions [data-ws-action=finalize]").disabled'),true,'already finalized sales batch cannot finalize twice');
  await shot('10-receipt-finalized');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await shot('11-finalized-transactions-1920');
  const final=await evaluate('JSON.stringify({payments:state.payments,receipts:state.receivables.receipts,journals:lnFinanceEngine.data().journals})');
  await cdp('Page.reload');await sleep(350);
  assert.equal(await evaluate('JSON.stringify({payments:state.payments,receipts:state.receivables.receipts,journals:lnFinanceEngine.data().journals})'),final,'reload preserves settlement exactly once');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS mouse-driven invoice-bank journeys: Cost form and separate payment; Manual Sales Confirm→Compose→Original→Post creates AR and nonfinalized GL; posted AR bank eligibility; separate invoice financial batch Finalize without cash; independent partial/full receipt Finalize; inquiry statuses; cancel, idempotency and reload.');

}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  socket?.close();browser.kill();await sleep(250);
  const resolved=path.resolve(profile),tempRoot=path.resolve(os.tmpdir())+path.sep;
  if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-workflow-qa-')){
    try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
  }
});
