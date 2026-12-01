"""Libro de precios de la construcción (COAATMCA, Mallorca · formato de precios descompuestos) → JSON + XLSX
para importarlo en la plataforma R4 (Presupuestos → Importar → Libro de la construcción).

Saca SOLO capítulos, subcapítulos y partidas (código, unidad, descripción, precio y su descompuesto),
sin publicidad ni notas generales. Cada partida lleva el precio separado en mano de obra, materiales,
maquinaria y medios auxiliares (suman el precio) y las horas de mano de obra por unidad.

Uso:  python3 scripts/libro-pdf.py libro.pdf salida_sin_extension [--anio 2026] [--edicion "nº 48 · julio 2026"]
Requiere: pdftotext (poppler) y openpyxl.  NUNCA subir el libro ni su extracción al repo (es una publicación del colegio).
"""
import json, os, re, subprocess, sys, unicodedata
from collections import Counter

UNIDADES = ['m²', 'm³', 'm2', 'm3', 'M2', 'M3', 'ml', 'ML', 'Ml', 'ud', 'Ud', 'UD', 'u', 'U', 'kg', 'Kg', 'KG', 't', 'h', 'm', 'M', 'l', 'pa', 'PA', 'mes', 'día', 'dia', 'km', 'cm', 'mm']
DINERO = r'-?\d{1,3}(?:\.\d{3})*,\d{2}'
RE_COMP = re.compile(r'^\s{3,16}(\S+)\s+(\d+(?:\.\d{3})*,\d{3,4})\s+(\S+)\s+(.*?)\s{2,}(' + DINERO + r')\s+(' + DINERO + r')\s*$')
RE_COMP_SIN_DESC = re.compile(r'^\s{3,16}(\S+)\s+(\d+(?:\.\d{3})*,\d{3,4})\s+(\S+)\s+(' + DINERO + r')\s+(' + DINERO + r')\s*$')
num = lambda s: float(s.replace('.', '').replace(',', '.'))
norm = lambda s: re.sub(r'\s+', ' ', unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()).strip(' .')

def texto(pdf):
    if pdf.endswith('.txt'): return open(pdf, encoding='utf-8').read().split('\n')    # pruebas: texto ya maquetado
    return subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True).stdout.split('\n')
UD = {'m2': 'm²', 'm3': 'm³', 'M2': 'm²', 'M3': 'm³', 'u': 'ud', 'U': 'ud', 'Ud': 'ud', 'UD': 'ud', 'Kg': 'kg', 'KG': 'kg', 'PA': 'pa', 'ML': 'ml', 'Ml': 'ml', 'M': 'm'}

def indice(lineas):
    """Índice final del libro: «• CAPÍTULO ....  pág» y «•• Subcapítulo .... pág»."""
    caps, ini = [], None
    for i, l in enumerate(lineas):
        if re.match(r'^\s*•\s+[A-ZÁÉÍÓÚÑ].*\.{5,}', l) and ini is None and i > len(lineas) * 0.8: ini = i
    for l in lineas[ini:]:
        m = re.match(r'^\s*(••?)\s+(.+?)\s*\.{3,}', l)
        if not m: continue
        t = m.group(2).strip()
        if m.group(1) == '•': caps.append({'titulo': t, 'subcapitulos': []})
        elif caps: caps[-1]['subcapitulos'].append(t)
    return caps, ini

def clasifica(c):
    cod, ud, d = c['codigo'].lower(), c['ud'].lower(), norm(c['descripcion'])
    if cod.startswith('%') or ud == '%': return 'aux'
    maquina = r'maquina|camion|grua|compresor|martillo|retro|excavadora|pala cargadora|dumper|bomba|equipo de|plataforma|vibrador|hormigonera|rodillo|motoniveladora|cortadora|lijadora|sierra|pulidora|fresadora|taladr|grupo electrogeno|andamio motor|carretilla elevadora|hidrolimpiadora|airless|desbrozadora'
    if cod.startswith('mq') or ((ud in ('h', 'dia', 'día', 'mes', 'jornada') or re.match(r'(dia|hora|jornada|mes)s? de ', d)) and re.search(maquina, d)): return 'maq'
    if (cod.startswith('mo') and ud == 'h') or (ud == 'h' and re.search(r'oficial|ayudante|peon|encargado|capataz|operari|montador|especialista|instalador|jardiner|cuadrilla|mano de obra', d)): return 'mo'
    return 'mat'

