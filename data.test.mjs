import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import * as L from "./lib.mjs";
import { fillFacts } from "./dom.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const fixture = (name) => read(`./test/fixtures/${name}.json`);
const norm = (name) => L.normalizeStats(fixture(name));

/* ── normalizeStats ───────────────────────────────────────────── */
test("stats-full: todos los campos del contrato quedan con dato", () => {
  const d = norm("stats-full");
  const missing = Object.entries(d).filter(([k, v]) => v === null && k !== "warnings").map(([k]) => k);
  assert.deepEqual(missing, []);
  assert.deepEqual(d.accept_all, { segments: 2, ips: 50 });
  assert.ok(d.history.some((h) => h.medium === null) && d.history.some((h) => h.medium !== null));
  assert.equal(d.history.find((h) => h.medium === null).low, null);
});

test("stats-exporter (salida real de statsgen): cada clave del exportador se normaliza", () => {
  const raw = fixture("stats-exporter");
  const d = L.normalizeStats(raw);
  for (const key of Object.keys(raw)) assert.ok(key in d, `falta ${key}`);
  assert.equal(d.total_devices, raw.total_devices);
  assert.equal(d.external.total_devices, raw.external.total_devices);
});

test("stats-min: lo que no viene es null, nunca 0", () => {
  const d = norm("stats-min");
  assert.equal(d.total_devices, 264);
  for (const k of ["by_auth_state", "accept_all", "by_honeypot_class", "by_exposure_device", "db_exposed", "db_no_cred",
    "by_device_type", "by_isp", "by_isp_detail", "by_port", "by_department", "history", "external", "persistent_by_criticality"]) {
    assert.equal(d[k], null, k);
  }
  assert.equal(L.funnel(d).known, null);
  assert.equal(L.unassigned(d), null);
  assert.equal(L.persistentShare(d), null);
  assert.equal(L.operatorRowsFor(d), null);
});

test("stats-legacy: sin accept_all queda en null", () => {
  const d = norm("stats-legacy");
  assert.equal(d.accept_all, null);
  assert.equal(d.by_honeypot_class && Object.keys(d.by_honeypot_class).length, 0);
  assert.equal(d.history.length, 56);
});

test("campo ausente, null o de tipo incorrecto es null; vacío se respeta", () => {
  const d = L.normalizeStats({
    total_devices: "70818", db_exposed: null, db_no_cred: -3, by_auth_state: {},
    by_device_type: [], by_port: [{ key: "80", count: 1 }, { key: "x", count: 1 }, { key: 99999, count: 1 }],
    by_isp_detail: "no", history: [{ date: "2026-13-40", total: 1 }, { date: "2026-07-01", total: 5 }],
    by_criticality: { CRITICAL: "7", HIGH: 3 }, external: [], accept_all: { segments: "2" },
  });
  assert.equal(d.total_devices, null);
  assert.equal(d.db_exposed, null);
  assert.equal(d.db_no_cred, null);
  assert.deepEqual(d.by_auth_state, {});
  assert.deepEqual(d.by_device_type, []);
  assert.deepEqual(d.by_port, [{ key: 80, count: 1 }]);
  assert.equal(d.by_isp_detail, null);
  assert.deepEqual(d.history, [{ date: "2026-07-01", total: 5, critical: null, high: null, medium: null, low: null }]);
  assert.deepEqual(d.by_criticality, { CRITICAL: null, HIGH: 3, MEDIUM: 0, LOW: 0 });
  assert.equal(d.external, null);
  assert.equal(d.accept_all, null);
  assert.equal(L.normalizeStats(null), null);
  assert.equal(L.normalizeStats([1]), null);
});

test("accept_all en 0 se respeta como 0", () => {
  assert.deepEqual(L.normalizeStats({ accept_all: { segments: 0, ips: 0 } }).accept_all, { segments: 0, ips: 0 });
});

