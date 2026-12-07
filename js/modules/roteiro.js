'use strict';
/* Módulo: Roteiro — eventos agendados por horário (som, aviso falado ou sequência).
   Só funciona com o app aberto e a tela ligada: o navegador não deixa um site
   tocar sozinho em segundo plano. */

const roteiro = {
  items: [], iv: null, editing: null,
  dayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); },
  toSec(hhmm) { const [h_, m] = String(hhmm || '0:0').split(':').map(Number); return (h_ || 0) * 3600 + (m || 0) * 60; },
  nowSec() { const d = new Date(); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); },

  async load() {
    const list = await kvGet('roteiro', []);
    this.items = Array.isArray(list) ? list : [];
    this.render();
  },
  save() { kvSet('roteiro', this.items); this.render(); },

  describe(ev) {
    if (ev.type === 'sound') { const p = resolvePad(ev.ref); return p ? 'Som: ' + p.name : 'Som apagado (edite o evento)'; }
    if (ev.type === 'seq') { const s = typeof Seq !== 'undefined' && Seq.byId(ev.ref); return s ? 'Sequência: ' + s.name : 'Sequência apagada (edite o evento)'; }
    return 'Aviso: "' + fillName(ev.text || '') + '"';
  },
  fire(ev, manual) {
    audio.ensure();
    if (!manual) toast('Roteiro ' + ev.time + ': ' + (ev.label || this.describe(ev)), 5000);
    if (ev.type === 'sound') { const p = resolvePad(ev.ref); if (p) audio.play(p); }
    else if (ev.type === 'seq') { const s = typeof Seq !== 'undefined' && Seq.byId(ev.ref); if (s) { Seq.stop(s.id); Seq.run(s); } else toast('Sequência não encontrada'); }
    else tts.speak(ev.text, { quiet: true });
  },
  check() {
    if (!Modules.on('roteiro')) return;
    const now = this.nowSec(), day = this.dayKey();
    let changed = false;
    for (const ev of this.items) {
      if (ev.off || ev.last === day) continue;
      const diff = now - this.toSec(ev.time);
      // dispara no minuto marcado (tolerância de 2 min se o aparelho "cochilou")
      if (diff >= 0 && diff < 120) { ev.last = day; changed = true; this.fire(ev); }
    }
    if (changed) this.save();
    else if (App.view === 'roteiro') this.renderClock();
  },
  renderClock() {
    const d = new Date();
    $('#rtNow').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const now = this.nowSec(), day = this.dayKey();
    for (const el of $$('#rtList [data-id]')) {
      const ev = this.items.find(e => e.id === el.dataset.id); if (!ev) continue;
      const diff = this.toSec(ev.time) - now;
      el.querySelector('.rt-status').textContent = ev.off ? 'desligado'
        : ev.last === day ? 'já tocou hoje'
          : diff > 0 ? 'em ' + (diff >= 3600 ? Math.floor(diff / 3600) + ' h ' + Math.floor(diff % 3600 / 60) + ' min' : Math.ceil(diff / 60) + ' min')
            : 'horário já passou';
    }
  },
  render() {
    const box = $('#rtList');
    if (!box) return;
    box.innerHTML = '';
    const list = [...this.items].sort((a, b) => this.toSec(a.time) - this.toSec(b.time));
    if (!list.length) box.append(h('div', { class: 'empty', text: 'Nenhum evento ainda. Toque em "Novo evento".' }));
    for (const ev of list) {
      box.append(h('div', { class: 'card rt-item' + (ev.off ? ' off' : ''), dataset: { id: ev.id } },
        h('div', { class: 'row-between' },
          h('span', { class: 'rt-time', text: ev.time }),
          h('span', { class: 'rt-status muted small' })),
        ev.label ? h('strong', { text: ev.label }) : null,
        h('span', { class: 'muted', text: this.describe(ev) }),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn', type: 'button', html: ic('play') + '<span>Testar</span>', onclick: () => this.fire(ev, true) }),
          h('button', {
            class: 'btn lock-hide', type: 'button', text: ev.off ? 'Ligar' : 'Desligar',
            onclick: () => { ev.off = !ev.off; this.save(); },
          }),
          h('button', { class: 'btn lock-hide', type: 'button', html: ic('edit') + '<span>Editar</span>', onclick: () => this.edit(ev) }))));
    }
    this.renderClock();
  },

  /* ---------- editor ---------- */
  edit(ev) {
    if (isLocked()) return;
    this.editing = ev;
    const d = new Date(Date.now() + 5 * 60000);
    $('#rtTitle').textContent = ev ? 'Editar evento' : 'Novo evento';
    $('#rtTime').value = ev?.time || String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    $('#rtLabel').value = ev?.label || '';
    $('#rtType').value = ev?.type || 'say';
    $('#rtText').value = ev?.type === 'say' ? ev.text || '' : '';
    fillPadSelect($('#rtPad'), ev?.type === 'sound' ? ev.ref : '');
    this.fillSeq(ev?.type === 'seq' ? ev.ref : '');
    $('#rtDelete').hidden = !ev;
    this.typeChanged();
    $('#rtDlg').showModal();
  },
  fillSeq(value) {
    const sel = $('#rtSeq');
    sel.innerHTML = '';
    const list = typeof Seq !== 'undefined' ? Seq.items : [];
    for (const s of list) sel.append(h('option', { value: s.id, text: (s.emoji || '▶️') + ' ' + s.name }));
    if (!list.length) sel.append(h('option', { value: '', text: 'Nenhuma sequência criada' }));
    if (value) sel.value = value;
  },
  typeChanged() {
    const t = $('#rtType').value;
    $('#rtTextF').hidden = t !== 'say';
    $('#rtPadF').hidden = t !== 'sound';
    $('#rtSeqF').hidden = t !== 'seq';
    $('#rtSeqHint').hidden = t !== 'seq' || Modules.on('sequencias');
  },
  saveEdit() {
    const type = $('#rtType').value;
    const ev = this.editing ? { ...this.editing } : { id: uid() };
    const time = $('#rtTime').value;
    if (!/^\d{2}:\d{2}$/.test(time)) return toast('Escolha o horário');
    if (ev.time !== time) delete ev.last; // novo horário: pode tocar hoje de novo
    Object.assign(ev, { time, label: $('#rtLabel').value.trim(), type });
    delete ev.text; delete ev.ref;
    if (type === 'say') { ev.text = $('#rtText').value.trim(); if (!ev.text) return toast('Escreva o aviso'); }
    else if (type === 'sound') ev.ref = $('#rtPad').value;
    else { ev.ref = $('#rtSeq').value; if (!ev.ref) return toast('Crie uma sequência primeiro'); }
    // se o horário ainda não chegou, garante que vai tocar hoje
    if (this.toSec(time) > this.nowSec()) delete ev.last;
    const i = this.items.findIndex(e => e.id === ev.id);
    if (i >= 0) this.items[i] = ev; else this.items.push(ev);
    this.save();
    $('#rtDlg').close();
    toast('Evento salvo para as ' + time);
  },
  removeEdit() {
    if (!this.editing || !confirm('Excluir este evento?')) return;
    this.items = this.items.filter(e => e.id !== this.editing.id);
    this.save();
    $('#rtDlg').close();
  },
};

