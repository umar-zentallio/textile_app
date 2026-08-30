// Copyright (c) 2024, test and contributors
// Textile ERP Dashboard - Main JavaScript
// Route: /app/textile-dashboard

frappe.pages["textile-dashboard"].on_page_load = function (wrapper) {
	frappe.ui.make_app_page({
		parent: wrapper,
		title: "Textile ERP Dashboard",
		single_column: true,
	});
	const page = wrapper.page;
	window._textile_page = page;
	render_layout(wrapper);
};

frappe.pages["textile-dashboard"].on_page_show = function (wrapper) {
	if (window._textile_current_tab) {
		switch_tab(window._textile_current_tab);
	} else {
		switch_tab("dashboard");
	}
};

// ─────────────────────────────────────────────────────────────
// LAYOUT
// ─────────────────────────────────────────────────────────────

function render_layout(wrapper) {
	const container = $(wrapper).find(".page-content");
	container.empty();
	container.append(`
		<div class="td-app">
			<button class="td-hamburger" id="td-hamburger" title="Toggle menu">&#9776;</button>
			<div class="td-sidebar" id="td-sidebar">
				<div class="td-sidebar-header">
					<span class="td-brand">&#129528; Textile ERP</span>
					<button class="td-sidebar-close" id="td-sidebar-close">&times;</button>
				</div>
				${render_sidebar_html()}
			</div>
			<div class="td-overlay" id="td-overlay"></div>
			<div class="td-main" id="td-main">
				<div class="td-content" id="td-content">
					<div class="td-loading" id="td-global-loading" style="display:none;">
						<div class="td-spinner"></div><span>Loading...</span>
					</div>
				</div>
			</div>
		</div>
	`);

	// Sidebar nav clicks
	$(wrapper).on("click", ".td-nav-item", function () {
		const tab = $(this).data("tab");
		switch_tab(tab);
		// close mobile sidebar
		if ($(window).width() < 768) close_mobile_sidebar();
	});

	// Hamburger
	$(wrapper).on("click", "#td-hamburger", function () {
		$("#td-sidebar").addClass("td-sidebar-open");
		$("#td-overlay").addClass("td-overlay-visible");
	});
	$(wrapper).on("click", "#td-overlay, #td-sidebar-close", function () {
		close_mobile_sidebar();
	});

	switch_tab("dashboard");
}

function close_mobile_sidebar() {
	$("#td-sidebar").removeClass("td-sidebar-open");
	$("#td-overlay").removeClass("td-overlay-visible");
}

const TABS = [
	{ id: "dashboard", label: "Dashboard", icon: "&#127968;" },
	{ id: "inventory", label: "Inventory", icon: "&#128230;" },
	{ id: "purchase", label: "Purchase", icon: "&#128722;" },
	{ id: "sales", label: "Sales", icon: "&#128200;" },
	{ id: "stock_alerts", label: "Stock Alerts", icon: "&#9888;" },
	{ id: "accounts", label: "Accounts", icon: "&#128176;" },
	{ id: "financial_reports", label: "Financial Reports", icon: "&#128202;" },
	{ id: "customers", label: "Customers", icon: "&#128101;" },
	{ id: "suppliers", label: "Suppliers", icon: "&#128099;" },
	{ id: "hr", label: "HR / Employees", icon: "&#128101;" },
	{ id: "dyeing", label: "Dyeing Orders", icon: "&#127912;" },
	{ id: "reports", label: "Reports", icon: "&#128196;" },
	{ id: "settings", label: "Settings", icon: "&#9881;" },
];

function render_sidebar_html() {
	return `<nav class="td-nav">
		${TABS.map(
			(t) =>
				`<div class="td-nav-item" data-tab="${t.id}">
				<span class="td-nav-icon">${t.icon}</span>
				<span class="td-nav-label">${t.label}</span>
			</div>`
		).join("")}
	</nav>`;
}

// ─────────────────────────────────────────────────────────────
// TAB SWITCHING
// ─────────────────────────────────────────────────────────────

function switch_tab(tab_name) {
	window._textile_current_tab = tab_name;
	$(".td-nav-item").removeClass("td-nav-active");
	$(`.td-nav-item[data-tab="${tab_name}"]`).addClass("td-nav-active");

	const renderers = {
		dashboard: render_dashboard_tab,
		inventory: render_inventory_tab,
		purchase: render_purchase_tab,
		sales: render_sales_tab,
		stock_alerts: render_stock_alerts_tab,
		accounts: render_accounts_tab,
		financial_reports: render_financial_reports_tab,
		customers: render_customers_tab,
		suppliers: render_suppliers_tab,
		hr: render_hr_tab,
		dyeing: render_dyeing_tab,
		reports: render_reports_tab,
		settings: render_settings_tab,
	};

	const fn = renderers[tab_name] || render_dashboard_tab;
	fn();
}

// ─────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────

function show_loading() {
	$("#td-global-loading").show();
}
function hide_loading() {
	$("#td-global-loading").hide();
}

function set_content(html) {
	$("#td-content").html(html);
}

function call_api(method, args, callback, error_cb) {
	show_loading();
	frappe.call({
		method: "textile_app.api.dashboard." + method,
		args: args || {},
		callback: function (r) {
			hide_loading();
			if (r.message !== undefined) {
				if (callback) callback(r.message);
			}
		},
		error: function (r) {
			hide_loading();
			if (error_cb) {
				error_cb(r);
			} else {
				frappe.msgprint({
					title: __("Error"),
					indicator: "red",
					message: r.responseJSON
						? r.responseJSON.exc || "An error occurred."
						: "An error occurred.",
				});
			}
		},
	});
}

function fmt_currency(val) {
	val = parseFloat(val) || 0;
	return val.toLocaleString("en-PK", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
}

function fmt_qty(val) {
	return parseFloat(val || 0).toLocaleString();
}

function status_badge(status) {
	const map = {
		Draft: "grey",
		Submitted: "blue",
		Paid: "green",
		Unpaid: "red",
		Partial: "orange",
		Received: "green",
		Pending: "orange",
		Completed: "green",
		Cancelled: "red",
		"In Process": "blue",
		Sent: "blue",
		Present: "green",
		Absent: "red",
		"Half Day": "orange",
		Leave: "grey",
		Active: "green",
		Inactive: "grey",
	};
	const color = map[status] || "grey";
	return `<span class="td-badge td-badge-${color}">${status || ""}</span>`;
}

function render_table(columns, rows, actions_fn) {
	if (!rows || rows.length === 0) {
		return `<div class="td-empty">No records found.</div>`;
	}
	let html = `<div class="td-table-wrap"><table class="td-table">
		<thead><tr>${columns.map((c) => `<th>${c.label}</th>`).join("")}${actions_fn ? "<th>Actions</th>" : ""}</tr></thead>
		<tbody>`;
	rows.forEach((row) => {
		html += `<tr>${columns
			.map((c) => {
				let val = row[c.key];
				if (c.type === "currency") val = fmt_currency(val);
				else if (c.type === "qty") val = fmt_qty(val);
				else if (c.type === "badge") val = status_badge(val);
				return `<td>${val !== undefined && val !== null ? val : ""}</td>`;
			})
			.join("")}${actions_fn ? `<td>${actions_fn(row)}</td>` : ""}</tr>`;
	});
	html += `</tbody></table></div>`;
	return html;
}

function render_summary_cards(cards) {
	return `<div class="td-cards-grid">${cards
		.map(
			(c) => `
		<div class="td-card ${c.color || ""}">
			<div class="td-card-label">${c.label}</div>
			<div class="td-card-value">${c.value}</div>
			${c.sub ? `<div class="td-card-sub">${c.sub}</div>` : ""}
		</div>`
		)
		.join("")}</div>`;
}

function render_subtabs(subtabs, active_id) {
	return `<div class="td-subtabs">${subtabs
		.map(
			(t) =>
				`<button class="td-subtab-btn ${t.id === active_id ? "active" : ""}" data-subtab="${t.id}">${t.label}</button>`
		)
		.join("")}</div>`;
}

function open_modal(title, body_html, footer_html) {
	$(".td-modal-overlay").remove();
	const modal = $(`
		<div class="td-modal-overlay">
			<div class="td-modal">
				<div class="td-modal-header">
					<span class="td-modal-title">${title}</span>
					<button class="td-modal-close">&times;</button>
				</div>
				<div class="td-modal-body">${body_html}</div>
				<div class="td-modal-footer">${footer_html || ""}</div>
			</div>
		</div>
	`);
	$("body").append(modal);
	modal.find(".td-modal-close").on("click", function () {
		modal.remove();
	});
	modal.on("click", function (e) {
		if ($(e.target).hasClass("td-modal-overlay")) modal.remove();
	});
	return modal;
}

function render_filter_bar(filters) {
	// filters: [{id, label, type: 'text'|'date'|'select', options:[]}]
	return `<div class="td-filter-bar">${filters
		.map((f) => {
			if (f.type === "select") {
				return `<select class="td-filter" id="filter_${f.id}">
					<option value="">${f.label}</option>
					${(f.options || []).map((o) => `<option value="${o}">${o}</option>`).join("")}
				</select>`;
			} else if (f.type === "date") {
				return `<input type="date" class="td-filter" id="filter_${f.id}" placeholder="${f.label}" title="${f.label}">`;
			} else {
				return `<input type="text" class="td-filter" id="filter_${f.id}" placeholder="${f.label}">`;
			}
		})
		.join("")}
	<button class="td-btn td-btn-primary" id="btn-apply-filter">Search</button>
	</div>`;
}

function get_filter_values(ids) {
	// Normalize keys: strip prefix ("po_supplier"→"supplier", "po_from"→"from_date")
	const date_map  = { from: "from_date", to: "to_date" };
	const extra_map = { emp: "employee", month: "payroll_month" };
	const all_map   = Object.assign({}, date_map, extra_map);
	const vals = {};
	ids.forEach((id) => {
		const raw_val = $(`#filter_${id}`).val();
		if (raw_val === null || raw_val === undefined || raw_val === "") return;
		const sep = id.indexOf("_");
		let key;
		if (sep > -1) {
			const suffix = id.substring(sep + 1);
			key = all_map[suffix] || suffix;
		} else {
			key = all_map[id] || id;
		}
		vals[key] = raw_val;
	});
	return vals;
}

function field_row(label, field_html) {
	return `<div class="td-field-row">
		<label class="td-field-label">${label}</label>
		<div class="td-field-input">${field_html}</div>
	</div>`;
}

function text_input(id, placeholder, value, required) {
	return `<input type="text" class="td-input" id="${id}" placeholder="${placeholder || ""}" value="${value || ""}" ${required ? "required" : ""}>`;
}
function num_input(id, placeholder, value, required) {
	return `<input type="number" class="td-input" id="${id}" placeholder="${placeholder || ""}" value="${value || ""}" step="any" min="0" ${required ? "required" : ""}>`;
}
function date_input(id, value) {
	return `<input type="date" class="td-input" id="${id}" value="${value || frappe.datetime.nowdate()}">`;
}
function select_input(id, options, value) {
	return `<select class="td-input" id="${id}">${options
		.map((o) => `<option value="${o}" ${o === value ? "selected" : ""}>${o}</option>`)
		.join("")}</select>`;
}

function customer_select_input(id) {
	return `<select class="td-input" id="${id}">
		<option value="">Select Customer</option>
	</select>`;
}

function load_customer_options(select_id, selected_value) {
	call_api("get_customers", { filters: {} }, function (rows) {
		const opts = ['<option value="">Select Customer</option>'];
		(rows || []).forEach((c) => {
			const val = c.name || "";
			const label = c.customer_name || c.name || "";
			opts.push(`<option value="${val}" ${val === selected_value ? "selected" : ""}>${label}</option>`);
		});
		$(`#${select_id}`).html(opts.join(""));
	});
}

function item_select_input(id, selected_value) {
	return `<select class="td-input td-item-select" id="${id}" data-selected="${selected_value || ""}">
		<option value="">Select Item</option>
	</select>`;
}

function item_row_select_input(class_name, selected_value) {
	return `<select class="td-input td-item-select ${class_name}" data-selected="${selected_value || ""}">
		<option value="">Select Item</option>
	</select>`;
}

function get_items_cache(callback, force_reload) {
	if (!force_reload && Array.isArray(window._td_items_cache)) {
		callback(window._td_items_cache);
		return;
	}
	call_api("get_items_list", { filters: {} }, function (rows) {
		window._td_items_cache = rows || [];
		callback(window._td_items_cache);
	});
}

function load_item_options(selector, force_reload) {
	get_items_cache(function (rows) {
		const opts = ['<option value="">Select Item</option>'];
		(rows || []).forEach((r) => {
			const val = r.name || r.item_code || "";
			const label = `${r.item_code || r.name || ""} - ${r.item_name || ""}`;
			opts.push(`<option value="${val}">${label}</option>`);
		});
		$(selector).each(function () {
			const $el = $(this);
			const selected = $el.attr("data-selected") || $el.val() || "";
			$el.html(opts.join(""));
			if (selected) $el.val(selected);
		});
	}, force_reload);
}

function textarea_input(id, value) {
	return `<textarea class="td-input" id="${id}" rows="2">${value || ""}</textarea>`;
}

// ─────────────────────────────────────────────────────────────
// 1. DASHBOARD TAB
// ─────────────────────────────────────────────────────────────

function render_dashboard_tab() {
	set_content(`
		<div class="td-tab-content" id="tab-dashboard">
			<h2 class="td-tab-title">Dashboard Overview</h2>
			<div id="dashboard-summary">
				<div class="td-loading-inline">Loading summary...</div>
			</div>
			<div class="td-quick-actions">
				<h3>Quick Actions</h3>
				<div class="td-action-btns">
					<button class="td-btn td-btn-primary" onclick="open_item_modal()">+ Item</button>
					<button class="td-btn td-btn-success" onclick="open_sale_invoice_modal()">+ Sale Invoice</button>
					<button class="td-btn td-btn-primary" onclick="open_purchase_order_modal()">+ Purchase Order</button>
					<button class="td-btn td-btn-info" onclick="open_grey_stock_modal()">+ Grey Fabric Stock</button>
					<button class="td-btn td-btn-success" onclick="open_cash_in_modal()">+ Cash In</button>
					<button class="td-btn td-btn-warning" onclick="open_cash_out_modal()">+ Cash Out</button>
					<button class="td-btn td-btn-danger" onclick="open_expense_modal()">+ Expense</button>
					<button class="td-btn td-btn-primary" onclick="open_customer_modal()">+ Customer</button>
					<button class="td-btn td-btn-primary" onclick="open_supplier_modal()">+ Supplier</button>
				</div>
			</div>
			<div id="dashboard-charts-section">
				<div class="td-row">
					<div class="td-col-6">
						<div class="td-card-panel" id="recent-transactions-panel">
							<h3>Recent Transactions</h3>
							<div id="recent-transactions-table"><div class="td-loading-inline">Loading...</div></div>
						</div>
					</div>
					<div class="td-col-6">
						<div class="td-card-panel" id="low-stock-panel">
							<h3>Low Stock Items</h3>
							<div id="low-stock-table"><div class="td-loading-inline">Loading...</div></div>
						</div>
					</div>
				</div>
			</div>
		</div>
	`);
	load_dashboard_summary();
	load_recent_transactions();
	load_low_stock_preview();
}

function load_dashboard_summary() {
	call_api("get_dashboard_summary", {}, function (data) {
		const cards = [
			{ label: "Today Sales", value: "Rs. " + fmt_currency(data.today_sales), color: "td-card-green" },
			{ label: "Today Purchases", value: "Rs. " + fmt_currency(data.today_purchases), color: "td-card-blue" },
			{ label: "Cash Balance", value: "Rs. " + fmt_currency(data.cash_balance), color: "td-card-green" },
			{ label: "Bank Balance", value: "Rs. " + fmt_currency(data.bank_balance), color: "td-card-blue" },
			{ label: "Total Stock Value", value: "Rs. " + fmt_currency(data.total_stock_value), color: "td-card-purple" },
			{ label: "Low Stock Items", value: data.low_stock_count || 0, color: "td-card-orange" },
			{ label: "Receivables", value: "Rs. " + fmt_currency(data.receivables), color: "td-card-green" },
			{ label: "Payables", value: "Rs. " + fmt_currency(data.payables), color: "td-card-red" },
			{ label: "Profit / Loss", value: "Rs. " + fmt_currency(data.profit_loss), color: data.profit_loss >= 0 ? "td-card-green" : "td-card-red" },
			{ label: "Pending Dyeing", value: data.pending_dyeing || 0, color: "td-card-purple" },
			{ label: "Total Customers", value: data.total_customers || 0, color: "td-card-blue" },
			{ label: "Total Suppliers", value: data.total_suppliers || 0, color: "td-card-blue" },
		];
		$("#dashboard-summary").html(render_summary_cards(cards));
	});
}

function load_recent_transactions() {
	call_api("get_recent_transactions", {}, function (data) {
		const cols = [
			{ key: "date", label: "Date" },
			{ key: "type", label: "Type" },
			{ key: "party", label: "Party" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#recent-transactions-table").html(render_table(cols, data));
	});
}

function load_low_stock_preview() {
	call_api("get_low_stock_alerts", {}, function (data) {
		const cols = [
			{ key: "item_name", label: "Item" },
			{ key: "current_stock", label: "Stock", type: "qty" },
			{ key: "reorder_level", label: "Reorder", type: "qty" },
		];
		$("#low-stock-table").html(render_table(cols, (data || []).slice(0, 10)));
	});
}

// ─────────────────────────────────────────────────────────────
// 2. INVENTORY TAB
// ─────────────────────────────────────────────────────────────

var _inv_subtab = "grey_fabric";

function render_inventory_tab() {
	const subtabs = [
		{ id: "items_list", label: "Items" },
		{ id: "grey_fabric", label: "Grey Fabric Stock" },
		{ id: "finished_fabric", label: "Finished Fabric" },
		{ id: "stock_movement", label: "Stock Movement" },
		{ id: "stock_ledger", label: "Stock Ledger" },
		{ id: "stock_adjustment", label: "Stock Adjustments" },
	];
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Inventory Management</h2>
			${render_subtabs(subtabs, _inv_subtab)}
			<div id="inv-subtab-content"></div>
		</div>
	`);
	$("#td-content").on("click", ".td-subtab-btn", function () {
		_inv_subtab = $(this).data("subtab");
		$(".td-subtab-btn").removeClass("active");
		$(this).addClass("active");
		render_inv_subtab(_inv_subtab);
	});
	render_inv_subtab(_inv_subtab);
}

function render_inv_subtab(sub) {
	const fns = {
		items_list: render_items_list_tab,
		grey_fabric: render_grey_fabric_stock,
		finished_fabric: render_finished_fabric,
		stock_movement: render_stock_movement,
		stock_ledger: render_stock_ledger_tab,
		stock_adjustment: render_stock_adjustment,
	};
	if (fns[sub]) fns[sub]();
}

function render_items_list_tab() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Items List</span>
				<button class="td-btn td-btn-primary" id="btn-create-item-list">+ Add Item</button>
			</div>
			${render_filter_bar([
				{ id: "it_search", label: "Search (Code / Name)", type: "text" },
				{ id: "it_item_group", label: "Item Group", type: "select", options: ["Grey Fabric", "Finished Fabric", "Dyed Fabric", "Yarn", "Chemical", "Other"] },
				{ id: "it_is_active", label: "Status", type: "select", options: ["1", "0"] },
			])}
			<div id="items-list-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);

	$("#btn-create-item-list").on("click", function () {
		open_item_modal();
	});

	$("#btn-apply-filter").on("click", function () {
		load_items_list(get_filter_values(["it_search", "it_item_group", "it_is_active"]));
	});

	load_items_list({});
}

function load_items_list(filters) {
	call_api("get_items_list", { filters: filters }, function (data) {
		const cols = [
			{ key: "item_code", label: "Item Code" },
			{ key: "item_name", label: "Item Name" },
			{ key: "item_group", label: "Group" },
			{ key: "fabric_type", label: "Fabric Type" },
			{ key: "gsm", label: "GSM" },
			{ key: "width", label: "Width" },
			{ key: "color", label: "Color" },
			{ key: "design", label: "Design" },
			{ key: "unit", label: "Unit" },
			{ key: "reorder_level", label: "Reorder", type: "qty" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#items-list-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_item_record('${row.name}')">Edit</button>
				<button class="td-btn td-btn-sm td-btn-danger" onclick="delete_item_record('${row.name}')">Delete</button>
			`)
		);
	});
}

