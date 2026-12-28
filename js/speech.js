// Reading aloud with the device's own voices (the Web Speech API): nothing is sent anywhere by
// the atlas, and a language without a voice on this device simply has no read-aloud button.
// Arabic is the exception: when the device has no Arabic voice, a built-in one (js/piper-worker.js)
// is downloaded once, after the reader agrees, and reads instead.

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
let voices = [];
let job = 0;
const listeners = new Set();

function loadVoices() {
  voices = synth?.getVoices() || [];
  for (const fn of listeners) fn({ voicesChanged: true });
}
if (synth) {
  loadVoices();
  synth.addEventListener?.('voiceschanged', loadVoices);
}

// Natural (neural) voices sound far better than the old system ones: Edge's "… Online (Natural)",
// Google's, Apple's enhanced and premium voices.
const NATURAL = /natural|neural|online|google|premium|enhanced|siri/i;
// For Arabic, voices of Saudi Arabia and "Arabic (world)" read Fusha most plainly.
const PLAIN = { ar: /^ar[-_](sa|001)$/i };

// The reader's choices, kept on this device: a speed, and a voice for each language
// (a device voice's voiceURI, or "builtin" for the atlas's own Arabic voice).
export const RATES = [0.7, 0.85, 0.95, 1.1, 1.25];
const PREFS_KEY = 'atlas.speech';
let prefs = { rate: 0.95, voice: {} };
try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { /* private mode */ }
export const speechPrefs = () => ({ rate: prefs.rate, voice: { ...prefs.voice } });
export function setSpeechPrefs({ rate, code, voice }) {
  if (rate != null) prefs.rate = rate;
  if (code) { if (voice) prefs.voice[code] = voice; else delete prefs.voice[code]; }
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
  for (const fn of listeners) fn({ prefs: true });
}

const ofLang = (code) => voices.filter((v) => v.lang?.toLowerCase().split(/[-_]/)[0] === code);
const score = (v, code) => (NATURAL.test(v.name) ? 8 : 0) + (PLAIN[code]?.test(v.lang) ? 4 : 0) +
  (v.default ? 2 : 0) + (v.localService ? 1 : 0);
const bestOf = (code) => ofLang(code).sort((a, b) => score(b, code) - score(a, code))[0] || null;

/** The voice that will read `code`: the reader's choice, else a natural one, else the default. */
export function voiceFor(code) {
  const chosen = prefs.voice[code];
  if (chosen === 'builtin' && BUILT_IN.has(code) && builtInWorks) return null;
  return ofLang(code).find((v) => v.voiceURI === chosen) || bestOf(code);
}

const BUILT_IN = new Set(['ar']);
const builtInWorks = typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' &&
  typeof caches !== 'undefined' && typeof AudioContext !== 'undefined' && typeof BigInt64Array !== 'undefined';
/** True when `code` will be read by the atlas's own voice rather than the device's. */
export const usesBuiltIn = (code) => BUILT_IN.has(code) && builtInWorks && !(synth && voiceFor(code));
export const canSpeak = (code) => Boolean((synth && voiceFor(code)) || usesBuiltIn(code));

/** The voices a reader can choose from for `code`, best first: { id, name, natural, builtin? }. */
export function voiceChoices(code) {
  const list = ofLang(code).sort((a, b) => score(b, code) - score(a, code))
    .map((v) => ({ id: v.voiceURI, name: v.name.replace(/^(Microsoft|Google)\s+/, '').replace(/\s+-\s+.*$/, ''), lang: v.lang, natural: NATURAL.test(v.name) }));
  if (BUILT_IN.has(code) && builtInWorks) list.push({ id: 'builtin', name: 'Kareem', lang: 'ar', builtin: true });
  return list;
}
/** The id of the voice now in use for `code` (see voiceChoices). */
export const voiceInUse = (code) => (usesBuiltIn(code) ? 'builtin' : voiceFor(code)?.voiceURI ?? null);

/** Something to call when reading starts or stops, or when the device's voices change. */
export function onSpeech(fn) { listeners.add(fn); return () => listeners.delete(fn); }

let current = null; // { key, job }
export const speakingKey = () => current?.key ?? null;