Modules.register({
  id: 'roteiro', name: 'Roteiro', tab: 'Roteiro', icon: ICONS.roteiro,
  desc: 'Agende sons, avisos e sequências por horário. Precisa do app aberto e da tela ligada.',
  html: `
    <div class="view-head">
      <h2 class="view-title">Roteiro</h2>
      <span class="rt-now" id="rtNow" aria-label="Hora atual">--:--</span>
    </div>
    <div class="card">
      <p class="hint">${ic('info')}<span>Só toca com o Painel <b>aberto</b> e a <b>tela ligada</b>. Se a tela bloquear ou você trocar de app, os eventos não tocam. Deixe o celular carregando.</span></p>
      <label class="check"><input type="checkbox" id="rtWake"> Manter a tela ligada com o app aberto</label>
      <div class="btn-row lock-hide"><button class="btn" id="rtNew" type="button">${ic('plus')}<span>Novo evento</span></button></div>
    </div>
    <div id="rtList"></div>

    <dialog id="rtDlg">
      <form method="dialog" id="rtForm">
        <h2 id="rtTitle">Novo evento</h2>
        <div class="two">
          <label class="field">Horário <input type="time" id="rtTime" required></label>
          <label class="field grow">Nome (opcional) <input id="rtLabel" maxlength="40" placeholder="Ex.: Parabéns"></label>
        </div>
        <label class="field">O que fazer
          <select id="rtType">
            <option value="say">Aviso falado</option>
            <option value="sound">Tocar um som</option>
            <option value="seq">Executar uma sequência</option>
          </select>
        </label>
        <label class="field" id="rtTextF">Aviso (aceita {nome}) <textarea id="rtText" rows="2" placeholder="Ex.: Atenção, vamos cantar parabéns!"></textarea></label>
        <label class="field" id="rtPadF">Som <select id="rtPad"></select></label>
        <label class="field" id="rtSeqF">Sequência <select id="rtSeq"></select></label>
        <p class="muted small" id="rtSeqHint">Ligue o módulo Sequências em Ajustes para criar e editar sequências.</p>
        <div class="btn-row end">
          <button class="btn danger" type="button" id="rtDelete">Excluir</button>
          <span class="sp"></span>
          <button class="btn" type="button" id="rtCancel">Cancelar</button>
          <button class="btn primary" type="submit">Salvar</button>
        </div>
      </form>
    </dialog>`,
  async init() {
    $('#rtNew').onclick = () => roteiro.edit(null);
    $('#rtType').onchange = () => roteiro.typeChanged();
    $('#rtCancel').onclick = () => $('#rtDlg').close();
    $('#rtDelete').onclick = () => roteiro.removeEdit();
    $('#rtForm').onsubmit = e => { e.preventDefault(); roteiro.saveEdit(); };
    $('#rtWake').checked = settings.wake;
    $('#rtWake').onchange = () => wake.set($('#rtWake').checked);
    bus.on('wake', () => { $('#rtWake').checked = settings.wake; });
    bus.on('pads', () => roteiro.render());
    bus.on('seqlist', () => roteiro.render());
    bus.on('name', () => roteiro.render());
    bus.on('lock', on => { if (on && $('#rtDlg').open) $('#rtDlg').close(); });
    bus.on('data', () => roteiro.load());
    await roteiro.load();
    roteiro.iv = setInterval(() => roteiro.check(), 1000);
  },
  show() { roteiro.render(); },
});
