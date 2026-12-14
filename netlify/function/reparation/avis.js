// Avis clients de la section Réparation.
//
// Un avis = un dossier de réparation expédié (avis « vérifié » : seul le client
// du dossier reçoit le lien). Il est stocké sur le lead lui-même :
//   leads/{id}.avis = { note: 1-5, texte, auteur: 'Prénom N.', vehicule,
//                       boitier (slug), boitierNom, experienceLe (date de
//                       l'expédition du retour), at, statut, motif, reponse,
//                       modereLe }
//   statut : 'attente' (déposé, à valider dans gestion > Réparations > Avis)
//            → 'publie' (affiché sur la fiche du boîtier) ou 'refuse' (motif
//            envoyé au client depuis la gestion, art. D111-19 C. conso).
//   leads/{id}.avisDemande = { at, ok, erreur, essais } : e-mail de demande
//            envoyé par la fonction planifiée avis-demande (15 jours après
//            l'étape « expédiée »).
//
// Lien de dépôt : /reparation/avis?d=<leadId>&t=<jeton HMAC, usage 'avis'>.

const C = require('./compte');

const SITE = 'https://areprog.fr';
const DELAI_JOURS = 15;      // demande d'avis 15 jours après l'expédition du retour
const FENETRE_JOURS = 60;    // au-delà, plus de demande (dossiers anciens au déploiement)
const TEXTE_MAX = 1500;
const CACHE_MS = 5 * 60 * 1000;

const texte = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Date (ISO) de la dernière entrée « expédiée » de l'historique du dossier.
function dateExpedition(lead) {
  const e = (lead.etapes || []).filter((x) => x && x.etape === 'expediee' && x.at).pop();
  return e ? e.at : null;
}

const lien = (leadId) => `${SITE}/reparation/avis?d=${encodeURIComponent(leadId)}&t=${C.jetonAvis(leadId)}`;

function auteurAffiche(contact) {
  const c = contact || {};
  const prenom = texte(c.prenom, 40).replace(/\s+/g, ' ');
  const initiale = texte(c.nom, 40).charAt(0).toUpperCase();
  return (prenom ? prenom.charAt(0).toUpperCase() + prenom.slice(1) : 'Client') + (initiale ? ' ' + initiale + '.' : '');
}

const vehiculeDe = (lead) => [lead.vehicle && lead.vehicle.brand, lead.vehicle && lead.vehicle.model].filter(Boolean).join(' ');

// Dossier éligible : réparation expédiée (pas une commande boutique, pas un dossier clos).
const eligible = (lead) => !!lead && lead.source === 'reparation' && (lead.reparation || {}).etape === 'expediee';

async function leadDuJeton(db, body) {
  const id = texte(body.d, 64);
  const p = C.lireJeton(texte(body.t, 400), 'avis');
  if (!id || !p || p.l !== id) return null;
  const ref = db.collection('leads').doc(id);
  const snap = await ref.get();
  return snap.exists ? { ref, lead: snap.data() } : null;
}

const LIEN_INVALIDE = { status: 400, body: { error: 'Ce lien n\'est plus valable. Écrivez-nous à contact@areprog.fr pour donner votre avis.' } };

// {action:'avis-lien', d, t} : ce que la page /reparation/avis affiche avant le formulaire.
async function infos(db, body) {
  const x = await leadDuJeton(db, body);
  if (!x || !eligible(x.lead)) return LIEN_INVALIDE;
  const r = x.lead.reparation || {};
  const a = x.lead.avis;
  return {
    status: 200,
    body: {
      ok: true, dossier: x.lead.dossier, boitier: r.boitierNom || '', slug: r.boitier || '', vehicule: vehiculeDe(x.lead),
      auteur: auteurAffiche(r.contact), prenom: texte((r.contact || {}).prenom, 40),
      avis: a ? { note: a.note, texte: a.texte, statut: a.statut, at: a.at } : null,
    },
  };
}

