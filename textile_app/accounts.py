"""Money bookkeeping.

* Party ledgers (client / supplier khata) are the source of truth for what a
  party owes or is owed. Client balance = opening + debit - credit; supplier
  balance = opening + credit - debit.
* Bill-wise outstanding (which invoice / PO is still unpaid) is worked out from
  the ledger: a payment tied to a bill (against_voucher) settles that bill
  first, anything else settles the oldest bills first.
* Cash Book / Bank Book rows created by a document carry voucher_type = that
  doctype and reference_no = its name, so they can be traced and reversed.
"""

import frappe
from frappe import _
from frappe.utils import add_days, flt, getdate, nowdate

PARTY = {
	"Customer": {"ledger": "Textile Customer Ledger", "field": "customer", "master": "Textile Customer",
	             "title": "customer_name", "sign": 1},
	"Supplier": {"ledger": "Textile Supplier Ledger", "field": "supplier", "master": "Textile Supplier",
	             "title": "supplier_name", "sign": -1},
}
EPS = 0.005


# ── party ledgers ────────────────────────────────────────────

def post_party(party_type, party, debit, credit, voucher_type, voucher_no, against=None,
               remarks="", posting_date=None):
	cfg = PARTY[party_type]
	prev = party_balance(party_type, party, include_opening=False)
	balance = prev + cfg["sign"] * (flt(debit) - flt(credit))
	doc = frappe.get_doc({
		"doctype": cfg["ledger"],
		"posting_date": posting_date or nowdate(),
		cfg["field"]: party,
		"voucher_type": voucher_type,
		"voucher_no": voucher_no,
		"against_voucher": against or "",
		"debit": flt(debit),
		"credit": flt(credit),
		"balance": balance,
		"remarks": remarks or "",
	})
	doc.insert(ignore_permissions=True)
	if party_type == "Customer":
		sync_invoice_payments(party)
	return doc.name


def delete_party_entries(party_type, voucher_type, voucher_no):
	cfg = PARTY[party_type]
	parties = frappe.get_all(cfg["ledger"], filters={"voucher_type": voucher_type, "voucher_no": voucher_no},
	                         pluck=cfg["field"])
	frappe.db.delete(cfg["ledger"], {"voucher_type": voucher_type, "voucher_no": voucher_no})
	if party_type == "Customer":
		for party in set(parties):
			sync_invoice_payments(party)


def party_balance(party_type, party=None, as_of=None, include_opening=True):
	"""What the party owes us (client) / we owe the party (supplier). party=None → per-party dict."""
	cfg = PARTY[party_type]
	conditions, values = ["1=1"], []
	if party:
		conditions.append(f"`{cfg['field']}` = %s")
		values.append(party)
	if as_of:
		conditions.append("posting_date <= %s")
		values.append(as_of)
	rows = frappe.db.sql(
		f"""SELECT `{cfg['field']}` AS party, IFNULL(SUM(debit), 0) - IFNULL(SUM(credit), 0) AS net
		    FROM `tab{cfg['ledger']}` WHERE {' AND '.join(conditions)} GROUP BY `{cfg['field']}`""",
		values, as_dict=True)
	balances = {r.party: cfg["sign"] * flt(r.net) for r in rows}
	if include_opening:
		openings = frappe.get_all(cfg["master"], filters={"name": party} if party else {},
		                          fields=["name", "opening_balance"])
		for o in openings:
			if flt(o.opening_balance):
				balances[o.name] = balances.get(o.name, 0) + flt(o.opening_balance)
	if party:
		return flt(balances.get(party, 0))
	return balances


def ledger_with_running_balance(party_type, rows, from_date=None):
	"""Recompute the running balance column per party (opening balance included)."""
	cfg = PARTY[party_type]
	running = {}
	for r in rows:
		p = r[cfg["field"]]
		if p not in running:
			before = add_days(from_date, -1) if from_date else None
			opening = flt(frappe.db.get_value(cfg["master"], p, "opening_balance"))
			if before:
				opening += party_balance(party_type, p, as_of=before, include_opening=False)
			running[p] = opening
			r["opening_balance"] = opening
		running[p] += cfg["sign"] * (flt(r.debit) - flt(r.credit))
		r["balance"] = running[p]
	return rows


