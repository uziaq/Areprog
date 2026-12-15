// Netlify Function — expéditions Sendcloud (API v3) pour la boutique et les retours de réparation.
//   POST /livraison           actions de la gestion (jeton Firebase obligatoire) :
//     { action: 'options', poids }                       → options d'expédition FR → FR avec prix
//     { action: 'etiquette', ref: 'leads:<id>', code, contrat, poids, sens } → crée l'expédition, renvoie le PDF
//     { action: 'pdf', ref, sens }                       → retélécharge l'étiquette déjà créée
//     { action: 'notifier', ref, etape }                 → e-mail de suivi de l'étape en cours (_lib/suivi.js)
//   Étiquette retour : refusée (402, `solde: true`) tant que les factures du dossier ne
//   sont pas réglées, sauf `force: true`. La gestion peut la programmer à la place
//   (`reparation.retourAuto`) : le webhook Stripe la crée au paiement du solde.
//   sens : 'retour' (défaut, atelier → client) ou 'aller' (étiquette prépayée du client
//   vers l'atelier, d'ordinaire créée toute seule au paiement de l'acompte, cf. paiement.js).
//   POST /livraison/webhook   événements Sendcloud (parcel_status_changed), signés en
//                             HMAC-SHA256 du corps brut (en-tête Sendcloud-Signature).
//
// Env vars (Netlify) :
//   SENDCLOUD_PUBLIC_KEY, SENDCLOUD_SECRET_KEY : clés de l'intégration API Sendcloud   (requis)
//   SENDCLOUD_WEBHOOK_SECRET                   : clé de signature du webhook            (requis pour /webhook)
//   SENDCLOUD_SENDER_ADDRESS_ID                : adresse d'expédition Sendcloud          (optionnel, sinon la 1re du compte)
//   FIREBASE_SERVICE_ACCOUNT                                                               (requis)
//
// Code Sendcloud partagé : _lib/sendcloud.js. Le dossier garde l'expédition de retour dans `reparation.colis` = {sendcloudId, parcelId, transporteur,
// option, suiviUrl, statut, statutLe, creeLe} et le n° de suivi dans `reparation.suiviColis`
// (affiché dans l'espace client). Pour la boutique, `reparation.boutique.transporteur/etiquette`
// sont aussi renseignés.

const crypto = require('crypto');
const admin = require('firebase-admin');

const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurée');
  admin.initializeApp({ credential: admin.credential.cert(typeof raw === 'string' ? JSON.parse(raw) : raw) });
}

function corpsBrut(event) {
  return event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
}

function cheminDemande(event) {
  try { if (event.rawUrl) return new URL(event.rawUrl).pathname; } catch (e) { /* ignore */ }
  return event.path || '';
}

const SC = require('../_lib/sendcloud');
const SUIVI = require('../_lib/suivi');

