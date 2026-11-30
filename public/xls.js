/* R4 · Lector de Excel sin dependencias (navegador y Node 20+)
   - .xls (BIFF8 dentro de un contenedor OLE/CFB, como el formato de mediciones de R4)
   - .xlsx (ZIP + XML; se descomprime con DecompressionStream)
   - Texto pegado desde Excel (tabuladores)
   - .bc3 (FIEBDC-3: el formato de intercambio de Presto, Arquímedes, TCQ y los bancos/libros de precios)
   Y tres intérpretes:
   - mediciones(filas): presupuesto por capítulos → partidas → mediciones (formato R4 / arquitecto)
   - libro(filas): partidas de un libro de precios de la construcción (código, descripción, ud, precio)
   - bc3(texto): presupuesto (capítulos → partidas → mediciones) y/o lista de partidas de un banco de precios */
(function (raiz) {
'use strict';

/* ===================== contenedor OLE (CFB) ===================== */
function cfbStream(buf, nombres) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const firma = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];
  if (!firma.every((b, i) => buf[i] === b)) throw new Error('no es un archivo .xls (OLE)');
  const secSize = 1 << dv.getUint16(0x1E, true), miniSize = 1 << dv.getUint16(0x20, true);
  const nFat = dv.getUint32(0x2C, true), dirStart = dv.getUint32(0x30, true), cutoff = dv.getUint32(0x38, true);
  const miniFatStart = dv.getUint32(0x3C, true), difatStart = dv.getUint32(0x44, true), nDifat = dv.getUint32(0x48, true);
  const off = (sid) => (sid + 1) * secSize;
  const fatSecs = [];
  for (let i = 0; i < 109 && fatSecs.length < nFat; i++) fatSecs.push(dv.getUint32(0x4C + i * 4, true));
  let d = difatStart;
  for (let k = 0; k < nDifat && d < 0xFFFFFFFA; k++) {
    for (let i = 0; i < secSize / 4 - 1 && fatSecs.length < nFat; i++) fatSecs.push(dv.getUint32(off(d) + i * 4, true));
    d = dv.getUint32(off(d) + secSize - 4, true);
  }
  const fat = new Uint32Array(fatSecs.length * secSize / 4);
  fatSecs.forEach((s, i) => { for (let j = 0; j < secSize / 4; j++) fat[i * secSize / 4 + j] = dv.getUint32(off(s) + j * 4, true); });
  const cadena = (start, tabla) => { const r = []; let s = start, g = 0; while (s < 0xFFFFFFFA && g++ < 1e6) { r.push(s); s = tabla[s]; } return r; };
  const leer = (start, size) => { const out = new Uint8Array(size); let p = 0; for (const s of cadena(start, fat)) { const n = Math.min(secSize, size - p); if (n <= 0) break; out.set(buf.subarray(off(s), off(s) + n), p); p += n; } return out; };
  const dirBytes = (() => { const c = cadena(dirStart, fat); const o = new Uint8Array(c.length * secSize); c.forEach((s, i) => o.set(buf.subarray(off(s), off(s) + secSize), i * secSize)); return o; })();
  const ddv = new DataView(dirBytes.buffer);
  const entradas = [];
  for (let i = 0; i + 128 <= dirBytes.length; i += 128) {
    const nl = ddv.getUint16(i + 0x40, true); let nombre = '';
    for (let j = 0; j < Math.max(0, nl - 2); j += 2) nombre += String.fromCharCode(ddv.getUint16(i + j, true));
    entradas.push({ nombre, tipo: dirBytes[i + 0x42], start: ddv.getUint32(i + 0x74, true), size: ddv.getUint32(i + 0x78, true) });
  }
  const root = entradas.find((e) => e.tipo === 5);
  const e = entradas.find((x) => x.tipo === 2 && nombres.includes(x.nombre));
  if (!e) throw new Error('el .xls no tiene hoja de cálculo (Workbook)');
  if (e.size >= cutoff) return leer(e.start, e.size);
  const miniStream = leer(root.start, root.size);
  const mfc = cadena(miniFatStart, fat); const minifat = new Uint32Array(mfc.length * secSize / 4);
  mfc.forEach((s, i) => { for (let j = 0; j < secSize / 4; j++) minifat[i * secSize / 4 + j] = dv.getUint32(off(s) + j * 4, true); });
  const out = new Uint8Array(e.size); let p = 0;
  for (const s of cadena(e.start, minifat)) { const n = Math.min(miniSize, e.size - p); out.set(miniStream.subarray(s * miniSize, s * miniSize + n), p); p += n; }
  return out;
}

