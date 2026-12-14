// Genera los flujos de n8n de R4 a partir de las fuentes del repo:
//   db/schema.sql + n8n/*-prompt.mjs  →  n8n/R4_setup_db.json, R4_ECO_gmail.json, R4_API.json, R4_documentos.json, R4_ATLAS_equipo.json
// Uso: npm run build:n8n
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ecoRequestBody, ECO_VERSION } from '../n8n/eco-prompt.mjs';
import { DOC_PROMPT, DOC_SCHEMA, DOC_VERSION } from '../n8n/doc-prompt.mjs';
import { ATLAS_PROMPT, ATLAS_SCHEMA, ATLAS_MODEL, ATLAS_VERSION, ACCIONES, CLASES, atlasContexto, atlasAccion } from '../n8n/atlas-equipo-prompt.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = (f, wf) => { writeFileSync(join(root, 'n8n', f), JSON.stringify(wf, null, 2) + '\n'); console.log('✓ n8n/' + f, `(${wf.nodes.length} nodos)`); };
const uid = (s) => { const h = createHash('sha1').update('r4:' + s).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

// Credenciales que YA existen en r4-n8n (ids leídos de la instancia el 23 nov 2026)
const CRED = {
  postgres: { postgres: { id: 'Zcr7iqVn6j1Z7UAb', name: 'Postgres account' } },
  openai: { openAiApi: { id: 'ibzYsjSd50fbsD3I', name: 'OpenAI account' } },
  r4key: { httpHeaderAuth: { id: 'kgItKJrwVQyHIxOP', name: 'R4 API key' } },
  evolution: { httpHeaderAuth: { id: 'gXGpzwwNm2w021Tn', name: 'Evolution API R4' } }
};

const node = (name, type, typeVersion, position, parameters, extra = {}) => ({ id: uid(name), name, type, typeVersion, position, parameters, ...extra });
const pgFn = (name, pos, fn, exprJson, extra = {}) => node(name, 'n8n-nodes-base.postgres', 2.5, pos, {
  operation: 'executeQuery',
  query: `SELECT ${fn}($1::jsonb) AS r`,
  options: { queryReplacement: `={{ JSON.stringify(${exprJson}) }}` }
}, { credentials: CRED.postgres, ...extra });
const ifTrue = (name, pos, expr) => node(name, 'n8n-nodes-base.if', 2.2, pos, {
  conditions: {
    options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
    conditions: [{ id: uid(name + ':c'), leftValue: `={{ ${expr} }}`, rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }],
    combinator: 'and'
  },
  options: {}
});
const link = (pairs) => {
  const c = {};
  for (const [from, to, outIdx = 0] of pairs) {
    c[from] ??= { main: [] };
    while (c[from].main.length <= outIdx) c[from].main.push([]);
    c[from].main[outIdx].push({ node: to, type: 'main', index: 0 });
  }
  return c;
};
const settings = { executionOrder: 'v1', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all', saveManualExecutions: true, timezone: 'Europe/Madrid' };

// Código compartido: compone el aviso de WhatsApp desde la salida de r4_aplicar_extraccion / r4_api
const COMPONER_WA = `// Construye un aviso por cada número de destino configurado en r4_config.wa_destino_direccion
const etiquetas = { nombre: 'Nombre', empresa: 'Empresa', email: 'Email', telefono: 'Teléfono', servicio: 'Servicio', urgencia: 'Urgencia', solicita: 'Solicita', tipo_cliente: 'Tipo', direccion_obra: 'Dirección de la obra', municipio: 'Municipio', titulo: 'Asunto', resumen: 'Resumen' };
const out = [];
for (const it of $input.all()) {
  const r = it.json.r || {};
  const x = r.extraccion || {};
  const wa = r.wa || {};
  const campos = String(wa.campos || 'nombre,empresa,email,telefono,servicio,urgencia,resumen').split(',').map(s => s.trim()).filter(Boolean);
  const lineas = ['*NUEVO ' + (r.canal === 'whatsapp' ? 'WHATSAPP' : 'CORREO') + ' DE CLIENTE · R4*' + (x.urgencia === 'alta' ? ' 🔴 URGENTE' : '')];
  for (const c of campos) {
    const v = x[c];
    if (v !== undefined && v !== null && String(v).trim() !== '') lineas.push('*' + (etiquetas[c] || c) + ':* ' + String(v).trim());
  }
  if (wa.ficha) lineas.push('*Ficha:* ' + wa.ficha);
  lineas.push('_Mensaje #' + r.id + ' · oportunidad #' + r.oportunidad_id + '_');
  const destinos = String(wa.destino || '').split(',').map(s => s.replace(/[^0-9]/g, '')).filter(Boolean);
  for (const number of destinos) {
    out.push({ json: { id: r.id, url: String(wa.url || '').replace(/\\/+$/, ''), instancia: wa.instancia, number, text: lineas.join('\\n') } });
  }
}
return out;`;

const evolutionSend = (name, pos) => node(name, 'n8n-nodes-base.httpRequest', 4.2, pos, {
  method: 'POST',
  url: '={{ $json.url }}/message/sendText/{{ encodeURIComponent($json.instancia) }}',
  authentication: 'genericCredentialType',
  genericAuthType: 'httpHeaderAuth',
  sendBody: true,
  specifyBody: 'json',
  jsonBody: '={{ JSON.stringify({ number: $json.number, text: $json.text }) }}',
  options: { timeout: 20000 }
}, { onError: 'continueErrorOutput', retryOnFail: true, maxTries: 2, waitBetweenTries: 3000, notes: 'Credencial Header Auth «Evolution API R4»: Name = apikey · Value = apikey de la instancia' });

// ---------------------------------------------------------------- 1) Setup DB
const schema = readFileSync(join(root, 'db/schema.sql'), 'utf8');
if (/\$\d/.test(schema)) throw new Error('schema.sql contiene un parámetro posicional (dólar+número): pg-promise fallaría en n8n');
out('R4_setup_db.json', {
  name: 'R4 · Setup DB (esquema v1)',
  nodes: [
    node('Ejecutar a mano', 'n8n-nodes-base.manualTrigger', 1, [0, 0], {}),
    node('Instalar esquema R4', 'n8n-nodes-base.postgres', 2.5, [260, 0], { operation: 'executeQuery', query: schema, options: {} }, { credentials: CRED.postgres, notes: 'Idempotente. Generado desde db/schema.sql' })
  ],
  connections: link([['Ejecutar a mano', 'Instalar esquema R4']]),
  settings,
  pinData: {}
});

// ---------------------------------------------------------------- 2) ECO · Gmail
const NORMALIZAR = `// Normaliza el correo de Gmail (modo no simplificado) al formato de r4_ingest
const out = [];
for (const item of $input.all()) {
  const j = item.json;
  const fromObj = (j.from && j.from.value && j.from.value[0]) || {};
  const fromText = typeof j.from === 'string' ? j.from : ((j.from && j.from.text) || '');
  const email = fromObj.address || (fromText.match(/<([^>]+)>/) || [])[1] || (fromText.match(/[\\w.+-]+@[\\w.-]+/) || [])[0] || '';
  const nombre = (fromObj.name || fromText.replace(/<[^>]+>/, '')).replace(/"/g, '').trim();
  let texto = j.text || '';
  if (!texto && j.html) texto = String(j.html).replace(/<style[\\s\\S]*?<\\/style>/gi, '').replace(/<br\\s*\\/?>/gi, '\\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  texto = String(texto).replace(/\\r/g, '').replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim();
  const corte = texto.search(/\\n(El .{5,90} escribió:|On .{5,90} wrote:|-{3,} ?Mensaje original|-{3,} ?Original Message|De: .+\\n(Enviado|Fecha):)/);
  if (corte > 200) texto = texto.slice(0, corte).trim();
  out.push({ json: {
    canal: 'gmail',
    external_id: j.id,
    thread_id: j.threadId || '',
    remitente_nombre: nombre,
    remitente_email: String(email).toLowerCase(),
    asunto: j.subject || '(sin asunto)',
    cuerpo: texto.slice(0, 12000),
    adjuntos: item.binary ? Object.keys(item.binary).length : (Array.isArray(j.attachments) ? j.attachments.length : 0),
    recibido_at: j.date ? new Date(j.date).toISOString() : new Date().toISOString()
  } });
}
return out;`;

const PREPARAR = `// Petición a OpenAI con salida JSON estricta (esquema ECO ${ECO_VERSION}, ver n8n/eco-prompt.mjs)
const base = ${JSON.stringify(ecoRequestBody({ remitente_nombre: '__N__', remitente_email: '__E__', asunto: '__A__', cuerpo: '__C__', adjuntos: 0 }), null, 2)};
return $input.all().map((it) => {
  const m = it.json.r.msg;
  const body = JSON.parse(JSON.stringify(base));
  body.messages[1].content = 'REMITENTE: ' + m.remitente_nombre + ' <' + m.remitente_email + '>\\nASUNTO: ' + m.asunto + '\\nADJUNTOS: ' + m.adjuntos + '\\n--- CUERPO DEL CORREO ---\\n' + String(m.cuerpo).slice(0, 8000) + '\\n--- FIN ---';
  return { json: { id: it.json.r.id, body } };
});`;

const LEER = `// Lee la respuesta del modelo; si no es JSON válido, deja el mensaje para revisión manual
return $input.all().map((it, i) => {
  const id = $('Preparar petición IA').itemMatching(i).json.id;
  let x;
  try {
    x = JSON.parse(it.json.choices[0].message.content);
  } catch (e) {
    x = { es_cliente: true, motivo: 'ECO no pudo leer la respuesta de la IA: revisar a mano', nombre: '', empresa: '', email: '', telefono: '', tipo_cliente: 'desconocido', servicio: 'Otro', solicita: 'otro', urgencia: 'media', direccion_obra: '', municipio: '', titulo: '', resumen: 'Revisar a mano: la extracción automática falló.' };
  }
  x.modelo = it.json.model || '';
  x.eco = '${ECO_VERSION}';
  return { json: { id, extraccion: x } };
});`;

out('R4_ECO_gmail.json', {
  name: 'R4 · ECO · Gmail → extracción → Postgres → WhatsApp',
  nodes: [
    node('Gmail · correo nuevo', 'n8n-nodes-base.gmailTrigger', 1.2, [0, 0], {
      pollTimes: { item: [{ mode: 'everyMinute' }] },
      simple: false,
      filters: { includeSpamTrash: false, labelIds: ['INBOX'] },
      options: {}
    }, { notes: 'Conectar aquí la credencial Gmail OAuth2 de la cuenta nueva de R4' }),
    node('Normalizar correo', 'n8n-nodes-base.code', 2, [220, 0], { jsCode: NORMALIZAR }),
    pgFn('Registrar mensaje', [440, 0], 'r4_ingest', '$json'),
    ifTrue('¿Mensaje nuevo?', [660, 0], '$json.r.nuevo'),
    node('Preparar petición IA', 'n8n-nodes-base.code', 2, [880, -20], { jsCode: PREPARAR }),
    node('ECO · extraer datos (OpenAI)', 'n8n-nodes-base.httpRequest', 4.2, [1100, -20], {
      method: 'POST',
      url: 'https://api.openai.com/v1/chat/completions',
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'openAiApi',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json.body) }}',
      options: { timeout: 60000 }
    }, { credentials: CRED.openai, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 }),
    node('Leer extracción', 'n8n-nodes-base.code', 2, [1320, -20], { jsCode: LEER }),
    pgFn('Aplicar extracción', [1540, -20], 'r4_aplicar_extraccion', '$json'),
    ifTrue('¿Avisar por WhatsApp?', [1760, -20], '$json.r.es_cliente === true && $json.r.wa && $json.r.wa.activo === true'),
    node('Componer WhatsApp', 'n8n-nodes-base.code', 2, [1980, -40], { jsCode: COMPONER_WA }),
    evolutionSend('Evolution · enviar aviso', [2200, -40]),
    pgFn('Marcar WA enviado', [2420, -120], 'r4_marcar_wa', "{ id: $('Componer WhatsApp').item.json.id, ok: true }"),
    pgFn('Marcar WA fallido', [2420, 60], 'r4_marcar_wa', "{ id: $('Componer WhatsApp').item.json.id, ok: false, detalle: ($json.error && ($json.error.message || $json.error.description)) || JSON.stringify($json).slice(0, 300) }"),
    node('Duplicado: no hacer nada', 'n8n-nodes-base.noOp', 1, [880, 160], {}),
    node('Sin aviso (no cliente o WA sin configurar)', 'n8n-nodes-base.noOp', 1, [1980, 140], {})
  ],
  connections: link([
    ['Gmail · correo nuevo', 'Normalizar correo'],
    ['Normalizar correo', 'Registrar mensaje'],
    ['Registrar mensaje', '¿Mensaje nuevo?'],
    ['¿Mensaje nuevo?', 'Preparar petición IA', 0],
    ['¿Mensaje nuevo?', 'Duplicado: no hacer nada', 1],
    ['Preparar petición IA', 'ECO · extraer datos (OpenAI)'],
    ['ECO · extraer datos (OpenAI)', 'Leer extracción'],
    ['Leer extracción', 'Aplicar extracción'],
    ['Aplicar extracción', '¿Avisar por WhatsApp?'],
    ['¿Avisar por WhatsApp?', 'Componer WhatsApp', 0],
    ['¿Avisar por WhatsApp?', 'Sin aviso (no cliente o WA sin configurar)', 1],
    ['Componer WhatsApp', 'Evolution · enviar aviso'],
    ['Evolution · enviar aviso', 'Marcar WA enviado', 0],
    ['Evolution · enviar aviso', 'Marcar WA fallido', 1]
  ]),
  settings,
  pinData: {}
});

