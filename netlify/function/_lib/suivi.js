// Suivi des dossiers de réparation et des commandes de la boutique — partie
// serveur partagée par `reparation` (réponse au devis complémentaire),
// `livraison` (action `notifier` appelée par la gestion après un changement
// d'étape), `paiement` (solde réglé) et `mcp` (modifier_statut_demande).
//
//   ETAPES              étapes d'une réparation vues par le client (mêmes clés que
//                       REP_ETAPES dans gestion.js)
//   notifierEtape()     e-mail au client pour l'étape en cours du dossier. Idempotent :
//                       `reparation.notifs[etape]` compte les e-mails déjà envoyés pour
//                       cette étape, comparé au nombre de passages dans `etapes[]`
//                       (une étape revisitée renvoie un e-mail, un double appel non).
//   facturesDossier()   factures liées au dossier (`demandeRef == 'leads:<id>'`)
//   soldeDossier()      reste dû total de ces factures → règle « solde avant retour »
//   creerFactureDiagnostic()  devis complémentaire refusé → facture de 59 € TTC, acompte déduit
//   complementVisible()  devis complémentaire tel que le client le voit
//   reponseAtelier()    réponse au devis complémentaire donnée par téléphone
//
// Pas de SMS : aucun fournisseur n'est configuré (Resend ne fait que l'e-mail).

const P = require('./paiement');
const BQ = require('./boutique');
const MA = require('./mails-auto');
const RI = require('./retractation-info');
const REP = require('../../../reparation-data.js');

const SITE = P.SITE;
// Frais de diagnostic facturés quand le client refuse le devis complémentaire ;
// l'acompte déjà payé vient en déduction. Annoncés dans les conditions de prise en
// charge, la fiche, l'e-mail du devis et l'espace client.
const { FRAIS_DIAGNOSTIC_TTC } = REP.CONFIG;
const RESEND_FROM = 'AREPROG <contact@areprog.fr>';
const NOTIF_TO_EMAIL = 'contact@areprog.fr';

// Étapes d'une réparation, dans l'ordre. `option: true` : affichée seulement si le
// dossier y est passé. Après un refus du devis complémentaire, le dossier passe par
// `non_reparee` (retour sans réparation) au lieu de `reparation` → `prete`.
const ETAPES = [
  { k: 'enregistree', t: 'Demande enregistrée', d: 'Nous attendons votre colis.' },
  { k: 'recue', t: 'Pièce reçue', d: 'Votre boîtier est arrivé à l\'atelier.' },
  { k: 'diagnostic', t: 'Diagnostic en cours', d: 'Sauvegarde et tests du boîtier.' },
  { k: 'attente_accord', t: 'Devis complémentaire à valider', d: 'La panne dépasse le forfait : acceptez ou refusez le devis dans votre espace.', option: true },
  { k: 'reparation', t: 'Réparation en cours', d: 'Intervention sur la carte et essais.' },
  { k: 'non_reparee', t: 'Retour sans réparation', d: 'Le boîtier vous est renvoyé en l\'état.', option: true },
  { k: 'prete', t: 'Réparée, en attente de règlement', d: 'Réglez la facture en ligne : le boîtier repart dès le paiement.' },
  { k: 'expediee', t: 'Expédiée', d: 'Votre boîtier est en route.' },
];
const ANNULEE = { k: 'annulee', t: 'Dossier clos', d: 'Contactez-nous pour toute question.' };

// Étapes du dossier telles que le client les voit (barre d'avancement).
function etapesVisibles(etape, passees) {
  if (etape === 'annulee') return [...ETAPES.filter((e) => passees[e.k]), ANNULEE];
  const refus = etape === 'non_reparee' || (passees.non_reparee && etape === 'expediee' && !passees.reparation);
  return ETAPES.filter((e) => {
    if (refus) return e.k !== 'reparation' && e.k !== 'prete' && (!e.option || passees[e.k] || e.k === etape);
    if (e.k === 'non_reparee') return false;
    return !e.option || passees[e.k] || e.k === etape;
  });
}

function libelleEtape(lead, etape) {
  if (lead.source === 'boutique') {
    const b = (lead.reparation && lead.reparation.boutique) || {};
    const liste = BQ.ETAPES[b.option === 'clonage' ? 'clonage' : 'vierge'];
    return liste.find((e) => e.k === etape) || (etape === 'annulee' ? BQ.ANNULEE : null);
  }
  return ETAPES.find((e) => e.k === etape) || (etape === 'annulee' ? ANNULEE : null);
}

