import frappe


def execute():
	"""Existing sales invoices print their document ID until someone edits the Invoice No."""
	frappe.db.sql(
		"""UPDATE `tabTextile Sales Invoice`
		   SET invoice_no = name
		   WHERE IFNULL(invoice_no, '') = ''"""
	)
