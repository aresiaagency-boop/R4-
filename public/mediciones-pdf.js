/* R4 · Lector de mediciones en PDF (los que mandan arquitectos, aparejadores e ingenieros: maquetación tipo Presto o Arquímedes)
   Lee la tabla por columnas: localiza la cabecera (Uds · Longitud · Anchura · Altura · Parcial · Cantidad · Precio · Importe,
   con sus variantes) y coloca cada número bajo su columna. Saca capítulos, subcapítulos, partidas (código · ud · descripción),
   sus líneas de medición, la cantidad y el precio; descarta cabeceras y pies repetidos, «suma y sigue» y totales.
   Comprueba que la suma de parciales cuadra con la cantidad y que cantidad × precio = importe (avisos).
   Uso: R4MEDPDF.desdeArchivo(file, progreso) · R4MEDPDF.extraer(pdfDocument, progreso) → { cabecera, obra, capitulos, avisos, paginas } */
(function (raiz) {
'use strict';

const numES = (s) => { let t = String(s || '').trim().replace(/\s/g, '').replace(/[\u2212\u2013]/g, '-'); if (/^\(.*\)$/.test(t)) t = '-' + t.slice(1, -1);
  if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(t) || /^-?\d+(,\d+)?$/.test(t)) { const n = Number(t.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; }
  if (/^-?\d+\.\d+$/.test(t)) return Number(t);   // 12.50 · 0.825 (punto decimal)
  return null; };
const r6 = (x) => (x == null ? null : Math.round(x * 1e6) / 1e6);
const r2 = (x) => { const v = Math.round(Number((Math.abs(x) * 100).toFixed(6))) / 100; return x < 0 ? -v : v; };
const limpia = (s) => String(s || '').replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
const sinT = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.:]/g, '').trim();
const UNIDADES = new Set(['m', 'm2', 'm²', 'm3', 'm³', 'ml', 'm.l', 'ud', 'u', 'uds', 'un', 'unid', 'ut', 'kg', 't', 'tn', 'tm', 'h', 'hr', 'pa', 'p.a', 'l', 'lt', 'km', 'ha', 'mes', 'dia', 'día', 'sem', 'año', '%', 'jornada', 'm2.', 'm3.', 'udad', 'pza', 'juego', 'jgo']);
const esUnidad = (s) => UNIDADES.has(String(s || '').toLowerCase().replace(/\.$/, '')) || UNIDADES.has(String(s || '').toLowerCase());
const UD = { m2: 'm²', m3: 'm³', 'm2.': 'm²', 'm3.': 'm³', u: 'ud', uds: 'ud', un: 'ud', unid: 'ud', ut: 'ud', udad: 'ud', 'p.a': 'pa', 'm.l': 'ml', dia: 'día', tm: 't', tn: 't', hr: 'h', lt: 'l' };
const RE_COD = /^(?=\S*\d)[A-Za-z0-9][A-Za-z0-9.\-_/]{0,24}$/;          // sin columnas de código/ud en la cabecera: el código lleva una cifra
const RE_COD_COL = /^[A-Za-z0-9][A-Za-z0-9.\-_/]{0,24}$/;                 // en la columna «Código»: también solo letras (SyS, DEMA…)
// Columnas: palabras de la cabecera (sin tildes ni puntos) → campo
const COLS = [['n', /^(uds?|n|unidades|cant parc|nº|no)$/], ['l', /^(long|longitud|largo|larg|lon)$/], ['a', /^(anch|anchura|ancho|latitud|lat)$/], ['h', /^(alt|altura|alto)$/],
  ['p', /^(parcial|parciales|parc)$/], ['sub', /^(subtotal|subtotales)$/], ['cant', /^(cantidad|medicion|mediciones|med total|total|cant|cantidades)$/],
  ['pu', /^(precio|precio unit|precio unitario|pu|p unit|precios)$/], ['imp', /^(importe|importes|precio total|total importe)$/]];
