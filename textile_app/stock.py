"""Stock bookkeeping.

Textile Inventory holds what is on hand: one row per lot (item + warehouse, with
qty, packs and cost rate). Textile Stock Ledger records every movement.
Every stock change goes through stock_in / stock_out so the two always agree.
"""

import math

import frappe
from frappe import _
from frappe.utils import cint, flt, nowdate

# Fabric sitting at the dyer: still ours, but not available for sale.
PROCESS_WAREHOUSE = "Process Warehouse"
FINISHED_WAREHOUSE = "Finished Warehouse"
QTY_EPSILON = 0.0001


def default_warehouse():
	value = frappe.db.get_single_value("Textile Settings", "default_warehouse")
	return (value or "").strip() or "Main Warehouse"


def ledger_balance(item, warehouse):
	return flt(frappe.db.sql(
		"""SELECT IFNULL(SUM(in_qty), 0) - IFNULL(SUM(out_qty), 0)
		   FROM `tabTextile Stock Ledger` WHERE item = %s AND IFNULL(warehouse, '') = %s""",
		(item, warehouse or ""),
	)[0][0])


def ledger_entry(item, warehouse, in_qty, out_qty, rate, ref_type, ref_name, remarks="", posting_date=None):
	warehouse = warehouse or default_warehouse()
	opening = ledger_balance(item, warehouse)
	balance = opening + flt(in_qty) - flt(out_qty)
	doc = frappe.get_doc({
		"doctype": "Textile Stock Ledger",
		"posting_date": posting_date or nowdate(),
		"item": item,
		"warehouse": warehouse,
		"opening_qty": opening,
		"in_qty": flt(in_qty),
		"out_qty": flt(out_qty),
		"balance_qty": balance,
		"rate": flt(rate),
		"value": balance * flt(rate),
		"reference_type": ref_type,
		"reference_name": ref_name,
		"remarks": remarks or "",
	})
	doc.insert(ignore_permissions=True)
	return doc.name


def _lot_conditions(item, warehouse=None, saleable_only=True):
	conditions, values = ["item = %s", "qty > %s"], [item, QTY_EPSILON]
	if warehouse:
		conditions.append("IFNULL(warehouse, '') = %s")
		values.append(warehouse)
	elif saleable_only:
		conditions.append("IFNULL(warehouse, '') != %s")
		values.append(PROCESS_WAREHOUSE)
	return " AND ".join(conditions), values


def available_qty(item, warehouse=None, saleable_only=True):
	where, values = _lot_conditions(item, warehouse, saleable_only)
	return flt(frappe.db.sql(
		f"SELECT IFNULL(SUM(qty), 0) FROM `tabTextile Inventory` WHERE {where}", values
	)[0][0])


def average_rate(item, warehouse=None):
	"""Weighted cost rate of what is on hand (falls back to the last known cost)."""
	where, values = _lot_conditions(item, warehouse, saleable_only=False)
	qty, value = frappe.db.sql(
		f"SELECT IFNULL(SUM(qty), 0), IFNULL(SUM(qty * rate), 0) FROM `tabTextile Inventory` WHERE {where}",
		values,
	)[0]
	if flt(qty) > 0:
		return flt(value) / flt(qty)
	last = frappe.db.sql(
		"""SELECT rate FROM `tabTextile Inventory` WHERE item = %s AND rate > 0
		   ORDER BY modified DESC LIMIT 1""", item)
	return flt(last[0][0]) if last else 0.0


def _item_label(item):
	name = frappe.db.get_value("Textile Item", item, "item_name")
	return f"{name} ({item})" if name and name != item else item


def _fmt(qty):
	return f"{flt(qty):,.2f}".rstrip("0").rstrip(".")


