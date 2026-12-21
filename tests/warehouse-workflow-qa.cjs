/* Warehouse procedure integration checks. Node 22+ and Chrome required. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const entry = path.resolve(__dirname, '..', 'index.html');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ln-warehouse-qa-'));
const output = process.env.LN_QA_SCREENSHOTS;
if (output) fs.mkdirSync(path.resolve(output), {recursive:true});
const chromePath = process.env.CHROME_PATH || path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe');
const browser = spawn(chromePath, ['--headless=new','--disable-gpu','--remote-debugging-port=0','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--window-size=1440,960',pathToFileURL(entry).href], {windowsHide:true,stdio:'ignore'});
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
let socket;

async function main() {
  let launchError;
  browser.on('error',error=>{launchError=error;});
  const portFile=path.join(profile,'DevToolsActivePort');
  for(let i=0;i<80&&!fs.existsSync(portFile);i++) {if(launchError)throw launchError;await sleep(150);}
  assert(fs.existsSync(portFile),'Chrome debugging endpoint');
  const port=fs.readFileSync(portFile,'utf8').split(/\r?\n/)[0];
  let tab;
  for(let i=0;i<40&&!tab;i++) {
    const tabs=await (await fetch('http://127.0.0.1:'+port+'/json')).json();
    tab=tabs.find(candidate=>candidate.type==='page'&&candidate.url===pathToFileURL(entry).href);
    if(!tab)await sleep(100);
  }
  assert(tab,'Training page opened');
  socket=new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let nextId=0;
  const pending=new Map(),errors=[];
  socket.addEventListener('message',event=>{
    const message=JSON.parse(event.data);
    if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);
    if(pending.has(message.id)){pending.get(message.id)(message);pending.delete(message.id);}
  });
  async function cdp(method,params={}) {
    const id=++nextId;
    const result=new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},12000);
      pending.set(id,message=>{clearTimeout(timeout);resolve(message);});
    });
    socket.send(JSON.stringify({id,method,params}));
    const message=await result;
    if(message.error)throw Error(JSON.stringify(message.error));
    return message.result;
  }
  async function evaluate(expression) {
    const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  }
  async function ui(expression) {
    return evaluate(`(()=>{
      const page=()=>document.querySelector('main > section:not([hidden])');
      const click=selector=>{const el=page().querySelector(selector);if(!el||el.disabled)throw Error('Unavailable '+selector);el.click();};
      const set=(selector,value)=>{const el=page().querySelector(selector);if(!el||el.disabled||el.readOnly)throw Error('Cannot edit '+selector);if(el.type==='checkbox')el.checked=value;else el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));};
      const action=name=>click('[data-ws-action='+JSON.stringify(name)+']');
      return (${expression})();
    })()`);
  }
  const warehouse=()=>evaluate('JSON.parse(JSON.stringify(state.workspace.warehouse))');
  const openOrder=id=>ui(`()=>{workspace.go('warehouse-orders');action('back-orders');click('[data-select-order="${id}"]');}`);
  async function shot(name) {
    if(!output)return;
    await sleep(60);
    const capture=await cdp('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(path.resolve(output),name+'.png'),Buffer.from(capture.data,'base64'));
  }
  async function createOrder({type='issue',qty=5,shipment=false,picking=true,reference='QA-Project',serial=''}={}) {
    await ui(`()=>{
      workspace.go('warehouse-orders');action('new');
      ${type==='custody'?"action('new-custody');":`set('#wh-type',${JSON.stringify(type)});`}
      set('#wh-reference',${JSON.stringify(reference)});
      ${type==='issue'?`set('[data-wh-field="orderType"]',${JSON.stringify(shipment?'PRJ-SHP':'PRJ-ISS')});set('#wh-to','PRJ-002');`:''}
      ${!serial?`set('[data-line="0"][data-prop="qty"]',${qty});`:''}
      ${serial?`set('[data-line="0"][data-prop="serial"]',${JSON.stringify(serial)});`:''}
      ${!picking?`click('[data-wh-tab="order"][data-tab-name="Shipping"]');set('[data-wh-field="picking"]',false);`:''}
      action('save');
    }`);
    const result=await warehouse();
    const order=result.orders.find(order=>order.reference===reference);
    assert(order,'Order saved: '+reference);
    return order.id;
  }
  async function generate() {
    await ui("()=>action('advice')");
    assert.equal(await evaluate('workspace.active()'),'warehouse-generate-advice');
    await ui("()=>action('generate-advice')");
  }
  async function release() {
    await ui("()=>action('release')");
    assert.equal(await evaluate('workspace.active()'),'warehouse-release-advice');
    await ui("()=>action('release-advice')");
  }
  await cdp('Runtime.enable');await cdp('Page.enable');await sleep(250);
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});

  // Project order: cancellation and save gates; release is distinct from issuing stock.
  const project=await createOrder({shipment:true});
  assert.equal((await warehouse()).orders[0].to,'PRJ-002');
  assert(await evaluate("!!document.querySelector('#page-warehouse-orders .wh-stage-panel')"),'selected order has contextual Current Stage panel');
  await ui("()=>{set('#wh-reference','QA-Unsaved');click('[data-wh-stage-toggle]');}");
  assert.equal(await evaluate("document.querySelector('#page-warehouse-orders #wh-reference').value"),'QA-Unsaved','collapsing stages preserves unsaved fields');
  await ui("()=>click('[data-wh-stage-toggle]')");
  assert.equal(await evaluate("document.querySelector('#page-warehouse-orders #wh-reference').value"),'QA-Unsaved','reopening stages preserves unsaved fields');
  assert(await evaluate("document.querySelector('#page-warehouse-orders .wh-stage-panel').getClientRects().length>0"),'Current Stage can reopen');
  assert(await evaluate("(()=>{const button=document.querySelector('#page-warehouse-orders [data-wh-stage-action=release]');return !button||button.disabled;})()"),'future Release cannot skip advice');
  await shot('59-warehouse-project-order');
  await shot('68-stage-panel-desktop');
  await ui("()=>click('[data-wh-stage-action=activate]')");
  assert.equal((await warehouse()).orders[0].status,'Planned','unsaved edits cannot activate');
  await ui("()=>{action('save');click('[data-wh-stage-action=activate]');click('[data-wh-stage-action=advice]');}");
  let before=await warehouse();
  await ui("()=>action('back-order')");
  assert.deepEqual(await warehouse(),before,'cancel Generate leaves stock/order/advice unchanged');
  await ui("()=>click('[data-wh-stage-action=advice]')");
  assert.equal(await evaluate('workspace.active()'),'warehouse-generate-advice');
  await ui("()=>{click('[data-wh-stage-toggle]');click('[data-wh-stage-toggle]');}");
  assert(await evaluate(`document.querySelector('#page-warehouse-generate-advice [data-wh-process-select="${project}"]').checked`),'panel toggle preserves checked process selection');
  await ui("()=>click('[data-wh-stage-action=generate-advice]')");
  let result=await warehouse();
  assert.equal(result.orders[0].status,'Advised');
  assert.equal(result.stocks['WH-MAIN']['MARBLE-01'].qty,120);
  assert.equal(result.advice.filter(line=>line.order===project).length,1,'one advice per line');
  assert.equal(result.advice[0].qty,5);
  assert.equal(result.advice[0].destination,'PRJ-002');
  assert(result.advice[0].run,'stable advice run');
  const adviceRun=result.advice[0].run;
  await shot('60-warehouse-generated-advice');
  await ui("()=>action('back-order')");
  await ui("()=>click('[data-wh-stage-action=release]')");
  await shot('61-warehouse-release-selection');
  await shot('69-stage-panel-release');
  if(output) {
    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await shot('67-warehouse-release-mobile-ready');
    await shot('70-stage-panel-mobile');
    await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
  }
  before=await warehouse();
  await ui("()=>action('back-order')");
  assert.deepEqual(await warehouse(),before,'cancel Release is nonmutating');
  await ui("()=>click('[data-wh-stage-action=release]')");
  assert.equal(await evaluate('workspace.active()'),'warehouse-release-advice');
  await ui("()=>click('[data-wh-stage-action=release-advice]')");
  result=await warehouse();
  assert.equal(result.orders[0].status,'Released');
  assert.equal(result.advice[0].released,true);
  assert.equal(result.advice[0].run,adviceRun);
  assert.equal(result.stocks['WH-MAIN']['MARBLE-01'].qty,120,'release only reserves, no physical issue with picking');
  await shot('62-warehouse-release-result');
  await ui("()=>action('back-order')");
  await ui("()=>click('[data-wh-stage-action=pick]')");
  assert.equal((await warehouse()).orders[0].status,'Staged');
  assert.equal((await warehouse()).stocks['WH-MAIN']['MARBLE-01'].qty,120,'picking does not ship');
  await ui("()=>click('[data-wh-stage-action=shipment]')");
  await shot('63-warehouse-staged-shipment');
  await ui("()=>click('[data-wh-stage-action=confirm-shipment]')");
  result=await warehouse();
  assert.equal(result.orders[0].status,'Shipped');
  assert.equal(result.stocks['WH-MAIN']['MARBLE-01'].qty,115);
  assert.equal(result.movements.filter(row=>row.order===project).length,1);
  before=result;
  await ui("()=>{const button=page().querySelector('[data-ws-action=\"confirm-shipment\"]');button?.dispatchEvent(new MouseEvent('click',{bubbles:true}));}");
  assert.deepEqual(await warehouse(),before,'repeated shipment event cannot double issue');
  await cdp('Page.reload');await sleep(250);await ui("()=>workspace.go('warehouse-advice')");
  assert.equal((await warehouse()).stocks['WH-MAIN']['MARBLE-01'].qty,115,'reload no replay');
  assert.equal((await warehouse()).advice[0].run,adviceRun);
  await shot('64-warehouse-advice-review');

  // Direct issue skips shipment only when the training procedure requests it.
  const direct=await createOrder({qty:2,reference:'QA-Direct'});
  await ui("()=>action('activate')");await generate();await ui("()=>action('back-order')");await release();
  await ui("()=>{action('back-order');action('pick');}");
  result=await warehouse();
  assert.equal(result.orders.find(order=>order.id===direct).status,'Shipped');
  assert.equal(result.stocks['WH-MAIN']['MARBLE-01'].qty,113);
  assert.equal(result.shipments.length,1,'direct issue does not invent a shipment');

  // Transfer has two physical stock events: source shipment and destination receipt.
  const transfer=await createOrder({type:'transfer',qty:5,reference:'QA-Transfer'});
  await ui("()=>action('activate')");await generate();await ui("()=>action('back-order')");await release();
  await ui("()=>{action('back-order');action('pick');action('shipment');action('confirm-shipment');}");
  result=await warehouse();
  assert.equal(result.stocks['WH-MAIN']['MARBLE-01'].qty,108);
  assert.equal(result.stocks['WH-SITE']['MARBLE-01'].qty,25);
  await ui("()=>{action('open-order');action('receipt');action('confirm-receipt');}");
  result=await warehouse();
  assert.equal(result.orders.find(order=>order.id===transfer).status,'Received');
  assert.equal(result.stocks['WH-SITE']['MARBLE-01'].qty,30);

  // Inbound receipt and serialized custody still use their own correct physical movements.
  const receipt=await createOrder({type:'receipt',qty:2,reference:'QA-Receipt'});
  await ui("()=>{action('activate');action('receipt');action('confirm-receipt');}");
  result=await warehouse();
  assert.equal(result.orders.find(order=>order.id===receipt).status,'Received');
  assert.equal(result.stocks['WH-MAIN']['MARBLE-01'].qty,110);
  const custody=await createOrder({type:'custody',qty:1,serial:'DR-1005',reference:'QA-Custody'});
  await ui("()=>action('activate')");await generate();await ui("()=>action('back-order')");await release();
  await ui("()=>{action('back-order');action('pick');}");
  result=await warehouse();
  assert.equal(result.orders.find(order=>order.id===custody).status,'Shipped');
  assert.equal(result.stocks['WH-TOOLS']['DRILL-01'].qty,1);
  assert.equal(result.custody[0].serial,'DR-1005');
  await ui("()=>{workspace.go('custody');click('[data-return-custody]');}");
  assert.equal((await warehouse()).stocks['WH-TOOLS']['DRILL-01'].qty,2);

  // No-picking training procedure completes exactly once when advice is released.
  const noPick=await createOrder({qty:1,picking:false,reference:'QA-NoPicking'});
  await ui("()=>action('activate')");await generate();await ui("()=>action('back-order')");await release();
  result=await warehouse();
  assert.equal(result.orders.find(order=>order.id===noPick).status,'Shipped');
  assert.equal(result.stocks['WH-MAIN']['MARBLE-01'].qty,109);

  // Reservation protects other orders even though stock is not physically deducted yet.
  const reserve=await createOrder({qty:100,reference:'QA-Reservation'});
  await ui("()=>action('activate')");
  const competing=await createOrder({qty:100,reference:'QA-Competing'});
  await ui("()=>action('activate')");
  await openOrder(reserve);await generate();await ui("()=>action('back-order')");
  await openOrder(competing);await ui("()=>action('advice')");
  before=await warehouse();
  await ui("()=>{const button=page().querySelector('[data-ws-action=\"generate-advice\"]');if(button&&!button.disabled)button.click();}");
  assert.deepEqual(await warehouse(),before,'insufficient available stock does not create advice or change order');
  await shot('65-warehouse-reservation-check');

  // Blocked orders cannot be released, including via a processing screen.
  await evaluate(`state.workspace.warehouse.orders.find(order=>order.id===${JSON.stringify(reserve)}).blocked=true;workspace.save();`);
  await openOrder(reserve);await ui("()=>action('release')");
  before=await warehouse();
  await ui("()=>{const button=page().querySelector('[data-ws-action=\"release-advice\"]');if(button&&!button.disabled)button.click();}");
  assert.deepEqual(await warehouse(),before,'blocked release is nonmutating');

  // A multi-order run validates combined demand and release eligibility before any mutation.
  const bulkA=await createOrder({qty:6,reference:'QA-Bulk-A'});
  await ui("()=>action('activate')");
  const bulkB=await createOrder({qty:6,reference:'QA-Bulk-B'});
  await ui("()=>{action('activate');action('advice');action('reset-selection');}");
  await ui(`()=>{set('[data-wh-process-select="${bulkA}"]',true);set('[data-wh-process-select="${bulkB}"]',true);}`);
  before=await warehouse();
  await ui("()=>action('generate-advice')");
  assert.deepEqual(await warehouse(),before,'combined shortage rejects the entire run without consuming a run number');
  await ui(`()=>{set('[data-wh-process-select="${bulkB}"]',false);action('generate-advice');action('back-order');workspace.go('warehouse-release-advice');action('reset-selection');set('[data-wh-process-select="${reserve}"]',true);set('[data-wh-process-select="${bulkA}"]',true);}`);
  before=await warehouse();
  await ui("()=>action('release-advice')");
  assert.deepEqual(await warehouse(),before,'blocked member rejects the entire release selection');
  await evaluate(`state.workspace.warehouse.orders.find(order=>order.id===${JSON.stringify(reserve)}).blocked=false;workspace.save();`);
  await ui("()=>action('release-advice')");
  result=await warehouse();
  assert.equal(result.orders.find(order=>order.id===reserve).status,'Released');
  assert.equal(result.orders.find(order=>order.id===bulkA).status,'Released');
  assert.equal(result.stocks['WH-MAIN']['MARBLE-01'].qty,109);
  await ui("()=>action('back-order')");
  assert(await evaluate(`!!document.querySelector('#page-warehouse-orders input[readonly][value="${bulkA}"]')`),'Back opens actual processed order rather than previously opened unrelated order');
  await ui("()=>workspace.go('warehouse-generate-advice')");
  assert.equal(await evaluate("!!document.querySelector('#page-warehouse-generate-advice #wh-process-result')"),false,'release report does not appear in Generate session');

  // Older saves gain reviewable legacy advice without reissuing or duplicating stock events.
  const oldStock=JSON.stringify(result.stocks),oldMovements=JSON.stringify(result.movements);
  await evaluate('delete state.workspace.warehouse.advice;delete state.workspace.warehouse.nextAdviceRun;workspace.save();');
  await cdp('Page.reload');await sleep(250);await ui("()=>workspace.go('warehouse-advice')");
  result=await warehouse();
  assert.equal(JSON.stringify(result.stocks),oldStock);
  assert.equal(JSON.stringify(result.movements),oldMovements);
  assert(result.advice.length>0&&result.advice.every(row=>row.legacy),'old orders have explicit legacy advice');
  const migrated=JSON.stringify(result.advice);
  await cdp('Page.reload');await sleep(250);await ui("()=>workspace.go('warehouse-advice')");
  assert.equal(JSON.stringify((await warehouse()).advice),migrated,'migration is stable across reload');

  // Mobile tables scroll locally and keep command/selection controls reachable.
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await ui("()=>workspace.go('warehouse-release-advice')");
  await shot('66-warehouse-release-mobile');
  assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+2'),'mobile page fits viewport');
  assert.equal(errors.length,0,JSON.stringify(errors));
  console.log('PASS warehouse project order, generate/cancel/reservation/atomic runs, release/cancel/block, picking, shipment, transfer/receipt/custody, legacy migration and mobile');
}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  socket?.close();browser.kill();await sleep(250);
  const resolved=path.resolve(profile),tempRoot=path.resolve(os.tmpdir())+path.sep;
  if(resolved.startsWith(tempRoot)&&path.basename(resolved).startsWith('ln-warehouse-qa-')) {
    try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}
  }
});
