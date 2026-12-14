/* R4 · v1.10 «Vehículos» — los vehículos de la empresa con sus avisos (notas de voz del 13 dic 2026):
   · cada vehículo con su ficha (matrícula, conductor, km, ITV, seguro y asistencia, impuesto, renting…)
   · AVISOS que saltan solos: aceite, filtros, neumáticos, frenos, distribución… por km o por tiempo, y la ITV, el seguro,
     el impuesto de circulación y el fin de contrato por fecha. Cada aviso se puede ajustar, añadir o quitar
   · las FACTURAS de taller (y neumáticos, ITV, seguro…) para ver cada año lo que cuesta el mecánico, por vehículo y de toda la flota
   En vivo los avisos los calcula Postgres (r4_vehiculos_avisos); en demostración, el gemelo de aquí (recalc).
   Usa window.R4 (app.js) y R4.G (gestion.js). Lo usan control.js (Mission Control) y la barra lateral (número de avisos). */
(() => {
'use strict';
const R = window.R4; if (!R || !R.G) return;
const { live, panel, pill, esc, e2, eur, eur2, act, render, toast, isLive, liveBanner, DEMO, views, ICO } = R;
const G = R.G, { perm, num, hoyISO, addDias, difDias, opts, segs, vacio, ui } = G;
const D = () => R.D(), view = document.getElementById('view');
Object.assign(ui, { vehId: null, vehTab: 'avisos', vehVista: 'flota', vehNuevo: false, vehAcc: null, vehDoc: null, vehHecho: null, vehPlan: null, vehAnio: null, vehBorrar: null, vehIA: null });

/* ---------- nombres ---------- */
const TIPO = { furgoneta: 'Furgoneta', turismo: 'Turismo', camion: 'Camión', todoterreno: 'Todoterreno', remolque: 'Remolque', maquinaria: 'Maquinaria', otro: 'Otro' };
const COMB = { diesel: 'Diésel', gasolina: 'Gasolina', electrico: 'Eléctrico', hibrido: 'Híbrido', glp: 'GLP', otro: 'Otro' };
const TEN = { propio: 'En propiedad', renting: 'Renting', leasing: 'Leasing', alquiler: 'Alquiler' };
const EST = { activo: ['En servicio', 'ok'], taller: ['En el taller', 'warn'], baja: ['De baja', ''] };
const GASTO = { taller: 'Taller · mecánico', neumaticos: 'Neumáticos', itv: 'ITV', seguro: 'Seguro', impuesto: 'Impuesto de circulación', combustible: 'Combustible', multa: 'Multa', otros: 'Otros' };
const GCOL = [['taller', 'Taller'], ['neumaticos', 'Neumáticos'], ['itv', 'ITV'], ['seguro', 'Seguro'], ['impuesto', 'Impuesto'], ['combustible', 'Combustible'], ['resto', 'Otros']];
const PLAN = { aceite: 'Aceite y filtro de aceite', filtro_aire: 'Filtro de aire', filtro_combustible: 'Filtro de combustible', filtro_habitaculo: 'Filtro de habitáculo', neumaticos: 'Neumáticos',
  frenos: 'Frenos', distribucion: 'Correa de distribución', bateria: 'Batería', liquidos: 'Líquidos', revision: 'Revisión general', tacografo: 'Tacógrafo', extintor: 'Extintor', otro: 'Otro aviso' };
const AV = { vencido: ['Vencido', 'crit'], proximo: ['Próximo', 'warn'], al_dia: ['Al día', 'ok'], sin_dato: ['Falta el dato', 'off'], inactivo: ['Aviso apagado', 'off'] };
const VENCE = { itv: 'ITV válida hasta', seguro: 'Seguro hasta', impuesto: 'Próximo pago' };
const ICONO = {
  crit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5 22 20H2z"/><path d="M12 10v4.5M12 17.3v.2"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 2"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.8L16.2 9.5"/></svg>',
  off: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>',
  km: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="m12 13 4-5"/><circle cx="12" cy="13.5" r="1.4"/></svg>',
  factura: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
  ficha: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>',
  furgo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 16V7.5h11V16M13.5 10h4l3.5 3.5V16h-2"/><circle cx="7" cy="16.5" r="2"/><circle cx="17" cy="16.5" r="2"/><path d="M9 16h6M2.5 16h2.5"/></svg>'
};
const ico = (e) => `<span class="ac-ic ${e}">${ICONO[e] || ICONO.off}</span>`;
const nivel = (estado) => (AV[estado] || AV.inactivo)[1];   // un estado que no se conoce se pinta apagado, no rompe la vista
const estIco = (estado) => { const a = AV[estado] || AV.inactivo; return `<span class="vh-est ${a[1]}">${ico(a[1])}<span>${a[0]}</span></span>`; };

/* ---------- formato ---------- */
const miles = (n) => String(Math.round(Math.abs(num(n)))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const kmTxt = (n) => (n == null || n === '' ? '—' : (num(n) < 0 ? '−' : '') + miles(n) + ' km');
const mat = (m) => { const x = String(m || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return /^\d{4}[A-Z]{3}$/.test(x) ? x.slice(0, 4) + ' ' + x.slice(4) : x; };
const nombre = (v) => v.alias || [v.marca, v.modelo].filter(Boolean).join(' ') || mat(v.matricula);
const f10 = (s) => String(s || '').slice(0, 10);
const dias = (n) => Math.abs(n) + (Math.abs(n) === 1 ? ' día' : ' días');
// margen de aviso de la configuración; 0 vale (avisar solo al llegar), vacío o raro = el de partida, como coalesce(r4_cfg_num(…), def) en Postgres
const cfgN = (k, def) => { const x = R.cfg()[k], t = String(x ?? '').trim(); return /^\d{1,6}$/.test(t) ? Number(t) : def; };
// fecha corta; con el año cuando no es el actual (una ITV o un renting suelen vencer otro año)
const fF = (x) => { if (!x) return ''; const d = new Date(f10(x) + 'T12:00:00'); return d.toLocaleDateString('es-ES', Object.assign({ day: 'numeric', month: 'short' }, d.getFullYear() !== Number(hoyISO().slice(0, 4)) ? { year: 'numeric' } : {})); };
const cuando = (n) => (n < 0 ? 'venció hace ' + dias(n) : n === 0 ? 'vence hoy' : n <= 60 ? 'en ' + dias(n) : n < 730 ? 'en ' + Math.round(n / 30.44) + ' meses' : 'en ' + Math.round(n / 365) + ' años');
const masMeses = (iso, m) => { const [y, mo, d] = iso.split('-').map(Number), ult = new Date(y, mo - 1 + m + 1, 0).getDate(); return G.iso(new Date(y, mo - 1 + m, Math.min(d, ult), 12)); };
const cada = (p) => [p.cada_km ? 'cada ' + miles(p.cada_km) + ' km' : '', p.cada_meses ? 'cada ' + (p.cada_meses % 12 === 0 ? (p.cada_meses === 12 ? 'año' : p.cada_meses / 12 + ' años') : p.cada_meses + ' meses') : ''].filter(Boolean).join(' o ');
// El aviso en una frase: lo que falta (o lo que se ha pasado) en km y en tiempo. Por WhatsApp lo redacta r4_vehiculo_aviso_txt
function frase(a) {
  if (a.estado === 'sin_dato') return a.clase === 'doc' ? 'sin fecha apuntada' : 'falta el último cambio';
  const k = a.faltan_km == null ? '' : num(a.faltan_km) <= 0 ? 'pasado por ' + miles(a.faltan_km) + ' km' : 'faltan ' + miles(a.faltan_km) + ' km';
  const t = a.faltan_dias == null ? '' : cuando(num(a.faltan_dias));
  if (a.estado === 'vencido') return [a.faltan_km != null && num(a.faltan_km) <= 0 ? k : '', a.faltan_dias != null && num(a.faltan_dias) < 0 ? t : ''].filter(Boolean).join(' · ');
  return [k, t].filter(Boolean).join(' · ');
}

/* ---------- demostración: flota de ejemplo (matrículas imposibles: llevan vocales) y gemelo del cálculo de avisos ---------- */
function calcular(v) {
  const akm = cfgN('vehiculos_aviso_km', 1000), adias = cfgN('vehiculos_aviso_dias', 30), hoy = hoyISO(), baja = v.estado === 'baja';
  const estado = (tk, tf) => { const fk = tk == null ? null : tk - num(v.km), fd = tf ? difDias(hoy, tf) : null;
    return { toca_km: tk, toca_fecha: tf, faltan_km: fk, faltan_dias: fd, estado: tk == null && !tf ? 'sin_dato' : (fk != null && fk <= 0) || (fd != null && fd < 0) ? 'vencido' : (fk != null && fk <= akm) || (fd != null && fd <= adias) ? 'proximo' : 'al_dia' }; };
  v.planes = (v.planes || []).map((p) => Object.assign(p, !p.activo || baja ? { estado: 'inactivo', toca_km: null, toca_fecha: null, faltan_km: null, faltan_dias: null }
    : estado(p.cada_km && p.ultimo_km != null ? num(p.ultimo_km) + num(p.cada_km) : null, p.cada_meses && p.ultima_fecha ? masMeses(f10(p.ultima_fecha), num(p.cada_meses)) : null)));
  v.docs = baja ? [] : [['itv', 'ITV', v.itv_vence], ['seguro', 'Seguro', v.seguro_vence], ['impuesto', 'Impuesto de circulación', v.impuesto_vence], ['contrato', v.tenencia === 'propio' ? 'Fin de contrato' : 'Fin del ' + v.tenencia, v.contrato_vence]]
    .filter(([ref, , f]) => f || ((ref === 'itv' || ref === 'seguro') && v.tipo !== 'maquinaria')).map(([ref, nom, f]) => Object.assign({ ref, nombre: nom }, estado(null, f ? f10(f) : null)));
  const todos = v.planes.filter((p) => p.activo).concat(v.docs), n = (e) => todos.filter((x) => x.estado === e).length;
  v.vencidos = n('vencido'); v.proximos = n('proximo'); v.sin_dato = n('sin_dato');
  return v;
}
const recalc = () => (DEMO.vehiculos || []).forEach(calcular);
(function sembrar() {
  const h = hoyISO(), d = (n) => addDias(h, -n);
  const plan = (id, tipo, km, meses, uk, ud, nom) => ({ id, tipo, nombre: nom || PLAN[tipo], cada_km: km, cada_meses: meses, ultimo_km: uk, ultima_fecha: ud == null ? null : d(ud), activo: true });
  const g = (id, n, tipo, proveedor, factura, concepto, base, km, trabajos) => ({ id, fecha: d(n), tipo, proveedor, factura, concepto, base, iva_pct: 21, total: Math.round(base * 121) / 100, km: km || null, trabajos: trabajos || [], coste_id: null });
  DEMO.vehiculos = [
    { id: 1, matricula: '4821DEM', alias: 'Furgoneta grande', marca: 'Renault', modelo: 'Master', tipo: 'furgoneta', combustible: 'diesel', anio: 2019, bastidor: 'VF1DEMO0000000001', conductor: 'Andrés Ruiz',
      km: 148650, km_fecha: d(2), estado: 'activo', tenencia: 'propio', fecha_alta: '2019-03-11', itv_vence: addDias(h, 12), seguro_cia: 'Seguros Demo', seguro_poliza: 'DEMO-000123', seguro_tel: '900 000 000',
      seguro_vence: addDias(h, 150), impuesto_vence: addDias(h, 200), contrato_vence: null, notas: 'Lleva la escalera grande y el compresor.',
      planes: [plan(11, 'aceite', 15000, 12, 134200, 330), plan(12, 'filtro_aire', 30000, 24, 134200, 330), plan(13, 'filtro_combustible', 40000, 24, 120000, 500), plan(14, 'filtro_habitaculo', 15000, 12, 134200, 330),
        plan(15, 'frenos', 30000, 24, 128000, 420, 'Frenos: pastillas y líquido'), plan(16, 'neumaticos', 40000, 60, 118000, 600), plan(17, 'distribucion', 120000, 60, 120000, 900)],
      gastos: [g(101, 40, 'itv', 'ITV Demo', 'ITV-88213', 'ITV periódica', 45.31), g(102, 95, 'taller', 'Talleres Demo Llevant', 'T-26-0388', 'Embrague y volante bimasa', 1240, 146900),
        g(103, 200, 'taller', 'Talleres Demo Llevant', 'T-26-0190', 'Pastillas de freno delanteras', 186.4, 141300), g(104, 250, 'neumaticos', 'Neumáticos Demo', 'N-1187', 'Dos neumáticos delanteros', 236, 139800),
        g(105, 330, 'taller', 'Talleres Demo Llevant', 'T-26-0017', 'Cambio de aceite y filtros de aceite, aire y habitáculo', 289.5, 134200, ['Aceite y filtro de aceite', 'Filtro de aire', 'Filtro de habitáculo']),
        g(106, 520, 'taller', 'Talleres Demo Llevant', 'T-25-0421', 'Revisión y cambio de aceite', 264, 120000), g(107, 610, 'taller', 'Talleres Demo Llevant', 'T-25-0264', 'Batería y alternador', 418.7, 114500),
        g(108, 700, 'neumaticos', 'Neumáticos Demo', 'N-0871', 'Cuatro neumáticos', 472, 110200)] },
    { id: 2, matricula: '7350DEM', alias: 'Furgoneta pequeña', marca: 'Citroën', modelo: 'Berlingo', tipo: 'furgoneta', combustible: 'diesel', anio: 2021, bastidor: '', conductor: 'Miguel Ferrer',
      km: 86400, km_fecha: d(9), estado: 'activo', tenencia: 'propio', fecha_alta: '2021-06-02', itv_vence: addDias(h, 210), seguro_cia: 'Seguros Demo', seguro_poliza: 'DEMO-000124', seguro_tel: '900 000 000',
      seguro_vence: addDias(h, 20), impuesto_vence: addDias(h, 200), contrato_vence: null, notas: '',
      planes: [plan(21, 'aceite', 15000, 12, 70900, 380), plan(22, 'filtro_aire', 30000, 24, 70900, 380), plan(23, 'filtro_combustible', 40000, 24, 70900, 380), plan(24, 'filtro_habitaculo', 15000, 12, 80000, 200),
        plan(25, 'frenos', 30000, 24, 70900, 380, 'Frenos: pastillas y líquido'), plan(26, 'neumaticos', 40000, 60, 62000, 520), plan(27, 'distribucion', 120000, 60, null, null)],
      gastos: [g(201, 120, 'taller', 'Talleres Demo Llevant', 'T-26-0341', 'Sensor de ABS trasero', 148.9, 83900), g(202, 380, 'taller', 'Talleres Demo Llevant', 'T-25-0611', 'Cambio de aceite y filtros', 232, 70900, ['Aceite y filtro de aceite', 'Filtro de aire', 'Filtro de combustible']),
        g(203, 460, 'taller', 'Talleres Demo Llevant', 'T-25-0502', 'Revisión antes de la ITV', 201, 66300)] },
    { id: 3, matricula: '2196DEM', alias: 'Coche de visitas', marca: 'Toyota', modelo: 'Corolla', tipo: 'turismo', combustible: 'hibrido', anio: 2023, bastidor: '', conductor: 'Dirección',
      km: 38400, km_fecha: d(5), estado: 'activo', tenencia: 'renting', fecha_alta: '2023-09-18', itv_vence: addDias(h, 500), seguro_cia: 'Incluido en el renting', seguro_poliza: '', seguro_tel: '900 000 001',
      seguro_vence: addDias(h, 300), impuesto_vence: null, contrato_vence: addDias(h, 420), notas: '',
      planes: [plan(31, 'aceite', 15000, 12, 30100, 150), plan(32, 'filtro_aire', 30000, 24, 30100, 150), plan(34, 'filtro_habitaculo', 15000, 12, 30100, 150), plan(35, 'frenos', 30000, 24, 30100, 150, 'Frenos: pastillas y líquido'),
        plan(36, 'neumaticos', 40000, 60, 0, 810)],
      gastos: [g(301, 150, 'taller', 'Taller oficial Demo', 'TO-7741', 'Revisión oficial de los 30.000 km', 219, 30100, ['Aceite y filtro de aceite', 'Filtro de aire', 'Filtro de habitáculo'])] }
  ];
  recalc();
})();

/* ---------- lectura: vehículos y avisos que ve este rol ---------- */
const vehiculos = () => (perm('ver_vehiculos') ? D().vehiculos || [] : []);
const peso = { vencido: 0, proximo: 1, sin_dato: 2, al_dia: 3, inactivo: 4 };
// todos los avisos de un vehículo (mantenimientos activos + documentos), lo más urgente primero
const avisosDe = (v) => (v.planes || []).filter((p) => p.activo).map((p) => Object.assign({ clase: 'plan', ref: String(p.id) }, p)).concat((v.docs || []).map((x) => Object.assign({ clase: 'doc' }, x)))
  .sort((a, b) => peso[a.estado] - peso[b.estado] || (a.faltan_dias ?? 1e9) - (b.faltan_dias ?? 1e9) || (a.faltan_km ?? 1e9) - (b.faltan_km ?? 1e9));
// avisos de la flota que piden atención: vencidos y próximos
const avisos = () => vehiculos().filter((v) => v.estado !== 'baja').flatMap((v) => avisosDe(v).filter((a) => a.estado === 'vencido' || a.estado === 'proximo').map((a) => Object.assign({ v }, a)))
  .sort((a, b) => peso[a.estado] - peso[b.estado] || (a.faltan_dias ?? 1e9) - (b.faltan_dias ?? 1e9));
const anioDe = (g) => f10(g.fecha).slice(0, 4);
const sumar = (gs) => { const t = { total: 0 }; GCOL.forEach(([k]) => { t[k] = 0; }); gs.forEach((g) => { const k = GCOL.some(([c]) => c === g.tipo) ? g.tipo : 'resto'; t[k] += num(g.base); t.total += num(g.base); }); return t; };
const gastosFlota = () => vehiculos().flatMap((v) => (v.gastos || []).map((g) => Object.assign({ v }, g)));

/* ---------- piezas ---------- */
const placa = (v, cls) => `<span class="vh-placa ${cls || ''}" translate="no">${e2(mat(v.matricula))}</span>`;
const peor = (v) => (v.estado === 'baja' ? 'off' : num(v.vencidos) ? 'crit' : num(v.proximos) ? 'warn' : 'ok');
const resumenV = (v) => v.estado === 'baja' ? 'De baja' : num(v.vencidos) ? num(v.vencidos) + (num(v.vencidos) === 1 ? ' aviso vencido' : ' avisos vencidos') : num(v.proximos) ? num(v.proximos) + (num(v.proximos) === 1 ? ' aviso próximo' : ' avisos próximos') : 'Todo al día';
const medidor = (pct, cls, etiqueta) => `<div class="ac-meter ${cls}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="${e2(etiqueta)}"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(0)}%"></i></div>`;
// gráfica de un solo dato por año (coste del taller): columnas finas con su cifra, lectura con ratón, dedo o teclado y tabla al lado
function columnas(filas, titulo) {
  if (!filas.length) return '';
  const max = Math.max(1, ...filas.map((f) => f.valor)), ALTO = 96;
  return `<figure class="vh-chart"><figcaption class="small muted">${esc(titulo)}</figcaption><div class="ac-plot vh-plot" role="list" aria-label="${e2(titulo)}">${filas.map((f) => `<div class="ac-bar" tabindex="0" role="listitem" data-vh-tip="${e2(f.tip)}" aria-label="${e2(f.tip)}">
      <span class="ac-cap">${esc(eur.format(f.valor))}</span><span class="ac-pila">${f.valor ? `<i class="s1" style="height:${Math.max(3, Math.round(f.valor * ALTO / max))}px"></i>` : ''}</span><span class="ac-x">${esc(f.x)}</span></div>`).join('')}<div class="ac-tip" data-vh-tipbox hidden></div></div></figure>`;
}

/* =====================================================================
   VISTA
   ===================================================================== */
function tarjetas(vs) {
  const edita = perm('vehiculos'), av = avisos(), hoy = hoyISO(), anio = hoy.slice(0, 4), gs = gastosFlota();
  const act = vs.filter((v) => v.estado === 'activo').length, tal = vs.filter((v) => v.estado === 'taller').length, venc = av.filter((a) => a.estado === 'vencido'), prox = av.filter((a) => a.estado === 'proximo');
  const tallerDe = (a) => gs.filter((g) => g.tipo === 'taller' && anioDe(g) === String(a)).reduce((t, g) => t + num(g.base), 0), c = R.cfg();
  return `<div class="kpis vh-kpis">
    <div class="kpi"><span class="l">Vehículos</span><span class="v">${act + tal}</span><span class="d">${act} en servicio${tal ? ' · ' + tal + ' en el taller' : ''}${vs.length - act - tal ? ' · ' + (vs.length - act - tal) + ' de baja' : ''}</span></div>
    <div class="kpi ${venc.length ? 'critica' : ''}"><span class="l">Avisos vencidos</span><span class="v">${venc.length}</span><span class="d">${venc.length ? e2(mat(venc[0].v.matricula) + ' · ' + venc[0].nombre) : 'Nada vencido'}</span></div>
    <div class="kpi ${prox.length ? 'alerta' : ''}"><span class="l">Avisos próximos</span><span class="v">${prox.length}</span><span class="d">A menos de ${miles(cfgN('vehiculos_aviso_km', 1000))} km o ${cfgN('vehiculos_aviso_dias', 30)} días</span></div>
    ${edita ? `<div class="kpi"><span class="l">Taller en ${anio}</span><span class="v">${esc(eur.format(tallerDe(anio)))}</span><span class="d">${esc(eur.format(tallerDe(Number(anio) - 1)))} en ${Number(anio) - 1} · sin IVA</span></div>`
      : `<div class="kpi"><span class="l">Sin dato</span><span class="v">${vs.reduce((t, v) => t + num(v.sin_dato), 0)}</span><span class="d">Avisos a los que les falta el último cambio</span></div>`}</div>`;
}
function panelAvisos() {
  const av = avisos(); if (!av.length) return '';
  return panel('Avisos de la flota', `<ul class="vh-avisos">${av.map((a) => `<li><button type="button" class="vh-aviso ${nivel(a.estado)}" data-veh="${Number(a.v.id)}" data-veh-ir="avisos">
      ${estIco(a.estado)}${placa(a.v, 'sm')}<span class="vh-av-tx"><b>${e2(a.nombre)}</b><span class="muted small">${e2(nombre(a.v))} · ${esc(frase(a))}</span></span><span class="ac-ir" aria-hidden="true">›</span></button></li>`).join('')}</ul>`,
    `${((n) => pill(n + (n === 1 ? ' vencido' : ' vencidos'), n ? 'crit' : ''))(av.filter((a) => a.estado === 'vencido').length)}${((n) => pill(n + (n === 1 ? ' próximo' : ' próximos'), n ? 'warn' : ''))(av.filter((a) => a.estado === 'proximo').length)}<span class="agent">ATLAS</span>`, true);
}
const lista = (vs, sel) => `<ul class="vh-lista" aria-label="Vehículos">${vs.map((v) => `<li><button type="button" class="vh-card cristal ${peor(v)}" id="vh-c-${Number(v.id)}" data-veh="${Number(v.id)}" aria-current="${sel && sel.id === v.id}">
    <span class="vh-card-a">${placa(v)}${estIco(v.estado === 'baja' ? 'inactivo' : num(v.vencidos) ? 'vencido' : num(v.proximos) ? 'proximo' : 'al_dia')}</span>
    <b>${e2(nombre(v))}</b><span class="muted small">${e2([v.alias ? [v.marca, v.modelo].filter(Boolean).join(' ') : TIPO[v.tipo], v.conductor].filter(Boolean).join(' · '))}</span>
    <span class="vh-card-b"><span class="mono">${kmTxt(v.km)}</span><span class="small">${esc(v.estado === 'taller' ? 'En el taller · ' : '')}${esc(resumenV(v))}</span></span></button></li>`).join('')}</ul>`;

/* ---- ficha: alta y edición ---- */
function formVeh(v) {
  const x = v || {}, id = v ? ` data-id="${Number(v.id)}"` : '', personas = [...new Set([...(D().operarios || []).filter((o) => o.activo !== false).map((o) => o.nombre), ...(D().agenda_personas || []).map((p) => p.nombre)].filter(Boolean))];
  const f = (k) => e2(x[k] == null ? '' : x[k]), fd = (k) => e2(f10(x[k]));
  return `<form id="veh-form" class="form-grid vh-form"${id}>
    <label for="vf-mat">Matrícula</label><input id="vf-mat" name="matricula" required maxlength="16" value="${e2(v ? mat(v.matricula) : '')}" placeholder="1234 ABC" autocapitalize="characters" autocomplete="off">
    <label for="vf-alias">Cómo lo llamáis</label><input id="vf-alias" name="alias" maxlength="80" value="${f('alias')}" placeholder="Furgoneta grande">
    <label for="vf-marca">Marca y modelo</label><div class="vh-par"><input id="vf-marca" name="marca" maxlength="60" value="${f('marca')}" placeholder="Marca" aria-label="Marca"><input name="modelo" maxlength="80" value="${f('modelo')}" placeholder="Modelo" aria-label="Modelo"></div>
    <label for="vf-tipo">Tipo y combustible</label><div class="vh-par"><select id="vf-tipo" name="tipo" aria-label="Tipo">${opts(Object.entries(TIPO), x.tipo || 'furgoneta')}</select><select name="combustible" aria-label="Combustible">${opts(Object.entries(COMB), x.combustible || 'diesel')}</select></div>
    <label for="vf-anio">Año de matriculación</label><input id="vf-anio" name="anio" inputmode="numeric" maxlength="4" value="${f('anio')}" placeholder="2021">
    <label for="vf-km">Kilómetros actuales</label><input id="vf-km" name="km" inputmode="numeric" value="${v ? miles(v.km) : ''}" placeholder="85.300">
    <label for="vf-cond">Quién lo lleva</label><input id="vf-cond" name="conductor" maxlength="80" value="${f('conductor')}" list="vf-personas" placeholder="Nombre o cuadrilla"><datalist id="vf-personas">${personas.map((p) => `<option value="${e2(p)}">`).join('')}</datalist>
    <label for="vf-est">Estado</label><select id="vf-est" name="estado">${opts(Object.entries(EST).map(([k, a]) => [k, a[0]]), x.estado || 'activo')}</select>
    <h3 class="vh-sep">Fechas que avisan</h3>
    <label for="vf-itv">ITV válida hasta</label><input id="vf-itv" name="itv_vence" type="date" value="${fd('itv_vence')}">
    <label for="vf-seg">Seguro</label><div class="vh-par"><input id="vf-seg" name="seguro_cia" maxlength="80" value="${f('seguro_cia')}" placeholder="Compañía" aria-label="Compañía de seguros"><input name="seguro_poliza" maxlength="60" value="${f('seguro_poliza')}" placeholder="Nº de póliza" aria-label="Número de póliza"></div>
    <label for="vf-segv">Seguro hasta</label><div class="vh-par"><input id="vf-segv" name="seguro_vence" type="date" value="${fd('seguro_vence')}"><input name="seguro_tel" maxlength="30" inputmode="tel" value="${f('seguro_tel')}" placeholder="Tel. de asistencia" aria-label="Teléfono de asistencia en carretera"></div>
    <label for="vf-imp">Impuesto de circulación</label><input id="vf-imp" name="impuesto_vence" type="date" value="${fd('impuesto_vence')}">
    <label for="vf-ten">Es</label><div class="vh-par"><select id="vf-ten" name="tenencia" aria-label="Propiedad o contrato">${opts(Object.entries(TEN), x.tenencia || 'propio')}</select><input name="contrato_vence" type="date" value="${fd('contrato_vence')}" aria-label="Fin del renting, leasing o alquiler" title="Fin del renting, leasing o alquiler"></div>
    <span class="hint">La segunda fecha es el fin del renting, leasing o alquiler (si lo hay).</span>
    <h3 class="vh-sep">Otros datos</h3>
    <label for="vf-alta">En la empresa desde</label><input id="vf-alta" name="fecha_alta" type="date" value="${fd('fecha_alta')}">
    <label for="vf-bas">Nº de bastidor</label><input id="vf-bas" name="bastidor" maxlength="30" value="${f('bastidor')}" autocapitalize="characters" autocomplete="off">
    <label for="vf-not">Notas</label><textarea id="vf-not" name="notas" rows="3" maxlength="2000" placeholder="Medidas de neumáticos, llave de repuesto, herramienta que lleva…">${f('notas')}</textarea>
    <span></span><div class="row"><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>${v ? 'Guardar la ficha' : 'Dar de alta'}</button>${v ? '' : '<button class="btn" type="button" data-veh-cancelar>Cancelar</button>'}</div>
    ${v ? '' : '<span></span><p class="muted small" style="margin:0">Al darlo de alta se crean sus avisos de mantenimiento (aceite, filtros, frenos, neumáticos, distribución). Luego indicas cuándo se hizo cada uno por última vez.</p>'}
  </form>`;
}
function fichaLectura(v) {
  const fila = (l, t) => (t ? `<div><dt>${esc(l)}</dt><dd>${t}</dd></div>` : '');
  return `<dl class="vh-dl">${fila('Matrícula', placa(v, 'sm'))}${fila('Marca y modelo', e2([v.marca, v.modelo].filter(Boolean).join(' ')))}${fila('Tipo', esc(TIPO[v.tipo] || '') + ' · ' + esc(COMB[v.combustible] || ''))}${fila('Año', e2(v.anio || ''))}
    ${fila('Quién lo lleva', e2(v.conductor || ''))}${fila('Kilómetros', kmTxt(v.km) + (v.km_fecha ? ' <span class="muted small">(leídos el ' + fF(v.km_fecha) + ')</span>' : ''))}
    ${fila('ITV válida hasta', v.itv_vence ? fF(v.itv_vence) : '')}${fila('Seguro', e2([v.seguro_cia, v.seguro_poliza && 'póliza ' + v.seguro_poliza].filter(Boolean).join(' · ')))}${fila('Seguro hasta', v.seguro_vence ? fF(v.seguro_vence) : '')}
    ${fila('Asistencia en carretera', v.seguro_tel ? `<a class="link" href="tel:${e2(String(v.seguro_tel).replace(/[^0-9+]/g, ''))}">${e2(v.seguro_tel)}</a>` : '')}${fila('Es', esc(TEN[v.tenencia] || '') + (v.contrato_vence ? ' hasta el ' + fF(v.contrato_vence) : ''))}
    ${fila('Bastidor', e2(v.bastidor || ''))}${fila('Notas', e2(v.notas || ''))}</dl>`;
}

/* ---- avisos y mantenimiento ---- */
function filaDoc(v, a, edita) {
  const abierto = ui.vehDoc === a.ref, campo = { itv: 'itv_vence', seguro: 'seguro_vence', impuesto: 'impuesto_vence', contrato: 'contrato_vence' }[a.ref];
  const extra = a.ref === 'seguro' ? [v.seguro_cia, v.seguro_poliza && 'póliza ' + v.seguro_poliza].filter(Boolean).join(' · ') : '';
  return `<li class="vh-plan ${nivel(a.estado)}"><div class="vh-plan-c">${estIco(a.estado)}<span class="vh-plan-n"><b>${e2(a.nombre)}</b>${extra ? `<span class="muted small">${e2(extra)}</span>` : ''}</span>
      <span class="vh-plan-f"><b>${a.toca_fecha ? fF(a.toca_fecha) : 'Sin fecha'}</b><span class="small muted">${esc(frase(a))}</span></span>
      ${edita ? `<button class="btn sm" type="button" id="vh-d-${a.ref}" data-veh-doc="${a.ref}" aria-expanded="${abierto}">${a.toca_fecha ? 'Cambiar fecha' : 'Poner fecha'}</button>` : ''}</div>
    ${abierto ? `<form id="veh-doc-form" class="vh-mini" data-id="${Number(v.id)}" data-campo="${campo}"><label>${esc(a.ref === 'itv' ? 'ITV válida hasta' : a.ref === 'seguro' ? 'Seguro hasta' : a.ref === 'impuesto' ? 'Próximo pago del impuesto' : 'Fin del contrato')}
      <input type="date" name="fecha" value="${e2(f10(a.toca_fecha))}"></label><button class="btn primary sm" type="submit" ${live.busy ? 'disabled' : ''}>Guardar</button><button class="btn sm" type="button" data-veh-doc="">Cancelar</button></form>` : ''}</li>`;
}
function filaPlan(v, p, edita) {
  const hecho = ui.vehHecho === p.id, edit = ui.vehPlan === p.id, borrar = ui.vehBorrar === 'plan:' + p.id, hoy = hoyISO();
  const pk = p.cada_km && p.ultimo_km != null ? (num(v.km) - num(p.ultimo_km)) * 100 / num(p.cada_km) : null, pt = p.cada_meses && p.ultima_fecha ? difDias(f10(p.ultima_fecha), hoy) * 100 / (num(p.cada_meses) * 30.44) : null;
  const pct = Math.max(pk ?? 0, pt ?? 0), cls = nivel(p.estado);
  const ultimo = p.ultimo_km != null || p.ultima_fecha ? 'Último: ' + [p.ultimo_km != null ? kmTxt(p.ultimo_km) : '', p.ultima_fecha ? fF(p.ultima_fecha) : ''].filter(Boolean).join(' · ') : 'Sin apuntar el último cambio';
  const toca = p.toca_km != null || p.toca_fecha ? 'Toca: ' + [p.toca_km != null ? 'a los ' + kmTxt(p.toca_km) : '', p.toca_fecha ? 'el ' + fF(p.toca_fecha) : ''].filter(Boolean).join(' o ') : '';
  return `<li class="vh-plan ${cls}" data-plan="${Number(p.id)}"><div class="vh-plan-c">${estIco(p.estado)}<span class="vh-plan-n"><b>${e2(p.nombre)}</b><span class="muted small">${esc(cada(p))}</span></span>
      <span class="vh-plan-f"><b>${esc(p.estado === 'inactivo' ? 'Apagado' : frase(Object.assign({ clase: 'plan' }, p)))}</b><span class="small muted">${esc(ultimo)}${toca ? ' · ' + esc(toca) : ''}</span></span>
      <span class="vh-plan-acc">${p.activo && perm('ver_vehiculos') ? `<button class="btn sm ${p.estado === 'vencido' || p.estado === 'proximo' ? 'primary' : ''}" type="button" id="vh-h-${Number(p.id)}" data-plan-hecho="${Number(p.id)}" aria-expanded="${hecho}">${p.estado === 'sin_dato' ? 'Apuntar el último' : 'Hecho'}</button>` : ''}
        ${edita ? `<button class="btn sm" type="button" id="vh-e-${Number(p.id)}" data-plan-edit="${Number(p.id)}" aria-expanded="${edit}">Ajustar</button>` : ''}</span></div>
    ${p.activo && p.estado !== 'sin_dato' ? medidor(pct, cls === 'ok' || cls === 'off' ? '' : cls, p.nombre + ': ' + Math.round(Math.min(pct, 999)) + ' % del intervalo') : ''}
    ${hecho ? `<form id="veh-hecho-form" class="vh-mini" data-id="${Number(p.id)}"><label>Km al hacerlo<input name="km" inputmode="numeric" value="${miles(v.km)}" required></label><label>Fecha<input name="fecha" type="date" value="${hoy}" max="${hoy}" required></label>
      <button class="btn primary sm" type="submit" ${live.busy ? 'disabled' : ''}>Guardar: vuelve a contar</button><button class="btn sm" type="button" data-plan-hecho="">Cancelar</button></form>` : ''}
    ${edit ? `<form id="veh-plan-form" class="vh-mini" data-id="${Number(p.id)}"><label>Nombre<input name="nombre" maxlength="80" value="${e2(p.nombre)}" required></label><label>Cada (km)<input name="cada_km" inputmode="numeric" value="${p.cada_km ? miles(p.cada_km) : ''}" placeholder="—"></label>
      <label>Cada (meses)<input name="cada_meses" inputmode="numeric" value="${e2(p.cada_meses || '')}" placeholder="—"></label><label>Último (km)<input name="ultimo_km" inputmode="numeric" value="${p.ultimo_km != null ? miles(p.ultimo_km) : ''}"></label>
      <label>Último (fecha)<input name="ultima_fecha" type="date" value="${e2(f10(p.ultima_fecha))}" max="${hoy}"></label><label class="vh-chk"><input type="checkbox" name="activo" ${p.activo ? 'checked' : ''}>Avisar</label>
      <button class="btn primary sm" type="submit" ${live.busy ? 'disabled' : ''}>Guardar</button><button class="btn sm ${borrar ? 'danger' : ''}" type="button" data-plan-del="${Number(p.id)}">${borrar ? '¿Quitar? Toca otra vez' : 'Quitar'}</button><button class="btn sm" type="button" data-plan-edit="">Cancelar</button></form>` : ''}</li>`;
}
function tabAvisos(v) {
  const edita = perm('vehiculos'), planes = (v.planes || []).slice().sort((a, b) => (b.activo - a.activo) || peso[a.estado] - peso[b.estado] || a.id - b.id), hoy = hoyISO();
  if (v.estado === 'baja') return panel('Avisos', vacio('Este vehículo está de baja: no genera avisos. Su historial de facturas se conserva.'));
  return `${panel('Fechas que avisan', `<ul class="vh-planes">${(v.docs || []).map((a) => filaDoc(v, Object.assign({ clase: 'doc' }, a), edita)).join('')}</ul>`, `<span class="muted small">Avisa ${cfgN('vehiculos_aviso_dias', 30)} días antes</span>`, true)}
    ${panel('Mantenimiento', `<ul class="vh-planes">${planes.map((p) => filaPlan(v, p, edita)).join('') || '<li class="vh-vacio">' + vacio('Sin avisos de mantenimiento.') + '</li>'}</ul>
      ${edita ? `<details class="vh-mas" ${ui.vehPlan === 'nuevo' ? 'open' : ''}><summary>+ Añadir otro aviso</summary><form id="veh-plan-form" class="vh-mini" data-veh="${Number(v.id)}">
        <label>Qué hay que vigilar<input name="nombre" maxlength="80" required list="vp-ideas" placeholder="Batería, extintor, tacógrafo…"><datalist id="vp-ideas">${['Batería', 'Líquido de frenos', 'Anticongelante', 'Correa auxiliar', 'Revisión general', 'Tacógrafo', 'Extintor', 'Botiquín', 'AdBlue', 'Amortiguadores'].map((x) => `<option value="${x}">`).join('')}</datalist></label>
        <label>Cada (km)<input name="cada_km" inputmode="numeric" placeholder="30.000"></label><label>Cada (meses)<input name="cada_meses" inputmode="numeric" placeholder="24"></label>
        <label>Último (km)<input name="ultimo_km" inputmode="numeric"></label><label>Último (fecha)<input name="ultima_fecha" type="date" max="${hoy}"></label>
        <button class="btn primary sm" type="submit" ${live.busy ? 'disabled' : ''}>Añadir aviso</button></form></details>` : ''}
      <p class="muted small vh-nota">Cada aviso salta ${miles(cfgN('vehiculos_aviso_km', 1000))} km o ${cfgN('vehiculos_aviso_dias', 30)} días antes, lo que llegue primero. Los intervalos de partida son orientativos: ajústalos a lo que diga el libro de mantenimiento de cada vehículo.</p>`,
      `<span class="mono small">${kmTxt(v.km)}</span>`, true)}`;
}

/* ---- facturas y gastos ---- */
function tabGastos(v) {
  const gs = v.gastos || [], hoy = hoyISO(), anios = [...new Set(gs.map(anioDe))].sort().reverse(), sel = ui.vehAnio && (ui.vehAnio === 'todos' || anios.includes(ui.vehAnio)) ? ui.vehAnio : anios[0] || hoy.slice(0, 4);
  const ver = gs.filter((g) => sel === 'todos' || anioDe(g) === sel), t = sumar(ver), ia = ui.vehIA || {}, x = ia.datos || {}, provs = [...new Set(gastosFlota().map((g) => g.proveedor).filter(Boolean))];
  const planes = (v.planes || []).filter((p) => p.activo);
  const form = `<form id="veh-gasto-form" class="vh-fg" data-veh="${Number(v.id)}">
      <label class="vh-f full">Leer la factura con IA (opcional)<input class="inp" type="file" accept="application/pdf,image/*" data-veh-ia ${ia.busy ? 'disabled' : ''}>
        <span class="vh-ayuda">${ia.busy ? 'Leyendo la factura…' : ia.error ? e2(ia.error) : x.proveedor ? 'Leída: revisa los datos antes de guardar.' : 'PDF o foto: rellena los campos; tú revisas y guardas.'}</span></label>
      <label class="vh-f">Fecha<input class="inp" name="fecha" type="date" value="${e2(x.fecha || hoy)}" max="${hoy}" required></label>
      <label class="vh-f">Tipo de gasto<select class="inp" name="tipo" data-veh-gtipo>${opts(Object.entries(GASTO), 'taller')}</select></label>
      <label class="vh-f">Taller o proveedor<input class="inp" name="proveedor" maxlength="120" value="${e2(x.proveedor || '')}" list="vg-provs" placeholder="Nombre del taller"><datalist id="vg-provs">${provs.map((p) => `<option value="${e2(p)}">`).join('')}</datalist></label>
      <label class="vh-f">Nº de factura<input class="inp" name="factura" maxlength="60" value="${e2(x.numero || '')}"></label>
      <label class="vh-f full">Qué se hizo<input class="inp" id="vg-con" name="concepto" maxlength="300" required value="${e2(x.concepto || '')}" placeholder="Cambio de aceite y filtros"></label>
      <label class="vh-f">Importe sin IVA (€)<input class="inp" id="vg-base" name="base" inputmode="decimal" required value="${e2(x.base || '')}" placeholder="289,50" data-veh-base></label>
      <label class="vh-f">IVA<select class="inp" name="iva_pct" data-veh-iva>${opts([['21', '21 %'], ['10', '10 %'], ['0', 'Sin IVA']], x.iva_pct || '21')}</select></label>
      <label class="vh-f">Km del vehículo<input class="inp" name="km" inputmode="numeric" placeholder="${miles(v.km)} (los de ahora)"></label>
      <div class="vh-f"><span>Total con IVA</span><output class="vh-total" id="vg-total" for="vg-base">—</output></div>
      ${planes.length ? `<fieldset class="vh-f full" data-solo="taller neumaticos"><legend>Avisos que quedan hechos con esta factura</legend><div class="checks">${planes.map((p) => `<label><input type="checkbox" name="planes" value="${Number(p.id)}">${e2(p.nombre)}</label>`).join('')}</div></fieldset>` : ''}
      <label class="vh-f full" data-solo="itv seguro impuesto" hidden><span data-veh-vence>ITV válida hasta</span><input class="inp" name="vence" type="date" min="${hoy}"></label>
      ${perm('costes') ? '<label class="vh-chk full"><input type="checkbox" name="a_costes" checked>Sumar también a Costes indirectos (categoría Vehículos)</label>' : ''}
      <div class="full"><button class="btn primary" id="vg-ok" type="submit" ${live.busy ? 'disabled' : ''}>Apuntar factura</button></div></form>`;
  const tabla = ver.length ? `<div class="tbl-wrap"><table class="vh-tabla"><thead><tr><th>Fecha</th><th>Tipo</th><th>Taller</th><th>Qué se hizo</th><th class="n">Importe</th><th></th></tr></thead><tbody>${ver.map((g) => { const b = ui.vehBorrar === 'gasto:' + g.id; return `<tr>
        <td class="small">${fF(g.fecha)}</td><td>${pill(GASTO[g.tipo] || g.tipo, g.tipo === 'taller' ? 'info' : '')}</td><td>${e2(g.proveedor || '—')}</td>
        <td><b>${e2(g.concepto)}</b><span class="muted small" style="display:block">${e2([g.factura && 'Factura ' + g.factura, g.km && kmTxt(g.km), g.coste_id && 'en Costes'].filter(Boolean).join(' · '))}</span>${(g.trabajos || []).length ? `<span class="vh-chips">${g.trabajos.map((w) => `<span class="pill ok">${e2(w)}</span>`).join('')}</span>` : ''}</td>
        <td class="n"><b>${esc(eur2.format(num(g.base)))}</b><span class="muted small" style="display:block">${esc(eur2.format(num(g.total)))} con IVA</span></td><td><button class="btn sm ${b ? 'danger' : ''}" type="button" data-gasto-del="${Number(g.id)}" aria-label="Borrar la factura ${e2(g.concepto)}">${b ? '¿Borrar?' : 'Borrar'}</button></td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td colspan="4"><b>${sel === 'todos' ? 'Total' : 'Total ' + esc(sel)}</b> <span class="muted small">· taller ${esc(eur2.format(t.taller))}</span></td><td class="n"><b>${esc(eur2.format(t.total))}</b><span class="muted small" style="display:block">${esc(eur2.format(ver.reduce((a, g) => a + num(g.total), 0)))} con IVA</span></td><td></td></tr></tfoot></table></div>`
    : `<div class="body">${vacio('Sin facturas apuntadas' + (sel === 'todos' ? '.' : ' en ' + esc(sel) + '.'))}</div>`;
  return `${panel('Apuntar factura', form, '<span class="agent">HEFESTO</span>')}
    ${panel('Facturas y gastos', (anios.length ? `<div class="seg-wrap vh-anios">${segs('veh-anio', sel, [...anios.map((a) => [a, a]), ['todos', 'Todos']])}</div>` : '') + tabla, `<span class="muted small">${ver.length} ${ver.length === 1 ? 'apunte' : 'apuntes'}</span>`, true)}`;
}
// coste por año: una fila por año con cada tipo de gasto; el taller, además, en gráfica
function tablaAnual(gs, primeraCol, filas) {
  return `<div class="tbl-wrap"><table class="vh-tabla vh-anual"><thead><tr><th>${esc(primeraCol)}</th>${GCOL.map(([, t]) => `<th class="n">${t}</th>`).join('')}<th class="n">Total</th></tr></thead><tbody>${filas.map((f) => `<tr><td>${f.cab}</td>${GCOL.map(([k]) => `<td class="n ${k === 'taller' ? 'vh-fuerte' : ''}">${f.t[k] ? esc(eur.format(f.t[k])) : '<span class="muted">—</span>'}</td>`).join('')}<td class="n"><b>${esc(eur.format(f.t.total))}</b></td></tr>`).join('')}</tbody></table></div>`;
}
function tabCoste(v) {
  const gs = v.gastos || [], anios = [...new Set(gs.map(anioDe))].sort().reverse();
  if (!gs.length) return panel('Coste por año', vacio('Aún no hay facturas apuntadas de este vehículo. Apúntalas en «Facturas y gastos» y aquí verás el coste de cada año.'));
  const filas = anios.map((a) => ({ cab: `<b>${esc(a)}</b>`, t: sumar(gs.filter((g) => anioDe(g) === a)) })), asc = filas.slice().reverse();
  return panel('Coste por año · ' + e2(nombre(v)), `${columnas(asc.map((f, i) => ({ x: anios[anios.length - 1 - i], valor: Math.round(f.t.taller), tip: `${anios[anios.length - 1 - i]}: taller ${eur.format(f.t.taller)} · todo ${eur.format(f.t.total)}` })), 'Taller · mecánico por año (sin IVA)')}
    ${tablaAnual(gs, 'Año', filas)}<p class="muted small vh-nota">Importes sin IVA.</p>`, `<span class="agent">HEFESTO</span>`);
}
function detalle(v) {
  const edita = perm('vehiculos'), est = EST[v.estado] || EST.activo, doc = (r) => (v.docs || []).find((x) => x.ref === r), itv = doc('itv'), seg = doc('seguro');
  const tabs = [['avisos', 'Avisos y mantenimiento']].concat(edita ? [['gastos', 'Facturas y gastos'], ['coste', 'Coste por año']] : [], [['ficha', 'Ficha']]);
  if (!tabs.some((t) => t[0] === ui.vehTab)) ui.vehTab = 'avisos';
  const dato = (l, valor, sub, cls) => `<div class="vh-dato ${cls || ''}"><span class="l">${esc(l)}</span><span class="v">${valor}</span>${sub ? `<span class="d">${sub}</span>` : ''}</div>`;
  const hero = `<section class="vh-hero cristal ${peor(v)}" id="vh-det" aria-label="${e2(nombre(v))}">
      <div class="vh-cab">${placa(v, 'xl')}<div class="vh-tit"><h2>${e2(nombre(v))}</h2><p class="muted">${e2([[v.marca, v.modelo].filter(Boolean).join(' '), TIPO[v.tipo], COMB[v.combustible], v.anio].filter(Boolean).join(' · '))}</p></div><span class="vh-cab-e">${pill(est[0], est[1])}${v.tenencia !== 'propio' ? pill(TEN[v.tenencia], 'info') : ''}</span></div>
      <div class="vh-datos">${dato('Kilómetros', kmTxt(v.km), v.km_fecha ? 'leídos el ' + fF(v.km_fecha) : 'sin lectura')}${dato('Quién lo lleva', e2(v.conductor || '—'))}
        ${dato('ITV hasta', itv && itv.toca_fecha ? fF(itv.toca_fecha) : '—', itv ? esc(frase(Object.assign({ clase: 'doc' }, itv))) : '', itv ? nivel(itv.estado) : '')}${dato('Seguro hasta', seg && seg.toca_fecha ? fF(seg.toca_fecha) : '—', seg ? esc(frase(Object.assign({ clase: 'doc' }, seg))) : '', seg ? nivel(seg.estado) : '')}</div>
      <div class="quick vh-quick">
        ${v.estado !== 'baja' ? `<button type="button" id="vh-q-km" data-veh-acc="km" aria-expanded="${ui.vehAcc === 'km'}"><span class="btn round">${ICONO.km}</span><span class="lbl">Apuntar km</span></button>` : ''}
        ${edita ? `<button type="button" data-veh-tab="gastos"><span class="btn round">${ICONO.factura}</span><span class="lbl">Apuntar factura</span></button>` : ''}
        ${v.seguro_tel ? `<a href="tel:${e2(String(v.seguro_tel).replace(/[^0-9+]/g, ''))}"><span class="btn round">${ICO.tel}</span><span class="lbl">Asistencia</span></a>` : ''}
        <button type="button" data-veh-tab="ficha"><span class="btn round">${ICONO.ficha}</span><span class="lbl">Ficha</span></button></div>
      ${ui.vehAcc === 'km' ? `<form id="veh-km-form" class="vh-mini vh-km" data-id="${Number(v.id)}"><label>Km que marca ahora<input name="km" inputmode="numeric" required placeholder="${miles(v.km)}" autocomplete="off"></label>
        ${edita ? '<label class="vh-chk"><input type="checkbox" name="corregir">Corregir una lectura equivocada</label>' : ''}<button class="btn primary sm" type="submit" ${live.busy ? 'disabled' : ''}>Guardar km</button><button class="btn sm" type="button" data-veh-acc="">Cancelar</button>
        <span class="muted small">Los avisos por kilómetros dependen de esta cifra. También por WhatsApp: «ATLAS, la ${e2(mat(v.matricula))} tiene ${miles(num(v.km) + 350)} km».</span></form>` : ''}</section>`;
  const borrar = ui.vehBorrar === 'veh:' + v.id;
  const cuerpo = ui.vehTab === 'gastos' ? tabGastos(v) : ui.vehTab === 'coste' ? tabCoste(v)
    : ui.vehTab === 'ficha' ? panel('Ficha del vehículo', edita ? formVeh(v) + (!(v.gastos || []).length ? `<p class="vh-nota"><button class="btn sm ${borrar ? 'danger' : ''}" type="button" data-veh-del="${Number(v.id)}">${borrar ? '¿Borrar este vehículo? Toca otra vez' : 'Borrar (alta equivocada)'}</button></p>` : '<p class="muted small vh-nota">Para retirarlo, cambia su estado a «De baja»: deja de avisar y conserva sus facturas.</p>') : fichaLectura(v))
    : tabAvisos(v);
  return `${hero}<div class="seg-wrap">${segs('veh-tab', ui.vehTab, tabs)}</div>${cuerpo}`;
}
function costeFlota(vs) {
  const gs = gastosFlota(), anios = [...new Set(gs.map(anioDe))].sort().reverse(), hoy = hoyISO();
  if (!gs.length) return panel('Coste anual de la flota', vacio('Aún no hay facturas apuntadas. Abre un vehículo y usa «Apuntar factura»: aquí verás cada año lo que cuesta el mecánico.'));
  const sel = ui.vehAnio && anios.includes(ui.vehAnio) ? ui.vehAnio : anios[0], del = gs.filter((g) => anioDe(g) === sel), t = sumar(del), ant = sumar(gs.filter((g) => anioDe(g) === String(Number(sel) - 1)));
  const filas = vs.map((v) => ({ v, t: sumar((v.gastos || []).filter((g) => anioDe(g) === sel)) })).filter((f) => f.t.total > 0).sort((a, b) => b.t.total - a.t.total)
    .map((f) => ({ cab: `<button type="button" class="link vh-lnk" data-veh="${Number(f.v.id)}" data-veh-ir="coste">${placa(f.v, 'sm')} ${e2(nombre(f.v))}</button>`, t: f.t }));
  const porAnio = anios.slice(0, 6).reverse().map((a) => { const s = sumar(gs.filter((g) => anioDe(g) === a)); return { x: a, valor: Math.round(s.taller), tip: `${a}: taller ${eur.format(s.taller)} · todos los gastos ${eur.format(s.total)}` }; });
  const dif = t.taller - ant.taller;
  return `<div class="seg-wrap vh-anios">${segs('veh-anio', sel, anios.map((a) => [a, a]))}</div>
    <div class="ac-metricas vh-met"><div class="ac-tile cristal"><span class="l">Taller · mecánico en ${esc(sel)}</span><span class="v vh-hero-n">${esc(eur.format(t.taller))}</span><span class="d">${ant.total ? `${dif === 0 ? 'igual que' : (dif > 0 ? '↑ ' : '↓ ') + esc(eur.format(Math.abs(dif))) + (dif > 0 ? ' más que' : ' menos que')} en ${Number(sel) - 1} (${esc(eur.format(ant.taller))})` : 'Sin facturas del año anterior'}</span></div>
      <div class="ac-tile cristal"><span class="l">Todos los gastos en ${esc(sel)}</span><span class="v">${esc(eur.format(t.total))}</span><span class="d">${del.length} ${del.length === 1 ? 'factura' : 'facturas'} · sin IVA</span></div>
      <div class="ac-tile cristal"><span class="l">Por vehículo</span><span class="v">${esc(eur.format(filas.length ? t.total / filas.length : 0))}</span><span class="d">Media de ${filas.length} ${filas.length === 1 ? 'vehículo' : 'vehículos'} con gasto${sel === hoy.slice(0, 4) ? ' · año en curso' : ''}</span></div></div>
    ${panel('Coste del mecánico por año · toda la flota', columnas(porAnio, 'Taller · mecánico por año (sin IVA)'), '<span class="agent">HEFESTO</span>')}
    ${panel('Gastos de ' + esc(sel) + ' por vehículo', tablaAnual(del, 'Vehículo', filas.concat([{ cab: '<b>Toda la flota</b>', t }])) + '<p class="muted small vh-nota" style="padding:0 20px 14px">Importes sin IVA. Toca un vehículo para ver sus facturas.</p>', `<span class="muted small">${del.length} facturas</span>`, true)}`;
}
// Ajustes de los avisos (solo Dirección): con cuánta antelación saltan y si salen cada mañana por WhatsApp
function ajustesAvisos() {
  if (!R.esDireccion()) return '';
  const c = R.cfg(), wa = c.vehiculos_aviso_wa !== 'false', hayWa = !!(c.evolution_url && c.evolution_instancia && c.wa_destino_direccion);
  return `<details class="panel vh-ajustes"><summary>Ajustes de los avisos</summary><form id="veh-cfg-form" class="vh-mini">
      <label>Avisar con (km)<input name="vehiculos_aviso_km" inputmode="numeric" value="${miles(cfgN('vehiculos_aviso_km', 1000))}"></label>
      <label>Avisar con (días)<input name="vehiculos_aviso_dias" inputmode="numeric" value="${cfgN('vehiculos_aviso_dias', 30)}"></label>
      <label class="vh-chk"><input type="checkbox" name="vehiculos_aviso_wa" ${wa ? 'checked' : ''}>Enviar los avisos cada mañana al WhatsApp de Dirección</label>
      <button class="btn primary sm" type="submit" ${live.busy ? 'disabled' : ''}>Guardar ajustes</button>
      <span class="muted small" style="flex-basis:100%">ATLAS los envía a las 8:00, de lunes a sábado: cuando cambia algo y, si todo sigue igual, solo los lunes.${hayWa ? '' : ' Falta el «WhatsApp de Dirección» en Configuración.'} Necesita el flujo «R4 · Avisos diarios» publicado en n8n.</span></form></details>`;
}
views.vehiculos = () => {
  if (!perm('ver_vehiculos')) return panel('Vehículos', vacio('Tu rol no tiene acceso a los vehículos.'));
  const vs = vehiculos(), edita = perm('vehiculos');
  if (!edita) ui.vehVista = 'flota';
  const cab = `<div class="seg-wrap vh-top">${edita ? segs('veh-vista', ui.vehVista, [['flota', 'Flota y avisos'], ['coste', 'Coste anual']]) : '<span></span>'}${edita && !ui.vehNuevo ? '<button class="btn primary" type="button" id="vh-nuevo" data-veh-nuevo>+ Vehículo</button>' : ''}</div>`;
  if (ui.vehNuevo && edita) return `${liveBanner()}${panel('Nuevo vehículo', formVeh(null), '<span class="agent">HEFESTO</span>')}`;
  if (!vs.length) return `${liveBanner()}${panel('Vehículos de la empresa', `<div class="empty"><b>Aún no hay vehículos</b><p class="muted">Da de alta cada furgoneta o coche con su matrícula, sus kilómetros, la ITV y el seguro. La plataforma avisará sola de los cambios de aceite y filtros, de la ITV y del seguro, y sumará las facturas del taller de cada año.</p>${edita ? '<button class="btn primary" type="button" data-veh-nuevo>+ Dar de alta el primero</button>' : ''}</div>`)}`;
  const sel = vs.find((v) => v.id === ui.vehId) || vs.find((v) => num(v.vencidos)) || vs.find((v) => num(v.proximos)) || vs[0];
  ui.vehId = sel.id;
  return `${liveBanner()}${tarjetas(vs)}${cab}${ui.vehVista === 'coste' && edita ? costeFlota(vs) : `${panelAvisos()}<div class="vh-shell">${lista(vs, sel)}<div class="vh-det">${detalle(sel)}</div></div>${ajustesAvisos()}`}`;
};
R.INFO.vehiculos = 'Los vehículos de R4 con sus avisos: cambios de aceite y filtros, neumáticos, frenos, distribución (por kilómetros o por tiempo), ITV, seguro, impuesto y fin de renting. Apunta los km (también por WhatsApp a ATLAS) y las facturas del taller: verás cada año lo que cuesta el mecánico, por vehículo y de toda la flota.';

/* ---------- demostración: mismas operaciones que el servidor, en memoria ---------- */
R.demoHooks.push((p, d) => {
  if (!/^vehiculo_/.test(p.op || '')) return undefined;
  const vs = d.vehiculos, hoy = hoyISO(), kmN = (x) => { if (x === undefined || x === '' || x === null) return null; const y = String(x).trim().replace(/\s*km$/i, '').replace(/\s/g, ''); return Number(/^\d{1,3}(\.\d{3})+$/.test(y) ? y.replace(/\./g, '') : y); };
  // gemelo de r4_km_guarda(antes, ahora): devuelve el motivo o null
  const kmGuarda = (antes, ahora) => ahora < antes ? 'ya hay ' + miles(antes) + ' km apuntados y un cuentakilómetros no baja: revisa la cifra'
    : antes > 0 && ahora - antes > 150000 ? 'son ' + miles(ahora - antes) + ' km más que la última lectura (' + miles(antes) + '): revisa la cifra'
    : antes === 0 && ahora > 1500000 ? 'revisa los kilómetros' : null;
  const fin = (r) => { recalc(); return r || {}; }, v = vs.find((x) => x.id === Number(p.id || p.vehiculo_id)), planDe = (id) => { for (const x of vs) { const pl = (x.planes || []).find((y) => y.id === Number(id)); if (pl) return [x, pl]; } return []; };
  if (p.op === 'vehiculo_set') {
    const m = p.matricula ? String(p.matricula).toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
    if (m && (m.length < 4 || m.length > 12)) return { ok: false, error: 'la matrícula no parece correcta' };
    if (kmN(p.km) > 2000000) return { ok: false, error: 'revisa los kilómetros' };
    if (m && vs.some((x) => x.matricula === m && x.id !== Number(p.id))) return { ok: false, error: 'ya hay un vehículo con la matrícula ' + mat(m) };
    const campos = ['alias', 'marca', 'modelo', 'tipo', 'combustible', 'anio', 'bastidor', 'conductor', 'estado', 'tenencia', 'fecha_alta', 'itv_vence', 'seguro_cia', 'seguro_poliza', 'seguro_tel', 'seguro_vence', 'impuesto_vence', 'contrato_vence', 'notas'];
    if (!p.id) {
      if (m.length < 4) return { ok: false, error: 'indica la matrícula' };
      const n = { id: G.nid(), matricula: m, tipo: 'furgoneta', combustible: 'diesel', estado: 'activo', tenencia: 'propio', km: kmN(p.km) || 0, km_fecha: kmN(p.km) ? hoy : null, gastos: [], planes: [] };
      campos.forEach((k) => { if (p[k] !== undefined) n[k] = p[k] === '' ? null : p[k]; });
      const base = [['aceite', 15000, 12, 'motor'], ['filtro_aire', 30000, 24, 'motor'], ['filtro_combustible', 40000, 24, 'motor'], ['filtro_habitaculo', 15000, 12, 'cabina'], ['frenos', 30000, 24, 'cabina'], ['neumaticos', 40000, 60, 'todos'], ['distribucion', 120000, 60, 'motor']];
      n.planes = base.filter(([t, , , para]) => (n.tipo === 'remolque' ? para === 'todos' : n.tipo === 'maquinaria' ? t === 'aceite' : n.combustible === 'electrico' ? para !== 'motor' : true))
        .map(([t, km, meses]) => ({ id: G.nid(), tipo: t, nombre: t === 'frenos' ? 'Frenos: pastillas y líquido' : PLAN[t], cada_km: n.tipo === 'maquinaria' ? null : km, cada_meses: meses, ultimo_km: null, ultima_fecha: null, activo: true }));
      vs.push(n); ui.vehId = n.id; return fin({ id: n.id });
    }
    if (!v) return { ok: false, error: 'vehículo no encontrado' };
    if (m) v.matricula = m;
    campos.forEach((k) => { if (p[k] !== undefined) v[k] = p[k] === '' ? null : p[k]; });
    if (kmN(p.km) != null && kmN(p.km) !== v.km) { v.km = kmN(p.km); v.km_fecha = hoy; }
    return fin({ id: v.id });
  }
  if (p.op === 'vehiculo_del') { if (!v) return { ok: false, error: 'vehículo no encontrado' }; if ((v.gastos || []).length) return { ok: false, error: 'este vehículo tiene facturas apuntadas: márcalo como «De baja»' }; vs.splice(vs.indexOf(v), 1); ui.vehId = null; return fin(); }
  if (p.op === 'vehiculo_km') { const k = kmN(p.km), fecha = p.fecha || hoy;
    if (!v) return { ok: false, error: 'vehículo no encontrado' };
    if (fecha > hoy) return { ok: false, error: 'la fecha de la lectura no puede ser futura' };
    if (!Number.isInteger(k) || k > 2000000) return { ok: false, error: 'revisa los kilómetros' };
    if (!(p.corregir && perm('vehiculos'))) { const due = kmGuarda(v.km, k); if (due) return { ok: false, error: due }; }
    v.km = k; v.km_fecha = fecha; return fin({ id: v.id, km: k }); }
  if (p.op === 'vehiculo_plan_set') {
    if (p.ultima_fecha && p.ultima_fecha > hoy) return { ok: false, error: 'la fecha del último cambio no puede ser futura' };
    if (kmN(p.ultimo_km) > 2000000) return { ok: false, error: 'revisa los kilómetros' };
    if (!p.id) { if (!v) return { ok: false, error: 'vehículo no encontrado' }; if (!kmN(p.cada_km) && !Number(p.cada_meses)) return { ok: false, error: 'indica cada cuántos km o cada cuántos meses toca' };
      v.planes.push({ id: G.nid(), tipo: p.tipo || 'otro', nombre: p.nombre, cada_km: kmN(p.cada_km), cada_meses: Number(p.cada_meses) || null, ultimo_km: kmN(p.ultimo_km), ultima_fecha: p.ultima_fecha || null, activo: true }); return fin(); }
    const [, pl] = planDe(p.id); if (!pl) return { ok: false, error: 'aviso no encontrado' };
    if (p.nombre) pl.nombre = p.nombre;
    if (p.cada_km !== undefined) pl.cada_km = kmN(p.cada_km); if (p.cada_meses !== undefined) pl.cada_meses = Number(p.cada_meses) || null;
    if (!pl.cada_km && !pl.cada_meses) return { ok: false, error: 'indica cada cuántos km o cada cuántos meses toca' };
    if (p.ultimo_km !== undefined) pl.ultimo_km = kmN(p.ultimo_km); if (p.ultima_fecha !== undefined) pl.ultima_fecha = p.ultima_fecha || null;
    if (p.activo !== undefined) pl.activo = !!p.activo;
    return fin();
  }
  if (p.op === 'vehiculo_plan_del') { const [x, pl] = planDe(p.id); if (!pl) return { ok: false, error: 'aviso no encontrado' }; x.planes.splice(x.planes.indexOf(pl), 1); return fin(); }
  if (p.op === 'vehiculo_plan_hecho') { const [x, pl] = planDe(p.id); if (!pl) return { ok: false, error: 'aviso no encontrado' };
    const k = kmN(p.km) ?? x.km, fecha = p.fecha || hoy;
    if (fecha > hoy) return { ok: false, error: 'la fecha no puede ser futura' };
    if (!Number.isInteger(k) || k > 2000000) return { ok: false, error: 'revisa los kilómetros' };
    if (!perm('vehiculos')) { const due = k > x.km ? kmGuarda(x.km, k) : null; if (due) return { ok: false, error: due };
      if (k < (pl.ultimo_km || 0)) return { ok: false, error: 'ese aviso ya se hizo a los ' + miles(pl.ultimo_km) + ' km: el cambio nuevo no puede tener menos' }; }
    pl.ultimo_km = k; pl.ultima_fecha = fecha; if (k > x.km) { x.km = k; x.km_fecha = fecha; } return fin(); }
  if (p.op === 'vehiculo_gasto_add') {
    if (!v) return { ok: false, error: 'vehículo no encontrado' };
    const base = Number(String(p.base).replace(/\./g, '').replace(',', '.')) || Number(p.base) || 0, iva = p.iva_pct === undefined ? 21 : Number(p.iva_pct), fecha = p.fecha || hoy, k = kmN(p.km), ids = (p.planes || []).map(Number);
    if (fecha > hoy) return { ok: false, error: 'la fecha de la factura no puede ser futura' };
    if (k != null && (!Number.isInteger(k) || k > 2000000 || (k > v.km && kmGuarda(v.km, k)))) return { ok: false, error: 'revisa los kilómetros de la factura' };
    if (k != null && k < v.km - 2000 && v.km_fecha && fecha >= f10(v.km_fecha)) return { ok: false, error: 'la factura dice ' + miles(k) + ' km y el vehículo ya marcaba ' + miles(v.km) + ': revisa los km' };
    const hechos = v.planes.filter((pl) => ids.includes(pl.id));
    v.gastos.unshift({ id: G.nid(), fecha, tipo: p.tipo || 'taller', proveedor: p.proveedor || '', factura: p.factura || '', concepto: p.concepto, base, iva_pct: iva, total: Math.round(base * (100 + iva)) / 100, km: k, trabajos: hechos.map((pl) => pl.nombre), coste_id: p.a_costes ? -1 : null });
    v.gastos.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || b.id - a.id);
    hechos.forEach((pl) => { if (!pl.ultima_fecha || f10(pl.ultima_fecha) <= fecha) { pl.ultimo_km = k ?? (difDias(fecha, hoy) <= 7 ? v.km : null); pl.ultima_fecha = fecha; } });
    if (k != null && k > v.km) { v.km = k; v.km_fecha = fecha; }
    const adelante = (campo) => { if (!v[campo] || f10(v[campo]) < p.vence) v[campo] = p.vence; };   // una factura antigua no retrasa una fecha ya renovada
    if (p.vence) { if (p.tipo === 'itv') adelante('itv_vence'); if (p.tipo === 'seguro') adelante('seguro_vence'); if (p.tipo === 'impuesto') adelante('impuesto_vence'); }
    return fin();
  }
  if (p.op === 'vehiculo_gasto_del') { if (!vs.some((x) => (x.gastos || []).some((g) => g.id === Number(p.id)))) return { ok: false, error: 'factura no encontrada' };
    vs.forEach((x) => { x.gastos = (x.gastos || []).filter((g) => g.id !== Number(p.id)); }); return fin(); }
  return undefined;
});

/* ---------- eventos ---------- */
const volver = (id) => requestAnimationFrame(() => { const el = id && document.getElementById(id); if (el) el.focus({ preventScroll: true }); });
const cerrarEnLinea = () => { const id = ui.vehFoco; ui.vehAcc = null; ui.vehDoc = null; ui.vehHecho = null; ui.vehPlan = null; ui.vehBorrar = null; ui.vehFoco = null; render(); volver(id); };
const dosToques = (clave, hacer) => { if (ui.vehBorrar !== clave) { ui.vehBorrar = clave; render(); setTimeout(() => { if (ui.vehBorrar === clave) { ui.vehBorrar = null; render(); } }, 5000); return; } ui.vehBorrar = null; hacer(); };
const alDetalle = () => { const el = document.getElementById('vh-det'); if (el && window.matchMedia('(max-width: 1100px)').matches) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
view.addEventListener('click', (e) => {
  const t = e.target.closest('[data-veh],[data-veh-tab],[data-veh-vista],[data-veh-nuevo],[data-veh-cancelar],[data-veh-acc],[data-veh-doc],[data-plan-hecho],[data-plan-edit],[data-plan-del],[data-gasto-del],[data-veh-anio],[data-veh-del]');
  if (!t) return;
  const ds = t.dataset, limpiar = () => { ui.vehAcc = null; ui.vehDoc = null; ui.vehHecho = null; ui.vehPlan = null; ui.vehBorrar = null; };
  if (ds.veh !== undefined && !t.closest('form')) { limpiar(); ui.vehId = Number(ds.veh); ui.vehVista = 'flota'; if (ds.vehIr) ui.vehTab = ds.vehIr; ui.vehIA = null;
    if (location.hash !== '#vehiculos') { location.hash = '#vehiculos'; return; } render(); alDetalle(); return; }
  if (ds.vehTab) { limpiar(); ui.vehTab = ds.vehTab; render(); if (t.closest('.vh-quick')) { const s = view.querySelector('.vh-det .seg'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
  if (ds.vehVista) { limpiar(); ui.vehVista = ds.vehVista; ui.vehAnio = null; render(); return; }
  if (ds.vehNuevo !== undefined) { ui.vehNuevo = true; render(); const f = document.getElementById('vf-mat'); if (f) f.focus(); return; }
  if (ds.vehCancelar !== undefined) { ui.vehNuevo = false; render(); volver('vh-nuevo'); return; }
  // formularios en línea (km, fecha, «hecho», ajustar): uno abierto cada vez; al cerrarlo el foco vuelve al botón que lo abrió
  const abrir = (clave, valor, sel) => { const abierto = valor && ui[clave] !== valor;
    if (!abierto) return cerrarEnLinea();
    ui.vehAcc = null; ui.vehDoc = null; ui.vehHecho = null; ui.vehPlan = null; ui.vehBorrar = null; ui[clave] = valor; ui.vehFoco = t.id || ui.vehFoco; render();
    const f = view.querySelector(sel); if (f) { f.focus(); if (f.select && f.type !== 'date') f.select(); } };
  if (ds.vehAcc !== undefined) return abrir('vehAcc', ds.vehAcc, '#veh-km-form input[name="km"]');
  if (ds.vehDoc !== undefined) return abrir('vehDoc', ds.vehDoc, '#veh-doc-form input');
  if (ds.planHecho !== undefined) return abrir('vehHecho', Number(ds.planHecho) || null, '#veh-hecho-form input');
  if (ds.planEdit !== undefined) return abrir('vehPlan', Number(ds.planEdit) || null, `[data-plan="${Number(ds.planEdit)}"] #veh-plan-form input`);
  if (ds.planDel) return dosToques('plan:' + ds.planDel, () => { ui.vehPlan = null; act({ op: 'vehiculo_plan_del', id: Number(ds.planDel) }, 'Aviso quitado.'); });
  if (ds.gastoDel) return dosToques('gasto:' + ds.gastoDel, () => act({ op: 'vehiculo_gasto_del', id: Number(ds.gastoDel) }, 'Factura borrada (y su apunte en Costes). Los avisos y fechas que puso al día no cambian: ajústalos si hace falta.'));
  if (ds.vehDel) return dosToques('veh:' + ds.vehDel, () => { ui.vehId = null; act({ op: 'vehiculo_del', id: Number(ds.vehDel) }, 'Vehículo borrado.'); });
  if (ds.vehAnio) { ui.vehAnio = ds.vehAnio; render(); }
});
view.addEventListener('keydown', (e) => {   // Escape cierra el formulario en línea o el alta sin guardar
  if (e.key !== 'Escape' || !e.target.closest) return;
  if (e.target.closest('.vh-mini') && (ui.vehAcc || ui.vehDoc || ui.vehHecho || ui.vehPlan)) { e.preventDefault(); cerrarEnLinea(); }
  else if (e.target.closest('#veh-form') && ui.vehNuevo) { e.preventDefault(); ui.vehNuevo = false; render(); volver('vh-nuevo'); }
});
const fv = (fd, k) => { const x = fd.get(k); return x == null ? undefined : String(x).trim(); };
view.addEventListener('submit', async (e) => {
  const f = e.target; if (!/^veh-/.test(f.id || '')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const fd = new FormData(f), id = Number(f.dataset.id) || undefined;
  if (f.id === 'veh-form') {
    const p = { op: 'vehiculo_set', id }; ['matricula', 'alias', 'marca', 'modelo', 'tipo', 'combustible', 'anio', 'bastidor', 'conductor', 'km', 'estado', 'tenencia', 'fecha_alta', 'itv_vence', 'seguro_cia', 'seguro_poliza', 'seguro_tel', 'seguro_vence', 'impuesto_vence', 'contrato_vence', 'notas'].forEach((k) => { p[k] = fv(fd, k); });
    if (p.km === '') delete p.km; if (!id) { delete p.id; Object.keys(p).forEach((k) => p[k] === '' && delete p[k]); }
    const r = await act(p, id ? 'Ficha guardada.' : 'Vehículo dado de alta: indica cuándo se hizo cada mantenimiento por última vez.');
    if (!id && !(r && r.ok === false)) { ui.vehNuevo = false; const n = vehiculos().find((x) => x.matricula === String(p.matricula).toUpperCase().replace(/[^A-Z0-9]/g, '')); if (n) ui.vehId = n.id; ui.vehTab = 'avisos'; ui.vehVista = 'flota'; render(); }
    return;
  }
  if (f.id === 'veh-cfg-form') { const km = String(fv(fd, 'vehiculos_aviso_km') || '').replace(/[.\s]/g, ''), ds = String(fv(fd, 'vehiculos_aviso_dias') || '').trim();
    if (!/^\d{1,6}$/.test(km) || Number(km) > 100000 || !/^\d{1,3}$/.test(ds) || Number(ds) > 365) { toast('Indica los kilómetros (0 a 100.000) y los días (0 a 365) con números.'); return; }
    const r = await act({ op: 'set_config', config: { vehiculos_aviso_km: km, vehiculos_aviso_dias: ds, vehiculos_aviso_wa: fd.get('vehiculos_aviso_wa') ? 'true' : 'false' } }, 'Ajustes guardados: avisos recalculados.');
    if (!isLive()) { recalc(); render(); } return r; }
  // si algo falla, el aviso lo dice y el formulario sigue abierto con lo escrito; si sale bien, se cierra y el foco vuelve a su botón
  const guardar = async (p, ok) => { const r = await act(p, ok); if (r && r.ok !== false) cerrarEnLinea(); return r; };
  if (f.id === 'veh-km-form') { const p = { op: 'vehiculo_km', id, km: fv(fd, 'km') }; if (fd.get('corregir')) p.corregir = true; return guardar(p, 'Kilómetros apuntados: avisos recalculados.'); }
  if (f.id === 'veh-doc-form') return guardar({ op: 'vehiculo_set', id, [f.dataset.campo]: fv(fd, 'fecha') || '' }, 'Fecha guardada.');
  if (f.id === 'veh-hecho-form') return guardar({ op: 'vehiculo_plan_hecho', id, km: fv(fd, 'km'), fecha: fv(fd, 'fecha') }, 'Hecho: el aviso vuelve a contar desde esa fecha.');
  if (f.id === 'veh-plan-form') {
    const p = { op: 'vehiculo_plan_set', nombre: fv(fd, 'nombre'), cada_km: fv(fd, 'cada_km') || '', cada_meses: fv(fd, 'cada_meses') || '', ultimo_km: fv(fd, 'ultimo_km') || '', ultima_fecha: fv(fd, 'ultima_fecha') || '' };
    if (id) { p.id = id; p.activo = !!fd.get('activo'); } else { p.vehiculo_id = Number(f.dataset.veh); ['ultimo_km', 'ultima_fecha', 'cada_km', 'cada_meses'].forEach((k) => p[k] === '' && delete p[k]); }
    return id ? guardar(p, 'Aviso ajustado.') : act(p, 'Aviso añadido.');
  }
  if (f.id === 'veh-gasto-form') {
    const tipo = fv(fd, 'tipo'), p = { op: 'vehiculo_gasto_add', vehiculo_id: Number(f.dataset.veh), fecha: fv(fd, 'fecha'), tipo, proveedor: fv(fd, 'proveedor'), factura: fv(fd, 'factura'), concepto: fv(fd, 'concepto'), base: fv(fd, 'base'), iva_pct: fv(fd, 'iva_pct'), km: fv(fd, 'km') };
    if (tipo === 'taller' || tipo === 'neumaticos') p.planes = fd.getAll('planes').map(Number); else if (fv(fd, 'vence')) p.vence = fv(fd, 'vence');
    if (fd.get('a_costes')) p.a_costes = true;
    Object.keys(p).forEach((k) => (p[k] === '' || p[k] === undefined) && delete p[k]);
    // un aviso marcado como hecho en una factura de hace más de una semana necesita los km de aquel día (los de hoy no valen)
    if ((p.planes || []).length && !p.km && difDias(p.fecha || hoyISO(), hoyISO()) > 7) { toast('Indica los km que marcaba el vehículo ese día: los avisos cuentan desde ahí.'); const k = f.elements.km; if (k) k.focus(); return; }
    const r = await act(p, (p.planes || []).length ? 'Factura apuntada: los avisos marcados vuelven a contar.' : 'Factura apuntada.');
    if (r && r.ok !== false) { ui.vehIA = null; ui.vehAnio = null; render(); volver('vg-ok'); }
  }
});
// total con IVA mientras se escribe, campos según el tipo de gasto y lectura de la factura con IA
const numES = (s) => { let x = String(s || '').trim().replace(/\s|€/g, ''); x = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(x) ? x.replace(/\./g, '').replace(',', '.') : x.replace(',', '.'); return x === '' ? NaN : Number(x); };
function ajustarGasto(f) {
  if (!f) return;
  const tipo = f.elements.tipo.value, base = numES(f.elements.base.value), iva = Number(f.elements.iva_pct.value), out = f.querySelector('#vg-total');
  if (out) out.textContent = Number.isFinite(base) ? eur2.format(Math.round(base * (100 + iva)) / 100) : '—';
  f.querySelectorAll('[data-solo]').forEach((el) => { el.hidden = !el.dataset.solo.split(' ').includes(tipo); });
  const et = f.querySelector('[data-veh-vence]'); if (et) et.textContent = VENCE[tipo] || '';
}
view.addEventListener('input', (e) => { if (e.target.closest && e.target.closest('#veh-gasto-form') && e.target.matches('[data-veh-base],[data-veh-iva],[data-veh-gtipo]')) ajustarGasto(e.target.form); });
view.addEventListener('change', async (e) => {
  const t = e.target; if (!t.matches || !t.matches('[data-veh-ia]')) return;
  const file = t.files && t.files[0]; if (!file) return;
  if (file.size > 3.2 * 1024 * 1024 && !/^image\//.test(file.type)) { toast('El PDF pasa de 3 MB: envíalo como foto.'); t.value = ''; return; }
  ui.vehIA = { busy: true }; render();
  try {
    let d;
    if (!isLive()) { await new Promise((ok) => setTimeout(ok, 600)); d = { proveedor: 'Talleres Demo Llevant', fecha: hoyISO(), numero: 'T-26-0502', base_imponible: 312.4, iva: 65.6, total: 378, lineas: [{ concepto: 'Cambio de aceite y filtros', importe: 312.4 }] }; }
    else { const { tipo, datos } = await G.aBase64(file); const r = await R.api('/api/doc', { method: 'POST', body: JSON.stringify({ nombre: file.name.slice(0, 120), tipo, datos }) }); d = r.documento || r; }
    const base = num(d.base_imponible) || (num(d.total) ? Math.round(num(d.total) / 1.21 * 100) / 100 : 0), pct = base && num(d.iva) ? Math.round(num(d.iva) * 100 / base) : 21;
    ui.vehIA = { datos: { proveedor: d.proveedor || '', fecha: d.fecha || '', numero: d.numero || '', base: base ? String(base).replace('.', ',') : '', iva_pct: [0, 10, 21].includes(pct) ? String(pct) : '21', concepto: (d.lineas || []).map((l) => l.concepto).filter(Boolean).slice(0, 3).join(' · ').slice(0, 300) } };
  } catch (err) { ui.vehIA = { error: err.status === 404 || err.status === 502 ? 'El lector de facturas aún no está publicado en n8n («R4 · Documentos IA»): rellena los datos a mano.' : 'No se pudo leer: ' + err.message }; }
  render(); ajustarGasto(document.getElementById('veh-gasto-form'));
});
new MutationObserver(() => { const f = document.getElementById('veh-gasto-form'); if (f && !f.dataset.listo) { f.dataset.listo = '1'; ajustarGasto(f); } }).observe(view, { childList: true });
// lectura de las columnas del coste anual (ratón, dedo y teclado)
function leer(bar) {
  const plot = bar && bar.parentElement, caja = plot ? plot.querySelector('[data-vh-tipbox]') : null;
  view.querySelectorAll('[data-vh-tipbox]').forEach((c) => { if (c !== caja) c.hidden = true; });
  if (!caja) return;
  caja.textContent = bar.dataset.vhTip; caja.hidden = false;
  caja.style.left = Math.max(90, Math.min(plot.clientWidth - 90, bar.offsetLeft + bar.offsetWidth / 2)) + 'px';
}
view.addEventListener('pointerover', (e) => { const b = e.target.closest && e.target.closest('[data-vh-tip]'); if (b) leer(b); });
view.addEventListener('pointerout', (e) => { const b = e.target.closest && e.target.closest('[data-vh-tip]'); if (b && !b.contains(e.relatedTarget)) leer(null); });
view.addEventListener('focusin', (e) => { if (e.target.dataset && e.target.dataset.vhTip) leer(e.target); });
view.addEventListener('focusout', (e) => { if (e.target.dataset && e.target.dataset.vhTip) leer(null); });

R.V = { vehiculos, avisos, avisosDe, frase, mat, nombre, kmTxt, miles, calcular, AV, ICONO };
})();
