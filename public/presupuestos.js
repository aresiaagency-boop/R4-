/* R4 · Presupuestos v1.6
   Cómo hace R4 los presupuestos (Excel «mediciones» del arquitecto, serie R4-26083):
   - Serie R4-AANNN: AA = año en curso (26 → 27 en 2027), NNN correlativo que reinicia cada año.
   - Capítulos y subcapítulos (1 · 1.2) con memoria; partidas con código, unidad, texto largo y mediciones
     (uds × largo × ancho × alto = parcial; filas de % de incremento; reducciones en negativo).
   - Base de partidas con tres fuentes: R4 (50-60 propias), libro de precios de la construcción (una edición por año)
     y proyecto (partidas del arquitecto / aparejador / ingeniero para un cliente concreto).
   - Documento con el formato y el logo de R4: imprimir o guardar en PDF.
   Usa el puente window.R4 (app.js), R.G (gestion.js) y window.R4XLS (xls.js). */
(() => {
'use strict';
const R = window.R4; if (!R || !R.G) return;
const { views, live, act, panel, pill, e2, eur, eur2, toast, render, srcTag, liveBanner, isLive } = R;
const G = R.G, { perm, num, numES, opts, clienteOpts, segs, hoyISO, addDias, fmtD, EST_PRES, totalesPres, vacio } = G;
const D = () => R.D();
const DEMO = R.DEMO;
const view = document.getElementById('view');
const XLS = () => window.R4XLS;

const ui = { tab: 'lista', id: null, draft: null, cargando: false, sucio: false, pendiente: null, busy: false, det: new Set(), mem: new Set(), borrar: null,
  filtro: '', estado: '', busq: null, base: { fuente: 'r4', ref: null, q: '', res: null, cargando: false, abierta: null, nueva: false },
  imp: { med: null, lib: null }, doc: null, docOpt: { med: true, larga: true, faltas: false } };

/* ---------- utilidades ---------- */
const r2 = (x) => { const v = Math.round(Number((Math.abs(x) * 100).toFixed(6))) / 100; return x < 0 ? -v : v; };   // como round() de Postgres (mitad hacia fuera)
const r6 = (x) => Math.round(x * 1e6) / 1e6;
// 1.366,20 (separador de miles también con 4 cifras, como en el Excel de R4)
const fN = (v, d = 2) => num(v).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' });
const fQ = (v) => (v == null || v === '' ? '' : num(v).toLocaleString('es-ES', { maximumFractionDigits: 3, useGrouping: 'always' }));
const fE = (v) => fN(v) + ' €';
const vac = (v) => v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v));
const nOrU = (v) => { if (vac(v)) return undefined; const n = typeof v === 'number' ? v : numES(v); return Number.isFinite(n) ? n : undefined; };
const parcial = (m) => { const f = [m.n, m.l, m.a, m.h].filter((x) => !vac(x)); return f.length ? r6(f.reduce((a, x) => a * num(x), 1)) : (vac(m.p) ? null : num(m.p)); };
const sumaMed = (ms) => r6((ms || []).reduce((a, m) => a + num(parcial(m)), 0));
// Fila de % «automática»: su base (largo) es la suma de todas las líneas anteriores, como en el Excel de R4
function recalcPct(l) { let acc = 0; for (const m of l.mediciones) { if (m.pct != null && m.auto) m.l = r6(acc); acc = r6(acc + num(parcial(m))); } }
const importe = (l) => r2(num(l.cantidad) * num(l.precio));
const subCap = (c) => r2((c.lineas || []).reduce((a, l) => a + importe(l), 0));
const nivel = (n) => Math.max(1, String(n || '').split('.').filter(Boolean).length);
const raizDe = (n) => String(n || '').split('.')[0];
const cfg = (k, d) => { const v = (D().config || {})[k]; return v == null || v === '' ? d : v; };
const cfgN = (k, d) => { const n = numES(cfg(k, '')); return Number.isFinite(n) ? n : d; };
const editable = () => !!ui.draft && perm('presupuestos') && ['borrador', 'enviado'].includes(ui.draft.estado || 'borrador');
const FUENTE = { r4: ['Base R4', 'ok'], libro: ['Libro', 'info'], proyecto: ['Proyecto', 'acc'] };
const sinTildes = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const empresaCfg = () => Object.fromEntries(['nombre', 'cif', 'direccion', 'telefonos', 'email', 'web'].map((k) => [k, cfg('empresa_' + k, '')]));
const ORIGEN = { xls: 'Mediciones · Excel', bc3: 'Mediciones · BC3', atlas: 'Por WhatsApp (ATLAS)', plataforma: 'Plataforma' };

/* ---------- modelo del borrador ---------- */
function normLinea(l) {
  const ms = (l.mediciones || []).map((m) => { const o = {}; if (m.t) o.t = String(m.t); ['n', 'l', 'a', 'h', 'p', 'pct'].forEach((k) => { const v = nOrU(m[k]); if (v !== undefined) o[k] = v; }); return o; });
  let acc = 0; ms.forEach((m) => { if (m.pct != null && m.a == null && m.h == null && Math.abs(num(m.l) - acc) < 0.0015) m.auto = true; acc = r6(acc + num(parcial(m))); });
  const cant = num(l.cantidad);
  return { partida_id: l.partida_id || null, codigo: l.codigo || '', descripcion: l.descripcion || '', descripcion_larga: l.descripcion_larga || '', unidad: l.unidad || 'ud',
    cantidad: cant, precio: num(l.precio), material_pct: num(l.material_pct), jornadas_ud: num(l.jornadas_ud), mediciones: ms, manual: !ms.length || Math.abs(sumaMed(ms) - cant) > 0.0005 };
}
function normalizar(p) {
  const caps = (p.capitulos || []).map((c) => ({ numero: String(c.numero || ''), titulo: c.titulo || '', memoria: c.memoria || '', faltas: c.faltas || '', lineas: (c.lineas || []).map(normLinea) }));
  const sueltas = (p.sueltas || []).concat(p.lineas || []);
  if (sueltas.length) caps.push({ numero: String(caps.length + 1), titulo: '', memoria: '', faltas: '', lineas: sueltas.map(normLinea) });
  return { id: p.id || null, codigo: p.codigo || '', titulo: p.titulo || '', cliente_id: p.cliente_id || '', cliente_nombre: p.cliente_nombre || '', cliente_empresa: p.cliente_empresa || '',
    ubicacion: p.ubicacion || '', cabecera: p.cabecera || '', autor: p.autor || '', fecha: String(p.fecha || hoyISO()).slice(0, 10),
    ajuste_pct: num(p.ajuste_pct), gg_pct: num(p.gg_pct), bi_pct: num(p.bi_pct), iva_pct: vac(p.iva_pct) ? cfgN('presupuesto_iva', 21) : num(p.iva_pct),
    validez_dias: num(p.validez_dias) || cfgN('presupuesto_validez', 30), condiciones: p.condiciones == null ? '' : p.condiciones, notas: p.notas || '',
    estado: p.estado || 'borrador', obra_id: p.obra_id || null, origen: p.origen || 'plataforma', empresa: p.empresa || null, registrar_partidas: false, capitulos: caps };
}
const nuevoBorrador = () => normalizar({ codigo: D().serie_siguiente || '', estado: 'borrador', cabecera: 'PRESUPUESTO', capitulos: [{ numero: '1', titulo: '', lineas: [] }],
  condiciones: cfg('presupuesto_condiciones', ''), gg_pct: cfgN('presupuesto_gg', 0), bi_pct: cfgN('presupuesto_bi', 0), iva_pct: cfgN('presupuesto_iva', 21), validez_dias: cfgN('presupuesto_validez', 30) });
const limpia = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
const sinNulos = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
function payload(x) {   // los textos van aunque estén vacíos: así se puede borrar un campo
  return sinNulos({ op: 'presupuesto_set', id: x.id || undefined, codigo: x.id || !x.codigoManual ? undefined : (String(x.codigo || '').trim() || undefined), titulo: String(x.titulo || '').trim(),
    cliente_id: x.cliente_id || (x.id ? '' : undefined),
    ubicacion: x.ubicacion, cabecera: x.cabecera, autor: x.autor, fecha: /^\d{4}-\d{2}-\d{2}$/.test(x.fecha || '') ? x.fecha : undefined, ajuste_pct: num(x.ajuste_pct), gg_pct: num(x.gg_pct), bi_pct: num(x.bi_pct),
    iva_pct: num(x.iva_pct), validez_dias: Math.min(365, Math.max(1, Math.round(num(x.validez_dias) || 30))), condiciones: x.condiciones, notas: x.notas,
    origen: x.id ? undefined : x.origen, registrar_partidas: x.registrar_partidas || undefined,
    capitulos: x.capitulos.map((c) => ({ numero: c.numero, titulo: c.titulo, memoria: c.memoria, faltas: c.faltas,
      lineas: c.lineas.filter((l) => String(l.descripcion).trim()).map((l) => sinNulos({ partida_id: l.partida_id || undefined, codigo: l.codigo, descripcion: l.descripcion, descripcion_larga: l.descripcion_larga,
        unidad: l.unidad, cantidad: r6(num(l.cantidad)), precio: num(l.precio), material_pct: num(l.material_pct), jornadas_ud: num(l.jornadas_ud),
        mediciones: l.mediciones.length ? l.mediciones.map((m) => limpia({ t: m.t, n: m.n, l: m.l, a: m.a, h: m.h, p: parcial(m) ?? undefined, pct: m.pct })) : undefined })) })) });
}

/* ---------- datos: API real o demostración ---------- */
async function llamar(p) {
  if (!isLive()) { const r = demoHook(p, DEMO); if (r && r.ok === false) throw new Error(r.error); G.recalcDemo(); return r || {}; }
  try { return await R.api('/api/r4', { method: 'POST', body: JSON.stringify(p) }); }
  catch (e) { if (e.status === 401) { toast('Tu acceso ha cambiado: vuelve a entrar.'); setTimeout(() => location.reload(), 1500); } throw e; }
}
const paraCliente = (p) => { const x = JSON.parse(JSON.stringify(p)); delete x.notas; delete x.origen; (x.capitulos || []).forEach((c) => { c.faltas = null; (c.lineas || []).forEach((l) => { delete l.material_pct; delete l.jornadas_ud; delete l.partida_id; }); }); return x; };
async function obtener(id) {
  if (!isLive()) {
    const p = DEMO.presupuestos.find((x) => String(x.id) === String(id)); if (!p) throw new Error('presupuesto no encontrado');
    const c = R.clientesDe(DEMO).find((y) => String(y.id) === String(p.cliente_id)) || {};
    const x = JSON.parse(JSON.stringify({ ...p, cliente_nombre: c.nombre, cliente_empresa: c.empresa, empresa: empresaCfg() }));
    return R.esCliente() ? paraCliente(x) : x;
  }
  return (await llamar({ op: 'presupuesto_get', id: Number(id) })).presupuesto;
}
async function abrir(id) {
  ui.tab = 'lista'; ui.busq = null; ui.borrar = null; ui.pendiente = null; ui.det = new Set(); ui.mem = new Set();
  if (id === 'nuevo') { ui.id = 'nuevo'; ui.draft = nuevoBorrador(); ui.sucio = false; return; }
  const mismo = String(ui.id) === String(id); ui.id = id; if (!mismo) ui.draft = null; ui.cargando = true;
  try { const p = await obtener(id); if (String(ui.id) !== String(id)) return; ui.draft = normalizar(p); ui.sucio = false; }
  catch (e) { toast('No se pudo abrir el presupuesto: ' + e.message); ui.id = null; ui.draft = null; }
  ui.cargando = false; render();
}
async function guardar() {
  const x = ui.draft; if (!x || ui.busy) return;
  if (!String(x.titulo).trim()) { toast('Pon el título de la obra o trabajo.'); const f = document.getElementById('pp-titulo'); if (f) f.focus(); return; }
  const vacias = x.capitulos.reduce((a, c) => a + c.lineas.filter((l) => !String(l.descripcion).trim()).length, 0);
  ui.busy = true; render();
  try {
    const r = await llamar(payload(x));
    ui.sucio = false; ui.pendiente = null; ui.busy = false;
    toast(`Presupuesto ${r.codigo || x.codigo} guardado · ${eur2.format(num((r.totales || totalesPres(x)).total_con_iva))} IVA incl.${vacias ? ` · ${vacias} partida${vacias > 1 ? 's' : ''} sin descripción no se guardaron` : ''}`);
    if (isLive()) await R.loadData(true);
    await abrir(r.id || x.id);
  } catch (e) { ui.busy = false; toast('No se pudo guardar: ' + e.message); render(); }
}

