-- Prueba de extremo a extremo de las funciones r4_* (ejecutar en una BD de pruebas, NO en producción)
-- psql -d r4test -v ON_ERROR_STOP=1 -f db/test_flow.sql
\set ON_ERROR_STOP 1
BEGIN;
UPDATE r4_config SET valor = 'https://evo.example.test' WHERE clave = 'evolution_url';
UPDATE r4_config SET valor = 'atlasr4' WHERE clave = 'evolution_instancia';
UPDATE r4_config SET valor = '34600000000' WHERE clave = 'wa_destino_direccion';

-- 1. ingesta nueva + duplicada
SELECT r4_ingest('{"canal":"gmail","external_id":"t-1","remitente_nombre":"Carmen Vidal","remitente_email":"C.Vidal@Fincas.example","asunto":"Grietas en vigas, con comas, y más","cuerpo":"Hola, tel 600 000 101","recibido_at":"2026-11-23T08:01:00Z"}'::jsonb) AS ingesta1;
SELECT r4_ingest('{"canal":"gmail","external_id":"t-1"}'::jsonb) AS ingesta_dup;
SELECT r4_ingest('{"canal":"gmail","external_id":"t-2","asunto":"Newsletter","recibido_at":"fecha-mala"}'::jsonb) AS ingesta_fecha_mala;

-- 2. extracción cliente
SELECT r4_aplicar_extraccion(jsonb_build_object('id', (SELECT id FROM mensajes WHERE external_id='t-1'),
  'extraccion', '{"es_cliente":true,"nombre":"Carmen Vidal","empresa":"AF Portixol","email":"","telefono":"+34 600 000 101","servicio":"Reparación del hormigón armado","urgencia":"alta","titulo":"Grietas en vigas del garaje","resumen":"Pide visita"}'::jsonb)) AS extr_cliente;

-- 3. extracción no cliente
SELECT r4_aplicar_extraccion(jsonb_build_object('id', (SELECT id FROM mensajes WHERE external_id='t-2'),
  'extraccion', '{"es_cliente":false,"motivo":"boletín"}'::jsonb)) AS extr_no_cliente;

-- 4. segundo correo del mismo cliente (mismo email en otra forma) -> misma ficha y oportunidad
SELECT r4_ingest('{"canal":"gmail","external_id":"t-3","remitente_email":"c.vidal@fincas.example","asunto":"Re: grietas"}'::jsonb);
SELECT r4_aplicar_extraccion(jsonb_build_object('id', (SELECT id FROM mensajes WHERE external_id='t-3'),
  'extraccion', '{"es_cliente":true,"resumen":"Confirma visita"}'::jsonb))->>'cliente_id' AS cli_repetido;
SELECT count(*) AS n_clientes, (SELECT count(*) FROM oportunidades) AS n_oportunidades FROM clientes;

-- 5. marcar WA
SELECT r4_marcar_wa(jsonb_build_object('id', (SELECT id FROM mensajes WHERE external_id='t-1'), 'ok', true));
SELECT r4_marcar_wa(jsonb_build_object('id', (SELECT id FROM mensajes WHERE external_id='t-3'), 'ok', false, 'detalle', 'HTTP 401'));

-- 6. API
SELECT r4_api('{"op":"set_config","config":{"wa_campos":"nombre,telefono,resumen","clave_no_permitida":"x"}}'::jsonb || '{"actor":{"via":"password"}}'::jsonb)->'config'->>'wa_campos' AS campos;
SELECT r4_api(jsonb_build_object('op','update_extraccion','id',(SELECT id FROM mensajes WHERE external_id='t-1'),'extraccion','{"empresa":"Administración de Fincas Portixol"}'::jsonb) || '{"actor":{"via":"password"}}'::jsonb)->>'ok' AS upd;
SELECT r4_api(jsonb_build_object('op','reenviar_wa','id',(SELECT id FROM mensajes WHERE external_id='t-1')) || '{"actor":{"via":"password"}}'::jsonb)->>'enviar_wa' AS reenviar;
SELECT r4_api(jsonb_build_object('op','set_etapa','id',(SELECT min(id) FROM oportunidades),'etapa','visita') || '{"actor":{"via":"password"}}'::jsonb)->>'ok' AS etapa;
SELECT r4_api('{"op":"nada"}'::jsonb || '{"actor":{"via":"password"}}'::jsonb) AS desconocida;
SELECT jsonb_pretty(r4_api('{"op":"summary"}'::jsonb || '{"actor":{"via":"password"}}'::jsonb)->'data'->'kpis') AS kpis;
SELECT jsonb_array_length(r4_summary()->'mensajes') AS n_msgs, jsonb_array_length(r4_summary()->'eventos') AS n_eventos,
       (SELECT count(*) FROM r4_config WHERE clave='clave_no_permitida') AS clave_colada;
-- 7. CRM de la Propuesta: organización, inmueble, alerta IEE, pérdida con motivo
SELECT (SELECT count(*) FROM organizaciones WHERE lower(nombre) = 'af portixol') AS org_creada,
       (SELECT count(*) FROM organizaciones WHERE lower(nombre) = 'particular') AS particular_no_crea_org;
SELECT r4_ingest('{"canal":"gmail","external_id":"t-5","remitente_email":"otra@comunidad.example","asunto":"Fachada"}'::jsonb);
SELECT r4_aplicar_extraccion(jsonb_build_object('id', (SELECT id FROM mensajes WHERE external_id='t-5'),
  'extraccion', '{"es_cliente":true,"nombre":"Joan","empresa":"CP Neptú 12","tipo_cliente":"comunidad","direccion_obra":"C/ Neptú 12","municipio":"s''Arenal","resumen":"Fachada"}'::jsonb))->>'inmueble_id' IS NOT NULL AS inmueble_creado;
SELECT r4_api(jsonb_build_object('op','update_inmueble','id',(SELECT id FROM inmuebles WHERE direccion='C/ Neptú 12'),'anio_construccion','1968','iee_fecha','basura') || '{"actor":{"via":"password"}}'::jsonb)->>'ok' AS upd_inmueble;
SELECT r4_summary()->'inmuebles'->0->>'alerta_iee' AS alerta, (r4_summary()->'kpis'->>'alertas_iee')::int AS n_alertas;
SELECT r4_alerta_iee(1990, current_date - 3650) AS renovar, r4_alerta_iee(2010, NULL) AS ok_reciente, r4_alerta_iee(NULL, NULL) AS sin_datos;
SELECT r4_api(jsonb_build_object('op','set_etapa','id',(SELECT max(id) FROM oportunidades),'etapa','perdido','motivo','Precio') || '{"actor":{"via":"password"}}'::jsonb)->>'ok' AS perdido;
SELECT motivo_perdida AS motivo FROM oportunidades WHERE id = (SELECT max(id) FROM oportunidades);
-- 8. Login con Google y control de Dirección
SELECT r4_api('{"op":"auth_login","email":"Jefa@R4.example","nombre":"Jefa R4","direccion":true}'::jsonb)->>'estado' AS dir_activa;
SELECT r4_api('{"op":"auth_login","email":"tecnico@r4.example","nombre":"Técnico"}'::jsonb)->>'estado' AS tecnico_pendiente;
SELECT r4_api('{"op":"summary","actor":{"email":"tecnico@r4.example","via":"google"}}'::jsonb)->>'error' AS pendiente_sin_acceso;
SELECT r4_api('{"op":"usuario_set","email":"tecnico@r4.example","rol":"tecnico","estado":"activo","actor":{"email":"tecnico@r4.example","via":"google"}}'::jsonb)->>'error' AS no_autoaprobarse;
SELECT r4_api('{"op":"usuario_set","email":"tecnico@r4.example","rol":"tecnico","estado":"activo","actor":{"email":"jefa@r4.example","via":"google"}}'::jsonb)->>'estado' AS aprobado;
SELECT r4_api('{"op":"auth_login","email":"tecnico@r4.example","nombre":"Técnico"}'::jsonb)->>'rol' AS rol_tras_login;
SELECT (r4_api('{"op":"summary","actor":{"email":"tecnico@r4.example","via":"google"}}'::jsonb)->'data'->'usuarios') IS NULL OR (r4_api('{"op":"summary","actor":{"email":"tecnico@r4.example","via":"google"}}'::jsonb)->'data'->>'usuarios') IS NULL AS tecnico_no_ve_usuarios;
SELECT jsonb_array_length(r4_api('{"op":"summary","actor":{"email":"jefa@r4.example","via":"google"}}'::jsonb)->'data'->'usuarios') AS dir_ve_usuarios;
SELECT r4_api('{"op":"set_config","config":{"eco_activo":"false"},"actor":{"email":"tecnico@r4.example","via":"google"}}'::jsonb)->>'error' AS tecnico_no_config;
SELECT r4_api('{"op":"usuario_set","email":"tecnico@r4.example","rol":"administracion","actor":{"email":"jefa@r4.example","via":"google"}}'::jsonb)->>'rol' AS cambio_rol;
SELECT r4_api(jsonb_build_object('op','set_etapa','id',1,'etapa','visita','actor',jsonb_build_object('email','tecnico@r4.example','via','google')))->>'error' AS admin_solo_lectura;
SELECT r4_api('{"op":"usuario_set","email":"tecnico@r4.example","estado":"bloqueado","actor":{"email":"jefa@r4.example","via":"google"}}'::jsonb)->>'estado' AS bloqueado;
SELECT r4_api('{"op":"summary","actor":{"email":"tecnico@r4.example","via":"google"}}'::jsonb)->>'auth' AS bloqueo_inmediato;
SELECT r4_api('{"op":"auth_login","email":"tecnico@r4.example"}'::jsonb)->>'estado' AS login_bloqueado;
SELECT r4_api('{"op":"summary","actor":{"email":"direccion","via":"password"}}'::jsonb)->'data'->'yo'->>'rol' AS emergencia_password;

-- 8b) Endurecimiento: sin actor no hay acceso; solo lectura no ve solicitudes ni números
SELECT r4_api('{"op":"summary"}'::jsonb)->>'auth' AS sin_actor_sin_acceso;
SELECT (r4_api('{"op":"summary","actor":{"email":"","via":"password"}}'::jsonb)->>'ok') AS password_ok;
INSERT INTO usuarios (email, rol, estado) VALUES ('lectura@r4.test', 'colaborador', 'activo') ON CONFLICT (email) DO UPDATE SET rol = 'colaborador', estado = 'activo';
UPDATE r4_config SET valor = '34600111222' WHERE clave = 'wa_destino_direccion';
SELECT r4_api('{"op":"summary","actor":{"email":"lectura@r4.test","via":"google"}}'::jsonb)->'data'->'config'->>'wa_destino_direccion' AS wa_enmascarado;
SELECT (SELECT count(*) FROM jsonb_array_elements(r4_api('{"op":"summary","actor":{"email":"lectura@r4.test","via":"google"}}'::jsonb)->'data'->'eventos') e WHERE e->>'ref' LIKE 'usuario:%') AS eventos_acceso_visibles;
SELECT r4_auth_login(jsonb_build_object('email','largo@gmail.test','nombre', repeat('x', 200)))->>'estado' AS largo_pendiente;
SELECT length(nombre) AS nombre_recortado FROM usuarios WHERE email = 'largo@gmail.test';

-- 9) Gestión v1.5 (notas de voz): obra con cuadrilla, partes, mod/ext, costes, almacén, certificación, presupuesto y portal cliente
UPDATE r4_config SET valor = '150' WHERE clave = 'coste_jornada_oficial';
UPDATE r4_config SET valor = '120' WHERE clave = 'coste_jornada_peon';
INSERT INTO usuarios (email, rol, estado) VALUES ('sonia@r4.test', 'administracion', 'activo'), ('encargado@r4.test', 'encargado', 'activo'),
  ('comercial@r4.test', 'comercial', 'activo') ON CONFLICT (email) DO UPDATE SET rol = EXCLUDED.rol, estado = 'activo';
SELECT r4_api('{"op":"operario_set","nombre":"Oficial Uno","categoria":"oficial","coste_mensual":"3150","actor":{"email":"sonia@r4.test","via":"google"}}'::jsonb)->>'ok' AS operario1;
SELECT r4_api('{"op":"operario_set","nombre":"Peón Uno","categoria":"peon","actor":{"email":"sonia@r4.test","via":"google"}}'::jsonb)->>'ok' AS operario2;
SELECT r4_api('{"op":"operario_set","nombre":"Intruso","actor":{"email":"encargado@r4.test","via":"google"}}'::jsonb)->>'error' AS encargado_no_personal;
-- obra 36: 30 jornadas, cuadrilla 2+1 → 10 días laborables desde el lunes 2 nov 2026 → viernes 13 nov
SELECT r4_api('{"op":"obra_set","codigo":"36","titulo":"Mecanovigas garaje","fecha_inicio":"2026-11-02","oficiales":2,"peones":1,"importe":"48000","jornadas":"30","material":"12000","actor":{"via":"password"}}'::jsonb)->>'ok' AS obra36;
SELECT (o->>'fecha_fin') AS fin_calculado, (o->>'dias_previstos') AS dias FROM jsonb_array_elements(r4_obras_json(true)) o WHERE o->>'codigo' = '36';
-- parte de secretaría: 2 operarios el lunes
SELECT r4_api(jsonb_build_object('op','parte_set','obra_id',(SELECT id FROM obras WHERE codigo='36'),'fecha','2026-11-02',
  'operarios', jsonb_build_array(jsonb_build_object('id',(SELECT id FROM operarios WHERE nombre='Oficial Uno')), jsonb_build_object('id',(SELECT id FROM operarios WHERE nombre='Peón Uno'))),
  'actor', jsonb_build_object('email','sonia@r4.test','via','google')))->>'operarios' AS parte_operarios;
-- reemplazar el mismo día no duplica
SELECT r4_api(jsonb_build_object('op','parte_set','obra_id',(SELECT id FROM obras WHERE codigo='36'),'fecha','2026-11-02',
  'operarios', jsonb_build_array(jsonb_build_object('id',(SELECT id FROM operarios WHERE nombre='Oficial Uno'))),
  'actor', jsonb_build_object('email','encargado@r4.test','via','google')))->>'operarios' AS parte_reemplazado;