/* ── Claves desconocidas ──────────────────────────────────────── */
test("humanizeKey, portLabel y labelFor dan texto legible", () => {
  assert.equal(L.humanizeKey("NEW_TYPE"), "New type");
  assert.equal(L.humanizeKey("weird-state"), "Weird state");
  assert.equal(L.humanizeKey(""), "Sin dato");
  assert.equal(L.portLabel(9999, { 80: "HTTP" }), "puerto 9999");
  assert.equal(L.portLabel(80, { 80: "HTTP" }), "80 · HTTP");
  assert.deepEqual(L.labelFor("NEW_TYPE", { A: "a" }), { label: "New type", known: false });
  assert.deepEqual(L.labelFor("toString", { A: "a" }), { label: "Tostring", known: false });
});

test("stats-unknown: estados y exposiciones desconocidos no se pierden ni quedan en blanco", () => {
  const d = norm("stats-unknown");
  const segs = L.authSegments(d.by_auth_state, d.total_devices);
  const other = segs.filter((s) => s.id === "other");
  assert.deepEqual(other.map((s) => s.label), ["weird state"]);
  assert.ok(other.every((s) => s.label.trim() !== ""));
  assert.equal(segs.reduce((s, x) => s + x.value, 0), Object.values(d.by_auth_state).reduce((s, v) => s + v, 0));
  const labels = L.exposureRows(d.by_exposure_device).map((r) => r.label);
  assert.ok(labels.includes("New exposure"));
  assert.ok(labels.every((l) => l.trim() !== ""));
});

test("departamentos: se emparejan sin tildes ni mayúsculas ni 'Departamento de'", () => {
  const d = norm("stats-unknown");
  const byName = Object.fromEntries(d.by_department.map((x) => [x.key, x.count]));
  assert.deepEqual(byName, { Montevideo: 100, "Paysandú": 20, "Río Negro": 10, Canelones: 40 });
  assert.equal(L.departmentKey("Departamento de Paysandú"), "paysandu");
  assert.equal(d.warnings.length, 2);
  assert.ok(d.warnings.some((w) => w.includes("Atlantida")));
  // lo que no casó suma a "sin departamento asignado"
  assert.equal(L.unassigned(d), 264 - 170);
});

