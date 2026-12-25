import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, readdir, rm, writeFile, mkdir, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build, fillFacts, enrichJsonLd, datePage, setLastmod, localImports, PUBLISHED } from "./build.mjs";
import { sanitizeHygiene } from "./hygiene-privacy.mjs";

const REPO = dirname(fileURLToPath(import.meta.url));
const ID = "https://radar.anderkitty.com/#dataset-";
const ld = (ids = ["exposicion", "correo"]) => `<script type="application/ld+json">
${JSON.stringify({ "@graph": ids.map((n) => ({ "@type": "Dataset", "@id": ID + n })) })}
</script>`;
const HTML = `<!DOCTYPE html>${ld()}<p><span data-fact="total">—</span> <time class="x" data-fact="scanDateLong">—</time></p>`;

const readJson = async (dir, file) => JSON.parse(await readFile(join(dir, file), "utf8"));
const graphOf = (html) => JSON.parse(/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1])["@graph"];
const counts = (total) => ({ total, with_spf: 3, spf_enforced: 2, with_dmarc: 1, dmarc_enforced: 1 });

/* Copia del repo en un temporal del sistema, con HTML propio. */
async function makeRoot(t, { html = HTML, stats } = {}) {
  const root = await mkdtemp(join(tmpdir(), "zarpa-build-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const file of PUBLISHED) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await cp(join(REPO, file), join(root, file));
  }
  if (html !== null) await writeFile(join(root, "index.html"), html);
  if (stats) await writeFile(join(root, "stats.json"), JSON.stringify(stats));
  return root;
}

async function listFiles(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join("/")).sort();
}

test("dist lleva solo la lista cerrada, sin pruebas ni fixtures", async (t) => {
  const out = await build({ root: await makeRoot(t) });
  assert.deepEqual(await listFiles(out), [...PUBLISHED].sort());
  assert.ok(!(await listFiles(out)).some((f) => /test|fixtures/.test(f)));
});

test("HTML, JSON-LD y sitemap salen de stats.json", async (t) => {
  const root = await makeRoot(t);
  const out = await build({ root });
  const stats = await readJson(root, "stats.json");
  const html = await readFile(join(out, "index.html"), "utf8");
  const total = html.match(/data-fact="total">([^<]*)</)[1];
  assert.equal(total.replace(/\./g, ""), String(stats.total_devices));
  const [exposure, mail] = graphOf(html);
  assert.equal(exposure.dateModified, stats.scan_date);
  assert.equal(exposure.temporalCoverage, `${stats.history[0].date}/${stats.history.at(-1).date}`);
  assert.equal(exposure.variableMeasured[0].value, stats.total_devices);
  const hygiene = await readJson(out, "uy_hygiene.json");
  assert.equal(mail.dateModified, hygiene.generated.slice(0, 10));
  assert.equal(mail.variableMeasured[0].value, hygiene.total_domains);
  const sitemap = await readFile(join(out, "sitemap.xml"), "utf8");
  assert.ok(sitemap.includes(`<lastmod>${stats.scan_date}</lastmod>`));
  assert.ok(!sitemap.includes("changefreq"));
});

test("una generación fallida no deja dist ni temporales", async (t) => {
  const cases = [
    { stats: { total_devices: 5 } },
    { stats: { scan_date: "2026-01-01" } },
    { stats: { scan_date: "2026-01-01", total_devices: 0 } },
    { html: `${ld()}<b data-fact="inventada">—</b>` },
    { html: `${ld()}<b>sin huecos</b>` },
    { html: `${ld(["exposicion"])}<b data-fact="total">—</b>` },
  ];
  for (const options of cases) {
    const root = await makeRoot(t, options);
    await assert.rejects(build({ root }), JSON.stringify(options));
    assert.ok(!(await readdir(root)).some((f) => f.startsWith("dist")));
  }
});

test("falla si falta un archivo o un import local, y conserva el dist anterior", async (t) => {
  const root = await makeRoot(t);
  const out = await build({ root });
  await writeFile(join(root, "app.js"), 'import { x } from "./nuevo.js?v=1";\n');
  await assert.rejects(build({ root }), /nuevo\.js/);
  await rm(join(root, "og.png"));
  await assert.rejects(build({ root }), /og\.png/);
  await access(join(out, "index.html"));
});

test("fillFacts escapa, marca los datos ausentes y rechaza lo que no puede llenar", () => {
  const html = '<i data-fact="a">—</i><i data-fact="b">—</i><i data-fact="gapNote">—</i>';
  assert.equal(fillFacts(html, { a: "<x> & $1", b: null, gapNote: null }),
    '<i data-fact="a">&lt;x&gt; &amp; $1</i><i data-fact="b">Sin dato</i><i data-fact="gapNote"></i>');
  assert.throws(() => fillFacts('<i data-fact="constructor">—</i>', {}), /desconocido/);
  assert.throws(() => fillFacts('<i data-fact="a"><b>—</b></i>', { a: "1" }), /solo texto/);
  assert.throws(() => fillFacts("<i>—</i>", {}), /ningún/);
});

test("enrichJsonLd omite lo que falta y escapa <", () => {
  const html = ld().replace('"@type":"Dataset"', '"@type":"Dataset","name":"a\\u003c/script>"');
  const out = enrichJsonLd(html, { scan_date: "2026-01-02", total_devices: 7 }, null);
  const [exposure, mail] = graphOf(out);
  assert.equal(exposure.variableMeasured.length, 1);
  assert.ok(!("temporalCoverage" in exposure));
  assert.ok(!("dateModified" in mail));
  assert.equal(out.match(/<\/script>/g).length, 1);
});

