import frappe


def execute():
	"""Yards is the default unit across the Textile app."""
	if not frappe.db.exists("DocType", "Textile Settings"):
		return
	frappe.db.set_single_value("Textile Settings", "default_unit", "Yards")
