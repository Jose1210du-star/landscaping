"use strict";
/* Phone companion. It sends new entries and job updates; the Mac is the master copy. */
const STORE = "lt-phone";
let S = { cfg: null, snap: null, pending: [], problems: [], device: null, synced: null };
try { S = Object.assign(S, JSON.parse(localStorage.getItem(STORE)) || {}); } catch (_) { /* start empty */ }
let tab = "jobs", kind = "work", busy = false, again = false, note = "";
const save = () => localStorage.setItem(STORE, JSON.stringify(S));
const $ = (s) => document.querySelector(s);
function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (v != null) n.setAttribute(k, v);
  n.append(...kids.flat(Infinity).filter((c) => c != null && c !== false));
  return n;
}
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

function status() {
  const waiting = S.pending.length ? `${S.pending.length} waiting for the Mac` : "";
  $("#state").textContent = !S.cfg ? "Not set up" : note || [S.synced && "Checked " + new Date(S.synced).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), waiting].filter(Boolean).join(" · ");
}

async function sync() {
  if (!S.cfg) return;
  if (busy) { again = true; return; }
  busy = true; note = "Syncing…"; status();
  try {
    const name = `lt-phone-${S.device}.enc`;
    const sent = S.pending.slice();
    const files = await Cloud.read(S.cfg.token, S.cfg.gist);
    if (!files["lt-mac.enc"]) throw new Error("The Mac copy is missing. Start sync on the Mac.");
    const snap = await Cloud.open(S.cfg.pass, files["lt-mac.enc"]);
    for (const e of sent) {
      const result = snap.applied[e.id];
      if (!result) continue;
      if (result[0] !== "added") S.problems.unshift({ kind: e.kind, outcome: result[0], detail: result[1], data: e.data });
      S.pending = S.pending.filter((p) => p.id !== e.id);
    }
    S.problems = S.problems.slice(0, 20);
    const had = files[name] ? (await Cloud.open(S.cfg.pass, files[name])).entries.map((e) => e.id).join() : "";
    if (had !== S.pending.map((e) => e.id).join()) await Cloud.write(S.cfg.token, S.cfg.gist, name, await Cloud.seal(S.cfg.pass, { entries: S.pending }));
    S.snap = snap; S.synced = Date.now(); note = ""; save();
    if (tab !== "add" && !document.querySelector("main input:focus, main textarea:focus, main form")) draw();
  } catch (e) { note = e.message; }
  busy = false; status();
  if (again) { again = false; sync(); }
}

function queue(k, data) {
  S.pending.push({ id: uuid(), kind: k, data: Object.fromEntries(Object.entries(data).filter(([, v]) => v !== "" && v != null)) });
  save(); sync();
}

const field = (label, node) => el("label", {}, label, node);
const input = (attrs) => el("input", attrs);
const select = (options, value) => { const s = el("select", {}, options.map(([v, t]) => el("option", { value: v }, t))); if (value) s.value = value; return s; };
const pretty = (v) => String(v || "").replace(/_/g, " ");

function jobsView() {
  const jobs = (S.snap && S.snap.jobs) || [];
  const waiting = new Set(S.pending.filter((p) => p.kind === "job").map((p) => p.data.job_id));
  if (!jobs.length) return [el("p", { class: "sub" }, "No open jobs. Jobs scheduled on the Mac appear here.")];
  return jobs.map((j) => {
    const card = el("div", { class: "card" }, el("h3", {}, j.customer || "Job"),
      el("p", { class: "sub" }, [j.date || "Not scheduled", j.time, pretty(j.status)].filter(Boolean).join(" · ")),
      j.address && el("p", {}, el("a", { href: "https://maps.apple.com/?q=" + encodeURIComponent(j.address), rel: "noopener" }, j.address)),
      j.phone && el("p", {}, el("a", { href: "tel:" + j.phone.replace(/[^+0-9]/g, "") }, j.phone)),
      j.instructions && el("p", { class: "sub" }, j.instructions));
    if (waiting.has(j.id)) card.append(el("p", { class: "sub" }, "Update waiting for the Mac."));
    else if (["draft", "scheduled", "assigned", "in_progress", "rescheduled"].includes(j.status)) {
      const open = el("button", { onclick: () => {
        const minutes = input({ type: "number", inputmode: "numeric", min: "1" }), done = el("textarea", { rows: "2" });
        open.replaceWith(el("form", {}, field("Minutes worked", minutes), field("Note", done),
          el("button", { class: "primary", type: "button", onclick: () => {
            queue("job", { job_id: j.id, base_version: j.version, status: "completed", actual_minutes: minutes.value, completion_note: done.value });
            draw();
          } }, "Save as done")));
      } }, "Mark done");
      card.append(open);
    }
    return card;
  });
}

function peopleView() {
  const people = (S.snap && S.snap.customers) || [];
  if (!people.length) return [el("p", { class: "sub" }, "No customers or leads yet.")];
  return people.map((c) => el("div", { class: "card" }, el("h3", {}, c.name), el("p", { class: "sub" }, pretty(c.status)),
    c.phone && el("p", {}, el("a", { href: "tel:" + c.phone.replace(/[^+0-9]/g, "") }, c.phone)), c.addresses.map((a) => el("p", {}, a))));
}

