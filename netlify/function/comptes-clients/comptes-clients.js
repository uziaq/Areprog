// Netlify Function — fiche « compte client » de la gestion (onglet Réparations).
//
// Les comptes de l'espace client (/reparation/compte, Firestore `comptesClients`)
// ne sont lisibles que côté serveur : la gestion passe par ici, avec le jeton
// Firebase Auth de l'administrateur (même contrôle que `livraison`).
//
//   POST {action:'liste'}                     tous les comptes (sans le hash du mot de passe)
//                                             + nombre de dossiers / en cours, dernière connexion,
//                                             ou à défaut `connuLe` (compte d'avant son enregistrement)
//   POST {action:'compte', id}                un compte + tous ses dossiers (leads)
//   POST {action:'creer', carnetId, inviter, …coordonnées}
//                                             ouvre un compte pour un client du carnet ; il choisit
//                                             son mot de passe par le lien de l'invitation (7 jours)
//   POST {action:'demande', id, boitier, ref, vehicule, symptomes…, envoi, dejaRecu, prevenir}
//                                             ouvre un dossier de réparation au nom du compte
//   POST {action:'maj', id, …coordonnées}     modifie le compte (type, société/SIRET,
//                                             e-mail : l'identifiant change, ses dossiers et
//                                             ses 30 jours suivent, le client se reconnecte)
//   POST {action:'bloquer', id, bloque}       suspend / réactive (connexion et sessions refusées)
//   POST {action:'conditions', id, sansAcompte, factureMensuelle}
//                                             conditions d'un compte pro : `conditionsPro =
//                                             {sansAcompte, factureMensuelle, majLe, majPar}`
//   POST {action:'reinit', id}                envoie au client un lien de nouveau mot de passe
//                                             (l'invitation, s'il n'a pas encore choisi le sien)
//   POST {action:'supprimer', id, email}      supprime le compte et son paiement à 30 jours
//                                             (ses dossiers restent)

const crypto = require('crypto');
const admin = require('firebase-admin');
const C = require('../reparation/compte');
const R = require('../reparation/reparation')._admin;
const BQ = require('../_lib/boutique');
const { verifierAcces } = require('../_lib/acces-gestion');

const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];
const texte = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurée');
  admin.initializeApp({ credential: admin.credential.cert(typeof raw === 'string' ? JSON.parse(raw) : raw) });
}

const db = () => admin.firestore();
const comptes = () => db().collection(C.COLLECTION);
const iso = (t) => (t && typeof t.toDate === 'function' ? t.toDate().toISOString() : typeof t === 'string' ? t : null);

// Firestore → JSON : les Timestamp deviennent des dates ISO (lisibles par normaliserDemande()).
function serial(v) {
  if (v && typeof v.toDate === 'function') return v.toDate().toISOString();
  if (Array.isArray(v)) return v.map(serial);
  if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = serial(v[k]); return o; }
  return v;
}

function vueCompte(id, c) {
  return {
    ...C.publicCompte(id, c),
    carnetId: c.carnetId || '', mdpAChoisir: !!c.mdpAChoisir, inviteLe: c.inviteLe || null,
    bloque: !!c.bloque, creeLe: iso(c.createdAt), majLe: iso(c.updatedAt), derniereConnexion: c.derniereConnexion || null,
    conditionsPro: c.conditionsPro ? { sansAcompte: !!c.conditionsPro.sansAcompte, factureMensuelle: !!c.conditionsPro.factureMensuelle, majLe: c.conditionsPro.majLe || null, majPar: c.conditionsPro.majPar || '' } : null,
  };
}

const TERMINEES = ['expediee', 'annulee', 'attente_paiement'];

