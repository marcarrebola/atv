import {byId} from './ui.js';

export async function startPWA(status, canUpdate, notify) {
  if (!navigator.serviceWorker || !globalThis.isSecureContext || location.protocol === 'file:') {
    status('Modo sin conexión no disponible. Abre ATV desde HTTPS o localhost.');
    return;
  }
  let registration, requested = false, reloadPending = false, verified = false, failure = '';
  const paint = () => status(failure || (verified
    ? (navigator.onLine ? 'Preparada para funcionar sin conexión' : 'Sin conexión · agenda disponible')
    : 'Preparando el arranque sin conexión…'));
  const check = () => {
    navigator.serviceWorker.controller?.postMessage({type:'CHECK_OFFLINE'});
    paint();
  };
  navigator.serviceWorker.addEventListener('message',({data}) => {
    if (data?.type === 'OFFLINE_STATUS') {
      verified = data.ready;
      failure = verified ? '' : 'Faltan recursos para abrir sin conexión. Recarga con Internet.';
      paint();
    }
    if (data?.type === 'UPDATE_BLOCKED') {
      requested = false;
      notify('Cierra las otras ventanas de ATV y vuelve a pulsar Actualizar ahora.',true);
    }
    if (data?.type === 'PRECACHE_ERROR') {
      if (verified) notify('La nueva versión no pudo descargarse. La versión actual sigue disponible.',true);
      else { failure = 'No se completó la descarga para uso sin conexión. Recarga con Internet.'; paint(); }
    }
  });
  navigator.serviceWorker.addEventListener('controllerchange',() => {
    if (requested) {
      requested = false;
      if (canUpdate()) { location.reload(); return; }
      reloadPending = true;
      offer();
      notify('Termina el formulario o el guardado y pulsa Actualizar ahora para recargar ATV.',true);
    }
    check();
  });
  window.addEventListener('online',check);
  window.addEventListener('offline',paint);
  const offer = () => { byId('update').hidden = !(reloadPending || (registration?.waiting && navigator.serviceWorker.controller)); };
  byId('apply-update').onclick = () => {
    if (!canUpdate()) { notify('Termina el formulario o el guardado antes de actualizar.',true); return; }
    if (reloadPending) { location.reload(); return; }
    if (!registration?.waiting) return;
    requested = true;
    registration.waiting.postMessage({type:'ACTIVATE_UPDATE'});
  };
  try {
    registration = await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
    const watch = worker => worker?.addEventListener('statechange',() => {
      offer();
      if (worker.state === 'redundant' && !verified && !navigator.serviceWorker.controller) {
        failure = 'La preparación de recursos sin conexión ha fallado. Recarga con Internet.';
        paint();
      }
    });
    watch(registration.installing);
    registration.addEventListener('updatefound',() => watch(registration.installing));
    offer();
    check();
    document.addEventListener('visibilitychange',() => {
      if (!document.hidden && navigator.onLine) registration.update().catch(() => {});
    });
  } catch {
    failure = 'No se pudo registrar el modo sin conexión. Comprueba que ATV está en HTTPS.';
    paint();
  }
}
