'use strict';
/* Painel da Festa — núcleo (PWA)
   Tudo roda no aparelho. O som sai por onde o aparelho estiver tocando
   (ex.: caixa Bluetooth pareada).
   Carregado com <script> simples: as constantes de nível superior abaixo
   ficam visíveis para os arquivos de js/modules/ e js/app.js. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.floor(Math.random() * list.length)];
const fmt = s => { s = Math.max(0, Math.ceil(s)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const secs = x => (Math.round(x * 10) / 10).toFixed(1).replace('.', ',') + ' s';

/* Cria elementos: h('button', { class: 'btn', text: 'Ok', onclick }, ...filhos) */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') e[k] = v;
    else if (typeof v !== 'string' && k in e) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
}

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

/* Paleta dos botões: laranja como cor principal, poucas cores de apoio para separar categorias.
   Os nomes servem para leitores de tela. */
const COLORS = ['#ff6a13', '#ffa02e', '#f2c94c', '#4cc274', '#2fb5a6', '#5aa2ff', '#ff5a4f', '#d8d2c8', '#b9773d', '#8a847b'];
const COLOR_NAMES = ['Laranja', 'Âmbar', 'Amarelo', 'Verde', 'Turquesa', 'Azul', 'Vermelho', 'Areia', 'Cobre', 'Cinza'];
/* cores salvas pela versão anterior (rosa, roxo etc.) aparecem com o tom equivalente da paleta nova */
const LEGACY_COLORS = {
  '#ff3d7f': '#ff6a13', '#ff7a1a': '#ff6a13', '#f5b700': '#f2c94c', '#22c55e': '#4cc274', '#14b8a6': '#2fb5a6',
  '#3a86ff': '#5aa2ff', '#7c5cff': '#5aa2ff', '#c026d3': '#ffa02e', '#e11d48': '#ff5a4f', '#ef4444': '#ff5a4f', '#64748b': '#8a847b',
};
const padColor = c => LEGACY_COLORS[String(c || '').toLowerCase()] || c || COLORS[0];
const EMOJIS = ['🎉', '📯', '🥁', '👏', '🔔', '🚨', '🎂', '🎤', '😂', '🏆', '✅', '❌', '🎵', '💃', '🍻', '⏰', '🐐', '💥'];

/* ================= Preferências (localStorage, tolerante a falhas) ================= */
const settings = (() => {
  const KEY = 'painel-festa:settings';
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch { }
  const existed = !!(s && typeof s === 'object');
  if (!existed) s = {};
  const d = {
    master: 0.9, limiter: true, wake: false, cat: 'Todos', mix: 'ambient',
    tts: { voice: '', rate: 1, pitch: 1, chime: true },
    timer: { beeps: true, endPad: 'syn-buzina', last: 60, mode: 'simple', work: 30, rest: 15, rounds: 8, cue: 'voice' },
    mic: 0.6, micFx: 'none',
    // novos na versão com módulos
    name: '', onboarded: false, modules: null, view: '',
    lock: { on: false, method: 'hold', pin: '' },
  };
  const st = {
    ...d, ...s,
    tts: { ...d.tts, ...(s.tts || {}) },
    timer: { ...d.timer, ...(s.timer || {}) },
    lock: { ...d.lock, ...(s.lock || {}) },
  };
  if (!Array.isArray(st.modules)) st.modules = null;
  Object.defineProperty(st, 'existed', { enumerable: false, value: existed });
  Object.defineProperty(st, 'save', {
    enumerable: false,
    value() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { } },
  });
  return st;
})();

