// npm test  ·  pruebas sin red de la capa Vercel y de los flujos generados
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.R4_PANEL_PASSWORD = 'contraseña-de-prueba';
process.env.R4_API_KEY = 'clave-de-prueba-0123456789';
const auth = await import('../lib/auth.js');
const { buildPayload, actorDe } = await import('../api/r4.js');
const r4 = (await import('../api/r4.js')).default;
const callback = (await import('../api/auth/callback.js')).default;
const google = (await import('../api/auth/google.js')).default;

// Respuesta simulada de Vercel (req/res mínimos)
function fakeRes() {
  const h = {}; let body = '';
  return { statusCode: 200, headers: h, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, end: (b) => { body = b || ''; }, get body() { return body; }, json() { return JSON.parse(body); } };
}

const ahora = () => Math.floor(Date.now() / 1000);
const U = { e: 'ana@r4.es', n: 'Ana', r: 'tecnico', v: 'google' };

test('sesión: token firmado con usuario, caducado y manipulado', () => {
  const tok = auth.sign({ ...U, exp: ahora() + 60 });
  assert.equal(auth.verifyToken(tok).e, 'ana@r4.es');
  assert.equal(auth.verifyToken(tok).r, 'tecnico');
  assert.equal(auth.verifyToken(auth.sign({ ...U, exp: ahora() - 1 })), null);
  assert.equal(auth.verifyToken(tok.slice(0, -2) + 'xx'), null);
  // cambiar el rol dentro del token rompe la firma
  const [body, firma] = tok.split('.');
  const falso = Buffer.from(JSON.stringify({ ...U, r: 'direccion', exp: ahora() + 60 })).toString('base64url');
  assert.equal(auth.verifyToken(falso + '.' + firma), null);
  assert.ok(body.length > 10);
  assert.equal(auth.verifyToken('basura'), null);
});

test('sesión: rotar R4_API_KEY o la contraseña invalida las cookies', () => {
  const tok = auth.sign({ ...U, exp: ahora() + 60 });
  process.env.R4_PANEL_PASSWORD = 'otra-contraseña-distinta';
  assert.equal(auth.verifyToken(tok), null);
  process.env.R4_PANEL_PASSWORD = 'contraseña-de-prueba';
  assert.ok(auth.verifyToken(tok));
});

test('Dirección: lista de cuentas de R4_DIRECCION_EMAILS', () => {
  process.env.R4_DIRECCION_EMAILS = ' Direccion@R4.es, otra@r4.es ,';
  assert.deepEqual(auth.direccionEmails(), ['direccion@r4.es', 'otra@r4.es']);
});

test('CSRF: mismo origen', () => {
  assert.equal(auth.sameOrigin({ headers: { host: 'r4.vercel.app', origin: 'https://r4.vercel.app' } }), true);
  assert.equal(auth.sameOrigin({ headers: { host: 'r4.vercel.app', origin: 'https://malo.example' } }), false);
  assert.equal(auth.sameOrigin({ headers: { host: 'r4.vercel.app' } }), true);
});

test('API: lista blanca de operaciones y saneado', () => {
  assert.deepEqual(buildPayload({ op: 'summary' }), { payload: { op: 'summary' } });
  assert.ok(buildPayload({ op: 'DROP TABLE' }).error);
  assert.ok(buildPayload({ op: 'reenviar_wa', id: 'abc' }).error);
  assert.ok(buildPayload({ op: 'set_etapa', id: 3, etapa: 'inventada' }).error);
  const p = buildPayload({ op: 'set_config', config: { evolution_url: 'https://evo.example', apikey: 'NO-DEBE-PASAR', wa_campos: 'nombre' } }).payload;
  assert.equal(p.config.apikey, undefined);
  assert.equal(p.config.evolution_url, 'https://evo.example');
  assert.ok(buildPayload({ op: 'set_config', config: { evolution_url: 'javascript:alert(1)' } }).error);
  const u = buildPayload({ op: 'update_extraccion', id: 7, extraccion: { nombre: 'Ana', es_cliente: true, raro: 'x' } }).payload;
  assert.deepEqual(u.extraccion, { nombre: 'Ana' });
  assert.equal(buildPayload({ op: 'set_etapa', id: 2, etapa: 'perdido', motivo: 'Precio' }).payload.motivo, 'Precio');
  assert.ok(buildPayload({ op: 'update_inmueble', id: 4, anio_construccion: '68' }).error);
  assert.ok(buildPayload({ op: 'update_inmueble', id: 4, iee_fecha: '01/02/2020' }).error);
  assert.deepEqual(buildPayload({ op: 'update_inmueble', id: 4, anio_construccion: '1968', iee_fecha: '2017-05-02', tipo_estructura: 'Viguetas' }).payload,
    { op: 'update_inmueble', id: 4, anio_construccion: '1968', iee_fecha: '2017-05-02', tipo_estructura: 'Viguetas' });
  assert.deepEqual(buildPayload({ op: 'usuario_set', email: ' Luis@R4.es ', rol: 'comercial', estado: 'activo' }).payload,
    { op: 'usuario_set', email: 'luis@r4.es', rol: 'comercial', estado: 'activo' });
  assert.ok(buildPayload({ op: 'usuario_set', email: 'luis@r4.es', rol: 'superadmin' }).error);
  assert.ok(buildPayload({ op: 'usuario_set', email: 'no-es-email', estado: 'activo' }).error);
  assert.ok(buildPayload({ op: 'usuario_set', email: 'luis@r4.es' }).error);
  assert.ok(buildPayload({ op: 'auth_login', email: 'x@y.z', direccion: true }).error, 'auth_login no se puede llamar desde el navegador');
});

test('API: el actor sale de la sesión firmada, nunca del cuerpo', async () => {
  assert.deepEqual(actorDe({ e: 'ana@r4.es', r: 'tecnico', v: 'google' }), { email: 'ana@r4.es', rol: 'tecnico', via: 'google' });
  assert.deepEqual(actorDe({ e: 'direccion', r: 'direccion', v: 'password' }), { email: '', rol: 'direccion', via: 'password' });
  const enviados = [];
  globalThis.fetch = async (url, o) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 }); };
  const res = fakeRes();
  await r4({ method: 'POST', headers: { host: 'r4.test', cookie: 'r4_session=' + encodeURIComponent(auth.sign({ ...U, exp: ahora() + 60 })) },
    body: { op: 'set_etapa', id: 3, etapa: 'visita', actor: { email: 'jefe@r4.es', via: 'password' } } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(enviados[0].actor, { email: 'ana@r4.es', rol: 'tecnico', via: 'google' });
});

test('API: si Dirección retira el acceso, la sesión se cierra (401 + cookie borrada)', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, auth: false, error: 'acceso pendiente o retirado por Dirección' }), { status: 200 });
  const res = fakeRes();
  await r4({ method: 'GET', url: '/api/r4?op=summary', query: { op: 'summary' }, headers: { host: 'r4.test', cookie: 'r4_session=' + encodeURIComponent(auth.sign({ ...U, exp: ahora() + 60 })) } }, res);
  assert.equal(res.statusCode, 401);
  assert.match(res.headers['set-cookie'], /r4_session=;.*Max-Age=0/);
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, forbidden: true, error: 'tu rol es de solo lectura' }), { status: 200 });
  const res2 = fakeRes();
  await r4({ method: 'POST', headers: { host: 'r4.test', cookie: 'r4_session=' + encodeURIComponent(auth.sign({ ...U, exp: ahora() + 60 })) }, body: { op: 'reenviar_wa', id: 1 } }, res2);
  assert.equal(res2.statusCode, 403);
});