function edit_item_record(name) {
	call_api("get_items_list", { filters: { search: name } }, function (rows) {
		const item = (rows || []).find((r) => r.name === name || r.item_code === name);
		if (!item) {
			frappe.msgprint({ title: "Not Found", indicator: "orange", message: "Item not found." });
			return;
		}
		open_item_modal(item, item.name);
	});
}

function delete_item_record(name) {
	frappe.confirm(`Delete item ${name}?`, function () {
		call_api("delete_item", { name: name }, function (res) {
			frappe.show_alert({ message: res.message || "Item deleted", indicator: "orange" });
			window._td_items_cache = null;
			load_items_list({});
		});
	});
}

function render_grey_fabric_stock() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Grey Fabric Stock</span>
				<div>
					<button class="td-btn td-btn-primary" id="btn-add-item">+ Add Item</button>
					<button class="td-btn td-btn-success" id="btn-add-grey">+ Add Stock</button>
				</div>
			</div>
			${render_filter_bar([
				{ id: "gf_item", label: "Item / Article Code", type: "text" },
				{ id: "gf_supplier", label: "Supplier", type: "text" },
				{ id: "gf_color", label: "Color", type: "text" },
			])}
			<div id="grey-fabric-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-item").on("click", function () {
		open_item_modal();
	});
	$("#btn-add-grey").on("click", function () {
		open_grey_stock_modal();
	});
	$("#btn-apply-filter").on("click", function () {
		const f = get_filter_values(["gf_item", "gf_supplier", "gf_color"]);
		load_grey_fabric_stock(f);
	});
	load_grey_fabric_stock({});
}

function load_grey_fabric_stock(filters) {
	call_api("get_grey_fabric_stock", { filters: filters }, function (data) {
		const cols = [
			{ key: "article_code", label: "Article Code" },
			{ key: "fabric_name", label: "Fabric Name" },
			{ key: "gsm", label: "GSM" },
			{ key: "width", label: "Width" },
			{ key: "color", label: "Color" },
			{ key: "supplier", label: "Supplier" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "unit", label: "Unit" },
			{ key: "rate", label: "Rate", type: "currency" },
			{ key: "total_value", label: "Value", type: "currency" },
			{ key: "warehouse", label: "Warehouse" },
		];
		$("#grey-fabric-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_grey_stock('${row.name}')">Edit</button>
				<button class="td-btn td-btn-sm td-btn-danger" onclick="delete_record('Textile Inventory','${row.name}', load_grey_fabric_stock, {})">Delete</button>
			`)
		);
	});
}

function open_grey_stock_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Article Code *", text_input("gf_article_code", "Article Code", d.article_code, true))}
			${field_row("Fabric Name *", text_input("gf_fabric_name", "Fabric Name", d.fabric_name, true))}
			${field_row("GSM", num_input("gf_gsm", "GSM", d.gsm))}
			${field_row("Width", num_input("gf_width", "Width", d.width))}
			${field_row("Color", text_input("gf_color", "Color", d.color))}
			${field_row("Design / Pattern", text_input("gf_design", "Design", d.design))}
			${field_row("Supplier", text_input("gf_supplier", "Supplier", d.supplier))}
			${field_row("Quantity *", num_input("gf_qty", "Quantity", d.qty, true))}
			${field_row("Unit", select_input("gf_unit", ["Meters", "Yards", "KG"], d.unit || "Meters"))}
			${field_row("Rate", num_input("gf_rate", "Rate", d.rate))}
			${field_row("Warehouse", text_input("gf_warehouse", "Warehouse", d.warehouse || "Main"))}
			${field_row("Batch No", text_input("gf_batch_no", "Batch No", d.batch_no))}
			${field_row("Roll No", text_input("gf_roll_no", "Roll No", d.roll_no))}
			${field_row("Date", date_input("gf_date", d.date))}
			${field_row("Remarks", textarea_input("gf_remarks", d.remarks))}
		</div>
	`;
	const footer = `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-grey">${name ? "Update" : "Save"}</button>
	`;
	const modal = open_modal(name ? "Edit Grey Fabric Stock" : "Add Grey Fabric Stock", body, footer);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-grey").on("click", function () {
		const data = {
			article_code: $("#gf_article_code").val(),
			fabric_name: $("#gf_fabric_name").val(),
			gsm: $("#gf_gsm").val(),
			width: $("#gf_width").val(),
			color: $("#gf_color").val(),
			design: $("#gf_design").val(),
			supplier: $("#gf_supplier").val(),
			qty: $("#gf_qty").val(),
			unit: $("#gf_unit").val(),
			rate: $("#gf_rate").val(),
			warehouse: $("#gf_warehouse").val(),
			batch_no: $("#gf_batch_no").val(),
			roll_no: $("#gf_roll_no").val(),
			date: $("#gf_date").val(),
			remarks: $("#gf_remarks").val(),
		};
		if (!data.article_code || !data.fabric_name || !data.qty) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Article Code, Fabric Name and Quantity are required." });
			return;
		}
		const api_method = name ? "update_grey_fabric_stock" : "create_grey_fabric_stock";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(api_method, args, function (res) {
			frappe.show_alert({ message: res.message || "Saved!", indicator: "green" });
			modal.remove();
			load_grey_fabric_stock({});
		});
	});
}

function edit_grey_stock(name) {
	call_api("get_grey_fabric_stock", { filters: { name: name } }, function (data) {
		if (data && data.length) open_grey_stock_modal(name, data[0]);
	});
}

function render_finished_fabric() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Finished Fabric Stock</span>
				<button class="td-btn td-btn-success" id="btn-add-finished">+ Add</button>
			</div>
			<div id="finished-fabric-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	call_api("get_finished_fabric_stock", {}, function (data) {
		const cols = [
			{ key: "item_code", label: "Item Code" },
			{ key: "fabric_name", label: "Fabric Name" },
			{ key: "color", label: "Color" },
			{ key: "gsm", label: "GSM" },
			{ key: "width", label: "Width" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "unit", label: "Unit" },
			{ key: "rate", label: "Rate", type: "currency" },
			{ key: "warehouse", label: "Warehouse" },
		];
		$("#finished-fabric-table").html(render_table(cols, data));
	});
}

function render_stock_movement() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Stock Movement</span>
				<button class="td-btn td-btn-success" id="btn-add-movement">+ Add Movement</button>
			</div>
			<div id="stock-movement-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-movement").on("click", function () {
		open_stock_movement_modal();
	});
	call_api("get_stock_movements", {}, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "item", label: "Item" },
			{ key: "from_warehouse", label: "From" },
			{ key: "to_warehouse", label: "To" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "unit", label: "Unit" },
		];
		$("#stock-movement-table").html(render_table(cols, data));
	});
}

function open_stock_movement_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Item *", item_select_input("sm_item", ""))}
			${field_row("From Warehouse", text_input("sm_from", "From Warehouse", "Main"))}
			${field_row("To Warehouse *", text_input("sm_to", "To Warehouse", "", true))}
			${field_row("Quantity *", num_input("sm_qty", "Quantity", "", true))}
			${field_row("Unit", select_input("sm_unit", ["Meters", "Yards", "KG"], "Meters"))}
			${field_row("Date", date_input("sm_date"))}
			${field_row("Remarks", textarea_input("sm_remarks"))}
		</div>
	`;
	const modal = open_modal("Add Stock Movement", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-movement">Save</button>
	`);
	load_item_options("#sm_item");
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-movement").on("click", function () {
		const data = {
			item: $("#sm_item").val(),
			from_warehouse: $("#sm_from").val(),
			to_warehouse: $("#sm_to").val(),
			qty: $("#sm_qty").val(),
			unit: $("#sm_unit").val(),
			posting_date: $("#sm_date").val(),
			remarks: $("#sm_remarks").val(),
		};
		call_api("create_stock_movement", { data: data }, function (res) {
			frappe.show_alert({ message: "Stock movement saved!", indicator: "green" });
			modal.remove();
			render_stock_movement();
		});
	});
}

function render_stock_ledger_tab() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<h3>Stock Ledger</h3>
			${render_filter_bar([
				{ id: "sl_item", label: "Item", type: "text" },
				{ id: "sl_warehouse", label: "Warehouse", type: "text" },
				{ id: "sl_from", label: "From Date", type: "date" },
				{ id: "sl_to", label: "To Date", type: "date" },
			])}
			<div id="stock-ledger-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		const f = get_filter_values(["sl_item", "sl_warehouse", "sl_from", "sl_to"]);
		load_stock_ledger(f);
	});
	load_stock_ledger({});
}