/* Troca {nome} pelo nome da pessoa (e arruma a pontuação se não houver nome). */
function fillName(t) {
  const n = (settings.name || '').trim();
  return String(t ?? '')
    .replace(/\{\s*nome\s*\}/gi, n)
    .replace(/[ \t]+([,.!?;:])/g, '$1')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/* ================= Eventos internos entre módulos ================= */
const bus = {
  m: {},
  on(ev, fn) { (this.m[ev] ||= []).push(fn); },
  emit(ev, ...a) { for (const f of this.m[ev] || []) { try { f(...a); } catch (e) { console.error(e); } } },
};

/* ================= Banco local (IndexedDB, com fallback em memória) ================= */
const store = (() => {
  let dbp = null, mem = null;
  const open = () => new Promise((res, rej) => {
    const r = indexedDB.open('painel-festa', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('pads')) d.createObjectStore('pads', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('blocked'));
  });
  async function run(name, mode, fn) {
    if (mem) return fn(null, mem[name]);
    const d = await dbp;
    return new Promise((res, rej) => {
      const t = d.transaction(name, mode);
      const req = fn(t.objectStore(name));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  return {
    get persistent() { return !mem; },
    async init() {
      try { if (!window.indexedDB) throw new Error('no idb'); dbp = open(); await dbp; return true; }
      catch { mem = { pads: new Map(), kv: new Map() }; return false; }
    },
    pads: () => run('pads', 'readonly', (s, m) => m ? [...m.values()] : s.getAll()),
    putPad: p => run('pads', 'readwrite', (s, m) => m ? void m.set(p.id, p) : s.put(p)),
    delPad: id => run('pads', 'readwrite', (s, m) => m ? void m.delete(id) : s.delete(id)),
    clearPads: () => run('pads', 'readwrite', (s, m) => m ? void m.clear() : s.clear()),
    get: k => run('kv', 'readonly', (s, m) => m ? m.get(k) : s.get(k)),
    set: (k, v) => run('kv', 'readwrite', (s, m) => m ? void m.set(k, v) : s.put(v, k)),
  };
})();
/* atalhos tolerantes a falhas para os dados dos módulos */
async function kvGet(k, fallback) { try { const v = await store.get(k); return v === undefined ? fallback : v; } catch { return fallback; } }
async function kvSet(k, v) { try { await store.set(k, v); } catch { toast('Não consegui salvar. O aparelho pode estar sem espaço.'); } }

/* ================= Sons sintetizados (funcionam sem nenhum arquivo) ================= */
const synth = (() => {
  let nb = null;
  function noiseBuf(c) {
    if (!nb || nb.sampleRate !== c.sampleRate) {
      nb = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
      const d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return nb;
  }
  function env(p, t, a, peak, d) {
    p.setValueAtTime(0.0001, t);
    p.exponentialRampToValueAtTime(peak, t + a);
    p.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function tone(c, o, { type = 'sine', f, fEnd, t = 0, dur = .3, vol = .4, a = .005 }) {
    const x = c.createOscillator();
    x.type = type;
    x.frequency.setValueAtTime(f, t);
    if (fEnd) x.frequency.exponentialRampToValueAtTime(fEnd, t + a + dur);
    const g = c.createGain();
    env(g.gain, t, a, vol, dur);
    x.connect(g).connect(o);
    x.start(t); x.stop(t + a + dur + .05);
  }
  function noise(c, o, { t = 0, dur = .1, vol = .3, a = .002, type = 'highpass', freq = 4000, q = .7 }) {
    const s = c.createBufferSource();
    s.buffer = noiseBuf(c);
    const f = c.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    env(g.gain, t, a, vol, dur);
    s.connect(f).connect(g).connect(o);
    s.start(t, Math.random() * .6, a + dur + .05);
  }

  const DEFS = {
    buzina: {
      name: 'Buzina', emoji: '📯', color: '#ff6a13', cat: 'Efeitos', dur: 2.2,
      fn(c, o) {
        for (const [t, d] of [[0, .18], [.25, .18], [.5, .18], [.78, 1.3]]) {
          for (const f of [466, 587, 698]) for (const det of [-7, 7]) {
            const x = c.createOscillator(); x.type = 'sawtooth'; x.frequency.value = f; x.detune.value = det;
            const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
            const g = c.createGain();
            g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.075, t + .02);
            g.gain.setValueAtTime(.075, t + d - .04); g.gain.linearRampToValueAtTime(0, t + d);
            x.connect(lp).connect(g).connect(o); x.start(t); x.stop(t + d + .02);
          }
        }
      },
    },
    rufar: {
      name: 'Rufar de tambor', emoji: '🥁', color: '#ff5a4f', cat: 'Efeitos', dur: 4.6,
      fn(c, o) {
        let t = 0;
        while (t < 2.6) {
          const p = t / 2.6;
          noise(c, o, { t, dur: .06, vol: .2 + .35 * p, type: 'bandpass', freq: 2000, q: .8 });
          tone(c, o, { type: 'triangle', f: 190, fEnd: 150, t, dur: .05, vol: .12 + .2 * p });
          t += .085 - .05 * p;
        }
        noise(c, o, { t: 2.65, dur: 1.9, vol: .55, freq: 5000 });
        tone(c, o, { f: 110, fEnd: 45, t: 2.65, dur: .5, vol: .8 });
      },
    },
    badumtss: {
      name: 'Ba-dum-tss', emoji: '😂', color: '#f2c94c', cat: 'Efeitos', dur: 2,
      fn(c, o) {
        tone(c, o, { f: 190, fEnd: 120, t: 0, dur: .22, vol: .7 });
        tone(c, o, { f: 140, fEnd: 85, t: .2, dur: .25, vol: .7 });
        tone(c, o, { f: 90, fEnd: 45, t: .5, dur: .3, vol: .8 });
        noise(c, o, { t: .5, dur: 1.3, vol: .45, freq: 6500 });
      },
    },
    aplausos: {
      name: 'Aplausos', emoji: '👏', color: '#4cc274', cat: 'Efeitos', dur: 4.6,
      fn(c, o) {
        for (let i = 0; i < 900; i++) {
          const t = Math.random() * 4.2;
          const dens = Math.sin(Math.PI * Math.min(1, t / 4.2)) ** .6;
          if (Math.random() > dens) continue;
          noise(c, o, { t, dur: .012 + Math.random() * .04, vol: .1 + Math.random() * .16, type: 'bandpass', freq: 900 + Math.random() * 1900, q: 1.2 });
        }
      },
    },
    lingua: {
      name: 'Língua de sogra', emoji: '🎉', color: '#ffa02e', cat: 'Efeitos', dur: 1.6,
      fn(c, o) {
        const x = c.createOscillator(); x.type = 'sawtooth';
        x.frequency.setValueAtTime(300, 0); x.frequency.linearRampToValueAtTime(520, .22);
        const lfo = c.createOscillator(); lfo.frequency.value = 7;
        const lg = c.createGain(); lg.gain.value = 16; lfo.connect(lg).connect(x.frequency);
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
        const g = c.createGain();
        g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(.25, .05);
        g.gain.setValueAtTime(.25, 1.1); g.gain.linearRampToValueAtTime(0, 1.4);
        x.connect(lp).connect(g).connect(o);
        x.start(0); lfo.start(0); x.stop(1.45); lfo.stop(1.45);
      },
    },
    sirene: {
      name: 'Sirene', emoji: '🚨', color: '#5aa2ff', cat: 'Efeitos', dur: 3.2,
      fn(c, o) {
        const x = c.createOscillator(); x.type = 'sawtooth';
        x.frequency.setValueAtTime(650, 0);
        for (let i = 1; i <= 6; i++) x.frequency.linearRampToValueAtTime(i % 2 ? 1250 : 650, i * .5);
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2500;
        const g = c.createGain();
        g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(.22, .05);
        g.gain.setValueAtTime(.22, 2.85); g.gain.linearRampToValueAtTime(0, 3.05);
        x.connect(lp).connect(g).connect(o); x.start(0); x.stop(3.1);
      },
    },
    dingdong: {
      name: 'Ding-dong', emoji: '🔔', color: '#2fb5a6', cat: 'Avisos', dur: 3,
      fn(c, o) {
        for (const [f, t, d] of [[659.25, 0, 1.3], [523.25, .6, 2.2]]) {
          tone(c, o, { f, t, dur: d, vol: .45, a: .004 });
          tone(c, o, { f: f * 2, t, dur: d * .6, vol: .12, a: .004 });
          tone(c, o, { f: f * 3, t, dur: d * .3, vol: .05, a: .004 });
        }
      },
    },
    contagem: {
      name: 'Contagem 3-2-1', emoji: '⏰', color: '#8a847b', cat: 'Avisos', dur: 3.9, peak: .55,
      fn(c, o) {
        for (const t of [0, 1, 2]) tone(c, o, { type: 'square', f: 880, t, dur: .14, vol: .18 });
        tone(c, o, { type: 'square', f: 1760, t: 3, dur: .7, vol: .2 });
      },
    },
    acerto: {
      name: 'Acertou!', emoji: '✅', color: '#4cc274', cat: 'Jogos', dur: 1.4,
      fn(c, o) {
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          tone(c, o, { type: 'triangle', f, t: i * .09, dur: i === 3 ? .8 : .18, vol: .35 });
          tone(c, o, { f: f * 2, t: i * .09, dur: .15, vol: .08 });
        });
      },
    },
    erro: {
      name: 'Errou!', emoji: '❌', color: '#ff5a4f', cat: 'Jogos', dur: 1.2, peak: .6,
      fn(c, o) {
        for (const t of [0, .38]) {
          const x = c.createOscillator(); x.type = 'square'; x.frequency.value = 140;
          const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1200;
          const g = c.createGain();
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.25, t + .01);
          g.gain.setValueAtTime(.25, t + .3); g.gain.linearRampToValueAtTime(0, t + .33);
          x.connect(lp).connect(g).connect(o); x.start(t); x.stop(t + .35);
        }
      },
    },
    campainha: {
      name: 'Campainha de quiz', emoji: '🛎️', color: '#f2c94c', cat: 'Jogos', dur: 1.2,
      fn(c, o) {
        for (const f of [1318, 1975, 2637]) tone(c, o, { f, t: 0, dur: 1, vol: f === 1318 ? .35 : .12, a: .002 });
      },
    },
    suspense: {
      name: 'Suspense', emoji: '😱', color: '#b9773d', cat: 'Jogos', dur: 3.4,
      fn(c, o) {
        for (const [f, t] of [[392, 0], [370, .45], [349, .9]]) {
          tone(c, o, { type: 'sawtooth', f, t, dur: .32, vol: .14, a: .01 });
          tone(c, o, { type: 'sawtooth', f: f / 2, t, dur: .32, vol: .14, a: .01 });
        }
        const x = c.createOscillator(); x.type = 'sawtooth'; x.frequency.value = 330;
        const lfo = c.createOscillator(); lfo.frequency.value = 6;
        const lg = c.createGain(); lg.gain.value = 10; lfo.connect(lg).connect(x.frequency);
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
        const g = c.createGain();
        g.gain.setValueAtTime(0, 1.35); g.gain.linearRampToValueAtTime(.16, 1.45);
        g.gain.setValueAtTime(.16, 2.9); g.gain.linearRampToValueAtTime(0, 3.3);
        x.connect(lp).connect(g).connect(o);
        x.start(1.35); lfo.start(1.35); x.stop(3.35); lfo.stop(3.35);
      },
    },
    // Sons internos dos jogos: não aparecem na mesa de sons.
    explosao: {
      name: 'Explosão', emoji: '💥', color: '#ff6a13', cat: 'Jogos', dur: 2.6, hidden: true,
      fn(c, o) {
        noise(c, o, { t: 0, dur: 2.1, vol: .9, a: .004, type: 'lowpass', freq: 900, q: .4 });
        noise(c, o, { t: 0, dur: .35, vol: .6, a: .002, freq: 2500 });
        tone(c, o, { f: 95, fEnd: 28, t: 0, dur: 1.3, vol: 1, a: .004 });
      },
    },
    tique: {
      name: 'Tique-taque', emoji: '⏱️', color: '#8a847b', cat: 'Jogos', dur: 1, hidden: true, peak: .6,
      fn(c, o) {
        tone(c, o, { type: 'triangle', f: 1900, t: 0, dur: .03, vol: .5, a: .001 });
        noise(c, o, { t: 0, dur: .02, vol: .3, type: 'bandpass', freq: 3500, q: 3 });
        tone(c, o, { type: 'triangle', f: 1400, t: .5, dur: .03, vol: .45, a: .001 });
        noise(c, o, { t: .5, dur: .02, vol: .3, type: 'bandpass', freq: 2600, q: 3 });
      },
    },
  };

  async function render(key) {
    const d = DEFS[key];
    if (!d) throw new Error('Som interno desconhecido: ' + key);
    const sr = 44100;
    const c = new OfflineAudioContext(1, Math.ceil(sr * d.dur), sr);
    const out = c.createGain(); out.gain.value = .9; out.connect(c.destination);
    d.fn(c, out);
    const buf = await c.startRendering();
    // normaliza o pico para todos os efeitos terem volume parecido
    const ch = buf.getChannelData(0);
    let peak = 0; for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
    const target = d.peak || .8;
    if (peak > 0) { const k = target / peak; for (let i = 0; i < ch.length; i++) ch[i] *= k; }
    return buf;
  }
  return { DEFS, render };
})();

function synthPad(key, id) {
  const d = synth.DEFS[key];
  return {
    id: id || 'syn-' + key, name: d.name, emoji: d.emoji, color: d.color, cat: d.cat,
    vol: 1, rate: 1, mode: 'restart', loop: false, fadeIn: 0, fadeOut: 0,
    src: { type: 'synth', key },
  };
}
function defaultPads() {
  return Object.keys(synth.DEFS).filter(k => !synth.DEFS[k].hidden).map((key, i) => ({ ...synthPad(key), order: i }));
}

/* ================= Motor de áudio ================= */
const audio = {
  ctx: null, master: null, limiter: null, buffers: new Map(), voices: new Set(),

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = settings.master;
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -6; this.limiter.knee.value = 6; this.limiter.ratio.value = 12;
      this.limiter.attack.value = .003; this.limiter.release.value = .25;
      this.route();
      this.applyMix();
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => { });
    return this.ctx;
  },
  // Como o Painel convive com o app de música (Spotify etc.).
  // ambient = toca junto; transient = abaixa a música durante o efeito; playback = pausa a música.
  // Hoje só o Safari (iPhone/iPad/Mac) tem essa API; os outros navegadores ignoram.
  applyMix() {
    try { if (navigator.audioSession) navigator.audioSession.type = settings.mix || 'ambient'; } catch { }
  },
  route() {
    if (!this.ctx) return;
    try { this.master.disconnect(); this.limiter.disconnect(); } catch { }
    if (settings.limiter) { this.master.connect(this.limiter); this.limiter.connect(this.ctx.destination); }
    else this.master.connect(this.ctx.destination);
  },
  setMaster(v) {
    settings.master = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .02);
  },
  async decode(arrayBuffer) {
    const ctx = this.ensure();
    const copy = arrayBuffer.slice(0);
    return new Promise((res, rej) => {
      const p = ctx.decodeAudioData(copy, res, rej);
      if (p && p.then) p.then(res, rej);
    });
  },
  bufKey(pad) { return pad.bufId || (pad.src.type === 'synth' ? 'syn:' + pad.src.key : pad.id); },
  async getBuffer(pad) {
    const k = this.bufKey(pad);
    if (this.buffers.has(k)) return this.buffers.get(k);
    const job = pad.src.type === 'synth' ? synth.render(pad.src.key) : this.decode(pad.src.data);
    this.buffers.set(k, job);
    try { const b = await job; this.buffers.set(k, b); return b; }
    catch (e) { this.buffers.delete(k); throw e; }
  },
  /* trecho válido [início, fim] em segundos, respeitando trimStart/trimEnd */
  segment(pad, buf) {
    let a = clamp(+pad.trimStart || 0, 0, buf.duration);
    let b = +pad.trimEnd > 0 ? Math.min(+pad.trimEnd, buf.duration) : buf.duration;
    if (b - a < .05) { a = 0; b = buf.duration; }
    return [a, b];
  },
  voicesOf(id) { return [...this.voices].filter(v => v.pad.id === id && !v.stopping); },

  async play(pad) {
    const ctx = this.ensure();
    const live = this.voicesOf(pad.id);
    if (pad.mode === 'toggle' && live.length) { live.forEach(v => this.stopVoice(v)); return null; }
    let buf;
    try { buf = await this.getBuffer(pad); }
    catch { toast('Não consegui tocar "' + pad.name + '". Formato não suportado?'); return null; }
    if (pad.mode === 'restart') this.voicesOf(pad.id).forEach(v => this.stopVoice(v, .03));

    const rate = pad.rate || 1, vol = pad.vol ?? 1;
    const [t0, t1] = this.segment(pad, buf);
    const src = ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = rate;
    if (pad.loop) { src.loop = true; src.loopStart = t0; src.loopEnd = t1; }
    const g = ctx.createGain();
    const now = ctx.currentTime;
    if (pad.fadeIn > 0) { g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(vol, now + pad.fadeIn); }
    else g.gain.setValueAtTime(vol, now);
    const dur = (t1 - t0) / rate;
    if (!pad.loop && pad.fadeOut > 0 && dur > pad.fadeOut) {
      const fs = Math.max(now + (pad.fadeIn || 0), now + dur - pad.fadeOut);
      g.gain.setValueAtTime(vol, fs); g.gain.linearRampToValueAtTime(0, now + dur);
    }
    src.connect(g).connect(this.master);
    const v = { pad, src, g, start: now, dur, stopping: false };
    v.done = new Promise(r => { v._end = r; });
    src.onended = () => { this.voices.delete(v); v._end(); bus.emit('voices'); };
    this.voices.add(v);
    if (pad.loop) src.start(now, t0); else src.start(now, t0, t1 - t0);
    bus.emit('voices');
    return v;
  },
  playSynth(key, id) { return this.play(synthPad(key, id || '__' + key)); },
  stopVoice(v, fade) {
    if (!this.ctx || v.stopping) return;
    v.stopping = true;
    const now = this.ctx.currentTime;
    const f = fade ?? Math.max(.06, v.pad.fadeOut || 0);
    const p = v.g.gain;
    p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); p.linearRampToValueAtTime(0, now + f);
    try { v.src.stop(now + f + .02); } catch { }
    bus.emit('voices');
  },
  stopAll(fade = .25) {
    this.voices.forEach(v => this.stopVoice(v, fade));
    tts.cancel();
    bus.emit('stopall');
    bus.emit('voices');
  },
  beep(f = 880, d = .12, vol = .35) {
    const ctx = this.ensure();
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = 'square'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .005);
    g.gain.setValueAtTime(vol, t + d); g.gain.linearRampToValueAtTime(0, t + d + .02);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + d + .05);
  },
  /* estalo curto de relógio (batata quente, bingo) */
  tick(high = true, vol = .5) {
    const ctx = this.ensure();
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = 'triangle'; o.frequency.value = high ? 1900 : 1400;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + .05);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + .07);
  },
};

