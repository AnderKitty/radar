/* Zarpa — carga stats.json, uy_hygiene.json y public-registry.json
   (solo agregados) y renderiza el sitio. Vanilla, sin build. Todo número
   sale de los JSON; la lógica pura vive en lib.mjs y normalize.mjs, y cada
   sección en render-*.js y evolution.js. */
import * as L from "./lib.mjs?v=6";
import { $, el, hideSection, fillFacts } from "./dom.js?v=6";
import { facts } from "./facts.mjs?v=6";
import { dataUrls, todayISO, isLocal, devWarn, checkRenderedText } from "./dev.js?v=6";
import { renderHero, renderMap, renderCriticality, renderFunnel, renderPanorama, renderTransparency } from "./render-stats.js?v=6";
import { renderEvolution } from "./evolution.js?v=6";
import { renderHygiene, renderHygieneMissing, renderRegistry } from "./render-extra.js?v=6";

const DATA_SECTIONS = ["numeros", "evolucion", "panorama", "transparencia"];

/* ── Nav: menú móvil y sección activa ────────────────────────────── */
function initNav() {
  const nav = $("#nav"), burger = $("#navBurger");
  const setOpen = (open) => {
    nav.classList.toggle("open", open);
    burger.setAttribute("aria-expanded", String(open));
    burger.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
  };
  burger.addEventListener("click", () => setOpen(!nav.classList.contains("open")));
  nav.addEventListener("click", (e) => { if (e.target.closest("a")) setOpen(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setOpen(false); });

  const links = [...nav.querySelectorAll('.nav-menu a[href^="#"]')];
  const targets = links.map((a) => $(a.getAttribute("href")));
  let queued = false;
  const update = () => {
    queued = false;
    const line = window.innerHeight * 0.35;
    let active = -1;
    targets.forEach((t, i) => { if (t && t.getBoundingClientRect().top <= line) active = i; });
    links.forEach((a, i) => {
      a.classList.toggle("on", i === active);
      if (i === active) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
    });
  };
  addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  update();
}


/* ── Carga ───────────────────────────────────────────────────────── */
async function getJSON(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

/* ── Avisos: solo existen en la página cuando corresponden ───────── */
function showStaleNotice(dateText) {
  const box = el("div", "notice");
  box.id = "stale-notice";
  box.setAttribute("role", "status");
  const dot = el("span", "notice-dot");
  dot.setAttribute("aria-hidden", "true");
  const text = el("p");
  text.append(el("b", null, "Barridos en pausa"), " · los datos son del último barrido, el ",
    el("span", "js-scan-date-long", dateText), ", y se mantienen como referencia.");
  const inner = el("div", "wrap notice-in");
  inner.append(dot, text);
  box.append(inner);
  $("#top").prepend(box);
}

function showLoadNotice() {
  const box = el("div", "wrap", "No pudimos cargar los datos del último barrido. Probá recargar en un rato.");
  box.id = "load-error";
  box.setAttribute("role", "alert");
  $("#top .hero").before(box);
}

/* Frescura: aviso de pausa si los datos son viejos; si no, "Actualizado el …". */
function renderFreshness(d) {
  const stale = L.isStale(d.scan_date, todayISO());
  if (stale) showStaleNotice(L.fmtDateLong(d.scan_date));
  const line = $("#updated-line");
  line.hidden = stale;
  line.textContent = d.scan_date ? `Actualizado el ${L.fmtDateLong(d.scan_date)}` : `Fecha del último barrido: ${L.NO_DATA}`;
}

function renderStats(d) {
  renderHero(d);
  renderFreshness(d);
  renderMap(d);
  renderCriticality(d);
  renderFunnel(d);
  renderEvolution(d);
  renderPanorama(d);
  renderTransparency(d);
  d.warnings.forEach(devWarn);
}

/* Sin stats válidos no mostramos una página a medias: solo el aviso. */
function showLoadError(error) {
  console.error("[zarpa]", error);
  $("#stale-notice")?.remove();
  showLoadNotice();
  DATA_SECTIONS.forEach(hideSection);
  document.querySelectorAll(".hero-map, .hero-kpis, .explore, #updated-line").forEach((n) => { n.hidden = true; });
}

async function loadStats(url) {
  try {
    const d = L.normalizeStats(await getJSON(url));
    if (!d) throw new Error(`${url}: formato inesperado`);
    renderStats(d);
    return d;
  } catch (e) {
    showLoadError(e);
    return null;
  }
}

async function loadHygiene(url) {
  try {
    const raw = await getJSON(url);
    renderHygiene(raw);
    return L.normalizeHygiene(raw);
  } catch (e) {
    console.warn("[zarpa]", e.message);
    renderHygieneMissing();
    return null;
  }
}

/* Las mismas frases que escribe el generador, recalculadas con los JSON vigentes. */
function renderFacts([stats, hygiene]) {
  try {
    fillFacts(facts(stats, hygiene));
  } catch (e) {
    console.error("[zarpa]", e);
    fillFacts({});
  }
}

async function loadRegistry(url) {
  try {
    renderRegistry(await getJSON(url));
  } catch (e) {
    console.warn("[zarpa]", e.message);
    hideSection("publicos");
  }
}

initNav();
const urls = dataUrls();
const data = Promise.all([loadStats(urls.stats), loadHygiene(urls.hygiene)]).then(renderFacts);
Promise.all([data, loadRegistry("public-registry.json")])
  .then(() => { if (isLocal) checkRenderedText(); });
