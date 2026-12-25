// Boutique de calculateurs (/boutique) — partie serveur partagée par les
// fonctions `reparation` (création de la commande et de la session Stripe)
// et `paiement` (webhook : commande payée → facture, stock, e-mails).
//
// Une commande est un document `leads` (source 'boutique', dossier
// BTQ-AAMMJJ-XXXX) qui reprend la forme des dossiers de réparation
// (`reparation.compteId`, `reparation.etape`, `etapes[]`) : elle apparaît donc
// dans l'espace client et dans l'onglet Réparations de la gestion sans
// mécanisme à part. Détail de la commande dans `reparation.boutique`.
//
// La facture du calculateur n'est créée qu'au paiement (webhook), jamais à la
// commande : un paiement abandonné ne consomme pas de numéro de facture.
// Le clonage est facturé plus tard, depuis la gestion, à partir du devis
// brouillon (`devisDraft`) posé sur la commande.

const admin = require('firebase-admin');
const P = require('./paiement');
const BTQ = require('../../../boutique-data.js');

const TVA_RATE = 20;
const MODE = 'Carte bancaire (en ligne)';

// Étapes vues par le client, selon l'option. Mêmes clés que REP_ETAPES_BTQ dans gestion.js.
const ETAPES = {
  vierge: [
    { k: 'attente_paiement', t: 'En attente de paiement', d: 'Le paiement n\'a pas été finalisé.' },
    { k: 'payee', t: 'Commande payée', d: 'Nous vérifions la compatibilité avec vos références.' },
    { k: 'preparation', t: 'En préparation', d: 'Contrôle et emballage du calculateur.' },
    { k: 'expediee', t: 'Expédiée', d: 'Votre calculateur est en route.' },
  ],
  clonage: [
    { k: 'attente_paiement', t: 'En attente de paiement', d: 'Le paiement n\'a pas été finalisé.' },
    { k: 'payee', t: 'Commande payée', d: 'Envoyez-nous votre calculateur d\'origine (adresse dans l\'e-mail de confirmation).' },
    { k: 'recue', t: 'Calculateur d\'origine reçu', d: 'Il est arrivé à l\'atelier.' },
    { k: 'clonage', t: 'Clonage en cours', d: 'Lecture de vos données et écriture sur le calculateur d\'occasion.' },
    { k: 'prete', t: 'Clone prêt, clonage à régler', d: 'Réglez la facture du clonage pour déclencher le renvoi.' },
    { k: 'expediee', t: 'Expédiée', d: 'Vos deux calculateurs sont en route.' },
  ],
};
// Commande pro payée à 30 jours : mêmes étapes (sans « en attente de paiement »), libellés adaptés.
const ETAPES_30J = {
  payee: { t: 'Commande confirmée', avant: 'Facture payable à 30 jours, dans votre espace. ' },
  prete: { t: 'Clone prêt', d: 'Le clonage est facturé à 30 jours : vos deux calculateurs repartent sans attendre le règlement.' },
};
const ANNULEE = { k: 'annulee', t: 'Commande annulée', d: 'Contactez-nous pour toute question.' };

const round2 = P.round2;
function todayParis() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
}
function numeroDossier() {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  const p = (n) => String(n).padStart(2, '0');
  const alea = require('crypto').randomBytes(3).toString('hex').toUpperCase().slice(0, 4);
  return `BTQ-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${alea}`;
}

// Stock : config/boutique.stock = { <slug>: quantité }. Une référence absente
// n'est pas suivie (toujours commandable) ; 0 = épuisée.
async function lireStock(db) {
  const snap = await db.collection('config').doc('boutique').get();
  const s = (snap.exists && snap.data().stock) || {};
  const out = {};
  Object.keys(s).forEach((k) => { if (BTQ.trouver(k) && Number.isFinite(Number(s[k]))) out[k] = Math.max(0, Math.floor(Number(s[k]))); });
  return out;
}

