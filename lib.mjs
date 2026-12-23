// Funciones puras del sitio (sin DOM): formatos es-UY, embudo, KPIs de
// evolución, detección de huecos, escala del mapa y agrupaciones.
// Se importan desde app.js y se testean con `node --test`.

import { normalizeName, humanizeKey, labelFor, NO_DATA } from "./normalize.mjs?v=6";
export * from "./normalize.mjs?v=6";

export const NBSP = " ";
export const LEVELS = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
const HISTORY_KEY = { CRITICAL: "critical", HIGH: "high", MEDIUM: "medium", LOW: "low" };
const MAX_CONSECUTIVE_GAP_DAYS = 2;
const FIRST_LAST_WEEK_DAYS = 7;
export const MAX_COMPARABLE_GAP_DAYS = 7;

/* ── Formatos es-UY (manuales: no dependen del ICU del entorno) ─── */
const group = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export function fmtInt(n) {
  if (!Number.isFinite(n)) return "—";
  const r = Math.round(n);
  return (r < 0 ? "−" : "") + group(String(Math.abs(r)));
}

export function fmtDec(n, decimals = 1) {
  if (!Number.isFinite(n)) return "—";
  const [int, frac] = Math.abs(n).toFixed(decimals).split(".");
  const sign = n < 0 && Number(Math.abs(n).toFixed(decimals)) !== 0 ? "−" : "";
  return sign + group(int) + (frac ? "," + frac : "");
}

export const fmtPct = (n, decimals = 1) => fmtDec(n, decimals) + NBSP + "%";

export function fmtSigned(n) {
  if (!Number.isFinite(n)) return "—";
  return (n > 0 ? "+" : "") + fmtInt(n);
}

export const pct = (part, total) => (total > 0 ? (100 * part) / total : 0);

/* Variantes que respetan "sin dato": null en vez de un 0 inventado. */
const isNum = (n) => typeof n === "number" && Number.isFinite(n);
export const pctN = (part, total) => (isNum(part) && isNum(total) && total > 0 ? (100 * part) / total : null);
export const fmtIntN = (n) => (isNum(n) ? fmtInt(n) : NO_DATA);
export const fmtPctN = (n, decimals = 1) => (isNum(n) ? fmtPct(n, decimals) : NO_DATA);
export const fmtSignedN = (n) => (isNum(n) ? fmtSigned(n) : NO_DATA);

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
  "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function parseISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}

export function fmtDateLong(iso) {
  const p = parseISO(iso);
  return p ? `${p.d} de ${MONTHS[p.m - 1]} de ${p.y}` : NO_DATA;
}

export function fmtMonthLabel(iso, withYear) {
  const p = parseISO(iso);
  if (!p) return "";
  return MONTHS[p.m - 1].slice(0, 3) + (withYear ? ` ’${String(p.y).slice(2)}` : "");
}

export function fmtDateShort(iso) {
  const p = parseISO(iso);
  return p ? `${p.d} ${MONTHS[p.m - 1].slice(0, 3)}` : "—";
}

export function fmtDayMonth(iso) {
  const p = parseISO(iso);
  return p ? `${p.d} de ${MONTHS[p.m - 1]}` : "—";
}

export function daysBetween(isoA, isoB) {
  const a = parseISO(isoA), b = parseISO(isoB);
  if (!a || !b) return NaN;
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 864e5);
}

/* ── Criticidad: deltas y persistentes ─────────────────────────── */
export function levelDeltas(history) {
  if (!Array.isArray(history) || history.length < 2) return null;
  const prev = history[history.length - 2];
  const last = history[history.length - 1];
  const out = {};
  for (const lv of LEVELS) {
    const k = HISTORY_KEY[lv];
    out[lv] = Number.isFinite(last[k]) && Number.isFinite(prev[k]) ? last[k] - prev[k] : null;
  }
  return out;
}

export function deltaText(delta) {
  if (delta == null) return "sin barrido anterior para comparar";
  if (delta === 0) return "= sin cambios vs. barrido anterior";
  return `${fmtSigned(delta)} vs. barrido anterior`;
}

