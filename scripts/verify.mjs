// VERIFIER · evidencia visual + comprobaciones de la plataforma R4.
// Recorre todas las secciones en modo demostración y (si hay contraseña) en vivo,
// guarda capturas en screenshots/ y falla si hay errores de consola o aserciones rotas.
// Uso: R4_URL=http://localhost:3000 R4_PANEL_PASSWORD=... npm run verify
//      R4_MOCK_GOOGLE=1 VERIFY_DIRECCION=jefe@r4.test …    (login con Google simulado: dev-server con MOCK_GOOGLE=1)
//      R4_URL=https://r4-xxx.vercel.app npm run verify          (solo modo demostración)
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const URL0 = (process.env.R4_URL || 'http://localhost:3000').replace(/\/$/, '');
const PASS = process.env.R4_PANEL_PASSWORD || '';
const OUT = process.env.R4_SHOTS || 'screenshots';
const MOCK_G = process.env.R4_MOCK_GOOGLE === '1';
const DIR = process.env.VERIFY_DIRECCION || '';
const SECTIONS = ['mission-control', 'mi-jornada', 'crm', 'bandeja', 'presupuestos', 'obras', 'planning', 'costes', 'almacen', 'facturacion', 'finanzas', 'atlas', 'configuracion', 'hoja-de-ruta', 'equipo'];
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' · ' + detail : ''}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

// Google simulado: se intercepta /api/auth/google (Playwright no intercepta destinos de redirección)
// y se salta la pantalla de Google volviendo al callback con code = email (base64url) y el state real.
async function conGoogle(p, email) {
  await p.route(/\/api\/auth\/google(\?|$)/, async (route) => {
    const r = await route.fetch({ maxRedirects: 0 });
    const g = new URL(r.headers()['location']);
    const back = `${g.searchParams.get('redirect_uri')}?code=${Buffer.from(email).toString('base64url')}&state=${g.searchParams.get('state')}`;
    await route.fulfill({ status: 302, headers: { location: back, 'set-cookie': r.headers()['set-cookie'] } });
  });
}
async function entrar(p, email, boton) {
  await p.unrouteAll({ behavior: 'ignoreErrors' }); await conGoogle(p, email);
  await p.goto(`${URL0}/#acceso`, { waitUntil: 'networkidle' });
  await p.waitForSelector('#portal:not([hidden])');
  await Promise.all([p.waitForURL((u) => /acceso=|#mission-control/.test(String(u)), { timeout: 15000 }), p.click(boton)]);
  await p.waitForLoadState('networkidle');
}
async function salir(p) { await p.click('#exit-btn'); await p.waitForSelector('#portal:not([hidden])'); }
const enVivo = (p) => p.waitForFunction(() => document.querySelector('#src-pill').textContent.startsWith('En vivo'), null, { timeout: 30000 });

async function shootAll(prefix) {
  for (const s of SECTIONS) {
    await page.goto(`${URL0}/#${s}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const h1 = await page.textContent('#crumb-name');
    const html = await page.innerHTML('#view');
    check(`${prefix}/${s} renderiza`, html.length > 200 && h1, h1);
    await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/${prefix}-${s}.png`, fullPage: true });
  }
}

// 1) Modo demostración
await page.goto(URL0, { waitUntil: 'networkidle' });
check('título', (await page.title()).includes('R4'));
check('logo carga', await page.evaluate(() => { const i = document.querySelector('.brand img'); return i.complete && i.naturalWidth > 0; }));
const sess = await page.evaluate(() => fetch('/api/session').then((r) => r.json()).catch(() => null));
check('/api/session responde', sess && typeof sess.configured === 'boolean', JSON.stringify(sess));
await shootAll('demo');
// Demostraciones de las tres puertas del portal
await page.goto(`${URL0}/#acceso`, { waitUntil: 'networkidle' }); await page.waitForSelector('#portal:not([hidden])');
await page.click('#portal-eq-demo'); await page.waitForTimeout(200);
check('demo equipo: entra en Mi jornada como secretaría', /Mi jornada/.test(await page.textContent('#crumb-name')) && /Secretaría|secretaría/.test(await page.textContent('#who')));
check('demo equipo: sin Configuración ni Equipo en la barra', await page.locator('#nav [data-id="configuracion"]').isHidden() && await page.locator('#nav [data-id="equipo"]').isHidden());
await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/demo-equipo-mi-jornada.png`, fullPage: true });
await page.click('#exit-btn'); await page.waitForSelector('#portal:not([hidden])');
await page.click('#portal-cli-demo'); await page.waitForTimeout(200);
check('demo cliente: portal sin barra de secciones', await page.locator('.side').isHidden() && /Obra 36/.test(await page.textContent('#view')));
await page.click('[data-cli-conforme]'); await page.click('[data-cli-conforme]'); await page.waitForTimeout(200);
check('demo cliente: da su conformidad (dos toques)', /Conforme · pendiente de factura/.test(await page.textContent('#view')));
await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/demo-portal-cliente.png`, fullPage: true });
await page.click('[data-p-doc]'); await page.waitForSelector('#r4-doc .hoja');
check('demo cliente: ve su presupuesto en formato R4 sin notas internas', /R4-26084/.test(await page.textContent('#r4-doc')) && await page.locator('[data-pdoc-opt="faltas"]').count() === 0 && !/Falta por incluir/.test(await page.textContent('#r4-doc .hoja')));
await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/demo-portal-cliente-presupuesto.png` });
await page.click('[data-pdoc-close]');
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/demo-portal-cliente-movil.png`, fullPage: true });
await page.setViewportSize({ width: 1440, height: 900 });
await page.click('#exit-btn'); await page.waitForSelector('#portal:not([hidden])'); await page.click('#portal-demo');
// v1.6 · demostración: BC3 de Presto/Arquímedes → presupuesto; base R4 y libro
await page.goto(`${URL0}/#presupuestos`, { waitUntil: 'networkidle' });
await page.click('[data-p-tab="importar"]'); await page.setInputFiles('#p-imp-med-file', 'tests/fixtures/ejemplo.bc3');
await page.waitForSelector('#p-imp-med-form');
check('demo: BC3 leído (850): 3 capítulos y 3 partidas', /Capítulos\s*3/.test(await page.textContent('.pp-kpis')) && /Partidas\s*3/.test(await page.textContent('.pp-kpis')) && /REPARACIÓN DE PILARES/.test(await page.inputValue('#p-imp-med-form [name="titulo"]')));
await page.click('#p-imp-med-form button[type="submit"]'); await page.waitForSelector('.pp-cap');
check('demo: presupuesto BC3 con PEM 8.025,00 €', /8\.?025,00/.test(await page.textContent('#pt-pem')), await page.textContent('#pt-pem'));
await page.click('[data-p-tab="lista"]'); await page.click('[data-p-sel="1"]'); await page.waitForSelector('[data-p-lin-det="1.0"]'); await page.click('[data-p-lin-det="1.0"]');
await page.fill('[data-pm="1.0.0"][data-k="l"]', '4');
check('demo: la fila de % se recalcula sobre la suma anterior (21,2 → 2,12 → 23,32)', (await page.inputValue('[data-pm="1.0.3"][data-k="l"]')) === '21,2' && /2,12/.test(await page.textContent('#pm-p-1-0-3')) && (await page.inputValue('#pl-cant-1-0')) === '23,32',
  [await page.inputValue('[data-pm="1.0.3"][data-k="l"]'), await page.textContent('#pm-p-1-0-3'), await page.inputValue('#pl-cant-1-0')].join(' · '));
await page.click('#nav [data-id="mi-jornada"]').catch(() => page.goto(`${URL0}/#mi-jornada`)); await page.waitForTimeout(300);
await page.click('[data-go-pres="nuevo"]'); await page.waitForTimeout(400);
check('demo: con cambios sin guardar, «Nuevo presupuesto» pregunta antes', await page.locator('.pp-pend').count() === 1);
await page.click('[data-p-descartar]'); await page.waitForTimeout(300);
// v1.7 · libro de precios en PDF (maquetación COAATMCA, ficticio) leído en el navegador
await page.click('[data-p-tab="importar"]'); await page.setInputFiles('#p-imp-lib-file', 'tests/fixtures/libro_ejemplo.pdf');
await page.waitForSelector('[data-p-imp-lib-ok]', { timeout: 30000 });
check('demo: libro en PDF leído en el navegador (4 partidas, 1 capítulo, 2 subcapítulos, publicidad fuera)', /4 partidas leídas/.test(await page.textContent('.pp-imp')) && /1 capítulos y 2 subcapítulos/.test(await page.textContent('.pp-imp')) && !/ZZZ999/.test(await page.textContent('.pp-imp')) && (await page.inputValue('#p-lib-anio')) === '2026',
  (await page.textContent('.pp-imp')).match(/\d+ partidas leídas[^.]*\./)?.[0]);
