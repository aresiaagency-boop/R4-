// Validación de las operaciones de gestión (obras, partes, costes, almacén, certificaciones, presupuestos, agenda, vehículos).
// Cada campo se limpia y se pasa como texto: Postgres hace los CAST. Lo que no está en SPEC no llega a la BD.
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;
// Número en formato español o normal: 48.000 · 48.000,50 · 12,5 · 12.5 · 1200
export function numES(v) {
  if (typeof v === 'number') return v;
  let x = String(v ?? '').trim().replace(/\s|€/g, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(x)) x = x.replace(/\./g, '').replace(',', '.');
  else x = x.replace(',', '.');
  return x === '' ? NaN : Number(x);
}
const fechaOk = (v) => { if (!RE_DATE.test(v)) return false; const d = new Date(v + 'T12:00:00Z'); return !Number.isNaN(d) && d.toISOString().slice(0, 10) === v; };
const E = (a) => ({ t: 'enum', set: new Set(a) });
const CAT_COSTE = ['material', 'gasolina', 'mano_obra', 'subcontrata', 'alquiler', 'nomina_estructura', 'seguro', 'prevencion', 'oficina', 'vehiculo', 'herramientas', 'otros'];
const ORIGEN = ['manual', 'excel', 'pdf', 'foto', 'gmail', 'atlas', 'almacen'];

// Tipos: id (entero > 0), num[min,max], date, txt(max), enum, url (https), bool. «!» = obligatorio.
const F = {
  id: { t: 'id' }, num: (min, max) => ({ t: 'num', min, max }), txt: (max) => ({ t: 'txt', max }), date: { t: 'date' },
  url: { t: 'url' }, bool: { t: 'bool' }
};
const COSTE = {
  tipo: { ...E(['directo', 'indirecto']), req: true }, categoria: E(CAT_COSTE), obra_id: F.id, concepto: { ...F.txt(300), req: true },
  proveedor: F.txt(120), importe: { ...F.num(-1e7, 1e7), req: true }, fecha: F.date, periodicidad: E(['puntual', 'mensual', 'anual']),
  origen: E(ORIGEN), documento: F.txt(300)
};
// Mediciones de una partida (formato R4 / arquitecto): comentario, uds × largo × ancho × alto = parcial; % de incremento
const MEDICION = { t: F.txt(200), n: { t: 'num', min: -1e7, max: 1e7, valor: true }, l: { t: 'num', min: -1e7, max: 1e7, valor: true },
  a: { t: 'num', min: -1e7, max: 1e7, valor: true }, h: { t: 'num', min: -1e7, max: 1e7, valor: true }, p: { t: 'num', min: -1e9, max: 1e9, valor: true },
  pct: { t: 'num', min: -1000, max: 1000, valor: true } };
// Desglose de un precio del libro (descompuesto): código, rendimiento, ud, descripción, precio, importe y tipo
const NUMV = (min, max) => ({ t: 'num', min, max, valor: true });
const COMPONENTE = { c: F.txt(40), r: NUMV(-1e7, 1e7), u: F.txt(12), d: F.txt(300), p: NUMV(-1e8, 1e8), i: NUMV(-1e8, 1e8), t: E(['mo', 'mat', 'maq', 'aux']) };
const DESGLOSE = { precio: NUMV(0, 1e8), mo: NUMV(-1e8, 1e8), mat: NUMV(-1e8, 1e8), maq: NUMV(-1e8, 1e8), aux: NUMV(-1e8, 1e8), horas: NUMV(0, 1e6),
  codigo: F.txt(40), fuente: F.txt(120), comp: { t: 'lista', max: 150, item: COMPONENTE } };
