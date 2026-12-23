/* Secciones que salen de stats.json (ya normalizado por lib.normalizeStats).
   Todo valor ausente se muestra como "Sin dato", nunca como 0 ni vacío. */
import * as L from "./lib.mjs?v=6";
import { UY_DEPARTMENTS } from "./geo/uy-departments.js?v=6";
import { $, el, svg, setAll, clear } from "./dom.js?v=6";
import { devWarn } from "./dev.js?v=6";
import { barRow, renderBars, MIN_BAR_RATIO } from "./bars.js?v=6";

/* Etiqueta de una clave; si la web no la conoce, avisa (solo en localhost). */
function labelOf(kind, key, known) {
  const r = L.labelFor(key, known);
  if (!r.known) devWarn(`${kind} desconocido: ${key}`);
  return r.label;
}

/* ── Hero: KPIs, mapa y chips ────────────────────────────────────── */
export function renderHero(d) {
  const f = L.funnel(d);
  $("#kpi-total").textContent = L.fmtIntN(f.total);
  $("#kpi-exposed").textContent = L.fmtIntN(f.exposed);
  setAll(".js-total", L.fmtIntN(f.total));
  setAll(".js-scan-date-long", L.fmtDateLong(d.scan_date));
}

/* Cantidad estimada: siempre con "≈", porque el departamento sale de GeoIP. */
const approx = (n) => `≈ ${L.fmtInt(n)}`;
const deptLabel = (row) => `${row.name}: ${approx(row.count)} direcciones responden (estimado)`;
const slug = (name) => L.normalizeName(name).replace(/\s+/g, "-");

/* Elegir (clic, toque o teclado) deja fijo el departamento; pasar el mouse
   solo lo muestra un momento y después vuelve al elegido. */
export function renderMap(d) {
  const rows = L.mapScale(d.by_department, d.total_devices);
  const byName = new Map(rows.map((r) => [L.normalizeName(r.name), r]));
  const map = clear($("#uy-map"));
  const pathOf = new Map();
  const chipOf = new Map();
  let selected = null;
  let active = null;

  const show = (row, name = row?.name) => {
    if (active) active.classList.remove("is-active");
    active = name ? pathOf.get(L.normalizeName(name)) ?? null : null;
    if (active) { active.classList.add("is-active"); if (map.lastChild !== active) map.append(active); }
    renderReadout(name ?? null, row, rows);
  };
  const restore = () => show(selected?.row ?? null, selected?.name);
  const select = (row, name) => {
    selected = { row, name };
    chipOf.forEach((b, r) => b.setAttribute("aria-pressed", String(r === row)));
    show(row, name);
    setupShare(row);
  };

  for (const dep of UY_DEPARTMENTS) {
    const row = byName.get(L.normalizeName(dep.name)) ?? null;
    const p = svg("path", { d: dep.path, class: `dept m${row ? row.level : 0}${row ? "" : " dept-empty"}` });
    p.append(svg("title", {}, row ? deptLabel(row) : `${dep.name}: ${L.NO_DATA}`));
    p.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") show(row, dep.name); });
    p.addEventListener("click", () => select(row, dep.name));
    pathOf.set(L.normalizeName(dep.name), p);
    map.append(p);
  }
  map.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") restore(); });
  renderChips(rows, select, chipOf);
  show(null);
  /* ?depto=salto abre la página con ese departamento ya elegido. */
  const wanted = new URLSearchParams(location.search).get("depto");
  const linked = wanted && rows.find((r) => slug(r.name) === slug(wanted));
  if (linked) {
    select(linked, linked.name);
    map.scrollIntoView({ block: "start", behavior: "instant" });
  }
}