test('Google OAuth: redirección con state y callback que abre sesión solo si Dirección aprobó', async () => {
  process.env.GOOGLE_CLIENT_ID = 'cliente-prueba.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'secreto-prueba';
  process.env.R4_DIRECCION_EMAILS = 'jefe@r4.es';
  const r1 = fakeRes();
  google({ url: '/api/auth/google?tipo=cliente', headers: { host: 'r4.test', 'x-forwarded-proto': 'https' } }, r1);
  assert.equal(r1.statusCode, 302);
  const loc = new URL(r1.headers.location);
  assert.equal(loc.host, 'accounts.google.com');
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://r4.test/api/auth/callback');
  assert.equal(loc.searchParams.get('scope'), 'openid email profile');
  const state = loc.searchParams.get('state');
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  const cookieState = String(r1.headers['set-cookie']).match(/r4_oauth_state=([^;]+)/)[1];
  const [st0, verifier, tipoSol] = cookieState.split('.');
  assert.equal(tipoSol, 'cliente', 'la puerta del portal viaja en el state');
  assert.equal(st0, state);
  assert.equal(auth.challengeDe(verifier), loc.searchParams.get('code_challenge'), 'PKCE S256');

  // state distinto → error, sin llamar a Google
  const r2 = fakeRes();
  await callback({ url: '/api/auth/callback?code=c&state=otro', headers: { host: 'r4.test', 'x-forwarded-proto': 'https', cookie: 'r4_oauth_state=' + cookieState } }, r2);
  assert.equal(r2.headers.location, 'https://r4.test/?acceso=error');

  const simula = (email, estado, rol, aud = process.env.GOOGLE_CLIENT_ID, emailBD) => {
    const llamadas = [];
    globalThis.fetch = async (url, o) => {
      url = String(url); llamadas.push(url);
      if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) return new Response(JSON.stringify({ aud, iss: 'https://accounts.google.com', email, email_verified: 'true', name: 'Nombre', exp: String(ahora() + 300) }));
      if (url.startsWith('https://oauth2.googleapis.com/token')) { assert.equal(new URLSearchParams(String(o.body)).get('code_verifier'), verifier); return new Response(JSON.stringify({ id_token: 'idt' })); }
      const b = JSON.parse(o.body); llamadas.push(b);
      return new Response(JSON.stringify({ ok: true, email: emailBD || b.email, nombre: 'Nombre', rol, estado }));
    };
    return llamadas;
  };
  const req = { url: '/api/auth/callback?code=c&state=' + state, headers: { host: 'r4.test', 'x-forwarded-proto': 'https', cookie: 'r4_oauth_state=' + cookieState } };

  let ll = simula('nuevo@gmail.com', 'pendiente', 'pendiente'); let r = fakeRes(); await callback(req, r);
  assert.equal(r.headers.location, 'https://r4.test/?acceso=pendiente');
  assert.equal(ll.find((x) => typeof x === 'object').direccion, false);
  assert.equal(ll.find((x) => typeof x === 'object').solicitud, 'cliente');
  assert.ok(!String(r.headers['set-cookie']).includes('r4_session=ey'));

  ll = simula('jefe@r4.es', 'activo', 'direccion'); r = fakeRes(); await callback(req, r);
  assert.equal(ll.find((x) => typeof x === 'object').direccion, true, 'R4_DIRECCION_EMAILS marca Dirección');
  assert.equal(r.headers.location, 'https://r4.test/#mission-control');
  const cookie = r.headers['set-cookie'].find((c) => c.startsWith('r4_session='));
  const sesion = auth.verifyToken(decodeURIComponent(cookie.split(';')[0].slice('r4_session='.length)));
  assert.deepEqual([sesion.e, sesion.r, sesion.v], ['jefe@r4.es', 'direccion', 'google']);

  simula('bloq@gmail.com', 'bloqueado', 'tecnico'); r = fakeRes(); await callback(req, r);
  assert.equal(r.headers.location, 'https://r4.test/?acceso=bloqueado');

  simula('jefe@r4.es', 'activo', 'direccion', 'otro-cliente'); r = fakeRes(); await callback(req, r);
  assert.equal(r.headers.location, 'https://r4.test/?acceso=error', 'token emitido para otra app');

  simula('jefe@r4.es', 'activo', 'direccion', undefined, 'otro@r4.es'); r = fakeRes(); await callback(req, r);
  assert.equal(r.headers.location, 'https://r4.test/?acceso=error', 'la BD devuelve otro email');
});

test('sesión: R4_SESSION_SECRET separa la firma de R4_API_KEY', () => {
  const tok = auth.sign({ ...U, exp: ahora() + 60 });
  process.env.R4_SESSION_SECRET = 'x'.repeat(40);
  assert.equal(auth.verifyToken(tok), null, 'con secreto propio, los tokens anteriores dejan de valer');
  const tok2 = auth.sign({ ...U, exp: ahora() + 60 });
  process.env.R4_API_KEY = 'otra-clave-de-prueba-9876543210';
  assert.ok(auth.verifyToken(tok2), 'rotar R4_API_KEY no afecta si hay R4_SESSION_SECRET');
  delete process.env.R4_SESSION_SECRET; process.env.R4_API_KEY = 'clave-de-prueba-0123456789';
});

test('API: GET solo permite summary', async () => {
  const enviados = [];
  globalThis.fetch = async (url, o) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ ok: true, data: {} })); };
  const res = fakeRes();
  await r4({ method: 'GET', url: '/api/r4?op=set_config', query: { op: 'set_config' }, headers: { host: 'r4.test', cookie: 'r4_session=' + encodeURIComponent(auth.sign({ ...U, exp: ahora() + 60 })) } }, res);
  assert.equal(enviados[0].op, 'summary');
});

test('n8n: flujos coherentes (conexiones y credenciales)', () => {
  for (const f of ['R4_setup_db', 'R4_ECO_gmail', 'R4_API', 'R4_documentos', 'R4_ATLAS_equipo']) {
    const wf = JSON.parse(readFileSync(new URL(`../n8n/${f}.json`, import.meta.url), 'utf8'));
    const names = new Set(wf.nodes.map((n) => n.name));
    assert.equal(names.size, wf.nodes.length, `${f}: nombres de nodo duplicados`);
    for (const [from, c] of Object.entries(wf.connections)) {
      assert.ok(names.has(from), `${f}: origen inexistente ${from}`);
      for (const out of c.main) for (const l of out) assert.ok(names.has(l.node), `${f}: destino inexistente ${l.node}`);
    }
    for (const n of wf.nodes.filter((x) => x.type === 'n8n-nodes-base.postgres')) assert.ok(n.credentials && n.credentials.postgres, `${f}: ${n.name} sin credencial Postgres`);
  }
});

test('schema.sql: sin parámetros posicionales (pg-promise en n8n)', () => {
  const s = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8');
  assert.equal(/\$\d/.test(s), false);
});

