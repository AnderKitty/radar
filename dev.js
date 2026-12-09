/* Modo de prueba: solo existe en localhost. En producción nada de esto actúa. */
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const FIXTURE_NAME = /^[a-z0-9-]+$/;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const BAD_TEXT = /NaN|undefined|Infinity|\bnull\b/g;
const CONTEXT_CHARS = 30;

export const isLocal = LOCAL_HOSTS.has(location.hostname);
const query = () => new URLSearchParams(location.search);

/* Aviso en consola, una sola vez por mensaje, solo en localhost. */
const seen = new Set();
export function devWarn(message) {
  if (!isLocal || seen.has(message)) return;
  seen.add(message);
  console.warn(`[zarpa] ${message}`);
}

/* Nombre válido de ?data=<nombre>, o null (siempre null fuera de localhost). */
export function fixtureName() {
  if (!isLocal) return null;
  const name = query().get("data");
  if (name === null) return null;
  if (!FIXTURE_NAME.test(name)) { devWarn(`?data=${JSON.stringify(name)} inválido (usar ^[a-z0-9-]+$)`); return null; }
  return name;
}

/* Fuente de cada JSON: hygiene-* reemplaza a uy_hygiene.json; el resto, a stats.json. */
export function dataUrls() {
  const name = fixtureName();
  const fixture = name && `test/fixtures/${name}.json`;
  const isHygiene = name !== null && name.startsWith("hygiene-");
  return {
    stats: fixture && !isHygiene ? fixture : "stats.json",
    hygiene: fixture && isHygiene ? fixture : "uy_hygiene.json",
  };
}

/* Fecha de hoy (YYYY-MM-DD); en localhost se puede fijar con ?today=. */
export function todayISO() {
  const forced = isLocal ? query().get("today") : null;
  return forced && ISO_DAY.test(forced) ? forced : new Date().toISOString().slice(0, 10);
}

/* Busca texto roto en la página renderizada y lo hace imposible de pasar por alto. */
export function checkRenderedText() {
  if (!isLocal) return;
  const text = document.body.textContent;
  const hits = [...text.matchAll(BAD_TEXT)].map((m) =>
    text.slice(Math.max(0, m.index - CONTEXT_CHARS), m.index + m[0].length + CONTEXT_CHARS).replace(/\s+/g, " "));
  if (hits.length === 0) return;
  console.error("[zarpa] texto inválido en la página:", hits);
  const banner = document.createElement("div");
  banner.id = "qa-banner";
  banner.setAttribute("role", "alert");
  banner.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;background:#c00;color:#fff;" +
    "padding:10px 16px;font:600 14px/1.4 sans-serif";
  banner.textContent = `QA: la página muestra NaN/undefined/Infinity/null (${hits.length}). Ver consola.`;
  document.body.prepend(banner);
}