function load_stock_ledger(filters) {
	call_api("get_stock_ledger", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "item", label: "Item" },
			{ key: "warehouse", label: "Warehouse" },
			{ key: "opening_qty", label: "Opening", type: "qty" },
			{ key: "in_qty", label: "In", type: "qty" },
			{ key: "out_qty", label: "Out", type: "qty" },
			{ key: "balance_qty", label: "Balance", type: "qty" },
			{ key: "rate", label: "Rate", type: "currency" },
			{ key: "value", label: "Value", type: "currency" },
			{ key: "reference_name", label: "Reference" },
		];
		$("#stock-ledger-table").html(render_table(cols, data));
	});
}

function render_stock_adjustment() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Stock Adjustments</span>
				<button class="td-btn td-btn-success" id="btn-add-adj">+ Add Adjustment</button>
			</div>
			<div id="stock-adj-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-adj").on("click", open_stock_adjustment_modal);
	call_api("get_stock_adjustments", {}, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "item", label: "Item" },
			{ key: "adjustment_type", label: "Type" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "reason", label: "Reason" },
		];
		$("#stock-adj-table").html(render_table(cols, data));
	});
}

function open_stock_adjustment_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Item *", item_select_input("adj_item", ""))}
			${field_row("Adjustment Type", select_input("adj_type", ["Increase", "Decrease"], "Increase"))}
			${field_row("Quantity *", num_input("adj_qty", "Quantity", "", true))}
			${field_row("Reason", text_input("adj_reason", "Reason", ""))}
			${field_row("Date", date_input("adj_date"))}
		</div>
	`;
	const modal = open_modal("Stock Adjustment", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-adj">Save</button>
	`);
	load_item_options("#adj_item");
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-adj").on("click", function () {
		const data = {
			item: $("#adj_item").val(),
			adjustment_type: $("#adj_type").val(),
			qty: $("#adj_qty").val(),
			reason: $("#adj_reason").val(),
			posting_date: $("#adj_date").val(),
		};
		call_api("create_stock_adjustment", { data: data }, function (res) {
			frappe.show_alert({ message: "Adjustment saved!", indicator: "green" });
			modal.remove();
			render_stock_adjustment();
		});
	});
}

// ─────────────────────────────────────────────────────────────
// 3. PURCHASE MODULE
// ─────────────────────────────────────────────────────────────

var _pur_subtab = "purchase_orders";

function render_purchase_tab() {
	const subtabs = [
		{ id: "purchase_orders", label: "Purchase Orders" },
		{ id: "grn", label: "GRN" },
		{ id: "purchase_return", label: "Purchase Return" },
		{ id: "supplier_ledger", label: "Supplier Ledger" },
		{ id: "pending_payments", label: "Pending Payments" },
	];
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Purchase Module</h2>
			${render_subtabs(subtabs, _pur_subtab)}
			<div id="pur-subtab-content"></div>
		</div>
	`);
	$("#td-content").on("click", ".td-subtab-btn", function () {
		_pur_subtab = $(this).data("subtab");
		$(".td-subtab-btn").removeClass("active");
		$(this).addClass("active");
		render_pur_subtab(_pur_subtab);
	});
	render_pur_subtab(_pur_subtab);
}

function render_pur_subtab(sub) {
	const fns = {
		purchase_orders: render_purchase_orders,
		grn: render_grn_list,
		purchase_return: render_purchase_return_list,
		supplier_ledger: render_supplier_ledger_tab,
		pending_payments: render_pending_payments,
	};
	if (fns[sub]) fns[sub]();
}

function open_item_modal(existing, item_name) {
	const d = existing || {};
	const is_edit = !!item_name;
	const body = `
		<div class="td-form-grid">
			${field_row("Item Code *", text_input("itm_code", "Item Code", d.item_code, true))}
			${field_row("Item Name *", text_input("itm_name", "Item Name", d.item_name, true))}
			${field_row("Item Group", select_input("itm_group", ["Grey Fabric", "Finished Fabric", "Dyed Fabric", "Yarn", "Chemical", "Other"], d.item_group || "Grey Fabric"))}
			${field_row("Fabric Type", select_input("itm_type", ["Knit", "Woven", "Non-Woven", "Other"], d.fabric_type || "Knit"))}
			${field_row("GSM", num_input("itm_gsm", "GSM", d.gsm))}
			${field_row("Width (inches)", num_input("itm_width", "Width", d.width))}
			${field_row("Color", text_input("itm_color", "Color", d.color))}
			${field_row("Design / Pattern", text_input("itm_design", "Design", d.design))}
			${field_row("Default Unit", select_input("itm_unit", ["Meters", "Yards", "Kg", "Pcs"], d.unit || "Meters"))}
			${field_row("Reorder Level", num_input("itm_reorder", "Reorder Level", d.reorder_level || 0))}
			${field_row("Is Active", `<select class="td-input" id="itm_active"><option value="1" ${d.is_active === 0 ? "" : "selected"}>Yes</option><option value="0" ${d.is_active === 0 ? "selected" : ""}>No</option></select>`)}
		</div>
	`;
	const modal = open_modal(is_edit ? "Edit Item" : "Create Item", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-item">${is_edit ? "Update Item" : "Save Item"}</button>
	`);

	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-item").on("click", function () {
		const data = {
			item_code: $("#itm_code").val(),
			item_name: $("#itm_name").val(),
			item_group: $("#itm_group").val(),
			fabric_type: $("#itm_type").val(),
			gsm: $("#itm_gsm").val(),
			width: $("#itm_width").val(),
			color: $("#itm_color").val(),
			design: $("#itm_design").val(),
			unit: $("#itm_unit").val(),
			reorder_level: $("#itm_reorder").val(),
			is_active: parseInt($("#itm_active").val() || "1", 10),
		};

		if (!data.item_code || !data.item_name) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Item Code and Item Name are required." });
			return;
		}

		const method = is_edit ? "update_item" : "create_item";
		const args = is_edit ? { name: item_name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: res.message || "Item created!", indicator: "green" });
			window._td_items_cache = null;
			modal.remove();
			if (_inv_subtab === "items_list") {
				load_items_list({});
			}
		});
	});
}

function render_purchase_orders() {
	$("#pur-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Purchase Orders</span>
				<button class="td-btn td-btn-success" id="btn-add-po">+ Create PO</button>
			</div>
			${render_filter_bar([
				{ id: "po_supplier", label: "Supplier", type: "text" },
				{ id: "po_status", label: "Status", type: "select", options: ["Draft", "Submitted", "Received", "Cancelled"] },
				{ id: "po_from", label: "From Date", type: "date" },
				{ id: "po_to", label: "To Date", type: "date" },
			])}
			<div id="po-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-po").on("click", function () { open_purchase_order_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_purchase_orders(get_filter_values(["po_supplier", "po_status", "po_from", "po_to"]));
	});
	load_purchase_orders({});
}

function load_purchase_orders(filters) {
	call_api("get_purchase_orders", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "PO No" },
			{ key: "supplier", label: "Supplier" },
			{ key: "posting_date", label: "Date" },
			{ key: "grand_total", label: "Grand Total", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#po-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_purchase_order('${row.name}')">Edit</button>
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('purchase_order','${row.name}')">Submit</button>` : ""}
				${row.status === "Submitted" ? `<button class="td-btn td-btn-sm td-btn-info" onclick="convert_po_to_grn('${row.name}')">→ GRN</button>` : ""}
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-danger" onclick="cancel_doc('purchase_order','${row.name}')">Cancel</button>` : ""}
			`)
		);
	});
}

function open_purchase_order_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Supplier *", text_input("po_supplier", "Supplier", d.supplier, true))}
			${field_row("Date", date_input("po_date", d.posting_date))}
			${field_row("Expected Delivery", date_input("po_expected", d.expected_date))}
			${field_row("Remarks", textarea_input("po_remarks", d.remarks))}
		</div>
		<h4 style="margin:12px 0 8px">Items</h4>
		<div id="po-items-container">
			<table class="td-table" id="po-items-table">
				<thead><tr><th>Item</th><th>GSM</th><th>Width</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Amount</th><th></th></tr></thead>
				<tbody id="po-items-body">
					${(d.items || [{}]).map((item, idx) => po_item_row(idx, item)).join("")}
				</tbody>
			</table>
			<button class="td-btn td-btn-sm td-btn-primary" id="btn-add-po-item" style="margin-top:6px">+ Add Row</button>
		</div>
		<div class="td-form-grid" style="margin-top:10px">
			${field_row("Tax Amount", num_input("po_tax", "Tax", d.tax_amount))}
			${field_row("Discount", num_input("po_discount", "Discount", d.discount_amount))}
		</div>
	`;
	const modal = open_modal(name ? "Edit Purchase Order" : "Create Purchase Order", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-po">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-add-po-item").on("click", function () {
		const idx = $("#po-items-body tr").length;
		$("#po-items-body").append(po_item_row(idx, {}));
		load_item_options("#po-items-body tr:last .po-item");
		bind_po_item_calc();
	});
	load_item_options("#po-items-body .po-item");
	bind_po_item_calc();
	modal.find("#btn-save-po").on("click", function () {
		const items = [];
		$("#po-items-body tr").each(function () {
			items.push({
				item: $(this).find(".po-item").val(),
				gsm: $(this).find(".po-gsm").val(),
				width: $(this).find(".po-width").val(),
				qty: $(this).find(".po-qty").val(),
				unit: $(this).find(".po-unit").val(),
				rate: $(this).find(".po-rate").val(),
				amount: $(this).find(".po-amount").val(),
			});
		});
		const data = {
			supplier: $("#po_supplier").val(),
			posting_date: $("#po_date").val(),
			expected_date: $("#po_expected").val(),
			tax_amount: $("#po_tax").val(),
			discount_amount: $("#po_discount").val(),
			remarks: $("#po_remarks").val(),
			items: items,
		};
		const method = name ? "update_purchase_order" : "create_purchase_order";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Purchase Order saved!", indicator: "green" });
			modal.remove();
			load_purchase_orders({});
		});
	});
}

function po_item_row(idx, item) {
	return `<tr>
		<td>${item_row_select_input("po-item", item.item || "")}</td>
		<td><input class="td-input po-gsm" type="number" value="${item.gsm || ""}" placeholder="GSM" style="width:60px"></td>
		<td><input class="td-input po-width" type="number" value="${item.width || ""}" placeholder="W" style="width:60px"></td>
		<td><input class="td-input po-qty" type="number" value="${item.qty || ""}" placeholder="Qty" style="width:70px"></td>
		<td><select class="td-input po-unit"><option>Meters</option><option>Yards</option><option>KG</option></select></td>
		<td><input class="td-input po-rate" type="number" value="${item.rate || ""}" placeholder="Rate" style="width:80px"></td>
		<td><input class="td-input po-amount" type="number" value="${item.amount || ""}" placeholder="Amount" style="width:90px" readonly></td>
		<td><button class="td-btn td-btn-sm td-btn-danger po-del-row" type="button">&times;</button></td>
	</tr>`;
}

function bind_po_item_calc() {
	$(document).off("input.po_calc", ".po-qty, .po-rate").on("input.po_calc", ".po-qty, .po-rate", function () {
		const row = $(this).closest("tr");
		const qty = parseFloat(row.find(".po-qty").val()) || 0;
		const rate = parseFloat(row.find(".po-rate").val()) || 0;
		row.find(".po-amount").val((qty * rate).toFixed(2));
	});
	$(document).off("click.po_del", ".po-del-row").on("click.po_del", ".po-del-row", function () {
		$(this).closest("tr").remove();
	});
}

function edit_purchase_order(name) {
	call_api("get_purchase_orders", { filters: { name: name } }, function (data) {
		if (data && data.length) open_purchase_order_modal(name, data[0]);
	});
}

function submit_doc(type, name) {
	frappe.confirm(`Submit ${name}?`, function () {
		const method_map = {
			purchase_order: "submit_purchase_order",
			grn: "submit_grn",
			sales_invoice: "submit_sales_invoice",
			purchase_return: "submit_purchase_return",
			sales_return: "submit_sales_return",
			dyeing_order: "send_dyeing_order",
		};
		call_api(method_map[type], { name: name }, function (res) {
			frappe.show_alert({ message: "Submitted!", indicator: "green" });
			refresh_current_tab();
		});
	});
}

function cancel_doc(type, name) {
	frappe.confirm(`Cancel ${name}?`, function () {
		const method_map = {
			purchase_order: "cancel_purchase_order",
			sales_invoice: "cancel_sales_invoice",
		};
		call_api(method_map[type], { name: name }, function (res) {
			frappe.show_alert({ message: "Cancelled!", indicator: "orange" });
			refresh_current_tab();
		});
	});
}

function convert_po_to_grn(po_name) {
	open_grn_modal(null, null, po_name);
}