const PRECIOS_DESGLOSE = { capitulo: F.txt(80), precio_mo: { t: 'num', min: 0, max: 1e8, vacio: true }, precio_mat: { t: 'num', min: 0, max: 1e8, vacio: true },
  precio_maq: { t: 'num', min: 0, max: 1e8, vacio: true }, precio_aux: { t: 'num', min: 0, max: 1e8, vacio: true }, horas_mo: { t: 'num', min: 0, max: 1e6, vacio: true },
  descompuesto: { t: 'lista', max: 150, item: COMPONENTE } };
const LINEA = {
  partida_id: F.id, codigo: F.txt(30), descripcion: { ...F.txt(300), req: true }, descripcion_larga: F.txt(6000), unidad: F.txt(12),
  cantidad: F.num(-1e6, 1e6), precio: { t: 'num', min: 0, max: 1e7, dec: 2 }, material_pct: F.num(0, 100), jornadas_ud: F.num(0, 1000),
  mediciones: { t: 'lista', max: 400, item: MEDICION }, desglose: { t: 'obj', spec: DESGLOSE }
};
const CAPITULO = { numero: F.txt(20), titulo: F.txt(200), memoria: F.txt(8000), faltas: F.txt(2000), lineas: { t: 'lista', max: 300, item: LINEA } };
const PARTIDA_IMP = { codigo: { ...F.txt(30), req: true }, descripcion: { ...F.txt(300), req: true }, descripcion_larga: F.txt(6000), unidad: F.txt(12),
  precio: { t: 'num', min: 0, max: 1e7, vacio: true }, material_pct: F.num(0, 100), jornadas_ud: F.num(0, 1000), familia: F.txt(60), ...PRECIOS_DESGLOSE };
