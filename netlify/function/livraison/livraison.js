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
//   Commandes de la boutique (e-mails et retours, cf. _lib/mails-boutique.js) :
//     { action: 'notifier', ref, force?, etape? }        → e-mail au client de l'étape en cours
//     { action: 'etiquetteRetour', ref, code, contrat, poids, note } → accepte la demande de retour
//                     (`reparation.sav`) : étiquette prépayée client → atelier (sens 'sav', n° « …-R »),
//                     envoyée au client en PDF ; `pdf` avec sens 'sav' la retélécharge
//     { action: 'sav', ref, statut, note, resolution? }  → acceptee (sans étiquette) | refusee | recu | close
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
const MB = require('../_lib/mails-boutique');
const { buildFiche } = require('../reparation/fiche');
const REP = require('../../../reparation-data.js');

const SITE = 'https://areprog.fr';
const NOTIF_TO_EMAIL = 'contact@areprog.fr';
const RESEND_FROM = 'AREPROG <contact@areprog.fr>';
const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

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
  if (body.sens === 'sav') return actionEtiquetteRetour(body, auteur);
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
  const res = await SC.creerEtiquette(db, id, {
    sens: body.sens, code: body.code, contrat: body.contrat, poids: body.poids, nouvelle: !!body.nouvelle, auteur,
  });
  // Étiquette d'envoi du client créée depuis la gestion (garage de confiance sans
  // acompte, ou reprise après un échec au paiement de l'acompte) : elle part
  // aussitôt chez le client avec la fiche de prise en charge.
  if (res.status === 200 && res.body.sens === 'aller' && body.mailClient !== false) {
    try { res.body.mailClient = await mailEtiquetteAller(id, res.body); } catch (e) { console.warn('livraison : mail étiquette client —', e.message); res.body.mailClient = false; }
  }
  return res;
}

function adresseEnvoi() {
  const brut = (process.env.ADRESSE_ENVOI_CALCULATEUR || '').trim();
  return brut ? brut.split(/\\n|\n|\|/).map((l) => l.trim()).filter(Boolean) : [];
}

