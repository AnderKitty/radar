import test from "node:test";
import assert from "node:assert/strict";
import * as L from "./lib.mjs";

const hist = [
  { date: "2026-07-01", total: 100, critical: 10, high: 40, medium: 30, low: 20 },
  { date: "2026-07-02", total: 110, critical: 12, high: 40, medium: 30, low: 28 },
  { date: "2026-07-03", total: 105, critical: 8, high: 41, medium: 30, low: 26 },
  { date: "2026-07-04", total: 200, critical: 6, high: 42, medium: 30, low: 122 },
  { date: "2026-07-10", total: 202, critical: 4, high: 42, medium: 31, low: 125 },
  { date: "2026-07-11", total: 204, critical: 2, high: 43, medium: 31, low: 128 },
];
const stats = {
  total_devices: 1000,
  by_auth_state: { unknown: 800, "auth-required": 50, "public-content": 100,
    "unauthenticated-info": 40, "unauthenticated-control": 6, "unauthenticated-data": 4 },
  persistent_by_criticality: { CRITICAL: 1, HIGH: 100, MEDIUM: 100, LOW: 169 },
  by_department: [{ key: "Montevideo", count: 600 }, { key: "Salto", count: 30 }, { key: "Rocha", count: 10 }],
};

test("fmtInt agrupa con punto incluso en 4 cifras", () => {
  assert.equal(L.fmtInt(1164), "1.164");
  assert.equal(L.fmtInt(70818), "70.818");
  assert.equal(L.fmtInt(82), "82");
  assert.equal(L.fmtInt(NaN), "—");
});

test("fmtPct usa coma decimal y espacio no separable", () => {
  assert.equal(L.fmtPct(66.42), "66,4 %");
  assert.equal(L.fmtPct(20.1, 0), "20 %");
  assert.equal(L.fmtDec(-0.04, 1), "0,0");
});

test("fechas en español", () => {
  assert.equal(L.fmtDateLong("2026-09-07"), "7 de septiembre de 2026");
  assert.equal(L.fmtDateShort("2026-07-23"), "23 jul");
  assert.equal(L.daysBetween("2026-07-30", "2026-08-02"), 3);
});

test("levelDeltas compara los dos últimos barridos", () => {
  const d = L.levelDeltas(hist);
  assert.deepEqual(d, { CRITICAL: -2, HIGH: 1, MEDIUM: 0, LOW: 3 });
  assert.equal(L.levelDeltas([hist[0]]), null);
  assert.equal(L.deltaText(0), "= sin cambios vs. barrido anterior");
  assert.equal(L.deltaText(350), "+350 vs. barrido anterior");
});

test("funnel deriva los pasos desde by_auth_state", () => {
  const f = L.funnel(stats);
  assert.equal(f.known, 200);
  assert.equal(f.knownPct, 20);
  assert.equal(f.noKey, 50);
  assert.equal(f.exposed, 10);
});

test("findGaps detecta saltos de más de 2 días", () => {
  const gaps = L.findGaps(hist);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].from, "2026-07-04");
  assert.equal(gaps[0].index, 4);
});

test("annotationsInRange descarta fechas fuera del rango", () => {
  const a = L.annotationsInRange([{ date: "2026-07-03" }, { date: "2026-12-01" }], hist);
  assert.deepEqual(a.map((x) => x.date), ["2026-07-03"]);
});

test("biggestJump devuelve el mayor salto entre barridos consecutivos", () => {
  const j = L.biggestJump(hist);
  assert.equal(j.date, "2026-07-04");
  assert.equal(j.delta, 95);
  assert.ok(j.lowShare > 0.9);
  assert.equal(L.biggestJump([hist[0]]), null);
});

test("criticalWeekAverages promedia primera y última semana", () => {
  const w = L.criticalWeekAverages(hist);
  assert.equal(w.first, (10 + 12 + 8 + 6) / 4);
  assert.equal(w.last, 3);
});

test("persistentShare es suma de persistentes sobre el total", () => {
  assert.equal(L.persistentShare(stats), 37);
});

test("noiseLevel ignora el mayor salto", () => {
  assert.equal(L.noiseLevel(hist), 0);
  assert.equal(L.noiseLevel(hist.slice(0, 2)), null);
});

test("mapScale: escala log, el mayor en nivel 3 y el menor en 0", () => {
  const rows = L.mapScale(stats.by_department, stats.total_devices);
  assert.equal(rows[0].name, "Montevideo");
  assert.equal(rows[0].level, 3);
  assert.equal(rows[rows.length - 1].level, 0);
  assert.equal(rows[0].pct, 60);
  assert.deepEqual(L.mapScale([], 10), []);
});

test("unassigned y normalizeName", () => {
  assert.equal(L.unassigned(stats), 360);
  assert.equal(L.normalizeName("Paysandú"), "paysandu");
});

test("operatorRows agrupa ASN y omite registros genéricos", () => {
  const rows = L.operatorRows([
    { key: "Administracion Nacional de Telecomunicaciones", count: 500 },
    { key: "Uruguay", count: 99 },
    { key: "AMAZON-02", count: 30 }, { key: "AMAZON-AES", count: 20 },
    { key: "TELEMAS SOCIEDAD ANONIMA", count: 10 },
  ], 1000);
  assert.deepEqual(rows.map((r) => r.label), ["ANTEL", "Amazon (2 ASN)", "Telemas"]);
  assert.equal(rows[0].pct, 50);
});

test("exposureRows fusiona cámaras y suma el total", () => {
  const rows = L.exposureRows({ CAMERA: 3, EXPOSED_CAMERA: 38, EXPOSED_DATABASE: 15 });
  assert.deepEqual(rows[0], { label: "Posibles cámaras", value: 41 });
  assert.equal(rows.reduce((s, r) => s + r.value, 0), 56);
});

test("authSegments suma el total", () => {
  const segs = L.authSegments(stats.by_auth_state, 1000);
  assert.equal(segs.reduce((s, x) => s + x.value, 0), 1000);
  assert.equal(segs[0].pct, 80);
  assert.equal(segs[4].value, 10);
});

test("hygiene: tasas y orden de terminaciones", () => {
  const r = L.hygieneRates({ total: 200, with_spf: 100, spf_enforced: 50, with_dmarc: 40, dmarc_enforced: 20 });
  assert.equal(r.spf, 50);
  assert.equal(r.dmarcEnforced, 10);
  const rows = L.bucketRows({ "mil.uy": { total: 1 }, "com.uy": { total: 2 }, "zz.uy": { total: 3 } });
  assert.deepEqual(rows.map((x) => x.key), ["com.uy", "mil.uy", "zz.uy"]);
});
