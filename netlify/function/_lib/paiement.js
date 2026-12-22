// Paiement en ligne des factures (Stripe Checkout) — outils partagés.
//
// Chaque facture payable reçoit un jeton aléatoire `doc.payToken` (posé par
// gestion.js, le connecteur Claude ou l'espace client). Le lien envoyé au
// client est https://areprog.fr/payer?f=<id>&t=<jeton> : sans le jeton, on ne
// peut ni voir ni payer une facture (les id sont des horodatages, devinables).
// La fonction `paiement` vérifie le jeton, recalcule le reste dû côté serveur
// et redirige vers la page de paiement Stripe.

const crypto = require('crypto');

const SITE = 'https://areprog.fr';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function reglements(d) {
  const list = [];
  if (d.acompte && d.acompte.recu) list.push({ montant: d.acompte.montant || 0 });
  return list.concat(d.paiements || []);
}
// Une facture marquée « payée » dans la gestion ne doit plus rien, même si son
// paiement n'a pas été détaillé (espèces, virement…) : jamais de second paiement.
function resteDu(d) {
  if (d.statut === 'payé') return 0;
  const encaisse = reglements(d).reduce((s, p) => s + (Number(p.montant) || 0), 0);
  return Math.max(0, round2((d.ttc || 0) - encaisse));
}
function payable(d) {
  return !!d && d.type === 'facture' && d.statut !== 'annulé' && resteDu(d) > 0;
}
function nouveauJeton() {
  return crypto.randomBytes(18).toString('base64url');
}
function jetonValide(t) {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(t);
}
function lien(d) {
  return `${SITE}/payer?f=${encodeURIComponent(d.id)}&t=${encodeURIComponent(d.payToken)}`;
}
// Paiement en ligne configuré sur Netlify ?
function actif() {
  return !!(process.env.STRIPE_SECRET_KEY || '').trim();
}
// Renvoie le lien de paiement d'une facture, en créant son jeton au besoin.
async function assurerLien(db, d) {
  if (!jetonValide(d.payToken)) {
    d.payToken = nouveauJeton();
    await db.collection('docs').doc(String(d.id)).update({ payToken: d.payToken });
  }
  return lien(d);
}

module.exports = { SITE, round2, resteDu, payable, nouveauJeton, jetonValide, lien, actif, assurerLien };