SELECT (o->>'jornadas_registradas') AS jornadas_reg, (o->>'avance') AS avance, (o->>'coste_mo') AS coste_mo, (o->>'estado') AS estado
  FROM jsonb_array_elements(r4_obras_json(true)) o WHERE o->>'codigo' = '36';
-- mod 1 del original (48.000 → 45.000, 27 jornadas) y extensión 1 (+3.000, 3 jornadas): manda el último mod
SELECT r4_api(jsonb_build_object('op','obra_version','obra_id',(SELECT id FROM obras WHERE codigo='36'),'linea','0','importe','45000','jornadas','27','material','11000','motivo','80 mecanovigas en vez de 100','actor',jsonb_build_object('via','password')))->>'version' AS mod1;
SELECT r4_api(jsonb_build_object('op','obra_version','obra_id',(SELECT id FROM obras WHERE codigo='36'),'linea','nueva','importe','2000','jornadas','2','motivo','Extra','actor',jsonb_build_object('via','password')))->>'linea' AS ext1;
SELECT (o->>'importe') AS importe_vigente, (o->>'jornadas_presupuesto') AS jornadas_vigentes FROM jsonb_array_elements(r4_obras_json(true)) o WHERE o->>'codigo' = '36';
-- costes: material de obra (encargado sí), indirecto (encargado no, secretaría sí)
SELECT r4_api(jsonb_build_object('op','coste_add','tipo','directo','categoria','material','obra_id',(SELECT id FROM obras WHERE codigo='36'),'concepto','Sacos de mortero','importe','500','actor',jsonb_build_object('email','encargado@r4.test','via','google')))->>'insertados' AS material_encargado;
SELECT r4_api('{"op":"coste_add","tipo":"indirecto","categoria":"seguro","concepto":"Seguro RC","importe":"1200","periodicidad":"anual","actor":{"email":"encargado@r4.test","via":"google"}}'::jsonb)->>'forbidden' AS indirecto_encargado;
SELECT r4_api('{"op":"coste_add","costes":[{"tipo":"indirecto","categoria":"seguro","concepto":"Seguro RC","importe":"1200","periodicidad":"anual","origen":"excel"},{"tipo":"indirecto","categoria":"nomina_estructura","concepto":"Nómina secretaría","importe":"2000","periodicidad":"mensual","origen":"excel"}],"actor":{"email":"sonia@r4.test","via":"google"}}'::jsonb)->>'insertados' AS lote_excel;
SELECT r4_kpis_costes()->>'ci_mensual' AS ci_mensual;
-- almacén: entrada de 10 sacos a 8 € y salida de 3 a la obra 36 → coste de material 24 €
SELECT r4_api('{"op":"articulo_set","nombre":"Saco mortero R4","unidad":"saco","coste_unitario":"8","actor":{"email":"encargado@r4.test","via":"google"}}'::jsonb)->>'ok' AS articulo;
SELECT r4_api(jsonb_build_object('op','movimiento_add','articulo_id',(SELECT id FROM articulos WHERE nombre='Saco mortero R4'),'tipo','entrada','cantidad','10','actor',jsonb_build_object('email','encargado@r4.test','via','google')))->>'stock' AS stock_entrada;
SELECT r4_api(jsonb_build_object('op','movimiento_add','articulo_id',(SELECT id FROM articulos WHERE nombre='Saco mortero R4'),'tipo','salida','cantidad','3','obra_id',(SELECT id FROM obras WHERE codigo='36'),'actor',jsonb_build_object('email','encargado@r4.test','via','google')))->>'stock' AS stock_salida;
SELECT (o->>'coste_material') AS coste_material_obra FROM jsonb_array_elements(r4_obras_json(true)) o WHERE o->>'codigo' = '36';
-- certificación final: borrador → enviada → (cliente) conforme → (Dirección) facturada
INSERT INTO clientes (nombre, email) VALUES ('Cliente Portal', 'cliente@r4.test');
UPDATE obras SET cliente_id = (SELECT id FROM clientes WHERE email = 'cliente@r4.test') WHERE codigo = '36';
SELECT r4_api(jsonb_build_object('op','cert_set','obra_id',(SELECT id FROM obras WHERE codigo='36'),'tipo','final','importe','48000','actor',jsonb_build_object('email','sonia@r4.test','via','google')))->>'ok' AS cert_borrador;
SELECT r4_api(jsonb_build_object('op','cert_estado','id',(SELECT max(id) FROM certificaciones),'estado','enviada','actor',jsonb_build_object('email','sonia@r4.test','via','google')))->>'estado' AS cert_enviada;
SELECT r4_api(jsonb_build_object('op','cert_estado','id',(SELECT max(id) FROM certificaciones),'estado','facturada','actor',jsonb_build_object('email','sonia@r4.test','via','google')))->>'forbidden' AS secretaria_no_factura;
-- el cliente pide acceso por «03 Clientes», Dirección lo aprueba vinculado a su ficha y da conformidad desde su portal
SELECT r4_auth_login('{"email":"cliente@r4.test","nombre":"Cliente Portal","solicitud":"cliente"}'::jsonb)->>'estado' AS cliente_pendiente;
SELECT solicitud FROM usuarios WHERE email = 'cliente@r4.test';
SELECT r4_api('{"op":"usuario_set","email":"cliente@r4.test","rol":"cliente","estado":"activo","actor":{"via":"password"}}'::jsonb)->>'rol' AS cliente_aprobado;
SELECT (r4_api('{"op":"summary","actor":{"email":"cliente@r4.test","via":"google"}}'::jsonb)->'data'->'portal'->'obras'->0->>'codigo') AS portal_obra,
       (r4_api('{"op":"summary","actor":{"email":"cliente@r4.test","via":"google"}}'::jsonb)->'data'->'portal'->'obras'->0) ? 'coste_mo' AS portal_ve_costes,
       (r4_api('{"op":"summary","actor":{"email":"cliente@r4.test","via":"google"}}'::jsonb)->'data') ? 'mensajes' AS portal_ve_bandeja;
SELECT r4_api(jsonb_build_object('op','cert_conforme','id',(SELECT max(id) FROM certificaciones),'actor',jsonb_build_object('email','cliente@r4.test','via','google')))->>'estado' AS cliente_conforme;
SELECT r4_api('{"op":"set_etapa","id":1,"etapa":"visita","actor":{"email":"cliente@r4.test","via":"google"}}'::jsonb)->>'forbidden' AS cliente_no_crm;
SELECT estado FROM obras WHERE codigo = '36';
SELECT r4_api(jsonb_build_object('op','cert_estado','id',(SELECT max(id) FROM certificaciones),'estado','facturada','actor',jsonb_build_object('via','password')))->>'estado' AS facturada;
-- presupuesto estándar: 3 mecanovigas × 3,20 m + 60 m² apuntalamiento, +20 % por acceso → aceptado → obra
UPDATE partidas SET precio = 100, material_pct = 50, jornadas_ud = 0.5 WHERE codigo = 'MV-01';
UPDATE partidas SET precio = 10, material_pct = 20, jornadas_ud = 0.05 WHERE codigo = 'AP-01';
SELECT r4_api(jsonb_build_object('op','presupuesto_set','codigo','37','titulo','Mecanovigas portal','ajuste_pct','20','lineas', jsonb_build_array(
   jsonb_build_object('partida_id',(SELECT id FROM partidas WHERE codigo='MV-01'),'descripcion','Mecanoviga','unidad','ml','cantidad','9.6','precio','100','material_pct','50','jornadas_ud','0.5'),
   jsonb_build_object('partida_id',(SELECT id FROM partidas WHERE codigo='AP-01'),'descripcion','Apuntalamiento','unidad','m²','cantidad','60','precio','10','material_pct','20','jornadas_ud','0.05')),
   'actor', jsonb_build_object('email','comercial@r4.test','via','google')))->'totales' AS totales_37;
SELECT r4_api(jsonb_build_object('op','presupuesto_estado','id',(SELECT id FROM presupuestos WHERE codigo='37'),'estado','aceptado','actor',jsonb_build_object('email','comercial@r4.test','via','google')))->>'forbidden' AS comercial_no_aprueba;
SELECT r4_api(jsonb_build_object('op','presupuesto_estado','id',(SELECT id FROM presupuestos WHERE codigo='37'),'estado','aceptado','fecha_inicio','2026-11-16','actor',jsonb_build_object('via','password')))->>'estado' AS aceptado_dir;
SELECT (o->>'importe') AS obra37_importe, (o->>'jornadas_presupuesto') AS obra37_jornadas FROM jsonb_array_elements(r4_obras_json(true)) o WHERE o->>'codigo' = '37';
-- visibilidad: el comercial no ve costes ni márgenes; el encargado no ve indirectos
SELECT (r4_api('{"op":"summary","actor":{"email":"comercial@r4.test","via":"google"}}'::jsonb)->'data'->'obras'->0) ? 'margen_directo' AS comercial_ve_margen,
       jsonb_array_length(r4_api('{"op":"summary","actor":{"email":"encargado@r4.test","via":"google"}}'::jsonb)->'data'->'costes') AS costes_encargado,
       (SELECT count(*) FROM jsonb_array_elements(r4_api('{"op":"summary","actor":{"email":"encargado@r4.test","via":"google"}}'::jsonb)->'data'->'costes') c WHERE c->>'tipo' = 'indirecto') AS indirectos_encargado;

-- 10) Endurecimiento v1.5 (revisión del Verifier)
SELECT (r4_api('{"op":"summary","actor":{"email":"encargado@r4.test","via":"google"}}'::jsonb)->'data') ? 'mensajes' AS encargado_ve_bandeja,
       (r4_api('{"op":"summary","actor":{"email":"comercial@r4.test","via":"google"}}'::jsonb)->'data'->'config') ? 'coste_jornada_oficial' AS comercial_ve_tarifas,
       (r4_api('{"op":"summary","actor":{"email":"sonia@r4.test","via":"google"}}'::jsonb)->'data'->'config') ? 'coste_jornada_oficial' AS secretaria_ve_tarifas;
SELECT r4_api(jsonb_build_object('op','parte_set','obra_id',(SELECT id FROM obras WHERE codigo='36'),'fecha','2020-01-06','operarios','[]'::jsonb,'actor',jsonb_build_object('email','encargado@r4.test','via','google')))->>'forbidden' AS encargado_parte_antiguo;
SELECT r4_api(jsonb_build_object('op','coste_add','tipo','directo','categoria','material','obra_id',(SELECT id FROM obras WHERE codigo='36'),'concepto','Abono','importe','-9000','actor',jsonb_build_object('email','encargado@r4.test','via','google')))->>'forbidden' AS encargado_negativo;
SELECT r4_api('{"op":"coste_add","tipo":"directo","categoria":"material","obra_id":999999,"concepto":"x","importe":"1","actor":{"via":"password"}}'::jsonb)->>'error' AS obra_inexistente;
SELECT r4_api('{"op":"doc_permiso","nombre":"f.pdf","actor":{"email":"encargado@r4.test","via":"google"}}'::jsonb)->>'ok' AS doc_encargado,
       r4_api('{"op":"doc_permiso","nombre":"f.pdf","actor":{"email":"comercial@r4.test","via":"google"}}'::jsonb)->>'forbidden' AS doc_comercial;
SELECT r4_api(jsonb_build_object('op','cert_set','obra_id',(SELECT id FROM obras WHERE codigo='36'),'tipo','parcial','importe','500','notas','interna','actor',jsonb_build_object('via','password')))->>'ok' AS cert_borrador_interna;
SELECT (SELECT count(*) FROM jsonb_array_elements(r4_api('{"op":"summary","actor":{"email":"cliente@r4.test","via":"google"}}'::jsonb)->'data'->'portal'->'obras'->0->'certificaciones') c
         WHERE c->>'estado' = 'borrador' OR c ? 'conforme_por') AS portal_borradores_o_conforme_por;
-- 12 filas mensuales del mismo concepto cuentan una vez
SELECT r4_kpis_costes()->>'ci_mensual' AS ci_antes;
SELECT r4_api(jsonb_build_object('op','coste_add','costes',(SELECT jsonb_agg(jsonb_build_object('tipo','indirecto','categoria','oficina','concepto','Alquiler oficina','importe','800','periodicidad','mensual','fecha',(date '2026-01-01' + (g || ' month')::interval)::date::text)) FROM generate_series(0, 11) g),'actor',jsonb_build_object('via','password')))->>'insertados' AS doce_meses;
SELECT r4_kpis_costes()->>'ci_mensual' AS ci_despues;
SELECT r4_api(jsonb_build_object('op','obra_set','id',(SELECT id FROM obras WHERE codigo='36'),'estado','facturada','actor',jsonb_build_object('email','sonia@r4.test','via','google')))->>'forbidden' AS secretaria_no_factura_obra;
-- 11) Presupuestos v1.6: serie R4-AANNN, capítulos → partidas → mediciones, GG/BI/IVA, base de partidas por fuente, portal
DO $t$
DECLARE
  yy  text := to_char(now() AT TIME ZONE 'Europe/Madrid', 'YY');
  cli bigint := (SELECT id FROM clientes WHERE email = 'cliente@r4.test');
  dir jsonb := jsonb_build_object('via', 'password');
  com jsonb := jsonb_build_object('email', 'comercial@r4.test', 'via', 'google');
  clie jsonb := jsonb_build_object('email', 'cliente@r4.test', 'via', 'google');
  caps jsonb; r jsonb; pid bigint; pid2 bigint; t jsonb;
