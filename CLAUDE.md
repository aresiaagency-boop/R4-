# CLAUDE.md · Plataforma R4

Plataforma de gestión de **R4 Rehabilitación de Estructuras** (Arenal, Mallorca), construida por A.R.E.S. I.A.
Agentes: **ATLAS** (WhatsApp, Evolution API) y **ECO** (Gmail → extracción IA → Postgres → aviso por WhatsApp).
Lee `MEMORY.md` antes de empezar y actualízalo al terminar (regla 10).
**Especificación funcional:** `docs/PROPUESTA.md` (resumen + estado por módulo) y `docs/R4_Propuesta_de_desarrollo.pdf` (original). Toda tarea se encaja en una fase de esa hoja de ruta.

## Arquitectura v1

```
Gmail (cuenta nueva R4) ──► n8n «R4 · ECO» ──► OpenAI (JSON estricto) ──► Postgres r4 ──► Evolution API ──► WhatsApp Dirección
WhatsApp cliente ──► Evolution ──► n8n «ATLASR4» (/webhook/atlasr4) ──► AI Agent + memoria Postgres ──► respuesta
Navegador ──► Vercel (public/ + api/) ──► n8n «R4 · API» (/webhook/r4-api, x-r4-key) ──► SELECT r4_api(...) ──► Postgres
```

- Modelo CRM según la Propuesta: `clientes` (contacto) → `organizaciones` → `inmuebles` (alerta IEE) → `oportunidades` (con motivo de pérdida); `mensajes` + `eventos` = actividad.
- Postgres **no** está expuesto a internet (EasyPanel, host interno `r4_postgres:5432`, BD `r4`). Solo n8n lo toca.
- Toda la lógica de datos vive en funciones SQL `r4_*` (`db/schema.sql`). n8n solo hace `SELECT r4_x($1::jsonb)`.
- Vercel no guarda datos: valida sesión, filtra operaciones (lista blanca) y reenvía a n8n.

## Acceso · login con Google y control de Dirección (v1.4)

```
Portal «Entrar con Google» ─► /api/auth/google (state anti-CSRF) ─► Google (openid email profile)
  ─► /api/auth/callback: token + tokeninfo (aud, iss, email_verified) ─► n8n r4_api{op:auth_login} ─► tabla usuarios
  ─► activo → cookie r4_session firmada {e,n,r,v,exp} · pendiente/bloqueado → /?acceso=pendiente|bloqueado
```

- `usuarios(email, rol, estado)`: roles `direccion · tecnico · comercial · administracion · colaborador`; estados `pendiente · activo · bloqueado`.
- Cuentas de `R4_DIRECCION_EMAILS` entran SIEMPRE como Dirección (si alguien las bloquea, vuelven a activo al entrar). Resto: pendientes hasta que Dirección apruebe en **15 · Equipo y clientes**.
- `api/r4.js` añade `actor {email, rol, via}` desde la sesión firmada (nunca del cuerpo). `r4_api` relee el rol en `usuarios` en CADA petición: bloquear o cambiar rol aplica al instante (401 `auth:false` → la plataforma borra la cookie y vuelve al portal).
- Permisos en Postgres: `set_config` y `usuario_set` solo Dirección; ediciones de CRM/Bandeja solo Dirección/Técnico/Comercial; Administración y Colaborador = lectura. Nadie cambia su propio acceso.
- `R4_PANEL_PASSWORD` (opcional) = acceso de emergencia de Dirección (`via: password`). Sin actor (`email` vacío y sin `via:password`) → `auth:false`: nada entra como Dirección por defecto.
- OAuth con `state` + **PKCE S256** (cookie `r4_oauth_state` = `state.verifier`, Path=/api/auth, 10 min). La sesión se firma con el email que verificó Google y debe coincidir con el que devuelve la BD.
- `GET /api/r4` solo hace `summary`; todo lo que escribe va por POST con comprobación de origen.
- Roles no Dirección reciben `summary` filtrado: sin eventos `usuario:*` y con `evolution_url`/`wa_destino_direccion` enmascarados.
- `R4_SESSION_SECRET` (recomendado, ≥ 32 aleatorios) firma las sesiones sin depender de `R4_API_KEY`.
- Variables Vercel: `R4_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `R4_DIRECCION_EMAILS`, `R4_SESSION_SECRET`, opcionales `R4_PANEL_PASSWORD`, `R4_PUBLIC_URL` (fijarla en producción), `N8N_API_URL`.
- Cliente OAuth GCP «R4 · Plataforma (login Google)» con redirect `https://r4-eight-rosy.vercel.app/api/auth/callback`. Si la app de Google está en «Prueba», solo entran los usuarios de prueba.

