'use strict';
/* Módulo: Locutor — avisos falados pela voz do aparelho, com frases salvas e {nome}. */

const DEFAULT_PHRASES = [
  'Atenção, o bolo vai ser servido em 5 minutos!',
  'Hora da foto em grupo! Todo mundo pra perto da mesa.',
  'Vamos cantar parabéns!',
  'Última rodada, pessoal!',
];

const locutor = {
  phrases: [],
  async load() {
    this.phrases = await kvGet('phrases', null);
    if (!Array.isArray(this.phrases)) this.phrases = DEFAULT_PHRASES.slice();
    this.render();
  },
  save() { kvSet('phrases', this.phrases); },
  render() {
    const ul = $('#phrases');
    ul.innerHTML = '';
    if (!this.phrases.length) { ul.append(h('li', { class: 'muted small', text: 'Nenhuma frase salva. Escreva um aviso e toque em "Salvar frase".' })); return; }
    this.phrases.forEach((s, i) => {
      ul.append(h('li', null,
        h('button', { type: 'button', class: 'say', html: ic('play'), onclick: () => { $('#ttsText').value = s; tts.speak(s); } }, h('span', { text: fillName(s) })),
        h('button', {
          type: 'button', class: 'del lock-hide', html: ic('x'), 'aria-label': 'Remover frase', title: 'Remover frase',
          onclick: () => { this.phrases.splice(i, 1); this.save(); this.render(); },
        })));
    });
  },
  loadVoices() {
    const vs = tts.voices();
    const sel = $('#ttsVoice');
    sel.innerHTML = '';
    sel.append(h('option', { value: '', text: 'Automática (português)' }));
    const pt = vs.filter(v => v.lang?.toLowerCase().startsWith('pt'));
    const other = vs.filter(v => !v.lang?.toLowerCase().startsWith('pt'));
    const group = (label, list) => {
      if (!list.length) return;
      sel.append(h('optgroup', { label }, list.map(v => h('option', { value: v.voiceURI, text: `${v.name} (${v.lang})` }))));
    };
    group('Português', pt); group('Outros idiomas', other);
    sel.value = vs.some(v => v.voiceURI === settings.tts.voice) ? settings.tts.voice : '';
  },
};

Modules.register({
  id: 'locutor', name: 'Locutor', tab: 'Locutor', icon: ICONS.locutor,
  desc: 'Você digita um aviso e a voz do aparelho fala na caixa. Aceita {nome}.',
  html: `
    <h2 class="view-title">Locutor</h2>
    <ul class="phrases" id="phrases" aria-label="Frases salvas: toque para falar"></ul>
    <h3 class="sec-title">Novo aviso</h3>
    <div class="card">
      <label class="field">Aviso <textarea id="ttsText" rows="3" placeholder="Ex.: Atenção, o bolo vai ser servido em 5 minutos!"></textarea></label>
      <p class="muted small">Escreva <b>{nome}</b> para o locutor dizer o seu nome.</p>
      <label class="field">Voz <select id="ttsVoice"></select></label>
      <div class="two">
        <label class="field">Velocidade <input type="range" id="ttsRate" min="0.6" max="1.6" step="0.05"></label>
        <label class="field">Tom <input type="range" id="ttsPitch" min="0.5" max="1.8" step="0.05"></label>
      </div>
      <label class="check"><input type="checkbox" id="ttsChime"> Tocar "ding-dong" antes do aviso</label>
      <div class="btn-row">
        <button class="btn primary big grow" id="ttsSpeak" type="button">${ic('locutor')}<span>Falar na caixa</span></button>
        <button class="btn lock-hide" id="ttsSave" type="button">${ic('save')}<span>Salvar frase</span></button>
      </div>
    </div>
`,
  async init() {
    const t = settings.tts;
    $('#ttsRate').value = t.rate; $('#ttsPitch').value = t.pitch; $('#ttsChime').checked = t.chime;
    $('#ttsRate').onchange = () => { t.rate = +$('#ttsRate').value; settings.save(); };
    $('#ttsPitch').onchange = () => { t.pitch = +$('#ttsPitch').value; settings.save(); };
    $('#ttsChime').onchange = () => { t.chime = $('#ttsChime').checked; settings.save(); };
    $('#ttsVoice').onchange = () => { t.voice = $('#ttsVoice').value; settings.save(); };
    $('#ttsSpeak').onclick = () => tts.speak($('#ttsText').value);
    $('#ttsSave').onclick = () => {
      const s = $('#ttsText').value.trim(); if (!s) return toast('Digite uma frase primeiro');
      if (!locutor.phrases.includes(s)) { locutor.phrases.unshift(s); locutor.save(); locutor.render(); toast('Frase salva'); }
    };
    if (!tts.supported) {
      $('#ttsSpeak').disabled = true;
      $('#ttsVoice').innerHTML = '<option>Voz não disponível neste navegador</option>';
    } else {
      locutor.loadVoices();
      bus.on('voicelist', () => locutor.loadVoices());
    }
    bus.on('name', () => locutor.render());
    bus.on('data', () => locutor.load());
    await locutor.load();
  },
});
