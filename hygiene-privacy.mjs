// SPEC-2026-040: ningún grupo publicado de uy_hygiene.json tiene menos de 10
// dominios ni lleva el nombre de un dominio. Segunda barrera tras domhygiene.
import { HYGIENE_WHITELIST } from "./normalize.mjs";

export const MIN_GROUP_DOMAINS = 10;
export const OTHER_KEY = "otros";
const FIELDS = ["total", "with_spf", "spf_enforced", "with_dmarc", "dmarc_enforced"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/* Falla cerrado: un conteo inválido haría mentir a las sumas. */
function counts(value) {
  if (!isObj(value) || !FIELDS.every((f) => Number.isInteger(value[f]) && value[f] >= 0)) {
    throw new Error("uy_hygiene.json: grupo con conteos ausentes o inválidos");
  }
  return Object.fromEntries(FIELDS.map((f) => [f, value[f]]));
}

const sum = (list) => Object.fromEntries(
  FIELDS.map((f) => [f, list.reduce((s, c) => s + c[f], 0)]),
);

function group(byBucket) {
  const entries = Object.entries(byBucket).map(([key, value]) => {
    const name = key.trim().toLowerCase();
    return [HYGIENE_WHITELIST.includes(name) ? name : OTHER_KEY, counts(value)];
  });
  const names = [...new Set(entries.map(([name]) => name))].sort();
  return names.map((name) => [name, sum(entries.filter(([n]) => n === name).map(([, c]) => c))]);
}

export function sanitizeHygiene(raw) {
  if (!isObj(raw) || !isObj(raw.by_bucket)) throw new Error("uy_hygiene.json: falta by_bucket");
  const published = group(raw.by_bucket).filter(([, c]) => c.total >= MIN_GROUP_DOMAINS);
  if (published.length === 0) {
    throw new Error("uy_hygiene.json: ningún grupo llega al mínimo, no se publica");
  }
  const overall = sum(published.map(([, c]) => c));
  return {
    generated: raw.generated,
    total_domains: overall.total,
    overall,
    by_bucket: Object.fromEntries(published),
  };
}
