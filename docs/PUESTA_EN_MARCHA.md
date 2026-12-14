# Puesta en marcha de la plataforma R4 · v1.10

Qué hay que hacer, en orden, para pasar de la demostración a trabajar con los datos reales de R4.
Cada bloque dice **quién** lo hace y **dónde**. Los pasos 1–3 son de A.R.E.S. I.A.; del 4 en adelante, de R4.

## 0. Estado de producción a 14 de diciembre de 2026

Hecho: la **v1.9 está publicada** (Vercel sirve los archivos entregados, sin errores), la **base de datos está migrada** (ejecución 256 de «R4 · Setup DB»,
`tablas: 22`), «R4 · ATLAS equipo» está **importado sin publicar** y el **webhook de Evolution** apunta a `/webhook/atlas-equipo` (evento MESSAGES_UPSERT,
grupos ignorados). La app de Google está «En producción» y el login con Google funciona.

Pendiente, y solo lo puede hacer R4 / A.R.E.S. con sus cuentas, **en este orden**:

1. **n8n → Credentials → «Gmail account» → Reconnect** con la cuenta de Gmail de R4. Estaba caducada (se conectó con la app en modo prueba, que da
   permisos de 7 días): por eso ECO no lee correo desde finales de noviembre. Con la app publicada ya no caduca.
2. **n8n → «R4 · ATLAS equipo» → Publish.**
3. **Vercel → Environment Variables → `R4_DIRECCION_EMAILS`** = cuentas de Google de Dirección separadas por coma, y *Redeploy*. Sin ella nadie entra
   como Dirección con Google (hay cuentas esperando aprobación). Alternativa: «Acceso de emergencia con contraseña».
4. **Plataforma → 15 · Equipo y clientes**: aprobar las cuentas pendientes con su rol y poner el WhatsApp de cada persona.
   **Configuración**: «WhatsApp de Dirección» (un número distinto al de la instancia).
5. **Evolution → Get QR Code** y escanearlo con el móvil de R4. El último: en cuanto se conecta, ATLAS contesta solo a quien escriba a ese número.

## 1. Publicar la v1.10 (A.R.E.S. I.A.)

1. Subir el contenido de `R4-plataforma-v1.10.0.zip` a GitHub (`aresiaagency-boop/R4-`, rama `main`). Vercel despliega solo.
   La subida por la web no incluye archivos ocultos (`.gitignore`, `.claude/`): no afectan al funcionamiento.
2. Migrar la base de datos: flujo n8n «R4 · Setup DB» con la consulta de `db/schema.sql` de esa versión (es idempotente: no borra nada;
   añade los vehículos, sus avisos y sus facturas, y la serie de mensajes del panel ATLAS). Debe devolver `tablas: 25`.
3. n8n → **«R4 · ATLAS equipo»**: sustituirlo por `n8n/R4_ATLAS_equipo.json` de esta versión (entiende los vehículos) y volver a publicarlo.
4. n8n → importar **`n8n/R4_avisos_diarios.json`** («R4 · Avisos diarios») y publicarlo: cada mañana a las 8:00, de lunes a sábado, envía a
   Dirección los avisos de vehículos vencidos o próximos (solo cuando cambia algo y, si todo sigue igual, los lunes).
   Si Evolution no acepta el envío (QR sin vincular, número mal escrito), el aviso NO se da por enviado y aparece como crítico en Mission Control.
5. Comprobar: la barra lateral muestra **v1.10 · Novedades**, Mission Control abre con «ATLAS · control en tiempo real» y existe la sección **09 · Vehículos**.

## 2. ATLAS para el equipo por WhatsApp (A.R.E.S. I.A.)

1. n8n → importar `n8n/R4_ATLAS_equipo.json`. Credenciales: Postgres, OpenAI, «Evolution API R4» (cabecera `apikey`) y «R4 API key» (cabecera `x-r4-key`).
2. Publicar el flujo. En Evolution Manager → instancia → **Webhook**: URL `https://r4-n8n.7dklrk.easypanel.host/webhook/atlas-equipo`, evento `MESSAGES_UPSERT`.
   Los mensajes de clientes se reenvían solos al ATLAS de siempre (`/webhook/atlasr4`): ese flujo no se toca y debe seguir publicado.