test("DEPARTMENT_NAMES coincide con los 19 del mapa", () => {
  const geo = readFileSync(new URL("./geo/uy-departments.js", import.meta.url), "utf8");
  const names = [...geo.matchAll(/"name":"([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual([...L.DEPARTMENT_NAMES].sort(), names);
});

/* ── Operadores ───────────────────────────────────────────────── */
test("operadores: by_isp_detail es la fuente y el % es sobre total_devices", () => {
  const d = norm("stats-full");
  const rows = L.operatorRowsFor(d);
  assert.equal(rows[0].label, "ANTEL");
  assert.equal(rows[0].pct, (100 * d.by_isp_detail[0].total) / d.total_devices);
  assert.ok(rows.some((r) => r.label === "Zonamerica"));
  assert.ok(rows.every((r) => r.label !== "Uruguay"));
});

test("operadores: sin by_isp_detail (o vacío) se usa by_isp", () => {
  const d = norm("stats-unknown");
  assert.deepEqual(L.operatorRowsFor(d).map((r) => r.label), ["ANTEL", "Zonamerica", "Otro Proveedor"]);
  const empty = { ...d, by_isp_detail: [] };
  assert.equal(L.operatorRowsFor(empty)[0].label, "ANTEL");
  assert.equal(L.prettyOperator("ZONAMERICA"), "Zonamerica");
  assert.equal(L.prettyOperator("ANTEL"), "ANTEL");
});

test("operadores: sin total_devices el % es null y se muestra 'Sin dato'", () => {
  const rows = L.operatorRowsFor({ by_isp: [{ key: "ZONAMERICA", count: 5 }], total_devices: null });
  assert.equal(rows[0].pct, null);
  assert.equal(L.fmtPctN(rows[0].pct), "Sin dato");
});

/* ── Correo: lista blanca y supresión ─────────────────────────── */
const hygieneOf = (buckets, overall = { total: 100, with_spf: 1, spf_enforced: 1, with_dmarc: 1, dmarc_enforced: 1 }) =>
  L.hygieneTable(L.normalizeHygiene({ overall, by_bucket: buckets }));
const c = (total) => ({ total, with_spf: 0, spf_enforced: 0, with_dmarc: 0, dmarc_enforced: 0 });

test("correo: solo la lista blanca, en orden, y 'Otros dominios .uy' si suma 10 o más", () => {
  const t = L.hygieneTable(L.normalizeHygiene(fixture("hygiene-direct")));
  assert.deepEqual(t.rows.map((r) => r.key),
    ["com.uy", "gub.uy", "edu.uy", "org.uy", "net.uy", "Otros dominios .uy"]);
  assert.equal(t.rows.at(-1).total, 10);
  assert.equal(t.total.total, 3160);
});

test("correo: con menos de 10 dominios sueltos no hay fila 'Otros', solo entra en el Total", () => {
  const t = hygieneOf({ "com.uy": c(50), "ejemplo-cinco.uy": c(1), "otro.uy": c(8) });
  assert.deepEqual(t.rows.map((r) => r.key), ["com.uy"]);
  assert.equal(t.total.total, 100);
  assert.equal(hygieneOf({ "a.uy": c(4), "b.uy": c(6) }).rows.at(-1).key, "Otros dominios .uy");
  assert.equal(hygieneOf({ "a.uy": c(4), "b.uy": c(5) }).rows.length, 0);
});

test("correo: nunca aparece el nombre de una categoría fuera de la lista blanca", () => {
  const norm = L.normalizeHygiene(fixture("hygiene-direct"));
  const table = L.hygieneTable(norm);
  const shown = JSON.stringify({ norm, table });
  for (const leaked of ["ejemplo-uno", "ejemplo-dos", "ejemplo-tres", "ejemplo-cuatro", '"uy"', "ejemplo-cinco"]) {
    assert.ok(!shown.includes(leaked), leaked);
  }
  const real = L.hygieneTable(L.normalizeHygiene(read("./uy_hygiene.json")));
  assert.ok(real.rows.every((r) => L.HYGIENE_WHITELIST.includes(r.key)));
});

test("correo: claves en mayúsculas o con espacios cuentan como la terminación; datos rotos dan null", () => {
  assert.equal(hygieneOf({ " COM.UY ": c(15) }).rows[0].key, "com.uy");
  assert.equal(L.hygieneTable(L.normalizeHygiene(null)), null);
  assert.equal(L.hygieneTable(L.normalizeHygiene({ by_bucket: {} })), null);
  const t = hygieneOf({ "com.uy": { total: 15, with_spf: "x" } });
  assert.equal(t.rows[0].spf, null);
  assert.equal(L.fmtPctN(t.rows[0].spf, 0), "Sin dato");
});

/* ── Textos condicionales ─────────────────────────────────────── */
const day = (d, total, low, extra = {}) => ({ date: d, total, critical: 10, high: 20, medium: 30, low, ...extra });
const jumpHist = [day("2026-07-21", 100, 20), day("2026-07-22", 102, 21), day("2026-07-23", 200, 119)];
const COVERAGE = [{ date: "2026-07-23", kind: "cobertura", label: "x" }];

test("KPI salto: 'casi todos de nivel bajo' solo con LOW >= 80 % y low en ambas filas", () => {
  assert.match(L.evolutionKpis({ history: jumpHist }, []).jump.text, /casi todos de nivel bajo/);
  const smallLow = [jumpHist[0], jumpHist[1], day("2026-07-23", 200, 60)];
  assert.doesNotMatch(L.evolutionKpis({ history: smallLow }, []).jump.text, /casi todos/);
  const noLow = jumpHist.map((r, i) => (i === 1 ? { ...r, low: null } : r));
  assert.doesNotMatch(L.evolutionKpis({ history: noLow }, []).jump.text, /casi todos/);
});

test("KPI salto: 'cambio de cobertura' solo si la fecha coincide con una anotación de cobertura", () => {
  const withCov = L.evolutionKpis({ history: jumpHist }, COVERAGE).jump.text;
  assert.match(withCov, /un cambio de cobertura, no crecimiento/);
  assert.doesNotMatch(withCov, /mayor salto/);
  const other = L.evolutionKpis({ history: jumpHist }, [{ date: "2026-07-22", kind: "cobertura", label: "x" }]).jump.text;
  assert.match(other, /mayor salto entre barridos consecutivos/);
  const wrongKind = L.evolutionKpis({ history: jumpHist }, [{ date: "2026-07-23", kind: "reglas", label: "x" }]).jump.text;
  assert.doesNotMatch(wrongKind, /cobertura/);
});

test("KPI críticos: la frase de reglas solo con anotación de reglas dentro del rango", () => {
  const h = Array.from({ length: 20 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 7, 10 + i)).toISOString().slice(0, 10);
    return day(date, 100, 1, { critical: date < "2026-08-26" ? 90 : 5 });
  });
  const rules = [{ date: "2026-08-26", kind: "reglas", label: "x" }];
  assert.match(L.evolutionKpis({ history: h }, rules).critical.text, /hasta revisar las reglas/);
  assert.doesNotMatch(L.evolutionKpis({ history: h }, []).critical.text, /reglas/);
  assert.doesNotMatch(L.evolutionKpis({ history: h }, [{ date: "2027-01-01", kind: "reglas", label: "x" }]).critical.text, /reglas/);
  assert.match(L.evolutionKpis({ history: h }, []).critical.text, /promedio de críticos: primera semana vs\. última/);
});

