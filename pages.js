"use strict";
/* Module pages. Each entry: [title, group, build] */
const page = (key, title, group, build) => { PAGES[key] = [title, group, build]; };
const tablesPage = (title, sub, entities) => async () => [head(title, sub), entities.map((e) => recordTable(e))];

/* ---------- command center ---------- */
const GUIDANCE = {
  development: ["Development", "Define the business before spending on it: log experience, record sourced research, approve criteria and test scenarios.", ["launch", "missions", "founder", "attention", "capital", "operations"]],
  prelaunch: ["Prelaunch", "Close launch blockers, fund the required purchases and line up first customers.", ["launch", "capital", "sales", "attention", "missions", "operations"]],
  operational: ["Operational", "Run the schedule, collect receivables and watch cash and margins.", ["operations", "money", "sales", "attention", "capital", "launch"]],
};
const money = (v) => v == null ? null : usd(v);

page("command", "Command Center", "Overview", async () => {
  const range = JSON.parse(sessionStorage.getItem("range") || "{}");
  const d = await api("dashboard", range);
  const [label, guidance, order] = GUIDANCE[d.mode] || GUIDANCE.development;
  const link = (key, node) => { node.classList.add("link"); node.tabIndex = 0; node.addEventListener("click", () => go(key));
    node.addEventListener("keydown", (e) => { if (e.key === "Enter") go(key); }); return node; };
  const dims = Object.entries(d.readiness).filter(([, r]) => r.group === "business");
  const widgets = {
    launch: ["Launch readiness", () => [
      el("div", { class: "card gate" + (d.launch.ready ? " ok" : "") }, el("div", { class: "k" }, "Launch gate"),
        el("div", { class: "v" }, d.launch.ready ? "Criteria met" : `Blocked by ${d.launch.blockers.length} item(s)`),
        el("details", {}, el("summary", {}, "Show blockers"), el("ul", {}, d.launch.blockers.map((b) => el("li", {}, b))))),
      grid(dims.map(([name, r]) => {
        const card = link("readiness", stat(cap(name), r.percent == null ? "Not defined" : r.percent + "%",
          (r.total ? `${r.met} of ${r.total} approved met` : "No approved criteria") + (r.draft ? ` · ${r.draft} draft` : "")));
        if (r.total) card.append(el("progress", { max: r.total, value: r.met, "aria-label": name }));
        return card;
      }))]],
    missions: ["Mission progress", () => [simpleTable(["Mission", "Status", "Approved criteria met"],
      d.missions.map((m) => [m.code + " " + m.title, tag(m.status), m.total ? `${m.met}/${m.total}` : m.draft ? `${m.draft} draft` : "none defined"]),
      (i) => openRecord("mission", d.missions[i].id))]],
    founder: ["Founder development", () => [grid(
      link("founder", stat("Logged experience", `${d.experience.all.days} day(s)`, `${d.experience.all.hours} h logged`)),
      link("founder", stat("Certified experience", `${d.experience.certified.days} day(s)`)),
      stat("Current pay, monthly gross", d.compensation.missing.length ? null : usd(d.compensation.monthly_minor), "From employment, not this business"))]],
    capital: ["Startup capital", () => [grid(
      link("capital", stat("Cash needed (required)", money(d.startup?.cash_needed), d.startup ? (d.startup.complete ? "All required costs known" : `${d.startup.groups.required.unknown} cost(s) unknown: not a total`) : "No configuration yet")),
      link("capital", stat("Set aside", money(d.startup?.accumulated))),
      link("capital", stat("Funding gap", money(d.startup?.gap), d.startup && !d.startup.complete ? "Minimum, not final" : "")))]],
    money: ["Money", () => [grid(
      link("accounting", stat("Cash", money(d.money.available_cash))),
      link("accounting", stat("Revenue", money(d.money.revenue), "Actual, selected range")),
      stat("Expenses", money(d.money.expenses)), stat("Profit", money(d.money.profit), "Before income tax"),
      link("simulator", stat("Projected revenue", money(d.projection?.revenue), d.projection ? "Simulation: " + d.projection.scenario : "No saved non-demo run")),
      stat("Projected profit", money(d.projection?.profit), d.projection ? "Simulation, not actual" : ""))]],
    sales: ["Customers and sales", () => [grid(
      link("crm", stat("Active customers", String(d.customers.active), `${d.customers.recurring} recurring`)),
      link("crm", stat("Leads and prospects", String(d.customers.leads))),
      link("quotes", stat("Open quotations", String(d.quotes_open))),
      link("invoicing", stat("Overdue invoices", String(d.overdue.length), usd(d.overdue.reduce((a, b) => a + b.amount, 0)))))]],
    operations: ["Operations", () => [grid(
      link("jobs", stat("Jobs in next 14 days", String(d.jobs.scheduled), `${d.jobs.total} on record`)),
      link("equipment", stat("Equipment owned", String(d.equipment.owned), `${d.equipment.down} down · ${d.equipment.planned} planned`)),
      link("people", stat("Crew utilization", d.crew_utilization_pct == null ? null : d.crew_utilization_pct + "%", "Job time over recorded weekly hours")))]],
    attention: ["Needs attention", () => [grid(
      link("risks", stat("Open risks", String(d.risks.open), `${d.risks.blocking} block launch`)),
      link("compliance", stat("Compliance open", String(d.compliance.unsatisfied), `${d.compliance.total} recorded`)),
      link("notifications", stat("Reminders", String(d.notifications.length), d.notifications[0]?.text))),
      el("div", { class: "two" },
        el("div", {}, el("h3", {}, "Recent research"), simpleTable(["Title", "Status"], d.research.map((r) => [r.title, tag(r.status)]), (i) => openRecord("research", d.research[i].id))),
        el("div", {}, el("h3", {}, "Recent decisions"), simpleTable(["Decision", "Status"], d.decisions.map((r) => [r.title, tag(r.status)]), (i) => openRecord("decision", d.decisions[i].id))))]],
  };
  const hidden = (META.values.hidden_widgets || "").split(",").filter(Boolean);
  const from = el("input", { type: "date", value: d.range.from, "aria-label": "From date" });
  const to = el("input", { type: "date", value: d.range.to, "aria-label": "To date" });
  const applyRange = () => { sessionStorage.setItem("range", JSON.stringify({ from: from.value, to: to.value })); render(); };
  const customise = () => {
    const boxes = Object.entries(widgets).map(([k, [name]]) => {
      const box = el("input", { type: "checkbox" }); box.checked = !hidden.includes(k);
      return [k, box, el("label", { class: "check" }, box, " " + name)];
    });
    panel(el("h1", {}, "Dashboard widgets"), boxes.map((b) => b[2]), button("Save", async () => {
      META.values = await api("settings", { values: { hidden_widgets: boxes.filter(([, b]) => !b.checked).map(([k]) => k).join(",") } });
      closePanel(); render();
    }, "primary"));
  };
  return [head("Command Center", `${label} mode. ${guidance}`, from, to, button("Apply range", applyRange), button("Widgets", customise)),
    order.concat(Object.keys(widgets).filter((k) => !order.includes(k))).filter((k) => !hidden.includes(k)).map((k) => {
      return el("section", {}, el("h2", {}, widgets[k][0]), widgets[k][1]());
    })];
});

