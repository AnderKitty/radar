/* Sección Evolución: gráfico de activos y críticos, y KPIs narrativos.
   Hasta 90 filas el gráfico es diario; con más, una barra por semana ISO. */
import * as L from "./lib.mjs?v=6";
import { $, el, svg, clear, hideSection } from "./dom.js?v=6";

const ANNOT_ROW = 15;
const CHART = { W: 1000, H: 310, left: 62, right: 8, top: 44, base: 214, maxGridLines: 8 };

export function renderEvolution(d) {
  const h = d.history || [];
  if (h.length < 2) { hideSection("evolucion"); return; }
  const series = L.chartSeries(h);
  const annots = L.annotationsInRange(L.ANNOTATIONS, h);
  $("#evo-lede").textContent =
    `${L.fmtInt(h.length)} barridos entre el ${L.fmtDayMonth(h[0].date)} y el ${L.fmtDayMonth(h[h.length - 1].date)}. ` +
    (series.weekly ? "Cada barra es el promedio de activos de una semana; los puntos, el de críticos. "
      : "Las barras son los activos; los puntos, los críticos. ") +
    (annots.length ? "Las líneas punteadas marcan cambios en cómo medimos, no en Internet." : "");
  $("#evo-cap").textContent =
    "El eje de activos no empieza en cero: sirve para ver la variación, no la proporción." +
    (series.weekly ? " Con tantos barridos, el gráfico agrupa por semana ISO (promedio) y rotula por mes." : "");
  drawEvoChart(clear($("#evo-chart")), series, annots);
  renderEvoKpis(d);
}

/* Paso del eje: 1, 2 o 5 por potencia de 10 (10 mil para ~70 mil activos). */
function axisStep(max) {
  const raw = Math.max(max, 1) / CHART.maxGridLines;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
}

const axisLabel = (v) => (v >= 1000 ? `${L.fmtDec(v / 1000, v % 1000 ? 1 : 0)} mil` : L.fmtInt(v));

function chartGeometry(rows) {
  const { W, H, left, right, top, base } = CHART;
  const last = rows[rows.length - 1];
  const spanDays = L.daysBetween(rows[0].date, last.date) + last.span;
  const step = rows[0].span;
  const totals = rows.map((x) => x.total);
  const unit = axisStep(Math.max(...totals));
  const floor = Math.floor((Math.min(...totals) * 0.85) / unit) * unit;
  const ceil = Math.ceil(Math.max(...totals) / unit) * unit;
  const slot = (W - left - right) / (spanDays / step);
  const dayX = (date) => left + ((L.daysBetween(rows[0].date, date) + 0.5) / step) * slot;
  return {
    W, H, left, base, top, slot, floor, ceil, unit,
    x: (row) => dayX(row.date) + ((row.span - 1) / 2 / step) * slot,
    dayX,
    y: (v) => base - ((v - floor) / (ceil - floor)) * (base - top),
  };
}

/* Con un período sin barridos, el resumen no enfrenta el primer valor con el último. */
function chartLabel({ rows, weekly }) {
  const first = rows[0], last = rows[rows.length - 1];
  const what = `Activos por ${weekly ? "semana" : "barrido"}`;
  const range = L.findGaps(rows, L.MAX_COMPARABLE_GAP_DAYS).length
    ? ` entre el ${L.fmtDateShort(first.date)} y el ${L.fmtDateShort(last.date)}, con un período sin barridos`
    : `: de ${L.fmtInt(first.total)} el ${L.fmtDateShort(first.date)} a ${L.fmtInt(last.total)} el ${L.fmtDateShort(last.date)}`;
  return `${what}${range}. Los puntos marcan los críticos.`;
}

function drawEvoChart(host, series, annots) {
  const rows = series.rows;
  const g = chartGeometry(rows);
  const s = svg("svg", { viewBox: `0 0 ${g.W} ${g.H}`, class: "evo-svg", role: "img", "aria-label": chartLabel(series) });
  for (let v = g.floor + g.unit; v <= g.ceil; v += g.unit) {
    s.append(svg("line", { x1: g.left, x2: g.W - 8, y1: g.y(v), y2: g.y(v), class: "grid" }));
    s.append(svg("text", { x: g.left - 10, y: g.y(v) + 4, class: "axis", "text-anchor": "end" }, axisLabel(v)));
  }
  s.append(svg("line", { x1: g.left, x2: g.W - 8, y1: g.base, y2: g.base, class: "baseline" }));
  drawGaps(s, rows, series.gapDays, g, series.weekly);
  drawBarsAndDots(s, rows, g, series.weekly);
  s.append(svg("text", { x: g.left - 10, y: g.base + 40, class: "axis", "text-anchor": "end" }, "críticos"));
  drawTimeLabels(s, rows, g, series.weekly);
  drawAnnotations(s, annots, g, series.weekly);
  host.append(s, srTable(rows, series.weekly));
}

