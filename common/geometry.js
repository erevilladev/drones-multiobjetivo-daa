// Geometria computacional (Tema 7): interseccion de segmentos, ray-casting y grafo de visibilidad.

const EPS = 1e-9;

export function euclidean(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export function cross(p, q, r) {
  return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
}

export function orientation(p, q, r) {
  const val = cross(p, q, r);
  if (Math.abs(val) <= EPS) return 0;
  return val > 0 ? 2 : 1;
}

export function onSegment(p, q, r) {
  return (
    q.x <= Math.max(p.x, r.x) + EPS &&
    q.x >= Math.min(p.x, r.x) - EPS &&
    q.y <= Math.max(p.y, r.y) + EPS &&
    q.y >= Math.min(p.y, r.y) - EPS
  );
}

export function segmentsIntersect(p1, q1, p2, q2) {
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);

  if (o1 !== o2 && o3 !== o4) return true;

  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;

  return false;
}

export function pointInPolygon(pt, vertices) {
  const n = vertices.length;

  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    if (orientation(a, pt, b) === 0 && onSegment(a, pt, b)) {
      return true;
    }
  }

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;

    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointToSegmentDistance(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EPS) return euclidean(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function pointToPolygonDistance(p, vertices) {
  let minD = Infinity;
  const n = vertices.length;
  for (let i = 0; i < n; i++) {
    const d = pointToSegmentDistance(p, vertices[i], vertices[(i + 1) % n]);
    if (d < minD) minD = d;
  }
  return minD;
}

export function segmentIntersectsPolygon(p, q, vertices) {
  const n = vertices.length;
  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    if (segmentsIntersect(p, q, a, b)) {
      return true;
    }
  }

  const mid = { x: 0.5 * (p.x + q.x), y: 0.5 * (p.y + q.y) };
  if (pointInPolygon(mid, vertices)) return true;
  if (pointInPolygon(p, vertices) || pointInPolygon(q, vertices)) return true;
  return false;
}

export function segmentIsCollisionFree(p, q, noFlyZones) {
  for (let i = 0; i < noFlyZones.length; i++) {
    if (segmentIntersectsPolygon(p, q, noFlyZones[i].vertices)) {
      return false;
    }
  }
  return true;
}

export function expandPolygonVertices(vertices, margin = 4.0) {
  const n = vertices.length;

  let cx = 0;
  let cy = 0;
  for (const v of vertices) {
    cx += v.x;
    cy += v.y;
  }
  cx /= n;
  cy /= n;

  const expanded = [];
  for (let i = 0; i < n; i++) {
    const v = vertices[i];
    const dx = v.x - cx;
    const dy = v.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    expanded.push({
      x: v.x + (dx / len) * margin,
      y: v.y + (dy / len) * margin,
    });
  }
  return expanded;
}

export function riskDensityAt(pt, instance) {
  let rho = 0.06;

  if (instance.risk_zones) {
    for (const rz of instance.risk_zones) {
      const dx = pt.x - rz.x;
      const dy = pt.y - rz.y;
      const d2 = dx * dx + dy * dy;
      const sigma2 = rz.radius * rz.radius;
      rho += rz.intensity * Math.exp(-d2 / (2 * sigma2));
    }
  }

  for (const nfz of instance.no_fly_zones) {
    const dist = pointToPolygonDistance(pt, nfz.vertices);
    const r = nfz.risk_radius || 95;
    const inten = nfz.risk_intensity || 3.8;
    rho += inten * Math.exp(-(dist * dist) / (2 * r * r));
  }

  return rho;
}

