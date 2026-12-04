// Netlify Function — section Réparation de calculateurs (/reparation)
//
//   POST {action:'demande', …} → demande de prise en charge d'un boîtier :
//        enregistrée dans Firestore `leads` (source 'reparation', visible dans
//        l'onglet Demandes de gestion et via le connecteur Claude), n° de
//        dossier REP-AAMMJJ-XXXX, devis brouillon au tarif du catalogue
//        reparation-data.js (recalculé ici, jamais repris du navigateur),
//        fiche de prise en charge PDF renvoyée au navigateur et jointe aux
//        e-mails client et atelier.
//   POST {action:'pro', …}     → demande d'ouverture de compte professionnel
//        (lead source 'compte-pro', validée à la main par l'atelier).
//   GET  ?dossier=…&cp=…       → suivi public d'un dossier : renvoie l'étape
//        seulement si le code postal correspond (pas d'énumération possible
//        sans le code postal, et limité en débit).
//
// Env vars : FIREBASE_SERVICE_ACCOUNT (requis), RESEND_API_KEY, RESEND_FROM,
//            ADRESSE_ENVOI_CALCULATEUR (adresse d'expédition des colis, hors
//            dépôt ; « \n » ou « | » entre les lignes).

const admin = require('firebase-admin');
const { checkRateLimit } = require('../_lib/rate-limit');
const { buildFiche } = require('./fiche');
const REP = require('../../../reparation-data.js');

const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];
const RESEND_FROM = 'AREPROG <contact@areprog.fr>';
const NOTIF_TO_EMAIL = 'contact@areprog.fr';
const SITE = 'https://areprog.fr';

// Étapes du suivi, dans l'ordre. `reparation.etape` vaut l'une de ces clés ;
// l'atelier la fait avancer depuis l'onglet Demandes de gestion.
const ETAPES = [
  { k: 'enregistree', t: 'Demande enregistrée', d: 'Nous attendons votre colis.' },
  { k: 'recue', t: 'Pièce reçue', d: 'Votre boîtier est arrivé à l\'atelier.' },
  { k: 'diagnostic', t: 'Diagnostic en cours', d: 'Sauvegarde et tests du boîtier.' },
  { k: 'attente_accord', t: 'Devis en attente de votre accord', d: 'La panne dépasse le forfait : un devis vous a été envoyé.', option: true },
  { k: 'reparation', t: 'Réparation en cours', d: 'Intervention sur la carte et essais.' },
  { k: 'prete', t: 'Réparée, en attente de règlement', d: 'La facture vous a été envoyée.' },
  { k: 'expediee', t: 'Expédiée', d: 'Votre boîtier est en route.' },
];
const ANNULEE = { k: 'annulee', t: 'Dossier clos', d: 'Contactez-nous pour toute question.' };

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurée');
  admin.initializeApp({ credential: admin.credential.cert(typeof raw === 'string' ? JSON.parse(raw) : raw) });
}

const texte = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const emailValide = (e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);
const normCp = (s) => String(s || '').replace(/\s+/g, '').toUpperCase();
const normDossier = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, '');
const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const eur = (n) => n.toFixed(2).replace('.', ',') + ' €';

function numeroDossier() {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
  const p = (n) => String(n).padStart(2, '0');
  const alea = require('crypto').randomBytes(3).toString('hex').toUpperCase().slice(0, 4);
  return `REP-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${alea}`;
}

function adresseEnvoi() {
  const brut = (process.env.ADRESSE_ENVOI_CALCULATEUR || '').trim();
  return brut ? brut.split(/\\n|\n|\|/).map((l) => l.trim()).filter(Boolean) : [];
}

async function chargerTemplate() {
  try {
    const snap = await admin.firestore().collection('config').doc('template').get();
    return snap.exists ? (snap.data() || {}) : {};
  } catch (e) {
    console.warn('reparation : modèle de document introuvable —', e.message);
    return {};
  }
}