## Gestión operativa v1.5 · Equipo y Clientes (notas de voz del 24 nov → `docs/NOTAS_VOZ_2026-11-24.md`)

- Tablas: `operarios` (nómina coste empresa → coste/jornada), `obras` (código, cuadrilla oficiales+peones, inicio, periodo de control, PDF), `obra_presupuestos` (línea 0 = original, n = extensión; versión = mod; **manda la versión más alta de cada línea**), `partes` (operario×día×obra), `costes` (directo/indirecto, periodicidad), `articulos` + `movimientos` (la salida a obra crea coste de material), `certificaciones` (borrador → enviada → conforme → facturada), `partidas` (catálogo; precio NULL = pendiente de R4), `presupuestos` + `presupuesto_lineas` (aceptar → crea la obra).
- Cálculos en SQL: `r4_obras_json` (avance = jornadas de partes ÷ jornadas presupuestadas; fecha fin = `r4_laborables(inicio, jornadas ÷ cuadrilla)`; control pendiente; coste directo y margen solo si el rol tiene `costes`), `r4_kpis_costes` (indirecto mensual con fijos una vez por concepto; % sobre `ventas_anuales_ref` o lo certificado en 12 m; CI/CD), `r4_presupuesto_totales`.
- Permisos: `r4_puede(rol, accion)` (matriz única; `r4_permisos` la manda al front). `r4_gestion(p, rol, actor)` resuelve las operaciones nuevas; `r4_gestion_summary(rol)` y el summary quitan CRM, tarifas, nóminas, indirectos y márgenes a quien no debe verlos. El cliente solo ve `r4_portal(cliente_id)` y solo puede `cert_conforme`.
- Roles: `direccion` · `tecnico` · `comercial` · `administracion` (secretaría) · `encargado` (partes ≤ 14 días, material de obra, almacén) · `colaborador` · `cliente` (vinculado a su ficha del CRM).
- Front: `public/gestion.js` (usa `window.R4` que expone `app.js`; arranque diferido con `setTimeout` para que registre vistas antes del primer render). Demo con las tres puertas del portal: Dirección, Equipo (secretaría) y Cliente.
- `/api/doc` → n8n «R4 · Documentos IA» (`gUA6g2oMcFreH02c`, webhook `r4-doc`): PDF o foto → OpenAI con JSON estricto (`n8n/doc-prompt.mjs`) → revisión humana → `coste_add`. Comprueba el rol vigente con `doc_permiso` (60 lecturas/hora, queda en eventos).
- Validación de entrada: `lib/gestion.js` (SPEC por operación, números en formato español, fechas reales, enteros). Errores de datos en SQL → `{ok:false, error:'datos no válidos…'}`.

## Presupuestos R4 v1.6 (Excel de mediciones R4-26083 → `docs/PRESUPUESTOS_R4.md`)

- Serie `R4-AANNN` (`r4_siguiente_serie()`: año en curso + correlativo; sigue desde `presupuesto_ultimo`). Al aceptar, la obra hereda el número.
- `presupuesto_capitulos` (1 · 1.2, memoria, faltas) → `presupuesto_lineas` (código, texto largo, cantidad numeric(16,6) con negativos, `mediciones` jsonb `{t,n,l,a,h,p,pct}`).
- `partidas.fuente`: `r4` (50–60 propias) · `libro` (una edición por año, `anio`, se archivan las anteriores) · `proyecto` (del arquitecto, `fuente_ref` = nº de presupuesto, `cliente_id`).
- Ops: `presupuesto_get` (también cliente: solo enviados/aceptados, sin datos internos), `presupuesto_set` (capítulos; `lineas` sueltas = compatibilidad ATLAS), `partidas_buscar`, `partidas_importar`, `partida_set`.
- Totales: PEM → ajuste → GG → BI → base («total», pasa a la obra) → IVA → total con IVA. Mismo cálculo en SQL y en `gestion.js` (`totalesPres`).
- Front: `public/xls.js` (lectores .xls/.xlsx/.bc3/pegado + intérpretes, también en Node) y `public/presupuestos.js` (lista, editor, base, importar, ajustes, documento R4 imprimible con `assets/r4-logo-ink.svg`).
- Summary ligero: presupuestos sin líneas; partidas solo de la base R4 + `partidas_fuentes` (recuento por fuente/año/proyecto).

