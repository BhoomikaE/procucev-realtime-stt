const HINGLISH_HINT_WORDS = new Set([
  'namaste',
  'haan',
  'nahi',
  'kya',
  'kaise',
  'bhai',
  'yaar',
  'achha',
  'accha',
  'theek',
  'thik',
  'chalo',
  'karo',
  'karein',
  'hoga',
  'hai',
  'hain',
  'mera',
  'meri',
  'aap',
  'tum',
  'hum',
  'lekin',
  'kyunki',
  'matlab',
  'samajh',
  'batao',
  'bolo',
  'suno',
  'kal',
  'aaj',
  'abhi',
  'bahut',
  'bohot',
  'paisa',
  'kaam',
  'ghar',
  'dost',
]);

export function detectScriptLanguages(text: string, fallbackMode = 'multilingual'): string[] {
  const trimmed = text.trim();
  if (!trimmed) {
    return fallbackMode === 'hi'
      ? ['Hindi']
      : fallbackMode === 'en'
        ? ['English']
        : [];
  }

  const hasDevanagari = /[\u0900-\u097F]/.test(trimmed);
  const latinWords = trimmed.toLowerCase().match(/[a-z]+/g) || [];
  const hasLatin = latinWords.length > 0;
  const hasHinglishHint = latinWords.some((w) => HINGLISH_HINT_WORDS.has(w));

  const detected: string[] = [];
  if (hasDevanagari) {
    detected.push('Hindi');
  }
  if (hasLatin) {
    detected.push('English');
  }
  if ((hasDevanagari && hasLatin) || hasHinglishHint) {
    if (!detected.includes('Hindi')) {
      detected.push('Hindi');
    }
    if (!detected.includes('Hinglish')) {
      detected.push('Hinglish');
    }
  }

  if (detected.length === 0) {
    if (fallbackMode === 'hi') return ['Hindi'];
    if (fallbackMode === 'en') return ['English'];
    return ['Multilingual'];
  }

  return detected;
}

export function buildAutoTitle(transcript: string): string {
  const clean = transcript.replace(/\s+/g, ' ').trim();
  if (!clean) {
    return `Transcription ${new Date().toLocaleTimeString()}`;
  }
  if (clean.length <= 56) {
    return clean;
  }
  return `${clean.slice(0, 53).trim()}...`;
}