/* ── Embudo ────────────────────────────────────────────────────── */
export function sumAuth(byAuth, predicate) {
  return Object.entries(byAuth || {})
    .filter(([k]) => predicate(k))
    .reduce((s, [, v]) => s + v, 0);
}

/* Cada paso es null si falta el dato del que depende. */
export function funnel(stats) {
  const total = stats.total_devices ?? null;
  const auth = stats.by_auth_state ?? null;
  const known = total !== null && auth ? Math.max(0, total - (auth.unknown || 0)) : null;
  const noKey = auth ? sumAuth(auth, (k) => k.startsWith("unauthenticated-")) : null;
  const exposed = auth ? (auth["unauthenticated-control"] || 0) + (auth["unauthenticated-data"] || 0) : null;
  const share = (n) => (total !== null ? pctN(n, total) : null);
  return {
    total, known, noKey, exposed,
    knownPct: share(known), noKeyPct: share(noKey), exposedPct: share(exposed),
  };
}

/* ── Evolución ─────────────────────────────────────────────────── */
/* Cambios conocidos en cómo medimos; solo se dibujan si caen en el rango. */
export const ANNOTATIONS = [
  { date: "2026-07-23", kind: "cobertura", label: "cambio de cobertura" },
  { date: "2026-08-26", kind: "reglas", label: "¿cambio de reglas?" },
];

export const STALE_DAYS = 3;
export const DAILY_CHART_MAX_ROWS = 90;
const WEEK_DAYS = 7;

/* ¿Los datos son más viejos que STALE_DAYS? today = "YYYY-MM-DD". */
export function isStale(scanDate, today) {
  const days = daysBetween(scanDate, today);
  return Number.isFinite(days) && days > STALE_DAYS;
}

export function findGaps(history, maxDays = MAX_CONSECUTIVE_GAP_DAYS) {
  const gaps = [];
  for (let i = 1; i < (history || []).length; i++) {
    const days = daysBetween(history[i - 1].date, history[i].date);
    if (days > maxDays) gaps.push({ from: history[i - 1].date, to: history[i].date, days, index: i });
  }
  return gaps;
}

export function annotationsInRange(annotations, history) {
  if (!history || history.length === 0) return [];
  const first = history[0].date, last = history[history.length - 1].date;
  return annotations.filter((a) => a.date >= first && a.date <= last);
}

const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

function mondayOf(iso) {
  const p = parseISO(iso);
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d));
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % WEEK_DAYS));
  return t.toISOString().slice(0, 10);
}

/* Con más de DAILY_CHART_MAX_ROWS filas, una por semana ISO (clave: su lunes)
   con el promedio de activos y de críticos. `span` es el ancho en días. */
export function groupByWeek(history) {
  const weeks = new Map();
  for (const h of history || []) {
    const key = mondayOf(h.date);
    weeks.set(key, [...(weeks.get(key) || []), h]);
  }
  return [...weeks.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, rows]) => ({
    date, span: WEEK_DAYS, n: rows.length,
    total: mean(rows.map((r) => r.total)),
    critical: mean(rows.map((r) => r.critical).filter(isNum)),
  }));
}

export function chartSeries(history) {
  const h = history || [];
  if (h.length <= DAILY_CHART_MAX_ROWS) {
    return { weekly: false, rows: h.map((r) => ({ ...r, span: 1, n: 1 })), gapDays: MAX_CONSECUTIVE_GAP_DAYS };
  }
  return { weekly: true, rows: groupByWeek(h), gapDays: WEEK_DAYS };
}

/* Primera fila de cada mes, para rotular el eje en el gráfico semanal. */
export function monthTicks(rows) {
  const out = [];
  let lastMonth = "";
  rows.forEach((r, i) => {
    const month = r.date.slice(0, 7);
    if (month === lastMonth) return;
    lastMonth = month;
    out.push({ date: r.date, label: fmtMonthLabel(r.date, i === 0 || r.date.slice(5, 7) === "01") });
  });
  return out;
}