page("notifications", "Reminders", "Overview", async () => {
  const items = await api("notifications");
  return [head("Reminders", "Deadlines, renewals, reviews, maintenance and overdue money. Nothing is sent anywhere.",
    button("Export to Calendar / Reminders (.ics)", () => download("ics/tasks", "landscaping-tasks.ics"))),
    simpleTable(["", "What", "Due"], items.map((n) => [tag(n.level), n.text, n.due || ""]),
      (i) => openRecord(items[i].entity, items[i].id))];
});

/* ---------- founder ---------- */
page("founder", "Founder Development", "Plan", async () => {
  const [d, assessments, competencies, experience] = await Promise.all(
    [api("dashboard"), api("records/assessment"), api("records/competency"), api("records/experience")]);
  const scale = (META.values.competency_scale || "").split(",").map((s) => s.trim()).filter(Boolean);
  const latest = {};
  for (const a of [...assessments].sort((a, b) => a.assessed_on.localeCompare(b.assessed_on))) latest[a.competency_id] = a;
  const matrix = competencies.length ? el("div", { class: "scroll" }, el("table", { class: "matrix" },
    el("thead", {}, el("tr", {}, el("th", {}, "Competency"), scale.map((s) => el("th", {}, s)))),
    el("tbody", {}, competencies.map((c) => el("tr", {}, el("th", {}, c.name),
      scale.map((s, i) => { const level = latest[c.id]?.level; return el("td", {
        class: (level != null && i < level ? "fill" : "") + (c.target_level === i + 1 ? " target" : ""),
        title: c.target_level === i + 1 ? "Target" : "" }, level === i + 1 ? "●" : ""); }))))))
    : empty("Add competencies, then record assessments. None are assumed.");
  const byMonth = {};
  for (const e of experience) byMonth[e.work_date.slice(0, 7)] = (byMonth[e.work_date.slice(0, 7)] || 0) + Number(e.hours || 0);
  const history = Object.keys(assessments.reduce((m, a) => (m[a.competency_id] = 1, m), {})).length;
  const c = d.compensation;
  return [head("Founder Development", "Stated, verified and unknown stay distinct. Logged work is not automatically qualifying contractor experience."),
    c.missing.length ? empty("Pay cannot be calculated. Missing: " + c.missing.join(", "))
      : [grid(stat("Weekly (gross)", usd(c.weekly_minor)), stat("Monthly average (gross)", usd(c.monthly_minor)), stat("Annualized (gross)", usd(c.annual_minor)),
        stat("After-tax income", null, "Depends on classification and tax filing")), el("p", { class: "sub" }, c.note)],
    el("h2", {}, "Competency matrix"), el("p", { class: "sub" }, `Filled: latest assessed level. Outlined: target. ${history} competency(ies) assessed.`), matrix,
    el("h2", {}, "Logged hours by month"), barChart(Object.entries(byMonth).sort(), { format: (v) => v + " h", label: "Hours logged per month" }),
    ["founder_fact", "experience", "employment", "compensation_history", "competency", "assessment", "development_item"].map((e) => recordTable(e))];
});

/* ---------- missions ---------- */
function dependencyGraph(missions, links) {
  const level = {}, byId = Object.fromEntries(missions.map((m) => [m.id, m]));
  const depth = (id, seen = new Set()) => {
    if (id in level) return level[id];
    if (seen.has(id)) return 0;
    seen.add(id);
    const parents = links.filter((l) => l.mission_id === id && byId[l.depends_on_id]);
    return (level[id] = parents.length ? 1 + Math.max(...parents.map((l) => depth(l.depends_on_id, seen))) : 0);
  };
  missions.forEach((m) => depth(m.id));
  const columns = {}, at = {};
  for (const m of missions) { const c = level[m.id]; columns[c] = columns[c] || []; at[m.id] = [c * 130 + 10, columns[c].length * 34 + 8]; columns[c].push(m); }
  const width = Object.keys(columns).length * 130 + 20, height = Math.max(...Object.values(columns).map((c) => c.length)) * 34 + 16;
  return el("div", { class: "chart" }, svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": "Mission dependencies" },
    links.filter((l) => at[l.mission_id] && at[l.depends_on_id]).map((l) => svg("line", { class: "edge", x1: at[l.depends_on_id][0] + 100, y1: at[l.depends_on_id][1] + 12, x2: at[l.mission_id][0], y2: at[l.mission_id][1] + 12 })),
    missions.map((m) => svg("g", { class: "node " + m.status, onclick: () => openRecord("mission", m.id) }, svg("title", {}, m.title),
      svg("rect", { x: at[m.id][0], y: at[m.id][1], width: 100, height: 24, rx: 5 }),
      svg("text", { x: at[m.id][0] + 50, y: at[m.id][1] + 16, "text-anchor": "middle" }, m.code + " " + m.title.slice(0, 11))))));
}
page("missions", "Mission Control", "Plan", async () => {
  const [d, missions, links, audit] = await Promise.all([api("dashboard"), api("records/mission"), api("records/mission_dependency"), api("audit")]);
  const log = audit.filter((a) => ["mission", "criterion", "mission_item"].includes(a.entity)).slice(0, 25);
  return [head("Mission Control", "Progress counts only criteria you approved that have current evidence, a date and a reviewer."),
    simpleTable(["Code", "Mission", "Status", "Criteria", "Progress"], d.missions.map((m) => [m.code, m.title, tag(m.status),
      m.total ? `${m.met}/${m.total}` : m.draft ? `${m.draft} draft` : "none", el("progress", { max: m.total || 1, value: m.met, "aria-label": m.title })]),
      (i) => openRecord("mission", d.missions[i].id)),
    el("h2", {}, "Dependencies"), links.length ? dependencyGraph(missions, links) : empty("No dependencies recorded. Add them from a mission's detail panel."),
    ["mission_item", "criterion"].map((e) => recordTable(e)),
    el("h2", {}, "Activity"), simpleTable(["When (UTC)", "Who", "Action", "Record"], log.map((a) => [a.ts.replace("T", " ").slice(0, 16), a.actor, a.action, words(a.entity)]))];
});

page("research", "Research & Evidence", "Plan", async () => {
  const bookmarked = (await api("records/research")).filter((r) => r.bookmarked);
  const assumptions = await api("assumptions");
  const compare = async () => {
    const rows = await api("records/research");
    const boxes = rows.map((r) => { const b = el("input", { type: "checkbox" }); return [r, b, el("label", { class: "check" }, b, " " + r.title)]; });
    const out = el("div");
    panel(el("h1", {}, "Compare research"), boxes.map((b) => b[2]), button("Compare", () => {
      const chosen = boxes.filter(([, b]) => b.checked).map(([r]) => r);
      const names = ["category", "amount", "quantity", "unit", "geography", "confidence", "verified_on", "approval", "assumptions", "limitations", "source_url"];
      out.replaceChildren(simpleTable(["", ...chosen.map((r) => r.title)], names.map((n) => [cap(n), ...chosen.map((r) => cell("research", n, r))])));
    }, "primary"), out);
  };
  return [head("Research & Evidence", "Imported research stays unverified and unapproved until you check it. Approved records with an assumption key feed pricing and scenarios.",
    button("Compare", compare)),
    Object.keys(assumptions.values).length ? [el("h2", {}, "Values in use"), simpleTable(["Key", "Value", "Source"],
      Object.entries(assumptions.values).map(([k, v]) => [words(k), v, assumptions.sources[k]]))] : null,
    bookmarked.length ? [el("h2", {}, "Bookmarked"), simpleTable(["Title", "Status"], bookmarked.map((r) => [r.title, tag(r.status)]), (i) => openRecord("research", bookmarked[i].id))] : null,
    ["research", "value_record", "backlog"].map((e) => recordTable(e))];
});

