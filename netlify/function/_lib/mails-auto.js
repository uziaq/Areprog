// Mails automatiques — catalogue, interrupteurs et journal.
//
// Chaque e-mail parti sans action manuelle (notifications atelier, accusés de
// réception client, rappels…) passe par envoyer(type, msg) :
//   1. si le type est désactivé dans Firestore `config/mailsAuto`
//      ({ off: { <type>: true } }), rien ne part et l'événement est journalisé
//      « désactivé » ;
//   2. sinon envoi Resend (tag `auto=<type>`), archive dans `emailsEnvoyes`
//      (historique « Envoyés ») ;
//   3. dans tous les cas une ligne dans la collection `mailsAuto` (serveur
//      seulement), lue par l'onglet « Mails auto » de la gestion via la
//      fonction emails-envoyes (?auto=1).
// Une erreur Resend est journalisée puis relancée : les appelants gardent leur
// propre try/catch (un mail raté ne doit jamais faire perdre une demande).
//
// Ajouter un mail automatique : une entrée dans TYPES, puis envoyer(id, …)
// à l'endroit où il part (ou `auto: id` dans le corps de send-email pour un
// envoi déclenché par le navigateur de la gestion).

const admin = require('firebase-admin');
const push = require('./push');

const DEFAULT_FROM = 'AREPROG <contact@areprog.fr>';
const JOURNAL = 'mailsAuto';
const MAX_HTML_STORE = 900 * 1024;

