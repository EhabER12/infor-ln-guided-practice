/* Explicit purchase order/receipt allocations. Amounts are integer minor currency units. */
(() => {
  'use strict';
  const esc=escapeHtml;
  const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
  function quantityAmount(quantity,price){const amount=Math.round(quantity*price);return Number.isFinite(quantity)&&quantity>=0&&Math.abs(quantity*1e6-Math.round(quantity*1e6))<1e-7&&Number.isSafeInteger(amount)&&Math.abs(quantity*price-amount)<1e-7?amount:NaN;}
  function rows(order){
    if(order.orderLines?.length)return order.orderLines;
    return [{id:'legacy',position:'—',item:'',description:order.description+' (amount-only source)',amount:order.net,quantity:null,price:null}];
  }
  function matches(invoice){
    if(Array.isArray(invoice.matchRows))return invoice.matchRows;
    // Old saved invoices had only an aggregate allocation. Keep that fact, not invented receipt detail.
    return invoice.type==='po'&&invoice.poId&&invoice.registrationStatus!=='Registered'?[{id:'legacy-'+invoice.id,order:invoice.poId,line:'legacy',mode:invoice.matchMode||'order',amount:invoice.net,legacy:true}]:[];
  }
  const total=invoice=>matches(invoice).reduce((sum,row)=>sum+row.amount,0);
  function allocations(order){return state.invoices.filter(i=>!i.voided&&i.type==='po').flatMap(i=>matches(i).filter(r=>r.order===order.id));}
  function candidates(invoice,mode){
    if(!['order','receipt'].includes(mode))throw Error('Choose Match Receipt or Match Order.');
    const order=state.orders.find(o=>o.id===invoice.poId&&o.type==='po');
    if(!order||order.supplier!==invoice.supplier)throw Error('Choose a purchase order for the invoice supplier.');
    const used=allocations(order),legacy=used.filter(r=>r.legacy).reduce((s,r)=>s+r.amount,0);
    return rows(order).flatMap(line=>{
      const allocated=used.filter(r=>r.line===line.id&&!r.legacy),incompatible=allocated.some(r=>r.mode!==mode)||used.some(r=>r.legacy&&r.mode!==mode);
      const receipts=(order.receipts||[]).filter(r=>!r.lineId||r.lineId===line.id);
      const received=receipts.reduce((s,r)=>s+r.amount,0);
      const unavailableReason=incompatible?'This source line already uses '+(mode==='receipt'?'Order':'Receipt')+' matching. Use Match '+(mode==='receipt'?'Order':'Receipt')+'… for this source, or choose another eligible source.':!received?'Record a goods receipt before matching this order line.':'';
      if(mode==='order')return [{key:line.id,line,order,mode,receipt:null,unavailableReason,available:incompatible||!received?0:Math.max(0,line.amount-allocated.reduce((s,r)=>s+r.amount,0)-legacy)}];
      let legacyRemaining=legacy;
      return receipts.map((receipt,index)=>{const key=receipt.id||receipt.reference||'receipt-'+index,consumed=Math.min(legacyRemaining,receipt.amount);legacyRemaining-=consumed;return {key:line.id+'/'+key,line,order,mode,unavailableReason,receipt:{...receipt,id:key},available:incompatible?0:Math.max(0,receipt.amount-consumed-allocated.filter(r=>r.receipt===key).reduce((s,r)=>s+r.amount,0))};});
    });
  }
  function mutable(invoice){
    if(!invoice||invoice.type!=='po'||invoice.voided)throw Error('Choose a registered purchase order invoice.');
    if(invoice.registrationStatus==='Approved'||invoice.approvalFinalized)throw Error('This approved invoice cannot be matched or unmatched.');
  }
  function match(invoiceId,mode,selections){
    const invoice=state.invoices.find(i=>i.id===invoiceId);mutable(invoice);
    if(!Array.isArray(selections)||!selections.length)throw Error('Select at least one source line.');
    const existing=matches(invoice);if(existing.some(r=>r.mode!==mode))throw Error('Unmatch existing allocations before changing matching procedure.');
    const available=candidates(invoice,mode),keys=new Set(),added=[];
    for(const selection of selections){
      const source=available.find(r=>r.key===selection.key),amount=selection.amount;
      if(!source||keys.has(selection.key)||!Number.isSafeInteger(amount)||amount<=0||amount>source.available||(source.line.price&&!Number.isFinite(quantityAmount(amount/source.line.price,source.line.price))))throw Error('Match a positive amount within the available source line balance; item quantities support six decimal places at the source price.');keys.add(selection.key);
      added.push({id:invoice.id+'-M'+((invoice.nextMatch||1)+added.length),order:invoice.poId,line:source.line.id,position:source.line.position,item:source.line.item,description:source.line.description,mode,receipt:source.receipt?.id||'',receiptLine:source.receipt?.line||'',packingSlip:source.receipt?.packingSlip||'',amount,quantity:source.line.price?amount/source.line.price:null});
    }
    if(total(invoice)+added.reduce((s,r)=>s+r.amount,0)>invoice.net)throw Error('Matched amount cannot exceed invoice net amount.');
    invoice.matchRows=[...existing,...added];invoice.nextMatch=(invoice.nextMatch||1)+added.length;invoice.matchMode=mode;invoice.registrationStatus=total(invoice)===invoice.net?'Matched':'Registered';store();return invoice;
  }
  function unmatch(invoiceId,ids){const invoice=state.invoices.find(i=>i.id===invoiceId);mutable(invoice);if(!ids?.length||ids.some(id=>!matches(invoice).some(r=>r.id===id)))throw Error('Select matched lines to unmatch.');invoice.matchRows=matches(invoice).filter(r=>!ids.includes(r.id));invoice.matchMode=invoice.matchRows[0]?.mode||null;invoice.registrationStatus=total(invoice)===invoice.net?'Matched':'Registered';store();return invoice;}
  function createSource({id,supplier,description,date,lines}){
    if(!id||state.orders.some(o=>o.id===id)||!state.suppliers.some(s=>s.code===supplier)||!description||!validDate(date)||!Array.isArray(lines)||!lines.length)throw Error('Enter a unique order, supplier, date and item lines.');
    const orderLines=lines.map((line,index)=>{const amount=quantityAmount(line.quantity,line.price);if(!line.item||line.quantity<=0||!Number.isSafeInteger(line.price)||line.price<=0||!Number.isFinite(amount)||amount<=0)throw Error('Each order line needs an item, positive quantity (up to six decimals) and unit price with an exact currency amount.');return {...line,id:String((index+1)*10),position:(index+1)*10,amount};});
    if(!Number.isSafeInteger(orderLines.reduce((s,l)=>s+l.amount,0)))throw Error('Order amount exceeds the supported currency range.');
    const order={id,type:'po',supplier,description,date,net:orderLines.reduce((s,l)=>s+l.amount,0),received:0,receipts:[],orderLines};state.orders.push(order);store();return order;
  }
  function receive({orderId,lineId,quantity,id,date,packingSlip=''}){
    const order=state.orders.find(o=>o.id===orderId&&o.type==='po'),line=order?.orderLines?.find(l=>l.id===lineId);
    const already=order?.receipts.filter(r=>r.lineId===lineId).reduce((s,r)=>s+(r.quantity||0),0)||0;
    const amount=line?quantityAmount(quantity,line.price):NaN;
    if(!line||!id||order.receipts.some(r=>r.id===id&&r.lineId===lineId)||!Number.isFinite(quantity)||quantity<=0||quantity+already>line.quantity+1e-9||!Number.isFinite(amount)||amount<=0||!validDate(date)||date<order.date)throw Error('Enter a unique receipt/line, valid date and quantity within the remaining order line.');
    const receipt={id,reference:id,lineId,line:line.position,date,packingSlip,quantity,amount};order.receipts.push(receipt);order.received+=receipt.amount;store();return receipt;
  }
  const heads=['Matching Type','Logistic Company','Order Type','Order','Position','Receipt','Receipt Line','Packing Slip','Quantity','Order Amount (SAR)'];
  function matchedMarkup(invoice){return '<div class="table-wrap"><table class="data-table"><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+ (matches(invoice).map(r=>'<tr><td>'+esc(r.mode==='receipt'?'Receipt':'Order')+(r.legacy?' (legacy amount-only)':'')+'</td><td>2000</td><td>Purchase</td><td>'+esc(r.order)+'</td><td>'+esc(r.position??'—')+'</td><td>'+esc(r.receipt||'—')+'</td><td>'+esc(r.receiptLine||'—')+'</td><td>'+esc(r.packingSlip||'—')+'</td><td>'+esc(r.quantity??'—')+'</td><td>'+money(r.amount)+'</td></tr>').join('')||'<tr><td colspan="10" class="empty">No matched lines.</td></tr>')+'</tbody></table></div>';}
  window.lnPOMatching={rows,matches,total,candidates,match,unmatch,createSource,receive,matchedMarkup};
})();
