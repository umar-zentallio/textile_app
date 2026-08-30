# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
"""
Textile Dashboard Backend API
All whitelisted methods for the Textile ERP Dashboard.
"""
import frappe
from frappe import _
from frappe.utils import nowdate, flt, cint, getdate, add_days, date_diff, get_url
from frappe.utils.pdf import get_pdf
from frappe.utils.file_manager import save_file


# ─────────────────────────────────────────────────────────────
# HELPER FUNCTIONS
# ─────────────────────────────────────────────────────────────

def validate_positive_qty_rate(qty, rate=None):
    if flt(qty) <= 0:
        frappe.throw(_("Quantity must be greater than zero."))
    if rate is not None and flt(rate) < 0:
        frappe.throw(_("Rate cannot be negative."))


def calculate_total(items):
    total_qty = sum(flt(i.get("qty") or i.get("qty_received", 0)) for i in items)
    total_amount = sum(flt(i.get("amount", 0)) for i in items)
    return total_qty, total_amount


def get_current_stock(item, warehouse=None):
    filters = {"item": item}
    if warehouse:
        filters["warehouse"] = warehouse
    rows = frappe.db.get_list(
        "Textile Stock Ledger",
        filters=filters,
        fields=["balance_qty"],
        order_by="posting_date desc, creation desc",
        limit=1,
    )
    return flt(rows[0].balance_qty) if rows else 0.0


def calculate_balance(doctype, party_field, party):
    """Returns latest running balance from ledger."""
    rows = frappe.db.get_list(
        doctype,
        filters={party_field: party},
        fields=["balance"],
        order_by="posting_date desc, creation desc",
        limit=1,
    )
    return flt(rows[0].balance) if rows else 0.0


def create_stock_ledger_entry(item, warehouse, in_qty, out_qty, rate, reference_type, reference_name, remarks=""):
    current = get_current_stock(item, warehouse)
    balance = current + flt(in_qty) - flt(out_qty)
    doc = frappe.get_doc({
        "doctype": "Textile Stock Ledger",
        "posting_date": nowdate(),
        "item": item,
        "warehouse": warehouse or "Main Warehouse",
        "opening_qty": current,
        "in_qty": flt(in_qty),
        "out_qty": flt(out_qty),
        "balance_qty": balance,
        "rate": flt(rate),
        "value": balance * flt(rate),
        "reference_type": reference_type,
        "reference_name": reference_name,
        "remarks": remarks,
    })
    doc.insert(ignore_permissions=True)
    return doc.name


def create_customer_ledger_entry(customer, voucher_type, voucher_no, debit, credit, remarks=""):
    current_balance = calculate_balance("Textile Customer Ledger", "customer", customer)
    # Debit increases receivable (customer owes us); Credit decreases it
    new_balance = current_balance + flt(debit) - flt(credit)
    doc = frappe.get_doc({
        "doctype": "Textile Customer Ledger",
        "posting_date": nowdate(),
        "customer": customer,
        "voucher_type": voucher_type,
        "voucher_no": voucher_no,
        "debit": flt(debit),
        "credit": flt(credit),
        "balance": new_balance,
        "remarks": remarks,
    })
    doc.insert(ignore_permissions=True)
    return doc.name


def create_supplier_ledger_entry(supplier, voucher_type, voucher_no, debit, credit, remarks=""):
    current_balance = calculate_balance("Textile Supplier Ledger", "supplier", supplier)
    # Credit increases payable (we owe supplier); Debit decreases it
    new_balance = current_balance + flt(credit) - flt(debit)
    doc = frappe.get_doc({
        "doctype": "Textile Supplier Ledger",
        "posting_date": nowdate(),
        "supplier": supplier,
        "voucher_type": voucher_type,
        "voucher_no": voucher_no,
        "debit": flt(debit),
        "credit": flt(credit),
        "balance": new_balance,
        "remarks": remarks,
    })
    doc.insert(ignore_permissions=True)
    return doc.name


def update_stock(item, warehouse, in_qty=0, out_qty=0, rate=0, reference_type="", reference_name="", remarks=""):
    return create_stock_ledger_entry(item, warehouse, in_qty, out_qty, rate, reference_type, reference_name, remarks)


def ensure_customer_exists(customer_value):
    """Return Textile Customer name. Auto-create customer if user provided a new name."""
    customer_value = (customer_value or "").strip()
    if not customer_value:
        frappe.throw(_("Customer is required."))

    # 1) Already a valid docname link
    if frappe.db.exists("Textile Customer", customer_value):
        return customer_value

    # 2) Match by customer_name (case-insensitive)
    existing = frappe.db.get_value(
        "Textile Customer",
        {"customer_name": customer_value},
        "name"
    )
    if existing:
        return existing

    # 3) Auto-create customer from provided name
    doc = frappe.get_doc({
        "doctype": "Textile Customer",
        "customer_name": customer_value,
        "status": "Active",
    })
    doc.insert(ignore_permissions=True)
    return doc.name


# ─────────────────────────────────────────────────────────────
# DASHBOARD SUMMARY
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_dashboard_summary():
    today = nowdate()

    today_sales = frappe.db.sql(
        "SELECT IFNULL(SUM(grand_total),0) FROM `tabTextile Sales Invoice` WHERE posting_date=%s AND docstatus=1",
        today
    )[0][0]

    today_purchases = frappe.db.sql(
        "SELECT IFNULL(SUM(grand_total),0) FROM `tabTextile Purchase Order` WHERE posting_date=%s AND docstatus=1",
        today
    )[0][0]

    cash_balance = frappe.db.sql(
        """SELECT IFNULL(
            (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Cash Book` WHERE entry_type='Cash In')
            - (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Cash Book` WHERE entry_type='Cash Out'), 0
        )"""
    )[0][0]

    bank_balance = frappe.db.sql(
        """SELECT IFNULL(
            (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Bank Book` WHERE entry_type='Deposit')
            - (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Bank Book` WHERE entry_type='Withdrawal'), 0
        )"""
    )[0][0]

    total_stock_value = frappe.db.sql(
        "SELECT IFNULL(SUM(total_value),0) FROM `tabTextile Inventory`"
    )[0][0]

    settings = frappe.db.get_singles_dict("Textile Settings") or {}
    reorder_level = flt(settings.get("low_stock_reorder_level", 10))

    low_stock_count = frappe.db.sql(
        "SELECT COUNT(*) FROM `tabTextile Inventory` WHERE qty <= %s", reorder_level
    )[0][0]

    receivables = frappe.db.sql(
        "SELECT IFNULL(SUM(outstanding_amount),0) FROM `tabTextile Sales Invoice` WHERE docstatus=1 AND payment_status!='Paid'"
    )[0][0]

    payables = frappe.db.sql(
        """SELECT IFNULL(SUM(grand_total),0) FROM `tabTextile Purchase Order`
           WHERE docstatus=1 AND status NOT IN ('Cancelled')"""
    )[0][0]

    total_customers = frappe.db.count("Textile Customer", {"status": "Active"})
    total_suppliers = frappe.db.count("Textile Supplier", {"status": "Active"})

    pending_dyeing = frappe.db.count("Textile Dyeing Order", {
        "status": ["in", ["Sent", "In Process"]]
    })

    net_profit = flt(today_sales) - flt(today_purchases)

    return {
        "today_sales": flt(today_sales),
        "today_purchases": flt(today_purchases),
        "cash_balance": flt(cash_balance),
        "bank_balance": flt(bank_balance),
        "total_stock_value": flt(total_stock_value),
        "low_stock_count": cint(low_stock_count),
        "receivables": flt(receivables),
        "payables": flt(payables),
        # Keep both keys for backward compatibility with existing frontend code.
        "net_profit": flt(net_profit),
        "profit_loss": flt(net_profit),
        "pending_dyeing_orders": cint(pending_dyeing),
        "pending_dyeing": cint(pending_dyeing),
        "total_customers": cint(total_customers),
        "total_suppliers": cint(total_suppliers),
    }


@frappe.whitelist()
def get_recent_transactions(limit=10):
    sales = frappe.db.get_list(
        "Textile Sales Invoice",
        filters={"docstatus": 1},
        fields=["name", "customer", "posting_date", "grand_total", "payment_status"],
        order_by="posting_date desc",
        limit=cint(limit),
    )
    purchases = frappe.db.get_list(
        "Textile Purchase Order",
        filters={"docstatus": 1},
        fields=["name", "supplier", "posting_date", "grand_total", "status"],
        order_by="posting_date desc",
        limit=cint(limit),
    )
    txns = []
    for s in sales:
        txns.append({"type": "Sale", "ref": s.name, "party": s.customer,
                     "date": str(s.posting_date), "amount": flt(s.grand_total), "status": s.payment_status})
    for p in purchases:
        txns.append({"type": "Purchase", "ref": p.name, "party": p.supplier,
                     "date": str(p.posting_date), "amount": flt(p.grand_total), "status": p.status})
    txns.sort(key=lambda x: x["date"], reverse=True)
    return txns[:cint(limit)]