/* ---------- market ---------- */
function mapPlot(points, { lines = [], label = "Map" } = {}) {
  if (!points.length) return empty("Nothing has coordinates yet. Enter latitude and longitude to plot.");
  const lats = points.map((p) => p.lat), lons = points.map((p) => p.lon);
  const k = Math.cos((lats[0] * Math.PI) / 180);
  const w = 640, h = 360, spanX = Math.max((Math.max(...lons) - Math.min(...lons)) * k, 0.005), spanY = Math.max(Math.max(...lats) - Math.min(...lats), 0.005);
  const scale = Math.min((w - 60) / spanX, (h - 60) / spanY);
  const xy = (p) => [30 + (p.lon - Math.min(...lons)) * k * scale, h - 30 - (p.lat - Math.min(...lats)) * scale];
  return el("div", { class: "chart" }, svg("svg", { viewBox: `0 0 ${w} ${h}`, width: "100%", role: "img", "aria-label": label, class: "map" },
    lines.map((l) => svg("polyline", { class: "line l" + l.style, points: l.points.map((p) => xy(p).join(",")).join(" ") })),
    points.map((p) => { const [x, y] = xy(p); return svg("g", { onclick: p.open }, svg("title", {}, p.title),
      p.radius ? svg("circle", { cx: x, cy: y, r: p.radius * (scale / 69), class: "area" }) : null,
      svg("circle", { cx: x, cy: y, r: 6, class: "pin " + (p.kind || "") }), svg("text", { x: x + 9, y: y + 4 }, p.short || "")); })));
}
page("market", "Market Intelligence", "Plan", async () => {
  const [territories, prices, competitors] = await Promise.all([api("records/territory"), api("records/competitor_price"), api("records/competitor")]);
  const byService = {};
  for (const p of prices) (byService[p.service_label + " / " + p.unit] = byService[p.service_label + " / " + p.unit] || []).push(p.price);
  const names = Object.fromEntries(competitors.map((c) => [c.id, c.name]));
  const profit = await api("report", { name: "property_profit" });
  return [head("Market Intelligence", "Every competitor and price needs a source and a date. No market figures are assumed."),
    el("h2", {}, "Territories"), mapPlot(territories.filter((t) => t.center_lat && t.center_lon).map((t) => ({
      lat: +t.center_lat, lon: +t.center_lon, radius: +t.radius_miles || 0, short: t.name, title: `${t.name} (${t.status})`, open: () => openRecord("territory", t.id) })), { label: "Territories" }),
    el("h2", {}, "Price distribution"), Object.keys(byService).length ? Object.entries(byService).map(([name, values]) => {
      const sorted = [...values].sort((a, b) => a - b);
      return el("div", {}, el("p", {}, `${name}: ${values.length} price(s), ${usd(sorted[0])} to ${usd(sorted[sorted.length - 1])}, median ${usd(sorted[Math.floor(sorted.length / 2)])}`),
        barChart(prices.filter((p) => p.service_label + " / " + p.unit === name).map((p) => [names[p.competitor_id] || "?", p.price]), { format: usd, height: 90, label: name }));
    }) : empty("No competitor prices recorded."),
    el("h2", {}, "Profitability by property (completed jobs)"), simpleTable(["Property", "Jobs", "Job value", "Direct cost", "Margin"],
      profit.rows.map((r) => r.map((v, i) => i >= 2 ? (v == null ? "Unknown" : usd(v)) : v))),
    ["territory", "competitor", "competitor_price", "market_indicator"].map((e) => recordTable(e))];
});

page("services", "Services", "Plan", tablesPage("Service Portfolio", "What you might offer, what it needs and whether it may be launched.", ["service", "bundle", "bundle_item"]));

/* ---------- startup capital ---------- */
page("capital", "Startup Capital", "Plan", async () => {
  const configs = await api("records/startup_config");
  const table = await api("report", { name: "startup_capital" });
  const reports = await Promise.all(configs.map((c) => api("detail/startup_config", { id: c.id })));
  return [head("Startup Capital Planner", "Unknown costs stay unknown. A budget with unknown required items is never shown as complete."),
    el("h2", {}, "Configurations compared"),
    simpleTable(table.columns, table.rows.map((r) => r.map((v, i) => table.money.includes(i) ? (v == null ? "Unknown" : usd(v)) : v)),
      (i) => openRecord("startup_config", configs.find((c) => c.name === table.rows[i][0]).id)),
    reports.length ? [el("h2", {}, "Allocation by category (known costs)"), configs.map((c, i) => [el("h3", {}, c.name),
      barChart(Object.entries(reports[i].computed.categories || {}), { format: usd, height: 90, label: "Allocation for " + c.name })])] : null,
    ["startup_config", "startup_item", "capital_entry"].map((e) => recordTable(e))];
});

/* ---------- readiness ---------- */
page("readiness", "Launch Readiness", "Plan", async () => {
  const d = await api("dashboard");
  const criteria = await api("records/criterion");
  const state = (c) => c.approval !== "approved" ? c.approval : c.applicability === "not_applicable" ? "not_applicable" : !c.met ? "open"
    : !c.evidence || !c.verified_on || !c.reviewer ? "unsupported" : c.expires_on && c.expires_on < today() ? "expired" : "met";
  return [head("Launch Readiness", "A high score never overrides an unmet mandatory requirement."),
    el("div", { class: "card gate" + (d.launch.ready ? " ok" : "") }, el("div", { class: "v" }, d.launch.ready ? "Launch gate clear" : "Launch gate blocked"),
      el("ul", {}, d.launch.blockers.map((b) => el("li", {}, b)))),
    ["business", "software"].map((g) => [el("h2", {}, cap(g) + " readiness"), grid(Object.entries(d.readiness).filter(([, r]) => r.group === g).map(([n, r]) =>
      stat(cap(n), r.percent == null ? "Not defined" : r.percent + "%", `${r.met}/${r.total} approved` + (r.draft ? ` · ${r.draft} draft` : ""))))]),
    el("h2", {}, "Draft criteria waiting for your decision"),
    simpleTable(["Requirement", "Measures", "State"], criteria.filter((c) => state(c) === "draft").map((c) => [c.description, words(c.dimension), tag("draft")]),
      (i) => openRecord("criterion", criteria.filter((c) => state(c) === "draft")[i].id)),
    recordTable("criterion")];
});

