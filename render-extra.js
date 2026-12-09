/* Secciones con fuente propia: higiene de correo y directorio abierto. */
import * as L from "./lib.mjs?v=3";
import { $, el, clear, hideSection } from "./dom.js?v=3";
import { renderBars } from "./bars.js?v=3";

/* ── Higiene de correo ───────────────────────────────────────────── */
const BUCKET_NOTE = { "gub.uy": " · Estado", "edu.uy": " · educación" };

/* Sin datos (no cargó, o llegó en otro formato): la sección dice "Sin dato" y el resto sigue. */
export function renderHygieneMissing() {
  $("#hyg-headline").textContent = L.NO_DATA;
  $("#hyg-error").hidden = false;
  document.querySelectorAll("#correo .hyg-bars, #correo .table-card").forEach((n) => { n.hidden = true; });
}

export function renderHygiene(raw) {
  const table = L.hygieneTable(L.normalizeHygiene(raw));
  if (!table) { renderHygieneMissing(); return; }
  const o = table.total;
  $("#hyg-headline").replaceChildren(
    ...(o.dmarcEnforced === null ? [L.NO_DATA] : [el("b", null, L.fmtPct(o.dmarcEnforced, 0)), " aplica DMARC"]));
  if (o.total !== null) {
    $("#hyg-lede").textContent = $("#hyg-lede").textContent.replace(/^(SPF y DMARC evitan[^.]*\.)[^.]*\./,
      `$1 Medimos de forma pasiva, solo con consultas públicas de DNS, cuántos de ${L.fmtInt(o.total)} dominios los declaran y cuántos los aplican de verdad.`);
  }
  const pair = (sel, decl, enf, nameDecl, nameEnf) => renderBars(sel, [
    { label: nameDecl, value: (decl ?? 0) / 100, valueText: L.fmtPctN(decl), color: "amber" },
    { label: nameEnf, value: (enf ?? 0) / 100, valueText: L.fmtPctN(enf), color: "mint" },
  ]);
  pair("#hyg-spf", o.spf, o.spfEnforced, "Declara SPF", "Lo aplica (-all)");
  pair("#hyg-dmarc", o.dmarc, o.dmarcEnforced, "Declara DMARC", "Lo aplica");
  const body = clear($("#hyg-rows"));
  for (const r of table.rows) body.append(hygRow(r, false));
  body.append(hygRow(table.total, true));
}

function hygRow(r, isTotal) {
  const tr = el("tr", isTotal ? "row-total" : "");
  const th = el("th", null, r.key + (BUCKET_NOTE[r.key] || ""));
  th.scope = "row";
  tr.append(th, el("td", null, L.fmtIntN(r.total)));
  [[r.spf, 0], [r.spfEnforced, 1], [r.dmarc, 0], [r.dmarcEnforced, 1]].forEach(([v, enforced]) =>
    tr.append(el("td", enforced ? "c-mint" : "", L.fmtPctN(v, 0))));
  return tr;
}

/* ── Directorio abierto ──────────────────────────────────────────── */
const CAT_LABEL = {
  camara_publica: "Cámara pública", sensor_transito: "Sensor de tránsito", alumbrado: "Alumbrado inteligente",
  riego: "Riego automático", api_municipal: "API municipal", dato_abierto: "Dato abierto", otro: "Otro",
};
const CAT_COLOR = { camara_publica: "lilac", api_municipal: "sky", dato_abierto: "mint", sensor_transito: "mint", alumbrado: "amber", riego: "mint" };
const isHttp = (u) => typeof u === "string" && /^https?:\/\//i.test(u);
const isText = (v) => typeof v === "string" && v.trim() !== "";

function registryCard(e) {
  const a = el("a", "reg-card");
  a.href = e.url; a.target = "_blank"; a.rel = "noopener noreferrer";
  const cat = CAT_LABEL[e.category] || window.Registry.categoryMeta(e.category).label;
  a.append(
    el("span", `reg-cat c-${CAT_COLOR[e.category] || "amber"}`, isText(e.department) ? `${cat} · ${e.department}` : cat),
    el("span", "reg-name", `${e.name} ↗`),
  );
  if (isText(e.operator)) a.append(el("span", "reg-op", e.operator));
  const li = el("li");
  li.append(a);
  return li;
}

/* Si no hay entradas válidas, el directorio se oculta entero. */
export function renderRegistry(raw) {
  const entries = (Array.isArray(raw) ? raw : []).filter((e) => e && isHttp(e.url) && isText(e.name));
  if (entries.length === 0) { hideSection("publicos"); return; }
  const ul = clear($("#reg-list"));
  entries.forEach((e) => ul.append(registryCard(e)));
  const dates = entries.map((e) => e.verified_at).filter(isText).sort();
  if (dates.length) {
    $("#reg-lede").textContent = `Recursos que el Estado y otros operadores ya publican como abiertos: datos, APIs y cámaras de acceso libre. Verificados a mano el ${L.fmtDateLong(dates[dates.length - 1])}, sin equipos personales.`;
  }
}
