/* R4 · v1.9 «Puesta en marcha» — notas de voz del 13 dic (docs/NOTAS_VOZ_2026-12-13.md)
   · Agenda del equipo (semana tipo calendario, por personas) y tareas por obra  → 01 Mi jornada · Agenda / Tareas
   · Mission Control: visión de obras, solicitudes con su recorrido (se acepta / no, visita, presupuesto, obra),
     obras en curso, obras pendientes de inicio (planificada o sin planificar) y agenda de hoy
   Usa window.R4 (app.js) y R4.G (gestion.js). Los mismos datos los escribe ATLAS por WhatsApp (r4_atlas en db/schema.sql). */
(() => {
'use strict';
const R = window.R4; if (!R || !R.G) return;
const { INFO, live, act, panel, pill, esc, e2, eur, toast, render, fmtFecha, srcTag, isLive, rolActual, ICO } = R;
const G = R.G, { perm, num, opts, obraOpts, clienteOpts, hoyISO, addDias, fmtD, fmtDc, obraDe, vacio, ui, planPill, ejecPill, pendInicio, difDias, iso } = G;
const D = () => R.D(), DEMO = R.DEMO, view = document.getElementById('view');
const TIPOS = { visita: 'Visita', reunion: 'Reunión', obra: 'Obra', llamada: 'Llamada', cita: 'Cita', personal: 'Personal' };
const HPX = 46;   // alto de una hora en la semana
Object.assign(ui, { agLun: null, agQuien: null, agEdit: null, agBorrar: null, tHechas: false, tBorrar: null, solRech: null, solTodas: false, solPerdidas: false, solConf: null });

/* ---------- utilidades ---------- */
const lunesDe = (s) => { const x = new Date(s + 'T12:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x); };
const DEMO_YO = { direccion: 'direccion@r4.example', administracion: 'secretaria@r4.example', tecnico: 'jordi.tecnico@r4.example', comercial: 'aina.comercial@r4.example', encargado: 'joan.encargado@r4.example' };
const yo = () => (isLive() ? (R.yoEmail() || 'direccion') : (DEMO_YO[rolActual()] || DEMO.yo.email));
const personas = () => D().agenda_personas || [];
const persona = (email) => personas().find((p) => p.email === email) || { email, nombre: email === 'direccion' ? 'Dirección' : email, rol: '' };
const nombreCorto = (email) => String(persona(email).nombre || email).split(/[\s@]/)[0];
const colorDe = (email) => 'p' + (Math.max(0, personas().findIndex((p) => p.email === email)) % 6);
const minDe = (h) => { const m = /^(\d{1,2}):(\d{2})/.exec(h || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const puedeCita = (a) => perm('agenda') && (perm('agenda_todos') || !a || !a.usuario_email || a.usuario_email === yo());
const citas = () => (D().agenda || []).filter((a) => a.estado !== 'cancelada');
const delDia = (f, quien) => citas().filter((a) => a.fecha === f && (!quien || quien === 'todos' || a.usuario_email === quien)).sort((a, b) => (a.todo_el_dia ? -1 : minDe(a.hora)) - (b.todo_el_dia ? -1 : minDe(b.hora)));
const soloDigitos = (t) => String(t || '').replace(/\D/g, '');
const telWa = (t) => { const d = soloDigitos(t); return d.length === 9 ? '34' + d : d; };
const fechaCorta = (s) => new Date(String(s).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const horaLocal = (ts) => new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: R.TZ });
const fechaLocal = (ts) => new Date(ts).toLocaleDateString('sv-SE', { timeZone: R.TZ });

/* ---------- DEMO: agenda, personas y tareas de ejemplo ---------- */
(() => {
  const hoy = hoyISO(), lun = lunesDe(hoy);
  DEMO.usuarios = (DEMO.usuarios || []).concat([{ email: 'joan.encargado@r4.example', nombre: 'Joan Vidal', rol: 'encargado', estado: 'activo', solicitud: 'equipo', aprobado_por: 'direccion@r4.example', accesos: 12, telefono: '+34600000404', created_at: addDias(hoy, -8) }]);
  (DEMO.usuarios.find((u) => u.email === 'direccion@r4.example') || {}).telefono = '+34600000001';
  DEMO.agenda_personas = DEMO.usuarios.filter((u) => u.estado === 'activo' && ['direccion', 'tecnico', 'comercial', 'administracion', 'encargado'].includes(u.rol) && !/asesoria/.test(u.email))
    .map((u) => ({ email: u.email, nombre: u.nombre, rol: u.rol })).sort((a, b) => (b.rol === 'direccion') - (a.rol === 'direccion'));
  let id = 1;
  const C = (dia, hora, dur, titulo, tipo, usuario_email, x) => Object.assign({ id: id++, titulo, tipo, fecha: addDias(lun, dia), hora: hora || '00:00', hora_fin: hora ? hhmm(minDe(hora) + dur) : '23:59', duracion_min: hora ? dur : 1439,
    todo_el_dia: !hora, usuario_email, estado: 'activa', origen: 'plataforma', lugar: '', notas: '' }, x || {});
  const hoyIdx = difDias(lun, hoy), otro = (n) => (n === hoyIdx ? (n + 1) % 5 : n);   // el resto de la semana, de lunes a viernes
  DEMO.agenda = [
    C(hoyIdx, '09:30', 60, 'Visita · Aluminosis en forjado', 'visita', 'direccion@r4.example', { lugar: "C/ Neptú 12, s'Arenal", oportunidad_id: 4, cliente_id: 5 }),
    C(hoyIdx, '11:30', 90, 'Reunión con el arquitecto del hotel', 'reunion', 'direccion@r4.example', { lugar: 'Platja de Palma', obra_id: 5, origen: 'whatsapp' }),
    C(hoyIdx, '08:00', 45, 'Replanteo de mecanovigas, tramo 2', 'obra', 'joan.encargado@r4.example', { obra_id: 1 }),
    C(hoyIdx, '16:00', 30, 'Llamar a Sika por el pedido', 'llamada', 'secretaria@r4.example'),
    C(otro(1), '10:00', 60, 'Visita de diagnóstico · IEE Son Ferriol', 'visita', 'jordi.tecnico@r4.example', { lugar: 'C/ Son Ferriol 8, Palma', cliente_id: 3 }),
    C(otro(3), '13:30', 90, 'Comida con Estudio Ferrer', 'reunion', 'direccion@r4.example', { cliente_id: 4 }),
    C(otro(0), '09:00', 60, 'Entrega de presupuesto R4-26084', 'reunion', 'aina.comercial@r4.example', { cliente_id: 5 }),
    C(otro(2), '', 0, 'Curso de prevención (equipo de obra)', 'personal', 'joan.encargado@r4.example'),
    C(otro(2), '09:00', 120, 'Inicio de recrecidos · subcontrata', 'obra', 'jordi.tecnico@r4.example', { obra_id: 5 }),
    C(otro(4), '12:00', 60, 'Visita de obra con la propiedad', 'visita', 'direccion@r4.example', { lugar: 'Platja de Palma', obra_id: 5 }),
    C(otro(3), '08:30', 60, 'Certificación con el aparejador', 'reunion', 'jordi.tecnico@r4.example', { obra_id: 2 })
  ];
  DEMO.agenda.forEach((a) => { if (a.fecha < hoy) a.estado = 'hecha'; });
  DEMO.tareas = [
    { id: 1, obra_id: 1, texto: 'Llevar dos borriquetas', estado: 'pendiente', fecha_limite: addDias(hoy, 1), asignado: 'Joan', origen: 'whatsapp', created_by: 'direccion@r4.example', created_at: addDias(hoy, -1) },
    { id: 2, obra_id: 1, texto: 'Avisar al pintor con tiempo', estado: 'pendiente', fecha_limite: addDias(hoy, 4), asignado: '', origen: 'whatsapp', created_by: 'direccion@r4.example', created_at: addDias(hoy, -1) },
    { id: 3, obra_id: 2, texto: 'Apuntalar debajo de la viga del eje 3', estado: 'pendiente', fecha_limite: hoy, asignado: 'Pau', origen: 'plataforma', created_by: 'jordi.tecnico@r4.example', created_at: addDias(hoy, -3) },
    { id: 4, obra_id: 5, texto: 'Pedir las llaves del cuarto de máquinas', estado: 'pendiente', fecha_limite: null, asignado: '', origen: 'plataforma', created_by: 'secretaria@r4.example', created_at: addDias(hoy, -2) },
    { id: 5, obra_id: 1, texto: 'Retirar los puntales del tramo 1', estado: 'hecha', fecha_limite: addDias(hoy, -2), asignado: 'Joan', origen: 'plataforma', created_by: 'direccion@r4.example', created_at: addDias(hoy, -6), hecha_at: addDias(hoy, -2), hecha_por: 'joan.encargado@r4.example' }
  ];
  // recorrido de las solicitudes de ejemplo
  const op = (n) => DEMO.oportunidades.find((o) => o.id === n) || {};
  Object.assign(op(4), { visita_at: new Date(DEMO.agenda[0].fecha + 'T09:30:00').toISOString() });
  Object.assign(op(5), { etapa: 'aceptado', obra_id: 3 }); (DEMO.presupuestos.find((p) => p.id === 2) || {}).oportunidad_id = 5;
  DEMO.oportunidades.push({ id: 6, cliente_id: 5, titulo: 'Reparación de forjado de garaje', etapa: 'presupuesto', servicio: 'Reparación del hormigón armado', urgencia: 'media', canal: 'gmail', municipio: "s'Arenal", direccion_obra: 'C/ Neptú 12',
    created_at: new Date(Date.now() - 6 * 864e5).toISOString(), resumen: 'Corrosión de armaduras en viguetas del garaje. Mediciones del aparejador recibidas.' });
  (DEMO.presupuestos.find((p) => p.id === 1) || {}).oportunidad_id = 6;
  const cl = Object.fromEntries(R.clientesDe(DEMO).map((c) => [c.id, c]));
  DEMO.oportunidades.forEach((o) => { const c = cl[o.cliente_id] || {}; Object.assign(o, { cliente_nombre: c.nombre, cliente_empresa: c.empresa, cliente_email: c.email, cliente_tel: c.telefono });
    if (!o.resumen) o.resumen = ((DEMO.mensajes.find((m) => m.oportunidad_id === o.id) || {}).extraccion || {}).resumen || ''; });
  DEMO.config.solicitud_rechazo_texto = DEMO.config.solicitud_rechazo_texto || 'Buenos días, {nombre}:\n\nGracias por contactar con R4 Rehabilitación de Estructuras. Hemos revisado su solicitud («{titulo}») y, sintiéndolo mucho, en este momento no podemos atender esa obra.\n\nQuedamos a su disposición para futuros trabajos.\n\nUn saludo,\nR4 Rehabilitación de Estructuras';
  G.recalcDemo();
})();
// una cita de visita ligada a una solicitud abierta la pasa a «visita agendada» (como en la base de datos)
const visitaDemo = (d, a) => { if (a.tipo !== 'visita' || !a.oportunidad_id) return; const o = d.oportunidades.find((x) => x.id === a.oportunidad_id);
  if (o && !['perdido', 'aceptado'].includes(o.etapa)) { o.visita_at = new Date(a.fecha + 'T' + a.hora + ':00').toISOString(); if (['nuevo', 'contactado'].includes(o.etapa)) o.etapa = 'visita'; } };
R.demoHooks.push((p, d) => {
  const ok = (r) => { G.recalcDemo(); return r || {}; };
  switch (p.op) {
    case 'agenda_set': {
      const due = p.usuario_email || yo(), todo = p.todo_el_dia === true || (p.todo_el_dia === undefined && !p.hora), dur = num(p.duracion_min || 60);
      const base = { titulo: p.titulo, tipo: p.tipo || 'cita', fecha: p.fecha, hora: todo ? '00:00' : p.hora, hora_fin: todo ? '23:59' : hhmm(Math.min(1439, minDe(p.hora) + dur)), duracion_min: todo ? 1439 : dur, todo_el_dia: todo,
        usuario_email: due, lugar: p.lugar || '', notas: p.notas || '', cliente_id: p.cliente_id ? Number(p.cliente_id) : null, oportunidad_id: p.oportunidad_id ? Number(p.oportunidad_id) : null, obra_id: p.obra_id ? Number(p.obra_id) : null };
      let a = p.id ? d.agenda.find((x) => x.id === Number(p.id)) : null;
      if (base.oportunidad_id && (!a || a.oportunidad_id !== base.oportunidad_id) && !perm('crm')) return { ok: false, error: 'solo quien lleva las solicitudes agenda su visita' };
      if (a) Object.assign(a, base); else { a = Object.assign({ id: G.nid(), estado: 'activa', origen: 'plataforma' }, base); d.agenda.push(a); }
      visitaDemo(d, a);
      return ok({ id: a.id });
    }
    case 'agenda_estado': { const a = d.agenda.find((x) => x.id === Number(p.id)); if (!a) return { ok: false, error: 'cita no encontrada' }; const antes = a.estado; a.estado = p.estado;
      if (p.estado === 'cancelada' && a.tipo === 'visita' && a.oportunidad_id) { const o = d.oportunidades.find((x) => x.id === a.oportunidad_id); if (o) { o.visita_at = null; if (o.etapa === 'visita') o.etapa = 'contactado'; } }
      else if (antes === 'cancelada') visitaDemo(d, a);
      return ok(); }
    case 'tarea_set': if (p.id) Object.assign(d.tareas.find((x) => x.id === Number(p.id)) || {}, { texto: p.texto, fecha_limite: p.fecha_limite || null, asignado: p.asignado || '' });
      else d.tareas.push({ id: G.nid(), obra_id: p.obra_id ? Number(p.obra_id) : null, texto: p.texto, estado: 'pendiente', fecha_limite: p.fecha_limite || null, asignado: p.asignado || '', origen: 'plataforma', created_by: yo(), created_at: hoyISO() });
      return ok();
    case 'tarea_estado': { const t = d.tareas.find((x) => x.id === Number(p.id)); if (t) Object.assign(t, { estado: p.estado, hecha_at: p.estado === 'hecha' ? new Date().toISOString() : null, hecha_por: p.estado === 'hecha' ? yo() : null }); return ok(); }
    case 'tarea_del': d.tareas = d.tareas.filter((x) => x.id !== Number(p.id)); return ok();
    case 'solicitud_estado': { const o = d.oportunidades.find((x) => x.id === Number(p.id)); if (!o) return { ok: false, error: 'solicitud no encontrada' };
      if (p.accion === 'aceptar') o.etapa = 'contactado';
      else if (p.accion === 'rechazar') Object.assign(o, { etapa: 'perdido', motivo_perdida: p.motivo || 'No se acepta la solicitud', rechazo_aviso: p.aviso || null });
      else Object.assign(o, { motivo_perdida: null, rechazo_aviso: null,   // reabrir: vuelve al punto del recorrido en el que estaba
        etapa: d.presupuestos.some((x) => x.oportunidad_id === o.id && !x.ampliacion_de && ['borrador', 'enviado'].includes(x.estado)) ? 'presupuesto'
          : o.visita_at && d.agenda.some((a) => a.oportunidad_id === o.id && a.tipo === 'visita' && a.estado !== 'cancelada') ? 'visita' : 'nuevo' });
      return ok(); }
    default: return undefined;
  }
});

/* =====================================================================
   AGENDA · semana tipo calendario, por personas
   ===================================================================== */
function colocar(evs) {   // reparte en columnas las citas que se pisan
  const out = []; let grupo = [], finG = -1;
  const cerrar = () => { const n = Math.max(...grupo.map((x) => x.col)) + 1; grupo.forEach((x) => { x.cols = n; }); grupo = []; };
  for (const e of evs) {
    const ini = minDe(e.hora), fin = ini + Math.max(30, num(e.duracion_min));
    if (grupo.length && ini >= finG) cerrar();
    const usadas = grupo.filter((x) => x.fin > ini).map((x) => x.col); let col = 0; while (usadas.includes(col)) col++;
    const it = { e, ini, fin, col, cols: 1 }; grupo.push(it); out.push(it); finG = Math.max(finG, fin);
  }
  if (grupo.length) cerrar();
  return out;
}
const chipCita = (a, conQuien) => `<b>${a.todo_el_dia ? 'Día' : e2(a.hora)}</b> ${e2(a.titulo)}${a.lugar ? `<span class="ag-l">${e2(a.lugar)}</span>` : ''}${conQuien ? `<span class="ag-q">${e2(nombreCorto(a.usuario_email))}</span>` : ''}`;
function vistaAgenda() {
  if (!perm('ver_agenda')) return panel('Agenda', vacio('Tu rol no tiene agenda.'));
  const hoy = hoyISO(), lun = ui.agLun || lunesDe(hoy), dias = Array.from({ length: 7 }, (_, i) => addDias(lun, i));
  const ps = personas(), quien = ui.agQuien || 'todos', todos = quien === 'todos';
  const sem = citas().filter((a) => a.fecha >= dias[0] && a.fecha <= dias[6] && (todos || a.usuario_email === quien));
  const conHora = sem.filter((a) => !a.todo_el_dia);
  const h0 = Math.min(8, ...conHora.map((a) => Math.floor(minDe(a.hora) / 60))), h1 = Math.max(19, ...conHora.map((a) => Math.ceil((minDe(a.hora) + num(a.duracion_min)) / 60)));
  const horas = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const titulo = `${new Date(dias[0] + 'T12:00:00').getDate()} – ${new Date(dias[6] + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  const chips = `<div class="ag-quien" role="group" aria-label="De quién es la agenda"><button type="button" class="ag-chip" aria-pressed="${todos}" data-ag-quien="todos">Todo el equipo</button>${ps.map((p) => `<button type="button" class="ag-chip ${colorDe(p.email)}" aria-pressed="${quien === p.email}" data-ag-quien="${e2(p.email)}"><i></i>${e2(p.email === yo() ? 'Yo' : String(p.nombre).split(' ')[0])}<span class="muted small"> · ${e2(R.rolNom(p.rol).split(' ')[0])}</span></button>`).join('')}</div>`;
  const cabDia = (s) => { const x = new Date(s + 'T12:00:00'); return `<div class="ag-hd ${s === hoy ? 'hoy' : ''} ${[0, 6].includes(x.getDay()) ? 'finde' : ''}"><span>${esc(x.toLocaleDateString('es-ES', { weekday: 'short' }))}</span><b>${x.getDate()}</b></div>`; };
  const todoDia = dias.map((s) => `<div class="ag-td ${s === hoy ? 'hoy' : ''}">${sem.filter((a) => a.fecha === s && a.todo_el_dia).map((a) => `<button type="button" class="ag-ev dia ${colorDe(a.usuario_email)} ${a.estado === 'hecha' ? 'hecha' : ''}" data-ag-cita="${a.id}">${chipCita(a, todos)}</button>`).join('')}</div>`).join('');
  const colDia = (s) => {
    const evs = colocar(conHora.filter((a) => a.fecha === s).sort((a, b) => minDe(a.hora) - minDe(b.hora)));
    const ahora = s === hoy ? (() => { const n = new Date(), m = Number(n.toLocaleTimeString('sv-SE', { timeZone: R.TZ, hour: '2-digit', minute: '2-digit' }).replace(':', '')); const mm = Math.floor(m / 100) * 60 + (m % 100); return mm >= h0 * 60 && mm <= h1 * 60 ? `<i class="ag-ahora" style="top:${(mm - h0 * 60) / 60 * HPX}px"></i>` : ''; })() : '';
    return `<div class="ag-col ${s === hoy ? 'hoy' : ''} ${[0, 6].includes(new Date(s + 'T12:00:00').getDay()) ? 'finde' : ''}" data-ag-dia="${s}" data-h0="${h0}" style="height:${horas.length * HPX}px">${ahora}${evs.map(({ e, ini, fin, col, cols }) => `<button type="button" class="ag-ev ${colorDe(e.usuario_email)} t-${e2(e.tipo)} ${e.estado === 'hecha' ? 'hecha' : ''}" data-ag-cita="${e.id}" style="top:${(ini - h0 * 60) / 60 * HPX}px;height:${Math.max(22, (fin - ini) / 60 * HPX - 2)}px;left:calc(${col / cols * 100}% + 2px);width:calc(${100 / cols}% - 4px)" title="${e2(e.hora + '–' + e.hora_fin + ' · ' + e.titulo + (e.lugar ? ' · ' + e.lugar : '') + ' · ' + persona(e.usuario_email).nombre)}">${chipCita(e, todos)}</button>`).join('')}</div>`;
  };
  const lista = dias.map((s) => { const evs = delDia(s, quien); return `<section class="ag-ld ${s === hoy ? 'hoy' : ''}"><h3>${esc(fechaCorta(s))}${s === hoy ? ' · hoy' : ''}${perm('agenda') ? `<button type="button" class="btn sm" data-ag-nueva="${s}" aria-label="Nueva cita el ${esc(fechaCorta(s))}">+</button>` : ''}</h3>${evs.length ? evs.map((a) => `<button type="button" class="ag-ev fila ${colorDe(a.usuario_email)} ${a.estado === 'hecha' ? 'hecha' : ''}" data-ag-cita="${a.id}">${chipCita(a, todos)}</button>`).join('') : '<p class="muted small">Sin citas</p>'}</section>`; }).join('');
  return panel('Agenda del equipo', `<div class="ag-barra"><div class="ag-nav"><button class="btn sm" type="button" data-ag-sem="-1" aria-label="Semana anterior">‹</button><button class="btn sm" type="button" data-ag-sem="0">Hoy</button><button class="btn sm" type="button" data-ag-sem="1" aria-label="Semana siguiente">›</button><b class="ag-tit">${esc(titulo)}</b></div>${perm('agenda') ? '<button class="btn primary" type="button" data-ag-nueva>+ Cita</button>' : ''}</div>
    ${chips}
    <div class="ag-sem" style="--hpx:${HPX}px"><div class="ag-grid"><div class="ag-esq"></div>${dias.map(cabDia).join('')}
      <div class="ag-esq small muted">Todo el día</div>${todoDia}
      <div class="ag-horas">${horas.map((h) => `<span>${String(h).padStart(2, '0')}:00</span>`).join('')}</div>${dias.map(colDia).join('')}</div></div>
    <div class="ag-lista">${lista}</div>
    <p class="muted small ag-ayuda">${perm('agenda') ? 'Toca un hueco para apuntar una cita o una cita para cambiarla. ' : ''}${perm('agenda_todos') ? 'Puedes rellenar la agenda de cualquiera del equipo. ' : 'Cada uno apunta en la suya; Dirección y secretaría, en las de todos. '}También por WhatsApp: «apunta visita con el arquitecto el martes a las 9:30» o «¿qué tengo hoy?».</p>`,
    `${srcTag(isLive())}<span class="agent">ATLAS</span>`, false);
}
function agendaHoyPanel(mia) {
  const hoy = hoyISO(), evs = delDia(hoy, mia ? yo() : 'todos'), man = delDia(addDias(hoy, 1), mia ? yo() : 'todos');
  const fila = (a) => `<li class="${a.estado === 'hecha' ? 'hecha' : ''}"><button type="button" class="ag-hoy-b ${colorDe(a.usuario_email)}" data-ag-cita="${a.id}"><b class="mono">${a.todo_el_dia ? 'Día' : e2(a.hora)}</b><span><b>${e2(a.titulo)}</b><span class="muted small" style="display:block">${e2([mia ? '' : persona(a.usuario_email).nombre, a.lugar].filter(Boolean).join(' · ') || TIPOS[a.tipo] || '')}</span></span>${a.origen === 'whatsapp' ? '<span class="pill">WhatsApp</span>' : ''}</button></li>`;
  return panel(mia ? 'Mi agenda de hoy' : 'Agenda de hoy · equipo', `${evs.length ? `<ul class="ag-hoy">${evs.map(fila).join('')}</ul>` : vacio(mia ? 'Hoy no tienes citas.' : 'Nadie tiene citas hoy.')}
    ${man.length ? `<p class="muted small" style="margin:12px 0 4px">Mañana</p><ul class="ag-hoy">${man.slice(0, 4).map(fila).join('')}</ul>` : ''}
    <div class="row" style="margin-top:12px"><button class="btn" type="button" data-j-tab="agenda">Abrir la agenda</button>${perm('agenda') ? '<button class="btn primary" type="button" data-ag-nueva>+ Cita</button>' : ''}</div>`, `${evs.length} hoy`);
}

/* ---------- ventana de la cita (nueva o existente) ---------- */
function abrirCita(x) {
  const hoy = hoyISO();
  ui.agEdit = Object.assign({ id: null, titulo: '', tipo: 'cita', fecha: hoy, hora: '09:00', duracion_min: 60, todo_el_dia: false, usuario_email: yo(), lugar: '', notas: '', cliente_id: '', oportunidad_id: '', obra_id: '', estado: 'activa' }, x || {});
  ui.agBorrar = null; pintarCita();
  const f = document.getElementById('ag-titulo'), caja = document.querySelector('#ag-modal .ag-caja');   // el foco entra siempre en la ventana: Escape y el tabulador quedan dentro
  if (f && !ui.agEdit.id && !f.disabled) f.focus(); else if (caja) caja.focus();
}
function cerrarCita() { const el = document.getElementById('ag-modal'); if (el) el.hidden = true; document.body.classList.remove('con-modal'); ui.agEdit = null; if (ui.agFoco && document.contains(ui.agFoco)) ui.agFoco.focus(); ui.agFoco = null; }
const eseDia = (c) => { const evs = delDia(c.fecha, c.usuario_email).filter((a) => a.id !== c.id); return `<p class="muted small" style="margin:0 0 6px">${esc(fechaCorta(c.fecha))} en la agenda de <b>${e2(c.usuario_email === yo() ? 'ti' : persona(c.usuario_email).nombre)}</b>:</p>${evs.length ? `<ul class="ag-ese">${evs.map((a) => `<li><b class="mono">${a.todo_el_dia ? 'Día' : e2(a.hora + '–' + a.hora_fin)}</b> ${e2(a.titulo)}</li>`).join('')}</ul>` : '<p class="muted small" style="margin:0">Día libre.</p>'}`; };
function pintarCita() {
  let el = document.getElementById('ag-modal');
  if (!el) { el = document.createElement('div'); el.id = 'ag-modal'; el.className = 'ag-modal'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Cita de la agenda'); document.body.appendChild(el);
    el.addEventListener('click', clickCita); el.addEventListener('submit', guardarCita); el.addEventListener('change', cambioCita); }
  const c = ui.agEdit, ed = puedeCita(c.id ? c : null) && (!c.id || puedeCita(c)), dis = ed ? '' : 'disabled';
  const durs = [[30, '30 min'], [45, '45 min'], [60, '1 h'], [90, '1 h 30'], [120, '2 h'], [180, '3 h'], [240, '4 h'], ['dia', 'Todo el día']];
  const dur = c.todo_el_dia ? 'dia' : (durs.find(([v]) => v === num(c.duracion_min)) ? num(c.duracion_min) : 60);
  const op = c.oportunidad_id ? (D().oportunidades || []).find((o) => String(o.id) === String(c.oportunidad_id)) : null;
  const quienes = perm('agenda_todos') ? personas() : personas().filter((p) => p.email === yo());
  if (!quienes.some((p) => p.email === c.usuario_email)) quienes.push(persona(c.usuario_email));
  el.innerHTML = `<div class="ag-caja" tabindex="-1"><header><h2>${c.id ? 'Cita' : 'Nueva cita'}${c.origen === 'whatsapp' ? ' ' + pill('Por WhatsApp') : ''}${c.estado === 'hecha' ? ' ' + pill('Hecha', 'ok') : ''}</h2><button type="button" class="btn sm" data-ag-cerrar aria-label="Cerrar">✕</button></header>
    <form id="ag-form" class="ag-form">
      ${op ? `<p class="callout ag-op">${pill('Visita de la solicitud', 'info')} <b>${e2(op.titulo)}</b>${op.cliente_nombre ? ' · ' + e2(op.cliente_nombre) : ''}${op.cliente_tel ? ` · <a href="tel:${e2(soloDigitos(op.cliente_tel).length === 9 ? '+34' + soloDigitos(op.cliente_tel) : op.cliente_tel)}">${e2(op.cliente_tel)}</a>` : ''}${op.cliente_email ? ` · <a href="mailto:${e2(op.cliente_email)}">${e2(op.cliente_email)}</a>` : ''}</p>` : ''}
      <label class="w2">Qué<input id="ag-titulo" name="titulo" value="${e2(c.titulo)}" maxlength="200" required placeholder="Visita con el arquitecto, comida con…" ${dis}></label>
      <div class="w2 ag-tipos" role="group" aria-label="Tipo">${Object.entries(TIPOS).map(([k, t]) => `<label class="ag-tipo"><input type="radio" name="tipo" value="${k}" ${c.tipo === k ? 'checked' : ''} ${dis}><span>${esc(t)}</span></label>`).join('')}</div>
      <label>Día<input type="date" name="fecha" value="${e2(c.fecha)}" required ${dis}></label>
      <div class="ag-hd2"><label>Hora<input type="time" name="hora" value="${e2(c.todo_el_dia ? '' : c.hora)}" step="300" ${dis} ${c.todo_el_dia ? 'disabled' : ''}></label><label>Duración<select name="dur" ${dis}>${opts(durs, dur)}</select></label></div>
      <label>De quién<select name="usuario_email" ${dis} ${quienes.length < 2 ? 'disabled' : ''}>${opts(quienes.map((p) => [p.email, (p.email === yo() ? 'Yo · ' : '') + p.nombre]), c.usuario_email)}</select></label>
      <label>Dónde<input name="lugar" value="${e2(c.lugar || '')}" maxlength="200" placeholder="Dirección, obra, oficina…" ${dis}></label>
      <details class="w2 ag-vinc" ${c.cliente_id || c.obra_id ? 'open' : ''}><summary>Vincular a un cliente o a una obra</summary><div class="ag-vinc-g"><label>Cliente<select name="cliente_id" ${dis}>${clienteOpts(c.cliente_id)}</select></label><label>Obra<select name="obra_id" ${dis}>${obraOpts(c.obra_id, 'Sin obra')}</select></label></div></details>
      <label class="w2">Notas<textarea name="notas" rows="2" maxlength="1000" ${dis}>${e2(c.notas || '')}</textarea></label>
      <div class="w2 ag-ese-dia" id="ag-dia">${eseDia(c)}</div>
      <div class="w2 row ag-acc">${ed ? `<button class="btn primary" type="submit" ${ui.agBusy ? 'disabled' : ''}>${ui.agBusy ? 'Guardando…' : c.id ? 'Guardar cambios' : 'Apuntar cita'}</button>` : '<span class="muted small">Solo su dueño, Dirección o secretaría cambian esta cita.</span>'}
        ${ed && c.id && c.estado !== 'hecha' ? '<button class="btn" type="button" data-ag-estado="hecha">Hecha</button>' : ''}${ed && c.id && c.estado === 'hecha' ? '<button class="btn" type="button" data-ag-estado="activa">No está hecha</button>' : ''}
        ${ed && c.id ? `<button class="btn ${ui.agBorrar ? 'danger' : ''}" type="button" data-ag-estado="cancelada">${ui.agBorrar ? '¿Anular? Toca otra vez' : 'Anular cita'}</button>` : ''}
        <button class="btn" type="button" data-ag-ver="${e2(c.fecha)}">Ver la semana</button></div>
    </form></div>`;
  el.hidden = false; document.body.classList.add('con-modal');
}
const leerCita = () => { const f = document.getElementById('ag-form'); if (!f || !ui.agEdit) return; const fd = new FormData(f), c = ui.agEdit;
  ['titulo', 'fecha', 'lugar', 'notas', 'cliente_id', 'obra_id'].forEach((k) => { if (fd.has(k)) c[k] = String(fd.get(k) || '').trim(); });
  if (fd.has('tipo')) c.tipo = fd.get('tipo'); if (fd.has('usuario_email')) c.usuario_email = fd.get('usuario_email');
  const dur = f.elements.dur ? f.elements.dur.value : '60'; c.todo_el_dia = dur === 'dia'; if (!c.todo_el_dia) { c.duracion_min = Number(dur); if (fd.get('hora')) c.hora = String(fd.get('hora')).slice(0, 5); } };
function cambioCita(e) {
  if (!ui.agEdit) return; const n = e.target.name; leerCita();
  if (n === 'dur') { pintarCita(); const s = document.querySelector('#ag-form [name="dur"]'); if (s) s.focus(); return; }
  if (n === 'fecha' || n === 'usuario_email') { const d = document.getElementById('ag-dia'); if (d) d.innerHTML = eseDia(ui.agEdit); }
}
async function guardarCita(e) {
  e.preventDefault(); if (ui.agBusy || !ui.agEdit) return; leerCita();
  const c = ui.agEdit;
  if (!c.titulo) { toast('Pon qué es la cita.'); return; }
  if (!c.todo_el_dia && !/^\d{2}:\d{2}$/.test(c.hora || '')) { toast('Pon la hora o elige «Todo el día».'); return; }
  const p = { op: 'agenda_set', titulo: c.titulo, tipo: c.tipo, fecha: c.fecha, todo_el_dia: !!c.todo_el_dia, usuario_email: c.usuario_email && c.usuario_email !== 'direccion' ? c.usuario_email : undefined,
    lugar: c.lugar || '', notas: c.notas || '', cliente_id: c.cliente_id || '', obra_id: c.obra_id || '' };
  if (c.id) p.id = c.id; if (!c.todo_el_dia) { p.hora = c.hora; p.duracion_min = num(c.duracion_min) || 60; }
  if (c.oportunidad_id) p.oportunidad_id = c.oportunidad_id;
  Object.keys(p).forEach((k) => p[k] === undefined && delete p[k]);
  ui.agBusy = true; pintarCita();
  const visita = c.tipo === 'visita' && c.oportunidad_id;
  const r = await act(p, (visita ? 'Visita agendada' : c.id ? 'Cita guardada' : 'Cita apuntada') + ': ' + fechaCorta(c.fecha) + (c.todo_el_dia ? '' : ' a las ' + c.hora) + (visita ? '. La solicitud pasa a «visita agendada».' : '.'));
  ui.agBusy = false;
  if (r && r.ok !== false) cerrarCita(); else if (ui.agEdit) pintarCita();
}
async function clickCita(e) {
  if (e.target.id === 'ag-modal' || e.target.closest('[data-ag-cerrar]')) return cerrarCita();
  const b = e.target.closest('[data-ag-estado],[data-ag-ver]'); if (!b || !ui.agEdit) return;
  if (b.dataset.agVer) { const f = b.dataset.agVer; cerrarCita(); ui.agLun = lunesDe(f); ui.jTab = 'agenda'; G.ir('#mi-jornada'); return; }
  const est = b.dataset.agEstado, c = ui.agEdit;
  if (est === 'cancelada' && !ui.agBorrar) { ui.agBorrar = true; pintarCita(); setTimeout(() => { if (ui.agEdit && ui.agBorrar) { ui.agBorrar = null; pintarCita(); } }, 5000); return; }
  const r = await act({ op: 'agenda_estado', id: c.id, estado: est }, est === 'cancelada' ? 'Cita anulada.' : est === 'hecha' ? 'Cita marcada como hecha.' : 'Cita abierta de nuevo.');
  if (r && r.ok !== false) cerrarCita();
}

/* =====================================================================
   TAREAS POR OBRA
   ===================================================================== */
const tareasDe = (obraId) => (D().tareas || []).filter((t) => (obraId === undefined || String(t.obra_id || '') === String(obraId || '')));
function filaTarea(t) {
  const hoy = hoyISO(), f = t.fecha_limite ? String(t.fecha_limite).slice(0, 10) : '', hecha = t.estado === 'hecha', ed = perm('tareas');
  const cuando = !f ? '' : hecha ? fmtDc(f) : f < hoy ? pill('Vencía ' + fmtDc(f), 'crit') : f === hoy ? pill('Hoy', 'warn') : pill(fmtDc(f), '');
  return `<li class="tarea ${hecha ? 'hecha' : ''}"><label class="tarea-ok"><input type="checkbox" data-tarea-ok="${t.id}" ${hecha ? 'checked' : ''} ${ed ? '' : 'disabled'} aria-label="${hecha ? 'Hecha' : 'Pendiente'}: ${e2(t.texto)}"><span></span></label>
    <span class="tarea-t"><b>${e2(t.texto)}</b><span class="muted small">${[t.asignado ? e2(t.asignado) : '', t.origen === 'whatsapp' ? 'por WhatsApp' : '', hecha && t.hecha_por ? 'hecha por ' + e2(nombreCorto(t.hecha_por)) : ''].filter(Boolean).join(' · ')}</span></span>
    <span class="tarea-f">${hecha ? `<span class="muted small">${esc(cuando)}</span>` : cuando}</span>
    ${ed ? `<button class="btn sm ${ui.tBorrar === t.id ? 'danger' : ''}" type="button" data-tarea-del="${t.id}" aria-label="Borrar la tarea">${ui.tBorrar === t.id ? '¿Borrar?' : '✕'}</button>` : ''}</li>`;
}
const formTarea = (obraId) => !perm('tareas') ? '' : `<form class="tarea-form" data-tarea-form ${obraId ? `data-obra="${obraId}"` : ''}>
    ${obraId ? '' : `<select name="obra_id" aria-label="Obra">${obraOpts(ui.tObra || '', 'Oficina / general')}</select>`}
    <input name="texto" maxlength="300" required placeholder="Llevar dos borriquetas, avisar al pintor, apuntalar…" aria-label="Tarea">
    <input type="date" name="fecha_limite" aria-label="Para cuándo">
    <input name="asignado" maxlength="80" placeholder="Quién" aria-label="Quién la hace" list="tarea-quien">
    <button class="btn primary" type="submit" ${live.busy ? 'disabled' : ''}>Añadir</button>
    <datalist id="tarea-quien">${(D().operarios || []).filter((o) => o.activo !== false).map((o) => `<option value="${e2(String(o.nombre).split(' ')[0])}">`).join('')}</datalist></form>`;
function tareasObra(o) {
  const ts = tareasDe(o.id), pend = ts.filter((t) => t.estado === 'pendiente'), hechas = ts.filter((t) => t.estado === 'hecha');
  return panel(`Tareas de la obra ${e2(o.codigo)}`, `${formTarea(o.id)}
    ${pend.length ? `<ul class="tareas-l">${pend.map(filaTarea).join('')}</ul>` : vacio('Sin tareas pendientes en esta obra.')}
    ${hechas.length ? `<details class="tareas-h"><summary>${hechas.length} hecha${hechas.length > 1 ? 's' : ''} (últimos 30 días)</summary><ul class="tareas-l">${hechas.map(filaTarea).join('')}</ul></details>` : ''}
    <p class="muted small" style="margin:12px 0 0">Por WhatsApp a ATLAS: «tarea para la obra ${e2(o.codigo)}: llevar dos borriquetas» · «¿qué tareas tiene la obra ${e2(o.codigo)}?» · «hecha la 2 de la obra ${e2(o.codigo)}».</p>`,
    `${pend.length} pendiente${pend.length === 1 ? '' : 's'}<span class="agent">ATLAS</span>`);
}
function vistaTareas() {
  const todas = D().tareas || [], pend = todas.filter((t) => t.estado === 'pendiente'), hoy = hoyISO();
  const grupos = new Map(); pend.forEach((t) => { const k = t.obra_id || 0; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(t); });
  const orden = [...grupos.keys()].sort((a, b) => (a === 0) - (b === 0) || b - a);
  const venc = pend.filter((t) => t.fecha_limite && String(t.fecha_limite).slice(0, 10) < hoy).length, deHoy = pend.filter((t) => t.fecha_limite && String(t.fecha_limite).slice(0, 10) === hoy).length;
  const hechas = todas.filter((t) => t.estado === 'hecha');
  return `<div class="kpis kpis-mini"><div class="kpi"><span class="l">Pendientes</span><span class="v">${pend.length}</span><span class="d">en ${grupos.size} obra${grupos.size === 1 ? '' : 's'}</span></div><div class="kpi ${deHoy ? 'alerta' : ''}"><span class="l">Para hoy</span><span class="v">${deHoy}</span></div><div class="kpi ${venc ? 'alerta' : ''}"><span class="l">Vencidas</span><span class="v">${venc}</span></div><div class="kpi"><span class="l">Hechas (30 días)</span><span class="v">${hechas.length}</span></div></div>
  ${panel('Tareas por obra', `${formTarea(null)}
    ${orden.length ? orden.map((k) => { const o = k ? obraDe(k) : null; return `<section class="tareas-g"><h3>${o ? `<button type="button" class="link" data-go-obra="${o.id}" data-obra-tab-go="tareas"><span class="codigo">${e2(o.codigo)}</span> ${e2(o.titulo)}</button>` : 'Oficina / general'}<span class="muted small">${grupos.get(k).length}</span></h3><ul class="tareas-l">${grupos.get(k).map(filaTarea).join('')}</ul></section>`; }).join('') : vacio('No hay tareas pendientes. Añade la primera arriba o díctasela a ATLAS por WhatsApp.')}
    ${hechas.length ? `<details class="tareas-h" ${ui.tHechas ? 'open' : ''}><summary>${hechas.length} hecha${hechas.length > 1 ? 's' : ''} en los últimos 30 días</summary><ul class="tareas-l">${hechas.map((t) => { const o = obraDe(t.obra_id); return filaTarea(Object.assign({}, t, { asignado: [o ? 'Obra ' + o.codigo : '', t.asignado].filter(Boolean).join(' · ') })); }).join('')}</ul></details>` : ''}
    <p class="muted small" style="margin:12px 0 0">El listado que se llevaba en Excel, ahora por obra. También por WhatsApp a ATLAS: «tarea para la obra 36: avisar al pintor» o «¿qué tareas tengo?».</p>`,
    `${srcTag(isLive())}<span class="agent">ATLAS</span>`)}`;
}

/* =====================================================================
   MISSION CONTROL · visión de obras, solicitudes con su recorrido, obras en curso y pendientes de inicio
   ===================================================================== */
const abiertas = () => (D().oportunidades || []).filter((o) => ['nuevo', 'contactado', 'visita', 'presupuesto'].includes(o.etapa));
function vision() {
  if (!perm('ver_obras')) return '';
  const obras = D().obras || [], anio = hoyISO().slice(0, 4);
  const acept = obras.filter((o) => String(o.created_at || '').slice(0, 4) === anio), pend = obras.filter(pendInicio), sinPlan = pend.filter((o) => !o.fecha_inicio);
  const curso = obras.filter((o) => o.estado === 'en_curso'), paradas = obras.filter((o) => o.estado === 'parada'), sols = perm('crm') ? abiertas() : null;
  const tile = (attr, l, v, d, cls) => `<button type="button" class="kpi vis ${cls || ''}" ${attr}><span class="l">${esc(l)}</span><span class="v">${v}</span><span class="d">${d}</span></button>`;
  return `<div class="kpis mc-vision" aria-label="Visión de obras">
    ${sols ? tile('data-mc-ir="sol"', 'Solicitudes abiertas', sols.length, `${sols.filter((o) => o.etapa === 'nuevo').length} por decidir · ${sols.filter((o) => o.etapa === 'presupuesto').length} con presupuesto`, sols.some((o) => o.etapa === 'nuevo') ? 'alerta' : '') : ''}
    ${tile('data-mc-obras="todas"', 'Obras aceptadas en ' + anio, acept.length, 'importe' in (acept[0] || {}) ? esc(eur.format(acept.reduce((a, o) => a + num(o.importe), 0))) + ' contratados' : 'este año')}
    ${tile('data-mc-obras="pend"', 'Pendientes de inicio', pend.length, sinPlan.length ? `<b class="txt-warn">${sinPlan.length} sin planificar</b>` : pend.length ? 'todas planificadas' : 'ninguna', sinPlan.length ? 'alerta' : '')}
    ${tile('data-mc-obras="curso"', 'Obras en curso', curso.length, paradas.length ? `<b class="txt-warn">${paradas.length} parada${paradas.length > 1 ? 's' : ''}</b>` : 'ninguna parada')}
  </div>`;
}
// en la demostración el presupuesto de cada solicitud se lee de la lista; en real llega ya resuelto en el resumen (r4_api)
const conPres = (o) => { if (isLive() || !o) return o; const p = (DEMO.presupuestos || []).filter((x) => String(x.oportunidad_id) === String(o.id) && !x.ampliacion_de).sort((a, b) => b.id - a.id)[0];
  return Object.assign(o, p ? { pres_id: p.id, pres_codigo: p.codigo, pres_estado: p.estado, pres_fecha: p.fecha, obra_id: p.obra_id || o.obra_id || null } : { pres_id: null, pres_codigo: null, pres_estado: null }); };
const PASOS = ['Entrada', 'Se acepta', 'Visita', 'Presupuesto', 'Obra'];
const pasoDe = (o) => ({ nuevo: 0, contactado: 2, visita: 2, presupuesto: 3, aceptado: 4 }[o.etapa] ?? 0);
function contactoHTML(o) {
  const tel = o.cliente_tel ? soloDigitos(o.cliente_tel) : '', b = [];
  if (tel) b.push(`<a class="btn sm" href="tel:${e2(tel.length === 9 ? '+34' + tel : '+' + tel)}"><span class="ico">${ICO.tel}</span>${e2(o.cliente_tel)}</a>`, `<a class="btn sm" href="https://wa.me/${e2(telWa(o.cliente_tel))}" target="_blank" rel="noopener"><span class="ico">${ICO.wa}</span>WhatsApp</a>`);
  if (o.cliente_email) b.push(`<a class="btn sm" href="mailto:${e2(o.cliente_email)}"><span class="ico">${ICO.mail}</span>${e2(o.cliente_email)}</a>`);
  if (!b.length) b.push(pill('Sin teléfono ni correo', 'warn'));
  const m = (D().mensajes || []).find((x) => x.oportunidad_id === o.id);
  if (m) b.push(`<button class="btn sm" type="button" data-open-msg="${m.id}">Ver el mensaje</button>`);
  if (o.cliente_id) b.push(`<button class="btn sm" type="button" data-open-cli="${e2(o.cliente_id)}">Ficha</button>`);
  return b.join('');
}
function rechazoHTML(o) {
  const nombre = String(o.cliente_nombre || '').split(' ')[0] || 'cliente';
  const msg = String(R.cfg().solicitud_rechazo_texto || 'Buenos días, {nombre}:\n\nSintiéndolo mucho, no podemos atender su solicitud («{titulo}»).\n\nUn saludo,\nR4 Rehabilitación de Estructuras').replace(/\{nombre\}/g, nombre).replace(/\{titulo\}/g, o.titulo || '');
  const asunto = 'R4 Rehabilitación de Estructuras · su solicitud';
  return `<form class="sol-rech" data-sol-rech="${o.id}">
      <label>Motivo (queda en R4, no se envía)<input name="motivo" maxlength="300" list="sol-motivos" placeholder="Fuera de Mallorca, no es nuestro trabajo, sin capacidad…"></label>
      <datalist id="sol-motivos"><option value="Fuera de Mallorca"><option value="No es nuestro tipo de trabajo"><option value="Sin capacidad por carga de obra"><option value="Obra demasiado pequeña"></datalist>
      <label>Mensaje para ${e2(o.cliente_nombre || 'el cliente')}<textarea name="mensaje" rows="6" maxlength="2000" data-sol-msg data-asunto="${e2(asunto)}">${e2(msg)}</textarea></label>
      <div class="row">
        ${o.cliente_email ? `<a class="btn primary" data-sol-aviso="correo" data-id="${o.id}" href="mailto:${e2(o.cliente_email)}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(msg)}">No se acepta · abrir el correo</a>` : ''}
        ${o.cliente_tel ? `<a class="btn ${o.cliente_email ? '' : 'primary'}" data-sol-aviso="whatsapp" data-id="${o.id}" href="https://wa.me/${e2(telWa(o.cliente_tel))}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">No se acepta · abrir WhatsApp</a>` : ''}
        <button class="btn" type="button" data-sol-aviso="ninguno" data-id="${o.id}">No se acepta, sin avisar</button><button class="btn" type="button" data-sol="rech-cancelar" data-id="${o.id}">Cancelar</button></div>
      <p class="muted small" style="margin:0">El mensaje se abre ya escrito en tu correo o tu WhatsApp para que lo envíes tú. La plantilla se cambia en Configuración.</p></form>`;
}
function tarjetaSolicitud(o) {
  conPres(o);
  const paso = pasoDe(o), cita = citas().find((a) => a.tipo === 'visita' && String(a.oportunidad_id) === String(o.id));
  const vis = o.visita_at ? { f: fechaLocal(o.visita_at), h: horaLocal(o.visita_at) } : null, pasada = vis && vis.f < hoyISO();
  const conf = (k, txt, txt2, cls) => `<button class="btn ${ui.solConf === k + ':' + o.id ? 'danger' : cls || ''}" type="button" data-sol="${k}" data-id="${o.id}" ${live.busy ? 'disabled' : ''}>${ui.solConf === k + ':' + o.id ? txt2 : txt}</button>`;
  let estado = '', acc = '';
  const ed = R.puedeEditar();
  if (o.etapa === 'nuevo') {
    estado = `${pill('Por decidir', 'warn')}<span class="muted small">Entró ${esc(fmtFecha(o.created_at))}${o.canal ? ' por ' + esc(o.canal === 'gmail' ? 'correo' : o.canal) : ''}</span>`;
    acc = ed ? `<button class="btn primary" type="button" data-sol="aceptar" data-id="${o.id}" ${live.busy ? 'disabled' : ''}>Se acepta</button><button class="btn" type="button" data-sol="rechazar" data-id="${o.id}" aria-expanded="${ui.solRech === o.id}">No se acepta</button>` : '';
  } else if (o.etapa === 'contactado') {
    estado = `${pill('Aceptada', 'ok')}${pill('Visita por agendar', 'warn')}`;
    acc = `${perm('agenda') ? `<button class="btn primary" type="button" data-sol="visita" data-id="${o.id}">Agendar visita</button>` : ''}${perm('presupuestos') ? `<button class="btn" type="button" data-sol="presupuestar" data-id="${o.id}">Presupuestar sin visita</button>` : ''}${ed ? `<button class="btn" type="button" data-sol="rechazar" data-id="${o.id}">No se acepta</button>` : ''}`;
  } else if (o.etapa === 'visita') {
    estado = vis ? `${pill((pasada ? 'Visita hecha · ' : 'Visita agendada · ') + fechaCorta(vis.f) + ' ' + vis.h, pasada ? '' : 'ok')}${cita ? `<span class="muted small">${e2(persona(cita.usuario_email).nombre)}</span>` : ''}${pasada ? pill('Pendiente de presupuestar', 'warn') : ''}` : pill('Visita', 'info');
    acc = `${perm('presupuestos') ? `<button class="btn ${pasada ? 'primary' : ''}" type="button" data-sol="presupuestar" data-id="${o.id}">Presupuestar</button>` : ''}${perm('agenda') ? `<button class="btn" type="button" data-sol="visita" data-id="${o.id}">${vis ? 'Cambiar la visita' : 'Agendar visita'}</button>` : ''}`;
  } else if (o.etapa === 'presupuesto') {
    if (!o.pres_id) { estado = pill('Pendiente de presupuestar', 'warn'); acc = perm('presupuestos') ? `<button class="btn primary" type="button" data-sol="presupuestar" data-id="${o.id}">Presupuestar</button>` : ''; }
    else if (o.pres_estado === 'borrador') { estado = `${pill('Presupuesto ' + o.pres_codigo + ' · pendiente de emitir', 'warn')}`;
      acc = `<button class="btn primary" type="button" data-go-pres="${o.pres_id}">Abrir el presupuesto</button>${perm('presupuestos') ? `<button class="btn" type="button" data-sol="emitido" data-id="${o.id}" ${live.busy ? 'disabled' : ''}>Marcar emitido</button>` : ''}`; }
    else { estado = `${pill('Presupuesto ' + o.pres_codigo + ' emitido' + (o.pres_fecha ? ' · ' + fmtDc(o.pres_fecha) : ''), 'info')}<span class="muted small">Esperando respuesta</span>`;
      acc = `${perm('aprobar') ? conf('pres-ok', 'Aceptado', '¿Aceptado? Abre la obra', 'primary') : ''}${perm('presupuestos') ? conf('pres-no', 'No aceptado', '¿No aceptado? Toca otra vez') : ''}<button class="btn" type="button" data-go-pres="${o.pres_id}">Abrir el presupuesto</button>`; }
  }
  return `<article class="sol ${o.etapa === 'nuevo' ? 'nueva' : ''}" id="sol-${o.id}">
      <header><h3>${e2(o.titulo)}</h3>${o.urgencia ? pill('Urgencia ' + o.urgencia, R.urgCls(o.urgencia)) : ''}</header>
      <p class="sol-quien">${e2([o.cliente_nombre, o.cliente_empresa, [o.direccion_obra, o.municipio].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'Sin datos del cliente')}</p>
      ${o.resumen || o.servicio ? `<p class="sol-que">${o.servicio ? `<b>${e2(o.servicio)}.</b> ` : ''}${e2(o.resumen || '')}</p>` : ''}
      <div class="sol-contacto">${contactoHTML(o)}</div>
      <ol class="sol-pasos" aria-label="Recorrido de la solicitud">${PASOS.map((p, i) => `<li class="${i < paso ? 'ok' : i === paso ? 'now' : ''}"><i></i><span>${p}</span></li>`).join('')}</ol>
      <div class="sol-estado">${estado}</div>
      ${ui.solRech === o.id ? rechazoHTML(o) : acc ? `<div class="row sol-acc">${acc}</div>` : ''}
    </article>`;
}
function solicitudes() {
  if (!perm('crm')) return '';
  const ord = { nuevo: 0, contactado: 1, visita: 2, presupuesto: 3 };
  const ab = abiertas().sort((a, b) => ord[a.etapa] - ord[b.etapa] || String(b.created_at).localeCompare(String(a.created_at)));
  const ver = ui.solTodas ? ab : ab.slice(0, 6), perd = (D().oportunidades || []).filter((o) => o.etapa === 'perdido').slice(0, 12);
  return `<div id="mc-sol">${panel('Solicitudes · de la entrada a la obra', `${ab.length ? `<div class="sol-grid">${ver.map(tarjetaSolicitud).join('')}</div>` : `<div class="empty"><b>Sin solicitudes abiertas</b><span>Cuando entre un correo o un WhatsApp de cliente, aparecerá aquí con su contacto.</span></div>`}
    <div class="row sol-pie">${ab.length > 6 ? `<button class="btn" type="button" data-sol="todas">${ui.solTodas ? 'Ver menos' : 'Ver las ' + ab.length}</button>` : ''}<a class="btn" href="#crm">Abrir el CRM</a>
      ${perd.length ? `<button class="btn" type="button" data-sol="perdidas" aria-expanded="${!!ui.solPerdidas}">${perd.length} no aceptada${perd.length > 1 ? 's' : ''}</button>` : ''}</div>
    ${ui.solPerdidas && perd.length ? `<ul class="sol-perd">${perd.map((o) => `<li><span><b>${e2(o.titulo)}</b><span class="muted small" style="display:block">${e2([o.cliente_nombre, o.motivo_perdida, o.rechazo_aviso && o.rechazo_aviso !== 'ninguno' ? 'avisado por ' + o.rechazo_aviso : ''].filter(Boolean).join(' · '))}</span></span>${R.puedeEditar() ? `<button class="btn sm" type="button" data-sol="reabrir" data-id="${o.id}">Reabrir</button>` : ''}</li>`).join('')}</ul>` : ''}`,
    `${srcTag(isLive())}${pill(ab.length + ' abierta' + (ab.length === 1 ? '' : 's'), ab.some((o) => o.etapa === 'nuevo') ? 'warn' : '')}`)}</div>`;
}
function obrasCurso() {
  if (!perm('ver_obras')) return '';
  const hoy = hoyISO(), os = (D().obras || []).filter((o) => ['en_curso', 'parada'].includes(o.estado));
  return panel('Obras en curso', os.length ? `<ul class="obras-mini mc">${os.map((o) => { const fin = String(o.fecha_fin || '').slice(0, 10), tarde = o.estado === 'en_curso' && fin && fin < hoy;
    return `<li><button type="button" data-go-obra="${o.id}"><span class="codigo">${e2(o.codigo)}</span><span><b>${e2(o.titulo)}</b><span class="muted small" style="display:block">${e2([o.cliente_nombre || o.cliente_empresa, 'fin ' + fmtD(o.fecha_fin)].filter(Boolean).join(' · '))}</span>${R.prog(Math.min(100, num(o.avance)), o.estado === 'parada' ? 'warn' : num(o.avance) > 100 ? 'crit' : '')}</span>
      <span class="mc-pills">${o.estado === 'parada' ? pill('Parada', 'warn') : tarde ? pill('Fuera de plazo', 'crit') : o.control_pendiente ? pill('Control pendiente', 'warn') : pill('En plazo', 'ok')}${ejecPill(o)}</span></button></li>`; }).join('')}</ul>` : vacio('Sin obras en curso.'), `${srcTag(isLive())}${os.length}`, true);
}
function obrasPendientes() {
  if (!perm('ver_obras')) return '';
  const hoy = hoyISO(), os = (D().obras || []).filter(pendInicio).sort((a, b) => (a.fecha_inicio ? 1 : 0) - (b.fecha_inicio ? 1 : 0) || String(a.fecha_inicio).localeCompare(String(b.fecha_inicio)));
  const cuando = (o) => { if (!o.fecha_inicio) return pill('Sin planificar', 'warn'); const n = difDias(hoy, o.fecha_inicio); return n < 0 ? pill('Debía empezar hace ' + -n + ' día' + (n === -1 ? '' : 's'), 'crit') : pill('Planificada · ' + (n === 0 ? 'empieza hoy' : n === 1 ? 'empieza mañana' : 'empieza en ' + n + ' días'), 'ok'); };
  return `<div id="mc-pend">${panel('Obras pendientes de inicio', os.length ? `<ul class="obras-mini mc">${os.map((o) => `<li><button type="button" data-go-obra="${o.id}" data-obra-tab-go="datos"><span class="codigo">${e2(o.codigo)}</span><span><b>${e2(o.titulo)}</b><span class="muted small" style="display:block">${e2([o.cliente_nombre || o.cliente_empresa, o.fecha_inicio ? 'inicio ' + fmtD(o.fecha_inicio) : '', 'importe' in o && num(o.importe) ? eur.format(num(o.importe)) : ''].filter(Boolean).join(' · '))}</span></span>
      <span class="mc-pills">${cuando(o)}${ejecPill(o)}</span></button>${!o.fecha_inicio && perm('obras') ? `<a class="btn sm primary" href="#planning">Planificar</a>` : ''}</li>`).join('')}</ul>
      <p class="muted small" style="padding:0 16px 14px;margin:0">Las obras entran aquí al aceptar su presupuesto. Sin planificar → ponles día y cuadrilla en <a href="#planning">06 · Planning</a>.</p>` : vacio('Ninguna obra aceptada pendiente de empezar.'),
    `${srcTag(isLive())}${os.filter((o) => !o.fecha_inicio).length ? pill(os.filter((o) => !o.fecha_inicio).length + ' sin planificar', 'warn') : os.length}`, true)}</div>`;
}
R.MC = { vision, solicitudes, obrasCurso, obrasPendientes, agendaHoy: () => (perm('ver_agenda') ? agendaHoyPanel(false) : '') };
R.A = { vistaAgenda, vistaTareas, tareasObra, agendaHoyPanel, abrirCita };

Object.assign(INFO, {
  'mi-jornada': 'Tu día: lo que te toca hoy según tu rol, la AGENDA del equipo (semana con sus citas; cada uno la suya, Dirección y secretaría las de todos) y las TAREAS de cada obra. Agenda y tareas también se dictan o se piden a ATLAS por WhatsApp.',
  planning: 'Quién hace cada obra y hasta cuándo: verde = cuadrilla de R4, violeta = subcontrata, las dos = mixta; rayado = pendiente de inicio; naranja = parada. Toca una barra para parar o reanudar la obra o cambiar sus fechas; arrastra su borde derecho para estirarla o encogerla (queda como fin por contrato). Arriba, las obras aceptadas que faltan por planificar.',
  obras: 'Cada obra con su cuadrilla o su subcontrata, partes de personal, presupuesto con ampliaciones y modificados, costes directos y margen, certificaciones y su lista de tareas. Una obra aceptada queda «pendiente de inicio» hasta que arranca; se puede parar y reanudar, y fijar el fin por contrato.'
});

/* ---------- eventos ---------- */
view.addEventListener('click', (e) => {
  const col = e.target.closest('.ag-col');
  const t = e.target.closest('[data-ag-cita],[data-ag-nueva],[data-ag-sem],[data-ag-quien],[data-tarea-del],[data-sol],[data-sol-aviso],[data-mc-ir],[data-mc-obras]');
  if (!t) {
    if (col && perm('agenda') && !e.target.closest('.ag-ev')) {   // hueco de la semana → cita a esa hora
      const r = col.getBoundingClientRect(), m = Number(col.dataset.h0) * 60 + Math.floor((e.clientY - r.top) / HPX * 2) * 30;
      ui.agFoco = null; abrirCita({ fecha: col.dataset.agDia, hora: hhmm(Math.max(0, Math.min(1410, m))), usuario_email: ui.agQuien && ui.agQuien !== 'todos' && perm('agenda_todos') ? ui.agQuien : yo() });
    }
    return;
  }
  const ds = t.dataset;
  if (ds.agCita) { const a = citas().find((x) => String(x.id) === ds.agCita); if (a) { ui.agFoco = t; abrirCita(Object.assign({}, a)); } return; }
  if (ds.agNueva !== undefined) { ui.agFoco = t; abrirCita({ fecha: ds.agNueva || (ui.agLun && ui.jTab === 'agenda' && !(hoyISO() >= ui.agLun && hoyISO() <= addDias(ui.agLun, 6)) ? ui.agLun : hoyISO()), usuario_email: ui.agQuien && ui.agQuien !== 'todos' && perm('agenda_todos') ? ui.agQuien : yo() }); return; }
  if (ds.agSem !== undefined) { ui.agLun = ds.agSem === '0' ? lunesDe(hoyISO()) : addDias(ui.agLun || lunesDe(hoyISO()), Number(ds.agSem) * 7); render(); return; }
  if (ds.agQuien) { ui.agQuien = ds.agQuien; render(); return; }
  if (ds.tareaDel) { const id = Number(ds.tareaDel); if (ui.tBorrar !== id) { ui.tBorrar = id; render(); setTimeout(() => { if (ui.tBorrar === id) { ui.tBorrar = null; render(); } }, 5000); return; } ui.tBorrar = null; return act({ op: 'tarea_del', id }, 'Tarea borrada.'); }
  if (ds.mcIr === 'sol') { const s = document.getElementById('mc-sol'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (ds.mcObras) { ui.obrasFiltro = ds.mcObras; ui.obraId = null; G.ir('#obras'); return; }
  if (ds.solAviso) {   // «no se acepta»: queda registrado y el enlace abre el correo o WhatsApp con el mensaje ya escrito
    const id = Number(ds.id), f = t.closest('form'), motivo = f ? String(new FormData(f).get('motivo') || '').trim() : '';
    ui.solRech = null; act({ op: 'solicitud_estado', id, accion: 'rechazar', motivo: motivo || undefined, aviso: ds.solAviso }, ds.solAviso === 'ninguno' ? 'Solicitud no aceptada.' : 'Solicitud no aceptada: envía el mensaje que se ha abierto en tu ' + (ds.solAviso === 'correo' ? 'correo' : 'WhatsApp') + '.');
    return;
  }
  if (ds.sol) {
    const id = Number(ds.id), o = conPres((D().oportunidades || []).find((x) => x.id === id));
    const dosToques = (k, fn) => { const key = k + ':' + id; if (ui.solConf !== key) { ui.solConf = key; render(); setTimeout(() => { if (ui.solConf === key) { ui.solConf = null; render(); } }, 5000); return; } ui.solConf = null; fn(); };
    if (ds.sol === 'todas') { ui.solTodas = !ui.solTodas; render(); return; }
    if (ds.sol === 'perdidas') { ui.solPerdidas = !ui.solPerdidas; render(); return; }
    if (!o) return;
    if (ds.sol === 'aceptar') return act({ op: 'solicitud_estado', id, accion: 'aceptar' }, 'Solicitud aceptada: agenda la visita.');
    if (ds.sol === 'rechazar') { ui.solRech = ui.solRech === id ? null : id; render(); const f = view.querySelector('.sol-rech input'); if (f) f.focus(); return; }
    if (ds.sol === 'rech-cancelar') { ui.solRech = null; render(); return; }
    if (ds.sol === 'reabrir') return act({ op: 'solicitud_estado', id, accion: 'reabrir' }, 'Solicitud reabierta.');
    if (ds.sol === 'visita') { const cita = citas().find((a) => a.tipo === 'visita' && String(a.oportunidad_id) === String(id)); ui.agFoco = t;
      return abrirCita(cita ? Object.assign({}, cita) : { titulo: 'Visita · ' + o.titulo, tipo: 'visita', oportunidad_id: id, cliente_id: o.cliente_id || '', lugar: [o.direccion_obra, o.municipio].filter(Boolean).join(', '), fecha: G.laborables(addDias(hoyISO(), 1), 1), hora: '09:00', duracion_min: 60 }); }
    if (ds.sol === 'presupuestar') { if (R.P && R.P.nuevoDesde) R.P.nuevoDesde({ oportunidad_id: id, cliente_id: o.cliente_id || '', titulo: o.titulo, ubicacion: [o.direccion_obra, o.municipio].filter(Boolean).join(', ') }); return; }
    if (ds.sol === 'emitido') return act({ op: 'presupuesto_estado', id: o.pres_id, estado: 'enviado' }, 'Presupuesto ' + o.pres_codigo + ' marcado como emitido.');
    if (ds.sol === 'pres-ok') return dosToques('pres-ok', () => act({ op: 'presupuesto_estado', id: o.pres_id, estado: 'aceptado' }, 'Presupuesto ' + o.pres_codigo + ' aceptado: la obra queda pendiente de inicio (sin planificar).'));
    if (ds.sol === 'pres-no') return dosToques('pres-no', () => act({ op: 'presupuesto_estado', id: o.pres_id, estado: 'rechazado' }, 'Presupuesto ' + o.pres_codigo + ' no aceptado.'));
  }
});
document.addEventListener('keydown', (e) => {   // la ventana de la cita: Escape la cierra y el tabulador no sale de ella
  if (!ui.agEdit) return; const m = document.getElementById('ag-modal'); if (!m || m.hidden) return;
  if (e.key === 'Escape') { e.preventDefault(); return cerrarCita(); }
  if (e.key !== 'Tab') return;
  const fs = [...m.querySelectorAll('button, input, select, textarea, summary, a[href]')].filter((x) => !x.disabled && x.offsetParent !== null); if (!fs.length) return;
  const a = document.activeElement, pri = fs[0], ult = fs[fs.length - 1];
  if (!m.contains(a) || a === m.querySelector('.ag-caja')) { e.preventDefault(); (e.shiftKey ? ult : pri).focus(); }
  else if (e.shiftKey && a === pri) { e.preventDefault(); ult.focus(); } else if (!e.shiftKey && a === ult) { e.preventDefault(); pri.focus(); }
});
view.addEventListener('change', (e) => { if (e.target.dataset.tareaOk) { const id = Number(e.target.dataset.tareaOk); act({ op: 'tarea_estado', id, estado: e.target.checked ? 'hecha' : 'pendiente' }, e.target.checked ? 'Tarea hecha.' : 'Tarea pendiente otra vez.'); } if (e.target.name === 'obra_id' && e.target.closest('[data-tarea-form]')) ui.tObra = e.target.value; });
view.addEventListener('input', (e) => {   // el mensaje de «no se acepta» editado viaja en los enlaces de correo y WhatsApp
  if (e.target.dataset.solMsg === undefined) return; const f = e.target.closest('form'), msg = e.target.value;
  f.querySelectorAll('[data-sol-aviso="correo"]').forEach((a) => { a.href = a.href.split('?')[0] + '?subject=' + encodeURIComponent(e.target.dataset.asunto) + '&body=' + encodeURIComponent(msg); });
  f.querySelectorAll('a[data-sol-aviso="whatsapp"]').forEach((a) => { a.href = a.href.split('?')[0] + '?text=' + encodeURIComponent(msg); });
});
view.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.dataset.solRech !== undefined) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (f.dataset.tareaForm === undefined) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const fd = new FormData(f), obra = f.dataset.obra || fd.get('obra_id') || '';
  const texto = String(fd.get('texto') || '').trim(); if (!texto) return;
  act({ op: 'tarea_set', obra_id: obra, texto, fecha_limite: fd.get('fecha_limite') || '', asignado: String(fd.get('asignado') || '').trim() }, 'Tarea añadida' + (obra && obraDe(obra) ? ' a la obra ' + obraDe(obra).codigo : '') + '.');
}, true);
})();