/* ---------- sales ---------- */
function board(columns, items, columnOf, render_, move) {
  return el("div", { class: "board" }, columns.map((col) => el("div", { class: "lane",
    ondragover: (e) => e.preventDefault(), ondrop: act(async (e) => { e.preventDefault(); const item = items.find((i) => i.id === e.dataTransfer.getData("text")); if (item && columnOf(item) !== col) await move(item, col); }) },
    el("h3", {}, `${cap(col)} (${items.filter((i) => columnOf(i) === col).length})`),
    items.filter((i) => columnOf(i) === col).slice(0, 60).map((i) => {
      const pick = el("select", { "aria-label": "Move to", onclick: (e) => e.stopPropagation(), onchange: act(async () => move(i, pick.value)) }, columns.map((c) => el("option", { value: c }, cap(c))));
      pick.value = col;
      return el("div", { class: "ticket", draggable: "true", ondragstart: (e) => e.dataTransfer.setData("text", i.id) }, render_(i), pick);
    }))));
}
page("crm", "Customers & Pipeline", "Sell", async () => {
  const [opportunities, customers] = await Promise.all([api("records/opportunity"), api("records/customer")]);
  const funnel = customers;
  const names = Object.fromEntries(customers.map((c) => [c.id, c.name]));
  const stages = META.entities.opportunity.find((f) => f.name === "stage").choices;
  const count = (s) => funnel.filter((c) => c.status === s).length;
  const became = funnel.filter((c) => c.became_customer_on).length;
  return [head("Customers & Pipeline", "Nothing is ever sent to a customer automatically."),
    grid(stat("Contacts", String(funnel.length)), stat("Converted to customer", String(became), funnel.length ? Math.round(became / funnel.length * 100) + "% of contacts" : ""),
      stat("Leads", String(count("lead"))), stat("Active", String(count("active")))),
    el("h2", {}, "Pipeline"), opportunities.length ? board(stages, opportunities, (o) => o.stage,
      (o) => el("button", { type: "button", class: "th", onclick: () => openRecord("opportunity", o.id) }, el("b", {}, o.title || names[o.customer_id]), el("div", { class: "muted" }, names[o.customer_id] + (o.estimated_value ? " · " + usd(o.estimated_value) : ""))),
      async (o, stage) => { await api("records/opportunity/" + o.id, { data: { stage }, version: o.version }); await render(); })
      : empty("No opportunities yet."),
    ["customer", "contact", "interaction", "opportunity"].map((e) => recordTable(e))];
});

/* Property sketch: draw the outline, give one real length, get an area estimate. */
function sketchPad(record, refresh) {
  const canvas = el("canvas", { width: 420, height: 300, class: "sketch", "aria-label": "Sketch pad: click to add corners" });
  const points = [];
  const feet = el("input", { type: "text", inputmode: "decimal", placeholder: "Length of first side (ft)", "aria-label": "Length of first side in feet" });
  const out = el("p", { class: "sub" }, "Click corners in order. Then enter the real length of the first side.");
  const draw = () => {
    const g = canvas.getContext("2d");
    g.fillStyle = "#f5f7f5"; g.fillRect(0, 0, 420, 300);
    g.strokeStyle = "#d5ddd5"; for (let x = 0; x < 420; x += 20) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 300); g.stroke(); }
    for (let y = 0; y < 300; y += 20) { g.beginPath(); g.moveTo(0, y); g.lineTo(420, y); g.stroke(); }
    g.strokeStyle = "#146c3c"; g.fillStyle = "rgba(34,197,94,.25)"; g.lineWidth = 2;
    g.beginPath(); points.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); if (points.length > 2) { g.closePath(); g.fill(); } g.stroke(); g.lineWidth = 1;
    let area = 0;
    points.forEach((p, i) => { const q = points[(i + 1) % points.length]; area += p[0] * q[1] - q[0] * p[1]; g.fillStyle = "#146c3c"; g.fillRect(p[0] - 3, p[1] - 3, 6, 6); });
    const side = points.length > 1 ? Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]) : 0;
    const length = parseFloat(feet.value);
    out.textContent = points.length > 2 && side && length > 0 ? `Estimated area: ${Math.round(Math.abs(area) / 2 * (length / side) ** 2).toLocaleString()} sq ft (from your sketch, not a survey).`
      : "Click corners in order. Then enter the real length of the first side.";
  };
  canvas.addEventListener("pointerdown", (e) => { const r = canvas.getBoundingClientRect(); points.push([(e.clientX - r.left) * 420 / r.width, (e.clientY - r.top) * 300 / r.height]); draw(); });
  feet.addEventListener("input", draw);
  setTimeout(draw);
  return el("details", {}, el("summary", {}, "Sketch and measure"), canvas, out, el("div", { class: "bar" }, feet,
    button("Undo point", () => { points.pop(); draw(); }), button("Clear", () => { points.length = 0; draw(); }),
    button("Save sketch to documents", async () => {
      await api("documents/add", { name: `sketch-${today()}.png`, content: canvas.toDataURL("image/png").split(",")[1], category: "sketch", linked_type: "property", linked_id: record.id, note: out.textContent });
      toast("Sketch saved."); await refresh();
    })));
}
DETAIL_EXTRA.property = (r) => sketchPad(r, () => openRecord("property", r.id));
page("properties", "Properties", "Sell", async () => {
  const properties = await api("records/property");
  return [head("Properties", "Entry instructions and hazards are sensitive; they never leave this Mac."),
    mapPlot(properties.filter((p) => p.lat && p.lon).slice(0, 400).map((p) => ({ lat: +p.lat, lon: +p.lon, title: p.address, open: () => openRecord("property", p.id) })), { label: "Property locations" }),
    recordTable("property")];
});

/* ---------- quotes and estimating ---------- */
EXTRA_ACTIONS.quote = (r, c, refresh) => [
  button("Printable PDF", () => download("pdf", r.number + ".pdf", { entity: "quote", id: r.id })),
  ["draft", "sent"].includes(r.status) && button("Accept (create contracts and jobs)", async () => {
    const starts = prompt("Start date for recurring work (YYYY-MM-DD):", today());
    if (starts === null) return;
    const out = await api("action/accept_quote", { id: r.id, starts_on: starts });
    toast(`Accepted: ${out.contracts} contract(s), ${out.jobs} one-time job(s).`); await refresh();
  }),
  r.status !== "accepted" && button("Revise", async () => { const n = await api("action/revise_quote", { id: r.id }); toast("Revision " + n.number); await openRecord("quote", n.id); await render(); })];

