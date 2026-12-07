'use strict';
/* Módulo: Mesa de sons — grade de botões, editor (com corte de trecho),
   arquivos e gravação pelo microfone. */

const board = {
  editMode: false,

  /* itens da grade: sons + sequências marcadas para aparecer na mesa */
  items() {
    const list = sorted();
    if (Modules.on('sequencias') && typeof Seq !== 'undefined') {
      for (const s of Seq.items) if (s.onBoard !== false) list.push({
        id: 'seq:' + s.id, name: s.name, emoji: s.emoji || '▶️', color: s.color || COLORS[1], cat: 'Sequências', seq: s,
      });
    }
    return list;
  },
  categories() { return ['Todos', ...new Set(this.items().map(catOf))]; },
  visible() { return this.items().filter(p => settings.cat === 'Todos' || catOf(p) === settings.cat); },
  visiblePads() { return this.visible().filter(p => !p.seq); },

  trigger(item) {
    if (item.seq) Seq.toggle(item.seq.id);
    else audio.play(item);
  },

  renderTabs() {
    const cats = this.categories();
    if (!cats.includes(settings.cat)) settings.cat = 'Todos';
    const tabs = $('#tabs');
    tabs.innerHTML = '';
    for (const c of cats) {
      tabs.append(h('button', {
        class: 'tab', type: 'button', role: 'tab', text: c, 'aria-selected': String(c === settings.cat),
        onclick: () => { settings.cat = c; settings.save(); this.renderTabs(); this.renderGrid(); },
      }));
    }
    $('#catList').innerHTML = '';
    for (const c of new Set(sorted().map(catOf))) $('#catList').append(h('option', { value: c }));
  },
  renderGrid() {
    const grid = $('#grid');
    grid.innerHTML = '';
    const list = this.visible();
    if (!list.length) grid.append(h('div', { class: 'empty', text: isLocked() ? 'Nenhum som nesta categoria.' : 'Nenhum som aqui. Adicione com "Arquivo" ou "Gravar".' }));
    list.forEach((p, i) => {
      const b = h('button', { type: 'button', class: 'pad' + (p.seq ? ' seq' : ''), 'aria-label': p.name },
        h('span', { class: 'emoji', text: p.emoji || '🎵' }),
        h('span', { class: 'name', text: p.name }),
        h('span', { class: 'prog' }));
      b.dataset.id = p.id;
      b.style.setProperty('--c', padColor(p.color));
      if (p.seq) b.append(h('span', { class: 'badge', title: 'Sequência', html: ic('sequencias') }));
      else if (p.loop || p.mode === 'toggle') b.append(h('span', { class: 'badge', title: p.loop ? 'Repete' : 'Liga e desliga', html: ic(p.loop ? 'repeat' : 'pause') }));
      if (i < 10) b.append(h('kbd', { text: String((i + 1) % 10) }));
      grid.append(b);
    });
    this.voicesChanged();
  },
  refresh() { this.renderTabs(); this.renderGrid(); },
  voicesChanged() {
    const active = new Set([...audio.voices].filter(v => !v.stopping).map(v => v.pad.id));
    if (typeof Seq !== 'undefined') for (const id of Seq.running.keys()) active.add('seq:' + id);
    $$('#grid .pad').forEach(el => el.classList.toggle('on', active.has(el.dataset.id)));
    if (audio.voices.size) this.loop();
  },
  loop() {
    if (this._raf) return;
    const step = () => {
      this._raf = null;
      if (!audio.voices.size || !audio.ctx) { $$('#grid .pad').forEach(el => el.style.setProperty('--p', 0)); return; }
      const now = audio.ctx.currentTime;
      const prog = new Map();
      for (const v of audio.voices) {
        if (v.stopping) continue;
        let p = (now - v.start) / v.dur;
        p = v.pad.loop ? p % 1 : clamp(p, 0, 1);
        prog.set(v.pad.id, p);
      }
      $$('#grid .pad').forEach(el => el.style.setProperty('--p', prog.get(el.dataset.id) ?? 0));
      this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  },
  setEdit(on) {
    if (on && isLocked()) return;
    this.editMode = on;
    document.body.classList.toggle('editing', on);
    $('#btnEdit').setAttribute('aria-pressed', String(on));
    setBtn($('#btnEdit'), on ? 'check' : 'edit', on ? 'Concluir' : 'Editar');
    $('#editHint').hidden = !on;
  },
  openItem(item) {
    if (isLocked()) return;
    if (item.seq) { App.show('sequencias'); Seq.edit(item.seq); }
    else editor.open(item);
  },

  /* toque toca, segurar edita */
  setupGrid() {
    const grid = $('#grid');
    let pressTimer = null, suppress = false, startXY = null;
    grid.addEventListener('pointerdown', e => {
      const el = e.target.closest('.pad'); if (!el) return;
      suppress = false; startXY = [e.clientX, e.clientY];
      audio.ensure(); // desbloqueia o áudio já no primeiro toque
      clearTimeout(pressTimer);
      if (isLocked()) return;
      pressTimer = setTimeout(() => {
        suppress = true;
        if (navigator.vibrate) navigator.vibrate(15);
        const p = this.items().find(x => x.id === el.dataset.id); if (p) this.openItem(p);
      }, 550);
    });
    const cancel = () => clearTimeout(pressTimer);
    grid.addEventListener('pointerup', cancel);
    grid.addEventListener('pointercancel', cancel);
    grid.addEventListener('pointermove', e => {
      if (startXY && Math.hypot(e.clientX - startXY[0], e.clientY - startXY[1]) > 10) cancel();
    });
    grid.addEventListener('contextmenu', e => { if (e.target.closest('.pad')) e.preventDefault(); });
    grid.addEventListener('click', e => {
      const el = e.target.closest('.pad'); if (!el) return;
      if (suppress) { suppress = false; return; }
      const p = this.items().find(x => x.id === el.dataset.id); if (!p) return;
      if (this.editMode && !isLocked()) this.openItem(p); else this.trigger(p);
    });
  },
};

/* ---------- Editor de som ---------- */
const editor = {
  pad: null, isNew: false, color: COLORS[0], buf: null, peaks: null,
  init() {
    const picks = $('#emojiPicks');
    for (const em of EMOJIS) picks.append(h('button', { type: 'button', text: em, onclick: () => { $('#pEmoji').value = em; } }));
    const sw = $('#swatches');
    for (const [i, c] of COLORS.entries()) {
      const b = h('button', { type: 'button', style: 'background:' + c, 'aria-label': COLOR_NAMES[i], title: COLOR_NAMES[i], onclick: () => this.setColor(c) });
      b.dataset.c = c; sw.append(b);
    }
    $('#pVol').oninput = () => { $('#pVolOut').textContent = $('#pVol').value + '%'; };
    $('#pRate').oninput = () => { $('#pRateOut').textContent = Number($('#pRate').value).toFixed(2) + '×'; };
    $('#pLoop').onchange = () => { if ($('#pLoop').checked) $('#pMode').value = 'toggle'; };
    $('#pTest').onclick = () => audio.play({ ...this.read(), id: '__test', bufId: audio.bufKey(this.pad), name: 'Teste' });
    $('#pCancel').onclick = () => this.close();
    $('#pLeft').onclick = () => this.move(-1);
    $('#pRight').onclick = () => this.move(1);
    $('#pDelete').onclick = () => this.remove();
    $('#padForm').onsubmit = e => { e.preventDefault(); this.save(); };
    $('#padDlg').addEventListener('close', () => audio.voicesOf('__test').forEach(v => audio.stopVoice(v)));
    // corte de trecho
    $('#pTrimA').oninput = () => this.trimInput('a');
    $('#pTrimB').oninput = () => this.trimInput('b');
    $('#pTrimReset').onclick = () => { $('#pTrimA').value = 0; $('#pTrimB').value = 1000; this.trimInput(); };
    const cv = $('#pWave');
    const fromPointer = e => {
      if (!this.buf) return;
      const r = cv.getBoundingClientRect();
      const x = Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * 1000);
      const a = +$('#pTrimA').value, b = +$('#pTrimB').value;
      if (this._drag == null) this._drag = Math.abs(x - a) <= Math.abs(x - b) ? 'a' : 'b';
      $(this._drag === 'a' ? '#pTrimA' : '#pTrimB').value = x;
      this.trimInput(this._drag);
    };
    cv.addEventListener('pointerdown', e => { this._drag = null; cv.setPointerCapture(e.pointerId); fromPointer(e); });
    cv.addEventListener('pointermove', e => { if (cv.hasPointerCapture(e.pointerId)) fromPointer(e); });
    cv.addEventListener('pointerup', () => { this._drag = null; });
  },
  setColor(c) {
    this.color = c;
    $$('#swatches button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === c)));
  },
  open(pad, isNew = false) {
    if (isLocked()) return;
    this.pad = pad; this.isNew = isNew;
    $('#padTitle').textContent = isNew ? 'Novo som' : 'Editar som';
    $('#pName').value = pad.name || '';
    $('#pEmoji').value = pad.emoji || '🎵';
    $('#pCat').value = pad.cat || '';
    $('#pVol').value = Math.round((pad.vol ?? 1) * 100); $('#pVol').oninput();
    $('#pRate').value = pad.rate ?? 1; $('#pRate').oninput();
    $('#pMode').value = pad.mode || 'restart';
    $('#pLoop').checked = !!pad.loop;
    $('#pFadeIn').value = pad.fadeIn || 0;
    $('#pFadeOut').value = pad.fadeOut || 0;
    this.setColor(padColor(pad.color));
    $('#pDelete').hidden = isNew;
    $('#pLeft').hidden = $('#pRight').hidden = isNew;
    this.buf = null; this.peaks = null;
    $('#pTrimA').value = 0; $('#pTrimB').value = 1000;
    $('#pTrimOut').textContent = 'carregando…';
    $('#padDlg').showModal();
    this.loadWave(pad);
  },
  async loadWave(pad) {
    let buf;
    try { buf = await audio.getBuffer(pad); } catch { $('#pTrimOut').textContent = 'indisponível'; return; }
    if (this.pad !== pad) return;
    this.buf = buf;
    const [a, b] = audio.segment(pad, buf);
    $('#pTrimA').value = Math.round(a / buf.duration * 1000);
    $('#pTrimB').value = Math.round(b / buf.duration * 1000);
    // picos para desenhar a forma de onda
    const N = 300, ch = buf.getChannelData(0), step = Math.max(1, Math.floor(ch.length / N));
    this.peaks = new Float32Array(N);
    let max = 0;
    for (let i = 0; i < N; i++) {
      let m = 0; const s = i * step;
      for (let j = s; j < s + step && j < ch.length; j += 4) m = Math.max(m, Math.abs(ch[j]));
      this.peaks[i] = m; max = Math.max(max, m);
    }
    if (max > 0) for (let i = 0; i < N; i++) this.peaks[i] /= max;
    this.trimInput();
  },
  trimInput(which) {
    const A = $('#pTrimA'), B = $('#pTrimB');
    let a = +A.value, b = +B.value;
    const gap = this.buf ? Math.max(5, Math.ceil(50 / this.buf.duration)) : 5; // pelo menos ~0,05 s
    if (b - a < gap) {
      if (which === 'a') a = Math.max(0, b - gap); else b = Math.min(1000, a + gap);
      if (b - a < gap) a = Math.max(0, b - gap);
      A.value = a; B.value = b;
    }
    paintRange(A); paintRange(B);
    this.drawWave();
    if (!this.buf) return;
    const d = this.buf.duration, s = a / 1000 * d, e = b / 1000 * d;
    $('#pTrimOut').textContent = (a === 0 && b === 1000) ? 'som inteiro · ' + secs(d) : secs(s) + ' → ' + secs(e) + ' · ' + secs(e - s);
  },
  drawWave() {
    const cv = $('#pWave');
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(cv.clientWidth * dpr)), H = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, W, H);
    if (!this.peaks) return;
    const a = +$('#pTrimA').value / 1000, b = +$('#pTrimB').value / 1000;
    const N = this.peaks.length, bw = W / N;
    for (let i = 0; i < N; i++) {
      const x = i * bw, f = (i + .5) / N;
      const hh = Math.max(1, this.peaks[i] * (H * .44));
      g.fillStyle = f >= a && f <= b ? this.color : 'rgba(168,162,154,.3)';
      g.fillRect(x, H / 2 - hh, Math.max(1, bw - .5), hh * 2);
    }
    g.fillStyle = '#f4f1ec';
    for (const m of [a, b]) g.fillRect(Math.min(W - 2 * dpr, m * W), 0, 2 * dpr, H);
  },
  read() {
    const num = (sel, a, b) => clamp(parseFloat($(sel).value) || 0, a, b);
    const out = {
      ...this.pad,
      name: $('#pName').value.trim() || 'Sem nome',
      emoji: Array.from($('#pEmoji').value.trim()).slice(0, 2).join('') || '🎵',
      cat: $('#pCat').value.trim() || 'Geral',
      color: this.color,
      vol: num('#pVol', 0, 150) / 100,
      rate: num('#pRate', .5, 2) || 1,
      mode: $('#pMode').value,
      loop: $('#pLoop').checked,
      fadeIn: num('#pFadeIn', 0, 10),
      fadeOut: num('#pFadeOut', 0, 10),
    };
    if (this.buf) {
      const d = this.buf.duration, a = +$('#pTrimA').value, b = +$('#pTrimB').value;
      out.trimStart = a > 0 ? Math.round(a / 1000 * d * 1000) / 1000 : 0;
      out.trimEnd = b < 1000 ? Math.round(b / 1000 * d * 1000) / 1000 : 0;
    }
    return out;
  },
  async save() {
    const p = this.read();
    if (this.isNew) p.order = nextOrder();
    const i = pads.findIndex(x => x.id === p.id);
    if (i >= 0) pads[i] = p; else pads.push(p);
    await savePad(p);
    this.close();
    if (this.isNew && settings.cat !== 'Todos' && catOf(p) !== settings.cat) settings.cat = catOf(p);
    board.refresh();
    toast(this.isNew ? 'Som adicionado' : 'Salvo');
  },
  async move(dir) {
    const list = board.visiblePads();
    const i = list.findIndex(p => p.id === this.pad.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    // normaliza a ordem global e troca os dois
    const all = sorted(); all.forEach((p, k) => p.order = k);
    const a = list[i], b = list[j];
    [a.order, b.order] = [b.order, a.order];
    for (const p of all) await savePad(p);
    this.pad = { ...this.pad, order: a.order };
    board.renderGrid();
  },
  async remove() {
    if (!confirm('Excluir "' + this.pad.name + '"?')) return;
    audio.voicesOf(this.pad.id).forEach(v => audio.stopVoice(v));
    pads = pads.filter(p => p.id !== this.pad.id);
    audio.buffers.delete(this.pad.id);
    try { await store.delPad(this.pad.id); } catch { }
    bus.emit('pads');
    this.close();
    board.refresh();
    toast('Som excluído');
  },
  close() { if ($('#padDlg').open) $('#padDlg').close(); },
};

