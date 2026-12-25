// Rétractation en ligne (art. L.221-21 et D.221-5 C. conso, obligatoire depuis le
// 19 juin 2026 sur un site qui vend à des particuliers).
//
// Page publique /retractation (« Renoncer au contrat ici ») : le client indique son
// nom, le contrat et l'adresse e-mail où recevoir l'accusé de réception, puis valide
// une seconde fois (« Confirmer la rétractation »). Aussi appelée quand il choisit le
// motif « Rétractation » dans son espace client (reparation.js `retour`).
//
// Chaque déclaration crée un lead `source: 'retractation'` (preuve datée, visible dans
// « Demandes du site ») :
//   retractation = { contrat, nom, email, at, leadId, dossier, accuse }
// Si le n° est celui d'un dossier ou d'une commande au même e-mail, il est aussi noté
// dessus (`reparation.retractation = { at, declarationId }`), et une commande de la
// boutique déjà expédiée ouvre son retour (`reparation.sav`, motif « retractation »).
//
// On enregistre tout, même hors délai ou pour un pro : c'est l'atelier qui juge. La
// réponse au navigateur ne dit jamais si le n° existe.

const admin = require('firebase-admin');
const MA = require('../_lib/mails-auto');
const MB = require('../_lib/mails-boutique');
const { propre, mailClientAutorise } = require('../_lib/mails-clients');

const SITE = 'https://areprog.fr';
const ATELIER = 'contact@areprog.fr';
const JOUR = 24 * 3600 * 1000;

const texte = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
// Repris dans un mail envoyé à une adresse non vérifiée : sans lien ni nom de domaine.
const sur = (v) => propre(String(v || '').replace(/n\s?[°º]\s*/gi, 'numéro '), 160);
const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const emailValide = (e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);
const lien = (v) => /:\/\/|www\./i.test(v);
const dateHeure = (iso) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const jour = (ms) => new Date(ms).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });

const STYLE = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55';
const tableau = (l) => '<table style="font-size:14px;border-collapse:collapse;margin:8px 0 18px">'
  + l.filter((x) => x[1]).map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#666;vertical-align:top">${escape(k)}</td><td style="padding:3px 0"><strong>${escape(v)}</strong></td></tr>`).join('') + '</table>';

// Dossier ou commande visé : n° exact ET même adresse e-mail.
async function trouverContrat(db, contrat, email) {
  const m = /\b(BTQ|REP|DEB)-\d{6}-[0-9A-F]{4}\b/i.exec(contrat);
  if (!m) return null;
  const snap = await db.collection('leads').where('dossier', '==', m[0].toUpperCase()).limit(1).get();
  if (snap.empty) return null;
  const lead = snap.docs[0].data();
  const ct = (lead.reparation && lead.reparation.contact) || {};
  const meme = [lead.email, ct.email].some((e) => e && String(e).toLowerCase() === email);
  return meme ? { ref: snap.docs[0].ref, id: snap.docs[0].id, lead } : null;
}

function mailAccuse(d) {
  return `<div style="${STYLE}"><p>Bonjour,</p>`
    + '<p>Nous accusons réception de votre déclaration de rétractation :</p>'
    + tableau([['Nom', sur(d.nom)], ['Contrat concerné', sur(d.contrat)], ['E-mail', d.email], ['Déclaration', '« Je me rétracte du contrat indiqué ci-dessus. »'], ['Envoyée le', dateHeure(d.at) + ' (heure de Paris)']])
    + '<p>Conservez cet e-mail : il prouve la date et l\'heure de votre demande.</p>'
    + '<p><strong>La suite :</strong></p><ul style="padding-left:18px;margin:0 0 12px">'
    + '<li>Nous reprenons contact avec vous sous 48 h ouvrées.</li>'
    + '<li>Vous avez déjà reçu la pièce ? Ne la montez pas et gardez son emballage : nous vous indiquons comment la renvoyer.</li>'
    + '<li>Les sommes à vous rembourser le sont au plus tard 14 jours après cette déclaration. Si vous avez déjà reçu la pièce, nous pouvons attendre son retour.</li></ul>'
    + `<p>Vos droits en détail : <a href="${SITE}/conditions-atelier#retractation">atelier et réparation</a>, <a href="${SITE}/conditions-generales-de-vente#retractation">boutique</a>.</p>`
    + '<p style="color:#666;font-size:13px">Vous n\'êtes pas à l\'origine de cette demande ? Répondez à cet e-mail ou appelez le 06 67 92 46 30.<br><strong>AREPROG</strong>, 47 rue Vivienne, 75002 Paris</p></div>';
}