3. En la plataforma → **Configuración**: «URL de la plataforma» rellena (la usa ATLAS para dibujar la imagen de la agenda).
4. Prueba con dos móviles: uno del equipo («¿qué tengo hoy?») y otro cualquiera (debe contestar el ATLAS de clientes).
5. Seguridad: la dirección del webhook es pública, así que el flujo **pregunta a Evolution por cada mensaje del equipo antes de apuntar nada**
   (nodo «Evolution · confirmar mensaje»). Si al equipo no le llega respuesta y la ejecución termina en «Mensaje no confirmado», Evolution
   no está devolviendo el mensaje (¿guarda los mensajes?): se mira la salida de ese nodo. Esta comprobación no se ha podido probar contra
   la instancia real; es lo primero que hay que validar en la prueba de los dos móviles.

Si algo falla: skill `agenda-atlas` (tabla de diagnóstico).

## 3. Antes de meter datos reales (A.R.E.S. I.A. + Dirección)

- Revisar CRM, Obras y Presupuestos por si queda algo de las pruebas. Lo que sobre se limpia con una consulta revisada y con copia previa
  (no hay botón de borrado masivo a propósito).
- **Configuración**: cuenta Gmail de R4, datos de la empresa (CIF, dirección, teléfonos), último nº de presupuesto emitido fuera de la
  plataforma (la serie sigue desde ahí), IVA, GG y BI por defecto, condiciones del presupuesto y el **mensaje de «no podemos atender su
  solicitud»**.

## 4. Datos reales, en este orden (R4)

| # | Qué | Dónde | Quién | Nota |
|---|---|---|---|---|
| 1 | Personas con acceso y su rol | 15 · Equipo y clientes | Dirección | Cada uno entra con Google; Dirección aprueba |
| 2 | **WhatsApp de cada persona** | 15 · Equipo → columna WhatsApp (ATLAS) | Dirección | Sin su número, ATLAS la trata como a un cliente. Un número por persona (no se puede repetir) |
| 3 | Operarios y coste de nómina | 07 · Costes → Personal y tarifas | Dirección / secretaría | Da el coste por jornada |
| 4 | Facturación anual de referencia y objetivo de beneficio | 07 · Costes → Personal y tarifas | Dirección | Para el % de indirectos |
| 5 | Costes indirectos (seguros, nóminas de estructura, oficina…) | 07 · Costes → Ingesta de datos | Secretaría | Se pegan desde el Excel actual |
| 6 | Partidas propias de R4 con su precio | 04 · Presupuestos → Base de partidas | Técnico | 50–60 partidas; también desde Excel |
| 7 | Libro de precios del año (PDF del COAATMCA) | 04 · Presupuestos → Importar | Técnico | Una vez al año |
| 8 | **Obras en curso** | 05 · Obras → + Nueva obra | Técnico / secretaría | Código, cliente, importe, jornadas, material, inicio, cuadrilla **o subcontrata**; fin por contrato si lo hay |
| 9 | **Obras aceptadas que aún no han empezado** | 05 · Obras → + Nueva obra (sin fecha de inicio) | Técnico | Salen en «Pendientes de inicio · sin planificar» |
| 10 | Planificar las pendientes | 06 · Planning → Pendientes de planificar | Dirección / técnico | Fecha y cuadrilla |
| 11 | Presupuestos vivos (enviados sin respuesta) | 04 · Presupuestos | Técnico / comercial | A mano o importando las mediciones |
| 12 | Tareas de cada obra (el Excel actual) | 01 · Mi jornada → Tareas, o por WhatsApp | Todos | «Tarea para la obra 36: …» |
| 13 | Citas de las próximas semanas | 01 · Mi jornada → Agenda, o por WhatsApp | Todos | Secretaría puede rellenar las de todos |
| 14 | Almacén (existencias y mínimos) | 08 · Almacén | Encargado | Opcional al principio |
| 15 | **Vehículos** (matrícula, km, quién lo lleva, ITV, seguro y asistencia) | 09 · Vehículos → + Vehículo | Secretaría / Dirección | Después, en cada aviso, «Apuntar el último»: km y fecha del último cambio de aceite, filtros, frenos… |
| 16 | Facturas del taller de este año (y del anterior, si se quiere comparar) | 09 · Vehículos → Apuntar factura | Secretaría | Se pueden leer con IA (PDF o foto) |

