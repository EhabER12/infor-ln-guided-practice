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

The Transactions grid displays the configured Transaction Type code and description. Transaction Category is separate: Purchase Invoices opens purchase entry, while Cash opens bank entry. Grid rows represent transaction types rather than invoice cost distributions. This training profile supports one category/type per batch; use the batch list to distinguish invoice registration from bank settlement.

Run `node tests/finalization-qa.cjs` to check the complete invoice-batch journey, cancellation, period and journal validation, separate approval runs, legacy records, and unchanged cash/payment balances.

Run `node tests/transactions-qa.cjs` to check configured codes, category selection, Cash/purchase navigation, readiness, legacy-code recovery, and finalized read-only behavior. Set `LN_QA_URL` to run these checks against a published copy using isolated browser storage.
