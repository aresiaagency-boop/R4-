-- =====================================================================
-- R4 · Esquema PostgreSQL v1  (base de datos: r4 · host interno r4_postgres)
-- Idempotente: se puede ejecutar varias veces sin perder datos.
-- Toda la lógica de negocio de ingesta vive aquí (funciones r4_*), para que
-- los flujos de n8n solo llamen a  SELECT r4_xxx(<param 1>::jsonb) AS r
-- Reglas: NUNCA escribir dólar+número en este archivo (ni en comentarios): n8n lo
--         ejecuta con pg-promise y lo tomaría como parámetro. Usar parámetros con
--         nombre y etiquetas de función tipo dólar-fn-dólar.
-- =====================================================================

CREATE TABLE IF NOT EXISTS r4_config (
  clave        text PRIMARY KEY,
  valor        text NOT NULL DEFAULT '',
  descripcion  text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

INSERT INTO r4_config (clave, valor, descripcion) VALUES
  ('evolution_url',        '', 'URL base de Evolution API, sin barra final (https://evo.midominio.com)'),
  ('evolution_instancia',  '', 'Nombre de la instancia de Evolution API del agente ATLASR4'),
  ('wa_destino_direccion', '', 'Número(s) de WhatsApp que reciben los avisos de ECO. Formato 34XXXXXXXXX, separados por coma'),
  ('wa_campos',            'nombre,empresa,email,telefono,servicio,urgencia,direccion_obra,resumen', 'Campos extraídos que se envían por WhatsApp, en orden'),
  ('eco_activo',           'true', 'true/false · si ECO envía avisos por WhatsApp'),
  ('gmail_cuenta',         '', 'Cuenta Gmail que lee ECO (solo informativo)'),
  ('plataforma_url',       '', 'URL pública de la plataforma (Vercel) para el enlace «Ficha» del aviso')
ON CONFLICT (clave) DO NOTHING;

CREATE TABLE IF NOT EXISTS clientes (
  id          bigserial PRIMARY KEY,
  nombre      text,
  empresa     text,
  email       text,
  telefono    text,
  tipo        text,            -- comunidad | administrador | particular | empresa | hotel | arquitecto | constructora | otro
  origen      text,            -- gmail | whatsapp | web | manual
  notas       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- RGPD: base legal de cada contacto (Propuesta R4 · módulo CRM)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS base_legal text NOT NULL DEFAULT 'medidas_precontractuales';
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cargo text;
CREATE INDEX IF NOT EXISTS clientes_email_idx ON clientes (lower(email));
CREATE INDEX IF NOT EXISTS clientes_tel_idx   ON clientes (telefono);

CREATE TABLE IF NOT EXISTS oportunidades (
  id              bigserial PRIMARY KEY,
  cliente_id      bigint REFERENCES clientes(id),
  titulo          text NOT NULL,
  etapa           text NOT NULL DEFAULT 'nuevo'
                  CHECK (etapa IN ('nuevo','contactado','visita','presupuesto','aceptado','perdido')),
  servicio        text,
  urgencia        text,
  canal           text,
  direccion_obra  text,
  municipio       text,
  importe         numeric(12,2),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS oportunidades_cliente_idx ON oportunidades (cliente_id);

-- CRM según la Propuesta de desarrollo (Organización e Inmueble; migración 002)
CREATE TABLE IF NOT EXISTS organizaciones (
  id          bigserial PRIMARY KEY,
  nombre      text NOT NULL,
  tipo        text,            -- comunidad | administrador_fincas | promotora | constructora | arquitecto_ingenieria | hotel | empresa | administracion_publica | proveedor | otro
  cif         text,
  datos_fiscales jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS organizaciones_nombre_uq ON organizaciones (lower(nombre));
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS organizacion_id bigint REFERENCES organizaciones(id);

CREATE TABLE IF NOT EXISTS inmuebles (
  id                bigserial PRIMARY KEY,
  organizacion_id   bigint REFERENCES organizaciones(id),
  direccion         text NOT NULL,
  municipio         text NOT NULL DEFAULT '',
  anio_construccion int,
  tipo_estructura   text,
  iee_fecha         date,
  notas             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS inmuebles_dir_uq ON inmuebles (lower(direccion), lower(municipio));
ALTER TABLE oportunidades ADD COLUMN IF NOT EXISTS inmueble_id bigint REFERENCES inmuebles(id);
ALTER TABLE oportunidades ADD COLUMN IF NOT EXISTS motivo_perdida text;
-- v1.9 · recorrido de la solicitud: visita agendada y aviso de «no se acepta» (correo | whatsapp | ninguno)
ALTER TABLE oportunidades ADD COLUMN IF NOT EXISTS visita_at timestamptz;
ALTER TABLE oportunidades ADD COLUMN IF NOT EXISTS rechazo_aviso text;

-- Alerta IEE (Propuesta · CRM): edificio de más de 50 años sin IEE, o IEE a punto de cumplir 10 años
CREATE OR REPLACE FUNCTION r4_alerta_iee(anio int, iee date) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE
    WHEN anio IS NULL AND iee IS NULL THEN 'sin_datos'
    WHEN iee IS NULL AND anio <= extract(year FROM current_date)::int - 50 THEN 'sin_iee'
    WHEN iee IS NOT NULL AND iee <= (current_date - interval '9 years 6 months')::date THEN 'renovar'
    ELSE 'ok' END
$fn$;

CREATE TABLE IF NOT EXISTS mensajes (
  id                bigserial PRIMARY KEY,
  canal             text NOT NULL CHECK (canal IN ('gmail','whatsapp','web')),
  external_id       text NOT NULL,
  thread_id         text,
  remitente_nombre  text,
  remitente_email   text,
  remitente_tel     text,
  asunto            text,
  cuerpo            text,
  adjuntos          int NOT NULL DEFAULT 0,
  recibido_at       timestamptz NOT NULL DEFAULT now(),
  estado            text NOT NULL DEFAULT 'recibido',  -- recibido | procesado | ignorado | enviado_wa | error_wa
  es_cliente        boolean,
  extraccion        jsonb,
  cliente_id        bigint REFERENCES clientes(id),
  oportunidad_id    bigint REFERENCES oportunidades(id),
  wa_enviado_at     timestamptz,
  wa_error          text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (canal, external_id)
);
CREATE INDEX IF NOT EXISTS mensajes_recibido_idx ON mensajes (recibido_at DESC);

CREATE TABLE IF NOT EXISTS eventos (
  id          bigserial PRIMARY KEY,
  agente      text NOT NULL,          -- ATLAS | ECO | DIRECCION | SISTEMA ...
  nivel       text NOT NULL DEFAULT 'info',   -- info | warn | crit
  texto       text NOT NULL,
  ref         text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS eventos_created_idx ON eventos (created_at DESC);

-- ---------------------------------------------------------------------
-- Configuración como objeto JSON
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION r4_cfg() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  SELECT coalesce(jsonb_object_agg(clave, valor), '{}'::jsonb) FROM r4_config
$fn$;

-- ---------------------------------------------------------------------
-- 1) Registrar un mensaje entrante (Gmail / WhatsApp). Idempotente.
--    Devuelve {nuevo:true,id,msg} o {nuevo:false} si ya estaba registrado.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION r4_ingest(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  v_id bigint;
  v_fecha timestamptz;
BEGIN
  BEGIN
    v_fecha := coalesce(nullif(p->>'recibido_at','')::timestamptz, now());
  EXCEPTION WHEN others THEN
    v_fecha := now();
  END;

  INSERT INTO mensajes (canal, external_id, thread_id, remitente_nombre, remitente_email,
                        remitente_tel, asunto, cuerpo, adjuntos, recibido_at)
  VALUES (coalesce(nullif(p->>'canal',''), 'gmail'),
          p->>'external_id',
          nullif(p->>'thread_id',''),
          nullif(p->>'remitente_nombre',''),
          lower(nullif(trim(p->>'remitente_email'),'')),
          nullif(regexp_replace(coalesce(p->>'remitente_tel',''), '[^0-9+]', '', 'g'), ''),
          left(p->>'asunto', 500),
          left(p->>'cuerpo', 20000),
          coalesce(nullif(p->>'adjuntos','')::int, 0),
          v_fecha)
  ON CONFLICT (canal, external_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN jsonb_build_object('nuevo', false);
  END IF;
  RETURN jsonb_build_object('nuevo', true, 'id', v_id, 'msg', p);
END
$fn$;

-- ---------------------------------------------------------------------
-- 2) Aplicar la extracción de ECO a un mensaje.
--    p = {id, extraccion:{es_cliente, nombre, empresa, email, telefono, tipo_cliente,
--         servicio, urgencia, solicita, direccion_obra, municipio, titulo, resumen, motivo}}
--    Crea/actualiza cliente (dedupe por email y teléfono), abre oportunidad,
--    registra evento y devuelve la config de WhatsApp para el aviso.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION r4_aplicar_extraccion(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  v_msg_id bigint := (p->>'id')::bigint;
  x        jsonb  := coalesce(p->'extraccion', '{}'::jsonb);
  m        mensajes%ROWTYPE;
  cfg      jsonb  := r4_cfg();
  v_cli    bigint;
  v_op     bigint;
  v_email  text;
  v_tel    text;
  v_nombre text;
  v_org    bigint;
  v_org_nombre text;
  v_inm    bigint;
BEGIN
  SELECT * INTO m FROM mensajes WHERE id = v_msg_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'mensaje no encontrado');
  END IF;

  IF coalesce((x->>'es_cliente')::boolean, false) = false THEN
    UPDATE mensajes SET es_cliente = false, extraccion = x, estado = 'ignorado' WHERE id = v_msg_id;
    INSERT INTO eventos (agente, texto, ref)
    VALUES ('ECO', 'Correo ignorado (no es cliente): ' || coalesce(m.asunto, '(sin asunto)'), 'mensaje:' || v_msg_id);
    RETURN jsonb_build_object('ok', true, 'es_cliente', false, 'id', v_msg_id);
  END IF;

  v_email := lower(nullif(trim(coalesce(nullif(x->>'email',''), m.remitente_email, '')), ''));
  IF v_email IS NOT NULL AND position('@' IN v_email) = 0 THEN v_email := NULL; END IF;
  v_tel := nullif(regexp_replace(coalesce(nullif(x->>'telefono',''), m.remitente_tel, ''), '[^0-9+]', '', 'g'), '');
  IF v_tel IS NOT NULL AND length(regexp_replace(v_tel, '[^0-9]', '', 'g')) < 9 THEN v_tel := NULL; END IF;
  v_nombre := nullif(trim(coalesce(nullif(x->>'nombre',''), m.remitente_nombre, '')), '');

  IF v_email IS NOT NULL THEN
    SELECT id INTO v_cli FROM clientes WHERE lower(email) = v_email ORDER BY id LIMIT 1;
  END IF;
  IF v_cli IS NULL AND v_tel IS NOT NULL THEN
    SELECT id INTO v_cli FROM clientes WHERE telefono = v_tel ORDER BY id LIMIT 1;
  END IF;

  IF v_cli IS NULL THEN
    INSERT INTO clientes (nombre, empresa, email, telefono, tipo, origen)
    VALUES (v_nombre, nullif(x->>'empresa',''), v_email, v_tel, nullif(x->>'tipo_cliente',''), m.canal)
    RETURNING id INTO v_cli;
  ELSE
    UPDATE clientes SET
      nombre     = coalesce(clientes.nombre, v_nombre),
      empresa    = coalesce(clientes.empresa, nullif(x->>'empresa','')),
      email      = coalesce(clientes.email, v_email),
      telefono   = coalesce(clientes.telefono, v_tel),
      tipo       = coalesce(clientes.tipo, nullif(x->>'tipo_cliente','')),
      updated_at = now()
    WHERE id = v_cli;
  END IF;

  -- Organización (no para particulares) e inmueble, según la Propuesta
  v_org_nombre := nullif(trim(coalesce(x->>'empresa','')), '');
  IF v_org_nombre IS NOT NULL AND lower(v_org_nombre) NOT IN ('particular','no indicado','desconocido') THEN
    INSERT INTO organizaciones (nombre, tipo) VALUES (v_org_nombre, nullif(x->>'tipo_cliente',''))
    ON CONFLICT (lower(nombre)) DO UPDATE SET updated_at = now()
    RETURNING id INTO v_org;
    UPDATE clientes SET organizacion_id = coalesce(organizacion_id, v_org) WHERE id = v_cli;
  END IF;
  IF nullif(trim(coalesce(x->>'direccion_obra','')), '') IS NOT NULL THEN
    INSERT INTO inmuebles (direccion, municipio, organizacion_id)
    VALUES (trim(x->>'direccion_obra'), coalesce(trim(x->>'municipio'), ''), v_org)
    ON CONFLICT (lower(direccion), lower(municipio)) DO UPDATE
      SET organizacion_id = coalesce(inmuebles.organizacion_id, EXCLUDED.organizacion_id), updated_at = now()
    RETURNING id INTO v_inm;
  END IF;

  SELECT id INTO v_op FROM oportunidades
   WHERE cliente_id = v_cli AND etapa NOT IN ('aceptado','perdido')
     AND created_at > now() - interval '30 days'
   ORDER BY created_at DESC LIMIT 1;

  IF v_op IS NULL THEN
    INSERT INTO oportunidades (cliente_id, inmueble_id, titulo, servicio, urgencia, canal, direccion_obra, municipio)
    VALUES (v_cli, v_inm,
            left(coalesce(nullif(x->>'titulo',''), m.asunto, 'Solicitud de cliente'), 140),
            nullif(x->>'servicio',''), nullif(x->>'urgencia',''), m.canal,
            nullif(x->>'direccion_obra',''), nullif(x->>'municipio',''))
    RETURNING id INTO v_op;
  ELSE
    UPDATE oportunidades SET inmueble_id = coalesce(inmueble_id, v_inm), updated_at = now() WHERE id = v_op;
  END IF;

  x := x || jsonb_build_object('email', coalesce(v_email, ''), 'telefono', coalesce(v_tel, ''), 'nombre', coalesce(v_nombre, ''));
  UPDATE mensajes SET es_cliente = true, extraccion = x, cliente_id = v_cli,
                      oportunidad_id = v_op, estado = 'procesado'
   WHERE id = v_msg_id;

  INSERT INTO eventos (agente, nivel, texto, ref)
  VALUES ('ECO', CASE WHEN x->>'urgencia' = 'alta' THEN 'warn' ELSE 'info' END,
          'Cliente ' || coalesce(v_nombre, v_email, 'sin nombre') || ': ' || left(coalesce(x->>'resumen',''), 220),
          'mensaje:' || v_msg_id);

  RETURN jsonb_build_object(
    'ok', true, 'es_cliente', true, 'id', v_msg_id, 'canal', m.canal,
    'cliente_id', v_cli, 'oportunidad_id', v_op, 'organizacion_id', v_org, 'inmueble_id', v_inm, 'asunto', m.asunto,
    'extraccion', x,
    'wa', jsonb_build_object(
      'url',       cfg->>'evolution_url',
      'instancia', cfg->>'evolution_instancia',
      'destino',   cfg->>'wa_destino_direccion',
      'campos',    cfg->>'wa_campos',
      'ficha',     CASE WHEN coalesce(cfg->>'plataforma_url','') <> '' THEN rtrim(cfg->>'plataforma_url','/') || '/#bandeja' ELSE '' END,
      'activo',    coalesce(cfg->>'eco_activo', 'true') = 'true'
                   AND coalesce(cfg->>'evolution_url','') <> ''
                   AND coalesce(cfg->>'evolution_instancia','') <> ''
                   AND coalesce(cfg->>'wa_destino_direccion','') <> ''));
END
$fn$;

-- ---------------------------------------------------------------------
-- 3) Resultado del envío por WhatsApp.  p = {id, ok, detalle}
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION r4_marcar_wa(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  v_id bigint  := (p->>'id')::bigint;
  v_ok boolean := coalesce((p->>'ok')::boolean, false);
BEGIN
  UPDATE mensajes SET
    wa_enviado_at = CASE WHEN v_ok THEN now() ELSE wa_enviado_at END,
    wa_error      = CASE WHEN v_ok THEN NULL ELSE left(coalesce(p->>'detalle',''), 500) END,
    estado        = CASE WHEN v_ok THEN 'enviado_wa' ELSE 'error_wa' END
  WHERE id = v_id;
  INSERT INTO eventos (agente, nivel, texto, ref)
  VALUES ('ECO', CASE WHEN v_ok THEN 'info' ELSE 'warn' END,
          CASE WHEN v_ok THEN 'Datos del cliente enviados al WhatsApp de Dirección.'
               ELSE 'No se pudo enviar el aviso por WhatsApp: ' || left(coalesce(p->>'detalle',''), 200) END,
          'mensaje:' || v_id);
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'enviado', v_ok);
END
$fn$;

-- ---------------------------------------------------------------------
-- 4) Resumen para la plataforma (Mission Control, Bandeja, CRM, Configuración)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION r4_summary() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  WITH hoy AS (SELECT (date_trunc('day', now() AT TIME ZONE 'Europe/Madrid') AT TIME ZONE 'Europe/Madrid') AS t0)
  SELECT jsonb_build_object(
    'generado_at', now(),
    'kpis', jsonb_build_object(
      'mensajes_hoy',           (SELECT count(*) FROM mensajes, hoy WHERE recibido_at >= hoy.t0),
      'clientes_hoy',           (SELECT count(*) FROM mensajes, hoy WHERE recibido_at >= hoy.t0 AND es_cliente),
      'ignorados_hoy',          (SELECT count(*) FROM mensajes, hoy WHERE recibido_at >= hoy.t0 AND es_cliente = false),
      'wa_hoy',                 (SELECT count(*) FROM mensajes, hoy WHERE wa_enviado_at >= hoy.t0),
      'errores_wa',             (SELECT count(*) FROM mensajes WHERE estado = 'error_wa'),
      'clientes_total',         (SELECT count(*) FROM clientes),
      'clientes_7d',            (SELECT count(*) FROM clientes WHERE created_at > now() - interval '7 days'),
      'oportunidades_abiertas', (SELECT count(*) FROM oportunidades WHERE etapa NOT IN ('aceptado','perdido')),
      'organizaciones',         (SELECT count(*) FROM organizaciones),
      'alertas_iee',            (SELECT count(*) FROM inmuebles WHERE r4_alerta_iee(anio_construccion, iee_fecha) IN ('sin_iee','renovar'))
    ),
    'mensajes', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.recibido_at DESC), '[]'::jsonb) FROM (
        SELECT id, canal, asunto, left(cuerpo, 400) AS preview, remitente_nombre, remitente_email,
               remitente_tel, recibido_at, estado, es_cliente, extraccion, wa_enviado_at, wa_error,
               cliente_id, oportunidad_id
          FROM mensajes ORDER BY recibido_at DESC LIMIT 60) t),
    'oportunidades', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC), '[]'::jsonb) FROM (
        SELECT o.id, o.cliente_id, o.titulo, o.etapa, o.servicio, o.urgencia, o.canal, o.importe, o.municipio,
               o.direccion_obra, o.motivo_perdida, o.inmueble_id, o.created_at, c.nombre AS cliente_nombre,
               coalesce(g.nombre, c.empresa) AS cliente_empresa, g.tipo AS organizacion_tipo,
               c.email AS cliente_email, c.telefono AS cliente_tel, o.visita_at, o.rechazo_aviso, o.updated_at,
               (SELECT nullif(m.extraccion->>'resumen', '') FROM mensajes m WHERE m.oportunidad_id = o.id ORDER BY m.recibido_at LIMIT 1) AS resumen
          FROM oportunidades o LEFT JOIN clientes c ON c.id = o.cliente_id
          LEFT JOIN organizaciones g ON g.id = c.organizacion_id
         ORDER BY o.created_at DESC LIMIT 200) t),
    'clientes', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC), '[]'::jsonb) FROM (
        SELECT c.id, c.nombre, c.email, c.telefono, c.tipo, c.origen, c.base_legal, c.cargo, c.created_at,
               coalesce(g.nombre, c.empresa) AS empresa, g.tipo AS organizacion_tipo
          FROM clientes c LEFT JOIN organizaciones g ON g.id = c.organizacion_id
         ORDER BY c.created_at DESC LIMIT 300) t),
    'inmuebles', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC), '[]'::jsonb) FROM (
        SELECT i.id, i.direccion, i.municipio, i.anio_construccion, i.tipo_estructura, i.iee_fecha, i.created_at,
               g.nombre AS organizacion, r4_alerta_iee(i.anio_construccion, i.iee_fecha) AS alerta_iee,
               (SELECT count(*) FROM oportunidades o WHERE o.inmueble_id = i.id) AS oportunidades
          FROM inmuebles i LEFT JOIN organizaciones g ON g.id = i.organizacion_id
         ORDER BY i.created_at DESC LIMIT 100) t),
    'eventos', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.created_at DESC), '[]'::jsonb) FROM (
        SELECT id, agente, nivel, texto, ref, created_at FROM eventos ORDER BY created_at DESC LIMIT 30) t),
    -- v1.10 · mensajes por día y canal de las dos últimas semanas (hora de Madrid): la gráfica de «ATLAS · control» y su comparación con la semana anterior
    'serie_mensajes', (SELECT coalesce(jsonb_agg(jsonb_build_object('dia', to_char(g.dia, 'YYYY-MM-DD'), 'gmail', coalesce(x.gmail, 0), 'whatsapp', coalesce(x.whatsapp, 0)) ORDER BY g.dia), '[]'::jsonb)
        FROM (SELECT generate_series((now() AT TIME ZONE 'Europe/Madrid')::date - 13, (now() AT TIME ZONE 'Europe/Madrid')::date, interval '1 day')::date AS dia) g
        LEFT JOIN (SELECT (recibido_at AT TIME ZONE 'Europe/Madrid')::date AS dia, count(*) FILTER (WHERE canal = 'gmail') AS gmail, count(*) FILTER (WHERE canal = 'whatsapp') AS whatsapp
                     FROM mensajes WHERE recibido_at > now() - interval '15 days' GROUP BY 1) x ON x.dia = g.dia),
    'canales', jsonb_build_object(
      'ultimo_gmail',       (SELECT max(recibido_at) FROM mensajes WHERE canal = 'gmail'),
      'ultimo_whatsapp',    (SELECT max(recibido_at) FROM mensajes WHERE canal = 'whatsapp'),
      'ultimo_aviso_wa',    (SELECT max(wa_enviado_at) FROM mensajes)
    ),
    'config', r4_cfg()
  )
$fn$;

-- ---------------------------------------------------------------------
-- 4b) Usuarios con cuenta de Google · Dirección aprueba y asigna rol
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS usuarios (
  email          text PRIMARY KEY,
  nombre         text,
  foto           text,
  rol            text NOT NULL DEFAULT 'pendiente'
                 CHECK (rol IN ('direccion','tecnico','comercial','administracion','encargado','colaborador','cliente','pendiente')),
  estado         text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','activo','bloqueado')),
  solicitud      text,            -- por dónde pidió acceso: direccion | equipo | cliente
  cliente_id     bigint,          -- solo rol cliente: ficha del CRM que puede ver
  aprobado_por   text,
  aprobado_at    timestamptz,
  ultimo_acceso  timestamptz,
  accesos        int NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
-- v1.5: roles encargado y cliente, solicitud y ficha de cliente (migración idempotente)
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS solicitud text;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS cliente_id bigint;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS telefono text;       -- v1.9: WhatsApp de la persona (ATLAS sabe de quién es la agenda)
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_rol_check;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_rol_check
  CHECK (rol IN ('direccion','tecnico','comercial','administracion','encargado','colaborador','cliente','pendiente'));
ALTER TABLE usuarios DROP CONSTRAINT IF EXISTS usuarios_cliente_fk;
ALTER TABLE usuarios ADD CONSTRAINT usuarios_cliente_fk FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE SET NULL;

-- Llamada solo desde Vercel (callback de Google). p = {email, nombre, foto, direccion:boolean, solicitud}
CREATE OR REPLACE FUNCTION r4_auth_login(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  v_email text    := lower(trim(coalesce(p->>'email', '')));
  v_dir   boolean := coalesce((p->>'direccion')::boolean, false);
  u       usuarios%ROWTYPE;
BEGIN
  IF v_email = '' OR position('@' IN v_email) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'email no válido');
  END IF;
  SELECT * INTO u FROM usuarios WHERE email = v_email;
  IF NOT FOUND THEN
    -- Tope anti-spam: cualquiera con cuenta de Google puede pedir acceso
    IF NOT v_dir AND (SELECT count(*) FROM usuarios WHERE estado = 'pendiente') >= 50 THEN
      RETURN jsonb_build_object('ok', true, 'email', v_email, 'nombre', NULL, 'rol', 'pendiente', 'estado', 'pendiente');
    END IF;
    INSERT INTO usuarios (email, nombre, foto, rol, estado, aprobado_por, aprobado_at, solicitud)
    VALUES (v_email, nullif(left(regexp_replace(coalesce(p->>'nombre',''), '[[:cntrl:]]', '', 'g'), 80),''), nullif(left(p->>'foto', 500),''),
            CASE WHEN v_dir THEN 'direccion' ELSE 'pendiente' END,
            CASE WHEN v_dir THEN 'activo' ELSE 'pendiente' END,
            CASE WHEN v_dir THEN 'sistema' END, CASE WHEN v_dir THEN now() END,
            CASE WHEN v_dir THEN 'direccion' WHEN p->>'solicitud' = 'cliente' THEN 'cliente' ELSE 'equipo' END)
    RETURNING * INTO u;
    INSERT INTO eventos (agente, nivel, texto, ref)
    VALUES ('SISTEMA', CASE WHEN v_dir THEN 'info' ELSE 'warn' END,
            CASE WHEN v_dir THEN 'Acceso de Dirección registrado: ' || v_email
                 ELSE 'Solicitud de acceso ' || CASE WHEN u.solicitud = 'cliente' THEN 'de cliente' ELSE 'de equipo' END
                      || ' con Google pendiente de aprobar: ' || coalesce(u.nombre, v_email) || ' (' || v_email || ')' END,
            'usuario:' || v_email);
  ELSIF v_dir AND (u.rol <> 'direccion' OR u.estado <> 'activo') THEN
    UPDATE usuarios SET rol = 'direccion', estado = 'activo', updated_at = now() WHERE email = v_email RETURNING * INTO u;
  END IF;
  IF u.estado = 'activo' THEN
    UPDATE usuarios SET ultimo_acceso = now(), accesos = accesos + 1,
           nombre = coalesce(nullif(left(regexp_replace(coalesce(p->>'nombre',''), '[[:cntrl:]]', '', 'g'), 80),''), nombre),
           foto = coalesce(nullif(left(p->>'foto', 500),''), foto), updated_at = now()
     WHERE email = v_email RETURNING * INTO u;
    INSERT INTO eventos (agente, texto, ref) VALUES ('SISTEMA', 'Inicio de sesión con Google: ' || coalesce(u.nombre, v_email) || ' · ' || u.rol, 'usuario:' || v_email);
  END IF;
  RETURN jsonb_build_object('ok', true, 'email', u.email, 'nombre', u.nombre, 'rol', u.rol, 'estado', u.estado);
END
$fn$;

-- ---------------------------------------------------------------------
-- 4c) Gestión operativa v1.5 (notas de voz del 24 nov · docs/NOTAS_VOZ_2026-11-24.md)
--     Obras con código, cuadrilla, mods/extensiones y partes de personal · costes
--     directos e indirectos · almacén · certificaciones · presupuestos estándar.
-- ---------------------------------------------------------------------
INSERT INTO r4_config (clave, valor, descripcion) VALUES
  ('objetivo_beneficio',    '20', 'Beneficio real objetivo (%) después de costes indirectos'),
  ('umbral_ci',             '15', '% de coste indirecto sobre ventas a partir del cual se avisa (punto de equilibrio)'),
  ('coste_jornada_oficial', '',   'Coste empresa por jornada de oficial si el operario no tiene nómina cargada (€)'),
  ('coste_jornada_peon',    '',   'Coste empresa por jornada de peón si el operario no tiene nómina cargada (€)'),
  ('dias_nomina',           '21', 'Días laborables al mes para pasar la nómina mensual a coste por jornada'),
  ('correo_materiales',     '',   'Correo exclusivo para facturas de materiales (con código de obra)'),
  ('ventas_anuales_ref',    '',   'Facturación anual de referencia (€) para el % de coste indirecto; vacío = lo certificado en 12 meses')
ON CONFLICT (clave) DO NOTHING;

-- Número de la configuración en formato español o normal (1.150.000 · 150,5 · 20)
CREATE OR REPLACE FUNCTION r4_cfg_num(k text) RETURNS numeric LANGUAGE sql STABLE AS $fn$
  SELECT CASE WHEN v ~ '^[0-9]{1,3}([.][0-9]{3})+(,[0-9]+)?$' THEN replace(replace(v, '.', ''), ',', '.')::numeric
              WHEN v ~ '^[0-9]+([.,][0-9]+)?$' THEN replace(v, ',', '.')::numeric END
    FROM (SELECT regexp_replace(coalesce((SELECT valor FROM r4_config WHERE clave = k), ''), '[[:space:]€]', '', 'g') AS v) x
$fn$;