const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (n) => P.round2(n).toFixed(2).replace('.', ',') + ' €';
const STYLE = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55';
const bouton = (href, txt, couleur) => `<a href="${href}" style="display:inline-block;background:${couleur || '#0d5baf'};color:#fff;text-decoration:none;padding:11px 20px;border-radius:6px;font-weight:bold">${txt}</a>`;

// E-mails de suivi : interrupteur + journal dans la gestion (onglet Mails auto).
async function envoyerMail({ to, subject, html, replyTo, attachments, ref }) {
  if (!to) return { envoye: false };
  return MA.envoyer('reparation-etape-client', { to, subject, html, attachments, replyTo: replyTo || NOTIF_TO_EMAIL, ref });
}

// ── Factures du dossier ─────────────────────────────────────────────────
async function facturesDossier(db, leadId) {
  const snap = await db.collection('docs').where('demandeRef', '==', 'leads:' + leadId).get();
  return snap.docs.map((x) => x.data()).filter((d) => d.type === 'facture' && d.statut !== 'annulé');
}

// Reste dû total du dossier. `aucune` : aucune facture émise.
async function soldeDossier(db, leadId) {
  const f = await facturesDossier(db, leadId);
  return { reste: P.round2(f.reduce((s, d) => s + P.resteDu(d), 0)), aucune: !f.length, factures: f };
}

// Le retour d'un dossier exige-t-il encore un paiement ? → message d'erreur ou ''.
// Réparation réparée : au moins une facture, entièrement réglée. Retour sans
// réparation ou commande de la boutique : les factures émises doivent être réglées.
async function blocageRetour(db, leadId, lead) {
  const r = lead.reparation || {};
  // Pros facturés en fin de mois (réparation) ou payés à 30 jours (boutique) : le
  // retour part sans attendre le règlement.
  if (r.factureMensuelle || (r.boutique && r.boutique.paiementMode === '30j')) return null;
  const s = await soldeDossier(db, leadId);
  if (s.reste > 0) return { message: `Solde non réglé : ${eur(s.reste)} restent dus sur ${s.factures.length > 1 ? 'les factures' : 'la facture'} du dossier.`, reste: s.reste };
  if (s.aucune && lead.source === 'reparation' && r.etape !== 'non_reparee' && r.etape !== 'annulee') {
    return { message: 'Aucune facture sur ce dossier : créez-la et faites-la régler avant l\'étiquette retour.', reste: 0, aucune: true };
  }
  return null;
}

