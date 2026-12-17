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
	load_td_settings();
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

	bind_filter_bar_events(wrapper);
	bind_link_input_events();
	bind_pack_calc();

	// Any created document in a list: click the row to see its full details.
	$(wrapper).on("click", "tr.td-clickable", function (e) {
		if ($(e.target).closest("button, a, input, select, textarea").length) return;
		show_doc_details($(this).attr("data-doctype"), $(this).attr("data-name"));
	});

	switch_tab("dashboard");
}

// Every filter bar on the dashboard: Enter = search, typing = live search,
// select/date change = search, "Clear" resets the bar.
function bind_filter_bar_events(wrapper) {
	let timer = null;
	const run = (bar) => {
		clearTimeout(timer);
		$(bar).find(".td-search-btn").first().trigger("click");
	};
	$(wrapper)
		.on("keydown", ".td-filter-bar .td-filter", function (e) {
			if (e.key === "Enter") {
				e.preventDefault();
				run($(this).closest(".td-filter-bar"));
			}
		})
		.on("input", ".td-filter-bar input.td-filter[type=text], .td-filter-bar input.td-filter[type=number]", function () {
			const bar = $(this).closest(".td-filter-bar");
			clearTimeout(timer);
			timer = setTimeout(() => run(bar), 450);
		})
		.on("change", ".td-filter-bar select.td-filter, .td-filter-bar input.td-filter[type=date]", function () {
			run($(this).closest(".td-filter-bar"));
		})
		.on("click", ".td-filter-bar .td-clear-btn", function () {
			const bar = $(this).closest(".td-filter-bar");
			bar.find("input.td-filter, select.td-filter").val("");
			run(bar);
		});
}

