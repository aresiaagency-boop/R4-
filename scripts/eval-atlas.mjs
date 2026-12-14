// EVAL · ATLAS equipo (WhatsApp → agenda, tareas y vehículos). Lee eval/atlas-equipo.jsonl.
//   1) SQL (siempre): la acción esperada de cada caso se ejecuta con r4_atlas en Postgres LOCAL (transacción que se deshace)
//      y se comprueba lo que ATLAS contestaría. Uso: PGDATABASE=r4test node scripts/eval-atlas.mjs
//   2) IA (solo con OPENAI_API_KEY): el mensaje pasa por el modelo con el prompt de n8n/atlas-equipo-prompt.mjs y la acción
//      que devuelve se compara con la esperada (tipo, fecha, hora, obra…).
// El contexto de los casos es fijo: lunes 14 de diciembre de 2026, 08:00. Para el SQL las fechas se desplazan a «hoy».
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { atlasRequestBody, atlasAccion, ATLAS_VERSION, ATLAS_MODEL } from '../n8n/atlas-equipo-prompt.mjs';

const casos = readFileSync(new URL('../eval/atlas-equipo.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const HOY_CASOS = '2026-12-14';
const CTX = { usuario: { email: 'rafa@r4.test', nombre: 'Rafa', rol: 'direccion' }, hoy: HOY_CASOS, dia_semana: 'lunes', hora: '08:00', personas: ['Joan Vidal', 'Jordi Bauzà', 'Rafa', 'Secretaría R4'],
  obras: [{ codigo: 'R4-26082', titulo: 'Reparación de cantos de forjado' }, { codigo: '40', titulo: 'Refuerzo de forjados en hotel' }, { codigo: '36', titulo: 'Mecanovigas en forjado de garaje' }],
  vehiculos: [{ matricula: '4821DEM', nombre: 'Furgoneta grande' }, { matricula: '7350DEM', nombre: 'Furgoneta pequeña' }] };
const dia = (s) => new Date(s + 'T12:00:00Z');
const iso = (d) => d.toISOString().slice(0, 10);
const hoyReal = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const mover = (f) => { const real = /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(dia(f).getTime()) && iso(dia(f)) === f; return real ? iso(new Date(dia(hoyReal).getTime() + (dia(f) - dia(HOY_CASOS)))) : f; };
const lit = (o) => `'${JSON.stringify(o).replace(/'/g, "''")}'::jsonb`;
const d = (n) => `((now() AT TIME ZONE 'Europe/Madrid')::date + ${n})`;
const SEMILLA = `
INSERT INTO usuarios (email, nombre, rol, estado, telefono) VALUES ('rafa@r4.test', 'Rafa', 'direccion', 'activo', '+34600000001'), ('jordi@r4.test', 'Jordi Bauzà', 'tecnico', 'activo', '600 000 002')
  ON CONFLICT (email) DO UPDATE SET nombre = EXCLUDED.nombre, rol = EXCLUDED.rol, estado = 'activo', telefono = EXCLUDED.telefono;
UPDATE usuarios SET telefono = NULL WHERE email NOT IN ('rafa@r4.test', 'jordi@r4.test');
DELETE FROM agenda; DELETE FROM obra_tareas; DELETE FROM vehiculos;
INSERT INTO vehiculos (matricula, alias, marca, modelo, km, itv_vence, seguro_vence, seguro_tel) VALUES
  ('4821DEM', 'Furgoneta grande', 'Renault', 'Master', 148650, ${d(12)}, ${d(150)}, '900 000 000'), ('7350DEM', 'Furgoneta pequeña', 'Citroën', 'Berlingo', 86400, ${d(210)}, ${d(200)}, NULL);
INSERT INTO vehiculo_planes (vehiculo_id, tipo, nombre, cada_km, cada_meses, ultimo_km, ultima_fecha)
  SELECT id, 'aceite', 'Aceite y filtro de aceite', 15000, 12, 134200, ${d(-330)} FROM vehiculos WHERE matricula = '4821DEM';
INSERT INTO obras (codigo, titulo, estado) VALUES ('36', 'Mecanovigas en forjado de garaje', 'en_curso'), ('40', 'Refuerzo de forjados en hotel', 'en_curso'), ('R4-26082', 'Reparación de cantos de forjado', 'planificada')
  ON CONFLICT DO NOTHING;
INSERT INTO obra_tareas (obra_id, texto, created_by) SELECT id, t, 'rafa@r4.test' FROM obras, unnest(ARRAY['Llevar dos borriquetas', 'Avisar al pintor']) t WHERE codigo = '36';
INSERT INTO agenda (titulo, tipo, inicio, fin, usuario_email, created_by) VALUES
  ('Reunión de obra', 'reunion', (${d(0)} + time '11:00') AT TIME ZONE 'Europe/Madrid', (${d(0)} + time '12:00') AT TIME ZONE 'Europe/Madrid', 'rafa@r4.test', 'rafa@r4.test'),
  ('Visita con el arquitecto', 'visita', (${d(1)} + time '09:30') AT TIME ZONE 'Europe/Madrid', (${d(1)} + time '10:30') AT TIME ZONE 'Europe/Madrid', 'rafa@r4.test', 'rafa@r4.test'),
  ('Certificación con el aparejador', 'reunion', (${d(3)} + time '08:30') AT TIME ZONE 'Europe/Madrid', (${d(3)} + time '09:30') AT TIME ZONE 'Europe/Madrid', 'jordi@r4.test', 'jordi@r4.test');`;

let okSql = 0, nSql = 0;
for (const c of casos) {
  nSql++;
  const accion = { ...c.espera, ...(c.incluye || {}) }; if (accion.fecha) accion.fecha = mover(accion.fecha);
  if (c.incluye && c.incluye.titulo) accion.titulo = 'Cita con ' + c.incluye.titulo; if (c.espera.tipo === 'cita_crear' && !accion.titulo) accion.titulo = 'Cita';
  if (c.incluye && c.incluye.texto && c.espera.tipo === 'tarea_crear') accion.texto = 'Llevar ' + c.incluye.texto;
  const sql = `BEGIN;${SEMILLA}\nSELECT r4_atlas(${lit({ telefono: c.telefono || '600000001', accion })});\nROLLBACK;`;
  const r = spawnSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', env: process.env });
  let out = {}; try { out = JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop() || '{}'); } catch { /* se informa abajo */ }
  const falta = c.equipo === false ? (out.equipo === false ? [] : ['equipo:false']) : (c.sql || []).filter((s) => !String(out.respuesta || '').includes(s));
  if (r.status === 0 && !falta.length) okSql++;
  else console.log(`✗ SQL ${c.id}: falta ${JSON.stringify(falta)} en «${String(out.respuesta || r.stderr || '').replace(/\n/g, ' ⏎ ').slice(0, 200)}»`);
}
console.log(`SQL  ${okSql}/${nSql} respuestas de r4_atlas correctas`);

let okIa = 0, nIa = 0;
const KEY = process.env.OPENAI_API_KEY || '';
if (!KEY) console.log(`IA   omitida: sin OPENAI_API_KEY (${casos.filter((c) => !c.solo_sql).length} mensajes sin pasar por ${ATLAS_MODEL})`);
else {
  const sin = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const c of casos.filter((x) => !x.solo_sql)) {
    nIa++;
    let a = {}, err = '';
    try {
      const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY }, body: JSON.stringify(atlasRequestBody(CTX, c.mensaje)), signal: AbortSignal.timeout(45000) });
      const j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status);
      a = atlasAccion(JSON.parse(j.choices[0].message.content));
    } catch (e) { err = e.message; }
    const mal = Object.entries(c.espera).filter(([k, v]) => (k === 'fecha' && c.espera.tipo === 'agenda_consultar' && v === HOY_CASOS ? (a[k] || HOY_CASOS) : a[k]) !== v).map(([k, v]) => `${k}: esperado ${v}, obtenido ${a[k] ?? '—'}`)
      .concat(Object.entries(c.incluye || {}).filter(([k, v]) => !sin(a[k]).includes(sin(v))).map(([k, v]) => `${k} sin «${v}»: ${a[k] ?? '—'}`));
    if (!err && !mal.length) okIa++; else console.log(`✗ IA  ${c.id}: ${err || mal.join(' · ')}`);
  }
  console.log(`IA   ${okIa}/${nIa} mensajes entendidos (${ATLAS_VERSION} · ${ATLAS_MODEL})`);
}
process.exit(okSql === nSql && okIa === nIa ? 0 : 1);