test("setLastmod reemplaza la fecha anterior", () => {
  const xml = "<url>\n  <loc>https://x/</loc>\n  <lastmod>2000-01-01</lastmod>\n</url>";
  assert.equal(setLastmod(xml, "2026-01-02"),
    "<url>\n  <loc>https://x/</loc>\n  <lastmod>2026-01-02</lastmod>\n</url>");
});

test("localImports resuelve rutas locales e ignora el resto", () => {
  const source = 'import a from "node:fs";\nimport "./b.js?v=2";\nexport * from "../c.mjs";\n'
    + 'const d = await import("/d.js");\nexport const E = "Sin dato";';
  assert.deepEqual(localImports("geo/x.js", source), ["geo/b.js", "c.mjs", "d.js"]);
});

test("sanitizeHygiene: 9 se suprime, 10 se publica, sin nombres de dominio", () => {
  const raw = {
    generated: "2026-01-02T00:00:00Z", total_domains: 99,
    by_bucket: { "com.uy": counts(10), "mil.uy": counts(9), "ejemplo.uy": counts(4), "otro.uy": counts(6) },
  };
  const before = structuredClone(raw);
  const out = sanitizeHygiene(raw);
  assert.deepEqual(raw, before);
  assert.deepEqual(Object.keys(out.by_bucket), ["com.uy", "otros"]);
  assert.equal(out.by_bucket.otros.total, 10);
  assert.equal(out.total_domains, 20);
  assert.equal(out.overall.with_spf, 9);
  assert.ok(!JSON.stringify(out).includes("ejemplo"));
  assert.deepEqual(sanitizeHygiene(out), out);
});

test("sanitizeHygiene: otros chico no entra en el total; todo suprimido o inválido falla", () => {
  const out = sanitizeHygiene({ by_bucket: { "gub.uy": counts(12), "ejemplo.uy": counts(9) } });
  assert.equal(out.total_domains, 12);
  assert.ok(!("otros" in out.by_bucket));
  assert.throws(() => sanitizeHygiene({ by_bucket: { "gub.uy": counts(9) } }), /no se publica/);
  assert.throws(() => sanitizeHygiene({ by_bucket: { "gub.uy": { total: 12 } } }), /inválidos/);
  assert.throws(() => sanitizeHygiene({}), /by_bucket/);
});

/* Avisa en vez de fallar: build.mjs ya suprime al publicar, y un domhygiene viejo
   en el VPS no debe frenar la publicación de estadísticas nuevas. */
test("aviso: el uy_hygiene.json versionado cumple la supresión", async (t) => {
  const raw = await readJson(REPO, "uy_hygiene.json");
  const clean = JSON.stringify(raw) === JSON.stringify(sanitizeHygiene(raw));
  if (!clean) t.diagnostic("uy_hygiene.json tiene grupos sin suprimir: falta instalar el domhygiene nuevo en el VPS (SPEC-2026-040).");
});

test("el index.html real se genera y no quedan huecos sin llenar", async (t) => {
  const out = await build({ root: await makeRoot(t, { html: null }) });
  const html = await readFile(join(out, "index.html"), "utf8");
  for (const [, text] of html.matchAll(/data-fact="[^"]*"[^<>]*>([^<]*)</g)) assert.notEqual(text, "—");
});

test("la página de ciberataques sale con cifras, fecha y límites (SPEC-2026-042)", async (t) => {
  const root = await makeRoot(t, { html: null });
  const out = await build({ root });
  const stats = await readJson(root, "stats.json");
  const html = await readFile(join(out, "ciberataques-uruguay/index.html"), "utf8");
  const body = html.slice(html.indexOf("<main"));
  const text = body.replace(/<[^>]+>/g, "");
  assert.equal(body.match(/data-fact="total">([^<]*)</)[1].replace(/\./g, ""), String(stats.total_devices));
  assert.ok(!/data-fact="[^"]*"[^<>]*>—</.test(html));
  assert.match(body.match(/<p class="lede">([\s\S]*?)<\/p>/)[1], /^<strong>Zarpa no detecta ni cuenta ciberataques\.<\/strong>/);
  assert.match(text, /son posibles cámaras/);
  assert.ok(!/pasiv|\bhoy\b|midinero|casino|tendencia/i.test(text));
  assert.equal(graphOf(html)[0].dateModified, stats.scan_date);
  assert.ok(html.includes('rel="canonical" href="https://radar.anderkitty.com/ciberataques-uruguay/"'));
  const sitemap = await readFile(join(out, "sitemap.xml"), "utf8");
  assert.ok(sitemap.includes("<loc>https://radar.anderkitty.com/ciberataques-uruguay/</loc>"));
  assert.equal(sitemap.match(/<lastmod>/g).length, 2);
  const home = await readFile(join(out, "index.html"), "utf8");
  assert.equal(home.match(/href="\/ciberataques-uruguay\/"/g).length, 3);
});

test("datePage exige un bloque JSON-LD con WebPage", () => {
  assert.throws(() => datePage("<p></p>", "2026-01-02"), /único bloque/);
  assert.throws(() => datePage(ld(), "2026-01-02"), /falta WebPage/);
});