/* ---------- Adicionar arquivos ---------- */
function baseName(n) { return n.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'Som'; }
async function addFiles(files) {
  const list = [...files];
  if (!list.length) return;
  const created = [];
  const cat = settings.cat !== 'Todos' && settings.cat !== 'Sequências' ? settings.cat : 'Meus sons';
  for (const f of list) {
    if (f.size > 40 * 1024 * 1024) { toast('"' + f.name + '" é grande demais (máx. 40 MB)'); continue; }
    const data = await f.arrayBuffer();
    try { await audio.decode(data); }
    catch { toast('Formato não suportado: ' + f.name); continue; }
    created.push({
      id: uid(), name: baseName(f.name), emoji: '🎵', color: COLORS[(pads.length + created.length) % COLORS.length], cat,
      vol: 1, rate: 1, mode: 'restart', loop: false, fadeIn: 0, fadeOut: 0,
      src: { type: 'data', data, mime: f.type || '' }, order: 0,
    });
  }
  if (created.length === 1) { editor.open(created[0], true); return; }
  for (const p of created) { p.order = nextOrder(); pads.push(p); await savePad(p); }
  if (created.length) {
    settings.cat = cat; settings.save();
    board.refresh();
    toast(created.length + ' sons adicionados. Segure um som para editar.');
  }
}