BEGIN
  UPDATE r4_config SET valor = 'R4-' || yy || '083' WHERE clave = 'presupuesto_ultimo';
  ASSERT r4_siguiente_serie() = 'R4-' || yy || '084', 'serie tras el último emitido fuera: ' || r4_siguiente_serie();
  caps := jsonb_build_array(
    jsonb_build_object('numero', '1', 'titulo', 'ACTUACIONES EN SÓTANO', 'memoria', 'Memoria del capítulo', 'faltas', 'Residuos', 'lineas', '[]'::jsonb),
    jsonb_build_object('numero', '1.2', 'titulo', 'REPARACIONES', 'lineas', jsonb_build_array(
      jsonb_build_object('codigo', '1.2.1', 'descripcion', 'Reparación de viguetas', 'descripcion_larga', 'Saneado, pasivado y mortero', 'unidad', 'Ml',
                         'cantidad', '10', 'precio', '50', 'material_pct', '30', 'jornadas_ud', '0.2',
                         'mediciones', jsonb_build_array(jsonb_build_object('t', '1ª crujía', 'n', 2, 'l', 3.5, 'p', 7), jsonb_build_object('t', 'Incremento 10 %', 'n', 0.1, 'l', 30, 'p', 3, 'pct', 10))),
      jsonb_build_object('codigo', '1.2.2', 'descripcion', 'Reducción de pintura', 'unidad', 'M²', 'cantidad', '-2', 'precio', '100'))),
    jsonb_build_object('numero', '2', 'titulo', 'MEDIOS AUXILIARES', 'lineas', jsonb_build_array(
      jsonb_build_object('codigo', '2.1', 'descripcion', 'Andamio', 'unidad', 'mes', 'cantidad', '3', 'precio', '30'))));
  -- el comercial crea el presupuesto sin código: toma la serie y registra las partidas del arquitecto para ese cliente
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Reparación de patologías · prueba', 'cliente_id', cli, 'cabecera', 'MEDICIONES Y PRESUPUESTO',
        'autor', 'Arquitecta de prueba', 'gg_pct', '13', 'bi_pct', '6', 'iva_pct', '10', 'origen', 'xls', 'registrar_partidas', 'true', 'capitulos', caps, 'actor', com));
  ASSERT r->>'ok' = 'true', 'presupuesto_set v1.6: ' || r::text;
  ASSERT r->>'codigo' = 'R4-' || yy || '084', 'código de serie: ' || (r->>'codigo');
  pid := (r->>'id')::bigint; t := r->'totales';
  ASSERT (t->>'pem')::numeric = 390 AND (t->>'gg')::numeric = 50.70 AND (t->>'bi')::numeric = 23.40 AND (t->>'base')::numeric = 464.10
     AND (t->>'iva')::numeric = 46.41 AND (t->>'total_con_iva')::numeric = 510.51 AND (t->>'total')::numeric = 464.10, 'totales: ' || t::text;
  ASSERT r4_siguiente_serie() = 'R4-' || yy || '085', 'la serie avanza';
  -- documento completo
  r := r4_api(jsonb_build_object('op', 'presupuesto_get', 'id', pid, 'actor', com));
  ASSERT jsonb_array_length(r->'presupuesto'->'capitulos') = 3, 'capítulos';
  ASSERT r->'presupuesto'->'capitulos'->1->'lineas'->0->'mediciones'->1->>'pct' = '10', 'mediciones con porcentaje';
  ASSERT r->'presupuesto'->'capitulos'->0->>'faltas' = 'Residuos', 'faltas internas visibles para el equipo';
  ASSERT r->'presupuesto'->'empresa'->>'nombre' = 'R4 Rehabilitación de Estructuras', 'datos de empresa';
  -- base «proyecto» del cliente: 3 partidas enlazadas; volver a guardar no duplica
  ASSERT (SELECT count(*) FROM partidas WHERE fuente = 'proyecto' AND fuente_ref = 'R4-' || yy || '084' AND cliente_id = cli) = 3, 'partidas de proyecto';
  ASSERT (SELECT count(*) FROM presupuesto_lineas WHERE presupuesto_id = pid AND partida_id IS NULL) = 0, 'líneas enlazadas a su partida';
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'id', pid, 'registrar_partidas', 'true', 'capitulos', caps, 'actor', com));
  ASSERT (SELECT count(*) FROM partidas WHERE fuente = 'proyecto' AND fuente_ref = 'R4-' || yy || '084') = 3, 'sin duplicados al regrabar';
  -- precio negativo: rechazado sin romper nada; cantidad negativa (reducción): admitida
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'id', pid, 'capitulos', jsonb_build_array(jsonb_build_object('numero', '1', 'lineas',
        jsonb_build_array(jsonb_build_object('descripcion', 'x', 'cantidad', '1', 'precio', '-5')))), 'actor', com));
  ASSERT r->>'ok' = 'false' AND (SELECT count(*) FROM presupuesto_lineas WHERE presupuesto_id = pid) = 3, 'precio negativo: ' || r::text;
  -- libro de la construcción por año (el comercial no puede; Dirección sí); edición nueva desactiva la anterior
  ASSERT r4_api(jsonb_build_object('op', 'partidas_importar', 'fuente', 'libro', 'anio', '2026', 'partidas', '[]'::jsonb, 'actor', com))->>'forbidden' = 'true', 'comercial no importa libro';
  r := r4_api(jsonb_build_object('op', 'partidas_importar', 'fuente', 'libro', 'anio', '2026', 'fuente_ref', 'Libro de precios 2026', 'actor', dir, 'partidas', jsonb_build_array(
        jsonb_build_object('codigo', 'EHA010', 'descripcion', 'Reparación de hormigón armado en viga', 'unidad', 'm²', 'precio', '85.40'),
        jsonb_build_object('codigo', 'EHA010', 'descripcion', 'Duplicada en el mismo archivo', 'unidad', 'm²', 'precio', '1'),
        jsonb_build_object('codigo', 'AND010', 'descripcion', 'Andamio tubular', 'unidad', 'm²', 'precio', '7.10'))));
  ASSERT (r->>'nuevas')::int = 2, 'libro 2026: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'partidas_importar', 'fuente', 'libro', 'anio', '2027', 'fuente_ref', 'Libro de precios 2027', 'desactivar_anteriores', 'true', 'actor', dir,
        'partidas', jsonb_build_array(jsonb_build_object('codigo', 'EHA010', 'descripcion', 'Reparación de hormigón armado en viga', 'unidad', 'm²', 'precio', '88.00'))));
  ASSERT (r->>'nuevas')::int = 1 AND (SELECT count(*) FROM partidas WHERE fuente = 'libro' AND anio = 2026 AND activo) = 0, 'libro 2027 sustituye a 2026';
  r := r4_api(jsonb_build_object('op', 'partidas_buscar', 'q', 'reparacion hormigon', 'fuente', 'libro', 'actor', com));
  ASSERT jsonb_array_length(r->'partidas') = 1 AND r->'partidas'->0->>'anio' = '2027', 'búsqueda sin tildes, solo edición activa: ' || r::text;
  ASSERT jsonb_array_length(r4_api(jsonb_build_object('op', 'partidas_buscar', 'q', '%', 'actor', com))->'partidas') = 0, 'comodín escapado';
  -- base R4 propia: alta por técnico/Dirección
  r := r4_api(jsonb_build_object('op', 'partida_set', 'codigo', 'R4-VP-01', 'descripcion', 'Reparación de viga plana', 'descripcion_larga', 'Texto largo', 'unidad', 'ml', 'precio', '120', 'actor', dir));
  ASSERT (SELECT fuente FROM partidas WHERE id = (r->>'id')::bigint) = 'r4', 'partida R4';
  ASSERT (SELECT count(*) FROM jsonb_array_elements(r4_api(jsonb_build_object('op', 'summary', 'actor', com))->'data'->'partidas') e WHERE e->>'fuente' <> 'r4') = 0, 'summary: solo base R4';
  ASSERT NOT (r4_api(jsonb_build_object('op', 'summary', 'actor', com))->'data'->'presupuestos'->0 ? 'lineas'), 'summary sin líneas';
  -- ATLAS / compatibilidad: líneas sueltas van al capítulo 1
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Por WhatsApp', 'origen', 'atlas', 'lineas', jsonb_build_array(jsonb_build_object('descripcion', 'Mecanoviga', 'cantidad', '2', 'precio', '100')), 'actor', dir));
  pid2 := (r->>'id')::bigint;
  ASSERT r->>'codigo' = 'R4-' || yy || '085' AND (SELECT count(*) FROM presupuesto_capitulos WHERE presupuesto_id = pid2) = 1, 'líneas sueltas: ' || r::text;
  -- portal: el cliente no ve borradores; enviado sí, sin datos internos; nunca el de otro cliente
  ASSERT r4_api(jsonb_build_object('op', 'presupuesto_get', 'id', pid, 'actor', clie))->>'ok' = 'false', 'borrador oculto al cliente';
  PERFORM r4_api(jsonb_build_object('op', 'presupuesto_estado', 'id', pid, 'estado', 'enviado', 'actor', com));
  r := r4_api(jsonb_build_object('op', 'presupuesto_get', 'id', pid, 'actor', clie));
  ASSERT r->>'ok' = 'true', 'cliente ve su presupuesto enviado';
  ASSERT NOT (r->'presupuesto'->'capitulos'->1->'lineas'->0 ? 'material_pct') AND NOT (r->'presupuesto' ? 'notas')
     AND r->'presupuesto'->'capitulos'->0->'faltas' = 'null'::jsonb AND NOT (r->'presupuesto'->'totales' ? 'jornadas'), 'portal sin datos internos: ' || r::text;
  ASSERT r4_api(jsonb_build_object('op', 'presupuesto_get', 'id', pid2, 'actor', clie))->>'ok' = 'false', 'presupuesto de otro cliente';
  ASSERT (r4_api(jsonb_build_object('op', 'summary', 'actor', clie))->'data'->'portal'->'presupuestos'->0->>'total_con_iva')::numeric = 510.51, 'portal con IVA';
  -- aceptado → la obra hereda el código de serie y el importe sin IVA
  r := r4_api(jsonb_build_object('op', 'presupuesto_estado', 'id', pid, 'estado', 'aceptado', 'actor', dir));
  ASSERT (SELECT codigo FROM obras WHERE id = (r->>'obra_id')::bigint) = 'R4-' || yy || '084', 'obra con código de serie';
  ASSERT (SELECT importe FROM obra_presupuestos WHERE obra_id = (r->>'obra_id')::bigint) = 464.10, 'importe de obra sin IVA';
  -- revisión del Verifier: serie > 999, nº repetido legible, quitar el cliente, libro reimportado con otro nombre
  UPDATE r4_config SET valor = 'R4-' || yy || '999' WHERE clave = 'presupuesto_ultimo';
  ASSERT r4_siguiente_serie() = 'R4-' || yy || '1000', 'serie tras 999: ' || r4_siguiente_serie();
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'codigo', 'R4-' || yy || '084', 'titulo', 'Repetido', 'actor', com));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE 'ya existe un presupuesto con el nº%', 'nº repetido: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'id', pid2, 'cliente_id', cli, 'actor', dir));
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'id', pid2, 'cliente_id', '', 'actor', dir));
  ASSERT (SELECT cliente_id FROM presupuestos WHERE id = pid2) IS NULL, 'quitar el cliente';
  r := r4_api(jsonb_build_object('op', 'partidas_importar', 'fuente', 'libro', 'anio', '2027', 'fuente_ref', 'Libro 2027 (2ª carga)', 'actor', dir,
        'partidas', jsonb_build_array(jsonb_build_object('codigo', 'EHA010', 'descripcion', 'Reparación de hormigón armado en viga', 'unidad', 'm²', 'precio', '90.00'))));
  ASSERT (r->>'actualizadas')::int = 1 AND (SELECT count(*) FROM partidas WHERE fuente = 'libro' AND anio = 2027 AND codigo = 'EHA010') = 1, 'libro sin duplicar: ' || r::text;
  ASSERT r4_api(jsonb_build_object('op', 'partida_set', 'codigo', 'R4-VP-01', 'descripcion', 'Otra', 'actor', dir))->>'error' LIKE 'ya existe la partida%', 'partida R4 repetida';
  RAISE NOTICE 'Presupuestos v1.6: OK';
END $t$;
-- 12) Libro de precios con desglose (nota de voz 30 nov): capítulos, MO/materiales, precio directo en el presupuesto, GG 9 % + BI 15 %
DO $t$
DECLARE
  dir jsonb := jsonb_build_object('via', 'password');
  clie jsonb := jsonb_build_object('email', 'cliente@r4.test', 'via', 'google');
  cli bigint := (SELECT id FROM clientes WHERE email = 'cliente@r4.test');
  r jsonb; pid bigint; pt partidas%ROWTYPE; comp jsonb;