function render_grn_list() {
	$("#pur-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Goods Received Notes (GRN)</span>
				<button class="td-btn td-btn-success" id="btn-add-grn">+ Create GRN</button>
			</div>
			<div id="grn-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-grn").on("click", function () { open_grn_modal(); });
	call_api("get_grn_list", {}, function (data) {
		const cols = [
			{ key: "name", label: "GRN No" },
			{ key: "supplier", label: "Supplier" },
			{ key: "posting_date", label: "Date" },
			{ key: "total_amount", label: "Amount", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#grn-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('grn','${row.name}')">Submit</button>` : ""}
			`)
		);
	});
}

function open_grn_modal(name, existing, po_name) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Purchase Order", text_input("grn_po", "PO Reference", po_name || d.purchase_order))}
			${field_row("Supplier *", text_input("grn_supplier", "Supplier", d.supplier, true))}
			${field_row("Date", date_input("grn_date", d.posting_date))}
			${field_row("Warehouse", text_input("grn_warehouse", "Warehouse", d.warehouse || "Main"))}
			${field_row("Remarks", textarea_input("grn_remarks", d.remarks))}
		</div>
		<h4 style="margin:12px 0 8px">Items Received</h4>
		<table class="td-table">
			<thead><tr><th>Item</th><th>Qty Ordered</th><th>Qty Received</th><th>Unit</th><th>Rate</th><th>Amount</th></tr></thead>
			<tbody id="grn-items-body">
				${(d.items || [{}]).map((item) => grn_item_row(item)).join("")}
			</tbody>
		</table>
		<button class="td-btn td-btn-sm td-btn-primary" id="btn-add-grn-item" style="margin-top:6px">+ Add Row</button>
	`;
	const modal = open_modal(name ? "Edit GRN" : "Create GRN", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-grn">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-add-grn-item").on("click", function () {
		$("#grn-items-body").append(grn_item_row({}));
		load_item_options("#grn-items-body tr:last .grn-item");
	});
	load_item_options("#grn-items-body .grn-item");
	modal.find("#btn-save-grn").on("click", function () {
		const items = [];
		$("#grn-items-body tr").each(function () {
			items.push({
				item: $(this).find(".grn-item").val(),
				qty_ordered: $(this).find(".grn-qo").val(),
				qty_received: $(this).find(".grn-qr").val(),
				unit: $(this).find(".grn-unit").val(),
				rate: $(this).find(".grn-rate").val(),
				amount: $(this).find(".grn-amount").val(),
			});
		});
		const data = {
			purchase_order: $("#grn_po").val(),
			supplier: $("#grn_supplier").val(),
			posting_date: $("#grn_date").val(),
			warehouse: $("#grn_warehouse").val(),
			remarks: $("#grn_remarks").val(),
			items: items,
		};
		call_api("create_grn", { data: data }, function (res) {
			frappe.show_alert({ message: "GRN saved!", indicator: "green" });
			modal.remove();
			render_grn_list();
		});
	});
}

function grn_item_row(item) {
	return `<tr>
		<td>${item_row_select_input("grn-item", item.item || "")}</td>
		<td><input class="td-input grn-qo" type="number" value="${item.qty_ordered || ""}" style="width:70px"></td>
		<td><input class="td-input grn-qr" type="number" value="${item.qty_received || ""}" style="width:70px"></td>
		<td><select class="td-input grn-unit"><option>Meters</option><option>Yards</option><option>KG</option></select></td>
		<td><input class="td-input grn-rate" type="number" value="${item.rate || ""}" style="width:80px"></td>
		<td><input class="td-input grn-amount" type="number" value="${item.amount || ""}" style="width:90px" readonly></td>
	</tr>`;
}

function render_purchase_return_list() {
	$("#pur-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Purchase Returns</span>
				<button class="td-btn td-btn-success" id="btn-add-pr">+ Create Return</button>
			</div>
			<div id="pr-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-pr").on("click", open_purchase_return_modal);
	call_api("get_purchase_returns", {}, function (data) {
		const cols = [
			{ key: "name", label: "Return No" },
			{ key: "supplier", label: "Supplier" },
			{ key: "posting_date", label: "Date" },
			{ key: "total_amount", label: "Amount", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#pr-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('purchase_return','${row.name}')">Submit</button>` : ""}
			`)
		);
	});
}

function open_purchase_return_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Supplier *", text_input("pretr_supplier", "Supplier", "", true))}
			${field_row("GRN / Invoice", text_input("pretr_grn", "Original GRN No", ""))}
			${field_row("Item *", item_select_input("pretr_item", ""))}
			${field_row("Quantity *", num_input("pretr_qty", "Quantity", "", true))}
			${field_row("Rate", num_input("pretr_rate", "Rate", ""))}
			${field_row("Reason", text_input("pretr_reason", "Reason", ""))}
			${field_row("Date", date_input("pretr_date"))}
		</div>
	`;
	const modal = open_modal("Purchase Return", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-pretr">Save</button>
	`);
	load_item_options("#pretr_item");
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-pretr").on("click", function () {
		const qty = parseFloat($("#pretr_qty").val()) || 0;
		const rate = parseFloat($("#pretr_rate").val()) || 0;
		const data = {
			supplier: $("#pretr_supplier").val(),
			grn: $("#pretr_grn").val(),
			item: $("#pretr_item").val(),
			total_qty: qty,
			total_amount: qty * rate,
			reason: $("#pretr_reason").val(),
			posting_date: $("#pretr_date").val(),
		};
		call_api("create_purchase_return", { data: data }, function (res) {
			frappe.show_alert({ message: "Purchase Return saved!", indicator: "green" });
			modal.remove();
			render_purchase_return_list();
		});
	});
}

function render_supplier_ledger_tab() {
	$("#pur-subtab-content").html(`
		<div class="td-section">
			<h3>Supplier Ledger</h3>
			${render_filter_bar([
				{ id: "sl_supplier", label: "Supplier", type: "text" },
				{ id: "sl_from", label: "From Date", type: "date" },
				{ id: "sl_to", label: "To Date", type: "date" },
			])}
			<div id="supplier-ledger-table"><div class="td-loading-inline">Select a supplier and search.</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		load_supplier_ledger(get_filter_values(["sl_supplier", "sl_from", "sl_to"]));
	});
}

function load_supplier_ledger(filters) {
	call_api("get_supplier_ledger", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "voucher_type", label: "Voucher Type" },
			{ key: "voucher_no", label: "Voucher No" },
			{ key: "debit", label: "Debit", type: "currency" },
			{ key: "credit", label: "Credit", type: "currency" },
			{ key: "balance", label: "Balance", type: "currency" },
			{ key: "remarks", label: "Remarks" },
		];
		$("#supplier-ledger-table").html(render_table(cols, data));
	});
}

function render_pending_payments() {
	$("#pur-subtab-content").html(`
		<div class="td-section">
			<h3>Pending Supplier Payments</h3>
			${render_filter_bar([
				{ id: "pp_supplier", label: "Supplier", type: "text" },
			])}
			<div id="pending-payments-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		load_pending_payments(get_filter_values(["pp_supplier"]));
	});
	load_pending_payments({});
}

function load_pending_payments(filters) {
	call_api("get_pending_payments", { filters: filters }, function (data) {
		const cols = [
			{ key: "supplier", label: "Supplier" },
			{ key: "voucher_no", label: "Invoice/GRN" },
			{ key: "total_amount", label: "Total", type: "currency" },
			{ key: "paid_amount", label: "Paid", type: "currency" },
			{ key: "pending_amount", label: "Pending", type: "currency" },
			{ key: "aging_days", label: "Aging Days" },
		];
		$("#pending-payments-table").html(render_table(cols, data));
	});
}

// ─────────────────────────────────────────────────────────────
// 4. SALES MODULE
// ─────────────────────────────────────────────────────────────

var _sal_subtab = "sales_invoices";

function render_sales_tab() {
	const subtabs = [
		{ id: "sales_invoices", label: "Sales Invoices" },
		{ id: "sales_return", label: "Sales Return" },
		{ id: "customer_ledger", label: "Customer Ledger" },
		{ id: "outstanding_receivables", label: "Outstanding" },
	];
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Sales Module</h2>
			${render_subtabs(subtabs, _sal_subtab)}
			<div id="sal-subtab-content"></div>
		</div>
	`);
	$("#td-content").on("click", ".td-subtab-btn", function () {
		_sal_subtab = $(this).data("subtab");
		$(".td-subtab-btn").removeClass("active");
		$(this).addClass("active");
		render_sal_subtab(_sal_subtab);
	});
	render_sal_subtab(_sal_subtab);
}

function render_sal_subtab(sub) {
	const fns = {
		sales_invoices: render_sales_invoices,
		sales_return: render_sales_return_list,
		customer_ledger: render_customer_ledger_tab,
		outstanding_receivables: render_outstanding_receivables,
	};
	if (fns[sub]) fns[sub]();
}

function render_sales_invoices() {
	$("#sal-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Sales Invoices</span>
				<button class="td-btn td-btn-success" id="btn-add-si">+ Create Invoice</button>
			</div>
			${render_filter_bar([
				{ id: "si_customer", label: "Customer", type: "text" },
				{ id: "si_status", label: "Status", type: "select", options: ["Draft", "Submitted", "Paid", "Partial", "Unpaid", "Cancelled"] },
				{ id: "si_from", label: "From Date", type: "date" },
			])}
			<div id="si-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-si").on("click", function () { open_sale_invoice_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_sales_invoices(get_filter_values(["si_customer", "si_status", "si_from"]));
	});
	load_sales_invoices({});
}

function load_sales_invoices(filters) {
	call_api("get_sales_invoices", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "Invoice No" },
			{ key: "customer", label: "Customer" },
			{ key: "posting_date", label: "Date" },
			{ key: "grand_total", label: "Grand Total", type: "currency" },
			{ key: "outstanding_amount", label: "Outstanding", type: "currency" },
			{ key: "payment_status", label: "Payment", type: "badge" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#si-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_sales_invoice('${row.name}')">Edit</button>
				<button class="td-btn td-btn-sm td-btn-primary" onclick="print_sales_invoice('${row.name}')">Print</button>
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('sales_invoice','${row.name}')">Submit</button>` : ""}
				${row.payment_status !== "Paid" && row.status === "Submitted" ? `<button class="td-btn td-btn-sm td-btn-info" onclick="open_receive_payment_modal('${row.name}', '${row.customer}', ${row.outstanding_amount})">Receive Payment</button>` : ""}
				${row.payment_status !== "Paid" && row.status === "Submitted" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="mark_invoice_paid('${row.name}')">Mark Paid</button>` : ""}
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-danger" onclick="cancel_doc('sales_invoice','${row.name}')">Cancel</button>` : ""}
			`)
		);
	});
}

function print_sales_invoice(invoice_name) {
	call_api("get_sales_invoice_pdf", { name: invoice_name }, function (res) {
		if (!res || !res.file_url) {
			frappe.msgprint({ title: "Error", indicator: "red", message: "Unable to generate invoice PDF." });
			return;
		}
		window.open(res.file_url, "_blank");
	});
}

function mark_invoice_paid(invoice_name) {
	frappe.confirm(`Mark ${invoice_name} as fully Paid?`, function () {
		call_api("mark_sales_invoice_paid", { name: invoice_name }, function (res) {
			frappe.show_alert({ message: res.message || "Invoice marked as paid.", indicator: "green" });
			load_sales_invoices({});
		});
	});
}

function open_sale_invoice_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Customer *", customer_select_input("si_customer"))}
			${field_row("New Customer (Optional)", text_input("si_new_customer", "Enter if customer not listed", "", false))}
			${field_row("Date", date_input("si_date", d.posting_date))}
			${field_row("Due Date", date_input("si_due", d.due_date))}
			${field_row("Remarks", textarea_input("si_remarks", d.remarks))}
		</div>
		<h4 style="margin:12px 0 8px">Items</h4>
		<table class="td-table">
			<thead><tr><th>Item</th><th>GSM</th><th>Width</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Amount</th><th></th></tr></thead>
			<tbody id="si-items-body">
				${(d.items || [{}]).map((item, idx) => si_item_row(idx, item)).join("")}
			</tbody>
		</table>
		<button class="td-btn td-btn-sm td-btn-primary" id="btn-add-si-item" style="margin-top:6px">+ Add Row</button>
		<div class="td-form-grid" style="margin-top:10px">
			${field_row("Tax Amount", num_input("si_tax", "Tax", d.tax_amount))}
			${field_row("Discount", num_input("si_discount", "Discount", d.discount_amount))}
		</div>
	`;
	const modal = open_modal(name ? "Edit Sales Invoice" : "Create Sales Invoice", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-si">Save</button>
	`);
	load_customer_options("si_customer", d.customer || "");
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-add-si-item").on("click", function () {
		const idx = $("#si-items-body tr").length;
		$("#si-items-body").append(si_item_row(idx, {}));
		load_item_options("#si-items-body tr:last .si-item");
		bind_si_item_calc();
	});
	load_item_options("#si-items-body .si-item");
	bind_si_item_calc();
	modal.find("#btn-save-si").on("click", function () {
		const items = [];
		$("#si-items-body tr").each(function () {
			items.push({
				item: $(this).find(".si-item").val(),
				gsm: $(this).find(".si-gsm").val(),
				width: $(this).find(".si-width").val(),
				qty: $(this).find(".si-qty").val(),
				unit: $(this).find(".si-unit").val(),
				rate: $(this).find(".si-rate").val(),
				amount: $(this).find(".si-amount").val(),
			});
		});
		const data = {
			customer: $("#si_new_customer").val() || $("#si_customer").val(),
			posting_date: $("#si_date").val(),
			due_date: $("#si_due").val(),
			tax_amount: $("#si_tax").val(),
			discount_amount: $("#si_discount").val(),
			remarks: $("#si_remarks").val(),
			items: items,
		};
		if (!data.customer) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Customer is required." });
			return;
		}
		const method = name ? "update_sales_invoice" : "create_sales_invoice";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Sales Invoice saved!", indicator: "green" });
			modal.remove();
			load_sales_invoices({});
		});
	});
}

function si_item_row(idx, item) {
	return `<tr>
		<td>${item_row_select_input("si-item", item.item || "")}</td>
		<td><input class="td-input si-gsm" type="number" value="${item.gsm || ""}" style="width:60px"></td>
		<td><input class="td-input si-width" type="number" value="${item.width || ""}" style="width:60px"></td>
		<td><input class="td-input si-qty" type="number" value="${item.qty || ""}" style="width:70px"></td>
		<td><select class="td-input si-unit"><option>Meters</option><option>Yards</option><option>KG</option></select></td>
		<td><input class="td-input si-rate" type="number" value="${item.rate || ""}" style="width:80px"></td>
		<td><input class="td-input si-amount" type="number" value="${item.amount || ""}" style="width:90px" readonly></td>
		<td><button class="td-btn td-btn-sm td-btn-danger si-del-row" type="button">&times;</button></td>
	</tr>`;
}

function bind_si_item_calc() {
	$(document).off("input.si_calc", ".si-qty, .si-rate").on("input.si_calc", ".si-qty, .si-rate", function () {
		const row = $(this).closest("tr");
		const qty = parseFloat(row.find(".si-qty").val()) || 0;
		const rate = parseFloat(row.find(".si-rate").val()) || 0;
		row.find(".si-amount").val((qty * rate).toFixed(2));
	});
	$(document).off("click.si_del", ".si-del-row").on("click.si_del", ".si-del-row", function () {
		$(this).closest("tr").remove();
	});
}

function edit_sales_invoice(name) {
	call_api("get_sales_invoices", { filters: { name: name } }, function (data) {
		if (data && data.length) open_sale_invoice_modal(name, data[0]);
	});
}

function open_receive_payment_modal(invoice_name, customer, outstanding) {
	const body = `
		<div class="td-form-grid">
			<div class="td-info-row">Invoice: <strong>${invoice_name}</strong> &nbsp;|&nbsp; Outstanding: <strong>Rs. ${fmt_currency(outstanding)}</strong></div>
			${field_row("Customer", `<input class="td-input" value="${customer}" readonly>`)}
			${field_row("Amount *", num_input("pay_amount", "Amount", outstanding, true))}
			${field_row("Paid From", select_input("pay_from", ["Cash", "Bank"], "Cash"))}
			${field_row("Date", date_input("pay_date"))}
			${field_row("Reference", text_input("pay_ref", "Reference No", ""))}
			${field_row("Remarks", textarea_input("pay_remarks"))}
		</div>
	`;
	const modal = open_modal("Receive Customer Payment", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-payment">Save Payment</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-payment").on("click", function () {
		const amount = parseFloat($("#pay_amount").val()) || 0;
		if (amount <= 0) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Amount must be greater than zero." });
			return;
		}
		if (amount > outstanding) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Amount cannot exceed outstanding amount." });
			return;
		}
		const data = {
			sales_invoice: invoice_name,
			customer: customer,
			amount: amount,
			paid_from: $("#pay_from").val(),
			posting_date: $("#pay_date").val(),
			reference_no: $("#pay_ref").val(),
			remarks: $("#pay_remarks").val(),
		};
		call_api("receive_customer_payment", { data: data }, function (res) {
			frappe.show_alert({ message: "Payment received!", indicator: "green" });
			modal.remove();
			load_sales_invoices({});
		});
	});
}

function render_sales_return_list() {
	$("#sal-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Sales Returns</span>
				<button class="td-btn td-btn-success" id="btn-add-sr">+ Create Return</button>
			</div>
			<div id="sr-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-sr").on("click", open_sales_return_modal);
	call_api("get_sales_returns", {}, function (data) {
		const cols = [
			{ key: "name", label: "Return No" },
			{ key: "customer", label: "Customer" },
			{ key: "posting_date", label: "Date" },
			{ key: "total_amount", label: "Amount", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#sr-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('sales_return','${row.name}')">Submit</button>` : ""}
			`)
		);
	});
}

function open_sales_return_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Customer *", text_input("sretr_customer", "Customer", "", true))}
			${field_row("Sales Invoice", text_input("sretr_invoice", "Original Invoice No", ""))}
			${field_row("Item *", item_select_input("sretr_item", ""))}
			${field_row("Quantity *", num_input("sretr_qty", "Quantity", "", true))}
			${field_row("Rate", num_input("sretr_rate", "Rate", ""))}
			${field_row("Reason", text_input("sretr_reason", "Reason", ""))}
			${field_row("Date", date_input("sretr_date"))}
		</div>
	`;
	const modal = open_modal("Sales Return", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-sretr">Save</button>
	`);
	load_item_options("#sretr_item");
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-sretr").on("click", function () {
		const qty = parseFloat($("#sretr_qty").val()) || 0;
		const rate = parseFloat($("#sretr_rate").val()) || 0;
		const data = {
			customer: $("#sretr_customer").val(),
			sales_invoice: $("#sretr_invoice").val(),
			item: $("#sretr_item").val(),
			total_qty: qty,
			total_amount: qty * rate,
			reason: $("#sretr_reason").val(),
			posting_date: $("#sretr_date").val(),
		};
		call_api("create_sales_return", { data: data }, function (res) {
			frappe.show_alert({ message: "Sales Return saved!", indicator: "green" });
			modal.remove();
			render_sales_return_list();
		});
	});
}

function render_customer_ledger_tab() {
	$("#sal-subtab-content").html(`
		<div class="td-section">
			<h3>Customer Ledger</h3>
			${render_filter_bar([
				{ id: "cl_customer", label: "Customer", type: "text" },
				{ id: "cl_from", label: "From Date", type: "date" },
				{ id: "cl_to", label: "To Date", type: "date" },
			])}
			<div id="customer-ledger-table"><div class="td-loading-inline">Select a customer and search.</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		load_customer_ledger(get_filter_values(["cl_customer", "cl_from", "cl_to"]));
	});
}

function load_customer_ledger(filters) {
	call_api("get_customer_ledger", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "voucher_type", label: "Voucher Type" },
			{ key: "voucher_no", label: "Voucher No" },
			{ key: "debit", label: "Debit", type: "currency" },
			{ key: "credit", label: "Credit", type: "currency" },
			{ key: "balance", label: "Balance", type: "currency" },
			{ key: "remarks", label: "Remarks" },
		];
		$("#customer-ledger-table").html(render_table(cols, data));
	});
}

function render_outstanding_receivables() {
	$("#sal-subtab-content").html(`
		<div class="td-section">
			<h3>Outstanding Receivables</h3>
			${render_filter_bar([
				{ id: "or_customer", label: "Customer", type: "text" },
			])}
			<div id="outstanding-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		load_outstanding_receivables(get_filter_values(["or_customer"]));
	});
	load_outstanding_receivables({});
}

function load_outstanding_receivables(filters) {
	call_api("get_outstanding_receivables", { filters: filters }, function (data) {
		const cols = [
			{ key: "customer", label: "Customer" },
			{ key: "name", label: "Invoice No" },
			{ key: "posting_date", label: "Invoice Date" },
			{ key: "due_date", label: "Due Date" },
			{ key: "grand_total", label: "Total", type: "currency" },
			{ key: "outstanding_amount", label: "Outstanding", type: "currency" },
			{ key: "aging_days", label: "Aging Days" },
			{ key: "payment_status", label: "Status", type: "badge" },
		];
		$("#outstanding-table").html(render_table(cols, data));
	});
}

// ─────────────────────────────────────────────────────────────
// 5. STOCK ALERTS TAB
// ─────────────────────────────────────────────────────────────

function render_stock_alerts_tab() {
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Stock Alerts</h2>
			<div class="td-row">
				<div class="td-col-12">
					<div class="td-card-panel">
						<h3>&#9888; Low Stock Items (Below Reorder Level)</h3>
						<div id="low-stock-alert-table"><div class="td-loading-inline">Loading...</div></div>
					</div>
				</div>
			</div>
			<div class="td-row" style="margin-top:16px">
				<div class="td-col-6">
					<div class="td-card-panel">
						<h3>Dead Stock</h3>
						<div class="td-filter-bar">
							<input type="number" class="td-filter" id="filter_dead_days" placeholder="Days (e.g. 60)" value="60">
							<button class="td-btn td-btn-primary" id="btn-dead-stock">Search</button>
						</div>
						<div id="dead-stock-table"><div class="td-loading-inline">Loading...</div></div>
					</div>
				</div>
				<div class="td-col-6">
					<div class="td-card-panel">
						<h3>Fast Moving Items</h3>
						<div id="fast-moving-table"><div class="td-loading-inline">Loading...</div></div>
					</div>
				</div>
			</div>
		</div>
	`);
	call_api("get_low_stock_alerts", {}, function (data) {
		const cols = [
			{ key: "item_name", label: "Item" },
			{ key: "current_stock", label: "Current Stock", type: "qty" },
			{ key: "reorder_level", label: "Reorder Level", type: "qty" },
			{ key: "shortage_qty", label: "Shortage", type: "qty" },
			{ key: "warehouse", label: "Warehouse" },
			{ key: "supplier", label: "Supplier" },
		];
		$("#low-stock-alert-table").html(render_table(cols, data));
	});
	call_api("get_dead_stock_alerts", { days: 60 }, function (data) {
		const cols = [
			{ key: "item_name", label: "Item" },
			{ key: "last_movement_date", label: "Last Movement" },
			{ key: "current_stock", label: "Stock", type: "qty" },
			{ key: "value", label: "Value", type: "currency" },
			{ key: "days_since_movement", label: "Days Idle" },
		];
		$("#dead-stock-table").html(render_table(cols, data));
	});
	call_api("get_fast_moving_items", {}, function (data) {
		const cols = [
			{ key: "item_name", label: "Item" },
			{ key: "total_sold", label: "Total Sold", type: "qty" },
			{ key: "current_stock", label: "Current Stock", type: "qty" },
		];
		$("#fast-moving-table").html(render_table(cols, data));
	});
	$("#btn-dead-stock").on("click", function () {
		const days = parseInt($("#filter_dead_days").val()) || 60;
		call_api("get_dead_stock_alerts", { days: days }, function (data) {
			const cols = [
				{ key: "item_name", label: "Item" },
				{ key: "last_movement_date", label: "Last Movement" },
				{ key: "current_stock", label: "Stock", type: "qty" },
				{ key: "days_since_movement", label: "Days Idle" },
			];
			$("#dead-stock-table").html(render_table(cols, data));
		});
	});
}

// ─────────────────────────────────────────────────────────────
// 6. ACCOUNTS MODULE
// ─────────────────────────────────────────────────────────────

var _acc_subtab = "cash_book";

function render_accounts_tab() {
	const subtabs = [
		{ id: "cash_book", label: "Cash Book" },
		{ id: "bank_book", label: "Bank Book" },
		{ id: "expenses", label: "Expenses" },
		{ id: "payment_entry", label: "Payment Entry" },
	];
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Accounts Module</h2>
			${render_subtabs(subtabs, _acc_subtab)}
			<div id="acc-subtab-content"></div>
		</div>
	`);
	$("#td-content").on("click", ".td-subtab-btn", function () {
		_acc_subtab = $(this).data("subtab");
		$(".td-subtab-btn").removeClass("active");
		$(this).addClass("active");
		render_acc_subtab(_acc_subtab);
	});
	render_acc_subtab(_acc_subtab);
}

function render_acc_subtab(sub) {
	const fns = {
		cash_book: render_cash_book,
		bank_book: render_bank_book,
		expenses: render_expenses,
		payment_entry: render_payment_entries,
	};
	if (fns[sub]) fns[sub]();
}

function render_cash_book() {
	$("#acc-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Cash Book</span>
				<div>
					<button class="td-btn td-btn-success" id="btn-cash-in">+ Cash In</button>
					<button class="td-btn td-btn-danger" id="btn-cash-out" style="margin-left:6px">+ Cash Out</button>
				</div>
			</div>
			${render_filter_bar([
				{ id: "cb_from", label: "From Date", type: "date" },
				{ id: "cb_to", label: "To Date", type: "date" },
			])}
			<div id="cash-summary" class="td-cards-grid" style="margin-bottom:10px"></div>
			<div id="cash-book-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-cash-in").on("click", function () { open_cash_in_modal(); });
	$("#btn-cash-out").on("click", function () { open_cash_out_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_cash_book(get_filter_values(["cb_from", "cb_to"]));
	});
	load_cash_book({});
}

function load_cash_book(filters) {
	call_api("get_cash_book", { filters: filters }, function (data) {
		const summary = data.summary || {};
		const cards = [
			{ label: "Opening Cash", value: "Rs. " + fmt_currency(summary.opening) },
			{ label: "Cash In", value: "Rs. " + fmt_currency(summary.total_in), color: "td-card-green" },
			{ label: "Cash Out", value: "Rs. " + fmt_currency(summary.total_out), color: "td-card-red" },
			{ label: "Closing Cash", value: "Rs. " + fmt_currency(summary.closing), color: "td-card-blue" },
		];
		$("#cash-summary").html(cards.map((c) => `
			<div class="td-card ${c.color || ''}">
				<div class="td-card-label">${c.label}</div>
				<div class="td-card-value">${c.value}</div>
			</div>`).join(""));
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "entry_type", label: "Type" },
			{ key: "party", label: "Party" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "reference_no", label: "Reference" },
			{ key: "remarks", label: "Remarks" },
		];
		$("#cash-book-table").html(render_table(cols, data.entries || []));
	});
}

function open_cash_in_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Amount *", num_input("ci_amount", "Amount", "", true))}
			${field_row("Party Type", select_input("ci_party_type", ["Customer", "Other", "Employee", "Supplier"], "Customer"))}
			${field_row("Party", text_input("ci_party", "Party Name", ""))}
			${field_row("Account", text_input("ci_account", "Account", "Cash"))}
			${field_row("Date", date_input("ci_date"))}
			${field_row("Reference", text_input("ci_ref", "Reference No", ""))}
			${field_row("Remarks", textarea_input("ci_remarks"))}
		</div>
	`;
	const modal = open_modal("Cash In", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-ci">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-ci").on("click", function () {
		const data = {
			entry_type: "Cash In",
			amount: $("#ci_amount").val(),
			party_type: $("#ci_party_type").val(),
			party: $("#ci_party").val(),
			account: $("#ci_account").val(),
			posting_date: $("#ci_date").val(),
			reference_no: $("#ci_ref").val(),
			remarks: $("#ci_remarks").val(),
		};
		call_api("create_cash_entry", { data: data }, function (res) {
			frappe.show_alert({ message: "Cash In saved!", indicator: "green" });
			modal.remove();
			load_cash_book({});
		});
	});
}

function open_cash_out_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Amount *", num_input("co_amount", "Amount", "", true))}
			${field_row("Party Type", select_input("co_party_type", ["Supplier", "Employee", "Other", "Customer"], "Supplier"))}
			${field_row("Party", text_input("co_party", "Party Name", ""))}
			${field_row("Date", date_input("co_date"))}
			${field_row("Reference", text_input("co_ref", "Reference No", ""))}
			${field_row("Remarks", textarea_input("co_remarks"))}
		</div>
	`;
	const modal = open_modal("Cash Out", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-danger" id="btn-save-co">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-co").on("click", function () {
		const data = {
			entry_type: "Cash Out",
			amount: $("#co_amount").val(),
			party_type: $("#co_party_type").val(),
			party: $("#co_party").val(),
			posting_date: $("#co_date").val(),
			reference_no: $("#co_ref").val(),
			remarks: $("#co_remarks").val(),
		};
		call_api("create_cash_entry", { data: data }, function (res) {
			frappe.show_alert({ message: "Cash Out saved!", indicator: "green" });
			modal.remove();
			load_cash_book({});
		});
	});
}

function render_bank_book() {
	$("#acc-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Bank Book</span>
				<div>
					<button class="td-btn td-btn-success" id="btn-bank-deposit">+ Deposit</button>
					<button class="td-btn td-btn-danger" id="btn-bank-withdrawal" style="margin-left:6px">+ Withdrawal</button>
				</div>
			</div>
			${render_filter_bar([
				{ id: "bb_from", label: "From Date", type: "date" },
				{ id: "bb_to", label: "To Date", type: "date" },
			])}
			<div id="bank-summary" class="td-cards-grid" style="margin-bottom:10px"></div>
			<div id="bank-book-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-bank-deposit").on("click", function () { open_bank_entry_modal("Deposit"); });
	$("#btn-bank-withdrawal").on("click", function () { open_bank_entry_modal("Withdrawal"); });
	$("#btn-apply-filter").on("click", function () {
		load_bank_book(get_filter_values(["bb_from", "bb_to"]));
	});
	load_bank_book({});
}

function load_bank_book(filters) {
	call_api("get_bank_book", { filters: filters }, function (data) {
		const summary = data.summary || {};
		const cards = [
			{ label: "Opening Balance", value: "Rs. " + fmt_currency(summary.opening) },
			{ label: "Deposits", value: "Rs. " + fmt_currency(summary.total_in), color: "td-card-green" },
			{ label: "Withdrawals", value: "Rs. " + fmt_currency(summary.total_out), color: "td-card-red" },
			{ label: "Closing Balance", value: "Rs. " + fmt_currency(summary.closing), color: "td-card-blue" },
		];
		$("#bank-summary").html(cards.map((c) => `
			<div class="td-card ${c.color || ''}">
				<div class="td-card-label">${c.label}</div>
				<div class="td-card-value">${c.value}</div>
			</div>`).join(""));
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "entry_type", label: "Type" },
			{ key: "bank_account", label: "Bank Account" },
			{ key: "party", label: "Party" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "reference_no", label: "Reference" },
		];
		$("#bank-book-table").html(render_table(cols, data.entries || []));
	});
}

function open_bank_entry_modal(entry_type) {
	const body = `
		<div class="td-form-grid">
			${field_row("Bank Account *", text_input("be_bank", "Bank Account", "", true))}
			${field_row("Amount *", num_input("be_amount", "Amount", "", true))}
			${field_row("Party", text_input("be_party", "Party Name", ""))}
			${field_row("Date", date_input("be_date"))}
			${field_row("Reference No", text_input("be_ref", "Reference No", ""))}
			${field_row("Remarks", textarea_input("be_remarks"))}
		</div>
	`;
	const modal = open_modal(`Bank ${entry_type}`, body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-be">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-be").on("click", function () {
		const data = {
			entry_type: entry_type,
			bank_account: $("#be_bank").val(),
			amount: $("#be_amount").val(),
			party: $("#be_party").val(),
			posting_date: $("#be_date").val(),
			reference_no: $("#be_ref").val(),
			remarks: $("#be_remarks").val(),
		};
		call_api("create_bank_entry", { data: data }, function (res) {
			frappe.show_alert({ message: "Bank entry saved!", indicator: "green" });
			modal.remove();
			load_bank_book({});
		});
	});
}

function render_expenses() {
	$("#acc-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Expenses</span>
				<button class="td-btn td-btn-success" id="btn-add-expense">+ Add Expense</button>
			</div>
			${render_filter_bar([
				{ id: "exp_category", label: "Category", type: "select", options: ["Electricity", "Rent", "Salaries", "Fuel", "Internet", "Office Expense", "Transport", "Other"] },
				{ id: "exp_from", label: "From Date", type: "date" },
				{ id: "exp_to", label: "To Date", type: "date" },
			])}
			<div id="expense-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-expense").on("click", function () { open_expense_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_expenses(get_filter_values(["exp_category", "exp_from", "exp_to"]));
	});
	load_expenses({});
}

function load_expenses(filters) {
	call_api("get_expenses", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "expense_category", label: "Category" },
			{ key: "paid_from", label: "Paid From" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "vendor_or_person", label: "Vendor / Person" },
			{ key: "remarks", label: "Remarks" },
		];
		$("#expense-table").html(render_table(cols, data));
	});
}

function open_expense_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Category *", select_input("exp_cat", ["Electricity", "Rent", "Salaries", "Fuel", "Internet", "Office Expense", "Transport", "Other"], "Other"))}
			${field_row("Amount *", num_input("exp_amount", "Amount", "", true))}
			${field_row("Paid From", select_input("exp_paid_from", ["Cash", "Bank"], "Cash"))}
			${field_row("Vendor / Person", text_input("exp_vendor", "Vendor or Person", ""))}
			${field_row("Reference No", text_input("exp_ref", "Reference No", ""))}
			${field_row("Date", date_input("exp_date"))}
			${field_row("Remarks", textarea_input("exp_remarks"))}
		</div>
	`;
	const modal = open_modal("Add Expense", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-expense">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-expense").on("click", function () {
		const data = {
			expense_category: $("#exp_cat").val(),
			amount: $("#exp_amount").val(),
			paid_from: $("#exp_paid_from").val(),
			vendor_or_person: $("#exp_vendor").val(),
			reference_no: $("#exp_ref").val(),
			posting_date: $("#exp_date").val(),
			remarks: $("#exp_remarks").val(),
		};
		call_api("create_expense", { data: data }, function (res) {
			frappe.show_alert({ message: "Expense saved!", indicator: "green" });
			modal.remove();
			load_expenses({});
		});
	});
}

