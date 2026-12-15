"use strict";
/* Phone side of sync. The Mac holds the master copy; the phone sends its changes back to it. */
const Sync = (() => {
  const STORE = "lt-phone-sync";
  const read = () => { try { return JSON.parse(localStorage.getItem(STORE)); } catch (_) { return null; } };
  const write = (cfg) => localStorage.setItem(STORE, JSON.stringify(cfg));
  const state = { busy: false, last: null, error: null, waiting: false };

  /* cfg.base: fingerprint both devices last agreed on. cfg.sent: fingerprints sent since then. */
  async function exchange(cfg) {
    const files = await Cloud.read(cfg.token, cfg.gist);
    if (!files["lt-full.enc"]) throw new Error("The Mac has not sent its records yet. Open the Mac app and press Sync now.");
    const mac = await Cloud.open(cfg.pass, files["lt-full.enc"]);
    const reply = (mac.replies || {})[cfg.device];
    let dropped = false;
    if (cfg.stamp && reply && reply.stamp === cfg.stamp) {
      if (reply.outcome === "kept_mac") { cfg.base = null; dropped = true; }
      else cfg.base = cfg.sent[cfg.sent.length - 1];
      cfg.sent = []; cfg.stamp = null;
    }
    const local = await Engine.call("rev");
    let loaded = false;
    if (!cfg.base || local === cfg.base) {
      if (mac.rev !== local) loaded = await Engine.call("load", mac.db, local);
      if (loaded || mac.rev === local) { cfg.base = mac.rev; cfg.sent = []; cfg.stamp = null; }
    } else if (local === mac.rev) {
      cfg.base = local; cfg.sent = []; cfg.stamp = null;
    } else if ((cfg.sent || [])[(cfg.sent || []).length - 1] !== local) {
      const stamp = crypto.randomUUID(), known = [cfg.base, ...(cfg.sent || [])];
      await Cloud.write(cfg.token, cfg.gist, `lt-phone-full-${cfg.device}.enc`, await Cloud.seal(cfg.pass,
        { at: new Date().toISOString(), device: cfg.device, stamp, known, db: await Engine.call("export") }));
      cfg.stamp = stamp; cfg.sent = [...(cfg.sent || []), local];
    }
    state.waiting = !!cfg.stamp;
    write(cfg);
    return { loaded, dropped };
  }

  async function run() {
    const cfg = read();
    if (!cfg || state.busy) return;
    state.busy = true;
    let result = {};
    try { result = await exchange(cfg); state.last = new Date(); state.error = null; }
    catch (e) { state.error = e.message; }
    state.busy = false;
    if (result.dropped) toast("The Mac's records were kept. Your phone changes are saved in the Mac's backups.");
    if (result.loaded && META) META = await api("meta");
    if (current() === "phone" || (result.loaded && $("#panel").hidden && current() !== "simulator")) render();
  }

  async function join(token, pass) {
    if (!token) throw new Error("Paste the GitHub token.");
    const gist = await Cloud.find(token);
    if (!gist) throw new Error("Nothing to join yet. Turn on Phone sync on the Mac first.");
    const files = await Cloud.read(token, gist);
    if (!files["lt-full.enc"]) throw new Error("The Mac has not sent its records yet. Update the Mac app and press Sync now.");
    const mac = await Cloud.open(pass, files["lt-full.enc"]);
    await Engine.call("load", mac.db, "");
    write({ token, pass, gist, device: crypto.randomUUID().slice(0, 8), base: mac.rev, sent: [] });
    state.last = new Date(); state.error = null;
  }

  let timer;
  Engine.onchange = () => { clearTimeout(timer); timer = setTimeout(run, 4000); };
  setInterval(run, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") run(); });
  const stop = () => { localStorage.removeItem(STORE); state.last = state.error = null; state.waiting = false; };
  return { run, join, stop, state, on: () => !!read() };
})();

(() => {
  const gate = document.querySelector("#gate"), note = document.querySelector("#gate-note"), form = document.querySelector("#gate-form");
  const enter = () => { gate.hidden = true; Engine.open(); setTimeout(Sync.run, 500); };
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  note.textContent = "Starting… the first time downloads about 10 MB.";
  Engine.booted.then(() => {
    if (Sync.on()) return enter();
    note.textContent = "Join your Mac's records.";
    form.hidden = false;
  }, (e) => { note.textContent = "Could not start: " + e.message + ". Check the connection and reload."; });
  document.querySelector("#gate-join").addEventListener("click", async (e) => {
    e.target.disabled = true; note.textContent = "Joining…";
    try {
      await Sync.join(document.querySelector("#gate-token").value.trim(), document.querySelector("#gate-pass").value);
      enter();
    } catch (error) { note.textContent = error.message; }
    e.target.disabled = false;
  });
  document.querySelector("#gate-skip").addEventListener("click", enter);
})();

PAGES.phone = ["Phone sync", "System", async () => {
  const s = Sync.state;
  if (!Sync.on()) return [head("Phone sync", "Not joined."),
    el("div", { class: "bar" }, button("Join your Mac's records", () => { document.querySelector("#gate").hidden = false; document.querySelector("#gate-form").hidden = false; }, "primary"))];
  return [head("Phone sync", "The Mac holds the master copy."),
    el("p", {}, s.error ? "Problem: " + s.error : s.last ? "Last checked " + s.last.toLocaleTimeString() : "Checking…"),
    s.waiting && el("p", { class: "card" }, "Your changes are waiting for the Mac. Open the Mac app. If the Mac was also edited, it will ask which to keep."),
    el("div", { class: "bar" }, button("Sync now", () => Sync.run(), "primary"),
      button("Remove from this phone", () => { if (confirm("Forget the token and passphrase on this phone? Changes not yet on the Mac will stop syncing.")) { Sync.stop(); location.reload(); } })),
    el("p", { class: "sub" }, "Attached files, backups and the handoff import are on the Mac only. The token and passphrase stay saved on this phone, and the records are stored in this browser unencrypted.")];
}];