// Searchable inputs (<input list=...>) load their suggestions on first focus.
function bind_link_input_events() {
	$(document)
		.off("focusin.td_link")
		.on("focusin.td_link", ".td-link[data-kind]", function () {
			load_lookup($(this).attr("data-kind"));
		});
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
	{ id: "customers", label: "Clients", icon: "&#128101;" },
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

// ── Units ────────────────────────────────────────────────────
const TD_UNITS = ["Yards", "Meters", "Kg", "Pcs"];
const ITEM_GROUPS = ["Grey Fabric", "Finished Fabric", "Dyed Fabric", "Yarn", "Chemical", "Other"];
const TD_FALLBACK_UNIT = "Yards";

function load_td_settings(cb) {
	frappe.call({
		method: "textile_app.api.dashboard.get_textile_settings",
		callback: (r) => {
			window._td_settings = r.message || {};
			if (cb) cb();
		},
		error: () => {
			window._td_settings = {};
			if (cb) cb();
		},
	});
}

function td_default_unit() {
	const unit = (window._td_settings || {}).default_unit;
	return TD_UNITS.includes(unit) ? unit : TD_FALLBACK_UNIT;
}

function norm_unit(unit) {
	const u = String(unit || "").trim().toLowerCase();
	return TD_UNITS.find((x) => x.toLowerCase() === u || x.toLowerCase() === u + "s") || td_default_unit();
}

function unit_select(id, value) {
	return select_input(id, TD_UNITS, value ? norm_unit(value) : td_default_unit());
}

function unit_row_select(class_name, value) {
	const v = value ? norm_unit(value) : td_default_unit();
	return `<select class="td-input ${class_name}">${TD_UNITS.map(
		(u) => `<option value="${u}" ${u === v ? "selected" : ""}>${u}</option>`
	).join("")}</select>`;
}

// ── Text helpers ─────────────────────────────────────────────
function esc(v) {
	return String(v === undefined || v === null ? "" : v)
		.replace(/&/g, "&amp;")
		.replace(/"/g, "&quot;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

// The business says "Client", never "Customer" (DB values stay unchanged).
function term(text) {
	return String(text === undefined || text === null ? "" : text)
		.replace(/Customers/g, "Clients")
		.replace(/Customer/g, "Client")
		.replace(/customers/g, "clients")
		.replace(/customer/g, "client");
}

function opt_value(o) {
	return o !== null && typeof o === "object" ? o.value : o;
}
function opt_label(o) {
	return o !== null && typeof o === "object" ? o.label : o;
}

// Party types are stored as "Customer" but shown as "Client".
const PARTY_TYPE_OPTIONS = [
	{ value: "Customer", label: "Client" },
	{ value: "Supplier", label: "Supplier" },
	{ value: "Employee", label: "Employee" },
	{ value: "Other", label: "Other" },
];
const PARTY_KIND = { Customer: "client", Supplier: "supplier", Employee: "employee" };

// ── Searchable "link" inputs ─────────────────────────────────
// An <input list="td-dl-KIND"> backed by a shared <datalist>, filled from
// get_lookup_options(kind). Users can search existing documents or type a new value.
window._td_lookups = window._td_lookups || {};
const _td_lookup_waiters = {};

function load_lookup(kind, cb, force) {
	if (!kind) return;
	const cache = window._td_lookups;
	if (!force && cache[kind]) {
		if (cb) cb(cache[kind]);
		return;
	}
	if (_td_lookup_waiters[kind]) {
		if (cb) _td_lookup_waiters[kind].push(cb);
		return;
	}
	_td_lookup_waiters[kind] = cb ? [cb] : [];
	frappe.call({
		method: "textile_app.api.dashboard.get_lookup_options",
		args: { kind: kind },
		callback: function (r) {
			cache[kind] = r.message || [];
			fill_datalist(kind);
			const waiters = _td_lookup_waiters[kind] || [];
			delete _td_lookup_waiters[kind];
			waiters.forEach((fn) => fn(cache[kind]));
		},
		error: function () {
			delete _td_lookup_waiters[kind];
		},
	});
}

function fill_datalist(kind) {
	let $dl = $(`#td-dl-${kind}`);
	if (!$dl.length) $dl = $(`<datalist id="td-dl-${kind}"></datalist>`).appendTo("body");
	$dl.html(
		(window._td_lookups[kind] || [])
			.map((r) => `<option value="${esc(r.value)}">${esc(r.label || "")}</option>`)
			.join("")
	);
}

function invalidate_lookup() {
	Array.from(arguments).forEach((k) => {
		delete window._td_lookups[k];
	});
}

function find_lookup(kind, value) {
	const v = String(value || "").trim().toLowerCase();
	if (!v) return null;
	const rows = window._td_lookups[kind] || [];
	const same = (x) => x !== undefined && x !== null && String(x).toLowerCase() === v;
	return (
		rows.find((r) => same(r.value)) ||
		rows.find((r) => same(r.name)) ||
		rows.find((r) => same(r.item_name) || same(r.customer_name) || same(r.supplier_name) || same(r.employee_name)) ||
		null
	);
}

// Safe value for a '...' string inside an onclick="..." attribute.
function js_str(v) {
	return esc(String(v === undefined || v === null ? "" : v).replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
}

// Refresh every lookup used inside a freshly opened form.
function init_link_inputs(scope) {
	const kinds = new Set();
	$(scope || document)
		.find(".td-link[data-kind]")
		.each(function () {
			kinds.add($(this).attr("data-kind"));
		});
	kinds.forEach((k) => load_lookup(k, null, true));
}

function link_input(id, kind, placeholder, value, extra_class) {
	return `<input type="text" class="td-input td-link ${extra_class || ""}" id="${id}" data-kind="${kind}" list="td-dl-${kind}" placeholder="${esc(placeholder || "Search or type...")}" value="${esc(value)}" autocomplete="off">`;
}

function link_row_input(class_name, kind, value, placeholder) {
	return `<input type="text" class="td-input td-link ${class_name}" data-kind="${kind}" list="td-dl-${kind}" placeholder="${esc(placeholder || "Search...")}" value="${esc(value)}" autocomplete="off">`;
}

// Point a link input at another lookup (e.g. party list when party type changes).
function set_link_kind($input, kind) {
	if (kind) {
		$input.attr({ "data-kind": kind, list: `td-dl-${kind}` }).addClass("td-link");
		load_lookup(kind);
	} else {
		$input.removeAttr("data-kind list").removeClass("td-link");
	}
	$input.removeData("td-picked");
}

// Fire handler(record, $input) when the input's value matches an existing document.
function on_pick(scope, selector, kind, handler) {
	$(scope).on("input change", selector, function () {
		const $el = $(this);
		const k = kind || $el.attr("data-kind");
		if (!k) return;
		const check = () => {
			const rec = find_lookup(k, $el.val());
			if (!rec) {
				$el.removeData("td-picked");
				return;
			}
			if ($el.data("td-picked") === rec.value) return;
			$el.data("td-picked", rec.value);
			handler(rec, $el);
		};
		if (window._td_lookups[k]) check();
		else load_lookup(k, check);
	});
}

function fetch_doc(doctype, name, cb) {
	frappe.call({
		method: "textile_app.api.dashboard.get_doc_details",
		args: { doctype: doctype, name: name },
		callback: (r) => r.message && cb(r.message),
	});
}

function fetch_item(item, cb) {
	frappe.call({
		method: "textile_app.api.dashboard.get_item_details",
		args: { item: item },
		callback: (r) => r.message && r.message.name && cb(r.message),
	});
}

// Set a field only when the fetched value is meaningful (keeps user input otherwise).
function set_val(target, value) {
	if (value === undefined || value === null || value === "" || value === 0) return;
	$(target).val(value).trigger("input");
}

function set_unit(target, unit) {
	if (unit) $(target).val(norm_unit(unit));
}

function stock_hint(target, d) {
	$(target).html(
		d ? `Item: <strong>${esc(d.item_name || d.name)}</strong> &nbsp;·&nbsp; In stock: <strong>${fmt_qty(d.inventory_qty)}</strong> ${esc(d.unit || "")}${d.inventory_packs ? ` (${fmt_qty(d.inventory_packs)} packs)` : ""}${d.qty_per_pack ? ` &nbsp;·&nbsp; ${fmt_qty(d.qty_per_pack)} per pack` : ""}` : ""
	);
}

// Subtab buttons: one handler at a time (old ones stacked up and broke other tabs).
function bind_subtabs(handler) {
	$("#td-content")
		.off("click.td_subtab")
		.on("click.td_subtab", ".td-subtab-btn", function () {
			$(".td-subtab-btn").removeClass("active");
			$(this).addClass("active");
			handler($(this).data("subtab"));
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

// Free-text columns that may wrap onto two lines (everything else stays on one line and scrolls).
const TD_WRAP_KEYS = ["remarks", "reason", "address", "description"];

// Readable voucher type: "Textile Sales Invoice" -> "Sales Invoice" (and Customer -> Client).
function voucher_label(v) {
	return term(String(v || "").replace(/^Textile /, ""));
}

// Open the document behind a ledger / book row (or the row itself).
function voucher_link(row, own_doctype, type_key, no_key) {
	const vt = String(row[type_key || "voucher_type"] || "");
	const no = row[no_key || "voucher_no"];
	if (vt.startsWith("Textile ") && no) return [vt, no];
	return own_doctype && row.name ? [own_doctype, row.name] : null;
}

// detail: doctype string, or fn(row) -> [doctype, name]; rows then open a details dialog on click.
// opts.totals: add a totals row for currency / qty columns (columns can opt out with total: false).
function render_table(columns, rows, actions_fn, detail, opts) {
	if (!rows || rows.length === 0) {
		return `<div class="td-empty">No records found.</div>`;
	}
	let html = `<div class="td-table-wrap"><table class="td-table">
		<thead><tr>${columns.map((c) => `<th>${term(c.label)}</th>`).join("")}${actions_fn ? "<th>Actions</th>" : ""}</tr></thead>
		<tbody>`;
	rows.forEach((row) => {
		let link = null;
		if (typeof detail === "function") link = detail(row);
		else if (detail && row.name) link = [detail, row.name];
		const attrs = link && link[0] && link[1]
			? ` class="td-clickable" data-doctype="${esc(link[0])}" data-name="${esc(link[1])}" title="Click to view details"`
			: "";
		html += `<tr${attrs}>${columns
			.map((c) => {
				let val = row[c.key];
				if (c.fallback && (val === undefined || val === null || val === "")) val = row[c.fallback];
				if (c.type === "currency") val = fmt_currency(val);
				else if (c.type === "qty") val = fmt_qty(val);
				else if (c.type === "badge") val = status_badge(val);
				else if (c.type === "term") val = term(val);
				else if (c.type === "voucher") val = voucher_label(val);
				const cls = c.type === "currency" || c.type === "qty" ? ` class="td-num"`
					: c.wrap || TD_WRAP_KEYS.includes(c.key) ? ` class="td-text-wrap"` : "";
				return `<td${cls}>${val !== undefined && val !== null ? val : ""}</td>`;
			})
			.join("")}${actions_fn ? `<td><div class="td-actions">${actions_fn(row)}</div></td>` : ""}</tr>`;
	});
	html += `</tbody>`;
	if (opts && opts.totals) {
		html += `<tfoot><tr class="td-total-row">${columns
			.map((c, i) => {
				if ((c.type === "currency" || c.type === "qty") && c.total !== false) {
					const sum = rows.reduce((a, r) => a + (parseFloat(r[c.key]) || 0), 0);
					return `<td class="td-num">${c.type === "currency" ? fmt_currency(sum) : fmt_qty(sum)}</td>`;
				}
				return `<td>${i === 0 ? `Total (${rows.length})` : ""}</td>`;
			})
			.join("")}${actions_fn ? "<td></td>" : ""}</tr></tfoot>`;
	}
	html += `</table></div>`;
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
	init_link_inputs(modal);
	modal.find(".td-modal-close").on("click", function () {
		modal.remove();
	});
	modal.on("click", function (e) {
		if ($(e.target).hasClass("td-modal-overlay")) modal.remove();
	});
	return modal;
}

function render_filter_bar(filters) {
	// filters: [{id, label, type: 'text'|'date'|'select', options:[] (strings or {value,label}),
	//            kind: lookup kind for search suggestions on text filters}]
	return `<div class="td-filter-bar">${filters
		.map((f) => {
			if (f.type === "select") {
				return `<select class="td-filter" id="filter_${f.id}" title="${esc(f.label)}">
					<option value="">${f.label}</option>
					${(f.options || []).map((o) => `<option value="${esc(opt_value(o))}">${opt_label(o)}</option>`).join("")}
				</select>`;
			} else if (f.type === "date") {
				return `<label class="td-filter-date"><span>${f.label}</span>
					<input type="date" class="td-filter" id="filter_${f.id}" title="${esc(f.label)}"></label>`;
			}
			const list = f.kind ? `list="td-dl-${f.kind}" data-kind="${f.kind}"` : "";
			return `<input type="text" class="td-filter ${f.kind ? "td-link" : ""}" id="filter_${f.id}" placeholder="${esc(f.label)}" ${list} autocomplete="off">`;
		})
		.join("")}
	<button class="td-btn td-btn-primary td-search-btn" id="btn-apply-filter">Search</button>
	<button class="td-btn td-btn-secondary td-clear-btn" type="button">Clear</button>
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
	return `<input type="text" class="td-input" id="${id}" placeholder="${esc(placeholder)}" value="${esc(value)}" ${required ? "required" : ""}>`;
}
function num_input(id, placeholder, value, required, extra_class) {
	const v = value === undefined || value === null ? "" : value;
	return `<input type="number" class="td-input ${extra_class || ""}" id="${id}" placeholder="${esc(placeholder)}" value="${esc(v)}" step="any" min="0" ${required ? "required" : ""}>`;
}

// Pack inputs: qty = packs x qty per pack (inside the same table row or .td-pack-group).
function pack_inputs_html(prefix, d) {
	return `${field_row("No. of Packs", num_input(`${prefix}_packs`, "Packs", d.packs || "", false, "pk-packs"))}
		${field_row("Qty per Pack", num_input(`${prefix}_qty_per_pack`, "Qty in one pack", d.qty_per_pack || "", false, "pk-per"))}`;
}

function pack_row_cells(prefix, item) {
	return `<td><input class="td-input ${prefix}-packs pk-packs" type="number" min="0" step="1" value="${esc(item.packs || "")}" placeholder="Packs" style="width:64px"></td>
		<td><input class="td-input ${prefix}-per pk-per" type="number" min="0" step="any" value="${esc(item.qty_per_pack || "")}" placeholder="Qty/Pack" style="width:74px"></td>`;
}

function bind_pack_calc() {
	$(document)
		.off("input.td_packs")
		.on("input.td_packs", ".pk-packs, .pk-per", function () {
			const box = $(this).closest("tr, .td-pack-group");
			const packs = parseInt(box.find(".pk-packs").val(), 10) || 0;
			const per = parseFloat(box.find(".pk-per").val()) || 0;
			if (packs > 0 && per > 0) box.find(".pk-qty").val(+(packs * per).toFixed(3)).trigger("input");
		});
}
function date_input(id, value) {
	return `<input type="date" class="td-input" id="${id}" value="${esc(value || frappe.datetime.nowdate())}">`;
}
function select_input(id, options, value) {
	return `<select class="td-input" id="${id}">${options
		.map((o) => {
			const v = opt_value(o);
			return `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${opt_label(o)}</option>`;
		})
		.join("")}</select>`;
}

// Item pickers are searchable (code or name); picking an item fetches its details.
function item_select_input(id, selected_value) {
	return link_input(id, "item", "Search item code / name", selected_value);
}

function item_row_select_input(class_name, selected_value) {
	return link_row_input(class_name, "item", selected_value, "Item code / name");
}

// Kept for older call sites: suggestions now load automatically.
function load_item_options() {
	load_lookup("item");
}

function textarea_input(id, value) {
	return `<textarea class="td-input" id="${id}" rows="2">${esc(value)}</textarea>`;
}

// ─────────────────────────────────────────────────────────────
// DOCUMENT DETAILS DIALOG
// ─────────────────────────────────────────────────────────────

const DOC_LABELS = {
	"Textile Sales Invoice": "Sales Invoice",
	"Textile Purchase Order": "Purchase Order",
	"Textile GRN": "GRN",
	"Textile Purchase Return": "Purchase Return",
	"Textile Sales Return": "Sales Return",
	"Textile Customer": "Client",
	"Textile Supplier": "Supplier",
	"Textile Employee": "Employee",
	"Textile Item": "Item",
	"Textile Inventory": "Stock Entry",
	"Textile Dyeing Order": "Dyeing Order",
	"Textile Payroll": "Payroll",
	"Textile Attendance": "Attendance",
	"Textile Expense": "Expense",
	"Textile Payment Entry": "Payment Entry",
	"Textile Cash Book": "Cash Book Entry",
	"Textile Bank Book": "Bank Book Entry",
	"Textile Stock Ledger": "Stock Ledger Entry",
	"Textile Customer Ledger": "Client Ledger Entry",
	"Textile Supplier Ledger": "Supplier Ledger Entry",
};

function fmt_view_value(v, fieldtype) {
	if (v === undefined || v === null) return "";
	if (fieldtype === "Currency") return "Rs. " + fmt_currency(v);
	if (fieldtype === "Float") return fmt_qty(v);
	if (fieldtype === "Select") return status_like(v) ? status_badge(v) : esc(term(v));
	if (fieldtype === "Small Text" || fieldtype === "Text") return esc(v).replace(/\n/g, "<br>");
	return esc(term(v));
}

function status_like(v) {
	return ["Draft", "Submitted", "Paid", "Unpaid", "Partial", "Received", "Pending", "Completed", "Cancelled",
		"In Process", "Sent", "Present", "Absent", "Half Day", "Leave", "Active", "Inactive"].includes(v);
}

function show_doc_details(doctype, name) {
	if (!doctype || !name) return;
	call_api("get_doc_view", { doctype: doctype, name: name }, function (v) {
		const label = DOC_LABELS[doctype] || doctype.replace(/^Textile /, "");
		const fields = (v.fields || [])
			.map((f) => `<div class="td-detail-field">
				<div class="td-detail-label">${esc(term(f.label))}</div>
				<div class="td-detail-value">${fmt_view_value(f.value, f.fieldtype)}</div>
			</div>`)
			.join("");
		const tables = (v.tables || [])
			.filter((t) => t.rows && t.rows.length)
			.map((t) => `<h4 class="td-detail-subtitle">${esc(term(t.label))}</h4>
				<div class="td-table-wrap"><table class="td-table">
					<thead><tr><th>#</th>${t.columns.map((c) => `<th>${esc(term(c.label))}</th>`).join("")}</tr></thead>
					<tbody>${t.rows.map((r, i) => `<tr><td>${i + 1}</td>${t.columns
						.map((c) => `<td>${fmt_view_value(r[c.fieldname], c.fieldtype)}</td>`)
						.join("")}</tr>`).join("")}</tbody>
				</table></div>`)
			.join("");
		const is_si = doctype === "Textile Sales Invoice";
		const footer = `
			<a class="td-btn td-btn-secondary" href="/app/${frappe.router.slug(doctype)}/${encodeURIComponent(name)}" target="_blank">Open full form</a>
			${is_si ? `<button class="td-btn td-btn-warning" id="btn-detail-inv-no">Edit Invoice No</button>` : ""}
			${is_si ? `<button class="td-btn td-btn-primary" id="btn-detail-print">Print</button>` : ""}
			<button class="td-btn td-btn-secondary td-modal-close-btn">Close</button>
		`;
		const title = `${esc(label)}: ${esc(v.title)}${v.title !== v.name ? ` <span class="td-detail-id">${esc(v.name)}</span>` : ""}`;
		const modal = open_modal(title, `<div class="td-detail-grid">${fields}</div>${tables}`, footer);
		modal.find(".td-modal").addClass("td-modal-wide");
		modal.find(".td-modal-close-btn").on("click", () => modal.remove());
		modal.find("#btn-detail-print").on("click", () => print_sales_invoice(name));
		modal.find("#btn-detail-inv-no").on("click", function () {
			const current = ((v.fields || []).find((f) => f.fieldname === "invoice_no") || {}).value || name;
			edit_invoice_no(name, current, function () {
				modal.remove();
				show_doc_details(doctype, name);
			});
		});
	});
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
					<button class="td-btn td-btn-primary" onclick="open_customer_modal()">+ Client</button>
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
			{ label: "Total Clients", value: data.total_customers || 0, color: "td-card-blue" },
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
		$("#recent-transactions-table").html(render_table(cols, data, null, (row) => [row.doctype, row.ref]));
	});
}

function load_low_stock_preview() {
	call_api("get_low_stock_alerts", {}, function (data) {
		const cols = [
			{ key: "item_name", label: "Item" },
			{ key: "current_stock", label: "Stock", type: "qty" },
			{ key: "reorder_level", label: "Reorder", type: "qty" },
		];
		$("#low-stock-table").html(render_table(cols, (data || []).slice(0, 10), null, (row) => ["Textile Item", row.item_code]));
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
	bind_subtabs(function (sub) {
		_inv_subtab = sub;
		render_inv_subtab(sub);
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
				{ id: "it_search", label: "Search code / name / color", type: "text", kind: "item" },
				{ id: "it_item_group", label: "Item Group", type: "select", options: ITEM_GROUPS },
				{ id: "it_is_active", label: "Status", type: "select", options: [{ value: "1", label: "Active" }, { value: "0", label: "Inactive" }] },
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
			{ key: "qty_per_pack", label: "Qty/Pack", type: "qty" },
			{ key: "reorder_level", label: "Reorder", type: "qty" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#items-list-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_item_record('${row.name}')">Edit</button>
				<button class="td-btn td-btn-sm td-btn-danger" onclick="delete_item_record('${row.name}')">Delete</button>
			`, "Textile Item")
		);
	});
}

function edit_item_record(name) {
	call_api("get_doc_details", { doctype: "Textile Item", name: name }, function (item) {
		open_item_modal(item, item.name);
	});
}

function delete_item_record(name) {
	frappe.confirm(`Delete item ${name}?`, function () {
		call_api("delete_item", { name: name }, function (res) {
			frappe.show_alert({ message: res.message || "Item deleted", indicator: "orange" });
			invalidate_lookup("item");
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
				{ id: "gf_item", label: "Item / Article Code", type: "text", kind: "item" },
				{ id: "gf_supplier", label: "Supplier", type: "text", kind: "supplier" },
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
			{ key: "supplier_name", label: "Supplier", fallback: "supplier" },
			{ key: "packs", label: "Packs", type: "qty" },
			{ key: "qty_per_pack", label: "Qty/Pack", type: "qty" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "unit", label: "Unit" },
			{ key: "rate", label: "Rate", type: "currency" },
			{ key: "total_value", label: "Value", type: "currency" },
			{ key: "warehouse", label: "Warehouse" },
			{ key: "pack_no", label: "Pack No" },
		];
		$("#grey-fabric-table").html(
			render_table(cols, data, (row) => `
				<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_grey_stock('${row.name}')">Edit</button>
				<button class="td-btn td-btn-sm td-btn-danger" onclick="delete_record('Textile Inventory','${row.name}', load_grey_fabric_stock, {})">Delete</button>
			`, "Textile Inventory")
		);
	});
}

function open_grey_stock_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid td-pack-group">
			${field_row("Article Code *", item_select_input("gf_article_code", d.article_code))}
			${field_row("Fabric Name *", text_input("gf_fabric_name", "Fabric Name", d.fabric_name, true))}
			${field_row("GSM", num_input("gf_gsm", "GSM", d.gsm))}
			${field_row("Width", num_input("gf_width", "Width", d.width))}
			${field_row("Color", text_input("gf_color", "Color", d.color))}
			${field_row("Design / Pattern", text_input("gf_design", "Design", d.design))}
			${field_row("Supplier", link_input("gf_supplier", "supplier", "Search or type supplier", d.supplier_name || d.supplier))}
			${pack_inputs_html("gf", d)}
			${field_row("Total Quantity *", num_input("gf_qty", "Quantity (auto from packs)", d.qty, true, "pk-qty"))}
			${field_row("Unit", unit_select("gf_unit", d.unit))}
			${field_row("Rate", num_input("gf_rate", "Rate", d.rate))}
			${field_row("Warehouse", link_input("gf_warehouse", "warehouse", "Warehouse", d.warehouse || (window._td_settings || {}).default_warehouse || "Main"))}
			${field_row("Batch No", text_input("gf_batch_no", "Batch No", d.batch_no))}
			${field_row("Pack No", text_input("gf_pack_no", "Pack No", d.pack_no || d.roll_no))}
			${field_row("Date", date_input("gf_date", d.date))}
			${field_row("Remarks", textarea_input("gf_remarks", d.remarks))}
		</div>
		<div class="td-fetch-hint" id="gf_hint">Pick an existing article code to fill its details automatically.</div>
	`;
	const footer = `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-grey">${name ? "Update" : "Save"}</button>
	`;
	const modal = open_modal(name ? "Edit Grey Fabric Stock" : "Add Grey Fabric Stock", body, footer);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	// Existing article picked → pull item master + last stock entry details.
	on_pick(modal, "#gf_article_code", "item", function (rec) {
		fetch_item(rec.name, function (it) {
			set_val("#gf_fabric_name", it.item_name);
			set_val("#gf_gsm", it.gsm);
			set_val("#gf_width", it.width);
			set_val("#gf_color", it.color);
			set_val("#gf_design", it.design);
			set_unit("#gf_unit", it.unit);
			set_val("#gf_qty_per_pack", it.qty_per_pack);
			set_val("#gf_rate", it.last_purchase_rate);
			if (!$("#gf_supplier").val()) set_val("#gf_supplier", it.supplier_name);
			stock_hint("#gf_hint", it);
		});
	});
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
			pack_no: $("#gf_pack_no").val(),
			packs: $("#gf_packs").val(),
			qty_per_pack: $("#gf_qty_per_pack").val(),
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
			invalidate_lookup("item", "supplier", "warehouse");
			modal.remove();
			if ($("#grey-fabric-table").length) load_grey_fabric_stock({});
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
			${render_filter_bar([{ id: "ff_search", label: "Search code / name / color", type: "text", kind: "item" }])}
			<div id="finished-fabric-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-finished").on("click", function () {
		open_item_modal({ item_group: "Finished Fabric" });
	});
	$("#btn-apply-filter").on("click", function () {
		load_finished_fabric(get_filter_values(["ff_search"]));
	});
	load_finished_fabric({});
}

function load_finished_fabric(filters) {
	call_api("get_finished_fabric_stock", { filters: filters }, function (data) {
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
		$("#finished-fabric-table").html(render_table(cols, data, null, "Textile Inventory"));
	});
}

function render_stock_movement() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Stock Movement</span>
				<button class="td-btn td-btn-success" id="btn-add-movement">+ Add Movement</button>
			</div>
			${render_filter_bar([
				{ id: "mv_search", label: "Item / Warehouse", type: "text", kind: "item" },
				{ id: "mv_from", label: "From Date", type: "date" },
				{ id: "mv_to", label: "To Date", type: "date" },
			])}
			<div id="stock-movement-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-movement").on("click", function () {
		open_stock_movement_modal();
	});
	$("#btn-apply-filter").on("click", function () {
		load_stock_movements(get_filter_values(["mv_search", "mv_from", "mv_to"]));
	});
	load_stock_movements({});
}

function load_stock_movements(filters) {
	call_api("get_stock_movements", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "item", label: "Item" },
			{ key: "from_warehouse", label: "From" },
			{ key: "to_warehouse", label: "To" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "remarks", label: "Remarks" },
		];
		$("#stock-movement-table").html(render_table(cols, data, null, "Textile Stock Ledger"));
	});
}

function open_stock_movement_modal() {
	const default_wh = (window._td_settings || {}).default_warehouse || "Main";
	const body = `
		<div class="td-form-grid">
			${field_row("Item *", item_select_input("sm_item", ""))}
			${field_row("From Warehouse", link_input("sm_from", "warehouse", "From Warehouse", default_wh))}
			${field_row("To Warehouse *", link_input("sm_to", "warehouse", "To Warehouse", ""))}
			${field_row("Quantity *", num_input("sm_qty", "Quantity", "", true))}
			${field_row("Unit", unit_select("sm_unit"))}
			${field_row("Date", date_input("sm_date"))}
			${field_row("Remarks", textarea_input("sm_remarks"))}
		</div>
		<div class="td-fetch-hint" id="sm_hint"></div>
	`;
	const modal = open_modal("Add Stock Movement", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-movement">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	on_pick(modal, "#sm_item", "item", function (rec) {
		fetch_item(rec.name, function (it) {
			set_unit("#sm_unit", it.unit);
			if (it.warehouse) $("#sm_from").val(it.warehouse);
			stock_hint("#sm_hint", it);
		});
	});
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
		if (!data.item || !data.to_warehouse || !data.qty) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Item, To Warehouse and Quantity are required." });
			return;
		}
		call_api("create_stock_movement", { data: data }, function (res) {
			frappe.show_alert({ message: "Stock movement saved!", indicator: "green" });
			invalidate_lookup("warehouse");
			modal.remove();
			if ($("#stock-movement-table").length) load_stock_movements({});
		});
	});
}

function render_stock_ledger_tab() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<h3>Stock Ledger</h3>
			${render_filter_bar([
				{ id: "sl_item", label: "Item code / name", type: "text", kind: "item" },
				{ id: "sl_warehouse", label: "Warehouse", type: "text", kind: "warehouse" },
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
			{ key: "item_name", label: "Item Name" },
			{ key: "warehouse", label: "Warehouse" },
			{ key: "opening_qty", label: "Opening", type: "qty" },
			{ key: "in_qty", label: "In", type: "qty" },
			{ key: "out_qty", label: "Out", type: "qty" },
			{ key: "balance_qty", label: "Balance", type: "qty" },
			{ key: "rate", label: "Rate", type: "currency" },
			{ key: "value", label: "Value", type: "currency" },
			{ key: "reference_name", label: "Reference" },
		];
		$("#stock-ledger-table").html(render_table(cols, data, null, "Textile Stock Ledger"));
	});
}

function render_stock_adjustment() {
	$("#inv-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Stock Adjustments</span>
				<button class="td-btn td-btn-success" id="btn-add-adj">+ Add Adjustment</button>
			</div>
			${render_filter_bar([
				{ id: "adjf_search", label: "Item / Reason", type: "text", kind: "item" },
				{ id: "adjf_from", label: "From Date", type: "date" },
				{ id: "adjf_to", label: "To Date", type: "date" },
			])}
			<div id="stock-adj-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-adj").on("click", open_stock_adjustment_modal);
	$("#btn-apply-filter").on("click", function () {
		load_stock_adjustments(get_filter_values(["adjf_search", "adjf_from", "adjf_to"]));
	});
	load_stock_adjustments({});
}

function load_stock_adjustments(filters) {
	call_api("get_stock_adjustments", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "item", label: "Item" },
			{ key: "adjustment_type", label: "Type" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "reason", label: "Reason" },
		];
		$("#stock-adj-table").html(render_table(cols, data, null, "Textile Stock Ledger"));
	});
}

function open_stock_adjustment_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Item *", item_select_input("adj_item", ""))}
			${field_row("Adjustment Type", select_input("adj_type", ["Increase", "Decrease"], "Increase"))}
			${field_row("Quantity *", num_input("adj_qty", "Quantity", "", true))}
			${field_row("Warehouse", link_input("adj_wh", "warehouse", "Warehouse (blank = default / any)", ""))}
			${field_row("Reason", text_input("adj_reason", "Reason", ""))}
			${field_row("Date", date_input("adj_date"))}
		</div>
		<div class="td-fetch-hint" id="adj_hint"></div>
	`;
	const modal = open_modal("Stock Adjustment", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-adj">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	on_pick(modal, "#adj_item", "item", function (rec) {
		fetch_item(rec.name, (it) => stock_hint("#adj_hint", it));
	});
	modal.find("#btn-save-adj").on("click", function () {
		const data = {
			item: $("#adj_item").val(),
			adjustment_type: $("#adj_type").val(),
			qty: $("#adj_qty").val(),
			warehouse: $("#adj_wh").val(),
			reason: $("#adj_reason").val(),
			posting_date: $("#adj_date").val(),
		};
		call_api("create_stock_adjustment", { data: data }, function (res) {
			frappe.show_alert({ message: "Adjustment saved!", indicator: "green" });
			modal.remove();
			if ($("#stock-adj-table").length) load_stock_adjustments({});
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
	bind_subtabs(function (sub) {
		_pur_subtab = sub;
		render_pur_subtab(sub);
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
	let edit_name = item_name || null;
	const body = `
		<div class="td-form-grid">
			${field_row("Item Code *", link_input("itm_code", "item", "Item Code (pick existing to edit)", d.item_code))}
			${field_row("Item Name *", text_input("itm_name", "Item Name", d.item_name, true))}
			${field_row("Item Group", select_input("itm_group", ITEM_GROUPS, d.item_group || "Grey Fabric"))}
			${field_row("Fabric Type", select_input("itm_type", ["Knit", "Woven", "Non-Woven", "Other"], d.fabric_type || "Knit"))}
			${field_row("GSM", num_input("itm_gsm", "GSM", d.gsm))}
			${field_row("Width (inches)", num_input("itm_width", "Width", d.width))}
			${field_row("Color", text_input("itm_color", "Color", d.color))}
			${field_row("Design / Pattern", text_input("itm_design", "Design", d.design))}
			${field_row("Default Unit", unit_select("itm_unit", d.unit))}
			${field_row("Qty per Pack", num_input("itm_qty_per_pack", "Qty in one pack", d.qty_per_pack))}
			${field_row("Reorder Level", num_input("itm_reorder", "Reorder Level", d.reorder_level || 0))}
			${field_row("Is Active", select_input("itm_active", [{ value: "1", label: "Yes" }, { value: "0", label: "No" }], d.is_active === 0 ? "0" : "1"))}
		</div>
		<div class="td-fetch-hint" id="itm_hint"></div>
	`;
	const modal = open_modal(edit_name ? "Edit Item" : "Create Item", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-item">${edit_name ? "Update Item" : "Save Item"}</button>
	`);

	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	// Typing/picking an existing item code loads that item for editing.
	if (!edit_name) {
		on_pick(modal, "#itm_code", "item", function (rec) {
			fetch_doc("Textile Item", rec.name, function (it) {
				edit_name = it.name;
				$("#itm_name").val(it.item_name || "");
				$("#itm_group").val(it.item_group || "Grey Fabric");
				$("#itm_type").val(it.fabric_type || "Knit");
				$("#itm_gsm").val(it.gsm || "");
				$("#itm_width").val(it.width || "");
				$("#itm_color").val(it.color || "");
				$("#itm_design").val(it.design || "");
				set_unit("#itm_unit", it.unit);
				$("#itm_qty_per_pack").val(it.qty_per_pack || "");
				$("#itm_reorder").val(it.reorder_level || 0);
				$("#itm_active").val(it.is_active === 0 ? "0" : "1");
				modal.find(".td-modal-title").text("Edit Item");
				modal.find("#btn-save-item").text("Update Item");
				$("#itm_hint").html(`Item <strong>${esc(it.name)}</strong> already exists, so its data was loaded. Saving will update it.`);
			});
		});
	}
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
			qty_per_pack: $("#itm_qty_per_pack").val(),
			reorder_level: $("#itm_reorder").val(),
			is_active: parseInt($("#itm_active").val() || "1", 10),
		};

		if (!data.item_code || !data.item_name) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Item Code and Item Name are required." });
			return;
		}

		const method = edit_name ? "update_item" : "create_item";
		const args = edit_name ? { name: edit_name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: res.message || "Item saved!", indicator: "green" });
			invalidate_lookup("item");
			modal.remove();
			if ($("#items-list-table").length) load_items_list({});
			if ($("#finished-fabric-table").length) load_finished_fabric({});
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
				{ id: "po_supplier", label: "Supplier", type: "text", kind: "supplier" },
				{ id: "po_search", label: "PO No", type: "text" },
				{ id: "po_status", label: "Status", type: "select", options: ["Draft", "Submitted", "Received", "Cancelled"] },
				{ id: "po_from", label: "From Date", type: "date" },
				{ id: "po_to", label: "To Date", type: "date" },
			])}
			<div id="po-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-po").on("click", function () { open_purchase_order_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_purchase_orders(get_filter_values(["po_supplier", "po_search", "po_status", "po_from", "po_to"]));
	});
	load_purchase_orders({});
}

function load_purchase_orders(filters) {
	call_api("get_purchase_orders", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "PO No" },
			{ key: "supplier_name", label: "Supplier", fallback: "supplier" },
			{ key: "posting_date", label: "Date" },
			{ key: "total_packs", label: "Packs", type: "qty" },
			{ key: "grand_total", label: "Grand Total", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#po-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_purchase_order('${row.name}')">Edit</button>` : ""}
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('purchase_order','${row.name}')">Submit</button>` : ""}
				${row.status === "Submitted" ? `<button class="td-btn td-btn-sm td-btn-info" onclick="convert_po_to_grn('${row.name}')">→ GRN</button>` : ""}
				${row.status === "Submitted" ? `<button class="td-btn td-btn-sm td-btn-danger" onclick="cancel_doc('purchase_order','${row.name}')">Cancel</button>` : ""}
			`, "Textile Purchase Order")
		);
	});
}

function open_purchase_order_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Supplier *", link_input("po_supplier", "supplier", "Search or type supplier", d.supplier_name || d.supplier))}
			${field_row("Date", date_input("po_date", d.posting_date))}
			${field_row("Expected Delivery", date_input("po_expected", d.expected_date))}
			${field_row("Remarks", textarea_input("po_remarks", d.remarks))}
		</div>
		<h4 style="margin:12px 0 8px">Items</h4>
		<div id="po-items-container">
			<div class="td-scroll-x"><table class="td-table" id="po-items-table">
				<thead><tr><th>Item</th><th>GSM</th><th>Width</th><th>Packs</th><th>Qty/Pack</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Amount</th><th></th></tr></thead>
				<tbody id="po-items-body">
					${(d.items && d.items.length ? d.items : [{}]).map((item, idx) => po_item_row(idx, item)).join("")}
				</tbody>
			</table></div>
			<button class="td-btn td-btn-sm td-btn-primary" id="btn-add-po-item" style="margin-top:6px">+ Add Row</button>
		</div>
		<div class="td-form-grid" style="margin-top:10px">
			${field_row("Tax Amount", num_input("po_tax", "Tax", d.tax_amount))}
			${field_row("Discount", num_input("po_discount", "Discount", d.discount_amount))}
		</div>
	`;
	const modal = open_modal(name ? `Edit Purchase Order ${name}` : "Create Purchase Order", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-po">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-add-po-item").on("click", function () {
		const idx = $("#po-items-body tr").length;
		$("#po-items-body").append(po_item_row(idx, {}));
	});
	bind_po_item_calc();
	// Item picked in a row → GSM / width / unit / last purchase rate.
	on_pick(modal, ".po-item", "item", function (rec, $el) {
		const row = $el.closest("tr");
		fetch_item(rec.name, function (it) {
			set_val(row.find(".po-gsm"), it.gsm);
			set_val(row.find(".po-width"), it.width);
			set_unit(row.find(".po-unit"), it.unit);
			set_val(row.find(".po-per"), it.qty_per_pack);
			set_val(row.find(".po-rate"), it.last_purchase_rate);
		});
	});
	modal.find("#btn-save-po").on("click", function () {
		const items = [];
		$("#po-items-body tr").each(function () {
			const item = $(this).find(".po-item").val();
			if (!item) return;
			items.push({
				item: item,
				gsm: $(this).find(".po-gsm").val(),
				width: $(this).find(".po-width").val(),
				packs: $(this).find(".po-packs").val(),
				qty_per_pack: $(this).find(".po-per").val(),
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
		if (!data.supplier || !items.length) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Supplier and at least one item are required." });
			return;
		}
		const method = name ? "update_purchase_order" : "create_purchase_order";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Purchase Order saved!", indicator: "green" });
			invalidate_lookup("supplier", "purchase_order");
			modal.remove();
			if ($("#po-table").length) load_purchase_orders({});
		});
	});
}

function po_item_row(idx, item) {
	return `<tr>
		<td>${item_row_select_input("po-item", item.item || "")}</td>
		<td><input class="td-input po-gsm" type="number" value="${esc(item.gsm || "")}" placeholder="GSM" style="width:60px"></td>
		<td><input class="td-input po-width" type="number" value="${esc(item.width || "")}" placeholder="W" style="width:60px"></td>
		${pack_row_cells("po", item)}
		<td><input class="td-input po-qty pk-qty" type="number" value="${esc(item.qty || "")}" placeholder="Qty" style="width:70px"></td>
		<td>${unit_row_select("po-unit", item.unit)}</td>
		<td><input class="td-input po-rate" type="number" value="${esc(item.rate || "")}" placeholder="Rate" style="width:80px"></td>
		<td><input class="td-input po-amount" type="number" value="${esc(item.amount || "")}" placeholder="Amount" style="width:90px" readonly></td>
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
	call_api("get_doc_details", { doctype: "Textile Purchase Order", name: name }, function (doc) {
		open_purchase_order_modal(name, doc);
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
			invalidate_lookup("purchase_order", "grn", "sales_invoice");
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
			invalidate_lookup("purchase_order", "sales_invoice");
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
			${render_filter_bar([
				{ id: "grnf_supplier", label: "Supplier", type: "text", kind: "supplier" },
				{ id: "grnf_status", label: "Status", type: "select", options: ["Draft", "Submitted", "Cancelled"] },
				{ id: "grnf_from", label: "From Date", type: "date" },
				{ id: "grnf_to", label: "To Date", type: "date" },
			])}
			<div id="grn-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-grn").on("click", function () { open_grn_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_grn_list(get_filter_values(["grnf_supplier", "grnf_status", "grnf_from", "grnf_to"]));
	});
	load_grn_list({});
}

function load_grn_list(filters) {
	call_api("get_grn_list", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "GRN No" },
			{ key: "supplier_name", label: "Supplier", fallback: "supplier" },
			{ key: "posting_date", label: "Date" },
			{ key: "total_amount", label: "Amount", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#grn-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('grn','${row.name}')">Submit</button>` : ""}
			`, "Textile GRN")
		);
	});
}

function open_grn_modal(name, existing, po_name) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Purchase Order", link_input("grn_po", "purchase_order", "Pick a PO to load its items", po_name || d.purchase_order))}
			${field_row("Supplier *", link_input("grn_supplier", "supplier", "Search or type supplier", d.supplier_name || d.supplier))}
			${field_row("Date", date_input("grn_date", d.posting_date))}
			${field_row("Warehouse", link_input("grn_warehouse", "warehouse", "Warehouse", d.warehouse || (window._td_settings || {}).default_warehouse || "Main"))}
			${field_row("Remarks", textarea_input("grn_remarks", d.remarks))}
		</div>
		<h4 style="margin:12px 0 8px">Items Received</h4>
		<div class="td-scroll-x"><table class="td-table">
			<thead><tr><th>Item</th><th>Packs</th><th>Qty/Pack</th><th>Qty Ordered</th><th>Qty Received</th><th>Unit</th><th>Rate</th><th>Amount</th><th></th></tr></thead>
			<tbody id="grn-items-body">
				${(d.items && d.items.length ? d.items : [{}]).map((item) => grn_item_row(item)).join("")}
			</tbody>
		</table></div>
		<button class="td-btn td-btn-sm td-btn-primary" id="btn-add-grn-item" style="margin-top:6px">+ Add Row</button>
	`;
	const modal = open_modal(name ? "Edit GRN" : "Create GRN", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-grn">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-add-grn-item").on("click", function () {
		$("#grn-items-body").append(grn_item_row({}));
	});
	modal.on("input", ".grn-qr, .grn-rate", function () {
		const row = $(this).closest("tr");
		const qty = parseFloat(row.find(".grn-qr").val()) || 0;
		const rate = parseFloat(row.find(".grn-rate").val()) || 0;
		row.find(".grn-amount").val((qty * rate).toFixed(2));
	});
	modal.on("click", ".grn-del-row", function () {
		$(this).closest("tr").remove();
	});

	// Purchase Order picked → supplier + all PO lines.
	const load_po = function (po) {
		fetch_doc("Textile Purchase Order", po, function (doc) {
			$("#grn_supplier").val(doc.supplier_name || doc.supplier);
			$("#grn-items-body").html(
				(doc.items || []).map((it) =>
					grn_item_row({ item: it.item, packs: it.packs, qty_per_pack: it.qty_per_pack, qty_ordered: it.qty, qty_received: it.qty, unit: it.unit, rate: it.rate, amount: it.amount })
				).join("") || grn_item_row({})
			);
		});
	};
	on_pick(modal, "#grn_po", "purchase_order", (rec) => load_po(rec.name));
	if (po_name && !existing) load_po(po_name);

	on_pick(modal, ".grn-item", "item", function (rec, $el) {
		const row = $el.closest("tr");
		fetch_item(rec.name, function (it) {
			set_unit(row.find(".grn-unit"), it.unit);
			set_val(row.find(".grn-per"), it.qty_per_pack);
			set_val(row.find(".grn-rate"), it.last_purchase_rate);
		});
	});

	modal.find("#btn-save-grn").on("click", function () {
		const items = [];
		$("#grn-items-body tr").each(function () {
			const item = $(this).find(".grn-item").val();
			if (!item) return;
			items.push({
				item: item,
				packs: $(this).find(".grn-packs").val(),
				qty_per_pack: $(this).find(".grn-per").val(),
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
		if (!data.supplier || !items.length) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Supplier and at least one item are required." });
			return;
		}
		call_api("create_grn", { data: data }, function (res) {
			frappe.show_alert({ message: "GRN saved!", indicator: "green" });
			invalidate_lookup("grn", "supplier", "warehouse");
			modal.remove();
			if ($("#grn-table").length) load_grn_list({});
		});
	});
}

function grn_item_row(item) {
	return `<tr>
		<td>${item_row_select_input("grn-item", item.item || "")}</td>
		${pack_row_cells("grn", item)}
		<td><input class="td-input grn-qo" type="number" value="${esc(item.qty_ordered || "")}" style="width:70px"></td>
		<td><input class="td-input grn-qr pk-qty" type="number" value="${esc(item.qty_received || "")}" style="width:70px"></td>
		<td>${unit_row_select("grn-unit", item.unit)}</td>
		<td><input class="td-input grn-rate" type="number" value="${esc(item.rate || "")}" style="width:80px"></td>
		<td><input class="td-input grn-amount" type="number" value="${esc(item.amount || "")}" style="width:90px" readonly></td>
		<td><button class="td-btn td-btn-sm td-btn-danger grn-del-row" type="button">&times;</button></td>
	</tr>`;
}

function render_purchase_return_list() {
	$("#pur-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Purchase Returns</span>
				<button class="td-btn td-btn-success" id="btn-add-pr">+ Create Return</button>
			</div>
			${render_filter_bar([
				{ id: "prf_supplier", label: "Supplier", type: "text", kind: "supplier" },
				{ id: "prf_from", label: "From Date", type: "date" },
				{ id: "prf_to", label: "To Date", type: "date" },
			])}
			<div id="pr-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-pr").on("click", function () { open_purchase_return_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_purchase_returns(get_filter_values(["prf_supplier", "prf_from", "prf_to"]));
	});
	load_purchase_returns({});
}

function load_purchase_returns(filters) {
	call_api("get_purchase_returns", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "Return No" },
			{ key: "supplier_name", label: "Supplier", fallback: "supplier" },
			{ key: "posting_date", label: "Date" },
			{ key: "item", label: "Item" },
			{ key: "total_qty", label: "Qty", type: "qty" },
			{ key: "total_amount", label: "Amount", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#pr-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('purchase_return','${row.name}')">Submit</button>` : ""}
			`, "Textile Purchase Return")
		);
	});
}

function open_purchase_return_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("GRN", link_input("pretr_grn", "grn", "Pick a GRN to load supplier & items", ""))}
			${field_row("Supplier *", link_input("pretr_supplier", "supplier", "Search or type supplier", ""))}
			${field_row("Item *", item_select_input("pretr_item", ""))}
			${field_row("Quantity *", num_input("pretr_qty", "Quantity", "", true))}
			${field_row("Rate", num_input("pretr_rate", "Rate", ""))}
			${field_row("Reason", text_input("pretr_reason", "Reason", ""))}
			${field_row("Date", date_input("pretr_date"))}
		</div>
		<div class="td-fetch-hint" id="pretr_hint"></div>
	`;
	const modal = open_modal("Purchase Return", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-pretr">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	let grn_items = [];
	on_pick(modal, "#pretr_grn", "grn", function (rec) {
		fetch_doc("Textile GRN", rec.name, function (doc) {
			grn_items = doc.items || [];
			$("#pretr_supplier").val(doc.supplier_name || doc.supplier);
			const first = grn_items[0];
			if (first) {
				$("#pretr_item").val(first.item);
				set_val("#pretr_qty", first.qty_received);
				set_val("#pretr_rate", first.rate);
			}
			$("#pretr_hint").html(
				grn_items.length
					? "GRN items: " + grn_items.map((i) => `<strong>${esc(i.item)}</strong> (${fmt_qty(i.qty_received)} @ ${fmt_currency(i.rate)})`).join(", ")
					: ""
			);
		});
	});
	on_pick(modal, "#pretr_item", "item", function (rec) {
		const line = grn_items.find((i) => i.item === rec.name);
		if (line) {
			set_val("#pretr_qty", line.qty_received);
			set_val("#pretr_rate", line.rate);
		} else {
			fetch_item(rec.name, (it) => set_val("#pretr_rate", it.last_purchase_rate));
		}
	});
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
		if (!data.supplier || !qty) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Supplier and Quantity are required." });
			return;
		}
		call_api("create_purchase_return", { data: data }, function (res) {
			frappe.show_alert({ message: "Purchase Return saved!", indicator: "green" });
			modal.remove();
			if ($("#pr-table").length) load_purchase_returns({});
		});
	});
}

function render_supplier_ledger_tab() {
	$("#pur-subtab-content").html(`
		<div class="td-section">
			<h3>Supplier Ledger</h3>
			${render_filter_bar([
				{ id: "sl_supplier", label: "Supplier", type: "text", kind: "supplier" },
				{ id: "sl_from", label: "From Date", type: "date" },
				{ id: "sl_to", label: "To Date", type: "date" },
			])}
			<div id="supplier-ledger-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		load_supplier_ledger(get_filter_values(["sl_supplier", "sl_from", "sl_to"]));
	});
	load_supplier_ledger({});
}

function load_supplier_ledger(filters) {
	call_api("get_supplier_ledger", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "supplier_name", label: "Supplier", fallback: "supplier" },
			{ key: "voucher_type", label: "Voucher Type", type: "voucher" },
			{ key: "voucher_no", label: "Voucher No" },
			{ key: "against_voucher", label: "Against" },
			{ key: "debit", label: "Debit (Paid)", type: "currency" },
			{ key: "credit", label: "Credit (Bill)", type: "currency" },
			{ key: "balance", label: "Balance (We Owe)", type: "currency", total: false },
			{ key: "remarks", label: "Remarks" },
		];
		$("#supplier-ledger-table").html(render_table(cols, data, null, (row) => voucher_link(row, "Textile Supplier Ledger"), { totals: true }));
	});
}

function render_pending_payments() {
	$("#pur-subtab-content").html(`
		<div class="td-section">
			<h3>Pending Supplier Payments</h3>
			${render_filter_bar([
				{ id: "pp_supplier", label: "Supplier / PO No", type: "text", kind: "supplier" },
				{ id: "pp_from", label: "From Date", type: "date" },
				{ id: "pp_to", label: "To Date", type: "date" },
			])}
			<div id="pending-payments-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		load_pending_payments(get_filter_values(["pp_supplier", "pp_from", "pp_to"]));
	});
	load_pending_payments({});
}

function load_pending_payments(filters) {
	call_api("get_pending_payments", { filters: filters }, function (data) {
		const cols = [
			{ key: "supplier_name", label: "Supplier", fallback: "supplier" },
			{ key: "voucher_type", label: "Bill Type", type: "voucher" },
			{ key: "voucher_no", label: "PO / GRN No" },
			{ key: "posting_date", label: "Date" },
			{ key: "total_amount", label: "Total", type: "currency" },
			{ key: "paid_amount", label: "Paid", type: "currency" },
			{ key: "pending_amount", label: "Pending", type: "currency" },
			{ key: "aging_days", label: "Aging Days" },
		];
		$("#pending-payments-table").html(render_table(cols, data, null, (row) => voucher_link(row), { totals: true }));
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
		{ id: "customer_ledger", label: "Client Ledger" },
		{ id: "outstanding_receivables", label: "Outstanding" },
	];
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Sales Module</h2>
			${render_subtabs(subtabs, _sal_subtab)}
			<div id="sal-subtab-content"></div>
		</div>
	`);
	bind_subtabs(function (sub) {
		_sal_subtab = sub;
		render_sal_subtab(sub);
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
				{ id: "si_customer", label: "Client", type: "text", kind: "client" },
				{ id: "si_search", label: "Invoice No / System ID", type: "text" },
				{ id: "si_status", label: "Status", type: "select", options: ["Draft", "Submitted", "Paid", "Partial", "Unpaid", "Cancelled"] },
				{ id: "si_from", label: "From Date", type: "date" },
				{ id: "si_to", label: "To Date", type: "date" },
			])}
			<div id="si-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-si").on("click", function () { open_sale_invoice_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_sales_invoices(get_filter_values(["si_customer", "si_search", "si_status", "si_from", "si_to"]));
	});
	load_sales_invoices({});
}

function load_sales_invoices(filters) {
	call_api("get_sales_invoices", { filters: filters }, function (data) {
		const cols = [
			{ key: "invoice_no", label: "Invoice No", fallback: "name" },
			{ key: "name", label: "System ID" },
			{ key: "customer_name", label: "Client", fallback: "customer" },
			{ key: "posting_date", label: "Date" },
			{ key: "total_packs", label: "Packs", type: "qty" },
			{ key: "grand_total", label: "Grand Total", type: "currency" },
			{ key: "outstanding_amount", label: "Outstanding", type: "currency" },
			{ key: "payment_status", label: "Payment", type: "badge" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#si-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_sales_invoice('${row.name}')">Edit</button>` : ""}
				<button class="td-btn td-btn-sm td-btn-primary" onclick="print_sales_invoice('${row.name}')">Print</button>
				${row.status !== "Cancelled" ? `<button class="td-btn td-btn-sm td-btn-secondary" onclick="edit_invoice_no('${row.name}', '${js_str(row.invoice_no || row.name)}')">Inv No</button>` : ""}
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('sales_invoice','${row.name}')">Submit</button>` : ""}
				${row.payment_status !== "Paid" && row.status === "Submitted" ? `<button class="td-btn td-btn-sm td-btn-info" onclick="open_receive_payment_modal('${row.name}', '${js_str(row.customer_name || row.customer)}', ${parseFloat(row.outstanding_amount) || 0})">Receive Payment</button>` : ""}
				${row.payment_status !== "Paid" && row.status === "Submitted" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="mark_invoice_paid('${row.name}')">Mark Paid</button>` : ""}
				${row.status === "Submitted" ? `<button class="td-btn td-btn-sm td-btn-danger" onclick="cancel_doc('sales_invoice','${row.name}')">Cancel</button>` : ""}
			`, "Textile Sales Invoice")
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
			invalidate_lookup("sales_invoice");
			load_sales_invoices({});
		});
	});
}

function open_sale_invoice_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid">
			${field_row("Invoice No (printed)", text_input("si_invoice_no", name ? name : "Auto: same as system ID (TINV-YYYY-#####)", d.invoice_no || ""))}
			${field_row("Client *", link_input("si_customer", "client", "Search client or type a new name", d.customer_name || d.customer))}
			${field_row("Date", date_input("si_date", d.posting_date))}
			${field_row("Due Date", date_input("si_due", d.due_date))}
			${field_row("Remarks", textarea_input("si_remarks", d.remarks))}
		</div>
		<div class="td-fetch-hint" id="si_inv_hint"></div>
		<div class="td-fetch-hint" id="si_client_hint"></div>
		<h4 style="margin:12px 0 8px">Items</h4>
		<div class="td-scroll-x"><table class="td-table">
			<thead><tr><th>Item</th><th>GSM</th><th>Width</th><th>Packs</th><th>Qty/Pack</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Amount</th><th></th></tr></thead>
			<tbody id="si-items-body">
				${(d.items && d.items.length ? d.items : [{}]).map((item, idx) => si_item_row(idx, item)).join("")}
			</tbody>
		</table></div>
		<button class="td-btn td-btn-sm td-btn-primary" id="btn-add-si-item" style="margin-top:6px">+ Add Row</button>
		<div class="td-form-grid" style="margin-top:10px">
			${field_row("Tax Amount", num_input("si_tax", "Tax", d.tax_amount))}
			${field_row("Discount", num_input("si_discount", "Discount", d.discount_amount))}
		</div>
	`;
	const modal = open_modal(name ? `Edit Sales Invoice ${name}` : "Create Sales Invoice", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-si">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-add-si-item").on("click", function () {
		const idx = $("#si-items-body tr").length;
		$("#si-items-body").append(si_item_row(idx, {}));
	});
	bind_si_item_calc();
	bind_invoice_no_check(modal, "#si_invoice_no", "#si_inv_hint", name);
	// Client picked → show balance info.
	on_pick(modal, "#si_customer", "client", function (rec) {
		call_api("get_customer_outstanding", { customer: rec.name }, function (o) {
			$("#si_client_hint").html(
				`Client <strong>${esc(rec.value)}</strong> (${esc(rec.name)}) · Outstanding: <strong>Rs. ${fmt_currency((o || {}).outstanding)}</strong>`
			);
		});
	});
	// Item picked → GSM / width / unit / last sale rate + stock info.
	on_pick(modal, ".si-item", "item", function (rec, $el) {
		const row = $el.closest("tr");
		fetch_item(rec.name, function (it) {
			set_val(row.find(".si-gsm"), it.gsm);
			set_val(row.find(".si-width"), it.width);
			set_unit(row.find(".si-unit"), it.unit);
			set_val(row.find(".si-per"), it.qty_per_pack);
			set_val(row.find(".si-rate"), it.last_sale_rate || it.stock_rate);
			$el.attr("title", `In stock: ${fmt_qty(it.inventory_qty)} ${it.unit || ""} · ${fmt_qty(it.inventory_packs)} packs`);
		});
	});
	modal.find("#btn-save-si").on("click", function () {
		const items = [];
		$("#si-items-body tr").each(function () {
			const item = $(this).find(".si-item").val();
			if (!item) return;
			items.push({
				item: item,
				gsm: $(this).find(".si-gsm").val(),
				width: $(this).find(".si-width").val(),
				packs: $(this).find(".si-packs").val(),
				qty_per_pack: $(this).find(".si-per").val(),
				qty: $(this).find(".si-qty").val(),
				unit: $(this).find(".si-unit").val(),
				rate: $(this).find(".si-rate").val(),
				amount: $(this).find(".si-amount").val(),
			});
		});
		if ($("#si_invoice_no").data("td-dup")) {
			frappe.msgprint({ title: "Duplicate Invoice No", indicator: "red", message: $("#si_inv_hint").text() });
			return;
		}
		const data = {
			invoice_no: ($("#si_invoice_no").val() || "").trim(),
			customer: $("#si_customer").val(),
			posting_date: $("#si_date").val(),
			due_date: $("#si_due").val(),
			tax_amount: $("#si_tax").val(),
			discount_amount: $("#si_discount").val(),
			remarks: $("#si_remarks").val(),
			items: items,
		};
		if (!data.customer) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Client is required." });
			return;
		}
		if (!items.length) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Add at least one item." });
			return;
		}
		const method = name ? "update_sales_invoice" : "create_sales_invoice";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Sales Invoice saved!", indicator: "green" });
			invalidate_lookup("client", "sales_invoice");
			modal.remove();
			if ($("#si-table").length) load_sales_invoices({});
		});
	});
}

function si_item_row(idx, item) {
	return `<tr>
		<td>${item_row_select_input("si-item", item.item || "")}</td>
		<td><input class="td-input si-gsm" type="number" value="${esc(item.gsm || "")}" style="width:60px"></td>
		<td><input class="td-input si-width" type="number" value="${esc(item.width || "")}" style="width:60px"></td>
		${pack_row_cells("si", item)}
		<td><input class="td-input si-qty pk-qty" type="number" value="${esc(item.qty || "")}" style="width:70px"></td>
		<td>${unit_row_select("si-unit", item.unit)}</td>
		<td><input class="td-input si-rate" type="number" value="${esc(item.rate || "")}" style="width:80px"></td>
		<td><input class="td-input si-amount" type="number" value="${esc(item.amount || "")}" style="width:90px" readonly></td>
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

// Printed invoice number: live duplicate check while typing.
function bind_invoice_no_check(scope, input_sel, hint_sel, current_name) {
	let timer = null;
	$(scope).on("input", input_sel, function () {
		const $in = $(this);
		const val = ($in.val() || "").trim();
		clearTimeout(timer);
		$in.removeData("td-dup").removeClass("td-input-error");
		$(hint_sel).html(val ? "" : "Leave empty to print the system ID.");
		if (!val) return;
		timer = setTimeout(function () {
			frappe.call({
				method: "textile_app.api.dashboard.check_invoice_no",
				args: { invoice_no: val, name: current_name || null },
				callback: function (r) {
					if (($in.val() || "").trim() !== val) return;
					const res = r.message || {};
					if (res.ok) {
						$(hint_sel).html(`Invoice No <strong>${esc(val)}</strong> is available.`);
					} else {
						$in.data("td-dup", true).addClass("td-input-error");
						$(hint_sel).html(`<span class="td-text-danger">Invoice No <strong>${esc(val)}</strong> is already used by ${esc(res.used_by)}.</span>`);
					}
				},
			});
		}, 350);
	});
}

// Change the printed Invoice No of an existing invoice (draft or submitted).
function edit_invoice_no(name, current, on_done) {
	const modal = open_modal("Edit Invoice No", `
		<div class="td-info-row">System ID: <strong>${esc(name)}</strong> (never changes)</div>
		${field_row("Invoice No (printed) *", text_input("ein_no", "Invoice No", current || name, true))}
		<div class="td-fetch-hint" id="ein_hint"></div>
	`, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-ein">Save</button>
	`);
	bind_invoice_no_check(modal, "#ein_no", "#ein_hint", name);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-save-ein").on("click", function () {
		const val = ($("#ein_no").val() || "").trim();
		if (!val) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Invoice No is required." });
			return;
		}
		if ($("#ein_no").data("td-dup")) {
			frappe.msgprint({ title: "Duplicate Invoice No", indicator: "red", message: $("#ein_hint").text() });
			return;
		}
		call_api("set_sales_invoice_no", { name: name, invoice_no: val }, function (res) {
			frappe.show_alert({ message: res.message || "Invoice No updated", indicator: "green" });
			invalidate_lookup("sales_invoice");
			modal.remove();
			if (on_done) on_done(res);
			else if ($("#si-table").length) load_sales_invoices({});
		});
	});
}

function edit_sales_invoice(name) {
	call_api("get_doc_details", { doctype: "Textile Sales Invoice", name: name }, function (doc) {
		open_sale_invoice_modal(name, doc);
	});
}

function open_receive_payment_modal(invoice_name, customer, outstanding) {
	const body = `
		<div class="td-form-grid">
			<div class="td-info-row">Invoice: <strong>${invoice_name}</strong> &nbsp;|&nbsp; Outstanding: <strong>Rs. ${fmt_currency(outstanding)}</strong></div>
			${field_row("Client", `<input class="td-input" value="${esc(customer)}" readonly>`)}
			${field_row("Amount *", num_input("pay_amount", "Amount", outstanding, true))}
			${field_row("Received In", select_input("pay_from", ["Cash", "Bank"], "Cash"))}
			${field_row("Date", date_input("pay_date"))}
			${field_row("Reference", text_input("pay_ref", "Reference No", ""))}
			${field_row("Remarks", textarea_input("pay_remarks"))}
		</div>
	`;
	const modal = open_modal("Receive Client Payment", body, `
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
			amount: amount,
			paid_from: $("#pay_from").val(),
			posting_date: $("#pay_date").val(),
			reference_no: $("#pay_ref").val(),
			remarks: $("#pay_remarks").val(),
		};
		call_api("receive_customer_payment", { data: data }, function (res) {
			frappe.show_alert({ message: "Payment received!", indicator: "green" });
			invalidate_lookup("sales_invoice");
			modal.remove();
			if ($("#si-table").length) load_sales_invoices({});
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
			${render_filter_bar([
				{ id: "srf_customer", label: "Client", type: "text", kind: "client" },
				{ id: "srf_from", label: "From Date", type: "date" },
				{ id: "srf_to", label: "To Date", type: "date" },
			])}
			<div id="sr-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-sr").on("click", function () { open_sales_return_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_sales_returns(get_filter_values(["srf_customer", "srf_from", "srf_to"]));
	});
	load_sales_returns({});
}

function load_sales_returns(filters) {
	call_api("get_sales_returns", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "Return No" },
			{ key: "customer_name", label: "Client", fallback: "customer" },
			{ key: "posting_date", label: "Date" },
			{ key: "item", label: "Item" },
			{ key: "total_qty", label: "Qty", type: "qty" },
			{ key: "total_amount", label: "Amount", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#sr-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="submit_doc('sales_return','${row.name}')">Submit</button>` : ""}
			`, "Textile Sales Return")
		);
	});
}

function open_sales_return_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Sales Invoice", link_input("sretr_invoice", "sales_invoice", "Pick an invoice to load client & items", ""))}
			${field_row("Client *", link_input("sretr_customer", "client", "Search client", ""))}
			${field_row("Item *", item_select_input("sretr_item", ""))}
			${field_row("Quantity *", num_input("sretr_qty", "Quantity", "", true))}
			${field_row("Rate", num_input("sretr_rate", "Rate", ""))}
			${field_row("Reason", text_input("sretr_reason", "Reason", ""))}
			${field_row("Date", date_input("sretr_date"))}
		</div>
		<div class="td-fetch-hint" id="sretr_hint"></div>
	`;
	const modal = open_modal("Sales Return", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-sretr">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	let inv_items = [];
	on_pick(modal, "#sretr_invoice", "sales_invoice", function (rec) {
		fetch_doc("Textile Sales Invoice", rec.name, function (doc) {
			inv_items = doc.items || [];
			$("#sretr_customer").val(doc.customer_name || doc.customer);
			const first = inv_items[0];
			if (first) {
				$("#sretr_item").val(first.item);
				set_val("#sretr_qty", first.qty);
				set_val("#sretr_rate", first.rate);
			}
			$("#sretr_hint").html(
				inv_items.length
					? "Invoice items: " + inv_items.map((i) => `<strong>${esc(i.item)}</strong> (${fmt_qty(i.qty)} @ ${fmt_currency(i.rate)})`).join(", ")
					: ""
			);
		});
	});
	on_pick(modal, "#sretr_item", "item", function (rec) {
		const line = inv_items.find((i) => i.item === rec.name);
		if (line) {
			set_val("#sretr_qty", line.qty);
			set_val("#sretr_rate", line.rate);
		} else {
			fetch_item(rec.name, (it) => set_val("#sretr_rate", it.last_sale_rate));
		}
	});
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
		if (!data.customer || !qty) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Client and Quantity are required." });
			return;
		}
		call_api("create_sales_return", { data: data }, function (res) {
			frappe.show_alert({ message: "Sales Return saved!", indicator: "green" });
			modal.remove();
			if ($("#sr-table").length) load_sales_returns({});
		});
	});
}

function render_customer_ledger_tab() {
	$("#sal-subtab-content").html(`
		<div class="td-section">
			<h3>Client Ledger</h3>
			${render_filter_bar([
				{ id: "cl_customer", label: "Client", type: "text", kind: "client" },
				{ id: "cl_from", label: "From Date", type: "date" },
				{ id: "cl_to", label: "To Date", type: "date" },
			])}
			<div id="customer-ledger-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		load_customer_ledger(get_filter_values(["cl_customer", "cl_from", "cl_to"]));
	});
	load_customer_ledger({});
}

function load_customer_ledger(filters) {
	call_api("get_customer_ledger", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "customer_name", label: "Client", fallback: "customer" },
			{ key: "voucher_type", label: "Voucher Type", type: "voucher" },
			{ key: "voucher_no", label: "Voucher No" },
			{ key: "against_voucher", label: "Against" },
			{ key: "debit", label: "Debit (Bill)", type: "currency" },
			{ key: "credit", label: "Credit (Received)", type: "currency" },
			{ key: "balance", label: "Balance (Due)", type: "currency", total: false },
			{ key: "remarks", label: "Remarks" },
		];
		$("#customer-ledger-table").html(render_table(cols, data, null, (row) => voucher_link(row, "Textile Customer Ledger"), { totals: true }));
	});
}

function render_outstanding_receivables() {
	$("#sal-subtab-content").html(`
		<div class="td-section">
			<h3>Outstanding Receivables</h3>
			${render_filter_bar([
				{ id: "or_customer", label: "Client / Invoice No", type: "text", kind: "client" },
				{ id: "or_from", label: "From Date", type: "date" },
				{ id: "or_to", label: "To Date", type: "date" },
			])}
			<div id="outstanding-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-apply-filter").on("click", function () {
		load_outstanding_receivables(get_filter_values(["or_customer", "or_from", "or_to"]));
	});
	load_outstanding_receivables({});
}

function load_outstanding_receivables(filters) {
	call_api("get_outstanding_receivables", { filters: filters }, function (data) {
		const cols = [
			{ key: "customer_name", label: "Client", fallback: "customer" },
			{ key: "invoice_no", label: "Invoice No", fallback: "name" },
			{ key: "posting_date", label: "Invoice Date" },
			{ key: "due_date", label: "Due Date" },
			{ key: "grand_total", label: "Total", type: "currency" },
			{ key: "paid_amount", label: "Received", type: "currency" },
			{ key: "outstanding_amount", label: "Outstanding", type: "currency" },
			{ key: "aging_days", label: "Aging Days" },
			{ key: "payment_status", label: "Status", type: "badge" },
		];
		$("#outstanding-table").html(render_table(cols, data, null, (row) => voucher_link(row), { totals: true }));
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
							<button class="td-btn td-btn-primary td-search-btn" id="btn-dead-stock">Search</button>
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
			{ key: "packs", label: "Packs", type: "qty" },
			{ key: "reorder_level", label: "Reorder Level", type: "qty" },
			{ key: "shortage_qty", label: "Shortage", type: "qty" },
			{ key: "warehouse", label: "Warehouse" },
			{ key: "supplier", label: "Supplier" },
		];
		$("#low-stock-alert-table").html(render_table(cols, data, null, (row) => ["Textile Item", row.item_code]));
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
	bind_subtabs(function (sub) {
		_acc_subtab = sub;
		render_acc_subtab(sub);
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

function render_summary_strip(target, cards) {
	$(target).html(cards.map((c) => `
		<div class="td-card ${c.color || ""}">
			<div class="td-card-label">${c.label}</div>
			<div class="td-card-value">${c.value}</div>
		</div>`).join(""));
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
				{ id: "cb_party", label: "Party", type: "text", kind: "party" },
				{ id: "cb_entry_type", label: "Type", type: "select", options: ["Cash In", "Cash Out"] },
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
		load_cash_book(get_filter_values(["cb_party", "cb_entry_type", "cb_from", "cb_to"]));
	});
	load_cash_book({});
}

function load_cash_book(filters) {
	call_api("get_cash_book", { filters: filters }, function (data) {
		const summary = data.summary || {};
		render_summary_strip("#cash-summary", [
			{ label: "Opening Cash", value: "Rs. " + fmt_currency(summary.opening) },
			{ label: "Cash In", value: "Rs. " + fmt_currency(summary.total_in), color: "td-card-green" },
			{ label: "Cash Out", value: "Rs. " + fmt_currency(summary.total_out), color: "td-card-red" },
			{ label: "Closing Cash", value: "Rs. " + fmt_currency(summary.closing), color: "td-card-blue" },
		]);
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "entry_type", label: "Type" },
			{ key: "party_type", label: "Party Type", type: "term" },
			{ key: "party", label: "Party" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "reference_no", label: "Reference" },
			{ key: "voucher_type", label: "Created By", type: "voucher" },
			{ key: "remarks", label: "Remarks" },
		];
		$("#cash-book-table").html(render_table(cols, data.entries || [], null, (row) => voucher_link(row, "Textile Cash Book", "voucher_type", "reference_no")));
	});
}

// Party type select drives which list the Party field searches.
function bind_party_type(modal, type_sel, party_sel) {
	const apply = () => set_link_kind(modal.find(party_sel), PARTY_KIND[modal.find(type_sel).val()]);
	modal.on("change", type_sel, apply);
	apply();
}

function open_cash_entry_modal(entry_type) {
	const is_in = entry_type === "Cash In";
	const p = is_in ? "ci" : "co";
	const body = `
		<div class="td-form-grid">
			${field_row("Amount *", num_input(`${p}_amount`, "Amount", "", true))}
			${field_row("Party Type", select_input(`${p}_party_type`, PARTY_TYPE_OPTIONS, is_in ? "Customer" : "Supplier"))}
			${field_row("Party", `<input type="text" class="td-input" id="${p}_party" placeholder="Search or type party" autocomplete="off">`)}
			${is_in ? field_row("Account", text_input("ci_account", "Account", "Cash")) : ""}
			${field_row("Date", date_input(`${p}_date`))}
			${field_row("Reference", link_input(`${p}_ref`, is_in ? "sales_invoice" : "purchase_order", "Reference No (invoice / PO)", ""))}
			${field_row("Remarks", textarea_input(`${p}_remarks`))}
		</div>
		<div class="td-fetch-hint" id="${p}_hint"></div>
	`;
	const modal = open_modal(entry_type, body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn ${is_in ? "td-btn-success" : "td-btn-danger"}" id="btn-save-${p}">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	bind_party_type(modal, `#${p}_party_type`, `#${p}_party`);
	// Reference picked → party + amount due.
	on_pick(modal, `#${p}_ref`, null, function (rec) {
		const party = rec.customer_name || rec.supplier_name;
		if (party) $(`#${p}_party`).val(party);
		const due = is_in ? rec.outstanding_amount : rec.pending_amount;
		set_val(`#${p}_amount`, due);
		$(`#${p}_hint`).html(`${esc(rec.value)} · ${esc(rec.label || "")}`);
	});
	modal.find(`#btn-save-${p}`).on("click", function () {
		const data = {
			entry_type: entry_type,
			amount: $(`#${p}_amount`).val(),
			party_type: $(`#${p}_party_type`).val(),
			party: $(`#${p}_party`).val(),
			posting_date: $(`#${p}_date`).val(),
			reference_no: $(`#${p}_ref`).val(),
			remarks: $(`#${p}_remarks`).val(),
		};
		if (is_in) data.account = $("#ci_account").val();
		call_api("create_cash_entry", { data: data }, function (res) {
			frappe.show_alert({ message: `${entry_type} saved!`, indicator: "green" });
			modal.remove();
			if ($("#cash-book-table").length) load_cash_book({});
		});
	});
}

function open_cash_in_modal() {
	open_cash_entry_modal("Cash In");
}

function open_cash_out_modal() {
	open_cash_entry_modal("Cash Out");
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
				{ id: "bb_party", label: "Party", type: "text", kind: "party" },
				{ id: "bb_entry_type", label: "Type", type: "select", options: ["Deposit", "Withdrawal"] },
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
		load_bank_book(get_filter_values(["bb_party", "bb_entry_type", "bb_from", "bb_to"]));
	});
	load_bank_book({});
}

function load_bank_book(filters) {
	call_api("get_bank_book", { filters: filters }, function (data) {
		const summary = data.summary || {};
		render_summary_strip("#bank-summary", [
			{ label: "Opening Balance", value: "Rs. " + fmt_currency(summary.opening) },
			{ label: "Deposits", value: "Rs. " + fmt_currency(summary.total_in), color: "td-card-green" },
			{ label: "Withdrawals", value: "Rs. " + fmt_currency(summary.total_out), color: "td-card-red" },
			{ label: "Closing Balance", value: "Rs. " + fmt_currency(summary.closing), color: "td-card-blue" },
		]);
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "entry_type", label: "Type" },
			{ key: "bank_account", label: "Bank Account" },
			{ key: "party", label: "Party" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "reference_no", label: "Reference" },
			{ key: "voucher_type", label: "Created By", type: "voucher" },
		];
		$("#bank-book-table").html(render_table(cols, data.entries || [], null, (row) => voucher_link(row, "Textile Bank Book", "voucher_type", "reference_no")));
	});
}

function open_bank_entry_modal(entry_type) {
	const body = `
		<div class="td-form-grid">
			${field_row("Bank Account *", link_input("be_bank", "bank_account", "Bank Account", ""))}
			${field_row("Amount *", num_input("be_amount", "Amount", "", true))}
			${field_row("Party", link_input("be_party", "party", "Client / Supplier / Employee", ""))}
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
		if (!data.bank_account) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Bank Account is required." });
			return;
		}
		call_api("create_bank_entry", { data: data }, function (res) {
			frappe.show_alert({ message: "Bank entry saved!", indicator: "green" });
			invalidate_lookup("bank_account");
			modal.remove();
			if ($("#bank-book-table").length) load_bank_book({});
		});
	});
}

const EXPENSE_CATEGORIES = ["Electricity", "Rent", "Salaries", "Fuel", "Internet", "Office Expense", "Transport", "Other"];

function render_expenses() {
	$("#acc-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Expenses</span>
				<button class="td-btn td-btn-success" id="btn-add-expense">+ Add Expense</button>
			</div>
			${render_filter_bar([
				{ id: "exp_search", label: "Vendor / Person", type: "text", kind: "supplier" },
				{ id: "exp_category", label: "Category", type: "select", options: EXPENSE_CATEGORIES },
				{ id: "exp_from", label: "From Date", type: "date" },
				{ id: "exp_to", label: "To Date", type: "date" },
			])}
			<div id="expense-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-expense").on("click", function () { open_expense_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_expenses(get_filter_values(["exp_search", "exp_category", "exp_from", "exp_to"]));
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
		$("#expense-table").html(render_table(cols, data, null, "Textile Expense"));
	});
}

function open_expense_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Category *", select_input("exp_cat", EXPENSE_CATEGORIES, "Other"))}
			${field_row("Amount *", num_input("exp_amount", "Amount", "", true))}
			${field_row("Paid From", select_input("exp_paid_from", ["Cash", "Bank"], "Cash"))}
			${field_row("Vendor / Person", link_input("exp_vendor", "party", "Vendor or Person", ""))}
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
	// Employee picked as the person → salary expense suggestion.
	on_pick(modal, "#exp_vendor", "party", function (rec) {
		if (rec.party_type === "Employee") {
			$("#exp_cat").val("Salaries");
			set_val("#exp_amount", rec.salary);
		}
	});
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
			if ($("#expense-table").length) load_expenses({});
		});
	});
}

const PAYMENT_TYPE_OPTIONS = [
	{ value: "Customer Receipt", label: "Client Receipt" },
	{ value: "Supplier Payment", label: "Supplier Payment" },
	{ value: "Expense Payment", label: "Expense Payment" },
	{ value: "Salary Payment", label: "Salary Payment" },
	{ value: "Other", label: "Other" },
];
const PAYMENT_TYPE_PARTY = {
	"Customer Receipt": "Customer",
	"Supplier Payment": "Supplier",
	"Salary Payment": "Employee",
	"Expense Payment": "Other",
	Other: "Other",
};

function render_payment_entries() {
	$("#acc-subtab-content").html(`
		<div class="td-section">
			<div class="td-section-header">
				<span>Payment Entries</span>
				<button class="td-btn td-btn-success" id="btn-add-pe">+ Add Payment</button>
			</div>
			${render_filter_bar([
				{ id: "pef_party", label: "Party", type: "text", kind: "party" },
				{ id: "pef_payment_type", label: "Payment Type", type: "select", options: PAYMENT_TYPE_OPTIONS },
				{ id: "pef_from", label: "From Date", type: "date" },
				{ id: "pef_to", label: "To Date", type: "date" },
			])}
			<div id="pe-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-pe").on("click", function () { open_payment_entry_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_payment_entries(get_filter_values(["pef_party", "pef_payment_type", "pef_from", "pef_to"]));
	});
	load_payment_entries({});
}

function load_payment_entries(filters) {
	call_api("get_payment_entries", { filters: filters }, function (data) {
		const cols = [
			{ key: "posting_date", label: "Date" },
			{ key: "payment_type", label: "Type", type: "term" },
			{ key: "party_type", label: "Party Type", type: "term" },
			{ key: "party", label: "Party" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "paid_from", label: "Cash / Bank" },
			{ key: "reference_no", label: "Reference" },
		];
		$("#pe-table").html(render_table(cols, data, null, "Textile Payment Entry"));
	});
}

function open_payment_entry_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Payment Type", select_input("pe_type", PAYMENT_TYPE_OPTIONS, "Customer Receipt"))}
			${field_row("Party Type", select_input("pe_party_type", PARTY_TYPE_OPTIONS, "Customer"))}
			${field_row("Party", `<input type="text" class="td-input" id="pe_party" placeholder="Search or type party" autocomplete="off">`)}
			${field_row("Reference", `<input type="text" class="td-input" id="pe_ref" placeholder="Invoice / PO No" autocomplete="off">`)}
			${field_row("Amount *", num_input("pe_amount", "Amount", "", true))}
			${field_row("Cash / Bank", select_input("pe_paid_from", ["Cash", "Bank"], "Cash"))}
			${field_row("Bank Account", text_input("pe_paid_to", "Bank account (if Bank)", ""))}
			${field_row("Date", date_input("pe_date"))}
			${field_row("Remarks", textarea_input("pe_remarks"))}
		</div>
		<div class="td-fetch-hint" id="pe_hint"></div>
	`;
	const modal = open_modal("Add Payment Entry", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-pe">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	const ref_kind = () => ({ Customer: "sales_invoice", Supplier: "purchase_order" })[$("#pe_party_type").val()];
	const sync_ref = () => set_link_kind(modal.find("#pe_ref"), ref_kind());
	modal.on("change", "#pe_type", function () {
		$("#pe_party_type").val(PAYMENT_TYPE_PARTY[$(this).val()] || "Other").trigger("change");
	});
	modal.on("change", "#pe_party_type", sync_ref);
	bind_party_type(modal, "#pe_party_type", "#pe_party");
	sync_ref();
	// Reference picked → party + amount still due on that invoice / PO.
	on_pick(modal, "#pe_ref", null, function (rec) {
		const party = rec.customer_name || rec.supplier_name;
		if (party) $("#pe_party").val(party);
		set_val("#pe_amount", rec.outstanding_amount !== undefined ? rec.outstanding_amount : rec.pending_amount);
		$("#pe_hint").html(`${esc(rec.value)} · ${esc(rec.label || "")}`);
	});
	// Employee picked for a salary payment → basic salary.
	on_pick(modal, "#pe_party", null, function (rec) {
		if ($("#pe_party_type").val() === "Employee") set_val("#pe_amount", rec.salary);
	});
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
			invalidate_lookup("purchase_order");
			modal.remove();
			if ($("#pe-table").length) load_payment_entries({});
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

function fin_row(label, amount, cls) {
	const neg = (parseFloat(amount) || 0) < 0;
	return `<tr class="${cls || ""}"><td>${label}</td><td class="td-amount${neg ? " td-neg" : ""}">${neg ? "- " : ""}Rs. ${fmt_currency(Math.abs(amount || 0))}</td></tr>`;
}

function fin_section(title) {
	return `<tr class="td-report-section"><td colspan="2"><strong>${title}</strong></td></tr>`;
}

function fin_total(label, amount, cls) {
	return fin_row(`<strong>${label}</strong>`, amount, "td-report-total " + (cls || ""));
}

function fin_print_button() {
	return `<button class="td-btn td-btn-primary" onclick="print_section('financial-report-content')" style="margin-top:10px">Print</button>`;
}

function fin_period(filters) {
	return `${filters.from_date ? frappe.datetime.str_to_user(filters.from_date) : "Start"} to ${filters.to_date ? frappe.datetime.str_to_user(filters.to_date) : "Today"}`;
}

function load_pl_report(filters) {
	call_api("get_profit_loss_report", { filters: filters }, function (data) {
		const d = data || {};
		const lines = d.expense_lines || [];
		const profit = d.net_profit || 0;
		$("#financial-report-content").html(`
			<h3>Profit &amp; Loss Statement</h3>
			<p class="td-report-subtitle">${fin_period(filters)}</p>
			<table class="td-table td-report-table">
				<tbody>
					${fin_section("Income")}
					${fin_row("Sales (submitted invoices)", d.total_sales)}
					${fin_row("Less: Sales Returns", -(d.sales_returns || 0))}
					${fin_total("Net Sales", d.net_sales)}
					${fin_section("Cost of Goods Sold")}
					${fin_row("Cost of fabric sold (at stock cost)", -(d.cogs || 0))}
					${fin_total("Gross Profit", d.gross_profit, (d.gross_profit || 0) >= 0 ? "td-profit" : "td-loss")}
					${fin_section("Expenses")}
					${lines.length ? lines.map((l) => fin_row(esc(l.label), -l.amount)).join("") : fin_row("No expenses", 0)}
					${fin_total("Total Expenses", -(d.total_expenses || 0))}
					${fin_total(`Net ${profit >= 0 ? "Profit" : "Loss"}`, profit, profit >= 0 ? "td-profit" : "td-loss")}
				</tbody>
			</table>
			<table class="td-table td-report-table" style="margin-top:14px">
				<tbody>
					${fin_section("For information: purchases in this period")}
					${fin_row("Purchases (POs + direct GRNs)", d.total_purchases)}
					${fin_row("Less: Purchase Returns", -(d.purchase_returns || 0))}
					${fin_total("Net Purchases", d.net_purchases)}
				</tbody>
			</table>
			<p class="td-report-note">Gross profit uses the cost of the fabric actually sold (taken from stock, oldest lot first), so unsold purchases stay in stock value instead of reducing profit.</p>
			${fin_print_button()}
		`);
	});
}

function load_bs_report(filters) {
	call_api("get_balance_sheet_report", { filters: filters }, function (data) {
		const d = data || {};
		const a = d.assets || {};
		const l = d.liabilities || {};
		const e = d.equity || {};
		const optional = (label, v) => (Math.abs(v || 0) > 0.004 ? fin_row(label, v) : "");
		$("#financial-report-content").html(`
			<h3>Balance Sheet</h3>
			<p class="td-report-subtitle">As of ${frappe.datetime.str_to_user(d.as_of || filters.to_date || frappe.datetime.nowdate())}</p>
			<div class="td-row">
				<div class="td-col-6">
					<table class="td-table td-report-table">
						<thead><tr><th colspan="2">Assets (what the business owns)</th></tr></thead>
						<tbody>
							${fin_row("Cash in Hand", a.cash)}
							${fin_row("Bank", a.bank)}
							${fin_row("Stock (at cost)", a.inventory)}
							${fin_row("Receivables (clients owe us)", a.receivables)}
							${optional("Advances paid to suppliers", a.supplier_advances)}
							${fin_total("Total Assets", a.total)}
						</tbody>
					</table>
				</div>
				<div class="td-col-6">
					<table class="td-table td-report-table">
						<thead><tr><th colspan="2">Liabilities &amp; Equity</th></tr></thead>
						<tbody>
							${fin_row("Payables (we owe suppliers)", l.payables)}
							${optional("Advances received from clients", l.client_advances)}
							${fin_total("Total Liabilities", l.total)}
							${fin_row("Capital (balancing figure)", e.opening_capital)}
							${fin_row("Profit for the period", e.current_profit)}
							${fin_total("Total Equity", e.total)}
							${fin_total("Total Liabilities + Equity", d.total_liabilities_equity)}
						</tbody>
					</table>
				</div>
			</div>
			<p class="td-report-note">Receivables and payables come from the client and supplier ledgers (opening balances included). "Profit for the period" uses the From date above.</p>
			${fin_print_button()}
		`);
	});
}

function load_cf_report(filters) {
	call_api("get_cash_flow_report", { filters: filters }, function (data) {
		const d = data || {};
		$("#financial-report-content").html(`
			<h3>Cash Flow Statement</h3>
			<p class="td-report-subtitle">${fin_period(filters)}</p>
			<table class="td-table td-report-table">
				<tbody>
					${fin_row("Opening Cash", d.opening_cash)}
					${fin_row("Opening Bank", d.opening_bank)}
					${fin_total("Opening Cash &amp; Bank", d.opening_balance)}
					${fin_section("Money In")}
					${fin_row("Received from Clients", d.customer_receipts)}
					${fin_row("Other Receipts", d.other_in)}
					${fin_total("Total Money In", d.total_inflow)}
					${fin_section("Money Out")}
					${fin_row("Paid to Suppliers", -(d.supplier_payments || 0))}
					${fin_row("Expenses", -(d.expenses || 0))}
					${fin_row("Salaries", -(d.salaries || 0))}
					${fin_row("Other Payments", -(d.other_out || 0))}
					${fin_total("Total Money Out", -(d.total_outflow || 0))}
					${fin_total("Net Change", d.net_flow, (d.net_flow || 0) >= 0 ? "td-profit" : "td-loss")}
					${fin_row("Closing Cash", d.closing_cash)}
					${fin_row("Closing Bank", d.closing_bank)}
					${fin_total("Closing Cash &amp; Bank", d.closing_balance, "td-profit")}
				</tbody>
			</table>
			<p class="td-report-note">Cash-to-bank transfers appear in both Other Receipts and Other Payments and cancel out.</p>
			${fin_print_button()}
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
// 8. CLIENT MANAGEMENT TAB
// ─────────────────────────────────────────────────────────────

function render_customers_tab() {
	set_content(`
		<div class="td-tab-content">
			<h2 class="td-tab-title">Client Management</h2>
			<div class="td-section">
				<div class="td-section-header">
					<span>Clients</span>
					<button class="td-btn td-btn-success" id="btn-add-customer">+ Add Client</button>
				</div>
				${render_filter_bar([
					{ id: "cust_search", label: "Search name / phone / city", type: "text", kind: "client" },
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
			{ key: "name", label: "ID" },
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
			`, "Textile Customer")
		);
	});
}

