// Netlify Function — paiement en ligne des factures par carte (Stripe Checkout).
//
//   GET  /payer?f=<id facture>&t=<jeton>   (lien des e-mails, de l'espace client)
//        → vérifie le jeton `doc.payToken`, recalcule le reste dû depuis
//          Firestore (jamais un montant venu du navigateur) et redirige vers
//          la page de paiement hébergée par Stripe (CB, Apple Pay, Google Pay).
//          Facture déjà réglée, annulée ou lien faux → page /paiement.
//   POST /payer/webhook                    (appelé par Stripe)
//        → signature Stripe vérifiée ; sur checkout.session.completed (ou
//          async_payment_succeeded) payé : ajoute le règlement à
//          doc.paiements[] (mode « Carte bancaire (en ligne) », réf. = id du
//          paiement Stripe, sans doublon), passe la facture en « payé » une
//          fois couverte, archive dans `paiementsEnLigne/{session}` et
//          prévient l'atelier par e-mail.
//
// Env vars : STRIPE_SECRET_KEY (sk_live_… ou sk_test_…), STRIPE_WEBHOOK_SECRET
//            (whsec_…), FIREBASE_SERVICE_ACCOUNT, RESEND_API_KEY (optionnel).

const crypto = require('crypto');
const admin = require('firebase-admin');
const { checkRateLimit } = require('../_lib/rate-limit');
const P = require('../_lib/paiement');
const BQ = require('../_lib/boutique');
const MB = require('../_lib/mails-boutique');

const SITE = P.SITE;
const MODE = 'Carte bancaire (en ligne)';
const NOTIF_TO_EMAIL = 'contact@areprog.fr';
const RESEND_FROM = 'AREPROG <contact@areprog.fr>';

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurée');
  admin.initializeApp({ credential: admin.credential.cert(typeof raw === 'string' ? JSON.parse(raw) : raw) });
}

function todayParis() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

const eur = (n) => P.round2(n).toFixed(2).replace('.', ',') + ' €';
const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function redirection(url) {
  return { statusCode: 303, headers: { Location: url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }, body: '' };
}
const page = (statut, extra) => redirection(`${SITE}/paiement?statut=${statut}${extra || ''}`);

function corpsBrut(event) {
  return event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || '');
}

function cheminDemande(event) {
  try { if (event.rawUrl) return new URL(event.rawUrl).pathname; } catch (e) { /* ignore */ }
  return event.path || '';
}

// Appel de l'API Stripe en x-www-form-urlencoded (pas de SDK à embarquer).
async function stripe(chemin, params) {
  const body = new URLSearchParams();
  const aplatir = (prefixe, v) => {
    if (v == null || v === '') return;
    if (typeof v === 'object') Object.keys(v).forEach((k) => aplatir(prefixe ? `${prefixe}[${k}]` : k, v[k]));
    else body.append(prefixe, String(v));
  };
  aplatir('', params);
  const res = await fetch('https://api.stripe.com/v1/' + chemin, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY.trim(), 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = j.error || {};
    const e = new Error('Stripe ' + res.status + ' : ' + (err.message || '').slice(0, 200));
    // Code court affiché sur /paiement pour diagnostiquer sans accès aux journaux.
    e.code = res.status === 401 ? 'stripe-cle-refusee'
      : /publishable/i.test(err.message || '') ? 'stripe-cle-publique'
      : 'stripe-' + String(err.code || err.type || res.status).replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
    throw e;
  }
  return j;
}