await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/demo-libro-pdf.png`, fullPage: true });
await page.click('[data-p-imp-reset="lib"]');
// v1.8 · mediciones de arquitectos: PDF → previa y conversión; .pzh binario → guía para pedir el BC3
await page.setInputFiles('#p-imp-med-file', 'tests/fixtures/mediciones_presto_ejemplo.pdf');
await page.waitForSelector('[data-p-conv="xlsx"]', { timeout: 30000 });
const dlx = await Promise.all([page.waitForEvent('download'), page.click('[data-p-conv="xlsx"]')]).then(([d]) => d.suggestedFilename());
const dlb = await Promise.all([page.waitForEvent('download'), page.click('[data-p-conv="bc3"]')]).then(([d]) => d.suggestedFilename());
check('demo: PDF de mediciones leído (4 partidas, 14 líneas) y convertido a Excel y BC3', /Partidas\s*4/i.test(await page.textContent('.pp-kpis')) && /14/.test(await page.textContent('.pp-kpis')) && dlx === 'mediciones_presto_ejemplo.xlsx' && dlb === 'mediciones_presto_ejemplo.bc3', [dlx, dlb].join(' · '));
await page.click('[data-p-conv="pdf"]'); await page.waitForSelector('#r4-doc:not([hidden])');
check('demo: PDF de las mediciones en el documento R4', (await page.locator('#r4-doc .p-med').count()) === 14);
await page.click('[data-pdoc-close]');
await page.setInputFiles('#p-imp-med-file', { name: 'Obra Presto.pzh', mimeType: 'application/octet-stream', buffer: Buffer.from([80, 90, 72, 0, 3, 1, 0, 0, 255, 254]) });
await page.waitForSelector('.pp-presto', { timeout: 5000 });
check('demo: .pzh binario de Presto → guía y mensaje para pedir el BC3', /FIEBDC-3/.test(await page.inputValue('#p-msg-bc3')));
await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/demo-pzh.png`, fullPage: true });
await page.click('[data-p-imp-reset="med"]');
await page.click('[data-p-tab="base"]'); await page.waitForTimeout(200);
check('demo: base R4 con partidas propias', await page.locator('.pp-base tbody tr').count() >= 10);
await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/demo-base-r4.png`, fullPage: true });
await page.click('[data-p-fuente="libro"]'); await page.waitForTimeout(300);
await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/demo-base-libro.png`, fullPage: true });
await page.setViewportSize({ width: 390, height: 844 }); await page.click('[data-p-tab="lista"]'); await page.waitForTimeout(300);
check('demo móvil: sin desplazamiento horizontal en el editor', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), String(await page.evaluate(() => document.documentElement.scrollWidth)));
await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/demo-presupuesto-movil.png`, fullPage: true });
await page.setViewportSize({ width: 1440, height: 900 });

// v1.9 · demostración: solicitudes de la entrada a la obra, agenda, tareas, planning por ejecutor, duplicar, subcontrata y ampliaciones
{
  const ir = async (h) => { await page.goto(`${URL0}/#${h}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(350); };
  const toast = async () => (await page.textContent('#toast')).trim();
  const foto = async (n, full = true) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${n}.png`, fullPage: full }); };
  const txt = async (sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
  await page.goto(`${URL0}/#mission-control`, { waitUntil: 'networkidle' }); await page.reload({ waitUntil: 'networkidle' });   // demostración limpia (datos de ejemplo recién cargados, rol Dirección)
  if (await page.isVisible('#portal')) await page.click('#portal-demo');
  await ir('mission-control');
  check('v1.9 demo: visión de obras (solicitudes · aceptadas · pendientes de inicio · en curso)', (await page.locator('.mc-vision .kpi').count()) === 4 && /Pendientes de inicio/i.test(await txt('.mc-vision')) && /sin planificar/.test(await txt('.mc-vision')));
  check('v1.9 demo: cada solicitud trae contacto (teléfono, WhatsApp o correo), qué pide y su recorrido', (await page.locator('.sol').count()) >= 4
    && (await page.locator('#sol-1 a[href^="tel:"]').count()) === 1 && (await page.locator('#sol-1 a[href^="https://wa.me/34600000101"]').count()) === 1 && (await page.locator('#sol-1 a[href^="mailto:"]').count()) === 1
    && (await page.locator('#sol-1 .sol-pasos li').count()) === 5 && /Grietas en dos vigas/.test(await txt('#sol-1 .sol-que')));
  check('v1.9 demo: obras pendientes de inicio, planificadas o sin planificar', /Sin planificar/.test(await txt('#mc-pend')) && /Planificada · empieza/.test(await txt('#mc-pend')) && (await page.locator('#mc-pend a[href="#planning"]').count()) >= 1);
  await page.click('#sol-1 [data-sol="aceptar"]'); await page.waitForTimeout(250);
  check('v1.9 demo: «Se acepta» → queda pendiente de agendar la visita', /Aceptada/.test(await txt('#sol-1 .sol-estado')) && /Visita por agendar/.test(await txt('#sol-1 .sol-estado')));
  await page.click('#sol-1 [data-sol="visita"]'); await page.waitForSelector('#ag-modal:not([hidden])');
  check('v1.9 demo: «Agendar visita» abre la cita ya rellena (qué, dónde, tipo visita)', (await page.inputValue('#ag-titulo')) === 'Visita · Grietas en vigas del garaje' && (await page.inputValue('#ag-form [name=lugar]')) !== '' && (await page.$eval('#ag-form [name=tipo]:checked', (e) => e.value)) === 'visita');
  await foto('demo-v19-agendar-visita', false);
  await page.click('#ag-form button[type=submit]'); await page.waitForTimeout(350);
  check('v1.9 demo: visita guardada → «Visita agendada» en la tarjeta', /Visita agendada/.test(await txt('#sol-1 .sol-estado')), await toast());
  await page.click('#sol-1 [data-sol="presupuestar"]'); await page.waitForSelector('#pp-titulo');
  check('v1.9 demo: «Presupuestar» abre un presupuesto nuevo ligado a la solicitud', (await page.inputValue('#pp-titulo')) === 'Grietas en vigas del garaje' && /Solicitud/.test(await txt('.pp-liga')) && /presupuestos$/.test(page.url()));
  await page.click('.pp-acciones [data-p-guardar]'); await page.waitForTimeout(500);
  await ir('mission-control');
  check('v1.9 demo: presupuesto en borrador → «pendiente de emitir»', /pendiente de emitir/.test(await txt('#sol-1 .sol-estado')));
  await page.click('#sol-1 [data-sol="emitido"]'); await page.waitForTimeout(250);
  check('v1.9 demo: presupuesto emitido → espera respuesta (Aceptado / No aceptado)', /emitido/.test(await txt('#sol-1 .sol-estado')) && (await page.locator('#sol-1 [data-sol="pres-ok"]').count()) === 1 && (await page.locator('#sol-1 [data-sol="pres-no"]').count()) === 1);
  await foto('demo-v19-solicitudes');
  await page.click('#sol-1 [data-sol="pres-ok"]'); await page.waitForTimeout(150);
  check('v1.9 demo: aceptar pide confirmación (dos toques)', /Abre la obra/.test(await txt('#sol-1 [data-sol="pres-ok"]')));
  await page.click('#sol-1 [data-sol="pres-ok"]'); await page.waitForTimeout(350);
  check('v1.9 demo: aceptado → la obra aparece sola en «Obras pendientes de inicio» (sin planificar)', (await page.locator('#sol-1').count()) === 0 && /Grietas en vigas del garaje/.test(await txt('#mc-pend')), await toast());
  await page.click('#sol-2 [data-sol="rechazar"]'); await page.waitForSelector('#sol-2 .sol-rech');
  const wa = await page.getAttribute('#sol-2 a[data-sol-aviso="whatsapp"]', 'href');
  check('v1.9 demo: «No se acepta» prepara el aviso al cliente (plantilla con su nombre y su solicitud)', /^https:\/\/wa\.me\/34600000202\?text=/.test(wa) && /Miquel/.test(decodeURIComponent(wa)) && /Humedad por capilaridad/.test(decodeURIComponent(wa)));
  await page.fill('#sol-2 [data-sol-msg]', 'Mensaje cambiado a mano'); 
  check('v1.9 demo: el mensaje editado viaja en el enlace', /Mensaje%20cambiado%20a%20mano/.test(await page.getAttribute('#sol-2 a[data-sol-aviso="whatsapp"]', 'href')));
  await page.fill('#sol-2 [name=motivo]', 'Fuera de Mallorca'); await page.click('#sol-2 button[data-sol-aviso="ninguno"]'); await page.waitForTimeout(250);
  await page.click('[data-sol="perdidas"]'); await page.waitForTimeout(150);
  check('v1.9 demo: la solicitud no aceptada queda registrada con su motivo y se puede reabrir', /Humedad por capilaridad.*Fuera de Mallorca/.test(await txt('.sol-perd')) && (await page.locator('.sol-perd [data-sol="reabrir"]').count()) >= 1);

  // Agenda del equipo y tareas por obra (01 · Mi jornada)
  await ir('mi-jornada'); await page.click('[data-j-tab="agenda"]'); await page.waitForSelector('.ag-grid');
  const nEv = await page.locator('.ag-sem .ag-ev').count();
  check('v1.9 demo: agenda semanal (7 días, citas con su hora y de quién son)', (await page.locator('.ag-hd').count()) === 7 && nEv >= 8 && (await page.locator('.ag-hd.hoy').count()) === 1 && (await page.locator('.ag-chip').count()) >= 5, `${nEv} citas`);
  await foto('demo-v19-agenda');
  await page.click('.ag-chip[data-ag-quien="jordi.tecnico@r4.example"]'); await page.waitForTimeout(200);
  const nJordi = await page.locator('.ag-sem .ag-ev').count();
  check('v1.9 demo: filtro por persona (la oficina ve la agenda de cada uno)', nJordi >= 1 && nJordi < nEv, `${nJordi} de ${nEv}`);
  await page.click('.ag-chip[data-ag-quien="todos"]'); await page.waitForTimeout(150);
  const col = page.locator('.ag-col').nth(2), caja = await col.boundingBox();
  await col.click({ position: { x: caja.width / 2, y: 46 * 7 + 30 } }); await page.waitForSelector('#ag-modal:not([hidden])');   // hueco de las 15:30
  check('v1.9 demo: tocar un hueco propone ese día y esa hora', (await page.inputValue('#ag-form [name=hora]')) === '15:30', await page.inputValue('#ag-form [name=hora]'));
  await page.fill('#ag-titulo', 'Comida con el aparejador'); await page.selectOption('#ag-form [name=usuario_email]', 'joan.encargado@r4.example');
  await page.click('#ag-form button[type=submit]'); await page.waitForTimeout(350);
  check('v1.9 demo: Dirección apunta una cita en la agenda de otra persona', (await page.locator('.ag-sem .ag-ev').count()) === nEv + 1 && /Comida con el aparejador/.test(await txt('.ag-sem')), await toast());
  await page.click('.ag-ev:has-text("Comida con el aparejador")'); await page.waitForSelector('#ag-modal:not([hidden])');
  check('v1.9 demo: al abrir una cita el foco entra en la ventana', await page.evaluate(() => document.getElementById('ag-modal').contains(document.activeElement)));
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  check('v1.9 demo: Escape cierra la cita y el foco vuelve a ella', await page.isHidden('#ag-modal') && await page.evaluate(() => /Comida con el aparejador/.test(document.activeElement.textContent)));
  await page.click('.ag-ev:has-text("Comida con el aparejador")'); await page.waitForSelector('#ag-modal:not([hidden])');
  await page.click('[data-ag-estado="cancelada"]'); await page.waitForTimeout(100);
  check('v1.9 demo: anular una cita pide confirmación', /Toca otra vez/.test(await txt('[data-ag-estado="cancelada"]')));
  await page.click('[data-ag-estado="cancelada"]'); await page.waitForTimeout(300);
  check('v1.9 demo: cita anulada, fuera de la semana', (await page.locator('.ag-sem .ag-ev').count()) === nEv);
  await page.click('[data-j-tab="tareas"]'); await page.waitForSelector('.tarea-form');
  const nT = await page.locator('.tareas-g .tarea').count();
  await page.selectOption('.tarea-form [name=obra_id]', '2'); await page.fill('.tarea-form [name=texto]', 'Llevar dos borriquetas a la rampa'); await page.fill('.tarea-form [name=asignado]', 'Pau');
  await page.click('.tarea-form button[type=submit]'); await page.waitForTimeout(300);
  check('v1.9 demo: tarea nueva en su obra', (await page.locator('.tareas-g .tarea').count()) === nT + 1 && /Llevar dos borriquetas a la rampa/.test(await txt('.tareas-g:has-text("Reparación de pilares")')), await toast());
  await page.check('.tarea:has-text("Llevar dos borriquetas a la rampa") input[type=checkbox]'); await page.waitForTimeout(300);
  check('v1.9 demo: tarea hecha → sale de pendientes', (await page.locator('.tareas-g .tarea').count()) === nT && /2 hechas/.test(await txt('.tareas-h summary')));
  await foto('demo-v19-tareas');
  await page.selectOption('.tarea-form [name=obra_id]', '1'); await page.fill('.tarea-form [name=texto]', 'Largo'.repeat(40)); await page.click('.tarea-form button[type=submit]'); await page.waitForTimeout(300);
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200);
  const sobraT = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await ir('mission-control');
  const sobraMC = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('v1.9 demo móvil: un texto de 200 letras sin espacios no ensancha Tareas ni Mission Control', sobraT <= 1 && sobraMC <= 1, `${sobraT}px / ${sobraMC}px`);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Planning: color por quién ejecuta, parar/reanudar, estirar la barra, planificar las pendientes
  await ir('planning');
  const fondo = (sel) => page.$eval(sel, (e) => getComputedStyle(e).backgroundImage);
  const [fp, fs, fm] = [await fondo('.gb.est-en_curso.ej-propia'), await fondo('.gb.ej-subcontrata'), await fondo('.gb.ej-mixta')];
  check('v1.9 demo: barras por ejecutor (R4 verde · subcontrata violeta · mixta con los dos)', /0, 255, 127/.test(fp) && /181, 140, 255/.test(fs) && !/0, 255, 127/.test(fs) && /0, 255, 127/.test(fm) && /181, 140, 255/.test(fm));
  check('v1.9 demo: «Pendientes de planificar» con las obras aceptadas sin día', (await page.locator('.plan-sin li').count()) >= 1 && (await page.locator('.gantt-ley i.ej-subcontrata').count()) === 1);
  await page.click('.gb[data-plan-obra="1"]'); await page.waitForSelector('#plan-det');
  await page.click('#plan-det [data-obra-parar="1"]'); await page.fill('#parar-form [name=motivo]', 'Falta material'); await page.click('#parar-form button[type=submit]'); await page.waitForTimeout(350);
  check('v1.9 demo: «Parar obra» desde el planning → barra naranja y motivo', /est-parada/.test(await page.getAttribute('.gb[data-plan-obra="1"]', 'class')) && /255, 181, 71/.test(await fondo('.gb[data-plan-obra="1"]')) && /Falta material/.test(await txt('#plan-det')));
  await foto('demo-v19-planning');
  await page.click('#plan-det [data-obra-reanudar="1"]'); await page.waitForTimeout(350);
  check('v1.9 demo: «Reanudar obra» la devuelve a en curso', /est-en_curso/.test(await page.getAttribute('.gb[data-plan-obra="1"]', 'class')), await toast());
  await page.click('#plan-det [data-plan-cerrar]');
  const asa = page.locator('.gb[data-plan-obra="3"] .gz.fin'); await asa.scrollIntoViewIfNeeded(); const ab = await asa.boundingBox();
  const antes = await txt('.gb[data-plan-obra="3"] span');
  await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2); await page.mouse.down(); await page.mouse.move(ab.x + ab.width / 2 + 72, ab.y + 6, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(400);
  check('v1.9 demo: estirar la barra 3 días con el ratón fija el fin por contrato (◆)', /Fin de la obra 38/.test(await toast()) && /◆/.test(await txt('.gb[data-plan-obra="3"] span')) && (await txt('.gb[data-plan-obra="3"] span')) !== antes, `${antes} → ${await txt('.gb[data-plan-obra="3"] span')}`);
  const nSin = await page.locator('.plan-sin li').count();
  await page.fill('.plan-nueva >> nth=0 >> [name=fecha_inicio]', '2027-01-11'); await page.click('.plan-nueva >> nth=0 >> button[type=submit]'); await page.waitForTimeout(350);
  check('v1.9 demo: planificar una obra pendiente la mete en el planning', (await page.locator('.plan-sin li').count()) === nSin - 1, await toast());

  // Obras: subcontrata con su importe y su recuadro violeta
  await ir('obras'); await page.click('[data-obra="5"]'); await page.waitForTimeout(250); await page.click('.seg [data-obra-tab="costes"]'); await page.waitForTimeout(250);
  const esquina = await page.$eval('.kpi.sub', (e) => getComputedStyle(e, '::after').borderRightColor);
  check('v1.9 demo: obra mixta — coste de subcontrata con esquina violeta, pactado y facturado', /181, 140, 255/.test(esquina) && /pactado/.test(await txt('.kpis-mini .kpi.sub')) && /facturado/.test(await txt('.kpis-mini .kpi.sub')) && (await page.locator('#sub-form').count()) === 1);
  await foto('demo-v19-obra-subcontrata');
  check('v1.9 demo: fin por contrato a mano y el calculado a la vista', /Fin por contrato/i.test(await txt('.obra-hero')) && /saldría/.test(await txt('.obra-hero')));

  // Presupuestos: duplicar con vuelta atrás, versión para la subcontrata y ampliación
  await ir('presupuestos'); await page.click('[data-p-sel="1"]'); await page.waitForTimeout(350);
  await page.click('[data-p-dup]'); await page.waitForSelector('.pp-copia');
  check('v1.9 demo: «Duplicar» avisa de que es una copia sin guardar y ofrece volver', /copia de R4-26084/i.test(await txt('.pp-copia')) && /Cancelar y volver a R4-26084/.test(await txt('.pp-copia [data-p-cancelar]')) && /Guardar copia/.test(await txt('.pp-copia [data-p-guardar]')));
  await foto('demo-v19-duplicar', false);
  await page.click('[data-p-sel="2"]'); await page.waitForSelector('.pp-pend');
  check('v1.9 demo: al salir de la copia se pregunta por la copia (no por un nº que aún no existe)', /copia de R4-26084/.test(await txt('.pp-pend')) && /No guardar la copia/.test(await txt('.pp-pend')));
  await page.click('[data-p-seguir]'); await page.click('.pp-copia [data-p-cancelar]'); await page.waitForTimeout(450);
  check('v1.9 demo: «Cancelar y volver» devuelve al original sin crear nada', (await txt('.pp-b-serie')) === 'R4-26084' && (await page.locator('.pp-copia').count()) === 0 && (await page.locator('#p-lista .pp-row').count()) === 4, `${await page.locator('#p-lista .pp-row').count()} presupuestos`);
  await page.click('[data-p-sub]'); await page.waitForSelector('#r4-doc .r4doc-sub');
  const euros = async () => (await txt('.r4doc-sub-n')).match(/[\d.]+,\d\d/g).map((s) => Number(s.replace(/\./g, '').replace(',', '.')));
  const [cli20, sub20] = await euros();
  const hoja = await txt('#r4-doc .hoja');
  check('v1.9 demo: versión para la subcontrata −20 % sobre lo que paga el cliente', Math.abs(sub20 / cli20 - 0.8) < 0.002, `${sub20} / ${cli20}`);
  check('v1.9 demo: el documento de la subcontrata no lleva cliente, GG/BI ni la rebaja', /SUBCONTRATA/.test(hoja) && /TOTAL A SUBCONTRATAR/.test(hoja) && /Conforme, la subcontrata/.test(hoja) && !/Joan Mas|Gastos generales|Beneficio industrial|Conforme, el cliente|20 %/.test(hoja));
  await page.click('[data-pdoc-sub="30"]'); await page.waitForTimeout(150);
  const [cli30, sub30] = await euros();
  check('v1.9 demo: −30 % con un toque', Math.abs(sub30 / cli30 - 0.7) < 0.002 && cli30 === cli20, `${sub30} / ${cli30}`);
  await foto('demo-v19-subcontrata', false);
  await page.click('[data-pdoc-submo]'); await page.waitForTimeout(150);
  check('v1.9 demo: «Solo mano de obra» deja el material a cargo de R4', /el material lo suministra/i.test(await txt('#r4-doc .hoja')) && (await euros())[1] < sub30);
  await page.click('[data-pdoc-close]');
  await page.click('[data-p-doc]'); await page.waitForSelector('#r4-doc .hoja');
  check('v1.9 demo: el documento del cliente sigue igual (con su nombre y sin rastro de la subcontrata)', /Joan Mas/.test(await txt('#r4-doc .hoja')) && !/SUBCONTRATAR/.test(await txt('#r4-doc .hoja')) && (await page.locator('.r4doc-sub').count()) === 0);
  await page.click('[data-pdoc-close]');
  await page.click('[data-p-sel="2"]'); await page.waitForTimeout(350); await page.click('[data-p-amp]'); await page.waitForSelector('.pp-copia');
  check('v1.9 demo: ampliación del presupuesto aceptado con nº propio (38-A1)', (await page.inputValue('#pp-codigo')) === '38-A1' && /Ampliación de 38/.test(await txt('.pp-copia')) && await page.isDisabled('#pp-codigo'));
  await page.click('[data-p-lin-add="0"]'); await page.waitForTimeout(150);
  await page.fill('[data-pl="0.0"][data-k="descripcion"]', 'Apuntalamiento adicional no previsto'); await page.fill('[data-pl="0.0"][data-k="cantidad"]', '2'); await page.fill('[data-pl="0.0"][data-k="precio"]', '300');
  await page.click('.pp-acciones [data-p-guardar]'); await page.waitForSelector('[data-p-estado="aceptado"]');
  check('v1.9 demo: ampliación guardada y marcada en la lista', (await txt('.pp-b-serie')) === '38-A1' && /Ampliación/.test(await txt('#p-lista .pp-row[aria-selected="true"]')) && /Aceptar ampliación/.test(await txt('[data-p-estado="aceptado"]')));
  await foto('demo-v19-ampliacion', false);
  await page.click('[data-p-estado="aceptado"]'); await page.waitForTimeout(450);
  check('v1.9 demo: ampliación aceptada → suma a la misma obra (no abre otra)', /sumada a la obra 38/.test(await toast()), await toast());
  await page.click('[data-go-obra]'); await page.waitForTimeout(300); await page.click('.seg [data-obra-tab="pres"]'); await page.waitForTimeout(250);
  check('v1.9 demo: la obra 38 muestra la ampliación como extensión y sube el presupuesto vigente', /Ampliación 38-A1/.test(await txt('#ficha-obra')) && /22\.300/.test(await txt('.obra-hero')), (await txt('.obra-hero')).slice(0, 160));

  // móvil
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [sec, prep] of [['mission-control', null], ['mi-jornada', '[data-j-tab="agenda"]'], ['planning', null]]) {
    await ir(sec); if (prep) { await page.click(prep); await page.waitForTimeout(250); }
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`v1.9 demo móvil: ${sec} sin desplazamiento horizontal`, sobra <= 1, `${sobra}px`);
    if (sec === 'mi-jornada') check('v1.9 demo móvil: la agenda se lee día a día', await page.isVisible('.ag-lista') && !(await page.isVisible('.ag-sem')) && (await page.locator('.ag-ld').count()) === 7);
    if (sec === 'planning') check('v1.9 demo móvil: el planning se abre con «hoy» a la vista', await page.evaluate(() => { const g = document.querySelector('.gantt'), h = g.querySelector('.gd.hoy'); const r = h.getBoundingClientRect(), gr = g.getBoundingClientRect(); return r.left >= gr.left && r.right <= gr.right; }));
    await foto(`demo-v19-movil-${sec}`, false);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

