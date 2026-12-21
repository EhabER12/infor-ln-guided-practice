/* Display-device reports. Printing does not post accounting or move inventory. */
(() => {
  'use strict';
  const esc=escapeHtml;
  const types=[['purchase','Registered / Matched Purchase Invoices','tfacp1433m000'],['sales','Customer Invoices','cisli2400m000 / cisli2405m000'],['bank','Finalization Audit List','Finalization report'],['packing','Packing Slips','whinh4475m000']];
  let kind='purchase',selected='',previews=0,requests=0;
  const finance=()=>workspace.data().finance||{};
  const records=()=>kind==='purchase'?state.invoices.filter(i=>!i.voided):kind==='sales'?(finance().billing||[]).filter(b=>['Ready to Print','Printed','Posted'].includes(b.status)):kind==='bank'?(finance().batches||[]).filter(b=>b.status==='Finalized'):(workspace.data().warehouse?.shipments||[]).filter(s=>s.status==='Confirmed');
  const table=(heads,rows)=>'<table class="ws-table"><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table>';
  const amount=n=>(Number(n||0)/100).toFixed(2)+' SAR';
  function requestPrint(dialog){document.querySelectorAll('.ln-print-target').forEach(d=>d.classList.remove('ln-print-target'));dialog.classList.add('ln-print-target');requests++;window.print();}
  function open(title,html,extraClass=''){
    previews++;const dialog=document.createElement('dialog');dialog.className='dialog ln-report '+extraClass;dialog.innerHTML='<header class="dialog-header"><h2>'+esc(title)+'</h2></header><div class="dialog-body ln-report-paper"><p class="ln-report-company">Practice Company 2000 · SAR</p><h2>'+esc(title)+'</h2>'+html+'<footer>Training report — browser-local practice data</footer></div><p class="ln-output-help" lang="ar" dir="rtl">راجع المعاينة، ثم اختر Print / Save as PDF. اختار الطابعة أو Save as PDF من نافذة المتصفح. طلب الطباعة لا يؤكد خروج ورق فعلي ولا يرحّل أي عملية.</p><div class="dialog-actions"><button class="btn" data-report-close type="button">Close</button><button class="btn primary" data-report-print type="button">Print / Save as PDF</button></div>';
    document.body.append(dialog);dialog.querySelector('[data-report-close]').onclick=()=>dialog.close();dialog.querySelector('[data-report-print]').onclick=()=>requestPrint(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();return dialog;
  }
  function preview(){
    const record=records().find(r=>r.id===selected);if(!record)return;
    if(kind==='sales')return window.lnWorkflow.previewBilling(record.id);
    if(kind==='bank')return window.lnWorkflow.previewAudit(record.id);
    if(kind==='purchase')return open('Registered and Matched Purchase Invoices',`<p>tfacp1433m000 · Internal report / تقرير داخلي، وليس أصل فاتورة المورد</p>`+table(['Invoice','Supplier','Supplier Invoice','Date','Registration','Net','Tax','Total','Paid','Balance'],`<tr><td>${esc(record.id)}</td><td>${esc(supplierName(record.supplier))}</td><td>${esc(record.external||'')}</td><td>${esc(record.date)}</td><td>${esc(record.registrationStatus||'')}</td><td>${amount(record.net)}</td><td>${amount(record.tax)}</td><td>${amount(record.total)}</td><td>${amount(paymentSum(record.id))}</td><td>${amount(balance(record))}</td></tr>`));
    const order=workspace.data().warehouse.orders.find(o=>o.id===record.order);if(!order)return;
    const source=record.printSnapshot||order;
    return open('Packing Slip '+record.id,`<p>whinh4475m000 · Confirmed shipment ${esc(record.id)} · Order ${esc(order.id)}</p><p>Ship-from ${esc(source.from)} · Ship-to ${esc(source.to)} · Date ${esc(record.date)}</p>`+table(['Line','Item','Description','Quantity','Unit'],source.lines.map((l,i)=>`<tr><td>${i+1}</td><td>${esc(l.item)}</td><td>${esc(l.description||'')}</td><td>${esc(l.qty??l.quantity)}</td><td>${esc(l.unit||'')}</td></tr>`).join('')));
  }
  function render(container){
    window.lnWorkflow.prepareReports();
    if(!records().some(r=>r.id===selected))selected='';const type=types.find(t=>t[0]===kind);
    container.innerHTML=workspace.head('Print Documents',type[2],'Reports / Display Device',`<button class="btn primary" id="ln-print-preview" ${selected?'':'disabled'}>Preview</button><button class="btn" id="ln-print-guide">خطوات الطباعة</button>`)+`<section class="ln-print-selection"><h2>Selection Range</h2><label>Report / Document<select id="ln-print-kind">${types.map(t=>`<option value="${t[0]}" ${kind===t[0]?'selected':''}>${esc(t[1])}</option>`).join('')}</select></label><label>Document<select id="ln-print-record"><option value="">Select a document</option>${records().map(r=>`<option value="${esc(r.id)}" ${selected===r.id?'selected':''}>${esc(r.id+' · '+(r.registrationStatus||r.status||''))}</option>`).join('')}</select></label><label>Device<input value="Display — Browser Print / PDF" readonly></label></section><div class="ln-print-instructions" lang="ar" dir="rtl"><h2>خطوات طباعة المستند</h2><ol><li>اختار نوع التقرير، ثم المستند المحفوظ من القائمة.</li><li>اضغط Preview وراجع الأرقام والمبالغ والحالة.</li><li>من المعاينة اضغط Print / Save as PDF وحدد الطابعة أو ملف PDF.</li></ol><p>${kind==='purchase'?'هذا تقرير بالفاتورة المسجلة أو المطابقة. فاتورة المورد الأصلية تصل من المورد.':kind==='sales'?'Ready to Print تعرض مسودة فقط. لإصدار الأصل افتح Invoicing Batches، واختر Print وOriginal ثم Process. بعد Printed أو Posted تستخدم هذه الصفحة لإعادة الطباعة بنفس الرقم، دون قيد جديد.':kind==='bank'?'تظهر الدفعات Finalized فقط. فتح التقرير مرة أخرى لا يعيد الترحيل أو الدفع.':'تظهر الشحنات Confirmed فقط. طباعة المستند لا تؤكد الشحنة ولا تحرك المخزون.'}</p>${!records().length?'<p role="status">لا توجد مستندات مؤهلة لهذا التقرير حتى الآن. أكمل العملية المرتبطة أولاً.</p>':''}</div><button class="btn" id="ln-print-source">Open Source Session</button>`;
    container.querySelector('#ln-print-kind').onchange=e=>{kind=e.target.value;selected='';workspace.refresh();};container.querySelector('#ln-print-record').onchange=e=>{selected=e.target.value;workspace.refresh();};container.querySelector('#ln-print-preview').onclick=preview;container.querySelector('#ln-print-guide').onclick=()=>window.lnTutorial.start('print-documents');container.querySelector('#ln-print-source').onclick=()=>workspace.go({purchase:'inquiry',sales:'billing',bank:'transactions',packing:'shipments'}[kind]);
  }
  function show(type,id=''){kind=type;selected=id;workspace.go('printing');}
  window.lnPrinting={open,requestPrint,show,inspect:()=>({kind,selected,previews,requests}),preview};
  for(const route of ['invoice','inquiry']){const header=document.querySelector('#page-'+route+' .page-head');if(header){const button=document.createElement('button');button.className='btn';button.textContent='Print Report';button.onclick=()=>show('purchase',typeof selectedInquiry==='string'?selectedInquiry:'');header.append(button);}}
  workspace.register('printing','Print Documents','Report output',render);
})();