test('Gestión: validación de obras, partes, costes (lote Excel), almacén y presupuestos', async () => {
  const { numES } = await import('../lib/gestion.js');
  assert.deepEqual(['48.000', '48.000,50', '12,5', '1200'].map(numES), [48000, 48000.5, 12.5, 1200]);
  assert.ok(buildPayload({ op: 'obra_set', titulo: 'Sin código' }).error, 'obra nueva sin código');
  assert.ok(buildPayload({ op: 'obra_set', codigo: '36', titulo: 'x', presupuesto_url: 'javascript:alert(1)' }).error);
  assert.ok(buildPayload({ op: 'obra_set', codigo: '36<script>', titulo: 'x' }).error);
  const ob = buildPayload({ op: 'obra_set', codigo: '36', titulo: 'Mecanovigas', importe: '48.000', jornadas: 30, actor: { email: 'malo' }, otro: 1 }).payload;
  assert.deepEqual(ob, { op: 'obra_set', codigo: '36', titulo: 'Mecanovigas', importe: '48000', jornadas: '30' });
  assert.ok(buildPayload({ op: 'parte_set', obra_id: 1, fecha: '24/11/2026', operarios: [] }).error);
  assert.ok(buildPayload({ op: 'parte_set', obra_id: 1, fecha: '2026-11-24', operarios: [{ id: 1, jornadas: '7' }] }).error);
  const lote = buildPayload({ op: 'coste_add', costes: Array.from({ length: 3 }, (_, i) => ({ tipo: 'indirecto', categoria: 'seguro', concepto: 'Seguro ' + i, importe: '1.200', origen: 'excel' })) }).payload;
  assert.equal(lote.costes.length, 3); assert.equal(lote.costes[0].importe, '1200');
  assert.ok(buildPayload({ op: 'coste_add', costes: [{ tipo: 'directo', concepto: 'x', importe: 'abc' }] }).error);
  assert.ok(buildPayload({ op: 'coste_add', costes: Array.from({ length: 301 }, () => ({ tipo: 'directo', concepto: 'x', importe: 1 })) }).error);
  assert.ok(buildPayload({ op: 'movimiento_add', articulo_id: 1, tipo: 'salida', cantidad: 3 }).error, 'salida sin obra');
  assert.ok(buildPayload({ op: 'cert_estado', id: 1, estado: 'pagada' }).error);
  const pr = buildPayload({ op: 'presupuesto_set', codigo: '37', titulo: 'Mecanovigas', ajuste_pct: '20', lineas: [{ descripcion: 'Mecanoviga', cantidad: '9,6', precio: 100 }] }).payload;
  assert.equal(pr.lineas[0].cantidad, '9.6');
  assert.ok(buildPayload({ op: 'presupuesto_set', codigo: '37', titulo: 'x', ajuste_pct: '900' }).error);
  assert.deepEqual(buildPayload({ op: 'usuario_set', email: 'c@r4.es', rol: 'cliente', estado: 'activo', cliente_id: 7 }).payload,
    { op: 'usuario_set', email: 'c@r4.es', rol: 'cliente', estado: 'activo', cliente_id: 7 });
});