Los **clientes** no hay que cargarlos: entran solos con cada correo o WhatsApp (ECO y ATLAS) y con cada obra o presupuesto.

## 5. El día a día a partir de ahí

- **Cada mañana · Mission Control → Solicitudes**: cada tarjeta trae el teléfono, el WhatsApp y el correo de quien escribe y qué pide.
  **Se acepta** → **Agendar visita** (queda en la agenda) → tras la visita, **Presupuestar** → cuando conteste, **Aceptado** o **No aceptado**.
  **No se acepta** → se abre el mensaje para el cliente ya escrito, en tu correo o en tu WhatsApp, y la solicitud queda registrada con su motivo.
- **Aceptado** → la obra aparece sola en **Obras pendientes de inicio**. Se le pone día en el Planning.
- **Planning**: verde = cuadrilla de R4 · violeta = subcontrata · las dos = R4 + subcontrata · rayado = pendiente de inicio · naranja = parada.
  - **Parar una obra**: toca su barra → **Parar obra** (y el motivo). También en 05 · Obras → **Parar obra**. Para seguir: **Reanudar obra**.
  - **Cambiar el final**: arrastra el borde derecho de la barra (ratón o dedo), o toca la barra y escribe la fecha de fin por contrato.
- **Subcontrata**: 05 · Obras → Costes → «Quién ejecuta la obra»: nombre, lo que cobra y si el material va incluido o lo pone R4.
- **Presupuesto para la subcontrata**: 04 · Presupuestos → **Para subcontrata** → −20 / −25 / −30 % (u otro) y, si procede, «Solo mano de obra».
- **Ampliación**: en el presupuesto aceptado → **+ Ampliación** → solo los trabajos no previstos → al aceptarla se suma a la misma obra.
- **Duplicar**: abre una copia sin guardar. **Guardar copia** le da número nuevo; **Cancelar y volver** la descarta y vuelve al original.
- **Por WhatsApp a ATLAS** (texto o audio): «he quedado con el arquitecto el martes a las 9:30» · «¿qué tengo hoy?» · «agenda de la semana» ·
  «tarea para la obra 36: llevar dos borriquetas» · «¿qué tareas tiene la obra 36?» · «hecha la 2 de la obra 36» ·
  «¿cómo están los vehículos?» · «la 1234 ABC tiene 85.300 km».
- **Mission Control → ATLAS · control en tiempo real**: lo primero del día. «Crítico» a cero y «Urgente hoy» atendido; cada línea lleva a donde se resuelve.
- **Vehículos**: quien lleva cada vehículo apunta los km una vez al mes (botón **Apuntar km** o por WhatsApp). Al volver del taller,
  **Apuntar factura** y marcar lo que se hizo: los avisos vuelven a contar. Al pasar la ITV o renovar el seguro, la factura trae la fecha nueva.
  En **Coste anual** está lo que cuesta el mecánico cada año, por vehículo y de toda la flota.

## 6. Lo que queda para la siguiente fase

- Envío automático del aviso de «no se acepta» desde el Gmail de R4 (hoy lo envía la persona con el mensaje ya escrito).
- Agenda de cada mañana enviada sola por ATLAS a cada persona, y recordatorio de tareas vencidas.
- Presupuesto dictado por WhatsApp (texto, audio o foto del checklist) y salidas de almacén por WhatsApp.
- Sincronización con Google Calendar si R4 quiere ver las citas también en el calendario del móvil.
