/**
 * Build assets/world.js from Natural Earth (world-atlas 2.0.2).
 *
 *   node tools/build-world.mjs
 *   Requires earcut and topojson-client installed under /tmp/ne/node_modules.
 *
 * Downloads countries-50m.json and countries-10m.json into /tmp when missing.
 * 50m outlines are used for large countries. 10m outlines replace them when the
 * country is small enough that a zoomed-in view would otherwise look blobby.
 * Christmas Island and the Cocos (Keeling) Islands are split out of Natural
 * Earth's "Indian Ocean Ter." multipolygon. Vatican's 10m ring is degenerate,
 * so the 50m ring is kept.
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const require = createRequire("/tmp/ne/node_modules/earcut/package.json");
const earcut = require("earcut");
const { feature: topoFeature } = require("topojson-client");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = "/tmp/cq-world-atlas";
const ATLAS = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2";
const ISO_URL = "https://raw.githubusercontent.com/lukes/ISO-3166-Countries-with-Regional-Codes/master/all/all.json";
const RAD = Math.PI / 180;
const MAX_10M_POINTS = 4500;

async function ensure(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error("Download failed " + res.status + " " + url);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log("downloaded", path.basename(dest), buf.length);
}

await ensure(ATLAS + "/countries-50m.json", path.join(cache, "countries-50m.json"));
await ensure(ATLAS + "/countries-10m.json", path.join(cache, "countries-10m.json"));
await ensure(ISO_URL, path.join(cache, "iso.json"));

const isoRows = JSON.parse(fs.readFileSync(path.join(cache, "iso.json"), "utf8"));
const numToA2 = new Map(isoRows.map((row) => [String(Number(row["country-code"])), row["alpha-2"]]));

function loadTopo(file) {
  const topo = JSON.parse(fs.readFileSync(path.join(cache, file), "utf8"));
  return topoFeature(topo, topo.objects.countries).features;
}

function eachPoly(geom, fn) {
  if (!geom) return;
  if (geom.type === "Polygon") fn(geom.coordinates);
  else if (geom.type === "MultiPolygon") geom.coordinates.forEach(fn);
}

function pointCount(geom) {
  let n = 0;
  eachPoly(geom, (poly) => poly.forEach((ring) => { n += ring.length; }));
  return n;
}

function bboxOf(geom) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  eachPoly(geom, (poly) => poly.forEach((ring) => ring.forEach(([x, y]) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  })));
  return { minX, minY, maxX, maxY };
}

function isDegenerate(geom) {
  const b = bboxOf(geom);
  if (!Number.isFinite(b.minX)) return true;
  return (b.maxX - b.minX) < 1e-4 && (b.maxY - b.minY) < 1e-4;
}

function ringCentroid(ring) {
  let x = 0, y = 0;
  const n = Math.max(1, ring.length - (samePoint(ring[0], ring[ring.length - 1]) ? 1 : 0));
  for (let i = 0; i < n; i++) { x += ring[i][0]; y += ring[i][1]; }
  return [x / n, y / n];
}

function samePoint(a, b) {
  return a && b && Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
}

function classify(feat) {
  const name = (feat.properties && feat.properties.name) || "";
  if (name === "Ashmore and Cartier Is.") return { anon: true, name };
  if (name === "Indian Ocean Ter.") return { ocean: true, name };
  if (feat.id == null || feat.id === "") return { anon: true, name };
  const code = numToA2.get(String(Number(feat.id)));
  if (!code) return { anon: true, name };
  return { code, name };
}

function polysFromGeom(geom) {
  const out = [];
  eachPoly(geom, (coords) => out.push(coords.map((ring) => ring.map((p) => [p[0], p[1]]))));
  return out;
}

function splitOcean(feat) {
  const cx = { polys: [] };
  const cc = { polys: [] };
  for (const poly of polysFromGeom(feat.geometry)) {
    const c = ringCentroid(poly[0]);
    (c[0] > 100 ? cx : cc).polys.push(poly);
  }
  return { CX: cx, CC: cc };
}

function unwrapRing(ring) {
  if (!ring.length) return ring;
  const out = [[ring[0][0], ring[0][1]]];
  let prev = ring[0][0];
  for (let i = 1; i < ring.length; i++) {
    let x = ring[i][0];
    const y = ring[i][1];
    while (x - prev > 180) x -= 360;
    while (prev - x > 180) x += 360;
    out.push([x, y]);
    prev = x;
  }
  return out;
}

function shoelace(ring) {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return s / 2;
}

function llVec(lng, lat) {
  const p = lat * RAD;
  const l = lng * RAD;
  const c = Math.cos(p);
  return [c * Math.sin(l), Math.sin(p), c * Math.cos(l)];
}

function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vadd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vcross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function vlen(a) { return Math.hypot(a[0], a[1], a[2]); }

function edgeAngle(a, b) {
  const d = Math.max(-1, Math.min(1, vdot(a, b) / (vlen(a) * vlen(b) || 1)));
  return Math.acos(d);
}

function ringSpan(ring) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of ring) {
    if (p[0] < minX) minX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] > maxY) maxY = p[1];
  }
  return Math.max(maxX - minX, maxY - minY);
}

// Keep error well under a pixel at the zoom that fits this ring on screen.
function simplifyRing(points) {
  if (points.length < 10) return points;
  const eps = Math.max(0.0012, Math.min(0.018, ringSpan(points) * 0.0015));
  const sq = eps * eps;
  const cos = Math.cos((points.reduce((s, p) => s + p[1], 0) / points.length) * RAD);
  function dist2(p, a, b) {
    const ax = a[0] * cos, ay = a[1], bx = b[0] * cos, by = b[1], px = p[0] * cos, py = p[1];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-18;
    let t = ((px - ax) * dx + (py - ay) * dy) / len2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const x = ax + t * dx - px, y = ay + t * dy - py;
    return x * x + y * y;
  }
  function rec(start, end, out) {
    let maxD = -1, idx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = dist2(points[i], points[start], points[end]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (idx !== -1 && maxD > sq) {
      rec(start, idx, out);
      rec(idx, end, out);
    } else out.push(points[start]);
  }
  const out = [];
  rec(0, points.length - 1, out);
  out.push(points[points.length - 1]);
  return out.length >= 3 ? out : points;
}

function preparePolys(rawPolys) {
  const polys = [];
  let dropped = 0;
  for (const coords of rawPolys) {
    const rings = [];
    coords.forEach((ring, idx) => {
      let pts = ring.slice();
      if (pts.length > 1 && samePoint(pts[0], pts[pts.length - 1])) pts.pop();
      if (pts.length < 3) return;
      pts = unwrapRing(pts);
      pts = simplifyRing(pts);
      if (pts.length < 3) return;
      const area = shoelace(pts);
      const wantPos = idx === 0;
      if (wantPos ? area < 0 : area > 0) pts.reverse();
      rings.push(pts);
    });
    if (!rings.length || rings[0].length < 3) continue;
    const flat = [];
    const holes = [];
    rings.forEach((ring, i) => {
      if (i > 0) holes.push(flat.length / 2);
      for (const p of ring) flat.push(p[0], p[1]);
    });
    let indices = earcut(flat, holes, 2);
    if (!indices || indices.length < 3) continue;
    const outward = triangleFacesOut(flat, indices);
    if (!outward) {
      const flipped = [];
      for (let i = 0; i < indices.length; i += 3) flipped.push(indices[i], indices[i + 2], indices[i + 1]);
      indices = flipped;
    }
    const kept = [];
    for (let i = 0; i < indices.length; i += 3) {
      const ia = indices[i], ib = indices[i + 1], ic = indices[i + 2];
      const pa = llVec(flat[ia * 2], flat[ia * 2 + 1]);
      const pb = llVec(flat[ib * 2], flat[ib * 2 + 1]);
      const pc = llVec(flat[ic * 2], flat[ic * 2 + 1]);
      const worst = Math.max(edgeAngle(pa, pb), edgeAngle(pb, pc), edgeAngle(pc, pa));
      if (worst > 0.75) { dropped++; continue; }
      kept.push(ia, ib, ic);
    }
    if (kept.length < 3) continue;
    const outer = rings[0];
    let cx = 0, cy = 0;
    for (const p of outer) { cx += p[0]; cy += p[1]; }
    cx /= outer.length; cy /= outer.length;
    polys.push({
      rings,
      flat,
      indices: kept,
      centroid: [cx, cy],
      area: Math.abs(shoelace(outer)),
    });
  }
  return { polys, dropped };
}

function triangleFacesOut(flat, indices) {
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    const pa = llVec(flat[a * 2], flat[a * 2 + 1]);
    const pb = llVec(flat[b * 2], flat[b * 2 + 1]);
    const pc = llVec(flat[c * 2], flat[c * 2 + 1]);
    const n = vcross(vsub(pb, pa), vsub(pc, pa));
    const mid = vadd(vadd(pa, pb), pc);
    const d = vdot(n, mid);
    if (Math.abs(d) > 1e-14) return d > 0;
  }
  return true;
}

function quantizeFeature(prepared) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const poly of prepared.polys) {
    for (let i = 0; i < poly.flat.length; i += 2) {
      const x = poly.flat[i], y = poly.flat[i + 1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const span = Math.max(maxX - minX, maxY - minY);
  const precise = span < 25 && span > 0;
  const originLng = precise ? Math.round(minX * 100) / 100 : 0;
  const originLat = precise ? Math.round(minY * 100) / 100 : 0;
  const scale = precise ? 1000 : 100;
  const polys = [];
  for (const poly of prepared.polys) {
    const rings = poly.rings.map((ring) => {
      const q = [];
      for (const p of ring) {
        const x = precise ? Math.round((p[0] - originLng) * scale) : Math.round(p[0] * scale);
        const y = precise ? Math.round((p[1] - originLat) * scale) : Math.round(p[1] * scale);
        const prev = q[q.length - 1];
        if (prev && prev[0] === x && prev[1] === y) continue;
        if (x > 32767 || x < -32768 || y > 32767 || y < -32768) {
          throw new Error("coordinate overflow " + x + "," + y + " precise=" + precise);
        }
        q.push([x, y]);
      }
      if (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop();
      return q;
    }).filter((ring, idx) => (idx === 0 ? ring.length >= 3 : ring.length >= 3));
    if (!rings.length || rings[0].length < 3) continue;
    const flat = [];
    const holes = [];
    rings.forEach((ring, i) => {
      if (i > 0) holes.push(flat.length / 2);
      for (const p of ring) flat.push(p[0], p[1]);
    });
    let indices = earcut(flat, holes.length ? holes : null, 2);
    if (!indices || indices.length < 3) continue;
    const kept = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      if (a === b || b === c || a === c) continue;
      kept.push(a, b, c);
    }
    if (kept.length < 3) continue;
    const decode = (ix, iy) => precise
      ? [originLng + ix / scale, originLat + iy / scale]
      : [ix / scale, iy / scale];
    let cx = 0, cy = 0;
    for (const p of rings[0]) {
      const d = decode(p[0], p[1]);
      cx += d[0]; cy += d[1];
    }
    cx /= rings[0].length; cy /= rings[0].length;
    polys.push({ rings, flat, indices: kept, centroid: [cx, cy], area: Math.abs(shoelace(rings[0].map((p) => decode(p[0], p[1])))) });
  }
  return { precise, originLng, originLat, polys };
}

function featureFromRaw(rawPolys) {
  const prepared = preparePolys(rawPolys);
  const quant = quantizeFeature(prepared);
  quant.dropped = prepared.dropped;
  return quant;
}

function chooseGeometry(code, a, b) {
  if (a && isDegenerate(a.geometry)) a = null;
  if (b && isDegenerate(b.geometry)) b = null;
  if (!a) return b;
  if (!b) return a;
  const n10 = pointCount(b.geometry);
  const n50 = pointCount(a.geometry);
  if (n10 > n50 && n10 <= MAX_10M_POINTS) return b;
  return a;
}

const f50 = loadTopo("countries-50m.json");
const f10 = loadTopo("countries-10m.json");

const bucket50 = new Map();
const bucket10 = new Map();
const anon = [];

function absorb(list, bucket, allowAnon) {
  for (const feat of list) {
    const kind = classify(feat);
    if (kind.ocean) {
      const split = splitOcean(feat);
      for (const code of ["CX", "CC"]) {
        if (!split[code].polys.length) continue;
        const prev = bucket.get(code);
        const polys = (prev && prev.polys || []).concat(split[code].polys);
        bucket.set(code, { polys, name: code === "CX" ? "Christmas Island" : "Cocos (Keeling) Islands", ocean: true });
      }
      continue;
    }
    if (kind.anon) {
      if (allowAnon) anon.push(feat);
      continue;
    }
    if (!bucket.has(kind.code)) bucket.set(kind.code, feat);
  }
}

absorb(f50, bucket50, true);
absorb(f10, bucket10, false);

const codes = new Set([...bucket50.keys(), ...bucket10.keys()]);
const features = [];

function rawPolysOf(entry) {
  if (!entry) return null;
  if (entry.polys) return entry.polys;
  return polysFromGeom(entry.geometry);
}

for (const code of [...codes].sort()) {
  const a = bucket50.get(code);
  const b = bucket10.get(code);
  let chosen = null;
  let source = "";
  if (a && a.ocean && b && b.ocean) {
    const n10 = b.polys.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0);
    const n50 = a.polys.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0);
    chosen = n10 > n50 ? b : a;
    source = n10 > n50 ? "10m" : "50m";
  } else if (a && a.ocean) { chosen = a; source = "50m"; }
  else if (b && b.ocean) { chosen = b; source = "10m"; }
  else {
    const geomFeat = chooseGeometry(code, a && a.geometry ? a : null, b && b.geometry ? b : null);
    chosen = geomFeat;
    source = geomFeat === b ? "10m" : "50m";
  }
  const raw = rawPolysOf(chosen);
  const built = featureFromRaw(raw);
  if (!built.polys.length) {
    console.error("EMPTY", code, source);
    continue;
  }
  built.code = code;
  built.source = source;
  features.push(built);
}

for (const feat of anon) {
  const raw = polysFromGeom(feat.geometry);
  const built = featureFromRaw(raw);
  if (!built.polys.length) continue;
  built.code = "";
  built.source = "50m";
  built.name = (feat.properties && feat.properties.name) || "";
  features.push(built);
}

function shiftLng(lng, ring) {
  let minL = Infinity, maxL = -Infinity;
  for (const p of ring) { if (p[0] < minL) minL = p[0]; if (p[0] > maxL) maxL = p[0]; }
  const mid = (minL + maxL) / 2;
  let x = lng;
  while (x < mid - 180) x += 360;
  while (x > mid + 180) x -= 360;
  return x;
}

function ringContains(ring, lng, lat) {
  const x = shiftLng(lng, ring);
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][1], yj = ring[j][1];
    const xi = ring[i][0], xj = ring[j][0];
    const denom = (yj - yi) || 1e-12;
    const hit = (yi > lat) !== (yj > lat) && x < ((xj - xi) * (lat - yi)) / denom + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function decodeRing(feat, ring) {
  return ring.map((p) => feat.precise
    ? [feat.originLng + p[0] / 1000, feat.originLat + p[1] / 1000]
    : [p[0] / 100, p[1] / 100]);
}

function polyContains(feat, poly, lng, lat) {
  const rings = poly.rings.map((ring) => decodeRing(feat, ring));
  if (!ringContains(rings[0], lng, lat)) return false;
  for (let h = 1; h < rings.length; h++) if (ringContains(rings[h], lng, lat)) return false;
  return true;
}

function minDistDeg(feat, lng, lat) {
  let best = Infinity;
  for (const poly of feat.polys) {
    const ring = decodeRing(feat, poly.rings[0]);
    const x0 = shiftLng(lng, ring);
    const cos = Math.cos(lat * RAD);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const px = x0 * cos, py = lat;
      const ax = a[0] * cos, ay = a[1];
      const bx = b[0] * cos, by = b[1];
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy || 1e-12;
      let t = ((px - ax) * dx + (py - ay) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
    }
  }
  return best;
}

function angDist(lat1, lng1, lat2, lng2) {
  const p1 = llVec(lng1, lat1);
  const p2 = llVec(lng2, lat2);
  const d = Math.max(-1, Math.min(1, vdot(p1, p2)));
  return Math.acos(d);
}

function enuOffset(lat0, lng0, lat, lng) {
  const c = llVec(lng0, lat0);
  const p = llVec(lng, lat);
  const up = c;
  let east = vcross([0, 1, 0], up);
  const el = vlen(east);
  if (el < 1e-6) east = [1, 0, 0];
  else east = east.map((v) => v / (el || 1));
  let north = vcross(up, east);
  const nl = vlen(north) || 1;
  north = north.map((v) => v / nl);
  const ang = angDist(lat0, lng0, lat, lng);
  if (ang < 1e-6) return { e: 0, n: 0 };
  const eastComp = vdot(p, east);
  const northComp = vdot(p, north);
  const horiz = Math.hypot(eastComp, northComp) || 1;
  return { e: ang * eastComp / horiz, n: ang * northComp / horiz };
}

function previewFit(feat, lat, lng, aspect) {
  const polys = feat.polys.map((poly) => ({
    centroid: poly.centroid,
    area: poly.area,
    ring: decodeRing(feat, poly.rings[0]),
    contains: polyContains(feat, poly, lng, lat),
  }));
  let primary = polys.find((p) => p.contains) || null;
  if (!primary) {
    let best = Infinity;
    for (const p of polys) {
      const d = angDist(lat, lng, p.centroid[1], p.centroid[0]);
      if (d < best) { best = d; primary = p; }
    }
  }
  const included = [];
  for (const p of polys) {
    const d = angDist(lat, lng, p.centroid[1], p.centroid[0]);
    if (p === primary || d < 26 * RAD || (d < 48 * RAD && p.area >= primary.area * 0.2)) included.push(p);
  }
  let phiV = 0, phiH = 0;
  for (const p of included) {
    for (const v of p.ring) {
      const o = enuOffset(lat, lng, v[1], v[0]);
      phiV = Math.max(phiV, Math.abs(o.n));
      phiH = Math.max(phiH, Math.abs(o.e));
    }
  }
  phiV = Math.min(1.15, Math.max(phiV * 1.16 + 0.012, 0.012));
  phiH = Math.min(1.15, Math.max(phiH * 1.16 + 0.012, 0.012));
  const fovV = 34 * RAD;
  const halfV = fovV / 2;
  const halfH = Math.atan(Math.tan(halfV) * aspect);
  const distFor = (phi, half) => {
    const psi = half * 0.82;
    return Math.cos(phi) + Math.sin(phi) / Math.tan(psi);
  };
  let dist = Math.max(distFor(phiV, halfV), distFor(phiH, halfH));
  dist = Math.max(1.06, Math.min(3.2, dist));
  return { dist, polys: polys.length, included: included.length, phiV, phiH };
}

const dataPath = path.join(root, "data.js");
const caps = JSON.parse(fs.readFileSync(dataPath, "utf8").replace(/^window\.CAPITALS\s*=\s*/, "").replace(/;\s*$/, ""));
const byCode = new Map(features.filter((f) => f.code).map((f) => [f.code, f]));
const missing = [];
const far = [];
for (const c of caps) {
  const feat = byCode.get(c.code);
  if (!feat) { missing.push(c.code + " " + c.name); continue; }
  const inside = feat.polys.some((poly) => polyContains(feat, poly, c.lng, c.lat));
  const dist = inside ? 0 : minDistDeg(feat, c.lng, c.lat);
  if (dist > 12) missing.push(c.code + " " + c.name + " dist " + dist.toFixed(2));
  else far.push({ code: c.code, name: c.name, dist, inside });
}
far.sort((a, b) => b.dist - a.dist);
console.log("features", features.length, "coded", byCode.size, "anon", features.length - byCode.size);
console.log("countries", caps.length, "missing", missing.length);
if (missing.length) console.log(missing.join("\n"));
console.log("farthest pins (deg):");
for (const row of far.slice(0, 18)) {
  console.log("  ", row.code, row.name, row.inside ? "inside" : row.dist.toFixed(2));
}
console.log("zoom preview (desktop aspect 3.3 / mobile 1.86):");
for (const code of ["BR", "FR", "US", "RU", "CA", "CN", "AU", "LU", "SG", "CH", "BE", "MC", "VA", "MV", "NR", "FJ", "JP", "GB", "DE", "ZA"]) {
  const c = caps.find((x) => x.code === code);
  const feat = byCode.get(code);
  if (!c || !feat) { console.log("  missing preview", code); continue; }
  const d = previewFit(feat, c.lat, c.lng, 3.3);
  const m = previewFit(feat, c.lat, c.lng, 1.86);
  console.log("  ", code, feat.source, "polys", d.polys, "fit", d.included, "D", d.dist.toFixed(2), "/", m.dist.toFixed(2));
}