/* ===================== BIFF8 (.xls) ===================== */
function leerXLS(buf) {
  const wb = cfbStream(buf, ['Workbook', 'Book']);
  const dv = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);
  const recs = []; for (let p = 0; p + 4 <= wb.length;) { const t = dv.getUint16(p, true), l = dv.getUint16(p + 2, true); recs.push({ t, p: p + 4, l }); p += 4 + l; }
  const dec = (bytes, alto) => { let s = ''; if (alto) for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8)); else for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return s; };
  // SST (tabla de textos), que puede seguir en registros CONTINUE
  const sst = []; let hojaPos = null;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.t === 0x85 && hojaPos === null && wb[r.p + 5] === 0) hojaPos = dv.getUint32(r.p, true); // BOUNDSHEET, primera hoja de cálculo
    if (r.t !== 0xFC) continue;
    const segs = [wb.subarray(r.p, r.p + r.l)]; for (let j = i + 1; j < recs.length && recs[j].t === 0x3C; j++) segs.push(wb.subarray(recs[j].p, recs[j].p + recs[j].l));
    let si = 0, pos = 8; const total = new DataView(segs[0].buffer, segs[0].byteOffset).getUint32(4, true);
    const byte = () => { if (pos >= segs[si].length) { si++; pos = 0; } return segs[si][pos++]; };
    const u16 = () => byte() | (byte() << 8), u32 = () => (u16() | (u16() << 16)) >>> 0;
    const saltar = (n) => { while (n > 0) { if (pos >= segs[si].length) { si++; pos = 0; } const k = Math.min(n, segs[si].length - pos); pos += k; n -= k; } };
    for (let k = 0; k < total && si < segs.length; k++) {
      if (pos >= segs[si].length) { si++; pos = 0; if (si >= segs.length) break; }
      const cch = u16(); const g = byte(); let alto = g & 1; const runs = g & 8 ? u16() : 0; const ext = g & 4 ? u32() : 0;
      let s = '', resto = cch;
      while (resto > 0) {
        if (pos >= segs[si].length) { si++; pos = 0; alto = segs[si][pos++] & 1; }  // al cruzar a CONTINUE viene un byte de opciones
        const disp = (segs[si].length - pos) >> (alto ? 1 : 0), n = Math.min(resto, disp);
        s += dec(segs[si].subarray(pos, pos + n * (alto ? 2 : 1)), alto); pos += n * (alto ? 2 : 1); resto -= n;
      }
      saltar(runs * 4 + ext); sst.push(s);
    }
  }
  const filas = [];
  const poner = (r, c, v) => { (filas[r] = filas[r] || [])[c] = v; };
  const rk = (x) => { let v; if (x & 2) v = x >> 2; else { const b = new DataView(new ArrayBuffer(8)); b.setUint32(4, x & 0xFFFFFFFC, true); v = b.getFloat64(0, true); } return x & 1 ? v / 100 : v; };
  let i0 = recs.findIndex((r) => r.p - 4 === hojaPos); if (i0 < 0) i0 = recs.findIndex((r, k) => k > 0 && r.t === 0x809);
  let pendiente = null;
  for (let i = i0 + 1; i < recs.length; i++) {
    const { t, p, l } = recs[i];
    if (t === 0x0A) break;                                           // EOF de la hoja
    if (t === 0xFD) poner(dv.getUint16(p, true), dv.getUint16(p + 2, true), sst[dv.getUint32(p + 6, true)] ?? '');
    else if (t === 0x203) poner(dv.getUint16(p, true), dv.getUint16(p + 2, true), dv.getFloat64(p + 6, true));
    else if (t === 0x27E) poner(dv.getUint16(p, true), dv.getUint16(p + 2, true), rk(dv.getInt32(p + 6, true)));
    else if (t === 0xBD) { const r = dv.getUint16(p, true), c0 = dv.getUint16(p + 2, true), n = (l - 6) / 6; for (let k = 0; k < n; k++) poner(r, c0 + k, rk(dv.getInt32(p + 4 + k * 6 + 2, true))); }
    else if (t === 0x06) {                                              // FORMULA: valor guardado
      const r = dv.getUint16(p, true), c = dv.getUint16(p + 2, true);
      if (dv.getUint16(p + 12, true) === 0xFFFF) { if (wb[p + 6] === 0) pendiente = [r, c]; else if (wb[p + 6] === 1) poner(r, c, !!wb[p + 8]); }
      else poner(r, c, dv.getFloat64(p + 6, true));
    } else if (t === 0x207 && pendiente) { const cch = dv.getUint16(p, true), alto = wb[p + 2] & 1; poner(pendiente[0], pendiente[1], dec(wb.subarray(p + 3, p + 3 + cch * (alto ? 2 : 1)), alto)); pendiente = null; }
    else if (t === 0x204) { const cch = dv.getUint16(p + 6, true), alto = wb[p + 8] & 1; poner(dv.getUint16(p, true), dv.getUint16(p + 2, true), dec(wb.subarray(p + 9, p + 9 + cch * (alto ? 2 : 1)), alto)); }
  }
  return Array.from(filas, (f) => f || []);
}

