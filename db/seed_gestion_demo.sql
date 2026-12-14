-- Datos de ejemplo de gestión para pruebas LOCALES (nunca en producción). Requiere schema.sql.
BEGIN;
UPDATE r4_config SET valor = '150' WHERE clave = 'coste_jornada_oficial';
UPDATE r4_config SET valor = '120' WHERE clave = 'coste_jornada_peon';
INSERT INTO operarios (nombre, categoria, coste_mensual) VALUES ('Andrés Ruiz','oficial',3150),('Miguel Ferrer','oficial',3050),('Pau Riera','oficial',3100),
  ('Iván Moll','peon',2520),('Toni Serra','peon',2480),('Joan Vidal','encargado',3600) ON CONFLICT DO NOTHING;
INSERT INTO clientes (nombre, empresa, email, origen) SELECT 'Cliente Portal', 'CP Edificio Neptuno', 'cliente.portal@gmail.example', 'manual'
  WHERE NOT EXISTS (SELECT 1 FROM clientes WHERE email = 'cliente.portal@gmail.example');
SELECT r4_api(jsonb_build_object('op','obra_set','codigo','36','titulo','Mecanovigas en forjado de garaje','ubicacion','C/ Neptú 12, s''Arenal','estado','en_curso',
  'fecha_inicio', (date_trunc('week', current_date)::date - 14)::text,'oficiales','2','peones','1','importe','48000','jornadas','30','material','12000',
  'cliente_id',(SELECT id FROM clientes WHERE email='cliente.portal@gmail.example')::text,'actor',jsonb_build_object('via','password')));
SELECT r4_api(jsonb_build_object('op','obra_version','obra_id',(SELECT id FROM obras WHERE codigo='36'),'linea','0','importe','45000','jornadas','27','material','11000','motivo','Medición en obra: 80 mecanovigas en vez de 100','actor',jsonb_build_object('via','password')));
SELECT r4_api(jsonb_build_object('op','obra_version','obra_id',(SELECT id FROM obras WHERE codigo='36'),'linea','nueva','importe','3200','jornadas','3','material','900','motivo','Extra: apuntalamiento adicional','actor',jsonb_build_object('via','password')));
SELECT r4_api(jsonb_build_object('op','obra_set','codigo','31','titulo','Reparación de pilares con aluminosis','ubicacion','C/ Son Ferriol 8, Palma','estado','en_curso',
  'fecha_inicio',(date_trunc('week', current_date)::date - 28)::text,'oficiales','2','peones','1','importe','48600','jornadas','51','material','14000','actor',jsonb_build_object('via','password')));
SELECT r4_api(jsonb_build_object('op','obra_set','codigo','38','titulo','Refuerzo de pilar para reforma de local','ubicacion','Palma','estado','planificada',
  'fecha_inicio',(date_trunc('week', current_date)::date + 14)::text,'oficiales','1','peones','1','importe','21700','jornadas','12','material','7000','actor',jsonb_build_object('via','password')));
-- partes: obra 36 desde hace dos semanas hasta ayer (3 operarios), obra 31 hasta hace 10 días (control pendiente)
INSERT INTO partes (obra_id, fecha, operario_id, categoria, jornadas, created_by)
SELECT o.id, d::date, op.id, op.categoria, 1, 'seed' FROM obras o
  JOIN generate_series(date_trunc('week', current_date)::date - 14, current_date - 1, interval '1 day') d ON extract(isodow FROM d) <= 5
  JOIN operarios op ON op.nombre IN ('Andrés Ruiz','Miguel Ferrer','Iván Moll') WHERE o.codigo = '36' ON CONFLICT DO NOTHING;
INSERT INTO partes (obra_id, fecha, operario_id, categoria, jornadas, created_by)
SELECT o.id, d::date, op.id, op.categoria, 1, 'seed' FROM obras o
  JOIN generate_series(date_trunc('week', current_date)::date - 28, date_trunc('week', current_date)::date - 10, interval '1 day') d ON extract(isodow FROM d) <= 5
  JOIN operarios op ON op.nombre IN ('Pau Riera','Toni Serra','Joan Vidal') WHERE o.codigo = '31' ON CONFLICT DO NOTHING;