BEGIN
  ASSERT (SELECT valor FROM r4_config WHERE clave = 'presupuesto_gg') = '9' AND (SELECT valor FROM r4_config WHERE clave = 'presupuesto_bi') = '15', 'GG 9 % y BI 15 % por defecto';
  comp := jsonb_build_array(jsonb_build_object('c', 'MO-OF1', 'r', 0.2, 'u', 'h', 'd', 'Oficial (prueba)', 'p', 30, 'i', 6, 't', 'mo'),
                            jsonb_build_object('c', 'MO-PEON', 'r', 0.5, 'u', 'h', 'd', 'Peón (prueba)', 'p', 24, 'i', 12, 't', 'mo'),
                            jsonb_build_object('c', '%', 'r', 5, 'u', '%', 'd', 'Medios auxiliares', 'p', 18, 'i', 0.9, 't', 'aux'));
  r := r4_api(jsonb_build_object('op', 'partidas_importar', 'fuente', 'libro', 'anio', '2026', 'fuente_ref', 'COAATMCA nº 48', 'actor', dir, 'partidas', jsonb_build_array(
        jsonb_build_object('codigo', 'ZZ020', 'descripcion', 'Segunda en el libro', 'unidad', 'm²', 'precio', '100', 'capitulo', 'DEMOLICIONES', 'familia', 'Cubiertas',
                           'precio_mo', '40', 'precio_mat', '50', 'precio_maq', '5', 'precio_aux', '5', 'horas_mo', '1.2'),
        jsonb_build_object('codigo', 'AA010', 'descripcion', 'Partida de prueba con desglose', 'unidad', 'm²', 'precio', '18.90', 'capitulo', 'DEMOLICIONES', 'familia', 'Cubiertas',
                           'precio_mo', '18', 'precio_mat', '0', 'precio_maq', '0', 'precio_aux', '0.9', 'horas_mo', '0.7', 'descompuesto', comp))));
  ASSERT (r->>'nuevas')::int = 2, 'libro con desglose: ' || r::text;
  SELECT * INTO pt FROM partidas WHERE fuente = 'libro' AND anio = 2026 AND codigo = 'ZZ020';
  ASSERT pt.material_pct = 50 AND pt.jornadas_ud = 0.15 AND pt.capitulo = 'DEMOLICIONES' AND pt.familia = 'Cubiertas', '% material y jornadas desde el desglose';
  -- orden del libro (no alfabético) en el buscador por subcapítulo, con el desglose
  r := r4_api(jsonb_build_object('op', 'partidas_buscar', 'fuente', 'libro', 'anio', '2026', 'capitulo', 'DEMOLICIONES', 'familia', 'Cubiertas', 'actor', dir));
  ASSERT r->'partidas'->0->>'codigo' = 'ZZ020' AND (r->'partidas'->1->>'precio_mo')::numeric = 18 AND jsonb_array_length(r->'partidas'->1->'descompuesto') = 3, 'buscador por capítulo: ' || left(r::text, 300);
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(r4_api(jsonb_build_object('op', 'summary', 'actor', dir))->'data'->'partidas_capitulos') e
                  WHERE e->>'capitulo' = 'DEMOLICIONES' AND e->>'familia' = 'Cubiertas' AND (e->>'partidas')::int = 2), 'summary con capítulos del libro';
  -- reimportar con otros precios actualiza el desglose
  r := r4_api(jsonb_build_object('op', 'partidas_importar', 'fuente', 'libro', 'anio', '2026', 'actor', dir, 'partidas', jsonb_build_array(
        jsonb_build_object('codigo', 'ZZ020', 'descripcion', 'Segunda en el libro', 'unidad', 'm²', 'precio', '110', 'precio_mo', '44', 'precio_mat', '55', 'horas_mo', '1.6'))));
  ASSERT (SELECT precio_mo FROM partidas WHERE fuente = 'libro' AND anio = 2026 AND codigo = 'ZZ020') = 44
     AND (SELECT jornadas_ud FROM partidas WHERE fuente = 'libro' AND anio = 2026 AND codigo = 'ZZ020') = 0.2, 'reimportación con desglose';
  -- presupuesto nuevo: GG 9 % y BI 15 % al final; la línea guarda el desglose; el cliente solo ve el precio directo
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Con libro', 'cliente_id', cli, 'actor', dir, 'capitulos', jsonb_build_array(jsonb_build_object('numero', '1', 'titulo', 'DEMOLICIONES',
        'lineas', jsonb_build_array(jsonb_build_object('codigo', '1.1', 'descripcion', 'Partida de prueba con desglose', 'unidad', 'm²', 'cantidad', '100', 'precio', '18.90',
          'partida_id', (SELECT id FROM partidas WHERE fuente = 'libro' AND codigo = 'AA010'),
          'desglose', jsonb_build_object('precio', 18.90, 'mo', 18, 'mat', 0, 'maq', 0, 'aux', 0.9, 'horas', 0.7, 'codigo', 'AA010', 'fuente', 'Libro 2026', 'comp', comp)))))));
  pid := (r->>'id')::bigint;
  ASSERT (SELECT gg_pct FROM presupuestos WHERE id = pid) = 9 AND (SELECT bi_pct FROM presupuestos WHERE id = pid) = 15, 'GG/BI por defecto en el presupuesto';
  ASSERT (r->'totales'->>'pem')::numeric = 1890 AND (r->'totales'->>'gg')::numeric = 170.10 AND (r->'totales'->>'bi')::numeric = 283.50
     AND (r->'totales'->>'base')::numeric = 2343.60, 'PEM + 9 % + 15 %: ' || (r->'totales')::text;
  r := r4_api(jsonb_build_object('op', 'presupuesto_get', 'id', pid, 'actor', dir));
  ASSERT (r->'presupuesto'->'capitulos'->0->'lineas'->0->'desglose'->>'mo')::numeric = 18, 'desglose guardado en la línea';
  PERFORM r4_api(jsonb_build_object('op', 'presupuesto_estado', 'id', pid, 'estado', 'enviado', 'actor', dir));
  r := r4_api(jsonb_build_object('op', 'presupuesto_get', 'id', pid, 'actor', clie));
  ASSERT r->>'ok' = 'true' AND NOT (r->'presupuesto'->'capitulos'->0->'lineas'->0 ? 'desglose') AND (r->'presupuesto'->'capitulos'->0->'lineas'->0->>'precio')::numeric = 18.90, 'cliente: precio directo sin desglose';
  -- copiar del libro a la base R4 conserva el desglose
  r := r4_api(jsonb_build_object('op', 'partida_set', 'codigo', 'AA010', 'descripcion', 'Partida de prueba con desglose', 'unidad', 'm²', 'precio', '18.90', 'precio_mo', '18', 'precio_mat', '0', 'horas_mo', '0.7', 'descompuesto', comp, 'actor', dir));
  SELECT * INTO pt FROM partidas WHERE id = (r->>'id')::bigint;
  ASSERT pt.fuente = 'r4' AND pt.precio_mo = 18 AND pt.material_pct = 0 AND pt.jornadas_ud = 0.088 AND jsonb_array_length(pt.descompuesto) = 3, 'copia a la base R4 con desglose';
  -- editar la copia: el desglose se puede corregir; reimportar la base R4 sin desglose no pisa % material ni jornadas
  r := r4_api(jsonb_build_object('op', 'partida_set', 'id', pt.id, 'precio', '20', 'precio_mo', '19', 'actor', dir));
  ASSERT (SELECT precio_mo FROM partidas WHERE id = pt.id) = 19, 'partida_set edita el desglose';
  PERFORM r4_api(jsonb_build_object('op', 'partida_set', 'codigo', 'VX-01', 'descripcion', 'Propia de R4', 'material_pct', '25', 'jornadas_ud', '0.5', 'actor', dir));
  PERFORM r4_api(jsonb_build_object('op', 'partidas_importar', 'fuente', 'r4', 'actor', dir, 'partidas', jsonb_build_array(jsonb_build_object('codigo', 'VX-01', 'descripcion', 'Propia de R4', 'precio', '50'))));
  ASSERT (SELECT material_pct FROM partidas WHERE fuente = 'r4' AND codigo = 'VX-01') = 25 AND (SELECT jornadas_ud FROM partidas WHERE fuente = 'r4' AND codigo = 'VX-01') = 0.5, 'reimportar R4 conserva % y jornadas';
  PERFORM r4_api(jsonb_build_object('op', 'partidas_importar', 'fuente', 'r4', 'actor', dir, 'partidas', jsonb_build_array(jsonb_build_object('codigo', 'VX-01', 'descripcion', 'Propia de R4', 'material_pct', '30'))));
  ASSERT (SELECT material_pct FROM partidas WHERE fuente = 'r4' AND codigo = 'VX-01') = 30, '% puesto a mano en la importación';
  -- el summary no lleva el descompuesto de la base R4 (se pide con partidas_buscar): no crece con el libro
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r4_api(jsonb_build_object('op', 'summary', 'actor', dir))->'data'->'partidas') e WHERE e ? 'descompuesto'), 'summary sin descompuesto';
  ASSERT (SELECT precio_mo FROM partidas WHERE id = pt.id) = 19, 'el summary conserva el resto';
  RAISE NOTICE 'Libro con desglose v1.7: OK';
END $t$;

-- 13) Puesta en marcha v1.9 (notas de voz 13 dic): subcontrata, fin por contrato, paradas, recorrido de la solicitud, agenda, tareas, ampliaciones y ATLAS equipo
DO $t$
DECLARE
  dir  jsonb := jsonb_build_object('via', 'password');
  sec  jsonb := jsonb_build_object('email', 'sonia@r4.test', 'via', 'google');
  enc  jsonb := jsonb_build_object('email', 'encargado@r4.test', 'via', 'google');
  com  jsonb := jsonb_build_object('email', 'comercial@r4.test', 'via', 'google');
  clie jsonb := jsonb_build_object('email', 'cliente@r4.test', 'via', 'google');
  cli  bigint := (SELECT id FROM clientes WHERE email = 'cliente@r4.test');
  r jsonb; o jsonb; oid bigint; opid bigint; pid bigint; aid bigint; pid2 bigint; tid bigint; cita bigint; n int;
