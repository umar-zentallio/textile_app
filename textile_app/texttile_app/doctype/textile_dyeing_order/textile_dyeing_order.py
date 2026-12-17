# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
import frappe
from frappe.model.document import Document

from textile_app.packs import apply_packs


class TextileDyeingOrder(Document):
    def validate(self):
        apply_packs(self)
        if self.qty and self.rate:
            self.total_cost = self.qty * self.rate
