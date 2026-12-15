"use strict";
/* Simulator screen: scenario inputs, live 3D playback, results and comparison.
   The server computes every number; this file only plays the timeline back. */

const SPEEDS = [1, 2, 5, 10, 25, 50, 100, 0];   // 0 = maximum calculation
const FROZEN_KEYS = ["start_date", "months", "seed", "grid_blocks", "block_meters", "starting_cash", "loan_amount", "initial_customers"];
const WORKING = ["mow", "edge", "trim", "hedge", "weed", "blow", "cleanup", "rework"];
const SIM = { params: null, changes: [], demo: false, scenario: null, run: null, day: null, date: null, t: 0, playing: false, speed: 100,
  horizon: "week", tab: "live", options: null, camera: null, stale: false };

const clock = (day, t) => { const m = Math.round((day ? day.start_minute : 420) + t); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const dayEnd = (day) => !day ? 0 : Math.max(0, ...day.crews.map((c) => c.back), ...day.events.map((e) => e.t));
const simBody = (extra) => Object.assign({ params: SIM.params, changes: SIM.changes }, extra);

/* Figures at minute t of the loaded day, all from the engine's timeline. */
function liveMetrics(day, t) {
  const sum = (key) => day.deltas.reduce((a, d) => a + (d.t <= t ? d[key] || 0 : 0), 0);
  const jobs = day.crews.flatMap((c) => c.jobs);
  const done = jobs.filter((j) => j.completed && j.end <= t);
  let service = 0, paid = 0;
  for (const crew of day.crews) for (const worker of crew.workers) {
    paid += Math.min(t, crew.back);
    for (const s of worker.segments) if (WORKING.includes(s.activity)) service += Math.max(0, Math.min(t, s.t1) - s.t0);
  }
  const revenue = sum("revenue"), cost = sum("cost");
  return { crews: day.crews.length, moving: day.crews.filter((c) => c.drive.some((l) => t >= l.t0 && t <= l.t1)).length,
    scheduled: jobs.length, completed: done.length, remaining: jobs.length - done.length,
    average: done.length ? done.reduce((a, j) => a + j.end - j.start, 0) / done.length : null,
    utilization: paid ? service / paid * 100 : null, miles: sum("miles"), fuel: sum("fuel"), labor: sum("labor"),
    revenue, cost, profit: revenue - cost, cash: day.opening.cash + sum("collected") - cost,
    incidents: day.events.filter((e) => e.t <= t && (e.level === "warn" || e.level === "bad")).length };
}

page("simulator", "3D Business Simulator", "Simulate", async () => {
  const form = await api("sim/form");
  const scenarios = await api("sim/scenarios");
  if (!SIM.params) {
    SIM.params = {};
    for (const p of form.params) SIM.params[p.key] = form.known[p.key] ?? "";
    SIM.params.equipment = [];
    SIM.tab = "inputs";
  }
  const root = el("div");
  let scene = null, frame = 0, alive = true, loading = false, ui = {};
  const stop = () => { if (scene) { SIM.options = Object.assign({}, scene.options); SIM.camera = JSON.parse(JSON.stringify(scene.camera)); scene.destroy(); scene = null; } cancelAnimationFrame(frame); };
  leaving = () => { alive = false; SIM.playing = false; stop(); document.removeEventListener("keydown", keys); };

  async function calculate(keepDate) {
    const check = await api("sim/check", simBody());
    if (!check.ok) { showProblems(check.problems); return false; }
    SIM.run = await api("sim/run", simBody(SIM.scenario ? { scenario_id: SIM.scenario.id } : {}));
    SIM.stale = false;
    const start = SIM.run.results.start;
    const date = keepDate && SIM.date >= start && SIM.date < SIM.run.results.end ? SIM.date : start;
    await loadDay(date, 0, true);
    return true;
  }
  async function loadDay(date, t = 0, seekWork = false) {
    let day = await api("sim/day", simBody({ date }));
    for (let i = 0; seekWork && i < 14 && !day.crews.length && addDays(date, 1) < SIM.run.results.end; i++) {
      date = addDays(date, 1); day = await api("sim/day", simBody({ date }));
    }
    SIM.date = date; SIM.day = day; SIM.t = Math.max(0, Math.min(t, dayEnd(day)));
    if (scene) { scene.setDay(day); scene.setTime(SIM.t); }
    if (ui.date) ui.date.value = date;
    refresh(true);
  }
  function showProblems(problems) {
    panel(el("h1", {}, "The scenario cannot run yet"), el("p", { class: "sub" }, "Nothing is filled in by guessing. Enter the values, or load the demonstration set to see how it works."),
      el("ul", {}, problems.map((p) => el("li", {}, p))));
  }
  function horizonEnd(date) {
    const end = SIM.run.results.end;
    if (SIM.horizon === "day") return addDays(date, 1);
    if (SIM.horizon === "week") return addDays(date, 7);
    if (SIM.horizon === "month") return addDays(date, 31);
    if (SIM.horizon === "year") return addDays(date, 366);
    return end;
  }
  let until = null;
  async function nextDay(seekWork = true) {
    const next = addDays(SIM.date, 1);
    if (next >= SIM.run.results.end) { play(false); toast("End of the simulated period."); return false; }
    await loadDay(next, 0, seekWork);
    return true;
  }
  function play(on) {
    SIM.playing = on && !!SIM.day;
    if (SIM.playing) until = horizonEnd(SIM.date);
    if (ui.play) ui.play.textContent = SIM.playing ? "❚❚ Pause" : "▶ Play";
  }
  let previous = 0, lastPanel = 0, lastMax = 0;
  function tick(now) {
    if (!alive) return;
    frame = requestAnimationFrame(tick);
    const elapsed = Math.min(0.25, (now - (previous || now)) / 1000);
    previous = now;
    if (!SIM.playing || loading || !SIM.day) return;
    const end = dayEnd(SIM.day);
    if (SIM.speed === 0) {
      if (now - lastMax < 120) return;
      lastMax = now; SIM.t = end;
    } else SIM.t = Math.min(end, SIM.t + elapsed * SIM.speed / 60);
    if (scene) scene.setTime(SIM.t);
    if (now - lastPanel > 150) { lastPanel = now; refresh(); }
    if (SIM.t >= end) {
      refresh(true);
      if (SIM.horizon === "day" || addDays(SIM.date, 1) >= until) return play(false);
      loading = true;
      nextDay().catch((e) => { play(false); fail(e); }).finally(() => { loading = false; });
    }
  }

  function seek(t) { SIM.t = Math.max(0, Math.min(t, dayEnd(SIM.day))); if (scene) scene.setTime(SIM.t); refresh(true); }
  const nextEvent = () => { const e = SIM.day.events.filter((x) => x.t > SIM.t + 0.05).sort((a, b) => a.t - b.t)[0]; if (e) seek(e.t); else toast("No more events today."); };
  const nextJob = () => { const j = SIM.day.crews.flatMap((c) => c.jobs).filter((x) => x.start > SIM.t + 0.05).sort((a, b) => a.start - b.start)[0]; if (j) { seek(j.start); if (scene) scene.focus({ type: "property", id: j.property }); } else toast("No more jobs start today."); };

  /* ---------- live view ---------- */
  function inspect(item) {
    if (!ui.info) return;
    ui.selected = item;
    ui.info.hidden = !item;
    if (!item) return;
    const day = SIM.day, t = SIM.t, rows = [];
    let title = "Headquarters", actions = [];
    const crew = day && day.crews.find((c) => c.id === item.crew);
    if (item.type === "hq") {
      rows.push(["Crews today", day ? day.crews.length : 0], ["Trucks", SIM.run.results.final.trucks + " by the end of the run"], ["Note", "Synthetic territory"]);
    } else if (item.type === "property") {
      const site = SIM.run.world.sites[item.id], state = propertyState(day, workProgress(day, t), site);
      title = (site.commercial ? "Commercial property " : "Home ") + site.id;
      rows.push(["Lawn", Math.round(site.lawn).toLocaleString() + " sq ft"], ["Hedge", site.hedge ? Math.round(site.hedge) + " ft" : "none"], ["Customer", state.customer ? "Yes" : "No"]);
      if (state.customer) {
        const job = day.crews.flatMap((c) => c.jobs.map((j) => Object.assign({ crew: c.id }, j))).find((j) => j.property === item.id);
        rows.push(["Grass height", state.done ? "Cut" : state.grass + " (growth index)"], ["Mowed", Math.round(state.mowed * 100) + "%"], ["Hedge trimmed", Math.round(state.hedgeCut * 100) + "%"], ["Debris cleared", Math.round(state.cleared * 100) + "%"],
          ["Today", job ? `Crew ${job.crew}, ${clock(day, job.start)} to ${clock(day, job.end)}` : "Not scheduled"]);
      }
    } else if (crew && item.type === "truck") {
      const truck = truckState(crew, t, SIM.run.world.hq, day.crews.indexOf(crew));
      title = `${crew.truck} · crew ${crew.id}`;
      rows.push(["State", truck.moving ? "Driving" : truck.property == null ? "At headquarters" : "Parked at property " + truck.property], ["Jobs today", crew.jobs.length], ["Tools on board", crew.tools.join(", ")], ["Back at", clock(day, crew.back)]);
    } else if (crew) {
      const worker = crew.workers[item.id], s = segmentAt(worker, t);
      const worked = worker.segments.reduce((a, x) => a + (x.activity === "break" ? 0 : Math.max(0, Math.min(t, x.t1) - x.t0)), 0);
      title = `${worker.name} · crew ${crew.id}`;
      const owner = worker.name === "Owner" && String(SIM.params.owner_works) === "true";
      const pay = SIM.params.pay_type, rate = pay === "hourly" ? `$${SIM.params.wage_hour}/h` : pay === "daily" ? `$${SIM.params.wage_day}/day` : `$${SIM.params.salary_month}/month`;
      rows.push(["Activity", s ? words(s.activity) : t > crew.back ? "Off shift" : "Waiting"], ["Job", s && s.property != null ? "Property " + s.property : "—"], ["Equipment", s && s.tool ? s.tool : "—"],
        ["Time worked today", (worked / 60).toFixed(1) + " h"], ["Productivity input", SIM.params.productivity_pct + "%"],
        ["Labor cost", owner ? "No wage (owner draw is separate)" : `Scenario pay ${rate} + ${SIM.params.payroll_burden_pct}% burden`],
        ["Availability", t > crew.back ? "Done for today" : "On shift"]);
    } else { ui.info.hidden = true; return; }
    if (item.type !== "property" && item.type !== "hq") actions = [button("Follow", () => scene.follow(item))];
    if (item.type === "property") actions = [button("Zoom to", () => scene.focus(item))];
    ui.info.replaceChildren(el("b", {}, title), el("table", { class: "facts" }, el("tbody", {}, rows.map(([k, v]) => el("tr", {}, el("th", {}, k), el("td", {}, String(v)))))),
      el("div", { class: "bar" }, actions, button("Close", () => { ui.info.hidden = true; ui.selected = null; scene.select(null); })));
  }

  function refresh(full) {
    const day = SIM.day;
    if (!day || !ui.metrics) return;
    const m = liveMetrics(day, SIM.t);
    const pairs = [["Date", SIM.date], ["Time", clock(day, SIM.t)], ["Weather", cap(day.weather)], ["Crews", m.crews], ["Vehicles moving", m.moving], ["Jobs scheduled", m.scheduled],
      ["Completed", m.completed], ["Remaining", m.remaining], ["Avg job", m.average == null ? "—" : Math.round(m.average) + " min"], ["Utilization", m.utilization == null ? "—" : Math.round(m.utilization) + "%"],
      ["Distance", m.miles.toFixed(1) + " mi"], ["Fuel", usd(m.fuel)], ["Labor", usd(m.labor)], ["Revenue today", usd(m.revenue)], ["Cash costs today", usd(m.cost)], ["Day margin", usd(m.profit)], ["Cash", usd(m.cash)], ["Incidents", m.incidents]];
    ui.metrics.replaceChildren(...pairs.map(([k, v]) => el("div", {}, el("span", {}, k), el("b", {}, String(v)))));
    const seen = day.events.filter((e) => e.t <= SIM.t + 0.001).sort((a, b) => b.t - a.t);
    ui.feed.replaceChildren(...(seen.length ? seen.slice(0, 80).map((e) => el("div", { class: e.level }, `${clock(day, e.t)}  ${e.text}`)) : [el("div", { class: "muted" }, day.crews.length ? "Press play." : "No work on this day.")]));
    ui.scrub.max = String(Math.ceil(dayEnd(day))); ui.scrub.value = String(Math.round(SIM.t));
    ui.hud.textContent = `${SIM.date}  ${clock(day, SIM.t)}${SIM.demo ? "  ·  DEMONSTRATION" : ""}` + (scene ? `  ·  ${scene.options.flat || !scene.stats.webgl ? "2D map" : "3D"} ${scene.stats.fps || "–"} fps` : "");
    if (ui.selected && (full || SIM.playing)) inspect(ui.selected);
    if (full && ui.books) ui.books.textContent = `${m.completed}/${m.scheduled} jobs`;
  }

  function liveView() {
    if (!SIM.run) return [empty("No run yet. Set the inputs, then run the simulation."), button("Go to inputs", () => show("inputs"), "primary")];
    const view = el("div", { class: "view" }), stage = el("div");
    scene = createScene(stage, { onSelect: inspect });
    stage.style.position = "absolute"; stage.style.inset = "0";
    ui.hud = el("div", { class: "hud" }); ui.info = el("div", { class: "inspector" }); ui.info.hidden = true;
    view.append(stage, ui.hud, ui.info);
    if (SIM.options) Object.assign(scene.options, SIM.options);
    scene.setWorld(SIM.run.world);
    if (SIM.camera) Object.assign(scene.camera, JSON.parse(JSON.stringify(SIM.camera)));
    scene.setDay(SIM.day); scene.setTime(SIM.t);
    SIM.view = scene;

    const pick = (label, values, current, change) => { const s = el("select", { "aria-label": label, onchange: () => change(s.value) }, values.map(([v, n]) => el("option", { value: v }, n))); s.value = String(current); return s; };
    const toggle = (label, key) => { const b = el("input", { type: "checkbox", onchange: () => { scene.options[key] = b.checked; scene.redraw(); } }); b.checked = scene.options[key]; return el("label", { class: "check" }, b, label); };
    ui.play = button("▶ Play", () => play(!SIM.playing), "primary");
    ui.scrub = el("input", { type: "range", min: 0, max: 600, value: 0, "aria-label": "Time of day", oninput: () => seek(+ui.scrub.value) });
    ui.date = el("input", { type: "date", value: SIM.date, min: SIM.run.results.start, max: addDays(SIM.run.results.end, -1), "aria-label": "Simulated day", onchange: act(async () => { play(false); await loadDay(ui.date.value); }) });
    ui.metrics = el("div", { class: "metrics" }); ui.feed = el("div", { class: "feed", role: "log", "aria-label": "Simulation events" });
    const crews = Array.from({ length: SIM.run.results.final.crews }, (_, i) => i + 1);
    const transport = el("div", { class: "transport" }, ui.play,
      button("Step", () => { play(false); seek(SIM.t + 1); }),
      button("Next event", () => { play(false); nextEvent(); }), button("Next job", () => { play(false); nextJob(); }),
      button("Next day", async () => { play(false); await nextDay(false); }),
      button("Finish day", () => { play(false); seek(dayEnd(SIM.day)); }),
      button("Restart day", () => { play(false); seek(0); }),
      button("Reset", async () => { play(false); await loadDay(SIM.run.results.start, 0, true); scene.reset(); }),
      button("Run to end", () => { play(false); show("results"); }),
      pick("Speed", SPEEDS.map((s) => [String(s), s === 0 ? "Max (day per step)" : s === 1 ? "Real time" : s + "×"]), SIM.speed, (v) => { SIM.speed = +v; }),
      pick("Play through", [["day", "One day"], ["week", "One week"], ["month", "One month"], ["year", "One year"], ["all", "Whole run"]], SIM.horizon, (v) => { SIM.horizon = v; if (SIM.playing) until = horizonEnd(SIM.date); }),
      ui.date, ui.scrub);
    const cameraBar = el("div", { class: "bar" },
      pick("Camera", [["perspective", "Perspective"], ["isometric", "Isometric"], ["top", "Top-down"]], scene.camera.mode, (v) => scene.mode(v)),
      pick("Follow", [["", "Free camera"], ...crews.map((c) => [String(c), "Follow truck " + c]), ...crews.map((c) => ["w" + c, "Follow crew " + c + " worker"])], "", (v) => scene.follow(!v ? null : v[0] === "w" ? { type: "worker", crew: +v.slice(1), id: 0 } : { type: "truck", crew: +v })),
      button("Reset camera", () => scene.reset()), button("Fullscreen", () => scene.fullscreen()),
      pick("Quality", [["low", "Low quality"], ["medium", "Medium quality"], ["high", "High quality"]], scene.options.quality, (v) => { scene.options.quality = v; scene.redraw(); }),
      pick("Frame limit", [["30", "30 fps"], ["60", "60 fps"]], scene.options.fps, (v) => { scene.options.fps = +v; }),
      toggle("Grass", "grass"), toggle("Shadows", "shadows"), toggle("Workers", "workers"), toggle("Labels", "labels"), toggle("Reduced motion", "reduced"), toggle("3D off", "flat"));

    const changeDate = el("input", { type: "date", value: addDays(SIM.date, 1), "aria-label": "Effective date" });
    const editable = form.params.filter((p) => !FROZEN_KEYS.includes(p.key));
    const key = el("select", { "aria-label": "Input to change", onchange: () => { value.value = SIM.params[key.value] ?? ""; } }, editable.map((p) => el("option", { value: p.key }, p.label)));
    const value = el("input", { type: "text", "aria-label": "New value", value: SIM.params[editable[0].key] ?? "" });
    const failure = el("select", { "aria-label": "Equipment to fail" }, form.tool_kinds.map((k) => el("option", { value: k }, cap(k))));
    const apply = async (change) => {
      play(false);
      SIM.changes.push(change);
      try { await calculate(true); toast("Applied from " + change.date + ". The run was recalculated."); } catch (e) { SIM.changes.pop(); throw e; }
      show("live");
    };
    const modify = el("details", { class: "card" }, el("summary", {}, `Change something while paused (${SIM.changes.length} change(s) recorded)`),
      el("div", { class: "bar" }, "From", changeDate, key, value, button("Apply change", () => apply({ date: changeDate.value, key: key.value, value: value.value }))),
      el("div", { class: "bar" }, "Or break a", failure, button("Inject failure on that date", () => apply({ date: changeDate.value, failure: failure.value }))),
      SIM.changes.length ? el("ul", {}, SIM.changes.map((c, i) => el("li", {}, c.date + ": " + (c.failure ? cap(c.failure) + " fails" : `${words(c.key)} = ${c.value}`) + " ",
        button("Remove", async () => { SIM.changes.splice(i, 1); await calculate(true); show("live"); })))) : null,
      el("div", { class: "bar" }, button("Save as a new branch", () => save(true))));
    setTimeout(() => refresh(true));
    return [el("div", { class: "stage" }, el("div", {}, view, transport, cameraBar), el("div", { class: "side" }, ui.metrics, ui.feed)), modify,
      el("p", { class: "sub" }, "Territory, customers and weather are synthetic. Drag to rotate, shift-drag to pan, scroll or pinch to zoom, click anything to inspect it.")];
  }

  /* ---------- inputs ---------- */
  function inputsView() {
    const groups = {};
    const set = (key, v) => { SIM.params[key] = v; SIM.stale = true; };
    for (const p of form.params) {
      let input;
      const current = SIM.params[p.key] ?? "";
      if (["bool", "pay", "route"].includes(p.kind)) {
        const values = p.kind === "bool" ? [["true", "Yes"], ["false", "No"]] : p.kind === "pay" ? [["hourly", "Hourly"], ["daily", "Daily"], ["salary", "Salary"]] : [["optimized", "Optimized"], ["manual", "Manual"]];
        input = el("select", {}, el("option", { value: "" }, "—"), values.map(([v, n]) => el("option", { value: v }, n)));
      } else input = el("input", { type: p.kind === "date" ? "date" : p.kind === "time" ? "time" : "text" });
      input.id = "sim-" + p.key; input.value = String(current);
      input.addEventListener("change", () => set(p.key, input.value));
      (groups[p.group] = groups[p.group] || []).push(el("div", {}, el("label", { for: input.id }, p.label + (p.optional ? " (optional)" : "")), input,
        form.known[p.key] != null && !SIM.demo ? el("div", { class: "muted small" }, `${form.sources[p.key]}: ${form.known[p.key]}`) : null));
    }
    const body = el("tbody");
    const drawEquipment = () => body.replaceChildren(...SIM.params.equipment.map((row, i) => el("tr", {}, form.equipment_fields.map((f) => {
      const input = el("input", { type: "text", value: row[f] ?? "", "aria-label": words(f), size: f === "kind" ? 12 : 5, onchange: () => { row[f] = input.value; SIM.stale = true; } });
      return el("td", {}, input);
    }), el("td", {}, button("✕", () => { SIM.params.equipment.splice(i, 1); drawEquipment(); })))));
    drawEquipment();
    const demo = () => { SIM.params = JSON.parse(JSON.stringify(form.demo)); SIM.demo = true; SIM.changes = []; SIM.scenario = null; SIM.run = null; SIM.stale = false; show("inputs"); };
    const known = () => { for (const p of form.params) SIM.params[p.key] = form.known[p.key] ?? ""; SIM.params.equipment = []; SIM.demo = false; SIM.changes = []; SIM.scenario = null; SIM.run = null; show("inputs"); };
    return [el("div", { class: "bar" }, button("Run simulation", async () => { if (await calculate(false)) show("live"); }, "primary"),
      button("Load demonstration values (fictional)", demo), button("Start from my records (blanks stay blank)", known),
      button("Check inputs", async () => { const r = await api("sim/check", simBody()); if (r.ok) toast("All required inputs are valid."); else showProblems(r.problems); }),
      button("Save scenario", () => save(false))),
      Object.entries(groups).map(([name, rows]) => el("details", { class: "card", open: ["Horizon", "Capital", "Crews"].includes(name) }, el("summary", {}, name), el("div", { class: "form-grid" }, rows))),
      el("details", { class: "card", open: true }, el("summary", {}, "Equipment per set (model affects outcomes)"),
        el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, form.equipment_fields.map((f) => el("th", {}, words(f))), el("th", {}))), body)),
        el("div", { class: "bar" }, button("Add equipment", () => { SIM.params.equipment.push(Object.fromEntries(form.equipment_fields.map((f) => [f, ""]))); drawEquipment(); })))];
  }

  function save(branch) {
    const name = el("input", { type: "text", value: branch && SIM.scenario ? SIM.scenario.name + " (branch)" : SIM.scenario?.name || (SIM.demo ? "Demonstration" : ""), "aria-label": "Scenario name" });
    const kind = el("select", { "aria-label": "Scenario type" }, form.kinds.map((k) => el("option", { value: k }, cap(k))));
    kind.value = SIM.scenario?.kind || "baseline";
    const note = el("textarea", { "aria-label": "Note" }); note.value = branch ? "" : SIM.scenario?.note || "";
    panel(el("h1", {}, branch ? "Save branch" : "Save scenario"), el("label", {}, "Name"), name, el("label", {}, "Type"), kind, el("label", {}, "Note"), note,
      button("Save", async () => {
        const data = simBody({ name: name.value, kind: kind.value, demo: SIM.demo, sources: SIM.demo ? {} : form.sources, note: note.value });
        if (branch) data.parent_id = SIM.scenario?.id || null;
        else if (SIM.scenario) Object.assign(data, { id: SIM.scenario.id, version: SIM.scenario.version });
        SIM.scenario = await api("sim/save", data);
        if (SIM.run) await api("sim/run", simBody({ scenario_id: SIM.scenario.id }));
        closePanel(); toast("Scenario saved."); await render();
      }, "primary"));
  }

  /* ---------- results ---------- */
  function resultsView() {
    if (!SIM.run) return [empty("No run yet.")];
    const r = SIM.run.results, t = r.totals, books = SIM.run.books;
    const ok = books.net_profit_matches && books.cash_matches && books.balance_sheet_balances && books.receivable_matches;
    const sensitivity = el("div");
    const rows = [["Revenue", t.revenue], ["Collected", t.collected], ["Labor", t.labor], ["Materials", t.materials], ["Fuel", t.fuel], ["Equipment", t.equipment], ["Insurance", t.insurance], ["Marketing", t.marketing], ["Facilities", t.facilities], ["Other", t.other], ["Depreciation", t.depreciation], ["Interest", t.interest], ["Bad debt", t.bad_debt], ["Gross profit", t.gross_profit], ["Operating profit", t.operating_profit], ["Net profit (before income tax)", t.profit], ["Owner pay", t.owner_pay], ["Loan principal repaid", t.principal], ["Capital spent", t.capex], ["Tax reserve set aside", t.tax_reserve]];
    return [el("p", { class: "sub" }, `${r.start} to ${r.end} · engine ${r.engine} · inputs ${SIM.run.inputs_sha256.slice(0, 12)} (same inputs give the same result)`),
      grid(stat("Revenue", usd(t.revenue)), stat("Net profit", usd(t.profit), "Before income tax", t.profit < 0 ? "bad" : "good"), stat("Ending cash", usd(r.final.total_cash), "Includes tax reserve " + usd(r.final.reserve), r.final.total_cash < 0 ? "bad" : ""),
        stat("Lowest cash", r.minimum_cash ? usd(r.minimum_cash.amount) : null, r.minimum_cash?.date, r.negative_cash_date ? "bad" : ""), stat("Loan left", usd(r.final.loan)), stat("Receivable", usd(r.final.receivable)),
        stat("Customers", String(r.final.customers)), stat("Crews / trucks", `${r.final.crews} / ${r.final.trucks}`), stat("Jobs done", t.jobs_done.toLocaleString(), t.jobs_deferred + " deferred · " + t.jobs_cancelled + " cancelled"),
        stat("Utilization", r.utilization_pct == null ? null : r.utilization_pct + "%", "Service time over paid time"), stat("Miles per job", r.miles_per_job == null ? null : String(r.miles_per_job)), stat("Avg job", r.avg_job_minutes == null ? null : r.avg_job_minutes + " min"),
        stat("First profitable month", r.breakeven_month || "Never in this run"), stat("Capital recovered", r.recovery_month || "Not in this run"),
        r.valuation ? stat("Illustrative valuation", usd(r.valuation.value), `${r.valuation.multiple}× ${usd(r.valuation.annual_owner_earnings)} owner earnings`) : null),
      el("p", {}, ok ? tag("done") : tag("invalid"), ok ? " Books built from this run reconcile: profit, cash, receivables and balance sheet." : " The books built from this run do not reconcile. Treat the figures as unreliable."),
      el("h2", {}, "Month by month"), lineChart([{ name: "Cash", values: r.months.map((m) => m.cash + m.reserve) }, { name: "Revenue", values: r.months.map((m) => m.revenue) }, { name: "Profit", values: r.months.map((m) => m.profit) }], r.months.map((m) => m.month), { format: usd }),
      el("h3", {}, "Customers and crews"), lineChart([{ name: "Customers", values: r.months.map((m) => m.customers) }, { name: "Crews", values: r.months.map((m) => m.crews) }], r.months.map((m) => m.month), { format: (v) => String(Math.round(v)) }),
      el("div", { class: "two" }, el("div", {}, el("h2", {}, "Totals"), simpleTable(["Line", "Amount"], rows.map(([k, v]) => [k, usd(v)]))),
        el("div", {}, el("h2", {}, "Bottlenecks"), r.bottlenecks.length ? simpleTable(["Constraint", "Count"], r.bottlenecks) : empty("None recorded."),
          el("h2", {}, "Risks"), r.risks.length ? el("ul", {}, r.risks.map((x) => el("li", { class: "error" }, x))) : empty("None flagged by this run. That does not mean there are none."),
          el("h2", {}, "Expansion and cash events"), r.events.length ? simpleTable(["Date", "Event"], r.events.map((e) => [e.date, e.text])) : empty("None."))),
      el("h2", {}, "Monthly detail"), simpleTable(["Month", "Revenue", "Profit", "Cash", "Jobs", "Deferred", "Customers", "Crews"],
        r.months.map((m) => [m.month, usd(m.revenue), usd(m.profit), usd(m.cash + m.reserve), m.jobs_done, m.jobs_deferred, m.customers, m.crews]),
        (i) => { act(async () => { await loadDay(r.months[i].month + "-01" < r.start ? r.start : r.months[i].month + "-01", 0, true); show("live"); })(); }),
      el("div", { class: "bar" }, button("Save scenario", () => save(false)), button("Download CSV", () => download("sim/csv", "simulation.csv", simBody())),
        button("Sensitivity (±20%)", async () => {
          const s = await api("sim/sensitivity", simBody());
          sensitivity.replaceChildren(el("h2", {}, "One input at a time"), simpleTable(["Input", "Profit at −20%", "Profit at +20%", "Swing"], s.rows.map((x) => [x.label, x.down ? usd(x.down.profit) : "—", x.up ? usd(x.up.profit) : "—", usd(x.swing)])));
        }),
        button("Copy equipment into a startup budget", async () => {
          if (!SIM.scenario) return toast("Save the scenario first.");
          await api("sim/export_startup", { id: SIM.scenario.id }); toast("Draft startup configuration created.");
        })), sensitivity];
  }

  /* ---------- saved scenarios ---------- */
  function savedView() {
    if (!scenarios.length) return [empty("No saved scenarios.")];
    const out = el("div"), boxes = new Map();
    const load = async (s) => { SIM.params = s.params; SIM.changes = s.changes; SIM.demo = !!s.demo; SIM.scenario = s; SIM.run = null; if (await calculate(false)) show("live"); };
    const table = el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, ["Compare", "Name", "Type", "Revenue", "Profit", "Ending cash", ""].map((c) => el("th", {}, c)))),
      el("tbody", {}, scenarios.map((s) => {
        const box = el("input", { type: "checkbox", "aria-label": "Compare " + s.name }); boxes.set(s.id, box);
        return el("tr", {}, el("td", {}, box), el("td", {}, s.name, s.demo ? el("span", { class: "tag warn" }, "Demonstration") : null), el("td", {}, cap(s.kind)),
          ["revenue", "profit", "cash"].map((k) => el("td", { class: "num" }, s.headline ? usd(s.headline[k]) : "Not run")),
          el("td", {}, el("span", { class: "bar" }, button("Open", () => load(s)),
            Object.keys(form.variants).map((v) => button(cap(v) + " copy", async () => {
              const params = await api("sim/variant", { params: s.params, kind: v });
              const made = await api("sim/save", { name: `${s.name} (${v})`, kind: v, demo: !!s.demo, params, changes: s.changes, sources: s.sources, parent_id: s.id });
              await api("sim/run", { params, changes: s.changes, scenario_id: made.id });
              await render();
            })),
            button("Delete", async () => { if (confirm("Delete this scenario? Business records are not affected.")) { await api("sim/delete", { id: s.id }); if (SIM.scenario?.id === s.id) SIM.scenario = null; await render(); } }, "danger"))));
      }))));
    return [table, el("div", { class: "bar" }, button("Compare selected (2 to 4)", async () => {
      const ids = [...boxes].filter(([, b]) => b.checked).map(([id]) => id);
      const result = await api("sim/compare", { ids });
      const keys = Object.keys(result[0].headline);
      const months = result[0].monthly_cash.map((m) => m[0]);
      out.replaceChildren(el("h2", {}, "Side by side"), simpleTable(["", ...result.map((r) => r.name)], keys.map((k) => [words(k), ...result.map((r) => {
        const v = r.headline[k];
        return v == null ? "—" : ["revenue", "profit", "total_cash"].includes(k) ? usd(v) : String(v);
      })])), lineChart(result.map((r) => ({ name: r.name, values: r.monthly_cash.map((m) => m[1]) })), months, { format: usd }));
    }, "primary")), out];
  }

  /* ---------- tabs ---------- */
  const TABS = [["live", "Live simulation"], ["inputs", "Scenario inputs"], ["results", "Results"], ["saved", `Saved scenarios (${scenarios.length})`]];
  function show(tab) {
    play(false); stop(); ui = {};
    SIM.tab = tab;
    const content = { live: liveView, inputs: inputsView, results: resultsView, saved: savedView }[tab]();
    root.replaceChildren(el("div", { class: "tabs", role: "tablist" }, TABS.map(([key, name]) => el("button", { type: "button", role: "tab", class: key === tab ? "on" : "", "aria-selected": String(key === tab), onclick: () => show(key) }, name))),
      ...(SIM.demo ? [el("div", { class: "demo" }, "DEMONSTRATION: every value is fictional. It is not a forecast and is never written to your records.")] : []),
      ...(SIM.stale && SIM.run && tab !== "inputs" ? [el("div", { class: "demo" }, "Inputs changed since this run. Run the simulation again.")] : []),
      ...content.flat(5).filter(Boolean));
    frame = requestAnimationFrame(tick);
  }
  const keys = (e) => {
    if (SIM.tab !== "live" || !SIM.day || /INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement.tagName) || e.metaKey || e.ctrlKey) return;
    if (e.key === " ") { e.preventDefault(); play(!SIM.playing); } else if (e.key === ".") { play(false); seek(SIM.t + 1); }
  };
  document.addEventListener("keydown", keys);

  /* Measure real frame rate on demonstration data, at two quality levels. */
  async function benchmark() {
    SIM.params = JSON.parse(JSON.stringify(form.demo)); SIM.demo = true; SIM.changes = []; SIM.scenario = null;
    SIM.options = SIM.camera = null;
    await calculate(false);
    show("live");
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const rows = [];
    for (const quality of ["medium", "high"]) {
      if (!alive || !scene) return;
      scene.options.quality = quality; SIM.speed = 25; SIM.horizon = "week"; play(true);
      scene.camera.distance = 110; scene.follow({ type: "truck", crew: 1 });
      await wait(3000);
      const fps = [], ms = [];
      for (let i = 0; i < 8; i++) { await wait(1000); fps.push(scene.stats.fps); ms.push(scene.stats.ms); }
      fps.sort((a, b) => a - b);
      const canvas = document.querySelector(".view canvas");
      rows.push([cap(quality), fps[4], fps[0], (ms.reduce((a, b) => a + b, 0) / ms.length).toFixed(1), scene.stats.instances.toLocaleString(), canvas.width + " × " + canvas.height]);
    }
    play(false);
    panel(el("h1", {}, "3D performance"), el("p", { class: "sub" }, `Demonstration data, 60 fps limit. ${scene.stats.webgl ? scene.stats.renderer : "No WebGL2: 2D map only."}`),
      simpleTable(["Quality", "Median fps", "Lowest fps", "CPU ms per frame", "Objects", "Pixels"], rows),
      el("p", { class: "sub" }, "A hidden or covered window is throttled by the browser and reads low."));
  }
  show(SIM.tab);
  if (SIM.bench) { SIM.bench = false; setTimeout(() => benchmark().catch(fail), 100); }
  return [head("3D Business Simulator", "A running model of crews, trucks, properties and money. It never creates real customers, jobs or balances."), root];
});