// Shared create/edit form for clients and suppliers. Typing the name of an
// existing record loads it, so the form updates it instead of creating a duplicate.
function open_party_modal(cfg, name, existing) {
	const d = existing || {};
	let edit_name = name || null;
	const p = cfg.prefix;
	const body = `
		<div class="td-form-grid">
			${field_row(`${cfg.label} Name *`, link_input(`${p}_name`, cfg.kind, `${cfg.label} Name`, d[cfg.name_field]))}
			${field_row("Mobile", text_input(`${p}_mobile`, "Mobile", d.mobile))}
			${field_row("Phone", text_input(`${p}_phone`, "Phone", d.phone))}
			${field_row("Email", text_input(`${p}_email`, "Email", d.email))}
			${field_row("Address", textarea_input(`${p}_address`, d.address))}
			${field_row("City", text_input(`${p}_city`, "City", d.city))}
			${field_row("Opening Balance", num_input(`${p}_opening`, "Opening Balance", d.opening_balance))}
			${cfg.credit_limit ? field_row("Credit Limit", num_input(`${p}_credit`, "Credit Limit", d.credit_limit)) : ""}
			${field_row("Payment Terms", text_input(`${p}_terms`, "Payment Terms", d.payment_terms))}
			${field_row("Status", select_input(`${p}_status`, ["Active", "Inactive"], d.status || "Active"))}
		</div>
		<div class="td-fetch-hint" id="${p}_hint"></div>
	`;
	const modal = open_modal(edit_name ? `Edit ${cfg.label}` : `Add ${cfg.label}`, body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-${p}">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	const fill = (doc) => {
		["mobile", "phone", "email", "address", "city", "opening_balance", "payment_terms", "status"].forEach((f) => {
			const id = { opening_balance: "opening", payment_terms: "terms" }[f] || f;
			$(`#${p}_${id}`).val(doc[f] === undefined || doc[f] === null ? "" : doc[f]);
		});
		if (cfg.credit_limit) $(`#${p}_credit`).val(doc.credit_limit || "");
	};
	if (!edit_name) {
		on_pick(modal, `#${p}_name`, cfg.kind, function (rec) {
			fetch_doc(cfg.doctype, rec.name, function (doc) {
				edit_name = doc.name;
				fill(doc);
				modal.find(".td-modal-title").text(`Edit ${cfg.label}`);
				$(`#${p}_hint`).html(`${cfg.label} <strong>${esc(doc[cfg.name_field])}</strong> (${esc(doc.name)}) already exists, so its data was loaded. Saving will update it.`);
			});
		});
	}
	modal.find(`#btn-save-${p}`).on("click", function () {
		const data = {
			[cfg.name_field]: $(`#${p}_name`).val(),
			mobile: $(`#${p}_mobile`).val(),
			phone: $(`#${p}_phone`).val(),
			email: $(`#${p}_email`).val(),
			address: $(`#${p}_address`).val(),
			city: $(`#${p}_city`).val(),
			opening_balance: $(`#${p}_opening`).val(),
			payment_terms: $(`#${p}_terms`).val(),
			status: $(`#${p}_status`).val(),
		};
		if (cfg.credit_limit) data.credit_limit = $(`#${p}_credit`).val();
		if (!data[cfg.name_field]) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: `${cfg.label} Name is required.` });
			return;
		}
		const method = edit_name ? cfg.update : cfg.create;
		const args = edit_name ? { name: edit_name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: `${cfg.label} saved!`, indicator: "green" });
			invalidate_lookup(cfg.kind, "party");
			modal.remove();
			if ($(cfg.table).length) cfg.reload({});
		});
	});
}