/* ---------- Gravação pelo microfone ---------- */
const recorder = {
  mr: null, stream: null, chunks: [], t0: 0, iv: null, raf: null, analyser: null,
  init() {
    $('#btnRec').onclick = () => this.openDlg();
    $('#recBtn').onclick = () => this.mr ? this.stop() : this.start();
    $('#recCancel').onclick = () => this.cancel();
    $('#recDlg').addEventListener('cancel', e => { e.preventDefault(); this.cancel(); });
  },
  openDlg() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      toast('Este navegador não grava áudio. Use "Arquivo".'); return;
    }
    $('#recTime').textContent = '00:00';
    $('#recMeter').style.width = '0';
    $('#recMsg').textContent = 'Toque em Gravar e fale perto do microfone.';
    setBtn($('#recBtn'), 'rec', 'Gravar'); $('#recBtn').classList.remove('recording');
    $('#recDlg').showModal();
  },
  async start() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    } catch {
      $('#recMsg').textContent = 'Sem acesso ao microfone. Libere a permissão nas configurações do navegador.'; return;
    }
    const types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'];
    const mime = types.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    this.mr = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    this.chunks = [];
    this.mr.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data); };
    this.mr.start();
    this.t0 = performance.now();
    this.iv = setInterval(() => {
      const s = (performance.now() - this.t0) / 1000;
      $('#recTime').textContent = fmt(Math.floor(s));
      if (s > 300) this.stop();
    }, 200);
    const ctx = audio.ensure();
    const srcNode = ctx.createMediaStreamSource(this.stream);
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 512;
    srcNode.connect(this.analyser);
    const data = new Uint8Array(this.analyser.fftSize);
    const draw = () => {
      if (!this.analyser) return;
      this.analyser.getByteTimeDomainData(data);
      let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      $('#recMeter').style.width = Math.min(100, peak / 128 * 140) + '%';
      this.raf = requestAnimationFrame(draw);
    };
    draw();
    setBtn($('#recBtn'), 'stop', 'Parar e usar'); $('#recBtn').classList.add('recording');
    $('#recMsg').textContent = 'Gravando… (até 5 min)';
  },
  cleanup() {
    clearInterval(this.iv); cancelAnimationFrame(this.raf);
    this.analyser = null;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
  },
  stop() {
    const mr = this.mr; if (!mr) return;
    this.mr = null;
    mr.onstop = async () => {
      this.cleanup();
      const blob = new Blob(this.chunks, { type: mr.mimeType || 'audio/webm' });
      $('#recDlg').close();
      if (!blob.size) { toast('Nada foi gravado'); return; }
      const data = await blob.arrayBuffer();
      try { await audio.decode(data); } catch { toast('Não consegui ler a gravação'); return; }
      const n = pads.filter(p => p.name.startsWith('Gravação')).length + 1;
      editor.open({
        id: uid(), name: 'Gravação ' + n, emoji: '🎤', color: COLORS[0],
        cat: settings.cat !== 'Todos' && settings.cat !== 'Sequências' ? settings.cat : 'Meus sons',
        vol: 1, rate: 1, mode: 'restart', loop: false, fadeIn: 0, fadeOut: 0,
        src: { type: 'data', data, mime: blob.type }, order: 0,
      }, true);
    };
    mr.stop();
  },
  cancel() {
    if (this.mr) { this.mr.onstop = null; try { this.mr.stop(); } catch { } this.mr = null; }
    this.cleanup();
    if ($('#recDlg').open) $('#recDlg').close();
  },
};