@frappe.whitelist()
def get_sales_purchase_chart(days=30):
    from frappe.utils import add_days, getdate
    end_date = getdate(nowdate())
    start_date = add_days(end_date, -int(days))
    labels, sales_data, purchase_data = [], [], []
    current = start_date
    import datetime
    while current <= end_date:
        date_str = str(current)
        s = frappe.db.sql(
            "SELECT IFNULL(SUM(grand_total),0) FROM `tabTextile Sales Invoice` WHERE posting_date=%s AND docstatus=1",
            date_str
        )[0][0]
        p = frappe.db.sql(
            "SELECT IFNULL(SUM(grand_total),0) FROM `tabTextile Purchase Order` WHERE posting_date=%s AND docstatus=1",
            date_str
        )[0][0]
        labels.append(date_str)
        sales_data.append(flt(s))
        purchase_data.append(flt(p))
        current = add_days(current, 1)
    return {"labels": labels, "sales": sales_data, "purchases": purchase_data}


@frappe.whitelist()
def get_low_stock_items(limit=20):
    settings = frappe.db.get_singles_dict("Textile Settings") or {}
    reorder_level = flt(settings.get("low_stock_reorder_level", 10))
    rows = frappe.db.sql(
        """SELECT ti.item_code, ti.item_name, inv.qty, inv.unit, inv.warehouse, inv.supplier,
                  inv.name as inv_name
           FROM `tabTextile Inventory` inv
           JOIN `tabTextile Item` ti ON ti.name = inv.item
           WHERE inv.qty <= %s
           ORDER BY inv.qty ASC
           LIMIT %s""",
        (reorder_level, cint(limit)),
        as_dict=True,
    )
    return rows


