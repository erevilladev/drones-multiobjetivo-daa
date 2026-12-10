// Branch-and-Bound multiobjetivo con cotas inferiores MST y poda por dominancia de Pareto.

import { evaluateTour } from '../common/evaluator.js';
import { dominates, filterParetoFront, updateParetoArchive } from '../common/pareto.js';
import { performance } from 'node:perf_hooks';

const EPS = 1e-9;

function mstLowerBound(unvisited, symMat) {
  const k = unvisited.length;
  if (k <= 1) return 0;

  const inTree = new Uint8Array(k);
  const minEdge = new Float64Array(k).fill(Infinity);
  minEdge[0] = 0;
  let total = 0;

  for (let iter = 0; iter < k; iter++) {
    let uIdx = -1;
    let best = Infinity;
    for (let i = 0; i < k; i++) {
      if (!inTree[i] && minEdge[i] < best) {
        best = minEdge[i];
        uIdx = i;
      }
    }
    if (uIdx === -1) break;
    inTree[uIdx] = 1;
    total += best;
    const uNode = unvisited[uIdx];

    for (let vIdx = 0; vIdx < k; vIdx++) {
      if (!inTree[vIdx]) {
        const w = symMat[uNode][unvisited[vIdx]];
        if (w < minEdge[vIdx]) minEdge[vIdx] = w;
      }
    }
  }
  return total;
}

function buildLowerBoundTables(ctx) {
  const N = ctx.visGraph.numDestinations;
  const size = N + 1;

  const minDist = Array.from({ length: size }, () => new Float64Array(size).fill(Infinity));
  const minRisk = Array.from({ length: size }, () => new Float64Array(size).fill(Infinity));
  const minBatt = Array.from({ length: size }, () => new Float64Array(size).fill(Infinity));

  for (let u = 0; u < size; u++) {
    for (let v = 0; v < size; v++) {
      if (u === v) {
        minDist[u][v] = 0;
        minRisk[u][v] = 0;
        minBatt[u][v] = 0;
        continue;
      }
      for (const mat of ctx.matrices) {
        const e = mat[u][v];
        if (!e) continue;
        if (e.dist < minDist[u][v]) minDist[u][v] = e.dist;
        if (e.risk < minRisk[u][v]) minRisk[u][v] = e.risk;
        if (e.battery < minBatt[u][v]) minBatt[u][v] = e.battery;
      }
    }
  }

  const symDist = Array.from({ length: size }, () => new Float64Array(size));
  const symRisk = Array.from({ length: size }, () => new Float64Array(size));
  const symBatt = Array.from({ length: size }, () => new Float64Array(size));

  for (let u = 0; u < size; u++) {
    for (let v = 0; v < size; v++) {
      symDist[u][v] = Math.min(minDist[u][v], minDist[v][u]);
      symRisk[u][v] = Math.min(minRisk[u][v], minRisk[v][u]);
      symBatt[u][v] = Math.min(minBatt[u][v], minBatt[v][u]);
    }
  }

  return { minDist, minRisk, minBatt, symDist, symRisk, symBatt };
}

function buildInitialIncumbents(ctx) {
  const N = ctx.visGraph.numDestinations;
  const archive = [];
  const weights = [1.0, 0.7, 0.3, 0.0];

  for (let wIdx = 0; wIdx < weights.length; wIdx++) {
    const alpha = weights[wIdx];
    const mIdx = wIdx < ctx.matrices.length ? wIdx : 0;
    const mat = ctx.matrices[mIdx];
    const visited = new Uint8Array(N + 1);
    const tour = [];
    let cur = 0;

    for (let step = 0; step < N; step++) {
      let best = -1;
      let bestScore = Infinity;
      for (let v = 1; v <= N; v++) {
        if (visited[v]) continue;
        const e = mat[cur][v];
        if (!e) continue;
        const score = alpha * (e.dist / 100.0) + (1 - alpha) * (e.risk / 12.0);
        if (score < bestScore) {
          bestScore = score;
          best = v;
        }
      }
      if (best === -1) break;
      visited[best] = 1;
      tour.push(best);
      cur = best;
    }

    if (tour.length === N) {
      for (let mode = 0; mode < ctx.matrices.length; mode++) {
        const res = evaluateTour(tour, ctx, mode, null, false);
        if (res.feasible) updateParetoArchive(archive, res, 80);
      }
    }
  }
  return archive;
}