Modules.register({
  id: 'sons', name: 'Mesa de sons', tab: 'Sons', icon: ICONS.sons,
  desc: 'Botões de efeito, seus arquivos e gravações, com corte de trecho.',
  html: `
    <div class="tabs" id="tabs" role="tablist" aria-label="Categorias"></div>
    <div class="actions">
      <button class="chip lock-hide" id="btnAdd" type="button">${ic('plus')}<span>Arquivo</span></button>
      <button class="chip lock-hide" id="btnRec" type="button">${ic('rec', 'rec-dot')}<span>Gravar</span></button>
      <button class="chip" id="btnRandom" type="button">${ic('shuffle')}<span>Aleatório</span></button>
      <button class="chip lock-hide" id="btnEdit" type="button" aria-pressed="false">${ic('edit')}<span>Editar</span></button>
    </div>
    <p class="hint" id="editHint" hidden>${ic('info')}<span>Toque num som para editar. Fora deste modo, segure o som por meio segundo.</span></p>
    <div class="grid" id="grid"></div>
    <input type="file" id="fileIn" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac" multiple hidden>

    <dialog id="padDlg">
      <form method="dialog" id="padForm">
        <h2 id="padTitle">Editar som</h2>
        <div class="two">
          <label class="field grow">Nome <input id="pName" maxlength="40" required></label>
          <label class="field emoji-f">Emoji <input id="pEmoji" maxlength="8"></label>
        </div>
        <div class="emoji-picks" id="emojiPicks"></div>
        <div class="field">Cor <div class="swatches" id="swatches"></div></div>
        <label class="field">Categoria <input id="pCat" list="catList" maxlength="24"></label>
        <datalist id="catList"></datalist>
        <div class="field">Trecho <span class="val" id="pTrimOut"></span>
          <canvas id="pWave" class="wave" aria-label="Forma de onda: toque ou arraste para marcar início e fim"></canvas>
          <div class="two">
            <label class="field">Início <input type="range" id="pTrimA" min="0" max="1000" step="1" value="0"></label>
            <label class="field">Fim <input type="range" id="pTrimB" min="0" max="1000" step="1" value="1000"></label>
          </div>
          <div class="btn-row"><button class="chip" type="button" id="pTrimReset">${ic('reset')}<span>Usar o som inteiro</span></button></div>
        </div>
        <label class="field">Volume <span class="val" id="pVolOut"></span><input type="range" id="pVol" min="0" max="150" step="5"></label>
        <label class="field">Velocidade e tom <span class="val" id="pRateOut"></span><input type="range" id="pRate" min="0.5" max="2" step="0.05"></label>
        <label class="field">Ao tocar de novo
          <select id="pMode">
            <option value="restart">Recomeça do início</option>
            <option value="overlap">Toca outro por cima</option>
            <option value="toggle">Para (liga/desliga)</option>
          </select>
        </label>
        <label class="check"><input type="checkbox" id="pLoop"> Repetir sem parar (loop)</label>
        <div class="two">
          <label class="field">Entrada suave (s) <input type="number" id="pFadeIn" min="0" max="10" step="0.1" inputmode="decimal"></label>
          <label class="field">Saída suave (s) <input type="number" id="pFadeOut" min="0" max="10" step="0.1" inputmode="decimal"></label>
        </div>
        <div class="btn-row">
          <button class="btn" type="button" id="pTest">${ic('play')}<span>Testar</span></button>
          <span class="sp"></span>
          <button class="btn icon-only" type="button" id="pLeft" title="Mover para trás na mesa" aria-label="Mover para trás na mesa">${ic('left')}</button>
          <button class="btn icon-only" type="button" id="pRight" title="Mover para frente na mesa" aria-label="Mover para frente na mesa">${ic('right')}</button>
        </div>
        <div class="btn-row end">
          <button class="btn danger" type="button" id="pDelete">Excluir som</button>
          <span class="sp"></span>
          <button class="btn" value="cancel" type="button" id="pCancel">Cancelar</button>
          <button class="btn primary" type="submit" id="pSave">Salvar</button>
        </div>
      </form>
    </dialog>

    <dialog id="recDlg">
      <div class="rec">
        <h2>Gravar som</h2>
        <div class="rec-time" id="recTime">00:00</div>
        <div class="meter"><span id="recMeter"></span></div>
        <p class="muted small" id="recMsg">Toque em Gravar e fale perto do microfone.</p>
        <div class="btn-row center">
          <button class="btn rec-btn big" id="recBtn" type="button">${ic('rec')}<span>Gravar</span></button>
          <button class="btn" id="recCancel" type="button">Cancelar</button>
        </div>
      </div>
    </dialog>`,
  init() {
    board.setupGrid();
    editor.init();
    recorder.init();
    $('#btnAdd').onclick = () => $('#fileIn').click();
    $('#fileIn').onchange = async e => { await addFiles(e.target.files); e.target.value = ''; };
    $('#btnEdit').onclick = () => board.setEdit(!board.editMode);
    $('#btnRandom').onclick = () => {
      const list = board.visiblePads(); if (!list.length) return;
      const p = pick(list);
      audio.play(p);
      $(`#grid .pad[data-id="${CSS.escape(p.id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    // arrastar arquivos (computador)
    document.addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    document.addEventListener('drop', e => {
      if (!e.dataTransfer?.files?.length || isLocked()) return;
      e.preventDefault();
      if (Modules.on('sons')) App.show('sons');
      addFiles(e.dataTransfer.files);
    });
    // teclado: 1–9 e 0 tocam os 10 primeiros botões da aba
    document.addEventListener('keydown', e => {
      if (App.view !== 'sons') return;
      if (e.target.closest('input, textarea, select') || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        const p = board.visible()[e.key === '0' ? 9 : +e.key - 1];
        if (p) { e.preventDefault(); board.trigger(p); }
      }
    });
    bus.on('voices', () => board.voicesChanged());
    bus.on('seq', () => board.voicesChanged());
    bus.on('seqlist', () => board.refresh());
    bus.on('modules', () => board.refresh());
    bus.on('lock', on => { if (on) { board.setEdit(false); editor.close(); } });
    window.addEventListener('resize', () => { if ($('#padDlg').open) editor.drawWave(); });
    board.refresh();
  },
});
