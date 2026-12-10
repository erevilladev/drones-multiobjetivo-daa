// Heuristica geometrica sobre grafo de visibilidad con desentrelazado 2-opt.

import { evaluateTour } from '../common/evaluator.js';
import { segmentsIntersect } from '../common/geometry.js';
import { filterParetoFront, updateParetoArchive } from '../common/pareto.js';
import { performance } from 'node:perf_hooks';

function edgeScalarCost(mat, u, v, alpha) {
  const e = mat[u][v];
  return alpha * (e.dist / 100.0) + (1 - alpha) * (e.risk / 12.0);
}

function angularSweepTour(ctx, reverse = false) {
  const hub = ctx.visGraph.nodes[0];
  const N = ctx.visGraph.numDestinations;
  const list = [];
  for (let i = 1; i <= N; i++) {
    const node = ctx.visGraph.nodes[i];
    const angle = Math.atan2(node.y - hub.y, node.x - hub.x);
    list.push({ id: i, angle });
  }
  list.sort((a, b) => (reverse ? b.angle - a.angle : a.angle - b.angle));
  return list.map((x) => x.id);
}

function cheapestInsertionTour(ctx, mat, alpha, seedNode) {
  const N = ctx.visGraph.numDestinations;
  const tour = [seedNode];
  const inTour = new Uint8Array(N + 1);
  inTour[seedNode] = 1;

  while (tour.length < N) {
    let bestNode = -1;
    let bestPos = 0;
    let bestDelta = Infinity;

    for (let cand = 1; cand <= N; cand++) {
      if (inTour[cand]) continue;
      for (let pos = 0; pos <= tour.length; pos++) {
        const prev = pos === 0 ? 0 : tour[pos - 1];
        const next = pos === tour.length ? 0 : tour[pos];
        const delta =
          edgeScalarCost(mat, prev, cand, alpha) +
          edgeScalarCost(mat, cand, next, alpha) -
          edgeScalarCost(mat, prev, next, alpha);
        if (delta < bestDelta) {
          bestDelta = delta;
          bestNode = cand;
          bestPos = pos;
        }
      }
    }

    tour.splice(bestPos, 0, bestNode);
    inTour[bestNode] = 1;
  }

  return tour;
}

function nearestNeighborTour(ctx, mat, alpha, firstNode = -1) {
  const N = ctx.visGraph.numDestinations;
  const visited = new Uint8Array(N + 1);
  const tour = [];
  let cur = 0;

  if (firstNode > 0) {
    tour.push(firstNode);
    visited[firstNode] = 1;
    cur = firstNode;
  }

  while (tour.length < N) {
    let best = -1;
    let bestCost = Infinity;
    for (let v = 1; v <= N; v++) {
      if (visited[v]) continue;
      const c = edgeScalarCost(mat, cur, v, alpha);
      if (c < bestCost) {
        bestCost = c;
        best = v;
      }
    }
    tour.push(best);
    visited[best] = 1;
    cur = best;
  }
  return tour;
}

function geometricTwoOpt(tour, ctx, mat, alpha, maxPasses = 25) {
  const nodes = ctx.visGraph.nodes;
  const arr = tour.slice();
  const N = arr.length;
  let improved = true;
  let passes = 0;
  let crossingsRemoved = 0;

  const tourCost = (seq) => {
    let c = edgeScalarCost(mat, 0, seq[0], alpha);
    for (let i = 0; i < seq.length - 1; i++) {
      c += edgeScalarCost(mat, seq[i], seq[i + 1], alpha);
    }
    c += edgeScalarCost(mat, seq[seq.length - 1], 0, alpha);
    return c;
  };

  let curCost = tourCost(arr);

  while (improved && passes < maxPasses) {
    improved = false;
    passes++;
    for (let i = 0; i < N - 1; i++) {
      const a = i === 0 ? 0 : arr[i - 1];
      const b = arr[i];
      for (let j = i + 1; j < N; j++) {
        const c = arr[j];
        const d = j === N - 1 ? 0 : arr[j + 1];

        const crosses =
          a !== c &&
          a !== d &&
          b !== c &&
          b !== d &&
          segmentsIntersect(nodes[a], nodes[b], nodes[c], nodes[d]);

        const cand = arr.slice();
        for (let l = i, r = j; l < r; l++, r--) {
          const tmp = cand[l];
          cand[l] = cand[r];
          cand[r] = tmp;
        }
        const newCost = tourCost(cand);

        if (newCost < curCost - 1e-7) {
          for (let k = i; k <= j; k++) arr[k] = cand[k];
          curCost = newCost;
          improved = true;
          if (crosses) crossingsRemoved++;
        }
      }
    }
  }

  return { tour: arr, crossingsRemoved };
}

export function solveGeoHeuristic(ctx) {
  const t0 = performance.now();
  const N = ctx.visGraph.numDestinations;
  const archive = [];

  const lambdas = [1.0, 0.85, 0.7, 0.55, 0.4, 0.25, 0.1, 0.0];
  let candidatesEvaluated = 0;
  let totalCrossingsRemoved = 0;

  const tryCandidate = (tour, modeIdx) => {
    const res = evaluateTour(tour, ctx, modeIdx, null, false);
    candidatesEvaluated++;
    if (res.feasible) {
      updateParetoArchive(archive, res, 80);
    }
  };

  const tryAllModes = (tour) => {
    for (let m = 0; m < ctx.matrices.length; m++) {
      tryCandidate(tour, m);
    }
  };

  for (const rev of [false, true]) {
    const base = angularSweepTour(ctx, rev);
    for (let mIdx = 0; mIdx < ctx.matrices.length; mIdx++) {
      const alpha = ctx.alphas[mIdx];
      const { tour, crossingsRemoved } = geometricTwoOpt(base, ctx, ctx.matrices[mIdx], alpha, 20);
      totalCrossingsRemoved += crossingsRemoved;
      tryAllModes(tour);
    }
  }

  for (const lambda of lambdas) {

    let bestMode = 0;
    let bestDiff = Infinity;
    for (let m = 0; m < ctx.alphas.length; m++) {
      const diff = Math.abs(ctx.alphas[m] - lambda);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestMode = m;
      }
    }
    const mat = ctx.matrices[bestMode];

    const sweep = angularSweepTour(ctx, false);
    const seeds = [sweep[0], sweep[Math.floor(N / 2)]];

    for (const seedNode of seeds) {
      const ciTour = cheapestInsertionTour(ctx, mat, lambda, seedNode);
      const optCI = geometricTwoOpt(ciTour, ctx, mat, lambda, 20);
      totalCrossingsRemoved += optCI.crossingsRemoved;
      tryAllModes(optCI.tour);
    }

    const nnTour = nearestNeighborTour(ctx, mat, lambda);
    const optNN = geometricTwoOpt(nnTour, ctx, mat, lambda, 20);
    totalCrossingsRemoved += optNN.crossingsRemoved;
    tryAllModes(optNN.tour);
  }

  const finalFront = filterParetoFront(archive);
  const elapsedMs = performance.now() - t0;

  return {
    algorithm: 'geo_heuristic',
    paretoFront: finalFront,
    elapsedMs,
    stats: {
      candidatesEvaluated,
      totalCrossingsRemoved,
      visibilityEdges: ctx.visGraph.stats.visibleDirectedEdges,
      segmentIntersectionTests: ctx.visGraph.stats.segmentTests,
    },
  };
}
