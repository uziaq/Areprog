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
//   Acompte d'un dossier de réparation : le même lien /payer?f=<id devis>&t=<jeton>
//        sur un DEVIS portant `acompteDemande = {montant, leadId}` fait payer
//        l'acompte. Au paiement (webhook, metadata.acompte) : `doc.acompte`
//        reçu sur le devis (déduit de la facture issue du devis), devis
//        « accepté », `reparation.acompte.statut = 'paye'` sur le dossier, puis
//        l'étiquette d'envoi prépayée (Sendcloud, sens « aller ») est créée avec
//        l'option choisie dans la gestion et envoyée au client avec la fiche de
//        prise en charge. Aucune étiquette n'est payée tant que l'acompte ne l'est pas.
//   Solde d'un dossier : une facture portant `demandeRef = 'leads:<id>'` payée en ligne
//        → si toutes les factures du dossier sont réglées et qu'une étiquette retour a été
//        programmée dans la gestion (`reparation.retourAuto`), elle est créée ici et
//        envoyée à l'atelier (PDF joint) : jamais d'étiquette retour avant le solde.
//
// Env vars : STRIPE_SECRET_KEY (sk_live_… ou sk_test_…), STRIPE_WEBHOOK_SECRET
//            (whsec_…), FIREBASE_SERVICE_ACCOUNT, RESEND_API_KEY (optionnel).

const crypto = require('crypto');
const admin = require('firebase-admin');
const { checkRateLimit } = require('../_lib/rate-limit');
const P = require('../_lib/paiement');
const BQ = require('../_lib/boutique');
const MB = require('../_lib/mails-boutique');
const SC = require('../_lib/sendcloud');
const SUIVI = require('../_lib/suivi');
const MA = require('../_lib/mails-auto');
const FACT = require('../_lib/facture');
const RI = require('../_lib/retractation-info');
const { buildFiche } = require('../reparation/fiche');
const REP = require('../../../reparation-data.js');

const SITE = P.SITE;
const MODE = 'Carte bancaire (en ligne)';
const NOTIF_TO_EMAIL = 'contact@areprog.fr';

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
  if (d.type === 'devis') return payerAcompte(db, d, jeton, q);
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

// Acompte demandé sur un devis (dossier de réparation).
// Modes d'envoi proposés au client (cochés dans la gestion) : `reparation.acompte.options`,
// à défaut l'option unique `reparation.acompte.etiquette` des premières demandes. Ceux
// qui arrivent en point relais, proposés autrefois, sont retirés (cf. SC.enRelais).
function optionsEnvoi(lead) {
  const ac = (lead && lead.reparation && lead.reparation.acompte) || {};
  const liste = Array.isArray(ac.options) && ac.options.length ? ac.options : ac.etiquette && ac.etiquette.code ? [ac.etiquette] : [];
  return liste.filter((o) => o && o.code && !SC.enRelais(o.code));
}

const jsonRep = (status, body) => ({ statusCode: status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });

