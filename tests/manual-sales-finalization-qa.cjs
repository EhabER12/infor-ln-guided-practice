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

  async function manual(reference,amount,tax){
    await ui('()=>{workspace.go("sales");action("new");set("#wsSalesSoldTo","CU-1001");set("#wsSalesReference",'+j(reference)+');action("line");set("[data-sales-desc]","Multi source service");set("[data-sales-net]",'+j(amount)+');set("[data-sales-tax]",'+j(tax)+');action("save");action("confirm");}');
    return evaluate('state.workspace.finance.sales.at(-1).id');
  }
  const first=await manual('MULTI-SALES-A','1000','15');
  const second=await manual('MULTI-SALES-B','2000','0');
  await ui('()=>{workspace.go("billing");set('+j('[data-ws-bill-select][value="'+first+'"]')+',true);set('+j('[data-ws-bill-select][value="'+second+'"]')+',true);action("new");set("#wsPrint",false);set("#wsPost",false);action("process");}');
  const billingId=await evaluate('document.getElementById("wsBillingID").value');
  await ui('()=>{set("#wsPrint",true);set("#wsPost",false);action("process");}');
  await evaluate('document.querySelector(".ws-billing-output[open] button")?.click()');
  const before=await evaluate('JSON.stringify({invoices:state.receivables.invoices,journals:lnFinanceEngine.data().journals,batches:state.workspace.finance.batches,numbers:lnFinanceEngine.data().numbers})');
  // Corrupt the second saved source to verify that preflight does not post the first.
  const ledger=await evaluate('state.workspace.finance.sales.find(d=>d.id==='+j(second)+').lines[0].ledger');
  await evaluate('state.workspace.finance.sales.find(d=>d.id==='+j(second)+').lines[0].ledger="999999"');
  await ui('()=>{set("#wsPost",true);action("process");}');
  assert.match(await evaluate('document.querySelector("#page-billing [data-finance-error]").textContent'),/account/i);
  assert.equal(await evaluate('JSON.stringify({invoices:state.receivables.invoices,journals:lnFinanceEngine.data().journals,batches:state.workspace.finance.batches,numbers:lnFinanceEngine.data().numbers})'),before,'bad second document leaves first unposted and numbering unchanged');
  await evaluate('state.workspace.finance.sales.find(d=>d.id==='+j(second)+').lines[0].ledger='+j(ledger));
  await ui('()=>action("process")');
  const invoices=await evaluate('state.receivables.invoices.filter(i=>i.billingId==='+j(billingId)+')');
  assert.equal(invoices.length,2);assert.equal(invoices[0].total,115000);assert.equal(invoices[1].total,200000);
  const batchId=await evaluate('lnWorkflow.salesFinancialState('+j(invoices[0].id)+').batchId');
  assert(batchId);assert.equal(await evaluate('lnWorkflow.salesFinancialState('+j(invoices[1].id)+').batchId'),batchId,'two generated invoices share the source financial batch');
  assert.equal(await evaluate('state.workspace.finance.batches.find(b=>b.id==='+j(batchId)+').lines.length'),2);
  const receiptCount=await evaluate('state.receivables.receipts.length');
  await evaluate('lnWorkflow.openSalesInvoice('+j(invoices[0].id)+')');
  await ui('()=>action("sales-financial")');
  assert.match(await evaluate('document.getElementById("wsSalesControl").value'),/^110200\b/,'posted header displays the actual AR journal control account');
  await evaluate('lnFinanceEngine.data().profile.arControl="110100";workspace.refresh()');
  assert.match(await evaluate('document.getElementById("wsSalesControl").value'),/^110200\b/,'profile change does not relabel historical invoice control');
  await ui('()=>{action("new");action("sales-financial");}');
  assert.match(await evaluate('document.getElementById("wsSalesControl").value'),/^110100\b/,'new header uses configured AR control');
  await ui('()=>set("#wsSalesType","SERV")');
  assert.match(await evaluate('document.getElementById("wsSalesControl").value'),/^110100\b/,'Sales Type does not invent a control-account mapping absent from this profile');
  await evaluate('lnFinanceEngine.data().profile.arControl="110200";lnWorkflow.openSalesInvoice('+j(invoices[0].id)+')');
  await ui('()=>action("source-entries")');
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("#page-ar-inquiry [data-sales-invoice]")).map(r=>r.dataset.salesInvoice)'),[invoices[0].id],'source inquiry excludes another manual header in the same financial batch');
  await evaluate('lnWorkflow.openSalesInvoice('+j(invoices[0].id)+')');
  await ui('()=>action("source-batch")');
  assert.equal(await evaluate('workspace.active()'),'transactions','single source batch opens directly from manual header');
  assert.equal(await evaluate('document.getElementById("wsBatchNumber").value'),batchId);
  await ui('()=>action("finalize")');
  const oldPeriods=await evaluate('JSON.stringify(lnFinanceEngine.data().periods)');
  await evaluate('lnFinanceEngine.data().periods.push({period:today().slice(0,7),module:"GLD",status:"Closed"})');
  await ui('()=>action("continue-finalize")');
  assert.equal(await evaluate('state.workspace.finance.batches.find(b=>b.id==='+j(batchId)+').status'),'Ready','closed period blocks Continue');
  assert.equal(await evaluate('lnWorkflow.salesFinancialState('+j(invoices[0].id)+').runNumber'),'');
  await evaluate('lnFinanceEngine.data().periods='+oldPeriods);
  const sourceKey='sales-invoice:'+invoices[1].id;
  await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+j(sourceKey)+').lines[0].debit++');
  await ui('()=>action("finalize")');
  assert.equal(await evaluate('document.getElementById("wsFinalizeDevice").open'),false,'bad second GL journal blocks whole batch');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+j('sales-invoice:'+invoices[0].id)+').status'),'Posted','first source not finalized when second invalid');
  await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+j(sourceKey)+').lines[0].debit--');
  await finalize('finalize',true);
  assert.equal(await evaluate('lnWorkflow.salesFinancialState('+j(invoices[0].id)+').status'),'Finalized');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.find(j=>j.sourceKey==='+j(sourceKey)+').status'),'Finalized');
  assert.equal(await evaluate('state.receivables.receipts.length'),receiptCount);
  for(const invoice of invoices)assert.equal(await evaluate('arBalance(state.receivables.invoices.find(i=>i.id==='+j(invoice.id)+'))'),invoice.total);
  await evaluate('lnWorkflow.openReview("ar",'+j(invoices[0].id)+')');
  await shot('multi-sales-finalized-inquiry');
  // Preserve old automatic-finalization journals without inventing historical runs.
  await evaluate('(()=>{const ids='+j(invoices.map(i=>i.id))+';state.workspace.finance.batches=state.workspace.finance.batches.filter(b=>b.id!=='+j(batchId)+');for(const i of state.receivables.invoices.filter(i=>ids.includes(i.id))){delete i.financialBatchId;delete i.financialRun;}const b=state.workspace.finance.billing.find(b=>b.id==='+j(billingId)+');delete b.financialBatchIds;store();})()');
  await cdp('Page.reload');await sleep(350);
  await evaluate('workspace.go("ar-inquiry")');
  const legacy=await evaluate('lnWorkflow.salesFinancialState('+j(invoices[0].id)+')');
  assert(legacy.legacy);assert.equal(legacy.status,'Finalized');assert.equal(legacy.runNumber,'','legacy journal does not invent a finalization run');
  assert.equal(await evaluate('lnFinanceEngine.data().journals.filter(j=>j.sourceKind==="Manual Sales Invoicing").length'),2,'historical migration does not repost');
  const stable=await evaluate('JSON.stringify({receipts:state.receivables.receipts,invoices:state.receivables.invoices,journals:lnFinanceEngine.data().journals,batches:state.workspace.finance.batches})');
  await cdp('Page.reload');await sleep(350);await evaluate('workspace.go("ar-inquiry")');
  assert.equal(await evaluate('JSON.stringify({receipts:state.receivables.receipts,invoices:state.receivables.invoices,journals:lnFinanceEngine.data().journals,batches:state.workspace.finance.batches})'),stable,'reload preserves migration once');
  // Later billing of another line keeps prior documents and routes multiple batches through inquiry.
  await evaluate('lnWorkflow.openSalesInvoice('+j(invoices[0].id)+')');
  await ui('()=>{action("line");set("[data-sales-net]:not(:disabled)","500");set("[data-sales-desc]:not(:disabled)","Later line");set("[data-sales-tax]:not(:disabled)","0");action("save");action("confirm");action("create");action("process");}');
  await evaluate('document.querySelector(".ws-billing-output[open] button")?.click()');
  const later=await evaluate('state.receivables.invoices.at(-1)');
  assert.equal(later.manualId,first);assert.equal(later.total,50000);assert.notEqual(later.id,invoices[0].id);
  assert.notEqual(await evaluate('lnWorkflow.salesFinancialState('+j(later.id)+').batchId'),legacy.batchId);
  await evaluate('lnWorkflow.openSalesInvoice('+j(invoices[0].id)+')');
  await ui('()=>action("source-batch")');
  assert.equal(await evaluate('workspace.active()'),'ar-inquiry','multiple financial batches open exact-source inquiry');
  assert.deepEqual((await evaluate('Array.from(document.querySelectorAll("#page-ar-inquiry [data-sales-invoice]")).map(r=>r.dataset.salesInvoice)')).sort(),[invoices[0].id,later.id].sort());
  assert.equal(await evaluate('arBalance(state.receivables.invoices.find(i=>i.id==='+j(invoices[0].id)+'))'),115000,'later billing preserves original invoice amount and open balance');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS multi-invoice sales batch, atomic posting, numbering preservation, closed-period Continue revalidation, whole-batch journal validation, no-cash source finalization, legacy finalized migration and reload.');

}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  socket?.close();browser.kill();await sleep(250);
  const resolved=path.resolve(profile),tempRoot=path.resolve(os.tmpdir())+path.sep;
  if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-workflow-qa-')){
    try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
  }
});
