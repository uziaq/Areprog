// Netlify Function — expéditions Sendcloud (API v3) pour la boutique et les retours de réparation.
//   POST /livraison           actions de la gestion (jeton Firebase obligatoire) :
//     { action: 'options', poids }                       → options d'expédition FR → FR avec prix
//     { action: 'etiquette', ref: 'leads:<id>', code, contrat, poids } → crée l'expédition, renvoie le PDF
//     { action: 'pdf', ref }                             → retélécharge l'étiquette déjà créée
//     { action: 'notifier', ref, force?, etape? }        → e-mail au client de l'étape en cours (boutique)
//   Retours / garantie des commandes de la boutique (`reparation.sav`, demandé par le client
//   depuis son espace) :
//     { action: 'optionsRetour', poids }                 → options d'expédition « retour »
//     { action: 'etiquetteRetour', ref, code, contrat, poids, note } → accepte le retour : étiquette
//                     retour Sendcloud (client → atelier), envoyée au client en PDF, renvoie le PDF
//     { action: 'pdfRetour', ref }                       → retélécharge l'étiquette retour
//     { action: 'sav', ref, statut, note, resolution? }  → acceptee (sans étiquette) | refusee | recu | close,
//                     avec e-mail au client
//   POST /livraison/webhook   événements Sendcloud (parcel_status_changed), signés en
//                             HMAC-SHA256 du corps brut (en-tête Sendcloud-Signature).
//
// Env vars (Netlify) :
//   SENDCLOUD_PUBLIC_KEY, SENDCLOUD_SECRET_KEY : clés de l'intégration API Sendcloud   (requis)
//   SENDCLOUD_WEBHOOK_SECRET                   : clé de signature du webhook            (requis pour /webhook)
//   SENDCLOUD_SENDER_ADDRESS_ID                : adresse d'expédition Sendcloud          (optionnel, sinon la 1re du compte)
//   FIREBASE_SERVICE_ACCOUNT                                                               (requis)
//
// Le dossier garde l'expédition dans `reparation.colis` = {sendcloudId, parcelId, transporteur,
// option, suiviUrl, statut, statutLe, creeLe} et le n° de suivi dans `reparation.suiviColis`
// (affiché dans l'espace client). Pour la boutique, `reparation.boutique.transporteur/etiquette`
// sont aussi renseignés.

const crypto = require('crypto');
const admin = require('firebase-admin');

const SC = require('../_lib/sendcloud');
const MB = require('../_lib/mails-boutique');
const { sendcloud, messageErreur, telechargerEtiquette, adresseExpediteur } = SC;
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