function render_payment_entries() {
	$("#acc-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Payment Entries</span>
				<button class="td-btn td-btn-success" id="btn-add-pe">+ Add Payment</button>
			</div>
			<div id="pe-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-pe").on("click", open_payment_entry_modal);
	call_api("get_payment_entries", {}, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "payment_type", label: "Type" },
			{ key: "party_type", label: "Party Type" },
			{ key: "party", label: "Party" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "paid_from", label: "Paid From" },
			{ key: "reference_no", label: "Reference" },
		];
		$("#pe-table").html(render_table(cols, data));
	});
}

function open_payment_entry_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Payment Type", select_input("pe_type", ["Customer Receipt", "Supplier Payment", "Expense Payment", "Salary Payment", "Other"], "Customer Receipt"))}
			${field_row("Party Type", select_input("pe_party_type", ["Customer", "Supplier", "Employee", "Other"], "Customer"))}
			${field_row("Party", text_input("pe_party", "Party Name", ""))}
			${field_row("Amount *", num_input("pe_amount", "Amount", "", true))}
			${field_row("Paid From", text_input("pe_paid_from", "Paid From (Cash/Bank)", "Cash"))}
			${field_row("Paid To", text_input("pe_paid_to", "Paid To", ""))}
			${field_row("Date", date_input("pe_date"))}
			${field_row("Reference", text_input("pe_ref", "Reference No", ""))}
			${field_row("Remarks", textarea_input("pe_remarks"))}
		</div>
	`;
	const modal = open_modal("Add Payment Entry", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-pe">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-pe").on("click", function () {
		const data = {
			payment_type: $("#pe_type").val(),
			party_type: $("#pe_party_type").val(),
			party: $("#pe_party").val(),
			amount: $("#pe_amount").val(),
			paid_from: $("#pe_paid_from").val(),
			paid_to: $("#pe_paid_to").val(),
			posting_date: $("#pe_date").val(),
			reference_no: $("#pe_ref").val(),
			remarks: $("#pe_remarks").val(),
		};
		call_api("create_payment_entry", { data: data }, function (res) {
			frappe.show_alert({ message: "Payment entry saved!", indicator: "green" });
			modal.remove();
			render_payment_entries();
		});
	});
}

// ─────────────────────────────────────────────────────────────
// 7. FINANCIAL REPORTS TAB
// ─────────────────────────────────────────────────────────────

function render_financial_reports_tab() {
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Financial Reports</h2>
			<div class="td-filter-bar">
				<input type="date" class="td-filter" id="fr_from" title="From Date">
				<input type="date" class="td-filter" id="fr_to" title="To Date">
				<button class="td-btn td-btn-primary" id="btn-load-pl">Profit &amp; Loss</button>
				<button class="td-btn td-btn-info" id="btn-load-bs" style="margin-left:6px">Balance Sheet</button>
				<button class="td-btn td-btn-warning" id="btn-load-cf" style="margin-left:6px">Cash Flow</button>
			</div>
			<div id="financial-report-content" class="td-card-panel" style="margin-top:16px">
				<div class="td-empty">Select a report to view.</div>
			</div>
		</div>
	`);

	const today = frappe.datetime.nowdate();
	const year_start = today.substring(0, 4) + "-01-01";
	$("#fr_from").val(year_start);
	$("#fr_to").val(today);

	$("#btn-load-pl").on("click", function () {
		load_pl_report({ from_date: $("#fr_from").val(), to_date: $("#fr_to").val() });
	});
	$("#btn-load-bs").on("click", function () {
		load_bs_report({ from_date: $("#fr_from").val(), to_date: $("#fr_to").val() });
	});
	$("#btn-load-cf").on("click", function () {
		load_cf_report({ from_date: $("#fr_from").val(), to_date: $("#fr_to").val() });
	});

	// Load P&L by default
	load_pl_report({ from_date: year_start, to_date: today });
}

