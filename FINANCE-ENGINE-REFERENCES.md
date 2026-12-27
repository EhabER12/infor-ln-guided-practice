# Finance engine: supported training profile

## Source and version

The engine implements a bounded browser-local exercise from these supplied Infor publications:

- **Infor LN Financials User Guide for General Ledger**, U9636, version10.4.1,27October2015: accounts/dimensions pp7-12; Transaction Types, sessions/defaults pp13-16; document numbering pp19-21; period status and closure pp33-38; reversal eligibility pp41-42.
- **Infor LN Financials User Guide for Integration Mapping**, U8936, same version/date: elements, priorities, defaults, GL code and integration accounts pp11-17; setup/check/activate pp19-31; logging/mapping/posting/finalization pp33-36; periods pp37-40; posted remapping pp41-45; warehouse/PO receipt legs and company boundaries pp47-48.

Extracted source pages and reading notes are retained outside the deployed application in output/infor-finance-reading. Documents are reference material; this application never runs commands against a production LN installation.

## Transaction configuration

`window.lnFinanceEngine` persists new data in `state.workspace.finance.extended`. Existing invoices, source IDs, bank documents and settlements remain unchanged. New accounting numbers are separate `{typeCode,number,accountingDocument}` records; uniqueness is per transaction type. Number is eight digits with zero to four series positions. Fixed sequences automatically allocate; manual numbering without series requires eight digits. Used numbers are skipped even if the next-sequence configuration is reduced. Invalid category/session/series/default permissions are rejected before allocation.

PIN,PCN,SIN,SCN,CSH,JRN,INT are editable example company codes, not universal LN codes. INT is a **Journal Vouchers** transaction type enabled for integration posting (`integrationUse:true`); Integration Transactions is a process, not an invented Transaction Category. The normal manual JRN remains separate. Main/Next sessions follow the supported category table in GL pp13-15. Manual Sales Invoicing in the existing application is a different operational route from direct AR financial entry.

Transaction Entry Defaults restrict allocation for practice.user/company2000. This is a teaching permission model, not authentication or production role authorization. It supports multiple configured codes per category but one practice user/company.

History mode is recorded on each newly posted journal. `ledgerHistory()` exposes nonfinalized journals immediately for Real Time Processing and only after finalization for Batch Processing. Switching a type later does not remove a journal already included under its original history mode. `ledgerBalances()` totals account and dimension history. Invoice settlement and bank movements remain separate from ledger-history visibility.

## Noncash credit notes

The supported AP/AR exercise links a credit note to one original, open invoice for the same partner. Positive net amount plus zero/fifteen-percent tax gives a credit bounded by the invoice's unreserved outstanding gross amount. Other pending credit notes and saved-but-unfinalized bank/assignment lines reserve that amount. Credit notes use Purchase Credit Notes or Sales Credit Notes types respectively.

Registration reserves the amount but does not settle it. Post creates a balanced nonfinalized journal. Finalize settles the linked invoice exactly once. Notes do not add payment/receipt records, move cash or return physical inventory. AP postings debit supplier control and credit expense/input VAT; AR postings debit sales/output VAT and credit customer control. Control/tax accounts come from the single configured training profile; this is not a full Financial Business Partner Group selection engine.

Manual note posting to an Integration Account is rejected. Mandatory account dimensions and accounting periods are validated. This bounded implementation does not claim full LN credit-note assignment across several invoices, unallocated notes, refunds, credit-and-rebill, tax-only corrections, multiple currencies or localization.

## Operational integration and mapping

Supported event types are Warehouse Issue, Warehouse Receipt, Warehouse Transfer Issue and Warehouse Transfer Receipt. Warehouse Transfer is also accepted as a compatibility alias. Parent warehouse integration calls `validateIntegration(payload)` for every line before mutating physical inventory, then `logIntegration(payload)` with immutable source identity. The engine does not automatically map or post a logged event.

Training standard costs are explicitly seeded: DRILL-01 SAR450, METER-01 SAR850, HELMET-01 SAR25, MARBLE-01 SAR120, BOLT-M10 SAR3.50 per unit. `itemCosts` stores cents and `valuationSource: Training standard cost`. Costs are editable examples, not FIFO/MAUC/actual-cost calculations or a real inventory valuation engine. Custody is an existing nonstandard training extension and is not silently presented as a standard accounting origin.

Default mapping is an explicit example chart: Issue debits warehouse issue expense and credits inventory; Receipt debits inventory and credits receipt interim transit; Transfer Issue moves inventory to transit; Transfer Receipt moves transit to destination inventory. Warehouse Receipt is not silently mapped directly to GRNI; the supplied source distinguishes warehouse receipt and purchase-order receipt legs. Current hooks do not reproduce every PO approval or cross-company posting leg.

An initial valid scheme is Active for existing exercises. To change it, clone, edit, Check, resolve errors, add revision text and Activate. Only one version is active. Mapping looks up rules by document type/side, priority then sequence, using a configured warehouse/item/project range; same-priority overlap is rejected. Across priorities overlap permits fallback. Defaults can supply a ledger account, but their inline dimension is intentionally ignored: dimension mapping must be supplied separately via `dimensionRules`. Shared rules and configuration remain visible in the UI.

