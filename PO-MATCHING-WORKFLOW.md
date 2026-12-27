# Purchase order invoice matching

This desktop practice flow uses the original Purchase Invoice Entry video (Registered at65s, receipt matching at77s, Approved and Matched Lines at90s) and the official LN sessions:

- [Purchase Invoice Entry — tfacp2600m000](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/acp/tfacp2600m000.html)
- [Match Purchase Receipt Lines — tfacp2544m000](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/acp/tfacp2544m000.html)
- [Match Purchase Order Lines — tfacp2541m000](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/acp/tfacp2541m000.html)

## Supported journey

1. Select Invoice Related to Purchase Orders and a supplier/order. Sources → + PO Lines creates explicit item lines with quantities and net unit prices. Enter receipt details immediately, or use Sources → Record Receipt later. Several receipt lines can share a receipt header number.
2. Enter the supplier invoice, dates, net amount and tax code. Save Invoice registers it as **Registered** with no allocations. Merely referencing an order consumes no matching capacity.
3. Choose **Match Receipt…** or **Match Order…**. Select source lines, enter net allocation amounts and choose Match Selected. Partial matching remains Registered and shows the remainder in Amount Unassigned. Unmatch Selected releases capacity before approval.
4. Receipt matching consumes actual received, uninvoiced amounts. Order matching requires at least partial receipt of that order line and can consume the remaining order line amount. A source line cannot mix the two procedures. Unmatch first to change procedures.
5. A fully allocated net amount produces **Matched**. **Approve** creates the existing approval journal and changes the status to Approved. This explicit PO approval is required regardless of the old auto-approval profile setting. Existing saved invoice states remain intact.
6. Finalize the invoice batch through Finalization Run Number. Registration finalized before approval is supported: subsequent approval receives its own batch. Matching/approval never creates a bank payment.
7. Create a Cash transaction, enter a Bank Payment against the eligible approved and finalized invoice, Save, then Finalize the Cash batch. Partial and full payments update Inquiry only when finalized.

## Accounting and data boundaries

Net allocation remains separate from VAT:5000 net plus750 VAT gives5750 payable; match5000, not5750. Existing balanced registration, approval and cash journals are reused. Invoice totals and existing settlements are unchanged by matching.

Old amount-only orders and receipts remain clearly identified as amount-only sources. Old saved invoice aggregate matches are read as legacy allocations without inventing item, receipt-line, quantity or price details, or rewriting historical invoice totals. New matches are persisted in `invoice.matchRows`; old records need no destructive migration.

This is a bounded practice profile, not a complete procurement lifecycle. It supports exact source-price matching with quantities up to six decimal places when their value is exact in currency minor units. Price differences, exchange differences, landed cost distribution inside matching, returns, blocked receipt inspection, alternative suppliers and cross-company matching are outside this profile. No precise standalone Inquiry reference frame was supplied; it retains the existing LN-style layout and shows the actual saved allocations. The original video's automatic matching is represented by explicit manual selection, which the official sessions also support.

## Verification

`node tests/po-matching-qa.cjs` drives source/receipt creation, registration, partial matching, unmatching, full matching, approval, invoice finalization, two bank payments and Cash finalizations with mouse actions. It also checks source capacity across invoices, order versus receipt availability, fractional quantities, shared receipt headers, legacy aggregate data, date validation, atomic rejected operations and reload. Screenshots are generated with `LN_QA_SCREENSHOTS` at1440 and1920 widths.

Related regression commands: `node tests/finance-engine-qa.cjs`, `node tests/cash-flow-qa.cjs`, `node tests/finalization-qa.cjs`, `node tests/inquiry-settlement-qa.cjs`, and `node tests/tutorial-qa.cjs`.
