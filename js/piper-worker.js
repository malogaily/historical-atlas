// A built-in Arabic voice for devices that have none: Piper's "Kareem" voice (rhasspy/piper-voices),
// run by ONNX Runtime Web, with espeak-ng (piper-phonemize) turning Arabic text into sounds.
// Atlas text has no vowel marks, so libtashkeel (Musharraf Omer, MIT) first adds them: with the
// short vowels, shadda and case endings written, espeak-ng reads proper Fusha instead of guessing.
// Everything is fetched the first time it is needed and kept in the browser (Cache Storage), so
// later readings work offline. Runs in a worker so the map never freezes while a sentence is made.

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/';
const PHON = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';
const VOICE = 'https://huggingface.co/rhasspy/piper-voices/resolve/97f2183611472245675bc257b5849a85ad0e853e/ar/ar_JO/kareem/medium/ar_JO-kareem-medium.onnx';
const TASHKEEL = 'https://huggingface.co/TigreGotico/libtashkeel-diacritizer/resolve/ee43300a96e8fec13d573699d993b76c1aacf983/libtashkeel';
const CACHE = 'atlas-voice-ar-v1';

// file, size in MB (for the progress ring)
const FILES = [
  [`${ORT}ort.wasm.min.js`, 0.14],
  [`${ORT}ort-wasm-simd.wasm`, 10.6],
  [`${PHON}.js`, 0.12],
  [`${PHON}.wasm`, 0.9],
  [`${PHON}.data`, 18.1],
  [`${VOICE}.json`, 0.01],
  [VOICE, 63.2],
  [`${TASHKEEL}.onnx`, 4.8],
  [`${TASHKEEL}.maps.json`, 0.01],
];
const TOTAL_MB = FILES.reduce((a, [, mb]) => a + mb, 0);

let ready = null; // Promise of { session, config, phonData, phonWasm }

async function getFile(url, share, done) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const total = +res.headers.get('Content-Length') || 0;
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    parts.push(value);
    got += value.length;
    if (total) done(share * Math.min(0.99, got / total)); // compressed files report their packed size
  }
  const blob = new Blob(parts);
  await cache.put(url, new Response(blob, { headers: { 'Content-Type': res.headers.get('Content-Type') || '' } }));
  done(share);
  return blob.arrayBuffer();
}

function load() {
  if (ready) return ready;
  ready = (async () => {
    const shares = FILES.map(() => 0);
    const report = (i) => (part) => {
      shares[i] = part;
      postMessage({ type: 'progress', value: Math.min(1, shares.reduce((a, b) => a + b, 0)) });
    };
    const bufs = await Promise.all(FILES.map(([url, mb], i) => getFile(url, mb / TOTAL_MB, report(i))));
    const [ortJs, ortWasm, phonJs, phonWasm, phonData, configBuf, model, tashModel, tashMaps] = bufs;
    importScripts(URL.createObjectURL(new Blob([ortJs], { type: 'text/javascript' })));
    importScripts(URL.createObjectURL(new Blob([phonJs], { type: 'text/javascript' })));
    const ort = self.ort;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { 'ort-wasm-simd.wasm': URL.createObjectURL(new Blob([ortWasm], { type: 'application/wasm' })) };
    const config = JSON.parse(new TextDecoder().decode(configBuf));
    const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['wasm'] });
    const tashkeel = await ort.InferenceSession.create(new Uint8Array(tashModel), { executionProviders: ['wasm'] });
    const maps = JSON.parse(new TextDecoder().decode(tashMaps));
    postMessage({ type: 'loaded' });
    return { ort, session, config, phonData, phonWasm, tashkeel, maps };
  })();
  ready.catch(() => { ready = null; });
  return ready;
}

