// E-mails automatiques de la boutique (/boutique) — partagés par les fonctions
// `livraison` (gestion : changement d'étape, retours), `paiement` (webhook
// Stripe : clonage réglé), `reparation` (espace client : demande de retour) et
// `mcp` (connecteur Claude : changement d'étape).
//
// Étapes qui déclenchent un e-mail au client (la confirmation de paiement est
// envoyée par le webhook Stripe, cf. paiement.js `mailsCommande`) :
//   recue        (clonage) calculateur d'origine reçu
//   preparation  (retrait à l'atelier seulement) prêt à retirer
//   prete        (clonage) clone prêt + lien de paiement de la facture du clonage, jointe
//   expediee     (envoi) expédié, avec transporteur, n° et lien de suivi Sendcloud
// Chaque envoi est noté dans `reparation.mails.<étape>` (date ISO) : un même
// e-mail ne part qu'une fois, sauf renvoi forcé depuis la gestion.
//
// Retours / garantie (`reparation.sav`, cf. SAV_STATUTS) : accusé de demande,
// acceptation avec l'étiquette retour Sendcloud en pièce jointe, refus, retour
// reçu à l'atelier, dossier clos.

const P = require('./paiement');
const BTQ = require('../../../boutique-data.js');
const MA = require('./mails-auto');
const FACT = require('./facture');
const RI = require('./retractation-info');

const SITE = P.SITE;
const ATELIER = 'contact@areprog.fr';
const TEL = '06 67 92 46 30';

const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (n) => P.round2(n).toFixed(2).replace('.', ',') + ' €';
const STYLE = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55';
const BOUTON = 'display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold';
const ENCART = 'padding:10px 14px;background:#f4f5f7;border-radius:6px';

// Motifs de retour proposés au client, et statuts du dossier de retour.
const SAV_MOTIFS = {
  retractation: 'Rétractation (14 jours)',
  defaut: 'Calculateur défectueux (garantie)',
  erreur: 'Calculateur ne correspondant pas à ma commande',
  autre: 'Autre motif',
};
const SAV_STATUTS = {
  demandee: 'Demande reçue, en cours d\'examen',
  acceptee: 'Retour accepté : étiquette envoyée',
  recu: 'Calculateur reçu à l\'atelier',
  refusee: 'Retour refusé',
  close: 'Retour traité',
};

// Le client peut-il demander un retour, et pour quels motifs ?
// Commande expédiée (ou remise) ; particulier : garantie légale de conformité 2 ans,
// rétractation dans les 14 jours de la réception (on laisse 30 jours après l'expédition,
// l'atelier vérifie) ; pro : garantie commerciale de BTQ.CONFIG.GARANTIE_MOIS mois.
const JOUR = 24 * 3600 * 1000;
function savPossible(lead, maintenant) {
  const r = (lead && lead.reparation) || {};
  const now = maintenant || Date.now();
  if (r.etape !== 'expediee') return { ok: false, raison: 'La demande de retour s\'ouvre une fois la commande expédiée ou remise.' };
  const en = (lead.etapes || []).filter((e) => e.etape === 'expediee').map((e) => Date.parse(e.at)).filter(Number.isFinite).sort((a, b) => b - a)[0];
  const depuis = en || now;
  const pro = r.profil === 'pro';
  const fin = new Date(depuis);
  fin.setMonth(fin.getMonth() + (pro ? BTQ.CONFIG.GARANTIE_MOIS : 24));
  const s = r.sav;
  if (s && ['refusee', 'close'].indexOf(s.statut) < 0) return { ok: false, enCours: true, raison: 'Une demande de retour est déjà en cours.' };
  if (now > fin.getTime()) return { ok: false, raison: 'La période de garantie de cette commande est terminée.' };
  const motifs = Object.keys(SAV_MOTIFS).filter((k) => k !== 'retractation' || (!pro && now - depuis <= 30 * JOUR));
  return { ok: true, motifs, jusquau: fin.toISOString() };
}