let dropped = 0;
let verts = 0;
let tris = 0;
for (const feat of features) {
  dropped += feat.dropped || 0;
  for (const poly of feat.polys) {
    verts += poly.flat.length / 2;
    tris += poly.indices.length / 3;
  }
}
console.log("verts", verts, "tris", tris, "droppedLongEdges", dropped);

if (missing.length) {
  console.error("Refusing to write world.js — unmatched countries");
  process.exit(1);
}

const parts = [];
function u8(n) { parts.push(Buffer.from([n & 255])); }
function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n, 0);
  parts.push(b);
}
function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n, 0);
  parts.push(b);
}
function i16(n) {
  const b = Buffer.alloc(2);
  b.writeInt16LE(n, 0);
  parts.push(b);
}

parts.push(Buffer.from("CQW1"));
u16(features.length);
for (const feat of features) {
  const code = Buffer.from(feat.code, "utf8");
  if (code.length > 8) throw new Error("code too long " + feat.code);
  u8(code.length);
  if (code.length) parts.push(code);
  u8(feat.precise ? 1 : 0);
  i16(Math.round(feat.originLng * 100));
  i16(Math.round(feat.originLat * 100));
  let vcount = 0;
  let icount = 0;
  const vertChunks = [];
  const indexChunks = [];
  const ringMeta = [];
  const polyMeta = [];
  for (const poly of feat.polys) {
    const base = vcount;
    const ringStart = ringMeta.length;
    for (const ring of poly.rings) {
      ringMeta.push([vcount, ring.length]);
      for (const p of ring) {
        vertChunks.push(p[0], p[1]);
        vcount++;
      }
    }
    for (const idx of poly.indices) indexChunks.push(idx + base);
    icount += poly.indices.length;
    polyMeta.push([ringStart, poly.rings.length]);
  }
  if (vcount > 65535) throw new Error("too many verts " + feat.code + " " + vcount);
  u16(vcount);
  for (let i = 0; i < vertChunks.length; i++) i16(vertChunks[i]);
  u32(icount);
  for (const idx of indexChunks) u16(idx);
  u16(ringMeta.length);
  for (const [start, count] of ringMeta) { u16(start); u16(count); }
  u16(polyMeta.length);
  for (const [start, count] of polyMeta) { u16(start); u16(count); }
}