-- Quién puede hacer qué (se comprueba en cada petición)
CREATE OR REPLACE FUNCTION r4_puede(rol text, accion text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $fn$
  SELECT coalesce(CASE accion
    WHEN 'crm'              THEN rol IN ('direccion','tecnico','comercial','administracion')
    WHEN 'ver_obras'        THEN rol IN ('direccion','tecnico','comercial','administracion','encargado','colaborador')
    WHEN 'obras'            THEN rol IN ('direccion','tecnico','administracion')
    WHEN 'partes'           THEN rol IN ('direccion','tecnico','administracion','encargado')
    WHEN 'costes_obra'      THEN rol IN ('direccion','tecnico','administracion','encargado')
    WHEN 'costes'           THEN rol IN ('direccion','administracion')
    WHEN 'personal'         THEN rol IN ('direccion','administracion')
    WHEN 'almacen'          THEN rol IN ('direccion','tecnico','administracion','encargado')
    WHEN 'ver_presupuestos' THEN rol IN ('direccion','tecnico','comercial','administracion')
    WHEN 'presupuestos'     THEN rol IN ('direccion','tecnico','comercial')
    WHEN 'precios'          THEN rol IN ('direccion','tecnico')
    WHEN 'certificar'       THEN rol IN ('direccion','tecnico','administracion')
    WHEN 'aprobar'          THEN rol = 'direccion'
    WHEN 'facturar'         THEN rol = 'direccion'
    WHEN 'config'           THEN rol = 'direccion'
    WHEN 'accesos'          THEN rol = 'direccion'
    WHEN 'ver_agenda'       THEN rol IN ('direccion','tecnico','comercial','administracion','encargado')
    WHEN 'agenda'           THEN rol IN ('direccion','tecnico','comercial','administracion','encargado')
    WHEN 'agenda_todos'     THEN rol IN ('direccion','administracion')
    WHEN 'tareas'           THEN rol IN ('direccion','tecnico','administracion','encargado')
    WHEN 'ver_vehiculos'    THEN rol IN ('direccion','tecnico','administracion','encargado')
    WHEN 'vehiculos'        THEN rol IN ('direccion','administracion')
  END, false)
$fn$;

CREATE OR REPLACE FUNCTION r4_permisos(rol text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $fn$
  SELECT jsonb_object_agg(a, r4_puede(rol, a)) FROM unnest(ARRAY['crm','ver_obras','obras','partes','costes_obra','costes','personal',
    'almacen','ver_presupuestos','presupuestos','precios','certificar','aprobar','facturar','config','accesos',
    'ver_agenda','agenda','agenda_todos','tareas','ver_vehiculos','vehiculos']) a
$fn$;

-- Fecha en la que acaba un trabajo de n días laborables que empieza el día d (lunes a viernes)
CREATE OR REPLACE FUNCTION r4_laborables(d date, n numeric) RETURNS date LANGUAGE plpgsql IMMUTABLE AS $fn$
DECLARE
  x date := d;
  k int := 1;
  total int := greatest(ceil(coalesce(n, 0))::int, 1);
BEGIN
  IF d IS NULL THEN RETURN NULL; END IF;
  WHILE extract(isodow FROM x) > 5 LOOP x := x + 1; END LOOP;
  WHILE k < total LOOP
    x := x + 1;
    IF extract(isodow FROM x) <= 5 THEN k := k + 1; END IF;
  END LOOP;
  RETURN x;
END
$fn$;

-- Días laborables (lunes a viernes) desde a (incluido) hasta b (sin incluir). Sirve para contar lo que una obra lleva parada.
CREATE OR REPLACE FUNCTION r4_dias_lab(a date, b date) RETURNS int LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN a IS NULL OR b IS NULL OR b <= a THEN 0
    ELSE (SELECT count(*)::int FROM generate_series(a::timestamp, (least(b, a + 3650) - 1)::timestamp, interval '1 day') d WHERE extract(isodow FROM d) <= 5) END
$fn$;

CREATE TABLE IF NOT EXISTS operarios (
  id             bigserial PRIMARY KEY,
  nombre         text NOT NULL,
  categoria      text NOT NULL DEFAULT 'oficial' CHECK (categoria IN ('oficial','peon','encargado')),
  coste_mensual  numeric(10,2),          -- coste empresa de la nómina (bruto + Seguridad Social)
  telefono       text,
  activo         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS operarios_nombre_uq ON operarios (lower(nombre));

-- Coste de una jornada: nómina ÷ días, o la tarifa de referencia de su categoría
CREATE OR REPLACE FUNCTION r4_coste_jornada(coste_mensual numeric, categoria text) RETURNS numeric LANGUAGE sql STABLE AS $fn$
  SELECT round(coalesce(coste_mensual / nullif(r4_cfg_num('dias_nomina'), 0),
                        CASE WHEN categoria = 'peon' THEN r4_cfg_num('coste_jornada_peon') ELSE r4_cfg_num('coste_jornada_oficial') END, 0), 2)
$fn$;

CREATE TABLE IF NOT EXISTS obras (
  id              bigserial PRIMARY KEY,
  codigo          text NOT NULL,
  titulo          text NOT NULL,
  cliente_id      bigint REFERENCES clientes(id) ON DELETE SET NULL,
  oportunidad_id  bigint REFERENCES oportunidades(id) ON DELETE SET NULL,
  ubicacion       text,
  estado          text NOT NULL DEFAULT 'planificada' CHECK (estado IN ('planificada','en_curso','parada','terminada','facturada')),
  fecha_inicio    date,
  oficiales       int NOT NULL DEFAULT 2 CHECK (oficiales BETWEEN 0 AND 50),
  peones          int NOT NULL DEFAULT 1 CHECK (peones BETWEEN 0 AND 50),
  periodo_control text NOT NULL DEFAULT 'semanal' CHECK (periodo_control IN ('diario','semanal','quincenal')),
  presupuesto_url text,
  presupuesto_id  bigint,
  notas           text,
  created_by      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS obras_codigo_uq ON obras (lower(codigo));
-- v1.9 (notas de voz del 13 dic): quién ejecuta (cuadrilla R4 · subcontrata · ambas), fin por contrato, paradas y avance estimado
ALTER TABLE obras ADD COLUMN IF NOT EXISTS ejecucion text NOT NULL DEFAULT 'propia';
ALTER TABLE obras DROP CONSTRAINT IF EXISTS obras_ejecucion_check;
ALTER TABLE obras ADD CONSTRAINT obras_ejecucion_check CHECK (ejecucion IN ('propia','subcontrata','mixta'));
ALTER TABLE obras ADD COLUMN IF NOT EXISTS subcontrata text;                    -- nombre de la subcontrata
ALTER TABLE obras ADD COLUMN IF NOT EXISTS subcontrata_importe numeric(12,2);   -- lo pactado con ella
ALTER TABLE obras ADD COLUMN IF NOT EXISTS subcontrata_material boolean NOT NULL DEFAULT false;   -- true: su precio incluye el material
ALTER TABLE obras ADD COLUMN IF NOT EXISTS fecha_fin_manual date;               -- fin por contrato: manda sobre el calculado
ALTER TABLE obras ADD COLUMN IF NOT EXISTS avance_manual numeric(5,1);
ALTER TABLE obras DROP CONSTRAINT IF EXISTS obras_avance_manual_check;
ALTER TABLE obras ADD CONSTRAINT obras_avance_manual_check CHECK (avance_manual IS NULL OR avance_manual BETWEEN 0 AND 100);
ALTER TABLE obras ADD COLUMN IF NOT EXISTS parada_desde date;
ALTER TABLE obras ADD COLUMN IF NOT EXISTS parada_motivo text;
ALTER TABLE obras ADD COLUMN IF NOT EXISTS dias_parada int NOT NULL DEFAULT 0;  -- laborables acumulados de paradas ya reanudadas
ALTER TABLE obras ADD COLUMN IF NOT EXISTS parada_estado_previo text;            -- en qué estaba al pararla: al reanudar vuelve ahí

-- Presupuesto de la obra por líneas (0 = original, n = extensión n) y versiones (mod n). Manda la versión más alta.
CREATE TABLE IF NOT EXISTS obra_presupuestos (
  id          bigserial PRIMARY KEY,
  obra_id     bigint NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  linea       int NOT NULL DEFAULT 0 CHECK (linea >= 0),
  version     int NOT NULL DEFAULT 0 CHECK (version >= 0),
  importe     numeric(12,2) NOT NULL DEFAULT 0,
  jornadas    numeric(8,1) NOT NULL DEFAULT 0,     -- mano de obra presupuestada: operario × día
  material    numeric(12,2) NOT NULL DEFAULT 0,
  motivo      text,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (obra_id, linea, version)
);

-- Parte de personal: qué operarios fueron a qué obra cada día (lo pica secretaría o el encargado)
CREATE TABLE IF NOT EXISTS partes (
  id           bigserial PRIMARY KEY,
  obra_id      bigint NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  fecha        date NOT NULL,
  operario_id  bigint NOT NULL REFERENCES operarios(id),
  categoria    text NOT NULL DEFAULT 'oficial' CHECK (categoria IN ('oficial','peon','encargado')),
  jornadas     numeric(3,1) NOT NULL DEFAULT 1 CHECK (jornadas > 0 AND jornadas <= 1.5),
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (obra_id, fecha, operario_id)
);
CREATE INDEX IF NOT EXISTS partes_fecha_idx ON partes (fecha DESC);

CREATE TABLE IF NOT EXISTS costes (
  id           bigserial PRIMARY KEY,
  tipo         text NOT NULL CHECK (tipo IN ('directo','indirecto')),
  categoria    text NOT NULL DEFAULT 'otros' CHECK (categoria IN ('material','gasolina','mano_obra','subcontrata','alquiler',
                 'nomina_estructura','seguro','prevencion','oficina','vehiculo','herramientas','otros')),
  obra_id      bigint REFERENCES obras(id) ON DELETE SET NULL,
  concepto     text NOT NULL,
  proveedor    text,
  importe      numeric(12,2) NOT NULL,
  fecha        date NOT NULL DEFAULT current_date,
  periodicidad text NOT NULL DEFAULT 'puntual' CHECK (periodicidad IN ('puntual','mensual','anual')),
  origen       text NOT NULL DEFAULT 'manual' CHECK (origen IN ('manual','excel','pdf','foto','gmail','atlas','almacen')),
  documento    text,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS costes_obra_idx ON costes (obra_id);
CREATE INDEX IF NOT EXISTS costes_fecha_idx ON costes (fecha DESC);

CREATE TABLE IF NOT EXISTS articulos (
  id              bigserial PRIMARY KEY,
  nombre          text NOT NULL,
  unidad          text NOT NULL DEFAULT 'ud',
  stock           numeric(12,2) NOT NULL DEFAULT 0,
  coste_unitario  numeric(10,2) NOT NULL DEFAULT 0,
  minimo          numeric(12,2) NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS articulos_nombre_uq ON articulos (lower(nombre));

CREATE TABLE IF NOT EXISTS movimientos (
  id              bigserial PRIMARY KEY,
  articulo_id     bigint NOT NULL REFERENCES articulos(id) ON DELETE CASCADE,
  tipo            text NOT NULL CHECK (tipo IN ('entrada','salida')),
  cantidad        numeric(12,2) NOT NULL CHECK (cantidad > 0),
  obra_id         bigint REFERENCES obras(id) ON DELETE SET NULL,
  coste_unitario  numeric(10,2),
  fecha           date NOT NULL DEFAULT current_date,
  origen          text NOT NULL DEFAULT 'manual',
  nota            text,
  created_by      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS certificaciones (
  id           bigserial PRIMARY KEY,
  obra_id      bigint NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
  numero       int NOT NULL,
  tipo         text NOT NULL DEFAULT 'parcial' CHECK (tipo IN ('parcial','final')),
  fecha        date NOT NULL DEFAULT current_date,
  importe      numeric(12,2) NOT NULL CHECK (importe >= 0),
  estado       text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','enviada','conforme','facturada')),
  notas        text,
  conforme_por text,
  conforme_at  timestamptz,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (obra_id, numero)
);

-- v1.9 · Agenda del equipo (cada persona la suya; Dirección y secretaría ven y rellenan las de todos)
CREATE TABLE IF NOT EXISTS agenda (
  id             bigserial PRIMARY KEY,
  titulo         text NOT NULL,
  tipo           text NOT NULL DEFAULT 'cita' CHECK (tipo IN ('visita','reunion','obra','llamada','cita','personal')),
  inicio         timestamptz NOT NULL,
  fin            timestamptz NOT NULL,
  todo_el_dia    boolean NOT NULL DEFAULT false,
  usuario_email  text NOT NULL,              -- de quién es la cita
  lugar          text,
  notas          text,
  cliente_id     bigint REFERENCES clientes(id) ON DELETE SET NULL,
  oportunidad_id bigint REFERENCES oportunidades(id) ON DELETE SET NULL,
  obra_id        bigint REFERENCES obras(id) ON DELETE SET NULL,
  estado         text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa','hecha','cancelada')),
  origen         text NOT NULL DEFAULT 'plataforma' CHECK (origen IN ('plataforma','whatsapp')),
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (fin >= inicio)
);
CREATE INDEX IF NOT EXISTS agenda_inicio_idx ON agenda (inicio);
CREATE INDEX IF NOT EXISTS agenda_usuario_idx ON agenda (usuario_email, inicio);

-- v1.9 · Tareas por obra (el listado que se llevaba en Excel: «llevar dos borriquetas», «avisar al pintor»…). obra NULL = oficina
CREATE TABLE IF NOT EXISTS obra_tareas (
  id           bigserial PRIMARY KEY,
  obra_id      bigint REFERENCES obras(id) ON DELETE CASCADE,
  texto        text NOT NULL,
  estado       text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','hecha')),
  fecha_limite date,
  asignado     text,
  origen       text NOT NULL DEFAULT 'plataforma' CHECK (origen IN ('plataforma','whatsapp')),
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  hecha_at     timestamptz,
  hecha_por    text
);
CREATE INDEX IF NOT EXISTS obra_tareas_obra_idx ON obra_tareas (obra_id, estado);

-- ---------------------------------------------------------------------
-- v1.10 · Vehículos de la empresa (notas de voz del 13 dic · docs/NOTAS_VOZ_2026-12-13.md)
--     Ficha de cada vehículo, avisos de mantenimiento (aceite, filtros… por km o por tiempo), ITV, seguro,
--     impuesto y contrato, y las facturas de taller para ver el coste del mecánico de cada año.
-- ---------------------------------------------------------------------
INSERT INTO r4_config (clave, valor, descripcion) VALUES
  ('vehiculos_aviso_km',   '1000', 'Vehículos: con cuántos km de antelación avisa un mantenimiento'),
  ('vehiculos_aviso_dias', '30',   'Vehículos: con cuántos días de antelación avisan la ITV, el seguro y los mantenimientos por fecha'),
  ('vehiculos_aviso_wa',   'true', 'true/false · si los avisos de vehículos se envían cada mañana al WhatsApp de Dirección (flujo «R4 · Avisos diarios»)')
ON CONFLICT (clave) DO NOTHING;

CREATE TABLE IF NOT EXISTS vehiculos (
  id             bigserial PRIMARY KEY,
  matricula      text NOT NULL,              -- normalizada: mayúsculas, sin espacios ni guiones
  alias          text,                       -- cómo lo llaman en R4: «la furgoneta grande»
  marca          text,
  modelo         text,
  tipo           text NOT NULL DEFAULT 'furgoneta' CHECK (tipo IN ('furgoneta','turismo','camion','todoterreno','remolque','maquinaria','otro')),
  combustible    text NOT NULL DEFAULT 'diesel' CHECK (combustible IN ('diesel','gasolina','electrico','hibrido','glp','otro')),
  anio           int CHECK (anio BETWEEN 1950 AND 2100),
  bastidor       text,
  conductor      text,                       -- quién lo lleva habitualmente
  km             int NOT NULL DEFAULT 0 CHECK (km >= 0),
  km_fecha       date,
  estado         text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo','taller','baja')),
  tenencia       text NOT NULL DEFAULT 'propio' CHECK (tenencia IN ('propio','renting','leasing','alquiler')),
  fecha_alta     date,
  itv_vence      date,
  seguro_cia     text,
  seguro_poliza  text,
  seguro_tel     text,                       -- asistencia en carretera
  seguro_vence   date,
  impuesto_vence date,
  contrato_vence date,                       -- fin del renting, leasing o alquiler
  notas          text,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS vehiculos_matricula_uq ON vehiculos (matricula);

-- Avisos de mantenimiento: cada cuántos km y/o meses toca, y cuándo se hizo por última vez
CREATE TABLE IF NOT EXISTS vehiculo_planes (
  id           bigserial PRIMARY KEY,
  vehiculo_id  bigint NOT NULL REFERENCES vehiculos(id) ON DELETE CASCADE,
  tipo         text NOT NULL DEFAULT 'otro' CHECK (tipo IN ('aceite','filtro_aire','filtro_combustible','filtro_habitaculo','neumaticos','frenos',
                 'distribucion','bateria','liquidos','revision','tacografo','extintor','otro')),
  nombre       text NOT NULL,
  cada_km      int CHECK (cada_km > 0),
  cada_meses   int CHECK (cada_meses > 0),
  ultimo_km    int CHECK (ultimo_km >= 0),
  ultima_fecha date,
  activo       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (cada_km IS NOT NULL OR cada_meses IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS vehiculo_planes_veh_idx ON vehiculo_planes (vehiculo_id);

-- Facturas y gastos de cada vehículo (taller, neumáticos, ITV, seguro, impuesto, combustible…). «base» va sin IVA
CREATE TABLE IF NOT EXISTS vehiculo_gastos (
  id           bigserial PRIMARY KEY,
  vehiculo_id  bigint NOT NULL REFERENCES vehiculos(id) ON DELETE CASCADE,
  fecha        date NOT NULL DEFAULT current_date,
  tipo         text NOT NULL DEFAULT 'taller' CHECK (tipo IN ('taller','neumaticos','itv','seguro','impuesto','combustible','multa','otros')),
  proveedor    text,
  factura      text,
  concepto     text NOT NULL,
  base         numeric(10,2) NOT NULL CHECK (base >= 0),
  iva_pct      numeric(5,2) NOT NULL DEFAULT 21 CHECK (iva_pct BETWEEN 0 AND 30),
  total        numeric(10,2) NOT NULL,
  km           int CHECK (km >= 0),
  trabajos     jsonb NOT NULL DEFAULT '[]'::jsonb,   -- qué mantenimientos se hicieron en esta visita (nombres)
  coste_id     bigint REFERENCES costes(id) ON DELETE SET NULL,   -- su apunte en costes indirectos, si se pidió
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vehiculo_gastos_veh_idx ON vehiculo_gastos (vehiculo_id, fecha DESC);

CREATE OR REPLACE FUNCTION r4_matricula(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT upper(regexp_replace(coalesce(t, ''), '[^A-Za-z0-9]', '', 'g'))
$fn$;
-- 1234ABC → 1234 ABC (solo para enseñarla)
CREATE OR REPLACE FUNCTION r4_matricula_txt(m text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN m ~ '^[0-9]{4}[A-Z]{3}$' THEN left(m, 4) || ' ' || right(m, 3) ELSE m END
$fn$;

-- Todos los avisos de la flota: mantenimientos (por km o por tiempo) y documentos con fecha (ITV, seguro, impuesto, contrato)
--   estado: vencido · proximo (dentro del margen de aviso) · al_dia · sin_dato (falta el último cambio o la fecha)
CREATE OR REPLACE FUNCTION r4_vehiculos_avisos() RETURNS TABLE (vehiculo_id bigint, clase text, ref text, nombre text, estado text,
  toca_km int, toca_fecha date, faltan_km int, faltan_dias int) LANGUAGE sql STABLE AS $fn$
  WITH cfg AS (SELECT coalesce(r4_cfg_num('vehiculos_aviso_km'), 1000)::int AS akm, coalesce(r4_cfg_num('vehiculos_aviso_dias'), 30)::int AS adias,
                      (now() AT TIME ZONE 'Europe/Madrid')::date AS hoy),
  todo AS (
    SELECT v.id AS vid, 'plan'::text AS clase, p.id::text AS ref, p.nombre, v.km,
           p.ultimo_km + p.cada_km AS toca_km, (p.ultima_fecha + make_interval(months => p.cada_meses))::date AS toca_fecha
      FROM vehiculo_planes p JOIN vehiculos v ON v.id = p.vehiculo_id
     WHERE p.activo AND v.estado <> 'baja'
    UNION ALL
    SELECT v.id, 'doc', d.ref, d.nombre, v.km, NULL::int, d.fecha
      FROM vehiculos v CROSS JOIN LATERAL (VALUES
             ('itv', 'ITV', v.itv_vence), ('seguro', 'Seguro', v.seguro_vence), ('impuesto', 'Impuesto de circulación', v.impuesto_vence),
             ('contrato', CASE v.tenencia WHEN 'propio' THEN 'Fin de contrato' ELSE 'Fin del ' || v.tenencia END, v.contrato_vence)) d(ref, nombre, fecha)
     WHERE v.estado <> 'baja' AND (d.fecha IS NOT NULL OR (d.ref IN ('itv', 'seguro') AND v.tipo <> 'maquinaria')))
  SELECT t.vid, t.clase, t.ref, t.nombre,
         CASE WHEN t.toca_km IS NULL AND t.toca_fecha IS NULL THEN 'sin_dato'
              WHEN t.toca_km - t.km <= 0 OR t.toca_fecha - cfg.hoy < 0 THEN 'vencido'
              WHEN t.toca_km - t.km <= cfg.akm OR t.toca_fecha - cfg.hoy <= cfg.adias THEN 'proximo'
              ELSE 'al_dia' END,
         t.toca_km, t.toca_fecha, t.toca_km - t.km, t.toca_fecha - cfg.hoy
    FROM todo t, cfg
$fn$;

-- Lectura de cuentakilómetros creíble: no baja y no salta de golpe (un cero de más). NULL = vale; si no, el motivo.
CREATE OR REPLACE FUNCTION r4_km_guarda(antes int, ahora int) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN ahora < antes THEN 'ya hay ' || replace(to_char(antes, 'FM999,999,990'), ',', '.') || ' km apuntados y un cuentakilómetros no baja: revisa la cifra'
              WHEN antes > 0 AND ahora - antes > 150000 THEN 'son ' || replace(to_char(ahora - antes, 'FM999,999,990'), ',', '.') || ' km más que la última lectura ('
                   || replace(to_char(antes, 'FM999,999,990'), ',', '.') || '): revisa la cifra'
              WHEN antes = 0 AND ahora > 1500000 THEN 'revisa los kilómetros' END
$fn$;
-- Texto que va dentro de un WhatsApp: sin los signos que WhatsApp toma por formato (negrita, cursiva, tachado, código)
CREATE OR REPLACE FUNCTION r4_wa_txt(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT nullif(trim(regexp_replace(coalesce(t, ''), '[*_~`]', '', 'g')), '')
$fn$;
CREATE OR REPLACE FUNCTION r4_miles(n int) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT replace(to_char(n, 'FM999,999,990'), ',', '.')
$fn$;

-- El aviso en una frase (WhatsApp y avisos diarios): «ITV: vencida hace 3 días», «Aceite y filtro de aceite: faltan 400 km»
CREATE OR REPLACE FUNCTION r4_vehiculo_aviso_txt(nombre text, estado text, faltan_km int, faltan_dias int, toca_fecha date) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT nombre || ': ' || CASE
    WHEN estado = 'sin_dato' THEN 'sin fecha apuntada'
    WHEN faltan_km IS NOT NULL AND faltan_km <= 0 THEN 'pasado por ' || r4_miles(-faltan_km) || ' km'
    WHEN faltan_dias IS NOT NULL AND faltan_dias < 0 THEN 'venció hace ' || -faltan_dias || CASE WHEN faltan_dias = -1 THEN ' día' ELSE ' días' END
    ELSE concat_ws(' · ',
      CASE WHEN faltan_km IS NOT NULL THEN 'faltan ' || r4_miles(faltan_km) || ' km' END,
      CASE WHEN faltan_dias = 0 THEN 'vence hoy' WHEN faltan_dias IS NOT NULL THEN 'el ' || to_char(toca_fecha, 'DD/MM/YYYY') || ' (' || faltan_dias || CASE WHEN faltan_dias = 1 THEN ' día)' ELSE ' días)' END END)
    END
$fn$;

-- Lo que ve la plataforma: cada vehículo con sus avisos calculados y, para quien lleva las facturas, sus gastos
CREATE OR REPLACE FUNCTION r4_vehiculos_json(con_gastos boolean) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  WITH av AS (SELECT * FROM r4_vehiculos_avisos())
  SELECT coalesce(jsonb_agg(to_jsonb(v) - 'created_by' - 'created_at'
      || jsonb_build_object(
        'planes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'tipo', p.tipo, 'nombre', p.nombre, 'cada_km', p.cada_km, 'cada_meses', p.cada_meses,
                     'ultimo_km', p.ultimo_km, 'ultima_fecha', p.ultima_fecha, 'activo', p.activo, 'estado', coalesce(a.estado, 'inactivo'),
                     'toca_km', a.toca_km, 'toca_fecha', a.toca_fecha, 'faltan_km', a.faltan_km, 'faltan_dias', a.faltan_dias) ORDER BY p.activo DESC, p.id), '[]'::jsonb)
                     FROM vehiculo_planes p LEFT JOIN av a ON a.clase = 'plan' AND a.ref = p.id::text WHERE p.vehiculo_id = v.id),
        'docs', (SELECT coalesce(jsonb_agg(jsonb_build_object('ref', a.ref, 'nombre', a.nombre, 'estado', a.estado, 'toca_fecha', a.toca_fecha,
                     'faltan_dias', a.faltan_dias) ORDER BY array_position(ARRAY['itv','seguro','impuesto','contrato'], a.ref)), '[]'::jsonb)
                     FROM av a WHERE a.clase = 'doc' AND a.vehiculo_id = v.id),
        'vencidos', (SELECT count(*) FROM av a WHERE a.vehiculo_id = v.id AND a.estado = 'vencido'),
        'proximos', (SELECT count(*) FROM av a WHERE a.vehiculo_id = v.id AND a.estado = 'proximo'),
        'sin_dato', (SELECT count(*) FROM av a WHERE a.vehiculo_id = v.id AND a.estado = 'sin_dato'))
      || CASE WHEN con_gastos THEN jsonb_build_object('gastos', (
           SELECT coalesce(jsonb_agg(to_jsonb(g) - 'created_at' - 'vehiculo_id' ORDER BY g.fecha DESC, g.id DESC), '[]'::jsonb)
             FROM (SELECT * FROM vehiculo_gastos x WHERE x.vehiculo_id = v.id ORDER BY x.fecha DESC, x.id DESC LIMIT 400) g)) ELSE '{}'::jsonb END
      ORDER BY (v.estado = 'baja'), v.id), '[]'::jsonb)
    FROM vehiculos v
$fn$;

-- Catálogo de partidas estándar (precio NULL = pendiente de que R4 lo fije)
CREATE TABLE IF NOT EXISTS partidas (
  id            bigserial PRIMARY KEY,
  codigo        text NOT NULL,
  descripcion   text NOT NULL,
  unidad        text NOT NULL DEFAULT 'ud',
  precio        numeric(10,2),
  material_pct  numeric(5,2) NOT NULL DEFAULT 40 CHECK (material_pct BETWEEN 0 AND 100),
  jornadas_ud   numeric(8,3) NOT NULL DEFAULT 0 CHECK (jornadas_ud >= 0),
  familia       text,
  activo        boolean NOT NULL DEFAULT true,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- v1.6 · Base de partidas con tres fuentes:
--   r4       → las 50-60 partidas redactadas por R4 (precio propio)
--   libro    → libro de precios de la construcción, una edición por año (se importa cada año)
--   proyecto → partidas del arquitecto / aparejador / ingeniero de una obra, para un cliente concreto
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS fuente text NOT NULL DEFAULT 'r4';
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS fuente_ref text;
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS anio int;
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS cliente_id bigint REFERENCES clientes(id) ON DELETE SET NULL;
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS descripcion_larga text;
DO $do$ BEGIN
  ALTER TABLE partidas ADD CONSTRAINT partidas_fuente_chk CHECK (fuente IN ('r4','libro','proyecto'));
EXCEPTION WHEN duplicate_object THEN NULL; END $do$;
-- Clave: libro → (año, código), el nombre de la edición no cuenta; proyecto → (nº de presupuesto, código); r4 → código
DROP INDEX IF EXISTS partidas_codigo_uq;
DROP INDEX IF EXISTS partidas_fuente_codigo_uq;
CREATE UNIQUE INDEX IF NOT EXISTS partidas_fuente_clave_uq ON partidas (fuente, coalesce(anio, 0), lower(CASE WHEN fuente = 'proyecto' THEN coalesce(fuente_ref, '') ELSE '' END), lower(codigo));
CREATE INDEX IF NOT EXISTS partidas_fuente_idx ON partidas (fuente, anio, cliente_id);
-- v1.7 · Libro de precios del COAATMCA (nota de voz del 30 nov): capítulo/subcapítulo y precio descompuesto.
-- En el presupuesto sale el precio directo; el desglose (mano de obra, materiales, maquinaria, medios auxiliares) se consulta.
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS capitulo text;            -- «DEMOLICIONES»; familia = subcapítulo («Cubiertas»)
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS precio_mo numeric(12,2);
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS precio_mat numeric(12,2);
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS precio_maq numeric(12,2);
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS precio_aux numeric(12,2);
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS horas_mo numeric(10,4);   -- horas de mano de obra por unidad (→ jornadas_ud = horas / 8)
ALTER TABLE partidas ADD COLUMN IF NOT EXISTS descompuesto jsonb;       -- [{c, r, u, d, p, i, t}] t: mo | mat | maq | aux
CREATE INDEX IF NOT EXISTS partidas_capitulo_idx ON partidas (fuente, anio, capitulo, familia);
INSERT INTO partidas (codigo, descripcion, unidad, familia) VALUES
  ('MV-01', 'Mecanoviga · refuerzo de vigueta (por metro de vigueta)', 'ml', 'Mecanoviga'),
  ('AP-01', 'Apuntalamiento provisional de forjado', 'm²', 'Auxiliares'),
  ('VC-01', 'Reparación de viga castellana', 'ml', 'Hormigón armado'),
  ('HA-01', 'Reparación de hormigón armado (saneado, pasivado y mortero)', 'm²', 'Hormigón armado'),
  ('PI-01', 'Encamisado de pilar', 'ud', 'Refuerzo estructural'),
  ('AC-01', 'Tratamiento anticarbonatación y protección de fachada', 'm²', 'Protección'),
  ('HU-01', 'Inyección contra humedad por capilaridad', 'ml', 'Trabajos auxiliares')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS presupuestos (
  id              bigserial PRIMARY KEY,
  codigo          text NOT NULL,
  titulo          text NOT NULL,
  cliente_id      bigint REFERENCES clientes(id) ON DELETE SET NULL,
  oportunidad_id  bigint REFERENCES oportunidades(id) ON DELETE SET NULL,
  ubicacion       text,
  ajuste_pct      numeric(6,2) NOT NULL DEFAULT 0 CHECK (ajuste_pct BETWEEN -50 AND 200),
  estado          text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','enviado','aceptado','rechazado')),
  obra_id         bigint REFERENCES obras(id) ON DELETE SET NULL,
  origen          text NOT NULL DEFAULT 'plataforma',
  notas           text,
  created_by      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS presupuestos_codigo_uq ON presupuestos (lower(codigo));
DO $do$ BEGIN   -- fecha del presupuesto; los anteriores a v1.6 toman su fecha de creación
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'presupuestos' AND column_name = 'fecha') THEN
    ALTER TABLE presupuestos ADD COLUMN fecha date;
    UPDATE presupuestos SET fecha = (created_at AT TIME ZONE 'Europe/Madrid')::date;
    ALTER TABLE presupuestos ALTER COLUMN fecha SET DEFAULT current_date, ALTER COLUMN fecha SET NOT NULL;
  END IF;
END $do$;
ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS cabecera text;          -- título del documento: «MEDICIONES Y PRESUPUESTO…»
ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS autor text;             -- arquitecto / aparejador / ingeniero de las mediciones
ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS gg_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (gg_pct BETWEEN 0 AND 50);
ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS bi_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (bi_pct BETWEEN 0 AND 50);
ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS iva_pct numeric(5,2) NOT NULL DEFAULT 21 CHECK (iva_pct BETWEEN 0 AND 30);
ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS validez_dias int NOT NULL DEFAULT 30 CHECK (validez_dias BETWEEN 1 AND 365);
ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS condiciones text;
-- v1.9 · ampliación (trabajo no previsto) de un presupuesto ya aceptado: R4-26085-A1, -A2… Al aceptarla suma una extensión a la obra
ALTER TABLE presupuestos ADD COLUMN IF NOT EXISTS ampliacion_de bigint REFERENCES presupuestos(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS presupuesto_lineas (
  id              bigserial PRIMARY KEY,
  presupuesto_id  bigint NOT NULL REFERENCES presupuestos(id) ON DELETE CASCADE,
  orden           int NOT NULL DEFAULT 0,
  partida_id      bigint REFERENCES partidas(id) ON DELETE SET NULL,
  descripcion     text NOT NULL,
  unidad          text NOT NULL DEFAULT 'ud',
  cantidad        numeric(16,6) NOT NULL DEFAULT 0,
  precio          numeric(10,2) NOT NULL DEFAULT 0 CHECK (precio >= 0),
  material_pct    numeric(5,2) NOT NULL DEFAULT 0 CHECK (material_pct BETWEEN 0 AND 100),
  jornadas_ud     numeric(8,3) NOT NULL DEFAULT 0 CHECK (jornadas_ud >= 0)
);
-- v1.6 · Capítulos y subcapítulos (1 · 1.2 …) con memoria; partidas con código, texto largo y mediciones
CREATE TABLE IF NOT EXISTS presupuesto_capitulos (
  id              bigserial PRIMARY KEY,
  presupuesto_id  bigint NOT NULL REFERENCES presupuestos(id) ON DELETE CASCADE,
  orden           int NOT NULL DEFAULT 0,
  numero          text NOT NULL,
  titulo          text NOT NULL DEFAULT '',
  memoria         text,
  faltas          text
);
CREATE INDEX IF NOT EXISTS presupuesto_capitulos_pres_idx ON presupuesto_capitulos (presupuesto_id, orden);
ALTER TABLE presupuesto_lineas DROP CONSTRAINT IF EXISTS presupuesto_lineas_cantidad_check;   -- reducciones: cantidades negativas
DO $do$ BEGIN   -- mediciones del arquitecto con 6 decimales (175,129763): el importe cuadra con su Excel
  IF (SELECT numeric_scale FROM information_schema.columns WHERE table_name = 'presupuesto_lineas' AND column_name = 'cantidad') <> 6 THEN
    ALTER TABLE presupuesto_lineas ALTER COLUMN cantidad TYPE numeric(16,6);
  END IF;
END $do$;
ALTER TABLE presupuesto_lineas ADD COLUMN IF NOT EXISTS capitulo_id bigint REFERENCES presupuesto_capitulos(id) ON DELETE CASCADE;
ALTER TABLE presupuesto_lineas ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE presupuesto_lineas ADD COLUMN IF NOT EXISTS descripcion_larga text;
ALTER TABLE presupuesto_lineas ADD COLUMN IF NOT EXISTS mediciones jsonb;     -- [{t, n, l, a, h, p, pct}]
CREATE INDEX IF NOT EXISTS presupuesto_lineas_pres_idx ON presupuesto_lineas (presupuesto_id, orden);
ALTER TABLE presupuesto_lineas ADD COLUMN IF NOT EXISTS desglose jsonb;   -- copia del desglose del libro: {precio, mo, mat, maq, aux, horas, codigo, fuente, comp}

INSERT INTO r4_config (clave, valor, descripcion) VALUES
  ('presupuesto_ultimo',      'R4-26083', 'Último número de presupuesto emitido fuera de la plataforma (serie R4-AANNN; AA = año, reinicia cada año)'),
  ('presupuesto_iva',         '21', 'IVA por defecto de los presupuestos (%)'),
  ('presupuesto_gg',          '9',  'Gastos generales por defecto (%) · se aplican al final del presupuesto'),
  ('presupuesto_bi',          '15', 'Beneficio industrial por defecto (%) · se aplica al final del presupuesto'),
  ('presupuesto_validez',     '30', 'Validez de la oferta (días)'),
  ('presupuesto_condiciones', 'Oferta válida durante el plazo indicado desde su fecha.
Las mediciones son estimadas: se certificará la obra realmente ejecutada a los precios de este presupuesto.
No incluye trabajos no descritos en las partidas, licencias ni tasas.
Forma de pago: según certificaciones de obra conformadas por el cliente.', 'Condiciones generales que se imprimen en el presupuesto'),
  ('empresa_nombre',    'R4 Rehabilitación de Estructuras', 'Razón social en el documento'),
  ('empresa_cif',       '', 'CIF en el documento'),
  ('empresa_direccion', 'Carrer Bellavista-C 14, Urb. Bellavista Arenal · 07600 Arenal (Mallorca)', 'Dirección en el documento'),
  ('empresa_telefonos', '655 915 236 · 971 29 07 86', 'Teléfonos en el documento'),
  ('empresa_email',     'proyectos@r4estructuras.com', 'Correo en el documento'),
  ('empresa_web',       'r4estructuras.com', 'Web en el documento'),
  ('solicitud_rechazo_texto', 'Buenos días, {nombre}:

Gracias por contactar con R4 Rehabilitación de Estructuras. Hemos revisado su solicitud («{titulo}») y, sintiéndolo mucho, en este momento no podemos atender esa obra.

Quedamos a su disposición para futuros trabajos.

Un saludo,
R4 Rehabilitación de Estructuras', 'Mensaje para el cliente cuando no se acepta una solicitud ({nombre} y {titulo} se sustituyen)')
ON CONFLICT (clave) DO NOTHING;

-- Instalaciones v1.6 con GG/BI a 0: pasan una sola vez a GG 9 % y BI 15 % (si Dirección no los había cambiado)
DO $do$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM r4_config WHERE clave = 'presupuesto_ggbi_v17') THEN
    UPDATE r4_config SET valor = '9' WHERE clave = 'presupuesto_gg' AND coalesce(valor, '') IN ('', '0');
    UPDATE r4_config SET valor = '15' WHERE clave = 'presupuesto_bi' AND coalesce(valor, '') IN ('', '0');
    INSERT INTO r4_config (clave, valor, descripcion) VALUES ('presupuesto_ggbi_v17', 'aplicado', 'GG 9 % y BI 15 % por defecto (nota de voz del 30 nov)');
  END IF;
END $do$;

-- Siguiente número de la serie R4-AANNN (R4-26084, …; en 2027 empieza en R4-27001)
CREATE OR REPLACE FUNCTION r4_siguiente_serie() RETURNS text LANGUAGE sql STABLE AS $fn$
  WITH a AS (SELECT to_char(now() AT TIME ZONE 'Europe/Madrid', 'YY') AS yy)
  SELECT 'R4-' || a.yy || lpad(n::text, greatest(3, length(n::text)), '0')
    FROM a, LATERAL (SELECT greatest(
      coalesce((SELECT max(substring(codigo FROM '^R4-' || a.yy || '([0-9]{3,4})$')::int) FROM presupuestos), 0),
      coalesce((SELECT substring(valor FROM '^R4-' || a.yy || '([0-9]{3,4})$')::int FROM r4_config WHERE clave = 'presupuesto_ultimo'), 0)) + 1 AS n) s
$fn$;

-- Totales de un presupuesto: importe con ajuste, material, mano de obra (€) y jornadas
CREATE OR REPLACE FUNCTION r4_presupuesto_totales(pid bigint) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  WITH l AS (
    SELECT coalesce(sum(round(cantidad * precio, 2)), 0) AS pem, coalesce(sum(cantidad * precio * material_pct / 100), 0) AS mat,
           coalesce(sum(cantidad * jornadas_ud), 0) AS jor, count(*) FILTER (WHERE precio = 0 AND cantidad <> 0) AS sp, count(*) AS n
      FROM presupuesto_lineas WHERE presupuesto_id = pid),
  b AS (SELECT p.ajuste_pct, p.gg_pct, p.bi_pct, p.iva_pct, l.*, round(l.pem * (1 + p.ajuste_pct / 100), 2) AS obra
          FROM presupuestos p CROSS JOIN l WHERE p.id = pid),
  c AS (SELECT b.*, round(b.obra * b.gg_pct / 100, 2) AS gg, round(b.obra * b.bi_pct / 100, 2) AS bi FROM b),
  d AS (SELECT c.*, c.obra + c.gg + c.bi AS base FROM c)
  SELECT jsonb_build_object(
    'pem', round(pem, 2), 'subtotal', round(pem, 2), 'ajuste', obra - round(pem, 2), 'gg', gg, 'bi', bi,
    'base', base, 'total', base, 'iva', round(base * iva_pct / 100, 2), 'total_con_iva', base + round(base * iva_pct / 100, 2),
    'material', round(mat * (1 + ajuste_pct / 100), 2), 'jornadas', round(jor, 1), 'sin_precio', sp, 'partidas', n)
  FROM d
$fn$;

-- Presupuesto completo (capítulos, partidas y mediciones) + datos de empresa para el documento.
-- interno = false (portal del cliente): sin notas, sin «faltas», sin % de material ni jornadas.
CREATE OR REPLACE FUNCTION r4_presupuesto_json(pid bigint, interno boolean DEFAULT true) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  SELECT (to_jsonb(p) - CASE WHEN interno THEN ARRAY[]::text[] ELSE ARRAY['notas','created_by','origen','oportunidad_id'] END)
    || jsonb_build_object(
      'cliente_nombre', c.nombre, 'cliente_empresa', coalesce(g.nombre, c.empresa), 'cliente_email', c.email, 'cliente_telefono', c.telefono,
      'ampliacion_de_codigo', (SELECT x.codigo FROM presupuestos x WHERE x.id = p.ampliacion_de),
      'totales', CASE WHEN interno THEN r4_presupuesto_totales(p.id) ELSE r4_presupuesto_totales(p.id) - 'material' - 'jornadas' END,
      'capitulos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'numero', k.numero, 'titulo', k.titulo, 'memoria', k.memoria,
                        'faltas', CASE WHEN interno THEN k.faltas END,
                        'lineas', (SELECT coalesce(jsonb_agg(to_jsonb(l) - 'presupuesto_id' - 'capitulo_id'
                                     - CASE WHEN interno THEN ARRAY[]::text[] ELSE ARRAY['material_pct','jornadas_ud','partida_id','desglose'] END ORDER BY l.orden, l.id), '[]'::jsonb)
                                     FROM presupuesto_lineas l WHERE l.capitulo_id = k.id)) ORDER BY k.orden, k.id), '[]'::jsonb)
                      FROM presupuesto_capitulos k WHERE k.presupuesto_id = p.id),
      'sueltas', (SELECT coalesce(jsonb_agg(to_jsonb(l) - 'presupuesto_id'
                    - CASE WHEN interno THEN ARRAY[]::text[] ELSE ARRAY['material_pct','jornadas_ud','partida_id','desglose'] END ORDER BY l.orden, l.id), '[]'::jsonb)
                    FROM presupuesto_lineas l WHERE l.presupuesto_id = p.id AND l.capitulo_id IS NULL),
      'empresa', (SELECT coalesce(jsonb_object_agg(replace(clave, 'empresa_', ''), valor), '{}'::jsonb) FROM r4_config WHERE clave LIKE 'empresa\_%'))
  FROM presupuestos p LEFT JOIN clientes c ON c.id = p.cliente_id LEFT JOIN organizaciones g ON g.id = c.organizacion_id
  WHERE p.id = pid
$fn$;

-- Obras con presupuesto vigente, avance, fecha de fin, control semanal y (si procede) costes y margen
CREATE OR REPLACE FUNCTION r4_obras_json(ver_costes boolean, solo_cliente bigint DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  WITH vig AS (
    SELECT DISTINCT ON (obra_id, linea) obra_id, linea, version, importe, jornadas, material, motivo
      FROM obra_presupuestos ORDER BY obra_id, linea, version DESC),
  tot AS (
    SELECT obra_id, sum(importe) AS importe, sum(jornadas) AS jornadas, sum(material) AS material,
           jsonb_agg(jsonb_build_object('linea', linea, 'version', version, 'importe', importe, 'jornadas', jornadas,
                     'material', material, 'motivo', motivo) ORDER BY linea) AS lineas
      FROM vig GROUP BY obra_id),
  par AS (
    SELECT p.obra_id, sum(p.jornadas) AS jornadas, max(p.fecha) AS ultimo,
           sum(p.jornadas * r4_coste_jornada(o.coste_mensual, p.categoria)) AS coste_mo
      FROM partes p JOIN operarios o ON o.id = p.operario_id GROUP BY p.obra_id),
  cos AS (
    SELECT obra_id, sum(importe) AS total,
           sum(importe) FILTER (WHERE categoria = 'material') AS material,
           sum(importe) FILTER (WHERE categoria = 'gasolina') AS gasolina,
           sum(importe) FILTER (WHERE categoria = 'subcontrata') AS subcontrata
      FROM costes WHERE tipo = 'directo' AND obra_id IS NOT NULL GROUP BY obra_id),
  cer AS (
    SELECT obra_id,
           sum(importe) FILTER (WHERE estado IN ('conforme','facturada')) AS certificado,
           jsonb_agg(jsonb_build_object('id', id, 'numero', numero, 'tipo', tipo, 'fecha', fecha, 'importe', importe,
                     'estado', estado, 'notas', notas, 'conforme_por', conforme_por, 'conforme_at', conforme_at) ORDER BY numero) AS lista
      FROM certificaciones GROUP BY obra_id),
  tar AS (SELECT obra_id, count(*) AS pendientes FROM obra_tareas WHERE estado = 'pendiente' AND obra_id IS NOT NULL GROUP BY obra_id),
  base AS (
    SELECT o.*, c.nombre AS cliente_nombre, coalesce(g.nombre, c.empresa) AS cliente_empresa,
           coalesce(t.importe, 0) AS importe, coalesce(t.jornadas, 0) AS jornadas_presupuesto, coalesce(t.material, 0) AS material_presupuesto,
           coalesce(t.lineas, '[]'::jsonb) AS lineas,
           coalesce(pa.jornadas, 0) AS jornadas_registradas, pa.ultimo AS ultimo_parte, coalesce(pa.coste_mo, 0) AS coste_mo,
           coalesce(co.total, 0) - coalesce(co.subcontrata, 0) AS coste_otros, coalesce(co.material, 0) AS coste_material, coalesce(co.gasolina, 0) AS coste_gasolina,
           coalesce(co.subcontrata, 0) AS sub_facturado,
           -- lo que cuesta la subcontrata: lo pactado o, si ya ha facturado más, lo facturado
           CASE WHEN o.ejecucion = 'propia' THEN coalesce(co.subcontrata, 0)
                ELSE greatest(coalesce(o.subcontrata_importe, 0), coalesce(co.subcontrata, 0)) END AS coste_sub,
           coalesce(ce.certificado, 0) AS certificado, coalesce(ce.lista, '[]'::jsonb) AS certificaciones,
           greatest(1, o.oficiales + o.peones) AS cuadrilla, coalesce(ta.pendientes, 0) AS tareas_pendientes,
           -- laborables que suma el plazo por las paradas (las ya reanudadas + la que esté en marcha)
           o.dias_parada + CASE WHEN o.estado = 'parada' THEN r4_dias_lab(o.parada_desde, current_date) ELSE 0 END AS dias_extra
      FROM obras o
      LEFT JOIN clientes c ON c.id = o.cliente_id
      LEFT JOIN organizaciones g ON g.id = c.organizacion_id
      LEFT JOIN tot t ON t.obra_id = o.id
      LEFT JOIN par pa ON pa.obra_id = o.id
      LEFT JOIN cos co ON co.obra_id = o.id
      LEFT JOIN cer ce ON ce.obra_id = o.id
      LEFT JOIN tar ta ON ta.obra_id = o.id
     WHERE solo_cliente IS NULL OR o.cliente_id = solo_cliente),
  calc AS (
    SELECT b.*, r4_laborables(b.fecha_inicio, ceil(b.jornadas_presupuesto / b.cuadrilla) + b.dias_extra) AS fin_calculado,
           CASE WHEN b.avance_manual IS NOT NULL THEN b.avance_manual
                WHEN b.ejecucion = 'subcontrata' THEN CASE WHEN coalesce(b.subcontrata_importe, 0) > 0
                     THEN least(100, round(b.sub_facturado * 100 / b.subcontrata_importe, 1)) ELSE 0 END
                WHEN b.jornadas_presupuesto > 0 THEN round(b.jornadas_registradas * 100 / b.jornadas_presupuesto, 1) ELSE 0 END AS avance
      FROM base b)
  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id', b.id, 'codigo', b.codigo, 'titulo', b.titulo, 'cliente_id', b.cliente_id, 'cliente_nombre', b.cliente_nombre,
      'cliente_empresa', b.cliente_empresa, 'ubicacion', b.ubicacion, 'estado', b.estado, 'fecha_inicio', b.fecha_inicio,
      'oficiales', b.oficiales, 'peones', b.peones, 'periodo_control', b.periodo_control,
      'presupuesto_url', b.presupuesto_url, 'presupuesto_id', b.presupuesto_id, 'notas', b.notas,
      'importe', b.importe, 'jornadas_presupuesto', b.jornadas_presupuesto, 'material_presupuesto', b.material_presupuesto,
      'lineas', b.lineas, 'jornadas_registradas', b.jornadas_registradas, 'ultimo_parte', b.ultimo_parte,
      'avance', b.avance,
      'dias_previstos', ceil(b.jornadas_presupuesto / b.cuadrilla) + b.dias_extra,
      'fecha_fin', coalesce(b.fecha_fin_manual, b.fin_calculado),
      -- una obra subcontratada entera no lleva partes de R4: no hay control de partes pendiente
      'control_pendiente', b.estado = 'en_curso' AND b.ejecucion <> 'subcontrata' AND (b.ultimo_parte IS NULL OR b.ultimo_parte <
                           current_date - CASE b.periodo_control WHEN 'diario' THEN 1 WHEN 'quincenal' THEN 14 ELSE 7 END),
      'certificado', b.certificado, 'certificaciones', b.certificaciones, 'created_at', b.created_at)
    || jsonb_build_object(
      'ejecucion', b.ejecucion, 'subcontrata', b.subcontrata, 'subcontrata_material', b.subcontrata_material,
      'fecha_fin_manual', b.fecha_fin_manual, 'fecha_fin_calculada', b.fin_calculado, 'avance_manual', b.avance_manual,
      'parada_desde', b.parada_desde, 'parada_motivo', b.parada_motivo, 'dias_parada', b.dias_extra,
      'tareas_pendientes', b.tareas_pendientes)
    || CASE WHEN ver_costes THEN jsonb_build_object(
      'coste_mo', round(b.coste_mo, 2), 'coste_material', b.coste_material, 'coste_gasolina', b.coste_gasolina,
      'subcontrata_importe', b.subcontrata_importe, 'subcontrata_facturado', b.sub_facturado, 'coste_subcontrata', b.coste_sub,
      'coste_directo', round(b.coste_mo + b.coste_sub + b.coste_otros, 2),
      'margen_directo', CASE WHEN b.importe > 0 THEN round((b.importe - b.coste_mo - b.coste_sub - b.coste_otros) * 100 / b.importe, 1) END)
      ELSE '{}'::jsonb END
    ORDER BY (b.estado IN ('terminada','facturada')), b.fecha_inicio NULLS LAST, b.id), '[]'::jsonb)
  FROM calc b
$fn$;

-- Indicadores de costes (últimos 12 meses): indirecto mensual, % sobre ventas, CI/CD, objetivo
CREATE OR REPLACE FUNCTION r4_kpis_costes() RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  -- Los costes mensuales/anuales son importes de referencia: cuenta el más reciente de cada concepto
  WITH fijos AS (
    SELECT DISTINCT ON (lower(trim(concepto)), periodicidad) importe, periodicidad
      FROM costes WHERE tipo = 'indirecto' AND periodicidad IN ('mensual','anual')
     ORDER BY lower(trim(concepto)), periodicidad, fecha DESC, id DESC),
  ci AS (
    SELECT (SELECT coalesce(sum(CASE periodicidad WHEN 'mensual' THEN importe ELSE importe / 12 END), 0) FROM fijos)
         + (SELECT coalesce(sum(importe), 0) FROM costes WHERE tipo = 'indirecto' AND periodicidad = 'puntual' AND fecha > current_date - 365) / 12 AS mes),
  cd AS (SELECT coalesce(sum(importe), 0) AS c12 FROM costes WHERE tipo = 'directo' AND fecha > current_date - 365),
  mo AS (SELECT coalesce(sum(p.jornadas * r4_coste_jornada(o.coste_mensual, p.categoria)), 0) AS m12
           FROM partes p JOIN operarios o ON o.id = p.operario_id WHERE p.fecha > current_date - 365),
  ve AS (SELECT coalesce(nullif(r4_cfg_num('ventas_anuales_ref'), 0),
                         (SELECT coalesce(sum(importe), 0) FROM certificaciones WHERE estado IN ('conforme','facturada') AND fecha > current_date - 365)) AS v12,
                CASE WHEN coalesce(r4_cfg_num('ventas_anuales_ref'), 0) > 0 THEN 'referencia' ELSE 'certificado_12m' END AS fuente)
  SELECT jsonb_build_object(
    'ci_mensual', round(ci.mes, 2), 'ci_anual', round(ci.mes * 12, 2),
    'cd_12m', round(cd.c12 + mo.m12, 2), 'mo_12m', round(mo.m12, 2), 'ventas_12m', ve.v12, 'ventas_fuente', ve.fuente,
    'pct_ci', CASE WHEN ve.v12 > 0 THEN round(ci.mes * 12 * 100 / ve.v12, 1) END,
    'ratio_ci_cd', CASE WHEN cd.c12 + mo.m12 > 0 THEN round(ci.mes * 12 / (cd.c12 + mo.m12), 2) END,
    'objetivo_beneficio', coalesce(r4_cfg_num('objetivo_beneficio'), 20),
    'umbral_ci', coalesce(r4_cfg_num('umbral_ci'), 15))
  FROM ci, cd, mo, ve
$fn$;

-- Datos de gestión que ve cada rol (se añaden al summary)
CREATE OR REPLACE FUNCTION r4_gestion_summary(rol text) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  SELECT jsonb_build_object(
    'permisos', r4_permisos(rol),
    'obras', CASE WHEN r4_puede(rol, 'ver_obras') THEN r4_obras_json(r4_puede(rol, 'costes')) ELSE '[]'::jsonb END,
    'operarios', CASE WHEN r4_puede(rol, 'ver_obras') THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre, 'categoria', categoria, 'telefono', telefono, 'activo', activo)
             || CASE WHEN r4_puede(rol, 'personal') THEN jsonb_build_object('coste_mensual', coste_mensual,
                  'coste_jornada', r4_coste_jornada(coste_mensual, categoria)) ELSE '{}'::jsonb END ORDER BY activo DESC, categoria, nombre), '[]'::jsonb)
        FROM operarios) ELSE '[]'::jsonb END,
    'partes', CASE WHEN r4_puede(rol, 'ver_obras') THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'obra_id', obra_id, 'fecha', fecha, 'operario_id', operario_id,
             'categoria', categoria, 'jornadas', jornadas) ORDER BY fecha DESC, id), '[]'::jsonb)
        FROM partes WHERE fecha > current_date - 42) ELSE '[]'::jsonb END,
    'costes', CASE WHEN r4_puede(rol, 'costes_obra') THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.fecha DESC, t.id DESC), '[]'::jsonb) FROM (
        SELECT id, tipo, categoria, obra_id, concepto, proveedor, importe, fecha, periodicidad, origen, documento, created_by
          FROM costes WHERE r4_puede(rol, 'costes') OR (tipo = 'directo' AND obra_id IS NOT NULL)
         ORDER BY fecha DESC, id DESC LIMIT 400) t) ELSE '[]'::jsonb END,
    'kpis_costes', CASE WHEN r4_puede(rol, 'costes') THEN r4_kpis_costes() END,
    'articulos', CASE WHEN r4_puede(rol, 'almacen') THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.nombre), '[]'::jsonb) FROM articulos a) ELSE '[]'::jsonb END,
    'movimientos', CASE WHEN r4_puede(rol, 'almacen') THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.fecha DESC, t.id DESC), '[]'::jsonb) FROM (
        SELECT m.id, m.articulo_id, a.nombre AS articulo, a.unidad, m.tipo, m.cantidad, m.obra_id, m.coste_unitario, m.fecha, m.origen, m.nota, m.created_by
          FROM movimientos m JOIN articulos a ON a.id = m.articulo_id ORDER BY m.fecha DESC, m.id DESC LIMIT 150) t) ELSE '[]'::jsonb END,
    'partidas', CASE WHEN r4_puede(rol, 'ver_presupuestos') THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(x) - 'descompuesto' ORDER BY x.familia, x.codigo), '[]'::jsonb) FROM partidas x WHERE x.fuente = 'r4') ELSE '[]'::jsonb END,   -- el descompuesto se pide con partidas_buscar (el summary no debe crecer)
    'partidas_fuentes', CASE WHEN r4_puede(rol, 'ver_presupuestos') THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.fuente, t.anio DESC NULLS LAST, t.fuente_ref), '[]'::jsonb) FROM (
        SELECT x.fuente, x.anio, x.fuente_ref, x.cliente_id, c.nombre AS cliente_nombre, count(*) AS partidas,
               count(*) FILTER (WHERE x.activo) AS activas, count(*) FILTER (WHERE x.precio IS NULL) AS sin_precio, max(x.updated_at) AS actualizado
          FROM partidas x LEFT JOIN clientes c ON c.id = x.cliente_id
         GROUP BY x.fuente, x.anio, x.fuente_ref, x.cliente_id, c.nombre) t) ELSE '[]'::jsonb END,
    'partidas_capitulos', CASE WHEN r4_puede(rol, 'ver_presupuestos') THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.anio DESC, t.orden), '[]'::jsonb) FROM (
        SELECT x.anio, x.capitulo, x.familia, count(*) AS partidas, min(x.id) AS orden
          FROM partidas x WHERE x.fuente = 'libro' AND x.activo AND x.capitulo IS NOT NULL
         GROUP BY x.anio, x.capitulo, x.familia) t) ELSE '[]'::jsonb END,
    'presupuestos', CASE WHEN r4_puede(rol, 'ver_presupuestos') THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.updated_at DESC), '[]'::jsonb) FROM (
        SELECT p.id, p.codigo, p.titulo, p.cliente_id, c.nombre AS cliente_nombre, p.oportunidad_id, p.ubicacion, p.ajuste_pct,
               p.estado, p.obra_id, p.origen, p.autor, p.fecha, p.created_by, p.created_at, p.updated_at, p.ampliacion_de, p.validez_dias,
               r4_presupuesto_totales(p.id) AS totales,
               (SELECT count(*) FROM presupuesto_capitulos k WHERE k.presupuesto_id = p.id) AS capitulos
          FROM presupuestos p LEFT JOIN clientes c ON c.id = p.cliente_id ORDER BY p.updated_at DESC LIMIT 200) t) ELSE '[]'::jsonb END,
    'serie_siguiente', CASE WHEN r4_puede(rol, 'presupuestos') THEN to_jsonb(r4_siguiente_serie()) END,
    -- v1.9 · agenda del equipo (30 días atrás, 120 adelante), personas con agenda y tareas de obra
    'agenda', CASE WHEN r4_puede(rol, 'ver_agenda') THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.inicio, t.id), '[]'::jsonb) FROM (
        SELECT a.id, a.titulo, a.tipo, a.inicio, a.fin, a.todo_el_dia, a.usuario_email, a.lugar, a.notas, a.cliente_id, a.oportunidad_id,
               a.obra_id, a.estado, a.origen, a.created_by,
               to_char(a.inicio AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS fecha, to_char(a.inicio AT TIME ZONE 'Europe/Madrid', 'HH24:MI') AS hora,
               to_char(a.fin AT TIME ZONE 'Europe/Madrid', 'HH24:MI') AS hora_fin,
               greatest(0, round(extract(epoch FROM a.fin - a.inicio) / 60))::int AS duracion_min,
               c.nombre AS cliente_nombre
          FROM agenda a LEFT JOIN clientes c ON c.id = a.cliente_id
         WHERE a.estado <> 'cancelada' AND a.inicio > now() - interval '30 days' AND a.inicio < now() + interval '120 days'
         ORDER BY a.inicio LIMIT 800) t) ELSE '[]'::jsonb END,
    'agenda_personas', CASE WHEN r4_puede(rol, 'ver_agenda') THEN (
      SELECT coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'nombre', coalesce(nullif(u.nombre, ''), u.email), 'rol', u.rol)
             ORDER BY (u.rol = 'direccion') DESC, u.nombre), '[]'::jsonb)
        FROM usuarios u WHERE u.estado = 'activo' AND u.rol IN ('direccion','tecnico','comercial','administracion','encargado')) ELSE '[]'::jsonb END,
    'tareas', CASE WHEN r4_puede(rol, 'ver_obras') AND rol <> 'colaborador' THEN (
      SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY (t.estado = 'hecha'), t.fecha_limite NULLS LAST, t.id), '[]'::jsonb) FROM (
        SELECT id, obra_id, texto, estado, fecha_limite, asignado, origen, created_by, created_at, hecha_at, hecha_por
          FROM obra_tareas WHERE estado = 'pendiente' OR hecha_at > now() - interval '30 days' ORDER BY id DESC LIMIT 600) t) ELSE '[]'::jsonb END,
    -- v1.10 · vehículos con sus avisos; las facturas solo para quien las lleva (Dirección y secretaría)
    'vehiculos', CASE WHEN r4_puede(rol, 'ver_vehiculos') THEN r4_vehiculos_json(r4_puede(rol, 'vehiculos')) ELSE '[]'::jsonb END)
