"""Genera archivos de ejemplo (FICTICIOS) con el mismo formato que usa R4 para las mediciones del arquitecto.
   tests/fixtures/mediciones_ejemplo.xls  (BIFF8, como el Excel de R4)
   tests/fixtures/mediciones_ejemplo.xlsx
   tests/fixtures/libro_ejemplo.xlsx      (libro de precios: código, descripción, ud, precio)
   tests/fixtures/ejemplo.bc3             (FIEBDC-3 en juego de caracteres 850)
Uso: python3 scripts/fixtures-presupuestos.py   (requiere xlwt y openpyxl)"""
import os, xlwt, openpyxl
D = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures')
CAB = ['Cod', 'Ud', 'CONCEPTO', 'Uds', 'Long', 'Anchura', 'Alto', 'Med Parcial', 'Med Total', 'Precio Unit', 'Precio Total']
# filas: lista de listas desde la columna C (índice 2), como el Excel de R4
F = []
def fila(*v): F.append(list(v))
fila(None, None, 'MEDICIONES PARA REPARACIÓN DE FORJADO')
fila(None, None, 'COMUNIDAD DE PROPIETARIOS EDIFICIO EJEMPLO')
fila()
fila(*CAB)
fila()
fila(None, None, 'CAPITULO 1')
fila(None, None, 'REPARACIÓN DE FORJADO DE GARAJE')
fila()
fila(None, None, 'El forjado presenta corrosión de armaduras en viguetas y vigas planas.')
fila(None, None, 'Se repararán las zonas dañadas y se reforzarán las viguetas que lo necesiten.')
fila()
fila(None, None, '1.1.- ACTUACIÓN EN VIGUETAS')
fila()
fila('1.1.1', 'Ml', 'REPARACIÓN DE VIGUETAS')
fila(None, None, 'Saneado del hormigón, pasivado de armaduras y reconstrucción con mortero R4.')
fila(None, None, 'Incluye protección final con pintura anticarbonatación.')
fila(None, None, '1ª crujía', 2, 3.5, None, None, 7)
fila(None, None, None, 1, 4.2, None, None, 4.2)
fila(None, None, '2ª crujía', 3, 3.0, None, None, 9)
fila(None, None, 'Previsión de incremento al sanear: 10%', 0.1, 20.2, None, None, 2.02, 22.22, 85, 1888.7)
fila()
fila('1.1.2', 'Ml', 'REFUERZO DE VIGUETAS CON MECANOVIGA')
fila(None, None, 'Porcentaje de viguetas que necesitan refuerzo: 30%', 0.3, 22.22, None, None, 6.666, 6.666, 120, 799.92)
fila()
fila('1.1.3', 'M²', 'PINTURA DE TECHO')
fila(None, None, None, 1, 12.5, 8, None, 100, 100, 9.5, 950)
fila()
fila(None, None, 'RESUMEN DE PRESUPUESTO')
fila('1.1.1', None, 'REPARACIÓN DE VIGUETAS', None, None, None, None, None, None, None, 1888.7)
fila('1.1.2', None, 'REFUERZO DE VIGUETAS CON MECANOVIGA', None, None, None, None, None, None, None, 799.92)
fila()
fila(None, None, 'FALTA:')
fila(None, None, '.- Residuos')
fila(None, None, '.- Andamios')
fila()
fila(*CAB)
fila(None, None, 'CAPITULO 2')
fila(None, None, 'MEDIOS AUXILIARES Y REDUCCIONES')
fila()
fila('2.1', 'mes', 'ALQUILER DE PUNTALES', 2, None, None, None, None, 2, 150, 300)
fila()
fila('2.2', 'Ud', 'REDUCCIÓN EN ALIVIADERO')
fila(None, None, None, -1, None, None, None, None, None, 30)
fila()
fila(None, None, 'RESUMEN DE CAPÍTULOS')
fila('CAP.', 1, 'REPARACIÓN DE FORJADO DE GARAJE', None, None, None, None, None, None, None, 3638.62)
fila('CAP.', 2, 'MEDIOS AUXILIARES Y REDUCCIONES', None, None, None, None, None, None, None, 270)

wb = xlwt.Workbook(encoding='utf-8'); ws = wb.add_sheet('Hoja1')
for r, f in enumerate(F, start=1):
    for c, v in enumerate(f):
        if v is not None: ws.write(r, c + 2, v)
