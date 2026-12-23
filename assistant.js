'use strict';

/* Read-only training conversation. Kept only in this browser session's memory. */
(() => {
  const endpoint = 'https://infor-assistant-api.ehabrashedmassoud.workers.dev/chat';
  const messages = [];
  let pageContext = workspace.active();
  let root, input, transcript, status, send, stop, errorBox, counter, empty;
  let controller = null, requestSerial = 0, pendingQuestion = '', failure = '';
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, className, action) => {
    const node = make('button', className, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  // Keep English session terms together without interpreting any answer markup.
  function appendText(node, text) {
    const english = /[A-Za-z][A-Za-z0-9]*(?:[ \t]+[A-Za-z0-9]+)*/g;
    let cursor = 0;
    for (const match of text.matchAll(english)) {
      node.append(document.createTextNode(text.slice(cursor, match.index)));
      const term = make('bdi', '', match[0]); term.dir = 'ltr'; node.append(term);
      cursor = match.index + match[0].length;
    }
    node.append(document.createTextNode(text.slice(cursor)));
    return node;
  }
  const starters = [
    ['الفواتير', 'ما الفرق بين Cost Invoice و Invoice Related to Purchase Orders؟'],
    ['المخازن', 'متى أحتاج إلى Shipment بعد Release Outbound Advice؟'],
    ['المالية', 'ما الفرق بين Mapping و Posting في Integration Transactions؟'],
    ['توسعة تدريبية', 'كيف تعمل Employee Custody في هذا المحاكي؟']
  ];
  const errorMessages = {
    CONFIG_MISSING: 'خدمة المساعد لم تُجهّز بعد. حاول لاحقًا.',
    RATE_LIMITED: 'طلبات كثيرة خلال وقت قصير. انتظر قليلًا ثم أعد المحاولة.',
    DAILY_LIMIT: 'وصلت الخدمة إلى الحد اليومي. حاول لاحقًا.',
    UPSTREAM_ERROR: 'تعذّر الحصول على إجابة من المساعد. أعد المحاولة.',
    TIMEOUT: 'استغرق الطلب وقتًا طويلًا. أعد المحاولة.',
    INVALID_REQUEST: 'تعذّر قبول السؤال. راجع النص وحاول مرة أخرى.',
    ORIGIN_DENIED: 'الخدمة لا تسمح بالاتصال من عنوان هذه الصفحة حاليًا.',
    NOT_FOUND: 'مسار خدمة المساعد غير متاح حاليًا. حاول لاحقًا.',
    UNAVAILABLE: 'خدمة المساعد غير متاحة حاليًا. حاول لاحقًا.'
  };

  function citationCard(citation, index) {
    const details = make('details', 'ln-assistant-source');
    const summary = make('summary');
    const kind = citation.kind === 'training' ? 'ملاحظات المحاكي' : 'دليل PDF';
    summary.append(make('span', 'ln-assistant-source-kind', kind));
    const title = make('bdi', 'ln-assistant-source-title', '[' + (index + 1) + '] ' + (citation.title || 'مرجع'));
    title.dir = 'auto';
    summary.append(title);
    const metadata = make('span', 'ln-assistant-source-meta');
    if (citation.version) metadata.append(make('bdi', '', 'الإصدار ' + citation.version));
    if (citation.kind === 'pdf') metadata.append(make('span', '', Number.isInteger(citation.page) ? 'صفحة PDF ' + citation.page : 'صفحة PDF غير محددة'));
    if (citation.kind === 'training' && citation.section) metadata.append(make('bdi', '', citation.section));
    summary.append(metadata, make('span', 'ln-assistant-source-expand', 'عرض المقتطف'));
    details.append(summary, make('p', 'ln-assistant-excerpt', citation.excerpt || 'لا يتوفر مقتطف لهذا المرجع.'));
    return details;
  }

  function messageRow(message) {
    const article = make('article', 'ln-assistant-message ' + message.role);
    article.append(make('div', 'ln-assistant-author', message.role === 'user' ? 'أنت' : 'مساعد Infor'));
    const content = appendText(make('p', 'ln-assistant-answer'), message.content);
    content.dir = 'rtl';
    article.append(content);
    if (message.role === 'assistant') {
      const citations = message.citations || [];
      article.append(make('div', 'ln-assistant-grounding' + (message.grounded && citations.length ? '' : ' unsupported'), message.grounded && citations.length ? 'المراجع المستخدمة في الإجابة' : 'لا يوجد مصدر موثّق كافٍ لهذه الإجابة في المراجع الحالية.'));
      citations.forEach((citation, index) => article.append(citationCard(citation, index)));
    }
    return article;
  }

  function update() {
    if (!root) return;
    transcript.replaceChildren(...messages.map(messageRow));
    if (pendingQuestion) transcript.append(messageRow({role: 'user', content: pendingQuestion}));
    if (controller) {
      const progress = make('div', 'ln-assistant-progress', 'جارٍ مراجعة المراجع وإعداد الإجابة…');
      transcript.append(progress);
    }
    empty.hidden = messages.length > 0 || !!pendingQuestion;
    transcript.hidden = !messages.length && !pendingQuestion;
    transcript.setAttribute('aria-busy', String(!!controller));
    status.textContent = controller ? 'جارٍ إعداد الإجابة…' : failure ? 'لم يكتمل الطلب' : messages.length ? 'المحادثة محفوظة لهذه الجلسة فقط' : 'ابدأ بسؤال عن خطوات العمل';
    errorBox.replaceChildren();
    errorBox.hidden = !failure;
    if (failure) errorBox.append(make('span', '', failure + ' سؤالك ما زال قابلًا للتعديل أدناه.'), button('إعادة المحاولة', 'btn', submit));
    stop.hidden = !controller;
    send.disabled = !!controller || !input.value.trim();
    counter.textContent = input.value.length + ' / 2000';
    if (messages.length || pendingQuestion) transcript.scrollTop = transcript.scrollHeight;
  }

  async function submit() {
    const question = input.value.trim();
    if (controller || !question) return;
    if (question.length > 2000) { failure = 'الحد الأقصى للسؤال 2000 حرف.'; update(); return; }
    const history = messages.slice(-6).map(({role, content}) => ({role, content: content.slice(0, 2000)}));
    const serial = ++requestSerial;
    const currentController = new AbortController();
    controller = currentController;
    pendingQuestion = question;
    failure = '';
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; currentController.abort(); }, 60000);
    update();
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: {'Content-Type': 'application/json'}, signal: currentController.signal,
        body: JSON.stringify({message: question, history, page: pageContext})
      });
      let payload;
      try { payload = await response.json(); }
      catch (_) { throw new Error('تعذّر قراءة استجابة الخدمة. قد لا تكون الخدمة متاحة بعد. أعد المحاولة لاحقًا.'); }
      if (!response.ok) throw new Error(errorMessages[payload?.error?.code] || 'تعذّر الاتصال بخدمة المساعد. أعد المحاولة لاحقًا.');
      if (!payload || typeof payload.answer !== 'string' || !payload.answer.trim() || typeof payload.grounded !== 'boolean' || !Array.isArray(payload.citations)) throw new Error('وصلت استجابة غير مكتملة من المساعد. أعد المحاولة.');
      if (serial !== requestSerial) return;
      const citations = payload.citations.filter(item => item && typeof item === 'object').map(item => ({
        title: typeof item.title === 'string' ? item.title : '', version: typeof item.version === 'string' ? item.version : '',
        page: Number.isInteger(item.page) && item.page > 0 ? item.page : null,
        section: typeof item.section === 'string' ? item.section : '', kind: item.kind === 'training' ? 'training' : 'pdf',
        excerpt: typeof item.excerpt === 'string' ? item.excerpt : ''
      }));
      messages.push({role: 'user', content: question}, {role: 'assistant', content: payload.answer, grounded: payload.grounded, citations});
      if (input.value.trim() === question) input.value = '';
    } catch (error) {
      if (serial !== requestSerial) return;
      failure = currentController.signal.aborted ? (timedOut ? errorMessages.TIMEOUT : 'تم إيقاف الطلب.') : error instanceof TypeError ? 'تعذّر الاتصال بخدمة المساعد. تحقق من اتصال الإنترنت أو حاول لاحقًا؛ قد لا تكون الخدمة متاحة بعد.' : error.message;
    } finally {
      clearTimeout(timeout);
      if (serial === requestSerial) { controller = null; pendingQuestion = ''; update(); }
    }
  }

  function clear() {
    ++requestSerial;
    controller?.abort();
    controller = null;
    messages.length = 0;
    pendingQuestion = ''; failure = ''; input.value = '';
    update(); input.focus();
  }

  function stopRequest() {
    if (!controller) return;
    ++requestSerial;
    controller.abort(); controller = null; pendingQuestion = '';
    failure = 'تم إيقاف الطلب.';
    update(); input.focus();
  }

  function mount(container) {
    if (root) return;
    container.lang = 'ar';
    container.innerHTML = workspace.head('مساعد Infor', 'Training assistant · LN 10.4.1', 'Learning / Infor assistant');
    container.querySelector('h1').dir = 'rtl';
    root = make('div', 'ln-assistant-layout'); root.dir = 'rtl';
    const chat = make('section', 'ln-assistant-chat'); chat.setAttribute('aria-label', 'محادثة المساعد');
    const top = make('header', 'ln-assistant-chat-head');
    const heading = make('div'); heading.append(make('h2', '', 'اسأل عن خطوات العمل وراجع المصدر'), make('p', '', 'إجابات تدريبية تستند إلى الأدلة المتاحة وملاحظات المحاكي.'));
    top.append(heading, button('مسح المحادثة', 'btn', clear));
    empty = make('div', 'ln-assistant-empty');
    empty.append(make('span', 'ln-assistant-eyebrow', 'ابدأ من الخطوة التي تحتاج فهمها'), make('h3', '', 'ماذا تريد أن تتعلّم اليوم؟'), make('p', '', 'اسأل سؤالًا محددًا. ستظهر المراجع وصفحات PDF أسفل الإجابة لتراجع التفاصيل بنفسك.'));
    const choices = make('div', 'ln-assistant-starters');
    starters.forEach(([label, text]) => {
      const item = button('', 'ln-assistant-starter', () => { input.value = text; update(); input.focus(); });
      item.append(make('span', '', label), appendText(make('span', 'ln-assistant-starter-text'), text), make('span', 'ln-assistant-starter-arrow', '←'));
      choices.append(item);
    });
    empty.append(choices);
    transcript = make('div', 'ln-assistant-transcript'); transcript.setAttribute('role', 'log'); transcript.setAttribute('aria-label', 'الأسئلة والإجابات'); transcript.setAttribute('aria-live', 'polite');
    const composer = make('form', 'ln-assistant-composer');
    errorBox = make('div', 'ln-assistant-error'); errorBox.setAttribute('role', 'alert');
    const label = make('label', '', 'سؤالك'); label.htmlFor = 'lnAssistantInput';
    input = make('textarea'); input.id = 'lnAssistantInput'; input.maxLength = 2000; input.rows = 3; input.placeholder = 'مثال: ما الخطوة التالية بعد Release Outbound Advice؟'; input.dir = 'rtl';
    input.addEventListener('input', () => {send.disabled = !!controller || !input.value.trim(); counter.textContent = input.value.length + ' / 2000';});
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {event.preventDefault(); submit();} });
    const controls = make('div', 'ln-assistant-compose-controls');
    const hint = make('span', '', 'Enter للإرسال · Shift + Enter لسطر جديد');
    counter = make('bdi', 'ln-assistant-count');
    send = make('button', 'btn primary', 'إرسال السؤال'); send.type = 'submit';
    stop = button('إيقاف', 'btn', stopRequest);
    controls.append(hint, counter, stop, send);
    const privacy = make('p', 'ln-assistant-privacy', 'يُرسل سؤالك إلى خدمة المساعد. لا تُدخل بيانات سرية أو بيانات فواتير حقيقية.');
    composer.append(errorBox, label, input, controls, privacy); composer.addEventListener('submit', event => {event.preventDefault(); submit();});
    status = make('p', 'ln-assistant-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    chat.append(top, empty, transcript, status, composer);
    const aside = make('aside', 'ln-assistant-sidebar');
    aside.append(make('div', 'ln-assistant-sidebar-kicker', 'نطاق المعرفة'), make('h2', '', 'المراجع الحالية'), make('p', 'ln-assistant-sidebar-intro', 'ليست كل وظائف Infor موثّقة ضمن هذه المجموعة.'));
    const list = make('ol', 'ln-assistant-library');
    [['Warehouse', 'Outbound / Shipment'], ['Financials', 'General Ledger'], ['Financials', 'Integration Mapping']].forEach(([label, title], index) => {
      const item = make('li'); const number = make('span', 'ln-assistant-book-number', String(index + 1).padStart(2, '0'));
      const text = make('div'); text.append(make('span', 'ln-assistant-library-label', label), make('bdi', '', title), make('small', '', 'Infor LN · 10.4.1'));
      item.append(number, text); list.append(item);
    });
    aside.append(list);
    const notes = make('section', 'ln-assistant-scope-note'); notes.append(make('h3', '', 'ملاحظات المحاكي'), make('p', '', 'تشمل شروحات التدريب داخل الموقع. Employee Custody توسعة تدريبية في المحاكي وليست وظيفة موثّقة في هذه الأدلة.'));
    const use = make('section', 'ln-assistant-scope-note'); use.append(make('h3', '', 'للفهم والمراجعة'), make('p', '', 'المساعد يشرح الخطوات فقط. لا ينشئ مستندات ولا ينفّذ إجراءات في جلسات التدريب.'));
    const model = make('p', 'ln-assistant-model'); model.append(make('span', '', 'نموذج المنصة'), make('bdi', '', 'Nemotron 3.5 Super VL · OpenRouter (مجاني)'));
    aside.append(notes, use, model); root.append(chat, aside); container.append(root);
    update();
  }

  workspace.register('assistant', 'مساعد Infor', 'Training assistant', mount);
  const launcher = button('مساعد Infor', 'ln-assistant-launcher', () => workspace.go('assistant'));
  launcher.setAttribute('aria-label', 'فتح مساعد Infor التدريبي');
  document.body.append(launcher);
  document.addEventListener('workspace:page', event => {
    if (event.detail !== 'assistant') pageContext = String(event.detail);
    launcher.hidden = event.detail === 'assistant';
  });
})();