SELECT r4_api(jsonb_build_object('op','coste_add','costes',jsonb_build_array(
  jsonb_build_object('tipo','directo','categoria','material','obra_id',(SELECT id FROM obras WHERE codigo='36'),'concepto','Kit Mecanoviga 80 uds','proveedor','Mecanoviga','importe','6200','origen','pdf'),
  jsonb_build_object('tipo','directo','categoria','gasolina','obra_id',(SELECT id FROM obras WHERE codigo='36'),'concepto','Tarjetas de combustible','importe','180'),
  jsonb_build_object('tipo','directo','categoria','material','obra_id',(SELECT id FROM obras WHERE codigo='31'),'concepto','Morteros de reparación','proveedor','Sika','importe','5200','origen','pdf'),
  jsonb_build_object('tipo','indirecto','categoria','seguro','concepto','Seguro de responsabilidad civil','importe','1200','periodicidad','anual','origen','excel'),
  jsonb_build_object('tipo','indirecto','categoria','prevencion','concepto','Empresa de prevención de riesgos','importe','1000','periodicidad','anual','origen','excel'),
  jsonb_build_object('tipo','indirecto','categoria','nomina_estructura','concepto','Nóminas de estructura','importe','9800','periodicidad','mensual','origen','excel'),
  jsonb_build_object('tipo','indirecto','categoria','oficina','concepto','Oficina, ordenadores y software','importe','950','periodicidad','mensual')),
  'actor',jsonb_build_object('via','password')));
SELECT r4_api('{"op":"articulo_set","nombre":"Saco de mortero de reparación","unidad":"saco","coste_unitario":"8.5","minimo":"10","actor":{"via":"password"}}'::jsonb);
SELECT r4_api('{"op":"articulo_set","nombre":"Resina epoxi","unidad":"kg","coste_unitario":"14","minimo":"10","actor":{"via":"password"}}'::jsonb);
SELECT r4_api(jsonb_build_object('op','movimiento_add','articulo_id',(SELECT id FROM articulos WHERE nombre='Saco de mortero de reparación'),'tipo','entrada','cantidad','20','actor',jsonb_build_object('via','password')));
SELECT r4_api(jsonb_build_object('op','movimiento_add','articulo_id',(SELECT id FROM articulos WHERE nombre='Saco de mortero de reparación'),'tipo','salida','cantidad','3','obra_id',(SELECT id FROM obras WHERE codigo='36'),'nota','Me llevo 3 sacos para la obra 36','actor',jsonb_build_object('via','password')));
SELECT r4_api(jsonb_build_object('op','cert_set','obra_id',(SELECT id FROM obras WHERE codigo='36'),'tipo','parcial','importe','18000','notas','Mecanovigas ejes 1 a 4','actor',jsonb_build_object('via','password')));
SELECT r4_api(jsonb_build_object('op','cert_estado','id',(SELECT max(id) FROM certificaciones),'estado','enviada','actor',jsonb_build_object('via','password')));
UPDATE partidas SET precio = 95, material_pct = 55, jornadas_ud = 0.35 WHERE codigo = 'MV-01';
UPDATE partidas SET precio = 12, material_pct = 25, jornadas_ud = 0.06 WHERE codigo = 'AP-01';
UPDATE partidas SET precio = 140, material_pct = 35, jornadas_ud = 0.6 WHERE codigo = 'VC-01';
SELECT r4_api(jsonb_build_object('op','presupuesto_set','codigo','39','titulo','Mecanovigas y viga castellana','ajuste_pct','20','origen','atlas','lineas',jsonb_build_array(
  jsonb_build_object('partida_id',(SELECT id FROM partidas WHERE codigo='MV-01'),'descripcion','Mecanoviga · refuerzo de vigueta','unidad','ml','cantidad','9.6','precio','95','material_pct','55','jornadas_ud','0.35'),
  jsonb_build_object('partida_id',(SELECT id FROM partidas WHERE codigo='VC-01'),'descripcion','Reparación de viga castellana','unidad','ml','cantidad','8','precio','140','material_pct','35','jornadas_ud','0.6'),
  jsonb_build_object('partida_id',(SELECT id FROM partidas WHERE codigo='AP-01'),'descripcion','Apuntalamiento provisional','unidad','m²','cantidad','60','precio','12','material_pct','25','jornadas_ud','0.06')),
  'actor',jsonb_build_object('via','password')));

