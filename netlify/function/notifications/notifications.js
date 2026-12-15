// Netlify Function — notifications push de la gestion (cf. _lib/push.js)
// Réservée aux utilisateurs authentifiés (jeton Firebase de gestion.html).
//
// GET                                   → { publicKey, types, appareils }
// POST {action:'abonner', subscription, appareil} → enregistre cet appareil
// POST {action:'desabonner', endpoint}  → le retire
// POST {action:'retirer', id}           → retire un autre appareil de la liste
// POST {action:'type', endpoint, type, actif} → coupe / rétablit un type sur cet appareil
// POST {action:'test', endpoint}        → notification d'essai sur cet appareil

const admin = require('firebase-admin');
const MA = require('../_lib/mails-auto');
const push = require('../_lib/push');

const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];

function initAdmin() {
  if (admin.apps.length) return;
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
}

async function requireAuth(event) {
  const header = event.headers.authorization || event.headers.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return null;
  try { return await admin.auth().verifyIdToken(m[1]); } catch (e) { return null; }
}

// Seuls les services push des navigateurs (FCM, Mozilla, Apple, Windows) :
// le serveur ne doit pas pouvoir être envoyé vers une adresse quelconque.
function endpointValide(u) {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' && /(^|\.)(googleapis\.com|mozilla\.com|mozaws\.net|push\.apple\.com|notify\.windows\.com)$/.test(x.hostname);
  } catch (e) { return false; }
}

function typesPush() {
  return MA.TYPES.filter((t) => MA.PUSH[t.id]).map((t) => ({ id: t.id, groupe: t.groupe, titre: MA.PUSH[t.id].titre }));
}

exports.handler = async (event) => {
  const origin = event.headers.origin || event.headers.Origin || '';
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
  const rep = (code, obj) => ({ statusCode: code, headers: cors, body: JSON.stringify(obj) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'GET' && event.httpMethod !== 'POST') return rep(405, { error: 'Method Not Allowed' });
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return rep(403, { error: 'Origine non autorisée' });

  try {
    initAdmin();
    const caller = await requireAuth(event);
    if (!caller) return rep(401, { error: 'Authentification requise' });
    const coll = admin.firestore().collection(push.COLL);

    if (event.httpMethod === 'GET') {
      const keys = await push.vapid();
      const snap = await coll.get();
      const appareils = snap.docs.map((d) => {
        const x = d.data();
        return { id: d.id, appareil: x.appareil || '', email: x.email || '', createdAt: x.createdAt || '', lastOkAt: x.lastOkAt || '', erreur: x.erreur || '', off: x.off || {} };
      }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return rep(200, { publicKey: keys.publicKey, types: typesPush(), appareils });
    }

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (e) { return rep(400, { error: 'JSON invalide' }); }
    // Retirer un autre appareil de la liste (perdu, remplacé…).
    if (body.action === 'retirer') {
      if (!/^[0-9a-f]{32}$/.test(String(body.id || ''))) return rep(400, { error: 'Appareil inconnu' });
      await coll.doc(body.id).delete();
      return rep(200, { ok: true });
    }
    const sub = body.subscription || {};
    const endpoint = body.action === 'abonner' ? sub.endpoint : body.endpoint;
    if (!endpointValide(endpoint)) return rep(400, { error: 'Abonnement invalide' });
    const id = push.idAbonnement(endpoint);
    const ref = coll.doc(id);

    if (body.action === 'abonner') {
      if (!sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return rep(400, { error: 'Abonnement invalide' });
      const prev = await ref.get();
      await ref.set({
        subscription: { endpoint: String(endpoint), keys: { p256dh: sub.keys.p256dh.slice(0, 200), auth: sub.keys.auth.slice(0, 100) } },
        appareil: String(body.appareil || '').slice(0, 80),
        email: caller.email || '',
        ...(prev.exists ? {} : { createdAt: new Date().toISOString(), off: {} }),
      }, { merge: true });
      return rep(200, { ok: true, id });
    }
    if (body.action === 'desabonner') {
      await ref.delete();
      return rep(200, { ok: true });
    }
    const snap = await ref.get();
    if (!snap.exists) return rep(404, { error: 'Appareil non abonné' });
    if (body.action === 'type') {
      if (!MA.PUSH[body.type] || typeof body.actif !== 'boolean') return rep(400, { error: 'Paramètres invalides' });
      await ref.update({ ['off.' + body.type]: body.actif ? admin.firestore.FieldValue.delete() : true });
      return rep(200, { ok: true });
    }
    if (body.action === 'test') {
      const n = await push.notifier('test', { title: '🔔 AREPROG', body: 'Les notifications fonctionnent sur cet appareil.', url: '/gestion' }, id);
      if (!n) {
        const apres = await ref.get();
        return rep(502, { error: apres.exists ? 'Envoi refusé par le service push (' + (apres.data().erreur || 'erreur') + ')' : 'Abonnement expiré : réactivez les notifications.' });
      }
      return rep(200, { ok: true });
    }
    return rep(400, { error: 'Action inconnue' });
  } catch (e) {
    console.error('notifications :', e);
    return rep(500, { error: 'Erreur serveur' });
  }
};