def separa_codigo_unidad(tok, sig):
    if sig in UNIDADES: return tok, sig, 2
    for u in sorted(UNIDADES, key=len, reverse=True):
        if tok.endswith(u) and len(tok) > len(u) + 2 and re.search(r'\d', tok[:-len(u)]): return tok[:-len(u)], u, 1
    return tok, '', 1

def extrae(pdf, anio=None, edicion=''):
    L = texto(pdf)
    caps, fin = indice(L)
    nombres_cap = {norm(c['titulo']): k for k, c in enumerate(caps)}
    partidas, avisos = [], []
    cap_i, sub = None, ''
    p = None
    def cerrar():
        nonlocal p
        if not p: return
        tot = {'mo': 0.0, 'mat': 0.0, 'maq': 0.0, 'aux': 0.0}; horas = 0.0
        for c in p['descompuesto']:
            k = clasifica(c); c['tipo'] = k; tot[k] += c['importe']
            if k == 'mo' and c['ud'].lower() == 'h': horas += c['rend']
        if p['descompuesto']: p.update({'mano_obra': round(tot['mo'], 2), 'materiales': round(tot['mat'], 2), 'maquinaria': round(tot['maq'], 2), 'medios_aux': round(tot['aux'], 2), 'horas_mo': round(horas, 4)})
        else: p.update({'mano_obra': None, 'materiales': None, 'maquinaria': None, 'medios_aux': None, 'horas_mo': None})
        suma = round(sum(tot.values()), 2)
        p['cuadra'] = abs(suma - p['precio']) <= max(0.06, 0.002 * p['precio']) if p['descompuesto'] else None
        p['texto'] = re.sub(r'\s+', ' ', ' '.join(p.pop('_t'))).strip(); p.pop('_col', None)
        partidas.append(p); p = None
    inicio = next(i for i, l in enumerate(L) if re.match(r'^\s*•\s+[A-ZÁÉÍÓÚÑ][^•]*•\s*$', l))
    for l in L[inicio:fin]:
        if not l.strip(): continue
        s = l.strip()
        m = re.match(r'^•\s+(.+?)\s+•$', s)
        if m:                                             # portada de capítulo
            cerrar(); k = nombres_cap.get(norm(m.group(1)))
            if k is None: avisos.append('capítulo fuera del índice: ' + m.group(1)); continue
            cap_i, sub = k, (caps[k]['subcapitulos'] or [''])[0]; continue
        if re.match(r'^Página\s+\d+$', s): continue
        if cap_i is not None:                             # subcapítulo: línea de cabecera con su nombre (sola o tras el capítulo)
            subs = caps[cap_i]['subcapitulos']; trozos = [t for t in re.split(r'\s{2,}', s) if t]
            cand = [t for t in trozos if norm(t) in {norm(x) for x in subs}]
            if len(l) - len(l.lstrip()) <= 6 and cand and (len(trozos) <= 2) and not RE_COMP.match(l):
                if norm(trozos[0]) in nombres_cap or len(trozos) == 1:
                    nuevo = next(x for x in subs if norm(x) == norm(cand[-1]))
                    if nuevo != sub: cerrar(); sub = nuevo      # la cabecera de página repite el subcapítulo: no corta la partida
                    continue
            es_cap = lambda t: norm(t) in nombres_cap or (t.endswith('…') and len(norm(t)) >= 6 and any(n.startswith(norm(t.rstrip('…'))) for n in nombres_cap))
            if len(l) - len(l.lstrip()) <= 6 and cand and len(trozos) == 2 and es_cap(trozos[0]):
                nuevo = next(x for x in subs if norm(x) == norm(cand[-1]))
                if nuevo != sub: cerrar(); sub = nuevo
                continue
            if len(trozos) <= 2 and es_cap(trozos[0]) and not re.search(DINERO + r'$', s): continue   # cabecera de página
        if not l.startswith(' '):                         # posible partida (columna 0)
            mm = re.search(r'\s(' + DINERO + r')\s*$', l)     # el precio puede quedar pegado al texto (un solo espacio)
            toks = l.split()
            if mm and len(toks) >= 3 and re.search(r'\d', toks[0]) and cap_i is not None:
                codigo, ud, n = separa_codigo_unidad(toks[0], toks[1])
                desc = l[:mm.start()].split(None, n)[n] if len(l[:mm.start()].split(None, n)) > n else ''
                cerrar()
                p = {'codigo': codigo.replace('…', ''), 'unidad': UD.get(ud, ud) or 'ud', 'precio': num(mm.group(1)), 'capitulo': caps[cap_i]['titulo'], 'subcapitulo': sub,
                     '_t': [desc.strip()], 'descompuesto': [], '_col': len(l) - len(l.lstrip()) + (l.lstrip().find(desc.strip()) if desc.strip() else 16)}
                continue
            continue                                      # texto en columna 0 que no es partida (publicidad, notas): fuera
        if not p: continue
        mc = RE_COMP.match(l) or RE_COMP_SIN_DESC.match(l)
        if mc:
            g = mc.groups()
            d = g[3] if len(g) == 6 else ''
            pu, imp = (g[4], g[5]) if len(g) == 6 else (g[3], g[4])
            p['descompuesto'].append({'codigo': g[0], 'rend': num(g[1]), 'ud': g[2], 'descripcion': d.strip(), 'precio': num(pu), 'importe': num(imp)})
            continue
        # texto de la partida: solo líneas alineadas con su descripción (la publicidad y las cabeceras van en otras columnas);
        # las líneas del descompuesto no continúan en otra línea en este libro, así que nada se pega a los componentes
        if not p['descompuesto'] and abs((len(l) - len(l.lstrip())) - p['_col']) <= 3: p['_t'].append(s)
    cerrar()
    # códigos repetidos: el segundo y siguientes llevan sufijo (·2, ·3…) para no pisarse en la base
    cnt = Counter(); 
    for x in partidas:
        cnt[x['codigo']] += 1
        if cnt[x['codigo']] > 1: avisos.append(f"código repetido {x['codigo']} → {x['codigo']}·{cnt[x['codigo']]}"); x['codigo'] = f"{x['codigo']}·{cnt[x['codigo']]}"
    for x in partidas:    # título: hasta el primer «;» (60–250 car.) o la última coma antes de 230; el texto completo va aparte
        t = x['texto']; pc = t.find(';')
        if 60 <= pc <= 250: x['descripcion'] = t[:pc]
        elif len(t) <= 250: x['descripcion'] = t
        else:
            c = t.rfind(',', 80, 230)
            x['descripcion'] = t[:c] if c > 0 else t[:230].rsplit(' ', 1)[0] + '…'
        x['descripcion'] = x['descripcion'].strip(' ,;:')
    return {'fuente': 'COAATMCA · Precios de la construcción' + (' ' + edicion if edicion else ''), 'anio': anio, 'capitulos': caps, 'partidas': partidas, 'avisos': avisos}

