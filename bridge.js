"use strict";
/* Makes the Mac app's pages work on the phone: requests for "/api/..." go to the program in the
   worker instead of to a server. */
const Engine = (() => {
  const worker = new Worker("worker.js"), waiting = new Map();
  let next = 0;
  worker.onmessage = (e) => {
    const job = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    if (job) e.data.error ? job.no(new Error(e.data.error)) : job.ok(e.data.value);
  };
  const call = (op, ...args) => new Promise((ok, no) => {
    const id = ++next;
    waiting.set(id, { ok, no });
    worker.postMessage({ id, op, args });
  });
  const booted = call("boot");
  let open;
  const ready = new Promise((ok) => { open = ok; }); // set once the first screen is chosen
  return { call, booted, ready, open, onchange: null };
})();

(() => {
  const network = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    if (typeof url !== "string" || !url.startsWith("/api/")) return network(url, opts);
    await Engine.ready;
    const reply = await Engine.call("request", (opts && opts.method) || "GET", url.slice(5), (opts && opts.body) || "");
    if (reply.changed && Engine.onchange) Engine.onchange();
    const bytes = Uint8Array.from(atob(reply.body), (c) => c.charCodeAt(0));
    return new Response(bytes, { status: reply.status, headers: { "Content-Type": reply.mime } });
  };
})();