test("KPI críticos: sin críticos en el historial no hay KPI ni 0 inventado", () => {
  const h = [day("2026-08-24", 1, 1, { critical: null }), day("2026-08-25", 1, 1, { critical: null })];
  assert.equal(L.evolutionKpis({ history: h }, []).critical, null);
  assert.equal(L.criticalWeekAverages(h), null);
});

test("KPI persistentes: 'Sin dato' si falta el mapa", () => {
  assert.equal(L.evolutionKpis({ history: jumpHist, total_devices: 10 }).persistent.big, "Sin dato");
});

test("aviso de pausa: más de STALE_DAYS días", () => {
  assert.equal(L.STALE_DAYS, 3);
  assert.equal(L.isStale("2026-09-07", "2026-12-09"), true);
  assert.equal(L.isStale("2026-12-06", "2026-12-09"), false);
  assert.equal(L.isStale("2026-12-05", "2026-12-09"), true);
  assert.equal(L.isStale(null, "2026-12-09"), false);
});

/* ── Historial largo ──────────────────────────────────────────── */
test("hasta 90 filas el gráfico es diario; con más, semanal", () => {
  const daily = L.chartSeries(norm("stats-full").history);
  assert.equal(daily.weekly, false);
  assert.equal(daily.rows.length, 52);
  const ninety = Array.from({ length: 90 }, (_, i) => day(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), 100, 1));
  assert.equal(L.chartSeries(ninety).weekly, false);
  assert.equal(L.chartSeries([...ninety, day("2026-06-01", 100, 1)]).weekly, true);
});

test("400 filas: una por semana ISO (lunes), con promedios y huecos", () => {
  const h = norm("stats-long").history;
  assert.equal(h.length, 400);
  const s = L.chartSeries(h);
  assert.equal(s.weekly, true);
  assert.ok(s.rows.length < 70 && s.rows.length > 50);
  assert.ok(s.rows.every((r) => new Date(`${r.date}T00:00:00Z`).getUTCDay() === 1));
  assert.equal(s.rows.reduce((n, r) => n + r.n, 0), 400);
  const wk = s.rows.find((r) => r.date === "2026-07-20");
  const inWeek = h.filter((r) => r.date >= "2026-07-20" && r.date <= "2026-07-26");
  assert.equal(wk.total, inWeek.reduce((a, r) => a + r.total, 0) / inWeek.length);
  assert.equal(wk.critical, inWeek.reduce((a, r) => a + r.critical, 0) / inWeek.length);
  // los dos cortes del fixture (3 semanas y 4 días) siguen viéndose como huecos
  const gaps = L.findGaps(s.rows, s.gapDays);
  assert.ok(gaps.length >= 1);
  assert.ok(gaps.some((g) => g.from < "2026-03-02" && g.to > "2026-03-22"));
});

