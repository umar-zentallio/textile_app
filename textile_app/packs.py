# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
"""Pack helpers: goods are counted in packs (packets) of a fixed quantity."""
from frappe.utils import cint, flt


def apply_packs(row, qty_field="qty"):
	"""qty = packs x qty_per_pack when both are given; otherwise keep the entered qty."""
	packs = cint(row.get("packs"))
	per_pack = flt(row.get("qty_per_pack"))
	row.packs = packs
	if packs > 0 and per_pack > 0:
		row.set(qty_field, packs * per_pack)
	return packs


def total_packs(rows):
	return sum(cint(r.get("packs")) for r in rows or [])
