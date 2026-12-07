'use strict';
/* Módulo: Sequências — um botão executa passos em ordem: tocar um som, falar um texto, pausa. */

const DEFAULT_SEQS = () => [{
  id: 'entrada-triunfal', name: 'Entrada triunfal', emoji: '🥁', color: '#e11d48', onBoard: true,
  steps: [
    { type: 'sound', padId: 'syn-rufar', wait: true },
    { type: 'say', text: 'Com vocês, {nome}!' },
    { type: 'sound', padId: 'syn-aplausos', wait: false },
  ],
}];

const Seq = {
  items: [], running: new Map(),

  async load() {
    let list = await kvGet('sequences', null);
    if (!Array.isArray(list)) { list = DEFAULT_SEQS(); await kvSet('sequences', list); }
    this.items = list;
    this.render();
    bus.emit('seqlist');
  },
  save() { kvSet('sequences', this.items); bus.emit('seqlist'); this.render(); },
  byId(id) { return this.items.find(s => s.id === id); },
  isRunning(id) { return this.running.has(id); },

  toggle(id) { if (this.running.has(id)) this.stop(id); else { const s = this.byId(id); if (s) this.run(s); } },
  async run(s) {
    if (this.running.has(s.id)) return;
    audio.ensure();
    const tok = { cancelled: false, step: 0, voice: null, speaking: false };
    tok.stopped = new Promise(r => { tok.fire = r; });
    this.running.set(s.id, tok);
    bus.emit('seq');
    try {
      for (let i = 0; i < s.steps.length; i++) {
        if (tok.cancelled) break;
        const st = s.steps[i];
        tok.step = i; bus.emit('seq');
        if (st.type === 'sound') {
          const p = resolvePad(st.padId);
          if (!p) continue;
          const v = await audio.play({ ...p, mode: p.mode === 'toggle' ? 'restart' : p.mode });
          tok.voice = v;
          if (v && st.wait !== false && !p.loop) await Promise.race([v.done, tok.stopped]);
        } else if (st.type === 'say') {
          tok.speaking = true;
          await Promise.race([tts.speak(st.text, { chime: !!st.chime, quiet: true }), tok.stopped]);
          tok.speaking = false;
        } else if (st.type === 'wait') {
          await Promise.race([sleep(clamp(+st.sec || 0, 0, 600) * 1000), tok.stopped]);
        }
      }
    } catch (e) { console.error(e); }
    if (this.running.get(s.id) === tok) this.running.delete(s.id);
    bus.emit('seq');
  },
  stop(id) {
    const tok = this.running.get(id); if (!tok) return;
    tok.cancelled = true; tok.fire();
    if (tok.voice) audio.stopVoice(tok.voice, .15);
    if (tok.speaking) tts.cancel();
    this.running.delete(id);
    bus.emit('seq');
  },
  stopAll() { for (const id of [...this.running.keys()]) this.stop(id); },

  stepLabel(st) {
    if (st.type === 'sound') { const p = resolvePad(st.padId); return p ? 'Som: ' + p.name : 'Som apagado (escolha outro)'; }
    if (st.type === 'say') return 'Fala: "' + fillName(st.text || '') + '"';
    if (st.type === 'wait') return 'Pausa: ' + String(+st.sec || 0).replace('.', ',') + ' s';
    return '?';
  },
  render() {
    const box = $('#seqList');
    if (!box) return;
    box.innerHTML = '';
    if (!this.items.length) box.append(h('div', { class: 'empty', text: 'Nenhuma sequência ainda. Toque em "Nova sequência".' }));
    for (const s of this.items) {
      const tok = this.running.get(s.id);
      const steps = h('ol', { class: 'seq-steps' }, s.steps.map((st, i) =>
        h('li', { class: tok && tok.step === i ? 'now' : '', text: this.stepLabel(st) })));
      box.append(h('div', { class: 'card seq-card' + (tok ? ' running' : ''), style: '--c:' + padColor(s.color) },
        h('div', { class: 'row-between' },
          h('h3', { text: s.name }),
          s.onBoard !== false ? h('span', { class: 'tag', text: 'Na mesa de sons' }) : null),
        steps,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn grow' + (tok ? ' stop' : ' primary'), type: 'button', html: ic(tok ? 'stop' : 'play') + '<span>' + (tok ? 'Parar' : 'Tocar') + '</span>', onclick: () => this.toggle(s.id) }),
          h('button', { class: 'btn lock-hide', type: 'button', html: ic('edit') + '<span>Editar</span>', onclick: () => this.edit(s) }))));
    }
  },

  /* ---------- editor ---------- */
  draft: null,
  edit(s) {
    if (isLocked()) return;
    this.draft = JSON.parse(JSON.stringify(s || { id: uid(), name: '', emoji: '▶️', color: COLORS[1], onBoard: true, steps: [] }));
    this.isNew = !s;
    $('#seqTitle').textContent = s ? 'Editar sequência' : 'Nova sequência';
    $('#sqName').value = this.draft.name;
    $('#sqEmoji').value = this.draft.emoji || '▶️';
    $('#sqBoard').checked = this.draft.onBoard !== false;
    $('#sqDelete').hidden = !s;
    this.setColor(padColor(this.draft.color || COLORS[1]));
    this.renderSteps();
    $('#seqDlg').showModal();
  },
  setColor(c) {
    this.draft.color = c;
    $$('#sqSwatches button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === c)));
  },
  renderSteps() {
    const ul = $('#sqSteps');
    ul.innerHTML = '';
    if (!this.draft.steps.length) ul.append(h('li', { class: 'muted small', text: 'Nenhum passo ainda. Use os botões abaixo.' }));
    this.draft.steps.forEach((st, i) => {
      let ctl;
      if (st.type === 'sound') {
        const sel = h('select', { 'aria-label': 'Som', onchange: () => { st.padId = sel.value; } });
        fillPadSelect(sel, st.padId);
        st.padId = sel.value;
        const wait = h('label', { class: 'check small' },
          h('input', { type: 'checkbox', checked: st.wait !== false, onchange: e => { st.wait = e.target.checked; } }), 'esperar terminar');
        ctl = h('div', { class: 'stack' }, sel, wait);
      } else if (st.type === 'say') {
        ctl = h('input', { type: 'text', value: st.text || '', placeholder: 'Texto que o locutor fala', 'aria-label': 'Texto', oninput: e => { st.text = e.target.value; } });
      } else {
        ctl = h('label', { class: 'field' }, 'Pausa (segundos)',
          h('input', { type: 'number', min: '0', max: '600', step: '0.5', inputmode: 'decimal', value: String(st.sec ?? 2), oninput: e => { st.sec = +e.target.value || 0; } }));
      }
      const move = d => { const j = i + d; if (j < 0 || j >= this.draft.steps.length) return; const a = this.draft.steps; [a[i], a[j]] = [a[j], a[i]]; this.renderSteps(); };
      ul.append(h('li', { class: 'step' },
        h('span', { class: 'step-n', text: String(i + 1) }),
        h('div', { class: 'step-body' }, ctl),
        h('div', { class: 'step-tools' },
          h('button', { type: 'button', class: 'chip icon-only', html: ic('up'), 'aria-label': 'Subir passo ' + (i + 1), title: 'Subir', onclick: () => move(-1) }),
          h('button', { type: 'button', class: 'chip icon-only', html: ic('down'), 'aria-label': 'Descer passo ' + (i + 1), title: 'Descer', onclick: () => move(1) }),
          h('button', { type: 'button', class: 'chip icon-only', html: ic('x'), 'aria-label': 'Remover passo ' + (i + 1), title: 'Remover', onclick: () => { this.draft.steps.splice(i, 1); this.renderSteps(); } }))));
    });
  },
  readDraft() {
    const d = this.draft;
    d.name = $('#sqName').value.trim() || 'Sequência';
    d.emoji = Array.from($('#sqEmoji').value.trim()).slice(0, 2).join('') || '▶️';
    d.onBoard = $('#sqBoard').checked;
    d.steps = d.steps.filter(st => st.type !== 'say' || (st.text || '').trim());
    return d;
  },
  saveDraft() {
    const d = this.readDraft();
    if (!d.steps.length) return toast('Adicione pelo menos um passo');
    const i = this.items.findIndex(s => s.id === d.id);
    if (i >= 0) this.items[i] = d; else this.items.push(d);
    this.save();
    $('#seqDlg').close();
    toast(this.isNew ? 'Sequência criada' : 'Sequência salva');
  },
  removeDraft() {
    const d = this.draft;
    if (!confirm('Excluir a sequência "' + (d.name || '') + '"?')) return;
    this.stop(d.id);
    this.items = this.items.filter(s => s.id !== d.id);
    this.save();
    $('#seqDlg').close();
    toast('Sequência excluída');
  },
};

