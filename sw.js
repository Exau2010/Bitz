'use strict';

/* ==========================================================================
   SERVICE WORKER — Lecteur Musical
   Stratégie :
   - App shell (HTML/CSS/JS/manifest/icônes) : Cache First avec mise à jour
     silencieuse en arrière-plan (et fallback réseau si jamais absent du cache).
   - Navigation (chargement de la page) : Network First avec repli sur le
     cache, pour que l'app démarre même sans connexion.
   - Ressources tierces (ex: Google Fonts) : Stale-While-Revalidate, mises en
     cache au premier chargement puis servies même hors ligne ensuite.
   - Fichiers audio (locaux via blob:, ou distants via une URL http(s) et
     requêtes "Range") : jamais interceptés, laissés au comportement natif
     du navigateur.
   ========================================================================== */

// Incrémenter ce numéro de version à chaque déploiement pour forcer
// la mise à jour du cache chez les utilisateurs.
const CACHE_VERSION = 'v1';
const STATIC_CACHE = `lecteur-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `lecteur-runtime-${CACHE_VERSION}`;
const ALL_CACHES = [STATIC_CACHE, RUNTIME_CACHE];

// Fichiers de l'app shell à mettre en cache dès l'installation.
// Chemins relatifs pour fonctionner quel que soit le sous-dossier de déploiement.
const STATIC_ASSETS = [
  './',
  './index.html',
  './style.css',
  './script.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

/* ---------- INSTALL : mise en cache de l'app shell ---------- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      // addAll échoue globalement si une seule ressource échoue : on met donc
      // en cache individuellement pour ne pas bloquer l'installation si une
      // icône temporaire (encore inexistante) manque.
      await Promise.all(
        STATIC_ASSETS.map((url) =>
          cache.add(url).catch((err) => {
            console.warn('[SW] Impossible de mettre en cache :', url, err);
          })
        )
      );
      // Active immédiatement le nouveau SW sans attendre la fermeture des onglets.
      await self.skipWaiting();
    })()
  );
});

/* ---------- ACTIVATE : nettoyage des anciens caches ---------- */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !ALL_CACHES.includes(key))
          .map((key) => caches.delete(key))
      );
      // Prend le contrôle des pages déjà ouvertes.
      await self.clients.claim();
    })()
  );
});

/* ---------- FETCH : routage selon le type de requête ---------- */
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // On ne gère que les requêtes GET.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Ne jamais intercepter les fichiers locaux sélectionnés par l'utilisateur
  // (blob:) ni les données inline (data:).
  if (url.protocol === 'blob:' || url.protocol === 'data:') return;

  // Ne jamais intercepter le streaming audio (requêtes par plages d'octets),
  // qu'il s'agisse de fichiers locaux ou de liens audio distants : on laisse
  // le navigateur gérer nativement le "seek" et le buffering.
  if (request.headers.has('range')) return;

  // Ne jamais mettre en cache l'élément <audio> lui-même quand il pointe vers
  // une URL audio distante (mp3, wav, etc.) : conformément au cahier des
  // charges, ces liens ne doivent pas fonctionner hors ligne.
  if (request.destination === 'audio') return;

  // Navigation (chargement/rechargement de la page) : Network First.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
    return;
  }

  if (url.origin === self.location.origin) {
    // Ressources statiques de l'app (CSS, JS, JSON, icônes) : Cache First.
    event.respondWith(cacheFirst(request));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    // Google Fonts : Stale-While-Revalidate pour fonctionner hors ligne
    // après un premier chargement en ligne.
    event.respondWith(staleWhileRevalidate(request));
  }
  // Toute autre requête cross-origin (ex: lien audio distant) : on ignore et
  // on laisse le navigateur faire une requête réseau classique.
});

/* ---------- Stratégies de cache ---------- */

// Cache First : sert le cache si présent, sinon va chercher sur le réseau
// et met à jour le cache pour la prochaine fois.
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    // Hors ligne et absent du cache : rien à servir.
    return cached || Response.error();
  }
}

// Network First : tente le réseau en priorité (pour avoir la dernière
// version de la page), puis se replie sur le cache si hors ligne.
async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await caches.match(request);
    return cached || caches.match('./index.html');
  }
}

// Stale-While-Revalidate : répond immédiatement avec le cache si disponible
// tout en rafraîchissant le cache en arrière-plan pour la prochaine visite.
async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);

  const networkFetch = fetch(request)
    .then((response) => {
      cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);

  return cached || networkFetch;
}

/* ---------- Mise à jour pilotée par la page ---------- */
// Permet à script.js de demander l'activation immédiate d'un nouveau SW
// détecté (voir la gestion de 'updatefound' côté client).
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
});