/* ---------- 04 Presupuestos ---------- */
views.presupuestos = () => {
  if (!perm('ver_presupuestos')) return panel('Presupuestos', vacio('Tu rol no tiene acceso a presupuestos.'));
  if (ui.modo !== isLive()) { ui.modo = isLive(); Object.assign(ui, { id: null, draft: null, auto: false, sucio: false, pendiente: null, busq: null }); ui.base.res = null; }
  const tabs = [['lista', 'Presupuestos'], ['base', 'Base de partidas'], perm('presupuestos') || perm('precios') ? ['importar', 'Importar'] : null, perm('config') ? ['ajustes', 'Documento y serie'] : null].filter(Boolean);
  if (!tabs.some((t) => t[0] === ui.tab)) ui.tab = 'lista';
  const cuerpo = ui.tab === 'base' ? vistaBase() : ui.tab === 'importar' ? vistaImportar() : ui.tab === 'ajustes' ? vistaAjustes() : vistaLista();
  return `${liveBanner()}<div class="seg-wrap">${segs('p-tab', ui.tab, tabs)}</div>${cuerpo}`;
};

function filasLista() {
  const q = sinTildes(ui.filtro), ps = (D().presupuestos || []).filter((p) => (!ui.estado || p.estado === ui.estado)
    && (!q || sinTildes([p.codigo, p.titulo, p.cliente_nombre, p.ubicacion].join(' ')).includes(q)));
  return ps.map((p) => { const e = EST_PRES[p.estado] || [p.estado, '']; const t = p.totales || {};
    return `<button class="crm-row pp-row" type="button" aria-selected="${String(p.id) === String(ui.id)}" data-p-sel="${p.id}"><span class="pp-row-a"><span class="codigo pp-serie">${e2(p.codigo)}</span>${pill(e[0], e[1])}<b class="pp-row-t mono">${eur.format(num(t.total_con_iva ?? t.total))}</b></span><span class="nm">${e2(p.titulo)}</span><span class="sb">${e2(p.cliente_nombre || 'Sin cliente')} · ${fmtD(p.fecha || p.created_at)}${p.origen && p.origen !== 'plataforma' ? ' · ' + e2(ORIGEN[p.origen] || p.origen) : ''}</span></button>`; }).join('')
    || `<p class="muted" style="padding:16px">${(D().presupuestos || []).length ? 'Ningún presupuesto coincide.' : 'Sin presupuestos todavía.'}</p>`;
}
function vistaLista() {
  if (!ui.id && !ui.auto && (D().presupuestos || [])[0]) { ui.auto = true; abrir(D().presupuestos[0].id); }
  const nuevo = perm('presupuestos');
  return `<div class="crm-shell pp-shell">
    <section class="panel crm-list"><header><h2>Presupuestos</h2><div class="meta">${nuevo ? '<button class="btn primary" type="button" data-p-nuevo>+ Nuevo</button>' : ''}</div></header><div class="body flush">
      <div class="pp-filtros"><input type="search" id="p-filtro" value="${e2(ui.filtro)}" placeholder="Nº, obra o cliente" aria-label="Buscar presupuesto"><select id="p-estado" aria-label="Estado">${opts([['', 'Todos'], ...Object.entries(EST_PRES).map(([k, v]) => [k, v[0]])], ui.estado)}</select></div>
      <div role="listbox" aria-label="Presupuestos" id="p-lista">${filasLista()}</div>
      ${nuevo ? `<p class="muted small pp-ayuda">Siguiente nº: <b class="mono">${e2(D().serie_siguiente || '—')}</b> · <button class="link" type="button" data-p-tab="importar">Importar mediciones del arquitecto (Excel o BC3)</button></p>` : ''}
    </div></section>
    <div class="pp-main">${editor()}</div></div>`;
}

/* ---------- editor ---------- */
function editor() {
  if (ui.cargando && !ui.draft) return panel('Presupuesto', '<p class="muted" style="margin:0">Cargando…</p>');
  const x = ui.draft;
  if (!x) return panel('Presupuesto', vacio(perm('presupuestos') ? 'Elige un presupuesto o crea uno nuevo.' : 'Elige un presupuesto de la lista.'));
  const ed = editable(), dis = ed ? '' : 'disabled', t = totalesPres(x), e = EST_PRES[x.estado] || [x.estado, ''];
  const pend = ui.pendiente !== null ? `<div class="callout pp-pend">${pill('Cambios sin guardar', 'warn')} <span>¿Qué hacemos con los cambios de <b>${e2(x.codigo)}</b>?</span> <button class="btn primary" type="button" data-p-guardar>Guardar</button> <button class="btn" type="button" data-p-descartar>Descartar</button> <button class="btn" type="button" data-p-seguir>Seguir editando</button></div>` : '';
  const acciones = [
    ed && `<button class="btn primary" type="button" data-p-guardar ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Guardando…' : 'Guardar'}</button>`,
    `<button class="btn" type="button" data-p-doc>Documento R4</button>`,
    perm('presupuestos') && x.id && `<button class="btn" type="button" data-p-dup>Duplicar</button>`,
    x.id && x.estado === 'borrador' && perm('presupuestos') && `<button class="btn" type="button" data-p-estado="enviado">Marcar enviado</button>`,
    x.id && ['borrador', 'enviado'].includes(x.estado) && perm('aprobar') && `<label class="small muted pp-ini">Inicio <input type="date" id="pp-ini" value="${addDias(hoyISO(), 7)}"></label><button class="btn primary" type="button" data-p-estado="aceptado">Aceptar y abrir obra</button>`,
    x.id && ['borrador', 'enviado'].includes(x.estado) && perm('presupuestos') && `<button class="btn" type="button" data-p-estado="rechazado">Rechazado</button>`,
    x.id && x.estado === 'rechazado' && perm('presupuestos') && `<button class="btn" type="button" data-p-estado="borrador">Volver a borrador</button>`,
    x.obra_id && `<button class="btn" type="button" data-go-obra="${x.obra_id}">Ver obra ${e2(x.codigo)}</button>`
  ].filter(Boolean).join('');
  const datos = `<div class="pp-datos">
      <label>Nº de presupuesto<input id="pp-codigo" data-pd="codigo" value="${e2(x.codigo)}" ${x.id || !ed ? 'disabled' : ''} class="mono" placeholder="${e2(D().serie_siguiente || 'R4-AANNN')}"></label>
      <label>Fecha<input type="date" data-pd="fecha" value="${e2(x.fecha)}" ${dis}></label>
      <label>Validez (días)<input data-pd="validez_dias" value="${e2(x.validez_dias)}" inputmode="numeric" ${dis}></label>
      <label class="w2">Obra / trabajo<input id="pp-titulo" data-pd="titulo" value="${e2(x.titulo)}" ${dis} placeholder="Reparación de forjado de garaje" required></label>
      <label>Cliente<select data-pd="cliente_id" ${dis}>${clienteOpts(x.cliente_id)}</select></label>
      <label class="w2">Ubicación<input data-pd="ubicacion" value="${e2(x.ubicacion)}" ${dis}></label>
      <label>Mediciones de<input data-pd="autor" value="${e2(x.autor)}" ${dis} placeholder="Arquitecto / aparejador / ingeniero"></label>
      <label class="w3">Título del documento<input data-pd="cabecera" value="${e2(x.cabecera)}" ${dis} placeholder="PRESUPUESTO · MEDICIONES PARA REPARACIÓN DE…"></label>
      <label class="w3">Notas internas (no salen en el documento)<input data-pd="notas" value="${e2(x.notas)}" ${dis}></label></div>`;
  return `${pend}<div class="pp-barra" id="pp-barra">${barraHTML(x, t)}</div>
    ${panel(`Presupuesto <span class="mono">${e2(x.codigo || 'nuevo')}</span>`, `<div class="row pp-acciones">${acciones}</div>${datos}`,
      `${pill(e[0], e[1])}${x.origen && x.origen !== 'plataforma' ? pill(ORIGEN[x.origen] || x.origen) : ''}<span id="pp-sucio">${ui.sucio ? pill('Sin guardar', 'warn') : ''}</span>`)}
    ${x.capitulos.map((c, ci) => capHTML(c, ci, ed)).join('')}
    ${ed ? `<div class="row pp-capadd"><button class="btn" type="button" data-p-cap-add>+ Capítulo</button><button class="btn" type="button" data-p-cap-add="sub">+ Subcapítulo</button><button class="btn" type="button" data-p-renum title="Códigos 1.1, 1.2… según su capítulo">Renumerar partidas</button></div>` : ''}
    ${totalesHTML(x, t, ed)}`;
}
const barraHTML = (x, t) => `<span class="mono pp-b-serie">${e2(x.codigo || 'nuevo')}</span><span>PEM <b id="pb-pem">${eur2.format(t.pem)}</b></span><span>Base <b id="pb-base">${eur2.format(t.base)}</b></span><span class="big">Total <b id="pb-total">${eur2.format(t.total_con_iva)}</b> <span class="muted small">IVA incl.</span></span><span class="pp-b-acc">${editable() ? `<button class="btn sm primary" type="button" data-p-guardar ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Guardando…' : 'Guardar'}</button>` : ''}<button class="btn sm" type="button" data-p-doc>Documento</button></span>`;
function capHTML(c, ci, ed) {
  const dis = ed ? '' : 'disabled', n = nivel(c.numero), memAb = ui.mem.has(ci);
  const borrando = ui.borrar === 'c' + ci;
  return `<section class="panel pp-cap n${Math.min(n, 3)}" id="pc-${ci}">
    <header class="pp-cap-h"><span class="pp-cap-k">${n === 1 ? 'Capítulo' : 'Subcapítulo'}</span>
      <input class="pp-num mono" data-pc="${ci}" data-k="numero" value="${e2(c.numero)}" ${dis} aria-label="Número">
      <input class="pp-tit" data-pc="${ci}" data-k="titulo" value="${e2(c.titulo)}" ${dis} placeholder="Título del capítulo" aria-label="Título del capítulo">
      <b class="pp-sub mono" id="pc-sub-${ci}">${fE(subCap(c))}</b>
      <span class="pp-acc"><button class="btn sm" type="button" data-p-cap-mem="${ci}" aria-pressed="${memAb}">Memoria${c.memoria ? ' ·' : ''}${c.faltas ? ' falta' : ''}</button>${ed ? `<button class="btn sm" type="button" data-p-cap-up="${ci}" aria-label="Subir capítulo">↑</button><button class="btn sm" type="button" data-p-cap-down="${ci}" aria-label="Bajar capítulo">↓</button><button class="btn sm ${borrando ? 'danger' : ''}" type="button" data-p-cap-del="${ci}">${borrando ? '¿Borrar? Toca otra vez' : '×'}</button>` : ''}</span></header>
    <div class="body flush">
      ${memAb ? `<div class="pp-memo"><label>Memoria del capítulo<textarea data-pc="${ci}" data-k="memoria" rows="${Math.min(10, 2 + String(c.memoria).split('\n').length)}" ${dis}>${e2(c.memoria)}</textarea></label>
        <label>Falta por incluir <span class="muted small">(nota interna; sale en el documento solo si lo eliges)</span><textarea data-pc="${ci}" data-k="faltas" rows="2" ${dis}>${e2(c.faltas)}</textarea></label></div>`
        : c.memoria ? `<p class="pp-memo-prev">${e2(c.memoria.slice(0, 220))}${c.memoria.length > 220 ? '…' : ''}</p>` : ''}
      ${c.lineas.length ? `<div class="tbl-wrap"><table class="pp-tbl"><thead><tr><th>Código</th><th>Ud</th><th>Partida</th><th class="n">Cantidad</th><th class="n">Precio</th><th class="n">Importe</th><th></th></tr></thead><tbody>
        ${c.lineas.map((l, li) => lineaHTML(l, ci, li, ed)).join('')}</tbody></table></div>` : `<p class="muted small" style="margin:10px 16px">${n === 1 && x2(ci) ? 'Las partidas están en sus subcapítulos.' : 'Sin partidas.'}</p>`}
      ${ed ? `<div class="row pp-add"><button class="btn" type="button" data-p-buscar="${ci}">+ Partida de la base</button><button class="btn" type="button" data-p-lin-add="${ci}">+ Partida en blanco</button></div>` : ''}
      ${ui.busq && ui.busq.ci === ci ? buscadorHTML() : ''}
    </div></section>`;
}
const x2 = (ci) => { const cs = ui.draft.capitulos, c = cs[ci]; return cs.some((o, i) => i !== ci && String(o.numero).startsWith(String(c.numero) + '.')); };
function lineaHTML(l, ci, li, ed) {
  const dis = ed ? '' : 'disabled', k = ci + '.' + li, det = ui.det.has(k), borrando = ui.borrar === 'l' + k;
  const nm = l.mediciones.length;
  return `<tr class="pp-l${det ? ' abierta' : ''}" id="pl-${ci}-${li}">
    <td><input class="pp-cod mono" data-pl="${k}" data-k="codigo" value="${e2(l.codigo)}" ${dis} aria-label="Código"></td>
    <td><input class="pp-ud" data-pl="${k}" data-k="unidad" value="${e2(l.unidad)}" ${dis} aria-label="Unidad"></td>
    <td class="pp-desc"><input data-pl="${k}" data-k="descripcion" value="${e2(l.descripcion)}" ${dis} aria-label="Descripción" placeholder="Descripción de la partida">
      <button class="pp-mini" type="button" data-p-lin-det="${k}" aria-expanded="${det}">${nm ? (nm === 1 ? '1 medición' : nm + ' mediciones') : 'Mediciones'}${l.descripcion_larga ? ' · texto' : ''} ${det ? '▴' : '▾'}</button>${l.partida_id ? '<span class="pp-tag">base</span>' : ''}</td>
    <td class="n"><span class="pp-cant"><input class="in-n" id="pl-cant-${ci}-${li}" data-pl="${k}" data-k="cantidad" value="${fQ(l.cantidad)}" ${dis} aria-label="Cantidad" title="Admite 3x3,20">${nm ? (l.manual ? (ed ? `<button class="pp-mini" type="button" data-p-lin-auto="${k}" title="Usar la suma de las mediciones">∑</button>` : '') : '<span class="pp-sum" title="Suma de mediciones">∑</span>') : ''}</span></td>
    <td class="n"><input class="in-n" data-pl="${k}" data-k="precio" value="${l.precio ? fN(l.precio) : ''}" placeholder="—" ${dis} aria-label="Precio"></td>
    <td class="n mono" id="pl-imp-${ci}-${li}">${fE(importe(l))}</td>
    <td class="pp-acc">${ed ? `<button class="btn sm ${borrando ? 'danger' : ''}" type="button" data-p-lin-del="${k}" aria-label="Quitar partida">${borrando ? '¿Quitar?' : '×'}</button>` : ''}</td></tr>
    ${det ? `<tr class="pp-det"><td colspan="7"><label class="pp-larga">Texto de la partida<textarea data-pl="${k}" data-k="descripcion_larga" rows="${Math.min(9, 2 + Math.ceil(String(l.descripcion_larga).length / 120))}" ${dis}>${e2(l.descripcion_larga)}</textarea></label>
      ${medicionesHTML(l, ci, li, ed)}
      ${ed ? `<div class="row pp-linacc"><button class="btn sm" type="button" data-p-lin-up="${k}">↑ Subir</button><button class="btn sm" type="button" data-p-lin-down="${k}">↓ Bajar</button>${perm('precios') && !l.partida_id ? `<button class="btn sm" type="button" data-p-lin-r4="${k}" title="Para reutilizarla en otros presupuestos y en ATLAS">★ Guardar en la base R4</button>` : ''}</div>` : ''}
      ${perm('precios') ? `<div class="pp-int"><label>% material <input class="in-n" data-pl="${k}" data-k="material_pct" value="${fQ(l.material_pct)}" ${dis}></label><label>Jornadas por ud <input class="in-n" data-pl="${k}" data-k="jornadas_ud" value="${fQ(l.jornadas_ud)}" ${dis}></label><span class="muted small">Datos internos para costes y planning.</span></div>` : ''}</td></tr>` : ''}`;
}
function medicionesHTML(l, ci, li, ed) {
  const dis = ed ? '' : 'disabled';
  const filas = l.mediciones.map((m, mi) => { const k = `${ci}.${li}.${mi}`, p = parcial(m); return `<tr>
    <td><input data-pm="${k}" data-k="t" value="${e2(m.t || '')}" ${dis} aria-label="Comentario"></td>
    <td class="n">${m.pct != null ? `<span class="pp-pct"><input class="in-n" data-pm="${k}" data-k="pct" value="${fQ(m.pct)}" ${dis} aria-label="Porcentaje"> %</span>` : `<input class="in-n" data-pm="${k}" data-k="n" value="${fQ(m.n)}" ${dis} aria-label="Unidades">`}</td>
    ${['l', 'a', 'h'].map((c) => `<td class="n"><input class="in-n${c === 'l' && m.pct != null && m.auto ? ' pp-auto' : ''}" data-pm="${k}" data-k="${c}" value="${fQ(m[c])}" ${dis} aria-label="${c === 'l' && m.pct != null ? 'Base del porcentaje' : { l: 'Largo', a: 'Ancho', h: 'Alto' }[c]}" ${c === 'l' && m.pct != null && m.auto ? 'title="Suma de las líneas anteriores (se recalcula sola)"' : ''}></td>`).join('')}
    <td class="n mono" id="pm-p-${ci}-${li}-${mi}">${p == null ? '' : fQ(p)}</td><td>${ed ? `<button class="btn sm" type="button" data-p-med-del="${k}" aria-label="Quitar línea">×</button>` : ''}</td></tr>`; }).join('');
  return `<div class="tbl-wrap"><table class="pp-med"><thead><tr><th>Comentario</th><th class="n">Uds / %</th><th class="n">Largo</th><th class="n">Ancho</th><th class="n">Alto</th><th class="n">Parcial</th><th></th></tr></thead>
    <tbody>${filas || '<tr><td colspan="7" class="muted small">Sin líneas de medición: la cantidad se escribe a mano.</td></tr>'}</tbody>
    <tfoot><tr><td colspan="5">${ed ? `<button class="btn sm" type="button" data-p-med-add="${ci}.${li}">+ Línea</button> <button class="btn sm" type="button" data-p-med-pct="${ci}.${li}" title="Incremento sobre la suma de las líneas anteriores">+ % incremento</button>` : ''}</td><td class="n mono"><b id="pm-sum-${ci}-${li}">${fQ(sumaMed(l.mediciones))}</b></td><td></td></tr></tfoot></table></div>`;
}
function totalesHTML(x, t, ed) {
  const dis = ed ? '' : 'disabled';
  const ivas = [...new Set([21, 10, 4, 0, num(x.iva_pct)])].sort((a, b) => b - a);
  return panel('Resumen económico', `<div class="pp-totgrid"><table class="pp-tot"><tbody>
    <tr><th>Presupuesto de ejecución material (PEM)</th><td class="mono" id="pt-pem">${fE(t.pem)}</td></tr>
    <tr><th>Ajuste por condiciones de ejecución <input class="in-n in-pct" data-pd="ajuste_pct" value="${fQ(x.ajuste_pct)}" ${dis} aria-label="Ajuste %"> %</th><td class="mono" id="pt-aj">${fE(t.ajuste)}</td></tr>
    <tr><th>Gastos generales <input class="in-n in-pct" data-pd="gg_pct" value="${fQ(x.gg_pct)}" ${dis} aria-label="Gastos generales %"> %</th><td class="mono" id="pt-gg">${fE(t.gg)}</td></tr>
    <tr><th>Beneficio industrial <input class="in-n in-pct" data-pd="bi_pct" value="${fQ(x.bi_pct)}" ${dis} aria-label="Beneficio industrial %"> %</th><td class="mono" id="pt-bi">${fE(t.bi)}</td></tr>
    <tr class="sep"><th>Base imponible</th><td class="mono" id="pt-base">${fE(t.base)}</td></tr>
    <tr><th>IVA <select data-pd="iva_pct" ${dis} aria-label="IVA">${ivas.map((v) => `<option value="${v}" ${v === num(x.iva_pct) ? 'selected' : ''}>${fQ(v)} %</option>`).join('')}</select></th><td class="mono" id="pt-iva">${fE(t.iva)}</td></tr>
    <tr class="total"><th>TOTAL PRESUPUESTO</th><td class="mono" id="pt-total">${fE(t.total_con_iva)}</td></tr></tbody></table>
    <div><p class="pp-letras" id="pt-letras">${e2(letrasImporte(t.total_con_iva))}</p>
      ${perm('precios') || perm('presupuestos') ? `<p class="pp-interno" id="pt-int">${internoHTML(t)}</p>` : ''}</div></div>
    <label class="pp-cond">Condiciones que salen en el documento<textarea data-pd="condiciones" rows="5" ${dis} placeholder="${e2(cfg('presupuesto_condiciones', ''))}">${e2(x.condiciones)}</textarea></label>`, srcTag(isLive()));
}
const internoHTML = (t) => `<b>Interno</b> · no sale en el documento: material ${eur.format(t.material)} · mano de obra ${eur.format(Math.max(0, t.base - t.material))} · ${fQ(t.jornadas)} jornadas ≈ ${Math.ceil(t.jornadas / 3)} días con 2 oficiales + 1 peón${t.sin_precio ? ` · <span class="warn-t">${t.sin_precio} partida${t.sin_precio > 1 ? 's' : ''} sin precio</span>` : ''}`;

