// E-mails envoyés à une adresse saisie par un internaute (formulaires, rendez-vous,
// espace client) : rien ne prouve qu'elle est à lui. Ces mails ne doivent servir ni à
// écrire n'importe quoi, ni à inonder quelqu'un.

const { checkRateLimit } = require('./rate-limit');

// Champs saisis par l'internaute et repris dans un mail envoyé à une adresse
// qu'il a lui-même saisie : on retire URL, noms de domaine et caractères
// inhabituels, et on borne la longueur, pour que ces mails ne puissent pas
// servir de relais de spam (un « www.site.tld » deviendrait cliquable).
const RE_URL = /(?:https?:\/\/|www\.)\S*|[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:[a-z]{2,})(?![\p{L}\p{N}])/giu;
function propre(s, maxLen) {
  return String(s == null ? '' : s)
    .replace(/<[^>]*>/g, ' ')
    .replace(RE_URL, '')
    .replace(/[^\p{L}\p{N} .,'’()\/+\-−%#!&]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen || 60);
}

// Une même boîte se cache derrière plusieurs écritures : nom+1@…, et les points chez Gmail.
function boite(email) {
  const [nom, domaine] = String(email || '').trim().toLowerCase().split('@');
  const n = nom.split('+')[0];
  return /^(gmail|googlemail)\.com$/.test(domaine) ? n.replace(/\./g, '') + '@gmail.com' : n + '@' + domaine;
}

// Pas plus de `max` mails par destinataire et par 24 h (en plus de la limite par IP),
// via le même limiteur Firestore. `famille` : un compteur par usage.
async function mailClientAutorise(db, email, famille, max = 3) {
  const faux = { headers: { 'x-nf-client-connection-ip': 'mail:' + boite(email) } };
  return !(await checkRateLimit(db, faux, famille, { max, windowMs: 24 * 3600 * 1000 })).limited;
}

module.exports = { propre, mailClientAutorise };
