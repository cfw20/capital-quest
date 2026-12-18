/* Interactive Natural Earth globe for Capital Quest.
   Country fills and borders are painted onto one equirectangular canvas
   and wrapped on a sphere, so coastlines stay solid and continuous.
   Loaded as a classic script after vendor/three.min.js and assets/world.js. */
(function () {
  "use strict";

  function stub() {
    window.CQGlobe = {
      show: function () { return false; },
      has: function () { return false; },
      ready: function () { return false; },
      settled: function () { return false; },
      finish: function () {},
      sample: function () { return null; },
      distance: function () { return 0; },
    };
  }
  if (!window.THREE || !window.CQ_WORLD_B64) { stub(); return; }

  const THREE = window.THREE;
  const RAD = Math.PI / 180;
  const FOV = 34;
  const MIN_DIST = 1.34;
  const MAX_DIST = 3.2;
  const PIN_R = 1.006;
  const X_AXIS = new THREE.Vector3(1, 0, 0);
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  const UP = new THREE.Vector3(0, 1, 0);

  const qLat = new THREE.Quaternion();
  const qLng = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const qPitch = new THREE.Quaternion();
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const pinWorld = new THREE.Vector3();

  let failed = false;
  let booted = false;
  let running = false;
  let raf = 0;
  let frames = 0;
  let lastTick = 0;
  let renderer, scene, camera, globe, canvas, wrap;
  let mapMat, atmoMat, pinRoot, haloA, haloB, headMat, stemMat, outlineMat;
  let mapTex, compCanvas, compCtx;
  let mapW = 4096;
  let mapH = 2048;
  let decoded;
  try { decoded = decodeWorld(window.CQ_WORLD_B64); }
  catch (err) { stub(); return; }
  let byCode = decoded.map;
  let features = decoded.list;
  const baseCache = new Map();
  let baseKey = "";
  let anim = null;
  let dragging = false;
  let pointerId = null;
  let lastX = 0, lastY = 0, lastPtr = 0;
  let velX = 0, velY = 0;
  let clock = 0;
  const reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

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
      for (let p = 0; p < polys.length; p++) {
        const poly = polys[p];
        const ring = rings[poly.ringStart];
        let cx = 0, cy = 0, area = 0;
        const n = ring.count;
        for (let i = 0; i < n; i++) {
          const ax = ll[(ring.start + i) * 2], ay = ll[(ring.start + i) * 2 + 1];
          const b = ring.start + ((i + 1) % n);
          const bx = ll[b * 2], by = ll[b * 2 + 1];
          cx += ax; cy += ay;
          area += ax * by - bx * ay;
        }
        poly.outerStart = ring.start;
        poly.outerCount = n;
        poly.centroidLng = cx / n;
        poly.centroidLat = cy / n;
        poly.area = Math.abs(area / 2);
      }
      const feat = { code: code, ll: ll, rings: rings, polys: polys };
      list.push(feat);
      if (code) map.set(code, feat);
    }
    if (o !== raw.length) throw new Error("truncated map");
    return { list: list, map: map };
  }

  function srgbLum(hex) {
    const n = new THREE.Color(hex).getHex();
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  function cssOf(hex) {
    return new THREE.Color(hex).getStyle();
  }

  function mixCss(a, b, t) {
    return new THREE.Color(a).lerp(new THREE.Color(b), t).getStyle();
  }

  function landCss(pal) {
    const oceanL = srgbLum(pal.bg || "#cfe8ea");
    const other = pal.other || "#5a7c82";
    const same = pal.same || "#0b3d4a";
    const otherL = srgbLum(other);
    const sameL = srgbLum(same);
    if (oceanL >= 0.55) {
      if (otherL > 0.28 && otherL < 0.75) return cssOf(other);
      return mixCss(other, "#5d8088", 0.55);
    }
    if (sameL > 0.4 && sameL < 0.92) return mixCss(other, same, 0.72);
    if (otherL > 0.22) return cssOf(other);
    return mixCss(other, "#cfe8e4", 0.5);
  }

  function borderCss(land) {
    return srgbLum(land) > 0.42 ? "#102830" : "#f4fff8";
  }

  function xOf(lng) { return (lng + 180) / 360 * mapW; }
  function yOf(lat) { return (90 - lat) / 180 * mapH; }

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
    // (-180, 180] so the antimeridian is one edge, not a split between -180 and 180.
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

  function traceFeature(ctx, feat, close) {
    for (let p = 0; p < feat.polys.length; p++) {
      const poly = feat.polys[p];
      for (let r = 0; r < poly.ringCount; r++) {
        const pts = ringPoints(feat, feat.rings[poly.ringStart + r]);
        forPieces(pts, function (piece) {
          ctx.moveTo(xOf(piece[0][0]), yOf(piece[0][1]));
          for (let i = 1; i < piece.length; i++) ctx.lineTo(xOf(piece[i][0]), yOf(piece[i][1]));
          if (close) ctx.closePath();
        });
      }
    }
  }

  function fillFeature(ctx, feat) {
    ctx.beginPath();
    traceFeature(ctx, feat, true);
    ctx.fill("evenodd");
  }

  function strokeFeature(ctx, feat) {
    ctx.beginPath();
    traceFeature(ctx, feat, false);
    ctx.stroke();
  }

  function strokeAll(ctx) {
    ctx.beginPath();
    for (let i = 0; i < features.length; i++) traceFeature(ctx, features[i], false);
    ctx.stroke();
  }

  function paintBase(ctx, pal) {
    const land = landCss(pal);
    const ink = borderCss(land);
    ctx.clearRect(0, 0, mapW, mapH);
    ctx.fillStyle = cssOf(pal.bg || "#cfe8ea");
    ctx.fillRect(0, 0, mapW, mapH);
    ctx.strokeStyle = cssOf(pal.grid || "#9cc4c8");
    ctx.lineWidth = Math.max(1.2, mapW / 2200);
    ctx.beginPath();
    for (let lng = -150; lng <= 180; lng += 30) {
      ctx.moveTo(xOf(lng), yOf(-80));
      ctx.lineTo(xOf(lng), yOf(80));
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.moveTo(xOf(-180), yOf(lat));
      ctx.lineTo(xOf(180), yOf(lat));
    }
    ctx.stroke();
    ctx.fillStyle = land;
    for (let i = 0; i < features.length; i++) fillFeature(ctx, features[i]);
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(2.4, mapW / 1500);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.miterLimit = 2;
    strokeAll(ctx);
  }

  function paintHighlight(ctx, feat, pal) {
    const pin = pal.pin || "#e35d2a";
    ctx.fillStyle = cssOf(pin);
    fillFeature(ctx, feat);
    ctx.strokeStyle = srgbLum(pin) > 0.55 ? "#102830" : "#fffdf8";
    ctx.lineWidth = Math.max(5, mapW / 720);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    strokeFeature(ctx, feat);
  }

  function paletteKey(pal) {
    return [pal.bg, pal.grid, pal.same, pal.other, pal.pin, pal.ring, pal.wrap].join("|");
  }

  function compose(pal, feat) {
    const key = paletteKey(pal);
    let base = baseCache.get(key);
    if (!base) {
      base = document.createElement("canvas");
      base.width = mapW;
      base.height = mapH;
      paintBase(base.getContext("2d"), pal);
      baseCache.set(key, base);
    }
    if (baseKey !== key || feat) {
      compCtx.setTransform(1, 0, 0, 1, 0, 0);
      compCtx.clearRect(0, 0, mapW, mapH);
      compCtx.drawImage(base, 0, 0);
      if (feat) paintHighlight(compCtx, feat, pal);
      mapTex.needsUpdate = true;
      baseKey = feat ? key + ":" + (feat.code || "") : key;
    }
  }

  function toVec(lng, lat, target, radius) {
    const p = lat * RAD, l = lng * RAD, c = Math.cos(p);
    target.set(c * Math.sin(l), Math.sin(p), c * Math.cos(l));
    if (radius && radius !== 1) target.multiplyScalar(radius);
    return target;
  }

  function angBetween(lat1, lng1, lat2, lng2) {
    toVec(lng1, lat1, vA, 1);
    toVec(lng2, lat2, vB, 1);
    return Math.acos(Math.max(-1, Math.min(1, vA.dot(vB))));
  }

  function enu(lat0, lng0, lat, lng) {
    toVec(lng0, lat0, vA, 1);
    toVec(lng, lat, vB, 1);
    vC.crossVectors(UP, vA);
    if (vC.lengthSq() < 1e-8) vC.set(1, 0, 0);
    else vC.normalize();
    const east = vC.dot(vB);
    vC.crossVectors(vA, vC);
    const north = vC.dot(vB);
    const ang = Math.acos(Math.max(-1, Math.min(1, vA.dot(vB))));
    const horiz = Math.hypot(east, north) || 1;
    return { e: ang * east / horiz, n: ang * north / horiz };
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

  function pickPrimary(feat, lat, lng) {
    let found = null;
    for (let i = 0; i < feat.polys.length; i++) {
      if (polyHas(feat, feat.polys[i], lng, lat)) return feat.polys[i];
    }
    let best = Infinity;
    for (let i = 0; i < feat.polys.length; i++) {
      const p = feat.polys[i];
      const d = angBetween(lat, lng, p.centroidLat, p.centroidLng);
      if (d < best) { best = d; found = p; }
    }
    return found;
  }

  function fitDistance(feat, lat, lng) {
    const aspect = Math.max(0.6, camera.aspect || 1.6);
    if (!feat) return MIN_DIST;
    const primary = pickPrimary(feat, lat, lng);
    if (!primary) return MIN_DIST;
    const included = [];
    for (let i = 0; i < feat.polys.length; i++) {
      const p = feat.polys[i];
      const d = angBetween(lat, lng, p.centroidLat, p.centroidLng);
      if (p === primary || d < 26 * RAD || (d < 48 * RAD && p.area >= primary.area * 0.2)) included.push(p);
    }
    let phiV = 0, phiH = 0;
    for (let i = 0; i < included.length; i++) {
      const p = included[i];
      for (let k = 0; k < p.outerCount; k++) {
        const idx = p.outerStart + k;
        const o = enu(lat, lng, feat.ll[idx * 2 + 1], feat.ll[idx * 2]);
        if (Math.abs(o.n) > phiV) phiV = Math.abs(o.n);
        if (Math.abs(o.e) > phiH) phiH = Math.abs(o.e);
      }
    }
    phiV = Math.min(1.15, Math.max(phiV * 1.16 + 0.012, 0.012));
    phiH = Math.min(1.15, Math.max(phiH * 1.16 + 0.012, 0.012));
    const halfV = (FOV * RAD) / 2;
    const halfH = Math.atan(Math.tan(halfV) * aspect);
    function distFor(phi, half) {
      const psi = half * 0.82;
      return Math.cos(phi) + Math.sin(phi) / Math.tan(psi);
    }
    return Math.max(MIN_DIST, Math.min(MAX_DIST, Math.max(distFor(phiV, halfV), distFor(phiH, halfH))));
  }

  function quatFor(lat, lng, target) {
    qLat.setFromAxisAngle(X_AXIS, lat * RAD);
    qLng.setFromAxisAngle(Y_AXIS, -lng * RAD);
    return target.copy(qLat).multiply(qLng);
  }

  function shaderMat(vert, frag, uniforms, extra) {
    const mat = new THREE.ShaderMaterial(Object.assign({
      uniforms: uniforms,
      vertexShader: vert,
      fragmentShader: frag,
    }, extra || {}));
    mat.toneMapped = false;
    return mat;
  }

  const mapVert = [
    "varying vec2 vUv;",
    "varying vec3 vWorldNormal;",
    "varying vec3 vWorld;",
    "void main() {",
    "  vUv = uv;",
    "  vec4 world = modelMatrix * vec4(position, 1.0);",
    "  vWorld = world.xyz;",
    "  vWorldNormal = normalize(mat3(modelMatrix) * normal);",
    "  gl_Position = projectionMatrix * viewMatrix * world;",
    "}",
  ].join("\n");

  const mapFrag = [
    "uniform sampler2D uMap;",
    "varying vec2 vUv;",
    "varying vec3 vWorldNormal;",
    "varying vec3 vWorld;",
    "void main() {",
    "  vec2 uv = vec2(fract(vUv.x + 0.25), vUv.y);",
    "  vec3 tex = texture2D(uMap, uv).rgb;",
    "  vec3 n = normalize(vWorldNormal);",
    "  vec3 viewDir = normalize(cameraPosition - vWorld);",
    "  float nd = clamp(dot(n, viewDir), 0.0, 1.0);",
    "  float shade = 0.88 + 0.12 * nd;",
    "  gl_FragColor = vec4(tex * shade, 1.0);",
    "  gl_FragColor = linearToOutputTexel(gl_FragColor);",
    "}",
  ].join("\n");

  const atmoVert = [
    "varying vec3 vNormal;",
    "varying vec3 vWorld;",
    "void main() {",
    "  vNormal = normalize(normalMatrix * normal);",
    "  vec4 world = modelMatrix * vec4(position, 1.0);",
    "  vWorld = world.xyz;",
    "  gl_Position = projectionMatrix * viewMatrix * world;",
    "}",
  ].join("\n");

  const atmoFrag = [
    "uniform vec3 uColor;",
    "varying vec3 vNormal;",
    "varying vec3 vWorld;",
    "void main() {",
    "  vec3 viewDir = normalize(cameraPosition - vWorld);",
    "  float fres = pow(1.0 - abs(dot(normalize(vNormal), viewDir)), 1.85);",
    "  gl_FragColor = vec4(uColor, fres * 0.9);",
    "  gl_FragColor = linearToOutputTexel(gl_FragColor);",
    "}",
  ].join("\n");

  function viewHeight() {
    return Math.max(1, (wrap && wrap.clientHeight) || (canvas && canvas.clientHeight) || 1);
  }

  function resize() {
    if (!renderer || !wrap) return;
    const w = Math.max(2, wrap.clientWidth || 2);
    const h = Math.max(2, wrap.clientHeight || 2);
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (scene) {
      try { renderer.render(scene, camera); } catch (err) { /* next frame retries */ }
    }
  }

  function placePin(lat, lng, on) {
    if (!on || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      pinRoot.visible = false;
      return;
    }
    toVec(lng, lat, vA, PIN_R);
    pinRoot.position.copy(vA);
    vB.copy(vA).normalize();
    pinRoot.quaternion.setFromUnitVectors(UP, vB);
    pinRoot.visible = true;
  }

  function applyColors(pal) {
    const ocean = new THREE.Color(pal.bg || "#cfe8ea");
    const pin = new THREE.Color(pal.pin || "#e35d2a");
    const ring = new THREE.Color(pal.ring || "#ffc857");
    const same = new THREE.Color(pal.same || "#0b3d4a");
    const margin = ocean.clone().lerp(new THREE.Color("#041820"), srgbLum(pal.bg || "#cfe8ea") > 0.55 ? 0.16 : 0.28);
    renderer.setClearColor(margin, 1);
    if (wrap) wrap.style.background = pal.wrap || pal.bg || "#cfe8ea";
    const rim = srgbLum(pal.bg || "#cfe8ea") > 0.55 ? same.clone().lerp(new THREE.Color("#06202c"), 0.15) : same;
    atmoMat.uniforms.uColor.value.copy(rim);
    headMat.color.copy(pin);
    stemMat.color.copy(pin).multiplyScalar(0.78);
    outlineMat.color.set("#fffdf8");
    const glow = srgbLum(pal.ring || "#ffc857") < 0.35 ? ring.clone().lerp(new THREE.Color("#ffffff"), 0.55) : ring;
    haloA.material.color.copy(glow);
    haloB.material.color.copy(glow);
  }

  function spin(yaw, pitch) {
    qYaw.setFromAxisAngle(Y_AXIS, yaw);
    qPitch.setFromAxisAngle(X_AXIS, pitch);
    globe.quaternion.premultiply(qYaw).premultiply(qPitch).normalize();
  }

  function pxToRad(dx, dy) {
    const dist = Math.max(0.045, camera.position.z - 1);
    const world = (2 * Math.tan((camera.fov * RAD) / 2) * dist) / viewHeight();
    return { yaw: dx * world, pitch: dy * world };
  }

  function onDown(e) {
    if (failed || pointerId !== null) return;
    if (e.button != null && e.button !== 0) return;
    pointerId = e.pointerId;
    dragging = true;
    anim = null;
    velX = 0;
    velY = 0;
    lastX = e.clientX;
    lastY = e.clientY;
    lastPtr = performance.now();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* already released */ }
  }

  function onMove(e) {
    if (!dragging || e.pointerId !== pointerId) return;
    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    const dt = Math.max(0.008, (now - lastPtr) / 1000);
    const ang = pxToRad(e.clientX - lastX, e.clientY - lastY);
    spin(ang.yaw, ang.pitch);
    velX = ang.yaw / dt;
    velY = ang.pitch / dt;
    const maxV = 2.4;
    const m = Math.hypot(velX, velY);
    if (m > maxV) { velX = velX / m * maxV; velY = velY / m * maxV; }
    lastX = e.clientX;
    lastY = e.clientY;
    lastPtr = now;
  }

  function onUp(e) {
    if (e.pointerId !== pointerId) return;
    dragging = false;
    pointerId = null;
    if (reduceMotion) { velX = 0; velY = 0; }
  }

  function step(dt) {
    clock += dt;
    if (anim) {
      anim.elapsed += dt;
      const u = anim.dur <= 0 ? 1 : Math.min(1, anim.elapsed / anim.dur);
      const t = u * u * (3 - 2 * u);
      globe.quaternion.copy(anim.q0).slerp(anim.q1, t);
      camera.position.z = anim.d0 + (anim.d1 - anim.d0) * t;
      if (u >= 1) anim = null;
    } else if (!dragging && (velX || velY)) {
      spin(velX * dt, velY * dt);
      const decay = Math.exp(-dt / 0.42);
      velX *= decay;
      velY *= decay;
      if (Math.hypot(velX, velY) < 0.02) { velX = 0; velY = 0; }
    }
    if (pinRoot.visible) {
      pinRoot.getWorldPosition(pinWorld);
      const dist = Math.max(0.04, camera.position.distanceTo(pinWorld));
      const worldPerPx = (2 * Math.tan((camera.fov * RAD) / 2) * dist) / viewHeight();
      pinRoot.scale.setScalar(34 * worldPerPx);
      if (!reduceMotion) {
        const s1 = 1 + 0.2 * Math.sin(clock * 3.8);
        haloA.scale.set(s1, s1, 1);
        haloA.material.opacity = 0.42 + 0.28 * Math.sin(clock * 3.8);
        const grow = 0.5 + 0.5 * Math.sin(clock * 3.8 + 1.4);
        const s2 = 1.15 + 0.95 * grow;
        haloB.scale.set(s2, s2, 1);
        haloB.material.opacity = 0.32 * (1 - grow);
      }
    }
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, lastTick ? (now - lastTick) / 1000 : 0.016);
    lastTick = now;
    try {
      step(dt);
      renderer.render(scene, camera);
      frames++;
    } catch (err) {
      dropGlobe();
    }
  }

  function startLoop() {
    if (running || failed || !booted) return;
    running = true;
    lastTick = 0;
    raf = requestAnimationFrame(frame);
  }

  function stopLoop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function onScreen() {
    if (document.hidden || !wrap) return false;
    const r = wrap.getBoundingClientRect();
    return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < (window.innerHeight || 800);
  }

  function boot() {
    if (booted || failed) return booted;
    canvas = document.getElementById("globeCanvas");
    wrap = document.getElementById("mapwrap");
    if (!canvas || !wrap) return false;
    const probe = document.createElement("canvas");
    let probeGl = null;
    try { probeGl = probe.getContext("webgl2") || probe.getContext("webgl"); } catch (err) { probeGl = null; }
    if (!probeGl) { failed = true; return false; }
    const lose = probeGl.getExtension && probeGl.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        antialias: true,
        alpha: false,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
        failIfMajorPerformanceCaveat: false,
        stencil: false,
      });
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setClearColor(0xcfe8ea, 1);
      const maxTex = renderer.capabilities.maxTextureSize || 4096;
      mapW = Math.min(4096, maxTex);
      mapH = Math.min(2048, mapW >> 1);
      compCanvas = document.createElement("canvas");
      compCanvas.width = mapW;
      compCanvas.height = mapH;
      compCtx = compCanvas.getContext("2d");
      mapTex = new THREE.CanvasTexture(compCanvas);
      mapTex.colorSpace = THREE.SRGBColorSpace;
      mapTex.wrapS = THREE.RepeatWrapping;
      mapTex.wrapT = THREE.ClampToEdgeWrapping;
      mapTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      mapTex.minFilter = THREE.LinearMipmapLinearFilter;
      mapTex.magFilter = THREE.LinearFilter;
      mapTex.generateMipmaps = true;
      mapTex.needsUpdate = true;

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 30);
      camera.position.set(0, 0, 2.45);
      camera.lookAt(0, 0, 0);
      globe = new THREE.Group();
      scene.add(globe);

      mapMat = shaderMat(mapVert, mapFrag, { uMap: { value: mapTex } });
      atmoMat = shaderMat(atmoVert, atmoFrag, { uColor: { value: new THREE.Color("#0b3d4a") } }, {
        transparent: true, depthWrite: false, side: THREE.BackSide,
      });
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), mapMat);
      sphere.frustumCulled = false;
      globe.add(sphere);

      pinRoot = new THREE.Group();
      pinRoot.visible = false;
      haloA = new THREE.Mesh(
        new THREE.RingGeometry(0.38, 0.58, 48),
        new THREE.MeshBasicMaterial({ color: 0xffc857, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide })
      );
      haloA.rotation.x = -Math.PI / 2;
      haloA.position.y = 0.01;
      haloB = new THREE.Mesh(
        new THREE.RingGeometry(0.46, 0.56, 48),
        new THREE.MeshBasicMaterial({ color: 0xffc857, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })
      );
      haloB.rotation.x = -Math.PI / 2;
      haloB.position.y = 0.008;
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.52, 10),
        stemMat = new THREE.MeshBasicMaterial({ color: 0xc4471a })
      );
      stem.position.y = 0.3;
      const outline = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 18, 14),
        outlineMat = new THREE.MeshBasicMaterial({ color: 0xfffdf8 })
      );
      outline.position.y = 0.72;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.145, 18, 14),
        headMat = new THREE.MeshBasicMaterial({ color: 0xe35d2a })
      );
      head.position.y = 0.72;
      pinRoot.add(haloB, haloA, stem, outline, head);
      globe.add(pinRoot);

      const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.045, 64, 40), atmoMat);
      atmo.frustumCulled = false;
      scene.add(atmo);

      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointermove", onMove, { passive: false });
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointercancel", onUp);
      canvas.addEventListener("webglcontextlost", function (e) {
        e.preventDefault();
        dropGlobe();
      }, false);

      if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(function () { resize(); });
        ro.observe(wrap);
      } else {
        window.addEventListener("resize", resize);
      }
      if (typeof IntersectionObserver === "function") {
        const io = new IntersectionObserver(function (entries) {
          const hit = entries.some(function (en) { return en.isIntersecting; });
          if (hit && !document.hidden) startLoop();
          else stopLoop();
        }, { threshold: 0.01 });
        io.observe(wrap);
      }
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) stopLoop();
        else if (onScreen()) startLoop();
      });
      resize();
      booted = true;
      return true;
    } catch (err) {
      dropGlobe();
      return false;
    }
  }

  function dropGlobe() {
    failed = true;
    booted = false;
    stopLoop();
    if (wrap) wrap.classList.remove("globe-on");
    try {
      if (renderer) {
        renderer.dispose();
        if (renderer.forceContextLoss) renderer.forceContextLoss();
      }
    } catch (err) { /* context already gone */ }
    renderer = null;
    try { window.dispatchEvent(new CustomEvent("cq-globe-fallback")); } catch (err) { /* no window */ }
  }

  function show(item, pal) {
    if (failed) return false;
    if (!boot()) return false;
    try {
      const palette = pal || {};
      const code = item && item.code;
      const feat = code ? byCode.get(code) : null;
      if (code && item && !item.custom && !feat) console.error("Capital Quest globe: no polygon for " + code);
      const lat = Number(item && item.lat);
      const lng = Number(item && item.lng);
      const hasPoint = Number.isFinite(lat) && Number.isFinite(lng);
      applyColors(palette);
      compose(palette, feat);
      placePin(lat, lng, hasPoint);
      const dist = hasPoint ? fitDistance(feat, lat, lng) : MAX_DIST;
      const q1 = new THREE.Quaternion();
      if (hasPoint) quatFor(lat, lng, q1);
      else q1.identity();
      const angle = globe.quaternion.angleTo(q1);
      anim = {
        elapsed: 0,
        dur: reduceMotion ? 0.01 : Math.min(1.35, 0.55 + angle * 0.42),
        q0: globe.quaternion.clone(),
        q1: q1,
        d0: camera.position.z,
        d1: dist,
      };
      dragging = false;
      pointerId = null;
      velX = 0;
      velY = 0;
      resize();
      if (onScreen()) startLoop();
      return true;
    } catch (err) {
      dropGlobe();
      return false;
    }
  }

  window.CQGlobe = {
    show: show,
    has: function (code) { return byCode.has(code); },
    ready: function () { return booted && !failed; },
    settled: function () { return booted && !failed && !anim && !dragging && frames > 1; },
    finish: function () {
      if (!booted) return;
      if (anim) {
        globe.quaternion.copy(anim.q1);
        camera.position.z = anim.d1;
        anim = null;
      }
      velX = 0;
      velY = 0;
      step(0.016);
      renderer.render(scene, camera);
      frames++;
    },
    sample: function () {
      if (!renderer) return null;
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      const x = (gl.drawingBufferWidth / 2) | 0;
      const y = (gl.drawingBufferHeight / 2) | 0;
      const px = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return [px[0], px[1], px[2], px[3]];
    },
    distance: function () { return camera ? camera.position.z : 0; },
  };
})();
