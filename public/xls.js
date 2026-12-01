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
  try { const ds = new DecompressionStream('deflate-raw'); return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer()); }
  catch { throw new Error('el archivo comprimido (.zip/.xlsx) está incompleto o dañado'); }
}
// Directorio de un .zip (también .xlsx): { nombre: { metodo, comp, loc } } · null si no es un zip
function zipEntradas(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = buf.length - 22; while (e >= 0 && e > buf.length - 22 - 65557 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0 || dv.getUint32(e, true) !== 0x06054b50) return null;
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const archivos = {};
  for (let i = 0; i < n && p + 46 <= buf.length; i++) {
    const flag = dv.getUint16(p + 8, true), metodo = dv.getUint16(p + 10, true), comp = dv.getUint32(p + 20, true), ln = dv.getUint16(p + 28, true), lx = dv.getUint16(p + 30, true), lc = dv.getUint16(p + 32, true), loc = dv.getUint32(p + 42, true);
    const nombre = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + ln));
    archivos[nombre] = { metodo, comp, loc, cifrado: !!(flag & 1) }; p += 46 + ln + lx + lc;
  }
  return archivos;
}
async function zipLeer(buf, a) {
  if (a.cifrado) throw new Error('el .zip tiene contraseña: descomprímelo y sube el archivo de dentro');
  if (a.loc + 30 > buf.length) throw new Error('el .zip está incompleto o dañado');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const ini = a.loc + 30 + dv.getUint16(a.loc + 26, true) + dv.getUint16(a.loc + 28, true), raw = buf.subarray(ini, ini + a.comp);
  if (a.metodo === 0) return raw; if (a.metodo === 8) return inflar(raw);
  throw new Error('compresión del zip no admitida (método ' + a.metodo + ')');
}
async function leerXLSX(buf) {
  const archivos = zipEntradas(buf);
  if (!archivos) throw new Error('no es un .xlsx válido');
  const texto = async (nombre) => { const a = archivos[nombre]; if (!a) return ''; return new TextDecoder().decode(await zipLeer(buf, a)); };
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
const RE_SUB = /^([A-Za-z]{0,3}\d+(?:\.\d+)+)\.?\s*-\s*(.*)$/;   // «2.1 - PILARES» (subcapítulo)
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
    // conR: texto tal cual (la marca U+200B del Excel que genera R4 «protege» textos que parecen estructura); con: el texto limpio
    const cod = txt(g('cod')), ud = txt(g('ud')), conR = txt(g('con')), con = conR.replace(/\u200B/g, '').trim();
    const v = { n: nume(g('uds')), l: nume(g('lon')), a: nume(g('anc')), h: nume(g('alt')), p: nume(g('par')), tot: nume(g('tot')), pu: nume(g('pu')) };
    if (/^RESUMEN DE CAP/i.test(conR)) { modo = 'fin'; continue; }
    if (modo === 'fin') continue;
    const mc = conR.match(/^CAP[IÍ]TULO\s+(\d+)/i) || conR.match(/^CAP[IÍ]TULO\s+([A-Z0-9][\w-]{0,9})$/i);
    if (mc) { cap = nuevoCap(mc[1]); sec = cap; part = null; modo = 'titulo'; continue; }
    const esCod = !!cod && (/^\d+(\.\d+)*\.?$/.test(cod) || (!!ud && /^[A-Z0-9][A-Z0-9.\-_/]{0,29}$/i.test(cod)));
    if (!cap && esCod) { cap = nuevoCap('1', ''); sec = cap; }              // mediciones sin «CAPITULO»: todo al capítulo 1
    if (!cap) { const tx = f.filter((x) => typeof x === 'string').map(txt).filter(Boolean).join(' '); if (tx) previos.push(tx); continue; }
    if (/^RESUMEN( DE PRESUPUESTO)?\s*$/i.test(conR)) { modo = 'resumen'; part = null; continue; }
    if (/^FALTAN?\s*:?\s*$/i.test(conR)) { modo = 'faltas'; part = null; continue; }
    if (modo === 'resumen') { if (esCod && !vistos.has(cod.replace(/\.$/, ''))) res.avisos.push('La partida ' + cod + ' solo aparece en un resumen: revísala'); continue; }
    if (modo === 'faltas') {   // las notas «FALTA:» acaban al llegar una partida, un subcapítulo o una fila con números
      const hayNum = ['n', 'l', 'a', 'h', 'p', 'tot', 'pu'].some((k) => v[k] != null);
      if (!esCod && !hayNum && !RE_SUB.test(conR)) { if (con) cap.faltas.push(con.replace(/^\.?-\s*/, '')); continue; }
      modo = 'memoria'; if (hayNum && !esCod) { res.avisos.push('Fila con medición tras «FALTA:» sin partida: ' + (con || '(sin texto)')); continue; }
    }
    if (modo === 'titulo' && conR && !cod) { cap.titulo = con; modo = 'memoria'; continue; }
    const ms = !cod && !['n', 'l', 'a', 'h', 'p', 'tot', 'pu'].some((k) => v[k] != null) && conR.match(RE_SUB);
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
        if (/%/.test(con) && v.n != null && Math.abs(v.n) < 1) m.pct = r6(v.n * 100);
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

/* ===================== libro de precios (código · descripción · ud · precio [· desglose]) ===================== */
// Cabeceras reconocidas: Código · Capítulo · Subcapítulo (o Familia) · Ud · Descripción · Precio · Mano de obra · Materiales ·
// Maquinaria · Medios auxiliares · Horas MO · Texto · Descompuesto (JSON [[código, rend, ud, descripción, precio, importe, tipo]…])
const TIPOS_COMP = new Set(['mo', 'mat', 'maq', 'aux']);
function libro(filas) {
  let C = null; const out = [];
  const nrm = (v) => txt(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const f of filas) {
    if (!f || !f.some((v) => txt(v) !== '')) continue;
    const n = f.map(nrm);
    if (!C && n.some((x) => /^cod/.test(x)) && n.some((x) => /^descrip|concepto|resumen/.test(x))) {
      const i = (re) => n.findIndex((x) => re.test(x));
      C = { cod: i(/^cod/), des: i(/^descrip|^concepto|^resumen/), ud: i(/^ud$|^ud\.|^unidad/), pre: i(/^precio$|^precio \(|^precio unit|^importe|^euros|€/),
        larga: i(/^texto|larga|^detalle/), cap: i(/^capitulo/), sub: i(/^subcapitulo|^familia/), mo: i(/^mano de obra|^m\.?o\.?$/), mat: i(/^material/),
        maq: i(/^maquinaria/), aux: i(/^medios aux|^aux/), horas: i(/^horas/), desc: i(/^descompuesto|^desglose/) };
      if (C.pre < 0) C.pre = i(/precio/);
      continue;
    }
    const K = C || { cod: 0, des: 1, ud: 2, pre: 3, larga: 4, cap: -1, sub: -1, mo: -1, mat: -1, maq: -1, aux: -1, horas: -1, desc: -1 };
    const g = (k) => (K[k] >= 0 ? f[K[k]] : undefined);
    const codigo = txt(g('cod')), descripcion = txt(g('des')), precio = nume(g('pre'));
    if (!codigo || !descripcion) continue;
    const p = { codigo: codigo.slice(0, 30), descripcion: descripcion.slice(0, 300), unidad: txt(g('ud')).slice(0, 12) || 'ud', precio, descripcion_larga: K.larga >= 0 ? txt(g('larga')).slice(0, 6000) : '' };
    if (K.cap >= 0 && txt(g('cap'))) p.capitulo = txt(g('cap')).slice(0, 80);
    if (K.sub >= 0 && txt(g('sub'))) p.familia = txt(g('sub')).slice(0, 60);
    for (const [k, campo] of [['mo', 'precio_mo'], ['mat', 'precio_mat'], ['maq', 'precio_maq'], ['aux', 'precio_aux'], ['horas', 'horas_mo']]) { const v = nume(g(k)); if (K[k] >= 0 && v != null) p[campo] = v; }
    if (K.desc >= 0 && txt(g('desc'))) {
      try {
        const arr = JSON.parse(String(g('desc')));
        if (Array.isArray(arr)) p.descompuesto = arr.slice(0, 150).map((c) => Array.isArray(c)
          ? { c: txt(c[0]).slice(0, 40), r: nume(c[1]), u: txt(c[2]).slice(0, 12), d: txt(c[3]).slice(0, 300), p: nume(c[4]), i: nume(c[5]), t: TIPOS_COMP.has(c[6]) ? c[6] : 'mat' }
          : { c: txt(c.c).slice(0, 40), r: nume(c.r), u: txt(c.u).slice(0, 12), d: txt(c.d).slice(0, 300), p: nume(c.p), i: nume(c.i), t: TIPOS_COMP.has(c.t) ? c.t : 'mat' })
          .map((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== null && v !== '')));
      } catch { /* descompuesto ilegible: se importa sin él */ }
    }
    out.push(p);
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
// Expresión de una línea de medición tipo 3 (FIEBDC: a, b, c, d = uds, longitud, latitud, altura · p = π · + - * / ^ ( )): sin eval
function expresion(s, v) {
  const tk = String(s || '').replace(/,/g, '.').match(/\d+(?:\.\d+)?|[abcdp]|[-+*/^()]|\S/gi) || []; let i = 0;
  const prim = () => { const t = tk[i++]; if (t == null) throw 0; if (t === '(') { const x = suma(); if (tk[i++] !== ')') throw 0; return x; }
    if (t === '-') return -pot(); if (t === '+') return pot(); if (/^\d/.test(t)) return Number(t); const k = t.toLowerCase(); if (k === 'p') return Math.PI; if ('abcd'.includes(k)) return v[k] ?? 0; throw 0; };
  const pot = () => { const b = prim(); if (tk[i] === '^') { i++; return Math.pow(b, pot()); } return b; };
  const prod = () => { let x = pot(); while (tk[i] === '*' || tk[i] === '/') { const o = tk[i++], y = pot(); x = o === '*' ? x * y : x / y; } return x; };
  const suma = () => { let x = prod(); while (tk[i] === '+' || tk[i] === '-') { const o = tk[i++], y = prod(); x = o === '+' ? x + y : x - y; } return x; };
  try { const x = suma(); return i === tk.length && Number.isFinite(x) ? x : null; } catch { return null; }
}
function bc3(texto) {
  const C = new Map(), T = new Map(), D = new Map(), M = new Map(); let raiz = null, K = null;
  const avisosM = [];
  const lim = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
  const base = (x) => lim(x).replace(/#+$/, '');
  const nn = (x) => { const v = String(x == null ? '' : x).trim(); if (v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
  for (const reg of String(texto || '').split('~').slice(1)) {
    const tipo = reg[0]; if (reg[1] !== '|') continue;
    const f = reg.slice(2).split('|');
    if (tipo === 'K') {   // ~K|decimales…|CI\GG\BI\BAJA\IVA|…: porcentajes del presupuesto del arquitecto
      const k = String(f[1] || '').split('\\').map(nn), ok = (x) => x != null && x >= 0 && x <= 100;
      if (k.slice(0, 5).some((x) => x != null)) K = { ci: ok(k[0]) ? k[0] : 0, gg: ok(k[1]) ? k[1] : 0, bi: ok(k[2]) ? k[2] : 0, baja: ok(k[3]) ? k[3] : 0, iva: ok(k[4]) ? k[4] : null };
    } else if (tipo === 'C') {
      const cod = lim(String(f[0] || '').split('\\')[0]); if (!cod) continue;
      C.set(base(cod), { codigo: base(cod), cap: /#$/.test(cod), unidad: lim(f[1]), resumen: lim(f[2]), precio: nn(String(f[3] || '').split('\\')[0]), tipo: lim(f[5]) });
      if (/##$/.test(cod)) raiz = base(cod);
    } else if (tipo === 'T') T.set(base(f[0]), String(f[1] || '').replace(/\r/g, '').trim());
    else if (tipo === 'D') {
      const x = String(f[1] || '').split('\\'), hijos = [];
      for (let i = 0; i < x.length; i += 3) { const h = base(x[i]); if (h) hijos.push({ codigo: h, factor: nn(x[i + 1]) ?? 1, rend: nn(x[i + 2]) ?? 1, conRend: nn(x[i + 2]) != null }); }
      D.set(base(f[0]), hijos);
    } else if (tipo === 'M') {
      // «PADRE\HIJO» o solo «HIJO» (sin padre: vale para cualquier capítulo) · posición «1\3\2\» = ruta desde la raíz
      const cs = String(f[0] || '').split('\\').map(base), [pa, hi] = cs.length > 1 ? cs : ['', cs[0]];
      if (!hi) continue;
      const pos = String(f[1] || '').split('\\').map((y) => y.trim()).filter(Boolean), x = String(f[3] || '').split('\\'), lineas = [];
      for (let i = 0; i + 1 < x.length; i += 6) {                              // la última línea puede venir sin sus «\» finales
        const t = lim(x[i]); if (t === '1' || t === '2') continue;            // subtotales: se recalculan
        const com = String(x[i + 1] == null ? '' : x[i + 1]).replace(/#.*$/, ''), ln = { t: lim(com), n: nn(x[i + 2]), l: nn(x[i + 3]), a: nn(x[i + 4]), h: nn(x[i + 5]) };
        if (t !== '3' && !ln.t && [ln.n, ln.l, ln.a, ln.h].every((y) => y == null)) continue;
        if (t === '3') {                                                     // expresión: el parcial es su resultado
          const val = expresion(com, { a: ln.n, b: ln.l, c: ln.a, d: ln.h });
          if (val == null) avisosM.push(`${hi}: expresión de medición no reconocida («${lim(com).slice(0, 40)}»): revisa esa línea`);
          else { lineas.push({ t: lim(com) ? '= ' + lim(com) : '', p: r6(val) }); continue; }
        }
        if (/%/.test(ln.t) && ln.n != null && Math.abs(ln.n) < 1) ln.pct = r6(ln.n * 100);   // «incremento 10 %»: como en el Excel de R4
        lineas.push(ln);
      }
      const k = pa + '\\' + hi; if (!M.has(k)) M.set(k, []);
      M.get(k).push({ total: nn(f[2]), lineas, pos: pos.length ? Number(pos[pos.length - 1]) : null });
    }
  }
  const res = { cabecera: 'PRESUPUESTO', obra: raiz ? (C.get(raiz) || {}).resumen || '' : '', capitulos: [], partidas: [], avisos: avisosM, k: K };
  const dif = (a, b) => Math.abs(a - b) > Math.max(0.011, Math.abs(b) * 0.001);
  // Desglose de una unidad de obra por su descomposición ~D: mano de obra (tipo 1), maquinaria (2), materiales (3) y medios auxiliares (%)
  const tipoBC3 = (h) => { const t = (C.get(h.codigo) || {}).tipo; return t === '1' ? 'mo' : t === '2' ? 'maq' : (h.codigo.startsWith('%') || (C.get(h.codigo) || {}).unidad === '%') ? 'aux' : 'mat'; };
  const desglosar = (p, cod) => {
    const hs = D.get(cod) || []; if (!hs.length || hs.some((h) => (C.get(h.codigo) || {}).cap)) return p;
    let acc = 0;   // % (medios auxiliares, costes indirectos): rendimiento en % sobre la suma de las líneas anteriores
    p.descompuesto = hs.slice(0, 150).map((h) => { const b = C.get(h.codigo) || {}, t = tipoBC3(h), r = h.rend * h.factor;
      const pr = t === 'aux' ? Math.round(acc * 100) / 100 : (b.precio ?? 0), i = t === 'aux' ? Math.round(acc * r) / 100 : Math.round(r * pr * 100) / 100;
      acc += i; return { c: h.codigo.slice(0, 40), r, u: (b.unidad || (t === 'aux' ? '%' : '')).slice(0, 12), d: (b.resumen || '').slice(0, 300), p: pr, i, t }; });
    const suma = (t) => Math.round(p.descompuesto.filter((x) => x.t === t).reduce((a, x) => a + x.i, 0) * 100) / 100;
    Object.assign(p, { precio_mo: suma('mo'), precio_mat: suma('mat'), precio_maq: suma('maq'), precio_aux: suma('aux'),
      horas_mo: r6(p.descompuesto.filter((x) => x.t === 'mo' && /^h/i.test(x.u)).reduce((a, x) => a + x.r, 0)) });
    // precio del concepto = suma del descompuesto (+ costes indirectos de ~K); si falta, se toma la suma; si no cuadra, se avisa
    const tot = Math.round((p.precio_mo + p.precio_mat + p.precio_maq + p.precio_aux) * (1 + ((K && K.ci) || 0) / 100) * 100) / 100;
    if (p.precio == null || p.precio === 0) { if (tot) { p.precio = tot; res.avisos.push(`${cod}: sin precio en el concepto; se toma la suma de su descompuesto (${tot})`); } }
    else if (Math.abs(p.precio - tot) > Math.max(0.02, p.precio * 0.01)) res.avisos.push(`${cod}: el precio (${p.precio}) no cuadra con su descompuesto (${tot}); se usa el precio del concepto`);
    return p;
  };
  // Presupuesto: árbol raíz## → capítulos# → (subcapítulos#) → partidas con su medición
  const usadas = new Set(), camino = new Set();
  // la medición de un hijo: por su posición en el ~D del padre; si no, la primera sin usar con padre y, por último, sin padre
  const medDe = (cod, hijo, j) => {
    const ls = [...(M.get(cod + '\\' + hijo) || []), ...(M.get('\\' + hijo) || [])].filter((m) => !usadas.has(m));
    const m = ls.find((x) => x.pos === j) || ls.find((x) => x.pos == null) || ls[0]; if (m) usadas.add(m); return m;
  };
  const visitar = (cod, numero, prof) => {
    const c = C.get(cod) || { resumen: cod };
    const cap = { numero, titulo: c.resumen || '', memoria: T.get(cod) || '', faltas: '', partidas: [] };
    res.capitulos.push(cap); let sub = 0; camino.add(cod);
    (D.get(cod) || []).forEach((h, j0) => {
      const ch = C.get(h.codigo); if (!ch) { res.avisos.push('Concepto sin definir: ' + h.codigo); return; }
      if (ch.cap) {
        if (camino.has(h.codigo)) res.avisos.push(`El capítulo ${h.codigo} se contiene a sí mismo: no se repite`);
        else if (prof >= 12) res.avisos.push(`Subcapítulo ${h.codigo} a más de 12 niveles: no se ha importado (revísalo en el BC3)`);
        else visitar(h.codigo, numero + '.' + (++sub), prof + 1);
        return;
      }
      const med = medDe(cod, h.codigo, j0 + 1), lineas = med ? med.lineas.map((m) => ({ ...m })) : [];
      const p = cerrarPartida({ codigo: h.codigo, unidad: ch.unidad || 'ud', descripcion: ch.resumen || h.codigo, descripcion_larga: T.get(h.codigo) || '',
        mediciones: lineas, cantidad: med && med.total != null ? med.total : (h.conRend || !lineas.length ? h.rend * h.factor : null), precio: ch.precio });
      const suma = r6(p.mediciones.reduce((s, m) => s + (m.p || 0), 0));
      if (p.mediciones.some((m) => m.p != null) && dif(suma, p.cantidad)) res.avisos.push(`${h.codigo}: las líneas de medición suman ${suma} y la cantidad es ${p.cantidad} (se usa la cantidad)`);
      cap.partidas.push(desglosar(p, h.codigo));
    });
    camino.delete(cod);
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
    const p = { codigo: c.codigo.slice(0, 30), descripcion: (c.resumen || c.codigo).slice(0, 300), unidad: c.unidad.slice(0, 12), precio: c.precio,
      descripcion_larga: (T.get(c.codigo) || '').slice(0, 6000), familia: (familia.get(c.codigo) || '').slice(0, 60) };
    desglosar(p, c.codigo);
    res.partidas.push(p);
  }
  res.avisos = [...new Set(res.avisos)];   // la misma partida puede pasar por el presupuesto y por el banco de precios
  return res;
}
// Obras en formato propio de Presto (.pzh de Presto 8–14, .Presto/.PrestoObra): binario sin norma publicada → hay que pedir el BC3
const RE_PRESTO = /\.(pzh|pz8|pk8|bak|presto|prestoobra)$/i;
function errorPresto(nombre) {
  const e = new Error(`«${nombre}» es una obra en el formato propio de Presto (binario, sin especificación pública) y todavía no se lee directamente. Pide el BC3 al arquitecto (en Presto: Archivo → Exportar → FIEBDC-3 / BC3) o súbelo en PDF o Excel.`);
  e.codigo = 'presto'; return e;
}
// ¿Empieza por un registro FIEBDC (~V, ~K, ~C…)? (con o sin BOM / espacios delante)
const pareceBC3 = (b) => { let i = 0; if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) i = 3; while (i < b.length && i < 64 && (b[i] === 0x20 || b[i] === 0x0D || b[i] === 0x0A || b[i] === 0x09)) i++; return b[i] === 0x7E && /[VKCDTMLGEOPXRWQJAFBY]/.test(String.fromCharCode(b[i + 1] || 0)) && b[i + 2] === 0x7C; };
// Un archivo cualquiera → { tipo: 'bc3', datos, dentro? } | { tipo: 'tabla', filas }
// .bc3 · .zip con un .bc3 · .pzh que en realidad es un BC3 (o un zip con él) · .xls · .xlsx · .csv/.txt
async function abrir(archivo) {
  const buf = new Uint8Array(await archivo.arrayBuffer()), nombre = archivo.name || '';
  if (/\.bc3$/i.test(nombre) || pareceBC3(buf)) return { tipo: 'bc3', datos: bc3(textoBC3(buf)) };
  if (buf[0] === 0x50 && buf[1] === 0x4B) {
    const ents = zipEntradas(buf);
    if (ents && ents['xl/workbook.xml']) return { tipo: 'tabla', filas: await leerXLSX(buf) };   // un Excel (aunque se llame .pzh)
    if (!ents) { if (RE_PRESTO.test(nombre)) throw errorPresto(nombre); throw new Error('el .zip está incompleto o dañado'); }
    const de = (re) => Object.keys(ents).filter((n) => re.test(n) && !/(^|\/)__MACOSX\//.test(n)).sort((a, b) => ents[b].comp - ents[a].comp);
    const bc3s = de(/\.bc3$/i), dentro = bc3s[0];
    if (dentro) { const datos = bc3(textoBC3(await zipLeer(buf, ents[dentro]))); if (bc3s.length > 1) datos.avisos.unshift(`El .zip lleva ${bc3s.length} archivos BC3; se ha leído el mayor (${dentro}). Para otro, súbelo suelto.`); return { tipo: 'bc3', datos, dentro }; }
    const xl = de(/\.xlsx$/i)[0]; if (xl) return { tipo: 'tabla', filas: await leerXLSX(await zipLeer(buf, ents[xl])), dentro: xl };
    const xs = de(/\.xls$/i)[0]; if (xs) return { tipo: 'tabla', filas: leerXLS(await zipLeer(buf, ents[xs])), dentro: xs };
    const pz = de(RE_PRESTO)[0]; if (pz) { const b = await zipLeer(buf, ents[pz]); if (pareceBC3(b)) return { tipo: 'bc3', datos: bc3(textoBC3(b)), dentro: pz }; throw errorPresto(pz.split('/').pop()); }
    const pd = de(/\.pdf$/i)[0]; if (pd) throw new Error(`el .zip lleva un PDF (${pd.split('/').pop()}): descomprímelo y sube el PDF suelto`);
    if (RE_PRESTO.test(nombre)) throw errorPresto(nombre);
    throw new Error('el .zip no lleva ningún BC3, Excel ni obra de Presto');
  }
  if (RE_PRESTO.test(nombre)) throw errorPresto(nombre);
  if (buf[0] === 0xD0 && buf[1] === 0xCF) return { tipo: 'tabla', filas: leerXLS(buf) };
  return { tipo: 'tabla', filas: pegado(new TextDecoder().decode(buf).replace(/;/g, '\t')) };
}

/* ===================== conversión: Excel R4 (.xlsx) y BC3 (FIEBDC-3) ===================== */
// p = presupuesto normalizado { codigo, titulo, cabecera, fecha, gg_pct, bi_pct, iva_pct, capitulos: [{ numero, titulo, memoria, faltas, lineas: [...] }] }
// t = totales (los de la plataforma: pem, ajuste, gg, bi, base, iva, total_con_iva) · importe de línea = cantidad × precio redondeado a céntimos
const r2x = (x) => { const v = Math.round(Number((Math.abs(x) * 100).toFixed(6))) / 100; return x < 0 ? -v : v; };
const numx = (v) => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : 0; };
const lineasDe = (c) => c.lineas || c.partidas || [];
const importeL = (l) => r2x(numx(l.cantidad) * numx(l.precio));
const parcialM = (m) => m.p != null && m.p !== '' ? numx(m.p) : ([m.n, m.l, m.a, m.h].some((x) => x != null && x !== '') ? [m.n, m.l, m.a, m.h].reduce((s, x) => (x == null || x === '' ? s : s * numx(x)), 1) : null);
let CRC;
function crc32(b) { if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
// Zip sin dependencias: método 0 (sin comprimir) o 8 (deflate) para los archivos que vengan ya comprimidos en «def»
function zipCrear(archivos, def) {
  const enc = new TextEncoder(), partes = [], dir = []; let off = 0;
  for (const [nombre, datos] of archivos) {
    const nb = enc.encode(nombre), d = typeof datos === 'string' ? enc.encode(datos) : datos, crc = crc32(d), z = def && def.get(nombre), cu = z || d, met = z ? 8 : 0;
    const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, met, true); h.setUint32(14, crc, true); h.setUint32(18, cu.length, true); h.setUint32(22, d.length, true); h.setUint16(26, nb.length, true);
    const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, met, true); c.setUint32(16, crc, true); c.setUint32(20, cu.length, true); c.setUint32(24, d.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
    partes.push(new Uint8Array(h.buffer), nb, cu); dir.push(new Uint8Array(c.buffer), nb); off += 30 + nb.length + cu.length;
  }
  const tam = dir.reduce((a, x) => a + x.length, 0), fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true); fin.setUint16(8, archivos.length, true); fin.setUint16(10, archivos.length, true); fin.setUint32(12, tam, true); fin.setUint32(16, off, true);
  const todo = [...partes, ...dir, new Uint8Array(fin.buffer)], out = new Uint8Array(todo.reduce((a, x) => a + x.length, 0)); let p = 0; for (const x of todo) { out.set(x, p); p += x.length; }
  return out;
}
// Vuelve a empaquetar un zip comprimiendo con deflate (CompressionStream del navegador): un Excel grande pasa de MB a KB
async function comprimirZip(buf) {
  if (typeof CompressionStream === 'undefined') return buf;
  const ents = zipEntradas(buf); if (!ents) return buf;
  const archivos = [], def = new Map();
  for (const [n, a] of Object.entries(ents)) {
    const d = await zipLeer(buf, a); archivos.push([n, d]);
    if (d.length > 256) def.set(n, new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()));
  }
  return zipCrear(archivos, def);
}
const xmlE = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Excel con el formato de mediciones de R4 (el mismo que lee «mediciones()»: se puede volver a importar)
// Textos que el lector tomaría por estructura (CAPITULO n, RESUMEN, FALTA:, «2.1 - …»): llevan delante la marca invisible U+200B
const RE_ESTR = /^(CAP[IÍ]TULO\s|SUBCAP|RESUMEN|FALTAN?\s*:?\s*$|[A-Za-z]{0,3}\d+(?:\.\d+)+\.?\s*-)/i;
const prot = (x) => (RE_ESTR.test(String(x || '').trim()) ? '\u200B' + x : x);
const codXLS = (c) => String(c || '').trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9.\-_/]/g, '-').slice(0, 30);
function xlsxR4(p, t) {
  const filas = [], E = (v, st) => ({ v, st });   // st: 1 negrita · 2 número 2 dec · 3 negrita número · 4 número 3 dec
  const nivel = (n) => String(n || '').split('.').filter(Boolean).length || 1;
  filas.push([E(p.cabecera || 'PRESUPUESTO', 1)], [E(p.titulo || '', 1)]);
  if (p.codigo) filas.push([E('Nº ' + p.codigo)]);
  filas.push([]);
  filas.push(['Cod', 'Ud', 'CONCEPTO', 'Uds', 'Long', 'Anchura', 'Alto', 'Med Parcial', 'Med Total', 'Precio Unit', 'Precio Total'].map((x) => E(x, 1)));
  const tops = [];
  for (const c of p.capitulos || []) {
    const ls = lineasDe(c).filter((l) => String(l.descripcion || '').trim());
    if (nivel(c.numero) === 1) { filas.push([E(''), E(''), E('CAPITULO ' + String(c.numero).replace(/[^\w-]/g, '').slice(0, 10), 1)]); filas.push([E(''), E(''), E(c.titulo ? c.titulo : '\u200B', 1)]); }
    else filas.push([E(''), E(''), E(c.numero + ' - ' + (c.titulo || ''), 1)]);
    const k = String(c.numero).split('.')[0]; let tp = tops.find((x) => x.k === k); if (!tp) { tp = { k, titulo: '', importe: 0 }; tops.push(tp); } if (nivel(c.numero) === 1 || !tp.titulo) tp.titulo = c.titulo || tp.titulo;
    for (const x of String(c.memoria || '').split('\n').map((y) => y.trim()).filter(Boolean)) filas.push([E(''), E(''), E(prot(x))]);
    ls.forEach((l, i) => {
      // sin código (ATLAS, editor): «capítulo.n», que el lector reconoce siempre (como hace el BC3)
      const cx = codXLS(l.codigo); filas.push([E(cx ? cx : (String(c.numero).replace(/[^\w.-]/g, '') || '1') + '.' + (i + 1)), E(l.unidad || 'ud'), E(prot(l.descripcion), 1)]);
      for (const x of String(l.descripcion_larga || '').split('\n').map((y) => y.trim()).filter(Boolean)) filas.push([E(''), E(''), E(prot(x))]);
      for (const m of l.mediciones || []) {
        const pa = parcialM(m), nn = (v) => (v == null || v === '' ? E('') : E(numx(v), 4));
        const fac = [m.n, m.l, m.a, m.h].some((v) => v != null && v !== '');
        // % (incremento, reducción…): en R4 es una línea más (uds = fracción × base); sin factores, la fracción y el parcial
        if (m.pct != null && m.pct !== '' && !fac) filas.push([E(''), E(''), E(/%/.test(m.t || '') ? m.t : ((m.t ? m.t + ' ' : '') + m.pct + ' %')), E(numx(m.pct) / 100, 4), E(''), E(''), E(''), pa == null ? E('') : E(pa, 4)]);
        else if (pa == null) filas.push([E(''), E(''), E(prot(m.t || ''))]);
        else filas.push([E(''), E(''), E(prot(m.t || '')), nn(m.n), nn(m.l), nn(m.a), nn(m.h), E(pa, 4)]);
      }
      filas.push([E(''), E(''), E(''), E(''), E(''), E(''), E(''), E(''), E(numx(l.cantidad), 4), E(numx(l.precio), 2), E(importeL(l), 3)]);
      tp.importe = r2x(tp.importe + importeL(l));
    });
    if (c.faltas) { filas.push([E(''), E(''), E('FALTA:', 1)]); for (const x of String(c.faltas).split('\n').map((y) => y.trim()).filter(Boolean)) filas.push([E(''), E(''), E(prot(x))]); }
  }
  const conPrecios = (p.capitulos || []).some((c) => lineasDe(c).some((l) => numx(l.precio)));
  if (conPrecios) {   // unas mediciones sin precios no llevan resumen ni totales (saldrían a 0)
    filas.push([], [E(''), E(''), E('RESUMEN DE CAPITULOS', 1)]);
    for (const x of tops) filas.push([E(''), E(''), E('CAPÍTULO ' + x.k + ' · ' + x.titulo), ...Array(7).fill(E('')), E(x.importe, 2)]);
  }
  if (t && conPrecios) {
    const fila = (k, v, b) => filas.push([E(''), E(''), E(k, b ? 1 : 0), ...Array(7).fill(E('')), E(v, b ? 3 : 2)]);
    fila('Presupuesto de ejecución material', t.pem, true);
  }
  if (t && conPrecios && !t.soloPEM) {
    const fila = (k, v, b) => filas.push([E(''), E(''), E(k, b ? 1 : 0), ...Array(7).fill(E('')), E(v, b ? 3 : 2)]);
    if (t.ajuste) fila('Ajuste (' + numx(p.ajuste_pct) + ' %)', t.ajuste);
    if (t.gg) fila('Gastos generales (' + numx(p.gg_pct) + ' %)', t.gg);
    if (t.bi) fila('Beneficio industrial (' + numx(p.bi_pct) + ' %)', t.bi);
    fila(t.gg || t.bi ? 'Presupuesto de ejecución por contrata' : 'Base imponible', t.base, true);
    fila('IVA (' + numx(p.iva_pct) + ' %)', t.iva); fila('TOTAL PRESUPUESTO', t.total_con_iva, true);
  }
  const col = (i) => String.fromCharCode(65 + i);
  const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>'
    + [8, 7, 70, 8, 9, 9, 9, 11, 11, 11, 13].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols><sheetData>'
    + filas.map((f, r) => `<row r="${r + 1}">` + f.map((c, i) => { if (!c || c.v === '' || c.v == null) return ''; const ref = col(i) + (r + 1), st = c.st ? ` s="${c.st}"` : '';
      return typeof c.v === 'number' ? `<c r="${ref}"${st}><v>${c.v}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xmlE(c.v)}</t></is></c>`; }).join('') + '</row>').join('')
    + '</sheetData><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0.000"/></numFmts>'
    + '<fonts count="2"><font><sz val="10"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="10"/><name val="Arial"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">'
    + [[0, 0], [0, 1], [164, 0], [164, 1], [165, 0]].map(([nf, fo]) => `<xf numFmtId="${nf}" fontId="${fo}" fillId="0" borderId="0" xfId="0"${nf ? ' applyNumberFormat="1"' : ''}${fo ? ' applyFont="1"' : ''}/>`).join('')
    + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return zipCrear([
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlE(String(p.codigo || 'Mediciones').replace(/[\\/?*[\]:]/g, '-').slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', sheet], ['xl/styles.xml', styles]]);
}
// Windows-1252 (ANSI), el juego de caracteres habitual de los BC3
const W1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E,
  0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
function ansi(s) { const out = new Uint8Array(s.length); let j = 0; for (const ch of s) { const c = ch.codePointAt(0); out[j++] = c < 0x80 || (c >= 0xA0 && c <= 0xFF) ? c : (W1252[c] || 0x3F); } return out.subarray(0, j); }
// BC3 (FIEBDC-3/2012, la versión que leen todos los programas) del presupuesto: capítulos (#), partidas con precio directo, textos (~T) y mediciones (~M)
function bc3Escribir(p) {
  const L = [], lim = (s) => String(s == null ? '' : s).replace(/[|~\\]/g, '/').replace(/\s+/g, ' ').trim(), limM = (s) => lim(s).replace(/#/g, 'nº');
  const largo = (s) => String(s == null ? '' : s).replace(/[|~\\]/g, '/').replace(/\r?\n/g, '\r\n').trim();
  const n6 = (v) => (v == null || v === '' ? '' : String(Math.round(numx(v) * 1e6) / 1e6));
  const f = String(p.fecha || '').match(/^(\d{4})-(\d{2})-(\d{2})/), fecha = f ? f[3] + f[2] + f[1].slice(2) : '';
  const raiz = (lim(p.codigo).replace(/#/g, '').slice(0, 18) || 'R4') + '##', usados = new Set([raiz]);
  const unico = (c) => { let x = c.slice(0, 20) || 'P', k = 2; while (usados.has(x)) x = c.slice(0, 17) + '_' + k++; usados.add(x); return x; };
  const caps = (p.capitulos || []).map((c) => ({ c, cod: null, hijos: [], partidas: [] }));
  caps.forEach((x) => { x.cod = unico('CAP' + lim(x.c.numero).replace(/#/g, '')) + '#'; usados.add(x.cod); });
  const porNum = new Map(caps.map((x) => [String(x.c.numero), x])), topes = [];
  caps.forEach((x) => { const n = String(x.c.numero), padre = n.includes('.') ? porNum.get(n.slice(0, n.lastIndexOf('.'))) : null; (padre ? padre.hijos : topes).push(x); });
  let pem = 0;
  L.push(`~V|R4 Rehabilitación de Estructuras|FIEBDC-3/2012|Plataforma R4|${lim(p.cabecera || 'PRESUPUESTO')}\\|ANSI||2|||`);
  L.push(`~K|\\2\\2\\3\\2\\2\\2\\2\\EUR\\|0\\${numx(p.gg_pct)}\\${numx(p.bi_pct)}\\${numx(p.ajuste_pct) < 0 ? -numx(p.ajuste_pct) : 0}\\${numx(p.iva_pct)}|`);   // BAJA = descuento (un ajuste al alza no tiene campo en FIEBDC)
  const conceptos = [], descomp = [], textos = [], meds = [];
  const total = (x) => { let s = 0; for (const h of x.hijos) s += total(h); for (const l of lineasDe(x.c).filter((y) => String(y.descripcion || '').trim())) s += importeL(l); return r2x(s); };
  const visitar = (x, pos) => {
    const hs = [];
    x.hijos.forEach((h) => { hs.push(h.cod + '\\1\\1\\'); visitar(h, pos + '\\' + (hs.length)); });
    lineasDe(x.c).filter((l) => String(l.descripcion || '').trim()).forEach((l, i) => {
      const cod = unico(lim(l.codigo).replace(/#/g, '') || (x.c.numero + '.' + (i + 1)));
      conceptos.push(`~C|${cod}|${lim(l.unidad || 'ud').slice(0, 8)}|${lim(l.descripcion).slice(0, 300)}|${numx(l.precio)}|${fecha}|0|`);
      if (String(l.descripcion_larga || '').trim()) textos.push(`~T|${cod}|${largo(l.descripcion_larga)}|`);
      hs.push(cod + '\\1\\' + n6(l.cantidad) + '\\');
      const ms = (l.mediciones || []).map((m) => { const pa = parcialM(m), fac = [m.n, m.l, m.a, m.h].some((v) => v != null && v !== '');

        return `\\${limM(m.t)}\\${fac ? n6(m.n) : n6(pa)}\\${fac ? n6(m.l) : ''}\\${fac ? n6(m.a) : ''}\\${fac ? n6(m.h) : ''}\\`; });
      if (ms.length) meds.push(`~M|${x.cod}\\${cod}|${pos.replace(/^\\/, '')}\\${x.hijos.length + i + 1}\\|${n6(l.cantidad)}|${ms.join('')}|`);
    });
    conceptos.push(`~C|${x.cod}||${lim(x.c.titulo || ('Capítulo ' + x.c.numero)).slice(0, 300)}|${total(x)}|${fecha}|0|`);
    if (String(x.c.memoria || '').trim()) textos.push(`~T|${x.cod}|${largo(x.c.memoria)}|`);
    if (hs.length) descomp.push(`~D|${x.cod}|${hs.join('')}|`);
  };
  topes.forEach((x, i) => { visitar(x, '\\' + (i + 1)); pem = r2x(pem + total(x)); });
  L.push(`~C|${raiz}||${lim(p.titulo || 'Obra').slice(0, 300)}|${pem}|${fecha}|0|`);
  if (topes.length) L.push(`~D|${raiz}|${topes.map((x) => x.cod + '\\1\\1\\').join('')}|`);
  return ansi([...L, ...conceptos, ...descomp, ...textos, ...meds].join('\r\n') + '\r\n');
}

const api = { abrir, leer, leerXLS, leerXLSX, pegado, mediciones, libro, bc3, textoBC3, zipEntradas, zipLeer, xlsxR4, bc3Escribir, zipCrear, comprimirZip, expresion, RE_PRESTO };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.R4XLS = api;
})(typeof window !== 'undefined' ? window : globalThis);