export function solveExactBB(ctx, options = {}) {
  const t0 = performance.now();
  const N = ctx.visGraph.numDestinations;
  const B = ctx.batteryCapacity;
  const timeLimitMs = options.timeLimitMs ?? (N <= 10 ? 8000 : 2500);
  const modes = options.modesToExplore ?? [0, 3];

  const tables = buildLowerBoundTables(ctx);
  const archive = buildInitialIncumbents(ctx);

  let nodesExplored = 0;
  let nodesPruned = 0;
  let leavesEvaluated = 0;
  let timedOut = false;

  const perModeLimit = timeLimitMs / modes.length;

  for (let mPos = 0; mPos < modes.length; mPos++) {
    const modeIdx = modes[mPos];
    const mat = ctx.matrices[modeIdx];
    const minRet = ctx.minBatteryToCharger[modeIdx];
    const alpha = ctx.alphas[modeIdx];
    const riskWeight = 1.0 - alpha;
    const modeDeadline = t0 + (mPos + 1) * perModeLimit;

    const visited = new Uint8Array(N + 1);
    const partialTour = new Int32Array(N);

    const size = N + 1;
    const mSymDist = Array.from({ length: size }, (_, u) => {
      const row = new Float64Array(size);
      for (let v = 0; v < size; v++) {
        row[v] = u === v ? 0 : Math.min(mat[u][v].dist, mat[v][u].dist);
      }
      return row;
    });
    const mSymRisk = Array.from({ length: size }, (_, u) => {
      const row = new Float64Array(size);
      for (let v = 0; v < size; v++) {
        row[v] = u === v ? 0 : Math.min(mat[u][v].risk, mat[v][u].risk);
      }
      return row;
    });
    const mSymBatt = Array.from({ length: size }, (_, u) => {
      const row = new Float64Array(size);
      for (let v = 0; v < size; v++) {
        row[v] = u === v ? 0 : Math.min(mat[u][v].battery, mat[v][u].battery);
      }
      return row;
    });

    const isPrunedByArchive = (lbDist, lbRisk, lbRech) => {
      const lbVec = { distance: lbDist, risk: lbRisk, recharges: lbRech };
      for (let i = 0; i < archive.length; i++) {
        if (dominates(archive[i], lbVec)) return true;
      }
      return false;
    };

    const dfs = (depth, cur, accDist, accRisk, accRech, remBatt) => {
      nodesExplored++;
      if ((nodesExplored & 1023) === 0 && performance.now() >= modeDeadline) {
        timedOut = true;
        return;
      }
      if (timedOut && performance.now() >= modeDeadline) return;

      if (depth === N) {
        leavesEvaluated++;
        const tourArr = Array.from(partialTour);
        for (let m = 0; m < ctx.matrices.length; m++) {
          const sol = evaluateTour(tourArr, ctx, m, null, false);
          if (sol.feasible) {
            updateParetoArchive(archive, sol, 80);
          }
        }
        return;
      }

      const unvisited = [];
      for (let v = 1; v <= N; v++) {
        if (!visited[v]) unvisited.push(v);
      }

      let minOutDist = Infinity;
      let minOutRisk = Infinity;
      let minOutBatt = Infinity;
      let minRetDist = Infinity;
      let minRetRisk = Infinity;
      let minRetBatt = Infinity;

      for (let i = 0; i < unvisited.length; i++) {
        const v = unvisited[i];
        const eOut = mat[cur][v];
        const eRet = mat[v][0];
        if (eOut.dist < minOutDist) minOutDist = eOut.dist;
        if (eOut.risk < minOutRisk) minOutRisk = eOut.risk;
        if (eOut.battery < minOutBatt) minOutBatt = eOut.battery;
        if (eRet.dist < minRetDist) minRetDist = eRet.dist;
        if (eRet.risk < minRetRisk) minRetRisk = eRet.risk;
        if (eRet.battery < minRetBatt) minRetBatt = eRet.battery;
      }

      const mstD = mstLowerBound(unvisited, mSymDist);
      const mstR = mstLowerBound(unvisited, mSymRisk);
      const mstB = mstLowerBound(unvisited, mSymBatt);

      const lbDist = accDist + minOutDist + mstD + minRetDist;
      const lbRisk = accRisk + minOutRisk + mstR + minRetRisk;
      const lbBatt = minOutBatt + mstB + minRetBatt;
      const extraRech = lbBatt > remBatt + EPS ? Math.ceil((lbBatt - remBatt) / B) : 0;
      const lbRech = accRech + extraRech;

      if (isPrunedByArchive(lbDist, lbRisk, lbRech)) {
        nodesPruned++;
        return;
      }

      const candidates = unvisited.map((v) => {
        const e = mat[cur][v];
        const score = alpha * (e.dist / 100.0) + riskWeight * (e.risk / 12.0);
        return { v, score };
      });
      candidates.sort((a, b) => a.score - b.score);

      for (let i = 0; i < candidates.length; i++) {
        const next = candidates[i].v;
        const direct = mat[cur][next];
        if (!direct) continue;

        let nextDist = accDist;
        let nextRisk = accRisk;
        let nextRech = accRech;
        let nextBatt = remBatt;
        let feasibleStep = false;

        if (direct.battery + minRet[next] <= remBatt + EPS) {
          nextDist += direct.dist;
          nextRisk += direct.risk;
          nextBatt -= direct.battery;
          feasibleStep = true;
        } else {

          let bestC = -1;
          let bestScore = Infinity;
          for (const c of ctx.chargerIndices) {
            if (c === cur) continue;
            const l1 = mat[cur][c];
            const l2 = mat[c][next];
            if (!l1 || !l2) continue;
            if (l1.battery <= remBatt + EPS && l2.battery + minRet[next] <= B + EPS) {
              const sc =
                alpha * ((l1.dist + l2.dist) / 100.0) +
                riskWeight * ((l1.risk + l2.risk) / 12.0);
              if (sc < bestScore) {
                bestScore = sc;
                bestC = c;
              }
            }
          }
          if (bestC !== -1) {
            const l1 = mat[cur][bestC];
            const l2 = mat[bestC][next];
            nextDist += l1.dist + l2.dist;
            nextRisk += l1.risk + l2.risk;
            nextRech += 1;
            nextBatt = B - l2.battery;
            feasibleStep = true;
          }
        }

        if (!feasibleStep) continue;

        visited[next] = 1;
        partialTour[depth] = next;
        dfs(depth + 1, next, nextDist, nextRisk, nextRech, nextBatt);
        visited[next] = 0;

        if (timedOut && performance.now() >= modeDeadline) return;
      }
    };

    timedOut = false;
    dfs(0, 0, 0, 0, 0, B);
  }

  const finalFront = filterParetoFront(archive);
  const elapsedMs = performance.now() - t0;

  return {
    algorithm: 'exact_bb',
    paretoFront: finalFront,
    elapsedMs,
    optimalCertified: !timedOut,
    stats: {
      nodesExplored,
      nodesPruned,
      leavesEvaluated,
      timedOut,
      pruningRatio:
        nodesExplored > 0 ? Number((nodesPruned / nodesExplored).toFixed(4)) : 0,
      globalMinDistEdge: tables.minDist[0][1] || 0,
    },
  };
}