wb.save(os.path.join(D, 'mediciones_ejemplo.xls'))
wx = openpyxl.Workbook(); sx = wx.active; sx.title = 'Hoja1'
for r, f in enumerate(F, start=2):
    for c, v in enumerate(f):
        if v is not None: sx.cell(row=r, column=c + 3, value=v)
wx.save(os.path.join(D, 'mediciones_ejemplo.xlsx'))

import json
lb = openpyxl.Workbook(); sl = lb.active
sl.append(['LIBRO DE PRECIOS DE EJEMPLO 2027'])
sl.append([])
sl.append(['Código', 'Capítulo', 'Subcapítulo', 'Ud', 'Descripción', 'Precio', 'Mano de obra', 'Materiales', 'Maquinaria', 'Medios auxiliares', 'Horas MO', 'Texto', 'Descompuesto'])
sl.append(['EHR010', 'REHABILITACIÓN Y REPARACIÓN', 'Estructuras de hormigón', 'm²', 'Reparación superficial de hormigón armado', 64.35, 40.2, 20, 0, 4.15, 1.3,
           'Saneado, pasivado y mortero de reparación.', json.dumps([['MO-OF1', 0.8, 'h', 'Oficial 1ª (ejemplo)', 30, 24, 'mo'], ['MO-PEON', 0.5, 'h', 'Peón (ejemplo)', 32.4, 16.2, 'mo'], ['MT-MORT', 10, 'kg', 'Mortero (ejemplo)', 2, 20, 'mat'], ['%', 7, '%', 'Medios auxiliares', 59.29, 4.15, 'aux']], ensure_ascii=False)])
sl.append(['EAV020', 'REHABILITACIÓN Y REPARACIÓN', 'Refuerzos', 'm', 'Refuerzo de vigueta con perfil metálico', 98.1, 30, 68.1, 0, 0, 1, '', ''])
sl.append(['AND010', 'SEGURIDAD Y SALUD', 'Medios auxiliares', 'm²', 'Andamio tubular homologado (mes)', 7.2, None, None, None, None, None, '', ''])
sl.append(['', '', '', 'ud', 'Fila sin código: se ignora', 1, None, None, None, None, None, '', ''])
lb.save(os.path.join(D, 'libro_ejemplo.xlsx'))

# Texto maquetado (como «pdftotext -layout») de un libro de precios descompuestos FICTICIO: prueba de scripts/libro-pdf.py
LIB = '''                        Libro de precios de ejemplo (ficticio)

               • REPARACIONES •
REPARACIONES                      Hormigón
EJR010   m²      Reparación de hormigón armado de ejemplo, con saneado de la zona dañada y pasivado de                         51,36
                 armaduras; con mortero de reparación de ejemplo.
         mo-of1          0,800 h   Oficial 1ª de ejemplo                                                                         30,00       24,00
         mt-mort         10,000 kg  Mortero de reparación de ejemplo                                                               2,00       20,00
         mq-mart         0,500 h   Martillo de ejemplo                                                                            8,00        4,00
         %               7,000 %   Medios auxiliares                                                                             48,00        3,36
EJR020b m²       Reparación de canto de forjado de ejemplo con el precio pegado al texto de la descripción GL 1.234,50
                 segunda línea del texto de la partida de ejemplo.
         mt-piez         1,000 u   Pieza especial de ejemplo                                                                   1.200,00    1.200,00
         mo-of1          0,500 h   Oficial 1ª de ejemplo                                                                         30,00       15,00
 REPARACIONES                                                                                                                         Hormigón
                                                                                                                              Página 2
         %               1,600 %   Medios auxiliares                                                                          1.215,00       19,50

 Refuerzos
EJF010   m       Refuerzo de vigueta de ejemplo                                                                                          40,00
         mo-cerr         1,000 h   Oficial cerrajero de ejemplo                                                                  40,00       40,00
EJF020   u       Partida alzada de ejemplo sin descompuesto                                                                             100,00

PUBLICIDAD DE EJEMPLO QUE NO ES UNA PARTIDA 12,50

         • REPARACIONES .......................................................................   1
          •• Hormigón .........................................................................   1
          •• Refuerzos ........................................................................   2
'''
open(os.path.join(D, 'libro_layout_ejemplo.txt'), 'w', encoding='utf-8').write('\n' * 40 + LIB)

