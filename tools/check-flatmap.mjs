/**
 * Point-in-polygon check: capital pins should land in the matching Natural Earth outline.
 * Run: node tools/check-flatmap.mjs
 */
import fs from "fs";
import path from "path";
import vm from "vm";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = {
  window: {},
  atob: (s) => Buffer.from(s, "base64").toString("binary"),
  Uint8Array, DataView, Map, Float32Array, Int16Array, Set,
  console, Math, Number, String, Array, Object, Error, Infinity,
  performance: { now: () => Date.now() },
  document: { documentElement: {} },
  matchMedia: () => ({ matches: false }),
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const file of ["assets/world.js", "flatmap.js", "data.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), sandbox, { filename: file });
}

const CQFlatMap = sandbox.window.CQFlatMap;
const CAPITALS = sandbox.window.CAPITALS;
if (!CQFlatMap || !CQFlatMap.ready()) {
  console.error("flat map failed to load");
  process.exit(1);
}

const paths = CQFlatMap.pathCount();
const codes = CQFlatMap.codes();
console.log("coded countries", codes.length, "paths", paths);

const missing = [];
const miss = [];
const far = [];
for (const c of CAPITALS) {
  if (!CQFlatMap.has(c.code)) { missing.push(c.code + " " + c.name); continue; }
  const hit = CQFlatMap.hit(c.lng, c.lat);
  if (hit === c.code) continue;
  miss.push({ code: c.code, name: c.name, hit: hit || "ocean", lat: c.lat, lng: c.lng });
}

console.log("capitals", CAPITALS.length, "missing polygons", missing.length, "not inside outline", miss.length);
if (missing.length) console.log(missing.join("\n"));
if (miss.length) {
  console.log("pin not inside matching polygon:");
  miss.slice(0, 25).forEach((row) => {
    console.log("  ", row.code, row.name, "hit=" + row.hit, row.lat, row.lng);
  });
}

const tiny = CAPITALS.filter((c) => {
  const m = CQFlatMap.meta(c.code);
  return m && m.tiny;
});
console.log("tiny (span < 1.2°)", tiny.map((c) => c.code + " " + c.name).join(", "));

if (paths < 200) {
  console.error("too few country paths");
  process.exit(1);
}
if (missing.length) process.exit(1);
console.log("ok");
