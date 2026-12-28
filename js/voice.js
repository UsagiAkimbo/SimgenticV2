// Simgentic 0.3 — talking with the agents by voice.
//
// Speaking to them (speech to text):
//  - on claude.ai: the page's `dictation` capability (a Chromium browser tab or
//    the updated Claude desktop app; not the phone app). The first press asks once.
//  - self-hosted: the browser's own speech recognition (Chrome, Edge, Safari).
//    In Chrome the browser's speech service turns the audio into text.
//  - anywhere else: no mic button; typing always works, and a phone keyboard's
//    own mic key types into the box too.
// Agents talking back (text to speech), only when the person turns it on:
//  - on claude.ai: the `tts` capability, one of four Claude voices per agent.
//  - self-hosted: the browser's speech voices.

const onClaude = () => !!window.claude?.use;
let dict = null, tts = null, ready = null;
let target = null;           // { onPartial, onFinal, onState }
let rec = null;              // native recognizer while listening
export const voice = { input: 'none', output: 'none', listening: false, refused: false };

/** Resolve the capabilities once at boot, so a press can start listening straight away. */
export function prepareVoice() {
  if (ready) return ready;
  ready = (async () => {
    if (onClaude()) {
      try { dict = await window.claude.use('dictation'); } catch { dict = null; }
      try { tts = await window.claude.use('tts'); } catch { tts = null; }
      if (dict) {
        voice.input = 'dictation';
        dict.onPartial?.(({ text }) => target?.onPartial?.(text));
        dict.onFinal?.(({ text }) => target?.onFinal?.(text));
        dict.onState?.(({ state, reason }) => { voice.listening = state === 'listening'; target?.onState?.(state, reason); });
      }
      if (tts) voice.output = 'tts';
    } else {
      if (window.SpeechRecognition || window.webkitSpeechRecognition) voice.input = 'browser';
      if (window.speechSynthesis) voice.output = 'browser';
    }
    return voice;
  })();
  return ready;
}

export const canListen = () => voice.input !== 'none' && !voice.refused;
export function whyNoMic() {
  if (voice.refused) return 'The microphone was not allowed. Typing works the same, and a phone keyboard’s mic key types into the box too.';
  if (onClaude()) return 'Voice input works in Claude in a Chromium browser (Chrome, Edge) or the updated desktop app. In the phone app, use your keyboard’s mic key in the box.';
  return 'This browser has no speech recognition. Typing works the same.';
}

/** Start listening. Call straight from a click: nothing is awaited before start(). */
export function listen({ onPartial, onFinal, onState } = {}) {
  target = { onPartial, onFinal, onState };
  if (voice.input === 'dictation' && dict) {
    voice.listening = true; onState?.('listening');
    dict.start().catch(e => {
      voice.listening = false;
      if (e?.code === 'not_granted') voice.refused = true;
      onState?.('idle', e?.code || 'error');
    });
    return true;
  }
  if (voice.input === 'browser') {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    try {
      rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false;
      rec.onresult = e => { let fin = '', part = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) fin += r[0].transcript; else part += r[0].transcript; } if (part) onPartial?.(part); if (fin) onFinal?.(fin); };
      rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') voice.refused = true; onState?.('idle', e.error); };
      rec.onend = () => { voice.listening = false; rec = null; onState?.('idle', 'stopped'); };
      rec.start(); voice.listening = true; onState?.('listening');
      return true;
    } catch (e) { voice.listening = false; onState?.('idle', 'error'); return false; }
  }
  return false;
}
export async function stopListening() {
  if (voice.input === 'dictation' && dict) { try { await dict.stop(); } catch { } }
  if (rec) { try { rec.stop(); } catch { } }
  voice.listening = false;
}

// ---- agents talking back ----------------------------------------------------
const CLAUDE_VOICES = ['buttery', 'airy', 'glassy', 'rounded'];
const hash = s => { let x = 0; for (const ch of String(s)) x = (x * 31 + ch.charCodeAt(0)) | 0; return Math.abs(x); };
export const voiceOf = id => CLAUDE_VOICES[hash(id) % CLAUDE_VOICES.length];
export const canSpeak = () => voice.output !== 'none';
/** Read lines aloud: [{ id, name, text }]. Returns a promise that settles when done or stopped. */
export function speakLines(lines) {
  lines = lines.filter(l => l?.text).map(l => ({ ...l, text: String(l.text).slice(0, 1800) }));
  if (!lines.length) return Promise.resolve();
  if (voice.output === 'tts' && tts) {
    return tts.speak(lines.map(l => ({ text: `${l.name}: ${l.text}`, voice: voiceOf(l.id) }))).catch(() => { });
  }
  if (voice.output === 'browser') {
    return new Promise(res => {
      const ss = window.speechSynthesis; let left = lines.length;
      for (const l of lines) {
        const u = new SpeechSynthesisUtterance(`${l.name}: ${l.text}`);
        const h = hash(l.id); u.pitch = 0.8 + (h % 5) * 0.12; u.rate = 1;
        u.onend = u.onerror = () => { if (--left <= 0) res(); };
        ss.speak(u);
      }
    });
  }
  return Promise.resolve();
}
export function stopSpeaking() { try { tts?.stop?.(); } catch { } try { window.speechSynthesis?.cancel(); } catch { } }
