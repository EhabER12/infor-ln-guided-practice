# Invoice, bank entry and review workflow

This local practice application models ordinary debit invoices, direct bank receipts/payments and advance/unallocated assignments. It uses company 2000 and SAR. It does not reproduce an organization's entire configured LN installation or connect to banks.

## Sales invoicing

Save a manual header and lines, confirm selected lines, then select eligible lines through an invoicing batch. Compose produces `Ready to Print` with a temporary invoice number. Draft output displays that temporary number. Original output reserves a final invoice number and sets `Printed`. Post uses the same final number and creates the Accounts Receivable open entry and nonfinalized GL journal. The generated Sales Invoices financial batch is finalized separately through Transactions or Finalization Run Number; this does not collect cash or change the invoicing status Posted. Printing alone creates no receivable. Separate batches can invoice separate confirmed lines of a manual header. The current training composing rule groups by manual header, not the full configurable LN composing criteria.

## Purchase registration

A balanced Cost Invoice is registered as `Transactions Entered`; matched purchase-related invoices are registered as `Approved` by the no-additional-approval training profile. Registration uses the selected Purchase Invoices type in its originating batch, or creates a purchase batch for standalone entry. Finalizing registration records its journals without moving cash; any Cash lines in a mixed batch settle separately as part of that same finalization. A balanced, unheld eligible cost invoice can be paid before its registration batch is finalized. Hold Reason and configured payment approval block payment independently.

## Bank documents and finalization

Transactions contains financial batches. The reference-matched screen has Financial Batch and Batch Information field groups followed by the Transaction Types grid. Main-toolbar New Batch (`Ctrl+Insert`) creates a batch; grid New (`Ctrl+N`) adds a configured Transaction Type. Its lookup shows code, description, category and main session. Transaction Category groups configured types and is distinct from the code, but is not a separate header selector. A batch can contain multiple configured Cash and Purchase Invoices types. Grid rows describe transaction types, not invoice distribution lines. Select a row and use Transaction Entry (`Ctrl+Shift+Y` or the row arrow): Purchase Invoices opens purchase entry; Cash opens bank entry. Documents, readiness and checksum controls belong to their configured type. Finalization validates every type and document in the batch together. An unfinished new type prevents finalization until completed or canceled with Refresh. The Batch lookup opens Financial Batches (`tfgld1500m000`) in a separate dialog, with nonfinalized batches by default and an option to include finalized batches. Opening a row selects that batch in Transactions.

Purchase Transaction Entry opens the configured Purchase Invoice Entry session (`tfacp2600m000`). An empty purchase batch opens a new invoice; a populated batch opens its stored document with its actual header, amounts, matching/source and distribution details. Document Find and previous/next navigation stay within the originating batch. Save retains the just-saved document; New explicitly starts another invoice. Saved and finalized documents are read-only in this training profile, and submit/mutation controls cannot create duplicates while reviewing them. References → Invoice Inquiry remains a separate review route. Recent invoices display direct financial-batch links, including after reload. The earlier embedded invoice-document table is not part of the reference-matched Transactions screen. Control Amount is a configured checksum/control field, not the sum of invoice amounts, and may remain zero when checksums are disabled.

For bank entry, choose a permitted Cash transaction type. Each bank document retains that configured code, a separate BD number, one bank relation, and stable identified lines. New Document adds another document for the selected type within the same batch. Save Line reserves the invoice allocation without creating a finalized receipt/payment. Double-click a saved line to edit it; Save updates the existing identity and reservation. Save and Exit returns to the exact batch and type. Sidebar Bank Transactions reuses the selected Cash context or returns to Transactions for type selection. All open batches contribute to reserved amounts. References are optional and can repeat; source identities prevent duplicate posting.

Finalize validates every line, then Select Device offers Display or a local HTML File. Close before Continue changes no balances. Continue validates again, posts all lines once and allocates an independent FR run number. The audit report lists bank documents, lines, bank amounts and settlement amounts. Finalized records cannot be edited. File output downloads a local report; it does not send email or print on a production server.

Types start in **Batch Processing**. Newly posted purchase/sales/credit/integration journals enter ledger history at finalization; **Real Time Processing** exposes their Posted journals immediately. The mode is saved on each journal. Saved bank lines are drafts/reservations; this profile records and finalizes their GL journals at Continue. Sales Invoicing Post creates a Posted journal; its generated financial batch owns the separate finalization gate. Seeded historical balances are not reconstructed in the new journal view.

## Defaults and tolerances

Empty nonfinalized Transactions batches display a real Transaction Type select row immediately. Choose the configured Cash code (for example CSH), then use its row arrow to open Bank Transactions. Inputs marked Filter only search existing rows. An unentered selected type keeps its select available; entered or finalized types retain their stored code. Bank navigation without a Cash type focuses the available entry row in the originating batch.