async function estimator() {
  const [assumed, quotes, properties] = await Promise.all([api("assumptions"), api("records/quote"), api("options/property")]);
  const inputs = {}, rows = [];
  for (const [key, label] of META.estimate_fields) {
    const input = key === "method" ? el("select", {}, ["custom", "flat", "hourly", "area"].map((v) => el("option", { value: v }, cap(v))))
      : el("input", { type: "text", inputmode: "decimal" });
    input.id = "est-" + key;
    if (assumed.values[key] != null) input.value = assumed.values[key];
    inputs[key] = input;
    rows.push(el("div", {}, el("label", { for: input.id }, label), input, assumed.sources[key] && el("div", { class: "muted small" }, assumed.sources[key])));
  }
  const out = el("div");
  const drafts = quotes.filter((q) => q.status === "draft");
  const calculate = async () => {
    const data = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value || null]));
    const r = await api("estimate", { inputs: data });
    if (r.missing.length) { out.replaceChildren(empty("Cannot estimate. Missing: " + r.missing.join(", "))); return; }
    const quote = el("select", { "aria-label": "Draft quotation" }, drafts.map((q) => el("option", { value: q.id }, q.number)));
    const property = el("select", { "aria-label": "Property" }, properties.map((p) => el("option", { value: p.id }, p.title)));
    const description = el("input", { type: "text", value: "Landscaping service", "aria-label": "Line description" });
    const every = el("input", { type: "text", inputmode: "numeric", placeholder: "Every N days (blank = once)", "aria-label": "Frequency in days" });
    out.replaceChildren(grid(["direct_labor", "equipment", "materials", "travel", "overhead", "total_cost", "minimum_price", "target_price", "price", "profit"].map((k) => stat(cap(k), usd(r[k]))),
      stat("Profit margin", r.margin_pct == null ? null : r.margin_pct + "%", "Profit ÷ price"), stat("Markup", r.markup_pct == null ? null : r.markup_pct + "%", "Profit ÷ cost. Not the same as margin.")),
      r.below_minimum ? el("p", { class: "error" }, "The price is below the minimum needed to cover cost.") : null,
      drafts.length && properties.length ? el("div", { class: "bar" }, "Add to", quote, property, description, every, button("Add quote line", async () => {
        await api("records/quote_line", { data: { quote_id: quote.value, property_id: property.value, description: description.value, quantity: "1", unit_price: (r.price / 100).toFixed(2), frequency_days: every.value || null } });
        toast("Line added.");
      }, "primary")) : el("p", { class: "sub" }, "Create a draft quotation and a property to save this price as a line."));
  };
  return el("section", {}, el("h2", {}, "Estimator"), el("p", { class: "sub" }, "Every figure comes from these inputs. Defaults come only from your settings and approved research."),
    el("div", { class: "form-grid" }, rows), el("div", { class: "bar" }, button("Calculate", calculate, "primary")), out);
}
page("quotes", "Quotes & Pricing", "Sell", async () => [head("Quotes & Pricing", "Margin is profit divided by price; markup is profit divided by cost."),
  await estimator(), ["quote", "quote_line"].map((e) => recordTable(e))]);

page("contracts", "Contracts", "Sell", async () => {
  const through = el("input", { type: "date", value: addDays(today(), 28), "aria-label": "Generate through" });
  const contracts = await api("records/contract");
  const active = contracts.filter((c) => c.status === "active");
  const monthly = active.reduce((a, c) => a + c.price_per_visit * (c.frequency_unit === "monthly" ? 1 : 30.4 / c.frequency_days), 0);
  return [head("Contracts & Recurring Services", "Contracted revenue is an expectation. It becomes revenue only when work is invoiced.",
    through, button("Generate jobs", async () => { const r = await api("action/generate_jobs", { through: through.value }); toast(`${r.created} job(s) created through ${r.through}.`); await render(); }, "primary")),
    grid(stat("Active contracts", String(active.length)), stat("Contracted per month (estimate)", usd(Math.round(monthly)), "Not collected revenue")),
    recordTable("contract")];
});

page("marketing", "Marketing", "Sell", async () => {
  const t = await api("report", { name: "marketing" });
  return [head("Marketing", "Brand work can come from an internal or external supplier."),
    simpleTable(t.columns, t.rows.map((r) => r.map((v, i) => v == null ? "Unknown" : t.money.includes(i) ? usd(v) : v))),
    ["channel", "campaign"].map((e) => recordTable(e))];
});

/* ---------- operations ---------- */
EXTRA_ACTIONS.job = (r, c, refresh) => [
  r.status === "completed" && button("Create invoice", async () => { const i = await api("action/invoice_job", { id: r.id }); await openRecord("invoice", i.id); await render(); })];

async function calendarView() {
  const jobs = await api("records/job"), properties = Object.fromEntries((await api("options/property")).map((p) => [p.id, p.title]));
  const crews = Object.fromEntries((await api("options/crew")).map((p) => [p.id, p.title]));
  let mode = sessionStorage.getItem("cal") || "week", anchor = sessionStorage.getItem("calDate") || today();
  const box = el("div");
  const chip = (j) => el("button", { type: "button", class: "chip " + j.status, onclick: () => openRecord("job", j.id) },
    `${j.start_time || ""} ${properties[j.property_id] || ""}`.trim() + (j.crew_id ? " · " + crews[j.crew_id] : ""));
  const on = (day) => jobs.filter((j) => j.scheduled_on === day && j.status !== "cancelled").sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
  const draw = () => {
    sessionStorage.setItem("cal", mode); sessionStorage.setItem("calDate", anchor);
    const date = new Date(anchor + "T12:00:00");
    let days;
    if (mode === "day") days = [anchor];
    else {
      let start = mode === "week" ? addDays(anchor, -((date.getDay() + 6) % 7)) : anchor.slice(0, 8) + "01";
      if (mode === "month") start = addDays(start, -((new Date(start + "T12:00:00").getDay() + 6) % 7));
      days = Array.from({ length: mode === "week" ? 7 : 42 }, (_, i) => addDays(start, i));
    }
    box.replaceChildren(el("div", { class: "cal " + mode }, days.map((d) => el("div", { class: "day" + (d === today() ? " today" : "") + (mode === "month" && d.slice(0, 7) !== anchor.slice(0, 7) ? " other" : "") },
      el("div", { class: "muted small" }, new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })), on(d).map(chip)))));
    title.textContent = mode === "month" ? date.toLocaleDateString("en-US", { month: "long", year: "numeric" }) : anchor;
  };
  const step = (n) => { anchor = mode === "month" ? (() => { const d = new Date(anchor.slice(0, 8) + "01T12:00:00"); d.setMonth(d.getMonth() + n); return d.toLocaleDateString("en-CA"); })() : addDays(anchor, n * (mode === "week" ? 7 : 1)); draw(); };
  const title = el("b");
  const select = el("select", { "aria-label": "Calendar view", onchange: () => { mode = select.value; draw(); } }, ["day", "week", "month"].map((m) => el("option", { value: m }, cap(m))));
  select.value = mode;
  draw();
  return el("section", {}, el("div", { class: "bar" }, el("h2", {}, "Calendar"), button("‹", () => step(-1)), button("Today", () => { anchor = today(); draw(); }), button("›", () => step(1)), select, title,
    button("Export .ics", () => download("ics/jobs", "landscaping-jobs.ics"))), box);
}
page("jobs", "Jobs & Scheduling", "Operate", async () => {
  const jobs = await api("records/job"), properties = Object.fromEntries((await api("options/property")).map((p) => [p.id, p.title]));
  const lanes = ["draft", "scheduled", "assigned", "in_progress", "completed"];
  const recent = jobs.filter((j) => lanes.includes(j.status) && (!j.scheduled_on || j.scheduled_on >= addDays(today(), -14)) && (!j.scheduled_on || j.scheduled_on <= addDays(today(), 28)));
  return [head("Jobs & Scheduling", "Crew and equipment conflicts are refused. Completing a job needs the actual minutes."),
    await calendarView(),
    el("h2", {}, "Board (two weeks back, four ahead)"), recent.length ? board(lanes, recent, (j) => j.status,
      (j) => el("button", { type: "button", class: "th", onclick: () => openRecord("job", j.id) }, el("b", {}, properties[j.property_id]), el("div", { class: "muted" }, j.scheduled_on || "No date")),
      async (j, status) => { await api("records/job/" + j.id, { data: { status }, version: j.version }); await render(); }) : empty("No open or completed jobs in this window. Invoiced jobs are in the table below."),
    ["job", "job_equipment", "time_entry"].map((e) => recordTable(e))];
});

