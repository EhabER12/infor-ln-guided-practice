/* Contextual reading aid: preserves the invoice's existing fields and posting workflow. */
'use strict';
(() => {
  const select = document.getElementById('invoiceType');
  const types = {
    cost: {
      name: 'Cost Invoice', arabic: 'فاتورة مصروف بدون أمر شراء',
      use: 'اختارها لما فاتورة المورد مالهاش أمر شراء مرتبط للمطابقة. لو المصروف له PO مسجل، اختار فاتورة مرتبطة بأمر شراء.',
      example: 'فاتورة كهرباء أو إيجار مكتب بدون PO.',
      next: 'وزّع صافي المبلغ على الحسابات ومراكز التكلفة في Transactions، لحد ما Amount Unassigned يبقى صفر.'
    },
    po: {
      name: 'Invoice Related to Purchase Orders', arabic: 'فاتورة مرتبطة بأمر شراء',
      use: 'اختارها لفاتورة سلع أو خدمات لها PO مسجل. وجود أمر الشراء المرتبط هو الأساس، مش كون الفاتورة بضاعة أو مصروف.',
      example: 'رخام أو مستلزمات مكتب مشتراة بأمر شراء؛ أو خدمة صيانة لها PO.',
      next: 'اختار المورد وأمر الشراء، وراجع الاستلام المتاح للبضاعة ثم Match. المطابقة هنا بالمبلغ؛ الموافقة حسب Require Purchase Approval.'
    },
    freight: {
      name: 'Invoice Related to Freight Orders', arabic: 'فاتورة نقل مرتبطة بـ Freight',
      use: 'اختارها لشراء خدمة نقل مرتبطة بحمولة أو شحنة في Freight، ولها مصدر نقل مسجل للمطابقة.',
      example: 'فاتورة شركة نقل عن توصيل شحنة مرتبطة بمصدر Freight.',
      next: 'اختار المورد ومصدر Freight Order ثم Match. التدريب يطابق المبلغ المتاح، ولا ينفذ إدارة الشحن الكاملة.'
    },
    landed: {
      name: 'Invoice Related to Landed Costs', arabic: 'فاتورة تكاليف إضافية على المشتريات',
      use: 'اختارها لما الفاتورة تخص بنود Landed Costs فقط، والمسجلة على شراء أو استلام بضاعة.',
      example: 'جمارك أو تأمين مُحمّل على بضاعة وله بنود Landed Costs مسجلة.',
      next: 'اختار المورد ومصدر Landed Costs ثم Match. التدريب يطابق مبلغ المصدر؛ توزيع التكاليف الكامل على الأصناف خارج نطاقه.'
    }
  };
  const box = document.createElement('section');
  box.id = 'invoiceTypeHelp'; box.className = 'ln-invoice-type-help';
  box.dir = 'rtl'; box.lang = 'ar'; box.setAttribute('aria-labelledby', 'invoiceTypeHelpTitle');
  box.innerHTML = `<div class="ln-type-help-heading"><strong id="invoiceTypeHelpTitle">اختار نوع الفاتورة حسب مصدرها</strong><span>دليل الاختيار</span></div>
    <div id="invoiceTypeSelectionHelp" aria-live="polite" aria-atomic="true"></div>
    <p id="invoiceTypeTransactionHelp" class="ln-type-code-note"></p>
    <details class="ln-type-comparison"><summary>قارن الأنواع الأربعة — أستخدم أنهي في حالتي؟</summary>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>نوع الفاتورة</th><th>إمتى أستخدمه؟</th><th>المطلوب قبل الحفظ</th></tr></thead><tbody>${Object.entries(types).map(([key,t]) => `<tr data-invoice-type-reference="${key}"><th scope="row"><bdi>${t.name}</bdi><span>${t.arabic}</span></th><td>${t.use}<small>مثال: ${t.example}</small></td><td>${t.next}</td></tr>`).join('')}</tbody></table></div>
      <p>لو فاتورة المورد تجمع بضاعة مع Landed Costs، مسارها في LN ممكن يكون Purchase Orders. نوع Landed Costs مخصص لفاتورة بنود التكاليف الإضافية وحدها. التدريب الحالي يطابق مصدرًا واحدًا بالمبلغ.</p>
      <p>الفرق بين Freight وLanded Costs هو مصدر المطابقة وطريقة تسجيل التكلفة؛ كلمة «شحن» على الفاتورة لوحدها مش كفاية للاختيار.</p>
      <p class="ln-type-other-routes">لو بتصدر فاتورة لعميل: <button type="button" class="btn link" data-invoice-help-route="sales">افتح فواتير المبيعات</button>. ولو محتاج تخفض فاتورة أصلية لها رصيد متاح: <button type="button" class="btn link" data-invoice-help-route="finance-credits">افتح Credit Notes</button>؛ الإشعار الدائن لا يحرك البنك. دول مساران منفصلان عن اختيارات فاتورة المورد هنا.</p>
      <a class="ln-type-reference" href="https://docs.infor.com/ln/2026.x/en-us/lnolh/tfolh/help/tf/acp/tfacp2600m000.html" target="_blank" rel="noopener noreferrer">مرجع Infor: Purchase Invoice Entry ↗</a>
    </details>`;
  const drawer=document.createElement('details');drawer.className='ln-invoice-type-guide';
  const summary=document.createElement('summary');summary.textContent='Invoice Type · دليل الاختيار';drawer.append(summary,box);
  document.querySelector('#page-invoice > .guide .guide-body').prepend(drawer);
  const describe = (element, ids) => element.setAttribute('aria-describedby', [...new Set([...(element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean), ...ids])].join(' '));
  describe(select, ['invoiceTypeSelectionHelp', 'invoiceTypeTransactionHelp']);
  describe(document.getElementById('apTransactionType'), ['invoiceTypeTransactionHelp']);
  function refresh() {
    const t = types[select.value]; if (!t) return;
    document.getElementById('invoiceTypeSelectionHelp').innerHTML = `<h2><bdi>${t.name}</bdi><span> — ${t.arabic}</span></h2><p><strong>استخدمها لما:</strong> ${t.use}</p><p class="ln-type-example"><strong>مثال:</strong> ${t.example}</p><p><strong>الخطوة المطلوبة:</strong> ${t.next}</p>`;
    const code = document.getElementById('apTransactionType').value;
    document.getElementById('invoiceTypeTransactionHelp').innerHTML = `<bdi>Invoice Type</bdi> يحدد طريقة المعالجة. <bdi>Transaction Type</bdi> كود الإعداد والترقيم؛ الأنواع الأربعة تستخدم هنا تصنيف <bdi>Purchase Invoices</bdi>. الكود المختار: <bdi>${escapeHtml(code || 'لم يُحدد')}</bdi>. الأكواد مثل <bdi>PIN</bdi> أمثلة حسب إعداد الشركة.`;
    box.querySelectorAll('[data-invoice-type-reference]').forEach(row => row.classList.toggle('ln-type-current', row.dataset.invoiceTypeReference === select.value));
  }
  box.addEventListener('click', event => {
    const route = event.target.closest('[data-invoice-help-route]')?.dataset.invoiceHelpRoute;
    if (route) workspace.go(route);
  });
  select.addEventListener('change', refresh);
  const codeSelect = document.getElementById('apTransactionType');
  codeSelect.addEventListener('change', refresh);
  new MutationObserver(refresh).observe(codeSelect, {childList:true});
  window.refreshInvoiceTypeHelp = refresh;
  refresh();
})();