/* ===================== XLSX ===================== */
async function inflar(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}
async function leerXLSX(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = buf.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('no es un .xlsx válido');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const archivos = {};
  for (let i = 0; i < n; i++) {
    const metodo = dv.getUint16(p + 10, true), comp = dv.getUint32(p + 20, true), ln = dv.getUint16(p + 28, true), lx = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), loc = dv.getUint32(p + 42, true);
    const nombre = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + ln));
    archivos[nombre] = { metodo, comp, loc }; p += 46 + ln + lx + lc;
  }
  const texto = async (nombre) => { const a = archivos[nombre]; if (!a) return ''; const ini = a.loc + 30 + dv.getUint16(a.loc + 26, true) + dv.getUint16(a.loc + 28, true); const raw = buf.subarray(ini, ini + a.comp); return new TextDecoder().decode(a.metodo === 8 ? await inflar(raw) : raw); };
  const ent = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
  const ss = [...(await texto('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => ent([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  let hoja = 'xl/worksheets/sheet1.xml';
  const rels = await texto('xl/_rels/workbook.xml.rels'), wbx = await texto('xl/workbook.xml');
  const rid = (wbx.match(/<sheet [^>]*r:id="([^"]+)"/) || [])[1];
  if (rid) { const t = (rels.match(new RegExp('<Relationship [^>]*Id="' + rid + '"[^>]*Target="([^"]+)"')) || rels.match(new RegExp('<Relationship [^>]*Target="([^"]+)"[^>]*Id="' + rid + '"')) || [])[1]; if (t) hoja = 'xl/' + t.replace(/^\/?xl\//, ''); }
  const xml = await texto(hoja); const filas = [];
  const col = (ref) => { let c = 0; for (const ch of ref.replace(/\d+/g, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
  for (const m of xml.matchAll(/<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const r = +m[2] - 1, c = col(m[1]), attrs = m[3], cuerpo = m[4] || '';
    const t = (attrs.match(/t="([^"]+)"/) || [])[1], v = (cuerpo.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
    let val;
    if (t === 's') val = ss[+v]; else if (t === 'inlineStr') val = ent([...cuerpo.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''));
    else if (t === 'str') val = ent(v || ''); else if (t === 'b') val = v === '1'; else if (v != null) val = Number(v);
    if (val !== undefined) (filas[r] = filas[r] || [])[c] = val;
  }
  return Array.from(filas, (f) => f || []);
}

/* ===================== entrada común ===================== */
function pegado(texto) {
  return String(texto || '').replace(/\r/g, '').split('\n').map((l) => l.split('\t').map((x) => {
    const s = x.trim(); if (s === '') return '';
    const n = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : /^-?\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : NaN;
    return Number.isFinite(n) ? n : s;
  }));
}
async function leer(archivo) {
  const buf = new Uint8Array(await archivo.arrayBuffer());
  if (buf[0] === 0xD0 && buf[1] === 0xCF) return leerXLS(buf);
  if (buf[0] === 0x50 && buf[1] === 0x4B) return leerXLSX(buf);
  return pegado(new TextDecoder().decode(buf));
}

/* ===================== intérprete de mediciones (formato R4 / arquitecto) ===================== */
const txt = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
const nume = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && /^-?\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : null));
const r6 = (x) => (x == null ? null : Math.round(x * 1e6) / 1e6);
function cabeceraCols(f) {
  const n = f.map((v) => txt(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
  const i = (re) => n.findIndex((x) => re.test(x));
  const cod = i(/^cod/), ud = i(/^ud$|^unidad/), con = i(/concepto|descripcion/);
  if (cod < 0 || con < 0) return null;
  return { cod, ud, con, uds: i(/^uds$|^n\.?$|^cant/), lon: i(/^long/), anc: i(/^anch/), alt: i(/^alt/), par: i(/parcial/), tot: i(/total/) === i(/precio total/) ? -1 : n.findIndex((x) => /total/.test(x) && !/precio/.test(x)), pu: i(/precio unit|^precio$|^p\.?u/), pt: i(/precio total|^importe/) };
}
function mediciones(filas) {
  const res = { cabecera: '', obra: '', capitulos: [], avisos: [] };
  let C = null, cap = null, sec = null, part = null, modo = 'pre';
  const previos = [], vistos = new Set();
  const COLS0 = { cod: 0, ud: 1, con: 2, uds: 3, lon: 4, anc: 5, alt: 6, par: 7, tot: 8, pu: 9, pt: 10 };
  const nuevoCap = (numero, titulo) => { const c = { numero, titulo: titulo || '', memoria: [], faltas: [], partidas: [] }; res.capitulos.push(c); return c; };
  for (const f of filas) {
    if (!f || !f.some((v) => txt(v) !== '')) continue;
    const h = cabeceraCols(f); if (h) { C = h; continue; }
    const K = C || COLS0;
    const g = (k) => (K[k] >= 0 ? f[K[k]] : undefined);
    const cod = txt(g('cod')), ud = txt(g('ud')), con = txt(g('con'));
    const v = { n: nume(g('uds')), l: nume(g('lon')), a: nume(g('anc')), h: nume(g('alt')), p: nume(g('par')), tot: nume(g('tot')), pu: nume(g('pu')) };
    if (/^RESUMEN DE CAP/i.test(con)) { modo = 'fin'; continue; }
    if (modo === 'fin') continue;
    const mc = con.match(/^CAP[IÍ]TULO\s+(\d+)/i);
    if (mc) { cap = nuevoCap(mc[1]); sec = cap; part = null; modo = 'titulo'; continue; }
    const esCod = !!cod && (/^\d+(\.\d+)*\.?$/.test(cod) || (!!ud && /^[A-Z0-9][A-Z0-9.\-_/]{1,29}$/i.test(cod)));
    if (!cap && esCod) { cap = nuevoCap('1', ''); sec = cap; }              // mediciones sin «CAPITULO»: todo al capítulo 1
    if (!cap) { const tx = f.filter((x) => typeof x === 'string').map(txt).filter(Boolean).join(' '); if (tx) previos.push(tx); continue; }
    if (/^RESUMEN( DE PRESUPUESTO)?\s*$/i.test(con)) { modo = 'resumen'; part = null; continue; }
    if (/^FALTAN?\s*:?\s*$/i.test(con)) { modo = 'faltas'; part = null; continue; }
    if (modo === 'resumen') { if (esCod && !vistos.has(cod.replace(/\.$/, ''))) res.avisos.push('La partida ' + cod + ' solo aparece en un resumen: revísala'); continue; }
    if (modo === 'faltas') {   // las notas «FALTA:» acaban al llegar una partida, un subcapítulo o una fila con números
      const hayNum = ['n', 'l', 'a', 'h', 'p', 'tot', 'pu'].some((k) => v[k] != null);
      if (!esCod && !hayNum && !/^(\d+(?:\.\d+)+)\.?\s*-\s*(.+)$/.test(con)) { if (con) cap.faltas.push(con.replace(/^\.?-\s*/, '')); continue; }
      modo = 'memoria'; if (hayNum && !esCod) { res.avisos.push('Fila con medición tras «FALTA:» sin partida: ' + (con || '(sin texto)')); continue; }
    }
    if (modo === 'titulo' && con && !cod) { cap.titulo = con; modo = 'memoria'; continue; }
    const ms = !cod && con.match(/^(\d+(?:\.\d+)+)\.?\s*-\s*(.+)$/);
    if (ms) { sec = nuevoCap(ms[1], ms[2].trim()); part = null; modo = 'memoria'; continue; }
    if (esCod) {
      part = { codigo: cod.replace(/\.$/, ''), unidad: ud || 'ud', descripcion: con, desc: [], mediciones: [], cantidad: null, precio: null }; vistos.add(part.codigo);
      sec.partidas.push(part); modo = 'partida';
      if (v.n != null || v.l != null || v.p != null) part.mediciones.push({ t: '', n: v.n, l: v.l, a: v.a, h: v.h, p: v.p });
      if (v.tot != null) part.cantidad = v.tot; if (v.pu) part.precio = v.pu;
      continue;
    }
    if (modo === 'memoria') { if (con) (sec.partidas.length ? (res.avisos.push('Texto suelto: ' + con.slice(0, 60))) : sec.memoria.push(con)); continue; }
    if (modo === 'partida' && part) {
      const med = v.n != null || v.l != null || v.a != null || v.h != null || v.p != null;
      if (med) {
        const m = { t: con, n: v.n, l: v.l, a: v.a, h: v.h, p: v.p };
        if (/%/.test(con) && v.n != null && Math.abs(v.n) <= 1) m.pct = r6(v.n * 100);
        part.mediciones.push(m);
      } else if (con && v.tot == null && v.pu == null) {
        if (part.mediciones.length) part.mediciones.push({ t: con }); else part.desc.push(con);
      }
      if (v.tot != null) part.cantidad = v.tot;
      if (v.pu) part.precio = v.pu;
    }
  }
  res.cabecera = previos[0] || ''; res.obra = previos[1] || '';
  for (const c of res.capitulos) {
    c.memoria = c.memoria.join('\n'); c.faltas = c.faltas.join('\n');
    for (const p of c.partidas) { p.descripcion_larga = p.desc.join('\n'); delete p.desc; cerrarPartida(p); }
  }
  return res;
}
// Parcial = uds × largo × ancho × alto (los que haya) si no viene calculado; cantidad = total o suma de parciales
function cerrarPartida(p) {
  for (const m of p.mediciones) if (m.p == null && [m.n, m.l, m.a, m.h].some((x) => x != null)) m.p = [m.n, m.l, m.a, m.h].reduce((s, x) => (x == null ? s : s * x), 1);
  p.mediciones = p.mediciones.map((m) => Object.fromEntries(Object.entries(m).filter(([, x]) => x !== null && x !== undefined && x !== '' && !(typeof x === 'number' && !Number.isFinite(x))).map(([k, x]) => [k, typeof x === 'number' ? r6(x) : x])));
  if (p.cantidad == null || !Number.isFinite(p.cantidad)) p.cantidad = p.mediciones.reduce((s, m) => s + (m.p || 0), 0);
  p.cantidad = r6(p.cantidad);
  return p;
}

/* ===================== libro de precios (código · descripción · ud · precio) ===================== */
function libro(filas) {
  let C = null; const out = [];
  for (const f of filas) {
    if (!f || !f.some((v) => txt(v) !== '')) continue;
    const n = f.map((v) => txt(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
    if (!C && n.some((x) => /^cod/.test(x)) && n.some((x) => /descrip|concepto|resumen/.test(x))) {
      C = { cod: n.findIndex((x) => /^cod/.test(x)), des: n.findIndex((x) => /descrip|concepto|resumen/.test(x)), ud: n.findIndex((x) => /^ud|^unidad/.test(x)), pre: n.findIndex((x) => /precio|importe|euros|€/.test(x)), larga: n.findIndex((x) => /texto|larga|detalle/.test(x)) };
      continue;
    }
    const K = C || { cod: 0, des: 1, ud: 2, pre: 3, larga: 4 };
    const codigo = txt(f[K.cod]), descripcion = txt(f[K.des]), precio = nume(f[K.pre]);
    if (!codigo || !descripcion) continue;
    out.push({ codigo: codigo.slice(0, 30), descripcion: descripcion.slice(0, 300), unidad: txt(f[K.ud]).slice(0, 12) || 'ud', precio, descripcion_larga: K.larga >= 0 ? txt(f[K.larga]).slice(0, 6000) : '' });
  }
  return out;
}

/* ===================== FIEBDC-3 (.bc3) ===================== */
const CP850 = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ";
// Juego de caracteres del registro ~V (campo 5): 850 / 437 (MS-DOS) o ANSI (Windows-1252); si es UTF-8 válido, UTF-8
function textoBC3(bytes) {
  const cab = Array.from(bytes.subarray(0, 600), (b) => String.fromCharCode(b)).join('');
  const m = cab.match(/~V\|[^|]*\|[^|]*\|[^|]*\|[^|]*\|([^|]*)\|/);
  const juego = ((m && m[1]) || '').trim().toUpperCase();
  if (juego === '850' || juego === '437') { const out = []; for (let i = 0; i < bytes.length; i++) out.push(bytes[i] < 128 ? String.fromCharCode(bytes[i]) : CP850[bytes[i] - 128]); return out.join(''); }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
function bc3(texto) {
  const C = new Map(), T = new Map(), D = new Map(), M = new Map(); let raiz = null;
  const lim = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
  const base = (x) => lim(x).replace(/#+$/, '');
  const nn = (x) => { const v = String(x == null ? '' : x).trim(); if (v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
  for (const reg of String(texto || '').split('~').slice(1)) {
    const tipo = reg[0]; if (reg[1] !== '|') continue;
    const f = reg.slice(2).split('|');
    if (tipo === 'C') {
      const cod = lim(String(f[0] || '').split('\\')[0]); if (!cod) continue;
      C.set(base(cod), { codigo: base(cod), cap: /#$/.test(cod), unidad: lim(f[1]), resumen: lim(f[2]), precio: nn(String(f[3] || '').split('\\')[0]), tipo: lim(f[5]) });
      if (/##$/.test(cod)) raiz = base(cod);
    } else if (tipo === 'T') T.set(base(f[0]), String(f[1] || '').replace(/\r/g, '').trim());
    else if (tipo === 'D') {
      const x = String(f[1] || '').split('\\'), hijos = [];
      for (let i = 0; i < x.length; i += 3) { const h = base(x[i]); if (h) hijos.push({ codigo: h, factor: nn(x[i + 1]) ?? 1, rend: nn(x[i + 2]) ?? 1 }); }
      D.set(base(f[0]), hijos);
    } else if (tipo === 'M') {
      const [pa, hi] = String(f[0] || '').split('\\').map(base);
      const x = String(f[3] || '').split('\\'), lineas = [];
      for (let i = 0; i + 5 < x.length; i += 6) {
        const t = lim(x[i]); if (t === '1' || t === '2') continue;            // subtotales: se recalculan
        lineas.push({ t: lim(String(x[i + 1]).replace(/#.*$/, '')), n: nn(x[i + 2]), l: nn(x[i + 3]), a: nn(x[i + 4]), h: nn(x[i + 5]) });
      }
      M.set((pa || '') + '\\' + hi, { total: nn(f[2]), lineas });
    }
  }
  const res = { cabecera: 'PRESUPUESTO', obra: raiz ? (C.get(raiz) || {}).resumen || '' : '', capitulos: [], partidas: [], avisos: [] };
  // Presupuesto: árbol raíz## → capítulos# → (subcapítulos#) → partidas con su medición
  const visitar = (cod, numero, prof) => {
    const c = C.get(cod) || { resumen: cod };
    const cap = { numero, titulo: c.resumen || '', memoria: T.get(cod) || '', faltas: '', partidas: [] };
    res.capitulos.push(cap); let sub = 0;
    for (const h of D.get(cod) || []) {
      const ch = C.get(h.codigo); if (!ch) { res.avisos.push('Concepto sin definir: ' + h.codigo); continue; }
      if (ch.cap) { if (prof < 6) visitar(h.codigo, numero + '.' + (++sub), prof + 1); continue; }
      const med = M.get(cod + '\\' + h.codigo) || M.get('\\' + h.codigo);
      cap.partidas.push(cerrarPartida({ codigo: h.codigo, unidad: ch.unidad || 'ud', descripcion: ch.resumen || h.codigo, descripcion_larga: T.get(h.codigo) || '',
        mediciones: med ? med.lineas.map((m) => ({ ...m })) : [], cantidad: med && med.total != null ? med.total : h.rend * h.factor, precio: ch.precio }));
    }
  };
  if (raiz) {
    let n = 0; const sueltas = [];
    for (const h of D.get(raiz) || []) { const ch = C.get(h.codigo); if (ch && ch.cap) visitar(h.codigo, String(++n), 1); else if (ch) sueltas.push(h); }
    if (sueltas.length) { D.set('__sueltas', sueltas); C.set('__sueltas', { resumen: 'PARTIDAS' }); visitar('__sueltas', String(++n), 1); }
  }
  // Banco / libro de precios: unidades de obra (tipo 0 con unidad) que no son descompuestos de otra partida
  const familia = new Map(), basicos = new Set();
  for (const [pa, hs] of D) { const cp = C.get(pa); for (const h of hs) { if (cp && cp.cap) { if (!familia.has(h.codigo)) familia.set(h.codigo, cp.resumen); } else basicos.add(h.codigo); } }
  for (const c of C.values()) {
    if (c.cap || !c.unidad || (c.tipo && c.tipo !== '0') || basicos.has(c.codigo)) continue;
    res.partidas.push({ codigo: c.codigo.slice(0, 30), descripcion: (c.resumen || c.codigo).slice(0, 300), unidad: c.unidad.slice(0, 12), precio: c.precio,
      descripcion_larga: (T.get(c.codigo) || '').slice(0, 6000), familia: (familia.get(c.codigo) || '').slice(0, 60) });
  }
  return res;
}
// Un archivo cualquiera → { tipo: 'bc3', datos } | { tipo: 'tabla', filas }
async function abrir(archivo) {
  const buf = new Uint8Array(await archivo.arrayBuffer());
  if (/\.bc3$/i.test(archivo.name || '') || (buf[0] === 0x7E && buf[1] === 0x56)) return { tipo: 'bc3', datos: bc3(textoBC3(buf)) };
  if (buf[0] === 0xD0 && buf[1] === 0xCF) return { tipo: 'tabla', filas: leerXLS(buf) };
  if (buf[0] === 0x50 && buf[1] === 0x4B) return { tipo: 'tabla', filas: await leerXLSX(buf) };
  return { tipo: 'tabla', filas: pegado(new TextDecoder().decode(buf).replace(/;/g, '\t')) };
}

const api = { abrir, leer, leerXLS, leerXLSX, pegado, mediciones, libro, bc3, textoBC3 };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.R4XLS = api;
})(typeof window !== 'undefined' ? window : globalThis);
