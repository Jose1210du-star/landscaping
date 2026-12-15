"use strict";
/* Shell: navigation, breadcrumbs, search, command palette and shortcuts. */
const GROUPS = ["Overview", "Plan", "Simulate", "Sell", "Operate", "Money", "Control", "System"];
const current = () => (location.hash.slice(1) in PAGES ? location.hash.slice(1) : "command");
let drawing = 0, leaving = null;

async function render() {
  const key = current(), mine = ++drawing;
  const [title, group, build_] = PAGES[key];
  $("#crumb").textContent = `${group} / ${title}`;
  for (const b of $("#nav").querySelectorAll("button[data-page]")) b.setAttribute("aria-current", b.dataset.page === key ? "page" : "false");
  if (leaving) { leaving(); leaving = null; }
  const main = $("#main"), scroll = main.dataset.page === key ? main.scrollTop : 0;
  if (main.dataset.page !== key) main.replaceChildren(el("p", { class: "muted" }, "Loading…"));
  try {
    const content = await build_();
    if (mine !== drawing) return;
    main.replaceChildren(...content.flat(5).filter(Boolean));
    main.dataset.page = key;
    main.scrollTop = scroll;
  } catch (e) {
    if (mine === drawing) main.replaceChildren(el("p", { class: "error" }, "Could not load: " + e.message));
  }
}
const go = (key) => { closePanel(); if (matchMedia("(max-width: 820px)").matches) document.body.classList.remove("collapsed"); if (current() === key) render(); else location.hash = key; };
const applyTheme = () => { document.body.dataset.theme = META.values.theme || "dark"; };

let matches = [], cursor = 0;
function palette(open) {
  $("#palette").hidden = !open;
  if (open) { $("#palette-input").value = ""; cursor = 0; drawPalette(); $("#palette-input").focus(); }
}
function drawPalette() {
  const q = $("#palette-input").value.toLowerCase();
  const commands = [...Object.entries(PAGES).map(([k, p]) => ["Go to " + p[0], () => go(k)]),
    ...Object.keys(META.entities).map((e) => ["New: " + singular(e), () => editor(e, null).catch(fail)]),
    ["Back up now", () => api("backups/create", {}).then(() => toast("Backup made.")).catch(fail)],
    ["Keyboard shortcuts", () => shortcuts()]];
  matches = commands.filter(([n]) => q.split(/\s+/).every((w) => n.toLowerCase().includes(w))).slice(0, 40);
  cursor = Math.min(cursor, Math.max(matches.length - 1, 0));
  $("#palette-list").replaceChildren(...matches.map(([n, run], i) =>
    el("li", { class: i === cursor ? "on" : "", onclick: () => { palette(false); run(); } }, n)));
}
function shortcuts() {
  panel(el("h1", {}, "Keyboard shortcuts"), simpleTable(["Keys", "Action"], [["⌘K or Ctrl+K", "Command palette"], ["/", "Search records"],
    ["g then c / j / s / a / r", "Command Center / Jobs / Simulator / Accounting / Reports"], ["[", "Collapse navigation"], ["Esc", "Close panel or palette"],
    ["Simulator: space", "Play or pause"], ["Simulator: . ", "Step one minute"]]));
}

async function search() {
  const q = $("#search").value.trim();
  if (q.length < 2) return render();
  try {
    const hits = await api("search", { q });
    if ($("#search").value.trim() !== q) return;
    drawing++;
    $("#main").dataset.page = "";
    $("#main").replaceChildren(...head("Search", `${hits.length} result(s) for “${q}”`), simpleTable(["Type", "Record"],
      hits.map((h) => [singular(h.entity), h.title]), (i) => openRecord(hits[i].entity, hits[i].id)));
  } catch (e) { fail(e); }
}

let chord = 0;
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); return palette($("#palette").hidden); }
  if (!$("#palette").hidden) {
    if (e.key === "Escape") palette(false);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); cursor = (cursor + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % (matches.length || 1); drawPalette();
    } else if (e.key === "Enter" && matches[cursor]) { palette(false); matches[cursor][1](); }
    return;
  }
  if (e.key === "Escape") return closePanel();
  if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  if (e.key === "/") { e.preventDefault(); $("#search").focus(); }
  if (e.key === "[") document.body.classList.toggle("collapsed");
  if (Date.now() - chord < 900) {
    const key = { c: "command", j: "jobs", s: "simulator", a: "accounting", r: "reports" }[e.key];
    chord = 0;
    if (key) return go(key);
  }
  if (e.key === "g") chord = Date.now();
});

(async () => {
  try { META = await api("meta"); } catch (e) { $("#main").textContent = e.message; return; }
  applyTheme();
  $("#nav").append(...GROUPS.map((group) => el("details", { open: true }, el("summary", {}, group),
    Object.entries(PAGES).filter(([, p]) => p[1] === group).map(([key, p]) =>
      el("button", { "data-page": key, title: p[0], onclick: () => go(key) }, el("b", {}, p[0][0]), el("span", {}, p[0]))))));
  const mode = el("select", { "aria-label": "Operating mode", onchange: act(async () => {
    META.values = await api("settings", { values: { mode: mode.value } });
    await render();
  }) }, ["development", "prelaunch", "operational"].map((m) => el("option", { value: m }, cap(m))));
  mode.value = META.values.mode;
  $("#mode").replaceChildren(mode);
  $("#status").textContent = `Landscaping Terminal ${META.edition} v${META.version} · records on this phone${Sync.on() ? " · phone sync on" : ""}`;
  $("#toggle").addEventListener("click", () => document.body.classList.toggle("collapsed"));
  $("#palette-btn").addEventListener("click", () => palette(true));
  $("#palette-input").addEventListener("input", () => { cursor = 0; drawPalette(); });
  $("#palette").addEventListener("click", (e) => { if (e.target.id === "palette") palette(false); });
  let timer;
  $("#search").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(search, 200); });
  window.addEventListener("hashchange", () => { closePanel(); render(); });
  if (location.hash === "#benchmark") { SIM.bench = true; history.replaceState(null, "", "#simulator"); }
  render();
})();
