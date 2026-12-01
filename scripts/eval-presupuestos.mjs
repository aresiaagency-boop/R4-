// Evaluación de la importación de presupuestos (public/xls.js): casos de eval/presupuestos-importacion.jsonl.
// Determinista, sin red. Cada Excel/BC3 de arquitecto que se lea mal → una línea nueva en el .jsonl.
// Uso: npm run eval:presupuestos        (umbral 100 %: el importador no puede perder partidas ni importes)
import { readFileSync } from 'node:fs';
await import('../public/xls.js');
const X = globalThis.R4XLS;
const fx = (n) => new Uint8Array(readFileSync(new URL('../tests/fixtures/' + n, import.meta.url)));
const r2 = (x) => { const v = Math.round(Number((Math.abs(x) * 100).toFixed(6))) / 100; return x < 0 ? -v : v; };   // como round() de Postgres (mitad hacia fuera)
const casos = readFileSync(new URL('../eval/presupuestos-importacion.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
// v1.8: PDF de mediciones (pdf.js) · abrir() con .zip/.pzh · conversión a BC3/Excel y vuelta
const pdfjs = await import('../public/vendor/pdfjs/pdf.min.mjs');
pdfjs.GlobalWorkerOptions.workerSrc = new URL('../public/vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
await import('../public/mediciones-pdf.js');
const archivo = (buf, name) => ({ name, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) });
const leerFx = async (n) => (/\.bc3$/i.test(n) ? X.bc3(X.textoBC3(fx(n))) : X.mediciones(/\.xlsx$/.test(n) ? await X.leerXLSX(fx(n)) : X.leerXLS(fx(n))));
const aPres = (d) => ({ codigo: 'R4-EVAL', titulo: d.obra || 'Obra', cabecera: d.cabecera || 'PRESUPUESTO', fecha: '2026-12-01', gg_pct: d.k ? d.k.gg : 9, bi_pct: d.k ? d.k.bi : 15, iva_pct: d.k && d.k.iva != null ? d.k.iva : 21,
  capitulos: d.capitulos.map((k) => ({ numero: k.numero, titulo: k.titulo, memoria: k.memoria, faltas: k.faltas, lineas: k.partidas })) });
// bc3: las notas internas «Falta» no viajan al BC3 y un capítulo sin título sale como «Capítulo n» (decisiones documentadas)
const firma = (d, bc3) => JSON.stringify(d.capitulos.filter((k) => k.partidas.length || k.memoria || k.titulo).map((k) => [k.numero, bc3 && k.titulo === 'Capítulo ' + k.numero ? '' : k.titulo, k.memoria || '', bc3 ? '' : k.faltas || '',
  k.partidas.map((p, i) => [String(p.codigo || (k.numero + '.' + (i + 1))).replace(/\s+/g, '-'), p.unidad, p.descripcion, p.descripcion_larga || '', Math.round(p.cantidad * 1e3) / 1e3, Math.round((p.precio || 0) * 100) / 100, p.mediciones.map((m) => m.t || '')])]));
function evalMed(d, e, errs) {
  const caps = d.capitulos.filter((k) => k.partidas.length || k.memoria || k.titulo), ps = caps.flatMap((k) => k.partidas);
  if (caps.length !== e.capitulos) errs.push(`capítulos ${caps.length} ≠ ${e.capitulos}`);
  if (ps.length !== e.partidas) errs.push(`partidas ${ps.length} ≠ ${e.partidas}`);
  const pem = r2(ps.reduce((a, p) => a + r2(p.cantidad * (p.precio || 0)), 0));
  if (Math.abs(pem - e.pem) > 0.01) errs.push(`PEM ${pem} ≠ ${e.pem}`);
  for (const [cod, q] of Object.entries(e.cantidades || {})) { const p = ps.find((x) => x.codigo === cod); if (!p || Math.abs(p.cantidad - q) > 1e-6) errs.push(`cantidad ${cod} ${p && p.cantidad} ≠ ${q}`); }
  for (const [cod, pct] of Object.entries(e.pct || {})) { const p = ps.find((x) => x.codigo === cod); if (!p || !p.mediciones.some((m) => m.pct === pct)) errs.push(`% ${cod} no detectado`); }
  for (const [num, f] of Object.entries(e.faltas || {})) { const k = caps.find((x) => x.numero === num); if (!k || k.faltas !== f) errs.push(`faltas ${num}: ${k && JSON.stringify(k.faltas)}`); }
  for (const [num, t] of Object.entries(e.titulos || {})) { const k = caps.find((x) => x.numero === num); if (!k || k.titulo !== t) errs.push(`título ${num}: ${k && k.titulo}`); }
  for (const [cod, campos] of Object.entries(e.desglose || {})) { const p = ps.find((x) => x.codigo === cod) || {}; for (const [k, v] of Object.entries(campos)) if (p[k] !== v) errs.push(`desglose ${cod}.${k} ${p[k]} ≠ ${v}`); }
  if (e.mediciones != null) { const n = ps.reduce((a, p) => a + p.mediciones.length, 0); if (n !== e.mediciones) errs.push(`líneas de medición ${n} ≠ ${e.mediciones}`); }
  for (const [cod, pr] of Object.entries(e.precios || {})) { const p = ps.find((x) => x.codigo === cod); if (!p || Math.abs((p.precio || 0) - pr) > 1e-6) errs.push(`precio ${cod} ${p && p.precio} ≠ ${pr}`); }
  for (const [k, v] of Object.entries(e.k || {})) if (!d.k || d.k[k] !== v) errs.push(`~K ${k} ${d.k && d.k[k]} ≠ ${v}`);
  for (const t of e.avisos_con || []) if (!(d.avisos || []).some((a) => a.includes(t))) errs.push(`falta el aviso «${t}»`);
  for (const [cod, t] of Object.entries(e.descripciones || {})) { const p = ps.find((x) => x.codigo === cod); if (!p || p.descripcion !== t) errs.push(`descripción ${cod}: ${p && p.descripcion}`); }
  for (const [cod, ts] of Object.entries(e.comentarios || {})) { const p = ps.find((x) => x.codigo === cod); const v = p ? p.mediciones.map((m) => m.t || '') : null; if (JSON.stringify(v) !== JSON.stringify(ts)) errs.push(`comentarios ${cod}: ${JSON.stringify(v)}`); }
  if (e.codigos) { const cs = ps.map((p) => p.codigo); if (JSON.stringify(cs) !== JSON.stringify(e.codigos)) errs.push(`códigos ${cs.join(',')}`); }
  if (e.avisos != null && (d.avisos || []).length !== e.avisos) errs.push(`avisos ${(d.avisos || []).length} ≠ ${e.avisos}: ${(d.avisos || []).slice(0, 2).join(' · ')}`);
}
let ok = 0; const fallos = [];
for (const c of casos) {
  const e = c.esperado, errs = [];
  try {
    if (c.tipo === 'mediciones' || c.tipo === 'bc3') {
      let d;
      if (c.tipo === 'bc3') d = X.bc3(c.texto != null ? c.texto : X.textoBC3(fx(c.archivo)));
      else if (c.archivo) d = X.mediciones(/\.xlsx$/.test(c.archivo) ? await X.leerXLSX(fx(c.archivo)) : X.leerXLS(fx(c.archivo)));
      else d = X.mediciones(X.pegado(c.texto));
      evalMed(d, e, errs);
    } else if (c.tipo === 'pdf-mediciones') {
      const doc = await pdfjs.getDocument({ data: fx(c.archivo), verbosity: 0 }).promise;
      evalMed(await globalThis.R4MEDPDF.extraer(doc), e, errs); doc.destroy();
    } else if (c.tipo === 'abrir') {     // como lo sube el usuario: .zip con el BC3, .pzh (BC3 renombrado o binario de Presto)
      let buf = c.zip ? X.zipCrear([[c.zip, fx(c.archivo)]]) : c.bytes ? new Uint8Array(c.bytes) : fx(c.archivo);
      if (c.corromper) { buf = await X.comprimirZip(buf); buf.fill(0xFF, 60, 120); }   // datos deflate rotos, directorio intacto
      try { const a = await X.abrir(archivo(buf, c.nombre)); if (e.error || e.mensaje) errs.push('debía fallar con ' + (e.error || e.mensaje)); else evalMed(a.tipo === 'bc3' ? a.datos : X.mediciones(a.filas), e, errs); }
      catch (err) { if (e.mensaje ? !err.message.includes(e.mensaje) : (!e.error || err.codigo !== e.error)) throw err; }
    } else if (c.tipo === 'conversion') {   // Excel R4 / BC3 que genera la plataforma → se vuelve a leer igual
      const d = c.presupuesto ? { obra: c.presupuesto.titulo, cabecera: 'PRESUPUESTO', capitulos: c.presupuesto.capitulos.map((k) => ({ ...k, partidas: k.lineas })) } : c.bc3 ? X.bc3(c.bc3) : await leerFx(c.archivo), p = aPres(d);
      const d2 = c.formato === 'bc3' ? X.bc3(X.textoBC3(X.bc3Escribir(p))) : X.mediciones(await X.leerXLSX(await X.comprimirZip(X.xlsxR4(p, null))));   // el Excel como se descarga (comprimido)
      if (firma(d2, c.formato === 'bc3') !== firma(d, c.formato === 'bc3')) errs.push('la conversión no conserva capítulos/partidas/cantidades/precios');
      // una línea «solo parcial» viaja en el BC3 como uds = parcial: es la misma medición
      const norm = (m) => (m.l == null && m.a == null && m.h == null && m.p != null && (m.n == null || m.n === m.p) ? { t: m.t, p: m.p, pct: m.pct } : m);
      const meds = (z) => JSON.stringify(z.capitulos.flatMap((k) => k.partidas.flatMap((x) => x.mediciones.map((m) => Object.fromEntries(Object.entries(norm(m)).filter(([, v]) => v !== '' && v != null).sort())))));
      if (meds(d2) !== meds(d)) errs.push('la conversión no conserva las mediciones');
      if (c.formato === 'bc3' && d.k && (!d2.k || d2.k.gg !== d.k.gg || d2.k.bi !== d.k.bi || d2.k.iva !== d.k.iva)) errs.push('la conversión a BC3 no conserva GG/BI/IVA del ~K original');
      evalMed(d2, e, errs);
    } else {
      const ps = c.tipo === 'libro-bc3' ? X.bc3(X.textoBC3(fx(c.archivo))).partidas
        : X.libro(c.archivo ? await X.leerXLSX(fx(c.archivo)) : X.pegado(c.texto.replace(/;/g, '\t')));
      if (ps.length !== e.partidas) errs.push(`partidas ${ps.length} ≠ ${e.partidas}`);
      for (const [cod, pr] of Object.entries(e.precios || {})) { const p = ps.find((x) => x.codigo === cod); if (!p || p.precio !== pr) errs.push(`precio ${cod} ${p && p.precio} ≠ ${pr}`); }
      for (const [cod, campos] of Object.entries(e.desglose || {})) { const p = ps.find((x) => x.codigo === cod) || {}; for (const [k, v] of Object.entries(campos)) if (p[k] !== v) errs.push(`desglose ${cod}.${k} ${p[k]} ≠ ${v}`); }
    }
  } catch (err) { errs.push('excepción: ' + err.message); }
  if (errs.length) fallos.push(`✗ ${c.caso}: ${errs.join(' · ')}`); else ok++;
}
fallos.forEach((f) => console.log(f));
console.log(`${ok}/${casos.length} casos de importación correctos`);
process.exit(ok === casos.length ? 0 : 1);