## Libro de precios del COAATMCA v1.7 (nota de voz del 30 nov → `docs/NOTAS_VOZ_2026-11-30.md`)

- `partidas` + `capitulo`, `precio_mo`, `precio_mat`, `precio_maq`, `precio_aux`, `horas_mo`, `descompuesto` jsonb `[{c, r, u, d, p, i, t}]` (t: mo · mat · maq · aux). `presupuesto_lineas.desglose` = copia del desglose al añadir la partida (no sale al cliente).
- GG 9 % y BI 15 % por defecto al final del presupuesto (migración única `presupuesto_ggbi_v17`).
- PDF del libro → `public/libro-pdf.js` (pdf.js en `public/vendor/pdfjs`, se carga solo al elegir un PDF) · alternativa `scripts/libro-pdf.py` (pdftotext → JSON + XLSX).
- Summary: `partidas_capitulos` (año, capítulo, subcapítulo, nº) para navegar el libro; `partidas_buscar` filtra por capítulo/subcapítulo y devuelve el desglose.
- El summary NO lleva `descompuesto` de la base R4 (con el libro entero pasaría de 3 MB); el PDF del libro solo se importa como «Libro».

## Mediciones de arquitectos v1.8 (nota de voz del 1 dic → `docs/NOTAS_VOZ_2026-12-01.md`)

- Entrada: `.bc3` (y `.zip` con BC3), `.pzh` (si es BC3 se lee; si es el binario de Presto → guía para pedir el BC3), `.pdf` (`public/mediciones-pdf.js`), Excel.
- Conversión en el navegador: `R4XLS.xlsxR4(p, totales)` (Excel R4 reimportable), `R4XLS.bc3Escribir(p)` (FIEBDC-3/2012 ANSI) y documento R4 en modo `soloMed`.
- Sin cambios de BD (origen `pdf` solo en la validación). Casos en `eval/presupuestos-importacion.jsonl` (`abrir`, `pdf-mediciones`, `conversion`).
- «Convertir» desde la previa = **fiel al archivo** (`presDesdeMed(m, fd, true)`: GG/BI/IVA del `~K`, si no solo PEM; documento neutro `docOpt.conv` sin membrete, validez, condiciones ni firmas). Los porcentajes de R4 solo al **Crear presupuesto**.
- Lector BC3: expresiones tipo 3 con `R4XLS.expresion()` (sin `eval`), `~M` por posición y sin padre, cantidad = Σ líneas si falta total y rendimiento, precio = Σ `~D` si `~C` no lo trae; avisos si no cuadra. Excel descargado comprimido (`comprimirZip`).

## Puesta en marcha v1.9 (21 notas de voz del 13 dic → `docs/NOTAS_VOZ_2026-12-13.md` · guía de arranque → `docs/PUESTA_EN_MARCHA.md`)

