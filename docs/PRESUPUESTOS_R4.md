# Presupuestos R4 · cómo los hace R4 y cómo los hace la plataforma (v1.6)

Fuente: el Excel de mediciones que R4 usa para presupuestar desde la base profesional del arquitecto
(serie **R4-26083**, 30 nov 2026) y las indicaciones de RHC. El Excel real NO está en el repositorio (datos de cliente);
`tests/fixtures/` tiene archivos **ficticios** con el mismo formato, generados por `scripts/fixtures-presupuestos.py`.

## 1. El formato de R4 (Excel de mediciones)

| Columna | Contenido |
|---|---|
| Cod | código posicional de la partida: `1.2.1` = capítulo 1 · subcapítulo 2 · partida 1 |
| Ud | Ml, M², Ud, mes… |
| CONCEPTO | título de la partida en mayúsculas; debajo, líneas de texto largo (procedimiento) y comentarios de medición («1ª crujía», «Plantas 2 a 12») |
| Uds · Long · Anchura · Alto | factores de cada línea de medición |
| Med Parcial | producto de los factores presentes |
| Med Total | suma de parciales (va en la última línea de medición) |
| Precio Unit · Precio Total | precio por unidad e importe |

Estructura del documento:

- Filas 1–2: título del documento («MEDICIONES PARA REPARACIÓN DE PATOLOGÍAS») y obra / cliente.
- `CAPITULO n` + título + memoria (párrafos que explican la actuación).
- Subcapítulos `n.m.- TÍTULO` (puede haber subcapítulos sin partidas: «No se ejecuta»).
- Líneas de **% de incremento** («Previsión de incremento de casos al sanear: 10%»): Uds = 0,1 y Long = base; el % también puede aplicarse sobre el total de otra partida (refuerzo sobre la reparación).
- **Reducciones** con cantidades negativas («Reducción de demolición de rodapié», −11 uds).
- Cada capítulo cierra con un `RESUMEN DE PRESUPUESTO` (repite partidas: no se importa) y notas `FALTA:` / `FALTAN:` (residuos, andamios…: lo que queda por incluir).
- La cabecera de columnas se repite al empezar capítulo. Al final, `RESUMEN DE CAPÍTULOS` (CAP. 1…5).

## 2. Serie

`R4-AANNN`: **AA** = año en curso (26 en 2026, 27 en 2027) y **NNN** correlativo que reinicia cada año.
La plataforma sigue desde el último número emitido fuera (`presupuesto_ultimo`, por defecto R4-26083 → la siguiente es R4-26084).
`r4_siguiente_serie()` toma el máximo entre lo guardado en `presupuestos` y la configuración; el 1 de enero pasa sola a R4-27001.
Al aceptar, la obra hereda el mismo número.

## 3. Base de partidas: tres fuentes

| Fuente | Qué es | Cómo entra | Quién |
|---|---|---|---|
| `r4` | Las 50–60 partidas redactadas por R4, con precio, % material y jornadas/ud (las usa ATLAS) | Alta manual, importación Excel/BC3, o «★ Guardar en la base R4» desde una partida de un presupuesto | Dirección / técnico (`precios`) |
| `libro` | Libro de precios de la construcción (obra normal), **una edición por año** | Importar BC3 / Excel cada año; la edición anterior se archiva (`activo = false`) y sigue consultable | Dirección / técnico (`precios`) |
| `proyecto` | Partidas creadas por el arquitecto, aparejador o ingeniero para **un cliente concreto** | Al importar sus mediciones con «Guardar estas partidas en la base Proyecto» (`fuente_ref` = nº del presupuesto, `cliente_id`) | Quien presupuesta (`presupuestos`) |

Unicidad: `(fuente, año, fuente_ref, código)`. Cualquier partida de libro o proyecto se copia a la base R4 con «→ Base R4».
Búsqueda (`partidas_buscar`): por palabras, sin tildes, en código, descripción, familia y texto largo; solo ediciones activas.

## 4. Modelo de datos

- `presupuestos`: serie, fecha, cliente, obra/título, ubicación, cabecera del documento, autor de las mediciones, ajuste %, GG %, BI %, IVA %, validez, condiciones, notas internas, estado (borrador → enviado → aceptado/rechazado), origen (`plataforma`, `xls`, `bc3`, `atlas`).
- `presupuesto_capitulos`: número (`1`, `1.2`), título, memoria, faltas (nota interna).
- `presupuesto_lineas`: capítulo, código, ud, descripción, texto largo, cantidad (6 decimales, admite negativos), precio, % material, jornadas/ud, mediciones `[{t, n, l, a, h, p, pct}]`, `partida_id` (de qué partida de la base sale).
- Compatibilidad: un `presupuesto_set` con `lineas` sueltas (ATLAS) crea el capítulo 1.

## 5. Cálculo (`r4_presupuesto_totales`, igual en el navegador)

```
importe partida = round(cantidad × precio, 2)
PEM             = Σ importes
ajuste          = PEM × ajuste %          (condiciones de ejecución; negativo = descuento)
GG, BI          = (PEM + ajuste) × GG %, × BI %
base imponible  = PEM + ajuste + GG + BI  → «total» (lo que pasa a la obra al aceptar)
IVA             = base × IVA %            (21 / 10 / 4 / 0)
TOTAL           = base + IVA               → en letras en el documento
```
Redondeo como Postgres (mitad hacia fuera), también en negativos.

## 6. Documento R4

Botón «Documento R4»: logo de R4 (versión oscura `assets/r4-logo-ink.svg`), datos de empresa (`empresa_*` en configuración),
nº de serie, fecha, validez, cliente/obra/ubicación/autor de mediciones, título del documento, capítulos con memoria,
partidas con texto y mediciones (opcional), total por subcapítulo y capítulo, resumen de capítulos con %, PEM → total con IVA,
importe en letras, condiciones y firmas. Imprimir / PDF en A4 con pie «R4 · Presupuesto R4-AANNN · Página x de y».
El cliente lo ve desde su portal (solo enviados/aceptados, sin notas, faltas, % material ni jornadas).

## 7. Importadores (`public/xls.js`, sin dependencias, en el navegador)

- `.xls` (BIFF8 en contenedor OLE), `.xlsx` (ZIP + XML con `DecompressionStream`), texto pegado (tabuladores o `;`).
- `.bc3` FIEBDC-3 (Presto, Arquímedes, TCQ, bancos de precios): juego 850/437/ANSI; árbol raíz## → capítulos# → partidas con `~M` mediciones; para el libro, unidades de obra que no son descompuestos de otra.
- Evaluación: `npm run eval:presupuestos` (eval/presupuestos-importacion.jsonl, 100 % obligatorio). Cada archivo de arquitecto que se lea mal → caso nuevo.
