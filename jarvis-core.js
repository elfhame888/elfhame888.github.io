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

  root.JarvisCore = Object.freeze({ estimateTokens, identifyIdentity, recentMessages });
})(globalThis);