async function liste() {
  const [cs, ls] = await Promise.all([
    comptes().get(),
    db().collection('leads').where('source', 'in', ['reparation', 'boutique']).select('reparation', 'createdAt').get(),
  ]);
  const stats = {};
  ls.forEach((x) => {
    const r = x.get('reparation') || {};
    if (!r.compteId) return;
    const s = stats[r.compteId] || (stats[r.compteId] = { dossiers: 0, enCours: 0, dernier: null, enLigne: null });
    const q = iso(x.get('createdAt'));
    // Demande ou commande passée par le client lui-même : il était connecté ce jour-là.
    if (q && !r.creePar && (!s.enLigne || q > s.enLigne)) s.enLigne = q;
    if (r.etape === 'attente_paiement') return; // commande boutique jamais payée
    s.dossiers++;
    if (!TERMINEES.includes(r.etape || 'enregistree')) s.enCours++;
    if (q && (!s.dernier || q > s.dernier)) s.dernier = q;
  });
  const plusRecent = (...dates) => dates.filter(Boolean).sort().pop() || null;
  const out = cs.docs.map((x) => {
    const v = vueCompte(x.id, x.data());
    const { dossiers, enCours, dernier, enLigne } = stats[x.id] || { dossiers: 0, enCours: 0, dernier: null, enLigne: null };
    // Compte ouvert par le client lui-même : connecté au moins le jour de l'inscription.
    // Ouvert par l'atelier : le mot de passe a été choisi après l'envoi de l'invitation.
    const venu = !x.get('creePar') ? v.creeLe : v.mdpAChoisir ? null : v.inviteLe || v.creeLe;
    return { ...v, dossiers, enCours, dernier, connuLe: plusRecent(enLigne, venu) };
  });
  // Le client venu le plus récemment en premier ; ceux qui ne sont jamais venus à la fin
  const venue = (c) => c.derniereConnexion || c.connuLe || '';
  out.sort((a, b) => venue(b).localeCompare(venue(a)) || String(b.creeLe || '').localeCompare(String(a.creeLe || '')));
  return { status: 200, body: { ok: true, comptes: out } };
}

async function lireCompte(id) {
  if (!/^[0-9a-f]{32}$/.test(String(id || ''))) return null;
  const snap = await comptes().doc(id).get();
  return snap.exists ? snap : null;
}

async function compte(body) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  const ls = await db().collection('leads').where('reparation.compteId', '==', snap.id).get();
  const dossiers = ls.docs.map((x) => ({ id: x.id, data: serial(x.data()) }));
  return { status: 200, body: { ok: true, compte: vueCompte(snap.id, snap.data()), dossiers } };
}

// Coordonnées communes à la création et à la modification.
function lireChamps(body, emailDefaut) {
  const type = body.type === 'pro' ? 'pro' : 'part';
  const co = R.lireCoordonnees(body);
  const siret = type === 'pro' ? texte(body.siret, 20).replace(/\s/g, '') : '';
  if (type !== 'pro') { co.societe = ''; co.tva = ''; }
  const err = R.erreurCoordonnees(co, type);
  if (err) return { erreur: err };
  if (type === 'pro' && !C.siretValide(siret)) return { erreur: 'SIRET invalide : vérifiez les 14 chiffres' };
  const email = texte(body.email, 120).toLowerCase() || emailDefaut || '';
  if (!R.emailValide(email)) return { erreur: 'Adresse e-mail invalide' };
  return { champs: { ...co, type, siret, email } };
}

async function envoyerInvitation(id, c) {
  const envoye = await R.inviter(id, c);
  if (envoye) await comptes().doc(id).update({ inviteLe: new Date().toISOString() });
  return envoye;
}

