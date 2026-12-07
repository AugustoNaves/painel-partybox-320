'use strict';
/* Módulo: Cronômetro — contagem regressiva simples e treino intervalado. */

const timer = {
  total: 60, left: 60, endAt: 0, running: false, iv: null, lastBeep: null,
  init() {
    this.total = this.left = settings.timer.last || 60;
    $('#tBeeps').checked = settings.timer.beeps;
    $('#tBeeps').onchange = () => { settings.timer.beeps = $('#tBeeps').checked; settings.save(); $('#iBeeps').checked = settings.timer.beeps; };
    $('#tEnd').onchange = () => { settings.timer.endPad = $('#tEnd').value; settings.save(); };
    $$('#tPresets button').forEach(b => b.onclick = () => this.set(+b.dataset.s));
    const fromInputs = () => this.set(clamp(+$('#tMin').value || 0, 0, 99) * 60 + clamp(+$('#tSec').value || 0, 0, 59));
    $('#tMin').onchange = fromInputs; $('#tSec').onchange = fromInputs;
    $('#tStart').onclick = () => this.running ? this.pause() : this.start();
    $('#tReset').onclick = () => this.reset();
    this.draw();
  },
  renderEnd() { fillPadSelect($('#tEnd'), settings.timer.endPad, 'Nenhum (só bipe)'); },
  set(sec) {
    if (this.running) this.pause();
    sec = Math.max(1, sec);
    this.total = this.left = sec;
    settings.timer.last = sec; settings.save();
    $('#tDisplay').classList.remove('done');
    this.draw();
  },
  start() {
    audio.ensure();
    if (this.left <= 0) this.left = this.total;
    this.endAt = performance.now() + this.left * 1000;
    this.running = true; this.lastBeep = null;
    $('#tDisplay').classList.remove('done');
    clearInterval(this.iv);
    this.iv = setInterval(() => this.tick(), 100);
    this.draw();
  },
  pause() {
    if (!this.running) return;
    this.left = Math.max(0, (this.endAt - performance.now()) / 1000);
    this.running = false; clearInterval(this.iv);
    this.draw();
  },
  reset() {
    this.running = false; clearInterval(this.iv);
    this.left = this.total; this.lastBeep = null;
    $('#tDisplay').classList.remove('done');
    this.draw();
  },
  tick() {
    this.left = (this.endAt - performance.now()) / 1000;
    const s = Math.ceil(this.left);
    if (settings.timer.beeps && s >= 1 && s <= 3 && s !== this.lastBeep && this.left > 0) { this.lastBeep = s; audio.beep(880); }
    if (this.left <= 0) {
      this.left = 0; this.running = false; clearInterval(this.iv);
      const p = padById(settings.timer.endPad);
      if (p) audio.play(p); else audio.beep(1760, .7);
      $('#tDisplay').classList.add('done');
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    }
    this.draw();
  },
  draw() {
    $('#tDisplay').textContent = fmt(this.left);
    $('#tDisplay').classList.toggle('urgent', this.running && this.left <= 5);
    $('#tBar').style.transform = `scaleX(${this.total ? clamp(this.left / this.total, 0, 1) : 0})`;
    setBtn($('#tStart'), this.running ? 'pause' : 'play', this.running ? 'Pausar' : (this.left < this.total && this.left > 0 ? 'Continuar' : 'Iniciar'));
    if (document.activeElement !== $('#tMin') && document.activeElement !== $('#tSec')) {
      $('#tMin').value = Math.floor(this.total / 60);
      $('#tSec').value = this.total % 60;
    }
  },
};