// ---------------------------------------------------------------- 3) API para la plataforma
const respond = (name, pos, expr) => node(name, 'n8n-nodes-base.respondToWebhook', 1.1, pos, {
  respondWith: 'json',
  responseBody: `={{ JSON.stringify(${expr}) }}`,
  options: { responseCode: 200 }
});
out('R4_API.json', {
  name: 'R4 · API de la plataforma (Vercel → Postgres)',
  nodes: [
    node('POST /webhook/r4-api', 'n8n-nodes-base.webhook', 2, [0, 0], {
      httpMethod: 'POST',
      path: 'r4-api',
      authentication: 'headerAuth',
      responseMode: 'responseNode',
      options: {}
    }, { webhookId: uid('webhook:r4-api'), notes: 'Credencial Header Auth «R4 API key»: Name = x-r4-key · Value = el mismo valor que R4_API_KEY en Vercel' }),
    pgFn('r4_api', [240, 0], 'r4_api', '$json.body || {}'),
    ifTrue('¿Enviar WhatsApp?', [480, 0], '$json.r.enviar_wa === true'),
    node('Componer WhatsApp', 'n8n-nodes-base.code', 2, [720, -100], { jsCode: COMPONER_WA }),
    evolutionSend('Evolution · enviar aviso', [940, -100]),
    pgFn('Marcar WA enviado', [1160, -180], 'r4_marcar_wa', "{ id: $('Componer WhatsApp').item.json.id, ok: true }"),
    pgFn('Marcar WA fallido', [1160, -20], 'r4_marcar_wa', "{ id: $('Componer WhatsApp').item.json.id, ok: false, detalle: ($json.error && ($json.error.message || $json.error.description)) || JSON.stringify($json).slice(0, 300) }"),
    respond('Responder (WA enviado)', [1380, -180], "Object.assign({}, $('r4_api').first().json.r, { wa_enviado: true })"),
    respond('Responder (WA fallido)', [1380, -20], "Object.assign({}, $('r4_api').first().json.r, { wa_enviado: false, wa_error: $json.r && $json.r.ok ? 'envío fallido' : 'error' })"),
    respond('Responder', [720, 120], '$json.r')
  ],
  connections: link([
    ['POST /webhook/r4-api', 'r4_api'],
    ['r4_api', '¿Enviar WhatsApp?'],
    ['¿Enviar WhatsApp?', 'Componer WhatsApp', 0],
    ['¿Enviar WhatsApp?', 'Responder', 1],
    ['Componer WhatsApp', 'Evolution · enviar aviso'],
    ['Evolution · enviar aviso', 'Marcar WA enviado', 0],
    ['Evolution · enviar aviso', 'Marcar WA fallido', 1],
    ['Marcar WA enviado', 'Responder (WA enviado)'],
    ['Marcar WA fallido', 'Responder (WA fallido)']
  ]),
  settings,
  pinData: {}
});