$fn$;

-- Portal del cliente: solo SU obra, sus certificaciones y sus presupuestos (sin costes ni márgenes)
CREATE OR REPLACE FUNCTION r4_portal(cid bigint) RETURNS jsonb LANGUAGE sql STABLE AS $fn$
  SELECT jsonb_build_object(
    'cliente', (SELECT jsonb_build_object('id', c.id, 'nombre', c.nombre, 'empresa', coalesce(g.nombre, c.empresa))
                  FROM clientes c LEFT JOIN organizaciones g ON g.id = c.organizacion_id WHERE c.id = cid),
    'obras', (SELECT coalesce(jsonb_agg(jsonb_set(o - 'notas' - 'presupuesto_url' - 'lineas' - 'jornadas_registradas' - 'jornadas_presupuesto'
                                          - 'material_presupuesto' - 'control_pendiente' - 'ultimo_parte' - 'oficiales' - 'peones' - 'presupuesto_id'
                                          - 'ejecucion' - 'subcontrata' - 'subcontrata_material' - 'parada_motivo' - 'dias_parada' - 'avance_manual'
                                          - 'fecha_fin_manual' - 'fecha_fin_calculada' - 'tareas_pendientes',
                     '{certificaciones}', (SELECT coalesce(jsonb_agg(c - 'conforme_por'), '[]'::jsonb)
                                             FROM jsonb_array_elements(o->'certificaciones') c WHERE c->>'estado' <> 'borrador'))), '[]'::jsonb)
                FROM jsonb_array_elements(r4_obras_json(false, cid)) o),
    'presupuestos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'codigo', p.codigo, 'titulo', p.titulo, 'estado', p.estado,
                       'total', r4_presupuesto_totales(p.id)->'total', 'total_con_iva', r4_presupuesto_totales(p.id)->'total_con_iva',
                       'fecha', coalesce(p.fecha, p.updated_at::date)) ORDER BY p.updated_at DESC), '[]'::jsonb)
                       FROM presupuestos p WHERE p.cliente_id = cid AND p.estado IN ('enviado','aceptado')),
    'config', jsonb_build_object('plataforma_url', (SELECT valor FROM r4_config WHERE clave = 'plataforma_url')))
