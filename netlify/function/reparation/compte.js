// Espace client de la section Réparation (/reparation/compte).
//
// Comptes particuliers et professionnels, ouverts instantanément (aucune
// validation manuelle). Volontairement indépendants de Firebase Auth : les
// comptes Firebase Auth donnent accès à la gestion et au connecteur Claude,
// un client ne doit jamais en recevoir un.
//
//   Firestore `comptesClients/{id}` — id = sha256(e-mail en minuscules)[0..32]
//     { email, type: 'part'|'pro', prenom, nom, tel, adresse, cp, ville, pays,
//       societe, siret, tva, mdp: 'scrypt$<sel>$<hash>', createdAt, updatedAt,
//       derniereConnexion: ISO }  (dernière venue du client, affichée dans la gestion)
//     ouvert depuis la gestion : + { carnetId, creePar, inviteLe, mdpAChoisir: true }
//     (mot de passe aléatoire inconnu de tous jusqu'à ce que le client choisisse le sien)
//   Jeton de session : base64url(JSON {c, v, exp, p}) + '.' + HMAC-SHA256.
//     v = empreinte du mot de passe courant : changer de mot de passe
//     révoque toutes les sessions et les liens de réinitialisation.
//
// Secret : REPARATION_SECRET (≥ 32 caractères) ; à défaut, une clé dérivée
// de MCP_OAUTH_SECRET (HMAC avec un libellé propre à l'espace client, donc
// jamais la même clé que le connecteur).

const crypto = require('crypto');

const COLLECTION = 'comptesClients';
const SESSION_MS = 30 * 24 * 3600 * 1000;
const RESET_MS = 60 * 60 * 1000;
const INVITATION_MS = 7 * 24 * 3600 * 1000; // compte ouvert depuis la gestion
const MDP_MIN = 8;

let cleCache = null;
function cle() {
  if (cleCache) return cleCache;
  const propre = (process.env.REPARATION_SECRET || '').trim();
  if (propre.length >= 32) return (cleCache = Buffer.from(propre));
  const mcp = (process.env.MCP_OAUTH_SECRET || '').trim();
  if (mcp.length >= 32) return (cleCache = crypto.createHmac('sha256', mcp).update('areprog-espace-client-reparation').digest());
  throw new Error('REPARATION_SECRET non configurée');
}

const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deb64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function idCompte(email) {
  return crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0, 32);
}

function empreinte(mdpHash) {
  return crypto.createHash('sha256').update(String(mdpHash)).digest('hex').slice(0, 12);
}

function scrypt(mdp, sel) {
  return new Promise((ok, ko) => crypto.scrypt(mdp, sel, 32, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? ko(e) : ok(k))));
}

async function hacher(mdp) {
  const sel = crypto.randomBytes(16);
  const h = await scrypt(mdp, sel);
  return `scrypt$${sel.toString('hex')}$${h.toString('hex')}`;
}

async function verifier(mdp, stocke) {
  const [algo, selHex, hHex] = String(stocke || '').split('$');
  if (algo !== 'scrypt' || !selHex || !hHex) return false;
  const h = await scrypt(mdp, Buffer.from(selHex, 'hex'));
  const attendu = Buffer.from(hHex, 'hex');
  return attendu.length === h.length && crypto.timingSafeEqual(attendu, h);
}

function signer(payload) {
  const corps = b64u(JSON.stringify(payload));
  return corps + '.' + b64u(crypto.createHmac('sha256', cle()).update(corps).digest());
}

function lireJeton(jeton, usage) {
  const [corps, sig] = String(jeton || '').split('.');
  if (!corps || !sig) return null;
  const attendu = crypto.createHmac('sha256', cle()).update(corps).digest();
  const recu = deb64u(sig);
  if (recu.length !== attendu.length || !crypto.timingSafeEqual(recu, attendu)) return null;
  let p;
  try { p = JSON.parse(deb64u(corps).toString('utf8')); } catch (e) { return null; }
  if (!p || p.p !== usage || typeof p.exp !== 'number' || p.exp < Date.now()) return null;
  return p;
}

const jetonSession = (id, mdpHash) => signer({ c: id, v: empreinte(mdpHash), exp: Date.now() + SESSION_MS, p: 'session' });
const jetonReset = (id, mdpHash, duree = RESET_MS) => signer({ c: id, v: empreinte(mdpHash), exp: Date.now() + duree, p: 'reset' });
// Lien personnel de dépôt d'avis (cf. avis.js) : lié au dossier, pas au compte.
const AVIS_MS = 120 * 24 * 3600 * 1000;
const jetonAvis = (leadId) => signer({ l: String(leadId), exp: Date.now() + AVIS_MS, p: 'avis' });

// SIRET : 14 chiffres, clé de Luhn (exception connue : La Poste, SIREN
// 356000000, dont les établissements vérifient « somme des chiffres % 5 »).
function siretValide(s) {
  if (!/^\d{14}$/.test(s)) return false;
  if (s.startsWith('356000000')) return s.split('').reduce((a, c) => a + +c, 0) % 5 === 0;
  let somme = 0;
  for (let i = 0; i < 14; i++) {
    let d = +s[13 - i];
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    somme += d;
  }
  return somme % 10 === 0;
}

// Données renvoyées au navigateur (jamais le hash du mot de passe).
function publicCompte(id, c) {
  return {
    id, email: c.email, type: c.type, prenom: c.prenom, nom: c.nom, tel: c.tel,
    adresse: c.adresse, cp: c.cp, ville: c.ville, pays: c.pays || 'France',
    societe: c.societe || '', siret: c.siret || '', tva: c.tva || '',
  };
}

module.exports = {
  COLLECTION, MDP_MIN, INVITATION_MS, idCompte, hacher, verifier, empreinte, jetonSession, jetonReset, jetonAvis, lireJeton, siretValide, publicCompte, cle,
};