The compact exercise uses one element/range per rule, not the full LN15-element group editor, company exceptions or GL-code remapping. Account Integration flags and required dimensions are enforced. Unsupported/invalid mapping raises a stored error rather than generating a plausible but unverified posting.

Lifecycle is Logged -> Mapped -> Posted -> Finalized. Posted means a balanced **nonfinalized** GL journal exists; Finalized is this simulator's explicit GL-finalization state. No GL batch is generated merely by stock movement or Mapping. Mapping snapshots do not change when a new version is activated. Posting/finalization and source logging are idempotent; reuse of a source key with changed accounting data is rejected.

Remap accepts posted/finalized originals once, offers a mutation-free simulation, and creates a negative reversal on the original accounts plus a replacement on the currently active mapping. Both start Mapped and need Post/Finalize. Original audit links are retained. New remap records clear original journal/number/finalization metadata. Ordinary manual Reverse Entry is not used to bypass integration-account protections.

## Period boundaries

Monthly INT,GLD,ACP,ACR controls demonstrate Open,Closed,Finally Closed. Missing period rows mean Open under the training profile. Closed periods block their supported operation; Finally Closed cannot reopen. Closure rejects pending applicable documents, and final closure requires earlier defined periods of that module to be finally closed. These are bounded controls, not the full year-end closure, configurable fiscal/reporting/tax calendars, exception-request approval or next-open-period machinery.

## API

- Configuration: `data`, `types(category)`, `saveType`, `saveDefaults`, `usableType`, `allocateDocument`, `saveAccount`, `saveProfile`, `saveItemCost`, `savePeriod`, `periodCheck`.
- Credits: `availableInvoice(side,invoiceId,excludeId?)`, `pendingCredits`, `creditApplied`, `createCreditNote`, `postCreditNote`, `finalizeCreditNote`.
- Mapping: `cloneMapping`, `saveMapping`, `checkMapping`, `activateMapping`. Check returns `{status,errors,warnings}`.
- Operations: `validateIntegration` returns empty string or throws; `logIntegration`, `mapIntegration(id,{simulate})`, `postIntegration`, `finalizeIntegration`, `remapIntegration(id,{simulate,date?})`.
- History: `ledgerHistory`, `ledgerBalances`.

All mutation methods persist through workspace.save; all amount arguments are integer cents. The Node module exports the factory `(getState,persist)` for invariant tests without a DOM.

Validation: `node tests/finance-engine-qa.cjs` checks invalid setup, numbering/default permissions, no-cash AP/AR credits and over-credit reservation, snapshot mapping, separate Post/Finalize, remap net effect, period controls, history modes, source idempotency, and JSON reload.

## Direct financial-document journals

New invoice registration, bank settlement and manual invoicing hooks use `postFinancialDocument({sourceKey,sourceKind,sourceId,date,typeCode,accountingDocument?,lines})`, followed by `finalizeFinancialDocument(sourceKey)` at the appropriate finalization gate. A supplied accounting number must have been allocated for that type; otherwise the engine allocates it. Balanced integer-cents lines, account availability, dimensions, user defaults and GLD period are checked. Existing historical documents are not silently backfilled.

Ordinary direct/manual financial posting rejects integration accounts. Only the internal source kinds Manual Sales Invoicing and Purchase Invoice Approval permit integration accounts. Existing manual sales ledgers400100/400200 are integration accounts; direct AR credit allowances use nonintegration400900 in this bounded profile. PO registration uses registered-invoices220200, and the distinct approval leg uses GRNI220100 and registered invoices. Those hooks and bank deductions are tested by the application integration suite in addition to engine invariants.

Bank/cash and advance/deduction account codes in the training profile are explicit examples, not country or company universal accounts. Profile account validation preserves integration restrictions. Schemas2-4 add these fields and accounts without renumbering old documents. Discount, payment difference, factoring commission and surcharge use separate configured accounts. Shared bank document lines reserve one accounting number during bulk preflight. Purchase registration finalization preflights every journal before changing any status.

Saved bank rows remain drafts and allocation reservations until Continue records and finalizes their GL journals. Sales Invoicing Post creates its nonfinalized journal and AR open entry; the generated Sales Invoices financial batch exposes the separate Finalized state through Transactions / Finalization Run Number. See the [official invoicing-batch process](https://docs.infor.com/ln/2026.10/en-us/lnolh/cisliug/ciom000031.html). The open entry can be selected for receipt after Post; GL finalization does not settle it. Existing historical finalized sales journals are retained without reposting or inventing historical run numbers. Purchase registration/approval, credit notes and warehouse integrations also expose Posted and Finalized separately. Historical sample balances are not reconstructed as opening GL journals. A new purchase with GL history or a linked credit cannot be erased by the legacy training Void action; use the supported credit-note correction flow.

Credit-note registration passes manualNumber through to configured manual numbering. Integration-enabled Journal Voucher types require Documents in Fixed Sequence in this bounded profile because warehouse events do not offer manual financial-number entry. Saving or using an unsupported manual integration type is rejected explicitly.
