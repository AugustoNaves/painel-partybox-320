'use strict';
/* Módulo: Modo bloqueado — esconde editar, apagar e Ajustes (ex.: celular na mão das crianças).
   Desbloqueia segurando o cadeado por 3 s ou com um PIN de 4 dígitos. */

const lockMode = {
  usesPin() { return settings.lock.method === 'pin' && /^\d{4}$/.test(settings.lock.pin || ''); },
  apply() {
    const on = isLocked();
    document.body.classList.toggle('locked', on);
    const b = $('#lockBtn');
    b.hidden = !Modules.on('bloqueio');
    b.querySelector('.ic').innerHTML = ic(on ? 'bloqueio' : 'desbloqueio');
    b.title = on ? (this.usesPin() ? 'Bloqueado: toque para digitar o PIN' : 'Bloqueado: segure por 3 s para desbloquear') : 'Bloquear o painel';
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('on', on);
  },
  lock() {
    settings.lock.on = true; settings.save();
    this.apply(); bus.emit('lock', true);
    toast(this.usesPin() ? 'Painel bloqueado. Para sair, toque no cadeado e digite o PIN.' : 'Painel bloqueado. Para sair, segure o cadeado por 3 segundos.', 4000);
  },
  unlock() {
    settings.lock.on = false; settings.save();
    this.apply(); bus.emit('lock', false);
    toast('Painel desbloqueado');
  },
  init() {
    const b = $('#lockBtn');
    holdButton(b, 3000,
      () => { if (isLocked() && !this.usesPin()) this.unlock(); },
      () => {
        if (!isLocked()) return this.lock();
        if (this.usesPin()) this.askPin();
        else toast('Segure o cadeado por 3 segundos para desbloquear');
      });
    $('#pinForm').onsubmit = e => {
      e.preventDefault();
      if ($('#pinIn').value === settings.lock.pin) { $('#pinDlg').close(); this.unlock(); }
      else { $('#pinMsg').textContent = 'PIN incorreto. Tente de novo.'; $('#pinIn').value = ''; $('#pinIn').focus(); }
    };
    $('#pinCancel').onclick = () => $('#pinDlg').close();
    this.apply();
  },
  askPin() {
    $('#pinIn').value = ''; $('#pinMsg').textContent = '';
    $('#pinDlg').showModal();
    $('#pinIn').focus();
  },
  /* configurações próprias, mostradas em Ajustes → Módulos */
  settings(box) {
    const method = h('select', { 'aria-label': 'Forma de desbloquear' },
      h('option', { value: 'hold', text: 'Segurar o cadeado por 3 segundos' }),
      h('option', { value: 'pin', text: 'PIN de 4 dígitos' }));
    method.value = settings.lock.method === 'pin' ? 'pin' : 'hold';
    const pin = h('input', { type: 'password', inputmode: 'numeric', pattern: '[0-9]{4}', maxlength: '4', autocomplete: 'off', placeholder: '4 dígitos', value: settings.lock.pin || '' });
    const pinF = h('label', { class: 'field' }, 'PIN', pin);
    const sync = () => { pinF.hidden = method.value !== 'pin'; };
    method.onchange = () => {
      settings.lock.method = method.value; settings.save(); sync();
      if (method.value === 'pin' && !/^\d{4}$/.test(settings.lock.pin)) pin.focus();
      this.apply();
    };
    pin.onchange = () => {
      const v = pin.value.replace(/\D/g, '').slice(0, 4);
      pin.value = v;
      if (v.length !== 4) return toast('O PIN precisa ter 4 números');
      settings.lock.pin = v; settings.save(); this.apply(); toast('PIN salvo');
    };
    sync();
    box.append(
      h('label', { class: 'field' }, 'Forma de desbloquear', method),
      pinF,
      h('p', { class: 'muted small', text: 'Bloqueado, o painel esconde editar, apagar, gravar e Ajustes. Os botões de tocar continuam. Para bloquear, toque no cadeado no topo.' }),
      h('div', { class: 'btn-row' }, h('button', {
        class: 'btn', type: 'button', html: ic('bloqueio') + '<span>Bloquear agora</span>',
        onclick: () => {
          if (method.value === 'pin' && !/^\d{4}$/.test(settings.lock.pin)) return toast('Defina um PIN de 4 números primeiro');
          this.lock();
        },
      })));
  },
};

Modules.register({
  id: 'bloqueio', name: 'Modo bloqueado', icon: ICONS.bloqueio,
  desc: 'Cadeado no topo que esconde editar, apagar e Ajustes. Sai segurando 3 s ou com PIN.',
  init() { lockMode.init(); bus.on('modules', () => lockMode.apply()); },
  settings: box => lockMode.settings(box),
});