test('/api/doc: comprueba el rol vigente en la BD antes de leer y sanea la respuesta', async () => {
  const doc = (await import('../api/doc.js')).default;
  const cookie = 'r4_session=' + encodeURIComponent(auth.sign({ e: 'enc@r4.es', n: 'Enc', r: 'encargado', v: 'google', exp: ahora() + 60 }));
  const llamadas = [];
  globalThis.fetch = async (url, o) => {
    const b = JSON.parse(o.body); llamadas.push(b.op || 'doc');
    if (b.op === 'doc_permiso') return new Response(JSON.stringify({ ok: true, rol: 'encargado' }));
    return new Response(JSON.stringify({ ok: true, documento: { proveedor: 'Prov <b>', fecha: '2026-02-30x', total: '12.5', tipo_coste: 'raro', lineas: [{ concepto: 'a', importe: 3 }] } }));
  };
  const res = fakeRes();
  await doc({ method: 'POST', headers: { host: 'r4.test', cookie }, body: { nombre: 'f.pdf', tipo: 'application/pdf', datos: 'JVBERi0xLjQ=' } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(llamadas, ['doc_permiso', 'doc']);
  const d = res.json().documento;
  assert.equal(d.fecha, ''); assert.equal(d.tipo_coste, 'directo'); assert.equal(d.total, 12.5);
  globalThis.fetch = async (url, o) => new Response(JSON.stringify({ ok: false, auth: false, error: 'acceso pendiente o retirado por Dirección' }));
  const r2 = fakeRes();
  await doc({ method: 'POST', headers: { host: 'r4.test', cookie }, body: { nombre: 'f.pdf', tipo: 'application/pdf', datos: 'JVBERi0xLjQ=' } }, r2);
  assert.equal(r2.statusCode, 401, 'bloqueado en la BD → fuera aunque la cookie diga encargado');
  const r3 = fakeRes();
  await doc({ method: 'POST', headers: { host: 'r4.test', cookie }, body: { nombre: 'x.exe', tipo: 'application/x-msdownload', datos: 'AAAA' } }, r3);
  assert.equal(r3.statusCode, 400);
});

test('Gestión: fechas imposibles, enteros y duplicados', () => {
  assert.ok(buildPayload({ op: 'parte_set', obra_id: 1, fecha: '2026-02-30', operarios: [] }).error);
  assert.ok(buildPayload({ op: 'obra_set', id: 1, oficiales: '2.5' }).error);
  assert.ok(buildPayload({ op: 'obra_version', obra_id: 1, linea: '1e10', importe: 1 }).error);
  assert.ok(buildPayload({ op: 'coste_del', id: 1e20 }).error);
  assert.equal(buildPayload({ op: 'parte_set', obra_id: 1, fecha: '2026-11-24', operarios: [{ id: 3 }, { id: 3 }] }).payload.operarios.length, 1);
});

test('n8n: con responseMode=responseNode, cada webhook llega a un «Respond to Webhook»', () => {
  for (const f of ['R4_API', 'R4_documentos']) {
    const wf = JSON.parse(readFileSync(new URL(`../n8n/${f}.json`, import.meta.url), 'utf8'));
    for (const wh of wf.nodes.filter((n) => n.type === 'n8n-nodes-base.webhook' && n.parameters.responseMode === 'responseNode')) {
      const vistos = new Set([wh.name]), cola = [wh.name]; let responde = false;
      while (cola.length) {
        const n = cola.shift(); const nodo = wf.nodes.find((x) => x.name === n);
        if (nodo.type === 'n8n-nodes-base.respondToWebhook') responde = true;
        for (const salida of ((wf.connections[n] || {}).main || [])) for (const l of salida) if (!vistos.has(l.node)) { vistos.add(l.node); cola.push(l.node); }
      }
      assert.ok(responde, `${f}: ${wh.name} no llega a ningún Respond to Webhook`);
    }
  }
});

// v1.6 · Presupuestos R4: lectores de Excel/BC3 (public/xls.js) y validación de capítulos y mediciones
await import('../public/xls.js');
const X = globalThis.R4XLS;
const fx = (n) => new Uint8Array(readFileSync(new URL('./fixtures/' + n, import.meta.url)));

test('Mediciones R4: el .xls (BIFF8) y el .xlsx dan el mismo presupuesto', async () => {
  const a = X.mediciones(X.leerXLS(fx('mediciones_ejemplo.xls')));
  const b = X.mediciones(await X.leerXLSX(fx('mediciones_ejemplo.xlsx')));
  assert.deepEqual(a, b);
  assert.equal(a.cabecera, 'MEDICIONES PARA REPARACIÓN DE FORJADO');
  assert.deepEqual(a.capitulos.map((c) => [c.numero, c.titulo, c.partidas.length]), [['1', 'REPARACIÓN DE FORJADO DE GARAJE', 0], ['1.1', 'ACTUACIÓN EN VIGUETAS', 3], ['2', 'MEDIOS AUXILIARES Y REDUCCIONES', 2]]);
  assert.equal(a.capitulos[0].faltas, 'Residuos\nAndamios', 'notas «FALTA:»');
  assert.match(a.capitulos[0].memoria, /corrosión de armaduras/);
  const [p1, p2] = a.capitulos[1].partidas;
  assert.equal(p1.cantidad, 22.22); assert.equal(p1.precio, 85); assert.equal(p1.mediciones.length, 4);
  assert.deepEqual(p1.mediciones[3], { t: 'Previsión de incremento al sanear: 10%', n: 0.1, l: 20.2, p: 2.02, pct: 10 });
  assert.match(p1.descripcion_larga, /^Saneado del hormigón/);
  assert.equal(p2.mediciones[0].pct, 30);
  const red = a.capitulos[2].partidas[1];
  assert.equal(red.cantidad, -1, 'reducción: cantidad negativa sin «Med Total»');
  // el «RESUMEN DE PRESUPUESTO» de cada capítulo y el «RESUMEN DE CAPÍTULOS» final no crean partidas
  assert.equal(a.capitulos.flatMap((c) => c.partidas).length, 5);
});

test('BC3 (FIEBDC-3, juego 850): presupuesto con capítulos y lista de partidas para el libro', () => {
  const r = X.bc3(X.textoBC3(fx('ejemplo.bc3')));
  assert.equal(r.obra, 'REPARACIÓN DE PILARES · EDIFICIO EJEMPLO');
  assert.deepEqual(r.capitulos.map((c) => [c.numero, c.titulo, c.partidas.map((p) => [p.codigo, p.cantidad, p.precio])]),
    [['1', 'DEMOLICIONES Y SANEADOS', [['D01', 42, 12.5]]], ['2', 'REPARACIÓN ESTRUCTURAL', [['E02', 20, 85]]], ['2.1', 'PILARES', [['E01', 4, 1450]]]]);
  assert.deepEqual(r.capitulos[0].partidas[0].mediciones.map((m) => m.p), [36, 6]);
  assert.match(r.capitulos[2].partidas[0].descripcion_larga, /^Encamisado metálico/);
  assert.deepEqual(r.partidas.map((p) => p.codigo).sort(), ['D01', 'E01', 'E02'], 'mano de obra y materiales (descompuestos) no son partidas');
});

test('Libro de precios desde Excel: cabecera Código/Descripción/Ud/Precio', async () => {
  const l = X.libro(await X.leerXLSX(fx('libro_ejemplo.xlsx')));
  assert.deepEqual(l.map((p) => [p.codigo, p.unidad, p.precio]), [['EHR010', 'm²', 64.35], ['EAV020', 'm', 98.1], ['AND010', 'm²', 7.2]]);
  const pegado = X.libro(X.pegado('Código\tDescripción\tUd\tPrecio\nX1\tPartida pegada\tml\t1.234,50'));
  assert.deepEqual(pegado, [{ codigo: 'X1', descripcion: 'Partida pegada', unidad: 'ml', precio: 1234.5, descripcion_larga: '' }]);
});

test('Presupuestos v1.6: validación de capítulos, mediciones, partidas importadas y configuración', () => {
  const p = buildPayload({ op: 'presupuesto_set', titulo: 'Reparación', iva_pct: '10', gg_pct: '13', registrar_partidas: true, origen: 'xls',
    capitulos: [{ numero: '1.2', titulo: 'SÓTANO', lineas: [{ codigo: '1.2.1', descripcion: 'Viguetas', cantidad: '-3,5', precio: '85', mediciones: [{ t: '1ª crujía', n: '2', l: 3.5 }, { pct: 10, n: 0.1, l: 7 }] }] }] }).payload;
  assert.equal(p.codigo, undefined, 'sin código: la BD asigna la serie R4-AANNN');
  assert.equal(p.capitulos[0].lineas[0].cantidad, '-3.5');
  assert.deepEqual(p.capitulos[0].lineas[0].mediciones, [{ t: '1ª crujía', n: 2, l: 3.5 }, { n: 0.1, l: 7, pct: 10 }]);
  assert.ok(buildPayload({ op: 'presupuesto_set', titulo: 'x', capitulos: [{ lineas: [{ descripcion: 'x', precio: '-1' }] }] }).error, 'precio negativo');
  assert.ok(buildPayload({ op: 'presupuesto_set', titulo: 'x', iva_pct: '50' }).error, 'IVA fuera de rango');
  assert.ok(buildPayload({ op: 'presupuesto_set', titulo: 'x', capitulos: Array.from({ length: 6 }, () => ({ lineas: Array.from({ length: 300 }, () => ({ descripcion: 'x' })) })) }).error, 'tope de 1.500 partidas');
  assert.ok(buildPayload({ op: 'partidas_importar', fuente: 'libro', partidas: [{ codigo: 'A', descripcion: 'b' }] }).error, 'libro sin año');
  assert.ok(buildPayload({ op: 'partidas_importar', fuente: 'otra', anio: 2027, partidas: [{ codigo: 'A', descripcion: 'b' }] }).error);
  assert.equal(buildPayload({ op: 'partidas_importar', fuente: 'libro', anio: 2027, partidas: [{ codigo: 'A', descripcion: 'b', precio: '1.234,5' }] }).payload.partidas[0].precio, '1234.5');
  assert.deepEqual(buildPayload({ op: 'presupuesto_get', id: 5 }).payload, { op: 'presupuesto_get', id: '5' });
  assert.ok(buildPayload({ op: 'set_config', config: { presupuesto_ultimo: '26083' } }).error, 'serie R4-AANNN');
  const c = buildPayload({ op: 'set_config', config: { presupuesto_ultimo: 'R4-26083', presupuesto_condiciones: 'x'.repeat(3000), empresa_nombre: 'y'.repeat(900) } }).payload.config;
  assert.equal(c.presupuesto_condiciones.length, 3000); assert.equal(c.empresa_nombre.length, 500);
});

// v1.7 · Libro de precios del COAATMCA (nota de voz del 30 nov): capítulos, partidas y desglose
test('Libro con desglose desde Excel: capítulo, subcapítulo, mano de obra, materiales y descompuesto', async () => {
  const l = X.libro(await X.leerXLSX(fx('libro_ejemplo.xlsx')));
  const e = l.find((p) => p.codigo === 'EHR010');
  assert.deepEqual([e.capitulo, e.familia, e.precio_mo, e.precio_mat, e.precio_maq, e.precio_aux, e.horas_mo], ['REHABILITACIÓN Y REPARACIÓN', 'Estructuras de hormigón', 40.2, 20, 0, 4.15, 1.3]);
  assert.equal(e.descompuesto.length, 4); assert.deepEqual(e.descompuesto[0], { c: 'MO-OF1', r: 0.8, u: 'h', d: 'Oficial 1ª (ejemplo)', p: 30, i: 24, t: 'mo' });
  assert.equal(l.find((p) => p.codigo === 'AND010').precio_mo, undefined, 'sin desglose: no se inventa');
  const b = buildPayload({ op: 'partidas_importar', fuente: 'libro', anio: 2027, partidas: l });
  assert.ok(!b.error, b.error); assert.equal(b.payload.partidas[0].descompuesto[3].t, 'aux');
  assert.ok(buildPayload({ op: 'presupuesto_set', titulo: 'x', capitulos: [{ lineas: [{ descripcion: 'a', desglose: { mo: 1, comp: [{ t: 'otro' }] } }] }] }).error, 'tipo de componente no válido');
  // null = «sin desglose» (otros clientes de la API, ATLAS): no tumba el guardado
  assert.ok(!buildPayload({ op: 'presupuesto_set', titulo: 'x', capitulos: [{ lineas: [{ descripcion: 'a', desglose: null }] }] }).error, 'desglose null');
  const ps = buildPayload({ op: 'partida_set', id: 5, horas_mo: null, precio_mo: null, descompuesto: null });
  assert.ok(!ps.error, ps.error); assert.equal(ps.payload.horas_mo, ''); assert.equal(ps.payload.descompuesto, undefined);
});

test('IA del libro en PDF (scripts/libro-pdf.py): capítulos, subcapítulos, precio pegado, salto de página y sin publicidad', async () => {
  const { spawnSync } = await import('node:child_process');
  const py = spawnSync('python3', ['-c', 'import openpyxl'], { encoding: 'utf8' });
  if (py.status !== 0) return;   // sin python3/openpyxl en este equipo
  const out = '/tmp/r4-libro-test-' + process.pid;
  const r = spawnSync('python3', [new URL('../scripts/libro-pdf.py', import.meta.url).pathname, new URL('./fixtures/libro_layout_ejemplo.txt', import.meta.url).pathname, out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(readFileSync(out + '.json', 'utf8'));
  assert.deepEqual(d.capitulos, [{ titulo: 'REPARACIONES', subcapitulos: ['Hormigón', 'Refuerzos'] }]);
  assert.deepEqual(d.partidas.map((p) => [p.codigo, p.subcapitulo, p.precio, p.cuadra]), [['EJR010', 'Hormigón', 51.36, true], ['EJR020b', 'Hormigón', 1234.5, true], ['EJF010', 'Refuerzos', 40, true], ['EJF020', 'Refuerzos', 100, null]]);
  const p1 = d.partidas[0];
  assert.deepEqual([p1.mano_obra, p1.materiales, p1.maquinaria, p1.medios_aux, p1.horas_mo], [24, 20, 4, 3.36, 0.8]);
  assert.ok(!/PUBLICIDAD/.test(JSON.stringify(d.partidas)), 'la publicidad no entra');
  const l = X.libro(await X.leerXLSX(new Uint8Array(readFileSync(out + '.xlsx'))));   // el Excel que genera la IA lo lee la plataforma
  assert.equal(l.length, 4); assert.equal(l[1].precio_mat, 1200); assert.equal(l[1].descompuesto.length, 3);
});

test('Libro de precios en PDF en el navegador (public/libro-pdf.js + pdf.js): sin publicidad, con desglose y salto de página', async () => {
  const pdfjs = await import('../public/vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../public/vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  await import('../public/libro-pdf.js');
  const doc = await pdfjs.getDocument({ data: fx('libro_ejemplo.pdf'), verbosity: 0 }).promise;
  const r = await globalThis.R4LIBRO.extraer(doc);
  assert.equal(r.anio, 2026); assert.equal(r.fecha, 'julio 2026');
  assert.deepEqual(r.capitulos.map((c) => [c.nombre, c.subcapitulos.map((s) => s.nombre)]), [['REPARACIONES', ['Hormigón', 'Refuerzos']]]);
  assert.deepEqual(r.partidas.map((p) => [p.codigo, p.familia, p.precio, p.precio_mo, p.precio_mat, p.precio_maq, p.precio_aux]),
    [['EJR010', 'Hormigón', 51.36, 24, 20, 4, 3.36], ['EJR020b', 'Hormigón', 1234.5, 30, 1150, 0, 54.5], ['EJF010', 'Refuerzos', 42, 24, 12.36, 2, 3.64], ['0101', 'Refuerzos', 10, 10, 0, 0, 0]]);
  assert.ok(!r.partidas.some((p) => p.codigo === 'ZZZ999'), 'la publicidad no entra');
  assert.equal(r.partidas[1].descompuesto.at(-1).c, '%', 'el descompuesto sigue tras la página de publicidad');
  assert.deepEqual(r.partidas[0].descompuesto[3], { c: 'mq05mai030', r: 0.5, u: 'h', d: 'Martillo neumático.', p: 8, i: 4, t: 'maq' });
  assert.equal(r.partidas[2].descompuesto[2].t, 'maq', 'básico «B…» por horas que es una máquina');
  const b = buildPayload({ op: 'partidas_importar', fuente: 'libro', anio: r.anio, fuente_ref: r.fuente_ref, partidas: r.partidas });
  assert.ok(!b.error, b.error); assert.equal(b.payload.partidas.length, 4);
  doc.destroy();
});

// v1.8 · Mediciones de arquitectos (nota de voz del 1 dic): .bc3 / .zip / .pzh / PDF → Excel, PDF y BC3
test('Conversión de mediciones: BC3 y Excel R4 que genera la plataforma, .zip con BC3 y .pzh de Presto', async () => {
  const d = X.bc3(X.textoBC3(fx('ejemplo.bc3')));
  const p = { codigo: 'R4-26999', titulo: 'Obra «ejemplo» | con € y m²', cabecera: 'PRESUPUESTO', fecha: '2026-12-01', gg_pct: 9, bi_pct: 15, iva_pct: 21,
    capitulos: d.capitulos.map((k) => ({ numero: k.numero, titulo: k.titulo, memoria: k.memoria, faltas: k.faltas, lineas: k.partidas })) };
  const b = X.bc3Escribir(p), txt = new TextDecoder('windows-1252').decode(b);
  assert.match(txt, /^~V\|[^\n]*\|FIEBDC-3\/2012\|[^\n]*\|ANSI\|/, 'cabecera ~V con juego ANSI');
  assert.ok(txt.includes('Obra «ejemplo» / con € y m²'), 'texto en Windows-1252 y sin separadores «|»');
  const d2 = X.bc3(X.textoBC3(b));
  assert.deepEqual(d2.capitulos.map((k) => [k.numero, k.partidas.map((x) => [x.codigo, x.cantidad, x.precio])]), d.capitulos.map((k) => [k.numero, k.partidas.map((x) => [x.codigo, x.cantidad, x.precio])]));
  const z = X.xlsxR4(p, { pem: 8025, gg: 722.25, bi: 1203.75, base: 9951, iva: 2089.71, total_con_iva: 12040.71 });
  assert.deepEqual(Object.keys(X.zipEntradas(z)).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
  const d3 = X.mediciones(await X.leerXLSX(z));
  assert.equal(d3.capitulos.flatMap((k) => k.partidas).length, 3); assert.equal(d3.cabecera, 'PRESUPUESTO');
  const archivo = (buf, name) => ({ name, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) });
  assert.equal((await X.abrir(archivo(X.zipCrear([['MEDICIONES.BC3', fx('ejemplo.bc3')]]), 'proyecto.zip'))).dentro, 'MEDICIONES.BC3');
  await assert.rejects(X.abrir(archivo(new Uint8Array([1, 2, 3, 4]), 'Obra.pzh')), (e) => e.codigo === 'presto' && /BC3/.test(e.message));
  assert.ok(!buildPayload({ op: 'presupuesto_set', titulo: 'x', origen: 'pdf', capitulos: [] }).error, 'origen pdf');
});

test('Mediciones en PDF (public/mediciones-pdf.js): columnas por cabecera, salto de página, % y subcapítulos', async () => {
  const pdfjs = await import('../public/vendor/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../public/vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  await import('../public/mediciones-pdf.js');
  const doc = await pdfjs.getDocument({ data: fx('mediciones_presto_ejemplo.pdf'), verbosity: 0 }).promise;
  const r = await globalThis.R4MEDPDF.extraer(doc); doc.destroy();
  assert.deepEqual(r.capitulos.map((c) => [c.numero, c.titulo, c.partidas.length]), [['1', 'ANDAMIOS Y MEDIOS AUXILIARES', 1], ['2', 'REPARACIÓN DE FACHADA', 0], ['2.1', 'FRENTES DE FORJADO', 2], ['2.2', 'BALCONES', 1]]);
  const p = r.capitulos[0].partidas[0];
  assert.deepEqual([p.codigo, p.unidad, p.descripcion, p.cantidad, p.precio], ['01.01', 'm²', 'ANDAMIO TUBULAR EN FACHADA', 404.3, 14.85]);
  assert.deepEqual(p.mediciones[0], { t: 'Fachada principal', n: 1, l: 18.5, h: 14.2, p: 262.7 });
  assert.match(p.descripcion_larga, /^Montaje, alquiler/);
  const f = r.capitulos[2].partidas[0];
  assert.equal(f.mediciones.length, 10, 'sigue tras el salto de página, sin «suma y sigue» ni «suma anterior»');
  assert.equal(f.mediciones.at(-1).pct, 10);
  assert.deepEqual(r.avisos, []); assert.equal(r.obra, 'REHABILITACIÓN DE FACHADA · EDIFICIO DE EJEMPLO (ficticio)');
});

test('BC3 fiel al original: expresiones (tipo 3), ~K del arquitecto y Excel comprimido que se vuelve a leer', async () => {
  await import('../public/xls.js'); const X = globalThis.R4XLS;
  assert.equal(X.expresion('a*b+c', { a: 2, b: 3, c: 1.5 }), 7.5);
  assert.equal(X.expresion('2*(3,5+0.5)^2/4', {}), 8);
  assert.equal(X.expresion('alert(1)', {}), null, 'nada que no sea aritmética con a, b, c, d, p');
  const d = X.bc3('~V||FIEBDC-3/2012|t|T\\|ANSI||2|||\r\n~K|\\2\\2\\3\\2\\2\\2\\2\\EUR\\|0\\13\\6\\0\\21|\r\n~C|O##||Obra|0|||\r\n~C|C#||UNO|0|||\r\n~C|P|m|Partida|10|||\r\n~D|O##|C#\\1\\1\\|\r\n~D|C#|P\\1\\7.5\\|\r\n~M|C#\\P|1\\1\\|7.5|3\\a*b+c\\2\\3\\1.5\\\\|\r\n');
  assert.deepEqual(d.k, { ci: 0, gg: 13, bi: 6, baja: 0, iva: 21 });
  assert.deepEqual(d.capitulos[0].partidas[0].mediciones, [{ t: '= a*b+c', p: 7.5 }]);
  const p = { codigo: 'R4-T', titulo: 'Obra', fecha: '2026-12-01', gg_pct: 13, bi_pct: 6, iva_pct: 21, capitulos: [{ numero: '1', titulo: 'UNO', lineas: [{ codigo: 'P', unidad: 'm', descripcion: 'Partida', cantidad: 7.5, precio: 10, mediciones: [] }] }] };
  const txt = new TextDecoder('windows-1252').decode(X.bc3Escribir(p));
  assert.match(txt, /~K\|[^\r]*\|0\\13\\6\\0\\21\|/, 'el BC3 conserva GG/BI/IVA');
  const crudo = X.xlsxR4(p, null), comp = await X.comprimirZip(crudo);
  assert.ok(comp.length < crudo.length, 'el Excel descargado va comprimido');
  assert.equal(X.mediciones(await X.leerXLSX(comp)).capitulos[0].partidas[0].cantidad, 7.5);
});

// v1.9 · Puesta en marcha: agenda, tareas, solicitudes, obras por subcontrata, ampliaciones y ATLAS equipo
test('v1.9: validación de agenda, tareas, solicitudes, paradas, subcontrata y ampliaciones', () => {
  const ok = (b) => { const r = buildPayload(b); assert.equal(r.error, undefined, JSON.stringify(b) + ' → ' + r.error); return r.payload; };
  const mal = (b, m) => assert.ok(buildPayload(b).error, m || JSON.stringify(b));
  const c = ok({ op: 'agenda_set', titulo: ' Visita con el arquitecto ', tipo: 'visita', fecha: '2026-12-15', hora: '09:30', duracion_min: 60, usuario_email: 'Jordi@R4.es', oportunidad_id: 4, actor: { rol: 'direccion' } });
  assert.equal(c.titulo, 'Visita con el arquitecto'); assert.equal(c.hora, '09:30'); assert.equal(c.actor, undefined);
  mal({ op: 'agenda_set', titulo: 'x', fecha: '2026-12-15', hora: '25:00' }, 'hora imposible');
  mal({ op: 'agenda_set', titulo: 'x', fecha: '15/12/2026' }, 'fecha con barras');
  mal({ op: 'agenda_set', titulo: 'x', fecha: '2026-12-15', tipo: 'fiesta' }, 'tipo desconocido');
  mal({ op: 'agenda_set', titulo: 'x', fecha: '2026-12-15', usuario_email: 'no-es-correo' }, 'dueño que no es un correo');
  mal({ op: 'agenda_set', fecha: '2026-12-15' }, 'cita nueva sin título');
  ok({ op: 'agenda_estado', id: 3, estado: 'cancelada' }); mal({ op: 'agenda_estado', id: 3, estado: 'borrada' }); mal({ op: 'agenda_estado', estado: 'hecha' });
  assert.equal(ok({ op: 'tarea_set', obra_id: 5, texto: 'Llevar dos borriquetas', fecha_limite: '2026-12-16', asignado: 'Joan' }).texto, 'Llevar dos borriquetas');
  mal({ op: 'tarea_set', obra_id: 5 }, 'tarea nueva sin texto'); mal({ op: 'tarea_estado', id: 1, estado: 'a medias' }); ok({ op: 'tarea_estado', id: 1, estado: 'hecha' }); ok({ op: 'tarea_del', id: 1 }); mal({ op: 'tarea_del' });
  ok({ op: 'solicitud_estado', id: 2, accion: 'rechazar', motivo: 'Fuera de Mallorca', aviso: 'whatsapp' });
  mal({ op: 'solicitud_estado', id: 2, accion: 'borrar' }); mal({ op: 'solicitud_estado', id: 2, accion: 'rechazar', aviso: 'sms' }); mal({ op: 'solicitud_estado', accion: 'aceptar' });
  ok({ op: 'obra_parar', id: 1, motivo: 'Falta material' }); ok({ op: 'obra_reanudar', id: 1 }); mal({ op: 'obra_parar' }); mal({ op: 'obra_parar', id: 1, fecha: 'ayer' });
  const ob = ok({ op: 'obra_set', id: 5, ejecucion: 'mixta', subcontrata: 'Estructuras Benjamín', subcontrata_importe: '9.000', subcontrata_material: false, fecha_fin_manual: '2027-01-02', avance_manual: 40 });
  assert.equal(ob.subcontrata_importe, '9000'); assert.equal(ob.fecha_fin_manual, '2027-01-02');
  mal({ op: 'obra_set', id: 5, ejecucion: 'externa' }); mal({ op: 'obra_set', id: 5, avance_manual: 140 }); mal({ op: 'obra_set', id: 5, fecha_fin_manual: '2/1/2027' });
  const amp = ok({ op: 'presupuesto_set', titulo: 'Ampliación 1', ampliacion_de: 12, oportunidad_id: 3, capitulos: [{ numero: '1', titulo: 'NO PREVISTOS', lineas: [{ descripcion: 'Apuntalamiento extra', cantidad: 2, precio: 300 }] }] });
  assert.equal(String(amp.ampliacion_de), '12'); assert.equal(String(amp.oportunidad_id), '3');
  mal({ op: 'presupuesto_set', titulo: 'x', ampliacion_de: 'doce' });
  assert.equal(ok({ op: 'usuario_set', email: 'jefe@r4.es', telefono: '+34 600 000 001' }).telefono.replace(/\D/g, '').slice(-9), '600000001');
  mal({ op: 'usuario_set', email: 'jefe@r4.es', telefono: '12' }, 'teléfono demasiado corto'); mal({ op: 'usuario_set', email: 'jefe@r4.es', telefono: '600<script>' });
  assert.equal(ok({ op: 'set_config', config: { solicitud_rechazo_texto: 'Buenos días, {nombre}:\nNo podemos atender «{titulo}».' } }).config.solicitud_rechazo_texto, 'Buenos días, {nombre}:\nNo podemos atender «{titulo}».');
});

test('v1.9: la agenda como imagen (PNG sin dependencias) y /api/agenda-img solo con la clave de n8n', async () => {
  const { agendaPNG, ajustar, ancho, MAX_FILAS } = await import('../lib/png.js');
  const { inflateSync } = await import('node:zlib');
  const d = { titulo: 'Agenda de hoy · lunes 14 de diciembre', subtitulo: 'Dirección R4', varios_dias: false, filas: [
    { hora: '09:30', hasta: '10:30', texto: 'Visita · Aluminosis en forjado', detalle: "C/ Neptú 12, s'Arenal", tipo: 'visita' }, { hora: 'Día', texto: 'Curso de prevención — ¿quién va?', tipo: 'personal', hecha: true }] };
  const img = agendaPNG(d);
  assert.deepEqual([...img.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const w = img.readUInt32BE(16), h = img.readUInt32BE(20);
  assert.equal(w, 1080); assert.ok(h > 300 && h < 700, 'alto ' + h);
  // el IDAT se descomprime y tiene una fila de 1 + 3·ancho bytes por línea; el fondo es azul marino y hay texto (píxeles claros)
  const idat = img.subarray(img.indexOf('IDAT') + 4, img.indexOf('IEND') - 8), crudo = inflateSync(idat);
  assert.equal(crudo.length, h * (1 + 3 * w));
  let claros = 0; for (let i = 1; i < crudo.length; i += 97) if (crudo[i] > 200) claros++; assert.ok(claros > 20, 'sin texto dibujado');
  assert.ok(agendaPNG(d).equals(img), 'misma entrada, misma imagen');
  assert.ok(ancho('b26', ajustar('b26', 'x'.repeat(400), 300)) <= 300);
  const larga = agendaPNG({ titulo: 'Agenda', varios_dias: true, filas: Array.from({ length: 60 }, (_, i) => ({ dia: 'día ' + (i >> 3), hora: '09:00', texto: 'Cita ' + i })) });
  assert.ok(larga.readUInt32BE(20) < 3200, 'la imagen no crece sin límite'); assert.equal(MAX_FILAS, 24);
  assert.ok(agendaPNG({}).length > 500 && agendaPNG({ filas: [{ texto: '\u{1F600} 你好 ñ' }] }).length > 500, 'entradas vacías o con letras que no están en la fuente no rompen');

  const h2 = (await import('../api/agenda-img.js')).default;
  const pedir = async (headers, body, method = 'POST') => { const res = fakeRes(); await h2({ method, headers, body }, res); return res; };
  assert.equal((await pedir({}, d)).statusCode, 403);
  assert.equal((await pedir({ 'x-r4-key': 'otra-clave-cualquiera-000' }, d)).statusCode, 403);
  assert.equal((await pedir({ 'x-r4-key': process.env.R4_API_KEY }, d, 'GET')).statusCode, 405);
  const bien = await pedir({ 'x-r4-key': process.env.R4_API_KEY }, { ...d, filas: [...d.filas, { texto: 'x'.repeat(5000), tipo: '<script>' }, null] });
  assert.equal((await pedir({ 'x-r4-key': process.env.R4_API_KEY }, { __demasiado: true })).statusCode, 413);
  assert.equal((await pedir({ 'x-r4-key': process.env.R4_API_KEY }, {})).statusCode, 400, 'sin lista de citas no se dibuja una imagen vacía');
  assert.equal(bien.statusCode, 200); const j = bien.json();
  assert.equal(j.ok, true); assert.equal(j.ancho, 1080); assert.ok(Buffer.from(j.png, 'base64').subarray(1, 4).toString() === 'PNG');
});

test('v1.9: ATLAS equipo — del WhatsApp de Evolution a la acción para r4_atlas (nodos de código del flujo)', async () => {
  const P = await import('../n8n/atlas-equipo-prompt.mjs');
  const wf = JSON.parse(readFileSync(new URL('../n8n/R4_ATLAS_equipo.json', import.meta.url), 'utf8'));
  const cod = (n) => wf.nodes.find((x) => x.name === n).parameters.jsCode;
  // ejecuta un nodo «Code» como n8n: $json = entrada, $('Nodo').first().json = salida de otro nodo
  const correr = (nombre, $json, otros = {}) => new Function('$json', '$', `return (async () => { ${cod(nombre)} })();`)($json, (n) => ({ first: () => ({ json: otros[n] }) }));
  const evo = (data, extra = {}) => ({ body: { event: 'messages.upsert', instance: 'ATLASR4', server_url: 'https://evo.example/', data, ...extra } });
  const txt = (await correr('Leer mensaje', evo({ key: { remoteJid: '34600000001@s.whatsapp.net', fromMe: false, id: 'ABC' }, message: { conversation: ' ¿Qué tengo hoy? ' }, messageType: 'conversation' })))[0].json;
  assert.deepEqual([txt.valido, txt.numero, txt.telefono, txt.texto, txt.es_audio, txt.server_url], [true, '34600000001', '34600000001', '¿Qué tengo hoy?', false, 'https://evo.example']);
  const audio = (await correr('Leer mensaje', evo({ key: { remoteJid: '111222333444@lid', senderPn: '34600000404@s.whatsapp.net', id: 'AUD' }, message: { audioMessage: { seconds: 6 } }, messageType: 'audioMessage' })))[0].json;
  assert.deepEqual([audio.valido, audio.telefono, audio.jid, audio.es_audio, audio.msg_id], [true, '34600000404', '111222333444', true, 'AUD']);
  for (const [caso, e] of Object.entries({
    'mensaje propio': evo({ key: { remoteJid: '34600000001@s.whatsapp.net', fromMe: true }, message: { conversation: 'hola' } }),
    grupo: evo({ key: { remoteJid: '1203630@g.us' }, message: { conversation: 'hola' } }),
    'otro evento': { body: { event: 'connection.update', data: {} } },
    'sin texto ni audio': evo({ key: { remoteJid: '34600000001@s.whatsapp.net' }, message: { imageMessage: {} } }) })) {
    assert.equal((await correr('Leer mensaje', e))[0].json.valido, false, caso);
  }
  const ctx = { equipo: true, usuario: { email: 'jefe@r4.es', nombre: 'Rafa', rol: 'direccion' }, hoy: '2026-12-14', dia_semana: 'lunes', hora: '08:02', obras: [{ codigo: '36', titulo: 'Mecanovigas en forjado de garaje' }], personas: ['Jordi Bauzà', 'Rafa'],
    wa: { url: 'https://evo.example', instancia: 'ATLASR4', plataforma_url: 'https://r4.example' } };
  const prep = (await correr('Preparar petición IA', {}, { 'Leer mensaje': txt, 'Contexto (quién escribe)': { r: ctx } }))[0].json;
  assert.equal(prep.body.response_format.json_schema.strict, true);
  assert.deepEqual(prep.body, P.atlasRequestBody(ctx, '¿Qué tengo hoy?'), 'el flujo manda exactamente la petición de n8n/atlas-equipo-prompt.mjs');
  assert.match(prep.body.messages[1].content, /Hoy es lunes 2026-12-14[\s\S]*36 = Mecanovigas/);
  assert.equal((await correr('Preparar petición IA', { text: '' }, { 'Leer mensaje': audio, 'Contexto (quién escribe)': { r: ctx } }))[0].json.vacio, true, 'audio sin transcripción');
  assert.equal((await correr('Preparar petición IA', { text: 'Apunta comida con Sika el viernes' }, { 'Leer mensaje': audio, 'Contexto (quién escribe)': { r: ctx } }))[0].json.mensaje, 'Apunta comida con Sika el viernes');
  // el esquema estricto exige todas las propiedades; la acción que va al SQL lleva solo lo que tiene valor y forma correcta
  assert.deepEqual([...P.ATLAS_SCHEMA.required].sort(), Object.keys(P.ATLAS_SCHEMA.properties).sort()); assert.equal(P.ATLAS_SCHEMA.additionalProperties, false);
  const modelo = (o) => ({ choices: [{ message: { content: JSON.stringify({ tipo: 'ayuda', titulo: '', fecha: '', hora: '', duracion_min: 0, clase: '', lugar: '', para: '', de: '', dias: 0, obra: '', texto: '', asignado: '', numero: '', notas: '', ...o }) } }] });
  const acc = async (o) => (await correr('Leer acción', typeof o === 'string' ? { choices: [{ message: { content: o } }] } : modelo(o), { 'Leer mensaje': txt }))[0].json;
  assert.deepEqual(await acc({ tipo: 'cita_crear', titulo: 'Visita con el arquitecto', fecha: '2026-12-15', hora: '9:30', clase: 'visita', lugar: 'Son Ferriol' }),
    { telefono: '34600000001', accion: { tipo: 'cita_crear', titulo: 'Visita con el arquitecto', lugar: 'Son Ferriol', fecha: '2026-12-15', hora: '09:30', clase: 'visita' }, atlas: P.ATLAS_VERSION });
  assert.deepEqual((await acc({ tipo: 'agenda_consultar', fecha: '2026-12-14', dias: 7, de: 'todos' })).accion, { tipo: 'agenda_consultar', de: 'todos', fecha: '2026-12-14', dias: 7 });
  assert.deepEqual((await acc({ tipo: 'tarea_hecha', obra: '36', numero: '2', fecha: 'mañana', hora: '25:99', duracion_min: 99999, dias: 400 })).accion, { tipo: 'tarea_hecha', obra: '36', numero: '2' });
  assert.deepEqual((await acc({ tipo: 'borrar_todo', texto: 'x' })).accion, { tipo: 'ayuda', texto: 'x' }, 'una acción que no existe es «ayuda»');
  assert.deepEqual((await acc('esto no es JSON')).accion, { tipo: 'ayuda' });
  // respuesta: texto siempre; imagen solo si hay citas y la plataforma tiene URL
  const comp = async (r, c = ctx) => (await correr('Componer respuesta', { r }, { 'Leer mensaje': txt, 'Contexto (quién escribe)': { r: c } }))[0].json;
  const con = await comp({ respuesta: '🗓 *Agenda de hoy*', imagen: { titulo: 'Agenda de hoy · lunes 14 de diciembre', filas: [{ hora: '09:30', texto: 'Visita' }] } });
  assert.deepEqual([con.url, con.instancia, con.number, con.text, con.plataforma, con.imagen.pie], ['https://evo.example', 'ATLASR4', '34600000001', '🗓 *Agenda de hoy*', 'https://r4.example', '08:02']);
  assert.equal((await comp({ respuesta: 'Sin citas.', imagen: { titulo: 'Agenda', filas: [] } })).imagen, null);
  assert.equal((await comp({ respuesta: 'x', imagen: { filas: [{}] } }, { ...ctx, wa: { url: '', instancia: '' } })).imagen, null, 'sin URL de la plataforma no hay imagen');
  assert.equal((await comp({}, { ...ctx, wa: {} })).url, 'https://evo.example', 'sin configuración, se contesta al Evolution que envió el mensaje');
  // el webhook es público: nada se apunta sin que Evolution confirme (con la apikey de n8n) que el mensaje existe y es de ese número
  const conf = async (resp, msg = { ...txt, msg_id: '3EB0A1B2C3D4E5F6' }) => (await correr('Comprobar mensaje', resp, { 'Leer mensaje': msg }))[0].json.confirmado;
  assert.equal(await conf({ messages: { total: 1, records: [{ key: { id: '3EB0A1B2C3D4E5F6', fromMe: false, remoteJid: '34600000001@s.whatsapp.net' } }] } }), true, 'respuesta de Evolution v2');
  assert.equal(await conf([{ key: { id: '3EB0A1B2C3D4E5F6', remoteJid: '34600000001@s.whatsapp.net' } }]), true, 'respuesta en lista');
  assert.equal(await conf({ messages: { total: 0, records: [] } }), false, 'mensaje inventado: Evolution no lo conoce');
  assert.equal(await conf({ messages: { records: [{ key: { id: '3EB0A1B2C3D4E5F6', remoteJid: '34699999999@s.whatsapp.net' } }] } }), false, 'el mensaje existe pero es de otro número');
  assert.equal(await conf({ error: { message: '404 Not Found' } }), false, 'Evolution no responde: no se actúa');
  assert.equal(await conf({ messages: { records: [{ key: { id: 'ABC', remoteJid: '34600000001@s.whatsapp.net' } }] } }, { ...txt, msg_id: 'ABC' }), false, 'identificador demasiado corto');
  assert.equal(await conf({ messages: { records: [{ key: { id: '3EB0A1B2C3D4E5F6', remoteJid: '111222333444@lid' } }] } }, { ...audio, msg_id: '3EB0A1B2C3D4E5F6' }), true, 'WhatsApp con identificador oculto (@lid)');
  const c = wf.connections;
  assert.equal(c['¿Es del equipo?'].main[0][0].node, 'Evolution · confirmar mensaje'); assert.equal(c['¿Mensaje confirmado?'].main[1][0].node, 'Mensaje no confirmado: no se hace nada');
  const antesDeConfirmar = new Set(['POST /webhook/atlas-equipo', 'Leer mensaje', '¿Mensaje de una persona?', 'Contexto (quién escribe)', '¿Es del equipo?', 'Evolution · confirmar mensaje', 'Comprobar mensaje', '¿Mensaje confirmado?', 'Reenviar a ATLAS clientes', 'Reenviar lo demás a ATLAS clientes', 'Mensaje no confirmado: no se hace nada']);
  for (const [desde, sal] of Object.entries(c)) for (const rama of sal.main) for (const l of rama) if (['Ejecutar (r4_atlas)', 'ATLAS · entender (OpenAI)', 'Transcribir (OpenAI)'].includes(l.node)) assert.ok(!antesDeConfirmar.has(desde), `${desde} llega a ${l.node} sin confirmar el mensaje`);
  assert.equal(c['¿Mensaje confirmado?'].main[0][0].node, '¿Es un audio?');
  for (const n of ['Contexto (quién escribe)', 'Ejecutar (r4_atlas)']) assert.equal(wf.nodes.find((x) => x.name === n).onError, 'continueRegularOutput', n + ': si falla la base de datos el flujo sigue');
  assert.match(wf.nodes.find((x) => x.name === '¿Es del equipo?').parameters.conditions.conditions[0].leftValue, /\(\$json\.r \|\| \{\}\)\.equipo/, 'sin respuesta de la BD → no es del equipo → ATLAS de clientes');
  // el webhook contesta al recibir (Evolution no espera) y nadie que no sea del equipo se queda sin atender
  const wh = wf.nodes.find((n) => n.type === 'n8n-nodes-base.webhook'); assert.equal(wh.parameters.responseMode, 'onReceived'); assert.equal(wh.parameters.path, 'atlas-equipo');
  assert.equal(wf.connections['¿Es del equipo?'].main[1][0].node, 'Reenviar a ATLAS clientes');
  assert.equal(wf.connections['¿Mensaje de una persona?'].main[1][0].node, 'Reenviar lo demás a ATLAS clientes');
  for (const n of wf.nodes.filter((x) => /Evolution/.test(x.name))) assert.equal(n.credentials.httpHeaderAuth.name, 'Evolution API R4', n.name);
  assert.equal(JSON.stringify(wf).includes('apikey":'), false, 'ninguna apikey escrita en el flujo');
});