// Envoi par le catalogue des mails automatiques (interrupteur, journal, archive).
// → true si parti, false si désactivé ou sans destinataire/clé.
async function mail(type, { to, subject, html, attachments, replyTo, ref }) {
  if (!to) return false;
  const r = await MA.envoyer(type, { to, subject, html, attachments, replyTo: replyTo || ATELIER, ref });
  return r.envoye ? true : (r.desactive ? 'desactive' : false);
}

function lienCommande(lead) {
  return `${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier || '')}`;
}

// Gabarit commun : bonjour, corps, bouton vers la commande, pied.
function cadre(lead, corps, bouton) {
  const ct = (lead.reparation && lead.reparation.contact) || {};
  const b = bouton === false ? null : bouton || { href: lienCommande(lead), texte: 'Suivre ma commande' };
  return `<div style="${STYLE}"><p>Bonjour ${escape(ct.prenom || '')},</p>${corps}`
    + (b ? `<p><a href="${escape(b.href)}" style="${BOUTON}">${escape(b.texte)}</a></p>` : '')
    + `<p style="color:#666;font-size:13px">Commande ${escape(lead.dossier || '')} · Une question ? Répondez à cet e-mail ou appelez le ${TEL}.</p></div>`;
}

function destinataire(lead) {
  const ct = (lead.reparation && lead.reparation.contact) || {};
  return ct.email || lead.email || '';
}

function adresseLivraison(lead) {
  const r = lead.reparation || {}, ct = r.contact || {};
  const a = r.retour && r.retour.adresse ? r.retour : { nom: `${ct.prenom || ''} ${ct.nom || ''}`.trim(), adresse: ct.adresse, cp: ct.cp, ville: ct.ville };
  return [a.nom, a.adresse, `${a.cp || ''} ${a.ville || ''}`.trim()].filter(Boolean);
}

// Facture du clonage à régler : facture du dossier (demandeRef) avec un reste dû.
async function factureClonage(db, leadId) {
  const snap = await db.collection('docs').where('demandeRef', '==', 'leads:' + leadId).get();
  const liste = snap.docs.map((x) => x.data()).filter((d) => d && d.type === 'facture' && d.statut !== 'annulé');
  const due = liste.find((d) => P.resteDu(d) > 0);
  if (due) return { facture: due, lien: P.actif() ? await P.assurerLien(db, due) : '' };
  return { facture: null, lien: '' };
}

