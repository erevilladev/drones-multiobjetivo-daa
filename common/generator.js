// Generador determinista de instancias urbanas en formato JSON.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SeededRandom } from './prng.js';
import { pointInPolygon, pointToPolygonDistance, euclidean } from './geometry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATASETS_DIR = path.resolve(__dirname, '..', 'datasets');

const NO_FLY_CATALOG = [
  {
    id: 'NFZ_1',
    name: 'Helipuerto Hospital Central',
    type: 'hospital_helipad',
    risk_radius: 105,
    risk_intensity: 2.2,
    vertices: [
      { x: 310, y: 560 },
      { x: 430, y: 565 },
      { x: 445, y: 685 },
      { x: 330, y: 710 },
      { x: 285, y: 630 },
    ],
  },
  {
    id: 'NFZ_2',
    name: 'Estadio Municipal y Recinto Ferial',
    type: 'stadium',
    risk_radius: 110,
    risk_intensity: 2.4,
    vertices: [
      { x: 585, y: 300 },
      { x: 725, y: 310 },
      { x: 745, y: 425 },
      { x: 610, y: 445 },
      { x: 565, y: 370 },
    ],
  },
  {
    id: 'NFZ_3',
    name: 'Edificio Gubernamental / Seguridad',
    type: 'government',
    risk_radius: 95,
    risk_intensity: 2.0,
    vertices: [
      { x: 265, y: 245 },
      { x: 395, y: 230 },
      { x: 415, y: 345 },
      { x: 295, y: 365 },
    ],
  },
  {
    id: 'NFZ_4',
    name: 'Subestación Eléctrica Noreste',
    type: 'power_substation',
    risk_radius: 90,
    risk_intensity: 1.9,
    vertices: [
      { x: 620, y: 610 },
      { x: 745, y: 600 },
      { x: 760, y: 710 },
      { x: 640, y: 725 },
    ],
  },
  {
    id: 'NFZ_5',
    name: 'Campus Escolar Sur',
    type: 'school_campus',
    risk_radius: 95,
    risk_intensity: 2.1,
    vertices: [
      { x: 435, y: 115 },
      { x: 555, y: 105 },
      { x: 565, y: 205 },
      { x: 445, y: 215 },
    ],
  },
  {
    id: 'NFZ_6',
    name: 'Torre de Telecomunicaciones Norte',
    type: 'telecom_tower',
    risk_radius: 85,
    risk_intensity: 1.8,
    vertices: [
      { x: 455, y: 790 },
      { x: 575, y: 785 },
      { x: 585, y: 880 },
      { x: 465, y: 890 },
    ],
  },
];

const RISK_ZONES = [
  { id: 'RZ_1', name: 'Avenida Comercial Centro', x: 500, y: 420, radius: 135, intensity: 6.5 },
  { id: 'RZ_2', name: 'Plaza Mayor y Mercado', x: 375, y: 495, radius: 120, intensity: 5.5 },
  { id: 'RZ_3', name: 'Distrito Universitario', x: 645, y: 520, radius: 125, intensity: 5.2 },
  { id: 'RZ_4', name: 'Estación Intermodal', x: 245, y: 455, radius: 105, intensity: 4.6 },
];

const CHARGING_STATIONS = [
  { id: 'C1', name: 'Estación Suroeste', x: 180, y: 180 },
  { id: 'C2', name: 'Estación Sureste', x: 830, y: 190 },
  { id: 'C3', name: 'Estación Noroeste', x: 180, y: 820 },
  { id: 'C4', name: 'Estación Noreste', x: 830, y: 820 },
];

export function generateInstance({ numDestinations, numNoFly, seed, batteryCapacity = 1350 }) {
  const rng = new SeededRandom(seed);
  const mapSize = 1000;
  const hub = { id: 0, name: 'Hub Central', x: 500, y: 500 };
  const noFlyZones = NO_FLY_CATALOG.slice(0, numNoFly);

  const isPointClear = (pt, existingPts, minNodeDist = 65, minPolyDist = 26) => {
    if (pt.x < 55 || pt.x > mapSize - 55 || pt.y < 55 || pt.y > mapSize - 55) {
      return false;
    }
    for (const z of noFlyZones) {
      if (pointInPolygon(pt, z.vertices)) return false;
      if (pointToPolygonDistance(pt, z.vertices) < minPolyDist) return false;
    }
    for (const other of existingPts) {
      if (euclidean(pt, other) < minNodeDist) return false;
    }
    return true;
  };

  const occupied = [hub, ...CHARGING_STATIONS];
  const destinations = [];

  let attempts = 0;
  while (destinations.length < numDestinations && attempts < 20000) {
    attempts++;
    const idx = destinations.length;
    const baseAngle = (2 * Math.PI * idx) / numDestinations;
    const angle = baseAngle + rng.range(-0.35, 0.35);
    const radius = rng.range(115, 455);
    const pt = {
      x: Math.round(hub.x + radius * Math.cos(angle)),
      y: Math.round(hub.y + radius * Math.sin(angle)),
    };
    const minDist = numDestinations >= 20 ? 58 : 75;
    if (isPointClear(pt, occupied, minDist, 24)) {
      const dest = {
        id: idx + 1,
        name: `D${idx + 1}`,
        x: pt.x,
        y: pt.y,
        demand_kg: Number(rng.range(0.5, 3.0).toFixed(2)),
      };
      destinations.push(dest);
      occupied.push(dest);
    }
  }

  if (destinations.length !== numDestinations) {
    throw new Error(`No se pudieron ubicar los ${numDestinations} destinos.`);
  }

  return {
    name: `city_n${numDestinations}`,
    description: `Instancia urbana sintética reproducible con N=${numDestinations} destinos y ${numNoFly} zonas no-fly`,
    seed,
    map_size: mapSize,
    battery_capacity: batteryCapacity,
    safety_margin: 4.5,
    wind: { x: 0.14, y: -0.09 },
    hub,
    destinations,
    charging_stations: CHARGING_STATIONS,
    no_fly_zones: noFlyZones,
    risk_zones: RISK_ZONES,
  };
}

export function generateAllDatasets() {
  fs.mkdirSync(DATASETS_DIR, { recursive: true });
  const specs = [
    { numDestinations: 10, numNoFly: 3, seed: 202610, batteryCapacity: 1250 },
    { numDestinations: 15, numNoFly: 4, seed: 202615, batteryCapacity: 1250 },
    { numDestinations: 20, numNoFly: 5, seed: 202620, batteryCapacity: 1250 },
    { numDestinations: 25, numNoFly: 6, seed: 202625, batteryCapacity: 1250 },
  ];

  const generated = [];
  for (const spec of specs) {
    const inst = generateInstance(spec);
    const outPath = path.join(DATASETS_DIR, `${inst.name}.json`);
    fs.writeFileSync(outPath, JSON.stringify(inst, null, 2), 'utf8');
    generated.push({ file: outPath, name: inst.name, N: spec.numDestinations, noFly: spec.numNoFly });
  }
  return generated;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const list = generateAllDatasets();
  console.log('Instancias JSON generadas correctamente:');
  for (const item of list) {
    console.log(` - ${item.name}: N=${item.N} destinos, ${item.noFly} polígonos no-fly -> ${item.file}`);
  }
}