const CLIENT_FORM = {
	label: "Client", kind: "client", prefix: "c", doctype: "Textile Customer", name_field: "customer_name",
	credit_limit: true, create: "create_customer", update: "update_customer",
	table: "#customers-table", reload: (f) => load_customers(f),
};
const SUPPLIER_FORM = {
	label: "Supplier", kind: "supplier", prefix: "s", doctype: "Textile Supplier", name_field: "supplier_name",
	credit_limit: false, create: "create_supplier", update: "update_supplier",
	table: "#suppliers-table", reload: (f) => load_suppliers(f),
};

function open_customer_modal(name, existing) {
	open_party_modal(CLIENT_FORM, name, existing);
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
			const modal = open_modal(`Client: ${d.customer_name}`, `
				<div class="td-profile">
					<div class="td-profile-row"><span>Client ID:</span><strong>${d.name || "-"}</strong></div>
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
					{ id: "supp_search", label: "Search name / phone / city", type: "text", kind: "supplier" },
					{ id: "supp_status", label: "Status", type: "select", options: ["Active", "Inactive"] },
				])}
				<div id="suppliers-table"><div class="td-loading-inline">Loading...</div></div>
			</div>
		</div>
	`);
	$("#btn-add-supplier").on("click", function () { open_supplier_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_suppliers(get_filter_values(["supp_search", "supp_status"]));
	});
	load_suppliers({});
}

