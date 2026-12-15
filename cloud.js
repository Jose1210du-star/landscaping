"use strict";
/* Encrypted sync through one secret GitHub gist. The same file runs on the Mac and on the phone.
   Each file in the gist has exactly one writer, so no device can overwrite another's work:
   lt-mac.enc is written by the Mac, lt-phone-<device>.enc by that phone. */
const Cloud = (() => {
  const DESCRIPTION = "Landscaping Terminal sync (encrypted)";
  const API = "https://api.github.com";
  const bytes = new TextEncoder(), words = new TextDecoder(), keys = new Map();
  const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function key(pass, salt) {
    const id = pass + "|" + b64(salt);
    if (!keys.has(id)) {
      const base = await crypto.subtle.importKey("raw", bytes.encode(pass), "PBKDF2", false, ["deriveKey"]);
      keys.set(id, await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
        base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    }
    return keys.get(id);
  }
  const salts = new Map();
  async function seal(pass, value) {
    if (!salts.has(pass)) salts.set(pass, crypto.getRandomValues(new Uint8Array(16)));
    const salt = salts.get(pass), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(pass, salt), bytes.encode(JSON.stringify(value))));
    return JSON.stringify({ app: "LT Sync", v: 1, salt: b64(salt), iv: b64(iv), data: b64(data) });
  }
  async function open(pass, text) {
    let e;
    try { e = JSON.parse(text); } catch (_) { e = null; }
    if (!e || e.app !== "LT Sync" || e.v !== 1) throw new Error("The synced file is not a Landscaping Terminal file.");
    try {
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.iv) }, await key(pass, unb64(e.salt)), unb64(e.data));
      return JSON.parse(words.decode(plain));
    } catch (_) { throw new Error("Wrong passphrase. Nothing was changed."); }
  }

  async function call(token, path, method, body) {
    const headers = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" };
    if (body) headers["Content-Type"] = "application/json";
    let res;
    try { res = await fetch(API + path, { method: method || "GET", headers, body: body && JSON.stringify(body), cache: "no-store" }); }
    catch (_) { throw new Error("Offline. It will sync when there is a connection."); }
    if (res.status === 401) throw new Error("GitHub refused the token. Create a new one and set sync up again.");
    if (res.status === 403 || res.status === 404) throw new Error("GitHub refused: the token needs the gist permission, or the synced copy was deleted.");
    if (!res.ok) throw new Error("GitHub error " + res.status + ". Try again later.");
    return res.json();
  }
  async function find(token) {
    for (let page = 1; page <= 10; page++) {
      const list = await call(token, "/gists?per_page=100&page=" + page);
      const hit = list.find((g) => g.description === DESCRIPTION);
      if (hit) return hit.id;
      if (list.length < 100) break;
    }
    return null;
  }
  const create = async (token, name, content) => (await call(token, "/gists", "POST",
    { description: DESCRIPTION, public: false, files: { [name]: { content } } })).id;
  async function read(token, id) {
    const gist = await call(token, "/gists/" + id), files = {};
    for (const [name, f] of Object.entries(gist.files || {}))
      files[name] = f.truncated ? await (await fetch(f.raw_url, { cache: "no-store" })).text() : f.content;
    return files;
  }
  const write = (token, id, name, content) => call(token, "/gists/" + id, "PATCH", { files: { [name]: { content } } });
  return { seal, open, find, create, read, write };
})();