const FECHA_V = { t: 'date', vacio: true };
export const VEH_TIPO = ['furgoneta', 'turismo', 'camion', 'todoterreno', 'remolque', 'maquinaria', 'otro'];
export const VEH_COMB = ['diesel', 'gasolina', 'electrico', 'hibrido', 'glp', 'otro'];
export const VEH_PLAN = ['aceite', 'filtro_aire', 'filtro_combustible', 'filtro_habitaculo', 'neumaticos', 'frenos', 'distribucion', 'bateria', 'liquidos', 'revision', 'tacografo', 'extintor', 'otro'];
export const VEH_GASTO = ['taller', 'neumaticos', 'itv', 'seguro', 'impuesto', 'combustible', 'multa', 'otros'];
export const SPEC = {
  operario_set: { id: F.id, nombre: F.txt(80), categoria: E(['oficial', 'peon', 'encargado']), coste_mensual: F.num(0, 50000), telefono: F.txt(30), activo: F.bool, _nuevo: ['nombre'] },
  obra_set: {
    id: F.id, codigo: { t: 'txt', max: 40, re: /^[\p{L}\p{N} ._\-/]+$/u }, titulo: F.txt(200), cliente_id: F.id, oportunidad_id: F.id, ubicacion: F.txt(200),
    estado: E(['planificada', 'en_curso', 'parada', 'terminada', 'facturada']), fecha_inicio: F.date, oficiales: { t: 'int', min: 0, max: 50 }, peones: { t: 'int', min: 0, max: 50 },
    periodo_control: E(['diario', 'semanal', 'quincenal']), presupuesto_url: F.url, notas: F.txt(2000),
    importe: F.num(0, 1e8), jornadas: F.num(0, 100000), material: F.num(0, 1e8),
    // v1.9: quién ejecuta, subcontrata, fin por contrato («» lo quita), avance estimado y motivo de la parada
    ejecucion: E(['propia', 'subcontrata', 'mixta']), subcontrata: F.txt(120), subcontrata_importe: { t: 'num', min: 0, max: 1e8, vacio: true },
    subcontrata_material: F.bool, fecha_fin_manual: { ...F.date, vacio: true }, avance_manual: { t: 'num', min: 0, max: 100, vacio: true },
    parada_motivo: F.txt(300), _nuevo: ['codigo', 'titulo']
  },
  obra_parar: { id: { ...F.id, req: true }, motivo: F.txt(300), fecha: F.date },
  obra_reanudar: { id: { ...F.id, req: true } },
  // Agenda del equipo y tareas por obra (v1.9)
  agenda_set: {
    id: F.id, titulo: F.txt(200), tipo: E(['visita', 'reunion', 'obra', 'llamada', 'cita', 'personal']), fecha: F.date, hora: { t: 'hora', vacio: true },
    duracion_min: { t: 'int', min: 5, max: 1440 }, todo_el_dia: F.bool, usuario_email: { t: 'email' }, lugar: F.txt(200), notas: F.txt(1000),
    cliente_id: { ...F.id, vacio: true }, oportunidad_id: { ...F.id, vacio: true }, obra_id: { ...F.id, vacio: true }, _nuevo: ['titulo', 'fecha']
  },
  agenda_estado: { id: { ...F.id, req: true }, estado: { ...E(['activa', 'hecha', 'cancelada']), req: true } },
  tarea_set: { id: F.id, obra_id: { ...F.id, vacio: true }, texto: F.txt(300), fecha_limite: { ...F.date, vacio: true }, asignado: F.txt(80), _nuevo: ['texto'] },
  tarea_estado: { id: { ...F.id, req: true }, estado: { ...E(['pendiente', 'hecha']), req: true } },
  tarea_del: { id: { ...F.id, req: true } },
  // Recorrido de la solicitud (Mission Control): se acepta, no se acepta (con aviso al cliente) o se reabre
  solicitud_estado: { id: { ...F.id, req: true }, accion: { ...E(['aceptar', 'rechazar', 'reabrir']), req: true }, motivo: F.txt(300), aviso: E(['correo', 'whatsapp', 'ninguno']) },
  obra_version: { obra_id: { ...F.id, req: true }, linea: { t: 'linea' }, importe: { ...F.num(0, 1e8), req: true }, jornadas: F.num(0, 100000), material: F.num(0, 1e8), motivo: F.txt(300) },
  parte_set: { obra_id: { ...F.id, req: true }, fecha: { ...F.date, req: true }, operarios: { t: 'lista', max: 80, item: { id: { ...F.id, req: true }, categoria: E(['oficial', 'peon', 'encargado']), jornadas: E(['0.5', '1', '1.5']) } } },
  coste_add: { ...COSTE, costes: { t: 'lista', max: 300, item: COSTE }, _lote: true },
  coste_del: { id: { ...F.id, req: true } },
  articulo_set: { id: F.id, nombre: F.txt(120), unidad: F.txt(12), coste_unitario: F.num(0, 1e6), minimo: F.num(0, 1e6), _nuevo: ['nombre'] },
  movimiento_add: { articulo_id: { ...F.id, req: true }, tipo: { ...E(['entrada', 'salida']), req: true }, cantidad: { ...F.num(0.01, 1e6), req: true }, obra_id: F.id, coste_unitario: F.num(0, 1e6), fecha: F.date, origen: E(['manual', 'atlas', 'pdf', 'foto']), nota: F.txt(300) },
  cert_set: { id: F.id, obra_id: F.id, tipo: E(['parcial', 'final']), fecha: F.date, importe: F.num(0, 1e8), notas: F.txt(1000), _nuevo: ['obra_id', 'importe'] },
  cert_estado: { id: { ...F.id, req: true }, estado: { ...E(['borrador', 'enviada', 'conforme', 'facturada']), req: true } },
  cert_conforme: { id: { ...F.id, req: true } },
  partida_set: { id: F.id, codigo: F.txt(30), descripcion: F.txt(300), descripcion_larga: F.txt(6000), unidad: F.txt(12), precio: { t: 'num', min: 0, max: 1e6, vacio: true }, material_pct: F.num(0, 100), jornadas_ud: F.num(0, 1000), familia: F.txt(60), activo: F.bool, ...PRECIOS_DESGLOSE, _nuevo: ['codigo', 'descripcion'] },
  presupuesto_set: {
    id: F.id, codigo: { t: 'txt', max: 40, re: /^[\p{L}\p{N} ._\-/]+$/u }, titulo: F.txt(200), cliente_id: { ...F.id, vacio: true }, oportunidad_id: F.id, ubicacion: F.txt(200),
    ajuste_pct: F.num(-50, 200), notas: F.txt(2000), fecha: F.date, cabecera: F.txt(200), autor: F.txt(200),
    gg_pct: F.num(0, 50), bi_pct: F.num(0, 50), iva_pct: F.num(0, 30), validez_dias: { t: 'int', min: 1, max: 365 }, condiciones: F.txt(4000),
    origen: E(['plataforma', 'xls', 'bc3', 'pdf', 'atlas']), registrar_partidas: F.bool, ampliacion_de: F.id,
    capitulos: { t: 'lista', max: 400, item: CAPITULO }, lineas: { t: 'lista', max: 300, item: LINEA }, _nuevo: ['titulo']
  },
  presupuesto_get: { id: { ...F.id, req: true } },
  partidas_buscar: { q: F.txt(120), fuente: E(['r4', 'libro', 'proyecto']), anio: { t: 'int', min: 1990, max: 2100 }, cliente_id: F.id, fuente_ref: F.txt(120), inactivas: F.bool,
    capitulo: F.txt(80), familia: F.txt(60) },
  partidas_importar: { fuente: { ...E(['r4', 'libro', 'proyecto']), req: true }, anio: { t: 'int', min: 1990, max: 2100 }, fuente_ref: F.txt(120), cliente_id: F.id,
    desactivar_anteriores: F.bool, partidas: { t: 'lista', max: 500, item: PARTIDA_IMP } },
  presupuesto_estado: { id: { ...F.id, req: true }, estado: { ...E(['borrador', 'enviado', 'rechazado', 'aceptado']), req: true }, fecha_inicio: F.date },
  // Vehículos (v1.10): ficha, lectura de km, avisos de mantenimiento y facturas de taller. Una fecha «» la quita
  vehiculo_set: {
    id: F.id, matricula: { t: 'txt', max: 16, re: /^[A-Za-z0-9 \-]+$/ }, alias: F.txt(80), marca: F.txt(60), modelo: F.txt(80), tipo: E(VEH_TIPO), combustible: E(VEH_COMB),
    anio: { t: 'int', min: 1950, max: 2100, vacio: true }, bastidor: { t: 'txt', max: 30, re: /^[A-Za-z0-9 \-]+$/ }, conductor: F.txt(80), km: { t: 'km' },
    estado: E(['activo', 'taller', 'baja']), tenencia: E(['propio', 'renting', 'leasing', 'alquiler']), fecha_alta: FECHA_V, itv_vence: FECHA_V,
    seguro_cia: F.txt(80), seguro_poliza: F.txt(60), seguro_tel: { t: 'txt', max: 30, re: /^[0-9 +()\-]+$/ }, seguro_vence: FECHA_V, impuesto_vence: FECHA_V, contrato_vence: FECHA_V,
    notas: F.txt(2000), _nuevo: ['matricula']
  },
  vehiculo_del: { id: { ...F.id, req: true } },
  vehiculo_km: { id: { ...F.id, req: true }, km: { t: 'km', req: true }, fecha: F.date, corregir: F.bool },
  vehiculo_plan_set: { id: F.id, vehiculo_id: F.id, tipo: E(VEH_PLAN), nombre: F.txt(80), cada_km: { t: 'km', min: 1, vacio: true }, cada_meses: { t: 'int', min: 1, max: 240, vacio: true },
    ultimo_km: { t: 'km', vacio: true }, ultima_fecha: FECHA_V, activo: F.bool, _nuevo: ['vehiculo_id', 'nombre'] },
  vehiculo_plan_del: { id: { ...F.id, req: true } },
  vehiculo_plan_hecho: { id: { ...F.id, req: true }, km: { t: 'km', vacio: true }, fecha: F.date },
  vehiculo_gasto_add: { vehiculo_id: { ...F.id, req: true }, fecha: F.date, tipo: E(VEH_GASTO), proveedor: F.txt(120), factura: F.txt(60), concepto: { ...F.txt(300), req: true },
    base: { ...F.num(0, 1e6), req: true }, iva_pct: F.num(0, 30), km: { t: 'km', vacio: true }, planes: { t: 'ids', max: 30 }, vence: F.date, a_costes: F.bool },
  vehiculo_gasto_del: { id: { ...F.id, req: true } }
};
export const OPS_GESTION = new Set(Object.keys(SPEC));