$fn$;

-- Operaciones de gestión. Devuelve NULL si la operación no es de gestión (la resuelve r4_api).
CREATE OR REPLACE FUNCTION r4_gestion(p jsonb, v_rol text, v_actor text) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  v_op   text := p->>'op';
  v_id   bigint := nullif(p->>'id', '')::bigint;
  v_obra bigint := nullif(p->>'obra_id', '')::bigint;
  v_quien text := coalesce(nullif(v_actor, ''), 'direccion');
  n      int;
  x      jsonb;
  o      obras%ROWTYPE;
  pr     presupuestos%ROWTYPE;
  pr2    presupuestos%ROWTYPE;
  ag     agenda%ROWTYPE;
  opo    oportunidades%ROWTYPE;
  v_due  text;
  v_ini  timestamptz;
  v_fin  timestamptz;
  v_todo boolean;
  v_nuevo text;
  ce     certificaciones%ROWTYPE;
  ar     articulos%ROWTYPE;
  tot    jsonb;
  ver    int;
  lin    int;
  caps   jsonb;
  cap    jsonb;
  ci     bigint;
  cap_id bigint;
  n_new  int;
  n_upd  int;
  q      text;
  ve     vehiculos%ROWTYPE;
  v_hoy  date := (now() AT TIME ZONE 'Europe/Madrid')::date;   -- el día en Mallorca (el servidor va en UTC)
  v_mat  text;
  v_km   int;
  v_fec  date;
  v_gid  bigint;
  v_cid  bigint;
  sin_permiso jsonb := jsonb_build_object('ok', false, 'forbidden', true, 'error', 'tu rol no permite esta operación');
