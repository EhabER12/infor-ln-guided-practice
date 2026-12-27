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
  const row=()=>evaluate(`(()=>{const r=document.querySelector('#page-transactions #wsTypeRow');return r?{code:r.querySelector('#wsTypeCode').value,description:r.cells[2].textContent,status:r.cells[3].textContent,message:r.cells[6].textContent,title:r.querySelector('[data-ws-action="open-bank"]').title}:null;})()`);
  const message=()=>evaluate('document.querySelector("#page-transactions .ws-type-message")?.textContent||""');
  const showBatch=id=>ui('()=>{workspace.go("transactions");action('+JSON.stringify('batch:'+id)+');}');
  const snapshot=()=>evaluate('JSON.stringify({batches:state.workspace.finance.batches,invoices:state.invoices,payments:state.payments,receipts:state.receivables.receipts,journals:lnFinanceEngine.data().journals})');
  const invoiceBatchLink=id=>JSON.stringify('#recentInvoiceBody [data-invoice-batch='+JSON.stringify(id)+']');

  await evaluate('workspace.go("transactions")');
  assert.equal(await row(),null,'new batch has no invented transaction type row');
  assert.equal(await evaluate('!!document.getElementById("wsTranType")||!!document.getElementById("wsManualDocumentNumber")'),false,'reference header excludes category and manual numbering');
  assert.equal(await evaluate('document.querySelectorAll("#page-transactions .ws-batch-group .ws-field").length'),14,'reference has seven rows in each header group');
  assert.equal(await evaluate('!!document.querySelector("#page-transactions .ws-batch-list, #page-transactions .ws-finalization-readiness, #page-transactions .ws-help-disclosure")'),false,'custom additions absent');
  const cashCode=await evaluate('lnFinanceUI.allowedTypes("Cash")[0].code');
  const purchaseCode=await evaluate('lnFinanceUI.allowedTypes("Purchase Invoices")[0].code');
  await shot('00-new-batch-1440');
  await ui('()=>{action("type");set("#wsTypeCode",'+JSON.stringify(purchaseCode)+');}');
  assert.equal((await row()).code,purchaseCode,'New Type derives category from configured code');
  assert.equal((await row()).description,await evaluate('lnFinanceEngine.data().types.find(t=>t.code==='+JSON.stringify(purchaseCode)+').description'));
  assert.match((await row()).title,/Purchase Invoice Entry/);
  assert.doesNotMatch((await row()).title,/Bank/);
  await ui('()=>{document.querySelector("#page-transactions .ln-code-cell").dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));set("#wsTypeCode",'+JSON.stringify(cashCode)+');}');
  assert.equal((await row()).code,cashCode,'empty type editing derives Cash category');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await shot('00b-cash-free-1920');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await ui('()=>{document.querySelector("#page-transactions .ln-code-cell").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}));set("#wsTypeCode",'+JSON.stringify(purchaseCode)+');}');
  assert.equal((await row()).code,purchaseCode);
  await ui('()=>action("open-bank")');
  assert.equal(await evaluate('workspace.active()'),'invoice');
  await evaluate("(()=>{newInvoice('BP-1001');document.getElementById('supplierInvoice').value='TRANSACTIONS-COST';document.getElementById('netAmount').value='5000';document.getElementById('taxCode').value='15';document.querySelector('#lineBody .line-account').value=accounts[0];document.querySelector('#lineBody .line-amount').value='5000';document.getElementById('invoiceForm').requestSubmit();})()");
  const invoice=await evaluate('state.invoices.at(-1)');
  assert.equal(invoice.external,'TRANSACTIONS-COST');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),invoice.id,'Save retains the just-saved document instead of an empty next number');
  assert.equal(await evaluate('document.getElementById("netAmount").value'),'5000.00');
  assert.equal(await evaluate('document.querySelector('+invoiceBatchLink(invoice.id)+').textContent.trim()'),invoice.registrationBatchId+' →','saved invoice exposes its exact financial batch');
  await evaluate('document.querySelector('+invoiceBatchLink(invoice.id)+').click()');
  assert.equal(await evaluate('workspace.active()'),'transactions','recent invoice batch link opens Transactions, not another invoice or run');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),invoice.registrationBatchId);
  assert.equal((await row()).code,invoice.typeCode);
  assert.equal((await row()).message,'Ready to finalize (if no error in background)');
  assert.equal(await evaluate('document.getElementById("wsTypeCode").disabled'),true,'entered configured code is locked');
  assert.equal(await evaluate('Array.from(document.querySelectorAll("#page-transactions h2")).some(node=>node.textContent.includes("Purchase Invoice Documents"))'),false,'no invented document table');
  await ui('()=>action("invoice-inquiry")');
  assert.equal(await evaluate('workspace.active()'),'inquiry','References offers invoice inquiry');
  await evaluate('document.getElementById("inquirySearch").value="unrelated filter";renderInquiry()');
  await showBatch(invoice.registrationBatchId);
  const beforeEntryReview=await snapshot();
  await ui('()=>action("open-bank")');
  assert.equal(await evaluate('workspace.active()'),'invoice','entered purchase batch opens its configured Purchase Invoice Entry session');
  assert.equal(await evaluate('selectedInquiry'),invoice.id,'stale inquiry filters cannot hide the linked invoice');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),invoice.id);
  assert.equal(await evaluate('document.getElementById("supplierInvoice").value'),invoice.external);
  assert.equal(await evaluate('document.getElementById("netAmount").disabled'),true,'saved document financial controls are readonly');
  await showBatch(invoice.registrationBatchId);
  await evaluate('document.querySelector("#wsTypeRow .ln-code-cell span").dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))');
  assert.equal(await evaluate('workspace.active()'),'invoice','double-clicking an entered locked transaction code opens its configured Entry');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),invoice.id);
  for(const tab of ['payment','details','summary','text','amounts'])await evaluate('document.querySelector('+JSON.stringify('[data-ap-header-tab="'+tab+'"]')+').click()');
  for(const tab of ['tax','schedule','transactions'])await evaluate('document.querySelector('+JSON.stringify('[data-purchase-line-tab="'+tab+'"]')+').click()');
  assert.equal(await evaluate('document.getElementById("apInvoiceStatus").value'),invoice.registrationStatus,'saved status remains authoritative after header and line-tab changes');
  assert.equal(await evaluate('document.getElementById("grossAmount").value'),'5750.00');
  assert.equal(await evaluate('document.querySelector("#lineBody .line-amount").disabled'),true,'line tab refresh cannot unlock saved distributions');
  await evaluate('document.getElementById("invoiceForm").requestSubmit()');
  assert.equal(await snapshot(),beforeEntryReview,'reviewing a pending invoice does not change accounting data');
  await showBatch(invoice.registrationBatchId);
  const beforeBrowse=await snapshot();
  await evaluate('workspace.refresh()');
  assert.equal(await snapshot(),beforeBrowse,'browsing existing batch preserves finance data');
  await shot('01-purchase-ready-1440');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await shot('02-purchase-ready-1920');

  // A current Cash batch remains a Cash batch even when invoice registration exists.
  await evaluate('lnWorkflow.openBankEntry({kind:"receipt",invoiceId:"SI-100001",amount:"10",reference:"TRANSACTIONS-RECEIPT"})');
  await ui('()=>action("add")');
  const cashBatch=await evaluate('state.workspace.finance.batches.at(-1).id');
  await showBatch(cashBatch);
  assert.equal((await row()).code,cashCode);
  assert.equal((await row()).description,await evaluate('lnFinanceEngine.data().types.find(t=>t.code==='+JSON.stringify(cashCode)+').description'));
  assert.match((await row()).title,/Bank Transactions/);
  await ui('()=>action("batch-lookup")');
  assert.equal(await evaluate('document.getElementById("wsBatchLookup").open'),true,'separate Financial Batches lookup opens');
  assert.equal(await evaluate('Array.from(document.querySelectorAll("#wsBatchLookup th")).some(cell=>/Invoice|Total/.test(cell.textContent))'),false,'lookup uses batch fields instead of invented invoice totals');
  await shot('03b-financial-batches-1920');
  await ui('()=>action("close-batches")');
  await shot('03-cash-ready-1920');
  await ui('()=>action("open-bank")');
  assert.equal(await evaluate('workspace.active()'),'batch-bank');
  assert.equal(await evaluate('document.getElementById("wsBankBatch").value'),cashBatch);

  // A legacy populated draft without a stored code is recoverable by an explicit user selection.
  await evaluate('delete state.workspace.finance.batches.find(b=>b.id==='+JSON.stringify(cashBatch)+').typeCode');
  await showBatch(cashBatch);
  assert.equal(await evaluate('document.getElementById("wsTypeCode").disabled'),false);
  assert.match(await message(),/Select and save.*Transaction Type/);
  await ui('()=>set("#wsTypeCode",'+JSON.stringify(cashCode)+')');
  assert.equal((await row()).message,'Ready to finalize (if no error in background)');

  await showBatch(invoice.registrationBatchId);
  await evaluate('(()=>{const original=lnFinanceEngine.data().types.find(t=>t.code===state.invoices.at(-1).typeCode);lnFinanceEngine.saveType({...original,code:"PX1",description:"Alternative purchase type"});lnFinanceEngine.data().defaults[0].typeCodes.push("PX1");delete state.workspace.finance.batches.find(b=>b.id===state.invoices.at(-1).registrationBatchId).typeCode;workspace.refresh();})()');
  await ui('()=>set("#wsTypeCode","PX1")');
  assert.equal(await evaluate('state.workspace.finance.batches.find(b=>b.id===state.invoices.at(-1).registrationBatchId).typeCode||""'),'','missing-code repair rejects a code that conflicts with source provenance before storing it');
  assert.equal(await evaluate('document.getElementById("wsTypeCode").disabled'),false,'rejected recovery does not lock user out');
  await ui('()=>set("#wsTypeCode",'+JSON.stringify(invoice.typeCode)+')');
  assert.equal((await row()).code,invoice.typeCode);
  await evaluate('state.workspace.finance.batches.find(b=>b.id===state.invoices.at(-1).registrationBatchId).typeCode="PX1";workspace.refresh()');
  assert.match(await message(),/original code/);
  assert.equal(await evaluate('document.getElementById("wsTypeCode").disabled'),false,'unambiguous original code can repair an existing stale code');
  await ui('()=>set("#wsTypeCode",'+JSON.stringify(invoice.typeCode)+')');
  assert.equal((await row()).message,'Ready to finalize (if no error in background)');
  const stable=await snapshot();
  await ui('()=>set("#wsTypeCode",'+JSON.stringify(cashCode)+')');
  assert.equal(await snapshot(),stable,'programmatic change on locked category cannot rewrite populated batch');
  assert.equal((await row()).code,invoice.typeCode);
  await evaluate('state.workspace.finance.profile.closedPeriods=[today().slice(0,7)];workspace.refresh()');
  assert.match(await message(),/closed/i);
  assert.doesNotMatch((await row()).message,/Ready for finalization/);
  await shot('04-period-blocked-1920');
  await evaluate('state.workspace.finance.profile.closedPeriods=[];state.invoices.at(-1).lines[0].amount-=100;workspace.refresh()');
  assert.match(await message(),/Unassigned/);
  await evaluate('state.invoices.at(-1).lines[0].amount+=100;window.qaJournal=lnFinanceEngine.data().journals.find(j=>j.sourceKey==="purchase-registration:"+state.invoices.at(-1).id);lnFinanceEngine.data().journals=lnFinanceEngine.data().journals.filter(j=>j!==qaJournal);workspace.refresh()');
  assert.match(await message(),/journal.*missing/i);
  await evaluate('lnFinanceEngine.data().journals.push(qaJournal);delete window.qaJournal;state.workspace.finance.profile.checksumsRequired=true;workspace.refresh()');
  assert.match(await message(),/Control amount/);
  await ui('()=>{set("#wsControlAmount","5750");action("save");}');
  assert.equal((await row()).message,'Ready to finalize (if no error in background)');
  await evaluate('window.qaAllowed=lnFinanceEngine.data().defaults[0].typeCodes.slice();lnFinanceEngine.data().defaults[0].typeCodes=qaAllowed.filter(code=>code!==state.invoices.at(-1).typeCode);workspace.refresh()');
  assert.match(await message(),/not authorize/i);
  assert.equal((await row()).code,invoice.typeCode,'historical code remains visible after defaults change');
  await evaluate('lnFinanceEngine.data().defaults[0].typeCodes=qaAllowed;delete window.qaAllowed;workspace.refresh()');

  const settlementBefore=await evaluate('JSON.stringify({payments:state.payments,receipts:state.receivables.receipts,assignments:state.assignments,outstanding:balance(state.invoices.at(-1)),bankJournals:lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Bank Transaction")})');
  await ui('()=>action("finalize")');
  assert.equal(await evaluate('document.getElementById("wsFinalizeDevice").open'),true,'direct Transactions finalization opens device selector');
  await ui('()=>action("cancel-finalize")');
  assert.equal(await evaluate('state.invoices.at(-1).registrationFinalized'),false);
  await ui('()=>{action("finalize");action("continue-finalize");action("close-report");}');
  assert.equal(await evaluate('state.invoices.at(-1).registrationFinalized'),true);
  assert.equal(await evaluate('JSON.stringify({payments:state.payments,receipts:state.receivables.receipts,assignments:state.assignments,outstanding:balance(state.invoices.at(-1)),bankJournals:lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Bank Transaction")})'),settlementBefore,'invoice finalization creates no payment or bank movement');
  assert.equal(await evaluate('document.getElementById("wsFinalizeStatus").value'),'Finalized Successfully');
  assert.equal(await evaluate('document.querySelector("#page-transactions [data-ws-action=finalize]").disabled'),true);
  assert.equal(await evaluate('document.getElementById("wsManualDocumentNumber")'),null);
  await shot('05-purchase-finalized-1920');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await shot('06-purchase-finalized-1440');
  const finalSnapshot=await snapshot();
  await ui('()=>action("open-bank")');
  assert.equal(await evaluate('workspace.active()'),'invoice','finalized purchase batch opens the same saved Entry in readonly mode');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),invoice.id);
  assert.equal(await snapshot(),finalSnapshot,'viewing finalized purchase batch does not rewrite headers or financial records');
  const previousTimeOrigin=await evaluate('performance.timeOrigin');
  await cdp('Page.reload',{ignoreCache:true});
  let reloadReady=false;
  for(let i=0;i<150&&!reloadReady;i++){
    try{
      reloadReady=await evaluate('performance.timeOrigin!=='+JSON.stringify(previousTimeOrigin)+'&&document.readyState==="complete"&&typeof state!=="undefined"&&Array.isArray(state.invoices)&&typeof workspace!=="undefined"&&!!window.lnFinanceEngine&&!!window.lnWorkflow');
    }catch(cause){
      if(!/Execution context|Cannot find context|Inspected target navigated/i.test(cause.message))throw cause;
    }
    if(!reloadReady)await sleep(100);
  }
  assert(reloadReady,'Application did not initialize in the new document after reload');
  assert.equal(await evaluate('state.invoices.find(i=>i.id==='+JSON.stringify(invoice.id)+').registrationFinalized'),true);
  assert.equal(await evaluate('!!document.querySelector('+invoiceBatchLink(invoice.id)+')'),true,'batch link survives reload');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),invoice.id,'saved document context restores from actual storage after reload');

  // Reproduce the reported electricity invoice: 4,000 net + VAT = 4,600.
  await evaluate("(()=>{workspace.go('invoice');newInvoice('BP-1001');document.getElementById('supplierInvoice').value='REPORTED-ELECTRICITY-4600';document.getElementById('invoiceReference').value='Electricity - administration';document.getElementById('netAmount').value='4000';document.getElementById('taxCode').value='15';document.querySelector('#lineBody .line-account').value=accounts[0];document.querySelector('#lineBody .line-dimension').value=dimensions.find(d=>d.startsWith('ADMIN'));document.querySelector('#lineBody .line-reference').value='Electricity ADMIN';document.querySelector('#lineBody .line-amount').value='4000';document.getElementById('invoiceForm').requestSubmit();})()");
  const reported=await evaluate('state.invoices.at(-1)');
  assert.equal(reported.total,460000);
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),reported.id);
  assert.equal(await evaluate('document.getElementById("grossAmount").value'),'4600.00');
  await shot('07-saved-entry-after-save-1440');
  await evaluate('document.getElementById("recentInvoiceBody").scrollIntoView({block:"center"})');
  await shot('07-recent-invoice-batch-link');
  await evaluate('document.querySelector('+invoiceBatchLink(reported.id)+').click()');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),reported.registrationBatchId);
  assert.equal(await evaluate('state.workspace.finance.batches.find(b=>b.id==='+JSON.stringify(reported.registrationBatchId)+').lines.some(l=>l.invoice==='+JSON.stringify(reported.id)+'&&l.amount===460000)'),true);
  await ui('()=>action("open-bank")');
  assert.equal(await evaluate('selectedInquiry'),reported.id);
  assert.equal(await evaluate('workspace.active()'),'invoice');
  assert.equal(await evaluate('document.getElementById("grossAmount").value'),'4600.00','saved Entry displays gross amount');
  assert.equal(await evaluate('document.querySelector("#lineBody .line-account").value'),reported.lines[0].account);
  assert.equal(await evaluate('document.querySelector("#lineBody .line-dimension").value'),reported.lines[0].dimension);
  await shot('08-saved-invoice-from-transactions');
  const reviewSnapshot=await snapshot();
  await evaluate('document.getElementById("invoiceForm").requestSubmit()');
  assert.equal(await snapshot(),reviewSnapshot,'saved view cannot duplicate or mutate accounting on submit');
  await evaluate('document.getElementById("newInvoice").click()');
  assert.equal(await evaluate('document.getElementById("netAmount").disabled'),false,'New unlocks the form');
  assert.equal(await evaluate('document.getElementById("netAmount").value'),'0.00');
  await evaluate("document.getElementById('invoiceSupplier').value='BP-1001';document.getElementById('supplierInvoice').value='SAME-BATCH-SECOND';document.getElementById('netAmount').value='1000';document.querySelector('#lineBody .line-account').value=accounts[0];document.querySelector('#lineBody .line-amount').value='1000';document.getElementById('invoiceForm').requestSubmit()");
  const second=await evaluate('state.invoices.at(-1)');
  assert.equal(second.registrationBatchId,reported.registrationBatchId,'New from saved Entry preserves the open purchase batch');
  assert.notEqual(second.id,reported.id);
  await evaluate('document.getElementById("purchaseDocumentLookupButton").click()');
  assert.equal(await evaluate('document.getElementById("purchaseDocumentLookup").open'),true);
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#purchaseDocumentLookupBody tr[data-entry-document]")).map(row=>row.dataset.entryDocument)'),[reported.id,second.id],'document Find is scoped to the selected batch');
  await shot('09-two-invoice-lookup-1440');
  await evaluate('document.querySelector('+JSON.stringify('#purchaseDocumentLookupBody button[data-entry-document="'+reported.id+'"]')+').click()');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),reported.id);
  await evaluate('document.querySelector("[data-entry-navigation=next]").click()');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),second.id);
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await shot('10-second-saved-entry-1920');
  await evaluate('document.querySelector('+invoiceBatchLink(reported.id)+').click()');
  await ui('()=>action("open-bank")');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),reported.id,'explicit Recent invoice batch link selects that invoice instead of a previously viewed same-batch document');
  await evaluate('document.querySelector("[data-entry-navigation=next]").click()');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),second.id);
  await evaluate('document.querySelector("[data-entry-navigation=previous]").click()');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),reported.id);
  await shot('11-electricity-saved-entry-1920');
  if(output){
    await evaluate('document.getElementById("distributionPanel").scrollIntoView({block:"center"})');
    await shot('11b-electricity-saved-distribution-1920');
    await evaluate('window.scrollTo(0,0)');
  }
  await evaluate('document.getElementById("invoiceBatchAction").click()');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),reported.registrationBatchId,'saved Entry returns to its exact originating batch');
  await showBatch(reported.registrationBatchId);
  await ui('()=>{set("#wsControlAmount","5750");action("save");action("finalize");action("continue-finalize");action("close-report");}');
  assert.equal(await evaluate('state.invoices.find(i=>i.id==='+JSON.stringify(reported.id)+').registrationFinalized'),true,'reported invoice can finalize from its exact batch');
  assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+JSON.stringify(reported.id)+'))'),460000,'finalizing the reported invoice does not settle it');
  await ui('()=>action("open-bank")');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),reported.id);
  assert.equal(await evaluate('document.getElementById("netAmount").disabled'),true);
  await shot('12-finalized-saved-entry-1920');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await shot('13-finalized-saved-entry-1440');
  // A fully consumed source and a now-disallowed type remain viewable as history.
  const sourceInvoice=await evaluate("(()=>{state.orders.push({id:'PO-SAVED-VIEW',supplier:'BP-1002',type:'po',description:'Fully invoiced historical source',net:100000,received:100000,date:today()});return lnWorkflow.registerPurchaseInvoice({type:'po',poId:'PO-SAVED-VIEW',supplier:'BP-1002',external:'SAVED-SOURCE-HISTORY',date:today(),due:datePlus(today(),30),net:100000,tax:15000,taxRate:15,total:115000,lines:[]});})()");
  await evaluate('lnFinanceEngine.data().defaults[0].typeCodes=lnFinanceEngine.data().defaults[0].typeCodes.filter(code=>code!=='+JSON.stringify(sourceInvoice.typeCode)+');lnFinanceUI.purchaseTypes()');
  const sourceSnapshot=await snapshot();
  await evaluate('lnWorkflow.openPurchaseEntry('+JSON.stringify(sourceInvoice.registrationBatchId)+')');
  assert.equal(await evaluate('document.getElementById("invoiceDocument").value'),sourceInvoice.id);
  assert.equal(await evaluate('document.getElementById("purchaseOrder").value'),'PO-SAVED-VIEW','fully consumed saved source is rehydrated without availability lookup');
  assert.equal(await evaluate('document.getElementById("apTransactionType").value'),sourceInvoice.typeCode,'historical configured code is retained when no longer allowed for new entry');
  assert.equal(await evaluate('document.getElementById("apTransactionType").disabled'),true);
  assert.equal(await evaluate('document.getElementById("grossAmount").value'),'1150.00');
  assert.equal(await snapshot(),sourceSnapshot,'rehydrating historical options does not rewrite financial records');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS Transactions: configured code/description; code-derived category switching; native header/grid structure; contextual Cash/Purchase entry; batch chooser; legacy code recovery; readonly entered types; canonical closed-period/balance/journal/checksum/authorization readiness; direct invoice finalization without bank/payment changes; finalized review and reload.');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  socket?.close();browser.kill();await sleep(250);
  const resolved=path.resolve(profile),tempRoot=path.resolve(os.tmpdir())+path.sep;
  if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-workflow-qa-')){
    try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
  }
});