// ---------------------------------------------------------------- 4) Documentos IA (facturas en PDF o foto → datos de coste)
const DOC_PREPARAR = `// Petición a OpenAI con el documento (PDF como archivo, foto como imagen) · ${DOC_VERSION}
const b = $json.body || {};
const tipo = String(b.tipo || '');
const datos = String(b.datos || '');
if (!datos || datos.length > 4500000 || !/^[A-Za-z0-9+/=]+$/.test(datos) || !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(tipo)) {
  return [{ json: { invalido: true } }];
}
const contenido = tipo === 'application/pdf'
  ? { type: 'file', file: { filename: String(b.nombre || 'documento.pdf').slice(0, 100), file_data: 'data:application/pdf;base64,' + datos } }
  : { type: 'image_url', image_url: { url: 'data:' + tipo + ';base64,' + datos, detail: 'high' } };
return [{ json: { body: {
  model: 'gpt-4o-mini', temperature: 0,
  response_format: { type: 'json_schema', json_schema: { name: 'documento_r4', strict: true, schema: ${JSON.stringify(DOC_SCHEMA)} } },
  messages: [
    { role: 'system', content: ${JSON.stringify(DOC_PROMPT)} },
    { role: 'user', content: [{ type: 'text', text: 'Extrae los datos de este documento.' }, contenido] }
  ]
} } }];`;
const DOC_LEER = `const r = $json;
if (r.invalido) return [{ json: { ok: false, error: 'archivo no válido (PDF, JPG, PNG o WEBP de hasta 3 MB)' } }];
try {
  const doc = JSON.parse(r.choices[0].message.content);
  return [{ json: { ok: true, version: '${DOC_VERSION}', documento: doc } }];
} catch (e) {
  return [{ json: { ok: false, error: 'la IA no pudo leer el documento', detalle: String((r.error && r.error.message) || e.message || '').slice(0, 200) } }];
}`;
out('R4_documentos.json', {
  name: 'R4 · Documentos IA (facturas PDF/foto → costes)',
  nodes: [
    node('POST /webhook/r4-doc', 'n8n-nodes-base.webhook', 2, [0, 0], {
      httpMethod: 'POST', path: 'r4-doc', authentication: 'headerAuth', responseMode: 'responseNode', options: { rawBody: false }
    }, { webhookId: uid('webhook:r4-doc'), credentials: CRED.r4key, notes: 'Misma credencial «R4 API key» que «R4 · API». Solo la llama Vercel (/api/doc).' }),
    node('Preparar petición IA', 'n8n-nodes-base.code', 2, [240, 0], { jsCode: DOC_PREPARAR }),
    ifTrue('¿Archivo válido?', [460, 0], '!$json.invalido'),
    node('Leer documento (OpenAI)', 'n8n-nodes-base.httpRequest', 4.2, [680, -80], {
      method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: { timeout: 55000 }
    }, { credentials: CRED.openai, onError: 'continueRegularOutput' }),
    node('Leer resultado', 'n8n-nodes-base.code', 2, [900, 0], { jsCode: DOC_LEER }),
    respond('Responder', [1120, 0], '$json')
  ],
  connections: link([
    ['POST /webhook/r4-doc', 'Preparar petición IA'],
    ['Preparar petición IA', '¿Archivo válido?'],
    ['¿Archivo válido?', 'Leer documento (OpenAI)', 0],
    ['¿Archivo válido?', 'Leer resultado', 1],
    ['Leer documento (OpenAI)', 'Leer resultado'],
    ['Leer resultado', 'Responder']
  ]),
  settings: { ...settings, saveDataSuccessExecution: 'none' },
  pinData: {}
});