// Arabic text → Piper's phoneme ids, by espeak-ng
function phonemeIds(text, { config, phonData, phonWasm }) {
  return new Promise((resolve, reject) => {
    let out = null;
    self.createPiperPhonemize({
      print: (line) => { try { out = JSON.parse(line).phoneme_ids; } catch { /* other output */ } },
      printErr: () => {},
      wasmBinary: phonWasm,
      getPreloadedPackage: () => phonData,
      locateFile: (f) => f,
    }).then((mod) => {
      mod.callMain(['-l', config.espeak.voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
      out ? resolve(out) : reject(new Error('no phonemes'));
    }, reject);
  });
}

// Dates and abbreviations as they are said: "١٢٥٠ م" is "للميلاد", not the letter mīm.
function sayable(text) {
  return text
    .replace(/(\d|[٠-٩])\s*[–—-]\s*(?=\d|[٠-٩])/g, '$1 إلى ')
    .replace(/ق\.\s?هـ/g, 'قبل الهجرة')
    .replace(/ق\.\s?م(?=[\s.،,)]|$)/g, 'قبل الميلاد')
    .replace(/(\d|[٠-٩])\s*هـ(?=[\s.،,)]|$)/g, '$1 للهجرة')
    .replace(/(\d|[٠-٩])\s*م(?=[\s.،,)]|$)/g, '$1 للميلاد')
    .replace(/\s*·\s*/g, '، ')
    .replace(/[«»"“”]/g, '');
}

// Port of libtashkeel's plain prediction (as in text2tashkeel): one mark (or none) per letter.
const MARKS = /[\u064B-\u0652\u0670]/g;
const DIGITS = /[0-9٠-٩]/;
async function addMarks(text, { ort, tashkeel, maps }) {
  text = text.normalize('NFC').replace(MARKS, '');
  const read = [];
  for (const c of text) if (c in maps.input || DIGITS.test(c)) read.push(c in maps.input ? c : '#');
  if (!read.length) return text;
  const ids = BigInt64Array.from(read.map((c) => BigInt(maps.input[c])));
  const out = await tashkeel.run({
    char_inputs: new ort.Tensor('int64', ids, [1, ids.length]),
    diac_inputs: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(BigInt(maps.hint[''])), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
  });
  const id2mark = Object.fromEntries(Object.entries(maps.target).map(([k, v]) => [v, k]));
  const pad = maps.input._;
  const marks = [...out.predictions.data].map(Number).filter((p) => p !== pad).map((p) => id2mark[p] ?? '');
  let i = 0;
  let res = '';
  for (const c of text) {
    if (!(c in maps.input || DIGITS.test(c))) { res += c; continue; }
    const m = marks[i++] ?? ''; // a digit is read as "#" and takes a place, but gets no mark
    res += DIGITS.test(c) ? c : c + m;
  }
  return res.normalize('NFC');
}

async function synth(text, rate = 0.95) {
  const eng = await load();
  const { ort, session, config } = eng;
  text = await addMarks(sayable(text), eng);
  const ids = await phonemeIds(text, eng);
  const inf = config.inference || {};
  const feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale ?? 0.667, (inf.length_scale ?? 1) * 1.05 * (0.95 / rate), inf.noise_w ?? 0.8]), [3]),
  };
  if (config.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
  const { output } = await session.run(feeds);
  return { pcm: output.data, rate: config.audio.sample_rate };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') await load();
    else if (data.type === 'synth') {
      const { pcm, rate } = await synth(data.text, data.rate);
      postMessage({ type: 'audio', id: data.id, pcm, rate }, [pcm.buffer]);
    } else if (data.type === 'marks') { // for checking: the text as it is given to the voice
      const eng = await load();
      postMessage({ type: 'audio', id: data.id, text: await addMarks(sayable(data.text), eng) });
    } else if (data.type === 'stored') {
      const cache = await caches.open(CACHE);
      postMessage({ type: 'stored', value: Boolean(await cache.match(VOICE)) });
    }
  } catch (e) {
    postMessage({ type: 'error', id: data.id, message: String(e?.message || e) });
  }
};
