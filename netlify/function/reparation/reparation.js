// Netlify Function — section Réparation de calculateurs (/reparation)
//
//   POST {action:'demande', …} → demande de prise en charge d'un boîtier :
//        enregistrée dans Firestore `leads` (source 'reparation', visible dans
//        l'onglet Demandes de gestion et via le connecteur Claude), n° de
//        dossier REP-AAMMJJ-XXXX, devis brouillon au tarif du catalogue
//        reparation-data.js (recalculé ici, jamais repris du navigateur),
//        fiche de prise en charge PDF renvoyée au navigateur et jointe aux
//        e-mails client et atelier.
//        Réservée à un client connecté : les coordonnées et le profil
//        (particulier / pro, donc le tarif) viennent de son compte.
//   Espace client (compte.js) — ouverture instantanée, sans validation :
//     {action:'inscription'}  particulier ou pro (SIRET vérifié par clé de
//                             Luhn), renvoie un jeton de session
//     {action:'connexion'}    e-mail + mot de passe → jeton
//     {action:'oubli'}        e-mail de réinitialisation (lien valable 1 h)
//     {action:'reinit'}       nouveau mot de passe depuis ce lien
//     {action:'moi'}          compte + dossiers de réparation, leur avancement et
//                             leurs factures (reste dû, lien de paiement en ligne)
//     {action:'profil'}       mise à jour des coordonnées
//     {action:'fiche'}        fiche de prise en charge PDF d'un de ses dossiers
//     {action:'facture'}      facture PDF d'un de ses dossiers ou d'une de ses commandes (dossier + num)
//     {action:'complement'}  réponse au devis complémentaire d'un de ses dossiers :
//                             accepter (→ réparation) ou refuser (→ retour sans réparation)
//     {action:'etiquette'}    étiquette d'envoi prépayée (Sendcloud, créée au paiement
//                             de l'acompte) d'un de ses dossiers
//   Boutique de calculateurs (/boutique, catalogue boutique-data.js, cf. _lib/boutique.js) :
//     {action:'stock'}        public : quantités suivies (0 = épuisé)
//     {action:'commande'}     client connecté : commande BTQ-… (leads, source
//                             'boutique') + session Stripe Checkout, renvoie son URL ;
//                             le webhook de `paiement` crée la facture une fois payé
//   Avis clients (avis.js) — un par dossier expédié, publiés après validation dans la gestion :
//     {action:'avis-lien'}    public, lien personnel ?d=&t= : boîtier, avis déjà donné
//     {action:'avis'}         public, même lien : dépôt de l'avis (statut 'attente')
//     GET ?avis=<slug|tous>   public, avis publiés + moyenne (fiches boîtiers, hub)
//     {action:'retractation'} public : rétractation en ligne (page /retractation, cf. retractation.js)
//     {action:'retour'}       client connecté : demande de retour / garantie sur une de
//                             ses commandes expédiées (reparation.sav), e-mails client + atelier
//     {action:'etiquetteRetour'} PDF de l'étiquette retour Sendcloud, une fois le retour accepté
//   Le jeton voyage dans l'en-tête Authorization: Bearer.
//
// Env vars : FIREBASE_SERVICE_ACCOUNT (requis), RESEND_API_KEY, RESEND_FROM,
//            REPARATION_SECRET (signature des sessions ; à défaut, clé dérivée
//            de MCP_OAUTH_SECRET), ADRESSE_ENVOI_CALCULATEUR (adresse
//            d'expédition des colis ; « \n » ou « | » entre les lignes).

const admin = require('firebase-admin');
const { checkRateLimit } = require('../_lib/rate-limit');
const { propre, mailClientAutorise } = require('../_lib/mails-clients');
const { buildFiche } = require('./fiche');
const C = require('./compte');
const PAY = require('../_lib/paiement');
const REP = require('../../../reparation-data.js');
const BQ = require('../_lib/boutique');
const MB = require('../_lib/mails-boutique');
const SC = require('../_lib/sendcloud');
const AV = require('./avis');
const RT = require('./retractation');
const RI = require('../_lib/retractation-info');
const S = require('../_lib/suivi');
const MA = require('../_lib/mails-auto');
const FACT = require('../_lib/facture');
const BTQ = BQ.BTQ;

const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];
const NOTIF_TO_EMAIL = 'contact@areprog.fr';
const SITE = 'https://areprog.fr';

// Étapes d'un dossier (affichées dans l'espace client) : définies dans _lib/suivi.js,
// qui envoie aussi l'e-mail de suivi de chaque étape. L'atelier les fait avancer
// depuis l'onglet Réparations de la gestion.
const ETAPES = S.ETAPES;

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurée');
  admin.initializeApp({ credential: admin.credential.cert(typeof raw === 'string' ? JSON.parse(raw) : raw) });
}

const texte = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const emailValide = (e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);
const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (n) => n.toFixed(2).replace('.', ',') + ' €';

function numeroDossier() {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  const p = (n) => String(n).padStart(2, '0');
  const alea = require('crypto').randomBytes(3).toString('hex').toUpperCase().slice(0, 4);
  return `REP-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${alea}`;
}

function adresseEnvoi() {
  const brut = (process.env.ADRESSE_ENVOI_CALCULATEUR || '').trim();
  return brut ? brut.split(/\\n|\n|\|/).map((l) => l.trim()).filter(Boolean) : [];
}

async function chargerTemplate() {
  try {
    const snap = await admin.firestore().collection('config').doc('template').get();
    return snap.exists ? (snap.data() || {}) : {};
  } catch (e) {
    console.warn('reparation : modèle de document introuvable —', e.message);
    return {};
  }
}

// Tous les mails de cette fonction sont automatiques : interrupteur + journal
// dans la gestion (onglet Mails auto, cf. _lib/mails-auto.js).
async function envoyerMail({ type, to, subject, html, attachments, replyTo, ref }) {
  return (await MA.envoyer(type, { to, subject, html, attachments, replyTo: replyTo || NOTIF_TO_EMAIL, ref })).envoye;
}

// ── E-mails ─────────────────────────────────────────────────────────────
function bonjour(prenom) {
  const p = propre(prenom, 40);
  return p ? `Bonjour ${escape(p)},` : 'Bonjour,';
}

function tableau(lignes) {
  return '<table style="font-size:14px;border-collapse:collapse;margin:8px 0 18px">'
    + lignes.filter((l) => l[1]).map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#666;vertical-align:top">${escape(k)}</td><td style="padding:3px 0"><strong>${escape(v)}</strong></td></tr>`).join('')
    + '</table>';
}

function recapLignes(r, lead) {
  const v = lead.vehicle;
  return [
    ['N° de dossier', lead.dossier],
    ['Boîtier', r.boitierNom],
    ['Référence', r.ref],
    ['Véhicule', [v.brand, v.model, v.year && `(${v.year})`].filter(Boolean).join(' ')],
    ['Tarif', r.tarif ? (r.tarif.aPartirDe ? 'à partir de ' : '') + (r.profil === 'pro' ? eur(r.tarif.ht) + ' HT' : eur(r.tarif.ttc) + ' TTC') : 'Sur devis après diagnostic'],
    ['Formule', r.envoi === 'postal' ? 'Envoi du colis' : 'Dépôt à l\'atelier de Biarritz'],
  ];
}

