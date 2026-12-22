/* Finance extension browser invariants: noncash credit, warehouse integration and persistence. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {spawn} = require('node:child_process');

const entry = path.resolve(__dirname, '..', 'index.html');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ln-finance-qa-'));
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

  assert.equal(await evaluate('typeof window.lnFinanceEngine?.createCreditNote'),'function','finance engine loaded in actual application');
  const original=await evaluate('({ap:balance(state.invoices[0]),ar:arBalance(state.receivables.invoices[0]),payments:state.payments.length,receipts:state.receivables.receipts.length})');
  const apId=await evaluate(`lnFinanceEngine.createCreditNote({side:'ap',invoiceId:state.invoices[0].id,party:state.invoices[0].supplier,typeCode:'PCN',date:today(),reason:'QA supplier credit',net:10000,taxRate:15,account:'610100',dimension:'ADMIN'}).id`);
  assert.equal(await evaluate('balance(state.invoices[0])'),original.ap,'registering credit does not settle invoice');
  assert.equal(await evaluate('lnFinanceEngine.pendingCredits("ap",state.invoices[0].id)'),11500,'pending credit reserves gross amount');
  assert.equal(await evaluate('window.lnWorkflow.pendingForInvoice("ap",state.invoices[0].id)'),11500,'bank allocation sees pending credit reservation');
  assert.equal(await evaluate(`(()=>{const before=lnFinanceEngine.data().creditNotes.length;try{lnFinanceEngine.createCreditNote({side:'ap',invoiceId:state.invoices[0].id,party:'WRONG',typeCode:'PCN',date:today(),reason:'Invalid',net:100,taxRate:0,account:'610100'});return false;}catch{return before===lnFinanceEngine.data().creditNotes.length;}})()`),true,'wrong-party credit rejected without new record');
  await evaluate('lnFinanceEngine.postCreditNote('+JSON.stringify(apId)+')');
  assert.equal(await evaluate('balance(state.invoices[0])'),original.ap,'posting credit remains nonfinalized');
  await evaluate('lnFinanceEngine.finalizeCreditNote('+JSON.stringify(apId)+')');
  await evaluate('lnFinanceEngine.finalizeCreditNote('+JSON.stringify(apId)+')');
  assert.equal(await evaluate('balance(state.invoices[0])'),original.ap-11500,'supplier credit settles once');
  const arId=await evaluate(`lnFinanceEngine.createCreditNote({side:'ar',invoiceId:state.receivables.invoices[0].id,party:state.receivables.invoices[0].customer,typeCode:'SCN',date:today(),reason:'QA customer allowance',net:5000,taxRate:0,account:'400900',dimension:'ADMIN'}).id`);
  await evaluate('lnFinanceEngine.postCreditNote('+JSON.stringify(arId)+');lnFinanceEngine.finalizeCreditNote('+JSON.stringify(arId)+')');
  assert.equal(await evaluate('arBalance(state.receivables.invoices[0])'),original.ar-5000,'customer credit reduces customer open entry');
  assert.deepEqual(await evaluate('({payments:state.payments.length,receipts:state.receivables.receipts.length})'),{payments:original.payments,receipts:original.receipts},'credit notes never move bank cash');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.every(j=>j.lines.reduce((n,l)=>n+l.debit-l.credit,0)===0)'),true,'credit journals balance');
  await shot('finance-credit-posted');

  // Explicit PO approval remains separate from registration and finalization.
  await evaluate('lnFinanceEngine.saveProfile({requirePurchaseApproval:true})');
  const purchase=await evaluate(`lnWorkflow.registerPurchaseInvoice({type:'po',poId:'PO-1001',supplier:'BP-1002',external:'QA-EXPLICIT-APPROVAL',date:today(),due:datePlus(today(),30),net:10000,tax:1500,taxRate:15,total:11500,lines:[]})`);
  assert.equal(purchase.registrationStatus,'Matched');
  assert.equal(await evaluate('lnWorkflow.invoicePaymentEligibility('+JSON.stringify(purchase.id)+').allowed'),false,'matched PO cannot pay before approval');
  assert.deepEqual(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+JSON.stringify('purchase-registration:'+purchase.id)+').lines.map(l=>[l.account,l.debit,l.credit])'),[['220200',10000,0],['210150',1500,0],['210100',0,11500]],'registration uses registered invoices, input tax and AP');
  async function finalizeSelectedBatch(){await ui(`()=>{workspace.go('transactions');action('finalize');action('continue-finalize');action('close-report');}`);}
  await finalizeSelectedBatch();
  await ui(`()=>{workspace.go('ap-inquiry');action(${JSON.stringify('approve:'+purchase.id)});}`);
  const approval=await evaluate('state.invoices.find(i=>i.id==='+JSON.stringify(purchase.id)+')');
  assert.equal(approval.registrationStatus,'Approved');assert(approval.approvalBatchId,'approval after registration finalization gets a separate finalization batch');
  assert.deepEqual(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+JSON.stringify('purchase-approval:'+purchase.id)+').lines.map(l=>[l.account,l.debit,l.credit])'),[['220100',10000,0],['220200',0,10000]],'approval separately clears registered invoices against GRNI');
  await finalizeSelectedBatch();
  assert.equal(await evaluate('lnFinanceEngine.data().journals.filter(j=>j.sourceId==='+JSON.stringify(purchase.id)+').every(j=>j.status==="Finalized")'),true,'both PO journals explicitly finalized');
  await evaluate('voidTarget='+JSON.stringify(purchase.id)+';document.getElementById("confirmVoid").click()');
  assert.equal(await evaluate('!!state.invoices.find(i=>i.id==='+JSON.stringify(purchase.id)+').voided'),false,'posted purchase cannot be erased by training void');
  await evaluate('lnFinanceEngine.saveProfile({requirePurchaseApproval:false})');
  await evaluate('lnFinanceEngine.saveType({...lnFinanceEngine.data().types.find(t=>t.code==="PIN"),fixedSequence:false})');
  const manualPurchase=await evaluate(`lnWorkflow.registerPurchaseInvoice({type:'cost',supplier:'BP-1001',external:'QA-MANUAL-PURCHASE',date:today(),due:datePlus(today(),30),net:100,tax:0,total:100,lines:[{account:'610100',amount:100}],manualNumber:'87651234'})`);
  assert.equal(manualPurchase.accountingDocument,'PIN / 87651234','manual purchase number reaches journal preflight and document allocation');
  await evaluate('lnFinanceEngine.saveType({...lnFinanceEngine.data().types.find(t=>t.code==="PIN"),fixedSequence:true})');

  // Complete a real warehouse order through UI; financial source must be created once.
  await ui(`()=>{workspace.go('warehouse-orders');action('new');set('#wh-reference','QA-FINANCE-SOURCE');set('#wh-to','PRJ-002');set('[data-line="0"][data-prop="qty"]',2);action('save');action('activate');action('advice');action('generate-advice');action('back-order');action('release');action('release-advice');action('back-order');action('pick');}`);
  const integration=await evaluate(`(()=>{const o=state.workspace.warehouse.orders.find(o=>o.reference==='QA-FINANCE-SOURCE');return {order:o,status:o?.status,records:lnFinanceEngine.data().integrations.filter(t=>t.businessObjectId===o?.id)};})()`);
  assert.equal(integration.status,'Shipped','actual project issue completed');
  assert.equal(integration.records.length,1,'one integration per actual source line');
  const transaction=integration.records[0];
  assert.equal(transaction.status,'Logged','warehouse action logs rather than silently posts');
  assert.equal(transaction.amount,24000,'explicit training item cost values physical quantity');
  const beforeMap=await evaluate('lnFinanceEngine.data().journals.length');
  await evaluate('lnFinanceEngine.mapIntegration('+JSON.stringify(transaction.id)+',{simulate:true})');
  assert.equal(await evaluate('lnFinanceEngine.data().integrations.find(t=>t.id==='+JSON.stringify(transaction.id)+').status'),'Logged','simulation does not advance actual transaction');
  await evaluate('lnFinanceEngine.mapIntegration('+JSON.stringify(transaction.id)+')');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.length'),beforeMap,'mapping alone creates no GL journal');
  await evaluate('lnFinanceEngine.postIntegration('+JSON.stringify(transaction.id)+')');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.at(-1).status'),'Posted','posting creates unfinalized GL journal');
  await evaluate('lnFinanceEngine.finalizeIntegration('+JSON.stringify(transaction.id)+');lnFinanceEngine.finalizeIntegration('+JSON.stringify(transaction.id)+')');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.length'),beforeMap+1,'repeat finalization creates no duplicate journal');
  const remap=await evaluate('lnFinanceEngine.remapIntegration('+JSON.stringify(transaction.id)+')');
  assert.equal(remap.reversal.status,'Mapped');assert.equal(remap.replacement.status,'Mapped');
  await evaluate(`for(const id of ${JSON.stringify([remap.reversal.id,remap.replacement.id])}){lnFinanceEngine.postIntegration(id);lnFinanceEngine.finalizeIntegration(id);}`);
  assert.equal(await evaluate('lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Integration").flatMap(j=>j.lines).filter(l=>l.account==="120100").reduce((n,l)=>n+l.debit-l.credit,0)'),-24000,'remap reversal and replacement preserve correct inventory net');
  await evaluate('store()');await cdp('Page.reload',{ignoreCache:true});await sleep(400);
  assert.equal(await evaluate('balance(state.invoices[0])'),original.ap-11500,'credit survives storage reload without reposting');
  assert.equal(await evaluate('lnFinanceEngine.data().integrations.filter(t=>t.businessObjectId==='+JSON.stringify(integration.order.id)+').length'),3,'reload preserves source, reversal, replacement exactly');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.every(j=>j.lines.reduce((n,l)=>n+l.debit-l.credit,0)===0)'),true,'all persisted journals remain balanced');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS finance extension: noncash credits/reservations, explicit PO registration/approval/finalization, void protection, warehouse source/map/post/finalize/remap and persistence');
}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  socket?.close();browser.kill();await sleep(250);
  const resolved=path.resolve(profile),tempRoot=path.resolve(os.tmpdir())+path.sep;
  if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-finance-qa-'))try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
});