async function mailEtiquetteAller(leadId, etiquette) {
  const apiKey = process.env.RESEND_API_KEY;
  const snap = await admin.firestore().collection('leads').doc(leadId).get();
  const lead = snap.exists ? snap.data() : null;
  const r = (lead && lead.reparation) || {};
  const ct = r.contact || {};
  if (!apiKey || !lead || !ct.email) return false;
  const pj = [];
  if (etiquette.pdf) pj.push({ filename: `etiquette-envoi-${lead.dossier}.pdf`, content: etiquette.pdf });
  try {
    const t = await admin.firestore().collection('config').doc('template').get();
    const v = lead.vehicle || {};
    const fiche = await buildFiche({ ...r, dossier: lead.dossier, vehicule: { marque: v.brand, modele: v.model, annee: v.year, vin: r.vin } },
      t.exists ? (t.data() || {}) : {}, { adresseEnvoi: adresseEnvoi(), retourInclus: REP.CONFIG.RETOUR_INCLUS });
    if (fiche) pj.push({ filename: `prise-en-charge-${lead.dossier}.pdf`, content: fiche });
  } catch (e) { console.warn('livraison : fiche PDF —', e.message); }
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
    + `<p>Bonjour ${escape(ct.prenom || '')},</p>`
    + `<p>Voici votre <strong>étiquette d'envoi prépayée</strong> pour le dossier <strong>${escape(lead.dossier)}</strong> (${escape(r.boitierNom || '')}).</p>`
    + '<ol style="padding-left:18px;margin:0 0 12px">'
    + '<li><strong>N\'ouvrez pas le boîtier.</strong> Placez-le dans un sachet antistatique (ou un sac plastique), puis dans un carton rigide bien calé.</li>'
    + (r.instructions ? `<li>${escape(r.instructions)}</li>` : '')
    + '<li>Glissez la <strong>fiche de prise en charge</strong> (jointe) dans le carton.</li>'
    + '<li>Imprimez l\'<strong>étiquette</strong> (jointe), collez-la sur le carton et déposez le colis'
    + (etiquette.transporteur ? ` chez ${escape(etiquette.transporteur)}` : '') + ' (bureau de poste ou point relais selon le transporteur).</li>'
    + '</ol>'
    + (etiquette.suivi ? `<p>N° de suivi de votre envoi : <strong>${escape(etiquette.suivi)}</strong></p>` : '')
    + `<p><a href="${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier)}" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Suivre ma réparation</a></p>`
    + '<p style="color:#666;font-size:13px">Une question ? Répondez à cet e-mail ou appelez le 06 67 92 46 30.</p></div>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({ from: process.env.RESEND_FROM || RESEND_FROM, to: [ct.email], reply_to: NOTIF_TO_EMAIL, subject: `Votre étiquette d'envoi — dossier ${lead.dossier}`, html, attachments: pj.length ? pj : undefined }),
  });
  if (!res.ok) throw new Error('Resend ' + res.status);
  return true;
}

async function actionPdf(body) {
  const id = lireRef(body.ref);
  if (!id) return { status: 400, body: { error: 'Dossier requis' } };
  const snap = await admin.firestore().collection('leads').doc(id).get();
  const r = snap.exists ? (snap.data().reparation || {}) : {};
  const c = SC.lire(r, SC.champs(body.sens).colis);
  if (!c || !c.parcelId) return { status: 404, body: { error: 'Pas d\'étiquette Sendcloud sur ce dossier' } };
  const pdf = await SC.telechargerEtiquette(c.parcelId);
  if (!pdf) return { status: 502, body: { error: 'Étiquette indisponible chez Sendcloud' } };
  return { status: 200, body: { pdf } };
}

// ── E-mail de l'étape au client (appelé par la gestion juste après un changement
// d'étape) : réparation → _lib/suivi.js, commande de la boutique → _lib/mails-boutique.js
// (SUIVI.notifierEtape aiguille). Sans effet si l'e-mail de cette étape est déjà parti.
async function actionNotifier(body) {
  const id = lireRef(body.ref);
  if (!id) return { status: 400, body: { error: 'Dossier requis' } };
  const etape = body.etape ? String(body.etape).slice(0, 40) : undefined;
  const r = await SUIVI.notifierEtape(admin.firestore(), id, { forcer: body.force === true, etape });
  return { status: 200, body: { ok: true, ...r } };
}

// ── Retours / garantie des commandes de la boutique (reparation.sav) ──
async function chargerSav(body) {
  const id = lireRef(body.ref);
  if (!id) return { err: { status: 400, body: { error: 'Dossier requis' } } };
  const ref = admin.firestore().collection('leads').doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().source !== 'boutique') return { err: { status: 404, body: { error: 'Commande introuvable' } } };
  const lead = snap.data();
  const sav = lead.reparation && lead.reparation.sav;
  if (!sav) return { err: { status: 400, body: { error: 'Aucune demande de retour sur cette commande' } } };
  return { id, ref, lead, sav };
}

function histo(statut, auteur, note) {
  return admin.firestore.FieldValue.arrayUnion({ statut, at: new Date().toISOString(), par: auteur || '', note: note || '' });
}

// Accepte le retour : étiquette prépayée du client vers l'atelier, envoyée au client par e-mail.
async function actionEtiquetteRetour(body, auteur) {
  const c = await chargerSav(body);
  if (c.err) return c.err;
  if (['refusee', 'close'].indexOf(c.sav.statut) >= 0) return { status: 409, body: { error: 'Ce retour est ' + (c.sav.statut === 'close' ? 'clos' : 'refusé') } };
  const res = await SC.creerEtiquette(admin.firestore(), c.id, { sens: 'sav', code: body.code, contrat: body.contrat, poids: body.poids, auteur });
  if (res.status !== 200) return res;
  const note = String(body.note || '').trim().slice(0, 600);
  await c.ref.update({ 'reparation.sav.statut': 'acceptee', 'reparation.sav.note': note, 'reparation.sav.historique': histo('acceptee', auteur, note) });
  const e = res.body;
  let mail = false;
  try {
    mail = await MB.mailSav({ ...c.lead, reparation: { ...c.lead.reparation, sav: { ...c.sav, statut: 'acceptee', colis: e.colis, suivi: e.suivi } } }, 'acceptee', { pdf: e.pdf, suivi: e.suivi, note });
  } catch (err) { console.warn('livraison : mail retour —', err.message); }
  return { status: 200, body: { ...e, mail: mail && !!e.pdf } };
}

// Statut du retour sans étiquette : accepté (dépôt à l'atelier), refusé, reçu, clos — e-mail au client.
async function actionSav(body, auteur) {
  const c = await chargerSav(body);
  if (c.err) return c.err;
  const statut = String(body.statut || '');
  if (['acceptee', 'refusee', 'recu', 'close'].indexOf(statut) < 0) return { status: 400, body: { error: 'Statut de retour inconnu' } };
  const note = String(body.note || '').trim().slice(0, 600);
  const maj = { 'reparation.sav.statut': statut, 'reparation.sav.note': note, 'reparation.sav.historique': histo(statut, auteur, note) };
  if (statut === 'close' && body.resolution) maj['reparation.sav.resolution'] = String(body.resolution).slice(0, 40);
  await c.ref.update(maj);
  let mail = false;
  try { mail = await MB.mailSav({ ...c.lead, reparation: { ...c.lead.reparation, sav: { ...c.sav, statut } } }, statut, { note }); }
  catch (err) { console.warn('livraison : mail retour —', err.message); }
  return { status: 200, body: { ok: true, statut, mail } };
}


// Colis du client livré à l'atelier (étiquette « aller ») : le dossier passe tout seul
// de « Demande enregistrée » à « Pièce reçue », comme le bouton « → Colis reçu » de la gestion.
function majReception(lead, sens, statutId, quand) {
  const r = (lead && lead.reparation) || {};
  if (sens !== 'aller' || !lead || lead.source !== 'reparation' || !SC.estLivre(statutId)) return {};
  if ((r.etape || 'enregistree') !== 'enregistree') return {};
  const maj = {
    'reparation.etape': 'recue',
    'reparation.recueAuto': quand,
    etapes: admin.firestore.FieldValue.arrayUnion({ etape: 'recue', at: quand, par: 'sendcloud' }),
  };
  if (lead.status === 'nouveau') maj.status = 'traite';
  return maj;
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
  // Retour client d'une commande de la boutique : « …-R ».
  let sens = /-ALLER$/.test(numero) ? 'aller' : /-R$/.test(numero) ? 'sav' : 'retour';
  let snap = null;
  if (p.id) {
    snap = (await db.collection('leads').where('reparation.' + SC.champs(sens).colis + '.parcelId', '==', p.id).limit(1).get()).docs[0];
    for (const autre of ['retour', 'aller', 'sav']) {
      if (snap || autre === sens) continue;
      snap = (await db.collection('leads').where('reparation.' + SC.champs(autre).colis + '.parcelId', '==', p.id).limit(1).get()).docs[0];
      if (snap) sens = autre;
    }
  }
  if (!snap && numero) snap = (await db.collection('leads').where('dossier', '==', numero.replace(/-(ALLER|R)$/, '')).limit(1).get()).docs[0];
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
  const reception = majReception(snap.data(), sens, p.status && p.status.id, quand);
  Object.assign(maj, reception);
  await snap.ref.update(maj);
  // Passage automatique à « Pièce reçue » : le client reçoit l'e-mail de l'étape.
  if (reception['reparation.etape']) {
    try { await SUIVI.notifierEtape(db, snap.id, { etape: 'recue' }); } catch (e) { console.warn('livraison : e-mail « pièce reçue » —', e.message); }
  }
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
    else if (body.action === 'etiquetteRetour') out = await actionEtiquetteRetour(body, user.email || user.uid);
    else if (body.action === 'sav') out = await actionSav(body, user.email || user.uid);
    else out = { status: 400, body: { error: 'Action inconnue' } };
    return { statusCode: out.status, headers: cors, body: JSON.stringify(out.body) };
  } catch (e) {
    console.error('livraison : erreur —', e.message);
    return { statusCode: e.status || 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: e.status ? e.message : 'erreur interne' }) };
  }
};

exports._test = { signatureValide, majReception, decouperAdresse: SC.decouperAdresse, telephone: SC.telephone, destinataire: SC.destinataire, poidsValide: SC.poidsValide };
