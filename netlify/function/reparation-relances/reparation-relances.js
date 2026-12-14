// Netlify Scheduled Function — relances automatiques des dossiers de réparation (toutes les heures).
//
//   1. Acompte non payé (`reparation.acompte.statut === 'demande'`, dossier encore
//      « Demande enregistrée ») :
//        - 48 h après la demande : e-mail de rappel au client avec le bouton de paiement
//          (`reparation.acompte.relanceLe`) ;
//        - 7 jours après la demande (et au moins 48 h après le rappel) : dossier classé
//          « Dossier clos » (`etape: 'annulee'`, `reparation.acompte.statut = 'abandonne'`,
//          `abandonLe`), e-mail au client. Le lien de paiement du devis ne marche plus
//          (paiement.js) ; « Renvoyer le devis + acompte » dans la gestion relance un cycle.
//   2. Colis immobile : une étiquette Sendcloud (aller ou retour) dont le statut n'a pas
//      bougé depuis 5 jours, colis ni livré ni annulé → e-mail à l'atelier, une fois par
//      statut (`reparation.colis[Aller].alerteLe` = le `statutLe` signalé).
//   Un récapitulatif part à l'atelier quand il s'est passé quelque chose.
//
// Le passage automatique à « Pièce reçue » se fait, lui, dans le webhook Sendcloud
// (livraison.js) dès que le colis du client est livré.
//
// Env vars : FIREBASE_SERVICE_ACCOUNT (requis), RESEND_API_KEY (sans elle, rien n'est envoyé
// mais les dossiers sont quand même classés), STRIPE_SECRET_KEY (bouton de paiement du rappel).

const { schedule } = require('@netlify/functions');
const admin = require('firebase-admin');
const PAY = require('../_lib/paiement');
const SC = require('../_lib/sendcloud');

const SITE = 'https://areprog.fr';
const RESEND_FROM = 'AREPROG <contact@areprog.fr>';
const NOTIF_TO_EMAIL = 'contact@areprog.fr';
const H = 3600000;
const RELANCE_MS = 48 * H;
const ABANDON_MS = 7 * 24 * H;
const COLIS_MS = 5 * 24 * H;
const FENETRE_COLIS_MS = 60 * 24 * H; // étiquettes créées depuis moins de 60 jours

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurée');
  admin.initializeApp({ credential: admin.credential.cert(typeof raw === 'string' ? JSON.parse(raw) : raw) });
}

const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (n) => (Number(n) || 0).toFixed(2).replace('.', ',') + ' €';
const temps = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : null; };
const STYLE = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55';

// ── Décisions (pures, testées) ──

// 'relance' | 'abandon' | null pour l'acompte d'un dossier.
function actionAcompte(lead, now) {
  const r = (lead && lead.reparation) || {};
  const a = r.acompte;
  if (!lead || lead.source !== 'reparation' || !a || a.statut !== 'demande') return null;
  if ((r.etape || 'enregistree') !== 'enregistree') return null; // l'atelier a déjà avancé le dossier
  const demande = temps(a.demandeLe);
  if (demande === null) return null;
  const relance = temps(a.relanceLe);
  if (relance === null) return now - demande >= RELANCE_MS ? 'relance' : null;
  if (now - demande >= ABANDON_MS && now - relance >= RELANCE_MS) return 'abandon';
  return null;
}

// Sens des colis à signaler : ['aller'] / ['retour'] / les deux / [].
function colisImmobiles(lead, now) {
  const r = (lead && lead.reparation) || {};
  const etape = r.etape || '';
  if (!lead || etape === 'annulee') return [];
  return ['aller', 'retour'].filter((sens) => {
    const c = r[SC.champs(sens).colis];
    if (!c || !c.parcelId || SC.estClos(c.statutId)) return false;
    if (sens === 'aller' && etape !== 'enregistree') return false; // pièce déjà reçue
    const depuis = temps(c.statutLe) || temps(c.creeLe);
    if (depuis === null || now - depuis < COLIS_MS) return false;
    return c.alerteLe !== (c.statutLe || c.creeLe);
  });
}

// ── E-mails ──
async function mail(to, subject, html) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !to) return false;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({ from: process.env.RESEND_FROM || RESEND_FROM, to: [to], reply_to: NOTIF_TO_EMAIL, subject, html }),
  });
  if (!r.ok) throw new Error('Resend ' + r.status);
  return true;
}