// ── GET /payer : création de la session de paiement ─────────────────────
async function payer(event) {
  const q = event.queryStringParameters || {};
  const id = String(q.f || '').replace(/\D/g, '').slice(0, 20);
  const jeton = String(q.t || '');
  if (!id || !P.jetonValide(jeton)) return page('invalide');
  if (!P.actif()) return page('indisponible');
  // Clé secrète attendue : sk_live_/sk_test_ (ou clé restreinte rk_), jamais la clé publique pk_.
  if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]+$/.test(process.env.STRIPE_SECRET_KEY.trim())) {
    console.error('paiement : STRIPE_SECRET_KEY mal formée (préfixe ' + process.env.STRIPE_SECRET_KEY.trim().slice(0, 3) + ')');
    return page('erreur', '&code=cle-mal-formee');
  }

  initFirebase();
  const db = admin.firestore();
  const rl = await checkRateLimit(db, event, 'paiement', { max: 30, windowMs: 10 * 60 * 1000 });
  if (rl.limited) return page('erreur', '&code=trop-de-tentatives');

  const snap = await db.collection('docs').doc(id).get();
  const d = snap.exists ? snap.data() : null;
  // Comparaison à temps constant du jeton.
  const ok = d && typeof d.payToken === 'string' && d.payToken.length === jeton.length
    && crypto.timingSafeEqual(Buffer.from(d.payToken), Buffer.from(jeton));
  if (!ok) return page('invalide');
  if (d.statut === 'annulé') return page('annulee');
  const reste = P.resteDu(d);
  if (d.type !== 'facture' || reste <= 0) return page('deja', '&f=' + encodeURIComponent(d.num || ''));
  if (reste < 0.5) return page('erreur', '&code=montant-trop-faible'); // minimum Stripe

  const retour = `&f=${encodeURIComponent(d.num || '')}`;
  const session = await stripe('checkout/sessions', {
    mode: 'payment',
    locale: 'fr',
    client_reference_id: String(d.id),
    customer_email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(d.ce || '') ? d.ce.trim() : '',
    line_items: { 0: { quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(reste * 100), product_data: {
      name: `Facture ${d.num || ''}`.trim(),
      description: [d.cn, reste < P.round2(d.ttc) ? `reste à régler sur ${eur(d.ttc)} TTC` : ''].filter(Boolean).join(' — ').slice(0, 300) || undefined,
    } } } },
    metadata: { docId: String(d.id), num: d.num || '' },
    payment_intent_data: { description: `AREPROG — facture ${d.num || d.id}`, metadata: { docId: String(d.id), num: d.num || '' } },
    success_url: `${SITE}/paiement?statut=ok${retour}`,
    cancel_url: `${SITE}/paiement?statut=abandon${retour}&r=${encodeURIComponent(`f=${d.id}&t=${jeton}`)}`,
  });
  return redirection(session.url);
}

// ── POST /payer/webhook : enregistrement du règlement ───────────────────
function signatureValide(brut, entete, secret) {
  const parts = {};
  String(entete || '').split(',').forEach((kv) => {
    const i = kv.indexOf('=');
    if (i > 0) { const k = kv.slice(0, i).trim(); (parts[k] = parts[k] || []).push(kv.slice(i + 1).trim()); }
  });
  const t = parts.t && parts.t[0];
  if (!t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // rejeu
  const attendu = crypto.createHmac('sha256', secret).update(`${t}.${brut}`, 'utf8').digest('hex');
  return parts.v1.some((v) => v.length === attendu.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(attendu)));
}