/* Menú de compartir del teléfono; si no existe, abre WhatsApp. */
function setupShare(row) {
  const b = $("#share");
  b.hidden = !row;
  if (!row) return;
  b.textContent = `Compartir el número de ${row.name}`;
  const text = `En ${row.name} responden unas ${L.fmtInt(row.count)} direcciones de internet (número estimado). Mirá tu departamento:`;
  const url = `${location.origin}${location.pathname}?depto=${slug(row.name)}`;
  b.onclick = async () => {
    if (!navigator.share) { window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener"); return; }
    try { await navigator.share({ text, url }); } catch (e) { if (e.name !== "AbortError") devWarn(`compartir: ${e.message}`); }
  };
}

function renderReadout(name, row, rows) {
  const host = clear($("#map-readout"));
  if (rows.length === 0) { host.append(el("p", "readout-name", L.NO_DATA)); return; }
  if (!name) { host.append(el("p", "readout-name", "Elegí tu departamento para ver sus números.")); return; }
  const title = el("p", "readout-name");
  title.append("En ", el("b", null, name), row ? " responden unas" : "");
  host.append(title);
  if (!row) { host.append(el("p", "readout-rank", L.NO_DATA)); return; }
  host.append(el("p", "readout-n", L.fmtInt(row.count)), el("p", "readout-rank", `direcciones de internet (estimado) · puesto ${rows.indexOf(row) + 1} de ${rows.length} por cantidad`));
}

function renderChips(rows, select, chipOf) {
  const ul = clear($("#dept-chips"));
  for (const r of rows) {
    const b = el("button", "chip");
    b.type = "button";
    b.setAttribute("aria-label", deptLabel(r));
    b.setAttribute("aria-pressed", "false");
    b.append(el("span", "chip-name", r.name), " ", el("span", "chip-n", approx(r.count)));
    b.addEventListener("click", () => select(r, r.name));
    chipOf.set(r, b);
    const li = el("li");
    li.append(b);
    ul.append(li);
  }
}

/* ── Los números ─────────────────────────────────────────────────── */
const CRIT_META = [
  { lv: "CRITICAL", name: "Crítico", color: "coral", desc: "El nivel más alto de nuestras reglas: por ejemplo, video o control que responde sin clave, o versiones con fallas graves conocidas. No es un riesgo confirmado." },
  { lv: "HIGH", name: "Alto", color: "amber", desc: "Paneles de administración, accesos remotos y bases protegidas pero expuestas." },
  { lv: "MEDIUM", name: "Medio", color: "sky", desc: "Routers, servidores web e impresoras identificados en la red pública." },
  { lv: "LOW", name: "Bajo", color: "mint", desc: "Hosts con algún puerto abierto, sin riesgo adicional detectado." },
];

export function renderCriticality(d) {
  const deltas = L.levelDeltas(d.history);
  const bar = clear($("#critbar"));
  const cards = clear($("#crit-cards"));
  const summary = [];
  for (const m of CRIT_META) {
    const n = d.by_criticality ? d.by_criticality[m.lv] : null;
    const per = d.persistent_by_criticality ? d.persistent_by_criticality[m.lv] : null;
    summary.push(`${m.name} ${L.fmtIntN(n)}`);
    const seg = el("i", `c-bg-${m.color}`);
    seg.style.flexGrow = String(n ?? 0);
    seg.style.minWidth = n > 0 ? "6px" : "0";
    bar.append(seg);
    cards.append(critCard(m, n, per, deltas ? deltas[m.lv] : null));
  }
  bar.setAttribute("aria-label", "Reparto por criticidad: " + summary.join(", ") + ` de ${L.fmtIntN(d.total_devices)}`);
  const noise = L.noiseLevel(d.history);
  $("#noise-note").textContent =
    (noise ? `Las variaciones de un día al otro de hasta ~${L.fmtInt(noise)} activos son ruido habitual de medición. ` : "") +
    "Todos los valores son conteos agregados a nivel país.";
}

function persistentText(persistent, n) {
  if (persistent === null) return `Persistentes: ${L.NO_DATA}`;
  const share = L.pctN(persistent, n);
  return `${L.fmtInt(persistent)} persistentes` + (share === null ? "" : ` (${L.fmtPct(share, 0)})`);
}

function critCard(m, n, persistent, delta) {
  const c = el("article", `crit-card c-top-${m.color}`);
  c.append(
    el("p", `crit-tag c-${m.color}`, m.name), el("p", "crit-num", L.fmtIntN(n)),
    el("p", "crit-delta", L.deltaText(delta)),
    el("p", `crit-persist c-${m.color}`, persistentText(persistent, n)),
    el("p", "crit-desc", m.desc),
  );
  return c;
}

export function renderFunnel(d) {
  const f = L.funnel(d);
  const host = clear($("#funnel"));
  const share = (p) => (p === null ? "" : ` (${L.fmtPct(p, 0)})`);
  const frac = (p) => (p === null ? null : p / 100);
  const info = d.by_auth_state?.["unauthenticated-info"] ?? 0;
  const mostlyInfo = f.noKey !== null && info > f.noKey / 2 ? " (la mayoría solo divulga información)" : "";
  const steps = [
    { n: L.fmtIntN(f.total), label: "activos que responden", ratio: f.total === null ? null : 1, color: "mint" },
    { n: L.fmtIntN(f.known), label: `con autenticación conocida${share(f.knownPct)}`, ratio: frac(f.knownPct), color: "sky", hatchRest: true },
    { n: L.fmtIntN(f.noKey), label: `responden sin pedir clave${mostlyInfo}`, ratio: frac(f.noKeyPct), color: "amber" },
    { n: L.fmtIntN(f.exposed), label: "exponen datos o control sin pedir clave", ratio: frac(f.exposedPct), color: "coral" },
  ];
  for (const s of steps) {
    const li = el("li", "funnel-step");
    const missing = s.ratio === null || s.ratio === undefined;
    li.append(el("p", `funnel-n${s.n === L.NO_DATA ? " is-none" : ""}`, s.n));
    const track = el("span", `bar-track${s.hatchRest || missing ? " hatch" : ""}`);
    if (!missing) {
      const fill = el("i", `fill c-bg-${s.color}`);
      fill.style.width = (Math.max(s.ratio, MIN_BAR_RATIO) * 100).toFixed(2) + "%";
      track.append(fill);
    }
    track.setAttribute("aria-hidden", "true");
    li.append(track, el("p", "funnel-l", s.label));
    host.append(li);
  }
}

/* ── Panorama ────────────────────────────────────────────────────── */
const DEVICE_LABEL = {
  CAMERA: "Posibles cámaras y grabadores", EXPOSED_CAMERA: "Posibles cámaras sin clave", HOST: "Hosts sin identificar",
  WEB_SERVER: "Servidores web", NETWORK_DEVICE: "Equipos de red", EXPOSED_DATABASE: "Bases de datos",
  ROUTER: "Routers", SERVER: "Servidores", REMOTE_ACCESS: "Acceso remoto", ADMIN_PANEL: "Paneles de admin.",
  TRANSPORT_SYSTEM: "Sistemas de transporte", IOT_DEVICE: "Internet de las cosas",
  "ICS/SCADA": "Control industrial", WEB_APP: "Aplicaciones web", EXPOSED_SERVICE: "Servicios expuestos",
};
const SENSITIVE = new Set(["EXPOSED_DATABASE", "REMOTE_ACCESS", "ADMIN_PANEL", "ICS/SCADA", "EXPOSED_CAMERA", "EXPOSED_SERVICE"]);
const PORT_NAME = {
  80: "HTTP", 443: "HTTPS", 22: "SSH", 21: "FTP", 23: "Telnet", 25: "SMTP", 53: "DNS", 554: "RTSP (video)",
  81: "HTTP alt.", 3000: "HTTP alt.", 8000: "HTTP alt.", 8001: "HTTP alt.", 8002: "HTTP alt.", 8080: "HTTP alt.",
  8081: "HTTP alt.", 8443: "HTTPS alt.", 37777: "DVR", 34567: "DVR", 2000: "MikroTik", 8291: "Winbox",
  179: "BGP", 5060: "SIP (VoIP)", 3389: "RDP", 5900: "VNC", 161: "SNMP",
};
const DEVICE_ROWS = 12, BRAND_ROWS = 8, PORT_ROWS = 10;

export function renderPanorama(d) {
  const top = (list, n, fn) => (list ? list.slice(0, n).map(fn) : null);
  const plain = (x) => ({ value: x.count, valueText: L.fmtInt(x.count) });
  renderBars("#bars-device", top(d.by_device_type, DEVICE_ROWS, (x) => ({
    ...plain(x), label: labelOf("tipo de dispositivo", x.key, DEVICE_LABEL),
    flag: SENSITIVE.has(x.key) ? "sensible" : null,
  })));
  renderBars("#bars-brand", top(d.by_brand, BRAND_ROWS, (x) => ({ ...plain(x), label: x.key })), 1);
  const operators = L.operatorRowsFor(d);
  renderBars("#bars-isp", operators && operators.map((x) => ({
    label: x.label, value: x.count, valueText: L.fmtPctN(x.pct),
  })), 2);
  renderBars("#bars-port", top(d.by_port, PORT_ROWS, (x) => {
    if (!L.labelFor(x.key, PORT_NAME).known) devWarn(`puerto sin nombre: ${x.key}`);
    return { ...plain(x), label: L.portLabel(x.key, PORT_NAME) };
  }), 3);
  renderAuth(d);
  renderExposure(d);
  renderCards(d);
}

const AUTH_META = {
  unknown: { label: "desconocido", cls: "hatch" },
  public: { label: "contenido público", cls: "c-bg-sky", color: "sky" },
  required: { label: "pide autenticación", cls: "c-bg-mint", color: "mint" },
  info: { label: "divulga información", cls: "c-bg-amber", color: "amber" },
  exposed: { label: "datos o control abiertos", cls: "c-bg-coral", color: "coral" },
  other: { cls: "c-bg-lilac", color: "lilac" },
};

function renderAuth(d) {
  const host = clear($("#auth-stack"));
  const segs = L.authSegments(d.by_auth_state, d.total_devices);
  if (!segs) { host.append(el("p", "fine", L.NO_DATA)); return; }
  const stack = el("div", "stack");
  const legend = el("dl", "stack-legend");
  const metaOf = (s) => ({ ...AUTH_META[s.id], ...(s.label ? { label: s.label } : {}) });
  segs.filter((s) => s.id === "other").forEach((s) => devWarn(`estado de autenticación desconocido: ${s.rawKey}`));
  stack.setAttribute("role", "img");
  stack.setAttribute("aria-label", "Estado de autenticación: " +
    segs.map((s) => `${metaOf(s).label} ${L.fmtPctN(s.pct)}`).join(", "));
  for (const s of segs) {
    const m = metaOf(s);
    const seg = el("i", m.cls);
    seg.style.flexGrow = String(s.value);
    seg.style.minWidth = s.value > 0 ? "5px" : "0";
    stack.append(seg);
    const item = el("div");
    item.append(
      el("dt", m.color ? `c-${m.color}` : "", L.fmtInt(s.value)),
      el("dd", null, `${m.label} (${L.fmtPctN(s.pct)})`),
    );
    legend.append(item);
  }
  host.append(stack, legend);
}

function renderExposure(d) {
  const device = d.by_exposure_device;
  const source = device && Object.keys(device).length ? device : d.by_exposure;
  if (source) Object.keys(source).filter((k) => !Object.hasOwn(L.EXPOSURE_GROUP, k))
    .forEach((k) => devWarn(`exposición desconocida: ${k}`));
  const rows = source ? L.exposureRows(source) : null;
  $("#expo-sub").textContent = rows ? `· ${L.fmtInt(rows.reduce((s, r) => s + r.value, 0))} activos` : "";
  const colors = ["coral", "amber"];
  renderBars("#bars-expo", rows && rows.map((r, i) => ({
    label: r.label, value: r.value, valueText: L.fmtInt(r.value), color: colors[i % 2],
  })));
}

const CVE_PRODUCT = {
  "CVE-2017-7921": "Hikvision", "CVE-2021-36260": "Hikvision", "CVE-2024-6387": "OpenSSH",
  "CVE-2021-41773": "Apache", "CVE-2021-42013": "Apache", "CVE-2019-10149": "Exim",
  "CVE-2015-3306": "ProFTPD", "CVE-2018-14847": "MikroTik", "CVE-2021-40438": "Apache",
};
const WEBEXP_LABEL = {
  exposed_git: "Repos git expuestos", exposed_env: "Archivos .env expuestos",
  exposed_server_status: "Apache server-status", open_dir_listing: "Listados de directorio",
};

function card(title, ...children) {
  const c = el("article", "card4");
  c.append(el("h3", null, title), ...children);
  return c;
}
function stat(color, big, label) {
  const r = el("p", "stat-row");
  r.append(el("span", `stat-n c-${color}`, big), el("span", "stat-l", label));
  return r;
}

function renderCards(d) {
  clear($("#cards4")).append(dbCard(d), cveCard(d), webCard(d), externalCard(d));
}

function dbCard(d) {
  return card("Bases de datos: puerto expuesto ≠ sin credencial",
    stat("sky", L.fmtIntN(d.db_exposed), "con el puerto expuesto"),
    stat("coral", L.fmtIntN(d.db_no_cred), "responden sin pedir credencial"),
    el("p", "fine", "Solo afirmamos “sin credencial” cuando el propio motor responde sin autenticarse; nunca probamos contraseñas."));
}

function cveCard(d) {
  const ul = el("ul", "cve-list");
  for (const x of d.by_cve || []) {
    const li = el("li");
    const name = el("span", "cve-main");
    name.append(el("span", "cve-id", x.key));
    if (CVE_PRODUCT[x.key]) name.append(el("span", "cve-prod", CVE_PRODUCT[x.key]));
    li.append(name, el("span", "cve-n", L.fmtInt(x.count)));
    ul.append(li);
  }
  if (!ul.children.length) ul.append(el("li", "fine", d.by_cve ? "Sin CVE inferidas en este barrido." : L.NO_DATA));
  return card("Vulnerabilidades conocidas (CVE)", ul,
    el("p", "tag-dashed", "POSIBLE · NO CONFIRMADA"),
    el("p", "fine", "Inferidas por la versión o el modelo detectado. Nunca se explotó ninguna."));
}

function webCard(d) {
  const list = d.by_web_exposure || [];
  const note = "Repositorios git, archivos .env y otros recursos que filtran credenciales o código.";
  if (!list.length) {
    const p = el("p", "fine fine-body");
    p.append(note + " ", el("strong", null, "Sin datos en este barrido"),
      d.by_web_exposure ? ": el campo llegó vacío." : ": el campo no vino en los datos.");
    return card("Exposiciones web sensibles", el("div", "hatch hatch-block"), p);
  }
  const bars = el("div", "bars");
  L.withRatio(list.map((x) => ({ label: labelOf("exposición web", x.key, WEBEXP_LABEL), value: x.count })))
    .forEach((r) => bars.append(barRow({ label: r.label, valueText: L.fmtInt(r.value), ratio: r.ratio, color: "coral", flag: "sensible" })));
  return card("Exposiciones web sensibles", bars, el("p", "fine", note));
}

function externalCard(d) {
  const e = d.external;
  if (!e) return card("Fuera de Uruguay · aparte", el("p", "fine", "Sin datos en este barrido."));
  const crit = e.by_criticality ? e.by_criticality.CRITICAL : null;
  const web = (e.by_device_type || []).find((x) => x.key === "WEB_SERVER");
  const port = (e.by_port || [])[0];
  const webShare = web ? L.pctN(web.count, e.total_devices) : null;
  const parts = [];
  if (webShare !== null) parts.push(`${L.fmtPct(webShare, 0)} son servidores web`);
  if (port) parts.push(`el puerto más frecuente es el ${port.key}`);
  return card("Fuera de Uruguay · aparte",
    stat("lilac", L.fmtIntN(e.total_devices), crit === null ? "activos" : `activos · ${L.fmtInt(crit)} críticos`),
    el("p", "fine fine-body",
      "Rangos que se geolocalizan en Uruguay pero están asignados fuera (CDN, nubes)." +
      (parts.length ? ` ${parts.join(" y ")}.` : "") + " No cuentan en las cifras nacionales."));
}

/* ── Transparencia ───────────────────────────────────────────────── */
const HONEYPOT_CLASS_LABEL = { honeypot_suspected: "sospechosos de honeypot", multi_service_real: "multiservicio real" };
const ACCEPT_ALL_NOTE = "patrones de aceptación generalizada de conexiones. No son honeypots ni equipos confirmados.";

function setStat(node, text) {
  node.textContent = text;
  node.classList.toggle("unk-none", text === L.NO_DATA);
}

function acceptAllCopy(a) {
  if (!a) {
    return { big: L.NO_DATA, text: `Segmentos /24 e IP agregadas con ${ACCEPT_ALL_NOTE} Todavía no están en los datos publicados.` };
  }
  const ips = a.ips === null ? "" : ` y ${L.fmtInt(a.ips)} IP agregadas`;
  return { big: L.fmtIntN(a.segments), text: `segmentos /24${ips} con ${ACCEPT_ALL_NOTE}` };
}

/* Clases de honeypot con valores: solo conteos, nunca IP. null si no hay nada que mostrar. */
function honeypotClassLine(byClass) {
  const items = Object.entries(byClass || {}).filter(([, n]) => n > 0)
    .map(([k, n]) => `${labelOf("clase de honeypot", k, HONEYPOT_CLASS_LABEL)} ${L.fmtInt(n)}`);
  return items.length ? `Clases observadas: ${items.join(" · ")}.` : null;
}

export function renderTransparency(d) {
  const f = L.funnel(d);
  const unknownAuth = f.total !== null && f.known !== null ? L.pctN(f.total - f.known, f.total) : null;
  setStat($("#unk-auth"), L.fmtPctN(unknownAuth, 0));
  setStat($("#unk-dept"), L.fmtIntN(L.unassigned(d)));
  const copy = acceptAllCopy(d.accept_all);
  setStat($("#unk-honey"), copy.big);
  $("#unk-honey-text").textContent = copy.text;
  const line = honeypotClassLine(d.by_honeypot_class);
  const classes = $("#unk-classes");
  classes.hidden = line === null;
  classes.textContent = line || "";
}