async function creer(body, par) {
  const { champs, erreur } = lireChamps(body);
  if (erreur) return { status: 400, body: { error: erreur } };
  const id = C.idCompte(champs.email);
  const maintenant = admin.firestore.FieldValue.serverTimestamp();
  const c = {
    ...champs, carnetId: texte(String(body.carnetId == null ? '' : body.carnetId), 60),
    // Mot de passe aléatoire, jamais communiqué : seul le lien d'invitation permet d'entrer.
    mdp: await C.hacher(crypto.randomBytes(32).toString('hex')), mdpAChoisir: true, inviteLe: null,
    creePar: par, createdAt: maintenant, updatedAt: maintenant,
  };
  const lot = db().batch();
  lot.create(comptes().doc(id), c);
  BQ.regler30j(lot, db(), id, null);
  try {
    await lot.commit();
  } catch (e) {
    if (e.code === 6 || /already exists/i.test(e.message)) return { status: 409, body: { error: 'Un espace client existe déjà avec cet e-mail.', existe: id } };
    throw e;
  }
  if (c.type === 'pro') {
    // Même fiche « compte-pro » qu'une inscription en ligne, déjà traitée puisque c'est
    // l'atelier qui ouvre le compte.
    try {
      await db().collection('leads').add({
        source: 'compte-pro', status: 'traite', compteId: id,
        name: `${c.prenom} ${c.nom} (${c.societe})`, phone: c.tel, email: c.email, city: `${c.cp} ${c.ville}`,
        message: 'Compte professionnel ouvert depuis la gestion.', vehicle: {},
        prestations: ['Compte professionnel — réparation et boutique de calculateurs'],
        pro: { societe: c.societe, siret: c.siret, tva: c.tva, prenom: c.prenom, nom: c.nom, email: c.email, tel: c.tel, adresse: c.adresse, cp: c.cp, ville: c.ville },
        createdAt: maintenant,
      });
    } catch (e) { console.error('comptes-clients : fiche compte pro non créée —', e.message); }
  }
  const invite = body.inviter === false ? null : await envoyerInvitation(id, c);
  return { status: 200, body: { ok: true, invite, compte: vueCompte(id, (await comptes().doc(id).get()).data()) } };
}

async function demande(body, par, event) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  if (snap.data().bloque) return { status: 400, body: { error: 'Compte suspendu : réactivez-le d\'abord.' } };
  return R.demande({ id: snap.id, c: snap.data() }, body, event, { par, dejaRecu: !!body.dejaRecu, prevenir: body.prevenir !== false });
}

async function maj(body, par) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  const ancien = snap.data();
  const lu = lireChamps(body, ancien.email);
  if (lu.erreur) return { status: 400, body: { error: lu.erreur } };
  const { email } = lu.champs;
  const champs = { ...lu.champs, updatedAt: admin.firestore.FieldValue.serverTimestamp(), modifiePar: par };
  if (email === ancien.email) {
    await snap.ref.update(champs);
    const apres = (await snap.ref.get()).data();
    return { status: 200, body: { ok: true, compte: vueCompte(snap.id, apres) } };
  }

  // Nouvel e-mail = nouvel identifiant (sha256 de l'e-mail) : on déplace le compte avec son
  // paiement à 30 jours, puis ses dossiers. Ses sessions tombent : il se reconnecte avec le nouvel e-mail.
  const nouvelId = C.idCompte(email);
  if (ancien.mdpAChoisir) champs.inviteLe = null; // le lien déjà envoyé visait l'ancien identifiant
  const nouveau = comptes().doc(nouvelId);
  try {
    await db().runTransaction(async (t) => {
      const [existe, boutique] = await t.getAll(nouveau, db().collection('config').doc('boutique'));
      if (existe.exists) { const e = new Error('existe'); e.code = 'existe'; throw e; }
      t.create(nouveau, { ...ancien, ...champs });
      t.delete(snap.ref);
      BQ.regler30j(t, db(), nouvelId, ((boutique.data() || {}).comptes30j || {})[snap.id]);
      BQ.regler30j(t, db(), snap.id, null);
    });
  } catch (e) {
    if (e.code === 'existe') return { status: 409, body: { error: 'Un autre espace client utilise déjà cet e-mail.' } };
    throw e;
  }
  const ls = await db().collection('leads').where('reparation.compteId', '==', snap.id).get();
  for (let i = 0; i < ls.docs.length; i += 400) {
    const b = db().batch();
    ls.docs.slice(i, i + 400).forEach((x) => b.update(x.ref, { 'reparation.compteId': nouvelId }));
    await b.commit();
  }
  const apres = (await nouveau.get()).data();
  return { status: 200, body: { ok: true, compte: vueCompte(nouvelId, apres), deplace: { de: snap.id, vers: nouvelId, dossiers: ls.size } } };
}

