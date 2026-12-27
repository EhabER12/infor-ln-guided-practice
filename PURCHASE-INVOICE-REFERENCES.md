# Purchase invoice session references

## Visual source

The entry page now includes selected-type decision help and an expandable four-type comparison, separate from the configured Transaction Type code/category. Customer invoicing and linked credit notes navigate to their own sessions; reading the comparison creates no financial records.

The [official Purchase Invoice Entry definition](https://docs.infor.com/ln/2026.x/en-us/lnolh/tfolh/help/tf/acp/tfacp2600m000.html) distinguishes cost-invoice accounting distribution from purchase/freight/landed-cost matching. Classification follows the linked source: a service or expense with a PO still uses PO matching. Freight uses transport sources in Freight; a landed-cost-only invoice matches existing landed-cost lines. A PO invoice may also contain supplier landed costs. The word "shipping" alone does not establish classification.

The [Accounts Payable guide, LN10.7](https://docs.infor.com/ln/10.7/en-us/useradminlist/ln_10.7_tfacpug__en-us_60530.pdf), pp39 and42, supports these processing distinctions. The simulator now supports explicit PO item lines, quantities, prices, receipt identities and persistent manual order/receipt allocations against one source order per invoice. Legacy sources remain clearly identified as amount-only; Freight and Landed Costs retain aggregate amount matching. It does not claim full freight execution or landed-cost allocation. New PO invoices follow Save Registered → Match → explicit Approve regardless of the previous auto-approval profile setting. Other supported invoice types retain their configured approval behavior. See [PO matching workflow and boundaries](PO-MATCHING-WORKFLOW.md).

[PCG: AP Enter a Purchase Invoice and Match to a PO](https://automotive-erp-videos-infor-ln-cloudsuite-automotive.hubs.vidyard.com/watch/tfZwysSEvvzdpdqPxFe6BC), source video duration 104 seconds, 1920 x 1080.

Frames inspected at source timestamps:

- 00:40: Cost Invoice, Invoice Data fields and Transactions grid.
- 00:52.5: Invoice Related to Purchase Orders selection.
- 01:05: filled order/supplier/amount fields and Matched Lines tab.
- 01:17.5: Match Purchase Receipt Lines session (tfacp2544m000).
- 01:30: Approved invoice, matched receipt row, zero Amount Unassigned.

The entry layout follows its compact toolbar, invoice identity/status strip, header tabs, two-column field groups and lower tabbed line grid. Existing accounting uses company 2000 and SAR sample data, rather than copying the video's company and currency.

## Official session definitions

- [Purchase Invoice Entry (tfacp2600m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/acp/tfacp2600m000.html): cost invoices use accounting distribution; purchase-related invoices use matching. The supported amount-unassigned display subtracts entered cost transactions or matched amounts from net invoice amount.
- [Purchase Invoice Inquiry (tfacp2600m100)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/acp/tfacp2600m100.html): selected-invoice details, payment information, authorization and summary/batch information.

Purchase Invoice Inquiry is separate from Invoice-from Business Partner Open Entries (tfacp2520m000). Ordinary inquiry views do not create a second invoice or post a payment. Registration, registration-batch finalization, saved cash allocations and finalized settlements are separate states in this simulator.

No confirmed original screenshot of tfacp2600m100 was available in the local reference set. Its visual organization follows the entry session's LN styling and the official inquiry field definitions; this is not a claim of exact reproduction of every configured LN installation.

The supported matching/accounting subset and explicit PO approval behavior are documented in [PO matching workflow and boundaries](PO-MATCHING-WORKFLOW.md). It does not add fictitious authorization, correction or general-ledger actions merely to fill the toolbar.

## Invoice-type field applicability

Cost Invoice hides and disables the source group and source-creation/matching controls. Its lower views are Accounting Distribution, Tax Lines, and Payment Schedule. PO invoices expose the purchase source, Packing Slip, and order/receipt matching. Freight and Landed Costs expose their respective source selectors and matching, without PO receipt actions. The simulator has no live Load, Shipment, or Freight Order Cluster selectors, so those reference-only empty controls are hidden; this does not imply those fields are absent in the full LN Freight workflow.

Switching invoice type or supplier clears the draft's source, Packing Slip, and match; changing tax or recalculating totals does not. Registration normalizes Cost Invoice source metadata to empty, including callers outside the form. Inquiry displays source details only for source-related invoices. These behaviors are regression-tested for all four types, including saved cost distribution and source matches.

## Registration batch navigation

The simulator exposes the registration/approval batch in the saved-invoice view and Invoice Inquiry, with a navigation shortcut to **Finalization Run Number** under General Ledger → Finalization. That page reviews and finalizes a single financial batch through the existing Select Device → Continue → audit report flow. It defaults to pending batches across all transaction categories, including Cash / Bank. Contextual invoice shortcuts select the relevant purchase batch. Saving a bank line clears previous category/search filters so its pending batch remains available for finalization. Registration finalization is independent from invoice approval and cash payment; a separate pending approval batch takes precedence when the invoice registration is already finalized. Finalization does not reduce the outstanding invoice balance. The visual/source boundaries are documented in `FINALIZATION-REFERENCES.md`.

[PCG: Accounts Payable 360 Dashboard](https://automotive-erp-videos-infor-ln-cloudsuite-automotive.hubs.vidyard.com/watch/CKjcb1yBtVq6AtNBWqSnKM) was also sampled from its original 96-second recording. The clean 00:30 AP360 frame and 01:05 Invoice Information on Purchase Orders frame support the common compact LN toolbar/grid styling. Neither is a Purchase Invoice Inquiry screenshot.

## Desktop native styling review (2026-12-27)
The original104-second PCG Purchase Invoice video was freshly inspected at00:40(Cost Invoice) and01:05(PO Invoice),1920x1080. The entry layout uses its command bar, combined document/type identification, immediate tabs and independent left/right field columns. Cost source controls remain hidden per the training applicability rule. Long type explanations and recent invoices remain accessible through collapsed sections/help. Inquiry uses the same compact theme and official field definitions, with settlement/balance overview retained. Supplier Open Entries received the common compact field/grid styling without changing financial actions. No exact original Inquiry or AP Open Entries screenshot was confirmed; these screens are not claimed pixel-identical to every configured LN installation.

## Net allocation and tax in finalization reports
Amount (Net) is allocated to cost accounts or matched sources. Amount Unassigned compares that net amount with entered/matched amounts; VAT is posted separately to the configured input-tax account. For5,000net at15%,5,000distribution giveszeroUnassigned,750tax and5,750supplierliability. Do not include VAT asecondtime inexpense lines. This follows the official tfacp2600m000 Amount Unassigned formula. The shared Finalization Audit List includes saved invoice Net/Tax/Invoice Total for registration/approval rows while Bank Amount and Settlement remainzero; all amountsSAR. Display,FileandPrint/PDF sharethe same report renderer.
