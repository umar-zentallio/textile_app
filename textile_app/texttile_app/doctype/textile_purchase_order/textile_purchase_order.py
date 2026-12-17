# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
import frappe
from frappe.model.document import Document

from textile_app.packs import apply_packs, total_packs

class TextilePurchaseOrder(Document):
    def validate(self):
        self.calculate_totals()

    def calculate_totals(self):
        total_qty = 0
        total_amount = 0
        for item in self.items:
            apply_packs(item, "qty")
            item.amount = (item.qty or 0) * (item.rate or 0)
            total_qty += item.qty or 0
            total_amount += item.amount or 0
        self.total_qty = total_qty
        self.total_packs = total_packs(self.items)
        self.total_amount = total_amount
        self.grand_total = total_amount + (self.tax_amount or 0) - (self.discount_amount or 0)