async function envoyerMail({ to, subject, html, attachments, replyTo }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) { console.warn('reparation : RESEND_API_KEY absente, e-mail ignoré'); return false; }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({ from: process.env.RESEND_FROM || RESEND_FROM, to: [to], reply_to: replyTo || NOTIF_TO_EMAIL, subject, html, attachments }),
  });
  if (!res.ok) throw new Error('Resend ' + res.status + ' : ' + (await res.text()).slice(0, 200));
  return true;
}

// ── E-mails ─────────────────────────────────────────────────────────────
function tableau(lignes) {
  return '<table style="font-size:14px;border-collapse:collapse;margin:8px 0 18px">'
    + lignes.filter((l) => l[1]).map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#666;vertical-align:top">${escape(k)}</td><td style="padding:3px 0"><strong>${escape(v)}</strong></td></tr>`).join('')
    + '</table>';
}

function recapLignes(r, lead) {
  const v = lead.vehicle;
  return [
    ['N° de dossier', lead.dossier],
    ['Boîtier', r.boitierNom],
    ['Référence', r.ref],
    ['Véhicule', [v.brand, v.model, v.year && `(${v.year})`].filter(Boolean).join(' ')],
    ['Tarif', r.tarif ? (r.tarif.aPartirDe ? 'à partir de ' : '') + (r.profil === 'pro' ? eur(r.tarif.ht) + ' HT' : eur(r.tarif.ttc) + ' TTC') : 'Sur devis après diagnostic'],
    ['Formule', r.envoi === 'postal' ? 'Envoi du colis' : 'Dépôt à l\'atelier de Biarritz'],
  ];
}

function mailClient(lead) {
  const r = lead.reparation;
  const prenom = escape(r.contact.prenom);
  const suivi = `${SITE}/reparation/suivi?dossier=${encodeURIComponent(lead.dossier)}`;
  let suite;
  if (r.envoi === 'postal') {
    const adr = adresseEnvoi();
    suite = '<h3 style="font-size:16px;margin:18px 0 6px">1. Préparez le colis</h3>'
      + '<ul style="padding-left:18px;margin:0 0 12px">'
      + '<li><strong>N\'ouvrez pas le boîtier</strong> : envoyez-le tel quel, connecteurs propres.</li>'
      + '<li>Placez-le dans un sachet antistatique (ou un sac plastique), puis dans un carton rigide calé.</li>'
      + (r.instructions ? `<li>${escape(r.instructions)}</li>` : '')
      + `<li>Imprimez la <strong>fiche de prise en charge</strong> jointe et glissez-la dans le colis (à défaut, une feuille avec le n° <strong>${escape(lead.dossier)}</strong>, votre nom et votre téléphone).</li>`
      + '</ul>'
      + '<h3 style="font-size:16px;margin:18px 0 6px">2. Expédiez-le en envoi suivi à</h3>'
      + (adr.length
        ? '<div style="background:#f4f5f7;border-left:4px solid #0d5baf;padding:12px 16px;margin:10px 0 16px;font-size:15px;line-height:1.5">' + adr.map(escape).join('<br>') + '</div>'
        : '<p>L\'adresse d\'expédition vous est communiquée par e-mail ou SMS très rapidement.</p>')
      + '<h3 style="font-size:16px;margin:18px 0 6px">3. Nous nous occupons du reste</h3>'
      + `<p>${escape(REP.CONFIG.DELAI)}. Si la panne dépasse le forfait, vous recevez un devis avant toute intervention. `
      + 'Une fois la réparation faite, vous recevez la facture (virement ou carte bancaire par lien) et le boîtier repart en envoi suivi'
      + (REP.CONFIG.RETOUR_INCLUS ? ', retour compris' : '') + '.</p>';
  } else {
    suite = '<p>Nous vous appelons très vite pour fixer votre rendez-vous de dépôt à l\'atelier de Biarritz.</p>';
  }
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
    + `<p>Bonjour ${prenom},</p>`
    + '<p>Votre demande de <strong>prise en charge</strong> est bien enregistrée. Voici votre récapitulatif :</p>'
    + tableau(recapLignes(r, lead)) + suite
    + `<p style="margin-top:18px;background:#eef7f2;border-radius:8px;padding:12px 16px"><strong>Suivez votre dossier en ligne</strong> avec votre n° ${escape(lead.dossier)} et votre code postal : <a href="${suivi}">${SITE.replace('https://', '')}/reparation/suivi</a></p>`
    + '<p style="margin-top:20px">Une question ? Répondez simplement à cet e-mail ou appelez-nous au <a href="tel:+33667924630">06 67 92 46 30</a>.</p>'
    + '<p>À très vite,<br><strong>AREPROG</strong> — Réparation électronique automobile · Biarritz<br><a href="https://areprog.fr">areprog.fr</a></p>'
    + '</div>';
}