function load_suppliers(filters) {
	call_api("get_suppliers", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "ID" },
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
			`, "Textile Supplier")
		);
	});
}

function open_supplier_modal(name, existing) {
	open_party_modal(SUPPLIER_FORM, name, existing);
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
	bind_subtabs(function (sub) {
		_hr_subtab = sub;
		render_hr_subtab(sub);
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
			${render_filter_bar([
				{ id: "empf_search", label: "Name / phone / CNIC / designation", type: "text", kind: "employee" },
				{ id: "empf_status", label: "Status", type: "select", options: ["Active", "Inactive", "Left"] },
			])}
			<div id="emp-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-add-emp").on("click", function () { open_employee_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_employees(get_filter_values(["empf_search", "empf_status"]));
	});
	load_employees({});
}

function load_employees(filters) {
	call_api("get_employees", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "ID" },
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
			`, "Textile Employee")
		);
	});
}

function open_employee_modal(name, existing) {
	const d = existing || {};
	let edit_name = name || null;
	const body = `
		<div class="td-form-grid">
			${field_row("Employee Name *", link_input("emp_name", "employee", "Employee Name", d.employee_name))}
			${field_row("CNIC", text_input("emp_cnic", "CNIC", d.cnic))}
			${field_row("Phone", text_input("emp_phone", "Phone", d.phone))}
			${field_row("Designation", text_input("emp_designation", "Designation", d.designation))}
			${field_row("Department", text_input("emp_dept", "Department", d.department))}
			${field_row("Basic Salary", num_input("emp_salary", "Salary", d.salary))}
			${field_row("Joining Date", date_input("emp_joining", d.joining_date))}
			${field_row("Address", textarea_input("emp_address", d.address))}
			${field_row("Status", select_input("emp_status", ["Active", "Inactive", "Left"], d.status || "Active"))}
		</div>
		<div class="td-fetch-hint" id="emp_hint"></div>
	`;
	const modal = open_modal(edit_name ? "Edit Employee" : "Add Employee", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-emp">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	if (!edit_name) {
		on_pick(modal, "#emp_name", "employee", function (rec) {
			fetch_doc("Textile Employee", rec.name, function (doc) {
				edit_name = doc.name;
				$("#emp_cnic").val(doc.cnic || "");
				$("#emp_phone").val(doc.phone || "");
				$("#emp_designation").val(doc.designation || "");
				$("#emp_dept").val(doc.department || "");
				$("#emp_salary").val(doc.salary || "");
				if (doc.joining_date) $("#emp_joining").val(doc.joining_date);
				$("#emp_address").val(doc.address || "");
				$("#emp_status").val(doc.status || "Active");
				modal.find(".td-modal-title").text("Edit Employee");
				$("#emp_hint").html(`Employee <strong>${esc(doc.employee_name)}</strong> (${esc(doc.name)}) already exists, so their data was loaded. Saving will update the record.`);
			});
		});
	}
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
		if (!data.employee_name) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Employee Name is required." });
			return;
		}
		const method = edit_name ? "update_employee" : "create_employee";
		const args = edit_name ? { name: edit_name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Employee saved!", indicator: "green" });
			invalidate_lookup("employee", "party");
			modal.remove();
			if ($("#emp-table").length) load_employees({});
		});
	});
}