function campo(k, v, s) {
  if (s.vacio && (v === '' || v === null)) return [''];
  if (s.t === 'id') { const n = Number(v); return Number.isSafeInteger(n) && n > 0 && n < 1e12 && /^\d+$/.test(String(v)) ? [String(n)] : [null, k + ' no válido']; }
  if (s.t === 'int') { const n = Number(v); return Number.isInteger(n) && n >= s.min && n <= s.max && /^\d+$/.test(String(v)) ? [String(n)] : [null, k + ' debe ser un número entero']; }
  if (s.t === 'num') {
    if (s.vacio && (v === '' || v === null)) return [''];
    const n = numES(v);
    if (!(Number.isFinite(n) && n >= s.min && n <= s.max)) return [null, k + ' fuera de rango'];
    const x = s.dec != null ? Math.round(n * 10 ** s.dec) / 10 ** s.dec : n;
    return [s.valor ? x : String(x)];
  }
  if (s.t === 'date') return typeof v === 'string' && fechaOk(v) ? [v] : [null, k + ' debe ser una fecha AAAA-MM-DD'];
  if (s.t === 'txt') { const x = String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, s.max); return s.re && x && !s.re.test(x) ? [null, k + ' con caracteres no válidos'] : [x]; }
  if (s.t === 'enum') return s.set.has(String(v)) ? [String(v)] : [null, k + ' no válido'];
  if (s.t === 'url') { const x = String(v ?? '').trim(); return x === '' || /^https:\/\/[^\s"'<>]{3,490}$/.test(x) ? [x] : [null, k + ' debe ser un enlace https']; }
  if (s.t === 'bool') return typeof v === 'boolean' ? [v] : [null, k + ' debe ser sí/no'];
  if (s.t === 'hora') { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v).trim()); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? [m[1].padStart(2, '0') + ':' + m[2]] : [null, k + ' debe ser una hora HH:MM']; }
  if (s.t === 'email') { const x = String(v ?? '').trim().toLowerCase(); return /^[^@\s]{1,64}@[^@\s]{1,190}$/.test(x) ? [x] : [null, k + ' no es un correo válido']; }
  // km: «85.300», «85300 km» → 85300 (los avisos por kilómetros dependen de esta cifra)
  if (s.t === 'km') {   // entero: «85.300» es 85300, pero 85300.5 o «85.3» no son una lectura de cuentakilómetros
    if (typeof v === 'number' && !Number.isInteger(v)) return [null, k + ' debe ser un número entero de kilómetros'];
    const y = String(v).trim().replace(/\s*km$/i, '').replace(/\s/g, ''), x = /^\d{1,3}(\.\d{3})+$/.test(y) ? y.replace(/\./g, '') : y;
    return /^\d{1,7}$/.test(x) && Number(x) >= (s.min || 0) && Number(x) <= 2000000 ? [String(Number(x))] : [null, k + ' debe ser un número de kilómetros (hasta 2.000.000)'];
  }
  if (s.t === 'ids') return Array.isArray(v) && v.length <= s.max && v.every((x) => /^\d{1,12}$/.test(String(x)) && Number(x) > 0) ? [v.map((x) => String(Number(x)))] : [null, k + ' no válido'];
  if (s.t === 'linea') return v === 'nueva' || /^\d{1,3}$/.test(String(v)) ? [String(v)] : [null, 'línea no válida'];
  return [null, k + ' no admitido'];
}
function objeto(input, spec) {
  const out = {};
  for (const [k, s] of Object.entries(spec)) {
    if (k.startsWith('_')) continue;
    const v = input[k];
    if (v === undefined || (v === null && (s.t === 'obj' || s.t === 'lista')) || (v === '' && s.t !== 'txt' && s.t !== 'url' && !s.vacio)) { if (s.req) return { error: 'falta ' + k }; continue; }
    if (s.t === 'obj') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return { error: k + ' no válido' };
      const r = objeto(v, s.spec); if (r.error) return r; out[k] = r.obj; continue;
    }
    if (s.t === 'lista') {
      if (!Array.isArray(v)) return { error: k + ' debe ser una lista' };
      if (v.length > s.max) return { error: 'demasiados elementos en ' + k + ' (máx. ' + s.max + ')' };
      const arr = [];
      for (const it of v) { const r = objeto(it && typeof it === 'object' ? it : {}, s.item); if (r.error) return r; arr.push(r.obj); }
      out[k] = arr; continue;
    }
    const [val, err] = campo(k, v, s);
    if (err) return { error: err };
    if (s.req && (val === '' || val === null)) return { error: 'falta ' + k };
    out[k] = val;
  }
  if (spec._nuevo && !out.id) for (const k of spec._nuevo) if (!out[k]) return { error: 'falta ' + k };
  return { obj: out };
}
export function payloadGestion(op, input) {
  const spec = SPEC[op];
  if (spec._lote && Array.isArray(input.costes)) {
    const r = objeto({ costes: input.costes }, { costes: spec.costes });
    if (r.error) return r;
    if (!r.obj.costes.length) return { error: 'no hay costes que guardar' };
    return { payload: { op, costes: r.obj.costes } };
  }
  const base = spec._lote ? Object.fromEntries(Object.entries(spec).filter(([k]) => k !== 'costes')) : spec;
  const r = objeto(input, base);
  if (r.error) return r;
  if (op === 'movimiento_add' && r.obj.tipo === 'salida' && !r.obj.obra_id) return { error: 'indica la obra de destino' };
  if (op === 'presupuesto_set') {   // tope global: un presupuesto grande de arquitecto cabe de sobra (54 partidas · ~1.400 filas)
    const ls = (r.obj.capitulos || []).flatMap((c) => c.lineas || []).concat(r.obj.lineas || []);
    if (ls.length > 1500) return { error: 'demasiadas partidas (máx. 1.500)' };
    if (ls.reduce((a, l) => a + (l.mediciones || []).length, 0) > 20000) return { error: 'demasiadas líneas de medición (máx. 20.000)' };
    if (r.obj.capitulos && r.obj.lineas) delete r.obj.lineas;
  }
  if (op === 'partidas_importar') {
    if (!r.obj.partidas || !r.obj.partidas.length) return { error: 'no hay partidas que importar' };
    if (r.obj.fuente === 'libro' && !r.obj.anio) return { error: 'indica el año de la edición del libro' };
  }
  if (op === 'vehiculo_gasto_add' && r.obj.vence && !['itv', 'seguro', 'impuesto'].includes(r.obj.tipo || 'taller')) return { error: 'la fecha de vencimiento solo va con una factura de ITV, seguro o impuesto' };
  if (op === 'parte_set' && r.obj.operarios) {   // un operario una sola vez por día y obra
    const vistos = new Set(); r.obj.operarios = r.obj.operarios.filter((o) => !vistos.has(o.id) && vistos.add(o.id));
  }
  return { payload: { op, ...r.obj } };
}
