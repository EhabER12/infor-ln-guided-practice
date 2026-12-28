'use strict';

const workspace = (() => {
  const originalSwitch = switchTab;
  const pages = new Map();
  const legacyPages = ['invoice', 'bank', 'inquiry'];
  const body = document.body;
  const main = document.querySelector('main.main');
  const tabs = document.querySelector('.tabs');
  let active = 'invoice';

  const navigationIcons = {
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
    project: '<path d="M3 19V4h7l2 3h8v6M3 19h9"/><circle cx="17" cy="17" r="4"/><path d="M17 14v3l2 1"/>',
    warehouse: '<path d="M3 4h8v11H3zM11 10h5l3 5v4h-5M21 3v16h-2M3 9h8"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="18" r="2"/>',
    financials: '<path d="M2 6h20v12H2zM2 10a4 4 0 0 0 4-4M18 6a4 4 0 0 0 4 4M2 14a4 4 0 0 1 4 4M18 18a4 4 0 0 1 4-4"/><circle cx="12" cy="12" r="3"/>',
    invoicing: '<path d="M4 3h16v18H4zM8 11l3 3 6-7"/>',
    practice: '<path d="M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3zM12 6v15M6 8h3M6 12h3M15 8h3M15 12h3"/>',
    assistant: '<path d="M4 4h16v13H9l-5 4zM8 9h8M8 13h5"/>',
    printing: '<path d="M7 8V3h10v5M6 17H3V9h18v8h-3M7 14h10v7H7zM17 11h1"/>',
    session: '<path d="M10 5H4v15h15v-6M13 4h7v7M10 14 20 4"/>'
  };
  function navigationIcon(name) {
    return `<svg class="ws-nav-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${navigationIcons[name] || navigationIcons.session}</svg>`;
  }

  const header = document.querySelector('.app-bar');
  const menuToggle = document.createElement('button');
  menuToggle.type = 'button';
  menuToggle.className = 'ws-menu-toggle';
  menuToggle.title = 'Collapse navigation';
  menuToggle.setAttribute('aria-label', 'Collapse navigation');
  menuToggle.setAttribute('aria-controls', 'ws-navigation');
  menuToggle.innerHTML = navigationIcon('menu');
  tabs.before(menuToggle);
  tabs.setAttribute('aria-label', 'Open work tabs');
  tabs.querySelectorAll('.step').forEach(item => item.remove());
  $('tab-bank').textContent = 'Bank Transactions';
  $('tab-bank').hidden = true;

  const navigation = document.createElement('aside');
  navigation.className = 'ws-navigation';
  navigation.id = 'ws-navigation';
  navigation.setAttribute('aria-label', 'ERP modules');
  navigation.innerHTML = `
    <div class="ws-nav-heading"><span>Navigation</span></div>
    <label class="ws-search">${navigationIcon('search')}<input type="search" placeholder="Find a session" aria-label="Find a session"></label>
    <div class="ws-nav-groups">
      <div class="ws-training-shortcuts" aria-label="Training shortcuts">
      <div class="ws-nav-items ws-nav-start"><button type="button" data-ws-nav="start">Guided Practice</button></div>
      <div class="ws-nav-items"><button type="button" data-ws-nav="assistant">مساعد Infor · Training assistant</button></div>
      <div class="ws-nav-items"><button type="button" data-ws-nav="printing">Print Documents</button></div>
      </div>
      <details open><summary>Project</summary><div class="ws-nav-items"><button type="button" data-ws-nav="projects">Project Definition</button></div></details>
      <details><summary><span class="ws-nav-icon">▤</span>Warehousing</summary>
        <div class="ws-nav-items">
          <button type="button" data-ws-nav="warehouse-dashboard">Manager Dashboard</button>
          <details class="ws-nav-branch" open><summary>Orders</summary>
            <button type="button" data-ws-nav="warehouse-orders">Warehousing Orders</button>
          </details>
          <details class="ws-nav-branch" open><summary>Outbound</summary>
            <button type="button" data-ws-nav="warehouse-outbound-lines">Outbound Line Status Overview</button>
            <button type="button" data-ws-nav="warehouse-generate-advice">Generate Outbound Advice</button>
            <button type="button" data-ws-nav="warehouse-advice">Outbound Advice</button>
            <button type="button" data-ws-nav="warehouse-release-advice">Release Outbound Advice</button>
            <button type="button" data-ws-nav="shipments">Shipments</button>
          </details>
          <details class="ws-nav-branch"><summary>Inbound</summary>
            <button type="button" data-ws-nav="warehouse-inbound-lines">Inbound Order Lines</button>
            <button type="button" data-ws-nav="receipts">Warehouse Receipts</button>
          </details>
          <button type="button" data-ws-nav="inventory">Inventory 360</button>
          <button type="button" data-ws-nav="custody">Employee Custody</button>
        </div>
      </details>
      <details open><summary><span class="ws-nav-icon">▧</span>Financials</summary>
        <div class="ws-nav-items">
          <details class="ws-nav-branch" open><summary>General Ledger</summary>
<button type="button" data-ws-nav="finance-types">Transaction Types</button>
<button type="button" data-ws-nav="finance-defaults">Transaction Entry Defaults</button>
<button type="button" data-ws-nav="finance-accounts">Chart of Accounts / Profile</button>
<button type="button" data-ws-nav="finance-mapping">Mapping Scheme</button>
<button type="button" data-ws-nav="finance-integrations">Integration Transactions</button>
<button type="button" data-ws-nav="finance-ledger">General Ledger / Audit</button>
<button type="button" data-ws-nav="finance-credits">Credit Notes</button>
            <details class="ws-nav-branch" open><summary>Journal Voucher Entry</summary>
              <button type="button" data-ws-nav="transactions">Transactions</button>
              <button type="button" data-ws-nav="batch-bank">Bank Transactions</button>
            </details>
            <details class="ws-nav-branch" open><summary>Finalization</summary>
              <button type="button" data-ws-nav="finalization">Finalization Run Number</button>
            </details>
          </details>
          <details class="ws-nav-branch" open><summary>Accounts Payable</summary>
            <button type="button" data-ws-nav="invoice">Purchase Invoice Entry</button>
            <button type="button" data-ws-nav="ap-inquiry">Invoice-from Open Entries</button>
            <button type="button" data-ws-nav="inquiry">Invoice Inquiry</button>
            <button type="button" data-ws-nav="finalization">Finalization Run Number</button>
          </details>
          <details class="ws-nav-branch"><summary>Accounts Receivable</summary>
            <button type="button" data-ws-nav="ar-inquiry">Invoice-to Open Entries</button>
          </details>
        </div>
      </details>
      <details open><summary><span class="ws-nav-icon">▧</span>Invoicing</summary>
        <div class="ws-nav-items">
          <button type="button" data-ws-nav="invoicing">Invoicing 360</button>
          <button type="button" data-ws-nav="sales">Manual Sales Invoices</button>
          <button type="button" data-ws-nav="billing">Invoicing Batches</button>
        </div>
      </details>
    </div>
    <p class="ws-nav-no-results" role="status" hidden>No matching sessions</p>
    <footer class="ws-nav-footer"><div><span class="ws-connected"></span>Practice company · 2000 · SAR</div></footer>`;
  header.after(navigation);
  navigation.querySelector('.ws-nav-footer').append($('resetData'));
  navigation.querySelector('.ws-nav-footer').insertBefore($('storageStatus'),$('resetData'));
  header.remove();

  navigation.querySelectorAll('.ws-nav-groups > details').forEach(group => {
    const summary = group.querySelector(':scope > summary');
    const label = summary.textContent.replace(/[▤▧]/g, '').trim();
    const key = {Project:'project', Warehousing:'warehouse', Financials:'financials', Invoicing:'invoicing'}[label];
    group.dataset.wsModule = key;
    summary.innerHTML = navigationIcon(key) + `<span class="ws-nav-label">${escapeHtml(label)}</span>`;
    summary.setAttribute('aria-label', label);
    summary.title = label;
  });
  navigation.querySelectorAll('[data-ws-nav]').forEach(button => {
    const label = button.textContent.trim();
    const key = {start:'practice', assistant:'assistant', printing:'printing'}[button.dataset.wsNav] || 'session';
    button.innerHTML = navigationIcon(key) + `<span class="ws-nav-label">${escapeHtml(label)}</span>`;
    button.title = label;
  });

  const desktopNavigation = window.matchMedia('(min-width:901px)');
  function updateMenuToggle() {
    const opened = desktopNavigation.matches ? !body.classList.contains('ws-nav-collapsed') : navigation.classList.contains('ws-visible');
    menuToggle.setAttribute('aria-expanded', String(opened));
    menuToggle.setAttribute('aria-label', opened ? 'Collapse navigation' : 'Expand navigation');
    menuToggle.title = opened ? 'Collapse navigation' : 'Expand navigation';
  }
  desktopNavigation.addEventListener('change', updateMenuToggle);
  updateMenuToggle();

  function updateNavigation() {
    navigation.querySelectorAll('[data-ws-nav]').forEach(button => {
      const current = button.dataset.wsNav === active;
      button.classList.toggle('ws-active', current);
      if (current) {
        button.setAttribute('aria-current', 'page');
        for (let group = button.closest('details'); group; group = group.parentElement.closest('details')) {
          group.open = true;
        }
      } else button.removeAttribute('aria-current');
    });
  }

  function go(id) {
    if(id==='bank'){if(window.lnWorkflow)return window.lnWorkflow.browseBank();return;}
    if (!legacyPages.includes(id) && !pages.has(id)) return;
    active = id;
    for (const page of pages.values()) page.container.hidden = true;
    if (legacyPages.includes(id)) {
      originalSwitch(id);
    } else {
      for (const legacy of legacyPages) $('page-' + legacy).hidden = true;
      const page = pages.get(id);
      page.container.hidden = false;
      page.tab.hidden = false;
      tabs.querySelectorAll('[data-tab]').forEach(button =>
        button.setAttribute('aria-selected', String(button.dataset.tab === id)));
      page.render(page.container);
      window.scrollTo({top: 0, behavior: 'instant'});
      page.tab.scrollIntoView({block: 'nearest', inline: 'nearest'});
    }
    decorate($('page-' + id));
    updateNavigation();
    navigation.classList.remove('ws-visible');
    updateMenuToggle();
    document.dispatchEvent(new CustomEvent('workspace:page', {detail: id}));
  }
  switchTab = go;

  navigation.addEventListener('click', event => {
    const module = event.target.closest('[data-ws-module] > summary');
    if (module && desktopNavigation.matches && body.classList.contains('ws-nav-collapsed')) {
      event.preventDefault();
      body.classList.remove('ws-nav-collapsed');
      module.parentElement.open = true;
      updateMenuToggle();
    }
    const button = event.target.closest('[data-ws-nav]');
    if (button) go(button.dataset.wsNav);
  });
  let searchExpansion;
  let searchActive;
  navigation.querySelector('.ws-search input').addEventListener('input', event => {
    const query = event.target.value.trim().toLowerCase();
    const groups = [...navigation.querySelectorAll('details')];
    if (query && !searchExpansion) {
      searchExpansion = new Map(groups.map(group => [group, group.open]));
      searchActive = active;
    }
    let matches = 0;
    const legacySessions = {invoice:'tfacp2600m000', inquiry:'tfacp2600m100 tfacp2560m000', bank:'tfcmg2500m000'};
    navigation.querySelectorAll('[data-ws-nav]').forEach(button => {
      const id = button.dataset.wsNav;
      const page = pages.get(id);
      const visible = !query || `${button.textContent} ${page?.session || legacySessions[id] || ''}`.toLowerCase().includes(query);
      button.hidden = !visible;
      matches += Number(visible);
    });
    groups.forEach(group => {
      const visible = [...group.querySelectorAll('[data-ws-nav]')].some(button => !button.hidden);
      group.hidden = !visible;
      if (query && visible) group.open = true;
      else if (!query && searchExpansion?.has(group)) group.open = searchExpansion.get(group);
    });
    navigation.querySelector('.ws-training-shortcuts').hidden = ![...navigation.querySelectorAll('.ws-training-shortcuts button')].some(button => !button.hidden);
    navigation.querySelector('.ws-nav-no-results').hidden = matches > 0;
    if (!query) {
      if (searchExpansion && searchActive !== active) {
        updateNavigation();
        navigation.querySelector('[aria-current="page"]')?.scrollIntoView({block:'nearest'});
      }
      searchExpansion = undefined;
    }
  });
  menuToggle.onclick = event => {
    if (desktopNavigation.matches) body.classList.toggle('ws-nav-collapsed');
    else navigation.classList.toggle('ws-visible');
    updateMenuToggle();
  };

  // Existing actions resolve the switchTab binding dynamically. The new pages
  // are registered after the original invoice simulator and keep that API.
  function register(id, title, session, render) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.id = 'tab-' + id;
    tab.className = 'tab';
    tab.dataset.tab = id;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', 'false');
    tab.setAttribute('aria-controls', 'page-' + id);
    tab.textContent = title;
    tab.hidden = true;
    tab.onclick = () => go(id);
    tabs.append(tab);
    const container = document.createElement('section');
    container.id = 'page-' + id;
    container.className = 'ws-page';
    container.setAttribute('role', 'tabpanel');
    container.setAttribute('aria-labelledby', tab.id);
    container.hidden = true;
    main.append(container);
    pages.set(id, {title, session, render, container, tab});
  }

  function data() {
    state.workspace ||= {};
    return state.workspace;
  }

  function head(title, code, breadcrumb, actionsHtml = '') {
    return `<header class="page-head ws-head"><div class="ws-document-title">
      <div class="crumb">${escapeHtml(breadcrumb)}</div>
      <h1>${escapeHtml(title)}</h1>
      <span class="session">${escapeHtml(code)}</span></div>
      <div class="toolbar ws-toolbar">${actionsHtml}</div></header>`;
  }

  function btn(label, action, primary = false, disabled = false) {
    return `<button class="btn${primary ? ' primary' : ''}" type="button" data-ws-action="${escapeHtml(action)}"${disabled ? ' disabled' : ''}>${escapeHtml(label)}</button>`;
  }

  const icons = {
    new:'<path d="M10 3H5a1 1 0 0 0-1 1v16h15V8l-5-5h-4M14 3v5h5M10 10v7M6.5 13.5h7"/>',
    save:'<path d="M5 3h13l3 3v15H3V3h2M7 3v7h10V3M7 21v-7h10v7"/>',
    refresh:'<path d="M20 9a8 8 0 1 0 .5 5M20 3v6h-6"/>',
    find:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
    open:'<path d="M4 12h15M14 7l5 5-5 5"/>',
    check:'<path d="m4 12 5 5L20 6"/>',
    back:'<path d="M19 12H5m5-5-5 5 5 5"/>',
    print:'<path d="M7 8V3h10v5M6 17H3V9h18v8h-3M7 14h10v7H7zM17 11h1"/>',
    person:'<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2M19 5v6M16 8h6"/>',
    remove:'<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
    filter:'<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    previous:'<path d="m15 5-7 7 7 7"/>',
    next:'<path d="m9 5 7 7-7 7"/>',
    more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    guide:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2l-2 2v2M12 18h.01"/>'
  };
  function icon(name) {
    return '<svg class="ws-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>';
  }
  function iconFor(label) {
    const value=label.toLowerCase();
    if (/^\+|\bnew\b|\badd\b/.test(value)) return 'new';
    if (/save/.test(value)) return 'save';
    if (/confirm|finalize|process|release|activate|assign/.test(value)) return 'check';
    if (/print/.test(value)) return 'print';
    if (/back|^←/.test(value)) return 'back';
    if (/open|→|entry|receipt/.test(value)) return 'open';
    if (/remove|delete|void/.test(value)) return 'remove';
    return 'more';
  }
  function uiButton(label, name, handler) {
    const button=document.createElement('button');
    button.type='button';button.className='ws-tool-icon';button.title=label;
    button.setAttribute('aria-label',label);button.innerHTML=icon(name);
    button.addEventListener('click',event=>{event.stopPropagation();handler(button);});
    return button;
  }
  function addMenu(parent, label, getItems) {
    const menu=document.createElement('details');menu.className='ws-command-menu';
    const summary=document.createElement('summary');summary.textContent=label;
    const list=document.createElement('div');list.className='ws-command-list';
    menu.append(summary,list);parent.append(menu);
    menu.addEventListener('toggle',()=>{
      if(!menu.open)return;
      document.querySelectorAll('.ws-command-menu[open]').forEach(other=>{if(other!==menu)other.open=false;});
      list.replaceChildren();
      getItems().forEach(item=>{
        const button=document.createElement('button');button.type='button';
        button.textContent=item.label;button.disabled=!!item.disabled;
        button.addEventListener('click',event=>{event.stopPropagation();menu.open=false;item.run();});
        list.append(button);
      });
    });
  }
  function toggleGuides(container) {
    const guides=container.querySelectorAll('.ws-help-disclosure');
    const show=Array.from(guides).some(element=>!element.open);
    guides.forEach(element=>element.open=show);
  }
  function toggleFilters(container) {
    const filters=container.querySelectorAll('.ws-filter-row, .ws-legacy-filter');
    const show=Array.from(filters).some(element=>element.hidden);
    filters.forEach(element=>{
      element.hidden=!show;
      if(!show)element.querySelectorAll('input').forEach(input=>{
        input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));
      });
    });
    if(show)filters[0]?.querySelector('input')?.focus();
  }
  function decorateTable(container, table) {
    if (table.dataset.wsEnhanced || table.classList.contains('ws-type-table')) return;
    table.dataset.wsEnhanced='true';
    const header=table.tHead?.rows[0];
    if(!header||!table.tBodies.length)return;
    const rows=Array.from(table.tBodies[0].rows);
    const editable=rows.some(row=>row.querySelector('input:not([type=checkbox]),select,textarea'));
    const records=rows.filter(row=>!row.querySelector('.ws-empty,.empty')&&!row.cells[0]?.hasAttribute('colspan'));
    const panel=table.closest('.ws-panel');
    const panelHeading=panel?.querySelector('.ws-panel-title');
    const panelTitle=panelHeading?.querySelector('span')?.textContent||'';
    if(editable||!records.length||table.tHead.rows.length!==1) {
      if(/\bLines\b/.test(panelTitle)) {
        const tools=document.createElement('div');tools.className='ws-grid-tools ws-line-tools';
        const localNew=panelHeading?.querySelector('[data-ws-action="add-line"],[data-ws-action="line"]');
        const globalNew=container.querySelector('.page-head [data-ws-action="new-line"]');
        const add=localNew||globalNew;
        if(add) {
          const control=uiButton('New line','new',()=>add.click());control.disabled=add.disabled;
          tools.append(control);
        }
        if(globalNew) {
          const save=container.querySelector('.page-head [data-ws-action="add"]');
          if(save) {
            const control=uiButton('Save line','save',()=>save.click());control.disabled=save.disabled;
            tools.append(control);
          }
        }
        const count=document.createElement('span');count.className='ws-grid-count';count.textContent=records.length+' lines';tools.append(count);
        table.parentElement.before(tools);
      }
      return;
    }
    const tools=document.createElement('div');
    tools.className='ws-grid-tools';
    const filterRow=document.createElement('tr');
    filterRow.className='ws-filter-row';filterRow.hidden=true;
    const columns=Array.from(header.cells);
    columns.forEach((column,index)=>{
      const cell=document.createElement('th');
      if(column.textContent.trim()) {
        const input=document.createElement('input');input.type='search';
        input.placeholder='Filter';input.setAttribute('aria-label','Filter '+column.textContent.trim());
        input.dataset.column=index;cell.append(input);
      }
      filterRow.append(cell);
    });
    const selectHead=document.createElement('th');selectHead.className='ws-select-cell';
    selectHead.setAttribute('aria-label','Select row');
    header.prepend(selectHead);filterRow.prepend(document.createElement('th'));
    table.tHead.append(filterRow);
    let selection=null;
    const selectedLabel=document.createElement('span');selectedLabel.className='ws-grid-count';
    selectedLabel.textContent=records.length+' records';
    const targetButton=row=>Array.from(row.querySelectorAll('button:not(:disabled)')).find(button=>
      button.matches('[data-select-order],[data-select-shipment],[data-select-receipt]') || /open|receipt|detail|choose|select/i.test(button.textContent));
    const canOpen=row=>!!targetButton(row)||Array.from(row.attributes).some(attribute=>attribute.name.startsWith('data-'));
    const opener=uiButton('Open selected record','open',()=>{
      if(!selection)return;
      const action=targetButton(selection);
      if(action)action.click();else selection.click();
    });opener.disabled=true;
    const choose=row=>{
      selection=selection===row?null:row;
      records.forEach(record=>{
        const selected=record===selection;
        record.classList.toggle('ws-row-selected',selected);
        record.querySelector('.ws-row-select').checked=selected;
      });
      opener.disabled=!selection||!canOpen(selection);
      selectedLabel.textContent=selection?'1 selected':records.filter(record=>!record.hidden).length+' records';
    };
    records.forEach(row=>{
      const cell=document.createElement('td');cell.className='ws-select-cell';
      const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.className='ws-row-select';
      checkbox.setAttribute('aria-label','Select record '+row.cells[0].textContent.trim());
      checkbox.addEventListener('click',event=>{event.stopPropagation();choose(row);});
      cell.append(checkbox);row.prepend(cell);
    });
    function filter() {
      const tests=Array.from(filterRow.querySelectorAll('input')).map(input=>[Number(input.dataset.column)+1,input.value.trim().toLowerCase()]);
      records.forEach(row=>row.hidden=tests.some(([index,query])=>query&&!row.cells[index]?.textContent.toLowerCase().includes(query)));
      if(selection?.hidden)choose(selection);
      selectedLabel.textContent=records.filter(record=>!record.hidden).length+' records';
    }
    filterRow.addEventListener('input',filter);
    tools.append(uiButton('Find and filter records','find',()=>{
      filterRow.hidden=!filterRow.hidden;
      if(!filterRow.hidden)filterRow.querySelector('input')?.focus();
      else {filterRow.querySelectorAll('input').forEach(input=>input.value='');filter();}
    }),opener,selectedLabel);
    table.parentElement.before(tools);
  }
  function decorate(container) {
    if(!container)return;
    container.querySelectorAll('.ws-help').forEach(guide=>{
      if(guide.closest('.ws-help-disclosure'))return;
      const details=document.createElement('details');details.className='ws-help-disclosure';
      const summary=document.createElement('summary');summary.textContent='Field help · شرح الخطوات';
      guide.before(details);details.append(summary,guide);
    });
    // Generated workspace tables are stable until the next render. The old
    // invoice simulator updates its existing tables independently.
    container.querySelectorAll('.ws-table').forEach(table=>decorateTable(container,table));
    const header=container.querySelector('.page-head');
    if(!header||header.querySelector('.ws-command-bar'))return;
    const toolbar=header.querySelector('.toolbar');
    if(!toolbar)return;
    const operationButtons=Array.from(toolbar.querySelectorAll('button'));
    const bar=document.createElement('div');bar.className='ws-command-bar';
    const mainActions=document.createElement('div');mainActions.className='ws-core-actions';
    operationButtons.forEach(button=>{
      const label=button.textContent.trim();
      button.title=button.title||label;button.setAttribute('aria-label',label);
      button.classList.add('ws-toolbar-action');
      const symbol=iconFor(label);
      button.insertAdjacentHTML('afterbegin',icon(symbol));
      if(symbol==='new'||symbol==='save'||symbol==='back')button.classList.add('ws-icon-only');
      mainActions.append(button);
    });
    toolbar.append(bar);bar.append(mainActions);
    const utility=document.createElement('div');utility.className='ws-utility-actions';
    utility.append(
      uiButton('Refresh saved records','refresh',()=>refreshPage()),
      uiButton('Find records','find',()=>{
        const filters=container.querySelectorAll('.ws-filter-row');
        if(filters.length)toggleFilters(container);
        else container.querySelector('input[type=search]')?.focus();
      })
    );
    if(!container.querySelector('.ws-filter-row,input[type=search]'))utility.lastElementChild.disabled=true;
    bar.append(utility);
    const menus=document.createElement('div');menus.className='ws-command-menus';bar.append(menus);
    addMenu(menus,'Views',()=>[
      {label:'Show / hide field help',run:()=>toggleGuides(container),disabled:!container.querySelector('.ws-help-disclosure')},
      {label:'Show / hide filters',run:()=>toggleFilters(container),disabled:!container.querySelector('.ws-filter-row')},
      {label:'Go to lines or records',run:()=>container.querySelector('.ws-table-wrap,.table-wrap')?.scrollIntoView({block:'nearest'}),disabled:!container.querySelector('.ws-table-wrap,.table-wrap')},
      {label:'Compact / comfortable rows',run:()=>container.classList.toggle('ws-comfortable')}
    ]);
    const referencePages={
      transactions:['batch-bank','ap-inquiry','ar-inquiry','inquiry'], 'batch-bank':['transactions','ap-inquiry','ar-inquiry'],
      sales:['billing','ar-inquiry','invoicing'],billing:['sales','ar-inquiry','invoicing'],invoicing:['sales','billing','ar-inquiry'],
      'ap-inquiry':['invoice','batch-bank','transactions','inquiry'], 'ar-inquiry':['sales','batch-bank','transactions'],invoice:['transactions','ap-inquiry','inquiry'],bank:['transactions','invoice','inquiry','ar-inquiry'],inquiry:['invoice','ap-inquiry','transactions'],
      'warehouse-dashboard':['warehouse-orders','warehouse-outbound-lines','warehouse-inbound-lines','inventory'],
      'warehouse-orders':['warehouse-generate-advice','warehouse-advice','warehouse-release-advice','warehouse-outbound-lines','warehouse-inbound-lines','shipments','receipts','inventory','custody'],
      'warehouse-generate-advice':['warehouse-orders','warehouse-advice','warehouse-release-advice','inventory'],
      'warehouse-release-advice':['warehouse-orders','warehouse-advice','shipments','inventory'],
      'warehouse-advice':['warehouse-orders','warehouse-generate-advice','warehouse-release-advice','inventory'],
      'warehouse-outbound-lines':['warehouse-orders','shipments','inventory'], 'warehouse-inbound-lines':['warehouse-orders','receipts','inventory'],
      shipments:['warehouse-orders','warehouse-outbound-lines','receipts','inventory'],receipts:['warehouse-orders','warehouse-inbound-lines','shipments','inventory'],
      inventory:['warehouse-orders','shipments','receipts','custody'],custody:['warehouse-orders','inventory']
    };
    addMenu(menus,'References',()=> [
      ...(active==='invoicing'?[{label:'Create Manual Sales Invoice',run:()=>operationButtons.find(button=>button.dataset.wsAction==='new-manual')?.click()}]:[]),
      ...(referencePages[active]||[]).filter(id=>pages.has(id)||legacyPages.includes(id)).map(id=>({
      label:pages.get(id)?.title||$('tab-'+id)?.textContent||id,run:()=>go(id)}))]);
    addMenu(menus,'Actions',()=>{
      const buttons=[...operationButtons,...container.querySelectorAll('.ws-panel-title button, .panel-title button, .ws-grid-tools [data-ws-action]')];
      const unique=new Set();
      return buttons.filter(button=>{
        const label=button.getAttribute('aria-label')||button.textContent.trim();
        if(unique.has(label))return false;
        unique.add(label);return !!label;
      }).map(button=>({label:button.getAttribute('aria-label')||button.textContent.trim(),disabled:button.disabled,run:()=>button.click()}));
    });
    const guideButton=uiButton('Field help','guide',()=>toggleGuides(container));
    guideButton.disabled=!container.querySelector('.ws-help-disclosure');bar.append(guideButton);
  }
  function refreshPage() {
    const page=pages.get(active);
    if(page){page.render(page.container);decorate(page.container);}
    else {originalSwitch(active);decorate($('page-'+active));}
  }

  document.addEventListener('click',event=>{
    document.querySelectorAll('.ws-command-menu[open]').forEach(menu=>{if(!menu.contains(event.target))menu.open=false;});
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape')document.querySelectorAll('.ws-command-menu[open]').forEach(menu=>menu.open=false);
  });

  body.classList.add('ws-ready');
  updateNavigation();
  decorate($('page-invoice'));
  return {register, go, head, btn, data, refresh: refreshPage, save: store, active: () => active};
})();
