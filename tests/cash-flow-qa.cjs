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
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await sleep(250);
  for(let i=0;i<100&&!(await evaluate('typeof workspace!=="undefined"&&!!window.lnFinanceEngine&&!!window.lnWorkflow'));i++)await sleep(100);
  assert(await evaluate('typeof workspace!=="undefined"&&!!window.lnFinanceEngine&&!!window.lnWorkflow'),'Application did not initialize');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  const j=JSON.stringify;
  const snapshot=()=>evaluate('JSON.stringify({db:state.workspace.finance,invoices:state.invoices,payments:state.payments,receipts:state.receivables.receipts,journals:lnFinanceEngine.data().journals})');
  const showBatch=id=>ui('()=>{workspace.go("transactions");action('+j('batch:'+id)+');}');
  const key=async(key,shift=false)=>evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:'+j(key)+',ctrlKey:true,shiftKey:'+shift+',bubbles:true,cancelable:true}))');
  const addType=code=>ui('()=>{action("type");set(document.getElementById("wsNewTypeCode")?"#wsNewTypeCode":"#wsTypeCode",'+j(code)+');}');
  const openType=code=>evaluate('(()=>{const row=document.querySelector('+j('[data-transaction-code="'+code+'"]')+');row.querySelector("button[data-ws-action]").click();})()');
  const setBank=async({amount='1000',reference='CASH-NATIVE',party='BP-1001',invoice='PI-100001',type='payment'}={})=>{
    await ui('()=>{set("#wsBankType",'+j(type)+');set("#wsParty",'+j(party)+');'+(invoice?'set("#wsInvoice",'+j(invoice)+');':'')+'set("#wsBankAmount",'+j(amount)+');set("#wsBankReference",'+j(reference)+');}');
  };
  const cost=async(external,net=4000)=>{
    await ui('()=>{set("#invoiceSupplier","BP-1001");set("#supplierInvoice",'+j(external)+');set("#netAmount",'+j(String(net))+');set("#taxCode","15");set("#lineBody .line-account","610100 — Electricity Expense");set("#lineBody .line-dimension","ADMIN — Administration");set("#lineBody .line-amount",'+j(String(net))+');document.getElementById("invoiceForm").requestSubmit();}');
    return evaluate('state.invoices.at(-1)');
  };
  await evaluate('workspace.go("transactions")');
  await key('Insert');
  const cashBatch=await evaluate('document.getElementById("wsBatchNumber").value');
  await key('n');
  assert.equal(await evaluate('document.activeElement.id'),'wsTypeCode','Ctrl+N focuses the native type row');
  await ui('()=>action("type-lookup")');
  assert.match(await evaluate('document.querySelector(".ln-type-records").textContent'),/CSH.*Cash/s);
  await shot('00-cash-type-lookup-1440');
  await ui('()=>action("choose-type:CSH")');
  await key('y',true);
  assert.equal(await evaluate('workspace.active()'),'batch-bank');
  assert.equal(await evaluate('document.getElementById("wsBankDocumentType").value'),'CSH','bank document displays selected configured Cash code');
  assert.equal(await evaluate('!!document.querySelector("#page-batch-bank .page-head")'),false,'bank uses reference toolbar, no custom heading/buttons');
  await setBank();
  await shot('01-bank-editable-1440');
  await ui('()=>action("save-exit")');
  assert.equal(await evaluate('workspace.active()'),'transactions');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),cashBatch);
  assert.equal(await evaluate('document.getElementById("wsBatchStatus").value'),'Ready');
  assert.equal(await evaluate('document.querySelector(".ln-finalize").disabled'),false);
  assert.equal(await evaluate('(()=>{const r=document.querySelector(".ln-finalize").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<innerHeight})()'),true,'Finalize visible without scrolling at 1440');
  await shot('02-cash-ready-finalize-1440');
  await openType('CSH');
  const first=await evaluate('state.workspace.finance.batches.find(b=>b.id==='+j(cashBatch)+').lines[0]');
  await evaluate('document.querySelector("[data-bank-saved-row]").dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))');
  assert.equal(await evaluate('document.getElementById("wsBankAmount").value'),'1000.00');
  await ui('()=>{set("#wsBankAmount","1200");action("add");}');
  const edited=await evaluate('state.workspace.finance.batches.find(b=>b.id==='+j(cashBatch)+').lines[0]');
  assert.equal(edited.amount,120000);assert.equal(edited.id,first.id);assert.equal(edited.sourceKey,first.sourceKey);
  assert.equal(await evaluate('lnWorkflow.pendingForInvoice("ap","PI-100001")'),120000,'edit excludes old reservation');
  await ui('()=>action("transactions")');
  await key('n');
  assert.equal(await evaluate('document.querySelector(".ln-finalize").disabled'),true,'pending blank new type must be resolved before finalization');
  await ui('()=>set("#wsNewTypeCode","PIN")');
  assert.equal(await evaluate('document.querySelectorAll("[data-transaction-code]").length'),2,'Cash batch accepts separate PIN row');
  assert.equal(await evaluate('document.getElementById("wsBatchStatus").value'),'Free','unfinished additional type blocks batch readiness');
  await openType('PIN');
  assert.equal(await evaluate('workspace.active()'),'invoice');
  assert.equal(await evaluate('document.getElementById("apTransactionType").value'),'PIN');
  const mixedInvoice=await cost('MIXED-CASH-FIRST');
  assert.equal(mixedInvoice.registrationBatchId,cashBatch,'PIN invoice remains in selected Cash-primary batch');
  await evaluate('lnWorkflow.openInvoiceBatch('+j(mixedInvoice.id)+')');
  assert.equal(await evaluate('document.querySelectorAll("[data-transaction-code]").length'),2);
  assert.equal(await evaluate('document.getElementById("wsBatchStatus").value'),'Ready');
  await openType('PIN');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),mixedInvoice.id);
  await evaluate('lnWorkflow.openInvoiceBatch('+j(mixedInvoice.id)+')');
  // A second configured Cash type has separate bank documents, lines and numbering.
  await evaluate('(()=>{const original=lnFinanceEngine.data().types.find(type=>type.code==="CSH");lnFinanceEngine.saveType({...original,code:"CS2",description:"Second Cash type"});lnFinanceEngine.data().defaults[0].typeCodes.push("CS2");workspace.refresh();})()');
  await addType('CS2');await openType('CS2');
  assert.equal(await evaluate('document.getElementById("wsBankDocumentType").value'),'CS2');
  assert.notEqual(await evaluate('document.getElementById("wsBankDocument").value'),first.documentId,'each configured type has its own document');
  await setBank({amount:'20',reference:'CASH-SECOND-TYPE',party:'CU-1001',invoice:'SI-100001',type:'receipt'});
  await ui('()=>action("add")');
  await ui('()=>action("new-document")');
  const secondDocument=await evaluate('document.getElementById("wsBankDocument").value');
  await setBank({amount:'30',reference:'CASH-SECOND-DOC',party:'CU-1001',invoice:'SI-100001',type:'receipt'});
  await ui('()=>action("save-exit")');
  // An existing-line draft retains its update identity when another document is reviewed.
  await openType('CS2');
  const switchingLine=await evaluate('state.workspace.finance.batches.find(b=>b.id==='+j(cashBatch)+').lines.find(line=>line.documentId==='+j(secondDocument)+')');
  await evaluate('document.querySelector("[data-bank-saved-row]").dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))');
  await ui('()=>{set("#wsBankAmount","35");action("first-document");action("last-document");}');
  assert.equal(await evaluate('document.getElementById("wsBankDocument").value'),secondDocument);
  assert.equal(await evaluate('document.getElementById("wsBankAmount").value'),'35','returning to a document restores its saved-line edit draft');
  await ui('()=>{set("#wsBankAmount","30");action("save-exit");}');
  const switchedLines=await evaluate('state.workspace.finance.batches.find(b=>b.id==='+j(cashBatch)+').lines.filter(line=>line.documentId==='+j(secondDocument)+')');
  assert.equal(switchedLines.length,1,'saving restored edit updates the existing line without insertion');
  assert.equal(switchedLines[0].id,switchingLine.id);
  assert.equal(switchedLines[0].sourceKey,switchingLine.sourceKey);
  assert.equal(await evaluate('lnWorkflow.pendingForInvoice("ar","SI-100001")'),5000,'document switching does not reserve the edited receipt twice');
  await openType('CSH');
  assert.equal(await evaluate('document.getElementById("wsBankDocument").value'),first.documentId,'CSH entry does not switch to CS2 document');
  assert.equal(await evaluate('document.querySelectorAll("[data-bank-saved-row]").length'),1);
  const beforeBrowse=await snapshot();
  await evaluate('workspace.go("bank");workspace.go("bank")');
  assert.equal(await snapshot(),beforeBrowse,'repeated sidebar bank browsing creates no batch or document');
  await ui('()=>action("transactions")');
  await evaluate('state.workspace.finance.profile.checksumsRequired=true;workspace.refresh()');
  await ui('()=>action("finalize")');
  assert.equal(await evaluate('document.getElementById("wsFinalizeDevice").open'),false,'per-type checksum validation blocks entire batch');
  for(const [code,amount] of [['CSH','1200'],['PIN','4600'],['CS2','50']])await ui('()=>set('+j('[data-type-control="'+code+'"]')+','+j(amount)+')');
  await ui('()=>action("save")');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await shot('03-mixed-types-ready-1920');
  const beforeCancel=await snapshot();
  await ui('()=>action("finalize")');await shot('04-select-device-1920');
  await ui('()=>action("cancel-finalize")');assert.equal(await snapshot(),beforeCancel,'Cancel has no posting or numbering effects');
  await ui('()=>{action("finalize");action("continue-finalize");}');
  assert.equal(await evaluate('document.getElementById("wsAuditReport").open'),true,await evaluate('document.querySelector("#page-transactions [data-finance-error]").textContent'));
  await shot('05-mixed-finalization-report-1920');
  await ui('()=>action("close-report")');
  assert.equal(await evaluate('document.getElementById("wsFinalizeStatus").value'),'Finalized Successfully');
  assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+j(mixedInvoice.id)+'))'),460000,'registering invoice does not settle it');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Bank Transaction"&&j.sourceId==='+j(first.documentId)+').every(j=>j.typeCode==="CSH")'),true);
  assert.equal(await evaluate('lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Bank Transaction"&&j.sourceId==='+j(secondDocument)+').every(j=>j.typeCode==="CS2")'),true);
  const final=await snapshot();
  await openType('CSH');assert.equal(await evaluate('!!document.querySelector("[data-bank-draft-row]")'),false);
  assert.equal(await evaluate('document.querySelector("#page-batch-bank [data-ws-action=add]").disabled'),true);
  await shot('06-finalized-bank-review-1920');
  await cdp('Page.reload');await sleep(350);
  await evaluate('workspace.go("transactions")');await showBatch(cashBatch);assert.equal(await snapshot(),final,'reload preserves finalized source and settlement exactly');
  await openType('PIN');assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),mixedInvoice.id,'Cash-primary saved invoice remains reviewable after reload');
  // Purchase-primary mixed batch also routes Cash independently.
  await evaluate('state.workspace.finance.profile.checksumsRequired=false;lnWorkflow.openPurchaseEntry()');
  const purchaseFirst=await cost('MIXED-PURCHASE-FIRST',1000);
  await evaluate('lnWorkflow.openInvoiceBatch('+j(purchaseFirst.id)+')');
  await addType('CSH');await openType('CSH');
  await setBank({amount:'10',reference:'PURCHASE-FIRST-CASH'});await ui('()=>action("save-exit")');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),purchaseFirst.registrationBatchId);
  assert.equal(await evaluate('document.querySelectorAll("[data-transaction-code]").length'),2);
  await openType('PIN');assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),purchaseFirst.id);
  await evaluate('lnWorkflow.openInvoiceBatch('+j(purchaseFirst.id)+')');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await shot('07-purchase-primary-cash-ready-1440');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS native Cash flow: keyboard/type lookup, multi-type batch creation/routing, configured document codes, saved line edit and reservation identity, context-aware browsing, per-type checksum/atomic finalization/cancel, multiple Cash documents, saved purchase scope, reload and finalized review.');

}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  socket?.close();browser.kill();await sleep(250);
  const resolved=path.resolve(profile),tempRoot=path.resolve(os.tmpdir())+path.sep;
  if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-workflow-qa-')){
    try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
  }
});