// ---------------------------------------------------------------- 5) ATLAS equipo (WhatsApp del equipo → agenda, tareas y vehículos)
// Evolution llama a ESTE webhook. Si quien escribe es del equipo (su teléfono está en Equipo y accesos) se atiende aquí;
// si no, el mensaje se reenvía tal cual al flujo original ATLASR4 (/webhook/atlasr4), que no se toca.
// El webhook no lleva clave (Evolution Manager solo admite una URL): por eso, antes de actuar por alguien del equipo,
// «Evolution · confirmar mensaje» comprueba con la apikey de n8n que el mensaje existe de verdad y es de ese número.
const ATLAS_CLIENTES_URL = 'https://r4-n8n.7dklrk.easypanel.host/webhook/atlasr4';
const AT_LEER = `// Mensaje de Evolution API v2 (evento messages.upsert) → datos mínimos para ATLAS equipo
const b = $json.body || {};
const d = b.data || {};
const k = d.key || {};
const m = d.message || {};
let jid = String(k.remoteJid || '');
if (/@lid$/.test(jid)) jid = String(k.senderPn || k.remoteJidAlt || d.senderPn || jid);   // WhatsApp con identificador oculto: el teléfono viene aparte
const numero = jid.replace(/@.*$/, '').replace(/[^0-9]/g, '');
const texto = String(m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) || '').trim();
const esAudio = !!m.audioMessage || d.messageType === 'audioMessage';
const evento = String(b.event || '').toLowerCase().replace(/_/g, '.');
const valido = evento === 'messages.upsert' && k.fromMe !== true && !/@g\\.us$|@broadcast$|@newsletter$/.test(String(k.remoteJid || '')) && numero.length >= 9 && (texto !== '' || esAudio);
return [{ json: { valido, numero, telefono: numero, jid: String(k.remoteJid || '').replace(/@.*$/, ''), texto: texto.slice(0, 2000), es_audio: esAudio && texto === '', msg_id: String(k.id || ''),
  instancia: String(b.instance || ''), server_url: String(b.server_url || '').replace(/\\/$/, ''), original: b } }];`;