// Contenu de l'e-mail d'une étape, ou { raison } si l'étape n'en envoie pas. `facture` : celle
// que l'e-mail présente, `pj` : son PDF (null s'il n'a pas pu être généré).
async function contenuEtape(db, leadId, lead, etape) {
  const r = lead.reparation || {}, b = r.boutique || {};
  const clonage = b.option === 'clonage';
  const retrait = b.livraison === 'retrait';
  const article = escape(r.boitierNom || b.produitNom || 'votre calculateur');

  if (etape === 'recue' && clonage) {
    const fin = r.debutImmediat === false ? RI.finDelaiDossier(lead) : null;
    const attente = fin && fin > Date.now() ? fin : null;
    return {
      type: 'commande-recue',
      sujet: `Calculateur d'origine reçu — commande ${lead.dossier}`,
      html: cadre(lead, `<p>Nous avons bien reçu votre calculateur d'origine à l'atelier. ${attente ? `Le clonage commence après votre délai de rétractation, soit après le ${attente.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}. Pour commencer plus tôt, répondez à cet e-mail : « Je demande que le travail commence sans attendre la fin du délai de rétractation. »` : `Nous lisons ses données et les écrivons sur le calculateur d'occasion de votre commande (${article}).`}</p>`
        + `<p>${attente ? '' : escape(BTQ.CONFIG.DELAI_CLONAGE) + '. '}Nous vous écrivons dès que le clone est prêt.</p>`),
    };
  }

  if (etape === 'preparation' && retrait) {
    return {
      type: 'commande-retrait',
      sujet: `Votre calculateur est prêt à retirer — commande ${lead.dossier}`,
      html: cadre(lead, `<p>Votre commande (${article}) est contrôlée et prête. Vous pouvez venir la retirer à l'atelier de Biarritz : appelez-nous au ${TEL} pour convenir d'un créneau.</p>`
        + '<p>Pensez à vous munir du n° de commande ci-dessous.</p>'),
    };
  }

  // Commande pro à 30 jours : le clonage est facturé à terme, le renvoi n'attend pas le règlement.
  if (etape === 'prete' && clonage && b.paiementMode === '30j') {
    return {
      type: 'commande-prete',
      sujet: `Clone prêt — commande ${lead.dossier}`,
      html: cadre(lead, `<p>Bonne nouvelle : le clonage est terminé. Le calculateur d'occasion porte maintenant les données de votre calculateur d'origine et a été contrôlé.</p>`
        + `<p>Le clonage (${escape(eur(b.prix && b.prix.plusTard != null ? b.prix.plusTard : BTQ.CONFIG.CLONAGE_TTC))} TTC) est facturé à ${BTQ.CONFIG.ECHEANCE_JOURS} jours, comme le calculateur : `
        + `${retrait ? 'vous pouvez retirer vos deux calculateurs à l\'atelier sans attendre.' : 'nous vous renvoyons vos deux calculateurs sans attendre le règlement, et vous recevez le n° de suivi par e-mail.'}</p>`),
    };
  }

  if (etape === 'prete' && clonage) {
    const { facture, lien } = await factureClonage(db, leadId);
    if (!facture) return { raison: 'facture-clonage', message: 'Aucune facture de clonage à régler sur ce dossier : créez-la (→ Devis clonage, puis facture), puis renvoyez l\'e-mail.' };
    const reste = P.resteDu(facture);
    const pj = await FACT.piece(db, facture);
    const corps = `<p>Bonne nouvelle : le clonage est terminé. Le calculateur d'occasion porte maintenant les données de votre calculateur d'origine et a été contrôlé.</p>`
      + `<p style="${ENCART}">Facture <strong>${escape(facture.num)}</strong>${pj ? ' (jointe)' : ''} — clonage : <strong>${escape(eur(reste))} TTC</strong> à régler</p>`
      + `<p>${retrait ? 'Dès le règlement, vous pourrez retirer vos deux calculateurs à l\'atelier.' : 'Dès le règlement, nous vous renvoyons vos deux calculateurs en envoi suivi, et vous recevez le n° de suivi par e-mail.'}</p>`
      + (lien ? '' : `<p>Règlement par virement, par téléphone au ${TEL} ou à l'atelier.</p>`);
    return {
      type: 'commande-prete',
      facture, pj,
      sujet: `Clone prêt : ${eur(reste)} à régler — commande ${lead.dossier}`,
      html: cadre(lead, corps, lien ? { href: lien, texte: `Payer ${eur(reste)} par carte` } : undefined),
    };
  }

  if (etape === 'expediee' && !retrait) {
    const colis = r.colis || {};
    const suivi = r.suiviColis || '';
    const url = /^https:\/\//.test(colis.suiviUrl || '') ? colis.suiviUrl : '';
    const corps = `<p>${clonage ? 'Vos deux calculateurs (l\'occasion cloné et votre calculateur d\'origine) sont' : `Votre commande (${article}) est`} en route, en envoi suivi.</p>`
      + `<p style="${ENCART}">`
      + (colis.transporteur ? `Transporteur : <strong>${escape(colis.transporteur)}</strong><br>` : '')
      + (suivi ? `N° de suivi : <strong>${escape(suivi)}</strong><br>` : 'Le n° de suivi apparaîtra dans votre espace client.<br>')
      + `Livraison à : ${adresseLivraison(lead).map(escape).join(', ')}</p>`
      + `<p>Au montage, ${clonage ? 'branchez le calculateur cloné à la place de l\'ancien : il démarre comme le vôtre, sans programmation.' : 'pensez à faire adapter le calculateur à votre véhicule (programmation, codage) si besoin.'} `
      + `En cas de souci, la demande de retour ou de garantie se fait depuis votre espace client.</p>`;
    return {
      type: 'commande-expediee',
      sujet: `Commande ${lead.dossier} expédiée${suivi ? ' — suivi ' + suivi : ''}`,
      html: cadre(lead, corps, url ? { href: url, texte: 'Suivre mon colis' } : undefined),
    };
  }

  return { raison: 'sans-email' };
}

