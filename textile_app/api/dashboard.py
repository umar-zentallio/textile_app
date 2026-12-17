# Copyright (c) 2024, test and contributors
# For license information, please see license.txt
"""
Textile Dashboard Backend API
All whitelisted methods for the Textile ERP Dashboard.
"""
import json

import frappe
from frappe import _
from frappe.utils import nowdate, flt, cint, getdate, add_days, date_diff, get_url
from frappe.utils.pdf import get_pdf
from frappe.utils.file_manager import save_file

from textile_app import accounts, stock
from textile_app.accounts import post_money, post_party, resolve_party
from textile_app.stock import default_warehouse, stock_in, stock_out
from textile_app.texttile_app.doctype.textile_sales_invoice.textile_sales_invoice import (
    find_invoice_no_clash,
    validate_invoice_no_unique,
)


# ─────────────────────────────────────────────────────────────
# HELPER FUNCTIONS
# ─────────────────────────────────────────────────────────────

VALID_UNITS = ("Yards", "Meters", "Kg", "Pcs")
FALLBACK_UNIT = "Yards"
_UNIT_ALIASES = {
    "yard": "Yards", "yards": "Yards", "yd": "Yards", "yds": "Yards",
    "meter": "Meters", "meters": "Meters", "mtr": "Meters", "m": "Meters",
    "kg": "Kg", "kgs": "Kg", "pc": "Pcs", "pcs": "Pcs",
}

# Display-name field of each "party / master" doctype.
TITLE_FIELDS = {
    "Textile Customer": "customer_name",
    "Textile Supplier": "supplier_name",
    "Textile Employee": "employee_name",
    "Textile Item": "item_name",
}


def get_default_unit():
    unit = frappe.db.get_single_value("Textile Settings", "default_unit")
    return unit if unit in VALID_UNITS else FALLBACK_UNIT


def norm_unit(unit):
    """Map free-form unit text (e.g. 'KG', 'yard') to a valid Select option."""
    unit = (unit or "").strip()
    if unit in VALID_UNITS:
        return unit
    return _UNIT_ALIASES.get(unit.lower()) or get_default_unit()


def parse_filters(value):
    """frappe.call sends dicts as JSON strings; always hand back a dict."""
    if not value:
        return {}
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return {}
    return value if isinstance(value, dict) else {}


def parse_data(value):
    if isinstance(value, str):
        value = json.loads(value)
    return value or {}


def like(text):
    return "%" + str(text).strip() + "%"


def apply_date_range(db_filters, field, f):
    """from/to dates work independently (either one alone is fine)."""
    from_date, to_date = f.get("from_date"), f.get("to_date")
    if from_date and to_date:
        db_filters[field] = ["between", [from_date, to_date]]
    elif from_date:
        db_filters[field] = [">=", from_date]
    elif to_date:
        db_filters[field] = ["<=", to_date]


def sql_date_range(conditions, values, column, f):
    if f.get("from_date"):
        conditions.append(f"{column} >= %s")
        values.append(f["from_date"])
    if f.get("to_date"):
        conditions.append(f"{column} <= %s")
        values.append(f["to_date"])


def match_names(doctype, text, extra_fields=()):
    """Docnames whose ID, display name or extra fields contain `text`."""
    title = TITLE_FIELDS[doctype]
    or_filters = [[doctype, "name", "like", like(text)], [doctype, title, "like", like(text)]]
    for field in extra_fields:
        or_filters.append([doctype, field, "like", like(text)])
    names = frappe.get_all(doctype, or_filters=or_filters, pluck="name", limit=1000)
    return names or ["__no_match__"]


def attach_names(rows, field, doctype, target):
    """Add a display-name column (e.g. customer_name) next to a Link column."""
    ids = list({r.get(field) for r in rows if r.get(field)})
    if not ids:
        return rows
    title = TITLE_FIELDS[doctype]
    names = dict(frappe.get_all(doctype, filters={"name": ["in", ids]}, fields=["name", title], as_list=True))
    for r in rows:
        r[target] = names.get(r.get(field)) or r.get(field) or ""
    return rows

def validate_positive_qty_rate(qty, rate=None):
    if flt(qty) <= 0:
        frappe.throw(_("Quantity must be greater than zero."))
    if rate is not None and flt(rate) < 0:
        frappe.throw(_("Rate cannot be negative."))


def calculate_total(items):
    total_qty = sum(flt(i.get("qty") or i.get("qty_received", 0)) for i in items)
    total_amount = sum(flt(i.get("amount", 0)) for i in items)
    return total_qty, total_amount


def create_stock_ledger_entry(item, warehouse, in_qty, out_qty, rate, reference_type, reference_name,
                              remarks="", posting_date=None):
    return stock.ledger_entry(item, warehouse, in_qty, out_qty, rate, reference_type, reference_name,
                              remarks, posting_date)


def unique_ref(prefix):
    return f"{prefix}-{nowdate().replace('-', '')}-{frappe.generate_hash(length=6).upper()}"


def ensure_customer_exists(customer_value):
    """Return Textile Customer name. Auto-create customer if user provided a new name."""
    customer_value = (customer_value or "").strip()
    if not customer_value:
        frappe.throw(_("Client is required."))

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


def ensure_supplier_exists(supplier_value, required=True):
    """Return Textile Supplier name from an ID or a supplier name; auto-create new names."""
    supplier_value = (supplier_value or "").strip()
    if not supplier_value:
        if required:
            frappe.throw(_("Supplier is required."))
        return None
    if frappe.db.exists("Textile Supplier", supplier_value):
        return supplier_value
    existing = frappe.db.get_value("Textile Supplier", {"supplier_name": supplier_value}, "name")
    if existing:
        return existing
    doc = frappe.get_doc({
        "doctype": "Textile Supplier",
        "supplier_name": supplier_value,
        "status": "Active",
    })
    doc.insert(ignore_permissions=True)
    return doc.name


def resolve_employee(value):
    """Return Textile Employee name from an ID or an employee name."""
    value = (value or "").strip()
    if not value:
        frappe.throw(_("Employee is required."))
    if frappe.db.exists("Textile Employee", value):
        return value
    existing = frappe.db.get_value("Textile Employee", {"employee_name": value}, "name")
    if not existing:
        frappe.throw(_("Employee {0} not found. Add the employee first.").format(value))
    return existing


def resolve_item(value, required=True):
    """Return Textile Item name from an item code or an item name."""
    value = (value or "").strip()
    if not value:
        if required:
            frappe.throw(_("Item is required."))
        return None
    if frappe.db.exists("Textile Item", value):
        return value
    existing = frappe.db.get_value("Textile Item", {"item_name": value}, "name")
    if not existing and required:
        frappe.throw(_("Item {0} not found. Create the item first.").format(value))
    return existing


def clean_item_rows(items):
    """Drop blank rows, resolve item codes and normalise units for child tables."""
    rows = []
    for row in items or []:
        if not (row.get("item") or "").strip():
            continue
        row = dict(row)
        row["item"] = resolve_item(row["item"])
        if "unit" in row:
            row["unit"] = norm_unit(row.get("unit"))
        rows.append(row)
    return rows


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

    today_purchases = purchases_total(today, today)
    cash_balance, bank_balance = accounts.money_balance()

    total_stock_value = frappe.db.sql(
        "SELECT IFNULL(SUM(qty * rate),0) FROM `tabTextile Inventory` WHERE qty > 0"
    )[0][0]

    low_stock_count = len(low_stock_rows())

    receivables = sum(v for v in accounts.party_balance("Customer").values() if v > 0)
    payables = sum(v for v in accounts.party_balance("Supplier").values() if v > 0)

    total_customers = frappe.db.count("Textile Customer", {"status": "Active"})
    total_suppliers = frappe.db.count("Textile Supplier", {"status": "Active"})

    pending_dyeing = frappe.db.count("Textile Dyeing Order", {
        "status": ["in", ["Sent", "In Process"]]
    })

    # Today's net profit, worked out exactly like the Profit & Loss report.
    net_profit = profit_and_loss(today, today)["net_profit"]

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
    attach_names(sales, "customer", "Textile Customer", "customer_name")
    attach_names(purchases, "supplier", "Textile Supplier", "supplier_name")
    txns = []
    for s in sales:
        txns.append({"type": "Sale", "ref": s.name, "doctype": "Textile Sales Invoice", "party": s.customer_name,
                     "date": str(s.posting_date), "amount": flt(s.grand_total), "status": s.payment_status})
    for p in purchases:
        txns.append({"type": "Purchase", "ref": p.name, "doctype": "Textile Purchase Order", "party": p.supplier_name,
                     "date": str(p.posting_date), "amount": flt(p.grand_total), "status": p.status})
    txns.sort(key=lambda x: x["date"], reverse=True)
    return txns[:cint(limit)]


@frappe.whitelist()
def get_sales_purchase_chart(days=30):
    from frappe.utils import add_days, getdate
    end_date = getdate(nowdate())
    start_date = add_days(end_date, -int(days))
    def by_day(sql):
        return {str(d): flt(v) for d, v in frappe.db.sql(sql, (start_date, end_date))}

    sales = by_day("""SELECT posting_date, SUM(grand_total) FROM `tabTextile Sales Invoice`
                      WHERE docstatus=1 AND posting_date BETWEEN %s AND %s GROUP BY posting_date""")
    purchases = _purchases_by_day(start_date, end_date)
    labels, sales_data, purchase_data = [], [], []
    current = start_date
    while current <= end_date:
        date_str = str(current)
        labels.append(date_str)
        sales_data.append(sales.get(date_str, 0.0))
        purchase_data.append(purchases.get(date_str, 0.0))
        current = add_days(current, 1)
    return {"labels": labels, "sales": sales_data, "purchases": purchase_data}


def _purchases_by_day(start_date, end_date):
    rows = frappe.db.sql(
        """SELECT d, SUM(t) FROM (
               SELECT posting_date AS d, grand_total AS t FROM `tabTextile Purchase Order`
               WHERE docstatus=1 AND posting_date BETWEEN %s AND %s
               UNION ALL
               SELECT posting_date, total_amount FROM `tabTextile GRN`
               WHERE docstatus=1 AND IFNULL(purchase_order,'')='' AND posting_date BETWEEN %s AND %s
           ) x GROUP BY d""",
        (start_date, end_date, start_date, end_date))
    return {str(d): flt(v) for d, v in rows}


def purchases_total(from_date=None, to_date=None):
    """Purchases booked: submitted POs + GRNs made without a PO (direct purchases)."""
    def total(sql_table, col, extra):
        conds, vals = ["docstatus=1", extra], []
        sql_date_range(conds, vals, "posting_date", {"from_date": from_date, "to_date": to_date})
        return flt(frappe.db.sql(f"SELECT IFNULL(SUM({col}),0) FROM `{sql_table}` WHERE " + " AND ".join(conds), vals)[0][0])
    return (total("tabTextile Purchase Order", "grand_total", "1=1")
            + total("tabTextile GRN", "total_amount", "IFNULL(purchase_order,'')=''"))


def low_stock_rows(search=None):
    """Items whose total saleable stock is at or below their reorder level."""
    settings = frappe.db.get_singles_dict("Textile Settings") or {}
    default_level = flt(settings.get("low_stock_reorder_level") or 10)
    conditions, values = ["IFNULL(inv.warehouse,'') != %s"], [stock.PROCESS_WAREHOUSE]
    if search:
        conditions.append("(ti.name LIKE %s OR ti.item_name LIKE %s)")
        values += [like(search)] * 2
    return frappe.db.sql(
        f"""SELECT ti.name AS item, ti.item_code, ti.item_name,
                   IF(IFNULL(ti.reorder_level,0) > 0, ti.reorder_level, %s) AS reorder_level,
                   SUM(inv.qty) AS current_stock, SUM(inv.qty) AS qty, SUM(inv.packs) AS packs,
                   MAX(inv.unit) AS unit,
                   GROUP_CONCAT(DISTINCT IF(inv.qty > 0, inv.warehouse, NULL)) AS warehouse,
                   MAX(inv.supplier) AS supplier
            FROM `tabTextile Inventory` inv
            JOIN `tabTextile Item` ti ON ti.name = inv.item
            WHERE {' AND '.join(conditions)}
            GROUP BY ti.name
            HAVING current_stock <= reorder_level
            ORDER BY current_stock ASC""",
        [default_level] + values, as_dict=True)


@frappe.whitelist()
def get_low_stock_items(limit=20):
    rows = low_stock_rows()[:cint(limit)]
    for r in rows:
        r["shortage_qty"] = flt(r.reorder_level) - flt(r.current_stock)
    return rows