/* ================= Sons do usuário (compartilhados por todos os módulos) ================= */
let pads = [];
const sorted = () => [...pads].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const catOf = p => p.cat?.trim() || 'Geral';
const padById = id => pads.find(p => p.id === id);
const nextOrder = () => pads.reduce((m, p) => Math.max(m, p.order ?? 0), -1) + 1;
/* encontra um som; se for um efeito padrão que foi apagado, usa o sintetizado */
function resolvePad(id) {
  const p = padById(id);
  if (p) return p;
  const key = String(id || '').replace(/^syn-/, '');
  return id && String(id).startsWith('syn-') && synth.DEFS[key] ? synthPad(key) : null;
}
async function savePad(p) {
  try { await store.putPad(p); }
  catch { toast('Não consegui salvar. O aparelho pode estar sem espaço.'); }
  bus.emit('pads');
}
/* preenche um <select> com os sons da mesa */
function fillPadSelect(sel, value, none) {
  sel.innerHTML = '';
  if (none) sel.append(h('option', { value: '', text: none }));
  const list = sorted();
  for (const p of list) sel.append(h('option', { value: p.id, text: (p.emoji || '') + ' ' + p.name }));
  if (value && !padById(value) && resolvePad(value)) {
    const s = resolvePad(value);
    sel.append(h('option', { value, text: s.emoji + ' ' + s.name }));
  }
  sel.value = value && [...sel.options].some(o => o.value === value) ? value : (none ? '' : (list[0]?.id || ''));
}