bc3 = """~V|FICTICIO|FIEBDC-3/2016|Ejemplo|ESTRUCTURAS|850|Presupuesto de ejemplo|2|||
~C|OBRA##||REPARACIÓN DE PILARES · EDIFICIO EJEMPLO|0|011126|0|
~C|01#||DEMOLICIONES Y SANEADOS|0|011126|0|
~C|02#||REPARACIÓN ESTRUCTURAL|0|011126|0|
~C|02.01#||PILARES|0|011126|0|
~C|D01|m²|Picado de revestimiento en pilares|12.5|011126|0|
~C|E01|ud|Encamisado de pilar con angulares|1450|011126|0|
~C|E02|m²|Reparación de hormigón (saneado y mortero)|85|011126|0|
~C|MO01|h|Oficial 1ª|25|011126|1|
~C|MT01|kg|Mortero de reparación|1.2|011126|3|
~C|%MA|%|Medios auxiliares|0|011126|0|
~T|E01|Encamisado metálico de pilar de hormigón armado con angulares y presillas, incluso imprimación.|
~D|OBRA##|01#\\1\\1\\02#\\1\\1\\|
~D|02#|02.01#\\1\\1\\E02\\1\\20\\|
~D|02.01#|E01\\1\\4\\|
~D|01#|D01\\1\\42\\|
~D|E02|MO01\\1\\0.8\\MT01\\1\\12\\%MA\\1\\5\\|
~M|01#\\D01|1\\1\\|42|\\Pilares planta sótano\\4\\3\\1\\3\\\\Pilares planta baja\\4\\1.5\\1\\\\|
~M|02.01#\\E01|2\\1\\1\\|4|\\Pilares P1 a P4\\4\\\\\\\\|
"""
with open(os.path.join(D, 'ejemplo.bc3'), 'wb') as f: f.write(bc3.replace('\n', '\r\n').encode('cp850'))
print('ok', len(F), 'filas')

# Libro de precios en PDF con la maquetación del COAATMCA (ficticio): portada, capítulo, publicidad entre páginas,
# partidas con precio descompuesto, salto de página dentro del descompuesto, código numérico e índice final.
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
pdf = canvas.Canvas(os.path.join(D, 'libro_ejemplo.pdf'), pagesize=A4)
def pagina(n=None, pie=('REPARACIONES', 'Hormigón')):
    if n is not None:
        pdf.setFont('Helvetica', 8); pdf.drawString(507, 789, f'Página {n}')
        pdf.drawString(65, 47, pie[0]); pdf.drawRightString(545, 47, pie[1])
def partida(y, cod, ud, texto, precio):
    pdf.setFont('Helvetica', 8); pdf.drawString(60, y, cod); pdf.drawString(96, y, ud)
    for i, t in enumerate(texto): pdf.drawString(114, y - 12 * i, t)
    pdf.setFont('Helvetica', 10); pdf.drawRightString(546, y, precio)
    return y - 12 * len(texto)
def comp(y, cod, rend, ud, desc, pu, imp):
    pdf.setFont('Helvetica', 7); pdf.drawString(94, y, cod); pdf.drawString(142, y, rend)
    if ud: pdf.drawString(162, y, ud)
    pdf.drawString(171, y, desc); pdf.drawRightString(511, y, pu); pdf.drawRightString(551, y, imp)
    return y - 11