function edit_employee(name) {
	call_api("get_doc_details", { doctype: "Textile Employee", name: name }, function (doc) {
		open_employee_modal(name, doc);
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
				{ id: "att_emp", label: "Employee", type: "text", kind: "employee" },
				{ id: "att_status", label: "Status", type: "select", options: ["Present", "Absent", "Half Day", "Leave"] },
				{ id: "att_from", label: "From Date", type: "date" },
				{ id: "att_to", label: "To Date", type: "date" },
			])}
			<div id="attendance-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-mark-att").on("click", function () { open_attendance_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_attendance(get_filter_values(["att_emp", "att_status", "att_from", "att_to"]));
	});
	load_attendance({});
}

function load_attendance(filters) {
	call_api("get_attendance", { filters: filters }, function (data) {
		const cols = [
			{ key: "employee_name", label: "Employee", fallback: "employee" },
			{ key: "attendance_date", label: "Date" },
			{ key: "status", label: "Status", type: "badge" },
			{ key: "check_in", label: "Check In" },
			{ key: "check_out", label: "Check Out" },
			{ key: "remarks", label: "Remarks" },
		];
		$("#attendance-table").html(render_table(cols, data, null, "Textile Attendance"));
	});
}

function open_attendance_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Employee *", link_input("attm_emp", "employee", "Search employee", ""))}
			${field_row("Date", date_input("attm_date"))}
			${field_row("Status", select_input("attm_status", ["Present", "Absent", "Half Day", "Leave"], "Present"))}
			${field_row("Check In", `<input type="time" class="td-input" id="attm_checkin" value="09:00">`)}
			${field_row("Check Out", `<input type="time" class="td-input" id="attm_checkout" value="17:00">`)}
			${field_row("Remarks", textarea_input("attm_remarks"))}
		</div>
		<div class="td-fetch-hint" id="attm_hint"></div>
	`;
	const modal = open_modal("Mark Attendance", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-att">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	on_pick(modal, "#attm_emp", "employee", function (rec) {
		$("#attm_hint").html(`${esc(rec.value)} · ${esc(rec.label || "")}`);
	});
	modal.find("#btn-save-att").on("click", function () {
		const data = {
			employee: $("#attm_emp").val(),
			attendance_date: $("#attm_date").val(),
			status: $("#attm_status").val(),
			check_in: $("#attm_checkin").val(),
			check_out: $("#attm_checkout").val(),
			remarks: $("#attm_remarks").val(),
		};
		if (!data.employee) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Employee is required." });
			return;
		}
		call_api("mark_attendance", { data: data }, function (res) {
			frappe.show_alert({ message: "Attendance marked!", indicator: "green" });
			modal.remove();
			if ($("#attendance-table").length) load_attendance({});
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
				{ id: "pr_emp", label: "Employee", type: "text", kind: "employee" },
				{ id: "pr_month", label: "Month (YYYY-MM)", type: "text" },
				{ id: "pr_payment_status", label: "Status", type: "select", options: ["Pending", "Paid"] },
			])}
			<div id="payroll-table"><div class="td-loading-inline">Loading...</div></div>
		</div>
	`);
	$("#btn-create-payroll").on("click", function () { open_payroll_modal(); });
	$("#btn-apply-filter").on("click", function () {
		load_payroll(get_filter_values(["pr_emp", "pr_month", "pr_payment_status"]));
	});
	load_payroll({});
}