const IGNORAR = /^(suma y sigue|suma anterior|sigue|total (capitulo|cap|subcapitulo|subcap|presupuesto|partida|parcial)|total presupuesto parcial|presupuesto de ejecucion|pagina \d+|pag \d+|\d+\s*(\/|de)\s*\d+$)/;

// Líneas de una página: trozos a la misma altura, con su ancho (los números van alineados a la derecha)
function lineasDePagina(items) {
  const ts = items.filter((i) => i.str && i.str.trim()).map((i) => ({ x: i.transform[4], y: i.transform[5], w: i.width || 0, s: i.str.trim(), f: Math.hypot(i.transform[0], i.transform[1]) }));
  ts.sort((a, b) => b.y - a.y || a.x - b.x);
  const ls = [];
  for (const t of ts) { const l = ls.find((o) => Math.abs(o.y - t.y) < 2.5); if (l) l.t.push(t); else ls.push({ y: t.y, t: [t] }); }
  // un mismo trozo de pdf.js puede llevar varias palabras separadas por espacios grandes: «1   12,50   4,00» → se parten
  for (const l of ls) {
    const out = [];
    for (const t of l.t.sort((a, b) => a.x - b.x)) {
      let ps = t.s.split(/\s{2,}/);
      if (ps.length === 1 && /\s/.test(t.s) && t.s.split(/\s+/).every((p) => numES(p) != null)) ps = t.s.split(/\s+/);   // «14,85 6.003,86»
      if (ps.length === 1) { out.push(t); continue; }
      const cw = t.w / Math.max(1, t.s.length); let pos = 0;
      for (const p of ps) { const i = t.s.indexOf(p, pos); out.push({ ...t, x: t.x + i * cw, w: p.length * cw, s: p }); pos = i + p.length; }
    }
    // signo suelto pegado a la cifra («−» + «1,50» → «−1,50»): pdf.js a veces los separa
    for (let i = out.length - 2; i >= 0; i--) if (/^[\u2212\u2013-]$/.test(out[i].s) && out[i + 1].x - (out[i].x + out[i].w) < 3 && numES(out[i + 1].s) != null) { out[i] = { ...out[i + 1], x: out[i].x, w: out[i + 1].x + out[i + 1].w - out[i].x, s: '-' + out[i + 1].s }; out.splice(i + 1, 1); }
    l.t = out; l.txt = out.map((t) => t.s).join(' ');
  }
  return ls.sort((a, b) => b.y - a.y);
}
// Un trozo con varias palabras → palabras con su x aproximada (ancho medio por carácter)
const trocear = (t) => { const cw = t.w / Math.max(1, t.s.length); let pos = 0;
  return t.s.split(/\s+/).filter(Boolean).map((w) => { const i = t.s.indexOf(w, pos); pos = i + w.length; return { ...t, s: w, x: t.x + i * cw, w: w.length * cw }; }); };