pdf.setFont('Helvetica', 40); pdf.drawString(156, 472, 'Precios de'); pdf.drawString(156, 426, 'la construcción')
pdf.setFont('Helvetica', 22); pdf.drawString(156, 397, 'Mallorca, julio 2026'); pdf.showPage()
pagina(1); pdf.setFont('Helvetica', 16); pdf.drawString(230, 408, '• REPARACIONES •'); pdf.showPage()
pagina(2); pdf.setFont('Helvetica', 12); pdf.drawString(65, 765, 'Hormigón')
y = partida(750, 'EJR010', 'm²', ['Reparación de hormigón armado en viga (ejemplo), con saneado, pasivado de armaduras y mortero de reparación', 'estructural; incluso limpieza.'], '51,36')
y = comp(y, 'mo001', '0,500', 'h', 'Oficial 1ª construcción', '30,00', '15,00')
y = comp(y, 'mo022', '0,300', 'h', 'Peón ordinario', '30,00', '9,00')
y = comp(y, 'mt09rep010', '2,000', 'kg', 'Mortero de reparación estructural (ejemplo)', '10,00', '20,00')
y = comp(y, 'mq05mai030', '0,500', 'h', 'Martillo neumático.', '8,00', '4,00')
y = comp(y, '%', '7,000', '%', 'Medios auxiliares', '48,00', '3,36') - 4
y = partida(y, 'EJR020b', 'u', ['Kit de refuerzo de pilar (ejemplo), totalmente colocado.'], '1.234,50')
y = comp(y, 'mt07ref010', '1,000', 'u', 'Kit de refuerzo de pilar (ejemplo)', '1.150,00', '1.150,00')
y = comp(y, 'mo001', '1,000', 'h', 'Oficial 1ª construcción', '30,00', '30,00')
pdf.showPage()
pdf.setFont('Helvetica', 20); pdf.drawString(29, 410, 'PUBLICIDAD · Empresa de ejemplo'); pdf.setFont('Helvetica', 8); pdf.drawString(60, 300, 'ZZZ999'); pdf.drawString(96, 300, 'm')
pdf.setFont('Helvetica', 10); pdf.drawRightString(546, 300, '9,99'); pdf.showPage()
pagina(3, ('REPARACIONES', 'Refuerzos'))
y = comp(767, '%', '4,619', '%', 'Medios auxiliares', '1.180,00', '54,50')
pdf.setFont('Helvetica', 12); pdf.drawString(65, y - 8, 'Refuerzos'); y -= 22
y = partida(y, 'EJF010', 'm', ['Refuerzo de vigueta con perfil metálico (ejemplo).'], '42,00')
y = comp(y, 'mo001', '0,800', 'h', 'Oficial 1ª construcción', '30,00', '24,00')
y = comp(y, 'B1702.0010', '2,000', 'ML', 'tubo de acero galvanizado (ejemplo)', '6,18', '12,36')
y = comp(y, 'B1904.0130', '0,500', 'h', 'Compresor portátil (ejemplo)', '4,00', '2,00')
y = comp(y, '%0200', '9,489', '%', 'Medios auxiliares', '38,36', '3,64') - 4
y = partida(y, '0101', 'm2', ['Limpieza de zona de trabajo (ejemplo).'], '10,00')
y = comp(y, 'mo022', '0,400', 'h', 'Peón ordinario', '25,00', '10,00')
pdf.showPage()
pagina(4, ('ÍNDICE', '')); pdf.setFont('Helvetica', 9); pdf.drawString(60, 700, '• REPARACIONES ............................ 1'); pdf.drawString(60, 688, '•• Hormigón .............................. 2')
pdf.showPage(); pdf.save()
print('ok libro_ejemplo.pdf')

# Mediciones en PDF de un arquitecto (ficticias), con dos maquetaciones habituales:
# · «Presto»: Código · Ud · Resumen · Uds · Longitud · Anchura · Altura · Parciales · Cantidad · Precio · Importe; membrete y pie repetidos,
#   CAPÍTULO / SUBCAPÍTULO, texto largo, salto de página dentro de las mediciones («Suma y sigue») y TOTAL CAPÍTULO
# · «Arquímedes»: Presupuesto parcial nº · Nº Ud Descripción Medición Precio Importe, con la sub-cabecera Uds. Largo Ancho Alto Parcial
#   Subtotal y la línea «Total m² ......:» con cantidad, precio e importe
pdf = canvas.Canvas(os.path.join(D, 'mediciones_presto_ejemplo.pdf'), pagesize=A4)
X = dict(cod=28, ud=78, res=100, n=320, l=360, a=400, h=440, p=480, c=520, pu=553, imp=585)
def membrete(n, tot):
    pdf.setFont('Helvetica-Bold', 9); pdf.drawString(28, 812, 'MEDICIONES Y PRESUPUESTO'); pdf.drawRightString(580, 812, f'Página {n} de {tot}')
    pdf.setFont('Helvetica', 8); pdf.drawString(28, 800, 'REHABILITACIÓN DE FACHADA · EDIFICIO DE EJEMPLO (ficticio)')
    pdf.setFont('Helvetica-Bold', 7); y = 782
    pdf.drawString(X['cod'], y, 'Código'); pdf.drawString(X['ud'], y, 'Ud'); pdf.drawString(X['res'], y, 'Resumen')
    for k, t in (('n', 'Uds.'), ('l', 'Longitud'), ('a', 'Anchura'), ('h', 'Altura'), ('p', 'Parciales'), ('c', 'Cantidad')): pdf.drawRightString(X[k], y, t)
    pdf.drawRightString(X['pu'], y, 'Precio'); pdf.drawRightString(X['imp'], y, 'Importe')
    pdf.setFont('Helvetica', 7); pdf.drawString(28, 30, 'Arquitecto de ejemplo · Proyecto básico y de ejecución')
