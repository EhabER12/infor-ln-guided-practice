'use strict';

(() => {
  const esc = escapeHtml;
  const startPage = container => {
    container.innerHTML = workspace.head('Guided Practice', 'Training workspace', 'Infor LN / Guided Practice') +
      `<section class="ln-start-page" dir="rtl" lang="ar">
        <header class="ln-start-title"><div><h2>عايز تعمل إيه؟</h2><p>اختار العملية، والمرشد هيفتحلك جلسات التدريب ويوضح الخطوة اللي بعدها.</p></div></header>
        <div class="ln-start-list">
          ${flowRow('purchase-po','01','فاتورة مورد مرتبطة بأمر شراء ثم سدادها','اختيار مورد وأمر شراء موجود، مطابقة الفاتورة، تسجيلها، دفعها ومراجعة الرصيد.')}
          ${flowRow('purchase-cost','02','فاتورة مصروف عادية ثم سدادها','توزيع صافي الفاتورة على حساب مصروف ثم تسجيل دفعة المورد ومراجعتها.')}
          ${flowRow('customer-receipt','03','فاتورة عميل ثم تسجيل القبض','إنشاء فاتورة مبيعات يدوية، تأكيدها، إصدارها من Invoicing، ثم تسجيل القبض.')}
          ${flowRow('warehouse-project','04','صرف مواد لمشروع من المخزن','إنشاء أمر صرف للمشروع، تفعيله، إنشاء Outbound Advice ثم إطلاقه وإكمال الالتقاط والشحنة.')}
          ${flowRow('project-create','05','إنشاء مشروع جديد وتفعيله','تعريف المشروع والعميل ومخزن التوريد، ثم ضبط التخطيط وحفظ Free والتفعيل.')}
          ${flowRow('print-documents','06','طباعة الفواتير والمستندات','اختيار المستند، مراجعة المعاينة، ثم طلب الطباعة أو حفظ PDF بدون تكرار القيد.')}
          ${flowRow('finance-types','07','إعداد أنواع الحركات وترقيمها','تحديد التصنيف والشاشات والترقيم والسماح للمستخدم بالكود.')}
          ${flowRow('credit-note','08','إشعار دائن للمورد أو العميل','ربط الإشعار بفاتورة ثم تسجيله وترحيله دون حركة بنك.')}
          ${flowRow('integration','09','توجيه حركة المخزن للأستاذ','مراجعة التسجيل ثم Mapping وPosting وFinalization.')}
        </div>
        <p class="ln-start-note">تدريب أمر الشراء يبدأ من أمر موجود في بيانات المحاكي؛ إنشاء أمر شراء جديد غير جزء من هذا المسار. تقدر ترجع للقائمة من <bdi>Guided Practice</bdi> في القائمة الجانبية.</p>
      </section>`;
  };
  function flowRow(id, number, title, description) {
    return `<div class="ln-start-row"><span class="ln-start-number">${number}</span><div><h3>${esc(title)}</h3><p>${esc(description)}</p></div><button class="btn primary" type="button" data-ln-tutorial-flow="${id}">ابدأ الخطوات</button></div>`;
  }

  const purchaseSteps = isCost => [
    {route:'invoice',target:'#newInvoice',title:'افتح إدخال فاتورة مشتريات',text:'في Purchase Invoice Entry اضغط New invoice لبدء مستند جديد. التسجيل هنا ينشئ فاتورة مستحقة على المورد.',gate:'invoice-started'},
    {route:'invoice',target:'#invoiceType',title:'حدد نوع الفاتورة',text:isCost?'اختار Cost؛ النوع ده لفاتورة مصروف عادية من غير مطابقة أمر شراء.':'اختار Purchase Order عشان تفتح مجموعة المطابقة وتختار أمر شراء موجود.',gate:isCost?'cost-type':'po-type'},
    {route:'invoice',target:'#invoiceSupplier',title:'حدد المورد ورقم فاتورته',text:'اختار Invoice-from Business Partner، واكتب رقم الفاتورة الخارجي وتواريخها. المورد مطلوب في فاتورة المورد.',gate:'supplier'},
    ...(isCost ? [
      {route:'invoice',target:'#netAmount',title:'أدخل صافي المصروف',text:'اكتب صافي الفاتورة قبل الضريبة، وبعدها وزّعه على حساب مصروف في جدول التوزيعات. مجموع سطور التوزيع لازم يساوي الصافي.',gate:'net-amount'},
      {route:'invoice',target:'#lineBody',title:'وزّع الصافي على حساب المصروف',text:'أضف سطر توزيع واختار حساب المصروف ومركز التكلفة إن كان مطلوباً. لا تحفظ حتى يساوي مجموع السطور صافي الفاتورة.',gate:'cost-distribution'},
    ] : [
      {route:'invoice',target:'#purchaseOrder',title:'اختار أمر الشراء',text:'اختار أمراً لنفس المورد. من Sources تقدر تضيف PO Lines أو تسجل Record Receipt. أدخل صافي الفاتورة قبل الضريبة؛ الحفظ أولًا لا يحجز استلامًا.',gate:'po-selected'}
    ]),
    {route:'invoice',target:'[type="submit"][form="invoiceForm"]',title:'سجّل فاتورة المورد',text:'راجع المبلغ والضريبة والمطابقة أو التوزيع ثم اضغط Save Invoice. الخطوة دي تسجل الفاتورة؛ دفعها هي خطوة منفصلة.' , gate:'purchase-saved'},
    ...(!isCost?[
      {route:'invoice',target:()=>{const invoice=state.invoices.find(i=>i.id===invoiceCreatedId);const mode=invoice&&window.lnPOMatching&&!lnPOMatching.candidates(invoice,'receipt').some(r=>r.available)&&lnPOMatching.candidates(invoice,'order').some(r=>r.available)?'order':'receipt';return document.querySelector('[data-po-command="'+mode+'"]');},title:'طابق أسطر المصدر',text:'الفاتورة الآن Registered. استخدم الأمر المحدد: Match Receipt للاستلام أو Match Order لو المصدر مستخدم بالفعل في مطابقة أوامر. حدد الأسطر وصافي المبالغ ثم Match Selected. أكمل الصافي حتى Amount Unassigned صفر ثم Close؛ يمكن Unmatch قبل الاعتماد.',gate:'po-matched'},
      {route:'invoice',target:'[data-po-command="approve"]',title:'اعتمد الفاتورة',text:'اضغط Approve بعد مطابقة الصافي بالكامل. الحالة Approved؛ الاعتماد لا يسجل دفعة بنكية.',gate:'po-approved'}
    ]:[]),
    {route:'finalization',target:'[data-ws-action="finalize-selected"]',title:'رحّل باتش الفاتورة',text:'اختار باتش الفاتورة المسجلة من Finalization Run Number ثم Finalize وContinue. أغلق التقرير. ده ترحيل الفاتورة؛ السداد في باتش Cash مستقل.',gate:'purchase-finalized'},
    {route:'ap-inquiry',target:'#page-ap-inquiry .ws-table-wrap',title:'افتح فواتير المورد المفتوحة',text:'راجع قائمة Invoice-from Open Entries. دور على الفاتورة اللي سجلتها، وتأكد إن رصيدها ظاهر قبل الدفع.'},
    {route:'ap-inquiry',target:()=>findPaymentButton(),title:'ابدأ دفعة على الفاتورة',text:'من صف الفاتورة اضغط Record Payment. هتنتقل إلى Bank Transactions ومعاك المورد والفاتورة المختارين.',gate:'bank-open',advanceOn:'[data-ws-action^="pay:"]'},
    {route:'batch-bank',target:'#wsBankType',title:'تأكد من نوع حركة الدفع',text:'اختار Payment Transaction؛ ده يسجل مبلغاً خارجاً من البنك لتسوية مستحق المورد.',gate:'payment-type'},
    {route:'batch-bank',target:'#wsParty',title:'راجع المورد',text:'تأكد إن Invoice-from Business Partner هو نفس مورد الفاتورة. لو بدأت من زر Record Payment المفروض يكون متحدداً.',gate:'payment-party'},
    {route:'batch-bank',target:'#wsInvoice',title:'اربط الحركة بالفاتورة',text:'اختار رقم Purchase Invoice في عمود Invoice/Anticipated Document. الربط هو اللي يخصم الدفعة من رصيد الفاتورة.',gate:'payment-invoice'},
    {route:'batch-bank',target:'#wsBankAmount',title:'اكتب المبلغ المدفوع',text:'أدخل المبلغ اللي خرج من البنك فعلاً. تقدر تسجل دفعة جزئية؛ الباقي يظل مفتوحاً بعد الترحيل.',gate:'payment-amount'},
    {route:'batch-bank',target:'[data-ws-action="add"]',title:'احفظ سطر الدفع',text:'اضغط Save Line. السطر المحفوظ يظل داخل Batch بحالة غير نهائية حتى تعمل Finalize للـ Financial Batch.' , gate:'payment-line'},
    {route:'transactions',target:'[data-ws-action="finalize"]',title:'رحّل Financial Batch',text:'ارجع إلى Transactions وافتح Finalize. الحفظ وحده لا يرحّل الدفع ولا يحدّث الرصيد النهائي.',gate:'finalize-open',advanceOn:'[data-ws-action="finalize"]'},
    {route:'transactions',target:'#wsFinalizeDevice [data-ws-action="continue-finalize"]',title:'أكمل الترحيل',text:'اختار مخرج التقرير إذا ظهر، ثم Continue. بعد ظهور Finalization Report يكون الـ Batch مرحّلاً.' , gate:'payment-posted',advanceOn:'[data-ws-action="continue-finalize"]'},
    {route:'ap-inquiry',target:'#page-ap-inquiry .ws-table-wrap',title:'راجع الرصيد بعد الدفع',text:'ارجع إلى Invoice-from Open Entries وتأكد من حالة الدفع والرصيد المتبقي. للدفعة الجزئية يظل الرصيد المتبقي مفتوحاً.',gate:'review'}
  ];

  const warehouseSteps = [
    {route:'warehouse-orders',target:'#page-warehouse-orders .ws-head .toolbar [data-ws-action="new"]',title:'ابدأ أمر مخزني',text:'في Warehousing Orders اضغط New لفتح رأس أمر جديد.',gate:'warehouse-editor',advanceOn:'[data-ws-action="new"]'},
    {route:'warehouse-orders',target:'#wh-type',title:'حدد نوع الأمر',text:'اختار Issue عشان تسجل صرف مواد من المخزن.',gate:'warehouse-type'},
    {route:'warehouse-orders',target:'#wh-to',title:'حدد المشروع المستلم',text:'اختار المشروع من Ship-to Code؛ المحاكي يربط أمر الصرف بوجهة المشروع هنا.',gate:'warehouse-project'},
    {route:'warehouse-orders',target:'[data-wh-field="orderType"]',title:'اربط الأمر بإجراء المشروع',text:'اختار نوع PRJ-SHP إذا كان متاحاً، واكتب مرجع المشروع في حقل Reference.',gate:'warehouse-project-type'},
    {route:'warehouse-orders',target:'#wh-from',title:'حدد مخزن الصرف',text:'اختار المخزن اللي فيه الكمية المطلوب صرفها.',gate:'warehouse-source'},
    {route:'warehouse-orders',target:'[data-line="0"][data-prop="item"]',title:'حدد الصنف والكمية',text:'اختار الصنف والكمية، وأدخل الرقم التسلسلي إذا كان الصنف يتطلبه.',gate:'warehouse-line'},
    {route:'warehouse-orders',target:'[data-ws-action="save"]',title:'احفظ الأمر',text:'احفظ أمر المخزن. المرشد يتقدم لما يظهر أمر جديد بحالة Planned.',gate:'warehouse-planned',advanceOn:'[data-ws-action="save"]'},
    {route:'warehouse-orders',target:'[data-ws-action="activate"]',title:'فعّل الأمر',text:'اضغط Activate لنقل الأمر إلى Open.',gate:'warehouse-open',advanceOn:'[data-ws-action="activate"]'},
    {route:'warehouse-generate-advice',target:()=>findWarehouseProcessSelect(),title:'حدد الأمر لإنشاء الاقتراح',text:'حدد مربع أمر المشروع في قائمة Generate Outbound Advice.',gate:'advice-selection'},
    {route:'warehouse-generate-advice',target:'[data-ws-action="generate-advice"]',title:'أنشئ اقتراح الصرف',text:'اضغط Generate Advice لإنشاء سطور الكمية المقترحة. لازم يظهر Outbound Advice مرتبط بأمر التدريب.',gate:'advice-generated',advanceOn:'[data-ws-action="generate-advice"]'},
    {route:'warehouse-release-advice',target:()=>findWarehouseProcessSelect(),title:'حدد الاقتراح للإطلاق',text:'حدد أمر المشروع في قائمة Release Outbound Advice.',gate:'release-selection'},
    {route:'warehouse-release-advice',target:'[data-ws-action="release-advice"]',title:'أطلق Outbound Advice',text:'اضغط Release Advice للسماح بالتقاط الكمية.',gate:'advice-released',advanceOn:'[data-ws-action="release-advice"]'},
    {route:'warehouse-orders',target:'[data-wh-stage-action="pick"]',title:'أكد الالتقاط',text:'من Current Stage اضغط Confirm Picking. ده يجهز شحنة المشروع، ولا يكتمل الصرف قبل تأكيد الشحنة.',gate:'warehouse-picked',advanceOn:'[data-ws-action="pick"]'},
    {route:'warehouse-orders',target:'[data-wh-stage-action="shipment"]',title:'افتح الشحنة',text:'بعد الالتقاط اضغط Open Shipment من Current Stage.',gate:'shipment-open',advanceOn:'[data-ws-action="shipment"]'},
    {route:'shipments',target:'[data-ws-action="confirm-shipment"]',title:'أكد الشحنة',text:'راجع سطور الشحنة ثم اضغط Confirm Shipment لإكمال الصرف وتحديث المخزون.',gate:'shipment-confirmed',advanceOn:'[data-ws-action="confirm-shipment"]'},
    {route:'shipments',target:()=>document.querySelector('[data-select-shipment="'+CSS.escape(warehouseShipment()?.id||'')+'"]'),title:'راجع حالة الشحنة',text:'تأكد أن أمر المشروع والشحنة أصبحا Shipped بعد تأكيدها.' ,gate:'shipment-confirmed'}
  ];

  const customerSteps = [
    {route:'sales',target:'#page-sales .ws-document-title',title:'افتح فاتورة مبيعات يدوية',text:'اضغط New من شريط Manual Sales Invoices عشان تفتح مستنداً جديداً.',gate:'sales-editor',advanceOn:'[data-ws-action="new"]'},
    {route:'sales',target:'#wsSalesCustomer',title:'حدد العميل',text:'اختار Business Partner في Invoice-to وتأكد من Sold-to. البيانات مرتبطة بعميل، مش بمورد.',gate:'sales-customer'},
    {route:'sales',target:'[data-ws-action="line"]',title:'أضف سطر الفاتورة',text:'اضغط New Line لإضافة سطر قبل إدخال تفاصيله.',gate:'sales-line-added',advanceOn:'[data-ws-action="line"]'},
    {route:'sales',target:'[data-ws-action^="line-details:"]',title:'افتح تفاصيل السطر',text:'اضغط Details على السطر الجديد لفتح بيانات الوصف والمبلغ والضريبة.',gate:'sales-line-open',advanceOn:'[data-ws-action^="line-details:"]'},
    {route:'sales',target:'#wsLineNet',title:'أدخل بيانات السطر',text:'اكتب الوصف وصافي المبلغ والضريبة وحساب الإيراد. يلزم صافي موجب صالح قبل حفظ السطر.',gate:'sales-line-valid'},
    {route:'sales',target:'#wsManualLineDialog [data-ws-action="save-line"]',title:'احفظ السطر',text:'اضغط OK. هيتقدم المرشد لما نافذة السطر تقفل ويظهر صافي صالح في المستند.',gate:'sales-line-saved',advanceOn:'[data-ws-action="save-line"]'},
    {route:'sales',target:'[data-ws-action="save"]',title:'احفظ مستند المبيعات',text:'اضغط Save. لازم يظهر مستند محفوظ وفيه سطر On Hold قبل التأكيد.',gate:'sales-saved',advanceOn:'[data-ws-action="save"]'},
    {route:'sales',target:'[data-sales-select]',title:'حدد السطر للتأكيد',text:'حدد مربع السطر On Hold حتى يتفعل أمر Confirm.',gate:'sales-line-selected'},
    {route:'sales',target:'[data-ws-action="confirm"]',title:'أكد السطر',text:'اضغط Confirm. انتقل بعد ما تتغير حالة سطر المستند إلى Confirmed.',gate:'sales-confirmed',advanceOn:'[data-ws-action="confirm"]'},
    {route:'sales',target:'[data-ws-action="create"]',title:'أنشئ دفعة الفوترة',text:'اضغط Create Invoice لإنشاء Invoicing Batch من السطر المؤكد. بعد ذلك كمّل Compose وPrint وPost من صفحة الدفعات.',gate:'billing-created',advanceOn:'[data-ws-action="create"]'},
    {route:'billing',target:'#wsCompose',title:'حدد Compose فقط',text:'في البداية خليك على Compose، وشيل التحديد من Print وPost حتى تظهر كل مرحلة منفصلة.',gate:'compose-selected'},
    {route:'billing',target:'[data-ws-action="process"]',title:'نفّذ Compose',text:'اضغط Process. يجب أن تصبح حالة الدفعة Ready to Print.',gate:'billing-composed',advanceOn:'[data-ws-action="process"]'},
    {route:'billing',target:'#wsPrint',title:'حدد Print فقط',text:'بعد Compose، خلي Print محدداً وشيل Post لهذه المرحلة.',gate:'print-selected'},
    {route:'billing',target:'[data-ws-action="process"]',title:'نفّذ Print',text:'اضغط Process ثم راجع أن حالة الدفعة أصبحت Printed.',gate:'billing-printed',advanceOn:'[data-ws-action="process"]'},
    {route:'billing',target:'#wsPost',title:'حدد Post',text:'اختار Post بعد ما أصبحت حالة الفاتورة Printed.',gate:'post-selected'},
    {route:'billing',target:'[data-ws-action="process"]',title:'سجّل فاتورة العميل في المالية',text:'اضغط Process لتنفيذ Post. تتولد فاتورة العميل المفتوحة وقيد غير مُرحّل نهائيًا. يتاح اختيار الفاتورة في البنك، لكن ترحيل قيدها المالي خطوة مستقلة.',gate:'customer-posted',advanceOn:'[data-ws-action="process"]'},
    {route:'ar-inquiry',target:()=>document.querySelector('#page-ar-inquiry [data-ws-action="sales-batch:'+CSS.escape(customerInvoice()?.id||'')+'"]'),title:'افتح باتش قيد الفاتورة',text:'من صف الفاتورة الجديدة اضغط رقم Financial Batch. هذا باتش قيد المبيعات، وليس باتش القبض من العميل.',gate:'sales-batch-open',advanceOn:'[data-ws-action^="sales-batch:"]'},
    {route:'transactions',target:'[data-ws-action="finalize"]',title:'ابدأ ترحيل قيد المبيعات',text:'اضغط Finalize لباتش Sales Invoices. تقدر تنفذ نفس الترحيل من Finalization Run Number.',gate:'sales-finalize-open',advanceOn:'[data-ws-action="finalize"]'},
    {route:'transactions',target:'#wsFinalizeDevice [data-ws-action="continue-finalize"]',title:'أكمل ترحيل قيد الفاتورة',text:'اضغط Continue. القيد يصبح Finalized، والفاتورة تظل Posted ومستحقة على العميل. لا يتم تسجيل قبض بهذه الخطوة.',gate:'sales-finalized',advanceOn:'[data-ws-action="continue-finalize"]'},
    {route:'ar-inquiry',target:'#page-ar-inquiry .ws-table-wrap',title:'راجع مستحقات العميل',text:'تأكد أن الفاتورة الجديدة ظهرت في Invoice-to Open Entries وبها رصيد مفتوح.',gate:'customer-posted'},
    {route:'ar-inquiry',target:()=>findPaymentButton('ar'),title:'ابدأ تسجيل القبض',text:'اضغط Record Receipt من صف الفاتورة الجديدة لفتح Bank Transactions.',gate:'bank-open',advanceOn:'[data-ws-action^="receive:"]'},
    {route:'batch-bank',target:'#wsBankType',title:'حدد Receipt Transaction',text:'اختار Receipt Transaction؛ نوع الحركة يسجل مبلغاً داخلاً من العميل.',gate:'receipt-type'},
    {route:'batch-bank',target:'#wsInvoice',title:'اربط القبض بالفاتورة',text:'حدد فاتورة العميل في Invoice/Anticipated Document.',gate:'receipt-invoice'},
    {route:'batch-bank',target:'#wsBankAmount',title:'أدخل المبلغ المقبوض',text:'اكتب مبلغاً موجباً وصل البنك فعلاً. ممكن تسجل قبضاً جزئياً.',gate:'receipt-amount'},
    {route:'batch-bank',target:'[data-ws-action="add"]',title:'احفظ سطر القبض',text:'اضغط Save Line. لازم يظهر سطر قبض محفوظ قبل الترحيل.',gate:'receipt-line',advanceOn:'[data-ws-action="add"]'},
    {route:'transactions',target:'[data-ws-action="finalize"]',title:'ابدأ ترحيل حركة القبض',text:'من Transactions افتح Finalize للـ Financial Batch. بعدها أكمل في نافذة اختيار الجهاز.',gate:'finalize-open',advanceOn:'[data-ws-action="finalize"]'},
    {route:'transactions',target:'#wsFinalizeDevice [data-ws-action="continue-finalize"]',title:'أكمل ترحيل القبض',text:'اضغط Continue. بعد الترحيل ينتقل المرشد لمراجعة فاتورة العميل.',gate:'receipt-posted',advanceOn:'[data-ws-action="continue-finalize"]'},
    {route:'ar-inquiry',target:'#page-ar-inquiry .ws-table-wrap',title:'راجع المبلغ المتبقي',text:'تأكد أن مبلغ القبض خُصم من الفاتورة الجديدة. لو القبض جزئي، يظل الباقي مستحقاً.',gate:'receipt-posted'}
  ];

  function findPaymentButton(side='ap') {
    const page = document.querySelector(side==='ar'?'#page-ar-inquiry':'#page-ap-inquiry');
    const records=side==='ar'?(state.receivables?.invoices||[]):(state.invoices||[]);
    const baseline=side==='ar'?receivableBaseline:invoiceBaseline;
    const recordId=side==='ar'?records.find(invoice=>!baseline.has(invoice.id))?.id:invoiceCreatedId||records.find(invoice=>!baseline.has(invoice.id))?.id;
    const prefix=side==='ar'?'receive:':'pay:';
    return (recordId&&page?.querySelector(`[data-ws-action="${prefix}${CSS.escape(recordId)}"]`))||page?.querySelector(`[data-ws-action^="${prefix}"]`);
  }
  const projectSteps = [
    {route:'projects',target:'#prj-new',title:'افتح تعريف مشروع جديد',text:'في Project اضغط New. إنشاء المشروع منفصل عن إنشاء عقد أو أمر صرف مخزني.',gate:'project-new'},
    {route:'projects',target:'#prj-id',title:'عرّف كود ووصف المشروع',text:'اكتب كودًا فريدًا ووصفًا واضحًا للمشروع. بعد حفظه الكود لا يتغير؛ الحالة الأولية Free.',gate:'project-identity'},
    {route:'projects',target:'#prj-warehouse',title:'حدد الوحدة ومخزن التوريد',text:'حدد Enterprise Unit ومخزن Priority Supply Warehouse. الشركة المالية تأتي من الوحدة، ومخزن التوريد مطلوب لتعريف المشروع.',gate:'project-organization'},
    {route:'projects',target:'#prj-partner',title:'اربط عميل المشروع',text:'في Project Business Partners اختار Sold-to Business Partner. ربط العميل يحقق متطلب تعريف شريك أعمال للتفعيل في هذا التدريب؛ لا ينشئ عقدًا.',gate:'project-partner'},
    {route:'projects',target:'[data-project-tab="Planning"]',title:'افتح إعدادات التخطيط',text:'اضغط Planning عشان تضبط اتجاه التخطيط والتواريخ. Forward يعتمد على البداية، وBackward يعتمد على النهاية.',gate:'project-planning-tab'},
    {route:'projects',target:'#prj-planning',title:'راجع التواريخ والتخطيط',text:'اختار Forward وأدخل Start Date، أو Backward وأدخل Finish Date. النهاية لا تسبق البداية. لو فعلت Project Pegging لازم تحدد Planning Group قبل التفعيل.',gate:'project-planning'},
    {route:'projects',target:'#prj-save',title:'احفظ المشروع بحالة Free',text:'اضغط Save. الحفظ يضيف تعريف المشروع فقط؛ لا يفعله ولا يسجل تكلفة ولا يحرك مخزونًا.',gate:'project-saved'},
    {route:'projects',target:'#prj-activate',title:'فعّل المشروع للاستخدام',text:'بعد مراجعة البيانات اضغط Activate. يتحول المشروع من Free إلى Active ويظهر في اختيار وجهة صرف المشروع بالمخزن.',gate:'project-active'},
    {route:'projects',target:'.project-list',title:'راجع المشروع الجديد',text:'راجع ظهور مشروعك بحالة Active في قائمة Projects. تقدر تفتحه لاحقًا من Project Definition، أو تختاره في Ship-to Code عند إنشاء أمر صرف لمشروع.',gate:'project-active'}
  ];
  let financeBaseline={};
  const flows = {
    'finance-types':{title:'إعداد نوع الحركة',steps:[
      {route:'finance-types',target:'#finCategory',title:'راجع التصنيف والشاشات',text:'اختار نوعًا من الجدول أو New وحدد التصنيف. كود الحركة مختلف عن نوع الفاتورة Cost أو PO.'},
      {route:'finance-types',target:'[data-fin-action="save-type"]',title:'احفظ إعداد النوع',text:'راجع الشاشات والترقيم ثم Save Type. الأكواد الحالية أمثلة لشركة التدريب.',gate:'finance-typeSaved'},
      {route:'finance-defaults',target:'[data-fin-action="save-defaults"]',title:'اسمح للمستخدم بالأكواد',text:'حدد الأكواد المتاحة للمستخدم والشركة ثم Save Defaults.',gate:'finance-defaultsSaved'},
      {route:'invoice',target:'#apTransactionType',title:'استخدم الكود في الفاتورة',text:'اختار الكود. عند تسجيل الفاتورة يصدر Accounting Document حسب إعداد الترقيم.'}
    ]},
    'credit-note':{title:'تسجيل إشعار دائن وترحيله',steps:[
      {route:'finance-credits',target:'#finCreditSide',title:'حدد الطرف والفاتورة',text:'اختار AP أو AR ثم فاتورة لها رصيد متاح. المبالغ المحجوزة لا تستخدم مرتين.'},
      {route:'finance-credits',target:'[data-fin-action="register-credit"]',title:'سجل الإشعار',text:'اكتب الصافي والضريبة والسبب والحساب ثم Register. الإشعار لا يحرك البنك.',gate:'finance-creditRegistered'},
      {route:'finance-credits',target:'[data-fin-action="post-credit"]',title:'أنشئ القيد غير النهائي',text:'اضغط Post. الحالة Posted ليست الترحيل النهائي.',gate:'finance-creditPosted'},
      {route:'finance-credits',target:'[data-fin-action="finalize-credit"]',title:'اعتمد التخفيض النهائي',text:'اضغط Finalize لتخفيض الرصيد مرة واحدة.',gate:'finance-creditFinalized'},
      {route:'finance-ledger',target:'.ws-panel',title:'راجع القيد',text:'راجع المدين والدائن وحالة Finalized. رجوع البضاعة يحتاج إجراء مخزنيًا منفصلًا.'}
    ]},
    'integration':{title:'من حركة المخزن إلى الأستاذ',steps:[
      {route:'finance-integrations',target:'.finance-guide',title:'راجع الحركة المسجلة',text:'لو القائمة فارغة أكمل صرفًا أو استلامًا فعليًا من Warehousing. التكاليف التدريبية معلنة في الإعدادات.'},
      {route:'finance-integrations',target:'[data-fin-action="map"]',title:'حدد الحسابات',text:'اختار الحركة ثم Map. أصلح Mapping Error من Mapping Scheme ثم حاول مجددًا.',gate:'finance-mapped'},
      {route:'finance-integrations',target:'[data-fin-action="post"]',title:'أنشئ قيد الأستاذ',text:'اضغط Post لإنشاء القيد المتوازن غير النهائي.',gate:'finance-posted'},
      {route:'finance-integrations',target:'[data-fin-action="finalize"]',title:'رحّل نهائيًا',text:'راجع القيد ثم Finalize. الفترة Finally Closed تمنع الترحيل إليها.',gate:'finance-finalized'},
      {route:'finance-ledger',target:'.ws-panel',title:'راجع المصدر والحسابات',text:'راجع المستند المحاسبي ومصدر الحركة والأبعاد والمدين والدائن وحالة Finalized.'}
    ]},
    'print-documents':{title:'طباعة الفواتير والمستندات',steps:[
      {route:'printing',target:'#ln-print-kind',title:'اختار نوع التقرير والمستند',text:'اختار تقرير فواتير الموردين أو فواتير العملاء أو تقرير الترحيل أو مستند الشحنة. اختار مستنداً محفوظاً من القائمة. لو القائمة فارغة أكمل العملية من Open Source Session أولاً.',gate:'report-selection'},
      {route:'printing',target:'#ln-print-preview',title:'افتح المعاينة وراجع البيانات',text:'اضغط Preview. المسودة لا تصدر رقماً نهائياً. إعادة الطباعة تحتفظ برقم الفاتورة. راجع المبالغ والحالة قبل طلب الطباعة.',gate:'report-preview'},
      {route:'printing',target:()=>document.querySelector('[data-report-print]')||document.querySelector('#ln-print-preview'),title:'افتح الطباعة أو حفظ PDF',text:'افتح المعاينة مجدداً لو أغلقتها، ثم اضغط Print / Save as PDF. اختار الطابعة أو PDF في المتصفح، ثم Close للرجوع للمرشد. التدريب يتحقق من الطلب فقط، وليس خروج الورق.',gate:'report-request'}
    ]},
    'purchase-po':{title:'فاتورة مورد مرتبطة بأمر شراء ثم سدادها',steps:purchaseSteps(false)},
    'purchase-cost':{title:'فاتورة مصروف عادية ثم سدادها',steps:purchaseSteps(true)},
    'customer-receipt':{title:'فاتورة عميل ثم تسجيل القبض',steps:customerSteps},
    'project-create':{title:'إنشاء مشروع جديد وتفعيله',steps:projectSteps},
    'warehouse-project':{title:'صرف مواد لمشروع من المخزن',steps:warehouseSteps}
  };
  let projectBaseline=new Set(),projectStartBaseline=0;
  const createdProject=()=>window.lnProjects.all().find(p=>!projectBaseline.has(p.id));
  let current = null;
  let printBaseline={previews:0,requests:0};
  let coach = null;
  let pointer = null;
  let invoiceBaseline = new Set();
  let receivableBaseline = new Set();
  let salesBaseline = new Set();
  let billingBaseline = new Set();
  let warehouseOrderBaseline = new Set();
  let warehouseAdviceBaseline = new Set();
  let warehouseShipmentBaseline = new Set();
  let invoiceCreatedId = '';
  let salesDocumentId = '';
  let billingBatchId = '';
  let warehouseOrderId = '';
  let invoiceStarted = false;
  let salesStarted = false;
  let warehouseStarted = false;
  let paymentBatchId = '';
  let announcedCompletion = false;

  function savedPurchase() { const invoice=(state.invoices||[]).find(record=>!invoiceBaseline.has(record.id));if(invoice)invoiceCreatedId=invoice.id;return !!invoice; }
  function salesDocument(){const docs=state.workspace?.finance?.sales||[];const doc=salesDocumentId?docs.find(item=>item.id===salesDocumentId):docs.find(item=>!salesBaseline.has(item.id));if(doc)salesDocumentId=doc.id;return doc;}
  function billingBatch(){const batches=state.workspace?.finance?.billing||[];const batch=billingBatchId?batches.find(item=>item.id===billingBatchId):batches.find(item=>!billingBaseline.has(item.id));if(batch)billingBatchId=batch.id;return batch;}
  function warehouseStore(){return state.workspace?.warehouse||{};}
  function warehouseOrder(){const records=warehouseStore().orders||[];const order=warehouseOrderId?records.find(item=>item.id===warehouseOrderId):records.find(item=>!warehouseOrderBaseline.has(item.id));if(order)warehouseOrderId=order.id;return order;}
  function findWarehouseProcessSelect(){const order=warehouseOrder();return order?document.querySelector(`[data-wh-process-select="${CSS.escape(order.id)}"]`):document.querySelector('#page-'+(workspace.active()==='warehouse-release-advice'?'warehouse-release-advice':'warehouse-generate-advice')+' [data-wh-process-select]');}
  function customerInvoice(){return (state.receivables?.invoices||[]).find(invoice=>!receivableBaseline.has(invoice.id)&&(!billingBatchId||invoice.billingId===billingBatchId));}
  function receiptBatchLine(){const batch=state.workspace?.finance?.batches?.find(item=>item.id===paymentBatchId);return batch?.lines?.some(line=>line.type==='receipt'&&line.invoice===customerInvoice()?.id)||false;}
  function customerReceiptPosted(){return finalizedPayment()&&(state.receivables?.receipts||[]).some(receipt=>receipt.batch===paymentBatchId&&receipt.invoice===customerInvoice()?.id);}
  function warehouseAdviceRows(){return (warehouseStore().advice||[]).filter(row=>row.order===warehouseOrderId&&!warehouseAdviceBaseline.has(row.id));}
  function warehouseShipment(){return (warehouseStore().shipments||[]).find(shipment=>shipment.order===warehouseOrderId&&!warehouseShipmentBaseline.has(shipment.id));}
  function finalizedPayment() { return !!state.workspace?.finance?.batches?.some(batch=>batch.status==='Finalized'&&!!paymentBatchId&&batch.id===paymentBatchId); }
  function canAdvance(step) {
    if(step.gate?.startsWith('finance-')){const key=step.gate.slice(8);return (window.lnFinanceUI?.progress[key]||0)>(financeBaseline[key]||0);}
    if(step.gate==='report-selection')return !!window.lnPrinting.inspect().selected;
    if(step.gate==='report-preview')return window.lnPrinting.inspect().previews>printBaseline.previews;
    if(step.gate==='report-request')return window.lnPrinting.inspect().requests>printBaseline.requests;
    const pi=window.lnProjects.inspect(),pd=pi.draft;
    if(step.gate==='project-new')return pi.started>projectStartBaseline&&!pi.selected;
    if(step.gate==='project-identity')return !!pd.id&&!!pd.name.trim()&&!window.lnProjects.all().some(p=>p.id===pd.id);
    if(step.gate==='project-organization')return pd.enterprise==='EU2000'&&!!pd.warehouse;
    if(step.gate==='project-partner')return !!pd.partner;
    if(step.gate==='project-planning-tab')return document.querySelector('[data-project-tab="Planning"]')?.getAttribute('aria-selected')==='true';
    if(step.gate==='project-planning')return window.lnProjects.valid()&&(!pd.pegging||!!pd.planningGroup);
    if(step.gate==='project-saved')return !!createdProject();
    if(step.gate==='project-active')return createdProject()?.status==='Active';
    if(step.gate==='sales-editor')return salesStarted;
    if(step.gate==='warehouse-editor')return warehouseStarted;
    if(step.gate==='sales-line-added')return !!document.querySelector('#page-sales [data-ws-action^="line-details:"]');
    if(step.gate==='sales-line-open')return !!document.querySelector('#wsManualLineDialog')?.open;
    if(step.gate==='net-amount')return Number(document.querySelector('#netAmount')?.value)>0;
    if(step.gate==='cost-distribution'){const lines=readLines();return lines.length>0&&lines.every(line=>line.account&&line.amount>0)&&lines.reduce((sum,line)=>sum+line.amount,0)===cents(document.querySelector('#netAmount')?.value);}
    if(step.gate==='bank-open')return !!paymentBatchId&&document.querySelector('#wsInvoice')?.value===(current.flowId==='customer-receipt'?customerInvoice()?.id:invoiceCreatedId);
    if(step.gate==='payment-type')return document.querySelector('#wsBankType')?.value==='payment';
    if(step.gate==='payment-party')return document.querySelector('#wsParty')?.value===(state.invoices||[]).find(invoice=>invoice.id===invoiceCreatedId)?.supplier;
    if(step.gate==='payment-invoice')return !!invoiceCreatedId&&document.querySelector('#wsInvoice')?.value===invoiceCreatedId;
    if(step.gate==='payment-amount')return Number(document.querySelector('#wsBankAmount')?.value)>0;
    if(step.gate==='finalize-open')return !!document.querySelector('#wsFinalizeDevice')?.open&&document.querySelector('#wsFinalizeDevice').dataset.batch===paymentBatchId;
    if(step.gate==='review')return finalizedPayment();
    if(step.gate==='invoice-started')return invoiceStarted;
    if(step.gate==='cost-type')return document.querySelector('#invoiceType')?.value==='cost';
    if(step.gate==='po-type')return document.querySelector('#invoiceType')?.value==='po';
    if(step.gate==='supplier')return !!document.querySelector('#invoiceSupplier')?.value&&!!document.querySelector('#supplierInvoice')?.value.trim();
    if(step.gate==='po-selected')return !!document.querySelector('#purchaseOrder')?.value;
    if(step.gate==='po-matched')return state.invoices.find(i=>i.id===invoiceCreatedId)?.registrationStatus==='Matched'&&!document.querySelector('#poMatchingDialog')?.open;
    if(step.gate==='po-approved')return state.invoices.find(i=>i.id===invoiceCreatedId)?.registrationStatus==='Approved';
    if(step.gate==='purchase-finalized')return !!state.invoices.find(i=>i.id===invoiceCreatedId)?.registrationFinalized&&!document.querySelector('#wsAuditReport')?.open;
    if(step.gate==='purchase-saved')return savedPurchase();
    if(step.gate==='payment-line')return !!state.workspace?.finance?.batches?.find(batch=>batch.id===paymentBatchId)?.lines?.some(line=>line.type==='payment'&&line.invoice===invoiceCreatedId);
    if(step.gate==='payment-posted')return finalizedPayment();
    if(step.gate==='sales-customer')return !!document.querySelector('#wsSalesSoldTo')?.value&&!!document.querySelector('#wsSalesCustomer')?.value;
    if(step.gate==='sales-line-valid')return !!document.querySelector('#wsLineDescription')?.value.trim()&&Number(document.querySelector('#wsLineNet')?.value)>0&&[0,15].includes(Number(document.querySelector('#wsLineTax')?.value));
    if(step.gate==='sales-line-saved')return !document.querySelector('#wsManualLineDialog')?.open&&Number(document.querySelector('#page-sales [data-sales-net]')?.value)>0;
    if(step.gate==='sales-saved')return !!salesDocument()?.id&&salesDocument()?.lines?.some(line=>line.status==='On Hold'&&Number(line.net)>0);
    if(step.gate==='sales-line-selected')return !!document.querySelector('#page-sales [data-sales-select]:checked');
    if(step.gate==='sales-confirmed')return !!salesDocument()?.lines?.some(line=>line.status==='Confirmed');
    if(step.gate==='billing-created')return !!billingBatch()?.entries?.length;
    if(step.gate==='compose-selected')return !!document.querySelector('#wsCompose')?.checked&&!document.querySelector('#wsPrint')?.checked&&!document.querySelector('#wsPost')?.checked;
    if(step.gate==='billing-composed')return billingBatch()?.status==='Ready to Print';
    if(step.gate==='print-selected')return !!document.querySelector('#wsPrint')?.checked&&!document.querySelector('#wsPost')?.checked;
    if(step.gate==='billing-printed')return billingBatch()?.status==='Printed';
    if(step.gate==='post-selected')return !!document.querySelector('#wsPost')?.checked;
    if(step.gate==='customer-posted')return billingBatch()?.status==='Posted'&&!!customerInvoice();
    if(step.gate==='sales-batch-open')return workspace.active()==='transactions'&&document.querySelector('#wsBatchNumber')?.value===window.lnWorkflow.salesFinancialState(customerInvoice()).batchId;
    if(step.gate==='sales-finalize-open')return !!document.querySelector('#wsFinalizeDevice')?.open&&document.querySelector('#wsFinalizeDevice').dataset.batch===window.lnWorkflow.salesFinancialState(customerInvoice()).batchId;
    if(step.gate==='sales-finalized')return window.lnWorkflow.salesFinancialState(customerInvoice()).status==='Finalized';
    if(step.gate==='receipt-type')return document.querySelector('#wsBankType')?.value==='receipt';
    if(step.gate==='receipt-invoice')return document.querySelector('#wsInvoice')?.value===customerInvoice()?.id;
    if(step.gate==='receipt-amount')return Number(document.querySelector('#wsBankAmount')?.value)>0;
    if(step.gate==='receipt-line')return receiptBatchLine();
    if(step.gate==='receipt-posted')return customerReceiptPosted();
    if(step.gate==='warehouse-type')return document.querySelector('#wh-type')?.value==='issue';
    if(step.gate==='warehouse-project')return !!document.querySelector('#wh-to')?.value;
    if(step.gate==='warehouse-project-type')return document.querySelector('[data-wh-field="orderType"]')?.value==='PRJ-SHP'&&!!document.querySelector('#wh-reference')?.value.trim();
    if(step.gate==='warehouse-source')return !!document.querySelector('#wh-from')?.value;
    if(step.gate==='warehouse-line')return !!document.querySelector('[data-line="0"][data-prop="item"]')?.value&&Number(document.querySelector('[data-line="0"][data-prop="qty"]')?.value)>0;
    if(step.gate==='warehouse-planned')return warehouseOrder()?.status==='Planned';
    if(step.gate==='warehouse-open')return warehouseOrder()?.status==='Open';
    if(step.gate==='advice-selection'||step.gate==='release-selection')return !!findWarehouseProcessSelect()?.checked;
    if(step.gate==='advice-generated')return warehouseOrder()?.status==='Advised'&&warehouseAdviceRows().length>0;
    if(step.gate==='advice-released')return warehouseOrder()?.status==='Released'&&warehouseAdviceRows().length>0&&warehouseAdviceRows().every(row=>row.released);
    if(step.gate==='warehouse-picked')return ['Staged','Shipped'].includes(warehouseOrder()?.status)&&warehouseAdviceRows().length>0&&warehouseAdviceRows().every(row=>row.picked);
    if(step.gate==='shipment-open')return warehouseOrder()?.status==='Staged'&&warehouseShipment()?.status==='Open';
    if(step.gate==='shipment-confirmed')return warehouseOrder()?.status==='Shipped'&&warehouseShipment()?.status==='Confirmed';
    return !step.gate;
  }
  function handleActualAction(event){if(!current)return;const step=flows[current.flowId].steps[current.index];if(!step.advanceOn||!event.target.closest(step.advanceOn)||!canAdvance(step))return;if(event.target.closest('[data-ws-action="continue-finalize"]'))document.querySelector('#wsAuditReport[open]')?.close();current.index=Math.min(current.index+1,flows[current.flowId].steps.length-1);requestAnimationFrame(paint);}
  function targetFor(step) {
    const target=typeof step.target==='function'?step.target():(step.target.startsWith('#page-')?document.querySelector(step.target):document.querySelector('#page-'+step.route+' '+step.target));
    return target&&target.isConnected&&!target.closest('[hidden]')?target:null;
  }
  function ensureCoach() {
    if(coach)return;
    coach=document.createElement('section');coach.className='ln-tutorial-coach';coach.setAttribute('aria-label','Guided practice');coach.setAttribute('aria-live','polite');
    coach.innerHTML='<div class="ln-tutorial-progress"><span></span></div><header class="ln-tutorial-head"><strong></strong><span class="ln-tutorial-count"></span></header><div class="ln-tutorial-body"><h2></h2><p dir="rtl" lang="ar"></p></div><footer class="ln-tutorial-foot"><button class="btn" type="button" data-ln-tutorial-action="exit">إنهاء المرشد</button><div class="ln-tutorial-actions"><button class="btn" type="button" data-ln-tutorial-action="back">السابق</button><button class="btn primary" type="button" data-ln-tutorial-action="next">التالي</button></div></footer>';
    document.body.append(coach);
    pointer=document.createElement('div');pointer.className='ln-tutorial-pointer';pointer.textContent='الخطوة هنا';pointer.hidden=true;pointer.setAttribute('aria-hidden','true');document.body.append(pointer);
    coach.addEventListener('click',event=>{const action=event.target.closest('[data-ln-tutorial-action]')?.dataset.lnTutorialAction;if(action==='back')back();if(action==='next')next();if(action==='exit')exit();});
  }
  function paint() {
    document.querySelectorAll('.ln-tutorial-target').forEach(element=>element.classList.remove('ln-tutorial-target'));
    if(!current){if(coach)coach.hidden=true;if(pointer)pointer.hidden=true;document.body.classList.remove('ln-tutorial-active');return;}
    ensureCoach();coach.hidden=false;document.body.classList.add('ln-tutorial-active');
    const step=flows[current.flowId].steps[current.index];
    if(workspace.active()!==step.route)workspace.go(step.route);
    const target=targetFor(step);
    if(target){target.classList.add('ln-tutorial-target');target.scrollIntoView({block:'center',inline:'nearest',behavior:'smooth'});requestAnimationFrame(()=>placePointer(target));}else if(pointer)pointer.hidden=true;
    coach.querySelector('.ln-tutorial-head strong').textContent=flows[current.flowId].title;
    coach.querySelector('.ln-tutorial-count').textContent=`${current.index+1} / ${flows[current.flowId].steps.length}`;
    coach.querySelector('.ln-tutorial-body h2').textContent=step.title;
    const text=step.text+(target?'':' افتح الشاشة المطلوبة من القائمة الجانبية؛ المرشد هيحدث تركيزه أول ما توصل لها.');
    coach.querySelector('.ln-tutorial-body p').textContent=text;
    coach.querySelector('.ln-tutorial-actions [data-ln-tutorial-action="back"]').disabled=current.index===0;
    const nextButton=coach.querySelector('[data-ln-tutorial-action="next"]');
    const allowed=canAdvance(step);nextButton.disabled=!allowed;
    nextButton.title=allowed?'':'نفّذ الإجراء المطلوب في الشاشة أولاً.';
    nextButton.textContent=current.index===flows[current.flowId].steps.length-1?'إنهاء':'التالي';
    coach.querySelector('.ln-tutorial-progress span').style.width=((current.index+1)/flows[current.flowId].steps.length*100)+'%';
    if(!target)coach.dataset.targetMissing='true';else delete coach.dataset.targetMissing;
    if(target)placeCoach(target);
  }
  function placePointer(target){if(!pointer||!current||!target.isConnected)return;const rect=target.getBoundingClientRect();const width=pointer.offsetWidth||110;const left=Math.max(8,Math.min(window.innerWidth-width-8,rect.left+Math.max(0,(rect.width-width)/2)));const above=rect.top>34;pointer.style.left=left+'px';pointer.style.top=(above?rect.top-30:rect.bottom+8)+'px';pointer.classList.toggle('ln-pointer-below',!above);pointer.hidden=false;}
  function placeCoach(target){if(!coach||coach.hidden)return;const r=target.getBoundingClientRect(),h=coach.offsetHeight,w=coach.offsetWidth;const overlaps=()=>{const b=coach.getBoundingClientRect();return !(r.right<b.left||r.left>b.right||r.bottom<b.top||r.top>b.bottom);};if(overlaps()){if(r.top>window.innerHeight/2){coach.style.top='12px';coach.style.bottom='auto';}else{coach.style.top='auto';coach.style.bottom='18px';}}if(w+18>window.innerWidth)coach.style.right='8px';if(h+24>window.innerHeight){coach.style.top='auto';coach.style.bottom='8px';}}
  function start(flowId) {
    financeBaseline={...window.lnFinanceUI?.progress};
    printBaseline=window.lnPrinting.inspect();
    if(!flows[flowId])return;
    invoiceBaseline=new Set((state.invoices||[]).map(invoice=>invoice.id));receivableBaseline=new Set((state.receivables?.invoices||[]).map(invoice=>invoice.id));salesBaseline=new Set((state.workspace?.finance?.sales||[]).map(record=>record.id));billingBaseline=new Set((state.workspace?.finance?.billing||[]).map(record=>record.id));warehouseOrderBaseline=new Set((state.workspace?.warehouse?.orders||[]).map(record=>record.id));warehouseAdviceBaseline=new Set((state.workspace?.warehouse?.advice||[]).map(record=>record.id));warehouseShipmentBaseline=new Set((state.workspace?.warehouse?.shipments||[]).map(record=>record.id));invoiceCreatedId='';salesDocumentId='';billingBatchId='';warehouseOrderId='';paymentBatchId='';invoiceStarted=false;salesStarted=false;warehouseStarted=false;announcedCompletion=false;
    projectBaseline=new Set(window.lnProjects.all().map(p=>p.id));projectStartBaseline=window.lnProjects.inspect().started;
    current={flowId,index:0};paint();
  }
  function next() {
    if(!current)return;
    const steps=flows[current.flowId].steps;
    if(!canAdvance(steps[current.index]))return;
    if(current.index>=steps.length-1){finish();return;}
    current.index++;paint();
  }
  function back(){if(!current)return;current.index=Math.max(0,current.index-1);paint();}
  function exit(){current=null;document.querySelectorAll('.ln-tutorial-target').forEach(el=>el.classList.remove('ln-tutorial-target'));if(coach)coach.hidden=true;if(pointer)pointer.hidden=true;document.body.classList.remove('ln-tutorial-active');workspace.go('start');}
  function finish(){if(announcedCompletion)return;announcedCompletion=true;current=null;document.querySelectorAll('.ln-tutorial-target').forEach(el=>el.classList.remove('ln-tutorial-target'));if(coach)coach.hidden=true;if(pointer)pointer.hidden=true;document.body.classList.remove('ln-tutorial-active');workspace.go('start');if(typeof showToast==='function')showToast('اكتملت خطوات التدريب. تقدر تختار عملية أخرى.');}
  function inspect(){return current?{flowId:current.flowId,stepIndex:current.index,stepCount:flows[current.flowId].steps.length,route:flows[current.flowId].steps[current.index].route,target:typeof flows[current.flowId].steps[current.index].target==='string'?flows[current.flowId].steps[current.index].target:'dynamic',title:flows[current.flowId].steps[current.index].title,canAdvance:canAdvance(flows[current.flowId].steps[current.index]),completed:false}:{flowId:null,stepIndex:-1,stepCount:0,route:workspace.active(),target:null,title:'',canAdvance:false,completed:announcedCompletion};}

  workspace.register('start','Guided Practice','Training workspace',startPage);
  window.lnTutorial={start,next,back,exit,inspect};
  document.addEventListener('click',event=>{const button=event.target.closest('[data-ln-tutorial-flow]');if(button)start(button.dataset.lnTutorialFlow);if(current&&event.target.closest('#newInvoice'))invoiceStarted=true;if(current&&workspace.active()==='sales'&&event.target.closest('[data-ws-action="new"]'))salesStarted=true;if(current&&workspace.active()==='warehouse-orders'&&event.target.closest('[data-ws-action="new"]'))warehouseStarted=true;handleActualAction(event);});
  document.addEventListener('workspace:page',event=>{if(event.detail==='batch-bank'&&current&&['purchase-po','purchase-cost','customer-receipt'].includes(current.flowId))paymentBatchId=document.querySelector('#wsBankBatch')?.value||paymentBatchId;if(current)requestAnimationFrame(paint);});
  document.addEventListener('click',event=>{if(current&&event.target.closest('#wsOpenType'))paymentBatchId=document.querySelector('#wsBankBatch')?.value||'';});
  document.addEventListener('click',()=>{if(current)requestAnimationFrame(()=>{if(current)paint();});});
  window.addEventListener('scroll',()=>{if(!current||!pointer)return;const step=flows[current.flowId].steps[current.index];const target=targetFor(step);if(target){placePointer(target);placeCoach(target);}},{passive:true});
  document.addEventListener('change',()=>{if(current&&coach&&!coach.hidden)requestAnimationFrame(()=>{if(current)paint();});});
  document.addEventListener('input',()=>{if(current&&coach&&!coach.hidden)requestAnimationFrame(()=>{if(!current)return;const step=flows[current.flowId].steps[current.index];const button=coach.querySelector('[data-ln-tutorial-action="next"]');if(button)button.disabled=!canAdvance(step);});},{passive:true});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&current)exit();});
  workspace.go('start');
})();