# ─────────────────────────────────────────────────────────────
# INVENTORY
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_grey_fabric_stock(filters=None):
    filters = parse_filters(filters)
    conditions = ["1=1"]
    values = []
    if filters.get("item"):
        conditions.append("(inv.item LIKE %s OR ti.item_code LIKE %s OR ti.item_name LIKE %s)")
        values += [like(filters["item"])] * 3
    if filters.get("supplier"):
        conditions.append("(inv.supplier LIKE %s OR sup.supplier_name LIKE %s)")
        values += [like(filters["supplier"])] * 2
    if filters.get("color"):
        conditions.append("ti.color LIKE %s")
        values.append(like(filters["color"]))
    if filters.get("name"):
        conditions.append("inv.name = %s")
        values.append(filters["name"])
    elif not cint(filters.get("show_empty")):
        conditions.append("inv.qty > 0")   # lots that are fully sold / moved are history
    if filters.get("warehouse"):
        conditions.append("inv.warehouse LIKE %s")
        values.append(like(filters["warehouse"]))
    where = " AND ".join(conditions)
    return frappe.db.sql("""
        SELECT inv.name,
               IFNULL(ti.item_code, inv.item) AS article_code,
               IFNULL(ti.item_name, inv.item) AS fabric_name,
               ti.gsm, ti.width, ti.color, ti.design,
               inv.supplier, IFNULL(sup.supplier_name, inv.supplier) AS supplier_name,
               inv.qty, inv.unit, inv.rate, inv.total_value,
               inv.packs, inv.qty_per_pack,
               inv.warehouse, inv.batch_no, inv.roll_no, inv.roll_no AS pack_no,
               inv.date, inv.remarks
        FROM `tabTextile Inventory` inv
        LEFT JOIN `tabTextile Item` ti ON ti.name = inv.item
        LEFT JOIN `tabTextile Supplier` sup ON sup.name = inv.supplier
        WHERE """ + where + """
        ORDER BY inv.date desc, inv.creation desc
        LIMIT 200
    """, values, as_dict=True)


@frappe.whitelist()
def create_grey_fabric_stock(data):
    data = parse_data(data)
    if cint(data.get("packs")) > 0 and flt(data.get("qty_per_pack")) > 0:
        data["qty"] = cint(data["packs"]) * flt(data["qty_per_pack"])
    validate_positive_qty_rate(data.get("qty"), data.get("rate"))
    data["unit"] = norm_unit(data.get("unit"))
    data["supplier"] = ensure_supplier_exists(data.get("supplier"), required=False)
    # Resolve item from article_code / item_code
    article_code = (data.get("article_code") or data.get("item") or "").strip()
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
            "unit": data["unit"],
            "qty_per_pack": flt(data.get("qty_per_pack")) or None,
            "is_active": 1,
        })
        item_doc.insert(ignore_permissions=True)
        item_name = item_doc.name
    inv_data = {
        "doctype": "Textile Inventory",
        "item": item_name,
        "warehouse": (data.get("warehouse") or "").strip() or default_warehouse(),
        "batch_no": data.get("batch_no"),
        "roll_no": data.get("pack_no") or data.get("roll_no"),
        "packs": cint(data.get("packs")),
        "qty_per_pack": flt(data.get("qty_per_pack")),
        "qty": flt(data.get("qty", 0)),
        "unit": data["unit"],
        "rate": flt(data.get("rate", 0)),
        "supplier": data.get("supplier"),
        "date": data.get("date") or nowdate(),
        "remarks": data.get("remarks"),
    }
    doc = frappe.get_doc(inv_data)
    doc.total_value = flt(data.get("qty", 0)) * flt(data.get("rate", 0))
    doc.insert(ignore_permissions=True)
    create_stock_ledger_entry(
        doc.item, doc.warehouse, doc.qty, 0, doc.rate, "Textile Inventory", doc.name,
        doc.remarks or "Stock entry", doc.date
    )
    frappe.db.commit()
    return {"name": doc.name, "message": "Stock entry created successfully."}


@frappe.whitelist()
def update_grey_fabric_stock(name, data):
    data = parse_data(data)
    if data.get("pack_no") is not None:
        data["roll_no"] = data.pop("pack_no")
    if data.get("unit") is not None:
        data["unit"] = norm_unit(data["unit"])
    if "supplier" in data:
        data["supplier"] = ensure_supplier_exists(data.get("supplier"), required=False)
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
    inv_fields = {"item", "warehouse", "batch_no", "roll_no", "packs", "qty_per_pack",
                  "qty", "unit", "rate", "supplier", "date", "remarks"}
    if cint(data.get("packs")) > 0 and flt(data.get("qty_per_pack")) > 0:
        data["qty"] = cint(data["packs"]) * flt(data["qty_per_pack"])
    if data.get("item"):
        data["item"] = resolve_item(data["item"])
    doc = frappe.get_doc("Textile Inventory", name)
    before = (doc.item, doc.warehouse or default_warehouse(), flt(doc.qty))
    for k, v in data.items():
        if k in inv_fields and v is not None:
            setattr(doc, k, v)
    if flt(doc.qty) < 0:
        frappe.throw(_("Quantity cannot be negative."))
    doc.warehouse = (doc.warehouse or "").strip() or default_warehouse()
    doc.total_value = flt(doc.qty) * flt(doc.rate)
    doc.save(ignore_permissions=True)
    # Keep the stock ledger in step with the edited lot.
    after = (doc.item, doc.warehouse, flt(doc.qty))
    if before[:2] == after[:2]:
        diff = after[2] - before[2]
        if abs(diff) > stock.QTY_EPSILON:
            create_stock_ledger_entry(doc.item, doc.warehouse, max(diff, 0), max(-diff, 0), doc.rate,
                                      "Textile Inventory", doc.name, "Stock entry edited")
    else:
        if before[2] > 0:
            create_stock_ledger_entry(before[0], before[1], 0, before[2], doc.rate,
                                      "Textile Inventory", doc.name, "Stock entry edited (moved)")
        if after[2] > 0:
            create_stock_ledger_entry(after[0], after[1], after[2], 0, doc.rate,
                                      "Textile Inventory", doc.name, "Stock entry edited (moved)")
    frappe.db.commit()
    return {"name": doc.name, "message": "Stock entry updated."}


def _delete_lot(name):
    doc = frappe.get_doc("Textile Inventory", name)
    if flt(doc.qty) > 0:
        create_stock_ledger_entry(doc.item, doc.warehouse or default_warehouse(), 0, doc.qty, doc.rate,
                                  "Textile Inventory", doc.name, "Stock entry deleted")
    frappe.delete_doc("Textile Inventory", name, ignore_permissions=True)


@frappe.whitelist()
def delete_grey_fabric_stock(name):
    _delete_lot(name)
    frappe.db.commit()
    return {"message": "Deleted successfully."}