DETAIL_EXTRA.route = (r, c) => {
  const points = c.stops.filter((s) => s.point).map((s, i) => ({ lat: s.point[0], lon: s.point[1], short: String(i + 1), title: s.address }));
  const line = (order) => [...(c.start ? [c.start] : []), ...order, ...(c.start ? [c.start] : [])].map((p) => ({ lat: p[0], lon: p[1] }));
  const current = c.stops.filter((s) => s.point).map((s) => s.point);
  const best = c.optimized_order ? c.optimized_order.map((id) => c.stops.find((s) => s.stop_id === id).point) : [];
  return el("div", {}, el("p", { class: "sub" }, c.method + (c.missing_coordinates.length ? " Missing coordinates: " + c.missing_coordinates.join(", ") : "")),
    mapPlot(points, { lines: [{ style: 0, points: line(current) }, { style: 1, points: best.length ? line(best) : [] }], label: "Route" }),
    c.miles != null && el("p", {}, `Current order ${c.miles} mi. Suggested order ${c.optimized_miles ?? "?"} mi.` + (c.travel_minutes != null ? ` About ${c.travel_minutes} min driving at your average speed.` : "")));
};
EXTRA_ACTIONS.route = (r, c, refresh) => [c.optimized_order && button("Use suggested order", async () => { await api("action/apply_route_order", { id: r.id }); await refresh(); })];
page("routes", "Routes", "Operate", async () => [head("Routes", "Distances are straight lines between coordinates, not road or traffic data."), ["route", "route_stop"].map((e) => recordTable(e))]);

page("people", "People & Crews", "Operate", async () => {
  const t = await api("report", { name: "crew_productivity" });
  return [head("People & Crews", "Labor cost here is an estimate for planning, not payroll."),
    el("h2", {}, "Crew productivity this year"), simpleTable(t.columns, t.rows.map((r) => r.map((v, i) => v == null ? "Unknown" : t.money.includes(i) ? usd(v) : v))),
    ["crew", "employee", "time_entry", "employee_record"].map((e) => recordTable(e))];
});

EXTRA_ACTIONS.equipment = (r, c, refresh) => [!c.in_books && r.purchase_price && r.purchase_date && button("Record purchase in books", async () => {
  const funding = prompt("Paid from: checking, cash, loan, payable or contribution (something you already owned):", "checking");
  if (!funding) return;
  await api("action/purchase_equipment", { id: r.id, funding: funding.trim().toLowerCase() }); toast("Posted."); await refresh();
})];
EXTRA_ACTIONS.maintenance = (r, c, refresh) => [r.status === "done" && r.cost && button("Post cost to books", async () => { await api("action/post_maintenance", { id: r.id, paid_from: "checking" }); toast("Posted."); await refresh(); })];
page("equipment", "Equipment & Maintenance", "Operate", async () => {
  const t = await api("report", { name: "equipment_utilization" });
  return [head("Equipment & Maintenance", "Planned purchases and owned assets are kept apart."),
    el("h2", {}, "Utilization and ownership cost"), simpleTable(t.columns, t.rows.map((r) => r.map((v, i) => v == null ? "—" : t.money.includes(i) ? usd(v) : v))),
    ["equipment", "maintenance"].map((e) => recordTable(e))];
});

EXTRA_ACTIONS.purchase_order = (r, c, refresh) => [r.status === "ordered" && button("Receive order", async () => { await api("action/receive_po", { id: r.id }); toast("Received: stock and bill recorded."); await refresh(); })];
page("inventory", "Inventory & Purchasing", "Operate", tablesPage("Inventory & Purchasing", "Stock can never go negative.", ["item", "stock_movement", "purchase_order", "po_line", "supplier"]));
page("sops", "Procedures", "Operate", tablesPage("Standard Operating Procedures", "Attach a procedure to a job from the job's edit form.", ["procedure"]));

/* ---------- money ---------- */
const reportTable = (t) => el("div", {}, el("p", { class: "sub" }, t.note), simpleTable(t.columns,
  t.rows.map((r) => r.map((v, i) => v == null ? "—" : t.money.includes(i) ? usd(v) : t.columns[2] === "Unit" && i === 1 ? (r[2] === "money" ? usd(v) : r[2] === "pct" ? v + "%" : v) : v))));

function journalForm(accounts) {
  const date = el("input", { type: "date", value: today(), "aria-label": "Entry date" }), memo = el("input", { type: "text", placeholder: "Memo", "aria-label": "Memo" });
  const lines = el("div");
  const add = () => lines.append(el("div", { class: "bar line" }, el("select", { "aria-label": "Account" }, accounts.map((a) => el("option", { value: a.id }, a.title))),
    el("input", { type: "text", inputmode: "decimal", placeholder: "Debit", "aria-label": "Debit" }), el("input", { type: "text", inputmode: "decimal", placeholder: "Credit", "aria-label": "Credit" })));
  add(); add();
  return el("details", {}, el("summary", {}, "Manual journal entry"), el("div", { class: "bar" }, date, memo), lines, el("div", { class: "bar" }, button("Add line", add), button("Post entry", async () => {
    await api("action/journal_entry", { date: date.value, memo: memo.value, lines: [...lines.children].map((l) => { const [a, d, c] = l.querySelectorAll("select,input"); return { account_id: a.value, debit: d.value, credit: c.value }; }).filter((l) => l.debit || l.credit) });
    toast("Posted."); await render();
  }, "primary")));
}
EXTRA_ACTIONS.expense = (r, c, refresh) => [!r.reversed_on && button("Reverse", async () => { if (confirm("Reverse this expense in the books?")) { await api("action/reverse", { entity: "expense", id: r.id, version: r.version }); await refresh(); } }, "danger")];
EXTRA_ACTIONS.money_event = (r, c, refresh) => [!r.reversed_on && button("Reverse", async () => { if (confirm("Reverse this entry in the books?")) { await api("action/reverse", { entity: "money_event", id: r.id, version: r.version }); await refresh(); } }, "danger")];

