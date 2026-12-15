// Notifications push (Web Push / VAPID) vers les téléphones et ordinateurs de
// l'atelier où la gestion est ouverte en appli (PWA) et les notifications
// activées (onglet « Mails auto » → « Notifications sur cet appareil »).
//
// - Clés VAPID : variables VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY si elles
//   existent, sinon générées une fois et gardées dans Firestore
//   `pushConfig/vapid` (collection lue seulement côté serveur).
// - Abonnements : `pushAbonnements/{sha256(endpoint)[0..32]}` =
//   { subscription, appareil, email, createdAt, lastOkAt, off: {<type>: true} }.
// - notifier(type, {title, body, url, tag}) envoie à tous les appareils qui
//   n'ont pas coupé ce type ; un abonnement expiré (404/410) est supprimé.
//   Ne lève jamais : un push raté ne doit rien bloquer.

const crypto = require('crypto');
const admin = require('firebase-admin');
const webpush = require('web-push');

const COLL = 'pushAbonnements';
const SUJET = 'mailto:contact@areprog.fr';
const TIMEOUT_MS = 4000;

let vapidCache = null;

function db() { return admin.firestore(); }

function idAbonnement(endpoint) {
  return crypto.createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 32);
}

async function vapid() {
  if (vapidCache) return vapidCache;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    vapidCache = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    return vapidCache;
  }
  const ref = db().collection('pushConfig').doc('vapid');
  const s = await ref.get();
  if (s.exists && s.data().publicKey && s.data().privateKey) {
    vapidCache = { publicKey: s.data().publicKey, privateKey: s.data().privateKey };
    return vapidCache;
  }
  const k = webpush.generateVAPIDKeys();
  try {
    await ref.create({ publicKey: k.publicKey, privateKey: k.privateKey, createdAt: new Date().toISOString() });
    vapidCache = k;
  } catch (e) {
    // Créées entre-temps par un autre appel : on garde celles-là.
    const again = await ref.get();
    vapidCache = { publicKey: again.data().publicKey, privateKey: again.data().privateKey };
  }
  return vapidCache;
}

async function envoyerA(doc, payload, keys) {
  const d = doc.data();
  try {
    await webpush.sendNotification(d.subscription, JSON.stringify(payload), {
      vapidDetails: { subject: SUJET, publicKey: keys.publicKey, privateKey: keys.privateKey },
      TTL: 24 * 3600,
      urgency: 'high',
      timeout: TIMEOUT_MS,
    });
    await doc.ref.update({ lastOkAt: new Date().toISOString(), erreur: admin.firestore.FieldValue.delete() }).catch(() => {});
    return true;
  } catch (e) {
    const code = e && e.statusCode;
    if (code === 404 || code === 410) {
      await doc.ref.delete().catch(() => {});
    } else {
      console.warn('push : envoi échoué —', code || '', (e && e.message) || e);
      await doc.ref.update({ erreur: String(code || (e && e.message) || 'erreur').slice(0, 200), erreurAt: new Date().toISOString() }).catch(() => {});
    }
    return false;
  }
}

// type : id d'un mail automatique (cf. mails-auto TYPES) ou 'test'.
// seulement : id d'abonnement pour viser un seul appareil (test).
async function notifier(type, { title, body, url, tag } = {}, seulement) {
  try {
    const keys = await vapid();
    const snap = seulement
      ? { docs: [await db().collection(COLL).doc(seulement).get()].filter((d) => d.exists) }
      : await db().collection(COLL).get();
    const cibles = snap.docs.filter((d) => !(d.data().off || {})[type]);
    if (!cibles.length) return 0;
    const payload = {
      title: String(title || 'AREPROG').slice(0, 120),
      body: String(body || '').slice(0, 300),
      url: url || '/gestion',
      tag: tag || type + '-' + Date.now(),
    };
    const ok = await Promise.all(cibles.map((d) => envoyerA(d, payload, keys)));
    return ok.filter(Boolean).length;
  } catch (e) {
    console.warn('push : notifier —', e.message);
    return 0;
  }
}

module.exports = { COLL, idAbonnement, vapid, notifier };