// dest : 'atelier' (vous) ou 'client'. essentiel : le désactiver casse un
// parcours client (la gestion demande confirmation).
const TYPES = [
  { id: 'rdv-rappel', groupe: 'Agenda', titre: 'Rappel de RDV', dest: 'atelier',
    quand: 'Avant chaque RDV de l\'agenda, aux délais choisis sur le RDV (15 min à 1 semaine).',
    source: 'Toutes les 5 min (serveur) et dans la gestion ouverte' },
  { id: 'rdv-demande-atelier', groupe: 'Agenda', titre: 'Nouvelle demande de RDV en ligne', dest: 'atelier',
    quand: 'Un visiteur réserve un créneau sur /rdv.', source: 'Page RDV' },
  { id: 'rdv-demande-client', groupe: 'Agenda', titre: 'Accusé de réception de la demande de RDV', dest: 'client',
    quand: 'Même moment : récapitulatif envoyé au client (3 max. par adresse et par 24 h).', source: 'Page RDV' },
  { id: 'lead-atelier', groupe: 'Demandes web', titre: 'Nouvelle demande (contact, simulateur, déblocage)', dest: 'atelier',
    quand: 'Un formulaire du site est envoyé ; contient le devis brouillon.', source: 'Contact, simulateur, déblocage' },
  { id: 'deblocage-client', groupe: 'Demandes web', titre: 'Prise en charge du déblocage calculateur', dest: 'client',
    quand: 'Demande de déblocage : n° de dossier et instructions d\'envoi du calculateur.', source: 'Page déblocage calculateur' },
  { id: 'compte-bienvenue', groupe: 'Espace client', titre: 'Bienvenue — espace client ouvert', dest: 'client',
    quand: 'Création d\'un compte client (particulier ou pro).', source: 'Espace client' },
  { id: 'compte-pro-atelier', groupe: 'Espace client', titre: 'Nouveau compte pro', dest: 'atelier',
    quand: 'Un professionnel ouvre un compte (SIRET vérifié).', source: 'Espace client' },
  { id: 'compte-invitation', groupe: 'Espace client', titre: 'Invitation — compte ouvert par l\'atelier', dest: 'client', essentiel: true,
    quand: 'Compte créé depuis la gestion (Réparations › Comptes clients) : lien pour choisir son mot de passe. Désactivé, le client n\'est pas prévenu.', source: 'Gestion' },
  { id: 'compte-reinit', groupe: 'Espace client', titre: 'Lien de nouveau mot de passe', dest: 'client', essentiel: true,
    quand: 'Le client clique « mot de passe oublié ». Désactivé, il ne peut plus récupérer son compte.', source: 'Espace client' },
  { id: 'reparation-client', groupe: 'Réparation', titre: 'Demande de prise en charge (fiche PDF)', dest: 'client',
    quand: 'Un client confie un boîtier, ou l\'atelier crée la demande pour lui : n° de dossier, fiche de prise en charge jointe.', source: 'Confier un boîtier, gestion' },
  { id: 'reparation-atelier', groupe: 'Réparation', titre: 'Nouvelle réparation', dest: 'atelier',
    quand: 'Même moment : détails du dossier et fiche PDF.', source: 'Confier un boîtier' },
  { id: 'acompte-client', groupe: 'Réparation', titre: 'Acompte reçu + étiquette d\'envoi', dest: 'client', essentiel: true,
    quand: 'Paiement de l\'acompte : étiquette prépayée et fiche jointes. Désactivé, le client ne reçoit pas son étiquette par mail (elle reste dans son espace).', source: 'Paiement Stripe' },
  { id: 'acompte-atelier', groupe: 'Réparation', titre: 'Acompte payé', dest: 'atelier',
    quand: 'Paiement de l\'acompte ; signale une étiquette non créée.', source: 'Paiement Stripe' },
  { id: 'reparation-etape-client', groupe: 'Réparation', titre: 'Suivi du dossier (à chaque étape)', dest: 'client', essentiel: true,
    quand: 'Le dossier change d\'étape (pièce reçue, diagnostic, devis complémentaire à accepter, prête, expédiée…). Désactivé, le client ne voit plus le devis complémentaire ni le solde à régler que dans son espace.', source: 'Gestion, Sendcloud, paiement' },
  { id: 'complement-atelier', groupe: 'Réparation', titre: 'Réponse au devis complémentaire', dest: 'atelier',
    quand: 'Le client accepte ou refuse en ligne le devis complémentaire.', source: 'Espace client' },
  { id: 'avis-demande-client', groupe: 'Réparation', titre: 'Demande d\'avis client', dest: 'client',
    quand: '15 jours après « Expédiée » (une seule fois, sans relance) : lien personnel pour laisser un avis.', source: 'Tous les jours à 10 h' },
  { id: 'avis-atelier', groupe: 'Réparation', titre: 'Nouvel avis client à modérer', dest: 'atelier',
    quand: 'Un client dépose un avis : à publier ou refuser dans Réparations › ⭐ Avis clients.', source: 'Page avis' },
  { id: 'commande-client', groupe: 'Boutique', titre: 'Commande confirmée', dest: 'client',
    quand: 'Commande boutique payée : facture PDF jointe, suite des opérations, lien de suivi.', source: 'Paiement Stripe' },
  { id: 'commande-atelier', groupe: 'Boutique', titre: 'Nouvelle commande payée', dest: 'atelier',
    quand: 'Commande boutique payée : article, livraison, client.', source: 'Paiement Stripe' },
  { id: 'commande-recue', groupe: 'Boutique', titre: 'Calculateur d\'origine reçu (clonage)', dest: 'client',
    quand: 'Commande avec clonage passée à l\'étape « Original reçu » dans la gestion.', source: 'Gestion, connecteur Claude' },
  { id: 'commande-retrait', groupe: 'Boutique', titre: 'Prêt à retirer à l\'atelier', dest: 'client',
    quand: 'Commande à retirer passée à « En préparation ».', source: 'Gestion, connecteur Claude' },
  { id: 'commande-prete', groupe: 'Boutique', titre: 'Clone prêt : clonage à régler', dest: 'client', essentiel: true,
    quand: 'Commande avec clonage passée à « Clone prêt » : facture du clonage jointe et bouton de paiement. Désactivé, le client ne sait pas qu\'il doit payer pour le renvoi.', source: 'Gestion, connecteur Claude' },
  { id: 'commande-reglement', groupe: 'Boutique', titre: 'Règlement reçu (clonage, facture à 30 jours)', dest: 'client',
    quand: 'La facture du clonage, ou d\'une commande pro à 30 jours, est payée en ligne : facture acquittée jointe.', source: 'Paiement Stripe' },
  { id: 'commande-expediee', groupe: 'Boutique', titre: 'Commande expédiée (n° de suivi)', dest: 'client',
    quand: 'Commande passée à « Expédiée » : transporteur, n° et lien de suivi Sendcloud.', source: 'Gestion, connecteur Claude' },
  { id: 'retour-client', groupe: 'Boutique', titre: 'Retour / garantie : suivi de la demande', dest: 'client',
    quand: 'Demande de retour reçue, acceptée sans étiquette, refusée, calculateur reçu, retour clos.', source: 'Espace client, gestion' },
  { id: 'retour-etiquette', groupe: 'Boutique', titre: 'Retour accepté : étiquette prépayée', dest: 'client', essentiel: true,
    quand: 'Retour accepté avec étiquette Sendcloud (PDF joint). Désactivé, le client doit la télécharger dans son espace.', source: 'Gestion' },
  { id: 'retour-atelier', groupe: 'Boutique', titre: 'Nouvelle demande de retour', dest: 'atelier',
    quand: 'Un client demande un retour ou la garantie depuis son espace.', source: 'Espace client' },
  { id: 'commande-30j-client', groupe: 'Boutique', titre: 'Commande pro à 30 jours confirmée', dest: 'client',
    quand: 'Un garage autorisé commande sur facture : facture PDF jointe, échéance, suite des opérations.', source: 'Boutique (compte pro)' },
  { id: 'commande-30j-atelier', groupe: 'Boutique', titre: 'Nouvelle commande pro à 30 jours', dest: 'atelier',
    quand: 'Même moment : article, société, facture et échéance (rien n\'est encaissé).', source: 'Boutique (compte pro)' },
  { id: 'retractation-client', groupe: 'Rétractation', titre: 'Accusé de réception de la rétractation', dest: 'client', essentiel: true,
    quand: 'Un client renonce à son contrat en ligne : copie datée de sa déclaration. Obligatoire (art. L.221-21 C. conso) : ne pas désactiver.', source: 'Page rétractation, espace client' },
  { id: 'retractation-atelier', groupe: 'Rétractation', titre: 'Rétractation reçue', dest: 'atelier',
    quand: 'Même moment : contrat concerné, étape du dossier et date limite de remboursement.', source: 'Page rétractation, espace client' },
  { id: 'paiement-atelier', groupe: 'Paiements', titre: 'Paiement en ligne reçu', dest: 'atelier',
    quand: 'Une facture est réglée par carte (lien Payer).', source: 'Paiement Stripe' },
  { id: 'impaye-alerte', groupe: 'Paiements', titre: 'Alerte facture impayée', dest: 'atelier',
    quand: 'Facture non payée depuis 7, 14 ou 30 jours (une fois par jour).', source: 'À l\'ouverture de la gestion' },
];
const IDS = new Set(TYPES.map((t) => t.id));

