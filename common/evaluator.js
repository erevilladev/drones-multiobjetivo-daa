// Evaluador multiobjetivo de tours con gestion de bateria y recargas.

const EPS = 1e-9;

export function selectBestCharger(u, v, remBatt, ctx, modeIdx = 0, riskWeight = 0.5) {
  const mat = ctx.matrices[modeIdx];
  const minRet = ctx.minBatteryToCharger[modeIdx];
  const B = ctx.batteryCapacity;

  let bestCharger = -1;
  let bestScore = Infinity;

  for (const c of ctx.chargerIndices) {
    if (c === u) continue;
    const leg1 = mat[u][c];
    const leg2 = mat[c][v];
    if (!leg1 || !leg2) continue;

    if (leg1.battery <= remBatt + EPS && leg2.battery + minRet[v] <= B + EPS) {
      const dist = leg1.dist + leg2.dist;
      const risk = leg1.risk + leg2.risk;
      const score = (1 - riskWeight) * (dist / 100.0) + riskWeight * (risk / 12.0);
      if (score < bestScore) {
        bestScore = score;
        bestCharger = c;
      }
    }
  }

  return bestCharger;
}

export function evaluateTour(
  tour,
  ctx,
  modeIdx = 0,
  legModes = null,
  buildWaypoints = false
) {
  const N = tour.length;
  const B = ctx.batteryCapacity;
  const riskWeight = 1.0 - ctx.alphas[modeIdx];

  let totalDist = 0;
  let totalRisk = 0;
  let totalBatt = 0;
  let recharges = 0;
  let remBatt = B;

  const operationalSeq = [0];
  const waypoints = buildWaypoints ? [0] : null;

  const appendPath = (mat, from, to) => {
    if (!buildWaypoints) return;
    const p = mat[from][to].path;
    for (let k = 1; k < p.length; k++) {
      waypoints.push(p[k]);
    }
  };

  let cur = 0;
  for (let step = 0; step <= N; step++) {
    const next = step < N ? tour[step] : 0;
    const mIdx = legModes ? legModes[step] : modeIdx;
    const mat = ctx.matrices[mIdx];
    const minRet = ctx.minBatteryToCharger[mIdx];
    const direct = mat[cur][next];

    if (!direct) {
      return { feasible: false };
    }

    const neededAfter = next === 0 ? 0 : minRet[next];

    if (direct.battery + neededAfter <= remBatt + EPS) {
      totalDist += direct.dist;
      totalRisk += direct.risk;
      totalBatt += direct.battery;
      remBatt -= direct.battery;
      operationalSeq.push(next);
      appendPath(mat, cur, next);
      cur = next;
    } else {

      const charger = selectBestCharger(
        cur,
        next,
        remBatt,
        ctx,
        mIdx,
        riskWeight
      );

      if (charger === -1) {

        const fallbackMat = ctx.matrices[0];
        const fallbackCharger = selectBestCharger(cur, next, remBatt, ctx, 0, 0.0);
        if (fallbackCharger === -1) {
          return { feasible: false };
        }
        const leg1 = fallbackMat[cur][fallbackCharger];
        const leg2 = fallbackMat[fallbackCharger][next];
        totalDist += leg1.dist + leg2.dist;
        totalRisk += leg1.risk + leg2.risk;
        totalBatt += leg1.battery + leg2.battery;
        recharges += 1;
        remBatt = B - leg2.battery;
        operationalSeq.push(fallbackCharger, next);
        appendPath(fallbackMat, cur, fallbackCharger);
        appendPath(fallbackMat, fallbackCharger, next);
        cur = next;
      } else {
        const leg1 = mat[cur][charger];
        const leg2 = mat[charger][next];
        totalDist += leg1.dist + leg2.dist;
        totalRisk += leg1.risk + leg2.risk;
        totalBatt += leg1.battery + leg2.battery;
        recharges += 1;
        remBatt = B - leg2.battery;
        operationalSeq.push(charger, next);
        appendPath(mat, cur, charger);
        appendPath(mat, charger, next);
        cur = next;
      }
    }
  }

  return {
    feasible: true,
    distance: totalDist,
    risk: totalRisk,
    recharges,
    batteryUsed: totalBatt,
    tour: tour.slice(),
    modeIdx,
    legModes: legModes ? legModes.slice() : null,
    operationalSeq,
    waypoints,
  };
}
