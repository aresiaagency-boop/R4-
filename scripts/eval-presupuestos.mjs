// Evaluación de la importación de presupuestos (public/xls.js): casos de eval/presupuestos-importacion.jsonl.
// Determinista, sin red. Cada Excel/BC3 de arquitecto que se lea mal → una línea nueva en el .jsonl.
// Uso: npm run eval:presupuestos        (umbral 100 %: el importador no puede perder partidas ni importes)
import { readFileSync } from 'node:fs';
await import('../public/xls.js');
const X = globalThis.R4XLS;
const fx = (n) => new Uint8Array(readFileSync(new URL('../tests/fixtures/' + n, import.meta.url)));
const r2 = (x) => { const v = Math.round(Number((Math.abs(x) * 100).toFixed(6))) / 100; return x < 0 ? -v : v; };   // como round() de Postgres (mitad hacia fuera)
const casos = readFileSync(new URL('../eval/presupuestos-importacion.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
let ok = 0; const fallos = [];
for (const c of casos) {
  const e = c.esperado, errs = [];
  try {
    if (c.tipo === 'mediciones' || c.tipo === 'bc3') {
      let d;
      if (c.tipo === 'bc3') d = X.bc3(X.textoBC3(fx(c.archivo)));
      else if (c.archivo) d = X.mediciones(/\.xlsx$/.test(c.archivo) ? await X.leerXLSX(fx(c.archivo)) : X.leerXLS(fx(c.archivo)));
      else d = X.mediciones(X.pegado(c.texto));
      const caps = d.capitulos.filter((k) => k.partidas.length || k.memoria || k.titulo), ps = caps.flatMap((k) => k.partidas);
      if (caps.length !== e.capitulos) errs.push(`capítulos ${caps.length} ≠ ${e.capitulos}`);
      if (ps.length !== e.partidas) errs.push(`partidas ${ps.length} ≠ ${e.partidas}`);
      const pem = r2(ps.reduce((a, p) => a + r2(p.cantidad * (p.precio || 0)), 0));
      if (Math.abs(pem - e.pem) > 0.01) errs.push(`PEM ${pem} ≠ ${e.pem}`);
      for (const [cod, q] of Object.entries(e.cantidades || {})) { const p = ps.find((x) => x.codigo === cod); if (!p || Math.abs(p.cantidad - q) > 1e-6) errs.push(`cantidad ${cod} ${p && p.cantidad} ≠ ${q}`); }
      for (const [cod, pct] of Object.entries(e.pct || {})) { const p = ps.find((x) => x.codigo === cod); if (!p || !p.mediciones.some((m) => m.pct === pct)) errs.push(`% ${cod} no detectado`); }
      for (const [num, f] of Object.entries(e.faltas || {})) { const k = caps.find((x) => x.numero === num); if (!k || k.faltas !== f) errs.push(`faltas ${num}: ${k && JSON.stringify(k.faltas)}`); }
    } else {
      const ps = c.tipo === 'libro-bc3' ? X.bc3(X.textoBC3(fx(c.archivo))).partidas
        : X.libro(c.archivo ? await X.leerXLSX(fx(c.archivo)) : X.pegado(c.texto.replace(/;/g, '\t')));
      if (ps.length !== e.partidas) errs.push(`partidas ${ps.length} ≠ ${e.partidas}`);
      for (const [cod, pr] of Object.entries(e.precios || {})) { const p = ps.find((x) => x.codigo === cod); if (!p || p.precio !== pr) errs.push(`precio ${cod} ${p && p.precio} ≠ ${pr}`); }
    }
  } catch (err) { errs.push('excepción: ' + err.message); }
  if (errs.length) fallos.push(`✗ ${c.caso}: ${errs.join(' · ')}`); else ok++;
}
fallos.forEach((f) => console.log(f));
console.log(`${ok}/${casos.length} casos de importación correctos`);
process.exit(ok === casos.length ? 0 : 1);