- **Solicitudes de la entrada a la obra** (00 Mission Control, `public/agenda.js` → `R4.MC`): el recorrido es `oportunidades.etapa` — `nuevo` (por decidir) → `contactado` (aceptada, visita por agendar) → `visita` (`visita_at`) → `presupuesto` (pendiente = borrador · emitido = enviado) → `aceptado` | `perdido` (`motivo_perdida`, `rechazo_aviso`). Op `solicitud_estado {id, accion: aceptar|rechazar|reabrir}`. El presupuesto ligado (`presupuestos.oportunidad_id`) mueve la etapa solo (`presupuesto_set`, `presupuesto_estado`); el resumen de `r4_api` añade `pres_id/pres_codigo/pres_estado/pres_fecha/obra_id` a cada oportunidad.
- **«No se acepta»**: plantilla `solicitud_rechazo_texto` (`{nombre}`, `{titulo}`) que se abre en el correo o WhatsApp de la persona (`mailto:` / `wa.me`). La plataforma no envía nada sola (el Gmail de R4 aún no está conectado en n8n).
- **Agenda y tareas** (01 Mi jornada · pestañas Hoy · Agenda · Tareas de obra; `R4.A`): tablas `agenda` (tipo, inicio/fin, `usuario_email`, `oportunidad_id`, `origen` plataforma|whatsapp) y `obra_tareas`. Ops `agenda_set`, `agenda_estado`, `tarea_set`, `tarea_estado`, `tarea_del`. Permisos `ver_agenda`, `agenda` (todos menos colaborador y cliente), `agenda_todos` (Dirección y secretaría apuntan en la de otros), `tareas`. Una cita `visita` con `oportunidad_id` pasa la solicitud a «visita agendada»; anularla la devuelve y recuperarla la repone. Ligar una cita a una solicitud exige `crm`; una solicitud cerrada no se mueve por una cita. Las citas `personal` de otra persona se sirven como «Ocupado (personal)» (plataforma y WhatsApp), salvo a quien tiene `agenda_todos`.
- **ATLAS equipo** (WhatsApp → agenda y tareas): flujo n8n «R4 · ATLAS equipo» (`n8n/R4_ATLAS_equipo.json`, webhook `atlas-equipo`). Evolution llama a ESTE webhook; `r4_atlas({op:'contexto', telefono})` decide por `usuarios.telefono` si es del equipo (`r4_tel_norm`: número completo, 9 cifras = España, sin repetir entre personas); si no —o si la BD no responde—, el cuerpo se reenvía tal cual a `/webhook/atlasr4` (ATLASR4 no se toca). **El webhook es público y el teléfono viene en el cuerpo**: antes de actuar, «Evolution · confirmar mensaje» (`/chat/findMessages`, con la apikey de n8n) comprueba que ese mensaje existe y es de ese número; sin confirmación no se hace nada (falla cerrado). El modelo SOLO traduce el mensaje a una acción (`n8n/atlas-equipo-prompt.mjs`, JSON estricto, `ATLAS_VERSION`); quien escribe y aplica permisos es `r4_atlas` (SQL). Audio: Evolution `getBase64FromMediaMessage` → OpenAI `whisper-1`.
- **Imagen de la agenda**: `/api/agenda-img` (solo con `x-r4-key`, lo llama n8n) → `lib/png.js` (lienzo + PNG con `zlib`, sin dependencias) con la letra DejaVu ya dibujada en `lib/fuente-agenda.js` (se regenera con `scripts/fuente-agenda.py`).
- **Obras por subcontrata**: `obras.ejecucion` (propia | subcontrata | mixta), `subcontrata`, `subcontrata_importe` (solo con permiso `costes`), `subcontrata_material`. Coste = mayor entre lo pactado y lo facturado (costes de categoría `subcontrata`); al pasar a `propia` se vacían nombre y pactado y solo cuenta lo ya facturado; avance = `avance_manual`, o facturado ÷ pactado, o jornadas. Color **violeta** (`--sub`); el naranja es solo «parada».
- **Fechas**: `fecha_fin = coalesce(fecha_fin_manual, calculada)`; `obra_parar` / `obra_reanudar` (los laborables parados, `r4_dias_lab`, se suman al fin calculado, no al fin por contrato; al reanudar vuelve al estado que tenía, `parada_estado_previo`; la parada no puede ser anterior a la obra). Estado `planificada` = «pendiente de inicio»: con `fecha_inicio` está planificada; sin ella, «sin planificar» (aceptar un presupuesto ya no exige fecha).
- **Planning**: barra por ejecutor (verde R4 · violeta subcontrata · las dos = mixta), rayado = pendiente de inicio, naranja = parada, cola roja = fuera de plazo. Tocar la barra → fechas, parar/reanudar. Asas `.gz` (el `.gh` es la cabecera): arrastrar con Pointer Events (`touch-action:none`) fija `fecha_fin_manual` o `fecha_inicio`.
- **Presupuestos**: «Duplicar» abre una copia sin guardar con «Guardar copia» / «Cancelar y volver» (`ui.copiaDe`, `ui.volver`); documento **Para subcontrata** (`paraSub`: −20/−25/−30 % u otro sobre la base del cliente, opción solo mano de obra por `material_pct`; sin cliente, GG/BI ni la rebaja); **ampliación** = presupuesto `R4-26085-A1` (`ampliacion_de`) que, aceptado, añade una línea de extensión a la obra del original (no abre obra).
- El arranque del front espera a `DOMContentLoaded`: antes un `setTimeout(0)` podía pintar sin los módulos cargados y dejar la app a medias.

## ATLAS control, versiones a la vista y Vehículos v1.10 (mensaje del 13 dic + 2 notas de voz del 14 dic → `docs/NOTAS_VOZ_2026-12-13.md` §4)