function consecutiveDeltas(history) {
  const out = [];
  for (let i = 1; i < history.length; i++) {
    if (daysBetween(history[i - 1].date, history[i].date) > MAX_CONSECUTIVE_GAP_DAYS) continue;
    out.push({ date: history[i].date, delta: history[i].total - history[i - 1].total, i });
  }
  return out;
}

export function biggestJump(history) {
  const ds = consecutiveDeltas(history || []);
  if (ds.length === 0) return null;
  const top = ds.reduce((a, b) => (b.delta > a.delta ? b : a));
  if (top.delta <= 0) return null;
  const prev = history[top.i - 1], cur = history[top.i];
  const lowDelta = isNum(cur.low) && isNum(prev.low) ? cur.low - prev.low : null;
  return { date: top.date, delta: top.delta, lowShare: lowDelta == null ? null : lowDelta / top.delta };
}

export function criticalWeekAverages(history) {
  if (!history || history.length === 0) return null;
  const firstDate = history[0].date, lastDate = history[history.length - 1].date;
  const crit = (rows) => mean(rows.map((h) => h.critical).filter(isNum));
  const first = crit(history.filter((h) => daysBetween(firstDate, h.date) < FIRST_LAST_WEEK_DAYS));
  const last = crit(history.filter((h) => daysBetween(h.date, lastDate) < FIRST_LAST_WEEK_DAYS));
  return first === null || last === null ? null : { first, last };
}

export function persistentShare(stats) {
  const map = stats.persistent_by_criticality;
  if (!map) return null;
  const vals = Object.values(map);
  if (vals.some((v) => v === null)) return null;
  return pctN(vals.reduce((s, v) => s + v, 0), stats.total_devices);
}

/* Ruido habitual: percentil 90 del |cambio diario|, sin el mayor salto,
   redondeado a la centena. */
export function noiseLevel(history) {
  const ds = consecutiveDeltas(history || []).map((d) => Math.abs(d.delta));
  if (ds.length < 3) return null;
  const sorted = [...ds].sort((a, b) => a - b).slice(0, -1);
  const p90 = sorted[Math.min(sorted.length - 1, Math.floor(0.9 * sorted.length))];
  return Math.round(p90 / 100) * 100;
}

const LOW_SHARE_MIN = 0.8;

/* Textos narrativos de los KPI de Evolución: cada afirmación solo si los datos
   (y una anotación) la sostienen; si no, un texto neutro. */
export function evolutionKpis(stats, annotations = ANNOTATIONS) {
  const history = stats.history || [];
  const annots = annotationsInRange(annotations, history);
  return {
    jump: jumpKpi(history, annots),
    critical: criticalKpi(history, annots),
    persistent: persistentKpi(stats),
  };
}

function jumpKpi(history, annots) {
  const j = biggestJump(history);
  if (!j) return null;
  const lowMostly = j.lowShare !== null && j.lowShare >= LOW_SHARE_MIN;
  const coverage = annots.some((a) => a.kind === "cobertura" && a.date === j.date);
  return {
    big: fmtSigned(j.delta),
    text: `activos el ${fmtDayMonth(j.date)}` + (lowMostly ? ", casi todos de nivel bajo" : "") +
      (coverage ? ": un cambio de cobertura, no crecimiento." : ". Es el mayor salto entre barridos consecutivos."),
  };
}

/* Con un período sin barridos en el medio no se compara lo de antes con lo de después. */
function criticalKpi(history, annots) {
  if (findGaps(history, MAX_COMPARABLE_GAP_DAYS).length > 0) return latestCriticalKpi(history);
  const w = criticalWeekAverages(history);
  if (!w) return null;
  const rules = annots.some((a) => a.kind === "reglas") && w.last < w.first;
  return {
    big: `${fmtInt(w.first)} → ${fmtInt(w.last)}`,
    text: "promedio de críticos: primera semana vs. última." +
      (rules ? " La baja ocurre en un día: hasta revisar las reglas, no es remediación demostrada." : ""),
  };
}

function latestCriticalKpi(history) {
  const last = history[history.length - 1].critical;
  if (!isNum(last)) return null;
  return {
    big: fmtInt(last),
    text: "críticos en el último barrido. No los comparamos con los de antes porque hubo un período sin barridos.",
  };
}