def _against(row):
	if row.get("against_voucher"):
		return row.against_voucher
	# Older receipts stored the invoice in voucher_no.
	if row.get("voucher_type") == "Payment Receipt":
		return row.voucher_no
	return None


def bill_wise(party_type, party):
	"""Bills of one party with what is still outstanding on each.

	Returns (bills, unallocated) where unallocated is an advance (money paid
	beyond all bills).
	"""
	cfg = PARTY[party_type]
	master = frappe.db.get_value(cfg["master"], party, ["opening_balance", "creation"], as_dict=True) or {}
	rows = frappe.get_all(cfg["ledger"], filters={cfg["field"]: party},
	                      fields=["name", "posting_date", "voucher_type", "voucher_no", "against_voucher",
	                              "debit", "credit"],
	                      order_by="posting_date asc, creation asc")
	bills, by_no, payments = [], {}, []
	if flt(master.get("opening_balance")) > 0:
		bill = {"voucher_type": "Opening Balance", "voucher_no": "Opening Balance",
		        "posting_date": getdate(master.get("creation")) if master.get("creation") else None,
		        "amount": flt(master.opening_balance), "settled": 0.0}
		bills.append(bill)
		by_no[bill["voucher_no"]] = bill
	elif flt(master.get("opening_balance")) < 0:
		payments.append({"amount": -flt(master.opening_balance), "against": None})

	for r in rows:
		# Client: debit raises the bill. Supplier: credit raises the bill.
		raise_amt = flt(r.debit) if party_type == "Customer" else flt(r.credit)
		settle_amt = flt(r.credit) if party_type == "Customer" else flt(r.debit)
		against = _against(r)
		if raise_amt > 0:
			if against and against in by_no:   # e.g. a refund tied to a bill re-opens it
				by_no[against]["amount"] += raise_amt
			else:
				bill = by_no.get(r.voucher_no)
				if bill:
					bill["amount"] += raise_amt
				else:
					bill = {"voucher_type": r.voucher_type, "voucher_no": r.voucher_no,
					        "posting_date": r.posting_date, "amount": raise_amt, "settled": 0.0}
					bills.append(bill)
					by_no[r.voucher_no] = bill
		if settle_amt > 0:
			payments.append({"amount": settle_amt, "against": against})

	pool = 0.0
	for p in payments:
		bill = by_no.get(p["against"]) if p["against"] else None
		if bill:
			use = min(p["amount"], max(bill["amount"] - bill["settled"], 0))
			bill["settled"] += use
			pool += p["amount"] - use
		else:
			pool += p["amount"]
	for bill in bills:  # oldest first
		if pool <= EPS:
			break
		use = min(pool, max(bill["amount"] - bill["settled"], 0))
		bill["settled"] += use
		pool -= use
	for bill in bills:
		bill["outstanding"] = max(flt(bill["amount"] - bill["settled"], 2), 0)
	return bills, flt(pool, 2)


def sync_invoice_payments(customer):
	"""Write paid / outstanding / payment status of each submitted invoice from the ledger."""
	bills, _adv = bill_wise("Customer", customer)
	by_no = {b["voucher_no"]: b for b in bills}
	invoices = frappe.get_all("Textile Sales Invoice", filters={"customer": customer, "docstatus": 1},
	                          fields=["name", "grand_total", "paid_amount", "outstanding_amount", "payment_status"])
	for inv in invoices:
		bill = by_no.get(inv.name)
		total = flt(inv.grand_total)
		outstanding = min(flt(bill["outstanding"]), total) if bill else total
		paid = flt(total - outstanding, 2)
		status = "Paid" if outstanding <= EPS else ("Partial" if paid > EPS else "Unpaid")
		if (flt(inv.paid_amount, 2), flt(inv.outstanding_amount, 2), inv.payment_status) != (paid, flt(outstanding, 2), status):
			frappe.db.set_value("Textile Sales Invoice", inv.name,
			                    {"paid_amount": paid, "outstanding_amount": outstanding, "payment_status": status},
			                    update_modified=False)