- **«ATLAS · control en tiempo real»** (`public/control.js` → `R4.MC.control()` y `R4.MC.analizar()`): sustituye al mapa «Conexiones en tiempo real» y a la fila de 4 indicadores. Todo se calcula en el navegador con el mismo `summary` (nada que el rol no vea): **crítico** (solicitud urgente sin decidir, aviso a Dirección fallido, obra fuera de plazo o que debía empezar, tareas vencidas, vehículo con aviso vencido, evento `crit` de 24 h, base de datos caída), **urgente hoy**, **mensajes en directo** (6 últimos; «nuevo» 90 s), **métricas** (mensajes 7 días con `serie_mensajes` de `r4_summary`, presupuestos aceptados en 90 días, obras en plazo, cartera por ejecutar, citas de la semana), **12 frentes** con estado (icono + palabra) y agente, y el **pulso de conexiones** (conserva la clase `.mc-net`, que usa la guía). Una regla nueva de «crítico/urgente» se añade en `analizar()` y, si es un frente, en `fr`.
- **Gráficas** (skill `dataviz`): series `--serie-1 #1fa3b8` (Correo / importes) y `--serie-2 #b46ff2` (WhatsApp), validadas para daltonismo y contraste sobre `#06203d`. El cian de marca NO pasa la validación como serie. Los colores de estado (`--crit`, `--warn`, `--good`) solo para estado, siempre con icono y palabra. Cada gráfica lleva lectura con ratón/teclado y tabla equivalente.
- **`.cristal`**: clase para dar a cualquier pieza el cristal tallado con filo de plasma (`.cristal.crit` rojo, `.cristal.warn` ámbar). El relleno se pone con un selector `html[data-ui="holo"] .mi-clase` (la base tiene esa especificidad).
- **Versiones a la vista**: `public/versiones.js` (`R4_VERSIONES`, la más nueva arriba) es la ÚNICA fuente: chip y «Novedades» en la barra lateral, pie, aviso de versión nueva una vez por navegador (`localStorage r4:version`), diálogo «Versiones y novedades» y línea de tiempo en 14 · Hoja de ruta. **En cada versión:** entrada nueva arriba + `version` de `package.json` + `?v=` de `index.html` (`npm test` comprueba que coinciden y que no hay un número escrito a mano).
- **09 · Vehículos** (`public/vehiculos.js` → `R4.V`; las secciones siguientes se renumeran: Facturación 10 … Equipo 15): tablas `vehiculos` (matrícula normalizada `r4_matricula`, km, estado activo|taller|baja, ITV, seguro + teléfono de asistencia, impuesto, renting/leasing), `vehiculo_planes` (aviso por `cada_km` y/o `cada_meses` desde `ultimo_km`/`ultima_fecha`) y `vehiculo_gastos` (factura: base sin IVA, IVA, total, km, `trabajos`, `coste_id`).
  - **Avisos**: `r4_vehiculos_avisos()` (mantenimientos + ITV/seguro/impuesto/contrato) → `vencido` | `proximo` (margen `vehiculos_aviso_km` 1.000 y `vehiculos_aviso_dias` 30) | `al_dia` | `sin_dato`. La ITV que vence hoy es «próximo», no «vencido». En demostración calcula el gemelo `calcular()` de `vehiculos.js`: **si cambia uno, cambia el otro** (hay un test que compara casos límite).
  - **Ops**: `vehiculo_set`, `vehiculo_del` (solo sin facturas; si no, estado «De baja»), `vehiculo_km` (no baja ni salta >150.000 km salvo `corregir` de quien edita), `vehiculo_plan_set|del|hecho`, `vehiculo_gasto_add` (marca `planes` como hechos, sube km, `vence` renueva ITV/seguro/impuesto, `a_costes` crea el coste indirecto categoría `vehiculo`) y `vehiculo_gasto_del` (borra también ese coste).
  - **Permisos**: `ver_vehiculos` (Dirección, técnico, secretaría, encargado: ven, apuntan km y marcan «hecho») y `vehiculos` (Dirección y secretaría: ficha, avisos, facturas e importes). Quien no edita no recibe `gastos`.
  - Las fechas de estas operaciones usan el día de Mallorca (`v_hoy`), no `current_date`: el servidor va en UTC y de 00:00 a 02:00 daría «ayer».
  - Lectura de la factura con IA: reutiliza `/api/doc` («R4 · Documentos IA»); solo rellena el formulario.
