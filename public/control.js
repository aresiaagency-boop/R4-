/* R4 · v1.10 «ATLAS · control en tiempo real» — sustituye al mapa «Conexiones en tiempo real» de Mission Control.
   Todo a la vez, calculado con los mismos datos que el resto de la plataforma (nada inventado, nada que el rol no pueda ver):
   · lo CRÍTICO y lo URGENTE, cada cosa con su atajo para resolverla
   · los MENSAJES de correo y WhatsApp según entran
   · MÉTRICAS: mensajes de 7 días (gráfica), presupuestos aceptados, obras en plazo, cartera por ejecutar, citas de la semana
   · cada FRENTE de R4 (también los vehículos) con su estado y el agente que lo lleva (ATLAS, ECO, DÉDALO, KAIRÓS, HEFESTO)
   · el PULSO de las conexiones (lo que antes contaba el mapa)
   Usa window.R4 (app.js), R4.G (gestion.js) y R4.MC (agenda.js). Colores de la gráfica comprobados (daltonismo y contraste) sobre el fondo oscuro. */
(() => {
'use strict';
const R = window.R4; if (!R || !R.G || !R.MC) return;
const { live, panel, pill, esc, e2, eur, render, fmtFecha, srcTag, isLive, ICO } = R;
const G = R.G, { perm, num, hoyISO, addDias, difDias, fmtD, pendInicio, pc, ui } = G;
const D = () => R.D(), DEMO = R.DEMO, view = document.getElementById('view');
Object.assign(ui, { acMas: {} });

/* ---------- utilidades ---------- */
const pl = (n, uno, varios) => n + ' ' + (n === 1 ? uno : varios);
const f10 = (s) => String(s || '').slice(0, 10);
const diaLocal = (ts) => new Date(ts).toLocaleDateString('sv-SE', { timeZone: R.TZ });
const horaLocal = () => new Date().toLocaleTimeString('sv-SE', { timeZone: R.TZ, hour: '2-digit', minute: '2-digit' });
const hace = (ts) => {
  if (!ts) return '';
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 90) return 'ahora mismo'; if (s < 3600) return 'hace ' + Math.floor(s / 60) + ' min'; if (s < 86400) return 'hace ' + Math.floor(s / 3600) + ' h';
  const d = Math.floor(s / 86400); return d === 1 ? 'ayer' : d < 30 ? 'hace ' + d + ' días' : fmtFecha(ts);
};
const lunesDe = (s) => { const x = new Date(s + 'T12:00:00'); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return G.iso(x); };
// estado: siempre icono + palabra (nunca solo el color)
const ICONO = {
  crit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5 22 20H2z"/><path d="M12 10v4.5M12 17.3v.2"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 2"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.8L16.2 9.5"/></svg>',
  off: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>'
};
const PALABRA = { crit: 'Crítico', warn: 'Atención', ok: 'En orden', off: 'Sin conectar' };
const ico = (e) => `<span class="ac-ic ${e}">${ICONO[e] || ICONO.off}</span>`;

/* ---------- demostración: serie de mensajes de 14 días (los dos últimos días salen de la bandeja de ejemplo) ---------- */
function serieDemo() {
  const hoy = hoyISO(), base = [[2, 1], [3, 2], [1, 0], [0, 1], [4, 3], [2, 2], [3, 1], [2, 3], [4, 2], [1, 1], [0, 2], [3, 4]];
  const cuenta = (dia, canal) => (DEMO.mensajes || []).filter((m) => m.canal === canal && diaLocal(m.recibido_at) === dia).length;
  return Array.from({ length: 14 }, (_, i) => { const dia = addDias(hoy, i - 13);
    return i >= 12 ? { dia, gmail: cuenta(dia, 'gmail'), whatsapp: cuenta(dia, 'whatsapp') } : { dia, gmail: base[i][0], whatsapp: base[i][1] }; });
}

/* =====================================================================
   ANÁLISIS: de los datos de la plataforma a «qué no puede esperar»
   ===================================================================== */
function analizar() {
  const d = D(), hoy = hoyISO(), k = d.kpis || {}, c = R.cfg(), ch = d.canales || {};
  const crit = [], urg = [];
  const crm = perm('crm'), ops = crm ? (d.oportunidades || []) : [], msgs = crm ? (d.mensajes || []) : [];
  const obras = perm('ver_obras') ? (d.obras || []) : [];
  const tareas = (d.tareas || []).filter((t) => t.estado === 'pendiente');
  const citas = perm('ver_agenda') ? (d.agenda || []).filter((a) => a.estado !== 'cancelada') : [];
  const pres = perm('ver_presupuestos') ? (d.presupuestos || []) : [];
  const serie = crm ? (isLive() ? (d.serie_mensajes || []) : serieDemo()) : [];
  const sHoy = serie[serie.length - 1] || null;

  // --- solicitudes: de la entrada a la obra
  const abiertas = ops.filter((o) => ['nuevo', 'contactado', 'visita', 'presupuesto'].includes(o.etapa));
  const nuevas = ops.filter((o) => o.etapa === 'nuevo'), altas = nuevas.filter((o) => o.urgencia === 'alta'), resto = nuevas.filter((o) => o.urgencia !== 'alta');
  altas.forEach((o) => crit.push({ t: 'Solicitud urgente sin decidir: ' + o.titulo, d: [o.cliente_nombre, 'entró ' + hace(o.created_at)].filter(Boolean).join(' · '), attr: 'data-mc-ir="sol"' }));
  if (resto.length) urg.push({ t: pl(resto.length, 'solicitud por decidir', 'solicitudes por decidir'), d: 'La más antigua entró ' + hace(resto.map((o) => o.created_at).sort()[0]), attr: 'data-mc-ir="sol"' });
  const sinVisita = ops.filter((o) => o.etapa === 'contactado');
  if (sinVisita.length) urg.push({ t: pl(sinVisita.length, 'visita por agendar', 'visitas por agendar'), d: sinVisita.slice(0, 2).map((o) => o.titulo).join(' · '), attr: 'data-mc-ir="sol"' });

  // --- avisos de WhatsApp a Dirección que no salieron
  if (crm && num(k.errores_wa)) { const m = msgs.find((x) => x.estado === 'error_wa');
    crit.push({ t: pl(num(k.errores_wa), 'aviso a Dirección no se envió', 'avisos a Dirección no se enviaron') + ' por WhatsApp', d: (m && m.wa_error) || 'Revisa Evolution: QR vinculado y apikey', href: '#bandeja' }); }

  // --- obras: fuera de plazo, sin empezar, paradas, sin planificar, sin parte
  const curso = obras.filter((o) => o.estado === 'en_curso'), paradas = obras.filter((o) => o.estado === 'parada'), pend = obras.filter(pendInicio), sinPlan = pend.filter((o) => !o.fecha_inicio);
  const tarde = curso.filter((o) => o.fecha_fin && f10(o.fecha_fin) < hoy), noEmpezo = pend.filter((o) => o.fecha_inicio && f10(o.fecha_inicio) < hoy);
  tarde.forEach((o) => crit.push({ t: `Obra ${o.codigo} fuera de plazo: ${pl(difDias(f10(o.fecha_fin), hoy), 'día', 'días')}`, d: `${o.titulo} · debía acabar el ${fmtD(o.fecha_fin)} · avance ${pc(o.avance)}`, attr: `data-go-obra="${Number(o.id)}"` }));
  noEmpezo.forEach((o) => crit.push({ t: `Obra ${o.codigo} debía empezar hace ${pl(difDias(f10(o.fecha_inicio), hoy), 'día', 'días')}`, d: o.titulo, attr: `data-go-obra="${Number(o.id)}"` }));
  paradas.forEach((o) => urg.push({ t: `Obra ${o.codigo} parada · ${pl(num(o.dias_parada), 'día laborable', 'días laborables')}`, d: [o.titulo, o.parada_motivo].filter(Boolean).join(' · '), attr: `data-go-obra="${Number(o.id)}"` }));
  if (sinPlan.length) urg.push({ t: pl(sinPlan.length, 'obra aceptada sin planificar', 'obras aceptadas sin planificar'), d: sinPlan.slice(0, 3).map((o) => o.codigo + ' · ' + o.titulo).join(' — '), href: '#planning' });
  const sinParte = perm('partes') ? curso.filter((o) => o.control_pendiente) : [];
  if (sinParte.length) urg.push({ t: pl(sinParte.length, 'obra sin el parte de personal al día', 'obras sin el parte de personal al día'), d: 'Obra ' + sinParte.map((o) => o.codigo).join(', '), attr: `data-go-obra="${Number(sinParte[0].id)}" data-obra-tab-go="parte"` });

  // --- tareas de obra
  const venc = tareas.filter((t) => t.fecha_limite && f10(t.fecha_limite) < hoy), deHoy = tareas.filter((t) => f10(t.fecha_limite) === hoy);
  if (venc.length) crit.push({ t: pl(venc.length, 'tarea de obra vencida', 'tareas de obra vencidas'), d: venc.slice(0, 2).map((t) => t.texto).join(' · '), attr: 'data-j-tab="tareas"' });
  if (deHoy.length) urg.push({ t: pl(deHoy.length, 'tarea de obra para hoy', 'tareas de obra para hoy'), d: deHoy.slice(0, 2).map((t) => t.texto).join(' · '), attr: 'data-j-tab="tareas"' });

  // --- agenda de hoy
  const hoyC = citas.filter((a) => a.fecha === hoy), pendHoy = hoyC.filter((a) => a.estado !== 'hecha').sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
  const prox = pendHoy.find((a) => a.todo_el_dia || a.hora >= horaLocal());
  if (prox) urg.push({ t: `Próxima cita${prox.todo_el_dia ? ' (hoy)' : ' a las ' + prox.hora}: ${prox.titulo}`, d: [prox.lugar, pl(pendHoy.length, 'cita pendiente hoy', 'citas pendientes hoy')].filter(Boolean).join(' · '), attr: 'data-j-tab="agenda"' });
  const lun = lunesDe(hoy), semana = citas.filter((a) => a.fecha >= lun && a.fecha <= addDias(lun, 6));

  // --- presupuestos: por emitir, sin respuesta, a punto de caducar
  const borradores = pres.filter((p) => p.estado === 'borrador'), enviados = pres.filter((p) => p.estado === 'enviado');
  const porEmitir = borradores.filter((p) => p.oportunidad_id && !p.ampliacion_de);
  if (porEmitir.length) urg.push({ t: pl(porEmitir.length, 'presupuesto pendiente de emitir', 'presupuestos pendientes de emitir'), d: porEmitir.slice(0, 2).map((p) => p.codigo + ' · ' + p.titulo).join(' — '), attr: `data-go-pres="${Number(porEmitir[0].id)}"` });
  const lentos = [];
  enviados.forEach((p) => {
    const dias = difDias(f10(p.fecha || p.updated_at || p.created_at), hoy), caduca = num(p.validez_dias) ? num(p.validez_dias) - dias : null;
    if (caduca !== null && caduca >= 0 && caduca <= 5) { lentos.push(p); urg.push({ t: `Presupuesto ${p.codigo} caduca ${caduca === 0 ? 'hoy' : 'en ' + pl(caduca, 'día', 'días')}`, d: [p.titulo, p.cliente_nombre].filter(Boolean).join(' · '), attr: `data-go-pres="${Number(p.id)}"` }); }
    else if (dias >= 7) { lentos.push(p); urg.push({ t: `Presupuesto ${p.codigo} sin respuesta hace ${pl(dias, 'día', 'días')}`, d: [p.titulo, p.cliente_nombre].filter(Boolean).join(' · '), attr: `data-go-pres="${Number(p.id)}"` }); }
  });

  // --- vehículos (v1.10): lo vencido no espera (un aviso por vehículo); lo próximo va a «urgente»
  const V = R.V, flota = V && perm('ver_vehiculos') ? V.vehiculos().filter((v) => v.estado !== 'baja') : [], avVeh = flota.length ? V.avisos() : [];
  const vVenc = avVeh.filter((x) => x.estado === 'vencido'), vProx = avVeh.filter((x) => x.estado === 'proximo');
  flota.filter((v) => vVenc.some((x) => x.v.id === v.id)).forEach((v) => { const suyos = vVenc.filter((x) => x.v.id === v.id);
    crit.push({ t: `Vehículo ${V.mat(v.matricula)} · ${suyos[0].nombre}: ${V.frase(suyos[0])}${suyos.length > 1 ? ' (y ' + (suyos.length - 1) + ' más)' : ''}`, d: [V.nombre(v), v.conductor && 'lo lleva ' + v.conductor].filter(Boolean).join(' · '), attr: `data-veh="${Number(v.id)}" data-veh-ir="avisos"` }); });
  if (vProx.length === 1) urg.push({ t: `Vehículo ${V.mat(vProx[0].v.matricula)} · ${vProx[0].nombre}: ${V.frase(vProx[0])}`, d: V.nombre(vProx[0].v), attr: `data-veh="${Number(vProx[0].v.id)}" data-veh-ir="avisos"` });
  else if (vProx.length) urg.push({ t: pl(vProx.length, 'aviso de vehículos próximo', 'avisos de vehículos próximos'), d: vProx.slice(0, 3).map((x) => V.mat(x.v.matricula) + ' ' + x.nombre).join(' · '), href: '#vehiculos' });

  // --- certificaciones, almacén, accesos, avisos graves de los agentes
  const porFacturar = perm('facturar') ? obras.reduce((a, o) => a + (o.certificaciones || []).filter((x) => x.estado === 'conforme').length, 0) : 0;
  if (porFacturar) urg.push({ t: pl(porFacturar, 'certificación conforme por facturar', 'certificaciones conformes por facturar'), d: 'El cliente ya dio su conformidad', href: '#facturacion' });
  const bajos = perm('almacen') ? (d.articulos || []).filter((a) => a.minimo != null && num(a.stock) < num(a.minimo)) : [];
  if (bajos.length) urg.push({ t: pl(bajos.length, 'material bajo mínimos', 'materiales bajo mínimos'), d: bajos.slice(0, 3).map((a) => a.nombre).join(' · '), href: '#almacen' });
  const accesos = R.esDireccion() ? (d.usuarios || []).filter((u) => u.estado === 'pendiente').length : 0;
  if (accesos) urg.push({ t: pl(accesos, 'persona espera tu aprobación para entrar', 'personas esperan tu aprobación para entrar'), d: 'Equipo y clientes', href: '#equipo' });
  (d.eventos || []).filter((e) => e.nivel === 'crit' && Date.now() - new Date(e.created_at).getTime() < 864e5).slice(0, 3)
    .forEach((e) => crit.push({ t: e.texto, d: [e.agente, hace(e.created_at)].filter(Boolean).join(' · ') }));

  // --- pulso de las conexiones (lo que contaba el mapa)
  const waOk = !!(c.evolution_url && c.evolution_instancia && c.wa_destino_direccion), pulso = [];
  if (crm) {
    pulso.push({ n: 'Correo · ECO', e: ch.ultimo_gmail ? 'ok' : 'off', t: ch.ultimo_gmail ? 'último ' + hace(ch.ultimo_gmail) : 'sin correos todavía' });
    pulso.push({ n: 'WhatsApp · ATLAS', e: ch.ultimo_whatsapp ? 'ok' : 'off', t: ch.ultimo_whatsapp ? 'último ' + hace(ch.ultimo_whatsapp) : 'sin mensajes todavía' });
    pulso.push({ n: 'Avisos a Dirección', e: !waOk ? 'off' : num(k.errores_wa) ? 'crit' : 'ok', t: !waOk ? 'sin configurar' : num(k.errores_wa) ? pl(num(k.errores_wa), 'envío fallido', 'envíos fallidos') : pl(num(k.wa_hoy), 'enviado hoy', 'enviados hoy') });
    if (isLive() && !waOk && R.esDireccion()) urg.push({ t: 'Avisos por WhatsApp sin configurar', d: 'Faltan la URL de Evolution, la instancia o el número de Dirección', href: '#configuracion' });
  }
  pulso.push({ n: 'Base de datos · n8n', e: isLive() ? (live.error ? 'crit' : 'ok') : 'off', t: isLive() ? (live.error ? 'no responde' : 'respondió a las ' + R.fmtHora(live.at)) : 'demostración: datos de ejemplo' });
  if (isLive() && live.error) crit.push({ t: 'La base de datos no responde', d: 'Lo que ves puede no estar al día. ' + String(live.error).slice(0, 120) });

  /* ---------- cada frente, a la vez ---------- */
  const fr = [];
  const peor = (...es) => (es.includes('crit') ? 'crit' : es.includes('warn') ? 'warn' : es.includes('off') ? 'off' : 'ok');
  if (crm) {
    const waHoy = sHoy ? num(sHoy.whatsapp) : msgs.filter((m) => m.canal === 'whatsapp' && diaLocal(m.recibido_at) === hoy).length;
    const gmHoy = sHoy ? num(sHoy.gmail) : msgs.filter((m) => m.canal === 'gmail' && diaLocal(m.recibido_at) === hoy).length;
    fr.push({ n: 'WhatsApp de clientes', ag: 'ATLAS', v: waHoy, u: 'hoy', d: ch.ultimo_whatsapp ? 'Último ' + hace(ch.ultimo_whatsapp) : 'Sin mensajes todavía', e: ch.ultimo_whatsapp ? 'ok' : 'off', href: '#bandeja' });
    fr.push({ n: 'Correo', ag: 'ECO', v: gmHoy, u: 'hoy', d: ch.ultimo_gmail ? `${num(k.clientes_hoy)} de clientes · ${num(k.ignorados_hoy)} ignorados` : 'Sin correos todavía', e: ch.ultimo_gmail ? 'ok' : 'off', href: '#bandeja' });
    fr.push({ n: 'Avisos a Dirección', ag: 'ECO', v: num(k.wa_hoy), u: 'hoy', d: !waOk ? 'WhatsApp sin configurar' : num(k.errores_wa) ? pl(num(k.errores_wa), 'envío fallido', 'envíos fallidos') : 'Sin errores de envío', e: !waOk ? 'off' : num(k.errores_wa) ? 'crit' : 'ok', href: '#bandeja' });
    fr.push({ n: 'Solicitudes', ag: 'ATLAS · ECO', v: abiertas.length, u: abiertas.length === 1 ? 'abierta' : 'abiertas', d: `${nuevas.length} por decidir · ${abiertas.filter((o) => o.etapa === 'presupuesto').length} con presupuesto`, e: altas.length ? 'crit' : nuevas.length || sinVisita.length ? 'warn' : 'ok', attr: 'data-mc-ir="sol"' });
  }
  if (perm('ver_agenda')) fr.push({ n: 'Agenda del equipo', ag: 'ATLAS', v: hoyC.length, u: hoyC.length === 1 ? 'cita hoy' : 'citas hoy', d: `${semana.length} esta semana · ${citas.filter((a) => a.origen === 'whatsapp').length} por WhatsApp`, e: 'ok', attr: 'data-j-tab="agenda"' });
  if (perm('ver_obras') && d.tareas) fr.push({ n: 'Tareas de obra', ag: 'ATLAS', v: tareas.length, u: tareas.length === 1 ? 'pendiente' : 'pendientes', d: `${venc.length} vencidas · ${deHoy.length} para hoy`, e: venc.length ? 'crit' : deHoy.length ? 'warn' : 'ok', attr: 'data-j-tab="tareas"' });
  if (perm('ver_presupuestos')) fr.push({ n: 'Presupuestos', ag: 'DÉDALO', v: borradores.length + enviados.length, u: 'vivos', d: `${enviados.length} esperando respuesta · ${borradores.length} en borrador`, e: lentos.length || porEmitir.length ? 'warn' : 'ok', href: '#presupuestos' });
  if (perm('ver_obras')) {
    fr.push({ n: 'Obras y planning', ag: 'KAIRÓS', v: curso.length, u: 'en curso', d: `${paradas.length} paradas · ${sinPlan.length} sin planificar · ${tarde.length} fuera de plazo`, e: tarde.length || noEmpezo.length ? 'crit' : paradas.length || sinPlan.length ? 'warn' : 'ok', href: '#planning' });
    if (perm('partes')) fr.push({ n: 'Partes de personal', ag: 'HEFESTO', v: curso.filter((o) => o.ejecucion !== 'subcontrata').length - sinParte.length, u: 'obras al día', d: sinParte.length ? pl(sinParte.length, 'obra sin parte al día', 'obras sin parte al día') : 'Todas las obras con su parte', e: sinParte.length ? 'warn' : 'ok', href: '#mi-jornada' });
  }
  if (perm('almacen') && d.articulos) fr.push({ n: 'Almacén', ag: 'HEFESTO', v: bajos.length, u: 'bajo mínimos', d: `${(d.articulos || []).length} materiales controlados`, e: bajos.length ? 'warn' : 'ok', href: '#almacen' });
  if (V && perm('ver_vehiculos')) fr.push({ n: 'Vehículos', ag: 'HEFESTO', v: flota.length, u: flota.length === 1 ? 'vehículo' : 'vehículos', d: flota.length ? `${pl(vVenc.length, 'aviso vencido', 'avisos vencidos')} · ${vProx.length} ${vProx.length === 1 ? 'próximo' : 'próximos'}` : 'Da de alta los vehículos de R4', e: !flota.length ? 'off' : vVenc.length ? 'crit' : vProx.length ? 'warn' : 'ok', href: '#vehiculos' });
  if (crm) fr.push({ n: 'Clientes e inmuebles', ag: 'ECO', v: num(k.clientes_total), u: 'clientes', d: `${num(k.clientes_7d)} nuevos en 7 días · ${num(k.alertas_iee)} alertas IEE`, e: num(k.alertas_iee) ? 'warn' : 'ok', href: '#crm' });

  /* ---------- métricas ---------- */
  const m = {};
  if (serie.length >= 7) { const s7 = serie.slice(-7), p7 = serie.slice(-14, -7), tot = (a) => a.reduce((x, y) => x + num(y.gmail) + num(y.whatsapp), 0);
    m.serie = { dias: s7, total: tot(s7), antes: p7.length === 7 ? tot(p7) : null }; }
  if (perm('ver_presupuestos')) { const lim = addDias(hoy, -90), dec = pres.filter((p) => !p.ampliacion_de && ['aceptado', 'rechazado'].includes(p.estado) && f10(p.updated_at || p.fecha) >= lim), ac = dec.filter((p) => p.estado === 'aceptado').length;
    m.aceptacion = { n: dec.length, ok: ac, pct: dec.length ? Math.round(ac * 100 / dec.length) : null }; }
  if (perm('ver_obras')) { m.plazo = { n: curso.length, ok: curso.length - tarde.length, pct: curso.length ? Math.round((curso.length - tarde.length) * 100 / curso.length) : null };
    const vivas = obras.filter((o) => ['en_curso', 'parada', 'planificada'].includes(o.estado));
    if (vivas.some((o) => 'importe' in o)) m.cartera = { eur: Math.round(vivas.reduce((a, o) => a + num(o.importe) * (1 - Math.min(100, Math.max(0, num(o.avance))) / 100), 0)), n: vivas.length }; }
  if (perm('ver_agenda')) m.semana = { n: semana.length, hoy: hoyC.length, hechas: semana.filter((a) => a.estado === 'hecha').length };

  return { crit, urg, fr, pulso, m, msgs: msgs.slice(0, 6), estado: peor(crit.length ? 'crit' : urg.length ? 'warn' : 'ok') };
}

/* =====================================================================
   PINTADO
   ===================================================================== */
// núcleo: un arco por frente, con el color de su estado → todos los frentes de un vistazo; dentro, lo crítico
function nucleo(a) {
  const N = Math.max(1, a.fr.length), r = 54, C = 2 * Math.PI * r, hueco = N > 1 ? 5 : 0, len = C / N - hueco;
  const arcos = a.fr.map((f, i) => `<circle class="ac-arco ${f.e}" cx="66" cy="66" r="${r}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" transform="rotate(${(-90 + i * 360 / N + (hueco / 2) * 360 / C).toFixed(2)} 66 66)"><title>${e2(f.n)}: ${PALABRA[f.e]}</title></circle>`).join('');
  return `<div class="ac-nucleo ${a.estado}" role="img" aria-label="ATLAS: ${pl(a.crit.length, 'crítico', 'críticos')}, ${pl(a.urg.length, 'urgente', 'urgentes')}, ${pl(a.fr.length, 'frente vigilado', 'frentes vigilados')}">
      <svg viewBox="0 0 132 132" aria-hidden="true"><circle class="ac-orbita" cx="66" cy="66" r="63"/>${arcos}</svg>
      <div class="ac-num"><b>${a.crit.length}</b><span>${a.crit.length === 1 ? 'crítico' : 'críticos'}</span></div>
    </div>`;
}
const enlace = (x, cuerpo, cls) => x.href ? `<a class="${cls}" href="${e2(x.href)}">${cuerpo}</a>` : x.attr ? `<button type="button" class="${cls}" ${x.attr}>${cuerpo}</button>` : `<div class="${cls}">${cuerpo}</div>`;
function lista(id, nivel, titulo, items, vacio) {
  const max = 5, todos = ui.acMas[id], ver = todos ? items : items.slice(0, max);
  return `<section class="ac-col ${nivel}" aria-label="${e2(titulo)}"><h3>${ico(nivel)}<span>${esc(titulo)}</span><b class="ac-n">${items.length}</b></h3>
    ${items.length ? `<ul class="ac-lista">${ver.map((x) => `<li>${enlace(x, `<span class="ac-tx"><b>${e2(x.t)}</b>${x.d ? `<span class="muted small">${e2(x.d)}</span>` : ''}</span>${x.href || x.attr ? '<span class="ac-ir" aria-hidden="true">›</span>' : ''}`, 'ac-it')}</li>`).join('')}</ul>
      ${items.length > max ? `<button type="button" class="link small ac-mas" data-ac-mas="${id}" aria-expanded="${!!todos}">${todos ? 'Ver menos' : 'Ver ' + (items.length - max) + ' más'}</button>` : ''}`
      : `<p class="ac-vacio">${ico('ok')}<span>${esc(vacio)}</span></p>`}</section>`;
}
// mensajes según entran: los que llegan mientras miras se marcan «nuevo» durante un minuto y medio.
// La primera lectura de cada modo (demostración o en vivo) no cuenta como «nuevo»: al entrar con sesión se pasa de una a otra.
const primeraVez = new Map(); let modoVisto = null;
function mensajes(a) {
  const ahora = Date.now(), modo = isLive() ? 'vivo' : 'demo', inicial = modo !== modoVisto;
  if (inicial) { modoVisto = modo; primeraVez.clear(); }
  a.msgs.forEach((m) => { if (!primeraVez.has(m.id)) primeraVez.set(m.id, inicial ? 0 : ahora); });
  const fila = (m) => { const x = m.extraccion || {}, nuevo = ahora - (primeraVez.get(m.id) || 0) < 90000;
    const quien = m.remitente_nombre || x.nombre || m.remitente_email || m.remitente_tel || 'Sin nombre', que = m.canal === 'whatsapp' ? (x.titulo || m.preview || '') : (m.asunto || x.titulo || m.preview || '');
    const marca = m.estado === 'error_wa' ? pill('Aviso fallido', 'crit') : m.es_cliente === false ? pill('No es cliente', '') : x.urgencia === 'alta' ? pill('Urgente', 'crit') : m.estado === 'recibido' ? pill('ECO leyendo', 'info') : '';
    return `<li class="${nuevo ? 'nuevo' : ''}"><button type="button" class="ac-it ac-msg" data-open-msg="${Number(m.id)}"><span class="ac-canal ${m.canal === 'whatsapp' ? 'wa' : 'gm'}" title="${m.canal === 'whatsapp' ? 'WhatsApp' : 'Correo'}">${m.canal === 'whatsapp' ? ICO.wa : ICO.mail}</span>
      <span class="ac-tx"><b>${e2(quien)}${nuevo ? ' <span class="ac-nuevo">nuevo</span>' : ''}</b><span class="muted small">${e2(String(que).replace(/\s+/g, ' ').slice(0, 110))}</span></span>
      <span class="ac-cuando"><time datetime="${e2(m.recibido_at)}">${esc(hace(m.recibido_at))}</time>${marca}</span></button></li>`; };
  return `<section class="ac-col ac-msgs" aria-label="Mensajes en directo"><h3><span class="ac-ic vivo"><i></i></span><span>Mensajes en directo</span><a class="link small" href="#bandeja">Bandeja</a></h3>
    ${a.msgs.length ? `<ul class="ac-lista">${a.msgs.map(fila).join('')}</ul>` : `<p class="ac-vacio">${ico('off')}<span>Sin mensajes todavía. Aquí aparecen los correos y WhatsApp según entran.</span></p>`}</section>`;
}
/* ---------- métricas ---------- */
const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
function grafica(s) {
  const hoy = hoyISO(), max = Math.max(1, ...s.dias.map((x) => num(x.gmail) + num(x.whatsapp))), ALTO = 84;
  const px = (n) => (n ? Math.max(3, Math.round(n * ALTO / max)) : 0);
  const delta = s.antes === null ? '' : s.total === s.antes ? 'igual que los 7 días anteriores' : `${s.total > s.antes ? '↑' : '↓'} ${Math.abs(s.total - s.antes)} ${s.total > s.antes ? 'más' : 'menos'} que los 7 días anteriores (${s.antes})`;
  const barras = s.dias.map((x) => { const g = num(x.gmail), w = num(x.whatsapp), f = new Date(x.dia + 'T12:00:00'), esHoy = x.dia === hoy;
    return `<div class="ac-bar ${esHoy ? 'hoy' : ''}" tabindex="0" role="listitem" data-ac-dia="${esc(DIA[f.getDay()])} ${f.getDate()}" data-ac-g="${g}" data-ac-w="${w}" aria-label="${esc(DIA[f.getDay()])} ${f.getDate()}: ${g + w} mensajes, ${g} por correo y ${w} por WhatsApp">
      ${esHoy && g + w ? `<span class="ac-cap">${g + w}</span>` : ''}<span class="ac-pila">${w ? `<i class="s2" style="height:${px(w)}px"></i>` : ''}${g ? `<i class="s1" style="height:${px(g)}px"></i>` : ''}</span><span class="ac-x">${esc(DIA[f.getDay()])}</span></div>`; }).join('');
  return `<figure class="ac-tile cristal ac-chart"><figcaption><span class="l">Mensajes · últimos 7 días</span><span class="v">${s.total}</span><span class="d">${esc(delta)}${isLive() ? '' : ' · datos de ejemplo'}</span></figcaption>
    <div class="ac-plot" role="list" aria-label="Mensajes recibidos por día y canal">${barras}<div class="ac-tip" id="ac-tip" hidden></div></div>
    <div class="ac-pie"><ul class="ac-ley" aria-label="Leyenda"><li><i class="s1"></i>Correo</li><li><i class="s2"></i>WhatsApp</li></ul>
      <details class="ac-tabla"><summary>Ver como tabla</summary><table><thead><tr><th>Día</th><th class="n">Correo</th><th class="n">WhatsApp</th><th class="n">Total</th></tr></thead><tbody>${s.dias.map((x) => { const f = new Date(x.dia + 'T12:00:00'); return `<tr><td>${esc(DIA[f.getDay()])} ${f.getDate()}</td><td class="n">${num(x.gmail)}</td><td class="n">${num(x.whatsapp)}</td><td class="n">${num(x.gmail) + num(x.whatsapp)}</td></tr>`; }).join('')}</tbody></table></details></div></figure>`;
}
const medidor = (pct, etiqueta, nivel) => `<div class="ac-meter ${nivel}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${e2(etiqueta)}"><i style="width:${pct}%"></i></div>`;
function metricas(a) {
  const t = [], m = a.m;
  if (m.serie) t.push(grafica(m.serie));
  if (m.aceptacion) t.push(`<div class="ac-tile cristal"><span class="l">Presupuestos aceptados</span><span class="v">${m.aceptacion.pct === null ? '—' : m.aceptacion.pct + ' %'}</span>${m.aceptacion.pct === null ? '' : medidor(m.aceptacion.pct, 'Presupuestos aceptados sobre los decididos', '')}<span class="d">${m.aceptacion.n ? `${m.aceptacion.ok} de ${m.aceptacion.n} decididos en 90 días` : 'Ninguno decidido en 90 días'}</span></div>`);
  if (m.plazo) t.push(`<div class="ac-tile cristal"><span class="l">Obras en plazo</span><span class="v">${m.plazo.pct === null ? '—' : m.plazo.pct + ' %'}</span>${m.plazo.pct === null ? '' : medidor(m.plazo.pct, 'Obras en curso dentro de plazo', m.plazo.pct >= 80 ? '' : m.plazo.pct >= 50 ? 'warn' : 'crit')}<span class="d">${m.plazo.n ? `${m.plazo.ok} de ${m.plazo.n} obras en curso` : 'Sin obras en curso'}</span></div>`);
  if (m.cartera) t.push(`<div class="ac-tile cristal"><span class="l">Cartera por ejecutar</span><span class="v">${esc(m.cartera.eur >= 1e6 ? (m.cartera.eur / 1e6).toFixed(2).replace('.', ',') + ' M€' : eur.format(m.cartera.eur))}</span><span class="d">Lo que falta por hacer en ${pl(m.cartera.n, 'obra', 'obras')} (sin IVA)</span></div>`);
  if (m.semana) t.push(`<div class="ac-tile cristal"><span class="l">Citas de la semana</span><span class="v">${m.semana.n}</span><span class="d">${m.semana.hoy} hoy · ${m.semana.hechas} ya hechas</span></div>`);
  return t.length ? `<div class="ac-metricas ${m.serie ? 'con-graf' : ''}" aria-label="Métricas">${t.join('')}</div>` : '';
}
const frentes = (a) => !a.fr.length ? '' : `<div class="ac-frentes"><h3>Todo a la vez · ${pl(a.fr.length, 'frente', 'frentes')} de R4</h3>
    <ul class="ac-grid">${a.fr.map((f) => `<li>${enlace(f, `<span class="ac-f-cab">${ico(f.e)}<span class="ac-f-n">${e2(f.n)}</span><span class="agent">${e2(f.ag)}</span></span>
      <span class="ac-f-v"><b>${f.v}</b> ${esc(f.u)}</span><span class="ac-f-d muted small">${e2(f.d)}</span><span class="ac-f-e ${f.e}">${PALABRA[f.e]}</span>`, 'ac-frente cristal ' + f.e)}</li>`).join('')}</ul></div>`;

function control() {
  const a = analizar();
  const frase = a.crit.length ? (a.crit.length === 1 ? 'Una cosa no puede esperar' : a.crit.length + ' cosas no pueden esperar') : a.urg.length ? `Nada crítico · ${pl(a.urg.length, 'asunto', 'asuntos')} para hoy` : 'Todo en orden';
  const pulso = `<ul class="ac-pulso mc-net" aria-label="Pulso de las conexiones">${a.pulso.map((p) => `<li class="${p.e}">${ico(p.e)}<span><b>${esc(p.n)}</b><span class="muted small">${e2(p.t)}</span></span></li>`).join('')}</ul>`;
  const cuerpo = `<div class="ac-top">${nucleo(a)}<div class="ac-veredicto"><p class="ac-frase">${esc(frase)}</p>
      <p class="ac-sub muted">${pl(a.urg.length, 'urgente', 'urgentes')} · ${pl(a.fr.length, 'frente vigilado', 'frentes vigilados')} a la vez · ${isLive() ? 'se actualiza solo cada minuto' : 'demostración con datos de ejemplo'}</p>${pulso}</div></div>
    <div class="ac-cols ${perm('crm') ? '' : 'sin-msg'}">${lista('crit', 'crit', 'Crítico', a.crit, 'Nada crítico ahora mismo.')}${lista('urg', 'warn', 'Urgente hoy', a.urg, 'Nada urgente para hoy.')}${perm('crm') ? mensajes(a) : ''}</div>
    ${metricas(a)}${frentes(a)}`;
  const meta = `${srcTag(isLive())}<span class="agent">ATLAS</span>${isLive() ? `<span class="ac-lat small" id="ac-lat" data-ts="${new Date(live.at || Date.now()).getTime()}">al día</span><button type="button" class="btn sm" data-ac-ref ${live.loading ? 'disabled' : ''}>Actualizar</button>` : ''}`;
  return `<div class="atlas-ctl ${a.estado}" id="atlas-ctl">${panel('ATLAS · control en tiempo real', cuerpo, meta)}</div>`;
}
R.MC.control = control; R.MC.analizar = analizar;

/* ---------- eventos: ver más, actualizar, lectura de la gráfica (ratón, dedo y teclado), latido ---------- */
view.addEventListener('click', (e) => {
  const t = e.target.closest('[data-ac-mas],[data-ac-ref]'); if (!t) return;
  if (t.dataset.acMas) { ui.acMas[t.dataset.acMas] = !ui.acMas[t.dataset.acMas]; render(); return; }
  if (t.dataset.acRef !== undefined && isLive()) { t.disabled = true; Promise.resolve(R.loadData(true)).finally(() => render()); }
});
function leer(bar) {
  const tip = document.getElementById('ac-tip'); if (!tip) return;
  if (!bar) { tip.hidden = true; return; }
  const g = Number(bar.dataset.acG), w = Number(bar.dataset.acW), fila = (cls, n, txt) => { const li = document.createElement('span'); li.className = 'ac-tip-f'; const k = document.createElement('i'); if (cls) k.className = cls; const b = document.createElement('b'); b.textContent = n; li.append(k, b, document.createTextNode(' ' + txt)); return li; };
  const cab = document.createElement('span'); cab.className = 'ac-tip-c'; cab.textContent = bar.dataset.acDia + ' · ' + pl(g + w, 'mensaje', 'mensajes');
  tip.replaceChildren(cab, fila('s1', g, 'Correo'), fila('s2', w, 'WhatsApp'));
  tip.hidden = false;
  const plot = bar.parentElement, x = bar.offsetLeft + bar.offsetWidth / 2;
  tip.style.left = Math.max(70, Math.min(plot.clientWidth - 70, x)) + 'px';
}
view.addEventListener('pointerover', (e) => { const b = e.target.closest && e.target.closest('.ac-bar'); if (b) leer(b); });
view.addEventListener('pointerout', (e) => { const b = e.target.closest && e.target.closest('.ac-bar'); if (b && !b.contains(e.relatedTarget)) leer(null); });
view.addEventListener('focusin', (e) => { if (e.target.classList && e.target.classList.contains('ac-bar')) leer(e.target); });
view.addEventListener('focusout', (e) => { if (e.target.classList && e.target.classList.contains('ac-bar')) leer(null); });
setInterval(() => {   // «hace N s»: se ve que el panel está vivo entre una actualización y la siguiente
  const el = document.getElementById('ac-lat'); if (!el || !el.dataset.ts) return;
  const s = Math.max(0, Math.round((Date.now() - Number(el.dataset.ts)) / 1000));
  el.textContent = s < 5 ? 'al día' : s < 60 ? 'actualizado hace ' + s + ' s' : 'actualizado hace ' + Math.floor(s / 60) + ' min';
}, 1000);
})();