# ── cash & bank ──────────────────────────────────────────────

def is_bank(mode):
	return (mode or "").strip().lower().startswith("bank")


def post_money(direction, amount, mode, voucher_type, voucher_no, party_type=None, party=None,
               remarks="", posting_date=None, account=None):
	"""Record money moving in ("in") or out ("out") of cash or bank."""
	amount = flt(amount)
	if amount <= 0:
		return None
	if is_bank(mode):
		doc = {"doctype": "Textile Bank Book",
		       "entry_type": "Deposit" if direction == "in" else "Withdrawal",
		       "bank_account": account or (mode if mode and mode.lower() != "bank" else "Bank")}
	else:
		doc = {"doctype": "Textile Cash Book",
		       "entry_type": "Cash In" if direction == "in" else "Cash Out",
		       "account": account or "Cash"}
	doc.update({
		"posting_date": posting_date or nowdate(),
		"party_type": party_type or "",
		"party": party or "",
		"amount": amount,
		"reference_no": voucher_no,
		"voucher_type": voucher_type,
		"remarks": remarks or "",
	})
	d = frappe.get_doc(doc)
	d.insert(ignore_permissions=True)
	return d.name


def delete_money(voucher_type, voucher_no):
	for dt in ("Textile Cash Book", "Textile Bank Book"):
		frappe.db.delete(dt, {"voucher_type": voucher_type, "reference_no": voucher_no})


def money_balance(as_of=None, before=None):
	"""(cash, bank) balance on a date (as_of inclusive, before exclusive)."""
	def total(dt, in_type, out_type):
		cond, vals = "1=1", []
		if as_of:
			cond, vals = "posting_date <= %s", [as_of]
		elif before:
			cond, vals = "posting_date < %s", [before]
		return flt(frappe.db.sql(
			f"""SELECT IFNULL(SUM(CASE WHEN entry_type = %s THEN amount ELSE 0 END), 0)
			         - IFNULL(SUM(CASE WHEN entry_type = %s THEN amount ELSE 0 END), 0)
			    FROM `tab{dt}` WHERE {cond}""", [in_type, out_type] + vals)[0][0])
	return (total("Textile Cash Book", "Cash In", "Cash Out"),
	        total("Textile Bank Book", "Deposit", "Withdrawal"))


def party_title(party_type, party):
	cfg = PARTY.get(party_type)
	if cfg:
		return frappe.db.get_value(cfg["master"], party, cfg["title"]) or party
	if party_type == "Employee":
		return frappe.db.get_value("Textile Employee", party, "employee_name") or party
	return party


def resolve_party(party_type, value, required=True):
	"""Party ID from an ID or an exact name (Customer / Supplier / Employee)."""
	value = (value or "").strip()
	masters = {"Customer": ("Textile Customer", "customer_name"),
	           "Supplier": ("Textile Supplier", "supplier_name"),
	           "Employee": ("Textile Employee", "employee_name")}
	if party_type not in masters:
		return value
	dt, title = masters[party_type]
	if not value:
		if required:
			frappe.throw(_("Please select the {0}.").format(_("Client") if party_type == "Customer" else _(party_type)))
		return value
	if frappe.db.exists(dt, value):
		return value
	found = frappe.db.get_value(dt, {title: value}, "name")
	if found:
		return found
	if required:
		frappe.throw(_("{0} {1} not found. Please pick one from the list.").format(
			_("Client") if party_type == "Customer" else _(party_type), value))
	return value
