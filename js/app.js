'use strict';
/* Painel da Festa — navegação, Ajustes, boas-vindas e início do app. */

const LEGACY_MODULES = ['sons', 'locutor', 'mic', 'timer']; // o que existia antes dos módulos

const PROFILES = [
  { id: 'festa', icon: 'cake', label: 'Festa ou aniversário', mods: ['sons', 'locutor', 'sequencias', 'roteiro', 'sorteio'] },
  { id: 'churrasco', icon: 'flame', label: 'Churrasco ou encontro', mods: ['sons', 'locutor'] },
  { id: 'jogos', icon: 'jogos', label: 'Noite de jogos', mods: ['jogos', 'quiz', 'timer', 'sons'] },
  { id: 'infantil', icon: 'balloon', label: 'Festa infantil', mods: ['jogos', 'sons', 'bloqueio'] },
  { id: 'evento', icon: 'locutor', label: 'Evento, igreja ou escola', mods: ['locutor', 'roteiro', 'mic', 'timer'] },
  { id: 'treino', icon: 'dumbbell', label: 'Treino', mods: ['timer', 'locutor'] },
];

/* ================= Navegação (abas geradas a partir dos módulos ligados) ================= */
const App = {
  view: '', legacy: false,
  split() {
    const vs = Modules.views();
    return vs.length > 4 ? { bar: vs.slice(0, 3), more: vs.slice(3) } : { bar: vs, more: [] };
  },
  renderNav() {
    const nav = $('#nav');
    nav.innerHTML = '';
    const { bar, more } = this.split();
    const btn = (view, label, icon, extra = '') => {
      const b = h('button', { type: 'button', class: extra, html: icon });
      b.dataset.view = view;
      b.append(h('span', { class: 'nl', text: label }));
      b.onclick = () => this.show(view);
      return b;
    };
    for (const m of bar) nav.append(btn(m.id, m.tab, m.icon));
    if (more.length) nav.append(btn('mais', 'Mais', ICONS.mais));
    nav.append(btn('ajustes', 'Ajustes', ICONS.ajustes, 'lock-hide'));
    this.renderMore(more);
    this.markNav();
  },
  renderMore(more) {
    const box = $('#moreList');
    box.innerHTML = '';
    if (!Modules.views().length) {
      box.append(h('p', { class: 'muted', text: 'Nenhum módulo com tela ligado. Ligue em Ajustes → Módulos.' }));
      return;
    }
    for (const m of more) {
      box.append(h('button', { type: 'button', class: 'mod-row', onclick: () => this.show(m.id) },
        h('span', { class: 'mod-ico', html: m.icon }),
        h('span', { class: 'mod-txt' }, h('strong', { text: m.name }), h('span', { class: 'muted small', text: m.desc })),
        h('span', { class: 'mod-go', html: ic('chevron') })));
    }
  },
  markNav() {
    const { more } = this.split();
    const active = more.some(m => m.id === this.view) ? 'mais' : this.view;
    $$('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === active));
  },
  valid(view) {
    if (view === 'ajustes') return !isLocked();
    if (view === 'mais') return this.split().more.length > 0;
    return Modules.views().some(m => m.id === view);
  },
  show(view) {
    if (!this.valid(view)) view = Modules.views()[0]?.id || (isLocked() ? 'mais' : 'ajustes');
    const prev = Modules.byId[this.view];
    if (prev && this.view !== view) prev.hide?.();
    this.view = view;
    $$('.view').forEach(s => s.hidden = s.id !== 'v-' + view);
    if (view === 'mais') $('#v-mais').hidden = false;
    Modules.byId[view]?.show?.();
    if (view === 'ajustes') ajustes.renderModules();
    settings.view = view; settings.save();
    this.markNav();
    paintRanges();
    window.scrollTo(0, 0);
  },
  /* liga/desliga módulos e reorganiza as abas */
  setModules(list) {
    settings.modules = list.filter((id, i) => Modules.byId[id] && list.indexOf(id) === i);
    settings.save();
    bus.emit('modules');
    this.renderNav();
    if (!this.valid(this.view)) this.show(Modules.views()[0]?.id || 'ajustes');
  },
};

/* ================= Topo: saudação e o que está tocando ================= */
function greeting() {
  const hr = new Date().getHours();
  return hr >= 5 && hr < 12 ? 'Bom dia' : hr >= 12 && hr < 18 ? 'Boa tarde' : 'Boa noite';
}
function renderGreet() {
  const n = (settings.name || '').trim();
  $('#greet').textContent = n ? `${greeting()}, ${n}!` : '';
  $('#greet').hidden = !n;
}
function renderPlaying() {
  const bar = $('#playing');
  bar.innerHTML = '';
  const x = (label, fn) => h('button', { class: 'x', type: 'button', html: ic('x'), 'aria-label': 'Parar ' + label, onclick: fn });
  const eq = () => h('span', { class: 'eq', html: '<i></i><i></i><i></i>' });
  for (const v of audio.voices) {
    if (v.stopping || v.pad.id.startsWith('__')) continue;
    bar.append(h('span', { class: 'pchip' }, eq(), h('span', { class: 'pc-t', text: v.pad.name }), x(v.pad.name, () => audio.stopVoice(v))));
  }
  if (typeof Seq !== 'undefined') for (const id of Seq.running.keys()) {
    const s = Seq.byId(id); if (!s) continue;
    bar.append(h('span', { class: 'pchip' }, eq(), h('span', { class: 'pc-t', text: 'Sequência: ' + s.name }), x(s.name, () => Seq.stop(id))));
  }
  if (tts.speaking) bar.append(h('span', { class: 'pchip' }, eq(), h('span', { class: 'pc-t', text: 'Locutor falando' }), x('locutor', () => tts.cancel())));
  $('#stopAll').classList.toggle('live', bar.children.length > 0);
}

/* ================= Boas-vindas: abertura marcante com o nome ================= */
const splash = {
  show(force) {
    const n = (settings.name || '').trim();
    if (!n && !force) return;
    const el = $('#splash');
    const t = $('#splashTitle');
    t.innerHTML = '';
    t.append(h('span', { class: 'sp-lead', text: n ? 'Bem-vindo(a),' : 'Bem-vindo(a)!' }));
    if (n) t.append(h('span', { class: 'sp-name', text: n + '!' }));
    $('#splashSub').textContent = n ? `${greeting()}. O som é com você.` : 'Tudo pronto. O som é com você.';
    el.hidden = false;
    el.classList.remove('out');
    clearTimeout(this.t);
    this.t = setTimeout(() => this.hide(), 2400);
  },
  hide() {
    const el = $('#splash');
    if (el.hidden) return;
    el.classList.add('out');
    setTimeout(() => { el.hidden = true; }, 450);
  },
};

/* ================= Onboarding (primeira vez; também em Ajustes) ================= */
const onboarding = {
  sel: new Set(),
  init() {
    const box = $('#onbProfiles');
    for (const p of PROFILES) {
      const names = p.mods.map(id => Modules.byId[id]?.name).filter(Boolean).join(', ');
      const b = h('button', { type: 'button', class: 'profile', 'aria-pressed': 'false' },
        h('span', { class: 'p-ico', html: ic(p.icon) }),
        h('span', { class: 'p-txt' }, h('strong', { text: p.label }), h('span', { class: 'muted small', text: names })),
        h('span', { class: 'p-check', html: ic('check') }));
      b.dataset.p = p.id;
      b.onclick = () => {
        this.sel.has(p.id) ? this.sel.delete(p.id) : this.sel.add(p.id);
        b.setAttribute('aria-pressed', String(this.sel.has(p.id)));
      };
      box.append(b);
    }
    $('#onbNext').onclick = () => this.step(2);
    $('#onbSkipName').onclick = () => { $('#onbName').value = ''; this.step(2); };
    $('#onbBack').onclick = () => this.step(1);
    $('#onbSkip').onclick = () => this.finish(true);
    $('#onbForm').onsubmit = e => { e.preventDefault(); this.finish(false); };
    $('#onbName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.step(2); } });
    $('#onbDlg').addEventListener('cancel', e => { e.preventDefault(); this.finish(true); });
  },
  open() {
    this.sel.clear();
    $$('#onbProfiles .profile').forEach(b => b.setAttribute('aria-pressed', 'false'));
    $('#onbName').value = settings.name || '';
    $('#onbNote').textContent = settings.onboarded || App.legacy
      ? 'Os módulos dos perfis escolhidos serão ligados, sem desligar os que você já usa.'
      : 'Você pode ligar e desligar cada módulo depois, em Ajustes.';
    this.step(1);
    if (!$('#onbDlg').open) $('#onbDlg').showModal();
  },
  step(n) {
    $('#onbStep1').hidden = n !== 1;
    $('#onbStep2').hidden = n !== 2;
    if (n === 1) setTimeout(() => $('#onbName').focus(), 50);
    if (n === 2) {
      const nm = $('#onbName').value.trim();
      $('#onbHello').textContent = nm ? `Prazer, ${nm}. Para que vai usar?` : 'Para que vai usar?';
    }
  },
  finish(skipped) {
    const name = $('#onbName').value.trim().slice(0, 30);
    const isNew = !settings.onboarded && !App.legacy;
    settings.name = name;
    if (!skipped && this.sel.size) {
      const mods = [];
      for (const p of PROFILES) if (this.sel.has(p.id)) for (const m of p.mods) if (!mods.includes(m)) mods.push(m);
      const list = isNew ? mods : [...settings.modules, ...mods.filter(m => !settings.modules.includes(m))];
      if (this.sel.has('treino')) settings.timer.mode = 'interval';
      App.setModules(list);
      if (this.sel.has('treino') && typeof setTimerMode === 'function') setTimerMode('interval');
    }
    settings.onboarded = true;
    settings.save();
    bus.emit('name');
    renderGreet();
    ajustes.render();
    $('#onbDlg').close();
    App.show(Modules.views()[0]?.id || 'ajustes');
    splash.show(true);
  },
};

/* ================= Ajustes ================= */
const ajustes = {
  render() {
    $('#optName').value = settings.name || '';
    this.renderModules();
  },
  renderModules() {
    const box = $('#modList');
    box.innerHTML = '';
    const order = Modules.views().map(m => m.tab);
    $('#modOrder').textContent = order.length ? 'Abas: ' + order.join(' · ') + (order.length > 4 ? ' (da 4ª em diante, em "Mais")' : '') : 'Nenhuma aba ligada.';
    for (const m of Modules.list) {
      const on = Modules.on(m.id);
      const idx = (settings.modules || []).indexOf(m.id);
      const tgl = h('input', {
        type: 'checkbox', class: 'switch', role: 'switch', checked: on, 'aria-label': m.name,
        onchange: e => {
          const cur = (settings.modules || []).filter(id => id !== m.id);
          if (e.target.checked) cur.push(m.id);
          App.setModules(cur);
          this.renderModules();
          toast(e.target.checked ? m.name + ' ligado' : m.name + ' desligado');
        },
      });
      const row = h('div', { class: 'mod-item' + (on ? ' on' : '') },
        h('label', { class: 'mod-row' },
          h('span', { class: 'mod-ico', html: m.icon }),
          h('span', { class: 'mod-txt' }, h('strong', { text: m.name }), h('span', { class: 'muted small', text: m.desc })),
          tgl));
      if (on && m.html && idx > 0) {
        row.append(h('div', { class: 'btn-row' }, h('button', {
          type: 'button', class: 'chip', html: ic('left') + '<span>Mover aba para a esquerda</span>',
          onclick: () => {
            const list = settings.modules.slice();
            // sobe até passar o módulo com tela anterior
            let j = idx - 1;
            while (j > 0 && !Modules.byId[list[j]]?.html) j--;
            [list[idx], list[j]] = [list[j], list[idx]];
            App.setModules(list); this.renderModules();
          },
        })));
      }
      if (on && m.settings) { const sbox = h('div', { class: 'mod-settings' }); m.settings(sbox); row.append(sbox); }
      box.append(row);
    }
  },
  init() {
    $('#optName').onchange = () => {
      settings.name = $('#optName').value.trim().slice(0, 30); settings.save();
      $('#optName').value = settings.name;
      renderGreet(); bus.emit('name');
      toast(settings.name ? 'Olá, ' + settings.name + '!' : 'Nome removido');
    };
    $('#optOnb').onclick = () => onboarding.open();
    $('#optWake').checked = settings.wake;
    $('#optWake').onchange = () => wake.set($('#optWake').checked);
    bus.on('wake', () => { $('#optWake').checked = settings.wake; });
    $('#optMix').value = settings.mix;
    $('#optMix').onchange = () => { settings.mix = $('#optMix').value; settings.save(); audio.applyMix(); toast('Ajuste aplicado'); };
    $('#optLimiter').checked = settings.limiter;
    $('#optLimiter').onchange = () => { settings.limiter = $('#optLimiter').checked; settings.save(); audio.route(); };
    $('#bkExport').onclick = exportBackup;
    $('#bkImport').onclick = () => $('#bkFile').click();
    $('#bkFile').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await importBackup(f); };
    $('#resDefaults').onclick = async () => {
      let n = 0;
      for (const d of defaultPads()) if (!padById(d.id)) { d.order = nextOrder(); pads.push(d); await savePad(d); n++; }
      board.refresh();
      toast(n ? n + ' efeitos recolocados' : 'Todos os efeitos padrão já estão lá');
    };
    $('#resAll').onclick = async () => {
      if (!confirm('Apagar todos os sons e gravações deste aparelho? Isso não pode ser desfeito.')) return;
      audio.stopAll(.05);
      await store.clearPads().catch(() => { });
      audio.buffers.clear();
      pads = defaultPads();
      for (const p of pads) await savePad(p);
      settings.cat = 'Todos'; settings.save();
      board.refresh();
      toast('Tudo apagado. Efeitos padrão recolocados.');
    };
    this.render();
  },
};

/* ================= Backup ================= */
const BACKUP_KEYS = ['sequences', 'roteiro', 'tarefas', 'sorteio', 'quiz', 'jogos'];
function abToB64(ab) {
  const bytes = new Uint8Array(ab); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToAb(b64) {
  const s = atob(b64); const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u.buffer;
}
async function exportBackup() {
  const extra = {};
  for (const k of BACKUP_KEYS) { const v = await kvGet(k, undefined); if (v !== undefined) extra[k] = v; }
  const out = {
    app: 'painel-festa', version: 2, date: new Date().toISOString(),
    phrases: await kvGet('phrases', []),
    pads: sorted().map(p => ({ ...p, src: p.src.type === 'data' ? { type: 'data', mime: p.src.mime, b64: abToB64(p.src.data) } : p.src })),
    extra, prefs: { name: settings.name, modules: settings.modules },
  };
  const name = 'painel-festa-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  const file = new File([JSON.stringify(out)], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] }) && /Mobi|Android|iPhone|iPad/.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: 'Backup do Painel da Festa' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast('Arquivo inválido'); }
  if (data?.app !== 'painel-festa' || !Array.isArray(data.pads)) return toast('Este arquivo não é um backup do Painel');
  let n = 0;
  for (const raw of data.pads) {
    if (!raw?.id || !raw.src) continue;
    const p = { ...raw };
    if (p.src.type === 'data') {
      if (!p.src.b64) continue;
      p.src = { type: 'data', mime: p.src.mime || '', data: b64ToAb(p.src.b64) };
    } else if (p.src.type !== 'synth' || !synth.DEFS[p.src.key]) continue;
    const i = pads.findIndex(x => x.id === p.id);
    if (i >= 0) pads[i] = p; else { p.order = nextOrder(); pads.push(p); }
    audio.buffers.delete(p.id);
    await savePad(p); n++;
  }
  if (Array.isArray(data.phrases)) {
    const cur = await kvGet('phrases', []) || [];
    for (const s of data.phrases) if (typeof s === 'string' && !cur.includes(s)) cur.push(s);
    await kvSet('phrases', cur);
  }
  // dados dos módulos (backup versão 2)
  const ex = data.extra && typeof data.extra === 'object' ? data.extra : {};
  for (const k of BACKUP_KEYS) {
    if (ex[k] === undefined) continue;
    if (k === 'sequences' || k === 'roteiro') {
      const cur = await kvGet(k, []) || [];
      for (const it of Array.isArray(ex[k]) ? ex[k] : []) {
        if (!it?.id) continue;
        const i = cur.findIndex(x => x.id === it.id);
        if (i >= 0) cur[i] = it; else cur.push(it);
      }
      await kvSet(k, cur);
    } else await kvSet(k, ex[k]);
  }
  if (data.prefs) {
    if (!settings.name && typeof data.prefs.name === 'string') { settings.name = data.prefs.name.slice(0, 30); renderGreet(); }
    if (Array.isArray(data.prefs.modules)) App.setModules([...settings.modules, ...data.prefs.modules.filter(m => !settings.modules.includes(m))]);
    settings.save();
  }
  bus.emit('data'); bus.emit('name');
  board.refresh();
  ajustes.render();
  toast(n + ' sons importados');
}

/* ---------- Instalação ---------- */
let deferredPrompt = null;
function renderInstall() {
  const box = $('#installBox');
  box.innerHTML = '';
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const p = h('p', { class: 'muted small' });
  if (standalone) { p.textContent = 'Instalado na tela inicial.'; box.append(p); return; }
  if (deferredPrompt) {
    box.append(h('button', {
      class: 'btn primary', type: 'button', html: ic('download') + '<span>Instalar o app</span>',
      onclick: async () => { deferredPrompt.prompt(); await deferredPrompt.userChoice.catch(() => { }); deferredPrompt = null; renderInstall(); },
    }));
    return;
  }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  p.textContent = ios
    ? 'No iPhone: abra no Safari, toque em Compartilhar e em "Adicionar à Tela de Início".'
    : 'No Android (Chrome): menu ⋮ → "Instalar app" ou "Adicionar à tela inicial".';
  box.append(p);
}

/* ================= Início ================= */
async function boot() {
  const persistent = await store.init();
  try { pads = await store.pads(); } catch { pads = []; }
  const seeded = await store.get('seeded').catch(() => false);
  // quem já usava a versão anterior mantém tudo e ganha os mesmos módulos de antes
  App.legacy = settings.existed || !!seeded || pads.length > 0;
  if (!pads.length && !seeded) {
    pads = defaultPads();
    for (const p of pads) await store.putPad(p).catch(() => { });
    await store.set('seeded', true).catch(() => { });
  }
  if (!settings.modules) settings.modules = LEGACY_MODULES.slice();
  settings.modules = settings.modules.filter(id => Modules.byId[id]);
  settings.save();

  // topo
  $('#master').value = Math.round(settings.master * 100);
  $('#masterOut').textContent = $('#master').value + '%';
  $('#master').oninput = () => { audio.setMaster($('#master').value / 100); $('#masterOut').textContent = $('#master').value + '%'; };
  // diálogos abertos pelo código também pintam os controles deslizantes
  const showModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () { showModal.call(this); paintRanges(this); };
  $('#master').onchange = () => settings.save();
  $('#stopAll').onclick = () => audio.stopAll();
  bus.on('voices', renderPlaying);
  bus.on('seq', renderPlaying);
  renderGreet();

  // telas dos módulos (todas são montadas; só as ligadas aparecem nas abas)
  const views = $('#views');
  for (const m of Modules.list) {
    if (!m.html) continue;
    const sec = h('section', { class: 'view', id: 'v-' + m.id, hidden: true });
    sec.innerHTML = m.html;
    views.append(sec);
    sec.querySelectorAll('dialog').forEach(d => document.body.append(d)); // diálogos fora de seções ocultas
    m.section = sec;
  }
  for (const m of Modules.list) {
    try { await m.init?.(m.section); } catch (e) { console.error('Falha ao iniciar o módulo ' + m.id, e); }
  }

  ajustes.init();
  onboarding.init();
  App.renderNav();
  App.show(settings.view || Modules.views()[0]?.id);

  $('#splash').onclick = () => splash.hide();
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; renderInstall(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; renderInstall(); });
  renderInstall();

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]') || e.target.closest('input, textarea, select')) return;
    audio.stopAll();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (settings.wake && !wake.lock) wake.set(true);
      if (audio.ctx && audio.ctx.state !== 'running') audio.ctx.resume().catch(() => { });
      renderGreet();
    }
  });
  if (settings.wake) wake.set(true);
  bus.on('lock', () => { if (!App.valid(App.view)) App.show(App.view); App.markNav(); });

  if (!settings.onboarded) onboarding.open();
  else splash.show();
  if (!persistent) toast('Atenção: este navegador não está salvando os sons (modo privado?)', 5000);

  // offline
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    navigator.serviceWorker.register('sw.js').catch(() => { });
  }
}

boot();
