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


  // c) el técnico entra en otro navegador: edita CRM, pero no ve Equipo ni toca ajustes
  const ctxT = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pt = await ctxT.newPage();
  await entrar(pt, nuevo, '#portal-eq'); await enVivo(pt);
  check('Técnico: entra con su rol', /Técnico/.test(await pt.textContent('#who')), await pt.textContent('#who'));
  check('Técnico: «Equipo y accesos» oculto', await pt.locator('#nav [data-id="equipo"]').isHidden());
  const cfg = await pt.evaluate(() => fetch('/api/r4', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'set_config', config: { eco_activo: 'true' } }) }).then((r) => r.status));
  check('Técnico: ajustes bloqueados en el servidor (403)', cfg === 403, String(cfg));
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
  await ctxC.close();
  errors.length = 0;

  // e) móvil (Dirección)
  await page.setViewportSize({ width: 390, height: 844 });
  for (const sec of ['equipo', 'bandeja', 'mi-jornada', 'obras', 'planning', 'costes']) {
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