const AT_CONFIRMAR = `// El webhook es público y el teléfono viene en el cuerpo: antes de actuar en nombre de alguien del equipo se comprueba con Evolution
// (con su apikey, que solo tiene n8n) que ese mensaje existe y es de ese número. Un POST inventado no pasa de aquí.
const m = $('Leer mensaje').first().json;
const s = JSON.stringify($json || {});
const id = String(m.msg_id || '');
const confirmado = id.length >= 8 && s.includes('"' + id + '"') && ((m.numero && s.includes(m.numero)) || (m.jid && s.includes(m.jid)));
return [{ json: { confirmado, motivo: confirmado ? '' : (id.length < 8 ? 'el mensaje no trae identificador' : 'Evolution no devuelve ese mensaje para ese número') } }];`;
const AT_AUDIO = `// El audio que devuelve Evolution (base64) → archivo para la transcripción
const r = $json;
const b64 = String(r.base64 || (r.data && r.data.base64) || '');
if (!b64) return [{ json: { sin_audio: true } }];
const mime = String(r.mimetype || 'audio/ogg').split(';')[0];
const bin = await this.helpers.prepareBinaryData(Buffer.from(b64, 'base64'), 'audio.' + (mime.includes('mpeg') ? 'mp3' : mime.includes('mp4') ? 'm4a' : 'ogg'), mime);
return [{ json: {}, binary: { data: bin } }];`;
const AT_PREPARAR = `// Petición a OpenAI con salida JSON estricta (${ATLAS_VERSION}, ver n8n/atlas-equipo-prompt.mjs)
const atlasContexto = ${atlasContexto.toString()};
const m = $('Leer mensaje').first().json;
const c = $('Contexto (quién escribe)').first().json.r;
const mensaje = m.es_audio ? String($json.text || '').trim() : m.texto;
if (!mensaje) return [{ json: { vacio: true } }];
return [{ json: { mensaje, body: {
  model: ${JSON.stringify(ATLAS_MODEL)}, temperature: 0,
  response_format: { type: 'json_schema', json_schema: { name: 'accion_atlas_equipo', strict: true, schema: ${JSON.stringify(ATLAS_SCHEMA)} } },
  messages: [
    { role: 'system', content: ${JSON.stringify(ATLAS_PROMPT)} },
    { role: 'user', content: atlasContexto(c) + '\\n\\nMENSAJE DEL EQUIPO:\\n"""\\n' + mensaje.slice(0, 2000) + '\\n"""' }
  ]
} } }];`;
const AT_LEER_ACCION = `// Respuesta del modelo → acción para r4_atlas (si no se entiende: ayuda)
const ACCIONES = ${JSON.stringify(ACCIONES)}, CLASES = ${JSON.stringify(CLASES)};
${atlasAccion.toString()}
const m = $('Leer mensaje').first().json;
let x = null;
try { x = JSON.parse($json.choices[0].message.content); } catch (e) { x = { tipo: 'ayuda' }; }
return [{ json: { telefono: m.telefono, accion: atlasAccion(x), atlas: '${ATLAS_VERSION}' } }];`;
const AT_COMPONER = `// Respuesta de r4_atlas → mensaje para Evolution (y, si es una consulta de agenda con citas, la imagen)
const m = $('Leer mensaje').first().json;
const c = $('Contexto (quién escribe)').first().json.r || {};
const r = $json.r || {};
const wa = c.wa || {};
const img = r.imagen && Array.isArray(r.imagen.filas) && r.imagen.filas.length && wa.plataforma_url ? Object.assign({}, r.imagen, { pie: c.hora || '' }) : null;
return [{ json: { url: wa.url || m.server_url, instancia: wa.instancia || m.instancia, number: m.numero,
  text: String(r.respuesta || 'No he podido hacerlo ahora. Prueba otra vez en un momento.').slice(0, 3500), imagen: img, plataforma: wa.plataforma_url || '' } }];`;
