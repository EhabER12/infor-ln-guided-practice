# Purchase invoice session references

## Visual source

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

The simulator retains its documented approval profile and supported matching/accounting subset. It does not add fictitious authorization, correction or general-ledger actions merely to fill the toolbar.

[PCG: Accounts Payable 360 Dashboard](https://automotive-erp-videos-infor-ln-cloudsuite-automotive.hubs.vidyard.com/watch/CKjcb1yBtVq6AtNBWqSnKM) was also sampled from its original 96-second recording. The clean 00:30 AP360 frame and 01:05 Invoice Information on Purchase Orders frame support the common compact LN toolbar/grid styling. Neither is a Purchase Invoice Inquiry screenshot.