function persistentKpi(stats) {
  return {
    big: fmtPctN(persistentShare(stats), 0),
    text: "de los activos son persistentes. Medir remediaciones y recaídas requiere nuevos campos en el exportador.",
  };
}

/* ── Mapa ──────────────────────────────────────────────────────── */
const MAP_LEVELS = 4;

/* Nivel 0..3 por escala logarítmica del % de activos. */
export function mapScale(byDepartment, total) {
  if (!(total > 0)) return [];
  const rows = (byDepartment || [])
    .filter((d) => d.count > 0)
    .map((d) => ({ name: d.key, count: d.count, pct: pct(d.count, total) }))
    .sort((a, b) => b.count - a.count);
  if (rows.length === 0) return [];
  const logs = rows.map((r) => Math.log10(r.pct));
  const lo = Math.min(...logs), hi = Math.max(...logs);
  const span = hi - lo || 1;
  return rows.map((r, i) => ({
    ...r,
    level: Math.min(MAP_LEVELS - 1, Math.floor(((logs[i] - lo) / span) * MAP_LEVELS)),
  }));
}

/* Activos sin departamento: incluye los nombres que no casaron. null si falta dato. */
export function unassigned(stats) {
  if (!Array.isArray(stats.by_department) || !isNum(stats.total_devices)) return null;
  const assigned = stats.by_department.reduce((s, d) => s + d.count, 0);
  return Math.max(0, stats.total_devices - assigned);
}

/* ── Agrupaciones para las barras ──────────────────────────────── */
export function withRatio(rows) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return rows.map((r) => ({ ...r, ratio: max > 0 ? r.value / max : 0 }));
}

const GENERIC_OPERATORS = (name) => normalizeName(name) === "uruguay" || /^lacnic/i.test(name);
const CORP_SUFFIX = /[,\s]+(s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?|sociedad anonima|international|\.com)\.?$/i;
const MAX_OPERATOR_LABEL = 26;

/* ANTEL queda en mayúsculas; cualquier otro nombre TODO EN MAYÚSCULAS pasa a título. */
export function prettyOperator(name) {
  const s = normalizeName(name);
  if (s.includes("telecomunicaciones") || s.includes("antel")) return "ANTEL";
  if (s.includes("telefonica") || s.includes("movistar")) return "Movistar";
  if (s.includes("amazon")) return "Amazon";
  if (/\bclaro\b|america movil|\bamx\b/.test(s)) return "Claro";
  let out = String(name).replace(CORP_SUFFIX, "").replace(CORP_SUFFIX, "").trim();
  if (out === out.toUpperCase()) out = out.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return out.length > MAX_OPERATOR_LABEL ? out.slice(0, MAX_OPERATOR_LABEL - 1) + "…" : out;
}

