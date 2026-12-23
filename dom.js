/* Helpers de DOM compartidos por app.js y evolution.js. */
export const $ = (s, root = document) => root.querySelector(s);
const SVG_NS = "http://www.w3.org/2000/svg";

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function svg(tag, attrs = {}, text) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
}

export const setAll = (sel, text) => document.querySelectorAll(sel).forEach((n) => { n.textContent = text; });
export const clear = (n) => { n.replaceChildren(); return n; };

/* Oculta una sección y su enlace del menú. */
export function hideSection(id) {
  const s = $(`#${id}`);
  if (s) s.hidden = true;
  document.querySelectorAll(`.nav-menu a[href="#${id}"]`).forEach((a) => { a.hidden = true; });
}

const PLACEHOLDER = "—";

/* Rellena los huecos [data-fact]. Un null nunca pisa un valor que ya venía en
   el HTML; el hueco vacío queda en "Sin dato" (gapNote es opcional: queda vacío). */
export function fillFacts(values, root = document) {
  root.querySelectorAll("[data-fact]").forEach((n) => {
    const key = n.getAttribute("data-fact");
    const value = values[key] ?? null;
    if (value !== null) n.textContent = value;
    else if (n.textContent.trim() === PLACEHOLDER) n.textContent = key === "gapNote" ? "" : "Sin dato";
  });
}
