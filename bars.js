/* Barras horizontales con el valor en texto. */
import * as L from "./lib.mjs?v=3";
import { $, el, clear } from "./dom.js?v=3";

export const PALETTE = ["lilac", "sky", "mint", "amber", "coral"];
export const MIN_BAR_RATIO = 0.012;

export function barRow({ label, valueText, ratio, color, flag, hatch }) {
  const row = el("div", "bar-row");
  const lab = el("span", "bar-label", label);
  if (flag) lab.append(" ", el("span", "flag", flag));
  const track = el("span", "bar-track");
  const fill = el("i", `fill c-bg-${color}${hatch ? " hatch" : ""}`);
  fill.style.width = (Math.max(ratio, ratio > 0 ? MIN_BAR_RATIO : 0) * 100).toFixed(2) + "%";
  track.append(fill);
  row.append(lab, track, el("span", "bar-val", valueText));
  return row;
}

/* rows null = sin dato; [] = el campo llegó vacío. */
export function renderBars(sel, rows, colorOffset = 0) {
  const host = clear($(sel));
  if (rows === null) { host.append(el("p", "fine", L.NO_DATA)); return; }
  if (rows.length === 0) { host.append(el("p", "fine", "Sin elementos en este barrido.")); return; }
  L.withRatio(rows).forEach((r, i) => host.append(barRow({
    ...r, color: r.color || PALETTE[(i + colorOffset) % PALETTE.length],
  })));
}
