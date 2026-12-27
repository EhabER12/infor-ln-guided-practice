/* End-to-end workflow checks. Run with Node 22+ and Chrome installed. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawn} = require('node:child_process');

const entry = path.resolve(__dirname, '..', 'index.html');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ln-workflow-qa-'));
const executable = process.env.CHROME_PATH || path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe');
const output = process.env.LN_QA_SCREENSHOTS;
if (output) fs.mkdirSync(path.resolve(output), {recursive: true});
const browser = spawn(executable, [
  '--headless=new', '--disable-gpu', '--remote-debugging-port=0', '--no-first-run',
  '--no-default-browser-check', '--user-data-dir=' + profile, '--window-size=1440,960',
  pathToFileURL(entry).href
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
    tab = tabs.find(candidate => candidate.type === 'page' && candidate.url === pathToFileURL(entry).href);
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
      const action = name => click('[data-ws-action='+JSON.stringify(name)+']');
      return (${expression})();
    })()`);
  }
  async function shot(name) {
    if (!output) return;
    await sleep(80);
    const capture = await cdp('Page.captureScreenshot', {format: 'png'});
    fs.writeFileSync(path.join(path.resolve(output), name + '.png'), Buffer.from(capture.data, 'base64'));
  }
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await sleep(250);
  await cdp('Emulation.setDeviceMetricsOverride', {width:1440,height:960,deviceScaleFactor:1,mobile:false});

  const beforeBrowse=await evaluate('JSON.stringify({invoices:state.invoices.length,batches:state.workspace.finance?.batches.length||0,run:state.workspace.finance?.nextFinalizationRun||1})');
  await evaluate('workspace.go("finalization")');
  assert.equal(await evaluate('JSON.stringify({invoices:state.invoices.length,batches:state.workspace.finance?.batches.length||0,run:state.workspace.finance?.nextFinalizationRun||1})'),beforeBrowse,'browsing finalization creates no records');
  assert.equal(await evaluate('document.getElementById("page-finalization").querySelector("h1").textContent'),'Finalization Run Number');
  assert.equal(await evaluate('document.getElementById("page-finalization").querySelector("[data-ws-action=finalize-selected]").disabled'),true,'empty page cannot finalize');
  await shot('00-finalization-empty');

  await evaluate("(()=>{workspace.go('invoice');newInvoice('BP-1001');document.getElementById('supplierInvoice').value='FINALIZATION-UI-COST';document.getElementById('netAmount').value='5000';document.getElementById('taxCode').value='15';document.querySelector('#lineBody .line-account').value=accounts[0];document.querySelector('#lineBody .line-amount').value='5000';document.getElementById('invoiceForm').requestSubmit();})()");
  const invoice=await evaluate('state.invoices.at(-1)');
  assert.equal(invoice.external,'FINALIZATION-UI-COST','actual invoice form registered');
  assert.equal(await evaluate('document.getElementById("invoiceBatchAction").hidden'),false,'saved invoice exposes batch shortcut');
  await evaluate('document.getElementById("invoiceBatchAction").click()');
  assert.equal(await evaluate('workspace.active()'),'transactions','saved Entry returns to its exact batch');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),invoice.registrationBatchId);
  await evaluate('lnWorkflow.openFinalization({invoiceId:'+JSON.stringify(invoice.id)+'})');
  assert.equal(await evaluate('document.querySelector("[name=finalizationBatch]:checked").value'),invoice.registrationBatchId);
  assert.equal(await evaluate('document.getElementById("wsFinalizeRunNumber").value'),'Not assigned');
  await shot('01-invoice-batch-ready');
  const before=await evaluate('JSON.stringify({payments:state.payments,receipts:state.receivables.receipts,journals:lnFinanceEngine.data().journals,batches:state.workspace.finance.batches,run:state.workspace.finance.nextFinalizationRun})');
  await ui("()=>action('finalize-selected')");
  assert.equal(await evaluate('document.getElementById("wsFinalizeDevice").open'),true);
  await shot('02-select-device');
  await ui("()=>action('cancel-finalize')");
  assert.equal(await evaluate('JSON.stringify({payments:state.payments,receipts:state.receivables.receipts,journals:lnFinanceEngine.data().journals,batches:state.workspace.finance.batches,run:state.workspace.finance.nextFinalizationRun})'),before,'Cancel changes no financial state');

  await ui("()=>action('finalize-selected')");
  await evaluate('state.workspace.finance.profile.closedPeriods=[today().slice(0,7)]');
  await ui("()=>action('continue-finalize')");
  assert.equal(await evaluate('state.invoices.at(-1).registrationFinalized'),false,'Continue revalidates changed period');
  assert.match(await evaluate('document.querySelector("#page-finalization [data-finance-error]").textContent'),/closed/i);
  await evaluate('state.workspace.finance.profile.closedPeriods=[];workspace.go("finalization")');
  await evaluate('window.qaJournal=lnFinanceEngine.data().journals.find(j=>j.sourceKey==="purchase-registration:"+state.invoices.at(-1).id);lnFinanceEngine.data().journals=lnFinanceEngine.data().journals.filter(j=>j!==window.qaJournal);workspace.go("finalization")');
  assert.equal(await evaluate('document.querySelector("#page-finalization [data-ws-action=finalize-selected]").disabled'),true,'missing journal fails closed');
  assert.match(await evaluate('document.querySelector(".ws-finalization-readiness").textContent'),/journal.*missing/i);
  await evaluate('lnFinanceEngine.data().journals.push(window.qaJournal);delete window.qaJournal;state.invoices.at(-1).lines[0].amount-=100;workspace.go("finalization")');
  assert.equal(await evaluate('document.querySelector("#page-finalization [data-ws-action=finalize-selected]").disabled'),true,'unbalanced distribution fails closed');
  assert.match(await evaluate('document.querySelector(".ws-finalization-readiness").textContent'),/Unassigned/);
  await shot('03-unbalanced-blocked');
  await evaluate('state.invoices.at(-1).lines[0].amount+=100;workspace.go("transactions");workspace.go("finalization")');
  assert.equal(await evaluate('document.querySelectorAll("#wsFinalizeDevice").length'),1,'one device dialog across retained pages');
  assert.equal(await evaluate('document.querySelectorAll("#wsAuditReport").length'),1,'one report dialog across retained pages');
  const settlementBefore=await evaluate('({payments:state.payments.length,receipts:state.receivables.receipts.length,assignments:state.assignments.length,outstanding:balance(state.invoices.at(-1)),bankJournals:lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Bank Transaction").length})');
  await ui("()=>{action('finalize-selected');action('continue-finalize');}");
  assert.equal(await evaluate('document.getElementById("wsAuditReport").open'),true);
  await shot('04-finalization-report');
  await ui("()=>action('close-report')");
  const finalized=await evaluate('state.invoices.at(-1)');
  assert(finalized.registrationFinalized);assert.match(finalized.registrationRun,/^FR-/);
  assert.deepEqual(await evaluate('({payments:state.payments.length,receipts:state.receivables.receipts.length,assignments:state.assignments.length,outstanding:balance(state.invoices.at(-1)),bankJournals:lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Bank Transaction").length})'),settlementBefore,'registration finalization creates no payment or cash movement');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==="purchase-registration:"+state.invoices.at(-1).id).status'),'Finalized');
  assert.equal(await evaluate('document.querySelector("#page-finalization [data-ws-action=finalize-selected]").disabled'),true,'finalized batch cannot run twice');
  await shot('05-invoice-batch-finalized');
  await evaluate('selectedInquiry=state.invoices.at(-1).id;renderInquiry();workspace.go("inquiry")');
  await evaluate('document.querySelector("[data-finalize-invoice]").click()');
  assert.equal(await evaluate('document.getElementById("wsFinalizeRunNumber").value'),finalized.registrationRun,'Inquiry reopens the exact finalized batch');

  await evaluate('lnFinanceEngine.saveProfile({requirePurchaseApproval:true})');
  const po=await evaluate("lnWorkflow.registerPurchaseInvoice({type:'po',poId:'PO-1001',supplier:'BP-1002',external:'FINALIZATION-UI-PO',date:today(),due:datePlus(today(),30),net:10000,tax:1500,taxRate:15,total:11500,lines:[]})");
  assert.equal(po.registrationStatus,'Matched');
  await evaluate('lnWorkflow.openFinalization({invoiceId:'+JSON.stringify(po.id)+'})');
  await ui("()=>{action('finalize-selected');action('continue-finalize');action('close-report');}");
  const firstRun=await evaluate('state.invoices.at(-1).registrationRun');
  await ui('()=>{workspace.go("ap-inquiry");action('+JSON.stringify('approve:'+po.id)+');}');
  const approved=await evaluate('state.invoices.at(-1)');assert(approved.approvalBatchId);
  await evaluate('lnWorkflow.openFinalization({invoiceId:'+JSON.stringify(po.id)+'})');
  assert.equal(await evaluate('document.querySelector("[name=finalizationBatch]:checked").value'),approved.approvalBatchId,'shortcut prefers pending approval batch');
  await ui("()=>{action('finalize-selected');action('continue-finalize');action('close-report');}");
  assert.equal(await evaluate('state.invoices.at(-1).registrationRun'),firstRun,'approval preserves original registration run');
  const approvalRun=await evaluate('state.invoices.at(-1).approvalRun');assert(approvalRun&&approvalRun!==firstRun);
  assert.equal(await evaluate('state.invoices.at(-1).approvalFinalized'),true);
  await evaluate('lnWorkflow.openPurchaseEntry('+JSON.stringify(po.registrationBatchId)+')');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),po.id,'registration batch opens its saved invoice after approval');
  await evaluate('document.getElementById("invoiceBatchAction").click()');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),po.registrationBatchId,'saved entry returns to originating registration batch even when approval batch exists');
  const batchCount=await evaluate('state.workspace.finance.batches.length');
  await evaluate('lnWorkflow.openFinalization({invoiceId:state.invoices.find(i=>!i.registrationBatchId).id})');
  assert.equal(await evaluate('state.workspace.finance.batches.length'),batchCount,'historical invoice creates no replacement batch');
  assert.equal(await evaluate('document.querySelector("[name=finalizationBatch]:checked")===null'),true,'historical context selects no unrelated batch');
  assert.equal(await evaluate('document.querySelector("#page-finalization [data-ws-action=finalize-selected]").disabled'),true);
  await evaluate('lnWorkflow.openFinalization({invoiceId:'+JSON.stringify(po.id)+'})');
  await cdp('Page.reload',{ignoreCache:true});await sleep(350);
  assert.equal(await evaluate('state.invoices.find(i=>i.id==='+JSON.stringify(po.id)+').approvalRun'),approvalRun,'approval and registration identity persist');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS finalization page: zero browsing side effects; real cost form and inquiry shortcuts; cancel/revalidation; missing-journal and balance guards; no payment/cash mutation; exact approval/registration runs; legacy context; single dialogs; reload.');
}
main().catch(error => {console.error(error); process.exitCode = 1;}).finally(async () => {
  socket?.close();
  browser.kill();
  await sleep(250);
  const resolved = path.resolve(profile);
  const tempRoot = path.resolve(os.tmpdir()) + path.sep;
  if (resolved.startsWith(tempRoot) && path.basename(resolved).startsWith('ln-workflow-qa-')) {
    try {fs.rmSync(resolved, {recursive: true, force: true, maxRetries: 3, retryDelay: 100});} catch {}
  }
});