// ── Signature du webhook ──
function signatureValide(brut, signature, secret) {
  if (!signature || !secret) return false;
  const attendu = crypto.createHmac('sha256', secret).update(brut, 'utf8').digest('hex');
  const a = Buffer.from(attendu, 'utf8');
  const b = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ── Adresse : « 12 bis rue de la Paix » → n° « 12 bis » + voie ──
function decouperAdresse(ligne) {
  const s = String(ligne || '').trim().replace(/\s+/g, ' ');
  const m = /^(\d+\s?(?:bis|ter|quater|[a-d])?)[,\s]+(.+)$/i.exec(s);
  if (m) return { rue: m[2].trim(), numero: m[1].replace(/\s+/g, ' ').trim() };
  const fin = /^(.+?)[,\s]+(\d+[a-z]?)$/i.exec(s); // « Rue X 12 »
  if (fin) return { rue: fin[1].trim(), numero: fin[2] };
  return { rue: s, numero: '' };
}

function telephone(t) {
  let s = String(t || '').replace(/[^\d+]/g, '');
  if (/^0\d{9}$/.test(s)) s = '+33' + s.slice(1);
  return s;
}

function poidsValide(p) {
  const n = Math.round((parseFloat(String(p).replace(',', '.')) || 0) * 1000) / 1000;
  return n > 0 && n <= 30 ? n : 0;
}

// Destinataire : adresse de livraison/retour du dossier, sinon l'adresse du compte.
function destinataire(lead) {
  const r = lead.reparation || {};
  const ct = r.contact || {};
  const rt = r.retour || null;
  const src = rt && rt.adresse ? { nom: rt.nom, adresse: rt.adresse, cp: rt.cp, ville: rt.ville } : { nom: `${ct.prenom || ''} ${ct.nom || ''}`.trim(), adresse: ct.adresse, cp: ct.cp, ville: ct.ville };
  if (!src.adresse || !src.cp || !src.ville) return null;
  const a = decouperAdresse(src.adresse);
  const to = {
    name: String(src.nom || lead.name || '').slice(0, 75),
    address_line_1: a.rue.slice(0, 75),
    postal_code: String(src.cp).trim(),
    city: String(src.ville).trim().slice(0, 30),
    country_code: 'FR',
  };
  if (a.numero) to.house_number = a.numero;
  if (r.societe) to.company_name = String(r.societe).slice(0, 50);
  const tel = telephone(ct.tel || lead.phone);
  if (tel) to.phone_number = tel;
  if (ct.email || lead.email) to.email = ct.email || lead.email;
  return to;
}

// ── Actions de la gestion ──
function listerOptions(r) {
  return ((r.json && r.json.data) || []).map((o) => {
    const q = (o.quotes || [])[0];
    const prix = q && q.price && q.price.total ? parseFloat(q.price.total.value) : null;
    return {
      code: o.code, nom: o.name || o.code,
      transporteur: (o.carrier && (o.carrier.name || o.carrier.code)) || '',
      contrat: o.contract && o.contract.id ? o.contract.id : null,
      prix: Number.isFinite(prix) ? prix : null,
    };
  }).filter((o) => o.code).sort((a, b) => (a.prix == null) - (b.prix == null) || (a.prix || 0) - (b.prix || 0));
}

async function actionOptions(body) {
  const poids = poidsValide(body.poids) || 1;
  const r = await sendcloud('POST', '/shipping-options', {
    from_country_code: 'FR', to_country_code: 'FR',
    parcels: [{ weight: { value: poids, unit: 'kg' } }],
    calculate_quotes: true,
  });
  if (!r.ok) return { status: 502, body: { error: messageErreur(r) } };
  const options = listerOptions(r);
  return { status: 200, body: { poids, options } };
}

function lireRef(ref) {
  const m = /^leads:([A-Za-z0-9_-]{1,64})$/.exec(String(ref || ''));
  return m ? m[1] : null;
}

async function actionEtiquette(body, auteur) {
  const id = lireRef(body.ref);
  const code = String(body.code || '').trim().slice(0, 200);
  const poids = poidsValide(body.poids);
  if (!id || !code || !poids) return { status: 400, body: { error: 'Dossier, option d\'expédition et poids requis' } };
  const db = admin.firestore();
  const ref = db.collection('leads').doc(id);
  const snap = await ref.get();
  if (!snap.exists) return { status: 404, body: { error: 'Dossier introuvable' } };
  const lead = snap.data();
  const r = lead.reparation || {};
  if (r.colis && r.colis.sendcloudId && !body.nouvelle) {
    return { status: 409, body: { error: 'Une étiquette existe déjà pour ce dossier (' + (r.colis.transporteur || 'Sendcloud') + ', ' + (r.suiviColis || 'sans n°') + '). Retéléchargez-la ou annulez-la dans Sendcloud.' } };
  }
  const to = destinataire(lead);
  if (!to) return { status: 400, body: { error: 'Adresse de livraison incomplète sur le dossier' } };
  const dossier = lead.dossier || id;
  const shipWith = { type: 'shipping_option_code', properties: { shipping_option_code: code } };
  if (body.contrat) shipWith.properties.contract_id = parseInt(body.contrat, 10);
  const envoi = {
    label_details: { mime_type: 'application/pdf', dpi: 72 },
    sender_address_id: await adresseExpediteur(),
    to_address: to,
    ship_with: shipWith,
    order_number: String(dossier).slice(0, 35),
    reference: String(dossier).slice(0, 50),
    // Unique par étiquette : une 2e tentative identique renvoie l'expédition existante (409).
    external_reference_id: String(dossier) + (body.nouvelle ? '-' + Date.now().toString(36) : ''),
    parcels: [{ weight: { value: poids, unit: 'kg' } }],
  };
  let res = await sendcloud('POST', '/shipments/announce', envoi);
  if (res.status === 409 && res.json && res.json.data) res = { ...res, ok: true };
  const d = res.json && res.json.data;
  const echec = d && ((d.status && d.status.code === 'ANNOUNCEMENT_FAILED') || (d.parcels || []).some((p) => p.status && p.status.code === 'ANNOUNCEMENT_FAILED'));
  if (!res.ok || !d || echec) return { status: 502, body: { error: messageErreur(res) } };

  const p = (d.parcels || [])[0] || {};
  const suivi = p.tracking_number || d.tracking_number || '';
  const suiviUrl = p.tracking_url || d.tracking_url || '';
  const transporteur = (d.carrier && (d.carrier.name || d.carrier.code)) || (d.ship_with && d.ship_with.properties && d.ship_with.properties.shipping_option_code) || '';
  const lien = ((p.documents || d.documents || []).find((x) => x.type === 'label' || x.document_type === 'label') || {}).link || '';
  const colis = {
    sendcloudId: d.id || null, parcelId: p.id || null, transporteur, option: code,
    suiviUrl, statut: (p.status && p.status.message) || 'Étiquette créée', statutLe: new Date().toISOString(),
    creeLe: new Date().toISOString(), poids, par: auteur || '',
  };
  const maj = { 'reparation.colis': colis, 'reparation.suiviColis': suivi };
  if (lead.source === 'boutique') { maj['reparation.boutique.transporteur'] = transporteur; maj['reparation.boutique.etiquette'] = lien || 'sendcloud:' + (p.id || d.id); }
  await ref.update(maj);

  let pdf = p.label_file || d.label_file || '';
  if (!pdf && p.id) pdf = await telechargerEtiquette(p.id, lien);
  return { status: 200, body: { ok: true, suivi, suiviUrl, transporteur, colis, pdf } };
}

async function actionPdf(body) {
  const id = lireRef(body.ref);
  if (!id) return { status: 400, body: { error: 'Dossier requis' } };
  const snap = await admin.firestore().collection('leads').doc(id).get();
  const c = snap.exists && snap.data().reparation && snap.data().reparation.colis;
  if (!c || !c.parcelId) return { status: 404, body: { error: 'Pas d\'étiquette Sendcloud sur ce dossier' } };
  const pdf = await telechargerEtiquette(c.parcelId);
  if (!pdf) return { status: 502, body: { error: 'Étiquette indisponible chez Sendcloud' } };
  return { status: 200, body: { pdf } };
}

// ── E-mail de l'étape au client (commande de la boutique) ──
async function actionNotifier(body) {
  const id = lireRef(body.ref);
  if (!id) return { status: 400, body: { error: 'Dossier requis' } };
  const etape = body.etape ? String(body.etape).slice(0, 30) : undefined;
  const r = await MB.notifierEtape(admin.firestore(), id, { force: body.force === true, etape });
  return { status: 200, body: r };
}

// ── Retours / garantie (reparation.sav) ──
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

// Options d'expédition valables pour un retour (fonctionnalité « returns »).
async function actionOptionsRetour(body) {
  const poids = poidsValide(body.poids) || 1;
  const r = await sendcloud('POST', '/shipping-options', {
    from_country_code: 'FR', to_country_code: 'FR',
    functionalities: { returns: true },
    parcels: [{ weight: { value: poids, unit: 'kg' } }],
    calculate_quotes: true,
  });
  if (!r.ok) return { status: 502, body: { error: messageErreur(r) } };
  return { status: 200, body: { poids, options: listerOptions(r) } };
}

// Accepte le retour : étiquette retour Sendcloud (du client vers l'atelier), envoyée au client.
async function actionEtiquetteRetour(body, auteur) {
  const c = await chargerSav(body);
  if (c.err) return c.err;
  const { ref, lead, sav } = c;
  const code = String(body.code || '').trim().slice(0, 200);
  const poids = poidsValide(body.poids);
  if (!code || !poids) return { status: 400, body: { error: 'Option d\'expédition et poids requis' } };
  if (sav.colis && sav.colis.returnId) return { status: 409, body: { error: 'Une étiquette retour existe déjà (suivi ' + (sav.colis.suivi || '—') + ') : retéléchargez-la.' } };
  if (['refusee', 'close'].indexOf(sav.statut) >= 0) return { status: 409, body: { error: 'Ce retour est ' + (sav.statut === 'close' ? 'clos' : 'refusé') } };
  const from = destinataire(lead);
  if (!from) return { status: 400, body: { error: 'Adresse du client incomplète sur la commande' } };
  const dossier = lead.dossier || c.id;
  const shipWith = { type: 'shipping_option_code', properties: { shipping_option_code: code } };
  if (body.contrat) shipWith.properties.contract_id = parseInt(body.contrat, 10);
  const retour = {
    from_address: from,
    to_address: await SC.adresseAtelier(),
    ship_with: shipWith,
    weight: { value: poids, unit: 'kg' },
    order_number: (String(dossier) + '-R').slice(0, 35),
    external_reference: (String(dossier) + '-R').slice(0, 50),
    send_tracking_emails: false,
  };
  const res = await sendcloud('POST', '/returns/announce-synchronously', retour);
  const d = res.json || {};
  if (!res.ok || !d.return_id) return { status: 502, body: { error: messageErreur(res) } };
  // Détail : n° et lien de suivi, transporteur, lien de l'étiquette.
  const det = await sendcloud('GET', '/returns/' + encodeURIComponent(d.return_id));
  const x = (det.json && (det.json.data || det.json)) || {};
  const lienLabel = (x.label && (x.label.label_printer || (x.label.normal_printer || [])[0])) || '';
  const colis = {
    returnId: d.return_id, parcelId: d.parcel_id || null, option: code,
    transporteur: (x.carrier && (x.carrier.name || x.carrier.code)) || (typeof x.carrier === 'string' ? x.carrier : '') || '',
    suivi: x.tracking_number || '', suiviUrl: x.tracking_url || '',
    statut: 'Étiquette retour créée', statutLe: new Date().toISOString(), creeLe: new Date().toISOString(), poids, par: auteur || '',
  };
  const note = String(body.note || '').trim().slice(0, 600);
  await ref.update({
    'reparation.sav.statut': 'acceptee', 'reparation.sav.colis': colis, 'reparation.sav.note': note,
    'reparation.sav.historique': histo('acceptee', auteur, note),
  });
  let pdf = d.parcel_id ? await telechargerEtiquette(d.parcel_id, lienLabel) : '';
  if (!pdf && lienLabel) pdf = await telechargerEtiquette(null, lienLabel);
  let mailOk = false;
  try { mailOk = await MB.mailSav({ ...lead, reparation: { ...lead.reparation, sav: { ...sav, statut: 'acceptee', colis } } }, 'acceptee', { pdf, suivi: colis.suivi, note }); }
  catch (e) { console.warn('livraison : mail retour —', e.message); }
  if (mailOk && pdf) await ref.update({ 'reparation.sav.mailEtiquetteLe': new Date().toISOString() });
  return { status: 200, body: { ok: true, colis, pdf, mail: mailOk && !!pdf } };
}

async function actionPdfRetour(body) {
  const c = await chargerSav(body);
  if (c.err) return c.err;
  const colis = c.sav.colis || {};
  if (!colis.parcelId) return { status: 404, body: { error: 'Pas d\'étiquette retour sur cette commande' } };
  const pdf = await telechargerEtiquette(colis.parcelId);
  if (!pdf) return { status: 502, body: { error: 'Étiquette indisponible chez Sendcloud' } };
  return { status: 200, body: { pdf } };
}

// Changement de statut du retour sans étiquette : accepté (dépôt à l'atelier), refusé, reçu, clos.
async function actionSav(body, auteur) {
  const c = await chargerSav(body);
  if (c.err) return c.err;
  const statut = String(body.statut || '');
  if (['acceptee', 'refusee', 'recu', 'close'].indexOf(statut) < 0) return { status: 400, body: { error: 'Statut de retour inconnu' } };
  const note = String(body.note || '').trim().slice(0, 600);
  const maj = { 'reparation.sav.statut': statut, 'reparation.sav.note': note, 'reparation.sav.historique': histo(statut, auteur, note) };
  if (statut === 'close' && body.resolution) maj['reparation.sav.resolution'] = String(body.resolution).slice(0, 40);
  await c.ref.update(maj);
  let mailOk = false;
  if (body.mail !== false) {
    try { mailOk = await MB.mailSav({ ...c.lead, reparation: { ...c.lead.reparation, sav: { ...c.sav, statut } } }, statut === 'acceptee' ? 'acceptee' : statut, { note }); }
    catch (e) { console.warn('livraison : mail retour —', e.message); }
  }
  return { status: 200, body: { ok: true, statut, mail: mailOk } };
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
  const quand = ev.timestamp ? new Date(ev.timestamp > 1e12 ? ev.timestamp : ev.timestamp * 1000).toISOString() : new Date().toISOString();
  // Colis retour (étiquette retour d'une commande de la boutique) : n° de commande « BTQ-…-R ».
  const numero = String(p.order_number || '');
  let retour = p.id ? (await db.collection('leads').where('reparation.sav.colis.parcelId', '==', p.id).limit(1).get()).docs[0] : null;
  if (!retour && /-R$/.test(numero)) retour = (await db.collection('leads').where('dossier', '==', numero.slice(0, -2)).limit(1).get()).docs[0];
  if (retour) {
    const majR = {
      'reparation.sav.colis.statut': String((p.status && p.status.message) || '').slice(0, 120),
      'reparation.sav.colis.statutId': (p.status && p.status.id) || null,
      'reparation.sav.colis.statutLe': quand,
    };
    if (p.tracking_number) majR['reparation.sav.colis.suivi'] = String(p.tracking_number).slice(0, 60);
    if (p.tracking_url) majR['reparation.sav.colis.suiviUrl'] = String(p.tracking_url).slice(0, 500);
    await retour.ref.update(majR);
    return json(200, { recu: true, retour: true });
  }
  let snap = null;
  if (p.id) snap = (await db.collection('leads').where('reparation.colis.parcelId', '==', p.id).limit(1).get()).docs[0];
  if (!snap && numero) snap = (await db.collection('leads').where('dossier', '==', numero).limit(1).get()).docs[0];
  if (!snap) return json(200, { recu: true, dossier: null });
  const maj = {
    'reparation.colis.statut': String((p.status && p.status.message) || '').slice(0, 120),
    'reparation.colis.statutId': (p.status && p.status.id) || null,
    'reparation.colis.statutLe': quand,
  };
  if (p.tracking_number) maj['reparation.suiviColis'] = String(p.tracking_number).slice(0, 60);
  if (p.tracking_url) maj['reparation.colis.suiviUrl'] = String(p.tracking_url).slice(0, 500);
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
    else if (body.action === 'optionsRetour') out = await actionOptionsRetour(body);
    else if (body.action === 'etiquetteRetour') out = await actionEtiquetteRetour(body, user.email || user.uid);
    else if (body.action === 'pdfRetour') out = await actionPdfRetour(body);
    else if (body.action === 'sav') out = await actionSav(body, user.email || user.uid);
    else out = { status: 400, body: { error: 'Action inconnue' } };
    return { statusCode: out.status, headers: cors, body: JSON.stringify(out.body) };
  } catch (e) {
    console.error('livraison : erreur —', e.message);
    return { statusCode: e.status || 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: e.status ? e.message : 'erreur interne' }) };
  }
};

exports._test = { signatureValide, decouperAdresse, telephone, destinataire, poidsValide };
