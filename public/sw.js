// Service worker mínimo: permite instalar o painel como app e abrir a
// última versão vista quando o balcão fica sem internet.
//
// Estratégia "rede primeiro": páginas e arquivos do site sempre vêm da
// rede quando há conexão (nada de dashboard desatualizado). O cache só é
// usado como reserva offline. Chamadas ao Supabase (outro domínio) não
// passam por aqui.
const CACHE = 'gestao-equipe-v3';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(chaves => Promise.all(chaves.filter(c => c !== CACHE).map(c => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(CACHE).then(c => c.put(req, copia));
        }
        return res;
      })
      .catch(() => caches.match(req).then(r => r ?? Response.error())),
  );
});

// Web Push: preserve the existing offline strategy and constrain navigation
// to this application's own service worker scope.
function notificationTarget(value) {
  const scope = new URL(self.registration.scope);
  try {
    const target = new URL(typeof value === 'string' ? value : '', scope);
    if (target.origin === scope.origin && target.pathname.startsWith(scope.pathname)) return target.href;
  } catch {}
  return scope.href;
}

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data?.json() ?? {}; } catch {}
  if (!payload || typeof payload !== 'object') payload = {};
  const title = typeof payload.title === 'string' ? payload.title.slice(0, 120) : 'Gestão de Equipe';
  const body = typeof payload.body === 'string' ? payload.body.slice(0, 300) : 'Você tem um novo comunicado.';
  event.waitUntil(self.registration.showNotification(title || 'Gestão de Equipe', {
    body,
    icon: new URL('apple-touch-icon.png', self.registration.scope).href,
    data: { url: notificationTarget(payload.url) },
    ...(typeof payload.tag === 'string' && payload.tag ? { tag: payload.tag.slice(0, 128) } : {}),
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = notificationTarget(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => client.url === url);
    if (existing) return existing.focus();
    return self.clients.openWindow(url);
  })());
});