// Notification push envoyée en plus de chaque mail « atelier » (cf. _lib/push.js),
// même si le mail lui-même est désactivé : titre + écran de la gestion ouvert
// au toucher (onglet, et vue de cet onglet s'il en a plusieurs). Le corps de la notification est l'objet du mail.
const PUSH = {
  'rdv-rappel': { titre: '⏰ Rappel de RDV', onglet: 'agenda' },
  'rdv-demande-atelier': { titre: '📅 Nouvelle demande de RDV', onglet: 'agenda' },
  'lead-atelier': { titre: '📩 Nouvelle demande', onglet: 'demandes' },
  'compte-pro-atelier': { titre: '🏢 Nouveau compte pro', onglet: 'reparations', vue: 'comptes' },
  'reparation-atelier': { titre: '🔧 Nouvelle réparation', onglet: 'reparations' },
  'acompte-atelier': { titre: '💶 Acompte payé', onglet: 'reparations' },
  'complement-atelier': { titre: '🧾 Réponse au devis complémentaire', onglet: 'reparations' },
  'avis-atelier': { titre: '⭐ Nouvel avis client', onglet: 'reparations', vue: 'avis' },
  'commande-atelier': { titre: '🛒 Nouvelle commande', onglet: 'boutique' },
  'retractation-atelier': { titre: '↩️ Rétractation reçue', onglet: 'demandes' },
  'paiement-atelier': { titre: '💳 Paiement reçu', onglet: 'liste', vue: 'encaissements' },
  'impaye-alerte': { titre: '⚠️ Facture impayée', onglet: 'liste', vue: 'impayes' },
};

