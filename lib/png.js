// Dibujo mínimo sin dependencias: lienzo RGB, rectángulos, texto con la letra incrustada (lib/fuente-agenda.js) y salida PNG.
// Lo usa /api/agenda-img para el «pantallazo» de la agenda que ATLAS manda por WhatsApp.
import { deflateSync, inflateSync } from 'node:zlib';
import { FUENTE } from './fuente-agenda.js';

const mapas = {};
const mapa = (k) => (mapas[k] ||= inflateSync(Buffer.from(FUENTE[k].d, 'base64')));
const TABLA = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = TABLA[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export const rgb = (hex) => { const n = parseInt(String(hex).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

export function lienzo(w, h, fondo = [0, 0, 0]) {
  const px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < px.length; i += 3) { px[i] = fondo[0]; px[i + 1] = fondo[1]; px[i + 2] = fondo[2]; }
  return { w, h, px };
}
export function rect(c, x, y, w, h, color, alfa = 1) {
  const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(c.w, Math.round(x + w)), y1 = Math.min(c.h, Math.round(y + h));
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
    const k = (j * c.w + i) * 3;
    c.px[k] += (color[0] - c.px[k]) * alfa; c.px[k + 1] += (color[1] - c.px[k + 1]) * alfa; c.px[k + 2] += (color[2] - c.px[k + 2]) * alfa;
  }
}
const glifo = (f, ch) => FUENTE[f].g[ch] || FUENTE[f].g['?'];
export const ancho = (f, s) => [...String(s)].reduce((a, ch) => a + glifo(f, ch)[4], 0);
// recorta el texto con «…» para que quepa en max píxeles
export function ajustar(f, s, max) {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (ancho(f, s) <= max) return s;
  const cs = [...s]; while (cs.length > 1 && ancho(f, cs.join('') + '…') > max) cs.pop();
  return cs.join('').trimEnd() + '…';
}
// (x, y) = esquina superior izquierda de la línea; devuelve el ancho dibujado
export function texto(c, f, x, y, s, color) {
  const m = mapa(f); let cx = Math.round(x);
  for (const ch of String(s)) {
    const [w, h, gx, gy, av, pos] = glifo(f, ch);
    for (let j = 0; j < h; j++) {
      const py = Math.round(y) + gy + j; if (py < 0 || py >= c.h) continue;
      for (let i = 0; i < w; i++) {
        const pxx = cx + gx + i; if (pxx < 0 || pxx >= c.w) continue;
        const n = j * w + i, a = ((m[pos + (n >> 1)] >> (n & 1 ? 0 : 4)) & 15) / 15; if (!a) continue;
        const k = (py * c.w + pxx) * 3;
        c.px[k] += (color[0] - c.px[k]) * a; c.px[k + 1] += (color[1] - c.px[k + 1]) * a; c.px[k + 2] += (color[2] - c.px[k + 2]) * a;
      }
    }
    cx += av;
  }
  return cx - Math.round(x);
}
export const altoLinea = (f) => FUENTE[f].alto;

export function png(c) {
  const fila = c.w * 3 + 1, crudo = Buffer.alloc(fila * c.h);
  for (let j = 0; j < c.h; j++) c.px.copy(crudo, j * fila + 1, j * c.w * 3, (j + 1) * c.w * 3);   // filtro 0 en cada fila
  const trozo = (tipo, datos) => { const b = Buffer.alloc(12 + datos.length); b.writeUInt32BE(datos.length, 0); b.write(tipo, 4, 'ascii'); datos.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + datos.length)), 8 + datos.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(c.w, 0); ihdr.writeUInt32BE(c.h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), trozo('IHDR', ihdr), trozo('IDAT', deflateSync(crudo, { level: 9 })), trozo('IEND', Buffer.alloc(0))]);
}

