import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../jarvis-core.js');
const core = globalThis.JarvisCore;
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('Qwen3 model and non-thinking generation options are explicit and bounded', () => {
  assert.equal(core.LOCAL_MODEL_ID, 'Qwen3-1.7B-q4f16_1-MLC');
  assert.deepEqual({ ...core.LOCAL_GENERATION_OPTIONS }, {
    temperature: 0.7,
    top_p: 0.8,
    repetition_penalty: 1.0,
    max_tokens: 256,
    extra_body: { enable_thinking: false }
  });
  assert.match(html, /context_window_size:2048/);
  assert.match(html, /@mlc-ai\/web-llm@0\.2\.89/);
});

test('German quality catalog has the eight requested prompts and is clearly unexecuted', async () => {
  const catalog = JSON.parse(await readFile(new URL('./phase3-quality-cases.json', import.meta.url), 'utf8'));
  assert.equal(catalog.cases.length, 8);
  assert.equal(new Set(catalog.cases.map(item => item.id)).size, 8);
  assert.match(catalog.execution_status, /Nicht ausgeführt/);
  assert.deepEqual(catalog.rubric, ['Grammatik', 'Verständlichkeit', 'inhaltliche Richtigkeit', 'Wiederholungen', 'Kontextverständnis']);
  assert.match(catalog.cases[0].turns[0].text, /künstliche Intelligenz.*Beispiel/);
  assert.match(catalog.cases[1].turns[0].text, /Unterschied.*KI.*maschinellem Lernen/);
  assert.match(catalog.cases[2].turns[0].text, /Himmel blau/);
  assert.match(catalog.cases[3].turns[0].text, /Funktionsweise eines Computers/);
  assert.match(catalog.cases[4].turns.at(-1).text, /Was habe ich dich gerade gefragt/);
  assert.match(catalog.cases[5].turns.at(-1).text, /einfacheren Beispiel/);
  assert.match(catalog.cases[6].turns[0].text, /drei Vor- und Nachteile/);
  assert.match(catalog.cases[7].turns[0].text, /erneuerbare Energien/);
  assert.ok(catalog.cases[4].turns.length > 1 && catalog.cases[5].turns.length > 1);
});

test('repetition guard catches the observed malformed loop and leaves normal German alone', () => {
  assert.equal(core.hasObviousRepetition('Wenn Sie ein Intelligenzsystem, wie wenn Sie eine Intelligenzsystem, dann ist das ein Intelligenzsystem.'), true);
  assert.equal(core.hasObviousRepetition('Künstliche Intelligenz erkennt Muster. Ein Beispiel ist die Sortierung von Fotos nach Motiven.'), false);
  assert.equal(core.hasObviousRepetition('Eine klare und kurze Antwort.'), false);
});

test('repetition retry accepts a clean second result and rejects two repeated results', async () => {
  const repeated = 'Wenn Sie ein Intelligenzsystem, wie wenn Sie eine Intelligenzsystem, dann ist das ein Intelligenzsystem.';
  const clean = 'Ein Computer kann aus Beispielen Muster lernen und damit etwa Fotos sortieren.';
  let calls = 0;
  assert.equal(await core.generateWithRepetitionRetry(async () => ++calls === 1 ? repeated : clean), clean);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(core.generateWithRepetitionRetry(async () => { calls++; return repeated; }), error => error.code === 'repetitive-output');
  assert.equal(calls, 2);
});

test('guard failure is an allowlisted technical diagnostic without response contents', () => {
  const rows = core.appendDiagnostic([], { event: 'generation-failed', source: 'QWEN', errorCode: 'repetitive-output', answer: 'private generated text' });
  assert.equal(rows[0].errorCode, 'repetitive-output');
  assert.equal('answer' in rows[0], false);
  assert.match(html, /Die generierte Antwort enthielt auffällige Wiederholungen und wurde verworfen/);
});
