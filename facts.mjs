// Textos de las cifras del sitio. Puro: lo usan build.mjs (al generar el HTML)
// y el navegador, así los dos escriben exactamente lo mismo.
// Recibe stats y hygiene ya normalizados; un dato ausente queda en null.
import {
  fmtInt, fmtPct, pctN, fmtDateLong, fmtDayMonth, findGaps, funnel, isoDate,
} from "./lib.mjs?v=6";

const GAP_NOTE_MIN_DAYS = 7;
const INFO_STATE = "unauthenticated-info";

const isNum = (n) => typeof n === "number" && Number.isFinite(n);
const int = (n) => (isNum(n) ? fmtInt(n) : null);
const share = (part, total) => {
  const p = pctN(part, total);
  return p === null ? null : fmtPct(p, 0);
};
const dateLong = (value) => (isoDate(value) ? fmtDateLong(value) : null);

/* En un mapa presente, una clave ausente vale 0 (Go no emite claves sin conteo). */
const sumKeys = (map, keys) => (map ? keys.reduce((s, k) => s + (map[k] ?? 0), 0) : null);
const listCount = (list, key) => (list ? list.find((x) => x.key === key)?.count ?? 0 : null);

/* Aviso del mayor período sin barridos; null si no hubo ninguno largo. */
function gapNote(history) {
  const gaps = findGaps(history, GAP_NOTE_MIN_DAYS);
  if (gaps.length === 0) return null;
  const { from, to } = gaps.reduce((a, b) => (b.days > a.days ? b : a));
  const start = from.slice(0, 4) === to.slice(0, 4) ? fmtDayMonth(from) : fmtDateLong(from);
  return `No hubo barridos entre el ${start} y el ${fmtDateLong(to)}, así que no hay datos de ese período.`;
}

function exposureFacts(stats) {
  const total = stats?.total_devices ?? null;
  const auth = stats?.by_auth_state ?? null;
  const steps = stats ? funnel(stats) : {};
  return {
    total: int(total),
    noKey: int(steps.noKey),
    infoOnly: int(sumKeys(auth, [INFO_STATE])),
    exposed: int(steps.exposed),
    critical: int(stats?.by_criticality?.CRITICAL),
    unknownAuthPct: share(sumKeys(auth, ["unknown"]), total),
    possibleCameras: int(listCount(stats?.by_device_type, "CAMERA")),
    camerasNoKey: int(sumKeys(stats?.by_exposure_device, ["CAMERA", "EXPOSED_CAMERA"])),
    dbExposed: int(stats?.db_exposed),
    dbNoCred: int(stats?.db_no_cred),
  };
}

function historyFacts(stats) {
  const history = stats?.history ?? [];
  return {
    scanDateLong: dateLong(stats?.scan_date),
    firstScanLong: dateLong(history[0]?.date),
    sweeps: history.length > 0 ? fmtInt(history.length) : null,
    gapNote: gapNote(history),
  };
}

function hygieneFacts(hygiene) {
  const all = hygiene?.overall ?? null;
  const total = all?.total ?? null;
  return {
    hygTotal: int(total),
    hygSpfPct: share(all?.with_spf, total),
    hygDmarcPct: share(all?.with_dmarc, total),
    hygDmarcEnforcedPct: share(all?.dmarc_enforced, total),
    hygDateLong: dateLong(hygiene?.generated),
  };
}

export function facts(stats, hygiene) {
  return Object.freeze({
    ...exposureFacts(stats),
    ...historyFacts(stats),
    ...hygieneFacts(hygiene),
  });
}