// ── Signature du webhook ──
function signatureValide(brut, signature, secret) {
  if (!signature || !secret) return false;
  const attendu = crypto.createHmac('sha256', secret).update(brut, 'utf8').digest('hex');
  const a = Buffer.from(attendu, 'utf8');
  const b = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── Actions de la gestion ──
async function actionOptions(body) {
  const poids = SC.poidsValide(body.poids) || 1;
  return { status: 200, body: { poids, options: await SC.options(poids) } };
}

function lireRef(ref) {
  const m = /^leads:([A-Za-z0-9_-]{1,64})$/.exec(String(ref || ''));
  return m ? m[1] : null;
}

async function actionEtiquette(body, auteur) {
  const id = lireRef(body.ref);
  if (!id) return { status: 400, body: { error: 'Dossier requis' } };
  const db = admin.firestore();
  // Règle de l'atelier : pas d'étiquette retour tant que le client n'a pas réglé
  // le solde. La gestion propose alors de la programmer (créée au paiement, cf.
  // paiement.js) ; `force` (confirmé à la main dans la gestion) passe outre.
  if (body.sens !== 'aller' && !body.force) {
    const snap = await db.collection('leads').doc(id).get();
    if (!snap.exists) return { status: 404, body: { error: 'Dossier introuvable' } };
    const b = await SUIVI.blocageRetour(db, id, snap.data());
    if (b) return { status: 402, body: { error: b.message, solde: true, reste: b.reste, aucune: !!b.aucune } };
  }
  return SC.creerEtiquette(db, id, {
    sens: body.sens, code: body.code, contrat: body.contrat, poids: body.poids, nouvelle: !!body.nouvelle, auteur,
  });
}

// E-mail de suivi au client pour l'étape en cours (appelé par la gestion juste après
// un changement d'étape ; sans effet si l'e-mail de cette étape est déjà parti).
async function actionNotifier(body) {
  const id = lireRef(body.ref);
  if (!id) return { status: 400, body: { error: 'Dossier requis' } };
  const r = await SUIVI.notifierEtape(admin.firestore(), id, { etape: body.etape ? String(body.etape).slice(0, 40) : undefined });
  return { status: 200, body: { ok: true, ...r } };
}

async function actionPdf(body) {
  const id = lireRef(body.ref);
  if (!id) return { status: 400, body: { error: 'Dossier requis' } };
  const snap = await admin.firestore().collection('leads').doc(id).get();
  const r = snap.exists ? (snap.data().reparation || {}) : {};
  const c = r[SC.champs(body.sens).colis];
  if (!c || !c.parcelId) return { status: 404, body: { error: 'Pas d\'étiquette Sendcloud sur ce dossier' } };
  const pdf = await SC.telechargerEtiquette(c.parcelId);
  if (!pdf) return { status: 502, body: { error: 'Étiquette indisponible chez Sendcloud' } };
  return { status: 200, body: { pdf } };
}

// ── Webhook : statut du colis ──
async function webhook(event) {
  const json = (status, body) => ({ statusCode: status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const secret = (process.env.SENDCLOUD_WEBHOOK_SECRET || '').trim();
  if (!secret) return json(500, { error: 'SENDCLOUD_WEBHOOK_SECRET non configurée' });
  const brut = corpsBrut(event);
  const sig = event.headers['sendcloud-signature'] || event.headers['Sendcloud-Signature'] || '';
  if (!signatureValide(brut, sig, secret)) return json(401, { error: 'signature invalide' });
  let ev;
  try { ev = JSON.parse(brut); } catch (e) { return json(400, { error: 'JSON invalide' }); }
  if (ev.action !== 'parcel_status_changed' || !ev.parcel) return json(200, { recu: true });
  initFirebase();
  const p = ev.parcel;
  const db = admin.firestore();
  // Étiquette d'envoi du client (« aller », n° de commande …-ALLER) ou de retour.
  const numero = String(p.order_number || '');
  let sens = /-ALLER$/.test(numero) ? 'aller' : 'retour';
  let snap = null;
  if (p.id) {
    snap = (await db.collection('leads').where('reparation.' + SC.champs(sens).colis + '.parcelId', '==', p.id).limit(1).get()).docs[0];
    if (!snap) {
      const autre = sens === 'aller' ? 'retour' : 'aller';
      snap = (await db.collection('leads').where('reparation.' + SC.champs(autre).colis + '.parcelId', '==', p.id).limit(1).get()).docs[0];
      if (snap) sens = autre;
    }
  }
  if (!snap && numero) snap = (await db.collection('leads').where('dossier', '==', numero.replace(/-ALLER$/, '')).limit(1).get()).docs[0];
  if (!snap) return json(200, { recu: true, dossier: null });
  const f = SC.champs(sens);
  const quand = ev.timestamp ? new Date(ev.timestamp > 1e12 ? ev.timestamp : ev.timestamp * 1000).toISOString() : new Date().toISOString();
  const maj = {
    ['reparation.' + f.colis + '.statut']: String((p.status && p.status.message) || '').slice(0, 120),
    ['reparation.' + f.colis + '.statutId']: (p.status && p.status.id) || null,
    ['reparation.' + f.colis + '.statutLe']: quand,
  };
  if (p.tracking_number) maj['reparation.' + f.suivi] = String(p.tracking_number).slice(0, 60);
  if (p.tracking_url) maj['reparation.' + f.colis + '.suiviUrl'] = String(p.tracking_url).slice(0, 500);
  await snap.ref.update(maj);
  return json(200, { recu: true });
}

exports.handler = async (event) => {
  try {
    const chemin = cheminDemande(event);
    if (event.httpMethod === 'POST' && /\/webhook\/?$/.test(chemin)) return await webhook(event);
    if (event.httpMethod === 'HEAD' || event.httpMethod === 'GET') return { statusCode: 200, headers: { 'Cache-Control': 'no-store' }, body: '' };

    const origin = event.headers.origin || event.headers.Origin || '';
    const cors = {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    };
    if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
    if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Origine non autorisée' }) };

    initFirebase();
    const m = /^Bearer\s+(.+)$/i.exec(String(event.headers.authorization || event.headers.Authorization || '').trim());
    let user = null;
    if (m) { try { user = await admin.auth().verifyIdToken(m[1]); } catch (e) { console.warn('livraison : jeton refusé —', e.code || e.message); } }
    if (!user) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Authentification requise' }) };

    let body;
    try { body = JSON.parse(corpsBrut(event) || '{}'); } catch (e) { return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'JSON invalide' }) }; }
    let out;
    if (body.action === 'options') out = await actionOptions(body);
    else if (body.action === 'etiquette') out = await actionEtiquette(body, user.email || user.uid);
    else if (body.action === 'pdf') out = await actionPdf(body);
    else if (body.action === 'notifier') out = await actionNotifier(body);
    else out = { status: 400, body: { error: 'Action inconnue' } };
    return { statusCode: out.status, headers: cors, body: JSON.stringify(out.body) };
  } catch (e) {
    console.error('livraison : erreur —', e.message);
    return { statusCode: e.status || 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: e.status ? e.message : 'erreur interne' }) };
  }
};

exports._test = { signatureValide, decouperAdresse: SC.decouperAdresse, telephone: SC.telephone, destinataire: SC.destinataire, poidsValide: SC.poidsValide };