// ¿Es la cabecera de columnas? → { campo: { x, r, c } } (izquierda, derecha y centro de cada título)
function cabecera(l) {
  const cand = []; let desc = null, codx = null, udx = null, ordx = null;
  const ts = l.t.flatMap((t) => (/\s/.test(t.s) && !COLS.some(([, re]) => re.test(sinT(t.s))) ? t.s.split(/\s+/).map((s, i, a) => { const cw = t.w / Math.max(1, t.s.length), j = t.s.indexOf(s); return { ...t, s, x: t.x + j * cw, w: s.length * cw }; }) : [t]));
  for (let i = 0; i < ts.length; i++) {
    let k = sinT(ts[i].s), t = ts[i];
    const dos = i + 1 < ts.length ? sinT(ts[i].s + ' ' + ts[i + 1].s) : '';
    let c = COLS.find(([, re]) => dos && re.test(dos)); if (c) { t = { ...t, w: ts[i + 1].x + ts[i + 1].w - t.x }; i++; } else c = COLS.find(([, re]) => re.test(k));
    if (/^(descripcion|resumen|concepto|comentario|designacion|texto)$/.test(k) && desc == null) desc = t.x;
    // «Código» manda; «Nº/Num/Orden» antes del código es el número de orden (TCQ: NUM · CÓDIGO · UD)
    if (/^(cod|codigo)$/.test(k) && desc == null) { if (codx != null && ordx == null) ordx = codx; codx = t.x; }
    else if (/^(nº|n|no|orden|num)$/.test(k) && codx == null && desc == null) codx = t.x;
    if (/^(ud|uds|unidad|unid|u)$/.test(k) && udx == null && desc == null && codx != null) udx = t.x;
    if (c) cand.push([c[0], { x: t.x, r: t.x + t.w, c: t.x + t.w / 2 }, k, i]);
  }
  // las columnas de números van a la derecha de la descripción: «Ud» y «Nº» de la izquierda son el código y la unidad, no «Uds»
  const lim0 = desc != null ? desc + 30 : 0, cols = {}; let n = 0;
  for (const [k, v, txt, i] of cand) {
    if (v.r <= lim0 || cols[k]) continue;
    if (desc == null && k === 'n' && i <= 1 && /^(ud|n|nº|no)$/.test(txt)) continue;
    cols[k] = v; n++;
  }
  const medidas = ['n', 'l', 'a', 'h', 'p'].filter((k) => cols[k]).length, precios = ['cant', 'pu', 'imp'].filter((k) => cols[k]).length;
  // una cabecera es casi solo títulos de columna y no lleva cifras («Total presupuesto parcial nº 1 … 553,55» no lo es)
  const conocidas = ts.filter((t) => /^(cod|codigo|ud|unidad|nº|n|no|orden|descripcion|resumen|concepto|comentario|designacion|texto|nat)$/.test(sinT(t.s))).length + cand.length;
  if (ts.some((t) => numES(t.s) != null) || conocidas < ts.length * 0.6) return null;
  if (n >= 3 && (medidas >= 2 || precios >= 2)) { if (desc != null) { cols.desc = { x: desc }; if (codx != null) cols.cod = { x: codx }; if (udx != null) cols.ud = { x: udx }; if (ordx != null) cols.ord = { x: ordx }; } return cols; }
  return null;
}
// Número → columna (por el borde derecho; si no, por el centro), dentro de una tolerancia
function columna(cols, t) {
  let mejor = null, d0 = 1e9; const r = t.x + t.w, c = t.x + t.w / 2;
  for (const [k, v] of Object.entries(cols)) { if (k === 'desc' || k === 'cod' || k === 'ud' || k === 'ord') continue; const d = Math.min(Math.abs(r - v.r), Math.abs(c - v.c)); if (d < d0) { d0 = d; mejor = k; } }
  return d0 <= 38 ? mejor : null;
}

