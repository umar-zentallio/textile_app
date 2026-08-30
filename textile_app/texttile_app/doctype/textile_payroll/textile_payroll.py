# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
import frappe
from frappe.model.document import Document
class TextilePayroll(Document):
    def validate(self):
        self.net_salary = (
            (self.basic_salary or 0) +
            (self.allowances or 0) -
            (self.deductions or 0) -
            (self.advance or 0)
        )