// Chrome stops long passages after about 15 seconds: read them a sentence or two at a time.
function chunks(text) {
  const parts = (String(text).replace(/\s+/g, ' ').trim().match(/[^.!?؟。۔]+[.!?؟。۔]*\s*/g) || [])
    // a very long sentence breaks at its commas
    .flatMap((p) => (p.length > 260 ? p.match(/[^,،;؛]+[,،;؛]*\s*/g) : [p]));
  const out = [];
  for (const p of parts) {
    if (out.length && (out[out.length - 1] + p).length < 220) out[out.length - 1] += p;
    else out.push(p);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * Read `texts` (several paragraphs) aloud in language `code`. `key` names what is being read, so a
 * button can show that it is the one speaking. Resolves true when finished, false if stopped.
 */
export function speak(texts, code, key) {
  stopSpeaking();
  if (usesBuiltIn(code)) return speakBuiltIn([].concat(texts).filter(Boolean).flatMap(chunks), key);
  const voice = voiceFor(code);
  if (!synth || !voice) return Promise.resolve(false);
  const mine = ++job;
  current = { key, job: mine };
  for (const fn of listeners) fn({ key });
  const queue = [].concat(texts).filter(Boolean).flatMap(chunks);
  return new Promise((resolve) => {
    const finish = (done) => {
      if (current?.job === mine) { current = null; for (const fn of listeners) fn({ key: null }); }
      resolve(done);
    };
    const next = (i) => {
      if (mine !== job) { finish(false); return; }
      if (i >= queue.length) { finish(true); return; }
      const u = new SpeechSynthesisUtterance(queue[i]);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = prefs.rate;
      u.onend = () => next(i + 1);
      u.onerror = (e) => finish(e.error === 'interrupted' || e.error === 'canceled' ? false : i + 1 >= queue.length);
      synth.speak(u);
    };
    next(0);
  });
}

export function stopSpeaking() {
  job++;
  if (current) { current = null; for (const fn of listeners) fn({ key: null }); }
  synth?.cancel();
  stopBuiltIn();
}

// ---------- the built-in Arabic voice ----------
let worker = null;
let audio = null; // AudioContext, made on the first press (browsers allow sound only after one)
let playing = null; // the AudioBufferSourceNode now sounding
let nextId = 0;
const waiting = new Map(); // id → { resolve, reject }
let progress = null; // 0..1 while the voice downloads, else null
let stored = null; // whether the voice is already saved on this device
let askFirst = async () => true; // the page's "download the voice?" question

/** The page's question before the first download: async () => true to go ahead. */
export function setDownloadPrompt(fn) { askFirst = fn; }
/** 0..1 while the built-in voice downloads, null otherwise. */
export const voiceProgress = () => progress;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./piper-worker.js', import.meta.url));
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') {
      progress = data.value;
      for (const fn of listeners) fn({ progress });
    } else if (data.type === 'loaded' || data.type === 'stored') {
      if (data.type === 'stored') stored = data.value; else { stored = true; progress = null; }
      waiting.get(data.type)?.resolve(data.value);
      waiting.delete(data.type);
      for (const fn of listeners) fn({ progress: null });
    } else {
      const w = waiting.get(data.id ?? 'loaded');
      waiting.delete(data.id ?? 'loaded');
      if (data.type === 'audio') w?.resolve(data);
      else {
        progress = null;
        for (const fn of listeners) fn({ progress: null, error: data.message });
        w?.reject(new Error(data.message));
      }
    }
  };
  return worker;
}
const ask = (msg, id) => new Promise((resolve, reject) => {
  waiting.set(id, { resolve, reject });
  getWorker().postMessage(msg);
});

function stopBuiltIn() {
  try { playing?.stop(); } catch { /* already ended */ }
  playing = null;
  // a download in progress is cancelled with its worker; what was saved stays saved
  if (progress !== null && worker) {
    worker.terminate(); worker = null; progress = null;
    for (const w of waiting.values()) w.reject(new Error('stopped'));
    waiting.clear();
    for (const fn of listeners) fn({ progress: null });
  }
}

function play(pcm, rate, mine) {
  return new Promise((resolve) => {
    if (mine !== job) { resolve(false); return; }
    const buf = audio.createBuffer(1, pcm.length, rate);
    buf.copyToChannel(pcm, 0);
    const src = audio.createBufferSource();
    src.buffer = buf;
    src.connect(audio.destination);
    src.onended = () => { if (playing === src) playing = null; resolve(mine === job); };
    playing = src;
    src.start();
  });
}

async function speakBuiltIn(queue, key) {
  audio ||= new AudioContext();
  if (audio.state === 'suspended') audio.resume();
  const mine = ++job;
  current = { key, job: mine };
  for (const fn of listeners) fn({ key });
  const finish = (done) => {
    if (current?.job === mine) { current = null; for (const fn of listeners) fn({ key: null }); }
    return done;
  };
  try {
    if (stored === null) await ask({ type: 'stored' }, 'stored');
    if (!stored) {
      if (!(await askFirst())) return finish(false);
      if (mine !== job) return finish(false);
      await ask({ type: 'load' }, 'loaded');
    }
    // make the next sentence while this one is heard
    const make = (i) => {
      if (i >= queue.length) return null;
      const req = ask({ type: 'synth', text: queue[i], rate: prefs.rate, id: ++nextId }, nextId);
      req.catch(() => {}); // a sentence made ahead and never heard (reading stopped)
      return req;
    };
    let pending = make(0);
    for (let i = 0; i < queue.length; i++) {
      if (mine !== job) return finish(false);
      const { pcm, rate } = await pending;
      pending = make(i + 1);
      if (!(await play(pcm, rate, mine))) return finish(false);
    }
    return finish(true);
  } catch {
    return finish(false);
  }
}
