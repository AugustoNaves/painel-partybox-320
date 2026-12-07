'use strict';
/* Aviso de instalação na tela inicial.
   - Android/Chrome/Edge/Samsung: botão que abre a instalação nativa (beforeinstallprompt).
   - iPhone/iPad: a Apple não permite instalar por código; mostramos o caminho exato no menu.
   - Navegador interno (Instagram, Facebook, TikTok…): não instala; pedimos para abrir no navegador.
   Nunca aparece para quem já instalou, e "Agora não" esconde por 7 dias. */

const installer = {
  deferred: null,
  SNOOZE_KEY: 'painel-festa:install-snooze',
  SNOOZE_DAYS: 7,

  get standalone() {
    return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  },
  get ios() {
    if (this.android) return false;
    return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  },
  get android() { return /Android/i.test(navigator.userAgent); },
  get inApp() {
    return /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|MicroMessenger|TikTok|musical_ly|BytedanceWebview|Snapchat|LinkedInApp|WhatsApp/i.test(navigator.userAgent);
  },
  get iosBrowser() {
    const ua = navigator.userAgent;
    if (/CriOS/.test(ua)) return 'chrome';
    if (/EdgiOS/.test(ua)) return 'edge';
    if (/FxiOS/.test(ua)) return 'firefox';
    return 'safari';
  },
  /* 'prompt' | 'ios' | 'inapp' | 'android-manual' | null */
  get kind() {
    if (this.standalone) return null;
    if (this.inApp) return 'inapp';
    if (this.deferred) return 'prompt';
    if (this.android) return 'android-manual';
    if (this.ios) return 'ios';
    return null; // computador sem suporte: não incomoda
  },
  snoozed() {
    try { return Date.now() < (+localStorage.getItem(this.SNOOZE_KEY) || 0); } catch { return false; }
  },
  snooze() {
    try { localStorage.setItem(this.SNOOZE_KEY, String(Date.now() + this.SNOOZE_DAYS * 864e5)); } catch { }
  },

  init() {
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      this.deferred = e;
      this.changed();
    });
    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      this.hide();
      toast('Pronto! O Painel está na sua tela inicial.');
      this.changed();
    });
  },
  changed() {
    if (typeof renderInstall === 'function') renderInstall();
    if (this.el && !this.el.hidden) this.render(); // ex.: o prompt chegou depois do aviso manual
  },

  async prompt() {
    const d = this.deferred;
    if (!d) return false;
    this.deferred = null;
    d.prompt();
    const choice = await d.userChoice.catch(() => null);
    if (choice?.outcome !== 'accepted') this.snooze();
    this.hide();
    this.changed();
    return choice?.outcome === 'accepted';
  },

  /* Mostra o aviso depois de `delay` ms, se fizer sentido agora. */
  schedule(delay = 3000) {
    clearTimeout(this.t);
    this.t = setTimeout(() => this.maybeShow(), delay);
  },
  maybeShow() {
    if (this.snoozed() || document.body.classList.contains('locked') || document.querySelector('dialog[open]')) return;
    // no Android, dá tempo do navegador liberar a instalação nativa antes de cair no passo a passo
    if (this.kind === 'android-manual' && !this.waited) { this.waited = true; this.schedule(4000); return; }
    if (!this.kind) return;
    this.show();
  },

  copy() {
    const k = this.kind;
    if (k === 'prompt') return {
      icon: 'download',
      title: 'Instale o Painel',
      text: 'Fica na tela inicial, abre em tela cheia e funciona sem internet.',
      action: 'Instalar',
    };
    if (k === 'inapp') return {
      icon: 'upright',
      title: 'Abra no navegador para instalar',
      text: this.ios
        ? 'Este navegador de dentro do app não instala. Toque em ⋯ ou no menu e escolha "Abrir no Safari".'
        : 'Este navegador de dentro do app não instala. Toque em ⋮ e escolha "Abrir no Chrome".',
      action: 'Copiar link',
    };
    if (k === 'ios') {
      const b = this.iosBrowser;
      const steps = b === 'safari'
        ? ['Toque em <b>Compartilhar</b> <span class="ins-glyph" aria-hidden="true">' + ic('upload') + '</span> <span class="ins-note">(ou em ⋯ e depois Compartilhar)</span>', 'Escolha <b>Adicionar à Tela de Início</b>']
        : b === 'firefox'
          ? ['Abra este link no <b>Safari</b>', 'Toque em Compartilhar e em <b>Adicionar à Tela de Início</b>']
          : ['Toque em <b>Compartilhar</b> <span class="ins-glyph" aria-hidden="true">' + ic('upload') + '</span> na barra de endereço', 'Escolha <b>Adicionar à Tela de Início</b>'];
      return {
        icon: 'download', title: 'Coloque o Painel na tela inicial',
        text: 'Abre em tela cheia e funciona sem internet. São dois toques:',
        steps, arrow: b === 'safari' && !/iPad/.test(navigator.userAgent),
      };
    }
    return {
      icon: 'download', title: 'Coloque o Painel na tela inicial',
      text: 'Abre em tela cheia e funciona sem internet.',
      steps: ['Toque no menu <b>⋮</b> do navegador', 'Escolha <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>'],
    };
  },

  ensureEl() {
    if (this.el) return this.el;
    this.el = h('aside', { class: 'install-sheet', hidden: true, role: 'dialog', 'aria-labelledby': 'insTitle' });
    document.body.append(this.el);
    return this.el;
  },
  render() {
    const c = this.copy();
    const el = this.ensureEl();
    el.innerHTML = '';
    el.classList.toggle('with-arrow', !!c.arrow);
    const close = h('button', { class: 'ins-x', type: 'button', 'aria-label': 'Fechar', html: ic('x'), onclick: () => this.dismiss() });
    const head = h('div', { class: 'ins-head' },
      h('span', { class: 'ins-ico', html: ic(c.icon) }),
      h('div', { class: 'ins-txt' }, h('h2', { id: 'insTitle', text: c.title }), h('p', { text: c.text })),
      close);
    el.append(head);
    if (c.steps) {
      el.append(h('ol', { class: 'ins-steps' }, c.steps.map(s => h('li', {}, h('span', { html: s })))));
    }
    const row = h('div', { class: 'ins-row' },
      h('button', { class: 'btn', type: 'button', text: 'Agora não', onclick: () => this.dismiss() }));
    if (c.action) {
      row.append(h('button', {
        class: 'btn primary', type: 'button', text: c.action,
        onclick: () => this.kind === 'prompt' ? this.prompt() : this.copyLink(),
      }));
    }
    el.append(row);
    if (c.arrow) el.append(h('span', { class: 'ins-arrow', 'aria-hidden': 'true', html: ic('down') }));
  },
  show() {
    this.render();
    const el = this.el;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('in'));
  },
  hide() {
    const el = this.el;
    if (!el || el.hidden) return;
    el.classList.remove('in');
    setTimeout(() => { el.hidden = true; }, 260);
  },
  dismiss() { this.snooze(); this.hide(); },
  async copyLink() {
    const url = location.href.split('#')[0];
    try { await navigator.clipboard.writeText(url); toast('Link copiado. Cole no navegador.'); }
    catch { prompt('Copie o link e abra no navegador:', url); }
  },
};
installer.init();