/* Operadores agrupados (p. ej. dos ASN de Amazon) como % del total. */
export function operatorRows(byIsp, total, limit = 8) {
  const merged = new Map();
  for (const x of byIsp || []) {
    if (GENERIC_OPERATORS(x.key)) continue;
    const label = prettyOperator(x.key);
    const prev = merged.get(label) || { count: 0, asn: 0 };
    merged.set(label, { count: prev.count + x.count, asn: prev.asn + 1 });
  }
  return [...merged.entries()]
    .map(([label, v]) => ({
      label: v.asn > 1 ? `${label} (${v.asn} ASN)` : label,
      count: v.count, pct: pctN(v.count, total),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

/* by_isp_detail es la fuente si trae datos (ya viene normalizado, y el % es
   sobre total_devices); si no, by_isp con el mapeo de prettyOperator. */
export function operatorRowsFor(stats, limit = 8) {
  const detail = stats.by_isp_detail;
  const source = detail && detail.length > 0
    ? detail.map((x) => ({ key: x.isp, count: x.total }))
    : stats.by_isp;
  return source ? operatorRows(source, stats.total_devices, limit) : null;
}

export const EXPOSURE_GROUP = {
  CAMERA: "Posibles cámaras", EXPOSED_CAMERA: "Posibles cámaras", EXPOSED_DATABASE: "Bases de datos",
  WEB_SERVER: "Servidores web", "ICS/SCADA": "Control industrial",
  EXPOSED_SERVICE: "Servicios varios", IOT_DEVICE: "Internet de las cosas",
  REMOTE_ACCESS: "Acceso remoto", ADMIN_PANEL: "Paneles de admin.", SERVER: "Servidores",
  "unauthenticated-control": "Control abierto", "unauthenticated-data": "Datos abiertos",
  "unauthenticated-info": "Información divulgada",
};

export function exposureRows(byExposureDevice) {
  const acc = new Map();
  for (const [k, v] of Object.entries(byExposureDevice || {})) {
    const label = labelFor(k, EXPOSURE_GROUP).label;
    acc.set(label, (acc.get(label) || 0) + v);
  }
  return [...acc.entries()].map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

/* Segmentos de la barra apilada de autenticación (orden fijo). Un estado que
   la web no conoce suma un segmento propio con texto legible, nunca se pierde. */
const KNOWN_AUTH = new Set(["unknown", "public-content", "auth-required",
  "unauthenticated-info", "unauthenticated-control", "unauthenticated-data"]);

export function authSegments(byAuth, total) {
  if (!byAuth) return null;
  const a = byAuth;
  const exposed = (a["unauthenticated-control"] || 0) + (a["unauthenticated-data"] || 0);
  const segs = [
    { id: "unknown", value: a.unknown || 0 },
    { id: "public", value: a["public-content"] || 0 },
    { id: "required", value: a["auth-required"] || 0 },
    { id: "info", value: a["unauthenticated-info"] || 0 },
    { id: "exposed", value: exposed },
    ...Object.entries(a).filter(([k]) => !KNOWN_AUTH.has(k))
      .map(([k, v]) => ({ id: "other", label: humanizeKey(k).toLowerCase(), value: v, rawKey: k })),
  ];
  return segs.map((s) => ({ ...s, pct: pctN(s.value, total) }));
}

/* ── Higiene de correo ─────────────────────────────────────────── */
export const OTHER_UY_LABEL = "Otros dominios .uy";
export const OTHER_UY_MIN_DOMAINS = 10;

export function hygieneRates(b) {
  const t = b && isNum(b.total) ? b.total : null;
  return {
    total: t,
    spf: pctN(b?.with_spf, t), spfEnforced: pctN(b?.spf_enforced, t),
    dmarc: pctN(b?.with_dmarc, t), dmarcEnforced: pctN(b?.dmarc_enforced, t),
  };
}

const BUCKET_ORDER = ["com.uy", "gub.uy", "edu.uy", "org.uy", "net.uy", "mil.uy"];

/* Ordena terminaciones; NO filtra. La web usa hygieneTable(), que sí. */
export function bucketRows(byBucket) {
  const keys = Object.keys(byBucket || {});
  const ordered = [
    ...BUCKET_ORDER.filter((k) => keys.includes(k)),
    ...keys.filter((k) => !BUCKET_ORDER.includes(k)).sort(),
  ];
  return ordered.map((k) => ({ key: k, ...hygieneRates(byBucket[k]) }));
}

/* Filas de la tabla de correo a partir de normalizeHygiene(): lista blanca y
   "Otros dominios .uy", cada una solo si suma OTHER_UY_MIN_DOMAINS o más (si no,
   solo entra en el Total) y la fila Total. Nunca lleva el nombre de otra categoría. */
export function hygieneTable(norm) {
  if (!norm || !norm.overall) return null;
  const rows = norm.buckets.filter((b) => b.total >= OTHER_UY_MIN_DOMAINS)
    .map((b) => ({ key: b.key, ...hygieneRates(b) }));
  if (norm.other && norm.other.total >= OTHER_UY_MIN_DOMAINS) {
    rows.push({ key: OTHER_UY_LABEL, ...hygieneRates(norm.other) });
  }
  return { rows, total: { key: "Total", ...hygieneRates(norm.overall) } };
}