// Envoie l'e-mail de l'étape en cours (ou `opts.etape`) d'une commande.
// → { envoye: true } | { envoye: false, raison, message? }
async function notifierEtape(db, leadId, opts) {
  const o = opts || {};
  const ref = db.collection('leads').doc(String(leadId));
  const snap = await ref.get();
  if (!snap.exists) return { envoye: false, raison: 'introuvable' };
  const lead = snap.data();
  if (lead.source !== 'boutique' || !lead.reparation) return { envoye: false, raison: 'pas-boutique' };
  const etape = o.etape || lead.reparation.etape;
  const deja = (lead.reparation.mails || {})[etape];
  if (deja && !o.force) return { envoye: false, raison: 'deja-envoye', le: deja };
  const c = await contenuEtape(db, snap.id, lead, etape);
  if (!c.html) return { envoye: false, raison: c.raison, message: c.message };
  const to = destinataire(lead);
  if (!to) return { envoye: false, raison: 'sans-adresse' };
  const ok = await mail(c.type, { to, subject: c.sujet, html: c.html, attachments: c.pj, ref: lead.dossier });
  if (ok === 'desactive') return { envoye: false, raison: 'desactive', message: 'Cet e-mail est désactivé (Communication › Mails auto).' };
  if (!ok) return { envoye: false, raison: 'non-envoye' };
  await ref.update({ ['reparation.mails.' + etape]: new Date().toISOString() });
  if (c.pj) await FACT.noterEnvoi(db, c.facture, to);
  return { envoye: true, etape };
}

// Facture réglée en ligne sur une commande de la boutique : le clonage, ou une commande pro
// à 30 jours. La facture acquittée est jointe.
async function notifierFacturePayee(db, leadId, facture) {
  const snap = await db.collection('leads').doc(String(leadId)).get();
  if (!snap.exists || snap.data().source !== 'boutique') return false;
  const lead = snap.data();
  const b = lead.reparation.boutique || {};
  const retrait = b.livraison === 'retrait';
  // Le règlement du clonage déclenche le renvoi. À 30 jours, les pièces sont parties sans l'attendre.
  const renvoi = b.option === 'clonage' && b.paiementMode !== '30j' && lead.reparation.etape !== 'expediee';
  const to = destinataire(lead);
  const aJour = await db.collection('docs').doc(String(facture.id)).get(); // avec le règlement
  const doc = aJour.exists ? aJour.data() : facture;
  const pj = await FACT.piece(db, doc);
  const html = cadre(lead, `<p>Nous avons bien reçu votre règlement de la facture <strong>${escape(facture.num || '')}</strong>${pj ? ', jointe à cet e-mail' : ''}. Merci !</p>`
    + (!renvoi ? '' : `<p>${retrait ? `Vos calculateurs vous attendent à l'atelier de Biarritz : appelez-nous au ${TEL} pour convenir du retrait.` : 'Vos calculateurs repartent sous 24 h ouvrées. Vous recevrez le n° de suivi par e-mail dès l\'expédition.'}</p>`));
  const ok = await mail('commande-reglement', { to, subject: `Règlement reçu — commande ${lead.dossier}`, html, attachments: pj, ref: lead.dossier });
  if (ok === true && pj) await FACT.noterEnvoi(db, doc, to);
  return ok;
}

// ── Retours / garantie ──────────────────────────────────────────────────
function recapSav(lead) {
  const s = (lead.reparation && lead.reparation.sav) || {};
  return `<table style="font-size:14px;border-collapse:collapse;margin:6px 0 14px">`
    + [['Commande', lead.dossier], ['Article', lead.reparation.boitierNom], ['Motif', SAV_MOTIFS[s.motif] || s.motif], ['Votre message', s.message]]
      .filter((l) => l[1]).map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#666;vertical-align:top">${escape(k)}</td><td><strong>${escape(v)}</strong></td></tr>`).join('')
    + '</table>';
}