async function enregistrer(s) {
  if (s.metadata && s.metadata.commande) return enregistrerCommande(s);
  const db = admin.firestore();
  const docId = String((s.metadata && s.metadata.docId) || s.client_reference_id || '');
  const montant = P.round2((s.amount_total || 0) / 100);
  const ref = String(s.payment_intent || s.id);
  if (!docId || !(montant > 0)) { console.warn('paiement : session sans facture', s.id); return null; }

  const archive = db.collection('paiementsEnLigne').doc(String(s.id));
  const docRef = db.collection('docs').doc(docId);
  const res = await db.runTransaction(async (tx) => {
    const [a, snap] = await Promise.all([tx.get(archive), tx.get(docRef)]);
    if (a.exists && a.data().enregistre) return null; // Stripe renvoie parfois l'événement
    const base = { sessionId: s.id, ref, docId, num: (s.metadata && s.metadata.num) || '', montant, email: (s.customer_details && s.customer_details.email) || '', at: new Date().toISOString() };
    if (!snap.exists) { tx.set(archive, { ...base, enregistre: false, erreur: 'facture introuvable' }); return null; }
    const d = snap.data();
    const paiements = d.paiements || [];
    if (paiements.some((p) => p.ref === ref)) { tx.set(archive, { ...base, enregistre: true }); return null; }
    const p = { id: Date.now(), date: todayParis(), montant, mode: MODE, ref, note: 'Payé en ligne (Stripe)', pointe: false, enLigne: true };
    const apres = { ...d, paiements: paiements.concat(p) };
    const upd = { paiements: apres.paiements };
    if (P.resteDu(apres) <= 0 && d.statut !== 'annulé') upd.statut = 'payé';
    tx.update(docRef, upd);
    tx.set(archive, { ...base, enregistre: true });
    return { d, p, reste: P.resteDu(apres) };
  });
  if (res) await notifier(res).catch((e) => console.warn('paiement : notification —', e.message));
  // Facture d'une commande de la boutique (le clonage) entièrement réglée : e-mail au client.
  const lien = res && /^leads:([A-Za-z0-9_-]{1,64})$/.exec(String(res.d.demandeRef || ''));
  if (lien && res.reste <= 0) await MB.notifierFacturePayee(db, lien[1], res.d).catch((e) => console.warn('paiement : mail boutique —', e.message));
  return res;
}

async function notifier({ d, p, reste }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;line-height:1.55">'
    + `<p>Paiement en ligne reçu : <strong>${escape(eur(p.montant))}</strong> sur la facture <strong>${escape(d.num || d.id)}</strong> (${escape(d.cn || '')}).</p>`
    + `<p>${reste > 0 ? 'Reste dû : ' + escape(eur(reste)) + '.' : 'La facture est entièrement réglée et passée en « payé ».'}<br>Référence Stripe : ${escape(p.ref)}</p>`
    + '<p>Le règlement est déjà enregistré dans la gestion (Liste › Encaissements).</p></div>';
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({ from: process.env.RESEND_FROM || RESEND_FROM, to: [NOTIF_TO_EMAIL], subject: `💳 Paiement en ligne ${eur(p.montant)} — ${d.num || ''} — ${d.cn || ''}`, html }),
  });
  if (!r.ok) throw new Error('Resend ' + r.status);
}

