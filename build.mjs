// Genera dist/ (SPEC-2026-041): HTML con las cifras, JSON-LD, sitemap y solo
// los archivos de una lista cerrada. Uso: node build.mjs
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile, chmod } from "node:fs/promises";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { facts } from "./facts.mjs";
import { isoDate, normalizeHygiene, normalizeStats } from "./normalize.mjs";
import { sanitizeHygiene } from "./hygiene-privacy.mjs";

/* Todo lo que se publica además de index.html, sitemap.xml y uy_hygiene.json. */
const COPIED = [
  "CNAME", "404.html", "favicon.svg", "og.png", "robots.txt", "stats.json",
  "public-registry.json", "style.css",
  "app.js", "bars.js", "dev.js", "dom.js", "evolution.js", "registry.js",
  "render-extra.js", "render-stats.js", "lib.mjs", "normalize.mjs", "facts.mjs",
  "fonts/montserrat-latin.woff2", "fonts/OFL.txt", "geo/uy-departments.js",
];
/* Páginas de texto: solo cifras y fecha, sin Dataset propio. */
const PAGES = ["ciberataques-uruguay/index.html"];
export const PUBLISHED = [...COPIED, ...PAGES, "index.html", "sitemap.xml", "uy_hygiene.json"];

const NO_DATA_TEXT = "Sin dato";
const DATASET_EXPOSURE = "https://radar.anderkitty.com/#dataset-exposicion";
const DATASET_MAIL = "https://radar.anderkitty.com/#dataset-correo";

/* ── HTML ──────────────────────────────────────────────────────── */
const FACT_ELEMENT = /<([a-z][\w-]*)(\s[^<>]*?(?<=\s)data-fact="([^"]*)"[^<>]*)>([^<]*)<\/\1>/gi;
const FACT_TAG = /<[a-z][^<>]*\sdata-fact\s*=/gi;

const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function fillFacts(html, values) {
  const tags = html.match(FACT_TAG)?.length ?? 0;
  if (tags === 0) throw new Error("index.html no tiene ningún data-fact");
  let filled = 0;
  const out = html.replace(FACT_ELEMENT, (_, tag, attrs, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`data-fact desconocido: "${key}"`);
    filled++;
    const text = values[key] ?? (key === "gapNote" ? "" : NO_DATA_TEXT);
    return `<${tag}${attrs}>${escapeHtml(text)}</${tag}>`;
  });
  if (filled !== tags) throw new Error("hay un data-fact en un elemento que no contiene solo texto");
  return out;
}

/* ── JSON-LD ───────────────────────────────────────────────────── */
const JSON_LD = /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g;

function property(name, value, description) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return { "@type": "PropertyValue", name, value, ...(description && { description }) };
}

/* En un mapa presente, una clave ausente vale 0. */
const sumKeys = (map, keys) => (map ? keys.reduce((s, k) => s + (map[k] ?? 0), 0) : null);

function exposureFields(stats) {
  const auth = stats.by_auth_state;
  const types = stats.by_device_type;
  const history = stats.history ?? [];
  const variables = [
    property("Activos accesibles desde internet", stats.total_devices),
    property("Activos que responden sin pedir clave", auth && Object.entries(auth)
      .filter(([k]) => k.startsWith("unauthenticated-")).reduce((s, [, n]) => s + n, 0)),
    property("Activos que exponen datos o control sin pedir clave",
      sumKeys(auth, ["unauthenticated-data", "unauthenticated-control"])),
    property("Posibles cámaras", types && (types.find((x) => x.key === "CAMERA")?.count ?? 0),
      "Inferidas por puerto, título o tecnología; no confirmadas."),
    property("Bases de datos con el puerto expuesto", stats.db_exposed),
    property("Bases de datos que responden sin credencial", stats.db_no_cred),
  ].filter(Boolean);
  return {
    dateModified: stats.scan_date,
    ...(history.length > 0 && { temporalCoverage: `${history[0].date}/${history.at(-1).date}` }),
    variableMeasured: variables,
  };
}

function mailFields(hygiene) {
  const all = hygiene?.overall;
  const date = isoDate(hygiene?.generated);
  return {
    ...(date && { dateModified: date }),
    variableMeasured: [
      property("Dominios .uy medidos", all?.total),
      property("Dominios con SPF", all?.with_spf),
      property("Dominios que aplican DMARC", all?.dmarc_enforced),
    ].filter(Boolean),
  };
}

export function enrichJsonLd(html, stats, hygiene) {
  const blocks = [...html.matchAll(JSON_LD)];
  if (blocks.length !== 1) throw new Error("index.html debe tener un único bloque JSON-LD");
  const data = JSON.parse(blocks[0][2]);
  const extra = new Map([
    [DATASET_EXPOSURE, exposureFields(stats)],
    [DATASET_MAIL, mailFields(hygiene)],
  ]);
  const nodes = data["@graph"] ?? [];
  for (const id of extra.keys()) {
    if (!nodes.some((n) => n["@id"] === id)) throw new Error(`JSON-LD: falta el Dataset ${id}`);
  }
  const graph = nodes.map((n) => ({ ...n, ...extra.get(n["@id"]) }));
  const json = JSON.stringify({ ...data, "@graph": graph }, null, 2).replace(/</g, "\\u003c");
  return html.replace(JSON_LD, (_, open, __, close) => `${open}\n${json}\n${close}`);
}