/* ---------- Treino intervalado: esforço / descanso × rodadas ---------- */
const interval = {
  segs: [], i: -1, left: 0, endAt: 0, running: false, iv: null, lastBeep: null,
  LABEL: { prep: 'Preparar', work: 'Esforço', rest: 'Descanso', done: 'Fim!' },
  init() {
    const t = settings.timer;
    $('#iWork').value = t.work; $('#iRest').value = t.rest; $('#iRounds').value = t.rounds;
    $('#iCue').value = t.cue; $('#iBeeps').checked = t.beeps;
    const read = () => {
      t.work = clamp(Math.round(+$('#iWork').value || 0), 1, 3600);
      t.rest = clamp(Math.round(+$('#iRest').value || 0), 0, 3600);
      t.rounds = clamp(Math.round(+$('#iRounds').value || 0), 1, 99);
      settings.save();
      if (!this.running && this.i < 0) this.draw();
    };
    $('#iWork').onchange = $('#iRest').onchange = $('#iRounds').onchange = read;
    $('#iCue').onchange = () => { t.cue = $('#iCue').value; settings.save(); };
    $('#iBeeps').onchange = () => { t.beeps = $('#iBeeps').checked; settings.save(); $('#tBeeps').checked = t.beeps; };
    $('#iStart').onclick = () => this.running ? this.pause() : this.start();
    $('#iReset').onclick = () => this.reset();
    this.draw();
  },
  build() {
    const t = settings.timer;
    const segs = [{ k: 'prep', s: 5, r: 1 }];
    for (let r = 1; r <= t.rounds; r++) {
      segs.push({ k: 'work', s: t.work, r });
      if (r < t.rounds && t.rest > 0) segs.push({ k: 'rest', s: t.rest, r });
    }
    return segs;
  },
  totalTime() { const t = settings.timer; return t.rounds * t.work + (t.rounds - 1) * t.rest; },
  start() {
    audio.ensure();
    if (this.i < 0 || this.i >= this.segs.length) { this.segs = this.build(); this.enter(0); }
    else this.endAt = performance.now() + this.left * 1000;
    this.running = true;
    clearInterval(this.iv);
    this.iv = setInterval(() => this.tick(), 100);
    this.draw();
  },
  pause() {
    if (!this.running) return;
    this.left = Math.max(0, (this.endAt - performance.now()) / 1000);
    this.running = false; clearInterval(this.iv);
    this.draw();
  },
  reset() {
    this.running = false; clearInterval(this.iv);
    this.i = -1; this.left = 0; this.lastBeep = null;
    $('#iDisplay').classList.remove('done');
    this.draw();
  },
  enter(i) {
    this.i = i; this.lastBeep = null;
    const seg = this.segs[i];
    this.left = seg.s;
    this.endAt = performance.now() + seg.s * 1000;
    this.announce(seg);
  },
  announce(seg) {
    const voice = settings.timer.cue === 'voice' && tts.supported;
    const R = settings.timer.rounds;
    if (seg.k === 'prep') {
      if (voice) tts.speak('Preparar. O treino vai começar.', { chime: false, quiet: true });
    } else if (seg.k === 'work') {
      if (voice) tts.speak(seg.r === R && R > 1 ? 'Última rodada! Vai!' : `Rodada ${seg.r} de ${R}. Vai!`, { chime: false, quiet: true });
      else { audio.beep(1320, .45, .4); }
    } else if (seg.k === 'rest') {
      if (voice) tts.speak('Descanso.', { chime: false, quiet: true });
      else { audio.beep(660, .18); setTimeout(() => audio.beep(660, .18), 260); }
    }
  },
  finish() {
    this.running = false; clearInterval(this.iv);
    this.i = this.segs.length; this.left = 0;
    $('#iDisplay').classList.add('done');
    if (settings.timer.cue === 'voice' && tts.supported) tts.speak('Treino concluído! Mandou bem, {nome}!', { chime: false, quiet: true });
    else { audio.beep(1760, .8, .4); }
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
  },
  tick() {
    this.left = (this.endAt - performance.now()) / 1000;
    const s = Math.ceil(this.left);
    if (settings.timer.beeps && s >= 1 && s <= 3 && s !== this.lastBeep && this.left > 0) { this.lastBeep = s; audio.beep(880, .1, .3); }
    if (this.left <= 0) {
      if (this.i + 1 < this.segs.length) this.enter(this.i + 1);
      else this.finish();
    }
    this.draw();
  },
  draw() {
    const t = settings.timer;
    const seg = this.segs[this.i];
    const idle = this.i < 0;
    const done = this.i >= this.segs.length && this.segs.length;
    $('#iPhase').textContent = idle ? 'Pronto' : done ? this.LABEL.done : this.LABEL[seg.k];
    $('#iPhase').dataset.k = idle ? '' : done ? 'done' : seg.k;
    $('#iDisplay').textContent = fmt(idle ? t.work : this.left);
    $('#iDisplay').classList.toggle('urgent', this.running && this.left <= 3);
    $('#iRound').textContent = idle ? `${t.rounds} rodadas · total ${fmt(this.totalTime())}`
      : done ? `${t.rounds} rodadas concluídas` : seg.k === 'prep' ? 'Começa em instantes' : `Rodada ${seg.r} de ${t.rounds}`;
    $('#iBar').style.transform = `scaleX(${!idle && !done && seg ? clamp(this.left / seg.s, 0, 1) : (done ? 0 : 1)})`;
    setBtn($('#iStart'), this.running ? 'pause' : 'play', this.running ? 'Pausar' : (!idle && !done ? 'Continuar' : 'Iniciar treino'));
    $$('#iCfg input, #iCfg select').forEach(e => e.disabled = this.running);
  },
};

