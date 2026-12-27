# Infor LN Guided Practice

A standalone browser training workspace for invoices, payments, customer billing, and project warehouse issues.

The guided practice menu walks through nine processes:

- Supplier purchase order invoice and payment
- Expense invoice and payment
- Customer invoice and receipt
- Project material issue and shipment
- Create and activate a project
- Preview and print invoices and related documents
- Configure financial transaction types and user defaults
- Register, post and finalize supplier/customer credit notes
- Map, post and finalize warehouse integration transactions

Open `index.html` locally or use the published GitHub Pages site. No build step or backend is required. Practice records are saved in your browser's local storage.

Invoice Inquiry shows settlement status, finalized settled amount, outstanding balance and pending allocations separately. Its related documents trace each settlement to its batch; saved bank entries reduce the invoice balance after finalization. Finalized supplier credit notes are included in settlement totals.

## Manual sales posting and financial finalization

Manual Sales Invoice follows Save → Confirm → Compose → Original Print → Post. Post creates the AR open entry and a nonfinalized sales journal in a generated financial batch. Open its Financial Batch link from Manual Sales, Invoicing 360 or Invoice-to Open Entries, then finalize through Transactions or Finalization Run Number. This leaves the invoice Posted and outstanding; it does not collect money. Posted open entries can be selected in Bank Transactions before financial-batch finalization. Each Cash receipt has its own finalization, after which settled and outstanding amounts change. Inquiry shows invoicing status, financial batch/status/run, pending allocations and partial/full settlement separately.

Historical invoices and already finalized sales journals retain their identities and amounts without reposting or invented run numbers. See [manual sales rules and official references](MANUAL-INVOICE-RULES.md). Run `node tests/manual-sales-finalization-qa.cjs` for multi-invoice posting, atomic failure, period checks, separate finalization and legacy migration. Run `node tests/invoice-bank-journey-qa.cjs` for the actual invoice-to-bank partial/full receipt flow; `LN_QA_URL` targets a published copy using isolated browser storage.

## Validation

With Node.js 22+ and Google Chrome installed:

```sh
node tests/finance-engine-qa.cjs
node tests/finance-extension-qa.cjs
node tests/finance-ui-qa.cjs
node tests/print-qa.cjs
node tests/project-qa.cjs
node tests/tutorial-qa.cjs
node tests/purchase-invoice-qa.cjs
node tests/workflow-qa.cjs
node tests/inquiry-settlement-qa.cjs
node tests/warehouse-workflow-qa.cjs
```

Set `CHROME_PATH` if Chrome is installed at a custom location.

GitHub Pages publishes the root of the `main` branch. Push updates to this repository to publish them.

This is an independent training simulator. It does not connect to a live ERP system.

Purchase invoice layout and workflow sources are recorded in [PURCHASE-INVOICE-REFERENCES.md](PURCHASE-INVOICE-REFERENCES.md).

Project creation sources and the supported training profile are recorded in [PROJECT-REFERENCES.md](PROJECT-REFERENCES.md).

Invoice/report preview and print workflows are documented in [PRINT-REFERENCES.md](PRINT-REFERENCES.md).

Finance configuration, balanced journals, period controls, credit notes, mapping versions and supported boundaries are documented in [FINANCE-ENGINE-REFERENCES.md](FINANCE-ENGINE-REFERENCES.md). Company 2000, SAR, account codes and training standard costs are explicit exercise examples. Historical seeded balances are retained without reconstructing opening GL journals.

## Invoice batch finalization

Use Transactions to select the invoice's registration/approval batch, then Finalize → Select Device → Continue. Alternatively, open Financials → General Ledger → Finalization → Finalization Run Number, or Accounts Payable → Finalization Run Number, to select a batch for a run. Saved invoices and Invoice Inquiry also link directly to their registration/approval batch. These routes perform the same finalization operation. This local training profile finalizes one batch per run; invoice registration finalization does not record payment or reduce outstanding balances. The page uses current LN session fields and the platform toolbar/grid conventions documented in [FINALIZATION-REFERENCES.md](FINALIZATION-REFERENCES.md).

Transactions follows the LN reference frames: compact toolbar, Financial Batch and Batch Information field groups, and the Transaction Types grid. Main New Batch (`Ctrl+Insert`) creates the batch; grid New (`Ctrl+N`) adds a configured type through a code/description/category/session lookup. Multiple Cash and Purchase Invoices types can share a batch. Select the relevant row and choose Transaction Entry (`Ctrl+Shift+Y` or its arrow). Each type retains its own document scope, readiness and checksum control. The whole batch is validated and finalized together.

Use the Batch lookup to open the separate Financial Batches dialog and select a batch. It defaults to nonfinalized batches with an option to include finalized records. Recent invoices also show a direct link to their exact financial batch. Purchase Transaction Entry opens the actual Purchase Invoice Entry (`tfacp2600m000`): new entry for empty batches, or the stored invoice and its distribution for populated batches. Document Find and previous/next navigation are limited to the originating batch. Save retains the saved invoice; New explicitly starts another document. Saved and finalized views are read-only in this training scope; full production editing is not implemented. References → Invoice Inquiry remains separate. Control Amount is a checksum/control field, not the invoice total. Main-page styling is checked against actual Transactions screenshots; lookups use official field definitions, and the existing training shell/company are retained.

Run `node tests/finalization-qa.cjs` to check the complete invoice-batch journey, cancellation, period and journal validation, separate approval runs, legacy records, and unchanged cash/payment balances.

Run `node tests/transactions-qa.cjs` to check reference-matched controls, configured-code selection, Cash/purchase navigation, separate batch lookup, readiness, legacy-code recovery, and finalized read-only behavior. Set `LN_QA_URL` to run these checks against a published copy using isolated browser storage.

## Cash and bank entry

An empty batch immediately displays a Transaction Type dropdown. Choose `CSH · Cash` there and use the row arrow to open Bank Transactions. The inputs labelled Filter search existing rows only. Selecting Bank without a Cash type returns to and focuses the actual entry row.

Choose a configured Cash type in Transactions, open Transaction Entry, select the bank and transaction kind, then enter the business partner, open invoice and amount. Bank documents display their configured type code. Double-click a saved line to edit it without replacing its identity or reserving the invoice twice. Save and Exit returns to the exact batch/type. Finalize remains in the Transactions top toolbar and Actions menu: select a device, then Continue to post once. Cancel before Continue leaves balances unchanged. Sidebar Bank Transactions reuses a selected Cash context or returns to Transactions for selection.

Run `node tests/cash-flow-qa.cjs` for keyboard and lookup creation, mixed Cash/purchase batches, multiple Cash codes and documents, saved-line maintenance, per-type controls, cancellation, finalization and reload. Version 3 normalizes existing single-type browser records while preserving their IDs and source identities. Anticipated transactions and bank reconciliation remain outside this direct-entry training profile; unsupported controls are disabled.

Run `node tests/invoice-bank-journey-qa.cjs` for mouse-driven source creation through the actual forms: Cost Invoice → dedicated Finalization → separate Cash Payment; Manual Sales → Confirm → Compose → Original → Post → separate Cash Receipt. The test checks the actual receipt dropdown excludes unposted sales invoices, settles the newly posted invoice and retains results after reload. `LN_QA_URL` supports the published site with isolated test storage.