page("accounting", "Accounting", "Money", async () => {
  const from = el("input", { type: "date", value: sessionStorage.getItem("accFrom") || today().slice(0, 4) + "-01-01", "aria-label": "From" });
  const to = el("input", { type: "date", value: sessionStorage.getItem("accTo") || today(), "aria-label": "To" });
  const range = { from: from.value, to: to.value };
  const reports = await Promise.all(["income_statement", "balance_sheet", "cash_flow", "indicators", "ar_aging", "ap_aging", "budget_vs_actual"].map((name) => api("report", Object.assign({ name }, range))));
  const journal = await api("journal"), accounts = await api("options/account");
  const month = el("input", { type: "month", value: today().slice(0, 7), "aria-label": "Depreciation month" });
  return [head("Accounting", "Double-entry books. Profit, cash and owner draws are kept distinct. This is not certified accounting or tax software.",
    from, to, button("Apply", () => { sessionStorage.setItem("accFrom", from.value); sessionStorage.setItem("accTo", to.value); render(); })),
    reports.map((t) => el("section", {}, el("div", { class: "bar" }, el("h2", {}, t.title)), reportTable(t))),
    el("h2", {}, "Depreciation"), el("div", { class: "bar" }, month, button("Post month", async () => {
      const r = await api("action/depreciation", { month: month.value });
      toast(`${r.posted} asset(s) posted` + (r.skipped_no_useful_life.length ? `. No useful life: ${r.skipped_no_useful_life.join(", ")}` : "")); await render();
    })),
    el("h2", {}, `Journal (latest 50 of ${journal.total})`), journalForm(accounts),
    journal.rows.length ? el("div", { class: "scroll" }, el("table", {}, el("tbody", {}, journal.rows.map((j) => el("tr", {}, el("td", {}, j.entry_date), el("td", {}, j.memo),
      el("td", {}, j.lines.map((l) => el("div", {}, `${l.debit ? "Dr" : "Cr"} ${l.code} ${l.name} ${usd(l.debit || l.credit)}`))))))))
      : empty("No entries yet."),
    ["expense", "money_event", "bill", "bill_payment", "loan", "budget", "account"].map((e) => recordTable(e))];
});

EXTRA_ACTIONS.invoice = (r, c, refresh) => [
  button("Printable PDF", () => download("pdf", r.number + ".pdf", { entity: "invoice", id: r.id })),
  r.status === "draft" && button("Issue", async () => { await api("records/invoice/" + r.id, { data: { status: "issued" }, version: r.version }); await refresh(); }),
  r.status === "issued" && c.outstanding > 0 && button("Record payment", () => editor("payment", null, { invoice_id: r.id, paid_on: today(), amount: (c.outstanding / 100).toFixed(2) }, refresh)),
  r.status === "issued" && button("Void", async () => { if (confirm("Void this invoice? It stays on record.")) { await api("records/invoice/" + r.id, { data: { status: "void" }, version: r.version }); await refresh(); } }, "danger")];
page("invoicing", "Invoicing & Receivables", "Money", async () => {
  const aging = await api("report", { name: "ar_aging" });
  return [head("Invoicing & Receivables", "Records payments you received. No payment is processed here."),
    reportTable(aging), ["invoice", "invoice_line", "payment"].map((e) => recordTable(e))];
});
page("ownership", "Ownership", "Money", async () => {
  const [owners, changes_] = await Promise.all([api("records/owner"), api("records/ownership_change")]);
  const current = owners.filter((o) => o.status === "approved");
  const total = current.reduce((a, o) => a + Number(o.ownership_pct || 0), 0);
  return [head("Ownership & Partnership", "Nothing about percentages is assumed. Simulated changes never alter approved records."),
    grid(stat("Approved owners", String(current.length)), stat("Approved ownership total", current.length ? total + "%" : null, total > 100 ? "Over 100%: check the records" : "")),
    ["owner", "ownership_change"].map((e) => recordTable(e))];
});

/* ---------- control ---------- */
page("compliance", "Compliance", "Control", tablesPage("Compliance", "Requirements need a source. This is not legal advice.", ["requirement"]));
page("risks", "Risks", "Control", async () => {
  const risks = (await api("records/risk")).filter((r) => r.status !== "closed");
  return [head("Risk Register", "Likelihood and impact stay blank until you assess them."),
    el("h2", {}, "Severity grid"), el("div", { class: "heat" }, [5, 4, 3, 2, 1].map((imp) => [1, 2, 3, 4, 5].map((l) => {
      const here = risks.filter((r) => r.likelihood === l && r.impact === imp);
      return el("div", { class: "h" + Math.min(3, Math.floor(l * imp / 7)), title: `Likelihood ${l}, impact ${imp}: ${here.map((r) => r.title).join("; ")}` }, here.length || "");
    }))), el("p", { class: "sub" }, `Likelihood → across, impact ↑ up. ${risks.filter((r) => !r.likelihood || !r.impact).length} open risk(s) not yet assessed.`),
    recordTable("risk")];
});
page("decisions", "Decisions", "Control", tablesPage("Decision Register", "Approved decisions are locked. Supersede them to change course.", ["decision"]));
page("documents", "Documents", "Control", async () => {
  const q = el("input", { type: "search", placeholder: "Search name, tags, notes", "aria-label": "Search documents" });
  const category = el("select", { "aria-label": "Filter category" }, el("option", { value: "" }, "All categories"), META.document_categories.map((c) => el("option", { value: c }, cap(c))));
  const holder = el("div");
  const reload = async () => holder.replaceChildren(documentList(await api("documents/list", { q: q.value, category: category.value || null }), reload));
  q.addEventListener("input", () => reload().catch(fail)); category.addEventListener("change", () => reload().catch(fail));
  await reload();
  return [head("Document Center", "One copy per file content, checked when opened, and included in backups."), uploader({}, reload), el("div", { class: "bar" }, q, category), holder];
});
page("reports", "Reports", "Control", async () => {
  const pick = el("select", { "aria-label": "Report" }, META.reports.map((r) => el("option", { value: r }, cap(r))));
  pick.value = sessionStorage.getItem("report") || "monthly";
  const from = el("input", { type: "date", value: today().slice(0, 4) + "-01-01", "aria-label": "From" }), to = el("input", { type: "date", value: today(), "aria-label": "To" });
  const out = el("div");
  const body = () => ({ name: pick.value, from: from.value, to: to.value });
  const run = async () => {
    sessionStorage.setItem("report", pick.value);
    const t = await api("report", body());
    const chart = ["monthly", "annual"].includes(t.title.split(" ")[0].toLowerCase()) ? barChart(t.rows.map((r) => [r[0], r[1]]), { format: usd, label: "Revenue" }) : null;
    out.replaceChildren(el("h2", {}, t.title), ...(chart ? [chart] : []), reportTable(t));
  };
  pick.addEventListener("change", () => run().catch(fail));
  await run();
  const file = (format) => () => download("report", `${pick.value}.${format}`, Object.assign(body(), { format }));
  return [head("Reports", "Computed from records each time. Blank means the records do not support the figure."),
    el("div", { class: "bar" }, pick, from, to, button("Run", run, "primary"), button("CSV", file("csv")), button("PDF", file("pdf")), button("JSON", async () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await api("report", body()), null, 1)], { type: "application/json" }));
      el("a", { href: url, download: pick.value + ".json" }).click();
    })), out];
});