/* La fecha de una página de texto es la del barrido que muestra. */
export function datePage(html, date) {
  const blocks = [...html.matchAll(JSON_LD)];
  if (blocks.length !== 1) throw new Error("la página debe tener un único bloque JSON-LD");
  const data = JSON.parse(blocks[0][2]);
  const nodes = data["@graph"] ?? [];
  if (!nodes.some((n) => n["@type"] === "WebPage")) throw new Error("JSON-LD: falta WebPage");
  const graph = nodes.map((n) => (n["@type"] === "WebPage" ? { ...n, dateModified: date } : n));
  const json = JSON.stringify({ ...data, "@graph": graph }, null, 2).replace(/</g, "\\u003c");
  return html.replace(JSON_LD, (_, open, __, close) => `${open}\n${json}\n${close}`);
}

/* ── Sitemap ───────────────────────────────────────────────────── */
export function setLastmod(xml, date) {
  const clean = xml.replace(/\s*<lastmod>[^<]*<\/lastmod>/g, "");
  if (!clean.includes("</loc>")) throw new Error("sitemap.xml no tiene ninguna URL");
  return clean.replace(/^([ \t]*)(<loc>[^<]*<\/loc>)/gm, `$1$2\n$1<lastmod>${date}</lastmod>`);
}

/* ── Archivos ──────────────────────────────────────────────────── */
const IMPORT = /(?:^|[\s;}])(?:import|export)\s*(?:[\w*{}\s,$]*?\bfrom\s*)?["']([^"'\n]+)["']|\bimport\s*\(\s*["']([^"'\n]+)["']/g;

/* Imports locales de un módulo, como rutas relativas a la raíz del sitio. */
export function localImports(file, source) {
  return [...source.matchAll(IMPORT)]
    .map((m) => m[1] ?? m[2])
    .filter((spec) => spec.startsWith(".") || spec.startsWith("/"))
    .map((spec) => spec.replace(/[?#].*$/, ""))
    .map((spec) => (spec.startsWith("/")
      ? spec.slice(1)
      : posix.join(posix.dirname(file), spec)));
}

async function checkImports(dir) {
  const modules = PUBLISHED.filter((f) => /\.m?js$/.test(f));
  for (const file of modules) {
    const missing = localImports(file, await readFile(join(dir, file), "utf8"))
      .find((target) => !PUBLISHED.includes(target));
    if (missing) throw new Error(`${file} importa ${missing}, que no está en dist`);
  }
}

/* ── Generación ────────────────────────────────────────────────── */
async function render(root) {
  const read = (file) => readFile(join(root, file), "utf8");
  const stats = normalizeStats(JSON.parse(await read("stats.json")));
  if (!stats?.scan_date) throw new Error("stats.json sin scan_date");
  if (!stats.total_devices) throw new Error("stats.json sin total_devices o con total 0");
  const mail = sanitizeHygiene(JSON.parse(await read("uy_hygiene.json")));
  const hygiene = normalizeHygiene(mail);
  const values = facts(stats, hygiene);
  const html = fillFacts(await read("index.html"), values);
  const pages = await Promise.all(PAGES.map(async (file) => (
    [file, datePage(fillFacts(await read(file), values), stats.scan_date)])));
  return {
    ...Object.fromEntries(pages),
    "index.html": enrichJsonLd(html, stats, hygiene),
    "sitemap.xml": setLastmod(await read("sitemap.xml"), stats.scan_date),
    "uy_hygiene.json": `${JSON.stringify(mail, null, 2)}\n`,
  };
}

async function writeSite(root, dir, generated) {
  for (const file of COPIED) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await copyFile(join(root, file), join(dir, file));
  }
  for (const [file, content] of Object.entries(generated)) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), content);
  }
}

/* Arma todo en un temporal y lo renombra al final: nunca queda un dist a medias. */
export async function build({ root, outDir = join(root, "dist") }) {
  const generated = await render(root);
  const tmp = await mkdtemp(`${resolve(outDir)}.tmp-`);
  try {
    await chmod(tmp, 0o755);
    await writeSite(root, tmp, generated);
    await checkImports(tmp);
    await rm(outDir, { recursive: true, force: true });
    await rename(tmp, outDir);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  return outDir;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  try {
    const out = await build({ root: dirname(fileURLToPath(import.meta.url)) });
    console.log(`Sitio generado en ${out}`);
  } catch (err) {
    console.error(`No se generó el sitio: ${err.message}`);
    process.exitCode = 1;
  }
}
