/* Balanced journals for the supported local invoice and settlement profile. */
'use strict';
(() => {
  const engine = () => window.lnFinanceEngine;
  const profile = () => engine().data().profile;
  const accountCode = value => String(value || '').trim().split(/\s/)[0];
  const line = (account, debit = 0, credit = 0, dimension = '') => ({account: accountCode(account), debit, credit, dimension});
  const row = (sourceKey, sourceKind, sourceId, date, typeCode, accountingDocument, lines) => ({sourceKey, sourceKind, sourceId, date, typeCode, accountingDocument, lines: lines.filter(l => l.debit || l.credit)});

  function purchase(invoice) {
    const p = profile();
    const lines = invoice.type === 'cost'
      ? invoice.lines.map(l => line(l.account, l.amount, 0, l.dimension || ''))
      : [line(p.registeredInvoices, invoice.net)];
    if (invoice.tax) lines.push(line(p.inputTax, invoice.tax));
    lines.push(line(p.apControl, 0, invoice.total));
    return {...row(`purchase-registration:${invoice.id}`, 'Purchase Invoice', invoice.id, invoice.date, invoice.typeCode || 'PIN', invoice.accountingDocument || '', lines), manualNumber: invoice.manualNumber || ''};
  }

  function approval(invoice) {
    const p = profile();
    return {...row(`purchase-approval:${invoice.id}`, 'Purchase Invoice Approval', invoice.id, invoice.date, invoice.typeCode || 'PIN', invoice.accountingDocument || '', [line(p.invoiceAccrual, invoice.net), line(p.registeredInvoices, 0, invoice.net)]), manualNumber: invoice.manualNumber || ''};
  }

  function sales(document, invoiceLines) {
    const p = profile();
    const totalNet = invoiceLines.reduce((sum, l) => sum + cents(l.net), 0);
    const totalTax = invoiceLines.reduce((sum, l) => sum + Math.round(cents(l.net) * l.tax / 100), 0);
    const lines = [line(p.arControl, totalNet + totalTax), ...invoiceLines.map(l => line(l.ledger, 0, cents(l.net), l.dimension || ''))];
    if (totalTax) lines.push(line(p.outputTax, 0, totalTax));
    return {...row(`sales-invoice:${document.number}`, 'Manual Sales Invoicing', document.number, document.date, document.typeCode || 'SIN', document.accountingDocument || '', lines), manualNumber: document.manualNumber || ''};
  }

  function bank(transaction, batch) {
    const p = profile();
    const doc = batch.documents.find(d => d.id === transaction.documentId);
    let lines;
    if (transaction.type === 'assignment') {
      const credit = transaction.side === 'ar'
        ? state.workspace.finance.credits.find(c => c.id === transaction.creditId)
        : state.payments.find(c => c.id === transaction.creditId);
      if (!credit) throw Error('The source advance or unallocated payment is unavailable.');
      const debit = transaction.side === 'ar' ? (credit.type === 'advanceReceipt' ? p.customerAdvance : p.customerUnallocated) : p.apControl;
      const creditAccount = transaction.side === 'ar' ? p.arControl : (credit.type === 'advance' ? p.supplierAdvance : p.supplierUnallocated);
      lines = [line(debit, transaction.amount), line(creditAccount, 0, transaction.amount)];
    } else if (transaction.type === 'journal') {
      lines = transaction.direction === 'deposit'
        ? [line(p.bankAccount, transaction.amount), line(p.cashAccount, 0, transaction.amount)]
        : [line(p.cashAccount, transaction.amount), line(p.bankAccount, 0, transaction.amount)];
    } else if (transaction.type === 'payment' || transaction.type === 'receipt') {
      const d = transaction.deductions || {};
      const settled = transaction.amount + (d.discount || 0) + (d.difference || 0) + (d.commission || 0) - (d.surcharge || 0);
      lines = transaction.type === 'payment'
        ? [line(p.apControl, settled), line(p.bankAccount, 0, transaction.amount)]
        : [line(p.bankAccount, transaction.amount), line(p.arControl, 0, settled)];
      const outbound = transaction.type === 'payment';
      for (const [key, account] of [['discount', p.discountAccount], ['difference', p.paymentDifferenceAccount], ['commission', p.factoringAccount], ['surcharge', p.surchargeAccount]]) {
        if (!d[key]) continue;
        const debit = key === 'surcharge' ? outbound : !outbound;
        lines.push(line(account, debit ? d[key] : 0, debit ? 0 : d[key]));
      }
    } else if (transaction.type === 'advance' || transaction.type === 'unallocated') {
      lines = [line(transaction.type === 'advance' ? p.supplierAdvance : p.supplierUnallocated, transaction.amount), line(p.bankAccount, 0, transaction.amount)];
    } else if (transaction.type === 'advanceReceipt' || transaction.type === 'unallocatedReceipt') {
      lines = [line(p.bankAccount, transaction.amount), line(transaction.type === 'advanceReceipt' ? p.customerAdvance : p.customerUnallocated, 0, transaction.amount)];
    } else throw Error('This bank transaction has no supported journal profile.');
    return {...row(`bank:${transaction.sourceKey}`, transaction.type === 'assignment' ? 'Advance Assignment' : 'Bank Transaction', transaction.documentId, transaction.date, transaction.typeCode || doc?.typeCode || batch.typeCode || 'CSH', doc?.accountingDocument || '', lines), manualNumber: doc?.manualNumber || batch.manualNumber || '', numberGroup: transaction.documentId};
  }

  function validateAll(rows) {
    if (!engine()) return;
    engine().validateFinancialDocuments(rows);
  }
  function postAll(rows, finalize = false) {
    if (!engine()) return;
    validateAll(rows);
    for (const payload of rows) {
      engine().postFinancialDocument(payload);
      if (finalize) engine().finalizeFinancialDocument(payload.sourceKey);
    }
  }
  function finalizePurchase(invoice) {
    if (!engine()) return;
    for (const sourceKey of [`purchase-registration:${invoice.id}`, `purchase-approval:${invoice.id}`]) {
      if (engine().data().journals.some(j => j.sourceKey === sourceKey)) engine().finalizeFinancialDocument(sourceKey);
    }
  }
  function finalizeSales(invoice) {
    if (!engine()) return;
    const id = typeof invoice === 'string' ? invoice : invoice.number || invoice.id;
    engine().finalizeFinancialDocument(`sales-invoice:${id}`);
  }
  window.lnFinancialJournals = {purchase, approval, sales, bank, validateAll, postAll, finalizePurchase, finalizeSales};
})();