/* ---------- la agenda como imagen (móvil: 1080 px de ancho) ---------- */
const C = { fondo: rgb('#041a33'), cab: rgb('#062a52'), linea: rgb('#1d5f96'), cian: rgb('#4fd8ff'), verde: rgb('#00ff7f'), blanco: rgb('#f2fbff'), gris: rgb('#8fb9d6'), tenue: rgb('#5d86a6'), fila: rgb('#07264a') };
const COLOR_TIPO = { visita: rgb('#00ff7f'), reunion: rgb('#4fd8ff'), obra: rgb('#ffc857'), llamada: rgb('#b58cff'), cita: rgb('#4fd8ff'), personal: rgb('#ff8fb1') };
export const MAX_FILAS = 24;
export function agendaPNG(d) {
  const W = 1080, M = 48, filasT = Array.isArray(d && d.filas) ? d.filas : [], filas = filasT.slice(0, MAX_FILAS), varios = !!(d && d.varios_dias);
  // «Agenda de hoy · lunes 14 de diciembre» → título + fecha en la segunda línea, junto a de quién es
  const [t1, ...resto] = String((d && d.titulo) || 'Agenda').split(' · ');
  const titulo = ajustar('b40', t1, W - 2 * M - 110), sub = ajustar('r26', [resto.join(' · '), d && d.subtitulo].filter(Boolean).join(' · '), W - 2 * M - 110);
  const alto = (f) => (f.detalle ? 104 : 72);
  let H = 190; let dia = null;
  for (const f of filas) { if (varios && f.dia !== dia) { dia = f.dia; H += 62; } H += alto(f) + 10; }
  if (!filas.length) H += 96;
  if (filasT.length > filas.length) H += 50;
  H += 84;
  const c = lienzo(W, H, C.fondo);
  rect(c, 0, 0, W, 158, C.cab); rect(c, 0, 158, W, 3, C.cian); rect(c, 0, 0, 14, 158, C.verde);
  texto(c, 'b40', M, 30, 'R4', C.verde); texto(c, 'b40', M + 96, 30, titulo, C.blanco);
  if (sub) texto(c, 'r26', M + 96, 92, sub, C.gris);
  let y = 190; dia = null;
  if (!filas.length) { texto(c, 'r26', M, y + 20, 'Sin citas.', C.gris); y += 96; }
  for (const f of filas) {
    if (varios && f.dia !== dia) { dia = f.dia; texto(c, 'b26', M, y + 12, ajustar('b26', String(dia || '').toUpperCase(), W - 2 * M), C.cian); rect(c, M, y + 52, W - 2 * M, 2, C.linea); y += 62; }
    const h = alto(f), col = COLOR_TIPO[f.tipo] || C.cian;
    rect(c, M, y, W - 2 * M, h, C.fila); rect(c, M, y, 8, h, col);
    texto(c, 'b26', M + 28, y + 20, ajustar('b26', f.hora || '', 130), f.hecha ? C.tenue : col);
    const x = M + 176, max = W - M - x - 24 - (f.hecha ? 44 : 0);
    texto(c, 'b26', x, y + 20, ajustar('b26', f.texto || '', max), f.hecha ? C.tenue : C.blanco);
    if (f.hecha) texto(c, 'b26', W - M - 50, y + 20, '✔', C.verde);
    if (f.detalle) texto(c, 'r26', x, y + 58, ajustar('r26', f.detalle, W - M - x - 24), C.gris);
    if (f.hasta && f.detalle) texto(c, 'r26', M + 28, y + 58, ajustar('r26', f.hasta, 130), C.tenue);
    y += h + 10;
  }
  if (filasT.length > filas.length) { texto(c, 'r26', M, y + 8, '… y ' + (filasT.length - filas.length) + ' más en la plataforma', C.gris); y += 50; }
  rect(c, M, H - 70, W - 2 * M, 2, C.linea);
  texto(c, 'r26', M, H - 54, ajustar('r26', 'Plataforma R4 · ATLAS' + (d && d.pie ? ' · ' + d.pie : ''), W - 2 * M), C.tenue);
  return png(c);
}