// ── Commande de la boutique payée ───────────────────────────────────────
// Transaction : commande passée en « payée », stock décrémenté, archive. Puis
// (hors transaction, une seule fois grâce à l'archive) facture payée, e-mails.
async function enregistrerCommande(s) {
  const db = admin.firestore();
  const leadId = String(s.metadata.commande);
  const montant = P.round2((s.amount_total || 0) / 100);
  const ref = String(s.payment_intent || s.id);
  const archive = db.collection('paiementsEnLigne').doc(String(s.id));
  const leadRef = db.collection('leads').doc(leadId);
  const stockRef = db.collection('config').doc('boutique');
  const maintenant = new Date().toISOString();
  const res = await db.runTransaction(async (tx) => {
    const [a, snap, st] = await Promise.all([tx.get(archive), tx.get(leadRef), tx.get(stockRef)]);
    if (a.exists && a.data().enregistre) return null;
    const base = { sessionId: s.id, ref, commande: leadId, dossier: s.metadata.dossier || '', montant, email: (s.customer_details && s.customer_details.email) || '', at: maintenant };
    if (!snap.exists || snap.data().source !== 'boutique') { tx.set(archive, { ...base, enregistre: false, erreur: 'commande introuvable' }); return null; }
    const lead = snap.data();
    const b = lead.reparation.boutique || {};
    const upd = {
      status: 'nouveau',
      'reparation.boutique.payeLe': maintenant,
      'reparation.boutique.paiement': { ref, montant, sessionId: s.id },
    };
    // Une commande annulée entre-temps reste annulée (remboursement à faire à la main).
    if ((lead.reparation.etape || 'attente_paiement') === 'attente_paiement') {
      upd['reparation.etape'] = 'payee';
      upd.etapes = admin.firestore.FieldValue.arrayUnion({ etape: 'payee', at: maintenant });
    }
    tx.update(leadRef, upd);
    const stock = (st.exists && st.data().stock) || {};
    if (Number.isFinite(Number(stock[b.produit])) && Number(stock[b.produit]) > 0) {
      tx.set(stockRef, { stock: { [b.produit]: Number(stock[b.produit]) - 1 } }, { merge: true });
    }
    tx.set(archive, { ...base, enregistre: true });
    return { id: leadId, lead: { ...lead, reparation: { ...lead.reparation, etape: upd['reparation.etape'] || lead.reparation.etape } } };
  });
  if (!res) return null;
  let facture = null;
  try {
    facture = await BQ.creerFacture(db, res.id, res.lead, { ref, montant });
    await leadRef.update({ 'reparation.boutique.factureId': facture.id });
  } catch (e) { console.error('boutique : facture non créée —', e.message); }
  await mailsCommande(res.lead, facture, montant).catch((e) => console.warn('boutique : e-mails —', e.message));
  return res;
}

function adresseEnvoi() {
  const brut = (process.env.ADRESSE_ENVOI_CALCULATEUR || '').trim();
  return brut ? brut.split(/\\n|\n|\|/).map((l) => l.trim()).filter(Boolean) : [];
}

async function mail(to, subject, html, replyTo) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !to) return false;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({ from: process.env.RESEND_FROM || RESEND_FROM, to: [to], reply_to: replyTo || NOTIF_TO_EMAIL, subject, html }),
  });
  if (!r.ok) throw new Error('Resend ' + r.status);
  return true;
}