// `atelier` : dossier saisi par l'atelier depuis la gestion ({dejaRecu, sansMotDePasse}).
function mailClient(lead, atelier) {
  const r = lead.reparation;
  const v = lead.vehicle;
  const recap = recapLignes({ ...r, ref: propre(r.ref, 80) }, { ...lead, vehicle: { brand: propre(v.brand, 60), model: propre(v.model, 80), year: propre(v.year, 10) } });
  const espace = `${SITE}/reparation/compte`;
  let suite;
  if (atelier && atelier.dejaRecu) {
    suite = `<p>Votre boîtier est bien arrivé à l'atelier. ${escape(REP.CONFIG.DELAI)}. Si la panne dépasse le forfait, vous recevez un devis avant toute intervention.</p>`;
  } else if (atelier && r.envoi === 'atelier') {
    suite = '<p>Vous pouvez déposer votre boîtier à l\'atelier de Biarritz au rendez-vous convenu ensemble.</p>';
  } else if (r.envoi === 'postal') {
    const adr = adresseEnvoi();
    suite = '<h3 style="font-size:16px;margin:18px 0 6px">1. Préparez le colis</h3>'
      + '<ul style="padding-left:18px;margin:0 0 12px">'
      + '<li><strong>N\'ouvrez pas le boîtier</strong> : envoyez-le tel quel, connecteurs propres.</li>'
      + '<li>Placez-le dans un sachet antistatique (ou un sac plastique), puis dans un carton rigide calé.</li>'
      + (r.instructions ? `<li>${escape(r.instructions)}</li>` : '')
      + `<li>Imprimez la <strong>fiche de prise en charge</strong> jointe et glissez-la dans le colis (à défaut, une feuille avec le n° <strong>${escape(lead.dossier)}</strong>, votre nom et votre téléphone).</li>`
      + '</ul>'
      + '<h3 style="font-size:16px;margin:18px 0 6px">2. Expédiez-le en envoi suivi à</h3>'
      + (adr.length
        ? '<div style="background:#f4f5f7;border-left:4px solid #0d5baf;padding:12px 16px;margin:10px 0 16px;font-size:15px;line-height:1.5">' + adr.map(escape).join('<br>') + '</div>'
        : '<p>L\'adresse d\'expédition vous est communiquée par e-mail ou SMS très rapidement.</p>')
      + (r.sansAcompte
        ? '<p style="background:#eef4fb;border-radius:8px;padding:10px 14px">Compte partenaire : <strong>aucun acompte à régler</strong>. Vous préférez une <strong>étiquette d\'envoi prépayée</strong> ? Répondez simplement à cet e-mail, elle vous est envoyée sous 24 h ouvrées.</p>'
        : '<p style="background:#eef4fb;border-radius:8px;padding:10px 14px">Vous préférez une <strong>étiquette d\'envoi prépayée</strong> ? Attendez notre devis (sous 24 h ouvrées) : dès le règlement en ligne de l\'acompte, déduit de la facture, l\'étiquette vous est envoyée par e-mail.</p>')
      + '<h3 style="font-size:16px;margin:18px 0 6px">3. Nous nous occupons du reste</h3>'
      + `<p>${escape(REP.CONFIG.DELAI)}. Si la panne dépasse le forfait, vous recevez un devis avant toute intervention. `
      + (r.factureMensuelle
        ? 'Une fois la réparation faite, le boîtier repart en envoi suivi'
        : 'Une fois la réparation faite, vous recevez la facture (virement ou carte bancaire par lien) et le boîtier repart en envoi suivi')
      + (REP.CONFIG.RETOUR_INCLUS ? ', retour compris' : '') + '.'
      + (r.factureMensuelle ? ' La réparation figure sur votre <strong>facture groupée de fin de mois</strong>.' : '') + '</p>';
  } else {
    suite = '<p>Nous vous appelons très vite pour fixer votre rendez-vous de dépôt à l\'atelier de Biarritz.</p>';
  }
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
    + `<p>${bonjour(r.contact.prenom)}</p>`
    + (atelier ? '<p>Nous avons enregistré votre demande de <strong>prise en charge</strong>. Voici le récapitulatif :</p>' : '<p>Votre demande de <strong>prise en charge</strong> est bien enregistrée. Voici votre récapitulatif :</p>')
    + tableau(recap) + suite
    + `<p style="margin-top:18px;background:#eef7f2;border-radius:8px;padding:12px 16px"><strong>L'avancement de la réparation</strong> s'affiche dans votre espace client, mis à jour à chaque étape : <a href="${espace}">${SITE.replace('https://', '')}/reparation/compte</a>${atelier && atelier.sansMotDePasse ? `<br>Première connexion ? Cliquez « Mot de passe oublié » avec l'adresse ${escape(r.contact.email)} pour choisir votre mot de passe.` : ''}</p>`
    + '<p style="margin-top:20px">Une question ? Répondez simplement à cet e-mail ou appelez-nous au <a href="tel:+33667924630">06 67 92 46 30</a>.</p>'
    + '<p>À très vite,<br><strong>AREPROG</strong> — Réparation électronique automobile · Biarritz<br><a href="https://areprog.fr">areprog.fr</a></p>'
    + (r.profil !== 'pro' && (!atelier || r.envoi === 'postal') ? RI.bloc({ n: lead.dossier, attente: r.debutImmediat === false ? RI.finDelai(Date.now()) : null }) : '')
    + '</div>';
}

function mailAtelier(lead) {
  const r = lead.reparation;
  const c = r.contact;
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px">'
    + tableau([
      ...recapLignes(r, lead),
      ['Profil', r.profil === 'pro' ? `Pro — ${r.societe} (SIRET ${r.siret}${r.tva ? ', TVA ' + r.tva : ''})` : 'Particulier'],
      ['Conditions pro', [r.sansAcompte && 'garage de confiance, sans acompte', r.factureMensuelle && 'facture groupée en fin de mois'].filter(Boolean).join(' · ')],
      ['Nom', c.prenom + ' ' + c.nom], ['Téléphone', c.tel], ['E-mail', c.email],
      ['Adresse', `${c.adresse}, ${c.cp} ${c.ville}, ${c.pays}`],
      ['Retour', r.retour ? `${r.retour.nom}, ${r.retour.adresse}, ${r.retour.cp} ${r.retour.ville}` : ''],
      ['VIN', r.vin], ['Panne permanente', r.permanente], ['Codes défaut', r.codes], ['Symptômes', r.symptomes],
      ['Rétractation', r.debutImmediat === false ? `ne pas commencer avant la fin du délai de 14 jours (${RI.finDelai(Date.now()).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })})` : r.debutImmediat ? 'le client demande de commencer tout de suite' : ''],
    ])
    + `<p>Mail client : ${lead.clientNotified ? 'envoyé' : '<strong>non envoyé</strong> — instructions à transmettre'}</p>`
    + '</div>';
}

// ── Espace client ───────────────────────────────────────────────────────
const comptes = () => admin.firestore().collection(C.COLLECTION);

function lireCoordonnees(src) {
  return {
    prenom: texte(src.prenom, 60), nom: texte(src.nom, 60), tel: texte(src.tel, 30),
    adresse: texte(src.adresse, 160), cp: texte(src.cp, 10), ville: texte(src.ville, 80), pays: texte(src.pays, 40) || 'France',
    societe: texte(src.societe, 120), tva: texte(src.tva, 20).toUpperCase().replace(/\s/g, ''),
  };
}

function erreurCoordonnees(c, type) {
  if (!c.prenom || !c.nom || !c.tel || !c.adresse || !c.cp || !c.ville) return 'Coordonnées incomplètes (nom, téléphone et adresse)';
  if (type === 'pro' && !c.societe) return 'Raison sociale requise pour un compte professionnel';
  return '';
}

async function session(event) {
  const h = event.headers.authorization || event.headers.Authorization || '';
  const p = C.lireJeton(h.replace(/^Bearer\s+/i, ''), 'session');
  if (!p) return null;
  const snap = await comptes().doc(p.c).get();
  if (!snap.exists) return null;
  const c = snap.data();
  if (C.empreinte(c.mdp) !== p.v) return null; // mot de passe changé depuis
  if (c.bloque) return null; // compte suspendu depuis la gestion
  return { id: p.c, c };
}

// Dernière venue du client dans son espace, affichée dans la gestion (Comptes
// clients). Une session dure 30 jours : une visite compte autant que la saisie du
// mot de passe, mais une seule écriture par quart d'heure. Jamais bloquant.
const VISITE_MS = 15 * 60 * 1000;
async function noterConnexion(id) {
  try { await comptes().doc(id).update({ derniereConnexion: new Date().toISOString() }); } catch (e) { console.warn('reparation : dernière connexion non notée —', e.message); }
}
async function noterVisite(s) {
  if (Date.now() - Date.parse(s.c.derniereConnexion || '') < VISITE_MS) return;
  await noterConnexion(s.id);
}

const NON_CONNECTE = { status: 401, body: { error: 'Session expirée : reconnectez-vous à votre espace client.', session: false } };

// L'adresse n'est pas vérifiée à ce stade : prénom et société sont nettoyés (propre).
function mailBienvenue(c) {
  const societe = propre(c.societe, 80);
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
    + `<p>${bonjour(c.prenom)}</p>`
    + `<p>Votre espace client AREPROG est ouvert${c.type === 'pro' ? `${societe ? ` pour <strong>${escape(societe)}</strong>` : ''}, avec le tarif professionnel appliqué automatiquement (−${REP.CONFIG.REMISE_PRO} % sur le HT des réparations, −${BTQ.CONFIG.REMISE_PRO} % sur les calculateurs de la boutique)` : ''}.</p>`
    + '<p>Depuis votre espace, vous confiez un boîtier en quelques clics et suivez chaque réparation étape par étape.</p>'
    + `<p><a href="${SITE}/reparation/compte" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Accéder à mon espace</a></p>`
    + `<p style="color:#666;font-size:13px">Identifiant : ${escape(c.email)}. Vous n'êtes pas à l'origine de cette inscription ? Répondez à cet e-mail.</p>`
    + '<p>À très vite,<br><strong>AREPROG</strong> — Réparation électronique automobile · Biarritz<br><a href="tel:+33667924630">06 67 92 46 30</a></p></div>';
}

