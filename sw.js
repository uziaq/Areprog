// AREPROG — Service Worker v3
// Cache hors-ligne + notifications push en arrière-plan

// Incrémenter à chaque changement de stratégie : l'activation purge les
// anciens caches, y compris les réponses erronées qu'ils contenaient.
var CACHE_NAME = 'areprog-v4';
var OFFLINE_URLS = [
  '/gestion',
  '/gestion.html',
  '/gestion.css',
  '/gestion.js',
  '/codages-data.js',
  '/favicon-32x32.png',
  '/favicon-512.png',
  '/logo-nav.png',
];

// Installation — pré-cacher les ressources essentielles
self.addEventListener('install', function(e) {
  e.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      // fetch individuel pour éviter qu'une 404 bloque toute l'installation
      return Promise.all(
        OFFLINE_URLS.map(function(url) {
          return fetch(url).then(function(r) {
            if (r.ok) return cache.put(url, r);
          }).catch(function() {
            console.warn('[SW] Impossible de cacher:', url);
          });
        })
      );
    }).then(function() {
      return self.skipWaiting();
    })
  );
});

// Activation — supprimer les anciens caches
self.addEventListener('activate', function(e) {
  e.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys.filter(function(k){ return k !== CACHE_NAME; })
            .map(function(k){ return caches.delete(k); })
      );
    }).then(function() {
      return clients.claim();
    })
  );
});

// Fetch — stratégie Network First avec fallback cache
self.addEventListener('fetch', function(e) {
  var url = new URL(e.request.url);

  // Ne pas intercepter les requêtes Firebase, OLSX
  if (url.hostname.includes('firebase') ||
      url.hostname.includes('googleapis') ||
      url.hostname.includes('olsx') ||
      url.hostname.includes('netlify') ||
      url.hostname.includes('jsdelivr') ||
      url.hostname.includes('cloudflare')) {
    return;
  }

  // Back-office (/gestion, sa feuille de style, ses scripts) : Network First,
  // fallback cache. Les fichiers portent un ?v= : le fallback l'ignore.
  var GESTION_ASSETS = ['/gestion.css', '/gestion.js', '/codages-data.js'];
  if (GESTION_ASSETS.indexOf(url.pathname) !== -1) {
    e.respondWith(
      fetch(e.request)
        .then(function(response) {
          if (response && response.ok) {
            var clone = response.clone();
            caches.open(CACHE_NAME).then(function(cache) {
              cache.put(e.request, clone);
            });
          }
          return response;
        })
        .catch(function() {
          return caches.match(e.request, { ignoreSearch: true });
        })
    );
    return;
  }

  // Pour la page /gestion : Network First, fallback cache
  if (url.pathname === '/gestion' || url.pathname === '/gestion.html') {
    e.respondWith(
      fetch(e.request)
        .then(function(response) {
          var clone = response.clone();
          caches.open(CACHE_NAME).then(function(cache) {
            cache.put(e.request, clone);
          });
          return response;
        })
        .catch(function() {
          // caches.match() renvoie toujours une Promise : un `||` ne
          // basculerait jamais sur la seconde clé.
          return caches.match('/gestion.html').then(function(hit) {
            return hit || caches.match('/gestion');
          });
        })
    );
    return;
  }

  // Images et polices : on sert le cache immédiatement, puis on rafraîchit en
  // arrière-plan — sans quoi une image remplacée reste périmée indéfiniment,
  // le nom de fichier ne portant pas d'empreinte.
  if (url.pathname.match(/\.(png|jpg|webp|ico|woff2?)$/)) {
    e.respondWith(
      caches.match(e.request).then(function(cached) {
        var network = fetch(e.request).then(function(response) {
          // Ne jamais mémoriser une 404 ou une 502 passagère.
          if (response && response.ok) {
            var clone = response.clone();
            caches.open(CACHE_NAME).then(function(cache) {
              cache.put(e.request, clone);
            });
          }
          return response;
        }).catch(function() {
          return cached;
        });
        return cached || network;
      })
    );
  }
});

// Réception d'un push (envoyé par netlify/function/_lib/push.js)
self.addEventListener('push', function(e) {
  var data = {};
  try { data = e.data ? e.data.json() : {}; } catch (err) { data = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(
    self.registration.showNotification(data.title || 'AREPROG', {
      body: data.body || '',
      icon: '/favicon-512.png',
      badge: '/favicon-32x32.png',
      // Un tag distinct par événement : deux demandes ne s'écrasent pas.
      tag: data.tag || ('areprog-' + Date.now()),
      data: { url: data.url || '/gestion' },
    })
  );
});

// Clic sur notification : ouvre (ou ramène) la gestion sur le bon onglet
self.addEventListener('notificationclick', function(e) {
  e.notification.close();
  var cible = new URL((e.notification.data && e.notification.data.url) || '/gestion', self.location.origin).href;
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (new URL(c.url).pathname.indexOf('/gestion') === 0 && 'focus' in c) {
          c.postMessage({ type: 'OUVRIR_URL', url: cible });
          return c.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(cible);
    })
  );
});

// Messages depuis la page (rappels programmés)
// Attention : un Service Worker est arrêté après quelques dizaines de secondes
// d'inactivité, donc seuls les rappels très proches partent réellement. Les
// rappels fiables sont envoyés par la fonction planifiée rdv-rappels
// (e-mail + SMS) ; ceci n'est qu'un complément opportuniste.
self.addEventListener('message', function(e) {
  if (e.data && e.data.type === 'SCHEDULE_NOTIF') {
    var rdv = e.data.rdv;
    var delay = e.data.delay;
    setTimeout(function() {
      self.registration.showNotification('📅 Rappel AREPROG', {
        body: rdv.heure + ' — ' + rdv.title + (rdv.lieu ? '\n📍 ' + rdv.lieu : ''),
        icon: '/favicon-512.png',
        badge: '/favicon-32x32.png',
        tag: 'areprog-rdv-' + rdv.id,
      });
    }, delay);
  }
});