// Acompte : si plusieurs modes d'envoi sont proposés, le client choisit le sien
// (page /paiement?statut=choix, qui lit ?info=1) avant d'être envoyé chez Stripe ;
// le code choisi voyage dans les métadonnées Stripe (`envoi`) jusqu'au webhook.
async function payerAcompte(db, d, jeton, q) {
  const a = d.acompteDemande;
  const retour = `&f=${encodeURIComponent(d.num || '')}&a=1`;
  if (!a || !(Number(a.montant) > 0)) return q.info ? jsonRep(404, { error: 'invalide' }) : page('invalide');
  if (d.acompte && d.acompte.recu) return q.info ? jsonRep(409, { error: 'deja', num: d.num || '' }) : page('deja', retour);
  // Dossier clos faute d'acompte (relance automatique, 7 jours) : le lien ne vaut plus.
  if (a.leadId) {
    const ls = await db.collection('leads').doc(String(a.leadId)).get();
    const r = ls.exists ? (ls.data().reparation || {}) : {};
    if ((r.acompte && r.acompte.statut === 'abandonne') || r.etape === 'annulee') return q.info ? jsonRep(410, { error: 'annulee' }) : page('annulee', retour);
  }
  const montant = P.round2(a.montant);
  if (montant < 0.5) return page('erreur', '&code=montant-trop-faible');
  const leadSnap = a.leadId ? await db.collection('leads').doc(String(a.leadId)).get() : null;
  const lead = leadSnap && leadSnap.exists ? leadSnap.data() : null;
  const options = lead && (lead.reparation || {}).envoi === 'postal' ? optionsEnvoi(lead) : [];
  if (q.info) {
    return jsonRep(200, {
      num: d.num || '', dossier: a.dossier || '', montant, ttc: P.round2(d.ttc),
      boitier: (lead && lead.reparation && lead.reparation.boitierNom) || '',
      options: options.map((o) => ({ code: o.code, nom: o.nom || o.code, detail: SC.depot(o.code) || o.transporteur || '' })),
    });
  }
  let envoi = '';
  if (options.length === 1) envoi = options[0].code;
  else if (options.length > 1) {
    const voulu = String(q.o || '').slice(0, 200);
    if (!options.some((o) => o.code === voulu)) {
      return redirection(`${SITE}/paiement?statut=choix&d=${encodeURIComponent(d.id)}&t=${encodeURIComponent(jeton)}`);
    }
    envoi = voulu;
  }
  const meta = { docId: String(d.id), num: d.num || '', acompte: '1', lead: String(a.leadId || ''), envoi };
  const session = await stripe('checkout/sessions', {
    mode: 'payment',
    locale: 'fr',
    client_reference_id: String(d.id),
    customer_email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(d.ce || '') ? d.ce.trim() : '',
    line_items: { 0: { quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(montant * 100), product_data: {
      name: `Acompte — devis ${d.num || ''}`.trim(),
      description: [a.dossier && `Dossier ${a.dossier}`, `déduit de la facture (devis ${eur(d.ttc)} TTC)`, 'étiquette d\'envoi prépayée envoyée dès le paiement'].filter(Boolean).join(' — ').slice(0, 300),
    } } } },
    metadata: meta,
    payment_intent_data: { description: `AREPROG — acompte devis ${d.num || d.id}`, metadata: meta },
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
  if (s.metadata && s.metadata.acompte) return enregistrerAcompte(s);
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
  if (!res) return res;
  let retour = null;
  const m = /^leads:([A-Za-z0-9_-]{1,64})$/.exec(String(res.d.demandeRef || ''));
  if (m) retour = await apresSolde(db, m[1]).catch((e) => { console.error('paiement : étiquette retour —', e.message); return { erreur: e.message }; });
  await notifier({ ...res, retour }).catch((e) => console.warn('paiement : notification —', e.message));
  // Facture d'une commande de la boutique (le clonage) entièrement réglée : e-mail au client.
  const lien = /^leads:([A-Za-z0-9_-]{1,64})$/.exec(String(res.d.demandeRef || ''));
  if (lien && res.reste <= 0) await MB.notifierFacturePayee(db, lien[1], res.d).catch((e) => console.warn('paiement : mail boutique —', e.message));
  return res;
}

// ── Solde d'un dossier réglé : étiquette retour programmée ──────────────
// La gestion a pu « programmer » l'étiquette retour (`reparation.retourAuto` =
// option Sendcloud choisie d'avance, rien d'acheté) tant que le solde n'était pas
// réglé. Une fois toutes les factures du dossier payées, on la crée ici et on
// l'envoie à l'atelier pour impression. → { creee, suivi, transporteur } | { attente } | null
async function apresSolde(db, leadId) {
  const ref = db.collection('leads').doc(leadId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const lead = snap.data();
  const r = lead.reparation || {};
  const prog = r.retourAuto;
  if (!prog || prog.statut !== 'attente' || (r.colis && r.colis.parcelId)) return { soldeRegle: !(await SUIVI.blocageRetour(db, leadId, lead)), dossier: lead.dossier };
  const bloque = await SUIVI.blocageRetour(db, leadId, lead);
  if (bloque) return { attente: bloque.message, dossier: lead.dossier };
  // Réservation : un seul webhook crée l'étiquette.
  const ok = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const ra = ((s.data() || {}).reparation || {}).retourAuto;
    if (!ra || ra.statut !== 'attente') return false;
    tx.update(ref, { 'reparation.retourAuto.statut': 'creation' });
    return true;
  });
  if (!ok) return null;
  let e;
  try {
    if (!SC.actif()) throw new Error('Sendcloud non configuré');
    e = await SC.creerEtiquette(db, leadId, { sens: 'retour', code: prog.code, contrat: prog.contrat, poids: prog.poids, auteur: 'solde payé en ligne' });
    if (e.status !== 200) throw new Error(e.body.error || 'Sendcloud ' + e.status);
  } catch (err) {
    const msg = String(err.message || err).slice(0, 300);
    await ref.update({ 'reparation.retourAuto.statut': 'erreur', 'reparation.retourAuto.erreur': msg }).catch(() => {});
    return { erreur: msg, dossier: lead.dossier };
  }
  await ref.update({ 'reparation.retourAuto.statut': 'creee', 'reparation.retourAuto.creeLe': new Date().toISOString() }).catch(() => {});
  return { creee: true, suivi: e.body.suivi, transporteur: e.body.transporteur, pdf: e.body.pdf, dossier: lead.dossier };
}