test("400 filas: etiquetas por mes y anotaciones dentro del rango", () => {
  const h = norm("stats-long").history;
  const ticks = L.monthTicks(L.chartSeries(h).rows);
  assert.equal(ticks[0].label, "oct ’25");
  assert.ok(ticks.some((t) => t.label === "ene ’26"));
  assert.ok(ticks.length >= 13);
  assert.equal(L.annotationsInRange(L.ANNOTATIONS, h).length, 2);
  const k = L.evolutionKpis({ history: h, total_devices: 1 });
  assert.match(k.jump.text, /cambio de cobertura/);
  assert.match(k.critical.text, /período sin barridos/);
});

test("groupByWeek: una semana con críticos nulos promedia solo los presentes", () => {
  const w = L.groupByWeek([day("2026-07-20", 10, 1, { critical: null }), day("2026-07-21", 20, 1, { critical: 4 })]);
  assert.equal(w.length, 1);
  assert.equal(w[0].critical, 4);
  assert.equal(w[0].total, 15);
});

/* ── Ningún texto roto ────────────────────────────────────────── */
const BAD = /NaN|undefined|Infinity|\bnull\b/;

test("con datos mínimos ningún texto de lib contiene NaN, undefined, Infinity ni null", () => {
  for (const name of ["stats-min", "stats-legacy", "stats-unknown", "stats-full"]) {
    const d = norm(name);
    const f = L.funnel(d);
    const texts = [
      L.fmtIntN(f.total), L.fmtIntN(f.known), L.fmtPctN(f.knownPct), L.fmtIntN(f.exposed), L.fmtIntN(L.unassigned(d)),
      L.fmtPctN(L.persistentShare(d)), L.fmtDateLong(d.scan_date), L.deltaText(null),
      ...(L.authSegments(d.by_auth_state, d.total_devices) || []).flatMap((s) => [s.label || "", L.fmtPctN(s.pct)]),
      ...(L.operatorRowsFor(d) || []).map((r) => `${r.label} ${L.fmtPctN(r.pct)}`),
      ...Object.values(L.evolutionKpis(d)).flatMap((k) => (k ? [k.big, k.text] : [])),
      ...L.mapScale(d.by_department, d.total_devices).map((r) => `${r.name} ${r.level} ${r.pct}`),
    ];
    for (const t of texts) assert.doesNotMatch(String(t), BAD, `${name}: ${t}`);
  }
});

test("mapScale sin total no genera NaN", () => {
  assert.deepEqual(L.mapScale([{ key: "Salto", count: 3 }], null), []);
});

/* ── Privacidad ───────────────────────────────────────────────── */
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
const IPV6 = /(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4})?|::[0-9a-f]{1,4}/i;

function* strings(v) {
  if (typeof v === "string") yield v;
  else if (Array.isArray(v)) for (const x of v) yield* strings(x);
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { yield k; yield* strings(x); }
}

const fixtureNames = readdirSync(new URL("./test/fixtures/", import.meta.url)).filter((n) => n.endsWith(".json"));
const published = ["./stats.json", "./uy_hygiene.json", "./public-registry.json"];

test("privacidad: ninguna IPv4 ni IPv6 en los JSON publicados ni en los fixtures", () => {
  const files = [...published, ...fixtureNames.map((n) => `./test/fixtures/${n}`)];
  assert.ok(fixtureNames.length >= 7);
  for (const f of files) {
    for (const s of strings(read(f))) {
      assert.doesNotMatch(s, IPV4, `${f}: ${s}`);
      assert.doesNotMatch(s, IPV6, `${f}: ${s}`);
    }
  }
});

