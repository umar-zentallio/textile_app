# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
import frappe
from frappe.model.document import Document
from frappe.utils import flt


class TextileSalesInvoice(Document):
    def validate(self):
        self.calculate_totals()

    def calculate_totals(self):
        total_qty = 0
        total_amount = 0
        for item in self.items:
            qty = flt(item.qty)
            rate = flt(item.rate)
            item.qty = qty
            item.rate = rate
            item.amount = qty * rate
            total_qty += qty
            total_amount += flt(item.amount)
        self.total_qty = total_qty
        self.total_amount = total_amount
        self.grand_total = total_amount + flt(self.tax_amount) - flt(self.discount_amount)
        self.outstanding_amount = self.grand_total - flt(self.paid_amount)
        if self.outstanding_amount <= 0:
            self.payment_status = "Paid"
        elif flt(self.paid_amount) > 0:
            self.payment_status = "Partial"
        else:
            self.payment_status = "Unpaid"
