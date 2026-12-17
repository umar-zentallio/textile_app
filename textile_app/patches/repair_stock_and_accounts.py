"""Bring data written by older versions in line with the current bookkeeping rules."""

import frappe
from frappe.utils import flt

from textile_app import accounts, stock


def execute():
	for dt in ("Textile Customer Ledger", "Textile Supplier Ledger", "Textile Cash Book", "Textile Bank Book",
	           "Textile Sales Return", "Textile Purchase Return", "Textile Dyeing Order"):
		frappe.reload_doc("texttile_app", "doctype", frappe.scrub(dt))

	drop_double_grn_payables()
	post_missing_bills()
	post_expenses()
	post_payment_entries()
	cost_past_sales()
	reconcile_stock_ledger()
	for customer in frappe.get_all("Textile Customer", pluck="name"):
		accounts.sync_invoice_payments(customer)


def drop_double_grn_payables():
	"""A GRN made against a PO used to book the payable a second time."""
	frappe.db.sql(
		"""DELETE sl FROM `tabTextile Supplier Ledger` sl
		   JOIN `tabTextile GRN` g ON g.name = sl.voucher_no
		   WHERE sl.voucher_type = 'Textile GRN' AND IFNULL(g.purchase_order, '') != ''""")


def post_missing_bills():
	for inv in frappe.get_all("Textile Sales Invoice", filters={"docstatus": 1},
	                          fields=["name", "customer", "grand_total", "posting_date"]):
		if not frappe.db.exists("Textile Customer Ledger", {"voucher_type": "Textile Sales Invoice", "voucher_no": inv.name}):
			accounts.post_party("Customer", inv.customer, inv.grand_total, 0, "Textile Sales Invoice", inv.name,
			                    remarks=f"Invoice {inv.name}", posting_date=inv.posting_date)
	for po in frappe.get_all("Textile Purchase Order", filters={"docstatus": 1},
	                         fields=["name", "supplier", "grand_total", "posting_date"]):
		if not frappe.db.exists("Textile Supplier Ledger", {"voucher_type": "Textile Purchase Order", "voucher_no": po.name}):
			accounts.post_party("Supplier", po.supplier, 0, po.grand_total, "Textile Purchase Order", po.name,
			                    remarks=f"PO {po.name}", posting_date=po.posting_date)


def _posted(voucher_type, name):
	return any(frappe.db.exists(dt, {"voucher_type": voucher_type, "reference_no": name})
	           for dt in ("Textile Cash Book", "Textile Bank Book"))


def post_expenses():
	from textile_app.api.dashboard import post_expense_money
	for name in frappe.get_all("Textile Expense", pluck="name"):
		if not _posted("Textile Expense", name):
			post_expense_money(frappe.get_doc("Textile Expense", name))


def post_payment_entries():
	from textile_app.api.dashboard import PAYMENT_PARTY, post_payment_entry
	for name in frappe.get_all("Textile Payment Entry", pluck="name", order_by="creation asc"):
		if _posted("Textile Payment Entry", name):
			continue
		doc = frappe.get_doc("Textile Payment Entry", name)
		doc.party_type = PAYMENT_PARTY.get(doc.payment_type) or doc.party_type or "Other"
		doc.party = accounts.resolve_party(doc.party_type, doc.party, required=False)
		cfg = accounts.PARTY.get(doc.party_type)
		if cfg and not frappe.db.exists(cfg["master"], doc.party or ""):
			doc.party_type = "Other"   # party no longer exists: post the money only
		doc.paid_from = "Bank" if accounts.is_bank(doc.paid_from) else "Cash"
		doc.db_update()
		post_payment_entry(doc)


def cost_past_sales():
	"""Sales used to be written to the stock ledger at the selling price; use the stock cost."""
	for row in frappe.db.sql(
			"""SELECT name, item FROM `tabTextile Stock Ledger`
			   WHERE reference_type = 'Textile Sales Invoice' AND out_qty > 0""", as_dict=True):
		rate = stock.average_rate(row.item)
		if not rate:
			last = frappe.db.sql(
				"""SELECT rate FROM (
				       SELECT gi.rate, g.creation FROM `tabTextile GRN Item` gi
				       JOIN `tabTextile GRN` g ON g.name = gi.parent WHERE gi.item = %s AND g.docstatus = 1
				       UNION ALL
				       SELECT pi.rate, p.creation FROM `tabTextile Purchase Order Item` pi
				       JOIN `tabTextile Purchase Order` p ON p.name = pi.parent WHERE pi.item = %s AND p.docstatus = 1
				   ) x ORDER BY creation DESC LIMIT 1""", (row.item, row.item))
			rate = flt(last[0][0]) if last else 0
		frappe.db.set_value("Textile Stock Ledger", row.name, "rate", rate, update_modified=False)


def reconcile_stock_ledger():
	"""Older stock moves updated only one of inventory / ledger. Inventory is what users
	saw and sold from, so post a reconciliation entry to bring the ledger to it."""
	on_hand = {(r.item, r.warehouse or ""): flt(r.qty) for r in frappe.db.sql(
		"""SELECT item, warehouse, SUM(GREATEST(qty, 0)) AS qty FROM `tabTextile Inventory`
		   GROUP BY item, warehouse""", as_dict=True)}
	in_ledger = {(r.item, r.warehouse or ""): flt(r.qty) for r in frappe.db.sql(
		"""SELECT item, warehouse, SUM(in_qty) - SUM(out_qty) AS qty FROM `tabTextile Stock Ledger`
		   GROUP BY item, warehouse""", as_dict=True)}
	for key in set(on_hand) | set(in_ledger):
		diff = on_hand.get(key, 0) - in_ledger.get(key, 0)
		if abs(diff) > stock.QTY_EPSILON:
			item, warehouse = key
			stock.ledger_entry(item, warehouse, max(diff, 0), max(-diff, 0), stock.average_rate(item),
			                   "Stock Reconciliation", "Data repair",
			                   "Ledger brought in line with stock on hand")
