"use strict";
/* Low-poly 3D view of a simulated day. Own WebGL2 code, no libraries.
   It only draws the timeline the engine produced; it never decides what happens. */

const TOOL_COLOR = { mower: [0.82, 0.22, 0.16], trimmer: [0.9, 0.55, 0.1], edger: [0.2, 0.45, 0.8], blower: [0.95, 0.75, 0.15], hedge_trimmer: [0.55, 0.25, 0.65], hand_tools: [0.55, 0.4, 0.25] };
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const noise = (a, b = 0) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

/* ---------- where everything is at minute t (pure; used by 3D, 2D and the metrics) ---------- */
function lotGeometry(site, hq) {
  const s = site.side, front = site.street + s * 9;               // curb + sidewalk
  const area = site.lawn * 0.0929, width = Math.min(34, Math.max(12, Math.sqrt(area) * 1.35)), depth = Math.min(30, Math.max(8, area / width));
  return { x: site.x, side: s, front, width, depth, yard: front + s * (depth / 2 + 1), house: front + s * (depth + (site.commercial ? 11 : 9)),
    curb: site.street + s * 2.6 };
}
function pathPoint(points, fraction) {
  const lengths = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) { const l = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]); lengths.push(l); total += l; }
  let at = clamp01(fraction) * total;
  for (let i = 0; i < lengths.length; i++) {
    if (at <= lengths[i] || i === lengths.length - 1) {
      const a = points[i], b = points[i + 1], f = lengths[i] ? Math.min(1, at / lengths[i]) : 0;
      const dx = lengths[i] ? (b[0] - a[0]) / lengths[i] : 1, dy = lengths[i] ? (b[1] - a[1]) / lengths[i] : 0;
      return { x: a[0] + (b[0] - a[0]) * f + dy * 2.2, y: a[1] + (b[1] - a[1]) * f - dx * 2.2, dx, dy };   // keep right
    }
    at -= lengths[i];
  }
  return { x: points[0][0], y: points[0][1], dx: 1, dy: 0 };
}
function truckState(crew, t, hq, index) {
  const parked = { x: hq[0] - 16 + index * 8, y: hq[1] + 17, dx: 0, dy: -1, moving: false, property: null };
  let last = null;
  for (const leg of crew.drive) {
    if (t >= leg.t0 && t <= leg.t1) return Object.assign(pathPoint(leg.points, (t - leg.t0) / Math.max(0.001, leg.t1 - leg.t0)), { moving: true, property: leg.property });
    if (t > leg.t1) last = leg;
  }
  if (!last || last.property == null) return parked;
  const end = last.points[last.points.length - 1];
  return { x: end[0], y: end[1], dx: 1, dy: 0, moving: false, property: last.property };
}
function segmentAt(worker, t) {
  const list = worker.segments;
  let low = 0, high = list.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1, s = list[mid];
    if (t < s.t0) high = mid - 1; else if (t > s.t1) low = mid + 1; else return s;
  }
  return null;
}
/* Fraction of each task done at time t, per property. */
function workProgress(day, t) {
  const out = {};
  if (!day) return out;
  for (const crew of day.crews) {
    for (const worker of crew.workers) for (const s of worker.segments) {
      if (s.property == null) continue;
      const p = out[s.property] || (out[s.property] = { sum: {}, n: {} });
      p.n[s.activity] = (p.n[s.activity] || 0) + 1;
      p.sum[s.activity] = (p.sum[s.activity] || 0) + clamp01((t - s.t0) / Math.max(0.001, s.t1 - s.t0));
    }
    for (const job of crew.jobs) {
      const p = out[job.property] || (out[job.property] = { sum: {}, n: {} });
      p.done = job.completed && t >= job.end;
    }
  }
  for (const p of Object.values(out)) { p.f = {}; for (const k in p.n) p.f[k] = p.sum[k] / p.n[k]; }
  return out;
}
function propertyState(day, progress, site) {
  const base = day && day.properties[String(site.id)];
  if (!base) return { customer: false, grass: 2.6, hedge: 0.15, debris: 0, mowed: 0, hedgeCut: 0, cleared: 0, done: false };
  const p = progress[site.id], f = p ? p.f : {};
  const done = !!(p && p.done);
  return { customer: true, grass: base.grass, hedge: base.hedge, debris: base.debris, done,
    mowed: done ? 1 : f.mow || 0, hedgeCut: done ? 1 : f.hedge || 0, cleared: done ? 1 : ((f.blow || 0) + (f.cleanup || 0)) / 2 };
}
/* A worker's position, facing and pose while doing an activity. */
function workerState(worker, t, lot, truck, offset) {
  const s = segmentAt(worker, t);
  if (!s) return null;
  const f = clamp01((t - s.t0) / Math.max(0.001, s.t1 - s.t0));
  const out = { segment: s, activity: s.activity, walking: true, tool: s.tool ? s.tool.replace(/-\d+$/, "") : null, f };
  if (s.activity === "drive" || s.activity === "refuel_truck") return Object.assign(out, { hidden: true, x: truck.x, y: truck.y, angle: 0 });
  const near = (dx, dy) => ({ x: truck.x + dx, y: truck.y + dy });
  if (!lot || s.property == null) return Object.assign(out, near(Math.sin(f * 9 + offset * 2) * 2 - 3 + offset * 2, -3 - offset), { angle: f * 9, walking: s.activity !== "break" });
  const left = lot.x - lot.width / 2, side = lot.side, depthAt = (v) => lot.front + side * (1 + v * lot.depth);
  if (s.activity === "mow" || s.activity === "rework") {
    const stripes = 8, i = Math.min(stripes - 1, Math.floor(f * stripes)), a = f * stripes - i;
    return Object.assign(out, { x: left + (i % 2 ? 1 - a : a) * lot.width, y: depthAt((i + 0.5) / stripes), angle: i % 2 ? -Math.PI / 2 : Math.PI / 2 });
  }
  if (s.activity === "edge" || s.activity === "trim") {
    const inset = s.activity === "trim" ? 0.9 : 0.15;
    const ring = [[left + inset, depthAt(0.03)], [left + lot.width - inset, depthAt(0.03)], [left + lot.width - inset, depthAt(0.97)], [left + inset, depthAt(0.97)], [left + inset, depthAt(0.03)]];
    const p = pathPoint(ring, f);
    return Object.assign(out, { x: p.x - p.dy * 2.2, y: p.y + p.dx * 2.2, angle: Math.atan2(p.dx, p.dy) });
  }
  if (s.activity === "hedge") return Object.assign(out, { x: left + f * lot.width, y: depthAt(0.02) + side * 0.7, angle: side > 0 ? Math.PI : 0 });
  if (s.activity === "weed") { const k = Math.floor(f * 6); return Object.assign(out, { x: left + noise(k, offset) * lot.width, y: depthAt(noise(offset, k)), angle: noise(k) * 6, walking: false, kneel: true }); }
  if (s.activity === "blow") return Object.assign(out, { x: left + (0.5 - 0.5 * Math.cos(f * Math.PI * 4)) * lot.width, y: lot.front - side * 1.4 + side * f * 1.2, angle: Math.sin(f * 40) * 0.6 + (side > 0 ? Math.PI : 0) });
  if (s.activity === "cleanup") { const k = f * 5, i = Math.floor(k); const a = [left + noise(i, 3) * lot.width, depthAt(noise(i, 4))], b = [left + noise(i + 1, 3) * lot.width, depthAt(noise(i + 1, 4))];
    return Object.assign(out, { x: a[0] + (b[0] - a[0]) * (k - i), y: a[1] + (b[1] - a[1]) * (k - i), angle: Math.atan2(b[0] - a[0], b[1] - a[1]) }); }
  if (s.activity === "break") return Object.assign(out, near(-4 - offset * 1.4, side * 4), { angle: 0, walking: false, sit: true });
  if (s.activity === "charge" || s.activity === "refuel") return Object.assign(out, near(-7 + offset, side * 2.4), { angle: side > 0 ? Math.PI : 0, walking: false, kneel: true });
  const there = [left + lot.width / 2 + offset * 1.5, depthAt(0.15)], here = [truck.x - 5 + offset, truck.y + side * 1.8];
  const k = s.activity === "load" ? 1 - f : f;
  return Object.assign(out, { x: here[0] + (there[0] - here[0]) * k, y: here[1] + (there[1] - here[1]) * k,
    angle: Math.atan2(there[0] - here[0], there[1] - here[1]) + (s.activity === "load" ? Math.PI : 0), carry: true });
}

