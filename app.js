/* Zarpa — carga stats.json, uy_hygiene.json y public-registry.json
   (solo agregados) y renderiza el sitio. Vanilla, sin build. Todo número
   sale de los JSON; la lógica pura vive en lib.mjs y normalize.mjs, y cada
   sección en render-*.js y evolution.js. */
import * as L from "./lib.mjs?v=3";
import { $, hideSection, setAll } from "./dom.js?v=3";
import { dataUrls, todayISO, isLocal, devWarn, checkRenderedText } from "./dev.js?v=3";
import { renderHero, renderMap, renderCriticality, renderFunnel, renderPanorama, renderTransparency } from "./render-stats.js?v=3";
import { renderEvolution } from "./evolution.js?v=3";
import { renderHygiene, renderHygieneMissing, renderRegistry } from "./render-extra.js?v=3";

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
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

/* Frescura: aviso de pausa si los datos son viejos; si no, "Actualizado el …". */
function renderFreshness(d) {
  const stale = L.isStale(d.scan_date, todayISO());
  $("#stale-notice").hidden = !stale;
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
  $("#load-error").hidden = false;
  $("#stale-notice").hidden = true;
  DATA_SECTIONS.forEach(hideSection);
  document.querySelectorAll(".hero-map, .hero-kpis, .explore, #updated-line").forEach((n) => { n.hidden = true; });
  setAll(".js-scan-date-long", L.NO_DATA);
}

async function loadStats(url) {
  try {
    const d = L.normalizeStats(await getJSON(url));
    if (!d) throw new Error(`${url}: formato inesperado`);
    renderStats(d);
  } catch (e) {
    showLoadError(e);
  }
}

async function loadHygiene(url) {
  try {
    renderHygiene(await getJSON(url));
  } catch (e) {
    console.warn("[zarpa]", e.message);
    renderHygieneMissing();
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
Promise.all([loadStats(urls.stats), loadHygiene(urls.hygiene), loadRegistry("public-registry.json")])
  .then(() => { if (isLocal) checkRenderedText(); });
