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

  function readAnswer(payload) {
    const validText = (value, max) => typeof value === 'string' && !!value.trim() && value.length <= max;
    const steps = payload?.steps === undefined ? [] : payload.steps;
    const notes = payload?.notes === undefined ? [] : payload.notes;
    if (!validText(payload?.answer, 6000) || !Array.isArray(steps) || steps.length > 8 ||
        !steps.every(step => step && validText(step.title, 120) && validText(step.detail, 1600)) ||
        !Array.isArray(notes) || notes.length > 6 || !notes.every(note => validText(note, 1100))) {
      throw new Error('وصلت إجابة غير مكتملة من المساعد. جرّب تاني.');
    }
    return {role: 'assistant', content: payload.answer, steps: steps.map(({title, detail}) => ({title, detail})), notes: [...notes]};
  }

  function historyText(message) {
    if (message.role === 'user') return message.content.slice(0, 2000);
    const parts = [{label: '', text: message.content}, ...(message.steps || []).map((step, i) => ({label: `${i + 1}. ${step.title}\n`, text: step.detail})), ...(message.notes || []).map(note => ({label: '', text: note}))];
    const full = parts.map(part => part.label + part.text).join('\n\n');
    if (full.length <= 2000) return full;
    // Share the existing request budget across every step, retaining the final
    // actions and notes instead of losing them when a detailed answer is long.
    let available = 2000 - parts.reduce((sum, part) => sum + part.label.length, 0) - (parts.length - 1) * 2;
    const sizes = parts.map(() => 0);
    let active = parts.map((_, index) => index);
    while (available > 0 && active.length) {
      const share = Math.max(1, Math.floor(available / active.length));
      const next = [];
      for (const index of active) {
        const take = Math.min(parts[index].text.length - sizes[index], share, available);
        sizes[index] += take; available -= take;
        if (sizes[index] < parts[index].text.length) next.push(index);
      }
      active = next;
    }
    return parts.map((part, index) => part.label + part.text.slice(0, sizes[index])).join('\n\n');
  }

  function messageRow(message) {
    const article = make('article', 'ln-assistant-message ' + message.role);
    article.append(make('div', 'ln-assistant-author', message.role === 'user' ? 'أنت' : 'مساعد Infor'));
    const content = appendText(make('p', 'ln-assistant-answer'), message.content);
    content.dir = 'rtl';
    article.append(content);
    if (message.role === 'assistant') {
      if (message.steps?.length) {
        const steps = make('ol', 'ln-assistant-steps'); steps.setAttribute('aria-label', 'خطوات العمل');
        message.steps.forEach(step => {
          const item = make('li');
          item.append(appendText(make('h3'), step.title), appendText(make('p'), step.detail));
          steps.append(item);
        });
        article.append(steps);
      }
      if (message.notes?.length) {
        const notes = make('section', 'ln-assistant-notes'); notes.append(make('h3', '', 'خلي بالك'));
        const list = make('ul');
        message.notes.forEach(note => list.append(appendText(make('li'), note)));
        notes.append(list); article.append(notes);
      }
    }
    return article;
  }

  function update() {
    if (!root) return;
    transcript.replaceChildren(...messages.map(messageRow));
    if (pendingQuestion) transcript.append(messageRow({role: 'user', content: pendingQuestion}));
    if (controller) {
      const progress = make('div', 'ln-assistant-progress', 'بجهّز لك الإجابة…');
      transcript.append(progress);
    }
    empty.hidden = messages.length > 0 || !!pendingQuestion;
    transcript.hidden = !messages.length && !pendingQuestion;
    transcript.setAttribute('aria-busy', String(!!controller));
    status.textContent = controller ? 'بجهّز لك الإجابة…' : failure ? 'الطلب ما اكتملش' : messages.length ? 'تقدر تسأل عن أي خطوة في الإجابة' : 'ابدأ بسؤال عن خطوات العمل';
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
    const history = messages.slice(-6).map(message => ({role: message.role, content: historyText(message)}));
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
      const answer = readAnswer(payload);
      if (serial !== requestSerial) return;
      messages.push({role: 'user', content: question}, answer);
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
    container.innerHTML = workspace.head('مساعد Infor', '', '');
    container.querySelector('h1').dir = 'rtl';
    root = make('div', 'ln-assistant-layout'); root.dir = 'rtl';
    const chat = make('section', 'ln-assistant-chat'); chat.setAttribute('aria-label', 'محادثة المساعد');
    const top = make('header', 'ln-assistant-chat-head');
    const heading = make('div'); heading.append(appendText(make('h2'), 'مساعد Infor'), make('p', '', 'نفهم الفواتير والمخازن والمالية خطوة بخطوة.'));
    top.append(heading, button('مسح المحادثة', 'btn', clear));
    empty = make('div', 'ln-assistant-empty');
    empty.append(make('span', 'ln-assistant-eyebrow', 'معاك في كل خطوة'), make('h3', '', 'حابب تفهم إيه النهارده؟'), make('p', '', 'قول لي أنت في أنهي شاشة وإيه اللي محتاج تفهمه، أو ابدأ بسؤال من دول.'));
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
    root.append(chat); container.append(root);
    update();
  }

  workspace.register('assistant', 'مساعد Infor', '', mount);
  const launcher = button('مساعد Infor', 'ln-assistant-launcher', () => workspace.go('assistant'));
  launcher.setAttribute('aria-label', 'فتح مساعد Infor التدريبي');
  document.body.append(launcher);
  document.addEventListener('workspace:page', event => {
    if (event.detail !== 'assistant') pageContext = String(event.detail);
    launcher.hidden = event.detail === 'assistant';
  });
})();