const bouton = (href, texte, couleur) => `<p><a href="${href}" style="display:inline-block;background:${couleur || '#0d5baf'};color:#fff;text-decoration:none;padding:11px 20px;border-radius:6px;font-weight:bold">${texte}</a></p>`;
const pied = '<p style="color:#666;font-size:13px">Une question ? Répondez à cet e-mail ou appelez le 06 67 92 46 30.</p>';
const lienCompte = (lead) => `${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier || '')}`;

function mailRelance(lead, lienPaiement) {
  const r = lead.reparation, ct = r.contact || {}, a = r.acompte;
  return {
    subject: `Rappel : acompte à régler pour votre dossier ${lead.dossier}`,
    html: `<div style="${STYLE}"><p>Bonjour ${escape(ct.prenom || '')},</p>`
      + `<p>Votre demande de réparation <strong>${escape(lead.dossier)}</strong> (${escape(r.boitierNom || 'boîtier')}) attend toujours l'acompte de <strong>${escape(eur(a.montant))}</strong>.</p>`
      + '<p>Dès qu\'il est réglé, vous recevez par e-mail votre étiquette d\'envoi prépayée et la fiche à glisser dans le colis. L\'acompte est déduit de la facture.</p>'
      + (lienPaiement ? bouton(lienPaiement, `💳 Payer l'acompte de ${escape(eur(a.montant))}`, '#0b7a52') : '')
      + bouton(lienCompte(lead), 'Voir mon dossier')
      + '<p>Sans règlement d\'ici 5 jours, le dossier sera clos. Vous pourrez toujours nous recontacter pour le relancer.</p>'
      + pied + '</div>',
  };
}

function mailAbandon(lead) {
  const r = lead.reparation, ct = r.contact || {};
  return {
    subject: `Dossier ${lead.dossier} clos`,
    html: `<div style="${STYLE}"><p>Bonjour ${escape(ct.prenom || '')},</p>`
      + `<p>Faute de règlement de l'acompte, nous avons clos votre demande de réparation <strong>${escape(lead.dossier)}</strong> (${escape(r.boitierNom || 'boîtier')}). Rien ne vous a été facturé.</p>`
      + '<p>Votre boîtier pose toujours problème ? Répondez simplement à cet e-mail : nous relançons le dossier avec un nouveau lien de paiement.</p>'
      + pied + '</div>',
  };
}

// ── Traitements ──
async function relancer(db, snap, lead, now) {
  const r = lead.reparation, a = r.acompte;
  let lien = '';
  if (a.devisId && PAY.actif()) {
    const ds = await db.collection('docs').doc(String(a.devisId)).get();
    const d = ds.exists ? ds.data() : null;
    if (d && d.acompte && d.acompte.recu) return null; // payé, le webhook va mettre le dossier à jour
    if (d && d.acompteDemande && d.statut !== 'annulé') lien = await PAY.assurerLien(db, d);
  }
  const m = mailRelance(lead, lien);
  let envoye = false;
  try { envoye = await mail((r.contact || {}).email || lead.email, m.subject, m.html); } catch (e) { console.warn('relances : rappel', lead.dossier, '—', e.message); }
  await snap.ref.update({ 'reparation.acompte.relanceLe': new Date(now).toISOString(), 'reparation.acompte.relanceEnvoyee': envoye });
  return { dossier: lead.dossier, nom: lead.name, envoye };
}

async function abandonner(db, snap, lead, now) {
  const quand = new Date(now).toISOString();
  // Relecture : un paiement a pu arriver entre-temps.
  const frais = await snap.ref.get();
  if (actionAcompte(frais.data(), now) !== 'abandon') return null;
  await snap.ref.update({
    'reparation.etape': 'annulee',
    'reparation.acompte.statut': 'abandonne',
    'reparation.acompte.abandonLe': quand,
    etapes: admin.firestore.FieldValue.arrayUnion({ etape: 'annulee', at: quand, par: 'relance-auto' }),
  });
  const m = mailAbandon(lead);
  let envoye = false;
  try { envoye = await mail((lead.reparation.contact || {}).email || lead.email, m.subject, m.html); } catch (e) { console.warn('relances : abandon', lead.dossier, '—', e.message); }
  return { dossier: lead.dossier, nom: lead.name, envoye };
}

