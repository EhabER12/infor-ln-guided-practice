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
  async function mouse(selector) {
    const point=await evaluate(`(() => {const element=Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(e=>e.getClientRects().length&&(!e.closest("details:not([open])")||e.tagName==="SUMMARY"));if(!element||element.disabled)throw Error('Unavailable '+${JSON.stringify(selector)});element.scrollIntoView({block:'center'});const r=element.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(!element.contains(document.elementFromPoint(x,y)))throw Error('Covered by '+document.elementFromPoint(x,y)?.outerHTML+' '+${JSON.stringify(selector)});return {x,y};})()`);
    await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
    await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
  }
  async function ready(previousOrigin) {
    for(let attempt=0;attempt<200;attempt++){
      if(await evaluate(`document.readyState==='complete'&&typeof workspace!=='undefined'&&!!window.lnWorkflow&&!!window.lnFinanceEngine&&${previousOrigin?`performance.timeOrigin!==${previousOrigin}`:'true'}`)){
        await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');return;
      }
      await sleep(100);
    }
    throw Error('Workspace did not become ready');
  }
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await ready();
  await cdp('Emulation.setDeviceMetricsOverride', {width:1440,height:960,deviceScaleFactor:1,mobile:false});

  const j=JSON.stringify;
  const set=(selector,value)=>evaluate(`(()=>{const input=document.querySelector(${j(selector)});input.value=${j(value)};input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const invoice=()=>evaluate('state.invoices.find(i=>i.external==="PO-LINE-JOURNEY")');
  await evaluate('workspace.go("invoice");newInvoice("BP-1002");invoiceType.value="po";invoiceTypeChanged()');
  await mouse('.ln-po-source-actions summary');await mouse('#poCreateLineSource');
  for(const [selector,value]of Object.entries({'#poLineOrder':'PO-ITEM-QA','#poLineDescription':'Real item receipt test','#poLineSupplier':'BP-1002','[data-source-field=item]':'STEEL-01','[data-source-field=description]':'Purchased steel','[data-source-field=quantity]':'10','[data-source-field=price]':'500','[data-source-field=received]':'4','[data-source-field=receipt]':'WR-QA-001','[data-source-field=packing]':'PS-001'}))await set(selector,value);
  await mouse('#poLineSourceForm button[type=submit]');
  assert.equal(await evaluate('document.getElementById("poLineSourceDialog").open'),false,await evaluate('document.getElementById("poSourceError").textContent'));
  await set('#supplierInvoice','PO-LINE-JOURNEY');await set('#netAmount','5000');await set('#taxCode','15');
  await mouse('#page-invoice button[form=invoiceForm]');
  const saved=await invoice();assert(saved,await evaluate('invoiceError.textContent'));assert.equal(saved.registrationStatus,'Registered');assert.deepEqual(saved.matchRows,[]);assert.equal(saved.total,575000);
  assert.equal(await evaluate('apUnassigned.value'),'5,000.00 SAR');
  await shot('01-registered-1440');
  await mouse('[data-ws-nav=inquiry]');assert.equal(await evaluate(`document.querySelector('[data-inquiry-pane="0"] [data-inquiry-field="Amount Unassigned"] input').value`),'5,000.00 SAR','Inquiry default pane reflects unmatched net');await mouse('[data-ws-nav=invoice]');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await shot('01-registered-1920');await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  await mouse('[data-po-command=receipt]');
  await mouse('[data-po-source]');await set('[data-po-amount]','2000');await mouse('#poMatchingDialog [data-po-command=match]');
  assert.equal((await invoice()).registrationStatus,'Registered');assert.equal(await evaluate('lnPOMatching.total(state.invoices.find(i=>i.external==="PO-LINE-JOURNEY"))'),200000);
  await shot('02-partial-match-1440');
  await mouse('#poMatchingDialog [data-po-command=close]');await mouse('[data-ws-nav=inquiry]');assert.equal(await evaluate(`document.querySelector('[data-inquiry-pane="0"] [data-inquiry-field="Amount Unassigned"] input').value`),'3,000.00 SAR','Inquiry default pane reflects partial match remainder');await shot('02-partial-inquiry-1440');await mouse('[data-ws-nav=invoice]');await mouse('[data-po-command=receipt]');
  await mouse('[data-po-allocation]');await mouse('#poMatchingDialog [data-po-command=unmatch]');assert.equal((await invoice()).matchRows.length,0);
  await mouse('#poMatchingDialog [data-po-command=close]');
  await mouse('.ln-po-source-actions summary');await mouse('#poRecordItemReceipt');
  await set('#poItemReceiptId','WR-QA-002');await set('#poItemReceiptQuantity','6');await set('#poItemReceiptPacking','PS-002');await mouse('#poItemReceiptForm button[type=submit]');
  assert.equal(await evaluate('poItemReceiptDialog.open'),false,await evaluate('poItemReceiptError.textContent'));
  await mouse('[data-po-command=receipt]');
  const sourceKeys=await evaluate('Array.from(document.querySelectorAll("[data-po-source]:not(:disabled)"),input=>input.dataset.poSource)');
  for(const key of sourceKeys)await mouse('[data-po-source='+j(key)+']');
  await mouse('#poMatchingDialog [data-po-command=match]');assert.equal((await invoice()).registrationStatus,'Matched');
  await shot('03-matched-session-1440');await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await shot('03-matched-session-1920');await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});await mouse('#poMatchingDialog [data-po-command=close]');
  assert.equal(await evaluate('apUnassigned.value'),'0.00 SAR');
  await mouse('[data-po-command=approve]');assert.equal((await invoice()).registrationStatus,'Approved');
  await shot('04-approved-1440');
  // Rejected operations are atomic, including changing approved allocations.
  const before=await evaluate('JSON.stringify(state)');
  assert.match(await evaluate('(()=>{try{lnPOMatching.unmatch('+j(saved.id)+',[state.invoices.find(i=>i.id==='+j(saved.id)+').matchRows[0].id]);return "accepted"}catch(e){return e.message}})()'),/approved|finalized/i);
  assert.equal(await evaluate('JSON.stringify(state)'),before);
  await evaluate('lnWorkflow.openFinalization({invoiceId:'+j(saved.id)+'})');
  await mouse('#page-finalization [data-ws-action=finalize-selected]');await mouse('#wsFinalizeDevice [data-ws-action=continue-finalize]');await mouse('#wsAuditReport [data-ws-action=close-report]');
  assert.equal((await invoice()).registrationFinalized,true);
  for(const amount of ['1000','4750']){
    await evaluate('workspace.go("transactions")');await mouse('#page-transactions [data-ws-action=new]');
    await set('#wsTypeDraft select','CSH');await mouse('#wsTypeRow [data-ws-action=open-bank]');
    await set('#wsBankType','payment');await set('#wsParty','BP-1002');await set('#wsInvoice',saved.id);await set('#wsBankAmount',amount);await set('#wsBankReference','PO-PAY-'+amount);
    await mouse('#page-batch-bank [data-ws-action=save-exit]');
    await mouse('#page-transactions [data-ws-action=finalize]');await mouse('#wsFinalizeDevice [data-ws-action=continue-finalize]');await mouse('#wsAuditReport [data-ws-action=close-report]');
    assert.equal(await evaluate('balance(state.invoices.find(i=>i.id==='+j(saved.id)+'))'),amount==='1000'?475000:0);
  }
  await evaluate('selectedInquiry='+j(saved.id)+';renderInquiry();workspace.go("inquiry")');await shot('05-paid-inquiry-1440');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});await shot('06-paid-inquiry-1920');
  await evaluate('lnPurchaseEntry.open('+j(saved.id)+','+j(saved.registrationBatchId)+')');await shot('07-approved-1920');
  const persisted=await evaluate('JSON.stringify(state.invoices.find(i=>i.id==='+j(saved.id)+'))');const origin=await evaluate('performance.timeOrigin');await cdp('Page.reload');await ready(origin);assert.equal(await evaluate('JSON.stringify(state.invoices.find(i=>i.id==='+j(saved.id)+'))'),persisted);
  // Direct API: partial goods receipt permits full ORDER matching, not receipt matching.
  await evaluate('(()=>{lnPOMatching.createSource({id:"PO-ORDER-QA",supplier:"BP-1002",description:"Partial delivery",date:today(),lines:[{item:"ITEM-2",description:"Whole units",quantity:10,price:10000}]});lnPOMatching.receive({orderId:"PO-ORDER-QA",lineId:"10",quantity:2,id:"WR-2",date:today()});window.qaPO=lnWorkflow.registerPurchaseInvoice({type:"po",poId:"PO-ORDER-QA",supplier:"BP-1002",external:"ORDER-MODE",date:today(),due:datePlus(today(),30),net:100000,tax:15000,taxRate:15,total:115000,lines:[]});})()');
  assert.equal(await evaluate('lnPOMatching.candidates(qaPO,"receipt")[0].available'),20000);assert.equal(await evaluate('lnPOMatching.candidates(qaPO,"order")[0].available'),100000);
  const unchanged=await evaluate('JSON.stringify(state)');assert.match(await evaluate('(()=>{try{lnPOMatching.match(qaPO.id,"receipt",[{key:"10/WR-2",amount:100000}]);return "accepted"}catch(e){return e.message}})()'),/available/);assert.equal(await evaluate('JSON.stringify(state)'),unchanged);
  await evaluate('lnPOMatching.match(qaPO.id,"order",[{key:"10",amount:100000}])');assert.equal(await evaluate('qaPO.registrationStatus'),'Matched');
  assert.match(await evaluate('(()=>{try{lnPOMatching.match(qaPO.id,"receipt",[{key:"10/WR-2",amount:10000}]);return "accepted"}catch(e){return e.message}})()'),/procedure/);
  const invalidBefore=await evaluate('JSON.stringify(state)');assert.match(await evaluate('(()=>{try{lnWorkflow.registerPurchaseInvoice({type:"po",poId:"PO-ORDER-QA",supplier:"BP-1001",external:"WRONG-SUPPLIER",date:today(),due:datePlus(today(),30),net:10000,tax:0,total:10000,lines:[]});return "accepted"}catch(e){return e.message}})()'),/supplier/);assert.equal(await evaluate('JSON.stringify(state)'),invalidBefore);
  const boundary=await evaluate(`(()=>{
    const api=lnPOMatching,register=(external,net)=>lnWorkflow.registerPurchaseInvoice({type:'po',poId:'PO-DECIMAL',supplier:'BP-1002',external,date:today(),due:datePlus(today(),30),net,tax:0,taxRate:0,total:net,lines:[]});
    api.createSource({id:'PO-DECIMAL',supplier:'BP-1002',description:'Fractional units',date:today(),lines:[{item:'HALF',quantity:1,price:10000},{item:'OTHER',quantity:1,price:10000}]});
    api.receive({orderId:'PO-DECIMAL',lineId:'10',quantity:0.5,id:'SHARED-RECEIPT',date:today()});api.receive({orderId:'PO-DECIMAL',lineId:'20',quantity:1,id:'SHARED-RECEIPT',date:today()});
    const first=register('DECIMAL-FIRST',2500),second=register('DECIMAL-SECOND',5000);api.match(first.id,'receipt',[{key:'10/SHARED-RECEIPT',amount:2500}]);
    const remaining=api.candidates(second,'receipt').find(r=>r.line.id==='10').available,before=JSON.stringify(state);let rejected=false;try{api.match(second.id,'receipt',[{key:'10/SHARED-RECEIPT',amount:5000}]);}catch{rejected=true;}
    const atomic=before===JSON.stringify(state),fractional=first.matchRows[0].quantity;
    api.match(second.id,'receipt',[{key:'10/SHARED-RECEIPT',amount:2500},{key:'20/SHARED-RECEIPT',amount:2500}]);
    const receiptLines=second.matchRows.map(r=>r.receiptLine),legacy=state.invoices.find(i=>i.id==='PI-100002'),legacyMatches=api.matches(legacy),legacyBefore=JSON.stringify(legacy);api.matches(legacy);
    const beforeBad=JSON.stringify(state);let badDate=false;try{api.createSource({id:'BAD-DATE',supplier:'BP-1002',description:'bad',date:'2026-02-31',lines:[{item:'X',quantity:1,price:100}]});}catch{badDate=true;}
    return {remaining,rejected,atomic,fractional,receiptLines,legacyAmount:legacyMatches.reduce((s,r)=>s+r.amount,0),legacyNet:legacy.net,legacyFlag:legacyMatches[0].legacy,legacyUnchanged:legacyBefore===JSON.stringify(legacy),badDate,badDateAtomic:beforeBad===JSON.stringify(state)};
  })()`);
  assert.deepEqual(boundary,{remaining:2500,rejected:true,atomic:true,fractional:0.25,receiptLines:[10,20],legacyAmount:200000,legacyNet:200000,legacyFlag:true,legacyUnchanged:true,badDate:true,badDateAtomic:true});
  await evaluate('(()=>{const invoice=lnWorkflow.registerPurchaseInvoice({type:"po",poId:"PO-1001",supplier:"BP-1002",external:"LEGACY-ORDER-PROCEDURE",date:today(),due:datePlus(today(),30),net:300000,tax:45000,taxRate:15,total:345000,lines:[]});lnPurchaseEntry.open(invoice.id,invoice.registrationBatchId);})()');
  await mouse('[data-po-command=receipt]');assert.match(await evaluate('poMatchingAvailability.textContent'),/already uses Order matching.*Use Match Order/);assert.equal(await evaluate('document.querySelector("[data-po-source]").disabled'),true);
  await mouse('#poMatchingDialog [data-po-command=close]');await mouse('[data-po-command=order]');await mouse('[data-po-source]');await mouse('#poMatchingDialog [data-po-command=match]');assert.equal(await evaluate('state.invoices.at(-1).registrationStatus'),'Matched');await mouse('#poMatchingDialog [data-po-command=close]');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS PO matching: actual source/receipt form; Save Registered; partial/unmatch/full/Approve; dedicated finalization; partial/full bank settlement; reload; order-vs-receipt capacity, incompatible mode, supplier and atomic guards.');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{socket?.close();browser.kill();await sleep(250);const resolved=path.resolve(profile),root=path.resolve(os.tmpdir())+path.sep;if(resolved.startsWith(root)&&path.basename(resolved).startsWith('ln-workflow-qa-')){try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}});

