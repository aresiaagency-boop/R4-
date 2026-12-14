# Plataforma R4 · v1.10

Gestión de **R4 Rehabilitación de Estructuras** con agentes de IA: **ECO** lee el Gmail de R4, extrae los datos de cada cliente, los guarda en Postgres y avisa por WhatsApp; **ATLAS** atiende el WhatsApp de clientes vía Evolution API. Desarrollado por A.R.E.S. I.A.

| Sección | v1 |
|---|---|
| 00 Mission Control · 01 Mi jornada · 02 CRM · 03 Bandeja · 04 Presupuestos · 05 Obras · 06 Planning · 07 Costes · 08 Almacén · 09 Vehículos · 12 ATLAS · 13 Configuración · 15 Equipo y clientes | **Datos reales** (Postgres vía n8n) |
| 10 Facturación | Certificaciones reales; factura y envío a la AEAT, en su fase |
| 11 Finanzas | Ejemplo (fase 5) |
| 14 Hoja de ruta | Versiones publicadas, plan por fases y datos pendientes de R4 |

Especificación: [`docs/PROPUESTA.md`](docs/PROPUESTA.md).

Sin sesión, la plataforma funciona en **modo demostración** con datos de ejemplo.

**ATLAS · control en tiempo real y Vehículos (v1.10):** Mission Control abre con un panel que lo enseña todo a la vez —lo crítico y lo urgente con un toque para resolverlo, los mensajes según entran, las métricas y cada frente con su estado— en lugar del mapa de conexiones. Sección nueva **09 · Vehículos**: ficha de cada vehículo, **avisos que saltan solos** (aceite, filtros, neumáticos, frenos y distribución por km o por tiempo; ITV, seguro, impuesto y renting por fecha), **facturas del taller** (se leen con IA) y el **coste del mecánico de cada año**; los km también por WhatsApp («la 1234 ABC tiene 85.300 km») y los avisos, cada mañana, al WhatsApp de Dirección (`n8n/R4_avisos_diarios.json`). Las **versiones están a la vista**: chip y «Novedades» en la barra lateral e historial en Hoja de ruta (`public/versiones.js`). Detalle: [`docs/NOTAS_VOZ_2026-12-13.md`](docs/NOTAS_VOZ_2026-12-13.md) §4.

**Puesta en marcha (v1.9):** solicitudes de la entrada a la obra en Mission Control (se acepta / no, agendar visita, presupuesto pendiente o emitido, aceptado → obra pendiente de inicio), **agenda del equipo y tareas por obra** en 01 · Mi jornada y por WhatsApp con ATLAS (texto o audio; la agenda también como imagen), obras por **subcontrata** (violeta), fin por contrato, **parar / reanudar**, planning con barras que se estiran con el ratón o el dedo, presupuesto **duplicado con vuelta atrás**, versión **para subcontrata** (−20/−25/−30 %) y **ampliaciones** (`R4-26085-A1`). Orden para cargar los datos reales: [`docs/PUESTA_EN_MARCHA.md`](docs/PUESTA_EN_MARCHA.md).

**Guía de implantación (v1.3):** botón flotante **Guía ON/OFF** que acompaña paso a paso (36 pasos en 5 fases, de cero a piloto automático), ilumina en pantalla cada elemento que hay que tocar, comprueba sola los pasos con los datos reales y calcula fechas, horas de carga, coste de IA y ahorro (botón «Guía», abajo a la derecha).

**Interfaz Holocontrol (v1.2):** portal «Elige tu acceso» como Ágora Hispana, paneles de cristal con filo de plasma, CRM táctil en orden Apple (Contactos → ficha con acciones rápidas, Embudo arrastrable con el dedo, Inmuebles con alerta IEE), Mission Control simétrico con las conexiones en tiempo real, punto de información, Atrás y Salir en cada pantalla.

## Puesta en marcha (una vez)

### 1. Postgres (vía n8n)
1. n8n → *Import from file* → `n8n/R4_setup_db.json` → **Execute workflow**. Crea tablas y funciones `r4_*` (idempotente; repetir tras cada cambio de `db/schema.sql`).