- **ATLAS por WhatsApp** (`atlas-equipo-v1.1`): acciones `vehiculos_consultar` (avisos de la flota o ficha de uno) y `vehiculo_km`; campos `vehiculo` y `km`; el contexto trae la lista de vehículos.
- **Avisos diarios** (`n8n/R4_avisos_diarios.json`, 6 nodos): 8:00 de lunes a sábado → `r4_avisos_diarios()` **prepara** (solo si cambia lo que hay que avisar o es lunes; `vehiculos_aviso_wa = false` lo apaga) y devuelve `{enviar, huella, wa}` SIN apuntar nada → un WhatsApp por número de `wa_destino_direccion` → salida de éxito de Evolution: `r4_avisos_diarios('{"op":"enviado","huella":"…"}')` lo da por enviado (solo si esa huella sigue siendo la de los avisos de ahora) · salida de error: `{"op":"fallo","error":"…"}` deja un evento `crit` que Dirección ve 24 h en «ATLAS · control en tiempo real». Si no llegó a ningún número, mañana se reintenta. **Un aviso nunca se marca enviado antes de salir.** Límite conocido: con varios números, si llega a uno y falla en otro se da por enviado (el fallo queda en el evento crítico, no se reintenta solo para ese número).
- **Guardas de datos de vehículos** (todas en SQL, con gemelo en el modo demostración): `r4_km_guarda(antes, ahora)` (no baja, salto ≤150.000 km, tope 2.000.000; la usan `vehiculo_km`, `vehiculo_plan_hecho`, la factura y ATLAS; solo quien edita puede `corregir`), km SIEMPRE enteros (`85300.5` se rechaza, no se convierte en 853005), fechas futuras rechazadas, `vence` de ITV/seguro/impuesto solo avanza (`greatest`), una factura antigua sin km no inventa el km del aviso (queda sin km: `sin_dato` si el aviso es solo por km), el último cambio de un aviso no puede ser futuro, quien no edita no marca «hecho» con menos km que el cambio anterior, y `r4_wa_txt()` quita de los textos que van a WhatsApp los caracteres de formato (`*_~` y acentos graves).
- **Ajustes de los avisos**: las claves `vehiculos_aviso_km|dias|wa` tienen que estar en TRES sitios: `permitidas` de `set_config` (SQL), `CONFIG_KEYS` de `api/r4.js` (si falta ahí, la API las descarta en silencio y el formulario «guarda» sin guardar) y el formulario de `vehiculos.js`. El verify lo comprueba EN VIVO, no solo en demostración.

## Stack

| Capa | Tecnología | Dónde |
|---|---|---|
| Front | HTML + CSS + JS sin framework (`public/`) | Vercel `aresiaagency/r4` |
| API | Funciones Node 20+ de Vercel (`api/`, `lib/`) sin dependencias | Vercel |
| Orquestación | n8n 2.29 (`n8n/*.json` generados) | EasyPanel `r4-n8n.7dklrk.easypanel.host` |
| Datos | PostgreSQL (`db/schema.sql`) | EasyPanel proyecto `r4`, servicio `postgres` |
| Buffer WA | Redis (lo usa ATLASR4) | EasyPanel servicio `redis` |
| IA | OpenAI `gpt-4o-mini` (credencial n8n «OpenAI account») | n8n |
| WhatsApp | Evolution API v2 (`/message/sendText/{instancia}`) | Lo configura RHC |
| Gmail | OAuth2, proyecto GCP `r4-estructuras` (Gmail API habilitada) | Cuenta nueva pendiente |

## Interfaz · Holocontrol (v1.2)

- Lenguaje visual de **Ágora Hispana**: noche azul `#020b18`, cristal tallado con esquinas cortadas (`clip-path`), filo de **plasma vivo** (`conic-gradient` con `@property --ang` animado al tocar), cian `#4fd8ff` + verde R4 `#00ff7f`, rejilla de 44 px.
- Orden **tipo Apple**: barra de secciones → lista → ficha (Contactos), segmentos (Contactos · Embudo · Inmuebles), acciones rápidas redondas, objetivos táctiles ≥ 48 px, tilde de pulsación.
- Portal **«Elige tu acceso»** (01 Dirección · 02 Equipo · 03 Clientes) con **Entrar con Google**, mensajes `?acceso=`, punto de información (i) por sección, **Atrás** y **Salir** en cada pantalla.
- Acciones destructivas (rechazar, retirar acceso) con **confirmación de dos toques**, nunca `window.confirm` (bloquea la pantalla y la automatización).
- `public/guia.js` + `guia.css` = Guía de implantación (independiente de app.js: DOM, `location.hash` y `/api/*`). Pasos en el array `STEPS` (con `auto(summary)` para comprobarse solos) y cálculos en `calculos()`. Estado en `localStorage['r4:guia']`.
- `public/app.css` = estructura base; `public/holo.css` = piel Holocontrol (se carga después y no cambia el marcado). Respetar `prefers-reduced-motion`.

