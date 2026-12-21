# Print workflow references

## Official session behavior

- [Print Registered and Matched Purchase Invoices (tfacp1433m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/tfolh/help/tf/acp/tfacp1433m000.html): registered/matched invoice report. Incoming supplier invoices are not issued by this training site; the purchase report is an internal record.
- [Print Invoices (cisli2400m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/ciolh/help/ci/sli/cisli2400m000.html): draft checking and original printing from Ready to Print.
- [Reprint printed and posted invoices](https://docs.infor.com/ln/2026.x/en-us/lnolh/cisliug/ciom000032.html): separate reprint process for Printed/Posted invoices, retaining the issued identity.
- [Reprint Invoices (cisli2405m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/ciolh/help/ci/sli/cisli2405m000.html): selection and output options. Advanced XML, DOM delivery and device queues are outside this browser simulator.
- [Print Packing Slips (whinh4475m000)](https://docs.infor.com/ln/2026.12/en-us/lnolh/wholh/help/wh/inh/whinh4475m000.html): confirmed shipments and reprints.

## Training output

Reports use this simulator's current records, company2000 and SAR. They are independent training layouts, not legally compliant invoice templates or pixel-exact LN reports. Browser Print / Save as PDF replaces the ERP output-device dialog. The browser cannot reliably confirm physical print success or PDF saving, so the guide checks preview generation and a print request rather than claiming a printed copy exists.

Draft preview and report viewing must not post financials or change inventory. Issuing the sales Original is an explicit existing print-processing stage, separate from the browser's physical printing. Canceling the browser dialog does not reverse an issued sales invoice; reprinting must retain its number and must not create a second receivable. Purchase reporting and packing-slip printing do not issue sales invoices.

The simulator retains its existing manual-sales approval profile. This addition does not simulate ION Workflow, tax authority submission, email delivery, or ERP device queues. The browser print request is an output action; opening or closing a report cannot finalize a cash batch or confirm a shipment.

Visual cross-check: the original local reference manual-sales-invoice/04-posted-sales-invoice-example.png shows Posted Invoice (cisli3605m000), its numbered header, printer toolbar and Reprint Invoices navigation. It supports the reprint action, not a claim that this simulator copies the exact printed form.
