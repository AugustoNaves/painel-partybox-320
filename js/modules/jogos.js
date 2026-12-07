'use strict';
/* Módulo: Jogos — dança das cadeiras, batata quente, bingo cantado e tarefas/mímica. */

const GAMES = [
  { id: 'danca', label: 'Dança das cadeiras' },
  { id: 'batata', label: 'Batata quente' },
  { id: 'bingo', label: 'Bingo' },
  { id: 'tarefas', label: 'Tarefas e mímica' },
];

const jogos = {
  cfg: null,
  async load() {
    const d = { game: 'danca', danca: { pad: '', min: 10, max: 30, whistle: false }, batata: { min: 15, max: 45 } };
    const c = await kvGet('jogos', {});
    this.cfg = { ...d, ...c, danca: { ...d.danca, ...(c.danca || {}) }, batata: { ...d.batata, ...(c.batata || {}) } };
  },
  save() { kvSet('jogos', this.cfg); },
  setGame(id) {
    this.cfg.game = id; this.save();
    $$('#gTabs .tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.g === id)));
    $(`#gTabs .tab[data-g="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    for (const g of GAMES) $('#g-' + g.id).hidden = g.id !== id;
  },
  /* lê min/max de dois campos, garantindo min ≤ max */
  range(minSel, maxSel) {
    let a = clamp(+$(minSel).value || 1, 1, 3600), b = clamp(+$(maxSel).value || 1, 1, 3600);
    if (b < a) [a, b] = [b, a];
    $(minSel).value = a; $(maxSel).value = b;
    return [a, b];
  },
  stopAll() { danca.stop(true); batata.stop(true); tarefas.stopTimer(); },
};

/* ---------- Dança das cadeiras ---------- */
const danca = {
  voice: null, to: null, playing: false,
  init() {
    const c = jogos.cfg.danca;
    $('#dMin').value = c.min; $('#dMax').value = c.max; $('#dWhistle').checked = c.whistle;
    $('#dMin').onchange = $('#dMax').onchange = () => { [c.min, c.max] = jogos.range('#dMin', '#dMax'); jogos.save(); };
    $('#dWhistle').onchange = () => { c.whistle = $('#dWhistle').checked; jogos.save(); };
    $('#dPad').onchange = () => { c.pad = $('#dPad').value; jogos.save(); };
    $('#dGo').onclick = () => this.playing ? this.stop() : this.round();
    this.fill();
  },
  fill() {
    const c = jogos.cfg.danca;
    // sugere um som em loop ou um arquivo enviado (música)
    const def = c.pad || sorted().find(p => p.src.type === 'data')?.id || 'syn-sirene';
    fillPadSelect($('#dPad'), def);
  },
  async round() {
    const c = jogos.cfg.danca;
    const p = resolvePad($('#dPad').value);
    if (!p) return toast('Escolha um som');
    [c.min, c.max] = jogos.range('#dMin', '#dMax');
    this.voice = await audio.play({ ...p, id: '__danca', bufId: audio.bufKey(p), loop: true, mode: 'restart', fadeIn: 0, fadeOut: 0 });
    if (!this.voice) return;
    this.playing = true;
    const ms = rand(c.min, c.max) * 1000;
    clearTimeout(this.to);
    this.to = setTimeout(() => this.stop(), ms);
    this.draw('Dançando…', 'run');
  },
  stop(silent) {
    clearTimeout(this.to);
    const was = this.playing;
    this.playing = false;
    if (this.voice) audio.stopVoice(this.voice, .02);
    this.voice = null;
    if (silent) { this.draw('Pronto', ''); return; }
    if (was) {
      if (jogos.cfg.danca.whistle) setTimeout(() => audio.playSynth('erro'), 120);
      if (navigator.vibrate) navigator.vibrate([150, 80, 150]);
      this.draw('PAROU! Sentem!', 'stop');
    }
  },
  draw(text, state) {
    $('#dStatus').textContent = text;
    $('#dStatus').dataset.state = state;
    setBtn($('#dGo'), this.playing ? 'stop' : 'play', this.playing ? 'Parar agora' : 'Tocar rodada');
    $('#dGo').classList.toggle('primary', !this.playing);
    $('#dGo').classList.toggle('stop', this.playing);
  },
};

/* ---------- Batata quente ---------- */
const batata = {
  running: false, t0: 0, total: 0, to: null, high: true,
  init() {
    const c = jogos.cfg.batata;
    $('#bMin').value = c.min; $('#bMax').value = c.max;
    $('#bMin').onchange = $('#bMax').onchange = () => { [c.min, c.max] = jogos.range('#bMin', '#bMax'); jogos.save(); };
    $('#bGo').onclick = () => this.running ? this.stop(true) : this.start();
  },
  start() {
    const c = jogos.cfg.batata;
    [c.min, c.max] = jogos.range('#bMin', '#bMax');
    audio.ensure();
    this.running = true;
    this.total = rand(c.min, c.max) * 1000;
    this.t0 = performance.now();
    this.draw('Passa a batata!', 'run');
    this.tick();
  },
  tick() {
    if (!this.running) return;
    const el = performance.now() - this.t0;
    if (el >= this.total) return this.boom();
    audio.tick(this.high = !this.high, .55);
    const p = el / this.total; // acelera conforme o tempo passa (sem revelar quando explode)
    const gap = 520 - 300 * Math.min(1, p * 1.2) + rand(-20, 20);
    this.to = setTimeout(() => this.tick(), gap);
  },
  boom() {
    this.running = false;
    audio.playSynth('explosao');
    if (navigator.vibrate) navigator.vibrate([400, 100, 300]);
    this.draw('BUM!', 'stop');
  },
  stop(silent) {
    clearTimeout(this.to);
    this.running = false;
    if (silent) this.draw('Pronto', '');
  },
  draw(text, state) {
    $('#bStatus').textContent = text;
    $('#bStatus').dataset.state = state;
    setBtn($('#bGo'), this.running ? 'stop' : 'play', this.running ? 'Parar' : 'Começar');
    $('#bGo').classList.toggle('primary', !this.running);
    $('#bGo').classList.toggle('stop', this.running);
  },
};

/* ---------- Bingo cantado (1 a 75) ---------- */
const bingo = {
  drawn: [], speak: true, busy: false,
  letter(n) { return 'BINGO'[Math.floor((n - 1) / 15)]; },
  async load() {
    const s = await kvGet('bingo', {});
    this.drawn = Array.isArray(s.drawn) ? s.drawn : [];
    this.speak = s.speak !== false;
    $('#bnSpeak').checked = this.speak;
    this.render();
  },
  save() { kvSet('bingo', { drawn: this.drawn, speak: this.speak }); },
  init() {
    const grid = $('#bnBoard');
    for (let r = 0; r < 5; r++) {
      grid.append(h('span', { class: 'bn-l', text: 'BINGO'[r] }));
      for (let i = 1; i <= 15; i++) { const n = r * 15 + i; grid.append(h('span', { class: 'bn-c', text: String(n), dataset: { n: String(n) } })); }
    }
    $('#bnDraw').onclick = () => this.draw();
    $('#bnRepeat').onclick = () => { const n = this.drawn.at(-1); if (n) this.say(n); };
    $('#bnNew').onclick = () => {
      if (this.drawn.length && !confirm('Começar um bingo novo? Os números sorteados serão apagados.')) return;
      this.drawn = []; this.save(); this.render();
      $('#bnBig').textContent = '—';
    };
    $('#bnSpeak').onchange = () => { this.speak = $('#bnSpeak').checked; this.save(); };
  },
  say(n) { if (this.speak) tts.speak(`${this.letter(n)}, ${n}`, { chime: false, quiet: true }); },
  async draw() {
    if (this.busy) return;
    const left = [];
    for (let n = 1; n <= 75; n++) if (!this.drawn.includes(n)) left.push(n);
    if (!left.length) return toast('Todos os 75 números já saíram!');
    this.busy = true;
    audio.ensure();
    const big = $('#bnBig');
    for (let i = 0; i < 10; i++) { const x = pick(left); big.textContent = this.letter(x) + ' ' + x; audio.tick(i % 2 === 0, .4); await sleep(60 + i * 12); }
    const n = pick(left);
    this.drawn.push(n); this.save();
    big.textContent = this.letter(n) + ' ' + n;
    big.classList.remove('pop'); void big.offsetWidth; big.classList.add('pop');
    this.render();
    this.say(n);
    this.busy = false;
  },
  render() {
    const last = this.drawn.at(-1);
    $$('#bnBoard .bn-c').forEach(c => {
      const n = +c.dataset.n;
      c.classList.toggle('on', this.drawn.includes(n));
      c.classList.toggle('last', n === last);
    });
    $('#bnCount').textContent = this.drawn.length + ' de 75 sorteados';
    if (last && $('#bnBig').textContent === '—') $('#bnBig').textContent = this.letter(last) + ' ' + last;
    $('#bnRecent').textContent = this.drawn.length ? 'Últimos: ' + this.drawn.slice(-6).reverse().map(n => this.letter(n) + n).join(' · ') : '';
  },
};

/* ---------- Tarefas e mímica ---------- */
const DEFAULT_TASKS = [
  'Imitar um macaco', 'Dançar como um robô', 'Cantar parabéns como cantor de ópera', 'Andar como um pinguim',
  'Fazer a pose de uma estátua', 'Imitar um cachorro sem fazer barulho', 'Fingir que está numa montanha-russa',
  'Imitar alguém da festa (sem dizer quem)', 'Contar uma piada', 'Fazer uma careta e segurar por 10 segundos',
  'Escovar os dentes de um leão', 'Ser um chef de cozinha nervoso',
];
const tarefas = {
  list: [], pool: [], secs: 60, speak: false, endAt: 0, iv: null,
  async load() {
    const s = await kvGet('tarefas', {});
    this.list = Array.isArray(s.list) && s.list.length ? s.list : DEFAULT_TASKS.slice();
    this.secs = clamp(+s.secs || 60, 5, 600);
    this.speak = !!s.speak;
    this.pool = [];
    $('#tkList').value = this.list.join('\n');
    $('#tkSecs').value = this.secs;
    $('#tkSpeak').checked = this.speak;
    this.count();
  },
  save() { kvSet('tarefas', { list: this.list, secs: this.secs, speak: this.speak }); },
  count() { $('#tkCount').textContent = this.list.length + (this.list.length === 1 ? ' tarefa' : ' tarefas'); },
  init() {
    $('#tkList').onchange = () => {
      this.list = $('#tkList').value.split('\n').map(s => s.trim()).filter(Boolean);
      this.pool = []; this.save(); this.count();
    };
    $('#tkSecs').onchange = () => { this.secs = clamp(+$('#tkSecs').value || 60, 5, 600); $('#tkSecs').value = this.secs; this.save(); };
    $('#tkSpeak').onchange = () => { this.speak = $('#tkSpeak').checked; this.save(); };
    $('#tkDraw').onclick = () => this.draw();
    $('#tkTime').onclick = () => this.iv ? this.stopTimer(true) : this.startTimer();
  },
  draw() {
    if (!this.list.length) return toast('A lista de tarefas está vazia');
    if (!this.pool.length) this.pool = this.list.slice();
    const i = Math.floor(Math.random() * this.pool.length);
    const t = this.pool.splice(i, 1)[0];
    this.stopTimer(true);
    $('#tkBig').textContent = t;
    $('#tkLeft').textContent = this.pool.length ? 'Faltam ' + this.pool.length + ' sem repetir' : 'Última da lista! A próxima recomeça.';
    if (this.speak) tts.speak(t, { chime: false, quiet: true });
  },
  startTimer() {
    audio.ensure();
    this.endAt = performance.now() + this.secs * 1000;
    let last = null;
    const tick = () => {
      const left = (this.endAt - performance.now()) / 1000;
      const s = Math.ceil(left);
      $('#tkClock').textContent = fmt(left);
      if (s <= 3 && s >= 1 && s !== last) { last = s; audio.beep(880); }
      if (left <= 0) { this.stopTimer(); audio.playSynth('buzina'); $('#tkClock').textContent = 'Tempo!'; if (navigator.vibrate) navigator.vibrate([200, 100, 200]); }
    };
    clearInterval(this.iv);
    this.iv = setInterval(tick, 100); tick();
    setBtn($('#tkTime'), 'stop', 'Parar tempo');
  },
  stopTimer(reset) {
    clearInterval(this.iv); this.iv = null;
    setBtn($('#tkTime'), 'timer', 'Marcar tempo');
    if (reset && $('#tkClock')) $('#tkClock').textContent = fmt(this.secs);
  },
};

Modules.register({
  id: 'jogos', name: 'Jogos', tab: 'Jogos', icon: ICONS.jogos,
  desc: 'Dança das cadeiras, batata quente, bingo cantado e tarefas/mímica.',
  html: `
    <div class="tabs" id="gTabs" role="tablist" aria-label="Jogos"></div>

    <div class="card" id="g-danca">
      <h2 class="sr-only">Dança das cadeiras</h2>
      <div class="big-display" id="dStatus">Pronto</div>
      <div class="btn-row center"><button class="btn primary big grow" id="dGo" type="button">${ic('play')}<span>Tocar rodada</span></button></div>
      <p class="hint">${ic('info')}<span>O Painel não controla o Spotify. Use um som da mesa (dá para carregar uma música em Mesa de sons → "Arquivo"). Ele toca em loop e para sozinho num momento sorteado.</span></p>
      <label class="field">Som ou música <select id="dPad"></select></label>
      <div class="two">
        <label class="field">Parar depois de, no mínimo (s) <input type="number" id="dMin" min="1" max="3600" inputmode="numeric"></label>
        <label class="field">No máximo (s) <input type="number" id="dMax" min="1" max="3600" inputmode="numeric"></label>
      </div>
      <label class="check"><input type="checkbox" id="dWhistle"> Som de "errou" quando parar</label>
    </div>

    <div class="card" id="g-batata" hidden>
      <h2 class="sr-only">Batata quente</h2>
      <div class="big-display" id="bStatus">Pronto</div>
      <div class="btn-row center"><button class="btn primary big grow" id="bGo" type="button">${ic('play')}<span>Começar</span></button></div>
      <p class="muted">O tique-taque acelera e explode num momento sorteado. Quem estiver com a batata sai.</p>
      <div class="two">
        <label class="field">Explodir depois de, no mínimo (s) <input type="number" id="bMin" min="1" max="3600" inputmode="numeric"></label>
        <label class="field">No máximo (s) <input type="number" id="bMax" min="1" max="3600" inputmode="numeric"></label>
      </div>
    </div>

    <div class="card" id="g-bingo" hidden>
      <h2 class="sr-only">Bingo cantado</h2>
      <div class="big-display" id="bnBig">—</div>
      <p class="muted center" id="bnCount"></p>
      <div class="btn-row center">
        <button class="btn primary big grow" id="bnDraw" type="button">${ic('jogos')}<span>Sortear número</span></button>
        <button class="btn big" id="bnRepeat" type="button">${ic('repeat')}<span>Repetir</span></button>
      </div>
      <p class="muted small center" id="bnRecent"></p>
      <div class="bn-board" id="bnBoard" aria-label="Números sorteados"></div>
      <label class="check"><input type="checkbox" id="bnSpeak"> Locutor fala o número</label>
      <div class="btn-row"><button class="btn danger" id="bnNew" type="button">Novo bingo (apaga os números)</button></div>
    </div>

    <div class="card" id="g-tarefas" hidden>
      <h2 class="sr-only">Tarefas e mímica</h2>
      <div class="big-display task" id="tkBig">Toque em "Sortear tarefa"</div>
      <p class="muted small center" id="tkLeft"></p>
      <div class="timer-display small-t" id="tkClock">01:00</div>
      <div class="btn-row center">
        <button class="btn primary big grow" id="tkDraw" type="button">${ic('jogos')}<span>Sortear tarefa</span></button>
        <button class="btn big" id="tkTime" type="button">${ic('timer')}<span>Marcar tempo</span></button>
      </div>
      <div class="two">
        <label class="field">Tempo (s) <input type="number" id="tkSecs" min="5" max="600" inputmode="numeric"></label>
        <label class="check"><input type="checkbox" id="tkSpeak"> Falar a tarefa</label>
      </div>
      <p class="muted small">Na mímica, deixe "falar a tarefa" desligado e mostre a tela só para quem vai fazer.</p>
      <label class="field lock-hide">Lista (uma por linha) · <span id="tkCount"></span>
        <textarea id="tkList" rows="6"></textarea>
      </label>
    </div>`,
  async init() {
    await jogos.load();
    const tabs = $('#gTabs');
    for (const g of GAMES) tabs.append(h('button', { class: 'tab', type: 'button', role: 'tab', text: g.label, dataset: { g: g.id }, onclick: () => jogos.setGame(g.id) }));
    danca.init(); batata.init(); bingo.init(); tarefas.init();
    await bingo.load();
    await tarefas.load();
    $('#tkClock').textContent = fmt(tarefas.secs);
    jogos.setGame(GAMES.some(g => g.id === jogos.cfg.game) ? jogos.cfg.game : 'danca');
    bus.on('pads', () => danca.fill());
    bus.on('stopall', () => jogos.stopAll());
    bus.on('voices', () => { if (danca.playing && danca.voice && !audio.voices.has(danca.voice)) { danca.playing = false; danca.voice = null; clearTimeout(danca.to); danca.draw('Pronto', ''); } });
    bus.on('data', async () => { await tarefas.load(); });
  },
});