## Comandos clave

```bash
npm test                      # pruebas sin red: sesión, CSRF, lista blanca, coherencia de flujos, schema
npm run build:n8n             # regenera n8n/R4_*.json desde db/schema.sql y n8n/*-prompt.mjs (ECO, documentos, ATLAS equipo)
npm run eval                  # OPENAI_API_KEY=… evalúa ECO con eval/eco-extraccion.jsonl (umbral 90 %)
npm run dev                   # servidor local tipo Vercel (R4_API_KEY, N8N_API_URL y GOOGLE_* o R4_PANEL_PASSWORD; MOCK_GOOGLE=1 simula Google)
PGDATABASE=r4test npm run eval:acceso   # matriz de permisos por rol y operación (eval/acceso-roles.jsonl, 186 casos)
PGDATABASE=r4test npm run eval:atlas    # ATLAS equipo: respuestas de r4_atlas (27 casos) y, con OPENAI_API_KEY, lo que entiende el modelo (22 mensajes)
python3 scripts/fuente-agenda.py        # regenera lib/fuente-agenda.js (letra de la imagen de la agenda; necesita Pillow + DejaVu)
npm run eval:presupuestos     # importación de mediciones/libro (.xls, .xlsx, .bc3, pegado) · eval/presupuestos-importacion.jsonl · 100 %
python3 scripts/fixtures-presupuestos.py   # regenera los Excel/BC3/PDF FICTICIOS de tests/fixtures (xlwt + openpyxl + reportlab)
python3 scripts/libro-pdf.py libro.pdf /tmp/libro   # libro del COAATMCA en PDF → /tmp/libro.json + .xlsx (FUERA del repo)
psql -d r4demo -f db/seed_gestion_demo.sql   # datos de gestión de ejemplo SOLO en local
node scripts/mock-n8n.mjs     # doble local de «R4 · API» contra Postgres local (PGDATABASE)
npm run verify                # VERIFIER: Playwright, capturas en screenshots/ + verify-report.json
# login Google simulado: dev-server con MOCK_GOOGLE=1 + R4_MOCK_GOOGLE=1 VERIFY_DIRECCION=<email de R4_DIRECCION_EMAILS> npm run verify
psql -d r4test -f db/schema.sql && psql -d r4test -f db/test_flow.sql   # prueba E2E de las funciones SQL
```

## Estilo de código

- Español en UI, comentarios, nombres de negocio (`oportunidades`, `mensajes`) y mensajes de error.
- Sin dependencias en runtime. ES modules. Funciones pequeñas y puras donde se pueda (`buildPayload`).
- Front: todo texto dinámico pasa por `esc()`/`e2()`. Nada de `innerHTML` con datos sin escapar.
- SQL: idempotente (`IF NOT EXISTS`, `CREATE OR REPLACE`, `ON CONFLICT`). Funciones con UN parámetro `jsonb`.
- **Nunca** escribir dólar+número en `db/schema.sql` (ni en comentarios): n8n usa pg-promise y lo toma como parámetro.
- Los JSON de `n8n/` NO se editan a mano: se editan `scripts/build-n8n.mjs`, `db/schema.sql` o `n8n/*-prompt.mjs` y se regenera.
- El prompt de ATLAS equipo tiene versión (`ATLAS_VERSION`). Cambiarlo = subir versión + `npm run eval:atlas` (con clave) + reimportar el flujo.
- El prompt de ECO tiene versión (`ECO_VERSION`). Cambiarlo = subir versión + `npm run eval`.

## Archivos prohibidos