function load_payroll(filters) {
	call_api("get_payroll", { filters: filters }, function (data) {
		const cols = [
			{ key: "employee_name", label: "Employee", fallback: "employee" },
			{ key: "payroll_month", label: "Month" },
			{ key: "basic_salary", label: "Basic", type: "currency" },
			{ key: "allowances", label: "Allowances", type: "currency" },
			{ key: "deductions", label: "Deductions", type: "currency" },
			{ key: "net_salary", label: "Net Salary", type: "currency" },
			{ key: "payment_status", label: "Status", type: "badge" },
		];
		$("#payroll-table").html(render_table(cols, data, (row) =>
			row.payment_status !== "Paid"
				? `<button class="td-btn td-btn-sm td-btn-success" onclick="open_pay_salary_modal('${row.name}', ${parseFloat(row.net_salary) || 0})">Pay</button>`
				: "", "Textile Payroll"));
	});
}

function open_pay_salary_modal(name, amount) {
	const body = `
		<div class="td-form-grid">
			<div class="td-info-row">Payroll: <strong>${esc(name)}</strong> &nbsp;|&nbsp; Net Salary: <strong>Rs. ${fmt_currency(amount)}</strong></div>
			${field_row("Paid From", select_input("ps_from", ["Cash", "Bank"], "Cash"))}
			${field_row("Date", date_input("ps_date"))}
		</div>
	`;
	const modal = open_modal("Pay Salary", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-pay-salary">Pay</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	modal.find("#btn-pay-salary").on("click", function () {
		call_api("pay_payroll", { name: name, paid_from: $("#ps_from").val(), posting_date: $("#ps_date").val() }, function () {
			frappe.show_alert({ message: "Salary paid!", indicator: "green" });
			modal.remove();
			if ($("#payroll-table").length) load_payroll({});
		});
	});
}

function open_payroll_modal() {
	const body = `
		<div class="td-form-grid">
			${field_row("Employee *", link_input("prm_emp", "employee", "Search employee", ""))}
			${field_row("Month *", text_input("prm_month", "YYYY-MM", frappe.datetime.nowdate().substring(0, 7), true))}
			${field_row("Basic Salary *", num_input("prm_basic", "Basic Salary", "", true))}
			${field_row("Allowances", num_input("prm_allow", "Allowances", "0"))}
			${field_row("Deductions", num_input("prm_deduct", "Deductions", "0"))}
			${field_row("Advance", num_input("prm_advance", "Advance", "0"))}
			${field_row("Net Salary", `<input type="number" class="td-input" id="prm_net" readonly>`)}
			${field_row("Payment Status", select_input("prm_pay_status", ["Pending", "Paid"], "Pending"))}
		</div>
	`;
	const modal = open_modal("Create Payroll", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-payroll">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	const nums = () => ({
		basic: parseFloat($("#prm_basic").val()) || 0,
		allow: parseFloat($("#prm_allow").val()) || 0,
		deduct: parseFloat($("#prm_deduct").val()) || 0,
		advance: parseFloat($("#prm_advance").val()) || 0,
	});
	const recalc = () => {
		const n = nums();
		$("#prm_net").val((n.basic + n.allow - n.deduct - n.advance).toFixed(2));
	};
	modal.on("input", "#prm_basic, #prm_allow, #prm_deduct, #prm_advance", recalc);
	// Employee picked → basic salary from the employee record.
	on_pick(modal, "#prm_emp", "employee", function (rec) {
		set_val("#prm_basic", rec.salary);
		recalc();
	});
	modal.find("#btn-save-payroll").on("click", function () {
		const n = nums();
		const data = {
			employee: $("#prm_emp").val(),
			payroll_month: $("#prm_month").val(),
			basic_salary: n.basic,
			allowances: n.allow,
			deductions: n.deduct,
			advance: n.advance,
			net_salary: n.basic + n.allow - n.deduct - n.advance,
			payment_status: $("#prm_pay_status").val(),
		};
		if (!data.employee || !data.payroll_month) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Employee and Month are required." });
			return;
		}
		call_api("create_payroll", { data: data }, function (res) {
			frappe.show_alert({ message: "Payroll saved!", indicator: "green" });
			modal.remove();
			if ($("#payroll-table").length) load_payroll({});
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
					{ id: "dye_search", label: "Order / client / item / color / vendor", type: "text" },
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
		load_dyeing_orders(get_filter_values(["dye_search", "dye_status", "dye_from", "dye_to"]));
	});
	load_dyeing_orders({});
}