const evoNode = (name, pos, parameters, extra = {}) => node(name, 'n8n-nodes-base.httpRequest', 4.2, pos,
  { method: 'POST', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true, specifyBody: 'json', options: { timeout: 30000 }, ...parameters },
  { credentials: CRED.evolution, retryOnFail: true, maxTries: 2, waitBetweenTries: 3000, onError: 'continueRegularOutput', ...extra });
const reenviar = (name, pos, cuerpo, nota) => node(name, 'n8n-nodes-base.httpRequest', 4.2, pos,
  { method: 'POST', url: ATLAS_CLIENTES_URL, sendBody: true, specifyBody: 'json', jsonBody: cuerpo, options: { timeout: 15000 } }, { onError: 'continueRegularOutput', notes: nota });

out('R4_ATLAS_equipo.json', {
  name: 'R4 · ATLAS equipo (WhatsApp → agenda, tareas y vehículos)',
  nodes: [
    node('POST /webhook/atlas-equipo', 'n8n-nodes-base.webhook', 2, [0, 0], { httpMethod: 'POST', path: 'atlas-equipo', responseMode: 'onReceived', options: {} },
      { webhookId: uid('webhook:atlas-equipo'), notes: 'Poner ESTA URL como webhook de la instancia de Evolution (evento MESSAGES_UPSERT). Los mensajes de clientes se reenvían solos a ATLASR4.' }),
    node('Leer mensaje', 'n8n-nodes-base.code', 2, [220, 0], { jsCode: AT_LEER }),
    ifTrue('¿Mensaje de una persona?', [440, 0], '$json.valido === true'),
    pgFn('Contexto (quién escribe)', [660, -60], 'r4_atlas', "{ op: 'contexto', telefono: $json.telefono }", { onError: 'continueRegularOutput', notes: 'Si la base de datos no responde, el mensaje sigue su camino al ATLAS de clientes: nadie se queda sin contestar.' }),
    ifTrue('¿Es del equipo?', [880, -60], '($json.r || {}).equipo === true'),
    evoNode('Evolution · confirmar mensaje', [880, -260], {
      url: "={{ ($('Contexto (quién escribe)').first().json.r.wa || {}).url || $('Leer mensaje').first().json.server_url }}/chat/findMessages/{{ encodeURIComponent(($('Contexto (quién escribe)').first().json.r.wa || {}).instancia || $('Leer mensaje').first().json.instancia) }}",
      jsonBody: "={{ JSON.stringify({ where: { key: { id: $('Leer mensaje').first().json.msg_id } } }) }}" },
      { notes: 'Pregunta a Evolution (con su apikey) por el mensaje recibido. Sin esta confirmación no se apunta ni se anula nada.' }),
    node('Comprobar mensaje', 'n8n-nodes-base.code', 2, [1100, -260], { jsCode: AT_CONFIRMAR }),
    ifTrue('¿Mensaje confirmado?', [1100, -400], '$json.confirmado === true'),
    node('Mensaje no confirmado: no se hace nada', 'n8n-nodes-base.noOp', 1, [1320, -460], {}, { notes: 'Evolution no reconoce ese mensaje para ese número (o no guarda los mensajes: DATABASE_SAVE_DATA_NEW_MESSAGE). No se contesta para no servir de altavoz a mensajes falsos.' }),
    ifTrue('¿Es un audio?', [1100, -140], "$('Leer mensaje').first().json.es_audio === true"),
    evoNode('Evolution · bajar audio', [1320, -260], {
      url: "={{ $('Contexto (quién escribe)').first().json.r.wa.url || $('Leer mensaje').first().json.server_url }}/chat/getBase64FromMediaMessage/{{ encodeURIComponent($('Contexto (quién escribe)').first().json.r.wa.instancia || $('Leer mensaje').first().json.instancia) }}",
      jsonBody: "={{ JSON.stringify({ message: { key: { id: $('Leer mensaje').first().json.msg_id } }, convertToMp4: false }) }}" }),
    node('Audio a archivo', 'n8n-nodes-base.code', 2, [1540, -260], { jsCode: AT_AUDIO }),
    ifTrue('¿Audio descargado?', [1760, -260], '!$json.sin_audio'),
    node('Transcribir (OpenAI)', 'n8n-nodes-base.httpRequest', 4.2, [1980, -320], {
      method: 'POST', url: 'https://api.openai.com/v1/audio/transcriptions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
      sendBody: true, contentType: 'multipart-form-data',
      bodyParameters: { parameters: [{ parameterType: 'formBinaryData', name: 'file', inputDataFieldName: 'data' }, { name: 'model', value: 'whisper-1' }, { name: 'language', value: 'es' }] },
      options: { timeout: 60000 }
    }, { credentials: CRED.openai, onError: 'continueRegularOutput' }),
    node('Preparar petición IA', 'n8n-nodes-base.code', 2, [2200, -140], { jsCode: AT_PREPARAR }),
    ifTrue('¿Hay mensaje?', [2420, -140], '!$json.vacio'),
    node('ATLAS · entender (OpenAI)', 'n8n-nodes-base.httpRequest', 4.2, [2640, -200], {
      method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: { timeout: 45000 }
    }, { credentials: CRED.openai, retryOnFail: true, maxTries: 2, waitBetweenTries: 3000, onError: 'continueRegularOutput' }),
    node('Leer acción', 'n8n-nodes-base.code', 2, [2860, -200], { jsCode: AT_LEER_ACCION }),
    node('Audio sin texto', 'n8n-nodes-base.code', 2, [2860, -40], { jsCode: "// audio que no se pudo bajar o transcribir: ATLAS contesta con la ayuda\nreturn [{ json: { telefono: $('Leer mensaje').first().json.telefono, accion: { tipo: 'ayuda' } } }];" }),
    pgFn('Ejecutar (r4_atlas)', [3080, -140], 'r4_atlas', '{ telefono: $json.telefono, accion: $json.accion }', { onError: 'continueRegularOutput', notes: 'Si falla, la persona recibe «no he podido hacerlo ahora» en vez de silencio.' }),
    node('Componer respuesta', 'n8n-nodes-base.code', 2, [3300, -140], { jsCode: AT_COMPONER }),
    evoNode('Evolution · responder', [3520, -220], {
      url: '={{ $json.url }}/message/sendText/{{ encodeURIComponent($json.instancia) }}', jsonBody: '={{ JSON.stringify({ number: $json.number, text: $json.text }) }}' }),
    ifTrue('¿Mandar imagen?', [3520, -40], '!!$json.imagen'),
    node('Plataforma · dibujar agenda', 'n8n-nodes-base.httpRequest', 4.2, [3740, -60], {
      method: 'POST', url: '={{ $json.plataforma }}/api/agenda-img', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.imagen) }}', options: { timeout: 20000 }
    }, { credentials: CRED.r4key, onError: 'continueRegularOutput', notes: 'Misma credencial «R4 API key» (cabecera x-r4-key) con la que Vercel llama a n8n.' }),
    ifTrue('¿Imagen lista?', [3960, -60], '$json.ok === true && !!$json.png'),
    evoNode('Evolution · enviar imagen', [4180, -80], {
      url: "={{ $('Componer respuesta').first().json.url }}/message/sendMedia/{{ encodeURIComponent($('Componer respuesta').first().json.instancia) }}",
      jsonBody: "={{ JSON.stringify({ number: $('Componer respuesta').first().json.number, mediatype: 'image', mimetype: 'image/png', media: $json.png, fileName: 'agenda.png', caption: $('Componer respuesta').first().json.imagen.titulo }) }}" }),
    reenviar('Reenviar a ATLAS clientes', [1100, 80], "={{ JSON.stringify($('Leer mensaje').first().json.original) }}",
      'No es del equipo: lo atiende el ATLAS de clientes (flujo ATLASR4), con el mismo cuerpo que mandó Evolution.'),
    reenviar('Reenviar lo demás a ATLAS clientes', [660, 120], '={{ JSON.stringify($json.original) }}',
      'Lo que no es un mensaje de una persona (estados, grupos, mensajes propios) pasa igual que antes.')
  ],
  connections: link([
    ['POST /webhook/atlas-equipo', 'Leer mensaje'],
    ['Leer mensaje', '¿Mensaje de una persona?'],
    ['¿Mensaje de una persona?', 'Contexto (quién escribe)', 0],
    ['¿Mensaje de una persona?', 'Reenviar lo demás a ATLAS clientes', 1],
    ['Contexto (quién escribe)', '¿Es del equipo?'],
    ['¿Es del equipo?', 'Evolution · confirmar mensaje', 0],
    ['Evolution · confirmar mensaje', 'Comprobar mensaje'],
    ['Comprobar mensaje', '¿Mensaje confirmado?'],
    ['¿Mensaje confirmado?', '¿Es un audio?', 0],
    ['¿Mensaje confirmado?', 'Mensaje no confirmado: no se hace nada', 1],
    ['¿Es del equipo?', 'Reenviar a ATLAS clientes', 1],
    ['¿Es un audio?', 'Evolution · bajar audio', 0],
    ['¿Es un audio?', 'Preparar petición IA', 1],
    ['Evolution · bajar audio', 'Audio a archivo'],
    ['Audio a archivo', '¿Audio descargado?'],
    ['¿Audio descargado?', 'Transcribir (OpenAI)', 0],
    ['¿Audio descargado?', 'Audio sin texto', 1],
    ['Transcribir (OpenAI)', 'Preparar petición IA'],
    ['Preparar petición IA', '¿Hay mensaje?'],
    ['¿Hay mensaje?', 'ATLAS · entender (OpenAI)', 0],
    ['¿Hay mensaje?', 'Audio sin texto', 1],
    ['ATLAS · entender (OpenAI)', 'Leer acción'],
    ['Leer acción', 'Ejecutar (r4_atlas)'],
    ['Audio sin texto', 'Ejecutar (r4_atlas)'],
    ['Ejecutar (r4_atlas)', 'Componer respuesta'],
    ['Componer respuesta', 'Evolution · responder'],
    ['Componer respuesta', '¿Mandar imagen?'],
    ['¿Mandar imagen?', 'Plataforma · dibujar agenda', 0],
    ['Plataforma · dibujar agenda', '¿Imagen lista?'],
    ['¿Imagen lista?', 'Evolution · enviar imagen', 0]
  ]),
  settings,
  pinData: {}
});

