#!/usr/bin/env node
// CLI principal: ejecutar experimentos completos o resolver una instancia JSON.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRoutingContext, verifyRouteNoFly } from './common/geometry.js';
import { evaluateTour } from './common/evaluator.js';
import {
  computeNormalizationBounds,
  hypervolume3D,
  hypervolume2DNormalized,
  paretoDiversity,
} from './common/pareto.js';
import { solveExactBB } from './exact_bb/solver.js';
import { solveGeoHeuristic } from './geo_heuristic/solver.js';
import { solveMetaheuristic } from './metaheuristic/solver.js';
import { runAllExperiments } from './experiments/run_experiments.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function solveSingleInstance(instancePath, opts = {}) {
  const absPath = path.resolve(instancePath);
  if (!fs.existsSync(absPath)) {
    console.error(`Error: no se encontró el archivo de instancia: ${absPath}`);
    process.exit(1);
  }

  const instance = JSON.parse(fs.readFileSync(absPath, 'utf8'));
  console.log(`\n======================================================================`);
  console.log(`Instancia: ${instance.name} | N=${instance.destinations.length} destinos | ${instance.no_fly_zones.length} zonas no-fly | B_max=${instance.battery_capacity}`);
  console.log(`======================================================================`);

  const tCtx0 = performance.now();
  const ctx = buildRoutingContext(instance);
  const ctxMs = performance.now() - tCtx0;
  console.log(
    `Grafo de visibilidad construido en ${ctxMs.toFixed(2)} ms ` +
      `(V=${ctx.visGraph.stats.totalVertices}, aristas dirigidas=${ctx.visGraph.stats.visibleDirectedEdges}, ` +
      `tests intersección=${ctx.visGraph.stats.segmentTests})`
  );

  const selected = opts.algo ? [opts.algo] : ['exact_bb', 'geo_heuristic', 'metaheuristic'];
  const results = {};

  for (const name of selected) {
    let res;
    if (name === 'exact_bb') {
      res = solveExactBB(ctx, { timeLimitMs: opts.bbLimitMs });
    } else if (name === 'geo_heuristic') {
      res = solveGeoHeuristic(ctx);
    } else if (name === 'metaheuristic') {
      res = solveMetaheuristic(ctx, { seed: opts.seed ?? 1001 });
    } else {
      console.error(`Algoritmo desconocido: ${name}`);
      process.exit(1);
    }

    let collisions = 0;
    for (const sol of res.paretoFront) {
      const full = evaluateTour(sol.tour, ctx, sol.modeIdx, sol.legModes, true);
      const chk = verifyRouteNoFly(full.waypoints, ctx.visGraph, instance.no_fly_zones);
      if (!chk.valid) collisions++;
    }
    res.collisions = collisions;
    results[name] = res;
  }

  const bounds = computeNormalizationBounds(
    Object.values(results).map((r) => r.paretoFront)
  );

  console.log('\nResumen comparativo:');
  for (const [name, r] of Object.entries(results)) {
    const hv3 = hypervolume3D(r.paretoFront, bounds);
    const hv2 = hypervolume2DNormalized(r.paretoFront, bounds);
    const div = paretoDiversity(r.paretoFront, bounds);
    const bestD = Math.min(...r.paretoFront.map((s) => s.distance));
    const bestR = Math.min(...r.paretoFront.map((s) => s.risk));
    const bestC = Math.min(...r.paretoFront.map((s) => s.recharges));
    console.log(
      ` - ${name.padEnd(14)} | t=${r.elapsedMs.toFixed(2).padStart(8)} ms | |P|=${String(r.paretoFront.length).padStart(2)} ` +
        `| HV3D=${hv3.toFixed(4)} | HV2D=${hv2.toFixed(4)} | Div=${div.toFixed(4)} ` +
        `| minD=${bestD.toFixed(1)}m | minR=${bestR.toFixed(1)} | minRec=${bestC} | colisiones=${r.collisions}`
    );
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes('--all')) {
    await runAllExperiments();
    return;
  }

  const jsonArg = args.find((a) => !a.startsWith('--'));
  const algoArg = args.find((a) => a.startsWith('--algo='));
  const seedArg = args.find((a) => a.startsWith('--seed='));
  const bbArg = args.find((a) => a.startsWith('--bb-limit='));

  if (!jsonArg) {
    console.log('Uso: node run.js [<ruta_instancia.json>] [--algo=exact_bb|geo_heuristic|metaheuristic] [--seed=1001]');
    process.exit(0);
  }

  solveSingleInstance(jsonArg, {
    algo: algoArg ? algoArg.split('=')[1] : null,
    seed: seedArg ? Number(seedArg.split('=')[1]) : 1001,
    bbLimitMs: bbArg ? Number(bbArg.split('=')[1]) : undefined,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