function setTimerMode(mode) {
  settings.timer.mode = mode; settings.save();
  $$('#tModes .tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
  $('#tSimple').hidden = mode !== 'simple';
  $('#tInterval').hidden = mode !== 'interval';
}

Modules.register({
  id: 'timer', name: 'Cronômetro', tab: 'Timer', icon: ICONS.timer,
  desc: 'Contagem regressiva para jogos e treino intervalado (esforço, descanso e rodadas).',
  html: `
    <div class="tabs" id="tModes" role="tablist" aria-label="Modo do cronômetro">
      <button class="tab" type="button" role="tab" data-mode="simple">Cronômetro</button>
      <button class="tab" type="button" role="tab" data-mode="interval">Treino intervalado</button>
    </div>
    <div class="card timer-card" id="tSimple">
      <h2 class="sr-only">Cronômetro</h2>
      <div class="timer-display" id="tDisplay">01:00</div>
      <div class="tbar"><span id="tBar"></span></div>
      <div class="btn-row">
        <button class="btn primary big grow" id="tStart" type="button">${ic('play')}<span>Iniciar</span></button>
        <button class="btn big" id="tReset" type="button">${ic('reset')}<span>Zerar</span></button>
      </div>
      <div class="presets" id="tPresets">
        <button class="chip" data-s="10" type="button">10 s</button>
        <button class="chip" data-s="30" type="button">30 s</button>
        <button class="chip" data-s="60" type="button">1 min</button>
        <button class="chip" data-s="180" type="button">3 min</button>
        <button class="chip" data-s="300" type="button">5 min</button>
        <button class="chip" data-s="600" type="button">10 min</button>
      </div>
      <div class="two">
        <label class="field">Minutos <input type="number" id="tMin" min="0" max="99" inputmode="numeric"></label>
        <label class="field">Segundos <input type="number" id="tSec" min="0" max="59" inputmode="numeric"></label>
      </div>
      <label class="field">Som no final <select id="tEnd"></select></label>
      <label class="check"><input type="checkbox" id="tBeeps"> Bipes nos últimos 3 segundos</label>
    </div>
    <div class="card timer-card" id="tInterval" hidden>
      <h2 class="sr-only">Treino intervalado</h2>
      <p class="phase" id="iPhase">Pronto</p>
      <div class="timer-display" id="iDisplay">00:30</div>
      <div class="tbar"><span id="iBar"></span></div>
      <p class="muted center" id="iRound"></p>
      <div class="btn-row">
        <button class="btn primary big grow" id="iStart" type="button">${ic('play')}<span>Iniciar treino</span></button>
        <button class="btn big" id="iReset" type="button">${ic('reset')}<span>Zerar</span></button>
      </div>
      <div id="iCfg" class="stack">
        <div class="two">
          <label class="field">Esforço (s) <input type="number" id="iWork" min="1" max="3600" inputmode="numeric"></label>
          <label class="field">Descanso (s) <input type="number" id="iRest" min="0" max="3600" inputmode="numeric"></label>
          <label class="field">Rodadas <input type="number" id="iRounds" min="1" max="99" inputmode="numeric"></label>
        </div>
        <label class="field">Aviso na troca
          <select id="iCue">
            <option value="voice">Voz ("Rodada 2 de 8. Vai!", "Descanso")</option>
            <option value="beep">Só bipe</option>
          </select>
        </label>
        <label class="check"><input type="checkbox" id="iBeeps"> Bipes nos últimos 3 segundos de cada fase</label>
      </div>
    </div>`,
  init() {
    timer.init();
    interval.init();
    $$('#tModes .tab').forEach(b => b.onclick = () => setTimerMode(b.dataset.mode));
    setTimerMode(settings.timer.mode === 'interval' ? 'interval' : 'simple');
    timer.renderEnd();
    bus.on('pads', () => timer.renderEnd());
  },
});