/* ================= Locutor (voz sintetizada) — usado por vários módulos ================= */
const tts = {
  speaking: false, n: 0,
  supported: 'speechSynthesis' in window,
  voices() { return this.supported ? speechSynthesis.getVoices() : []; },
  /* fala o texto (com {nome}); devolve uma promessa que termina quando a fala acaba */
  async speak(text, opts = {}) {
    text = fillName(text);
    if (!text) { if (!opts.quiet) toast('Digite o aviso primeiro'); return; }
    if (!this.supported) { toast('Voz não disponível neste navegador'); return; }
    audio.ensure();
    const my = ++this.n;
    speechSynthesis.cancel();
    const chime = opts.chime ?? settings.tts.chime;
    if (chime) {
      await audio.playSynth('dingdong', '__chime');
      await sleep(1500);
      if (my !== this.n) return;
    }
    return new Promise(res => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'pt-BR';
      const v = this.voices().find(x => x.voiceURI === settings.tts.voice);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = settings.tts.rate; u.pitch = settings.tts.pitch; u.volume = 1;
      let done = false, to = null;
      const fin = () => {
        if (done) return; done = true; clearTimeout(to);
        if (my === this.n) { this.speaking = false; bus.emit('voices'); }
        res();
      };
      u.onstart = () => { if (my === this.n) { this.speaking = true; bus.emit('voices'); } };
      u.onend = u.onerror = fin;
      // segurança: alguns navegadores não avisam o fim da fala
      to = setTimeout(fin, 4000 + text.length * 180 / (settings.tts.rate || 1));
      speechSynthesis.speak(u);
    });
  },
  cancel() {
    this.n++;
    if (this.supported) speechSynthesis.cancel();
    if (this.speaking) { this.speaking = false; bus.emit('voices'); }
  },
};
if (tts.supported) speechSynthesis.onvoiceschanged = () => bus.emit('voicelist');

