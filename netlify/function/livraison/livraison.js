// Netlify Function — expéditions Sendcloud (API v3) pour la boutique et les retours de réparation.
//   POST /livraison           actions de la gestion (jeton Firebase obligatoire) :
//     { action: 'options', poids }                       → options d'expédition FR → FR avec prix
//     { action: 'etiquette', ref: 'leads:<id>', code, contrat, poids } → crée l'expédition, renvoie le PDF
//     { action: 'pdf', ref }                             → retélécharge l'étiquette déjà créée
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

const API = 'https://panel.sendcloud.sc/api/v3';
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

// ── Appels Sendcloud ──
function cles() {
  const pub = (process.env.SENDCLOUD_PUBLIC_KEY || '').trim();
  const sec = (process.env.SENDCLOUD_SECRET_KEY || '').trim();
  if (!pub || !sec) { const e = new Error('Clés Sendcloud non configurées (SENDCLOUD_PUBLIC_KEY / SENDCLOUD_SECRET_KEY)'); e.status = 500; throw e; }
  return 'Basic ' + Buffer.from(pub + ':' + sec).toString('base64');
}

async function sendcloud(methode, chemin, corps) {
  const res = await fetch(API + chemin, {
    method: methode,
    headers: { Authorization: cles(), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const texte = await res.text();
  let json = null;
  try { json = texte ? JSON.parse(texte) : null; } catch (e) { /* PDF ou texte */ }
  return { status: res.status, ok: res.ok, json, texte };
}

function messageErreur(r) {
  const j = r.json || {};
  const errs = j.errors || (j.data && j.data.errors) || [];
  const lignes = (Array.isArray(errs) ? errs : [errs]).map((e) => (e && (e.detail || e.message || e.title)) || '').filter(Boolean);
  return lignes.join(' · ') || (j.error && (j.error.message || j.error)) || ('Sendcloud a répondu ' + r.status);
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

async function adresseExpediteur() {
  const id = parseInt(process.env.SENDCLOUD_SENDER_ADDRESS_ID, 10);
  if (id) return id;
  const r = await sendcloud('GET', '/sender-addresses');
  const liste = (r.json && (r.json.data || r.json.sender_addresses)) || [];
  if (!r.ok || !liste.length) { const e = new Error('Aucune adresse d\'expédition dans Sendcloud : ajoutez-en une (Réglages › Adresses).'); e.status = 400; throw e; }
  const def = liste.find((a) => a.is_default || a.default) || liste[0];
  return def.id;
}

// ── Actions de la gestion ──
async function actionOptions(body) {
  const poids = poidsValide(body.poids) || 1;
  const r = await sendcloud('POST', '/shipping-options', {
    from_country_code: 'FR', to_country_code: 'FR',
    parcels: [{ weight: { value: poids, unit: 'kg' } }],
    calculate_quotes: true,
  });
  if (!r.ok) return { status: 502, body: { error: messageErreur(r) } };
  const options = ((r.json && r.json.data) || []).map((o) => {
    const q = (o.quotes || [])[0];
    const prix = q && q.price && q.price.total ? parseFloat(q.price.total.value) : null;
    return {
      code: o.code, nom: o.name || o.code,
      transporteur: (o.carrier && (o.carrier.name || o.carrier.code)) || '',
      contrat: o.contract && o.contract.id ? o.contract.id : null,
      prix: Number.isFinite(prix) ? prix : null,
    };
  }).filter((o) => o.code).sort((a, b) => (a.prix == null) - (b.prix == null) || (a.prix || 0) - (b.prix || 0));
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

async function telechargerEtiquette(parcelId, lien) {
  const url = lien || `${API}/parcels/${encodeURIComponent(parcelId)}/documents/label`;
  const res = await fetch(url, { headers: { Authorization: cles(), Accept: 'application/pdf' } });
  if (!res.ok) return '';
  return Buffer.from(await res.arrayBuffer()).toString('base64');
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
  let snap = null;
  if (p.id) snap = (await db.collection('leads').where('reparation.colis.parcelId', '==', p.id).limit(1).get()).docs[0];
  if (!snap && p.order_number) snap = (await db.collection('leads').where('dossier', '==', String(p.order_number)).limit(1).get()).docs[0];
  if (!snap) return json(200, { recu: true, dossier: null });
  const quand = ev.timestamp ? new Date(ev.timestamp > 1e12 ? ev.timestamp : ev.timestamp * 1000).toISOString() : new Date().toISOString();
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
    else out = { status: 400, body: { error: 'Action inconnue' } };
    return { statusCode: out.status, headers: cors, body: JSON.stringify(out.body) };
  } catch (e) {
    console.error('livraison : erreur —', e.message);
    return { statusCode: e.status || 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: e.status ? e.message : 'erreur interne' }) };
  }
};

exports._test = { signatureValide, decouperAdresse, telephone, destinataire, poidsValide };