// ── Facture de diagnostic (devis complémentaire refusé) ─────────────────
// Facture « créée » de FRAIS_DIAGNOSTIC_TTC, liée au dossier (demandeRef) : elle s'affiche
// dans l'espace client avec son bouton Payer. L'acompte payé sur le devis initial y est
// transféré (retiré du devis, qui est annulé : le forfait ne sera pas réalisé), pour ne
// jamais être compté deux fois. Idempotent via `reparation.factureDiagnostic`.
async function creerFactureDiagnostic(db, leadId) {
  const leadRef = db.collection('leads').doc(String(leadId));
  const snap = await leadRef.get();
  if (!snap.exists) return null;
  const lead = snap.data();
  const r = lead.reparation || {};
  if (r.factureDiagnostic && r.factureDiagnostic.id) return { deja: true, ...r.factureDiagnostic };
  const docsSnap = await db.collection('docs').get();
  const docs = docsSnap.docs.map((x) => x.data()).filter((d) => d && d.id != null);
  const cl = await BQ.clientPour(db, lead);
  const taux = BQ.TVA_RATE;
  const ht = Math.round(FRAIS_DIAGNOSTIC_TTC / (1 + taux / 100) * 10000) / 10000;
  const id = Date.now();
  const v = lead.vehicle || {};
  // Acompte du devis initial (payé en ligne ou à la main) → transféré sur cette facture.
  const devisInitial = r.acompte && r.acompte.devisId ? docs.find((d) => String(d.id) === String(r.acompte.devisId))
    : docs.find((d) => d.type === 'devis' && d.demandeRef === 'leads:' + leadId && !d.complementDe && d.statut !== 'annulé');
  const acompte = devisInitial && devisInitial.acompte && devisInitial.acompte.recu
    ? { ...devisInitial.acompte, note: `Acompte versé sur le devis ${devisInitial.num || ''}`.trim(), ttc: FRAIS_DIAGNOSTIC_TTC,
      solde: Math.max(0, P.round2(FRAIS_DIAGNOSTIC_TTC - (Number(devisInitial.acompte.montant) || 0))) }
    : null;
  const doc = {
    id, type: 'facture', num: BQ.genNum('FAC', docs), date: BQ.todayParis(), ech: BQ.todayParis(), statut: 'créé',
    cn: cl.nom, ca: cl.adr || '', cv: cl.ville || '', ct: cl.tel || '', ce: cl.email || (r.contact || {}).email || '', csiret: cl.siret || '', ctva: cl.tvaIntra || '',
    vm: v.brand || '', vmo: v.model || '', vmot: v.engine || '', van: v.year || '', vim: '', vkm: '',
    lines: [{ id: id + 0.1, label: 'FRAIS DE DIAGNOSTIC — ' + (r.boitierNom || 'boîtier électronique'), qte: 1, pu: ht, ref: '', remise: 0, remiseType: 'pct',
      desc: `Dossier ${lead.dossier || ''} · devis complémentaire refusé, retour du boîtier sans réparation` }],
    gains: null, customGains: [], declare: true, tvaRate: taux,
    htBrut: ht, remiseLignes: 0, remiseGlobale: { type: 'none', val: 0, montant: 0 }, remiseTotale: 0,
    ht, tva: ht * taux / 100, ttc: FRAIS_DIAGNOSTIC_TTC,
    notes: `Dossier ${lead.dossier || ''} : devis complémentaire refusé, boîtier renvoyé sans réparation.`
      + (acompte ? ` Acompte de ${eur(acompte.montant)} déduit.` : ''),
    nint: 'Facture créée automatiquement au refus du devis complémentaire (espace client).',
    acompte, paiements: [], motif: '', delai: '', sigclient: false, accordUsage: null,
    demandeRef: 'leads:' + leadId, source: 'reparation',
  };
  if (P.resteDu(doc) <= 0) doc.statut = 'payé';
  doc.payToken = P.nouveauJeton();
  await db.collection('docs').doc(String(id)).set(doc);
  if (devisInitial && devisInitial.statut !== 'annulé') {
    const maj = { statut: 'annulé', motifAnnulation: `Devis complémentaire refusé : facture de diagnostic ${doc.num}` };
    if (acompte) { maj.acompte = null; maj.acompteTransfere = { factureId: id, num: doc.num, montant: acompte.montant }; }
    await db.collection('docs').doc(String(devisInitial.id)).update(maj);
  }
  const info = { id, num: doc.num, ttc: FRAIS_DIAGNOSTIC_TTC, acompte: acompte ? acompte.montant : 0, trop: acompte ? Math.max(0, P.round2(acompte.montant - FRAIS_DIAGNOSTIC_TTC)) : 0 };
  await leadRef.update({ 'reparation.factureDiagnostic': info });
  return info;
}

// ── Devis complémentaire ────────────────────────────────────────────────
// Lignes du devis telles que le client les voit (libellé, quantité, total HT).
function lignesDevis(d) {
  return (d.lines || []).filter((l) => l.label).map((l) => {
    const brut = (Number(l.pu) || 0) * (Number(l.qte) || 1);
    const remise = l.remiseType === 'eur' ? Number(l.remise) || 0 : brut * (Number(l.remise) || 0) / 100;
    return { label: String(l.label).slice(0, 160), desc: String(l.desc || '').slice(0, 300), qte: Number(l.qte) || 1, ht: P.round2(brut - remise) };
  });
}

async function devisComplement(db, r) {
  const c = r && r.complement;
  if (!c || !c.devisId) return null;
  const snap = await db.collection('docs').doc(String(c.devisId)).get();
  if (!snap.exists) return null;
  const d = snap.data();
  return { num: d.num || c.devisNum || '', lignes: lignesDevis(d), ht: P.round2(d.ht), tva: P.round2(d.tva), ttc: P.round2(d.ttc), statutDevis: d.statut };
}