def pt(y, cod, ud, res): pdf.setFont('Helvetica-Bold', 7.5); pdf.drawString(X['cod'], y, cod); pdf.drawString(X['ud'], y, ud); pdf.drawString(X['res'], y, res); return y - 10
def tx(y, t): pdf.setFont('Helvetica', 7); pdf.drawString(X['res'], y, t); return y - 9
def md(y, t, n='', l='', a='', h='', p=''):
    pdf.setFont('Helvetica', 7); pdf.drawString(X['res'] + 6, y, t)
    for k, v in (('n', n), ('l', l), ('a', a), ('h', h), ('p', p)):
        if v: pdf.drawRightString(X[k], y, v)
    return y - 9
def tt(y, c, pu, imp): pdf.setFont('Helvetica-Bold', 7); pdf.drawRightString(X['c'], y, c); pdf.drawRightString(X['pu'], y, pu); pdf.drawRightString(X['imp'], y, imp); return y - 14
membrete(1, 3); y = 760
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(28, y, 'CAPÍTULO 01 ANDAMIOS Y MEDIOS AUXILIARES'); y -= 14
y = pt(y, '01.01', 'm²', 'ANDAMIO TUBULAR EN FACHADA')
y = tx(y, 'Montaje, alquiler durante 60 días y desmontaje de andamio tubular homologado, con redes y plataformas;')
y = tx(y, 'incluso proyecto de montaje y certificado.')
y = md(y, 'Fachada principal', '1', '18,50', '', '14,20', '262,70')
y = md(y, 'Fachada patio', '1', '12,00', '', '11,80', '141,60')
y = tt(y, '404,30', '14,85', '6.003,86')
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(28, y, 'TOTAL CAPÍTULO 01 ANDAMIOS Y MEDIOS AUXILIARES'); pdf.drawRightString(X['imp'], y, '6.003,86'); y -= 18
pdf.drawString(28, y, 'CAPÍTULO 02 REPARACIÓN DE FACHADA'); y -= 14
pdf.drawString(28, y, 'SUBCAPÍTULO 02.01 FRENTES DE FORJADO'); y -= 14
y = pt(y, 'E02FF010', 'm', 'REPARACIÓN DE FRENTE DE FORJADO')
y = tx(y, 'Saneado de frente de forjado, pasivado de armaduras y reconstrucción con mortero R4.')
for i in range(1, 9): y = md(y, f'Planta {i}', '2', '9,75', '', '', '19,50')
pdf.setFont('Helvetica', 7); pdf.drawString(X['res'] + 6, y, 'Suma y sigue'); pdf.drawRightString(X['p'], y, '156,00')
pdf.showPage(); membrete(2, 3); y = 760
pdf.setFont('Helvetica', 7); pdf.drawString(X['res'] + 6, y, 'Suma anterior'); pdf.drawRightString(X['p'], y, '156,00'); y -= 9
y = md(y, 'Ático', '1', '9,75', '', '', '9,75')
y = md(y, 'Esquinas (10 % de lo anterior)', '0,10', '', '', '', '16,58')
y = tt(y, '182,33', '96,40', '17.576,61')
y = pt(y, 'E02FF020', 'ud', 'CATA DE INSPECCIÓN')
y = md(y, 'Según plano E-03')
y = md(y, '', '6', '', '', '', '6,00')
y = tt(y, '6,00', '120,00', '720,00')
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(28, y, 'TOTAL SUBCAPÍTULO 02.01 FRENTES DE FORJADO'); pdf.drawRightString(X['imp'], y, '18.296,61'); y -= 18
pdf.drawString(28, y, 'SUBCAPÍTULO 02.02 BALCONES'); y -= 14
y = pt(y, 'E02BA010', 'ud', 'REPARACIÓN DE VUELO DE BALCÓN')
y = md(y, 'Balcones fachada principal', '12', '', '', '', '12,00')
y = tt(y, '12,00', '385,00', '4.620,00')
pdf.showPage(); membrete(3, 3); y = 760
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(28, y, 'TOTAL CAPÍTULO 02 REPARACIÓN DE FACHADA'); pdf.drawRightString(X['imp'], y, '22.916,61'); y -= 18
pdf.drawString(28, y, 'TOTAL'); pdf.drawRightString(X['imp'], y, '28.920,47')
pdf.showPage(); pdf.save()
print('ok mediciones_presto_ejemplo.pdf')