function addView() {
  const snap = S.snap;
  if (!snap) return [el("p", { class: "sub" }, "Sync once first.")];
  const picker = select([["work", "Work day"], ["customer", "Customer or lead"], ["expense", "Business expense"], ["note", "Note or idea"]], kind);
  picker.addEventListener("change", () => { kind = picker.value; draw(); });
  const f = {}, rows = [];
  const add = (name, label, node) => { f[name] = node; rows.push(field(label, node)); };
  const list = (name) => select(snap.choices[name].map((c) => [c, pretty(c)]));
  if (kind === "work") {
    add("work_date", "Date", input({ type: "date", value: today(), max: today() }));
    add("hours", "Hours", input({ type: "number", inputmode: "decimal", step: "0.25", min: "0" }));
    add("category", "Type of work", list("category"));
    add("tasks", "What you did", el("textarea", { rows: "3" }));
    add("equipment", "Equipment used", input({ type: "text" }));
    add("supervision", "Supervision", list("supervision"));
    add("independence", "How independent", list("independence"));
  } else if (kind === "customer") {
    add("name", "Name", input({ type: "text" }));
    add("phone", "Phone", input({ type: "tel" }));
    add("address", "Address", input({ type: "text" }));
    add("note", "Note", el("textarea", { rows: "2" }));
  } else if (kind === "expense") {
    add("spent_on", "Date", input({ type: "date", value: today() }));
    add("account_id", "Category", select(snap.accounts.map((a) => [a.id, a.name])));
    add("amount", "Amount (USD)", input({ type: "text", inputmode: "decimal" }));
    add("memo", "What it was", input({ type: "text" }));
    add("paid_from", "Paid from", select([["cash", "Cash"], ["checking", "Checking"]]));
    rows.push(el("p", { class: "sub" }, "Business money only. It posts to the books on the Mac; reverse it there if wrong."));
  } else {
    add("title", "Title", input({ type: "text" }));
    add("summary", "Details", el("textarea", { rows: "4" }));
  }
  const need = { work: ["work_date", "tasks"], customer: ["name"], expense: ["spent_on", "amount", "memo"], note: ["title"] }[kind];
  const saveButton = el("button", { class: "primary", type: "button", onclick: () => {
    if (need.some((n) => !f[n].value.trim())) { note = "Fill in the required fields."; status(); return; }
    queue(kind, Object.fromEntries(Object.entries(f).map(([k, node]) => [k, node.value.trim()])));
    tab = "sync"; draw();
  } }, "Save");
  return [field("Add", picker), ...rows, saveButton];
}

function syncView() {
  if (!S.cfg) {
    const token = input({ type: "password", autocomplete: "off", "aria-label": "GitHub token" });
    const pass = input({ type: "password", autocomplete: "off", "aria-label": "Sync passphrase" });
    return [el("p", {}, "Start sync on the Mac first, then enter the same token and passphrase."),
      field("GitHub token", token), field("Sync passphrase", pass),
      el("button", { class: "primary", type: "button", onclick: async () => {
        try {
          note = "Connecting…"; $("#state").textContent = note;
          const id = await Cloud.find(token.value.trim());
          if (!id) throw new Error("No synced copy found. Start sync on the Mac first.");
          const files = await Cloud.read(token.value.trim(), id);
          await Cloud.open(pass.value, files["lt-mac.enc"] || "");
          S.cfg = { token: token.value.trim(), pass: pass.value, gist: id };
          S.device = S.device || uuid().slice(0, 8);
          note = ""; save(); tab = "jobs"; await sync(); draw();
        } catch (e) { note = ""; $("#state").textContent = e.message; }
      } }, "Join")];
  }
  return [el("button", { class: "primary", type: "button", onclick: () => sync().then(draw) }, "Sync now"),
    el("p", { class: "sub" }, "New entries reach the Mac the next time its app is open."),
    S.pending.map((p) => el("div", { class: "card" }, el("b", {}, "Waiting: " + p.kind))),
    S.problems.map((p) => el("div", { class: "card" }, el("b", {}, `Not saved on the Mac (${p.outcome}): ${p.kind}`),
      el("p", { class: "sub" }, p.detail), el("p", { class: "sub" }, Object.values(p.data).join(" · ")))),
    el("p", { class: "sub" }, "Records on this phone are not encrypted. Keep a passcode on it."),
    el("button", { type: "button", onclick: () => {
      if (!confirm(S.pending.length ? `${S.pending.length} unsent entries will be lost. Remove anyway?` : "Remove the synced records from this phone?")) return;
      localStorage.removeItem(STORE); S = { cfg: null, snap: null, pending: [], problems: [], device: null, synced: null }; draw();
    } }, "Remove from this phone")];
}

const VIEWS = { jobs: ["Jobs", jobsView], people: ["People", peopleView], add: ["Add", addView], sync: ["Sync", syncView] };
function draw() {
  if (!S.cfg) tab = "sync";
  $("#main").replaceChildren(...VIEWS[tab][1]().flat(Infinity).filter(Boolean));
  $("#tabs").replaceChildren(...Object.entries(VIEWS).map(([k, [label]]) =>
    el("button", { "aria-current": k === tab ? "page" : "false", onclick: () => { tab = k; draw(); } }, label)));
  status();
}
draw(); sync();
document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
setInterval(() => { if (!document.hidden) sync(); }, 60000);
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