async function extraer(doc, progreso) {
  const paginas = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pg = await doc.getPage(n), tc = await pg.getTextContent();
    paginas.push({ n, H: pg.view[3] || 842, ls: lineasDePagina(tc.items) });
    if (progreso) progreso(n, doc.numPages);
  }
  // cabeceras y pies que se repiten en muchas páginas (empresa, obra, «Página n»…): fuera
  const veces = new Map(); const clave = (l) => sinT(l.txt).replace(/\d+/g, '#');
  for (const p of paginas) for (const k of new Set(p.ls.map(clave))) veces.set(k, (veces.get(k) || 0) + 1);
  const repetida = (l) => paginas.length >= 2 && veces.get(clave(l)) >= (paginas.length >= 3 ? Math.max(3, paginas.length * 0.6) : paginas.length) && !/\d+[.,]\d/.test(l.txt.replace(/(p[aá]g(ina)?\.?\s*)?\d+\s*(de|\/)\s*\d+/i, ''));
  const res = { cabecera: '', obra: '', capitulos: [], avisos: [], paginas: doc.numPages };
  let cols = null, cap = null, part = null, previos = [];
  const nuevoCap = (numero, titulo) => { cap = { numero: String(numero || res.capitulos.length + 1), titulo: limpia(titulo), memoria: '', faltas: '', partidas: [] }; res.capitulos.push(cap); part = null; };
  const cerrar = () => { part = null; };
  // el capítulo que se repite arriba de cada página («Presupuesto parcial nº 1 …») es continuación: no corta la partida abierta
  const abrirCap = (numero, titulo) => {
    if (cap && cap.numero === String(numero)) { if (!cap.titulo && titulo) cap.titulo = limpia(titulo); return; }
    const ya = res.capitulos.find((c) => c.numero === String(numero));
    if (ya) { cap = ya; part = null; if (!ya.titulo && titulo) ya.titulo = limpia(titulo); return; }
    nuevoCap(numero, titulo);
  };
  for (const pg of paginas) {
    let encab = -1;
    pg.ls.forEach((l, i) => { const c = cabecera(l); if (c) { cols = Object.assign({}, cols && cols.desc && !c.desc ? { desc: cols.desc } : {}, encab < 0 ? c : Object.assign({}, cols, c)); if (encab < 0) encab = i; } });
    for (let i = 0; i < pg.ls.length; i++) {
      const l = pg.ls[i], txt = limpia(l.txt), k = sinT(txt);
      const mc = txt.match(/^(?:SUB)?CAP[IÍ]TULO\s+([\w.\-]+)\s*[-.:·]?\s*(.*)$/i) || txt.match(/^Presupuesto parcial n[ºo°.]*\s*(\d+)\s*[-.:·]?\s*(.*)$/i);
      if (mc && !/^total/i.test(txt)) { abrirCap(mc[1].replace(/^0+(?=\d)/, '').replace(/\.0+(?=\d)/g, '.'), mc[2].replace(/\s*\.{3,}.*$/, '').replace(/\s*:?\s*[\d.,]+$/, '')); continue; }
      if (encab >= 0 && i < encab) { if (pg.n === 1 && txt) previos.push(txt.replace(/\s*p[aá]g(ina)?\.?\s*\d+(\s*(de|\/)\s*\d+)?\s*$/i, '')); continue; }    // encima de la cabecera: membrete
      if (!txt || cabecera(l) || repetida(l)) continue;
      if (!cols) { if (pg.n <= 2) previos.push(txt); continue; }
      if (IGNORAR.test(k) || /^\.+$/.test(txt)) { if (/^total/.test(k)) cerrar(); continue; }
      const dx = cols.desc ? cols.desc.x : null;
      if (/^total\b/i.test(txt) && (dx == null || l.t[0].x < dx - 6)) { cerrar(); continue; }   // «TOTAL …» en la columna del código: total, no partida
      const izq = Math.min(...Object.entries(cols).filter(([c]) => !['desc', 'cod', 'ud', 'ord'].includes(c)).map(([, v]) => v.x)) - 4;
      const nums = l.t.filter((t) => t.x + t.w > izq && numES(t.s) != null);
      const enCols = nums.map((t) => [columna(cols, t), numES(t.s), t]).filter(([c]) => c);
      const textos = l.t.filter((t) => !nums.includes(t) || !columna(cols, t));
      // partida: código · ud · descripción (el código va a la izquierda de la columna de descripción)
      const palabras = l.t.flatMap((t) => (t.x < izq ? trocear(t) : [t])).filter((t, j) => !(j === 0 && cols.ord && cols.cod && t.x < cols.cod.x - 4 && /^\d+\.?$/.test(t.s)));
      const c0 = palabras[0], c1 = palabras[1];
      // con columnas «Código» y «Ud» en la cabecera manda la posición: texto en la columna del código = partida nueva (aunque la ud sea rara)
      const enCod = cols.cod && cols.desc && c0 && c0.x >= cols.cod.x - 8 && c0.x < (cols.ud ? cols.ud.x : cols.desc.x) - 2 && RE_COD_COL.test(c0.s);
      const udCol = enCod && cols.ud ? palabras.find((t, j) => j > 0 && t.x >= cols.ud.x - 8 && t.x < cols.desc.x - 2 && t.s.length <= 8) : null;
      const esPartida = !enCols.some(([c]) => ['n', 'l', 'a', 'h', 'p'].includes(c)) && (enCod
        ? !(/^\d+(\.\d+)*\.?$/.test(c0.s) && !udCol && (() => { const t = palabras.slice(1).map((x) => x.s).join(' '); return t && t === t.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(t); })())
        : c0 && RE_COD.test(c0.s) && (dx == null || c0.x < dx - 6) && c1 && esUnidad(c1.s));
      if (esPartida) {
        if (!cap) nuevoCap('1', '');
        const ud = enCod ? (udCol ? udCol.s : (c1 && esUnidad(c1.s) ? c1.s : '')) : c1.s, resto = palabras.filter((t) => t !== c0 && t !== udCol && !(t === c1 && !enCod) && !(enCod && !udCol && t === c1 && esUnidad(c1.s)));
        const desc = resto.filter((t) => t.x < izq).map((t) => t.s).join(' ');
        part = { codigo: c0.s.replace(/\.$/, ''), unidad: (UD[ud.toLowerCase()] || (UNIDADES.has(ud.toLowerCase()) ? ud.toLowerCase() : ud)) || 'ud', descripcion: limpia(desc), desc: [], mediciones: [], cantidad: null, precio: null, importe: null };
        cap.partidas.push(part);
        for (const [c, v] of enCols) { if (c === 'cant') part.cantidad = v; if (c === 'pu') part.precio = v; if (c === 'imp') part.importe = v; }
        continue;
      }
      // capítulo sin la palabra «CAPÍTULO»: código y título en mayúsculas, sin unidad ni medidas (01 DEMOLICIONES · 2.1 PILARES)
      if (c0 && /^\d+(\.\d+)*\.?$/.test(c0.s) && (dx == null || c0.x < dx - 6) && !(c1 && esUnidad(c1.s)) && !enCols.some(([c]) => c !== 'imp' && c !== 'cant')) {
        const tit = palabras.slice(1).filter((t) => t.x < izq).map((t) => t.s).join(' ');
        if (tit && tit === tit.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(tit)) { abrirCap(c0.s.replace(/\.$/, '').replace(/^0+(?=\d)/, '').replace(/\.0+(?=\d)/g, '.'), tit); continue; }
      }
      if (!part) {
        if (enCols.length) { res.avisos.push(`Fila con cifras fuera de una partida (no se ha importado): ${txt.slice(0, 80)}`); continue; }
        if (cap && !cap.partidas.length && txt) cap.memoria = (cap.memoria ? cap.memoria + '\n' : '') + txt; else if (!cap) previos.push(txt); continue;
      }
      if (l.y < 40 && !enCols.length) continue;   // pie de página
      const comentario = limpia(textos.filter((t) => t.x < izq).map((t) => t.s).join(' ').replace(/^total\s+\S+\s*\.*:?\s*/i, '').replace(/\.{3,}:?$/, ''));
      const med = enCols.filter(([c]) => ['n', 'l', 'a', 'h', 'p'].includes(c)), tot = enCols.filter(([c]) => ['cant', 'pu', 'imp'].includes(c));
      if (med.length) {
        const m2 = { t: comentario };
        for (const [c, v] of med) if (m2[c] == null) m2[c] = v;
        if (/%/.test(comentario) && m2.n != null && Math.abs(m2.n) < 1 && m2.l == null && m2.a == null && m2.h == null) {
          m2.pct = r6(m2.n * 100); if (m2.p != null && m2.n) m2.l = r6(m2.p / m2.n);   // R4: % = fracción × base (base = parcial / fracción)
        } else if (m2.p != null) {
          const fs = [m2.n, m2.l, m2.a, m2.h].filter((x) => x != null), prod = fs.reduce((a, x) => a * x, 1);
          if (fs.length && Math.abs(prod - m2.p) > Math.max(0.011, Math.abs(m2.p) * 0.001)) {   // el PDF da un parcial que no sale de sus factores: manda el parcial
            m2.t = limpia(`${m2.t || ''} (${fs.map((x) => String(x).replace('.', ',')).join(' × ')})`); delete m2.n; delete m2.l; delete m2.a; delete m2.h;
          }
        }
        part.mediciones.push(m2);
      } else if (!tot.length && comentario) {
        if (part.mediciones.length) part.mediciones.push({ t: comentario }); else part.desc.push(comentario);
      }
      for (const [c, v] of tot) { if (c === 'cant') part.cantidad = v; if (c === 'pu') part.precio = v; if (c === 'imp') part.importe = v; }
    }
  }
  // cierre: parciales, cantidad y comprobaciones
  for (const c of res.capitulos) for (const p of c.partidas) {
    // las líneas del PDF son cortes de maquetación: se unen con espacio; punto y aparte (. :) = salto de párrafo
    p.descripcion_larga = p.desc.reduce((a, x) => (a ? a + (/[.:]$/.test(a) ? '\n' : ' ') : '') + x, ''); delete p.desc;
    if (!p.descripcion) { p.descripcion = (p.descripcion_larga.split('\n')[0] || p.codigo).slice(0, 300); }
    for (const m of p.mediciones) if (m.p == null && [m.n, m.l, m.a, m.h].some((x) => x != null)) m.p = r6([m.n, m.l, m.a, m.h].reduce((s, x) => (x == null ? s : s * x), 1));
    p.mediciones = p.mediciones.map((m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null && v !== undefined && v !== '')));
    const suma = r6(p.mediciones.reduce((s, m) => s + (m.p || 0), 0));
    if (p.cantidad == null) p.cantidad = suma;
    else if (p.mediciones.some((m) => m.p != null) && Math.abs(suma - p.cantidad) > Math.max(0.011, Math.abs(p.cantidad) * 0.001)) res.avisos.push(`${p.codigo}: la suma de parciales (${suma}) no da la cantidad (${p.cantidad})`);
    if (p.importe != null && p.precio != null && Math.abs(r2(p.cantidad * p.precio) - p.importe) > 0.02) res.avisos.push(`${p.codigo}: cantidad × precio ≠ importe (${p.importe})`);
    delete p.importe; p.cantidad = r6(p.cantidad);
  }
  // fuera capítulos vacíos, salvo los que tienen subcapítulos (su título es el del capítulo en el resumen)
  res.capitulos = res.capitulos.filter((c) => c.partidas.length || c.memoria || res.capitulos.some((d) => d.numero.startsWith(c.numero + '.') && d.partidas.length));
  res.cabecera = (previos.find((x) => /presupuesto|medici/i.test(x)) || previos[0] || '').slice(0, 200);
  res.obra = (previos.filter((x) => x !== res.cabecera && !/^(fecha|p[aá]gina|c[oó]digo)/i.test(x)).sort((a, b) => b.length - a.length)[0] || '').replace(/^(proyecto|obra|t[ií]tulo)\s*:\s*/i, '').slice(0, 200);
  if (!cols) res.avisos.unshift('no se ha encontrado la cabecera de columnas (Uds · Longitud · Anchura · Altura · Parcial · Cantidad · Precio · Importe)');
  return res;
}

async function desdeArchivo(file, progreso) {
  const base = (raiz.R4_VENDOR || '/vendor/pdfjs/');
  const pdfjs = await import(base + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0 }).promise;
  try { return await extraer(doc, progreso); } finally { doc.destroy(); }
}

const api = { extraer, desdeArchivo, lineasDePagina, cabecera, numES };
raiz.R4MEDPDF = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