BEGIN
  -- obra por subcontrata: sin partes; coste = lo pactado (o lo facturado si es más); fin por contrato manda
  r := r4_api(jsonb_build_object('op', 'obra_set', 'codigo', 'SUB-1', 'titulo', 'Hotel (subcontrata)', 'fecha_inicio', '2026-11-02', 'importe', '20000', 'jornadas', '0',
        'ejecucion', 'subcontrata', 'subcontrata', 'Estructuras Benjamín', 'subcontrata_importe', '12000', 'subcontrata_material', 'true', 'fecha_fin_manual', '2027-01-04', 'actor', dir));
  ASSERT r->>'ok' = 'true', 'obra subcontrata: ' || r::text; oid := (r->>'id')::bigint;
  SELECT e INTO o FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = oid::text;
  ASSERT o->>'ejecucion' = 'subcontrata' AND o->>'fecha_fin' = '2027-01-04' AND o->>'fecha_fin_calculada' = '2026-11-02' AND (o->>'coste_subcontrata')::numeric = 12000
     AND (o->>'margen_directo')::numeric = 40 AND (o->>'control_pendiente')::boolean = false, 'subcontrata: fin, coste y margen · ' || o::text;
  PERFORM r4_api(jsonb_build_object('op', 'coste_add', 'tipo', 'directo', 'categoria', 'subcontrata', 'obra_id', oid, 'concepto', 'Certificación 1 subcontrata', 'importe', '6000', 'actor', dir));
  SELECT e INTO o FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = oid::text;
  ASSERT (o->>'coste_subcontrata')::numeric = 12000 AND (o->>'subcontrata_facturado')::numeric = 6000 AND (o->>'avance')::numeric = 50 AND (o->>'coste_directo')::numeric = 12000, 'facturado no duplica el pactado · ' || o::text;
  PERFORM r4_api(jsonb_build_object('op', 'coste_add', 'tipo', 'directo', 'categoria', 'subcontrata', 'obra_id', oid, 'concepto', 'Certificación 2 subcontrata', 'importe', '8000', 'actor', dir));
  SELECT e INTO o FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = oid::text;
  ASSERT (o->>'coste_subcontrata')::numeric = 14000 AND (o->>'avance')::numeric = 100, 'si factura más de lo pactado, manda lo facturado';
  r := r4_api(jsonb_build_object('op', 'obra_set', 'id', oid, 'avance_manual', '35', 'actor', dir));
  ASSERT (SELECT (e->>'avance')::numeric FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = oid::text) = 35, 'avance a mano';
  -- quien no ve costes no cambia el importe pactado ni lo ve; el cliente no ve la subcontrata
  INSERT INTO usuarios (email, rol, estado) VALUES ('tecnico@r4.test', 'tecnico', 'activo') ON CONFLICT (email) DO UPDATE SET rol = 'tecnico', estado = 'activo';
  r := r4_api(jsonb_build_object('op', 'obra_set', 'id', oid, 'subcontrata_importe', '1', 'subcontrata', 'Benjamín Estructuras', 'actor', jsonb_build_object('email', 'tecnico@r4.test', 'via', 'google')));
  ASSERT r->>'ok' = 'true' AND (SELECT subcontrata_importe FROM obras WHERE id = oid) = 12000 AND (SELECT subcontrata FROM obras WHERE id = oid) = 'Benjamín Estructuras', 'el técnico cambia el nombre pero no lo pactado: ' || r::text;
  ASSERT NOT (SELECT e ? 'subcontrata_importe' FROM jsonb_array_elements(r4_obras_json(false)) e WHERE e->>'id' = oid::text), 'sin permiso de costes no viaja el importe';
  UPDATE obras SET cliente_id = cli WHERE id = oid;
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r4_portal(cli)->'obras') e WHERE e ? 'subcontrata' OR e ? 'ejecucion' OR e ? 'parada_motivo' OR e ? 'tareas_pendientes'), 'portal del cliente sin subcontrata';
  r := r4_api(jsonb_build_object('op', 'obra_set', 'id', oid, 'fecha_fin_manual', '2026-10-01', 'actor', dir));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%anterior al inicio%', 'fin antes del inicio: ' || r::text;
  ASSERT (SELECT fecha_fin_manual FROM obras WHERE id = oid) = '2027-01-04', 'el fin no cambió';

  -- parar y reanudar: los laborables de la parada se suman al plazo calculado
  r := r4_api(jsonb_build_object('op', 'obra_set', 'codigo', 'PAR-1', 'titulo', 'Obra que se para', 'fecha_inicio', '2026-11-02', 'oficiales', 2, 'peones', 0, 'importe', '10000', 'jornadas', '20', 'estado', 'en_curso', 'actor', dir));
  pid := (r->>'id')::bigint;
  ASSERT (SELECT e->>'fecha_fin' FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = pid::text) = '2026-11-13', '20 jornadas ÷ 2 = 10 laborables';
  r := r4_api(jsonb_build_object('op', 'obra_parar', 'id', pid, 'motivo', 'Falta licencia', 'actor', enc));
  ASSERT r->>'forbidden' = 'true', 'el encargado no para obras';
  r := r4_api(jsonb_build_object('op', 'obra_parar', 'id', pid, 'motivo', 'Falta licencia', 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (SELECT estado FROM obras WHERE id = pid) = 'parada' AND (SELECT parada_motivo FROM obras WHERE id = pid) = 'Falta licencia', 'parada: ' || r::text;
  UPDATE obras SET parada_desde = current_date - 14 WHERE id = pid;    -- lleva dos semanas parada = 10 laborables
  SELECT e INTO o FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = pid::text;
  ASSERT (o->>'dias_parada')::int = 10 AND o->>'fecha_fin' = '2026-11-27', 'parada en marcha corre el fin: ' || (o->>'fecha_fin');
  r := r4_api(jsonb_build_object('op', 'obra_reanudar', 'id', pid, 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (r->>'dias')::int = 10 AND (SELECT dias_parada FROM obras WHERE id = pid) = 10 AND (SELECT parada_desde FROM obras WHERE id = pid) IS NULL, 'reanudar: ' || r::text;
  ASSERT (SELECT estado FROM obras WHERE id = pid) = 'en_curso' AND (SELECT parada_estado_previo FROM obras WHERE id = pid) IS NULL, 'al reanudar vuelve a como estaba (en curso, aunque no tenga partes)';
  -- una obra pendiente de inicio que se para y se reanuda sigue pendiente de inicio; la fecha de la parada no puede ser anterior a la obra
  r := r4_api(jsonb_build_object('op', 'obra_set', 'codigo', 'PAR-2', 'titulo', 'Obra pendiente que se para', 'fecha_inicio', to_char(current_date + 30, 'YYYY-MM-DD'), 'importe', '5000', 'jornadas', '10', 'actor', dir));
  pid2 := (r->>'id')::bigint;
  r := r4_api(jsonb_build_object('op', 'obra_parar', 'id', pid2, 'fecha', '1999-01-01', 'actor', dir));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%anterior al inicio%' AND (SELECT estado FROM obras WHERE id = pid2) = 'planificada', 'parada con fecha antigua: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'obra_parar', 'id', pid2, 'motivo', 'Falta la licencia', 'actor', dir));
  ASSERT r->>'ok' = 'true' AND (SELECT parada_estado_previo FROM obras WHERE id = pid2) = 'planificada', 'parar una pendiente: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'obra_reanudar', 'id', pid2, 'actor', dir));
  ASSERT r->>'estado' = 'planificada', 'la pendiente sigue pendiente: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'obra_set', 'id', pid2, 'estado', 'parada', 'actor', dir));
  r := r4_api(jsonb_build_object('op', 'obra_reanudar', 'id', pid2, 'actor', dir));
  ASSERT r->>'estado' = 'planificada', 'parada puesta desde la ficha: también recuerda cómo estaba · ' || r::text;
  -- de subcontrata a cuadrilla de R4: lo pactado deja de contar y no queda el nombre; lo ya facturado por ella sigue siendo coste
  r := r4_api(jsonb_build_object('op', 'obra_set', 'id', oid, 'ejecucion', 'propia', 'actor', dir));
  SELECT e INTO o FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = oid::text;
  ASSERT o->>'subcontrata' IS NULL AND o->>'subcontrata_importe' IS NULL AND (o->>'coste_subcontrata')::numeric = 14000 AND (SELECT NOT subcontrata_material FROM obras WHERE id = oid), 'a propia: ' || o::text;
  DELETE FROM costes WHERE obra_id = oid AND categoria = 'subcontrata';
  ASSERT (SELECT (e->>'coste_subcontrata')::numeric FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = oid::text) = 0, 'propia y sin facturas de subcontrata: coste 0';
  ASSERT (SELECT e->>'fecha_fin' FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = pid::text) = '2026-11-27', 'el plazo conserva la parada';
  r := r4_api(jsonb_build_object('op', 'obra_reanudar', 'id', pid, 'actor', sec));
  ASSERT r->>'ok' = 'false', 'no se reanuda lo que no está parado';
  -- parar desde «Datos» (estado) hace lo mismo
  PERFORM r4_api(jsonb_build_object('op', 'obra_set', 'id', pid, 'estado', 'parada', 'actor', dir));
  ASSERT (SELECT parada_desde FROM obras WHERE id = pid) = current_date, 'parada desde el formulario';
  PERFORM r4_api(jsonb_build_object('op', 'obra_set', 'id', pid, 'estado', 'en_curso', 'actor', dir));
  ASSERT (SELECT parada_desde FROM obras WHERE id = pid) IS NULL AND (SELECT dias_parada FROM obras WHERE id = pid) = 10, 'reanudar desde el formulario';

  -- recorrido de la solicitud: aceptar → visita (agenda) → presupuesto → emitido → aceptado → obra pendiente de inicio
  INSERT INTO oportunidades (cliente_id, titulo, etapa) VALUES (cli, 'Grietas en vigas (prueba)', 'nuevo') RETURNING id INTO opid;
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', opid, 'accion', 'aceptar', 'actor', enc));
  ASSERT r->>'forbidden' = 'true', 'el encargado no decide solicitudes';
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', opid, 'accion', 'aceptar', 'actor', com));
  ASSERT r->>'ok' = 'true' AND (SELECT etapa FROM oportunidades WHERE id = opid) = 'contactado', 'aceptar: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'Visita · Grietas en vigas', 'tipo', 'visita', 'fecha', '2026-12-15', 'hora', '09:30', 'duracion_min', '90',
        'oportunidad_id', opid, 'cliente_id', cli, 'lugar', 'Av. de prueba 1', 'actor', com));
  ASSERT r->>'ok' = 'true', 'visita: ' || r::text; cita := (r->>'id')::bigint;
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'visita' AND (SELECT to_char(visita_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD HH24:MI') FROM oportunidades WHERE id = opid) = '2026-12-15 09:30', 'la solicitud pasa a visita agendada';
  ASSERT (SELECT usuario_email FROM agenda WHERE id = cita) = 'comercial@r4.test' AND (SELECT to_char(fin AT TIME ZONE 'Europe/Madrid', 'HH24:MI') FROM agenda WHERE id = cita) = '11:00', 'cita en la agenda de quien la apunta, 90 min';
  -- agenda: cada uno la suya; secretaría y Dirección las de todos
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'id', cita, 'titulo', 'Otra cosa', 'actor', enc));
  ASSERT r->>'forbidden' = 'true', 'el encargado no cambia la cita de otro';
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'Cita ajena', 'fecha', '2026-12-16', 'hora', '10:00', 'usuario_email', 'comercial@r4.test', 'actor', enc));
  ASSERT r->>'forbidden' = 'true', 'el encargado no apunta en la agenda de otro';
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'Reunión de obra', 'tipo', 'obra', 'fecha', '2026-12-16', 'usuario_email', 'encargado@r4.test', 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (SELECT todo_el_dia FROM agenda WHERE id = (r->>'id')::bigint), 'secretaría apunta en la agenda del encargado (todo el día sin hora)';
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'Persona inexistente', 'fecha', '2026-12-16', 'usuario_email', 'nadie@r4.test', 'actor', dir));
  ASSERT r->>'ok' = 'false', 'agenda de alguien sin acceso';
  r := r4_api(jsonb_build_object('op', 'summary', 'actor', enc));
  ASSERT jsonb_array_length(r->'data'->'agenda') = 2 AND jsonb_array_length(r->'data'->'agenda_personas') >= 3 AND (r->'data'->'agenda'->0->>'hora') = '09:30', 'el encargado ve la agenda del equipo: ' || (r->'data'->'agenda')::text;
  r := r4_api(jsonb_build_object('op', 'summary', 'actor', clie));
  ASSERT NOT (r->'data' ? 'agenda') AND NOT (r->'data' ? 'tareas'), 'el cliente no ve agenda ni tareas';
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'x', 'fecha', '2026-12-16', 'actor', clie));
  ASSERT r->>'ok' = 'false', 'el cliente no usa la agenda';
  -- anular la visita devuelve la solicitud a «pendiente de agendar»; volver a agendar la recupera
  PERFORM r4_api(jsonb_build_object('op', 'agenda_estado', 'id', cita, 'estado', 'cancelada', 'actor', com));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'contactado' AND (SELECT visita_at FROM oportunidades WHERE id = opid) IS NULL, 'visita anulada';
  PERFORM r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'Visita · Grietas en vigas', 'tipo', 'visita', 'fecha', '2026-12-17', 'hora', '12:00', 'oportunidad_id', opid, 'actor', com));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'visita', 'visita reagendada';
  -- presupuesto ligado a la solicitud
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Reparación de vigas (prueba v1.9)', 'cliente_id', cli, 'oportunidad_id', opid, 'gg_pct', '0', 'bi_pct', '0', 'actor', com,
        'capitulos', jsonb_build_array(jsonb_build_object('numero', '1', 'titulo', 'REPARACIÓN', 'lineas', jsonb_build_array(
          jsonb_build_object('descripcion', 'Reparación de viga', 'unidad', 'ml', 'cantidad', '10', 'precio', '100', 'material_pct', '40', 'jornadas_ud', '0.5'))))));
  ASSERT r->>'ok' = 'true', 'presupuesto de la solicitud: ' || r::text; pid2 := (r->>'id')::bigint;
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'presupuesto', 'la solicitud pasa a presupuesto';
  SELECT e INTO o FROM jsonb_array_elements(r4_api(jsonb_build_object('op', 'summary', 'actor', com))->'data'->'oportunidades') e WHERE e->>'id' = opid::text;
  ASSERT o->>'pres_estado' = 'borrador' AND (o->>'pres_id')::bigint = pid2 AND o ? 'visita_at' AND o->>'obra_id' IS NULL, 'summary con el recorrido: ' || o::text;
  PERFORM r4_api(jsonb_build_object('op', 'presupuesto_estado', 'id', pid2, 'estado', 'rechazado', 'actor', com));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'perdido' AND (SELECT motivo_perdida FROM oportunidades WHERE id = opid) LIKE 'Presupuesto % no aceptado', 'presupuesto no aceptado → solicitud perdida';
  PERFORM r4_api(jsonb_build_object('op', 'presupuesto_estado', 'id', pid2, 'estado', 'enviado', 'actor', com));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'presupuesto' AND (SELECT motivo_perdida FROM oportunidades WHERE id = opid) IS NULL, 'reabierto al volver a emitir';
  r := r4_api(jsonb_build_object('op', 'presupuesto_estado', 'id', pid2, 'estado', 'aceptado', 'actor', dir));
  ASSERT r->>'ok' = 'true' AND (SELECT etapa FROM oportunidades WHERE id = opid) = 'aceptado', 'aceptado: ' || r::text;
  aid := (r->>'obra_id')::bigint;
  SELECT e INTO o FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = aid::text;
  ASSERT o->>'estado' = 'planificada' AND o->>'fecha_inicio' IS NULL AND (o->>'importe')::numeric = 1000, 'obra pendiente de inicio y sin planificar: ' || o::text;
  ASSERT (SELECT (e->>'obra_id')::bigint FROM jsonb_array_elements(r4_api(jsonb_build_object('op', 'summary', 'actor', com))->'data'->'oportunidades') e WHERE e->>'id' = opid::text) = aid, 'la solicitud enlaza con su obra';
  -- no se acepta una solicitud: motivo y aviso; se puede reabrir
  INSERT INTO oportunidades (cliente_id, titulo, etapa) VALUES (cli, 'Obra en la península (prueba)', 'nuevo') RETURNING id INTO n;
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', n, 'accion', 'rechazar', 'motivo', 'Fuera de Mallorca', 'aviso', 'correo', 'actor', dir));
  ASSERT r->>'ok' = 'true' AND (SELECT etapa || '|' || motivo_perdida || '|' || rechazo_aviso FROM oportunidades WHERE id = n) = 'perdido|Fuera de Mallorca|correo', 'no se acepta';
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', n, 'accion', 'reabrir', 'actor', dir));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = n) = 'nuevo' AND (SELECT rechazo_aviso FROM oportunidades WHERE id = n) IS NULL, 'reabrir';
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', opid, 'accion', 'rechazar', 'actor', dir));
  ASSERT r->>'ok' = 'false', 'no se rechaza una solicitud con presupuesto aceptado';

  -- ampliación: R4-…-A1 ligada al original; al aceptarla suma una extensión a la obra (no abre otra)
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Ampliación: apeo adicional', 'ampliacion_de', pid2, 'gg_pct', '0', 'bi_pct', '0', 'actor', com,
        'capitulos', jsonb_build_array(jsonb_build_object('numero', '1', 'titulo', 'AMPLIACIÓN', 'lineas', jsonb_build_array(
          jsonb_build_object('descripcion', 'Apeo adicional', 'unidad', 'ud', 'cantidad', '2', 'precio', '150', 'material_pct', '50', 'jornadas_ud', '1'))))));
  ASSERT r->>'ok' = 'true' AND r->>'codigo' = (SELECT codigo FROM presupuestos WHERE id = pid2) || '-A1', 'ampliación A1: ' || r::text;
  n := (r->>'id')::int;
  ASSERT (SELECT cliente_id FROM presupuestos WHERE id = n) = cli AND (SELECT oportunidad_id FROM presupuestos WHERE id = n) IS NULL, 'hereda el cliente y no toca la solicitud';
  ASSERT r4_siguiente_serie() !~ '-A', 'la serie no cuenta las ampliaciones';
  r := r4_api(jsonb_build_object('op', 'presupuesto_estado', 'id', n, 'estado', 'aceptado', 'actor', dir));
  ASSERT r->>'ok' = 'true' AND (r->>'ampliacion')::boolean AND (r->>'obra_id')::bigint = aid AND (r->>'linea')::int = 1, 'ampliación aceptada: ' || r::text;
  SELECT e INTO o FROM jsonb_array_elements(r4_obras_json(true)) e WHERE e->>'id' = aid::text;
  ASSERT (o->>'importe')::numeric = 1300 AND (o->>'jornadas_presupuesto')::numeric = 7 AND jsonb_array_length(o->'lineas') = 2 AND o->'lineas'->1->>'motivo' LIKE 'Ampliación %-A1 · %', 'la obra suma la ampliación: ' || o::text;
  ASSERT (SELECT count(*) FROM obras WHERE presupuesto_id = n) = 0, 'no abre otra obra';
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Segunda', 'ampliacion_de', pid2, 'actor', com, 'capitulos', '[]'::jsonb));
  ASSERT r->>'codigo' LIKE '%-A2', 'segunda ampliación A2';
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Ampliación de ampliación', 'ampliacion_de', n, 'actor', com));
  ASSERT r->>'ok' = 'false', 'no se amplía una ampliación';

  -- tareas por obra
  r := r4_api(jsonb_build_object('op', 'tarea_set', 'obra_id', aid, 'texto', 'Llevar dos borriquetas', 'fecha_limite', '2026-12-18', 'asignado', 'Joan', 'actor', enc));
  ASSERT r->>'ok' = 'true', 'tarea: ' || r::text; tid := (r->>'id')::bigint;
  r := r4_api(jsonb_build_object('op', 'tarea_set', 'obra_id', aid, 'texto', 'No debería', 'actor', com));
  ASSERT r->>'forbidden' = 'true', 'el comercial no apunta tareas de obra';
  ASSERT (SELECT (e->>'tareas_pendientes')::int FROM jsonb_array_elements(r4_obras_json(false)) e WHERE e->>'id' = aid::text) = 1, 'la obra cuenta sus tareas pendientes';
  PERFORM r4_api(jsonb_build_object('op', 'tarea_estado', 'id', tid, 'estado', 'hecha', 'actor', enc));
  ASSERT (SELECT estado || '|' || hecha_por FROM obra_tareas WHERE id = tid) = 'hecha|encargado@r4.test', 'tarea hecha';
  ASSERT (SELECT (e->>'tareas_pendientes')::int FROM jsonb_array_elements(r4_obras_json(false)) e WHERE e->>'id' = aid::text) = 0, 'ya no cuenta';

  -- ATLAS equipo (WhatsApp): solo personas del equipo con su teléfono; agenda y tareas
  r := r4_api(jsonb_build_object('op', 'usuario_set', 'email', 'encargado@r4.test', 'telefono', '+34 600 11 22 33', 'actor', dir));
  ASSERT r->>'ok' = 'true' AND (SELECT telefono FROM usuarios WHERE email = 'encargado@r4.test') = '+34600112233', 'teléfono del equipo: ' || r::text;
  ASSERT (r4_atlas('{"op":"contexto","telefono":"34699999999"}'::jsonb)->>'equipo')::boolean = false, 'un número desconocido no es del equipo';
  r := r4_atlas('{"op":"contexto","telefono":"34600112233@s.whatsapp.net"}'::jsonb);
  ASSERT (r->>'equipo')::boolean AND r->'usuario'->>'email' = 'encargado@r4.test' AND r ? 'hoy' AND jsonb_array_length(r->'obras') >= 1, 'contexto: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"cita_crear","titulo":"Visita con el arquitecto","fecha":"2026-12-22","hora":"9:30","lugar":"Son Ferriol"}}'::jsonb);
  ASSERT r->>'accion' = 'cita_crear' AND r->>'respuesta' LIKE '✅ Apuntado en tu agenda%mar 22 dic · 09:30%', 'cita por WhatsApp: ' || r::text;
  ASSERT (SELECT origen || '|' || usuario_email || '|' || to_char(inicio AT TIME ZONE 'Europe/Madrid', 'HH24:MI') FROM agenda WHERE id = (r->>'id')::bigint) = 'whatsapp|encargado@r4.test|09:30', 'queda en la plataforma';
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"cita_crear","titulo":"Para otro","fecha":"2026-12-22","hora":"10:00","para":"comercial@r4.test"}}'::jsonb);
  ASSERT r->>'respuesta' LIKE 'Solo Dirección y secretaría%', 'el encargado no apunta a otros por WhatsApp';
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"agenda_consultar","fecha":"2026-12-22"}}'::jsonb);
  ASSERT (r->>'citas')::int = 1 AND r->>'respuesta' LIKE '%Agenda · mar 22 dic%09:30 · Visita con el arquitecto — Son Ferriol%' AND jsonb_array_length(r->'imagen'->'filas') = 1, 'agenda del día: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"agenda_consultar","fecha":"2026-12-15","dias":7,"de":"todos"}}'::jsonb);
  ASSERT (r->>'citas')::int >= 2 AND (r->'imagen'->>'varios_dias')::boolean, 'agenda de la semana de todo el equipo: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"cita_cancelar","fecha":"2026-12-22","hora":"09:30"}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '🗑 Anulada%' AND NOT EXISTS (SELECT 1 FROM agenda WHERE usuario_email = 'encargado@r4.test' AND estado = 'activa' AND origen = 'whatsapp'), 'anular por WhatsApp: ' || r::text;
  r := r4_atlas(jsonb_build_object('telefono', '600112233', 'accion', jsonb_build_object('tipo', 'tarea_crear', 'obra', (SELECT codigo FROM obras WHERE id = aid), 'texto', 'Avisar al pintor', 'fecha', '2026-12-20')));
  ASSERT r->>'respuesta' LIKE '✅ Tarea apuntada · obra %Avisar al pintor — para el dom 20 dic', 'tarea por WhatsApp: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"tarea_crear","obra":"vigas (prueba v1.9)","texto":"Apuntalar debajo"}}'::jsonb);
  ASSERT r->>'accion' = 'tarea_crear', 'obra por su nombre: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"tarea_crear","obra":"no existe","texto":"x"}}'::jsonb);
  ASSERT r->>'respuesta' LIKE 'No encuentro la obra%Obras abiertas:%', 'obra desconocida: ' || r::text;
  r := r4_atlas(jsonb_build_object('telefono', '600112233', 'accion', jsonb_build_object('tipo', 'tareas_consultar', 'obra', (SELECT codigo FROM obras WHERE id = aid))));
  ASSERT (r->>'tareas')::int = 2 AND r->>'respuesta' LIKE '%1. Avisar al pintor%2. Apuntalar debajo%', 'tareas de la obra: ' || r::text;
  r := r4_atlas(jsonb_build_object('telefono', '600112233', 'accion', jsonb_build_object('tipo', 'tarea_hecha', 'obra', (SELECT codigo FROM obras WHERE id = aid), 'numero', '2')));
  ASSERT r->>'respuesta' LIKE '✔ Hecha%Apuntalar debajo' AND (SELECT count(*) FROM obra_tareas WHERE obra_id = aid AND estado = 'pendiente') = 1, 'hecha la 2: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"otra_cosa"}}'::jsonb);
  ASSERT r->>'accion' = 'ayuda' AND r->>'respuesta' LIKE 'Soy ATLAS%', 'ayuda';
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"cita_crear","titulo":"Fecha rara","fecha":"2026-02-31","hora":"25:99"}}'::jsonb);
  ASSERT r->>'respuesta' LIKE 'No he podido apuntarlo%', 'fecha imposible no rompe: ' || r::text;
  -- ===== Reparos del Verifier (13 dic) =====
  -- solo quien lleva las solicitudes liga una cita a una solicitud; una solicitud cerrada no se mueve por una cita
  INSERT INTO oportunidades (cliente_id, titulo, etapa) VALUES (cli, 'Solicitud del verifier', 'nuevo') RETURNING id INTO opid;
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'Visita colada', 'tipo', 'visita', 'fecha', '2026-12-21', 'hora', '10:00', 'oportunidad_id', opid, 'actor', enc));
  ASSERT r->>'forbidden' = 'true' AND (SELECT etapa FROM oportunidades WHERE id = opid) = 'nuevo', 'el encargado no mueve solicitudes con una cita: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'Visita', 'tipo', 'visita', 'fecha', '2026-12-21', 'hora', '10:00', 'oportunidad_id', opid, 'usuario_email', 'encargado@r4.test', 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (SELECT etapa FROM oportunidades WHERE id = opid) = 'visita', 'secretaría agenda la visita en la agenda del encargado: ' || r::text; cita := (r->>'id')::bigint;
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'id', cita, 'fecha', '2026-12-22', 'hora', '11:00', 'actor', enc));
  ASSERT r->>'ok' = 'true' AND (SELECT to_char(visita_at AT TIME ZONE 'Europe/Madrid', 'DD HH24:MI') FROM oportunidades WHERE id = opid) = '22 11:00', 'el dueño de la cita cambia la hora y la solicitud lo sigue: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'agenda_estado', 'id', cita, 'estado', 'cancelada', 'actor', enc));
  ASSERT (SELECT etapa || '|' || coalesce(visita_at::text, '-') FROM oportunidades WHERE id = opid) = 'contactado|-', 'visita anulada';
  r := r4_api(jsonb_build_object('op', 'agenda_estado', 'id', cita, 'estado', 'activa', 'actor', enc));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'visita' AND (SELECT visita_at IS NOT NULL FROM oportunidades WHERE id = opid), 'recuperar la visita anulada devuelve la solicitud a «visita»';
  -- reabrir una solicitud no aceptada: vuelve al punto en el que estaba (con visita viva → visita; con presupuesto vivo → presupuesto)
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', opid, 'accion', 'rechazar', 'motivo', 'Sin capacidad', 'actor', sec));
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'id', cita, 'fecha', '2026-12-23', 'hora', '09:00', 'actor', sec));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'perdido', 'una solicitud no aceptada no se mueve al cambiar su cita';
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', opid, 'accion', 'reabrir', 'actor', sec));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'visita', 'reabrir con visita viva → visita: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Presupuesto del verifier', 'oportunidad_id', opid, 'lineas', jsonb_build_array(jsonb_build_object('descripcion', 'Partida', 'cantidad', 1, 'precio', 100)), 'actor', dir));
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', opid, 'accion', 'rechazar', 'actor', sec));
  r := r4_api(jsonb_build_object('op', 'solicitud_estado', 'id', opid, 'accion', 'reabrir', 'actor', sec));
  ASSERT (SELECT etapa FROM oportunidades WHERE id = opid) = 'presupuesto', 'reabrir con presupuesto vivo → presupuesto';
  -- una ampliación sin importe no se acepta (no añade una extensión de 0 € a la obra)
  SELECT id INTO pid FROM presupuestos WHERE estado = 'aceptado' AND obra_id IS NOT NULL AND ampliacion_de IS NULL ORDER BY id DESC LIMIT 1;
  r := r4_api(jsonb_build_object('op', 'presupuesto_set', 'titulo', 'Ampliación vacía', 'ampliacion_de', pid, 'actor', dir));
  n := (SELECT count(*) FROM obra_presupuestos WHERE obra_id = (SELECT obra_id FROM presupuestos WHERE id = pid));
  r := r4_api(jsonb_build_object('op', 'presupuesto_estado', 'id', (r->>'id')::bigint, 'estado', 'aceptado', 'actor', dir));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%no tiene importe%' AND n = (SELECT count(*) FROM obra_presupuestos WHERE obra_id = (SELECT obra_id FROM presupuestos WHERE id = pid)), 'ampliación de 0 €: ' || r::text;
  -- teléfonos de ATLAS: número completo (9 cifras = España), sin repetir entre personas
  ASSERT r4_tel_norm('+34 600 11 22 33') = '34600112233' AND r4_tel_norm('600112233') = '34600112233' AND r4_tel_norm('0034600112233') = '34600112233' AND r4_tel_norm('+44 7700 900123') = '447700900123', 'r4_tel_norm';
  ASSERT (r4_atlas('{"op":"contexto","telefono":"34600112233"}'::jsonb)->>'equipo')::boolean AND (r4_atlas('{"op":"contexto","telefono":"+34 600 112 233"}'::jsonb)->>'equipo')::boolean, 'con y sin prefijo es la misma persona';
  ASSERT NOT (r4_atlas('{"op":"contexto","telefono":"447700600112233"}'::jsonb)->>'equipo')::boolean AND NOT (r4_atlas('{"op":"contexto","telefono":"44600112233"}'::jsonb)->>'equipo')::boolean, 'otro número que acaba igual no es del equipo';
  r := r4_api(jsonb_build_object('op', 'usuario_set', 'email', 'comercial@r4.test', 'telefono', '+34 600 112 233', 'actor', dir));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%ya es el de%' AND (SELECT telefono FROM usuarios WHERE email = 'comercial@r4.test') IS DISTINCT FROM '+34600112233', 'teléfono repetido: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'usuario_set', 'email', 'comercial@r4.test', 'telefono', '12345', 'actor', dir));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%no válido%', 'teléfono corto: ' || r::text;
  -- lo personal de otra persona se ve como «ocupado» (en la plataforma y por WhatsApp), salvo Dirección y secretaría
  r := r4_api(jsonb_build_object('op', 'agenda_set', 'titulo', 'Médico (traumatólogo)', 'tipo', 'personal', 'fecha', '2026-12-28', 'hora', '12:00', 'lugar', 'Clínica', 'notas', 'privado', 'actor', sec));
  SELECT e INTO o FROM jsonb_array_elements(r4_api(jsonb_build_object('op', 'summary', 'actor', enc))->'data'->'agenda') e WHERE e->>'tipo' = 'personal' AND e->>'usuario_email' = 'sonia@r4.test';
  ASSERT o->>'titulo' = 'Ocupado (personal)' AND o->>'notas' IS NULL AND o->>'lugar' IS NULL AND o->>'hora' = '12:00', 'el encargado ve «ocupado»: ' || o::text;
  SELECT e INTO o FROM jsonb_array_elements(r4_api(jsonb_build_object('op', 'summary', 'actor', sec))->'data'->'agenda') e WHERE e->>'tipo' = 'personal' AND e->>'usuario_email' = 'sonia@r4.test';
  ASSERT o->>'titulo' = 'Médico (traumatólogo)' AND o->>'notas' = 'privado', 'su dueña lo ve entero';
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"agenda_consultar","fecha":"2026-12-28","de":"todos"}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '%12:00 · Ocupado (personal)%' AND r->>'respuesta' NOT LIKE '%traumat%' AND r->>'respuesta' NOT LIKE '%Clínica%' AND r->'imagen'->'filas'->0->>'texto' = 'Ocupado (personal)', 'por WhatsApp tampoco: ' || r::text;
  -- ===== v1.10 · ATLAS control: serie de mensajes de 14 días (sin huecos) y validez del presupuesto en el resumen =====
  INSERT INTO mensajes (canal, external_id, remitente_nombre, asunto, cuerpo, recibido_at) VALUES
    ('gmail', 'ctl-1', 'Serie', 'hoy', 'x', now()), ('whatsapp', 'ctl-2', 'Serie', 'hoy', 'x', now()), ('whatsapp', 'ctl-3', 'Serie', 'hace 3 días', 'x', now() - interval '3 days'),
    ('gmail', 'ctl-4', 'Serie', 'hace 20 días (fuera)', 'x', now() - interval '20 days');
  o := r4_api(jsonb_build_object('op', 'summary', 'actor', dir))->'data';
  ASSERT jsonb_array_length(o->'serie_mensajes') = 14 AND o->'serie_mensajes'->13->>'dia' = to_char((now() AT TIME ZONE 'Europe/Madrid')::date, 'YYYY-MM-DD')
     AND (o->'serie_mensajes'->13->>'gmail')::int >= 1 AND (o->'serie_mensajes'->13->>'whatsapp')::int >= 1 AND (o->'serie_mensajes'->10->>'whatsapp')::int >= 1, 'serie de 14 días: ' || (o->'serie_mensajes')::text;
  ASSERT (SELECT sum((e->>'gmail')::int + (e->>'whatsapp')::int) FROM jsonb_array_elements(o->'serie_mensajes') e) = (SELECT count(*) FROM mensajes WHERE canal IN ('gmail', 'whatsapp') AND (recibido_at AT TIME ZONE 'Europe/Madrid')::date >= (now() AT TIME ZONE 'Europe/Madrid')::date - 13), 'la serie cuadra con la tabla';
  ASSERT (SELECT bool_and(e ? 'validez_dias') FROM jsonb_array_elements(o->'presupuestos') e), 'el resumen trae la validez de cada presupuesto';
  ASSERT NOT (r4_api(jsonb_build_object('op', 'summary', 'actor', enc))->'data') ? 'serie_mensajes', 'quien no ve la Bandeja no recibe la serie de mensajes';
  RAISE NOTICE 'Puesta en marcha v1.9: OK';
  RAISE NOTICE 'ATLAS control v1.10: OK';
