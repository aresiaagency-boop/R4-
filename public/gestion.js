/* R4 · Gestión v1.5 — Equipo y Clientes
   Notas de voz del 24 nov (docs/NOTAS_VOZ_2026-11-24.md): obras con código, cuadrilla, partes de personal,
   modificaciones y extensiones, costes directos e indirectos, almacén, certificaciones, presupuestos estándar,
   planning de cuadrillas y portal del cliente. Usa el puente window.R4 que expone app.js. */
(() => {
'use strict';
const R = window.R4; if (!R) return;
const { views, INFO, live, act, panel, pill, esc, e2, eur, eur2, toast, render, fmtFecha, srcTag, liveBanner, isLive, rolActual, rolNom } = R;
const D = () => R.D();
const view = document.getElementById('view');

/* ---------- utilidades ---------- */
const hoyISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDias = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const fmtD = (s) => !s ? '—' : new Date(String(s).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDc = (s) => !s ? '—' : new Date(String(s).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const num = (v) => Number(v || 0);
const n1 = (v) => num(v).toLocaleString('es-ES', { maximumFractionDigits: 1 });
const pc = (v) => v == null || Number.isNaN(Number(v)) ? '—' : n1(v) + ' %';
const numES = (v) => {
  if (typeof v === 'number') return v;
  let x = String(v ?? '').trim().replace(/\s|€/g, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(x)) x = x.replace(/\./g, '').replace(',', '.'); else x = x.replace(',', '.');
  return x === '' ? NaN : Number(x);
};
// «3x3,20» · «3*3.2» · «9,6» → número
const cantidad = (txt) => String(txt || '').split(/[x×*]/i).map(numES).reduce((a, b) => a * b, 1);
function laborables(d, n) {
  if (!d) return null;
  const x = new Date(d + 'T12:00:00'); let k = 1; const total = Math.max(1, Math.ceil(num(n)));
  while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1);
  while (k < total) { x.setDate(x.getDate() + 1); if (x.getDay() !== 0 && x.getDay() !== 6) k++; }
  return iso(x);
}
const siguienteLaborable = (d) => laborables(addDias(d, 1), 1);
// laborables (lunes a viernes) desde a (incluido) hasta b (sin incluir): lo que una obra lleva parada
function diasLab(a, b) { if (!a || !b || b <= a) return 0; let n = 0; for (let d = String(a).slice(0, 10); d < b && n < 3650; d = addDias(d, 1)) { const w = new Date(d + 'T12:00:00').getDay(); if (w !== 0 && w !== 6) n++; } return n; }
const difDias = (a, b) => Math.round((new Date(String(b).slice(0, 10) + 'T12:00:00') - new Date(String(a).slice(0, 10) + 'T12:00:00')) / 864e5);
const MATRIZ = {
  crm: ['direccion', 'tecnico', 'comercial', 'administracion'], ver_obras: ['direccion', 'tecnico', 'comercial', 'administracion', 'encargado', 'colaborador'],
  obras: ['direccion', 'tecnico', 'administracion'], partes: ['direccion', 'tecnico', 'administracion', 'encargado'],
  costes_obra: ['direccion', 'tecnico', 'administracion', 'encargado'], costes: ['direccion', 'administracion'], personal: ['direccion', 'administracion'],
  almacen: ['direccion', 'tecnico', 'administracion', 'encargado'], ver_presupuestos: ['direccion', 'tecnico', 'comercial', 'administracion'],
  presupuestos: ['direccion', 'tecnico', 'comercial'], precios: ['direccion', 'tecnico'], certificar: ['direccion', 'tecnico', 'administracion'],
  aprobar: ['direccion'], facturar: ['direccion'], config: ['direccion'], accesos: ['direccion'],
  ver_agenda: ['direccion', 'tecnico', 'comercial', 'administracion', 'encargado'], agenda: ['direccion', 'tecnico', 'comercial', 'administracion', 'encargado'],
  agenda_todos: ['direccion', 'administracion'], tareas: ['direccion', 'tecnico', 'administracion', 'encargado'],
  ver_vehiculos: ['direccion', 'tecnico', 'administracion', 'encargado'], vehiculos: ['direccion', 'administracion']
};
const perm = (k) => isLive() ? !!((D().permisos || {})[k]) : (MATRIZ[k] || []).includes(rolActual());
const CAT = { material: 'Material', gasolina: 'Gasolina', mano_obra: 'Mano de obra', subcontrata: 'Subcontrata', alquiler: 'Alquiler', nomina_estructura: 'Nómina de estructura', seguro: 'Seguro', prevencion: 'Prevención de riesgos', oficina: 'Oficina', vehiculo: 'Vehículos', herramientas: 'Herramientas', otros: 'Otros' };
const CAT_DIR = ['material', 'gasolina', 'subcontrata', 'alquiler', 'mano_obra', 'otros'];
const CAT_IND = ['nomina_estructura', 'seguro', 'prevencion', 'oficina', 'vehiculo', 'herramientas', 'otros'];
const EST_OBRA = { planificada: ['Pendiente de inicio', 'info'], en_curso: ['En curso', 'ok'], parada: ['Parada', 'warn'], terminada: ['Terminada', ''], facturada: ['Facturada', 'acc'] };
const EST_CERT = { borrador: ['Borrador', ''], enviada: ['Enviada al cliente', 'info'], conforme: ['Conforme · por facturar', 'ok'], facturada: ['Facturada', 'acc'] };
const EST_PRES = { borrador: ['Borrador', ''], enviado: ['Enviado', 'info'], aceptado: ['Aceptado · en Obras', 'ok'], rechazado: ['Rechazado', 'crit'] };
const CATOP = { oficial: 'Oficial', peon: 'Peón', encargado: 'Encargado' };
// Quién ejecuta la obra (v1.9): verde = cuadrilla de R4 · violeta = subcontrata · las dos = mixta
const EJEC = { propia: ['Cuadrilla R4', ''], subcontrata: ['Subcontrata', 'sub'], mixta: ['R4 + subcontrata', 'sub'] };
const ejecPill = (o) => (o.ejecucion && o.ejecucion !== 'propia' ? `<span class="pill sub">${esc(o.ejecucion === 'mixta' ? 'R4 + ' : '')}${e2(o.subcontrata || 'Subcontrata')}</span>` : '');
// Una obra aceptada que aún no ha empezado: «planificada» (tiene día de inicio) o «sin planificar»
const pendInicio = (o) => o.estado === 'planificada';
const planPill = (o) => !pendInicio(o) ? '' : o.fecha_inicio ? pill('Planificada · empieza ' + fmtDc(o.fecha_inicio), 'ok') : pill('Sin planificar', 'warn');
const ui = { obraId: null, obraTab: 'parte', soloCurso: true, obrasFiltro: 'curso', jTab: 'hoy', planSel: null, planOff: 0, parar: null, costesTab: 'resumen', presId: null, draft: null, eqTab: 'accesos', parteFecha: hoyISO(), excel: null, ia: null, iaBusy: false, nuevaObra: false };
const opts = (pairs, sel) => pairs.map(([v, t]) => `<option value="${e2(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('');
const obraOpts = (sel, vacio = 'Sin obra (general)') => opts([['', vacio], ...(D().obras || []).map((o) => [o.id, o.codigo + ' · ' + o.titulo])], sel);
const clienteOpts = (sel) => opts([['', 'Sin cliente'], ...R.clientesDe(D()).map((c) => [c.id, (c.nombre || c.empresa || 'Cliente') + (c.empresa && c.empresa !== c.nombre ? ' · ' + c.empresa : '')])], sel);
const obraDe = (id) => (D().obras || []).find((o) => String(o.id) === String(id));
const opDe = (id) => (D().operarios || []).find((o) => String(o.id) === String(id));
const segs = (name, cur, items) => `<div class="seg" role="group">${items.map(([v, t]) => `<button type="button" aria-pressed="${v === cur}" data-${name}="${v}">${esc(t)}</button>`).join('')}</div>`;
const etiqueta = (o) => { const p = [o.codigo]; (o.lineas || []).forEach((l) => { if (l.linea === 0 && l.version > 0) p.push('mod ' + l.version); if (l.linea > 0) p.push('ext ' + l.linea + (l.version > 0 ? ' mod ' + l.version : '')); }); return p.join(' · '); };
const pctCI = () => { const k = D().kpis_costes; return k ? (k.pct_ci != null ? num(k.pct_ci) : num(k.umbral_ci)) : null; };
const cuad = (o) => `${num(o.oficiales)} oficial${num(o.oficiales) === 1 ? '' : 'es'} + ${num(o.peones)} peón${num(o.peones) === 1 ? '' : 'es'}`;
const vacio = (t) => `<p class="muted" style="margin:0">${t}</p>`;

/* ---------- DEMO coherente con el modelo real ---------- */
const DEMO = R.DEMO;
(() => {
  const hoy = hoyISO(), lunes = (() => { const d = new Date(hoy + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); })();
  DEMO.config = Object.assign({ ventas_anuales_ref: '1150000', objetivo_beneficio: '20', umbral_ci: '15', coste_jornada_oficial: '150', coste_jornada_peon: '120', dias_nomina: '21', correo_materiales: '',
    presupuesto_ultimo: 'R4-26083', presupuesto_iva: '21', presupuesto_gg: '9', presupuesto_bi: '15', presupuesto_validez: '30',
    presupuesto_condiciones: 'Oferta válida durante el plazo indicado desde su fecha.\nLas mediciones son estimadas: se certificará la obra realmente ejecutada a los precios de este presupuesto.\nNo incluye trabajos no descritos en las partidas, licencias ni tasas.\nForma de pago: según certificaciones de obra conformadas por el cliente.',
    empresa_nombre: 'R4 Rehabilitación de Estructuras', empresa_cif: '', empresa_direccion: 'Carrer Bellavista-C 14, Urb. Bellavista Arenal · 07600 Arenal (Mallorca)',
    empresa_telefonos: '655 915 236 · 971 29 07 86', empresa_email: 'proyectos@r4estructuras.com', empresa_web: 'r4estructuras.com' }, DEMO.config);
  DEMO.operarios = [
    { id: 1, nombre: 'Andrés Ruiz', categoria: 'oficial', coste_mensual: 3150, telefono: '', activo: true },
    { id: 2, nombre: 'Miguel Ferrer', categoria: 'oficial', coste_mensual: 3050, telefono: '', activo: true },
    { id: 3, nombre: 'Pau Riera', categoria: 'oficial', coste_mensual: 3100, telefono: '', activo: true },
    { id: 4, nombre: 'Iván Moll', categoria: 'peon', coste_mensual: 2520, telefono: '', activo: true },
    { id: 5, nombre: 'Toni Serra', categoria: 'peon', coste_mensual: 2480, telefono: '', activo: true },
    { id: 6, nombre: 'Joan Vidal', categoria: 'encargado', coste_mensual: 3600, telefono: '', activo: true }
  ];
  DEMO.obras = [
    { id: 1, codigo: '36', titulo: 'Mecanovigas en forjado de garaje', cliente_id: 5, ubicacion: "C/ Neptú 12, s'Arenal", estado: 'en_curso', fecha_inicio: addDias(lunes, -14), oficiales: 2, peones: 1, periodo_control: 'semanal', presupuesto_url: '', notas: 'Acceso por rampa del garaje.', created_at: addDias(lunes, -20),
      lineas: [{ linea: 0, version: 1, importe: 45000, jornadas: 45, material: 15000, motivo: 'Medición en obra: 80 mecanovigas en vez de 100' }, { linea: 1, version: 0, importe: 3200, jornadas: 3, material: 900, motivo: 'Extra: apuntalamiento adicional en rampa' }],
      certificaciones: [{ id: 1, numero: 1, tipo: 'parcial', fecha: addDias(lunes, -3), importe: 18000, estado: 'enviada', notas: 'Mecanovigas ejes 1 a 4' }] },
    { id: 2, codigo: '31', titulo: 'Reparación de pilares con aluminosis', cliente_id: 3, ubicacion: 'C/ Son Ferriol 8, Palma', estado: 'en_curso', fecha_inicio: addDias(lunes, -28), oficiales: 2, peones: 1, periodo_control: 'semanal', presupuesto_url: '', notas: '', created_at: addDias(lunes, -35),
      lineas: [{ linea: 0, version: 0, importe: 48600, jornadas: 51, material: 14000, motivo: 'Presupuesto original' }],
      certificaciones: [{ id: 2, numero: 1, tipo: 'parcial', fecha: addDias(lunes, -14), importe: 14800, estado: 'facturada' }, { id: 3, numero: 2, tipo: 'parcial', fecha: addDias(lunes, -1), importe: 12000, estado: 'enviada' }] },
    { id: 3, codigo: '38', titulo: 'Refuerzo de pilar para reforma de local', cliente_id: 4, ubicacion: 'Palma', estado: 'planificada', fecha_inicio: addDias(lunes, 14), oficiales: 1, peones: 1, periodo_control: 'semanal', presupuesto_url: '', notas: '', created_at: addDias(lunes, -4),
      lineas: [{ linea: 0, version: 0, importe: 21700, jornadas: 12, material: 7000, motivo: 'Presupuesto 38 aceptado' }], certificaciones: [] },
    { id: 4, codigo: '29', titulo: 'Inyección contra humedad por capilaridad', cliente_id: 2, ubicacion: 'Llucmajor', estado: 'terminada', fecha_inicio: addDias(lunes, -42), oficiales: 1, peones: 1, periodo_control: 'semanal', presupuesto_url: '', notas: '', created_at: addDias(lunes, -50),
      lineas: [{ linea: 0, version: 0, importe: 9800, jornadas: 10, material: 2900, motivo: 'Presupuesto original' }],
      certificaciones: [{ id: 4, numero: 1, tipo: 'final', fecha: addDias(lunes, -6), importe: 9800, estado: 'conforme', conforme_por: 'Dirección (conformidad por teléfono)' }] }
  ];
  DEMO.obras.push(
    { id: 5, codigo: '40', titulo: 'Refuerzo de forjados en hotel', cliente_id: 3, ubicacion: 'Platja de Palma', estado: 'en_curso', fecha_inicio: addDias(lunes, -7), oficiales: 1, peones: 1, periodo_control: 'semanal', presupuesto_url: '', notas: 'R4 hace los refuerzos; la subcontrata, los recrecidos.', created_at: addDias(lunes, -12),
      ejecucion: 'mixta', subcontrata: 'Estructuras Benjamín (ejemplo)', subcontrata_importe: 9000, subcontrata_material: false, fecha_fin_manual: addDias(lunes, 25),
      lineas: [{ linea: 0, version: 0, importe: 38000, jornadas: 24, material: 9000, motivo: 'Presupuesto original' }], certificaciones: [] },
    { id: 6, codigo: '41', titulo: 'Reparación de frentes de forjado', cliente_id: 1, ubicacion: 'Av. Argentina 41, Palma', estado: 'planificada', fecha_inicio: addDias(lunes, 21), oficiales: 0, peones: 0, periodo_control: 'semanal', presupuesto_url: '', notas: '', created_at: addDias(lunes, -2),
      ejecucion: 'subcontrata', subcontrata: 'Rehabilitaciones Llevant (ejemplo)', subcontrata_importe: 14500, subcontrata_material: true, fecha_fin_manual: addDias(lunes, 46),
      lineas: [{ linea: 0, version: 0, importe: 21000, jornadas: 0, material: 0, motivo: 'Presupuesto 41 aceptado' }], certificaciones: [] },
    { id: 7, codigo: 'R4-26082', titulo: 'Reparación de cantos de forjado', cliente_id: 2, ubicacion: 'Llucmajor', estado: 'planificada', fecha_inicio: null, oficiales: 2, peones: 1, periodo_control: 'semanal', presupuesto_url: '', notas: '', created_at: addDias(lunes, -1),
      lineas: [{ linea: 0, version: 0, importe: 12400, jornadas: 14, material: 3100, motivo: 'Presupuesto R4-26082 aceptado' }], certificaciones: [] });
  const partes = []; let pid = 1;
  const poner = (obra, desde, hasta, ops) => { for (let d = desde; d <= hasta; d = addDias(d, 1)) { const w = new Date(d + 'T12:00:00').getDay(); if (w === 0 || w === 6 || d > hoy) continue; ops.forEach((id) => partes.push({ id: pid++, obra_id: obra, fecha: d, operario_id: id, categoria: DEMO.operarios.find((o) => o.id === id).categoria, jornadas: 1 })); } };
  poner(1, addDias(lunes, -14), addDias(hoy, -1), [1, 2, 4]); poner(2, addDias(lunes, -28), addDias(lunes, -10), [3, 5, 6]); poner(4, addDias(lunes, -42), addDias(lunes, -33), [3, 5]); poner(5, addDias(lunes, -7), addDias(hoy, -1), [3, 5]);
  DEMO.partes = partes;
  DEMO.costes = [
    { id: 1, tipo: 'directo', categoria: 'material', obra_id: 1, concepto: 'Kit Mecanoviga 80 uds', proveedor: 'Mecanoviga', importe: 14500, fecha: addDias(lunes, -12), periodicidad: 'puntual', origen: 'pdf' },
    { id: 2, tipo: 'directo', categoria: 'alquiler', obra_id: 1, concepto: 'Alquiler de puntales', proveedor: 'Alquileres Llevant', importe: 1200, fecha: addDias(lunes, -13), periodicidad: 'puntual', origen: 'foto' },
    { id: 3, tipo: 'directo', categoria: 'gasolina', obra_id: 1, concepto: 'Tarjetas de combustible', proveedor: 'Estación de servicio', importe: 180, fecha: addDias(lunes, -2), periodicidad: 'puntual', origen: 'manual' },
    { id: 4, tipo: 'directo', categoria: 'material', obra_id: 2, concepto: 'Morteros de reparación y pasivador', proveedor: 'Sika', importe: 5200, fecha: addDias(lunes, -25), periodicidad: 'puntual', origen: 'pdf' },
    { id: 5, tipo: 'directo', categoria: 'material', obra_id: 4, concepto: 'Resinas de inyección', proveedor: 'Proveedor químico', importe: 2600, fecha: addDias(lunes, -40), periodicidad: 'puntual', origen: 'excel' },
    { id: 12, tipo: 'directo', categoria: 'subcontrata', obra_id: 5, concepto: 'Certificación 1 · recrecidos planta 1', proveedor: 'Estructuras Benjamín (ejemplo)', importe: 3000, fecha: addDias(lunes, -2), periodicidad: 'puntual', origen: 'pdf' },
    { id: 6, tipo: 'indirecto', categoria: 'seguro', obra_id: null, concepto: 'Seguro de responsabilidad civil', proveedor: 'Aseguradora', importe: 1200, fecha: addDias(lunes, -60), periodicidad: 'anual', origen: 'excel' },
    { id: 7, tipo: 'indirecto', categoria: 'seguro', obra_id: null, concepto: 'Seguro de convenio', proveedor: 'Aseguradora', importe: 900, fecha: addDias(lunes, -60), periodicidad: 'anual', origen: 'excel' },
    { id: 8, tipo: 'indirecto', categoria: 'prevencion', obra_id: null, concepto: 'Empresa de prevención de riesgos', proveedor: 'SPA', importe: 1000, fecha: addDias(lunes, -60), periodicidad: 'anual', origen: 'excel' },
    { id: 9, tipo: 'indirecto', categoria: 'nomina_estructura', obra_id: null, concepto: 'Nóminas de estructura (Dirección, técnico, encargado, secretaría)', proveedor: '', importe: 9800, fecha: addDias(lunes, -30), periodicidad: 'mensual', origen: 'excel' },
    { id: 10, tipo: 'indirecto', categoria: 'oficina', obra_id: null, concepto: 'Oficina, ordenadores y software', proveedor: '', importe: 950, fecha: addDias(lunes, -30), periodicidad: 'mensual', origen: 'manual' },
    { id: 11, tipo: 'indirecto', categoria: 'vehiculo', obra_id: null, concepto: 'Renting de furgonetas', proveedor: '', importe: 1100, fecha: addDias(lunes, -30), periodicidad: 'mensual', origen: 'manual' }
  ];
  DEMO.articulos = [
    { id: 1, nombre: 'Saco de mortero de reparación', unidad: 'saco', stock: 18, coste_unitario: 8.5, minimo: 10 },
    { id: 2, nombre: 'Puntal metálico 3 m', unidad: 'ud', stock: 40, coste_unitario: 22, minimo: 20 },
    { id: 3, nombre: 'Resina epoxi', unidad: 'kg', stock: 6, coste_unitario: 14, minimo: 10 },
    { id: 4, nombre: 'Malla de fibra de vidrio', unidad: 'm²', stock: 120, coste_unitario: 2.1, minimo: 30 }
  ];
  DEMO.movimientos = [
    { id: 1, articulo_id: 1, articulo: 'Saco de mortero de reparación', unidad: 'saco', tipo: 'salida', cantidad: 3, obra_id: 1, coste_unitario: 8.5, fecha: addDias(hoy, -1), origen: 'atlas', nota: 'Pedido por WhatsApp a ATLAS', created_by: 'encargado' },
    { id: 2, articulo_id: 3, articulo: 'Resina epoxi', unidad: 'kg', tipo: 'entrada', cantidad: 10, obra_id: null, coste_unitario: 14, fecha: addDias(hoy, -6), origen: 'manual', nota: '', created_by: 'secretaría' }
  ];
  // Base de partidas v1.6 · fuente r4 (propias de R4), libro (por año) y proyecto (por cliente). Todo ficticio.
  const P = (id, codigo, descripcion, unidad, precio, material_pct, jornadas_ud, familia, x) => Object.assign({ id, codigo, descripcion, unidad, precio, material_pct, jornadas_ud, familia, activo: true, fuente: 'r4', ejemplo: true }, x || {});
  DEMO.partidas = [
    P(1, 'MV-01', 'Mecanoviga · refuerzo de vigueta (por metro de vigueta)', 'ml', 95, 55, 0.35, 'Mecanoviga', { descripcion_larga: 'Refuerzo de vigueta existente con sistema Mecanoviga anclado a la vigueta, incluso apuntalamiento previo y retirada.' }),
    P(2, 'AP-01', 'Apuntalamiento provisional de forjado', 'm²', 12, 25, 0.06, 'Auxiliares'),
    P(3, 'VC-01', 'Reparación de viga castellana', 'ml', 140, 35, 0.6, 'Hormigón armado'),
    P(4, 'HA-01', 'Reparación de hormigón armado (saneado, pasivado y mortero)', 'm²', 85, 30, 0.4, 'Hormigón armado', { descripcion_larga: 'Saneado del hormigón deteriorado hasta llegar a armadura sana, limpieza y pasivado de armaduras y reconstrucción con mortero de reparación estructural R4.' }),
    P(5, 'PI-01', 'Encamisado de pilar', 'ud', 1450, 40, 3, 'Refuerzo estructural'),
    P(6, 'AC-01', 'Tratamiento anticarbonatación y protección de fachada', 'm²', 28, 35, 0.12, 'Protección'),
    P(7, 'HU-01', 'Inyección contra humedad por capilaridad', 'ml', 65, 45, 0.25, 'Trabajos auxiliares'),
    P(8, 'VG-01', 'Reparación de vigueta sin refuerzo', 'ml', 78, 30, 0.3, 'Hormigón armado'),
    P(9, 'VP-01', 'Reparación de viga plana', 'ml', 120, 30, 0.45, 'Hormigón armado'),
    P(10, 'RF-01', 'Refuerzo de vigueta con perfil metálico', 'ml', 105, 50, 0.4, 'Refuerzo estructural'),
    P(11, 'AN-01', 'Andamio tubular homologado (alquiler mensual)', 'm²', 7.5, 80, 0.02, 'Auxiliares'),
    P(12, 'RS-01', 'Gestión de residuos de obra', 'ud', null, 70, 0.5, 'Auxiliares')
  ];
  DEMO.partidas_otras = [
    // libro de ejemplo (ficticio) con capítulos, subcapítulos y precio descompuesto: mano de obra, materiales, maquinaria y medios auxiliares
    ...[
      ['XRH010', 'Reparación superficial de hormigón armado con mortero de reparación', 'm²', 'REHABILITACIÓN, REPARACIÓN Y MANTENIMIENTO', 'Estructuras de hormigón', [['MO-OF1', 0.6, 'h', 'Oficial 1ª (ejemplo)', 30, 'mo'], ['MO-PEON', 0.4, 'h', 'Peón (ejemplo)', 24, 'mo'], ['MT-MORT', 6, 'kg', 'Mortero de reparación (ejemplo)', 2, 'mat'], ['MT-PASIV', 0.25, 'kg', 'Pasivador (ejemplo)', 15, 'mat']]],
      ['XRH020', 'Reparación de vigueta de hormigón con saneado, pasivado y mortero', 'm', 'REHABILITACIÓN, REPARACIÓN Y MANTENIMIENTO', 'Estructuras de hormigón', [['MO-OF1', 1, 'h', 'Oficial 1ª (ejemplo)', 30, 'mo'], ['MO-PEON', 0.5, 'h', 'Peón (ejemplo)', 24, 'mo'], ['MT-MORT', 4, 'kg', 'Mortero de reparación (ejemplo)', 2, 'mat'], ['MQ-MART', 0.2, 'h', 'Martillo (ejemplo)', 5, 'maq']]],
      ['XRV020', 'Refuerzo de vigueta con perfil metálico', 'm', 'REHABILITACIÓN, REPARACIÓN Y MANTENIMIENTO', 'Refuerzos', [['MO-CERR', 0.8, 'h', 'Oficial cerrajero (ejemplo)', 34, 'mo'], ['MT-PERF', 9, 'kg', 'Perfil de acero (ejemplo)', 2, 'mat'], ['MT-ANCL', 2, 'ud', 'Anclaje químico (ejemplo)', 5, 'mat']]],
      ['XRP030', 'Encamisado metálico de pilar con angulares y presillas', 'ud', 'REHABILITACIÓN, REPARACIÓN Y MANTENIMIENTO', 'Refuerzos', [['MO-CERR', 14, 'h', 'Oficial cerrajero (ejemplo)', 34, 'mo'], ['MO-PEON', 8, 'h', 'Peón (ejemplo)', 24, 'mo'], ['MT-ANG', 150, 'kg', 'Angulares y presillas (ejemplo)', 2, 'mat'], ['MQ-SOLD', 3, 'h', 'Equipo de soldadura (ejemplo)', 3, 'maq']]],
      ['XDL020', 'Demolición de losa de hormigón armado con martillo neumático', 'm²', 'DEMOLICIONES', 'Forjados', [['MO-ESP', 1, 'h', 'Peón especializado (ejemplo)', 25, 'mo'], ['MO-PEON', 0.8, 'h', 'Peón (ejemplo)', 24, 'mo'], ['MQ-MART', 0.9, 'h', 'Martillo (ejemplo)', 5, 'maq'], ['MQ-COMP', 0.45, 'h', 'Compresor (ejemplo)', 8, 'maq']]],
      ['XDC040', 'Desmontaje de cobertura de teja con medios manuales', 'm²', 'DEMOLICIONES', 'Cubiertas', [['MO-OF1', 0.2, 'h', 'Oficial 1ª (ejemplo)', 30, 'mo'], ['MO-PEON', 0.5, 'h', 'Peón (ejemplo)', 24, 'mo']]],
      ['XPT020', 'Pintura plástica en techos', 'm²', 'PINTURA Y REVESTIMIENTOS', 'Pinturas interiores', [['MO-PINT', 0.12, 'h', 'Oficial pintor (ejemplo)', 29, 'mo'], ['MT-PINT', 0.3, 'l', 'Pintura plástica (ejemplo)', 7, 'mat']]],
      ['XAN010', 'Andamio tubular homologado (alquiler mensual)', 'm²', 'SEGURIDAD Y SALUD', 'Medios auxiliares', [['MQ-AND', 1, 'm²', 'Alquiler de andamio (ejemplo)', 5, 'maq'], ['MO-PEON', 0.04, 'h', 'Peón (ejemplo)', 24, 'mo']]]
    ].map(([codigo, descripcion, ud, capitulo, familia, comps], k) => {
      const comp = comps.map(([c, r, u, d, pu, t]) => ({ c, r, u, d, p: pu, i: Math.round(r * pu * 100) / 100, t }));
      const sub = comp.reduce((a, x) => a + x.i, 0), aux = Math.round(sub * 0.07 * 100) / 100;
      comp.push({ c: '%', r: 7, u: '%', d: 'Medios auxiliares', p: Math.round(sub * 100) / 100, i: aux, t: 'aux' });
      const sum = (t) => Math.round(comp.filter((x) => x.t === t).reduce((a, x) => a + x.i, 0) * 100) / 100;
      const precio = Math.round((sub + aux) * 100) / 100, horas = comp.filter((x) => x.t === 'mo').reduce((a, x) => a + x.r, 0);
      return P(101 + k, codigo, descripcion, ud, precio, Math.round(sum('mat') * 10000 / precio) / 100, Math.round(horas / 8 * 1000) / 1000, familia,
        { fuente: 'libro', anio: 2026, fuente_ref: 'Precios de la construcción (ejemplo) · 2026', capitulo, precio_mo: sum('mo'), precio_mat: sum('mat'), precio_maq: sum('maq'), precio_aux: aux, horas_mo: horas, descompuesto: comp });
    }),
    P(201, '1.1.1', 'REPARACIÓN DE VIGUETAS', 'Ml', 85, 30, 0.3, 'ACTUACIÓN EN VIGUETAS', { fuente: 'proyecto', fuente_ref: 'R4-26084', cliente_id: 5, ejemplo: false, descripcion_larga: 'Saneado del hormigón, pasivado de armaduras y reconstrucción con mortero R4. Incluye protección final con pintura anticarbonatación.' }),
    P(202, '1.1.2', 'REFUERZO DE VIGUETAS CON MECANOVIGA', 'Ml', 120, 55, 0.35, 'ACTUACIÓN EN VIGUETAS', { fuente: 'proyecto', fuente_ref: 'R4-26084', cliente_id: 5, ejemplo: false }),
    P(203, '1.1.3', 'PINTURA DE TECHO', 'M²', 9.5, 40, 0.06, 'ACTUACIÓN EN VIGUETAS', { fuente: 'proyecto', fuente_ref: 'R4-26084', cliente_id: 5, ejemplo: false })
  ];
  const L = (codigo, descripcion, unidad, cantidad, precio, x) => Object.assign({ codigo, descripcion, unidad, cantidad, precio, material_pct: 35, jornadas_ud: 0.3, descripcion_larga: '', mediciones: [] }, x || {});
  DEMO.presupuestos = [
    { id: 3, codigo: 'R4-26085', titulo: 'Mecanovigas y viga castellana', cliente_id: 4, ubicacion: 'Palma', ajuste_pct: 20, gg_pct: 0, bi_pct: 0, iva_pct: 21, validez_dias: 30, estado: 'borrador', obra_id: null, origen: 'atlas',
      fecha: addDias(hoy, -1), cabecera: 'PRESUPUESTO', autor: '', notas: 'Acceso complicado: +20 %. Dictado por WhatsApp a ATLAS.', condiciones: '', created_at: addDias(hoy, -1), updated_at: addDias(hoy, -1),
      capitulos: [{ numero: '1', titulo: 'REFUERZO DE FORJADO', memoria: '', faltas: '', lineas: [
        L('1.1', 'Mecanoviga · refuerzo de vigueta', 'ml', 9.6, 95, { partida_id: 1, material_pct: 55, jornadas_ud: 0.35, mediciones: [{ t: '3 viguetas', n: 3, l: 3.2, p: 9.6 }] }),
        L('1.2', 'Reparación de viga castellana', 'ml', 8, 140, { partida_id: 3, jornadas_ud: 0.6 }),
        L('1.3', 'Apuntalamiento provisional de forjado', 'm²', 60, 12, { partida_id: 2, material_pct: 25, jornadas_ud: 0.06 })] }] },
    { id: 1, codigo: 'R4-26084', titulo: 'Reparación de forjado de garaje', cliente_id: 5, ubicacion: "C/ Neptú 12, s'Arenal", ajuste_pct: 0, gg_pct: 9, bi_pct: 15, iva_pct: 21, validez_dias: 30, estado: 'enviado', obra_id: null, origen: 'xls',
      fecha: addDias(hoy, -3), cabecera: 'MEDICIONES Y PRESUPUESTO PARA REPARACIÓN DE FORJADO', autor: 'Arq. técnica Elena Prats (ejemplo)', notas: 'Mediciones del aparejador importadas desde Excel.', condiciones: '', created_at: addDias(hoy, -3), updated_at: addDias(hoy, -2),
      capitulos: [
        { numero: '1', titulo: 'REPARACIÓN DE FORJADO DE GARAJE', memoria: 'El forjado presenta corrosión de armaduras en viguetas y vigas planas.\nSe repararán las zonas dañadas y se reforzarán las viguetas que lo necesiten.', faltas: 'Residuos\nAndamios', lineas: [] },
        { numero: '1.1', titulo: 'ACTUACIÓN EN VIGUETAS', memoria: '', faltas: '', lineas: [
          L('1.1.1', 'REPARACIÓN DE VIGUETAS', 'Ml', 22.22, 85, { partida_id: 201, descripcion_larga: 'Saneado del hormigón, pasivado de armaduras y reconstrucción con mortero R4.\nIncluye protección final con pintura anticarbonatación.',
            mediciones: [{ t: '1ª crujía', n: 2, l: 3.5, p: 7 }, { n: 1, l: 4.2, p: 4.2 }, { t: '2ª crujía', n: 3, l: 3, p: 9 }, { t: 'Previsión de incremento al sanear: 10%', n: 0.1, l: 20.2, p: 2.02, pct: 10 }] }),
          L('1.1.2', 'REFUERZO DE VIGUETAS CON MECANOVIGA', 'Ml', 6.666, 120, { partida_id: 202, material_pct: 55, jornadas_ud: 0.35, mediciones: [{ t: 'Viguetas que necesitan refuerzo: 30%', n: 0.3, l: 22.22, p: 6.666, pct: 30 }] }),
          L('1.1.3', 'PINTURA DE TECHO', 'M²', 100, 9.5, { partida_id: 203, material_pct: 40, jornadas_ud: 0.06, mediciones: [{ n: 1, l: 12.5, a: 8, p: 100 }] })] },
        { numero: '2', titulo: 'MEDIOS AUXILIARES Y REDUCCIONES', memoria: '', faltas: '', lineas: [
          L('2.1', 'ALQUILER DE PUNTALES', 'mes', 2, 150, { material_pct: 80, jornadas_ud: 0.5, mediciones: [{ n: 2, p: 2 }] }),
          L('2.2', 'REDUCCIÓN EN ALIVIADERO', 'Ud', -1, 30, { mediciones: [{ n: -1, p: -1 }] }),
          L('2.3', 'Reparación de vigueta de hormigón con saneado, pasivado y mortero', 'm', 6, 0, { partida_id: 102, libro: 'XRH020', mediciones: [{ t: 'Viguetas sueltas en rampa', n: 3, l: 2, p: 6 }] })] }] },
    { id: 2, codigo: '38', titulo: 'Refuerzo de pilar para reforma de local', cliente_id: 4, ubicacion: 'Palma', ajuste_pct: 0, gg_pct: 0, bi_pct: 0, iva_pct: 21, validez_dias: 30, estado: 'aceptado', obra_id: 3, origen: 'plataforma',
      fecha: addDias(hoy, -9), cabecera: 'PRESUPUESTO', autor: '', notas: '', condiciones: '', created_at: addDias(hoy, -9), updated_at: addDias(hoy, -4),
      capitulos: [{ numero: '1', titulo: 'REFUERZO DE PILARES', memoria: '', faltas: '', lineas: [
        L('1.1', 'Encamisado de pilar', 'ud', 4, 1450, { partida_id: 5, material_pct: 40, jornadas_ud: 3 }),
        L('1.2', 'Reparación de hormigón armado', 'm²', 187, 85, { partida_id: 4, material_pct: 30, jornadas_ud: 0 })] }] }
  ];
  DEMO.presupuestos.forEach((pr) => (pr.capitulos || []).forEach((c) => c.lineas.forEach((l) => { const b = l.libro && DEMO.partidas_otras.find((x) => x.codigo === l.libro); if (!b) return;
    Object.assign(l, { precio: b.precio, material_pct: b.material_pct, jornadas_ud: b.jornadas_ud, descripcion_larga: 'Saneado, pasivado de armaduras y reconstrucción con mortero (ejemplo).',
      desglose: { precio: b.precio, mo: b.precio_mo, mat: b.precio_mat, maq: b.precio_maq, aux: b.precio_aux, horas: b.horas_mo, codigo: b.codigo, fuente: 'Libro 2026 · ' + b.fuente_ref, comp: b.descompuesto } }); delete l.libro; })));
  DEMO.usuarios = (DEMO.usuarios || []).concat([
    { email: 'presidencia.neptuno@correo.example', nombre: 'Joan Mas (CP Edificio Neptuno)', rol: 'pendiente', estado: 'pendiente', solicitud: 'cliente', cliente_sugerido: 5, accesos: 0, created_at: addDias(hoy, 0) },
    { email: 'secretaria@r4.example', nombre: 'Secretaría R4', rol: 'administracion', estado: 'activo', solicitud: 'equipo', aprobado_por: 'direccion@r4.example', accesos: 31, ultimo_acceso: addDias(hoy, 0), created_at: addDias(hoy, -8) }
  ]);
})();
const lineasDe = (p) => (p.capitulos || []).flatMap((c) => c.lineas || []).concat(p.lineas || []);
const r2 = (x) => { const v = Math.round(Number((Math.abs(x) * 100).toFixed(6))) / 100; return x < 0 ? -v : v; };   // como round() de Postgres (mitad hacia fuera)
function totalesPres(p) {
  const l = lineasDe(p);
  const pem = r2(l.reduce((a, x) => a + r2(num(x.cantidad) * num(x.precio)), 0));
  const obra = r2(pem * (1 + num(p.ajuste_pct) / 100)), gg = r2(obra * num(p.gg_pct) / 100), bi = r2(obra * num(p.bi_pct) / 100);
  const base = r2(obra + gg + bi), iva = r2(base * num(p.iva_pct ?? 21) / 100);
  return { pem, subtotal: pem, ajuste: r2(obra - pem), gg, bi, base, total: base, iva, total_con_iva: r2(base + iva),
    material: r2(l.reduce((a, x) => a + num(x.cantidad) * num(x.precio) * num(x.material_pct) / 100, 0) * (1 + num(p.ajuste_pct) / 100)),
    jornadas: Math.round(l.reduce((a, x) => a + num(x.cantidad) * num(x.jornadas_ud), 0) * 10) / 10,
    sin_precio: l.filter((x) => !num(x.precio) && num(x.cantidad)).length, partidas: l.length };
}
function serieSiguiente(d) {
  const yy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(2, 4), re = new RegExp('^R4-' + yy + '(\\d{3,4})$');
  const n = Math.max(0, ...(d.presupuestos || []).map((p) => Number((String(p.codigo).match(re) || [])[1] || 0)), Number((String((d.config || {}).presupuesto_ultimo || '').match(re) || [])[1] || 0));
  return 'R4-' + yy + String(n + 1).padStart(3, '0');
}
const costeJornada = (o, cat) => { const c = DEMO.config; return o && o.coste_mensual ? num(o.coste_mensual) / num(c.dias_nomina || 21) : num(cat === 'peon' ? c.coste_jornada_peon : c.coste_jornada_oficial); };
function recalcDemo() {
  const d = DEMO, hoy = hoyISO();
  d.operarios.forEach((o) => { o.coste_jornada = Math.round(costeJornada(o, o.categoria) * 100) / 100; });
  d.obras.forEach((o) => {
    const vig = {}; (o.lineas || []).forEach((l) => { if (!vig[l.linea] || vig[l.linea].version < l.version) vig[l.linea] = l; });
    const lv = Object.values(vig).sort((a, b) => a.linea - b.linea); o.lineas = lv;
    o.importe = lv.reduce((a, l) => a + num(l.importe), 0); o.jornadas_presupuesto = lv.reduce((a, l) => a + num(l.jornadas), 0); o.material_presupuesto = lv.reduce((a, l) => a + num(l.material), 0);
    const ps = d.partes.filter((p) => p.obra_id === o.id);
    o.jornadas_registradas = ps.reduce((a, p) => a + num(p.jornadas), 0);
    o.ultimo_parte = ps.map((p) => p.fecha).sort().pop() || null;
    o.coste_mo = Math.round(ps.reduce((a, p) => a + num(p.jornadas) * costeJornada(d.operarios.find((x) => x.id === p.operario_id), p.categoria), 0) * 100) / 100;
    const cs = d.costes.filter((c) => c.tipo === 'directo' && c.obra_id === o.id);
    o.coste_material = cs.filter((c) => c.categoria === 'material').reduce((a, c) => a + num(c.importe), 0);
    o.coste_gasolina = cs.filter((c) => c.categoria === 'gasolina').reduce((a, c) => a + num(c.importe), 0);
    // subcontrata (v1.9): cuesta lo pactado o, si ya ha facturado más, lo facturado
    o.ejecucion = o.ejecucion || 'propia'; o.subcontrata_material = !!o.subcontrata_material;
    o.subcontrata_facturado = cs.filter((c) => c.categoria === 'subcontrata').reduce((a, c) => a + num(c.importe), 0);
    o.coste_subcontrata = (o.ejecucion || 'propia') === 'propia' ? o.subcontrata_facturado : Math.max(num(o.subcontrata_importe), o.subcontrata_facturado);
    o.coste_directo = Math.round((o.coste_mo + o.coste_subcontrata + cs.filter((c) => c.categoria !== 'subcontrata').reduce((a, c) => a + num(c.importe), 0)) * 100) / 100;
    o.margen_directo = o.importe > 0 ? Math.round((o.importe - o.coste_directo) * 1000 / o.importe) / 10 : null;
    const cuadrilla = Math.max(1, num(o.oficiales) + num(o.peones));
    o.avance = o.avance_manual != null && o.avance_manual !== '' ? num(o.avance_manual)
      : o.ejecucion === 'subcontrata' ? (num(o.subcontrata_importe) > 0 ? Math.min(100, Math.round(o.subcontrata_facturado * 1000 / num(o.subcontrata_importe)) / 10) : 0)
      : o.jornadas_presupuesto > 0 ? Math.round(o.jornadas_registradas * 1000 / o.jornadas_presupuesto) / 10 : 0;
    // paradas: los laborables parados (los ya reanudados + la parada en marcha) corren el fin calculado
    o._parada = num(o._parada); o.dias_parada = o._parada + (o.estado === 'parada' && o.parada_desde ? diasLab(o.parada_desde, hoy) : 0);
    o.dias_previstos = Math.ceil(o.jornadas_presupuesto / cuadrilla) + o.dias_parada;
    o.fecha_fin_calculada = laborables(o.fecha_inicio, o.dias_previstos);
    o.fecha_fin = o.fecha_fin_manual || o.fecha_fin_calculada;
    const lim = { diario: 1, quincenal: 14 }[o.periodo_control] || 7;
    o.control_pendiente = o.estado === 'en_curso' && o.ejecucion !== 'subcontrata' && (!o.ultimo_parte || o.ultimo_parte < addDias(hoy, -lim));
    o.tareas_pendientes = (d.tareas || []).filter((t) => t.obra_id === o.id && t.estado === 'pendiente').length;
    o.certificado = (o.certificaciones || []).filter((c) => ['conforme', 'facturada'].includes(c.estado)).reduce((a, c) => a + num(c.importe), 0);
    const c = (R.clientesDe(d).find((x) => String(x.id) === String(o.cliente_id)) || {}); o.cliente_nombre = c.nombre; o.cliente_empresa = c.empresa;
  });
  const ciMes = d.costes.filter((c) => c.tipo === 'indirecto').reduce((a, c) => a + (c.periodicidad === 'mensual' ? num(c.importe) : c.periodicidad === 'anual' ? num(c.importe) / 12 : 0), 0)
    + d.costes.filter((c) => c.tipo === 'indirecto' && c.periodicidad === 'puntual').reduce((a, c) => a + num(c.importe), 0) / 12;
  const cd = d.costes.filter((c) => c.tipo === 'directo').reduce((a, c) => a + num(c.importe), 0) + d.obras.reduce((a, o) => a + num(o.coste_mo), 0);
  const ve = num(d.config.ventas_anuales_ref) || d.obras.reduce((a, o) => a + num(o.certificado), 0);
  d.kpis_costes = { ci_mensual: Math.round(ciMes * 100) / 100, ci_anual: Math.round(ciMes * 1200) / 100, cd_12m: cd, ventas_12m: ve,
    pct_ci: ve > 0 ? Math.round(ciMes * 12 * 1000 / ve) / 10 : null, ratio_ci_cd: cd > 0 ? Math.round(ciMes * 12 * 100 / cd) / 100 : null,
    objetivo_beneficio: num(d.config.objetivo_beneficio || 20), umbral_ci: num(d.config.umbral_ci || 15), ventas_fuente: num(d.config.ventas_anuales_ref) ? 'referencia' : 'certificado_12m' };
  d.presupuestos.forEach((p) => { p.totales = totalesPres(p); p.capitulos_n = (p.capitulos || []).length; p.cliente_nombre = (R.clientesDe(d).find((x) => String(x.id) === String(p.cliente_id)) || {}).nombre; });
  d.serie_siguiente = serieSiguiente(d);
  const fu = new Map(); [...d.partidas, ...(d.partidas_otras || [])].forEach((x) => { const k = [x.fuente, x.anio || '', x.fuente_ref || '', x.cliente_id || ''].join('|');
    const f = fu.get(k) || { fuente: x.fuente, anio: x.anio || null, fuente_ref: x.fuente_ref || null, cliente_id: x.cliente_id || null, cliente_nombre: (R.clientesDe(d).find((c) => String(c.id) === String(x.cliente_id)) || {}).nombre || null, partidas: 0, activas: 0, sin_precio: 0 };
    f.partidas++; if (x.activo !== false) f.activas++; if (x.precio == null) f.sin_precio++; fu.set(k, f); });
  d.partidas_fuentes = [...fu.values()];
  const pc = new Map(); (d.partidas_otras || []).filter((x) => x.fuente === 'libro' && x.activo !== false && x.capitulo).forEach((x) => {
    const k = x.anio + '|' + x.capitulo + '|' + x.familia; const v = pc.get(k) || { anio: x.anio, capitulo: x.capitulo, familia: x.familia, partidas: 0, orden: x.id }; v.partidas++; pc.set(k, v); });
  d.partidas_capitulos = [...pc.values()].sort((a, b) => b.anio - a.anio || a.orden - b.orden);
  d.permisos = Object.fromEntries(Object.keys(MATRIZ).map((k) => [k, (MATRIZ[k] || []).includes(rolActual())]));
}
let nid = 1000;
recalcDemo();
R.G = { perm, num, n1, pc, numES, cantidad, opts, clienteOpts, obraOpts, segs, hoyISO, addDias, fmtD, fmtDc, obraDe, EST_PRES, EST_OBRA, totalesPres, lineasDe, serieSiguiente, recalcDemo, vacio, ui, cuad,
  laborables, diasLab, difDias, ejecPill, planPill, pendInicio, iso, aBase64, ir: (h) => (location.hash === h ? render() : (location.hash = h)), nid: () => nid++ };
R.demoHooks.push((p, d) => {
  const quien = rolNom(rolActual());
  const ok = (r) => { recalcDemo(); return r || {}; };
  switch (p.op) {
    case 'operario_set': if (p.id) Object.assign(d.operarios.find((o) => o.id === Number(p.id)) || {}, { nombre: p.nombre || undefined, categoria: p.categoria, coste_mensual: p.coste_mensual === '' ? null : Number(p.coste_mensual) });
      else d.operarios.push({ id: nid++, nombre: p.nombre, categoria: p.categoria || 'oficial', coste_mensual: p.coste_mensual ? Number(p.coste_mensual) : null, activo: true }); return ok();
    case 'obra_set': if (p.id) { const o = d.obras.find((x) => x.id === Number(p.id));
        if (p.estado && p.estado !== o.estado) { if (p.estado === 'parada') { o.parada_desde = hoyISO(); o._previo = o.estado; } else if (o.estado === 'parada') { o._parada = num(o._parada) + diasLab(o.parada_desde, hoyISO()); o.parada_desde = null; o.parada_motivo = null; o._previo = null; } }
        Object.assign(o, Object.fromEntries(Object.entries(p).filter(([k]) => !['op', 'id', 'importe', 'jornadas', 'material'].includes(k)))); o.oficiales = num(o.oficiales); o.peones = num(o.peones);
        ['fecha_fin_manual', 'avance_manual', 'subcontrata_importe'].forEach((k) => { if (o[k] === '') o[k] = null; else if (k !== 'fecha_fin_manual' && o[k] != null) o[k] = num(numES(o[k])); });
        if (o.ejecucion === 'propia') Object.assign(o, { subcontrata: '', subcontrata_importe: null, subcontrata_material: false });   // como en la BD: no queda lo pactado con la subcontrata
        if (o.fecha_fin_manual && o.fecha_inicio && o.fecha_fin_manual < o.fecha_inicio) { o.fecha_fin_manual = null; recalcDemo(); return { ok: false, error: 'la fecha de fin no puede ser anterior al inicio' }; } }
      else d.obras.push({ id: nid++, codigo: p.codigo, titulo: p.titulo, cliente_id: p.cliente_id ? Number(p.cliente_id) : null, ubicacion: p.ubicacion, estado: p.estado || 'planificada', fecha_inicio: p.fecha_inicio || null, oficiales: num(p.oficiales ?? 2), peones: num(p.peones ?? 1), periodo_control: p.periodo_control || 'semanal', presupuesto_url: p.presupuesto_url || '', notas: p.notas || '', certificaciones: [],
        ejecucion: p.ejecucion || 'propia', subcontrata: p.subcontrata || '', subcontrata_importe: p.subcontrata_importe ? num(numES(p.subcontrata_importe)) : null, subcontrata_material: !!p.subcontrata_material, fecha_fin_manual: p.fecha_fin_manual || null, lineas: [{ linea: 0, version: 0, importe: num(p.importe), jornadas: num(p.jornadas), material: num(p.material), motivo: 'Presupuesto original' }] });
      return ok();
    case 'obra_parar': { const o = d.obras.find((x) => x.id === Number(p.id)); if (!o || !['en_curso', 'planificada'].includes(o.estado)) return { ok: false, error: 'solo se para una obra en curso o pendiente de inicio' };
      if (p.fecha && p.fecha < [o.fecha_inicio || hoyISO(), String(o.created_at || hoyISO()).slice(0, 10)].sort()[0]) return { ok: false, error: 'la parada no puede ser anterior al inicio de la obra' };
      Object.assign(o, { _previo: o.estado, estado: 'parada', parada_desde: p.fecha || hoyISO(), parada_motivo: p.motivo || null }); return ok(); }
    case 'obra_reanudar': { const o = d.obras.find((x) => x.id === Number(p.id)); if (!o || o.estado !== 'parada') return { ok: false, error: 'la obra no está parada' };
      const n = diasLab(o.parada_desde, hoyISO()); o._parada = num(o._parada) + n; o.parada_desde = null; o.parada_motivo = null;
      o.estado = ['en_curso', 'planificada'].includes(o._previo) ? o._previo : d.partes.some((x) => x.obra_id === o.id) || (o.fecha_inicio && o.fecha_inicio <= hoyISO()) ? 'en_curso' : 'planificada'; o._previo = null; return ok({ dias: n, estado: o.estado }); }
    case 'obra_version': { const o = d.obras.find((x) => x.id === Number(p.obra_id)); const lin = p.linea === 'nueva' ? Math.max(0, ...o.lineas.map((l) => l.linea)) + 1 : Number(p.linea || 0);
      const prev = o.lineas.find((l) => l.linea === lin); o.lineas = o.lineas.filter((l) => l.linea !== lin); o.lineas.push({ linea: lin, version: prev ? prev.version + 1 : 0, importe: num(p.importe), jornadas: num(p.jornadas), material: num(p.material), motivo: p.motivo }); return ok({ linea: lin }); }
    case 'parte_set': d.partes = d.partes.filter((x) => !(x.obra_id === Number(p.obra_id) && x.fecha === p.fecha));
      (p.operarios || []).forEach((x) => { const op = d.operarios.find((o) => o.id === Number(x.id)); d.partes.push({ id: nid++, obra_id: Number(p.obra_id), fecha: p.fecha, operario_id: Number(x.id), categoria: x.categoria || op.categoria, jornadas: num(x.jornadas || 1) }); });
      { const o = d.obras.find((x) => x.id === Number(p.obra_id)); if (o.estado === 'planificada' && (p.operarios || []).length) { o.estado = 'en_curso'; o.fecha_inicio = o.fecha_inicio || p.fecha; } } return ok({ operarios: (p.operarios || []).length });
    case 'coste_add': (p.costes || [p]).forEach((c) => d.costes.unshift({ id: nid++, tipo: c.tipo, categoria: c.categoria || 'otros', obra_id: c.obra_id ? Number(c.obra_id) : null, concepto: c.concepto, proveedor: c.proveedor, importe: num(c.importe), fecha: c.fecha || hoyISO(), periodicidad: c.periodicidad || 'puntual', origen: c.origen || 'manual', created_by: quien })); return ok({ insertados: (p.costes || [p]).length });
    case 'coste_del': d.costes = d.costes.filter((c) => c.id !== Number(p.id)); return ok();
    case 'articulo_set': if (p.id) Object.assign(d.articulos.find((a) => a.id === Number(p.id)), { nombre: p.nombre, unidad: p.unidad, coste_unitario: num(p.coste_unitario), minimo: num(p.minimo) });
      else d.articulos.push({ id: nid++, nombre: p.nombre, unidad: p.unidad || 'ud', stock: 0, coste_unitario: num(p.coste_unitario), minimo: num(p.minimo) }); return ok();
    case 'movimiento_add': { const a = d.articulos.find((x) => x.id === Number(p.articulo_id)); const cu = p.coste_unitario ? num(p.coste_unitario) : a.coste_unitario;
      a.stock += (p.tipo === 'entrada' ? 1 : -1) * num(p.cantidad); if (p.tipo === 'entrada' && p.coste_unitario) a.coste_unitario = cu;
      d.movimientos.unshift({ id: nid++, articulo_id: a.id, articulo: a.nombre, unidad: a.unidad, tipo: p.tipo, cantidad: num(p.cantidad), obra_id: p.obra_id ? Number(p.obra_id) : null, coste_unitario: cu, fecha: p.fecha || hoyISO(), origen: p.origen || 'manual', nota: p.nota, created_by: quien });
      if (p.tipo === 'salida') d.costes.unshift({ id: nid++, tipo: 'directo', categoria: 'material', obra_id: Number(p.obra_id), concepto: 'Almacén: ' + p.cantidad + ' ' + a.unidad + ' de ' + a.nombre, importe: Math.round(num(p.cantidad) * cu * 100) / 100, fecha: p.fecha || hoyISO(), origen: 'almacen', periodicidad: 'puntual' });
      return ok({ stock: a.stock, aviso: a.stock < 0 ? 'stock negativo: falta registrar una entrada' : null }); }
    case 'cert_set': { const o = d.obras.find((x) => x.id === Number(p.obra_id)); o.certificaciones.push({ id: nid++, numero: o.certificaciones.length + 1, tipo: p.tipo || 'parcial', fecha: p.fecha || hoyISO(), importe: num(p.importe), estado: 'borrador', notas: p.notas }); return ok(); }
    case 'cert_estado': case 'cert_conforme': { for (const o of d.obras) { const c = o.certificaciones.find((x) => x.id === Number(p.id)); if (c) { c.estado = p.estado || 'conforme'; if (c.estado === 'conforme') c.conforme_por = p.op === 'cert_conforme' ? 'Cliente (portal)' : 'Dirección'; if (c.tipo === 'final' && c.estado === 'conforme') o.estado = 'terminada'; if (c.tipo === 'final' && c.estado === 'facturada') o.estado = 'facturada'; } } return ok(); }
    case 'presupuesto_estado': { const x = d.presupuestos.find((y) => y.id === Number(p.id)), antes = x.estado; x.estado = p.estado;
      const op = x.oportunidad_id && !x.ampliacion_de ? (d.oportunidades || []).find((y) => y.id === Number(x.oportunidad_id)) : null;
      if (op) { if (p.estado === 'rechazado') Object.assign(op, { etapa: 'perdido', motivo_perdida: 'Presupuesto ' + x.codigo + ' no aceptado' }); else if (p.estado === 'aceptado') { op.etapa = 'aceptado'; op.importe = totalesPres(x).total; } else Object.assign(op, { etapa: 'presupuesto', motivo_perdida: null }); }
      if (p.estado === 'aceptado' && x.ampliacion_de) { const orig = d.presupuestos.find((y) => y.id === Number(x.ampliacion_de)), o = orig && d.obras.find((y) => y.id === orig.obra_id); if (!o) { x.estado = 'enviado'; return { ok: false, error: 'el presupuesto original no tiene obra abierta' }; }
        if (!totalesPres(x).total) { x.estado = antes; return { ok: false, error: 'la ampliación no tiene importe: añade sus partidas con precio antes de aceptarla' }; }
        const t = totalesPres(x), lin = Math.max(0, ...o.lineas.map((l) => l.linea)) + 1; o.lineas.push({ linea: lin, version: 0, importe: t.total, jornadas: t.jornadas, material: t.material, motivo: 'Ampliación ' + x.codigo + ' · ' + x.titulo }); x.obra_id = o.id; return ok({ obra_id: o.id, ampliacion: true, linea: lin }); }
      if (p.estado === 'aceptado') { const t = totalesPres(x); const id = nid++; x.obra_id = id; if (op) op.obra_id = id; d.obras.push({ id, codigo: x.codigo, titulo: x.titulo, cliente_id: x.cliente_id, ubicacion: x.ubicacion, estado: 'planificada', fecha_inicio: p.fecha_inicio || null, oficiales: 2, peones: 1, periodo_control: 'semanal', presupuesto_url: '', notas: '', certificaciones: [], lineas: [{ linea: 0, version: 0, importe: t.total, jornadas: t.jornadas, material: t.material, motivo: 'Presupuesto ' + x.codigo + ' aceptado' }] }); x.obra_id = id; }
      return ok({ obra_id: x.obra_id }); }
    default: return undefined;
  }
});

/* ---------- textos de ayuda (i) ---------- */
Object.assign(INFO, {
  'mi-jornada': 'Lo que te toca hoy según tu rol: partes de personal, control semanal de obras, facturas de material, almacén, certificaciones y presupuestos pendientes.',
  presupuestos: 'Presupuestos con la serie R4-AANNN (cambia de año automáticamente), por capítulos, partidas y mediciones como el Excel de R4. Partidas de tres fuentes: base R4 (50-60 propias), libro de precios de la construcción (una edición por año) y partidas del arquitecto, aparejador o ingeniero de cada cliente (importando su Excel o BC3). Documento con el formato y logo de R4 listo para imprimir o PDF. Al aceptarlo, Dirección lo «cuelga» en Obras con su código. ATLAS podrá prepararlos por WhatsApp (texto, audio o foto del checklist).',
  obras: 'Ficha de cada obra con su código, presupuesto adjunto, cuadrilla (oficiales y peones) y fecha de inicio. El avance es la mano de obra registrada en los partes frente a la del presupuesto; la fecha de fin se calcula sola. Modificaciones (mod) y extensiones (ext): manda el último mod.',
  planning: 'Planning de cuadrillas: a la izquierda cada obra (código), arriba las fechas. Las barras salen de Obras (inicio + fin calculado) y se recalculan con cada modificación. Sirve para saber cuándo queda libre cada cuadrilla.',
  costes: 'Costes directos (mano de obra con nómina y Seguridad Social, material y gasolina) e indirectos (estructura, oficina, seguros, prevención). Beneficio real = margen sobre coste directo − % de coste indirecto. Ingesta: formulario, pegar desde Excel o leer PDF/foto con IA.',
  almacen: 'Material del almacén: entradas y salidas a obra. Cada salida se apunta como coste de material de su obra, aunque no haya factura.',
  facturacion: 'Certificaciones parciales y finales: borrador → enviada al cliente → conforme (el cliente la confirma en su portal o Dirección la marca) → facturada. Debajo, el modo de facturación VERI*FACTU (fase 1).',
  equipo: 'Accesos con Google (Dirección aprueba y asigna rol), personal de obra con su coste por jornada y clientes con acceso a su portal.'
});

/* ---------- 01 Mi jornada ---------- */
views['mi-jornada'] = () => {
  const A = R.A, tabs = [['hoy', 'Hoy'], A && perm('ver_agenda') ? ['agenda', 'Agenda'] : null, A && perm('ver_obras') && rolActual() !== 'colaborador' ? ['tareas', 'Tareas de obra'] : null].filter(Boolean);
  if (!tabs.some((t) => t[0] === ui.jTab)) ui.jTab = 'hoy';
  const barra = tabs.length > 1 ? `<div class="seg-wrap">${segs('j-tab', ui.jTab, tabs)}</div>` : '';
  return `${liveBanner()}${barra}${ui.jTab === 'agenda' ? A.vistaAgenda() : ui.jTab === 'tareas' ? A.vistaTareas() : jornadaHoy()}`;
};
function jornadaHoy() {
  const d = D(), obras = d.obras || [], hoy = hoyISO(), rol = rolActual(), A = R.A;
  const enCurso = obras.filter((o) => o.estado === 'en_curso');
  const conParteHoy = new Set((d.partes || []).filter((p) => String(p.fecha).slice(0, 10) === hoy).map((p) => p.obra_id));
  const t = [];
  if (perm('partes')) enCurso.filter((o) => !conParteHoy.has(o.id)).forEach((o) => t.push(['', `Parte de personal de hoy · obra ${o.codigo}`, o.titulo, `data-go-obra="${o.id}" data-obra-tab-go="parte"`, 'Poner parte']));
  obras.filter((o) => o.control_pendiente).forEach((o) => t.push(['warn', `Control ${o.periodo_control} pendiente · obra ${o.codigo}`, 'Último parte: ' + (o.ultimo_parte ? fmtD(o.ultimo_parte) : 'ninguno'), `data-go-obra="${o.id}" data-obra-tab-go="parte"`, 'Poner al día']));
  if (perm('certificar')) obras.forEach((o) => (o.certificaciones || []).filter((c) => c.estado === 'borrador').forEach((c) => t.push(['', `Enviar al cliente la certificación ${c.tipo} nº ${c.numero} · obra ${o.codigo}`, eur.format(c.importe), `data-go-obra="${o.id}" data-obra-tab-go="cert"`, 'Revisar'])));
  if (perm('facturar')) obras.forEach((o) => (o.certificaciones || []).filter((c) => c.estado === 'conforme').forEach((c) => t.push(['ok', `Facturar certificación ${c.tipo} nº ${c.numero} · obra ${o.codigo}`, eur.format(c.importe) + ' · ' + (c.conforme_por || 'conforme'), 'data-go="#facturacion"', 'Facturar'])));
  if (perm('almacen')) (d.articulos || []).filter((a) => num(a.stock) < num(a.minimo)).forEach((a) => t.push([num(a.stock) < 0 ? 'crit' : 'warn', `Reponer: ${a.nombre}`, `Stock ${n1(a.stock)} ${a.unidad} · mínimo ${n1(a.minimo)}`, 'data-go="#almacen"', 'Almacén']));
  if (perm('presupuestos')) (d.presupuestos || []).filter((p) => p.estado === 'borrador').forEach((p) => t.push(['', `Terminar presupuesto ${p.codigo}`, p.titulo, `data-go-pres="${p.id}"`, 'Abrir']));
  if (perm('precios')) { const n = (d.partidas || []).filter((x) => x.precio == null).length; if (n) t.push(['warn', `Fijar el precio de ${n} partida${n > 1 ? 's' : ''} de la base R4`, 'Sin precio no se puede presupuestar con ATLAS', 'data-go="#presupuestos" data-p-tab-go="base"', 'Base de partidas']); }
  if (perm('accesos')) (d.usuarios || []).filter((u) => u.estado === 'pendiente').forEach((u) => t.push(['warn', `Aprobar acceso de ${u.nombre || u.email}`, u.solicitud === 'cliente' ? 'Pide acceso como cliente' : 'Pide acceso como equipo', 'data-go="#equipo"', 'Revisar']));
  const u = live.user || {};
  const acciones = [
    perm('partes') && enCurso.length && [`data-go-obra="${enCurso[0].id}" data-obra-tab-go="parte"`, 'Parte de personal', 'Quién ha ido hoy a cada obra'],
    perm('costes_obra') && ['data-go="#costes" data-costes-tab-go="ingesta"', 'Factura de material', 'Formulario, Excel, PDF o foto'],
    perm('almacen') && ['data-go="#almacen"', 'Salida de almacén', 'Material a obra sin factura'],
    perm('presupuestos') && ['data-go-pres="nuevo"', 'Nuevo presupuesto', 'Serie R4 · base de partidas o mediciones del arquitecto'],
    A && perm('agenda') && ['data-ag-nueva', 'Nueva cita', 'Visita, reunión u obra en la agenda'],
    ['data-go="#planning"', 'Planning', 'Cuándo queda libre cada cuadrilla']
  ].filter(Boolean);
  // v1.9: obras aceptadas sin planificar, tareas de obra que vencen y visitas por agendar
  if (perm('obras')) obras.filter((o) => pendInicio(o) && !o.fecha_inicio).forEach((o) => t.unshift(['warn', `Planificar la obra ${o.codigo}`, o.titulo + ' · aceptada y sin día de inicio', 'data-go="#planning"', 'Planificar']));
  if (perm('tareas')) (d.tareas || []).filter((x) => x.estado === 'pendiente' && x.fecha_limite && String(x.fecha_limite).slice(0, 10) <= hoy).forEach((x) => { const o = obraDe(x.obra_id); t.push([String(x.fecha_limite).slice(0, 10) < hoy ? 'crit' : 'warn', x.texto, (o ? 'Obra ' + o.codigo + ' · ' : '') + (String(x.fecha_limite).slice(0, 10) < hoy ? 'vencía el ' + fmtD(x.fecha_limite) : 'para hoy'), 'data-j-tab="tareas"', 'Tareas']); });
  // v1.10 · avisos de los vehículos (aceite, filtros, ITV, seguro…): vencidos y próximos
  if (R.V && perm('ver_vehiculos')) R.V.avisos().forEach((x) => t.push([x.estado === 'vencido' ? 'crit' : 'warn', `${R.V.mat(x.v.matricula)} · ${x.nombre}`, R.V.nombre(x.v) + ' · ' + R.V.frase(x), `data-veh="${Number(x.v.id)}" data-veh-ir="avisos"`, 'Ver']));
  return `
  <section class="panel jornada-hola"><div class="body"><div><span class="small muted">${new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' })}</span>
    <h2>Hola${u.nombre ? ', ' + e2(String(u.nombre).split(' ')[0]) : ''}</h2><p class="muted" style="margin:0">${esc(rolNom(rol))} · ${t.length ? t.length + ' tarea' + (t.length > 1 ? 's' : '') + ' pendientes' : 'todo al día'}</p></div>
    <div class="jornada-acc">${acciones.map(([a, tt, s]) => `<button class="btn tile" type="button" ${a}><b>${esc(tt)}</b><span>${esc(s)}</span></button>`).join('')}</div></div></section>
  <div class="grid g-3-1">
    ${panel('Tareas de hoy', t.length ? `<ul class="tareas">${t.map(([l, tt, s, a, b]) => `<li class="${l}"><span class="st ${l === 'ok' ? 'done' : 'now'}"></span><span><b>${esc(tt)}</b><span class="muted small" style="display:block">${esc(s)}</span></span><button class="btn" type="button" ${a}>${esc(b)}</button></li>`).join('')}</ul>` : vacio('No hay nada pendiente. Buen trabajo.'), srcTag(isLive()))}
    <div class="col-apilada">${A && perm('ver_agenda') ? A.agendaHoyPanel(true) : ''}
    ${panel('Obras en curso', enCurso.length ? `<ul class="obras-mini">${enCurso.map((o) => `<li><button type="button" data-go-obra="${o.id}"><span class="codigo">${e2(o.codigo)}</span><span><b>${e2(o.titulo)}</b><span class="muted small" style="display:block">Fin previsto ${fmtD(o.fecha_fin)}${o.control_pendiente ? ' · control pendiente' : ''}</span>${R.prog(num(o.avance), num(o.avance) > 100 ? 'crit' : '')}</span></button></li>`).join('')}</ul>` : vacio('Sin obras en curso.'))}</div>
  </div>`;
}

/* ---------- 05 Obras ---------- */
function filaObra(o) {
  const e = EST_OBRA[o.estado] || [o.estado, ''];
  const sub = pendInicio(o) ? (o.fecha_inicio ? 'empieza ' + fmtDc(o.fecha_inicio) : 'sin planificar') : pc(o.avance);
  return `<button class="crm-row obra-row ${o.ejecucion && o.ejecucion !== 'propia' ? 'ej-' + e2(o.ejecucion) : ''}" type="button" role="option" aria-selected="${String(o.id) === String(ui.obraId)}" data-obra="${o.id}"><span class="codigo">${e2(o.codigo)}</span><span style="min-width:0"><span class="nm">${e2(o.titulo)}</span><span class="sb">${e2([o.cliente_nombre || o.cliente_empresa, o.ubicacion].filter(Boolean).join(' · ') || '—')}${o.ejecucion && o.ejecucion !== 'propia' ? ' · <b class="txt-sub">' + e2(o.ejecucion === 'mixta' ? 'R4 + ' : '') + e2(o.subcontrata || 'subcontrata') + '</b>' : ''}</span></span><span class="obra-st">${pill(e[0], e[1])}<span class="small muted">${esc(sub)}</span></span></button>`;
}
views.obras = () => {
  const d = D(), todas = d.obras || [];
  const lista = ui.obrasFiltro === 'pend' ? todas.filter(pendInicio) : ui.obrasFiltro === 'curso' ? todas.filter((o) => !['terminada', 'facturada'].includes(o.estado)) : todas;
  const nPend = todas.filter(pendInicio).length;
  if (!ui.nuevaObra && (!ui.obraId || !obraDe(ui.obraId))) ui.obraId = (lista[0] || todas[0] || {}).id || null;
  const o = obraDe(ui.obraId);
  return `${liveBanner()}
  <div class="crm-shell obras-shell">
    <section class="panel crm-list"><header><h2>Obras</h2><div class="meta">${perm('obras') ? '<button class="btn primary" type="button" data-obra-nueva>+ Nueva obra</button>' : ''}</div></header><div class="body flush">
      <div class="seg-wrap">${segs('obras-filtro', ui.obrasFiltro, [['curso', 'Activas'], ['pend', 'Pendientes de inicio' + (nPend ? ' · ' + nPend : '')], ['todas', 'Todas']])}</div>
      <div role="listbox" aria-label="Obras">${lista.length ? lista.map(filaObra).join('') : `<p class="muted" style="padding:16px">${perm('obras') ? 'Sin obras. Pulsa «+ Nueva obra» o acepta un presupuesto.' : 'Sin obras.'}</p>`}</div>
    </div></section>
    <div id="ficha-obra">${ui.nuevaObra ? formObra(null) : o ? fichaObra(o) : panel('Ficha de obra', vacio('Elige una obra.'))}</div>
  </div>`;
};
function fichaObra(o) {
  const e = EST_OBRA[o.estado] || [o.estado, ''], costes = 'margen_directo' in o, ci = pctCI();
  const real = costes && o.margen_directo != null && ci != null ? o.margen_directo - ci : null;
  const obj = num((D().kpis_costes || {}).objetivo_beneficio || 20);
  const tabs = [['parte', 'Parte diario'], ['pres', 'Presupuesto y ampliaciones'], ['costes', 'Costes'], ['cert', 'Certificaciones'], R.A ? ['tareas', 'Tareas' + (num(o.tareas_pendientes) ? ' · ' + num(o.tareas_pendientes) : '')] : null, ['datos', 'Datos']].filter(Boolean);
  const cuerpo = { parte: tabParte, pres: tabPres, costes: tabCostesObra, cert: tabCerts, tareas: () => R.A.tareasObra(o), datos: () => formObra(o) }[ui.obraTab] || tabParte;
  // v1.9: parar / reanudar (el planning la pinta en naranja y el fin calculado se va corriendo)
  const parando = ui.parar === o.id;
  const btnParar = !perm('obras') ? '' : o.estado === 'parada' ? `<button class="btn primary" type="button" data-obra-reanudar="${o.id}" ${live.busy ? 'disabled' : ''}>Reanudar obra</button>`
    : ['en_curso', 'planificada'].includes(o.estado) ? `<button class="btn" type="button" data-obra-parar="${o.id}" aria-expanded="${parando}">Parar obra</button>` : '';
  const finTxt = o.fecha_fin_manual ? `Fin por contrato${o.fecha_fin_calculada && o.jornadas_presupuesto > 0 ? ' · por jornadas saldría el ' + fmtDc(o.fecha_fin_calculada) : ''}`
    : `${o.dias_previstos || 0} días laborables · ${o.ejecucion === 'subcontrata' ? 'subcontrata' : cuad(o)}${num(o.dias_parada) ? ' · incluye ' + num(o.dias_parada) + ' de parada' : ''}`;
  return `<section class="panel"><div class="body obra-hero">
      <div class="obra-cab"><span class="codigo xl">${e2(o.codigo)}</span><div style="min-width:0"><h2>${e2(o.titulo)}</h2>
        <div class="muted">${e2(etiqueta(o))}${o.cliente_nombre ? ' · ' + e2(o.cliente_nombre) : ''}${o.ubicacion ? ' · ' + e2(o.ubicacion) : ''}</div>
        <div class="row" style="margin-top:8px">${pill(e[0], e[1])}${planPill(o)}${ejecPill(o)}${o.control_pendiente ? pill('Control ' + o.periodo_control + ' pendiente', 'warn') : ''}${o.presupuesto_url ? `<a class="btn" href="${e2(o.presupuesto_url)}" target="_blank" rel="noopener">Presupuesto (PDF)</a>` : ''}${btnParar}</div>
        ${o.estado === 'parada' ? `<p class="obra-parada">${pill('Parada', 'warn')} desde el ${esc(fmtD(o.parada_desde))}${o.parada_motivo ? ' · ' + e2(o.parada_motivo) : ''} · ${num(o.dias_parada)} día${num(o.dias_parada) === 1 ? '' : 's'} laborable${num(o.dias_parada) === 1 ? '' : 's'} sumados al plazo</p>` : ''}
        ${parando ? `<form id="parar-form" data-id="${o.id}" class="row parar-form"><input name="motivo" maxlength="300" placeholder="Motivo de la parada (falta material, licencia, lluvia, el cliente…)" aria-label="Motivo de la parada" autofocus><button class="btn danger" type="submit" ${live.busy ? 'disabled' : ''}>Parar la obra ${e2(o.codigo)}</button><button class="btn" type="button" data-obra-parar="${o.id}">Cancelar</button></form>` : ''}</div></div>
      <div class="kpis kpis-obra">
        <div class="kpi"><span class="l">Presupuesto vigente</span><span class="v">${eur.format(num(o.importe))}</span><span class="d">${n1(o.jornadas_presupuesto)} jornadas · material ${eur.format(num(o.material_presupuesto))}</span></div>
        <div class="kpi ${o.ejecucion === 'subcontrata' ? 'sub' : ''}"><span class="l">${o.avance_manual != null ? 'Avance (estimado)' : o.ejecucion === 'subcontrata' ? 'Avance (facturado por la subcontrata)' : 'Avance (mano de obra)'}</span><span class="v">${pc(o.avance)}</span><span class="d">${o.ejecucion === 'subcontrata' ? e2(o.subcontrata || 'Subcontrata') : n1(o.jornadas_registradas) + ' de ' + n1(o.jornadas_presupuesto) + ' jornadas'}</span></div>
        <div class="kpi ${o.fecha_fin_manual ? 'manual' : ''}"><span class="l">Inicio → fin ${o.fecha_fin_manual ? 'por contrato' : 'previsto'}</span><span class="v" style="font-size:20px">${fmtDc(o.fecha_inicio)} → ${o.fecha_inicio || o.fecha_fin_manual ? fmtDc(o.fecha_fin) : '—'}</span><span class="d">${esc(finTxt)}${perm('obras') ? ` · <button class="link" type="button" data-obra-tab="datos" data-foco="ob-fin">cambiar fechas</button>` : ''}</span></div>
        ${costes ? `<div class="kpi"><span class="l">Margen directo → beneficio real</span><span class="v">${pc(o.margen_directo)}</span><span class="d">Coste directo ${eur.format(num(o.coste_directo))}${real != null ? ' · real ' + pc(real) + (real < obj ? ' (objetivo ' + obj + ' %)' : '') : ''}</span></div>`
          : `<div class="kpi"><span class="l">Certificado</span><span class="v">${eur.format(num(o.certificado))}</span><span class="d">${(o.certificaciones || []).length} certificaciones</span></div>`}
      </div>
      <div class="seg-wrap">${segs('obra-tab', ui.obraTab, tabs)}</div>
    </div></section>
    ${cuerpo(o)}`;
}
function tabParte(o) {
  const d = D(), f = ui.parteFecha || hoyISO(), ops = (d.operarios || []).filter((x) => x.activo !== false);
  const delDia = (d.partes || []).filter((p) => p.obra_id === o.id && String(p.fecha).slice(0, 10) === f);
  const marcado = (id) => delDia.find((p) => p.operario_id === id);
  const grupos = ['oficial', 'peon', 'encargado'].map((c) => [c, ops.filter((x) => x.categoria === c)]).filter(([, l]) => l.length);
  const hist = {}; (d.partes || []).filter((p) => p.obra_id === o.id).forEach((p) => { const k = String(p.fecha).slice(0, 10); (hist[k] = hist[k] || []).push(p); });
  const dias = Object.keys(hist).sort().reverse().slice(0, 10);
  const form = perm('partes') ? `<form id="parte-form" data-obra="${o.id}" class="parte-form">
      <div class="row" style="gap:12px;align-items:end"><label class="small muted">Día<br><input type="date" name="fecha" value="${e2(f)}" max="${addDias(hoyISO(), 1)}" data-parte-fecha></label>
      <span class="muted small">Marca quién ha ido a la obra ${e2(o.codigo)} y si fue jornada completa o media.</span></div>
      ${ops.length ? grupos.map(([c, l]) => `<fieldset class="parte-grupo"><legend>${esc({ oficial: 'Oficiales', peon: 'Peones', encargado: 'Encargados' }[c])}</legend>${l.map((x) => { const m = marcado(x.id); return `<label class="parte-op ${m ? 'on' : ''}"><input type="checkbox" name="op" value="${x.id}" ${m ? 'checked' : ''}><span>${e2(x.nombre)}</span><select name="j-${x.id}" aria-label="Jornada de ${e2(x.nombre)}">${opts([['1', 'Jornada'], ['0.5', 'Media'], ['1.5', '+ extra']], m ? String(num(m.jornadas)) : '1')}</select></label>`; }).join('')}</fieldset>`).join('')
        : `<p class="muted">No hay personal de obra cargado. ${perm('personal') ? 'Añádelo en <a href="#equipo" data-eq-tab-go="personal">Equipo y clientes → Personal de obra</a>.' : 'Pídeselo a secretaría.'}</p>`}
      <div class="row" style="gap:10px"><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Guardar parte del ${esc(fmtD(f))}</button><span class="muted small">${delDia.length ? delDia.length + ' operarios ya apuntados ese día: se reemplaza.' : ''}</span></div>
    </form>` : vacio('Tu rol puede consultar los partes, no editarlos.');
  return `<div class="grid g-3-1">${panel('Parte de personal', form, o.control_pendiente ? pill('Control pendiente', 'warn') : srcTag(isLive()))}
    ${panel('Últimos partes', dias.length ? `<ul class="partes-hist">${dias.map((k) => `<li><b>${esc(fmtD(k))}</b><span>${hist[k].map((p) => { const x = opDe(p.operario_id) || {}; return e2(x.nombre || 'Operario') + ' <span class="muted">(' + esc((CATOP[p.categoria] || '').slice(0, 3).toLowerCase()) + (num(p.jornadas) !== 1 ? ' · ' + n1(p.jornadas) : '') + ')</span>'; }).join(', ')}</span></li>`).join('')}</ul>` : vacio('Todavía no hay partes.'), 'Últimas 6 semanas')}</div>`;
}
function tabPres(o) {
  const lineas = o.lineas || [];
  const form = perm('obras') ? `<form id="version-form" data-obra="${o.id}" class="form-grid">
      <label for="vf-linea">Qué cambia</label><select id="vf-linea" name="linea">${opts([...lineas.map((l) => [l.linea, l.linea === 0 ? `Presupuesto ${o.codigo} → mod ${l.version + 1}` : `Extensión ${l.linea} → mod ${l.version + 1}`]), ['nueva', `Nueva extensión (${o.codigo} ext ${Math.max(0, ...lineas.map((l) => l.linea)) + 1})`]], 0)}</select>
      <label for="vf-imp">Importe nuevo (€)</label><input id="vf-imp" name="importe" inputmode="decimal" required placeholder="45.000">
      <label for="vf-jor">Jornadas de mano de obra</label><input id="vf-jor" name="jornadas" inputmode="decimal" placeholder="27">
      <label for="vf-mat">Material (€)</label><input id="vf-mat" name="material" inputmode="decimal" placeholder="11.000">
      <label for="vf-mot">Motivo</label><input id="vf-mot" name="motivo" placeholder="Medición en obra: 80 mecanovigas en vez de 100">
      <span></span><div><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Guardar versión</button></div>
    </form>` : '';
  const amp = (D().presupuestos || []).filter((x) => o.presupuesto_id && String(x.ampliacion_de) === String(o.presupuesto_id));
  const ampHTML = `<div class="amp-box"><h3 class="h3">Ampliaciones del presupuesto</h3>
      ${amp.length ? `<ul class="certs">${amp.map((x) => { const es = EST_PRES[x.estado] || [x.estado, '']; return `<li><span class="codigo">${e2(String(x.codigo).split('-').pop())}</span><span><b>${e2(x.titulo)}</b><span class="muted small" style="display:block">${e2(x.codigo)} · ${eur.format(num((x.totales || {}).total))}</span></span><span class="cert-acc">${pill(x.estado === 'aceptado' ? 'Aceptada · sumada' : es[0], es[1])}<button class="btn" type="button" data-go-pres="${x.id}">Abrir</button></span></li>`; }).join('')}</ul>` : ''}
      ${o.presupuesto_id && perm('presupuestos') ? `<div class="row" style="margin-top:10px"><button class="btn primary" type="button" data-amp-nueva="${o.presupuesto_id}">+ Ampliación para el cliente</button></div>` : ''}
      <p class="muted small" style="margin:10px 0 0"><b>Cómo se hace en el sector:</b> el trabajo no previsto se valora aparte (con los precios del presupuesto o un precio nuevo si la partida no existía), el cliente lo acepta <b>antes</b> de ejecutarlo y entonces se suma al contrato: importe, plazo y certificaciones. ${o.presupuesto_id ? 'Aquí sale como <span class="mono">' + e2(o.codigo) + '-A1</span>, <span class="mono">-A2</span>…' : 'Esta obra se abrió sin presupuesto de la plataforma: usa «Modificación o extensión».'} Si solo cambia la medición de lo ya presupuestado, es un <b>modificado</b> (mod).</p></div>`;
  return `<div class="grid g-3-1">${panel('Presupuesto vigente', `<div class="tbl-wrap"><table><thead><tr><th>Línea</th><th>Vigente</th><th class="n">Importe</th><th class="n">Jornadas</th><th class="n">Material</th><th>Motivo</th></tr></thead><tbody>
      ${lineas.map((l) => `<tr><td><b>${l.linea === 0 ? 'Original' : 'Extensión ' + l.linea}</b></td><td>${esc(o.codigo + (l.linea ? ' ext ' + l.linea : '') + (l.version ? ' mod ' + l.version : ''))}</td><td class="n">${eur.format(num(l.importe))}</td><td class="n">${n1(l.jornadas)}</td><td class="n">${eur.format(num(l.material))}</td><td class="small">${e2(l.motivo || '')}</td></tr>`).join('')}
      <tr class="tot"><td colspan="2"><b>Total vigente</b></td><td class="n"><b>${eur.format(num(o.importe))}</b></td><td class="n"><b>${n1(o.jornadas_presupuesto)}</b></td><td class="n"><b>${eur.format(num(o.material_presupuesto))}</b></td><td></td></tr></tbody></table></div>`,
      'Manda el último mod de cada línea', true)}
    ${panel('Ampliación, modificación o extensión', ampHTML + '<h3 class="h3" style="margin-top:18px">Modificación o extensión rápida (sin documento)</h3>' + (form || vacio('Solo Dirección, técnico y secretaría cambian el presupuesto.')) + `<p class="muted small" style="margin:12px 0 0">Al guardar, el avance, la fecha de fin y el planning se recalculan solos. En el planning la obra sigue apareciendo como «${e2(o.codigo)}».</p>`)}</div>`;
}
// Quién ejecuta la obra: cuadrilla de R4, subcontrata o las dos (notas de voz del 13 dic)
function formSubcontrata(o) {
  if (!perm('obras')) return o.ejecucion && o.ejecucion !== 'propia' ? `<p class="muted" style="margin:0">${ejecPill(o)} ${o.subcontrata_material ? 'Su precio incluye el material.' : 'El material lo pone R4.'}</p>` : vacio('La ejecuta la cuadrilla de R4.');
  const sub = o.ejecucion && o.ejecucion !== 'propia';
  return `<form id="sub-form" data-id="${o.id}" class="form-grid">
      <label>Quién la ejecuta</label><div class="seg" role="group">${[['propia', 'Cuadrilla R4'], ['subcontrata', 'Subcontrata'], ['mixta', 'R4 + subcontrata']].map(([v, t]) => `<button type="button" aria-pressed="${(ui.subEj || o.ejecucion || 'propia') === v}" data-sub-ej="${v}">${esc(t)}</button>`).join('')}</div>
      <input type="hidden" name="ejecucion" value="${e2(ui.subEj || o.ejecucion || 'propia')}">
      ${(ui.subEj || o.ejecucion || 'propia') !== 'propia' ? `<label for="sb-nom">Subcontrata</label><input id="sb-nom" name="subcontrata" value="${e2(o.subcontrata || '')}" maxlength="120" placeholder="Nombre de la empresa o del autónomo" required>
      ${perm('costes') ? `<label for="sb-imp">Lo que cobra (€, sin IVA)</label><input id="sb-imp" name="subcontrata_importe" inputmode="decimal" value="${o.subcontrata_importe != null ? e2(String(o.subcontrata_importe).replace('.', ',')) : ''}" placeholder="12.000">` : ''}
      <label>Material</label><div class="checks"><label><input type="radio" name="subcontrata_material" value="no" ${o.subcontrata_material ? '' : 'checked'}> Lo pone R4 (sus facturas van aparte)</label><label><input type="radio" name="subcontrata_material" value="si" ${o.subcontrata_material ? 'checked' : ''}> Incluido en lo que cobra la subcontrata</label></div>` : ''}
      <span></span><div><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Guardar</button></div>
    </form><p class="muted small" style="margin:12px 0 0">${sub ? 'El coste de la subcontrata es lo pactado; si sus facturas (tipo «Subcontrata») lo superan, manda lo facturado. En el planning la obra sale en <b class="txt-sub">violeta</b>' + (o.ejecucion === 'mixta' ? ' y verde' : '') + '.' : 'Si la hace una subcontrata, indícalo aquí: su coste sustituye a la mano de obra propia y el planning la pinta en <b class="txt-sub">violeta</b>.'}</p>`;
}
function tabCostesObra(o) {
  const cs = (D().costes || []).filter((c) => String(c.obra_id) === String(o.id));
  const verCostes = 'coste_mo' in o;
  const form = perm('costes_obra') ? `<form id="coste-obra-form" data-obra="${o.id}" class="form-grid">
      <label for="co-cat">Tipo</label><select id="co-cat" name="categoria">${opts(CAT_DIR.filter((c) => c !== 'mano_obra').map((c) => [c, CAT[c]]), 'material')}</select>
      <label for="co-con">Concepto</label><input id="co-con" name="concepto" required placeholder="Factura de mortero, gasolina, alquiler…">
      <label for="co-pro">Proveedor</label><input id="co-pro" name="proveedor">
      <label for="co-imp">Importe sin IVA (€)</label><input id="co-imp" name="importe" inputmode="decimal" required>
      <label for="co-fec">Fecha</label><input id="co-fec" type="date" name="fecha" value="${hoyISO()}">
      <span></span><div class="row" style="gap:10px"><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Añadir a la obra ${e2(o.codigo)}</button><button class="btn" type="button" data-go="#costes" data-costes-tab-go="ingesta" data-ia-obra="${o.id}">Leer factura (PDF o foto) con IA</button></div>
    </form>` : '';
  const sub = o.ejecucion && o.ejecucion !== 'propia', conSub = sub || num(o.coste_subcontrata) > 0;
  const kMO = o.ejecucion === 'subcontrata' && !num(o.coste_mo) ? '' : `<div class="kpi"><span class="l">Mano de obra${sub ? ' R4' : ''}</span><span class="v">${eur.format(num(o.coste_mo))}</span><span class="d">${n1(o.jornadas_registradas)} jornadas × coste por nómina</span></div>`;
  const kSub = conSub ? `<div class="kpi sub"><span class="l">Subcontrata</span><span class="v">${eur.format(num(o.coste_subcontrata))}</span><span class="d">${e2(o.subcontrata || 'Mano de obra subcontratada')}${o.subcontrata_importe != null ? ' · pactado ' + eur.format(num(o.subcontrata_importe)) : ''} · facturado ${eur.format(num(o.subcontrata_facturado))}</span></div>` : '';
  const kMat = `<div class="kpi ${sub && o.subcontrata_material ? 'sub' : ''}"><span class="l">Material</span><span class="v">${eur.format(num(o.coste_material))}</span>${sub ? `<span class="d">${o.subcontrata_material ? 'Incluido en la subcontrata' : 'Lo pone R4'}</span>` : ''}</div>`;
  return `<div class="grid g-3-1">${panel('Costes directos de la obra', `${verCostes ? `<div class="kpis kpis-mini ${conSub && kMO ? 'k5' : ''}">${kMO}${kSub}${kMat}<div class="kpi"><span class="l">Gasolina</span><span class="v">${eur.format(num(o.coste_gasolina))}</span></div><div class="kpi"><span class="l">Total directo</span><span class="v">${eur.format(num(o.coste_directo))}</span><span class="d">Margen directo ${pc(o.margen_directo)}</span></div></div>` : ''}
      <div class="tbl-wrap"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Concepto</th><th>Origen</th><th class="n">Importe</th></tr></thead><tbody>${cs.length ? cs.map((c) => `<tr><td class="small">${fmtDc(c.fecha)}</td><td>${esc(CAT[c.categoria] || c.categoria)}</td><td>${e2(c.concepto)}<div class="muted small">${e2(c.proveedor || '')}</div></td><td>${pill(c.origen)}</td><td class="n">${eur2.format(num(c.importe))}</td></tr>`).join('') : '<tr><td colspan="5" class="muted">Sin costes de material todavía.</td></tr>'}</tbody></table></div>`, srcTag(isLive()), true)}
    <div class="col-apilada">${panel('Quién ejecuta la obra', formSubcontrata(o), pill(o.ejecucion === 'mixta' ? 'R4 + subcontrata' : o.ejecucion === 'subcontrata' ? 'Subcontrata' : 'Cuadrilla R4', o.ejecucion && o.ejecucion !== 'propia' ? 'sub' : 'ok'))}${panel('Añadir factura o gasto', form || vacio('Tu rol no registra costes.'))}</div></div>`;
}
function tabCerts(o) {
  const cs = o.certificaciones || [], resto = num(o.importe) - cs.reduce((a, c) => a + num(c.importe), 0);
  const acciones = (c) => {
    const b = [];
    if (c.estado === 'borrador' && perm('certificar')) b.push(`<button class="btn" type="button" data-cert="${c.id}" data-cert-estado="enviada">Enviar al cliente</button>`);
    if (c.estado === 'enviada' && perm('facturar')) b.push(`<button class="btn" type="button" data-cert="${c.id}" data-cert-estado="conforme">Conforme (Dirección)</button>`);
    if (c.estado === 'enviada' && perm('certificar')) b.push(`<button class="btn" type="button" data-cert="${c.id}" data-cert-estado="borrador">Volver a borrador</button>`);
    if (c.estado === 'conforme' && perm('facturar')) b.push(`<button class="btn primary" type="button" data-cert="${c.id}" data-cert-estado="facturada">Marcar facturada</button>`);
    return b.join('');
  };
  const form = perm('certificar') ? `<form id="cert-form" data-obra="${o.id}" class="form-grid">
      <label for="ce-tipo">Tipo</label><select id="ce-tipo" name="tipo">${opts([['parcial', 'Parcial'], ['final', 'Final (cierre de obra)']], resto <= 0 ? 'final' : 'parcial')}</select>
      <label for="ce-imp">Importe (€)</label><input id="ce-imp" name="importe" inputmode="decimal" required placeholder="${resto > 0 ? n1(resto) : ''}">
      <label for="ce-fec">Fecha</label><input id="ce-fec" type="date" name="fecha" value="${hoyISO()}">
      <label for="ce-not">Notas</label><input id="ce-not" name="notas" placeholder="Partidas ejecutadas, extras…">
      <span></span><div><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Crear certificación</button></div>
    </form><p class="muted small" style="margin:12px 0 0">Pendiente de certificar: <b>${eur.format(Math.max(0, resto))}</b>. El cliente da su conformidad desde su portal; después se factura.</p>` : '';
  return `<div class="grid g-3-1">${panel('Certificaciones', cs.length ? `<ul class="certs">${cs.map((c) => { const e = EST_CERT[c.estado] || [c.estado, '']; return `<li><span class="codigo">${c.numero}</span><span><b>${c.tipo === 'final' ? 'Final' : 'Parcial'} · ${eur.format(num(c.importe))}</b><span class="muted small" style="display:block">${fmtD(c.fecha)}${c.conforme_por ? ' · conforme: ' + e2(c.conforme_por) : ''}${c.notas ? ' · ' + e2(c.notas) : ''}</span></span><span class="cert-acc">${pill(e[0], e[1])}${acciones(c)}</span></li>`; }).join('')}</ul>` : vacio('Sin certificaciones.'), `Certificado conforme ${eur.format(num(o.certificado))}`)}
    ${panel('Nueva certificación', form || vacio('Tu rol no crea certificaciones.'))}</div>`;
}
function formObra(o) {
  const n = !o, v = o || { periodo_control: 'semanal', oficiales: 2, peones: 1, estado: 'planificada' };
  if (!perm('obras')) return panel('Datos de la obra', `<dl class="fields"><dt>Código</dt><dd>${e2(v.codigo)}</dd><dt>Ubicación</dt><dd>${e2(v.ubicacion || '—')}</dd><dt>Periodo de control</dt><dd>${e2(v.periodo_control)}</dd><dt>Notas</dt><dd>${e2(v.notas || '—')}</dd></dl>`);
  return panel(n ? 'Nueva obra' : 'Datos de la obra', `<form id="obra-form" ${o ? `data-id="${o.id}"` : ''} class="form-grid">
    <label for="ob-cod">Código</label><input id="ob-cod" name="codigo" value="${e2(v.codigo || '')}" required maxlength="40" placeholder="36">
    <label for="ob-tit">Trabajo</label><input id="ob-tit" name="titulo" value="${e2(v.titulo || '')}" required placeholder="Mecanovigas en forjado de garaje">
    <label for="ob-cli">Cliente</label><select id="ob-cli" name="cliente_id">${clienteOpts(v.cliente_id)}</select>
    <label for="ob-ubi">Ubicación</label><input id="ob-ubi" name="ubicacion" value="${e2(v.ubicacion || '')}">
    <label for="ob-ini">Inicio</label><input id="ob-ini" type="date" name="fecha_inicio" value="${e2(v.fecha_inicio ? String(v.fecha_inicio).slice(0, 10) : '')}">
    <label for="ob-fin">Fin por contrato</label><input id="ob-fin" type="date" name="fecha_fin_manual" value="${e2(v.fecha_fin_manual ? String(v.fecha_fin_manual).slice(0, 10) : '')}">
    <span class="hint">Opcional. Si la pones, manda sobre la fecha calculada por jornadas y cuadrilla${o && o.fecha_fin_calculada && o.jornadas_presupuesto > 0 ? ' (' + esc(fmtD(o.fecha_fin_calculada)) + ')' : ''}: útil con subcontratas o plazos firmados. Déjala vacía para volver al cálculo.</span>
    <label for="ob-ej">Quién la ejecuta</label><select id="ob-ej" name="ejecucion">${opts([['propia', 'Cuadrilla de R4'], ['subcontrata', 'Subcontrata'], ['mixta', 'R4 + subcontrata']], v.ejecucion || 'propia')}</select>
    <label for="ob-sub">Subcontrata</label><input id="ob-sub" name="subcontrata" value="${e2(v.subcontrata || '')}" maxlength="120" placeholder="Solo si la ejecuta (o ayuda) una subcontrata">
    <label>Cuadrilla</label><div class="row" style="gap:8px"><input name="oficiales" type="number" min="0" max="50" value="${num(v.oficiales)}" aria-label="Oficiales" style="width:90px"> oficiales <input name="peones" type="number" min="0" max="50" value="${num(v.peones)}" aria-label="Peones" style="width:90px"> peones</div>
    ${o ? `<label for="ob-av">Avance estimado (%)</label><input id="ob-av" name="avance_manual" inputmode="decimal" value="${v.avance_manual != null ? e2(String(v.avance_manual).replace('.', ',')) : ''}" placeholder="Vacío = lo calcula la plataforma">
    <span class="hint">Para obras de subcontrata (no llevan partes de R4): lo que te diga el subcontratista. Vacío = por jornadas o por lo facturado.</span>` : ''}
    ${n ? `<label for="ob-imp">Importe del presupuesto (€)</label><input id="ob-imp" name="importe" inputmode="decimal" placeholder="48.000">
    <label for="ob-jor">Mano de obra (jornadas)</label><input id="ob-jor" name="jornadas" inputmode="decimal" placeholder="30">
    <span class="hint">Jornadas = operarios × días del presupuesto. Con la cuadrilla da la fecha de fin.</span>
    <label for="ob-mat">Material (€)</label><input id="ob-mat" name="material" inputmode="decimal" placeholder="12.000">` : ''}
    <label for="ob-est">Estado</label><select id="ob-est" name="estado">${opts(Object.entries(EST_OBRA).map(([k, x]) => [k, x[0]]), v.estado)}</select>
    <label for="ob-per">Periodo de control</label><select id="ob-per" name="periodo_control">${opts([['semanal', 'Semanal'], ['diario', 'Diario'], ['quincenal', 'Quincenal']], v.periodo_control)}</select>
    <label for="ob-url">Presupuesto adjunto (enlace PDF)</label><input id="ob-url" name="presupuesto_url" value="${e2(v.presupuesto_url || '')}" placeholder="https://drive.google.com/…" inputmode="url">
    ${o && v.estado === 'parada' ? `<label for="ob-pm">Motivo de la parada</label><input id="ob-pm" name="parada_motivo" value="${e2(v.parada_motivo || '')}" maxlength="300">` : ''}
    <label for="ob-not">Notas</label><input id="ob-not" name="notas" value="${e2(v.notas || '')}">
    <span></span><div class="row" style="gap:10px"><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>${n ? 'Abrir obra' : 'Guardar datos'}</button>${n ? '<button class="btn" type="button" data-obra-cancelar>Cancelar</button>' : ''}</div>
  </form>`);
}

/* ---------- 06 Planning de cuadrillas (Gantt) · v1.9: colores por quién ejecuta, barras que se estiran, parar y reanudar ---------- */
const PLAN_N = 63;
function planDetalle(o) {
  const e = EST_OBRA[o.estado] || [o.estado, ''], ed = perm('obras') && !['terminada', 'facturada'].includes(o.estado), parando = ui.parar === o.id;
  const calc = o.fecha_inicio && num(o.jornadas_presupuesto) > 0 ? `Por jornadas y cuadrilla saldría el <b>${esc(fmtD(o.fecha_fin_calculada))}</b> (${num(o.dias_previstos)} días laborables${num(o.dias_parada) ? ', ' + num(o.dias_parada) + ' de parada' : ''}).` : 'Sin jornadas presupuestadas: el fin lo marca la fecha por contrato.';
  return panel(`Obra ${e2(o.codigo)} · ${e2(o.titulo)}`, `<div class="plan-det" id="plan-det">
      <div class="row">${pill(e[0], e[1])}${planPill(o)}${ejecPill(o)}<span class="muted small">${o.ejecucion === 'subcontrata' ? '' : esc(cuad(o)) + ' · '}avance ${pc(o.avance)}</span></div>
      ${o.estado === 'parada' ? `<p class="obra-parada">${pill('Parada', 'warn')} desde el ${esc(fmtD(o.parada_desde))}${o.parada_motivo ? ' · ' + e2(o.parada_motivo) : ''}</p>` : ''}
      ${ed ? `<form id="plan-form" data-id="${o.id}" class="plan-fechas">
        <label>Inicio<input type="date" name="fecha_inicio" value="${e2(o.fecha_inicio ? String(o.fecha_inicio).slice(0, 10) : '')}" required></label>
        <label>Fin por contrato (a mano)<input type="date" name="fecha_fin_manual" value="${e2(o.fecha_fin_manual ? String(o.fecha_fin_manual).slice(0, 10) : '')}"></label>
        <button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Guardar fechas</button>
        ${o.fecha_fin_manual ? `<button class="btn" type="button" data-plan-finquitar="${o.id}" ${live.busy ? 'disabled' : ''}>Volver al fin calculado</button>` : ''}
      </form><p class="muted small" style="margin:8px 0 0">${calc} También puedes <b>arrastrar el borde derecho</b> de la barra para estirarla o encogerla.</p>` : `<p class="muted" style="margin:8px 0 0">${esc(fmtD(o.fecha_inicio))} → ${esc(fmtD(o.fecha_fin))}</p>`}
      <div class="row" style="margin-top:12px">
        ${ed && o.estado === 'parada' ? `<button class="btn primary" type="button" data-obra-reanudar="${o.id}" ${live.busy ? 'disabled' : ''}>Reanudar obra</button>` : ''}
        ${ed && ['en_curso', 'planificada'].includes(o.estado) ? `<button class="btn" type="button" data-obra-parar="${o.id}" aria-expanded="${parando}">Parar obra</button>` : ''}
        <button class="btn" type="button" data-go-obra="${o.id}" data-obra-tab-go="datos">Abrir la obra</button><button class="btn" type="button" data-plan-cerrar>Cerrar</button></div>
      ${parando ? `<form id="parar-form" data-id="${o.id}" class="row parar-form"><input name="motivo" maxlength="300" placeholder="Motivo de la parada (falta material, licencia, lluvia, el cliente…)" aria-label="Motivo de la parada"><button class="btn danger" type="submit" ${live.busy ? 'disabled' : ''}>Parar la obra ${e2(o.codigo)}</button></form>` : ''}
    </div>`, 'Fechas, parada y quién la ejecuta');
}
views.planning = () => {
  const d = D(), hoy = hoyISO(), N = PLAN_N;
  const lun = (() => { const x = new Date(hoy + 'T12:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7) - 7 + num(ui.planOff) * 7); return iso(x); })();
  const dias = Array.from({ length: N }, (_, i) => addDias(lun, i));
  // en pantallas estrechas el planning se abre con «hoy» a la vista; tras cada acción se conserva donde estaba
  requestAnimationFrame(() => { const g = view.querySelector('.gantt'); if (!g) return;
    if (ui.planScroll != null) { g.scrollLeft = ui.planScroll; return; }
    const gw = parseFloat(getComputedStyle(g).getPropertyValue('--gw')) || 24, lab = (g.querySelector('.gl') || {}).offsetWidth || 0, x = difDias(lun, hoy) * gw;
    if (x >= 0 && x < N * gw && x + 5 * gw > g.clientWidth - lab) g.scrollLeft = Math.max(0, x - 2 * gw); });
  const todas = (d.obras || []).filter((o) => o.estado !== 'facturada');
  const obras = todas.filter((o) => o.fecha_inicio).sort((a, b) => String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)));
  const sinPlan = todas.filter((o) => pendInicio(o) && !o.fecha_inicio);
  const idx = (s) => difDias(lun, s);
  const ultimoEquipo = (o) => { const ps = (d.partes || []).filter((p) => p.obra_id === o.id); const f = ps.map((p) => String(p.fecha).slice(0, 10)).sort().pop(); return f ? ps.filter((p) => String(p.fecha).slice(0, 10) === f).map((p) => (opDe(p.operario_id) || {}).nombre).filter(Boolean) : []; };
  const cab = dias.map((s) => { const x = new Date(s + 'T12:00:00'), w = x.getDay(); return `<span class="gd ${w === 0 || w === 6 ? 'fin' : ''} ${s === hoy ? 'hoy' : ''}" title="${esc(fmtD(s))}">${x.getDate() === 1 || s === lun || w === 1 ? `<b>${x.getDate()}</b>` : x.getDate()}</span>`; }).join('');
  // meses: la etiqueta solo si el tramo visible tiene sitio (un «30 nov» suelto no pisa a «diciembre»)
  const meses = []; dias.forEach((s, i) => { const m = new Date(s + 'T12:00:00').toLocaleDateString('es-ES', { month: 'long' }); if (!meses.length || meses[meses.length - 1][0] !== m) meses.push([m, i, 1]); else meses[meses.length - 1][2]++; });
  const edita = perm('obras');
  const filas = obras.map((o) => {
    const fin = String(o.fecha_fin || o.fecha_inicio).slice(0, 10), a = idx(o.fecha_inicio), b = idx(fin), x0 = Math.max(0, a), x1 = Math.min(N - 1, b);
    const visible = b >= 0 && a < N, e = EST_OBRA[o.estado] || ['', ''], ej = o.ejecucion || 'propia', act = edita && ['planificada', 'en_curso', 'parada'].includes(o.estado);
    const tarde = o.estado === 'en_curso' && fin < hoy, t0 = Math.max(0, b + 1), t1 = Math.min(N - 1, idx(hoy));
    const quien = ej === 'subcontrata' ? e2(o.subcontrata || 'Subcontrata') : `${num(o.oficiales)} of. + ${num(o.peones)} p.${ej === 'mixta' ? ' + ' + e2(o.subcontrata || 'subcontrata') : ''}`;
    return `<div class="gr ${String(ui.planSel) === String(o.id) ? 'sel' : ''}"><button type="button" class="gl" data-plan-obra="${o.id}" aria-expanded="${String(ui.planSel) === String(o.id)}"><span class="codigo">${e2(o.codigo)}</span><span><b>${e2(o.titulo)}</b><span class="muted small ${ej !== 'propia' ? 'txt-sub' : ''}" style="display:block">${quien} · ${esc(tarde ? 'Fuera de plazo' : e[0])}</span></span></button>
      <div class="gt">${dias.map((s) => { const w = new Date(s + 'T12:00:00').getDay(); return `<span class="gc ${w === 0 || w === 6 ? 'fin' : ''} ${s === hoy ? 'hoy' : ''}"></span>`; }).join('')}
      ${visible ? `<span class="gb est-${e2(o.estado)} ej-${e2(ej)}" data-plan-obra="${o.id}" role="button" tabindex="0" style="left:calc(${x0} * var(--gw));width:calc(${x1 - x0 + 1} * var(--gw))" title="${e2(o.codigo)} · ${esc(fmtD(o.fecha_inicio))} → ${esc(fmtD(fin))}${o.fecha_fin_manual ? ' (fin por contrato)' : ''}${o.estado === 'parada' ? ' · PARADA' : ''}"><i style="width:${Math.min(100, num(o.avance))}%"></i><span>${e2(o.codigo)} · fin ${esc(fmtDc(fin))}${o.fecha_fin_manual ? ' ◆' : ''}</span>${act && a >= 0 && pendInicio(o) ? '<b class="gz ini" data-gh="ini" title="Arrastra para mover el inicio"></b>' : ''}${act && b < N ? '<b class="gz fin" data-gh="fin" title="Arrastra para estirar o encoger"></b>' : ''}</span>` : ''}
      ${tarde && t1 >= t0 ? `<span class="gb-tarde" style="left:calc(${t0} * var(--gw));width:calc(${t1 - t0 + 1} * var(--gw))" title="Fuera de plazo: debía acabar el ${esc(fmtD(fin))}">+${difDias(fin, hoy)} d</span>` : ''}</div></div>`;
  }).join('');
  const libres = obras.filter((o) => ['en_curso', 'planificada', 'parada'].includes(o.estado) && o.ejecucion !== 'subcontrata').map((o) => ({ o, libre: siguienteLaborable(String(o.fecha_fin || o.fecha_inicio).slice(0, 10)), eq: ultimoEquipo(o) })).sort((a, b) => String(a.libre).localeCompare(String(b.libre)));
  const sel = ui.planSel ? obraDe(ui.planSel) : null;
  const nav = `<span class="plan-nav"><button class="btn sm" type="button" data-plan-nav="-4" aria-label="Cuatro semanas antes">‹</button><button class="btn sm" type="button" data-plan-nav="0" ${num(ui.planOff) ? '' : 'disabled'}>Hoy</button><button class="btn sm" type="button" data-plan-nav="4" aria-label="Cuatro semanas después">›</button></span>`;
  const sinPlanHTML = sinPlan.length ? panel('Pendientes de planificar', `<p class="muted small" style="margin:0 0 10px">Obras aceptadas que aún no tienen día de inicio. Ponles fecha y cuadrilla y entran en el planning.</p>
    <ul class="plan-sin">${sinPlan.map((o) => `<li><span class="codigo">${e2(o.codigo)}</span><span class="plan-sin-t"><b>${e2(o.titulo)}</b><span class="muted small">${e2([o.cliente_nombre, o.ubicacion, num(o.jornadas_presupuesto) ? n1(o.jornadas_presupuesto) + ' jornadas' : ''].filter(Boolean).join(' · '))} ${ejecPill(o)}</span></span>
      ${edita ? `<form class="plan-nueva" data-plan-nueva="${o.id}"><label>Inicio<input type="date" name="fecha_inicio" required min="${addDias(hoy, -30)}"></label><label>Oficiales<input type="number" name="oficiales" min="0" max="50" value="${num(o.oficiales)}"></label><label>Peones<input type="number" name="peones" min="0" max="50" value="${num(o.peones)}"></label><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Planificar</button></form>` : pill('Sin planificar', 'warn')}</li>`).join('')}</ul>`, pill(sinPlan.length + ' sin planificar', 'warn')) : '';
  return `${liveBanner()}${sinPlanHTML}
  ${panel('Planning de cuadrillas', obras.length ? `<div class="gantt" style="--gw:24px"><div class="gr gh"><span class="gl muted small">Obra · quién la hace</span><div class="gt">${meses.filter(([, , n]) => n >= 4).map(([m, i]) => `<span class="gm" style="left:calc(${i} * var(--gw))">${esc(m)}</span>`).join('')}${cab}</div></div>${filas}</div>
    <div class="gantt-ley"><span><i class="ej-propia"></i>Cuadrilla R4 (relleno = avance)</span><span><i class="ej-subcontrata"></i>Subcontrata</span><span><i class="ej-mixta"></i>R4 + subcontrata</span><span><i class="est-planificada"></i>Pendiente de inicio</span><span><i class="est-parada"></i>Parada</span><span><i class="est-terminada"></i>Terminada</span><span><i class="tarde"></i>Fuera de plazo</span><span><i class="hoy"></i>Hoy</span></div>
    <p class="muted small plan-ayuda">${edita ? '<b>Toca una barra</b> para parar la obra, reanudarla o cambiar sus fechas. <b>Arrastra su borde derecho</b> (ratón o dedo) para estirarla o encogerla: queda como fin por contrato (◆).' : 'Toca una barra para ver sus fechas.'}</p>`
    : vacio('Todavía no hay obras con fecha de inicio. Ábrelas en Obras con su cuadrilla y el planning se dibuja solo.'), srcTag(isLive()) + nav, true)}
  ${sel ? planDetalle(sel) : ''}
  ${panel('Cuándo queda libre cada cuadrilla', libres.length ? `<div class="tbl-wrap"><table><thead><tr><th>Obra</th><th>Cuadrilla</th><th>Último equipo en obra</th><th>Fin previsto</th><th>Libre desde</th></tr></thead><tbody>${libres.map(({ o, libre, eq }) => `<tr><td><b>${e2(o.codigo)}</b> · ${e2(o.titulo)}</td><td>${cuad(o)}</td><td class="small">${eq.length ? eq.map(e2).join(', ') : '<span class="muted">sin partes</span>'}</td><td>${fmtD(o.fecha_fin)}${o.estado === 'parada' ? ' ' + pill('Parada', 'warn') : ''}</td><td>${pill(fmtD(libre), 'ok')}</td></tr>`).join('')}</tbody></table></div>` : vacio('Sin cuadrillas asignadas.'), 'Para decir al cliente cuándo se puede empezar · las obras de subcontrata no ocupan cuadrilla', true)}`;
};

/* ---------- 07 Costes ---------- */
views.costes = () => {
  if (!perm('costes_obra')) return panel('Costes', vacio('Tu rol no tiene acceso a costes.'));
  const d = D(), k = d.kpis_costes, cs = d.costes || [];
  if (!perm('costes') && !['ingesta'].includes(ui.costesTab)) ui.costesTab = 'directos';
  const tabs = perm('costes') ? [['resumen', 'Resumen'], ['directos', 'Directos'], ['indirectos', 'Indirectos'], ['personal', 'Personal y tarifas'], ['ingesta', 'Ingesta de datos']] : [['directos', 'Directos de obra'], ['ingesta', 'Añadir facturas']];
  const cuerpo = { resumen: costesResumen, directos: () => tablaCostes(cs.filter((c) => c.tipo === 'directo'), true), indirectos: costesIndirectos, personal: costesPersonal, ingesta: costesIngesta }[ui.costesTab] || costesResumen;
  return `${liveBanner()}${k ? kpisCostes(k) : ''}<div class="seg-wrap">${segs('costes-tab', ui.costesTab, tabs)}</div>${cuerpo()}`;
};
function kpisCostes(k) {
  const ci = k.pct_ci, um = num(k.umbral_ci || 15), obj = num(k.objetivo_beneficio || 20), ref = ci != null ? num(ci) : um;
  return `<div class="kpis">
    <div class="kpi"><span class="l">Coste indirecto mensual</span><span class="v">${eur.format(num(k.ci_mensual))}</span><span class="d">${eur.format(num(k.ci_anual))} al año · fijos prorrateados</span></div>
    <div class="kpi"><span class="l">% indirecto sobre ventas</span><span class="v">${ci != null ? pc(ci) : '—'}</span><span class="d">${ci == null ? 'Pon la facturación anual de referencia en Tarifas' : (ci > um ? pill('Por encima del ' + um + ' %', 'crit') : pill('Dentro del ' + um + ' %', 'ok')) + ' ' + (k.ventas_fuente === 'referencia' ? 'sobre la facturación de referencia' : 'sobre lo certificado en 12 meses')}</span></div>
    <div class="kpi"><span class="l">Coste indirecto ÷ directo</span><span class="v">${k.ratio_ci_cd != null ? n1(k.ratio_ci_cd) : '—'}</span><span class="d">${k.ratio_ci_cd == null ? 'Sin costes directos aún' : num(k.ratio_ci_cd) > 0.5 ? pill('Mayor que 0,5', 'warn') : pill('Menor que 0,5', 'ok')}</span></div>
    <div class="kpi"><span class="l">Margen directo necesario</span><span class="v">${pc(obj + ref)}</span><span class="d">para ${obj} % de beneficio real (${obj} + ${n1(ref)} indirecto)</span></div>
  </div>`;
}
function costesResumen() {
  const d = D(), ci = pctCI(), obj = num((d.kpis_costes || {}).objetivo_beneficio || 20);
  const obras = (d.obras || []).filter((o) => num(o.importe) > 0);
  return `<div class="grid g-3-1">${panel('Beneficio real por obra', obras.length ? `<div class="tbl-wrap"><table class="tbl-obras"><thead><tr><th>Obra</th><th class="n">Presupuesto</th><th class="n">Coste directo</th><th class="n">Margen directo</th><th class="n">− Indirecto</th><th class="n">Beneficio real</th></tr></thead><tbody>${obras.map((o) => { const r = o.margen_directo != null && ci != null ? o.margen_directo - ci : null; return `<tr><td><b>${e2(o.codigo)}</b> · ${e2(o.titulo)}<div class="muted small">Avance ${pc(o.avance)}</div></td><td class="n">${eur.format(num(o.importe))}</td><td class="n">${eur.format(num(o.coste_directo))}</td><td class="n">${pc(o.margen_directo)}</td><td class="n">${pc(ci)}</td><td class="n">${r == null ? '—' : pill(pc(r), r >= obj ? 'ok' : r >= 0 ? 'warn' : 'crit')}</td></tr>`; }).join('')}</tbody></table></div>` : vacio('Aún no hay obras con presupuesto.'), 'Margen sobre coste directo − % de indirecto', true)}
    ${panel('Cómo se calcula', `<ul class="steps"><li><span class="st done"></span><span><b>Directo</b>: mano de obra (jornadas de los partes × coste por nómina con Seguridad Social), material, gasolina, alquileres y subcontratas de cada obra.</span></li>
      <li><span class="st done"></span><span><b>Indirecto</b>: nóminas de estructura, oficina, ordenadores, seguros y prevención. Los anuales se prorratean; los mensuales y anuales cuentan una vez por concepto (el importe más reciente).</span></li>
      <li><span class="st now"></span><span><b>Beneficio real</b> = margen directo − % indirecto. Si el indirecto supera el ${num((d.kpis_costes || {}).umbral_ci || 15)} %, hay que revisar estructura o precios.</span></li></ul>`)}</div>`;
}
function tablaCostes(cs, conObra) {
  return panel(conObra ? 'Costes directos' : 'Costes', `<div class="tbl-wrap"><table><thead><tr><th>Fecha</th>${conObra ? '<th>Obra</th>' : ''}<th>Categoría</th><th>Concepto</th><th>Origen</th><th class="n">Importe</th>${perm('costes') ? '<th></th>' : ''}</tr></thead><tbody>${cs.length ? cs.map((c) => { const o = obraDe(c.obra_id); return `<tr><td class="small">${fmtDc(c.fecha)}</td>${conObra ? `<td>${o ? `<b>${e2(o.codigo)}</b>` : '<span class="muted">General</span>'}</td>` : ''}<td>${esc(CAT[c.categoria] || c.categoria)}${c.periodicidad !== 'puntual' ? ' ' + pill(c.periodicidad) : ''}</td><td>${e2(c.concepto)}<div class="muted small">${e2(c.proveedor || '')}</div></td><td>${pill(c.origen)}</td><td class="n">${eur2.format(num(c.importe))}</td>${perm('costes') ? `<td>${borrarBtn(c.id)}</td>` : ''}</tr>`; }).join('') : `<tr><td colspan="7" class="muted">Sin datos. Usa «Ingesta de datos».</td></tr>`}</tbody></table></div>`, srcTag(isLive()), true);
}
const borrarBtn = (id) => { const on = ui.borrar === id; return `<button class="btn ${on ? 'danger' : ''}" type="button" data-coste-del="${id}">${on ? '¿Borrar? Toca otra vez' : 'Borrar'}</button>`; };
function costesIndirectos() {
  const cs = (D().costes || []).filter((c) => c.tipo === 'indirecto');
  const porCat = {}; cs.forEach((c) => { const m = c.periodicidad === 'mensual' ? num(c.importe) : c.periodicidad === 'anual' ? num(c.importe) / 12 : num(c.importe) / 12; porCat[c.categoria] = (porCat[c.categoria] || 0) + m; });
  return `<div class="grid g-3-1">${tablaCostes(cs, false)}${panel('Equivalente mensual', Object.keys(porCat).length ? `<ul class="barras">${Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li><span>${esc(CAT[k] || k)}</span><b>${eur.format(v)}</b></li>`).join('')}</ul>` : vacio('Sin costes indirectos.'), 'Anuales ÷ 12')}</div>`;
}
function costesPersonal() {
  const d = D(), ops = d.operarios || [], c = d.config || {};
  const editable = perm('personal');
  return `<div class="grid g-3-1">${panel('Personal de obra · coste por jornada', `<div class="tbl-wrap"><table><thead><tr><th>Operario</th><th>Categoría</th><th class="n">Nómina mensual (coste empresa)</th><th class="n">Coste jornada</th><th></th></tr></thead><tbody>${ops.map((o) => `<tr class="${o.activo === false ? 'eq-off' : ''}"><td><b>${e2(o.nombre)}</b></td><td>${esc(CATOP[o.categoria] || o.categoria)}</td>
      <td class="n">${editable ? `<input class="in-n" data-op-coste="${o.id}" inputmode="decimal" value="${o.coste_mensual == null ? '' : e2(o.coste_mensual)}" placeholder="tarifa" aria-label="Nómina de ${e2(o.nombre)}">` : '—'}</td><td class="n">${o.coste_jornada != null ? eur2.format(num(o.coste_jornada)) : '—'}</td>
      <td>${editable ? `<button class="btn" type="button" data-op-save="${o.id}">Guardar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sin personal de obra.</td></tr>'}</tbody></table></div>
      ${editable ? `<form id="operario-form" class="row" style="gap:8px;padding:14px 16px;flex-wrap:wrap"><input name="nombre" required placeholder="Nombre y apellido" aria-label="Nombre"><select name="categoria" aria-label="Categoría">${opts([['oficial', 'Oficial'], ['peon', 'Peón'], ['encargado', 'Encargado']], 'oficial')}</select><input name="coste_mensual" inputmode="decimal" placeholder="Nómina coste empresa (€/mes)" aria-label="Nómina"><button class="btn primary" type="submit">Añadir operario</button></form>` : ''}`, 'Nómina ÷ ' + e2(c.dias_nomina || 21) + ' días', true)}
    ${panel('Tarifas y objetivos', R.esDireccion() ? `<form id="tarifas-form" class="form-grid">
      <label for="tf-of">Jornada oficial sin nómina (€)</label><input id="tf-of" name="coste_jornada_oficial" value="${e2(c.coste_jornada_oficial || '')}" inputmode="decimal">
      <label for="tf-pe">Jornada peón sin nómina (€)</label><input id="tf-pe" name="coste_jornada_peon" value="${e2(c.coste_jornada_peon || '')}" inputmode="decimal">
      <label for="tf-di">Días laborables por mes</label><input id="tf-di" name="dias_nomina" value="${e2(c.dias_nomina || '21')}" inputmode="numeric">
      <label for="tf-ve">Facturación anual de referencia (€)</label><input id="tf-ve" name="ventas_anuales_ref" value="${e2(c.ventas_anuales_ref || '')}" inputmode="decimal" placeholder="Si está vacío, se usa lo certificado en 12 meses">
      <label for="tf-ob">Beneficio real objetivo (%)</label><input id="tf-ob" name="objetivo_beneficio" value="${e2(c.objetivo_beneficio || '20')}" inputmode="decimal">
      <label for="tf-um">Aviso de indirecto (%)</label><input id="tf-um" name="umbral_ci" value="${e2(c.umbral_ci || '15')}" inputmode="decimal">
      <label for="tf-co">Correo de facturas de material</label><input id="tf-co" name="correo_materiales" value="${e2(c.correo_materiales || '')}" inputmode="email" placeholder="materiales@…">
      <span></span><div><button class="btn primary" type="submit">Guardar</button></div></form>` : `<dl class="fields"><dt>Objetivo</dt><dd>${e2(c.objetivo_beneficio || 20)} %</dd><dt>Aviso indirecto</dt><dd>${e2(c.umbral_ci || 15)} %</dd></dl><p class="muted small">Solo Dirección cambia tarifas y objetivos.</p>`)}</div>`;
}
function costesIngesta() {
  const ex = ui.excel, ia = ui.ia;
  return `<div class="grid g-2">
    ${panel('1 · Formulario', `<form id="coste-form" class="form-grid">
      <label for="cf2-tipo">Tipo</label><select id="cf2-tipo" name="tipo">${opts(perm('costes') ? [['directo', 'Directo (obra)'], ['indirecto', 'Indirecto (estructura)']] : [['directo', 'Directo (obra)']], 'directo')}</select>
      <label for="cf2-cat">Categoría</label><select id="cf2-cat" name="categoria">${opts([...CAT_DIR, ...CAT_IND.filter((x) => !CAT_DIR.includes(x))].map((c) => [c, CAT[c]]), 'material')}</select>
      <label for="cf2-obra">Obra</label><select id="cf2-obra" name="obra_id">${obraOpts(ui.iaObra || '', 'Sin obra (general)')}</select>
      <label for="cf2-con">Concepto</label><input id="cf2-con" name="concepto" required>
      <label for="cf2-pro">Proveedor</label><input id="cf2-pro" name="proveedor">
      <label for="cf2-imp">Importe sin IVA (€)</label><input id="cf2-imp" name="importe" inputmode="decimal" required>
      <label for="cf2-fec">Fecha</label><input id="cf2-fec" type="date" name="fecha" value="${hoyISO()}">
      <label for="cf2-per">Periodicidad</label><select id="cf2-per" name="periodicidad">${opts([['puntual', 'Puntual'], ['mensual', 'Mensual (constante)'], ['anual', 'Anual (se prorratea)']], 'puntual')}</select>
      <span></span><div><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Guardar coste</button></div></form>`)}
    ${panel('2 · Leer factura con IA (PDF o foto)', `<form id="ia-form" class="form-grid">
      <label for="ia-file">Archivo</label><input id="ia-file" name="archivo" type="file" accept="application/pdf,image/*" capture="environment" required>
      <label for="ia-obra">Obra</label><select id="ia-obra" name="obra_id">${obraOpts(ui.iaObra || '', 'Detectar por código de obra')}</select>
      <span></span><div><button class="btn primary" type="submit" ${ui.iaBusy ? 'disabled' : ''}>${ui.iaBusy ? 'Leyendo…' : 'Leer con IA'}</button></div></form>
      <p class="muted small" style="margin:10px 0 0">La IA saca proveedor, fecha, conceptos e importes sin IVA y el código de obra si aparece. Revisas y guardas. ${(D().config || {}).correo_materiales ? 'Correo de materiales: <b>' + e2(D().config.correo_materiales) + '</b>.' : ''}</p>
      ${ia ? previaIA(ia) : ''}`)}
  </div>
  ${panel('3 · Pegar desde Excel', `<p class="muted small" style="margin:0 0 10px">Copia las filas en Excel y pégalas aquí. Columnas: <b>Fecha · Concepto · Proveedor · Importe</b> y, opcionales, <b>Tipo · Categoría · Obra (código) · Periodicidad</b>. Si la primera fila tiene títulos, se usan.</p>
    <form id="excel-form"><textarea id="excel-txt" name="texto" rows="6" placeholder="01/11/2026&#9;Seguro de responsabilidad civil&#9;Aseguradora&#9;1.200&#9;indirecto&#9;seguro&#9;&#9;anual">${ex ? e2(ex.texto) : ''}</textarea>
    <div class="row" style="gap:10px;margin-top:10px"><select name="tipo" aria-label="Tipo por defecto">${opts(perm('costes') ? [['indirecto', 'Por defecto: indirecto'], ['directo', 'Por defecto: directo']] : [['directo', 'Por defecto: directo']], ex ? ex.tipo : (perm('costes') ? 'indirecto' : 'directo'))}</select><button class="btn" type="submit">Previsualizar</button>
    ${ex && ex.filas.length ? `<button class="btn primary" type="button" data-excel-guardar ${ex.filas.some((f) => f.error) || live.busy ? 'disabled' : ''}>Guardar ${ex.filas.length} costes</button>` : ''}</div></form>
    ${ex ? previaExcel(ex) : ''}`, 'Origen: excel')}`;
}
function previaIA(ia) {
  if (ia.error) return `<div class="callout" style="margin-top:12px">${pill('Error', 'crit')} ${e2(ia.error)}</div>`;
  return `<div class="ia-previa"><dl class="fields"><dt>Proveedor</dt><dd>${e2(ia.proveedor || '—')}</dd><dt>Documento</dt><dd>${e2(ia.tipo_documento || '')} ${e2(ia.numero || '')} · ${fmtD(ia.fecha)}</dd><dt>Obra</dt><dd>${ia.obra ? '<b>' + e2(ia.obra.codigo) + '</b> · ' + e2(ia.obra.titulo) : '<span class="muted">sin código de obra' + (ia.codigo_obra ? ' (leído: ' + e2(ia.codigo_obra) + ')' : '') + '</span>'}</dd><dt>Base · IVA · total</dt><dd>${eur2.format(num(ia.base_imponible))} · ${eur2.format(num(ia.iva))} · ${eur2.format(num(ia.total))}</dd></dl>
    <div class="row" style="gap:10px;margin-top:10px"><select data-ia-cat aria-label="Categoría">${opts(Object.entries(CAT), ia.categoria || 'material')}</select><select data-ia-tipo aria-label="Tipo">${opts([['directo', 'Directo'], ['indirecto', 'Indirecto']], ia.tipo_coste || 'directo')}</select>
    <button class="btn primary" type="button" data-ia-guardar ${live.busy ? 'disabled' : ''}>Guardar ${eur2.format(num(ia.base_imponible || ia.total))}${ia.obra ? ' en la obra ' + e2(ia.obra.codigo) : ''}</button><button class="btn" type="button" data-ia-descartar>Descartar</button></div>
    ${ia.demo ? '<p class="muted small">Lectura simulada en la demostración.</p>' : ''}</div>`;
}
function previaExcel(ex) {
  return `<div class="tbl-wrap" style="margin-top:12px"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Proveedor</th><th class="n">Importe</th><th>Tipo</th><th>Categoría</th><th>Obra</th><th>Periodicidad</th><th></th></tr></thead><tbody>${ex.filas.map((f) => `<tr class="${f.error ? 'err' : ''}"><td class="small">${esc(f.fecha || '')}</td><td>${e2(f.concepto)}</td><td class="small">${e2(f.proveedor || '')}</td><td class="n">${Number.isFinite(f.importe) ? eur2.format(f.importe) : '—'}</td><td>${esc(f.tipo)}</td><td>${esc(CAT[f.categoria] || f.categoria)}</td><td>${f.obra ? e2(f.obra.codigo) : '—'}</td><td>${esc(f.periodicidad)}</td><td>${f.error ? pill(f.error, 'crit') : pill('OK', 'ok')}</td></tr>`).join('')}</tbody></table></div>`;
}
function parseExcel(texto, tipoDef) {
  const filas = String(texto || '').split(/\r?\n/).map((l) => l.split(l.includes('\t') ? '\t' : ';').map((x) => x.trim())).filter((r) => r.some(Boolean));
  if (!filas.length) return [];
  let mapa = ['fecha', 'concepto', 'proveedor', 'importe', 'tipo', 'categoria', 'obra', 'periodicidad'];
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (filas[0].some((c) => /concepto|importe|proveedor|fecha/.test(norm(c)))) {
    mapa = filas.shift().map((c) => { const n = norm(c); return /fecha/.test(n) ? 'fecha' : /concepto|descrip/.test(n) ? 'concepto' : /proveedor|empresa/.test(n) ? 'proveedor' : /importe|total|base|euros|€/.test(n) ? 'importe' : /tipo/.test(n) ? 'tipo' : /categ/.test(n) ? 'categoria' : /obra|codigo/.test(n) ? 'obra' : /period/.test(n) ? 'periodicidad' : ''; });
  }
  const catDe = (s) => { const n = norm(s || ''); return Object.keys(CAT).find((k) => k === n || norm(CAT[k]) === n || norm(CAT[k]).startsWith(n) && n.length > 3) || (/gasol|combust/.test(n) ? 'gasolina' : /nomina/.test(n) ? 'nomina_estructura' : /segur/.test(n) ? 'seguro' : /prevenc/.test(n) ? 'prevencion' : ''); };
  return filas.slice(0, 300).map((r) => {
    const v = {}; mapa.forEach((k, i) => { if (k && r[i] != null) v[k] = r[i]; });
    let fecha = v.fecha || ''; const m = fecha.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); if (m) fecha = (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    const tipo = /indir/.test(norm(v.tipo || '')) ? 'indirecto' : /dir/.test(norm(v.tipo || '')) ? 'directo' : tipoDef;
    const obra = v.obra ? (D().obras || []).find((o) => norm(o.codigo) === norm(v.obra)) : null;
    const periodicidad = /anual/.test(norm(v.periodicidad || '')) ? 'anual' : /mensual/.test(norm(v.periodicidad || '')) ? 'mensual' : 'puntual';
    const f = { fecha: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : '', concepto: (v.concepto || '').slice(0, 300), proveedor: (v.proveedor || '').slice(0, 120), importe: numES(v.importe), tipo, categoria: catDe(v.categoria) || (tipo === 'directo' ? 'material' : 'otros'), obra, periodicidad };
    f.error = !f.concepto ? 'falta concepto' : !Number.isFinite(f.importe) ? 'importe no válido' : v.obra && !obra ? 'obra ' + v.obra + ' no existe' : fecha && !f.fecha ? 'fecha no válida' : tipo === 'directo' && !obra && !perm('costes') ? 'falta obra' : '';
    return f;
  });
}

/* ---------- 08 Almacén ---------- */
views.almacen = () => {
  if (!perm('almacen')) return panel('Almacén', vacio('Tu rol no tiene acceso al almacén.'));
  const d = D(), as = d.articulos || [], ms = d.movimientos || [];
  const bajos = as.filter((a) => num(a.stock) < num(a.minimo)), valor = as.reduce((t, a) => t + Math.max(0, num(a.stock)) * num(a.coste_unitario), 0);
  return `${liveBanner()}<div class="kpis">
    <div class="kpi"><span class="l">Artículos</span><span class="v">${as.length}</span><span class="d">Material de almacén</span></div>
    <div class="kpi"><span class="l">Bajo mínimo</span><span class="v">${bajos.length}</span><span class="d">${bajos.length ? bajos.slice(0, 2).map((a) => e2(a.nombre)).join(', ') : 'Todo en orden'}</span></div>
    <div class="kpi"><span class="l">Valor en almacén</span><span class="v">${eur.format(valor)}</span><span class="d">Stock × último coste</span></div>
    <div class="kpi"><span class="l">Salidas a obra (30 días)</span><span class="v">${ms.filter((m) => m.tipo === 'salida' && String(m.fecha) >= addDias(hoyISO(), -30)).length}</span><span class="d">Se apuntan como coste de material</span></div></div>
  <div class="grid g-2">
    ${panel('Entrada o salida de material', `<form id="mov-form" class="form-grid">
      <label for="mv-tipo">Movimiento</label><select id="mv-tipo" name="tipo">${opts([['salida', 'Salida a obra'], ['entrada', 'Entrada al almacén']], 'salida')}</select>
      <label for="mv-art">Artículo</label><select id="mv-art" name="articulo_id" required>${opts([['', 'Elige…'], ...as.map((a) => [a.id, a.nombre + ' (' + n1(a.stock) + ' ' + a.unidad + ')'])], '')}</select>
      <label for="mv-can">Cantidad</label><input id="mv-can" name="cantidad" inputmode="decimal" required placeholder="3">
      <label for="mv-obra">Obra (salidas)</label><select id="mv-obra" name="obra_id">${obraOpts('', 'Elige la obra…')}</select>
      <label for="mv-cu">Coste unitario (entradas)</label><input id="mv-cu" name="coste_unitario" inputmode="decimal" placeholder="último coste">
      <label for="mv-not">Nota</label><input id="mv-not" name="nota" placeholder="Me llevo 3 sacos para la obra 36">
      <span></span><div><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Registrar</button></div></form>`)}
    ${panel('Nuevo artículo', `<form id="art-form" class="form-grid">
      <label for="ar-nom">Nombre</label><input id="ar-nom" name="nombre" required placeholder="Saco de mortero de reparación">
      <label for="ar-uni">Unidad</label><input id="ar-uni" name="unidad" value="ud">
      <label for="ar-cu">Coste unitario (€)</label><input id="ar-cu" name="coste_unitario" inputmode="decimal">
      <label for="ar-min">Stock mínimo</label><input id="ar-min" name="minimo" inputmode="decimal">
      <span></span><div><button class="btn" type="submit">Crear artículo</button></div></form>
      <p class="muted small" style="margin:10px 0 0">Por WhatsApp: «ATLAS, me llevo 3 sacos para la obra 36» (cuando el WhatsApp de R4 esté vinculado).</p>`)}
  </div>
  ${panel('Stock', `<div class="tbl-wrap"><table><thead><tr><th>Artículo</th><th class="n">Stock</th><th class="n">Mínimo</th><th class="n">Coste unitario</th><th>Estado</th></tr></thead><tbody>${as.map((a) => `<tr><td><b>${e2(a.nombre)}</b></td><td class="n">${n1(a.stock)} ${e2(a.unidad)}</td><td class="n">${n1(a.minimo)}</td><td class="n">${eur2.format(num(a.coste_unitario))}</td><td>${num(a.stock) < 0 ? pill('Negativo: falta una entrada', 'crit') : num(a.stock) < num(a.minimo) ? pill('Reponer', 'warn') : pill('OK', 'ok')}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sin artículos.</td></tr>'}</tbody></table></div>`, srcTag(isLive()), true)}
  ${panel('Movimientos recientes', `<div class="tbl-wrap"><table><thead><tr><th>Fecha</th><th>Movimiento</th><th>Artículo</th><th class="n">Cantidad</th><th>Obra</th><th>Origen</th><th>Nota</th></tr></thead><tbody>${ms.map((m) => { const o = obraDe(m.obra_id); return `<tr><td class="small">${fmtDc(m.fecha)}</td><td>${m.tipo === 'entrada' ? pill('Entrada', 'ok') : pill('Salida', 'info')}</td><td>${e2(m.articulo)}</td><td class="n">${n1(m.cantidad)} ${e2(m.unidad || '')}</td><td>${o ? '<b>' + e2(o.codigo) + '</b>' : '—'}</td><td>${pill(m.origen)}</td><td class="small">${e2(m.nota || '')}</td></tr>`; }).join('') || '<tr><td colspan="7" class="muted">Sin movimientos.</td></tr>'}</tbody></table></div>`, '', true)}`;
};

/* ---------- 04 Presupuestos: public/presupuestos.js (v1.6) ---------- */

/* ---------- 09 Facturación: certificaciones (encima del modo VERI*FACTU) ---------- */
const facturacionBase = views.facturacion;
views.facturacion = () => {
  const certs = []; (D().obras || []).forEach((o) => (o.certificaciones || []).forEach((c) => certs.push({ ...c, obra: o })));
  const grupo = (est) => certs.filter((c) => c.estado === est);
  const fila = (c) => `<tr><td><b>${e2(c.obra.codigo)}</b> · ${e2(c.obra.titulo)}<div class="muted small">${e2(c.obra.cliente_nombre || '')}</div></td><td>${c.tipo === 'final' ? 'Final' : 'Parcial'} nº ${c.numero}</td><td class="small">${fmtD(c.fecha)}${c.conforme_por ? '<div class="muted">' + e2(c.conforme_por) + '</div>' : ''}</td><td class="n">${eur.format(num(c.importe))}</td><td>${pill((EST_CERT[c.estado] || [c.estado])[0], (EST_CERT[c.estado] || [0, ''])[1])}</td><td>${c.estado === 'conforme' && perm('facturar') ? `<button class="btn primary" type="button" data-cert="${c.id}" data-cert-estado="facturada">Marcar facturada</button>` : c.estado === 'enviada' && perm('facturar') ? `<button class="btn" type="button" data-cert="${c.id}" data-cert-estado="conforme">Conforme (Dirección)</button>` : ''}</td></tr>`;
  const lista = [...grupo('conforme'), ...grupo('enviada'), ...grupo('borrador')];
  return `${panel('Certificaciones de obra · listas para facturar', lista.length ? `<div class="tbl-wrap"><table><thead><tr><th>Obra</th><th>Certificación</th><th>Fecha</th><th class="n">Importe</th><th>Estado</th><th></th></tr></thead><tbody>${lista.map(fila).join('')}</tbody></table></div>` : vacio('Sin certificaciones pendientes.'), `${srcTag(isLive())}${pill(grupo('conforme').length + ' por facturar', grupo('conforme').length ? 'ok' : '')}`, true)}${facturacionBase()}`;
};

/* ---------- 14 Equipo y clientes ---------- */
const equipoBase = views.equipo;
views.equipo = () => {
  if (!R.esDireccion()) return equipoBase();
  const tabs = [['accesos', 'Accesos'], ['personal', 'Personal de obra'], ['clientes', 'Clientes con portal']];
  const cuerpo = ui.eqTab === 'personal' ? costesPersonal() : ui.eqTab === 'clientes' ? clientesPortal() : equipoBase();
  return `<div class="seg-wrap">${segs('eq-tab', ui.eqTab, tabs)}</div>${cuerpo}`;
};
function clientesPortal() {
  const d = D(), us = (d.usuarios || []).filter((u) => u.rol === 'cliente' || u.solicitud === 'cliente');
  const cs = R.clientesDe(d), obras = d.obras || [];
  const conObra = cs.filter((c) => obras.some((o) => String(o.cliente_id) === String(c.id)));
  return `<div class="grid g-3-1">${panel('Clientes con acceso al portal', us.length ? `<div class="tbl-wrap"><table><thead><tr><th>Cuenta de Google</th><th>Ficha del CRM</th><th>Obras</th><th>Estado</th></tr></thead><tbody>${us.map((u) => { const c = cs.find((x) => String(x.id) === String(u.cliente_id || u.cliente_sugerido)); const n = c ? obras.filter((o) => String(o.cliente_id) === String(c.id)).length : 0; return `<tr><td><b>${e2(u.nombre || u.email)}</b><div class="muted small">${e2(u.email)}</div></td><td>${c ? e2(c.nombre || c.empresa) : '<span class="muted">sin vincular</span>'}</td><td>${n}</td><td>${u.estado === 'activo' ? pill('Activo', 'ok') : u.estado === 'pendiente' ? pill('Pendiente de aprobar', 'warn') : pill('Bloqueado', 'crit')}</td></tr>`; }).join('')}</tbody></table></div>` : vacio('Ningún cliente ha pedido acceso todavía.'), srcTag(isLive()), true)}
    ${panel('Cómo entra un cliente', `<ol class="eq-pasos"><li>Envíale el enlace de la plataforma${(d.config || {}).plataforma_url ? ' (<b>' + e2(d.config.plataforma_url) + '</b>)' : ''}.</li><li>Pulsa <b>03 · Clientes → Entrar con Google</b>.</li><li>En <b>Accesos</b> aparece su solicitud: elige rol <b>Cliente</b> y su ficha del CRM (se propone la que coincide por email) y aprueba.</li><li>Ve solo sus obras: avance, fechas, certificaciones; da su conformidad antes de facturar.</li></ol>
      ${conObra.length ? `<p class="muted small" style="margin:12px 0 0">Clientes con obra: ${conObra.map((c) => e2(c.nombre || c.empresa)).join(', ')}.</p>` : ''}`)}</div>`;
}

/* ---------- Portal del cliente ---------- */
views['portal-cliente'] = () => {
  let p = isLive() ? (D().portal || {}) : null;
  if (!p) { const c = R.clientesDe(DEMO).find((x) => x.id === 5) || {}; p = { cliente: c, obras: DEMO.obras.filter((o) => o.cliente_id === 5), presupuestos: DEMO.presupuestos.filter((x) => x.cliente_id === 5 && ['enviado', 'aceptado'].includes(x.estado)).map((x) => ({ ...x, total: totalesPres(x).total, total_con_iva: totalesPres(x).total_con_iva })) }; }
  const c = p.cliente || {}, obras = p.obras || [];
  return `<section class="panel portal-cli-hola"><div class="body"><img src="assets/r4-logo.svg" alt="R4 Rehabilitación de Estructuras" width="170" height="36"><h2>Hola${c.nombre ? ', ' + e2(String(c.nombre).split(' ')[0]) : ''}</h2><p class="muted" style="margin:0">${e2(c.empresa || '')}${c.empresa ? ' · ' : ''}Aquí sigues tu obra con R4: avance, fechas previstas y certificaciones.${isLive() ? '' : ' <b>Demostración.</b>'}</p></div></section>
  ${obras.length ? obras.map((o) => { const e = EST_OBRA[o.estado] || [o.estado, '']; return `<section class="panel"><header><h2>Obra ${e2(o.codigo)} · ${e2(o.titulo)}</h2><div class="meta">${pill(e[0], e[1])}</div></header><div class="body">
    <div class="kpis kpis-mini"><div class="kpi"><span class="l">Avance</span><span class="v">${pc(Math.min(100, num(o.avance)))}</span>${R.prog(Math.min(100, num(o.avance)))}</div><div class="kpi"><span class="l">Inicio</span><span class="v" style="font-size:20px">${fmtD(o.fecha_inicio)}</span></div><div class="kpi"><span class="l">Fin previsto</span><span class="v" style="font-size:20px">${fmtD(o.fecha_fin)}</span></div><div class="kpi"><span class="l">Presupuesto vigente</span><span class="v">${eur.format(num(o.importe))}</span></div></div>
    ${o.ubicacion ? `<p class="muted" style="margin:12px 0">${e2(o.ubicacion)}</p>` : ''}
    <h3 class="h3">Certificaciones</h3>${(o.certificaciones || []).filter((x) => x.estado !== 'borrador').length ? `<ul class="certs">${(o.certificaciones || []).filter((x) => x.estado !== 'borrador').map((x) => { const on = ui.confirmCert === x.id; return `<li><span class="codigo">${x.numero}</span><span><b>${x.tipo === 'final' ? 'Certificación final' : 'Certificación parcial'} · ${eur.format(num(x.importe))}</b><span class="muted small" style="display:block">${fmtD(x.fecha)}${x.notas ? ' · ' + e2(x.notas) : ''}</span></span><span class="cert-acc">${x.estado === 'enviada' ? `<button class="btn ${on ? 'danger' : 'primary'}" type="button" data-cli-conforme="${x.id}">${on ? '¿Confirmas? Toca otra vez' : 'Doy mi conformidad'}</button>` : pill(x.estado === 'conforme' ? 'Conforme · pendiente de factura' : 'Facturada', x.estado === 'conforme' ? 'ok' : 'acc')}</span></li>`; }).join('')}</ul>` : vacio('Todavía no hay certificaciones.')}
  </div></section>`; }).join('') : panel('Tu obra', vacio('Aún no hay obras abiertas a tu nombre. Cuando R4 acepte tu presupuesto, la verás aquí.'))}
  ${(p.presupuestos || []).length ? panel('Tus presupuestos', `<div class="tbl-wrap"><table><thead><tr><th>Nº</th><th>Trabajo</th><th>Estado</th><th class="n">Total (IVA incl.)</th><th></th></tr></thead><tbody>${p.presupuestos.map((x) => `<tr><td><b>${e2(x.codigo)}</b></td><td>${e2(x.titulo)}</td><td>${pill((EST_PRES[x.estado] || [x.estado])[0], (EST_PRES[x.estado] || [0, ''])[1])}</td><td class="n">${eur2.format(num(x.total_con_iva ?? x.total))}</td><td><button class="btn" type="button" data-p-doc="${x.id}">Ver presupuesto</button></td></tr>`).join('')}</tbody></table></div>`, '', true) : ''}
  <p class="portal-note">¿Dudas? Escribe a R4 por WhatsApp: te atiende ATLAS, nuestro asistente. R4 Rehabilitación de Estructuras · Arenal (Mallorca)</p>`;
};

/* ---------- eventos ---------- */
const ir = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
view.addEventListener('click', (e) => {
  if (e.target.closest('.gz') || Date.now() - (ui.arrastre || 0) < 350) return;   // soltar un arrastre del planning no es un clic
  const t = e.target.closest('[data-obra],[data-obra-tab],[data-obras-filtro],[data-obra-nueva],[data-obra-cancelar],[data-go],[data-go-obra],[data-go-pres],[data-costes-tab],[data-eq-tab],[data-cert],[data-coste-del],[data-op-save],[data-excel-guardar],[data-ia-guardar],[data-ia-descartar],[data-cli-conforme],[data-eq-tab-go],[data-j-tab],[data-plan-obra],[data-plan-nav],[data-plan-cerrar],[data-plan-finquitar],[data-obra-parar],[data-obra-reanudar],[data-sub-ej],[data-amp-nueva]');
  if (!t) return;
  const ds = t.dataset;
  if (ds.jTab) { ui.jTab = ds.jTab; if (location.hash !== '#mi-jornada') ir('#mi-jornada'); else render(); window.scrollTo({ top: 0 }); return; }
  if (ds.planObra !== undefined) { ui.planSel = String(ui.planSel) === ds.planObra ? null : Number(ds.planObra); ui.parar = null; render(); if (ui.planSel) { const p = document.getElementById('plan-det'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } return; }
  if (ds.planNav !== undefined) { ui.planOff = ds.planNav === '0' ? 0 : num(ui.planOff) + Number(ds.planNav); ui.planScroll = null; render(); return; }
  if (ds.planCerrar !== undefined) { ui.planSel = null; ui.parar = null; render(); return; }
  if (ds.planFinquitar) return act({ op: 'obra_set', id: Number(ds.planFinquitar), fecha_fin_manual: '' }, 'Fin por contrato quitado: vuelve la fecha calculada.');
  if (ds.obraParar) { const id = Number(ds.obraParar); ui.parar = ui.parar === id ? null : id; render(); const f = view.querySelector('#parar-form input'); if (f) f.focus(); return; }
  if (ds.obraReanudar) return act({ op: 'obra_reanudar', id: Number(ds.obraReanudar) }, (r) => 'Obra reanudada' + (r && r.dias ? ': ' + r.dias + ' día' + (r.dias === 1 ? '' : 's') + ' de parada sumado' + (r.dias === 1 ? '' : 's') + ' al plazo.' : '.'));
  if (ds.subEj) { ui.subEj = ds.subEj; render(); return; }
  if (ds.ampNueva) { if (R.P && R.P.ampliar) R.P.ampliar(Number(ds.ampNueva)); return; }
  if (ds.costesTabGo) ui.costesTab = ds.costesTabGo;
  if (ds.iaObra) ui.iaObra = ds.iaObra;
  if (ds.eqTabGo) { ui.eqTab = ds.eqTabGo; }
  if (ds.obra !== undefined && t.classList.contains('obra-row')) { ui.obraId = Number(ds.obra); ui.nuevaObra = false; ui.parar = null; ui.subEj = null; render(); return; }
  if (ds.goObra !== undefined) { e.preventDefault(); ui.obraId = Number(ds.goObra); ui.nuevaObra = false; ui.parar = null; ui.subEj = null; if (ui.obrasFiltro === 'pend' && !pendInicio(obraDe(ui.obraId) || {})) ui.obrasFiltro = 'curso'; if (ds.obraTabGo) ui.obraTab = ds.obraTabGo; if (ui.obraTab === 'parte') ui.parteFecha = hoyISO(); ir('#obras'); return; }
  if (ds.goPres !== undefined) { if (R.P) R.P.abrir(ds.goPres === 'nuevo' ? 'nuevo' : Number(ds.goPres)); ir('#presupuestos'); return; }
  if (ds.go) { e.preventDefault(); ir(ds.go); return; }
  if (ds.obraTab) { ui.obraTab = ds.obraTab; render(); if (ds.foco) { const f = document.getElementById(ds.foco); if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); } } return; }
  if (ds.obrasFiltro) { ui.obrasFiltro = ds.obrasFiltro; ui.obraId = null; render(); return; }
  if (ds.obraNueva !== undefined) { ui.nuevaObra = true; render(); const f = document.getElementById('ob-cod'); if (f) f.focus(); return; }
  if (ds.obraCancelar !== undefined) { ui.nuevaObra = false; render(); return; }
  if (ds.costesTab) { ui.costesTab = ds.costesTab; render(); return; }
  if (ds.eqTab) { ui.eqTab = ds.eqTab; render(); return; }
  if (ds.eqTabGo) { ir('#equipo'); return; }
  if (ds.cert) { const est = ds.certEstado; return act({ op: 'cert_estado', id: Number(ds.cert), estado: est }, { enviada: 'Certificación enviada al cliente: puede dar su conformidad en su portal.', conforme: 'Certificación conforme: lista para facturar.', facturada: 'Certificación marcada como facturada.', borrador: 'Certificación vuelta a borrador.' }[est] || 'Hecho.'); }
  if (ds.costeDel) { const id = Number(ds.costeDel); if (ui.borrar !== id) { ui.borrar = id; render(); setTimeout(() => { if (ui.borrar === id) { ui.borrar = null; render(); } }, 5000); return; } ui.borrar = null; return act({ op: 'coste_del', id }, 'Coste borrado.'); }
  if (ds.opSave) { const id = Number(ds.opSave); const inp = view.querySelector(`[data-op-coste="${id}"]`); return act({ op: 'operario_set', id, coste_mensual: inp ? inp.value.trim() : '' }, 'Nómina guardada: coste por jornada actualizado.'); }
  if (ds.excelGuardar !== undefined && ui.excel) {
    const costes = ui.excel.filas.map((f) => ({ tipo: f.tipo, categoria: f.categoria, obra_id: f.obra ? f.obra.id : undefined, concepto: f.concepto, proveedor: f.proveedor || undefined, importe: f.importe, fecha: f.fecha || undefined, periodicidad: f.periodicidad, origen: 'excel' }));
    return Promise.resolve(act({ op: 'coste_add', costes }, (r) => (r && r.insertados || costes.length) + ' costes importados desde Excel.')).then(() => { ui.excel = null; render(); });
  }
  if (ds.iaGuardar !== undefined && ui.ia) {
    const ia = ui.ia, cat = (view.querySelector('[data-ia-cat]') || {}).value || 'material', tipo = (view.querySelector('[data-ia-tipo]') || {}).value || 'directo';
    const concepto = (ia.tipo_documento === 'factura' ? 'Factura ' : '') + (ia.numero ? ia.numero + ' · ' : '') + ((ia.lineas || []).map((l) => l.concepto).filter(Boolean).slice(0, 3).join(', ') || ia.proveedor || 'Documento');
    return Promise.resolve(act({ op: 'coste_add', tipo, categoria: cat, obra_id: ia.obra ? ia.obra.id : undefined, concepto: concepto.slice(0, 300), proveedor: ia.proveedor || undefined, importe: num(ia.base_imponible || ia.total), fecha: /^\d{4}-\d{2}-\d{2}$/.test(ia.fecha || '') ? ia.fecha : undefined, origen: ia.origen || 'pdf', documento: ia.archivo || undefined }, 'Factura guardada como coste' + (ia.obra ? ' de la obra ' + ia.obra.codigo : '') + '.')).then(() => { ui.ia = null; render(); });
  }
  if (ds.iaDescartar !== undefined) { ui.ia = null; render(); return; }
  if (ds.cliConforme) { const id = Number(ds.cliConforme); if (ui.confirmCert !== id) { ui.confirmCert = id; render(); setTimeout(() => { if (ui.confirmCert === id) { ui.confirmCert = null; render(); } }, 5000); return; } ui.confirmCert = null; return act({ op: 'cert_conforme', id }, 'Gracias: tu conformidad queda registrada y R4 emitirá la factura.'); }
});
view.addEventListener('change', (e) => { if (e.target.dataset.parteFecha !== undefined) { ui.parteFecha = e.target.value || hoyISO(); render(); } });
view.addEventListener('scroll', (e) => { if (e.target.classList && e.target.classList.contains('gantt')) ui.planScroll = e.target.scrollLeft; }, true);
view.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('gb')) { e.preventDefault(); e.target.click(); } });
let pg = null;
view.addEventListener('pointerdown', (e) => {
  const h = e.target.closest && e.target.closest('.gz'); if (!h || live.busy) return;
  const bar = h.closest('.gb'), gantt = h.closest('.gantt'), o = bar && obraDe(bar.dataset.planObra); if (!o) return;
  e.preventDefault();
  pg = { h, bar, o, tipo: h.dataset.gh, x: e.clientX, gw: parseFloat(getComputedStyle(gantt).getPropertyValue('--gw')) || 24, left: bar.offsetLeft, width: bar.offsetWidth, d: 0, txt: bar.querySelector('span') };
  try { h.setPointerCapture(e.pointerId); } catch (err) { /* sin captura: seguimos con los eventos de la vista */ }
  live.editing = true; bar.classList.add('arrastrando');
});
view.addEventListener('pointermove', (e) => {
  if (!pg) return;
  const n = Math.round(pg.width / pg.gw); let d = Math.round((e.clientX - pg.x) / pg.gw);
  if (pg.tipo === 'fin') { d = Math.max(1 - n, d); pg.bar.style.width = (n + d) * pg.gw + 'px'; }
  else { d = Math.min(n - 1, d); pg.bar.style.left = pg.left + d * pg.gw + 'px'; pg.bar.style.width = (n - d) * pg.gw + 'px'; }
  pg.d = d;
  const base = String(pg.tipo === 'fin' ? pg.o.fecha_fin || pg.o.fecha_inicio : pg.o.fecha_inicio).slice(0, 10);
  if (pg.txt) pg.txt.textContent = pg.o.codigo + ' · ' + (pg.tipo === 'fin' ? 'fin ' : 'inicio ') + fmtDc(addDias(base, d));
});
const soltarBarra = () => {
  if (!pg) return; const g = pg; pg = null; live.editing = false; ui.arrastre = Date.now(); g.bar.classList.remove('arrastrando');
  if (!g.d) { render(); return; }
  const base = String(g.tipo === 'fin' ? g.o.fecha_fin || g.o.fecha_inicio : g.o.fecha_inicio).slice(0, 10), nueva = addDias(base, g.d);
  act(g.tipo === 'fin' ? { op: 'obra_set', id: g.o.id, fecha_fin_manual: nueva } : { op: 'obra_set', id: g.o.id, fecha_inicio: nueva },
    g.tipo === 'fin' ? 'Fin de la obra ' + g.o.codigo + ': ' + fmtD(nueva) + ' (por contrato).' : 'Inicio de la obra ' + g.o.codigo + ': ' + fmtD(nueva) + '.');
};
view.addEventListener('pointerup', soltarBarra); view.addEventListener('pointercancel', soltarBarra);
const fv = (fd, k) => { const v = fd.get(k); return v == null ? undefined : String(v).trim(); };
const sinVacios = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));
view.addEventListener('submit', async (e) => {
  const f = e.target, fd = new FormData(f);
  const ids = ['parte-form', 'version-form', 'coste-obra-form', 'cert-form', 'obra-form', 'coste-form', 'excel-form', 'ia-form', 'mov-form', 'art-form', 'operario-form', 'tarifas-form', 'parar-form', 'plan-form', 'sub-form'];
  if (!ids.includes(f.id) && f.dataset.planNueva === undefined) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const obra = Number(f.dataset.obra);
  if (f.id === 'parar-form') { const id = Number(f.dataset.id); ui.parar = null; return act(sinVacios({ op: 'obra_parar', id, motivo: fv(fd, 'motivo') }), 'Obra parada: el planning la marca en naranja y su fin se irá corriendo hasta que la reanudes.'); }
  if (f.id === 'plan-form') return act({ op: 'obra_set', id: Number(f.dataset.id), fecha_inicio: fv(fd, 'fecha_inicio'), fecha_fin_manual: fv(fd, 'fecha_fin_manual') || '' }, 'Fechas guardadas: planning recalculado.');
  if (f.dataset.planNueva !== undefined) return act({ op: 'obra_set', id: Number(f.dataset.planNueva), fecha_inicio: fv(fd, 'fecha_inicio'), oficiales: fv(fd, 'oficiales'), peones: fv(fd, 'peones') }, 'Obra planificada: ya está en el planning.');
  if (f.id === 'sub-form') { const ej = fv(fd, 'ejecucion') || 'propia', id = Number(f.dataset.id);
    const p = { op: 'obra_set', id, ejecucion: ej, subcontrata: ej === 'propia' ? '' : fv(fd, 'subcontrata') || '', subcontrata_material: ej !== 'propia' && fd.get('subcontrata_material') === 'si' };
    if (fd.has('subcontrata_importe') || ej === 'propia') p.subcontrata_importe = ej === 'propia' ? '' : fv(fd, 'subcontrata_importe') || '';
    ui.subEj = null; return act(p, ej === 'propia' ? 'La obra la ejecuta la cuadrilla de R4.' : 'Subcontrata guardada: costes, margen y planning actualizados.'); }
  if (f.id === 'parte-form') {
    const ops = fd.getAll('op').map((id) => ({ id: Number(id), jornadas: fd.get('j-' + id) || '1' }));
    return act({ op: 'parte_set', obra_id: obra, fecha: fd.get('fecha'), operarios: ops }, `Parte guardado: ${ops.length} operario${ops.length === 1 ? '' : 's'} el ${fmtD(fd.get('fecha'))}.`);
  }
  if (f.id === 'version-form') return act(sinVacios({ op: 'obra_version', obra_id: obra, linea: fv(fd, 'linea'), importe: fv(fd, 'importe'), jornadas: fv(fd, 'jornadas'), material: fv(fd, 'material'), motivo: fv(fd, 'motivo') }), 'Versión guardada: fecha de fin y planning recalculados.');
  if (f.id === 'coste-obra-form') return act(sinVacios({ op: 'coste_add', tipo: 'directo', obra_id: obra, categoria: fv(fd, 'categoria'), concepto: fv(fd, 'concepto'), proveedor: fv(fd, 'proveedor'), importe: fv(fd, 'importe'), fecha: fv(fd, 'fecha') }), 'Coste añadido a la obra.');
  if (f.id === 'cert-form') return act(sinVacios({ op: 'cert_set', obra_id: obra, tipo: fv(fd, 'tipo'), importe: fv(fd, 'importe'), fecha: fv(fd, 'fecha'), notas: fv(fd, 'notas') }), 'Certificación creada en borrador.');
  if (f.id === 'obra-form') {
    const id = f.dataset.id ? Number(f.dataset.id) : undefined;
    const p = { op: 'obra_set', id, codigo: fv(fd, 'codigo'), titulo: fv(fd, 'titulo'), cliente_id: fv(fd, 'cliente_id') || (id ? '' : undefined), ubicacion: fv(fd, 'ubicacion'), fecha_inicio: fv(fd, 'fecha_inicio') || undefined, oficiales: fv(fd, 'oficiales'), peones: fv(fd, 'peones'), estado: fv(fd, 'estado'), periodo_control: fv(fd, 'periodo_control'), presupuesto_url: fv(fd, 'presupuesto_url'), notas: fv(fd, 'notas'), importe: fv(fd, 'importe'), jornadas: fv(fd, 'jornadas'), material: fv(fd, 'material'),
      ejecucion: fv(fd, 'ejecucion'), subcontrata: fv(fd, 'subcontrata'), fecha_fin_manual: id ? fv(fd, 'fecha_fin_manual') : fv(fd, 'fecha_fin_manual') || undefined, avance_manual: fv(fd, 'avance_manual'), parada_motivo: fv(fd, 'parada_motivo') };
    if (id && p.cliente_id === '') delete p.cliente_id;
    Object.keys(p).forEach((k) => p[k] === undefined && delete p[k]);
    ['importe', 'jornadas', 'material'].forEach((k) => { if (p[k] === '') delete p[k]; });
    await act(p, id ? 'Datos de la obra guardados.' : 'Obra ' + p.codigo + ' abierta.');
    if (!id) { ui.nuevaObra = false; const o = (D().obras || []).find((x) => String(x.codigo).toLowerCase() === String(p.codigo).toLowerCase()); if (o) ui.obraId = o.id; ui.obraTab = 'parte'; render(); }
    return;
  }
  if (f.id === 'coste-form') return act(sinVacios({ op: 'coste_add', tipo: fv(fd, 'tipo'), categoria: fv(fd, 'categoria'), obra_id: fv(fd, 'obra_id'), concepto: fv(fd, 'concepto'), proveedor: fv(fd, 'proveedor'), importe: fv(fd, 'importe'), fecha: fv(fd, 'fecha'), periodicidad: fv(fd, 'periodicidad') }), 'Coste guardado.');
  if (f.id === 'excel-form') { ui.excel = { texto: fd.get('texto'), tipo: fd.get('tipo'), filas: parseExcel(fd.get('texto'), fd.get('tipo')) }; render(); if (!ui.excel.filas.length) toast('No hay filas que leer.'); return; }
  if (f.id === 'ia-form') return leerIA(fd.get('archivo'), fd.get('obra_id'));
  if (f.id === 'mov-form') return act(sinVacios({ op: 'movimiento_add', tipo: fv(fd, 'tipo'), articulo_id: fv(fd, 'articulo_id'), cantidad: fv(fd, 'cantidad'), obra_id: fv(fd, 'tipo') === 'salida' ? fv(fd, 'obra_id') : undefined, coste_unitario: fv(fd, 'tipo') === 'entrada' ? fv(fd, 'coste_unitario') : undefined, nota: fv(fd, 'nota') }), (r) => 'Movimiento registrado' + (r && r.aviso ? ' · ' + r.aviso : '') + '.');
  if (f.id === 'art-form') return act(sinVacios({ op: 'articulo_set', nombre: fv(fd, 'nombre'), unidad: fv(fd, 'unidad'), coste_unitario: fv(fd, 'coste_unitario'), minimo: fv(fd, 'minimo') }), 'Artículo creado.');
  if (f.id === 'operario-form') return act(sinVacios({ op: 'operario_set', nombre: fv(fd, 'nombre'), categoria: fv(fd, 'categoria'), coste_mensual: fv(fd, 'coste_mensual') }), 'Operario añadido.');
  if (f.id === 'tarifas-form') { const config = {}; ['coste_jornada_oficial', 'coste_jornada_peon', 'dias_nomina', 'ventas_anuales_ref', 'objetivo_beneficio', 'umbral_ci', 'correo_materiales'].forEach((k) => { config[k] = fv(fd, k) || ''; }); return act({ op: 'set_config', config }, 'Tarifas y objetivos guardados.'); }
}, true);

/* ---------- lectura de documentos con IA (/api/doc → n8n «R4 · Documentos IA») ---------- */
async function aBase64(file) {
  if (/^image\//.test(file.type)) {   // fotos: se reducen a 1600 px en JPEG para que viajen rápido
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = URL.createObjectURL(file); });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return { tipo: 'image/jpeg', datos: c.toDataURL('image/jpeg', 0.82).split(',')[1] };
  }
  const buf = new Uint8Array(await file.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { tipo: file.type || 'application/pdf', datos: btoa(s) };
}
async function leerIA(file, obraSel) {
  if (!file || !file.size) { toast('Elige un PDF o una foto.'); return; }
  if (file.size > 3.2 * 1024 * 1024 && !/^image\//.test(file.type)) { toast('El PDF pasa de 3 MB: envíalo por partes o como foto.'); return; }
  ui.iaBusy = true; render();
  const fijar = (r) => { const obras = D().obras || []; const obra = obraSel ? obraDe(obraSel) : obras.find((o) => r.codigo_obra && String(o.codigo).toLowerCase() === String(r.codigo_obra).toLowerCase()); ui.ia = Object.assign(r, { obra: obra || null, archivo: file.name.slice(0, 120), origen: /^image\//.test(file.type) ? 'foto' : 'pdf' }); };
  try {
    if (!isLive()) {
      await new Promise((ok) => setTimeout(ok, 700));
      fijar({ demo: true, proveedor: 'Morteros Técnicos Baleares', fecha: hoyISO(), numero: 'FA-2611-0457', codigo_obra: '36', tipo_documento: 'factura', categoria: 'material', tipo_coste: 'directo', base_imponible: 642.5, iva: 134.93, total: 777.43, lineas: [{ concepto: 'Mortero de reparación R4 (25 sacos)', importe: 512.5 }, { concepto: 'Puente de unión epoxi', importe: 130 }] });
    } else {
      const { tipo, datos } = await aBase64(file);
      const r = await R.api('/api/doc', { method: 'POST', body: JSON.stringify({ nombre: file.name.slice(0, 120), tipo, datos }) });
      fijar(r.documento || r);
    }
  } catch (err) { ui.ia = { error: err.status === 404 || err.status === 502 ? 'El lector de documentos aún no está publicado en n8n («R4 · Documentos IA»).' : err.message }; }
  ui.iaBusy = false; render();
}
})();
