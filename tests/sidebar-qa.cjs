'use strict';
/* Focused desktop navigation QA. Run with Node and installed agent-browser. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {pathToFileURL} = require('node:url');
const session = 'ln-sidebar-qa-' + process.pid;
const output = process.env.LN_QA_SCREENSHOTS || path.resolve(__dirname, '../../../output/sidebar-qa');
fs.mkdirSync(output, {recursive:true});
const cli = process.env.AGENT_BROWSER_PATH || (process.platform === 'win32' ? path.join(process.env.APPDATA,'npm/node_modules/agent-browser/bin/agent-browser-win32-x64.exe') : 'agent-browser');
const commandLog = fs.mkdtempSync(path.join(os.tmpdir(),'ln-sidebar-command-'));
let serial = 0;
function run(...args) {
  // File handles prevent the CLI's background daemon from retaining a stdout pipe.
  const file=path.join(commandLog,String(++serial)+'.log'), fd=fs.openSync(file,'w');
  try {execFileSync(cli,['--session',session,...args],{windowsHide:true,timeout:40000,stdio:['ignore',fd,fd]});}
  finally {fs.closeSync(fd);}
  return fs.readFileSync(file,'utf8');
}
function read(expression) {return JSON.parse(JSON.parse(run('eval','-b',Buffer.from('JSON.stringify(' + expression + ')').toString('base64')).trim()));}
function checkLayout(width) {
  const geometry = read(`(() => {const n=document.querySelector('.ws-navigation').getBoundingClientRect(),m=document.querySelector('main.main').getBoundingClientRect(),t=document.querySelector('.tabs').getBoundingClientRect();return {nav:n.width,main:m.left,tabs:t.left,scroll:document.querySelector('.ws-nav-groups').scrollWidth,client:document.querySelector('.ws-nav-groups').clientWidth};})()`);
  assert.equal(geometry.nav,width);
  assert.equal(geometry.main,width);
  assert.equal(geometry.tabs,width);
  assert(geometry.scroll<=geometry.client,'Navigation has horizontal clipping');
}
function search(text) {run('fill','.ws-search input',text);}
function visibleRoutes() {return read(`[...document.querySelectorAll('[data-ws-nav]')].filter(b=>!b.hidden).map(b=>b.dataset.wsNav)`);}
function shot(name) {run('screenshot',path.join(output,name));}
try {
  run('open',process.env.LN_QA_URL || pathToFileURL(path.resolve(__dirname,'../index.html')).href);
  run('wait','--fn',`document.readyState==='complete' && typeof workspace !== 'undefined' && document.querySelector('[data-ws-nav=transactions]')?.getClientRects().length > 0`);
  run('set','viewport','1440','960');
  checkLayout(280);
  const expected=['start','assistant','printing','projects','warehouse-dashboard','warehouse-orders','warehouse-outbound-lines','warehouse-generate-advice','warehouse-advice','warehouse-release-advice','shipments','warehouse-inbound-lines','receipts','inventory','custody','finance-types','finance-defaults','finance-accounts','finance-mapping','finance-integrations','finance-ledger','finance-credits','transactions','batch-bank','finalization','invoice','ap-inquiry','inquiry','ar-inquiry','invoicing','sales','billing'];
  assert.deepEqual([...new Set(read(`[...document.querySelectorAll('[data-ws-nav]')].map(b=>b.dataset.wsNav)`))].sort(),expected.sort());
  assert.equal(read(`document.querySelectorAll('[data-ws-nav=finalization]').length`),2);
  shot('01-expanded-1440.png');
  const expansion = read(`[...document.querySelectorAll('.ws-nav-groups details')].map(d=>d.open)`);
  search('tfacp2600m000');
  assert.deepEqual(visibleRoutes(),['invoice']);
  search('assistant');
  assert.deepEqual(visibleRoutes(),['assistant']);
  search('zz-nonexistent-session');
  assert.deepEqual(visibleRoutes(),[]);
  assert.equal(read(`document.querySelector('.ws-nav-no-results').hidden`),false);
  shot('02-no-results-1440.png');
  search('');
  assert.deepEqual(read(`[...document.querySelectorAll('.ws-nav-groups details')].map(d=>d.open)`),expansion);
  run('click','.ws-menu-toggle');
  checkLayout(50);
  assert.equal(read(`document.querySelector('.ws-menu-toggle').getAttribute('aria-expanded')`),'false');
  shot('03-rail-1440.png');
  run('click','[data-ws-module=warehouse] > summary');
  checkLayout(280);
  assert.equal(read(`document.querySelector('[data-ws-module=warehouse]').open`),true);
  run('click','[data-ws-nav=warehouse-orders]');
  assert.equal(read(`workspace.active()`),'warehouse-orders');
  shot('04-warehouse-tree-1440.png');
  // Search locates deep sessions independently of scroll position, then real clicks navigate.
  for (const [id,label] of [['invoice','Purchase Invoice Entry'],['transactions','Transactions'],['finalization','Finalization Run Number'],['inquiry','Invoice Inquiry'],['sales','Manual Sales Invoices']]) {
    search(label);
    run('click','[data-ws-nav='+id+']');
    assert.equal(read(`workspace.active()`),id);
    assert.equal(read(`document.querySelector('[data-ws-nav=${id}]').getAttribute('aria-current')`),'page');
    search('');
    assert.equal(read(`(() => {let d=document.querySelector('[data-ws-nav=${id}]').closest('details');while(d){if(!d.open)return false;d=d.parentElement.closest('details');}return true;})()`),true,'Active session path must remain open after search clear');
  }
  run('set','viewport','1920','1080');
  checkLayout(280);
  search('Invoice Inquiry');
  run('click','[data-ws-nav=inquiry]');
  search('');
  shot('05-financial-tree-1920.png');
  run('click','.ws-menu-toggle');
  run('click','#tab-invoice');
  assert.equal(read(`workspace.active()`),'invoice');
  checkLayout(50);
  shot('06-rail-invoice-1920.png');
  run('click','.ws-menu-toggle');
  // Keyboard activation uses the same native module summary interaction.
  run('focus','[data-ws-module=warehouse] > summary');
  const before=read(`document.querySelector('[data-ws-module=warehouse]').open`);
  run('press','Enter');
  assert.equal(read(`document.querySelector('[data-ws-module=warehouse]').open`),!before);
  console.log('PASS: desktop sidebar routes, hierarchy, search/clear, no-results, keyboard, active state, icon rail, and page geometry at1440/1920.');
} finally {
  try {run('close');} catch {}
  const resolvedLog=path.resolve(commandLog),tempRoot=path.resolve(os.tmpdir());
  if(path.dirname(resolvedLog)===tempRoot && path.basename(resolvedLog).startsWith('ln-sidebar-command-')) {
    try {fs.rmSync(resolvedLog,{recursive:true,force:true});} catch {}
  }
}