def xlsx(datos, ruta):
    import openpyxl
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Libro'
    ws.append([datos['fuente']]); ws.append([])
    ws.append(['Código', 'Capítulo', 'Subcapítulo', 'Ud', 'Descripción', 'Precio', 'Mano de obra', 'Materiales', 'Maquinaria', 'Medios auxiliares', 'Horas MO', 'Texto', 'Descompuesto'])
    for x in datos['partidas']:
        ws.append([x['codigo'], x['capitulo'], x['subcapitulo'], x['unidad'], x['descripcion'], x['precio'], x['mano_obra'], x['materiales'], x['maquinaria'], x['medios_aux'], x['horas_mo'], x['texto'],
                   json.dumps([[c['codigo'], c['rend'], c['ud'], c['descripcion'], c['precio'], c['importe'], c['tipo']] for c in x['descompuesto']], ensure_ascii=False)])
    wb.save(ruta)

if __name__ == '__main__':
    args = sys.argv[1:]
    anio = int(args[args.index('--anio') + 1]) if '--anio' in args else None
    edicion = args[args.index('--edicion') + 1] if '--edicion' in args else ''
    repo = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    if os.path.realpath(os.path.abspath(args[1])).startswith(repo + os.sep):
        sys.exit('La salida no puede ir dentro del repo (es público y el libro es del COAATMCA): usa /tmp/libro u otra carpeta.')
    d = extrae(args[0], anio, edicion)
    json.dump(d, open(args[1] + '.json', 'w'), ensure_ascii=False)
    xlsx(d, args[1] + '.xlsx')
    ps = d['partidas']
    print(f"{len(d['capitulos'])} capítulos · {sum(len(c['subcapitulos']) for c in d['capitulos'])} subcapítulos · {len(ps)} partidas · "
          f"cuadran {sum(1 for x in ps if x['cuadra'])} · sin descompuesto {sum(1 for x in ps if x['cuadra'] is None)} · no cuadran {sum(1 for x in ps if x['cuadra'] is False)} · avisos {len(d['avisos'])}")
