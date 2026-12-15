"use strict";
/* The program itself, run by Pyodide (Python for browsers). Kept in a worker so the screen stays
   responsive, and so the downloaded runtime cannot read the sync token or passphrase. */
const CDN = "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";
let py, bridge;

const store = (mode, run) => new Promise((ok, no) => {
  const open = indexedDB.open("lt-phone", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("files");
  open.onerror = () => no(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction("files", mode), req = run(tx.objectStore("files"));
    tx.oncomplete = () => { open.result.close(); ok(req.result); };
    tx.onerror = tx.onabort = () => no(tx.error);
  };
});
const save = () => store("readwrite", (s) => s.put(py.FS.readFile("/lt/terminal.db"), "db"));

async function boot() {
  importScripts(CDN + "pyodide.js");
  py = await loadPyodide({ indexURL: CDN });
  await py.loadPackage("sqlite3");
  const zip = await (await fetch("engine.zip")).arrayBuffer();
  py.unpackArchive(zip, "zip", { extractDir: "/engine" });
  py.runPython('import sys; sys.path.insert(0, "/engine")');
  const saved = await store("readonly", (s) => s.get("db"));
  py.FS.mkdirTree("/lt");
  if (saved) py.FS.writeFile("/lt/terminal.db", saved);
  bridge = py.pyimport("app.phonebridge");
  bridge.start();
}

const OPS = {
  boot,
  async request(method, path, body) {
    const reply = JSON.parse(bridge.request(method, path, body));
    if (reply.changed) await save();
    return reply;
  },
  async rev() { return bridge.rev(); },
  async export() { return bridge.export(); },
  async load(text, expected) {
    const done = bridge.load(text, expected);
    if (done) await save();
    return done;
  },
};

let queue = Promise.resolve(); // one operation at a time
self.onmessage = (e) => {
  const { id, op, args } = e.data;
  queue = queue.then(async () => {
    try { self.postMessage({ id, value: await OPS[op](...args) }); }
    catch (error) { self.postMessage({ id, error: String(error && error.message || error) }); }
  });
};
