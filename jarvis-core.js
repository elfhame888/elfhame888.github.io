(function (root) {
  'use strict';

  function estimateTokens(value) {
    return Math.ceil(String(value).length / 3);
  }

  // Qwen3 1.7B Q4F16 is registered by the pinned WebLLM release. Its
  // non-thinking mode avoids spending a short mobile response budget on a
  // hidden reasoning trace. These values follow Qwen3's non-thinking guidance.
  const LOCAL_MODEL_ID = 'Qwen3-1.7B-q4f16_1-MLC';
  const LOCAL_GENERATION_OPTIONS = Object.freeze({
    temperature: 0.7,
    top_p: 0.8,
    repetition_penalty: 1.0,
    max_tokens: 256,
    extra_body: Object.freeze({ enable_thinking: false })
  });

  function hasObviousRepetition(value) {
    const words = String(value || '').toLocaleLowerCase('de-DE').match(/[\p{L}\p{N}]+/gu) || [];
    if (words.length < 8) return false;
    for (let size = 4; size <= Math.min(7, Math.floor(words.length / 2)); size++) {
      for (let start = 0; start + size * 2 <= words.length; start++) {
        const first = words.slice(start, start + size);
        for (let next = start + size; next + size <= words.length; next++) {
          const second = words.slice(next, next + size);
          const matching = first.reduce((count, word, index) => count + (word === second[index] ? 1 : 0), 0);
          if (matching >= size - 1 && first.some(word => word.length >= 6 && second.includes(word))) return true;
        }
      }
    }
    return false;
  }

  async function generateWithRepetitionRetry(generate) {
    const first = await generate();
    if (!hasObviousRepetition(first)) return first;
    const second = await generate();
    if (!hasObviousRepetition(second)) return second;
    const error = new Error('REPETITIVE_OUTPUT');
    error.code = 'repetitive-output';
    throw error;
  }

  function isDisposedEngineError(error) {
    const message = String(error?.message || error || '');
    return /disposed|device.{0,16}lost|GPUDevice.*lost/i.test(message);
  }

  function createEngineLifecycle() {
    let engine = null;
    let loadPromise = null;
    let inferencePromise = null;
    let generation = 0;

    async function unloadOnce(candidate) {
      if (candidate && typeof candidate.unload === 'function') await candidate.unload();
    }

    function load(factory) {
      if (engine) return Promise.resolve(engine);
      if (loadPromise) return loadPromise;
      const task = Promise.resolve().then(factory).then(candidate => {
        if (!candidate) throw new Error('Modellinitialisierung lieferte keine Engine.');
        engine = candidate;
        generation++;
        return candidate;
      });
      loadPromise = task.finally(() => {
        if (loadPromise === wrapped) loadPromise = null;
      });
      const wrapped = loadPromise;
      return wrapped;
    }

    async function infer(operation) {
      if (!engine) throw new Error('MODEL_NOT_LOADED');
      if (inferencePromise) throw new Error('INFERENCE_ALREADY_RUNNING');
      const active = engine;
      const activeGeneration = generation;
      const task = (async () => {
        try {
          const value = await operation(active);
          return { stale: active !== engine || activeGeneration !== generation, value };
        } catch (error) {
          if (active === engine && activeGeneration === generation) {
            engine = null;
            generation++;
            // WebLLM 0.2.89 also starts unload() internally when GPUDevice.lost fires.
            // Do not race that cleanup with a second unload after a disposed/device-lost error.
            if (!isDisposedEngineError(error)) {
              try { await unloadOnce(active); } catch { /* preserve the original inference error */ }
            }
          }
          throw error;
        }
      })();
      inferencePromise = task;
      try { return await task; }
      finally { if (inferencePromise === task) inferencePromise = null; }
    }

    async function reset() {
      if (loadPromise) await loadPromise.catch(() => {});
      if (inferencePromise) await inferencePromise.catch(() => {});
      const old = engine;
      engine = null;
      generation++;
      await unloadOnce(old);
    }

    return Object.freeze({
      load,
      infer,
      reset,
      get engine() { return engine; },
      get loading() { return loadPromise !== null; },
      get generating() { return inferencePromise !== null; }
    });
  }

  function normalizeQuestion(value) {
    return String(value || '')
      .toLocaleLowerCase('de-DE')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ß/g, 'ss')
      .replace(/\./g, '')
      .trim()
      .replace(/[¿¡?!:,;]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function identifyIdentity(value) {
    const text = normalizeQuestion(value);
    const questions = new Set([
      'wer bist du', 'wer sind sie', 'was bist du', 'was sind sie',
      'wer oder was bist du', 'wie heisst du', 'wie heissen sie',
      'wie heisst ihr name', 'wie ist ihr name', 'wie heisst jarvis',
      'wie heissen sie', 'was ist jarvis', 'was ist jarvis eigentlich',
      'was kannst du', 'was koennen sie', 'was konnen sie',
      'was koennen sie tun', 'was konnen sie tun', 'was kannst du tun'
    ]);
    if (!questions.has(text)) return null;
    return 'Ich bin J.A.R.V.I.S., Ihr persönlicher Assistent. Ich kann Fragen beantworten und Sie bei Datum, Uhrzeit, Wetter und Notizen unterstützen. Für freie Gespräche nutze ich ein lokales Sprachmodell auf diesem Gerät.';
  }

  const diagnosticEvents = new Set(['model-loaded', 'model-load-failed', 'answer-local', 'answer-generated', 'inference-tested', 'generation-failed', 'model-unavailable']);
  const answerEvents = new Set(['answer-local', 'answer-generated', 'model-unavailable']);
  const answerSources = new Set(['—', 'LOKAL: IDENTITÄT', 'LOKALER BEFEHL', 'QWEN', 'MODELL NICHT GELADEN']);
  const diagnosticErrors = new Set(['', 'gpu-disposed', 'model-load-failed', 'generation-failed', 'repetitive-output']);

  function normalizeDiagnostics(entries) {
    if (!Array.isArray(entries)) return [];
    return entries.flatMap(entry => {
      if (!entry || typeof entry !== 'object' || !diagnosticEvents.has(entry.event)) return [];
      return [{
        at: typeof entry.at === 'string' ? entry.at.slice(0, 40) : '',
        build: typeof entry.build === 'string' ? entry.build.slice(0, 64) : '',
        model: typeof entry.model === 'string' ? entry.model.slice(0, 100) : '',
        event: entry.event,
        source: answerSources.has(entry.source) ? entry.source : '—',
        errorCode: diagnosticErrors.has(entry.errorCode) ? entry.errorCode : ''
      }];
    }).slice(-30);
  }

  function appendDiagnostic(entries, entry) {
    return normalizeDiagnostics([...normalizeDiagnostics(entries), entry]);
  }

  function lastAnswerSource(entries, fallback = 'Noch keine Antwort') {
    const last = normalizeDiagnostics(entries).reverse().find(entry => answerEvents.has(entry.event));
    return last?.source && last.source !== '—' ? last.source : fallback;
  }

  function inferenceStatus(entries) {
    const last = normalizeDiagnostics(entries).reverse().find(entry => entry.event === 'inference-tested' || entry.event === 'generation-failed');
    if (last?.event === 'inference-tested') return 'Erfolgreich getestet';
    if (last?.event === 'generation-failed') return 'Fehlgeschlagen';
    return 'Noch nicht erfolgreich getestet';
  }

  function appendExchange(history, question, answer, limit = 12) {
    const previous = (Array.isArray(history) ? history : [])
      .filter(item => item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string');
    const boundedLimit = Math.max(0, Math.floor(Number(limit) || 0));
    if (boundedLimit === 0) return [];
    if (typeof question !== 'string' || !question.trim() || typeof answer !== 'string' || !answer.trim()) return previous.slice(-boundedLimit);
    return [...previous, { role: 'user', content: question }, { role: 'assistant', content: answer }].slice(-boundedLimit);
  }

  function weatherDescription(code) {
    if (code === 0) return 'klar';
    if (code <= 3) return 'teilweise bewölkt';
    if (code <= 48) return 'Nebel';
    if (code <= 57) return 'Nieselregen';
    if (code <= 67) return 'Regen';
    if (code <= 77) return 'Schneefall';
    if (code <= 82) return 'Regenschauer';
    if (code <= 86) return 'Schneeschauer';
    if (code >= 95) return 'Gewitter';
    return 'wechselhaft';
  }

  async function fetchWeatherReply(city, fetcher = globalThis.fetch) {
    const name = String(city || '').trim();
    if (!name) throw new Error('Bitte eine Stadt angeben.');
    const geo = await fetcher('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(name) + '&count=1&language=de&format=json');
    if (!geo.ok) throw new Error('Ortssuche nicht erreichbar.');
    const place = (await geo.json()).results?.[0];
    if (!place) throw new Error('Ort nicht gefunden. Bitte Stadt und Land eingeben.');
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + place.latitude + '&longitude=' + place.longitude + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto';
    const response = await fetcher(url);
    if (!response.ok) throw new Error('Wetterdienst nicht erreichbar.');
    const current = (await response.json()).current;
    if (!current || typeof current.temperature_2m !== 'number') throw new Error('Wetterdaten unvollständig.');
    const description = weatherDescription(current.weather_code);
    return String(place.name) + (place.country ? ', ' + place.country : '') + ': ' + description + ', ' + Math.round(current.temperature_2m) + ' °C, gefühlt ' + Math.round(current.apparent_temperature) + ' °C, Wind ' + Math.round(current.wind_speed_10m) + ' km/h.';
  }

  function recentMessages(history, question, systemPrompt, tokenBudget = 1400) {
    const output = [{ role: 'system', content: systemPrompt }];
    const questionText = String(question);
    const historyBudget = Math.max(0, tokenBudget - estimateTokens(systemPrompt) - estimateTokens(questionText));
    let remaining = historyBudget;
    const chosen = [];
    const prior = (Array.isArray(history) ? history : []).slice(-12);
    for (let i = prior.length - 1; i >= 0 && remaining > 0; i--) {
      const item = prior[i];
      if (!item || !['user', 'assistant'].includes(item.role) || typeof item.content !== 'string') continue;
      const cost = estimateTokens(item.content);
      if (cost <= remaining) {
        chosen.push({ role: item.role, content: item.content });
        remaining -= cost;
        continue;
      }
      const chars = remaining * 3;
      if (chars > 0) chosen.push({ role: item.role, content: item.content.slice(-chars) });
      break;
    }
    output.push(...chosen.reverse(), { role: 'user', content: questionText });
    return output;
  }

  root.JarvisCore = Object.freeze({ estimateTokens, identifyIdentity, recentMessages, normalizeDiagnostics, appendDiagnostic, lastAnswerSource, inferenceStatus, appendExchange, fetchWeatherReply, isDisposedEngineError, createEngineLifecycle, LOCAL_MODEL_ID, LOCAL_GENERATION_OPTIONS, hasObviousRepetition, generateWithRepetitionRetry });
})(globalThis);
