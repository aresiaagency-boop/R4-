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

lb = openpyxl.Workbook(); sl = lb.active
sl.append(['LIBRO DE PRECIOS DE EJEMPLO 2027'])
sl.append([])
sl.append(['Código', 'Descripción', 'Ud', 'Precio (€)', 'Texto'])
sl.append(['EHR010', 'Reparación superficial de hormigón armado', 'm²', 64.35, 'Saneado, pasivado y mortero de reparación.'])
sl.append(['EAV020', 'Refuerzo de vigueta con perfil metálico', 'm', 98.1, ''])
sl.append(['AND010', 'Andamio tubular homologado (mes)', 'm²', 7.2, ''])
sl.append(['', 'Fila sin código: se ignora', 'ud', 1, ''])
lb.save(os.path.join(D, 'libro_ejemplo.xlsx'))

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
~T|E01|Encamisado metálico de pilar de hormigón armado con angulares y presillas, incluso imprimación.|
~D|OBRA##|01#\\1\\1\\02#\\1\\1\\|
~D|02#|02.01#\\1\\1\\E02\\1\\20\\|
~D|02.01#|E01\\1\\4\\|
~D|01#|D01\\1\\42\\|
~D|E02|MO01\\1\\0.8\\MT01\\1\\12\\|
~M|01#\\D01|1\\1\\|42|\\Pilares planta sótano\\4\\3\\1\\3\\\\Pilares planta baja\\4\\1.5\\1\\\\|
~M|02.01#\\E01|2\\1\\1\\|4|\\Pilares P1 a P4\\4\\\\\\\\|
"""
with open(os.path.join(D, 'ejemplo.bc3'), 'wb') as f: f.write(bc3.replace('\n', '\r\n').encode('cp850'))
print('ok', len(F), 'filas')