/* ---------- tiny matrix helpers ---------- */
function perspective(fov, aspect, near, far) { const f = 1 / Math.tan(fov / 2); return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]; }
function ortho(w, h, near, far) { return [1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1]; }
function lookAt(eye, at) {
  const z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}
const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function multiply(a, b) { const out = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return out; }

/* ---------- meshes: position and normal; instances place them ---------- */
function meshes() {
  const tri = (out, a, b, c) => { const n = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])); for (const p of [a, b, c]) out.push(...p, ...n); };
  const quad = (out, a, b, c, d) => { tri(out, a, b, c); tri(out, a, c, d); };
  const box = (y0, y1) => { const o = [], p = (x, y, z) => [x * 0.5, y ? y1 : y0, z * 0.5];
    quad(o, p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1)); quad(o, p(-1, 0, -1), p(1, 0, -1), p(1, 0, 1), p(-1, 0, 1));
    quad(o, p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1)); quad(o, p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1));
    quad(o, p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1)); quad(o, p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1)); return o; };
  const roof = []; { const a = [-0.5, 0, 0.5], b = [0.5, 0, 0.5], c = [0.5, 0, -0.5], d = [-0.5, 0, -0.5], e = [-0.5, 1, 0], f = [0.5, 1, 0];
    quad(roof, a, b, f, e); quad(roof, c, d, e, f); tri(roof, b, c, f); tri(roof, d, a, e); }
  const ball = []; { const v = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (const [x, y, z] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]]) {
      const m = (i, j) => norm([(v[i][0] + v[j][0]) / 2, (v[i][1] + v[j][1]) / 2, (v[i][2] + v[j][2]) / 2]);
      const half = (p) => [p[0] * 0.5, p[1] * 0.5 + 0.5, p[2] * 0.5];
      const [p, q, r, pq, qr, rp] = [v[x], v[y], v[z], m(x, y), m(y, z), m(z, x)].map(half);
      tri(ball, p, pq, rp); tri(ball, pq, q, qr); tri(ball, rp, qr, r); tri(ball, pq, qr, rp); } }
  const wheel = []; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, b = (i + 1) / 10 * Math.PI * 2, p = (x, t) => [x, Math.sin(t) * 0.5, Math.cos(t) * 0.5];
    quad(wheel, p(-0.5, a), p(-0.5, b), p(0.5, b), p(0.5, a)); tri(wheel, [0.5, 0, 0], p(0.5, a), p(0.5, b)); tri(wheel, [-0.5, 0, 0], p(-0.5, b), p(-0.5, a)); }
  const blade = []; tri(blade, [-0.5, 0, 0], [0.5, 0, 0], [0, 1, 0.15]); tri(blade, [0.5, 0, 0], [-0.5, 0, 0], [0, 1, 0.15]);
  return { box: box(0, 1), limb: box(-1, 0), roof, ball, wheel, blade };
}

const VERTEX = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 iPos; layout(location=3) in vec3 iScale; layout(location=4) in vec2 iAngle; layout(location=5) in vec3 iColor;
uniform mat4 uViewProj; uniform mat4 uLight;
out vec3 vNormal; out vec3 vColor; out vec4 vShadow; out vec3 vWorld;
vec3 turn(vec3 p){ float cp=cos(iAngle.y), sp=sin(iAngle.y); p=vec3(p.x, p.y*cp - p.z*sp, p.y*sp + p.z*cp);
  float cy=cos(iAngle.x), sy=sin(iAngle.x); return vec3(p.x*cy + p.z*sy, p.y, -p.x*sy + p.z*cy); }