function load_pl_report(filters) {
	call_api("get_profit_loss_report", { filters: filters }, function (data) {
		const d = data || {};
		$("#financial-report-content").html(`
			<h3>Profit &amp; Loss Statement</h3>
			<p class="td-report-subtitle">From ${filters.from_date || ""} to ${filters.to_date || ""}</p>
			<table class="td-table td-report-table">
				<tbody>
					<tr class="td-report-section"><td colspan="2"><strong>Sales</strong></td></tr>
					<tr><td>Total Sales</td><td class="td-amount">Rs. ${fmt_currency(d.total_sales)}</td></tr>
					<tr><td>Sales Returns</td><td class="td-amount td-neg">- Rs. ${fmt_currency(d.sales_returns)}</td></tr>
					<tr class="td-report-total"><td><strong>Net Sales</strong></td><td class="td-amount"><strong>Rs. ${fmt_currency(d.net_sales)}</strong></td></tr>
					<tr class="td-report-section"><td colspan="2"><strong>Cost of Goods</strong></td></tr>
					<tr><td>Total Purchases</td><td class="td-amount">Rs. ${fmt_currency(d.total_purchases)}</td></tr>
					<tr><td>Purchase Returns</td><td class="td-amount td-neg">- Rs. ${fmt_currency(d.purchase_returns)}</td></tr>
					<tr class="td-report-total"><td><strong>Gross Profit</strong></td><td class="td-amount"><strong>Rs. ${fmt_currency(d.gross_profit)}</strong></td></tr>
					<tr class="td-report-section"><td colspan="2"><strong>Expenses</strong></td></tr>
					<tr><td>Total Expenses</td><td class="td-amount td-neg">- Rs. ${fmt_currency(d.total_expenses)}</td></tr>
					<tr class="td-report-total ${(d.net_profit || 0) >= 0 ? 'td-profit' : 'td-loss'}">
						<td><strong>Net ${(d.net_profit || 0) >= 0 ? "Profit" : "Loss"}</strong></td>
						<td class="td-amount"><strong>Rs. ${fmt_currency(Math.abs(d.net_profit))}</strong></td>
					</tr>
				</tbody>
			</table>
			<button class="td-btn td-btn-primary" onclick="print_section('financial-report-content')" style="margin-top:10px">Print</button>
		`);
	});
}

function load_bs_report(filters) {
	call_api("get_balance_sheet_report", { filters: filters }, function (data) {
		const d = data || {};
		const assets = d.assets || {};
		const liabilities = d.liabilities || {};
		const equity = d.equity || {};
		$("#financial-report-content").html(`
			<h3>Balance Sheet</h3>
			<p class="td-report-subtitle">As of ${filters.to_date || ""}</p>
			<div class="td-row">
				<div class="td-col-6">
					<table class="td-table td-report-table">
						<thead><tr><th colspan="2">Assets</th></tr></thead>
						<tbody>
							<tr><td>Cash</td><td class="td-amount">Rs. ${fmt_currency(assets.cash)}</td></tr>
							<tr><td>Bank</td><td class="td-amount">Rs. ${fmt_currency(assets.bank)}</td></tr>
							<tr><td>Inventory Value</td><td class="td-amount">Rs. ${fmt_currency(assets.inventory)}</td></tr>
							<tr><td>Receivables</td><td class="td-amount">Rs. ${fmt_currency(assets.receivables)}</td></tr>
							<tr class="td-report-total"><td><strong>Total Assets</strong></td><td class="td-amount"><strong>Rs. ${fmt_currency(assets.total)}</strong></td></tr>
						</tbody>
					</table>
				</div>
				<div class="td-col-6">
					<table class="td-table td-report-table">
						<thead><tr><th colspan="2">Liabilities &amp; Equity</th></tr></thead>
						<tbody>
							<tr><td>Payables</td><td class="td-amount">Rs. ${fmt_currency(liabilities.payables)}</td></tr>
							<tr class="td-report-total"><td><strong>Total Liabilities</strong></td><td class="td-amount"><strong>Rs. ${fmt_currency(liabilities.total)}</strong></td></tr>
							<tr><td>Opening Capital</td><td class="td-amount">Rs. ${fmt_currency(equity.opening_capital)}</td></tr>
							<tr><td>Current Profit/Loss</td><td class="td-amount">Rs. ${fmt_currency(equity.current_profit)}</td></tr>
							<tr class="td-report-total"><td><strong>Total Equity</strong></td><td class="td-amount"><strong>Rs. ${fmt_currency(equity.total)}</strong></td></tr>
						</tbody>
					</table>
				</div>
			</div>
			<button class="td-btn td-btn-primary" onclick="print_section('financial-report-content')" style="margin-top:10px">Print</button>
		`);
	});
}

function load_cf_report(filters) {
	call_api("get_cash_flow_report", { filters: filters }, function (data) {
		const d = data || {};
		$("#financial-report-content").html(`
			<h3>Cash Flow Statement</h3>
			<p class="td-report-subtitle">From ${filters.from_date || ""} to ${filters.to_date || ""}</p>
			<table class="td-table td-report-table">
				<tbody>
					<tr><td>Opening Cash &amp; Bank</td><td class="td-amount">Rs. ${fmt_currency(d.opening_balance)}</td></tr>
					<tr class="td-report-section"><td colspan="2"><strong>Inflows</strong></td></tr>
					<tr><td>Cash Received from Customers</td><td class="td-amount">Rs. ${fmt_currency(d.customer_receipts)}</td></tr>
					<tr><td>Cash In (Other)</td><td class="td-amount">Rs. ${fmt_currency(d.other_in)}</td></tr>
					<tr class="td-report-total"><td><strong>Total Inflows</strong></td><td class="td-amount"><strong>Rs. ${fmt_currency(d.total_inflow)}</strong></td></tr>
					<tr class="td-report-section"><td colspan="2"><strong>Outflows</strong></td></tr>
					<tr><td>Payments to Suppliers</td><td class="td-amount td-neg">- Rs. ${fmt_currency(d.supplier_payments)}</td></tr>
					<tr><td>Expenses</td><td class="td-amount td-neg">- Rs. ${fmt_currency(d.expenses)}</td></tr>
					<tr><td>Cash Out (Other)</td><td class="td-amount td-neg">- Rs. ${fmt_currency(d.other_out)}</td></tr>
					<tr class="td-report-total"><td><strong>Total Outflows</strong></td><td class="td-amount td-neg"><strong>- Rs. ${fmt_currency(d.total_outflow)}</strong></td></tr>
					<tr class="td-report-total td-profit"><td><strong>Closing Cash &amp; Bank</strong></td><td class="td-amount"><strong>Rs. ${fmt_currency(d.closing_balance)}</strong></td></tr>
				</tbody>
			</table>
			<button class="td-btn td-btn-primary" onclick="print_section('financial-report-content')" style="margin-top:10px">Print</button>
		`);
	});
}