function drawGaps(s, rows, gapDays, g, weekly) {
  for (const gap of L.findGaps(rows, gapDays)) {
    const a = rows[gap.index - 1], b = rows[gap.index];
    const x0 = g.x(a) + g.slot / 2, x1 = g.x(b) - g.slot / 2;
    s.append(svg("rect", { x: x0, y: g.top - 6, width: x1 - x0, height: g.H - g.top - 30, class: "gap-rect" }));
    s.append(svg("text", { x: (x0 + x1) / 2, y: weekly ? g.top + 8 : g.H - 8, class: "axis", "text-anchor": "middle" }, "sin barridos"));
  }
}

function drawTimeLabels(s, rows, g, weekly) {
  const ticks = weekly
    ? L.monthTicks(rows).map((t) => ({ x: g.dayX(t.date), text: t.label }))
    : [{ x: g.x(rows[0]), text: L.fmtDateShort(rows[0].date) }];
  for (const t of ticks) {
    s.append(svg("text", { x: t.x, y: g.H - 8, class: "axis", "text-anchor": "start" }, t.text));
  }
}

function barTitle(p, weekly) {
  const crit = Number.isFinite(p.critical) ? ` · ${L.fmtInt(p.critical)} críticos` : "";
  return weekly
    ? `Semana del ${L.fmtDateShort(p.date)} (${L.fmtInt(p.n)} barridos, promedio): ${L.fmtInt(p.total)} activos${crit}`
    : `${L.fmtDateShort(p.date)}: ${L.fmtInt(p.total)} activos${crit}`;
}

function drawBarsAndDots(s, rows, g, weekly) {
  const crits = rows.map((x) => x.critical).filter(Number.isFinite);
  const cMax = Math.max(1, ...crits), cMin = Math.min(...crits);
  const bw = Math.max(2, g.slot * 0.62);
  rows.forEach((p, i) => {
    const x = g.x(p);
    const bar = svg("rect", { x: x - bw / 2, y: g.y(p.total), width: bw, height: g.base - g.y(p.total), rx: 1.5,
      class: i === rows.length - 1 ? "bar bar-last" : "bar" });
    bar.append(svg("title", {}, barTitle(p, weekly)));
    s.append(bar);
    if (!Number.isFinite(p.critical)) return;
    const t = cMax === cMin ? 0.5 : (p.critical - cMin) / (cMax - cMin);
    s.append(svg("circle", { cx: x, cy: g.base + 38, r: (2.5 + t * 4).toFixed(2), class: "dot" }));
  });
}

/* Diario: etiqueta arriba (o abajo si cae a la derecha). Semanal: siempre arriba,
   apiladas, para no pisar el rótulo de meses. */
function drawAnnotations(s, annots, g, weekly) {
  annots.forEach((a, i) => {
    const x = g.dayX(a.date);
    s.append(svg("line", { x1: x, x2: x, y1: 24, y2: g.base + 46, class: "annot" }));
    const right = x > g.W * 0.7;
    const bottom = right && !weekly;
    s.append(svg("text", { x: bottom ? x + 4 : x + 6, y: bottom ? g.H - 8 : 22 + (weekly ? i * ANNOT_ROW : 0), class: "annot-t",
      "text-anchor": bottom ? "end" : "start" }, `${L.fmtDateShort(a.date)} · ${a.label}`));
  });
}

function srTable(rows, weekly) {
  const t = el("table", "sr-only");
  t.append(el("caption", null, weekly ? "Promedio semanal de activos y críticos" : "Activos y críticos por barrido"));
  const head = el("tr");
  [weekly ? "Semana del" : "Fecha", "Activos", "Críticos"].forEach((x) => head.append(el("th", null, x)));
  t.append(head);
  for (const p of rows) {
    const tr = el("tr");
    [p.date, L.fmtInt(p.total), L.fmtIntN(p.critical)].forEach((x) => tr.append(el("td", null, x)));
    t.append(tr);
  }
  return t;
}

const KPI_COLORS = { jump: "sky", critical: "coral", persistent: "mint" };

function renderEvoKpis(d) {
  const host = clear($("#evo-kpis"));
  const kpis = L.evolutionKpis(d);
  for (const [name, color] of Object.entries(KPI_COLORS)) {
    const k = kpis[name];
    if (!k) continue;
    const a = el("article", "evo-kpi");
    a.append(el("p", `evo-kpi-n c-${color}`, k.big), el("p", null, k.text));
    host.append(a);
  }
}
