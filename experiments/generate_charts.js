// Generador de graficas SVG a partir de results/summary.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRoutingContext } from '../common/geometry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const RESULTS_DIR = path.join(ROOT_DIR, 'results');
const DATASETS_DIR = path.join(ROOT_DIR, 'datasets');

const ALGS = [
  { key: 'exact_bb', label: 'Branch & Bound (exact_bb)', color: '#1F4E79', dash: '', marker: 'circle' },
  { key: 'geo_heuristic', label: 'Heurística Geométrica (geo_heuristic)', color: '#2E7D32', dash: '6,3', marker: 'square' },
  { key: 'metaheuristic', label: 'Metaheurística MOSA (metaheuristic)', color: '#B71C1C', dash: '2,2', marker: 'triangle' },
];

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function drawMarker(type, cx, cy, r, fill) {
  if (type === 'circle') {
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fill}" stroke="#000000" stroke-width="1"/>`;
  }
  if (type === 'square') {
    return `<rect x="${(cx - r).toFixed(1)}" y="${(cy - r).toFixed(1)}" width="${2 * r}" height="${2 * r}" fill="${fill}" stroke="#000000" stroke-width="1"/>`;
  }

  const p1 = `${cx.toFixed(1)},${(cy - r - 1).toFixed(1)}`;
  const p2 = `${(cx - r - 1).toFixed(1)},${(cy + r).toFixed(1)}`;
  const p3 = `${(cx + r + 1).toFixed(1)},${(cy + r).toFixed(1)}`;
  return `<polygon points="${p1} ${p2} ${p3}" fill="${fill}" stroke="#000000" stroke-width="1"/>`;
}

function buildTimeLogSVG(summary) {
  const W = 760;
  const H = 420;
  const pad = { top: 58, right: 35, bottom: 82, left: 78 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const ns = summary.instances.map((i) => i.N);
  const logMin = Math.log10(1);
  const logMax = Math.log10(10000);

  const xPos = (idx) => pad.left + (idx / (ns.length - 1)) * plotW;
  const yPos = (val) => {
    const lv = Math.log10(Math.max(1, val));
    return pad.top + plotH - ((lv - logMin) / (logMax - logMin)) * plotH;
  };

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Calibri, Arial, sans-serif">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="${W / 2}" y="28" text-anchor="middle" font-size="16" font-weight="bold" fill="#000000">Tiempo medio de ejecución vs. N (escala logarítmica, 5 réplicas)</text>`;

  const ticks = [1, 10, 100, 1000, 10000];
  for (const t of ticks) {
    const y = yPos(t);
    svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#D0D0D0" stroke-width="1"/>`;
    svg += `<text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="#000000">${t.toLocaleString('es-ES')}</text>`;

    if (t < 10000) {
      for (let m = 2; m <= 9; m++) {
        const sy = yPos(t * m);
        svg += `<line x1="${pad.left}" y1="${sy.toFixed(1)}" x2="${W - pad.right}" y2="${sy.toFixed(1)}" stroke="#EFEFEF" stroke-width="0.7"/>`;
      }
    }
  }

  ns.forEach((n, idx) => {
    const x = xPos(idx);
    svg += `<line x1="${x.toFixed(1)}" y1="${pad.top}" x2="${x.toFixed(1)}" y2="${pad.top + plotH}" stroke="#E5E5E5" stroke-width="1"/>`;
    svg += `<text x="${x.toFixed(1)}" y="${pad.top + plotH + 22}" text-anchor="middle" font-size="12" fill="#000000">N = ${n}</text>`;
  });

  svg += `<line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}" stroke="#000000" stroke-width="1.5"/>`;
  svg += `<line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#000000" stroke-width="1.5"/>`;

  svg += `<text x="${pad.left + plotW / 2}" y="${pad.top + plotH + 45}" text-anchor="middle" font-size="13" font-weight="bold" fill="#000000">Número de destinos (N)</text>`;
  svg += `<text x="22" y="${pad.top + plotH / 2}" text-anchor="middle" font-size="13" font-weight="bold" fill="#000000" transform="rotate(-90 22 ${pad.top + plotH / 2})">Tiempo medio (ms, escala log10)</text>`;

  for (const alg of ALGS) {
    const pts = summary.instances.map((inst, idx) => {
      const a = inst.algorithms[alg.key];
      return { x: xPos(idx), y: yPos(a.meanTimeMs), mean: a.meanTimeMs, std: a.stdTimeMs };
    });

    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    svg += `<path d="${d}" fill="none" stroke="${alg.color}" stroke-width="2.4" ${alg.dash ? `stroke-dasharray="${alg.dash}"` : ''}/>`;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];

      const yTop = yPos(p.mean + p.std);
      const yBot = yPos(Math.max(1, p.mean - p.std));
      svg += `<line x1="${p.x.toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${yBot.toFixed(1)}" stroke="${alg.color}" stroke-width="1.2"/>`;
      svg += `<line x1="${(p.x - 4).toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${(p.x + 4).toFixed(1)}" y2="${yTop.toFixed(1)}" stroke="${alg.color}" stroke-width="1.2"/>`;
      svg += `<line x1="${(p.x - 4).toFixed(1)}" y1="${yBot.toFixed(1)}" x2="${(p.x + 4).toFixed(1)}" y2="${yBot.toFixed(1)}" stroke="${alg.color}" stroke-width="1.2"/>`;
      svg += drawMarker(alg.marker, p.x, p.y, 4.5, alg.color);

      const labelTxt = p.mean >= 100 ? `${Math.round(p.mean)}` : `${p.mean.toFixed(1)}`;
      const yOff = alg.key === 'geo_heuristic' ? 16 : alg.key === 'metaheuristic' && i === 0 ? -10 : -10;
      svg += `<text x="${p.x.toFixed(1)}" y="${(p.y + yOff).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="bold" fill="#000000">${labelTxt}</text>`;
    }
  }

  let lx = 58;
  const ly = H - 18;
  for (const alg of ALGS) {
    svg += `<line x1="${lx}" y1="${ly - 4}" x2="${lx + 24}" y2="${ly - 4}" stroke="${alg.color}" stroke-width="2.4" ${alg.dash ? `stroke-dasharray="${alg.dash}"` : ''}/>`;
    svg += drawMarker(alg.marker, lx + 12, ly - 4, 4, alg.color);
    svg += `<text x="${lx + 30}" y="${ly}" font-size="11.5" fill="#000000">${esc(alg.label)}</text>`;
    lx += 235;
  }

  svg += `</svg>`;
  return svg;
}

