# Warehouse outbound training

Open `index.html`, then **Warehousing → Orders → Warehousing Orders → New**.

1. Choose **Project (Manual)**, source warehouse, destination project under **Ship-to Code**, reference, dates, item and quantity. For a full shipment exercise choose training order type **PRJ-SHP**. **PRJ-ISS** is a training shortcut without shipment. These are sample company codes.
2. **Save** creates a Planned order; **Activate** makes it Open. Unsaved changes cannot be activated.
3. **Generate Outbound Advice** opens `whinh4201m000`, preselecting the order. Check the order checkbox, then **Generate Advice**. This creates a stable Run and advice record for each order line, reserves quantity, and changes the order to Advised. It does not deduct on-hand inventory.
4. **Back to Order → Release Outbound Advice** opens `whinh4202m000`. Review warehouse, order, run and selection; **Release Advice** releases the advice. The picking procedure changes status to Released. Cancel via Back leaves stored data unchanged.
5. **Back to Order → Confirm Picking** completes picking. With shipment enabled, status becomes Staged and a linked shipment is created.
6. **Open Shipment → Confirm Shipment** deducts stock once and sets Shipped. Review **Inventory 360** and **Outbound Advice** for quantities, run, release date and destination. Transfer orders require a separate destination **Confirm Receipt**.

The Outbound sidebar also opens **Generate Outbound Advice**, **Outbound Advice** (`whinh4525m000`) and **Release Outbound Advice** independently. Filters narrow the visible candidate orders. Select whole orders with checkboxes; all their lines are processed together. Reset Selection clears filters/selection. Run groups generated advice. Success Report controls whether detailed results are displayed on screen.

Processing validates the entire selection before mutation, including blocked orders, positive quantities, serial uniqueness and available stock across other reservations. Repeated processing/reload cannot generate duplicate advice or stock deductions. Earlier saved advised/completed orders obtain LEGACY advice records without replaying inventory transactions.

## Training configuration limits

### Current Stage panel

The selected order, Generate/Release session and selected Shipment show a contextual **Current Stage** rectangle. Its thin vertical rail, green outlined completed checks, gray future stages and blue current action are adapted from the **Shipment Execution Workbench** in the supplied Infor video. The form itself remains the Warehousing Order training form; unsupported Picking List/Handling Unit activities are not added. The blue button uses the same existing action and validation as the toolbar. View Outbound Advice opens the linked advice. Multiple selected orders show a batch count instead of one order's timeline. Hide the rectangle with × and reopen with **Current Stage** in the toolbar; visibility changes preserve drafts and processing selections. Narrow screens stack the panel above the form. No inventory or accounting behavior changes.

This simulates the configured manual outbound path, rather than every LN warehouse configuration. Warehouses do not use location control. Partial line release, inspection, handling units, label printing, freight planning and project cost peg distributions are not enabled. Project destination on an order does not model full project costing. Employee custody is a custom training register. PRJ-ISS without shipment completes issue on picking confirmation, or release if picking is disabled: this is explicitly a training shortcut. In live LN the order type and warehouse activities determine the procedure and initial Planned/Open status.

References: [Outbound advice](https://docs.infor.com/ln/2026.x/en-us/lnolh/whoutbshipmug/whom000014.html), [Release Outbound Advice](https://docs.infor.com/ln/2026.x/en-us/lnolh/wholh/help/wh/inh/whinh4202m000.html), [Outbound Line Status Overview](https://docs.infor.com/ln/2026.12/en-us/lnolh/wholh/help/wh/inh/whinh2129m000.html).
