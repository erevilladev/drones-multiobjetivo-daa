// Suite experimental: 4 instancias x 3 algoritmos x 5 replicas.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { generateAllDatasets } from '../common/generator.js';
import { buildRoutingContext, verifyRouteNoFly } from '../common/geometry.js';
import { evaluateTour } from '../common/evaluator.js';
import {
  computeNormalizationBounds,
  filterParetoFront,
  hypervolume3D,
  hypervolume2DNormalized,
  paretoDiversity,
} from '../common/pareto.js';
import { solveExactBB } from '../exact_bb/solver.js';
import { solveGeoHeuristic } from '../geo_heuristic/solver.js';
import { solveMetaheuristic } from '../metaheuristic/solver.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATASETS_DIR = path.join(ROOT_DIR, 'datasets');
const RESULTS_DIR = path.join(ROOT_DIR, 'results');

const REPLICATES = 5;
const SEEDS = [1001, 2002, 3003, 4004, 5005];

function mean(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function std(arr) {
  if (arr.length <= 1) return 0;
  const m = mean(arr);
  const v = arr.reduce((acc, x) => acc + (x - m) * (x - m), 0) / (arr.length - 1);
  return Math.sqrt(v);
}

function measureRun(fn) {
  if (global.gc) global.gc();
  const memBefore = process.memoryUsage();
  const t0 = performance.now();
  const result = fn();
  const elapsedMs = performance.now() - t0;
  const memAfter = process.memoryUsage();

  const peakHeapMB = Math.max(memBefore.heapUsed, memAfter.heapUsed) / (1024 * 1024);
  const peakRssMB = Math.max(memBefore.rss, memAfter.rss) / (1024 * 1024);
  const deltaHeapMB = Math.max(0, (memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024));

  return {
    result,
    elapsedMs,
    peakHeapMB,
    peakRssMB,
    deltaHeapMB,
  };
}

export async function runAllExperiments() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const instanceFiles = ['city_n10.json', 'city_n15.json', 'city_n20.json', 'city_n25.json'];
  const missing = instanceFiles.some((f) => !fs.existsSync(path.join(DATASETS_DIR, f)));
  if (missing) {
    generateAllDatasets();
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    replicates: REPLICATES,
    seeds: SEEDS,
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
    },
    instances: [],
  };

  const csvRows = [
    'instance,N,no_fly_polygons,algorithm,mean_time_ms,std_time_ms,peak_heap_mb,peak_rss_mb,mean_hv3d,std_hv3d,mean_hv2d,mean_diversity,std_diversity,mean_front_size,min_dist_m,min_risk,min_recharges,optimal_certified,collisions',
  ];

  console.log('Iniciando suite experimental (4 instancias x 3 algoritmos x 5 réplicas)...\n');

  for (const file of instanceFiles) {
    const instPath = path.join(DATASETS_DIR, file);
    const instance = JSON.parse(fs.readFileSync(instPath, 'utf8'));
    const N = instance.destinations.length;

    console.log(`>>> Instancia ${instance.name} (N=${N}, no-fly=${instance.no_fly_zones.length})...`);

    const tCtx0 = performance.now();
    const ctx = buildRoutingContext(instance);
    const ctxBuildMs = performance.now() - tCtx0;

    const bbTimeLimitMs = N === 10 ? 10000 : N === 15 ? 2500 : N === 20 ? 4000 : 6000;

    const rawRuns = {
      exact_bb: [],
      geo_heuristic: [],
      metaheuristic: [],
    };

    for (let rep = 0; rep < REPLICATES; rep++) {
      const seed = SEEDS[rep];

      const rBB = measureRun(() => solveExactBB(ctx, { timeLimitMs: bbTimeLimitMs }));
      rawRuns.exact_bb.push({ rep, seed, ...rBB });

      const rGeo = measureRun(() => {
        const localCtx = buildRoutingContext(instance);
        const sol = solveGeoHeuristic(localCtx);
        return sol;
      });
      rawRuns.geo_heuristic.push({ rep, seed, ...rGeo });

      const rMeta = measureRun(() => solveMetaheuristic(ctx, { seed }));
      rawRuns.metaheuristic.push({ rep, seed, ...rMeta });
    }

    const allFronts = [];
    for (const alg of ['exact_bb', 'geo_heuristic', 'metaheuristic']) {
      for (const run of rawRuns[alg]) {
        allFronts.push(run.result.paretoFront);
      }
    }
    const bounds = computeNormalizationBounds(allFronts);

    const instanceSummary = {
      name: instance.name,
      N,
      noFlyPolygons: instance.no_fly_zones.length,
      batteryCapacity: instance.battery_capacity,
      visibilityGraphStats: ctx.visGraph.stats,
      visibilityBuildMs: Number(ctxBuildMs.toFixed(3)),
      normalizationBounds: bounds,
      algorithms: {},
    };

    for (const alg of ['exact_bb', 'geo_heuristic', 'metaheuristic']) {
      const runs = rawRuns[alg];
      const times = runs.map((r) => r.elapsedMs);
      const heaps = runs.map((r) => r.peakHeapMB);
      const rsss = runs.map((r) => r.peakRssMB);
      const hv3s = runs.map((r) => hypervolume3D(r.result.paretoFront, bounds));
      const hv2s = runs.map((r) => hypervolume2DNormalized(r.result.paretoFront, bounds));
      const divs = runs.map((r) => paretoDiversity(r.result.paretoFront, bounds));
      const sizes = runs.map((r) => r.result.paretoFront.length);

      const combinedFront = filterParetoFront(runs.flatMap((r) => r.result.paretoFront));

      let collisions = 0;
      const verifiedFront = combinedFront.map((s) => {
        const full = evaluateTour(s.tour, ctx, s.modeIdx, s.legModes, true);
        const chk = verifyRouteNoFly(full.waypoints, ctx.visGraph, instance.no_fly_zones);
        if (!chk.valid) collisions++;
        return {
          distance: Number(s.distance.toFixed(2)),
          risk: Number(s.risk.toFixed(2)),
          recharges: s.recharges,
          tour: s.tour,
          operationalSeq: full.operationalSeq,
          waypoints: full.waypoints,
        };
      });

      const minDist = Math.min(...combinedFront.map((s) => s.distance));
      const minRisk = Math.min(...combinedFront.map((s) => s.risk));
      const minRech = Math.min(...combinedFront.map((s) => s.recharges));
      const optimalCertified =
        alg === 'exact_bb' ? runs.every((r) => r.result.optimalCertified) : false;

      const algStats = {
        meanTimeMs: Number(mean(times).toFixed(3)),
        stdTimeMs: Number(std(times).toFixed(3)),
        peakHeapMB: Number(Math.max(...heaps).toFixed(2)),
        peakRssMB: Number(Math.max(...rsss).toFixed(2)),
        meanHV3D: Number(mean(hv3s).toFixed(4)),
        stdHV3D: Number(std(hv3s).toFixed(4)),
        meanHV2D: Number(mean(hv2s).toFixed(4)),
        stdHV2D: Number(std(hv2s).toFixed(4)),
        meanDiversity: Number(mean(divs).toFixed(4)),
        stdDiversity: Number(std(divs).toFixed(4)),
        meanFrontSize: Number(mean(sizes).toFixed(2)),
        combinedFrontSize: combinedFront.length,
        minDistance: Number(minDist.toFixed(2)),
        minRisk: Number(minRisk.toFixed(2)),
        minRecharges: minRech,
        optimalCertified,
        collisions,
        extraStats: runs[0].result.stats,
        sampleFront: verifiedFront,
      };

      instanceSummary.algorithms[alg] = algStats;

      csvRows.push(
        [
          instance.name,
          N,
          instance.no_fly_zones.length,
          alg,
          algStats.meanTimeMs,
          algStats.stdTimeMs,
          algStats.peakHeapMB,
          algStats.peakRssMB,
          algStats.meanHV3D,
          algStats.stdHV3D,
          algStats.meanHV2D,
          algStats.meanDiversity,
          algStats.stdDiversity,
          algStats.meanFrontSize,
          algStats.minDistance,
          algStats.minRisk,
          algStats.minRecharges,
          algStats.optimalCertified,
          algStats.collisions,
        ].join(',')
      );

      console.log(
        `   [${alg.padEnd(13)}] t=${algStats.meanTimeMs.toFixed(2).padStart(8)}±${algStats.stdTimeMs.toFixed(2).padStart(6)} ms | ` +
          `Heap=${algStats.peakHeapMB.toFixed(1).padStart(5)} MB | HV3D=${algStats.meanHV3D.toFixed(4)}±${algStats.stdHV3D.toFixed(4)} | ` +
          `Div=${algStats.meanDiversity.toFixed(4)} | |P|=${algStats.meanFrontSize.toFixed(1).padStart(4)} | ` +
          `minD=${algStats.minDistance.toFixed(1)} | minR=${algStats.minRisk.toFixed(1)} | rec=${algStats.minRecharges} | col=${collisions}` +
          (alg === 'exact_bb' ? ` | opt=${optimalCertified}` : '')
      );
    }

    summary.instances.push(instanceSummary);
    console.log('');
  }

  fs.writeFileSync(
    path.join(RESULTS_DIR, 'summary.json'),
    JSON.stringify(summary, null, 2),
    'utf8'
  );
  fs.writeFileSync(path.join(RESULTS_DIR, 'summary.csv'), csvRows.join('\n') + '\n', 'utf8');

  console.log(`Resultados guardados en:\n - ${path.join(RESULTS_DIR, 'summary.json')}\n - ${path.join(RESULTS_DIR, 'summary.csv')}`);
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runAllExperiments().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