BEGIN
  -- ---------- personal de obra ----------
  IF v_op = 'operario_set' THEN
    IF NOT r4_puede(v_rol, 'personal') THEN RETURN sin_permiso; END IF;
    IF v_id IS NULL THEN
      INSERT INTO operarios (nombre, categoria, coste_mensual, telefono)
      VALUES (left(trim(p->>'nombre'), 80), coalesce(nullif(p->>'categoria', ''), 'oficial'),
              nullif(p->>'coste_mensual', '')::numeric, nullif(left(p->>'telefono', 30), ''))
      RETURNING id INTO v_id;
    ELSE
      UPDATE operarios SET nombre = coalesce(nullif(left(trim(p->>'nombre'), 80), ''), nombre),
             categoria = coalesce(nullif(p->>'categoria', ''), categoria),
             coste_mensual = CASE WHEN p ? 'coste_mensual' THEN nullif(p->>'coste_mensual', '')::numeric ELSE coste_mensual END,
             telefono = CASE WHEN p ? 'telefono' THEN nullif(left(p->>'telefono', 30), '') ELSE telefono END,
             activo = coalesce((p->>'activo')::boolean, activo), updated_at = now()
       WHERE id = v_id;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'operario no encontrado'); END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  -- ---------- obras ----------
  ELSIF v_op = 'obra_set' THEN
    IF NOT r4_puede(v_rol, 'obras') THEN RETURN sin_permiso; END IF;
    IF p->>'estado' = 'facturada' AND NOT r4_puede(v_rol, 'facturar') THEN
      RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'solo Dirección marca una obra como facturada');
    END IF;
    IF v_id IS NULL THEN
      INSERT INTO obras (codigo, titulo, cliente_id, oportunidad_id, ubicacion, estado, fecha_inicio, oficiales, peones,
                         periodo_control, presupuesto_url, notas, created_by,
                         ejecucion, subcontrata, subcontrata_importe, subcontrata_material, fecha_fin_manual, parada_desde)
      VALUES (left(trim(p->>'codigo'), 40), left(trim(p->>'titulo'), 200), nullif(p->>'cliente_id', '')::bigint,
              nullif(p->>'oportunidad_id', '')::bigint, nullif(left(p->>'ubicacion', 200), ''),
              coalesce(nullif(p->>'estado', ''), 'planificada'), nullif(p->>'fecha_inicio', '')::date,
              coalesce(nullif(p->>'oficiales', '')::int, 2), coalesce(nullif(p->>'peones', '')::int, 1),
              coalesce(nullif(p->>'periodo_control', ''), 'semanal'), nullif(left(p->>'presupuesto_url', 500), ''),
              nullif(left(p->>'notas', 2000), ''), v_quien,
              coalesce(nullif(p->>'ejecucion', ''), 'propia'), nullif(left(trim(p->>'subcontrata'), 120), ''),
              CASE WHEN r4_puede(v_rol, 'costes') THEN nullif(p->>'subcontrata_importe', '')::numeric END,
              coalesce((p->>'subcontrata_material')::boolean, false), nullif(p->>'fecha_fin_manual', '')::date,
              CASE WHEN p->>'estado' = 'parada' THEN current_date END)
      RETURNING * INTO o;
      v_id := o.id;
      INSERT INTO obra_presupuestos (obra_id, linea, version, importe, jornadas, material, motivo, created_by)
      VALUES (v_id, 0, 0, coalesce(nullif(p->>'importe', '')::numeric, 0), coalesce(nullif(p->>'jornadas', '')::numeric, 0),
              coalesce(nullif(p->>'material', '')::numeric, 0), 'Presupuesto original', v_quien);
      INSERT INTO eventos (agente, texto, ref) VALUES ('OBRAS', 'Obra ' || (p->>'codigo') || ' abierta: ' || left(p->>'titulo', 120) || '.', 'obra:' || v_id);
    ELSE
      UPDATE obras SET
        codigo = coalesce(nullif(left(trim(p->>'codigo'), 40), ''), codigo),
        titulo = coalesce(nullif(left(trim(p->>'titulo'), 200), ''), titulo),
        cliente_id = CASE WHEN p ? 'cliente_id' THEN nullif(p->>'cliente_id', '')::bigint ELSE cliente_id END,
        ubicacion = CASE WHEN p ? 'ubicacion' THEN nullif(left(p->>'ubicacion', 200), '') ELSE ubicacion END,
        estado = coalesce(nullif(p->>'estado', ''), estado),
        fecha_inicio = CASE WHEN p ? 'fecha_inicio' THEN nullif(p->>'fecha_inicio', '')::date ELSE fecha_inicio END,
        oficiales = coalesce(nullif(p->>'oficiales', '')::int, oficiales),
        peones = coalesce(nullif(p->>'peones', '')::int, peones),
        periodo_control = coalesce(nullif(p->>'periodo_control', ''), periodo_control),
        presupuesto_url = CASE WHEN p ? 'presupuesto_url' THEN nullif(left(p->>'presupuesto_url', 500), '') ELSE presupuesto_url END,
        notas = CASE WHEN p ? 'notas' THEN nullif(left(p->>'notas', 2000), '') ELSE notas END,
        ejecucion = coalesce(nullif(p->>'ejecucion', ''), ejecucion),
        -- si pasa a hacerla la cuadrilla de R4, no queda ni el nombre ni lo pactado con la subcontrata (sus facturas ya cargadas siguen contando)
        subcontrata = CASE WHEN coalesce(nullif(p->>'ejecucion', ''), ejecucion) = 'propia' THEN NULL
                           WHEN p ? 'subcontrata' THEN nullif(left(trim(p->>'subcontrata'), 120), '') ELSE subcontrata END,
        subcontrata_importe = CASE WHEN coalesce(nullif(p->>'ejecucion', ''), ejecucion) = 'propia' THEN NULL
                                   WHEN p ? 'subcontrata_importe' AND r4_puede(v_rol, 'costes') THEN nullif(p->>'subcontrata_importe', '')::numeric ELSE subcontrata_importe END,
        subcontrata_material = CASE WHEN coalesce(nullif(p->>'ejecucion', ''), ejecucion) = 'propia' THEN false
                                    WHEN p ? 'subcontrata_material' THEN coalesce((p->>'subcontrata_material')::boolean, false) ELSE subcontrata_material END,
        fecha_fin_manual = CASE WHEN p ? 'fecha_fin_manual' THEN nullif(p->>'fecha_fin_manual', '')::date ELSE fecha_fin_manual END,
        avance_manual = CASE WHEN p ? 'avance_manual' THEN nullif(p->>'avance_manual', '')::numeric ELSE avance_manual END,
        -- paradas: al parar se anota desde cuándo; al salir de «parada» sus días laborables se suman al plazo
        parada_desde = CASE WHEN coalesce(nullif(p->>'estado', ''), estado) <> 'parada' THEN NULL
                            WHEN estado <> 'parada' THEN current_date ELSE parada_desde END,
        parada_motivo = CASE WHEN coalesce(nullif(p->>'estado', ''), estado) <> 'parada' THEN NULL
                             WHEN p ? 'parada_motivo' THEN nullif(left(trim(p->>'parada_motivo'), 300), '') ELSE parada_motivo END,
        dias_parada = dias_parada + CASE WHEN estado = 'parada' AND coalesce(nullif(p->>'estado', ''), estado) <> 'parada'
                                         THEN r4_dias_lab(parada_desde, current_date) ELSE 0 END,
        parada_estado_previo = CASE WHEN coalesce(nullif(p->>'estado', ''), estado) <> 'parada' THEN NULL
                                    WHEN estado <> 'parada' THEN estado ELSE parada_estado_previo END,
        updated_at = now()
      WHERE id = v_id RETURNING * INTO o;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'obra no encontrada'); END IF;
    END IF;
    IF o.fecha_fin_manual IS NOT NULL AND o.fecha_inicio IS NOT NULL AND o.fecha_fin_manual < o.fecha_inicio THEN
      RAISE EXCEPTION 'la fecha de fin (%) no puede ser anterior al inicio (%)', to_char(o.fecha_fin_manual, 'DD/MM/YYYY'), to_char(o.fecha_inicio, 'DD/MM/YYYY') USING ERRCODE = 'data_exception';
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'obra_parar' THEN     -- la obra se para (planning en naranja) hasta que se reanude
    IF NOT r4_puede(v_rol, 'obras') THEN RETURN sin_permiso; END IF;
    IF nullif(p->>'fecha', '')::date > current_date THEN RETURN jsonb_build_object('ok', false, 'error', 'la parada no puede empezar en el futuro'); END IF;
    SELECT * INTO o FROM obras WHERE id = v_id AND estado IN ('en_curso', 'planificada');
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'solo se para una obra en curso o pendiente de inicio'); END IF;
    -- no antes de que la obra existiera: una fecha antigua por error sumaría años de parada al plazo
    IF nullif(p->>'fecha', '')::date < least(coalesce(o.fecha_inicio, current_date), (o.created_at AT TIME ZONE 'Europe/Madrid')::date) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'la parada no puede ser anterior al inicio de la obra');
    END IF;
    UPDATE obras SET parada_estado_previo = estado, estado = 'parada', parada_desde = coalesce(nullif(p->>'fecha', '')::date, current_date),
           parada_motivo = nullif(left(trim(p->>'motivo'), 300), ''), updated_at = now()
     WHERE id = v_id RETURNING * INTO o;
    INSERT INTO eventos (agente, nivel, texto, ref) VALUES ('OBRAS', 'warn', 'Obra ' || o.codigo || ' PARADA desde el ' || to_char(o.parada_desde, 'DD/MM/YYYY')
      || coalesce(': ' || o.parada_motivo, '') || ' (por ' || v_quien || ').', 'obra:' || v_id);
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', 'parada');

  ELSIF v_op = 'obra_reanudar' THEN  -- vuelve a andar: los laborables que ha estado parada se suman al plazo calculado
    IF NOT r4_puede(v_rol, 'obras') THEN RETURN sin_permiso; END IF;
    SELECT * INTO o FROM obras WHERE id = v_id AND estado = 'parada';
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'la obra no está parada'); END IF;
    n := r4_dias_lab(o.parada_desde, current_date);
    -- vuelve a como estaba al pararla (una obra en curso cargada sin partes sigue en curso); sin ese dato, se deduce
    UPDATE obras SET estado = CASE WHEN parada_estado_previo IN ('en_curso', 'planificada') THEN parada_estado_previo
                                   WHEN EXISTS (SELECT 1 FROM partes WHERE obra_id = v_id)
                                     OR (fecha_inicio IS NOT NULL AND fecha_inicio <= current_date) THEN 'en_curso' ELSE 'planificada' END,
           parada_estado_previo = NULL, dias_parada = dias_parada + n, parada_desde = NULL, parada_motivo = NULL, updated_at = now()
     WHERE id = v_id RETURNING * INTO o;
    INSERT INTO eventos (agente, texto, ref) VALUES ('OBRAS', 'Obra ' || o.codigo || ' reanudada: ' || n || ' día' || CASE WHEN n = 1 THEN '' ELSE 's' END
      || ' laborable' || CASE WHEN n = 1 THEN '' ELSE 's' END || ' de parada sumados al plazo (por ' || v_quien || ').', 'obra:' || v_id);
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', o.estado, 'dias', n);

  -- ---------- agenda del equipo ----------
  ELSIF v_op = 'agenda_set' THEN
    IF NOT r4_puede(v_rol, 'agenda') THEN RETURN sin_permiso; END IF;
    IF v_id IS NOT NULL THEN
      SELECT * INTO ag FROM agenda WHERE id = v_id AND estado <> 'cancelada';
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'cita no encontrada'); END IF;
      IF NOT r4_puede(v_rol, 'agenda_todos') AND ag.usuario_email <> lower(v_actor) THEN
        RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'solo puedes cambiar tus citas');
      END IF;
    END IF;
    IF nullif(p->>'oportunidad_id', '') IS NOT NULL AND (p->>'oportunidad_id')::bigint IS DISTINCT FROM ag.oportunidad_id AND NOT r4_puede(v_rol, 'crm') THEN
      RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'solo quien lleva las solicitudes agenda su visita');
    END IF;
    v_due := lower(coalesce(nullif(trim(p->>'usuario_email'), ''), ag.usuario_email, nullif(v_actor, ''), 'direccion'));
    IF v_due <> lower(coalesce(nullif(v_actor, ''), 'direccion')) AND NOT r4_puede(v_rol, 'agenda_todos') THEN
      RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'solo Dirección y secretaría apuntan citas en la agenda de otra persona');
    END IF;
    IF v_due <> 'direccion' AND NOT EXISTS (SELECT 1 FROM usuarios WHERE email = v_due AND estado = 'activo' AND rol <> 'cliente') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'esa persona no tiene acceso activo a la plataforma');
    END IF;
    IF v_id IS NULL OR p ? 'fecha' THEN
      IF nullif(p->>'fecha', '') IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'indica el día de la cita'); END IF;
      v_todo := coalesce((p->>'todo_el_dia')::boolean, nullif(p->>'hora', '') IS NULL);
      v_ini := ((p->>'fecha') || ' ' || CASE WHEN v_todo THEN '00:00' ELSE p->>'hora' END)::timestamp AT TIME ZONE 'Europe/Madrid';
      v_fin := CASE WHEN v_todo THEN v_ini + interval '1 day' - interval '1 minute'
                    ELSE v_ini + make_interval(mins => coalesce(nullif(p->>'duracion_min', '')::int, 60)) END;
    ELSE
      v_todo := ag.todo_el_dia; v_ini := ag.inicio; v_fin := ag.fin;
    END IF;
    IF v_id IS NULL THEN
      INSERT INTO agenda (titulo, tipo, inicio, fin, todo_el_dia, usuario_email, lugar, notas, cliente_id, oportunidad_id, obra_id, origen, created_by)
      VALUES (left(trim(p->>'titulo'), 200), coalesce(nullif(p->>'tipo', ''), 'cita'), v_ini, v_fin, v_todo, v_due,
              nullif(left(trim(p->>'lugar'), 200), ''), nullif(left(p->>'notas', 1000), ''), nullif(p->>'cliente_id', '')::bigint,
              nullif(p->>'oportunidad_id', '')::bigint, nullif(p->>'obra_id', '')::bigint, coalesce(nullif(p->>'origen', ''), 'plataforma'), v_quien)
      RETURNING * INTO ag;
    ELSE
      UPDATE agenda SET titulo = coalesce(nullif(left(trim(p->>'titulo'), 200), ''), titulo), tipo = coalesce(nullif(p->>'tipo', ''), tipo),
             inicio = v_ini, fin = v_fin, todo_el_dia = v_todo, usuario_email = v_due,
             lugar = CASE WHEN p ? 'lugar' THEN nullif(left(trim(p->>'lugar'), 200), '') ELSE lugar END,
             notas = CASE WHEN p ? 'notas' THEN nullif(left(p->>'notas', 1000), '') ELSE notas END,
             cliente_id = CASE WHEN p ? 'cliente_id' THEN nullif(p->>'cliente_id', '')::bigint ELSE cliente_id END,
             oportunidad_id = CASE WHEN p ? 'oportunidad_id' THEN nullif(p->>'oportunidad_id', '')::bigint ELSE oportunidad_id END,
             obra_id = CASE WHEN p ? 'obra_id' THEN nullif(p->>'obra_id', '')::bigint ELSE obra_id END,
             updated_at = now()
       WHERE id = v_id RETURNING * INTO ag;
    END IF;
    -- visita de una solicitud: la solicitud pasa a «visita agendada» con su fecha
    IF ag.tipo = 'visita' AND ag.oportunidad_id IS NOT NULL THEN
      UPDATE oportunidades SET visita_at = ag.inicio, etapa = CASE WHEN etapa IN ('nuevo', 'contactado') THEN 'visita' ELSE etapa END, updated_at = now()
       WHERE id = ag.oportunidad_id AND etapa NOT IN ('perdido', 'aceptado');   -- una solicitud cerrada no se mueve por una cita
    END IF;
    INSERT INTO eventos (agente, texto, ref) VALUES ('AGENDA', CASE WHEN v_id IS NULL THEN 'Cita nueva' ELSE 'Cita cambiada' END || ': «' || left(ag.titulo, 80) || '» el '
      || to_char(ag.inicio AT TIME ZONE 'Europe/Madrid', CASE WHEN ag.todo_el_dia THEN 'DD/MM/YYYY' ELSE 'DD/MM/YYYY HH24:MI' END)
      || ' · agenda de ' || coalesce((SELECT nullif(nombre, '') FROM usuarios WHERE email = ag.usuario_email), ag.usuario_email) || '.', 'agenda:' || ag.id);
    RETURN jsonb_build_object('ok', true, 'id', ag.id);

  ELSIF v_op = 'agenda_estado' THEN   -- hecha | activa | cancelada
    IF NOT r4_puede(v_rol, 'agenda') THEN RETURN sin_permiso; END IF;
    SELECT * INTO ag FROM agenda WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'cita no encontrada'); END IF;
    IF NOT r4_puede(v_rol, 'agenda_todos') AND ag.usuario_email <> lower(v_actor) THEN
      RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'solo puedes cambiar tus citas');
    END IF;
    UPDATE agenda SET estado = p->>'estado', updated_at = now() WHERE id = v_id;
    IF p->>'estado' = 'cancelada' AND ag.tipo = 'visita' AND ag.oportunidad_id IS NOT NULL THEN   -- la solicitud vuelve a «pendiente de agendar»
      UPDATE oportunidades SET visita_at = NULL, etapa = CASE WHEN etapa = 'visita' THEN 'contactado' ELSE etapa END, updated_at = now()
       WHERE id = ag.oportunidad_id AND NOT EXISTS (SELECT 1 FROM agenda x WHERE x.oportunidad_id = ag.oportunidad_id AND x.tipo = 'visita' AND x.estado <> 'cancelada');
    ELSIF p->>'estado' IN ('activa', 'hecha') AND ag.estado = 'cancelada' AND ag.tipo = 'visita' AND ag.oportunidad_id IS NOT NULL THEN   -- se recupera una visita anulada
      UPDATE oportunidades SET visita_at = ag.inicio, etapa = CASE WHEN etapa IN ('nuevo', 'contactado') THEN 'visita' ELSE etapa END, updated_at = now()
       WHERE id = ag.oportunidad_id AND etapa NOT IN ('perdido', 'aceptado');
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', p->>'estado');

  -- ---------- tareas por obra ----------
  ELSIF v_op = 'tarea_set' THEN
    IF NOT r4_puede(v_rol, 'tareas') THEN RETURN sin_permiso; END IF;
    IF v_obra IS NOT NULL AND NOT EXISTS (SELECT 1 FROM obras WHERE id = v_obra) THEN RETURN jsonb_build_object('ok', false, 'error', 'obra no encontrada'); END IF;
    IF v_id IS NULL THEN
      INSERT INTO obra_tareas (obra_id, texto, fecha_limite, asignado, origen, created_by)
      VALUES (v_obra, left(trim(p->>'texto'), 300), nullif(p->>'fecha_limite', '')::date, nullif(left(trim(p->>'asignado'), 80), ''),
              coalesce(nullif(p->>'origen', ''), 'plataforma'), v_quien)
      RETURNING id INTO v_id;
    ELSE
      UPDATE obra_tareas SET texto = coalesce(nullif(left(trim(p->>'texto'), 300), ''), texto),
             fecha_limite = CASE WHEN p ? 'fecha_limite' THEN nullif(p->>'fecha_limite', '')::date ELSE fecha_limite END,
             asignado = CASE WHEN p ? 'asignado' THEN nullif(left(trim(p->>'asignado'), 80), '') ELSE asignado END
       WHERE id = v_id;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'tarea no encontrada'); END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'tarea_estado' THEN
    IF NOT r4_puede(v_rol, 'tareas') THEN RETURN sin_permiso; END IF;
    UPDATE obra_tareas SET estado = p->>'estado', hecha_at = CASE WHEN p->>'estado' = 'hecha' THEN now() END,
           hecha_por = CASE WHEN p->>'estado' = 'hecha' THEN v_quien END WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'tarea no encontrada'); END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', p->>'estado');

  ELSIF v_op = 'tarea_del' THEN
    IF NOT r4_puede(v_rol, 'tareas') THEN RETURN sin_permiso; END IF;
    DELETE FROM obra_tareas WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'tarea no encontrada'); END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  -- ---------- recorrido de la solicitud (Mission Control): se acepta / no se acepta / se reabre ----------
  ELSIF v_op = 'solicitud_estado' THEN
    IF NOT r4_puede(v_rol, 'crm') THEN RETURN sin_permiso; END IF;
    SELECT * INTO opo FROM oportunidades WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'solicitud no encontrada'); END IF;
    IF p->>'accion' = 'aceptar' THEN
      IF opo.etapa <> 'nuevo' THEN RETURN jsonb_build_object('ok', false, 'error', 'esa solicitud ya estaba decidida'); END IF;
      UPDATE oportunidades SET etapa = 'contactado', updated_at = now() WHERE id = v_id;
      INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', 'Solicitud «' || left(opo.titulo, 100) || '» aceptada: pendiente de agendar visita (por ' || v_quien || ').', 'oportunidad:' || v_id);
    ELSIF p->>'accion' = 'rechazar' THEN
      IF opo.etapa = 'aceptado' THEN RETURN jsonb_build_object('ok', false, 'error', 'esa solicitud ya tiene presupuesto aceptado'); END IF;
      UPDATE oportunidades SET etapa = 'perdido', motivo_perdida = coalesce(nullif(left(trim(p->>'motivo'), 300), ''), 'No se acepta la solicitud'),
             rechazo_aviso = nullif(p->>'aviso', ''), updated_at = now() WHERE id = v_id;
      INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', 'Solicitud «' || left(opo.titulo, 100) || '» NO aceptada'
        || coalesce(' · ' || nullif(left(trim(p->>'motivo'), 120), ''), '')
        || CASE p->>'aviso' WHEN 'correo' THEN ' · aviso al cliente por correo' WHEN 'whatsapp' THEN ' · aviso al cliente por WhatsApp' ELSE '' END
        || ' (por ' || v_quien || ').', 'oportunidad:' || v_id);
    ELSIF p->>'accion' = 'reabrir' THEN
      IF opo.etapa <> 'perdido' THEN RETURN jsonb_build_object('ok', false, 'error', 'solo se reabre una solicitud no aceptada'); END IF;
      UPDATE oportunidades SET motivo_perdida = NULL, rechazo_aviso = NULL, updated_at = now(),
             etapa = CASE WHEN EXISTS (SELECT 1 FROM presupuestos x WHERE x.oportunidad_id = v_id AND x.ampliacion_de IS NULL AND x.estado IN ('borrador', 'enviado')) THEN 'presupuesto'
                          WHEN visita_at IS NOT NULL AND EXISTS (SELECT 1 FROM agenda x WHERE x.oportunidad_id = v_id AND x.tipo = 'visita' AND x.estado <> 'cancelada') THEN 'visita'
                          ELSE 'nuevo' END
       WHERE id = v_id;
    ELSE
      RETURN jsonb_build_object('ok', false, 'error', 'acción no válida');
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'accion', p->>'accion');

  ELSIF v_op = 'obra_version' THEN   -- modificación de una línea (mod n) o nueva extensión (ext n)
    IF NOT r4_puede(v_rol, 'obras') THEN RETURN sin_permiso; END IF;
    SELECT * INTO o FROM obras WHERE id = v_obra;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'obra no encontrada'); END IF;
    IF p->>'linea' = 'nueva' THEN
      SELECT coalesce(max(linea), 0) + 1 INTO lin FROM obra_presupuestos WHERE obra_id = v_obra;
      ver := 0;
    ELSE
      lin := coalesce(nullif(p->>'linea', '')::int, 0);
      SELECT max(version) + 1 INTO ver FROM obra_presupuestos WHERE obra_id = v_obra AND linea = lin;
      IF ver IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'línea de presupuesto no encontrada'); END IF;
    END IF;
    INSERT INTO obra_presupuestos (obra_id, linea, version, importe, jornadas, material, motivo, created_by)
    VALUES (v_obra, lin, ver, coalesce(nullif(p->>'importe', '')::numeric, 0), coalesce(nullif(p->>'jornadas', '')::numeric, 0),
            coalesce(nullif(p->>'material', '')::numeric, 0), nullif(left(p->>'motivo', 300), ''), v_quien);
    INSERT INTO eventos (agente, texto, ref) VALUES ('OBRAS', 'Obra ' || o.codigo
      || CASE WHEN lin > 0 THEN ' ext ' || lin ELSE '' END || CASE WHEN ver > 0 THEN ' mod ' || ver ELSE '' END
      || ': ' || to_char(coalesce(nullif(p->>'importe', '')::numeric, 0), 'FM999G999G990D00') || ' € · '
      || coalesce(nullif(p->>'jornadas', ''), '0') || ' jornadas.', 'obra:' || v_obra);
    RETURN jsonb_build_object('ok', true, 'obra_id', v_obra, 'linea', lin, 'version', ver);

  ELSIF v_op = 'parte_set' THEN      -- reemplaza el parte de una obra y un día
    IF NOT r4_puede(v_rol, 'partes') THEN RETURN sin_permiso; END IF;
    SELECT * INTO o FROM obras WHERE id = v_obra;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'obra no encontrada'); END IF;
    IF nullif(p->>'fecha', '') IS NULL OR (p->>'fecha')::date > current_date + 1 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'fecha del parte no válida');
    END IF;
    IF v_rol NOT IN ('direccion','administracion') AND (p->>'fecha')::date < current_date - 14 THEN
      RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'partes de más de 14 días: pídeselo a secretaría');
    END IF;
    DELETE FROM partes WHERE obra_id = v_obra AND fecha = (p->>'fecha')::date;
    INSERT INTO partes (obra_id, fecha, operario_id, categoria, jornadas, created_by)
    SELECT v_obra, (p->>'fecha')::date, (e->>'id')::bigint,
           coalesce(nullif(e->>'categoria', ''), op.categoria), coalesce(nullif(e->>'jornadas', '')::numeric, 1), v_quien
      FROM jsonb_array_elements(coalesce(p->'operarios', '[]'::jsonb)) e
      JOIN operarios op ON op.id = (e->>'id')::bigint;
    GET DIAGNOSTICS n = ROW_COUNT;
    INSERT INTO eventos (agente, texto, ref) VALUES ('OBRAS', 'Parte de la obra ' || o.codigo || ' del ' || to_char((p->>'fecha')::date, 'DD/MM/YYYY')
      || ': ' || n || ' operario' || CASE WHEN n = 1 THEN '' ELSE 's' END || ' (por ' || v_quien || ').', 'obra:' || v_obra);
    IF n > 0 AND o.estado = 'planificada' THEN
      UPDATE obras SET estado = 'en_curso', fecha_inicio = coalesce(fecha_inicio, (p->>'fecha')::date), updated_at = now() WHERE id = v_obra;
    END IF;
    RETURN jsonb_build_object('ok', true, 'obra_id', v_obra, 'operarios', n);

  -- ---------- costes ----------
  ELSIF v_op = 'coste_add' THEN       -- uno o varios (Excel, PDF, foto, manual)
    FOR x IN SELECT * FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'costes') = 'array' THEN p->'costes' ELSE jsonb_build_array(p) END) LOOP
      IF NOT (r4_puede(v_rol, 'costes') OR (r4_puede(v_rol, 'costes_obra') AND x->>'tipo' = 'directo' AND nullif(x->>'obra_id', '') IS NOT NULL)) THEN
        RETURN sin_permiso;
      END IF;
      IF (x->>'importe')::numeric < 0 AND NOT r4_puede(v_rol, 'costes') THEN
        RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'los abonos (importes negativos) los registra secretaría o Dirección');
      END IF;
      IF nullif(x->>'obra_id', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM obras WHERE id = (x->>'obra_id')::bigint) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'la obra indicada no existe');
      END IF;
    END LOOP;
    INSERT INTO costes (tipo, categoria, obra_id, concepto, proveedor, importe, fecha, periodicidad, origen, documento, created_by)
    SELECT e->>'tipo', coalesce(nullif(e->>'categoria', ''), 'otros'), nullif(e->>'obra_id', '')::bigint,
           left(trim(e->>'concepto'), 300), nullif(left(e->>'proveedor', 120), ''), (e->>'importe')::numeric,
           coalesce(nullif(e->>'fecha', '')::date, current_date), coalesce(nullif(e->>'periodicidad', ''), 'puntual'),
           coalesce(nullif(e->>'origen', ''), 'manual'), nullif(left(e->>'documento', 300), ''), v_quien
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p->'costes') = 'array' THEN p->'costes' ELSE jsonb_build_array(p) END) e;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN jsonb_build_object('ok', true, 'insertados', n);

  ELSIF v_op = 'coste_del' THEN
    IF NOT r4_puede(v_rol, 'costes') THEN RETURN sin_permiso; END IF;
    DELETE FROM costes WHERE id = v_id;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  -- ---------- almacén ----------
  ELSIF v_op = 'articulo_set' THEN
    IF NOT r4_puede(v_rol, 'almacen') THEN RETURN sin_permiso; END IF;
    IF v_id IS NULL THEN
      INSERT INTO articulos (nombre, unidad, coste_unitario, minimo)
      VALUES (left(trim(p->>'nombre'), 120), coalesce(nullif(left(p->>'unidad', 12), ''), 'ud'),
              coalesce(nullif(p->>'coste_unitario', '')::numeric, 0), coalesce(nullif(p->>'minimo', '')::numeric, 0))
      RETURNING id INTO v_id;
    ELSE
      UPDATE articulos SET nombre = coalesce(nullif(left(trim(p->>'nombre'), 120), ''), nombre),
             unidad = coalesce(nullif(left(p->>'unidad', 12), ''), unidad),
             coste_unitario = coalesce(nullif(p->>'coste_unitario', '')::numeric, coste_unitario),
             minimo = coalesce(nullif(p->>'minimo', '')::numeric, minimo), updated_at = now()
       WHERE id = v_id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'movimiento_add' THEN  -- entrada al almacén o salida a obra (la salida es coste de material de esa obra)
    IF NOT r4_puede(v_rol, 'almacen') THEN RETURN sin_permiso; END IF;
    SELECT * INTO ar FROM articulos WHERE id = nullif(p->>'articulo_id', '')::bigint;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'artículo no encontrado'); END IF;
    IF p->>'tipo' = 'salida' AND v_obra IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'indica la obra de destino'); END IF;
    IF v_obra IS NOT NULL AND NOT EXISTS (SELECT 1 FROM obras WHERE id = v_obra) THEN RETURN jsonb_build_object('ok', false, 'error', 'la obra indicada no existe'); END IF;
    INSERT INTO movimientos (articulo_id, tipo, cantidad, obra_id, coste_unitario, fecha, origen, nota, created_by)
    VALUES (ar.id, p->>'tipo', (p->>'cantidad')::numeric, v_obra,
            CASE WHEN p->>'tipo' = 'entrada' THEN coalesce(nullif(p->>'coste_unitario', '')::numeric, ar.coste_unitario) ELSE ar.coste_unitario END,
            coalesce(nullif(p->>'fecha', '')::date, current_date), coalesce(nullif(p->>'origen', ''), 'manual'),
            nullif(left(p->>'nota', 300), ''), v_quien);
    UPDATE articulos SET stock = stock + CASE WHEN p->>'tipo' = 'entrada' THEN 1 ELSE -1 END * (p->>'cantidad')::numeric,
           coste_unitario = CASE WHEN p->>'tipo' = 'entrada' AND nullif(p->>'coste_unitario', '') IS NOT NULL
                                 THEN (p->>'coste_unitario')::numeric ELSE coste_unitario END,
           updated_at = now()
     WHERE id = ar.id RETURNING * INTO ar;
    IF p->>'tipo' = 'salida' THEN
      INSERT INTO costes (tipo, categoria, obra_id, concepto, importe, fecha, origen, created_by)
      VALUES ('directo', 'material', v_obra, 'Almacén: ' || (p->>'cantidad') || ' ' || ar.unidad || ' de ' || ar.nombre,
              round((p->>'cantidad')::numeric * ar.coste_unitario, 2),
              coalesce(nullif(p->>'fecha', '')::date, current_date), 'almacen', v_quien);
    END IF;
    RETURN jsonb_build_object('ok', true, 'stock', ar.stock, 'aviso', CASE WHEN ar.stock < 0 THEN 'stock negativo: falta registrar una entrada' END);

  -- ---------- vehículos (v1.10) ----------
  ELSIF v_op = 'vehiculo_set' THEN
    IF NOT r4_puede(v_rol, 'vehiculos') THEN RETURN sin_permiso; END IF;
    v_mat := r4_matricula(p->>'matricula');
    IF v_mat <> '' AND (length(v_mat) < 4 OR length(v_mat) > 12) THEN RETURN jsonb_build_object('ok', false, 'error', 'la matrícula no parece correcta'); END IF;
    IF nullif(p->>'km', '')::int > 2000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'revisa los kilómetros'); END IF;
    IF v_mat <> '' AND EXISTS (SELECT 1 FROM vehiculos WHERE matricula = v_mat AND id IS DISTINCT FROM v_id) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ya hay un vehículo con la matrícula ' || r4_matricula_txt(v_mat));
    END IF;
    IF v_id IS NULL THEN
      IF v_mat = '' THEN RETURN jsonb_build_object('ok', false, 'error', 'indica la matrícula'); END IF;
      INSERT INTO vehiculos (matricula, alias, marca, modelo, tipo, combustible, anio, bastidor, conductor, km, km_fecha, estado, tenencia, fecha_alta,
                             itv_vence, seguro_cia, seguro_poliza, seguro_tel, seguro_vence, impuesto_vence, contrato_vence, notas, created_by)
      VALUES (v_mat, nullif(left(trim(p->>'alias'), 80), ''), nullif(left(trim(p->>'marca'), 60), ''), nullif(left(trim(p->>'modelo'), 80), ''),
              coalesce(nullif(p->>'tipo', ''), 'furgoneta'), coalesce(nullif(p->>'combustible', ''), 'diesel'), nullif(p->>'anio', '')::int,
              nullif(upper(left(trim(p->>'bastidor'), 30)), ''), nullif(left(trim(p->>'conductor'), 80), ''),
              coalesce(nullif(p->>'km', '')::int, 0), CASE WHEN nullif(p->>'km', '') IS NOT NULL THEN v_hoy END,
              coalesce(nullif(p->>'estado', ''), 'activo'), coalesce(nullif(p->>'tenencia', ''), 'propio'), nullif(p->>'fecha_alta', '')::date,
              nullif(p->>'itv_vence', '')::date, nullif(left(trim(p->>'seguro_cia'), 80), ''), nullif(left(trim(p->>'seguro_poliza'), 60), ''),
              nullif(left(trim(p->>'seguro_tel'), 30), ''), nullif(p->>'seguro_vence', '')::date, nullif(p->>'impuesto_vence', '')::date,
              nullif(p->>'contrato_vence', '')::date, nullif(left(trim(p->>'notas'), 2000), ''), v_quien)
      RETURNING * INTO ve;
      -- Avisos de partida (orientativos: cada uno se ajusta a lo que diga el libro de mantenimiento del vehículo)
      INSERT INTO vehiculo_planes (vehiculo_id, tipo, nombre, cada_km, cada_meses)
      SELECT ve.id, x.tipo, x.nombre, x.km, x.meses
        FROM (VALUES ('aceite', 'Aceite y filtro de aceite', 15000, 12, 'motor'), ('filtro_aire', 'Filtro de aire', 30000, 24, 'motor'),
                     ('filtro_combustible', 'Filtro de combustible', 40000, 24, 'motor'), ('filtro_habitaculo', 'Filtro de habitáculo', 15000, 12, 'cabina'),
                     ('frenos', 'Frenos: pastillas y líquido', 30000, 24, 'cabina'), ('neumaticos', 'Neumáticos', 40000, 60, 'todos'),
                     ('distribucion', 'Correa de distribución', 120000, 60, 'motor')) x(tipo, nombre, km, meses, para)
       WHERE CASE WHEN ve.tipo = 'remolque' THEN x.para = 'todos'
                  WHEN ve.tipo = 'maquinaria' THEN x.tipo = 'aceite'
                  WHEN ve.combustible = 'electrico' THEN x.para IN ('cabina', 'todos')
                  ELSE true END;
      IF ve.tipo = 'maquinaria' THEN UPDATE vehiculo_planes SET cada_km = NULL, nombre = 'Aceite y filtros' WHERE vehiculo_id = ve.id; END IF;
      INSERT INTO eventos (agente, texto, ref) VALUES ('VEHICULOS', 'Vehículo ' || r4_matricula_txt(ve.matricula) || coalesce(' · ' || ve.alias, '')
        || ' dado de alta (por ' || v_quien || ').', 'vehiculo:' || ve.id);
      RETURN jsonb_build_object('ok', true, 'id', ve.id, 'matricula', ve.matricula);
    END IF;
    SELECT * INTO ve FROM vehiculos WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'vehículo no encontrado'); END IF;
    UPDATE vehiculos SET
      matricula = CASE WHEN v_mat <> '' THEN v_mat ELSE matricula END,
      alias = CASE WHEN p ? 'alias' THEN nullif(left(trim(p->>'alias'), 80), '') ELSE alias END,
      marca = CASE WHEN p ? 'marca' THEN nullif(left(trim(p->>'marca'), 60), '') ELSE marca END,
      modelo = CASE WHEN p ? 'modelo' THEN nullif(left(trim(p->>'modelo'), 80), '') ELSE modelo END,
      tipo = coalesce(nullif(p->>'tipo', ''), tipo), combustible = coalesce(nullif(p->>'combustible', ''), combustible),
      anio = CASE WHEN p ? 'anio' THEN nullif(p->>'anio', '')::int ELSE anio END,
      bastidor = CASE WHEN p ? 'bastidor' THEN nullif(upper(left(trim(p->>'bastidor'), 30)), '') ELSE bastidor END,
      conductor = CASE WHEN p ? 'conductor' THEN nullif(left(trim(p->>'conductor'), 80), '') ELSE conductor END,
      km = coalesce(nullif(p->>'km', '')::int, km),
      km_fecha = CASE WHEN nullif(p->>'km', '') IS NOT NULL AND (p->>'km')::int <> km THEN v_hoy ELSE km_fecha END,
      estado = coalesce(nullif(p->>'estado', ''), estado), tenencia = coalesce(nullif(p->>'tenencia', ''), tenencia),
      fecha_alta = CASE WHEN p ? 'fecha_alta' THEN nullif(p->>'fecha_alta', '')::date ELSE fecha_alta END,
      itv_vence = CASE WHEN p ? 'itv_vence' THEN nullif(p->>'itv_vence', '')::date ELSE itv_vence END,
      seguro_cia = CASE WHEN p ? 'seguro_cia' THEN nullif(left(trim(p->>'seguro_cia'), 80), '') ELSE seguro_cia END,
      seguro_poliza = CASE WHEN p ? 'seguro_poliza' THEN nullif(left(trim(p->>'seguro_poliza'), 60), '') ELSE seguro_poliza END,
      seguro_tel = CASE WHEN p ? 'seguro_tel' THEN nullif(left(trim(p->>'seguro_tel'), 30), '') ELSE seguro_tel END,
      seguro_vence = CASE WHEN p ? 'seguro_vence' THEN nullif(p->>'seguro_vence', '')::date ELSE seguro_vence END,
      impuesto_vence = CASE WHEN p ? 'impuesto_vence' THEN nullif(p->>'impuesto_vence', '')::date ELSE impuesto_vence END,
      contrato_vence = CASE WHEN p ? 'contrato_vence' THEN nullif(p->>'contrato_vence', '')::date ELSE contrato_vence END,
      notas = CASE WHEN p ? 'notas' THEN nullif(left(trim(p->>'notas'), 2000), '') ELSE notas END,
      updated_at = now()
     WHERE id = v_id;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'vehiculo_del' THEN      -- solo un alta equivocada: con facturas apuntadas se da de baja, no se borra
    IF NOT r4_puede(v_rol, 'vehiculos') THEN RETURN sin_permiso; END IF;
    IF EXISTS (SELECT 1 FROM vehiculo_gastos WHERE vehiculo_id = v_id) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'este vehículo tiene facturas apuntadas: márcalo como «De baja» para conservar su historial');
    END IF;
    DELETE FROM vehiculos WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'vehículo no encontrado'); END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'vehiculo_km' THEN       -- lectura del cuentakilómetros: la apunta quien lleva el vehículo (los avisos por km dependen de ella)
    IF NOT r4_puede(v_rol, 'ver_vehiculos') THEN RETURN sin_permiso; END IF;
    SELECT * INTO ve FROM vehiculos WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'vehículo no encontrado'); END IF;
    v_km := (p->>'km')::int;
    v_fec := coalesce(nullif(p->>'fecha', '')::date, v_hoy);
    IF v_fec > v_hoy THEN RETURN jsonb_build_object('ok', false, 'error', 'la fecha de la lectura no puede ser futura'); END IF;
    IF v_km > 2000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'revisa los kilómetros'); END IF;
    IF NOT (coalesce((p->>'corregir')::boolean, false) AND r4_puede(v_rol, 'vehiculos')) THEN
      v_due := r4_km_guarda(ve.km, v_km);
      IF v_due IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', v_due); END IF;
    END IF;
    UPDATE vehiculos SET km = v_km, km_fecha = v_fec, updated_at = now() WHERE id = v_id;
    IF v_km <> ve.km THEN   -- queda a la vista quién apuntó qué (Dirección o secretaría pueden corregirlo)
      INSERT INTO eventos (agente, texto, ref) VALUES ('VEHICULOS', r4_matricula_txt(ve.matricula) || ' marca ' || r4_miles(v_km) || ' km (antes ' || r4_miles(ve.km)
        || ') · apuntado por ' || v_quien || '.', 'vehiculo:' || ve.id);
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'km', v_km,
      'avisos', (SELECT count(*) FROM r4_vehiculos_avisos() a WHERE a.vehiculo_id = v_id AND a.estado IN ('vencido', 'proximo')));

  ELSIF v_op = 'vehiculo_plan_set' THEN
    IF NOT r4_puede(v_rol, 'vehiculos') THEN RETURN sin_permiso; END IF;
    IF nullif(p->>'ultima_fecha', '')::date > v_hoy THEN RETURN jsonb_build_object('ok', false, 'error', 'la fecha del último cambio no puede ser futura'); END IF;
    IF nullif(p->>'ultimo_km', '')::int > 2000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'revisa los kilómetros'); END IF;
    IF v_id IS NULL THEN
      IF NOT EXISTS (SELECT 1 FROM vehiculos WHERE id = nullif(p->>'vehiculo_id', '')::bigint) THEN RETURN jsonb_build_object('ok', false, 'error', 'vehículo no encontrado'); END IF;
      IF nullif(p->>'cada_km', '') IS NULL AND nullif(p->>'cada_meses', '') IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'indica cada cuántos km o cada cuántos meses toca');
      END IF;
      INSERT INTO vehiculo_planes (vehiculo_id, tipo, nombre, cada_km, cada_meses, ultimo_km, ultima_fecha)
      VALUES ((p->>'vehiculo_id')::bigint, coalesce(nullif(p->>'tipo', ''), 'otro'), left(trim(p->>'nombre'), 80), nullif(p->>'cada_km', '')::int,
              nullif(p->>'cada_meses', '')::int, nullif(p->>'ultimo_km', '')::int, nullif(p->>'ultima_fecha', '')::date)
      RETURNING id INTO v_id;
    ELSE
      UPDATE vehiculo_planes SET
        nombre = coalesce(nullif(left(trim(p->>'nombre'), 80), ''), nombre), tipo = coalesce(nullif(p->>'tipo', ''), tipo),
        cada_km = CASE WHEN p ? 'cada_km' THEN nullif(p->>'cada_km', '')::int ELSE cada_km END,
        cada_meses = CASE WHEN p ? 'cada_meses' THEN nullif(p->>'cada_meses', '')::int ELSE cada_meses END,
        ultimo_km = CASE WHEN p ? 'ultimo_km' THEN nullif(p->>'ultimo_km', '')::int ELSE ultimo_km END,
        ultima_fecha = CASE WHEN p ? 'ultima_fecha' THEN nullif(p->>'ultima_fecha', '')::date ELSE ultima_fecha END,
        activo = coalesce((p->>'activo')::boolean, activo), updated_at = now()
       WHERE id = v_id;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'aviso no encontrado'); END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'vehiculo_plan_del' THEN
    IF NOT r4_puede(v_rol, 'vehiculos') THEN RETURN sin_permiso; END IF;
    DELETE FROM vehiculo_planes WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'aviso no encontrado'); END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'vehiculo_plan_hecho' THEN   -- «hecho»: el aviso vuelve a contar desde estos km y esta fecha
    IF NOT r4_puede(v_rol, 'ver_vehiculos') THEN RETURN sin_permiso; END IF;
    SELECT v.* INTO ve FROM vehiculos v JOIN vehiculo_planes pl ON pl.vehiculo_id = v.id WHERE pl.id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'aviso no encontrado'); END IF;
    v_km := coalesce(nullif(p->>'km', '')::int, ve.km);
    v_fec := coalesce(nullif(p->>'fecha', '')::date, v_hoy);
    IF v_fec > v_hoy THEN RETURN jsonb_build_object('ok', false, 'error', 'la fecha no puede ser futura'); END IF;
    IF v_km > ve.km AND NOT r4_puede(v_rol, 'vehiculos') THEN   -- al subir el cuentakilómetros vale la misma guarda que en «Apuntar km»
      v_due := r4_km_guarda(ve.km, v_km);
      IF v_due IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', v_due); END IF;
    END IF;
    IF v_km > 2000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'revisa los kilómetros'); END IF;
    IF NOT r4_puede(v_rol, 'vehiculos') AND v_km < coalesce((SELECT pl.ultimo_km FROM vehiculo_planes pl WHERE pl.id = v_id), 0) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ese aviso ya se hizo a los ' || r4_miles((SELECT pl.ultimo_km FROM vehiculo_planes pl WHERE pl.id = v_id)) || ' km: el cambio nuevo no puede tener menos');
    END IF;
    UPDATE vehiculo_planes SET ultimo_km = v_km, ultima_fecha = v_fec, updated_at = now() WHERE id = v_id RETURNING nombre INTO v_nuevo;
    IF v_km > ve.km THEN UPDATE vehiculos SET km = v_km, km_fecha = v_fec, updated_at = now() WHERE id = ve.id; END IF;
    INSERT INTO eventos (agente, texto, ref) VALUES ('VEHICULOS', r4_matricula_txt(ve.matricula) || ' · hecho: ' || v_nuevo || ' a los ' || r4_miles(v_km)
      || ' km (por ' || v_quien || ').', 'vehiculo:' || ve.id);
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'vehiculo_id', ve.id);

  ELSIF v_op = 'vehiculo_gasto_add' THEN    -- factura de taller, neumáticos, ITV, seguro… y lo que se hizo en esa visita
    IF NOT r4_puede(v_rol, 'vehiculos') THEN RETURN sin_permiso; END IF;
    SELECT * INTO ve FROM vehiculos WHERE id = nullif(p->>'vehiculo_id', '')::bigint;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'vehículo no encontrado'); END IF;
    v_fec := coalesce(nullif(p->>'fecha', '')::date, v_hoy);
    v_km := nullif(p->>'km', '')::int;
    IF v_fec > v_hoy THEN RETURN jsonb_build_object('ok', false, 'error', 'la fecha de la factura no puede ser futura'); END IF;
    IF v_km > 2000000 OR (v_km > ve.km AND r4_km_guarda(ve.km, v_km) IS NOT NULL) THEN RETURN jsonb_build_object('ok', false, 'error', 'revisa los kilómetros de la factura'); END IF;
    IF v_km < ve.km - 2000 AND ve.km_fecha IS NOT NULL AND v_fec >= ve.km_fecha THEN   -- más reciente que la última lectura y con bastantes menos km: casi seguro un error al teclear
      RETURN jsonb_build_object('ok', false, 'error', 'la factura dice ' || r4_miles(v_km) || ' km y el vehículo ya marcaba ' || r4_miles(ve.km) || ' el ' || to_char(ve.km_fecha, 'DD/MM/YYYY') || ': revisa los km');
    END IF;
    INSERT INTO vehiculo_gastos (vehiculo_id, fecha, tipo, proveedor, factura, concepto, base, iva_pct, total, km, trabajos, created_by)
    VALUES (ve.id, v_fec, coalesce(nullif(p->>'tipo', ''), 'taller'), nullif(left(trim(p->>'proveedor'), 120), ''), nullif(left(trim(p->>'factura'), 60), ''),
            left(trim(p->>'concepto'), 300), (p->>'base')::numeric, coalesce(nullif(p->>'iva_pct', '')::numeric, 21),
            round((p->>'base')::numeric * (1 + coalesce(nullif(p->>'iva_pct', '')::numeric, 21) / 100), 2), v_km,
            coalesce((SELECT jsonb_agg(pl.nombre ORDER BY pl.id) FROM vehiculo_planes pl
                       WHERE pl.vehiculo_id = ve.id AND pl.id IN (SELECT e::bigint FROM jsonb_array_elements_text(coalesce(p->'planes', '[]'::jsonb)) e)), '[]'::jsonb),
            v_quien)
    RETURNING id INTO v_gid;
    -- lo que se hizo en esta visita vuelve a contar desde aquí (una factura antigua no pisa un cambio más reciente)
    -- (sin km en la factura: los de ahora si es de esta semana; si es más antigua, se dejan sin dato en vez de heredar los de otra fecha)
    UPDATE vehiculo_planes pl SET ultimo_km = coalesce(v_km, CASE WHEN v_fec >= v_hoy - 7 THEN ve.km END), ultima_fecha = v_fec, updated_at = now()
     WHERE pl.vehiculo_id = ve.id AND pl.id IN (SELECT e::bigint FROM jsonb_array_elements_text(coalesce(p->'planes', '[]'::jsonb)) e)
       AND (pl.ultima_fecha IS NULL OR pl.ultima_fecha <= v_fec);
    IF v_km IS NOT NULL AND v_km > ve.km THEN UPDATE vehiculos SET km = v_km, km_fecha = v_fec, updated_at = now() WHERE id = ve.id; END IF;
    -- ITV pasada, seguro renovado o impuesto pagado: su nuevo vencimiento
    IF nullif(p->>'vence', '') IS NOT NULL THEN
      -- solo hacia delante: una factura antigua apuntada después no retrasa una fecha que ya estaba renovada
      UPDATE vehiculos SET itv_vence = CASE WHEN p->>'tipo' = 'itv' THEN greatest(coalesce(itv_vence, (p->>'vence')::date), (p->>'vence')::date) ELSE itv_vence END,
             seguro_vence = CASE WHEN p->>'tipo' = 'seguro' THEN greatest(coalesce(seguro_vence, (p->>'vence')::date), (p->>'vence')::date) ELSE seguro_vence END,
             impuesto_vence = CASE WHEN p->>'tipo' = 'impuesto' THEN greatest(coalesce(impuesto_vence, (p->>'vence')::date), (p->>'vence')::date) ELSE impuesto_vence END, updated_at = now()
       WHERE id = ve.id;
    END IF;
    -- también a costes indirectos (categoría Vehículos), para que el beneficio real lo tenga en cuenta
    IF coalesce((p->>'a_costes')::boolean, false) AND r4_puede(v_rol, 'costes') AND (p->>'base')::numeric > 0 THEN
      INSERT INTO costes (tipo, categoria, concepto, proveedor, importe, fecha, periodicidad, origen, documento, created_by)
      VALUES ('indirecto', 'vehiculo', left('Vehículo ' || r4_matricula_txt(ve.matricula) || ' · ' || trim(p->>'concepto'), 300), nullif(left(trim(p->>'proveedor'), 120), ''),
              (p->>'base')::numeric, v_fec, 'puntual', 'manual', nullif(left(trim(p->>'factura'), 60), ''), v_quien)
      RETURNING id INTO v_cid;
      UPDATE vehiculo_gastos SET coste_id = v_cid WHERE id = v_gid;
    END IF;
    INSERT INTO eventos (agente, texto, ref) VALUES ('VEHICULOS', r4_matricula_txt(ve.matricula) || ' · factura apuntada: ' || left(trim(p->>'concepto'), 80)
      || coalesce(' (' || nullif(left(trim(p->>'proveedor'), 60), '') || ')', '') || '.', 'vehiculo:' || ve.id);
    RETURN jsonb_build_object('ok', true, 'id', v_gid, 'vehiculo_id', ve.id, 'coste_id', v_cid);

  ELSIF v_op = 'vehiculo_gasto_del' THEN
    IF NOT r4_puede(v_rol, 'vehiculos') THEN RETURN sin_permiso; END IF;
    DELETE FROM vehiculo_gastos WHERE id = v_id RETURNING coste_id INTO v_cid;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'factura no encontrada'); END IF;
    IF v_cid IS NOT NULL THEN DELETE FROM costes WHERE id = v_cid; END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  -- ---------- certificaciones ----------
  ELSIF v_op = 'cert_set' THEN
    IF NOT r4_puede(v_rol, 'certificar') THEN RETURN sin_permiso; END IF;
    IF v_id IS NULL THEN
      SELECT * INTO o FROM obras WHERE id = v_obra;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'obra no encontrada'); END IF;
      INSERT INTO certificaciones (obra_id, numero, tipo, fecha, importe, notas, created_by)
      VALUES (v_obra, (SELECT coalesce(max(numero), 0) + 1 FROM certificaciones WHERE obra_id = v_obra),
              coalesce(nullif(p->>'tipo', ''), 'parcial'), coalesce(nullif(p->>'fecha', '')::date, current_date),
              (p->>'importe')::numeric, nullif(left(p->>'notas', 1000), ''), v_quien)
      RETURNING id INTO v_id;
    ELSE
      UPDATE certificaciones SET tipo = coalesce(nullif(p->>'tipo', ''), tipo), fecha = coalesce(nullif(p->>'fecha', '')::date, fecha),
             importe = coalesce(nullif(p->>'importe', '')::numeric, importe),
             notas = CASE WHEN p ? 'notas' THEN nullif(left(p->>'notas', 1000), '') ELSE notas END, updated_at = now()
       WHERE id = v_id AND estado = 'borrador';
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'solo se editan certificaciones en borrador'); END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'cert_estado' THEN
    SELECT * INTO ce FROM certificaciones WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'certificación no encontrada'); END IF;
    IF NOT (  (p->>'estado' = 'enviada'   AND ce.estado = 'borrador' AND r4_puede(v_rol, 'certificar'))
           OR (p->>'estado' = 'borrador'  AND ce.estado = 'enviada'  AND r4_puede(v_rol, 'certificar'))
           OR (p->>'estado' = 'conforme'  AND ce.estado = 'enviada'  AND r4_puede(v_rol, 'facturar'))
           OR (p->>'estado' = 'facturada' AND ce.estado = 'conforme' AND r4_puede(v_rol, 'facturar'))) THEN
      RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'cambio de estado no permitido');
    END IF;
    UPDATE certificaciones SET estado = p->>'estado', updated_at = now(),
           conforme_por = CASE WHEN p->>'estado' = 'conforme' THEN 'Dirección (' || v_quien || ')' ELSE conforme_por END,
           conforme_at  = CASE WHEN p->>'estado' = 'conforme' THEN now() ELSE conforme_at END
     WHERE id = v_id;
    IF ce.tipo = 'final' AND p->>'estado' = 'conforme' THEN UPDATE obras SET estado = 'terminada', updated_at = now() WHERE id = ce.obra_id; END IF;
    IF ce.tipo = 'final' AND p->>'estado' = 'facturada' THEN UPDATE obras SET estado = 'facturada', updated_at = now() WHERE id = ce.obra_id; END IF;
    INSERT INTO eventos (agente, texto, ref) VALUES ('OBRAS', 'Certificación ' || ce.tipo || ' nº ' || ce.numero || ' de la obra '
      || (SELECT codigo FROM obras WHERE id = ce.obra_id) || ': ' || (p->>'estado') || '.', 'obra:' || ce.obra_id);
    RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', p->>'estado');

  -- ---------- presupuestos ----------
  ELSIF v_op = 'partida_set' THEN
    IF NOT r4_puede(v_rol, 'precios') THEN RETURN sin_permiso; END IF;
    IF v_id IS NULL AND EXISTS (SELECT 1 FROM partidas WHERE fuente = 'r4' AND lower(codigo) = lower(trim(coalesce(p->>'codigo', '')))) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ya existe la partida ' || trim(p->>'codigo') || ' en la base R4');
    END IF;
    IF v_id IS NULL THEN
      INSERT INTO partidas (codigo, descripcion, descripcion_larga, unidad, precio, material_pct, jornadas_ud, familia, fuente,
                            capitulo, precio_mo, precio_mat, precio_maq, precio_aux, horas_mo, descompuesto)
      VALUES (left(trim(p->>'codigo'), 30), left(trim(p->>'descripcion'), 300), nullif(left(p->>'descripcion_larga', 6000), ''),
              coalesce(nullif(left(p->>'unidad', 12), ''), 'ud'),
              nullif(p->>'precio', '')::numeric,
              coalesce(nullif(p->>'material_pct', '')::numeric, CASE WHEN nullif(p->>'precio', '')::numeric > 0 AND nullif(p->>'precio_mat', '') IS NOT NULL
                         THEN least(100, round((p->>'precio_mat')::numeric * 100 / (p->>'precio')::numeric, 2)) END, 40),
              coalesce(nullif(p->>'jornadas_ud', '')::numeric, round(nullif(p->>'horas_mo', '')::numeric / 8, 3), 0), nullif(left(p->>'familia', 60), ''), 'r4',
              nullif(left(p->>'capitulo', 80), ''), nullif(p->>'precio_mo', '')::numeric, nullif(p->>'precio_mat', '')::numeric,
              nullif(p->>'precio_maq', '')::numeric, nullif(p->>'precio_aux', '')::numeric, nullif(p->>'horas_mo', '')::numeric,
              CASE WHEN jsonb_typeof(p->'descompuesto') = 'array' THEN p->'descompuesto' END)
      RETURNING id INTO v_id;
    ELSE
      UPDATE partidas SET descripcion = coalesce(nullif(left(trim(p->>'descripcion'), 300), ''), descripcion),
             descripcion_larga = CASE WHEN p ? 'descripcion_larga' THEN nullif(left(p->>'descripcion_larga', 6000), '') ELSE descripcion_larga END,
             unidad = coalesce(nullif(left(p->>'unidad', 12), ''), unidad),
             precio = CASE WHEN p ? 'precio' THEN nullif(p->>'precio', '')::numeric ELSE precio END,
             material_pct = coalesce(nullif(p->>'material_pct', '')::numeric, material_pct),
             jornadas_ud = coalesce(nullif(p->>'jornadas_ud', '')::numeric, jornadas_ud),
             familia = coalesce(nullif(left(p->>'familia', 60), ''), familia),
             capitulo = CASE WHEN p ? 'capitulo' THEN nullif(left(p->>'capitulo', 80), '') ELSE capitulo END,
             precio_mo = CASE WHEN p ? 'precio_mo' THEN nullif(p->>'precio_mo', '')::numeric ELSE precio_mo END,
             precio_mat = CASE WHEN p ? 'precio_mat' THEN nullif(p->>'precio_mat', '')::numeric ELSE precio_mat END,
             precio_maq = CASE WHEN p ? 'precio_maq' THEN nullif(p->>'precio_maq', '')::numeric ELSE precio_maq END,
             precio_aux = CASE WHEN p ? 'precio_aux' THEN nullif(p->>'precio_aux', '')::numeric ELSE precio_aux END,
             horas_mo = CASE WHEN p ? 'horas_mo' THEN nullif(p->>'horas_mo', '')::numeric ELSE horas_mo END,
             descompuesto = CASE WHEN jsonb_typeof(p->'descompuesto') = 'array' THEN p->'descompuesto' ELSE descompuesto END,
             activo = coalesce((p->>'activo')::boolean, activo), updated_at = now()
       WHERE id = v_id;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'partida no encontrada'); END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'partidas_importar' THEN     -- libro de precios (por año), base R4 o partidas de proyecto
    IF NOT r4_puede(v_rol, CASE WHEN p->>'fuente' = 'proyecto' THEN 'presupuestos' ELSE 'precios' END) THEN RETURN sin_permiso; END IF;
    IF p->>'fuente' = 'libro' AND nullif(p->>'anio', '') IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'indica el año de la edición del libro'); END IF;
    WITH src AS (     -- sin repetidos; conserva el orden del libro (los id siguen el orden de capítulos y subcapítulos)
      SELECT DISTINCT ON (lower(trim(e->>'codigo'))) e, ord FROM jsonb_array_elements(coalesce(p->'partidas', '[]'::jsonb)) WITH ORDINALITY AS a(e, ord)
       WHERE coalesce(trim(e->>'codigo'), '') <> '' AND coalesce(trim(e->>'descripcion'), '') <> '' ORDER BY lower(trim(e->>'codigo')), ord),
    ins AS (
      INSERT INTO partidas (codigo, descripcion, descripcion_larga, unidad, precio, material_pct, jornadas_ud, familia, fuente, fuente_ref, anio, cliente_id,
                            capitulo, precio_mo, precio_mat, precio_maq, precio_aux, horas_mo, descompuesto)
      SELECT left(trim(e->>'codigo'), 30), left(trim(e->>'descripcion'), 300), nullif(left(e->>'descripcion_larga', 6000), ''),
             coalesce(nullif(left(e->>'unidad', 12), ''), 'ud'), nullif(e->>'precio', '')::numeric,
             coalesce(nullif(e->>'material_pct', '')::numeric, CASE WHEN nullif(e->>'precio', '')::numeric > 0 AND nullif(e->>'precio_mat', '') IS NOT NULL
                        THEN least(100, round((e->>'precio_mat')::numeric * 100 / (e->>'precio')::numeric, 2)) END, 40),
             coalesce(nullif(e->>'jornadas_ud', '')::numeric, round(nullif(e->>'horas_mo', '')::numeric / 8, 3), 0),
             nullif(left(e->>'familia', 60), ''), p->>'fuente',
             CASE WHEN p->>'fuente' = 'r4' THEN NULL ELSE nullif(left(trim(p->>'fuente_ref'), 120), '') END,
             CASE WHEN p->>'fuente' = 'libro' THEN (p->>'anio')::int END,
             CASE WHEN p->>'fuente' = 'proyecto' THEN nullif(p->>'cliente_id', '')::bigint END,
             nullif(left(e->>'capitulo', 80), ''), nullif(e->>'precio_mo', '')::numeric, nullif(e->>'precio_mat', '')::numeric,
             nullif(e->>'precio_maq', '')::numeric, nullif(e->>'precio_aux', '')::numeric, nullif(e->>'horas_mo', '')::numeric,
             CASE WHEN jsonb_typeof(e->'descompuesto') = 'array' AND jsonb_array_length(e->'descompuesto') > 0 THEN e->'descompuesto' END
        FROM src ORDER BY ord
      ON CONFLICT (fuente, coalesce(anio, 0), lower(CASE WHEN fuente = 'proyecto' THEN coalesce(fuente_ref, '') ELSE '' END), lower(codigo)) DO UPDATE SET
        fuente_ref = coalesce(EXCLUDED.fuente_ref, partidas.fuente_ref),
        descripcion = EXCLUDED.descripcion, descripcion_larga = coalesce(EXCLUDED.descripcion_larga, partidas.descripcion_larga),
        unidad = EXCLUDED.unidad, precio = coalesce(EXCLUDED.precio, partidas.precio), familia = coalesce(EXCLUDED.familia, partidas.familia),
        cliente_id = coalesce(EXCLUDED.cliente_id, partidas.cliente_id), capitulo = coalesce(EXCLUDED.capitulo, partidas.capitulo),
        precio_mo = coalesce(EXCLUDED.precio_mo, partidas.precio_mo), precio_mat = coalesce(EXCLUDED.precio_mat, partidas.precio_mat),
        precio_maq = coalesce(EXCLUDED.precio_maq, partidas.precio_maq), precio_aux = coalesce(EXCLUDED.precio_aux, partidas.precio_aux),
        horas_mo = coalesce(EXCLUDED.horas_mo, partidas.horas_mo), descompuesto = coalesce(EXCLUDED.descompuesto, partidas.descompuesto),
        material_pct = CASE WHEN EXCLUDED.precio_mat IS NOT NULL THEN EXCLUDED.material_pct ELSE partidas.material_pct END,
        jornadas_ud = CASE WHEN EXCLUDED.horas_mo IS NOT NULL THEN EXCLUDED.jornadas_ud ELSE partidas.jornadas_ud END,
        activo = true, updated_at = now()
      RETURNING (xmax = 0) AS nuevo)
    SELECT count(*) FILTER (WHERE nuevo), count(*) FILTER (WHERE NOT nuevo) INTO n_new, n_upd FROM ins;
    -- % material y jornadas puestos a mano en la fila: mandan sobre lo calculado
    UPDATE partidas pt SET material_pct = coalesce(nullif(e->>'material_pct', '')::numeric, pt.material_pct),
                           jornadas_ud = coalesce(nullif(e->>'jornadas_ud', '')::numeric, pt.jornadas_ud)
      FROM jsonb_array_elements(coalesce(p->'partidas', '[]'::jsonb)) e
     WHERE (nullif(e->>'material_pct', '') IS NOT NULL OR nullif(e->>'jornadas_ud', '') IS NOT NULL)
       AND pt.fuente = p->>'fuente' AND coalesce(pt.anio, 0) = coalesce(CASE WHEN p->>'fuente' = 'libro' THEN (p->>'anio')::int END, 0)
       AND lower(CASE WHEN pt.fuente = 'proyecto' THEN coalesce(pt.fuente_ref, '') ELSE '' END)
           = lower(CASE WHEN p->>'fuente' = 'proyecto' THEN coalesce(nullif(left(trim(p->>'fuente_ref'), 120), ''), '') ELSE '' END)
       AND lower(pt.codigo) = lower(left(trim(e->>'codigo'), 30));
    IF p->>'fuente' = 'libro' AND coalesce(p->>'desactivar_anteriores', '') = 'true' THEN
      UPDATE partidas SET activo = false, updated_at = now() WHERE fuente = 'libro' AND anio < (p->>'anio')::int AND activo;
    END IF;
    INSERT INTO eventos (agente, texto) VALUES ('DIRECCION', 'Base de partidas · ' || CASE p->>'fuente' WHEN 'libro' THEN 'libro de la construcción ' || (p->>'anio')
      WHEN 'proyecto' THEN 'proyecto ' || coalesce(p->>'fuente_ref', '') ELSE 'R4' END || ': ' || n_new || ' nuevas y ' || n_upd || ' actualizadas.');
    RETURN jsonb_build_object('ok', true, 'nuevas', n_new, 'actualizadas', n_upd);

  ELSIF v_op = 'partidas_buscar' THEN       -- buscador de la base (código o texto, sin tildes)
    IF NOT r4_puede(v_rol, 'ver_presupuestos') THEN RETURN sin_permiso; END IF;
    q := regexp_replace(trim(translate(lower(left(coalesce(p->>'q', ''), 120)), 'áéíóúàèìòùäëïöüâêîôûñç', 'aeiouaeiouaeiouaeiounc')), '[[:space:]]+', ' ', 'g');
    q := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
    RETURN jsonb_build_object('ok', true, 'partidas', (SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM (
      SELECT pt.id, pt.codigo, pt.descripcion, left(pt.descripcion_larga, 3500) AS descripcion_larga, pt.unidad, pt.precio, pt.material_pct, pt.jornadas_ud,
             pt.familia, pt.fuente, pt.fuente_ref, pt.anio, pt.cliente_id, pt.activo, pt.capitulo, pt.precio_mo, pt.precio_mat, pt.precio_maq, pt.precio_aux,
             pt.horas_mo, pt.descompuesto
        FROM partidas pt
       WHERE (coalesce(p->>'fuente', '') = '' OR pt.fuente = p->>'fuente')
         AND (nullif(p->>'anio', '') IS NULL OR pt.anio = (p->>'anio')::int)
         AND (nullif(p->>'cliente_id', '') IS NULL OR pt.cliente_id = (p->>'cliente_id')::bigint)
         AND (nullif(p->>'fuente_ref', '') IS NULL OR lower(pt.fuente_ref) = lower(p->>'fuente_ref'))
         AND (nullif(p->>'capitulo', '') IS NULL OR pt.capitulo = p->>'capitulo')
         AND (nullif(p->>'familia', '') IS NULL OR pt.familia = p->>'familia')
         AND (pt.activo OR coalesce(p->>'inactivas', '') = 'true')
         AND NOT EXISTS (SELECT 1 FROM unnest(string_to_array(q, ' ')) w WHERE w <> '' AND translate(lower(pt.codigo || ' ' || pt.descripcion || ' '
               || coalesce(pt.familia, '') || ' ' || coalesce(pt.descripcion_larga, '')), 'áéíóúàèìòùäëïöüâêîôûñç', 'aeiouaeiouaeiouaeiounc') NOT LIKE '%' || w || '%')
       ORDER BY (lower(pt.codigo) = q) DESC, pt.fuente, pt.anio DESC NULLS LAST, CASE WHEN pt.fuente = 'libro' THEN pt.id END, pt.codigo
       LIMIT CASE WHEN nullif(p->>'familia', '') IS NOT NULL OR nullif(p->>'capitulo', '') IS NOT NULL THEN 400 ELSE 80 END) t));

  ELSIF v_op = 'presupuesto_get' THEN
    IF NOT r4_puede(v_rol, 'ver_presupuestos') THEN RETURN sin_permiso; END IF;
    x := r4_presupuesto_json(v_id, true);
    IF x IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'presupuesto no encontrado'); END IF;
    RETURN jsonb_build_object('ok', true, 'presupuesto', x);

  ELSIF v_op = 'presupuesto_set' THEN
    IF NOT r4_puede(v_rol, 'presupuestos') THEN RETURN sin_permiso; END IF;
    IF v_id IS NULL AND EXISTS (SELECT 1 FROM presupuestos WHERE lower(codigo) = lower(trim(coalesce(p->>'codigo', '')))) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ya existe un presupuesto con el nº ' || trim(p->>'codigo'));
    END IF;
    IF v_id IS NULL AND nullif(p->>'ampliacion_de', '') IS NOT NULL THEN   -- ampliación de un presupuesto aceptado: R4-26085-A1, -A2…
      SELECT * INTO pr2 FROM presupuestos WHERE id = (p->>'ampliacion_de')::bigint;
      IF NOT FOUND OR pr2.estado <> 'aceptado' OR pr2.obra_id IS NULL OR pr2.ampliacion_de IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'error', 'solo se amplía un presupuesto aceptado que ya tiene obra');
      END IF;
      q := pr2.codigo || '-A' || (SELECT coalesce(max(substring(codigo FROM '-A([0-9]+)$')::int), 0) + 1 FROM presupuestos WHERE ampliacion_de = pr2.id);
    END IF;
    IF v_id IS NULL THEN
      INSERT INTO presupuestos (codigo, titulo, cliente_id, oportunidad_id, ubicacion, ajuste_pct, notas, origen, created_by,
                                fecha, cabecera, autor, gg_pct, bi_pct, iva_pct, validez_dias, condiciones, ampliacion_de)
      VALUES (coalesce(q, nullif(left(trim(p->>'codigo'), 40), ''), r4_siguiente_serie()), left(trim(p->>'titulo'), 200),
              coalesce(nullif(p->>'cliente_id', '')::bigint, pr2.cliente_id),
              CASE WHEN pr2.id IS NULL THEN nullif(p->>'oportunidad_id', '')::bigint END, coalesce(nullif(left(p->>'ubicacion', 200), ''), pr2.ubicacion),
              coalesce(nullif(p->>'ajuste_pct', '')::numeric, 0), nullif(left(p->>'notas', 2000), ''),
              coalesce(nullif(p->>'origen', ''), 'plataforma'), v_quien,
              coalesce(nullif(p->>'fecha', '')::date, (now() AT TIME ZONE 'Europe/Madrid')::date),
              nullif(left(p->>'cabecera', 200), ''), nullif(left(p->>'autor', 200), ''),
              coalesce(nullif(p->>'gg_pct', '')::numeric, r4_cfg_num('presupuesto_gg'), 0),
              coalesce(nullif(p->>'bi_pct', '')::numeric, r4_cfg_num('presupuesto_bi'), 0),
              coalesce(nullif(p->>'iva_pct', '')::numeric, r4_cfg_num('presupuesto_iva'), 21),
              coalesce(nullif(p->>'validez_dias', '')::int, r4_cfg_num('presupuesto_validez')::int, 30),
              coalesce(nullif(left(p->>'condiciones', 4000), ''), (SELECT valor FROM r4_config WHERE clave = 'presupuesto_condiciones')), pr2.id)
      RETURNING * INTO pr;
      IF pr.oportunidad_id IS NOT NULL THEN   -- la solicitud pasa a «presupuesto» (pendiente hasta que se envíe)
        UPDATE oportunidades SET etapa = 'presupuesto', updated_at = now() WHERE id = pr.oportunidad_id AND etapa IN ('nuevo', 'contactado', 'visita');
      END IF;
    ELSE
      UPDATE presupuestos SET titulo = coalesce(nullif(left(trim(p->>'titulo'), 200), ''), titulo),
             cliente_id = CASE WHEN p ? 'cliente_id' THEN nullif(p->>'cliente_id', '')::bigint ELSE cliente_id END,
             ubicacion = CASE WHEN p ? 'ubicacion' THEN nullif(left(p->>'ubicacion', 200), '') ELSE ubicacion END,
             ajuste_pct = coalesce(nullif(p->>'ajuste_pct', '')::numeric, ajuste_pct),
             notas = CASE WHEN p ? 'notas' THEN nullif(left(p->>'notas', 2000), '') ELSE notas END,
             fecha = coalesce(nullif(p->>'fecha', '')::date, fecha),
             cabecera = CASE WHEN p ? 'cabecera' THEN nullif(left(p->>'cabecera', 200), '') ELSE cabecera END,
             autor = CASE WHEN p ? 'autor' THEN nullif(left(p->>'autor', 200), '') ELSE autor END,
             gg_pct = coalesce(nullif(p->>'gg_pct', '')::numeric, gg_pct), bi_pct = coalesce(nullif(p->>'bi_pct', '')::numeric, bi_pct),
             iva_pct = coalesce(nullif(p->>'iva_pct', '')::numeric, iva_pct), validez_dias = coalesce(nullif(p->>'validez_dias', '')::int, validez_dias),
             condiciones = CASE WHEN p ? 'condiciones' THEN nullif(left(p->>'condiciones', 4000), '') ELSE condiciones END,
             updated_at = now()
       WHERE id = v_id AND estado IN ('borrador','enviado') RETURNING * INTO pr;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'solo se editan presupuestos en borrador o enviados'); END IF;
    END IF;
    -- Capítulos → partidas → mediciones. Compatibilidad: «lineas» sueltas (ATLAS) van a un capítulo 1.
    caps := CASE WHEN jsonb_typeof(p->'capitulos') = 'array' THEN p->'capitulos'
                 WHEN jsonb_typeof(p->'lineas') = 'array' THEN jsonb_build_array(jsonb_build_object('numero', '1', 'titulo', '', 'lineas', p->'lineas')) END;
    IF caps IS NOT NULL THEN
      DELETE FROM presupuesto_capitulos WHERE presupuesto_id = pr.id;
      DELETE FROM presupuesto_lineas WHERE presupuesto_id = pr.id;
      FOR cap, ci IN SELECT t.c, t.ord FROM jsonb_array_elements(caps) WITH ORDINALITY AS t(c, ord) LOOP
        INSERT INTO presupuesto_capitulos (presupuesto_id, orden, numero, titulo, memoria, faltas)
        VALUES (pr.id, ci::int, coalesce(nullif(left(trim(cap->>'numero'), 20), ''), ci::text), left(trim(coalesce(cap->>'titulo', '')), 200),
                nullif(left(cap->>'memoria', 8000), ''), nullif(left(cap->>'faltas', 2000), ''))
        RETURNING id INTO cap_id;
        INSERT INTO presupuesto_lineas (presupuesto_id, capitulo_id, orden, partida_id, codigo, descripcion, descripcion_larga, unidad,
                                        cantidad, precio, material_pct, jornadas_ud, mediciones, desglose)
        SELECT pr.id, cap_id, (ci * 1000 + ord)::int, nullif(l->>'partida_id', '')::bigint, nullif(left(trim(l->>'codigo'), 30), ''),
               left(trim(coalesce(l->>'descripcion', '')), 300), nullif(left(l->>'descripcion_larga', 6000), ''),
               coalesce(nullif(left(l->>'unidad', 12), ''), 'ud'), coalesce(nullif(l->>'cantidad', '')::numeric, 0),
               coalesce(nullif(l->>'precio', '')::numeric, 0), coalesce(nullif(l->>'material_pct', '')::numeric, 0),
               coalesce(nullif(l->>'jornadas_ud', '')::numeric, 0),
               CASE WHEN jsonb_typeof(l->'mediciones') = 'array' AND jsonb_array_length(l->'mediciones') > 0 THEN l->'mediciones' END,
               CASE WHEN jsonb_typeof(l->'desglose') = 'object' THEN l->'desglose' END
          FROM jsonb_array_elements(coalesce(cap->'lineas', '[]'::jsonb)) WITH ORDINALITY AS t(l, ord)
         WHERE coalesce(trim(l->>'descripcion'), '') <> '';
      END LOOP;
      -- Partidas del arquitecto/aparejador/ingeniero → base «proyecto» de ese cliente (referencia: el código del presupuesto)
      IF coalesce(p->>'registrar_partidas', '') = 'true' THEN
        INSERT INTO partidas (codigo, descripcion, descripcion_larga, unidad, precio, material_pct, jornadas_ud, familia, fuente, fuente_ref, cliente_id)
        SELECT DISTINCT ON (lower(l.codigo)) l.codigo, l.descripcion, l.descripcion_larga, l.unidad, nullif(l.precio, 0), l.material_pct, l.jornadas_ud,
               nullif(left(k.titulo, 60), ''), 'proyecto', pr.codigo, pr.cliente_id
          FROM presupuesto_lineas l JOIN presupuesto_capitulos k ON k.id = l.capitulo_id
         WHERE l.presupuesto_id = pr.id AND l.partida_id IS NULL AND coalesce(l.codigo, '') <> ''
         ORDER BY lower(l.codigo), l.orden
        ON CONFLICT (fuente, coalesce(anio, 0), lower(CASE WHEN fuente = 'proyecto' THEN coalesce(fuente_ref, '') ELSE '' END), lower(codigo)) DO UPDATE SET
          descripcion = EXCLUDED.descripcion, descripcion_larga = EXCLUDED.descripcion_larga, unidad = EXCLUDED.unidad,
          precio = coalesce(EXCLUDED.precio, partidas.precio), cliente_id = EXCLUDED.cliente_id, activo = true, updated_at = now();
        UPDATE presupuesto_lineas l SET partida_id = pt.id FROM partidas pt
         WHERE l.presupuesto_id = pr.id AND l.partida_id IS NULL AND pt.fuente = 'proyecto' AND pt.anio IS NULL
           AND lower(coalesce(pt.fuente_ref, '')) = lower(pr.codigo) AND lower(pt.codigo) = lower(l.codigo);
      END IF;
    END IF;
    IF v_id IS NULL THEN
      INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', CASE WHEN pr.ampliacion_de IS NOT NULL THEN 'Ampliación ' ELSE 'Presupuesto ' END || pr.codigo || ' creado' ||
        CASE WHEN pr.origen = 'xls' THEN ' desde mediciones (Excel)' WHEN pr.origen = 'bc3' THEN ' desde mediciones (BC3)' ELSE '' END || ': ' || pr.titulo || '.', 'presupuesto:' || pr.id);
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', pr.id, 'codigo', pr.codigo, 'totales', r4_presupuesto_totales(pr.id));

  ELSIF v_op = 'presupuesto_estado' THEN
    SELECT * INTO pr FROM presupuestos WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'presupuesto no encontrado'); END IF;
    IF p->>'estado' IN ('enviado','rechazado','borrador') THEN
      IF NOT r4_puede(v_rol, 'presupuestos') THEN RETURN sin_permiso; END IF;
      IF pr.estado = 'aceptado' THEN RETURN jsonb_build_object('ok', false, 'error', 'ya está aceptado y tiene obra'); END IF;
      UPDATE presupuestos SET estado = p->>'estado', updated_at = now() WHERE id = v_id;
      IF pr.oportunidad_id IS NOT NULL AND pr.ampliacion_de IS NULL THEN   -- el recorrido de la solicitud sigue al presupuesto
        IF p->>'estado' = 'rechazado' THEN
          UPDATE oportunidades SET etapa = 'perdido', motivo_perdida = 'Presupuesto ' || pr.codigo || ' no aceptado', updated_at = now()
           WHERE id = pr.oportunidad_id AND etapa IN ('nuevo', 'contactado', 'visita', 'presupuesto')
             AND NOT EXISTS (SELECT 1 FROM presupuestos x WHERE x.oportunidad_id = pr.oportunidad_id AND x.id <> pr.id AND x.estado IN ('borrador', 'enviado'));
        ELSE
          UPDATE oportunidades SET etapa = 'presupuesto', motivo_perdida = NULL, updated_at = now()
           WHERE id = pr.oportunidad_id AND (etapa IN ('nuevo', 'contactado', 'visita') OR (etapa = 'perdido' AND motivo_perdida LIKE 'Presupuesto % no aceptado'));
        END IF;
      END IF;
      RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', p->>'estado');
    ELSIF p->>'estado' = 'aceptado' THEN    -- Dirección aprueba: el presupuesto se «cuelga» en Obras
      IF NOT r4_puede(v_rol, 'aprobar') THEN RETURN sin_permiso; END IF;
      IF pr.estado = 'aceptado' THEN RETURN jsonb_build_object('ok', false, 'error', 'ya estaba aceptado'); END IF;
      IF pr.ampliacion_de IS NOT NULL THEN   -- ampliación: no abre obra, suma una extensión a la obra del presupuesto original
        SELECT * INTO pr2 FROM presupuestos WHERE id = pr.ampliacion_de;
        IF pr2.obra_id IS NULL OR NOT EXISTS (SELECT 1 FROM obras WHERE id = pr2.obra_id) THEN
          RETURN jsonb_build_object('ok', false, 'error', 'el presupuesto original no tiene obra abierta');
        END IF;
        tot := r4_presupuesto_totales(v_id);
        IF coalesce((tot->>'total')::numeric, 0) = 0 THEN
          RETURN jsonb_build_object('ok', false, 'error', 'la ampliación no tiene importe: añade sus partidas con precio antes de aceptarla');
        END IF;
        SELECT coalesce(max(linea), 0) + 1 INTO lin FROM obra_presupuestos WHERE obra_id = pr2.obra_id;
        INSERT INTO obra_presupuestos (obra_id, linea, version, importe, jornadas, material, motivo, created_by)
        VALUES (pr2.obra_id, lin, 0, (tot->>'total')::numeric, (tot->>'jornadas')::numeric, (tot->>'material')::numeric,
                left('Ampliación ' || pr.codigo || ' · ' || pr.titulo, 300), v_quien);
        UPDATE presupuestos SET estado = 'aceptado', obra_id = pr2.obra_id, updated_at = now() WHERE id = v_id;
        INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', 'Ampliación ' || pr.codigo || ' aceptada (' || (tot->>'total')
          || ' €): suma a la obra ' || pr2.codigo || ' como extensión ' || lin || '; plazo y planning recalculados.', 'obra:' || pr2.obra_id);
        RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', 'aceptado', 'obra_id', pr2.obra_id, 'ampliacion', true, 'linea', lin);
      END IF;
      IF EXISTS (SELECT 1 FROM obras WHERE lower(codigo) = lower(pr.codigo)) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'ya existe una obra con el código ' || pr.codigo);
      END IF;
      tot := r4_presupuesto_totales(v_id);
      INSERT INTO obras (codigo, titulo, cliente_id, oportunidad_id, ubicacion, presupuesto_id, fecha_inicio, created_by)
      VALUES (pr.codigo, pr.titulo, pr.cliente_id, pr.oportunidad_id, pr.ubicacion, pr.id, nullif(p->>'fecha_inicio', '')::date, v_quien)
      RETURNING * INTO o;
      INSERT INTO obra_presupuestos (obra_id, linea, version, importe, jornadas, material, motivo, created_by)
      VALUES (o.id, 0, 0, (tot->>'total')::numeric, (tot->>'jornadas')::numeric, (tot->>'material')::numeric, 'Presupuesto ' || pr.codigo || ' aceptado', v_quien);
      UPDATE presupuestos SET estado = 'aceptado', obra_id = o.id, updated_at = now() WHERE id = v_id;
      IF pr.oportunidad_id IS NOT NULL THEN
        UPDATE oportunidades SET etapa = 'aceptado', importe = (tot->>'total')::numeric, updated_at = now() WHERE id = pr.oportunidad_id;
      END IF;
      INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', 'Presupuesto ' || pr.codigo || ' aceptado (' || (tot->>'total')
        || ' €): obra abierta en Obras.', 'obra:' || o.id);
      RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', 'aceptado', 'obra_id', o.id);
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'estado no válido');
  END IF;
  RETURN NULL;