/* ================= Tela ligada (Wake Lock) ================= */
const wake = {
  lock: null,
  get supported() { return 'wakeLock' in navigator; },
  async set(on) {
    settings.wake = on; settings.save();
    if (on) {
      if (!this.supported) { toast('Este navegador não permite manter a tela ligada'); settings.wake = false; settings.save(); bus.emit('wake'); return; }
      try { this.lock = await navigator.wakeLock.request('screen'); this.lock.addEventListener('release', () => { this.lock = null; }); }
      catch { /* ex.: aba em segundo plano; tenta de novo ao voltar */ }
    } else { try { await this.lock?.release(); } catch { } this.lock = null; }
    bus.emit('wake');
  },
};

/* ================= Registro de módulos =================
   Cada módulo: { id, name, tab, icon (svg), desc, html?, init?(section), show?(), hide?(),
                  settings?(container) }
   Módulos sem html não têm aba (ex.: modo bloqueado). */
const Modules = {
  list: [], byId: {},
  register(m) { this.list.push(m); this.byId[m.id] = m; },
  on(id) { return (settings.modules || []).includes(id); },
  /* módulos ligados que têm tela, na ordem escolhida pela pessoa */
  views() { return (settings.modules || []).map(id => this.byId[id]).filter(m => m && m.html); },
};
const isLocked = () => !!settings.lock.on && Modules.on('bloqueio');