function recap(relances, abandons, colis) {
  const ligne = (x) => `<li><strong>${escape(x.dossier || '—')}</strong> · ${escape(x.nom || '')}${x.detail ? ' — ' + escape(x.detail) : ''}${x.envoye === false ? ' <em>(e-mail non envoyé)</em>' : ''}</li>`;
  const bloc = (titre, liste) => (liste.length ? `<h3 style="font-size:15px;margin:16px 0 6px">${titre}</h3><ul style="padding-left:18px;margin:0">${liste.map(ligne).join('')}</ul>` : '');
  const sujet = [colis.length && `📦 ${colis.length} colis immobile${colis.length > 1 ? 's' : ''}`,
    relances.length && `💶 ${relances.length} rappel${relances.length > 1 ? 's' : ''} d'acompte`,
    abandons.length && `🗂️ ${abandons.length} dossier${abandons.length > 1 ? 's' : ''} clos`].filter(Boolean).join(' · ');
  return {
    subject: `Réparations : ${sujet}`,
    html: `<div style="${STYLE}">`
      + bloc('📦 Colis qui n\'a pas bougé depuis 5 jours', colis)
      + bloc('💶 Rappel d\'acompte envoyé (demande de plus de 48 h)', relances)
      + bloc('🗂️ Dossiers clos faute d\'acompte (7 jours)', abandons)
      + `<p>Détails dans la gestion, onglet <a href="${SITE}/gestion">Réparations</a>. Un dossier clos se relance avec « 💶 Renvoyer le devis + acompte ».</p></div>`,
  };
}

const handler = async () => {
  initFirebase();
  const db = admin.firestore();
  const now = Date.now();
  const relances = [], abandons = [], colis = [];

  const acomptes = await db.collection('leads').where('reparation.acompte.statut', '==', 'demande').get();
  for (const snap of acomptes.docs) {
    const lead = snap.data();
    const action = actionAcompte(lead, now);
    try {
      if (action === 'relance') { const x = await relancer(db, snap, lead, now); if (x) relances.push(x); }
      else if (action === 'abandon') { const x = await abandonner(db, snap, lead, now); if (x) abandons.push(x); }
    } catch (e) { console.error('relances : acompte', lead.dossier, '—', e.message); }
  }

  const depuis = new Date(now - FENETRE_COLIS_MS).toISOString();
  const vus = new Map();
  for (const champ of ['colisAller', 'colis']) {
    const q = await db.collection('leads').where(`reparation.${champ}.creeLe`, '>=', depuis).get();
    q.docs.forEach((s) => vus.set(s.id, s));
  }
  for (const snap of vus.values()) {
    const lead = snap.data();
    const sens = colisImmobiles(lead, now);
    if (!sens.length) continue;
    const maj = {};
    for (const s of sens) {
      const f = SC.champs(s), c = lead.reparation[f.colis];
      maj[`reparation.${f.colis}.alerteLe`] = c.statutLe || c.creeLe;
      colis.push({
        dossier: lead.dossier, nom: lead.name,
        detail: (s === 'aller' ? 'envoi du client vers l\'atelier' : 'envoi vers le client')
          + ` (${c.transporteur || 'Sendcloud'}${lead.reparation[f.suivi] ? ', suivi ' + lead.reparation[f.suivi] : ''}) : « ${c.statut || 'Étiquette créée'} » depuis le `
          + new Date(temps(c.statutLe) || temps(c.creeLe)).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }),
      });
    }
    await snap.ref.update(maj).catch((e) => console.error('relances : colis', lead.dossier, '—', e.message));
  }

  if (relances.length || abandons.length || colis.length) {
    const m = recap(relances, abandons, colis);
    await mail(NOTIF_TO_EMAIL, m.subject, m.html).catch((e) => console.warn('relances : récap atelier —', e.message));
  }
  return { statusCode: 200, body: JSON.stringify({ relances: relances.length, abandons: abandons.length, colis: colis.length }) };
};

exports.handler = schedule('17 * * * *', handler);
exports._test = { actionAcompte, colisImmobiles, mailRelance, mailAbandon, recap, RELANCE_MS, ABANDON_MS, COLIS_MS };