function load_dyeing_orders(filters) {
	call_api("get_dyeing_orders", { filters: filters }, function (data) {
		const cols = [
			{ key: "name", label: "Order No" },
			{ key: "posting_date", label: "Date" },
			{ key: "customer", label: "Client" },
			{ key: "grey_fabric_item", label: "Grey Fabric" },
			{ key: "color_required", label: "Color" },
			{ key: "packs", label: "Packs", type: "qty" },
			{ key: "qty", label: "Qty", type: "qty" },
			{ key: "unit", label: "Unit" },
			{ key: "dyeing_vendor", label: "Vendor" },
			{ key: "expected_completion_date", label: "Expected" },
			{ key: "total_cost", label: "Cost", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		];
		$("#dyeing-table").html(
			render_table(cols, data, (row) => `
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-warning" onclick="edit_dyeing_order('${row.name}')">Edit</button>` : ""}
				${row.status === "Draft" ? `<button class="td-btn td-btn-sm td-btn-info" onclick="submit_doc('dyeing_order','${row.name}')">Send</button>` : ""}
				${row.status === "Sent" || row.status === "In Process" ? `<button class="td-btn td-btn-sm td-btn-success" onclick="open_receive_dyeing_modal('${row.name}')">Receive</button>` : ""}
			`, "Textile Dyeing Order")
		);
	});
}

function open_dyeing_order_modal(name, existing) {
	const d = existing || {};
	const body = `
		<div class="td-form-grid td-pack-group">
			${field_row("Date", date_input("dye_date", d.posting_date))}
			${field_row("Client / Internal", link_input("dye_customer", "client", "Client or Internal", d.customer))}
			${field_row("Grey Fabric Item *", item_select_input("dye_item", d.grey_fabric_item || ""))}
			${pack_inputs_html("dye", d)}
			${field_row("Quantity *", num_input("dye_qty", "Quantity (auto from packs)", d.qty, true, "pk-qty"))}
			${field_row("Unit", unit_select("dye_unit", d.unit))}
			${field_row("Color Required *", text_input("dye_color", "Color", d.color_required, true))}
			${field_row("Dyeing Vendor *", link_input("dye_vendor", "supplier", "Vendor", d.dyeing_vendor))}
			${field_row("Expected Completion", date_input("dye_expected", d.expected_completion_date))}
			${field_row("Rate", num_input("dye_rate", "Rate per unit", d.rate))}
			${field_row("Remarks", textarea_input("dye_remarks", d.remarks))}
		</div>
		<div class="td-fetch-hint" id="dye_hint"></div>
	`;
	const modal = open_modal(name ? `Edit Dyeing Order ${name}` : "Create Dyeing Order", body, `
		<button class="td-btn td-btn-secondary td-modal-close-btn">Cancel</button>
		<button class="td-btn td-btn-success" id="btn-save-dye">Save</button>
	`);
	modal.find(".td-modal-close-btn").on("click", () => modal.remove());
	on_pick(modal, "#dye_item", "item", function (rec) {
		fetch_item(rec.name, function (it) {
			set_unit("#dye_unit", it.unit);
			set_val("#dye_qty_per_pack", it.qty_per_pack);
			stock_hint("#dye_hint", it);
		});
	});
	modal.find("#btn-save-dye").on("click", function () {
		const qty = parseFloat($("#dye_qty").val()) || 0;
		const rate = parseFloat($("#dye_rate").val()) || 0;
		const data = {
			posting_date: $("#dye_date").val(),
			customer: $("#dye_customer").val(),
			grey_fabric_item: $("#dye_item").val(),
			packs: $("#dye_packs").val(),
			qty_per_pack: $("#dye_qty_per_pack").val(),
			qty: qty,
			unit: $("#dye_unit").val(),
			color_required: $("#dye_color").val(),
			dyeing_vendor: $("#dye_vendor").val(),
			expected_completion_date: $("#dye_expected").val(),
			rate: rate,
			total_cost: qty * rate,
			remarks: $("#dye_remarks").val(),
		};
		if (!data.grey_fabric_item || !qty || !data.color_required || !data.dyeing_vendor) {
			frappe.msgprint({ title: "Validation", indicator: "red", message: "Grey Fabric Item, Quantity, Color and Vendor are required." });
			return;
		}
		const method = name ? "update_dyeing_order" : "create_dyeing_order";
		const args = name ? { name: name, data: data } : { data: data };
		call_api(method, args, function (res) {
			frappe.show_alert({ message: "Dyeing Order saved!", indicator: "green" });
			modal.remove();
			if ($("#dyeing-table").length) load_dyeing_orders({});
		});
	});
}

function edit_dyeing_order(name) {
	call_api("get_doc_details", { doctype: "Textile Dyeing Order", name: name }, function (doc) {
		open_dyeing_order_modal(name, doc);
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
	// Prefill from the order being received.
	fetch_doc("Textile Dyeing Order", name, function (doc) {
		set_val("#rdye_qty", doc.qty);
		set_val("#rdye_cost", doc.total_cost);
	});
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
			if ($("#dyeing-table").length) load_dyeing_orders({});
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
		{ id: "customer_ledger_report", label: "Client Ledger Report", icon: "&#128101;" },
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
	$("#td-content").off("click.td_report").on("click.td_report", ".td-report-card", function () {
		const report_id = $(this).data("report");
		$(".td-report-card").removeClass("active");
		$(this).addClass("active");
		load_generic_report(report_id);
	});
}

const REPORT_SEARCH_HINT = {
	stock_report: "Item / warehouse",
	stock_ledger_report: "Item code / name",
	sales_report: "Client / invoice no",
	purchase_report: "Supplier / PO no",
	customer_ledger_report: "Client",
	supplier_ledger_report: "Supplier",
	receivables_report: "Client / invoice no",
	payables_report: "Supplier / PO no",
	expense_report: "Category / vendor",
	cash_book_report: "Party / reference",
	bank_book_report: "Party / reference",
};

function load_generic_report(report_id) {
	const today = frappe.datetime.nowdate();
	const year_start = today.substring(0, 4) + "-01-01";
	const filter_html = `
		<div class="td-filter-bar">
			<label class="td-filter-date"><span>From Date</span><input type="date" class="td-filter" id="rpt_from" value="${year_start}"></label>
			<label class="td-filter-date"><span>To Date</span><input type="date" class="td-filter" id="rpt_to" value="${today}"></label>
			<input type="text" class="td-filter" id="rpt_search" placeholder="${esc(REPORT_SEARCH_HINT[report_id] || "Search")}" autocomplete="off">
			<button class="td-btn td-btn-primary td-search-btn" id="btn-run-report">Run Report</button>
			<button class="td-btn td-btn-success" id="btn-export-csv" style="margin-left:6px">Export CSV</button>
			<button class="td-btn td-btn-info" id="btn-print-report" style="margin-left:6px">Print</button>
		</div>
		<div id="report-result-table" style="margin-top:10px"><div class="td-empty">Click "Run Report" to load data.</div></div>
	`;
	$("#report-panel").html(`<div class="td-card-panel"><h3>${term(report_id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()))}</h3>${filter_html}</div>`);
	$("#btn-run-report").on("click", function () {
		const filters = {
			from_date: $("#rpt_from").val(),
			to_date: $("#rpt_to").val(),
			search: $("#rpt_search").val(),
		};
		run_report(report_id, filters);
	});
	$("#rpt_search").on("keydown", function (e) {
		if (e.key === "Enter") $("#btn-run-report").trigger("click");
	});
	$("#btn-print-report").on("click", function () {
		print_section("report-result-table");
	});
	$("#btn-export-csv").on("click", function () {
		const table = $("#report-result-table table")[0];
		if (!table) { frappe.msgprint("No data to export."); return; }
		export_table_csv(table, report_id);
	});
	$("#btn-run-report").trigger("click");
}

// Columns, formats and click-through for each report (instead of raw field names).
const REPORT_SPECS = {
	stock_report: {
		method: "get_stock_report",
		cols: [
			{ key: "item", label: "Item Code" },
			{ key: "item_name", label: "Item" },
			{ key: "warehouse", label: "Warehouse" },
			{ key: "qty_in", label: "In (period)", type: "qty" },
			{ key: "qty_out", label: "Out (period)", type: "qty" },
			{ key: "packs", label: "Packs", type: "qty" },
			{ key: "current_stock", label: "Stock on Hand", type: "qty" },
			{ key: "unit", label: "Unit" },
			{ key: "avg_rate", label: "Avg Cost", type: "currency", total: false },
			{ key: "stock_value", label: "Stock Value", type: "currency" },
		],
		detail: (row) => ["Textile Item", row.item],
	},
	stock_ledger_report: {
		method: "get_stock_ledger",
		cols: [
			{ key: "posting_date", label: "Date" },
			{ key: "item_name", label: "Item", fallback: "item" },
			{ key: "warehouse", label: "Warehouse" },
			{ key: "in_qty", label: "In", type: "qty" },
			{ key: "out_qty", label: "Out", type: "qty" },
			{ key: "balance_qty", label: "Balance", type: "qty", total: false },
			{ key: "rate", label: "Cost Rate", type: "currency", total: false },
			{ key: "reference_type", label: "Voucher Type", type: "voucher" },
			{ key: "reference_name", label: "Voucher No" },
			{ key: "remarks", label: "Remarks" },
		],
		detail: (row) => voucher_link(row, "Textile Stock Ledger", "reference_type", "reference_name"),
	},
	sales_report: {
		method: "get_sales_report",
		cols: [
			{ key: "posting_date", label: "Date" },
			{ key: "invoice_no", label: "Invoice No" },
			{ key: "client", label: "Client" },
			{ key: "total_packs", label: "Packs", type: "qty" },
			{ key: "total_qty", label: "Qty", type: "qty" },
			{ key: "grand_total", label: "Amount", type: "currency" },
			{ key: "paid_amount", label: "Received", type: "currency" },
			{ key: "outstanding_amount", label: "Outstanding", type: "currency" },
			{ key: "payment_status", label: "Payment", type: "badge" },
		],
		detail: (row) => ["Textile Sales Invoice", row.system_id],
	},
	purchase_report: {
		method: "get_purchase_report",
		cols: [
			{ key: "posting_date", label: "Date" },
			{ key: "po_no", label: "PO No" },
			{ key: "supplier", label: "Supplier" },
			{ key: "expected_date", label: "Expected" },
			{ key: "total_packs", label: "Packs", type: "qty" },
			{ key: "total_qty", label: "Qty", type: "qty" },
			{ key: "grand_total", label: "Amount", type: "currency" },
			{ key: "status", label: "Status", type: "badge" },
		],
		detail: (row) => ["Textile Purchase Order", row.po_no],
	},
	customer_ledger_report: {
		method: "get_customer_ledger",
		cols: [
			{ key: "posting_date", label: "Date" },
			{ key: "customer_name", label: "Client", fallback: "customer" },
			{ key: "voucher_type", label: "Voucher Type", type: "voucher" },
			{ key: "voucher_no", label: "Voucher No" },
			{ key: "against_voucher", label: "Against" },
			{ key: "debit", label: "Debit (Bill)", type: "currency" },
			{ key: "credit", label: "Credit (Received)", type: "currency" },
			{ key: "balance", label: "Balance (Due)", type: "currency", total: false },
			{ key: "remarks", label: "Remarks" },
		],
		detail: (row) => voucher_link(row, "Textile Customer Ledger"),
	},
	supplier_ledger_report: {
		method: "get_supplier_ledger",
		cols: [
			{ key: "posting_date", label: "Date" },
			{ key: "supplier_name", label: "Supplier", fallback: "supplier" },
			{ key: "voucher_type", label: "Voucher Type", type: "voucher" },
			{ key: "voucher_no", label: "Voucher No" },
			{ key: "against_voucher", label: "Against" },
			{ key: "debit", label: "Debit (Paid)", type: "currency" },
			{ key: "credit", label: "Credit (Bill)", type: "currency" },
			{ key: "balance", label: "Balance (We Owe)", type: "currency", total: false },
			{ key: "remarks", label: "Remarks" },
		],
		detail: (row) => voucher_link(row, "Textile Supplier Ledger"),
	},
	receivables_report: {
		as_of: true, // every bill still open on the To date, however old
		method: "get_outstanding_receivables",
		cols: [
			{ key: "customer_name", label: "Client", fallback: "customer" },
			{ key: "invoice_no", label: "Invoice No" },
			{ key: "posting_date", label: "Date" },
			{ key: "due_date", label: "Due Date" },
			{ key: "grand_total", label: "Total", type: "currency" },
			{ key: "paid_amount", label: "Received", type: "currency" },
			{ key: "outstanding_amount", label: "Outstanding", type: "currency" },
			{ key: "aging_days", label: "Aging Days" },
		],
		detail: (row) => voucher_link(row),
	},
	payables_report: {
		as_of: true, // every bill still open on the To date, however old
		method: "get_pending_payments",
		cols: [
			{ key: "supplier_name", label: "Supplier", fallback: "supplier" },
			{ key: "voucher_type", label: "Bill Type", type: "voucher" },
			{ key: "voucher_no", label: "PO / GRN No" },
			{ key: "posting_date", label: "Date" },
			{ key: "total_amount", label: "Total", type: "currency" },
			{ key: "paid_amount", label: "Paid", type: "currency" },
			{ key: "pending_amount", label: "Pending", type: "currency" },
			{ key: "aging_days", label: "Aging Days" },
		],
		detail: (row) => voucher_link(row),
	},
	expense_report: {
		method: "get_expense_report",
		cols: [
			{ key: "posting_date", label: "Date" },
			{ key: "expense_category", label: "Category" },
			{ key: "vendor_or_person", label: "Paid To" },
			{ key: "paid_from", label: "Cash / Bank" },
			{ key: "amount", label: "Amount", type: "currency" },
			{ key: "reference_no", label: "Reference" },
			{ key: "remarks", label: "Remarks" },
		],
		detail: "Textile Expense",
	},
	cash_book_report: {
		method: "get_cash_book_flat",
		cols: [
			{ key: "posting_date", label: "Date" },
			{ key: "entry_type", label: "Type" },
			{ key: "party_type", label: "Party Type", type: "term" },
			{ key: "party", label: "Party" },
			{ key: "cash_in", label: "Cash In", type: "currency" },
			{ key: "cash_out", label: "Cash Out", type: "currency" },
			{ key: "reference_no", label: "Reference" },
			{ key: "voucher_type", label: "Created By", type: "voucher" },
			{ key: "remarks", label: "Remarks" },
		],
		prepare: (r) => Object.assign(r, { cash_in: r.entry_type === "Cash In" ? r.amount : 0, cash_out: r.entry_type === "Cash Out" ? r.amount : 0 }),
		detail: (row) => voucher_link(row, "Textile Cash Book", "voucher_type", "reference_no"),
	},
	bank_book_report: {
		method: "get_bank_book_flat",
		cols: [
			{ key: "posting_date", label: "Date" },
			{ key: "entry_type", label: "Type" },
			{ key: "bank_account", label: "Bank Account" },
			{ key: "party", label: "Party" },
			{ key: "deposit", label: "Deposit", type: "currency" },
			{ key: "withdrawal", label: "Withdrawal", type: "currency" },
			{ key: "reference_no", label: "Reference" },
			{ key: "voucher_type", label: "Created By", type: "voucher" },
			{ key: "remarks", label: "Remarks" },
		],
		prepare: (r) => Object.assign(r, { deposit: r.entry_type === "Deposit" ? r.amount : 0, withdrawal: r.entry_type === "Withdrawal" ? r.amount : 0 }),
		detail: (row) => voucher_link(row, "Textile Bank Book", "voucher_type", "reference_no"),
	},
};

function run_report(report_id, filters) {
	const spec = REPORT_SPECS[report_id];
	if (!spec) { frappe.msgprint("Report not implemented yet."); return; }
	if (spec.as_of) filters = Object.assign({}, filters, { from_date: "" });
	$("#report-result-table").html(`<div class="td-loading-inline">Loading...</div>`);
	call_api(spec.method, { filters: filters }, function (data) {
		let rows = Array.isArray(data) ? data : (data && data.entries) || [];
		if (spec.prepare) rows = rows.map(spec.prepare);
		if (!rows.length) {
			$("#report-result-table").html("<div class='td-empty'>No records found.</div>");
			return;
		}
		$("#report-result-table").html(render_table(spec.cols, rows, null, spec.detail, { totals: true }));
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
				${field_row("Default Unit", unit_select("set_unit", d.default_unit || TD_FALLBACK_UNIT))}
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
				window._td_settings = Object.assign(window._td_settings || {}, data);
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
