// Netlify Function — fiche « compte client » de la gestion (onglet Réparations).
//
// Les comptes de l'espace client (/reparation/compte, Firestore `comptesClients`)
// ne sont lisibles que côté serveur : la gestion passe par ici, avec le jeton
// Firebase Auth de l'administrateur (même contrôle que `livraison`).
//
//   POST {action:'liste'}                     tous les comptes (sans le hash du mot de passe)
//                                             + nombre de dossiers / en cours
//   POST {action:'compte', id}                un compte + tous ses dossiers (leads)
//   POST {action:'maj', id, …coordonnées}     modifie le compte (type, société/SIRET,
//                                             e-mail : l'identifiant change, ses dossiers
//                                             suivent, le client se reconnecte)
//   POST {action:'bloquer', id, bloque}       suspend / réactive (connexion et sessions refusées)
//   POST {action:'conditions', id, sansAcompte, factureMensuelle}
//                                             conditions d'un compte pro : `conditionsPro =
//                                             {sansAcompte, factureMensuelle, majLe, majPar}`
//   POST {action:'reinit', id}                envoie au client un lien de nouveau mot de passe
//   POST {action:'supprimer', id, email}      supprime le compte (ses dossiers restent)

const admin = require('firebase-admin');
const C = require('../reparation/compte');
const R = require('../reparation/reparation')._admin;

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
    bloque: !!c.bloque, creeLe: iso(c.createdAt), majLe: iso(c.updatedAt),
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
    const s = stats[r.compteId] || (stats[r.compteId] = { dossiers: 0, enCours: 0, dernier: null });
    if (r.etape === 'attente_paiement') return; // commande boutique jamais payée
    s.dossiers++;
    if (!TERMINEES.includes(r.etape || 'enregistree')) s.enCours++;
    const q = iso(x.get('createdAt'));
    if (q && (!s.dernier || q > s.dernier)) s.dernier = q;
  });
  const out = cs.docs.map((x) => ({ ...vueCompte(x.id, x.data()), ...(stats[x.id] || { dossiers: 0, enCours: 0, dernier: null }) }));
  out.sort((a, b) => String(b.dernier || b.creeLe || '').localeCompare(String(a.dernier || a.creeLe || '')));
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

async function maj(body, par) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  const ancien = snap.data();
  const type = body.type === 'pro' ? 'pro' : 'part';
  const co = R.lireCoordonnees(body);
  const siret = type === 'pro' ? texte(body.siret, 20).replace(/\s/g, '') : '';
  if (type !== 'pro') { co.societe = ''; co.tva = ''; }
  const err = R.erreurCoordonnees(co, type);
  if (err) return { status: 400, body: { error: err } };
  if (type === 'pro' && !C.siretValide(siret)) return { status: 400, body: { error: 'SIRET invalide : vérifiez les 14 chiffres' } };
  const email = texte(body.email, 120).toLowerCase() || ancien.email;
  if (!R.emailValide(email)) return { status: 400, body: { error: 'Adresse e-mail invalide' } };

  const champs = { ...co, type, siret, email, updatedAt: admin.firestore.FieldValue.serverTimestamp(), modifiePar: par };
  if (email === ancien.email) {
    await snap.ref.update(champs);
    const apres = (await snap.ref.get()).data();
    return { status: 200, body: { ok: true, compte: vueCompte(snap.id, apres) } };
  }

  // Nouvel e-mail = nouvel identifiant (sha256 de l'e-mail) : on déplace le compte,
  // puis ses dossiers. Ses sessions tombent : il se reconnecte avec le nouvel e-mail.
  const nouvelId = C.idCompte(email);
  const nouveau = comptes().doc(nouvelId);
  try {
    await db().runTransaction(async (t) => {
      const existe = await t.get(nouveau);
      if (existe.exists) { const e = new Error('existe'); e.code = 'existe'; throw e; }
      t.create(nouveau, { ...ancien, ...champs });
      t.delete(snap.ref);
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
  await R.oubli({ email: snap.data().email });
  return { status: 200, body: { ok: true, email: snap.data().email } };
}

async function supprimer(body) {
  const snap = await lireCompte(body.id);
  if (!snap) return { status: 404, body: { error: 'Compte introuvable' } };
  // Garde-fou : l'e-mail du compte, retapé, doit accompagner la demande.
  if (texte(body.email, 120).toLowerCase() !== snap.data().email) return { status: 400, body: { error: 'Confirmation incorrecte : retapez l\'e-mail exact du compte.' } };
  await snap.ref.delete();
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
    const m = /^Bearer\s+(.+)$/i.exec(String(event.headers.authorization || event.headers.Authorization || '').trim());
    let user = null;
    if (m) { try { user = await admin.auth().verifyIdToken(m[1]); } catch (e) { console.warn('comptes-clients : jeton refusé —', e.code || e.message); } }
    if (!user) return out(401, { error: 'Authentification requise' });

    let body;
    try { body = JSON.parse(event.body || '{}'); } catch (e) { return out(400, { error: 'JSON invalide' }); }
    const par = user.email || user.uid;
    let res;
    if (body.action === 'liste') res = await liste();
    else if (body.action === 'compte') res = await compte(body);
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
