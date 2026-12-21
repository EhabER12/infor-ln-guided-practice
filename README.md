# Infor LN Guided Practice

A standalone browser training workspace for invoices, payments, customer billing, and project warehouse issues.

The guided practice menu walks through six processes:

- Supplier purchase order invoice and payment
- Expense invoice and payment
- Customer invoice and receipt
- Project material issue and shipment
- Create and activate a project
- Preview and print invoices and related documents

Open `index.html` locally or use the published GitHub Pages site. No build step or backend is required. Practice records are saved in your browser's local storage.

## Validation

With Node.js 22+ and Google Chrome installed:

```sh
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
