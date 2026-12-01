/* R4 · Lector del libro de precios de la construcción en PDF (COAATMCA, Mallorca · formato de precios descompuestos)
   Saca SOLO capítulos, subcapítulos y partidas (código · ud · descripción · precio) con su descompuesto
   (mano de obra mo…, maquinaria mq…, materiales mt…, medios auxiliares %), y descarta publicidad, índices,
   notas y cabeceras. Funciona en el navegador (pdf.js en /vendor/pdfjs, se carga solo al importar un PDF) y en Node.
   Uso: R4LIBRO.desdeArchivo(file, progreso) · R4LIBRO.extraer(pdfDocument, progreso) */
(function (raiz) {
'use strict';

const numES = (s) => { const t = String(s || '').trim().replace(/\s/g, ''); if (!/^-?[\d.]+(,\d+)?$/.test(t)) return null; const n = Number(t.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const r2 = (x) => { const v = Math.round(Number((Math.abs(x) * 100).toFixed(6))) / 100; return x < 0 ? -v : v; };
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const limpia = (s) => String(s || '').replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
// DQC040 · DQC040c · DMX030b · FFQ010e1 · D0114.0010 · AV5.-0 · 0101 · UNM050b… (el libro recorta los códigos largos con «…»)
const RE_COD = /^(?=\S*\d)[A-Z0-9][A-Za-z0-9.\-_]{1,14}…?$/;
// Tipo de cada línea del descompuesto (mismo criterio que scripts/libro-pdf.py):
// % → medios auxiliares · mq… o máquina por horas/días → maquinaria · mo… por horas u oficio por horas → mano de obra · resto → materiales
const UD = { m2: 'm²', m3: 'm³', M2: 'm²', M3: 'm³', u: 'ud', U: 'ud', Ud: 'ud', UD: 'ud', Kg: 'kg', KG: 'kg', PA: 'pa', ML: 'ml', Ml: 'ml', M: 'm' };
const sinT = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const MAQUINA = /maquina|camion|grua|compresor|martillo|retro|excavadora|pala cargadora|dumper|bomba|equipo de|plataforma|vibrador|hormigonera|rodillo|motoniveladora|cortadora|lijadora|sierra|pulidora|fresadora|taladr|grupo electrogeno|andamio motor|carretilla elevadora|hidrolimpiadora|airless|desbrozadora/;
const OFICIO = /oficial|ayudante|peon|encargado|capataz|operari|montador|especialista|instalador|jardiner|cuadrilla|mano de obra/;
function TIPO(c, ud, d) {
  const cod = sinT(c), u = sinT(ud), t = sinT(d);
  if (cod.startsWith('%') || u === '%') return 'aux';
  if (cod.startsWith('mq') || ((['h', 'dia', 'mes', 'jornada'].includes(u) || /^(dia|hora|jornada|mes)s? de /.test(t)) && MAQUINA.test(t))) return 'maq';
  if ((cod.startsWith('mo') && u === 'h') || (u === 'h' && OFICIO.test(t))) return 'mo';
  return 'mat';
}

// Agrupa los trozos de texto de una página en líneas (misma altura), ordenadas de arriba abajo y de izquierda a derecha
function lineasDePagina(items) {
  const ts = items.filter((i) => i.str && i.str.trim()).map((i) => ({ x: i.transform[4], y: i.transform[5], s: i.str.trim(), f: Math.hypot(i.transform[0], i.transform[1]) }));
  ts.sort((a, b) => b.y - a.y || a.x - b.x);
  const ls = [];
  for (const t of ts) { const l = ls.find((o) => Math.abs(o.y - t.y) < 2.2); if (l) l.t.push(t); else ls.push({ y: t.y, t: [t] }); }
  ls.forEach((l) => l.t.sort((a, b) => a.x - b.x));
  return ls.sort((a, b) => b.y - a.y);
}

async function extraer(doc, progreso) {
  const res = { titulo: '', fecha: '', anio: null, fuente_ref: '', capitulos: [], partidas: [], avisos: [], paginas: doc.numPages };
  let cap = null, sub = null, p = null;
  const vistos = new Map();
  const cerrar = () => {
    if (!p) return;
    p.descripcion_larga = limpia(p.desc.join(' ')); delete p.desc; delete p.pagina_fin;
    const d = { mo: 0, maq: 0, mat: 0, aux: 0 }; let horasMO = 0;
    for (const c of p.descompuesto) { d[c.t] = r2(d[c.t] + (c.i || 0)); if (c.t === 'mo') horasMO += c.r || 0; }
    const suma = r2(d.mo + d.maq + d.mat + d.aux);
    // sin descompuesto en el libro → sin desglose (null, no 0): la partida toma los valores por defecto de la base
    if (p.descompuesto.length) Object.assign(p, { precio_mo: d.mo, precio_maq: d.maq, precio_mat: d.mat, precio_aux: d.aux, horas_mo: r4(horasMO) });
    else Object.assign(p, { precio_mo: null, precio_maq: null, precio_mat: null, precio_aux: null, horas_mo: null });
    if (p.precio == null) { res.avisos.push(`${p.codigo}: sin precio`); }
    else if (p.descompuesto.length && Math.abs(suma - p.precio) > Math.max(0.03, p.precio * 0.002)) res.avisos.push(`${p.codigo}: descompuesto ${suma.toFixed(2)} ≠ precio ${p.precio.toFixed(2)}`);
    const k = p.codigo.toLowerCase();
    if (vistos.has(k)) { const n = (vistos.get(k) || 1) + 1; vistos.set(k, n); res.avisos.push(`código repetido ${p.codigo} (pág. ${p.pagina}) → ${p.codigo}·${n}`); p.codigo = p.codigo + '·' + n; }
    else vistos.set(k, 1);
    if (sub) sub.n++; if (cap) cap.n++;
    res.partidas.push(p); p = null;
  };
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = await doc.getPage(n); const tc = await pg.getTextContent();
    const H = pg.view[3] || 842;
    const ls = lineasDePagina(tc.items);
    if (n <= 3 && !res.fecha) { const tx = ls.map((l) => l.t.map((t) => t.s).join(' ')).join(' ').replace(/(\d)\s+(?=\d)/g, '$1'); const m = tx.match(/(Mallorca|Menorca|Ibiza|Baleares)?\s*,?\s*(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(\d{4})/i); if (m) { res.fecha = (m[2] + ' ' + m[3]).toLowerCase(); res.anio = Number(m[3]); res.titulo = [limpia(tx.replace(m[0], '').slice(0, 80)), m[1]].filter(Boolean).join(' · '); } }
    // Solo páginas del libro (llevan «Página N» arriba): fuera portada, publicidad, índices de anunciantes y notas
    if (!ls.some((l) => l.y > H - 70 && /^Página\s*\d+$/i.test(l.t.map((t) => t.s).join(' ')))) { if (progreso) progreso(n, doc.numPages, res.partidas.length); continue; }
    for (const l of ls) {
      if (l.y > H - 50 || l.y < 55) continue;                       // «Página N» y pie con capítulo/subcapítulo
      const t0 = l.t[0], txt = l.t.map((t) => t.s).join(' ');
      if (/^••/.test(txt)) continue;                                // índice final
      const mc = txt.match(/^•\s*(.+?)\s*•$/);
      if (mc && t0.f >= 13) { cerrar(); cap = { nombre: limpia(mc[1]), n: 0, subcapitulos: [] }; res.capitulos.push(cap); sub = null; continue; }
      if (!cap) continue;                                           // antes del primer capítulo: portada, anuncios, notas
      if (t0.f >= 11 && t0.f < 14 && t0.x >= 55 && t0.x < 80 && !RE_COD.test(t0.s)) { cerrar(); sub = { nombre: limpia(txt), n: 0 }; cap.subcapitulos.push(sub); continue; }
      const parte = t0.s.replace(/^(\S+…)(\S)/, '$1 $2').split(/\s+/);
      if (t0.x >= 50 && t0.x < 80 && t0.f < 9.5 && RE_COD.test(parte[0])) {          // partida: código · ud · descripción · precio
        cerrar();
        // la unidad va pegada al código («DQC040 m²») o en su propia columna: solo se quita ESE trozo, nunca el texto igual dentro de la descripción
        const resto = l.t.slice(1), udT = parte[1] ? null : resto.find((t) => t.x >= 85 && t.x < 112) || null, ud = parte[1] || (udT ? udT.s : '');
        const precioT = resto.filter((t) => t.x > 470 && t.f >= 9).pop();
        p = { codigo: parte[0], unidad: ud, descripcion: '', desc: [...parte.slice(2), ...resto.filter((t) => t.x >= 108 && t !== precioT && t !== udT).map((t) => t.s)], precio: precioT ? numES(precioT.s) : null,
          capitulo: cap.nombre, familia: sub ? sub.nombre : '', pagina: n, descompuesto: [] };
        p.codigo = p.codigo.replace(/…$/, '');                     // el libro recorta los códigos largos
        p.unidad = UD[p.unidad] || p.unidad;                       // mismas unidades que scripts/libro-pdf.py
        continue;
      }
      if (!p) continue;
      if (t0.x >= 82 && t0.x < 108 && t0.f < 7.8) {               // línea del descompuesto
        const codigo = t0.s.split(/\s+/)[0], ts = l.t.slice(1);
        if (t0.s.includes(' ')) ts.unshift({ ...t0, s: t0.s.slice(codigo.length).trim(), x: t0.x + 30 });
        const imp = ts.filter((t) => t.x >= 512).pop(), pu = ts.filter((t) => t.x >= 470 && t.x < 512).pop();
        const cu = ts.filter((t) => t.x < 168).map((t) => t.s).join(' ').trim(); const mq = cu.match(/^([\d.,]+)\s*(\S*)$/);
        const desc = ts.filter((t) => t.x >= 165 && t !== imp && t !== pu).map((t) => t.s).join(' ');
        const c = { c: codigo.slice(0, 40), r: mq ? numES(mq[1]) : null, u: mq ? mq[2].slice(0, 12) : '', d: limpia(desc).slice(0, 300), p: pu ? numES(pu.s) : null, i: imp ? numES(imp.s) : null };
        c.t = TIPO(c.c, c.u, c.d); p.descompuesto.push(Object.fromEntries(Object.entries(c).filter(([, v]) => v !== null && v !== '')));
        continue;
      }
      if (!p.descompuesto.length && t0.x >= 108 && t0.x < 470 && t0.f >= 7.6 && t0.f < 9.5) { p.desc.push(...l.t.filter((t) => t.f < 9.5).map((t) => t.s)); continue; }
    }
    if (progreso) progreso(n, doc.numPages, res.partidas.length);
  }
  cerrar();
  // título: hasta el primer «;» (60–250 car.) o la última coma antes de 230; el texto completo va en descripcion_larga
  for (const q of res.partidas) {
    const t = q.descripcion_larga.slice(0, 6000), pc = t.indexOf(';'); let d;
    if (pc >= 60 && pc <= 250) d = t.slice(0, pc); else if (t.length <= 250) d = t;
    else { const c = t.lastIndexOf(', ', 229); d = c >= 80 ? t.slice(0, c) : t.slice(0, 230).replace(/\s+\S*$/, '') + '…'; }   // coma de frase, no decimal
    q.descripcion = d.replace(/^[\s,;:]+|[\s,;:]+$/g, '').slice(0, 300); q.descripcion_larga = t;
  }
  res.capitulos = res.capitulos.filter((c) => c.n > 0);
  res.capitulos.forEach((c, i) => { c.numero = String(i + 1).padStart(2, '0'); c.subcapitulos = c.subcapitulos.filter((s) => s.n > 0); });
  res.fuente_ref = ['COAATMCA', res.titulo || 'Precios de la construcción', res.fecha].filter(Boolean).join(' · ').slice(0, 120);
  res.partidas.forEach((q) => { delete q.pagina; });
  return res;
}

async function desdeArchivo(file, progreso) {
  const base = (raiz.R4_VENDOR || '/vendor/pdfjs/');
  const pdfjs = await import(base + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 }).promise;
  try { return await extraer(doc, progreso); } finally { doc.destroy(); }
}

const api = { extraer, desdeArchivo, lineasDePagina };
raiz.R4LIBRO = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
