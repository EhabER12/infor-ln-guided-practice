# Invoice batch finalization references

## Official LN 2026.12 sessions

- [Transactions (tfgld1101m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/gld/tfgld1101m000.html): financial batch entry and transaction-type selection, entry into the session for the selected type, with nonfinalized batches shown by default.
- [Transaction Types (tfgld0511m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/gld/tfgld0511m000.html): transaction categories group configured transaction types and determine processing. Main/next sessions belong to the configured type; the category is distinct from its code and from the invoice matching type. Checksums, when required, compare transaction totals against Control Amount before finalization.
- [Processing the ISD invoice](https://docs.infor.com/ln/2026.10/en-us/lnloca/lpindlocug/gtc1742289900402.html), steps 38–41: corroborates the direct Purchase Invoice Entry save/exit → Transactions Finalize → Select Device Continue route. This localized procedure is evidence for that navigation, not a generic ISD tax workflow implemented in the practice app.
- [Finalization Run Number (tfgld1609m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/gld/tfgld1609m000.html): selecting eligible batches for finalization. Batch Status must be Ready, Finalization Status Free, and the user authorized. Its header describes the fiscal year, run identity/status, creation and finalization metadata.
- [Batches by Finalization Run (tfgld1100m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/gld/tfgld1100m000.html): the run's batch-selection grid, with batch identity, dates, reference, status and accounting periods. Finalization states include Free, Selected for Finalization, Finalized Successfully and Errors.
- [Financial Batches (tfgld1500m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/gld/tfgld1500m000.html): batch-status overview; opening a batch enters Transactions.
- [Purchase Invoice Entry (tfacp2600m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/acp/tfacp2600m000.html): the configured purchase-invoice main session. The transaction type chosen in Transactions and the document number identify the invoice; the session contains its header, tax, source/matching and accounting-distribution details.
- [Purchase-Invoice Details (tfacp2500m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/acp/tfacp2500m000.html): documented invoice-document lookup fields, including transaction type/document, Invoice Type, Invoice-from Business Partner and Search Key. These definitions do not establish an exact lookup screenshot.

## Visual evidence

`artifacts/infor-ln-accounting/bank-transactions/14-open-cash-batch-full-screen.png` and `15-finalize-cash-batch-full-screen.png` are original full-screen LN Transactions frames from the previously collected Cash Management training material. They establish the compact toolbar with Finalize, left Financial Batch and right Batch Information field groups, lower blue-underlined Transaction Types tab, filter row, pale-blue selected row and muted status chips.

These are Cash-batch frames, not screenshots of purchase-invoice registration finalization or tfgld1609m000. The new run page follows the same LN session styling and the current official field definitions. No original full-frame screenshot of tfgld1609m000 was independently verified; the page must not be presented as an exact screenshot reproduction of every company configuration.

## Transactions reference matching

The Transactions page uses those actual frames as its visual reference: compact command toolbar, Financial Batch and Batch Information field groups, blue-underlined Transaction Types tab, code/description/status/control/user/message grid, pale-blue selection and status pills. The lower Transaction Types grid is the page's only transaction grid. The earlier Purchase Invoice Documents table, embedded Financial Batches disclosure, readiness banner, category/manual-number header fields and training-help strip were custom additions and have been removed from this page.

The configured Transaction Type determines its category and entry session. Transaction Category and invoice matching type remain separate accounting concepts, but category is not an extra header selector on this reference-matched screen. Financial Batches is a distinct documented session rather than an additional grid on Transactions. Its source below is the official session description; the available original frames establish Transactions, not every detail of a batch-selection lookup.

Purchase Transaction Entry opens the actual Purchase Invoice Entry session with the batch's saved document, rather than redirecting to Purchase Invoice Inquiry. The native invoice document lookup and first/previous/next/last controls are visible in the original invoice frame embedded in `cost-invoice/02-full-cost-invoice-screen.png`. Document navigation is scoped to the originating financial batch. The training app shows saved documents read-only and keeps New as the explicit next-document action; it does not implement production's complete saved-invoice editing behavior.

The app retains its existing shell and company 2000 training records. The reference shows another company's CloudSuite shell and configured codes; its user, company, permissions, labels and numbering are not copied as production data. This comparison does not establish exactness across every LN version, personalization or theme.

`cost-invoice/07-check-summary-finalize.png` is a composite teaching sheet. Its Summary/Amount Unassigned guidance comes from invoice-entry material, while its Transactions/Finalize illustration uses the separate Cash frame. Existing `training-workspace/` images depict this simulator and are not primary platform evidence.

## Accounting boundary

Invoice registration-batch finalization and cash settlement are separate actions. The simulator's existing purchase-registration/approval journals are finalized through the financial-batch path. This action must not create a payment or reduce an invoice's outstanding balance. Its normal bank-batch finalization remains the settlement path. Real-company finalization permissions and period configuration can differ from this local training profile.

## Native Cash-entry sequence and evidence

The official Transactions instructions distinguish main-toolbar **New Batch** (`Ctrl+Insert`) from **New** on Transaction Types (`Ctrl+N`). The selected configured type opens its entry session through **Transaction Entry** (`Ctrl+Shift+Y`). Cash is the category of a configured company code; `CSH`, the sample site's code, and `C01`, the video's example, are not universal LN codes.

The original embedded frame in `bank-transactions/01-open-bank-transactions.png` contains a C01 row and a second blank transaction-type row in the same batch. This establishes that restricting the entire batch to a single row is not faithful to that reference. [Transaction Types within a batch (tfgld1101m100)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/gld/tfgld1101m100.html) defines the type-level locking status, conditional control amount, user and status message.

[Bank Transactions (tfcmg2500m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/cmg/tfcmg2500m000.html) defines Document type as the selected Cash transaction-type code and documents double-clicking a saved line to open its details. The original `11-receipt-line-full-screen.png` shows the compact command toolbar, Document/Bank groups, Lines/Deductions tabs and horizontal line grid. Composite sheets 02–04 explain toolbar actions but are secondary evidence; their added Arabic annotations are not native screen content.

The direct-settlement sequence is **Transactions → Cash type → Bank Transactions → Payment/Receipt line → Save and Exit → originating Transactions batch → Finalize → Select Device → Continue → report**. The [finance-settlement procedure](https://docs.infor.com/ln/2026.10/en-us/lnloca/lpbrasfrug/peo1595349521572.html) corroborates this sequence using that company's ABN code; its localized accounting settings are not universal defaults. Original frames 14 and 15 establish that Finalize is gray for an empty Free batch and available after saved transactions make the batch Ready. An extra finalization panel on Transactions is not evidenced.

Anticipated payment/receipt reconciliation, external bank-statement import and localization-dependent tax fields require additional processes and configuration. Their existence in the official documentation is not evidence that the training site's direct-settlement model implements them. Beginning/closing bank balances are conditional on transaction-type currency and calculation settings; the available original bank frame does not require adding them as unconditional header fields.