-- v1.10 · Vehículos de ejemplo (matrículas imposibles: llevan vocales). Fechas relativas a hoy para que los avisos se vean siempre.
DO $v$
DECLARE
  dir jsonb := jsonb_build_object('via', 'password');
  hoy date := (now() AT TIME ZONE 'Europe/Madrid')::date;
  f   text := 'YYYY-MM-DD';
  a bigint; b bigint; c bigint;
BEGIN
  a := (r4_api(jsonb_build_object('op', 'vehiculo_set', 'matricula', '4821 DEM', 'alias', 'Furgoneta grande', 'marca', 'Renault', 'modelo', 'Master', 'tipo', 'furgoneta', 'combustible', 'diesel',
        'anio', '2019', 'bastidor', 'VF1DEMO0000000001', 'conductor', 'Andrés Ruiz', 'km', '148650', 'fecha_alta', '2019-03-11', 'itv_vence', to_char(hoy + 12, f), 'seguro_cia', 'Seguros Demo',
        'seguro_poliza', 'DEMO-000123', 'seguro_tel', '900 000 000', 'seguro_vence', to_char(hoy + 150, f), 'impuesto_vence', to_char(hoy + 200, f), 'notas', 'Lleva la escalera grande y el compresor.', 'actor', dir))->>'id')::bigint;
  b := (r4_api(jsonb_build_object('op', 'vehiculo_set', 'matricula', '7350 DEM', 'alias', 'Furgoneta pequeña', 'marca', 'Citroën', 'modelo', 'Berlingo', 'tipo', 'furgoneta', 'combustible', 'diesel',
        'anio', '2021', 'conductor', 'Miguel Ferrer', 'km', '86400', 'fecha_alta', '2021-06-02', 'itv_vence', to_char(hoy + 210, f), 'seguro_cia', 'Seguros Demo', 'seguro_poliza', 'DEMO-000124',
        'seguro_tel', '900 000 000', 'seguro_vence', to_char(hoy + 20, f), 'impuesto_vence', to_char(hoy + 200, f), 'actor', dir))->>'id')::bigint;
  c := (r4_api(jsonb_build_object('op', 'vehiculo_set', 'matricula', '2196 DEM', 'alias', 'Coche de visitas', 'marca', 'Toyota', 'modelo', 'Corolla', 'tipo', 'turismo', 'combustible', 'hibrido',
        'anio', '2023', 'conductor', 'Dirección', 'km', '38400', 'fecha_alta', '2023-09-18', 'tenencia', 'renting', 'contrato_vence', to_char(hoy + 420, f), 'itv_vence', to_char(hoy + 500, f),
        'seguro_cia', 'Incluido en el renting', 'seguro_tel', '900 000 001', 'seguro_vence', to_char(hoy + 300, f), 'actor', dir))->>'id')::bigint;
  UPDATE vehiculos SET km_fecha = hoy - 2 WHERE id = a; UPDATE vehiculos SET km_fecha = hoy - 9 WHERE id = b; UPDATE vehiculos SET km_fecha = hoy - 5 WHERE id = c;
  -- último cambio de cada mantenimiento
  UPDATE vehiculo_planes p SET ultimo_km = x.km, ultima_fecha = hoy - x.dias
    FROM (VALUES ('aceite', 134200, 330), ('filtro_aire', 134200, 330), ('filtro_combustible', 120000, 500), ('filtro_habitaculo', 134200, 330), ('frenos', 128000, 420), ('neumaticos', 118000, 600), ('distribucion', 120000, 900)) x(tipo, km, dias)
   WHERE p.vehiculo_id = a AND p.tipo = x.tipo;
  UPDATE vehiculo_planes p SET ultimo_km = x.km, ultima_fecha = hoy - x.dias
    FROM (VALUES ('aceite', 70900, 380), ('filtro_aire', 70900, 380), ('filtro_combustible', 70900, 380), ('filtro_habitaculo', 80000, 200), ('frenos', 70900, 380), ('neumaticos', 62000, 520)) x(tipo, km, dias)
   WHERE p.vehiculo_id = b AND p.tipo = x.tipo;
  DELETE FROM vehiculo_planes WHERE vehiculo_id = c AND tipo IN ('filtro_combustible', 'distribucion');
  UPDATE vehiculo_planes p SET ultimo_km = x.km, ultima_fecha = hoy - x.dias
    FROM (VALUES ('aceite', 30100, 150), ('filtro_aire', 30100, 150), ('filtro_habitaculo', 30100, 150), ('frenos', 30100, 150), ('neumaticos', 0, 810)) x(tipo, km, dias)
   WHERE p.vehiculo_id = c AND p.tipo = x.tipo;
  -- facturas de dos años (sin apunte en Costes: la demo de costes no cambia)
  INSERT INTO vehiculo_gastos (vehiculo_id, fecha, tipo, proveedor, factura, concepto, base, iva_pct, total, km, trabajos, created_by)
  SELECT x.v, hoy - x.dias, x.tipo, x.prov, x.fac, x.con, x.base, 21, round(x.base * 1.21, 2), x.km, x.trab::jsonb, 'demo'
    FROM (VALUES
      (a, 40, 'itv', 'ITV Demo', 'ITV-88213', 'ITV periódica', 45.31, NULL::int, '[]'),
      (a, 95, 'taller', 'Talleres Demo Llevant', 'T-26-0388', 'Embrague y volante bimasa', 1240.00, 146900, '[]'),
      (a, 200, 'taller', 'Talleres Demo Llevant', 'T-26-0190', 'Pastillas de freno delanteras', 186.40, 141300, '[]'),
      (a, 250, 'neumaticos', 'Neumáticos Demo', 'N-1187', 'Dos neumáticos delanteros', 236.00, 139800, '[]'),
      (a, 330, 'taller', 'Talleres Demo Llevant', 'T-26-0017', 'Cambio de aceite y filtros de aceite, aire y habitáculo', 289.50, 134200, '["Aceite y filtro de aceite", "Filtro de aire", "Filtro de habitáculo"]'),
      (a, 520, 'taller', 'Talleres Demo Llevant', 'T-25-0421', 'Revisión y cambio de aceite', 264.00, 120000, '[]'),
      (a, 610, 'taller', 'Talleres Demo Llevant', 'T-25-0264', 'Batería y alternador', 418.70, 114500, '[]'),
      (a, 700, 'neumaticos', 'Neumáticos Demo', 'N-0871', 'Cuatro neumáticos', 472.00, 110200, '[]'),
      (b, 120, 'taller', 'Talleres Demo Llevant', 'T-26-0341', 'Sensor de ABS trasero', 148.90, 83900, '[]'),
      (b, 380, 'taller', 'Talleres Demo Llevant', 'T-25-0611', 'Cambio de aceite y filtros', 232.00, 70900, '["Aceite y filtro de aceite", "Filtro de aire", "Filtro de combustible"]'),
      (b, 460, 'taller', 'Talleres Demo Llevant', 'T-25-0502', 'Revisión antes de la ITV', 201.00, 66300, '[]'),
      (c, 150, 'taller', 'Taller oficial Demo', 'TO-7741', 'Revisión oficial de los 30.000 km', 219.00, 30100, '["Aceite y filtro de aceite", "Filtro de aire", "Filtro de habitáculo"]')
    ) x(v, dias, tipo, prov, fac, con, base, km, trab);
END $v$;
COMMIT;
