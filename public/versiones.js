/* R4 · Versiones de la plataforma — ÚNICA fuente de lo que se enseña sobre versiones (barra lateral, pie, «Novedades», Hoja de ruta).
   En cada versión nueva: añadir su entrada ARRIBA y subir «version» en package.json y el ?v= de index.html (npm test comprueba que coinciden).
   Texto para quien usa la plataforma: qué puede hacer ahora que antes no. Sin datos de clientes (el repo es público). */
(function (raiz) {
  raiz.R4_VERSIONES = [
    { v: '1.10', fecha: '2026-12-14', titulo: 'ATLAS · control en tiempo real y Vehículos',
      resumen: 'Mission Control abre con todo a la vez (lo crítico, lo urgente, los mensajes, las métricas y cada frente) y llega la sección Vehículos, con avisos que saltan solos.',
      cambios: [
        'El panel «Conexiones en tiempo real» pasa a ser «ATLAS · control en tiempo real»: lo crítico y lo urgente con un toque para resolverlo, los mensajes según entran, las métricas y cada frente de R4 con su estado.',
        'Sección nueva «Vehículos»: cada vehículo con su ficha, sus kilómetros, la ITV, el seguro y el teléfono de asistencia.',
        'Avisos que saltan solos: aceite, filtros, neumáticos, frenos y distribución por kilómetros o por tiempo; ITV, seguro, impuesto y renting por fecha. Se ven en Vehículos, en Mission Control, en Mi jornada y, cada mañana, por WhatsApp a Dirección.',
        'Facturas del taller (se pueden leer con IA): lo que cuesta el mecánico cada año, por vehículo y de toda la flota.',
        'ATLAS por WhatsApp: «¿cómo están los vehículos?» y «la 1234 ABC tiene 85.300 km».',
        'Las versiones, a la vista: número y novedades en la barra lateral, aviso al llegar una versión nueva e historial en Hoja de ruta.'
      ], secciones: ['mission-control', 'vehiculos', 'mi-jornada', 'hoja-de-ruta', 'atlas'] },
    { v: '1.9', fecha: '2026-12-13', titulo: 'Puesta en marcha',
      resumen: 'De la solicitud a la obra, agenda y tareas del equipo (también por WhatsApp), subcontratas y planning por quién ejecuta.',
      cambios: [
        'Solicitudes con todo su recorrido: se acepta o no, agendar visita, presupuesto pendiente o emitido, aceptado → obra pendiente de inicio.',
        'Agenda del equipo y tareas por obra; ATLAS las apunta y las consulta por WhatsApp (texto o audio).',
        'Obras por subcontrata con lo que cobra, fin por contrato a mano y «Parar / Reanudar obra».',
        'Planning por colores según quién ejecuta y barras que se estiran con el ratón o el dedo.',
        'Presupuestos: duplicar con vuelta atrás, versión para la subcontrata y ampliaciones.'
      ], secciones: ['mission-control', 'mi-jornada', 'presupuestos', 'obras', 'planning'] },
    { v: '1.8', fecha: '2026-12-01', titulo: 'Mediciones de arquitectos',
      resumen: 'Los archivos del arquitecto (BC3, PDF, Presto) se leen y se convierten a Excel, PDF o BC3.',
      cambios: ['Lector de BC3 (también en .zip) y de mediciones en PDF.', 'Conversión a Excel con el formato de R4, PDF y BC3 desde la previa o desde el presupuesto.', 'Archivos .pzh de Presto: aviso y mensaje listo para pedir el BC3.'],
      secciones: ['presupuestos'] },
    { v: '1.7', fecha: '2026-12-01', titulo: 'Libro de precios de la construcción',
      resumen: 'El libro de precios en PDF entra tal cual, con capítulos y precios desglosados.',
      cambios: ['Importación del libro en PDF: capítulos, partidas y desglose de mano de obra, materiales y maquinaria.', 'Gastos generales 9 % y beneficio industrial 15 % por defecto, al final del presupuesto.'],
      secciones: ['presupuestos'] },
    { v: '1.6', fecha: '2026-11-30', titulo: 'Presupuestos R4',
      resumen: 'Presupuestos como el Excel de R4: serie propia, capítulos, mediciones y documento con el logo.',
      cambios: ['Serie R4-AANNN que cambia sola de año.', 'Capítulos, partidas con texto largo y mediciones.', 'Base de partidas: propias de R4, libro de precios y partidas del arquitecto.', 'Documento R4 para imprimir o guardar en PDF; el cliente lo ve en su portal.'],
      secciones: ['presupuestos'] },
    { v: '1.5', fecha: '2026-11-24', titulo: 'Equipo y clientes',
      resumen: 'Obras, partes de personal, costes, almacén y certificaciones; cada rol ve lo suyo y el cliente, su obra.',
      cambios: ['Obras con cuadrilla, partes diarios, modificados y extensiones.', 'Costes directos e indirectos, margen y beneficio real.', 'Almacén, certificaciones y portal del cliente.', 'Lectura de facturas en PDF o foto con IA.'],
      secciones: ['mi-jornada', 'obras', 'planning', 'costes', 'almacen', 'facturacion', 'equipo'] },
    { v: '1.4', fecha: '2026-11-24', titulo: 'Acceso con Google',
      resumen: 'Cada persona entra con su cuenta de Google; Dirección aprueba y decide el rol.',
      cambios: ['Portal con tres puertas: Dirección, Equipo y Clientes.', 'Dirección aprueba, cambia el rol o retira el acceso al instante.'],
      secciones: ['equipo'] },
    { v: '1.0', fecha: '2026-11-23', titulo: 'Base: ECO, ATLAS y CRM',
      resumen: 'ECO lee el correo y avisa por WhatsApp; ATLAS atiende el WhatsApp; cada cliente tiene su ficha. Interfaz Holocontrol y guía de implantación (v1.2 y v1.3).',
      cambios: ['Bandeja con todo lo que entra por correo y WhatsApp.', 'CRM: contactos, organizaciones, inmuebles con alerta IEE y embudo.', 'Mission Control, interfaz Holocontrol y guía de implantación paso a paso.'],
      secciones: ['mission-control', 'crm', 'bandeja', 'atlas', 'configuracion'] }
  ];
  raiz.R4_VERSION = raiz.R4_VERSIONES[0].v;
})(typeof window !== 'undefined' ? window : globalThis);