@frappe.whitelist()
def get_stock_ledger(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    item_text = filters.get("item") or filters.get("search")
    if item_text:
        db_filters["item"] = ["in", match_names("Textile Item", item_text)]
    if filters.get("warehouse"):
        db_filters["warehouse"] = ["like", like(filters["warehouse"])]
    apply_date_range(db_filters, "posting_date", filters)
    rows = frappe.db.get_list(
        "Textile Stock Ledger",
        filters=db_filters,
        fields=["name", "posting_date", "item", "warehouse", "opening_qty", "in_qty",
                "out_qty", "balance_qty", "rate", "value", "reference_type",
                "reference_name", "remarks"],
        order_by="posting_date desc, creation desc",
        limit=500,
    )
    return attach_names(rows, "item", "Textile Item", "item_name")


@frappe.whitelist()
def create_stock_movement(data):
    data = parse_data(data)
    item = resolve_item(data.get("item"))
    qty = flt(data.get("qty", 0))
    from_wh = (data.get("from_warehouse") or "").strip() or default_warehouse()
    to_wh = (data.get("to_warehouse") or "").strip()
    if not item or qty <= 0:
        frappe.throw(_("Item and positive quantity required."))
    if not to_wh:
        frappe.throw(_("To Warehouse is required."))
    if from_wh == to_wh:
        frappe.throw(_("From and To warehouse are the same."))
    ref_name = unique_ref("MOVE")
    date = data.get("posting_date") or nowdate()
    remarks = data.get("remarks") or f"{from_wh} → {to_wh}"
    packs = cint(data.get("packs"))
    moved = stock_out(item, qty, "Stock Movement", ref_name, packs=packs, warehouse=from_wh,
                      remarks=remarks, posting_date=date)
    stock_in(item, qty, "Stock Movement", ref_name, rate=moved["cost"] / qty, packs=packs,
             warehouse=to_wh, remarks=remarks, posting_date=date)
    frappe.db.commit()
    return {"name": ref_name, "message": "Stock movement created."}


@frappe.whitelist()
def create_stock_adjustment(data):
    data = parse_data(data)
    item = resolve_item(data.get("item"))
    adj_type = data.get("adjustment_type")
    qty = flt(data.get("qty", 0))
    if not item or qty <= 0:
        frappe.throw(_("Item and positive quantity required."))
    if adj_type not in ("Increase", "Decrease"):
        frappe.throw(_("Adjustment Type must be Increase or Decrease."))
    warehouse = (data.get("warehouse") or "").strip()
    ref_name = unique_ref("ADJ")
    date = data.get("posting_date") or nowdate()
    reason = data.get("reason") or f"Stock {adj_type.lower()}"
    if adj_type == "Increase":
        rate = flt(data.get("rate")) or stock.average_rate(item)
        stock_in(item, qty, "Stock Adjustment", ref_name, rate=rate, packs=cint(data.get("packs")),
                 warehouse=warehouse or default_warehouse(), remarks=reason, posting_date=date)
    else:
        stock_out(item, qty, "Stock Adjustment", ref_name, packs=cint(data.get("packs")),
                  warehouse=warehouse or None, remarks=reason, posting_date=date)
    frappe.db.commit()
    return {"name": ref_name, "message": "Stock adjustment applied."}


# ─────────────────────────────────────────────────────────────
# PURCHASE MODULE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_purchase_order(data):
    data = parse_data(data)
    data["supplier"] = ensure_supplier_exists(data.get("supplier"))
    items = clean_item_rows(data.pop("items", []))
    doc = frappe.get_doc({"doctype": "Textile Purchase Order", **data})
    for item in items:
        doc.append("items", item)
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Purchase Order created."}


@frappe.whitelist()
def update_purchase_order(name, data):
    data = parse_data(data)
    doc = frappe.get_doc("Textile Purchase Order", name)
    if doc.docstatus == 1:
        frappe.throw(_("Cannot edit a submitted Purchase Order."))
    items = data.pop("items", None)
    if items is not None:
        items = clean_item_rows(items)
    if "supplier" in data:
        data["supplier"] = ensure_supplier_exists(data.get("supplier"))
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
    # The PO is the purchase bill: we now owe the supplier.
    post_party("Supplier", doc.supplier, 0, doc.grand_total, "Textile Purchase Order", doc.name,
               remarks=f"PO {doc.name}", posting_date=doc.posting_date)
    frappe.db.commit()
    return {"message": "Purchase Order submitted."}


@frappe.whitelist()
def cancel_purchase_order(name):
    doc = frappe.get_doc("Textile Purchase Order", name)
    if doc.docstatus != 1:
        frappe.throw(_("Only submitted Purchase Orders can be cancelled."))
    grn = frappe.db.get_value("Textile GRN", {"purchase_order": name, "docstatus": 1}, "name")
    if grn:
        frappe.throw(_("Goods were already received against this PO (GRN {0}). It cannot be cancelled.").format(grn))
    doc.docstatus = 2
    doc.status = "Cancelled"
    doc.save(ignore_permissions=True)
    post_party("Supplier", doc.supplier, doc.grand_total, 0, "PO Cancelled", doc.name, against=doc.name,
               remarks=f"PO {doc.name} cancelled")
    frappe.db.commit()
    return {"message": "Purchase Order cancelled."}


@frappe.whitelist()
def get_purchase_orders(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    if filters.get("name"):
        db_filters["name"] = filters["name"]
    if filters.get("supplier"):
        db_filters["supplier"] = ["in", match_names("Textile Supplier", filters["supplier"])]
    if filters.get("search"):
        db_filters["name"] = ["like", like(filters["search"])]
    if filters.get("status"):
        db_filters["status"] = filters["status"]
    apply_date_range(db_filters, "posting_date", filters)
    rows = frappe.db.get_list(
        "Textile Purchase Order",
        filters=db_filters,
        fields=["name", "supplier", "posting_date", "expected_date",
                "grand_total", "status", "total_qty", "total_packs"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )
    return attach_names(rows, "supplier", "Textile Supplier", "supplier_name")


@frappe.whitelist()
def create_grn(data):
    data = parse_data(data)
    data["supplier"] = ensure_supplier_exists(data.get("supplier"))
    if not data.get("purchase_order"):
        data.pop("purchase_order", None)
    items = clean_item_rows(data.pop("items", []))
    if not items:
        frappe.throw(_("Add at least one item."))
    for row in items:
        row["amount"] = flt(row.get("qty_received")) * flt(row.get("rate"))
    data["total_qty"] = sum(flt(r.get("qty_received")) for r in items)
    data["total_amount"] = sum(flt(r.get("amount")) for r in items)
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
    warehouse = (doc.warehouse or "").strip() or default_warehouse()
    for item in doc.items:
        stock_in(item.item, item.qty_received, "Textile GRN", doc.name, rate=item.rate,
                 packs=item.packs, qty_per_pack=item.qty_per_pack, warehouse=warehouse,
                 unit=item.unit, supplier=doc.supplier, remarks=f"GRN {doc.name}",
                 posting_date=doc.posting_date)
    if doc.purchase_order:
        # The PO already booked what we owe; the GRN only brings the goods in.
        ordered = flt(frappe.db.get_value("Textile Purchase Order", doc.purchase_order, "total_qty"))
        received = flt(frappe.db.sql(
            """SELECT IFNULL(SUM(total_qty),0) FROM `tabTextile GRN`
               WHERE purchase_order=%s AND docstatus=1""", doc.purchase_order)[0][0])
        if ordered and received >= ordered:
            frappe.db.set_value("Textile Purchase Order", doc.purchase_order, "status", "Received")
    else:
        # Direct purchase without a PO: this GRN is the purchase bill.
        post_party("Supplier", doc.supplier, 0, doc.total_amount, "Textile GRN", doc.name,
                   remarks=f"GRN {doc.name}", posting_date=doc.posting_date)
    frappe.db.commit()
    return {"message": "GRN submitted and inventory updated."}


@frappe.whitelist()
def get_supplier_ledger(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    supplier_text = filters.get("supplier") or filters.get("search")
    if supplier_text:
        db_filters["supplier"] = ["in", match_names("Textile Supplier", supplier_text)]
    apply_date_range(db_filters, "posting_date", filters)
    rows = frappe.db.get_list(
        "Textile Supplier Ledger",
        filters=db_filters,
        fields=["name", "posting_date", "supplier", "voucher_type", "voucher_no", "against_voucher",
                "debit", "credit", "balance", "remarks"],
        order_by="posting_date asc, creation asc",
        limit=2000,
    )
    accounts.ledger_with_running_balance("Supplier", rows, filters.get("from_date"))
    return attach_names(rows, "supplier", "Textile Supplier", "supplier_name")


def bill_wise_rows(party_type, filters):
    """Open bills (invoices / POs / direct GRNs / opening balance) with what is still due."""
    cfg = accounts.PARTY[party_type]
    text = (filters.get(cfg["field"]) or filters.get("search") or "").strip()
    parties = frappe.db.sql_list(
        f"""SELECT DISTINCT `{cfg['field']}` FROM `tab{cfg['ledger']}`
            UNION SELECT name FROM `tab{cfg['master']}` WHERE IFNULL(opening_balance,0) > 0""")
    names = dict(frappe.get_all(cfg["master"], fields=["name", cfg["title"]], as_list=True))
    from_date, to_date = filters.get("from_date"), filters.get("to_date")
    today = getdate(nowdate())
    out = []
    for party in parties:
        bills, _advance = accounts.bill_wise(party_type, party)
        for b in bills:
            if b["outstanding"] <= accounts.EPS:
                continue
            date = b["posting_date"]
            if from_date and date and getdate(date) < getdate(from_date):
                continue
            if to_date and date and getdate(date) > getdate(to_date):
                continue
            row = frappe._dict({
                cfg["field"]: party, cfg["title"]: names.get(party, party),
                "voucher_type": b["voucher_type"], "voucher_no": b["voucher_no"],
                "posting_date": date, "total_amount": flt(b["amount"], 2),
                "paid_amount": flt(b["settled"], 2), "pending_amount": b["outstanding"],
                "aging_days": (today - getdate(date)).days if date else None,
            })
            if text:
                hay = " ".join(str(v or "") for v in (party, row[cfg["title"]], b["voucher_no"])).lower()
                if text.lower() not in hay:
                    continue
            out.append(row)
    return out


@frappe.whitelist()
def get_pending_payments(filters=None):
    filters = parse_filters(filters)
    rows = bill_wise_rows("Supplier", filters)
    po_info = {r.name: r for r in frappe.get_all(
        "Textile Purchase Order", filters={"name": ["in", [r.voucher_no for r in rows] or [""]]},
        fields=["name", "expected_date", "status"])}
    for r in rows:
        po = po_info.get(r.voucher_no)
        r["due_date"] = po.expected_date if po else None
        r["status"] = po.status if po else ("Opening" if r.voucher_type == "Opening Balance" else "Received")
    rows.sort(key=lambda r: (r.aging_days is None, -(r.aging_days or 0)))
    return rows


@frappe.whitelist()
def create_purchase_return(data):
    data = parse_data(data)
    data["supplier"] = ensure_supplier_exists(data.get("supplier"))
    if not data.get("grn"):
        data.pop("grn", None)
    data["item"] = resolve_item(data.get("item"))
    if flt(data.get("total_qty")) <= 0:
        frappe.throw(_("Return quantity must be greater than zero."))
    if flt(data.get("total_qty")) and not flt(data.get("rate")):
        data["rate"] = flt(data.get("total_amount")) / flt(data["total_qty"])
    if not flt(data.get("total_amount")):
        data["total_amount"] = flt(data.get("total_qty")) * flt(data.get("rate"))
    doc = frappe.get_doc({"doctype": "Textile Purchase Return", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Purchase Return created."}


@frappe.whitelist()
def submit_purchase_return(name):
    doc = frappe.get_doc("Textile Purchase Return", name)
    if doc.docstatus != 0:
        frappe.throw(_("Only Draft returns can be submitted."))
    if not doc.item:
        frappe.throw(_("Select the item being returned."))
    doc.docstatus = 1
    doc.status = "Submitted"
    doc.save(ignore_permissions=True)
    grn_wh, bill = None, None
    if doc.grn:
        grn_wh, po = frappe.db.get_value("Textile GRN", doc.grn, ["warehouse", "purchase_order"])
        bill = po or doc.grn
    # Goods go back to the supplier: take them out of the GRN's warehouse (or any).
    stock_out(doc.item, doc.total_qty, "Textile Purchase Return", doc.name,
              warehouse=grn_wh if grn_wh and stock.available_qty(doc.item, grn_wh) >= flt(doc.total_qty) else None,
              remarks="Returned to supplier", posting_date=doc.posting_date)
    post_party("Supplier", doc.supplier, doc.total_amount, 0, "Textile Purchase Return", doc.name,
               against=bill, remarks=f"Purchase return {doc.name}", posting_date=doc.posting_date)
    frappe.db.commit()
    return {"message": "Purchase Return submitted."}


# ─────────────────────────────────────────────────────────────
# SALES MODULE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_sales_invoice(data):
    data = parse_data(data)
    data["customer"] = ensure_customer_exists(data.get("customer"))
    items = clean_item_rows(data.pop("items", []))
    doc = frappe.get_doc({"doctype": "Textile Sales Invoice", **data})
    for item in items:
        doc.append("items", item)
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Sales Invoice created."}


@frappe.whitelist()
def update_sales_invoice(name, data):
    data = parse_data(data)
    doc = frappe.get_doc("Textile Sales Invoice", name)
    if doc.docstatus == 1:
        frappe.throw(_("Cannot edit a submitted invoice."))
    items = data.pop("items", None)
    if items is not None:
        items = clean_item_rows(items)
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
    if not doc.items:
        frappe.throw(_("Add at least one item."))
    # Check every item first, so the user sees all shortages at once.
    needed = {}
    for item in doc.items:
        needed[item.item] = needed.get(item.item, 0) + flt(item.qty)
    short = []
    for item, qty in needed.items():
        available = stock.available_qty(item)
        if available + stock.QTY_EPSILON < qty:
            short.append(_("{0}: available {1}, required {2}").format(
                stock._item_label(item), stock._fmt(available), stock._fmt(qty)))
    if short:
        frappe.throw("<br>".join(short), title=_("Insufficient Stock"))
    doc.docstatus = 1
    doc.status = "Submitted"
    doc.outstanding_amount = doc.grand_total - flt(doc.paid_amount)
    doc.save(ignore_permissions=True)
    # Take the stock out across all lots and warehouses, oldest first.
    for item in doc.items:
        stock_out(item.item, item.qty, "Textile Sales Invoice", doc.name, packs=item.packs,
                  remarks=f"Sold on {doc.invoice_no or doc.name}", posting_date=doc.posting_date)
    # The client now owes us the invoice amount.
    post_party("Customer", doc.customer, doc.grand_total, 0, "Textile Sales Invoice", doc.name,
               remarks=f"Invoice {doc.invoice_no or doc.name}", posting_date=doc.posting_date)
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
    # Goods come back into the lots / warehouses they were taken from.
    stock.reverse_stock("Textile Sales Invoice", doc.name, remarks=f"Invoice {doc.invoice_no or doc.name} cancelled")
    # Any payment already received stays on the client's account (used for other bills / advance).
    post_party("Customer", doc.customer, 0, doc.grand_total, "Invoice Cancelled", doc.name, against=doc.name,
               remarks=f"Invoice {doc.invoice_no or doc.name} cancelled")
    frappe.db.commit()
    return {"message": "Sales Invoice cancelled."}


@frappe.whitelist()
def get_sales_invoices(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    if filters.get("name"):
        db_filters["name"] = filters["name"]
    if filters.get("customer"):
        db_filters["customer"] = ["in", match_names("Textile Customer", filters["customer"], ("mobile",))]
    or_filters = None
    if filters.get("search"):
        q = like(filters["search"])
        or_filters = [["name", "like", q], ["invoice_no", "like", q]]
    # Accept both 'status' and 'payment_status'; route to correct field
    raw_status = filters.get("status") or filters.get("payment_status")
    if raw_status:
        if raw_status in ("Paid", "Partial", "Unpaid"):
            db_filters["payment_status"] = raw_status
        else:
            db_filters["status"] = raw_status
    apply_date_range(db_filters, "posting_date", filters)
    rows = frappe.db.get_list(
        "Textile Sales Invoice",
        filters=db_filters,
        or_filters=or_filters,
        fields=["name", "invoice_no", "customer", "posting_date", "due_date", "grand_total", "total_packs",
                "paid_amount", "outstanding_amount", "payment_status", "status"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )
    return attach_names(rows, "customer", "Textile Customer", "customer_name")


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
                <td style='text-align:right'>{cint(it.packs) or ''}</td>
                <td style='text-align:right'>{flt(it.qty_per_pack):,.2f}</td>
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
                    <div><b>Invoice No:</b> {escape_html(doc.invoice_no or doc.name)}</div>
                    <div><b>Date:</b> {escape_html(str(doc.posting_date or ''))}</div>
                    <div><b>Due Date:</b> {escape_html(str(doc.due_date or ''))}</div>
                    <div><b>Status:</b> {escape_html(doc.status or '')} / {escape_html(doc.payment_status or '')}</div>
                </div>
            </div>

            <div style="margin-bottom:14px;">
                <div><b>Client ID:</b> {escape_html(doc.customer or '')}</div>
                <div><b>Client Name:</b> {escape_html(customer_name)}</div>
                <div><b>Remarks:</b> {escape_html(doc.remarks or '-')}</div>
            </div>

            <table style="width:100%; border-collapse: collapse; margin-bottom: 12px;">
                <thead>
                    <tr style="background:#f2f4f7;">
                        <th style="border:1px solid #ddd; padding:6px;">#</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:left;">Item</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">GSM</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">Width</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">Packs</th>
                        <th style="border:1px solid #ddd; padding:6px; text-align:right;">Qty/Pack</th>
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
                    <tr><td style="padding:6px; border:1px solid #ddd;">Total Packs</td><td style="padding:6px; border:1px solid #ddd; text-align:right;">{cint(doc.total_packs)}</td></tr>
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
        f"{(doc.invoice_no or doc.name).replace('/', '-')}.pdf",
        pdf_bytes,
        "Textile Sales Invoice",
        doc.name,
        is_private=0,
    )
    return {"file_url": file_doc.file_url}


def find_sales_invoice(value):
    """Sales invoice ID from its system ID or its printed invoice number."""
    value = (value or "").strip()
    if not value:
        return None
    if frappe.db.exists("Textile Sales Invoice", value):
        return value
    return frappe.db.get_value("Textile Sales Invoice", {"invoice_no": value}, "name")


@frappe.whitelist()
def receive_customer_payment(data):
    data = parse_data(data)
    invoice_name = find_sales_invoice(data.get("invoice") or data.get("sales_invoice"))
    if not invoice_name:
        frappe.throw(_("Sales Invoice not found."))
    amount = flt(data.get("amount", 0))
    if amount <= 0:
        frappe.throw(_("Payment amount must be positive."))
    doc = frappe.get_doc("Textile Sales Invoice", invoice_name)
    if doc.docstatus != 1:
        frappe.throw(_("Submit the invoice before receiving payment."))
    if amount > flt(doc.outstanding_amount) + accounts.EPS:
        frappe.throw(_("Payment ({0}) exceeds outstanding amount ({1}).").format(
            _fmt_amount(amount), _fmt_amount(doc.outstanding_amount)))
    remarks = " · ".join(x for x in (
        f"Payment for invoice {doc.invoice_no or doc.name}",
        f"Ref: {data['reference_no']}" if data.get("reference_no") else "",
        data.get("remarks") or "") if x)
    pe = make_payment_entry({
        "payment_type": "Customer Receipt", "party_type": "Customer", "party": doc.customer,
        "amount": amount, "paid_from": data.get("paid_from") or data.get("mode") or "Cash",
        "posting_date": data.get("posting_date") or nowdate(), "reference_no": doc.name,
        "remarks": remarks,
    })
    frappe.db.commit()
    return {"name": pe.name, "message": f"Payment of {_fmt_amount(amount)} recorded."}


@frappe.whitelist()
def mark_sales_invoice_paid(name):
    if not name:
        frappe.throw(_("Sales Invoice is required."))
    doc = frappe.get_doc("Textile Sales Invoice", name)
    if doc.docstatus != 1:
        frappe.throw(_("Only submitted invoices can be marked as paid."))
    outstanding = flt(doc.outstanding_amount)
    if outstanding <= accounts.EPS:
        return {"message": "Invoice is already fully paid."}
    make_payment_entry({
        "payment_type": "Customer Receipt", "party_type": "Customer", "party": doc.customer,
        "amount": outstanding, "paid_from": "Cash", "posting_date": nowdate(),
        "reference_no": doc.name, "remarks": f"Full payment for invoice {doc.invoice_no or doc.name}",
    })
    frappe.db.commit()
    return {"message": f"Invoice {doc.invoice_no or doc.name} marked as paid."}


@frappe.whitelist()
def get_customer_ledger(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    customer_text = filters.get("customer") or filters.get("search")
    if customer_text:
        db_filters["customer"] = ["in", match_names("Textile Customer", customer_text, ("mobile",))]
    apply_date_range(db_filters, "posting_date", filters)
    rows = frappe.db.get_list(
        "Textile Customer Ledger",
        filters=db_filters,
        fields=["name", "posting_date", "customer", "voucher_type", "voucher_no", "against_voucher",
                "debit", "credit", "balance", "remarks"],
        order_by="posting_date asc, creation asc",
        limit=2000,
    )
    accounts.ledger_with_running_balance("Customer", rows, filters.get("from_date"))
    return attach_names(rows, "customer", "Textile Customer", "customer_name")


@frappe.whitelist()
def get_outstanding_receivables(filters=None):
    filters = parse_filters(filters)
    text = (filters.get("customer") or filters.get("search") or "").strip()
    rows = bill_wise_rows("Customer", {k: v for k, v in filters.items() if k not in ("customer", "search")})
    invoices = {r.name: r for r in frappe.get_all(
        "Textile Sales Invoice", filters={"name": ["in", [r.voucher_no for r in rows] or [""]]},
        fields=["name", "invoice_no", "due_date", "grand_total", "payment_status"])}
    today = getdate(nowdate())
    out = []
    for r in rows:
        inv = invoices.get(r.voucher_no)
        r["name"] = r.voucher_no
        r["invoice_no"] = (inv.invoice_no if inv else None) or r.voucher_no
        r["due_date"] = inv.due_date if inv else None
        r["grand_total"] = r["total_amount"]
        r["outstanding_amount"] = r["pending_amount"]
        r["payment_status"] = "Partial" if r["paid_amount"] > accounts.EPS else "Unpaid"
        ref_date = r["due_date"] or r["posting_date"]
        r["aging_days"] = (today - getdate(ref_date)).days if ref_date else None
        if text:
            hay = " ".join(str(x or "") for x in (r.customer, r.customer_name, r.name, r.invoice_no)).lower()
            if text.lower() not in hay:
                continue
        out.append(r)
    out.sort(key=lambda r: (r.aging_days is None, -(r.aging_days or 0)))
    return out


@frappe.whitelist()
def create_sales_return(data):
    data = parse_data(data)
    invoice = find_sales_invoice(data.get("sales_invoice"))
    if data.get("sales_invoice") and not invoice:
        frappe.throw(_("Sales Invoice {0} not found.").format(data.get("sales_invoice")))
    data["sales_invoice"] = invoice
    if not invoice:
        data.pop("sales_invoice", None)
    if invoice and not data.get("customer"):
        data["customer"] = frappe.db.get_value("Textile Sales Invoice", invoice, "customer")
    data["customer"] = ensure_customer_exists(data.get("customer"))
    if invoice and frappe.db.get_value("Textile Sales Invoice", invoice, "customer") != data["customer"]:
        frappe.throw(_("Invoice {0} belongs to another client.").format(invoice))
    data["item"] = resolve_item(data.get("item"))
    if flt(data.get("total_qty")) <= 0:
        frappe.throw(_("Return quantity must be greater than zero."))
    if not flt(data.get("rate")):
        data["rate"] = flt(data.get("total_amount")) / flt(data["total_qty"])
    if not flt(data.get("total_amount")):
        data["total_amount"] = flt(data.get("total_qty")) * flt(data.get("rate"))
    doc = frappe.get_doc({"doctype": "Textile Sales Return", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Sales Return created."}


@frappe.whitelist()
def submit_sales_return(name):
    doc = frappe.get_doc("Textile Sales Return", name)
    if doc.docstatus != 0:
        frappe.throw(_("Only Draft returns can be submitted."))
    if not doc.item:
        frappe.throw(_("Select the item being returned."))
    cost_rate = 0.0
    if doc.sales_invoice:
        sold = flt(frappe.db.sql(
            """SELECT IFNULL(SUM(qty),0) FROM `tabTextile Sales Invoice Item`
               WHERE parent=%s AND item=%s""", (doc.sales_invoice, doc.item))[0][0])
        returned = flt(frappe.db.sql(
            """SELECT IFNULL(SUM(total_qty),0) FROM `tabTextile Sales Return`
               WHERE sales_invoice=%s AND item=%s AND docstatus=1""", (doc.sales_invoice, doc.item))[0][0])
        if returned + flt(doc.total_qty) > sold + stock.QTY_EPSILON:
            frappe.throw(_("Only {0} of this item was sold on {1} ({2} already returned).").format(
                stock._fmt(sold), doc.sales_invoice, stock._fmt(returned)))
        qty, value = stock.cost_of("Textile Sales Invoice", doc.sales_invoice, doc.item)
        cost_rate = value / qty if qty else 0
    if not cost_rate:
        cost_rate = stock.average_rate(doc.item)
    doc.docstatus = 1
    doc.status = "Submitted"
    doc.save(ignore_permissions=True)
    stock_in(doc.item, doc.total_qty, "Textile Sales Return", doc.name, rate=cost_rate,
             remarks="Returned by client", posting_date=doc.posting_date)
    post_party("Customer", doc.customer, 0, doc.total_amount, "Textile Sales Return", doc.name,
               against=doc.sales_invoice, remarks=f"Sales return {doc.name}", posting_date=doc.posting_date)
    frappe.db.commit()
    return {"message": "Sales Return submitted."}


# ─────────────────────────────────────────────────────────────
# STOCK ALERTS
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_low_stock_alerts(filters=None):
    filters = parse_filters(filters)
    rows = low_stock_rows(filters.get("search"))
    attach_names(rows, "supplier", "Textile Supplier", "supplier_name")
    for r in rows:
        r["shortage_qty"] = flt(r.reorder_level) - flt(r.current_stock)
        r["supplier"] = r.get("supplier_name") or r.get("supplier")
    return rows


@frappe.whitelist()
def get_dead_stock_alerts(days=90):
    cutoff_date = add_days(nowdate(), -cint(days or 90))
    return frappe.db.sql(
        """SELECT inv.item, ti.item_code, ti.item_name, SUM(inv.qty) AS current_stock,
                  SUM(inv.qty * inv.rate) AS total_value, SUM(inv.qty * inv.rate) AS value,
                  (SELECT MAX(sl.posting_date) FROM `tabTextile Stock Ledger` sl
                   WHERE sl.item = inv.item AND sl.out_qty > 0) AS last_movement_date,
                  DATEDIFF(CURDATE(), IFNULL(
                      (SELECT MAX(sl.posting_date) FROM `tabTextile Stock Ledger` sl
                       WHERE sl.item = inv.item AND sl.out_qty > 0), MIN(inv.date))) AS days_since_movement
           FROM `tabTextile Inventory` inv
           JOIN `tabTextile Item` ti ON ti.name = inv.item
           WHERE inv.qty > 0
           GROUP BY inv.item
           HAVING IFNULL(last_movement_date, MIN(inv.date)) <= %s
           ORDER BY days_since_movement DESC""",
        cutoff_date, as_dict=True)


@frappe.whitelist()
def get_fast_moving_items(filters=None):
    """Best sellers in the last 90 days (by qty sold on submitted invoices)."""
    since = add_days(nowdate(), -90)
    return frappe.db.sql(
        """SELECT sii.item, ti.item_code, ti.item_name,
                  SUM(sii.qty) AS total_out_qty, SUM(sii.qty) AS total_sold,
                  MAX(si.posting_date) AS last_movement_date,
                  IFNULL((SELECT SUM(inv.qty) FROM `tabTextile Inventory` inv
                          WHERE inv.item = sii.item AND inv.qty > 0 AND IFNULL(inv.warehouse,'') != %s), 0) AS current_stock
           FROM `tabTextile Sales Invoice Item` sii
           JOIN `tabTextile Sales Invoice` si ON si.name = sii.parent
           JOIN `tabTextile Item` ti ON ti.name = sii.item
           WHERE si.docstatus = 1 AND si.posting_date >= %s
           GROUP BY sii.item
           ORDER BY total_sold DESC
           LIMIT 20""",
        (stock.PROCESS_WAREHOUSE, since), as_dict=True)


# ─────────────────────────────────────────────────────────────
# ACCOUNTS MODULE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_cash_entry(data):
    data = parse_data(data)
    if flt(data.get("amount", 0)) <= 0:
        frappe.throw(_("Amount must be positive."))
    if data.get("party_type") == "Client":
        data["party_type"] = "Customer"
    data.pop("voucher_type", None)
    doc = frappe.get_doc({"doctype": "Textile Cash Book", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Cash entry saved."}


@frappe.whitelist()
def get_cash_book(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    apply_date_range(db_filters, "posting_date", filters)
    if filters.get("entry_type"):
        db_filters["entry_type"] = filters["entry_type"]
    if filters.get("party"):
        db_filters["party"] = ["like", like(filters["party"])]
    rows = frappe.db.get_list(
        "Textile Cash Book",
        filters=db_filters,
        fields=["name", "posting_date", "entry_type", "party_type", "party",
                "amount", "reference_no", "voucher_type", "remarks"],
        order_by="posting_date asc, creation asc",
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
    data = parse_data(data)
    if flt(data.get("amount", 0)) <= 0:
        frappe.throw(_("Amount must be positive."))
    if data.get("party_type") == "Client":
        data["party_type"] = "Customer"
    data.pop("voucher_type", None)
    doc = frappe.get_doc({"doctype": "Textile Bank Book", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Bank entry saved."}


@frappe.whitelist()
def get_bank_book(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    apply_date_range(db_filters, "posting_date", filters)
    if filters.get("entry_type"):
        db_filters["entry_type"] = filters["entry_type"]
    if filters.get("party"):
        db_filters["party"] = ["like", like(filters["party"])]
    rows = frappe.db.get_list(
        "Textile Bank Book",
        filters=db_filters,
        fields=["name", "posting_date", "entry_type", "bank_account", "party_type",
                "amount", "reference_no", "party", "voucher_type", "remarks"],
        order_by="posting_date asc, creation asc",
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
    data = parse_data(data)
    if flt(data.get("amount", 0)) <= 0:
        frappe.throw(_("Amount must be positive."))
    data["paid_from"] = "Bank" if accounts.is_bank(data.get("paid_from")) else "Cash"
    doc = frappe.get_doc({"doctype": "Textile Expense", **data})
    doc.insert(ignore_permissions=True)
    post_expense_money(doc)
    frappe.db.commit()
    return {"name": doc.name, "message": "Expense saved."}


def post_expense_money(doc):
    post_money("out", doc.amount, doc.paid_from, "Textile Expense", doc.name, party_type="Other",
               party=doc.vendor_or_person, remarks=f"{doc.expense_category} expense"
               + (f" · {doc.remarks}" if doc.remarks else ""), posting_date=doc.posting_date)


@frappe.whitelist()
def get_expenses(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    apply_date_range(db_filters, "posting_date", filters)
    if filters.get("category"):
        filters["expense_category"] = filters["category"]
    if filters.get("expense_category"):
        db_filters["expense_category"] = filters["expense_category"]
    if filters.get("search"):
        db_filters["vendor_or_person"] = ["like", like(filters["search"])]
    return frappe.db.get_list(
        "Textile Expense",
        filters=db_filters,
        fields=["name", "posting_date", "expense_category", "paid_from",
                "amount", "vendor_or_person", "reference_no", "remarks"],
        order_by="posting_date desc",
        limit=500,
    )


PAYMENT_PARTY = {"Customer Receipt": "Customer", "Supplier Payment": "Supplier", "Salary Payment": "Employee"}


@frappe.whitelist()
def create_payment_entry(data):
    pe = make_payment_entry(parse_data(data))
    frappe.db.commit()
    return {"name": pe.name, "message": "Payment Entry saved."}


def make_payment_entry(data):
    """Save a payment and post it: party ledger + cash / bank book (+ payroll status)."""
    data = frappe._dict(data)
    if flt(data.get("amount")) <= 0:
        frappe.throw(_("Amount must be positive."))
    mapping = {"Client": "Customer", "Client Receipt": "Customer Receipt"}
    payment_type = mapping.get(data.get("payment_type"), data.get("payment_type")) or "Other"
    party_type = PAYMENT_PARTY.get(payment_type) or mapping.get(data.get("party_type"), data.get("party_type")) or "Other"
    reference = (data.get("reference_no") or "").strip()

    ref_party = None
    if party_type == "Customer" and reference:
        invoice = find_sales_invoice(reference)
        if invoice:
            reference = invoice
            inv = frappe.db.get_value("Textile Sales Invoice", invoice, ["customer", "docstatus"], as_dict=True)
            if inv.docstatus != 1:
                frappe.throw(_("Invoice {0} is not submitted.").format(invoice))
            ref_party = inv.customer
    elif party_type == "Supplier" and reference:
        for dt in ("Textile Purchase Order", "Textile GRN"):
            if frappe.db.exists(dt, reference):
                ref_party = frappe.db.get_value(dt, reference, "supplier")
                break
    party = resolve_party(party_type, data.get("party"), required=party_type in ("Customer", "Supplier") and not ref_party)
    party = party or ref_party or ""
    if ref_party and party != ref_party:
        frappe.throw(_("{0} belongs to {1}, not {2}.").format(
            reference, accounts.party_title(party_type, ref_party), accounts.party_title(party_type, party)))

    doc = frappe.get_doc({
        "doctype": "Textile Payment Entry",
        "posting_date": data.get("posting_date") or nowdate(),
        "payment_type": payment_type,
        "party_type": party_type,
        "party": party,
        "paid_from": "Bank" if accounts.is_bank(data.get("paid_from")) else "Cash",
        "paid_to": data.get("paid_to") or "",
        "amount": flt(data.get("amount")),
        "reference_no": reference,
        "remarks": data.get("remarks") or "",
    })
    doc.insert(ignore_permissions=True)
    post_payment_entry(doc)
    return doc


def post_payment_entry(doc):
    money_in = doc.payment_type == "Customer Receipt"
    amount = flt(doc.amount)
    if doc.party_type in accounts.PARTY and doc.party:
        against = doc.reference_no or None
        # Money in from a party settles what they owe us (credit); money out to them is a debit.
        debit, credit = (0, amount) if money_in else (amount, 0)
        post_party(doc.party_type, doc.party, debit, credit, "Textile Payment Entry", doc.name,
                   against=against, remarks=doc.remarks or doc.payment_type, posting_date=doc.posting_date)
    post_money("in" if money_in else "out", amount, doc.paid_from, "Textile Payment Entry", doc.name,
               party_type=doc.party_type, party=accounts.party_title(doc.party_type, doc.party),
               remarks=doc.remarks or doc.payment_type, posting_date=doc.posting_date,
               account=doc.paid_to if accounts.is_bank(doc.paid_from) and doc.paid_to else None)
    if doc.payment_type == "Salary Payment" and doc.reference_no and frappe.db.exists("Textile Payroll", doc.reference_no):
        frappe.db.set_value("Textile Payroll", doc.reference_no, "payment_status", "Paid")


def unpost_payment_entry(doc):
    for party_type in accounts.PARTY:
        accounts.delete_party_entries(party_type, "Textile Payment Entry", doc.name)
    accounts.delete_money("Textile Payment Entry", doc.name)
    if doc.payment_type == "Salary Payment" and doc.reference_no and frappe.db.exists("Textile Payroll", doc.reference_no):
        frappe.db.set_value("Textile Payroll", doc.reference_no, "payment_status", "Pending")


# ─────────────────────────────────────────────────────────────
# FINANCIAL REPORTS
# ─────────────────────────────────────────────────────────────

def _sum(sql, conditions, values):
    return flt(frappe.db.sql(sql + " WHERE " + " AND ".join(conditions), values)[0][0])


def profit_and_loss(from_date=None, to_date=None):
    """Accrual P&L: sales booked, cost of the stock actually sold, expenses."""
    f = {"from_date": from_date, "to_date": to_date}

    def dated(base, column, table_sql, value_sql, extra_values=()):
        conds, vals = list(base), list(extra_values)
        sql_date_range(conds, vals, column, f)
        return _sum(f"SELECT IFNULL(SUM({value_sql}),0) FROM {table_sql}", conds, vals)

    total_sales = dated(["docstatus=1"], "posting_date", "`tabTextile Sales Invoice`", "grand_total")
    sales_returns = dated(["docstatus=1"], "posting_date", "`tabTextile Sales Return`", "total_amount")
    net_sales = total_sales - sales_returns

    # Cost of goods sold = cost rate of the stock each invoice took out (cancelled invoices drop out),
    # less the cost of goods clients returned.
    cogs_sold = dated(["si.docstatus=1", "sl.reference_type='Textile Sales Invoice'"], "si.posting_date",
                      "`tabTextile Stock Ledger` sl JOIN `tabTextile Sales Invoice` si ON si.name = sl.reference_name",
                      "(sl.out_qty - sl.in_qty) * sl.rate")
    cogs_returned = dated(["sr.docstatus=1", "sl.reference_type='Textile Sales Return'"], "sr.posting_date",
                          "`tabTextile Stock Ledger` sl JOIN `tabTextile Sales Return` sr ON sr.name = sl.reference_name",
                          "sl.in_qty * sl.rate")
    cogs = cogs_sold - cogs_returned
    gross_profit = net_sales - cogs

    expense_lines = []
    conds, vals = ["1=1"], []
    sql_date_range(conds, vals, "posting_date", f)
    for category, amount in frappe.db.sql(
            "SELECT expense_category, SUM(amount) FROM `tabTextile Expense` WHERE "
            + " AND ".join(conds) + " GROUP BY expense_category ORDER BY SUM(amount) DESC", vals):
        expense_lines.append({"label": category or "Other", "amount": flt(amount)})
    for ptype, label in (("Salary Payment", "Salaries Paid"), ("Expense Payment", "Other Expense Payments")):
        amount = dated(["payment_type=%s"], "posting_date", "`tabTextile Payment Entry`", "amount", (ptype,))
        if amount:
            expense_lines.append({"label": label, "amount": amount})
    # Stock written off / found through stock adjustments, at cost.
    adjustment = dated(["reference_type='Stock Adjustment'"], "posting_date", "`tabTextile Stock Ledger`",
                       "(out_qty - in_qty) * rate")
    if abs(adjustment) > accounts.EPS:
        expense_lines.append({"label": "Stock Adjustment (loss)" if adjustment > 0 else "Stock Adjustment (gain)",
                              "amount": adjustment})
    total_expenses = sum(l["amount"] for l in expense_lines)
    net_profit = gross_profit - total_expenses

    total_purchases = purchases_total(from_date, to_date)
    purchase_returns = dated(["docstatus=1"], "posting_date", "`tabTextile Purchase Return`", "total_amount")
    return {
        "from_date": from_date, "to_date": to_date,
        "total_sales": total_sales, "sales_returns": sales_returns, "net_sales": net_sales,
        "cogs": cogs, "gross_profit": gross_profit,
        "expense_lines": expense_lines, "total_expenses": total_expenses, "expenses": total_expenses,
        "net_profit": net_profit,
        "total_purchases": total_purchases, "purchase_returns": purchase_returns,
        "net_purchases": total_purchases - purchase_returns,
    }


@frappe.whitelist()
def get_profit_loss_report(filters=None):
    filters = parse_filters(filters)
    return profit_and_loss(filters.get("from_date"), filters.get("to_date"))


def stock_value(as_of=None):
    """Value of stock on hand at cost; for a past date, later movements are taken back out."""
    value = flt(frappe.db.sql(
        "SELECT IFNULL(SUM(qty * rate),0) FROM `tabTextile Inventory` WHERE qty > 0")[0][0])
    if as_of and getdate(as_of) < getdate(nowdate()):
        value -= flt(frappe.db.sql(
            """SELECT IFNULL(SUM((in_qty - out_qty) * rate),0) FROM `tabTextile Stock Ledger`
               WHERE posting_date > %s""", as_of)[0][0])
    return max(value, 0)


@frappe.whitelist()
def get_balance_sheet_report(filters=None):
    filters = parse_filters(filters)
    as_of = filters.get("to_date") or nowdate()
    cash, bank = accounts.money_balance(as_of=as_of)
    inventory = stock_value(as_of)
    clients = accounts.party_balance("Customer", as_of=as_of)
    suppliers = accounts.party_balance("Supplier", as_of=as_of)
    receivables = sum(v for v in clients.values() if v > 0)
    client_advances = -sum(v for v in clients.values() if v < 0)
    payables = sum(v for v in suppliers.values() if v > 0)
    supplier_advances = -sum(v for v in suppliers.values() if v < 0)

    total_assets = cash + bank + inventory + receivables + supplier_advances
    total_liabilities = payables + client_advances
    equity = total_assets - total_liabilities
    current_profit = profit_and_loss(filters.get("from_date"), as_of)["net_profit"]
    return {
        "as_of": as_of,
        "assets": {
            "cash": cash, "bank": bank, "inventory": inventory, "inventory_value": inventory,
            "receivables": receivables, "supplier_advances": supplier_advances, "total": total_assets,
        },
        "liabilities": {"payables": payables, "client_advances": client_advances, "total": total_liabilities},
        "equity": {
            # Owner's capital is the balancing figure: everything owned minus everything owed,
            # less this period's profit.
            "opening_capital": equity - current_profit,
            "current_profit": current_profit,
            "total": equity,
        },
        "total_liabilities_equity": total_liabilities + equity,
    }


@frappe.whitelist()
def get_cash_flow_report(filters=None):
    filters = parse_filters(filters)
    from_date = filters.get("from_date")
    opening_cash, opening_bank = accounts.money_balance(before=from_date) if from_date else (0.0, 0.0)

    rows = []
    for dt, in_type in (("Textile Cash Book", "Cash In"), ("Textile Bank Book", "Deposit")):
        conds, vals = ["1=1"], []
        sql_date_range(conds, vals, "posting_date", filters)
        for r in frappe.db.sql(
                f"""SELECT entry_type, amount, IFNULL(party_type,'') AS party_type,
                           IFNULL(voucher_type,'') AS voucher_type, IFNULL(reference_no,'') AS reference_no
                    FROM `tab{dt}` WHERE """ + " AND ".join(conds), vals, as_dict=True):
            r["direction"] = "in" if r.entry_type == in_type else "out"
            r["book"] = "cash" if dt == "Textile Cash Book" else "bank"
            rows.append(r)
    pe_types = dict(frappe.get_all("Textile Payment Entry",
                                   filters={"name": ["in", [r.reference_no for r in rows
                                                            if r.voucher_type == "Textile Payment Entry"] or [""]]},
                                   fields=["name", "payment_type"], as_list=True))
    totals = dict.fromkeys(("customer_receipts", "other_in", "supplier_payments", "expenses",
                            "salaries", "other_out"), 0.0)
    book = {"cash": [0.0, 0.0], "bank": [0.0, 0.0]}
    for r in rows:
        amount = flt(r.amount)
        ptype = pe_types.get(r.reference_no) if r.voucher_type == "Textile Payment Entry" else None
        if r.direction == "in":
            key = "customer_receipts" if r.party_type == "Customer" else "other_in"
            book[r.book][0] += amount
        else:
            if r.voucher_type == "Textile Expense" or ptype == "Expense Payment":
                key = "expenses"
            elif ptype == "Salary Payment" or r.party_type == "Employee":
                key = "salaries"
            elif r.party_type == "Supplier":
                key = "supplier_payments"
            else:
                key = "other_out"
            book[r.book][1] += amount
        totals[key] += amount
    total_inflow = totals["customer_receipts"] + totals["other_in"]
    total_outflow = totals["supplier_payments"] + totals["expenses"] + totals["salaries"] + totals["other_out"]
    opening = opening_cash + opening_bank
    return {
        **totals,
        "opening_balance": opening, "opening_cash": opening_cash, "opening_bank": opening_bank,
        "total_inflow": total_inflow, "total_outflow": total_outflow,
        "net_flow": total_inflow - total_outflow,
        "closing_balance": opening + total_inflow - total_outflow,
        "closing_cash": opening_cash + book["cash"][0] - book["cash"][1],
        "closing_bank": opening_bank + book["bank"][0] - book["bank"][1],
        # older keys
        "total_inflows": total_inflow, "total_outflows": total_outflow,
    }


# ─────────────────────────────────────────────────────────────
# CUSTOMER MANAGEMENT
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_customer(data):
    data = parse_data(data)
    if not data.get("customer_name"):
        frappe.throw(_("Client Name is required."))
    doc = frappe.get_doc({"doctype": "Textile Customer", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Customer created."}


@frappe.whitelist()
def update_customer(name, data):
    data = parse_data(data)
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
    filters = parse_filters(filters)
    db_filters = {}
    or_filters = None
    if filters.get("status"):
        db_filters["status"] = filters["status"]
    if filters.get("search"):
        q = like(filters["search"])
        or_filters = [["name", "like", q], ["customer_name", "like", q], ["mobile", "like", q],
                      ["phone", "like", q], ["city", "like", q], ["email", "like", q]]
    return frappe.db.get_list(
        "Textile Customer",
        filters=db_filters,
        or_filters=or_filters,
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
    return {"outstanding": accounts.party_balance("Customer", customer)}


# ─────────────────────────────────────────────────────────────
# SUPPLIER MANAGEMENT
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_supplier(data):
    data = parse_data(data)
    if not data.get("supplier_name"):
        frappe.throw(_("Supplier Name is required."))
    doc = frappe.get_doc({"doctype": "Textile Supplier", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Supplier created."}


@frappe.whitelist()
def update_supplier(name, data):
    data = parse_data(data)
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
    filters = parse_filters(filters)
    db_filters = {}
    or_filters = None
    if filters.get("status"):
        db_filters["status"] = filters["status"]
    if filters.get("search"):
        q = like(filters["search"])
        or_filters = [["name", "like", q], ["supplier_name", "like", q], ["mobile", "like", q],
                      ["phone", "like", q], ["city", "like", q], ["email", "like", q]]
    return frappe.db.get_list(
        "Textile Supplier",
        filters=db_filters,
        or_filters=or_filters,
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
    return {"outstanding": accounts.party_balance("Supplier", supplier)}


# ─────────────────────────────────────────────────────────────
# HR MODULE
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_employee(data):
    data = parse_data(data)
    doc = frappe.get_doc({"doctype": "Textile Employee", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Employee created."}


@frappe.whitelist()
def update_employee(name, data):
    data = parse_data(data)
    doc = frappe.get_doc("Textile Employee", name)
    for k, v in data.items():
        setattr(doc, k, v)
    doc.save(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Employee updated."}


@frappe.whitelist()
def get_employees(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    or_filters = None
    if filters.get("name"):
        db_filters["name"] = filters["name"]
    if filters.get("status"):
        db_filters["status"] = filters["status"]
    if filters.get("search"):
        q = like(filters["search"])
        or_filters = [["name", "like", q], ["employee_name", "like", q], ["phone", "like", q],
                      ["cnic", "like", q], ["designation", "like", q], ["department", "like", q]]
    return frappe.db.get_list(
        "Textile Employee",
        filters=db_filters,
        or_filters=or_filters,
        fields=["name", "employee_name", "cnic", "phone", "designation", "department",
                "salary", "joining_date", "address", "status"],
        order_by="employee_name asc",
        limit=200,
    )


@frappe.whitelist()
def mark_attendance(data):
    data = parse_data(data)
    data["employee"] = resolve_employee(data.get("employee"))
    doc = frappe.get_doc({"doctype": "Textile Attendance", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Attendance marked."}


@frappe.whitelist()
def get_attendance(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    if filters.get("employee"):
        db_filters["employee"] = ["in", match_names("Textile Employee", filters["employee"])]
    if filters.get("status"):
        db_filters["status"] = filters["status"]
    apply_date_range(db_filters, "attendance_date", filters)
    rows = frappe.db.get_list(
        "Textile Attendance",
        filters=db_filters,
        fields=["name", "employee", "attendance_date", "status", "check_in", "check_out", "remarks"],
        order_by="attendance_date desc",
        limit=500,
    )
    return attach_names(rows, "employee", "Textile Employee", "employee_name")


@frappe.whitelist()
def create_payroll(data):
    data = parse_data(data)
    data["employee"] = resolve_employee(data.get("employee"))
    already_paid = data.get("payment_status") == "Paid"
    data["payment_status"] = "Pending"
    doc = frappe.get_doc({"doctype": "Textile Payroll", **data})
    doc.insert(ignore_permissions=True)
    if already_paid:
        _pay_payroll(doc, data.get("paid_from") or "Cash", data.get("posting_date"))
    frappe.db.commit()
    return {"name": doc.name, "message": "Payroll created."}


def _pay_payroll(doc, paid_from="Cash", posting_date=None):
    if flt(doc.net_salary) <= 0:
        frappe.throw(_("Net salary must be greater than zero to pay."))
    return make_payment_entry({
        "payment_type": "Salary Payment", "party_type": "Employee", "party": doc.employee,
        "amount": doc.net_salary, "paid_from": paid_from, "posting_date": posting_date or nowdate(),
        "reference_no": doc.name, "remarks": f"Salary {doc.payroll_month}",
    })


@frappe.whitelist()
def pay_payroll(name, paid_from="Cash", posting_date=None):
    """Pay a pending salary: records a Salary Payment (cash / bank out, salary expense)."""
    doc = frappe.get_doc("Textile Payroll", name)
    if doc.payment_status == "Paid":
        frappe.throw(_("This salary is already paid."))
    pe = _pay_payroll(doc, paid_from, posting_date)
    frappe.db.commit()
    return {"name": pe.name, "message": "Salary paid."}


@frappe.whitelist()
def get_payroll(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    if filters.get("employee"):
        db_filters["employee"] = ["in", match_names("Textile Employee", filters["employee"])]
    if filters.get("payroll_month"):
        db_filters["payroll_month"] = ["like", like(filters["payroll_month"])]
    if filters.get("payment_status"):
        db_filters["payment_status"] = filters["payment_status"]
    rows = frappe.db.get_list(
        "Textile Payroll",
        filters=db_filters,
        fields=["name", "employee", "payroll_month", "basic_salary",
                "allowances", "deductions", "advance", "net_salary", "payment_status"],
        order_by="payroll_month desc",
        limit=200,
    )
    return attach_names(rows, "employee", "Textile Employee", "employee_name")


# ─────────────────────────────────────────────────────────────
# DYEING ORDERS
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def create_dyeing_order(data):
    data = parse_data(data)
    data["grey_fabric_item"] = resolve_item(data.get("grey_fabric_item"))
    data["unit"] = norm_unit(data.get("unit"))
    doc = frappe.get_doc({"doctype": "Textile Dyeing Order", **data})
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Dyeing Order created."}


@frappe.whitelist()
def update_dyeing_order(name, data):
    data = parse_data(data)
    doc = frappe.get_doc("Textile Dyeing Order", name)
    if doc.docstatus == 1:
        frappe.throw(_("Cannot edit a submitted Dyeing Order."))
    if "grey_fabric_item" in data:
        data["grey_fabric_item"] = resolve_item(data.get("grey_fabric_item"))
    if "unit" in data:
        data["unit"] = norm_unit(data.get("unit"))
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
    # Grey fabric leaves our stock and sits at the dyer (Process Warehouse).
    taken = stock_out(doc.grey_fabric_item, doc.qty, "Textile Dyeing Order", doc.name, packs=doc.packs,
                      remarks=f"Sent for dyeing to {doc.dyeing_vendor or 'dyer'}")
    stock_in(doc.grey_fabric_item, doc.qty, "Textile Dyeing Order", doc.name,
             rate=taken["cost"] / flt(doc.qty), packs=doc.packs, qty_per_pack=doc.qty_per_pack,
             warehouse=stock.PROCESS_WAREHOUSE, remarks="At dyer")
    frappe.db.commit()
    return {"message": "Dyeing Order sent and stock moved to process."}


@frappe.whitelist()
def receive_dyeing_order(name, received_data=None):
    received_data = parse_filters(received_data)
    doc = frappe.get_doc("Textile Dyeing Order", name)
    if doc.status not in ("Sent", "In Process"):
        frappe.throw(_("Dyeing Order must be Sent or In Process to receive."))
    received_qty = flt(received_data.get("received_qty")) or flt(doc.qty)
    if received_qty <= 0:
        frappe.throw(_("Received quantity must be greater than zero."))
    finished_item = resolve_item(received_data.get("finished_fabric_item"), required=False) or doc.grey_fabric_item
    doc.status = "Received"
    doc.received_qty = received_qty
    doc.finished_item = finished_item
    if flt(received_data.get("actual_cost")):
        doc.total_cost = flt(received_data["actual_cost"])
    if received_data.get("remarks"):
        doc.remarks = received_data["remarks"]
    doc.save(ignore_permissions=True)
    # Everything sent leaves the dyer; what came back goes into the Finished Warehouse.
    # Shrinkage raises the cost per unit of the finished fabric.
    at_dyer = min(flt(doc.qty), stock.available_qty(doc.grey_fabric_item, stock.PROCESS_WAREHOUSE))
    taken = stock_out(doc.grey_fabric_item, at_dyer, "Textile Dyeing Order", doc.name,
                      warehouse=stock.PROCESS_WAREHOUSE, remarks="Received from dyer")
    stock_in(finished_item, received_qty, "Textile Dyeing Order", doc.name,
             rate=taken["cost"] / received_qty, warehouse=stock.FINISHED_WAREHOUSE,
             remarks=f"Dyed fabric ({doc.color_required or 'finished'})")
    frappe.db.commit()
    return {"message": "Dyeing Order received and finished stock updated."}


@frappe.whitelist()
def get_dyeing_orders(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    or_filters = None
    if filters.get("name"):
        db_filters["name"] = filters["name"]
    if filters.get("status"):
        db_filters["status"] = filters["status"]
    apply_date_range(db_filters, "posting_date", filters)
    if filters.get("search"):
        q = like(filters["search"])
        or_filters = [["name", "like", q], ["customer", "like", q], ["grey_fabric_item", "like", q],
                      ["color_required", "like", q], ["dyeing_vendor", "like", q]]
    return frappe.db.get_list(
        "Textile Dyeing Order",
        filters=db_filters,
        or_filters=or_filters,
        fields=["name", "posting_date", "customer", "grey_fabric_item", "packs", "qty_per_pack", "qty",
                "unit", "color_required", "dyeing_vendor", "expected_completion_date",
                "status", "rate", "total_cost", "remarks"],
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
    data = parse_data(data)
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
    data = parse_data(data)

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
        "unit": norm_unit(data.get("unit")),
        "qty_per_pack": flt(data.get("qty_per_pack")) or None,
        "reorder_level": flt(data.get("reorder_level") or 0),
        "is_active": cint(data.get("is_active", 1)),
    })
    doc.insert(ignore_permissions=True)
    frappe.db.commit()
    return {"name": doc.name, "message": "Item created successfully."}


@frappe.whitelist()
def update_item(name, data):
    data = parse_data(data)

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
    doc.unit = norm_unit(data.get("unit") or doc.unit)
    if "qty_per_pack" in data:
        doc.qty_per_pack = flt(data.get("qty_per_pack")) or None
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
    filters = parse_filters(filters)
    db_filters = {}
    or_filters = None
    q = (filters.get("search") or search or "").strip()
    if filters.get("item_group"):
        db_filters["item_group"] = filters["item_group"]
    if str(filters.get("is_active", "")) in ("0", "1"):
        db_filters["is_active"] = cint(filters.get("is_active"))
    if filters.get("name"):
        db_filters["name"] = filters["name"]

    if q:
        pattern = like(q)
        or_filters = [["name", "like", pattern], ["item_code", "like", pattern],
                      ["item_name", "like", pattern], ["color", "like", pattern],
                      ["design", "like", pattern]]

    rows = frappe.db.get_list(
        "Textile Item",
        filters=db_filters,
        or_filters=or_filters,
        fields=["name", "item_code", "item_name", "item_group", "fabric_type",
                "gsm", "width", "color", "design", "unit", "qty_per_pack", "reorder_level", "is_active"],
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
    filters = parse_filters(filters)
    conditions = ["(ti.item_group IN ('Finished Fabric', 'Dyed Fabric') OR inv.warehouse = %s)", "inv.qty > 0"]
    values = [stock.FINISHED_WAREHOUSE]
    if filters.get("name"):
        conditions.append("inv.name = %s")
        values.append(filters["name"])
    if filters.get("search"):
        conditions.append("(ti.item_code LIKE %s OR ti.item_name LIKE %s OR ti.color LIKE %s)")
        values += [like(filters["search"])] * 3
    where = " AND ".join(conditions)
    return frappe.db.sql("""
        SELECT inv.name, ti.item_code, ti.item_name AS fabric_name,
               ti.color, ti.gsm, ti.width,
               inv.qty, inv.packs, inv.unit, inv.rate, inv.total_value,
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
    filters = parse_filters(filters)
    conditions = ["src.reference_type = 'Stock Movement'", "src.out_qty > 0"]
    values = []
    if filters.get("search"):
        conditions.append("(src.item LIKE %s OR src.warehouse LIKE %s OR dst.warehouse LIKE %s)")
        values += [like(filters["search"])] * 3
    sql_date_range(conditions, values, "src.posting_date", filters)
    return frappe.db.sql("""
        SELECT src.name, src.posting_date, src.item,
               src.warehouse AS from_warehouse,
               IFNULL(dst.warehouse, '') AS to_warehouse,
               src.out_qty AS qty,
               src.remarks
        FROM `tabTextile Stock Ledger` src
        LEFT JOIN `tabTextile Stock Ledger` dst
            ON  dst.reference_name = src.reference_name
            AND dst.reference_type = 'Stock Movement'
            AND dst.in_qty > 0
        WHERE """ + " AND ".join(conditions) + """
        ORDER BY src.posting_date DESC, src.creation DESC
        LIMIT 200
    """, values, as_dict=True)


# ─────────────────────────────────────────────────────────────
# STOCK ADJUSTMENTS LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_stock_adjustments(filters=None):
    filters = parse_filters(filters)
    conditions = ["reference_type = 'Stock Adjustment'"]
    values = []
    if filters.get("search"):
        conditions.append("(item LIKE %s OR remarks LIKE %s)")
        values += [like(filters["search"])] * 2
    sql_date_range(conditions, values, "posting_date", filters)
    return frappe.db.sql("""
        SELECT name, posting_date, item,
               CASE WHEN IFNULL(in_qty,0) > 0 THEN 'Increase' ELSE 'Decrease' END AS adjustment_type,
               IFNULL(in_qty, 0) + IFNULL(out_qty, 0) AS qty,
               remarks AS reason,
               reference_name
        FROM `tabTextile Stock Ledger`
        WHERE """ + " AND ".join(conditions) + """
        ORDER BY posting_date DESC, creation DESC
        LIMIT 200
    """, values, as_dict=True)


# ─────────────────────────────────────────────────────────────
# GRN LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_grn_list(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    party_text = filters.get("supplier") or filters.get("search")
    if party_text:
        db_filters["supplier"] = ["in", match_names("Textile Supplier", party_text)]
    apply_date_range(db_filters, "posting_date", filters)
    if filters.get("status"):
        db_filters["status"] = filters["status"]
    rows = frappe.db.get_list(
        "Textile GRN",
        filters=db_filters,
        fields=["name", "supplier", "posting_date", "total_amount", "status"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )
    return attach_names(rows, "supplier", "Textile Supplier", "supplier_name")


# ─────────────────────────────────────────────────────────────
# PURCHASE RETURNS LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_purchase_returns(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    party_text = filters.get("supplier") or filters.get("search")
    if party_text:
        db_filters["supplier"] = ["in", match_names("Textile Supplier", party_text)]
    apply_date_range(db_filters, "posting_date", filters)
    rows = frappe.db.get_list(
        "Textile Purchase Return",
        filters=db_filters,
        fields=["name", "supplier", "posting_date", "item", "total_qty", "rate", "total_amount", "status"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )
    return attach_names(rows, "supplier", "Textile Supplier", "supplier_name")


# ─────────────────────────────────────────────────────────────
# SALES RETURNS LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_sales_returns(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    party_text = filters.get("customer") or filters.get("search")
    if party_text:
        db_filters["customer"] = ["in", match_names("Textile Customer", party_text)]
    apply_date_range(db_filters, "posting_date", filters)
    rows = frappe.db.get_list(
        "Textile Sales Return",
        filters=db_filters,
        fields=["name", "customer", "posting_date", "item", "total_qty", "rate", "total_amount", "status"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )
    return attach_names(rows, "customer", "Textile Customer", "customer_name")


# ─────────────────────────────────────────────────────────────
# PAYMENT ENTRIES LIST
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_payment_entries(filters=None):
    filters = parse_filters(filters)
    db_filters = {}
    party_text = filters.get("party") or filters.get("search")
    if party_text:
        ids = [n for dt in ("Textile Customer", "Textile Supplier", "Textile Employee")
               for n in match_names(dt, party_text) if n != "__no_match__"]
        db_filters["party"] = ["in", ids + [party_text]] if ids else ["like", like(party_text)]
    if filters.get("payment_type"):
        db_filters["payment_type"] = filters["payment_type"]
    apply_date_range(db_filters, "posting_date", filters)
    rows = frappe.db.get_list(
        "Textile Payment Entry",
        filters=db_filters,
        fields=["name", "posting_date", "payment_type", "party_type", "party",
                "amount", "paid_from", "paid_to", "reference_no", "remarks"],
        order_by="posting_date desc, creation desc",
        limit=200,
    )
    for r in rows:
        r["party_id"] = r.party
        r["party"] = accounts.party_title(r.party_type, r.party) if r.party else ""
    return rows


# ─────────────────────────────────────────────────────────────
# GENERIC DELETE
# ─────────────────────────────────────────────────────────────

SUBMITTABLE = ("Textile Purchase Order", "Textile Sales Invoice", "Textile GRN",
               "Textile Purchase Return", "Textile Sales Return")


@frappe.whitelist()
def delete_record(doctype, name):
    allowed_doctypes = [
        "Textile Inventory", "Textile Customer", "Textile Supplier",
        "Textile Item", "Textile Employee", "Textile Purchase Order",
        "Textile Sales Invoice", "Textile Expense", "Textile Cash Book",
        "Textile Bank Book", "Textile Payment Entry", "Textile Attendance",
        "Textile Payroll", "Textile Dyeing Order", "Textile GRN",
        "Textile Purchase Return", "Textile Sales Return",
    ]
    if doctype not in allowed_doctypes:
        frappe.throw(_("Delete not permitted for {0}").format(doctype))
    doc = frappe.get_doc(doctype, name)
    if doctype in SUBMITTABLE and doc.docstatus != 0:
        frappe.throw(_("Only Draft documents can be deleted. Submitted ones have already updated stock and accounts."))
    if doctype == "Textile Dyeing Order" and doc.status not in ("Draft", "Cancelled"):
        frappe.throw(_("This dyeing order has already moved stock ({0}). It cannot be deleted.").format(doc.status))
    if doctype in ("Textile Cash Book", "Textile Bank Book") and doc.get("voucher_type"):
        frappe.throw(_("This entry was made by {0} {1}. Delete that instead.").format(
            doc.voucher_type.replace("Textile ", ""), doc.reference_no))
    if doctype == "Textile Inventory":
        _delete_lot(name)
    else:
        if doctype == "Textile Payment Entry":
            unpost_payment_entry(doc)
        elif doctype == "Textile Expense":
            accounts.delete_money("Textile Expense", name)
        frappe.delete_doc(doctype, name, ignore_permissions=True)
    frappe.db.commit()
    return {"message": "Deleted successfully"}


# ─────────────────────────────────────────────────────────────
# REPORT HELPERS
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def get_stock_report(filters=None):
    """Stock on hand per item and warehouse (with movements in the chosen period)."""
    filters = parse_filters(filters)
    conditions, values = ["inv.qty > 0"], []
    if filters.get("search"):
        conditions.append("(inv.item LIKE %s OR ti.item_name LIKE %s OR inv.warehouse LIKE %s)")
        values += [like(filters["search"])] * 3
    rows = frappe.db.sql("""
        SELECT inv.item, ti.item_name, ti.item_group, inv.warehouse,
               SUM(inv.packs) AS packs, SUM(inv.qty) AS current_stock, MAX(inv.unit) AS unit,
               SUM(inv.qty * inv.rate) / SUM(inv.qty) AS avg_rate,
               SUM(inv.qty * inv.rate) AS stock_value
        FROM `tabTextile Inventory` inv
        LEFT JOIN `tabTextile Item` ti ON ti.name = inv.item
        WHERE """ + " AND ".join(conditions) + """
        GROUP BY inv.item, inv.warehouse
        ORDER BY inv.item, inv.warehouse
    """, values, as_dict=True)
    # In / out during the period, from the stock ledger.
    conds, vals = ["1=1"], []
    sql_date_range(conds, vals, "posting_date", filters)
    moves = {(m.item, m.warehouse): m for m in frappe.db.sql(
        "SELECT item, warehouse, SUM(in_qty) AS qty_in, SUM(out_qty) AS qty_out FROM `tabTextile Stock Ledger` WHERE "
        + " AND ".join(conds) + " GROUP BY item, warehouse", vals, as_dict=True)}
    for r in rows:
        m = moves.get((r.item, r.warehouse)) or {}
        r["qty_in"] = flt(m.get("qty_in"))
        r["qty_out"] = flt(m.get("qty_out"))
    return rows


@frappe.whitelist()
def get_sales_report(filters=None):
    """Sales invoices summary."""
    filters = parse_filters(filters)
    conditions = ["si.docstatus = 1"]
    values = []
    sql_date_range(conditions, values, "si.posting_date", filters)
    if filters.get("search"):
        conditions.append("(si.name LIKE %s OR si.invoice_no LIKE %s OR si.customer LIKE %s OR cust.customer_name LIKE %s)")
        values += [like(filters["search"])] * 4
    return frappe.db.sql("""
        SELECT IFNULL(NULLIF(si.invoice_no, ''), si.name) AS invoice_no, si.name AS system_id,
               IFNULL(cust.customer_name, si.customer) AS client, si.total_packs, si.total_qty,
               si.posting_date, si.grand_total, si.paid_amount, si.outstanding_amount,
               si.payment_status, si.status
        FROM `tabTextile Sales Invoice` si
        LEFT JOIN `tabTextile Customer` cust ON cust.name = si.customer
        WHERE """ + " AND ".join(conditions) + """
        ORDER BY si.posting_date DESC
        LIMIT 500
    """, values, as_dict=True)


@frappe.whitelist()
def get_purchase_report(filters=None):
    """Purchase orders summary."""
    filters = parse_filters(filters)
    conditions = ["po.docstatus = 1"]
    values = []
    sql_date_range(conditions, values, "po.posting_date", filters)
    if filters.get("search"):
        conditions.append("(po.name LIKE %s OR po.supplier LIKE %s OR sup.supplier_name LIKE %s)")
        values += [like(filters["search"])] * 3
    return frappe.db.sql("""
        SELECT po.name AS po_no, IFNULL(sup.supplier_name, po.supplier) AS supplier,
               po.posting_date, po.expected_date, po.total_packs, po.total_qty, po.grand_total, po.status
        FROM `tabTextile Purchase Order` po
        LEFT JOIN `tabTextile Supplier` sup ON sup.name = po.supplier
        WHERE """ + " AND ".join(conditions) + """
        ORDER BY po.posting_date DESC
        LIMIT 500
    """, values, as_dict=True)


@frappe.whitelist()
def get_expense_report(filters=None):
    """Expenses list for reports tab."""
    filters = parse_filters(filters)
    conditions = ["1=1"]
    values = []
    sql_date_range(conditions, values, "posting_date", filters)
    if filters.get("search"):
        conditions.append("(expense_category LIKE %s OR vendor_or_person LIKE %s OR remarks LIKE %s)")
        values += [like(filters["search"])] * 3
    return frappe.db.sql("""
        SELECT name, posting_date, expense_category, paid_from, amount,
               vendor_or_person, reference_no, remarks
        FROM `tabTextile Expense`
        WHERE """ + " AND ".join(conditions) + """
        ORDER BY posting_date DESC
        LIMIT 500
    """, values, as_dict=True)


def _book_flat(doctype, fields, filters):
    filters = parse_filters(filters)
    db_filters = {}
    or_filters = None
    apply_date_range(db_filters, "posting_date", filters)
    if filters.get("search"):
        q = like(filters["search"])
        or_filters = [["party", "like", q], ["reference_no", "like", q],
                      ["remarks", "like", q], ["entry_type", "like", q]]
    return frappe.db.get_list(
        doctype,
        filters=db_filters,
        or_filters=or_filters,
        fields=fields,
        order_by="posting_date desc, creation desc",
        limit=1000,
    )


@frappe.whitelist()
def get_cash_book_flat(filters=None):
    """Flat cash book entries for reports."""
    return _book_flat("Textile Cash Book",
                      ["name", "posting_date", "entry_type", "account", "party_type", "party",
                       "amount", "reference_no", "voucher_type", "remarks"], filters)


@frappe.whitelist()
def get_bank_book_flat(filters=None):
    """Flat bank book entries for reports."""
    return _book_flat("Textile Bank Book",
                      ["name", "posting_date", "entry_type", "bank_account", "party_type", "party",
                       "amount", "reference_no", "voucher_type", "remarks"], filters)


# ─────────────────────────────────────────────────────────────
# LOOKUPS & FETCH-ON-SELECT
# Used by the dashboard forms: pick an existing document and its data is
# pulled into the form automatically.
# ─────────────────────────────────────────────────────────────

DETAIL_DOCTYPES = (
    "Textile Customer", "Textile Supplier", "Textile Employee", "Textile Item",
    "Textile Purchase Order", "Textile GRN", "Textile Sales Invoice",
    "Textile Dyeing Order", "Textile Inventory", "Textile Purchase Return",
    "Textile Sales Return", "Textile Payroll", "Textile Attendance", "Textile Expense",
    "Textile Payment Entry", "Textile Cash Book", "Textile Bank Book", "Textile Stock Ledger",
    "Textile Customer Ledger", "Textile Supplier Ledger",
)


def _fmt_amount(value):
    return f"Rs. {flt(value):,.0f}"


@frappe.whitelist()
def get_lookup_options(kind):
    """Suggestion list for a searchable form field.

    Each row: {value, label, ...extra data used to auto-fill the form}.
    `value` is what goes into the input; the backend resolves it again on save.
    """
    if kind == "client":
        rows = frappe.get_all("Textile Customer",
                              fields=["name", "customer_name", "mobile", "city", "status"],
                              order_by="customer_name asc", limit=2000)
        return [dict(r, value=r.customer_name, label=" · ".join(filter(None, [r.name, r.mobile, r.city])))
                for r in rows]

    if kind == "supplier":
        rows = frappe.get_all("Textile Supplier",
                              fields=["name", "supplier_name", "mobile", "city", "status"],
                              order_by="supplier_name asc", limit=2000)
        return [dict(r, value=r.supplier_name, label=" · ".join(filter(None, [r.name, r.mobile, r.city])))
                for r in rows]

    if kind == "employee":
        rows = frappe.get_all("Textile Employee",
                              fields=["name", "employee_name", "designation", "department", "salary", "status"],
                              order_by="employee_name asc", limit=2000)
        return [dict(r, value=r.employee_name, label=" · ".join(filter(None, [r.name, r.designation])))
                for r in rows]

    if kind == "item":
        rows = frappe.get_all("Textile Item",
                              fields=["name", "item_code", "item_name", "item_group", "fabric_type",
                                      "gsm", "width", "color", "design", "unit", "qty_per_pack",
                                      "reorder_level", "is_active"],
                              order_by="item_code asc", limit=5000)
        return [dict(r, value=r.name, label=" · ".join(filter(None, [r.item_name, r.item_group, r.color])))
                for r in rows]

    if kind == "purchase_order":
        rows = frappe.get_all("Textile Purchase Order",
                              filters={"docstatus": ["<", 2], "status": ["!=", "Cancelled"]},
                              fields=["name", "supplier", "posting_date", "grand_total", "status"],
                              order_by="posting_date desc, creation desc", limit=1000)
        attach_names(rows, "supplier", "Textile Supplier", "supplier_name")
        paid = dict(frappe.db.sql(
            """SELECT reference_no, SUM(amount) FROM `tabTextile Payment Entry`
               WHERE IFNULL(reference_no, '') != '' GROUP BY reference_no"""))
        for r in rows:
            r["pending_amount"] = flt(r.grand_total) - flt(paid.get(r.name))
        return [dict(r, value=r.name, label=" · ".join([r.supplier_name, str(r.posting_date),
                                                        _fmt_amount(r.grand_total), r.status or ""]))
                for r in rows]

    if kind == "grn":
        rows = frappe.get_all("Textile GRN", filters={"docstatus": ["<", 2]},
                              fields=["name", "supplier", "purchase_order", "posting_date", "total_amount", "status"],
                              order_by="posting_date desc, creation desc", limit=1000)
        attach_names(rows, "supplier", "Textile Supplier", "supplier_name")
        return [dict(r, value=r.name, label=" · ".join([r.supplier_name, str(r.posting_date),
                                                        _fmt_amount(r.total_amount)]))
                for r in rows]

    if kind == "sales_invoice":
        rows = frappe.get_all("Textile Sales Invoice", filters={"docstatus": ["<", 2]},
                              fields=["name", "invoice_no", "customer", "posting_date", "grand_total",
                                      "outstanding_amount", "payment_status", "status"],
                              order_by="posting_date desc, creation desc", limit=1000)
        attach_names(rows, "customer", "Textile Customer", "customer_name")
        return [dict(r, value=r.name, label=" · ".join(filter(None, [
                    r.invoice_no if r.invoice_no and r.invoice_no != r.name else "",
                    r.customer_name, str(r.posting_date), _fmt_amount(r.grand_total), r.payment_status or ""])))
                for r in rows]

    if kind == "warehouse":
        names = set(frappe.db.sql_list("SELECT DISTINCT warehouse FROM `tabTextile Inventory` WHERE IFNULL(warehouse,'')!=''"))
        names |= set(frappe.db.sql_list("SELECT DISTINCT warehouse FROM `tabTextile Stock Ledger` WHERE IFNULL(warehouse,'')!=''"))
        default_wh = frappe.db.get_single_value("Textile Settings", "default_warehouse")
        if default_wh:
            names.add(default_wh)
        return [{"value": n, "label": "Warehouse"} for n in sorted(names)]

    if kind == "bank_account":
        names = frappe.db.sql_list(
            "SELECT DISTINCT bank_account FROM `tabTextile Bank Book` WHERE IFNULL(bank_account,'')!='' ORDER BY bank_account")
        return [{"value": n, "label": "Bank account"} for n in names]

    if kind == "party":
        out = []
        for sub, tag in (("client", "Client"), ("supplier", "Supplier"), ("employee", "Employee")):
            for r in get_lookup_options(sub):
                r["label"] = f"{tag} · {r['label']}"
                r["party_type"] = "Customer" if tag == "Client" else tag
                out.append(r)
        return out

    frappe.throw(_("Unknown lookup: {0}").format(kind))


@frappe.whitelist()
def get_doc_details(doctype, name):
    """Full document (with child rows and display names) for fetch-on-select and edit forms."""
    if doctype not in DETAIL_DOCTYPES:
        frappe.throw(_("Not allowed: {0}").format(doctype))
    if not name or not frappe.db.exists(doctype, name):
        frappe.throw(_("{0} {1} not found.").format(doctype, name))
    d = frappe.get_doc(doctype, name).as_dict()
    for field, party_dt, target in (("customer", "Textile Customer", "customer_name"),
                                    ("supplier", "Textile Supplier", "supplier_name"),
                                    ("employee", "Textile Employee", "employee_name")):
        if d.get(field) and doctype != party_dt and frappe.db.exists(party_dt, d[field]):
            d[target] = frappe.db.get_value(party_dt, d[field], TITLE_FIELDS[party_dt])
    if d.get("roll_no") is not None:
        d["pack_no"] = d["roll_no"]
    if doctype == "Textile Inventory" and d.get("item"):
        item = frappe.db.get_value("Textile Item", d["item"],
                                   ["item_code", "item_name", "gsm", "width", "color", "design"], as_dict=True) or {}
        d.update({"article_code": item.get("item_code") or d["item"], "fabric_name": item.get("item_name"),
                  "gsm": item.get("gsm"), "width": item.get("width"),
                  "color": item.get("color"), "design": item.get("design")})
    for row in d.get("items") or []:
        if row.get("item"):
            row["item_name"] = frappe.db.get_value("Textile Item", row["item"], "item_name")
    return d


@frappe.whitelist()
def get_item_details(item, warehouse=None):
    """Item master data + live stock + last rates, to auto-fill item rows."""
    item_name = resolve_item(item, required=False)
    if not item_name:
        return {}
    d = frappe.db.get_value("Textile Item", item_name,
                            ["name", "item_code", "item_name", "item_group", "fabric_type", "gsm",
                             "width", "color", "design", "unit", "qty_per_pack", "reorder_level"],
                            as_dict=True)
    inv_filters = {"item": item_name}
    if warehouse:
        inv_filters["warehouse"] = warehouse
    d["current_stock"] = flt(frappe.db.sql(
        "SELECT IFNULL(SUM(in_qty) - SUM(out_qty), 0) FROM `tabTextile Stock Ledger` WHERE item=%s"
        + (" AND warehouse=%s" if warehouse else ""),
        (item_name, warehouse) if warehouse else (item_name,))[0][0])
    d["inventory_qty"] = stock.available_qty(item_name, warehouse)
    d["current_stock"] = d["inventory_qty"]   # what can be sold / moved right now
    d["inventory_packs"] = cint(frappe.db.sql(
        "SELECT IFNULL(SUM(packs), 0) FROM `tabTextile Inventory` WHERE item=%s AND qty > 0 AND IFNULL(warehouse,'') != %s",
        (item_name, stock.PROCESS_WAREHOUSE))[0][0])
    last_inv = frappe.get_all("Textile Inventory", filters=inv_filters,
                              fields=["rate", "unit", "warehouse", "supplier", "qty_per_pack"],
                              order_by="creation desc", limit=1)
    last_po = frappe.db.sql(
        """SELECT poi.rate FROM `tabTextile Purchase Order Item` poi
           JOIN `tabTextile Purchase Order` po ON po.name = poi.parent
           WHERE poi.item=%s AND po.docstatus < 2 ORDER BY po.creation DESC LIMIT 1""", item_name)
    last_si = frappe.db.sql(
        """SELECT sii.rate FROM `tabTextile Sales Invoice Item` sii
           JOIN `tabTextile Sales Invoice` si ON si.name = sii.parent
           WHERE sii.item=%s AND si.docstatus < 2 ORDER BY si.creation DESC LIMIT 1""", item_name)
    inv_rate = flt(last_inv[0].rate) if last_inv else 0
    d["last_purchase_rate"] = flt(last_po[0][0]) if last_po else inv_rate
    d["last_sale_rate"] = flt(last_si[0][0]) if last_si else 0
    d["stock_rate"] = inv_rate
    if last_inv:
        d["warehouse"] = last_inv[0].warehouse
        d["supplier"] = last_inv[0].supplier
        if d.get("supplier"):
            d["supplier_name"] = frappe.db.get_value("Textile Supplier", d["supplier"], "supplier_name")
    if not flt(d.get("qty_per_pack")) and last_inv:
        d["qty_per_pack"] = flt(last_inv[0].qty_per_pack)
    d["unit"] = d.get("unit") or get_default_unit()
    return d


# ─────────────────────────────────────────────────────────────
# SALES INVOICE NUMBER (printed, editable, unique)
# ─────────────────────────────────────────────────────────────

@frappe.whitelist()
def check_invoice_no(invoice_no, name=None):
    """Live check from the form: is this printed invoice number free?"""
    invoice_no = (invoice_no or "").strip()
    if not invoice_no:
        return {"ok": True}
    clash = find_invoice_no_clash(invoice_no, name)
    return {"ok": not clash, "used_by": clash}


@frappe.whitelist()
def set_sales_invoice_no(name, invoice_no):
    """Change the printed invoice number (allowed on draft and submitted invoices).
    The document ID (series) never changes."""
    if not frappe.db.exists("Textile Sales Invoice", name):
        frappe.throw(_("Sales Invoice {0} not found.").format(name))
    invoice_no = (invoice_no or "").strip() or name
    validate_invoice_no_unique(invoice_no, name)
    frappe.db.set_value("Textile Sales Invoice", name, "invoice_no", invoice_no)
    frappe.db.commit()
    return {"name": name, "invoice_no": invoice_no, "message": _("Invoice No set to {0}.").format(invoice_no)}


# ─────────────────────────────────────────────────────────────
# DOCUMENT DETAIL VIEW (dialog when a row is clicked)
# ─────────────────────────────────────────────────────────────

_VIEW_SKIP = {"Section Break", "Column Break", "Tab Break", "HTML", "Button", "Fold", "Table", "Table MultiSelect"}


def _display(df, value, doc):
    """Human value for a field: Link → title (ID), Check → Yes/No."""
    if df.fieldtype == "Link" and df.options in TITLE_FIELDS and value:
        title = frappe.db.get_value(df.options, value, TITLE_FIELDS[df.options])
        return f"{title} ({value})" if title and title != value else value
    if df.fieldtype == "Check":
        return "Yes" if cint(value) else "No"
    return value


@frappe.whitelist()
def get_doc_view(doctype, name):
    """Labelled fields + child tables of any Textile document, for a read-only dialog."""
    d = get_doc_details(doctype, name)
    meta = frappe.get_meta(doctype)
    fields = [{"label": "ID", "value": d.name, "fieldtype": "Data"}]
    for df in meta.fields:
        if df.fieldtype in _VIEW_SKIP or df.hidden:
            continue
        value = d.get(df.fieldname)
        if value in (None, "") or (df.fieldtype in ("Int", "Float") and not flt(value) and df.fieldname != "qty"):
            continue
        fields.append({"label": df.label or df.fieldname, "fieldname": df.fieldname,
                       "fieldtype": df.fieldtype, "value": _display(df, value, d)})
    fields.append({"label": "Created On", "value": str(d.creation)[:16], "fieldtype": "Data"})

    tables = []
    for tdf in meta.get_table_fields():
        rows = d.get(tdf.fieldname) or []
        child_meta = frappe.get_meta(tdf.options)
        cols = []
        for cdf in child_meta.fields:
            if cdf.fieldtype in _VIEW_SKIP or cdf.hidden:
                continue
            if not any(r.get(cdf.fieldname) not in (None, "", 0) for r in rows):
                continue
            cols.append({"fieldname": cdf.fieldname, "label": cdf.label or cdf.fieldname, "fieldtype": cdf.fieldtype})
            if cdf.fieldname == "item":
                cols.append({"fieldname": "item_name", "label": "Item Name", "fieldtype": "Data"})
        tables.append({
            "label": tdf.label or tdf.fieldname,
            "columns": cols,
            "rows": [{c["fieldname"]: r.get(c["fieldname"]) for c in cols} for r in rows],
        })

    title_field = TITLE_FIELDS.get(doctype)
    return {
        "doctype": doctype,
        "name": d.name,
        "title": d.get("invoice_no") or (d.get(title_field) if title_field else None) or d.name,
        "status": d.get("status") or d.get("payment_status"),
        "docstatus": d.docstatus,
        "fields": fields,
        "tables": tables,
    }