// Ce que le client voit du devis complémentaire : à valider tant que le dossier attend
// son accord, puis sa réponse. Ni un brouillon, ni un devis retiré (dossier avancé ou
// remis en diagnostic sans réponse).
function complementVisible(r) {
  const c = r && r.complement;
  if (!c) return null;
  if (c.statut === 'accepte' || c.statut === 'refuse') return c;
  return c.statut === 'propose' && r.etape === 'attente_accord' ? c : null;
}

// Réponse donnée par téléphone : l'atelier fait passer le dossier de « devis à valider » à
// « réparation » (accord) ou « retour sans réparation » (refus). On la note comme une réponse
// en ligne, sinon le devis n'est jamais facturé ; revenir en attente d'accord l'efface.
// Même règle dans la gestion (reponseComplement). → { champs, devisId, statutDevis } ou null.
function reponseAtelier(lead, etape, le) {
  const r = (lead && lead.reparation) || {}, c = r.complement;
  if (!c) return null;
  const noter = (statut, statutDevis, par) => ({
    champs: { 'reparation.complement.statut': statut, 'reparation.complement.reponduLe': par ? le : null, 'reparation.complement.par': par },
    devisId: c.devisId || null, statutDevis,
  });
  if (etape === 'attente_accord') return c.par === 'atelier' ? noter('propose', 'envoyé', null) : null;
  if (c.statut !== 'propose' || r.etape !== 'attente_accord') return null;
  if (etape === 'reparation' || etape === 'prete') return noter('accepte', 'accepté', 'atelier');
  return etape === 'non_reparee' ? noter('refuse', 'annulé', 'atelier') : null;
}

function tableauDevis(dv) {
  return '<table style="font-size:14px;border-collapse:collapse;width:100%;margin:8px 0 14px">'
    + dv.lignes.map((l) => `<tr><td style="padding:6px 10px 6px 0;border-bottom:1px solid #e5e7eb">${escape(l.label)}${l.qte !== 1 ? ' × ' + l.qte : ''}${l.desc ? `<br><span style="color:#666;font-size:12.5px">${escape(l.desc)}</span>` : ''}</td><td style="padding:6px 0;border-bottom:1px solid #e5e7eb;text-align:right;white-space:nowrap">${escape(eur(l.ht))} HT</td></tr>`).join('')
    + `<tr><td style="padding:8px 10px 0 0;text-align:right;color:#666">Total HT</td><td style="padding:8px 0 0;text-align:right">${escape(eur(dv.ht))}</td></tr>`
    + `<tr><td style="padding:2px 10px 0 0;text-align:right;color:#666">TVA</td><td style="padding:2px 0 0;text-align:right">${escape(eur(dv.tva))}</td></tr>`
    + `<tr><td style="padding:2px 10px 0 0;text-align:right"><strong>Total TTC</strong></td><td style="padding:2px 0 0;text-align:right"><strong>${escape(eur(dv.ttc))}</strong></td></tr>`
    + '</table>';
}

// Une facture payée en ligne avant que l'atelier ne l'envoie n'était jamais remise au client.
const ouFacture = (s) => (s.factures.length ? `<p>${s.factures.length > 1 ? 'Vos factures sont' : 'Votre facture est'} à télécharger dans votre espace client.</p>` : '');

// ── E-mail de suivi ─────────────────────────────────────────────────────
// Étapes sans e-mail : la création du dossier et le paiement d'une commande ont déjà le leur.
const SANS_MAIL = ['enregistree', 'attente_paiement', 'payee'];