function print_section(id) {
	const content = document.getElementById(id).innerHTML;
	const win = window.open("", "_blank");
	win.document.write(`<html><head><title>Print</title>
		<style>
			body { font-family: Arial, sans-serif; padding: 20px; }
			table { width: 100%; border-collapse: collapse; }
			th, td { border: 1px solid #ccc; padding: 6px 10px; }
			.td-report-total td { font-weight: bold; background: #f5f5f5; }
			.td-profit td { color: green; }
			.td-loss td { color: red; }
			.td-neg { color: red; }
			.td-amount { text-align: right; }
		</style>
	</head><body>${content}</body></html>`);
	win.document.close();
	win.print();
}

// ─────────────────────────────────────────────────────────────
// 8. CUSTOMER MANAGEMENT TAB
// ─────────────────────────────────────────────────────────────

function render_customers_tab() {
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Customer Management</h2>
			<div class="td-section">
				<div class="td-section-header">
					<span>Customers</span>
					<button class="td-btn td-btn-success" id="btn-add-customer">+ Add Customer</button>
				</div>
				${render_filter_bar([
					{ id: "cust_search", label: "Search by name / phone", type: "text" },
					{ id: "cust_status", label: "Status", type: "select", options: ["Active", "Inactive"] },
				])}
				<div id="customers-table"><div class="td-loading-inline">Loading...</div></div>
			</div>
		</div>
	`);
	$("#btn-add-customer").on("click", function () { open_customer_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_customers(get_filter_values(["cust_search", "cust_status"]));
	});
	load_customers({});
}

function load_customers(filters) {
	call_api("get_customers", { filters: filters }, function (data) {
		const cols = [
			{ key: "customer_name", label: "Name" },
			{ key: "mobile", label: "Mobile" },
			{ key: "email", label: "Email" },
			{ key: "city", label: "City" },
			{ key: "opening_balance", label: "Opening Balance", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#customers-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_customer('${row.name}')">Edit</button>
				<button class="td-btn td-btn-sm td-btn-info" onclick="view_customer_profile('${row.name}')">View</button>
				<button class="td-btn td-btn-sm td-btn-danger" onclick="delete_record('Textile Customer','${row.name}', load_customers, {})">Delete</button>
			`)
		);
	});
}

function open_customer_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Customer Name *", text_input("c_name", "Customer Name", d.customer_name, true))}
			${field_row("Mobile", text_input("c_mobile", "Mobile", d.mobile))}
			${field_row("Phone", text_input("c_phone", "Phone", d.phone))}
			${field_row("Email", text_input("c_email", "Email", d.email))}
			${field_row("Address", textarea_input("c_address", d.address))}
			${field_row("City", text_input("c_city", "City", d.city))}
			${field_row("Opening Balance", num_input("c_opening", "Opening Balance", d.opening_balance))}
			${field_row("Credit Limit", num_input("c_credit", "Credit Limit", d.credit_limit))}
			${field_row("Payment Terms", text_input("c_terms", "Payment Terms", d.payment_terms))}
			${field_row("Status", select_input("c_status", ["Active", "Inactive"], d.status || "Active"))}
		</div>
	`;
	const modal = open_modal(name ? "Edit Customer" : "Add Customer", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-customer">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-customer").on("click", function () {
		const data = {
			customer_name: $("#c_name").val(),
			mobile: $("#c_mobile").val(),
			phone: $("#c_phone").val(),
			email: $("#c_email").val(),
			address: $("#c_address").val(),
			city: $("#c_city").val(),
			opening_balance: $("#c_opening").val(),
			credit_limit: $("#c_credit").val(),
			payment_terms: $("#c_terms").val(),
			status: $("#c_status").val(),
		};
		if (!data.customer_name) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Customer Name is required." });
			return;
		}
		const method = name ? "update_customer" : "create_customer";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Customer saved!", indicator: "green" });
			modal.remove();
			load_customers({});
		});
	});
}

function edit_customer(name) {
	call_api("get_customer_profile", { name: name }, function (data) {
		open_customer_modal(name, data);
	});
}

function view_customer_profile(name) {
	call_api("get_customer_profile", { name: name }, function (data) {
		const d = data || {};
		call_api("get_customer_outstanding", { customer: name }, function (outstanding_data) {
			const modal = open_modal(`Customer: ${d.customer_name}`, `
				<div class="td-profile">
					<div class="td-profile-row"><span>Mobile:</span><strong>${d.mobile || "-"}</strong></div>
					<div class="td-profile-row"><span>Email:</span><strong>${d.email || "-"}</strong></div>
					<div class="td-profile-row"><span>City:</span><strong>${d.city || "-"}</strong></div>
					<div class="td-profile-row"><span>Opening Balance:</span><strong>Rs. ${fmt_currency(d.opening_balance)}</strong></div>
					<div class="td-profile-row"><span>Credit Limit:</span><strong>Rs. ${fmt_currency(d.credit_limit)}</strong></div>
					<div class="td-profile-row"><span>Status:</span>${status_badge(d.status)}</div>
					<hr>
					<div class="td-profile-row"><span>Outstanding:</span><strong>Rs. ${fmt_currency((outstanding_data || {}).outstanding)}</strong></div>
				</div>
			`, `<button class="td-btn td-btn-secondary td-modal-close-btn">Close</button>`);
			modal.find(".td-modal-close-btn").on("click", () => modal.remove());
		});
	});
}

// ─────────────────────────────────────────────────────────────
// 9. SUPPLIER MANAGEMENT TAB
// ─────────────────────────────────────────────────────────────

function render_suppliers_tab() {
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Supplier Management</h2>
			<div class="td-section">
				<div class="td-section-header">
					<span>Suppliers</span>
					<button class="td-btn td-btn-success" id="btn-add-supplier">+ Add Supplier</button>
				</div>
				${render_filter_bar([
					{ id: "supp_search", label: "Search by name / phone", type: "text" },
				])}
				<div id="suppliers-table"><div class="td-loading-inline">Loading...</div></div>
			</div>
		</div>
	`);
	$("#btn-add-supplier").on("click", function () { open_supplier_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_suppliers(get_filter_values(["supp_search"]));
	});
	load_suppliers({});
}

function load_suppliers(filters) {
	call_api("get_suppliers", { filters: filters }, function (data) {
		const cols = [
			{ key: "supplier_name", label: "Name" },
			{ key: "mobile", label: "Mobile" },
			{ key: "email", label: "Email" },
			{ key: "city", label: "City" },
			{ key: "opening_balance", label: "Opening Balance", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#suppliers-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_supplier('${row.name}')">Edit</button>
				<button class="td-btn td-btn-sm td-btn-danger" onclick="delete_record('Textile Supplier','${row.name}', load_suppliers, {})">Delete</button>
			`)
		);
	});
}

function open_supplier_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Supplier Name *", text_input("s_name", "Supplier Name", d.supplier_name, true))}
			${field_row("Mobile", text_input("s_mobile", "Mobile", d.mobile))}
			${field_row("Phone", text_input("s_phone", "Phone", d.phone))}
			${field_row("Email", text_input("s_email", "Email", d.email))}
			${field_row("Address", textarea_input("s_address", d.address))}
			${field_row("City", text_input("s_city", "City", d.city))}
			${field_row("Opening Balance", num_input("s_opening", "Opening Balance", d.opening_balance))}
			${field_row("Payment Terms", text_input("s_terms", "Payment Terms", d.payment_terms))}
			${field_row("Status", select_input("s_status", ["Active", "Inactive"], d.status || "Active"))}
		</div>
	`;
	const modal = open_modal(name ? "Edit Supplier" : "Add Supplier", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-supplier">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-supplier").on("click", function () {
		const data = {
			supplier_name: $("#s_name").val(),
			mobile: $("#s_mobile").val(),
			phone: $("#s_phone").val(),
			email: $("#s_email").val(),
			address: $("#s_address").val(),
			city: $("#s_city").val(),
			opening_balance: $("#s_opening").val(),
			payment_terms: $("#s_terms").val(),
			status: $("#s_status").val(),
		};
		if (!data.supplier_name) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Supplier Name is required." });
			return;
		}
		const method = name ? "update_supplier" : "create_supplier";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Supplier saved!", indicator: "green" });
			modal.remove();
			load_suppliers({});
		});
	});
}

function edit_supplier(name) {
	call_api("get_supplier_profile", { name: name }, function (data) {
		open_supplier_modal(name, data);
	});
}

// ─────────────────────────────────────────────────────────────
// 10. HR / EMPLOYEE MODULE
// ─────────────────────────────────────────────────────────────

var _hr_subtab = "employees";

function render_hr_tab() {
	const subtabs = [
		{ id: "employees", label: "Employees" },
		{ id: "attendance", label: "Attendance" },
		{ id: "payroll", label: "Payroll" },
	];
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">HR / Employee Module</h2>
			${render_subtabs(subtabs, _hr_subtab)}
			<div id="hr-subtab-content"></div>
		</div>
	`);
	$("#td-content").on("click", ".td-subtab-btn", function () {
		_hr_subtab = $(this).data("subtab");
		$(".td-subtab-btn").removeClass("active");
		$(this).addClass("active");
		render_hr_subtab(_hr_subtab);
	});
	render_hr_subtab(_hr_subtab);
}

function render_hr_subtab(sub) {
	const fns = { employees: render_employees, attendance: render_attendance, payroll: render_payroll };
	if (fns[sub]) fns[sub]();
}

function render_employees() {
	$("#hr-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Employees</span>
				<button class="td-btn td-btn-success" id="btn-add-emp">+ Add Employee</button>
			</div>
			<div id="emp-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-emp").on("click", function () { open_employee_modal(); });
	call_api("get_employees", {}, function (data) {
		const cols = [
			{ key: "employee_name", label: "Name" },
			{ key: "designation", label: "Designation" },
			{ key: "department", label: "Department" },
			{ key: "phone", label: "Phone" },
			{ key: "salary", label: "Salary", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#emp-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_employee('${row.name}')">Edit</button>
			`)
		);
	});
}

function open_employee_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Employee Name *", text_input("emp_name", "Employee Name", d.employee_name, true))}
			${field_row("CNIC", text_input("emp_cnic", "CNIC", d.cnic))}
			${field_row("Phone", text_input("emp_phone", "Phone", d.phone))}
			${field_row("Designation", text_input("emp_designation", "Designation", d.designation))}
			${field_row("Department", text_input("emp_dept", "Department", d.department))}
			${field_row("Basic Salary", num_input("emp_salary", "Salary", d.salary))}
			${field_row("Joining Date", date_input("emp_joining", d.joining_date))}
			${field_row("Address", textarea_input("emp_address", d.address))}
			${field_row("Status", select_input("emp_status", ["Active", "Inactive"], d.status || "Active"))}
		</div>
	`;
	const modal = open_modal(name ? "Edit Employee" : "Add Employee", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-emp">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-emp").on("click", function () {
		const data = {
			employee_name: $("#emp_name").val(),
			cnic: $("#emp_cnic").val(),
			phone: $("#emp_phone").val(),
			designation: $("#emp_designation").val(),
			department: $("#emp_dept").val(),
			salary: $("#emp_salary").val(),
			joining_date: $("#emp_joining").val(),
			address: $("#emp_address").val(),
			status: $("#emp_status").val(),
		};
		const method = name ? "update_employee" : "create_employee";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Employee saved!", indicator: "green" });
			modal.remove();
			render_employees();
		});
	});
}

function edit_employee(name) {
	call_api("get_employees", { filters: { name: name } }, function (data) {
		if (data && data.length) open_employee_modal(name, data[0]);
	});
}

function render_attendance() {
	$("#hr-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Attendance</span>
				<button class="td-btn td-btn-success" id="btn-mark-att">+ Mark Attendance</button>
			</div>
			${render_filter_bar([
				{ id: "att_emp", label: "Employee", type: "text" },
				{ id: "att_from", label: "From Date", type: "date" },
				{ id: "att_to", label: "To Date", type: "date" },
			])}
			<div id="attendance-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-mark-att").on("click", open_attendance_modal);
	$("#btn-apply-filter").on("click", function () {
		load_attendance(get_filter_values(["att_emp", "att_from", "att_to"]));
	});
	load_attendance({});
}

function load_attendance(filters) {
	call_api("get_attendance", { filters: filters }, function (data) {
		const cols = [
			{ key: "employee", label: "Employee" },
			{ key: "attendance_date", label: "Date" },
			{ key: "status", label: "Status", type: "badge" },
			{ key: "check_in", label: "Check In" },
			{ key: "check_out", label: "Check Out" },
			{ key: "remarks", label: "Remarks" },
		];
		$("#attendance-table").html(render_table(cols, data));
	});
}

function open_attendance_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Employee *", text_input("att_emp", "Employee Name", "", true))}
			${field_row("Date", date_input("att_date"))}
			${field_row("Status", select_input("att_status", ["Present", "Absent", "Half Day", "Leave"], "Present"))}
			${field_row("Check In", `<input type="time" class="td-input" id="att_checkin" value="09:00">`)},
			${field_row("Check Out", `<input type="time" class="td-input" id="att_checkout" value="17:00">`)}
			${field_row("Remarks", textarea_input("att_remarks"))}
		</div>
	`;
	const modal = open_modal("Mark Attendance", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-att">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-att").on("click", function () {
		const data = {
			employee: $("#att_emp").val(),
			attendance_date: $("#att_date").val(),
			status: $("#att_status").val(),
			check_in: $("#att_checkin").val(),
			check_out: $("#att_checkout").val(),
			remarks: $("#att_remarks").val(),
		};
		call_api("mark_attendance", { data: data }, function (res) {
			frappe.show_alert({ message: "Attendance marked!", indicator: "green" });
			modal.remove();
			load_attendance({});
		});
	});
}

function render_payroll() {
	$("#hr-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Payroll</span>
				<button class="td-btn td-btn-success" id="btn-create-payroll">+ Create Payroll</button>
			</div>
			${render_filter_bar([
				{ id: "pr_emp", label: "Employee", type: "text" },
				{ id: "pr_month", label: "Month (YYYY-MM)", type: "text" },
			])}
			<div id="payroll-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-create-payroll").on("click", open_payroll_modal);
	$("#btn-apply-filter").on("click", function () {
		load_payroll(get_filter_values(["pr_emp", "pr_month"]));
	});
	load_payroll({});
}

function load_payroll(filters) {
	call_api("get_payroll", { filters: filters }, function (data) {
		const cols = [
			{ key: "employee", label: "Employee" },
			{ key: "payroll_month", label: "Month" },
			{ key: "basic_salary", label: "Basic", type: "currency" },
			{ key: "allowances", label: "Allowances", type: "currency" },
			{ key: "deductions", label: "Deductions", type: "currency" },
			{ key: "net_salary", label: "Net Salary", type: "currency" },
			{ key: "payment_status", label: "Status", type: "badge" },
		];
		$("#payroll-table").html(render_table(cols, data));
	});
}