async function pousser(type, msg) {
  const p = PUSH[type];
  if (!p) return;
  await push.notifier(type, {
    title: p.titre,
    body: msg.pushBody || msg.subject || '',
    url: '/gestion?onglet=' + p.onglet + (p.vue ? '&vue=' + p.vue : ''),
  });
}

let cache = { t: 0, off: {} };
const CACHE_MS = 20 * 1000;

function db() { return admin.firestore(); }

async function lireConfig(force) {
  if (!force && Date.now() - cache.t < CACHE_MS) return cache.off;
  try {
    const s = await db().collection('config').doc('mailsAuto').get();
    const off = (s.exists && s.data() && s.data().off) || {};
    cache = { t: Date.now(), off };
  } catch (e) {
    console.warn('mails-auto : config illisible, tout reste actif —', e.message);
  }
  return cache.off;
}

async function estActif(type) {
  const off = await lireConfig();
  return !off[type];
}

async function journaliser(entree) {
  try {
    await db().collection(JOURNAL).add({ ...entree, at: new Date().toISOString(), ts: admin.firestore.FieldValue.serverTimestamp() });
  } catch (e) {
    console.warn('mails-auto : journal —', e.message);
  }
}

// msg : { to, subject, html, replyTo?, attachments?, ref? }
// → { envoye: true, id } | { envoye: false, desactive: true } | { envoye: false } (pas de clé / destinataire)
async function envoyer(type, msg) {
  if (!IDS.has(type)) console.warn('mails-auto : type inconnu', type);
  const to = Array.isArray(msg.to) ? msg.to : [msg.to];
  const base = { type, to, subject: String(msg.subject || '').slice(0, 300), ref: msg.ref || '' };
  if (!to[0]) return { envoye: false };
  await pousser(type, msg);
  if (!(await estActif(type))) {
    await journaliser({ ...base, statut: 'desactive' });
    return { envoye: false, desactive: true };
  }
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    await journaliser({ ...base, statut: 'echec', erreur: 'RESEND_API_KEY absente' });
    console.warn('mails-auto : RESEND_API_KEY absente, e-mail ignoré');
    return { envoye: false };
  }
  const payload = {
    from: process.env.RESEND_FROM || DEFAULT_FROM, to, subject: msg.subject, html: msg.html,
    tags: [{ name: 'auto', value: type.replace(/[^A-Za-z0-9_-]/g, '_') }],
  };
  if (msg.replyTo) payload.reply_to = msg.replyTo;
  if (msg.attachments && msg.attachments.length) payload.attachments = msg.attachments;
  let res;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify(payload),
    });
  } catch (e) {
    await journaliser({ ...base, statut: 'echec', erreur: String(e.message || e).slice(0, 300) });
    throw e;
  }
  if (!res.ok) {
    const txt = (await res.text().catch(() => '')).slice(0, 200);
    await journaliser({ ...base, statut: 'echec', erreur: 'Resend ' + res.status + ' ' + txt });
    throw new Error('Resend ' + res.status + ' : ' + txt);
  }
  const sent = await res.json().catch(() => ({}));
  const id = sent && sent.id ? String(sent.id) : '';
  await journaliser({ ...base, statut: 'envoye', resendId: id });
  if (id) {
    try {
      await db().collection('emailsEnvoyes').doc(id).set({
        id, to, from: payload.from, subject: payload.subject,
        ...(String(msg.html || '').length <= MAX_HTML_STORE ? { html: msg.html } : {}),
        createdAt: new Date().toISOString(), lastEvent: 'sent',
        attachments: (msg.attachments || []).map((a) => a.filename),
        source: 'auto', autoType: type,
      }, { merge: true });
    } catch (e) { console.warn('mails-auto : archive —', e.message); }
  }
  return { envoye: true, id };
}

module.exports = { TYPES, IDS, PUSH, pousser, envoyer, estActif, lireConfig, journaliser, JOURNAL };