EXCEPTION WHEN data_exception OR integrity_constraint_violation THEN
  RETURN jsonb_build_object('ok', false, 'error', 'datos no válidos: ' || left(SQLERRM, 160));
END
$fn$;

-- ---------------------------------------------------------------------
-- 5) Puerta de la API (llamada por el flujo "R4 · API" desde la plataforma)
--    p = {op: summary | set_config | update_extraccion | set_etapa | update_inmueble | usuario_set | reenviar_wa | marcar_cliente | marcar_ignorado | auth_login, actor:{email, rol, via}, ...}
--    Si la respuesta lleva enviar_wa=true, n8n envía el WhatsApp y llama a r4_marcar_wa.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION r4_api(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  v_op   text   := coalesce(p->>'op', 'summary');
  v_id   bigint := nullif(p->>'id','')::bigint;
  k      text;
  v      text;
  m      mensajes%ROWTYPE;
  res    jsonb;
  gs     jsonb;
  v_txt  text;
  permitidas text[] := ARRAY['evolution_url','evolution_instancia','wa_destino_direccion','wa_campos','eco_activo','gmail_cuenta','plataforma_url',
                             'objetivo_beneficio','umbral_ci','coste_jornada_oficial','coste_jornada_peon','dias_nomina','correo_materiales','ventas_anuales_ref',
                             'presupuesto_ultimo','presupuesto_iva','presupuesto_gg','presupuesto_bi','presupuesto_validez','presupuesto_condiciones',
                             'empresa_nombre','empresa_cif','empresa_direccion','empresa_telefonos','empresa_email','empresa_web','solicitud_rechazo_texto',
                             'vehiculos_aviso_km','vehiculos_aviso_dias','vehiculos_aviso_wa'];
  v_actor text := lower(coalesce(p->'actor'->>'email', ''));
  v_via   text := coalesce(p->'actor'->>'via', '');
  v_rol   text;
  v_obj   text;
  v_cli   bigint;
  u       usuarios%ROWTYPE;
  ce      certificaciones%ROWTYPE;
BEGIN
  -- Alta/entrada con Google: solo la llama Vercel desde el callback (no está en la lista blanca del navegador)
  IF v_op = 'auth_login' THEN
    RETURN r4_auth_login(p);
  END IF;

  -- Autorización: el rol se lee en cada petición, así un cambio o bloqueo de Dirección es inmediato
  IF v_via = 'password' THEN
    v_rol := 'direccion';                       -- acceso de emergencia con contraseña de Dirección
  ELSIF v_actor = '' THEN
    RETURN jsonb_build_object('ok', false, 'auth', false, 'error', 'petición sin usuario');
  ELSE
    SELECT * INTO u FROM usuarios WHERE email = v_actor AND estado = 'activo';
    v_rol := u.rol;
    IF v_rol IS NULL OR v_rol = 'pendiente' THEN
      RETURN jsonb_build_object('ok', false, 'auth', false, 'error', 'acceso pendiente o retirado por Dirección');
    END IF;
  END IF;
  -- Clientes: solo su portal y dar conformidad a sus certificaciones
  IF v_rol = 'cliente' THEN
    IF u.cliente_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'auth', false, 'error', 'tu cuenta aún no está vinculada a una ficha de cliente');
    END IF;
    IF v_op = 'summary' THEN
      RETURN jsonb_build_object('ok', true, 'data', jsonb_build_object('portal', r4_portal(u.cliente_id),
        'yo', jsonb_build_object('email', v_actor, 'rol', v_rol, 'via', v_via, 'nombre', u.nombre)));
    ELSIF v_op = 'cert_conforme' THEN
      SELECT c.* INTO ce FROM certificaciones c JOIN obras o ON o.id = c.obra_id
       WHERE c.id = v_id AND o.cliente_id = u.cliente_id AND c.estado = 'enviada';
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'certificación no disponible para conformar'); END IF;
      UPDATE certificaciones SET estado = 'conforme', conforme_por = 'Cliente (' || v_actor || ')', conforme_at = now(), updated_at = now()
       WHERE id = v_id AND estado = 'enviada';
      IF ce.tipo = 'final' THEN UPDATE obras SET estado = 'terminada', updated_at = now() WHERE id = ce.obra_id; END IF;
      INSERT INTO eventos (agente, nivel, texto, ref) VALUES ('CLIENTE', 'info', 'El cliente ' || coalesce(u.nombre, v_actor)
        || ' da su conformidad a la certificación ' || ce.tipo || ' nº ' || ce.numero || ' de la obra '
        || (SELECT codigo FROM obras WHERE id = ce.obra_id) || ': lista para facturar.', 'obra:' || ce.obra_id);
      RETURN jsonb_build_object('ok', true, 'id', v_id, 'estado', 'conforme');
    ELSIF v_op = 'presupuesto_get' THEN
      IF NOT EXISTS (SELECT 1 FROM presupuestos WHERE id = v_id AND cliente_id = u.cliente_id AND estado IN ('enviado','aceptado')) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'presupuesto no disponible');
      END IF;
      RETURN jsonb_build_object('ok', true, 'presupuesto', r4_presupuesto_json(v_id, false));
    END IF;
    RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'operación no disponible en el portal de cliente');
  END IF;

  IF v_op IN ('set_config', 'usuario_set') AND v_rol <> 'direccion' THEN
    RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'solo Dirección puede hacer este cambio');
  END IF;
  IF v_op IN ('update_extraccion','set_etapa','update_inmueble','reenviar_wa','marcar_cliente','marcar_ignorado')
     AND NOT r4_puede(v_rol, 'crm') THEN
    RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'tu rol es de solo lectura');
  END IF;

  IF v_op = 'summary' THEN
    res := r4_summary();
    IF NOT r4_puede(v_rol, 'crm') THEN   -- encargado y colaborador: nada del CRM ni de la Bandeja
      res := res - 'mensajes' - 'clientes' - 'oportunidades' - 'inmuebles' - 'serie_mensajes'
             || jsonb_build_object('kpis', '{}'::jsonb, 'canales', '{}'::jsonb);
    END IF;
    IF r4_puede(v_rol, 'crm') THEN   -- recorrido de cada solicitud: su último presupuesto y la obra que abrió (v1.9)
      res := jsonb_set(res, '{oportunidades}', (
        SELECT coalesce(jsonb_agg(t.e || jsonb_build_object('pres_id', pr.id, 'pres_codigo', pr.codigo, 'pres_estado', pr.estado, 'pres_fecha', pr.fecha,
                 'obra_id', (SELECT ob.id FROM obras ob WHERE ob.oportunidad_id = (t.e->>'id')::bigint ORDER BY ob.id DESC LIMIT 1)) ORDER BY t.ord), '[]'::jsonb)
          FROM jsonb_array_elements(res->'oportunidades') WITH ORDINALITY AS t(e, ord)
          LEFT JOIN LATERAL (SELECT p2.id, p2.codigo, p2.estado, p2.fecha FROM presupuestos p2
                              WHERE p2.oportunidad_id = (t.e->>'id')::bigint AND p2.ampliacion_de IS NULL ORDER BY p2.updated_at DESC LIMIT 1) pr ON true));
    END IF;
    IF NOT (r4_puede(v_rol, 'costes') OR r4_puede(v_rol, 'personal')) THEN
      res := jsonb_set(res, '{config}', (res->'config') - 'coste_jornada_oficial' - 'coste_jornada_peon' - 'ventas_anuales_ref'
                                         - 'objetivo_beneficio' - 'umbral_ci' - 'dias_nomina');
    END IF;
    IF v_rol <> 'direccion' THEN
      -- Solo Dirección ve solicitudes de acceso y los datos completos de integración
      res := res || jsonb_build_object(
        'eventos', coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(res->'eventos') e WHERE coalesce(e->>'ref','') NOT LIKE 'usuario:%'), '[]'::jsonb),
        'config', (res->'config') || jsonb_build_object(
          'evolution_url', CASE WHEN coalesce(res->'config'->>'evolution_url','') <> '' THEN 'configurada' ELSE '' END,
          'wa_destino_direccion', CASE WHEN coalesce(res->'config'->>'wa_destino_direccion','') <> '' THEN '•••' || right(res->'config'->>'wa_destino_direccion', 3) ELSE '' END));
    END IF;
    gs := r4_gestion_summary(v_rol);
    IF NOT r4_puede(v_rol, 'agenda_todos') AND jsonb_array_length(coalesce(gs->'agenda', '[]'::jsonb)) > 0 THEN
      gs := jsonb_set(gs, '{agenda}', (SELECT coalesce(jsonb_agg(CASE WHEN e->>'tipo' = 'personal' AND e->>'usuario_email' <> lower(v_actor)
               THEN e || jsonb_build_object('titulo', 'Ocupado (personal)', 'lugar', NULL, 'notas', NULL, 'cliente_id', NULL, 'cliente_nombre', NULL, 'obra_id', NULL, 'oportunidad_id', NULL)
               ELSE e END ORDER BY ord), '[]'::jsonb)
        FROM jsonb_array_elements(gs->'agenda') WITH ORDINALITY AS t(e, ord)));
    END IF;
    RETURN jsonb_build_object('ok', true, 'data', res || gs || jsonb_build_object(
      'yo', jsonb_build_object('email', v_actor, 'rol', v_rol, 'via', v_via),
      'usuarios', CASE WHEN v_rol = 'direccion' THEN (
        SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY (t.estado = 'pendiente') DESC, t.created_at DESC), '[]'::jsonb) FROM (
          SELECT u2.email, u2.nombre, u2.foto, u2.rol, u2.estado, u2.solicitud, u2.cliente_id, u2.aprobado_por, u2.aprobado_at,
                 u2.ultimo_acceso, u2.accesos, u2.created_at, u2.telefono,
                 (SELECT c.id FROM clientes c WHERE lower(c.email) = u2.email ORDER BY c.id LIMIT 1) AS cliente_sugerido
            FROM usuarios u2) t)
      ELSE NULL END));

  ELSIF v_op = 'doc_permiso' THEN       -- /api/doc: rol vigente, límite de lecturas con IA por hora y registro
    IF NOT r4_puede(v_rol, 'costes_obra') THEN RETURN jsonb_build_object('ok', false, 'forbidden', true, 'error', 'tu rol no registra facturas'); END IF;
    IF (SELECT count(*) FROM eventos WHERE agente = 'DOC' AND ref = 'usuario:' || coalesce(nullif(v_actor, ''), 'direccion')
          AND created_at > now() - interval '1 hour') >= 60 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'límite de 60 lecturas por hora: espera un poco');
    END IF;
    INSERT INTO eventos (agente, texto, ref) VALUES ('DOC', 'Lectura de documento con IA: ' || left(coalesce(p->>'nombre', 'documento'), 80), 'usuario:' || coalesce(nullif(v_actor, ''), 'direccion'));
    RETURN jsonb_build_object('ok', true, 'rol', v_rol);

  ELSIF v_op = 'usuario_set' THEN
    v_obj := lower(coalesce(p->>'email', ''));
    IF v_obj = v_actor AND (p ? 'rol' OR p ? 'estado') THEN RETURN jsonb_build_object('ok', false, 'error', 'no puedes cambiar tu propio acceso'); END IF;   -- su WhatsApp sí
    SELECT * INTO u FROM usuarios WHERE email = v_obj;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'usuario no encontrado'); END IF;
    -- Un cliente siempre va vinculado a su ficha del CRM (la elegida o la que coincide por email)
    IF coalesce(nullif(p->>'rol', ''), u.rol) = 'cliente' THEN
      v_cli := coalesce(nullif(p->>'cliente_id', '')::bigint, u.cliente_id, (SELECT id FROM clientes WHERE lower(email) = v_obj ORDER BY id LIMIT 1));
      IF v_cli IS NULL OR NOT EXISTS (SELECT 1 FROM clientes WHERE id = v_cli) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'elige la ficha de cliente del CRM que verá esta cuenta');
      END IF;
    END IF;
    IF p ? 'telefono' AND nullif(regexp_replace(coalesce(p->>'telefono', ''), '[^0-9]', '', 'g'), '') IS NOT NULL THEN
      IF length(r4_tel_norm(p->>'telefono')) NOT BETWEEN 10 AND 15 THEN RETURN jsonb_build_object('ok', false, 'error', 'teléfono no válido: 9 cifras, o con su prefijo internacional'); END IF;
      SELECT coalesce(nullif(x.nombre, ''), x.email) INTO v_txt FROM usuarios x WHERE x.email <> v_obj AND r4_tel_norm(x.telefono) = r4_tel_norm(p->>'telefono') LIMIT 1;
      IF v_txt IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'ese teléfono ya es el de ' || v_txt || ': ATLAS no sabría quién le escribe'); END IF;
    END IF;
    UPDATE usuarios SET
      rol    = CASE WHEN p->>'rol' IN ('direccion','tecnico','comercial','administracion','encargado','colaborador','cliente') THEN p->>'rol' ELSE rol END,
      cliente_id = CASE WHEN coalesce(nullif(p->>'rol', ''), rol) = 'cliente' THEN v_cli ELSE NULL END,
      estado = CASE WHEN p->>'estado' IN ('activo','bloqueado') THEN p->>'estado' ELSE estado END,
      telefono = CASE WHEN p ? 'telefono' THEN nullif(regexp_replace(coalesce(p->>'telefono', ''), '[^0-9+]', '', 'g'), '') ELSE telefono END,
      aprobado_por = CASE WHEN p->>'estado' = 'activo' AND u.estado <> 'activo' THEN coalesce(nullif(v_actor,''), 'direccion') ELSE aprobado_por END,
      aprobado_at  = CASE WHEN p->>'estado' = 'activo' AND u.estado <> 'activo' THEN now() ELSE aprobado_at END,
      updated_at = now()
    WHERE email = v_obj RETURNING * INTO u;
    IF u.estado = 'activo' AND u.rol = 'pendiente' THEN
      UPDATE usuarios SET rol = 'colaborador' WHERE email = v_obj RETURNING * INTO u;
    END IF;
    INSERT INTO eventos (agente, nivel, texto, ref)
    VALUES ('DIRECCION', CASE WHEN u.estado = 'bloqueado' THEN 'warn' ELSE 'info' END,
            'Acceso de ' || coalesce(u.nombre, u.email) || ': ' || u.estado || ' · rol ' || u.rol || ' (por ' || coalesce(nullif(v_actor,''), 'Dirección') || ').',
            'usuario:' || v_obj);
    RETURN jsonb_build_object('ok', true, 'email', u.email, 'rol', u.rol, 'estado', u.estado);

  ELSIF v_op = 'set_config' THEN
    FOR k, v IN SELECT * FROM jsonb_each_text(coalesce(p->'config', '{}'::jsonb)) LOOP
      IF k = ANY (permitidas) THEN
        INSERT INTO r4_config (clave, valor) VALUES (k, left(trim(coalesce(v,'')), CASE WHEN k = 'presupuesto_condiciones' THEN 4000 WHEN k = 'solicitud_rechazo_texto' THEN 2000 ELSE 500 END))
        ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, updated_at = now();
      END IF;
    END LOOP;
    INSERT INTO eventos (agente, texto) VALUES ('DIRECCION', 'Configuración de integraciones actualizada desde la plataforma.');
    RETURN jsonb_build_object('ok', true, 'config', r4_cfg());

  ELSIF v_op = 'update_extraccion' THEN
    UPDATE mensajes SET extraccion = coalesce(extraccion, '{}'::jsonb) || coalesce(p->'extraccion', '{}'::jsonb)
     WHERE id = v_id RETURNING * INTO m;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'mensaje no encontrado'); END IF;
    IF m.cliente_id IS NOT NULL THEN
      UPDATE clientes SET
        nombre   = coalesce(nullif(p->'extraccion'->>'nombre',''), nombre),
        empresa  = coalesce(nullif(p->'extraccion'->>'empresa',''), empresa),
        email    = coalesce(lower(nullif(p->'extraccion'->>'email','')), email),
        telefono = coalesce(nullif(regexp_replace(coalesce(p->'extraccion'->>'telefono',''), '[^0-9+]', '', 'g'),''), telefono),
        updated_at = now()
      WHERE id = m.cliente_id;
    END IF;
    INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', 'Datos corregidos a mano en el mensaje #' || v_id || '.', 'mensaje:' || v_id);
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'set_etapa' THEN
    UPDATE oportunidades SET etapa = p->>'etapa',
           motivo_perdida = CASE WHEN p->>'etapa' = 'perdido' THEN nullif(left(trim(coalesce(p->>'motivo','')), 300), '') ELSE NULL END,
           updated_at = now() WHERE id = v_id;
    INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', 'Oportunidad #' || v_id || ' movida a «' || (p->>'etapa') || '»'
           || CASE WHEN p->>'etapa' = 'perdido' AND coalesce(p->>'motivo','') <> '' THEN ' · motivo: ' || left(p->>'motivo', 120) ELSE '' END || '.', 'oportunidad:' || v_id);
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'update_inmueble' THEN
    UPDATE inmuebles SET
      anio_construccion = CASE WHEN coalesce(p->>'anio_construccion','') ~ '^[0-9]{4}$' THEN (p->>'anio_construccion')::int ELSE anio_construccion END,
      tipo_estructura   = coalesce(nullif(left(trim(coalesce(p->>'tipo_estructura','')), 120), ''), tipo_estructura),
      iee_fecha         = CASE WHEN coalesce(p->>'iee_fecha','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN (p->>'iee_fecha')::date ELSE iee_fecha END,
      updated_at        = now()
    WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'inmueble no encontrado'); END IF;
    INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', 'Datos del inmueble #' || v_id || ' actualizados (año, estructura o IEE).', 'inmueble:' || v_id);
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op = 'marcar_ignorado' THEN
    UPDATE mensajes SET es_cliente = false, estado = 'ignorado' WHERE id = v_id;
    INSERT INTO eventos (agente, texto, ref) VALUES ('DIRECCION', 'Mensaje #' || v_id || ' marcado como no cliente.', 'mensaje:' || v_id);
    RETURN jsonb_build_object('ok', true, 'id', v_id);

  ELSIF v_op IN ('reenviar_wa', 'marcar_cliente') THEN
    SELECT * INTO m FROM mensajes WHERE id = v_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'mensaje no encontrado'); END IF;
    res := r4_aplicar_extraccion(jsonb_build_object(
             'id', v_id,
             'extraccion', coalesce(m.extraccion, '{}'::jsonb)
                           || jsonb_build_object('es_cliente', true)
                           || coalesce(p->'extraccion', '{}'::jsonb)));
    RETURN res || jsonb_build_object('enviar_wa', coalesce((res->'wa'->>'activo')::boolean, false));

  END IF;

  res := r4_gestion(p, v_rol, v_actor);   -- obras, partes, costes, almacén, certificaciones, presupuestos
  IF res IS NOT NULL THEN RETURN res; END IF;
  RETURN jsonb_build_object('ok', false, 'error', 'operación desconocida: ' || v_op);