/* ---------- system ---------- */
page("handoffs", "Handoffs", "System", async () => {
  const history = await api("handoffs");
  const box = el("textarea", { rows: 8, "aria-label": "Handoff JSON", placeholder: "Paste a handoff, or choose a file" });
  const result = el("div");
  const file = el("input", { type: "file", accept: ".json", "aria-label": "Handoff file", onchange: async () => { if (file.files[0]) box.value = await file.files[0].text(); result.replaceChildren(); } });
  box.addEventListener("input", () => result.replaceChildren());
  const preview = async () => {
    try {
      const text = box.value, p = await api("handoff/preview", { text });
      const checks = [];
      const rows = p.items.map((i) => {
        const can = i.status === "new" || i.status === "conflict";
        const c = el("input", { type: "checkbox", disabled: !can, "aria-label": "Accept item " + (i.index + 1) });
        c.checked = i.status === "new";
        checks.push([i.index, c]);
        return el("tr", {}, el("td", {}, c), el("td", {}, words(i.type)), el("td", {}, tag(i.status)), el("td", {}, i.message, el("pre", {}, JSON.stringify(i.data, null, 1))));
      });
      result.replaceChildren(el("h2", {}, "Proposed changes: " + p.handoff_id), el("div", { class: "scroll" }, el("table", {}, el("tbody", {}, rows))),
        el("div", { class: "bar" }, button("Apply selected", async () => {
          const accepted = checks.filter(([, c]) => c.checked && !c.disabled).map(([i]) => i);
          if (!confirm(accepted.length ? `Apply ${accepted.length} item(s)?` : "Reject this whole handoff?")) return;
          const r = await api("handoff/apply", { text, accepted, token: p.token });
          toast(`Handoff ${r.status}: ${r.records_created} record(s).` + (r.safety_backup ? " To undo, restore " + r.safety_backup : "")); await render();
        }, "primary")));
    } catch (e) { result.replaceChildren(el("p", { class: "error" }, e.message)); }
  };
  return [head("Handoffs", "Nothing changes until you review the preview and apply. A backup is taken first. Format: docs/HANDOFF_SPEC.md."),
    el("div", { class: "bar" }, file), box,
    el("div", { class: "bar" }, button("Preview", preview, "primary"), button("Download review brief", () => download("brief", "landscaping-review-brief.md"))),
    result, el("h2", {}, "History"),
    history.length ? history.map((h) => el("details", { class: "card" }, el("summary", {}, h.handoff_id + " · " + h.created_at.slice(0, 10) + " · ", tag(h.status)), el("pre", {}, JSON.stringify(JSON.parse(h.report), null, 1))))
      : empty("No handoffs imported.")];
});

page("settings", "Settings & Backup", "System", async () => {
  const [backups, values] = await Promise.all([api("backups"), api("settings")]);
  const inputs = {}, groups = {};
  for (const s of META.settings) {
    if (s.key === "hidden_widgets" || s.key === "active_startup_config") continue;
    const input = s.kind.startsWith("choice:") ? el("select", {}, el("option", { value: "" }, "—"), s.kind.slice(7).split("|").map((v) => el("option", { value: v }, cap(v))))
      : el("input", { type: "text" });
    input.id = "set-" + s.key; input.value = values[s.key] ?? "";
    inputs[s.key] = input;
    (groups[s.group] = groups[s.group] || []).push(el("div", {}, el("label", { for: input.id }, s.label), input));
  }
  const preview = el("div");
  return [head("Settings & Backup", "Blank means not set; nothing is assumed."),
    Object.entries(groups).map(([name, rows]) => el("section", {}, el("h2", {}, name), el("div", { class: "form-grid" }, rows))),
    el("div", { class: "bar" }, button("Save settings", async () => {
      META.values = await api("settings", { values: Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value || null])) });
      applyTheme(); toast("Settings saved."); await render();
    }, "primary")),
    el("h2", {}, "Backups"), el("div", { class: "bar" }, button("Back up now", async () => { await api("backups/create", {}); toast("Backup made and verified."); await render(); }, "primary"),
      button("Export all data (JSON)", () => download("export", "landscaping-export.json"))),
    el("p", { class: "sub" }, "Backups and exports contain personal details and are not encrypted. They sit on this Mac only; copy one elsewhere regularly."),
    preview,
    el("div", { class: "scroll" }, el("table", {}, el("tbody", {}, backups.slice(0, 30).map((b) => el("tr", {}, el("td", {}, b.name), el("td", {}, Math.ceil(b.bytes / 1024) + " KB"),
      el("td", {}, el("span", { class: "bar" }, button("Verify", async () => { await api("backups/verify", { name: b.name }); toast("Backup verified."); }),
        button("Preview restore", async () => {
          const p = await api("backups/preview", { name: b.name });
          preview.replaceChildren(el("h3", {}, "If you restore " + p.name), simpleTable(["Table", "Now", "In backup", "Change"], p.tables.filter((t) => t.change || t.table === "audit_log").map((t) => [words(t.table), t.current, t.backup, t.change])),
            el("div", { class: "bar" }, button("Restore this backup", async () => {
              if (!confirm("Replace current records with this backup? A safety backup is made first.")) return;
              const r = await api("backups/restore", { name: p.name }); toast("Restored. Safety copy: " + r.safety_backup); await render();
            }, "danger")));
          preview.scrollIntoView({ block: "nearest" });
        }))))))))];
});

page("diagnostics", "Diagnostics", "System", async () => {
  const [d, audit] = await Promise.all([api("diagnostics"), api("audit")]);
  const ok = (v) => v ? tag("done") : tag("invalid");
  return [head("Diagnostics", "Data folder: " + d.data_folder, [button("Measure 3D performance (about 25 s)", () => { SIM.bench = true; go("simulator"); }),
    button("Quit app", async () => {
      if (!confirm("Stop Landscaping Terminal? Open it again from its icon.")) return;
      await api("shutdown", {});
      document.body.replaceChildren(el("p", { class: "sub" }, "Landscaping Terminal has stopped. You can close this tab."));
    })]),
    grid(stat("Database integrity", d.integrity), stat("Broken links", String(d.broken_links)), stat("Version", d.version, "Schema " + d.schema + " · SQLite " + d.sqlite),
      stat("Backups", String(d.backups.count), d.backups.latest)),
    el("h2", {}, "Reconciliation"), simpleTable(["Check", "Result"], [["Unbalanced journal entries", String(d.reconciliation.unbalanced_entries)],
      ["Balance sheet balances", ok(d.reconciliation.balance_sheet_balances)], ["Receivables match invoices", ok(d.reconciliation.receivables_match_invoices)],
      ["Cash flow reconciles", ok(d.reconciliation.cash_flow_reconciles)]]),
    el("h2", {}, "Possible duplicates"), d.duplicates.length ? el("ul", {}, d.duplicates.map((x) => el("li", {}, x))) : empty("None found."),
    el("h2", {}, "Integrations"), simpleTable(["Integration", "Status"], Object.entries(d.integrations).map(([k, v]) => [words(k), v])),
    el("h2", {}, "Record counts"), simpleTable(["Table", "Records"], Object.entries(d.counts).filter(([, n]) => n).map(([k, n]) => [words(k), n])),
    el("h2", {}, "Audit log (latest 300)"), simpleTable(["When (UTC)", "Who", "Action", "Record"], audit.map((a) => [a.ts.replace("T", " ").slice(0, 19), a.actor, a.action, words(a.entity)]))];
});
