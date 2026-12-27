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
    const point=await evaluate(`(()=>{const e=Array.from(document.querySelectorAll(${j(selector)})).find(e=>e.getClientRects().length&&(!e.closest("details:not([open])")||e.tagName==="SUMMARY"));if(!e||e.disabled)throw Error('Unavailable '+${j(selector)});e.scrollIntoView({block:'center',inline:'center'});const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);if(!e.contains(hit))throw Error('Obstructed '+${j(selector)});return{x,y};})()`);
    await cdp('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  }
  const nav=id=>mouse('[data-ws-nav="'+id+'"]');
  const command=async name=>mouse('#page-'+await active()+' [data-ws-action="'+name+'"]');
  const set=(selector,value)=>evaluate(`(()=>{const e=Array.from(document.querySelectorAll(${j(selector)})).find(e=>e.getClientRects().length&&(!e.closest("details:not([open])")||e.tagName==="SUMMARY"));if(!e||e.disabled)throw Error('Unavailable '+${j(selector)});if(e.type==='checkbox')e.checked=${j(value)};else e.value=${j(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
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
  const readyExpression='document.readyState==="complete"&&typeof workspace!=="undefined"&&typeof workspace.active==="function"&&!!window.lnWorkflow&&!!window.lnFinanceEngine&&(()=>{const nav=document.querySelector("[data-ws-nav=transactions]");return !!nav&&!nav.disabled&&nav.getClientRects().length>0;})()';
  async function waitForReady(previousOrigin){
    const readyDeadline=Date.now()+45000;
    while(Date.now()<readyDeadline){
      try {
        const fresh=previousOrigin===undefined?'true':'performance.timeOrigin!=='+previousOrigin;
        if(await evaluate('('+readyExpression+')&&('+fresh+')')){
          await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
          return;
        }
      } catch(error) {
        if(!/context|navigat/i.test(error.message))throw error;
      }
      await sleep(100);
    }
    assert.fail('Application did not initialize with visible Transactions navigation within 45 seconds');
  }
  await waitForReady();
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
  assert.equal(await evaluate('document.getElementById("wsFinalizationCategory").value'),'','generic finalization includes purchase and cash batches');
  await mouse('[name="finalizationBatch"][value="'+cost.registrationBatchId+'"]');
  await shot('02-cost-dedicated-finalization');await finalize('finalize-selected',true);
  assert(await evaluate('state.invoices.find(i=>i.id==='+j(cost.id)+').registrationFinalized'));
  assert.equal(await evaluate('state.payments.length'),payments,'registration finalize does not pay supplier');
  assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+j(cost.id)+'))'),460000);
  await set('#wsFinalizationCategory','PurchaseInvoice');
  await set('#wsFinalizationSearch',cost.registrationBatchId);
  await nav('transactions');await command('new');await shot('03-new-cash-dropdown');await chooseCash();
  const value=label=>evaluate('document.querySelector('+j('.ln-inquiry-settlement [data-inquiry-field="'+label+'"] input')+').value');
  async function inquiry(expected){
    await nav('inquiry');
    if(!await evaluate('document.querySelector(".ln-inquiry-list").open'))await mouse('.ln-inquiry-list summary');
    await set('#inquirySearch',cost.id);
    for(const [label,text] of Object.entries(expected))assert.equal(await value(label),text,label);
  }
  await bankLine('payment','BP-1001',cost.id,'1000');
  const partialBatch=await evaluate('document.getElementById("wsBatchNumber").value');
  await inquiry({'Payment Status':'Unpaid','Invoice Amount':'4,600.00','Settled Amount':'0.00','Outstanding Balance':'4,600.00','Pending Settlement':'1,000.00'});
  assert.equal(await evaluate('document.querySelectorAll("#inquirySettlementBody [data-settlement-status=Pending]").length'),1);
  assert.match(await evaluate('document.getElementById("inquirySettlementBody").textContent'),/Pending.*1,000.00/s);
  await shot('00-inquiry-pending-partial');
  await mouse('[data-inquiry-tab="1"]');await set('#inquirySearch',cost.id);
  assert.equal(await evaluate('document.querySelector('+j('[data-inquiry-tab="1"]')+').getAttribute("aria-selected")'),'true','Payment tab survives refresh');
  await mouse('[data-settlement-batch="'+partialBatch+'"]');
  assert.equal(await active(),'transactions');assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),partialBatch);
  await nav('finalization');
  assert.equal(await evaluate('document.getElementById("wsFinalizationCategory").value'),'','saving bank clears stale purchase filter');
  assert.equal(await evaluate('document.getElementById("wsFinalizationSearch").value'),'','saving bank clears old invoice/batch search');
  assert.equal(await evaluate('document.querySelector("[name=finalizationBatch]:checked").value'),partialBatch);
  await finalize('finalize-selected',true);
  await inquiry({'Payment Status':'Partially paid','Settled Amount':'1,000.00','Outstanding Balance':'3,600.00','Pending Settlement':'0.00'});
  await set('#inquiryStatus','partial');assert.equal(await evaluate('document.querySelectorAll("#inquiryBody tr[data-inquiry-id]").length'),1);
  assert.equal(await evaluate('document.getElementById("inquiryPaid").textContent'),'1,000.00');assert.equal(await evaluate('document.getElementById("inquiryOutstanding").textContent'),'3,600.00');
  assert.equal(await evaluate('document.querySelectorAll("#inquirySettlementBody [data-settlement-status=Finalized]").length'),1);
  assert.match(await evaluate('document.getElementById("inquirySettlementBody").textContent'),/3,600.00/);
  await shot('01-inquiry-finalized-partial');
  if(output){
    await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await shot('01-inquiry-finalized-partial-1920');
    await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  }
  await nav('transactions');await command('new');await chooseCash();await bankLine('payment','BP-1001',cost.id,'3600');
  await nav('finalization');await finalize('finalize-selected');
  await nav('inquiry');await set('#inquiryStatus','paid');
  await inquiry({'Payment Status':'Paid','Settled Amount':'4,600.00','Outstanding Balance':'0.00','Pending Settlement':'0.00'});
  assert.equal(await evaluate('document.querySelectorAll("#inquirySettlementBody [data-settlement-status=Finalized]").length'),2);
  assert.equal(await evaluate('document.getElementById("inquiryPaid").textContent'),'4,600.00');assert.equal(await evaluate('document.getElementById("inquiryOutstanding").textContent'),'0.00');
  await mouse('[data-inquiry-tab="0"]');await shot('02-inquiry-paid');
  const before=await evaluate('JSON.stringify({payments:state.payments,journals:lnFinanceEngine.data().journals})');
  const previousOrigin=await evaluate('performance.timeOrigin');
  await cdp('Page.reload');await waitForReady(previousOrigin);
  await inquiry({'Payment Status':'Paid','Settled Amount':'4,600.00','Outstanding Balance':'0.00'});
  assert.equal(await evaluate('JSON.stringify({payments:state.payments,journals:lnFinanceEngine.data().journals})'),before);
  assert.equal(await evaluate('document.querySelectorAll("#inquirySettlementBody [data-settlement-status=Finalized]").length'),2);
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await shot('03-inquiry-paid-reload-1920');
  // Credit note totals and labels use settlement, while cash payment totals stay distinct.
  await nav('invoice');await mouse('#newInvoice');await set('#invoiceType','cost');await set('#invoiceSupplier','BP-1001');await set('#supplierInvoice','INQUIRY-CREDIT-SOURCE');
  await set('#netAmount','1000');await set('#taxCode','15');await set('#lineBody .line-account','610100 — Electricity Expense');await set('#lineBody .line-dimension','ADMIN — Administration');await set('#lineBody .line-amount','1000');await mouse('#page-invoice button[form="invoiceForm"]');
  const credited=await evaluate('state.invoices.find(i=>i.external==="INQUIRY-CREDIT-SOURCE")');assert(credited);
  await nav('finalization');await mouse('[name="finalizationBatch"][value="'+credited.registrationBatchId+'"]');await finalize('finalize-selected');
  await nav('finance-credits');await set('#finCreditInvoice',credited.id);await set('#finCreditReason','Inquiry credit projection');await set('#finCreditNet','200');await set('#finCreditTax','0');await set('#finCreditAccount','610100');await set('#finCreditDimension','ADMIN');await mouse('[data-fin-action="register-credit"]');
  await nav('inquiry');if(!await evaluate('document.querySelector(".ln-inquiry-list").open'))await mouse('.ln-inquiry-list summary');await set('#inquiryStatus','all');await set('#inquirySearch',credited.id);
  assert.equal(await value('Payment Status'),'Unpaid');assert.equal(await value('Pending Settlement'),'200.00');assert.equal(await value('Outstanding Balance'),'1,150.00');
  await nav('finance-credits');await mouse('[data-fin-action="post-credit"]');await mouse('[data-fin-action="finalize-credit"]');
  await nav('inquiry');await set('#inquirySearch',credited.id);await set('#inquiryStatus','partial');
  assert.equal(await value('Payment Status'),'Partially paid');assert.equal(await value('Settled Amount'),'200.00');assert.equal(await value('Outstanding Balance'),'950.00');
  assert.equal(await evaluate('document.getElementById("inquiryPaid").textContent'),'200.00');assert.equal(await evaluate('document.getElementById("inquiryOutstanding").textContent'),'950.00');
  assert.equal(await evaluate('paymentSum('+j(credited.id)+')'),0,'supplier credit reduces settlement without becoming a bank payment');
  assert.match(await evaluate('document.getElementById("inquirySettlementBody").textContent'),/Supplier credit note.*Finalized.*200.00.*950.00/s);
  const downloadFolder=path.join(profile,'downloads');fs.mkdirSync(downloadFolder);
  await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder});await mouse('#exportInvoices');
  const csvFile=path.join(downloadFolder,'practice-invoices.csv');
  for(let attempt=0;attempt<50&&!fs.existsSync(csvFile);attempt++)await sleep(100);
  assert(fs.existsSync(csvFile),'filtered invoice CSV downloaded');
  const csv=fs.readFileSync(csvFile,'utf8');assert.match(csv,/Settled SAR/);assert(csv.includes('"200.00","950.00","partial"'),'CSV agrees with settled credit and outstanding balance');
  await shot('04-inquiry-credit-note-settlement');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS Inquiry settlement: actual Cost form and registration finalization; pending1000 keeps4600balance; finalized1000 gives3600Partially paid; finalized3600 gives0Paid; pending/finalized document rows and batch link; tab persistence, filters, aggregate totals and reload without duplicates; form-created supplier credit note pending/post/finalize, credit-aware labels/totals and CSV.');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  socket?.close();browser.kill();await sleep(250);
  const resolved=path.resolve(profile),tempRoot=path.resolve(os.tmpdir())+path.sep;
  if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-workflow-qa-')){
    try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
  }
});
