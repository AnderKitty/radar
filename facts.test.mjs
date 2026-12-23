import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { facts } from "./facts.mjs";
import { fmtInt, fmtDateLong, normalizeStats, normalizeHygiene } from "./lib.mjs";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const KEYS = ["total", "noKey", "infoOnly", "exposed", "critical", "unknownAuthPct",
  "scanDateLong", "firstScanLong", "sweeps", "gapNote", "possibleCameras", "camerasNoKey",
  "dbExposed", "dbNoCred", "hygTotal", "hygSpfPct", "hygDmarcPct", "hygDmarcEnforcedPct",
  "hygDateLong"];
const day = (date) => ({ date, total: 1 });

test("facts devuelve todas las claves, congeladas, como texto o null", () => {
  for (const file of ["./stats.json", "./test/fixtures/stats-min.json", "./test/fixtures/stats-long.json"]) {
    const out = facts(normalizeStats(read(file)), normalizeHygiene(read("./uy_hygiene.json")));
    assert.deepEqual(Object.keys(out).sort(), [...KEYS].sort(), file);
    assert.ok(Object.isFrozen(out));
    for (const [key, value] of Object.entries(out)) {
      assert.ok(value === null || (typeof value === "string" && value !== ""), `${file} ${key}`);
    }
  }
});

test("las cifras coinciden con stats.json y uy_hygiene.json", () => {
  const raw = read("./stats.json");
  const mail = read("./uy_hygiene.json");
  const out = facts(normalizeStats(raw), normalizeHygiene(mail));
  const n = (v) => fmtInt(v ?? 0);
  const auth = raw.by_auth_state;
  const byDevice = raw.by_exposure_device;
  assert.equal(out.total, fmtInt(raw.total_devices));
  assert.equal(out.critical, n(raw.by_criticality.CRITICAL));
  assert.equal(out.infoOnly, n(auth["unauthenticated-info"]));
  assert.equal(out.exposed, n((auth["unauthenticated-control"] ?? 0) + (auth["unauthenticated-data"] ?? 0)));
  assert.equal(out.camerasNoKey, n((byDevice.CAMERA ?? 0) + (byDevice.EXPOSED_CAMERA ?? 0)));
  assert.equal(out.possibleCameras, n(raw.by_device_type.find((x) => x.key === "CAMERA")?.count));
  assert.equal(out.dbExposed, fmtInt(raw.db_exposed));
  assert.equal(out.sweeps, fmtInt(raw.history.length));
  assert.equal(out.scanDateLong, fmtDateLong(raw.scan_date));
  assert.equal(out.hygTotal, fmtInt(mail.overall.total));
  assert.equal(out.unknownAuthPct.replace(/\D/g, ""),
    String(Math.round((100 * (auth.unknown ?? 0)) / raw.total_devices)));
});

test("sin datos todo queda en null, nunca en 0", () => {
  for (const out of [facts(null, null), facts(normalizeStats({}), normalizeHygiene({}))]) {
    for (const key of KEYS) assert.equal(out[key], null, key);
  }
});

test("total 0 se muestra, pero sin porcentajes", () => {
  const out = facts(normalizeStats({ total_devices: 0, by_auth_state: {} }), null);
  assert.equal(out.total, "0");
  assert.equal(out.unknownAuthPct, null);
});

test("gapNote describe el mayor hueco de más de 7 días", () => {
  const history = [day("2026-08-01"), day("2026-08-20"), day("2026-09-07"), day("2026-12-12")];
  assert.equal(facts(normalizeStats({ history }), null).gapNote,
    "No hubo barridos entre el 7 de septiembre y el 12 de diciembre de 2026, así que no hay datos de ese período.");
});

test("gapNote lleva los dos años si el hueco cruza de año, y es null sin huecos", () => {
  const note = facts(normalizeStats({ history: [day("2026-12-01"), day("2027-01-15")] }), null).gapNote;
  assert.match(note, /1 de diciembre de 2026 y el 15 de enero de 2027/);
  assert.equal(facts(normalizeStats({ history: [day("2026-12-01"), day("2026-12-08")] }), null).gapNote, null);
});
