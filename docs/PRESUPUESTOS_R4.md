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
GG, BI          = (PEM + ajuste) × GG %, × BI %       (por defecto GG 9 % y BI 15 %, al final del presupuesto · nota de voz del 30 nov)
base imponible  = PEM + ajuste + GG + BI  → «total» (lo que pasa a la obra al aceptar; con GG/BI el documento lo llama
                  «Presupuesto de ejecución por contrata»)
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

## 8. Libro de precios del COAATMCA en PDF (v1.7 · `docs/NOTAS_VOZ_2026-11-30.md`)

- «Precios de la construcción · Mallorca» del Colegio de Aparejadores (edición anual, julio). Se importa tal cual en PDF:
  Presupuestos → Importar → Libro de la construcción → elegir el PDF (lo lee el navegador con pdf.js, ~5 s para 496 páginas)
  → revisar → Importar (lotes de 250). La edición anterior queda archivada.
- Lector: `public/libro-pdf.js` (`R4LIBRO.desdeArchivo`). Solo páginas con «Página N»; capítulos «• … •» (cuerpo ≥ 13),
  subcapítulos (cuerpo 11–14), partidas «código · ud · texto · precio» y descompuesto «código · rendimiento ud · descripción ·
  precio · importe». Fuera portada, anunciantes, tablas salariales, notas, publicidad e índice.
- Desglose de cada partida: mano de obra (`mo…` por horas u oficios por horas), maquinaria (`mq…` o máquinas por horas/días),
  materiales (resto; ojo: hay códigos `mo…` que son materiales por unidad, p. ej. «mo074 · u · Desagüe TPO») y medios auxiliares (`%`).
  Suma = precio (comprobado: 1.740 de 1.745 cuadran al céntimo; 5 no traen descompuesto).
- Alternativa local: `python3 scripts/libro-pdf.py libro.pdf salida` → `salida.json` + `salida.xlsx` (columnas Capítulo · Subcapítulo ·
  Mano de obra · Materiales · Maquinaria · Medios auxiliares · Horas MO · Descompuesto), importable como Excel.
- En el presupuesto: precio directo. El desglose (por ud, por la cantidad y %) y el descompuesto se ven en el editor; no salen
  en el documento ni en el portal del cliente. Reparto del PEM interno: mano de obra / materiales / maquinaria / medios auxiliares.
- El libro avisa: precios de obra nueva y sin costes indirectos; en reparación aplicar el ajuste por condiciones de ejecución.
- NUNCA subir el PDF ni su extracción al repositorio (publicación del colegio; repo público).

## 9. Mediciones de arquitectos: BC3, PZH, PDF y conversión (v1.8 · `docs/NOTAS_VOZ_2026-12-01.md`)

- Presupuestos → Importar → Mediciones: `.bc3` (también dentro de un `.zip`), `.pzh`, `.pdf`, `.xls/.xlsx`, `.csv` o pegado.
- **BC3**: además de capítulos, partidas y `~M`, cada partida con descomposición `~D` trae su desglose (mano de obra tipo 1,
  maquinaria 2, materiales 3, medios auxiliares %) → `presupuesto_lineas.desglose` (no sale al cliente). Las líneas con «%» y
  uds ≤ 1 se marcan como porcentaje, como en el Excel de R4.
- **PZH**: obra de Presto 8–14 en su formato propio (binario, comprimido, sin norma publicada). Si el archivo es en realidad un BC3
  (renombrado o en zip) se lee; si no, la plataforma explica cómo exportar a BC3 (Presto: Archivo → Exportar → FIEBDC-3) y da el
  mensaje para el arquitecto. Lector nativo: solo con un .pzh real de muestra (hay visores de terceros que lo abren; subir allí la obra
  de un cliente es decisión de R4).
- **PDF** (`public/mediciones-pdf.js`, pdf.js): busca la cabecera de la tabla (Uds · Longitud · Anchura · Altura · Parcial · Cantidad ·
  Precio · Importe y variantes; admite la doble cabecera de Arquímedes y la columna NUM de orden de TCQ) y coloca cada número bajo su
  columna. El capítulo que se repite arriba de cada página es continuación (no corta la partida). Capítulos «CAPÍTULO n» /
  «SUBCAPÍTULO n.m» / «Presupuesto parcial nº n» o «01 TÍTULO EN MAYÚSCULAS»; partidas «código · ud · descripción». Descarta
  membretes y pies repetidos, «suma y sigue / suma anterior» y totales. Avisa si la suma de parciales no da la cantidad o si
  cantidad × precio ≠ importe.
- **Convertir** (desde la previa o desde un presupuesto): **Excel R4** (`xlsxR4`, el mismo formato que se importa, comprimido con
  `comprimirZip`), **BC3** (`bc3Escribir`, FIEBDC-3/2012 en ANSI, precio directo sin descompuestos) y **PDF**.
  - **Desde la previa la conversión es fiel al archivo del técnico**: GG, BI, IVA y baja salen del `~K` del BC3; si el archivo no los
    trae, solo PEM (no se inventan). El PDF es un documento neutro «MEDICIONES Y PRESUPUESTO · Conversión de «archivo»», sin membrete,
    validez, condiciones ni firmas de R4 (sin precios → «MEDICIONES»). Los GG 9 % y BI 15 % de R4 solo se aplican al pulsar
    **Crear presupuesto**.
  - Desde un presupuesto R4 abierto, Excel y BC3 llevan los totales y porcentajes de ese presupuesto.
- **BC3, casos difíciles** (v1.8.1): líneas de medición tipo 3 (expresión con a, b, c, d, p: se evalúa sin `eval`), última línea sin
  sus `\` finales, `~M` sin código padre, concepto repetido en un capítulo (medición por su posición), sin total en `~M` ni
  rendimiento en `~D` (cantidad = suma de líneas), `~C` sin precio con `~D` (precio = suma del descompuesto, + CI), subcapítulos hasta
  12 niveles, capítulos que se contienen a sí mismos. Avisa si las líneas no suman la cantidad o si el precio no cuadra con su
  descompuesto.
- **Previa**: los avisos salen en un recuadro desplegable (todos, no solo los tres primeros) y un capítulo repetido se señala. Topes de
  un presupuesto: 400 capítulos/subcapítulos, 1.500 partidas, 20.000 líneas de medición; si se pasa, se puede convertir pero no crear.
- **Zip**: con BC3, con Excel (.xlsx/.xls), con un .pzh (BC3 o binario → guía), con contraseña o dañado → mensaje claro. Un .xlsx
  renombrado a .pzh se lee como Excel.
- Evaluación: casos `abrir`, `pdf-mediciones` y `conversion` en `eval/presupuestos-importacion.jsonl` (ida y vuelta sin pérdidas).
