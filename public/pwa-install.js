/* Up Top Brasil — baixar/instalar o aplicativo web (PWA).
   Android/computador: usa o convite oficial do navegador quando ele oferece.
   iPhone/iPad e navegadores sem convite: mostra o passo a passo simples. */
(function () {
  'use strict';
  let deferredPrompt = null;

  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  const ua = navigator.userAgent || '';
  const isIOS = /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);

  function buttons() { return Array.from(document.querySelectorAll('[data-pwa-install]')); }
  function helps() { return Array.from(document.querySelectorAll('[data-pwa-help]')); }

  function setHelp(text) {
    helps().forEach(el => {
      el.textContent = text || '';
      el.hidden = !text;
    });
  }

  function refresh() {
    const installed = isStandalone();
    buttons().forEach(btn => {
      btn.disabled = installed;
      btn.setAttribute('aria-disabled', installed ? 'true' : 'false');
      const label = btn.querySelector('[data-pwa-label]') || btn;
      label.textContent = installed ? '✓ Aplicativo instalado' : '⬇ Baixar / instalar aplicativo';
    });
    if (installed) setHelp('Você já está usando o aplicativo instalado da Up Top Brasil.');
  }

  function instructions() {
    if (isIOS) {
      return 'No iPhone/iPad: toque em Compartilhar (o quadradinho com seta para cima) e depois em “Adicionar à Tela de Início”.';
    }
    if (isAndroid) {
      return 'No Android: toque no menu ⋮ do navegador e escolha “Instalar aplicativo” ou “Adicionar à tela inicial”.';
    }
    return 'No computador: clique no ícone de instalar na barra de endereço ou no menu do navegador e escolha “Instalar Up Top Brasil”.';
  }

  async function install() {
    if (isStandalone()) { refresh(); return; }
    if (!deferredPrompt) {
      setHelp(instructions());
      helps().forEach(el => { if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
      return;
    }
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        setHelp('Instalando o aplicativo Up Top Brasil…');
      } else {
        setHelp(instructions());
      }
    } catch (e) {
      setHelp(instructions());
    }
    refresh();
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPrompt = event;
    setHelp('Toque no botão para instalar a Up Top Brasil neste aparelho.');
    refresh();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    setHelp('Aplicativo Up Top Brasil instalado. Abra pelo ícone na tela inicial.');
    refresh();
  });

  function init() {
    buttons().forEach(btn => {
      if (btn.dataset.pwaReady === '1') return;
      btn.dataset.pwaReady = '1';
      btn.addEventListener('click', install);
    });
    refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // Atualização forçada (v25, frase da campanha simplificada): registra o service worker com
  // versão, apaga caches antigos e recarrega UMA vez quando ele assume, para o
  // aparelho receber só Google Maps livre + 3D.
  const APP_VERSION = '20270101-v30';
  const CURRENT_CACHE = 'up-top-pwa-v30';
  if ('caches' in window) {
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CURRENT_CACHE && k !== 'up-top-tiles-v30').map(k => caches.delete(k))))
      .catch(() => {});
  }
  if ('serviceWorker' in navigator && window.isSecureContext) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return; // primeira instalação: não recarrega
      try {
        if (sessionStorage.getItem('uptop_sw_reloaded') === APP_VERSION) return;
        sessionStorage.setItem('uptop_sw_reloaded', APP_VERSION);
      } catch (e) { /* sem sessionStorage, recarrega mesmo assim uma vez */ }
      window.location.reload();
    });
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/service-worker.js?v=' + APP_VERSION, { scope: '/', updateViaCache: 'none' })
        .then(reg => {
          const promote = worker => { if (worker) worker.postMessage({ type: 'SKIP_WAITING' }); };
          promote(reg.waiting);
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) promote(installing);
            });
          });
          reg.update().catch(() => {});
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') reg.update().catch(() => {});
          });
        })
        .catch(() => {});
    });
  }

  window.UpTopPwaInstall = { install, instructions, isStandalone };
})();
