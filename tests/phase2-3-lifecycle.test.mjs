import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../jarvis-core.js');
const { createEngineLifecycle, inferenceStatus, normalizeDiagnostics } = globalThis.JarvisCore;

// These tests simulate WebLLM and GPU disposal with ordinary JavaScript objects.
// They verify application ownership/order only; they do not exercise real WebGPU.

test('simulated concurrent load calls share one initialization', async () => {
  const lifecycle = createEngineLifecycle();
  let initialize = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const factory = async () => {
    initialize++;
    await gate;
    return { unload() {} };
  };
  const first = lifecycle.load(factory);
  const second = lifecycle.load(factory);
  assert.equal(initialize, 0, 'factory begins on the next microtask');
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(initialize, 1);
  assert.equal(a, b);
  assert.equal(lifecycle.engine, a);
});

test('simulated reset waits for initialization before releasing the engine', async () => {
  const lifecycle = createEngineLifecycle();
  let finish;
  let unloads = 0;
  const pendingLoad = lifecycle.load(() => new Promise(resolve => { finish = resolve; }));
  await new Promise(resolve => setImmediate(resolve));
  const resetting = lifecycle.reset();
  assert.equal(unloads, 0);
  finish({ unload: async () => { unloads++; } });
  await pendingLoad;
  await resetting;
  assert.equal(unloads, 1);
  assert.equal(lifecycle.engine, null);
});

test('simulated inference gate rejects parallel requests and reset waits for completion', async () => {
  const lifecycle = createEngineLifecycle();
  const order = [];
  const engine = { unload: async () => { order.push('unload'); } };
  await lifecycle.load(async () => engine);
  let finish;
  const pending = lifecycle.infer(async () => new Promise(resolve => { finish = resolve; }));
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(lifecycle.infer(async () => 'second'), /INFERENCE_ALREADY_RUNNING/);
  const resetting = lifecycle.reset().then(() => order.push('reset-finished'));
  assert.deepEqual(order, [], 'engine must not unload while inference is pending');
  finish('done');
  assert.deepEqual(await pending, { stale: false, value: 'done' });
  await resetting;
  assert.deepEqual(order, ['unload', 'reset-finished']);
  assert.equal(lifecycle.engine, null);
});

test('simulated disposed error avoids a second unload and permits a fresh load', async () => {
  const lifecycle = createEngineLifecycle();
  let unloads = 0;
  const failedEngine = { unload: async () => { unloads++; } };
  await lifecycle.load(async () => failedEngine);
  await assert.rejects(lifecycle.infer(async active => {
    // Represents WebLLM's own cleanup started after GPUDevice.lost.
    await active.unload();
    throw new Error('The current Object has already been disposed');
  }), /already been disposed/);
  assert.equal(unloads, 1, 'application must not start a competing unload');
  assert.equal(lifecycle.engine, null);
  const recovered = { unload: async () => { unloads++; } };
  assert.equal(await lifecycle.load(async () => recovered), recovered);
  assert.equal((await lifecycle.infer(async () => 'ok')).value, 'ok');
});

test('simulated ordinary inference failure unloads once and permits reload', async () => {
  const lifecycle = createEngineLifecycle();
  let unloads = 0;
  await lifecycle.load(async () => ({ unload: async () => { unloads++; } }));
  await assert.rejects(lifecycle.infer(async () => { throw new Error('generation failed'); }), /generation failed/);
  assert.equal(unloads, 1);
  assert.equal(lifecycle.engine, null);
  const next = { unload: async () => { unloads++; } };
  await lifecycle.load(async () => next);
  assert.equal(lifecycle.engine, next);
});

test('simulated parallel reload attempts invoke the factory once', async () => {
  const lifecycle = createEngineLifecycle();
  let initialize = 0;
  const factory = async () => ({ id: ++initialize, unload: async () => {} });
  const values = await Promise.all([lifecycle.load(factory), lifecycle.load(factory), lifecycle.load(factory)]);
  assert.equal(initialize, 1);
  assert.ok(values.every(value => value === values[0]));
});

test('diagnostics distinguish model-loaded from an actually successful inference', () => {
  assert.equal(inferenceStatus(normalizeDiagnostics([{ event: 'model-loaded', source: '—' }])), 'Noch nicht erfolgreich getestet');
  assert.equal(inferenceStatus([{ event: 'generation-failed', source: 'QWEN', errorCode: 'gpu-disposed' }]), 'Fehlgeschlagen');
  assert.equal(inferenceStatus([{ event: 'answer-generated', source: 'QWEN' }, { event: 'inference-tested', source: 'QWEN' }]), 'Erfolgreich getestet');
});