END
$fn$;

-- ---------------------------------------------------------------------
-- 6) ATLAS para el equipo (WhatsApp interno): agenda y tareas de obra por texto o audio (v1.9)
--    La llama el flujo n8n «R4 · ATLAS equipo» con SELECT r4_atlas(<json>::jsonb). No pasa por el navegador.
--    p = {op:'contexto', telefono}                       → quién escribe, qué día es y qué obras hay (para el prompt de la IA)
--    p = {telefono, accion:{tipo, ...}}                  → ejecuta y devuelve {respuesta (texto para WhatsApp), imagen (agenda del día)}
--    tipos: cita_crear · agenda_consultar · cita_cancelar · tarea_crear · tareas_consultar · tarea_hecha · ayuda
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION r4_fecha_es(d date) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT (ARRAY['lun','mar','mié','jue','vie','sáb','dom'])[extract(isodow FROM d)::int] || ' ' || extract(day FROM d)::int || ' '
      || (ARRAY['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'])[extract(month FROM d)::int]
$fn$;

-- Teléfono comparable: solo cifras, sin «00» delante; los de 9 cifras son españoles (34…). Así +44…600000001 no pasa por el 600000001 de R4.
CREATE OR REPLACE FUNCTION r4_tel_norm(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT CASE WHEN length(d) = 9 THEN '34' || d ELSE d END
    FROM (SELECT regexp_replace(regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g'), '^00', '') AS d) x
$fn$;

CREATE OR REPLACE FUNCTION r4_atlas(p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  v_tel   text := r4_tel_norm(p->>'telefono');
  a       jsonb := coalesce(p->'accion', '{}'::jsonb);
  v_tipo  text := coalesce(a->>'tipo', '');
  hoy     date := (now() AT TIME ZONE 'Europe/Madrid')::date;
  u       usuarios%ROWTYPE;
  u2      usuarios%ROWTYPE;
  o       obras%ROWTYPE;
  ag      agenda%ROWTYPE;
  v_fecha date;
  v_hasta date;
  v_ini   timestamptz;
  v_todo  boolean;
  v_txt   text;
  v_obra  text;
  n       int;
  k       int;
  r       record;
  filas   jsonb := '[]'::jsonb;
  lineas  text := '';
  v_veh   bigint;
  vh      vehiculos%ROWTYPE;
  v_cab   text;
  ayuda   text := E'Soy ATLAS. Puedo llevarte la agenda, las tareas de obra y los vehículos:\n• «Apunta visita con el arquitecto mañana a las 9:30 en Son Ferriol»\n• «¿Qué tengo hoy?» · «Agenda de la semana»\n• «Anula la cita de mañana a las 9:30»\n• «Tarea para la obra 36: llevar dos borriquetas»\n• «¿Qué tareas tiene la obra 36?» · «Hecha la 2 de la obra 36»\n• «¿Cómo están los vehículos?» · «La 1234 ABC tiene 85.300 km»';
  dice    text;
BEGIN
  IF length(v_tel) < 10 THEN RETURN jsonb_build_object('ok', true, 'equipo', false); END IF;
  SELECT * INTO u FROM usuarios
   WHERE estado = 'activo' AND rol IN ('direccion','tecnico','comercial','administracion','encargado')
     AND r4_tel_norm(telefono) = v_tel
   ORDER BY (rol = 'direccion') DESC, email LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'equipo', false); END IF;   -- no es del equipo: lo atiende ATLAS de clientes

  IF coalesce(p->>'op', '') = 'contexto' THEN
    RETURN jsonb_build_object('ok', true, 'equipo', true,
      'usuario', jsonb_build_object('email', u.email, 'nombre', coalesce(nullif(u.nombre, ''), u.email), 'rol', u.rol),
      'hoy', to_char(hoy, 'YYYY-MM-DD'), 'dia_semana', (ARRAY['lunes','martes','miércoles','jueves','viernes','sábado','domingo'])[extract(isodow FROM hoy)::int],
      'hora', to_char(now() AT TIME ZONE 'Europe/Madrid', 'HH24:MI'),
      'obras', (SELECT coalesce(jsonb_agg(jsonb_build_object('codigo', x.codigo, 'titulo', x.titulo) ORDER BY x.id DESC), '[]'::jsonb)
                  FROM (SELECT id, codigo, titulo FROM obras WHERE estado IN ('planificada','en_curso','parada') ORDER BY id DESC LIMIT 40) x),
      'personas', (SELECT coalesce(jsonb_agg(coalesce(nullif(x.nombre, ''), x.email) ORDER BY x.nombre), '[]'::jsonb)
                     FROM usuarios x WHERE x.estado = 'activo' AND x.rol IN ('direccion','tecnico','comercial','administracion','encargado')),
      'vehiculos', CASE WHEN r4_puede(u.rol, 'ver_vehiculos') THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('matricula', x.matricula,
                     'nombre', coalesce(x.alias, concat_ws(' ', x.marca, x.modelo))) ORDER BY x.id), '[]'::jsonb) FROM vehiculos x WHERE x.estado <> 'baja') ELSE '[]'::jsonb END,
      -- a dónde contesta el flujo: Evolution (la apikey vive solo en la credencial de n8n) y la plataforma que dibuja la imagen de la agenda
      'wa', (SELECT jsonb_build_object('url', rtrim(coalesce(max(valor) FILTER (WHERE clave = 'evolution_url'), ''), '/'),
                                       'instancia', coalesce(max(valor) FILTER (WHERE clave = 'evolution_instancia'), ''),
                                       'plataforma_url', rtrim(coalesce(max(valor) FILTER (WHERE clave = 'plataforma_url'), ''), '/'))
               FROM r4_config WHERE clave IN ('evolution_url', 'evolution_instancia', 'plataforma_url')));
  END IF;

  dice := coalesce(nullif(split_part(coalesce(u.nombre, ''), ' ', 1), ''), 'equipo');

  -- ---------- agenda ----------
  IF v_tipo IN ('cita_crear', 'agenda_consultar', 'cita_cancelar') THEN
    IF NOT r4_puede(u.rol, 'agenda') THEN RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'Tu acceso no incluye la agenda.'); END IF;
    u2 := u;
    IF nullif(trim(coalesce(a->>'para', a->>'de', '')), '') IS NOT NULL AND lower(trim(coalesce(a->>'para', a->>'de'))) NOT IN ('mi', 'mí', 'yo', 'todos', 'equipo') THEN
      SELECT * INTO u2 FROM usuarios x WHERE x.estado = 'activo' AND x.rol IN ('direccion','tecnico','comercial','administracion','encargado')
         AND (lower(x.email) = lower(trim(coalesce(a->>'para', a->>'de'))) OR x.nombre ILIKE '%' || replace(replace(trim(coalesce(a->>'para', a->>'de')), '%', ''), '_', '') || '%')
       ORDER BY x.nombre LIMIT 1;
      IF NOT FOUND THEN RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'No encuentro a «' || left(coalesce(a->>'para', a->>'de'), 40) || '» en el equipo de la plataforma.'); END IF;
    END IF;
    IF coalesce(a->>'fecha', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN v_fecha := hoy; ELSE v_fecha := (a->>'fecha')::date; END IF;

    IF v_tipo = 'cita_crear' THEN
      IF nullif(trim(a->>'titulo'), '') IS NULL OR coalesce(a->>'fecha', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'Para apuntar la cita necesito con quién o qué es y el día (y la hora si la hay). Ejemplo: «visita con el arquitecto el martes a las 9:30».');
      END IF;
      IF u2.email <> u.email AND NOT r4_puede(u.rol, 'agenda_todos') THEN
        RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'Solo Dirección y secretaría apuntan citas en la agenda de otra persona.');
      END IF;
      v_todo := coalesce(a->>'hora', '') !~ '^[0-9]{1,2}:[0-9]{2}$';
      v_ini := ((a->>'fecha') || ' ' || CASE WHEN v_todo THEN '00:00' ELSE a->>'hora' END)::timestamp AT TIME ZONE 'Europe/Madrid';
      INSERT INTO agenda (titulo, tipo, inicio, fin, todo_el_dia, usuario_email, lugar, notas, origen, created_by)
      VALUES (left(trim(a->>'titulo'), 200),
              CASE WHEN a->>'clase' IN ('visita','reunion','obra','llamada','cita','personal') THEN a->>'clase' ELSE 'cita' END, v_ini,
              CASE WHEN v_todo THEN v_ini + interval '1 day' - interval '1 minute'
                   ELSE v_ini + make_interval(mins => least(greatest(coalesce(nullif(a->>'duracion_min', '')::int, 60), 5), 1440)) END,
              v_todo, u2.email, nullif(left(trim(a->>'lugar'), 200), ''), nullif(left(trim(a->>'notas'), 1000), ''), 'whatsapp', u.email)
      RETURNING * INTO ag;
      INSERT INTO eventos (agente, texto, ref) VALUES ('ATLAS', 'Cita por WhatsApp de ' || dice || ': «' || left(ag.titulo, 80) || '» el '
        || r4_fecha_es(v_fecha) || CASE WHEN v_todo THEN '' ELSE ' a las ' || to_char(v_ini AT TIME ZONE 'Europe/Madrid', 'HH24:MI') END || '.', 'agenda:' || ag.id);
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'id', ag.id,
        'respuesta', '✅ Apuntado en ' || CASE WHEN u2.email = u.email THEN 'tu agenda' ELSE 'la agenda de ' || coalesce(nullif(u2.nombre, ''), u2.email) END
          || E'\n*' || r4_fecha_es(v_fecha) || CASE WHEN v_todo THEN '' ELSE ' · ' || to_char(v_ini AT TIME ZONE 'Europe/Madrid', 'HH24:MI') END || '* · ' || ag.titulo
          || coalesce(E'\n📍 ' || ag.lugar, ''));

    ELSIF v_tipo = 'cita_cancelar' THEN
      SELECT count(*) INTO n FROM agenda x WHERE x.usuario_email = u2.email AND x.estado = 'activa'
         AND (x.inicio AT TIME ZONE 'Europe/Madrid')::date = v_fecha
         AND (coalesce(a->>'hora', '') !~ '^[0-9]{1,2}:[0-9]{2}$' OR to_char(x.inicio AT TIME ZONE 'Europe/Madrid', 'HH24:MI') = lpad(a->>'hora', 5, '0'))
         AND (nullif(trim(a->>'titulo'), '') IS NULL OR x.titulo ILIKE '%' || replace(replace(trim(a->>'titulo'), '%', ''), '_', '') || '%');
      IF n = 0 THEN RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'No encuentro esa cita el ' || r4_fecha_es(v_fecha) || '.'); END IF;
      IF n > 1 THEN RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'Hay ' || n || ' citas el ' || r4_fecha_es(v_fecha) || ': dime la hora de la que quieres anular.'); END IF;
      IF u2.email <> u.email AND NOT r4_puede(u.rol, 'agenda_todos') THEN
        RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'Solo puedes anular tus citas.');
      END IF;
      UPDATE agenda x SET estado = 'cancelada', updated_at = now() WHERE x.usuario_email = u2.email AND x.estado = 'activa'
         AND (x.inicio AT TIME ZONE 'Europe/Madrid')::date = v_fecha
         AND (coalesce(a->>'hora', '') !~ '^[0-9]{1,2}:[0-9]{2}$' OR to_char(x.inicio AT TIME ZONE 'Europe/Madrid', 'HH24:MI') = lpad(a->>'hora', 5, '0'))
         AND (nullif(trim(a->>'titulo'), '') IS NULL OR x.titulo ILIKE '%' || replace(replace(trim(a->>'titulo'), '%', ''), '_', '') || '%')
      RETURNING * INTO ag;
      IF ag.tipo = 'visita' AND ag.oportunidad_id IS NOT NULL THEN
        UPDATE oportunidades SET visita_at = NULL, etapa = CASE WHEN etapa = 'visita' THEN 'contactado' ELSE etapa END, updated_at = now() WHERE id = ag.oportunidad_id;
      END IF;
      INSERT INTO eventos (agente, texto, ref) VALUES ('ATLAS', 'Cita anulada por WhatsApp (' || dice || '): «' || left(ag.titulo, 80) || '».', 'agenda:' || ag.id);
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'id', ag.id, 'respuesta', '🗑 Anulada: ' || ag.titulo || ' (' || r4_fecha_es(v_fecha) || ').');

    ELSE   -- agenda_consultar: un día (por defecto hoy) o varios (dias: 7 = semana)
      n := least(greatest(coalesce(nullif(a->>'dias', '')::int, 1), 1), 14);
      v_hasta := v_fecha + n - 1;
      k := 0;
      FOR r IN SELECT x.*, (x.inicio AT TIME ZONE 'Europe/Madrid')::date AS dia, to_char(x.inicio AT TIME ZONE 'Europe/Madrid', 'HH24:MI') AS h1,
                      to_char(x.fin AT TIME ZONE 'Europe/Madrid', 'HH24:MI') AS h2, coalesce(nullif(us.nombre, ''), x.usuario_email) AS quien,
                      -- lo personal de otra persona se ve como «ocupado» (salvo Dirección y secretaría)
                      CASE WHEN x.tipo = 'personal' AND x.usuario_email <> u.email AND NOT r4_puede(u.rol, 'agenda_todos') THEN 'Ocupado (personal)' ELSE x.titulo END AS tit,
                      CASE WHEN x.tipo = 'personal' AND x.usuario_email <> u.email AND NOT r4_puede(u.rol, 'agenda_todos') THEN NULL ELSE x.lugar END AS lug
                 FROM agenda x LEFT JOIN usuarios us ON us.email = x.usuario_email
                WHERE x.estado <> 'cancelada' AND (x.inicio AT TIME ZONE 'Europe/Madrid')::date BETWEEN v_fecha AND v_hasta
                  AND (lower(trim(coalesce(a->>'de', ''))) IN ('todos', 'equipo') OR x.usuario_email = u2.email)
                ORDER BY x.inicio, x.id LIMIT 60 LOOP
        IF n > 1 AND (k = 0 OR r.dia <> v_hasta) THEN NULL; END IF;
        lineas := lineas || E'\n' || CASE WHEN n > 1 THEN '_' || r4_fecha_es(r.dia) || '_ ' ELSE '' END
          || '• ' || CASE WHEN r.todo_el_dia THEN 'Todo el día' ELSE r.h1 END || ' · ' || r.tit
          || coalesce(' — ' || r.lug, '') || CASE WHEN lower(trim(coalesce(a->>'de', ''))) IN ('todos', 'equipo') THEN ' (' || split_part(r.quien, ' ', 1) || ')' ELSE '' END
          || CASE WHEN r.estado = 'hecha' THEN ' ✔' ELSE '' END;
        filas := filas || jsonb_build_object('dia', r4_fecha_es(r.dia), 'hora', CASE WHEN r.todo_el_dia THEN 'Día' ELSE r.h1 END, 'hasta', CASE WHEN r.todo_el_dia THEN '' ELSE r.h2 END,
          'texto', r.tit, 'detalle', concat_ws(' · ', r.lug, CASE WHEN lower(trim(coalesce(a->>'de', ''))) IN ('todos', 'equipo') THEN r.quien END), 'tipo', r.tipo, 'hecha', r.estado = 'hecha');
        k := k + 1;
      END LOOP;
      v_txt := CASE WHEN n = 1 THEN CASE WHEN v_fecha = hoy THEN 'Agenda de hoy' WHEN v_fecha = hoy + 1 THEN 'Agenda de mañana' ELSE 'Agenda' END || ' · ' || r4_fecha_es(v_fecha)
                    ELSE 'Agenda · ' || r4_fecha_es(v_fecha) || ' → ' || r4_fecha_es(v_hasta) END;
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'citas', k,
        'respuesta', '🗓 *' || v_txt || '*' || CASE WHEN lower(trim(coalesce(a->>'de', ''))) IN ('todos', 'equipo') THEN ' (todo el equipo)' WHEN u2.email <> u.email THEN ' (' || coalesce(nullif(u2.nombre, ''), u2.email) || ')' ELSE '' END
          || CASE WHEN k = 0 THEN E'\nSin citas.' ELSE lineas END,
        'imagen', jsonb_build_object('titulo', v_txt, 'subtitulo', CASE WHEN lower(trim(coalesce(a->>'de', ''))) IN ('todos', 'equipo') THEN 'Todo el equipo' ELSE coalesce(nullif(u2.nombre, ''), u2.email) END,
          'varios_dias', n > 1, 'filas', filas));
    END IF;

  -- ---------- tareas de obra ----------
  ELSIF v_tipo IN ('tarea_crear', 'tareas_consultar', 'tarea_hecha') THEN
    IF NOT r4_puede(u.rol, 'ver_obras') OR (v_tipo <> 'tareas_consultar' AND NOT r4_puede(u.rol, 'tareas')) THEN
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'Tu acceso no incluye las tareas de obra.');
    END IF;
    v_obra := trim(coalesce(a->>'obra', ''));
    IF v_obra <> '' THEN
      SELECT * INTO o FROM obras x WHERE lower(x.codigo) = lower(v_obra) OR lower(x.codigo) = lower(regexp_replace(v_obra, '^(la |obra |n[ºo.]* ?)+', '', 'i')) LIMIT 1;
      IF NOT FOUND THEN
        SELECT count(*) INTO n FROM obras x WHERE x.estado NOT IN ('terminada', 'facturada') AND x.titulo ILIKE '%' || replace(replace(v_obra, '%', ''), '_', '') || '%';
        IF n = 1 THEN SELECT * INTO o FROM obras x WHERE x.estado NOT IN ('terminada', 'facturada') AND x.titulo ILIKE '%' || replace(replace(v_obra, '%', ''), '_', '') || '%';
        ELSE
          RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', CASE WHEN n = 0 THEN 'No encuentro la obra «' || left(v_obra, 40) || '».' ELSE 'Hay ' || n || ' obras que se parecen a «' || left(v_obra, 40) || '».' END
            || ' Dime el código. Obras abiertas:' || coalesce((SELECT string_agg(E'\n• ' || y.codigo || ' · ' || y.titulo, '' ORDER BY y.id DESC)
                 FROM (SELECT id, codigo, titulo FROM obras WHERE estado IN ('planificada','en_curso','parada') ORDER BY id DESC LIMIT 15) y), ' ninguna.'));
        END IF;
      END IF;
    END IF;

    IF v_tipo = 'tarea_crear' THEN
      IF nullif(trim(a->>'texto'), '') IS NULL THEN RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', '¿Qué tarea apunto? Ejemplo: «tarea para la obra 36: llevar dos borriquetas».'); END IF;
      IF o.id IS NULL THEN
        RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', '¿Para qué obra es? Obras abiertas:' || coalesce((SELECT string_agg(E'\n• ' || y.codigo || ' · ' || y.titulo, '' ORDER BY y.id DESC)
                 FROM (SELECT id, codigo, titulo FROM obras WHERE estado IN ('planificada','en_curso','parada') ORDER BY id DESC LIMIT 15) y), ' ninguna.'));
      END IF;
      INSERT INTO obra_tareas (obra_id, texto, fecha_limite, asignado, origen, created_by)
      VALUES (o.id, left(trim(a->>'texto'), 300), CASE WHEN coalesce(a->>'fecha', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN (a->>'fecha')::date END,
              nullif(left(trim(a->>'asignado'), 80), ''), 'whatsapp', u.email) RETURNING id INTO k;
      INSERT INTO eventos (agente, texto, ref) VALUES ('ATLAS', 'Tarea por WhatsApp de ' || dice || ' · obra ' || o.codigo || ': ' || left(trim(a->>'texto'), 120) || '.', 'obra:' || o.id);
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'id', k,
        'respuesta', '✅ Tarea apuntada · obra ' || o.codigo || ' (' || left(o.titulo, 40) || E')\n• ' || left(trim(a->>'texto'), 300)
          || CASE WHEN coalesce(a->>'fecha', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN ' — para el ' || r4_fecha_es((a->>'fecha')::date) ELSE '' END);

    ELSIF v_tipo = 'tarea_hecha' THEN
      IF o.id IS NULL THEN RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', '¿De qué obra es la tarea? Ejemplo: «hecha la 2 de la obra 36».'); END IF;
      k := NULL;
      IF coalesce(a->>'numero', '') ~ '^[0-9]{1,3}$' THEN
        SELECT t.id, t.texto INTO k, v_txt FROM (SELECT x.id, x.texto, row_number() OVER (ORDER BY x.fecha_limite NULLS LAST, x.id) AS rn
                                 FROM obra_tareas x WHERE x.obra_id = o.id AND x.estado = 'pendiente') t WHERE t.rn = (a->>'numero')::int;
      ELSIF nullif(trim(a->>'texto'), '') IS NOT NULL THEN
        SELECT count(*), min(x.id) INTO n, k FROM obra_tareas x WHERE x.obra_id = o.id AND x.estado = 'pendiente' AND x.texto ILIKE '%' || replace(replace(trim(a->>'texto'), '%', ''), '_', '') || '%';
        IF n <> 1 THEN k := NULL; END IF;
        SELECT x.texto INTO v_txt FROM obra_tareas x WHERE x.id = k;
      END IF;
      IF k IS NULL THEN RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'No sé cuál de las tareas de la obra ' || o.codigo || ' es. Pídeme «tareas de la obra ' || o.codigo || '» y dime el número.'); END IF;
      UPDATE obra_tareas SET estado = 'hecha', hecha_at = now(), hecha_por = u.email WHERE id = k;
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'id', k, 'respuesta', '✔ Hecha · obra ' || o.codigo || ': ' || v_txt);

    ELSE   -- tareas_consultar: de una obra (numeradas) o de todas (agrupadas)
      k := 0;
      FOR r IN SELECT x.*, ob.codigo, ob.titulo, row_number() OVER (PARTITION BY x.obra_id ORDER BY x.fecha_limite NULLS LAST, x.id) AS rn
                 FROM obra_tareas x LEFT JOIN obras ob ON ob.id = x.obra_id
                WHERE x.estado = 'pendiente' AND (o.id IS NULL OR x.obra_id = o.id)
                ORDER BY ob.id DESC NULLS LAST, x.fecha_limite NULLS LAST, x.id LIMIT 60 LOOP
        IF o.id IS NULL AND r.rn = 1 THEN lineas := lineas || E'\n*' || coalesce('Obra ' || r.codigo || ' · ' || left(r.titulo, 40), 'Oficina') || '*'; END IF;
        lineas := lineas || E'\n' || r.rn || '. ' || r.texto || coalesce(' — ' || r4_fecha_es(r.fecha_limite), '') || coalesce(' (' || r.asignado || ')', '');
        k := k + 1;
      END LOOP;
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'tareas', k,
        'respuesta', '📋 *Tareas pendientes' || CASE WHEN o.id IS NOT NULL THEN ' · obra ' || o.codigo || ' (' || left(o.titulo, 40) || ')' ELSE '' END || '*'
          || CASE WHEN k = 0 THEN E'\nNinguna pendiente.' ELSE lineas END);
    END IF;

  -- ---------- vehículos (v1.10): avisos de mantenimiento y lectura de km ----------
  ELSIF v_tipo IN ('vehiculos_consultar', 'vehiculo_km') THEN
    IF NOT r4_puede(u.rol, 'ver_vehiculos') THEN RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'Tu acceso no incluye los vehículos.'); END IF;
    v_txt := trim(regexp_replace(coalesce(a->>'vehiculo', ''), '[%_\\]', '', 'g'));   -- sin comodines de LIKE ni barra invertida
    v_veh := NULL;
    IF v_txt <> '' THEN
      SELECT count(*), min(x.id) INTO n, v_veh FROM vehiculos x WHERE x.estado <> 'baja'
         AND ((length(r4_matricula(v_txt)) >= 4 AND x.matricula = r4_matricula(v_txt))
              OR (length(regexp_replace(v_txt, '[^0-9]', '', 'g')) >= 3 AND x.matricula LIKE '%' || regexp_replace(v_txt, '[^0-9]', '', 'g') || '%')
              OR (length(v_txt) >= 3 AND concat_ws(' ', x.alias, x.marca, x.modelo) ILIKE '%' || v_txt || '%'));
      IF n <> 1 THEN v_veh := NULL; END IF;
    ELSIF trim(coalesce(a->>'vehiculo', '')) = '' AND (SELECT count(*) FROM vehiculos x WHERE x.estado <> 'baja') = 1 THEN
      SELECT x.id INTO v_veh FROM vehiculos x WHERE x.estado <> 'baja';   -- solo si no dijo ninguno: «%%%» no es «el único que hay»
    END IF;
    v_cab := coalesce((SELECT string_agg(E'\n• ' || r4_matricula_txt(y.matricula) || coalesce(' · ' || r4_wa_txt(coalesce(y.alias, concat_ws(' ', y.marca, y.modelo))), ''), '' ORDER BY y.id)
                         FROM vehiculos y WHERE y.estado <> 'baja'), ' ninguno todavía.');
    IF v_veh IS NULL AND (v_txt <> '' OR v_tipo = 'vehiculo_km') THEN
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', CASE WHEN v_txt = '' THEN '¿De qué vehículo? Dime la matrícula.' ELSE 'No sé qué vehículo es «' || left(v_txt, 40) || '». Dime la matrícula.' END
        || ' Vehículos de R4:' || v_cab);
    END IF;

    IF v_tipo = 'vehiculo_km' THEN
      IF coalesce(a->>'km', '') !~ '^[0-9]{1,7}$' THEN
        RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', '¿Cuántos kilómetros marca? Ejemplo: «la 1234 ABC tiene 85.300 km».');
      END IF;
      SELECT * INTO vh FROM vehiculos WHERE id = v_veh;
      k := (a->>'km')::int;
      IF k > 2000000 OR r4_km_guarda(vh.km, k) IS NOT NULL THEN
        RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', r4_matricula_txt(vh.matricula) || ': ' || coalesce(r4_km_guarda(vh.km, k), 'revisa los kilómetros') || '.');
      END IF;
      UPDATE vehiculos SET km = k, km_fecha = hoy, updated_at = now() WHERE id = v_veh;
      FOR r IN SELECT x.* FROM r4_vehiculos_avisos() x WHERE x.vehiculo_id = v_veh AND x.estado IN ('vencido', 'proximo')
                ORDER BY (x.estado = 'vencido') DESC, x.faltan_dias NULLS LAST, x.faltan_km NULLS LAST LOOP
        lineas := lineas || E'\n' || CASE WHEN r.estado = 'vencido' THEN '⛔ ' ELSE '⚠️ ' END || r4_vehiculo_aviso_txt(coalesce(r4_wa_txt(r.nombre), 'Aviso'), r.estado, r.faltan_km, r.faltan_dias, r.toca_fecha);
      END LOOP;
      INSERT INTO eventos (agente, texto, ref) VALUES ('ATLAS', 'Km por WhatsApp de ' || dice || ': ' || r4_matricula_txt(vh.matricula) || ' marca ' || r4_miles(k) || ' km.', 'vehiculo:' || v_veh);
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'id', v_veh,
        'respuesta', '✅ *' || r4_matricula_txt(vh.matricula) || '* · ' || r4_miles(k) || ' km apuntados.' || CASE WHEN lineas = '' THEN E'\nSin avisos de mantenimiento.' ELSE lineas END);
    END IF;

    -- vehiculos_consultar: lo vencido y lo próximo de toda la flota, o la ficha rápida de un vehículo
    k := 0; v_obra := '';
    FOR r IN SELECT v.matricula, coalesce(v.alias, concat_ws(' ', v.marca, v.modelo)) AS nom, v.km AS vkm, x.*
               FROM r4_vehiculos_avisos() x JOIN vehiculos v ON v.id = x.vehiculo_id
              WHERE x.estado IN ('vencido', 'proximo') AND (v_veh IS NULL OR v.id = v_veh)
              ORDER BY v.id, (x.estado = 'vencido') DESC, x.faltan_dias NULLS LAST, x.faltan_km NULLS LAST LOOP
      IF v_veh IS NULL AND v_obra IS DISTINCT FROM r.matricula THEN
        v_obra := r.matricula;
        lineas := lineas || E'\n*' || r4_matricula_txt(r.matricula) || coalesce(' · ' || r4_wa_txt(r.nom), '') || '* (' || r4_miles(r.vkm) || ' km)';
      END IF;
      lineas := lineas || E'\n' || CASE WHEN r.estado = 'vencido' THEN '⛔ ' ELSE '⚠️ ' END || r4_vehiculo_aviso_txt(coalesce(r4_wa_txt(r.nombre), 'Aviso'), r.estado, r.faltan_km, r.faltan_dias, r.toca_fecha);
      k := k + 1;
    END LOOP;
    IF v_veh IS NOT NULL THEN
      SELECT * INTO vh FROM vehiculos WHERE id = v_veh;
      RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'avisos', k,
        'respuesta', '🚐 *' || r4_matricula_txt(vh.matricula) || coalesce(' · ' || r4_wa_txt(coalesce(vh.alias, concat_ws(' ', vh.marca, vh.modelo))), '') || '*'
          || E'\n' || r4_miles(vh.km) || ' km' || coalesce(' · ITV hasta el ' || to_char(vh.itv_vence, 'DD/MM/YYYY'), '') || coalesce(' · seguro hasta el ' || to_char(vh.seguro_vence, 'DD/MM/YYYY'), '')
          || coalesce(E'\nAsistencia: ' || vh.seguro_tel, '')
          || CASE WHEN k = 0 THEN E'\n✅ Sin avisos: todo al día.' ELSE lineas END);
    END IF;
    RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', v_tipo, 'avisos', k,
      'respuesta', '🚐 *Vehículos de R4 · avisos*' || CASE WHEN k = 0 THEN E'\n✅ Sin avisos: ' || (SELECT count(*) FROM vehiculos x WHERE x.estado <> 'baja') || ' vehículos al día.' ELSE lineas END);
  END IF;

  RETURN jsonb_build_object('ok', true, 'equipo', true, 'accion', 'ayuda', 'respuesta', ayuda);