export function computeSegmentWeights(u, v, instance) {
  const dist = euclidean(u, v);
  if (dist <= EPS) {
    return { dist: 0, risk: 0, battery: 0 };
  }

  const ts = [0, 0.25, 0.5, 0.75, 1.0];
  const coeffs = [1, 4, 2, 4, 1];
  let integral = 0;
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    const pt = { x: u.x + t * (v.x - u.x), y: u.y + t * (v.y - u.y) };
    integral += coeffs[i] * riskDensityAt(pt, instance);
  }
  const avgRho = integral / 12.0;
  const risk = (dist / 100.0) * avgRho * 10.0;

  const wind = instance.wind || { x: 0.14, y: -0.09 };
  const ux = (v.x - u.x) / dist;
  const uy = (v.y - u.y) / dist;

  const headwind = -(ux * wind.x + uy * wind.y);
  const energyFactor = Math.max(0.82, 1.0 + 0.9 * headwind);
  const battery = dist * energyFactor;

  return { dist, risk, battery };
}

export function buildVisibilityGraph(instance) {
  const nodes = [];

  nodes.push({
    idx: 0,
    type: 'hub',
    id: instance.hub.id,
    x: instance.hub.x,
    y: instance.hub.y,
    name: instance.hub.name || 'Hub',
  });

  for (const d of instance.destinations) {
    nodes.push({
      idx: nodes.length,
      type: 'destination',
      id: d.id,
      x: d.x,
      y: d.y,
      name: d.name || `D${d.id}`,
    });
  }

  const chargerStartIdx = nodes.length;
  for (const c of instance.charging_stations) {
    nodes.push({
      idx: nodes.length,
      type: 'charger',
      id: c.id,
      x: c.x,
      y: c.y,
      name: c.name || `C${c.id}`,
    });
  }
  const operationalCount = nodes.length;

  const margin = instance.safety_margin || 4.5;
  for (const nfz of instance.no_fly_zones) {
    const expVerts = expandPolygonVertices(nfz.vertices, margin);
    for (let k = 0; k < expVerts.length; k++) {
      const pt = expVerts[k];

      if (
        pt.x >= 0 &&
        pt.x <= instance.map_size &&
        pt.y >= 0 &&
        pt.y <= instance.map_size &&
        !instance.no_fly_zones.some((z) => pointInPolygon(pt, z.vertices))
      ) {
        nodes.push({
          idx: nodes.length,
          type: 'waypoint',
          id: `${nfz.id}_v${k}`,
          x: pt.x,
          y: pt.y,
          name: `${nfz.id}_v${k}`,
        });
      }
    }
  }

  const V = nodes.length;
  const adj = Array.from({ length: V }, () => []);
  let segmentTests = 0;
  let visibleEdges = 0;

  for (let i = 0; i < V; i++) {
    for (let j = i + 1; j < V; j++) {
      segmentTests++;
      if (segmentIsCollisionFree(nodes[i], nodes[j], instance.no_fly_zones)) {
        const wIJ = computeSegmentWeights(nodes[i], nodes[j], instance);
        const wJI = computeSegmentWeights(nodes[j], nodes[i], instance);
        adj[i].push({ to: j, ...wIJ });
        adj[j].push({ to: i, ...wJI });
        visibleEdges += 2;
      }
    }
  }

  return {
    nodes,
    adj,
    V,
    numDestinations: instance.destinations.length,
    numChargers: instance.charging_stations.length,
    chargerStartIdx,
    operationalCount,
    stats: {
      totalVertices: V,
      operationalVertices: operationalCount,
      waypointVertices: V - operationalCount,
      segmentTests,
      visibleDirectedEdges: visibleEdges,
    },
  };
}

class MinHeap {
  constructor() {
    this.data = [];
  }
  push(item) {
    this.data.push(item);
    let i = this.data.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.data[p].key <= this.data[i].key) break;
      [this.data[p], this.data[i]] = [this.data[i], this.data[p]];
      i = p;
    }
  }
  pop() {
    const top = this.data[0];
    const last = this.data.pop();
    if (this.data.length > 0) {
      this.data[0] = last;
      let i = 0;
      const n = this.data.length;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        if (l < n && this.data[l].key < this.data[smallest].key) smallest = l;
        if (r < n && this.data[r].key < this.data[smallest].key) smallest = r;
        if (smallest === i) break;
        [this.data[i], this.data[smallest]] = [this.data[smallest], this.data[i]];
        i = smallest;
      }
    }
    return top;
  }
  get size() {
    return this.data.length;
  }
}

