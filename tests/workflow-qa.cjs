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
      const action = name => {if(name.startsWith('batch:')){click('[data-ws-action="batch-lookup"]');const filter=page().querySelector('#wsHideFinalizedBatches');filter.checked=false;filter.dispatchEvent(new Event('change',{bubbles:true}));}click('[data-ws-action='+JSON.stringify(name)+']');};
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
  assert.equal(await evaluate("typeof window.lnWorkflow?.openBankEntry"), 'function', 'Canonical workflow API');

  // Direct bank navigation must not dispatch the last purchase-invoice batch.
  await evaluate('window.lnWorkflow.openPurchaseEntry()');
  assert.equal(await evaluate('workspace.active()'),'invoice');
  await evaluate("document.querySelector('[data-ws-nav=\"batch-bank\"]').click()");
  assert.equal(await evaluate('workspace.active()'),'transactions','bank navigation asks for a Cash transaction type without inventing a bank batch');
  assert.equal(await evaluate("!!document.getElementById('wsBankBatch')"),false,'no purchase batch rendered as a bank document');
  await evaluate("window.lnWorkflow.openBankEntry({kind:'receipt',invoiceId:'SI-100001'})");
  const bankNavigationBatch=await evaluate("document.getElementById('wsBankBatch').value");
  await evaluate('window.lnWorkflow.openPurchaseEntry()');
  const purchaseNavigationBatch=await evaluate('state.workspace.finance.batches.at(-1).id');
  await evaluate("document.querySelector('[data-ws-nav=\"batch-bank\"]').click()");
  assert.equal(await evaluate('workspace.active()'),'transactions','bank browsing respects the current Purchase context');
  assert.equal(await evaluate('state.workspace.finance.batches.at(-1).id'),purchaseNavigationBatch,'browsing does not create another Cash batch');
  await ui('()=>{workspace.go("transactions");action('+JSON.stringify('batch:'+purchaseNavigationBatch)+');action("open-bank");}');
  assert.equal(await evaluate('workspace.active()'),'invoice','explicit Purchase Invoice transaction entry still opens its correct session');

  const arCount = await evaluate('state.receivables.invoices.length');
  async function finalize({cancelFirst=false,file=false}={}) {
    await ui("()=>{workspace.go('transactions');action('finalize');}");
    assert.equal(await evaluate("document.getElementById('wsFinalizeDevice').open"),true,'Finalize opens device selector');
    if(cancelFirst){
      const before=await evaluate('state.receivables.receipts.length+state.payments.length+state.assignments.length');
      await ui("()=>action('cancel-finalize')");
      assert.equal(await evaluate('state.receivables.receipts.length+state.payments.length+state.assignments.length'),before,'cancel finalization has no settlement');
      await ui("()=>action('finalize')");
    }
    if(file)await ui("()=>set('#wsFinalizeOutput','File')");
    await shot('46-finalize-device');
    await ui("()=>action('continue-finalize')");
    assert.equal(await evaluate("document.getElementById('wsAuditReport').open"),true,'finalized audit report');
    await shot('47-finalization-report');
    await ui("()=>action('close-report')");
  }
  async function bankEntry({kind,invoiceId='',amount='',reference='REPEATED-REFERENCE',party=''}) {
    await evaluate('window.lnWorkflow.openBankEntry('+JSON.stringify({kind,invoiceId,amount,reference,party})+')');
    assert.equal(await evaluate('workspace.active()'),'batch-bank');
  }
  const financeError=()=>evaluate("document.querySelector('#page-'+workspace.active()+' [data-finance-error]')?.textContent||''");

  // Header -> confirmed lines -> composition -> draft -> original -> receivable.
  await ui("()=>{workspace.go('sales');action('new');set('#wsSalesSoldTo','CU-1001');action('save');action('line');set('[data-sales-desc]','Workflow QA service');set('[data-sales-net]','5000');set('[data-sales-tax]','0');action('save');action('confirm');action('create');set('#wsPrint',false);set('#wsPost',false);action('process');}");
  assert.equal(await evaluate('state.receivables.invoices.length'),arCount,'Compose creates no receivable');
  assert.equal(await evaluate('state.workspace.finance.sales[0].lines[0].status'),'Ready to Print');
  await shot('43-composed-invoice');
  await ui("()=>{set('#wsPrint',true);set('#wsPost',false);set('#wsPrintType','Draft');action('process');}");
  assert.equal(await evaluate('state.receivables.invoices.length'),arCount,'Draft creates no receivable');
  // Some print modes display a report, which can be dismissed through the normal dialog close button.
  await evaluate("document.querySelector('.ws-billing-output[open] button')?.click()");
  await ui("()=>{set('#wsPrint',true);set('#wsPost',false);set('#wsPrintType','Original');action('process');}");
  await evaluate("document.querySelector('.ws-billing-output[open] button')?.click()");
  assert.equal(await evaluate('state.receivables.invoices.length'),arCount,'Original reserves a number without posting');
  assert.equal(await evaluate('state.workspace.finance.sales[0].lines[0].status'),'Printed');
  const printedNumber=await evaluate('state.workspace.finance.sales[0].lines[0].finalInvoice');
  assert(printedNumber,'Original allocates final invoice number');
  await cdp('Page.reload');await sleep(250);await ui("()=>workspace.go('billing')");
  assert.equal(await evaluate('state.workspace.finance.sales[0].lines[0].finalInvoice'),printedNumber,'printed number persists');
  await ui("()=>{set('#wsPost',true);action('process');}");
  const invoiceId=await evaluate('state.receivables.invoices.at(-1).id');
  assert.equal(invoiceId,printedNumber,'Post retains printed number');
  assert.equal(await evaluate('state.receivables.invoices.at(-1).total'),500000);
  const salesJournal=await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+JSON.stringify('sales-invoice:'+invoiceId)+')');
  assert.equal(salesJournal.status,'Posted','sales Post creates a nonfinalized GL document');
  assert.deepEqual(salesJournal.lines.map(l=>[l.account,l.debit,l.credit]),[['110200',500000,0],['400100',0,500000]],'sales posts customer control against sales revenue');
  const salesFinancial=await evaluate('lnWorkflow.salesFinancialState('+JSON.stringify(invoiceId)+')');
  assert(salesFinancial.batchId,'sales posting has a financial batch');
  assert.equal(salesFinancial.status,'Ready');
  await evaluate('lnWorkflow.openSalesBatch('+JSON.stringify(invoiceId)+')');
  await finalize({cancelFirst:true});
  assert.equal(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+JSON.stringify('sales-invoice:'+invoiceId)+').status'),'Finalized');
  assert.equal(await evaluate('arBalance(state.receivables.invoices.at(-1))'),500000,'invoice GL finalization does not collect customer balance');
  await shot('44-posted-invoice');

  // Saved bank rows reserve, but do not settle, an invoice. References can repeat.
  await bankEntry({kind:'receipt',invoiceId,amount:'3000'});
  assert.equal(await evaluate("document.getElementById('wsBankDocument').value===document.getElementById('wsBankBatch').value"),false,'bank document differs from Batch');
  await ui("()=>action('add')");
  assert.equal(await financeError(),'');
  const firstBankBatch=await evaluate('state.workspace.finance.batches.at(-1).id');
  assert.equal(await evaluate('arBalance(state.receivables.invoices.at(-1))'),500000,'saved receipt is pending');
  assert.equal(await evaluate('window.lnWorkflow.pendingForInvoice("ar",'+JSON.stringify(invoiceId)+')'),300000);
  assert.equal(await evaluate('lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Bank Transaction").length'),0,'bank draft reserves without GL posting');
  await shot('45-saved-bank-lines');
  await bankEntry({kind:'receipt',invoiceId,amount:'2500'});await ui("()=>action('add')");
  assert.match(await financeError(),/balance|reserved|exceed/i,'cross-batch reservation prevents over-allocation');
  await ui("()=>{set('#wsBankAmount','2000');action('add');}");
  assert.equal(await financeError(),'','same reference allowed in second batch');
  const secondBankBatch=await evaluate('state.workspace.finance.batches.at(-1).id');
  await ui('()=>{workspace.go("transactions");action('+JSON.stringify('batch:'+firstBankBatch)+');}');
  await finalize({cancelFirst:true});
  assert.equal(await evaluate('arBalance(state.receivables.invoices.at(-1))'),200000,'3000 receipt settles5000 invoice to2000');
  const postedReceipt=await evaluate('state.receivables.receipts.at(-1)');
  const receiptJournal=await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+JSON.stringify('bank:'+postedReceipt.sourceKey)+')');
  assert.equal(receiptJournal.status,'Finalized');
  assert.deepEqual(receiptJournal.lines.map(l=>[l.account,l.debit,l.credit]),[['111000',300000,0],['110200',0,300000]],'receipt debits bank and clears customer control');
  assert(postedReceipt.documentId&&postedReceipt.lineId&&postedReceipt.finalizationRun&&postedReceipt.sourceKey,'receipt trace identifiers');
  await ui('()=>action('+JSON.stringify('batch:'+secondBankBatch)+')');await finalize();
  assert.equal(await evaluate('arBalance(state.receivables.invoices.at(-1))'),0,'second receipt completes settlement');
  const receiptCount=await evaluate('state.receivables.receipts.length');
  await cdp('Page.reload');await sleep(250);await ui("()=>workspace.go('transactions')");
  assert.equal(await evaluate('state.receivables.receipts.length'),receiptCount,'reload never duplicates posting');

  // Registration and payment are distinct. A hold blocks payment and checksums are conditional.
  const supplierPaymentCount=await evaluate('state.payments.length');
  await evaluate("window.lnWorkflow.registerPurchaseInvoice({type:'cost',supplier:'BP-1001',external:'WORKFLOW-QA',date:today(),due:datePlus(today(),30),reference:'',net:500000,taxRate:0,tax:0,total:500000,lines:[{account:accounts[0],dimension:dimensions[0],amount:500000}]})");
  const purchaseId=await evaluate('state.invoices.at(-1).id');
  assert.equal(await evaluate('state.invoices.at(-1).registrationStatus'),'Transactions Entered');
  assert.equal(await evaluate('state.payments.length'),supplierPaymentCount,'registration is not payment');
  const costJournal=await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+JSON.stringify('purchase-registration:'+purchaseId)+')');
  assert.equal(costJournal.status,'Posted','cost registration creates nonfinalized GL');
  assert.deepEqual(costJournal.lines.map(l=>[l.account,l.debit,l.credit]),[['610100',500000,0],['210100',0,500000]],'cost invoice debits expense and credits supplier control');
  const purchaseRegistrationBatch=await evaluate('state.invoices.at(-1).registrationBatchId');
  await ui('()=>{workspace.go("transactions");action('+JSON.stringify('batch:'+purchaseRegistrationBatch)+');}');await finalize();
  assert.equal(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+JSON.stringify('purchase-registration:'+purchaseId)+').status'),'Finalized','financial batch finalizes the registration journal');
  await evaluate('state.invoices.at(-1).holdReason="QA HOLD"');
  assert.equal(await evaluate('window.lnWorkflow.invoicePaymentEligibility('+JSON.stringify(purchaseId)+').allowed'),false);
  await evaluate('state.invoices.at(-1).holdReason=""');
  await bankEntry({kind:'payment',invoiceId:purchaseId,amount:'1000',reference:''});
  await ui("()=>action('add')");assert.equal(await financeError(),'','bank reference is optional');
  await evaluate('state.workspace.finance.profile.checksumsRequired=true');
  await ui("()=>{workspace.go('transactions');set('#wsControlAmount','0');action('save');action('finalize');}");
  assert.match(await financeError(),/control|total/i,'zero checksum still validates when required');
  await ui("()=>{set('#wsControlAmount','1000');action('save');}");await finalize();
  assert.equal(await evaluate('balance(state.invoices.at(-1))'),400000);
  await evaluate('state.workspace.finance.profile.checksumsRequired=false');

  // Existing supplier credit assignment is staged and creates no new bank movement.
  const assignedBefore=await evaluate('state.assignments.length');
  const paymentsBefore=await evaluate('state.payments.length');
  const supplierInvoice=await evaluate("state.invoices.find(i=>i.supplier==='BP-1003')?.id");
  let assignmentInvoice=supplierInvoice;
  if(!assignmentInvoice){
    await evaluate("window.lnWorkflow.registerPurchaseInvoice({type:'cost',supplier:'BP-1003',external:'ASSIGN-QA',date:today(),due:datePlus(today(),30),net:100000,tax:0,total:100000,lines:[{account:accounts[0],amount:100000}]})");
    assignmentInvoice=await evaluate('state.invoices.at(-1).id');
  }
  await evaluate('window.lnWorkflow.stageAssignment({side:"ap",creditId:state.payments.find(p=>p.type==="advance"&&p.supplier==="BP-1003").id,invoiceId:'+JSON.stringify(assignmentInvoice)+',amountCents:50000,date:today()})');
  assert.equal(await evaluate('state.assignments.length'),assignedBefore,'assignment is pending until finalized');
  await finalize();
  assert.equal(await evaluate('state.assignments.length'),assignedBefore+1);
  assert.equal(await evaluate('state.payments.length'),paymentsBefore,'assignment creates no new bank payment');
  const assignmentJournal=await evaluate('lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Advance Assignment").at(-1)');
  assert.deepEqual(assignmentJournal.lines.map(l=>[l.account,l.debit,l.credit]),[['210100',50000,0],['130100',0,50000]],'supplier advance assignment clears AP and advance without bank GL');
  const assignmentBatches=await evaluate('state.workspace.finance.batches.length');
  const invalidAssignment=await evaluate("(()=>{try{window.lnWorkflow.stageAssignment({side:'invalid',creditId:'missing',invoiceId:'missing',amountCents:100,date:today()});return false;}catch{return true;}})()");
  assert.equal(invalidAssignment,true,'unknown assignment side rejected');
  const missingCredit=await evaluate("(()=>{try{window.lnWorkflow.stageAssignment({side:'ar',creditId:'missing',invoiceId:state.receivables.invoices[0].id,amountCents:100,date:today()});return false;}catch{return true;}})()");
  assert.equal(missingCredit,true);
  assert.equal(await evaluate('state.workspace.finance.batches.length'),assignmentBatches,'invalid assignment leaves no batch');
  assert.equal(await evaluate('JSON.parse(localStorage.getItem("invoicePaymentPractice.v1")).workspace.finance.batches.length'),assignmentBatches,'invalid assignment leaves no persisted batch');

  // Credit receipts and assignment must not increase bank cash twice.
  const downloadFolder=path.join(profile,'downloads');fs.mkdirSync(downloadFolder,{recursive:true});
  await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder});
  await bankEntry({kind:'advanceReceipt',party:'CU-1001',amount:'200'});await ui("()=>action('add')");await finalize({file:true});
  let reports=[];
  for(let attempt=0;attempt<30;attempt++){reports=fs.readdirSync(downloadFolder).filter(name=>name.endsWith('.html'));if(reports.length)break;await sleep(100);}
  assert.equal(reports.length,1,'File output produces a local HTML audit report');
  assert.match(fs.readFileSync(path.join(downloadFolder,reports[0]),'utf8'),/Audit List/);
  const creditId=await evaluate('state.workspace.finance.credits.at(-1).id');
  const cashReceipts=await evaluate('state.receivables.receipts.filter(r=>!r.sourceCredit).reduce((s,r)=>s+(r.bankAmount??r.amount),0)');
  const legacyInvoiceId=await evaluate('state.receivables.invoices.find(i=>!i.manualId).id');
  const legacyBalance=await evaluate('arBalance(state.receivables.invoices.find(i=>i.id==='+JSON.stringify(legacyInvoiceId)+'))');
  await evaluate('window.lnWorkflow.stageAssignment({side:"ar",creditId:'+JSON.stringify(creditId)+',invoiceId:'+JSON.stringify(legacyInvoiceId)+',amountCents:20000,date:today()})');
  assert.equal(await evaluate('state.workspace.finance.credits.at(-1).assigned'),0);
  await finalize();
  assert.equal(await evaluate('state.workspace.finance.credits.at(-1).assigned'),20000);
  assert.equal(await evaluate('arBalance(state.receivables.invoices.find(i=>i.id==='+JSON.stringify(legacyInvoiceId)+'))'),legacyBalance-20000);
  assert.equal(await evaluate('state.receivables.receipts.filter(r=>!r.sourceCredit).reduce((s,r)=>s+(r.bankAmount??r.amount),0)'),cashReceipts,'assignment adds no bank receipt');

  // Revalidate holds/closed periods at Continue, not only while saving a row.
  await bankEntry({kind:'payment',invoiceId:purchaseId,amount:'4000'});await ui("()=>action('add')");
  await ui("()=>{workspace.go('transactions');action('finalize');}");
  const paymentBeforeHold=await evaluate('state.payments.length');
  await evaluate('state.invoices.find(i=>i.id==='+JSON.stringify(purchaseId)+').holdReason="HOLD AFTER SAVE"');
  await ui("()=>action('continue-finalize')");
  assert.equal(await evaluate('state.payments.length'),paymentBeforeHold,'late hold prevents atomic finalization');
  assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+JSON.stringify(purchaseId)+'))'),400000);
  await evaluate('state.invoices.find(i=>i.id==='+JSON.stringify(purchaseId)+').holdReason=""');
  await evaluate('state.workspace.finance.profile.closedPeriods=[today().slice(0,7)]');
  await ui("()=>action('finalize')");assert.match(await financeError(),/period|closed/i);
  await evaluate('state.workspace.finance.profile.closedPeriods=[]');
  const pendingBankBatch=await evaluate('state.workspace.finance.batches.at(-1).id');
  const pendingRegistrations=await evaluate('state.workspace.finance.batches.filter(b=>b.type==="PurchaseInvoice"&&b.lines.length&&b.status!=="Finalized").map(b=>b.id)');
  for(const id of pendingRegistrations){await ui('()=>action('+JSON.stringify('batch:'+id)+')');await finalize();}
  await ui('()=>action('+JSON.stringify('batch:'+pendingBankBatch)+')');
  await evaluate('lnFinanceEngine.savePeriod({period:today().slice(0,7),module:"GLD",status:"Closed"})');
  const journalsBeforeClosed=await evaluate('lnFinanceEngine.data().journals.length');
  await ui("()=>{action('finalize');action('continue-finalize');}");
  assert.equal(await evaluate('state.payments.length'),paymentBeforeHold,'GLD closure also prevents subledger settlement');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.length'),journalsBeforeClosed,'failed financial preflight creates no partial journal');
  await evaluate('lnFinanceEngine.savePeriod({period:today().slice(0,7),module:"GLD",status:"Open"})');await finalize();
  assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+JSON.stringify(purchaseId)+'))'),0);

  // Default tolerance is zero; a user cannot turn a payment difference into arbitrary settlement.
  await bankEntry({kind:'receipt',invoiceId:legacyInvoiceId,amount:'100'});
  await ui("()=>{action('bank-deductions');set('#wsDeduction-difference','10');action('add');}");
  assert.match(await financeError(),/difference|tolerance/i);
  await ui("()=>set('#wsDeduction-difference','0')");
  await ui("()=>action('add')");assert.equal(await financeError(),'');await finalize();

  // Each authorized settlement adjustment uses its configured GL account.
  await evaluate('Object.assign(state.workspace.finance.profile,{paymentDifferenceLimit:10000,paymentDifferencePercent:100,discountLimit:10000,surchargeLimit:10000,commissionLimit:10000});state.receivables.customers.find(c=>c.code==="CU-1001").factored=true');
  await bankEntry({kind:'receipt',invoiceId:legacyInvoiceId,amount:'10'});
  await ui("()=>{action('bank-deductions');set('#wsDeduction-discount','2');set('#wsDeduction-difference','1');set('#wsDeduction-commission','3');set('#wsDeduction-surcharge','4');action('add');}");
  assert.equal(await financeError(),'');await finalize();
  const adjustedJournal=await evaluate('lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Bank Transaction").at(-1)');
  assert.deepEqual(adjustedJournal.lines.map(l=>[l.account,l.debit,l.credit]),[['111000',1000,0],['110200',0,1200],['710100',200,0],['710300',100,0],['710400',300,0],['710200',0,400]],'discount, difference, commission and surcharge have separate balanced ledger lines');

  // Old entry points delegate without directly creating settlement records.
  const oldPaymentCount=await evaluate('state.payments.length');
  await evaluate("openPayment('PI-100001')");
  assert.equal(await evaluate('workspace.active()'),'batch-bank');
  assert.equal(await evaluate('state.payments.length'),oldPaymentCount);
  await evaluate("workspace.go('bank')");
  assert.equal(await evaluate('workspace.active()'),'batch-bank','legacy route aliases canonical entry');

  // Several documents in one financial batch keep their own bank and immutable row IDs.
  await bankEntry({kind:'receipt',invoiceId:legacyInvoiceId,amount:'10'});await ui("()=>action('add')");
  const multiBatch=await evaluate('state.workspace.finance.batches.at(-1).id');
  const firstDocument=await evaluate('state.workspace.finance.batches.at(-1).documents[0].id');
  assert.equal(await evaluate("document.getElementById('wsBank').disabled"),true,'saved document bank cannot silently change');
  await ui("()=>{set('#wsBankType','receipt');set('#wsParty','CU-1001');}");
  await ui('()=>{set("#wsInvoice",'+JSON.stringify(legacyInvoiceId)+');set("#wsBankAmount","7");set("#wsBankReference","UNSAVED-DOCUMENT-DRAFT");}');
  await ui("()=>{action('new-document');set('#wsBankType','receipt');set('#wsParty','CU-1001');}");
  await ui('()=>{set("#wsInvoice",'+JSON.stringify(legacyInvoiceId)+');set("#wsBankAmount","20");action("add");}');
  const secondDocument=await evaluate('state.workspace.finance.batches.at(-1).documents.at(-1).id');
  assert.notEqual(firstDocument,secondDocument);
  assert.equal(await evaluate('state.workspace.finance.batches.at(-1).documents.length'),2);
  assert.equal(await evaluate('new Set(state.workspace.finance.batches.at(-1).lines.map(l=>l.sourceKey)).size'),2);
  await ui('()=>set("#wsSelectBankDocument",'+JSON.stringify(firstDocument)+')');
  assert.equal(await evaluate("document.getElementById('wsBankDocument').value"),firstDocument);
  assert.equal(await evaluate("document.getElementById('wsBankAmount').value"),'7','switching bank documents preserves unsaved amount');
  assert.equal(await evaluate("document.getElementById('wsBankReference').value"),'UNSAVED-DOCUMENT-DRAFT','switching bank documents preserves unsaved reference');
  assert.equal(await evaluate("document.getElementById('wsBankType').value"),'receipt');
  assert.equal(await evaluate("document.getElementById('wsInvoice').value"),legacyInvoiceId);
  assert.equal(await evaluate('state.workspace.finance.batches.at(-1).lines.length'),2,'draft cache does not post or save another row');
  await ui("()=>action('first-line')");
  assert.equal(await evaluate("document.querySelector('#page-batch-bank [data-bank-select]:checked').dataset.bankSelect"),await evaluate('state.workspace.finance.batches.at(-1).lines[0].id'),'first line selects current document row');
  await ui('()=>set("#wsSelectBankDocument",'+JSON.stringify(secondDocument)+')');
  assert.equal(await evaluate("document.querySelector('#page-batch-bank [data-ws-action=\"delete-selected\"]').disabled"),true,'switching documents clears invisible row selection');
  await ui("()=>action('last-line')");
  await evaluate("(()=>{const filter=document.querySelector('#page-batch-bank [data-bank-filter=\"7\"]');filter.value='NO-MATCH';filter.dispatchEvent(new Event('input',{bubbles:true}));})()");
  assert.equal(await evaluate("document.querySelector('#page-batch-bank [data-bank-saved-row]').hidden"),true,'invoice column filter uses actual column after selection columns');
  await evaluate("(()=>{const filter=document.querySelector('#page-batch-bank [data-bank-filter=\"7\"]');filter.value='';filter.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await ui("()=>{set('#wsBankType','receipt');set('#wsParty','CU-1001');}");
  await ui('()=>{set("#wsInvoice",'+JSON.stringify(legacyInvoiceId)+');set("#wsBankAmount","5");action("add");action("last-line");action("delete-selected");}');
  assert.equal(await evaluate('state.workspace.finance.batches.at(-1).lines.length'),2,'delete selected line removes only current document row');
  assert.equal(await evaluate('state.workspace.finance.batches.at(-1).nextLine'),4,'deleting does not reuse saved source line numbers');
  await ui("()=>action('bank-deductions')");
  assert.equal(await evaluate("document.querySelectorAll('#wsBankDeductionsPane tbody tr').length"),2,'deductions show current document row plus draft only');
  await ui("()=>action('bank-lines')");
  await finalize();
  assert.equal(await evaluate('state.receivables.receipts.filter(r=>r.batch==='+JSON.stringify(multiBatch)+').length'),2);

  // The actual purchase form delegates registration, retaining Hold Reason and no cash entry.
  const beforeFormPayments=await evaluate('state.payments.length');
  const beforeFormInvoices=await evaluate('state.invoices.length');
  await evaluate("(()=>{workspace.go('invoice');newInvoice('BP-1001');document.getElementById('supplierInvoice').value='FORM-BRIDGE-QA';document.getElementById('netAmount').value='100';document.getElementById('taxCode').value='0';document.querySelector('#lineBody .line-account').value=accounts[0];document.querySelector('#lineBody .line-amount').value='100';document.getElementById('apHoldReason').value='Form Hold';postInvoice(new Event('submit',{cancelable:true}));})()");
  assert.equal(await evaluate('state.invoices.length'),beforeFormInvoices+1,'purchase form reaches canonical registration');
  assert.equal(await evaluate('state.invoices.at(-1).registrationStatus'),'Transactions Entered');
  assert.equal(await evaluate('state.invoices.at(-1).holdReason'),'Form Hold');
  assert.equal(await evaluate('state.payments.length'),beforeFormPayments);
  await evaluate("document.querySelector('[data-ap-header-tab=details]').click()");
  assert.equal(await evaluate("document.getElementById('apHoldReason').getClientRects().length>0"),true,'hold reason is accessible in Details authorization fields');
  await evaluate("openTrainingInvoice()");
  assert.equal(await evaluate('workspace.active()'),'sales','short invoice popup opens actual Manual Sales');

  await evaluate('window.lnWorkflow.openReview("ar",'+JSON.stringify(invoiceId)+')');
  assert.equal(await evaluate("document.getElementById('wsARReviewInvoice').value"),invoiceId,'review focuses requested invoice');
  assert.equal(await evaluate("document.getElementById('wsARReviewPaid').checked"),true,'fully settled target remains reviewable');
  await evaluate('window.lnWorkflow.openReview("ap",'+JSON.stringify(purchaseId)+')');
  assert.equal(await evaluate("document.getElementById('wsAPReviewInvoice').value"),purchaseId);

  async function printNew(amount) {
    await evaluate('window.lnWorkflow.openCustomerInvoice()');
    await ui('()=>{set("#wsSalesSoldTo","CU-1001");action("save");action("line");set("[data-sales-net]",'+JSON.stringify(amount)+');set("[data-sales-tax]","0");action("save");action("confirm");action("create");set("#wsPost",false);action("process");}');
    await evaluate("document.querySelector('.ws-billing-output[open] button')?.click()");
    return evaluate('state.workspace.finance.billing.at(-1).documents[0].number');
  }
  const firstReserved=await printNew('30');
  const secondReserved=await printNew('40');
  assert.notEqual(firstReserved,secondReserved,'two Printed batches reserve different final numbers before either posts');

  // Existing posted data and old Composed batches migrate without renumbering/reposting.
  await evaluate("(()=>{const header={customer:'CU-1001',soldTo:'CU-1001',date:today(),time:'09:00',reference:'LEGACY',department:'AO2000',paymentTerms:'30',method:'Bank transfer',salesType:'DOM'};state.workspace.finance={batches:[],journal:[],credits:[],sales:[{...header,id:'MSI-OLD',status:'Posted',finalInvoice:'SI-900001',lines:[{description:'Old posted',net:'1000',tax:0}]},{...header,id:'MSI-READY',status:'Composed',lines:[{description:'Ready',net:'2000',tax:0}]}],billing:[{id:'IB-OLD',date:today(),status:'Posted',invoiceIds:['MSI-OLD']},{id:'IB-READY',date:today(),status:'Composed',invoiceIds:['MSI-READY']}]};state.receivables.invoices.push({id:'SI-900001',customer:'CU-1001',date:today(),due:today(),reference:'LEGACY',manualId:'MSI-OLD',total:100000});store();})()");
  await cdp('Page.reload');await sleep(250);await ui("()=>workspace.go('billing')");
  assert.equal(await evaluate('state.workspace.finance.billing[0].documents[0].number'),'SI-900001');
  assert.equal(await evaluate('state.workspace.finance.billing[1].status'),'Ready to Print');
  const migratedCount=await evaluate('state.receivables.invoices.length');
  await ui("()=>action('process')");await evaluate("document.querySelector('.ws-billing-output[open] button')?.click()");
  assert.equal(await evaluate('state.receivables.invoices.length'),migratedCount+1);
  assert.equal(await evaluate('state.receivables.invoices.at(-1).total'),200000);
  await cdp('Page.reload');await sleep(250);await ui("()=>workspace.go('billing')");
  assert.equal(await evaluate('state.receivables.invoices.length'),migratedCount+1,'legacy migration does not repost');

  await evaluate('window.lnWorkflow.openReview("ap",'+JSON.stringify(purchaseId)+')');await shot('48-supplier-open-entries');
  assert.equal(await evaluate('workspace.active()'),'ap-inquiry');
  await evaluate('window.lnWorkflow.openReview("ar",'+JSON.stringify(invoiceId)+')');await shot('49-customer-open-entries');
  assert.equal(await evaluate('workspace.active()'),'ar-inquiry');
  await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:844,deviceScaleFactor:1,mobile:true});
  await shot('50-open-entries-mobile');
  assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+2'),'mobile page fits viewport');
  console.log('PASS invoice composition/numbering, staged receipts, global reservations, finalize/cancel/report, supplier registration/payment, checksum, assignments, review and reload');
  assert.equal(errors.length, 0, JSON.stringify(errors));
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
