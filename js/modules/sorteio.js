'use strict';
/* Módulo: Sorteio falado — lista de nomes, rufar de tambor e o locutor anuncia quem ganhou. */

const sorteio = {
  names: [], noRepeat: true, drawn: [], phrase: 'E quem ganhou foi... {sorteado}!', busy: false,
  async load() {
    const s = await kvGet('sorteio', {});
    this.names = Array.isArray(s.names) ? s.names : [];
    this.noRepeat = s.noRepeat !== false;
    this.drawn = Array.isArray(s.drawn) ? s.drawn : [];
    this.phrase = typeof s.phrase === 'string' && s.phrase.trim() ? s.phrase : this.phrase;
    $('#soNames').value = this.names.join('\n');
    $('#soNoRepeat').checked = this.noRepeat;
    $('#soPhrase').value = this.phrase;
    this.render();
  },
  save() { kvSet('sorteio', { names: this.names, noRepeat: this.noRepeat, drawn: this.drawn, phrase: this.phrase }); },
  pool() { return this.noRepeat ? this.names.filter(n => !this.drawn.includes(n)) : this.names.slice(); },
  render() {
    const pool = this.pool();
    $('#soCount').textContent = this.names.length + (this.names.length === 1 ? ' nome' : ' nomes') + (this.noRepeat && this.drawn.length ? ` · ${pool.length} ainda no sorteio` : '');
    const ul = $('#soDrawn');
    ul.innerHTML = '';
    this.drawn.forEach((n, i) => ul.append(h('li', { text: (i + 1) + 'º ' + n })));
    $('#soDrawnCard').hidden = !this.drawn.length;
    $('#soPreview').innerHTML = '';
    for (const n of this.names.slice(0, 60)) $('#soPreview').append(h('span', { class: 'pchip name-chip' + (this.noRepeat && this.drawn.includes(n) ? ' out' : ''), text: n }));
  },
  async draw() {
    if (this.busy) return;
    const pool = this.pool();
    if (!this.names.length) return toast('Adicione os nomes primeiro');
    if (!pool.length) return toast('Todo mundo já foi sorteado. Toque em "Recomeçar".');
    this.busy = true;
    $('#soGo').disabled = true;
    audio.ensure();
    tts.cancel();
    const winner = pick(pool);
    const big = $('#soBig');
    big.classList.remove('pop');
    audio.playSynth('rufar');
    // nomes passando cada vez mais devagar até o prato do tambor (~2,65 s)
    const t0 = performance.now();
    let i = 0;
    while (performance.now() - t0 < 2550) {
      big.textContent = pool.length > 1 ? pool[i++ % pool.length] : '…';
      const p = (performance.now() - t0) / 2550;
      await sleep(60 + 160 * p * p);
    }
    while (performance.now() - t0 < 2650) await sleep(10);
    big.textContent = winner;
    void big.offsetWidth; big.classList.add('pop');
    if (navigator.vibrate) navigator.vibrate(80);
    this.drawn.push(winner);
    this.save(); this.render();
    await sleep(900);
    const text = (this.phrase || '{sorteado}').replace(/\{\s*sorteado\s*\}/gi, winner);
    await tts.speak(text, { chime: false, quiet: true });
    this.busy = false;
    $('#soGo').disabled = false;
  },
};

Modules.register({
  id: 'sorteio', name: 'Sorteio falado', tab: 'Sorteio', icon: ICONS.sorteio,
  desc: 'Lista de nomes, rufar de tambor e o locutor anunciando quem ganhou.',
  html: `
    <h2 class="view-title">Sorteio</h2>
    <div class="card">
      <div class="big-display" id="soBig">Pronto</div>
      <div class="btn-row center"><button class="btn primary big grow" id="soGo" type="button">${ic('sorteio')}<span>Sortear nome</span></button></div>
      <p class="muted small center" id="soCount"></p>
      <div class="name-chips" id="soPreview"></div>
    </div>
    <div class="card" id="soDrawnCard" hidden>
      <h3>Já sorteados</h3>
      <ol class="drawn-list" id="soDrawn"></ol>
      <div class="btn-row"><button class="btn" id="soReset" type="button">${ic('reset')}<span>Recomeçar (todos voltam)</span></button></div>
    </div>
    <div class="card lock-hide">
      <h3>Nomes</h3>
      <label class="field">Um por linha <textarea id="soNames" rows="6" placeholder="Ana&#10;Bruno&#10;Carla"></textarea></label>
      <label class="check"><input type="checkbox" id="soNoRepeat"> Sem repetição (quem já saiu não sai de novo)</label>
      <label class="field">Frase do locutor ({sorteado} vira o nome; {nome} é o seu nome) <input type="text" id="soPhrase" maxlength="120"></label>
    </div>`,
  async init() {
    $('#soGo').onclick = () => sorteio.draw();
    $('#soReset').onclick = () => { sorteio.drawn = []; sorteio.save(); sorteio.render(); $('#soBig').textContent = 'Pronto'; };
    $('#soNames').onchange = () => {
      sorteio.names = [...new Set($('#soNames').value.split('\n').map(s => s.trim()).filter(Boolean))];
      sorteio.drawn = sorteio.drawn.filter(n => sorteio.names.includes(n));
      sorteio.save(); sorteio.render();
    };
    $('#soNoRepeat').onchange = () => { sorteio.noRepeat = $('#soNoRepeat').checked; sorteio.save(); sorteio.render(); };
    $('#soPhrase').onchange = () => { sorteio.phrase = $('#soPhrase').value.trim() || 'E quem ganhou foi... {sorteado}!'; $('#soPhrase').value = sorteio.phrase; sorteio.save(); };
    bus.on('data', () => sorteio.load());
    await sorteio.load();
  },
});
