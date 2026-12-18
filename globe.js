/* Interactive Natural Earth globe for Capital Quest.
   Draws country fills, crisp border ribbons, and a pulsing pin.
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
  const MIN_DIST = 1.06;
  const MAX_DIST = 3.2;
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
  let oceanMat, landMat, atmoMat, gridMat, borderMat, glowMat, hiBorderMat, hiMat;
  let landColors, landRanges, colorAttr;
  let highlightMesh, glowMesh, hiBorderMesh, pinRoot, haloA, haloB, headMat, stemMat, outlineMat;
  let decoded;
  try { decoded = decodeWorld(window.CQ_WORLD_B64); }
  catch (err) { stub(); return; }
  let byCode = decoded.map;
  let features = decoded.list;
  let paintKey = "";
  let anim = null;
  let dragging = false;
  let pointerId = null;
  let lastX = 0, lastY = 0, lastPtr = 0;
  let velX = 0, velY = 0;
  let clock = 0;
  const reduceMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function lum(color) {
    return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
  }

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
      const indices = new Uint32Array(ic);
      for (let i = 0; i < ic; i++) { indices[i] = view.getUint16(o, true); o += 2; }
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
      const feat = { code: code, ll: ll, indices: indices, rings: rings, polys: polys };
      list.push(feat);
      if (code) map.set(code, feat);
    }
    if (o !== raw.length) throw new Error("truncated map");
    return { list: list, map: map };
  }

  function llOf(feat, i) {
    return [feat.ll[i * 2], feat.ll[i * 2 + 1]];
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

  const landVert = [
    "attribute vec3 aColor;",
    "varying vec3 vColor;",
    "varying vec3 vWorldNormal;",
    "void main() {",
    "  vec4 world = modelMatrix * vec4(position, 1.0);",
    "  vWorldNormal = normalize(mat3(modelMatrix) * position);",
    "  vColor = aColor;",
    "  gl_Position = projectionMatrix * viewMatrix * world;",
    "}",
  ].join("\n");

  const landFrag = [
    "uniform vec3 uLight;",
    "varying vec3 vColor;",
    "varying vec3 vWorldNormal;",
    "void main() {",
    "  float nd = clamp(dot(normalize(vWorldNormal), uLight), 0.0, 1.0);",
    "  float shade = 0.7 + 0.3 * nd;",
    "  gl_FragColor = vec4(vColor * shade, 1.0);",
    "  gl_FragColor = linearToOutputTexel(gl_FragColor);",
    "}",
  ].join("\n");

  const oceanVert = [
    "varying vec3 vWorldNormal;",
    "varying vec3 vWorld;",
    "void main() {",
    "  vec4 world = modelMatrix * vec4(position, 1.0);",
    "  vWorld = world.xyz;",
    "  vWorldNormal = normalize(mat3(modelMatrix) * position);",
    "  gl_Position = projectionMatrix * viewMatrix * world;",
    "}",
  ].join("\n");

  const oceanFrag = [
    "uniform vec3 uColor;",
    "uniform vec3 uLight;",
    "varying vec3 vWorldNormal;",
    "varying vec3 vWorld;",
    "void main() {",
    "  vec3 n = normalize(vWorldNormal);",
    "  vec3 viewDir = normalize(cameraPosition - vWorld);",
    "  float nd = clamp(dot(n, uLight), 0.0, 1.0);",
    "  float fres = pow(1.0 - clamp(dot(n, viewDir), 0.0, 1.0), 1.5);",
    "  float spec = pow(max(dot(reflect(-uLight, n), viewDir), 0.0), 48.0);",
    "  vec3 col = uColor * (0.62 + 0.38 * nd) * (1.0 - 0.22 * fres);",
    "  col += spec * 0.22;",
    "  gl_FragColor = vec4(col, 1.0);",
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
    "  gl_FragColor = vec4(uColor, fres * 0.92);",
    "  gl_FragColor = linearToOutputTexel(gl_FragColor);",
    "}",
  ].join("\n");

  const hiVert = [
    "varying vec3 vWorldNormal;",
    "void main() {",
    "  vec4 world = modelMatrix * vec4(position, 1.0);",
    "  vWorldNormal = normalize(mat3(modelMatrix) * position);",
    "  gl_Position = projectionMatrix * viewMatrix * world;",
    "}",
  ].join("\n");

  const hiFrag = [
    "uniform vec3 uColor;",
    "uniform vec3 uLight;",
    "uniform float uPulse;",
    "varying vec3 vWorldNormal;",
    "void main() {",
    "  float nd = clamp(dot(normalize(vWorldNormal), uLight), 0.0, 1.0);",
    "  float shade = (0.82 + 0.18 * nd) * uPulse;",
    "  gl_FragColor = vec4(uColor * shade, 1.0);",
    "  gl_FragColor = linearToOutputTexel(gl_FragColor);",
    "}",
  ].join("\n");

  const lineVert = [
    "attribute vec3 aCenter;",
    "attribute vec3 aSide;",
    "attribute float aSign;",
    "uniform float uWidth;",
    "void main() {",
    "  vec3 pos = aCenter + aSide * (aSign * uWidth);",
    "  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);",
    "}",
  ].join("\n");

  const lineFrag = [
    "uniform vec3 uColor;",
    "uniform float uOpacity;",
    "void main() {",
    "  gl_FragColor = vec4(uColor, uOpacity);",
    "  gl_FragColor = linearToOutputTexel(gl_FragColor);",
    "}",
  ].join("\n");

  function makeLineMaterial(opacity) {
    return shaderMat(lineVert, lineFrag, {
      uColor: { value: new THREE.Color("#ffffff") },
      uOpacity: { value: opacity },
      uWidth: { value: 0.002 },
    }, {
      transparent: opacity < 0.999,
      depthWrite: opacity >= 0.999,
      depthTest: true,
    });
  }

  function buildLand() {
    let verts = 0;
    features.forEach(function (feat) { verts += feat.indices.length; });
    const positions = new Float32Array(verts * 3);
    landColors = new Float32Array(verts * 3);
    landRanges = [];
    let v = 0;
    features.forEach(function (feat) {
      const start = v;
      for (let i = 0; i < feat.indices.length; i++) {
        const vi = feat.indices[i];
        toVec(feat.ll[vi * 2], feat.ll[vi * 2 + 1], vA, 1);
        positions[v * 3] = vA.x;
        positions[v * 3 + 1] = vA.y;
        positions[v * 3 + 2] = vA.z;
        v++;
      }
      landRanges.push({ code: feat.code, start: start, count: v - start });
    });
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    colorAttr = new THREE.BufferAttribute(landColors, 3);
    geom.setAttribute("aColor", colorAttr);
    geom.computeBoundingSphere();
    const mesh = new THREE.Mesh(geom, landMat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }

  function countryGeometry(feat, radius) {
    const n = feat.indices.length;
    const positions = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const vi = feat.indices[i];
      toVec(feat.ll[vi * 2], feat.ll[vi * 2 + 1], vA, radius);
      positions[i * 3] = vA.x;
      positions[i * 3 + 1] = vA.y;
      positions[i * 3 + 2] = vA.z;
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.computeBoundingSphere();
    return geom;
  }

  function pushSeg(dst, lng0, lat0, lng1, lat1, radius) {
    toVec(lng0, lat0, vA, radius);
    toVec(lng1, lat1, vB, radius);
    const dx = vB.x - vA.x, dy = vB.y - vA.y, dz = vB.z - vA.z;
    const dl = Math.hypot(dx, dy, dz);
    if (dl < 1e-5) return;
    const mx = vA.x + vB.x, my = vA.y + vB.y, mz = vA.z + vB.z;
    const ml = Math.hypot(mx, my, mz) || 1;
    const nx = mx / ml, ny = my / ml, nz = mz / ml;
    const ux = dx / dl, uy = dy / dl, uz = dz / dl;
    let sx = uy * nz - uz * ny;
    let sy = uz * nx - ux * nz;
    let sz = ux * ny - uy * nx;
    const sl = Math.hypot(sx, sy, sz);
    if (sl < 1e-6) return;
    sx /= sl; sy /= sl; sz /= sl;
    const base = dst.count;
    const pts = [
      [vA.x, vA.y, vA.z, -1],
      [vA.x, vA.y, vA.z, 1],
      [vB.x, vB.y, vB.z, -1],
      [vB.x, vB.y, vB.z, 1],
    ];
    for (let i = 0; i < 4; i++) {
      dst.centers.push(pts[i][0], pts[i][1], pts[i][2]);
      dst.sides.push(sx, sy, sz);
      dst.signs.push(pts[i][3]);
    }
    dst.indices.push(base, base + 2, base + 3, base, base + 3, base + 1);
    dst.count += 4;
  }

  function ribbonGeometry(radius, visit) {
    const dst = { centers: [], sides: [], signs: [], indices: [], count: 0 };
    visit(function (lng0, lat0, lng1, lat1) { pushSeg(dst, lng0, lat0, lng1, lat1, radius); });
    const geom = new THREE.BufferGeometry();
    const centers = new Float32Array(dst.centers);
    geom.setAttribute("position", new THREE.BufferAttribute(centers, 3));
    geom.setAttribute("aCenter", new THREE.BufferAttribute(centers, 3));
    geom.setAttribute("aSide", new THREE.BufferAttribute(new Float32Array(dst.sides), 3));
    geom.setAttribute("aSign", new THREE.BufferAttribute(new Float32Array(dst.signs), 1));
    const idx = dst.indices.length > 65535 ? new Uint32Array(dst.indices) : new Uint16Array(dst.indices);
    geom.setIndex(new THREE.BufferAttribute(idx, 1));
    geom.computeBoundingSphere();
    return geom;
  }

  function visitFeatEdges(feat, fn) {
    for (let r = 0; r < feat.rings.length; r++) {
      const ring = feat.rings[r];
      if (ring.count < 2) continue;
      for (let i = 0; i < ring.count; i++) {
        const a = ring.start + i;
        const b = ring.start + ((i + 1) % ring.count);
        fn(feat.ll[a * 2], feat.ll[a * 2 + 1], feat.ll[b * 2], feat.ll[b * 2 + 1]);
      }
    }
  }

  function buildBorders() {
    return ribbonGeometry(1.0035, function (fn) {
      features.forEach(function (feat) { visitFeatEdges(feat, fn); });
    });
  }

  function buildGrid() {
    return ribbonGeometry(1.0014, function (fn) {
      for (let lng = -150; lng <= 180; lng += 30) {
        for (let lat = -78; lat < 78; lat += 3) fn(lng, lat, lng, Math.min(78, lat + 3));
      }
      const lats = [-60, -30, 0, 30, 60];
      for (let i = 0; i < lats.length; i++) {
        const lat = lats[i];
        for (let lng = -180; lng < 180; lng += 3) fn(lng, lat, lng + 3, lat);
      }
    });
  }

  function viewHeight() {
    return Math.max(1, (wrap && wrap.clientHeight) || (canvas && canvas.clientHeight) || 1);
  }

  function pxWorld(px) {
    const dist = Math.max(0.05, camera.position.z - 0.95);
    return px * (2 * Math.tan((camera.fov * RAD) / 2) * dist) / viewHeight();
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

  // Map styles were designed for tiny dots. As country fills, the darkest
  // accents would hide borders, so lift those until both land tones read.
  function readablePair(pal) {
    const ocean = new THREE.Color(pal.bg);
    const other = new THREE.Color(pal.other);
    const same = new THREE.Color(pal.same);
    const lightSea = lum(ocean) > 0.4;
    if (lightSea) {
      if (lum(other) < 0.08) other.lerp(new THREE.Color("#ffffff"), 0.48);
      if (lum(same) < 0.09) same.lerp(other, 0.62);
      if (Math.abs(lum(same) - lum(other)) < 0.025) same.lerp(new THREE.Color("#102028"), 0.4);
    } else {
      const lift = new THREE.Color("#d5ece4");
      for (let n = 0; n < 8 && lum(other) < 0.09; n++) other.lerp(lift, 0.12);
      if (lum(same) < 0.12) {
        for (let n = 0; n < 8 && lum(same) < 0.16; n++) same.lerp(lift, 0.12);
      }
      if (Math.abs(lum(same) - lum(other)) < 0.04) same.lerp(new THREE.Color("#ffffff"), 0.2);
    }
    return { ocean: ocean, other: other, same: same };
  }

  function paintLand(lands, sameSet) {
    const other = lands.other;
    const same = lands.same;
    for (let r = 0; r < landRanges.length; r++) {
      const range = landRanges[r];
      const use = range.code && sameSet.has(range.code) ? same : other;
      for (let i = 0; i < range.count; i++) {
        const o = (range.start + i) * 3;
        landColors[o] = use.r;
        landColors[o + 1] = use.g;
        landColors[o + 2] = use.b;
      }
    }
    colorAttr.needsUpdate = true;
  }

  function borderInk(pal, lands) {
    return lum(lands.ocean) > 0.4 ? new THREE.Color("#102830") : new THREE.Color("#e9fff8");
  }

  function atmoInk(pal) {
    const ocean = new THREE.Color(pal.bg);
    const same = new THREE.Color(pal.same);
    const ring = new THREE.Color(pal.ring);
    if (lum(ocean) > 0.55) return same.clone().lerp(new THREE.Color(0x06202c), 0.12);
    const c = same.clone();
    if (lum(c) < 0.35) c.lerp(ring, 0.8);
    return c;
  }

  function hiInk(pal) {
    const pin = new THREE.Color(pal.pin);
    const ring = new THREE.Color(pal.ring);
    const fill = pin.clone();
    if (lum(fill) < 0.28) fill.lerp(new THREE.Color(0xfff6e4), 0.45);
    const glow = ring.clone();
    if (lum(glow) < 0.35) glow.lerp(new THREE.Color(0xffffff), 0.55);
    return { fill: fill, glow: glow, pin: pin };
  }

  function applyPalette(pal, lands) {
    const hi = hiInk(pal);
    oceanMat.uniforms.uColor.value.copy(lands.ocean);
    renderer.setClearColor(lands.ocean, 1);
    const grid = new THREE.Color(pal.grid);
    if (lum(lands.ocean) > 0.4) grid.lerp(new THREE.Color("#1a3c46"), 0.5);
    gridMat.uniforms.uColor.value.copy(grid);
    borderMat.uniforms.uColor.value.copy(borderInk(pal, lands));
    atmoMat.uniforms.uColor.value.copy(atmoInk(pal));
    hiMat.uniforms.uColor.value.copy(hi.fill);
    glowMat.uniforms.uColor.value.copy(hi.glow);
    hiBorderMat.uniforms.uColor.value.copy(hi.fill);
    headMat.color.copy(hi.pin);
    stemMat.color.copy(hi.pin).multiplyScalar(0.78);
    outlineMat.color.set("#fffdf8");
    haloA.material.color.copy(hi.glow);
    haloB.material.color.copy(hi.glow);
    if (wrap) wrap.style.background = pal.wrap || pal.bg;
  }

  function setHighlight(feat) {
    if (highlightMesh.geometry) highlightMesh.geometry.dispose();
    if (glowMesh.geometry) glowMesh.geometry.dispose();
    if (hiBorderMesh.geometry) hiBorderMesh.geometry.dispose();
    if (!feat) {
      highlightMesh.visible = false;
      glowMesh.visible = false;
      hiBorderMesh.visible = false;
      return;
    }
    highlightMesh.geometry = countryGeometry(feat, 1.0048);
    highlightMesh.visible = true;
    const edges = function (fn) { visitFeatEdges(feat, fn); };
    glowMesh.geometry = ribbonGeometry(1.0062, edges);
    glowMesh.visible = true;
    hiBorderMesh.geometry = ribbonGeometry(1.0074, edges);
    hiBorderMesh.visible = true;
  }

  function placePin(lat, lng, on) {
    if (!on || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      pinRoot.visible = false;
      return;
    }
    toVec(lng, lat, vA, 1);
    pinRoot.position.copy(vA).multiplyScalar(1.005);
    pinRoot.quaternion.setFromUnitVectors(UP, vA);
    pinRoot.visible = true;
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
    const pulse = reduceMotion ? 1 : (0.94 + 0.06 * Math.sin(clock * 3.1));
    hiMat.uniforms.uPulse.value = pulse;
    borderMat.uniforms.uWidth.value = pxWorld(2.35);
    gridMat.uniforms.uWidth.value = pxWorld(1.05);
    if (glowMesh.visible) glowMat.uniforms.uWidth.value = pxWorld(7.5);
    if (hiBorderMesh.visible) hiBorderMat.uniforms.uWidth.value = pxWorld(2.7);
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
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(FOV, 1, 0.02, 30);
      camera.position.set(0, 0, 2.45);
      camera.lookAt(0, 0, 0);
      globe = new THREE.Group();
      scene.add(globe);

      const light = new THREE.Vector3(0.22, 0.48, 0.85).normalize();
      oceanMat = shaderMat(oceanVert, oceanFrag, {
        uColor: { value: new THREE.Color("#cfe8ea") },
        uLight: { value: light.clone() },
      }, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      landMat = shaderMat(landVert, landFrag, { uLight: { value: light.clone() } });
      hiMat = shaderMat(hiVert, hiFrag, {
        uColor: { value: new THREE.Color("#e35d2a") },
        uLight: { value: light.clone() },
        uPulse: { value: 1 },
      });
      atmoMat = shaderMat(atmoVert, atmoFrag, { uColor: { value: new THREE.Color("#0b3d4a") } }, {
        transparent: true, depthWrite: false, side: THREE.BackSide,
      });
      gridMat = makeLineMaterial(0.55);
      borderMat = makeLineMaterial(1);
      glowMat = makeLineMaterial(0.42);
      hiBorderMat = makeLineMaterial(1);

      const ocean = new THREE.Mesh(new THREE.SphereGeometry(1, 80, 48), oceanMat);
      ocean.frustumCulled = false;
      ocean.renderOrder = 0;
      globe.add(ocean);
      globe.add(buildLand());
      const grid = new THREE.Mesh(buildGrid(), gridMat);
      grid.frustumCulled = false;
      grid.renderOrder = 2;
      globe.add(grid);
      const borders = new THREE.Mesh(buildBorders(), borderMat);
      borders.frustumCulled = false;
      borders.renderOrder = 3;
      globe.add(borders);

      glowMesh = new THREE.Mesh(new THREE.BufferGeometry(), glowMat);
      glowMesh.frustumCulled = false;
      glowMesh.renderOrder = 4;
      glowMesh.visible = false;
      globe.add(glowMesh);
      highlightMesh = new THREE.Mesh(new THREE.BufferGeometry(), hiMat);
      highlightMesh.frustumCulled = false;
      highlightMesh.renderOrder = 5;
      highlightMesh.visible = false;
      globe.add(highlightMesh);
      hiBorderMesh = new THREE.Mesh(new THREE.BufferGeometry(), hiBorderMat);
      hiBorderMesh.frustumCulled = false;
      hiBorderMesh.renderOrder = 6;
      hiBorderMesh.visible = false;
      globe.add(hiBorderMesh);

      pinRoot = new THREE.Group();
      pinRoot.visible = false;
      pinRoot.renderOrder = 7;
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

      const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.055, 64, 40), atmoMat);
      atmo.frustumCulled = false;
      atmo.renderOrder = 8;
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

  function show(item, pal, sameCodes) {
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
      const sameList = sameCodes || [];
      const key = [palette.bg, palette.grid, palette.same, palette.other, palette.pin, palette.ring, (item && item.region) || "", sameList.join(",")].join("|");
      if (key !== paintKey) {
        const lands = readablePair(palette);
        applyPalette(palette, lands);
        paintLand(lands, new Set(sameList));
        paintKey = key;
      }
      setHighlight(feat || null);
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