pdf = canvas.Canvas(os.path.join(D, 'mediciones_arquimedes_ejemplo.pdf'), pagesize=A4)
pdf.setFont('Helvetica-Bold', 10); pdf.drawString(40, 800, 'Presupuesto y mediciones'); pdf.setFont('Helvetica', 8); pdf.drawString(40, 788, 'Proyecto: Refuerzo de forjado en vivienda (ficticio)')
y = 760; pdf.setFont('Helvetica-Bold', 9); pdf.drawString(40, y, 'Presupuesto parcial nº 1 DEMOLICIONES'); y -= 16
pdf.setFont('Helvetica-Bold', 7); pdf.drawString(40, y, 'Nº'); pdf.drawString(65, y, 'Ud'); pdf.drawString(90, y, 'Descripción'); pdf.drawRightString(470, y, 'Medición'); pdf.drawRightString(510, y, 'Precio'); pdf.drawRightString(555, y, 'Importe'); y -= 14
def ap(y, n, ud, d): pdf.setFont('Helvetica-Bold', 7.5); pdf.drawString(40, y, n); pdf.drawString(65, y, ud); pdf.drawString(90, y, d); return y - 10
def asub(y):
    pdf.setFont('Helvetica', 7)
    for x, t in ((270, 'Uds.'), (305, 'Largo'), (340, 'Ancho'), (375, 'Alto'), (415, 'Parcial'), (455, 'Subtotal')): pdf.drawRightString(x, y, t)
    return y - 9
def am(y, t, n, l, a, h, p, s):
    pdf.setFont('Helvetica', 7); pdf.drawString(100, y, t)
    for x, v in ((270, n), (305, l), (340, a), (375, h), (415, p), (455, s)):
        if v: pdf.drawRightString(x, y, v)
    return y - 9
def at(y, ud, c, pu, imp): pdf.setFont('Helvetica-Bold', 7); pdf.drawRightString(440, y, f'Total {ud} ......:'); pdf.drawRightString(470, y, c); pdf.drawRightString(510, y, pu); pdf.drawRightString(555, y, imp); return y - 14
y = ap(y, '1.1', 'M²', 'Demolición de pavimento cerámico (ejemplo).'); y = asub(y)
y = am(y, 'Salón', '1', '5,20', '4,10', '', '21,32', ''); y = am(y, 'Cocina', '1', '3,00', '2,50', '', '7,50', '28,82')
y = at(y, 'm²', '28,82', '11,40', '328,55')
y = ap(y, '1.2', 'Ud', 'Apertura de cata en forjado (ejemplo).'); y = asub(y)
y = am(y, '', '3', '', '', '', '3,00', '3,00')
y = at(y, 'Ud', '3,00', '75,00', '225,00')
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(40, y, 'Total presupuesto parcial nº 1 DEMOLICIONES :'); pdf.drawRightString(555, y, '553,55')
pdf.showPage(); pdf.save()
print('ok mediciones_arquimedes_ejemplo.pdf')

# Mediciones en PDF «difíciles» (ficticias): 2 páginas con pie repetido, unidades raras (Tm, unid), códigos solo de letras (SyS, DEMA),
# capítulo sin la palabra CAPÍTULO, deducción con signo menos tipográfico, parcial que no sale de sus factores y línea de %.
pdf = canvas.Canvas(os.path.join(D, 'mediciones_variado_ejemplo.pdf'), pagesize=A4)
def cab2(n):
    pdf.setFont('Helvetica-Bold', 9); pdf.drawString(28, 812, 'MEDICIONES'); pdf.setFont('Helvetica', 8); pdf.drawString(28, 800, 'Obra: Reforma de cubierta (ficticia)')
    pdf.setFont('Helvetica-Bold', 7); y = 782
    pdf.drawString(X['cod'], y, 'Código'); pdf.drawString(X['ud'], y, 'Ud'); pdf.drawString(X['res'], y, 'Resumen')
    for k, t in (('n', 'Uds.'), ('l', 'Longitud'), ('a', 'Anchura'), ('h', 'Altura'), ('p', 'Parciales'), ('c', 'Cantidad')): pdf.drawRightString(X[k], y, t)
    pdf.drawRightString(X['pu'], y, 'Precio'); pdf.drawRightString(X['imp'], y, 'Importe')
    pdf.setFont('Helvetica', 7); pdf.drawString(28, 30, f'Estudio de arquitectura de ejemplo · hoja {n}')
