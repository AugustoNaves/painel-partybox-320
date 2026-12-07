'use strict';
/* Módulo: Quiz com placar — times, pontos, campainha e sons de acerto e erro. */

const quiz = {
  teams: [], step: 1, sounds: true,
  async load() {
    const s = await kvGet('quiz', {});
    this.teams = Array.isArray(s.teams) && s.teams.length ? s.teams : [
      { id: uid(), name: 'Time A', score: 0, color: COLORS[0] },
      { id: uid(), name: 'Time B', score: 0, color: COLORS[5] },
    ];
    this.step = [1, 5, 10].includes(s.step) ? s.step : 1;
    this.sounds = s.sounds !== false;
    $('#qzStep').value = String(this.step);
    $('#qzSounds').checked = this.sounds;
    this.render();
  },
  save() { kvSet('quiz', { teams: this.teams, step: this.step, sounds: this.sounds }); },
  add(team, d) {
    team.score += d * this.step;
    if (this.sounds) audio.playSynth(d > 0 ? 'acerto' : 'erro');
    this.save(); this.render();
    const el = $(`#qzTeams [data-id="${CSS.escape(team.id)}"] .qz-score`);
    if (el) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  },
  render() {
    const box = $('#qzTeams');
    box.innerHTML = '';
    const best = Math.max(...this.teams.map(t => t.score));
    const leaders = this.teams.filter(t => t.score === best).length;
    for (const t of this.teams) {
      const lead = best > 0 && t.score === best && leaders < this.teams.length;
      const name = h('input', {
        type: 'text', class: 'qz-name', value: t.name, maxlength: '24', 'aria-label': 'Nome do time', disabled: isLocked(),
        onchange: e => { t.name = e.target.value.trim() || 'Time'; e.target.value = t.name; this.save(); },
      });
      box.append(h('div', { class: 'qz-team' + (lead ? ' lead' : ''), style: '--c:' + padColor(t.color || COLORS[5]), dataset: { id: t.id } },
        h('div', { class: 'row-between' }, name,
          h('button', {
            type: 'button', class: 'chip icon-only lock-hide', html: ic('x'), 'aria-label': 'Remover ' + t.name, title: 'Remover time',
            onclick: () => {
              if (this.teams.length <= 1) return toast('O quiz precisa de pelo menos um time');
              if (!confirm('Remover "' + t.name + '"?')) return;
              this.teams = this.teams.filter(x => x !== t); this.save(); this.render();
            },
          })),
        h('div', { class: 'qz-lead', html: lead ? ic('crown') + '<span>Na frente</span>' : '' }),
        h('div', { class: 'qz-score', text: String(t.score) }),
        h('div', { class: 'qz-btns' },
          h('button', { type: 'button', class: 'btn', html: ic('minus'), 'aria-label': 'Tirar pontos de ' + t.name, onclick: () => this.add(t, -1) }),
          h('button', { type: 'button', class: 'btn primary', html: ic('plus'), 'aria-label': 'Dar pontos para ' + t.name, onclick: () => this.add(t, 1) }))));
    }
    $('#qzAdd').disabled = this.teams.length >= 8;
  },
};

Modules.register({
  id: 'quiz', name: 'Quiz com placar', tab: 'Quiz', icon: ICONS.quiz,
  desc: 'Times com placar, + e − pontos, campainha e sons de acerto e erro.',
  html: `
    <h2 class="view-title">Quiz</h2>
    <div class="quiz-sfx">
      <button class="btn big" id="qzBell" type="button">${ic('bell')}<span>Campainha</span></button>
      <button class="btn big ok" id="qzOk" type="button">${ic('check')}<span>Acertou</span></button>
      <button class="btn big bad" id="qzBad" type="button">${ic('x')}<span>Errou</span></button>
    </div>
    <div class="teams" id="qzTeams"></div>
    <div class="card">
      <div class="two">
        <label class="field">Pontos por toque
          <select id="qzStep"><option value="1">1</option><option value="5">5</option><option value="10">10</option></select>
        </label>
        <label class="check"><input type="checkbox" id="qzSounds"> Som ao dar ou tirar pontos</label>
      </div>
      <div class="btn-row">
        <button class="btn lock-hide" id="qzAdd" type="button">${ic('plus')}<span>Adicionar time</span></button>
        <button class="btn danger" id="qzReset" type="button">Zerar placar</button>
      </div>
    </div>`,
  async init() {
    $('#qzBell').onclick = () => audio.playSynth('campainha');
    $('#qzOk').onclick = () => audio.playSynth('acerto');
    $('#qzBad').onclick = () => audio.playSynth('erro');
    $('#qzStep').onchange = () => { quiz.step = +$('#qzStep').value; quiz.save(); };
    $('#qzSounds').onchange = () => { quiz.sounds = $('#qzSounds').checked; quiz.save(); };
    $('#qzAdd').onclick = () => {
      if (quiz.teams.length >= 8) return;
      const n = quiz.teams.length;
      quiz.teams.push({ id: uid(), name: 'Time ' + 'ABCDEFGH'[n], score: 0, color: COLORS[(n * 3) % COLORS.length] });
      quiz.save(); quiz.render();
    };
    $('#qzReset').onclick = () => {
      if (!confirm('Zerar o placar de todos os times?')) return;
      quiz.teams.forEach(t => t.score = 0); quiz.save(); quiz.render();
    };
    bus.on('lock', () => quiz.render());
    bus.on('data', () => quiz.load());
    await quiz.load();
  },
});