// v1.10 · demostración: «ATLAS · control en tiempo real», versiones a la vista y Vehículos
{
  const ir = async (h) => { await page.goto(`${URL0}/#${h}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(350); };
  const toast = async () => (await page.textContent('#toast')).trim();
  const foto = async (n, full = true) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${n}.png`, fullPage: full }); };
  const txt = async (sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
  const n = (sel) => page.locator(sel).count();
  await page.evaluate(() => { try { localStorage.removeItem('r4:version'); } catch (e) { /* sin almacenamiento */ } });
  await page.goto(`${URL0}/#mission-control`, { waitUntil: 'networkidle' }); await page.reload({ waitUntil: 'networkidle' });   // demostración limpia, rol Dirección
  if (await page.isVisible('#portal')) await page.click('#portal-demo');
  await ir('mission-control');

  // --- versiones a la vista
  const VER = await page.evaluate(() => window.R4_VERSIONES[0]);
  check('v1.10 versiones: la barra lateral y el pie enseñan la versión de versiones.js', (await txt('#ver-num')) === 'v' + VER.v && new RegExp('Plataforma R4 v' + VER.v.replace('.', '\\.')).test(await txt('#foot')), `${await txt('#ver-num')} · ${(await txt('#foot')).slice(0, 60)}`);
  check('v1.10 versiones: aviso de versión nueva al entrar por primera vez', await page.isVisible('#ver-nueva') && new RegExp(VER.titulo).test(await txt('#ver-nueva')) && await page.isVisible('#ver-punto'));
  await page.click('#ver-btn'); await page.waitForSelector('#ver-dlg[open]');
  check('v1.10 versiones: «Novedades» abre el historial (la actual marcada, las antiguas plegadas)', (await n('#ver-dlg .ver-tl > li')) === await page.evaluate(() => window.R4_VERSIONES.length) && /Versión actual/.test(await txt('#ver-dlg .ver-tl > li.actual')) && (await n('#ver-dlg details')) >= 5
    && await page.evaluate(() => document.getElementById('ver-dlg').contains(document.activeElement)));
  await foto('demo-v110-novedades', false);
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  check('v1.10 versiones: Escape cierra; el aviso no vuelve a salir (ni tras recargar)', !(await page.isVisible('#ver-dlg')) && (await n('#ver-nueva')) === 0 && await page.isHidden('#ver-punto'));
  await page.reload({ waitUntil: 'networkidle' }); if (await page.isVisible('#portal')) await page.click('#portal-demo'); await ir('mission-control');
  check('v1.10 versiones: vista una vez, no molesta más', (await n('#ver-nueva')) === 0);

  // --- Mission Control: el panel ATLAS sustituye al mapa de conexiones
  const vista = await txt('#view');
  check('v1.10 demo: «ATLAS · control en tiempo real» abre Mission Control; el mapa «Conexiones en tiempo real» ya no está', (await n('#atlas-ctl')) === 1 && !/Conexiones en tiempo real/i.test(vista) && (await n('.node-card')) === 0
    && await page.evaluate(() => document.querySelector('#view > :not(.callout)') === document.getElementById('atlas-ctl')));
  const nCrit = await n('.ac-col.crit .ac-lista > li'), nUrgVisto = await n('.ac-col.warn .ac-lista > li');
  check('v1.10 demo: el número grande son los críticos de la lista (y cada uno lleva a resolverlo)', nCrit >= 3 && (await txt('.ac-num b')) === String(nCrit) && (await txt('.ac-col.crit .ac-n')) === String(nCrit)
    && (await n('.ac-col.crit .ac-it[href], .ac-col.crit button.ac-it')) === nCrit && /no puede|no pueden/.test(await txt('.ac-frase')), `${nCrit} críticos · «${await txt('.ac-frase')}»`);
  const nUrg = Number(await txt('.ac-col.warn .ac-n'));
  if (await n('[data-ac-mas="urg"]')) await page.click('[data-ac-mas="urg"]');
  check('v1.10 demo: «Urgente hoy» enseña 5 y despliega el resto', nUrgVisto === Math.min(5, nUrg) && (await n('.ac-col.warn .ac-lista > li')) === nUrg && nUrg >= 6, `${nUrgVisto} de ${nUrg}`);
  check('v1.10 demo: mensajes en directo con su canal, hace cuánto y su marca', (await n('.ac-msgs .ac-lista > li')) >= 4 && (await n('.ac-msgs time')) >= 4 && /hace|ayer|ahora/.test(await txt('.ac-msgs .ac-lista > li')) && /Urgente|Aviso fallido|No es cliente/.test(await txt('.ac-msgs')));
  check('v1.10 demo: gráfica de mensajes de 7 días con leyenda, cifra y tabla equivalente', (await n('.ac-chart .ac-bar')) === 7 && (await n('.ac-ley li')) === 2 && (await n('.ac-tabla tbody tr')) === 7 && (await n('.ac-chart .ac-bar.hoy')) === 1
    && Number(await txt('.ac-chart .v')) === await page.evaluate(() => [...document.querySelectorAll('.ac-tabla tbody tr')].reduce((a, r) => a + Number(r.lastElementChild.textContent), 0)) && /datos de ejemplo/.test(await txt('.ac-chart .d')));
  await page.hover('.ac-chart .ac-bar.hoy');
  const tip1 = await txt('#ac-tip');
  await page.focus('.ac-chart .ac-bar:first-child');
  check('v1.10 demo: cada columna se lee con el ratón y con el teclado (Correo y WhatsApp por separado)', /mensaje/.test(tip1) && /Correo/.test(tip1) && /WhatsApp/.test(tip1) && await page.isVisible('#ac-tip') && (await txt('#ac-tip')) !== tip1, tip1);
  const series = await page.evaluate(() => { const s = getComputedStyle(document.documentElement); return [s.getPropertyValue('--serie-1').trim(), s.getPropertyValue('--serie-2').trim()]; });
  check('v1.10 demo: colores de la gráfica comprobados (no son los de estado)', series[0] === '#1fa3b8' && series[1] === '#b46ff2', series.join(' '));
  check('v1.10 demo: métricas con medidores accesibles (presupuestos aceptados, obras en plazo, cartera, citas)', (await n('.ac-metricas .ac-tile')) === 5 && (await n('.ac-metricas [role="meter"]')) === 2 && /€/.test(await txt('.ac-metricas')) && /%/.test(await txt('.ac-metricas')));
  const nFr = await n('.ac-frente');
  check('v1.10 demo: todos los frentes a la vez, cada uno con su estado en icono y palabra y su agente', nFr === 12 && (await n('.ac-frente .ac-ic svg')) === nFr && (await n('.ac-frente .agent')) === nFr && (await n('.ac-arco')) === nFr
    && await page.evaluate(() => [...document.querySelectorAll('.ac-frente .ac-f-e')].every((e) => /^(Crítico|Atención|En orden|Sin conectar)$/.test(e.textContent.trim()))) && /Vehículos/.test(await txt('.ac-grid')) && /HEFESTO/.test(await txt('.ac-grid')));
  check('v1.10 demo: el pulso de las conexiones sigue a la vista (correo, WhatsApp, avisos, base de datos)', (await n('.mc-net li')) === 4 && /1 envío fallido/.test(await txt('.mc-net')) && /datos de ejemplo/.test(await txt('.mc-net')));
  await foto('demo-v110-mission-control');
  await page.click('.ac-msgs .ac-lista > li:first-child button'); await page.waitForTimeout(350);
  check('v1.10 demo: tocar un mensaje lo abre en la Bandeja', /#bandeja$/.test(page.url()), page.url());
  await ir('mission-control');
  await page.click('.ac-col.crit .ac-it[data-veh]'); await page.waitForTimeout(450);
  check('v1.10 demo: el aviso crítico de un vehículo lleva a su ficha de avisos', /#vehiculos$/.test(page.url()) && /7350 DEM/.test(await txt('.vh-hero')) && /Vencido/.test(await txt('.vh-planes .vh-plan.crit')), page.url());

  // --- 09 · Vehículos
  check('v1.10 Vehículos: sección 09 con el número de avisos en la barra lateral', (await txt('#nav [data-id="vehiculos"] .code')) === '09' && (await txt('#veh-badge')) === '1' && (await txt('#nav [data-id="equipo"] .code')) === '15');
  check('v1.10 Vehículos: flota de ejemplo — 3 vehículos, 1 aviso vencido y 4 próximos', (await n('.vh-card')) === 3 && (await txt('.vh-kpis .kpi:nth-child(2) .v')) === '1' && (await txt('.vh-kpis .kpi:nth-child(3) .v')) === '4'
    && (await n('.vh-avisos li')) === 5 && /Vencido/.test(await txt('.vh-avisos li:first-child')) && /pasado por 500 km/.test(await txt('.vh-avisos li:first-child')));
  check('v1.10 Vehículos: ficha con matrícula, km, quién lo lleva, ITV y seguro (con lo que falta) y asistencia a un toque', /86\.400 km/.test(await txt('.vh-datos')) && /Miguel Ferrer/.test(await txt('.vh-datos')) && /en 7 meses/.test(await txt('.vh-datos'))
    && /en 20 días/.test(await txt('.vh-dato.warn')) && (await page.getAttribute('.vh-quick a[href^="tel:"]', 'href')) === 'tel:900000000');
  check('v1.10 Vehículos: fechas que avisan (ITV, seguro, impuesto) y mantenimientos con su medidor', (await n('.vh-planes .vh-plan')) >= 9 && /ITV/.test(await txt('.vh-det')) && /Seguro/.test(await txt('.vh-det')) && /Impuesto de circulación/.test(await txt('.vh-det'))
    && (await n('.vh-planes [role="meter"]')) >= 6 && /Falta el dato/.test(await txt('.vh-det')) && /cada 15\.000 km o cada año/.test(await txt('.vh-det')));
  await foto('demo-v110-vehiculos');
  // teclado: el formulario en línea recibe el foco, Escape lo cierra y el foco vuelve al botón que lo abrió
  await page.click('#vh-q-km');
  const focoDentro = await page.evaluate(() => document.activeElement && document.activeElement.name === 'km');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  check('v1.10 Vehículos: «Apuntar km» lleva el foco al campo; Escape lo cierra y el foco vuelve al botón', focoDentro && (await n('#veh-km-form')) === 0 && await page.evaluate(() => document.activeElement && document.activeElement.id === 'vh-q-km'));
  // km: no baja; al subir, los avisos se recalculan
  await page.click('[data-veh-acc="km"]'); await page.fill('#veh-km-form [name=km]', '100'); await page.click('#veh-km-form button[type=submit]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: el cuentakilómetros no baja', /no baja/.test(await toast()) && /86\.400 km/.test(await txt('.vh-datos')), await toast());
  await page.fill('#veh-km-form [name=km]', '86.900'); await page.click('#veh-km-form button[type=submit]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: km apuntados → el aviso vencido crece con ellos', /86\.900 km/.test(await txt('.vh-datos')) && /pasado por 1\.000 km/.test(await txt('.vh-planes .vh-plan.crit')), await toast());
  check('v1.10 Vehículos: al guardar, el formulario se cierra y el foco no se pierde', (await n('#veh-km-form')) === 0 && await page.evaluate(() => document.activeElement && document.activeElement.id === 'vh-q-km'));
  // «Hecho»: el aviso vuelve a contar
  await page.click('.vh-plan.crit [data-plan-hecho]');
  check('v1.10 Vehículos: «Hecho» pregunta los km y la fecha (propone los de ahora)', (await page.inputValue('#veh-hecho-form [name=km]')) === '86.900' && (await page.inputValue('#veh-hecho-form [name=fecha]')).length === 10);
  await page.click('#veh-hecho-form button[type=submit]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: hecho → sin vencidos; la barra lateral pasa a avisar de los próximos', (await n('.vh-planes .vh-plan.crit')) === 0 && (await txt('.vh-kpis .kpi:nth-child(2) .v')) === '0' && (await txt('#veh-badge')) === '4'
    && /aviso/.test(await page.getAttribute('#veh-badge', 'class')), await toast());
  // fecha de la ITV
  await page.click('[data-veh-doc="itv"]'); const en5 = await page.evaluate(() => window.R4.G.addDias(window.R4.G.hoyISO(), 5));
  await page.fill('#veh-doc-form [name=fecha]', en5); await page.click('#veh-doc-form button[type=submit]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: cambiar la fecha de la ITV → «Próximo · en 5 días»', /Próximo/.test(await txt('.vh-planes .vh-plan.warn:has-text("ITV")')) && /en 5 días/.test(await txt('.vh-planes .vh-plan.warn:has-text("ITV")')));
  // aviso propio por tiempo
  await page.click('.vh-mas summary'); const hace400 = await page.evaluate(() => window.R4.G.addDias(window.R4.G.hoyISO(), -400));
  await page.fill('.vh-mas [name=nombre]', 'Extintor'); await page.fill('.vh-mas [name=cada_meses]', '12'); await page.fill('.vh-mas [name=ultima_fecha]', hace400); await page.click('.vh-mas button[type=submit]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: aviso propio (extintor cada año) → vencido si se pasó', /Vencido/.test(await txt('.vh-plan.crit:has-text("Extintor")')) && /venció hace 3[45] días/.test(await txt('.vh-plan.crit:has-text("Extintor")')), await txt('.vh-plan.crit:has-text("Extintor")'));
  await page.click('.vh-plan:has-text("Extintor") [data-plan-edit]'); await page.click('.vh-plan:has-text("Extintor") [data-plan-del]');
  check('v1.10 Vehículos: quitar un aviso pide confirmación', /Toca otra vez/.test(await txt('.vh-plan:has-text("Extintor") [data-plan-del]')));
  await page.click('.vh-plan:has-text("Extintor") [data-plan-del]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: aviso quitado', (await n('.vh-plan:has-text("Extintor")')) === 0);
  // facturas del taller
  await page.click('.vh-quick [data-veh-tab="gastos"]'); await page.waitForSelector('#veh-gasto-form');
  const nG = await n('.vh-tabla tbody tr');
  await page.setInputFiles('#veh-gasto-form [data-veh-ia]', { name: 'factura-taller.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
  await page.waitForFunction(() => document.querySelector('#veh-gasto-form [name=proveedor]') && document.querySelector('#veh-gasto-form [name=proveedor]').value !== '', null, { timeout: 8000 });
  check('v1.10 Vehículos: la factura (PDF o foto) se lee con IA y rellena el formulario para revisarlo', (await page.inputValue('#veh-gasto-form [name=proveedor]')) === 'Talleres Demo Llevant' && (await page.inputValue('#veh-gasto-form [name=base]')) === '312,4'
    && /378,00/.test(await txt('#vg-total')) && /revisa los datos/.test(await txt('#veh-gasto-form .vh-ayuda')), await txt('#vg-total'));
  await page.selectOption('#veh-gasto-form [name=tipo]', 'itv');
  check('v1.10 Vehículos: una factura de ITV pide la nueva fecha y no pregunta por mantenimientos', await page.isVisible('#veh-gasto-form [name=vence]') && (await txt('[data-veh-vence]')) === 'ITV válida hasta' && await page.isHidden('#veh-gasto-form fieldset'));
  await page.selectOption('#veh-gasto-form [name=tipo]', 'taller');
  await page.fill('#veh-gasto-form [name=base]', '100'); await page.fill('#veh-gasto-form [name=km]', '87.000');
  await page.check('#veh-gasto-form fieldset label:has-text("Filtro de aire") input');
  check('v1.10 Vehículos: total con IVA al escribir', /121,00/.test(await txt('#vg-total')), await txt('#vg-total'));
  await page.click('#veh-gasto-form button[type=submit]'); await page.waitForTimeout(350);
  check('v1.10 Vehículos: factura apuntada con lo que se hizo; el vehículo sube de km', (await n('.vh-tabla tbody tr')) === nG + 1 && /Filtro de aire/.test(await txt('.vh-tabla tbody tr:first-child .vh-chips')) && /100,00/.test(await txt('.vh-tabla tbody tr:first-child'))
    && /87\.000 km/.test(await txt('.vh-datos')), await toast());
  await page.click('.vh-tabla tbody tr:first-child [data-gasto-del]');
  check('v1.10 Vehículos: borrar una factura pide confirmación', /¿Borrar\?/.test(await txt('.vh-tabla tbody tr:first-child [data-gasto-del]')));
  await page.click('[data-veh-tab="coste"]'); await page.waitForTimeout(250);
  check('v1.10 Vehículos: coste por año del vehículo (taller en gráfica, todo en tabla)', (await n('.vh-det .vh-chart .ac-bar')) === 2 && (await n('.vh-det .vh-anual tbody tr')) === 2 && /Taller/.test(await txt('.vh-det .vh-anual thead')));
  // coste anual de la flota
  await page.click('[data-veh-vista="coste"]'); await page.waitForTimeout(300);
  const anio = await page.evaluate(() => window.R4.G.hoyISO().slice(0, 4));
  check('v1.10 Vehículos: coste del mecánico del año, comparado con el anterior, por vehículo y de toda la flota', new RegExp('mecánico en ' + anio, 'i').test(await txt('.vh-met')) && /2\.?184/.test(await txt('.vh-met .vh-hero-n')) && /que en/.test(await txt('.vh-met'))
    && (await n('.vh-anual tbody tr')) === 4 && /Toda la flota/.test(await txt('.vh-anual tbody tr:last-child')) && (await n('.vh-chart .ac-bar')) === 2, await txt('.vh-met .vh-hero-n'));
  await page.locator('.vh-chart .ac-bar').last().hover();
  check('v1.10 Vehículos: la columna de cada año dice taller y total', /taller/.test(await txt('[data-vh-tipbox]')) && /todos los gastos/.test(await txt('[data-vh-tipbox]')), await txt('[data-vh-tipbox]'));
  await foto('demo-v110-vehiculos-coste');
  await page.click('.vh-anual tbody tr:first-child [data-veh]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: tocar un vehículo en la tabla abre su coste por año', (await n('.vh-hero')) === 1 && (await page.getAttribute('[data-veh-tab="coste"]', 'aria-pressed')) === 'true');
  // alta de un vehículo
  await page.click('[data-veh-nuevo]'); await page.fill('#vf-mat', '4821 dem'); await page.click('#veh-form button[type=submit]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: no admite dos vehículos con la misma matrícula', /ya hay un vehículo/.test(await toast()) && (await n('#veh-form')) === 1, await toast());
  await page.fill('#vf-mat', '9001 dem'); await page.fill('#vf-alias', 'Furgoneta nueva'); await page.fill('#vf-km', '12.500'); await page.click('#veh-form button[type=submit]'); await page.waitForTimeout(350);
  check('v1.10 Vehículos: alta con sus avisos de partida, a falta del último cambio', (await n('.vh-card')) === 4 && /9001 DEM/.test(await txt('.vh-hero')) && /12\.500 km/.test(await txt('.vh-datos')) && (await n('.vh-planes .vh-plan:has-text("Falta el dato")')) === 9, await toast());
  await page.click('.vh-plan:has-text("Aceite") [data-plan-hecho]'); await page.fill('#veh-hecho-form [name=km]', '10.000'); await page.click('#veh-hecho-form button[type=submit]'); await page.waitForTimeout(300);
  check('v1.10 Vehículos: «Apuntar el último» pone el aviso a contar (faltan 12.500 km)', /Al día/.test(await txt('.vh-plan:has-text("Aceite y filtro")')) && /faltan 12\.500 km/.test(await txt('.vh-plan:has-text("Aceite y filtro")')));
  // ajustes de los avisos (Dirección)
  await page.click('.vh-ajustes summary'); await page.fill('#veh-cfg-form [name=vehiculos_aviso_km]', '15.000'); await page.click('#veh-cfg-form button[type=submit]'); await page.waitForTimeout(350);
  check('v1.10 Vehículos: Dirección cambia el margen de aviso y los avisos se recalculan', /Próximo/.test(await txt('.vh-plan:has-text("Aceite y filtro")')), await toast());
  // Mission Control y Mi jornada recogen los avisos
  await ir('mission-control');
  check('v1.10 demo: Mission Control ya no cuenta el vehículo como crítico y sigue vigilando la flota', (await n('.ac-col.crit .ac-it[data-veh]')) === 0 && /4 vehículos/.test(await txt('.ac-frente:has-text("Vehículos")')) && /Atención/.test(await txt('.ac-frente:has-text("Vehículos")'))
    && Number(await txt('.ac-num b')) === nCrit - 1, await txt('.ac-frente:has-text("Vehículos")'));
  await ir('mi-jornada');
  check('v1.10 demo: «Mi jornada» recuerda los avisos de los vehículos', /4821 DEM · ITV/.test(await txt('#view')));
  await ir('hoja-de-ruta');
  check('v1.10 Hoja de ruta: versiones publicadas y fases al día (presupuestos y planning ya en marcha)', (await n('.ver-tl > li')) >= 8 && /Adelantada · en marcha/.test(await txt('#view')) && /hecho en la v1\.4/.test(await txt('#view')) && !/la v1 usa contraseña/.test(await txt('#view')));
  await ir('atlas');
  check('v1.10 ATLAS: cada agente con lo que hace hoy y lo que llega en su fase', (await n('.agent-card')) === 7 && /Módulo en marcha · IA en su fase/.test(await txt('.agent-card:has-text("DÉDALO")')) && /vehículos/i.test(await txt('.agent-card:has-text("HEFESTO")'))
    && /Diseñado/.test(await txt('.agent-card:has-text("PLUTO")')) && !/Fase siguiente/.test(await txt('.agents')));
  // un alias de 80 letras seguidas (el servidor lo admite) no debe ensanchar la página en el móvil
  await ir('vehiculos'); await page.click('.vh-card:has-text("9001 DEM")'); await page.click('.vh-det .seg [data-veh-tab="ficha"]'); await page.waitForSelector('#veh-form');
  await page.fill('#vf-alias', 'Furgonetadelargonombresinespacios'.repeat(3).slice(0, 80)); await page.fill('#vf-cond', 'Conductordenombremuylargosinespaciosparaprobar'.repeat(2).slice(0, 80));
  await page.fill('#vf-itv', await page.evaluate(() => window.R4.G.addDias(window.R4.G.hoyISO(), 3))); await page.click('#veh-form button[type=submit]'); await page.waitForTimeout(350);
  check('v1.10 Vehículos: ficha editada (alias largo, ITV a 3 días → sale en los avisos de la flota)', /Furgonetadelargonombre/.test(await txt('.vh-avisos')), await toast());
  // móvil
  await page.setViewportSize({ width: 390, height: 844 });
  for (const sec of ['mission-control', 'vehiculos', 'mi-jornada', 'hoja-de-ruta']) {
    await ir(sec);
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`v1.10 demo móvil: ${sec} sin desplazamiento horizontal`, sobra <= 1, `${sobra}px`);
    await foto(`demo-v110-movil-${sec}`, sec !== 'hoja-de-ruta');
  }
  await ir('vehiculos'); await page.click('.vh-seg-tabs [data-veh-tab="gastos"], .vh-det .seg [data-veh-tab="gastos"]'); await page.waitForTimeout(250);
  check('v1.10 demo móvil: el formulario de facturas cabe en una columna', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1 && await page.evaluate(() => getComputedStyle(document.getElementById('veh-gasto-form')).gridTemplateColumns.split(' ').length) === 1);
  await page.click('.ver-pie'); await page.waitForSelector('#ver-dlg[open]');
  check('v1.10 demo móvil: las novedades también se abren desde el pie', await page.evaluate(() => { const r = document.getElementById('ver-dlg').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }));
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 900 });
}

// 2) Modo en vivo · login con Google y control de Dirección
if (MOCK_G && DIR) {
  const nuevo = `tecnico.${Date.now()}@gmail.example`;
  await page.goto(URL0, { waitUntil: 'networkidle' });
  await page.waitForSelector('#portal:not([hidden])');
  check('portal: «Entrar con Google» para Dirección, Equipo y Clientes', await page.locator('.g-btn').count() === 3);
  check('portal: acceso de emergencia con contraseña', await page.locator('#portal-pass').count() === (PASS ? 1 : 0));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/portal-acceso.png` });

  // a) alguien del equipo entra con Google → queda pendiente, sin datos
  await entrar(page, nuevo, '#portal-eq');
  check('equipo nuevo → «pendiente de aprobación»', /Solicitud enviada/.test(await page.textContent('#portal-msg').catch(() => '')));
  const s1 = await page.evaluate(() => fetch('/api/session').then((r) => r.json()));
  check('pendiente: sin sesión', s1.authenticated === false);
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/portal-pendiente.png` });

  // b) Dirección entra con Google → control total, ve la solicitud
  await entrar(page, DIR, '#portal-dir');
  await enVivo(page);
  check('Dirección: sesión Google en vivo', /Dirección$/.test(await page.textContent('#who')), await page.textContent('#who'));
  check('Dirección: aviso de solicitudes en la barra', await page.isVisible('#eq-badge'));
  await shootAll('live');
  await page.goto(`${URL0}/#equipo`, { waitUntil: 'networkidle' }); await enVivo(page);
  check('Equipo: solicitud del nuevo usuario visible', await page.locator(`[data-eq="aprobar"][data-email="${nuevo}"]`).count() === 1);
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-equipo-solicitud.png`, fullPage: true });
  await page.selectOption(`select[data-eq-pend="${nuevo}"]`, 'tecnico');
  await page.click(`[data-eq="aprobar"][data-email="${nuevo}"]`);
  await page.waitForSelector(`select[data-eq-rol="${nuevo}"]`, { timeout: 15000 });
  check('Dirección aprueba con rol Técnico', (await page.inputValue(`select[data-eq-rol="${nuevo}"]`)) === 'tecnico');
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-equipo-aprobado.png`, fullPage: true });

  // v1.5 · Dirección: obra nueva, parte diario, mod, coste, almacén, Excel, IA, certificación, presupuesto → obra
  await page.goto(`${URL0}/#obras`, { waitUntil: 'networkidle' }); await enVivo(page);
  const cod = 'V' + String(Date.now()).slice(-5);
  await page.click('[data-obra-nueva]');
  await page.fill('#ob-cod', cod); await page.fill('#ob-tit', 'Obra de verificación'); await page.fill('#ob-ini', '2026-11-02');
  await page.fill('#ob-imp', '30.000'); await page.fill('#ob-jor', '30'); await page.fill('#ob-mat', '8000');
  await page.click('#obra-form button[type="submit"]');
  await page.waitForFunction((c) => document.querySelector('.obra-hero') && document.querySelector('.obra-hero').textContent.includes(c), cod, { timeout: 15000 });
  check('Obras: Dirección abre una obra con código y cuadrilla', /13 nov/.test(await page.textContent('.obra-hero')), 'fin calculado 13 nov (10 días con 2+1)');
  const cajas = page.locator('#parte-form input[name="op"]');
  check('Obras: parte diario con operarios', await cajas.count() >= 3, String(await cajas.count()));
  await cajas.nth(0).check(); await cajas.nth(1).check();
  await page.click('#parte-form button[type="submit"]');
  await page.waitForFunction(() => /2 de 30 jornadas/.test(document.querySelector('.obra-hero').textContent), null, { timeout: 15000 });
  check('Obras: el parte suma avance (2 de 30 jornadas)', true);
  await page.click('[data-obra-tab="pres"]'); await page.fill('#vf-imp', '27.000'); await page.fill('#vf-jor', '27'); await page.fill('#vf-mot', 'Medición real'); await page.click('#version-form button[type="submit"]');
  await page.waitForFunction(() => /mod 1/.test(document.querySelector('.obra-hero').textContent), null, { timeout: 15000 });
  check('Obras: modificación «mod 1» manda y recalcula', /27\.000/.test(await page.textContent('.obra-hero')));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-obra-mod.png`, fullPage: true });
  await page.click('[data-obra-tab="costes"]'); await page.fill('#co-con', 'Sacos de mortero'); await page.fill('#co-imp', '250'); await page.click('#coste-obra-form button[type="submit"]');
  await page.waitForFunction(() => /Sacos de mortero/.test(document.getElementById('view').textContent), null, { timeout: 15000 });
  check('Obras: factura de material a la obra', true);
  await page.click('[data-obra-tab="cert"]'); await page.fill('#ce-imp', '10.000'); await page.click('#cert-form button[type="submit"]');
  await page.waitForSelector('[data-cert-estado="enviada"]', { timeout: 15000 }); await page.click('[data-cert-estado="enviada"]');
  await page.waitForSelector('.certs li', { timeout: 15000 }); await page.waitForTimeout(400);
  check('Certificación creada y enviada al cliente', /Enviada al cliente/.test(await page.textContent('.certs')));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-obra-certificacion.png`, fullPage: true });
  // Costes: KPIs, pegar desde Excel e IA
  await page.goto(`${URL0}/#costes`, { waitUntil: 'networkidle' }); await enVivo(page);
  check('Costes: KPIs de indirecto y margen necesario', /Margen directo necesario/i.test(await page.textContent('#view')));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-costes-resumen.png`, fullPage: true });
  await page.click('[data-costes-tab="ingesta"]');
  await page.fill('#excel-txt', 'Fecha\tConcepto\tProveedor\tImporte\tTipo\tCategoría\tObra\tPeriodicidad\n01/11/2026\tSeguro de convenio\tAseguradora\t900\tindirecto\tseguro\t\tanual\n15/11/2026\tGasolina noviembre\tEstación\t1.240,50\tdirecto\tgasolina\t' + cod + '\tpuntual');
  await page.click('#excel-form button[type="submit"]'); await page.waitForSelector('[data-excel-guardar]');
  check('Excel: 2 filas válidas en la previsualización', (await page.locator('#view tr.err').count()) === 0);
  await page.click('[data-excel-guardar]'); await page.waitForFunction(() => !document.querySelector('[data-excel-guardar]'), null, { timeout: 15000 });
  check('Excel: lote importado', true);
  await page.setInputFiles('#ia-file', { name: 'factura.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 prueba R4') });
  await page.click('#ia-form button[type="submit"]'); await page.waitForSelector('[data-ia-guardar]', { timeout: 20000 });
  check('IA: lee la factura (proveedor y base imponible)', /Morteros Técnicos Baleares/.test(await page.textContent('.ia-previa')));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-costes-ingesta.png`, fullPage: true });
  await page.click('[data-ia-guardar]'); await page.waitForFunction(() => !document.querySelector('[data-ia-guardar]'), null, { timeout: 15000 });
  // Almacén: salida a obra
  await page.goto(`${URL0}/#almacen`, { waitUntil: 'networkidle' }); await enVivo(page);
  await page.selectOption('#mv-art', { index: 1 }); await page.fill('#mv-can', '2'); await page.selectOption('#mv-obra', { label: cod + ' · Obra de verificación' });
  await page.click('#mov-form button[type="submit"]'); await page.waitForTimeout(800);
  check('Almacén: salida de material a la obra', new RegExp(cod).test(await page.textContent('#view')));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-almacen.png`, fullPage: true });
  // v1.6 · Presupuesto R4: serie R4-AANNN, partida de la base, cantidad 3x3,20, ajuste → guardar → aceptar → obra
  await page.goto(`${URL0}/#presupuestos`, { waitUntil: 'networkidle' }); await enVivo(page);
  await page.click('[data-p-nuevo]'); await page.waitForSelector('#pp-titulo');
  check('Presupuesto nuevo propone la serie R4-AANNN', /^R4-\d{5}$/.test(await page.inputValue('#pp-codigo')), await page.inputValue('#pp-codigo'));
  await page.fill('#pp-titulo', 'Mecanovigas verificación');
  await page.click('[data-p-buscar="0"]'); await page.fill('#pp-bq', 'mecanoviga');
  await page.waitForSelector('[data-p-pick]', { timeout: 15000 }); await page.click('[data-p-pick] >> nth=0');
  await page.fill('#pl-cant-0-0', '3x3,20'); await page.fill('[data-pl="0.0"][data-k="precio"]', '95'); await page.fill('[data-pd="ajuste_pct"]', '20');
  check('Presupuesto: 3x3,20 × 95 € = PEM 912,00 € y +20 % de ajuste = 182,40 €', /912,00/.test(await page.textContent('#pt-pem')) && /182,40/.test(await page.textContent('#pt-aj')), [await page.textContent('#pt-pem'), await page.textContent('#pt-aj')].join(' · '));
  check('Presupuesto: GG 9 % y BI 15 % por defecto al final (base 1.357,06 €)', /98,50/.test(await page.textContent('#pt-gg')) && /164,16/.test(await page.textContent('#pt-bi')) && /1\.?357,06/.test(await page.textContent('#pt-base')), [await page.textContent('#pt-gg'), await page.textContent('#pt-bi'), await page.textContent('#pt-base')].join(' · '));
  check('Presupuesto: IVA 21 % y total en letras', /1\.?642,04/.test(await page.textContent('#pt-total')) && /MIL SEISCIENTOS CUARENTA Y DOS EUROS CON CUATRO CÉNTIMOS/.test(await page.textContent('#pt-letras')), await page.textContent('#pt-letras'));
  await page.click('.pp-barra [data-p-guardar]'); await page.waitForSelector('[data-p-estado="aceptado"]', { timeout: 15000 });
  const serieP = (await page.textContent('.pp-b-serie')).trim();
  check('Presupuesto guardado con su nº de serie', /^R4-\d{5}$/.test(serieP), serieP);
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-presupuesto.png`, fullPage: true });
  await page.click('[data-p-estado="aceptado"]'); await page.waitForSelector(`[data-go-obra]`, { timeout: 15000 });
  check('Presupuesto aceptado → obra abierta con el mismo nº', /Aceptado/.test(await page.textContent('#view')) && new RegExp('Ver obra ' + serieP).test(await page.textContent('#view')));
  // Mediciones del arquitecto (Excel con el formato de R4) → presupuesto con capítulos, partidas y mediciones
  await page.click('[data-p-tab="importar"]'); await page.setInputFiles('#p-imp-med-file', 'tests/fixtures/mediciones_ejemplo.xls');
  await page.waitForSelector('#p-imp-med-form', { timeout: 15000 });
  check('Importar Excel de mediciones: 3 capítulos y 5 partidas', /Capítulos\s*3/.test(await page.textContent('.pp-kpis')) && /Partidas\s*5/.test(await page.textContent('.pp-kpis')), (await page.textContent('.pp-kpis')).replace(/\s+/g, ' '));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-importar-mediciones.png`, fullPage: true });
  await page.click('#p-imp-med-form button[type="submit"]'); await page.waitForSelector('.pp-cap', { timeout: 15000 });
  check('Presupuesto desde mediciones: PEM 3.908,62 €', /3\.?908,62/.test(await page.textContent('#pt-pem')), await page.textContent('#pt-pem'));
  await page.click('[data-p-lin-det="1.0"]'); await page.waitForSelector('.pp-med');
  check('Mediciones con % de incremento', await page.locator('.pp-pct').count() === 1);
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-presupuesto-mediciones.png`, fullPage: true });
  await page.click('.pp-barra [data-p-doc]'); await page.waitForSelector('#r4-doc .hoja');
  const docTxt = await page.textContent('#r4-doc .hoja');
  check('Documento R4: logo, serie, resumen de capítulos y total en letras', /RESUMEN DE CAPÍTULOS/.test(docTxt) && /CINCO MIL OCHOCIENTOS SESENTA Y CUATRO EUROS CON CUARENTA Y NUEVE CÉNTIMOS/.test(docTxt) && /Presupuesto de ejecución por contrata/.test(docTxt) && await page.evaluate(() => { const i = document.querySelector('#r4-doc .d-cab img'); return i.complete && i.naturalWidth > 0; }));
  await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/live-documento-r4.png` });
  await page.emulateMedia({ media: 'print' }); await page.pdf({ path: `${OUT}/live-documento-r4.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true }); await page.emulateMedia({ media: 'screen' });
  await page.click('[data-pdoc-close]');
  // Libro de precios de la construcción (edición anual) → base de partidas
  await page.click('[data-p-tab="importar"]'); await page.setInputFiles('#p-imp-lib-file', 'tests/fixtures/libro_ejemplo.xlsx');
  await page.waitForSelector('[data-p-imp-lib-ok]'); await page.fill('#p-lib-anio', '2027'); await page.click('[data-p-imp-lib-ok]');
  await page.waitForSelector('[data-p-ref="2027"]', { timeout: 15000 }); await page.waitForFunction(() => /EHR010/.test((document.getElementById('pp-base-res') || {}).textContent || ''), null, { timeout: 15000 });
  check('Libro de la construcción 2027 importado y consultable', true);
  await page.waitForSelector('[data-p-cap]', { timeout: 15000 });
  check('Libro: navegación por capítulos y subcapítulos', await page.locator('.pp-capb').count() >= 2, String(await page.locator('.pp-capb').count()));
  await page.click('.pp-capb >> nth=0'); await page.waitForFunction(() => /MO \d/.test((document.getElementById('pp-base-res') || {}).textContent || ''), null, { timeout: 15000 });
  check('Libro: cada partida con su desglose (mano de obra, materiales…)', await page.locator('#pp-base-res details').count() >= 1);
  // presupuesto con una partida del libro: precio directo en el documento, desglose consultable en la plataforma
  await page.click('[data-p-tab="lista"]'); await page.click('[data-p-nuevo]'); await page.fill('#pp-titulo', 'Presupuesto con libro');
  await page.click('[data-p-buscar="0"]'); await page.selectOption('#pp-bf', 'libro'); await page.fill('#pp-bq', 'EHR010');
  await page.waitForSelector('[data-p-pick]', { timeout: 15000 }); await page.click('[data-p-pick] >> nth=0');
  await page.fill('#pl-cant-0-0', '10'); await page.waitForSelector('.pp-desg');
  check('Partida del libro: desglose visible en el editor', /Mano de obra/.test(await page.textContent('.pp-desg')) && /Materiales/.test(await page.textContent('.pp-desg')));
  await page.click('.pp-barra [data-p-guardar]'); await page.waitForSelector('[data-p-estado="enviado"]', { timeout: 15000 });
  await page.click('[data-p-lin-det="0.0"]'); await page.waitForSelector('.pp-desg', { timeout: 15000 });
  check('Partida del libro: el desglose se guarda con el presupuesto', /Precio directo/.test(await page.textContent('.pp-desg')));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-partida-libro-desglose.png`, fullPage: true });
  await page.click('.pp-barra [data-p-doc]'); await page.waitForSelector('#r4-doc .hoja');
  check('Documento: precio directo, sin desglose', !/Mano de obra|Descompuesto/.test(await page.textContent('#r4-doc .hoja')));
  await page.click('[data-pdoc-close]');
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-base-libro.png`, fullPage: true });
  await page.goto(`${URL0}/#planning`, { waitUntil: 'networkidle' }); await enVivo(page);
  check('Planning: barras de obras', await page.locator('.gantt .gb').count() >= 2, String(await page.locator('.gantt .gb').count()));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-planning.png`, fullPage: true });
  await page.goto(`${URL0}/#mi-jornada`, { waitUntil: 'networkidle' }); await enVivo(page);
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-mi-jornada-direccion.png`, fullPage: true });

  // v1.9 en vivo · Dirección: teléfono para ATLAS, agenda, tareas, solicitud → visita → presupuesto → obra pendiente, subcontrata, parada y ampliación
  {
    const txt = async (sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
    const toast = async () => (await page.textContent('#toast')).trim();
    const vivo = async (h) => { await page.goto(`${URL0}/#${h}`, { waitUntil: 'networkidle' }); await enVivo(page); await page.waitForTimeout(250); };
    const foto = async (n, full = true) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${n}.png`, fullPage: full }); };
    await vivo('equipo');
    await page.fill(`.eq-tel[data-eq-tel="${DIR}"]`, '600 000 001'); await page.press(`.eq-tel[data-eq-tel="${DIR}"]`, 'Tab');
    await page.waitForFunction(() => /WhatsApp|teléfono|guardado/i.test(document.getElementById('toast').textContent), null, { timeout: 15000 }).catch(() => {});
    await vivo('equipo');
    check('v1.9 Equipo: el WhatsApp de cada persona se guarda (así ATLAS sabe quién le escribe)', (await page.inputValue(`.eq-tel[data-eq-tel="${DIR}"]`)).replace(/\D/g, '').endsWith('600000001'), await page.inputValue(`.eq-tel[data-eq-tel="${DIR}"]`));

    await vivo('mi-jornada'); await page.click('[data-j-tab="agenda"]'); await page.waitForSelector('.ag-grid');
    await page.click('.ag-barra [data-ag-nueva]'); await page.waitForSelector('#ag-modal:not([hidden])');
    await page.fill('#ag-titulo', 'Visita de verificación'); await page.fill('#ag-form [name=hora]', '10:15'); await page.fill('#ag-form [name=lugar]', 'C/ Prueba 1, Palma');
    await page.click('#ag-form button[type=submit]'); await page.waitForSelector('.ag-sem .ag-ev:has-text("Visita de verificación")', { timeout: 15000 });
    await page.reload({ waitUntil: 'networkidle' }); await enVivo(page); await page.waitForSelector('.ag-hoy', { timeout: 15000 });   // recarga completa: lo que se ve viene de la base de datos
    check('v1.9 Mi jornada: la cita de hoy sale en «Mi agenda de hoy»', /10:15/.test(await txt('.ag-hoy')) && /Visita de verificación/.test(await txt('.ag-hoy')));
    await page.click('[data-j-tab="agenda"]'); await page.waitForSelector('.ag-grid');
    check('v1.9 Agenda: la cita queda guardada en la base de datos (sigue tras recargar)', (await page.locator('.ag-sem .ag-ev:has-text("Visita de verificación")').count()) === 1);
    await foto('live-v19-agenda');
    await page.click('.ag-sem .ag-ev:has-text("Visita de verificación")'); await page.waitForSelector('#ag-modal:not([hidden])');
    await page.click('[data-ag-estado="hecha"]'); await page.waitForSelector('.ag-sem .ag-ev.hecha:has-text("Visita de verificación")', { timeout: 15000 });
    check('v1.9 Agenda: cita marcada como hecha', true);
    await page.click('[data-j-tab="tareas"]'); await page.waitForSelector('.tarea-form');
    const obraV = await page.$$eval('.tarea-form [name=obra_id] option', (os, c) => (os.find((o) => o.textContent.startsWith(c + ' ')) || {}).value, cod);
    await page.selectOption('.tarea-form [name=obra_id]', obraV); await page.fill('.tarea-form [name=texto]', 'Llevar dos borriquetas'); await page.fill('.tarea-form [name=fecha_limite]', '2026-12-31');
    await page.click('.tarea-form button[type=submit]'); await page.waitForSelector('.tarea:has-text("Llevar dos borriquetas")', { timeout: 15000 });
    check('v1.9 Tareas: tarea nueva en la obra de verificación', new RegExp(cod).test(await txt('.tareas-g:has-text("Llevar dos borriquetas")')));
    await foto('live-v19-tareas');
    await page.check('.tarea:has-text("Llevar dos borriquetas") input[type=checkbox]'); await page.waitForSelector('.tareas-h', { timeout: 15000 });
    check('v1.9 Tareas: hecha → pasa a las hechas', (await page.locator('.tareas-g .tarea:has-text("Llevar dos borriquetas")').count()) === 0 && /1 hecha/.test(await txt('.tareas-h summary')));

    // solicitud real de la bandeja: se acepta → visita → presupuesto → aceptado → obra pendiente de inicio → planificada
    await vivo('mission-control');
    const sid = await page.$eval('.sol.nueva', (e) => e.id), S = '#' + sid, tituloSol = await txt(`${S} h3`);
    check('v1.9 Mission Control: solicitudes reales con contacto y recorrido', (await page.locator('.sol').count()) >= 1 && (await page.locator(`${S} .sol-contacto a`).count()) >= 1 && (await page.locator(`${S} .sol-pasos li`).count()) === 5, tituloSol);
    await page.click(`${S} [data-sol="aceptar"]`); await page.waitForSelector(`${S} [data-sol="visita"]`, { timeout: 15000 });
    await page.click(`${S} [data-sol="visita"]`); await page.waitForSelector('#ag-modal:not([hidden])');
    await page.click('#ag-form button[type=submit]'); await page.waitForFunction((s) => /Visita agendada/.test(document.querySelector(s + ' .sol-estado').textContent), S, { timeout: 15000 });
    check('v1.9 Solicitud: se acepta y se agenda la visita desde la tarjeta', true, await txt(`${S} .sol-estado`));
    await page.click(`${S} [data-sol="presupuestar"]`); await page.waitForSelector('#pp-titulo');
    check('v1.9 Solicitud: «Presupuestar» lleva el título y el cliente al presupuesto nuevo', (await page.inputValue('#pp-titulo')) === tituloSol && (await page.inputValue('[data-pd="cliente_id"]')) !== '');
    await page.click('[data-p-lin-add="0"]'); await page.fill('[data-pl="0.0"][data-k="descripcion"]', 'Reparación de viga'); await page.fill('[data-pl="0.0"][data-k="cantidad"]', '10'); await page.fill('[data-pl="0.0"][data-k="precio"]', '100');
    await page.click('.pp-acciones [data-p-guardar]'); await page.waitForSelector('[data-p-estado="aceptado"]', { timeout: 15000 });
    const serieS = (await page.textContent('.pp-b-serie')).trim();
    await vivo('mission-control');
    check('v1.9 Solicitud: con el presupuesto en borrador dice «pendiente de emitir»', new RegExp(serieS + ' · pendiente de emitir').test(await txt(`${S} .sol-estado`)), await txt(`${S} .sol-estado`));
    await page.click(`${S} [data-sol="emitido"]`); await page.waitForSelector(`${S} [data-sol="pres-ok"]`, { timeout: 15000 });
    await foto('live-v19-mission-control');
    await page.click(`${S} [data-sol="pres-ok"]`); await page.click(`${S} [data-sol="pres-ok"]`);
    await page.waitForFunction((s) => !document.querySelector(s), S, { timeout: 15000 });
    check('v1.9 Solicitud: presupuesto aceptado → obra en «pendientes de inicio», sin planificar', new RegExp(serieS).test(await txt('#mc-pend')) && /Sin planificar/.test(await txt(`#mc-pend li:has-text("${serieS}")`)), await toast());
    await vivo('planning');
    const filaSin = `.plan-sin li:has-text("${serieS}")`;
    check('v1.9 Planning: la obra aceptada espera en «Pendientes de planificar»', (await page.locator(filaSin).count()) === 1);
    await page.fill(`${filaSin} [name=fecha_inicio]`, '2027-01-11'); await page.click(`${filaSin} button[type=submit]`);
    await page.waitForFunction((c) => [...document.querySelectorAll('.gantt .gl')].some((e) => e.textContent.includes(c)), serieS, { timeout: 15000 });
    check('v1.9 Planning: con fecha y cuadrilla entra en el planning', (await page.locator(filaSin).count()) === 0);

    // obra por subcontrata, fin por contrato y parada
    await vivo('obras'); await page.click('[data-obras-filtro="todas"]'); await page.click(`.obra-row:has-text("${cod}")`); await page.waitForTimeout(250);
    await page.click('.seg [data-obra-tab="costes"]'); await page.waitForSelector('#sub-form');
    await page.click('[data-sub-ej="subcontrata"]'); await page.fill('#sb-nom', 'Subcontrata de verificación'); await page.fill('#sb-imp', '5.000'); await page.check('#sub-form [name=subcontrata_material][value=si]');
    await page.click('#sub-form button[type=submit]'); await page.waitForSelector('.kpis-mini .kpi.sub', { timeout: 15000 });
    check('v1.9 Obras: ejecutada por subcontrata con lo que cobra (5.000 €) y recuadro propio', /5\.?000/.test(await txt('.kpis-mini .kpi.sub')) && /Subcontrata de verificación/.test(await txt('.obra-hero')), await txt('.kpis-mini .kpi.sub'));
    await foto('live-v19-obra-subcontrata');
    await page.click('.seg [data-obra-tab="datos"]'); await page.fill('#ob-fin', '2027-01-02'); await page.click('#obra-form button[type="submit"]');
    await page.waitForFunction(() => /2 ene/.test(document.querySelector('.obra-hero').textContent), null, { timeout: 15000 });
    check('v1.9 Obras: fin por contrato a mano (2 de enero)', /Fin por contrato/i.test(await txt('.obra-hero')));
    await page.click('.obra-hero [data-obra-parar]'); await page.fill('#parar-form [name=motivo]', 'Falta la licencia'); await page.click('#parar-form button[type=submit]');
    await page.waitForSelector('.obra-hero .obra-parada', { timeout: 15000 });
    check('v1.9 Obras: obra parada con su motivo', /Falta la licencia/.test(await txt('.obra-hero .obra-parada')));
    await vivo('planning');
    const barra = `.gantt .gr:has(.gl:has-text("${cod}")) .gb`;
    check('v1.9 Planning: la subcontrata parada sale en naranja con su marca violeta', /est-parada/.test(await page.getAttribute(barra, 'class')) && /ej-subcontrata/.test(await page.getAttribute(barra, 'class')));
    await foto('live-v19-planning');
    await page.click(barra); await page.waitForSelector('#plan-det'); await page.click('#plan-det [data-obra-reanudar]');
    await page.waitForFunction((c) => { const gl = [...document.querySelectorAll('.gantt .gl')].find((e) => e.textContent.includes(c)), b = gl && gl.parentElement.querySelector('.gb'); return !!b && /est-en_curso|est-planificada/.test(b.className); }, cod, { timeout: 15000 });
    check('v1.9 Planning: «Reanudar obra» desde la barra', /181, 140, 255/.test(await page.$eval(barra, (e) => getComputedStyle(e).backgroundImage)));

    // ampliación del presupuesto aceptado antes (serieP)
    await vivo('presupuestos'); await page.click(`#p-lista .pp-row:has-text("${serieP}")`); await page.waitForSelector('[data-p-amp]', { timeout: 15000 });
    await page.click('[data-p-amp]'); await page.waitForSelector('.pp-copia');
    check('v1.9 Ampliación: nº ligado al original', (await page.inputValue('#pp-codigo')) === serieP + '-A1');
    await page.click('[data-p-lin-add="0"]'); await page.fill('[data-pl="0.0"][data-k="descripcion"]', 'Apuntalamiento no previsto'); await page.fill('[data-pl="0.0"][data-k="cantidad"]', '2'); await page.fill('[data-pl="0.0"][data-k="precio"]', '300');
    await page.click('.pp-acciones [data-p-guardar]'); await page.waitForSelector('[data-p-estado="aceptado"]', { timeout: 15000 });
    check('v1.9 Ampliación: guardada con el nº que pone la base de datos', (await page.textContent('.pp-b-serie')).trim() === serieP + '-A1', await page.textContent('.pp-b-serie'));
    await page.click('[data-p-sub]'); await page.waitForSelector('#r4-doc .r4doc-sub');
    check('v1.9 Subcontrata: documento −20 % sin datos del cliente', /TOTAL A SUBCONTRATAR/.test(await txt('#r4-doc .hoja')) && !/Conforme, el cliente/.test(await txt('#r4-doc .hoja')));
    await page.click('[data-pdoc-close]');
    await page.click('[data-p-estado="aceptado"]'); await page.waitForSelector('[data-go-obra]', { timeout: 15000 });
    await page.click('[data-go-obra]'); await page.waitForSelector('.obra-hero'); await page.click('.seg [data-obra-tab="pres"]'); await page.waitForTimeout(300);
    check('v1.9 Ampliación aceptada: suma a la obra original como extensión', new RegExp('Ampliación ' + serieP + '-A1').test(await txt('#ficha-obra')) && new RegExp(serieP + ' · ext 1').test(await txt('.obra-hero')), (await txt('.obra-hero')).slice(0, 120));
    await foto('live-v19-obra-ampliacion');
  }


  // v1.10 en vivo · Dirección: panel ATLAS con datos reales y Vehículos de punta a punta (alta, km, hecho, factura → Costes, coste anual)
  {
    const txt = async (sel) => (await page.textContent(sel)).replace(/\s+/g, ' ').trim();
    const toast = async () => (await page.textContent('#toast')).trim();
    const n = (sel) => page.locator(sel).count();
    const vivo = async (h) => { await page.goto(`${URL0}/#${h}`, { waitUntil: 'networkidle' }); await enVivo(page); await page.waitForTimeout(250); };
    const foto = async (nombre, full = true) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${nombre}.png`, fullPage: full }); };
    const hecho = async (re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById('toast').textContent), re, { timeout: 15000 }).catch(() => {});
    await vivo('mission-control');
    const nFr = await n('.ac-frente');
    check('v1.10 en vivo: el panel ATLAS lee la base de datos (sin datos de ejemplo) y vigila cada frente', (await n('#atlas-ctl .src.live')) === 1 && nFr === 12 && (await n('.ac-chart .ac-bar')) === 7 && !/datos de ejemplo/.test(await txt('#atlas-ctl'))
      && /respondió a las/.test(await txt('.mc-net')) && (await txt('.ac-num b')) === String(await n('.ac-col.crit .ac-lista > li')), `${nFr} frentes · ${await txt('.ac-frase')}`);
    const resumen = await page.evaluate(() => fetch('/api/r4?op=summary').then((r) => r.json()).then((j) => j.data || j));
    const tablaHoy = Number(await page.evaluate(() => document.querySelector('.ac-tabla tbody tr:last-child td:last-child').textContent));
    const sHoy = resumen.serie_mensajes[13];
    check('v1.10 en vivo: la gráfica sale de la serie de 14 días del servidor', resumen.serie_mensajes.length === 14 && tablaHoy === sHoy.gmail + sHoy.whatsapp && Number(await txt('.ac-chart .v')) === resumen.serie_mensajes.slice(7).reduce((a, d) => a + d.gmail + d.whatsapp, 0), `hoy ${tablaHoy}`);
    await page.waitForTimeout(5200);
    const antes = await txt('#ac-lat');
    await page.click('[data-ac-ref]'); await page.waitForFunction(() => { const e = document.getElementById('ac-lat'); return e && /al día/.test(e.textContent); }, null, { timeout: 15000 }).catch(() => {});
    check('v1.10 en vivo: «actualizado hace N s» corre y «Actualizar» vuelve a leer', /hace \d+ s/.test(antes) && /al día/.test(await txt('#ac-lat')), `${antes} → ${await txt('#ac-lat')}`);
    await foto('live-v110-mission-control');

    await vivo('vehiculos');
    const flota = resumen.vehiculos || [];
    const vencSrv = flota.reduce((a, v) => a + Number(v.vencidos), 0), proxSrv = flota.reduce((a, v) => a + Number(v.proximos), 0);
    check('v1.10 Vehículos en vivo: los avisos los calcula Postgres y coinciden con la demostración (1 vencido · 4 próximos)', flota.length === 3 && vencSrv === 1 && proxSrv === 4 && (await txt('.vh-kpis .kpi:nth-child(2) .v')) === '1' && (await txt('.vh-kpis .kpi:nth-child(3) .v')) === '4'
      && (await n('.vh-avisos li')) === 5 && flota.every((v) => Array.isArray(v.gastos)), `${vencSrv} / ${proxSrv}`);
    const mat = '9' + String(Date.now()).slice(-3) + ' VER';
    await page.click('[data-veh-nuevo]'); await page.fill('#vf-mat', mat); await page.fill('#vf-alias', 'Furgoneta de verificación'); await page.fill('#vf-km', '50.000'); await page.fill('#vf-cond', 'Encargado de verificación');
    await page.fill('#vf-itv', await page.evaluate(() => window.R4.G.addDias(window.R4.G.hoyISO(), 10))); await page.fill('#veh-form [name=seguro_tel]', '900 111 222');
    await page.click('#veh-form button[type=submit]'); await page.waitForSelector(`.vh-hero:has-text("${mat}")`, { timeout: 15000 });
    check('v1.10 Vehículos en vivo: alta guardada con sus 7 avisos de partida y la ITV próxima', (await n('.vh-planes .vh-plan:has-text("Falta el dato")')) === 8 && /Próximo/.test(await txt('.vh-plan.warn:has-text("ITV")')) && /en 10 días/.test(await txt('.vh-plan.warn:has-text("ITV")')), await toast());
    await page.click('.vh-plan:has-text("Aceite y filtro") [data-plan-hecho]'); await page.fill('#veh-hecho-form [name=km]', '40.000'); await page.click('#veh-hecho-form button[type=submit]'); await hecho('Hecho');
    await page.waitForSelector('.vh-plan:has-text("Aceite y filtro") [role="meter"]', { timeout: 15000 });
    check('v1.10 Vehículos en vivo: último cambio de aceite a los 40.000 km → faltan 5.000 km', /faltan 5\.000 km/.test(await txt('.vh-plan:has-text("Aceite y filtro")')), await txt('.vh-plan:has-text("Aceite y filtro")'));
    await page.click('[data-veh-acc="km"]'); await page.fill('#veh-km-form [name=km]', '54.500'); await page.click('#veh-km-form button[type=submit]'); await hecho('Kilómetros');
    await page.waitForSelector('.vh-plan.warn:has-text("Aceite y filtro")', { timeout: 15000 });
    check('v1.10 Vehículos en vivo: al apuntar 54.500 km salta el aviso (faltan 500 km)', /faltan 500 km/.test(await txt('.vh-plan.warn:has-text("Aceite y filtro")')) && /54\.500 km/.test(await txt('.vh-datos')));
    await page.click('.vh-quick [data-veh-tab="gastos"]'); await page.waitForSelector('#veh-gasto-form');
    await page.fill('#veh-gasto-form [name=proveedor]', 'Taller de verificación'); await page.fill('#veh-gasto-form [name=factura]', 'TV-1'); await page.fill('#veh-gasto-form [name=concepto]', 'Cambio de aceite y filtro');
    await page.fill('#veh-gasto-form [name=base]', '289,50'); await page.fill('#veh-gasto-form [name=km]', '54.600'); await page.check('#veh-gasto-form fieldset label:has-text("Aceite y filtro") input');
    await page.click('#veh-gasto-form button[type=submit]'); await hecho('Factura apuntada');
    await page.waitForSelector('.vh-tabla tbody tr:has-text("Cambio de aceite y filtro")', { timeout: 15000 });
    check('v1.10 Vehículos en vivo: factura apuntada (289,50 € · 350,30 € con IVA), con lo que se hizo y en Costes', /289,50/.test(await txt('.vh-tabla tbody tr:first-child')) && /350,30/.test(await txt('.vh-tabla tbody tr:first-child')) && /Aceite y filtro de aceite/.test(await txt('.vh-tabla tbody tr:first-child .vh-chips'))
      && /en Costes/.test(await txt('.vh-tabla tbody tr:first-child')) && /54\.600 km/.test(await txt('.vh-datos')), await txt('.vh-tabla tbody tr:first-child'));
    await page.click('[data-veh-tab="avisos"]'); await page.waitForTimeout(250);
    check('v1.10 Vehículos en vivo: el aceite queda al día tras la factura (faltan 15.000 km)', /Al día/.test(await txt('.vh-plan:has-text("Aceite y filtro")')) && /faltan 15\.000 km/.test(await txt('.vh-plan:has-text("Aceite y filtro")')));
    const enCostes = await page.evaluate(() => fetch('/api/r4?op=summary').then((r) => r.json()).then((j) => (j.data || j).costes));
    check('v1.10 Costes: la factura del taller suma en costes indirectos (categoría Vehículos, sin IVA)', enCostes.some((c) => c.concepto === 'Vehículo ' + mat + ' · Cambio de aceite y filtro' && c.tipo === 'indirecto' && c.categoria === 'vehiculo' && Number(c.importe) === 289.5 && c.documento === 'TV-1'),
      JSON.stringify(enCostes.filter((c) => c.categoria === 'vehiculo')).slice(0, 200));
    await vivo('vehiculos'); await page.click(`.vh-card:has-text("${mat}")`); await page.waitForSelector(`.vh-hero:has-text("${mat}")`);
    check('v1.10 Vehículos en vivo: todo sigue tras recargar (está en la base de datos)', /54\.600 km/.test(await txt('.vh-datos')) && /Encargado de verificación/.test(await txt('.vh-datos')));
    await page.click('[data-veh-vista="coste"]'); await page.waitForTimeout(300);
    check('v1.10 Vehículos en vivo: el coste anual de la flota incluye la factura nueva', new RegExp(mat).test(await txt('.vh-anual')) && /Toda la flota/.test(await txt('.vh-anual')) && (await n('.vh-chart .ac-bar')) >= 2);
    await foto('live-v110-vehiculos-coste');
    await page.click('[data-veh-vista="flota"]'); await page.click(`.vh-card:has-text("${mat}")`); await page.waitForSelector(`.vh-hero:has-text("${mat}")`);
    await foto('live-v110-vehiculos');
    await page.click('[data-veh-tab="gastos"]'); await page.click('.vh-tabla tbody tr:first-child [data-gasto-del]'); await page.click('.vh-tabla tbody tr:first-child [data-gasto-del]'); await hecho('Factura borrada');
    await page.waitForFunction(() => !document.querySelector('.vh-tabla tbody tr'), null, { timeout: 15000 }).catch(() => {});
    const costes = await page.evaluate(() => fetch('/api/r4?op=summary').then((r) => r.json()).then((j) => (j.data || j).costes.map((c) => c.concepto)));
    check('v1.10 Vehículos en vivo: al borrar la factura se va también su apunte en Costes', !costes.some((c) => c.includes(mat)), String(costes.filter((c) => c.includes('Vehículo'))));
    // ajustes de los avisos: en vivo tienen que llegar a la base de datos (el Verifier vio que se perdían en la API)
    await vivo('vehiculos'); await page.click('.vh-ajustes summary'); await page.fill('#veh-cfg-form [name=vehiculos_aviso_km]', '5.000'); await page.uncheck('#veh-cfg-form [name=vehiculos_aviso_wa]');
    await page.click('#veh-cfg-form button[type=submit]'); await hecho('Ajustes guardados');
    const leer = () => page.evaluate(() => fetch('/api/r4?op=summary').then((r) => r.json()).then((j) => { const d = j.data || j; const c = d.vehiculos.find((v) => v.matricula === '2196DEM'); return { km: d.config.vehiculos_aviso_km, wa: d.config.vehiculos_aviso_wa, neum: c.planes.find((p) => p.tipo === 'neumaticos').estado }; }));
    const aj = await leer();
    check('v1.10 Vehículos en vivo: «Ajustes de los avisos» se guarda en la base de datos y recalcula (margen 5.000 km · WhatsApp diario apagado)', aj.km === '5000' && aj.wa === 'false' && aj.neum === 'proximo', JSON.stringify(aj));
    await page.reload({ waitUntil: 'networkidle' }); await enVivo(page); await page.click('.vh-ajustes summary');
    check('v1.10 Vehículos en vivo: los ajustes siguen ahí tras recargar', (await page.inputValue('#veh-cfg-form [name=vehiculos_aviso_km]')) === '5.000' && !(await page.isChecked('#veh-cfg-form [name=vehiculos_aviso_wa]')));
    await page.fill('#veh-cfg-form [name=vehiculos_aviso_km]', '1000'); await page.check('#veh-cfg-form [name=vehiculos_aviso_wa]'); await page.click('#veh-cfg-form button[type=submit]'); await hecho('Ajustes guardados');
    const aj2 = await leer();
    check('v1.10 Vehículos en vivo: margen de vuelta a 1.000 km', aj2.km === '1000' && aj2.wa === 'true' && aj2.neum === 'al_dia', JSON.stringify(aj2));
    await vivo('mi-jornada'); if (await n('[data-j-tab="hoy"]')) { await page.click('[data-j-tab="hoy"]'); await page.waitForTimeout(250); }
    check('v1.10 Mi jornada en vivo: los avisos de vehículos entran en las tareas de hoy', /7350 DEM · Aceite y filtro de aceite/.test(await txt('#view')));
    // 2ª pasada del Verifier: textos libres de 80–290 letras seguidas (alias, proveedor, concepto) llegan a la actividad de Mission Control y a «Coste por año»
    const api = (b) => page.evaluate((x) => fetch('/api/r4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x) }).then((r) => r.json()).then((j) => j.data || j), b);
    const L = (k) => 'Largo'.repeat(60).slice(0, k);
    const idL = Number((await api({ op: 'vehiculo_set', matricula: '9911 LRG', alias: L(80), conductor: L(80), km: 1000 })).id);
    const fac = await api({ op: 'vehiculo_gasto_add', vehiculo_id: idL, tipo: 'taller', proveedor: L(120), factura: L(60), concepto: L(290), base: 100, km: 1000 });
    await page.setViewportSize({ width: 390, height: 844 });
    const sobraEn = async () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await vivo('mission-control'); await page.reload({ waitUntil: 'networkidle' }); await enVivo(page); await page.waitForTimeout(300);   // el alta fue por la API: la página vuelve a leer
    const sMC = await sobraEn(); const enFeed = /LargoLargo/.test(await txt('.feed')); await foto('live-v110-movil-actividad-larga');
    await vivo('vehiculos'); await page.click('.vh-card:has-text("9911 LRG")'); await page.waitForSelector('.vh-hero:has-text("9911 LRG")');
    await page.click('[data-veh-tab="coste"]'); await page.waitForTimeout(300); const sCoste = await sobraEn(); const anio = await txt('.vh-anual tbody tr td:first-child'); await foto('live-v110-movil-coste-largo');
    await page.click('[data-veh-tab="gastos"]'); await page.waitForTimeout(300); const sGastos = await sobraEn();
    check('v1.10 en vivo, móvil: actividad de Mission Control, «Coste por año» y facturas sin desplazamiento horizontal con textos de 80–290 letras seguidas', idL > 0 && fac.ok !== false && enFeed && sMC <= 1 && sCoste <= 1 && sGastos <= 1 && /^\d{4}$/.test(anio),
      `alta ${idL} · en la actividad ${enFeed} · MC ${sMC}px · coste ${sCoste}px · facturas ${sGastos}px · año «${anio}»`);
    await page.setViewportSize({ width: 1440, height: 900 });
    const gL = await page.evaluate((id) => fetch('/api/r4?op=summary').then((r) => r.json()).then((j) => ((j.data || j).vehiculos.find((v) => Number(v.id) === id) || { gastos: [] }).gastos.map((g) => g.id)), idL);
    for (const g of gL) await api({ op: 'vehiculo_gasto_del', id: g });
    const borrado = await api({ op: 'vehiculo_del', id: idL });
    check('v1.10 en vivo: el vehículo de la prueba de textos largos se borra y la flota queda como estaba', borrado.ok !== false && !(await page.evaluate((id) => fetch('/api/r4?op=summary').then((r) => r.json()).then((j) => (j.data || j).vehiculos.some((v) => Number(v.id) === id)), idL)), JSON.stringify(borrado));
  }

  // c) el técnico entra en otro navegador: edita CRM, pero no ve Equipo ni toca ajustes
  const ctxT = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pt = await ctxT.newPage();
  await entrar(pt, nuevo, '#portal-eq'); await enVivo(pt);
  check('Técnico: entra con su rol', /Técnico/.test(await pt.textContent('#who')), await pt.textContent('#who'));
  check('Técnico: «Equipo y accesos» oculto', await pt.locator('#nav [data-id="equipo"]').isHidden());
  const cfg = await pt.evaluate(() => fetch('/api/r4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'set_config', config: { eco_activo: 'true' } }) }).then((r) => r.status));
  check('Técnico: ajustes bloqueados en el servidor (403)', cfg === 403, String(cfg));
  const ajena = await pt.evaluate((d) => fetch('/api/r4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'agenda_set', titulo: 'Cita colada', fecha: '2026-12-15', hora: '10:00', usuario_email: d }) }).then((r) => r.status), DIR);
  const propia = await pt.evaluate(() => fetch('/api/r4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'agenda_set', titulo: 'Visita del técnico', fecha: '2026-12-15', hora: '10:00' }) }).then((r) => r.status));
  check('v1.9 Técnico: apunta en su agenda (200) pero no en la de Dirección (403)', propia === 200 && ajena === 403, `${propia} / ${ajena}`);
  await pt.goto(`${URL0}/#mi-jornada`, { waitUntil: 'networkidle' }); await enVivo(pt); await pt.click('[data-j-tab="agenda"]'); await pt.waitForSelector('.ag-grid');
  await pt.click('.ag-barra [data-ag-nueva]'); await pt.waitForSelector('#ag-modal:not([hidden])');
  check('v1.9 Técnico: en la cita solo puede elegirse a sí mismo', (await pt.locator('#ag-form [name=usuario_email] option').count()) === 1 && await pt.isDisabled('#ag-form [name=usuario_email]'));
  await pt.click('[data-ag-cerrar]');
  check('v1.9 Técnico: ve la agenda de Dirección (la oficina sabe dónde está el jefe)', (await pt.locator('.ag-chip').count()) >= 3);
  // v1.10 · el técnico ve los vehículos y apunta km, pero no lleva las facturas ni da altas
  {
    await pt.goto(`${URL0}/#vehiculos`, { waitUntil: 'networkidle' }); await enVivo(pt); await pt.waitForSelector('.vh-card', { timeout: 15000 });
    const t = async (sel) => (await pt.textContent(sel)).replace(/\s+/g, ' ').trim();
    const datos = await pt.evaluate(() => fetch('/api/r4?op=summary').then((r) => r.json()).then((j) => j.data || j));
    check('v1.10 Técnico: ve los vehículos y sus avisos, sin facturas ni importes', (await pt.locator('.vh-card').count()) >= 3 && (await pt.locator('[data-veh-nuevo]').count()) === 0 && (await pt.locator('[data-veh-tab="gastos"]').count()) === 0
      && (await pt.locator('[data-veh-vista]').count()) === 0 && !/€/.test(await t('.vh-kpis')) && datos.vehiculos.length >= 3 && datos.vehiculos.every((v) => !('gastos' in v)) && datos.permisos.ver_vehiculos === true && datos.permisos.vehiculos === false);
    const vid = datos.vehiculos[0].id, km0 = datos.vehiculos[0].km;
    const st = async (b) => pt.evaluate((x) => fetch('/api/r4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x) }).then((r) => r.status), b);
    const [gasto, alta, km] = [await st({ op: 'vehiculo_gasto_add', vehiculo_id: vid, concepto: 'Colada', base: '1' }), await st({ op: 'vehiculo_set', matricula: '0000 TEC' }), await st({ op: 'vehiculo_km', id: vid, km: String(km0 + 10) })];
    check('v1.10 Técnico: el servidor le deja apuntar km (200) y le niega facturas y altas (403)', gasto === 403 && alta === 403 && km === 200, `${gasto} / ${alta} / ${km}`);
    check('v1.10 Técnico: no ve «Ajustes de los avisos» ni puede cambiar el margen', (await pt.locator('.vh-ajustes').count()) === 0 && (await st({ op: 'set_config', config: { vehiculos_aviso_km: '1' } })) === 403);
  }
  await pt.goto(`${URL0}/#configuracion`, { waitUntil: 'networkidle' });
  await pt.waitForTimeout(650); await pt.screenshot({ path: `${OUT}/live-tecnico.png`, fullPage: true });

  // d) Dirección retira el acceso → el técnico queda fuera en su siguiente acción
  await page.goto(`${URL0}/#equipo`, { waitUntil: 'networkidle' }); await enVivo(page);
  await page.waitForSelector(`[data-eq="bloquear"][data-email="${nuevo}"]`, { timeout: 15000 });
  await page.click(`[data-eq="bloquear"][data-email="${nuevo}"]`);
  check('retirar acceso pide confirmación (dos toques)', /Toca otra vez/.test(await page.textContent(`[data-eq="bloquear"][data-email="${nuevo}"]`)));
  await page.click(`[data-eq="bloquear"][data-email="${nuevo}"]`);
  await page.waitForSelector(`[data-eq="reactivar"][data-email="${nuevo}"]`, { timeout: 15000 });
  check('Dirección retira el acceso', true);
  await pt.evaluate(() => { location.hash = '#crm'; });
  await pt.click('#src-pill').catch(() => {});
  await pt.evaluate(() => fetch('/api/r4?op=summary').then((r) => r.status)).then((st) => check('Técnico bloqueado: 401 inmediato', st === 401, String(st)));
  await pt.reload({ waitUntil: 'networkidle' });
  const sT = await pt.evaluate(() => fetch('/api/session').then((r) => r.json()));
  check('Técnico bloqueado: sesión borrada', sT.authenticated === false);
  await entrar(pt, nuevo, '#portal-eq');
  check('Técnico bloqueado: Google ya no da acceso', /Acceso retirado/.test(await pt.textContent('#portal-msg').catch(() => '')));
  await pt.waitForTimeout(650); await pt.screenshot({ path: `${OUT}/portal-bloqueado.png` });
  await ctxT.close();
  errors.length = 0; // 401/403 de las pruebas negativas son esperados

  // f) Cliente: pide acceso por 03, Dirección lo aprueba con su ficha y da su conformidad en el portal
  const cli = 'cliente.portal@gmail.example';
  const ctxC = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const pc = await ctxC.newPage();
  await entrar(pc, cli, '#portal-cli');
  check('cliente: solicitud pendiente', /Solicitud enviada/.test(await pc.textContent('#portal-msg').catch(() => '')));
  await page.goto(`${URL0}/#equipo`, { waitUntil: 'networkidle' }); await page.reload({ waitUntil: 'networkidle' }); await enVivo(page);
  await page.waitForSelector(`select[data-eq-cli="${cli}"]`, { timeout: 15000 });
  check('Equipo: la solicitud llega marcada como cliente y con su ficha propuesta', /como cliente/.test(await page.textContent('#eq-pend')) && (await page.inputValue(`select[data-eq-cli="${cli}"]`)) !== '');
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-equipo-cliente.png`, fullPage: true });
  await page.click(`[data-eq="aprobar"][data-email="${cli}"]`); await page.waitForTimeout(900);
  await entrar(pc, cli, '#portal-cli'); await pc.waitForSelector('.portal-cli-hola', { timeout: 15000 });
  check('cliente: ve su obra 36 y no la barra de secciones', /Obra 36/.test(await pc.textContent('#view')) && await pc.locator('.side').isHidden());
  const conf = pc.locator('[data-cli-conforme]');
  if (await conf.count()) { await conf.first().click(); await conf.first().click(); await pc.waitForTimeout(900); }
  check('cliente: da su conformidad a la certificación', /Conforme · pendiente de factura/.test(await pc.textContent('#view')));
  await pc.waitForTimeout(650); await pc.screenshot({ path: `${OUT}/live-portal-cliente.png`, fullPage: true });
  const fuga = await pc.evaluate(() => fetch('/api/r4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'coste_add', tipo: 'indirecto', concepto: 'x', importe: 1 }) }).then((r) => r.status));
  check('cliente: no puede tocar costes (403)', fuga === 403, String(fuga));
  const fugaAg = await pc.evaluate(() => Promise.all([{ op: 'agenda_set', titulo: 'x', fecha: '2026-12-15' }, { op: 'tarea_set', texto: 'x' }, { op: 'solicitud_estado', id: 1, accion: 'aceptar' }, { op: 'obra_parar', id: 1 }]
    .map((b) => fetch('/api/r4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.status))));
  check('v1.9 cliente: sin agenda, tareas, solicitudes ni paradas (403)', fugaAg.every((x) => x === 403), fugaAg.join(' '));
  const resumenCli = await pc.evaluate(() => fetch('/api/r4?op=summary').then((r) => r.json()));
  const datosCli = resumenCli.data || resumenCli;
  check('v1.9 cliente: su resumen trae su obra, pero no la agenda, las tareas ni quién la ejecuta', ((datosCli.portal || {}).obras || []).length >= 1 && !('agenda' in datosCli) && !('tareas' in datosCli) && !('agenda_personas' in datosCli) && !/subcontrata|parada_motivo|tareas_pendientes/.test(JSON.stringify(resumenCli)), Object.keys(datosCli).join(',') + ' · ' + ((datosCli.portal || {}).obras || []).length + ' obra(s)');
  await ctxC.close();
  errors.length = 0;

  // e) móvil (Dirección)
  await page.setViewportSize({ width: 390, height: 844 });
  for (const sec of ['mission-control', 'equipo', 'bandeja', 'mi-jornada', 'obras', 'planning', 'costes']) {
    await page.goto(`${URL0}/#${sec}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-movil-${sec}.png`, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`móvil ${sec} sin scroll horizontal`, overflow <= 1, `${overflow}px`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await salir(page);
}
if (PASS) {
  await page.goto(`${URL0}/#acceso`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#portal:not([hidden])');
  await page.click(MOCK_G ? '#portal-pass' : '#portal-dir');
  await page.fill('#login-pass', 'contraseña-mala');
  await page.click('#login-submit');
  await page.waitForSelector('#login-err:not([hidden])');
  check('emergencia: rechaza contraseña incorrecta', (await page.textContent('#login-err')).includes('incorrecta'));
  errors.length = 0;
  await page.fill('#login-pass', PASS);
  await page.click('#login-submit');
  await enVivo(page);
  check('emergencia: Dirección con contraseña en vivo', /emergencia/.test(await page.textContent('#who')));
  if (!MOCK_G) await shootAll('live');
  await page.goto(`${URL0}/#bandeja`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-live-msg]', { timeout: 15000 }).catch(() => {});
  const n = await page.locator('[data-live-msg]').count();
  const firstClient = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-live-msg]')]; return b.length ? b[b.length - 1].dataset.liveMsg : null; });
  if (firstClient) { await page.click(`[data-live-msg="${firstClient}"]`); await page.waitForTimeout(200); }
  check('bandeja lista mensajes reales', n > 0, `${n} mensajes`);
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/live-bandeja-detalle.png`, fullPage: true });
  const editBtn = page.locator('[data-lact="editar"]');
  if (await editBtn.count()) { await editBtn.first().click(); check('formulario de corrección', await page.locator('#edit-form').count() === 1); await page.click('[data-lact="cancelar"]'); }
}

// Guía de implantación: botón ON/OFF, panel y plan
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(`${URL0}/#mission-control`, { waitUntil: 'networkidle' });
if (await page.$('.g-fab')) {
  if ((await page.getAttribute('.g-fab', 'aria-pressed')) !== 'true') await page.click('.g-fab');
  check('guía: se enciende y muestra el panel', !!(await page.waitForSelector('.g-dock', { timeout: 5000 }).catch(() => null)));
  await page.click('[data-g="plan"]');
  check('guía: plan completo con cálculos', !!(await page.waitForSelector('.g-plan .g-out', { timeout: 5000 }).catch(() => null)));
  await page.waitForTimeout(650); await page.screenshot({ path: `${OUT}/guia-plan.png` });
  await page.click('[data-p="cerrar"]'); await page.click('.g-fab');
  check('guía: se apaga', (await page.getAttribute('.g-fab', 'aria-pressed')) === 'false' && !(await page.$('.g-dock')));
} else check('guía: botón presente', false);

check('sin errores de consola', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
writeFileSync(`${OUT}/verify-report.json`, JSON.stringify({ url: URL0, at: new Date().toISOString(), results }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones OK · capturas en ${OUT}/`);
process.exit(failed.length ? 1 : 0);
