"use strict";
/* Shared building blocks. All page content is DOM nodes and textContent; no HTML strings. */
const token = document.querySelector('meta[name="lt-token"]').content;
const $ = (s) => document.querySelector(s);
let META = null;
const PAGES = {};

function build(node, attrs, kids) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids.flat(Infinity).filter((c) => c != null && c !== false));
  return node;
}
const el = (tag, attrs, ...kids) => build(document.createElement(tag), attrs, kids);
const svg = (tag, attrs, ...kids) => build(document.createElementNS("http://www.w3.org/2000/svg", tag), attrs, kids);

async function api(path, body) {
  const opts = { headers: { "X-LT-Token": token } };
  if (body !== undefined) {
    opts.method = "POST";
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch("/api/" + path, opts);
  const data = await res.json().catch(() => ({ error: "No response from the terminal." }));
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}

async function download(path, name, body) {
  const opts = { headers: { "X-LT-Token": token } };
  if (body !== undefined) Object.assign(opts, { method: "POST", body: JSON.stringify(body),
    headers: { "X-LT-Token": token, "Content-Type": "application/json" } });
  const res = await fetch("/api/" + path, opts);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Download failed.");
  const url = URL.createObjectURL(await res.blob());
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function toast(message) {
  const box = el("div", {}, message);
  $("#toast").replaceChildren(box);
  setTimeout(() => box.remove(), 5000);
}
const fail = (e) => toast(e.message);
/* Wrap an async click handler: errors are shown, double clicks ignored. */
const act = (fn) => async (event) => {
  const button = event && event.currentTarget;
  if (button) button.disabled = true;
  try { await fn(event); } catch (e) { fail(e); } finally { if (button) button.disabled = false; }
};
const button = (label, fn, cls) => el("button", { type: "button", class: cls, onclick: act(fn) }, label);

/* ---------- formatting ---------- */
const currency = () => (META && META.values.currency) || "USD";
const usd = (minor, cur) => minor == null ? "Unknown"
  : new Intl.NumberFormat("en-US", { style: "currency", currency: cur || currency() }).format(minor / 100);
const words = (s) => String(s ?? "").replace(/_/g, " ");
const cap = (s) => words(s).replace(/^./, (c) => c.toUpperCase());
const today = () => new Date().toLocaleDateString("en-CA");
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
const TONE = {};
for (const [tone, list] of [["good", "met certified approved verified complete accepted closed current satisfied done completed paid issued received owned available active won serving new"],
  ["warn", "draft proposed unverified in_progress partial mitigating unknown planned scheduled assigned sent ordered paused trial assisted rescheduled due soon pledged"],
  ["bad", "expired unsupported open blocked rejected broken lapsed overdue void cancelled declined lost conflict invalid unavailable lost"]])
  for (const s of list.split(" ")) TONE[s] = tone;
const tag = (s) => el("span", { class: "tag " + (TONE[s] || "") }, words(s));
const head = (title, sub, ...actions) => [el("div", { class: "title" }, el("div", {}, el("h1", {}, title),
  sub && el("p", { class: "sub" }, sub)), el("div", { class: "bar" }, actions))];
const stat = (k, v, note, tone) => el("div", { class: "card" + (tone ? " " + tone : "") }, el("div", { class: "k" }, k),
  el("div", { class: "v" + (v == null ? " none" : "") }, v == null ? "Unknown" : v), note && el("div", { class: "sub" }, note));
const grid = (...kids) => el("div", { class: "grid" }, kids);
const empty = (text) => el("div", { class: "empty" }, text);
function simpleTable(columns, rows, onRow) {
  if (!rows.length) return empty("Nothing to show.");
  return el("div", { class: "scroll" }, el("table", {},
    el("thead", {}, el("tr", {}, columns.map((c) => el("th", {}, c)))),
    el("tbody", {}, rows.map((r, i) => el("tr", onRow ? { tabindex: 0, class: "click", onclick: () => onRow(i),
      onkeydown: (e) => { if (e.key === "Enter") onRow(i); } } : {}, r.map((c) => el("td", {}, c)))))));
}

/* ---------- charts ---------- */
function barChart(pairs, { format = String, height = 150, label = "Chart" } = {}) {
  if (!pairs.length || pairs.every(([, v]) => !v)) return empty("No data to chart yet.");
  const width = Math.max(320, pairs.length * 46), max = Math.max(0, ...pairs.map(([, v]) => v || 0)),
    min = Math.min(0, ...pairs.map(([, v]) => v || 0)), span = max - min || 1, zero = 16 + (max / span) * height;
  return el("div", { class: "chart" }, svg("svg", { viewBox: `0 0 ${width} ${height + 40}`, width, height: height + 40, role: "img", "aria-label": label },
    svg("line", { x1: 0, x2: width, y1: zero, y2: zero, class: "axis" }),
    pairs.map(([name, v], i) => {
      const h = Math.abs(v || 0) / span * height, x = i * (width / pairs.length) + 8, w = width / pairs.length - 16;
      return svg("g", {}, svg("title", {}, `${name}: ${format(v)}`),
        svg("rect", { x, y: v >= 0 ? zero - h : zero, width: w, height: Math.max(h, v ? 1 : 0), class: v >= 0 ? "bar-up" : "bar-down" }),
        svg("text", { x: x + w / 2, y: height + 34, "text-anchor": "middle" }, String(name).slice(-7)));
    })));
}
function lineChart(series, labels, { format = String, height = 190, label = "Chart" } = {}) {
  const all = series.flatMap((s) => s.values);
  if (!all.length) return empty("No data to chart yet.");
  const width = 720, left = 74, max = Math.max(0, ...all), min = Math.min(0, ...all), span = max - min || 1;
  const x = (i) => left + i * (width - left - 10) / Math.max(1, labels.length - 1), y = (v) => 10 + (max - v) / span * height;
  return el("div", { class: "chart" }, svg("svg", { viewBox: `0 0 ${width} ${height + 34}`, width: "100%", role: "img", "aria-label": label },
    [max, (max + min) / 2, min].map((v) => svg("g", {}, svg("line", { x1: left, x2: width, y1: y(v), y2: y(v), class: "axis" }),
      svg("text", { x: left - 6, y: y(v) + 4, "text-anchor": "end" }, format(Math.round(v))))),
    series.map((s, n) => svg("polyline", { class: "line l" + (n % 4), points: s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ") })),
    [0, Math.floor((labels.length - 1) / 2), labels.length - 1].filter((v, i, a) => a.indexOf(v) === i)
      .map((i) => svg("text", { x: x(i), y: height + 28, "text-anchor": i ? (i === labels.length - 1 ? "end" : "middle") : "start" }, labels[i]))),
    el("div", { class: "legend" }, series.map((s, n) => el("span", { class: "l" + (n % 4) }, s.name))));
}

/* ---------- side panel ---------- */
const closePanel = () => { $("#panel").hidden = true; $("#panel").replaceChildren(); };
function panel(...content) {
  const p = $("#panel");
  p.replaceChildren(el("button", { type: "button", class: "close", "aria-label": "Close panel", onclick: closePanel }, "✕"),
    ...content.flat(3).filter(Boolean));
  p.hidden = false;
  p.scrollTop = 0;
}

/* ---------- record editor ---------- */
const singular = (entity) => META.info[entity].title;
async function inputFor(field, value, record) {
  let input;
  if (field.type === "long") input = el("textarea");
  else if (field.type === "bool") input = el("input", { type: "checkbox" });
  else if (["choice", "ref", "scale"].includes(field.type)) {
    let options;
    if (field.type === "scale") options = ["1", "2", "3", "4", "5"].map((v) => [v, v]);
    else if (field.type === "choice") options = field.choices.map((v) => [v, cap(v)]);
    else options = (await api("options/" + field.target)).filter((o) => !record || o.id !== record.id).map((o) => [o.id, o.title]);
    input = el("select", {}, el("option", { value: "" }, field.type === "scale" ? "unknown" : "—"),
      options.map(([v, t]) => el("option", { value: v }, t)));
  } else input = el("input", { type: field.type === "date" ? "date" : field.type === "time" ? "time" : "text",
    inputmode: ["money", "number", "int"].includes(field.type) ? "decimal" : null });
  input.id = "f-" + field.name;
  if (field.type === "bool") input.checked = !!value;
  else input.value = value == null ? "" : value;
  return input;
}

async function editor(entity, record, defaults = {}, after) {
  const fields = META.entities[entity];
  const inputs = {}, rows = [];
  for (const f of fields) {
    let value = record ? record[f.name] : f.name in defaults ? defaults[f.name] : f.default;
    if (f.type === "money" && record && value != null) value = (value / 100).toFixed(2);
    if (f.type === "bool") value = value === true || value === 1 || value === "1";
    inputs[f.name] = await inputFor(f, value, record);
    rows.push(el("label", { for: "f-" + f.name }, f.label + (f.required ? " *" : "")), inputs[f.name]);
  }
  const error = el("p", { class: "error", role: "alert" });
  const save = async (event) => {
    event.preventDefault();
    const data = {};
    for (const f of fields) {
      const i = inputs[f.name];
      data[f.name] = f.type === "bool" ? i.checked : i.value === "" ? null : i.value;
    }
    try {
      const saved = record ? await api(`records/${entity}/${record.id}`, { data, version: record.version })
        : await api("records/" + entity, { data });
      toast("Saved.");
      closePanel();
      await (after ? after(saved) : render());
    } catch (e) { error.textContent = e.message; error.scrollIntoView({ block: "nearest" }); }
  };
  panel(el("form", { onsubmit: save },
    el("h1", {}, (record ? "Edit: " : "New: ") + singular(entity)),
    META.info[entity].hint && el("p", { class: "sub" }, META.info[entity].hint),
    rows, error,
    el("div", { class: "bar sticky" }, el("button", { class: "primary" }, "Save"), el("button", { type: "button", onclick: closePanel }, "Cancel"))));
  const first = $("#panel form").querySelector("input,select,textarea");
  if (first) first.focus();
}

/* ---------- record display ---------- */
function cell(entity, name, row, labels) {
  const f = META.entities[entity].find((x) => x.name === name);
  const v = row[name];
  if (v == null || v === "") return el("span", { class: "muted" }, "—");
  if (!f) return String(v);
  if (f.type === "money") return el("span", { class: "num" }, usd(v, row.currency));
  if (f.type === "ref") return (labels && labels[v]) || "(linked)";
  if (f.type === "bool") return v ? "Yes" : "No";
  if (f.type === "choice") return tag(v);
  if (f.type === "url") {
    let host = v;
    try { host = new URL(v).hostname; } catch { /* shown as typed */ }
    return el("a", { href: v, target: "_blank", rel: "noreferrer noopener", onclick: (e) => e.stopPropagation() }, host);
  }
  const text = String(v);
  return text.length > 90 ? text.slice(0, 88) + "…" : text;
}
const columnsOf = (entity) => {
  const c = META.info[entity].columns;
  return Array.isArray(c) ? c : c.split(" ");
};
const columnLabel = (entity, name) => {
  const f = META.entities[entity].find((x) => x.name === name);
  return f ? f.label : cap(name);
};

/* Server-paged table: search, sort and pages stay fast with thousands of rows. */
const tableState = {};
function recordTable(entity, { filters, defaults, title, add = true, columns, onOpen, size = 25, emptyText } = {}) {
  const key = entity + JSON.stringify(filters || {});
  const state = tableState[key] || (tableState[key] = { q: "", sort: null, desc: false, offset: 0 });
  const holder = el("div"), pager = el("div", { class: "bar pager" });
  const cols = columns || columnsOf(entity);
  const query = el("input", { type: "search", placeholder: "Filter", "aria-label": "Filter " + singular(entity), value: state.q });
  let timer, sequence = 0;
  query.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { state.q = query.value; state.offset = 0; load(); }, 200); });
  async function load() {
    const mine = ++sequence;
    holder.setAttribute("aria-busy", "true");
    try {
      const data = await api("page/" + entity, { q: state.q, sort: state.sort, desc: state.desc, offset: state.offset, limit: size, filters });
      if (mine !== sequence) return;
      const open = (r) => onOpen ? onOpen(r) : openRecord(entity, r.id);
      holder.replaceChildren(data.rows.length ? el("div", { class: "scroll" }, el("table", {},
        el("thead", {}, el("tr", {}, cols.map((c) => el("th", { "aria-sort": state.sort === c ? (state.desc ? "descending" : "ascending") : null },
          el("button", { type: "button", class: "th", onclick: () => { state.desc = state.sort === c && !state.desc; state.sort = c; load(); } },
            columnLabel(entity, c) + (state.sort === c ? (state.desc ? " ↓" : " ↑") : "")))))),
        el("tbody", {}, data.rows.map((r) => el("tr", { tabindex: 0, class: "click", onclick: () => open(r),
          onkeydown: (e) => { if (e.key === "Enter") open(r); } }, cols.map((c) => el("td", {}, cell(entity, c, r, data.labels))))))))
        : empty(state.q ? "Nothing matches the filter." : emptyText || "Nothing recorded yet. Unknown stays blank until you enter it."));
      pager.replaceChildren(data.total > size ? [
        button("‹ Previous", async () => { state.offset = Math.max(0, state.offset - size); await load(); }),
        el("span", { class: "muted" }, `${state.offset + 1}–${Math.min(state.offset + size, data.total)} of ${data.total}`),
        button("Next ›", async () => { if (state.offset + size < data.total) { state.offset += size; await load(); } })] : "");
    } catch (e) { holder.replaceChildren(el("p", { class: "error" }, e.message)); }
    holder.removeAttribute("aria-busy");
  }
  load();
  return el("section", {}, el("div", { class: "bar" }, el("h2", {}, title || singular(entity)),
    add && button("+ Add", () => editor(entity, null, defaults || filters || {}), "primary"), query), holder, pager);
}

/* ---------- record detail ---------- */
const EXTRA_ACTIONS = {}; // entity -> (record, computed, refresh) => [buttons]
const DETAIL_EXTRA = {}; // entity -> (record, computed, detail) => node

async function openRecord(entity, id) {
  try {
    const d = await api("detail/" + entity, { id });
    const r = d.record;
    const refresh = async () => { await openRecord(entity, id); await render(); };
    const facts = META.entities[entity].filter((f) => r[f.name] != null && r[f.name] !== "")
      .map((f) => el("tr", {}, el("th", {}, f.label), el("td", {}, f.type === "long" ? el("span", { class: "pre" }, r[f.name]) : cell(entity, f.name, r, d.labels))));
    const money = /total|subtotal|discount|tax$|received|credited|refunded|outstanding|paid|owed|value|average_cost|invoiced|cash_needed|monthly|financed|accumulated|gap|revenue|profit|operating_cost|optional/;
    const computed = Object.entries(d.computed).filter(([, v]) => v !== null && typeof v !== "object")
      .map(([k, v]) => stat(cap(k), typeof v === "boolean" ? (v ? "Yes" : "No") : money.test(k) && typeof v === "number" ? usd(v) : String(v)));
    const actions = [button("Edit", () => editor(entity, r, {}, refresh), "primary")];
    if (EXTRA_ACTIONS[entity]) actions.push(...EXTRA_ACTIONS[entity](r, d.computed, refresh).filter(Boolean));
    if (META.deletable.includes(entity)) actions.push(button("Delete", async () => {
      if (!confirm("Delete this record? The deletion is written to the audit log.")) return;
      await api(`records/${entity}/${id}/delete`, { version: r.version });
      closePanel(); await render();
    }, "danger"));
    const related = d.related.filter((g) => g.rows.length || QUICK_ADD[entity]?.includes(g.entity)).map((g) => el("section", {},
      el("div", { class: "bar" }, el("h2", {}, singular(g.entity)),
        button("+ Add", () => editor(g.entity, null, { [g.field]: id }, refresh))),
      g.rows.length ? simpleTable(columnsOf(g.entity).filter((c) => c !== g.field).map((c) => columnLabel(g.entity, c)),
        g.rows.map((row) => columnsOf(g.entity).filter((c) => c !== g.field).map((c) => cell(g.entity, c, row, g.labels))),
        (i) => openRecord(g.entity, g.rows[i].id)) : empty("None yet.")));
    panel(el("h1", {}, (d.labels[r.id] || "") || r.title || r.name || r.number || r.label || singular(entity)),
      el("p", { class: "sub" }, singular(entity)), el("div", { class: "bar" }, actions),
      computed.length ? grid(computed) : null,
      el("table", { class: "facts" }, el("tbody", {}, facts)),
      DETAIL_EXTRA[entity] ? DETAIL_EXTRA[entity](r, d.computed, d) : null,
      related,
      attachments(entity, id),
      el("details", { ontoggle: act(async (e) => {
        const box = e.target.querySelector("div");
        if (!e.target.open || box.childNodes.length) return;
        const rows = await api(`history/${entity}/${id}`);
        box.append(...rows.map((h) => el("pre", {}, `${h.ts}  ${h.actor}  ${h.action}\n${changes(h)}`)));
      }) }, el("summary", {}, "Change history"), el("div")),
      el("p", { class: "sub" }, `Version ${r.version} · updated ${r.updated_at.slice(0, 10)}`));
  } catch (e) { fail(e); }
}
const QUICK_ADD = { customer: ["property", "contact", "interaction", "opportunity"], property: ["contract", "job"],
  quote: ["quote_line"], invoice: ["invoice_line", "payment"], bill: ["bill_payment"], job: ["job_equipment", "stock_movement", "time_entry"],
  route: ["route_stop"], mission: ["criterion", "mission_item", "mission_dependency"], startup_config: ["startup_item"],
  equipment: ["maintenance"], purchase_order: ["po_line"], item: ["stock_movement"], crew: ["employee"],
  employee: ["time_entry", "employee_record"], competitor: ["competitor_price"], competency: ["assessment"],
  bundle: ["bundle_item"], channel: ["campaign"], owner: ["ownership_change"] };

function changes(h) {
  const before = h.before ? JSON.parse(h.before) : {}, after = h.after ? JSON.parse(h.after) : {};
  return Object.keys(after).filter((k) => !["id", "created_at", "updated_at", "version"].includes(k) && after[k] !== before[k] && after[k] != null)
    .map((k) => `${words(k)}: ${before[k] ?? "—"} → ${after[k]}`).join("\n");
}

/* ---------- attachments ---------- */
const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
  reader.onerror = () => reject(new Error("The file could not be read."));
  reader.readAsDataURL(file);
});
async function previewImage(doc, box) {
  const res = await fetch("/api/documents/" + doc.id, { headers: { "X-LT-Token": token } });
  if (!res.ok) throw new Error((await res.json()).error);
  const url = URL.createObjectURL(await res.blob());
  box.replaceChildren(el("img", { src: url, alt: doc.name, class: "preview" }));
}
function documentList(docs, reload) {
  const preview = el("div");
  return el("div", {}, docs.length ? simpleTable(["File", "Category", "Size", "Added", ""], docs.map((d) => [
    d.name + (d.previous_id ? " (new version)" : ""), words(d.category), Math.ceil(d.bytes / 1024) + " KB", d.created_at.slice(0, 10),
    el("span", { class: "bar" },
      button("Download", () => download("documents/" + d.id, d.name)),
      /^image\/(png|jpeg|gif)/.test(d.mime) && button("Preview", () => previewImage(d, preview)),
      button("Remove", async () => { if (confirm("Remove this document from the list? Earlier backups still hold it.")) {
        await api("documents/delete", { id: d.id }); await reload(); } }, "danger"))])) : empty("No documents attached."), preview);
}
function uploader(extra, reload) {
  const file = el("input", { type: "file", "aria-label": "Choose a file" });
  const category = el("select", { "aria-label": "Category" }, META.document_categories.map((c) => el("option", { value: c }, cap(c))));
  category.value = "other";
  return el("div", { class: "bar" }, file, category, button("Attach", async () => {
    const chosen = file.files[0];
    if (!chosen) throw new Error("Choose a file first.");
    if (chosen.size > 10 * 1024 * 1024) throw new Error("Files are limited to 10 MB.");
    await api("documents/add", Object.assign({ name: chosen.name, content: await readFile(chosen), category: category.value }, extra));
    file.value = ""; toast("Attached."); await reload();
  }));
}
function attachments(entity, id) {
  const holder = el("div");
  const reload = async () => holder.replaceChildren(documentList(await api("documents/list", { linked_type: entity, linked_id: id }), reload));
  reload().catch(fail);
  return el("section", {}, el("h2", {}, "Documents and photos"), uploader({ linked_type: entity, linked_id: id }, reload), holder);
}
