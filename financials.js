'use strict';

(() => {
  const {register, go, head, btn, refresh} = workspace;
  const esc = escapeHtml;
  const bankTypes = {
    payment:'Payment Transaction', receipt:'Receipt Transaction',
    advance:'Advance Payment', unallocated:'Unallocated Payment',
    advanceReceipt:'Advance Receipt', unallocatedReceipt:'Unallocated Receipt',
    journal:'Journal'
  };
  const banks = Array.from($('bankAccount').options).map(option => option.value).filter(Boolean);
  const cashOpening = 2500000;
  const bankOpening = 15000000;
  const companyNumber = '2000';
  const deductionKeys = ['discount','surcharge','difference','commission'];
  const deductionLabels = {discount:'Discount Amount',surcharge:'Late Payment Surcharge Amount',difference:'Payment Difference',commission:'Factoring Commission Amount'};
  const zeroDeductions = () => ({discount:0,surcharge:0,difference:0,commission:0});
  const cashFlowReasons = [['OPERAT','Operating'],['INVEST','Investing'],['FINANC','Financing']];
  let selectedBatch = '', selectedSales = '', selectedBilling = '', salesDraft = null;
  let selectedTypeCode = '', editingBankLine = '';
  const finalizationFilters = {type:'',includeFinalized:false,query:''};
  let finalizationMissingInvoice='';
  let bankDraft = null;
  let newTransactionCategory = 'Cash';
  let bankDraftKey = '';
  const bankDocumentDrafts = new Map();
  let bankTab = 'lines', bankGridScroll = 0, salesTab = 'common';
  const finance = () => {
    const db = workspace.data();
    db.finance ||= {batches:[], sales:[], billing:[], journal:[], credits:[]};
    normalizeManual(db.finance); normalizeWorkflow(db.finance); return db.finance;
  };
  const save = () => workspace.save();
  const clone = value => JSON.parse(JSON.stringify(value));
  const field = (label, content, help = '', extra = '') => {
    const id = content.match(/\bid="([^"]+)"/)?.[1];
    return `<div class="ws-field ${extra}"><label${id ? ' for="'+esc(id)+'"' : ''}>${label}</label>${content}${help ? '<span class="hint" dir="rtl">'+help+'</span>' : ''}</div>`;
  };
  const input = (id, value = '', attrs = '') =>
    `<input id="${id}" value="${esc(value)}" ${attrs}>`;
  const select = (id, choices, selected = '', attrs = '') =>
    `<select id="${id}" ${attrs}>${choices.map(choice => `<option value="${esc(choice[0])}"${choice[0]===selected?' selected':''}>${esc(choice[1])}</option>`).join('')}</select>`;
  const panel = (title, content, actions = '') =>
    `<section class="ws-panel"><header class="ws-panel-title"><span>${title}</span><div class="ws-toolbar">${actions}</div></header>${content}</section>`;
  const table = (columns, rows, empty = 'No records found.', config = {}) =>
    `<div class="ws-table-wrap" ${config.id?'id="'+config.id+'"':''}><table class="ws-table${config.className?' '+config.className:''}" ${config.width?'style="min-width:'+config.width+'px"':''}><thead><tr>${columns.map(column=>'<th>'+column+'</th>').join('')}</tr></thead><tbody>${rows || '<tr><td class="ws-empty" colspan="'+columns.length+'">'+empty+'</td></tr>'}</tbody></table></div>`;
  const status = (value, color = '') => `<span class="ws-status ${color}">${esc(value)}</span>`;
  const help = message => `<div class="ws-help" dir="rtl" lang="ar">${message}</div>`;
  const error = message => {
    const alertBox = document.querySelector('#page-' + workspace.active() + ' [data-finance-error]');
    if (alertBox) alertBox.textContent = message;
  };
  const errorBox = '<div class="ws-error" data-finance-error role="alert"></div>';
  const form = content => `<div class="ws-panel-body"><div class="ws-form">${content}</div></div>`;
  const action = (container, handler) => container.onclick = event => {
    const button = event.target.closest('[data-ws-action]');
    if (button) handler(button.dataset.wsAction);
  };
  function nextId(prefix, records) {
    const used = new Set(records.map(item => item.id));
    let count = 1;
    while (used.has(prefix + String(count).padStart(4,'0'))) count++;
    return prefix + String(count).padStart(4,'0');
  }
  function validAmount(raw) {
    const n = Number(raw);
    return raw !== '' && Number.isFinite(n) && n > 0 && Number.isSafeInteger(Math.round(n * 100)) &&
      Math.abs(n * 100 - Math.round(n * 100)) < 0.00001;
  }
  function validDate(date) {return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today();}
  function deductionSum(line) {
    const deductions=line.deductions||zeroDeductions();
    return (deductions.discount||0)+(deductions.difference||0)+(deductions.commission||0)-(deductions.surcharge||0);
  }
  function settlementAmount(line) {return line.amount+deductionSum(line);}
  function invoiceDocType(type,invoiceId='') {
    const invoice=(type==='receipt'?state.receivables.invoices:state.invoices).find(item=>item.id===invoiceId);
    return invoice?.typeCode||invoice?.accountingDocument?.split('/')[0].trim()||window.lnFinanceUI?.allowedTypes(type==='receipt'?'Sales Invoices':'Purchase Invoices')[0]?.code||'—';
  }
  function localTime() {return new Date().toTimeString().slice(0,5);}
  function dueDate(date,days=30) {
    const due=new Date(date+'T12:00:00');
    due.setDate(due.getDate()+Number(days));
    return [due.getFullYear(),String(due.getMonth()+1).padStart(2,'0'),String(due.getDate()).padStart(2,'0')].join('-');
  }
  function currentBatch() {
    const records = finance().batches;
    return records.find(item => item.id === selectedBatch) || records.at(-1);
  }
  const typeCategory = type => type==='PurchaseInvoice'?'Purchase Invoices':type;
  const entryCategory = category => category==='Purchase Invoices'?'PurchaseInvoice':category;
  function batchTypes(batch) {
    if(!batch)return [];
    if(!Array.isArray(batch.transactionTypes))batch.transactionTypes=[];
    if(batch.typeCode&&!batch.transactionTypes.some(type=>type.code===batch.typeCode))batch.transactionTypes.unshift({code:batch.typeCode,category:typeCategory(batch.type),controlAmount:batch.controlAmount||0});
    return batch.transactionTypes;
  }
  const hasCategory=(batch,category)=>batchTypes(batch).some(type=>type.category===typeCategory(category))||batch.type===category;
  function selectedType(batch) {const types=batchTypes(batch);return types.find(type=>type.code===selectedTypeCode)||types[0]||null;}
  function lineTypeCode(batch,line) {return line.typeCode||batch.documents.find(doc=>doc.id===line.documentId)?.typeCode||(line.type==='registration'?state.invoices.find(invoice=>invoice.id===line.invoice)?.typeCode:'')||batch.typeCode||'';}
  const typeLines=(batch,code)=>batch.lines.filter(line=>lineTypeCode(batch,line)===code);
  function selectType(batch,code){const row=batchTypes(batch).find(type=>type.code===code);selectedTypeCode=row?.code||batchTypes(batch)[0]?.code||'';selectedBatch=batch.id;return row;}
  function ensureBatchType(batch,code,category) {
    let type=batchTypes(batch).find(type=>type.code===code);
    if(!type){type={code,category,controlAmount:0};batch.transactionTypes.push(type);}
    if(!batch.typeCode){batch.typeCode=code;batch.type=entryCategory(category);}
    selectedTypeCode=code;return type;
  }
  function updateBatchStatus(batch){if(batch.status!=='Finalized')batch.status=batchTypes(batch).length&&batchTypes(batch).every(type=>typeLines(batch,type.code).length)?'Ready':'Free';}
  function newBatch() {
    const batch = {id:nextId('FB-', finance().batches), date:today(), reference:'', type:'', status:'Free', lines:[],documents:[],nextLine:1};
    finance().batches.push(batch);
    selectedBatch = batch.id; selectedTypeCode=''; editingBankLine=''; save(); return batch;
  }
  function batchAmount(batch) {return batch.lines.reduce((sum,line)=>sum+line.amount,0);}
  function bankBalance(bank) {
    const receipts = state.receivables.receipts.filter(line=>line.bank===bank && !line.sourceCredit).reduce((s,line)=>s+(line.bankAmount??line.amount),0);
    const credits = finance().credits.filter(line=>line.bank===bank).reduce((s,line)=>s+line.amount,0);
    const payments = state.payments.filter(line=>line.bank===bank).reduce((s,line)=>s+(line.bankAmount??line.amount),0);
    const journal = finance().journal.filter(line=>line.bank===bank).reduce((s,line)=>s+(line.direction==='deposit'?line.amount:-line.amount),0);
    return bankOpening + receipts + credits - payments + journal;
  }
  function cashBalance() {
    return cashOpening + finance().journal.reduce((sum,line)=>sum+(line.direction==='withdraw'?line.amount:-line.amount),0);
  }
  function referenceUsed(bank, reference) {
    return bankReferenceRecorded(bank,reference);
  }
  function openBank() {
    const batch = currentBatch();
    const type=selectedType(batch);
    if(type?.category==='Purchase Invoices')return openPurchaseEntry(batch.id,type.code);
    if(type?.category==='Sales Invoices')return reviewSalesBatch(batch,type.code);
    if(type?.category!=='Cash') {error('Select a configured Cash transaction type first.');return;}
    selectedBatch = batch.id; selectedTypeCode=type.code;bankDraft = null;editingBankLine='';bankTab='lines';bankGridScroll=0;go('batch-bank');
  }
  function updateBatchHeader(batch) {
    if(batch.status==='Finalized'||batch.generatedBy==='Sales Invoicing')return true;
    const date = $('wsBatchDate').value;
    if(dateIssue(date)){error(dateIssue(date));return false;}
    // Manual numbering belongs to document entry; preserve stored numbering here.
    batch.date = date; batch.reference = $('wsBatchReference').value.trim(); batch.access=$('wsBatchAccess').value;
    document.querySelectorAll('#page-transactions [data-type-control]').forEach(control=>{const type=batchTypes(batch).find(type=>type.code===control.dataset.typeControl);if(type)type.controlAmount=cents(control.value);});
    if(batchTypes(batch)[0])batch.controlAmount=batchTypes(batch)[0].controlAmount;return true;
  }
  const periodPair=(id,date)=>`<div class="ws-period-pair">${input(id+'Year',date.slice(0,4),'readonly aria-label="Period year"')}<span>/</span>${input(id,date.slice(5,7),'readonly aria-label="Period"')}</div>`;
  function invoiceFinancialBatch(invoice) {
    if(!invoice)return null;
    const batches=finance().batches;
    const approval=batches.find(batch=>batch.id===invoice.approvalBatchId);
    const registration=batches.find(batch=>batch.id===invoice.registrationBatchId);
    return approval&&approval.status!=='Finalized'?approval:registration&&registration.status!=='Finalized'?registration:approval||registration||null;
  }
  function openInvoiceBatch(invoiceId,batchId='') {
    const invoice=state.invoices.find(item=>item.id===invoiceId);
    const batch=batchId?finance().batches.find(item=>item.id===batchId&&hasCategory(item,'PurchaseInvoice')&&item.lines.some(line=>line.invoice===invoiceId)&&(invoice?.registrationBatchId===item.id||invoice?.approvalBatchId===item.id)):invoiceFinancialBatch(invoice);
    if(!batch){showToast('This invoice has no linked financial batch.');return false;}
    selectedInquiry=invoice.id;selectedBatch=batch.id;selectedTypeCode=invoice.typeCode||batch.typeCode;transactionTypeDraft=false;bankDraft=null;
    go('transactions');return true;
  }
  function reviewPurchaseBatch(batch) {
    const ids=[...new Set(batch.lines.map(line=>line.invoice).filter(id=>state.invoices.some(invoice=>invoice.id===id)))];
    if(!ids.length){error('No saved purchase invoice is linked to this batch.');return false;}
    selectedInquiry=ids.includes(selectedInquiry)?selectedInquiry:ids.at(-1);
    // A previous search must not hide the invoice opened from its batch.
    clearFilters();go('inquiry');return true;
  }
  function salesFinancialState(value) {
    const invoice=typeof value==='string'?state.receivables.invoices.find(item=>item.id===value):value;
    const batch=invoice?finance().batches.find(item=>item.id===invoice.financialBatchId):null;
    return {batchId:batch?.id||'',status:batch?.status||(invoice?.manualId?'Legacy — batch unavailable':'Legacy'),finalizationStatus:batch?(batch.status==='Finalized'?'Finalized':'Not Finalized'):invoice?.manualId?'Legacy — batch unavailable':'Legacy',runNumber:batch?.finalizationRun||'',legacy:!!batch?.legacySales||(!batch&&!!invoice?.manualId)};
  }
  function openSalesBatch(value) {
    const invoice=typeof value==='string'?state.receivables.invoices.find(item=>item.id===value):value;
    const batch=invoice?finance().batches.find(item=>item.id===invoice.financialBatchId):null;
    if(!batch){showToast('No financial batch is available for this historical invoice.');return false;}
    selectedSales=invoice.id;selectedBatch=batch.id;selectedTypeCode=invoice.typeCode||batch.typeCode;transactionTypeDraft=false;go('transactions');return true;
  }
  function openSalesInvoice(value) {
    const invoice=typeof value==='string'?state.receivables.invoices.find(item=>item.id===value):value;
    const manual=finance().sales.find(item=>item.id===invoice?.manualId);
    if(!manual){showToast('The manual source document is unavailable for this invoice.');return false;}
    selectedSales=invoice.id;salesDraft=clone(manual);salesHeaderTab='common';selectedManualLines.clear();go('sales');return true;
  }
  function reviewSalesBatch(batch,code='') {
    const ids=new Set((code?typeLines(batch,code):batch.lines).filter(line=>line.type==='sales-registration').map(line=>line.invoice));
    const invoices=state.receivables.invoices.filter(invoice=>ids.has(invoice.id)&&invoice.financialBatchId===batch.id);
    const invoice=invoices.find(item=>item.id===selectedSales)||invoices.at(-1);
    if(!invoice){error('No posted sales invoice is linked to this batch.');return false;}
    if(invoices.length===1)return openSalesInvoice(invoice);
    reviewFilters.ar={party:'',invoice:'',includePaid:true,batchId:batch.id};go('ar-inquiry');return true;
  }
  function openFinalization({invoiceId='',batchId=''}={}) {
    const invoice=state.invoices.find(item=>item.id===invoiceId);
    const batch=batchId?finance().batches.find(item=>item.id===batchId):invoiceFinancialBatch(invoice);
    selectedBatch=batch?.id||'';
    finalizationMissingInvoice=invoiceId&&!batch?invoiceId:'';
    finalizationFilters.type=batch?.type||'';
    finalizationFilters.query='';
    finalizationFilters.includeFinalized=batch?.status==='Finalized';
    go('finalization');
    if(invoiceId&&!batch)error('This historical invoice has no linked financial batch. No new batch was created.');
  }
  function finalizationState(batch) {
    return batch.status==='Finalized'?'Finalized Successfully':'Free';
  }
  function renderFinalization(container) {
    const records=finance().batches.filter(batch=>(!finalizationFilters.type||hasCategory(batch,finalizationFilters.type))&&
      (finalizationFilters.includeFinalized||batch.status!=='Finalized')&&
      (!finalizationFilters.query||[batch.id,batch.reference,...batch.lines.map(line=>line.invoice||'')].join(' ').toLowerCase().includes(finalizationFilters.query.toLowerCase())));
    const batch=finalizationMissingInvoice?null:records.find(item=>item.id===selectedBatch)||records.find(item=>item.status==='Ready')||records[0]||null;
    if(batch)selectedBatch=batch.id;
    const done=batch?.status==='Finalized';
    const issue=batch&&!done?batchIssue(batch):'';
    const linked=batch?batch.lines.filter(line=>line.type==='registration').map(line=>({line,invoice:state.invoices.find(item=>item.id===line.invoice)})):[];
    const salesLinked=batch?batch.lines.filter(line=>line.type==='sales-registration').map(line=>({line,invoice:state.receivables.invoices.find(item=>item.id===line.invoice)})):[];
    const metadata=field('Year',input('wsFinalizeYear',batch?.date.slice(0,4)||today().slice(0,4),'readonly'))+
      field('Finalization Run Number',input('wsFinalizeRunNumber',batch?.finalizationRun||'Not assigned','readonly'))+
      field('Finalization Run Status',input('wsFinalizeRunStatus',done?'Finalized Successfully':batch?'Free':'No batch selected','readonly'));
    const auditFields=field('Created by',input('wsFinalizeCreatedBy',batch?'practice.user':'','readonly'))+
      field('Date Created',input('wsFinalizeCreatedDate',batch?.date||'','readonly'))+
      field('Finalized by',input('wsFinalizeUser',done?'practice.user':'','readonly'))+
      field('Date of Finalization',input('wsFinalizeDate',batch?.finalized||'','readonly'));
    const rows=records.map(item=>`<tr data-finalization-batch="${esc(item.id)}" class="${item.id===batch?.id?'ws-row-selected':''}">
      <td class="ws-select-cell"><input type="radio" name="finalizationBatch" value="${esc(item.id)}" ${item.id===batch?.id?'checked':''} aria-label="Select batch ${esc(item.id)}"></td>
      <td>${esc(item.date.slice(0,4))}</td><td><button type="button" class="btn link" data-ws-action="select-finalization:${esc(item.id)}">${esc(item.id)}</button></td>
      <td>${esc(batchTypes(item).map(type=>type.code).join(', ')||'—')}<span class="ws-cell-detail">${esc([...new Set(batchTypes(item).map(type=>type.category))].join(', ')||'No type')}</span></td>
      <td>${esc(item.reference||item.lines.map(line=>line.invoice).filter(Boolean).join(', ')||'—')}</td><td>${esc(item.date)}</td>
      <td>${status(item.status,item.status==='Finalized'?'success':item.status==='Ready'?'success':'pending')}</td>
      <td>${status(finalizationState(item),item.status==='Finalized'?'success':'pending')}</td><td>${esc(item.finalizationRun||'—')}</td>
      <td class="numeric">${money(batchAmount(item))}</td><td>${btn('Open','open-finalization-batch:'+item.id)}</td></tr>`).join('');
    const invoiceRows=linked.map(({line,invoice})=>`<tr><td>${invoice?`<button type="button" class="btn link" data-ws-action="review-finalization-invoice:${esc(invoice.id)}">${esc(invoice.id)}</button>`:esc(line.invoice)+' · Missing'}</td>
      <td>${esc(invoice?supplierName(invoice.supplier):'—')}</td><td>${esc(invoice?.accountingDocument||'—')}</td>
      <td>${line.approvalOnly?'Approval':'Registration'}</td><td>${esc(invoice?.registrationStatus||'—')}</td>
      <td class="numeric">${money(invoice?.total||0)}</td><td class="numeric">${invoice?.type==='cost'?money(invoice.net-invoice.lines.reduce((sum,item)=>sum+item.amount,0)):'—'}</td>
      <td>${status(done?'Finalized':invoice?.registrationFinalized&&!line.approvalOnly?'Finalized':'Pending',done?'success':'pending')}</td></tr>`).join('');
    container.innerHTML=head('Finalization Run Number','tfgld1609m000','Financials / General Ledger / Finalization',
      btn('Refresh','refresh-finalization')+btn('Open Transactions','open-selected-finalization',false,!batch)+
      btn('Finalization Report','finalization-report',false,!done)+btn('Finalize…','finalize-selected',true,!batch||done||!!issue))+
      help('اختار باتش الفاتورة وراجع المستندات، ثم Finalize… واختار Display أو File واضغط Continue. ترحيل باتش تسجيل الفاتورة لا يسجل سدادًا ولا يحرك رصيد البنك. التدريب بينفذ باتش واحد في كل Run.')+
      errorBox+(finalizationMissingInvoice?`<div class="ws-finalization-readiness ws-finalization-blocked"><strong>${esc(finalizationMissingInvoice)}</strong><span>This historical invoice has no linked financial batch. No batch is selected or created. You may explicitly select another batch below.</span></div>`:'')+`<section class="ws-batch-head ws-finalization-head"><div class="ws-batch-group"><h2>Finalization Run</h2><div class="ws-form">${metadata}</div></div><div class="ws-batch-group"><h2>Run Information</h2><div class="ws-form">${auditFields}</div></div></section>`+
      panel('Batches by Finalization Run',`<div class="ws-finalization-filters">
        ${field('Transaction Category',select('wsFinalizationCategory',[['PurchaseInvoice','Purchase Invoices'],['Sales Invoices','Sales Invoices'],['Cash','Cash / Bank'],['','All categories']],finalizationFilters.type))}
        ${field('Batch / Invoice',input('wsFinalizationSearch',finalizationFilters.query,'type="search" placeholder="Find batch or invoice"'))}
        <label class="ws-finalization-check"><input id="wsFinalizationShowFinalized" type="checkbox" ${finalizationFilters.includeFinalized?'checked':''}> Show finalized batches</label>
        <span class="ws-grid-count">${records.length} records · ${batch?'1 selected':'0 selected'}</span></div>`+
      table(['Select','Fiscal Year','Batch','Transaction Type','Batch Reference','Entry Date','Batch Status','Finalization Status','Run Number','Total (SAR)',''],rows,'No financial batches match this selection. Register a purchase invoice, post a sales invoice or save bank documents first.',{className:'ws-finalization-table',width:1200}))+
      (batch?`<div class="ws-finalization-readiness ${issue?'ws-finalization-blocked':''}" role="status"><strong>${done?'Finalized Successfully':issue?'Not ready for finalization':'Ready for finalization'}</strong><span>${esc(done?(batch.finalizationRun?'Run '+batch.finalizationRun+' · '+batch.finalized:'Historical finalized posting · original run unavailable')+' · This batch is read-only.':issue||'Batch '+batch.id+' will be validated again when you press Continue. A run number is assigned only after successful finalization.')}</span></div>`:'')+
      (salesLinked.length?panel('Sales Invoice Documents',table(['Invoice','Invoice-to Business Partner','Accounting Document','Invoice Status','Invoice Total (SAR)','Batch Finalization'],salesLinked.map(({line,invoice})=>`<tr><td>${btn(invoice?.id||line.invoice,'review-finalization-sales:'+line.invoice)}</td><td>${esc(invoice?arCustomerName(invoice.customer):'Missing')}</td><td>${esc(invoice?.accountingDocument||'—')}</td><td>${status('Posted')}</td><td class="numeric">${money(invoice?.total||line.amount)}</td><td>${status(done?'Finalized':'Not Finalized',done?'success':'pending')}</td></tr>`).join(''))):linked.length?panel('Purchase Invoice Documents',table(['Invoice','Supplier','Accounting Document','Stage','Invoice Status','Invoice Total (SAR)','Amount Unassigned','Batch Finalization'],invoiceRows)):
        batch?panel('Selected Batch',`<div class="ws-panel-body">${esc(batch.type==='Cash'?'Cash / Bank batch: finalize saved bank documents separately from invoice registration.':'There are no linked purchase invoice documents in this batch.')}</div>`):'')+
      workflowDialogs();
    action(container,command=>{
      if(command==='continue-finalize'){const target=finance().batches.find(item=>item.id===$('wsFinalizeDevice').dataset.batch);const output=$('wsFinalizeOutput').value;$('wsFinalizeDevice').close();return commitBatch(target,output);}
      if(command==='cancel-finalize')return $('wsFinalizeDevice').close();
      if(command==='close-report')return $('wsAuditReport').close();
      if(command==='refresh-finalization')return refresh();
      if(command==='finalize-selected')return finalizeBatch(batch);
      if(command==='finalization-report'&&done)return showAuditReport(batch,'Display');
      if(command==='open-selected-finalization'&&batch){selectedBatch=batch.id;return go('transactions');}
      if(command.startsWith('select-finalization:')){finalizationMissingInvoice='';selectedBatch=command.slice('select-finalization:'.length);return refresh();}
      if(command.startsWith('open-finalization-batch:')){selectedBatch=command.slice('open-finalization-batch:'.length);return go('transactions');}
      if(command.startsWith('review-finalization-invoice:')){selectedInquiry=command.slice('review-finalization-invoice:'.length);renderInquiry();return go('inquiry');}
      if(command.startsWith('review-finalization-sales:'))return openSalesInvoice(command.slice('review-finalization-sales:'.length));
    });
    container.querySelectorAll('[name="finalizationBatch"]').forEach(control=>control.onchange=()=>{finalizationMissingInvoice='';selectedBatch=control.value;refresh();});
    $('wsFinalizationCategory').onchange=event=>{finalizationMissingInvoice='';finalizationFilters.type=event.target.value;selectedBatch='';refresh();};
    $('wsFinalizationShowFinalized').onchange=event=>{finalizationFilters.includeFinalized=event.target.checked;refresh();};
    $('wsFinalizationSearch').onchange=event=>{finalizationFilters.query=event.target.value.trim();refresh();};
  }
  let transactionTypeDraft=false;
  const transactionIcon=name=>{
    const paths={save:'M3 2h11l3 3v13H3z M6 2v6h8V2 M6 18v-7h8v7',undo:'M5 5H1V1 M1 5a8 8 0 1 1 1 9',new:'M4 2h8l4 4v12H4z M12 2v5h5 M1 11h8 M5 7v8',copy:'M6 2h10v12 M3 5h10v13H3z',remove:'M3 5h14 M6 5V2h8v3 M5 5l1 13h8l1-13',refresh:'M16 5A8 8 0 1 0 18 12 M16 1v5h-5',print:'M5 6V2h10v4 M5 14H2V7h16v7h-3 M5 11h10v7H5z',find:'M13 13l5 5 M15 8A7 7 0 1 1 1 8a7 7 0 0 1 14 0',first:'M3 3v14 M15 3l-7 7 7 7',prev:'M13 3l-7 7 7 7',next:'M6 3l7 7-7 7',last:'M16 3v14 M4 3l7 7-7 7',entry:'M2 10h14 M11 5l5 5-5 5',lookup:'M1 4h8 M1 8h6 M1 12h5 M14 14l4 4 M16 10a4 4 0 1 1-8 0 4 4 0 0 1 8 0'};
    return '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="'+(paths[name]||paths.entry)+'"/></svg>';
  };
  const transactionTool=(label,command,icon,disabled=false)=>'<button type="button" class="ln-tool" title="'+esc(label)+'" aria-label="'+esc(label)+'" data-ws-action="'+command+'" '+(disabled?'disabled':'')+'>'+transactionIcon(icon)+'</button>';
  function renderTransactions(container) {
    container.dataset.lnNative='true';
    let batch=currentBatch();if(!batch)batch=newBatch();selectedBatch=batch.id;
    const done=batch.status==='Finalized',generated=batch.generatedBy==='Sales Invoicing',lock=done||generated?'disabled':'';
    const types=batchTypes(batch),selected=selectedType(batch);selectedTypeCode=selected?.code||'';
    const configured=['Cash','Purchase Invoices'].flatMap(category=>window.lnFinanceUI?.allowedTypes(category)||[]);
    const available=generated?[]:configured.filter(type=>!types.some(row=>row.code===type.code));
    const issue=!done&&batch.lines.length?batchIssue(batch):'Enter and save transactions before finalization.';
    const canFinalize=!done&&batch.lines.length>0&&!transactionTypeDraft;
    const command=(label,name,disabled=false)=>'<button type="button" data-ws-action="'+name+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
    const menu=(label,items)=>'<details class="ln-command-menu"><summary>'+label+'</summary><div>'+items+'</div></details>';
    const toolbar=grid=>'<div class="ln-toolbar '+(grid?'ln-grid-toolbar':'')+'">'+
      (grid?'':transactionTool('Save and Close','save-close','save',done)+transactionTool('Save','save','save',done)+transactionTool('Undo','refresh','undo'))+
      transactionTool(grid?'New Transaction Type (Ctrl+N)':'New Batch (Ctrl+Insert)',grid?'type':'new','new',grid&&(done||!available.length||transactionTypeDraft))+
      transactionTool('Duplicate','unsupported','copy',true)+transactionTool(grid?'Delete selected transaction type':'Delete','delete-type','remove',!grid||done||!selected||typeLines(batch,selected.code).length>0)+transactionTool('Refresh','refresh','refresh')+transactionTool('Print','print','print')+transactionTool('Find','batch-lookup','find')+
      '<span class="ln-toolbar-separator"></span>'+transactionTool('First batch','first','first',grid)+transactionTool('Previous batch','prev','prev',grid)+transactionTool('Next batch','next','next',grid)+transactionTool('Last batch','last','last',grid)+'<span class="ln-toolbar-separator"></span>'+
      menu('Views',command('Refresh','refresh'))+menu('References',command('Financial Batches','batch-lookup')+command('Invoice Inquiry','invoice-inquiry',!['Purchase Invoices','Sales Invoices'].includes(selected?.category)||!typeLines(batch,selected?.code).length))+
      menu('Actions',(grid?command('New Transaction Type (Ctrl+N)','type',done||!available.length||transactionTypeDraft):command('New Batch (Ctrl+Insert)','new'))+command('Transaction Entry (Ctrl+Shift+Y)','open-bank',!selected)+(!grid?command('Finalize…','finalize',!canFinalize):''))+
      (grid?'':'<button type="button" class="ln-finalize" data-ws-action="finalize" title="'+esc(done?'This batch is already finalized.':issue||'Finalize this Ready financial batch')+'" '+(!canFinalize?'disabled':'')+'>Finalize&#8230;</button>')+'</div>';
    const badge=(id,value)=>'<div class="ln-value-box"><span class="ln-state-pill">'+esc(value)+'</span><span aria-hidden="true">&#9662;</span><input id="'+id+'" type="hidden" value="'+esc(value)+'"></div>';
    const headerFields=field('Transaction Entry Date',input('wsBatchDate',batch.date,'type="date" '+lock))+
      field('Fiscal Year','<div class="ln-year">'+input('wsBatchYear',batch.date.slice(0,4),'readonly')+'<span>FY'+esc(batch.date.slice(2,4))+'</span></div>')+
      field('Batch','<div class="ln-batch-lookup">'+input('wsBatchNumber',batch.id,'readonly')+transactionTool('Financial Batches','batch-lookup','lookup')+'</div>')+
      field('Batch Reference',input('wsBatchReference',batch.reference,lock))+
      field('Fiscal Period',periodPair('wsBatchPeriod',batch.date))+field('Reporting Period',periodPair('wsReportingPeriod',batch.date))+field('Tax Period',periodPair('wsTaxPeriod',batch.date));
    const infoFields=field('Batch Status',badge('wsBatchStatus',batch.status))+
      '<div class="ws-field ln-modifiable"><span></span><label><input type="checkbox" disabled '+(done||generated?'':'checked')+'> Batch Modifiable</label></div>'+
      field('User',input('wsBatchUser','practice.user','readonly'))+
      field('Access','<div class="ln-access-box"><span class="ln-access-pill">'+esc(batch.access||'All Users')+'</span><span aria-hidden="true">&#9662;</span>'+select('wsBatchAccess',[['All Users','All Users'],['Current User','Current User']],batch.access||'All Users',lock)+'</div>')+
      field('Finalization Run Number',input('wsBatchRun',batch.finalizationRun||'0','readonly'))+
      field('Finalization Status',badge('wsFinalizeStatus',finalizationState(batch)))+
      field('Finalization Date',input('wsFinalizationDate',batch.finalized||'','readonly'));
    const rows=types.map(type=>{
      const active=type.code===selectedTypeCode,entered=typeLines(batch,type.code).length>0;
      const definition=window.lnFinanceEngine.data().types.find(item=>item.code===type.code);
      const name=type.category==='Purchase Invoices'?'Purchase Invoice Entry':type.category==='Sales Invoices'?'Manual Sales Invoice':'Bank Transactions';
      const state=done?'Finalized':entered?'Ready':'Free';
      const rowIssue=done?'Finalized Successfully':entered?typeIssue(batch,type)||'Ready to finalize (if no error in background)':'Enter and save transactions.';
      const choices=configured.filter(item=>!types.some(row=>row.code===item.code&&row!==type));
      const codeCell=active&&!entered&&!done?select('wsTypeCode',[['','Select type'],...choices.map(item=>[item.code,item.code+' · '+item.description+' · '+item.category])],type.code,'aria-label="Transaction Type code"'): '<span>'+esc(type.code)+'</span>'+(active?input('wsTypeCode',type.code,'type="hidden" aria-label="Transaction Type code" '+(entered||done?'disabled':'')):'');
      return '<tr '+(active?'id="wsTypeRow" class="ws-row-selected"':'')+' data-transaction-code="'+esc(type.code)+'"><td class="ln-row-selection"><input type="checkbox" '+(active?'id="wsTypeSelected" checked':'')+' data-select-type="'+esc(type.code)+'" aria-label="Select transaction type '+esc(type.code)+'"><button type="button" class="ln-tool" title="Transaction Entry - '+name+'" aria-label="Transaction Entry - '+name+'" data-ws-action="'+(active?'open-bank':'open-type:'+esc(type.code))+'">'+transactionIcon('entry')+'</button></td>'+
        '<td class="ln-code-cell" tabindex="0" aria-label="Transaction Type '+esc(type.code)+'">'+codeCell+(active&&!entered&&!done?'<button type="button" class="ln-type-lookup" data-ws-action="type-lookup" aria-label="Select configured transaction type">'+transactionIcon('lookup')+'</button>':'')+'</td><td>'+esc(definition?.description||type.description||type.category)+'</td><td><span class="ln-state-pill" data-ln-state="'+state+'">'+state+'</span></td>'+
        '<td>'+(profile().checksumsRequired&&!done&&!generated?input(active?'wsControlAmount':'wsControlAmount-'+type.code,money(type.controlAmount||0).replaceAll(',',''),'data-type-control="'+esc(type.code)+'" type="number" min="0" step="0.01" aria-label="Control Amount '+esc(type.code)+'"'):'<span>'+money(type.controlAmount||0)+'</span>'+(active?input('wsControlAmount',money(type.controlAmount||0).replaceAll(',',''),'type="hidden" disabled'):''))+'</td><td>practice.user</td><td class="ws-type-message">'+esc(rowIssue)+'</td></tr>';
    }).join('');
    const draft=!done&&(!types.length||transactionTypeDraft)?'<tr id="wsTypeDraft" class="ws-row-selected"><td><span class="ln-entry-marker" aria-hidden="true">*</span></td><td colspan="2" class="ln-code-cell ln-new-type-cell">'+select(types.length?'wsNewTypeCode':'wsTypeCode',[['','Select Transaction Type'],...available.map(type=>[type.code,type.code+' · '+type.description+' · '+type.category])],'','aria-label="New Transaction Type code"')+'<button type="button" class="ln-type-lookup" data-ws-action="type-lookup" aria-label="Select configured transaction type">'+transactionIcon('lookup')+'</button></td><td><span class="ln-state-pill" data-ln-state="Free">Free</span></td><td></td><td>practice.user</td><td>Choose a Transaction Type.</td></tr>':'';
    const columns=['','Transaction Type','','Status','Control Amount','User','Status Message'];
    container.innerHTML='<h1 class="ln-screen-reader">Transactions</h1>'+toolbar(false)+errorBox+
      '<section class="ws-batch-head"><div class="ws-batch-group"><h2>Financial Batch</h2><div class="ws-form">'+headerFields+'</div></div><div class="ws-batch-group"><h2>Batch Information</h2><div class="ws-form">'+infoFields+'</div></div></section>'+
      '<section class="ln-transaction-section"><div class="ln-transaction-tab">Transaction Types</div>'+toolbar(true)+'<div class="ws-table-wrap ws-batch-grid"><table class="ws-table ws-type-table"><thead><tr>'+columns.map((label,i)=>'<th '+(i===2?'aria-label="Description"':'')+'>'+(i===0?'<input type="checkbox" disabled aria-label="Select all transaction types">':i===1?'<span class="ln-required">*</span><u>'+label+'</u>':label)+'</th>').join('')+'</tr><tr class="ws-filter-row">'+columns.map((label,i)=>'<th>'+(i?'<div class="ln-filter"><span aria-hidden="true">'+([3,4].includes(i)?'=':'[A]')+'</span><input type="search" placeholder="Filter…" title="Filter existing transaction types" data-type-filter="'+i+'" aria-label="Filter '+(label||'Description')+'"></div>':'')+'</th>').join('')+'</tr></thead><tbody>'+rows+draft+'</tbody></table></div></section><footer class="ln-session-status"><span>tfgld1101m000</span><span>2000</span><span>en</span></footer>'+
      '<dialog id="wsBatchLookup" class="ln-batch-dialog"><header><strong>Financial Batches</strong><span>tfgld1500m000</span><button type="button" data-ws-action="close-batches" aria-label="Close Financial Batches">&#215;</button></header><label class="ln-batch-filter"><input id="wsHideFinalizedBatches" type="checkbox" checked> Non-finalized batches only</label><div class="ln-batch-records"></div></dialog>'+
      '<dialog id="wsTypeLookup" class="ln-batch-dialog ln-type-dialog"><header><strong>Transaction Types</strong><span>tfgld0511m000</span><button type="button" data-ws-action="close-types" aria-label="Close Transaction Types">&#215;</button></header><div class="ln-type-search"><input type="search" id="wsTypeSearch" aria-label="Find configured transaction type" placeholder="Find code, description or category"></div><div class="ln-type-records"></div></dialog>'+workflowDialogs();
    function renderLookup(){
      const records=finance().batches.filter(item=>!$('wsHideFinalizedBatches').checked||item.status!=='Finalized');
      container.querySelector('.ln-batch-records').innerHTML='<table class="ws-table"><thead><tr>'+['Fiscal Year','Batch','Transaction Entry Date','Batch Reference','Batch Status','Finalization Run Number','Finalization Status','User','Access'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+records.map(item=>'<tr data-batch-id="'+esc(item.id)+'"><td>'+esc(item.date.slice(0,4))+'</td><td><button type="button" data-ws-action="batch:'+esc(item.id)+'">'+esc(item.id)+'</button></td><td>'+esc(item.date)+'</td><td>'+esc(item.reference)+'</td><td>'+esc(item.status)+'</td><td>'+esc(item.finalizationRun||'0')+'</td><td>'+esc(finalizationState(item))+'</td><td>practice.user</td><td>'+esc(item.access||'All Users')+'</td></tr>').join('')+'</tbody></table>';
      container.querySelectorAll('[data-batch-id]').forEach(row=>row.ondblclick=()=>chooseBatch(row.dataset.batchId));
    }
    function chooseBatch(id){$('wsBatchLookup').close();selectedBatch=id;selectedTypeCode='';transactionTypeDraft=false;bankDraft=null;refresh();}
    function renderTypes(){
      const query=$('wsTypeSearch').value.trim().toLowerCase();
      const choices=transactionTypeDraft?available:configured.filter(type=>!types.some(row=>row.code===type.code&&row!==selected));
      container.querySelector('.ln-type-records').innerHTML=table(['Transaction Type','Description','Transaction Category','Main Session'],choices.filter(type=>[type.code,type.description,type.category].join(' ').toLowerCase().includes(query)).map(type=>'<tr><td><button type="button" data-ws-action="choose-type:'+esc(type.code)+'">'+esc(type.code)+'</button></td><td>'+esc(type.description)+'</td><td>'+esc(type.category)+'</td><td>'+esc(type.mainSession||'')+'</td></tr>').join(''),'No available transaction types.');
    }
    function changeType(code){
      if(done)return;
      const definition=configured.find(type=>type.code===code);if(!definition)return error('Choose a configured Cash or Purchase Invoices transaction type.');
      try{window.lnFinanceEngine.usableType(code,definition.category);}catch(cause){return error(cause.message);}
      if(!updateBatchHeader(batch))return;
      if(!transactionTypeDraft&&selected){
        if(typeLines(batch,selected.code).length){refresh();return error('An entered transaction type cannot be changed. Add a new transaction type.');}
        if(types.some(row=>row.code===code&&row!==selected))return error('This transaction type is already in the batch.');
        const old=selected.code;selected.code=code;selected.category=definition.category;selected.description=definition.description;delete selected.editing;
        batch.documents.filter(doc=>doc.typeCode===old).forEach(doc=>doc.typeCode=code);
        if(batch.typeCode===old){batch.typeCode=code;batch.type=entryCategory(definition.category);}
        selectedTypeCode=code;
      }else ensureBatchType(batch,code,definition.category);
      transactionTypeDraft=false;updateBatchStatus(batch);save();refresh();
    }
    action(container,name=>{
      container.querySelectorAll('.ln-command-menu[open]').forEach(menu=>menu.open=false);
      if(name==='continue-finalize'){const target=finance().batches.find(b=>b.id===$('wsFinalizeDevice').dataset.batch),output=$('wsFinalizeOutput').value;$('wsFinalizeDevice').close();return commitBatch(target,output);}
      if(name==='cancel-finalize')return $('wsFinalizeDevice').close();if(name==='close-report')return $('wsAuditReport').close();
      if(name==='close-batches')return $('wsBatchLookup').close();if(name==='batch-lookup'){renderLookup();return $('wsBatchLookup').showModal();}if(name.startsWith('batch:'))return chooseBatch(name.slice(6));
      if(name==='close-types')return $('wsTypeLookup').close();if(name==='type-lookup'){renderTypes();$('wsTypeLookup').showModal();return $('wsTypeSearch').focus();}if(name.startsWith('choose-type:')){$('wsTypeLookup').close();return changeType(name.slice(12));}
      if(name==='new'){if(!done&&!updateBatchHeader(batch))return;transactionTypeDraft=false;newBatch();return refresh();}
      if(name==='refresh'){transactionTypeDraft=false;types.forEach(type=>delete type.editing);return refresh();}
      if(name==='print')return window.print();
      if(name==='save'||name==='save-close'){if(updateBatchHeader(batch)){save();if(name==='save-close'){$('tab-transactions').hidden=true;go('invoice');}else refresh();showToast(batch.id+' saved.');}return;}
      if(name==='type'){if(done||!available.length)return;transactionTypeDraft=true;refresh();return (types.length?$('wsNewTypeCode'):$('wsTypeCode'))?.focus();}
      if(name==='delete-type'){if(done||!selected||typeLines(batch,selected.code).length)return;batch.transactionTypes=types.filter(type=>type!==selected);batch.documents=batch.documents.filter(doc=>doc.typeCode!==selected.code);batch.typeCode=batch.transactionTypes[0]?.code||'';batch.type=entryCategory(batch.transactionTypes[0]?.category||'');selectedTypeCode='';updateBatchStatus(batch);save();return refresh();}
      if(name==='invoice-inquiry')return selected?.category==='Sales Invoices'?reviewSalesBatch(batch,selected.code):reviewPurchaseBatch({...batch,lines:typeLines(batch,selected?.code)});
      if(name.startsWith('open-type:')){selectType(batch,name.slice(10));if(!done&&!updateBatchHeader(batch))return;save();return openBank();}
      if(name==='open-bank'){if(!done&&!updateBatchHeader(batch))return;save();return openBank();}
      if(name==='finalize'){if(transactionTypeDraft)return error('Select a Transaction Type for the new row, or use Undo to cancel it.');if(updateBatchHeader(batch))finalizeBatch(batch);return;}
      if(['first','prev','next','last'].includes(name)){const records=finance().batches.filter(item=>item.status!=='Finalized'||item.id===batch.id),at=records.indexOf(batch),index=name==='first'?0:name==='last'?records.length-1:Math.max(0,Math.min(records.length-1,at+(name==='prev'?-1:1)));selectedBatch=records[index].id;selectedTypeCode='';transactionTypeDraft=false;refresh();}
    });
    $('wsHideFinalizedBatches').onchange=renderLookup;$('wsTypeSearch').oninput=renderTypes;
    if($('wsNewTypeCode'))$('wsNewTypeCode').onchange=e=>changeType(e.target.value);
    if($('wsTypeCode'))$('wsTypeCode').onchange=e=>changeType(e.target.value);
    container.querySelectorAll('[data-select-type]').forEach(control=>control.onchange=()=>{if(!done&&!updateBatchHeader(batch))return;selectType(batch,control.dataset.selectType);transactionTypeDraft=false;refresh();});
    container.querySelectorAll('[data-transaction-code]').forEach(row=>{
      const type=types.find(type=>type.code===row.dataset.transactionCode),cell=row.querySelector('.ln-code-cell');
      const open=()=>{selectType(batch,type.code);openBank();};
      row.ondblclick=event=>{if(event.target.closest('input,select,button'))return;if(event.target.closest('.ln-code-cell')&&!done&&!typeLines(batch,type.code).length){selectType(batch,type.code);type.editing=true;transactionTypeDraft=false;refresh();$('wsTypeCode')?.focus();}else open();};
      cell.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();if(!done&&!typeLines(batch,type.code).length){selectType(batch,type.code);type.editing=true;transactionTypeDraft=false;refresh();$('wsTypeCode')?.focus();}else open();}};
    });
    container.querySelectorAll('[data-type-filter]').forEach(filter=>filter.oninput=()=>container.querySelectorAll('[data-transaction-code]').forEach(row=>{row.hidden=!Array.from(container.querySelectorAll('[data-type-filter]')).every(control=>{const cell=row.cells[Number(control.dataset.typeFilter)];return(cell.querySelector('input,select')?.value||cell.textContent).toLowerCase().includes(control.value.trim().toLowerCase());});}));
    $('wsBatchAccess').onchange=e=>container.querySelector('.ln-access-pill').textContent=e.target.value;
    $('wsBatchDate').onchange=e=>{if(!e.target.value)return;$('wsBatchYear').value=e.target.value.slice(0,4);for(const id of ['wsBatchPeriod','wsReportingPeriod','wsTaxPeriod']){$(id).value=e.target.value.slice(5,7);$(id+'Year').value=e.target.value.slice(0,4);}};
  }

  function isInbound(type) {return ['receipt','advanceReceipt','unallocatedReceipt'].includes(type);}
  function partyChoices(type) {
    return [['','Select business partner'],...(isInbound(type)?state.receivables.customers:state.suppliers).map(p=>[p.code,p.code+' — '+p.name])];
  }
  function invoiceChoices(type, party, batch,excludeKey='') {
    if(type!=='receipt'&&type!=='payment')return [];
    const rows = type==='receipt'?state.receivables.invoices:state.invoices;
    return rows.filter(i=>i[type==='receipt'?'customer':'supplier']===party&&(type==='receipt'||invoicePaymentEligibility(i).allowed)).map(i=>{
      const pending=pendingForInvoice(type==='receipt'?'ar':'ap',i.id,excludeKey);
      return [i,(type==='receipt'?arBalance(i):balance(i))-pending];
    }).filter(([,open])=>open>0);
  }
  function bankFormDraft(batch) {
    return {type:'payment',bank:banks[0]||'',date:batch.date,reference:'',amount:'',party:'',invoice:'',direction:'deposit',cashFlowReason:'OPERAT',deductions:deductionKeys.reduce((map,key)=>({...map,[key]:'0.00'}),{})};
  }
  function lineTotals(lines) {
    const bankChanges = {};
    let cashChange = 0;
    for(const line of lines) {
      const incoming = line.type==='journal'?line.direction==='deposit':isInbound(line.type);
      bankChanges[line.bank] = (bankChanges[line.bank]||0) + (incoming?line.amount:-line.amount);
      if(line.type==='journal') cashChange += line.direction==='deposit'?-line.amount:line.amount;
    }
    return {bankChanges,cashChange};
  }
  let selectedBankLine = '';
  function renderBankBatch(container) {
    container.dataset.lnNative='true';
    let batch=currentBatch();
    const supportsBankEntry=record=>hasCategory(record,'Cash');
    if(!supportsBankEntry(batch))batch=null;
    if(!batch){browseBank();return;}
    selectedBatch=batch.id;
    if(selectedType(batch)?.category!=='Cash')selectType(batch,batchTypes(batch).find(type=>type.category==='Cash')?.code);
    const done=batch.status==='Finalized';
    const bankDocument=cashDocument(batch);
    if(selectedBankLine!=='draft'&&!batch.lines.some(l=>l.documentId===bankDocument.id&&l.id===selectedBankLine))selectedBankLine='';
    const draftKey=batch.id+'/'+bankDocument.id;
    if(bankDraftKey!==draftKey||!bankDraft){bankDraft=bankDocumentDrafts.has(draftKey)?clone(bankDocumentDrafts.get(draftKey)):{...bankFormDraft(batch),bank:bankDocument.bank};bankDraftKey=draftKey;}
    editingBankLine=bankDraft.id&&batch.lines.some(line=>line.id===bankDraft.id&&line.documentId===bankDocument.id)?bankDraft.id:'';
    bankDraft.bank=bankDocument.bank;
    const draft=bankDraft;
    draft.deductions ||= bankFormDraft(batch).deductions;
    draft.cashFlowReason ||= 'OPERAT';
    const hasInvoice=['payment','receipt'].includes(draft.type);
    const journal=draft.type==='journal';
    const lock=done?'disabled':'';
    const invoices=invoiceChoices(draft.type,draft.party,batch,editingBankLine?batch.lines.find(line=>line.id===editingBankLine)?.sourceKey:'');
    const invoiceOpen=invoices.find(([i])=>i.id===draft.invoice)?.[1]||0;
    const columns=['','','Line','Company Number','Document Date','Type of Transaction','Invoice-from/to Business Partner','Invoice/Anticipated Document','Schedule','Series No.','Payment Document Status','Pay-to/by Business Partner','Currency','Rate/Rate Factor','Tax Country/Code','Amount in Bank Currency','Debit/Credit','Reference','Cash Flow Reason',''];
    const rows=batch.lines.filter(line=>line.documentId===bankDocument.id&&line.id!==editingBankLine).map((line,index)=>`<tr data-bank-saved-row data-bank-line-id="${esc(line.id)}" tabindex="0" class="${selectedBankLine===line.id?'bank-line-selected':''}"><td class="bank-select"><input type="checkbox" data-bank-select="${esc(line.id)}" aria-label="Select line ${line.number}" ${selectedBankLine===line.id?'checked':''}></td><td class="bank-row-arrow"><button type="button" data-bank-edit="${esc(line.id)}" aria-label="Bank Transactions - line ${line.number}">→</button></td>
      <td>${line.number}</td><td>${companyNumber}</td><td>${esc(line.date)}</td><td><span class="bank-transaction-kind ${isInbound(line.type)?'incoming':''}">${esc(bankTypes[line.type])}</span></td>
      <td>${esc(line.party||'—')}</td><td>${esc(line.invoice||'—')}</td><td>0</td><td>0</td><td title="Anticipated document reconciliation is not used for direct receipts or payments">—</td>
      <td>${esc(line.payBy||line.payTo||line.party||'—')}</td><td>SAR</td><td>1.000000 / 1</td><td>—</td>
      <td class="numeric">${money(line.amount)} SAR</td><td>${line.type==='journal'?(line.direction==='deposit'?'Debit':'Credit'):isInbound(line.type)?'Debit':'Credit'}</td>
      <td>${esc(line.reference)}</td><td>${esc(line.cashFlowReason||'OPERAT')}</td><td>${btn('Remove','remove:'+line.id,false,done)}</td></tr>`).join('');
    const posted=finance().journal.slice().reverse().map(line=>`<tr><td>${esc(line.id)}</td><td>${esc(line.batch)}</td><td>${esc(line.date)}</td><td>${esc(line.bank)}</td><td>${esc(line.direction==='deposit'?'Cash deposit':'Cash withdrawal')}</td><td>${esc(line.reference)}</td><td class="numeric">${money(line.amount)}</td></tr>`).join('');
    const bankIndex=banks.indexOf(draft.bank)+1;
    const documentFields=field('Document',`<div class="bank-document-value">${input('wsBankDocumentType',bankDocument.typeCode||selectedType(batch)?.code,'readonly')}${input('wsBankDocument',bankDocument.id,'readonly')}<details class="bank-document-picker"><summary title="Choose bank document" aria-label="Choose bank document">⌕</summary><div>${select('wsSelectBankDocument',batch.documents.filter(d=>d.kind==='bank'&&d.typeCode===bankDocument.typeCode).map(d=>[d.id,d.id+' · '+d.bank]),bankDocument.id,'aria-label="Bank document"')}</div></details></div>`)
      +field('Batch Year/Period',`<div class="bank-period">${input('wsBankYear',batch.date.slice(0,4),'readonly aria-label="Batch year"')}<span>/</span>${input('wsBankPeriod',batch.date.slice(5,7),'readonly aria-label="Batch period"')}</div>`)
      +field('Batch',input('wsBankBatch',batch.id,'readonly'));
    const bankFields=field('Bank Account',input('wsBankAccount','TRAIN-'+String(bankIndex).padStart(3,'0'),'readonly title="Training bank account"'))
      +field('Bank Relation',select('wsBank',banks.map((bank,index)=>[bank,'B'+String(index+1).padStart(2,'0')+' · '+bank]),draft.bank,(done||batch.lines.some(l=>l.documentId===bankDocument.id))?'disabled':''),'حساب البنك الفعلي');
    const invoiceField=hasInvoice?`<div class="ws-inline bank-invoice-value">${input('wsInvoiceDocType',invoiceDocType(draft.type,draft.invoice),'readonly style="max-width:46px"')}${select('wsInvoice',[['','Select document'],...invoices.map(([i,open])=>[i.id,i.id])],draft.invoice,lock)}<button type="button" class="bank-lookup" title="Choose invoice" aria-label="Choose invoice" data-ws-action="lookup" ${done||!draft.party?'disabled':''}>⌕</button><button type="button" class="bank-full" title="Use full available balance" aria-label="Use full available balance" data-ws-action="full" ${done||!invoiceOpen?'disabled':''}>=</button></div>`:'—';
    const partyField=journal?'—':select('wsParty',partyChoices(draft.type),draft.party,lock+' aria-label="Invoice-from/to Business Partner"');
    const draftRow=done?'':`<tr class="bank-draft-row" data-bank-draft-row><td class="bank-select"><input type="checkbox" data-bank-select="draft" aria-label="Select new line" ${selectedBankLine==='draft'?'checked':''}></td><td class="bank-row-arrow"><button type="button" data-bank-select="draft" aria-label="Go to new line">→</button></td>
      <td>${editingBankLine?batch.lines.find(line=>line.id===editingBankLine)?.number:batch.nextLine||1}</td><td>${companyNumber}</td>
      <td>${input('wsBankDate',draft.date,'type="date" aria-label="Document Date" '+lock)}</td>
      <td>${select('wsBankType',Object.entries(bankTypes),draft.type,lock+' aria-label="Type of Transaction"')}</td>
      <td>${partyField}</td><td>${invoiceField}</td>
      <td>0</td><td>0</td><td title="Not applicable to direct receipts or payments">—</td>
      <td>${esc(payerFor(draft.type,(draft.type==='receipt'?state.receivables.invoices:state.invoices).find(i=>i.id===draft.invoice),draft.party)||'—')}</td><td>SAR</td><td>1.000000 / 1</td><td>—</td>
      <td>${input('wsBankAmount',draft.amount,'type="number" min="0.01" step="0.01" aria-label="Amount in Bank Currency (SAR)" '+lock)}</td>
      <td>${journal?select('wsDirection',[['deposit','Debit · Cash deposit'],['withdraw','Credit · Cash withdrawal']],draft.direction,lock+' aria-label="Debit/Credit"'):isInbound(draft.type)?'Debit':'Credit'}</td>
      <td>${input('wsBankReference',draft.reference,'maxlength="70" aria-label="Reference" '+lock)}</td>
      <td>${select('wsCashFlowReason',cashFlowReasons,draft.cashFlowReason,lock+' aria-label="Cash Flow Reason"')}</td>
      <td></td></tr>`;
    const toolIcon=(label,action,path,disabled=false)=>`<button type="button" class="bank-tool" data-ws-action="${action}" title="${label}" aria-label="${label}" ${disabled?'disabled':''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${path}</svg></button>`;
    const navTool=(label,action,path)=>toolIcon(label,action,path,!batch.lines.some(l=>l.documentId===bankDocument.id));
    const lineTools=`<div class="ws-grid-tools bank-line-tools">${navTool('First line','first-line','<path d="M6 5v14m12-14-8 7 8 7"/>')}${navTool('Previous line','previous-line','<path d="m15 5-8 7 8 7"/>')}${navTool('Next line','next-line','<path d="m9 5 8 7-8 7"/>')}${navTool('Last line','last-line','<path d="M18 5v14M6 5l8 7-8 7"/>')}<span class="bank-tool-separator"></span>${toolIcon('New line','new-line','<path d="M5 3h9l5 5v13H5zM14 3v5h5M9 12v6m-3-3h6"/>',done)}${toolIcon('Save line','add','<path d="M4 3h14l3 3v15H3V3zM7 3v7h10V3M7 21v-7h10v7"/>',done)}${toolIcon('Delete selected line','delete-selected','<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',done||!batch.lines.some(l=>l.documentId===bankDocument.id&&l.id===selectedBankLine))}${toolIcon('Show or hide filters','bank-filter-toggle','<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>')}<span class="bank-tool-separator"></span>${toolIcon('Document columns','start-column','<path d="M20 12H4m6-6-6 6 6 6"/>')}${toolIcon('Amount and reference columns','amount-column','<path d="M4 12h16m-6-6 6 6-6 6"/>')}<span class="bank-line-count">${batch.lines.filter(l=>l.documentId===bankDocument.id).length} lines</span></div>`;
    const filterCells=columns.map((label,index)=>`<th>${label?`<div class="bank-filter-value"><span aria-hidden="true">${[2,3,4,8,9,13].includes(index)?'=':'[A]'}</span><input type="search" data-bank-filter="${index}" aria-label="Filter ${esc(label)}"></div>`:''}</th>`).join('');
    const widths=[25,25,48,108,114,160,185,220,70,70,155,175,75,145,125,145,90,165,110,35];
    const lineGrid=`${lineTools}<div class="ws-table-wrap bank-grid" id="wsBankLineGrid"><table class="ws-table ws-bank-lines" data-ws-enhanced="true"><colgroup>${widths.map(width=>`<col style="width:${width}px">`).join('')}</colgroup><thead><tr>${columns.map((column,index)=>'<th>'+(index===0?'<span aria-label="Selection">□</span>':index===2||index===4?'<span class="ws-required">*</span> '+column:column)+'</th>').join('')}</tr><tr class="ws-filter-row">${filterCells}</tr></thead><tbody>${rows+draftRow||'<tr><td class="ws-empty" colspan="'+columns.length+'">No transaction lines.</td></tr>'}</tbody></table></div>`;
    const deductionRows=batch.lines.filter(line=>line.documentId===bankDocument.id).map(line=>`<tr><td>${line.number}</td><td>${esc(line.invoice||'—')}</td>${deductionKeys.map(key=>'<td class="numeric">'+money(line.deductions?.[key]||0)+'</td>').join('')}<td class="numeric">${money(line.amount)}</td><td class="numeric">${money(settlementAmount(line))}</td></tr>`).join('');
    const draftDeductions=done?'':`<tr class="ws-row-selected"><td>${batch.nextLine||1}</td><td>${esc(draft.invoice||'—')}</td>
      ${deductionKeys.map(key=>`<td>${input('wsDeduction-'+key,draft.deductions[key]||'0.00','type="number" min="0" step="0.01" aria-label="'+deductionLabels[key]+'" '+(hasInvoice&&(key!=='commission'||draft.type==='receipt')?'':'disabled'))}</td>`).join('')}
      <td class="numeric" id="wsDeductionBank">${money(cents(draft.amount))}</td><td class="numeric" id="wsDeductionSettlement">${money(cents(draft.amount)+deductionSum({deductions:Object.fromEntries(deductionKeys.map(key=>[key,cents(draft.deductions[key])]))}))}</td></tr>`;
    const bankCommand=(label,name,disabled=false)=>'<button type="button" data-ws-action="'+name+'" '+(disabled?'disabled':'')+'>'+label+'</button>';
    const bankMenu=(label,items)=>'<details class="ln-command-menu"><summary>'+label+'</summary><div>'+items+'</div></details>';
    const bankToolbar='<div class="ln-toolbar bank-native-toolbar">'+transactionTool('Save and Exit','save-exit','save',done)+transactionTool('Save Line','add','save',done)+transactionTool('Undo','undo-bank','undo',done)+transactionTool('New Line','new-line','new',done)+transactionTool('Duplicate','unsupported','copy',true)+transactionTool('Delete selected line','delete-selected','remove',done||!selectedBankLine)+transactionTool('Refresh','refresh-bank','refresh')+transactionTool('Print','print','print')+transactionTool('Find bank document','find-bank-document','find')+'<span class="ln-toolbar-separator"></span>'+transactionTool('New Document','new-document','new',done)+transactionTool('First document','first-document','first')+transactionTool('Previous document','previous-document','prev')+transactionTool('Next document','next-document','next')+transactionTool('Last document','last-document','last')+'<span class="ln-toolbar-separator"></span>'+bankMenu('Views',bankCommand('New Document','new-document',done)+bankCommand('Choose Document','find-bank-document'))+bankMenu('References',bankCommand('Transactions','transactions')+bankCommand('Open Entries','review'))+bankMenu('Actions',bankCommand('New Line','new-line',done)+bankCommand('Save Line','add',done)+bankCommand('Bank Transactions','edit-line',!selectedBankLine)+bankCommand('Save and Exit','save-exit',done)+bankCommand('Return to Transactions','transactions'))+'<button type="button" class="ln-finalize" disabled title="Select an advance or unallocated entry to assign it in the open-entries session.">Assign…</button><button type="button" class="ln-finalize" disabled title="Anticipated payment/receipt reconciliation requires anticipated documents, which are outside this training profile.">Reconciliation…</button></div>';
    container.innerHTML='<h1 class="ln-screen-reader">Bank Transactions</h1>'+bankToolbar
      +errorBox+`<section class="bank-reference-header"><div class="bank-header-group"><h2>Document</h2>${documentFields}</div><div class="bank-header-group"><h2>Bank</h2>${bankFields}${journal?field('Control Account',input('wsCashAccount','110100 — Cash on Hand','readonly')):''}</div></section>
      <div class="ws-view-tabs bank-reference-tabs" role="tablist" aria-label="Bank transaction details"><button type="button" role="tab" aria-selected="${bankTab==='lines'}" data-ws-action="bank-lines">Lines</button><button type="button" role="tab" aria-selected="${bankTab==='deductions'}" data-ws-action="bank-deductions">Deductions</button></div>
      <div id="wsBankLinesPane" class="bank-lines-pane" ${bankTab==='lines'?'':'hidden'}>${lineGrid}</div>
      <div id="wsBankDeductionsPane" class="bank-lines-pane" ${bankTab==='deductions'?'':'hidden'}>${table(['Line','Invoice/Anticipated Document',...deductionKeys.map(key=>deductionLabels[key]),'Bank Amount (SAR)','Settlement Amount (SAR)'],draftDeductions+deductionRows,'No deductions.',{width:1000})}</div>
      <footer class="bank-session-status"><span>All lines</span><span>${done?'Display':'Modify'} · tfcmg2500m000</span><span>${esc(batch.status)} · SAR</span></footer>`

       + (hasInvoice ? `<dialog class="dialog ws-invoice-lookup" id="wsInvoiceLookup"><header class="dialog-header"><h2>${draft.type==='receipt'?'Invoice-to':'Invoice-from'} Business Partner Open Entries</h2></header>
         <div class="dialog-body"><div class="ws-view-tabs">${btn('General','lookup-general',true)}${btn('Balances','lookup-balances')}${btn('Dimensions','lookup-dimensions')}${btn('Miscellaneous','lookup-misc')}</div>
         <div data-lookup-pane="general">${table([draft.type==='receipt'?'Invoice-to Business Partner':'Invoice-from Business Partner','Financial Company','Document Number','Payments by Schedule','Document Type','External Invoice',''],invoices.map(([invoice])=>`<tr><td>${esc(draft.party)} · ${esc(draft.type==='receipt'?arCustomerName(draft.party):supplierName(draft.party))}</td><td>${companyNumber}</td><td><strong>${esc(invoice.id)}</strong></td><td>No</td><td>${draft.type==='receipt'?'Sales Invoice':'Purchase Invoice'}</td><td>${esc(invoice.external||invoice.reference||'—')}</td><td>${btn('Select','choose-invoice:'+invoice.id)}</td></tr>`).join(''),'No open invoices for the selected business partner.')}</div>
         <div data-lookup-pane="balances" hidden>${table(['Document Number','Currency','Invoice Amount','Balance in IC','Balance in HC',''],invoices.map(([invoice,open])=>`<tr><td>${esc(invoice.id)}</td><td>SAR</td><td class="numeric">${money(invoice.total)}</td><td class="numeric">${money(open)}</td><td class="numeric">${money(open)}</td><td>${btn('Select','pick-balance:'+invoice.id)}</td></tr>`).join(''))}</div>
         <div data-lookup-pane="dimensions" hidden>${table(['Document Number','Sales Type','Control Account','Dimension',''],invoices.map(([invoice])=>`<tr><td>${esc(invoice.id)}</td><td>${esc(invoice.salesType||'—')}</td><td>${esc(configuredAccountLabel(window.lnFinanceEngine?.data().profile[draft.type==='receipt'?'arControl':'apControl']))}</td><td>${esc(invoice.dimension||'—')}</td><td>${btn('Select','pick-dimension:'+invoice.id)}</td></tr>`).join(''))}</div>
         <div data-lookup-pane="misc" hidden>${table(['Document Number','Invoice Date','Due Date','Payment Terms','Bank Reference',''],invoices.map(([invoice])=>`<tr><td>${esc(invoice.id)}</td><td>${esc(invoice.date)}</td><td>${esc(invoice.due||dueDate(invoice.date,invoice.paymentTerms??30))}</td><td>${esc(invoice.paymentTerms??'—')}</td><td>${esc(invoice.reference||'—')}</td><td>${btn('Select','pick-misc:'+invoice.id)}</td></tr>`).join(''))}</div></div>
         <div class="dialog-actions">${btn('Cancel','close-lookup')}</div></dialog>` : '');
    function capture() {
      if(done)return;
      draft.type=$('wsBankType').value;draft.bank=$('wsBank').value;draft.date=$('wsBankDate').value;
      draft.amount=$('wsBankAmount').value;draft.reference=$('wsBankReference').value;
      draft.party=$('wsParty')?.value||'';draft.invoice=$('wsInvoice')?.value||'';
      draft.direction=$('wsDirection')?.value||'deposit';
      draft.cashFlowReason=$('wsCashFlowReason')?.value||'OPERAT';
      draft.deductions=Object.fromEntries(deductionKeys.map(key=>[key,$('wsDeduction-'+key)?.value||'0.00']));
      bankGridScroll=$('wsBankLineGrid')?.scrollLeft||0;
      bankDocumentDrafts.set(draftKey,clone(draft));
    }
    if($('wsBankType'))$('wsBankType').onchange=()=>{capture();draft.party='';draft.invoice='';draft.deductions=bankFormDraft(batch).deductions;refresh();};
    $('wsBank').onchange=()=>{capture();bankDocument.bank=draft.bank;save();refresh();};$('wsSelectBankDocument').onchange=e=>{capture();selectedBankDocument=e.target.value;selectedBankLine='';editingBankLine='';bankDraft=null;refresh();};
    if($('wsParty'))$('wsParty').onchange=()=>{capture();draft.invoice='';refresh();};
    if($('wsInvoice'))$('wsInvoice').onchange=()=>{capture();refresh();};
    if($('wsBankLineGrid'))$('wsBankLineGrid').scrollLeft=bankGridScroll;
    function updateDeductionTotals(){
      if(done)return;
      const amounts=Object.fromEntries(deductionKeys.map(key=>[key,cents($('wsDeduction-'+key)?.value||0)]));
      const cash=cents($('wsBankAmount')?.value||0);
      $('wsDeductionBank').textContent=money(cash);
      $('wsDeductionSettlement').textContent=money(settlementAmount({amount:cash,deductions:amounts}));
    }
    deductionKeys.forEach(key=>{if($('wsDeduction-'+key))$('wsDeduction-'+key).oninput=updateDeductionTotals;});
    if($('wsBankAmount'))$('wsBankAmount').oninput=updateDeductionTotals;
    container.querySelectorAll('[data-bank-filter]').forEach(filter=>filter.oninput=()=>{
      const filters=Array.from(container.querySelectorAll('[data-bank-filter]'));
      container.querySelectorAll('[data-bank-saved-row]').forEach(row=>row.hidden=!filters.every(input=>row.cells[Number(input.dataset.bankFilter)].textContent.toLowerCase().includes(input.value.toLowerCase())));
    });
    const chooseLine=id=>{selectedBankLine=id;container.querySelectorAll('[data-bank-select]').forEach(el=>{if(el.type==='checkbox')el.checked=el.dataset.bankSelect===id;});container.querySelectorAll('[data-bank-line-id]').forEach(row=>row.classList.toggle('bank-line-selected',row.dataset.bankLineId===id));const remove=container.querySelector('[data-ws-action="delete-selected"]');if(remove)remove.disabled=done||!batch.lines.some(l=>l.documentId===bankDocument.id&&l.id===id);container.querySelector('[data-bank-line-id="'+id+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'});};
    function editLine(id){const line=batch.lines.find(line=>line.id===id&&line.documentId===bankDocument.id);if(!line)return;if(done){chooseLine(id);return;}editingBankLine=id;selectedBankLine=id;bankDraft={...clone(line),amount:decimal(line.amount),deductions:Object.fromEntries(deductionKeys.map(key=>[key,decimal(line.deductions?.[key]||0)]))};bankDocumentDrafts.set(draftKey,clone(bankDraft));refresh();}
    container.querySelectorAll('[data-bank-select]').forEach(el=>el.onclick=()=>chooseLine(el.dataset.bankSelect));
    container.querySelectorAll('[data-bank-edit]').forEach(el=>el.onclick=()=>editLine(el.dataset.bankEdit));
    container.querySelectorAll('[data-bank-saved-row]').forEach(row=>{row.ondblclick=()=>editLine(row.dataset.bankLineId);row.onkeydown=e=>{if(e.key==='Enter')editLine(row.dataset.bankLineId);};});
    function saveLine(exit=false){
      if(done)return;
      capture();
      if(exit&&!editingBankLine&&!draft.amount&&!draft.reference&&!draft.party&&!draft.invoice){go('transactions');return;}
      if(!validAmount(draft.amount))return error('Enter a positive amount with two decimal places or fewer.');
      if(deductionKeys.some(key=>Number(draft.deductions[key])!==0&&!validAmount(draft.deductions[key])))return error('Enter valid nonnegative deductions with two decimals or fewer.');
      const deductions=hasInvoice?Object.fromEntries(deductionKeys.map(key=>[key,cents(draft.deductions[key])])):zeroDeductions();
      const previous=batch.lines.find(line=>line.id===editingBankLine),number=previous?.number||batch.nextLine||1;
      const line={...draft,id:previous?.id||batch.id+'-L'+number,number,documentId:bankDocument.id,typeCode:bankDocument.typeCode,reference:draft.reference.trim(),amount:cents(draft.amount),deductions};
      line.sourceKey=previous?.sourceKey||[batch.id,line.documentId,line.id].join('/');line[draft.type==='receipt'?'payBy':'payTo']=payerFor(draft.type,(draft.type==='receipt'?state.receivables.invoices:state.invoices).find(i=>i.id===draft.invoice),draft.party);
      const message=validateLine(line,batch);if(message)return error(message);
      if(previous)batch.lines[batch.lines.indexOf(previous)]=line;else{batch.nextLine=number+1;batch.lines.push(line);}
      // A saved bank batch must remain discoverable after invoice-specific finalization searches.
      finalizationFilters.type='';finalizationFilters.query='';finalizationFilters.includeFinalized=false;finalizationMissingInvoice='';
      editingBankLine='';selectedBankLine=line.id;updateBatchStatus(batch);save();bankDocumentDrafts.delete(draftKey);bankDraft={...bankFormDraft(batch),bank:draft.bank};bankTab='lines';bankGridScroll=0;
      if(exit)go('transactions');else refresh();showToast(previous?'Bank line updated.':'Bank line saved. Finalize the batch to post it.');
    }
    action(container,command=>{
      container.querySelectorAll('.ln-command-menu[open]').forEach(menu=>menu.open=false);
      if(command==='add'||command==='save-exit')return saveLine(command==='save-exit');
      if(command==='edit-line')return editLine(selectedBankLine);
      if(command==='undo-bank'){editingBankLine='';bankDocumentDrafts.delete(draftKey);bankDraft={...bankFormDraft(batch),bank:draft.bank};return refresh();}
      if(command==='refresh-bank'){capture();return refresh();}if(command==='print')return window.print();
      if(command==='find-bank-document'){container.querySelector('.bank-document-picker').open=true;$('wsSelectBankDocument').focus();return;}
      if(['first-document','previous-document','next-document','last-document'].includes(command)){capture();const docs=batch.documents.filter(doc=>doc.kind==='bank'&&doc.typeCode===bankDocument.typeCode),current=docs.indexOf(bankDocument),index=command==='first-document'?0:command==='last-document'?docs.length-1:Math.max(0,Math.min(docs.length-1,current+(command==='previous-document'?-1:1)));selectedBankDocument=docs[index].id;selectedBankLine='';editingBankLine='';bankDraft=null;return refresh();}
      if(['first-line','previous-line','next-line','last-line'].includes(command)){const lines=batch.lines.filter(l=>l.documentId===bankDocument.id&&!container.querySelector('[data-bank-line-id="'+l.id+'"]')?.hidden);if(!lines.length)return;const current=lines.findIndex(l=>l.id===selectedBankLine);const index=command==='first-line'?0:command==='last-line'?lines.length-1:command==='next-line'?Math.min(lines.length-1,current+1):Math.max(0,current-1);chooseLine(lines[index].id);return;}
      if(command==='delete-selected'&&!done){capture();batch.lines=batch.lines.filter(l=>l.documentId!==bankDocument.id||l.id!==selectedBankLine);selectedBankLine='';editingBankLine='';bankDraft=null;updateBatchStatus(batch);save();refresh();return;}
      if(command==='bank-filter-toggle'){container.querySelectorAll('.bank-grid .ws-filter-row').forEach(row=>row.hidden=!row.hidden);return;}
      if(command==='new-document'&&!done){capture();selectedBankLine='';newCashDocument(batch,draft.bank);refresh();}else if(command==='transactions'){capture();go('transactions');}
      else if(command==='review'){go(draft.type==='receipt'?'ar-inquiry':'ap-inquiry');}
      else if(command==='new-line'&&!done){editingBankLine='';bankDocumentDrafts.delete(draftKey);bankDraft={...bankFormDraft(batch),bank:draft.bank};bankTab='lines';bankGridScroll=0;refresh();}
      else if(command==='bank-lines'||command==='bank-deductions'){capture();bankTab=command==='bank-lines'?'lines':'deductions';refresh();}
      else if(command==='amount-column'||command==='start-column'){
        const grid=$('wsBankLineGrid');
        grid.scrollLeft=command==='amount-column'?grid.querySelector('thead th:nth-child(16)').offsetLeft-grid.offsetLeft:0;
      }
      else if(command==='full'){
        capture();
        const deductions=Object.fromEntries(deductionKeys.map(key=>[key,cents(draft.deductions[key])]));
        draft.amount=decimal(Math.max(0,invoiceOpen-deductionSum({deductions})));refresh();
      }
      else if(command==='lookup'){$('wsInvoiceLookup')?.showModal();}
      else if(command==='close-lookup'){$('wsInvoiceLookup')?.close();}
      else if(command.startsWith('lookup-')){
        $('wsInvoiceLookup').querySelectorAll('[data-lookup-pane]').forEach(pane=>pane.hidden=pane.dataset.lookupPane!==command.slice(7));
        $('wsInvoiceLookup').querySelectorAll('[data-ws-action^="lookup-"]').forEach(button=>button.classList.toggle('primary',button.dataset.wsAction===command));
      }
      else if(command.startsWith('choose-invoice:')||command.startsWith('pick-')){
        capture();
        draft.invoice=command.slice(command.indexOf(':')+1);
        $('wsInvoiceLookup')?.close();
        refresh();
      }
      else if(command.startsWith('remove:')&&!done){
        batch.lines=batch.lines.filter(l=>l.id!==command.slice(7));
        updateBatchStatus(batch);save();refresh();
      }
    });
  }

  function newSales() {
    selectedSales='';
    salesDraft={id:'',customer:'',soldTo:'',date:today(),time:localTime(),reference:'',secondReference:'',department:'AO2000',paymentTerms:'30',method:'Bank transfer',salesType:'DOM',status:'On Hold',nextLine:10,lines:[]};
    salesHeaderTab='common';
  }
  let salesHeaderTab='common';
  function salesTotals(document) {
    let net = 0, tax = 0;
    for (const line of document.lines) {
      const amount=cents(line.net);
      net+=amount;tax+=Math.round(amount*Number(line.tax)/100);
    }
    return {net,tax,total:net+tax};
  }
  const groupFields=(name,fields)=>`<fieldset class="ws-fin-group"><legend>${name}</legend>${fields}</fieldset>`;
  function configuredAccountLabel(code) {
    const value=String(code||'').trim(),account=window.lnFinanceEngine?.data().accounts.find(item=>item.code===value);
    return value?value+(account?.name?' · '+account.name:''):'Not configured';
  }
  function manualControlAccount(document) {
    const accounting=window.lnFinanceEngine?.data();
    const invoices=state.receivables.invoices.filter(invoice=>invoice.manualId===document.id);
    if(!invoices.length)return configuredAccountLabel(accounting?.profile.arControl);
    const codes=new Set();let unavailable=false;
    for(const invoice of invoices){
      const journal=accounting?.journals.find(item=>item.sourceKey==='sales-invoice:'+invoice.id&&!item.voided&&item.status!=='Voided');
      const control=journal?.lines?.[0];
      if(control?.account&&control.debit>0)codes.add(control.account);else unavailable=true;
    }
    if(!codes.size)return 'Historical control account unavailable';
    if(codes.size>1||unavailable)return 'Mixed historical control accounts: '+[...codes].join(', ')+(unavailable?' · some unavailable':'');
    return configuredAccountLabel([...codes][0]);
  }
  function salesHeader(document) {
    const lock=headerLocked(document)?'disabled':'';
    const customers=[['','Select customer'],...state.receivables.customers.map(c=>[c.code,c.code+' — '+c.name])];
    const meta=field('Financial Company',input('wsSalesCompany','2000','readonly'))+
      field('Manual Sales ID',input('wsSalesId',document.id||'New','readonly'));
    const common=groupFields('Relations',field('Sold-to Business Partner',select('wsSalesSoldTo',customers,document.soldTo||document.customer,lock))+
      field('Invoice-to Business Partner',select('wsSalesCustomer',customers,document.customer,lock),'اختار العميل المرتبط بالفاتورة')+
      ''+
      field('Operational Company',input('wsSalesOperationalCompany','2000','readonly'))+
      field('Department',input('wsSalesDepartment',document.department||'AO2000',lock))+
      field('Header Entry Date',`<div class="ws-inline">${input('wsSalesDate',document.date,'type="date" '+lock)}${input('wsSalesTime',document.time||'09:00','type="time" aria-label="Entry time" '+lock)}</div>`))+groupFields('Reference',
      field('First Reference',input('wsSalesReference',document.reference,'maxlength="70" '+lock))+
      field('Second Reference',input('wsSalesReference2',document.secondReference||'','maxlength="70" '+lock)))+`<details class="ws-sales-extra"><summary>Additional Relations &amp; Shipping</summary>${groupFields('Relations',field('Pay-by Business Partner',input('wsSalesPayBy',document.payBy||document.customer||'','readonly'))+field('Invoice-to Address',input('wsSalesAddress',document.address||'',lock))+field('Invoice Delivery Method',select('wsSalesDelivery',[['Email','Email'],['Print','Print']],document.deliveryMethod||'Email',lock)))}${groupFields('Shipping',field('Ship-to Address',input('wsSalesShipTo',document.shipTo||'',lock))+field('Ship-from Address',input('wsSalesShipFrom',document.shipFrom||'',lock))+field('Carrier/LSP',input('wsSalesCarrier',document.carrier||'',lock))+field('Delivery Terms',input('wsSalesDeliveryTerms',document.deliveryTerms||'',lock))+field('Point of Title Passage',input('wsSalesTitle',document.titlePassage||'',lock)))}</details>`;
    const financial=groupFields('Sales',field('Sales Type',select('wsSalesType',[['DOM','Domestic Sales'],['SERV','Service Sales']],document.salesType||'DOM',lock)))+groupFields('Currency',field('Currency',input('wsSalesCurrency','SAR','readonly'))+
      field('Exchange Rate Type',input('wsSalesRateType','Fixed','readonly'))+
      field('Rate Determiner',input('wsSalesRateDeterminer','Fixed rate','readonly'))+
      field('Rate/Rate Factor',input('wsSalesRate','1.000000 / 1','readonly')))+groupFields('Dimensions',
      field('Control Account',input('wsSalesControl',manualControlAccount(document),'readonly title="'+esc(manualControlAccount(document))+'"')))+groupFields('Payment',
      field('Method',select('wsSalesMethod',[['Bank transfer','Bank transfer'],['Cash','Cash']],document.method||'Bank transfer',lock))+
      field('Payment Terms',select('wsSalesTerms',[['0','Immediate'],['30','30 days'],['60','60 days'],['90','90 days']],document.paymentTerms||'30',lock))+
      field('Late Payment Surcharge',input('wsSalesSurcharge','0.00 SAR','readonly')));
    return form(meta)+`<div class="ws-view-tabs ws-section-tabs">${btn('Common','sales-common',salesHeaderTab==='common')}${btn('Financial','sales-financial',salesHeaderTab==='financial')}</div>
      <div ${salesHeaderTab==='common'?'':'hidden'}><div class="ws-sales-common">${common}</div></div><div ${salesHeaderTab==='financial'?'':'hidden'}><div class="ws-sales-financial">${financial}</div></div>`;
  }
  // Company training parameters, not universal LN setup.
  const manualProfile={company:'2000',currency:'SAR',department:'AO2000',taxCountry:'SA',taxCode:15,ledger:'400100',useGLCode:false};
  const manualItems=[['DRILL-01','Electric drill'],['METER-01','Laser distance meter'],['HELMET-01','Safety helmet'],['MARBLE-01','Marble slab'],['BOLT-M10','Anchor bolt M10']];
  const ledgerChoices=[['400100','400100 · Manual sales integration'],['400200','400200 · Service sales integration']];
  let selectedManualLines=new Set();
  function calendarDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+'T12:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===value;}
  function normalizeManual(db){
    for(const doc of db.sales){
      doc.lines ||= [];doc.payBy ??= state.receivables.customers.find(c=>c.code===doc.customer)?.payBy||doc.customer||'';let high=0;
      for(const [index,line] of doc.lines.entries()){
        line.number ||= (index+1)*10;high=Math.max(high,line.number);
        line.status ||= doc.status==='Composed'?'Ready to Print':doc.status||'On Hold';
        line.taxCountry ??= 'SA';line.ledger ??= '400100';line.cutoff ??= doc.date;
        if(line.status==='Posted'&&!line.finalInvoice)line.finalInvoice=doc.finalInvoice;
      }
      doc.nextLine=Math.max(doc.nextLine||10,high+10);
      updateManualStatus(doc);
      for(const invoice of state.receivables.invoices.filter(i=>i.manualId===doc.id&&!i.lineNumbers))invoice.lineNumbers=doc.lines.filter(l=>l.finalInvoice===invoice.id).map(l=>l.number);
    }
    for(const batch of db.billing){if(batch.status==='Composed')batch.status='Ready to Print';if(!batch.entries)batch.entries=(batch.invoiceIds||[]).flatMap(id=>{const d=db.sales.find(x=>x.id===id);return(d?.lines||[]).map(l=>({manualId:id,line:l.number}));});billingDocuments(db,batch);}
  }
  function updateManualStatus(doc){const values=doc.lines.map(l=>l.status);doc.status=values.includes('On Hold')?'On Hold':values.includes('Confirmed')?'Confirmed':values.includes('Ready to Print')?'Ready to Print':values.includes('Printed')?'Printed':values.length?'Posted':'On Hold';}
  const headerLocked=doc=>doc.lines.some(l=>l.status!=='On Hold');
  function assignedLine(id,number){return finance().billing.some(b=>b.entries.some(e=>e.manualId===id&&e.line===number));}
  function eligibleLines(doc){return doc.lines.filter(l=>l.status==='Confirmed'&&!assignedLine(doc.id,l.number)&&(!l.cutoff||l.cutoff<=today()));}
  function lineError(line){
    if(!validAmount(String(line.net)))return 'Net Amount must be positive for a standard debit invoice.';
    if(line.taxCountry!=='SA'||![0,15].includes(Number(line.tax)))return 'Select a tax country and tax code from this company profile.';
    if(!ledgerChoices.some(([code])=>code===line.ledger))return 'Select an integration Ledger Account.';
    if(!calendarDate(line.cutoff))return 'Enter a valid Cut-off Date.';
    if(line.quantity!==undefined&&line.quantity!==''&&(!Number.isFinite(Number(line.quantity))||Number(line.quantity)<=0||!Number.isFinite(Number(line.price))||Number(line.price)<=0||!line.unit))return 'Quantity pricing requires a positive Quantity, Price and Unit.';
    return '';
  }
  function openManualSalesEntries(manualId) {
    reviewFilters.ar={party:'',invoice:'',includePaid:true,manualId};go('ar-inquiry');
  }
  function renderSales(container){
    const records=finance().sales;
    if(salesDraft?.id&&!records.some(i=>i.id===salesDraft.id))salesDraft=null;
    if(!salesDraft){
      const rows=records.slice().reverse().map(d=>`<tr><td>2000</td><td>${esc(d.id)}</td><td>${esc(d.soldTo||d.customer)} · ${esc(arCustomerName(d.soldTo||d.customer))}</td><td>${esc(d.department)}</td><td>${esc(d.date)} ${esc(d.time)}</td><td>${esc(d.reference||'')}</td><td>${esc(d.secondReference||'')}</td><td>${btn('Open','open:'+d.id)}</td></tr>`).join('');
      container.innerHTML=head('Manual Sales Invoices','cisli2520m000','Invoicing',btn('+ New','new'))+panel('Manual Sales Invoices',table(['Financial Company','Manual Sales ID','Sold-to Business Partner','Department','Header Entry Date','First Reference','Second Reference',''],rows));
      container.oninput=null;container.onchange=null;action(container,c=>{if(c==='new'){newSales();selectedManualLines.clear();refresh();}else if(c.startsWith('open:')){salesDraft=clone(records.find(d=>d.id===c.slice(5)));selectedManualLines=new Set(salesDraft.lines.filter(l=>l.status==='On Hold').length===1?salesDraft.lines.filter(l=>l.status==='On Hold').map(l=>l.number):[]);refresh();}});return;
    }
    const doc=salesDraft;const locked=headerLocked(doc);const totals=salesTotals(doc);
    const issued=state.receivables.invoices.filter(invoice=>invoice.manualId===doc.id);
    const rows=doc.lines.map((l,index)=>{const lock=l.status!=='On Hold'?'disabled':'';return `<tr><td class="ws-select-cell"><input type="checkbox" data-sales-select="${l.number}" aria-label="Select line ${l.number}" ${selectedManualLines.has(l.number)?'checked':''}></td><td>${l.number}</td><td><input data-sales-desc="${index}" value="${esc(l.description||'')}" aria-label="Description line ${l.number}" ${lock}></td><td>${esc(l.taxCountry)}</td><td><select data-sales-tax="${index}" aria-label="Tax code line ${l.number}" ${lock}><option value="0" ${Number(l.tax)===0?'selected':''}>0 · 0%</option><option value="15" ${Number(l.tax)===15?'selected':''}>15 · 15%</option></select></td><td><input type="number" step="0.01" data-sales-net="${index}" value="${esc(l.net)}" aria-label="Net Amount line ${l.number}" ${lock}></td><td data-sales-gross="${index}">${money(cents(l.net)+Math.round(cents(l.net)*l.tax/100))}</td><td>${status(l.status)}</td><td>${esc(l.finalInvoice||'')}</td><td>${btn('Details','line-details:'+l.number)}${btn('Remove','remove:'+l.number,false,l.status!=='On Hold')}</td></tr>`;}).join('');
    container.innerHTML=head('Manual Sales Invoice','cisli2620m000','Invoicing / Manual Sales',btn('Back to Invoices','sales-list')+btn('+ New','new')+btn('+ Customer','customer')+btn('Save','save')+btn('Confirm','confirm',false,!doc.id||!doc.lines.some(l=>l.status==='On Hold'&&selectedManualLines.has(l.number)))+btn('Create Invoice →','create',true,!doc.id||!eligibleLines(doc).length))+errorBox+panel('Manual Sales Invoice',salesHeader(doc))+panel('Lines',table(['','Line','Description','Tax Country','Tax Code','Net Amount','Gross Amount','Invoice Status','Invoice Document',''],rows),btn('+ New Line','line'))+`<div class="ws-summary"><div class="ws-summary-box">Net <strong id="wsSalesNet">${money(totals.net)}</strong></div><div class="ws-summary-box">Tax <strong id="wsSalesTax">${money(totals.tax)}</strong></div><div class="ws-summary-box">Gross <strong id="wsSalesGross">${money(totals.total)}</strong></div></div><dialog class="dialog ws-manual-line-dialog" id="wsManualLineDialog"><header class="dialog-header"><h2>Manual Sales Invoice Line</h2></header><div class="dialog-body" id="wsManualLineBody"></div><div class="dialog-actions">${btn('Cancel','cancel-line')}${btn('OK','save-line',true)}</div></dialog>`;
    for(const id of ['wsSalesSoldTo','wsSalesCustomer','wsSalesDepartment','wsSalesDate','wsSalesTime']){const el=$(id);el.required=true;el.setAttribute('aria-required','true');const label=container.querySelector('label[for="'+id+'"]');if(label)label.insertAdjacentHTML('beforeend','<span class="ws-required" aria-hidden="true"> *</span>');}
    $('wsSalesDate').removeAttribute('max');
    if(issued.length){const tools=container.querySelector('.ws-head .ws-toolbar')||container.querySelector('.ws-page-head .ws-toolbar');if(tools)tools.insertAdjacentHTML('beforeend',btn('Open Entries','source-entries')+btn('Financial Batch','source-batch',false,!issued.some(invoice=>invoice.financialBatchId)));}
    function capture(){
      if(!locked){doc.customer=$('wsSalesCustomer').value;doc.soldTo=$('wsSalesSoldTo').value;doc.date=$('wsSalesDate').value;doc.time=$('wsSalesTime').value;doc.reference=$('wsSalesReference').value.trim();doc.secondReference=$('wsSalesReference2').value.trim();doc.department=$('wsSalesDepartment').value.trim();doc.salesType=$('wsSalesType').value;doc.method=$('wsSalesMethod').value;doc.paymentTerms=$('wsSalesTerms').value;
        for(const [name,id]of Object.entries({address:'wsSalesAddress',deliveryMethod:'wsSalesDelivery',shipTo:'wsSalesShipTo',shipFrom:'wsSalesShipFrom',carrier:'wsSalesCarrier',deliveryTerms:'wsSalesDeliveryTerms',titlePassage:'wsSalesTitle'}))doc[name]=$(id).value;
      }
      doc.lines.forEach((l,index)=>{if(l.status!=='On Hold')return;l.description=container.querySelector('[data-sales-desc="'+index+'"]').value;l.net=container.querySelector('[data-sales-net="'+index+'"]').value;l.tax=Number(container.querySelector('[data-sales-tax="'+index+'"]').value);});
    }
    function persist(){capture();let invalid='';
      const validBP=code=>state.receivables.customers.some(c=>c.code===code);
      for(const [id,ok,message]of [['wsSalesSoldTo',validBP(doc.soldTo),'Choose a valid Sold-to Business Partner.'],['wsSalesCustomer',validBP(doc.customer),'Choose a valid Invoice-to Business Partner.'],['wsSalesDepartment',!!doc.department,'Department is required.'],['wsSalesDate',calendarDate(doc.date),'Enter a valid Header Entry Date.'],['wsSalesTime',/^\d{2}:\d{2}$/.test(doc.time),'Entry time is required.']]){const el=$(id);el.setAttribute('aria-invalid',String(!ok));el.setCustomValidity(ok?'':message);if(!ok&&!invalid){invalid=message;el.focus();}}
      if(invalid){error(invalid);return false;}
      for(const l of doc.lines){const issue=lineError(l);if(issue){error('Line '+l.number+': '+issue);return false;}}
      if(!doc.id)doc.id=nextId('MSI-',records);updateManualStatus(doc);const index=records.findIndex(d=>d.id===doc.id);if(index<0)records.push(clone(doc));else records[index]=clone(doc);save();return true;
    }
    function applyDefaults(sold){const bp=state.receivables.customers.find(c=>c.code===(sold?doc.soldTo:doc.customer));if(!bp)return;if(sold){doc.customer=bp.invoiceTo||bp.code;}const invoiceBP=state.receivables.customers.find(c=>c.code===doc.customer)||bp;doc.payBy=invoiceBP.payBy||invoiceBP.code;doc.paymentTerms=String(invoiceBP.paymentTerms??'30');doc.method=invoiceBP.method||'Bank transfer';doc.salesType=invoiceBP.salesType||'DOM';doc.address=invoiceBP.address||'';}
    container.onchange=e=>{const t=e.target;if(t.matches('[data-sales-net]')){const l=doc.lines[Number(t.dataset.salesNet)];l.quantity='';l.price='';capture();refresh();return;}if(t.matches('[data-sales-select]')){if(t.checked)selectedManualLines.add(Number(t.dataset.salesSelect));else selectedManualLines.delete(Number(t.dataset.salesSelect));capture();refresh();return;}if(t.id==='wsSalesSoldTo'||t.id==='wsSalesCustomer'){capture();applyDefaults(t.id==='wsSalesSoldTo');refresh();}else if(t.matches('[data-sales-tax]')||t.id==='wsSalesType'){capture();refresh();}};
    container.oninput=e=>{if(e.target.matches('[data-sales-net]')){const edited=doc.lines[Number(e.target.dataset.salesNet)];edited.quantity='';edited.price='';capture();const total=salesTotals(doc);$('wsSalesNet').textContent=money(total.net);$('wsSalesTax').textContent=money(total.tax);$('wsSalesGross').textContent=money(total.total);doc.lines.forEach((l,i)=>container.querySelector('[data-sales-gross="'+i+'"]').textContent=money(cents(l.net)+Math.round(cents(l.net)*l.tax/100)));}};
    function updateLineDialog(event){
      const key=event.target.id;
      if(!['wsLineQuantity','wsLinePrice','wsLineNet','wsLineTax'].includes(key))return;
      const quantity=$('wsLineQuantity'),price=$('wsLinePrice'),net=$('wsLineNet');
      if(key==='wsLineNet'){quantity.value='';price.value='';}
      else if(key==='wsLineQuantity'||key==='wsLinePrice'){
        const q=Number(quantity.value),p=Number(price.value);
        net.value=quantity.value!==''&&price.value!==''&&Number.isFinite(q)&&q>0&&Number.isFinite(p)&&p>0?(Math.round(q*p*100)/100).toFixed(2):'';
      }
      const value=Number(net.value),rate=Number($('wsLineTax').value);
      const valid=net.value!==''&&Number.isFinite(value)&&value>0&&[0,15].includes(rate);
      const base=valid?Math.round(value*100):0,tax=valid?Math.round(base*rate/100):0;
      $('wsLineTaxAmount').value=valid?money(tax):'';
      $('wsLineGross').value=valid?money(base+tax):'';
    }
    $('wsManualLineBody').oninput=updateLineDialog;
    $('wsManualLineBody').onchange=updateLineDialog;
    let detailLine=null;
    action(container,c=>{
      if(c==='sales-list'){salesDraft=null;refresh();}else if(c==='new'){newSales();selectedManualLines.clear();refresh();}
      else if(c.startsWith('sales-batch:'))openSalesBatch(c.slice(12));
      else if(c.startsWith('sales-inquiry:'))openReview('ar',c.slice(14));
      else if(c==='source-entries')openManualSalesEntries(doc.id);
      else if(c==='source-batch'){const linked=issued.filter(invoice=>invoice.financialBatchId),batches=new Set(linked.map(invoice=>invoice.financialBatchId));if(batches.size===1)openSalesBatch(linked[0]);else openManualSalesEntries(doc.id);}
      else if(c==='sales-common'||c==='sales-financial'){capture();salesHeaderTab=c.slice(6);refresh();}
      else if(c==='customer'){capture();$('arAddCustomer').click();}
      else if(c==='line'){capture();const number=doc.nextLine||10;doc.nextLine=number+10;doc.lines.push({number,status:'On Hold',description:'',net:'',tax:15,taxCountry:'SA',ledger:manualProfile.ledger,cutoff:doc.date});selectedManualLines=new Set([number]);refresh();}
      else if(c.startsWith('remove:')){capture();doc.lines=doc.lines.filter(l=>l.number!==Number(c.slice(7))||l.status!=='On Hold');refresh();}
      else if(c==='save'){if(persist()){refresh();showToast(doc.id+' saved.');}}
      else if(c==='confirm'){if(!doc.id||!persist())return;const lines=doc.lines.filter(l=>selectedManualLines.has(l.number)&&l.status==='On Hold');if(!lines.length)return error('Select an On Hold line.');for(const l of lines)l.status='Confirmed';updateManualStatus(doc);records[records.findIndex(d=>d.id===doc.id)]=clone(doc);save();refresh();}
      else if(c==='create'){if(!persist())return;const entries=eligibleLines(doc);if(!entries.length)return error('No confirmed unassigned lines have reached their Cut-off Date.');selectedBilling=createBilling([doc.id]).id;go('billing');}
      else if(c.startsWith('line-details:')){capture();detailLine=doc.lines.find(l=>l.number===Number(c.slice(13)));const l=detailLine;const lock=l.status==='On Hold'?'':'disabled';const f=(label,id,key,type='text')=>field(label,input(id,l[key]??'',`type="${type}" ${type==='number'?'step="any"':''} ${lock}`));$('wsManualLineBody').innerHTML=`<div class="ws-error" id="wsManualLineError" role="alert"></div><div class="ws-preview-groups">${groupFields('Line',field('Line',input('wsLineNumber',l.number,'readonly'))+field('Item',select('wsLineItem',[['','Not specified'],...manualItems.map(([id,name])=>[id,id+' · '+name]),...(l.item&&!manualItems.some(([id])=>id===l.item)?[[l.item,l.item+' · Saved item']]:[])],l.item||'',lock))+f('Description','wsLineDescription','description')+f('Detail Text','wsLineText','detailText')+f('Quantity','wsLineQuantity','quantity','number')+f('Unit','wsLineUnit','unit')+f('Price','wsLinePrice','price','number')+f('Net Amount','wsLineNet','net','number'))}${groupFields('Tax & Posting',field('Tax Country',select('wsLineCountry',[['SA','SA']],l.taxCountry,lock))+field('Tax Code',select('wsLineTax',[['0','0 · 0%'],['15','15 · 15%']],String(l.tax),lock))+field('Ledger Account',select('wsLineLedger',ledgerChoices,l.ledger,lock))+field('GL Code',input('wsLineGL','','disabled title="Use General Ledger Code is off in the company profile"'))+f('Dimension','wsLineDimension','dimension')+f('Cut-off Date','wsLineCutoff','cutoff','date')+field('Tax Amount',input('wsLineTaxAmount',money(Math.round(cents(l.net)*l.tax/100)),'readonly'))+field('Gross Amount',input('wsLineGross',money(cents(l.net)+Math.round(cents(l.net)*l.tax/100)),'readonly'))+field('Currency',input('wsLineCurrency','SAR','readonly'))+field('Invoice Status',input('wsLineStatus',l.status,'readonly')))}</div>`;$('wsManualLineDialog').showModal();}
      else if(c==='cancel-line')$('wsManualLineDialog').close();
      else if(c==='save-line'){if(detailLine?.status!=='On Hold')return $('wsManualLineDialog').close();const temp=clone(detailLine);for(const [key,id]of Object.entries({item:'wsLineItem',description:'wsLineDescription',detailText:'wsLineText',quantity:'wsLineQuantity',unit:'wsLineUnit',price:'wsLinePrice',net:'wsLineNet',taxCountry:'wsLineCountry',ledger:'wsLineLedger',dimension:'wsLineDimension',cutoff:'wsLineCutoff'}))temp[key]=$(id).value;temp.tax=Number($('wsLineTax').value);if(temp.item&&!temp.unit)temp.unit=temp.item==='MARBLE-01'?'m²':'pcs';if(temp.item&&!temp.description)temp.description=manualItems.find(([id])=>id===temp.item)?.[1]||temp.item;if(temp.quantity!==''&&temp.price!=='')temp.net=(Math.round(Number(temp.quantity)*Number(temp.price)*100)/100).toFixed(2);const issue=lineError(temp);if(issue){$('wsManualLineError').textContent=issue;return;}Object.assign(detailLine,temp);$('wsManualLineDialog').close();refresh();}
    });
  }
  function createBilling(invoiceIds){const entries=invoiceIds.flatMap(id=>{const doc=finance().sales.find(d=>d.id===id);return eligibleLines(doc).map(l=>({manualId:id,line:l.number}));});const batch={id:nextId('IB-',finance().billing),date:today(),status:'Ready',invoiceIds:[...new Set(entries.map(e=>e.manualId))],entries};finance().billing.push(batch);save();return batch;}
  function renderBilling(container){
    const db=finance();const candidates=db.sales.filter(d=>eligibleLines(d).length);const batch=db.billing.find(b=>b.id===selectedBilling)||db.billing.at(-1);const done=batch?.status==='Posted';if(batch)billingDocuments(db,batch);
    const selected=batch?(batch.entries||[]).map(e=>({doc:db.sales.find(d=>d.id===e.manualId),line:e.line})).map(e=>({...e,record:e.doc?.lines.find(l=>l.number===e.line)})).filter(e=>e.record):[];
    const numberingLocked=!!batch?.documents?.some(document=>document.number);
    container.innerHTML=head('Invoicing Batches','cisli2100m000 · cisli2200m000','Invoicing',btn('Print / Reprint','print-documents')+btn('Manual Sales Invoices','sales')+btn('Process','process',true,!batch||done))+errorBox+panel('Confirmed Billable Lines',table(['Select','Manual Sales ID','Eligible Lines','Amount'],candidates.map(d=>`<tr><td><input type="checkbox" data-ws-bill-select value="${esc(d.id)}" aria-label="Select ${esc(d.id)}"></td><td>${esc(d.id)}</td><td>${eligibleLines(d).map(l=>l.number).join(', ')}</td><td>${money(salesTotals({lines:eligibleLines(d)}).total)}</td></tr>`).join('')),btn('Create Batch','new',false,!candidates.length))+panel('Invoicing Batches',table(['Batch','Date','Status','Financial Batch',''],db.billing.map(b=>`<tr><td>${esc(b.id)}</td><td>${esc(b.date)}</td><td>${status(b.status)}</td><td>${(b.financialBatchIds||[]).map(id=>{const invoice=state.receivables.invoices.find(item=>item.financialBatchId===id);return invoice?btn(id,'sales-batch:'+invoice.id):esc(id);}).join(' ')}</td><td>${btn('Open','open:'+b.id)}</td></tr>`).join('')))+(batch?panel('Compose / Print / Post',`<div class="ws-panel-body ws-billing-process"><div class="ws-checks"><label><input type="checkbox" id="wsCompose" ${batch.status==='Ready'?'checked':'disabled'}>Compose</label><label><input type="checkbox" id="wsPrint" ${['Ready','Ready to Print'].includes(batch.status)?'checked':'disabled'}>Print</label><label><input type="checkbox" id="wsPost" ${!done?'checked':'disabled'}>Post</label></div>${form(field('Transaction Type',select('wsSalesTypeCode',(window.lnFinanceUI?.allowedTypes('Sales Invoices')||[]).map(t=>[t.code,t.code+' · '+t.description]),batch.typeCode||'',numberingLocked?'disabled':''))+field('Manual Document Number',input('wsSalesManualNumber',batch.manualNumber||'','maxlength="8" '+(numberingLocked?'readonly':'')))+field('Invoicing Batch',input('wsBillingID',batch.id,'readonly'))+field('Print Type',select('wsPrintType',[['Original','Original'],['Draft','Draft']],'Original',done?'disabled':'')))}</div>`+table(['Manual Sales ID','Line','Amount','Status','Invoice'],selected.map(e=>`<tr><td>${esc(e.doc.id)}</td><td>${e.line}</td><td>${money(salesTotals({lines:[e.record]}).total)}</td><td>${status(e.record.status)}</td><td>${esc(e.record.finalInvoice||'')}</td></tr>`).join(''))+btn('Open Entries','ar',false,!done)):'');
    action(container,c=>{if(c==='print-documents'){window.lnPrinting.show('sales',batch?.id||'');}else if(c.startsWith('sales-batch:'))return openSalesBatch(c.slice(12));else if(c==='sales'){salesDraft=null;go('sales');}else if(c==='ar')go('ar-inquiry');else if(c==='new'){const ids=Array.from(container.querySelectorAll('[data-ws-bill-select]:checked')).map(e=>e.value);if(!ids.length)return error('Select confirmed lines.');selectedBilling=createBilling(ids).id;refresh();}else if(c.startsWith('open:')){selectedBilling=c.slice(5);refresh();}else if(c==='process'){
      if(!batch||done)return;const invalid=dateIssue(batch.date);if(invalid)return error(invalid);
      const compose=$('wsCompose').checked,print=$('wsPrint').checked,post=$('wsPost').checked,original=$('wsPrintType').value==='Original';let target=batch.status;
      if(compose&&target==='Ready')target='Ready to Print';
      if(print){if(target!=='Ready to Print')return error('Compose before printing.');if(original)target='Printed';}
      if(post&&target!=='Printed')return error('Print the Original invoice before posting.');if(post)target='Posted';
      if(target===batch.status&&!print)return error('Choose the next processing action.');
      const before=clone(state);
      try{
        if(!numberingLocked){batch.typeCode=$('wsSalesTypeCode')?.value||batch.typeCode;batch.manualNumber=$('wsSalesManualNumber')?.value||'';}
        if(!window.lnFinanceEngine||!window.lnFinancialJournals)throw Error('The financial journal engine is unavailable.');
        if(window.lnFinancialJournals&&target==='Posted'){
          const rows=billingDocuments(db,batch).map(document=>{
            const manual=db.sales.find(d=>d.id===document.manualId);
            return window.lnFinancialJournals.sales({...document,number:document.number||`pending:${document.manualId}`,typeCode:document.typeCode||batch.typeCode,manualNumber:batch.manualNumber},manual.lines.filter(l=>document.lineNumbers.includes(l.number)));
          });
          window.lnFinancialJournals.validateAll(rows);
        }
      for(const document of billingDocuments(db,batch)){
        const doc=db.sales.find(d=>d.id===document.manualId),lines=doc.lines.filter(l=>document.lineNumbers.includes(l.number));
        if(['Printed','Posted'].includes(target)&&!document.number){Object.assign(document,window.lnFinanceEngine.allocateDocument(batch.typeCode||window.lnFinanceEngine.types('Sales Invoices')[0]?.code,{category:'Sales Invoices',date:batch.date,manualNumber:batch.manualNumber}));document.number=allocateInvoiceNumber(db);document.manualNumber=batch.manualNumber;}
        if(document.number){doc.finalInvoice ||= document.number;for(const l of lines)l.finalInvoice=document.number;}
        if(target==='Posted'&&!state.receivables.invoices.some(i=>i.id===document.number)){
          window.lnFinancialJournals.postAll([window.lnFinancialJournals.sales(document,lines)]);
          state.receivables.invoices.push({id:document.number,accountingDocument:document.accountingDocument,typeCode:document.typeCode,customer:doc.customer,soldTo:doc.soldTo,payBy:doc.payBy||doc.customer,date:document.date,due:dueDate(document.date,doc.paymentTerms),reference:doc.reference||'',total:salesTotals({lines}).total,manualId:doc.id,lineNumbers:document.lineNumbers,billingId:batch.id,paymentTerms:doc.paymentTerms,method:doc.method,department:doc.department});
        }
        for(const l of lines)l.status=target;updateManualStatus(doc);
      }
      batch.status=target;if(target==='Posted')linkSalesFinancialBatch(db,batch);salesDraft=null;save();renderAR();refresh();showToast(batch.id+' '+target);if(print){const details=finance().billing.find(b=>b.id===batch.id);showBillingOutput(details,original);}
      }catch(e){state=before;save();refresh();error(e.message);}
    }});
  }

  function renderOpenEntries(container) {
    const records=filterReview('ar',state.receivables.invoices);
    const rows=records.slice().reverse().map(invoice=>{
      const financial=salesFinancialState(invoice),settled=collectedFor(invoice.id),open=arBalance(invoice);
      return `<tr data-sales-invoice="${esc(invoice.id)}"><td><strong>${esc(invoice.id)}</strong><span class="ws-cell-detail">${esc(invoice.accountingDocument||'Legacy document')}</span></td><td>${esc(invoice.customer)}<span class="ws-cell-detail">${esc(arCustomerName(invoice.customer))}</span></td>
      <td>${esc(invoice.date)}<span class="ws-cell-detail">Due ${esc(invoice.due||'—')}</span></td><td>${esc(invoice.reference||'')}</td><td>${status(invoice.manualId?'Posted':'Legacy')}</td><td>${financial.batchId?btn(financial.batchId,'sales-batch:'+invoice.id):'—'}<span class="ws-cell-detail">${esc(financial.finalizationStatus)}${financial.legacy?' · Historical':''}</span>${financial.runNumber?'<span class="ws-cell-detail">'+esc(financial.runNumber)+'</span>':''}</td>
      <td class="numeric">${money(invoice.total)}</td><td class="numeric">${money(settled)}</td><td class="numeric">${money(pendingForInvoice('ar',invoice.id))}</td><td class="numeric">${money(open)}</td>
      <td>${status(open===0?'Paid':settled>0?'Partially paid':'Open',open===0?'success':'pending')}</td><td>${invoice.manualId?btn('Manual Sales Invoice','sales-invoice:'+invoice.id):''}${btn('Record Receipt','receive:'+invoice.id,false,open<=0)}${btn('Receipt Details','receipt-details:'+invoice.id)}</td></tr>`;
    }).join('');
    const total=records.reduce((sum,i)=>sum+i.total,0),received=records.reduce((sum,i)=>sum+collectedFor(i.id),0);
    const credits=finance().credits.filter(credit=>credit.amount-credit.assigned>0);
    const creditRows=credits.map(credit=>`<tr><td>${esc(credit.id)}</td><td>${esc(arCustomerName(credit.customer))}</td><td>${esc(bankTypes[credit.type])}</td><td class="numeric">${money(credit.amount)}</td><td class="numeric">${money(credit.amount-credit.assigned)}</td>
      <td>${select('wsCreditInvoice-'+credit.id,[['','Select open invoice'],...records.filter(i=>i.customer===credit.customer&&arBalance(i)>0).map(i=>[i.id,i.id+' · '+money(arBalance(i))])])}</td>
      <td>${input('wsCreditAmount-'+credit.id,'','type="number" min=".01" step=".01" aria-label="Assign amount"')}</td><td>${btn('Assign','assign:'+credit.id)}</td></tr>`).join('');
    container.innerHTML=head('Invoice-to Business Partner Open Entries','tfacr2520m000','Financials / Accounts Receivable',(reviewFilters.ar.batchId||reviewFilters.ar.manualId?btn('All Customer Entries','clear-sales-batch'):'')+btn('Manual Sales Invoices','sales'))
      +help('Post ينشئ مستحق العميل ويتيح اختياره للتحصيل. ترحيل Financial Batch يعتمد قيود الفاتورة ولا يسجل تحصيلًا. المبالغ Pending تخص حركات بنك محفوظة ولم تُرحّل بعد؛ الرصيد يتغير بعد ترحيل التحصيل.')
      +errorBox+reviewSelection('ar')+`<div class="ws-summary"><div class="ws-summary-box"><span>Invoice total (SAR)</span><strong>${money(total)}</strong></div><div class="ws-summary-box"><span>Received (SAR)</span><strong>${money(received)}</strong></div><div class="ws-summary-box"><span>Open balance (SAR)</span><strong>${money(total-received)}</strong></div></div>`
      +panel('Pending Transactions',table(['Invoice','Pending (not finalized)'],records.filter(i=>pendingForInvoice('ar',i.id)>0).map(i=>`<tr><td>${esc(i.id)}</td><td>${money(pendingForInvoice('ar',i.id))}</td></tr>`).join('')))
      +panel('Customer Open Entries',table(['Invoice / Accounting Document','Invoice-to Business Partner','Invoice / Due Date','Reference','Invoice Status','Financial Batch / Finalization','Invoice Amount','Settled','Pending','Balance','Payment Status',''],rows,'No open entries match this selection.',{className:'ws-sales-open-entries',width:1460}))
      +`<dialog class="dialog ws-related-documents" id="wsARRelated"><header class="dialog-header"><h2>Receipt-related Documents</h2></header><div class="dialog-body" id="wsARRelatedBody"></div><div class="dialog-actions">${btn('Close','close-ar-details')}</div></dialog>`+panel('Available Customer Credits',table(['Receipt','Customer','Type','Received','Remaining','Invoice','Amount',''],creditRows,'No unassigned advances or receipts.'));
    bindReview(container,'ar');
    action(container,command=>{
      if(command==='close-ar-details')$('wsARRelated').close();else if(command.startsWith('receipt-details:')){$('wsARRelatedBody').innerHTML=relatedMarkup('ar',command.slice(16));$('wsARRelated').showModal();}else if(command==='sales')go('sales');
      else if(command.startsWith('sales-batch:'))openSalesBatch(command.slice(12));
      else if(command.startsWith('sales-invoice:'))openSalesInvoice(command.slice(14));
      else if(command==='clear-sales-batch'){delete reviewFilters.ar.batchId;delete reviewFilters.ar.manualId;refresh();}
      else if(command.startsWith('receive:')){
        const invoice=records.find(i=>i.id===command.slice(8));
        openBankEntry({kind:'receipt',invoiceId:invoice.id});
      }
      else if(command.startsWith('assign:')){
        const credit=credits.find(c=>c.id===command.slice(7));
        if(!credit)return;
        const invoice=records.find(i=>i.id===$('wsCreditInvoice-'+credit.id).value&&i.customer===credit.customer);
        const raw=$('wsCreditAmount-'+credit.id).value;
        if(!invoice||!validAmount(raw)||cents(raw)>Math.min(arBalance(invoice),credit.amount-credit.assigned))return error('Choose an open invoice and a positive amount within both available balances.');
        try{stageAssignment({side:'ar',creditId:credit.id,invoiceId:invoice.id,amountCents:cents(raw),date:today()});}catch(e){error(e.message);}
      }
    });
  }

  let invoicingParty = '', invoicingSource = '', invoicingView = 'billable';
  function renderInvoicing(container) {
    const matches=(customer,...refs)=>(!invoicingParty||customer===invoicingParty)&&(!invoicingSource||refs.some(r=>String(r||'').toLowerCase().includes(invoicingSource.toLowerCase())));
    const manual=finance().sales.filter(i=>matches(i.customer,i.id,i.reference,i.finalInvoice));
    const issued=state.receivables.invoices.filter(i=>matches(i.customer,i.id,i.reference,i.manualId));
    const billable=manual.map(i=>({...i,lines:i.lines.filter(l=>l.status!=='Posted')})).filter(i=>i.lines.length);
    const customers=state.receivables.customers.map(c=>[c.code,c.code+' · '+c.name]);
    const totals=billable.reduce((sum,i)=>{const t=salesTotals(i);sum.net+=t.net;sum.tax+=t.tax;return sum;},{net:0,tax:0});
    const stages=['On Hold','Confirmed','Ready to Print','Printed'];
    const colors=['#d39a45','#e3bd72','#4e92be','#4fa789'];
    const counts=stages.map(stage=>billable.reduce((n,i)=>n+i.lines.filter(l=>l.status===stage).length,0));
    const count=counts.reduce((a,b)=>a+b,0);let angle=0;
    const segments=counts.map((n,i)=>{const start=angle;angle+=count?n/count*360:0;return colors[i]+' '+start+'deg '+angle+'deg';}).join(',');
    const ring=(title,value,fill,legend)=>`<section class="ws-status-chart"><h2>${title}</h2><div class="ws-chart-body"><div class="ws-donut" style="background:${fill}" role="img" aria-label="${title}: ${value}"><span><strong>${value}</strong><small>${title==='Billable Line Status'?'SAR':'exceptions'}</small></span></div>${legend||''}</div></section>`;
    const legend=`<div class="ws-chart-legend">${stages.map((stage,i)=>`<div><i style="background:${colors[i]}"></i>${stage}<b>${counts[i]}</b></div>`).join('')}</div>`;
    const amountBoxes=[['Revenue',totals.net],['Cost',0],['Discount',0],['Margin',totals.net],['Tax',totals.tax]].map(([label,value])=>`<div class="ws-invoice-total" title="${label==='Cost'||label==='Discount'?'Not modeled in this training dataset':label}"><strong>${money(value)} SAR</strong><span>${label}</span></div>`).join('');
    const billableRows=billable.flatMap(i=>i.lines.map((line,index)=>`<tr><td>2000</td><td>${status('Manual Sales')}</td><td>${esc(i.id)}</td><td>${line.number}</td><td>${esc(i.soldTo||i.customer)}</td><td>${esc(line.cutoff||i.date)}</td><td class="numeric">${money(cents(line.net))} SAR</td><td>${status(line.status)}</td><td>${btn('Open','manual:'+i.id)}${btn('Preview Invoice','preview:'+i.id)}${btn('Create Invoice','create-manual:'+i.id,false,!eligibleLines(i).length)}</td></tr>`)).join('');
    const issuedRows=issued.map(i=>{const financial=salesFinancialState(i);return `<tr><td>${esc(i.id)}<span class="ws-cell-detail">${esc(i.accountingDocument||'Legacy document')}</span></td><td>${esc(i.manualId||'—')}</td><td>${esc(arCustomerName(i.customer))}</td><td>${esc(i.date)}</td><td class="numeric">${money(i.total)}</td><td class="numeric">${money(arBalance(i))}</td><td>${status('Posted','success')}</td><td>${financial.batchId?btn(financial.batchId,'sales-batch:'+i.id):'—'}<span class="ws-cell-detail">${esc(financial.finalizationStatus)}</span>${financial.runNumber?'<span class="ws-cell-detail">'+esc(financial.runNumber)+'</span>':''}</td><td>${btn('Open Invoice','invoice:'+i.id)}${btn('Open Entries','invoice-inquiry:'+i.id)}</td></tr>`;}).join('');
    const filters=field('Invoice-to BP',select('ws360Customer',[['','All customers'],...customers],invoicingParty))+field('Source Document',`<div class="ws-source-fields">${input('ws360SourceCompany','2000','readonly aria-label="Source company"')}${select('ws360SourceType',[['Manual Sales','Manual Sales']],'Manual Sales','aria-label="Source type"')}${input('ws360Source',invoicingSource,'placeholder="ID or reference" aria-label="Source document"')}</div>`);
    container.innerHTML=head('Invoicing 360','cisli3600m000','Invoicing',btn('+ Manual Sales Invoice','new-manual')+btn('Manual Sales Invoices','sales')+btn('Invoicing Batches','billing'))+
      `<section class="ws-invoicing-top"><div class="ws-invoice-selection">${field('Financial Company',input('ws360Company','2000','readonly'))}<h2>Invoice Filter</h2><div class="ws-invoice-filter">${filters}<div class="ws-filter-actions">${btn('Apply Filter','filter',true)}${btn('Show All','all')}</div></div><div class="ws-invoice-totals">${amountBoxes}</div></div>${ring('Billable Line Status',money(totals.net),count?'conic-gradient('+segments+')':'#dce1e2',legend)}${ring('Exception Origins',0,'#dce1e2','<span class="ws-chart-empty">No exceptions in training data</span>')}</section>`+
      `<div class="ws-view-tabs ws-section-tabs" aria-label="Invoice view">${btn('Billable Lines','billable',invoicingView==='billable')}${btn('Invoices','posted',invoicingView==='posted')}</div>`+
      (invoicingView==='billable'?panel('Billable Lines',table(['Source Company','Source Type','Source Document','Line','Sold-to BP','Cut-off Date','Billable Amount','Invoice Status',''],billableRows,'No unposted manual sales invoices.')):panel('Invoices',table(['Invoice / Accounting Document','Manual Sales ID','Invoice-to BP','Date','Invoice Amount (SAR)','Open Balance (SAR)','Invoice Status','Financial Batch / Finalization',''],issuedRows,'No posted invoices match the filter.')))+
      `<dialog class="dialog ws-invoice-preview" id="wsInvoicePreview"><header class="dialog-header"><h2 id="wsPreviewTitle">Invoice</h2></header><div class="dialog-body" id="wsPreviewBody"></div><div class="dialog-actions">${btn('Close','close-preview')}</div></dialog>`;
    action(container,command=>{
      if(command==='filter'){invoicingParty=$('ws360Customer').value;invoicingSource=$('ws360Source').value.trim();refresh();}
      else if(command==='all'){invoicingParty='';invoicingSource='';refresh();}
      else if(command==='billable'||command==='posted'){invoicingView=command;refresh();}
      else if(command==='new-manual'){newSales();go('sales');}
      else if(command==='sales'){salesDraft=null;go('sales');}
      else if(command==='billing')go('billing');
      else if(command==='open-entries')go('ar-inquiry');
      else if(command.startsWith('sales-batch:'))openSalesBatch(command.slice(12));
      else if(command.startsWith('invoice-inquiry:'))openReview('ar',command.slice(16));
      else if(command==='close-preview')$('wsInvoicePreview').close();
      else if(command.startsWith('create-manual:')){
        const invoice=finance().sales.find(i=>i.id===command.slice(14));if(!invoice||!eligibleLines(invoice).length)return;
        selectedBilling=createBilling([invoice.id]).id;go('billing');
      }else if(command.startsWith('manual:')){salesDraft=clone(finance().sales.find(i=>i.id===command.slice(7)));salesHeaderTab='common';go('sales');}
      else if(command.startsWith('preview:')||command.startsWith('invoice:')){
        const posted=command.startsWith('invoice:');const id=command.slice(8);
        const invoice=posted?state.receivables.invoices.find(i=>i.id===id):finance().sales.find(i=>i.id===id);
        if(!invoice)return;
        const manual=posted?finance().sales.find(i=>i.id===invoice.manualId):invoice;
        const previewLines=manual?(posted?manual.lines.filter(l=>invoice.lineNumbers?invoice.lineNumbers.includes(l.number):true):manual.lines):[];
        const t=manual?salesTotals({lines:previewLines}):{net:invoice.total,tax:0,total:invoice.total};
        $('wsPreviewTitle').textContent=posted?'Invoice '+invoice.id:'Preview Invoice · '+invoice.id;
        const batch=finance().billing.find(b=>posted&&invoice.billingId?b.id===invoice.billingId:b.invoiceIds.includes(manual?.id));
        $('wsPreviewBody').innerHTML=`<div class="ws-preview-groups">${groupFields('Invoice',field('Financial Company',input('wsPreviewCompany','2000','readonly'))+field('Accounting Document',input('wsPreviewAccountingDocument',invoice.accountingDocument||'Legacy document','readonly'))+field('Invoice Number',input('wsPreviewNumber',posted?invoice.id:'Draft · '+invoice.id,'readonly'))+field('Invoice Date',input('wsPreviewDate',invoice.date,'readonly'))+field('Due Date',input('wsPreviewDue',invoice.due||dueDate(invoice.date,manual?.paymentTerms||30),'readonly'))+field('Invoicing Batch',input('wsPreviewBatch',batch?.id||'','readonly'))+field('Invoice-to BP',input('wsPreviewParty',invoice.customer+' · '+arCustomerName(invoice.customer),'readonly')))}${groupFields('Summary',field('Net Amount',input('wsPreviewNet',money(t.net)+' SAR','readonly'))+field('Tax Amount',input('wsPreviewTax',manual?money(t.tax)+' SAR':'Not available','readonly'))+field('Invoice Amount',input('wsPreviewTotal',money(t.total)+' SAR','readonly'))+field('Open Balance',input('wsPreviewBalance',posted?money(arBalance(invoice))+' SAR':'Not posted','readonly')))}</div>`+table(['Source Document','Line','Description','Net Amount','Tax','Gross Amount'],previewLines.map((line,index)=>`<tr><td>${esc(manual.id)}</td><td>${line.number}</td><td>${esc(line.description)}</td><td>${money(cents(line.net))}</td><td>${line.tax}%</td><td>${money(cents(line.net)+Math.round(cents(line.net)*line.tax/100))}</td></tr>`).join(''));
        $('wsInvoicePreview').showModal();
      }
    });
  }

  const profileDefaults={historyUpdateMode:'Batch Processing',checksumsRequired:false,blockBackdating:false,closedPeriods:[],paymentApprovalRequired:false,paymentDifferenceLimit:0,paymentDifferencePercent:0,discountLimit:0,surchargeLimit:0,commissionLimit:0,allowOverdraft:false};
  let selectedBankDocument='';
  function linkSalesFinancialBatch(db,billing,legacy=false) {
    const invoices=state.receivables.invoices.filter(invoice=>invoice.billingId===billing.id&&invoice.manualId);
    for(const invoice of invoices){
      if(invoice.financialBatchId&&db.batches.some(batch=>batch.id===invoice.financialBatchId))continue;
      const journal=db.extended?.journals.find(item=>item.sourceKey==='sales-invoice:'+invoice.id&&!item.voided&&item.status!=='Voided');
      // Historical invoices without a journal retain their opening balance; never invent a posting.
      if(!journal){if(legacy)invoice.legacyFinancialBatch=true;continue;}
      const finalized=journal.status==='Finalized';
      let batch=db.batches.find(item=>item.generatedBy==='Sales Invoicing'&&item.billingId===billing.id&&!!item.legacySales===legacy&&(item.status==='Finalized')===finalized);
      if(!batch){batch={id:nextId('FB-',db.batches),date:billing.date,reference:billing.id,type:'Sales Invoices',typeCode:invoice.typeCode||journal.typeCode,status:finalized?'Finalized':'Ready',generatedBy:'Sales Invoicing',billingId:billing.id,legacySales:legacy,lines:[],documents:[],transactionTypes:[],nextLine:1};if(finalized)batch.finalized=journal.finalized||'';db.batches.push(batch);}
      const typeCode=invoice.typeCode||journal.typeCode;
      if(!batch.transactionTypes.some(type=>type.code===typeCode))batch.transactionTypes.push({code:typeCode,category:'Sales Invoices',controlAmount:0});
      const source=db.sales.find(item=>item.id===invoice.manualId),lines=source?.lines.filter(line=>invoice.lineNumbers?.includes(line.number))||[];
      const totals=lines.length?salesTotals({lines}):null;
      const document={id:'SD-'+invoice.id,kind:'sales-registration',typeCode,date:invoice.date,accountingDocument:invoice.accountingDocument||journal.accountingDocument||'',invoice:invoice.id,status:finalized?'Finalized':'Posted'};
      const number=batch.nextLine++;
      batch.documents.push(document);batch.lines.push({id:batch.id+'-L'+number,number,type:'sales-registration',typeCode,documentId:document.id,invoice:invoice.id,date:invoice.date,amount:invoice.total,net:totals?.net,tax:totals?.tax,sourceKey:'sales-invoice:'+invoice.id});
      invoice.financialBatchId=batch.id;invoice.financialFinalized=finalized;if(finalized&&batch.finalizationRun)invoice.financialRun=batch.finalizationRun;
      const type=batch.transactionTypes.find(item=>item.code===typeCode);type.controlAmount=batch.lines.filter(line=>line.typeCode===typeCode).reduce((sum,line)=>sum+line.amount,0);
      billing.financialBatchIds=[...new Set([...(billing.financialBatchIds||[]),batch.id])];
    }
  }
  function normalizeWorkflow(db){
    db.profile={...profileDefaults,...db.profile};db.schemaVersion=3;db.nextBankDocument ||= 1;db.nextFinalizationRun ||= 1;
    for(const batch of db.batches){
      batch.lines ||= [];batch.documents ||= [];batch.nextLine ||= 1;
      batch.transactionTypes ||= batch.typeCode?[{code:batch.typeCode,category:typeCategory(batch.type),controlAmount:batch.controlAmount||0}]:[];
      if(batch.transactionTypes[0]&&!batch.transactionTypes.some(type=>type.code===batch.typeCode)){batch.typeCode=batch.transactionTypes[0].code;batch.type=entryCategory(batch.transactionTypes[0].category);}
      for(const doc of batch.documents)doc.typeCode ||= doc.accountingDocument?.split('/')[0].trim()||batch.typeCode||'';
      for(const [index,line]of batch.lines.entries()){
        line.id ||= batch.id+'-L'+(index+1);line.number ||= index+1;batch.nextLine=Math.max(batch.nextLine,line.number+1);
        if(!line.documentId){let doc=batch.documents.find(d=>d.bank===(line.bank||'')&&d.kind===(line.type==='assignment'?'assignment':'bank'));
          if(!doc){doc={id:'BD-'+String(db.nextBankDocument++).padStart(6,'0'),bank:line.bank||'',kind:line.type==='assignment'?'assignment':'bank',date:line.date||batch.date};batch.documents.push(doc);}line.documentId=doc.id;}
        line.sourceKey ||= [batch.id,line.documentId,line.id].join('/');
        line.typeCode ||= batch.documents.find(doc=>doc.id===line.documentId)?.typeCode||(line.type==='registration'?state.invoices.find(invoice=>invoice.id===line.invoice)?.typeCode:'')||batch.typeCode||'';
      }
      if(batch.status==='Finalized'&&!batch.finalizationRun&&batch.generatedBy!=='Sales Invoicing')batch.finalizationRun='LEGACY-'+batch.id;
    }
    for(const invoice of state.invoices){invoice.registrationStatus ||= invoice.type==='cost'?'Transactions Entered':'Approved';invoice.registrationFinalized ??= true;invoice.holdReason ||= '';}
    for(const [name,records]of [['receipt',state.receivables.receipts],['payment',state.payments],['assignment',state.assignments],['journal',db.journal],['credit',db.credits]])for(const record of records)record.sourceKey ||= 'legacy:'+name+':'+record.id;
    for(const billing of db.billing.filter(item=>item.status==='Posted'))linkSalesFinancialBatch(db,billing,true);
  }
  const profile=()=>finance().profile;
  function dateIssue(value){
    if(!calendarDate(value))return 'Enter a valid calendar date.';
    if(profile().closedPeriods.includes(value.slice(0,7)))return 'The financial period is closed.';
    if(profile().blockBackdating&&profile().lastTransactionDate&&value<profile().lastTransactionDate)return 'Backdating is blocked for this transaction type.';
    return '';
  }
  function cashDocument(batch,create=true,bank=''){
    const code=selectedType(batch)?.code||batch.typeCode;
    let doc=batch.documents.find(d=>d.id===selectedBankDocument&&d.kind==='bank'&&d.typeCode===code)||batch.documents.find(d=>d.kind==='bank'&&d.typeCode===code);
    if(!doc&&create){doc={id:'BD-'+String(finance().nextBankDocument++).padStart(6,'0'),bank:bank||banks[0]||'',date:batch.date,kind:'bank',typeCode:code};batch.documents.push(doc);save();}
    selectedBankDocument=doc?.id||'';return doc;
  }
  function newCashDocument(batch,bank){const doc={id:'BD-'+String(finance().nextBankDocument++).padStart(6,'0'),bank:bank||banks[0]||'',date:batch.date,kind:'bank',typeCode:selectedType(batch)?.code||batch.typeCode};batch.documents.push(doc);selectedBankDocument=doc.id;bankDraft=null;editingBankLine='';save();return doc;}
  function pendingForInvoice(side,id,excludeKey=''){
    return finance().batches.filter(b=>b.status!=='Finalized').flatMap(b=>b.lines).filter(l=>l.sourceKey!==excludeKey&&l.invoice===id&&((side==='ar'&&l.type==='receipt')||(side==='ap'&&l.type==='payment')||(l.type==='assignment'&&l.side===side))).reduce((sum,l)=>sum+(l.type==='assignment'?l.amount:settlementAmount(l)),0)+(window.lnFinanceEngine?.pendingCredits(side,id)||0);
  }
  function pendingCredit(side,id,excludeKey=''){return finance().batches.filter(b=>b.status!=='Finalized').flatMap(b=>b.lines).filter(l=>l.sourceKey!==excludeKey&&l.type==='assignment'&&l.side===side&&l.creditId===id).reduce((sum,l)=>sum+l.amount,0);}
  function invoicePaymentEligibility(value){const invoice=typeof value==='string'?state.invoices.find(i=>i.id===value):value;if(!invoice)return{allowed:false,reason:'Choose a registered purchase invoice.'};if(invoice.voided)return{allowed:false,reason:'The invoice is voided.'};if(invoice.holdReason)return{allowed:false,reason:'Payment blocked by Hold Reason: '+invoice.holdReason};if(profile().paymentApprovalRequired&&!invoice.approvedForPayment)return{allowed:false,reason:'Payment approval is required.'};if(invoice.type==='cost'&&invoice.registrationStatus!=='Transactions Entered'&&invoice.registrationStatus!=='Approved')return{allowed:false,reason:'Enter balanced accounting distribution before payment.'};if(invoice.type!=='cost'&&invoice.registrationStatus!=='Approved')return{allowed:false,reason:'Match and approve this purchase invoice before payment.'};return{allowed:true,reason:''};}
  function payerFor(type,invoice,party){const bp=(isInbound(type)?state.receivables.customers:state.suppliers).find(p=>p.code===party);return isInbound(type)?invoice?.payBy||bp?.payBy||party:invoice?.payTo||bp?.payTo||party;}
  function deductionIssue(line,invoice){
    const d=line.deductions||zeroDeductions(),bp=(line.type==='receipt'?state.receivables.customers:state.suppliers).find(p=>p.code===line.party)||{};
    if(deductionKeys.some(k=>!Number.isSafeInteger(d[k]||0)||(d[k]||0)<0))return 'Deductions must be nonnegative currency amounts.';
    if((d.difference||0)>profile().paymentDifferenceLimit||(d.difference||0)>Math.round(invoice.total*profile().paymentDifferencePercent/100))return 'Payment difference exceeds the configured amount or percentage tolerance.';
    if((d.discount||0)>(invoice.discountLimit??bp.discountLimit??profile().discountLimit))return 'Discount exceeds the configured payment terms allowance.';
    if((d.surcharge||0)>(invoice.surchargeLimit??bp.surchargeLimit??profile().surchargeLimit))return 'Late payment surcharge exceeds the configured allowance.';
    if((d.commission||0)&&(!(bp.factored||invoice.factored)||line.type!=='receipt'||d.commission>profile().commissionLimit))return 'Factoring commission requires a factored customer and an authorized allowance.';
    return '';
  }
  function assignmentIssue(line){
    const invoice=(line.side==='ar'?state.receivables.invoices:state.invoices).find(i=>i.id===line.invoice);
    const credit=(line.side==='ar'?finance().credits:state.payments).find(c=>c.id===line.creditId);
    const party=invoice?.[line.side==='ar'?'customer':'supplier'];
    if(!invoice||!credit||credit[line.side==='ar'?'customer':'supplier']!==party)return 'Choose credit and invoice for the same business partner.';
    if(line.side==='ap'){const eligibility=invoicePaymentEligibility(invoice);if(!eligibility.allowed)return eligibility.reason;}
    const available=(line.side==='ar'?credit.amount-(credit.assigned||0):creditBalance(credit))-pendingCredit(line.side,credit.id,line.sourceKey);
    const remaining=(line.side==='ar'?arBalance(invoice):balance(invoice))-pendingForInvoice(line.side,invoice.id,line.sourceKey);
    if(!Number.isSafeInteger(line.amount)||line.amount<=0||line.amount>Math.min(available,remaining))return 'Assignment exceeds available credit or unreserved invoice balance.';
    return dateIssue(line.date);
  }
  function validateLine(line,batch){
    const dates=dateIssue(line.date);if(dates)return dates;
    if(line.type==='sales-registration'){
      const invoice=state.receivables.invoices.find(item=>item.id===line.invoice);
      if(!invoice||invoice.financialBatchId!==batch.id)return 'The posted sales invoice is not linked to this financial batch.';
      if(!Number.isSafeInteger(line.amount)||line.amount<=0||line.amount!==invoice.total)return 'The posted sales invoice amount does not match this financial batch.';
      const billing=finance().billing.find(item=>item.id===invoice.billingId);
      if(!billing||billing.status!=='Posted')return 'Post the sales invoice before financial finalization.';
      if(!window.lnFinanceEngine||!window.lnFinancialJournals?.finalizeSales)return 'The financial journal engine is unavailable.';
      const journal=window.lnFinanceEngine.data().journals.find(item=>item.sourceKey==='sales-invoice:'+invoice.id);
      if(!journal||journal.voided||journal.status==='Voided')return 'The posted sales invoice journal is missing or voided.';
      if(journal.typeCode!==line.typeCode||journal.accountingDocument!==invoice.accountingDocument)return 'The sales accounting document does not match its posted journal.';
      try{window.lnFinanceEngine.validateFinancialFinalizations([journal.sourceKey]);}catch(cause){return cause.message;}
      return '';
    }
    if(line.type==='registration'){
      const invoice=state.invoices.find(item=>item.id===line.invoice);
      if(!invoice||invoice.voided)return 'The purchase invoice is missing or voided.';
      if(invoice.type==='cost'&&(!Array.isArray(invoice.lines)||!invoice.lines.length||invoice.lines.some(item=>!item.account||!Number.isSafeInteger(item.amount)||item.amount<=0)||invoice.lines.reduce((sum,item)=>sum+item.amount,0)!==invoice.net))return 'Amount Unassigned must be zero before finalization.';
      if(!Number.isSafeInteger(invoice.total)||invoice.total!==invoice.net+invoice.tax||line.amount!==invoice.total)return 'The registered invoice amount does not match this financial batch.';
      if(line.approvalOnly?invoice.approvalBatchId!==batch.id:invoice.registrationBatchId!==batch.id)return 'The invoice is not linked to this financial batch.';
      if(!window.lnFinanceEngine||!window.lnFinancialJournals)return 'The financial journal engine is unavailable.';
      const keys=[line.approvalOnly?'purchase-approval:'+invoice.id:'purchase-registration:'+invoice.id];
      if(!line.approvalOnly&&invoice.type!=='cost'&&invoice.registrationStatus==='Approved')keys.push('purchase-approval:'+invoice.id);
      for(const key of keys){const journal=window.lnFinanceEngine.data().journals.find(item=>item.sourceKey===key);if(!journal||journal.voided||journal.status==='Voided')return 'The required posted journal is missing or voided: '+key;}
      try{window.lnFinanceEngine.validateFinancialFinalizations(keys);}catch(cause){return cause.message;}
      return '';
    }
    if(line.type==='assignment')return assignmentIssue(line);
    if(!line.bank||!banks.includes(line.bank)||!Number.isSafeInteger(line.amount)||line.amount<=0)return 'Enter a valid bank and positive amount.';
    if(!bankTypes[line.type])return 'Choose a valid bank transaction type.';
    const document=batch.documents.find(d=>d.id===line.documentId);if(document&&document.bank!==line.bank)return 'The line bank must match its bank document.';
    if(line.type==='journal'){if(!['deposit','withdraw'].includes(line.direction))return 'Choose debit or credit.';}
    else{
      if(!partyChoices(line.type).some(([code])=>code===line.party&&code))return 'Choose a valid invoice business partner.';
      if(['receipt','payment'].includes(line.type)){
        const side=line.type==='receipt'?'ar':'ap',invoice=(side==='ar'?state.receivables.invoices:state.invoices).find(i=>i.id===line.invoice&&i[side==='ar'?'customer':'supplier']===line.party);
        if(!invoice)return 'Choose an open invoice for this invoice business partner.';
        if(side==='ap'){const eligibility=invoicePaymentEligibility(invoice);if(!eligibility.allowed)return eligibility.reason;}
        const deductions=deductionIssue(line,invoice);if(deductions)return deductions;
        const remaining=(side==='ar'?arBalance(invoice):balance(invoice))-pendingForInvoice(side,invoice.id,line.sourceKey);
        if(settlementAmount(line)<=0||settlementAmount(line)>remaining)return 'Settlement exceeds the unreserved invoice balance. Record any excess as a separate Unallocated line.';
      }
    }
    if(!profile().allowOverdraft){
      const all=finance().batches.filter(b=>b.status!=='Finalized').flatMap(b=>b.lines).filter(l=>l.sourceKey!==line.sourceKey&&!['assignment','registration','sales-registration'].includes(l.type));const changes=lineTotals([...all,line]);
      if(cashBalance()+changes.cashChange<0)return 'The training cash-on-hand balance is insufficient.';
      if(Object.entries(changes.bankChanges).some(([bank,change])=>bankBalance(bank)+change<0))return 'The training bank balance is insufficient.';
    }
    return '';
  }
  function batchSourceTypeCodes(batch){
    const documentCodes=batch.documents.flatMap(document=>[document.typeCode,/^[A-Z0-9]{3}\s*\//.test(document.accountingDocument||'')?document.accountingDocument.split('/')[0].trim():'']);
    const invoiceCodes=batch.lines.filter(line=>line.type==='registration').map(line=>state.invoices.find(invoice=>invoice.id===line.invoice)?.typeCode);
    return [...new Set([...documentCodes,...invoiceCodes].filter(Boolean))];
  }
  function batchCodeIssue(batch,code){
    const codes=batchSourceTypeCodes(batch);
    return codes.some(original=>original!==code)?'The batch Transaction Type does not match its accounting documents. Select the original code'+(codes.length===1?' '+codes[0]: ' after reviewing the mixed source documents')+'.':'';
  }
  function typeIssue(batch,type){
    const lines=typeLines(batch,type.code);
    if(!lines.length)return 'Enter and save transactions for '+type.code+'.';
    const dates=dateIssue(batch.date);if(dates)return dates;
    if(!['Purchase Invoices','Sales Invoices','Cash'].includes(type.category)||type.category==='Purchase Invoices'&&lines.some(line=>line.type!=='registration')||type.category==='Sales Invoices'&&lines.some(line=>line.type!=='sales-registration')||type.category==='Cash'&&lines.some(line=>['registration','sales-registration'].includes(line.type)))return 'The transaction category does not match its documents.';
    try{window.lnFinanceEngine.usableType(type.code,type.category);}catch(cause){return cause.message;}
    if(profile().checksumsRequired&&(!Number.isSafeInteger(type.controlAmount)||type.controlAmount!==lines.reduce((sum,line)=>sum+line.amount,0)))return 'Control amount does not match the transaction total for '+type.code+'.';
    for(const line of lines){const doc=batch.documents.find(doc=>doc.id===line.documentId);if(doc?.typeCode&&doc.typeCode!==type.code)return 'The transaction type does not match its accounting document.';const invalid=validateLine(line,batch);if(invalid)return invalid;}
    return '';
  }
  function batchIssue(batch){
    if(!batch||batch.status==='Finalized'||!batch.lines.length)return 'The batch is empty or already finalized.';
    if(batch.status!=='Ready')return 'Only a Ready financial batch can be finalized.';
    const dates=dateIssue(batch.date);if(dates)return dates;
    if(!batch.typeCode||!batchTypes(batch).length)return 'Select and save the configured Transaction Type code for this batch before finalization.';
    try{window.lnFinanceEngine.periodCheck(batch.date,'GLD');}catch(cause){return cause.message;}
    if(batch.lines.some(line=>!batchTypes(batch).some(type=>type.code===lineTypeCode(batch,line))))return 'The batch contains a document with no matching transaction type.';
    for(const type of batchTypes(batch)){const invalid=typeIssue(batch,type);if(invalid)return invalid;}return '';
  }
  function finalizedSource(key){return [...state.receivables.receipts,...state.payments,...state.assignments,...finance().journal,...finance().credits].some(r=>r.sourceKey===key);}
  function finalizeBatch(batch){const invalid=batchIssue(batch);if(invalid)return error(invalid);$('wsFinalizeDevice').dataset.batch=batch.id;$('wsFinalizeDevice').showModal();}
  function commitBatch(batch,output='Display'){
    const invalid=batchIssue(batch);if(invalid){$('wsFinalizeDevice')?.close();return error(invalid);}
    const financialRows=[],registrationSources=[];
    try {
      if(window.lnFinanceEngine&&window.lnFinancialJournals){
        for(const entry of batch.lines){
          if(entry.type==='registration'){
            const invoice=state.invoices.find(i=>i.id===entry.invoice);
            for(const key of [`purchase-registration:${invoice.id}`,`purchase-approval:${invoice.id}`]){
              const journal=window.lnFinanceEngine.data().journals.find(j=>j.sourceKey===key);
              if(journal)registrationSources.push(key);
            }
          }else if(entry.type==='sales-registration')registrationSources.push('sales-invoice:'+entry.invoice);
          else if(!finalizedSource(entry.sourceKey))financialRows.push(window.lnFinancialJournals.bank(entry,batch));
        }
        window.lnFinanceEngine.validateFinancialFinalizations(registrationSources);
        window.lnFinancialJournals.validateAll(financialRows);
        for(const doc of batch.documents)if(['bank','assignment'].includes(doc.kind)&&batch.lines.some(line=>line.documentId===doc.id)&&!doc.accountingDocument)Object.assign(doc,window.lnFinanceEngine.allocateDocument(doc.typeCode||batch.typeCode,{category:'Cash',date:batch.date,manualNumber:doc.manualNumber||batch.manualNumber}));
        for(const payload of financialRows){const doc=batch.documents.find(d=>d.id===payload.sourceId);payload.accountingDocument=doc?.accountingDocument||'';}
        window.lnFinancialJournals.postAll(financialRows,true);
      }
    }catch(e){$('wsFinalizeDevice')?.close();return error(e.message);}
    const run='FR-'+String(finance().nextFinalizationRun++).padStart(6,'0');
    for(const line of batch.lines){
      if(finalizedSource(line.sourceKey))continue;
      const common={bank:line.bank||'',date:line.date,reference:line.reference||'',amount:line.amount,batch:batch.id,documentId:line.documentId,lineId:line.id,sourceKey:line.sourceKey,finalizationRun:run,cashFlowReason:line.cashFlowReason||'OPERAT',payBy:line.payBy,payTo:line.payTo};
      if(line.type==='registration'){const invoice=state.invoices.find(i=>i.id===line.invoice);window.lnFinancialJournals?.finalizePurchase(invoice);if(line.approvalOnly){invoice.approvalFinalized=true;invoice.approvalRun=run;}else{invoice.registrationFinalized=true;invoice.registrationRun=run;if(invoice.registrationStatus==='Approved'){invoice.approvalFinalized=true;invoice.approvalRun=run;}}}
      else if(line.type==='sales-registration'){const invoice=state.receivables.invoices.find(item=>item.id===line.invoice);window.lnFinancialJournals.finalizeSales(invoice);invoice.financialFinalized=true;invoice.financialRun=run;}
      else if(line.type==='assignment'){
        if(line.side==='ar'){const credit=finance().credits.find(c=>c.id===line.creditId);credit.assigned=(credit.assigned||0)+line.amount;state.receivables.receipts.push({...common,id:nextARCode('receipt'),invoice:line.invoice,customer:line.party,amount:line.amount,bankAmount:0,sourceCredit:line.creditId});}
        else{const assignment={...common,id:nextPrefixed('AS-','nextAssignment',state.assignments),payment:line.creditId,invoice:line.invoice,supplier:line.party};state.nextAssignment++;state.assignments.push(assignment);}
      }else if(line.type==='journal')finance().journal.push({...common,id:nextId('JRN-',finance().journal),direction:line.direction,account:'110100 — Cash on Hand'});
      else if(line.type==='receipt')state.receivables.receipts.push({...common,id:nextARCode('receipt'),invoice:line.invoice,customer:line.party,bankAmount:line.amount,amount:settlementAmount(line),deductions:line.deductions||zeroDeductions()});
      else if(isInbound(line.type))finance().credits.push({...common,id:nextId('ARC-',finance().credits),customer:line.party,type:line.type,assigned:0});
      else{state.payments.push({...common,id:nextPrefixed('PAY-','nextPayment',state.payments),type:line.type,invoice:line.invoice||null,supplier:line.party,method:'Bank transfer',account:null,...(line.type==='payment'?{bankAmount:line.amount,amount:settlementAmount(line),deductions:line.deductions||zeroDeductions()}:{})});state.nextPayment++;}
    }
    batch.status='Finalized';batch.finalized=today();batch.finalizationRun=run;batch.documents.forEach(d=>d.status='Finalized');if(workspace.active()==='finalization')finalizationFilters.includeFinalized=true;profile().lastTransactionDate=[profile().lastTransactionDate||'',...batch.lines.map(l=>l.date)].sort().at(-1);save();renderRecent();renderInquiry();refreshBank();renderAR();refresh();showAuditReport(batch,output);
  }
  function auditMarkup(batch){
    const rows=batch.lines.map(line=>{
      const sales=line.type==='sales-registration',registration=line.type==='registration'||sales,invoice=registration?(sales?state.receivables.invoices:state.invoices).find(item=>item.id===line.invoice):null;
      const document=batch.documents?.find(item=>item.id===line.documentId);
      const knownAmount=value=>Number.isFinite(value)?money(value):'—';
      const accountingDocument=registration?(invoice?.accountingDocument||document?.accountingDocument||''):'';
      return `<tr><td>${esc(line.documentId)}</td><td>${line.number}</td><td>${esc(sales?'Sales Invoice':registration?'Purchase Invoice '+(line.approvalOnly?'Approval':'Registration'):bankTypes[line.type]||line.type)}</td><td>${esc(line.invoice||'')}${accountingDocument?'<br>'+esc(accountingDocument):''}</td><td>${registration?knownAmount(sales?line.net:invoice?.net):'—'}</td><td>${registration?knownAmount(sales?line.tax:invoice?.tax):'—'}</td><td>${registration?knownAmount(invoice?.total??line.amount):'—'}</td><td>${money(registration||line.type==='assignment'?0:line.amount)}</td><td>${money(registration?0:line.type==='assignment'?line.amount:settlementAmount(line))}</td></tr>`;
    }).join('');
    return `<style>.ln-finalization-audit{width:100%;min-width:900px;border-collapse:collapse;font-size:11px}.ln-finalization-audit th,.ln-finalization-audit td{padding:6px;white-space:normal;overflow-wrap:normal;border-bottom:1px solid #c9d4db;text-align:left}.ln-finalization-audit th{background:#f1f5f6}.ln-finalization-audit th:nth-child(n+5),.ln-finalization-audit td:nth-child(n+5){white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}@media print{.ln-finalization-audit{min-width:0;font-size:9px}.ln-finalization-audit th,.ln-finalization-audit td{padding:4px}}</style><h3>Audit List — Finalization of Batches</h3><p>Batch ${esc(batch.id)} · Finalization Run ${esc(batch.finalizationRun||'Historical — unavailable')} · ${esc(batch.finalized||'')}</p><p>Amounts in SAR. Invoice amounts identify the registered or approved document; they are not bank movements.</p>`+table(['Document','Line','Type','Invoice / Accounting Document','Net','Tax','Invoice Total','Bank Amount','Settlement'],rows,'No records found.',{className:'ln-finalization-audit'});
  }
  function showAuditReport(batch,output){$('wsAuditBody').innerHTML=auditMarkup(batch);let print=$('wsAuditReport').querySelector('[data-audit-print]');if(!print){print=document.createElement('button');print.type='button';print.className='btn';print.dataset.auditPrint='';print.textContent='Print / Save as PDF';$('wsAuditReport').querySelector('.dialog-actions').append(print);}print.onclick=()=>window.lnPrinting.open('Finalization Audit List',auditMarkup(batch));$('wsAuditReport').showModal();if(output==='File'){const blob=new Blob(['<!doctype html><meta charset="utf-8"><title>Finalization '+batch.finalizationRun+'</title>'+auditMarkup(batch)],{type:'text/html'});const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=batch.finalizationRun+'.html';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);}}
  function workflowDialogs(){document.querySelectorAll('#wsFinalizeDevice, #wsAuditReport').forEach(dialog=>dialog.remove());return `<dialog class="dialog ws-finalize-dialog" id="wsFinalizeDevice"><header class="dialog-header"><h2>Select Device</h2></header><div class="dialog-body">${form(field('Output',select('wsFinalizeOutput',[['Display','Display'],['File','File']],'Display'))+field('Device',input('wsFinalizeDeviceCode','D','readonly')))}<p>Audit List — Finalization of Batches</p></div><div class="dialog-actions">${btn('Close','cancel-finalize')}${btn('Continue','continue-finalize',true)}</div></dialog><dialog class="dialog ws-audit-report" id="wsAuditReport"><header class="dialog-header"><h2>Finalization Report</h2></header><div class="dialog-body" id="wsAuditBody"></div><div class="dialog-actions">${btn('Close','close-report')}</div></dialog>`;}
  function openBankEntry(options={}){
    const kind=options.kind||'payment';const invoice=(kind==='receipt'?state.receivables.invoices:state.invoices).find(i=>i.id===options.invoiceId);
    if(options.invoiceId&&!invoice)throw Error('Choose a registered invoice.');
    if(kind==='payment'&&invoice){const valid=invoicePaymentEligibility(invoice);if(!valid.allowed){go('ap-inquiry');return error(valid.reason);}}
    const batch=newBatch();ensureBatchType(batch,window.lnFinanceUI?.allowedTypes('Cash')[0]?.code||window.lnFinanceEngine?.types('Cash')[0]?.code,'Cash');const doc=newCashDocument(batch,options.bank);
    bankDraft={...bankFormDraft(batch),type:kind,invoice:invoice?.id||'',party:invoice?.[kind==='receipt'?'customer':'supplier']||options.party||'',amount:options.amount||'',reference:options.reference||'',bank:doc.bank,date:options.date||today()};bankDraftKey=batch.id+'/'+doc.id;bankDocumentDrafts.set(bankDraftKey,clone(bankDraft));save();go('batch-bank');
  }
  function browseBank(){
    const batch=currentBatch();
    if(batch&&hasCategory(batch,'Cash')){const type=selectedType(batch)?.category==='Cash'?selectedType(batch):batchTypes(batch).find(type=>type.category==='Cash');selectType(batch,type.code);go('batch-bank');return;}
    if(batch&&batch.status!=='Finalized')transactionTypeDraft=batchTypes(batch).length>0;
    go('transactions');
    const entry=$('wsNewTypeCode')||$('wsTypeCode');if(entry&&!entry.disabled&&entry.type!=='hidden')entry.focus();
    const notice=document.querySelector('#page-transactions [data-finance-error]');if(notice)notice.textContent=batch?.status==='Finalized'?'Create a New Batch, then choose a Cash transaction type.':'Choose a Cash transaction type below, then open Transaction Entry using the row arrow.';
  }
  function openPurchaseEntry(batchId,typeCode=''){
    let batch=finance().batches.find(b=>b.id===batchId);
    if(batchId&&!batch){error('The financial batch no longer exists.');return false;}
    if(!batch){batch=newBatch();ensureBatchType(batch,window.lnFinanceUI?.allowedTypes('Purchase Invoices')[0]?.code||'PIN','Purchase Invoices');}
    const type=batchTypes(batch).find(type=>type.code===typeCode&&type.category==='Purchase Invoices')||batchTypes(batch).find(type=>type.code===selectedTypeCode&&type.category==='Purchase Invoices')||batchTypes(batch).find(type=>type.category==='Purchase Invoices');
    if(!type){error('Select a Purchase Invoices transaction type.');return false;}
    selectedBatch=batch.id;selectedTypeCode=type.code;
    const ids=new Set(typeLines(batch,type.code).map(line=>line.invoice));
    const records=state.invoices.filter(invoice=>ids.has(invoice.id)&&(invoice.registrationBatchId===batch.id||invoice.approvalBatchId===batch.id));
    if(records.length){
      const current=window.lnPurchaseEntry.context().invoiceId;
      const invoice=records.find(item=>item.id===selectedInquiry)||records.find(item=>item.id===current)||records.at(-1);
      return window.lnPurchaseEntry.open(invoice.id,batch.id);
    }
    if(typeLines(batch,type.code).length||batch.status==='Finalized'){error('No saved purchase invoice is linked to this batch.');return false;}
    newInvoice('',batch.id);$('apTransactionType').value=type.code;go('invoice');return true;
  }
  function usePurchaseBatch(batchId){const batch=finance().batches.find(item=>item.id===batchId&&hasCategory(item,'PurchaseInvoice')&&item.status!=='Finalized');if(!batch)return false;selectedBatch=batch.id;const type=batchTypes(batch).find(type=>type.code===selectedTypeCode&&type.category==='Purchase Invoices')||batchTypes(batch).find(type=>type.category==='Purchase Invoices');selectedTypeCode=type?.code||'';return true;}
  function registerPurchaseInvoice(payload){
    // Cost invoices have accounting distribution, never source-order matching metadata.
    if(payload.type==='cost')payload={...payload,poId:null,matchMode:null,packingSlip:'',load:'',shipment:'',freightCluster:''};
    else if(payload.type!=='po')payload={...payload,packingSlip:''};
    finance();if(!state.suppliers.some(s=>s.code===payload.supplier)||!String(payload.external||'').trim()||!Number.isSafeInteger(payload.total)||payload.total<=0||!Number.isSafeInteger(payload.net)||payload.net<=0||dateIssue(payload.date)||!calendarDate(payload.due)||payload.due<payload.date)throw Error('Enter a valid supplier, supplier invoice number, dates and invoice amount.');
    if(!Number.isSafeInteger(payload.tax)||payload.tax<0||payload.net+payload.tax!==payload.total)throw Error('Invoice total must equal net amount plus tax.');
    if(state.invoices.some(i=>!i.voided&&i.supplier===payload.supplier&&i.external===payload.external))throw Error('Supplier invoice already registered.');
    if(payload.type==='cost'&&(!Array.isArray(payload.lines)||!payload.lines.length||payload.lines.some(l=>!l.account||!Number.isSafeInteger(l.amount)||l.amount<=0)||payload.lines.reduce((s,l)=>s+l.amount,0)!==payload.net))throw Error('Amount Unassigned must be zero and each distribution needs a valid account and amount.');
    if(payload.type!=='cost'){const order=state.orders.find(o=>o.id===payload.poId);if(!order||order.supplier!==payload.supplier||order.type!==payload.type||(payload.type!=='po'&&payload.net>matchable(order)))throw Error('Choose an available source order for this supplier.');}
    const typeCode=payload.typeCode||window.lnFinanceEngine?.types('Purchase Invoices')[0]?.code;
    const invoice={...payload,typeCode,id:nextPrefixed('PI-','nextInvoice',state.invoices),registrationStatus:payload.type==='cost'?'Transactions Entered':payload.type==='po'?'Registered':window.lnFinanceEngine?.data().profile.requirePurchaseApproval?'Matched':'Approved',registrationFinalized:false,holdReason:payload.holdReason||''};
    if(invoice.type==='po'){invoice.matchRows=[];invoice.matchMode=null;}
    let journalRows=[];
    if(window.lnFinanceEngine&&window.lnFinancialJournals){
      window.lnFinanceEngine.periodCheck(invoice.date,'ACP');
      journalRows=[window.lnFinancialJournals.purchase(invoice),...(invoice.type!=='cost'&&invoice.registrationStatus==='Approved'?[window.lnFinancialJournals.approval(invoice)]:[])];
      for(const row of journalRows)window.lnFinanceEngine.validateFinancialDocument(row);
    }
    const configured=window.lnFinanceEngine?.allocateDocument(typeCode,{category:'Purchase Invoices',date:payload.date,manualNumber:payload.manualNumber});
    Object.assign(invoice,configured);
    let batch=currentBatch();if(!batch||!hasCategory(batch,'PurchaseInvoice')||batch.status==='Finalized'||!batchTypes(batch).some(type=>type.code===typeCode)){batch=newBatch();}
    ensureBatchType(batch,invoice.typeCode,'Purchase Invoices');invoice.registrationBatchId=batch.id;state.nextInvoice++;state.invoices.push(invoice);
    const doc={id:'PD-'+invoice.id,kind:'registration',typeCode:invoice.typeCode,date:payload.date,accountingDocument:invoice.accountingDocument};batch.documents.push(doc);const number=batch.nextLine++;const line={id:batch.id+'-L'+number,number,type:'registration',typeCode:invoice.typeCode,documentId:doc.id,invoice:invoice.id,date:invoice.date,amount:invoice.total};line.sourceKey=[batch.id,doc.id,line.id].join('/');batch.lines.push(line);updateBatchStatus(batch);
    for(const row of journalRows)row.accountingDocument=invoice.accountingDocument;
    window.lnFinancialJournals?.postAll(journalRows);save();return invoice;
  }
  function stageAssignment({side,creditId,invoiceId,amountCents,date}){
    if(!['ar','ap'].includes(side))throw Error('Choose an Accounts Receivable or Accounts Payable assignment.');
    finance();const invoice=(side==='ar'?state.receivables.invoices:state.invoices).find(i=>i.id===invoiceId);
    const line={number:1,type:'assignment',side,creditId,invoice:invoiceId,party:invoice?.[side==='ar'?'customer':'supplier'],amount:amountCents,date:date||today(),reference:''};
    const invalid=assignmentIssue(line);if(invalid)throw Error(invalid);
    const batch=newBatch();batch.type='Cash';batch.typeCode=window.lnFinanceUI?.allowedTypes('Cash')[0]?.code||window.lnFinanceEngine?.types('Cash')[0]?.code;const doc={id:'AD-'+batch.id,kind:'assignment',date:line.date};batch.documents.push(doc);line.id=batch.id+'-L1';line.documentId=doc.id;line.sourceKey=[batch.id,doc.id,line.id].join('/');
    batch.lines.push(line);batch.nextLine=2;batch.status='Ready';save();go('transactions');return{batchId:batch.id,documentId:doc.id};
  }
  function relatedMarkup(side,id){const records=side==='ar'?state.receivables.receipts.filter(r=>r.invoice===id):[...state.payments.filter(r=>r.invoice===id),...state.assignments.filter(r=>r.invoice===id)];return table(['Document','Batch','Bank Document','Line','Finalization Run','Date','Bank Amount','Settlement','Pay-by/to'],records.map(r=>`<tr><td>${esc(r.id)}</td><td>${esc(r.batch||'Legacy')}</td><td>${esc(r.documentId||'')}</td><td>${esc(r.lineId||'')}</td><td>${esc(r.finalizationRun||'Legacy')}</td><td>${esc(r.date)}</td><td>${money(r.sourceCredit||r.payment?0:r.bankAmount??r.amount)}</td><td>${money(r.amount)}</td><td>${esc(r.payBy||r.payTo||'')}</td></tr>`).join(''));}
  const reviewFilters={ar:{party:'',invoice:'',includePaid:false},ap:{party:'',invoice:'',includePaid:false}};
  function filterReview(side,records){const f=reviewFilters[side];return records.filter(i=>(!f.party||i[side==='ar'?'customer':'supplier']===f.party)&&(!f.batchId||i.financialBatchId===f.batchId)&&(!f.manualId||i.manualId===f.manualId)&&(!f.invoice||i.id.toLowerCase().includes(f.invoice.toLowerCase()))&&(f.includePaid||(side==='ar'?arBalance(i):balance(i))>0));}
  function reviewSelection(side){const f=reviewFilters[side],prefix=side==='ar'?'wsARReview':'wsAPReview',parties=side==='ar'?state.receivables.customers:state.suppliers;return form(field('Business Partner',select(prefix+'Party',[['','All partners'],...parties.map(p=>[p.code,p.code+' · '+p.name])],f.party))+field('Document Number',input(prefix+'Invoice',f.invoice))+field('Include Fully Paid Invoices',`<input type="checkbox" id="${prefix}Paid" ${f.includePaid?'checked':''}>`));}
  function bindReview(container,side){const prefix=side==='ar'?'wsARReview':'wsAPReview';container.onchange=event=>{if(![prefix+'Party',prefix+'Invoice',prefix+'Paid'].includes(event.target.id))return;reviewFilters[side]={party:container.querySelector('#'+prefix+'Party').value,invoice:container.querySelector('#'+prefix+'Invoice').value,includePaid:container.querySelector('#'+prefix+'Paid').checked};refresh();};}
  function openReview(side,invoiceId){const f=reviewFilters[side];delete f.batchId;delete f.manualId;if(invoiceId){f.party='';f.invoice=invoiceId;f.includePaid=true;}go(side==='ar'?'ar-inquiry':'ap-inquiry');}
  function approvePurchaseInvoice(invoice){
    if(invoice?.type==='po'&&invoice.registrationStatus!=='Approved'&&(invoice.registrationStatus!=='Matched'||window.lnPOMatching.total(invoice)!==invoice.net))throw Error('Match the full invoice net amount before approval.');
    if(invoice?.registrationStatus!=='Matched')return;
    try{
      const payload=window.lnFinancialJournals?.approval(invoice);
      if(payload)window.lnFinancialJournals.postAll([payload]);
      invoice.registrationStatus='Approved';invoice.approvalFinalized=false;
      if(invoice.registrationFinalized){
        const batch=newBatch();batch.type='PurchaseInvoice';batch.typeCode=invoice.typeCode||'PIN';
        const doc={id:'PA-'+invoice.id,kind:'registration',date:invoice.date,accountingDocument:invoice.accountingDocument};batch.documents.push(doc);
        const number=batch.nextLine++,line={id:batch.id+'-L'+number,number,type:'registration',approvalOnly:true,documentId:doc.id,invoice:invoice.id,date:invoice.date,amount:invoice.total};line.sourceKey=[batch.id,doc.id,line.id].join('/');batch.lines.push(line);batch.status='Ready';invoice.approvalBatchId=batch.id;
      }
      save();refresh();showToast('Invoice approved. Finalize its financial batch to finalize the approval journal.');
    }catch(e){error(e.message);}
  }
  function renderPayableEntries(container){
    const invoices=filterReview('ap',state.invoices.filter(i=>!i.voided));container.innerHTML=head('Invoice-from Business Partner Open Entries','tfacp2520m000','Financials / Accounts Payable',btn('Purchase Invoice Entry','purchase'))+errorBox+reviewSelection('ap')+panel('Open Entries',table(['Invoice / Accounting Document','Supplier','Registration','Invoice Amount','Paid','Pending','Balance','Hold Reason',''],invoices.map(i=>`<tr><td>${esc(i.id)}<br><small>${esc(i.accountingDocument||'Legacy document')}</small></td><td>${esc(supplierName(i.supplier))}</td><td>${esc(i.registrationStatus)}</td><td>${money(i.total)}</td><td>${money(paymentSum(i.id))}</td><td>${money(pendingForInvoice('ap',i.id))}</td><td>${money(balance(i))}</td><td>${esc(i.holdReason||'')}</td><td>${i.registrationStatus==='Matched'?btn('Approve Invoice','approve:'+i.id):''}${btn('Record Payment','pay:'+i.id,false,balance(i)<=0||!invoicePaymentEligibility(i).allowed)}${btn('Payment Details','details:'+i.id)}</td></tr>`).join('')))+panel('Available Supplier Credits',table(['Credit','Supplier','Available','Invoice','Amount',''],state.payments.filter(isCredit).filter(c=>creditBalance(c)>0).map(c=>`<tr><td>${esc(c.id)}</td><td>${esc(supplierName(c.supplier))}</td><td>${money(creditBalance(c))}</td><td>${select('wsAPCreditInvoice-'+c.id,[['','Choose invoice'],...invoices.filter(i=>i.supplier===c.supplier&&balance(i)>0).map(i=>[i.id,i.id])])}</td><td>${input('wsAPCreditAmount-'+c.id,'','type="number" step=".01" aria-label="Assignment amount"')}</td><td>${btn('Assign','assign:'+c.id)}</td></tr>`).join('')))+`<dialog class="dialog ws-related-documents" id="wsRelatedDocuments"><header class="dialog-header"><h2>Payment-related Documents</h2></header><div class="dialog-body" id="wsRelatedBody"></div><div class="dialog-actions">${btn('Close','close-details')}</div></dialog>`;
    bindReview(container,'ap');
    action(container,c=>{if(c==='purchase')openPurchaseEntry();else if(c.startsWith('approve:'))approvePurchaseInvoice(state.invoices.find(i=>i.id===c.slice(8)));else if(c.startsWith('pay:'))openBankEntry({invoiceId:c.slice(4)});else if(c==='close-details')$('wsRelatedDocuments').close();else if(c.startsWith('details:')){$('wsRelatedBody').innerHTML=relatedMarkup('ap',c.slice(8));$('wsRelatedDocuments').showModal();}else if(c.startsWith('assign:')){const id=c.slice(7);try{stageAssignment({side:'ap',creditId:id,invoiceId:$('wsAPCreditInvoice-'+id).value,amountCents:cents($('wsAPCreditAmount-'+id).value),date:today()});}catch(e){error(e.message);}}});
  }
  function showBillingOutput(batch,original){
    const contents=batch.documents.map(document=>{const manual=finance().sales.find(i=>i.id===document.manualId),lines=manual.lines.filter(l=>document.lineNumbers.includes(l.number)),totals=salesTotals({lines});return `<section><h3>${original?'Invoice':'Draft'} ${esc(original?document.number:document.temporaryNumber)}</h3><p>Company ${companyNumber} · Invoice-to ${esc(manual.customer)} · ${esc(arCustomerName(manual.customer))}</p><p>Invoice Date ${esc(document.date)} · Due Date ${esc(dueDate(document.date,manual.paymentTerms))} · Manual Sales ${esc(manual.id)}</p>`+table(['Line','Description','Quantity','Price','Net Amount','Tax','Gross Amount'],lines.map(l=>`<tr><td>${l.number}</td><td>${esc(l.description||l.detailText||l.item||'')}</td><td>${esc(l.quantity||'')}</td><td>${esc(l.price||'')}</td><td>${money(cents(l.net))}</td><td>${money(Math.round(cents(l.net)*l.tax/100))}</td><td>${money(cents(l.net)+Math.round(cents(l.net)*l.tax/100))}</td></tr>`).join(''))+`<p><strong>Net ${money(totals.net)} SAR · Tax ${money(totals.tax)} SAR · Total ${money(totals.total)} SAR</strong></p></section>`;}).join('');
    window.lnPrinting.open(original?'Original Invoice / Reprint':'Draft Invoice',contents,'ws-billing-output');
  }
  function allocateInvoiceNumber(db){const used=new Set([...state.receivables.invoices.map(i=>i.id),...db.billing.flatMap(b=>(b.documents||[]).map(d=>d.number)).filter(Boolean)]);let n=100001;while(used.has('SI-'+n))n++;return'SI-'+n;}
  function billingDocuments(db,batch){
    if(batch.status==='Composed')batch.status='Ready to Print';
    if(!batch.documents){batch.documents=[];for(const id of batch.invoiceIds||[]){const doc=db.sales.find(d=>d.id===id);if(!doc)continue;const lineNumbers=batch.entries.filter(e=>e.manualId===id).map(e=>e.line);const existing=state.receivables.invoices.find(i=>i.billingId===batch.id&&i.manualId===id)||state.receivables.invoices.find(i=>batch.status==='Posted'&&i.manualId===id);batch.documents.push({manualId:id,lineNumbers,temporaryNumber:'TMP-'+batch.id+'-'+(batch.documents.length+1),number:existing?.id||'',date:batch.date});}}
    if(['Printed','Posted'].includes(batch.status))for(const d of batch.documents)if(!d.number){d.number=allocateInvoiceNumber(db);const doc=db.sales.find(i=>i.id===d.manualId);for(const l of doc.lines.filter(l=>d.lineNumbers.includes(l.number)))l.finalInvoice=d.number;}
    return batch.documents;
  }

  register('ap-inquiry','Invoice-from Open Entries','tfacp2520m000',renderPayableEntries);
  register('finalization','Finalization Run Number','tfgld1609m000',renderFinalization);
  register('transactions','Transactions','tfgld1101m000',renderTransactions);
  register('batch-bank','Bank Transactions','tfcmg2500m000',renderBankBatch);
  register('invoicing','Invoicing 360','cisli3600m000',renderInvoicing);
  register('sales','Manual Sales Invoices','cisli2620m000',renderSales);
  register('billing','Invoicing Batches','cisli2200m000',renderBilling);
  register('ar-inquiry','Customer Open Entries','tfacr2520m000',renderOpenEntries);
  window.lnWorkflow={settlementAmount,salesFinancialState,openSalesBatch,openSalesInvoice,openSettlementBatch:id=>{const batch=finance().batches.find(b=>b.id===id);if(!batch)return;selectedBatch=id;selectedTypeCode='';transactionTypeDraft=false;go('transactions');},prepareReports:()=>{finance();},previewBilling:id=>{const b=finance().billing.find(r=>r.id===id);if(b&&['Ready to Print','Printed','Posted'].includes(b.status))showBillingOutput(b,b.status!=='Ready to Print');},previewAudit:id=>{const b=finance().batches.find(r=>r.id===id);if(b?.status==='Finalized')window.lnPrinting.open('Finalization Audit List',auditMarkup(b));},openFinalization,openInvoiceBatch,invoiceFinancialBatch,usePurchaseBatch,openBankEntry,browseBank,openCustomerInvoice:()=>{newSales();go('sales');},registerPurchaseInvoice,approvePurchaseInvoice,openPurchaseEntry,stageAssignment,openReview,pendingForInvoice,invoicePaymentEligibility};
  document.addEventListener('keydown',event=>{
    if(workspace.active()!=='transactions'||!event.ctrlKey||document.querySelector('dialog[open]'))return;
    const name=event.key==='Insert'?'new':!event.shiftKey&&event.key.toLowerCase()==='n'?'type':event.shiftKey&&event.key.toLowerCase()==='y'?'open-bank':'';
    if(name){event.preventDefault();document.querySelector('#page-transactions .ln-toolbar [data-ws-action="'+name+'"]:not(:disabled)')?.click();}
  });
  renderRecent();
  $('arCustomerDialog').addEventListener('close',()=>{if(workspace.active()==='sales')refresh();});
  $('confirmReset').addEventListener('click',()=>{selectedBatch='';selectedSales='';selectedBilling='';salesDraft=null;bankDraft=null;bankDraftKey='';bankDocumentDrafts.clear();selectedBankDocument='';selectedBankLine='';invoicingParty='';invoicingSource='';invoicingView='billable';});
})();