cab2(1); y = 760
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(28, y, '01'); pdf.drawString(X['res'], y, 'DEMOLICIONES Y TRABAJOS PREVIOS'); y -= 14
y = pt(y, 'DEMA', 'Tm', 'RETIRADA DE ESCOMBROS A VERTEDERO')
y = md(y, 'Cubierta', '1', '0,825', '', '', '0,83')
y = tt(y, '0,83', '45,00', '37,35')
y = pt(y, 'SyS', 'unid', 'SEGURIDAD Y SALUD')
y = md(y, '', '1', '', '', '', '1,00')
y = tt(y, '1,00', '600,00', '600,00')
y = pt(y, '01.03', 'm²', 'LEVANTADO DE TEJA ÁRABE')
y = md(y, 'Faldón norte', '1', '12,00', '6,00', '', '72,00')
y = md(y, 'Lucernario a deducir', '−1', '1,50', '1,00', '', '−1,50')
y = md(y, 'Pilares P1-P12 (según plano)', '12', '', '', '', '1.234,56')
y = md(y, 'Remates 5 %', '0,05', '', '', '', '65,25')
y = tt(y, '1.370,31', '8,20', '11.236,54')
pdf.showPage(); cab2(2); y = 760
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(28, y, '02'); pdf.drawString(X['res'], y, 'CUBIERTA'); y -= 14
y = pt(y, '02.01', 'm²', 'IMPERMEABILIZACIÓN CON LÁMINA')
y = md(y, 'Faldones', '2', '12,00', '6,00', '', '144,00')
y = tt(y, '144,00', '32,10', '4.622,40')
pdf.showPage(); pdf.save()
print('ok mediciones_variado_ejemplo.pdf')

# Mediciones tipo Arquímedes de 3 páginas (ficticias): el capítulo («Presupuesto parcial nº 1 …») se repite arriba de cada página
# y una partida sigue en la página siguiente → no debe cortarse ni crear un capítulo «1» repetido
pdf = canvas.Canvas(os.path.join(D, 'mediciones_arquimedes_paginas_ejemplo.pdf'), pagesize=A4)
def amem(n, cap):
    pdf.setFont('Helvetica-Bold', 10); pdf.drawString(40, 800, 'Presupuesto y mediciones'); pdf.setFont('Helvetica', 8); pdf.drawString(40, 788, 'Proyecto: Refuerzo de forjado en edificio (ficticio)')
    pdf.setFont('Helvetica', 7); pdf.drawRightString(555, 30, f'Página {n} de 3')
    y = 760; pdf.setFont('Helvetica-Bold', 9); pdf.drawString(40, y, cap); y -= 16
    pdf.setFont('Helvetica-Bold', 7); pdf.drawString(40, y, 'Nº'); pdf.drawString(65, y, 'Ud'); pdf.drawString(90, y, 'Descripción'); pdf.drawRightString(470, y, 'Medición'); pdf.drawRightString(510, y, 'Precio'); pdf.drawRightString(555, y, 'Importe')
    return y - 14
