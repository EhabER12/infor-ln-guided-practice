/* Interactive warehousing practice. Inventory movements are recorded only once. */
(() => {
  'use strict';

  const warehouses = [
    { id: 'WH-MAIN', name: 'Main Warehouse' },
    { id: 'WH-SITE', name: 'Site Warehouse' },
    { id: 'WH-TOOLS', name: 'Tools & Equipment' }
  ];
  const items = [
    { id: 'DRILL-01', name: 'Electric drill', unit: 'pcs', serial: true },
    { id: 'METER-01', name: 'Laser distance meter', unit: 'pcs', serial: true },
    { id: 'HELMET-01', name: 'Safety helmet', unit: 'pcs', serial: false },
    { id: 'MARBLE-01', name: 'Marble slab', unit: 'm²', serial: false },
    { id: 'BOLT-M10', name: 'Anchor bolt M10', unit: 'pcs', serial: false }
  ];
  const employees = [
    { id: 'EMP-024', name: 'Ahmed Ali' },
    { id: 'EMP-035', name: 'Mahmoud Hassan' },
    { id: 'EMP-046', name: 'Sara Omar' }
  ];
  const projectRecords = () => window.lnProjects.all();
  const projectTargets = () => window.lnProjects.active();
  const orderTypes = [
    { id: 'issue', name: 'Project (Manual) — Issue' },
    { id: 'transfer', name: 'Transfer (Manual)' },
    { id: 'receipt', name: 'Purchase (Manual) — Receipt' },
    { id: 'custody', name: 'Employee Custody — Training' }
  ];
  const orderOrigins = { issue: 'Project (Manual)', transfer: 'Transfer (Manual)', receipt: 'Purchase (Manual)', custody: 'Project (Manual)' };
  const transactionTypes = { issue: 'Issue', transfer: 'Transfer', receipt: 'Receipt', custody: 'Issue' };
  const warehousingOrderTypes = { issue: 'Project Issue', transfer: 'Warehouse Transfer', receipt: 'Purchase Receipt', custody: 'Custody Issue (Training)' };
  const shipFromType = order => order.type === 'receipt' ? 'Business Partner' : 'Warehouse';
  const shipToType = order => order.type === 'issue' ? 'Project' : order.type === 'custody' ? 'Employee (Training)' : 'Warehouse';

  function initWarehouse() {
    return {
      nextOrder: 2001,
      orders: [],
      shipments: [],
      receipts: [],
      custody: [],
      movements: [],
      stocks: {
        'WH-MAIN': {
          'DRILL-01': { qty: 3, serials: ['DR-1001', 'DR-1002', 'DR-1003'] },
          'METER-01': { qty: 2, serials: ['LM-2001', 'LM-2002'] },
          'HELMET-01': { qty: 40, serials: [] },
          'MARBLE-01': { qty: 120, serials: [] },
          'BOLT-M10': { qty: 500, serials: [] }
        },
        'WH-SITE': {
          'DRILL-01': { qty: 1, serials: ['DR-1004'] },
          'HELMET-01': { qty: 12, serials: [] },
          'MARBLE-01': { qty: 25, serials: [] },
          'BOLT-M10': { qty: 90, serials: [] }
        },
        'WH-TOOLS': {
          'DRILL-01': { qty: 2, serials: ['DR-1005', 'DR-1006'] },
          'METER-01': { qty: 1, serials: ['LM-2003'] },
          'HELMET-01': { qty: 15, serials: [] }
        }
      }
    };
  }

  let lastWarehouseData = null;
  function data() {
    const root = workspace.data();
    if (!root.warehouse) root.warehouse = initWarehouse();
    if (lastWarehouseData && lastWarehouseData !== root.warehouse) resetTransient();
    lastWarehouseData = root.warehouse;
    const store=root.warehouse;
    let migrated=false;
    store.advice ||= [];
    store.nextAdviceRun ||= 1;
    for(const order of store.orders) {
      if(order.type==='receipt'||!['Advised','Released','Staged','Shipped','Received'].includes(order.status)||store.advice.some(row=>row.order===order.id))continue;
      migrated=true;
      order.lines.forEach((line,index)=>store.advice.push({id:`${order.id}-${(index+1)*10}`,order:order.id,line:(index+1)*10,run:`LEGACY-${order.id}`,warehouse:order.from,destination:order.to,item:line.item,qty:line.qty,serial:line.serial||'',released:order.status!=='Advised',releasedDate:'',picked:['Staged','Shipped','Received'].includes(order.status),legacy:true}));
    }
    if(migrated)workspace.save();
    return root.warehouse;
  }

  const esc = escapeHtml;
  const amount = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 3 });
  const round = value => Math.round(value * 1000) / 1000;
  const findItem = id => items.find(item => item.id === id);
  const showName = (collection, id) => collection.find(entry => entry.id === id)?.name || id || '—';
  const readStock = (warehouse, item) => data().stocks[warehouse]?.[item] || { qty: 0, serials: [] };
  const reservedStatuses = ['Advised', 'Released', 'Staged'];
  const completedStatuses = ['Shipped', 'Received'];
  const statusClass = state => completedStatuses.includes(state) || ['Confirmed', 'Returned', 'Assigned'].includes(state) ? 'success' : state === 'Planned' ? 'planned' : 'active';
  const badge = state => `<span class="ws-status ${statusClass(state)}">${esc(state)}</span>`;

  function reservedQty(warehouse, item, exclude) {
    return data().orders.reduce((total, order) => {
      if (order.id === exclude || order.from !== warehouse || !reservedStatuses.includes(order.status)) return total;
      return total + order.lines.filter(line => line.item === item).reduce((sum, line) => sum + line.qty, 0);
    }, 0);
  }

  function reservedSerial(warehouse, item, serial, exclude) {
    return data().orders.some(order => order.id !== exclude && order.from === warehouse && reservedStatuses.includes(order.status) && order.lines.some(line => line.item === item && line.serial === serial));
  }

  function occupiedSerial(serial, ignoreOrder) {
    if (Object.values(data().stocks).some(stock => Object.values(stock).some(entry => entry.serials.includes(serial)))) return true;
    if (data().custody.some(record => record.status === 'Assigned' && record.serial === serial)) return true;
    return data().orders.some(order => order.id !== ignoreOrder && ((order.type === 'receipt' && order.status === 'Open') || (order.type === 'transfer' && order.status === 'Shipped')) && order.lines.some(line => line.serial === serial));
  }

  function orderLabel(order) {
    return showName(orderTypes, order.type);
  }

  function endpoint(order, direction) {
    if (direction === 'from') return order.type === 'receipt' ? order.from : showName(warehouses, order.from);
    if (order.type === 'issue') return showName(projectRecords(), order.to);
    if (order.type === 'custody') return showName(employees, order.to);
    return showName(warehouses, order.to);
  }

  const dateToday = () => today();
  const clone = value => JSON.parse(JSON.stringify(value));
  const formDefaults = () => ({ type: 'issue', from: 'WH-MAIN', to: 'PRJ-001', date: dateToday(), plannedDeliveryDate:dateToday(),plannedReceiptDate:dateToday(),reference: '', set: 1, blocked: false, office: 'AO2000', carrier: '', carrierBinding: false, route: '', freightServiceLevel: '', deliveryTerms: '', titlePassage: '', orderGroup: '', language: 'en', information: '', picking: true, shipment: false, lines: [{ item: 'MARBLE-01', qty: 1, serial: '' }] });
  let draft = null;
  let selectedOrder = '';
  let selectedShipment = '';
  let selectedReceipt = '';
  let orderFilter = '';
  let orderTab = 'General';
  let error = '';
  let shipmentTab = 'Shipment';
  let shipmentLinesTab = 'Shipments';
  let receiptTab = 'Receipt';
  let receiptLinesTab = 'Receipt';
  let lineView = 'Lines';
  let processSelection=new Set();
  let processWarehouse='',processOrder='',processRun='';
  let processReport=null,successReport=true;
  let stageVisible=true;

  function errorHtml() {
    return error ? `<p class="ws-error" role="alert">${esc(error)}</p>` : '';
  }

  function reportError(message) {
    error = message;
    workspace.refresh();
  }

  function navigate(id) {
    error = '';
    workspace.go(id);
  }

  function renderOptions(values, selected, placeholder) {
    return (placeholder ? `<option value="">${esc(placeholder)}</option>` : '') + values.map(value => `<option value="${esc(value.id)}"${selected === value.id ? ' selected' : ''}>${esc(value.id + ' · ' + value.name)}</option>`).join('');
  }

  function field(label, control) {
    return `<label class="ws-field field"><span>${label}</span>${control}</label>`;
  }

  const readonly = value => `<input readonly value="${esc(value ?? '')}">`;
  const textField = (scope, name, value = '', type = 'text', disabled = false) =>
    `<input type="${type}" data-${scope}-field="${name}" value="${esc(value)}"${disabled ? ' readonly' : ''}>`;
  const flag = (value, label) => `<span style="display:flex;align-items:center;gap:5px"><input type="checkbox" disabled ${value ? 'checked' : ''}> ${esc(label)}</span>`;
  const group = (title, fields) => `<div class="ws-panel-body"><strong>${title}</strong><div class="ws-form form-grid">${fields}</div></div>`;
  function tabs(scope, options, current) {
    return `<div class="ws-view-tabs" role="tablist" aria-label="${scope}">${options.map(name => `<button type="button" class="btn small${name === current ? ' primary' : ''}" data-wh-tab="${scope}" data-tab-name="${esc(name)}" role="tab" aria-selected="${name === current}">${esc(name)}</button>`).join('')}</div>`;
  }

  function table(headings, rows, empty = 'No records yet') {
    return `<div class="table-wrap"><table class="ws-table data-table"><thead><tr>${headings.map(label => `<th>${label}</th>`).join('')}</tr></thead><tbody>${rows.length ? (Array.isArray(rows)?rows.join(''):rows) : `<tr><td class="ws-empty" colspan="${headings.length}">${esc(empty)}</td></tr>`}</tbody></table></div>`;
  }

  function panel(title, body, actions = '') {
    return `<section class="ws-panel panel"><div class="ws-toolbar panel-title"><span>${title}</span><span class="toolbar">${actions}</span></div>${body}</section>`;
  }

  function commit(message) {
    workspace.save();
    error = '';
    showToast(message);
    workspace.refresh();
  }

  function selectOrder(id) {
    selectedOrder = id;
    orderTab = 'General';
    const order = data().orders.find(record => record.id === id);
    draft = order?.status === 'Planned' ? clone(order) : null;
    error = '';
    workspace.refresh();
  }

  function newOrder(type = 'issue') {
    orderTab = 'General';
    selectedOrder = '';
    draft = formDefaults();
    draft.type = type;
    switchType(type);
    error = '';
    workspace.refresh();
  }

  function switchType(type) {
    draft.type = type;
    draft.orderType = {issue:'PRJ-ISS',transfer:'WH-TRF',receipt:'PUR-REC',custody:'PRJ-ISS'}[type];
    if (type === 'transfer') {
      draft.from = 'WH-MAIN';
      draft.to = 'WH-SITE';
      draft.shipment = true;
    } else if (type === 'receipt') {
      draft.from = 'External Supplier';
      draft.to = 'WH-MAIN';
      draft.picking = false;
      draft.shipment = false;
    } else if (type === 'custody') {
      draft.from = 'WH-TOOLS';
      draft.to = 'EMP-024';
      draft.shipment = false;
      draft.lines = [{ item: 'DRILL-01', qty: 1, serial: '' }];
    } else {
      draft.from = 'WH-MAIN';
      draft.to = 'PRJ-001';
      draft.shipment = false;
    }
    draft.lines.forEach(line => { line.serial = ''; });
  }

  function validateOrder(order) {
    if (!order.date || !order.reference.trim()) return 'Enter an order date and a reference.';
    if (order.plannedDeliveryDate && order.plannedDeliveryDate < order.date) return 'Planned Delivery Date cannot be before Order Date.';
    if (order.plannedReceiptDate && order.plannedReceiptDate < (order.plannedDeliveryDate || order.date)) return 'Planned Receipt Date cannot be before the delivery date.';
    if (order.type !== 'receipt' && !warehouses.some(warehouse => warehouse.id === order.from)) return 'Choose a valid source warehouse.';
    if (order.type === 'receipt' && !order.from.trim()) return 'Enter the supplier or source reference.';
    const targets = order.type === 'issue' ? projectTargets() : order.type === 'custody' ? employees : warehouses;
    if (!targets.some(entry => entry.id === order.to)) return 'Choose a valid receiving entity.';
    if (order.type === 'transfer' && order.from === order.to) return 'Source and destination warehouses must be different.';
    if (!order.lines.length) return 'Add at least one inventory line.';
    const serials = new Set();
    const quantities = {};
    for (const line of order.lines) {
      const item = findItem(line.item);
      if (line.plannedDeliveryDate && line.plannedDeliveryDate < order.date) return 'Line delivery date cannot be before Order Date.';
      if (line.plannedReceiptDate && line.plannedReceiptDate < (line.plannedDeliveryDate || order.plannedDeliveryDate || order.date)) return 'Line receipt date cannot be before delivery date.';
      if (!item || !Number.isFinite(line.qty) || line.qty <= 0) return 'Each line needs a valid item and a positive quantity.';
      if (round(line.qty) !== line.qty || (item.unit === 'pcs' && !Number.isInteger(line.qty))) return `${item.name}: enter a valid quantity in ${item.unit}.`;
      if (item.serial) {
        if (line.qty !== 1 || !line.serial.trim()) return `${item.name}: one serialized piece and a serial number per line are required.`;
        if (serials.has(line.serial)) return `Serial ${line.serial} is used twice in the order.`;
        serials.add(line.serial);
        if (order.type === 'receipt' && occupiedSerial(line.serial, order.id)) return `Serial ${line.serial} already exists in stock, custody or an open movement.`;
        if (order.type !== 'receipt' && (!readStock(order.from, item.id).serials.includes(line.serial) || reservedSerial(order.from, item.id, line.serial, order.id))) return `Serial ${line.serial} is unavailable at the source warehouse.`;
      }
      quantities[line.item] = round((quantities[line.item] || 0) + line.qty);
    }
    if (order.type !== 'receipt') {
      for (const [item, qty] of Object.entries(quantities)) {
        if (round(readStock(order.from, item).qty - reservedQty(order.from, item, order.id)) < qty) return `Insufficient available stock for ${showName(items, item)}.`;
      }
    }
    return '';
  }

  function saveDraft() {
    if (!draft) return;
    const invalid = validateOrder(draft);
    if (invalid) return reportError(invalid);
    const entry = clone(draft);
    entry.status = 'Planned';
    const existing = data().orders.findIndex(order => order.id === entry.id);
    if (existing >= 0) data().orders[existing] = entry;
    else {
      entry.id = `WO-${data().nextOrder++}`;
      data().orders.unshift(entry);
    }
    selectedOrder = entry.id;
    draft = clone(entry);
    commit(`${entry.id} saved · Planned`);
  }

  function changeStock(order, line, warehouse, direction, reason) {
    const store = data().stocks[warehouse] ||= {};
    const balance = store[line.item] ||= { qty: 0, serials: [] };
    balance.qty = round(balance.qty + direction * line.qty);
    if (line.serial) {
      if (direction > 0) balance.serials.push(line.serial);
      else balance.serials = balance.serials.filter(serial => serial !== line.serial);
    }
    data().movements.unshift({ order: order.id, warehouse, item: line.item, qty: direction * line.qty, serial: line.serial, reason, date: order.date });
  }

  function financePayloads(order, phase, warehouse) {
    const engine = window.lnFinanceEngine;
    // Employee custody is a separately labelled training extension. Its asset
    // accounting policy is not inferred from ordinary project stock issues.
    if (!engine || order.type === 'custody') return [];
    const costs = engine.data().itemCosts;
    return order.lines.map((line, index) => {
      const cost = Array.isArray(costs) ? costs.find(entry => entry.item === line.item)?.unitCost : costs?.[line.item]?.unitCost ?? costs?.[line.item];
      if (!Number.isSafeInteger(cost) || cost <= 0) throw Error(`Configure a positive training standard cost for ${line.item} in Financial Setup before confirming this movement.`);
      const value = Math.round(line.qty * cost);
      if (!Number.isSafeInteger(value) || value <= 0) throw Error(`The training valuation for ${line.item} must round to a positive SAR amount.`);
      return {
        sourceKey: `warehouse:${order.id}:${phase}:${index + 1}`,
        documentType: order.type === 'transfer' ? (phase === 'issue' ? 'Warehouse Transfer Issue' : 'Warehouse Transfer Receipt') : phase === 'issue' ? 'Warehouse Issue' : 'Warehouse Receipt',
        businessObjectId: order.id, date: order.date, amount: value,
        warehouse, item: line.item, project: order.type === 'issue' ? order.to : '',
        dimension: order.type === 'issue' ? order.to : warehouse,
        quantity: line.qty, unitCost: cost, valuationSource: 'Training standard cost'
      };
    });
  }

  function logWarehouseFinance(order, phase, warehouse) {
    try {
      const payloads = financePayloads(order, phase, warehouse);
      for (const payload of payloads) {
        const issue = window.lnFinanceEngine.validateIntegration(payload);
        if (issue) throw Error(typeof issue === 'string' ? issue : issue.message || 'The financial period does not allow logging this movement.');
      }
      for (const payload of payloads) window.lnFinanceEngine.logIntegration(payload);
      return '';
    } catch (failure) { return failure.message; }
  }

  function completeIssue(order) {
    const invalid = validateOrder(order);
    if (invalid) return invalid;
    if (order.issued) return 'This order is already issued.';
    const financeIssue = logWarehouseFinance(order, 'issue', order.from);
    if (financeIssue) return financeIssue;
    for (const [index, line] of order.lines.entries()) {
      changeStock(order, line, order.from, -1, orderLabel(order));
      if (order.type === 'custody') {
        data().custody.unshift({ id: `${order.id}-${index + 1}`, order: order.id, employee: order.to, item: line.item, qty: line.qty, serial: line.serial, warehouse: order.from, assigned: dateToday(), status: 'Assigned' });
      }
    }
    order.issued = true;
    order.status = 'Shipped';
    if (order.type === 'transfer') createReceipt(order);
    return '';
  }

  function createShipment(order) {
    if (data().shipments.some(shipment => shipment.order === order.id)) return;
    const id = `SHP-${order.id.slice(3)}`;
    data().shipments.unshift({ id, order: order.id, status: 'Open', date: order.plannedDeliveryDate || order.date, allowChanges: true });
    selectedShipment = id;
  }

  function createReceipt(order) {
    const existing = data().receipts.filter(receipt => receipt.order === order.id);
    if (existing.some(receipt => receipt.status === 'Open')) return;
    const sequence = existing.length + 1;
    const id = `REC-${order.id.slice(3)}${sequence > 1 ? '-' + sequence : ''}`;
    const lines = order.lines.map((line, index) => ({ index, qty: round(line.qty - (line.receivedQty || 0)), final: true })).filter(line => line.qty > 0 && !order.lines[line.index].receiptFinal);
    if (!lines.length) return;
    data().receipts.unshift({ id, order: order.id, status: 'Open', date: order.plannedReceiptDate || order.date, lines });
    selectedReceipt = id;
  }

  function advanceOrder(action) {
    const order = data().orders.find(record => record.id === selectedOrder);
    if (!order) return;
    if (!['shipment', 'receipt', 'advice', 'release'].includes(action) && order.blocked) return reportError('This order is blocked. Clear Blocked and save before processing.');
    if (action === 'activate' && order.status === 'Planned') {
      if (draft && JSON.stringify(draft) !== JSON.stringify(order)) return reportError('Save the modified order before activating it.');
      const invalid = validateOrder(order);
      if (invalid) return reportError(invalid);
      order.status = 'Open';
      draft = null;
      if (order.type === 'receipt') createReceipt(order);
      commit(`${order.id} activated`);
    } else if (action === 'advice' || action === 'release') {
      openAdviceProcess(action==='release',order);
    } else if (action === 'pick' && order.status === 'Released') {
      const invalid=validateOrder(order);
      if(invalid)return reportError(invalid);
      data().advice.filter(row=>row.order===order.id).forEach(row=>{row.picked=true;row.pickedDate=dateToday();});
      if (order.shipment) { order.status = 'Staged'; createShipment(order); }
      else {
        const failure = completeIssue(order);
        if (failure) return reportError(failure);
      }
      commit(`${order.id} picking confirmed`);
    } else if (action === 'shipment') {
      selectedShipment = data().shipments.find(shipment => shipment.order === order.id)?.id || '';
      navigate('shipments');
    } else if (action === 'receipt') {
      selectedReceipt = data().receipts.find(receipt => receipt.order === order.id)?.id || '';
      navigate('receipts');
    }
  }

  // Visual vocabulary adapted from the native Shipment Execution Workbench.
  // Buttons proxy existing session actions, preserving every processing guard.
  function attachCurrentStage(container,order,context='order',multiple=0) {
    if(!order&&!multiple)return;
    const status=order?.status;
    const all=['Planned','Open','Advised','Released','Staged','Shipped','Received'];
    const level=all.indexOf(status);
    const stages=[];
    const add=(label,action,threshold,done)=>stages.push({label,action,state:done?'done':status===threshold?'current':'future'});
    if(multiple)stages.push({label:context==='release'?'Release Advice':'Outbound Advice',action:context==='release'?'release-advice':'generate-advice',state:'current'});
    else {
      if(status==='Planned')add('Activate','activate','Planned',false);
      if(order.type==='receipt')add('Receive','receipt','Open',status==='Received');
      else {
        add('Outbound Advice',context==='generate'?'generate-advice':'advice','Open',level>=2);
        add('Release Advice',context==='release'?'release-advice':'release','Advised',level>=3);
        if(order.picking)add('Confirm Picking','pick','Released',level>=4);
        if(order.shipment)add('Confirm',context==='shipment'?'confirm-shipment':'shipment','Staged',level>=5);
        if(order.type==='transfer')add('Receive','receipt','Shipped',status==='Received');
      }
    }
    const rail=stages.map(stage=>{
      const isCurrent=stage.state==='current';
      const view=stage.label==='Outbound Advice'&&stage.state==='done';
      return `<li class="wh-stage-row" data-stage-state="${stage.state}" ${isCurrent?'aria-current="step"':''}><span class="wh-stage-node" aria-label="${stage.state}">${stage.state==='done'?'✓':''}</span><span class="wh-stage-label">${esc(stage.label)}</span>${view?'<button type="button" class="wh-stage-view" data-wh-stage-action="view-advice">View Outbound Advice</button>':stage.state==='done'?'':`<button type="button" class="wh-stage-cta" data-wh-stage-action="${stage.action}" ${isCurrent?'':'disabled'}>${esc(isCurrent?stage.label==='Outbound Advice'?'GENERATE ADVICE':stage.label==='Confirm'?'CONFIRM':stage.label.toUpperCase():stage.label)}</button>`}</li>`;
    }).join('');
    const header=container.querySelector('.page-head');
    const layout=document.createElement('div');layout.className='wh-stage-layout';
    const content=document.createElement('div');content.className='wh-stage-content';
    Array.from(container.children).filter(element=>element!==header).forEach(element=>content.append(element));
    const aside=document.createElement('aside');aside.className='wh-stage-panel';aside.id=container.id+'-stage';aside.setAttribute('aria-label','Current Stage');
    aside.innerHTML=`<div class="wh-stage-heading"><h2>Current Stage</h2><button type="button" data-wh-stage-toggle aria-label="Hide Current Stage" aria-controls="${aside.id}">×</button></div><p class="wh-stage-context">${multiple?`${multiple} selected orders`:esc(order.id)+' · '+esc(order.status)}</p>${multiple?'<p class="wh-stage-note" dir="rtl">التنفيذ لكل الأوامر المحددة، وليس أمراً واحداً.</p>':''}<ol class="wh-stage-rail">${rail}</ol>${order?.blocked?'<p class="wh-stage-note" dir="rtl">الأمر محظور. لن تسمح خطوة التنفيذ بمعالجته.</p>':''}${!multiple&&!stages.some(stage=>stage.state==='current')?'<p class="wh-stage-note" dir="rtl">اكتملت خطوات هذا الإجراء.</p>':''}`;
    layout.append(content,aside);container.append(layout);
    const toggle=document.createElement('button');toggle.type='button';toggle.className='btn wh-stage-reopen';toggle.dataset.whStageToggle='';toggle.textContent='Current Stage';toggle.setAttribute('aria-controls',aside.id);
    header?.querySelector('.toolbar')?.append(toggle);
    const display=()=>{aside.hidden=!stageVisible;layout.classList.toggle('wh-stage-collapsed',!stageVisible);container.querySelectorAll('[data-wh-stage-toggle]').forEach(button=>button.setAttribute('aria-expanded',String(stageVisible)));};
    container.querySelectorAll('[data-wh-stage-toggle]').forEach(button=>button.onclick=event=>{event.stopPropagation();stageVisible=!stageVisible;display();});display();
    aside.onclick=event=>{
      const button=event.target.closest('[data-wh-stage-action]');if(!button)return;event.stopPropagation();
      const action=button.dataset.whStageAction;
      if(action==='view-advice'){processOrder=order.id;processWarehouse='';processRun='';navigate('warehouse-advice');return;}
      const target=Array.from(content.querySelectorAll('[data-ws-action]')).concat(Array.from(header?.querySelectorAll('[data-ws-action]')||[])).find(element=>element.dataset.wsAction===action);
      if(target&&!target.disabled)target.click();
      else if(order){
        selectedOrder=order.id;
        if(action==='receipt'||action==='shipment')advanceOrder(action);
        else if(action==='activate'||action==='advice'||action==='release'||action==='pick'){if(context==='shipment')draft=null;advanceOrder(action);}
      }
    };
  }

  function orderActions(order) {
    if (!order) return '';
    const btn = workspace.btn;
    if (order.status === 'Planned') return btn('Activate', 'activate', true);
    if (order.status === 'Open') return order.type === 'receipt' ? btn('Open Receipt', 'receipt', true) : btn('Generate Outbound Advice', 'advice', true);
    if (order.status === 'Advised') return btn('Release Outbound Advice', 'release', true);
    if (order.status === 'Released') return btn('Confirm Picking', 'pick', true);
    if (order.status === 'Staged') return btn('Open Shipment', 'shipment', true);
    if (order.status === 'Shipped' && order.type === 'transfer') return btn('Open Receipt', 'receipt', true);
    return '';
  }

  function formLines(order) {
    return order.lines.map((line, index) => {
      const item = findItem(line.item);
      let serial = '—';
      if (item?.serial && order.type !== 'receipt') {
        const list = readStock(order.from, line.item).serials.filter(value => !reservedSerial(order.from, line.item, value, order.id));
        serial = `<select aria-label="Serial number for line ${index + 1}" data-line="${index}" data-prop="serial">${renderOptions(list.map(value => ({ id: value, name: 'Available' })), line.serial, 'Select serial')}</select>`;
      } else if (item?.serial) serial = `<input aria-label="Serial number for line ${index + 1}" data-line="${index}" data-prop="serial" value="${esc(line.serial)}" placeholder="Enter unique serial">`;
      const available = order.type === 'receipt' ? '—' : amount(Math.max(0, readStock(order.from, line.item).qty - reservedQty(order.from, line.item, order.id)));
      const input=(property,value,type='text')=>`<input type="${type}" aria-label="${property} for line ${index+1}" data-line="${index}" data-prop="${property}" value="${esc(value)}">`;
      return `<tr><td>${(index + 1)*10}</td><td>0</td><td><select aria-label="Item for line ${index+1}" data-line="${index}" data-prop="item">${renderOptions(items,line.item)}</select></td><td>${esc(item?.name)}</td><td>${esc(order.type==='receipt'?order.to:order.from)}</td><td><input type="number" aria-label="Quantity for line ${index+1}" data-line="${index}" data-prop="qty" value="${esc(line.qty)}" step="${item?.unit==='pcs'?'1':'0.001'}" min="0.001"${item?.serial?' readonly':''}></td><td>${esc(item?.unit)}</td><td>${serial}</td><td>${available}</td><td>${input('plannedDeliveryDate',line.plannedDeliveryDate||order.plannedDeliveryDate||order.date,'date')}</td><td>${input('plannedReceiptDate',line.plannedReceiptDate||order.plannedReceiptDate||order.date,'date')}</td><td>${badge(order.status||'Planned')}</td><td><button type="button" class="btn icon" data-remove-line="${index}" aria-label="Remove line ${index+1}" ${order.lines.length===1?'disabled':''}>×</button></td></tr>`;
    });
  }

  function orderHeader(order, editable) {
    const control=(name,value,type='text',id='')=>`<input ${id?'id="'+id+'"':''} type="${type}" data-wh-field="${name}" value="${esc(value??'')}" ${editable?'':'readonly'}>`;
    const check=(name,label)=>`<span class="wh-check"><input type="checkbox" data-wh-field="${name}" ${order[name]?'checked':''} ${editable?'':'disabled'}>${label}</span>`;
    const f=(label,html,help)=>`<label class="ws-field field" title="${esc(help||label)}"><span>${label}</span>${html}</label>`;
    const origins=order.type==='custody'?[{id:'custody',name:'Project (Manual)'}]:orderTypes.filter(x=>x.id!=='custody').map(x=>({id:x.id,name:orderOrigins[x.id]}));
    const origin=editable?`<select id="wh-type" data-wh-field="type">${origins.map(x=>`<option value="${esc(x.id)}" ${x.id===order.type?'selected':''}>${esc(x.name)}</option>`).join('')}</select>`:readonly(orderOrigins[order.type]);
    const targets=order.type==='issue'?projectTargets():order.type==='custody'?employees:warehouses;
    const source=order.type==='receipt'?control('from',order.from,'text','wh-from'):(editable?`<select id="wh-from" data-wh-field="from">${renderOptions(warehouses,order.from)}</select>`:readonly(order.from));
    const target=editable?`<select id="wh-to" data-wh-field="to">${renderOptions(targets,order.to)}</select>`:readonly(order.to);
    const group=(title,fields)=>`<fieldset class="wh-order-group"><legend>${title}</legend>${fields}</fieldset>`;
    const typeCodes={issue:'PRJ-ISS',transfer:'WH-TRF',receipt:'PUR-REC',custody:'PRJ-ISS'};
    const orderTypeCode=order.orderType||typeCodes[order.type];
    const compatibleTypes=order.type==='issue'||order.type==='custody'?[{id:'PRJ-ISS',name:'Project Issue'},{id:'PRJ-SHP',name:'Project Issue with Shipment'}]:[{id:typeCodes[order.type],name:warehousingOrderTypes[order.type]}];
    const orderTypeControl=editable?`<select data-wh-field="orderType" aria-label="Warehousing Order Type">${renderOptions(compatibleTypes,orderTypeCode)}</select>`:readonly(orderTypeCode+' · '+(compatibleTypes.find(x=>x.id===orderTypeCode)?.name||warehousingOrderTypes[order.type]));
    const identification=group('Order', f('Order Origin',origin,'مصدر الأمر، رقم الأمر بيتولد لوحده عند الحفظ')+f('Order',readonly(order.id||'Generated on Save'),'رقم الأمر المولد عند الحفظ')+f('Set',readonly(order.set||1),'مجموعة سطور بنفس بيانات الشحن')+f('Header Status',readonly(order.status||'Planned'),'حالة الأمر حسب آخر خطوة مكتملة')+f('Blocked',check('blocked','Block processing'),'إيقاف تنفيذ الأمر، احفظ التغيير قبل التفعيل')+f('Inventory Transaction Type',readonly(transactionTypes[order.type]),'نوع الحركة الناتجة عن نوع أمر المخزن')+f('Warehousing Order Type',orderTypeControl,'كود نوع الأمر التدريبي المرتبط بإجراءات الصرف أو الاستلام')+f('Office',control('office',order.office||'AO2000'),'الإدارة المسؤولة عن الأمر')+f('Order Date',control('date',order.date,'date','wh-date'),'تاريخ تسجيل الأمر')+f('Reference',control('reference',order.reference,'text','wh-reference'),'مرجع طلب الصرف أو التحويل'));
    const from=group('Ship-from',f('Ship-from Type',readonly(shipFromType(order)))+f('Code',readonly(order.type==='receipt'?'':'2000'),'شركة المخزن، تستخدم للتحويل بين الشركات')+f('Ship-from Code',source,order.type==='receipt'?'اسم المورد في هذه المحاكاة، ليس بحث مورد حقيقي':'المخزن اللي هتخرج منه الكمية')+f('Description',readonly(endpoint(order,'from')))+f('Ship-from Site',readonly(order.type==='receipt'?'':'SITE-2000'),'الموقع الافتراضي في شركة التدريب')+f('Location',readonly(''),'غير مطبق، مخازن التدريب لا تستخدم تحكم المواقع')+f('Planned Delivery Date',control('plannedDeliveryDate',order.plannedDeliveryDate||order.date,'date'),'تاريخ خروج البضاعة المخطط'));
    const to=group('Ship-to',f('Ship-to Type',readonly(order.type==='custody'?'Project':shipToType(order)))+f('Code',readonly(['receipt','transfer'].includes(order.type)?'2000':''))+f(order.type==='custody'?'Employee (Training)':'Ship-to Code',target,'الجهة المستلمة، عهدة الموظف إضافة تدريبية')+f('Description',readonly(endpoint(order,'to')))+f('Address',control('address',order.address||''),'عنوان التسليم')+f('Ship-to Site',readonly(['transfer','receipt'].includes(order.type)?'SITE-2000':''))+f('Location',readonly(''),'غير مطبق في مخازن التدريب')+f('Receipt Date',control('plannedReceiptDate',order.plannedReceiptDate||order.date,'date'),'تاريخ الوصول المخطط'));
    const shipping=group('Transport',f('Carrier/LSP',control('carrier',order.carrier))+f('Carrier/LSP Binding',check('carrierBinding','Binding'))+f('Route',control('route',order.route))+f('Freight Service Level',control('freightServiceLevel',order.freightServiceLevel)))+group('Delivery',f('Delivery Terms',control('deliveryTerms',order.deliveryTerms))+f('Point of Title Passage',control('titlePassage',order.titlePassage)))+group('Training Procedure',f('Picking Required',`<span class="wh-check"><input type="checkbox" data-wh-field="picking" ${order.picking?'checked':''} ${!editable||order.type==='receipt'?'disabled':''}>Picking</span>`,'إعداد إجراء التدريب، ليس حقل رأس أصلي في Infor')+f('Shipment Required',`<span class="wh-check"><input type="checkbox" data-wh-field="shipment" ${order.shipment?'checked':''} ${!editable||['transfer','receipt'].includes(order.type)?'disabled':''}>Shipment</span>`,'إعداد إجراء التدريب'));
    const extra=group('Additional Information',f('Order Group',control('orderGroup',order.orderGroup))+f('Language',control('language',order.language||'en'))+f('Information',control('information',order.information)))+group('Order Properties',f('Return Order',flag(false,'Not enabled'))+f('Blanket Order',flag(false,'Not enabled'))+f('Consignment',flag(false,'Not enabled')));
    return `<div class="wh-order-ident">${order.type==='custody'?'<span class="ws-help" dir="rtl">عهدة موظف في المحاكاة ضمن صرف Project (Manual). بيانات الموظف إضافة تدريبية.</span>':''}</div>${tabs('order',['General','Shipping','Extra'],orderTab)}<div class="wh-order-groups" data-order-pane="General" ${orderTab==='General'?'':'hidden'}>${identification+from+to}</div><div class="wh-order-groups" data-order-pane="Shipping" ${orderTab==='Shipping'?'':'hidden'}>${shipping}</div><div class="wh-order-groups" data-order-pane="Extra" ${orderTab==='Extra'?'':'hidden'}>${extra}</div><details class="ws-help-disclosure"><summary>شرح الحقول</summary><p class="ws-help" dir="rtl">مرر الماوس فوق اسم الحقل لعرض استخدامه. البيانات الرمادية مشتقة أو غير مطبقة في شركة التدريب. بيانات النقل والملاحظات تُحفظ مع الأمر ولا تنشئ شحنة بمفردها.</p></details>`;
  }

  function renderDraft() {
    const headings=['Order Line','Sequence','Item','Description','Warehouse','Ordered Quantity','Inventory Unit','Serial Number','Available Stock','Planned Delivery Date','Planned Receipt Date','Line Status',''];
    return panel('Warehousing Order',orderHeader(draft,true))+panel(draft.type==='receipt'?'Inbound Lines':'Outbound Lines',table(headings,formLines(draft)),workspace.btn('+ New Line','add-line'));
  }

  function readOnlyLines(order) {
    const cols=['Order Line','Sequence','Item','Ordered Quantity in Inventory Unit','Inventory Unit','Serial Number','Advised Quantity','Picked Quantity','Shipped Quantity','Received Quantity','Planned Delivery Date','Planned Receipt Date','Line Status'];
    return table(cols,order.lines.map((line,index)=>{
      const advice=data().advice.find(row=>row.order===order.id&&row.line===(index+1)*10);
      const advised=advice?.qty||0;
      const picked=advice?.picked?advice.qty:0;
      return `<tr><td>${(index+1)*10}</td><td>0</td><td><strong>${esc(line.item)}</strong><div class="hint">${esc(showName(items,line.item))}</div></td><td>${amount(line.qty)}</td><td>${esc(findItem(line.item)?.unit)}</td><td>${esc(line.serial||'—')}</td><td>${amount(advised)}</td><td>${amount(picked)}</td><td>${order.issued?amount(line.qty):'0'}</td><td>${order.received?amount(line.qty):'0'}</td><td>${esc(line.plannedDeliveryDate||order.plannedDeliveryDate||order.date)}</td><td>${esc(line.plannedReceiptDate||order.plannedReceiptDate||order.date)}</td><td>${badge(order.status)}</td></tr>`;
    }));
  }

  function openAdviceProcess(release,order) {
    processWarehouse='';processOrder=order?.id||'';processRun='';processReport=null;
    processSelection=new Set(order?[order.id]:[]);
    navigate(release?'warehouse-release-advice':'warehouse-generate-advice');
  }

  function processCandidates(release) {
    return data().orders.filter(order=>order.type!=='receipt'&&order.status===(release?'Advised':'Open')&&(!processWarehouse||order.from===processWarehouse)&&(!processOrder||order.id===processOrder)&&(!processRun||data().advice.some(row=>row.order===order.id&&row.run===processRun)));
  }

  function processAdvice(release) {
    const orders=processCandidates(release).filter(order=>processSelection.has(order.id));
    if(!orders.length)return reportError('Select at least one eligible order. Activate Planned orders first.');
    const totals={},serials=new Set();
    for(const order of orders) {
      if(order.blocked)return reportError(`${order.id}: order is blocked.`);
      const invalid=validateOrder(order);if(invalid)return reportError(`${order.id}: ${invalid}`);
      if(draft?.id===order.id&&JSON.stringify(draft)!==JSON.stringify(order))return reportError('Save the modified order before processing.');
      if(release&&!data().advice.some(row=>row.order===order.id&&!row.released))return reportError(`${order.id}: no unreleased advice.`);
      for(const line of order.lines) {
        const key=order.from+'|'+line.item;totals[key]=(totals[key]||0)+line.qty;
        if(line.serial&&serials.has(line.serial))return reportError(`Serial ${line.serial} is selected twice.`);
        if(line.serial)serials.add(line.serial);
      }
    }
    for(const [key,qty] of Object.entries(totals)) {
      const [warehouse,item]=key.split('|');
      const others=data().orders.filter(order=>!orders.includes(order)&&order.from===warehouse&&reservedStatuses.includes(order.status)).reduce((sum,order)=>sum+order.lines.filter(line=>line.item===item).reduce((subtotal,line)=>subtotal+line.qty,0),0);
      if(round(readStock(warehouse,item).qty-others)<round(qty))return reportError(`Insufficient available stock for ${item}. No selected orders were processed.`);
    }
    const run=release?'':`RUN-${String(data().nextAdviceRun++).padStart(6,'0')}`;
    for(const order of orders) {
      if(!release) {
        order.lines.forEach((line,index)=>data().advice.push({id:`${order.id}-${(index+1)*10}`,order:order.id,line:(index+1)*10,run,warehouse:order.from,destination:order.to,item:line.item,qty:line.qty,serial:line.serial||'',released:false,releasedDate:'',picked:false}));
        order.status='Advised';
      } else {
        data().advice.filter(row=>row.order===order.id).forEach(row=>{row.released=true;row.releasedDate=dateToday();});
        if(order.picking)order.status='Released';
        else if(order.shipment){order.status='Staged';createShipment(order);}
        else completeIssue(order);
      }
    }
    selectedOrder=orders[0].id;
    draft=null;
    processReport={release,action:release?'Released':'Generated',run,detail:successReport,orders:orders.map(order=>({id:order.id,lines:order.lines.length,status:order.status}))};
    processSelection.clear();commit(`${orders.length} order(s) ${release?'released':'advised'} successfully`);
  }

  function processFilters(release,view=false) {
    const orders=data().orders.filter(order=>order.type!=='receipt');
    const runs=[...new Set(data().advice.map(row=>row.run))];
    return `<div class="wh-process-fields"><fieldset class="wh-order-group"><legend>Selection Range</legend>${field('Warehouse',`<select id="wh-process-warehouse">${renderOptions(warehouses,processWarehouse,'All warehouses')}</select>`)}${field('Order',`<select id="wh-process-order"><option value="">All orders</option>${orders.map(order=>`<option value="${esc(order.id)}" ${processOrder===order.id?'selected':''}>${esc(order.id+' · '+order.to)}</option>`).join('')}</select>`)}${release||view?field('Run',`<select id="wh-process-run"><option value="">All runs</option>${runs.map(run=>`<option ${run===processRun?'selected':''}>${esc(run)}</option>`).join('')}</select>`):field('Run',readonly('Generated on execution'))}</fieldset>${view?'':`<fieldset class="wh-order-group"><legend>Print</legend>${field('Success Report',`<span class="wh-check"><input type="checkbox" id="wh-success-report" ${successReport?'checked':''}>Display report</span>`)}<p class="wh-process-help" dir="rtl">التقرير يُعرض على الشاشة. لا يوجد إعداد طابعة أو ملصقات في شركة التدريب.</p></fieldset>`}</div>`;
  }

  function bindProcessFilters(container) {
    container.onchange=event=>{
      const target=event.target;
      if(target.dataset.whProcessSelect){if(target.checked)processSelection.add(target.dataset.whProcessSelect);else processSelection.delete(target.dataset.whProcessSelect);workspace.refresh();return;}
      if(target.id==='wh-success-report'){successReport=target.checked;return;}
      if(target.id==='wh-process-warehouse')processWarehouse=target.value;
      else if(target.id==='wh-process-order')processOrder=target.value;
      else if(target.id==='wh-process-run')processRun=target.value;
      else return;
      processSelection.clear();processReport=null;error='';workspace.refresh();
    };
  }

  function renderAdviceProcess(container,release) {
    const candidates=processCandidates(release);
    const rows=candidates.map(order=>`<tr><td><input type="checkbox" aria-label="Select ${esc(order.id)}" data-wh-process-select="${esc(order.id)}" ${processSelection.has(order.id)?'checked':''}></td><td>${esc(order.id)}</td><td>${esc(orderOrigins[order.type])}</td><td>${esc(order.from)}</td><td>${esc(order.to)}</td><td>${order.lines.length}</td><td>${esc([...new Set(data().advice.filter(row=>row.order===order.id).map(row=>row.run))].join(', ')||'—')}</td><td>${badge(order.status)}</td><td>${order.blocked?'Blocked':'—'}</td></tr>`);
    const result=processReport?.release===release?`<section class="wh-process-result" id="wh-process-result" role="status"><strong>${esc(processReport.action)} · ${processReport.orders.length} order(s) ${esc(processReport.run)}</strong>${processReport.detail?table(['Order','Lines','Result'],processReport.orders.map(order=>`<tr><td>${esc(order.id)}</td><td>${order.lines}</td><td>${badge(order.status)}</td></tr>`)):''}${workspace.btn('Back to Order','back-order')}${!release?workspace.btn('Release Outbound Advice','continue-release',true):''}</section>`:'';
    container.innerHTML=workspace.head(release?'Release Outbound Advice':'Generate Outbound Advice',release?'whinh4202m000':'whinh4201m000','Warehousing / Outbound',workspace.btn('Back to Order','back-order')+workspace.btn('Reset Selection','reset-selection')+workspace.btn(release?'Release Advice':'Generate Advice',release?'release-advice':'generate-advice',true,!candidates.length))+errorHtml()+panel('Selection',processFilters(release))+`<p class="section wh-process-help" dir="rtl">${release?'اختار الأمر المُجهز ثم Release Advice للسماح بالالتقاط. الريليز لا يخصم المخزون إذا كانت هناك خطوة Picking أو Shipment.':'احفظ الأمر ثم Activate أولاً. اختار الأمر واضغط Generate Advice لحجز الكمية وإنشاء اقتراح الصرف.'} المعالجة تشمل كل سطور الأمر المختار.</p>`+panel('Orders to Process',table(['','Order','Order Origin','Warehouse','Ship-to Code','Lines','Run','Line Status','Blocked'],rows,'No eligible orders for this selection.'))+result+`<details class="ws-help-disclosure"><summary>شرح الخطوات والحقول</summary><p dir="rtl">Warehouse مخزن الصرف، Order أمر بعينه، Run يجمع اقتراحات الصرف. Reset Selection يمسح المرشحات والتحديد. Back يرجع بدون تنفيذ. للفحص الكامل اختار PRJ-SHP عند إنشاء الأمر: Save → Activate → Generate Advice → Release Advice → Confirm Picking → Confirm Shipment. الصرف الجزئي والفحص وتوزيع تكلفة المشروع غير مفعّلين في هذا التدريب.</p></details>`;
    container.onclick=event=>{
      const action=event.target.closest('[data-ws-action]')?.dataset.wsAction;
      if(action==='generate-advice'||action==='release-advice')processAdvice(release);
      else if(action==='back-order')navigate('warehouse-orders');
      else if(action==='continue-release'){const order=data().orders.find(row=>row.id===processReport?.orders[0]?.id);if(order){selectedOrder=order.id;draft=null;}openAdviceProcess(true,order);}
      else if(action==='reset-selection'){processSelection.clear();processWarehouse='';processOrder='';processRun='';processReport=null;error='';workspace.refresh();}
    };
    container.querySelectorAll('.ws-table').forEach(table=>{table.dataset.wsEnhanced='true';});
    bindProcessFilters(container);
    const checked=candidates.filter(order=>processSelection.has(order.id));
    const reportOrder=processReport?.release===release?data().orders.find(order=>order.id===processReport.orders[0]?.id):null;
    const contextOrder=checked[0]||reportOrder||candidates.find(order=>order.id===processOrder)||candidates.find(order=>order.id===selectedOrder);
    attachCurrentStage(container,contextOrder,release?'release':'generate',checked.length>1?checked.length:0);
  }

  function renderAdvice(container) {
    const rows=data().advice.filter(row=>(!processWarehouse||row.warehouse===processWarehouse)&&(!processOrder||row.order===processOrder)&&(!processRun||row.run===processRun));
    container.innerHTML=workspace.head('Outbound Advice','whinh4525m000','Warehousing / Outbound',workspace.btn('Back to Order','back-order')+workspace.btn('Generate Outbound Advice','open-generate')+workspace.btn('Release Outbound Advice','open-release'))+errorHtml()+panel('Selection',processFilters(true,true))+panel('Outbound Advice',table(['Run','Order','Order Line','Warehouse','Item','Serial','Ship-to','Advised Quantity','Unit','Released','Release Date','Picked'],rows.map(row=>`<tr><td>${esc(row.run)}</td><td><button class="btn link" data-advice-order="${esc(row.order)}">${esc(row.order)}</button></td><td>${row.line}</td><td>${esc(row.warehouse)}</td><td>${esc(row.item)}</td><td>${esc(row.serial||'—')}</td><td>${esc(row.destination)}</td><td>${amount(row.qty)}</td><td>${esc(findItem(row.item)?.unit)}</td><td>${row.released?'Yes':'No'}</td><td>${esc(row.releasedDate||'—')}</td><td>${row.picked?'Yes':'No'}</td></tr>`),'No outbound advice. Generate advice for an Open order first.'))+`<p class="section wh-process-help" dir="rtl">المخازن التدريبية بدون Location Control. كل سطر مرتبط بسطر أمر المخزن والوجهة المختارة. أرقام LEGACY تمثل بيانات قديمة بدون إعادة تنفيذ حركة المخزون.</p>`;
    container.onclick=event=>{
      const selected=event.target.closest('[data-advice-order]');
      if(selected){selectOrder(selected.dataset.adviceOrder);return navigate('warehouse-orders');}
      const action=event.target.closest('[data-ws-action]')?.dataset.wsAction;
      if(action==='back-order')navigate('warehouse-orders');
      if(action==='open-generate'||action==='open-release')openAdviceProcess(action==='open-release',data().orders.find(order=>order.id===processOrder));
    };
    bindProcessFilters(container);
  }

  function renderOrders(container) {
    const allOrders = data().orders;
    const order = allOrders.find(record => record.id === selectedOrder);
    const rows = allOrders.filter(entry => !orderFilter || [entry.id, entry.reference, entry.status, orderLabel(entry)].join(' ').toLowerCase().includes(orderFilter.toLowerCase())).map(entry => `<tr class="${selectedOrder === entry.id ? 'selected' : ''}"><td><button class="btn link" type="button" data-select-order="${esc(entry.id)}">${esc(entry.id)}</button></td><td>${esc(orderLabel(entry))}</td><td>${esc(endpoint(entry, 'from'))}</td><td>${esc(endpoint(entry, 'to'))}</td><td>${esc(entry.date)}</td><td>${badge(entry.status)}</td></tr>`);
    const list = panel('Warehousing Orders', `<div class="section"><input type="search" id="wh-filter" value="${esc(orderFilter)}" placeholder="Search orders, reference, status" aria-label="Search warehouse orders"></div>${table(['Order', 'Order Type', 'Ship-from', 'Ship-to', 'Date', 'Status'], rows, 'Create a new warehouse order to begin.')}`, workspace.btn('+ New', 'new', true));
    let detail = '';
    if (order && !draft) detail += panel(`${esc(order.id)} · ${esc(orderLabel(order))}`, `<div class="section ws-help" dir="rtl">حدد الأمر واتبع الزر المتاح حسب الحالة. يتم تحديث الرصيد الفعلي عند اكتمال الصرف أو الاستلام فقط.</div>`);
    if (draft) detail += renderDraft();
    else if (order) detail += panel('Warehousing Order',orderHeader(order,false))+panel(order.type === 'receipt' ? 'Inbound Lines' : 'Outbound Lines', readOnlyLines(order));
    const inDetail=!!(draft||order);
    const actions=inDetail?workspace.btn('Back to Orders','back-orders')+workspace.btn('+ New Order','new')+(draft?workspace.btn('Save','save',true):'')+workspace.btn('Employee Custody Issue','new-custody')+(order?orderActions(order)+(order.type!=='receipt'?workspace.btn('Outbound Advice','view-advice'):''):''):workspace.btn('+ New Order','new',true)+workspace.btn('Employee Custody Issue','new-custody');
    container.innerHTML = workspace.head(inDetail?'Warehousing Order':'Warehousing Orders',inDetail?'whinh2100m100':'whinh2100m000','Warehousing / Orders',actions)+errorHtml()+(inDetail?detail:list);
    attachCurrentStage(container,order,'order');
    container.onclick = event => {
      const tab = event.target.closest('[data-wh-tab="order"]');
      if (tab) { orderTab = tab.dataset.tabName; return workspace.refresh(); }
      const selection = event.target.closest('[data-select-order]');
      if (selection) return selectOrder(selection.dataset.selectOrder);
      const remove = event.target.closest('[data-remove-line]');
      if (remove && draft.lines.length > 1) { draft.lines.splice(Number(remove.dataset.removeLine), 1); return workspace.refresh(); }
      const action = event.target.closest('[data-ws-action]')?.dataset.wsAction;
      if (!action) return;
      if (action === 'back-orders') { draft=null; selectedOrder=''; error=''; return workspace.refresh(); }
      if (action === 'new') newOrder();
      else if (action === 'new-custody') newOrder('custody');
      else if (action === 'add-line') { draft.lines.push({ item: 'HELMET-01', qty: 1, serial: '' }); workspace.refresh(); }
      else if (action === 'save') saveDraft();
      else if(action==='view-advice'){processOrder=order.id;processWarehouse='';processRun='';navigate('warehouse-advice');}
      else advanceOrder(action);
    };
    container.onchange = event => {
      const { target } = event;
      if (target.id === 'wh-filter') { orderFilter = target.value; return workspace.refresh(); }
      if (!draft) return;
      if (target.dataset.whField) {
        const property = target.dataset.whField;
        if (property === 'type') { switchType(target.value); workspace.refresh(); }
        else {
          draft[property] = target.type === 'checkbox' ? target.checked : target.value;
          if (property === 'orderType') { draft.shipment = target.value === 'PRJ-SHP' || draft.type === 'transfer'; return workspace.refresh(); }
          if(property==='date'){if(draft.plannedDeliveryDate<draft.date)draft.plannedDeliveryDate=draft.date;if(draft.plannedReceiptDate<draft.date)draft.plannedReceiptDate=draft.date;workspace.refresh();return;}
          if (property === 'from' && draft.type !== 'receipt') { draft.lines.forEach(line => { line.serial = ''; }); workspace.refresh(); }
        }
      } else if (target.dataset.line !== undefined) {
        const line = draft.lines[Number(target.dataset.line)];
        const property = target.dataset.prop;
        line[property] = property === 'qty' ? Number(target.value) : target.value;
        if (property === 'item') { line.serial = ''; if (findItem(line.item)?.serial) line.qty = 1; workspace.refresh(); }
      }
    };
  }

  function renderShipments(container) {
    const shipments = data().shipments;
    const selected = shipments.find(entry => entry.id === selectedShipment) || shipments.find(entry => entry.status === 'Open') || shipments[0];
    selectedShipment = selected?.id || '';
    const order = data().orders.find(entry => entry.id === selected?.order);
    const rows = shipments.map(entry => {
      const linked = data().orders.find(record => record.id === entry.order);
      return `<tr><td><button class="btn link" type="button" data-select-shipment="${esc(entry.id)}">${esc(entry.id)}</button></td><td>${esc(entry.order)}</td><td>${esc(endpoint(linked, 'from'))}</td><td>${esc(endpoint(linked, 'to'))}</td><td>${esc(entry.date)}</td><td>${badge(entry.status)}</td></tr>`;
    });
    const detail = selected ? panel('Shipment',group('Shipment',field('Shipment',readonly(selected.id))+field('Status',readonly(selected.status))+field('Ship-from Code',readonly(order.from))+field('Ship-to Code',readonly(order.to))+field('Planned Delivery Date',textField('shipment','date',selected.date,'date',selected.status!=='Open'))+field('Shipment Reference',textField('shipment','reference',selected.reference||'','text',selected.status!=='Open'))+field('Carrier/LSP',textField('shipment','carrier',selected.carrier||'','text',selected.status!=='Open'))+field('Allow Changes',flag(selected.status==='Open','Editable'))))+
      panel('Shipment Lines',readOnlyLines(order)+`<p class="section ws-help" dir="rtl">بعد التجهيز الفعلي راجع الصنف والكميات والسيريال ثم Confirm. التأكيد يُنقص المخزن مرة واحدة.</p>`,workspace.btn('Confirm Shipment','confirm-shipment',true,selected.status!=='Open')+workspace.btn('Open Order','open-order')+`<button class="btn" type="button" data-packing-slip ${selected.status==='Confirmed'?'':'disabled'}>Print Packing Slip</button>`):'';
    container.innerHTML = workspace.head('Shipments', 'whinh4130m000 · whinh4131m000', 'Warehousing / Outbound', '') + errorHtml() + panel('Linked Shipments', table(['Shipment', 'Order', 'Ship-from', 'Ship-to', 'Date', 'Status'], rows, 'No shipments. Release and pick a warehouse order that requires shipment.')) + detail;
    attachCurrentStage(container,order,'shipment');
    container.onclick = event => {
      if(event.target.closest('[data-packing-slip]'))return window.lnPrinting.show('packing',selected?.id||'');
      const selection = event.target.closest('[data-select-shipment]');
      if (selection) { selectedShipment = selection.dataset.selectShipment; error = ''; return workspace.refresh(); }
      const action = event.target.closest('[data-ws-action]')?.dataset.wsAction;
      if (action === 'open-order' && order) { selectedOrder = order.id; draft = null; navigate('warehouse-orders'); }
      if (action !== 'confirm-shipment' || selected?.status !== 'Open' || order?.status !== 'Staged') return;
      if(order.blocked)return reportError('This order is blocked. Unblock it before confirming shipment.');
      const failure = completeIssue(order);
      if (failure) return reportError(failure);
      selected.status = 'Confirmed';
      selected.printSnapshot=JSON.parse(JSON.stringify({from:order.from,to:order.to,lines:order.lines}));
      commit(`${selected.id} confirmed · ${order.id} shipped`);
    };
    container.onchange = event=>{
      if(!selected||selected.status!=='Open'||!event.target.dataset.shipmentField)return;
      if(event.target.dataset.shipmentField==='date'&&!event.target.value)return;
      selected[event.target.dataset.shipmentField]=event.target.value;workspace.save();
    };
  }

  function renderReceipts(container) {
    const receipts = data().receipts;
    const selected = receipts.find(entry => entry.id === selectedReceipt) || receipts.find(entry => entry.status === 'Open') || receipts[0];
    selectedReceipt = selected?.id || '';
    const order = data().orders.find(entry => entry.id === selected?.order);
    const rows = receipts.map(entry => {
      const linked = data().orders.find(record => record.id === entry.order);
      return `<tr><td><button class="btn link" type="button" data-select-receipt="${esc(entry.id)}">${esc(entry.id)}</button></td><td>${esc(entry.order)}</td><td>${esc(endpoint(linked, 'from'))}</td><td>${esc(endpoint(linked, 'to'))}</td><td>${esc(entry.date)}</td><td>${badge(entry.status)}</td></tr>`;
    });
    const detail = selected ? panel('Receipt',group('Delivery',field('Receipt',readonly(selected.id))+field('Warehouse',readonly(order.to))+field('Ship-from Business Partner',readonly(order.from))+field('Packing Slip',textField('receipt','packingSlip',selected.packingSlip||'','text',selected.status!=='Open'))+field('Receipt Date',textField('receipt','date',selected.date,'date',selected.status!=='Open'))+field('Receipt Status',readonly(selected.status))))+
      panel('Receipt Lines',readOnlyLines(order)+`<p class="section ws-help" dir="rtl">أكد الاستلام الفعلي في مخزن الوجهة لتسجيل الكمية الواردة وإغلاق الأمر.</p>`,workspace.btn('Confirm Receipt','confirm-receipt',true,selected.status!=='Open')+workspace.btn('Open Order','open-order')):'';
    container.innerHTML = workspace.head('Warehouse Receipts', 'whinh3512m000', 'Warehousing / Inbound', '') + errorHtml() + panel('Pending and Confirmed Receipts', table(['Receipt', 'Order', 'Ship-from', 'Receiving Warehouse', 'Date', 'Status'], rows, 'No receipts. Activate a manual receipt or confirm a transfer shipment.')) + detail;
    container.onclick = event => {
      const selection = event.target.closest('[data-select-receipt]');
      if (selection) { selectedReceipt = selection.dataset.selectReceipt; error = ''; return workspace.refresh(); }
      const action = event.target.closest('[data-ws-action]')?.dataset.wsAction;
      if (action === 'open-order' && order) { selectedOrder = order.id; draft = null; navigate('warehouse-orders'); }
      if (action !== 'confirm-receipt' || selected?.status !== 'Open' || !order || order.received) return;
      if ((order.type === 'receipt' && order.status !== 'Open') || (order.type === 'transfer' && order.status !== 'Shipped')) return;
      if (order.type === 'receipt') {
        const invalid = validateOrder(order);
        if (invalid) return reportError(invalid);
      }
      for (const line of order.lines) if (line.serial && occupiedSerial(line.serial, order.id)) return reportError(`Serial ${line.serial} is already recorded in another location.`);
      const financeIssue = logWarehouseFinance(order, 'receipt', order.to);
      if (financeIssue) return reportError(financeIssue);
      order.lines.forEach(line => changeStock(order, line, order.to, 1, order.type === 'transfer' ? 'Transfer receipt' : 'Manual receipt'));
      order.received = true;
      order.status = 'Received';
      selected.status = 'Confirmed';
      commit(`${selected.id} confirmed · Inventory updated`);
    };
    container.onchange = event=>{
      if(!selected||selected.status!=='Open'||!event.target.dataset.receiptField)return;
      if(event.target.dataset.receiptField==='date'&&!event.target.value)return;
      selected[event.target.dataset.receiptField]=event.target.value;workspace.save();
    };
  }

  let inventoryWarehouse = '';
  let inventoryItem = '';

  function resetTransient() {
    draft = null;
    selectedOrder = '';
    selectedShipment = '';
    selectedReceipt = '';
    orderFilter = '';
    inventoryWarehouse = '';
    inventoryItem = '';
    error = '';
    lastWarehouseData = null;
    processSelection=new Set();processWarehouse='';processOrder='';processRun='';processReport=null;successReport=true;stageVisible=true;
  }

  function renderInventory(container) {
    const rows = warehouses.flatMap(warehouse => items.map(item => {
      const balance = readStock(warehouse.id, item.id);
      const reserved = reservedQty(warehouse.id, item.id);
      const costs = window.lnFinanceEngine?.data().itemCosts;
      const unitCost = Array.isArray(costs) ? costs.find(entry => entry.item === item.id)?.unitCost : costs?.[item.id]?.unitCost ?? costs?.[item.id];
      return { warehouse, item, balance, reserved, unitCost };
    })).filter(entry => (!inventoryWarehouse || entry.warehouse.id === inventoryWarehouse) && (!inventoryItem || entry.item.id === inventoryItem));
    const history = data().movements.filter(movement => (!inventoryWarehouse || movement.warehouse === inventoryWarehouse) && (!inventoryItem || movement.item === inventoryItem));
    const filters = `<div class="section"><div class="ws-form form-grid">${field('Warehouse', `<select id="inventory-warehouse">${renderOptions(warehouses, inventoryWarehouse, 'All warehouses')}</select>`)}${field('Item', `<select id="inventory-item">${renderOptions(items, inventoryItem, 'All items')}</select>`)}</div></div>`;
    container.innerHTML = workspace.head('Inventory 360', 'whwmd4300m000', 'Warehousing / Inventory', '') + panel('Inventory by Warehouse', filters + '<p class="section ws-help" dir="rtl">التكلفة الظاهرة قيم تدريبية قابلة للتعديل من إعدادات المالية؛ ليست تكلفة فعلية محسوبة بطريقة تقييم LN. الحركات الجديدة تسجّل Integration بحالة Logged، ثم تُوجّه وتُرحّل وتُعتمد نهائياً من المالية. الأرصدة الافتتاحية القديمة لا يُعاد ترحيلها تلقائياً.</p>' + table(['Warehouse', 'Item', 'Unit', 'On Hand', 'Reserved', 'Available', 'Training Cost / Unit (SAR)', 'Serial Numbers'], rows.map(({ warehouse, item, balance, reserved, unitCost }) => `<tr><td>${esc(warehouse.id)}</td><td><strong>${esc(item.id)}</strong><div class="hint">${esc(item.name)}</div></td><td>${esc(item.unit)}</td><td>${amount(balance.qty)}</td><td>${amount(reserved)}</td><td><strong>${amount(round(balance.qty - reserved))}</strong></td><td>${Number.isSafeInteger(unitCost) ? money(unitCost) : 'Configure cost'}</td><td>${esc(balance.serials.join(', ') || '—')}</td></tr>`))) + panel('Inventory Movement History', table(['Order', 'Date', 'Warehouse', 'Item', 'Movement', 'Serial', 'Reason'], history.map(movement => `<tr><td>${esc(movement.order)}</td><td>${esc(movement.date)}</td><td>${esc(movement.warehouse)}</td><td>${esc(movement.item)}</td><td><span class="ws-status ${movement.qty > 0 ? 'success' : 'warning'}">${movement.qty > 0 ? '+' : ''}${amount(movement.qty)}</span></td><td>${esc(movement.serial || '—')}</td><td>${esc(movement.reason)}</td></tr>`), 'No posted movements yet.'));
    container.onclick = null;
    container.onchange = event => {
      if (event.target.id === 'inventory-warehouse') inventoryWarehouse = event.target.value;
      else if (event.target.id === 'inventory-item') inventoryItem = event.target.value;
      workspace.refresh();
    };
  }

  function renderCustody(container) {
    const rows = data().custody.map(record => `<tr><td>${esc(record.id)}</td><td>${esc(showName(employees, record.employee))}<div class="hint">${esc(record.employee)}</div></td><td>${esc(showName(items, record.item))}</td><td>${amount(record.qty)}</td><td>${esc(record.serial || '—')}</td><td>${esc(record.order)}</td><td>${esc(record.assigned)}</td><td>${badge(record.status)}</td><td>${record.status === 'Assigned' ? `<button type="button" class="btn" data-return-custody="${esc(record.id)}">Return to Warehouse</button>` : esc(record.returned || '—')}</td></tr>`);
    container.innerHTML = workspace.head('Employee Custody', 'Custom training register', 'Warehousing / Equipment Custody', workspace.btn('+ New Custody Issue', 'new-custody', true)) + errorHtml() + panel('Equipment Assigned to Employees', `<p class="section ws-help" dir="rtl">سجل تدريبي يحاكي تخصيص العهد للأفراد. عند تنفيذ أمر Employee Custody يظهر الموظف والسيريال والحركة هنا؛ استخدم Return عند رد القطعة فعلياً.</p>${table(['Custody No.', 'Employee', 'Item', 'Qty', 'Serial', 'Order', 'Assigned Date', 'Status', 'Return'], rows, 'No equipment assigned. Create and process an Employee Custody Issue.')}`);
    container.onclick = event => {
      if (event.target.closest('[data-ws-action="new-custody"]')) { selectedOrder = ''; draft = formDefaults(); switchType('custody'); navigate('warehouse-orders'); return; }
      const button = event.target.closest('[data-return-custody]');
      if (!button) return;
      const record = data().custody.find(entry => entry.id === button.dataset.returnCustody);
      if (!record || record.status !== 'Assigned') return;
      if (record.serial && Object.values(data().stocks).some(stock => Object.values(stock).some(entry => entry.serials.includes(record.serial)))) return reportError('This serial is already present in stock.');
      changeStock({ id: record.order, date: dateToday() }, record, record.warehouse, 1, 'Employee custody return');
      record.returned = dateToday();
      record.status = 'Returned';
      commit(`${record.id} returned to ${record.warehouse}`);
    };
    container.onchange = null;
  }

  let overviewStatus='',overviewWarehouse='';
  function renderLineOverview(container,inbound) {
    const eligible=data().orders.filter(order=>inbound?(order.type==='receipt'||order.type==='transfer'):order.type!=='receipt');
    const records=eligible.filter(order=>(!overviewStatus||order.status===overviewStatus)&&(!overviewWarehouse||(inbound?order.to:order.from)===overviewWarehouse));
    const headings=['Order Origin','Order','Set','Order Line','Warehouse','Item','Ordered Quantity in Inventory Unit','Inventory Unit','Line Status',inbound?'Received Quantity':'Shipped Quantity',''];
    const rows=records.flatMap(order=>order.lines.map((line,index)=>`<tr><td>${esc(orderLabel(order))}</td><td>${esc(order.id)}</td><td>1</td><td>${(index+1)*10}</td><td>${esc(inbound?order.to:order.from)}</td><td>${esc(line.item)}</td><td>${amount(line.qty)}</td><td>${esc(findItem(line.item)?.unit)}</td><td>${badge(order.status)}</td><td>${(inbound?order.received:order.issued)?amount(line.qty):'0'}</td><td><button class="btn" data-select-order="${esc(order.id)}">Open Order</button></td></tr>`)).join('');
    const fields=`<div class="section"><div class="ws-form">${field('Warehouse',`<select id="wh-overview-warehouse">${renderOptions(warehouses,overviewWarehouse,'All warehouses')}</select>`)}${field('Line Status',`<select id="wh-overview-status"><option value="">All statuses</option>${['Planned','Open','Advised','Released','Staged','Shipped','Received'].map(value=>`<option ${overviewStatus===value?'selected':''}>${value}</option>`).join('')}</select>`)}</div></div>`;
    container.innerHTML=workspace.head(inbound?'Inbound Order Lines':'Outbound Line Status Overview',inbound?'whinh2110m000':'whinh2129m000','Warehousing / Orders',workspace.btn('Warehousing Orders','orders'))+panel('Selection',fields)+panel('Order Lines',table(headings,rows,'No matching order lines.'));
    container.onclick=event=>{
      const selected=event.target.closest('[data-select-order]');
      if(selected){selectedOrder=selected.dataset.selectOrder;draft=null;navigate('warehouse-orders');}
      else if(event.target.closest('[data-ws-action="orders"]'))navigate('warehouse-orders');
    };
    container.onchange=event=>{if(event.target.id==='wh-overview-status')overviewStatus=event.target.value;else if(event.target.id==='wh-overview-warehouse')overviewWarehouse=event.target.value;else return;workspace.refresh();};
  }
  function renderDashboard(container) {
    const counts=[
      ['Inbound Open',data().orders.filter(order=>(order.type==='receipt'||order.type==='transfer')&&order.status!=='Received').length,'warehouse-inbound-lines'],
      ['Outbound Open',data().orders.filter(order=>order.type!=='receipt'&&!['Shipped','Received'].includes(order.status)).length,'warehouse-outbound-lines'],
      ['Shipments Open',data().shipments.filter(shipment=>shipment.status==='Open').length,'shipments'],
      ['Receipts Open',data().receipts.filter(receipt=>receipt.status==='Open').length,'receipts']
    ];
    container.innerHTML=workspace.head('Manager Dashboard','Warehousing','Warehousing',workspace.btn('Warehousing Orders','warehouse-orders'))+
      panel('Warehouse Order Status',table(['Process','Open',''],counts.map(([label,count,route])=>`<tr><td>${label}</td><td class="numeric">${count}</td><td>${workspace.btn('Open Order Lines',route)}</td></tr>`).join('')))+
      panel('Inventory',table(['Warehouse','Items in Stock',''],warehouses.map(warehouse=>`<tr><td>${esc(warehouse.name)}</td><td>${items.filter(item=>readStock(warehouse.id,item.id).qty>0).length}</td><td>${workspace.btn('Inventory 360','inventory')}</td></tr>`).join('')));
    container.onclick=event=>{const route=event.target.closest('[data-ws-action]')?.dataset.wsAction;if(route)navigate(route);};
  }
  workspace.register('warehouse-generate-advice','Generate Outbound Advice','whinh4201m000',container=>renderAdviceProcess(container,false));
  workspace.register('warehouse-release-advice','Release Outbound Advice','whinh4202m000',container=>renderAdviceProcess(container,true));
  workspace.register('warehouse-advice','Outbound Advice','whinh4525m000',renderAdvice);
  workspace.register('warehouse-dashboard','Manager Dashboard','Warehousing Dashboard',renderDashboard);
  workspace.register('warehouse-inbound-lines','Inbound Order Lines','whinh2110m000',container=>renderLineOverview(container,true));
  workspace.register('warehouse-outbound-lines','Outbound Line Status Overview','whinh2129m000',container=>renderLineOverview(container,false));
  workspace.register('warehouse-orders', 'Warehousing Orders', 'whinh2100m000', renderOrders);
  workspace.register('shipments', 'Shipments', 'whinh4130m000', renderShipments);
  workspace.register('receipts', 'Warehouse Receipts', 'whinh3512m000', renderReceipts);
  workspace.register('inventory', 'Inventory 360', 'whwmd4300m000', renderInventory);
  workspace.register('custody', 'Employee Custody', 'Training custom register', renderCustody);
  document.getElementById('confirmReset')?.addEventListener('click', resetTransient);
})();
