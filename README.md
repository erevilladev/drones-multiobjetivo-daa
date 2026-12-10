# Actividad 2 - Planificacion multiobjetivo de rutas de drones

Proyecto de la asignatura Diseno Avanzado de Algoritmos. Resuelve la planificacion de rutas de drones en entornos urbanos con zonas restringidas (no-fly), consumo de bateria con recargas y optimizacion multiobjetivo (distancia, riesgo y numero de recargas).

## Estructura

- `exact_bb/`: Branch-and-Bound multiobjetivo con cotas MST y poda por dominancia.
- `geo_heuristic/`: heuristica geometrica sobre grafo de visibilidad y 2-opt.
- `metaheuristic/`: Simulated Annealing multiobjetivo (MOSA) con archivo no dominado.
- `common/`: funciones geometricas (interseccion de segmentos, ray-casting, grafo de visibilidad), evaluador, metricas de Pareto y generador de instancias.
- `datasets/`: instancias de prueba en JSON (`city_n10.json`, `city_n15.json`, `city_n20.json`, `city_n25.json`).
- `experiments/`: ejecucion de experimentos (5 replicas) y generacion de graficas.
- `results/`: resultados exportados (`summary.csv`, `summary.json`) y graficas.

## Requisitos

- Node.js 18 o superior (no requiere instalar dependencias).

## Uso

Ejecutar todos los experimentos:

```bash
make run
```

o con Node:

```bash
node run.js --all
```

Resolver una instancia concreta:

```bash
node run.js datasets/city_n10.json
```

Tambien se puede elegir un algoritmo especifico:

```bash
node run.js datasets/city_n15.json --algo=metaheuristic --seed=1001
```