# ─────────────────────────────────────────────────────────────
# INVENTORY
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_grey_fabric_stock(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    conditions = ["1=1"]
    values = []
    if filters:
        if filters.get("item"):
            conditions.append("(ti.item_code LIKE %s OR ti.item_name LIKE %s)")
            values += ["%%" + filters["item"] + "%%", "%%" + filters["item"] + "%%"]
        if filters.get("supplier"):
            conditions.append("inv.supplier LIKE %s")
            values.append("%%" + filters["supplier"] + "%%")
        if filters.get("color"):
            conditions.append("ti.color LIKE %s")
            values.append("%%" + filters["color"] + "%%")
        if filters.get("name"):
            conditions.append("inv.name = %s")
            values.append(filters["name"])
    where = " AND ".join(conditions)
    return frappe.db.sql("""
        SELECT inv.name,
               IFNULL(ti.item_code, inv.item) AS article_code,
               IFNULL(ti.item_name, inv.item) AS fabric_name,
               ti.gsm, ti.width, ti.color,
               inv.supplier, inv.qty, inv.unit, inv.rate, inv.total_value,
               inv.warehouse, inv.batch_no, inv.roll_no, inv.date, inv.remarks
        FROM `tabTextile Inventory` inv
        LEFT JOIN `tabTextile Item` ti ON ti.name = inv.item
        WHERE """ + where + """
        ORDER BY inv.date desc
        LIMIT 200
    """, values, as_dict=True)


@frappe.whitelist()
def create_grey_fabric_stock(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    validate_positive_qty_rate(data.get("qty"), data.get("rate"))
    # Resolve item from article_code / item_code
    article_code = data.get("article_code") or data.get("item")
    if not article_code:
        frappe.throw(_("Article Code / Item is required."))
    item_name = frappe.db.get_value("Textile Item", {"item_code": article_code}, "name")
    if not item_name:
        # Auto-create the Textile Item
        item_doc = frappe.get_doc({
            "doctype": "Textile Item",
            "item_code": article_code,
            "item_name": data.get("fabric_name") or article_code,
            "item_group": "Grey Fabric",
            "gsm": flt(data.get("gsm") or 0) or None,
            "width": flt(data.get("width") or 0) or None,
            "color": data.get("color"),
            "design": data.get("design"),
            "unit": data.get("unit", "Meters"),
            "is_active": 1,
        })
        item_doc.insert(ignore_permissions=True)
        item_name = item_doc.name
    inv_data = {
        "doctype": "Textile Inventory",
        "item": item_name,
        "warehouse": data.get("warehouse", "Main Warehouse"),
        "batch_no": data.get("batch_no"),
        "roll_no": data.get("roll_no"),
        "qty": flt(data.get("qty", 0)),
        "unit": data.get("unit", "Meters"),
        "rate": flt(data.get("rate", 0)),
        "supplier": data.get("supplier"),
        "date": data.get("date") or nowdate(),
        "remarks": data.get("remarks"),
    }
    doc = frappe.get_doc(inv_data)
    doc.total_value = flt(data.get("qty", 0)) * flt(data.get("rate", 0))
    doc.insert(ignore_permissions=True)
    # Create stock ledger entry
    create_stock_ledger_entry(
        doc.item, doc.warehouse or "Main Warehouse",
        doc.qty, 0, doc.rate, "Textile Inventory", doc.name, doc.remarks or ""
    )
    frappe.db.commit()
    return {"name": doc.name, "message": "Stock entry created successfully."}


@frappe.whitelist()
def update_grey_fabric_stock(name, data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    # If article_code provided, update the linked Textile Item too
    article_code = data.get("article_code")
    if article_code:
        item_name = frappe.db.get_value("Textile Item", {"item_code": article_code}, "name")
        if item_name:
            item_doc = frappe.get_doc("Textile Item", item_name)
            for fld, src in (("item_name", "fabric_name"), ("gsm", "gsm"),
                             ("width", "width"), ("color", "color"), ("design", "design")):
                if data.get(src) is not None:
                    setattr(item_doc, fld, data[src])
            item_doc.save(ignore_permissions=True)
    # Only set fields that exist on Textile Inventory
    inv_fields = {"item", "warehouse", "batch_no", "roll_no",
                  "qty", "unit", "rate", "supplier", "date", "remarks"}
    doc = frappe.get_doc("Textile Inventory", name)
    for k, v in data.items():
        if k in inv_fields and v is not None:
            setattr(doc, k, v)
    doc.total_value = flt(doc.qty) * flt(doc.rate)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Stock entry updated."}


@frappe.whitelist()
def delete_grey_fabric_stock(name):
    frappe.delete_doc("Textile Inventory", name, ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Deleted successfully."}


@frappe.whitelist()
def get_stock_ledger(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("item"):
            db_filters["item"] = filters["item"]
        if filters.get("warehouse"):
            db_filters["warehouse"] = filters["warehouse"]
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
    return frappe.db.get_list(
        "Textile Stock Ledger",
        filters=db_filters,
        fields=["posting_date", "item", "warehouse", "opening_qty", "in_qty",
                "out_qty", "balance_qty", "rate", "value", "reference_type",
                "reference_name", "remarks"],
        order_by="posting_date desc",
        limit=500,
    )


@frappe.whitelist()
def create_stock_movement(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    item = data.get("item")
    qty = flt(data.get("qty", 0))
    from_wh = data.get("from_warehouse")
    to_wh = data.get("to_warehouse")
    rate = flt(data.get("rate", 0))
    if not item or qty <= 0:
        frappe.throw(_("Item and positive quantity required."))
    ref_name = "MOVE-" + nowdate()
    # Reduce from source
    create_stock_ledger_entry(item, from_wh, 0, qty, rate, "Stock Movement", ref_name, data.get("remarks", ""))
    # Add to destination
    create_stock_ledger_entry(item, to_wh, qty, 0, rate, "Stock Movement", ref_name, data.get("remarks", ""))
    frappe.db.commit()
    return {"message": "Stock movement created."}


@frappe.whitelist()
def create_stock_adjustment(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    item = data.get("item")
    adj_type = data.get("adjustment_type")
    qty = flt(data.get("qty", 0))
    if not item or qty <= 0:
        frappe.throw(_("Item and positive quantity required."))
    in_qty = qty if adj_type == "Increase" else 0
    out_qty = qty if adj_type == "Decrease" else 0
    ref_name = "ADJ-" + nowdate()
    create_stock_ledger_entry(item, data.get("warehouse", "Main Warehouse"),
                              in_qty, out_qty, 0, "Stock Adjustment", ref_name, data.get("reason", ""))
    frappe.db.commit()
    return {"message": "Stock adjustment applied."}


# ─────────────────────────────────────────────────────────────
# PURCHASE MODULE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_purchase_order(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    if not data.get("supplier"):
        frappe.throw(_("Supplier is required."))
    items = data.pop("items", [])
    doc = frappe.get_doc({"doctype": "Textile Purchase Order", **data})
    for item in items:
        doc.append("items", item)
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Purchase Order created."}


@frappe.whitelist()
def update_purchase_order(name, data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc("Textile Purchase Order", name)
    if doc.docstatus == 1:
        frappe.throw(_("Cannot edit a submitted Purchase Order."))
    items = data.pop("items", None)
    for k, v in data.items():
        setattr(doc, k, v)
    if items is not None:
        doc.items = []
        for item in items:
            doc.append("items", item)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Purchase Order updated."}


@frappe.whitelist()
def submit_purchase_order(name):
    doc = frappe.get_doc("Textile Purchase Order", name)
    if doc.docstatus != 0:
        frappe.throw(_("Only Draft Purchase Orders can be submitted."))
    doc.docstatus = 1
    doc.status = "Submitted"
    doc.save(ignore_permissions=True)
    # Create supplier ledger entry (payable)
    create_supplier_ledger_entry(
        doc.supplier, "Textile Purchase Order", doc.name,
        0, doc.grand_total, f"PO {doc.name}"
    )
    frappe.db.commit()
    return {"message": "Purchase Order submitted."}


@frappe.whitelist()
def cancel_purchase_order(name):
    doc = frappe.get_doc("Textile Purchase Order", name)
    if doc.docstatus != 1:
        frappe.throw(_("Only submitted Purchase Orders can be cancelled."))
    doc.docstatus = 2
    doc.status = "Cancelled"
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Purchase Order cancelled."}


@frappe.whitelist()
def get_purchase_orders(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("supplier"):
            db_filters["supplier"] = filters["supplier"]
        if filters.get("status"):
            db_filters["status"] = filters["status"]
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
    return frappe.db.get_list(
        "Textile Purchase Order",
        filters=db_filters,
        fields=["name", "supplier", "posting_date", "expected_date",
                "grand_total", "status", "total_qty"],
        order_by="posting_date desc",
        limit=200,
    )


@frappe.whitelist()
def create_grn(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    if not data.get("supplier"):
        frappe.throw(_("Supplier is required."))
    items = data.pop("items", [])
    doc = frappe.get_doc({"doctype": "Textile GRN", **data})
    for item in items:
        doc.append("items", item)
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "GRN created."}


@frappe.whitelist()
def submit_grn(name):
    doc = frappe.get_doc("Textile GRN", name)
    if doc.docstatus != 0:
        frappe.throw(_("Only Draft GRNs can be submitted."))
    doc.docstatus = 1
    doc.status = "Submitted"
    doc.save(ignore_permissions=True)
    # Update inventory for each item
    warehouse = doc.warehouse or "Main Warehouse"
    for item in doc.items:
        qty_received = flt(item.qty_received)
        rate = flt(item.rate)
        if qty_received > 0:
            # Upsert Textile Inventory
            existing = frappe.db.get_value("Textile Inventory",
                                           {"item": item.item, "warehouse": warehouse}, "name")
            if existing:
                inv_doc = frappe.get_doc("Textile Inventory", existing)
                inv_doc.qty += qty_received
                inv_doc.total_value = inv_doc.qty * (inv_doc.rate or rate)
                inv_doc.save(ignore_permissions=True)
            else:
                inv_doc = frappe.get_doc({
                    "doctype": "Textile Inventory",
                    "item": item.item,
                    "warehouse": warehouse,
                    "qty": qty_received,
                    "unit": item.unit,
                    "rate": rate,
                    "total_value": qty_received * rate,
                    "supplier": doc.supplier,
                    "date": doc.posting_date,
                })
                inv_doc.insert(ignore_permissions=True)
            # Stock ledger
            create_stock_ledger_entry(
                item.item, warehouse, qty_received, 0, rate, "Textile GRN", doc.name
            )
    # Supplier ledger
    create_supplier_ledger_entry(
        doc.supplier, "Textile GRN", doc.name, 0, doc.total_amount, f"GRN {doc.name}"
    )
    frappe.db.commit()
    return {"message": "GRN submitted and inventory updated."}


@frappe.whitelist()
def get_supplier_ledger(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("supplier"):
            db_filters["supplier"] = filters["supplier"]
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
    return frappe.db.get_list(
        "Textile Supplier Ledger",
        filters=db_filters,
        fields=["posting_date", "supplier", "voucher_type", "voucher_no",
                "debit", "credit", "balance", "remarks"],
        order_by="posting_date asc",
        limit=500,
    )


@frappe.whitelist()
def get_pending_payments(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    where_parts = ["po.docstatus = 1", "po.status != 'Cancelled'"]
    values = []
    if filters and filters.get("supplier"):
        where_parts.append("po.supplier LIKE %s")
        values.append("%%" + filters["supplier"] + "%%")
    where_clause = " AND ".join(where_parts)
    rows = frappe.db.sql(
        f"""SELECT
                po.supplier,
                po.name AS voucher_no,
                po.grand_total AS total_amount,
                po.posting_date,
                po.expected_date AS due_date,
                po.status,
                IFNULL((
                    SELECT SUM(pe.amount) FROM `tabTextile Payment Entry` pe
                    WHERE pe.party = po.supplier AND pe.reference_no = po.name
                ), 0) AS paid_amount,
                (po.grand_total - IFNULL((
                    SELECT SUM(pe.amount) FROM `tabTextile Payment Entry` pe
                    WHERE pe.party = po.supplier AND pe.reference_no = po.name
                ), 0)) AS pending_amount,
                DATEDIFF(CURDATE(), po.posting_date) AS aging_days
           FROM `tabTextile Purchase Order` po
           WHERE {where_clause}
           ORDER BY po.posting_date DESC""",
        values,
        as_dict=True,
    )
    return rows


@frappe.whitelist()
def create_purchase_return(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc({"doctype": "Textile Purchase Return", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Purchase Return created."}


@frappe.whitelist()
def submit_purchase_return(name):
    doc = frappe.get_doc("Textile Purchase Return", name)
    if doc.docstatus != 0:
        frappe.throw(_("Only Draft returns can be submitted."))
    doc.docstatus = 1
    doc.status = "Submitted"
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Purchase Return submitted."}


# ─────────────────────────────────────────────────────────────
# SALES MODULE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_sales_invoice(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    data["customer"] = ensure_customer_exists(data.get("customer"))
    items = data.pop("items", [])
    doc = frappe.get_doc({"doctype": "Textile Sales Invoice", **data})
    for item in items:
        doc.append("items", item)
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Sales Invoice created."}


@frappe.whitelist()
def update_sales_invoice(name, data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc("Textile Sales Invoice", name)
    if doc.docstatus == 1:
        frappe.throw(_("Cannot edit a submitted invoice."))
    items = data.pop("items", None)
    if data.get("customer"):
        data["customer"] = ensure_customer_exists(data.get("customer"))
    for k, v in data.items():
        setattr(doc, k, v)
    if items is not None:
        doc.items = []
        for item in items:
            doc.append("items", item)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Sales Invoice updated."}


@frappe.whitelist()
def submit_sales_invoice(name):
    doc = frappe.get_doc("Textile Sales Invoice", name)
    if doc.docstatus != 0:
        frappe.throw(_("Only Draft invoices can be submitted."))
    doc.customer = ensure_customer_exists(doc.customer)
    doc.docstatus = 1
    doc.status = "Submitted"
    doc.outstanding_amount = doc.grand_total - flt(doc.paid_amount)
    doc.save(ignore_permissions=True)
    # Decrease inventory for each item
    for item in doc.items:
        qty = flt(item.qty)
        rate = flt(item.rate)
        if qty > 0:
            existing = frappe.db.get_value("Textile Inventory",
                                           {"item": item.item}, "name")
            if existing:
                inv_doc = frappe.get_doc("Textile Inventory", existing)
                if inv_doc.qty < qty:
                    frappe.throw(_(f"Insufficient stock for item {item.item}. Available: {inv_doc.qty}"))
                inv_doc.qty -= qty
                inv_doc.total_value = inv_doc.qty * flt(inv_doc.rate)
                inv_doc.save(ignore_permissions=True)
            create_stock_ledger_entry(item.item, "Main Warehouse", 0, qty, rate,
                                      "Textile Sales Invoice", doc.name)
    # Customer ledger — debit the customer (receivable)
    create_customer_ledger_entry(
        doc.customer, "Textile Sales Invoice", doc.name,
        doc.grand_total, 0, f"Invoice {doc.name}"
    )
    frappe.db.commit()
    return {"message": "Sales Invoice submitted and stock updated."}


@frappe.whitelist()
def cancel_sales_invoice(name):
    doc = frappe.get_doc("Textile Sales Invoice", name)
    if doc.docstatus != 1:
        frappe.throw(_("Only submitted invoices can be cancelled."))
    doc.docstatus = 2
    doc.status = "Cancelled"
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Sales Invoice cancelled."}


@frappe.whitelist()
def get_sales_invoices(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("customer"):
            db_filters["customer"] = filters["customer"]
        # Accept both 'status' and 'payment_status'; route to correct field
        raw_status = filters.get("status") or filters.get("payment_status")
        if raw_status:
            if raw_status in ("Paid", "Partial", "Unpaid"):
                db_filters["payment_status"] = raw_status
            else:
                db_filters["status"] = raw_status
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
    return frappe.db.get_list(
        "Textile Sales Invoice",
        filters=db_filters,
        fields=["name", "customer", "posting_date", "due_date", "grand_total",
                "paid_amount", "outstanding_amount", "payment_status", "status"],
        order_by="posting_date desc",
        limit=200,
    )


@frappe.whitelist()
def get_sales_invoice_pdf(name):
    if not name:
        frappe.throw(_("Sales Invoice is required."))

    from frappe.utils import escape_html

    doc = frappe.get_doc("Textile Sales Invoice", name)
    customer_name = frappe.db.get_value("Textile Customer", doc.customer, "customer_name") or doc.customer
    logo_url = get_url("/assets/textile_app/images/dummy_company_logo.svg")

    rows_html = ""
    for idx, it in enumerate(doc.items or [], start=1):
        item_meta = frappe.db.get_value("Textile Item", it.item, ["item_code", "item_name"], as_dict=True) or {}
        item_display = f"{item_meta.get('item_code') or it.item} - {item_meta.get('item_name') or ''}".strip(" -")
        rows_html += f"""
            <tr>
                <td>{idx}</td>
                <td>{escape_html(item_display)}</td>
                <td style='text-align:right'>{flt(it.gsm):,.2f}</td>
                <td style='text-align:right'>{flt(it.width):,.2f}</td>
                <td style='text-align:right'>{flt(it.qty):,.2f}</td>
                <td>{escape_html(it.unit or '')}</td>
                <td style='text-align:right'>{flt(it.rate):,.2f}</td>
                <td style='text-align:right'>{flt(it.amount):,.2f}</td>
            </tr>
        """

    html = f"""
        <div style="font-family: Arial, sans-serif; font-size: 12px; color: #111;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px; border-bottom:1px solid #ddd; padding-bottom:10px;">
                <div>
                    <img src="{logo_url}" style="height:52px; width:auto;" />
                    <div style="font-size:18px; font-weight:700; margin-top:6px;">Textile ERP (Demo)</div>
                </div>
                <div style="text-align:right;">
                    <div style="font-size:16px; font-weight:700;">Sales Invoice</div>
                    <div><b>Invoice No:</b> {escape_html(doc.name)}</div>
                    <div><b>Date:</b> {escape_html(str(doc.posting_date or ''))}</div>
                    <div><b>Due Date:</b> {escape_html(str(doc.due_date or ''))}</div>
                    <div><b>Status:</b> {escape_html(doc.status or '')} / {escape_html(doc.payment_status or '')}</div>
                </div>
            </div>

            <div style="margin-bottom:14px;">
                <div><b>Customer ID:</b> {escape_html(doc.customer or '')}</div>
                <div><b>Customer Name:</b> {escape_html(customer_name)}</div>
                <div><b>Remarks:</b> {escape_html(doc.remarks or '-')}</div>
            </div>

            <table style="width:100%; border-collapse: collapse; margin-bottom: 12px;">
                <thead>
                    <tr style="background:#f2f4f7;">
                        <th style="border:1px solid #ddd; padding:6px;">#</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:left;">Item</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">GSM</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">Width</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">Qty</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:left;">Unit</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">Rate</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">Amount</th>
                    </tr>
                </thead>
                <tbody>
                    {rows_html}
                </tbody>
            </table>

            <div style="margin-left:auto; width:320px;">
                <table style="width:100%; border-collapse: collapse;">
                    <tr><td style="padding:6px; border:1px solid #ddd;">Total Qty</td><td style="padding:6px; border:1px solid #ddd; text-align:right;">{flt(doc.total_qty):,.2f}</td></tr>
                    <tr><td style="padding:6px; border:1px solid #ddd;">Total Amount</td><td style="padding:6px; border:1px solid #ddd; text-align:right;">{flt(doc.total_amount):,.2f}</td></tr>
                    <tr><td style="padding:6px; border:1px solid #ddd;">Tax</td><td style="padding:6px; border:1px solid #ddd; text-align:right;">{flt(doc.tax_amount):,.2f}</td></tr>
                    <tr><td style="padding:6px; border:1px solid #ddd;">Discount</td><td style="padding:6px; border:1px solid #ddd; text-align:right;">{flt(doc.discount_amount):,.2f}</td></tr>
                    <tr><td style="padding:6px; border:1px solid #ddd;"><b>Grand Total</b></td><td style="padding:6px; border:1px solid #ddd; text-align:right;"><b>{flt(doc.grand_total):,.2f}</b></td></tr>
                    <tr><td style="padding:6px; border:1px solid #ddd;">Paid Amount</td><td style="padding:6px; border:1px solid #ddd; text-align:right;">{flt(doc.paid_amount):,.2f}</td></tr>
                    <tr><td style="padding:6px; border:1px solid #ddd;">Outstanding</td><td style="padding:6px; border:1px solid #ddd; text-align:right;">{flt(doc.outstanding_amount):,.2f}</td></tr>
                </table>
            </div>
        </div>
    """

    pdf_bytes = get_pdf(html)
    file_doc = save_file(
        f"{doc.name}.pdf",
        pdf_bytes,
        "Textile Sales Invoice",
        doc.name,
        is_private=0,
    )
    return {"file_url": file_doc.file_url}


@frappe.whitelist()
def receive_customer_payment(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    invoice_name = data.get("invoice") or data.get("sales_invoice")
    amount = flt(data.get("amount", 0))
    if amount <= 0:
        frappe.throw(_("Payment amount must be positive."))
    doc = frappe.get_doc("Textile Sales Invoice", invoice_name)
    if doc.outstanding_amount < amount:
        frappe.throw(_(f"Payment ({amount}) exceeds outstanding amount ({doc.outstanding_amount})."))
    doc.paid_amount = flt(doc.paid_amount) + amount
    doc.outstanding_amount = doc.grand_total - doc.paid_amount
    if doc.outstanding_amount <= 0:
        doc.payment_status = "Paid"
    else:
        doc.payment_status = "Partial"
    doc.save(ignore_permissions=True)
    # Record in cash book
    frappe.get_doc({
        "doctype": "Textile Cash Book",
        "posting_date": nowdate(),
        "entry_type": "Cash In",
        "party_type": "Customer",
        "party": doc.customer,
        "amount": amount,
        "reference_no": invoice_name,
        "remarks": f"Payment for invoice {invoice_name}",
    }).insert(ignore_permissions=True)
    # Customer ledger credit
    create_customer_ledger_entry(
        doc.customer, "Payment Receipt", invoice_name, 0, amount, f"Payment for {invoice_name}"
    )
    frappe.db.commit()
    return {"message": f"Payment of {amount} recorded."}


@frappe.whitelist()
def mark_sales_invoice_paid(name):
    if not name:
        frappe.throw(_("Sales Invoice is required."))

    doc = frappe.get_doc("Textile Sales Invoice", name)
    if doc.docstatus != 1:
        frappe.throw(_("Only submitted invoices can be marked as paid."))

    outstanding = flt(doc.outstanding_amount)
    if outstanding <= 0:
        doc.payment_status = "Paid"
        doc.paid_amount = flt(doc.grand_total)
        doc.outstanding_amount = 0
        doc.save(ignore_permissions=True)
        frappe.db.commit()
        return {"message": "Invoice is already fully paid."}

    # Set full payment against outstanding amount
    doc.paid_amount = flt(doc.paid_amount) + outstanding
    doc.outstanding_amount = 0
    doc.payment_status = "Paid"
    doc.save(ignore_permissions=True)

    # Record in cash book
    frappe.get_doc({
        "doctype": "Textile Cash Book",
        "posting_date": nowdate(),
        "entry_type": "Cash In",
        "party_type": "Customer",
        "party": doc.customer,
        "amount": outstanding,
        "reference_no": doc.name,
        "remarks": f"Full payment marked for invoice {doc.name}",
    }).insert(ignore_permissions=True)

    # Customer ledger credit
    create_customer_ledger_entry(
        doc.customer,
        "Payment Receipt",
        doc.name,
        0,
        outstanding,
        f"Full payment marked for {doc.name}",
    )

    frappe.db.commit()
    return {"message": f"Invoice {doc.name} marked as paid."}


@frappe.whitelist()
def get_customer_ledger(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("customer"):
            db_filters["customer"] = filters["customer"]
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
    return frappe.db.get_list(
        "Textile Customer Ledger",
        filters=db_filters,
        fields=["posting_date", "customer", "voucher_type", "voucher_no",
                "debit", "credit", "balance", "remarks"],
        order_by="posting_date asc",
        limit=500,
    )


@frappe.whitelist()
def get_outstanding_receivables(filters=None):
    rows = frappe.db.sql(
        """SELECT si.customer,
                  si.name, si.name AS invoice_no,
                  si.posting_date,
                  si.due_date,
                  si.grand_total, si.grand_total AS total_amount,
                  si.paid_amount,
                  si.outstanding_amount, si.payment_status,
                  DATEDIFF(CURDATE(), si.due_date) AS aging_days
           FROM `tabTextile Sales Invoice` si
           WHERE si.docstatus = 1 AND si.payment_status != 'Paid'
           ORDER BY aging_days DESC""",
        as_dict=True,
    )
    return rows


@frappe.whitelist()
def create_sales_return(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc({"doctype": "Textile Sales Return", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Sales Return created."}


@frappe.whitelist()
def submit_sales_return(name):
    doc = frappe.get_doc("Textile Sales Return", name)
    if doc.docstatus != 0:
        frappe.throw(_("Only Draft returns can be submitted."))
    doc.docstatus = 1
    doc.status = "Submitted"
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Sales Return submitted."}


# ─────────────────────────────────────────────────────────────
# STOCK ALERTS
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_low_stock_alerts(filters=None):
    settings = frappe.db.get_singles_dict("Textile Settings") or {}
    reorder_level = flt(settings.get("low_stock_reorder_level", 10))
    rows = frappe.db.sql(
        """SELECT ti.item_code, ti.item_name, ti.reorder_level,
                  inv.qty AS current_stock, inv.unit, inv.warehouse, inv.supplier,
                  (ti.reorder_level - inv.qty) AS shortage_qty
           FROM `tabTextile Inventory` inv
           JOIN `tabTextile Item` ti ON ti.name = inv.item
           WHERE inv.qty <= GREATEST(ti.reorder_level, %s)
           ORDER BY inv.qty ASC""",
        reorder_level,
        as_dict=True,
    )
    return rows


@frappe.whitelist()
def get_dead_stock_alerts(days=90):
    cutoff_date = add_days(nowdate(), -int(days))
    rows = frappe.db.sql(
        """SELECT inv.item, ti.item_name, inv.qty AS current_stock,
                  inv.total_value, inv.total_value AS value,
                  MAX(sl.posting_date) AS last_movement_date,
                  DATEDIFF(CURDATE(), MAX(sl.posting_date)) AS days_since_movement
           FROM `tabTextile Inventory` inv
           JOIN `tabTextile Item` ti ON ti.name = inv.item
           LEFT JOIN `tabTextile Stock Ledger` sl ON sl.item = inv.item
           WHERE inv.qty > 0
           GROUP BY inv.item
           HAVING last_movement_date IS NULL OR last_movement_date <= %s
           ORDER BY days_since_movement DESC""",
        cutoff_date,
        as_dict=True,
    )
    return rows


@frappe.whitelist()
def get_fast_moving_items(filters=None):
    rows = frappe.db.sql(
        """SELECT sl.item, ti.item_name,
                  SUM(sl.out_qty) AS total_out_qty,
                  SUM(sl.out_qty) AS total_sold,
                  MAX(sl.posting_date) AS last_movement_date,
                  IFNULL((
                      SELECT SUM(i2.in_qty) - SUM(i2.out_qty)
                      FROM `tabTextile Stock Ledger` i2 WHERE i2.item = sl.item
                  ), 0) AS current_stock
           FROM `tabTextile Stock Ledger` sl
           JOIN `tabTextile Item` ti ON ti.name = sl.item
           WHERE sl.out_qty > 0
           GROUP BY sl.item
           ORDER BY total_out_qty DESC
           LIMIT 20""",
        as_dict=True,
    )
    return rows


# ─────────────────────────────────────────────────────────────
# ACCOUNTS MODULE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_cash_entry(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    if flt(data.get("amount", 0)) <= 0:
        frappe.throw(_("Amount must be positive."))
    doc = frappe.get_doc({"doctype": "Textile Cash Book", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Cash entry saved."}


@frappe.whitelist()
def get_cash_book(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
        if filters.get("entry_type"):
            db_filters["entry_type"] = filters["entry_type"]
    rows = frappe.db.get_list(
        "Textile Cash Book",
        filters=db_filters,
        fields=["name", "posting_date", "entry_type", "party_type", "party",
                "amount", "reference_no", "remarks"],
        order_by="posting_date asc",
        limit=500,
    )
    # Compute opening balance (all entries before from_date)
    opening = 0.0
    if filters and filters.get("from_date"):
        opening = flt(frappe.db.sql(
            """SELECT IFNULL(
                (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Cash Book`
                 WHERE entry_type='Cash In' AND posting_date < %s)
                - (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Cash Book`
                   WHERE entry_type='Cash Out' AND posting_date < %s), 0)""",
            (filters["from_date"], filters["from_date"])
        )[0][0])
    cash_in = sum(flt(r.amount) for r in rows if r.entry_type == "Cash In")
    cash_out = sum(flt(r.amount) for r in rows if r.entry_type == "Cash Out")
    return {
        "entries": [dict(r) for r in rows],
        "summary": {
            "opening": opening,
            "total_in": cash_in,
            "total_out": cash_out,
            "closing": opening + cash_in - cash_out,
        },
        # Legacy keys kept for backward compat
        "rows": rows, "cash_in": cash_in, "cash_out": cash_out,
        "closing": opening + cash_in - cash_out,
    }


@frappe.whitelist()
def create_bank_entry(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    if flt(data.get("amount", 0)) <= 0:
        frappe.throw(_("Amount must be positive."))
    doc = frappe.get_doc({"doctype": "Textile Bank Book", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Bank entry saved."}


@frappe.whitelist()
def get_bank_book(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
        if filters.get("entry_type"):
            db_filters["entry_type"] = filters["entry_type"]
    rows = frappe.db.get_list(
        "Textile Bank Book",
        filters=db_filters,
        fields=["name", "posting_date", "entry_type", "bank_account",
                "amount", "reference_no", "party", "remarks"],
        order_by="posting_date asc",
        limit=500,
    )
    # Compute opening balance before from_date
    opening = 0.0
    if filters and filters.get("from_date"):
        opening = flt(frappe.db.sql(
            """SELECT IFNULL(
                (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Bank Book`
                 WHERE entry_type='Deposit' AND posting_date < %s)
                - (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Bank Book`
                   WHERE entry_type='Withdrawal' AND posting_date < %s), 0)""",
            (filters["from_date"], filters["from_date"])
        )[0][0])
    deposits = sum(flt(r.amount) for r in rows if r.entry_type == "Deposit")
    withdrawals = sum(flt(r.amount) for r in rows if r.entry_type == "Withdrawal")
    return {
        "entries": [dict(r) for r in rows],
        "summary": {
            "opening": opening,
            "total_in": deposits,
            "total_out": withdrawals,
            "closing": opening + deposits - withdrawals,
        },
        # Legacy keys
        "rows": rows, "deposits": deposits, "withdrawals": withdrawals,
        "closing": opening + deposits - withdrawals,
    }


@frappe.whitelist()
def create_expense(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    if flt(data.get("amount", 0)) <= 0:
        frappe.throw(_("Amount must be positive."))
    doc = frappe.get_doc({"doctype": "Textile Expense", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Expense saved."}


@frappe.whitelist()
def get_expenses(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
        if filters.get("expense_category"):
            db_filters["expense_category"] = filters["expense_category"]
    return frappe.db.get_list(
        "Textile Expense",
        filters=db_filters,
        fields=["name", "posting_date", "expense_category", "paid_from",
                "amount", "vendor_or_person", "reference_no", "remarks"],
        order_by="posting_date desc",
        limit=500,
    )


@frappe.whitelist()
def create_payment_entry(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    if flt(data.get("amount", 0)) <= 0:
        frappe.throw(_("Amount must be positive."))
    doc = frappe.get_doc({"doctype": "Textile Payment Entry", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Payment Entry saved."}


# ─────────────────────────────────────────────────────────────
# FINANCIAL REPORTS
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_profit_loss_report(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)

    from_date = (filters or {}).get("from_date")
    to_date   = (filters or {}).get("to_date")

    if from_date and to_date:
        date_cond   = "posting_date BETWEEN %s AND %s"
        date_args   = (from_date, to_date)
    else:
        date_cond   = "1=1"
        date_args   = ()

    def _sum(table, col="grand_total", extra_where=""):
        cond = date_cond + (" AND " + extra_where if extra_where else "")
        return frappe.db.sql(
            f"SELECT IFNULL(SUM({col}),0) FROM `{table}` WHERE {cond}",
            date_args
        )[0][0]

    total_sales     = _sum("tabTextile Sales Invoice",  "grand_total",  "docstatus=1")
    sales_returns   = _sum("tabTextile Sales Return",   "total_amount", "docstatus=1")
    total_purchases = _sum("tabTextile Purchase Order", "grand_total",  "docstatus=1")
    purchase_returns= _sum("tabTextile Purchase Return","total_amount", "docstatus=1")
    expenses        = _sum("tabTextile Expense",        "amount")

    net_sales      = flt(total_sales)     - flt(sales_returns)
    net_purchases  = flt(total_purchases) - flt(purchase_returns)
    gross_profit   = net_sales - net_purchases
    net_profit     = gross_profit - flt(expenses)

    return {
        "total_sales": flt(total_sales), "sales_returns": flt(sales_returns),
        "net_sales": net_sales,
        "total_purchases": flt(total_purchases), "purchase_returns": flt(purchase_returns),
        "cogs": net_purchases, "gross_profit": gross_profit,
        "expenses": flt(expenses), "net_profit": net_profit,
    }


@frappe.whitelist()
def get_balance_sheet_report(filters=None):
    cash = frappe.db.sql(
        """SELECT IFNULL(
            (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Cash Book` WHERE entry_type='Cash In')
            - (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Cash Book` WHERE entry_type='Cash Out'), 0
        )"""
    )[0][0]
    bank = frappe.db.sql(
        """SELECT IFNULL(
            (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Bank Book` WHERE entry_type='Deposit')
            - (SELECT IFNULL(SUM(amount),0) FROM `tabTextile Bank Book` WHERE entry_type='Withdrawal'), 0
        )"""
    )[0][0]
    inventory_value = frappe.db.sql(
        "SELECT IFNULL(SUM(total_value),0) FROM `tabTextile Inventory`"
    )[0][0]
    receivables = frappe.db.sql(
        "SELECT IFNULL(SUM(outstanding_amount),0) FROM `tabTextile Sales Invoice` WHERE docstatus=1 AND payment_status!='Paid'"
    )[0][0]
    payables = frappe.db.sql(
        "SELECT IFNULL(SUM(grand_total),0) FROM `tabTextile Purchase Order` WHERE docstatus=1 AND status!='Cancelled'"
    )[0][0]

    total_assets = flt(cash) + flt(bank) + flt(inventory_value) + flt(receivables)
    total_liabilities = flt(payables)
    equity = total_assets - total_liabilities

    return {
        "assets": {
            "cash": flt(cash),
            "bank": flt(bank),
            "inventory_value": flt(inventory_value),
            "receivables": flt(receivables),
            "total": total_assets,
        },
        "liabilities": {
            "payables": flt(payables),
            "total": total_liabilities,
        },
        "equity": equity,
    }


@frappe.whitelist()
def get_cash_flow_report(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)

    from_date = (filters or {}).get("from_date")
    to_date   = (filters or {}).get("to_date")

    if from_date and to_date:
        date_cond = "posting_date BETWEEN %s AND %s"
        date_args = (from_date, to_date)
    else:
        date_cond = "1=1"
        date_args = ()

    cash_in  = flt(frappe.db.sql(
        f"SELECT IFNULL(SUM(amount),0) FROM `tabTextile Cash Book` WHERE entry_type='Cash In' AND {date_cond}",
        date_args)[0][0])
    cash_out = flt(frappe.db.sql(
        f"SELECT IFNULL(SUM(amount),0) FROM `tabTextile Cash Book` WHERE entry_type='Cash Out' AND {date_cond}",
        date_args)[0][0])
    bank_in  = flt(frappe.db.sql(
        f"SELECT IFNULL(SUM(amount),0) FROM `tabTextile Bank Book` WHERE entry_type='Deposit' AND {date_cond}",
        date_args)[0][0])
    bank_out = flt(frappe.db.sql(
        f"SELECT IFNULL(SUM(amount),0) FROM `tabTextile Bank Book` WHERE entry_type='Withdrawal' AND {date_cond}",
        date_args)[0][0])

    total_inflows  = cash_in  + bank_in
    total_outflows = cash_out + bank_out
    net_flow       = total_inflows - total_outflows

    return {
        "cash_in": cash_in, "cash_out": cash_out,
        "bank_deposits": bank_in, "bank_withdrawals": bank_out,
        "total_inflows": total_inflows, "total_outflows": total_outflows,
        "net_flow": net_flow,
    }


# ─────────────────────────────────────────────────────────────
# CUSTOMER MANAGEMENT
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_customer(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    if not data.get("customer_name"):
        frappe.throw(_("Customer Name is required."))
    doc = frappe.get_doc({"doctype": "Textile Customer", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Customer created."}


@frappe.whitelist()
def update_customer(name, data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc("Textile Customer", name)
    for k, v in data.items():
        setattr(doc, k, v)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Customer updated."}


@frappe.whitelist()
def delete_customer(name):
    frappe.delete_doc("Textile Customer", name, ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Customer deleted."}


@frappe.whitelist()
def get_customers(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("status"):
            db_filters["status"] = filters["status"]
        if filters.get("search"):
            db_filters["customer_name"] = ["like", "%" + filters["search"] + "%"]
    return frappe.db.get_list(
        "Textile Customer",
        filters=db_filters,
        fields=["name", "customer_name", "mobile", "phone", "email",
                "city", "opening_balance", "credit_limit", "status"],
        order_by="customer_name asc",
        limit=200,
    )


@frappe.whitelist()
def get_customer_profile(name):
    return frappe.get_doc("Textile Customer", name).as_dict()


@frappe.whitelist()
def get_customer_sales_history(customer):
    return frappe.db.get_list(
        "Textile Sales Invoice",
        filters={"customer": customer, "docstatus": 1},
        fields=["name", "posting_date", "grand_total", "paid_amount",
                "outstanding_amount", "payment_status"],
        order_by="posting_date desc",
        limit=100,
    )


@frappe.whitelist()
def get_customer_outstanding(customer):
    rows = frappe.db.sql(
        """SELECT SUM(outstanding_amount) AS outstanding
           FROM `tabTextile Sales Invoice`
           WHERE customer=%s AND docstatus=1 AND payment_status!='Paid'""",
        customer,
        as_dict=True,
    )
    return {"outstanding": flt(rows[0].outstanding) if rows else 0.0}


# ─────────────────────────────────────────────────────────────
# SUPPLIER MANAGEMENT
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_supplier(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    if not data.get("supplier_name"):
        frappe.throw(_("Supplier Name is required."))
    doc = frappe.get_doc({"doctype": "Textile Supplier", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Supplier created."}


@frappe.whitelist()
def update_supplier(name, data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc("Textile Supplier", name)
    for k, v in data.items():
        setattr(doc, k, v)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Supplier updated."}


@frappe.whitelist()
def delete_supplier(name):
    frappe.delete_doc("Textile Supplier", name, ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Supplier deleted."}


@frappe.whitelist()
def get_suppliers(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("status"):
            db_filters["status"] = filters["status"]
        if filters.get("search"):
            db_filters["supplier_name"] = ["like", "%" + filters["search"] + "%"]
    return frappe.db.get_list(
        "Textile Supplier",
        filters=db_filters,
        fields=["name", "supplier_name", "mobile", "phone", "email",
                "city", "opening_balance", "status"],
        order_by="supplier_name asc",
        limit=200,
    )


@frappe.whitelist()
def get_supplier_profile(name):
    return frappe.get_doc("Textile Supplier", name).as_dict()


@frappe.whitelist()
def get_supplier_purchase_history(supplier):
    return frappe.db.get_list(
        "Textile Purchase Order",
        filters={"supplier": supplier, "docstatus": 1},
        fields=["name", "posting_date", "grand_total", "status"],
        order_by="posting_date desc",
        limit=100,
    )


@frappe.whitelist()
def get_supplier_outstanding(supplier):
    rows = frappe.db.sql(
        """SELECT SUM(grand_total) AS outstanding
           FROM `tabTextile Purchase Order`
           WHERE supplier=%s AND docstatus=1 AND status NOT IN ('Cancelled','Received')""",
        supplier,
        as_dict=True,
    )
    return {"outstanding": flt(rows[0].outstanding) if rows else 0.0}


# ─────────────────────────────────────────────────────────────
# HR MODULE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_employee(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc({"doctype": "Textile Employee", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Employee created."}


@frappe.whitelist()
def update_employee(name, data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc("Textile Employee", name)
    for k, v in data.items():
        setattr(doc, k, v)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Employee updated."}


@frappe.whitelist()
def get_employees(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters and filters.get("status"):
        db_filters["status"] = filters["status"]
    return frappe.db.get_list(
        "Textile Employee",
        filters=db_filters,
        fields=["name", "employee_name", "phone", "designation", "department", "salary", "status"],
        order_by="employee_name asc",
        limit=200,
    )


@frappe.whitelist()
def mark_attendance(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc({"doctype": "Textile Attendance", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Attendance marked."}


@frappe.whitelist()
def get_attendance(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("employee"):
            db_filters["employee"] = filters["employee"]
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["attendance_date"] = ["between", [filters["from_date"], filters["to_date"]]]
    return frappe.db.get_list(
        "Textile Attendance",
        filters=db_filters,
        fields=["name", "employee", "attendance_date", "status", "check_in", "check_out", "remarks"],
        order_by="attendance_date desc",
        limit=500,
    )


@frappe.whitelist()
def create_payroll(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc({"doctype": "Textile Payroll", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Payroll created."}


@frappe.whitelist()
def get_payroll(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("employee"):
            db_filters["employee"] = filters["employee"]
        if filters.get("payroll_month"):
            db_filters["payroll_month"] = filters["payroll_month"]
    return frappe.db.get_list(
        "Textile Payroll",
        filters=db_filters,
        fields=["name", "employee", "payroll_month", "basic_salary",
                "allowances", "deductions", "advance", "net_salary", "payment_status"],
        order_by="payroll_month desc",
        limit=200,
    )


# ─────────────────────────────────────────────────────────────
# DYEING ORDERS
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_dyeing_order(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc({"doctype": "Textile Dyeing Order", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Dyeing Order created."}


@frappe.whitelist()
def update_dyeing_order(name, data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc("Textile Dyeing Order", name)
    if doc.docstatus == 1:
        frappe.throw(_("Cannot edit a submitted Dyeing Order."))
    for k, v in data.items():
        setattr(doc, k, v)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Dyeing Order updated."}


@frappe.whitelist()
def send_dyeing_order(name):
    doc = frappe.get_doc("Textile Dyeing Order", name)
    if doc.status not in ("Draft",):
        frappe.throw(_("Can only send Draft Dyeing Orders."))
    doc.status = "Sent"
    doc.save(ignore_permissions=True)
    # Move grey fabric to process — decrease available stock
    create_stock_ledger_entry(
        doc.grey_fabric_item, "Main Warehouse",
        0, doc.qty, 0, "Textile Dyeing Order", doc.name, "Sent for dyeing"
    )
    # Add to process warehouse
    create_stock_ledger_entry(
        doc.grey_fabric_item, "Process Warehouse",
        doc.qty, 0, 0, "Textile Dyeing Order", doc.name, "In dyeing process"
    )
    frappe.db.commit()
    return {"message": "Dyeing Order sent and stock moved to process."}


@frappe.whitelist()
def receive_dyeing_order(name, received_data=None):
    if isinstance(received_data, str):
        import json
        received_data = json.loads(received_data)
    doc = frappe.get_doc("Textile Dyeing Order", name)
    if doc.status not in ("Sent", "In Process"):
        frappe.throw(_("Dyeing Order must be Sent or In Process to receive."))
    doc.status = "Received"
    if received_data:
        for k, v in received_data.items():
            setattr(doc, k, v)
    doc.save(ignore_permissions=True)
    # Move finished fabric from process to main warehouse
    create_stock_ledger_entry(
        doc.grey_fabric_item, "Process Warehouse",
        0, doc.qty, 0, "Textile Dyeing Order", doc.name, "Received from dyeing"
    )
    create_stock_ledger_entry(
        doc.grey_fabric_item, "Finished Warehouse",
        doc.qty, 0, flt(doc.rate), "Textile Dyeing Order", doc.name, "Finished dyed fabric"
    )
    frappe.db.commit()
    return {"message": "Dyeing Order received and finished stock updated."}


@frappe.whitelist()
def get_dyeing_orders(filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)
    db_filters = {}
    if filters:
        if filters.get("status"):
            db_filters["status"] = filters["status"]
        if filters.get("from_date") and filters.get("to_date"):
            db_filters["posting_date"] = ["between", [filters["from_date"], filters["to_date"]]]
    return frappe.db.get_list(
        "Textile Dyeing Order",
        filters=db_filters,
        fields=["name", "posting_date", "customer", "grey_fabric_item", "qty",
                "unit", "color_required", "dyeing_vendor", "expected_completion_date",
                "status", "total_cost"],
        order_by="posting_date desc",
        limit=200,
    )


# ─────────────────────────────────────────────────────────────
# SETTINGS
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_textile_settings():
    return frappe.db.get_singles_dict("Textile Settings") or {}


@frappe.whitelist()
def update_textile_settings(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)
    doc = frappe.get_doc("Textile Settings")
    for k, v in data.items():
        setattr(doc, k, v)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Settings saved."}


# ─────────────────────────────────────────────────────────────
# ITEM MANAGEMENT
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_item(data):
    if isinstance(data, str):
        import json
        data = json.loads(data)

    item_code = (data.get("item_code") or "").strip()
    item_name = (data.get("item_name") or "").strip()
    if not item_code or not item_name:
        frappe.throw(_("Item Code and Item Name are required."))

    # Prevent duplicate item_code
    if frappe.db.exists("Textile Item", item_code):
        frappe.throw(_("Item with code {0} already exists.").format(item_code))

    doc = frappe.get_doc({
        "doctype": "Textile Item",
        "item_code": item_code,
        "item_name": item_name,
        "item_group": data.get("item_group") or "Grey Fabric",
        "fabric_type": data.get("fabric_type"),
        "gsm": flt(data.get("gsm") or 0) or None,
        "width": flt(data.get("width") or 0) or None,
        "color": data.get("color"),
        "design": data.get("design"),
        "unit": data.get("unit") or "Meters",
        "reorder_level": flt(data.get("reorder_level") or 0),
        "is_active": cint(data.get("is_active", 1)),
    })
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Item created successfully."}


@frappe.whitelist()
def update_item(name, data):
    if isinstance(data, str):
        import json
        data = json.loads(data)

    doc = frappe.get_doc("Textile Item", name)

    new_item_code = (data.get("item_code") or doc.item_code or "").strip()
    new_item_name = (data.get("item_name") or doc.item_name or "").strip()
    if not new_item_code or not new_item_name:
        frappe.throw(_("Item Code and Item Name are required."))

    # Prevent code collision when renaming code
    if new_item_code != doc.item_code and frappe.db.exists("Textile Item", new_item_code):
        frappe.throw(_("Item with code {0} already exists.").format(new_item_code))

    doc.item_code = new_item_code
    doc.item_name = new_item_name
    doc.item_group = data.get("item_group") or doc.item_group
    doc.fabric_type = data.get("fabric_type")
    doc.gsm = flt(data.get("gsm") or 0) or None
    doc.width = flt(data.get("width") or 0) or None
    doc.color = data.get("color")
    doc.design = data.get("design")
    doc.unit = data.get("unit") or doc.unit
    doc.reorder_level = flt(data.get("reorder_level") or 0)
    doc.is_active = cint(data.get("is_active", 1))

    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Item updated successfully."}


@frappe.whitelist()
def delete_item(name):
    if not name:
        frappe.throw(_("Item is required."))

    # Prevent delete if referenced in inventory or transactional child tables
    refs = [
        ("Textile Inventory", "item"),
        ("Textile Purchase Order Item", "item"),
        ("Textile Sales Invoice Item", "item"),
        ("Textile GRN Item", "item"),
        ("Textile Stock Ledger", "item"),
        ("Textile Dyeing Order", "grey_fabric_item"),
    ]
    for dt, field in refs:
        if frappe.db.exists(dt, {field: name}):
            frappe.throw(_("Cannot delete item {0}. It is used in {1}.").format(name, dt))

    frappe.delete_doc("Textile Item", name, ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Item deleted successfully."}


# ─────────────────────────────────────────────────────────────
# ITEMS AUTOCOMPLETE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_items_list(search=None, filters=None):
    if isinstance(filters, str):
        import json
        filters = json.loads(filters)

    db_filters = {}
    q = search
    if filters and isinstance(filters, dict):
        q = filters.get("search") or q
        if filters.get("item_group"):
            db_filters["item_group"] = filters["item_group"]
        if str(filters.get("is_active", "")) in ("0", "1"):
            db_filters["is_active"] = cint(filters.get("is_active"))

    if q:
        db_filters["item_name"] = ["like", "%" + q + "%"]

    rows = frappe.db.get_list(
        "Textile Item",
        filters=db_filters,
        fields=["name", "item_code", "item_name", "item_group", "fabric_type",
                "gsm", "width", "color", "design", "unit", "reorder_level", "is_active"],
        order_by="item_name asc",
        limit=500,
    )

    for r in rows:
        r["status"] = "Active" if cint(r.get("is_active")) else "Inactive"
    return rows


# ─────────────────────────────────────────────────────────────
# FINISHED FABRIC STOCK
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_finished_fabric_stock(filters=None):
    """Return inventory rows for items tagged as Finished Fabric."""
    conditions = ["ti.item_group = 'Finished Fabric'"]
    values = []
    if filters and isinstance(filters, dict):
        if filters.get("name"):
            conditions.append("inv.name = %s")
            values.append(filters["name"])
    where = " AND ".join(conditions)
    return frappe.db.sql("""
        SELECT inv.name, ti.item_code, ti.item_name AS fabric_name,
               ti.color, ti.gsm, ti.width,
               inv.qty, inv.unit, inv.rate, inv.total_value,
               inv.warehouse, inv.batch_no, inv.remarks
        FROM `tabTextile Inventory` inv
        JOIN `tabTextile Item` ti ON ti.name = inv.item
        WHERE """ + where + """
        ORDER BY inv.creation desc
        LIMIT 200
    """, values, as_dict=True)


# ─────────────────────────────────────────────────────────────
# STOCK MOVEMENTS LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_stock_movements(filters=None):
    return frappe.db.sql("""
        SELECT src.posting_date, src.item,
               src.warehouse AS from_warehouse,
               IFNULL(dst.warehouse, '') AS to_warehouse,
               src.out_qty AS qty,
               src.remarks
        FROM `tabTextile Stock Ledger` src
        LEFT JOIN `tabTextile Stock Ledger` dst
            ON  dst.reference_name = src.reference_name
            AND dst.reference_type = 'Stock Movement'
            AND dst.in_qty > 0
        WHERE src.reference_type = 'Stock Movement'
          AND src.out_qty > 0
        ORDER BY src.posting_date DESC, src.creation DESC
        LIMIT 200
    """, as_dict=True)


# ─────────────────────────────────────────────────────────────
# STOCK ADJUSTMENTS LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_stock_adjustments(filters=None):
    return frappe.db.sql("""
        SELECT posting_date, item,
               CASE WHEN IFNULL(in_qty,0) > 0 THEN 'Increase' ELSE 'Decrease' END AS adjustment_type,
               IFNULL(in_qty, 0) + IFNULL(out_qty, 0) AS qty,
               reference_name AS reason,
               remarks
        FROM `tabTextile Stock Ledger`
        WHERE reference_type = 'Stock Adjustment'
        ORDER BY posting_date DESC, creation DESC
        LIMIT 200
    """, as_dict=True)


# ─────────────────────────────────────────────────────────────
# GRN LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_grn_list(filters=None):
    db_filters = {}
    if filters and isinstance(filters, dict):
        if filters.get("supplier"):
            db_filters["supplier"] = ["like", "%" + filters["supplier"] + "%"]
        if filters.get("status"):
            db_filters["status"] = filters["status"]
    return frappe.db.get_list(
        "Textile GRN",
        filters=db_filters,
        fields=["name", "supplier", "posting_date", "total_amount", "status"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )


# ─────────────────────────────────────────────────────────────
# PURCHASE RETURNS LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_purchase_returns(filters=None):
    db_filters = {}
    if filters and isinstance(filters, dict):
        if filters.get("supplier"):
            db_filters["supplier"] = ["like", "%" + filters["supplier"] + "%"]
    return frappe.db.get_list(
        "Textile Purchase Return",
        filters=db_filters,
        fields=["name", "supplier", "posting_date", "total_amount", "status"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )


# ─────────────────────────────────────────────────────────────
# SALES RETURNS LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_sales_returns(filters=None):
    db_filters = {}
    if filters and isinstance(filters, dict):
        if filters.get("customer"):
            db_filters["customer"] = ["like", "%" + filters["customer"] + "%"]
    return frappe.db.get_list(
        "Textile Sales Return",
        filters=db_filters,
        fields=["name", "customer", "posting_date", "total_amount", "status"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )


# ─────────────────────────────────────────────────────────────
# PAYMENT ENTRIES LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_payment_entries(filters=None):
    db_filters = {}
    if filters and isinstance(filters, dict):
        if filters.get("party"):
            db_filters["party"] = ["like", "%" + filters["party"] + "%"]
    return frappe.db.get_list(
        "Textile Payment Entry",
        filters=db_filters,
        fields=["name", "posting_date", "payment_type", "party_type", "party",
                "amount", "paid_from", "reference_no", "remarks"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )


# ─────────────────────────────────────────────────────────────
# GENERIC DELETE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def delete_record(doctype, name):
    allowed_doctypes = [
        "Textile Inventory", "Textile Customer", "Textile Supplier",
        "Textile Item", "Textile Employee", "Textile Purchase Order",
        "Textile Sales Invoice", "Textile Expense", "Textile Cash Book",
        "Textile Bank Book", "Textile Payment Entry", "Textile Attendance",
        "Textile Payroll", "Textile Dyeing Order", "Textile GRN",
        "Textile Purchase Return", "Textile Sales Return",
        "Textile Stock Ledger",
    ]
    if doctype not in allowed_doctypes:
        frappe.throw(_("Delete not permitted for {0}").format(doctype))
    doc = frappe.get_doc(doctype, name)
    if hasattr(doc, "status") and doc.status == "Submitted":
        frappe.throw(_("Cannot delete a Submitted document. Cancel it first."))
    frappe.delete_doc(doctype, name, ignore_permissions=True)
    return {"message": "Deleted successfully"}


# ─────────────────────────────────────────────────────────────
# REPORT HELPERS
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_stock_report(filters=None):
    """Summary of current stock per item."""
    return frappe.db.sql("""
        SELECT
            item,
            warehouse,
            SUM(in_qty) - SUM(out_qty) AS current_stock,
            AVG(rate) AS avg_rate,
            (SUM(in_qty) - SUM(out_qty)) * AVG(rate) AS stock_value
        FROM `tabTextile Stock Ledger`
        GROUP BY item, warehouse
        HAVING current_stock > 0
        ORDER BY item
    """, as_dict=True)


@frappe.whitelist()
def get_sales_report(filters=None):
    """Sales invoices summary."""
    if not filters:
        filters = {}
    conditions = "1=1"
    if filters.get("from_date"):
        conditions += " AND posting_date >= %(from_date)s"
    if filters.get("to_date"):
        conditions += " AND posting_date <= %(to_date)s"
    if filters.get("search"):
        conditions += " AND customer LIKE %(search)s"
        filters["search"] = "%" + filters["search"] + "%"
    return frappe.db.sql(f"""
        SELECT name, customer, posting_date, grand_total,
               outstanding_amount, payment_status, status
        FROM `tabTextile Sales Invoice`
        WHERE {conditions}
        ORDER BY posting_date DESC
        LIMIT 500
    """, filters, as_dict=True)


@frappe.whitelist()
def get_purchase_report(filters=None):
    """Purchase orders summary."""
    if not filters:
        filters = {}
    conditions = "1=1"
    if filters.get("from_date"):
        conditions += " AND posting_date >= %(from_date)s"
    if filters.get("to_date"):
        conditions += " AND posting_date <= %(to_date)s"
    if filters.get("search"):
        conditions += " AND supplier LIKE %(search)s"
        filters["search"] = "%" + filters["search"] + "%"
    return frappe.db.sql(f"""
        SELECT name, supplier, posting_date, grand_total, status
        FROM `tabTextile Purchase Order`
        WHERE {conditions}
        ORDER BY posting_date DESC
        LIMIT 500
    """, filters, as_dict=True)


@frappe.whitelist()
def get_expense_report(filters=None):
    """Expenses list for reports tab."""
    if not filters:
        filters = {}
    conditions = "1=1"
    if filters.get("from_date"):
        conditions += " AND posting_date >= %(from_date)s"
    if filters.get("to_date"):
        conditions += " AND posting_date <= %(to_date)s"
    if filters.get("search"):
        conditions += " AND expense_category LIKE %(search)s"
        filters["search"] = "%" + filters["search"] + "%"
    return frappe.db.sql(f"""
        SELECT posting_date, expense_category, paid_from, amount,
               vendor_or_person, reference_no, remarks
        FROM `tabTextile Expense`
        WHERE {conditions}
        ORDER BY posting_date DESC
        LIMIT 500
    """, filters, as_dict=True)


@frappe.whitelist()
def get_cash_book_flat(filters=None):
    """Flat cash book entries for reports."""
    if not filters:
        filters = {}
    db_filters = {}
    if filters.get("from_date"):
        db_filters["posting_date"] = [">=", filters["from_date"]]
    if filters.get("to_date"):
        db_filters["posting_date"] = ["<=", filters["to_date"]]
    return frappe.db.get_list(
        "Textile Cash Book",
        filters=db_filters,
        fields=["posting_date", "entry_type", "account", "party_type", "party",
                "amount", "reference_no", "remarks"],
        order_by="posting_date desc",
        limit=500,
    )


@frappe.whitelist()
def get_bank_book_flat(filters=None):
    """Flat bank book entries for reports."""
    if not filters:
        filters = {}
    db_filters = {}
    if filters.get("from_date"):
        db_filters["posting_date"] = [">=", filters["from_date"]]
    if filters.get("to_date"):
        db_filters["posting_date"] = ["<=", filters["to_date"]]
    return frappe.db.get_list(
        "Textile Bank Book",
        filters=db_filters,
        fields=["posting_date", "entry_type", "bank_account", "party",
                "amount", "reference_no", "remarks"],
        order_by="posting_date desc",
        limit=500,
    )
