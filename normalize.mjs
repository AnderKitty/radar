// Normalización de lo que publica Zarpa (stats.json y uy_hygiene.json).
// Contrato: cmd/statsgen/main.go y cmd/domhygiene/main.go del repo de Zarpa.
// Regla de oro: un campo ausente, null o de tipo incorrecto queda en null
// ("sin dato"), nunca en 0. Los mapas y listas vacíos sí se respetan.
// Sin DOM: se importa desde lib.mjs y app.js y se testea con `node --test`.

export const NO_DATA = "Sin dato";
const LEVELS = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

/* ── Texto ─────────────────────────────────────────────────────── */
export const normalizeName = (s) =>
  String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/* "NEW_TYPE" → "New type": texto legible para una clave que la web no conoce. */
export function humanizeKey(key) {
  const s = String(key ?? "").replace(/[_\-\s]+/g, " ").trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : NO_DATA;
}

/* Etiqueta de un mapa conocido, o su versión genérica legible. */
export function labelFor(key, known) {
  return Object.hasOwn(known, key) ? { label: known[key], known: true }
    : { label: humanizeKey(key), known: false };
}

export const portLabel = (port, names) =>
  names[port] ? `${port} · ${names[port]}` : `puerto ${port}`;

/* ── Primitivas ────────────────────────────────────────────────── */
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const count = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

export function isoDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof v === "string" ? v : "");
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
    ? m[0] : null;
}

/* Mapa clave→conteo. null si falta o es inválido; {} si viene vacío. */
function countMap(v) {
  if (!isObj(v)) return null;
  const entries = Object.entries(v);
  const valid = entries.filter(([k, n]) => k.trim() !== "" && count(n) !== null);
  if (entries.length > 0 && valid.length === 0) return null;
  return Object.fromEntries(valid);
}

/* Mapa por nivel de criticidad. Una clave ausente de un mapa presente vale 0
   (Go no emite claves sin conteo); una clave presente pero inválida, null. */
function levelMap(v) {
  if (!isObj(v)) return null;
  return Object.fromEntries(LEVELS.map((lv) => [lv, Object.hasOwn(v, lv) ? count(v[lv]) : 0]));
}

function keyCountList(v, keyOf = text) {
  if (!Array.isArray(v)) return null;
  return v.flatMap((x) => {
    const key = isObj(x) ? keyOf(x.key) : null;
    const n = isObj(x) ? count(x.count) : null;
    return key === null || n === null ? [] : [{ key, count: n }];
  });
}

const portKey = (v) => {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
};

/* ── Departamentos ─────────────────────────────────────────────── */
export const DEPARTMENT_NAMES = ["Artigas", "Canelones", "Cerro Largo", "Colonia", "Durazno",
  "Flores", "Florida", "Lavalleja", "Maldonado", "Montevideo", "Paysandú", "Río Negro",
  "Rivera", "Rocha", "Salto", "San José", "Soriano", "Tacuarembó", "Treinta y Tres"];

/* Sin tildes, sin mayúsculas, sin "Departamento de". */
export const departmentKey = (s) => normalizeName(s)
  .replace(/^(departamento|depto\.?|dpto\.?)\s+de(l)?\s+/, "").replace(/\s+/g, " ");

const DEPT_BY_KEY = new Map(DEPARTMENT_NAMES.map((n) => [departmentKey(n), n]));

