#!/usr/bin/env python3
"""Genera lib/fuente-agenda.js: la letra (DejaVu Sans, ya dibujada) con la que /api/agenda-img pinta la agenda sin dependencias.

Uso:  python3 scripts/fuente-agenda.py   (necesita Pillow y las fuentes DejaVu del sistema)
DejaVu Sans es libre (licencia Bitstream Vera / dominio público para los cambios de DejaVu): se puede incrustar y redistribuir.
Cada letra se guarda como mapa de transparencia de 4 bits (16 niveles); todo el bloque va comprimido con zlib en base64.
"""
import base64, json, os, zlib
from PIL import ImageFont

DIR = '/usr/share/fonts/truetype/dejavu/'
FUENTES = {'r26': ('DejaVuSans.ttf', 26), 'b26': ('DejaVuSans-Bold.ttf', 26), 'b40': ('DejaVuSans-Bold.ttf', 40)}
LETRAS = ''.join(chr(c) for c in range(32, 127)) + 'áéíóúüñçàèìòùïÁÉÍÓÚÜÑÇÀÈÌÒÙÏ·¿¡ºª€–—…•«»→✔’“”°'

salida = {}
for clave, (archivo, tam) in FUENTES.items():
    f = ImageFont.truetype(os.path.join(DIR, archivo), tam)
    asc, desc = f.getmetrics()
    datos, glifos = bytearray(), {}
    for ch in LETRAS:
        caja = f.getbbox(ch)
        mascara = f.getmask(ch, mode='L')
        w, h = mascara.size
        px = bytes(mascara) if w and h else b''
        nib = [min(15, (v + 8) // 17) for v in px]
        if len(nib) % 2:
            nib.append(0)
        glifos[ch] = [w, h, caja[0] if w else 0, caja[1] if h else 0, round(f.getlength(ch)), len(datos)]
        datos += bytes((nib[i] << 4) | nib[i + 1] for i in range(0, len(nib), 2))
    salida[clave] = {'alto': asc + desc, 'asc': asc, 'g': glifos, 'd': base64.b64encode(zlib.compress(bytes(datos), 9)).decode()}

destino = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'lib', 'fuente-agenda.js')
with open(destino, 'w', encoding='utf-8') as fh:
    fh.write('// GENERADO por scripts/fuente-agenda.py — no editar a mano. Letra DejaVu Sans (licencia libre Bitstream Vera/DejaVu) ya dibujada:\n')
    fh.write('// tres cuerpos (r26 normal, b26 negrita, b40 título); cada letra = [ancho, alto, x, y, avance, posición] sobre un mapa de 4 bits.\n')
    fh.write('export const FUENTE = ' + json.dumps(salida, ensure_ascii=False, separators=(',', ':')) + ';\n')
print('lib/fuente-agenda.js', os.path.getsize(destino), 'bytes ·', len(LETRAS), 'letras')