// type : demandee | acceptee | refusee | recu | close. `extra` : { pdf (base64), suivi, note }.
async function mailSav(lead, type, extra) {
  const x = extra || {};
  const s = (lead.reparation && lead.reparation.sav) || {};
  const to = destinataire(lead);
  const note = x.note ? `<p style="${ENCART}">${escape(x.note)}</p>` : '';
  let sujet, corps, attachments;
  if (type === 'demandee') {
    sujet = `Demande de retour reçue — commande ${lead.dossier}`;
    corps = '<p>Nous avons bien reçu votre demande de retour :</p>' + recapSav(lead)
      + '<p>Nous l\'examinons sous 48 h ouvrées. Si elle est acceptée, vous recevez par e-mail une étiquette de retour prépayée à coller sur le colis.</p>'
      + '<p><strong>N\'envoyez rien avant d\'avoir reçu l\'étiquette.</strong></p>';
  } else if (type === 'acceptee') {
    sujet = `Retour accepté : votre étiquette — commande ${lead.dossier}`;
    corps = '<p>Votre demande de retour est acceptée. Vous trouverez l\'étiquette de retour en pièce jointe (PDF, aussi téléchargeable depuis votre espace client).</p>'
      + note
      + '<p><strong>Pour renvoyer le calculateur :</strong></p><ol style="padding-left:20px">'
      + '<li>Emballez-le dans un sachet antistatique, dans un carton calé (le carton d\'origine est idéal), sans l\'ouvrir.</li>'
      + `<li>Glissez un papier avec le n° <strong>${escape(lead.dossier)}</strong> dans le colis.</li>`
      + '<li>Imprimez l\'étiquette, collez-la sur le carton et déposez le colis au point indiqué par le transporteur.</li></ol>'
      + (x.suivi ? `<p>N° de suivi du retour : <strong>${escape(x.suivi)}</strong></p>` : '');
    if (x.pdf) attachments = [{ filename: `etiquette-retour-${lead.dossier}.pdf`, content: x.pdf }];
  } else if (type === 'refusee') {
    sujet = `Votre demande de retour — commande ${lead.dossier}`;
    corps = '<p>Après examen, nous ne pouvons pas accepter votre demande de retour en l\'état.</p>' + note
      + `<p>Appelez-nous au ${TEL} : nous cherchons toujours une solution avec vous.</p>`;
  } else if (type === 'recu') {
    sujet = `Retour reçu à l'atelier — commande ${lead.dossier}`;
    corps = '<p>Votre calculateur est bien arrivé à l\'atelier. Nous le contrôlons et revenons vers vous sous 48 h ouvrées.</p>' + note;
  } else if (type === 'close') {
    sujet = `Votre retour est traité — commande ${lead.dossier}`;
    corps = '<p>Votre retour est traité.</p>' + note + '<p>Merci pour votre confiance.</p>';
  } else return false;
  const ok = await mail(type === 'acceptee' && attachments ? 'retour-etiquette' : 'retour-client', { to, subject: sujet, html: cadre(lead, corps), attachments, ref: lead.dossier });
  if (type === 'demandee') {
    const ct = lead.reparation.contact || {};
    const html = `<div style="${STYLE}"><p>↩️ Demande de retour sur la commande <strong>${escape(lead.dossier)}</strong> (${escape(lead.name || '')} · ${escape(ct.tel || '')} · ${escape(ct.email || '')})</p>`
      + recapSav(lead) + (lead.reparation.profil === 'pro' ? '<p>Client professionnel : pas de droit de rétractation.</p>' : '')
      + '<p>À traiter dans la gestion, onglet Boutique, filtre « Retours » : accepter (étiquette retour Sendcloud) ou refuser.</p></div>';
    await mail('retour-atelier', { to: ATELIER, subject: `↩️ Retour demandé — ${lead.dossier} — ${SAV_MOTIFS[s.motif] || ''}`, html, replyTo: ct.email, ref: lead.dossier });
  }
  return ok === true;
}

module.exports = { savPossible, mail, notifierEtape, notifierFacturePayee, mailSav, contenuEtape, SAV_MOTIFS, SAV_STATUTS };