EXCEPTION WHEN data_exception OR integrity_constraint_violation THEN
  RETURN jsonb_build_object('ok', true, 'equipo', true, 'respuesta', 'No he podido apuntarlo: revisa la fecha y la hora (por ejemplo «el martes 16 a las 9:30»).');
END
$fn$;

-- ---------------------------------------------------------------------
-- v1.10 · Avisos que salen solos cada mañana al WhatsApp de Dirección (flujo «R4 · Avisos diarios»). Hoy: vehículos.
--     Para no repetir lo mismo a diario: se envía cuando cambia lo que hay que avisar y, si sigue igual, cada lunes.
--     En dos tiempos: r4_avisos_diarios() PREPARA el mensaje (no apunta nada) y, cuando Evolution lo ha aceptado, el flujo llama
--     a r4_avisos_diarios('{"op":"enviado","huella":"…"}'). Si el envío falla, al día siguiente se vuelve a intentar.
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS r4_avisos_diarios();
CREATE OR REPLACE FUNCTION r4_avisos_diarios(p jsonb DEFAULT '{}'::jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  cfg    jsonb := r4_cfg();
  hoy    date := (now() AT TIME ZONE 'Europe/Madrid')::date;
  r      record;
  txt    text := '';
  cab    text := '';
  n_v    int := 0;
  n_p    int := 0;
  huella text := '';
BEGIN
  -- Evolution no aceptó un envío: queda como evento crítico (sale en «ATLAS · control en tiempo real» durante 24 h) y NO se apunta como enviado
  IF coalesce(p->>'op', '') = 'fallo' THEN
    INSERT INTO eventos (agente, nivel, texto, ref) VALUES ('ATLAS', 'crit', 'El aviso de vehículos no llegó a un WhatsApp de Dirección'
      || coalesce(' (' || nullif(left(trim(regexp_replace(coalesce(p->>'error', ''), '\s+', ' ', 'g')), 200), '') || ')', '')
      || '. Si no llegó a ninguno, se vuelve a intentar mañana.', 'vehiculos');
    RETURN jsonb_build_object('ok', true, 'apuntado', true);
  END IF;
  IF coalesce(p->>'op', '') = 'enviado' THEN
    IF coalesce(p->>'huella', '') !~ '^[0-9a-f]{32}$' THEN RETURN jsonb_build_object('ok', false, 'error', 'huella no válida'); END IF;
  ELSE
    IF coalesce(cfg->>'vehiculos_aviso_wa', 'true') = 'false' THEN RETURN jsonb_build_object('ok', true, 'enviar', false, 'motivo', 'avisos de vehículos desactivados'); END IF;
    IF coalesce(cfg->>'evolution_url', '') = '' OR coalesce(cfg->>'evolution_instancia', '') = '' OR coalesce(cfg->>'wa_destino_direccion', '') = '' THEN
      RETURN jsonb_build_object('ok', true, 'enviar', false, 'motivo', 'WhatsApp de Dirección sin configurar');
    END IF;
  END IF;
  FOR r IN SELECT v.matricula, coalesce(v.alias, concat_ws(' ', v.marca, v.modelo)) AS nom, x.*
             FROM r4_vehiculos_avisos() x JOIN vehiculos v ON v.id = x.vehiculo_id
            WHERE x.estado IN ('vencido', 'proximo')
            ORDER BY v.id, (x.estado = 'vencido') DESC, x.faltan_dias NULLS LAST, x.faltan_km NULLS LAST LOOP
    IF cab IS DISTINCT FROM r.matricula THEN
      cab := r.matricula;
      txt := txt || E'\n*' || r4_matricula_txt(r.matricula) || coalesce(' · ' || r4_wa_txt(r.nom), '') || '*';
    END IF;
    txt := txt || E'\n' || CASE WHEN r.estado = 'vencido' THEN '⛔ ' ELSE '⚠️ ' END || r4_vehiculo_aviso_txt(coalesce(r4_wa_txt(r.nombre), 'Aviso'), r.estado, r.faltan_km, r.faltan_dias, r.toca_fecha);
    huella := huella || r.vehiculo_id || ':' || r.clase || ':' || r.ref || ':' || r.estado || ';';
    IF r.estado = 'vencido' THEN n_v := n_v + 1; ELSE n_p := n_p + 1; END IF;
  END LOOP;
  IF n_v + n_p = 0 THEN
    IF coalesce(p->>'op', '') = 'enviado' THEN RETURN jsonb_build_object('ok', true, 'apuntado', false, 'motivo', 'ya no hay avisos pendientes'); END IF;
    DELETE FROM r4_config WHERE clave IN ('vehiculos_aviso_huella', 'vehiculos_aviso_fecha');   -- sin nada pendiente: lo próximo que salte será nuevo
    RETURN jsonb_build_object('ok', true, 'enviar', false, 'motivo', 'sin avisos');
  END IF;
  huella := md5(huella);
  IF coalesce(p->>'op', '') = 'enviado' THEN
    -- solo se apunta lo que de verdad se envió: si los avisos han cambiado desde que se preparó el mensaje, mañana sale el estado nuevo
    IF huella <> p->>'huella' THEN RETURN jsonb_build_object('ok', true, 'apuntado', false, 'motivo', 'los avisos han cambiado desde que se preparó el envío'); END IF;
    IF coalesce(cfg->>'vehiculos_aviso_fecha', '') = to_char(hoy, 'YYYY-MM-DD') AND cfg->>'vehiculos_aviso_huella' = huella THEN
      RETURN jsonb_build_object('ok', true, 'apuntado', false);   -- un mensaje por número de Dirección: se apunta una sola vez
    END IF;
    INSERT INTO r4_config (clave, valor, descripcion) VALUES ('vehiculos_aviso_huella', huella, 'Interno: último aviso de vehículos enviado'),
                                                           ('vehiculos_aviso_fecha', to_char(hoy, 'YYYY-MM-DD'), 'Interno: día del último aviso de vehículos')
    ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, updated_at = now();
    INSERT INTO eventos (agente, texto) VALUES ('ATLAS', 'Aviso de vehículos enviado al WhatsApp de Dirección.');
    RETURN jsonb_build_object('ok', true, 'apuntado', true);
  END IF;
  IF coalesce(cfg->>'vehiculos_aviso_fecha', '') = to_char(hoy, 'YYYY-MM-DD')
     OR (coalesce(cfg->>'vehiculos_aviso_huella', '') = huella AND extract(isodow FROM hoy) <> 1) THEN
    RETURN jsonb_build_object('ok', true, 'enviar', false, 'motivo', 'ya avisado: se repite el lunes o cuando cambie algo', 'vencidos', n_v, 'proximos', n_p);
  END IF;
  RETURN jsonb_build_object('ok', true, 'enviar', true, 'vencidos', n_v, 'proximos', n_p, 'huella', huella,
    'wa', jsonb_build_object('url', rtrim(cfg->>'evolution_url', '/'), 'instancia', cfg->>'evolution_instancia', 'destino', cfg->>'wa_destino_direccion',
      'text', '🚐 *R4 · Avisos de vehículos*' || E'\n_' || n_v || CASE WHEN n_v = 1 THEN ' vencido' ELSE ' vencidos' END || ' · ' || n_p || CASE WHEN n_p = 1 THEN ' próximo' ELSE ' próximos' END || '_'
        || txt || CASE WHEN coalesce(cfg->>'plataforma_url', '') <> '' THEN E'\n\n' || rtrim(cfg->>'plataforma_url', '/') || '/#vehiculos' ELSE '' END));
END
$fn$;

INSERT INTO eventos (agente, texto) VALUES ('SISTEMA', 'Esquema R4 v1 instalado o actualizado.');

SELECT jsonb_build_object('ok', true, 'tablas', (SELECT count(*) FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name IN ('r4_config','clientes','organizaciones','inmuebles','oportunidades','mensajes','eventos','usuarios','operarios','obras','obra_presupuestos','partes','costes','articulos','movimientos','certificaciones','partidas','presupuestos','presupuesto_lineas','presupuesto_capitulos','agenda','obra_tareas','vehiculos','vehiculo_planes','vehiculo_gastos'))) AS r;