END $t$;

-- ===== v1.10 · Vehículos: ficha, avisos (km y fechas), lectura de km, facturas de taller, ATLAS y aviso diario =====
DO $t$
DECLARE
  dir  jsonb := jsonb_build_object('via', 'password');
  sec  jsonb := jsonb_build_object('email', 'sonia@r4.test', 'via', 'google');
  enc  jsonb := jsonb_build_object('email', 'encargado@r4.test', 'via', 'google');
  com  jsonb := jsonb_build_object('email', 'comercial@r4.test', 'via', 'google');
  hoy  date := (now() AT TIME ZONE 'Europe/Madrid')::date;
  r jsonb; o jsonb; v jsonb; vid bigint; vid2 bigint; pid bigint; gid bigint; cid bigint; n int;
BEGIN
  DELETE FROM vehiculos;   -- la prueba no depende de los vehículos de ejemplo (todo esto se deshace al final)
  ASSERT r4_matricula(' 4821-dem ') = '4821DEM' AND r4_matricula_txt('4821DEM') = '4821 DEM' AND r4_miles(148650) = '148.650', 'matrícula y miles';
  ASSERT r4_km_guarda(100, 99) LIKE '%no baja%' AND r4_km_guarda(100, 150101) LIKE '%revisa la cifra%' AND r4_km_guarda(100, 150100) IS NULL AND r4_km_guarda(0, 1500001) IS NOT NULL AND r4_km_guarda(0, 400000) IS NULL, 'guarda de km';
  ASSERT r4_wa_txt(' *Furgo_ ~grande~ ` ') = 'Furgo grande' AND r4_wa_txt('**') IS NULL, 'texto sin formato de WhatsApp';
  r := r4_api(jsonb_build_object('op', 'vehiculo_set', 'matricula', repeat('A', 40), 'actor', dir));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%matrícula%', 'matrícula interminable: ' || r::text;
  -- alta: solo Dirección y secretaría; matrícula única; avisos de partida
  r := r4_api(jsonb_build_object('op', 'vehiculo_set', 'matricula', '4821 dem', 'alias', 'Furgoneta grande', 'marca', 'Renault', 'modelo', 'Master', 'km', '148650',
        'itv_vence', to_char(hoy + 12, 'YYYY-MM-DD'), 'seguro_vence', to_char(hoy + 150, 'YYYY-MM-DD'), 'seguro_tel', '900 100 200', 'actor', enc));
  ASSERT (r->>'forbidden')::boolean, 'el encargado no da de alta vehículos: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_set', 'matricula', '4821 dem', 'alias', 'Furgoneta grande', 'marca', 'Renault', 'modelo', 'Master', 'km', '148650',
        'itv_vence', to_char(hoy + 12, 'YYYY-MM-DD'), 'seguro_vence', to_char(hoy + 150, 'YYYY-MM-DD'), 'seguro_tel', '900 100 200', 'actor', sec));
  ASSERT r->>'ok' = 'true' AND r->>'matricula' = '4821DEM', 'alta de vehículo: ' || r::text; vid := (r->>'id')::bigint;
  ASSERT (SELECT count(*) FROM vehiculo_planes WHERE vehiculo_id = vid) = 7, 'avisos de partida de un vehículo de motor';
  r := r4_api(jsonb_build_object('op', 'vehiculo_set', 'matricula', '4821-DEM', 'actor', dir));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%ya hay un vehículo%', 'matrícula repetida: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_set', 'matricula', '9001 DEM', 'tipo', 'turismo', 'combustible', 'electrico', 'actor', dir)); vid2 := (r->>'id')::bigint;
  ASSERT (SELECT count(*) FROM vehiculo_planes WHERE vehiculo_id = vid2) = 3 AND NOT EXISTS (SELECT 1 FROM vehiculo_planes WHERE vehiculo_id = vid2 AND tipo = 'aceite'), 'un eléctrico no lleva aceite ni filtros de motor';
  -- resumen por rol
  o := r4_api(jsonb_build_object('op', 'summary', 'actor', dir))->'data';
  SELECT e INTO v FROM jsonb_array_elements(o->'vehiculos') e WHERE e->>'id' = vid::text;
  ASSERT (o->'permisos'->>'vehiculos')::boolean AND v ? 'gastos' AND (v->>'proximos')::int = 1 AND (v->>'vencidos')::int = 0 AND (v->>'sin_dato')::int = 7
     AND (SELECT e->>'estado' FROM jsonb_array_elements(v->'docs') e WHERE e->>'ref' = 'itv') = 'proximo'
     AND (SELECT e->>'estado' FROM jsonb_array_elements(v->'docs') e WHERE e->>'ref' = 'seguro') = 'al_dia', 'resumen de Dirección: ' || v::text;
  o := r4_api(jsonb_build_object('op', 'summary', 'actor', enc))->'data';
  SELECT e INTO v FROM jsonb_array_elements(o->'vehiculos') e WHERE e->>'id' = vid::text;
  ASSERT (o->'permisos'->>'ver_vehiculos')::boolean AND NOT (o->'permisos'->>'vehiculos')::boolean AND v IS NOT NULL AND NOT v ? 'gastos' AND v->>'seguro_tel' = '900 100 200', 'el encargado ve el vehículo, no sus facturas';
  o := r4_api(jsonb_build_object('op', 'summary', 'actor', com))->'data';
  ASSERT jsonb_array_length(o->'vehiculos') = 0 AND NOT (o->'permisos'->>'ver_vehiculos')::boolean, 'el comercial no ve vehículos';
  -- último cambio de aceite hace 11 meses a 134.200 km → toca a los 149.200: faltan 550 km (aviso)
  SELECT id INTO pid FROM vehiculo_planes WHERE vehiculo_id = vid AND tipo = 'aceite';
  r := r4_api(jsonb_build_object('op', 'vehiculo_plan_set', 'id', pid, 'ultimo_km', '134200', 'ultima_fecha', to_char(hoy - 330, 'YYYY-MM-DD'), 'actor', sec));
  ASSERT r->>'ok' = 'true', 'último cambio: ' || r::text;
  ASSERT (SELECT estado || '|' || faltan_km FROM r4_vehiculos_avisos() WHERE clase = 'plan' AND ref = pid::text) = 'proximo|550', 'aceite próximo por km';
  -- lectura de km: la apunta quien lleva el vehículo; no baja ni salta sin sentido
  r := r4_api(jsonb_build_object('op', 'vehiculo_km', 'id', vid, 'km', '149300', 'actor', enc));
  ASSERT r->>'ok' = 'true' AND (r->>'avisos')::int = 2, 'km por el encargado: ' || r::text;
  ASSERT (SELECT estado || '|' || faltan_km FROM r4_vehiculos_avisos() WHERE clase = 'plan' AND ref = pid::text) = 'vencido|-100', 'aceite vencido al pasar de 149.200 km';
  r := r4_api(jsonb_build_object('op', 'vehiculo_km', 'id', vid, 'km', '100', 'actor', enc));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%no baja%', 'el cuentakilómetros no baja: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_km', 'id', vid, 'km', '1493000', 'actor', enc));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%revisa la cifra%', 'un cero de más: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_km', 'id', vid, 'km', '149000', 'corregir', true, 'actor', enc));
  ASSERT r->>'ok' = 'false', 'corregir a la baja no es del encargado';
  r := r4_api(jsonb_build_object('op', 'vehiculo_km', 'id', vid, 'km', '149310', 'fecha', to_char(hoy + 30, 'YYYY-MM-DD'), 'actor', enc));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%futura%' AND (SELECT km FROM vehiculos WHERE id = vid) = 149300, 'una lectura no lleva fecha futura: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_plan_hecho', 'id', pid, 'km', '1999999', 'actor', enc));
  ASSERT r->>'ok' = 'false' AND (SELECT km FROM vehiculos WHERE id = vid) = 149300 AND (SELECT ultimo_km FROM vehiculo_planes WHERE id = pid) = 134200, '«hecho» no sirve para saltarse la guarda de km: ' || r::text;
  ASSERT EXISTS (SELECT 1 FROM eventos WHERE ref = 'vehiculo:' || vid AND texto LIKE '4821 DEM marca 149.300 km (antes 148.650) · apuntado por encargado@r4.test.'), 'queda registrado quién apuntó los km';
  r := r4_api(jsonb_build_object('op', 'vehiculo_km', 'id', vid, 'km', '149250', 'corregir', true, 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (SELECT km FROM vehiculos WHERE id = vid) = 149250, 'secretaría corrige una lectura';
  -- factura de taller: total con IVA, lo hecho vuelve a contar, km del vehículo y apunte en costes indirectos
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'concepto', 'Cambio de aceite y filtros', 'base', '1', 'actor', enc));
  ASSERT (r->>'forbidden')::boolean, 'el encargado no apunta facturas';
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'tipo', 'taller', 'proveedor', 'Talleres Demo', 'factura', 'T-2026-118', 'concepto', 'Cambio de aceite y filtros',
        'base', '289.5', 'iva_pct', '21', 'km', '149350', 'planes', jsonb_build_array(pid::text), 'a_costes', true, 'actor', sec));
  ASSERT r->>'ok' = 'true' AND r->>'coste_id' IS NOT NULL, 'factura de taller: ' || r::text; gid := (r->>'id')::bigint; cid := (r->>'coste_id')::bigint;
  ASSERT (SELECT total FROM vehiculo_gastos WHERE id = gid) = 350.30 AND (SELECT trabajos FROM vehiculo_gastos WHERE id = gid) = '["Aceite y filtro de aceite"]'::jsonb, 'total con IVA y trabajos';
  ASSERT (SELECT ultimo_km || '|' || ultima_fecha FROM vehiculo_planes WHERE id = pid) = '149350|' || hoy AND (SELECT km FROM vehiculos WHERE id = vid) = 149350, 'el aceite vuelve a contar y el vehículo sube de km';
  ASSERT (SELECT estado FROM r4_vehiculos_avisos() WHERE clase = 'plan' AND ref = pid::text) = 'al_dia', 'aceite al día tras la factura';
  ASSERT (SELECT tipo || '|' || categoria || '|' || importe || '|' || concepto FROM costes WHERE id = cid) = 'indirecto|vehiculo|289.50|Vehículo 4821 DEM · Cambio de aceite y filtros', 'apunte en costes indirectos';
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'concepto', 'Del futuro', 'base', '10', 'fecha', to_char(hoy + 5, 'YYYY-MM-DD'), 'actor', sec));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%futura%', 'factura con fecha futura: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'concepto', 'Km mal tecleados', 'base', '10', 'km', '100', 'planes', jsonb_build_array(pid::text), 'actor', sec));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%revisa los km%' AND (SELECT ultimo_km FROM vehiculo_planes WHERE id = pid) = 149350, 'factura de hoy con 100 km: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'concepto', 'Un cero de más', 'base', '10', 'km', '1493500', 'actor', sec));
  ASSERT r->>'ok' = 'false' AND (SELECT km FROM vehiculos WHERE id = vid) = 149350, 'factura con un cero de más en los km: ' || r::text;
  -- una factura antigua no pisa un cambio más reciente
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'fecha', to_char(hoy - 400, 'YYYY-MM-DD'), 'concepto', 'Aceite del año pasado', 'base', '240', 'km', '133000',
        'planes', jsonb_build_array(pid::text), 'actor', dir));
  ASSERT r->>'ok' = 'true' AND r->>'coste_id' IS NULL AND (SELECT ultimo_km FROM vehiculo_planes WHERE id = pid) = 149350 AND (SELECT km FROM vehiculos WHERE id = vid) = 149350, 'historial antiguo: ' || r::text;
  -- ITV pasada: la factura trae el nuevo vencimiento
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'tipo', 'itv', 'concepto', 'ITV', 'base', '45.31', 'vence', to_char(hoy + 365, 'YYYY-MM-DD'), 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (SELECT itv_vence FROM vehiculos WHERE id = vid) = hoy + 365
     AND (SELECT estado FROM r4_vehiculos_avisos() WHERE vehiculo_id = vid AND ref = 'itv') = 'al_dia', 'ITV renovada';
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'tipo', 'itv', 'concepto', 'ITV del año pasado', 'base', '45.31', 'fecha', to_char(hoy - 300, 'YYYY-MM-DD'),
        'vence', to_char(hoy - 300 + 365, 'YYYY-MM-DD'), 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (SELECT itv_vence FROM vehiculos WHERE id = vid) = hoy + 365, 'una factura de ITV antigua no retrasa la fecha ya renovada: ' || (SELECT itv_vence::text FROM vehiculos WHERE id = vid);
  -- factura antigua sin km de un aviso que nunca se había hecho: queda con su fecha y sin heredar km de otro día
  SELECT id INTO n FROM vehiculo_planes WHERE vehiculo_id = vid AND tipo = 'frenos';
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid, 'concepto', 'Frenos hace meses', 'base', '120', 'fecha', to_char(hoy - 200, 'YYYY-MM-DD'), 'planes', jsonb_build_array(n::text), 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (SELECT ultimo_km IS NULL AND ultima_fecha = hoy - 200 FROM vehiculo_planes WHERE id = n), 'aviso hecho hace meses sin km: fecha sí, km sin dato';
  -- borrar una factura borra su apunte en costes; un vehículo con facturas no se borra
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_del', 'id', gid, 'actor', sec));
  ASSERT r->>'ok' = 'true' AND NOT EXISTS (SELECT 1 FROM costes WHERE id = cid), 'el apunte en costes se va con la factura';
  ASSERT r4_api(jsonb_build_object('op', 'vehiculo_gasto_del', 'id', gid, 'actor', sec))->>'ok' = 'false' AND r4_api(jsonb_build_object('op', 'vehiculo_plan_del', 'id', 999999, 'actor', sec))->>'ok' = 'false'
     AND r4_api(jsonb_build_object('op', 'vehiculo_del', 'id', 999999, 'actor', dir))->>'ok' = 'false', 'borrar algo que no existe lo dice';
  r := r4_api(jsonb_build_object('op', 'vehiculo_del', 'id', vid, 'actor', dir));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%De baja%', 'no se borra un vehículo con historial: ' || r::text;
  -- aviso propio por tiempo (extintor cada 12 meses, último hace 400 días → vencido); «hecho» lo pone al día
  r := r4_api(jsonb_build_object('op', 'vehiculo_plan_set', 'vehiculo_id', vid, 'nombre', 'Extintor', 'tipo', 'extintor', 'actor', sec));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%cada cuántos%', 'un aviso necesita km o meses';
  r := r4_api(jsonb_build_object('op', 'vehiculo_plan_set', 'vehiculo_id', vid, 'nombre', 'Extintor', 'tipo', 'extintor', 'cada_meses', '12', 'ultima_fecha', to_char(hoy - 400, 'YYYY-MM-DD'), 'actor', sec));
  ASSERT r->>'ok' = 'true', 'aviso propio: ' || r::text; pid := (r->>'id')::bigint;
  ASSERT (SELECT estado FROM r4_vehiculos_avisos() WHERE clase = 'plan' AND ref = pid::text) = 'vencido', 'extintor vencido';
  ASSERT r4_vehiculo_aviso_txt('ITV', 'vencido', NULL, -3, hoy - 3) = 'ITV: venció hace 3 días' AND r4_vehiculo_aviso_txt('Aceite', 'proximo', 400, NULL, NULL) = 'Aceite: faltan 400 km'
     AND r4_vehiculo_aviso_txt('Aceite', 'vencido', -1300, 20, hoy + 20) = 'Aceite: pasado por 1.300 km', 'frases de aviso';
  -- ATLAS por WhatsApp (el encargado tiene el 600112233): consulta y lectura de km
  r := r4_atlas('{"op":"contexto","telefono":"34600112233"}'::jsonb);
  ASSERT r->'vehiculos'->0->>'matricula' = '4821DEM', 'contexto con vehículos: ' || (r->'vehiculos')::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"vehiculos_consultar"}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '%4821 DEM · Furgoneta grande%' AND r->>'respuesta' LIKE '%⛔ Extintor: venció hace%' AND (r->>'avisos')::int >= 1, 'ATLAS · avisos de la flota: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"vehiculo_km","vehiculo":"la 4821","km":149900}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '✅ *4821 DEM* · 149.900 km apuntados.%' AND (SELECT km FROM vehiculos WHERE id = vid) = 149900, 'ATLAS · km por WhatsApp: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"vehiculo_km","vehiculo":"4821DEM","km":120000}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '%no baja%' AND (SELECT km FROM vehiculos WHERE id = vid) = 149900, 'ATLAS no baja los km';
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"vehiculo_km","km":150000}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '¿De qué vehículo?%4821 DEM%9001 DEM%', 'con dos vehículos pregunta cuál: ' || r::text;
  UPDATE vehiculos SET alias = 'Furgo 100% B' WHERE id = vid2;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"vehiculo_km","vehiculo":"B","km":150100}}'::jsonb);
  ASSERT r->>'respuesta' LIKE 'No sé qué vehículo es «B»%' AND (SELECT km FROM vehiculos WHERE id = vid2) = 0, 'una letra no basta para elegir vehículo: ' || r::text;
  r := r4_atlas(jsonb_build_object('telefono', '600112233', 'accion', jsonb_build_object('tipo', 'vehiculo_km', 'vehiculo', E'\\', 'km', 150100)));
  ASSERT r->>'respuesta' LIKE '¿De qué vehículo?%' AND (SELECT km FROM vehiculos WHERE id = vid2) = 0, 'una barra invertida no hace de comodín: ' || r::text;
  UPDATE vehiculos SET estado = 'baja' WHERE id = vid2;   -- con UN solo vehículo en servicio, «%%%» tampoco es «el único que hay»
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"vehiculo_km","vehiculo":"%%%","km":150200}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '¿De qué vehículo?%' AND (SELECT km FROM vehiculos WHERE id = vid) = 149900, 'un nombre hecho de comodines no elige vehículo: ' || r::text;
  UPDATE vehiculos SET estado = 'activo' WHERE id = vid2;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"vehiculo_km","vehiculo":"9001DEM","km":1999999}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '%revisa los kilómetros%' AND (SELECT km FROM vehiculos WHERE id = vid2) = 0, 'ATLAS tampoco acepta km imposibles en un vehículo sin lectura: ' || r::text;
  r := r4_atlas('{"telefono":"600112233","accion":{"tipo":"vehiculos_consultar","vehiculo":"master"}}'::jsonb);
  ASSERT r->>'respuesta' LIKE '🚐 *4821 DEM · Furgoneta grande*%149.900 km%Asistencia: 900 100 200%Extintor%', 'ATLAS · ficha rápida: ' || r::text;
  -- «hecho» lo marca también quien lleva el vehículo
  r := r4_api(jsonb_build_object('op', 'vehiculo_plan_hecho', 'id', pid, 'actor', enc));
  ASSERT r->>'ok' = 'true' AND (SELECT estado FROM r4_vehiculos_avisos() WHERE clase = 'plan' AND ref = pid::text) = 'al_dia', 'extintor hecho';
  -- 2ª pasada del Verifier: último cambio futuro, «hecho» con menos km que el cambio anterior, y factura con km imposibles en un contador a cero
  r := r4_api(jsonb_build_object('op', 'vehiculo_plan_set', 'id', pid, 'ultima_fecha', to_char(hoy + 30, 'YYYY-MM-DD'), 'actor', sec));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%no puede ser futura%', 'el último cambio de un aviso no puede ser futuro: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_plan_set', 'vehiculo_id', vid, 'nombre', 'Botiquín', 'cada_meses', '12', 'ultima_fecha', to_char(hoy + 1, 'YYYY-MM-DD'), 'actor', sec));
  ASSERT r->>'ok' = 'false' AND NOT EXISTS (SELECT 1 FROM vehiculo_planes WHERE nombre = 'Botiquín'), 'tampoco al crear el aviso: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_plan_hecho', 'id', pid, 'km', 50, 'actor', enc));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%no puede tener menos%' AND (SELECT ultimo_km FROM vehiculo_planes WHERE id = pid) > 50, 'quien no edita no marca «hecho» hacia atrás: ' || r::text;
  r := r4_api(jsonb_build_object('op', 'vehiculo_gasto_add', 'vehiculo_id', vid2, 'concepto', 'Revisión', 'base', 10, 'km', 1600000, 'actor', sec));
  ASSERT r->>'ok' = 'false' AND r->>'error' LIKE '%revisa los kilómetros%' AND NOT EXISTS (SELECT 1 FROM vehiculo_gastos WHERE vehiculo_id = vid2), 'la factura usa la misma guarda de km que «Apuntar km»: ' || r::text;
  -- aviso diario al WhatsApp de Dirección: solo con WhatsApp configurado, una vez al día y cuando cambia algo (o los lunes)
  UPDATE vehiculos SET seguro_vence = hoy - 2 WHERE id = vid;
  PERFORM r4_api(jsonb_build_object('op', 'set_config', 'config', jsonb_build_object('evolution_url', '', 'wa_destino_direccion', ''), 'actor', dir));
  r := r4_avisos_diarios();
  ASSERT NOT (r->>'enviar')::boolean AND r->>'motivo' LIKE '%sin configurar%', 'sin WhatsApp no hay aviso: ' || r::text;
  PERFORM r4_api(jsonb_build_object('op', 'set_config', 'config', jsonb_build_object('evolution_url', 'https://evo.r4.test/', 'evolution_instancia', 'ATLASR4',
            'wa_destino_direccion', '34600000001, 34600000002', 'plataforma_url', 'https://r4.test'), 'actor', dir));
  r := r4_avisos_diarios();
  ASSERT (r->>'enviar')::boolean AND (r->>'vencidos')::int = 1 AND r->'wa'->>'text' LIKE '🚐 *R4 · Avisos de vehículos*%*4821 DEM · Furgoneta grande*%⛔ Seguro: venció hace 2 días%https://r4.test/#vehiculos'
     AND r->'wa'->>'url' = 'https://evo.r4.test' AND r->'wa'->>'destino' LIKE '34600000001%', 'aviso diario: ' || r::text;
  ASSERT (r4_avisos_diarios()->>'enviar')::boolean AND NOT EXISTS (SELECT 1 FROM r4_config WHERE clave = 'vehiculos_aviso_fecha' AND valor <> ''), 'preparar el aviso no lo da por enviado (si Evolution falla, se reintenta)';
  ASSERT r4_avisos_diarios('{"op":"enviado","huella":"no-es-una-huella"}'::jsonb)->>'ok' = 'false', 'huella no válida';
  ASSERT NOT (r4_avisos_diarios(jsonb_build_object('op', 'enviado', 'huella', repeat('0', 32)))->>'apuntado')::boolean
     AND NOT EXISTS (SELECT 1 FROM r4_config WHERE clave = 'vehiculos_aviso_fecha' AND valor <> ''), 'una huella que no es la de los avisos de ahora no apunta nada';
  o := r4_avisos_diarios(jsonb_build_object('op', 'fallo', 'error', E'HTTP 401 ·\n   apikey no válida'));
  ASSERT o->>'ok' = 'true' AND EXISTS (SELECT 1 FROM eventos WHERE nivel = 'crit' AND ref = 'vehiculos' AND texto LIKE '%no llegó a un WhatsApp de Dirección (HTTP 401 · apikey no válida)%')
     AND (r4_avisos_diarios()->>'enviar')::boolean, 'un envío fallido queda como evento crítico y no se da por enviado';
  ASSERT (r4_avisos_diarios(jsonb_build_object('op', 'enviado', 'huella', r->>'huella'))->>'apuntado')::boolean, 'Evolution lo aceptó: se apunta';
  ASSERT NOT (r4_avisos_diarios(jsonb_build_object('op', 'enviado', 'huella', r->>'huella'))->>'apuntado')::boolean, 'con dos números de Dirección se apunta una sola vez';
  ASSERT NOT (r4_avisos_diarios()->>'enviar')::boolean, 'el mismo día no se repite';
  UPDATE r4_config SET valor = to_char(hoy - 1, 'YYYY-MM-DD') WHERE clave = 'vehiculos_aviso_fecha';
  ASSERT (r4_avisos_diarios()->>'enviar')::boolean = (extract(isodow FROM hoy) = 1), 'sin cambios solo se repite el lunes';
  UPDATE r4_config SET valor = to_char(hoy - 1, 'YYYY-MM-DD') WHERE clave = 'vehiculos_aviso_fecha';
  UPDATE vehiculos SET itv_vence = hoy + 3 WHERE id = vid;
  r := r4_avisos_diarios();
  ASSERT (r->>'enviar')::boolean AND r->'wa'->>'text' LIKE '%⚠️ ITV: el %(3 días)%', 'si cambia lo que hay que avisar, se envía: ' || r::text;
  PERFORM r4_api(jsonb_build_object('op', 'set_config', 'config', jsonb_build_object('vehiculos_aviso_wa', 'false'), 'actor', dir));
  UPDATE r4_config SET valor = '' WHERE clave = 'vehiculos_aviso_fecha';
  ASSERT NOT (r4_avisos_diarios()->>'enviar')::boolean, 'aviso diario desactivado';
  -- margen de aviso configurable y vehículo de baja sin avisos
  PERFORM r4_api(jsonb_build_object('op', 'set_config', 'config', jsonb_build_object('vehiculos_aviso_dias', '2', 'vehiculos_aviso_wa', 'true'), 'actor', dir));
  ASSERT (SELECT estado FROM r4_vehiculos_avisos() WHERE vehiculo_id = vid AND ref = 'itv') = 'al_dia', 'con 2 días de margen, una ITV a 3 días aún no avisa';
  PERFORM r4_api(jsonb_build_object('op', 'set_config', 'config', jsonb_build_object('vehiculos_aviso_dias', '30'), 'actor', dir));
  r := r4_api(jsonb_build_object('op', 'vehiculo_set', 'id', vid, 'estado', 'baja', 'itv_vence', '', 'actor', sec));
  ASSERT r->>'ok' = 'true' AND (SELECT itv_vence FROM vehiculos WHERE id = vid) IS NULL AND NOT EXISTS (SELECT 1 FROM r4_vehiculos_avisos() WHERE vehiculo_id = vid), 'de baja: sin avisos';
  r := r4_api(jsonb_build_object('op', 'vehiculo_del', 'id', vid2, 'actor', dir));
  ASSERT r->>'ok' = 'true' AND NOT EXISTS (SELECT 1 FROM vehiculos WHERE id = vid2), 'un alta equivocada sí se borra';
  PERFORM r4_api(jsonb_build_object('op', 'set_config', 'config', jsonb_build_object('evolution_url', '', 'evolution_instancia', '', 'wa_destino_direccion', '', 'plataforma_url', ''), 'actor', dir));
  RAISE NOTICE 'Vehículos v1.10: OK';
END $t$;
ROLLBACK;