### 2. API de la plataforma
1. Generar un secreto largo (p. ej. `openssl rand -hex 32`).
2. n8n → Credentials → *Header Auth* «**R4 API key**»: Name `x-r4-key`, Value = el secreto.
3. Importar `n8n/R4_API.json`, asignar «R4 API key» al Webhook y «Evolution API R4» al nodo Evolution → **Publish**.
4. Vercel → `r4` → Settings → Environment Variables (Production + Preview):
   - `R4_API_KEY` = el mismo secreto del paso 1
   - `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` = cliente OAuth web «R4 · Plataforma (login Google)» del proyecto GCP `r4-estructuras`, con URI de redirección `https://<dominio>/api/auth/callback`
   - `R4_DIRECCION_EMAILS` = cuentas de Google de Dirección, separadas por coma (siempre entran como Dirección)
   - (opcional) `R4_PANEL_PASSWORD` = acceso de emergencia de Dirección (mín. 8)
   - (opcional) `N8N_API_URL` = `https://r4-n8n.7dklrk.easypanel.host/webhook/r4-api`
5. Redeploy. Entrar en la plataforma → **01 · Dirección → Entrar con Google**.
6. Equipo: cada persona pulsa **02 · Equipo → Entrar con Google**; queda pendiente y Dirección la aprueba con su rol en **15 · Equipo y clientes**. «Retirar acceso» la saca en su siguiente acción.
7. Clientes: **03 · Clientes → Entrar con Google**; Dirección lo aprueba con rol *Cliente* y su ficha del CRM. Ve su obra, sus certificaciones y da su conformidad antes de facturar.
8. Lector de facturas con IA: importar `n8n/R4_documentos.json` (o usar el flujo ya creado «R4 · Documentos IA»), credenciales «R4 API key» y «OpenAI account» → **Publish**.

### 3. Gmail (cuenta nueva de R4) → ECO
1. GCP `r4-estructuras` → Google Auth Platform → **Clientes** → *Aplicación web*. URI de redirección: `https://r4-n8n.7dklrk.easypanel.host/rest/oauth2-credential/callback`.
2. *Público* → añadir la cuenta Gmail nueva como **usuario de prueba** (o publicar la app para evitar que el token caduque a los 7 días).
3. n8n → credencial *Gmail OAuth2* con ese Client ID/Secret → *Sign in with Google* con la cuenta nueva.
4. Importar `n8n/R4_ECO_gmail.json`, asignar la credencial Gmail y «Evolution API R4» → **Publish**.

### 4. WhatsApp (Evolution API)
1. Crear la instancia y vincular el número (lo configura RHC).
2. n8n → credencial *Header Auth* «**Evolution API R4**»: Name `apikey`, Value = apikey de la instancia.
3. Evolution → webhook de la instancia → `https://r4-n8n.7dklrk.easypanel.host/webhook/atlas-equipo` (evento `MESSAGES_UPSERT`). El flujo «R4 · ATLAS equipo» atiende al equipo y reenvía a los clientes a `/webhook/atlasr4`.
4. Plataforma → **13 Configuración** → URL de Evolution, instancia, WhatsApp de Dirección y campos a enviar → *Guardar ajustes*.
5. ATLASR4 → pegar `n8n/atlas-system-prompt.md` como *System Message* del AI Agent.

## Flujo ECO

`Gmail (cada minuto)` → `Normalizar correo` → `r4_ingest` (deduplica) → `OpenAI JSON estricto` → `r4_aplicar_extraccion` (cliente + oportunidad + evento) → `Evolution sendText` a Dirección → `r4_marcar_wa`.

Aviso que recibe Dirección:
```
*NUEVO CORREO DE CLIENTE · R4* 🔴 URGENTE
*Nombre:* Carmen Vidal
*Empresa:* Administración de Fincas Portixol
*Email:* c.vidal@fincas-portixol.example
*Teléfono:* +34600000101
*Servicio:* Reparación del hormigón armado
*Urgencia:* alta
*Resumen:* Grietas en dos vigas del garaje. Pide visita esta semana…
_Mensaje #1 · oportunidad #1_
```

## Desarrollo

Ver `CLAUDE.md` (stack, comandos, reglas) y `MEMORY.md` (estado y próximos pasos).