// {action:'avis', d, t, note, texte, accord} : dépôt (une seule fois par dossier).
async function deposer(db, body, notifier) {
  const note = Number(body.note);
  if (!Number.isInteger(note) || note < 1 || note > 5) return { status: 400, body: { error: 'Choisissez une note de 1 à 5 étoiles.' } };
  if (body.accord !== true) return { status: 400, body: { error: 'Merci d\'accepter la publication de votre avis.' } };
  const corps = texte(body.texte, TEXTE_MAX).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n');
  const x = await leadDuJeton(db, body);
  if (!x || !eligible(x.lead)) return LIEN_INVALIDE;
  const r = x.lead.reparation || {};
  const avis = {
    note, texte: corps, auteur: auteurAffiche(r.contact), vehicule: vehiculeDe(x.lead),
    boitier: r.boitier || 'autre', boitierNom: r.boitierNom || '', experienceLe: dateExpedition(x.lead),
    at: new Date().toISOString(), statut: 'attente',
  };
  const deja = await db.runTransaction(async (tx) => {
    const s = await tx.get(x.ref);
    if (s.data().avis) return true;
    tx.update(x.ref, { avis });
    return false;
  });
  if (deja) return { status: 409, body: { error: 'Vous avez déjà donné votre avis sur ce dossier. Merci !' } };
  try { await notifier(x.lead, avis); } catch (e) { console.warn('avis : notification atelier échouée —', e.message); }
  return { status: 200, body: { ok: true } };
}

// Avis publiés (GET public, cache 5 min par instance) : une seule requête
// d'égalité, sans index composite ; le tri et le filtre par boîtier se font ici.
let cache = null;
async function publies(db) {
  if (cache && Date.now() - cache.t < CACHE_MS) return cache.liste;
  const snap = await db.collection('leads').where('avis.statut', '==', 'publie').get();
  const liste = snap.docs.map((d) => d.data().avis).filter((a) => a && a.note)
    .map((a) => ({
      note: a.note, texte: a.texte || '', auteur: a.auteur || 'Client', vehicule: a.vehicule || '',
      boitier: a.boitier || 'autre', boitierNom: a.boitierNom || '',
      date: String(a.at || '').slice(0, 10), experience: String(a.experienceLe || '').slice(0, 10),
      reponse: a.reponse || '',
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
  cache = { t: Date.now(), liste };
  return liste;
}

// slug d'un boîtier → ses avis + moyenne ; 'tous' → les derniers avis, tous boîtiers.
async function publics(db, slug) {
  const tous = await publies(db);
  const liste = slug === 'tous' ? tous : tous.filter((a) => a.boitier === slug);
  const n = liste.length;
  const moyenne = n ? Math.round((liste.reduce((s, a) => s + a.note, 0) / n) * 10) / 10 : 0;
  return { ok: true, nombre: n, moyenne, avis: slug === 'tous' ? liste.slice(0, 6) : liste.slice(0, 30) };
}

function mailDemande(lead, url) {
  const r = lead.reparation || {};
  const prenom = escape(auteurAffiche({ prenom: (r.contact || {}).prenom }));
  const etoiles = [1, 2, 3, 4, 5].map((n) => `<a href="${url}&note=${n}" style="text-decoration:none;font-size:28px;color:#f5a623" title="${n} sur 5">★</a>`).join('');
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
    + `<p>Bonjour ${prenom},</p>`
    + `<p>Votre ${escape(r.boitierNom || 'boîtier')} (dossier ${escape(lead.dossier)}) vous a été renvoyé il y a deux semaines. Tout fonctionne comme il faut ?</p>`
    + '<p>Votre avis aide d\'autres automobilistes à savoir si leur boîtier peut être réparé, et nous aide à progresser. Cela prend une minute :</p>'
    + `<p style="margin:14px 0">${etoiles}</p>`
    + `<p><a href="${url}" style="display:inline-block;background:#0d5baf;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:bold">Donner mon avis</a></p>`
    + '<p>Une panne revenue, un souci ? Ne laissez pas traîner : répondez à cet e-mail ou appelez-nous au <a href="tel:+33667924630">06 67 92 46 30</a>, la réparation est garantie.</p>'
    + '<p style="color:#666;font-size:12.5px">Avis vérifié : ce lien personnel est réservé au client du dossier. Votre avis est publié avec votre prénom et l\'initiale de votre nom, qu\'il soit positif ou négatif, après une simple vérification (pas d\'injure ni de donnée personnelle). Aucune contrepartie n\'est proposée. Pas envie de répondre ? Ignorez ce message, nous ne vous relancerons pas.</p>'
    + '<p>Merci,<br><strong>AREPROG</strong> — Réparation électronique automobile · Biarritz</p></div>';
}

module.exports = { DELAI_JOURS, FENETRE_JOURS, dateExpedition, lien, eligible, infos, deposer, publics, mailDemande, auteurAffiche };