async function mailsCommande(lead, facture, montant) {
  const r = lead.reparation, b = r.boutique, ct = r.contact || {};
  const clonage = b.option === 'clonage';
  const adr = adresseEnvoi();
  const style = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55';
  const suite = clonage
    ? '<p><strong>Prochaine étape : envoyez-nous votre calculateur d\'origine</strong>, sans l\'ouvrir, dans un sachet antistatique et un carton calé, en envoi suivi'
      + (adr.length ? ', à l\'adresse :</p><p style="padding:10px 14px;background:#f4f5f7;border-radius:6px">' + adr.map(escape).join('<br>') + '</p>' : '. Nous vous envoyons l\'adresse par retour.</p>')
      + `<p>Notez le n° <strong>${escape(lead.dossier)}</strong> sur le colis. Près de Biarritz, vous pouvez aussi le déposer à l\'atelier.</p>`
      + `<p>Une fois le clonage terminé, la facture du clonage (${escape(eur(BQ.BTQ.CONFIG.CLONAGE_TTC))} TTC) apparaît dans votre espace client, avec un bouton de paiement par carte. Vos deux calculateurs repartent dès son règlement.</p>`
    : `<p>Nous vérifions la compatibilité avec vos références puis ${b.livraison === 'retrait' ? 'vous appelons pour fixer le retrait à l\'atelier' : 'expédions le calculateur en envoi suivi'}.</p>`;
  const html = `<div style="${style}"><p>Bonjour ${escape(ct.prenom || '')},</p>`
    + `<p>Merci pour votre commande <strong>${escape(lead.dossier)}</strong> : ${escape(r.boitierNom)}. Nous avons bien reçu votre paiement de <strong>${escape(eur(montant))}</strong>${facture ? ` (facture ${escape(facture.num)})` : ''}.</p>`
    + suite
    + `<p><a href="${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier)}" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Suivre ma commande</a></p>`
    + '<p style="color:#666;font-size:13px">Une question ? Répondez à cet e-mail ou appelez le 06 67 92 46 30.</p></div>';
  await mail(ct.email, `Commande ${lead.dossier} confirmée`, html).catch((e) => console.warn('boutique : mail client —', e.message));
  const v = lead.vehicle || {};
  const atelier = `<div style="${style}"><p>🛒 Nouvelle commande payée : <strong>${escape(lead.dossier)}</strong></p>`
    + '<table style="font-size:14px;border-collapse:collapse">'
    + [['Article', r.boitierNom], ['Payé', eur(montant) + (facture ? ' — facture ' + facture.num : ' — ⚠️ facture à créer')],
      ['Clonage', clonage ? eur(BQ.BTQ.CONFIG.CLONAGE_TTC) + ' TTC à facturer avant renvoi' : ''],
      ['Livraison', b.livraison === 'retrait' ? 'Retrait atelier' : 'Envoi suivi' + (r.retour ? ` à ${r.retour.nom}, ${r.retour.adresse}, ${r.retour.cp} ${r.retour.ville}` : ` à ${ct.adresse || ''}, ${ct.cp || ''} ${ct.ville || ''}`)],
      ['Client', `${lead.name} · ${ct.tel || ''} · ${ct.email || ''}`], ['Véhicule', [v.brand, v.model, v.year, v.engine].filter(Boolean).join(' ')],
      ['VIN', r.vin], ['Réf. d\'origine', r.ref]]
      .filter((l) => l[1]).map(([k, x]) => `<tr><td style="padding:3px 14px 3px 0;color:#666">${escape(k)}</td><td><strong>${escape(x)}</strong></td></tr>`).join('')
    + '</table><p>À suivre dans la gestion, onglet Réparations.</p></div>';
  await mail(NOTIF_TO_EMAIL, `🛒 Commande ${lead.dossier} — ${r.boitierNom} — ${eur(montant)}`, atelier, ct.email);
}

async function webhook(event) {
  const json = (status, body) => ({ statusCode: status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!secret) return json(500, { error: 'STRIPE_WEBHOOK_SECRET non configurée' });
  const brut = corpsBrut(event);
  const h = event.headers['stripe-signature'] || event.headers['Stripe-Signature'] || '';
  if (!signatureValide(brut, h, secret)) return json(400, { error: 'signature invalide' });
  let ev;
  try { ev = JSON.parse(brut); } catch (e) { return json(400, { error: 'JSON invalide' }); }
  const s = ev.data && ev.data.object;
  const pertinent = (ev.type === 'checkout.session.completed' || ev.type === 'checkout.session.async_payment_succeeded') && s && s.payment_status === 'paid';
  if (!pertinent) return json(200, { recu: true });
  initFirebase();
  await enregistrer(s); // une erreur → 500, Stripe réessaiera
  return json(200, { recu: true, enregistre: true });
}

exports.handler = async (event) => {
  try {
    const chemin = cheminDemande(event);
    if (event.httpMethod === 'POST' && /\/webhook\/?$/.test(chemin)) return await webhook(event);
    if (event.httpMethod === 'HEAD') return { statusCode: 200, headers: { 'Cache-Control': 'no-store' }, body: '' };
    if (event.httpMethod === 'GET') return await payer(event);
    return { statusCode: 405, body: 'Method Not Allowed' };
  } catch (e) {
    console.error('paiement : erreur —', e.message);
    if (event.httpMethod === 'POST') return { statusCode: 500, body: JSON.stringify({ error: 'erreur interne' }) };
    return page('erreur', '&code=' + encodeURIComponent(e.code || (/FIREBASE|Firebase/.test(e.message) ? 'firebase' : 'interne')));
  }
};

exports._test = { signatureValide, enregistrer };
