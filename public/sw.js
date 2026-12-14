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
