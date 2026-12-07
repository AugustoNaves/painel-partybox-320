'use strict';
/* Módulo: Microfone ao vivo — o celular vira microfone, com efeitos de voz opcionais. */

const VOICE_FX = [
  { id: 'none', label: 'Normal' },
  { id: 'robo', label: 'Robô' },
  { id: 'eco', label: 'Eco' },
  { id: 'grave', label: 'Grave' },
  { id: 'agudo', label: 'Agudo' },
];

/* Muda o tom da voz em tempo real com duas linhas de atraso moduladas
   (técnica clássica de "pitch shifter" por atraso variável, sem AudioWorklet). */
function pitchShifter(ctx, ratio) {
  const T = .1;                                   // janela de cada "grão" (s)
  const D = Math.abs(1 - ratio) * T;              // variação máxima do atraso
  const n = Math.round(ctx.sampleRate * T);
  const ramp = ctx.createBuffer(1, n, ctx.sampleRate), win = ctx.createBuffer(1, n, ctx.sampleRate);
  const r = ramp.getChannelData(0), w = win.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const p = i / n;
    r[i] = ratio > 1 ? 1 - p : p;                 // atraso diminuindo = tom mais agudo
    w[i] = Math.sin(Math.PI * p);
  }
  const input = ctx.createGain(), output = ctx.createGain();
  const sources = [];
  for (const off of [0, T / 2]) {
    const delay = ctx.createDelay(1); delay.delayTime.value = .01;
    const mod = ctx.createBufferSource(); mod.buffer = ramp; mod.loop = true;
    const depth = ctx.createGain(); depth.gain.value = D;
    mod.connect(depth).connect(delay.delayTime);
    const fade = ctx.createBufferSource(); fade.buffer = win; fade.loop = true;
    const vca = ctx.createGain(); vca.gain.value = 0;
    fade.connect(vca.gain);
    input.connect(delay).connect(vca).connect(output);
    const t = ctx.currentTime + .05;
    mod.start(t, off); fade.start(t, off);
    sources.push(mod, fade);
  }
  return { input, output, stop() { sources.forEach(s => { try { s.stop(); } catch { } }); } };
}

const liveMic = {
  stream: null, node: null, gain: null, chain: null,
  init() {
    $('#micVol').value = Math.round(settings.mic * 100);
    $('#micVol').oninput = () => {
      settings.mic = $('#micVol').value / 100; settings.save();
      if (this.gain) this.gain.gain.setTargetAtTime(settings.mic, audio.ctx.currentTime, .03);
    };
    $('#micToggle').onclick = () => this.stream ? this.stop() : this.start();
    const box = $('#micFx');
    for (const fx of VOICE_FX) {
      box.append(h('button', {
        type: 'button', class: 'chip', text: fx.label, 'aria-pressed': String(settings.micFx === fx.id),
        dataset: { fx: fx.id },
        onclick: () => this.setFx(fx.id),
      }));
    }
  },
  setFx(id) {
    settings.micFx = id; settings.save();
    $$('#micFx .chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.fx === id)));
    if (this.stream) this.build();
  },
  /* monta a cadeia: microfone → efeito → volume → saída geral */
  build() {
    const ctx = audio.ctx;
    try { this.node.disconnect(); } catch { }
    this.chain?.stop?.();
    this.chain?.nodes?.forEach(n => { try { n.disconnect(); } catch { } });
    this.chain = null;
    const fx = settings.micFx;
    let inp = this.gain, nodes = [];
    if (fx === 'robo') {
      // modulação em anel + ressonância metálica
      const ring = ctx.createGain(); ring.gain.value = 0;
      const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 55;
      osc.connect(ring.gain); osc.start();
      const comb = ctx.createDelay(.1); comb.delayTime.value = .012;
      const fb = ctx.createGain(); fb.gain.value = .55;
      ring.connect(comb); comb.connect(fb).connect(comb);
      const mix = ctx.createGain(); mix.gain.value = 1.4;
      ring.connect(mix); comb.connect(mix); mix.connect(this.gain);
      inp = ring; nodes = [ring, comb, fb, mix];
      this.chain = { nodes, stop() { try { osc.stop(); } catch { } } };
    } else if (fx === 'eco') {
      const dry = ctx.createGain(); dry.gain.value = 1;
      const delay = ctx.createDelay(2); delay.delayTime.value = .32;
      const fb = ctx.createGain(); fb.gain.value = .42;
      const wet = ctx.createGain(); wet.gain.value = .7;
      dry.connect(this.gain);
      dry.connect(delay); delay.connect(fb).connect(delay); delay.connect(wet).connect(this.gain);
      inp = dry; nodes = [dry, delay, fb, wet];
      this.chain = { nodes };
    } else if (fx === 'grave' || fx === 'agudo') {
      const ps = pitchShifter(ctx, fx === 'grave' ? .7 : 1.5);
      ps.output.connect(this.gain);
      inp = ps.input; nodes = [ps.input, ps.output];
      this.chain = { nodes, stop: ps.stop };
    }
    this.node.connect(inp);
  },
  async start() {
    if (!navigator.mediaDevices?.getUserMedia) return toast('Microfone não disponível neste navegador');
    const ctx = audio.ensure();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch { return toast('Sem acesso ao microfone'); }
    this.node = ctx.createMediaStreamSource(this.stream);
    this.gain = ctx.createGain(); this.gain.gain.value = settings.mic;
    this.gain.connect(audio.master);
    this.build();
    setBtn($('#micToggle'), 'stop', 'Desligar microfone');
    $('#micToggle').classList.add('primary');
  },
  stop() {
    this.chain?.stop?.();
    this.chain?.nodes?.forEach(n => { try { n.disconnect(); } catch { } });
    try { this.node?.disconnect(); this.gain?.disconnect(); } catch { }
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = this.node = this.gain = this.chain = null;
    setBtn($('#micToggle'), 'mic', 'Ligar microfone');
    $('#micToggle').classList.remove('primary');
  },
};

Modules.register({
  id: 'mic', name: 'Microfone ao vivo', tab: 'Microfone', icon: ICONS.mic,
  desc: 'Usa o celular como microfone na caixa, com efeitos de voz (robô, eco, grave, agudo).',
  html: `
    <h2 class="view-title">Microfone ao vivo</h2>
    <div class="card">
      <p class="muted">O celular vira microfone e a voz sai pela caixa. Para evitar microfonia, fique longe da caixa e comece com o volume baixo.</p>
      <div class="btn-row"><button class="btn big grow" id="micToggle" type="button">${ic('mic')}<span>Ligar microfone</span></button></div>
      <label class="field">Volume do microfone <input type="range" id="micVol" min="0" max="150" value="60"></label>
      <div class="field">Efeito de voz <div class="presets seg" id="micFx"></div></div>
      <p class="muted small">Dá para trocar o efeito com o microfone ligado. Com eco, a microfonia aparece mais fácil.</p>
    </div>`,
  init() {
    liveMic.init();
    bus.on('modules', () => { if (!Modules.on('mic') && liveMic.stream) liveMic.stop(); });
  },
});
