# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt

from textile_app.packs import apply_packs, total_packs


class TextileSalesInvoice(Document):
    def validate(self):
        self.set_invoice_no()
        self.calculate_totals()

    def set_invoice_no(self):
        """Printed invoice number: defaults to the document ID, editable, always unique."""
        self.invoice_no = (self.invoice_no or "").strip() or self.name
        validate_invoice_no_unique(self.invoice_no, self.name)

    def calculate_totals(self):
        total_qty = 0
        total_amount = 0
        for item in self.items:
            apply_packs(item)
            qty = flt(item.qty)
            rate = flt(item.rate)
            item.qty = qty
            item.rate = rate
            item.amount = qty * rate
            total_qty += qty
            total_amount += flt(item.amount)
        self.total_qty = total_qty
        self.total_packs = total_packs(self.items)
        self.total_amount = total_amount
        self.grand_total = total_amount + flt(self.tax_amount) - flt(self.discount_amount)
        self.outstanding_amount = self.grand_total - flt(self.paid_amount)
        if self.outstanding_amount <= 0:
            self.payment_status = "Paid"
        elif flt(self.paid_amount) > 0:
            self.payment_status = "Partial"
        else:
            self.payment_status = "Unpaid"


def find_invoice_no_clash(invoice_no, current_name=None):
    """Another invoice already printed as / identified by this number?"""
    rows = frappe.db.sql(
        """SELECT name FROM `tabTextile Sales Invoice`
           WHERE name != %(current)s AND (invoice_no = %(no)s OR name = %(no)s)
           LIMIT 1""",
        {"current": current_name or "", "no": invoice_no},
    )
    return rows[0][0] if rows else None


def validate_invoice_no_unique(invoice_no, current_name=None):
    clash = find_invoice_no_clash(invoice_no, current_name)
    if clash:
        frappe.throw(
            _("Invoice No {0} is already used by invoice {1}. Please enter a different number.").format(
                frappe.bold(invoice_no), clash
            ),
            title=_("Duplicate Invoice No"),
        )