def stock_out(item, qty, ref_type, ref_name, packs=0, warehouse=None, remarks="", posting_date=None):
	"""Take qty out of stock, oldest lot first.

	warehouse=None takes from every saleable warehouse; a warehouse name takes
	from that warehouse only. Returns {"cost": value at cost, "warehouses": {wh: qty}}.
	"""
	qty = flt(qty)
	if qty <= 0:
		return {"cost": 0.0, "warehouses": {}}
	where, values = _lot_conditions(item, warehouse)
	lot_names = frappe.db.sql_list(
		f"""SELECT name FROM `tabTextile Inventory` WHERE {where}
		    ORDER BY date ASC, creation ASC FOR UPDATE""", values)
	lots = [frappe.get_doc("Textile Inventory", n) for n in lot_names]
	available = sum(flt(lot.qty) for lot in lots)
	if available + QTY_EPSILON < qty:
		place = _(" in {0}").format(warehouse) if warehouse else ""
		frappe.throw(
			_("Not enough stock for {0}{1}. Available: {2}, required: {3}.").format(
				_item_label(item), place, _fmt(available), _fmt(qty)),
			title=_("Insufficient Stock"),
		)

	remaining, packs_left, cost, taken = qty, cint(packs), 0.0, {}
	for lot in lots:
		if remaining <= QTY_EPSILON:
			break
		take = min(flt(lot.qty), remaining)
		remaining -= take
		lot.qty = flt(lot.qty) - take
		if packs_left > 0:
			used = min(cint(lot.packs), packs_left)
			lot.packs = cint(lot.packs) - used
			packs_left -= used
		if lot.qty <= QTY_EPSILON:
			lot.qty, lot.packs = 0, 0
		elif not cint(packs) and flt(lot.qty_per_pack) > 0:
			# Qty taken without a pack count: whole packs left can't exceed what the qty allows.
			lot.packs = min(cint(lot.packs), math.ceil(lot.qty / flt(lot.qty_per_pack) - QTY_EPSILON))
		lot.total_value = flt(lot.qty) * flt(lot.rate)
		lot.save(ignore_permissions=True)
		wh = lot.warehouse or default_warehouse()
		bucket = taken.setdefault(wh, [0.0, 0.0])
		bucket[0] += take
		bucket[1] += take * flt(lot.rate)
		cost += take * flt(lot.rate)

	for wh, (wh_qty, wh_cost) in taken.items():
		ledger_entry(item, wh, 0, wh_qty, wh_cost / wh_qty if wh_qty else 0,
		             ref_type, ref_name, remarks, posting_date)
	return {"cost": cost, "warehouses": {wh: v[0] for wh, v in taken.items()}}


def stock_in(item, qty, ref_type, ref_name, rate=0, packs=0, qty_per_pack=0, warehouse=None,
             unit=None, supplier=None, remarks="", posting_date=None, new_lot=False):
	"""Put qty into stock. Adds to the item's lot in that warehouse unless new_lot."""
	qty = flt(qty)
	if qty <= 0:
		return None
	warehouse = warehouse or default_warehouse()
	rate = flt(rate)
	existing = None if new_lot else frappe.db.get_value(
		"Textile Inventory", {"item": item, "warehouse": warehouse}, "name", order_by="creation desc")
	if existing:
		lot = frappe.get_doc("Textile Inventory", existing)
		old_qty = max(flt(lot.qty), 0)
		if old_qty + qty > 0:
			lot.rate = (old_qty * flt(lot.rate) + qty * rate) / (old_qty + qty) if rate else flt(lot.rate)
		lot.qty = old_qty + qty
		lot.packs = cint(lot.packs) + cint(packs)
		if flt(qty_per_pack):
			lot.qty_per_pack = flt(qty_per_pack)
		if supplier and not lot.supplier:
			lot.supplier = supplier
		lot.total_value = flt(lot.qty) * flt(lot.rate)
		lot.save(ignore_permissions=True)
	else:
		lot = frappe.get_doc({
			"doctype": "Textile Inventory",
			"item": item,
			"warehouse": warehouse,
			"qty": qty,
			"packs": cint(packs),
			"qty_per_pack": flt(qty_per_pack),
			"unit": unit or frappe.db.get_value("Textile Item", item, "unit"),
			"rate": rate,
			"total_value": qty * rate,
			"supplier": supplier,
			"date": posting_date or nowdate(),
			"remarks": remarks,
		})
		lot.insert(ignore_permissions=True)
	ledger_entry(item, warehouse, qty, 0, rate, ref_type, ref_name, remarks, posting_date)
	return lot.name


def reverse_stock(ref_type, ref_name, remarks="", posting_date=None):
	"""Undo every ledger movement made by a document (used on cancel)."""
	rows = frappe.db.sql(
		"""SELECT item, warehouse, SUM(in_qty) AS in_qty, SUM(out_qty) AS out_qty,
		          SUM(out_qty * rate) AS out_value
		   FROM `tabTextile Stock Ledger`
		   WHERE reference_type = %s AND reference_name = %s
		   GROUP BY item, warehouse""",
		(ref_type, ref_name), as_dict=True)
	for r in rows:
		net_out = flt(r.out_qty) - flt(r.in_qty)
		if net_out > QTY_EPSILON:
			rate = flt(r.out_value) / flt(r.out_qty) if flt(r.out_qty) else 0
			stock_in(r.item, net_out, ref_type, ref_name, rate=rate, warehouse=r.warehouse,
			         remarks=remarks or "Reversal", posting_date=posting_date)
		elif net_out < -QTY_EPSILON:
			stock_out(r.item, -net_out, ref_type, ref_name, warehouse=r.warehouse,
			          remarks=remarks or "Reversal", posting_date=posting_date)


def cost_of(ref_type, ref_name, item=None):
	"""Cost value of the stock a document took out (out_qty × cost rate)."""
	conditions, values = ["reference_type = %s", "reference_name = %s"], [ref_type, ref_name]
	if item:
		conditions.append("item = %s")
		values.append(item)
	qty, value = frappe.db.sql(
		f"""SELECT IFNULL(SUM(out_qty), 0), IFNULL(SUM(out_qty * rate), 0)
		    FROM `tabTextile Stock Ledger` WHERE {' AND '.join(conditions)}""", values)[0]
	return flt(qty), flt(value)