- `.env*`, credenciales, apikeys de Evolution/OpenAI, contraseñas de Postgres → nunca en git ni en `r4_config`.
- La apikey de Evolution vive SOLO en la credencial n8n «Evolution API R4». `R4_API_KEY` SOLO en Vercel y en la credencial n8n «R4 API key».
- `GOOGLE_CLIENT_SECRET` SOLO en Vercel (lo escribe RHC). El `GOOGLE_CLIENT_ID` es público.
- Nunca aceptar el actor (email/rol) desde el cuerpo de la petición: solo desde la cookie firmada.
- No tocar el flujo original `ATLASR4` (id `Pu9Whh6Pm28EdzbB`) sin exportar antes una copia.
- `db/seed_demo.sql`, `db/seed_gestion_demo.sql` y `db/test_flow.sql` NUNCA contra la BD de producción.
- Excel / BC3 / PZH / PDF reales de clientes o arquitectos (mediciones, presupuestos) NUNCA en el repo (es público): solo `tests/fixtures/` ficticios.
- El libro de precios del COAATMCA (PDF) y cualquier extracción suya (JSON, XLSX, SQL) NUNCA en el repo: es una publicación del colegio.

## Reglas de revisión (antes de dar algo por hecho)

1. `npm test` en verde y `npm run build:n8n` sin diff pendiente.
2. Cambios SQL: `schema.sql` dos veces seguidas (idempotencia) + `test_flow.sql` sin errores en BD local.
3. Cambios de UI: `npm run verify` con capturas revisadas (escritorio y móvil). Un log no basta.
4. Cambios en ECO: `npm run eval` ≥ 90 % y cada fallo real nuevo añadido a `eval/eco-extraccion.jsonl`.
5. Maker ≠ Verifier: quien hace el cambio no lo aprueba (ver `.claude/agents/`).
6. Nada de datos de clientes reales en capturas, issues o commits.

## Agentes y modelos

| Rol | Archivo | Modelo |
|---|---|---|
| Planificación multi-día | — | Fable 5 |
| Maker (ediciones, refactors masivos) | `.claude/agents/maker.md` | Sonnet 4.6 |
| Verifier (tests, app, capturas, logs) | `.claude/agents/verifier.md` | Sonnet 4.6 |
| Grading de evals | `scripts/run-evals.mjs` | Haiku 4.5 / determinista |
| Casos complejos o fallback | — | Opus |

Ejecuciones paralelas: un `git worktree` por agente (`git worktree add ../r4-<tarea> -b <tarea>`). Sin checkout compartido.

## Skills del repo (`.claude/skills/`)

- `n8n-triage` · diagnóstico de un fallo en ECO / R4 · API / ATLASR4.
- Migraciones en producción: editar `db/schema.sql` (idempotente) → actualizar la query del flujo «R4 · Setup DB» → ejecutarlo → correr «R4 · prueba ECO (borrar)», que prueba y limpia.
- ⚠️ Al editar SQL desde JS, usar `str.replace(a, () => b)`: con `replace(a, b)` los `$'` del SQL se expanden y corrompen la query.
- `deploy-check` · comprobación de un despliegue de Vercel + n8n.
- `eco-eval` · añadir un caso real y re-evaluar ECO.
- `presupuestos-r4` · importar/diagnosticar presupuestos (Excel/BC3 de arquitecto, serie, base de partidas, documento R4).
- `gestion-obras` · avance, fechas, costes, márgenes y portal del cliente.
- `agenda-atlas` · agenda, tareas de obra y ATLAS del equipo por WhatsApp (flujo, prompt, imagen de la agenda, diagnóstico).
- `vehiculos` · avisos de mantenimiento, ITV y seguro, facturas de taller, aviso diario por WhatsApp (diagnóstico).

## Routines (automatizaciones previstas)

| Disparador | Acción |
|---|---|
| Ejecución fallida en n8n (Error Workflow) | `n8n-triage` → aviso WhatsApp a A.R.E.S. |
| PR abierta en GitHub | Verifier: `npm test` + `npm run verify` sobre el preview de Vercel |
| 07:00 Europe/Madrid | Digest a Dirección: mensajes de ayer, clientes nuevos, avisos fallidos |
| Domingo 20:00 | `npm run eval` con los casos nuevos de la semana |
| **08:00 de lunes a sábado (hecho, v1.10)** | «R4 · Avisos diarios»: avisos de vehículos vencidos o próximos al WhatsApp de Dirección (`r4_avisos_diarios`) |
| 07:30 laborables (previsto) | ATLAS manda a cada persona su «agenda de hoy» (texto + imagen) y sus tareas vencidas: `r4_atlas` `agenda_consultar` por cada `usuarios.telefono` |
| Lunes 08:00 (previsto) | Aviso a Dirección: obras aceptadas sin planificar y solicitudes «por decidir» de más de 48 h |