function buildGroupedBarSVG(summary, { title, yLabel, valueKey, stdKey, yMax }) {
  const W = 760;
  const H = 400;
  const pad = { top: 56, right: 30, bottom: 82, left: 72 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const groups = summary.instances;
  const groupW = plotW / groups.length;
  const barW = Math.min(44, (groupW - 36) / ALGS.length);

  const yPos = (val) => pad.top + plotH - (val / yMax) * plotH;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Calibri, Arial, sans-serif">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="${W / 2}" y="28" text-anchor="middle" font-size="16" font-weight="bold" fill="#000000">${esc(title)}</text>`;

  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const val = (yMax * i) / steps;
    const y = yPos(val);
    svg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="#D8D8D8" stroke-width="1"/>`;
    svg += `<text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="12" fill="#000000">${val.toFixed(2)}</text>`;
  }

  svg += `<line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}" stroke="#000000" stroke-width="1.5"/>`;
  svg += `<line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="#000000" stroke-width="1.5"/>`;

  groups.forEach((inst, gIdx) => {
    const gx = pad.left + gIdx * groupW;
    const totalBarsW = barW * ALGS.length + 6 * (ALGS.length - 1);
    const startX = gx + (groupW - totalBarsW) / 2;

    ALGS.forEach((alg, aIdx) => {
      const stats = inst.algorithms[alg.key];
      const val = stats[valueKey];
      const err = stdKey ? stats[stdKey] : 0;
      const bx = startX + aIdx * (barW + 6);
      const by = yPos(val);
      const bh = pad.top + plotH - by;

      svg += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0, bh).toFixed(1)}" fill="${alg.color}" stroke="#000000" stroke-width="0.8"/>`;

      if (err > 0.001) {
        const cx = bx + barW / 2;
        const yT = yPos(Math.min(yMax, val + err));
        const yB = yPos(Math.max(0, val - err));
        svg += `<line x1="${cx.toFixed(1)}" y1="${yT.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yB.toFixed(1)}" stroke="#000000" stroke-width="1.2"/>`;
        svg += `<line x1="${(cx - 4).toFixed(1)}" y1="${yT.toFixed(1)}" x2="${(cx + 4).toFixed(1)}" y2="${yT.toFixed(1)}" stroke="#000000" stroke-width="1.2"/>`;
        svg += `<line x1="${(cx - 4).toFixed(1)}" y1="${yB.toFixed(1)}" x2="${(cx + 4).toFixed(1)}" y2="${yB.toFixed(1)}" stroke="#000000" stroke-width="1.2"/>`;
      }

      const textY = Math.max(pad.top + 12, yPos(Math.min(yMax, val + err)) - 6);
      svg += `<text x="${(bx + barW / 2).toFixed(1)}" y="${textY.toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="bold" fill="#000000">${val.toFixed(2)}</text>`;
    });

    svg += `<text x="${(gx + groupW / 2).toFixed(1)}" y="${pad.top + plotH + 22}" text-anchor="middle" font-size="12" fill="#000000">N = ${inst.N} (${inst.noFlyPolygons} no-fly)</text>`;
  });

  svg += `<text x="${pad.left + plotW / 2}" y="${pad.top + plotH + 45}" text-anchor="middle" font-size="13" font-weight="bold" fill="#000000">Instancia urbana</text>`;
  svg += `<text x="20" y="${pad.top + plotH / 2}" text-anchor="middle" font-size="13" font-weight="bold" fill="#000000" transform="rotate(-90 20 ${pad.top + plotH / 2})">${esc(yLabel)}</text>`;

  let lx = 58;
  const ly = H - 16;
  for (const alg of ALGS) {
    svg += `<rect x="${lx}" y="${ly - 11}" width="14" height="11" fill="${alg.color}" stroke="#000000" stroke-width="0.8"/>`;
    svg += `<text x="${lx + 20}" y="${ly - 1}" font-size="11.5" fill="#000000">${esc(alg.label)}</text>`;
    lx += 235;
  }

  svg += `</svg>`;
  return svg;
}