const bin = Buffer.concat(parts);
const b64 = bin.toString("base64");
const lines = [];
for (let i = 0; i < b64.length; i += 120) lines.push(JSON.stringify(b64.slice(i, i + 120)));
const header = "/* Natural Earth country borders via world-atlas 2.0.2 (public domain). 50m outlines, 10m where a place is small. Generated by tools/build-world.mjs — do not edit. */\n";
const body = "window.CQ_WORLD_B64=[" + lines.join(",\n") + "].join('');\n";
const out = path.join(root, "assets", "world.js");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, header + body);
console.log("wrote", out, "bytes", bin.length, "js", header.length + body.length);

function roundtrip() {
  const raw = Buffer.from(b64, "base64");
  if (!raw.subarray(0, 4).equals(Buffer.from("CQW1"))) throw new Error("magic");
  let o = 4;
  const readU8 = () => raw[o++];
  const readU16 = () => { const n = raw.readUInt16LE(o); o += 2; return n; };
  const readU32 = () => { const n = raw.readUInt32LE(o); o += 4; return n; };
  const readI16 = () => { const n = raw.readInt16LE(o); o += 2; return n; };
  const n = readU16();
  if (n !== features.length) throw new Error("count " + n);
  for (let f = 0; f < n; f++) {
    const len = readU8();
    const code = raw.subarray(o, o + len).toString("utf8"); o += len;
    const precise = readU8() & 1;
    const oLng = readI16() / 100;
    const oLat = readI16() / 100;
    const vc = readU16();
    const coords = new Int16Array(vc * 2);
    for (let i = 0; i < coords.length; i++) coords[i] = readI16();
    const ic = readU32();
    o += ic * 2;
    const rc = readU16();
    o += rc * 4;
    const pc = readU16();
    o += pc * 4;
    if (code !== features[f].code) throw new Error("code mismatch " + code + " vs " + features[f].code);
    if (!!precise !== !!features[f].precise) throw new Error("precision " + code);
    if (Math.abs(oLng - features[f].originLng) > 1e-6) throw new Error("origin " + code);
    const expect = features[f].polys[0].flat[0];
    if (coords[0] !== expect) throw new Error("vert " + code + " " + coords[0] + " vs " + expect);
  }
  if (o !== raw.length) throw new Error("trailing bytes " + (raw.length - o));
  console.log("roundtrip ok", raw.length, "bytes consumed");
}
roundtrip();
