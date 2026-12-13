// POST /api/agenda-img  (cabecera x-r4-key)  { titulo, subtitulo, varios_dias, filas[] } → { ok, png (base64), ancho, alto }
// El «pantallazo» de la agenda que ATLAS manda por WhatsApp. Solo lo llama n8n («R4 · ATLAS equipo») con la clave compartida:
// no hay sesión de navegador ni se lee la base de datos; se dibuja lo que n8n trae de r4_atlas (lib/png.js, sin dependencias).
import { env, safeEqual, send, readBody } from '../lib/auth.js';
import { agendaPNG } from '../lib/png.js';

const t = (v, m) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, m);
const TIPOS = new Set(['visita', 'reunion', 'obra', 'llamada', 'cita', 'personal']);
export function limpiar(b) {
  const filas = Array.isArray(b && b.filas) ? b.filas.slice(0, 60) : [];
  return { titulo: t(b && b.titulo, 120) || 'Agenda', subtitulo: t(b && b.subtitulo, 120), varios_dias: !!(b && b.varios_dias), pie: t(b && b.pie, 40),
    filas: filas.map((f) => ({ dia: t(f && f.dia, 60), hora: t(f && f.hora, 12), hasta: t(f && f.hasta, 12), texto: t(f && f.texto, 200), detalle: t(f && f.detalle, 200),
      tipo: TIPOS.has(f && f.tipo) ? f.tipo : 'cita', hecha: !!(f && f.hecha) })) };
}

export default async function handler(req, res) {
  const key = env().apiKey;
  if (key.length < 16) return send(res, 503, { error: 'R4_API_KEY no configurada' });
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(res, 405, { error: 'método no permitido' }); }
  if (!safeEqual(String(req.headers['x-r4-key'] || ''), key)) return send(res, 403, { error: 'clave no válida' });
  const b = await readBody(req);
  if (b && b.__demasiado) return send(res, 413, { error: 'cuerpo demasiado grande' });
  if (!b || typeof b !== 'object' || !Array.isArray(b.filas)) return send(res, 400, { error: 'falta la lista de citas (filas)' });
  try {
    const img = agendaPNG(limpiar(b));
    return send(res, 200, { ok: true, png: img.toString('base64'), ancho: img.readUInt32BE(16), alto: img.readUInt32BE(20) });
  } catch (e) { return send(res, 500, { error: 'no se pudo dibujar la agenda' }); }
}