export function computeAllPairsPaths(visGraph, alpha = 1.0) {
  const { V, adj, operationalCount } = visGraph;
  const dScale = 100.0;
  const rScale = 12.0;

  const matrix = Array.from({ length: operationalCount }, () =>
    new Array(operationalCount).fill(null)
  );

  for (let src = 0; src < operationalCount; src++) {
    const bestCost = new Float64Array(V).fill(Infinity);
    const bestDist = new Float64Array(V).fill(Infinity);
    const bestRisk = new Float64Array(V).fill(Infinity);
    const bestBatt = new Float64Array(V).fill(Infinity);
    const parent = new Int32Array(V).fill(-1);

    bestCost[src] = 0;
    bestDist[src] = 0;
    bestRisk[src] = 0;
    bestBatt[src] = 0;

    const heap = new MinHeap();
    heap.push({ node: src, key: 0 });

    while (heap.size > 0) {
      const { node: u, key } = heap.pop();
      if (key > bestCost[u] + EPS) continue;

      const edges = adj[u];
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const edgeCost =
          alpha * (e.dist / dScale) + (1 - alpha) * (e.risk / rScale);
        const nc = bestCost[u] + edgeCost;
        if (nc + EPS < bestCost[e.to]) {
          bestCost[e.to] = nc;
          bestDist[e.to] = bestDist[u] + e.dist;
          bestRisk[e.to] = bestRisk[u] + e.risk;
          bestBatt[e.to] = bestBatt[u] + e.battery;
          parent[e.to] = u;
          heap.push({ node: e.to, key: nc });
        }
      }
    }

    for (let dst = 0; dst < operationalCount; dst++) {
      if (src === dst) {
        matrix[src][dst] = { dist: 0, risk: 0, battery: 0, path: [src] };
      } else if (bestCost[dst] < Infinity) {
        const path = [];
        let cur = dst;
        while (cur !== -1) {
          path.push(cur);
          cur = parent[cur];
        }
        path.reverse();
        matrix[src][dst] = {
          dist: bestDist[dst],
          risk: bestRisk[dst],
          battery: bestBatt[dst],
          path,
        };
      }
    }
  }

  return matrix;
}

export function buildRoutingContext(instance) {
  const visGraph = buildVisibilityGraph(instance);
  const alphas = [1.0, 0.65, 0.35, 0.0];
  const matrices = alphas.map((a) => computeAllPairsPaths(visGraph, a));

  const chargerIndices = [0];
  for (let i = visGraph.chargerStartIdx; i < visGraph.operationalCount; i++) {
    chargerIndices.push(i);
  }

  const minBatteryToCharger = matrices.map((mat) => {
    const arr = new Float64Array(visGraph.operationalCount);
    for (let u = 0; u < visGraph.operationalCount; u++) {
      let minB = Infinity;
      for (const c of chargerIndices) {
        if (mat[u][c] && mat[u][c].battery < minB) {
          minB = mat[u][c].battery;
        }
      }
      arr[u] = minB;
    }
    return arr;
  });

  return {
    instance,
    visGraph,
    alphas,
    matrices,
    chargerIndices,
    minBatteryToCharger,
    batteryCapacity: instance.battery_capacity,
  };
}

export function verifyRouteNoFly(waypointIndices, visGraph, noFlyZones) {
  for (let i = 0; i < waypointIndices.length - 1; i++) {
    const a = visGraph.nodes[waypointIndices[i]];
    const b = visGraph.nodes[waypointIndices[i + 1]];
    if (!segmentIsCollisionFree(a, b, noFlyZones)) {
      return { valid: false, failedSegment: [waypointIndices[i], waypointIndices[i + 1]] };
    }
  }
  return { valid: true };
}