y = amem(1, 'Presupuesto parcial nº 1 ESTRUCTURA')
y = ap(y, '1.1', 'M²', 'Refuerzo de vigueta con perfil metálico (ejemplo).'); y = asub(y)
for k in range(1, 11): y = am(y, f'Vigueta tramo {k}', '1', '78,00', '', '', '78,00', '')
pdf.showPage(); y = amem(2, 'Presupuesto parcial nº 1 ESTRUCTURA'); y = asub(y)
for k in range(11, 17): y = am(y, f'Vigueta tramo {k}', '1', '78,00', '', '', '78,00', '1.248,00' if k == 16 else '')
y = at(y, 'm²', '1.248,00', '6,20', '7.737,60')
y = ap(y, '1.2', 'Ud', 'Apertura de cata en forjado (ejemplo).'); y = asub(y)
y = am(y, '', '3', '', '', '', '3,00', '3,00')
y = at(y, 'Ud', '3,00', '75,00', '225,00')
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(40, y, 'Total presupuesto parcial nº 1 ESTRUCTURA :'); pdf.drawRightString(555, y, '7.962,60')
pdf.showPage(); y = amem(3, 'Presupuesto parcial nº 2 CUBIERTA')
y = ap(y, '2.1', 'M²', 'Impermeabilización de cubierta (ejemplo).'); y = asub(y)
y = am(y, 'Cubierta', '1', '100,00', '', '', '100,00', '100,00')
y = at(y, 'm²', '100,00', '57,23', '5.723,00')
pdf.setFont('Helvetica-Bold', 8); pdf.drawString(40, y, 'Total presupuesto parcial nº 2 CUBIERTA :'); pdf.drawRightString(555, y, '5.723,00')
pdf.showPage(); pdf.save()
print('ok mediciones_arquimedes_paginas_ejemplo.pdf')

# Mediciones tipo TCQ (ficticias): columnas NUM · CÓDIGO · UD · DESCRIPCIÓN… → el número de orden no es el código
pdf = canvas.Canvas(os.path.join(D, 'mediciones_tcq_ejemplo.pdf'), pagesize=A4)
T = dict(num=28, cod=48, ud=104, des=124, n=330, l=365, a=400, h=435, p=475, c=515, pu=550, imp=585)
pdf.setFont('Helvetica-Bold', 9); pdf.drawString(28, 812, 'AMIDAMENTS I PRESSUPOST · MEDICIONES'); pdf.setFont('Helvetica', 8); pdf.drawString(28, 800, 'OBRA: Refuerzo estructural de nave (ficticia)')
y = 780; pdf.setFont('Helvetica-Bold', 7)
pdf.drawString(T['num'], y, 'NUM.'); pdf.drawString(T['cod'], y, 'CÓDIGO'); pdf.drawString(T['ud'], y, 'UD'); pdf.drawString(T['des'], y, 'DESCRIPCIÓN')
for k, t in (('n', 'UDS'), ('l', 'LONG.'), ('a', 'ANCH.'), ('h', 'ALT.'), ('p', 'PARCIAL'), ('c', 'CANTIDAD'), ('pu', 'PRECIO'), ('imp', 'IMPORTE')): pdf.drawRightString(T[k], y, t)
y -= 16; pdf.setFont('Helvetica-Bold', 8); pdf.drawString(28, y, 'CAPÍTULO 1 REFUERZOS'); y -= 14
def tp(y, num, cod, ud, d): pdf.setFont('Helvetica-Bold', 7.5); pdf.drawString(T['num'], y, num); pdf.drawString(T['cod'], y, cod); pdf.drawString(T['ud'], y, ud); pdf.drawString(T['des'], y, d); return y - 10
def tm(y, t, n='', l='', a='', h='', p=''):
    pdf.setFont('Helvetica', 7); pdf.drawString(T['des'] + 6, y, t)
    for k, v in (('n', n), ('l', l), ('a', a), ('h', h), ('p', p)):
        if v: pdf.drawRightString(T[k], y, v)
    return y - 9
def ttt(y, c, pu, imp): pdf.setFont('Helvetica-Bold', 7); pdf.drawRightString(T['c'], y, c); pdf.drawRightString(T['pu'], y, pu); pdf.drawRightString(T['imp'], y, imp); return y - 14
y = tp(y, '1', 'E03RE010', 'm2', 'REFUERZO DE VIGA CON FIBRA DE CARBONO')
y = tm(y, 'Viga V1', '1', '6,00', '0,40', '', '2,40'); y = tm(y, 'Viga V2', '2', '5,50', '0,40', '', '4,40')
y = ttt(y, '6,80', '210,00', '1.428,00')
y = tp(y, '2', 'E03RE020', 'u', 'ANCLAJE QUÍMICO')
y = tm(y, 'Anclajes', '24', '', '', '', '24,00')
y = ttt(y, '24,00', '18,50', '444,00')
pdf.showPage(); pdf.save()
print('ok mediciones_tcq_ejemplo.pdf')
