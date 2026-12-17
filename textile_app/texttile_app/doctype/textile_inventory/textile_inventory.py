# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
import frappe
from frappe.model.document import Document
from frappe.utils import cint


class TextileInventory(Document):
    def validate(self):
        # qty is a running balance (GRN adds, sales subtract), so it is never
        # recomputed from packs here; the stock entry form does that on creation.
        self.packs = max(cint(self.packs), 0)
        if self.qty and self.rate:
            self.total_value = self.qty * self.rate