// Appel de l'API Stripe en x-www-form-urlencoded (pas de SDK à embarquer).
async function stripe(chemin, params) {
  const body = new URLSearchParams();
  const aplatir = (prefixe, v) => {
    if (v == null || v === '') return;
    if (typeof v === 'object') Object.keys(v).forEach((k) => aplatir(prefixe ? `${prefixe}[${k}]` : k, v[k]));
    else body.append(prefixe, String(v));
  };
  aplatir('', params);
  const res = await fetch('https://api.stripe.com/v1/' + chemin, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.STRIPE_SECRET_KEY.trim(), 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('Stripe ' + res.status + ' : ' + ((j.error && j.error.message) || '').slice(0, 200));
  return j;
}

// Lignes de facture (prix HT) d'une commande, depuis les montants TTC figés à la commande.
function lignesFacture(b) {
  const lignes = [{
    label: `${b.produitNom} d'occasion — ${b.option === 'clonage' ? 'dans l\'état (pour clonage)' : b.option === 'etat' ? 'dans l\'état' : 'vierge, immo off'}`,
    qte: 1, pu: b.prix.calculateurHT != null ? b.prix.calculateurHT : BTQ.ht(b.prix.calculateur),
    desc: [b.dossier, b.ref && `réf. d'origine ${b.ref}`, b.prix.pro && b.prix.remise && `tarif pro −${b.prix.remise} % sur le HT`].filter(Boolean).join(' · '),
  }];
  if (b.prix.livraison > 0) lignes.push({ label: 'Envoi suivi', qte: 1, pu: BTQ.ht(b.prix.livraison), desc: '' });
  return lignes;
}

// Numéro suivant : le plus grand de l'année + 1, comme genNum() dans gestion.js.
// (Compter les documents redonnait un numéro déjà utilisé après une suppression.)
function genNum(prefix, docs) {
  const pre = prefix + '-' + todayParis().slice(0, 4) + '-';
  const max = docs.reduce((m, d) => {
    const n = String(d.num || '').startsWith(pre) ? parseInt(String(d.num).slice(pre.length), 10) : 0;
    return n > m ? n : m;
  }, 0);
  return pre + String(max + 1).padStart(3, '0');
}

// Fiche du carnet incomplète : la facture reprend ce qui manque dans la commande (adresse
// prise en bloc, jamais une rue d'un côté et une ville de l'autre). Le carnet n'est pas modifié.
function completer(cl, r) {
  const ct = r.contact || {};
  const ville = `${ct.cp || ''} ${ct.ville || ''}`.trim();
  const adresse = (cl.adr && cl.ville) || !(ct.adresse && ville) ? {} : { adr: ct.adresse, ville };
  return { ...cl, ...adresse, tel: cl.tel || ct.tel || '', email: cl.email || ct.email || '', siret: cl.siret || r.siret || '', tvaIntra: cl.tvaIntra || r.tva || '' };
}

// Client du carnet (retrouvé par e-mail, sinon créé), comme le connecteur Claude.
async function clientPour(db, lead) {
  const ct = lead.reparation.contact || {};
  const email = String(ct.email || '').toLowerCase();
  const snap = await db.collection('clients').get();
  const cl = snap.docs.map((x) => x.data()).find((c) => c && email && String(c.email || '').toLowerCase() === email);
  if (cl) return completer(cl, lead.reparation);
  const v = lead.vehicle || {};
  const veh = { id: 'cv' + Date.now(), vm: v.brand || '', vmo: v.model || '', vmot: v.engine || '', van: v.year || '', vim: '', notes: '', photos: [], videos: [] };
  const r = lead.reparation;
  const nouveau = {
    id: Date.now(), nom: r.societe || `${ct.prenom || ''} ${ct.nom || ''}`.trim() || 'Client', tel: ct.tel || '', email: ct.email || '',
    adr: ct.adresse || '', ville: `${ct.cp || ''} ${ct.ville || ''}`.trim(), type: r.profil === 'pro' ? 'pro' : 'particulier',
    siret: r.siret || '', tvaIntra: r.tva || '', vehs: [veh], documents: [],
    vm: veh.vm, vmo: veh.vmo, vmot: veh.vmot, van: veh.van, vim: '',
  };
  await db.collection('clients').doc(String(nouveau.id)).set(nouveau);
  return nouveau;
}

// Paiement à 30 jours : config/boutique.comptes30j = { <compteId>: { plafondHT, depuis, societe } },
// réglé à la main dans la gestion (onglet Boutique, vue Pros).
async function lireComptes30j(db) {
  const snap = await db.collection('config').doc('boutique').get();
  return (snap.exists && snap.data().comptes30j) || {};
}
// L'identifiant d'un compte vient de son e-mail : sans ce nettoyage, un nouveau compte
// ouvert avec l'adresse d'un ancien hériterait de son paiement à 30 jours. À appeler dans
// le lot (ou la transaction) qui crée, déplace ou supprime un compte. reglage null = retiré.
function regler30j(lot, db, compteId, reglage) {
  lot.set(db.collection('config').doc('boutique'), { comptes30j: { [compteId]: reglage || admin.firestore.FieldValue.delete() } }, { merge: true });
}
function plafondDe(reglage) {
  const n = Number(reglage && reglage.plafondHT);
  return Number.isFinite(n) && n > 0 ? n : BTQ.CONFIG.PLAFOND_ENCOURS_HT;
}
// Encours HT d'un compte : reste dû (ramené au HT) des factures de ses commandes à 30 jours.
async function encoursHT(db, compteId) {
  const snap = await db.collection('leads').where('reparation.compteId', '==', compteId).get();
  const ids = snap.docs.map((x) => x.data()).filter((l) => l.source === 'boutique' && l.reparation.boutique && l.reparation.boutique.paiementMode === '30j' && l.reparation.boutique.factureId)
    .map((l) => String(l.reparation.boutique.factureId));
  let total = 0;
  for (const id of ids) {
    const d = await db.collection('docs').doc(id).get();
    if (d.exists && d.data().statut !== 'annulé') total += P.resteDu(d.data()) / (1 + TVA_RATE / 100);
  }
  return round2(total);
}

// Mentions obligatoires d'une facture entre professionnels payable à terme (art. L441-9 et L441-10 du Code de commerce).
function mentions30j(ech) {
  const [a, m, j] = ech.split('-');
  return `Paiement à ${BTQ.CONFIG.ECHEANCE_JOURS} jours date de facture, échéance le ${j}/${m}/${a}, par virement ou par carte (lien de paiement). `
    + 'Pas d\'escompte pour paiement anticipé. En cas de retard : pénalités au taux de 3 fois le taux d\'intérêt légal, '
    + 'et indemnité forfaitaire pour frais de recouvrement de 40 €.';
}

// Facture du calculateur (+ port). Payée par carte : créée au paiement, statut « payé ».
// paiement null = commande pro à 30 jours : émise tout de suite, statut « envoyé », échéance J+30.
async function creerFacture(db, leadId, lead, paiement) {
  const b = lead.reparation.boutique;
  const cl = await clientPour(db, lead);
  const docsSnap = await db.collection('docs').get();
  const docs = docsSnap.docs.map((x) => x.data()).filter((d) => d && d.id != null);
  const lines = lignesFacture({ ...b, dossier: lead.dossier }).map((l, i) => ({ id: Date.now() + i + Math.random(), ref: '', remise: 0, remiseType: 'pct', ...l }));
  const ht = lines.reduce((s, l) => s + l.qte * l.pu, 0);
  const v = lead.vehicle || {};
  const id = Date.now();
  const date = todayParis();
  const terme = !paiement;
  const ech = terme ? BTQ.echeance(date) : date;
  const clonageTxt = b.option === 'clonage' ? ` — le clonage (${P.round2(b.prix.plusTard != null ? b.prix.plusTard : BTQ.CONFIG.CLONAGE_TTC)} € TTC) sera facturé à part, ${terme ? 'au renvoi' : 'avant le renvoi'}.` : '';
  const doc = {
    id, type: 'facture', num: genNum('FAC', docs), date, ech, statut: terme ? 'envoyé' : 'payé',
    cn: cl.nom, ca: cl.adr || '', cv: cl.ville || '', ct: cl.tel || '', ce: cl.email || '', csiret: cl.siret || '', ctva: cl.tvaIntra || '',
    vm: v.brand || '', vmo: v.model || '', vmot: v.engine || '', van: v.year || '', vim: '', vkm: '',
    lines, gains: null, customGains: [], declare: true, tvaRate: TVA_RATE,
    htBrut: ht, remiseLignes: 0, remiseGlobale: { type: 'none', val: 0, montant: 0 }, remiseTotale: 0,
    ht, tva: ht * TVA_RATE / 100, ttc: ht * (1 + TVA_RATE / 100),
    notes: `Commande boutique ${lead.dossier}${clonageTxt}` + (terme ? '\n' + mentions30j(ech) : ''),
    nint: terme ? `Commande en ligne ${lead.dossier} — compte pro, paiement à ${BTQ.CONFIG.ECHEANCE_JOURS} jours` : `Commande en ligne ${lead.dossier} (Stripe ${paiement.ref})`,
    acompte: null,
    paiements: terme ? [] : [{ id: Date.now() + 1, date, montant: paiement.montant, mode: MODE, ref: paiement.ref, note: `Commande boutique ${lead.dossier}`, pointe: false, enLigne: true }],
    motif: '', delai: '', sigclient: false, accordUsage: null,
    demandeRef: 'leads:' + leadId, source: 'boutique',
  };
  if (terme) doc.payToken = P.nouveauJeton();
  await db.collection('docs').doc(String(id)).set(doc);
  return doc;
}

module.exports = { BTQ, ETAPES, ETAPES_30J, ANNULEE, numeroDossier, lireStock, lireComptes30j, regler30j, plafondDe, encoursHT, mentions30j, stripe, lignesFacture, creerFacture, round2, todayParis, genNum, clientPour, TVA_RATE };