Modules.register({
  id: 'sequencias', name: 'Sequências', tab: 'Sequências', icon: ICONS.sequencias,
  desc: 'Um botão que faz vários passos em ordem: som, fala e pausa.',
  html: `
    <div class="view-head">
      <h2 class="view-title">Sequências</h2>
      <button class="btn lock-hide" id="seqNew" type="button">${ic('plus')}<span>Nova sequência</span></button>
    </div>
    <p class="muted view-lead">Um toque faz os passos em ordem: som, fala (aceita {nome}) e pausa. As marcadas também viram botão na mesa de sons.</p>
    <div id="seqList"></div>

    <dialog id="seqDlg">
      <form method="dialog" id="seqForm">
        <h2 id="seqTitle">Editar sequência</h2>
        <div class="two">
          <label class="field grow">Nome <input id="sqName" maxlength="40" placeholder="Ex.: Entrada triunfal"></label>
          <label class="field emoji-f">Emoji <input id="sqEmoji" maxlength="8"></label>
        </div>
        <div class="field">Cor <div class="swatches" id="sqSwatches"></div></div>
        <label class="check"><input type="checkbox" id="sqBoard"> Mostrar como botão na mesa de sons</label>
        <div class="field">Passos <ol class="steps-edit" id="sqSteps"></ol></div>
        <div class="btn-row">
          <button class="chip" type="button" id="sqAddSound">${ic('plus')}<span>Som</span></button>
          <button class="chip" type="button" id="sqAddSay">${ic('plus')}<span>Fala</span></button>
          <button class="chip" type="button" id="sqAddWait">${ic('plus')}<span>Pausa</span></button>
        </div>
        <div class="btn-row end">
          <button class="btn danger" type="button" id="sqDelete">Excluir</button>
          <span class="sp"></span>
          <button class="btn" type="button" id="sqTest">${ic('play')}<span>Testar</span></button>
          <button class="btn" type="button" id="sqCancel">Cancelar</button>
          <button class="btn primary" type="submit">Salvar</button>
        </div>
      </form>
    </dialog>`,
  async init() {
    const sw = $('#sqSwatches');
    for (const [i, c] of COLORS.entries()) {
      const b = h('button', { type: 'button', style: 'background:' + c, 'aria-label': COLOR_NAMES[i], title: COLOR_NAMES[i], onclick: () => Seq.setColor(c) });
      b.dataset.c = c; sw.append(b);
    }
    $('#seqNew').onclick = () => Seq.edit(null);
    $('#sqAddSound').onclick = () => { Seq.draft.steps.push({ type: 'sound', padId: sorted()[0]?.id || 'syn-aplausos', wait: true }); Seq.renderSteps(); };
    $('#sqAddSay').onclick = () => { Seq.draft.steps.push({ type: 'say', text: '' }); Seq.renderSteps(); $('#sqSteps li:last-child input')?.focus(); };
    $('#sqAddWait').onclick = () => { Seq.draft.steps.push({ type: 'wait', sec: 2 }); Seq.renderSteps(); };
    $('#sqCancel').onclick = () => $('#seqDlg').close();
    $('#sqDelete').onclick = () => Seq.removeDraft();
    $('#sqTest').onclick = () => {
      const d = JSON.parse(JSON.stringify(Seq.readDraft()));
      d.id = '__test'; Seq.stop('__test'); Seq.run(d);
    };
    $('#seqForm').onsubmit = e => { e.preventDefault(); Seq.saveDraft(); };
    $('#seqDlg').addEventListener('close', () => Seq.stop('__test'));
    bus.on('seq', () => Seq.render());
    bus.on('pads', () => Seq.render());
    bus.on('name', () => Seq.render());
    bus.on('stopall', () => Seq.stopAll());
    bus.on('lock', on => { if (on && $('#seqDlg').open) $('#seqDlg').close(); });
    bus.on('data', () => Seq.load());
    await Seq.load();
  },
});
