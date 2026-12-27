/* Flat Natural Earth map for Capital Quest locate modes.
   Uses the same CQW1 borders as globe.js (assets/world.js). */
(function () {
  "use strict";

  const TAP_MOVE = 12;
  const TAP_PX = 18;
  const MIN_SPAN = 0.7;
  const MAX_SPAN = 360;
  const NS = "http://www.w3.org/2000/svg";

  function stub() {
    window.CQFlatMap = {
      ready: function () { return false; },
      has: function () { return false; },
      meta: function () { return null; },
      hit: function () { return null; },
      mount: function () { return null; },
    };
  }

  if (!window.CQ_WORLD_B64) { stub(); return; }

  let decoded;
  try { decoded = decodeWorld(window.CQ_WORLD_B64); }
  catch (err) { stub(); return; }

  const features = decoded.list;
  const byCode = decoded.map;
  const coded = features.filter(function (f) { return f.code; });

  function decodeWorld(b64) {
    const raw = Uint8Array.from(atob(b64), function (ch) { return ch.charCodeAt(0); });
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    if (String.fromCharCode(raw[0], raw[1], raw[2], raw[3]) !== "CQW1") throw new Error("bad map");
    let o = 4;
    const count = view.getUint16(o, true); o += 2;
    const list = [];
    const map = new Map();
    for (let f = 0; f < count; f++) {
      const len = view.getUint8(o); o += 1;
      let code = "";
      for (let i = 0; i < len; i++) code += String.fromCharCode(raw[o++]);
      const precise = (view.getUint8(o) & 1) === 1; o += 1;
      const originLng = view.getInt16(o, true) / 100; o += 2;
      const originLat = view.getInt16(o, true) / 100; o += 2;
      const vc = view.getUint16(o, true); o += 2;
      const coords = new Int16Array(vc * 2);
      for (let i = 0; i < coords.length; i++) { coords[i] = view.getInt16(o, true); o += 2; }
      const ic = view.getUint32(o, true); o += 4;
      o += ic * 2;
      const rc = view.getUint16(o, true); o += 2;
      const rings = new Array(rc);
      for (let i = 0; i < rc; i++) {
        const start = view.getUint16(o, true); o += 2;
        const n = view.getUint16(o, true); o += 2;
        rings[i] = { start: start, count: n };
      }
      const pc = view.getUint16(o, true); o += 2;
      const polys = new Array(pc);
      for (let i = 0; i < pc; i++) {
        const ringStart = view.getUint16(o, true); o += 2;
        const ringCount = view.getUint16(o, true); o += 2;
        polys[i] = { ringStart: ringStart, ringCount: ringCount };
      }
      const ll = new Float32Array(vc * 2);
      for (let i = 0; i < vc; i++) {
        const x = coords[i * 2], y = coords[i * 2 + 1];
        ll[i * 2] = precise ? originLng + x / 1000 : x / 100;
        ll[i * 2 + 1] = precise ? originLat + y / 1000 : y / 100;
      }
      let main = null;
      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
      for (let p = 0; p < polys.length; p++) {
        const poly = polys[p];
        const ring = rings[poly.ringStart];
        let cx = 0, cy = 0, area = 0;
        const n = ring.count;
        let rMinX = Infinity, rMinY = Infinity, rMaxX = -Infinity, rMaxY = -Infinity;
        for (let i = 0; i < n; i++) {
          const ax = ll[(ring.start + i) * 2], ay = ll[(ring.start + i) * 2 + 1];
          const b = ring.start + ((i + 1) % n);
          const bx = ll[b * 2], by = ll[b * 2 + 1];
          cx += ax; cy += ay;
          area += ax * by - bx * ay;
          if (ax < rMinX) rMinX = ax; if (ax > rMaxX) rMaxX = ax;
          if (ay < rMinY) rMinY = ay; if (ay > rMaxY) rMaxY = ay;
        }
        poly.outerStart = ring.start;
        poly.outerCount = n;
        poly.centroidLng = cx / n;
        poly.centroidLat = cy / n;
        poly.area = Math.abs(area / 2);
        poly.minLng = rMinX; poly.maxLng = rMaxX;
        poly.minLat = rMinY; poly.maxLat = rMaxY;
        poly.span = Math.max(rMaxX - rMinX, rMaxY - rMinY);
        if (!main || poly.area > main.area) main = poly;
        if (rMinX < minLng) minLng = rMinX; if (rMaxX > maxLng) maxLng = rMaxX;
        if (rMinY < minLat) minLat = rMinY; if (rMaxY > maxLat) maxLat = rMaxY;
      }
      const feat = {
        code: code,
        ll: ll,
        rings: rings,
        polys: polys,
        main: main,
        area: main ? main.area : 0,
        span: main ? main.span : 0,
        centroidLng: main ? main.centroidLng : 0,
        centroidLat: main ? main.centroidLat : 0,
        minLng: minLng, maxLng: maxLng, minLat: minLat, maxLat: maxLat,
      };
      list.push(feat);
      if (code) map.set(code, feat);
    }
    if (o !== raw.length) throw new Error("truncated map");
    return { list: list, map: map };
  }

  function cutBoundary(a, b) {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const k = Math.ceil((lo - 180) / 360);
    const boundary = 180 + 360 * k;
    if (boundary > lo + 1e-6 && boundary < hi - 1e-6) return boundary;
    return null;
  }

  function snapEdge(boundary, side) {
    let x = boundary + side * 0.001;
    while (x <= -180) x += 360;
    while (x > 180) x -= 360;
    return x >= 0 ? 180 : -180;
  }

  function snapInside(lng) {
    let x = lng;
    while (x <= -180) x += 360;
    while (x > 180) x -= 360;
    return x;
  }

  function ringPoints(feat, ring) {
    const pts = new Array(ring.count);
    for (let i = 0; i < ring.count; i++) {
      const j = ring.start + i;
      pts[i] = [feat.ll[j * 2], feat.ll[j * 2 + 1]];
    }
    return pts;
  }

  function seamLng(lng) {
    return Math.abs(Math.abs(lng % 360) - 180) < 1e-3;
  }

  function forPieces(pts, fn) {
    const n = pts.length;
    if (n < 3) return;
    const cont = new Array(n + 1);
    const lat = new Array(n + 1);
    cont[0] = pts[0][0];
    lat[0] = pts[0][1];
    for (let i = 1; i <= n; i++) {
      const p = pts[i % n];
      let lng = p[0];
      while (lng - cont[i - 1] > 180) lng -= 360;
      while (cont[i - 1] - lng > 180) lng += 360;
      cont[i] = lng;
      lat[i] = p[1];
    }
    function sideOf(lng) {
      if (seamLng(lng)) return 0;
      return snapInside(lng) >= 0 ? 1 : -1;
    }
    function nonSeamSide(index, dir) {
      for (let k = 1; k < n; k++) {
        const j = ((index + dir * k) % n + n) % n;
        const s = sideOf(cont[j]);
        if (s) return s;
      }
      return 1;
    }
    const cutV = new Array(n).fill(false);
    for (let i = 0; i < n; i++) {
      if (!seamLng(cont[i])) continue;
      if (nonSeamSide(i, -1) !== nonSeamSide(i, 1)) cutV[i] = true;
    }
    function strictCut(i) {
      const a = cont[i], b = cont[i + 1];
      const boundary = cutBoundary(a, b);
      if (boundary == null || Math.abs(boundary - a) <= 1e-4 || Math.abs(boundary - b) <= 1e-4) return null;
      const t = (boundary - a) / (b - a);
      const east = b > a;
      return {
        outLng: snapEdge(boundary, east ? -1 : 1),
        inLng: snapEdge(boundary, east ? 1 : -1),
        lat: lat[i] + (lat[i + 1] - lat[i]) * t,
      };
    }
    function dispVertex(i, hint) {
      if (seamLng(cont[i])) {
        const s = nonSeamSide(i % n, -1) || hint || 1;
        return s > 0 ? 180 : -180;
      }
      return snapInside(cont[i]);
    }
    let any = cutV.some(Boolean);
    if (!any) {
      for (let i = 0; i < n; i++) if (strictCut(i)) { any = true; break; }
    }
    if (!any) {
      const piece = new Array(n + 1);
      for (let i = 0; i < n; i++) piece[i] = [dispVertex(i, 1), lat[i]];
      piece[n] = piece[0];
      fn(piece);
      return;
    }
    let startSeg = 0;
    for (let i = 0; i < n; i++) {
      if (strictCut(i) || cutV[(i + 1) % n]) { startSeg = i; break; }
    }
    let piece = [];
    function flush() {
      if (piece.length > 1) fn(piece);
      piece = [];
    }
    function add(x, y) { piece.push([x, y]); }
    for (let k = 0; k < n; k++) {
      const i = (startSeg + k) % n;
      const sc = strictCut(i);
      const vNext = (i + 1) % n;
      if (k === 0) {
        if (sc) add(sc.inLng, sc.lat);
        else add(sideOf(cont[i]) > 0 ? -180 : 180, lat[vNext]);
        if (!cutV[vNext]) add(dispVertex(vNext, piece[0][0]), lat[vNext]);
        continue;
      }
      if (sc) {
        add(sc.outLng, sc.lat);
        flush();
        add(sc.inLng, sc.lat);
        if (!cutV[vNext]) add(dispVertex(vNext, sc.inLng), lat[vNext]);
        continue;
      }
      if (cutV[vNext]) {
        const came = sideOf(cont[i]) || (piece.length && piece[piece.length - 1][0] >= 0 ? 1 : -1);
        add(came > 0 ? 180 : -180, lat[vNext]);
        flush();
        add(came > 0 ? -180 : 180, lat[vNext]);
        continue;
      }
      add(dispVertex(vNext, piece.length ? piece[piece.length - 1][0] : 1), lat[vNext]);
    }
    const sc0 = strictCut(startSeg);
    if (sc0) add(sc0.outLng, sc0.lat);
    else {
      const vNext = (startSeg + 1) % n;
      const came = sideOf(cont[startSeg]) || 1;
      add(came > 0 ? 180 : -180, lat[vNext]);
    }
    flush();
  }

  function fmt(n) { return Math.round(n * 100) / 100; }

  function pathOf(feat) {
    let d = "";
    for (let p = 0; p < feat.polys.length; p++) {
      const poly = feat.polys[p];
      for (let r = 0; r < poly.ringCount; r++) {
        const pts = ringPoints(feat, feat.rings[poly.ringStart + r]);
        forPieces(pts, function (piece) {
          d += "M" + fmt(piece[0][0] + 180) + " " + fmt(90 - piece[0][1]);
          for (let i = 1; i < piece.length; i++) {
            d += "L" + fmt(piece[i][0] + 180) + " " + fmt(90 - piece[i][1]);
          }
          d += "Z";
        });
      }
    }
    return d;
  }

  function shiftLng(lng, feat, start, count) {
    let minL = Infinity, maxL = -Infinity;
    for (let i = 0; i < count; i++) {
      const x = feat.ll[(start + i) * 2];
      if (x < minL) minL = x;
      if (x > maxL) maxL = x;
    }
    const mid = (minL + maxL) / 2;
    let x = lng;
    while (x < mid - 180) x += 360;
    while (x > mid + 180) x -= 360;
    return x;
  }

  function ringHas(feat, start, count, lng, lat) {
    const x = shiftLng(lng, feat, start, count);
    let inside = false;
    for (let i = 0, j = count - 1; i < count; j = i++) {
      const yi = feat.ll[(start + i) * 2 + 1], yj = feat.ll[(start + j) * 2 + 1];
      const xi = feat.ll[(start + i) * 2], xj = feat.ll[(start + j) * 2];
      const hit = (yi > lat) !== (yj > lat) && x < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi;
      if (hit) inside = !inside;
    }
    return inside;
  }

  function polyHas(feat, poly, lng, lat) {
    if (!ringHas(feat, poly.outerStart, poly.outerCount, lng, lat)) return false;
    for (let h = 1; h < poly.ringCount; h++) {
      const ring = feat.rings[poly.ringStart + h];
      if (ringHas(feat, ring.start, ring.count, lng, lat)) return false;
    }
    return true;
  }

  function featHas(feat, lng, lat) {
    for (let i = 0; i < feat.polys.length; i++) {
      if (polyHas(feat, feat.polys[i], lng, lat)) return true;
    }
    return false;
  }

  function wrapDelta(lng, origin) {
    let x = lng;
    while (x - origin > 180) x -= 360;
    while (origin - x > 180) x += 360;
    return x;
  }

  function minDistDeg(feat, lng, lat) {
    let best = Infinity;
    const cos = Math.cos(lat * Math.PI / 180);
    for (let p = 0; p < feat.polys.length; p++) {
      const poly = feat.polys[p];
      const start = poly.outerStart, n = poly.outerCount;
      const x0 = shiftLng(lng, feat, start, n);
      for (let i = 0; i < n; i++) {
        const ax = feat.ll[(start + i) * 2], ay = feat.ll[(start + i) * 2 + 1];
        const b = start + ((i + 1) % n);
        const bx = feat.ll[b * 2], by = feat.ll[b * 2 + 1];
        const px = x0 * cos, py = lat;
        const x1 = ax * cos, y1 = ay, x2 = bx * cos, y2 = by;
        const dx = x2 - x1, dy = y2 - y1;
        const len2 = dx * dx + dy * dy || 1e-12;
        let t = ((px - x1) * dx + (py - y1) * dy) / len2;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const d = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
        if (d < best) best = d;
      }
    }
    return best;
  }

  function hitLngLat(lng, lat) {
    let best = null;
    for (let i = 0; i < coded.length; i++) {
      const feat = coded[i];
      if (!featHas(feat, lng, lat)) continue;
      if (!best || feat.area < best.area) best = feat;
    }
    return best ? best.code : null;
  }

  function interiorPoint(feat) {
    if (featHas(feat, feat.centroidLng, feat.centroidLat)) {
      return { lng: feat.centroidLng, lat: feat.centroidLat };
    }
    const poly = feat.main || feat.polys[0];
    if (poly) {
      const steps = 14;
      for (let iy = 1; iy < steps; iy++) {
        for (let ix = 1; ix < steps; ix++) {
          const lng = poly.minLng + (poly.maxLng - poly.minLng) * ix / steps;
          const lat = poly.minLat + (poly.maxLat - poly.minLat) * iy / steps;
          if (featHas(feat, lng, lat)) return { lng: lng, lat: lat };
        }
      }
    }
    for (let p = 0; p < feat.polys.length; p++) {
      const ring = feat.polys[p];
      const s = ring.outerStart;
      const lng = feat.ll[s * 2], lat = feat.ll[s * 2 + 1];
      if (featHas(feat, lng, lat)) return { lng: lng, lat: lat };
    }
    return { lng: feat.centroidLng, lat: feat.centroidLat };
  }

  function metaOf(code) {
    const feat = byCode.get(code);
    if (!feat) return null;
    const pt = interiorPoint(feat);
    return {
      code: feat.code,
      area: feat.area,
      span: feat.span,
      lng: pt.lng,
      lat: pt.lat,
      tiny: feat.span < 1.2,
      small: feat.span < 3,
    };
  }

  const pathCache = new Map();
  function cachedPath(feat) {
    let d = pathCache.get(feat);
    if (!d) { d = pathOf(feat); pathCache.set(feat, d); }
    return d;
  }

  function cssOf(hex, fallback) {
    return hex || fallback;
  }

  function hexLum(hex) {
    const n = parseInt(String(hex || "").replace("#", "").slice(0, 6), 16);
    if (!Number.isFinite(n)) return 0.5;
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  function mixHex(a, b, t) {
    function parts(hex, fallback) {
      const n = parseInt(String(hex || fallback).replace("#", "").slice(0, 6), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    const pa = parts(a, "808080"), pb = parts(b, "ffffff");
    const m = (i) => Math.round(pa[i] + (pb[i] - pa[i]) * t);
    return "#" + ((1 << 24) + (m(0) << 16) + (m(1) << 8) + m(2)).toString(16).slice(1);
  }

  function mount(el, options) {
    if (!el) return null;
    options = options || {};
    el.innerHTML = "";
    el.classList.add("cq-flatmap");
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 360 180");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", options.label || "World map");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const ocean = document.createElementNS(NS, "rect");
    ocean.setAttribute("x", "-20");
    ocean.setAttribute("y", "-20");
    ocean.setAttribute("width", "400");
    ocean.setAttribute("height", "220");
    ocean.setAttribute("class", "cq-ocean");
    const grid = document.createElementNS(NS, "g");
    grid.setAttribute("class", "cq-grid");
    grid.setAttribute("stroke-width", "1");
    grid.style.vectorEffect = "non-scaling-stroke";
    for (let lng = -150; lng <= 150; lng += 30) {
      const line = document.createElementNS(NS, "line");
      line.setAttribute("x1", String(lng + 180));
      line.setAttribute("x2", String(lng + 180));
      line.setAttribute("y1", "10");
      line.setAttribute("y2", "170");
      line.style.vectorEffect = "non-scaling-stroke";
      grid.appendChild(line);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const line = document.createElementNS(NS, "line");
      line.setAttribute("x1", "0");
      line.setAttribute("x2", "360");
      line.setAttribute("y1", String(90 - lat));
      line.setAttribute("y2", String(90 - lat));
      line.style.vectorEffect = "non-scaling-stroke";
      grid.appendChild(line);
    }
    const lands = document.createElementNS(NS, "g");
    lands.setAttribute("class", "cq-lands");
    const ordered = coded.slice().sort(function (a, b) { return b.area - a.area; });
    const paths = new Map();
    for (let i = 0; i < ordered.length; i++) {
      const feat = ordered[i];
      const node = document.createElementNS(NS, "path");
      node.setAttribute("d", cachedPath(feat));
      node.setAttribute("data-code", feat.code);
      node.setAttribute("class", "cq-land");
      lands.appendChild(node);
      paths.set(feat.code, node);
    }
    const marks = document.createElementNS(NS, "g");
    marks.setAttribute("class", "cq-marks");
    svg.append(ocean, grid, lands, marks);
    const tools = document.createElement("div");
    tools.className = "cq-map-tools";
    tools.innerHTML = '<button type="button" class="cq-map-btn" data-act="in" aria-label="Zoom in">+</button>' +
      '<button type="button" class="cq-map-btn" data-act="out" aria-label="Zoom out">−</button>' +
      '<button type="button" class="cq-map-btn cq-map-world" data-act="world" aria-label="Show the whole world">World</button>';
    el.append(svg, tools);

    const pal = {
      bg: "#cfe8ea",
      grid: "#9cc4c8",
      land: "#7d9aa0",
      ink: "#102830",
      region: "#4d6f76",
      pin: "#e35d2a",
      ring: "#ffc857",
      ok: "#1b9c74",
      bad: "#ff6b6b",
    };

    const reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const view = { x: 0, y: 0, w: 360, h: 180 };
    let regionCodes = new Set();
    let highlight = "";
    let extra = {};
    let markKind = "none";
    let interactive = false;
    let onTap = null;
    let dragging = false;
    let didPan = false;
    let pointerId = null;
    let lastX = 0, lastY = 0, downX = 0, downY = 0;
    const pointers = new Map();
    let pinch = null;

    function aspect() {
      const r = el.getBoundingClientRect();
      return Math.max(0.7, (r.width || 2) / (r.height || 1));
    }

    function applyView() {
      const a = aspect();
      view.h = view.w / a;
      if (view.w > MAX_SPAN) view.w = MAX_SPAN;
      if (view.w < MIN_SPAN) view.w = MIN_SPAN;
      view.h = view.w / a;
      const maxX = 360 - view.w;
      const maxY = 180 - view.h;
      if (maxX >= 0) view.x = Math.min(Math.max(0, view.x), maxX);
      else view.x = maxX / 2;
      if (maxY >= 0) view.y = Math.min(Math.max(0, view.y), maxY);
      else view.y = maxY / 2;
      svg.setAttribute("viewBox", view.x + " " + view.y + " " + view.w + " " + view.h);
      paintMarks();
    }

    function clientToSvg(clientX, clientY) {
      const r = svg.getBoundingClientRect();
      const nx = (clientX - r.left) / (r.width || 1);
      const ny = (clientY - r.top) / (r.height || 1);
      return { x: view.x + nx * view.w, y: view.y + ny * view.h };
    }

    function clientToLl(clientX, clientY) {
      const p = clientToSvg(clientX, clientY);
      return { lng: p.x - 180, lat: 90 - p.y };
    }

    function pxPerDeg() {
      const r = svg.getBoundingClientRect();
      return { x: (r.width || 1) / view.w, y: (r.height || 1) / view.h };
    }

    function setPalette(next) {
      if (!next) return;
      pal.bg = cssOf(next.bg, pal.bg);
      pal.grid = cssOf(next.grid, pal.grid);
      pal.pin = cssOf(next.pin, pal.pin);
      pal.ring = cssOf(next.ring, pal.ring);
      const oceanLight = hexLum(pal.bg) > 0.45;
      pal.land = oceanLight
        ? mixHex(cssOf(next.other, "#5a7c82"), "#e4f4f4", 0.42)
        : mixHex(cssOf(next.other, "#3d5a66"), "#d7ece8", 0.38);
      pal.region = oceanLight
        ? mixHex(cssOf(next.same, "#0b3d4a"), "#d4efe8", 0.48)
        : mixHex(cssOf(next.same, "#5ad4ff"), "#f4fffb", 0.22);
      pal.ink = oceanLight ? "#1a3942" : "#f4fff8";
      ocean.setAttribute("fill", pal.bg);
      grid.setAttribute("stroke", pal.grid);
      el.style.background = next.wrap || pal.bg;
      paintLands();
    }

    function paintLands() {
      for (let i = 0; i < ordered.length; i++) {
        const feat = ordered[i];
        const node = paths.get(feat.code);
        if (!node) continue;
        let fill = pal.land;
        let cls = "cq-land";
        if (regionCodes.size && regionCodes.has(feat.code)) {
          fill = pal.region;
          cls += " cq-region";
        }
        if (feat.code === highlight) {
          fill = pal.pin;
          cls += " cq-hl";
        }
        if (extra[feat.code] === "ok") {
          fill = pal.ok;
          cls += " cq-ok";
        } else if (extra[feat.code] === "bad") {
          fill = pal.bad;
          cls += " cq-bad";
        }
        node.setAttribute("class", cls);
        node.setAttribute("fill", fill);
        node.setAttribute("stroke", feat.code === highlight || extra[feat.code] ? pal.ring : pal.ink);
        node.setAttribute("stroke-width", feat.code === highlight || extra[feat.code] ? "2.4" : "1.15");
        node.style.vectorEffect = "non-scaling-stroke";
      }
    }

    function screenSpan(feat) {
      const px = pxPerDeg();
      return Math.max(feat.span * px.x, feat.span * px.y);
    }

    function degFromPx(px) {
      const box = el.getBoundingClientRect();
      return Math.max(view.w, view.h) / Math.max(box.width || 1, 1) * px;
    }

    function svgCircle(cx, cy, r, attrs) {
      const n = document.createElementNS(NS, "circle");
      n.setAttribute("cx", String(cx));
      n.setAttribute("cy", String(cy));
      n.setAttribute("r", String(r));
      Object.keys(attrs || {}).forEach(function (k) {
        n.setAttribute(k, attrs[k]);
      });
      return n;
    }

    function paintMarks() {
      while (marks.firstChild) marks.removeChild(marks.firstChild);
      for (let i = 0; i < coded.length; i++) {
        const feat = coded[i];
        const tiny = feat.span < 1.2;
        const tagged = extra[feat.code];
        const isTarget = feat.code === highlight || tagged === "ok" || tagged === "bad";
        const showTarget = isTarget && tiny;
        const showHint = markKind === "hints" && tiny && !isTarget && view.w <= 16;
        if (!showTarget && !showHint) continue;
        const pt = interiorPoint(feat);
        const x = pt.lng + 180;
        const y = 90 - pt.lat;
        if (x < view.x - 3 || x > view.x + view.w + 3 || y < view.y - 3 || y > view.y + view.h + 3) continue;
        if (showHint) {
          const r = degFromPx(4.5);
          const dot = svgCircle(x, y, r, {
            fill: pal.ink,
            stroke: "#fffdf8",
            "stroke-width": String(Math.max(r * 0.28, degFromPx(1))),
            class: "cq-mark cq-mark-hint",
            "data-code": feat.code,
            opacity: "0.7",
          });
          marks.appendChild(dot);
          continue;
        }
        const r = degFromPx(12);
        const halo = svgCircle(x, y, r * 2.2, {
          fill: tagged === "ok" ? pal.ok : tagged === "bad" ? pal.bad : pal.pin,
          opacity: "0.22",
          class: "cq-mark-halo",
          "data-code": feat.code,
        });
        const ring = svgCircle(x, y, r * 1.7, {
          fill: "none",
          stroke: tagged === "ok" ? pal.ok : tagged === "bad" ? pal.bad : pal.ring,
          "stroke-width": String(degFromPx(3)),
          class: "cq-mark-ring on",
        });
        ring.style.vectorEffect = "non-scaling-stroke";
        if (!reduceMotion && !tagged) {
          const a1 = document.createElementNS(NS, "animate");
          a1.setAttribute("attributeName", "r");
          a1.setAttribute("values", (r * 1.35) + ";" + (r * 2.35) + ";" + (r * 1.35));
          a1.setAttribute("dur", "1.6s");
          a1.setAttribute("repeatCount", "indefinite");
          const a2 = document.createElementNS(NS, "animate");
          a2.setAttribute("attributeName", "opacity");
          a2.setAttribute("values", "1;0.2;1");
          a2.setAttribute("dur", "1.6s");
          a2.setAttribute("repeatCount", "indefinite");
          ring.append(a1, a2);
        }
        const dot = svgCircle(x, y, r, {
          fill: tagged === "ok" ? pal.ok : tagged === "bad" ? pal.bad : pal.pin,
          stroke: "#fffdf8",
          "stroke-width": String(degFromPx(2.2)),
          class: "cq-mark cq-mark-target",
          "data-code": feat.code,
        });
        marks.append(halo, ring, dot);
        if (markKind === "target" && !tagged) {
          const label = document.createElementNS(NS, "text");
          label.setAttribute("x", String(x));
          label.setAttribute("y", String(y + r * 2.55));
          label.setAttribute("text-anchor", "middle");
          label.setAttribute("fill", pal.ink);
          label.setAttribute("stroke", "#fffdf8");
          label.setAttribute("stroke-width", String(degFromPx(3)));
          label.setAttribute("paint-order", "stroke");
          label.setAttribute("font-size", String(degFromPx(14)));
          label.setAttribute("font-family", "Nunito, sans-serif");
          label.setAttribute("font-weight", "800");
          label.setAttribute("class", "cq-mark-label");
          label.textContent = "this one";
          marks.appendChild(label);
        }
      }
    }

    function pickAt(clientX, clientY) {
      const ll = clientToLl(clientX, clientY);
      const pip = hitLngLat(ll.lng, ll.lat);
      const zoomed = view.w <= 42;
      const px = pxPerDeg();
      const tapPx = view.w <= 14 ? 28 : TAP_PX;
      if (pip) {
        const pipFeat = byCode.get(pip);
        if (!zoomed || !pipFeat) return pip;
        let tinyHit = null;
        for (let i = 0; i < coded.length; i++) {
          const feat = coded[i];
          if (!feat.span || feat.span >= 1.2) continue;
          if (feat.area >= pipFeat.area) continue;
          if (!featHas(pipFeat, feat.centroidLng, feat.centroidLat) && minDistDeg(pipFeat, feat.centroidLng, feat.centroidLat) > 0.35) continue;
          const dx = (wrapDelta(feat.centroidLng, ll.lng) - ll.lng) * px.x;
          const dy = (feat.centroidLat - ll.lat) * px.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= tapPx && (!tinyHit || dist < tinyHit.dist)) tinyHit = { code: feat.code, dist: dist };
        }
        return tinyHit ? tinyHit.code : pip;
      }
      if (!zoomed) return null;
      let best = null;
      for (let i = 0; i < coded.length; i++) {
        const feat = coded[i];
        if (feat.span >= 1.2 && screenSpan(feat) >= tapPx * 2) continue;
        const dDeg = minDistDeg(feat, ll.lng, ll.lat);
        const dPx = dDeg * Math.max(px.x, px.y);
        if (dPx > tapPx) continue;
        if (!best || dPx < best.dPx || (Math.abs(dPx - best.dPx) < 0.5 && feat.area < best.area)) {
          best = { code: feat.code, dPx: dPx, area: feat.area };
        }
      }
      return best ? best.code : null;
    }

    function panBy(dx, dy) {
      const r = svg.getBoundingClientRect();
      view.x -= dx / (r.width || 1) * view.w;
      view.y -= dy / (r.height || 1) * view.h;
      applyView();
    }

    function zoomAt(clientX, clientY, factor) {
      const before = clientToSvg(clientX, clientY);
      const next = Math.min(MAX_SPAN, Math.max(MIN_SPAN, view.w * factor));
      if (next === view.w) return;
      const scale = next / view.w;
      view.w = next;
      view.h = view.w / aspect();
      view.x = before.x - (before.x - view.x) * scale;
      view.y = before.y - (before.y - view.y) * scale;
      applyView();
    }

    function onDown(e) {
      if (e.button != null && e.button !== 0 && e.pointerType !== "touch") return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) };
        dragging = false;
        return;
      }
      if (pointerId != null) return;
      pointerId = e.pointerId;
      dragging = true;
      didPan = false;
      lastX = downX = e.clientX;
      lastY = downY = e.clientY;
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* already captured */ }
    }

    function onMove(e) {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size >= 2) {
        const pts = Array.from(pointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (pinch.dist > 8 && dist > 8) {
          const midX = (pts[0].x + pts[1].x) / 2;
          const midY = (pts[0].y + pts[1].y) / 2;
          zoomAt(midX, midY, pinch.dist / dist);
          pinch.dist = dist;
          didPan = true;
        }
        if (e.cancelable) e.preventDefault();
        return;
      }
      if (!dragging || e.pointerId !== pointerId) return;
      const dx = e.clientX - lastX, dy = e.clientY - lastY;
      if (!didPan && Math.hypot(e.clientX - downX, e.clientY - downY) >= TAP_MOVE) didPan = true;
      if (didPan) {
        panBy(dx, dy);
        if (e.cancelable) e.preventDefault();
      }
      lastX = e.clientX;
      lastY = e.clientY;
    }

    function onUp(e) {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (e.pointerId !== pointerId) return;
      const wasPan = didPan;
      dragging = false;
      pointerId = null;
      didPan = false;
      if (wasPan) return;
      if (!interactive) return;
      const code = pickAt(e.clientX, e.clientY);
      if (onTap) onTap(code, clientToLl(e.clientX, e.clientY));
    }

    function onWheel(e) {
      if (!e.deltaY) return;
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, e.deltaY > 0 ? 1.18 : 1 / 1.18);
    }

    function fitBox(minX, maxX, minY, maxY, pad) {
      pad = pad == null ? 1.28 : pad;
      let w = (maxX - minX) * pad;
      let h = (maxY - minY) * pad;
      const a = aspect();
      if (w / h < a) w = h * a;
      else h = w / a;
      w = Math.min(MAX_SPAN, Math.max(MIN_SPAN, w));
      h = w / a;
      view.w = w;
      view.h = h;
      view.x = (minX + maxX) / 2 - w / 2;
      view.y = (minY + maxY) / 2 - h / 2;
      applyView();
    }

    function boxForFeat(feat, useMain) {
      const poly = useMain && feat.main ? feat.main : null;
      if (poly && poly.span < 80) {
        return {
          minX: poly.minLng + 180,
          maxX: poly.maxLng + 180,
          minY: 90 - poly.maxLat,
          maxY: 90 - poly.minLat,
        };
      }
      return {
        minX: feat.centroidLng + 180 - Math.max(feat.span, 2) / 2,
        maxX: feat.centroidLng + 180 + Math.max(feat.span, 2) / 2,
        minY: 90 - feat.centroidLat - Math.max(feat.span, 2) / 2,
        maxY: 90 - feat.centroidLat + Math.max(feat.span, 2) / 2,
      };
    }

    function fitCodes(codes, opts) {
      opts = opts || {};
      const pad = opts.pad == null ? 1.28 : opts.pad;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      (codes || []).forEach(function (code) {
        const feat = byCode.get(code);
        if (!feat) return;
        const box = boxForFeat(feat, true);
        if (box.minX < minX) minX = box.minX;
        if (box.maxX > maxX) maxX = box.maxX;
        if (box.minY < minY) minY = box.minY;
        if (box.maxY > maxY) maxY = box.maxY;
      });
      if (!Number.isFinite(minX)) { view.x = 0; view.w = 360; applyView(); return; }
      if (opts.minSpan) {
        const midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
        const span = Math.max(maxX - minX, maxY - minY, opts.minSpan);
        minX = midX - span / 2; maxX = midX + span / 2;
        minY = midY - span / 2; maxY = midY + span / 2;
      }
      if (opts.maxSpan) {
        const midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
        const span = Math.min(Math.max(maxX - minX, maxY - minY), opts.maxSpan);
        minX = midX - span / 2; maxX = midX + span / 2;
        minY = midY - span / 2; maxY = midY + span / 2;
      }
      fitBox(minX, maxX, minY, maxY, pad);
    }

    function world() {
      view.x = 0; view.y = 0; view.w = 360;
      applyView();
    }

    function fitAround(code, spanDeg) {
      const feat = byCode.get(code);
      if (!feat) { world(); return; }
      const pt = interiorPoint(feat);
      const x = pt.lng + 180;
      const y = 90 - pt.lat;
      const span = Math.max(MIN_SPAN, Number(spanDeg) || 6);
      fitBox(x - span / 2, x + span / 2, y - span / 2, y + span / 2, 1);
    }

    tools.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.getAttribute("data-act");
      const r = svg.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (act === "in") zoomAt(cx, cy, 1 / 1.35);
      else if (act === "out") zoomAt(cx, cy, 1.35);
      else world();
    });

    svg.addEventListener("pointerdown", onDown);
    svg.addEventListener("pointermove", onMove, { passive: false });
    svg.addEventListener("pointerup", onUp);
    svg.addEventListener("pointercancel", onUp);
    svg.addEventListener("wheel", onWheel, { passive: false });
    svg.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    let ro = null;
    if (typeof ResizeObserver === "function") {
      ro = new ResizeObserver(function () { applyView(); });
      ro.observe(el);
    } else {
      window.addEventListener("resize", applyView);
    }

    setPalette(options.pal);
    applyView();

    return {
      el: el,
      setPalette: setPalette,
      setRegion: function (codes) {
        regionCodes = new Set(codes || []);
        paintLands();
      },
      setHighlight: function (code, marksMap) {
        highlight = code || "";
        extra = marksMap || {};
        paintLands();
        paintMarks();
      },
      setMarkKind: function (kind) {
        markKind = kind === "target" || kind === "hints" ? kind : "none";
        paintMarks();
      },
      setInteractive: function (on, tap) {
        interactive = !!on;
        onTap = tap || null;
        el.classList.toggle("cq-tap", interactive);
      },
      setLabel: function (text) {
        svg.setAttribute("aria-label", text || "World map");
      },
      fitCodes: fitCodes,
      fitAround: fitAround,
      world: world,
      viewBox: function () { return { x: view.x, y: view.y, w: view.w, h: view.h }; },
      pickAt: pickAt,
      resize: applyView,
      destroy: function () {
        if (ro) ro.disconnect();
        el.innerHTML = "";
      },
    };
  }

  window.CQFlatMap = {
    ready: function () { return true; },
    has: function (code) { return byCode.has(code); },
    meta: function (code) { return metaOf(code); },
    hit: hitLngLat,
    mount: mount,
    codes: function () { return coded.map(function (f) { return f.code; }); },
    pathCount: function () {
      let n = 0;
      for (let i = 0; i < coded.length; i++) {
        if (cachedPath(coded[i])) n++;
      }
      return n;
    },
  };
})();