// ---------------------------------------------------------------- 6) Avisos diarios (v1.10): vehículos → WhatsApp de Dirección
// Cada mañana (lunes a sábado, 8:00 de Mallorca) pregunta a Postgres qué hay que avisar. La función r4_avisos_diarios decide:
// solo contesta «enviar» cuando cambia lo que hay que avisar o, si sigue igual, los lunes. Así no repite lo mismo a diario.
const AV_COMPONER = `// Un mensaje por cada número de Dirección (r4_config.wa_destino_direccion). Sin nada que avisar, el flujo acaba aquí.
const r = $json.r || {};
if (r.enviar !== true || !r.wa || !r.wa.text || !r.huella) return [];
const destinos = String(r.wa.destino || '').split(',').map((s) => s.replace(/[^0-9]/g, '')).filter(Boolean);
return destinos.map((number) => ({ json: { url: String(r.wa.url || '').replace(/\\/+$/, ''), instancia: r.wa.instancia, number, text: String(r.wa.text).slice(0, 3500), huella: r.huella } }));`;
out('R4_avisos_diarios.json', {
  name: 'R4 · Avisos diarios (vehículos → WhatsApp de Dirección)',
  nodes: [
    node('Cada mañana a las 8:00', 'n8n-nodes-base.scheduleTrigger', 1.2, [0, 0], { rule: { interval: [{ field: 'cronExpression', expression: '0 8 * * 1-6' }] } },
      { notes: 'Lunes a sábado a las 8:00 (hora de Mallorca: la zona horaria va en los ajustes del flujo).' }),
    node('¿Qué hay que avisar?', 'n8n-nodes-base.postgres', 2.5, [220, 0], { operation: 'executeQuery', query: 'SELECT r4_avisos_diarios() AS r', options: {} },
      { credentials: CRED.postgres, notes: 'La función decide si toca enviar (cambios o lunes) y redacta el mensaje, pero NO lo da por enviado. Se apaga con vehiculos_aviso_wa = false.' }),
    node('Componer avisos', 'n8n-nodes-base.code', 2, [440, 0], { jsCode: AV_COMPONER }),
    evoNode('Evolution · avisar a Dirección', [660, 0], {
      url: '={{ $json.url }}/message/sendText/{{ encodeURIComponent($json.instancia) }}', jsonBody: '={{ JSON.stringify({ number: $json.number, text: $json.text }) }}' },
      { onError: 'continueErrorOutput', notes: 'Salida 1 = enviado · salida 2 = fallo (no se apunta como enviado; queda como evento crítico en Mission Control).' }),
    pgFn('Apuntar el envío', [880, -60], 'r4_avisos_diarios', "{ op: 'enviado', huella: $('Componer avisos').first().json.huella }",
      { notes: 'Solo si Evolution aceptó el mensaje. Con varios números de Dirección se apunta una sola vez, y solo si los avisos siguen siendo los que se enviaron.' }),
    pgFn('Apuntar el fallo', [880, 80], 'r4_avisos_diarios',
      "{ op: 'fallo', error: String(($json.error && ($json.error.message || $json.error.description)) || $json.error || $json.message || 'sin respuesta de Evolution').slice(0, 200) }",
      { notes: 'Evolution no aceptó el mensaje (QR sin vincular, número mal escrito, servicio caído): evento crítico que Dirección ve en «ATLAS · control en tiempo real». Si no llegó a ningún número, mañana se reintenta.' })
  ],
  connections: link([
    ['Cada mañana a las 8:00', '¿Qué hay que avisar?'],
    ['¿Qué hay que avisar?', 'Componer avisos'],
    ['Componer avisos', 'Evolution · avisar a Dirección'],
    ['Evolution · avisar a Dirección', 'Apuntar el envío', 0],
    ['Evolution · avisar a Dirección', 'Apuntar el fallo', 1]
  ]),
  settings,
  pinData: {}
});