/* refresco sin repintar (no se pierde el foco al escribir) */
const $ = (id) => document.getElementById(id);
const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
function refrescarTotales() {
  const x = ui.draft, t = totalesPres(x);
  setTxt('pt-pem', fE(t.pem)); setTxt('pt-aj', fE(t.ajuste)); setTxt('pt-gg', fE(t.gg)); setTxt('pt-bi', fE(t.bi)); setTxt('pt-base', fE(t.base)); setTxt('pt-iva', fE(t.iva)); setTxt('pt-total', fE(t.total_con_iva));
  setTxt('pt-letras', letrasImporte(t.total_con_iva)); setTxt('pb-pem', eur2.format(t.pem)); setTxt('pb-base', eur2.format(t.base)); setTxt('pb-total', eur2.format(t.total_con_iva));
  const i = $('pt-int'); if (i) i.innerHTML = internoHTML(t);
}
function refrescarLinea(ci, li) {
  const c = ui.draft.capitulos[ci], l = c.lineas[li];
  setTxt(`pl-imp-${ci}-${li}`, fE(importe(l))); setTxt(`pc-sub-${ci}`, fE(subCap(c))); setTxt(`pm-sum-${ci}-${li}`, fQ(sumaMed(l.mediciones)));
  const q = $(`pl-cant-${ci}-${li}`); if (q && document.activeElement !== q) q.value = fQ(l.cantidad);
  refrescarTotales();
}
function marcar() { if (!ui.sucio) { ui.sucio = true; const s = $('pp-sucio'); if (s) s.innerHTML = pill('Sin guardar', 'warn'); } }

