// Netlify Function — Proxy token OLSX
// Sert l'URL iframe OLSX sans exposer le token dans le code source HTML
// Configurer OLSX_TOKEN dans les variables d'environnement Netlify
// Endpoint : /.netlify/functions/olsx-token
// Seul appelant légitime : /simulateur (fetch même origine au chargement).
//
// Limite assumée : le token finit de toute façon dans le `src` de l'iframe,
// visible par tout visiteur du simulateur. Ce qui suit ne le rend pas secret ;
// ça empêche seulement un autre site de l'utiliser depuis un navigateur et
// une boucle de script d'épuiser les invocations. La vraie protection est une
// restriction du token au domaine areprog.fr côté OLSX, si l'éditeur la propose.

const { checkRateLimit } = require('./_lib/rate-limit');

const ACAO = 'https://areprog.fr';

// Hôtes autorisés dans Origin / Referer. *.netlify.app garde les deploy
// previews fonctionnels (le CORS empêche de toute façon un autre site de lire
// la réponse depuis un navigateur).
function hoteAutorise(valeur) {
  if (!valeur) return null; // en-tête absent : pas de verdict
  let host;
  try { host = new URL(valeur).hostname; } catch (e) { return false; }
  return host === 'areprog.fr' || host === 'www.areprog.fr' ||
    host === 'localhost' || host === '127.0.0.1' ||
    host.endsWith('.netlify.app');
}

// Le limiteur a besoin de Firestore. Sans FIREBASE_SERVICE_ACCOUNT, ou en cas
// de panne, on renvoie null et on laisse passer : le simulateur ne doit jamais
// tomber à cause du limiteur.
function getDb() {
  try {
    const admin = require('firebase-admin');
    if (!admin.apps.length) {
      const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
      if (!raw) return null;
      const creds = typeof raw === 'string' ? JSON.parse(raw) : raw;
      admin.initializeApp({ credential: admin.credential.cert(creds) });
    }
    return admin.firestore();
  } catch (e) {
    console.warn('olsx-token : Firestore indisponible, limiteur sauté —', e.message);
    return null;
  }
}

function reponse(statusCode, body, extra) {
  return {
    statusCode,
    headers: Object.assign({
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': ACAO,
      'Cache-Control': 'no-store',
      'Vary': 'Origin, Referer',
    }, extra || {}),
    body: JSON.stringify(body),
  };
}

exports.handler = async function(event) {
  const h = event.headers || {};

  // Un navigateur envoie un Referer (politique strict-origin-when-cross-origin
  // du site) et, en cross-origin, un Origin. Si l'un des deux est présent et
  // pointe ailleurs qu'areprog.fr, on refuse. Les deux absents (extension qui
  // supprime le Referer, navigateur strict) : on laisse passer, pour ne pas
  // casser le simulateur chez ces visiteurs — le limiteur prend le relais.
  const verdicts = [hoteAutorise(h.origin || h.Origin), hoteAutorise(h.referer || h.Referer)];
  if (verdicts.includes(false)) {
    return reponse(403, { error: 'Origine non autorisée' });
  }

  const token = process.env.OLSX_TOKEN;
  if (!token) {
    return reponse(500, { error: 'OLSX_TOKEN non configuré dans les variables Netlify' });
  }

  // 30 chargements du simulateur par IP / 10 min : large pour un visiteur
  // (ou un garage derrière une même IP), bloque une boucle.
  const db = getDb();
  if (db) {
    const rl = await checkRateLimit(db, event, 'olsx-token', { max: 30, windowMs: 10 * 60 * 1000 });
    if (rl.limited) {
      return reponse(429, { error: 'Trop de requêtes, réessayez dans quelques minutes.' }, { 'Retry-After': '600' });
    }
  }

  const params = new URLSearchParams({
    token:       token,
    lang:        'fr',
    darkmode:    'on',
    color:       'sky',
    descriptions:'on',
    currency:    '€',
    hideprice:   'on',
    mailcontact: 'arthur@areprog.fr',
  });

  return reponse(200, { url: 'https://api.olsx.eu/iframe?' + params.toString() });
};
