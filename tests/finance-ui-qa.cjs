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


  for(const route of ['finance-types','finance-defaults','finance-accounts','finance-mapping','finance-credits','finance-integrations','finance-ledger']){
   await evaluate('workspace.go('+JSON.stringify(route)+')');
   assert.equal(await evaluate('document.querySelector("#page-'+route+' [data-finance-error]")?.textContent'),'');
   assert.equal(await evaluate('document.querySelector("#page-'+route+' .finance-guide")?.textContent.includes("????")'),false);
   await shot(route);
  }
  await evaluate('workspace.go("finance-mapping");document.querySelector("[data-fin-action=clone-mapping]").click()');
  await evaluate(`document.querySelector('[data-fin-action="edit-rule:0"]').click()`);
  assert.equal(await evaluate('document.getElementById("finMapAccount").value'),'610900');
  await evaluate('document.getElementById("finMapRevision").value="QA mapping review"');
  await evaluate('document.querySelector("[data-fin-action=save-rule]").click()');
  assert.equal(await evaluate('document.querySelector("#page-"+workspace.active()+" [data-finance-error]").textContent'),'');
  await evaluate('document.querySelector("[data-fin-action=check-mapping]").click()');
  assert.match(await evaluate('document.querySelector("#page-"+workspace.active()+" [data-finance-error]").textContent'), /Consistent/); 
  await evaluate('workspace.go("finance-credits");document.getElementById("finCreditNet").value="100";document.getElementById("finCreditReason").value="UI return";document.querySelector("[data-fin-action=register-credit]").click()');
  assert.equal(await evaluate('document.querySelector("#page-"+workspace.active()+" [data-finance-error]").textContent'),'');
  await evaluate('document.querySelector("[data-fin-action=post-credit]").click();document.querySelector("[data-fin-action=finalize-credit]").click()');
  assert.equal(await evaluate('lnFinanceEngine.data().creditNotes[0].status'),'Finalized');
  await shot('finance-credit-finalized');
  await evaluate('lnPrinting.show("credit",lnFinanceEngine.data().creditNotes[0].id);lnPrinting.preview()');
  assert.equal(await evaluate('document.querySelector("dialog[open]").textContent.includes("Credit Note PCN")'),true);
  assert.equal(await evaluate('document.querySelector("dialog[open]").textContent.includes("UI return")'),true);
  await shot('finance-credit-print');
  await evaluate('document.querySelector("dialog[open] [data-report-close]").click()');
  assert.equal(errors.length,0,JSON.stringify(errors));console.log('PASS all finance routes, clean Arabic, mapping edit/check and real UI credit finalization');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{socket?.close();browser.kill();await sleep(250);const resolved=path.resolve(profile),root=path.resolve(os.tmpdir())+path.sep;if(resolved.startsWith(root)&&path.basename(resolved).startsWith('ln-finance-qa-'))try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}});
