// Multi-Objective Simulated Annealing (MOSA) con archivo NSGA-II.

import { evaluateTour } from '../common/evaluator.js';
import { dominates, filterParetoFront, updateParetoArchive } from '../common/pareto.js';
import { SeededRandom } from '../common/prng.js';
import { performance } from 'node:perf_hooks';

function buildInitialSolution(ctx, rng, weights) {
  const N = ctx.visGraph.numDestinations;
  const numModes = ctx.matrices.length;
  const defaultMode =
    weights.wd >= 0.75 ? 0 : weights.wd >= 0.5 ? 1 : weights.wd >= 0.25 ? 2 : numModes - 1;

  const visited = new Uint8Array(N + 1);
  const tour = [];
  let cur = 0;
  const mat = ctx.matrices[defaultMode];

  for (let step = 0; step < N; step++) {
    const cands = [];
    for (let v = 1; v <= N; v++) {
      if (visited[v]) continue;
      const e = mat[cur][v];
      const sc = weights.wd * (e.dist / 100.0) + weights.wr * (e.risk / 12.0);
      cands.push({ v, sc });
    }
    cands.sort((a, b) => a.sc - b.sc);
    const rclSize = Math.min(3, cands.length);
    const chosen = cands[rng.int(0, rclSize - 1)].v;
    tour.push(chosen);
    visited[chosen] = 1;
    cur = chosen;
  }

  const scalar = (u, v) =>
    weights.wd * (mat[u][v].dist / 100.0) + weights.wr * (mat[u][v].risk / 12.0);
  const tourScore = (seq) => {
    let s = scalar(0, seq[0]) + scalar(seq[seq.length - 1], 0);
    for (let k = 0; k < seq.length - 1; k++) s += scalar(seq[k], seq[k + 1]);
    return s;
  };
  let curScore = tourScore(tour);
  for (let pass = 0; pass < 6; pass++) {
    let improved = false;
    for (let i = 0; i < N - 1; i++) {
      for (let j = i + 1; j < N; j++) {
        const cand = tour.slice();
        for (let l = i, r = j; l < r; l++, r--) {
          const tmp = cand[l];
          cand[l] = cand[r];
          cand[r] = tmp;
        }
        const sc = tourScore(cand);
        if (sc < curScore - 1e-7) {
          for (let k = i; k <= j; k++) tour[k] = cand[k];
          curScore = sc;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  const legModes = new Array(N + 1).fill(defaultMode);
  return { tour, legModes, defaultMode };
}

function mutateNeighbor(state, rng, numModes) {
  const N = state.tour.length;
  const tour = state.tour.slice();
  const legModes = state.legModes.slice();
  const op = rng.next();

  if (op < 0.42) {

    let i = rng.int(0, N - 2);
    let j = rng.int(i + 1, N - 1);
    while (i < j) {
      const tmp = tour[i];
      tour[i] = tour[j];
      tour[j] = tmp;
      i++;
      j--;
    }
  } else if (op < 0.68) {

    const segLen = rng.next() < 0.75 || N < 4 ? 1 : 2;
    const from = rng.int(0, N - segLen);
    const block = tour.splice(from, segLen);
    const to = rng.int(0, tour.length);
    tour.splice(to, 0, ...block);
  } else if (op < 0.84) {

    const i = rng.int(0, N - 1);
    let j = rng.int(0, N - 2);
    if (j >= i) j++;
    const tmp = tour[i];
    tour[i] = tour[j];
    tour[j] = tmp;
  } else {

    const count = rng.next() < 0.65 ? 1 : 2;
    for (let k = 0; k < count; k++) {
      const idx = rng.int(0, N);
      legModes[idx] = rng.int(0, numModes - 1);
    }
  }

  return { tour, legModes, defaultMode: state.defaultMode };
}

function energy(sol, weights, scales) {
  return (
    weights.wd * (sol.distance / scales.dist) +
    weights.wr * (sol.risk / scales.risk) +
    weights.wc * (sol.recharges / scales.rech)
  );
}

export function solveMetaheuristic(ctx, options = {}) {
  const t0 = performance.now();
  const N = ctx.visGraph.numDestinations;
  const numModes = ctx.matrices.length;
  const seed = options.seed ?? 1001;
  const rng = new SeededRandom(seed);

  const weightProfiles = [
    { wd: 0.85, wr: 0.05, wc: 0.10 },
    { wd: 0.65, wr: 0.25, wc: 0.10 },
    { wd: 0.45, wr: 0.45, wc: 0.10 },
    { wd: 0.25, wr: 0.65, wc: 0.10 },
    { wd: 0.08, wr: 0.84, wc: 0.08 },
    { wd: 0.40, wr: 0.30, wc: 0.30 },
  ];

  const itersPerChain = options.itersPerChain ?? Math.round(2800 + N * 260);
  const tStart = 0.22;
  const tEnd = 0.0008;
  const cooling = Math.pow(tEnd / tStart, 1 / itersPerChain);

  const archive = [];
  let totalEvaluations = 0;
  let acceptedMoves = 0;
  let archiveInserts = 0;

  for (const weights of weightProfiles) {
    let curState = buildInitialSolution(ctx, rng, weights);
    let curEval = evaluateTour(curState.tour, ctx, curState.defaultMode, curState.legModes, false);
    totalEvaluations++;
    if (!curEval.feasible) continue;

    if (updateParetoArchive(archive, curEval, 65)) archiveInserts++;

    const scales = {
      dist: Math.max(curEval.distance, 1),
      risk: Math.max(curEval.risk, 1),
      rech: Math.max(curEval.recharges + 1, 2),
    };

    let curE = energy(curEval, weights, scales);
    let T = tStart;

    for (let it = 0; it < itersPerChain; it++) {
      const nextState = mutateNeighbor(curState, rng, numModes);
      const nextEval = evaluateTour(
        nextState.tour,
        ctx,
        nextState.defaultMode,
        nextState.legModes,
        false
      );
      totalEvaluations++;

      if (nextEval.feasible) {
        const enteredArchive = updateParetoArchive(archive, nextEval, 65);
        if (enteredArchive) archiveInserts++;

        const nextE = energy(nextEval, weights, scales);
        const deltaE = nextE - curE;

        let accept = false;
        if (dominates(nextEval, curEval) || enteredArchive || deltaE <= 0) {
          accept = true;
        } else {
          const prob = Math.exp(-deltaE / Math.max(T, 1e-9));
          if (rng.next() < prob) accept = true;
        }

        if (accept) {
          curState = nextState;
          curEval = nextEval;
          curE = nextE;
          acceptedMoves++;
        }
      }

      T *= cooling;
    }
  }

  const sorted = filterParetoFront(archive);
  const sampleIdx =
    sorted.length <= 6
      ? sorted.map((_, i) => i)
      : [
          0,
          Math.floor(sorted.length * 0.2),
          Math.floor(sorted.length * 0.4),
          Math.floor(sorted.length * 0.6),
          Math.floor(sorted.length * 0.8),
          sorted.length - 1,
        ];

  for (const idx of sampleIdx) {
    const base = sorted[idx];
    const baseState = {
      tour: base.tour.slice(),
      legModes: base.legModes ? base.legModes.slice() : new Array(N + 1).fill(base.modeIdx),
      defaultMode: base.modeIdx,
    };
    const ratio = sorted.length > 1 ? idx / (sorted.length - 1) : 0.5;
    const w = {
      wd: 0.90 * (1 - ratio) + 0.05 * ratio,
      wr: 0.05 * (1 - ratio) + 0.90 * ratio,
      wc: 0.05,
    };
    const scales = {
      dist: Math.max(base.distance, 1),
      risk: Math.max(base.risk, 1),
      rech: Math.max(base.recharges + 1, 2),
    };
    let curEval = base;
    let curE = energy(curEval, w, scales);

    for (let it = 0; it < 550; it++) {
      const nextState = mutateNeighbor(baseState, rng, numModes);
      const nextEval = evaluateTour(
        nextState.tour,
        ctx,
        nextState.defaultMode,
        nextState.legModes,
        false
      );
      totalEvaluations++;
      if (!nextEval.feasible) continue;
      if (updateParetoArchive(archive, nextEval, 65)) archiveInserts++;
      const nextE = energy(nextEval, w, scales);
      if (dominates(nextEval, curEval) || nextE < curE - 1e-7) {
        baseState.tour = nextState.tour;
        baseState.legModes = nextState.legModes;
        curEval = nextEval;
        curE = nextE;
      }
    }
  }

  const finalFront = filterParetoFront(archive);
  const elapsedMs = performance.now() - t0;

  return {
    algorithm: 'metaheuristic',
    paretoFront: finalFront,
    elapsedMs,
    stats: {
      seed,
      totalEvaluations,
      acceptedMoves,
      archiveInserts,
      acceptanceRate:
        totalEvaluations > 0 ? Number((acceptedMoves / totalEvaluations).toFixed(4)) : 0,
    },
  };
}
