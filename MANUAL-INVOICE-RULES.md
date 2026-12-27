# Manual sales invoice behavior

This implementation covers ordinary manual debit invoices for a single training company. It does not reproduce every LN installation. Company parameters, installed components, localization and permissions determine actual LN requirements.

## Implemented behavior

- Required header inputs follow the red asterisks in the supplied screenshot: Sold-to, Invoice-to, Department, Header Entry Date/time. Operational Company is supplied by the company profile. Business partners must exist in the local customer list.
- First and Second Reference are optional. Repeated references are allowed. The simulator no longer invents a unique-reference requirement.
- A valid header can be saved without lines. New lines have permanent numbers 10, 20, 30. Deleting a line does not reuse its number.
- Each line has its own status. Select On Hold lines, then Confirm. Confirmed and processed lines cannot be edited or removed. Header fields lock when any line is confirmed; remaining On Hold lines can still be entered and processed.
- Line Details maintains quantity/pricing, manual amount, text, tax, posting account, dimension and cut-off date. Quantity and price calculate the net amount on OK. Cancel discards dialog edits. Posting account choices represent integration accounts for ordinary manual invoices.
- Editing Net Amount directly in the grid switches that line to manual-amount entry and clears quantity/pricing. Item selection uses the example catalog; choosing an item defaults its unit and description on OK. Existing saved item codes are preserved. Fractional quantities and prices are allowed; resulting net/tax amounts round to SAR precision.
- Line Details recalculates visible net, tax and gross amounts while quantity, price, amount or tax code is edited. Direct net entry clears pricing there too. Calculations remain isolated in the dialog until OK; Cancel discards them. Incomplete amounts display blank calculated totals rather than stale amounts.
- The linked Pay-by value defaults from the selected Invoice-to partner's `payBy` property, with the Invoice-to code as the backward-compatible fallback. It is retained on the manual header and resulting posted receivable.
- The Financial tab displays the configured AR control account for new invoices. Posted sources show the actual control account from their recorded sales journals, including explicit mixed or unavailable historical-account states. Sales Type labels do not invent additional control-account mappings in this single-control training profile. Bank Dimensions displays the current configured control used by its bank-journal builder.
- Batches select confirmed, unassigned lines whose cut-off date has arrived. Posting a subset creates a receivable for that subset only. Additional confirmed lines can be invoiced in a later batch. Existing documents and batches are migrated without reposting.
- Compose, Original printing and Post are ordered gates. Compose creates a temporary invoice number and Ready to Print status. Original printing reserves the final number; Post retains it and creates the receivable and a nonfinalized sales GL journal in a generated financial batch. Draft output cannot satisfy the Original-print gate. Receivables become available for bank allocation after posting; financial-batch finalization is a separate GL action, not a prerequisite invented for receipt selection.
- Open the generated financial batch from the posted invoice or Invoice-to Open Entries, then use Transactions or Finalization Run Number to finalize it. This leaves the invoicing status Posted, retains the invoice's open balance and moves no cash. A customer receipt uses its own Cash batch; its finalization changes the collected and outstanding amounts. Inquiry distinguishes invoicing status, financial finalization, pending receipts and finalized settlement.
- Existing posted numbers and receipts are retained. Where a historical sales journal was already finalized by the old implementation, its financial-batch trail is marked as historical; no new finalization run or accounting entry is invented. Historical invoices without journals are not silently reposted.
- Bank document entry, finalization, pending allocations and the review pages are documented in [WORKFLOW-RULES.md](WORKFLOW-RULES.md).
- Posted invoice previews use the actual line subset. Partial receipt reduces the resulting document balance, not the remaining unbilled lines.

## Company profile assumptions

The example profile uses company 2000, department AO2000, SAR, Saudi tax country and codes 0/15, with zero or 15 percent rates, and two example integration accounts. These are training master data, not universal LN codes. Customer properties can supply linked Invoice-to, payment terms/method, sales type and address; old code/name-only customers retain profile defaults. Rates and country are intentionally limited to this profile. Access is local browser storage, not production authorization.

## Explicit scope limits

This manual sales screen retains its ordinary positive debit-invoice profile. Linked AP/AR credit notes are supplied in the separate Credit Notes session; they do not turn negative manual-sales grid lines into a universal correction flow. The finance extension supplies a bounded local integration mapping/journal model and configurable purchase-approval profile. Tax-only/correction scenarios, fixed asset disposal, multiple currencies, multiple company calendars, withholding, legal tax registrations, localization/e-invoicing integrations and intrastat remain outside this exercise. GL Code remains disabled because Use General Ledger Code is off. Direct Processing is not offered without its configured batch template and invoicing options. This simulator must not be described as an exact copy of all LN logic.

## References

- [Manual Sales Invoice header](https://docs.infor.com/ln/2026.12/en-us/lnolh/ciolh/help/ci/sli/cisli2620m000.html)
- [Manual Sales Invoice Lines](https://docs.infor.com/ln/2026.11/en-us/lnolh/ciolh/help/ci/sli/cisli2125m000.html)
- [Manual processing and direct processing](https://docs.infor.com/ln/2023.x/en-us/lnolh/ciolh/ciom000012.html)
- [Parameter-dependent posting setup](https://docs.infor.com/ln/2026.x/en-us/lnolh/cisliug/ciom000040.html)
- [Processing the invoicing batch: AR open entries and nonfinalized Financials transactions](https://docs.infor.com/ln/2026.10/en-us/lnolh/cisliug/ciom000031.html)
- [Post Invoices: Printed is required](https://docs.infor.com/ln/2026.12/en-us/lnolh/ciolh/help/ci/sli/cisli3200m000.html)