async function inscription(body, event) {
  const type = body.type === 'pro' ? 'pro' : 'part';
  const email = texte(body.email, 120).toLowerCase();
  const mdp = typeof body.motDePasse === 'string' ? body.motDePasse : '';
  const co = lireCoordonnees(body);
  const siret = type === 'pro' ? texte(body.siret, 20).replace(/\s/g, '') : '';
  if (!emailValide(email)) return { status: 400, body: { error: 'Adresse e-mail invalide' } };
  if (mdp.length < C.MDP_MIN || mdp.length > 200) return { status: 400, body: { error: `Mot de passe : ${C.MDP_MIN} caractères minimum` } };
  const err = erreurCoordonnees(co, type);
  if (err) return { status: 400, body: { error: err } };
  if (type === 'pro' && !C.siretValide(siret)) return { status: 400, body: { error: 'SIRET invalide : vérifiez les 14 chiffres' } };

  const id = C.idCompte(email);
  const compte = {
    ...co, email, type, siret, societe: type === 'pro' ? co.societe : '', tva: type === 'pro' ? co.tva : '',
    mdp: await C.hacher(mdp), derniereConnexion: new Date().toISOString(),
    createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  const lot = admin.firestore().batch();
  lot.create(comptes().doc(id), compte);
  BQ.regler30j(lot, admin.firestore(), id, null);
  try {
    await lot.commit();
  } catch (e) {
    if (e.code === 6 || /already exists/i.test(e.message)) return { status: 409, body: { error: 'Un espace client existe déjà avec cet e-mail : connectez-vous (ou « mot de passe oublié »).' } };
    throw e;
  }

  try {
    if (await mailClientAutorise(admin.firestore(), email, 'compte-mail')) {
      await envoyerMail({ type: 'compte-bienvenue', ref: email, to: email, subject: 'Votre espace client AREPROG est ouvert', html: mailBienvenue(compte) });
    }
  } catch (e) { console.error('reparation : mail de bienvenue échoué —', e.message); }
  if (type === 'pro') {
    // Ouvert sans attendre ; l'atelier est simplement prévenu (fiche dans les Demandes de gestion).
    try {
      await admin.firestore().collection('leads').add({
        source: 'compte-pro', status: 'nouveau', compteId: id,
        name: `${co.prenom} ${co.nom} (${co.societe})`, phone: co.tel, email, city: `${co.cp} ${co.ville}`,
        message: 'Compte professionnel ouvert automatiquement (SIRET au format valide).', vehicle: {},
        prestations: ['Compte professionnel — réparation et boutique de calculateurs'],
        pro: { societe: co.societe, siret, tva: co.tva, prenom: co.prenom, nom: co.nom, email, tel: co.tel, adresse: co.adresse, cp: co.cp, ville: co.ville },
        page: texte(body.page, 200), userAgent: texte(event.headers['user-agent'], 200),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      await envoyerMail({ type: 'compte-pro-atelier', ref: co.societe, to: NOTIF_TO_EMAIL, replyTo: email, subject: `Nouveau compte pro — ${co.societe}`,
        html: '<div style="font-family:Arial,sans-serif;font-size:14px"><p>Compte professionnel ouvert automatiquement :</p>' + tableau([
          ['Société', co.societe], ['SIRET', siret], ['TVA', co.tva], ['Contact', `${co.prenom} ${co.nom}`], ['Téléphone', co.tel], ['E-mail', email],
          ['Adresse', `${co.adresse}, ${co.cp} ${co.ville}`],
        ]) + `<p>Contrôle facultatif : <a href="https://annuaire-entreprises.data.gouv.fr/etablissement/${encodeURIComponent(siret)}">annuaire-entreprises.data.gouv.fr</a></p></div>` });
    } catch (e) { console.error('reparation : notification compte pro échouée —', e.message); }
  }
  return { status: 200, body: { ok: true, jeton: C.jetonSession(id, compte.mdp), compte: C.publicCompte(id, compte) } };
}

async function connexion(body) {
  const email = texte(body.email, 120).toLowerCase();
  const mdp = typeof body.motDePasse === 'string' ? body.motDePasse.slice(0, 200) : '';
  const refus = { status: 401, body: { error: 'E-mail ou mot de passe incorrect' } };
  if (!emailValide(email) || !mdp) return refus;
  const id = C.idCompte(email);
  const snap = await comptes().doc(id).get();
  if (!snap.exists) { await C.hacher(mdp); return refus; } // même durée qu'un vrai essai
  const c = snap.data();
  if (!(await C.verifier(mdp, c.mdp))) return refus;
  if (c.bloque) return { status: 403, body: { error: 'Cet espace client est suspendu. Contactez-nous au 06 67 92 46 30.' } };
  await noterConnexion(id);
  return { status: 200, body: { ok: true, jeton: C.jetonSession(id, c.mdp), compte: C.publicCompte(id, c) } };
}

// `atelier` : lien demandé depuis la gestion, sans limite d'envoi.
async function oubli(body, atelier) {
  const email = texte(body.email, 120).toLowerCase();
  const ok = { status: 200, body: { ok: true } }; // même réponse que le compte existe ou non
  if (!emailValide(email)) return ok;
  // Compté avant de savoir si le compte existe : ce refus ne révèle rien.
  if (!atelier && !(await mailClientAutorise(admin.firestore(), email, 'reinit-mail', 5))) {
    return { status: 429, body: { error: 'Plusieurs liens ont déjà été demandés pour cette adresse aujourd\'hui. Regardez dans vos courriers indésirables, ou appelez-nous au 06 67 92 46 30.' } };
  }
  const id = C.idCompte(email);
  const snap = await comptes().doc(id).get();
  if (!snap.exists) return ok;
  const c = snap.data();
  if (c.bloque) return ok;
  const lien = `${SITE}/reparation/compte?reinit=${encodeURIComponent(C.jetonReset(id, c.mdp))}`;
  try {
    await envoyerMail({ type: 'compte-reinit', ref: email, to: email, subject: 'Nouveau mot de passe — espace client AREPROG',
      html: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
        + `<p>${bonjour(c.prenom)}</p><p>Pour choisir un nouveau mot de passe, suivez ce lien (valable 1 heure, une seule fois) :</p>`
        + `<p><a href="${lien}" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Choisir un nouveau mot de passe</a></p>`
        + '<p style="color:#666;font-size:13px">Vous n\'avez rien demandé ? Ignorez cet e-mail : votre mot de passe actuel reste valable.</p>'
        + '<p><strong>AREPROG</strong> — Biarritz</p></div>' });
  } catch (e) { console.error('reparation : mail de réinitialisation échoué —', e.message); }
  return ok;
}

// Compte ouvert par l'atelier (fonction comptes-clients) : lien pour choisir son mot de
// passe. Renvoie true si l'e-mail est bien parti.
async function inviter(id, c) {
  const lien = `${SITE}/reparation/compte?bienvenue=1&reinit=${encodeURIComponent(C.jetonReset(id, c.mdp, C.INVITATION_MS))}`;
  try {
    return !!(await envoyerMail({ type: 'compte-invitation', ref: c.email, to: c.email, subject: 'Votre espace client AREPROG : choisissez votre mot de passe',
      html: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
        + `<p>Bonjour ${escape(c.prenom)},</p>`
        + `<p>Nous avons ouvert votre espace client AREPROG${c.type === 'pro' ? ` pour <strong>${escape(c.societe)}</strong>, avec le tarif professionnel` : ''}. Vous pourrez y confier un boîtier en réparation et suivre son avancement étape par étape.</p>`
        + '<p>Pour l\'activer, choisissez votre mot de passe (lien valable 7 jours, une seule fois) :</p>'
        + `<p><a href="${lien}" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Choisir mon mot de passe</a></p>`
        + `<p style="color:#666;font-size:13px">Identifiant : ${escape(c.email)}. Lien expiré ? Cliquez « Mot de passe oublié » sur <a href="${SITE}/reparation/compte?vue=connexion">votre espace client</a>. Vous ne souhaitez pas de compte ? Répondez à cet e-mail, nous le supprimerons.</p>`
        + '<p>À très vite,<br><strong>AREPROG</strong> — Réparation électronique automobile · Biarritz<br><a href="tel:+33667924630">06 67 92 46 30</a></p></div>' }));
  } catch (e) { console.error('reparation : invitation échouée —', e.message); return false; }
}

async function reinit(body) {
  const p = C.lireJeton(body.jeton, 'reset');
  const mdp = typeof body.motDePasse === 'string' ? body.motDePasse : '';
  const perime = { status: 400, body: { error: 'Ce lien n\'est plus valable : demandez-en un nouveau.' } };
  if (!p) return perime;
  if (mdp.length < C.MDP_MIN || mdp.length > 200) return { status: 400, body: { error: `Mot de passe : ${C.MDP_MIN} caractères minimum` } };
  const ref = comptes().doc(p.c);
  const snap = await ref.get();
  if (!snap.exists || C.empreinte(snap.data().mdp) !== p.v || snap.data().bloque) return perime; // déjà utilisé (ou compte suspendu)
  const hash = await C.hacher(mdp);
  await ref.update({ mdp: hash, mdpAChoisir: false, derniereConnexion: new Date().toISOString(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  const c = { ...snap.data(), mdp: hash };
  return { status: 200, body: { ok: true, jeton: C.jetonSession(p.c, hash), compte: C.publicCompte(p.c, c) } };
}

// Droit de rétractation d'un particulier : déclaration déjà faite, ou lien « Renoncer au
// contrat ici » tant que le délai court ; et date avant laquelle le travail ne commence pas.
function retractation(doc, etape) {
  const r = doc.reparation || {};
  if (r.retractation) return { retractation: { at: r.retractation.at } };
  if (r.profil === 'pro' || etape === 'annulee' || etape === 'attente_paiement') return {};
  if (doc.source === 'boutique') {
    const sav = MB.savPossible(doc);
    return { renoncer: etape !== 'expediee' || !!(sav.ok && sav.motifs.includes('retractation')) };
  }
  const fin = RI.finDelaiDossier(doc);
  if (!fin || fin < Date.now() || etape === 'expediee') return {};
  return { renoncer: true, attenteJusquau: r.debutImmediat === false && ['enregistree', 'recue'].includes(etape) ? fin.toISOString() : null };
}

function avancement(doc) {
  if (doc.source === 'boutique') return avancementBoutique(doc);
  const r = doc.reparation || {};
  const etape = r.etape || 'enregistree';
  const passees = {};
  (doc.etapes || []).forEach((e) => { passees[e.etape] = e.at; });
  // « Devis complémentaire » et « retour sans réparation » n'apparaissent que si le dossier y est passé.
  const liste = S.etapesVisibles(etape, passees);
  const v = doc.vehicle || {};
  return {
    dossier: doc.dossier, boitier: r.boitierNom || '', slug: r.boitier || '', ref: r.ref || '', envoi: r.envoi || 'postal', etape,
    vehicule: [v.brand, v.model, v.year && `(${v.year})`].filter(Boolean).join(' '),
    tarif: r.tarif || null, profil: r.profil || 'part',
    sansAcompte: !!r.sansAcompte, factureMensuelle: !!r.factureMensuelle,
    creeLe: doc.createdAt && doc.createdAt.toDate ? doc.createdAt.toDate().toISOString() : null,
    // Facturation mensuelle : rien à régler à la fin de la réparation, le boîtier repart.
    etapes: liste.map((e) => (e.k === 'prete' && r.factureMensuelle
      ? { k: e.k, titre: 'Réparée, retour en préparation', desc: 'Elle figurera sur votre facture groupée de fin de mois.', at: passees[e.k] || null }
      : { k: e.k, titre: e.t, desc: e.d, at: passees[e.k] || null })),
    suiviColis: r.suiviColis || '',
    suiviUrl: (r.colis && /^https:\/\//.test(r.colis.suiviUrl || '')) ? r.colis.suiviUrl : '',
    etatColis: (r.colis && r.colis.statut) || '',
    // Acompte demandé avec le devis (lien de paiement ajouté par moi()) et étiquette d'envoi prépayée.
    acompte: r.acompte && r.acompte.statut ? { statut: r.acompte.statut, montant: Number(r.acompte.montant) || 0, devisId: r.acompte.devisId || null } : null,
    etiquetteAller: !!(r.colisAller && r.colisAller.parcelId),
    suiviAller: r.suiviAller || '',
    // Devis complémentaire proposé après diagnostic (détail ajouté par moi()).
    complement: S.complementVisible(r)
      ? { statut: r.complement.statut, proposeLe: r.complement.proposeLe || null, reponduLe: r.complement.reponduLe || null, fraisDiagnostic: S.FRAIS_DIAGNOSTIC_TTC }
      : null,
    ...retractation(doc, etape),
    // Étiquette retour programmée : créée automatiquement au paiement du solde.
    retourAuPaiement: !!(r.retourAuto && r.retourAuto.statut === 'attente' && !(r.colis && r.colis.parcelId)),
  };
}

// Commande de la boutique : mêmes champs que pour une réparation, étapes selon l'option.
// `envoi: 'boutique'` : l'espace client n'affiche pas de fiche de prise en charge.
function avancementBoutique(doc) {
  const r = doc.reparation || {};
  const b = r.boutique || {};
  const etape = r.etape || 'attente_paiement';
  const passees = {};
  (doc.etapes || []).forEach((e) => { passees[e.etape] = e.at; });
  let prevues = BQ.ETAPES[b.option === 'clonage' ? 'clonage' : 'vierge'];
  if (b.paiementMode === '30j') prevues = prevues.filter((e) => e.k !== 'attente_paiement').map((e) => {
    const m = BQ.ETAPES_30J[e.k];
    return m ? { k: e.k, t: m.t, d: m.d || (m.avant || '') + e.d } : e;
  });
  const liste = etape === 'annulee' ? [...prevues.filter((e) => passees[e.k]), BQ.ANNULEE] : prevues;
  const v = doc.vehicle || {};
  return {
    dossier: doc.dossier, boitier: r.boitierNom || '', slug: b.produit || '', ref: r.ref || '', envoi: 'boutique', etape,
    vehicule: [v.brand, v.model, v.year && `(${v.year})`].filter(Boolean).join(' '),
    tarif: null, profil: r.profil || 'part',
    boutique: { option: b.option, livraison: b.livraison, prix: b.prix, paiementMode: b.paiementMode || 'carte' },
    sav: savPublic(r.sav),
    ...retractation(doc, etape),
    retour: (() => { const p = MB.savPossible(doc); return p.ok ? { motifs: p.motifs.map((k) => ({ k, t: MB.SAV_MOTIFS[k] })), jusquau: p.jusquau } : null; })(),
    creeLe: doc.createdAt && doc.createdAt.toDate ? doc.createdAt.toDate().toISOString() : null,
    etapes: liste.map((e) => ({ k: e.k, titre: e.t, desc: e.d, at: passees[e.k] || null })),
    suiviColis: r.suiviColis || '',
    suiviUrl: (r.colis && /^https:\/\//.test(r.colis.suiviUrl || '')) ? r.colis.suiviUrl : '',
    etatColis: (r.colis && r.colis.statut) || '',
  };
}

// Factures d'un dossier que son client peut voir (posées sur le devis créé depuis la
// demande via `demandeRef`, recopié sur la facture) : documents complets.
async function facturesVisibles(leadId, etape) {
  const prete = etape === 'prete' || etape === 'expediee' || etape === 'non_reparee';
  const db = admin.firestore();
  // Une facture groupée de fin de mois (compte pro) couvre plusieurs dossiers : `demandeRefs`.
  const [seul, groupe] = await Promise.all([
    db.collection('docs').where('demandeRef', '==', 'leads:' + leadId).get(),
    db.collection('docs').where('demandeRefs', 'array-contains', 'leads:' + leadId).get(),
  ]);
  const vus = new Set();
  const out = [];
  for (const x of [...seul.docs, ...groupe.docs]) {
    if (vus.has(x.id)) continue;
    vus.add(x.id);
    const d = x.data();
    // Une facture « créée » mais pas encore envoyée peut être un brouillon : on ne la
    // montre qu'une fois le boîtier réparé (étape « prête » ou « expédiée »).
    if (d.type !== 'facture' || d.statut === 'annulé' || (d.statut === 'créé' && !prete)) continue;
    out.push(d);
  }
  return out;
}

// Ce que l'espace client en affiche : montant, reste dû et lien de paiement en ligne.
async function factures(leadId, etape) {
  const db = admin.firestore();
  return Promise.all((await facturesVisibles(leadId, etape)).map(async (d) => {
    const reste = PAY.resteDu(d);
    return {
      num: d.num || '', date: d.date || '', ttc: PAY.round2(d.ttc), reste, groupee: Array.isArray(d.demandeRefs) && d.demandeRefs.length > 1,
      lien: reste > 0 && PAY.actif() ? await PAY.assurerLien(db, d) : '',
    };
  }));
}

// PDF d'une de ces factures (réparation ou commande de la boutique).
async function facture(s, body) {
  const t = await trouverDossier(s, body.dossier, true) || await trouverCommande(s, body.dossier);
  const num = texte(body.num, 40);
  const d = t && num && (await facturesVisibles(t.ref.id, (t.doc.reparation || {}).etape)).find((x) => x.num === num);
  if (!d) return { status: 404, body: { error: 'Facture introuvable' } };
  const pj = await FACT.piece(admin.firestore(), d);
  if (!pj) return { status: 502, body: { error: 'Facture momentanément indisponible. Réessayez, ou demandez-la-nous au 06 67 92 46 30.' } };
  return { status: 200, body: { ok: true, num: d.num, nom: pj[0].filename, pdf: pj[0].content } };
}

async function moi(s) {
  const snap = await admin.firestore().collection('leads').where('reparation.compteId', '==', s.id).get();
  // Une commande jamais payée (paiement abandonné) n'encombre pas l'espace.
  const docs = snap.docs.filter((x) => !(x.data().source === 'boutique' && (x.data().reparation || {}).etape === 'attente_paiement'));
  const dossiers = (await Promise.all(docs.map(async (x) => {
    const a = avancement(x.data());
    // Dossier de réparation rendu : lien vers le dépôt d'avis (ou l'avis déjà donné).
    if (x.data().source === 'reparation' && a.etape === 'expediee') {
      const av = x.data().avis;
      a.avis = av ? { statut: av.statut, note: av.note } : { lien: AV.lien(x.id) };
    }
    try { a.factures = await factures(x.id, a.etape); } catch (e) { console.warn('reparation : factures —', e.message); a.factures = []; }
    if (a.complement) {
      try {
        const dv = await S.devisComplement(admin.firestore(), x.data().reparation);
        if (dv) Object.assign(a.complement, { num: dv.num, lignes: dv.lignes, ht: dv.ht, tva: dv.tva, ttc: dv.ttc });
        else a.complement = null;
      } catch (e) { console.warn('reparation : devis complémentaire —', e.message); a.complement = null; }
    }
    if (a.acompte) {
      const devisId = a.acompte.devisId;
      delete a.acompte.devisId;
      if (a.acompte.statut === 'demande' && devisId && PAY.actif() && a.etape !== 'annulee') {
        try {
          const ds = await admin.firestore().collection('docs').doc(String(devisId)).get();
          const d = ds.exists ? ds.data() : null;
          if (d && d.acompteDemande && !(d.acompte && d.acompte.recu) && d.statut !== 'annulé') a.acompte.lien = await PAY.assurerLien(admin.firestore(), d);
        } catch (e) { console.warn('reparation : lien d\'acompte —', e.message); }
      }
    }
    return a;
  }))).sort((a, b) => String(b.creeLe || '').localeCompare(String(a.creeLe || '')));
  return { status: 200, body: { ok: true, compte: C.publicCompte(s.id, s.c), dossiers } };
}

async function profil(s, body) {
  const co = lireCoordonnees(body);
  if (s.c.type !== 'pro') { co.societe = ''; co.tva = ''; }
  const err = erreurCoordonnees(co, s.c.type);
  if (err) return { status: 400, body: { error: err } };
  await comptes().doc(s.id).update({ ...co, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return { status: 200, body: { ok: true, compte: C.publicCompte(s.id, { ...s.c, ...co }) } };
}

async function trouverDossier(s, numero, avecRef) {
  const dossier = String(numero || '').trim().toUpperCase();
  if (!/^REP-\d{6}-[0-9A-F]{4}$/.test(dossier)) return null;
  const snap = await admin.firestore().collection('leads').where('dossier', '==', dossier).limit(1).get();
  const doc = snap.empty ? null : snap.docs[0].data();
  const ok = doc && doc.source === 'reparation' && doc.reparation && doc.reparation.compteId === s.id;
  if (!ok) return null;
  return avecRef ? { doc, ref: snap.docs[0].ref } : doc;
}

// ── Réponse au devis complémentaire ─────────────────────────────────────
// {action:'complement', dossier, choix:'accepter'|'refuser'} : le client accepte
// (→ réparation) ou refuse (→ retour sans réparation, boîtier renvoyé en l'état).
async function complement(s, body) {
  const choix = body.choix === 'accepter' ? 'accepter' : body.choix === 'refuser' ? 'refuser' : '';
  if (!choix) return { status: 400, body: { error: 'Réponse attendue : accepter ou refuser' } };
  const t = await trouverDossier(s, body.dossier, true);
  if (!t) return { status: 404, body: { error: 'Dossier introuvable' } };
  const db = admin.firestore();
  const maintenant = new Date().toISOString();
  const etape = choix === 'accepter' ? 'reparation' : 'non_reparee';
  const res = await db.runTransaction(async (tx) => {
    const snap = await tx.get(t.ref);
    const lead = snap.data();
    const r = lead.reparation || {};
    const c = r.complement || {};
    if (c.statut !== 'propose' || r.etape !== 'attente_accord') return { deja: c.statut === 'accepte' || c.statut === 'refuse' ? c.statut : 'fermé' };
    const devisRef = c.devisId ? db.collection('docs').doc(String(c.devisId)) : null;
    const devis = devisRef ? await tx.get(devisRef) : null;
    tx.update(t.ref, {
      'reparation.complement.statut': choix === 'accepter' ? 'accepte' : 'refuse',
      'reparation.complement.reponduLe': maintenant,
      // Accepter = demander de commencer sans attendre 14 jours (écrit au-dessus du bouton).
      ...(choix === 'accepter' && r.profil !== 'pro' ? { 'reparation.debutImmediat': true } : {}),
      'reparation.etape': etape,
      etapes: admin.firestore.FieldValue.arrayUnion({ etape, at: maintenant, par: 'client' }),
      status: 'nouveau', // l'atelier voit la réponse en tête de liste
    });
    if (devis && devis.exists && devis.data().statut !== 'annulé') {
      // Pas de statut « refusé » dans la gestion : un devis refusé est annulé.
      tx.update(devisRef, { statut: choix === 'accepter' ? 'accepté' : 'annulé', reponseClient: { choix, at: maintenant } });
    }
    return { lead, c };
  });
  if (res.deja) {
    return { status: 409, body: { error: res.deja === 'accepte' ? 'Vous avez déjà accepté ce devis.' : res.deja === 'refuse' ? 'Vous avez déjà refusé ce devis.' : 'Ce devis n\'attend plus de réponse : contactez-nous au 06 67 92 46 30.' } };
  }
  const lead = res.lead, r = lead.reparation;
  let fd = null;
  if (choix === 'refuser') {
    try { fd = await S.creerFactureDiagnostic(db, t.ref.id); } catch (e) { console.error('reparation : facture de diagnostic —', e.message); fd = { erreur: e.message }; }
  }
  try {
    await envoyerMail({
      type: 'complement-atelier', ref: lead.dossier,
      to: NOTIF_TO_EMAIL, replyTo: r.contact && r.contact.email,
      subject: `${choix === 'accepter' ? '✅ Devis accepté' : '↩️ Devis refusé, retour sans réparation'} — ${lead.dossier} — ${lead.name || ''}`,
      html: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px">'
        + `<p>Le client a <strong>${choix === 'accepter' ? 'accepté' : 'refusé'}</strong> le devis complémentaire ${escape(res.c.devisNum || '')} du dossier <strong>${escape(lead.dossier)}</strong> (${escape(r.boitierNom || '')}).</p>`
        + (choix === 'accepter' ? '<p>Le dossier est passé en « Réparation en cours ».</p>'
          : '<p>Le dossier est passé en « Retour sans réparation », le devis complémentaire est annulé.</p>'
            + (fd && fd.num ? `<p>Facture de diagnostic <strong>${escape(fd.num)}</strong> (${escape(eur(fd.ttc))} TTC) créée automatiquement${fd.acompte ? `, acompte de ${escape(eur(fd.acompte))} transféré dessus (devis initial annulé)` : ''}.${fd.trop ? ` <strong>⚠️ L'acompte dépasse les frais : ${escape(eur(fd.trop))} à rembourser au client.</strong>` : ''}</p>`
              : `<p><strong>⚠️ Facture de diagnostic non créée${fd && fd.erreur ? ' : ' + escape(fd.erreur) : ''}</strong> — à faire à la main (${S.FRAIS_DIAGNOSTIC_TTC} € TTC, acompte déduit).</p>`)
            + '<p>Préparez l\'étiquette de retour (« Étiquette de retour au paiement » sur le dossier) : elle est créée dès que le client a réglé.</p>')
        + '</div>',
    });
  } catch (e) { console.warn('reparation : notification réponse devis —', e.message); }
  try { await S.notifierEtape(db, t.ref.id, { etape }); } catch (e) { console.warn('reparation : e-mail de suivi —', e.message); }
  return { status: 200, body: { ok: true, etape } };
}

async function fichePdf(r, dossier, vehicle) {
  const tpl = await chargerTemplate();
  return buildFiche({ ...r, dossier, vehicule: { marque: vehicle.brand, modele: vehicle.model, annee: vehicle.year, vin: r.vin } }, tpl,
    { adresseEnvoi: adresseEnvoi(), retourInclus: REP.CONFIG.RETOUR_INCLUS });
}

async function etiquette(s, body) {
  const doc = await trouverDossier(s, body.dossier);
  const c = doc && doc.reparation.colisAller;
  if (!c || !c.parcelId) return { status: 404, body: { error: 'Pas d\'étiquette d\'envoi sur ce dossier' } };
  const pdf = await SC.telechargerEtiquette(c.parcelId);
  if (!pdf) return { status: 502, body: { error: 'Étiquette momentanément indisponible, réessayez dans quelques minutes.' } };
  return { status: 200, body: { ok: true, dossier: doc.dossier, pdf } };
}

async function fiche(s, body) {
  const doc = await trouverDossier(s, body.dossier);
  if (!doc) return { status: 404, body: { error: 'Dossier introuvable' } };
  return { status: 200, body: { ok: true, dossier: doc.dossier, pdf: await fichePdf(doc.reparation, doc.dossier, doc.vehicle || {}) } };
}

// ── Demande de prise en charge ──────────────────────────────────────────
// `atelier` : saisie par l'atelier depuis la gestion (fonction comptes-clients), au nom
// du compte `s` = {par, dejaRecu, prevenir}. Référence facultative, pas de case CGV
// (le client ne les a pas acceptées lui-même), pas d'e-mail à l'atelier.
async function demande(s, body, event, atelier) {
  const v = body.vehicule || {};
  const compte = s.c;
  const profilClient = compte.type === 'pro' ? 'pro' : 'part';
  const b = REP.trouver(texte(body.boitier, 80));
  const symptomesCoches = Array.isArray(body.symptomesCoches) ? body.symptomesCoches.map((x) => texte(x, 200)).filter(Boolean).slice(0, 20) : [];
  const r = {
    compteId: s.id,
    profil: profilClient,
    societe: compte.societe || '', siret: compte.siret || '', tva: compte.tva || '',
    // Particulier : a-t-il demandé que le travail commence avant la fin des 14 jours de
    // rétractation (art. L.221-25 C. conso) ? Absent pour un pro ou un dossier saisi à l'atelier.
    ...(profilClient === 'part' && !atelier ? { debutImmediat: body.debutImmediat === true } : {}),
    boitier: b ? b.slug : 'autre',
    boitierNom: b ? b.nom : 'Boîtier électronique (à identifier)',
    ref: texte(body.ref, 80),
    vin: texte(v.vin, 17).toUpperCase(),
    symptomes: [symptomesCoches.join(' ; '), texte(body.symptomes, 1500)].filter(Boolean).join('\n'),
    codes: texte(body.codes, 300),
    permanente: ['oui', 'non'].includes(body.permanente) ? body.permanente : '',
    envoi: body.envoi === 'atelier' ? 'atelier' : 'postal',
    contact: {
      prenom: compte.prenom, nom: compte.nom, email: compte.email, tel: compte.tel,
      adresse: compte.adresse, cp: compte.cp, ville: compte.ville, pays: compte.pays || 'France',
    },
    retour: null,
    tarif: b ? REP.tarif(b, profilClient) : null,
    instructions: b ? b.envoi : '',
    etape: 'enregistree',
  };
  // Conditions accordées par l'atelier à un compte pro (fiche compte de la gestion) :
  // garage de confiance dispensé d'acompte, facturation groupée en fin de mois.
  const cp = (profilClient === 'pro' && compte.conditionsPro) || {};
  if (atelier) { r.creePar = atelier.par; if (atelier.dejaRecu) r.etape = 'recue'; }
  if (cp.sansAcompte) r.sansAcompte = true;
  if (cp.factureMensuelle) r.factureMensuelle = true;
  if (r.envoi === 'postal' && body.retour && typeof body.retour === 'object') {
    const rt = body.retour;
    r.retour = { nom: texte(rt.nom, 120), adresse: texte(rt.adresse, 160), cp: texte(rt.cp, 10), ville: texte(rt.ville, 80) };
    if (!r.retour.nom || !r.retour.adresse || !r.retour.cp || !r.retour.ville) return { status: 400, body: { error: 'Adresse de retour incomplète' } };
  }
  const ct = r.contact;
  if (!texte(v.marque, 60) || !texte(v.modele, 80)) return { status: 400, body: { error: 'Marque et modèle du véhicule requis' } };
  if (!r.ref && !atelier) return { status: 400, body: { error: 'Indiquez la référence lue sur l\'étiquette du boîtier' } };
  if (body.cgv !== true && !atelier) return { status: 400, body: { error: 'Merci d\'accepter les conditions de prise en charge' } };

  const dossier = numeroDossier();
  const ht = r.tarif ? r.tarif.ht : 0;
  const lead = {
    source: 'reparation',
    name: `${ct.prenom} ${ct.nom}`.trim() + (r.societe ? ` (${r.societe})` : ''),
    phone: ct.tel,
    email: ct.email,
    city: `${ct.cp} ${ct.ville}`,
    message: [r.symptomes, r.codes && 'Codes : ' + r.codes].filter(Boolean).join('\n'),
    vehicle: { brand: texte(v.marque, 60), model: texte(v.modele, 80), year: texte(v.annee, 10), engine: texte(v.moteur, 60), km: '', plate: atelier ? texte(v.immat, 20).toUpperCase() : '' },
    prestations: ['Réparation ' + r.boitierNom + (r.ref ? ' (réf. ' + r.ref + ')' : '')],
    status: atelier ? 'traite' : 'nouveau',
    dossier,
    reparation: r,
    etapes: ['enregistree'].concat(r.etape === 'recue' ? 'recue' : []).map((etape) => ({ etape, at: new Date().toISOString() })),
    devisDraft: {
      lignes: [{
        label: 'FORFAIT RÉPARATION BOITIER ÉLECTRONIQUE — ' + r.boitierNom,
        qte: 1, pu: ht, ref: '', remise: 0, remiseType: 'pct',
        desc: [!ht && 'À tarifer', r.tarif && r.tarif.aPartirDe && 'prix de départ, à confirmer', `Dossier ${dossier}`, r.ref && `réf. ${r.ref}`, profilClient === 'pro' && `tarif pro −${REP.CONFIG.REMISE_PRO} %`].filter(Boolean).join(' · '),
      }],
      total: ht, aTarifer: ht ? 0 : 1,
    },
    page: texte(body.page, 200),
    userAgent: texte(event.headers['user-agent'], 200),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  const ref = await admin.firestore().collection('leads').add(lead);

  // La demande est en base : la suite (PDF, e-mails) ne doit jamais la
  // transformer en erreur côté visiteur.
  let pdf = null;
  try { pdf = await fichePdf(r, dossier, lead.vehicle); } catch (e) { console.error('reparation : fiche PDF échouée —', e.message); }
  const pj = pdf ? [{ filename: `prise-en-charge-${dossier}.pdf`, content: pdf }] : undefined;

  let clientNotified = false;
  if (atelier) {
    if (atelier.prevenir) {
      try {
        clientNotified = await envoyerMail({ type: 'reparation-client', ref: dossier, to: ct.email, subject: `Votre demande de prise en charge ${dossier}`,
          html: mailClient(lead, { dejaRecu: atelier.dejaRecu, sansMotDePasse: !!compte.mdpAChoisir }), attachments: atelier.dejaRecu ? undefined : pj });
      } catch (e) { console.error('reparation : mail client échoué —', e.message); }
    }
    // Déjà annoncé « reçu » dans cet e-mail : le suivi par étape (_lib/suivi.js) ne le renverra pas.
    const maj = { clientNotified };
    if (clientNotified && atelier.dejaRecu) maj['reparation.notifs'] = { recue: 1 };
    try { await ref.update(maj); } catch (e) { console.warn('reparation : clientNotified non enregistré —', e.message); }
    return { status: 200, body: { ok: true, id: ref.id, dossier, clientNotified, pdf } };
  }
  try {
    // Un garage peut confier plusieurs boîtiers dans la journée
    if (await mailClientAutorise(admin.firestore(), ct.email, 'reparation-mail', 10)) {
      clientNotified = await envoyerMail({ type: 'reparation-client', ref: dossier, to: ct.email, subject: `Votre demande de prise en charge ${dossier}`, html: mailClient(lead), attachments: pj });
    }
  } catch (e) { console.error('reparation : mail client échoué —', e.message); }
  lead.clientNotified = clientNotified;
  try {
    await envoyerMail({ type: 'reparation-atelier', ref: dossier, to: NOTIF_TO_EMAIL, replyTo: ct.email, subject: `Réparation ${dossier} — ${r.boitierNom} — ${lead.name}`, html: mailAtelier(lead), attachments: pj });
  } catch (e) { console.error('reparation : notification atelier échouée —', e.message); }
  try { await ref.update({ clientNotified }); } catch (e) { console.warn('reparation : clientNotified non enregistré —', e.message); }

  return { status: 200, body: { ok: true, dossier, clientNotified, pdf } };
}

// ── Boutique : commande et session de paiement ──────────────────────────
async function stock() {
  return { status: 200, body: { ok: true, stock: await BQ.lireStock(admin.firestore()) } };
}

// Document `leads` d'une commande boutique (carte : en attente de paiement ; 30 j : confirmée).
function nouvelleCommande(s, body, event, { p, option, livraison, prix, ref, adresse, v, terme }) {
  const compte = s.c;
  const profilClient = compte.type === 'pro' ? 'pro' : 'part';
  const dossier = BQ.numeroDossier();
  const nomProduit = BTQ.nom(p);
  const r = {
    compteId: s.id, profil: profilClient,
    societe: compte.societe || '', siret: compte.siret || '', tva: compte.tva || '',
    boitier: 'boutique-' + p.slug,
    boitierNom: `${nomProduit} — ${BTQ.OPTIONS[option].nom}`,
    ref, vin: texte(v.vin, 17).toUpperCase(),
    ...(profilClient === 'part' && option === 'clonage' ? { debutImmediat: body.debutImmediat === true } : {}),
    envoi: livraison === 'retrait' ? 'atelier' : 'postal',
    contact: { prenom: compte.prenom, nom: compte.nom, email: compte.email, tel: compte.tel, adresse: compte.adresse, cp: compte.cp, ville: compte.ville, pays: compte.pays || 'France' },
    retour: adresse,
    tarif: null,
    etape: terme ? 'payee' : 'attente_paiement',
    // Livraison : transporteur, étiquette et n° de suivi à remplir par l'outil d'expédition choisi plus tard.
    boutique: { produit: p.slug, produitNom: nomProduit, option, livraison, prix, paiementMode: terme ? '30j' : 'carte', transporteur: '', etiquette: '', payeLe: null, factureId: null },
  };
  const ct = r.contact;
  const htClonage = prix.clonageHT;
  const lead = {
    source: 'boutique',
    name: `${ct.prenom} ${ct.nom}`.trim() + (r.societe ? ` (${r.societe})` : ''),
    phone: ct.tel, email: ct.email, city: `${ct.cp} ${ct.ville}`,
    message: `Commande boutique : ${r.boitierNom}${ref ? ` — réf. d'origine ${ref}` : ''}`,
    vehicle: { brand: texte(v.marque, 60), model: texte(v.modele, 80), year: texte(v.annee, 10), engine: texte(v.moteur, 60), km: '', plate: '' },
    prestations: [r.boitierNom],
    status: terme ? 'nouveau' : 'traite', // carte : repasse en « nouveau » au paiement
    dossier,
    reparation: r,
    etapes: [{ etape: terme ? 'payee' : 'attente_paiement', at: new Date().toISOString() }],
    // Devis brouillon du clonage (facturé avant le renvoi, ou au renvoi à 30 jours) : « → Créer le devis » dans la gestion.
    devisDraft: option === 'clonage' ? {
      lignes: [{ label: `CLONAGE CALCULATEUR — ${p.marque} ${p.famille}`, qte: 1, pu: htClonage, ref: '', remise: 0, remiseType: 'pct', desc: [`Commande ${dossier}`, ref && `réf. d'origine ${ref}`, prix.pro && BTQ.CONFIG.REMISE_PRO_CLONAGE && `tarif pro −${BTQ.CONFIG.REMISE_PRO_CLONAGE} %`, terme && `paiement à ${BTQ.CONFIG.ECHEANCE_JOURS} jours`].filter(Boolean).join(' · ') }],
      total: htClonage, aTarifer: 0,
    } : null,
    page: texte(body.page, 200),
    userAgent: texte(event.headers['user-agent'], 200),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  return lead;
}

// Commande pro à 30 jours : pas de Stripe. Stock réservé et commande confirmée
// dans une transaction, puis facture émise (échéance J+30) et e-mails.
async function commandeA30j(s, body, event, ctx) {
  const db = admin.firestore();
  const lead = nouvelleCommande(s, body, event, { ...ctx, terme: true });
  const leadRef = db.collection('leads').doc();
  const stockRef = db.collection('config').doc('boutique');
  const slug = ctx.p.slug;
  const ok = await db.runTransaction(async (tx) => {
    const st = await tx.get(stockRef);
    const stock = (st.exists && st.data().stock) || {};
    const q = Number(stock[slug]);
    if (Number.isFinite(q) && stock[slug] != null && q <= 0) return false;
    if (Number.isFinite(q) && stock[slug] != null) tx.set(stockRef, { stock: { [slug]: q - 1 } }, { merge: true });
    tx.set(leadRef, lead);
    return true;
  });
  if (!ok) return { status: 409, body: { error: 'Ce calculateur vient d\'être épuisé. Appelez-nous au 06 67 92 46 30 : nous en recevons régulièrement.' } };

  let facture = null;
  try {
    facture = await BQ.creerFacture(db, leadRef.id, lead, null);
    await leadRef.update({ 'reparation.boutique.factureId': facture.id });
  } catch (e) { console.error('boutique : facture 30 j non créée —', e.message); }
  await mailsCommande30j(lead, facture).catch((e) => console.warn('boutique : e-mails 30 j —', e.message));
  return { status: 200, body: { ok: true, dossier: lead.dossier, url: `${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier)}&commande=ok` } };
}

async function mailsCommande30j(lead, facture) {
  const r = lead.reparation, b = r.boutique, ct = r.contact || {};
  const clonage = b.option === 'clonage';
  const adr = adresseEnvoi();
  const ech = facture ? facture.ech.split('-').reverse().join('/') : '';
  const style = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55';
  const suite = clonage
    ? '<p><strong>Prochaine étape : envoyez-nous le calculateur d\'origine</strong>, sans l\'ouvrir, dans un sachet antistatique et un carton calé, en envoi suivi'
      + (adr.length ? ', à l\'adresse :</p><p style="padding:10px 14px;background:#f4f5f7;border-radius:6px">' + adr.map(escape).join('<br>') + '</p>' : '. Nous vous envoyons l\'adresse par retour.</p>')
      + `<p>Notez le n° <strong>${escape(lead.dossier)}</strong> sur le colis. Le clonage (${escape(eur(b.prix.plusTard))} TTC) sera facturé au renvoi, lui aussi à ${BTQ.CONFIG.ECHEANCE_JOURS} jours.</p>`
    : `<p>Nous vérifions la compatibilité avec vos références puis ${b.livraison === 'retrait' ? 'vous appelons pour fixer le retrait à l\'atelier' : 'expédions le calculateur en envoi suivi'}.</p>`;
  const db = admin.firestore();
  const pj = await FACT.piece(db, facture);
  const html = `<div style="${style}"><p>Bonjour ${escape(ct.prenom || '')},</p>`
    + `<p>Votre commande <strong>${escape(lead.dossier)}</strong> est confirmée : ${escape(r.boitierNom)}, au tarif pro.</p>`
    + (facture ? `<p>Facture <strong>${escape(facture.num)}</strong> de <strong>${escape(eur(facture.ttc))} TTC</strong>${pj ? ' (jointe à cet e-mail)' : ''}, payable à ${BTQ.CONFIG.ECHEANCE_JOURS} jours, <strong>avant le ${escape(ech)}</strong>, par virement ou par carte depuis votre espace client.</p>` : `<p>Votre facture, payable à ${BTQ.CONFIG.ECHEANCE_JOURS} jours, sera disponible dans votre espace client.</p>`)
    + suite
    + `<p><a href="${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier)}" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Suivre ma commande</a></p>`
    + '<p style="color:#666;font-size:13px">Une question ? Répondez à cet e-mail ou appelez le 06 67 92 46 30.</p></div>';
  const parti = await envoyerMail({ type: 'commande-30j-client', ref: lead.dossier, to: ct.email, subject: `Commande ${lead.dossier} confirmée (paiement à ${BTQ.CONFIG.ECHEANCE_JOURS} jours)`, html, attachments: pj }).catch((e) => { console.warn('boutique : mail client 30 j —', e.message); return false; });
  if (parti && pj) await FACT.noterEnvoi(db, facture, ct.email);
  const v = lead.vehicle || {};
  const atelier = `<div style="${style}"><p>🏢 Nouvelle commande pro <strong>à ${BTQ.CONFIG.ECHEANCE_JOURS} jours</strong> : <strong>${escape(lead.dossier)}</strong></p>`
    + tableau([['Article', r.boitierNom], ['Société', `${r.societe} (SIRET ${r.siret})`],
      ['Facture', facture ? `${facture.num} — ${eur(facture.ttc)} TTC, échéance ${ech}${parti && pj ? ', envoyée au client' : ' — ⚠️ non envoyée au client : envoyez-la depuis la gestion'}` : '⚠️ facture à créer'],
      ['Clonage', clonage ? eur(b.prix.plusTard) + ' TTC à facturer au renvoi' : ''],
      ['Livraison', b.livraison === 'retrait' ? 'Retrait atelier' : 'Envoi suivi' + (r.retour ? ` à ${r.retour.nom}, ${r.retour.adresse}, ${r.retour.cp} ${r.retour.ville}` : ` à ${ct.adresse || ''}, ${ct.cp || ''} ${ct.ville || ''}`)],
      ['Client', `${lead.name} · ${ct.tel || ''} · ${ct.email || ''}`], ['Véhicule', [v.brand, v.model, v.year, v.engine].filter(Boolean).join(' ')],
      ['VIN', r.vin], ['Réf. d\'origine', r.ref]].filter((l) => l[1]))
    + '<p>Rien n\'a été encaissé : le stock est réservé. À suivre dans la gestion, onglet Boutique.</p></div>';
  await envoyerMail({ type: 'commande-30j-atelier', ref: lead.dossier, to: NOTIF_TO_EMAIL, replyTo: ct.email, subject: `🏢 Commande pro 30 j ${lead.dossier} — ${r.boitierNom}`, html: atelier });
}

// Conditions du compte pro connecté : remise, paiement à 30 jours (activé dans la gestion), encours.
async function conditionsPro(s) {
  if (s.c.type !== 'pro') return { status: 200, body: { ok: true, pro: false } };
  const db = admin.firestore();
  const reglage = (await BQ.lireComptes30j(db))[s.id];
  const out = { ok: true, pro: true, remise: BTQ.CONFIG.REMISE_PRO, remiseClonage: BTQ.CONFIG.REMISE_PRO_CLONAGE, paiement30j: !!reglage, echeanceJours: BTQ.CONFIG.ECHEANCE_JOURS };
  if (reglage) {
    out.plafondHT = BQ.plafondDe(reglage);
    out.encoursHT = await BQ.encoursHT(db, s.id);
    out.disponibleHT = Math.max(0, BQ.round2(out.plafondHT - out.encoursHT));
  }
  return { status: 200, body: out };
}

async function commande(s, body, event) {
  const v = body.vehicule || {};
  const compte = s.c;
  const p = BTQ.trouver(texte(body.produit, 80));
  const option = ['vierge', 'etat', 'clonage'].indexOf(body.option) >= 0 ? body.option : '';
  const livraison = body.livraison === 'retrait' ? 'retrait' : 'envoi';
  if (!p || !option) return { status: 400, body: { error: 'Calculateur ou option inconnus' } };
  if (!texte(v.marque, 60) || !texte(v.modele, 80)) return { status: 400, body: { error: 'Marque et modèle du véhicule requis' } };
  const ref = texte(body.ref, 120);
  if (option === 'clonage' && !ref) return { status: 400, body: { error: 'Indiquez les références de votre calculateur d\'origine' } };
  if (body.cgv !== true) return { status: 400, body: { error: 'Merci d\'accepter les conditions de vente' } };
  let adresse = null;
  if (livraison === 'envoi' && body.adresse && typeof body.adresse === 'object') {
    const a = body.adresse;
    adresse = { nom: texte(a.nom, 120), adresse: texte(a.adresse, 160), cp: texte(a.cp, 10), ville: texte(a.ville, 80) };
    if (!adresse.nom || !adresse.adresse || !adresse.cp || !adresse.ville) return { status: 400, body: { error: 'Adresse de livraison incomplète' } };
  }
  const db = admin.firestore();
  const st = await BQ.lireStock(db);
  if (st[p.slug] === 0) return { status: 409, body: { error: 'Ce calculateur vient d\'être épuisé. Appelez-nous au 06 67 92 46 30 : nous en recevons régulièrement.' } };
  const profilClient = compte.type === 'pro' ? 'pro' : 'part';
  // Montants recalculés ici depuis le catalogue (tarif pro selon le compte), jamais repris du navigateur.
  const prix = BTQ.prix(p, option, livraison, profilClient);

  // Paiement à 30 jours : seulement pour un compte pro activé dans la gestion, sous son plafond d'encours.
  const terme = body.paiement === '30j';
  if (terme) {
    const reglage = profilClient === 'pro' ? (await BQ.lireComptes30j(db))[s.id] : null;
    if (!reglage) return { status: 403, body: { error: 'Le paiement à 30 jours n\'est pas ouvert sur votre compte. Payez par carte, ou appelez-nous au 06 67 92 46 30 pour en faire la demande.' } };
    const plafond = BQ.plafondDe(reglage);
    const encours = await BQ.encoursHT(db, s.id);
    const ajout = BQ.round2(prix.calculateurHT + BTQ.ht(prix.livraison));
    if (encours + ajout > plafond + 0.005) {
      return { status: 409, body: { error: `Cette commande dépasserait votre plafond de paiement à 30 jours (${eur(plafond)} HT, dont ${eur(encours)} HT déjà en cours). Réglez une facture en attente ou payez cette commande par carte.` } };
    }
    return commandeA30j(s, body, event, { p, option, livraison, prix, ref, adresse, v });
  }
  if (!PAY.actif()) return { status: 503, body: { error: 'Le paiement en ligne est momentanément indisponible. Appelez-nous au 06 67 92 46 30 pour commander.' } };

  const lead = nouvelleCommande(s, body, event, { p, option, livraison, prix, ref, adresse, v, terme: false });
  const dossier = lead.dossier, nomProduit = lead.reparation.boutique.produitNom, ct = lead.reparation.contact;
  const leadRef = await db.collection('leads').add(lead);

  const lignes = [{ quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(prix.calculateur * 100), product_data: {
    name: `${nomProduit} d'occasion`, description: BTQ.OPTIONS[option].nom + (option === 'clonage' ? ` (clonage ${eur(prix.plusTard)} TTC payé avant le renvoi)` : ''),
  } } }];
  if (prix.livraison > 0) lignes.push({ quantity: 1, price_data: { currency: 'eur', unit_amount: Math.round(prix.livraison * 100), product_data: { name: 'Envoi suivi' } } });
  const meta = { commande: leadRef.id, dossier };
  let session;
  try {
    session = await BQ.stripe('checkout/sessions', {
      mode: 'payment', locale: 'fr',
      client_reference_id: 'btq:' + leadRef.id,
      customer_email: emailValide(ct.email || '') ? ct.email : '',
      line_items: Object.assign({}, lignes),
      metadata: meta,
      payment_intent_data: { description: `AREPROG — commande ${dossier}`, metadata: meta },
      success_url: `${SITE}/reparation/compte?dossier=${encodeURIComponent(dossier)}&commande=ok`,
      cancel_url: `${SITE}/boutique/commande?p=${encodeURIComponent(p.slug)}&o=${option}&paiement=abandon`,
    });
  } catch (e) {
    console.error('boutique : session Stripe —', e.message);
    await leadRef.update({ 'reparation.etape': 'annulee', etapes: admin.firestore.FieldValue.arrayUnion({ etape: 'annulee', at: new Date().toISOString() }) }).catch(() => {});
    return { status: 502, body: { error: 'Le paiement n\'a pas pu être préparé. Réessayez ou appelez-nous au 06 67 92 46 30.' } };
  }
  await leadRef.update({ 'reparation.boutique.stripeSession': session.id });
  return { status: 200, body: { ok: true, dossier, url: session.url } };
}

// ── Retours / garantie d'une commande de la boutique ────────────────────
async function trouverCommande(s, numero) {
  const dossier = String(numero || '').trim().toUpperCase();
  if (!/^BTQ-\d{6}-[0-9A-F]{4}$/.test(dossier)) return null;
  const snap = await admin.firestore().collection('leads').where('dossier', '==', dossier).limit(1).get();
  const x = snap.empty ? null : snap.docs[0];
  const doc = x && x.data();
  return doc && doc.source === 'boutique' && doc.reparation && doc.reparation.compteId === s.id ? { ref: x.ref, doc } : null;
}

async function retour(s, body) {
  const c = await trouverCommande(s, body.dossier);
  if (!c) return { status: 404, body: { error: 'Commande introuvable' } };
  const possible = MB.savPossible(c.doc);
  if (!possible.ok) return { status: 409, body: { error: possible.raison } };
  const motif = texte(body.motif, 20);
  if (possible.motifs.indexOf(motif) < 0) return { status: 400, body: { error: 'Choisissez un motif de retour' } };
  const message = texte(body.message, 1500);
  if (message.length < 10 && motif !== 'retractation') return { status: 400, body: { error: 'Décrivez le problème en quelques mots (au moins 10 caractères)' } };
  // Rétractation : même déclaration que sur /retractation (accusé de réception daté, retour ouvert).
  if (motif === 'retractation') {
    const r = c.doc.reparation, ct = r.contact || {};
    const res = await RT.declarer(admin.firestore(), { nom: `${ct.prenom || ''} ${ct.nom || ''}`.trim() || c.doc.name, email: String(s.c.email || ct.email || '').toLowerCase(), contrat: c.doc.dossier }, { message, cible: { ref: c.ref, id: c.ref.id, lead: c.doc } });
    return { status: 200, body: { ok: true, accuse: res.accuse, sav: savPublic(res.sav) } };
  }
  const at = new Date().toISOString();
  const sav = { statut: 'demandee', motif, message, demandeLe: at, note: '', colis: null, historique: [{ statut: 'demandee', at, par: 'client', note: '' }] };
  const maj = { 'reparation.sav': sav, status: 'nouveau' };
  // Une demande précédente (refusée ou close) est gardée dans l'historique.
  if (c.doc.reparation.sav) maj['reparation.savPrecedents'] = admin.firestore.FieldValue.arrayUnion(c.doc.reparation.sav);
  await c.ref.update(maj);
  try { await MB.mailSav({ ...c.doc, reparation: { ...c.doc.reparation, sav } }, 'demandee'); }
  catch (e) { console.warn('reparation : mail retour —', e.message); }
  return { status: 200, body: { ok: true, sav: savPublic(sav) } };
}

async function etiquetteRetour(s, body) {
  const c = await trouverCommande(s, body.dossier);
  const colis = c && c.doc.reparation.sav && c.doc.reparation.sav.colis;
  if (!colis || !colis.parcelId) return { status: 404, body: { error: 'Pas d\'étiquette de retour sur cette commande' } };
  const pdf = await SC.telechargerEtiquette(colis.parcelId);
  if (!pdf) return { status: 502, body: { error: 'Étiquette momentanément indisponible : réessayez dans un instant ou utilisez celle reçue par e-mail.' } };
  return { status: 200, body: { ok: true, dossier: c.doc.dossier, pdf } };
}

// Ce que l'espace client montre d'un retour.
function savPublic(sav) {
  if (!sav) return null;
  const c = sav.colis || {};
  return {
    statut: sav.statut, cle: sav.motif, titre: MB.SAV_STATUTS[sav.statut] || sav.statut, motif: MB.SAV_MOTIFS[sav.motif] || sav.motif,
    demandeLe: sav.demandeLe || null, note: sav.note || '',
    etiquette: !!c.parcelId, suivi: sav.suivi || c.suivi || '', suiviUrl: /^https:\/\//.test(c.suiviUrl || '') ? c.suiviUrl : '', etatColis: c.statut || '',
  };
}


exports.ETAPES = ETAPES;
// Réutilisés par la fonction `comptes-clients` (fiche compte de la gestion).
exports._admin = { demande, oubli, inviter, lireCoordonnees, erreurCoordonnees, emailValide };

function mailAvisAtelier(lead, avis) {
  return envoyerMail({
    type: 'avis-atelier', ref: lead.dossier,
    to: NOTIF_TO_EMAIL,
    subject: `Nouvel avis ${'★'.repeat(avis.note)}${'☆'.repeat(5 - avis.note)} — ${lead.dossier} — ${avis.auteur}`,
    html: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px">'
      + tableau([['Dossier', lead.dossier], ['Boîtier', avis.boitierNom], ['Client', lead.name], ['Note', avis.note + ' / 5'], ['Avis', avis.texte || '(sans commentaire)']])
      + `<p>À publier ou refuser dans la gestion : Réparations → ⭐ Avis.<br><a href="${SITE}/gestion">${SITE}/gestion</a></p></div>`,
  });
}

// Débit par famille d'actions (par IP, fenêtre de 10 min).
const LIMITES = {
  connexion: ['reparation-auth', 10], inscription: ['reparation-auth', 10], oubli: ['reparation-auth', 10], reinit: ['reparation-auth', 10],
  demande: ['reparation', 8], commande: ['reparation', 8], conditionsPro: ['reparation-lecture', 60], stock: ['reparation-lecture', 60], moi: ['reparation-lecture', 60], profil: ['reparation-lecture', 60], fiche: ['reparation-lecture', 60], etiquette: ['reparation-lecture', 60], retour: ['reparation', 8], etiquetteRetour: ['reparation-lecture', 60],
  facture: ['reparation-lecture', 60],
  complement: ['reparation', 8],
  'avis-lien': ['reparation-lecture', 60], avis: ['reparation', 8],
  retractation: ['retractation', 8],
};

exports.handler = async (event) => {
  const origin = event.headers.origin || event.headers.Origin || '';
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store',
  };
  const out = (status, body) => ({ statusCode: status, headers, body: JSON.stringify(body) });

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };

  // Avis publiés : GET public et cacheable (lu par les fiches boîtiers, y compris
  // au rendu par les moteurs de recherche).
  const qs = event.queryStringParameters || {};
  if (event.httpMethod === 'GET' && qs.avis) {
    const slug = String(qs.avis).slice(0, 80);
    if (slug !== 'tous' && !REP.BOITIERS.some((b) => b.slug === slug)) return out(404, { error: 'Boîtier inconnu' });
    try {
      initFirebase();
      const res = await AV.publics(admin.firestore(), slug);
      return { statusCode: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=300' }, body: JSON.stringify(res) };
    } catch (e) {
      console.error('reparation : avis publics —', e.message);
      return out(500, { error: 'Avis indisponibles' });
    }
  }
  if (event.httpMethod !== 'POST') return out(405, { error: 'Method Not Allowed' });
  if (origin && !ALLOWED_ORIGINS.includes(origin) && !/^https:\/\/deploy-preview-\d+--areprog\.netlify\.app$/.test(origin)) return out(403, { error: 'Origine non autorisée' });

  let body = {};
  try { body = JSON.parse(event.body || '{}'); } catch (e) { return out(400, { error: 'JSON invalide' }); }
  if (body.website) return out(200, { ok: true }); // champ leurre
  const limite = LIMITES[body.action];
  if (!limite) return out(400, { error: 'Action inconnue' });

  try { initFirebase(); C.cle(); } catch (e) {
    console.error('reparation : configuration —', e.message);
    return out(500, { error: 'Configuration serveur invalide.' });
  }

  const db = admin.firestore();
  const rl = await checkRateLimit(db, event, limite[0], { max: limite[1], windowMs: 10 * 60 * 1000 });
  if (rl.limited) return out(429, { error: 'Trop de demandes depuis cette connexion. Merci de réessayer dans quelques minutes.' });

  try {
    let res;
    const a = body.action;
    if (a === 'inscription') res = await inscription(body, event);
    else if (a === 'connexion') res = await connexion(body);
    else if (a === 'oubli') res = await oubli(body);
    else if (a === 'reinit') res = await reinit(body);
    else if (a === 'stock') res = await stock();
    else if (a === 'avis-lien') res = await AV.infos(db, body);
    else if (a === 'avis') res = await AV.deposer(db, body, mailAvisAtelier);
    else if (a === 'retractation') res = await RT.deposer(db, body);
    else {
      const s = await session(event);
      if (s) await noterVisite(s);
      if (!s) res = NON_CONNECTE;
      else if (a === 'moi') res = await moi(s);
      else if (a === 'profil') res = await profil(s, body);
      else if (a === 'fiche') res = await fiche(s, body);
      else if (a === 'etiquette') res = await etiquette(s, body);
      else if (a === 'facture') res = await facture(s, body);
      else if (a === 'complement') res = await complement(s, body);
      else if (a === 'commande') res = await commande(s, body, event);
      else if (a === 'conditionsPro') res = await conditionsPro(s);
      else if (a === 'retour') res = await retour(s, body);
      else if (a === 'etiquetteRetour') res = await etiquetteRetour(s, body);
      else res = await demande(s, body, event);
    }
    return out(res.status, res.body);
  } catch (e) {
    console.error('reparation : erreur —', e.message);
    return out(500, { error: 'L\'opération a échoué. Réessayez ou appelez-nous au 06 67 92 46 30.' });
  }
};
