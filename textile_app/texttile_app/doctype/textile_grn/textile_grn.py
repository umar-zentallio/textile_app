# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
import frappe
from frappe.model.document import Document
class TextileGRN(Document):
    def validate(self):
        self.calculate_totals()

    def calculate_totals(self):
        total_qty = 0
        total_amount = 0
        for item in self.items:
            item.amount = (item.qty_received or 0) * (item.rate or 0)
            total_qty += item.qty_received or 0
            total_amount += item.amount or 0
        self.total_qty = total_qty
        self.total_amount = total_amount