/* ================= Ícones (SVG em linha, traço 2 px, funcionam offline) ================= */
const SVG = (body, extra = '') => `<svg class="i${extra}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const FILL = 'fill="currentColor" stroke="none"';
const IC = {
  sons: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  locutor: '<path d="M3.5 10.5v3a1 1 0 0 0 1 1h2.5l8.5 5V4.5L7 9.5H4.5a1 1 0 0 0-1 1z"/><path d="M7.5 14.5 9 20h2.5"/><path d="M19.5 9.5v5"/>',
  volume: '<path d="M4 9.5v5h3.5L13 19V5L7.5 9.5z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 1.5M9.5 2.5h5M18.5 5.5 20 7"/>',
  ajustes: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  sequencias: '<path d="M4 6h10M4 11h10M4 16h5"/><path d="M14 14v6.5l5.5-3.25z"/>',
  roteiro: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v3l2 1.2"/>',
  jogos: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="8.5" cy="8.5" r="1.3" ' + FILL + '/><circle cx="12" cy="12" r="1.3" ' + FILL + '/><circle cx="15.5" cy="15.5" r="1.3" ' + FILL + '/>',
  sorteio: '<rect x="3.5" y="9" width="17" height="11.5" rx="1.5"/><path d="M12 9v11.5M3.5 13h17M12 9C10.5 5.5 7 5.3 7 7.4S12 9 12 9zm0 0c1.5-3.5 5-3.7 5-1.6S12 9 12 9z"/>',
  quiz: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4.5a2.5 2.5 0 0 0 2.5 4M17 6h2.5a2.5 2.5 0 0 1-2.5 4M12 14v3.5M8.5 20.5h7M10 17.5h4v3h-4z"/>',
  bloqueio: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  desbloqueio: '<rect x="5" y="11" width="14" height="9.5" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>',
  mais: '<circle cx="5.5" cy="12" r="1.6" ' + FILL + '/><circle cx="12" cy="12" r="1.6" ' + FILL + '/><circle cx="18.5" cy="12" r="1.6" ' + FILL + '/>',
  play: '<path d="M7.5 5.5v13l11-6.5z" ' + FILL + '/>',
  pause: '<rect x="6.5" y="5" width="4" height="14" rx="1" ' + FILL + '/><rect x="13.5" y="5" width="4" height="14" rx="1" ' + FILL + '/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" ' + FILL + '/>',
  rec: '<circle cx="12" cy="12" r="6" ' + FILL + '/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  shuffle: '<path d="M3 7h3c2.2 0 3.4 1.1 4.6 3l2.8 4c1.2 1.9 2.4 3 4.6 3h3M3 17h3c1.3 0 2.3-.4 3.1-1.1M14.9 8.1C15.7 7.4 16.7 7 18 7h3M18.5 4 21 7l-2.5 3M18.5 14l2.5 3-2.5 3"/>',
  reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>',
  repeat: '<path d="M17 3.5 20 6.5l-3 3M4 11.5v-1a4 4 0 0 1 4-4h12M7 20.5l-3-3 3-3M20 12.5v1a4 4 0 0 1-4 4H4"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  left: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  bell: '<path d="M4 18.5h16M5.5 18.5a6.5 6.5 0 0 1 13 0M12 10V7.5M10 7.5h4"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 15V4M7 9l5-5 5 5M5 20h14"/>',
  save: '<path d="M6.5 3.5h11v17l-5.5-4-5.5 4z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/>',
  crown: '<path d="M4 19h16M5 15.5 4 7l5 4 3-6 3 6 5-4-1 8.5z"/>',
  cake: '<path d="M4 20.5h16M5.5 20.5v-7a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v7M5.5 15.5c1.3 1 2.7 1 4 0s2.7-1 4 0 2.7 1 4 0M12 11.5V8.5M12 5.5v.1"/>',
  flame: '<path d="M12 3c1.2 3.2 5.5 5.3 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2.3 1.1-3.9 2.2-5 0 2 1 3.2 2.3 3.2 0-3.2-.9-5.8 1-8.7z"/>',
  balloon: '<path d="M12 3a5.5 5.5 0 0 0-5.5 5.5c0 3.6 3 6.6 5.5 7.2 2.5-.6 5.5-3.6 5.5-7.2A5.5 5.5 0 0 0 12 3z"/><path d="M11 17.2h2M12 17.2c0 2-1.8 2.3-1.8 3.8"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  upright: '<path d="M7 17 17 7M8 7h9v9"/>',
};
const ic = (name, extra) => SVG(IC[name] || '', extra ? ' ' + extra : '');
/* troca o conteúdo de um botão por ícone + texto */
function setBtn(el, icon, label) {
  if (!el) return;
  el.innerHTML = (icon ? ic(icon) : '') + '<span></span>';
  el.lastChild.textContent = label;
}
/* ícones das abas e da lista de módulos */
const ICONS = {
  sons: ic('sons'), locutor: ic('locutor'), timer: ic('timer'), ajustes: ic('ajustes'), mic: ic('mic'),
  sequencias: ic('sequencias'), roteiro: ic('roteiro'), jogos: ic('jogos'), sorteio: ic('sorteio'),
  quiz: ic('quiz'), bloqueio: ic('bloqueio'), mais: ic('mais'),
};

/* trilho preenchido dos controles deslizantes (WebKit não tem ::-moz-range-progress) */
function paintRange(r) {
  const min = +r.min || 0, max = r.max === '' ? 100 : +r.max, v = +r.value;
  r.style.setProperty('--v', (max > min ? (v - min) / (max - min) * 100 : 0) + '%');
}
function paintRanges(root = document) { root.querySelectorAll('input[type=range]').forEach(paintRange); }
document.addEventListener('input', e => { if (e.target.matches?.('input[type=range]')) paintRange(e.target); });

/* Botão que só age se for segurado por um tempo (ex.: desbloquear) */
function holdButton(btn, ms, onDone, onShort) {
  let t = null, fired = false;
  const start = e => {
    if (e.button > 0) return;
    fired = false; btn.classList.add('holding');
    t = setTimeout(() => { fired = true; btn.classList.remove('holding'); if (navigator.vibrate) navigator.vibrate(30); onDone(); }, ms);
  };
  const end = () => { const was = !!t && !fired; clearTimeout(t); t = null; btn.classList.remove('holding'); return was; };
  btn.addEventListener('pointerdown', start);
  btn.addEventListener('pointerup', () => { if (end() && onShort) onShort(); });
  btn.addEventListener('pointerleave', end);
  btn.addEventListener('pointercancel', end);
  btn.addEventListener('contextmenu', e => e.preventDefault());
}