function normalizeDepartments(list, warnings) {
  if (!list) return null;
  const sums = new Map();
  for (const { key, count: n } of list) {
    const name = DEPT_BY_KEY.get(departmentKey(key));
    if (!name) {
      warnings.push(`departamento sin emparejar: "${key}" (suma a «sin departamento asignado»)`);
      continue;
    }
    sums.set(name, (sums.get(name) || 0) + n);
  }
  return [...sums.entries()].map(([key, n]) => ({ key, count: n }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/* ── stats.json ────────────────────────────────────────────────── */
function normalizeHistory(v) {
  if (!Array.isArray(v)) return null;
  const byDate = new Map();
  for (const x of v) {
    const date = isObj(x) ? isoDate(x.date) : null;
    const total = isObj(x) ? count(x.total) : null;
    if (date === null || total === null) continue;
    byDate.set(date, {
      date, total, critical: count(x.critical), high: count(x.high),
      medium: count(x.medium), low: count(x.low),
    });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

function normalizeIspDetail(v) {
  if (!Array.isArray(v)) return null;
  return v.flatMap((x) => {
    const isp = isObj(x) ? text(x.isp) : null;
    const total = isObj(x) ? count(x.total) : null;
    return isp === null || total === null ? []
      : [{ isp, total, critical: count(x.critical), high: count(x.high), open: count(x.open) }];
  });
}

function normalizeAcceptAll(v) {
  if (!isObj(v)) return null;
  const out = { segments: count(v.segments), ips: count(v.ips) };
  return out.segments === null && out.ips === null ? null : out;
}

function normalizeExternal(v) {
  if (!isObj(v)) return null;
  return {
    total_devices: count(v.total_devices),
    by_criticality: levelMap(v.by_criticality),
    by_device_type: keyCountList(v.by_device_type),
    by_isp: keyCountList(v.by_isp),
    by_port: keyCountList(v.by_port, portKey),
  };
}

export function normalizeStats(raw) {
  if (!isObj(raw)) return null;
  const warnings = [];
  return {
    scan_date: isoDate(raw.scan_date),
    generated_at: text(raw.generated_at),
    total_devices: count(raw.total_devices),
    by_criticality: levelMap(raw.by_criticality),
    persistent_by_criticality: levelMap(raw.persistent_by_criticality),
    by_auth_state: countMap(raw.by_auth_state),
    accept_all: normalizeAcceptAll(raw.accept_all),
    by_honeypot_class: countMap(raw.by_honeypot_class),
    by_exposure: countMap(raw.by_exposure),
    by_exposure_device: countMap(raw.by_exposure_device),
    db_exposed: count(raw.db_exposed),
    db_no_cred: count(raw.db_no_cred),
    by_device_type: keyCountList(raw.by_device_type),
    by_brand: keyCountList(raw.by_brand),
    by_isp: keyCountList(raw.by_isp),
    by_port: keyCountList(raw.by_port, portKey),
    by_cve: keyCountList(raw.by_cve),
    by_department: normalizeDepartments(keyCountList(raw.by_department), warnings),
    by_web_exposure: keyCountList(raw.by_web_exposure),
    by_isp_detail: normalizeIspDetail(raw.by_isp_detail),
    history: normalizeHistory(raw.history),
    external: normalizeExternal(raw.external),
    warnings,
  };
}

/* ── uy_hygiene.json ───────────────────────────────────────────── */
/* PRIVACIDAD: domhygiene agrupa por los dos últimos labels del dominio, así
   que un dominio registrado directo bajo .uy ("ejemplo.uy") se vuelve una
   categoría con su nombre. Solo estas terminaciones llegan a la web; el resto
   se suma sin nombre y el normalizado no conserva sus claves. */
export const HYGIENE_WHITELIST = ["com.uy", "gub.uy", "edu.uy", "org.uy", "net.uy", "mil.uy"];
const HYGIENE_FIELDS = ["total", "with_spf", "spf_enforced", "with_dmarc", "dmarc_enforced"];

function hygieneCounts(v) {
  if (!isObj(v)) return null;
  const c = Object.fromEntries(HYGIENE_FIELDS.map((f) => [f, count(v[f])]));
  return c.total === null ? null : c;
}

function sumCounts(list) {
  if (list.length === 0) return null;
  return Object.fromEntries(HYGIENE_FIELDS.map((f) => [
    f, list.some((c) => c[f] === null) ? null : list.reduce((s, c) => s + c[f], 0),
  ]));
}

export function normalizeHygiene(raw) {
  if (!isObj(raw)) return null;
  const buckets = isObj(raw.by_bucket) ? raw.by_bucket : {};
  const parsed = Object.entries(buckets)
    .map(([key, v]) => [key.trim().toLowerCase(), hygieneCounts(v)])
    .filter(([, c]) => c !== null);
  const whitelisted = HYGIENE_WHITELIST.flatMap((key) => {
    const hit = parsed.find(([k]) => k === key);
    return hit ? [{ key, ...hit[1] }] : [];
  });
  const others = parsed.filter(([k]) => !HYGIENE_WHITELIST.includes(k)).map(([, c]) => c);
  return {
    generated: text(raw.generated),
    total_domains: count(raw.total_domains),
    overall: hygieneCounts(raw.overall),
    buckets: whitelisted,
    other: sumCounts(others),
  };
}
