import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';

const MAX_BODY_BYTES = 1024 * 1024;
const STATIC_FILES = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/jarvis-core.js', ['jarvis-core.js', 'text/javascript; charset=utf-8']],
  ['/sw.js', ['sw.js', 'text/javascript; charset=utf-8']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']]
]);

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

function json(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let bytes = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        tooLarge = true;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) { reject(Object.assign(new Error('Request body too large'), { code: 'BODY_TOO_LARGE' })); return; }
      try { resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('Invalid JSON'), { code: 'INVALID_JSON' })); }
    });
    req.on('error', reject);
  });
}

function validateMessages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 40) return false;
  let total = 0;
  for (const item of value) {
    if (!item || !['system', 'user', 'assistant'].includes(item.role) || typeof item.content !== 'string') return false;
    total += item.content.length;
    if (item.content.length > 32000 || total > 100000) return false;
  }
  return true;
}

async function getOllamaState(config, fetchImpl) {
  try {
    const [tagResponse, psResponse] = await Promise.all([
      fetchImpl(`${config.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(4000) }),
      fetchImpl(`${config.ollamaUrl}/api/ps`, { signal: AbortSignal.timeout(4000) }).catch(() => null)
    ]);
    if (!tagResponse.ok) return { connected: false, modelAvailable: false, models: [], processor: 'unbekannt' };
    const tags = await tagResponse.json();
    const models = Array.isArray(tags.models) ? tags.models.map(item => String(item.name || item.model || '')).filter(Boolean) : [];
    const modelAvailable = models.some(name => name === config.model || (name.endsWith(':latest') && name.slice(0, -7) === config.model));
    let processor = 'nicht geladen';
    if (psResponse?.ok) {
      const running = (await psResponse.json()).models?.find(item => item.name === config.model || item.model === config.model);
      if (running) {
        const total = Number(running.size) || 0;
        const vram = Number(running.size_vram) || 0;
        processor = vram <= 0 ? 'CPU' : total > 0 && vram < total ? 'GPU + CPU' : 'GPU';
      }
    }
    return { connected: true, modelAvailable, models, processor };
  } catch {
    return { connected: false, modelAvailable: false, models: [], processor: 'unbekannt' };
  }
}

function originAllowed(req, config) {
  return !req.headers.origin || config.allowedOrigins.includes(req.headers.origin);
}

function corsHeaders(req, config) {
  const headers = { Vary: 'Origin' };
  if (req.headers.origin && config.allowedOrigins.includes(req.headers.origin)) {
    headers['Access-Control-Allow-Origin'] = req.headers.origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers['Access-Control-Max-Age'] = '600';
    if (req.headers['access-control-request-private-network'] === 'true') headers['Access-Control-Allow-Private-Network'] = 'true';
  }
  return headers;
}

async function serveStatic(res, pathname, config, projectRoot) {
  const fileInfo = STATIC_FILES.get(pathname);
  if (!fileInfo) return false;
  const [fileName, contentType] = fileInfo;
  let content = await readFile(resolve(projectRoot, fileName));
  if (fileName === 'index.html' || fileName === 'sw.js') content = Buffer.from(content.toString('utf8').replaceAll('__JARVIS_BUILD_ID__', config.buildId || 'local-dev'));
  res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': content.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(content);
  return true;
}

async function streamOllama(res, upstream, config) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const reader = upstream.body?.getReader();
  if (!reader) {
    res.write('event: error\ndata: {"code":"OLLAMA_EMPTY_STREAM","message":"Der Modellserver hat keinen Antwortstrom geliefert."}\n\n');
    return res.end();
  }
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        let frame;
        try { frame = JSON.parse(line); } catch { continue; }
        if (frame.error) {
          res.write('event: error\ndata: {"code":"OLLAMA_GENERATION_FAILED","message":"Ollama konnte die Antwort nicht erzeugen."}\n\n');
          return res.end();
        }
        if (typeof frame.message?.content === 'string' && frame.message.content) res.write(`event: token\ndata: ${JSON.stringify({ text: frame.message.content })}\n\n`);
        if (frame.done) {
          res.write(`event: done\ndata: ${JSON.stringify({ model: config.model, done: true })}\n\n`);
          return res.end();
        }
      }
      if (done) break;
    }
    if (buffer.trim()) {
      try {
        const frame = JSON.parse(buffer);
        if (frame.error) {
          res.write('event: error\ndata: {"code":"OLLAMA_GENERATION_FAILED","message":"Ollama konnte die Antwort nicht erzeugen."}\n\n');
          return res.end();
        }
        if (typeof frame.message?.content === 'string' && frame.message.content) res.write(`event: token\ndata: ${JSON.stringify({ text: frame.message.content })}\n\n`);
        if (frame.done) res.write(`event: done\ndata: ${JSON.stringify({ model: config.model, done: true })}\n\n`);
      } catch { /* ignore an incomplete final frame */ }
    }
  } catch {
    if (!res.destroyed) res.write('event: error\ndata: {"code":"OLLAMA_STREAM_INTERRUPTED","message":"Die lokale Modellverbindung wurde unterbrochen."}\n\n');
  } finally {
    try { await reader.cancel(); } catch { /* reader is already closed */ }
    if (!res.writableEnded && !res.destroyed) res.end();
  }
}

export function createJarvisServer({ config, fetchImpl = fetch, logger = console, projectRoot = resolve(import.meta.dirname, '..') }) {
  if (!config?.token || String(config.token).length < 32) throw new Error('JARVIS_TOKEN must contain at least 32 characters.');
  const host = config.host || '127.0.0.1';
  const remoteBind = !['127.0.0.1', '::1', 'localhost'].includes(host);
  if (remoteBind && (!config.tls?.keyPath || !config.tls?.certPath)) throw new Error('TLS_REQUIRED_FOR_LAN_BIND');
  const handler = (req, res) => {
    const started = Date.now();
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const finish = (status, code = 'ok') => logger.info?.(`[jarvis-api] ${req.method} ${pathname} ${status} ${code} ${Date.now() - started}ms`);
    void (async () => {
      try {
        if (!originAllowed(req, config)) { json(res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Diese Webadresse ist nicht freigegeben.' } }); finish(403, 'origin-denied'); return; }
        if (req.method === 'OPTIONS') { res.writeHead(204, corsHeaders(req, config)); res.end(); finish(204); return; }
        if (!pathname.startsWith('/api/')) {
          if (req.method === 'GET' && await serveStatic(res, pathname, config, projectRoot)) { finish(200); return; }
          json(res, 404, { error: { code: 'NOT_FOUND', message: 'Pfad nicht gefunden.' } }); finish(404, 'not-found'); return;
        }
        const auth = String(req.headers.authorization || '');
        if (!auth.startsWith('Bearer ') || !safeEqual(auth.slice(7), config.token)) { json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'Ungültiges oder fehlendes Verbindungstoken.' } }, corsHeaders(req, config)); finish(401, 'auth-denied'); return; }
        if (req.method === 'GET' && pathname === '/api/health') {
          const state = await getOllamaState(config, fetchImpl);
          json(res, 200, { status: state.connected ? (state.modelAvailable ? 'ready' : 'model-missing') : 'ollama-unavailable', ollamaConnected: state.connected, configuredModel: config.model, modelAvailable: state.modelAvailable, installedModels: state.models, processor: state.processor, build: config.buildId || 'local-dev' }, corsHeaders(req, config));
          finish(200, state.modelAvailable ? 'ready' : state.connected ? 'model-missing' : 'ollama-offline'); return;
        }
        if (req.method === 'POST' && pathname === '/api/chat') {
          let input;
          try { input = await readBody(req); }
          catch (error) { const status = error.code === 'BODY_TOO_LARGE' ? 413 : 400; json(res, status, { error: { code: error.code || 'INVALID_JSON', message: status === 413 ? 'Die Anfrage ist zu groß.' : 'Die Anfrage enthält kein gültiges JSON.' } }, corsHeaders(req, config)); finish(status, error.code || 'invalid-json'); return; }
          if (!validateMessages(input.messages)) { json(res, 400, { error: { code: 'INVALID_MESSAGES', message: 'Der Nachrichtenverlauf ist ungültig oder zu groß.' } }, corsHeaders(req, config)); finish(400, 'invalid-messages'); return; }
          const state = await getOllamaState(config, fetchImpl);
          if (!state.connected) { json(res, 503, { error: { code: 'OLLAMA_UNAVAILABLE', message: 'Ollama ist auf dem Windows-PC nicht erreichbar.' } }, corsHeaders(req, config)); finish(503, 'ollama-offline'); return; }
          if (!state.modelAvailable) { json(res, 409, { error: { code: 'MODEL_NOT_INSTALLED', message: `Das konfigurierte Modell ${config.model} ist nicht installiert.` } }, corsHeaders(req, config)); finish(409, 'model-missing'); return; }
          const abort = new AbortController();
          res.on('close', () => { if (!res.writableEnded) abort.abort(); });
          const timeout = setTimeout(() => abort.abort(), config.requestTimeoutMs || 300000);
          try {
            const stream = input.stream !== false;
            const upstream = await fetchImpl(`${config.ollamaUrl}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abort.signal, body: JSON.stringify({ model: config.model, messages: input.messages, stream, think: config.think === true, options: { temperature: config.temperature ?? 0.7, top_p: config.topP ?? 0.8, top_k: config.topK ?? 20, repeat_penalty: config.repeatPenalty ?? 1, num_ctx: config.contextLength ?? 8192, num_predict: config.maxTokens ?? 512 } }) });
            if (!upstream.ok) { json(res, 502, { error: { code: 'OLLAMA_REQUEST_FAILED', message: 'Ollama hat die Anfrage abgelehnt.' } }, corsHeaders(req, config)); finish(502, 'ollama-error'); return; }
            if (input.stream === false) {
              const result = await upstream.json();
              json(res, 200, { model: config.model, message: { role: 'assistant', content: result.message?.content || '' }, done: Boolean(result.done) }, corsHeaders(req, config)); finish(200); return;
            }
            if (req.headers.origin && config.allowedOrigins.includes(req.headers.origin)) res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
            res.setHeader('Vary', 'Origin');
            await streamOllama(res, upstream, config);
            finish(200);
          } catch {
            if (!res.headersSent) json(res, 502, { error: { code: 'OLLAMA_REQUEST_FAILED', message: 'Die Verbindung zum lokalen Modell wurde unterbrochen.' } }, corsHeaders(req, config));
            finish(502, 'ollama-error');
          } finally { clearTimeout(timeout); }
          return;
        }
        json(res, 404, { error: { code: 'NOT_FOUND', message: 'API-Pfad nicht gefunden.' } }, corsHeaders(req, config)); finish(404, 'not-found');
      } catch {
        if (!res.headersSent) json(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Der lokale Server konnte die Anfrage nicht verarbeiten.' } }, corsHeaders(req, config));
        finish(500, 'internal-error');
      }
    })();
  };
  if (remoteBind) {
    const key = readFileSync(config.tls.keyPath);
    const cert = readFileSync(config.tls.certPath);
    return https.createServer({ key, cert, minVersion: 'TLSv1.2' }, handler);
  }
  return http.createServer(handler);
}