/* ---------- buscador de la base dentro del editor ---------- */
function buscadorHTML() {
  const b = ui.busq;
  return `<div class="pp-busq"><div class="row"><input type="search" id="pp-bq" data-p-busq value="${e2(b.q)}" placeholder="Busca por código o texto: «viga», «mecanoviga», «EHR010»…" aria-label="Buscar partida" autocomplete="off">
    <select id="pp-bf" aria-label="Fuente">${opts([['', 'Todas las fuentes'], ['r4', 'Base R4'], ['libro', 'Libro de la construcción'], ['proyecto', 'Proyectos (este cliente)']], b.fuente)}</select><button class="btn sm" type="button" data-p-busq-cerrar>Cerrar</button></div>
    <div id="pp-bres">${resultadosHTML(b.res, true)}</div></div>`;
}
function resultadosHTML(res, añadir) {
  if (res === null) return '<p class="muted small">Escribe para buscar.</p>';
  if (res === 'cargando') return '<p class="muted small">Buscando…</p>';
  if (!res.length) return '<p class="muted small">Sin resultados.</p>';
  return `<div class="tbl-wrap"><table class="pp-res"><tbody>${res.map((p) => { const f = FUENTE[p.fuente] || [p.fuente, '']; return `<tr><td>${pill(f[0] + (p.anio ? ' ' + p.anio : ''), f[1])}</td><td class="mono small">${e2(p.codigo)}</td><td><b>${e2(p.descripcion)}</b>${p.descripcion_larga ? `<div class="muted small pp-res-l">${e2(String(p.descripcion_larga).slice(0, 160))}${String(p.descripcion_larga).length > 160 ? '…' : ''}</div>` : ''}${p.fuente === 'proyecto' && p.fuente_ref ? `<div class="muted small">${e2(p.fuente_ref)}</div>` : ''}</td><td>${e2(p.unidad)}</td><td class="n mono">${p.precio == null ? pill('Sin precio', 'warn') : eur2.format(num(p.precio))}</td>
    <td>${añadir ? `<button class="btn sm primary" type="button" data-p-pick="${p.id}">Añadir</button>` : perm('precios') && p.fuente !== 'r4' ? `<button class="btn sm" type="button" data-p-copiar-r4="${p.id}">→ Base R4</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
}
let tBusq = null;
function buscar(params, destino) {
  clearTimeout(tBusq);
  tBusq = setTimeout(async () => {
    try { const r = await llamar({ op: 'partidas_buscar', ...limpia(params) }); destino(r.partidas || []); }
    catch (e) { destino([]); toast('Búsqueda: ' + e.message); }
  }, isLive() ? 280 : 0);
}
function buscarEditor() {
  const b = ui.busq; if (!b) return;
  if (!b.q.trim() && !b.fuente) { b.res = null; setRes(); return; }
  b.res = 'cargando'; setRes();
  buscar({ q: b.q.trim(), fuente: b.fuente, cliente_id: b.fuente === 'proyecto' && ui.draft.cliente_id ? ui.draft.cliente_id : undefined }, (res) => { if (ui.busq === b) { b.res = res; setRes(); } });
}
const setRes = () => { const el = $('pp-bres'); if (el && ui.busq) el.innerHTML = resultadosHTML(ui.busq.res, true); };
let cacheRes = new Map();
const recordar = (lista) => (lista || []).forEach((p) => cacheRes.set(String(p.id), p));

/* ---------- base de partidas ---------- */
function vistaBase() {
  const d = D(), fu = d.partidas_fuentes || [], b = ui.base;
  const libros = fu.filter((f) => f.fuente === 'libro').sort((a, c) => num(c.anio) - num(a.anio));
  const proys = fu.filter((f) => f.fuente === 'proyecto');
  const r4 = (d.partidas || []).filter((p) => (p.fuente || 'r4') === 'r4');
  const tabs = segs('p-fuente', b.fuente, [['r4', `Base R4 · ${r4.length}`], ['libro', `Libro de la construcción${libros.length ? ' · ' + libros.map((l) => l.anio).join(', ') : ''}`], ['proyecto', `Proyectos · ${proys.length}`]]);
  let cuerpo;
  if (b.fuente === 'r4') cuerpo = baseR4(r4);
  else {
    const fuentes = b.fuente === 'libro' ? libros : proys;
    const tarjetas = fuentes.length ? `<div class="pp-fuentes">${fuentes.map((f) => { const key = b.fuente === 'libro' ? String(f.anio) : String(f.fuente_ref || ''); return `<button type="button" class="pp-fuente ${b.ref === key ? 'on' : ''}" data-p-ref="${e2(key)}">
        <b>${b.fuente === 'libro' ? 'Edición ' + e2(f.anio) : e2(f.fuente_ref || 'Proyecto')}</b><span>${e2(b.fuente === 'libro' ? (f.fuente_ref || 'Libro de precios') : (f.cliente_nombre || 'Sin cliente'))}</span>
        <span class="muted small">${num(f.partidas)} partidas${num(f.activas) < num(f.partidas) ? ' · ' + (num(f.activas) ? num(f.activas) + ' activas' : 'archivada') : ''}${num(f.sin_precio) ? ' · ' + num(f.sin_precio) + ' sin precio' : ''}</span></button>`; }).join('')}</div>`
      : `<div class="callout">${b.fuente === 'libro' ? 'Aún no hay ninguna edición del <b>libro de precios de la construcción</b>. Cada año, cuando se publique la nueva edición, impórtala en BC3 o Excel: la anterior queda archivada.' : 'Aún no hay partidas de proyecto. Se crean al importar las mediciones del arquitecto, aparejador o ingeniero de una obra (quedan ligadas a ese cliente).'} ${perm(b.fuente === 'libro' ? 'precios' : 'presupuestos') ? '<button class="btn" type="button" data-p-tab="importar">Importar</button>' : ''}</div>`;
    cuerpo = `${tarjetas}${fuentes.length ? panel(b.fuente === 'libro' ? 'Buscar en el libro de la construcción' : 'Buscar en partidas de proyecto', `<div class="row pp-bq"><input type="search" id="pp-baseq" data-pbq value="${e2(b.q)}" placeholder="Código o texto (sin tildes también vale)" aria-label="Buscar en la base"></div><div id="pp-base-res">${resultadosHTML(b.res, false)}</div>`, b.ref ? pill(b.fuente === 'libro' ? 'Edición ' + b.ref : b.ref, 'info') : pill('Todas las ' + (b.fuente === 'libro' ? 'ediciones activas' : 'obras'))) : ''}`;
  }
  return `<div class="seg-wrap">${tabs}</div>${cuerpo}`;
}
function baseR4(ps) {
  const ed = perm('precios'), q = sinTildes(ui.base.q), pend = ps.filter((p) => p.precio == null).length;
  const lista = ps.filter((p) => !q || sinTildes([p.codigo, p.descripcion, p.familia].join(' ')).includes(q));
  const fila = (p) => { const ab = ui.base.abierta === p.id; return `<tr class="${ab ? 'abierta' : ''}"><td class="mono small">${e2(p.codigo)}</td><td>${ed ? `<input data-pt="${p.id}" data-k="descripcion" value="${e2(p.descripcion)}" aria-label="Descripción">` : `<b>${e2(p.descripcion)}</b>`}<div class="muted small">${e2(p.familia || '')}${p.ejemplo ? ' · ejemplo' : ''}</div></td>
    <td>${ed ? `<input class="pp-ud" data-pt="${p.id}" data-k="unidad" value="${e2(p.unidad)}" aria-label="Unidad">` : e2(p.unidad)}</td>
    <td class="n">${ed ? `<input class="in-n" data-pt="${p.id}" data-k="precio" value="${p.precio == null ? '' : fN(p.precio)}" placeholder="pendiente" aria-label="Precio de ${e2(p.codigo)}">` : p.precio == null ? pill('Pendiente', 'warn') : eur2.format(num(p.precio))}</td>
    <td class="n">${ed ? `<input class="in-n" data-pt="${p.id}" data-k="material_pct" value="${fQ(p.material_pct)}" aria-label="% material">` : fQ(p.material_pct)}</td>
    <td class="n">${ed ? `<input class="in-n" data-pt="${p.id}" data-k="jornadas_ud" value="${fQ(p.jornadas_ud)}" aria-label="Jornadas por unidad">` : fQ(p.jornadas_ud)}</td>
    <td class="pp-acc"><button class="btn sm" type="button" data-p-pt-det="${p.id}" aria-expanded="${ab}">Texto ${ab ? '▴' : '▾'}</button>${ed ? `<button class="btn sm primary" type="button" data-p-pt-save="${p.id}">Guardar</button>` : ''}</td></tr>
    ${ab ? `<tr class="pp-det"><td colspan="7"><label class="pp-larga">Texto de la partida<textarea data-pt="${p.id}" data-k="descripcion_larga" rows="4" ${ed ? '' : 'disabled'}>${e2(p.descripcion_larga || '')}</textarea></label>${ed ? `<label class="pp-fam">Familia <input data-pt="${p.id}" data-k="familia" value="${e2(p.familia || '')}"></label>` : ''}</td></tr>` : ''}`; };
  return `<div class="grid g-3-1">${panel(`Base de partidas R4 · ${ps.length} de 50–60`, `<div class="row pp-bq"><input type="search" id="pp-r4q" data-pbq value="${e2(ui.base.q)}" placeholder="Filtrar por código, texto o familia" aria-label="Filtrar partidas R4"></div>
      <div class="tbl-wrap"><table class="pp-tbl pp-base"><thead><tr><th>Código</th><th>Partida</th><th>Ud</th><th class="n">Precio</th><th class="n">% mat.</th><th class="n">Jor./ud</th><th></th></tr></thead><tbody>${lista.map(fila).join('') || '<tr><td colspan="7" class="muted">Sin partidas.</td></tr>'}</tbody></table></div>`,
      pend ? pill(pend + ' sin precio', 'warn') : srcTag(isLive()), true)}
    <div>${ed ? panel('Nueva partida R4', `<form id="p-pt-form" class="form-grid">
        <label for="pt-cod">Código</label><input id="pt-cod" name="codigo" required maxlength="30" placeholder="VP-02">
        <label for="pt-des">Partida</label><input id="pt-des" name="descripcion" required maxlength="300" placeholder="Reparación de viga plana con refuerzo">
        <label for="pt-ud">Unidad</label><input id="pt-ud" name="unidad" maxlength="12" value="ml">
        <label for="pt-pre">Precio (€)</label><input id="pt-pre" name="precio" inputmode="decimal" placeholder="vacío = pendiente">
        <label for="pt-fam">Familia</label><input id="pt-fam" name="familia" maxlength="60" placeholder="Hormigón armado">
        <label for="pt-lar">Texto</label><textarea id="pt-lar" name="descripcion_larga" rows="4" placeholder="Procedimiento: saneado, pasivado, mortero…"></textarea>
        <span></span><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Añadir a la base R4</button></form>`) : ''}
      ${panel('Tres fuentes de partidas', `<ul class="pp-fuentes-ayuda"><li>${pill('Base R4', 'ok')} Las 50–60 partidas redactadas por R4, con su precio, % de material y jornadas: son las que usa ATLAS por WhatsApp.</li><li>${pill('Libro', 'info')} El libro de precios de la construcción: una edición por año. Al importar la nueva, la anterior se archiva.</li><li>${pill('Proyecto', 'acc')} Las partidas del arquitecto, aparejador o ingeniero de una obra, ligadas a ese cliente.</li></ul><p class="muted small" style="margin:8px 0 0">Cualquier partida de libro o proyecto se puede copiar a la base R4 con «→ Base R4».</p>`)}</div></div>`;
}
function buscarBase() {
  const b = ui.base; if (b.fuente === 'r4') return;
  b.res = 'cargando'; pintarBaseRes();
  const params = { q: b.q.trim(), fuente: b.fuente };
  if (b.ref) { if (b.fuente === 'libro') params.anio = Number(b.ref); else params.fuente_ref = b.ref; }
  buscar(params, (res) => { recordar(res); b.res = res; pintarBaseRes(); });
}
const pintarBaseRes = () => { const el = $('pp-base-res'); if (el) el.innerHTML = resultadosHTML(ui.base.res, false); };

/* ---------- importar ---------- */
function vistaImportar() {
  const m = ui.imp.med, l = ui.imp.lib;
  return `<div class="grid g-2 pp-imp">
    ${perm('presupuestos') ? panel('Mediciones del arquitecto, aparejador o ingeniero', `<p class="muted" style="margin:0 0 10px">Excel con el formato de R4 (Cod · Ud · CONCEPTO · Uds · Long · Anchura · Alto · Med Parcial · Med Total · Precio), .xlsx, o <b>.bc3</b> (Presto, Arquímedes, TCQ…). Se crea un presupuesto con la serie <b class="mono">${e2(D().serie_siguiente || 'R4-AANNN')}</b>, sus capítulos, partidas y mediciones.</p>
      <div class="row pp-file"><input type="file" id="p-imp-med-file" accept=".xls,.xlsx,.bc3,.csv,.txt" aria-label="Archivo de mediciones"><span class="muted small">o pega las filas copiadas del Excel:</span></div>
      <textarea id="p-imp-med-txt" rows="3" placeholder="Cod	Ud	CONCEPTO	Uds	Long	Anchura	Alto	Med Parcial	Med Total	Precio Unit" aria-label="Filas pegadas"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn" type="button" data-p-imp-med-pegar>Leer lo pegado</button>${m ? '<button class="btn" type="button" data-p-imp-reset="med">Empezar de nuevo</button>' : ''}</div>
      ${m ? previaMed(m) : ''}`, m && m.datos ? pill(m.nombre, 'info') : '') : ''}
    ${perm('precios') ? panel('Libro de precios de la construcción · base R4', `<p class="muted" style="margin:0 0 10px">Carga cada año la nueva edición del libro (BC3 o Excel con columnas Código · Descripción · Ud · Precio), o las partidas propias de R4.</p>
      <div class="pp-dest">${segs('p-lib-dest', (l && l.destino) || 'libro', [['libro', 'Libro de la construcción'], ['r4', 'Base R4 propia']])}</div>
      ${((l && l.destino) || 'libro') === 'libro' ? `<div class="pp-datos pp-lib">
        <label>Año de la edición<input id="p-lib-anio" value="${e2((l && l.anio) || new Date().getFullYear())}" inputmode="numeric" maxlength="4"></label>
        <label class="w2">Nombre<input id="p-lib-ref" value="${e2((l && l.ref) || 'Libro de precios de la construcción ' + ((l && l.anio) || new Date().getFullYear()))}" maxlength="120"></label>
        <label class="pp-check w3"><input type="checkbox" id="p-lib-desact" ${!l || l.desactivar !== false ? 'checked' : ''}> Archivar las ediciones anteriores (siguen consultables)</label></div>` : ''}
      <div class="row pp-file"><input type="file" id="p-imp-lib-file" accept=".bc3,.xls,.xlsx,.csv,.txt" aria-label="Archivo del libro de precios"><span class="muted small">o pega las filas:</span></div>
      <textarea id="p-imp-lib-txt" rows="3" placeholder="Código	Descripción	Ud	Precio" aria-label="Partidas pegadas"></textarea>
      <div class="row" style="margin-top:8px"><button class="btn" type="button" data-p-imp-lib-pegar>Leer lo pegado</button>${l && l.partidas ? '<button class="btn" type="button" data-p-imp-reset="lib">Empezar de nuevo</button>' : ''}</div>
      ${l ? previaLib(l) : ''}`) : ''}</div>`;
}
function previaMed(m) {
  if (m.error) return `<div class="callout">${pill('No se pudo leer', 'crit')} ${e2(m.error)}</div>`;
  const d = m.datos, ps = d.capitulos.flatMap((c) => c.partidas), nmed = ps.reduce((a, p) => a + p.mediciones.length, 0);
  const pem = ps.reduce((a, p) => a + r2(num(p.cantidad) * num(p.precio)), 0), conPrecio = ps.filter((p) => num(p.precio)).length;
  return `<div class="kpis kpis-mini pp-kpis"><div class="kpi"><span class="l">Capítulos</span><span class="v">${d.capitulos.length}</span></div><div class="kpi"><span class="l">Partidas</span><span class="v">${ps.length}</span></div><div class="kpi"><span class="l">Líneas de medición</span><span class="v">${nmed}</span></div><div class="kpi"><span class="l">Con precio</span><span class="v">${conPrecio}</span><span class="d">${pem ? eur.format(pem) + ' PEM' : 'precios por poner'}</span></div></div>
    <div class="tbl-wrap"><table class="pp-tbl"><thead><tr><th>Capítulo</th><th class="n">Partidas</th><th class="n">Importe</th></tr></thead><tbody>${d.capitulos.map((c) => `<tr><td><span class="mono">${e2(c.numero)}</span> ${e2(c.titulo)}${c.faltas ? `<div class="muted small">Falta: ${e2(c.faltas.replace(/\n/g, ', '))}</div>` : ''}</td><td class="n">${c.partidas.length}</td><td class="n mono">${fE(c.partidas.reduce((a, p) => a + r2(num(p.cantidad) * num(p.precio)), 0))}</td></tr>`).join('')}</tbody></table></div>
    ${d.avisos && d.avisos.length ? `<p class="muted small">${d.avisos.length} aviso${d.avisos.length > 1 ? 's' : ''}: ${e2(d.avisos.slice(0, 3).join(' · '))}</p>` : ''}
    <form id="p-imp-med-form" class="pp-datos pp-impform">
      <label class="w2">Obra / trabajo<input name="titulo" required maxlength="200" value="${e2(m.titulo ?? d.obra ?? '')}"></label>
      <label>Cliente<select name="cliente_id">${clienteOpts(m.cliente_id || '')}</select></label>
      <label class="w2">Título del documento<input name="cabecera" maxlength="200" value="${e2(m.cabecera ?? d.cabecera ?? '')}"></label>
      <label>Mediciones de<input name="autor" maxlength="200" value="${e2(m.autor || '')}" placeholder="Arquitecto / aparejador / ingeniero"></label>
      <label class="w2">Ubicación<input name="ubicacion" maxlength="200" value="${e2(m.ubicacion || '')}"></label>
      <label>Nº<input value="${e2(D().serie_siguiente || '')}" disabled class="mono"></label>
      <label class="pp-check w3"><input type="checkbox" name="registrar" checked> Guardar estas partidas en la base «Proyecto» de ese cliente (para reutilizarlas)</label>
      <div class="w3 row"><button class="btn primary" type="submit" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Creando…' : 'Crear presupuesto ' + e2(D().serie_siguiente || '')}</button></div></form>`;
}
function previaLib(l) {
  if (l.error) return `<div class="callout">${pill('No se pudo leer', 'crit')} ${e2(l.error)}</div>`;
  if (!l.partidas) return '';
  const sp = l.partidas.filter((p) => p.precio == null).length;
  return `<p style="margin:12px 0 6px"><b>${l.partidas.length}</b> partidas leídas de <b>${e2(l.nombre)}</b>${sp ? ` · ${sp} sin precio` : ''}.</p>
    <div class="tbl-wrap"><table class="pp-tbl"><thead><tr><th>Código</th><th>Descripción</th><th>Ud</th><th class="n">Precio</th></tr></thead><tbody>${l.partidas.slice(0, 12).map((p) => `<tr><td class="mono small">${e2(p.codigo)}</td><td>${e2(p.descripcion)}${p.familia ? `<div class="muted small">${e2(p.familia)}</div>` : ''}</td><td>${e2(p.unidad)}</td><td class="n mono">${p.precio == null ? '—' : fN(p.precio)}</td></tr>`).join('')}</tbody></table></div>
    ${l.partidas.length > 12 ? `<p class="muted small">… y ${l.partidas.length - 12} más.</p>` : ''}
    <div class="row" style="margin-top:10px"><button class="btn primary" type="button" data-p-imp-lib-ok ${ui.busy ? 'disabled' : ''}>${ui.busy ? (l.progreso || 'Importando…') : `Importar ${l.partidas.length} partidas ${l.destino === 'r4' ? 'a la base R4' : 'al libro ' + e2(l.anio || '')}`}</button></div>`;
}
async function leerMed(file, texto) {
  const X = XLS(); ui.imp.med = { nombre: file ? file.name : 'texto pegado' };
  try {
    let datos;
    if (file) { const a = await X.abrir(file); datos = a.tipo === 'bc3' ? a.datos : X.mediciones(a.filas); ui.imp.med.origen = a.tipo === 'bc3' ? 'bc3' : 'xls'; }
    else { datos = X.mediciones(X.pegado(texto)); ui.imp.med.origen = 'xls'; }
    const n = datos.capitulos.reduce((a, c) => a + c.partidas.length, 0);
    if (!n) throw new Error('no se reconocen partidas. ¿Tiene las columnas Cod · Ud · CONCEPTO y filas «CAPITULO n»?');
    datos.capitulos = datos.capitulos.filter((c) => c.partidas.length || c.memoria || c.titulo);
    ui.imp.med.datos = datos;
  } catch (e) { ui.imp.med.error = e.message || String(e); }
  render();
}
async function leerLib(file, texto) {
  const X = XLS(), l = ui.imp.lib = Object.assign(ui.imp.lib || {}, { nombre: file ? file.name : 'texto pegado', partidas: null, error: null });
  try {
    let ps;
    if (file) { const a = await X.abrir(file); ps = a.tipo === 'bc3' ? a.datos.partidas : X.libro(a.filas); }
    else ps = X.libro(X.pegado(texto));
    if (!ps.length) throw new Error('no se reconocen partidas: hace falta una fila de cabecera con «Código» y «Descripción» (o un .bc3).');
    l.partidas = ps;
  } catch (e) { l.error = e.message || String(e); }
  render();
}
async function crearDesdeMed(fd) {
  const m = ui.imp.med; if (!m || !m.datos || ui.busy) return;
  if (ui.sucio && editable()) { ui.tab = 'lista'; ui.pendiente = () => { ui.tab = 'importar'; render(); }; render(); toast('Antes de crear otro presupuesto, guarda o descarta los cambios de ' + ui.draft.codigo + '.'); return; }
  const d = m.datos;
  const x = normalizar({ codigo: '', titulo: String(fd.get('titulo') || '').trim(), cliente_id: fd.get('cliente_id') || '', cabecera: String(fd.get('cabecera') || '').trim(), autor: String(fd.get('autor') || '').trim(),
    ubicacion: String(fd.get('ubicacion') || '').trim(), origen: m.origen || 'xls', condiciones: cfg('presupuesto_condiciones', ''), gg_pct: cfgN('presupuesto_gg', 0), bi_pct: cfgN('presupuesto_bi', 0), iva_pct: cfgN('presupuesto_iva', 21),
    validez_dias: cfgN('presupuesto_validez', 30), notas: 'Importado de ' + m.nombre,
    capitulos: d.capitulos.map((c) => ({ numero: c.numero, titulo: c.titulo, memoria: c.memoria, faltas: c.faltas, lineas: c.partidas.map((p) => ({ codigo: p.codigo, descripcion: p.descripcion, descripcion_larga: p.descripcion_larga, unidad: p.unidad, cantidad: p.cantidad, precio: p.precio || 0, mediciones: p.mediciones })) })) });
  if (!x.titulo) { toast('Pon el título de la obra.'); return; }
  x.registrar_partidas = fd.get('registrar') === 'on';
  ui.busy = true; render();
  try {
    const r = await llamar(payload(x)); ui.busy = false; ui.imp.med = null;
    toast(`Presupuesto ${r.codigo} creado con ${d.capitulos.reduce((a, c) => a + c.partidas.length, 0)} partidas.`);
    if (isLive()) await R.loadData(true);
    await abrir(r.id);
  } catch (e) { ui.busy = false; toast('No se pudo crear: ' + e.message); render(); }
}
async function importarLib() {
  const l = ui.imp.lib; if (!l || !l.partidas || ui.busy) return;
  const destino = l.destino || 'libro';
  const anio = Number(($('p-lib-anio') || {}).value || l.anio || new Date().getFullYear());
  if (destino === 'libro' && !(anio >= 1990 && anio <= 2100)) { toast('Año de la edición no válido.'); return; }
  const ref = String(($('p-lib-ref') || {}).value || '').trim() || 'Libro de precios de la construcción ' + anio;
  const desact = !!($('p-lib-desact') || {}).checked;
  Object.assign(l, { anio, ref, desactivar: desact });
  ui.busy = true; let nuevas = 0, act2 = 0;
  try {
    for (let i = 0; i < l.partidas.length; i += 400) {
      l.progreso = `Importando ${Math.min(i + 400, l.partidas.length)} de ${l.partidas.length}…`; render();
      const lote = l.partidas.slice(i, i + 400).map((p) => limpia({ codigo: p.codigo, descripcion: p.descripcion, descripcion_larga: p.descripcion_larga || undefined, unidad: p.unidad, precio: p.precio == null ? undefined : p.precio, familia: p.familia || undefined }));
      const r = await llamar(limpia({ op: 'partidas_importar', fuente: destino, anio: destino === 'libro' ? anio : undefined, fuente_ref: destino === 'libro' ? ref : undefined,
        desactivar_anteriores: destino === 'libro' && desact && i + 400 >= l.partidas.length ? true : undefined, partidas: lote }));
      nuevas += num(r.nuevas); act2 += num(r.actualizadas);
    }
    ui.busy = false; ui.imp.lib = { destino };
    toast(`${destino === 'libro' ? 'Libro ' + anio : 'Base R4'}: ${nuevas} partidas nuevas y ${act2} actualizadas.`);
    ui.tab = 'base'; ui.base.fuente = destino; ui.base.ref = destino === 'libro' ? String(anio) : null; ui.base.res = null; ui.base.q = '';
    if (isLive()) await R.loadData(true); else render();
    if (destino === 'libro') buscarBase();
  } catch (e) { ui.busy = false; l.progreso = null; toast('Importación interrumpida: ' + e.message + (nuevas + act2 ? ` (${nuevas + act2} ya importadas)` : '')); render(); }
}

/* ---------- ajustes: datos del documento y serie ---------- */
function vistaAjustes() {
  const c = D().config || {}, f = (k, label, extra = '') => `<label for="aj-${k}">${label}</label><input id="aj-${k}" name="${k}" value="${e2(c[k] || '')}" ${extra}>`;
  return `<div class="grid g-3-1">${panel('Datos de R4 en el documento', `<form id="p-aj-form" class="form-grid">
      ${f('empresa_nombre', 'Razón social', 'maxlength="120"')}${f('empresa_cif', 'CIF', 'maxlength="20"')}${f('empresa_direccion', 'Dirección', 'maxlength="200"')}
      ${f('empresa_telefonos', 'Teléfonos', 'maxlength="80"')}${f('empresa_email', 'Correo', 'type="email" maxlength="120"')}${f('empresa_web', 'Web', 'maxlength="120"')}
      ${f('presupuesto_ultimo', 'Último nº emitido fuera', 'pattern="R4-[0-9]{5,6}" placeholder="R4-26083" class="mono"')}<span class="hint muted small">La plataforma sigue desde aquí: siguiente <b class="mono">${e2(D().serie_siguiente || '')}</b>. En enero cambia sola a R4-${String(new Date().getFullYear() + 1).slice(2)}001.</span>
      ${f('presupuesto_iva', 'IVA por defecto (%)', 'inputmode="decimal"')}${f('presupuesto_gg', 'Gastos generales (%)', 'inputmode="decimal"')}${f('presupuesto_bi', 'Beneficio industrial (%)', 'inputmode="decimal"')}${f('presupuesto_validez', 'Validez (días)', 'inputmode="numeric"')}
      <label for="aj-cond">Condiciones</label><textarea id="aj-cond" name="presupuesto_condiciones" rows="6" maxlength="4000">${e2(c.presupuesto_condiciones || '')}</textarea>
      <span></span><button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Guardar</button></form>`, srcTag(isLive()))}
    ${panel('Vista previa', `<div class="pp-mini-doc"><img src="assets/r4-logo-ink.svg" alt="R4" width="150" height="31"><div><b>${e2(c.empresa_nombre || '')}</b>${c.empresa_cif ? '<br>CIF ' + e2(c.empresa_cif) : ''}<br>${e2(c.empresa_direccion || '')}<br>${e2(c.empresa_telefonos || '')}<br>${e2(c.empresa_email || '')}</div></div><p class="muted small" style="margin:10px 0 0">Así sale la cabecera de cada presupuesto. El logo es el de R4 ya cargado en la plataforma.</p>`)}</div>`;
}

/* ---------- documento R4 (imprimir / PDF) ---------- */
const UNI = ['', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE',
  'VEINTE', 'VEINTIUNO', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const DEC = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const CEN = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];
const apoc = (s) => s.replace(/VEINTIUNO$/, 'VEINTIÚN').replace(/(^|\s)UNO$/, '$1UN');
function c999(n) { if (n === 100) return 'CIEN'; const c = Math.floor(n / 100), r = n % 100; const t = r < 30 ? UNI[r] : DEC[Math.floor(r / 10)] + (r % 10 ? ' Y ' + UNI[r % 10] : ''); return [CEN[c], t].filter(Boolean).join(' '); }
function entero(n) {
  if (n < 1000) return c999(n);
  if (n < 1e6) { const m = Math.floor(n / 1000), r = n % 1000; return (m === 1 ? 'MIL' : apoc(entero(m)) + ' MIL') + (r ? ' ' + c999(r) : ''); }
  const m = Math.floor(n / 1e6), r = n % 1e6; return (m === 1 ? 'UN MILLÓN' : apoc(entero(m)) + ' MILLONES') + (r ? ' ' + entero(r) : '');
}
function letrasImporte(v) {
  const x = Math.abs(r2(num(v))), e = Math.floor(x), c = Math.round((x - e) * 100);
  const eu = e === 0 ? 'CERO EUROS' : e === 1 ? 'UN EURO' : apoc(entero(e)) + (e % 1e6 === 0 ? ' DE EUROS' : ' EUROS');
  return (num(v) < 0 ? 'MENOS ' : '') + eu + (c ? ' CON ' + (c === 1 ? 'UN CÉNTIMO' : apoc(entero(c)) + ' CÉNTIMOS') : '');
}
const fechaLarga = (s) => new Date(String(s).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const br = (s) => e2(s).replace(/\n/g, '<br>');
function capsTop(caps) {
  const tops = []; caps.forEach((c) => { const k = raizDe(c.numero); let t = tops.find((o) => o.k === k); if (!t) { t = { k, titulo: '', importe: 0 }; tops.push(t); } if (nivel(c.numero) === 1 || !t.titulo) t.titulo = nivel(c.numero) === 1 ? c.titulo : (t.titulo || c.titulo); t.importe = r2(t.importe + subCap(c)); });
  return tops;
}
function docHTML(p, o) {
  const emp = p.empresa || empresaCfg(), t = totalesPres(p), med = o.med, cols = med ? 11 : 6;
  const caps = p.capitulos, tops = capsTop(caps);
  const cliente = [p.cliente_nombre, p.cliente_empresa && p.cliente_empresa !== p.cliente_nombre ? p.cliente_empresa : ''].filter(Boolean).join(' · ');
  const th = med ? '<th class="c">Código</th><th>Ud</th><th>Descripción</th><th class="n">Uds</th><th class="n">Long.</th><th class="n">Anch.</th><th class="n">Alto</th><th class="n">Parcial</th><th class="n">Cantidad</th><th class="n">Precio</th><th class="n">Importe</th>'
    : '<th class="c">Código</th><th>Ud</th><th>Descripción</th><th class="n">Cantidad</th><th class="n">Precio</th><th class="n">Importe</th>';
  const span = med ? 6 : 1;
  const partida = (l) => {
    const filas = [`<tr class="p-cab"><td class="c">${e2(l.codigo)}</td><td>${e2(l.unidad)}</td><td colspan="${span}"><b>${e2(l.descripcion)}</b></td>${med ? '<td></td><td></td><td></td>' : `<td class="n">${fN(l.cantidad)}</td><td class="n">${l.precio ? fN(l.precio) : '—'}</td><td class="n">${fN(importe(l))}</td>`}</tr>`];
    if (o.larga && l.descripcion_larga) filas.push(`<tr class="p-larga"><td></td><td></td><td colspan="${span}">${br(l.descripcion_larga)}</td>${med ? '<td></td><td></td><td></td>' : '<td></td><td></td><td></td>'}</tr>`);
    if (med) {
      l.mediciones.forEach((m) => { const pa = parcial(m); filas.push(`<tr class="p-med"><td></td><td></td><td>${e2(m.t || '')}</td><td class="n">${m.pct != null ? fQ(m.pct) + ' %' : fQ(m.n)}</td><td class="n">${fQ(m.l)}</td><td class="n">${fQ(m.a)}</td><td class="n">${fQ(m.h)}</td><td class="n">${pa == null ? '' : fN(pa)}</td><td></td><td></td><td></td></tr>`); });
      filas.push(`<tr class="p-tot"><td></td><td></td><td colspan="6"></td><td class="n">${fN(l.cantidad)}</td><td class="n">${l.precio ? fN(l.precio) : '—'}</td><td class="n"><b>${fN(importe(l))}</b></td></tr>`);
    }
    return `<tbody class="partida${filas.length <= 12 ? ' corta' : ''}">${filas.join('')}</tbody>`;
  };
  let cuerpo = ''; caps.forEach((c, i) => {
    const n = nivel(c.numero), sig = caps[i + 1];
    cuerpo += `<section class="d-cap n${Math.min(n, 3)}"><h2>${n === 1 ? 'CAPÍTULO ' + e2(c.numero) : e2(c.numero) + '.-'} ${e2(c.titulo)}</h2>
      ${c.memoria ? `<p class="d-memo">${br(c.memoria)}</p>` : ''}
      ${c.lineas.length ? `<table class="d-tbl ${med ? 'con-med' : ''}"><thead><tr>${th}</tr></thead>${c.lineas.map(partida).join('')}<tfoot><tr><td colspan="${cols - 1}">Total ${n === 1 ? 'capítulo ' : ''}${e2(c.numero)} · ${e2(c.titulo)}</td><td class="n">${fN(subCap(c))}</td></tr></tfoot></table>` : ''}
      ${o.faltas && c.faltas ? `<p class="d-falta"><b>Falta por incluir:</b> ${e2(c.faltas.replace(/\n/g, ' · '))}</p>` : ''}</section>`;
    const top = raizDe(c.numero);
    if ((!sig || raizDe(sig.numero) !== top) && caps.filter((x) => raizDe(x.numero) === top).length > 1) {
      const tp = tops.find((x) => x.k === top); cuerpo += `<p class="d-captot">TOTAL CAPÍTULO ${e2(top)} · ${e2(tp.titulo)}<span>${fE(tp.importe)}</span></p>`;
    }
  });
  const cond = String(p.condiciones || cfg('presupuesto_condiciones', '')).split('\n').map((s) => s.trim()).filter(Boolean);
  return `<header class="d-cab"><img src="assets/r4-logo-ink.svg" alt="R4 Rehabilitación de Estructuras" width="230" height="48">
      <div class="d-emp"><b>${e2(emp.nombre || 'R4 Rehabilitación de Estructuras')}</b>${emp.cif ? '<br>CIF ' + e2(emp.cif) : ''}${emp.direccion ? '<br>' + e2(emp.direccion) : ''}${emp.telefonos ? '<br>Tel. ' + e2(emp.telefonos) : ''}${emp.email || emp.web ? '<br>' + [emp.email, emp.web].filter(Boolean).map(e2).join(' · ') : ''}</div></header>
    <div class="d-tit"><div><span class="d-k">PRESUPUESTO</span><span class="d-serie">${e2(p.codigo || 'BORRADOR')}</span></div><div class="d-fecha">${fechaLarga(p.fecha)}<br><span>Validez de la oferta: ${num(p.validez_dias) || 30} días</span></div></div>
    <dl class="d-datos">${cliente ? `<div><dt>Cliente</dt><dd>${e2(cliente)}</dd></div>` : ''}<div><dt>Obra</dt><dd>${e2(p.titulo)}</dd></div>${p.ubicacion ? `<div><dt>Ubicación</dt><dd>${e2(p.ubicacion)}</dd></div>` : ''}${p.autor ? `<div><dt>Mediciones</dt><dd>${e2(p.autor)}</dd></div>` : ''}</dl>
    ${p.cabecera ? `<h1 class="d-cabecera">${e2(p.cabecera)}</h1>` : ''}
    ${cuerpo}
    <section class="d-resumen"><h2>RESUMEN DE CAPÍTULOS</h2><table class="d-res"><tbody>${tops.map((x) => `<tr><td>CAP. ${e2(x.k)}</td><td>${e2(x.titulo)}</td><td class="n">${fE(x.importe)}</td><td class="n pc">${t.pem ? fN(x.importe * 100 / t.pem, 1) + ' %' : ''}</td></tr>`).join('')}</tbody></table>
      <table class="d-tot"><tbody><tr><th>Presupuesto de ejecución material</th><td>${fE(t.pem)}</td></tr>
        ${t.ajuste ? `<tr><th>${t.ajuste > 0 ? 'Ajuste por condiciones de ejecución' : 'Descuento'} (${fN(p.ajuste_pct, 1)} %)</th><td>${fE(t.ajuste)}</td></tr>` : ''}
        ${t.gg ? `<tr><th>Gastos generales (${fN(p.gg_pct, 1)} %)</th><td>${fE(t.gg)}</td></tr>` : ''}${t.bi ? `<tr><th>Beneficio industrial (${fN(p.bi_pct, 1)} %)</th><td>${fE(t.bi)}</td></tr>` : ''}
        <tr class="sep"><th>Base imponible</th><td>${fE(t.base)}</td></tr><tr><th>IVA (${fN(p.iva_pct, 0)} %)</th><td>${fE(t.iva)}</td></tr>
        <tr class="total"><th>TOTAL PRESUPUESTO</th><td>${fE(t.total_con_iva)}</td></tr></tbody></table>
      <p class="d-letras">Asciende el presente presupuesto a la expresada cantidad de <b>${e2(letrasImporte(t.total_con_iva))}</b> (IVA incluido).</p></section>
    ${cond.length ? `<section class="d-cond"><h2>CONDICIONES</h2><ol>${cond.map((x) => `<li>${e2(x)}</li>`).join('')}</ol></section>` : ''}
    <section class="d-firmas"><div><span>Por ${e2(emp.nombre || 'R4 Rehabilitación de Estructuras')}</span></div><div><span>Conforme, el cliente</span><small>Nombre, DNI y fecha</small></div></section>
    <footer class="d-pie">${e2(emp.nombre || 'R4')} · ${e2(p.codigo || '')} · ${e2(p.titulo)}</footer>`;
}
function pintarDoc() {
  let el = $('r4-doc');
  if (!el) { el = document.createElement('div'); el.id = 'r4-doc'; el.className = 'r4doc'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Documento del presupuesto'); document.body.appendChild(el); el.addEventListener('click', clickDoc); }
  const p = ui.doc, o = ui.docOpt, cliente = R.esCliente();
  const tog = (k, t) => `<button type="button" class="btn sm" data-pdoc-opt="${k}" aria-pressed="${!!o[k]}">${t}</button>`;
  el.innerHTML = `<div class="r4doc-bar"><b class="mono">${e2(p.codigo || 'Presupuesto')}</b><span class="r4doc-opt">${tog('med', 'Mediciones')}${tog('larga', 'Texto de partidas')}${cliente ? '' : tog('faltas', 'Notas «Falta»')}</span>
    <button type="button" class="btn primary" data-pdoc-print>Imprimir / PDF</button><button type="button" class="btn" data-pdoc-close aria-label="Cerrar documento">Cerrar</button></div>
    <div class="r4doc-scroll"><article class="hoja">${docHTML(p, cliente ? { ...o, faltas: false } : o)}</article></div>`;
  let st = $('r4-doc-page'); if (!st) { st = document.createElement('style'); st.id = 'r4-doc-page'; document.head.appendChild(st); }
  const pie = String(((p.empresa || empresaCfg()).nombre || 'R4') + ' · Presupuesto ' + (p.codigo || '')).replace(/["\\\n]/g, ' ');
  st.textContent = `@media print { @page { size: A4; margin: 13mm 11mm 15mm; @bottom-left { content: "${pie}"; font: 7.5pt Arial, sans-serif; color: #6b6b6b; } @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 7.5pt Arial, sans-serif; color: #6b6b6b; } } }`;
  el.hidden = false; document.body.classList.add('con-doc');
  const c = el.querySelector('[data-pdoc-close]'); if (c) c.focus();
}
function cerrarDoc() { const el = $('r4-doc'); if (el) el.hidden = true; document.body.classList.remove('con-doc'); ui.doc = null; }
function clickDoc(e) {
  const b = e.target.closest('[data-pdoc-print],[data-pdoc-close],[data-pdoc-opt]'); if (!b) return;
  if (b.dataset.pdocClose !== undefined) return cerrarDoc();
  if (b.dataset.pdocPrint !== undefined) return window.print();
  ui.docOpt[b.dataset.pdocOpt] = !ui.docOpt[b.dataset.pdocOpt]; const s = $('r4-doc').querySelector('.r4doc-scroll'), y = s ? s.scrollTop : 0; pintarDoc(); const s2 = $('r4-doc').querySelector('.r4doc-scroll'); if (s2) s2.scrollTop = y;
}
async function verDoc(id) {
  try { ui.doc = id === undefined || id === '' ? JSON.parse(JSON.stringify(ui.draft)) : normalizar(await obtener(id)); if (!ui.doc) return; if (!ui.doc.empresa) ui.doc.empresa = empresaCfg(); pintarDoc(); }
  catch (e) { toast('No se pudo abrir el documento: ' + e.message); }
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.doc) cerrarDoc(); });

/* ---------- acciones del editor ---------- */
const parK = (s) => String(s).split('.').map(Number);
function salir(fn) { if (ui.sucio && ui.draft && editable()) { ui.pendiente = fn; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; } fn(); }
function dosToques(clave, fn) {
  if (ui.borrar !== clave) { ui.borrar = clave; render(); setTimeout(() => { if (ui.borrar === clave) { ui.borrar = null; render(); } }, 5000); return; }
  ui.borrar = null; fn(); marcar(); render();
}
const mover = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return false; [arr[i], arr[j]] = [arr[j], arr[i]]; return true; };
function renumerar() { ui.draft.capitulos.forEach((c) => c.lineas.forEach((l, i) => { l.codigo = c.numero + '.' + (i + 1); })); marcar(); render(); toast('Partidas renumeradas según su capítulo.'); }
function anadirDeBase(ci, p) {
  const c = ui.draft.capitulos[ci]; if (!c || !p) return;
  c.lineas.push({ partida_id: p.id, codigo: c.numero + '.' + (c.lineas.length + 1), descripcion: p.descripcion, descripcion_larga: p.descripcion_larga || '', unidad: p.unidad || 'ud', cantidad: 0, precio: num(p.precio),
    material_pct: num(p.material_pct), jornadas_ud: num(p.jornadas_ud), mediciones: [], manual: true });
  ui.det.add(ci + '.' + (c.lineas.length - 1)); marcar(); render();
  toast(`Añadida: ${p.descripcion}${p.precio == null ? ' (sin precio: ponlo en el presupuesto)' : ''}. Escribe la cantidad o sus mediciones.`);
  const q = $(`pl-cant-${ci}-${c.lineas.length - 1}`); if (q) q.focus();
}
async function guardarEnR4(ci, li) {
  const c = ui.draft.capitulos[ci], l = c.lineas[li]; if (!l || !String(l.descripcion).trim()) { toast('La partida necesita descripción.'); return; }
  const usados = new Set((D().partidas || []).map((x) => String(x.codigo).toUpperCase()));
  let n = (D().partidas || []).length + 1, codigo; do { codigo = 'PR-' + String(n++).padStart(3, '0'); } while (usados.has(codigo));
  try {
    const r = await llamar(limpia({ op: 'partida_set', codigo, descripcion: l.descripcion, descripcion_larga: l.descripcion_larga || undefined, unidad: l.unidad, precio: l.precio ? l.precio : undefined, material_pct: l.material_pct || undefined, jornadas_ud: l.jornadas_ud || undefined, familia: (c.titulo || '').slice(0, 60) || undefined }));
    if (r.id) l.partida_id = r.id; marcar();
    toast(`Guardada en la base R4 como ${codigo}.`); if (isLive()) await R.loadData(true); else render();
  } catch (e) { toast('No se pudo guardar en la base: ' + e.message); }
}
async function copiarAR4(id) {
  const p = cacheRes.get(String(id)); if (!p) return;
  const usados = new Set((D().partidas || []).map((x) => String(x.codigo).toUpperCase()));
  const codigo = usados.has(String(p.codigo).toUpperCase()) ? p.codigo + '-R4' : p.codigo;
  try {
    await llamar(limpia({ op: 'partida_set', codigo: String(codigo).slice(0, 30), descripcion: p.descripcion, descripcion_larga: p.descripcion_larga || undefined, unidad: p.unidad, precio: p.precio == null ? undefined : p.precio, familia: p.familia || undefined }));
    toast(`«${p.descripcion}» copiada a la base R4 (${codigo}).`); if (isLive()) await R.loadData(true); else render();
  } catch (e) { toast('No se pudo copiar: ' + e.message); }
}

view.addEventListener('click', (e) => {
  const t = e.target.closest('[data-p-tab],[data-p-tab-go],[data-p-nuevo],[data-p-sel],[data-p-guardar],[data-p-descartar],[data-p-seguir],[data-p-doc],[data-p-dup],[data-p-estado],[data-p-cap-add],[data-p-cap-up],[data-p-cap-down],[data-p-cap-del],[data-p-cap-mem],[data-p-lin-add],[data-p-lin-up],[data-p-lin-down],[data-p-lin-del],[data-p-lin-det],[data-p-lin-auto],[data-p-lin-r4],[data-p-med-add],[data-p-med-pct],[data-p-med-del],[data-p-renum],[data-p-buscar],[data-p-busq-cerrar],[data-p-pick],[data-p-fuente],[data-p-ref],[data-p-pt-det],[data-p-pt-save],[data-p-copiar-r4],[data-p-imp-med-pegar],[data-p-imp-lib-pegar],[data-p-imp-lib-ok],[data-p-imp-reset],[data-p-lib-dest]');
  if (!t) return;
  const ds = t.dataset, x = ui.draft;
  if (ds.pTabGo) { ui.tab = ds.pTabGo; return setTimeout(render, 0); }
  if (ds.pTab) { ui.tab = ds.pTab; render(); return; }
  if (ds.pNuevo !== undefined) return salir(() => { abrir('nuevo'); render(); const f = $('pp-titulo'); if (f) f.focus(); });
  if (ds.pSel) return salir(() => { abrir(Number(ds.pSel)); render(); });
  if (ds.pGuardar !== undefined) { const fn = ui.pendiente; return guardar().then(() => { if (typeof fn === 'function' && !ui.sucio) fn(); }); }
  if (ds.pDescartar !== undefined) { const fn = ui.pendiente; ui.pendiente = null; ui.sucio = false; if (typeof fn === 'function') fn(); else render(); return; }
  if (ds.pSeguir !== undefined) { ui.pendiente = null; render(); return; }
  if (ds.pDoc !== undefined) return verDoc(ds.pDoc);
  if (ds.pFuente) { ui.base.fuente = ds.pFuente; ui.base.ref = null; ui.base.res = null; ui.base.q = ''; render(); if (ds.pFuente !== 'r4') buscarBase(); return; }
  if (ds.pRef !== undefined) { ui.base.ref = ui.base.ref === ds.pRef ? null : ds.pRef; render(); buscarBase(); return; }
  if (ds.pPtDet) { const id = Number(ds.pPtDet); ui.base.abierta = ui.base.abierta === id ? null : id; render(); return; }
  if (ds.pPtSave) {
    const id = Number(ds.pPtSave), v = (k) => { const el = view.querySelector(`[data-pt="${id}"][data-k="${k}"]`); return el ? el.value.trim() : undefined; };
    const precio = v('precio'), q = { op: 'partida_set', id, descripcion: v('descripcion'), unidad: v('unidad'), precio: precio === undefined ? undefined : precio === '' ? '' : String(numES(precio)), material_pct: v('material_pct') ? String(numES(v('material_pct'))) : undefined, jornadas_ud: v('jornadas_ud') ? String(numES(v('jornadas_ud'))) : undefined };
    if (ui.base.abierta === id) { q.descripcion_larga = v('descripcion_larga'); q.familia = v('familia'); }
    Object.keys(q).forEach((k) => q[k] === undefined && delete q[k]);
    return act(q, 'Partida guardada en la base R4.');
  }
  if (ds.pCopiarR4) return copiarAR4(ds.pCopiarR4);
  if (ds.pImpMedPegar !== undefined) { const v = ($('p-imp-med-txt') || {}).value || ''; if (!v.trim()) return toast('Pega primero las filas del Excel.'); return leerMed(null, v); }
  if (ds.pImpLibPegar !== undefined) { const v = ($('p-imp-lib-txt') || {}).value || ''; if (!v.trim()) return toast('Pega primero las filas.'); return leerLib(null, v); }
  if (ds.pImpLibOk !== undefined) return importarLib();
  if (ds.pImpReset) { if (ds.pImpReset === 'med') ui.imp.med = null; else ui.imp.lib = { destino: (ui.imp.lib || {}).destino || 'libro' }; render(); return; }
  if (ds.pLibDest) { ui.imp.lib = Object.assign(ui.imp.lib || {}, { destino: ds.pLibDest }); render(); return; }
  if (!x) return;
  if (ds.pDup !== undefined) { const c = JSON.parse(JSON.stringify(x)); Object.assign(c, { id: null, codigo: D().serie_siguiente || '', codigoManual: false, estado: 'borrador', obra_id: null, origen: 'plataforma', titulo: x.titulo + ' (copia)', fecha: hoyISO() }); c.capitulos.forEach((k) => k.lineas.forEach((l) => { l.partida_id = l.partida_id || null; })); ui.id = 'nuevo'; ui.draft = c; ui.sucio = true; render(); toast('Copia lista: revisa y guarda para darle el nº ' + c.codigo + '.'); return; }
  if (ds.pEstado) {
    const est = ds.pEstado, ini = ($('pp-ini') || {}).value;
    if (ui.sucio) { toast('Guarda antes los cambios.'); return; }
    return Promise.resolve(act(Object.assign({ op: 'presupuesto_estado', id: x.id, estado: est }, est === 'aceptado' && ini ? { fecha_inicio: ini } : {}),
      est === 'aceptado' ? `Presupuesto aceptado: la obra ${x.codigo} ya está en Obras.` : est === 'enviado' ? 'Presupuesto marcado como enviado: el cliente lo ve en su portal.' : 'Presupuesto ' + est + '.')).then(() => abrir(x.id));
  }
  if (ds.pRenum !== undefined) return renumerar();
  if (ds.pCapAdd !== undefined) {
    const cs = x.capitulos, ult = cs[cs.length - 1];
    if (ds.pCapAdd === 'sub' && ult) { const top = raizDe(ult.numero), hijos = cs.filter((c) => raizDe(c.numero) === top && nivel(c.numero) === 2).length; cs.push({ numero: top + '.' + (hijos + 1), titulo: '', memoria: '', faltas: '', lineas: [] }); }
    else { const n = Math.max(0, ...cs.map((c) => Number(raizDe(c.numero)) || 0)) + 1; cs.push({ numero: String(n), titulo: '', memoria: '', faltas: '', lineas: [] }); }
    marcar(); render(); const f = view.querySelector(`[data-pc="${cs.length - 1}"][data-k="titulo"]`); if (f) f.focus(); return;
  }
  if (ds.pCapUp || ds.pCapDown) { const i = Number(ds.pCapUp || ds.pCapDown); if (mover(x.capitulos, i, ds.pCapUp ? -1 : 1)) { ui.det = new Set(); ui.mem = new Set(); marcar(); render(); } return; }
  if (ds.pCapDel) { const i = Number(ds.pCapDel); return dosToques('c' + i, () => { x.capitulos.splice(i, 1); ui.det = new Set(); ui.mem = new Set(); if (!x.capitulos.length) x.capitulos.push({ numero: '1', titulo: '', memoria: '', faltas: '', lineas: [] }); }); }
  if (ds.pCapMem) { const i = Number(ds.pCapMem); ui.mem.has(i) ? ui.mem.delete(i) : ui.mem.add(i); render(); return; }
  if (ds.pLinAdd) { const ci = Number(ds.pLinAdd), c = x.capitulos[ci]; c.lineas.push(normLinea({ codigo: c.numero + '.' + (c.lineas.length + 1), unidad: 'ud' })); ui.det.add(ci + '.' + (c.lineas.length - 1)); marcar(); render(); const f = view.querySelector(`[data-pl="${ci}.${c.lineas.length - 1}"][data-k="descripcion"]`); if (f) f.focus(); return; }
  if (ds.pLinUp || ds.pLinDown) { const [ci, li] = parK(ds.pLinUp || ds.pLinDown); if (mover(x.capitulos[ci].lineas, li, ds.pLinUp ? -1 : 1)) { ui.det = new Set(); marcar(); render(); } return; }
  if (ds.pLinDel) { const [ci, li] = parK(ds.pLinDel); return dosToques('l' + ds.pLinDel, () => { x.capitulos[ci].lineas.splice(li, 1); ui.det = new Set(); }); }
  if (ds.pLinDet) { ui.det.has(ds.pLinDet) ? ui.det.delete(ds.pLinDet) : ui.det.add(ds.pLinDet); render(); return; }
  if (ds.pLinAuto) { const [ci, li] = parK(ds.pLinAuto), l = x.capitulos[ci].lineas[li]; l.manual = false; l.cantidad = sumaMed(l.mediciones); marcar(); render(); return; }
  if (ds.pLinR4) { const [ci, li] = parK(ds.pLinR4); return guardarEnR4(ci, li); }
  if (ds.pMedAdd || ds.pMedPct) {
    const [ci, li] = parK(ds.pMedAdd || ds.pMedPct), l = x.capitulos[ci].lineas[li];
    if (ds.pMedPct) { l.mediciones.push({ t: 'Incremento 10 %', pct: 10, n: 0.1, l: 0, auto: true }); recalcPct(l); }
    else l.mediciones.push({ n: 1 });
    if (l.mediciones.length === 1 || !l.manual) { l.manual = false; l.cantidad = sumaMed(l.mediciones); }
    marcar(); render(); const f = view.querySelector(`[data-pm="${ci}.${li}.${l.mediciones.length - 1}"][data-k="${ds.pMedPct ? 'pct' : 'l'}"]`); if (f) f.focus(); return;
  }
  if (ds.pMedDel) { const [ci, li, mi] = parK(ds.pMedDel), l = x.capitulos[ci].lineas[li]; l.mediciones.splice(mi, 1); recalcPct(l); if (!l.manual) l.cantidad = sumaMed(l.mediciones); if (!l.mediciones.length) l.manual = true; marcar(); render(); return; }
  if (ds.pBuscar) { ui.busq = { ci: Number(ds.pBuscar), q: '', fuente: 'r4', res: null }; render(); buscarEditor(); const f = $('pp-bq'); if (f) f.focus(); return; }
  if (ds.pBusqCerrar !== undefined) { ui.busq = null; render(); return; }
  if (ds.pPick) { const r = Array.isArray(ui.busq && ui.busq.res) ? ui.busq.res.find((p) => String(p.id) === ds.pPick) : null; return anadirDeBase(ui.busq.ci, r); }
});

view.addEventListener('input', (e) => {
  const el = e.target, k = el.dataset.k;
  if (el.id === 'p-filtro') { ui.filtro = el.value; const l = $('p-lista'); if (l) l.innerHTML = filasLista(); return; }
  if (el.id === 'pp-bq') { if (ui.busq) { ui.busq.q = el.value; buscarEditor(); } return; }
  if (el.dataset.pbq !== undefined) { ui.base.q = el.value; if (ui.base.fuente === 'r4') { const pos = el.selectionStart; render(); const f = $('pp-r4q'); if (f) { f.focus(); f.setSelectionRange(pos, pos); } } else buscarBase(); return; }
  const x = ui.draft; if (!x || !editable()) return;
  if (el.dataset.pd) {
    const f = el.dataset.pd; x[f] = ['ajuste_pct', 'gg_pct', 'bi_pct', 'iva_pct', 'validez_dias'].includes(f) ? (Number.isFinite(numES(el.value)) ? numES(el.value) : 0) : el.value;
    if (f === 'codigo') x.codigoManual = true;
    marcar(); if (['ajuste_pct', 'gg_pct', 'bi_pct', 'iva_pct'].includes(f)) refrescarTotales(); return;
  }
  if (el.dataset.pc !== undefined) { const c = x.capitulos[Number(el.dataset.pc)]; if (c) { c[k] = el.value; marcar(); } return; }
  if (el.dataset.pl) {
    const [ci, li] = parK(el.dataset.pl), l = (x.capitulos[ci] || {}).lineas?.[li]; if (!l) return;
    if (k === 'cantidad') { const v = /[x×*]/i.test(el.value) ? G.cantidad(el.value) : numES(el.value); l.cantidad = Number.isFinite(v) ? v : 0; if (l.mediciones.length) l.manual = true; }
    else if (['precio', 'material_pct', 'jornadas_ud'].includes(k)) { const v = numES(el.value); l[k] = Number.isFinite(v) ? Math.max(0, k === 'precio' ? r2(v) : v) : 0; }
    else l[k] = el.value;
    marcar(); refrescarLinea(ci, li); return;
  }
  if (el.dataset.pm) {
    const [ci, li, mi] = parK(el.dataset.pm), l = x.capitulos[ci].lineas[li], m = l && l.mediciones[mi]; if (!m) return;
    if (k === 't') m.t = el.value;
    else { const v = nOrU(el.value); if (k === 'pct') { m.pct = v; m.n = v === undefined ? undefined : r6(v / 100); } else m[k] = v; if (k === 'l' && m.pct != null) m.auto = false; delete m.p; }
    recalcPct(l);
    if (!l.manual) l.cantidad = sumaMed(l.mediciones);
    l.mediciones.forEach((o, j) => { setTxt(`pm-p-${ci}-${li}-${j}`, parcial(o) == null ? '' : fQ(parcial(o))); if (o.pct != null && o.auto && j !== mi) { const f = view.querySelector(`[data-pm="${ci}.${li}.${j}"][data-k="l"]`); if (f) f.value = fQ(o.l); } });
    marcar(); refrescarLinea(ci, li);
  }
});
view.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'p-estado') { ui.estado = el.value; const l = $('p-lista'); if (l) l.innerHTML = filasLista(); return; }
  if (el.id === 'pp-bf' && ui.busq) { ui.busq.fuente = el.value; buscarEditor(); return; }
  if (el.id === 'p-imp-med-file' && el.files && el.files[0]) return leerMed(el.files[0]);
  if (el.id === 'p-imp-lib-file' && el.files && el.files[0]) return leerLib(el.files[0]);
  if (el.id === 'p-lib-anio' && ui.imp.lib) { ui.imp.lib.anio = el.value; const r = $('p-lib-ref'); if (r && /\d{4}$/.test(r.value)) r.value = r.value.replace(/\d{4}$/, el.value); return; }
  // al salir de un campo numérico se muestra con formato español
  if (el.dataset.pl && ['cantidad', 'precio'].includes(el.dataset.k) && ui.draft) { const [ci, li] = parK(el.dataset.pl), l = ui.draft.capitulos[ci].lineas[li]; if (l) el.value = el.dataset.k === 'precio' ? (l.precio ? fN(l.precio) : '') : fQ(l.cantidad); }
});
view.addEventListener('submit', (e) => {
  const f = e.target; if (!['p-pt-form', 'p-aj-form', 'p-imp-med-form'].includes(f.id)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const fd = new FormData(f), v = (k) => String(fd.get(k) || '').trim();
  if (f.id === 'p-imp-med-form') return crearDesdeMed(fd);
  if (f.id === 'p-pt-form') {
    const precio = v('precio');
    return act(limpia({ op: 'partida_set', codigo: v('codigo'), descripcion: v('descripcion'), unidad: v('unidad') || 'ud', precio: precio ? String(numES(precio)) : undefined, familia: v('familia'), descripcion_larga: v('descripcion_larga') }), 'Partida añadida a la base R4.');
  }
  if (f.id === 'p-aj-form') {
    const config = {}; ['empresa_nombre', 'empresa_cif', 'empresa_direccion', 'empresa_telefonos', 'empresa_email', 'empresa_web', 'presupuesto_ultimo', 'presupuesto_iva', 'presupuesto_gg', 'presupuesto_bi', 'presupuesto_validez', 'presupuesto_condiciones'].forEach((k) => { config[k] = v(k); });
    return act({ op: 'set_config', config }, 'Datos del documento y serie guardados.');
  }
}, true);
window.addEventListener('beforeunload', (e) => { if (ui.sucio && editable()) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- demostración: mismas operaciones que la BD ---------- */
function demoHook(p, d) {
  const todas = () => [...d.partidas, ...(d.partidas_otras || [])];
  switch (p.op) {
    case 'presupuesto_get': { const x = d.presupuestos.find((y) => y.id === Number(p.id)); return x ? { ok: true, presupuesto: JSON.parse(JSON.stringify(x)) } : { ok: false, error: 'presupuesto no encontrado' }; }
    case 'presupuesto_set': {
      let x = p.id ? d.presupuestos.find((y) => y.id === Number(p.id)) : null;
      if (x && !['borrador', 'enviado'].includes(x.estado)) return { ok: false, error: 'solo se editan presupuestos en borrador o enviados' };
      if (!x) {
        const codigo = p.codigo || G.serieSiguiente(d);
        if (d.presupuestos.some((y) => String(y.codigo).toLowerCase() === String(codigo).toLowerCase())) return { ok: false, error: 'ya existe un presupuesto con el nº ' + codigo };
        x = { id: G.nid(), codigo, estado: 'borrador', origen: p.origen || 'plataforma', obra_id: null, created_at: new Date().toISOString() }; d.presupuestos.unshift(x);
      }
      ['titulo', 'ubicacion', 'cabecera', 'autor', 'fecha', 'condiciones', 'notas'].forEach((k) => { if (p[k] !== undefined) x[k] = p[k]; });
      ['ajuste_pct', 'gg_pct', 'bi_pct', 'iva_pct', 'validez_dias'].forEach((k) => { if (p[k] !== undefined) x[k] = num(p[k]); });
      x.cliente_id = p.cliente_id ? Number(p.cliente_id) : (p.id ? x.cliente_id : null);
      if (p.capitulos) x.capitulos = JSON.parse(JSON.stringify(p.capitulos)).map((c) => ({ ...c, lineas: (c.lineas || []).map((l) => ({ ...l, cantidad: num(l.cantidad), precio: num(l.precio), material_pct: num(l.material_pct), jornadas_ud: num(l.jornadas_ud), mediciones: l.mediciones || [] })) }));
      if (p.registrar_partidas) {
        x.capitulos.forEach((c) => c.lineas.forEach((l) => { if (l.partida_id || !l.codigo) return;
          let pt = (d.partidas_otras || []).find((y) => y.fuente === 'proyecto' && y.fuente_ref === x.codigo && String(y.codigo).toLowerCase() === String(l.codigo).toLowerCase());
          if (!pt) { pt = { id: G.nid(), fuente: 'proyecto', fuente_ref: x.codigo, cliente_id: x.cliente_id, codigo: l.codigo, activo: true }; (d.partidas_otras = d.partidas_otras || []).push(pt); }
          Object.assign(pt, { descripcion: l.descripcion, descripcion_larga: l.descripcion_larga, unidad: l.unidad, precio: l.precio || null, material_pct: l.material_pct, jornadas_ud: l.jornadas_ud, familia: c.titulo }); l.partida_id = pt.id; }));
      }
      x.updated_at = new Date().toISOString();
      return { ok: true, id: x.id, codigo: x.codigo, totales: totalesPres(x) };
    }
    case 'partida_set': {
      if (p.id) { const x = todas().find((y) => y.id === Number(p.id)); if (!x) return { ok: false, error: 'partida no encontrada' };
        ['descripcion', 'descripcion_larga', 'unidad', 'familia'].forEach((k) => { if (p[k] !== undefined && (p[k] !== '' || k === 'descripcion_larga')) x[k] = p[k]; });
        if (p.precio !== undefined) x.precio = p.precio === '' ? null : num(p.precio); ['material_pct', 'jornadas_ud'].forEach((k) => { if (p[k] !== undefined && p[k] !== '') x[k] = num(p[k]); }); x.ejemplo = false; return { ok: true, id: x.id }; }
      if (d.partidas.some((y) => String(y.codigo).toLowerCase() === String(p.codigo).toLowerCase())) return { ok: false, error: 'ya existe la partida ' + p.codigo + ' en la base R4' };
      const id = G.nid(); d.partidas.push({ id, fuente: 'r4', codigo: p.codigo, descripcion: p.descripcion, descripcion_larga: p.descripcion_larga || '', unidad: p.unidad || 'ud', precio: p.precio === undefined || p.precio === '' ? null : num(p.precio), material_pct: p.material_pct === undefined ? 40 : num(p.material_pct), jornadas_ud: num(p.jornadas_ud), familia: p.familia || '', activo: true });
      return { ok: true, id };
    }
    case 'partidas_importar': {
      let nuevas = 0, actualizadas = 0; const vistos = new Set();
      for (const it of p.partidas || []) {
        const k = String(it.codigo).toLowerCase(); if (vistos.has(k)) continue; vistos.add(k);
        const lista = p.fuente === 'r4' ? d.partidas : (d.partidas_otras = d.partidas_otras || []);
        let x = lista.find((y) => y.fuente === p.fuente && String(y.codigo).toLowerCase() === k && (p.fuente !== 'libro' || y.anio === Number(p.anio)) && (p.fuente !== 'proyecto' || y.fuente_ref === p.fuente_ref));
        if (x) actualizadas++; else { x = { id: G.nid(), fuente: p.fuente, codigo: it.codigo, anio: p.fuente === 'libro' ? Number(p.anio) : null, fuente_ref: p.fuente === 'r4' ? null : p.fuente_ref, material_pct: 40, jornadas_ud: 0 }; lista.push(x); nuevas++; }
        if (p.fuente === 'libro' && p.fuente_ref) x.fuente_ref = p.fuente_ref;
        Object.assign(x, { descripcion: it.descripcion, descripcion_larga: it.descripcion_larga || x.descripcion_larga || '', unidad: it.unidad || 'ud', precio: it.precio == null ? (x.precio ?? null) : num(it.precio), familia: it.familia || x.familia || '', activo: true });
      }
      if (p.fuente === 'libro' && p.desactivar_anteriores) (d.partidas_otras || []).forEach((y) => { if (y.fuente === 'libro' && y.anio < Number(p.anio)) y.activo = false; });
      return { ok: true, nuevas, actualizadas };
    }
    case 'partidas_buscar': {
      const ws = sinTildes(p.q || '').split(/\s+/).filter(Boolean);
      const res = todas().filter((x) => (!p.fuente || x.fuente === p.fuente) && (!p.anio || x.anio === Number(p.anio)) && (!p.fuente_ref || x.fuente_ref === p.fuente_ref)
        && (!p.cliente_id || String(x.cliente_id) === String(p.cliente_id)) && x.activo !== false
        && ws.every((w) => sinTildes([x.codigo, x.descripcion, x.familia, x.descripcion_larga].join(' ')).includes(w))).slice(0, 80);
      return { ok: true, partidas: JSON.parse(JSON.stringify(res)) };
    }
    default: return undefined;
  }
}
R.demoHooks.unshift(demoHook);
R.P = { abrir: (id) => { if (ui.sucio && editable() && String(id) !== String(ui.id)) { ui.tab = 'lista'; ui.pendiente = () => { abrir(id); render(); }; toast('Antes, guarda o descarta los cambios de ' + ui.draft.codigo + '.'); return; } ui.tab = 'lista'; abrir(id); },
  verDoc, letrasImporte, docHTML, normalizar, ui };
})();