For supplier payment practice, create a balanced invoice, finalize its registration from Finalization Run Number, then create a separate Cash batch and choose Payment Transaction in Bank Transactions. For customer receipts, Manual Sales must complete Confirm, Compose, Original and Post first. Ready to Print and Printed alone do not create an Accounts Receivable open entry. Posted invoices with an available balance appear after Receipt Transaction and the invoice-to customer are selected.

`state.workspace.finance.profile` holds training parameters. Checksums Required defaults false, so Control Amount is disabled. When enabled it must match the entered total, including an explicit zero. Dates must be real calendar dates; closed monthly periods and Block Backdating apply only when configured. Future dates are not banned globally.

Payment Difference defaults to zero permitted amount and percentage. Discount and surcharge allowance default to zero, overridable on the invoice, partner or profile. Factoring commission additionally requires a factored customer and an authorized limit. These simplified absolute allowances are training parameters, not a complete LN payment-terms and authorization engine. Overdraft is disabled by default for the sample cash/bank balances.

## Review and allocation

Use Invoice-to Business Partner Open Entries for customers and Invoice-from Business Partner Open Entries for suppliers. Finalized settlement, pending allocations and remaining invoice balance are shown separately. Receipt/Payment Details link to batch, bank document, source line, finalization run and payer/payee. Advances and unallocated funds become available after their bank batch is finalized. Their assignment creates a staged non-cash transaction; assignment finalization reduces credit and invoice balances without moving bank cash again.

## Compatibility and boundaries

The existing `invoicePaymentPractice.v1` browser storage key is retained. Schema version 3 adds transaction-type metadata to the document/source identities introduced in version 2. Single-type saved batches are normalized without replacing their documents or source identities. Historical receipts/payments are considered finalized and keep their amounts and IDs. Old Composed billing batches become Ready to Print. Already posted invoices are never renumbered or reposted.

The finance extension now supplies local transaction-type configuration, user/company type defaults, linked supplier/customer credit notes, and a bounded financial integration journal. Credit notes reserve their gross amount while Registered/Posted and reduce invoice balances only after Finalized. They never create bank receipts/payments or restore physical stock. The supported credit profile requires an original invoice with an available outstanding balance; it does not model every LN credit/refund procedure.

Not implemented: actual bank statement imports/reconciliation, anticipated payment generation, automated payment advice, foreign currencies, full tax localization, e-invoicing, production role authorization, or connection to a live General Ledger. Reference-derived codes and bank accounts are examples only. New local financial journals are a training implementation, not postings to an Infor server.

## Invoice batch finalization session

In the practice website, select the invoice's batch in **Transactions** (`tfgld1101m000`) and use **Finalize… → Select Device → Continue**. Alternatively, use **Financials → General Ledger → Finalization → Finalization Run Number** (`finalization`, tfgld1609m000) to select the batch for a finalization run. These are entry points to the same finalization operation; do not finalize a batch twice. The dedicated page defaults to nonfinalized PurchaseInvoice batches. Registering an invoice creates its registration batch; browsing the dedicated page must not create a new invoice, batch or run. Use the **Open / Finalize Batch** shortcut from the saved purchase invoice or Invoice Inquiry to select its financial batch. Inquiry's shortcut navigates to the session; it does not finalize from the inquiry itself.

Select the batch, review its linked invoice documents, amounts and readiness, then choose **Finalize… → Select Device → Display or File → Continue**. This training session finalizes one selected batch per run. Continue revalidates the whole batch and required posted, nonvoided source journals. Closed periods, incomplete accounting distribution or other validation failures block finalization. Cancel before Continue leaves journals, run numbers, cash and invoice balances unchanged. The report and finalization run identify the completed batch; finalized batches cannot be finalized again.

Purchase-registration finalization updates registration finalization and its journals without creating a payment or reducing the invoice's outstanding amount. Finalizing a Cash batch remains a separate settlement action. Purchase-related registration can be finalized while the invoice is Matched; if later approval creates a separate approval batch, the invoice shortcut selects that pending approval batch. Historical records without a linked batch are displayed as legacy records rather than generating replacement batches.

## Source references

- [Invoice status and final numbering](https://docs.infor.com/ln/2026.12/en-us/lnolh/ciolh/help/ci/sli/cisli2505m100.html)
- [Compose/Print/Post](https://docs.infor.com/ln/2026.12/en-us/lnolh/ciolh/help/ci/sli/cisli2200m000.html)
- [Bank Transactions](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/cmg/tfcmg2500m000.html)
- [Conditional control amount](https://docs.infor.com/ln/2022.x/en-us/lnolh/tfolh/help/tf/gld/tfgld1101m100.html)
- [Transaction types and update mode](https://docs.infor.com/ln/2026.10/en-us/lnolh/tfgldug/tfom000123.html)
- [Payment of a non-finalized cost document](https://docs.infor.com/ln/2026.10/en-us/lnloca/lpbrasfrug/peo1595349521572.html)