function buildMapAndParetoSVG(summary) {
  const instSum = summary.instances[summary.instances.length - 1];
  const instance = JSON.parse(
    fs.readFileSync(path.join(DATASETS_DIR, `${instSum.name}.json`), 'utf8')
  );
  const ctx = buildRoutingContext(instance);

  const W = 900;
  const H = 450;

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Calibri, Arial, sans-serif">
  <rect width="${W}" height="${H}" fill="#FFFFFF"/>
  <text x="${W / 2}" y="24" text-anchor="middle" font-size="15.5" font-weight="bold" fill="#000000">Instancia city_n25 (N = 25, 6 zonas no-fly): Rutas libres de colisión y Frontera de Pareto</text>`;

  const mLeft = 48;
  const mTop = 52;
  const mSize = 340;
  const scale = mSize / instance.map_size;
  const mx = (x) => mLeft + x * scale;
  const my = (y) => mTop + mSize - y * scale;

  svg += `<text x="${mLeft + mSize / 2}" y="44" text-anchor="middle" font-size="12.5" font-weight="bold" fill="#000000">(a) Mapa urbano y rutas extremas (MOSA)</text>`;
  svg += `<rect x="${mLeft}" y="${mTop}" width="${mSize}" height="${mSize}" fill="#FAFAFA" stroke="#000000" stroke-width="1.3"/>`;

  for (const rz of instance.risk_zones) {
    svg += `<circle cx="${mx(rz.x).toFixed(1)}" cy="${my(rz.y).toFixed(1)}" r="${(rz.radius * scale * 0.75).toFixed(1)}" fill="#F57C00" fill-opacity="0.14" stroke="#E65100" stroke-opacity="0.35" stroke-dasharray="3,2"/>`;
  }

  for (const nfz of instance.no_fly_zones) {
    const pts = nfz.vertices.map((v) => `${mx(v.x).toFixed(1)},${my(v.y).toFixed(1)}`).join(' ');
    svg += `<polygon points="${pts}" fill="#616161" fill-opacity="0.45" stroke="#000000" stroke-width="1.2"/>`;
  }

  const metaFront = instSum.algorithms.metaheuristic.sampleFront;
  const minDistSol = metaFront[0];
  const minRiskSol = metaFront[metaFront.length - 1];

  const drawRoute = (sol, color, dash, width) => {
    const pts = sol.waypoints
      .map((idx) => {
        const nd = ctx.visGraph.nodes[idx];
        return `${mx(nd.x).toFixed(1)},${my(nd.y).toFixed(1)}`;
      })
      .join(' ');
    return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
  };

  svg += drawRoute(minRiskSol, '#B71C1C', '5,3', 2.0);
  svg += drawRoute(minDistSol, '#1F4E79', '', 2.0);

  for (const c of instance.charging_stations) {
    const cx = mx(c.x);
    const cy = my(c.y);
    svg += `<rect x="${(cx - 4.5).toFixed(1)}" y="${(cy - 4.5).toFixed(1)}" width="9" height="9" fill="#2E7D32" stroke="#000000" stroke-width="1"/>`;
  }

  for (const d of instance.destinations) {
    svg += `<circle cx="${mx(d.x).toFixed(1)}" cy="${my(d.y).toFixed(1)}" r="3.4" fill="#FFFFFF" stroke="#000000" stroke-width="1.3"/>`;
  }

  const hx = mx(instance.hub.x);
  const hy = my(instance.hub.y);
  svg += `<polygon points="${hx},${hy - 7} ${hx + 7},${hy} ${hx},${hy + 7} ${hx - 7},${hy}" fill="#000000"/>`;

  const mlY = mTop + mSize + 20;
  svg += `<line x1="${mLeft}" y1="${mlY}" x2="${mLeft + 20}" y2="${mlY}" stroke="#1F4E79" stroke-width="2.2"/>`;
  svg += `<text x="${mLeft + 24}" y="${mlY + 4}" font-size="10.5" fill="#000000">Ruta mín. dist. (${minDistSol.distance.toFixed(0)} m)</text>`;
  svg += `<line x1="${mLeft + 170}" y1="${mlY}" x2="${mLeft + 190}" y2="${mlY}" stroke="#B71C1C" stroke-width="2.2" stroke-dasharray="5,3"/>`;
  svg += `<text x="${mLeft + 194}" y="${mlY + 4}" font-size="10.5" fill="#000000">Ruta mín. riesgo (${minRiskSol.risk.toFixed(0)})</text>`;
  svg += `<rect x="${mLeft}" y="${mlY + 12}" width="11" height="9" fill="#616161" fill-opacity="0.5" stroke="#000000"/>`;
  svg += `<text x="${mLeft + 16}" y="${mlY + 20}" font-size="10.5" fill="#000000">Zona no-fly</text>`;
  svg += `<rect x="${mLeft + 92}" y="${mlY + 12}" width="9" height="9" fill="#2E7D32" stroke="#000000"/>`;
  svg += `<text x="${mLeft + 106}" y="${mlY + 20}" font-size="10.5" fill="#000000">Estación recarga</text>`;
  svg += `<polygon points="${mLeft + 210},${mlY + 11} ${mLeft + 215},${mlY + 16} ${mLeft + 210},${mlY + 21} ${mLeft + 205},${mlY + 16}" fill="#000000"/>`;
  svg += `<text x="${mLeft + 220}" y="${mlY + 20}" font-size="10.5" fill="#000000">Hub Central</text>`;

  const pLeft = 468;
  const pTop = 52;
  const pW = 395;
  const pH = 340;

  svg += `<text x="${pLeft + pW / 2}" y="44" text-anchor="middle" font-size="12.5" font-weight="bold" fill="#000000">(b) Frontera de Pareto aproximada (N = 25)</text>`;

  const allPts = ALGS.flatMap((a) => instSum.algorithms[a.key].sampleFront);
  const dMin = Math.min(...allPts.map((s) => s.distance)) - 30;
  const dMax = Math.max(...allPts.map((s) => s.distance)) + 35;
  const rMin = Math.min(...allPts.map((s) => s.risk)) - 25;
  const rMax = Math.max(...allPts.map((s) => s.risk)) + 30;

  const px = (d) => pLeft + ((d - dMin) / (dMax - dMin)) * pW;
  const py = (r) => pTop + pH - ((r - rMin) / (rMax - rMin)) * pH;

  for (let i = 0; i <= 4; i++) {
    const dv = dMin + ((dMax - dMin) * i) / 4;
    const x = px(dv);
    svg += `<line x1="${x.toFixed(1)}" y1="${pTop}" x2="${x.toFixed(1)}" y2="${pTop + pH}" stroke="#E5E5E5" stroke-width="1"/>`;
    svg += `<text x="${x.toFixed(1)}" y="${pTop + pH + 17}" text-anchor="middle" font-size="11" fill="#000000">${Math.round(dv)}</text>`;

    const rv = rMin + ((rMax - rMin) * i) / 4;
    const y = py(rv);
    svg += `<line x1="${pLeft}" y1="${y.toFixed(1)}" x2="${pLeft + pW}" y2="${y.toFixed(1)}" stroke="#E5E5E5" stroke-width="1"/>`;
    svg += `<text x="${pLeft - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#000000">${Math.round(rv)}</text>`;
  }

  svg += `<rect x="${pLeft}" y="${pTop}" width="${pW}" height="${pH}" fill="none" stroke="#000000" stroke-width="1.3"/>`;
  svg += `<text x="${pLeft + pW / 2}" y="${pTop + pH + 36}" text-anchor="middle" font-size="12" font-weight="bold" fill="#000000">Distancia total f1 (m)</text>`;
  svg += `<text x="${pLeft - 46}" y="${pTop + pH / 2}" text-anchor="middle" font-size="12" font-weight="bold" fill="#000000" transform="rotate(-90 ${pLeft - 46} ${pTop + pH / 2})">Riesgo acumulado f2</text>`;

  for (const alg of ALGS) {
    const front = instSum.algorithms[alg.key].sampleFront;
    const sorted = front.slice().sort((a, b) => a.distance - b.distance);
    const pathD = sorted
      .map((s, idx) => `${idx === 0 ? 'M' : 'L'}${px(s.distance).toFixed(1)},${py(s.risk).toFixed(1)}`)
      .join(' ');
    svg += `<path d="${pathD}" fill="none" stroke="${alg.color}" stroke-width="1.6" ${alg.dash ? `stroke-dasharray="${alg.dash}"` : ''}/>`;
    for (const s of sorted) {
      const cx = px(s.distance);
      const cy = py(s.risk);
      svg += drawMarker(alg.marker, cx, cy, 4.5, alg.color);

      svg += `<text x="${(cx + 6).toFixed(1)}" y="${(cy - 4).toFixed(1)}" font-size="9" fill="#000000">r=${s.recharges}</text>`;
    }
  }

  let rlX = pLeft + 15;
  let rlY = pTop + 18;
  svg += `<rect x="${pLeft + 150}" y="${pTop + 8}" width="236" height="68" fill="#FFFFFF" fill-opacity="0.92" stroke="#000000" stroke-width="0.8"/>`;
  ALGS.forEach((alg, idx) => {
    const ly = pTop + 25 + idx * 18;
    svg += drawMarker(alg.marker, pLeft + 165, ly - 3, 4, alg.color);
    svg += `<text x="${pLeft + 176}" y="${ly}" font-size="10.5" fill="#000000">${esc(alg.label)}</text>`;
  });
  svg += `<text x="${pLeft + 160}" y="${pTop + 72}" font-size="9.5" font-style="italic" fill="#000000">Etiqueta "r=k" indica paradas de recarga (f3)</text>`;

  svg += `</svg>`;
  return svg;
}

function main() {
  const summaryPath = path.join(RESULTS_DIR, 'summary.json');
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));

  const charts = [
    {
      name: 'fig1_tiempo_vs_n.svg',
      content: buildTimeLogSVG(summary),
    },
    {
      name: 'fig2_hipervolumen.svg',
      content: buildGroupedBarSVG(summary, {
        title: 'Hipervolumen 3D dominado por técnica e instancia (media ± σ)',
        yLabel: 'Hipervolumen 3D normalizado',
        valueKey: 'meanHV3D',
        stdKey: 'stdHV3D',
        yMax: 1.5,
      }),
    },
    {
      name: 'fig3_diversidad.svg',
      content: buildGroupedBarSVG(summary, {
        title: 'Diversidad de la frontera de Pareto (distancia media normalizada)',
        yLabel: 'Distancia euclidiana media',
        valueKey: 'meanDiversity',
        stdKey: 'stdDiversity',
        yMax: 1.3,
      }),
    },
    {
      name: 'fig4_mapa_y_pareto.svg',
      content: buildMapAndParetoSVG(summary),
    },
  ];

  for (const ch of charts) {
    const outPath = path.join(RESULTS_DIR, ch.name);
    fs.writeFileSync(outPath, ch.content, 'utf8');
    console.log(`Generado: ${outPath}`);
  }
}

main();
