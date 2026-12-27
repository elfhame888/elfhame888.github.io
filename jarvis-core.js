(function (root) {
  'use strict';

  function estimateTokens(value) {
    return Math.ceil(String(value).length / 3);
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

  const diagnosticEvents = new Set(['model-loaded', 'model-load-failed', 'answer-local', 'answer-generated', 'generation-failed', 'model-unavailable']);
  const answerEvents = new Set(['answer-local', 'answer-generated', 'model-unavailable']);
  const answerSources = new Set(['—', 'LOKAL: IDENTITÄT', 'LOKALER BEFEHL', 'QWEN', 'MODELL NICHT GELADEN']);
  const diagnosticErrors = new Set(['', 'gpu-disposed', 'model-load-failed', 'generation-failed']);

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

  root.JarvisCore = Object.freeze({ estimateTokens, identifyIdentity, recentMessages, normalizeDiagnostics, appendDiagnostic, lastAnswerSource, appendExchange, fetchWeatherReply });
})(globalThis);