async function contenuMail(db, leadId, lead, etape) {
  const r = lead.reparation || {};
  const ct = r.contact || {};
  const btq = lead.source === 'boutique';
  const e = libelleEtape(lead, etape);
  if (!e) return null;
  const lienEspace = `${SITE}/reparation/compte?dossier=${encodeURIComponent(lead.dossier || '')}`;
  const objet = btq ? 'commande' : 'réparation';
  let corps = '', sujet = `${e.t} — ${btq ? 'commande' : 'dossier'} ${lead.dossier}`, cta = bouton(lienEspace, btq ? 'Suivre ma commande' : 'Suivre ma réparation');

  // Travail non demandé avant la fin du délai de rétractation : il attend.
  const fin = r.debutImmediat === false ? RI.finDelaiDossier(lead) : null;
  if (etape === 'recue' && !btq && fin && fin > Date.now()) {
    corps = `<p>Votre boîtier est bien arrivé à l'atelier. Le diagnostic démarre après votre délai de rétractation, soit après le <strong>${fin.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' })}</strong>. Pour commencer plus tôt, répondez à cet e-mail : « Je demande que le travail commence sans attendre la fin du délai de rétractation. »</p>`;
  } else if (etape === 'recue') {
    corps = btq ? '<p>Votre calculateur d\'origine est bien arrivé à l\'atelier. Nous lançons le clonage.</p>'
      : `<p>Votre boîtier est bien arrivé à l'atelier${r.envoi === 'atelier' ? '' : ' en bon état'}. Le diagnostic démarre : vous êtes prévenu par e-mail à chaque étape.</p>`;
  } else if (etape === 'diagnostic') {
    corps = '<p>Nous sauvegardons les données de votre boîtier et le testons sur banc. Si la panne dépasse le forfait annoncé, vous recevez un devis complémentaire <strong>avant toute intervention</strong> : rien n\'est fait sans votre accord.</p>';
  } else if (etape === 'attente_accord') {
    const dv = await devisComplement(db, r);
    sujet = `Devis complémentaire à valider — dossier ${lead.dossier}`;
    corps = '<p>Le diagnostic est terminé : votre boîtier demande plus que le forfait de réparation (panne plus étendue, ou échange standard s\'il n\'est pas réparable). Voici le devis complémentaire'
      + (dv && dv.num ? ` <strong>${escape(dv.num)}</strong>` : '') + ' :</p>'
      + (dv ? tableauDevis(dv) : '')
      + '<p>Dans votre espace client, vous pouvez :</p><ul style="padding-left:18px;margin:0 0 12px">'
      + '<li><strong>accepter</strong> le devis : nous lançons le travail aussitôt ;</li>'
      + '<li>ou le <strong>refuser</strong> : votre boîtier vous est renvoyé <strong>sans réparation</strong>, en l\'état. '
      + `Vous ne réglez alors que les frais de diagnostic : <strong>${escape(eur(FRAIS_DIAGNOSTIC_TTC))} TTC</strong>, acompte déduit.</li></ul>`;
    cta = bouton(lienEspace, 'Répondre au devis', '#0b7a52');
  } else if (etape === 'reparation') {
    const c = r.complement;
    corps = c && c.statut === 'accepte'
      ? '<p>Merci pour votre accord sur le devis complémentaire. La réparation est en cours : intervention sur la carte puis essais sur banc.</p>'
      // Devis soumis mais sans réponse notée : on ne dit surtout pas que la panne entre dans le forfait.
      : c && c.statut === 'propose' ? '<p>La réparation est en cours : intervention sur la carte puis essais sur banc.</p>'
      : '<p>Le diagnostic est fait et la panne entre dans le forfait : la réparation est en cours (intervention sur la carte puis essais sur banc).</p>';
  } else if (etape === 'non_reparee' && r.retractation) {
    corps = '<p>Suite à votre rétractation, votre boîtier vous est renvoyé <strong>sans réparation</strong>, dans l\'état où nous l\'avons reçu.</p>'
      + '<p>Les sommes que vous avez versées vous sont remboursées sous 14 jours à compter de votre rétractation, moins la part de travail déjà réalisée si vous aviez demandé de commencer tout de suite.</p>';
  } else if (etape === 'non_reparee') {
    const s = await soldeDossier(db, leadId);
    const liens = [];
    if (P.actif()) for (const f of s.factures) if (P.resteDu(f) > 0) liens.push({ f, url: await P.assurerLien(db, f) });
    const fd = r.factureDiagnostic;
    // Sans devis refusé, c'est l'atelier qui rend le boîtier : irréparable, sans échange possible.
    const refuse = r.complement && r.complement.statut === 'refuse';
    corps = (refuse
      ? '<p>Vous avez choisi de ne pas faire réaliser le devis complémentaire : votre boîtier vous est renvoyé <strong>sans réparation</strong>, dans l\'état où nous l\'avons reçu.</p>'
      : '<p>Après diagnostic, votre boîtier n\'a pas pu être réparé : il vous est renvoyé dans l\'état où nous l\'avons reçu.</p>')
      + (fd ? `<p>Seuls les <strong>frais de diagnostic (${escape(eur(fd.ttc))} TTC)</strong> sont facturés${fd.acompte ? `, acompte de ${escape(eur(fd.acompte))} déduit` : ''}.</p>`
        : s.aucune ? `<p>Comme prévu dans nos conditions, seuls les <strong>frais de diagnostic (${escape(eur(FRAIS_DIAGNOSTIC_TTC))} TTC)</strong> restent dus, acompte déduit.</p>` : '')
      + (s.reste > 0 ? `<p>Reste à régler avant le retour : <strong>${escape(eur(s.reste))}</strong>. Le boîtier repart en envoi suivi dès le paiement.</p>`
          + liens.map((x) => `<p>${bouton(x.url, `Payer ${escape(eur(P.resteDu(x.f)))} par carte`, '#0b7a52')} <span style="color:#666;font-size:12.5px">facture ${escape(x.f.num || '')}</span></p>`).join('')
        // Sans facture (refus par téléphone), les frais de diagnostic annoncés restent dus : ne pas écrire « rien à régler ».
        : `<p>${s.aucune ? 'Nous' : 'Rien à régler : nous'} préparons le colis retour, vous recevez le n° de suivi dès l'expédition.</p>`)
      + ouFacture(s);
  } else if (etape === 'prete' && !btq) {
    const s = await soldeDossier(db, leadId);
    const liens = [];
    if (P.actif()) {
      for (const f of s.factures) if (P.resteDu(f) > 0) liens.push({ f, url: await P.assurerLien(db, f) });
    }
    corps = '<p>Bonne nouvelle : <strong>votre boîtier est réparé</strong> et a passé les essais sur banc.</p>'
      + (r.factureMensuelle
        ? `<p>La réparation est reportée sur votre <strong>facture groupée de fin de mois</strong>. ${r.envoi === 'atelier' ? 'Nous vous appelons pour le retrait à l\'atelier.' : 'Le boîtier repart très vite en envoi suivi.'}</p>`
        : s.reste > 0
        ? `<p>Reste à régler : <strong>${escape(eur(s.reste))}</strong>. ${r.envoi === 'atelier' ? 'Vous pouvez régler en ligne ou à l\'atelier, au retrait.' : 'Le boîtier repart en envoi suivi <strong>dès le règlement</strong> : l\'étiquette retour est créée automatiquement au paiement.'}</p>`
          + liens.map((x) => `<p>${bouton(x.url, `Payer ${escape(eur(P.resteDu(x.f)))} par carte`, '#0b7a52')} <span style="color:#666;font-size:12.5px">facture ${escape(x.f.num || '')}</span></p>`).join('')
        : s.aucune ? '<p>La facture vous parvient très vite ; le boîtier repart dès son règlement.</p>'
        : `<p>Votre facture est réglée : ${r.envoi === 'atelier' ? 'nous vous appelons pour le retrait à l\'atelier.' : 'le boîtier repart très vite en envoi suivi.'}</p>`)
      + (r.factureMensuelle ? '' : ouFacture(s));
  } else if (etape === 'prete' && btq) {
    corps = '<p>Le clonage est terminé. Réglez la facture du clonage depuis votre espace client : vos deux calculateurs repartent dès le paiement.</p>';
  } else if (etape === 'preparation') {
    corps = '<p>Votre calculateur est compatible avec vos références : nous le contrôlons et l\'emballons.</p>';
  } else if (etape === 'clonage') {
    corps = '<p>Nous lisons les données de votre calculateur d\'origine pour les écrire sur le calculateur d\'occasion.</p>';
  } else if (etape === 'expediee') {
    const retrait = btq ? (r.boutique || {}).livraison === 'retrait' : r.envoi === 'atelier';
    const url = r.colis && /^https:\/\//.test(r.colis.suiviUrl || '') ? r.colis.suiviUrl : '';
    sujet = retrait ? `${btq ? 'Commande' : 'Dossier'} ${lead.dossier} remis` : `${btq ? 'Votre commande' : 'Votre boîtier'} est en route — ${lead.dossier}`;
    corps = retrait ? `<p>${btq ? 'Votre commande vous a été remise' : 'Votre boîtier vous a été rendu'} à l'atelier. Merci de votre confiance !</p>`
      : `<p>${btq ? 'Votre colis' : 'Votre boîtier'} vient de partir en envoi suivi${r.colis && r.colis.transporteur ? ` (${escape(r.colis.transporteur)})` : ''}.</p>`
        + (r.suiviColis ? `<p>N° de suivi : <strong>${escape(r.suiviColis)}</strong>${url ? ` — <a href="${escape(url)}">suivre le colis</a>` : ''}</p>` : '')
        + (btq ? '' : '<p><strong>Au remontage</strong> : batterie débranchée pendant le branchement du boîtier, puis effacez les codes défaut. Un souci ? Appelez-nous avant toute autre manipulation.</p>');
  } else if (etape === 'annulee') {
    corps = `<p>Votre ${objet} ${escape(lead.dossier)} est close. Pour toute question, répondez simplement à cet e-mail.</p>`;
  } else {
    corps = `<p>${escape(e.d)}</p>`;
  }

  const html = `<div style="${STYLE}"><p>Bonjour ${escape(ct.prenom || '')},</p>`
    + `<p style="margin:0 0 6px;color:#666;font-size:13px">${btq ? 'Commande' : 'Dossier'} ${escape(lead.dossier)} · ${escape(r.boitierNom || '')}</p>`
    + `<p style="margin:0 0 14px;font-size:17px"><strong>${escape(e.t)}</strong></p>`
    + corps
    + `<p style="margin-top:18px">${cta}</p>`
    + '<p style="color:#666;font-size:13px;margin-top:20px">Une question ? Répondez à cet e-mail ou appelez le <a href="tel:+33667924630">06 67 92 46 30</a>.<br><strong>AREPROG</strong> — Réparation électronique automobile · Biarritz</p></div>';
  return { sujet, html, to: ct.email || lead.email };
}