async function bloquer(body, par) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  const bloque = !!body.bloque;
  await snap.ref.update({ bloque, bloqueLe: bloque ? new Date().toISOString() : null, modifiePar: par, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return { status: 200, body: { ok: true, bloque } };
}

// Garage de confiance (pas d'acompte demandé) / facturation groupée en fin de mois.
async function conditions(body, par) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  if (snap.data().type !== 'pro') return { status: 400, body: { error: 'Réservé aux comptes professionnels' } };
  const conditionsPro = { sansAcompte: !!body.sansAcompte, factureMensuelle: !!body.factureMensuelle, majLe: new Date().toISOString(), majPar: par };
  await snap.ref.update({ conditionsPro, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return { status: 200, body: { ok: true, conditionsPro } };
}

async function reinit(body) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  if (snap.data().bloque) return { status: 400, body: { error: 'Compte suspendu : réactivez-le d\'abord.' } };
  if (snap.data().mdpAChoisir) {
    if (!(await envoyerInvitation(snap.id, snap.data()))) return { status: 502, body: { error: 'e-mail non parti (voir l\'onglet Mails auto).' } };
    return { status: 200, body: { ok: true, email: snap.data().email, inviteLe: new Date().toISOString() } };
  }
  await R.oubli({ email: snap.data().email }, true);
  return { status: 200, body: { ok: true, email: snap.data().email } };
}

async function supprimer(body) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  // Garde-fou : l'e-mail du compte, retapé, doit accompagner la demande.
  if (texte(body.email, 120).toLowerCase() !== snap.data().email) return { status: 400, body: { error: 'Confirmation incorrecte : retapez l\'e-mail exact du compte.' } };
  const lot = db().batch();
  lot.delete(snap.ref);
  BQ.regler30j(lot, db(), snap.id, null);
  await lot.commit();
  return { status: 200, body: { ok: true } };
}

exports.handler = async (event) => {
  const origin = event.headers.origin || event.headers.Origin || '';
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
  };
  const out = (status, body) => ({ statusCode: status, headers, body: JSON.stringify(body) });
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (event.httpMethod !== 'POST') return out(405, { error: 'Method Not Allowed' });
  if (origin && !ALLOWED_ORIGINS.includes(origin) && !/^https:\/\/deploy-preview-\d+--areprog\.netlify\.app$/.test(origin)) return out(403, { error: 'Origine non autorisée' });

  try {
    initFirebase();
    const { user, status, error } = await verifierAcces(admin.auth(), event.headers.authorization || event.headers.Authorization);
    if (!user) return out(status, { error });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (e) { return out(400, { error: 'JSON invalide' }); }
    const par = user.email || user.uid;
    let res;
    if (body.action === 'liste') res = await liste();
    else if (body.action === 'compte') res = await compte(body);
    else if (body.action === 'creer') res = await creer(body, par);
    else if (body.action === 'demande') res = await demande(body, par, event);
    else if (body.action === 'maj') res = await maj(body, par);
    else if (body.action === 'bloquer') res = await bloquer(body, par);
    else if (body.action === 'conditions') res = await conditions(body, par);
    else if (body.action === 'reinit') res = await reinit(body);
    else if (body.action === 'supprimer') res = await supprimer(body);
    else res = { status: 400, body: { error: 'Action inconnue' } };
    return out(res.status, res.body);
  } catch (e) {
    console.error('comptes-clients : erreur —', e.message);
    return out(500, { error: 'erreur interne' });
  }
};