async function notifier({ d, p, reste, retour }) {
  const dossier = retour && retour.dossier ? ` du dossier <strong>${escape(retour.dossier)}</strong>` : '';
  const ligneRetour = !retour ? ''
    : retour.creee ? `<p>📦 <strong>Solde réglé${dossier} : l'étiquette retour est créée</strong>${retour.transporteur ? ' (' + escape(retour.transporteur) + ')' : ''}${retour.suivi ? ', suivi ' + escape(retour.suivi) : ''}. ${retour.pdf ? 'Elle est jointe : imprimez-la et collez-la sur le colis.' : 'Téléchargez-la depuis la gestion (onglet Réparations, « 🖨️ Étiquette »).'} Cliquez « Expédiée » une fois le colis déposé.</p>`
    : retour.erreur ? `<p><strong>⚠️ Solde réglé${dossier}, mais l'étiquette retour programmée n'a pas pu être créée</strong> : ${escape(retour.erreur)}. Créez-la depuis la gestion.</p>`
    : retour.attente ? `<p>Dossier ${escape(retour.dossier || '')} : ${escape(retour.attente)} L'étiquette retour attend le reste du règlement.</p>`
    : retour.soldeRegle ? `<p>📦 Solde réglé${dossier} : vous pouvez créer l'étiquette retour.</p>` : '';
  const html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;line-height:1.55">'
    + `<p>Paiement en ligne reçu : <strong>${escape(eur(p.montant))}</strong> sur la facture <strong>${escape(d.num || d.id)}</strong> (${escape(d.cn || '')}).</p>`
    + `<p>${reste > 0 ? 'Reste dû : ' + escape(eur(reste)) + '.' : 'La facture est entièrement réglée et passée en « payé ».'}<br>Référence Stripe : ${escape(p.ref)}</p>`
    + ligneRetour
    + '<p>Le règlement est déjà enregistré dans la gestion (Liste › Encaissements).</p></div>';
  const pj = retour && retour.creee && retour.pdf ? [{ filename: `etiquette-retour-${retour.dossier || d.num || 'colis'}.pdf`, content: retour.pdf }] : undefined;
  await MA.envoyer('paiement-atelier', { to: NOTIF_TO_EMAIL, subject: `💳 Paiement en ligne ${eur(p.montant)} — ${d.num || ''} — ${d.cn || ''}${retour && retour.creee ? ' — étiquette retour prête' : ''}`, html, attachments: pj, ref: d.num || d.id });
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

// ── Acompte d'un dossier de réparation payé ─────────────────────────────
// Transaction : acompte reçu sur le devis + dossier « acompte payé » + archive.
// Puis (une seule fois grâce à l'archive) étiquette d'envoi et e-mails.
async function enregistrerAcompte(s) {
  const db = admin.firestore();
  const docId = String(s.metadata.docId || s.client_reference_id || '');
  const montant = P.round2((s.amount_total || 0) / 100);
  const ref = String(s.payment_intent || s.id);
  const archive = db.collection('paiementsEnLigne').doc(String(s.id));
  const docRef = db.collection('docs').doc(docId);
  const maintenant = new Date().toISOString();
  const res = await db.runTransaction(async (tx) => {
    const [a, snap] = await Promise.all([tx.get(archive), tx.get(docRef)]);
    if (a.exists && a.data().enregistre) return null;
    const base = { sessionId: s.id, ref, docId, num: s.metadata.num || '', acompte: true, montant, email: (s.customer_details && s.customer_details.email) || '', at: maintenant };
    if (!snap.exists) { tx.set(archive, { ...base, enregistre: false, erreur: 'devis introuvable' }); return null; }
    const d = snap.data();
    const leadId = String((d.acompteDemande && d.acompteDemande.leadId) || s.metadata.lead || String(d.demandeRef || '').replace(/^leads:/, ''));
    const leadRef = leadId ? db.collection('leads').doc(leadId) : null;
    const leadSnap = leadRef ? await tx.get(leadRef) : null;
    if (d.acompte && d.acompte.recu && d.acompte.ref === ref) { tx.set(archive, { ...base, enregistre: true }); return null; }
    const ttc = P.round2(d.ttc);
    const acompte = {
      montant, pct: ttc > 0 ? Math.round(montant / ttc * 1000) / 10 : 0, mode: MODE, date: todayParis(), recu: true,
      ttc, solde: Math.max(0, P.round2(ttc - montant)), ref, enLigne: true,
    };
    const upd = { acompte };
    if (d.statut === 'créé' || d.statut === 'envoyé') upd.statut = 'accepté';
    tx.update(docRef, upd);
    let lead = null;
    if (leadSnap && leadSnap.exists) {
      lead = leadSnap.data();
      const majLead = {
        'reparation.acompte.statut': 'paye', 'reparation.acompte.payeLe': maintenant,
        'reparation.acompte.ref': ref, 'reparation.acompte.montant': montant,
      };
      // Mode d'envoi choisi par le client sur la page de paiement.
      const choisi = optionsEnvoi(lead).find((o) => o.code === String(s.metadata.envoi || ''));
      if (choisi) {
        majLead['reparation.acompte.etiquette'] = choisi;
        majLead['reparation.acompte.choixClient'] = true;
        lead = { ...lead, reparation: { ...lead.reparation, acompte: { ...lead.reparation.acompte, etiquette: choisi } } };
      }
      tx.update(leadRef, majLead);
    }
    tx.set(archive, { ...base, enregistre: true, lead: leadId || '' });
    return { d: { ...d, ...upd }, leadId, lead };
  });
  if (!res) return null;
  const { d, leadId, lead } = res;

  // Étiquette d'envoi prépayée (client → atelier), avec l'option choisie dans la gestion.
  let etiquette = null, erreurEtiquette = '';
  const r = (lead && lead.reparation) || {};
  const choix = r.acompte && r.acompte.etiquette;
  if (lead && r.envoi === 'postal' && choix && choix.code) {
    try {
      if (!SC.actif()) throw new Error('Sendcloud non configuré');
      const e = await SC.creerEtiquette(db, leadId, { sens: 'aller', code: choix.code, contrat: choix.contrat, poids: choix.poids, auteur: 'acompte en ligne' });
      if (e.status !== 200 && e.status !== 409) throw new Error(e.body.error || 'Sendcloud ' + e.status);
      if (e.status === 200) etiquette = e.body;
      else {
        const c = (r.colisAller || {});
        etiquette = { suivi: r.suiviAller || '', transporteur: c.transporteur || '', pdf: c.parcelId ? await SC.telechargerEtiquette(c.parcelId) : '' };
      }
    } catch (e) {
      erreurEtiquette = String(e.message || e).slice(0, 300);
      console.error('acompte : étiquette non créée —', erreurEtiquette);
    }
    await db.collection('leads').doc(leadId).update({ 'reparation.acompte.etiquetteErreur': erreurEtiquette || null }).catch(() => {});
  }
  if (lead) await mailsAcompte(lead, d, montant, etiquette, erreurEtiquette).catch((e) => console.warn('acompte : e-mails —', e.message));
  else await notifier({ d, p: { montant, ref }, reste: P.resteDu(d) }).catch(() => {});
  return res;
}

async function ficheBase64(lead) {
  try {
    const snap = await admin.firestore().collection('config').doc('template').get();
    const tpl = snap.exists ? (snap.data() || {}) : {};
    const v = lead.vehicle || {};
    return await buildFiche({ ...lead.reparation, dossier: lead.dossier, vehicule: { marque: v.brand, modele: v.model, annee: v.year, vin: lead.reparation.vin } }, tpl,
      { adresseEnvoi: adresseEnvoi(), retourInclus: REP.CONFIG.RETOUR_INCLUS });
  } catch (e) { console.warn('acompte : fiche PDF —', e.message); return null; }
}

async function mailsAcompte(lead, d, montant, etiquette, erreurEtiquette) {
  const r = lead.reparation, ct = r.contact || {};
  const style = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55';
  const pj = [];
  if (etiquette && etiquette.pdf) pj.push({ filename: `etiquette-envoi-${lead.dossier}.pdf`, content: etiquette.pdf });
  const fiche = r.envoi === 'postal' ? await ficheBase64(lead) : null;
  if (fiche) pj.push({ filename: `prise-en-charge-${lead.dossier}.pdf`, content: fiche });
  const adr = adresseEnvoi();
  const envoi = r.envoi !== 'postal' ? '<p>Nous vous appelons pour fixer le dépôt de votre boîtier à l\'atelier de Biarritz.</p>'
    : etiquette && etiquette.pdf
      ? '<h3 style="font-size:16px;margin:18px 0 6px">Votre étiquette d\'envoi prépayée est jointe</h3>'
        + '<ol style="padding-left:18px;margin:0 0 12px">'
        + '<li><strong>N\'ouvrez pas le boîtier.</strong> Placez-le dans un sachet antistatique (ou un sac plastique), puis dans un carton rigide bien calé.</li>'
        + (r.instructions ? `<li>${escape(r.instructions)}</li>` : '')
        + '<li>Glissez la <strong>fiche de prise en charge</strong> (jointe) dans le carton.</li>'
        + '<li>Imprimez l\'<strong>étiquette</strong> (jointe), collez-la sur le carton et déposez le colis'
        + (etiquette.transporteur ? ` chez ${escape(etiquette.transporteur)}` : '') + ' (bureau de poste ou point relais selon le transporteur).</li>'
        + '</ol>'
        + (etiquette.suivi ? `<p>N° de suivi de votre envoi : <strong>${escape(etiquette.suivi)}</strong></p>` : '')
      : '<p>Votre étiquette d\'envoi prépayée vous parvient très vite par un second e-mail.'
        + (adr.length ? ' Si vous préférez expédier le colis vous-même, en envoi suivi, voici l\'adresse :</p><p style="padding:10px 14px;background:#f4f5f7;border-radius:6px">' + adr.map(escape).join('<br>') + '</p>' : '</p>');
  const html = `<div style="${style}"><p>Bonjour ${escape(ct.prenom || '')},</p>`
    + `<p>Merci, nous avons bien reçu votre acompte de <strong>${escape(eur(montant))}</strong> pour le dossier <strong>${escape(lead.dossier)}</strong> (${escape(r.boitierNom || '')}). Il sera déduit de votre facture.</p>`
    + envoi
    + `<p><a href="${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier)}" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Suivre ma réparation</a></p>`
    + '<p style="color:#666;font-size:13px">Une question ? Répondez à cet e-mail ou appelez le 06 67 92 46 30.</p></div>';
  await mailPj('acompte-client', ct.email, `Acompte reçu — ${etiquette && etiquette.pdf ? 'votre étiquette d\'envoi, ' : ''}dossier ${lead.dossier}`, html, pj, lead.dossier)
    .catch((e) => console.warn('acompte : mail client —', e.message));
  const atelier = `<div style="${style}"><p>💶 Acompte payé en ligne : <strong>${escape(eur(montant))}</strong> — dossier <strong>${escape(lead.dossier)}</strong>, devis ${escape(d.num || '')} (${escape(lead.name || '')}).</p>`
    + (r.envoi !== 'postal' ? '<p>Dépôt à l\'atelier : appeler le client pour fixer le rendez-vous.</p>'
      : etiquette ? `<p>Étiquette d'envoi créée et envoyée au client${etiquette.transporteur ? ' (' + escape(etiquette.transporteur) + ')' : ''}${etiquette.suivi ? ', suivi ' + escape(etiquette.suivi) : ''}.</p>`
      : `<p><strong>⚠️ Étiquette d'envoi non créée</strong>${erreurEtiquette ? ' : ' + escape(erreurEtiquette) : ''}. Créez-la depuis la gestion : Dossiers, « Étiquette d'envoi du client ».</p>`)
    + '<p>L\'acompte est enregistré sur le devis et sera déduit de la facture créée depuis ce devis.</p></div>';
  await mail('acompte-atelier', NOTIF_TO_EMAIL, `💶 Acompte ${eur(montant)} — ${lead.dossier} — ${lead.name || ''}`, atelier, ct.email, lead.dossier);
}

async function mailPj(type, to, subject, html, attachments, ref) {
  return (await MA.envoyer(type, { to, subject, html, attachments, replyTo: NOTIF_TO_EMAIL, ref })).envoye;
}

function adresseEnvoi() {
  const brut = (process.env.ADRESSE_ENVOI_CALCULATEUR || '').trim();
  return brut ? brut.split(/\\n|\n|\|/).map((l) => l.trim()).filter(Boolean) : [];
}

// Mails automatiques (interrupteur + journal de la gestion, cf. _lib/mails-auto.js).
async function mail(type, to, subject, html, replyTo, ref) {
  return (await MA.envoyer(type, { to, subject, html, replyTo: replyTo || NOTIF_TO_EMAIL, ref })).envoye;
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
      + `<p>Une fois le clonage terminé, la facture du clonage (${escape(eur(b.prix.plusTard != null ? b.prix.plusTard : BQ.BTQ.CONFIG.CLONAGE_TTC))} TTC) apparaît dans votre espace client, avec un bouton de paiement par carte. Vos deux calculateurs repartent dès son règlement.</p>`
    : `<p>Nous vérifions la compatibilité avec vos références puis ${b.livraison === 'retrait' ? 'vous appelons pour fixer le retrait à l\'atelier' : 'expédions le calculateur en envoi suivi'}.</p>`;
  const db = admin.firestore();
  const pj = await FACT.piece(db, facture);
  const html = `<div style="${style}"><p>Bonjour ${escape(ct.prenom || '')},</p>`
    + `<p>Merci pour votre commande <strong>${escape(lead.dossier)}</strong> : ${escape(r.boitierNom)}. Nous avons bien reçu votre paiement de <strong>${escape(eur(montant))}</strong>.</p>`
    + (facture ? `<p>Votre facture <strong>${escape(facture.num)}</strong> ${pj ? 'est jointe à cet e-mail et reste disponible' : 'est à télécharger'} dans votre espace client.</p>` : '')
    + suite
    + `<p><a href="${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier)}" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Suivre ma commande</a></p>`
    + '<p style="color:#666;font-size:13px">Une question ? Répondez à cet e-mail ou appelez le 06 67 92 46 30.</p>'
    + (r.profil === 'pro' ? '' : RI.bloc({ n: lead.dossier, vente: true, clonage, attente: r.debutImmediat === false ? RI.finDelai(Date.now()) : null })) + '</div>';
  const parti = await mailPj('commande-client', ct.email, `Commande ${lead.dossier} confirmée`, html, pj, lead.dossier).catch((e) => { console.warn('boutique : mail client —', e.message); return false; });
  if (parti && pj) await FACT.noterEnvoi(db, facture, ct.email);
  const v = lead.vehicle || {};
  const atelier = `<div style="${style}"><p>🛒 Nouvelle commande payée : <strong>${escape(lead.dossier)}</strong></p>`
    + '<table style="font-size:14px;border-collapse:collapse">'
    + [['Article', r.boitierNom], ['Payé', eur(montant) + (!facture ? ' — ⚠️ facture à créer' : ' — facture ' + facture.num + (parti && pj ? ', envoyée au client' : ' — ⚠️ non envoyée au client : envoyez-la depuis la gestion'))],
      ['Clonage', clonage ? eur(b.prix.plusTard != null ? b.prix.plusTard : BQ.BTQ.CONFIG.CLONAGE_TTC) + ' TTC à facturer avant renvoi' : ''],
      ['Livraison', b.livraison === 'retrait' ? 'Retrait atelier' : 'Envoi suivi' + (r.retour ? ` à ${r.retour.nom}, ${r.retour.adresse}, ${r.retour.cp} ${r.retour.ville}` : ` à ${ct.adresse || ''}, ${ct.cp || ''} ${ct.ville || ''}`)],
      ['Client', `${lead.name} · ${ct.tel || ''} · ${ct.email || ''}`], ['Véhicule', [v.brand, v.model, v.year, v.engine].filter(Boolean).join(' ')],
      ['VIN', r.vin], ['Réf. d\'origine', r.ref],
      ['Rétractation', r.debutImmediat === false ? `ne pas cloner avant le ${RI.finDelai(Date.now()).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })} (délai de 14 jours)` : '']]
      .filter((l) => l[1]).map(([k, x]) => `<tr><td style="padding:3px 14px 3px 0;color:#666">${escape(k)}</td><td><strong>${escape(x)}</strong></td></tr>`).join('')
    + '</table><p>À suivre dans la gestion, écran Boutique.</p></div>';
  await mail('commande-atelier', NOTIF_TO_EMAIL, `🛒 Commande ${lead.dossier} — ${r.boitierNom} — ${eur(montant)}`, atelier, ct.email, lead.dossier);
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
