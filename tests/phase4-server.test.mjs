import test from 'node:test';
import assert from 'node:assert/strict';
import { createJarvisServer } from '../server/jarvis-server.mjs';

const token = 'test-token-' + 'x'.repeat(40);
const origin = 'https://elfhame888.github.io';
const quietLogger = { info() {} };
const baseConfig = { host: '127.0.0.1', token, model: 'qwen3:14b', ollamaUrl: 'http://ollama.test', allowedOrigins: [origin], buildId: 'test-build', contextLength: 8192, maxTokens: 512 };

function fakeFetch({ modelInstalled = true, onChat = () => {} } = {}) {
  return async (url, options = {}) => {
    if (url.endsWith('/api/tags')) return new Response(JSON.stringify({ models: modelInstalled ? [{ name: 'qwen3:14b' }] : [] }), { headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/api/ps')) return new Response(JSON.stringify({ models: [{ name: 'qwen3:14b', size: 100, size_vram: 92 }] }), { headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/api/chat')) {
      onChat(JSON.parse(options.body));
      const stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"message":{"content":"Hallo "},"done":false}\n{"message":{"content":"Miss Stark."},"done":true}\n')); controller.close(); } });
      return new Response(stream, { headers: { 'Content-Type': 'application/x-ndjson' } });
    }
    throw new Error('Unexpected test URL');
  };
}

async function withServer(options, run) {
  const server = createJarvisServer({ config: { ...baseConfig, ...options.config }, fetchImpl: options.fetchImpl || fakeFetch(), logger: options.logger || quietLogger });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test('LAN bind refuses cleartext and requires a certificate configuration', () => {
  assert.throws(() => createJarvisServer({ config: { ...baseConfig, host: '0.0.0.0' }, fetchImpl: fakeFetch(), logger: quietLogger }), /TLS_REQUIRED_FOR_LAN_BIND/);
  assert.throws(() => createJarvisServer({ config: { ...baseConfig, token: 'short' }, fetchImpl: fakeFetch(), logger: quietLogger }), /at least 32/);
});

test('health is authenticated and reports configured model and observed processor split', async () => {
  await withServer({}, async base => {
    const denied = await fetch(base + '/api/health');
    assert.equal(denied.status, 401);
    const response = await fetch(base + '/api/health', { headers: { Authorization: `Bearer ${token}`, Origin: origin } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    assert.deepEqual(await response.json(), { status: 'ready', ollamaConnected: true, configuredModel: 'qwen3:14b', modelAvailable: true, installedModels: ['qwen3:14b'], processor: 'GPU + CPU', build: 'test-build' });
  });
});

test('local static app responses use the configured build id and do not require the API token', async () => {
  await withServer({}, async base => {
    const response = await fetch(base + '/');
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /<meta name="jarvis-build-id" content="test-build">/);
    assert.doesNotMatch(html, /__JARVIS_BUILD_ID__/);
  });
});

test('CORS preflight is limited to configured origin and allows private-network preflight only there', async () => {
  await withServer({}, async base => {
    const allowed = await fetch(base + '/api/health', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Private-Network': 'true' } });
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
    assert.equal(allowed.headers.get('access-control-allow-private-network'), 'true');
    const denied = await fetch(base + '/api/health', { headers: { Origin: 'https://other.example', Authorization: `Bearer ${token}` } });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error.code, 'ORIGIN_NOT_ALLOWED');
  });
});

test('streaming chat forwards role history and server-owned generation limits without logging chat text', async () => {
  let forwarded;
  const logs = [];
  const logger = { info(value) { logs.push(value); } };
  await withServer({ fetchImpl: fakeFetch({ onChat: value => { forwarded = value; } }), logger }, async base => {
    const messages = [{ role: 'system', content: 'Deutsch antworten' }, { role: 'user', content: 'Private Testfrage 9182' }];
    const response = await fetch(base + '/api/chat', { method: 'POST', headers: { Authorization: `Bearer ${token}`, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages, stream: true }) });
    assert.equal(response.status, 200);
    const stream = await response.text();
    assert.match(stream, /event: token/);
    assert.match(stream, /Hallo /);
    assert.match(stream, /event: done/);
    assert.deepEqual(forwarded.messages, messages);
    assert.equal(forwarded.model, 'qwen3:14b');
    assert.equal(forwarded.options.num_ctx, 8192);
    assert.equal(forwarded.options.num_predict, 512);
    assert.equal(forwarded.think, false);
    assert.ok(logs.every(line => !line.includes('Private Testfrage 9182') && !line.includes('Hallo Miss Stark')));
  });
});

test('invalid roles and missing model fail before generation', async () => {
  await withServer({}, async base => {
    const invalid = await fetch(base + '/api/chat', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'tool', content: 'run command' }] }) });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error.code, 'INVALID_MESSAGES');
  });
  await withServer({ fetchImpl: fakeFetch({ modelInstalled: false }) }, async base => {
    const response = await fetch(base + '/api/chat', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] }) });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, 'MODEL_NOT_INSTALLED');
  });
});

test('non-streaming requests ask Ollama for a JSON response and return it without storing text in logs', async () => {
  let forwarded;
  const logs = [];
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith('/api/tags')) return new Response(JSON.stringify({ models: [{ name: 'qwen3:14b' }] }));
    if (url.endsWith('/api/ps')) return new Response(JSON.stringify({ models: [] }));
    if (url.endsWith('/api/chat')) {
      forwarded = JSON.parse(options.body);
      return new Response(JSON.stringify({ model: 'qwen3:14b', message: { role: 'assistant', content: 'Lokale Antwort.' }, done: true }));
    }
    throw new Error('Unexpected test URL');
  };
  await withServer({ fetchImpl, logger: { info(line) { logs.push(line); } } }, async base => {
    const response = await fetch(base + '/api/chat', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'Private Anfrage' }], stream: false }) });
    assert.equal(response.status, 200);
    assert.equal(forwarded.stream, false);
    assert.equal((await response.json()).message.content, 'Lokale Antwort.');
    assert.ok(logs.every(line => !line.includes('Private Anfrage') && !line.includes('Lokale Antwort.')));
  });
});

test('oversized request is rejected with 413 without destroying the response socket', async () => {
  await withServer({}, async base => {
    const response = await fetch(base + '/api/chat', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'x'.repeat(1024 * 1024 + 10) }] }) });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).error.code, 'BODY_TOO_LARGE');
  });
});
