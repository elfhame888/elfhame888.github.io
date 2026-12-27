import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
require('../jarvis-core.js');
const core = globalThis.JarvisCore;
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const sw = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const workflow = await readFile(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');

test('identitätsfragen werden lokal erkannt', () => {
  for (const q of ['Wer sind Sie?', 'Wer bist du?', 'Wie heißen Sie?', 'Wie heissen Sie?', 'Wie heißt du?', 'Was können Sie?', 'Was kannst du?', '  WAS   KÖNNEN SIE! ']) {
    assert.match(core.identifyIdentity(q), /^Ich bin J\.A\.R\.V\.I\.S\./, q);
  }
  assert.equal(core.identifyIdentity('Erzähl mir etwas über Werkstätten'), null);
});

test('Identitätsantwort umgeht das Sprachmodell und wird diagnostiziert', () => {
  const start = html.indexOf('async function answer(q)');
  const end = html.indexOf('\nasync function runQuestion', start);
  const fn = html.slice(start, end);
  assert.match(fn, /identifyIdentity\(q\)/);
  assert.match(fn, /setAnswerSource\('LOKAL: IDENTITÄT'\)/);
  assert.ok(fn.indexOf('return') < fn.indexOf('askLocalAI(q)'));
});

test('Verlauf lässt die komplette aktuelle Frage stehen', () => {
  const question = 'Bitte beantworte diese vollständige Frage mit allen Wörtern und Details.'.repeat(60);
  const prior = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `Älterer Inhalt ${i} `.repeat(400) }));
  const messages = core.recentMessages(prior, question, 'Kurzer Systemprompt', 80);
  assert.equal(messages.at(-1).role, 'user');
  assert.equal(messages.at(-1).content, question);
  assert.ok(messages.length < prior.length + 2);
  assert.ok(messages.every(m => m.role === 'system' || m.role === 'user' || m.role === 'assistant'));
});

test('Service Worker aktualisiert nur auf explizite Freigabe und lädt Navigation netzwerkfrisch', () => {
  assert.match(sw, /event\.data\?\.type==='JARVIS_SKIP_WAITING'/);
  assert.match(sw, /JARVIS_SKIP_WAITING[^\n]*self\.skipWaiting\(\)/);
  assert.match(sw, /event\.request\.mode==='navigate'/);
  assert.match(sw, /const BUILD_ID='__JARVIS_BUILD_ID__'/);
  assert.match(sw, /JARVIS_GET_VERSION/);
  assert.match(html, /activateWaitingUpdate\(\).*busy.*loading/s);
});

test('bestehende UI-Funktionen und Versionstest bleiben vorhanden', () => {
  for (const id of ['loadAI', 'weatherButton', 'voice', 'showNotes', 'clearMemory', 'buildVersion', 'versionCheck', 'answerSource']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /Qwen2\.5-1\.5B-Instruct-q4f16_1-MLC/);
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'inline module found');
  new vm.Script(script, { filename: 'index-inline-module.js' });
});

test('GitHub Pages deployt nur Pushes auf main und manuelle Läufe von main', () => {
  assert.match(workflow, /pull_request:\s*\n\s*branches: \[main\]/);
  assert.match(workflow, /push:\s*\n\s*branches: \[main\]/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /if: github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request' && \(github\.event_name == 'push' \|\| github\.event_name == 'workflow_dispatch'\)/);
  assert.match(workflow, /permissions:\s*\n\s*contents: read\s*\n\s*pages: write\s*\n\s*id-token: write/);
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf('jobs:')), /pages: write|id-token: write/);
});