export async function loadConfig(configPath = resolve(import.meta.dirname, 'local', 'config.json')) {
  const raw = JSON.parse(await readFile(configPath, 'utf8'));
  return {
    host: raw.host || '127.0.0.1', port: Number(raw.port) || 8765, token: raw.token,
    model: raw.model || 'qwen3:14b', ollamaUrl: String(raw.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/$/, ''),
    allowedOrigins: Array.isArray(raw.allowedOrigins) ? raw.allowedOrigins : ['https://elfhame888.github.io'],
    tls: raw.tls, buildId: raw.buildId || 'local-dev', contextLength: Number(raw.contextLength) || 8192,
    maxTokens: Number(raw.maxTokens) || 512, temperature: Number.isFinite(Number(raw.temperature)) ? Number(raw.temperature) : 0.7,
    topP: Number.isFinite(Number(raw.topP)) ? Number(raw.topP) : 0.8, topK: Number(raw.topK) || 20,
    repeatPenalty: Number.isFinite(Number(raw.repeatPenalty)) ? Number(raw.repeatPenalty) : 1,
    think: raw.think === true
  };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const config = await loadConfig(process.env.JARVIS_CONFIG || undefined);
  const server = createJarvisServer({ config });
  server.listen(config.port, config.host, () => console.info(`[jarvis-api] bereit auf ${config.host}:${config.port}; Modell=${config.model}; TLS=${Boolean(config.tls)}; Chattexte werden nicht protokolliert.`));
}
