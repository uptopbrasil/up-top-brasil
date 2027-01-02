/* Up Top Brasil — baixar/instalar o aplicativo web (PWA).
   Android/computador: usa o convite oficial do navegador quando ele oferece.
   iPhone/iPad e navegadores sem convite: mostra o passo a passo simples. */
(function () {
  'use strict';
  let deferredPrompt = null;

  const isStandalone = () => {
    try {
      return window.matchMedia('(display-mode: standalone)').matches ||
        window.navigator.standalone === true;
    } catch (e) { return window.navigator.standalone === true; }
  };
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
      setHelp((navigator.onLine === false ? 'Sem conexão agora — a instalação continua disponível pelo menu do navegador. ' : '') + instructions());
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

  // Atualização v48: registra o service worker com versão e recarrega UMA
  // vez quando ele assume. Offline ou trocando Wi-Fi <-> dados móveis,
  // nada quebra: registro/update falham em silêncio e tentam de novo ao
  // voltar a conexão. Sessão/localStorage nunca é apagado aqui; caches
  // antigos só saem depois que o service worker novo está ativo, para a
  // casca offline antiga continuar valendo se a atualização não completar.
  const APP_VERSION = '1.5'; // versão pública; health com versão diferente recarrega uma vez (atualização instantânea)
  const CURRENT_CACHE = 'up-top-pwa-1.5-autocomplete-lista-acima';
  const CURRENT_TILE_CACHE = 'up-top-tiles-1.5';
  function purgeOldCaches() {
    if (!('caches' in window)) return;
    // Só limpa com o service worker v48 já no comando; antes disso a
    // casca antiga é a reserva offline e não pode sumir.
    const controller = 'serviceWorker' in navigator && navigator.serviceWorker.controller;
    let controllerV=null; try { controllerV = controller ? new URL(controller.scriptURL).searchParams.get('v') : null; } catch (e) {}
    if (controller && controllerV !== APP_VERSION) return;
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(k => (k.startsWith('up-top-pwa-') || k.startsWith('up-top-tiles-')) &&
                     k !== CURRENT_CACHE && k !== CURRENT_TILE_CACHE)
        .map(k => caches.delete(k))))
      .catch(() => {});
  }
  if ('serviceWorker' in navigator && window.isSecureContext) {
    let reloading = false;
    function reloadOnceFor(version) {
      if (reloading || !version || version === APP_VERSION) return;
      try {
        const key = 'uptop_sw_reloaded_' + version;
        if (sessionStorage.getItem(key) === '1') return;
        sessionStorage.setItem(key, '1');
      } catch (e) { /* trava em memória abaixo */ }
      reloading = true;
      const url = new URL(window.location.href);
      url.searchParams.set('appv', version);
      window.location.replace(url.href);
    }
    function controllerVersion() {
      const c = navigator.serviceWorker.controller;
      try { return c ? new URL(c.scriptURL).searchParams.get('v') : null; } catch (e) { return null; }
    }
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      purgeOldCaches();
      reloadOnceFor(controllerVersion());
    });
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data && event.data.type === 'UPTOP_VERSION_ACTIVATED') {
        purgeOldCaches();
        reloadOnceFor(event.data.version);
      }
    });
    let registration = null;
    let registering = false;
    let lastUpdateCheck = 0;
    function checkForUpdate(force) {
      if (!registration || navigator.onLine === false) return;
      const now = Date.now();
      if (!force && now - lastUpdateCheck < 15000) return;
      lastUpdateCheck = now;
      registration.update().catch(() => {});
      // Detecta versão nova no servidor mesmo se o SW ainda não trocou.
      fetch('/api/health', { cache: 'no-store' }).then(r => r.json()).then(j => {
        if (j && j.version && j.version !== APP_VERSION) {
          registration.update().catch(() => {});
          setTimeout(() => reloadOnceFor(j.version), 2500);
        }
      }).catch(() => {});
    }
    function register(force) {
      if (registering) return;
      if (registration) { checkForUpdate(force); return; }
      registering = true;
      navigator.serviceWorker.register('/service-worker.js?v=' + APP_VERSION, { scope: '/', updateViaCache: 'none' })
        .then(reg => {
          registration = reg;
          const promote = worker => { if (worker) { try { worker.postMessage({ type: 'SKIP_WAITING' }); } catch (e) {} } };
          promote(reg.waiting);
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed') promote(installing);
            });
          });
          if (reg.active) purgeOldCaches();
          checkForUpdate(true);
        })
        .catch(() => { /* offline: tenta de novo no evento online */ })
        .then(() => { registering = false; });
    }
    register(true);
    window.addEventListener('load', () => register(true));
    window.addEventListener('online', () => register(true));
    window.addEventListener('focus', () => register(true));
    window.addEventListener('pageshow', () => register(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') register(true);
    });
    setInterval(() => { if (document.visibilityState === 'visible') checkForUpdate(false); }, 30000);
  }

  window.UpTopPwaInstall = { install, instructions, isStandalone };
})();
