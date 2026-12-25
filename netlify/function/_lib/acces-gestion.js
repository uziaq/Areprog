// Qui a le droit d'utiliser la gestion et le connecteur Claude ?
//
// Avoir un compte Firebase ne suffit pas : une inscription laissée ouverte dans la
// console Firebase ne doit donner accès à rien. Toute fonction réservée à l'atelier
// passe donc par verifierAcces(), jamais par verifyIdToken() seul.
//
// MCP_ALLOWED_EMAILS (Netlify) : e-mails de connexion autorisés, séparés par des virgules.
// N'y mettre que des adresses qui ont déjà un compte. Tant que la variable est vide, seuls
// passent les comptes créés avant l'audit du 24/12/2026 : l'atelier ne se retrouve jamais
// dehors, un compte créé depuis n'entre pas.

const COMPTES_AVANT = Date.UTC(2026, 11, 24);

function emailsAutorises() {
  return (process.env.MCP_ALLOWED_EMAILS || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
}

// Lit le compte tel qu'il est maintenant : supprimé ou désactivé dans Firebase, il n'entre
// plus. auth : admin.auth() de l'appelant. Une panne lève une erreur, jamais un oui.
async function compteAutorise(auth, uid) {
  let u;
  try { u = await auth.getUser(uid); } catch (e) { if (e.code === 'auth/user-not-found') return false; throw e; }
  if (u.disabled) return false;
  const liste = emailsAutorises();
  return liste.length ? liste.includes(String(u.email || '').toLowerCase()) : Date.parse(u.metadata.creationTime) < COMPTES_AVANT;
}

// entete : valeur de l'en-tête Authorization. Renvoie { user } ou { status, error }.
async function verifierAcces(auth, entete) {
  const m = /^Bearer\s+(.+)$/i.exec(String(entete || '').trim());
  let user = null;
  if (m) {
    // true : refuse aussi un compte désactivé ou déconnecté depuis la console Firebase.
    try { user = await auth.verifyIdToken(m[1], true); } catch (e) { console.warn('gestion : jeton refusé —', e.code || e.message); }
  }
  if (!user) return { status: 401, error: 'Votre session a expiré. Reconnectez-vous.' };
  if (!(await compteAutorise(auth, user.uid))) {
    console.warn('gestion : compte non autorisé —', user.email || user.uid);
    return { status: 403, error: 'Ce compte n\'a pas accès à la gestion.' };
  }
  return { user };
}

module.exports = { compteAutorise, verifierAcces };
