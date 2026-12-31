// 今のアプリと同じ sw.js を入れる（エンジンも同じ場所の物を使うため）。最初の1回だけ、設定を効かせるためにページを読み込み直す。
// うまくいかなくても、エンジンが使えないだけで復習はふつうにできる。
(() => {
  if (window.crossOriginIsolated || !('serviceWorker' in navigator)) return;
  const KEY = 'shogiIsolateTried';
  const reload = () => {
    try {
      if (sessionStorage.getItem(KEY)) return;
      sessionStorage.setItem(KEY, '1');
    } catch { return; }
    location.reload();
  };
  if (navigator.serviceWorker.controller) reload();
  else navigator.serviceWorker.addEventListener('controllerchange', reload);
  navigator.serviceWorker.register('../sw.js').catch(() => {});
})();