void main(){ vec3 world = turn(aPos*iScale) + iPos; vNormal = turn(normalize(aNormal/iScale)); vColor = iColor; vWorld = world;
  vShadow = uLight*vec4(world,1.0); gl_Position = uViewProj*vec4(world,1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vNormal; in vec3 vColor; in vec4 vShadow; in vec3 vWorld;
uniform vec3 uSun; uniform vec3 uSky; uniform float uShadowOn; uniform sampler2DShadow uShadow; uniform vec3 uEye; uniform float uFog;
out vec4 color;
void main(){ vec3 n = normalize(vNormal); float sun = max(dot(n,uSun),0.0); float lit = 1.0;
  vec3 s = vShadow.xyz/vShadow.w*0.5+0.5;
  if(uShadowOn>0.5 && s.x>0.0 && s.x<1.0 && s.y>0.0 && s.y<1.0 && s.z<1.0){ float t=1.0/float(textureSize(uShadow,0).x); lit=0.0;
    for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) lit+=texture(uShadow, vec3(s.xy+vec2(x,y)*t, s.z-0.0015)); lit/=9.0; }
  vec3 c = vColor*(uSky*(0.55+0.25*n.y) + vec3(1.0,0.95,0.85)*sun*0.75*lit);
  float fog = clamp((length(vWorld-uEye)-uFog)/(uFog*2.5),0.0,0.85);
  color = vec4(mix(c, uSky*0.9, fog), 1.0); }`;
const DEPTH = `#version 300 es
precision mediump float; void main(){}`;

/* ---------- instance lists ---------- */
const FLOATS = 11;
class Batch {
  constructor() { this.data = {}; }
  add(mesh, x, height, y, sx, sy, sz, color, yaw = 0, pitch = 0) {
    let list = this.data[mesh];
    if (!list) list = this.data[mesh] = { a: new Float32Array(FLOATS * 256), n: 0 };
    if ((list.n + 1) * FLOATS > list.a.length) { const bigger = new Float32Array(list.a.length * 2); bigger.set(list.a); list.a = bigger; }
    const a = list.a, o = list.n++ * FLOATS;   // simulation north (y) is -z on screen
    a[o] = x; a[o + 1] = height; a[o + 2] = -y; a[o + 3] = sx; a[o + 4] = sy; a[o + 5] = sz; a[o + 6] = yaw; a[o + 7] = pitch; a[o + 8] = color[0]; a[o + 9] = color[1]; a[o + 10] = color[2];
  }
  reset() { for (const k in this.data) this.data[k].n = 0; }
}

const HOUSE_COLORS = [[0.86, 0.8, 0.68], [0.72, 0.62, 0.52], [0.8, 0.45, 0.33], [0.65, 0.72, 0.76], [0.9, 0.88, 0.82], [0.62, 0.68, 0.55]];
function buildStatic(batch, world) {
  const n = world.grid_blocks, block = world.block_meters, half = n * block / 2, hq = world.hq;
  batch.add("box", 0, -1.2, 0, n * block + 400, 1, n * block + 400, [0.33, 0.39, 0.27]);
  for (let i = 0; i <= n; i++) {
    const at = i * block - half;
    batch.add("box", 0, -0.2, at, n * block + 12, 0.25, 10, [0.2, 0.21, 0.22]);
    batch.add("box", at, -0.19, 0, 10, 0.25, n * block + 12, [0.2, 0.21, 0.22]);
    for (const s of [-6.6, 6.6]) batch.add("box", 0, -0.15, at + s, n * block, 0.25, 2, [0.66, 0.65, 0.61]);
    for (let d = -half + 8; d < half; d += 14) batch.add("box", d, 0.06, at, 5, 0.01, 0.25, [0.85, 0.75, 0.3]);
  }
  for (const site of world.sites) {
    const g = lotGeometry(site, hq), r = (k) => noise(site.id, k), color = HOUSE_COLORS[site.style % HOUSE_COLORS.length];
    batch.add("box", g.x, -0.15, g.yard, g.width + 1.5, 0.18, g.depth + 1.5, [0.55, 0.55, 0.5]);
    const w = site.commercial ? 30 : 11 + r(1) * 4, d = site.commercial ? 16 : 9, h = site.commercial ? 6.5 : 3.2 + r(2);
    batch.add("box", g.x, 0, g.house, w, h, d, site.commercial ? [0.78, 0.78, 0.76] : color);
    if (site.commercial) { batch.add("box", g.x, h, g.house, w + 0.6, 0.5, d + 0.6, [0.4, 0.42, 0.45]); for (let k = -2; k <= 2; k++) batch.add("box", g.x + k * 5.4, 1, g.house - g.side * (d / 2 + 0.05), 3, 2.4, 0.15, [0.3, 0.45, 0.58]); }
    else {
      batch.add("roof", g.x, h, g.house, w + 1, 2.2, d + 1, [0.45 + r(3) * 0.15, 0.24, 0.2]);
      batch.add("box", g.x + w * 0.2, 0, g.house - g.side * (d / 2 + 0.05), 1.2, 2.2, 0.15, [0.35, 0.22, 0.15]);
      for (const k of [-0.28, -0.02]) batch.add("box", g.x + w * k, 1.1, g.house - g.side * (d / 2 + 0.05), 1.6, 1.2, 0.15, [0.35, 0.5, 0.62]);
    }
    const driveX = g.x + (site.id % 2 ? 1 : -1) * (g.width / 2 + 2.6);
    batch.add("box", driveX, -0.1, (g.front + g.house) / 2, 3.6, 0.16, Math.abs(g.house - g.front) + 4, [0.6, 0.59, 0.57]);
    for (let k = 0; k < site.trees; k++) {
      const x = g.x + (r(10 + k) - 0.5) * (g.width + 14), y = g.house + g.side * (6 + r(20 + k) * 9), size = 3 + r(30 + k) * 3;
      batch.add("box", x, 0, y, 0.45, size * 0.7, 0.45, [0.36, 0.25, 0.17]);
      batch.add("ball", x, size * 0.5, y, size * 0.9, size, size * 0.9, [0.2 + r(k) * 0.1, 0.42 + r(k + 5) * 0.14, 0.2]);
    }
    for (let k = 0; k < 3; k++) batch.add("ball", g.x + (k - 1) * (w / 3), 0, g.house - g.side * (d / 2 + 0.8), 1.2, 0.9, 1.1, [0.22, 0.44, 0.24]);
    if (r(40) < 0.5) for (let k = 0; k < 6; k++) batch.add("ball", g.x - g.width / 2 + 1 + k * 0.5, 0, g.house - g.side * (d / 2 + 2), 0.4, 0.35, 0.4, k % 2 ? [0.85, 0.35, 0.45] : [0.93, 0.8, 0.3]);
    if (r(50) < 0.35) batch.add("box", g.x + g.width / 2 - 1, 0.02, g.yard, 0.25, 0.14, 0.25, [0.1, 0.1, 0.1]);   // irrigation head
  }
  // Headquarters: yard, building, storage and parking
  batch.add("box", hq[0], -0.1, hq[1] + 34, 90, 0.18, 62, [0.5, 0.5, 0.47]);
  batch.add("box", hq[0] + 18, 0, hq[1] + 45, 24, 5.5, 14, [0.36, 0.52, 0.42]); batch.add("roof", hq[0] + 18, 5.5, hq[1] + 45, 25, 2.5, 15, [0.2, 0.3, 0.25]);
  batch.add("box", hq[0] - 24, 0, hq[1] + 50, 14, 3.6, 9, [0.6, 0.55, 0.45]); batch.add("box", hq[0] - 24, 3.6, hq[1] + 50, 14.6, 0.4, 9.6, [0.35, 0.3, 0.25]);
  for (let k = 0; k < 6; k++) batch.add("box", hq[0] - 20 + k * 8, 0.09, hq[1] + 17, 0.2, 0.02, 9, [0.9, 0.9, 0.85]);
}

/* ---------- moving things ---------- */
function drawTruck(b, truck, selected) {
  const yaw = Math.atan2(truck.dx, -truck.dy), ux = truck.dx, uy = truck.dy;
  const at = (along, across) => [truck.x + ux * along + uy * across, truck.y + uy * along - ux * across];
  const part = (mesh, along, across, h, sx, sy, sz, color) => { const [x, y] = at(along, across); b.add(mesh, x, h, y, sx, sy, sz, color, yaw); };
  const paint = selected ? [1, 0.85, 0.2] : [0.93, 0.94, 0.95];
  part("box", 1.6, 0, 0.55, 2.3, 1.55, 1.9, paint); part("box", 2.3, 0, 1.45, 2.2, 0.6, 0.35, [0.25, 0.4, 0.55]); part("box", 3.05, 0, 0.55, 2.2, 0.75, 1, paint);
  part("box", -0.4, 0, 0.55, 2.3, 0.7, 2.1, [0.18, 0.5, 0.33]);
  for (const a of [-0.9, 2.7]) for (const s of [-1.1, 1.1]) part("wheel", a, s, 0.45, 0.35, 0.9, 0.9, [0.08, 0.08, 0.09]);
  part("box", -2.2, 0, 0.55, 0.15, 0.15, 1.6, [0.15, 0.15, 0.15]);
  part("box", -4.8, 0, 0.6, 2.2, 0.18, 3.8, [0.35, 0.36, 0.38]);
  for (const s of [-1.1, 1.1]) { part("box", -4.8, s, 0.78, 0.08, 0.6, 3.8, [0.2, 0.2, 0.22]); part("wheel", -5, s * 1.08, 0.4, 0.3, 0.8, 0.8, [0.08, 0.08, 0.09]); }
  return at;
}
function drawTool(b, kind, x, y, angle, time) {
  const fx = Math.sin(angle), fy = Math.cos(angle), yaw = Math.atan2(fx, -fy), color = TOOL_COLOR[kind];
  const put = (mesh, forward, across, h, sx, sy, sz, c, pitch = 0) => b.add(mesh, x + fx * forward + fy * across, h, y + fy * forward - fx * across, sx, sy, sz, c, yaw, pitch);
  if (kind === "mower") {
    put("box", 0.95, 0, 0.2, 0.75, 0.35, 0.9, color); put("box", 0.95, 0, 0.55, 0.35, 0.25, 0.35, [0.15, 0.15, 0.16]);
    for (const f of [0.6, 1.3]) for (const a of [-0.42, 0.42]) put("wheel", f, a, 0.18, 0.1, 0.32, 0.32, [0.08, 0.08, 0.08]);
    put("box", 0.42, 0, 0.75, 0.55, 0.07, 0.07, [0.1, 0.1, 0.1]);
    for (let i = 0; i < 4; i++) { const k = (time * 3 + i * 0.25) % 1; put("box", 0.9 - k * 0.3, 0.55 + k, 0.25 + Math.sin(k * 3) * 0.3, 0.08, 0.08, 0.08, [0.35, 0.6, 0.2]); }
  } else if (kind === "blower") {
    put("box", -0.28, 0, 1.0, 0.45, 0.55, 0.3, color); put("box", 0.55, 0.28, 0.75, 0.1, 0.1, 0.9, [0.15, 0.15, 0.15]);
    for (let i = 0; i < 6; i++) { const k = (time * 4 + i / 6) % 1; put("box", 1 + k * 2, 0.28 + Math.sin(i * 7) * k, 0.45 - k * 0.3, 0.1, 0.1, 0.1, [0.7, 0.55, 0.3]); }
  } else if (kind === "hedge_trimmer") {
    put("box", 0.4, 0, 1.0, 0.25, 0.22, 0.3, color); put("box", 0.9, 0, 1.08, 0.1, 0.06, 0.8, [0.75, 0.76, 0.78]);
  } else if (kind === "hand_tools") {
    put("box", 0.45, 0.2, 0.1, 0.06, 1.15, 0.06, [0.5, 0.35, 0.2], 0.5); put("box", 0.75, 0.2, 0.02, 0.45, 0.07, 0.15, color);
  } else {
    put("box", 0.5, 0.25, 0.08, 0.07, 1.25, 0.07, [0.2, 0.2, 0.2], 0.55); put("box", 0.88, 0.25, 0.04, 0.22, 0.14, 0.22, color);
  }
}
function drawWorker(b, w, time, detail, selected, owner) {
  const fx = Math.sin(w.angle), fy = Math.cos(w.angle), yaw = Math.atan2(fx, -fy);
  const swing = w.walking ? Math.sin(time * 9) * 0.55 : 0, drop = w.sit ? 0.45 : w.kneel ? 0.4 : 0;
  const put = (mesh, forward, across, h, sx, sy, sz, c, pitch = 0) => b.add(mesh, w.x + fx * forward + fy * across, h - drop, w.y + fy * forward - fx * across, sx, sy, sz, c, yaw, pitch);
  const vest = selected ? [1, 0.9, 0.2] : owner ? [0.2, 0.55, 0.95] : [0.95, 0.5, 0.1];
  if (!detail) { put("box", 0, 0, 0.1, 0.55, 1.7, 0.4, vest); return; }
  for (const s of [-0.14, 0.14]) put("limb", 0, s, 0.85, 0.2, 0.85, 0.22, [0.18, 0.22, 0.34], w.sit ? -1.4 : swing * (s > 0 ? 1 : -1));
  put("box", 0, 0, 0.82, 0.52, 0.68, 0.3, vest);
  for (const s of [-0.35, 0.35]) put("limb", 0, s, 1.45, 0.13, 0.66, 0.14, [0.82, 0.62, 0.47], w.tool || w.carry ? -0.8 : -swing * (s > 0 ? 1 : -1));
  put("ball", 0, 0, 1.52, 0.32, 0.34, 0.32, [0.82, 0.62, 0.47]); put("box", 0, 0, 1.8, 0.38, 0.1, 0.42, [0.93, 0.9, 0.75]);
  if (w.carry) put("box", 0.4, 0, 0.95, 0.4, 0.3, 0.3, [0.4, 0.3, 0.2]);
}
function drawProperty(b, site, state, close) {
  const g = lotGeometry(site), left = g.x - g.width / 2;
  if (!state.customer) { b.add("box", g.x, 0, g.yard, g.width, 0.06, g.depth, [0.34, 0.5, 0.24]); return; }
  const stripes = close ? 8 : 4, long = clamp01((state.grass - 2) / 5);
  const rough = [0.36 - long * 0.14, 0.52 - long * 0.12, 0.17 - long * 0.05];
  for (let i = 0; i < stripes; i++) {
    const done = state.done ? 1 : clamp01(state.mowed * stripes - i), y = g.front + g.side * (1 + (i + 0.5) / stripes * g.depth), deep = g.depth / stripes;
    const cut = i % 2 ? [0.36, 0.66, 0.25] : [0.31, 0.59, 0.21];
    const reverse = i % 2 === 1, width = g.width * done;
    if (done > 0) b.add("box", reverse ? g.x + g.width / 2 - width / 2 : left + width / 2, 0, y, width, 0.07, deep, cut);
    if (done < 1) b.add("box", reverse ? left + (g.width - width) / 2 : left + width + (g.width - width) / 2, 0, y, g.width - width, 0.09 + long * 0.08, deep, rough);
  }
  if (close) {
    const tall = 0.06 + state.grass * 0.045, count = Math.min(520, Math.round(g.width * g.depth * 1.2));
    for (let i = 0; i < count; i++) {
      const u = noise(site.id, i), v = noise(i, site.id), row = Math.min(7, Math.floor(v * 8)), along = row % 2 ? 1 - u : u;
      const cutHere = state.done || along < clamp01(state.mowed * 8 - row);
      b.add("blade", left + u * g.width, 0.08, g.front + g.side * (1 + v * g.depth), 0.14, cutHere ? 0.09 : tall * (0.6 + noise(i, 7)), 0.14, cutHere ? [0.34, 0.68, 0.23] : [0.27, 0.47, 0.14], noise(i, 3) * 6);
    }
  }
  if (site.hedge > 0) {
    const pieces = 10, width = g.width / pieces;
    for (let i = 0; i < pieces; i++) {
      const trimmed = state.done || state.hedgeCut * pieces > i;
      const h = trimmed ? 0.85 : 0.85 + state.hedge * (0.35 + noise(site.id, i) * 0.6);
      b.add("box", left + (i + 0.5) * width, 0, g.front + g.side * 0.55, width * (trimmed ? 0.96 : 1.08), h, trimmed ? 0.7 : 0.9, trimmed ? [0.16, 0.45, 0.2] : [0.13, 0.33, 0.16]);
    }
  }
  const litter = Math.round(state.debris * 26 * (1 - state.cleared));
  for (let i = 0; i < litter; i++) b.add("box", left + noise(site.id + 1, i) * g.width, 0.06, g.front + g.side * (noise(i, site.id + 2) * g.depth - 0.8), 0.22, 0.1, 0.2, i % 3 ? [0.5, 0.34, 0.16] : [0.62, 0.52, 0.25], noise(i) * 6);
  if (state.done) b.add("box", g.x, 3.4 + 0, g.house - g.side * 9, 0.5, 0.5, 0.5, [0.25, 0.95, 0.45], 0.8);
}

/* ---------- the scene ---------- */
const QUALITY = { low: { scale: 0.7, shadow: 0, near: 70, lod: 90 }, medium: { scale: 1, shadow: 1024, near: 120, lod: 170 }, high: { scale: 1, shadow: 2048, near: 190, lod: 320 } };

function createScene(container, { onSelect } = {}) {
  const canvas = el("canvas", { tabindex: 0, "aria-label": "3D view of the simulated day. Drag to rotate, shift-drag to pan, scroll to zoom." });
  const overlay = el("canvas", { class: "labels", "aria-hidden": "true" });
  container.replaceChildren(canvas, overlay);
  const options = { quality: "medium", grass: true, workers: true, labels: true, shadows: true, fps: 60, flat: false, reduced: false };
  const camera = { mode: "perspective", yaw: 0.6, pitch: 0.75, distance: 260, target: [0, 0, 0], follow: null };
  let gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: true });
  let world = null, day = null, time = 0, selected = null, dirty = true, running = true, frame = 0, lastDraw = 0, lastLoss = false;
  const stats = { fps: 0, ms: 0, instances: 0, frames: 0, since: performance.now(), webgl: !!gl };
  const dynamic = new Batch(), fixed = new Batch();
  let programs, buffers, shadow, pickable = [];

  function compile(fragment) {
    const make = (type, source) => { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, make(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, fragment)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function init() {
    programs = { main: compile(FRAGMENT), depth: compile(DEPTH) };
    buffers = {};
    for (const [name, vertices] of Object.entries(meshes())) {
      const make = () => {
        const vao = gl.createVertexArray(), geometry = gl.createBuffer(), instances = gl.createBuffer();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, geometry); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
        for (const [loc, offset] of [[0, 0], [1, 12]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 24, offset); }
        gl.bindBuffer(gl.ARRAY_BUFFER, instances);
        for (const [loc, size, offset] of [[2, 3, 0], [3, 3, 12], [4, 2, 24], [5, 3, 32]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, offset); gl.vertexAttribDivisor(loc, 1); }
        return { vao, instances, count: vertices.length / 6, n: 0 };
      };
      buffers[name] = { fixed: make(), dynamic: make() };
    }
    shadow = null;
    if (world) upload(fixed, "fixed", gl.STATIC_DRAW);
  }
  function upload(batch, slot, usage) {
    for (const [name, list] of Object.entries(batch.data)) {
      const b = buffers[name][slot];
      gl.bindBuffer(gl.ARRAY_BUFFER, b.instances); gl.bufferData(gl.ARRAY_BUFFER, list.a.subarray(0, list.n * FLOATS), usage); b.n = list.n;
    }
  }
  function shadowTarget(size) {
    if (shadow && shadow.size === size) return shadow;
    const texture = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return (shadow = { size, texture, fb });
  }

  /* Camera */
  function view() {
    const flat = camera.mode === "top" || camera.mode === "isometric";
    const pitch = camera.mode === "top" ? 1.5607 : camera.mode === "isometric" ? 0.6155 : camera.pitch;
    const yaw = camera.mode === "top" ? 0 : camera.yaw, d = camera.distance, t = camera.target;
    const reach = flat ? Math.max(d * 3, 4000) : d;
    const eye = [t[0] + Math.cos(pitch) * Math.sin(yaw) * reach, t[1] + Math.sin(pitch) * reach, t[2] + Math.cos(pitch) * Math.cos(yaw) * reach];
    const aspect = canvas.width / Math.max(1, canvas.height);
    const proj = flat ? ortho(d * 0.5 * aspect, d * 0.5, 1, reach * 3) : perspective(0.85, aspect, Math.max(0.6, d * 0.03), d * 12 + 3000);
    return { eye, matrix: multiply(proj, lookAt(eye, t)), flat };
  }

  function followTarget() {
    if (!camera.follow || !day) return;
    const found = locate(camera.follow);
    if (found) camera.target = [found.x, 0, -found.y];
  }
  function locate(item) {
    if (!world) return null;
    if (item.type === "hq") return { x: world.hq[0], y: world.hq[1] + 30 };
    if (item.type === "property") { const g = lotGeometry(world.sites[item.id]); return { x: g.x, y: g.yard }; }
    if (!day) return null;
    const index = day.crews.findIndex((c) => c.id === item.crew);
    if (index < 0) return null;
    const truck = truckState(day.crews[index], time, world.hq, index);
    if (item.type === "truck") return { x: truck.x, y: truck.y, state: truck };
    const worker = day.crews[index].workers[item.id], seg = worker && segmentAt(worker, time);
    if (!seg) return { x: truck.x, y: truck.y };
    const state = workerState(worker, time, seg.property == null ? null : lotGeometry(world.sites[seg.property]), truck, item.id);
    return { x: state.x, y: state.y, state };
  }

  function compose(clock) {
    dynamic.reset();
    pickable = [{ type: "hq", x: world.hq[0] + 18, y: world.hq[1] + 45, h: 5, label: "Headquarters" }];
    const progress = workProgress(day, time);
    const cx = camera.target[0], cy = -camera.target[2], quality = QUALITY[options.quality];
    const closeView = camera.distance < quality.near * 1.6;
    let detailed = 0;
    for (const site of world.sites) {
      const g = lotGeometry(site), far = Math.hypot(g.x - cx, g.yard - cy);
      const close = options.grass && closeView && far < quality.near && detailed < 40 && !!(day && day.properties[String(site.id)]);
      if (close) detailed++;
      const state = propertyState(day, progress, site);
      drawProperty(dynamic, site, state, close);
      if (state.customer) pickable.push({ type: "property", id: site.id, x: g.x, y: g.yard, h: 1, done: state.done });
    }
    if (day) day.crews.forEach((crew, index) => {
      const truck = truckState(crew, time, world.hq, index);
      const at = drawTruck(dynamic, truck, selected && selected.type === "truck" && selected.crew === crew.id);
      pickable.push({ type: "truck", crew: crew.id, x: truck.x, y: truck.y, h: 2, label: crew.truck });
      const inUse = new Set();
      crew.workers.forEach((worker, i) => {
        const seg = segmentAt(worker, time);
        const lot = seg && seg.property != null ? lotGeometry(world.sites[seg.property]) : null;
        const state = workerState(worker, time, lot, truck, i);
        if (!state || state.hidden) return;
        if (state.segment.tool) inUse.add(state.segment.tool);
        const near = Math.hypot(state.x - cx, state.y - cy) + camera.distance * 0.35 < quality.lod;
        const isSelected = selected && selected.type === "worker" && selected.crew === crew.id && selected.id === i;
        if (options.workers) {
          drawWorker(dynamic, state, options.reduced ? 0 : clock, near, isSelected, worker.name === "Owner");
          if (near && state.tool && ["mow", "edge", "trim", "hedge", "weed", "blow"].includes(state.activity)) drawTool(dynamic, state.tool, state.x, state.y, state.angle, options.reduced ? 0 : clock);
        }
        pickable.push({ type: "worker", crew: crew.id, id: i, x: state.x, y: state.y, h: 2, label: worker.name, activity: state.activity });
      });
      (crew.tools || []).filter((id) => !inUse.has(id)).slice(0, 12).forEach((id, i) => {   // parked on the trailer
        const kind = id.replace(/-\d+$/, ""), [x, y] = at(-3.4 - (i >> 1) * 0.62, i % 2 ? 0.5 : -0.5);
        dynamic.add("box", x, 0.8, y, 0.5, kind === "mower" ? 0.5 : 0.25, 0.5, TOOL_COLOR[kind], Math.atan2(truck.dx, -truck.dy));
      });
    });
    else world.sites.length && dynamic.add("box", world.hq[0] - 16, 0.5, world.hq[1] + 17, 2.3, 1.4, 5.5, [0.9, 0.9, 0.9]);
    if (selected) { const p = locate(selected); if (p) dynamic.add("box", p.x, 7 + Math.sin(clock * 3) * 0.4, p.y, 1, 1, 1, [1, 0.85, 0.2], clock); }
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2) * QUALITY[options.quality].scale;
    const w = Math.max(2, Math.round(container.clientWidth * ratio)), h = Math.max(2, Math.round(container.clientHeight * ratio));
    for (const c of [canvas, overlay]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; dirty = true; }
  }

  function project(v, x, h, y) {
    const m = v.matrix, z = -y;
    const w = m[3] * x + m[7] * h + m[11] * z + m[15];
    if (w <= 0) return null;
    return [((m[0] * x + m[4] * h + m[8] * z + m[12]) / w + 1) / 2 * overlay.width, (1 - (m[1] * x + m[5] * h + m[9] * z + m[13]) / w) / 2 * overlay.height];
  }
  function labels(v) {
    const g = overlay.getContext("2d");
    g.clearRect(0, 0, overlay.width, overlay.height);
    const unit = overlay.width / Math.max(1, container.clientWidth);
    g.font = `${11 * unit}px -apple-system,sans-serif`; g.textAlign = "center";
    for (const item of pickable) {
      item.screen = project(v, item.x, item.h, item.y);
      const show = options.labels && item.label && (item.type !== "worker" || camera.distance < 110) && (item.type !== "truck" || camera.distance < 1500);
      if (!item.screen || !show) continue;
      const text = item.type === "worker" ? `${item.label}: ${words(item.activity)}` : item.label;
      const width = g.measureText(text).width + 8 * unit, [x, y] = item.screen;
      g.fillStyle = "rgba(0,0,0,.62)"; g.fillRect(x - width / 2, y - 26 * unit, width, 15 * unit);
      g.fillStyle = "#fff"; g.fillText(text, x, y - 15 * unit);
    }
  }

  function draw3d(clock) {
    const v = view();
    upload(dynamic, "dynamic", gl.DYNAMIC_DRAW);
    const sun = norm([0.45, 0.8, 0.35]), rainy = day && day.weather === "rain";
    const sky = rainy ? [0.55, 0.6, 0.66] : [0.72, 0.84, 0.95];
    const size = options.shadows ? QUALITY[options.quality].shadow : 0;
    const reach = Math.max(60, Math.min(700, camera.distance * 0.9)), t = camera.target;
    const light = multiply(ortho(reach, reach, 1, 3000), lookAt([t[0] + sun[0] * 1200, sun[1] * 1200, t[2] + sun[2] * 1200], [t[0], 0, t[2]]));
    const pass = () => { for (const b of Object.values(buffers)) for (const slot of ["fixed", "dynamic"]) if (b[slot].n) { gl.bindVertexArray(b[slot].vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, b[slot].count, b[slot].n); } };
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    let map = null;
    if (size) {
      map = shadowTarget(size);
      gl.bindFramebuffer(gl.FRAMEBUFFER, map.fb); gl.viewport(0, 0, size, size); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.CULL_FACE);
      gl.useProgram(programs.depth);
      gl.uniformMatrix4fv(gl.getUniformLocation(programs.depth, "uViewProj"), false, light);
      pass();
      gl.enable(gl.CULL_FACE);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(sky[0] * 0.9, sky[1] * 0.9, sky[2] * 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const p = programs.main, u = (n) => gl.getUniformLocation(p, n);
    gl.useProgram(p);
    gl.uniformMatrix4fv(u("uViewProj"), false, v.matrix); gl.uniformMatrix4fv(u("uLight"), false, light);
    gl.uniform3fv(u("uSun"), sun); gl.uniform3fv(u("uSky"), sky); gl.uniform3fv(u("uEye"), v.eye);
    gl.uniform1f(u("uFog"), v.flat ? 1e7 : Math.max(500, camera.distance * 2)); gl.uniform1f(u("uShadowOn"), map ? 1 : 0);
    if (map) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, map.texture); gl.uniform1i(u("uShadow"), 0); }
    pass();
    if (map) gl.bindTexture(gl.TEXTURE_2D, null);
    labels(v);
  }

  /* Plain 2D map: used when WebGL2 is missing or the user switches 3D off. */
  function draw2d() {
    const g = overlay.getContext("2d"), w = overlay.width, h = overlay.height;
    const scale = h / (camera.distance * 1.1), cx = camera.target[0], cy = -camera.target[2];
    const at = (x, y) => [w / 2 + (x - cx) * scale, h / 2 - (y - cy) * scale];
    g.fillStyle = "#33472f"; g.fillRect(0, 0, w, h);
    const n = world.grid_blocks, block = world.block_meters, half = n * block / 2;
    g.strokeStyle = "#555a60"; g.lineWidth = Math.max(1, 10 * scale);
    for (let i = 0; i <= n; i++) { const a = i * block - half; for (const [p, q] of [[at(-half, a), at(half, a)], [at(a, -half), at(a, half)]]) { g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.stroke(); } }
    const progress = workProgress(day, time);
    for (const site of world.sites) {
      const lot = lotGeometry(site), state = propertyState(day, progress, site), [x, y] = at(lot.x, lot.yard);
      g.fillStyle = !state.customer ? "#4c6b3c" : state.done ? "#3ddc7f" : state.mowed > 0 ? "#b9d84a" : "#8fbf5a";
      g.fillRect(x - lot.width * scale / 2, y - lot.depth * scale / 2, lot.width * scale, lot.depth * scale);
    }
    for (const item of pickable) {
      item.screen = at(item.x, item.y);
      if (item.type === "property") continue;
      g.fillStyle = item.type === "truck" ? "#fff" : item.type === "worker" ? "#ff9d2e" : "#6ea8fe";
      g.beginPath(); g.arc(...item.screen, item.type === "worker" ? 3 : 6, 0, 7); g.fill();
      if (options.labels && item.label && item.type !== "worker") { g.fillStyle = "#fff"; g.font = "12px sans-serif"; g.fillText(item.label, item.screen[0] + 8, item.screen[1]); }
    }
  }

  function draw(clock = performance.now() / 1000) {
    if (!world) return;
    resize();
    const started = performance.now();
    followTarget();
    compose(clock);
    const flat = options.flat || !gl;
    canvas.style.visibility = flat ? "hidden" : "visible";
    if (flat) draw2d(); else if (!gl.isContextLost()) draw3d(clock);
    stats.ms = performance.now() - started;
    stats.instances = [dynamic, fixed].reduce((a, b) => a + Object.values(b.data).reduce((x, l) => x + l.n, 0), 0);
    stats.frames++;
    dirty = false;
  }

  function loop(now) {
    if (!running) return;
    frame = requestAnimationFrame(loop);
    if (document.hidden) return;
    if (now - lastDraw < 1000 / options.fps - 2) return;
    if (dirty || (!options.reduced && day)) { draw(now / 1000); lastDraw = now; }
    if (now - stats.since > 1000) { stats.fps = Math.round(stats.frames * 1000 / (now - stats.since)); stats.frames = 0; stats.since = now; }
  }

  /* Input: drag rotates, shift or right drag pans, wheel and pinch zoom, click selects. */
  const pointers = new Map();
  let moved = 0, pinch = 0;
  const pan = (dx, dy) => {
    const k = camera.distance / Math.max(200, container.clientHeight), yaw = camera.mode === "top" ? 0 : camera.yaw;
    camera.target[0] += (-Math.cos(yaw) * dx - Math.sin(yaw) * dy) * k; camera.target[2] += (Math.sin(yaw) * dx - Math.cos(yaw) * dy) * k;
    camera.follow = null; dirty = true;
  };
  const zoom = (factor) => { camera.distance = Math.max(14, Math.min(world ? world.grid_blocks * world.block_meters * 1.6 : 4000, camera.distance * factor)); dirty = true; };
  const rotate = (dx, dy) => { if (camera.mode === "top") return pan(dx, dy); camera.yaw -= dx * 0.006; if (camera.mode === "perspective") camera.pitch = Math.max(0.12, Math.min(1.5, camera.pitch + dy * 0.005)); dirty = true; };
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; });
  canvas.addEventListener("pointermove", (e) => {
    const last = pointers.get(e.pointerId);
    if (!last) return;
    const dx = e.clientX - last[0], dy = e.clientY - last[1];
    pointers.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 2) { const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; pan(dx / 2, dy / 2); }
    else if (e.shiftKey || e.buttons === 2 || e.buttons === 4) pan(dx, dy);
    else rotate(dx, dy);
  });
  const release = (e) => { pointers.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerup", (e) => {
    release(e);
    if (moved > 6) return;
    const r = canvas.getBoundingClientRect(), unit = overlay.width / r.width, x = (e.clientX - r.left) * unit, y = (e.clientY - r.top) * unit;
    let best = null, distance = 26 * unit;
    for (const item of pickable) if (item.screen) { const d = Math.hypot(item.screen[0] - x, item.screen[1] - y) * (item.type === "property" ? 1.4 : 1); if (d < distance) { best = item; distance = d; } }
    selected = best && { type: best.type, id: best.id, crew: best.crew };
    dirty = true;
    if (onSelect) onSelect(selected);
  });
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  canvas.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: [30, 0], ArrowRight: [-30, 0], ArrowUp: [0, 30], ArrowDown: [0, -30] }[e.key];
    if (step) pan(...step); else if (e.key === "+" || e.key === "=") zoom(0.85); else if (e.key === "-") zoom(1.18); else if (e.key === "q") rotate(-30, 0); else if (e.key === "e") rotate(30, 0); else return;
    e.preventDefault(); e.stopPropagation();
  });
  canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); lastLoss = true; });
  canvas.addEventListener("webglcontextrestored", () => { if (lastLoss) { init(); dirty = true; } });
  const observer = new ResizeObserver(() => { dirty = true; });
  observer.observe(container);
  if (gl) { try { init(); stats.renderer = String(gl.getParameter(gl.RENDERER)); } catch (e) { console.warn("3D unavailable:", e.message); gl = null; stats.webgl = false; } }
  frame = requestAnimationFrame(loop);

  return {
    options, camera, stats,
    setWorld(w) { world = w; fixed.reset(); buildStatic(fixed, w); if (gl) upload(fixed, "fixed", gl.STATIC_DRAW); this.reset(); },
    setDay(d) { day = d; dirty = true; },
    setTime(t) { time = t; dirty = true; },
    select(item) { selected = item; dirty = true; },
    follow(item) { camera.follow = item; if (item) camera.distance = Math.min(camera.distance, 70); dirty = true; },
    focus(item) { const p = locate(item); if (p) { camera.follow = null; camera.target = [p.x, 0, -p.y]; camera.distance = Math.min(camera.distance, 90); dirty = true; } },
    mode(m) { camera.mode = m; dirty = true; },
    reset() { Object.assign(camera, { yaw: 0.6, pitch: 0.75, distance: 240, follow: null, target: world ? [world.hq[0], 0, -world.hq[1] - 30] : [0, 0, 0] }); dirty = true; },
    redraw() { dirty = true; },
    render(clock) { draw(clock); },
    locate(item) { return world ? locate(item) : null; },
    screen(item) { const p = pickable.find((x) => x.type === item.type && x.id === item.id && x.crew === item.crew); return p && p.screen; },
    fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else if (container.requestFullscreen) container.requestFullscreen(); },
    destroy() { running = false; cancelAnimationFrame(frame); observer.disconnect(); if (gl) { const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext(); } },
  };
}