function open_payroll_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Employee *", text_input("pr_emp", "Employee Name", "", true))}
			${field_row("Month *", text_input("pr_month", "YYYY-MM", new Date().toISOString().substring(0, 7), true))}
			${field_row("Basic Salary *", num_input("pr_basic", "Basic Salary", "", true))}
			${field_row("Allowances", num_input("pr_allow", "Allowances", "0"))}
			${field_row("Deductions", num_input("pr_deduct", "Deductions", "0"))}
			${field_row("Advance", num_input("pr_advance", "Advance", "0"))}
			${field_row("Payment Status", select_input("pr_pay_status", ["Pending", "Paid"], "Pending"))}
		</div>
	`;
	const modal = open_modal("Create Payroll", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-payroll">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-payroll").on("click", function () {
		const basic = parseFloat($("#pr_basic").val()) || 0;
		const allow = parseFloat($("#pr_allow").val()) || 0;
		const deduct = parseFloat($("#pr_deduct").val()) || 0;
		const advance = parseFloat($("#pr_advance").val()) || 0;
		const data = {
			employee: $("#pr_emp").val(),
			payroll_month: $("#pr_month").val(),
			basic_salary: basic,
			allowances: allow,
			deductions: deduct,
			advance: advance,
			net_salary: basic + allow - deduct - advance,
			payment_status: $("#pr_pay_status").val(),
		};
		call_api("create_payroll", { data: data }, function (res) {
			frappe.show_alert({ message: "Payroll saved!", indicator: "green" });
			modal.remove();
			load_payroll({});
		});
	});
}

// ─────────────────────────────────────────────────────────────
// 11. DYEING ORDERS TAB
// ─────────────────────────────────────────────────────────────

function render_dyeing_tab() {
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Dyeing Orders</h2>
			<div class="td-section">
				<div class="td-section-header">
					<span>Dyeing Orders</span>
					<button class="td-btn td-btn-success" id="btn-add-dye">+ Create Dyeing Order</button>
				</div>
				${render_filter_bar([
					{ id: "dye_status", label: "Status", type: "select", options: ["Draft", "Sent", "In Process", "Received", "Completed", "Cancelled"] },
					{ id: "dye_from", label: "From Date", type: "date" },
					{ id: "dye_to", label: "To Date", type: "date" },
				])}
				<div id="dyeing-table"><div class="td-loading-inline">Loading...</div></div>
			</div>
		</div>
	`);
	$("#btn-add-dye").on("click", function () { open_dyeing_order_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_dyeing_orders(get_filter_values(["dye_status", "dye_from", "dye_to"]));
	});
	load_dyeing_orders({});
}

function load_dyeing_orders(filters) {
	call_api("get_dyeing_orders", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "Order No" },
			{ key: "posting_date", label: "Date" },
			{ key: "grey_fabric_item", label: "Grey Fabric" },
			{ key: "color_required", label: "Color" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "dyeing_vendor", label: "Vendor" },
			{ key: "expected_completion_date", label: "Expected" },
			{ key: "total_cost", label: "Cost", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#dyeing-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_dyeing_order('${row.name}')">Edit</button>
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-info" onclick="submit_doc('dyeing_order','${row.name}')">Send</button>` : ""}
				${row.status === "Sent" || row.status === "In Process" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="open_receive_dyeing_modal('${row.name}')">Receive</button>` : ""}
			`)
		);
	});
}

function open_dyeing_order_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Date", date_input("dye_date", d.posting_date))}
			${field_row("Customer / Internal", text_input("dye_customer", "Customer or Internal", d.customer))}
			${field_row("Grey Fabric Item *", item_select_input("dye_item", d.grey_fabric_item || ""))}
			${field_row("Quantity *", num_input("dye_qty", "Quantity", d.qty, true))}
			${field_row("Unit", select_input("dye_unit", ["Meters", "Yards", "KG"], d.unit || "Meters"))}
			${field_row("Color Required *", text_input("dye_color", "Color", d.color_required, true))}
			${field_row("Dyeing Vendor *", text_input("dye_vendor", "Vendor", d.dyeing_vendor, true))}
			${field_row("Expected Completion", date_input("dye_expected", d.expected_completion_date))}
			${field_row("Rate", num_input("dye_rate", "Rate per unit", d.rate))}
			${field_row("Remarks", textarea_input("dye_remarks", d.remarks))}
		</div>
	`;
	const modal = open_modal(name ? "Edit Dyeing Order" : "Create Dyeing Order", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-dye">Save</button>
	`);
	load_item_options("#dye_item");
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-dye").on("click", function () {
		const qty = parseFloat($("#dye_qty").val()) || 0;
		const rate = parseFloat($("#dye_rate").val()) || 0;
		const data = {
			posting_date: $("#dye_date").val(),
			customer: $("#dye_customer").val(),
			grey_fabric_item: $("#dye_item").val(),
			qty: qty,
			unit: $("#dye_unit").val(),
			color_required: $("#dye_color").val(),
			dyeing_vendor: $("#dye_vendor").val(),
			expected_completion_date: $("#dye_expected").val(),
			rate: rate,
			total_cost: qty * rate,
			remarks: $("#dye_remarks").val(),
		};
		const method = name ? "update_dyeing_order" : "create_dyeing_order";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Dyeing Order saved!", indicator: "green" });
			modal.remove();
			load_dyeing_orders({});
		});
	});
}

function edit_dyeing_order(name) {
	call_api("get_dyeing_orders", { filters: { name: name } }, function (data) {
		if (data && data.length) open_dyeing_order_modal(name, data[0]);
	});
}

function open_receive_dyeing_modal(name) {
	const body = `
		<div class="td-form-grid">
			${field_row("Received Qty *", num_input("rdye_qty", "Received Quantity", "", true))}
			${field_row("Finished Fabric Item *", item_select_input("rdye_finished_item", ""))}
			${field_row("Actual Cost", num_input("rdye_cost", "Actual Cost", ""))}
			${field_row("Remarks", textarea_input("rdye_remarks"))}
		</div>
	`;
	const modal = open_modal("Receive Dyeing Order", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-rdye">Receive</button>
	`);
	load_item_options("#rdye_finished_item");
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-rdye").on("click", function () {
		const received_data = {
			received_qty: $("#rdye_qty").val(),
			finished_fabric_item: $("#rdye_finished_item").val(),
			actual_cost: $("#rdye_cost").val(),
			remarks: $("#rdye_remarks").val(),
		};
		call_api("receive_dyeing_order", { name: name, received_data: received_data }, function (res) {
			frappe.show_alert({ message: "Dyeing order received and stock updated!", indicator: "green" });
			modal.remove();
			load_dyeing_orders({});
		});
	});
}

// ─────────────────────────────────────────────────────────────
// 12. REPORTS TAB
// ─────────────────────────────────────────────────────────────

function render_reports_tab() {
	const reports = [
		{ id: "stock_report", label: "Stock Report", icon: "&#128230;" },
		{ id: "stock_ledger_report", label: "Stock Ledger Report", icon: "&#128196;" },
		{ id: "sales_report", label: "Sales Report", icon: "&#128200;" },
		{ id: "purchase_report", label: "Purchase Report", icon: "&#128722;" },
		{ id: "customer_ledger_report", label: "Customer Ledger Report", icon: "&#128101;" },
		{ id: "supplier_ledger_report", label: "Supplier Ledger Report", icon: "&#128099;" },
		{ id: "receivables_report", label: "Receivables Report", icon: "&#128176;" },
		{ id: "payables_report", label: "Payables Report", icon: "&#128176;" },
		{ id: "expense_report", label: "Expense Report", icon: "&#128202;" },
		{ id: "cash_book_report", label: "Cash Book Report", icon: "&#128176;" },
		{ id: "bank_book_report", label: "Bank Book Report", icon: "&#127968;" },
	];
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Reports</h2>
			<div class="td-reports-grid">
				${reports.map((r) => `
					<div class="td-report-card" data-report="${r.id}">
						<span class="td-report-icon">${r.icon}</span>
						<span class="td-report-label">${r.label}</span>
					</div>
				`).join("")}
			</div>
			<div id="report-panel" style="margin-top:20px"></div>
		</div>
	`);
	$("#td-content").on("click", ".td-report-card", function () {
		const report_id = $(this).data("report");
		$(".td-report-card").removeClass("active");
		$(this).addClass("active");
		load_generic_report(report_id);
	});
}

function load_generic_report(report_id) {
	const today = frappe.datetime.nowdate();
	const year_start = today.substring(0, 4) + "-01-01";
	const filter_html = `
		<div class="td-filter-bar">
			<input type="date" class="td-filter" id="rpt_from" value="${year_start}">
			<input type="date" class="td-filter" id="rpt_to" value="${today}">
			<input type="text" class="td-filter" id="rpt_search" placeholder="Search / Filter">
			<button class="td-btn td-btn-primary" id="btn-run-report">Run Report</button>
			<button class="td-btn td-btn-success" id="btn-export-csv" style="margin-left:6px">Export CSV</button>
			<button class="td-btn td-btn-info" id="btn-print-report" style="margin-left:6px">Print</button>
		</div>
		<div id="report-result-table" style="margin-top:10px"><div class="td-empty">Click "Run Report" to load data.</div></div>
	`;
	$("#report-panel").html(`<div class="td-card-panel"><h3>${report_id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}</h3>${filter_html}</div>`);
	$("#btn-run-report").on("click", function () {
		const filters = {
			from_date: $("#rpt_from").val(),
			to_date: $("#rpt_to").val(),
			search: $("#rpt_search").val(),
		};
		run_report(report_id, filters);
	});
	$("#btn-print-report").on("click", function () {
		print_section("report-result-table");
	});
	$("#btn-export-csv").on("click", function () {
		const table = $("#report-result-table table")[0];
		if (!table) { frappe.msgprint("No data to export."); return; }
		export_table_csv(table, report_id);
	});
}

function run_report(report_id, filters) {
	const method_map = {
		stock_report: "get_stock_report",
		stock_ledger_report: "get_stock_ledger",
		sales_report: "get_sales_report",
		purchase_report: "get_purchase_report",
		customer_ledger_report: "get_customer_ledger",
		supplier_ledger_report: "get_supplier_ledger",
		receivables_report: "get_outstanding_receivables",
		payables_report: "get_pending_payments",
		expense_report: "get_expense_report",
		cash_book_report: "get_cash_book_flat",
		bank_book_report: "get_bank_book_flat",
	};
	const method = method_map[report_id];
	if (!method) { frappe.msgprint("Report not implemented yet."); return; }
	call_api(method, { filters: filters }, function (data) {
		if (!data || !data.length) {
			$("#report-result-table").html("<div class='td-empty'>No records found.</div>");
			return;
		}
		// Auto-generate columns from first row keys
		const keys = Object.keys(data[0]);
		const cols = keys.map((k) => ({ key: k, label: k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) }));
		$("#report-result-table").html(render_table(cols, data));
	});
}

function export_table_csv(table, filename) {
	const rows = [];
	for (const row of table.querySelectorAll("tr")) {
		const cells = [];
		for (const cell of row.querySelectorAll("th, td")) {
			let text = cell.innerText.replace(/"/g, '""');
			cells.push(`"${text}"`);
		}
		rows.push(cells.join(","));
	}
	const csv = rows.join("\n");
	const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
	const url = URL.createObjectURL(blob);
	const link = document.createElement("a");
	link.setAttribute("href", url);
	link.setAttribute("download", `${filename}_${frappe.datetime.nowdate()}.csv`);
	document.body.appendChild(link);
	link.click();
	document.body.removeChild(link);
}

// ─────────────────────────────────────────────────────────────
// 13. SETTINGS TAB
// ─────────────────────────────────────────────────────────────

function render_settings_tab() {
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Settings</h2>
			<div class="td-card-panel" style="max-width:700px">
				<div id="settings-form"><div class="td-loading-inline">Loading settings...</div></div>
			</div>
		</div>
	`);
	call_api("get_textile_settings", {}, function (data) {
		const d = data || {};
		$("#settings-form").html(`
			<div class="td-form-grid">
				${field_row("Company Name", text_input("set_company", "Company Name", d.company_name))}
				${field_row("Default Currency", text_input("set_currency", "Currency", d.default_currency || "PKR"))}
				${field_row("Default Unit", select_input("set_unit", ["Meters", "Yards", "KG"], d.default_unit || "Meters"))}
				${field_row("Default Warehouse", text_input("set_warehouse", "Warehouse", d.default_warehouse || "Main"))}
				${field_row("Low Stock Reorder Level", num_input("set_reorder", "Reorder Level", d.low_stock_reorder_level || 100))}
				${field_row("Dead Stock Days", num_input("set_dead_days", "Days", d.dead_stock_days || 60))}
				${field_row("Financial Year Start", date_input("set_fy_start", d.financial_year_start))}
				${field_row("Financial Year End", date_input("set_fy_end", d.financial_year_end))}
				${field_row("Invoice Print Footer", textarea_input("set_footer", d.invoice_print_footer))}
			</div>
			<button class="td-btn td-btn-success" id="btn-save-settings" style="margin-top:16px">Save Settings</button>
		`);
		$("#btn-save-settings").on("click", function () {
			const data = {
				company_name: $("#set_company").val(),
				default_currency: $("#set_currency").val(),
				default_unit: $("#set_unit").val(),
				default_warehouse: $("#set_warehouse").val(),
				low_stock_reorder_level: $("#set_reorder").val(),
				dead_stock_days: $("#set_dead_days").val(),
				financial_year_start: $("#set_fy_start").val(),
				financial_year_end: $("#set_fy_end").val(),
				invoice_print_footer: $("#set_footer").val(),
			};
			call_api("update_textile_settings", { data: data }, function (res) {
				frappe.show_alert({ message: "Settings saved!", indicator: "green" });
			});
		});
	});
}

// ─────────────────────────────────────────────────────────────
// SHARED HELPERS
// ─────────────────────────────────────────────────────────────

function delete_record(doctype, name, reload_fn, reload_args) {
	frappe.confirm(`Delete ${name}?`, function () {
		call_api("delete_record", { doctype: doctype, name: name }, function (res) {
			frappe.show_alert({ message: "Deleted!", indicator: "orange" });
			if (reload_fn) reload_fn(reload_args || {});
		});
	});
}

function refresh_current_tab() {
	if (window._textile_current_tab) {
		switch_tab(window._textile_current_tab);
	}
}