test("privacidad (aviso): categorías de correo fuera de la lista blanca en los JSON de entrada", (t) => {
  for (const f of ["./uy_hygiene.json", "./test/fixtures/hygiene-direct.json"]) {
    const outside = Object.keys(read(f).by_bucket).filter((k) => !L.HYGIENE_WHITELIST.includes(k));
    if (outside.length) t.diagnostic(`${f}: ${outside.length} categoría(s) fuera de la lista blanca; la tabla no las muestra.`);
  }
});

/* ── index.html y huecos ──────────────────────────────────────── */
const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const FACT_KEYS = ["total", "noKey", "infoOnly", "exposed", "critical", "unknownAuthPct", "scanDateLong",
  "firstScanLong", "sweeps", "gapNote", "possibleCameras", "camerasNoKey", "dbExposed", "dbNoCred", "hygTotal",
  "hygSpfPct", "hygDmarcPct", "hygDmarcEnforcedPct", "hygDateLong"];
const FACT_HOLE = /<(\w+)\b[^>]*\bdata-fact="([^"]*)"[^>]*>—<\/\1>/g;
const attrValues = (name) => [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, "g"))].map((m) => m[1]);

test("index.html: cada hueco es de solo texto, con '—' y una clave del contrato", () => {
  const holes = [...html.matchAll(FACT_HOLE)];
  assert.equal(holes.length, attrValues("data-fact").length);
  for (const [, , key] of holes) assert.ok(FACT_KEYS.includes(key), key);
});

test("index.html: fuera de los huecos no queda ningún '—' como contenido", () => {
  const text = html.replace(FACT_HOLE, "").replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "").replace(/<[^>]*>/g, " ");
  assert.ok(!text.includes("—"));
});

test("index.html: sin 'pasivo', sin avisos de pausa o error y sin incidentes", () => {
  assert.doesNotMatch(html, /pasiv/i);
  assert.doesNotMatch(html, /Barridos en pausa|No pudimos cargar/i);
  assert.doesNotMatch(html, /midinero/i);
});

test("index.html: un solo h1, ids únicos y anclas internas que existen", () => {
  assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
  const ids = attrValues("id");
  assert.equal(new Set(ids).size, ids.length);
  for (const href of attrValues("href").filter((h) => h.startsWith("#"))) {
    assert.ok(ids.includes(href.slice(1)), href);
  }
});

test("index.html: la FAQ responde si Zarpa muestra ciberataques", () => {
  assert.match(html, /<summary>¿Zarpa muestra ciberataques\?<\/summary><p>No\./);
});

test("fillFacts: un null no pisa un valor presente; el hueco vacío dice 'Sin dato'", () => {
  const node = (key, textContent) => ({ textContent, getAttribute: () => key });
  const nodes = [node("total", "—"), node("exposed", "80"), node("critical", "—"), node("gapNote", "—")];
  fillFacts({ total: "10", exposed: null, critical: null, gapNote: null }, { querySelectorAll: () => nodes });
  assert.deepEqual(nodes.map((n) => n.textContent), ["10", "80", "Sin dato", ""]);
});

test("KPI críticos: con un período sin barridos de más de 7 días no compara", () => {
  const before = [day("2026-09-01", 100, 1, { critical: 90 }), day("2026-09-02", 100, 1, { critical: 90 })];
  const kpiAfter = (date) => L.evolutionKpis({ history: [...before, day(date, 100, 1, { critical: 5 })] }, []).critical;
  assert.equal(kpiAfter("2026-12-12").big, "5");
  assert.match(kpiAfter("2026-12-12").text, /No los comparamos/);
  assert.match(kpiAfter("2026-09-09").big, /→/);
  assert.equal(kpiAfter("2026-09-10").big, "5");
});

test("correo: una terminación de la lista blanca con 9 dominios no tiene fila; con 10, sí", () => {
  assert.equal(hygieneOf({ "mil.uy": c(9) }).rows.length, 0);
  assert.deepEqual(hygieneOf({ "mil.uy": c(10) }).rows.map((r) => r.key), ["mil.uy"]);
  assert.equal(hygieneOf({ "mil.uy": c(9) }).total.total, 100);
});