function mailAtelier(d, c, savOuvert, accuse) {
  const r = (c && c.lead.reparation) || {};
  return `<div style="${STYLE}"><p>Un client se rétracte :</p>`
    + tableau([['Nom', d.nom], ['E-mail', d.email], ['Contrat indiqué', d.contrat], ['Reçue le', dateHeure(d.at)],
      ['Dossier retrouvé', c ? `${c.lead.dossier}${r.boitierNom ? ' · ' + r.boitierNom : ''}` : 'aucun à ce n° et cet e-mail : cherchez-le dans vos devis et factures'],
      ['Étape', r.etape], ['Client', c ? (r.profil === 'pro' ? 'professionnel (pas de droit de rétractation, sauf exception)' : 'particulier') : ''],
      ['Travaux demandés avant 14 jours', c && r.debutImmediat != null ? (r.debutImmediat ? 'oui : la part déjà réalisée peut être facturée' : 'non : rien ne peut être facturé') : ''],
      ['Remboursement au plus tard le', jour(Date.parse(d.at) + 14 * JOUR)]])
    + (savOuvert ? '<p>Le retour est ouvert sur la commande, écran Boutique.</p>' : '')
    + (c && r.etape && ['recue', 'diagnostic', 'reparation', 'clonage', 'preparation'].includes(r.etape) ? '<p><strong>Arrêtez le travail en cours sur ce dossier.</strong></p>' : '')
    + (accuse ? '' : '<p><strong>L\'accusé de réception n\'est pas parti : envoyez-le au client vous-même, il est obligatoire.</strong></p>')
    + `<p><a href="${SITE}/gestion?onglet=demandes">Ouvrir la gestion</a></p></div>`;
}

// Depuis l'espace client : `o.cible` = commande déjà vérifiée { ref, id, lead }, `o.message`.
// → { at, accuse, sav }
async function declarer(db, d, o) {
  const opt = o || {};
  const at = new Date().toISOString();
  const decl = { nom: d.nom, email: d.email, contrat: d.contrat, at };
  const c = opt.cible || await trouverContrat(db, decl.contrat, decl.email);

  // 1. La preuve, avant tout le reste.
  const ref = await db.collection('leads').add({
    source: 'retractation', status: 'nouveau', name: decl.nom, email: decl.email, phone: (c && c.lead.phone) || '', city: '',
    message: `Rétractation déclarée le ${dateHeure(at)} (heure de Paris). Contrat : ${decl.contrat}.${opt.message ? ' ' + opt.message : ''}`,
    vehicle: (c && c.lead.vehicle) || {}, prestations: ['Rétractation : ' + decl.contrat],
    retractation: { ...decl, leadId: c ? c.id : '', dossier: c ? c.lead.dossier : '', accuse: false },
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // 2. Le dossier ou la commande concerné.
  let sav = null;
  if (c && c.lead.reparation) {
    const maj = { 'reparation.retractation': { at, declarationId: ref.id }, status: 'nouveau' };
    const possible = c.lead.source === 'boutique' ? MB.savPossible(c.lead) : { ok: false };
    if (possible.ok && possible.motifs.includes('retractation')) {
      sav = { statut: 'demandee', motif: 'retractation', message: opt.message || '', demandeLe: at, note: '', colis: null, historique: [{ statut: 'demandee', at, par: 'client', note: '' }] };
      maj['reparation.sav'] = sav;
      if (c.lead.reparation.sav) maj['reparation.savPrecedents'] = admin.firestore.FieldValue.arrayUnion(c.lead.reparation.sav);
    }
    try { await c.ref.update(maj); } catch (e) { console.error('retractation : dossier non mis à jour —', e.message); sav = null; }
  }

  // 3. L'accusé de réception (obligatoire), puis l'atelier.
  let accuse = false;
  // 3 par adresse et par jour : la page ne doit pas servir à inonder un tiers.
  if (await mailClientAutorise(db, decl.email, 'retractation-mail')) {
    try { accuse = !!(await MA.envoyer('retractation-client', { to: decl.email, subject: `Accusé de réception de votre rétractation, ${sur(decl.contrat) || 'AREPROG'}`, html: mailAccuse(decl), replyTo: ATELIER, ref: decl.contrat })).envoye; }
    catch (e) { console.error('retractation : accusé non envoyé —', e.message); }
  }
  if (accuse) await ref.update({ 'retractation.accuse': true }).catch(() => {});
  try { await MA.envoyer('retractation-atelier', { to: ATELIER, subject: `Rétractation : ${decl.contrat} (${decl.nom})`, html: mailAtelier(decl, c, !!sav, accuse), replyTo: decl.email, ref: decl.contrat }); }
  catch (e) { console.error('retractation : atelier non prévenu —', e.message); }
  return { at, accuse, sav };
}

// Action publique 'retractation' : { nom, email, contrat, confirme: true }.
async function deposer(db, body) {
  const d = { nom: texte(body.nom, 120), email: texte(body.email, 160).toLowerCase(), contrat: texte(body.contrat, 160) };
  if (d.nom.length < 2) return { status: 400, body: { error: 'Indiquez votre nom.' } };
  if (d.contrat.length < 3) return { status: 400, body: { error: 'Indiquez le n° de commande, de dossier ou de devis, ou décrivez la prestation.' } };
  if (!emailValide(d.email)) return { status: 400, body: { error: 'Indiquez une adresse e-mail valide : l\'accusé de réception y est envoyé.' } };
  if (lien(d.nom) || lien(d.contrat)) return { status: 400, body: { error: 'Les liens ne sont pas acceptés.' } };
  if (body.confirme !== true) return { status: 400, body: { error: 'Confirmez la rétractation.' } };
  const r = await declarer(db, d);
  return { status: 200, body: { ok: true, at: r.at, accuse: r.accuse } };
}

module.exports = { deposer, declarer, trouverContrat };