function mailAtelier(lead) {
  const r = lead.reparation;
  const c = r.contact;
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px">'
    + tableau([
      ...recapLignes(r, lead),
      ['Profil', r.profil === 'pro' ? `Pro — ${r.societe} (SIRET ${r.siret}${r.tva ? ', TVA ' + r.tva : ''})` : 'Particulier'],
      ['Nom', c.prenom + ' ' + c.nom], ['Téléphone', c.tel], ['E-mail', c.email],
      ['Adresse', `${c.adresse}, ${c.cp} ${c.ville}, ${c.pays}`],
      ['Retour', r.retour ? `${r.retour.nom}, ${r.retour.adresse}, ${r.retour.cp} ${r.retour.ville}` : ''],
      ['VIN', r.vin], ['Panne permanente', r.permanente], ['Codes défaut', r.codes], ['Symptômes', r.symptomes],
    ])
    + `<p>Mail client : ${lead.clientNotified ? 'envoyé' : '<strong>non envoyé</strong> — instructions à transmettre'}</p>`
    + '</div>';
}

// ── Actions ─────────────────────────────────────────────────────────────
async function demande(body, event) {
  const c = body.contact || {};
  const v = body.vehicule || {};
  const profil = body.profil === 'pro' ? 'pro' : 'part';
  const b = REP.trouver(texte(body.boitier, 80));
  const r = {
    profil,
    societe: profil === 'pro' ? texte(body.societe, 120) : '',
    siret: profil === 'pro' ? texte(body.siret, 20).replace(/\s/g, '') : '',
    tva: profil === 'pro' ? texte(body.tva, 20) : '',
    boitier: b ? b.slug : 'autre',
    boitierNom: b ? b.nom : 'Boîtier électronique (à identifier)',
    ref: texte(body.ref, 80),
    vin: texte(v.vin, 17).toUpperCase(),
    symptomes: texte(body.symptomes, 1500),
    codes: texte(body.codes, 300),
    permanente: ['oui', 'non'].includes(body.permanente) ? body.permanente : '',
    envoi: body.envoi === 'atelier' ? 'atelier' : 'postal',
    contact: {
      prenom: texte(c.prenom, 60), nom: texte(c.nom, 60), email: texte(c.email, 120), tel: texte(c.tel, 30),
      adresse: texte(c.adresse, 160), cp: texte(c.cp, 10), ville: texte(c.ville, 80), pays: texte(c.pays, 40) || 'France',
    },
    retour: null,
    tarif: b ? REP.tarif(b, profil) : null,
    instructions: b ? b.envoi : '',
    etape: 'enregistree',
  };
  if (r.envoi === 'postal' && body.retour && typeof body.retour === 'object') {
    const rt = body.retour;
    r.retour = { nom: texte(rt.nom, 120), adresse: texte(rt.adresse, 160), cp: texte(rt.cp, 10), ville: texte(rt.ville, 80) };
    if (!r.retour.nom || !r.retour.adresse || !r.retour.cp || !r.retour.ville) return { status: 400, body: { error: 'Adresse de retour incomplète' } };
  }

  const ct = r.contact;
  if (!ct.prenom || !ct.nom || !ct.tel || !ct.adresse || !ct.cp || !ct.ville) return { status: 400, body: { error: 'Coordonnées incomplètes' } };
  if (!emailValide(ct.email)) return { status: 400, body: { error: 'Adresse e-mail invalide' } };
  if (!texte(v.marque, 60) || !texte(v.modele, 80)) return { status: 400, body: { error: 'Marque et modèle du véhicule requis' } };
  if (!b && !r.ref) return { status: 400, body: { error: 'Indiquez la référence ou le nom du boîtier' } };
  if (profil === 'pro' && (!r.societe || !/^\d{14}$/.test(r.siret))) return { status: 400, body: { error: 'Raison sociale et SIRET (14 chiffres) requis pour un compte professionnel' } };
  if (body.cgv !== true) return { status: 400, body: { error: 'Merci d\'accepter les conditions de prise en charge' } };

  const dossier = numeroDossier();
  const ht = r.tarif ? r.tarif.ht : 0;
  const lead = {
    source: 'reparation',
    name: `${ct.prenom} ${ct.nom}`.trim() + (r.societe ? ` (${r.societe})` : ''),
    phone: ct.tel,
    email: ct.email,
    city: `${ct.cp} ${ct.ville}`,
    message: [r.symptomes, r.codes && 'Codes : ' + r.codes].filter(Boolean).join('\n'),
    vehicle: { brand: texte(v.marque, 60), model: texte(v.modele, 80), year: texte(v.annee, 10), engine: '', km: '', plate: '' },
    prestations: ['Réparation ' + r.boitierNom + (r.ref ? ' (réf. ' + r.ref + ')' : '')],
    status: 'nouveau',
    dossier,
    suiviCp: normCp(ct.cp),
    reparation: r,
    etapes: [{ etape: 'enregistree', at: new Date().toISOString() }],
    devisDraft: {
      lignes: [{
        label: 'FORFAIT RÉPARATION BOITIER ÉLECTRONIQUE — ' + r.boitierNom,
        qte: 1, pu: ht, ref: '', remise: 0, remiseType: 'pct',
        desc: [!ht && 'À tarifer', r.tarif && r.tarif.aPartirDe && 'prix de départ, à confirmer', `Dossier ${dossier}`, r.ref && `réf. ${r.ref}`, profil === 'pro' && `tarif pro −${REP.CONFIG.REMISE_PRO} %`].filter(Boolean).join(' · '),
      }],
      total: ht, aTarifer: ht ? 0 : 1,
    },
    page: texte(body.page, 200),
    userAgent: texte(event.headers['user-agent'], 200),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  const ref = await admin.firestore().collection('leads').add(lead);

  // La demande est en base : la suite (PDF, e-mails) ne doit jamais la
  // transformer en erreur côté visiteur.
  let pdf = null;
  try {
    const tpl = await chargerTemplate();
    pdf = await buildFiche({ ...r, dossier, vehicule: { marque: lead.vehicle.brand, modele: lead.vehicle.model, annee: lead.vehicle.year, vin: r.vin } }, tpl,
      { adresseEnvoi: adresseEnvoi(), retourInclus: REP.CONFIG.RETOUR_INCLUS });
  } catch (e) {
    console.error('reparation : fiche PDF échouée —', e.message);
  }
  const pj = pdf ? [{ filename: `prise-en-charge-${dossier}.pdf`, content: pdf }] : undefined;

  let clientNotified = false;
  try {
    clientNotified = await envoyerMail({ to: ct.email, subject: `Votre demande de prise en charge ${dossier}`, html: mailClient(lead), attachments: pj });
  } catch (e) { console.error('reparation : mail client échoué —', e.message); }
  lead.clientNotified = clientNotified;
  try {
    await envoyerMail({ to: NOTIF_TO_EMAIL, replyTo: ct.email, subject: `Réparation ${dossier} — ${r.boitierNom} — ${lead.name}`, html: mailAtelier(lead), attachments: pj });
  } catch (e) { console.error('reparation : notification atelier échouée —', e.message); }
  try { await ref.update({ clientNotified }); } catch (e) { console.warn('reparation : clientNotified non enregistré —', e.message); }

  return { status: 200, body: { ok: true, dossier, clientNotified, pdf } };
}

async function comptePro(body, event) {
  const p = {
    societe: texte(body.societe, 120), siret: texte(body.siret, 20).replace(/\s/g, ''), tva: texte(body.tva, 20),
    activite: texte(body.activite, 80), prenom: texte(body.prenom, 60), nom: texte(body.nom, 60),
    email: texte(body.email, 120), tel: texte(body.tel, 30), adresse: texte(body.adresse, 160),
    cp: texte(body.cp, 10), ville: texte(body.ville, 80), volume: texte(body.volume, 40), message: texte(body.message, 1500),
  };
  if (!p.societe || !/^\d{14}$/.test(p.siret)) return { status: 400, body: { error: 'Raison sociale et SIRET (14 chiffres) requis' } };
  if (!p.nom || !p.tel || !emailValide(p.email)) return { status: 400, body: { error: 'Nom, téléphone et e-mail valide requis' } };

  const lead = {
    source: 'compte-pro',
    name: `${p.prenom} ${p.nom}`.trim() + ` (${p.societe})`,
    phone: p.tel, email: p.email, city: [p.cp, p.ville].filter(Boolean).join(' '),
    message: [p.activite && 'Activité : ' + p.activite, p.volume && 'Volume estimé : ' + p.volume, p.message].filter(Boolean).join('\n'),
    vehicle: {}, prestations: ['Ouverture de compte professionnel — réparation de calculateurs'],
    status: 'nouveau', pro: p,
    page: texte(body.page, 200), userAgent: texte(event.headers['user-agent'], 200),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  await admin.firestore().collection('leads').add(lead);

  try {
    await envoyerMail({ to: NOTIF_TO_EMAIL, replyTo: p.email, subject: `Compte pro à valider — ${p.societe}`,
      html: '<div style="font-family:Arial,sans-serif;font-size:14px">' + tableau([
        ['Société', p.societe], ['SIRET', p.siret], ['TVA', p.tva], ['Activité', p.activite], ['Contact', `${p.prenom} ${p.nom}`],
        ['Téléphone', p.tel], ['E-mail', p.email], ['Adresse', [p.adresse, p.cp, p.ville].filter(Boolean).join(' ')], ['Volume', p.volume], ['Message', p.message],
      ]) + `<p>Vérifier le SIRET : <a href="https://annuaire-entreprises.data.gouv.fr/etablissement/${encodeURIComponent(p.siret)}">annuaire-entreprises.data.gouv.fr</a></p></div>` });
  } catch (e) { console.error('reparation : notification compte pro échouée —', e.message); }
  try {
    await envoyerMail({ to: p.email, subject: 'Votre demande de compte professionnel AREPROG',
      html: '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
        + `<p>Bonjour ${escape(p.prenom || p.nom)},</p>`
        + `<p>Merci pour votre demande d'ouverture de compte professionnel pour <strong>${escape(p.societe)}</strong>. Nous la vérifions et revenons vers vous sous 24 h ouvrées.</p>`
        + `<p>Vous pouvez déjà nous confier un boîtier : choisissez « Je suis professionnel » dans la <a href="${SITE}/reparation/demande?profil=pro">demande de prise en charge</a> et indiquez votre SIRET, le tarif pro HT s'applique.</p>`
        + '<p>À très vite,<br><strong>AREPROG</strong> — Réparation électronique automobile · Biarritz<br><a href="tel:+33667924630">06 67 92 46 30</a></p></div>' });
  } catch (e) { console.error('reparation : accusé compte pro échoué —', e.message); }

  return { status: 200, body: { ok: true } };
}

async function suivi(q) {
  const dossier = normDossier(q.dossier);
  const cp = normCp(q.cp);
  if (!/^REP-\d{6}-[0-9A-F]{4}$/.test(dossier) || !cp) return { status: 400, body: { error: 'N° de dossier (REP-…) et code postal requis' } };
  const snap = await admin.firestore().collection('leads').where('dossier', '==', dossier).limit(1).get();
  const doc = snap.empty ? null : snap.docs[0].data();
  if (!doc || doc.source !== 'reparation' || doc.suiviCp !== cp) {
    return { status: 404, body: { error: 'Aucun dossier ne correspond à ce numéro et ce code postal.' } };
  }
  const r = doc.reparation || {};
  const etape = r.etape || 'enregistree';
  const passees = {};
  (doc.etapes || []).forEach((e) => { passees[e.etape] = e.at; });
  // L'étape « devis en attente » n'apparaît que si le dossier y est passé.
  const liste = etape === 'annulee'
    ? [...ETAPES.filter((e) => passees[e.k]), ANNULEE]
    : ETAPES.filter((e) => !e.option || passees[e.k] || e.k === etape);
  return {
    status: 200,
    body: {
      ok: true, dossier, boitier: r.boitierNom || '', envoi: r.envoi || 'postal', etape,
      creeLe: doc.createdAt && doc.createdAt.toDate ? doc.createdAt.toDate().toISOString() : null,
      etapes: liste.map((e) => ({ k: e.k, titre: e.t, desc: e.d, at: passees[e.k] || null })),
      suiviColis: r.suiviColis || '',
    },
  };
}

exports.ETAPES = ETAPES;

exports.handler = async (event) => {
  const origin = event.headers.origin || event.headers.Origin || '';
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store',
  };
  const out = (status, body) => ({ statusCode: status, headers, body: JSON.stringify(body) });

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers, body: '' };
  if (!['GET', 'POST'].includes(event.httpMethod)) return out(405, { error: 'Method Not Allowed' });
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return out(403, { error: 'Origine non autorisée' });

  let body = {};
  if (event.httpMethod === 'POST') {
    try { body = JSON.parse(event.body || '{}'); } catch (e) { return out(400, { error: 'JSON invalide' }); }
    if (body.website) return out(200, { ok: true }); // champ leurre
  }

  try { initFirebase(); } catch (e) {
    console.error('reparation : Firebase non initialisé —', e.message);
    return out(500, { error: 'Configuration serveur invalide.' });
  }

  const db = admin.firestore();
  const bucket = event.httpMethod === 'GET' ? 'reparation-suivi' : 'reparation';
  const rl = await checkRateLimit(db, event, bucket, event.httpMethod === 'GET' ? { max: 20, windowMs: 10 * 60 * 1000 } : { max: 6, windowMs: 10 * 60 * 1000 });
  if (rl.limited) return out(429, { error: 'Trop de demandes depuis cette connexion. Merci de réessayer dans quelques minutes.' });

  try {
    let res;
    if (event.httpMethod === 'GET') res = await suivi(event.queryStringParameters || {});
    else if (body.action === 'pro') res = await comptePro(body, event);
    else if (body.action === 'demande') res = await demande(body, event);
    else res = { status: 400, body: { error: 'Action inconnue' } };
    return out(res.status, res.body);
  } catch (e) {
    console.error('reparation : erreur —', e.message);
    return out(500, { error: 'L\'enregistrement a échoué. Réessayez ou appelez-nous au 06 67 92 46 30.' });
  }
};