// Envoie l'e-mail de l'étape en cours (ou `o.etape` si c'est bien l'étape en cours).
// → { envoye: bool, raison?: string }
async function notifierEtape(db, leadId, o) {
  o = o || {};
  const ref = db.collection('leads').doc(String(leadId));
  const snap = await ref.get();
  if (!snap.exists) return { envoye: false, raison: 'dossier introuvable' };
  const lead = snap.data();
  const r = lead.reparation;
  // Commandes de la boutique : e-mails d'étape propres (_lib/mails-boutique.js).
  if (lead.source === 'boutique') return require('./mails-boutique').notifierEtape(db, leadId, { etape: o.etape, force: !!o.forcer });
  if (!r || lead.source !== 'reparation') return { envoye: false, raison: 'pas un dossier' };
  const etape = r.etape || 'enregistree';
  if (o.etape && o.etape !== etape) return { envoye: false, raison: 'étape changée depuis' };
  if (SANS_MAIL.indexOf(etape) >= 0) return { envoye: false, raison: 'pas d\'e-mail pour cette étape' };
  const passages = (lead.etapes || []).filter((e) => e.etape === etape).length || 1;
  const deja = Number((r.notifs || {})[etape]) || 0;
  if (deja >= passages && !o.forcer) return { envoye: false, raison: 'déjà envoyé' };
  const m = await contenuMail(db, leadId, lead, etape);
  if (!m || !m.to) return { envoye: false, raison: 'pas d\'adresse e-mail' };
  // Réserve l'envoi avant d'envoyer : deux appels simultanés n'envoient qu'un e-mail.
  const reserve = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const n = Number((((s.data() || {}).reparation || {}).notifs || {})[etape]) || 0;
    if (n >= passages && !o.forcer) return false;
    tx.update(ref, { ['reparation.notifs.' + etape]: passages });
    return true;
  });
  if (!reserve) return { envoye: false, raison: 'déjà envoyé' };
  try {
    const r = await envoyerMail({ to: m.to, subject: m.sujet, html: m.html, ref: lead.dossier });
    if (r.desactive) return { envoye: false, raison: 'désactivé dans Mails auto' };
    if (!r.envoye) throw new Error('RESEND_API_KEY absente');
    await ref.update({ 'reparation.dernierMail': { etape, at: new Date().toISOString(), sujet: m.sujet } });
    return { envoye: true, etape };
  } catch (e) {
    await ref.update({ ['reparation.notifs.' + etape]: deja }).catch(() => {});
    throw e;
  }
}

module.exports = {
  FRAIS_DIAGNOSTIC_TTC, creerFactureDiagnostic,
  ETAPES, ANNULEE, SANS_MAIL, etapesVisibles, libelleEtape, facturesDossier, soldeDossier, blocageRetour,
  lignesDevis, devisComplement, complementVisible, reponseAtelier, contenuMail, notifierEtape, envoyerMail, eur, escape,
};
