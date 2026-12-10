// Dominancia de Pareto, crowding distance (NSGA-II), hipervolumen 3D exacto y diversidad.

const EPS = 1e-9;

export function dominates(a, b) {
  const leq =
    a.distance <= b.distance + EPS &&
    a.risk <= b.risk + EPS &&
    a.recharges <= b.recharges;
  if (!leq) return false;
  return (
    a.distance < b.distance - EPS ||
    a.risk < b.risk - EPS ||
    a.recharges < b.recharges
  );
}

export function isDuplicateObjective(a, b, tol = 1e-4) {
  return (
    Math.abs(a.distance - b.distance) <= tol &&
    Math.abs(a.risk - b.risk) <= tol &&
    a.recharges === b.recharges
  );
}

export function filterParetoFront(solutions) {
  const front = [];
  for (const cand of solutions) {
    if (!cand || !cand.feasible) continue;
    let dominated = false;
    let duplicate = false;
    for (let i = 0; i < front.length; i++) {
      if (isDuplicateObjective(front[i], cand)) {
        duplicate = true;
        break;
      }
      if (dominates(front[i], cand)) {
        dominated = true;
        break;
      }
    }
    if (dominated || duplicate) continue;

    for (let i = front.length - 1; i >= 0; i--) {
      if (dominates(cand, front[i])) {
        front.splice(i, 1);
      }
    }
    front.push(cand);
  }

  front.sort((a, b) =>
    a.distance !== b.distance ? a.distance - b.distance : a.risk - b.risk
  );
  return front;
}

export function updateParetoArchive(archive, cand, maxSize = 60) {
  if (!cand || !cand.feasible) return false;
  for (let i = 0; i < archive.length; i++) {
    if (isDuplicateObjective(archive[i], cand)) return false;
    if (dominates(archive[i], cand)) return false;
  }
  for (let i = archive.length - 1; i >= 0; i--) {
    if (dominates(cand, archive[i])) {
      archive.splice(i, 1);
    }
  }
  archive.push(cand);

  if (archive.length > maxSize) {
    pruneByCrowdingDistance(archive, maxSize);
  }
  return true;
}

export function pruneByCrowdingDistance(front, maxSize) {
  while (front.length > maxSize) {
    const m = front.length;
    const crowding = new Float64Array(m);
    const keys = ['distance', 'risk', 'recharges'];

    for (const key of keys) {
      const idx = Array.from({ length: m }, (_, i) => i).sort(
        (a, b) => front[a][key] - front[b][key]
      );
      crowding[idx[0]] = Infinity;
      crowding[idx[m - 1]] = Infinity;
      const span = front[idx[m - 1]][key] - front[idx[0]][key];
      if (span <= EPS) continue;
      for (let k = 1; k < m - 1; k++) {
        crowding[idx[k]] +=
          (front[idx[k + 1]][key] - front[idx[k - 1]][key]) / span;
      }
    }

    let minIdx = 0;
    let minVal = crowding[0];
    for (let i = 1; i < m; i++) {
      if (crowding[i] < minVal) {
        minVal = crowding[i];
        minIdx = i;
      }
    }
    front.splice(minIdx, 1);
  }
}

export function computeNormalizationBounds(allFronts) {
  const min = { distance: Infinity, risk: Infinity, recharges: Infinity };
  const max = { distance: -Infinity, risk: -Infinity, recharges: -Infinity };

  for (const front of allFronts) {
    for (const s of front) {
      if (s.distance < min.distance) min.distance = s.distance;
      if (s.risk < min.risk) min.risk = s.risk;
      if (s.recharges < min.recharges) min.recharges = s.recharges;
      if (s.distance > max.distance) max.distance = s.distance;
      if (s.risk > max.risk) max.risk = s.risk;
      if (s.recharges > max.recharges) max.recharges = s.recharges;
    }
  }

  return { min, max };
}

export function normalizePoint(s, bounds) {
  const norm = (val, lo, hi) => (hi - lo > EPS ? (val - lo) / (hi - lo) : 0.0);
  return {
    d: norm(s.distance, bounds.min.distance, bounds.max.distance),
    r: norm(s.risk, bounds.min.risk, bounds.max.risk),
    c: norm(s.recharges, bounds.min.recharges, bounds.max.recharges),
    rawC: s.recharges,
  };
}

export function hypervolume2D(points2D, refX = 1.1, refY = 1.1) {

  const valid = points2D.filter((p) => p.d < refX && p.r < refY);
  if (valid.length === 0) return 0;

  valid.sort((a, b) => (a.d !== b.d ? a.d - b.d : a.r - b.r));

  const nd = [];
  let minR = Infinity;
  for (const p of valid) {
    if (p.r < minR - EPS) {
      nd.push(p);
      minR = p.r;
    }
  }

  let area = 0;
  let prevR = refY;
  for (let i = 0; i < nd.length; i++) {
    const p = nd[i];
    const width = refX - p.d;
    const height = prevR - p.r;
    area += width * height;
    prevR = p.r;
  }
  return area;
}

export function hypervolume3D(front, bounds, ref = 1.1) {
  if (!front || front.length === 0) return 0;
  const pts = front
    .map((s) => normalizePoint(s, bounds))
    .filter((p) => p.d < ref && p.r < ref && p.c < ref);
  if (pts.length === 0) return 0;

  const cVals = Array.from(new Set(pts.map((p) => p.c))).sort((a, b) => a - b);

  let volume = 0;
  for (let i = 0; i < cVals.length; i++) {
    const cLow = cVals[i];
    const cHigh = i + 1 < cVals.length ? cVals[i + 1] : ref;
    const thickness = cHigh - cLow;
    if (thickness <= EPS) continue;

    const slicePts = pts.filter((p) => p.c <= cLow + EPS);
    const area2D = hypervolume2D(slicePts, ref, ref);
    volume += area2D * thickness;
  }

  return volume;
}

export function hypervolume2DNormalized(front, bounds, ref = 1.1) {
  if (!front || front.length === 0) return 0;
  const pts = front.map((s) => normalizePoint(s, bounds));
  return hypervolume2D(pts, ref, ref);
}

export function paretoDiversity(front, bounds) {
  if (!front || front.length < 2) return 0;
  const pts = front.map((s) => normalizePoint(s, bounds));
  let sumDist = 0;
  let pairs = 0;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dd = pts[i].d - pts[j].d;
      const dr = pts[i].r - pts[j].r;
      const dc = pts[i].c - pts[j].c;
      sumDist += Math.sqrt(dd * dd + dr * dr + dc * dc);
      pairs++;
    }
  }
  return pairs > 0 ? sumDist / pairs : 0;
}
