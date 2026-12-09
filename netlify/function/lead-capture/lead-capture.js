// Netlify Function — enregistrement des demandes web
// POST /.netlify/functions/lead-capture
//
// Reçoit les demandes du formulaire de contact, du simulateur et de la page
// déblocage calculateur (/reprogrammation/deblocage-calculateur), les écrit dans
// Firestore avec le SDK admin (aucune règle publique à ouvrir), pré-calcule un
// brouillon de devis à partir du catalogue de prix, puis notifie par e-mail.
// La notification est optionnelle : un échec d'envoi ne doit jamais faire
// perdre la demande.
//
// Env vars (Netlify dashboard) :
//   FIREBASE_SERVICE_ACCOUNT : JSON du service account Firebase   (requis)
//   RESEND_API_KEY           : clé API Resend                     (requis pour l'e-mail)
//   RESEND_FROM              : adresse d'expédition vérifiée      (optionnel)
//   ADRESSE_ENVOI_CALCULATEUR: adresse postale où le client expédie son
//                              calculateur (déblocage) ; retours à la ligne
//                              en « \n » ou « | ». Gardée hors du dépôt
//                              (adresse personnelle). Absente : le mail de
//                              prise en charge annonce un envoi séparé.

const admin = require('firebase-admin');
const { checkRateLimit } = require('../_lib/rate-limit');

const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];

const RESEND_FROM  = 'AREPROG <contact@areprog.fr>';
const NOTIF_TO_EMAIL = 'contact@areprog.fr';

const MAX = { court: 120, moyen: 200, long: 2000 };

// ── Brouillon de devis : associe chaque prestation demandée à une ligne du
// catalogue (config/catalogue) quand le libellé correspond clairement. Les
// packs combinés sont volontairement exclus (tarif différent d'une simple
// somme) — l'admin les applique manuellement s'il le juge pertinent.
const PRESTATION_KEYWORDS = [
  { match: /stage\s*1\b/i, keywords: ['stage 1'] },
  { match: /stage\s*2\b/i, keywords: ['stage 2'] },
  { match: /e85/i, keywords: ['e85'] },
  { match: /optimisation.*consommation|consommation.*optimis/i, keywords: ['optimisation', 'consommation'] },
  { match: /\begr\b/i, keywords: ['egr'] },
  { match: /\bfap\b|\bdpf\b/i, keywords: ['fap'] },
  { match: /adblue/i, keywords: ['adblue'] },
  { match: /\bodis\b/i, keywords: ['odis'] },
  { match: /d[ée]blocage.*calculateur/i, keywords: ['deblocage'] },
];

function normaliserTexte(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function trouverItemCatalogue(prestation, catalogue) {
  const regle = PRESTATION_KEYWORDS.find(function (r) { return r.match.test(prestation); });
  if (!regle) return null;
  for (const groupe of catalogue) {
    if (/pack/i.test(groupe.g || '')) continue;
    for (const item of (groupe.items || [])) {
      const label = normaliserTexte(item.l);
      if (regle.keywords.every(function (k) { return label.includes(k); })) return item;
    }
  }
  return null;
}

async function chargerCatalogue() {
  try {
    const snap = await admin.firestore().collection('config').doc('catalogue').get();
    const cat = snap.exists ? snap.data().cat : null;
    return Array.isArray(cat) ? cat : [];
  } catch (e) {
    console.warn('lead-capture : catalogue introuvable —', e.message);
    return [];
  }
}

function construireDevisDraft(prestations, catalogue) {
  if (!catalogue.length || !prestations.length) return null;
  const lignes = [];
  let total = 0;
  let aTarifer = 0;
  prestations.forEach(function (p) {
    const item = trouverItemCatalogue(p, catalogue);
    if (item) {
      lignes.push({ label: item.l, qte: 1, pu: item.p, desc: '', ref: '', remise: 0, remiseType: 'pct' });
      total += item.p;
    } else {
      lignes.push({ label: p, qte: 1, pu: 0, desc: 'À tarifer', ref: '', remise: 0, remiseType: 'pct' });
      aTarifer++;
    }
  });
  if (!lignes.length) return null;
  return { lignes: lignes, total: total, aTarifer: aTarifer };
}

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurée');
  const creds = typeof raw === 'string' ? JSON.parse(raw) : raw;
  admin.initializeApp({ credential: admin.credential.cert(creds) });
}

function texte(valeur, maxLen) {
  if (typeof valeur !== 'string') return '';
  return valeur.trim().slice(0, maxLen);
}

// Le formulaire n'impose pas l'e-mail : on ne rejette que ce qui est renseigné
// et manifestement invalide.
function emailValide(e) {
  return !e || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);
}

// ── Déblocage calculateur (Korhex/Flex) : envoi postal ou dépôt atelier ──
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

// Pas plus de MAIL_CLIENT_MAX mails client par adresse destinataire et par
// 24 h (en plus de la limite par IP), via le même limiteur Firestore.
const MAIL_CLIENT_MAX = 3;
async function mailClientAutorise(db, email, bucket) {
  const faux = { headers: { 'x-nf-client-connection-ip': 'mail:' + String(email || '').toLowerCase() } };
  const rl = await checkRateLimit(db, faux, bucket, { max: MAIL_CLIENT_MAX, windowMs: 24 * 3600 * 1000 });
  return !rl.limited;
}

const MODES_DEBLOCAGE = { postal: 'Envoi postal du calculateur', atelier: "Dépôt du véhicule à l'atelier (Biarritz)" };

// N° de dossier lisible, à reporter sur le colis : DEB-AAMMJJ-XXXX.
function numeroDossier() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const alea = require('crypto').randomBytes(3).toString('hex').toUpperCase().slice(0, 4);
  return `DEB-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${alea}`;
}

function adresseEnvoi() {
  const brut = (process.env.ADRESSE_ENVOI_CALCULATEUR || '').trim();
  return brut ? brut.split(/\\n|\n|\|/).map(l => l.trim()).filter(Boolean) : [];
}

function mailClientDeblocage(lead) {
  const e = lead.ecu || {};
  const v = lead.vehicle || {};
  const vehicule = propre([v.brand, v.model, v.year && `(${v.year})`].filter(Boolean).join(' '), 80);
  const prenom = escape(propre((lead.name || '').split(' ')[0] || '', 40));
  const ligne = (label, valeur) => valeur
    ? `<tr><td style="padding:3px 14px 3px 0;color:#666">${label}</td><td style="padding:3px 0"><strong>${escape(valeur)}</strong></td></tr>`
    : '';
  const recap = '<table style="font-size:14px;border-collapse:collapse;margin:8px 0 18px">'
    + ligne('N° de dossier', lead.dossier)
    + ligne('Véhicule', vehicule)
    + ligne('Carburant', propre(v.fuel, 20))
    + ligne('Motorisation', propre(v.engine, 60))
    + ligne('Calculateur', propre(e.ref, 60))
    + ligne('N° Bosch / pièce', propre(e.numero, 60))
    + ligne('Formule', MODES_DEBLOCAGE[e.mode])
    + '</table>';

  let suite;
  if (e.mode === 'postal') {
    const adr = adresseEnvoi();
    const blocAdresse = adr.length
      ? '<div style="background:#f4f5f7;border-left:4px solid #0d5baf;padding:12px 16px;margin:10px 0 16px;font-size:15px;line-height:1.5">'
        + adr.map(escape).join('<br>') + '</div>'
      : "<p>L'adresse d'expédition vous est communiquée par e-mail ou SMS avec notre confirmation de compatibilité.</p>";
    suite = '<h3 style="font-size:16px;margin:18px 0 6px">1. Attendez notre feu vert</h3>'
      + '<p>Nous vérifions la compatibilité de votre référence de calculateur et vous confirmons le tarif <strong>sous 24 h ouvrées</strong>. '
      + "Merci d'attendre cette confirmation avant d'expédier le calculateur.</p>"
      + `<h3 style="font-size:16px;margin:18px 0 6px">2. Adresse d'expédition</h3>` + blocAdresse
      + '<h3 style="font-size:16px;margin:18px 0 6px">3. Emballage</h3>'
      + '<ul style="padding-left:18px;margin:0 0 12px">'
      + "<li><strong>N'ouvrez pas le calculateur</strong> : envoyez-le tel quel, boîtier fermé, connecteurs propres.</li>"
      + '<li>Placez-le dans un sachet antistatique (ou un sac plastique), puis dans un carton rigide calé avec du papier bulle.</li>'
      + `<li>Glissez dans le colis une feuille avec votre <strong>n° de dossier ${escape(lead.dossier)}</strong>, votre nom et votre téléphone.</li>`
      + "<li>Expédiez en envoi <strong>suivi et assuré</strong> (Colissimo suivi ou équivalent) et transmettez-nous le numéro de suivi.</li>"
      + '</ul>'
      + '<h3 style="font-size:16px;margin:18px 0 6px">4. Retour</h3>'
      + "<p>Dès réception, le calculateur est sauvegardé (lecture complète Flash + EEPROM) puis débloqué, et vous est <strong>réexpédié en Chronopost dans les 2 h suivant sa réception</strong> à l'atelier "
      + '(réception aux jours et heures d\'ouverture). <strong>Le retour est offert</strong>, et vos frais d\'envoi aller vous sont remboursés sur présentation de la facture d\'expédition.</p>';
  } else {
    suite = '<p>Nous vérifions la compatibilité de votre référence de calculateur et vous recontactons <strong>sous 24 h ouvrées</strong> '
      + "pour fixer un rendez-vous à l'atelier de Biarritz et vous confirmer le tarif.</p>";
  }

  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1c1f;max-width:600px;line-height:1.55">'
    + `<p>Bonjour${prenom ? ' ' + prenom : ''},</p>`
    + '<p>Nous avons bien reçu votre demande de <strong>déblocage de calculateur</strong>. Voici votre récapitulatif :</p>'
    + recap + suite
    + "<p style=\"margin-top:20px\">Une question ? Répondez simplement à cet e-mail ou appelez-nous au <a href=\"tel:+33667924630\">06 67 92 46 30</a> "
    + '(<a href="https://wa.me/33667924630">WhatsApp</a>).</p>'
    + "<p>À très vite,<br><strong>AREPROG</strong> — Diagnostic & reprogrammation · Biarritz<br><a href=\"https://areprog.fr\">areprog.fr</a></p>"
    + '</div>';
}

// Accusé de réception au client : il garde son n° de dossier et, en envoi
// postal, les instructions d'expédition. Comme la notification interne, un
// échec ne doit jamais faire perdre la demande.
async function mailPriseEnCharge(lead) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !lead.email) return false;
  if (lead.ecu && lead.ecu.mode === 'postal' && !adresseEnvoi().length) {
    console.warn('lead-capture : ADRESSE_ENVOI_CALCULATEUR absente — mail de prise en charge sans adresse');
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || RESEND_FROM,
      to: [lead.email],
      reply_to: NOTIF_TO_EMAIL,
      subject: `Prise en charge de votre calculateur — dossier ${lead.dossier}`,
      html: mailClientDeblocage(lead),
    }),
  });
  if (!res.ok) throw new Error('Resend ' + res.status + ' : ' + (await res.text()).slice(0, 200));
  return true;
}

const SOURCE_TEXTE = { contact: 'Formulaire de contact', simulateur: 'Simulateur', deblocage: 'Déblocage calculateur' };

function resumeHtml(lead) {
  const l = (label, valeur) => valeur
    ? `<tr><td style="padding:4px 12px 4px 0;color:#666">${label}</td><td style="padding:4px 0"><strong>${escape(valeur)}</strong></td></tr>`
    : '';
  const v = lead.vehicle || {};
  const vehicule = [v.brand, v.model, v.year && `(${v.year})`].filter(Boolean).join(' ');
  const e = lead.ecu || {};
  return '<table style="font-family:sans-serif;font-size:14px;border-collapse:collapse">'
    + l('Source',       SOURCE_TEXTE[lead.source])
    + l('Dossier',      lead.dossier)
    + l('Nom',          lead.name)
    + l('Téléphone',    lead.phone)
    + l('E-mail',       lead.email)
    + l('Zone',         lead.city)
    + l('Véhicule',     vehicule)
    + l('Carburant',    v.fuel)
    + l('Motorisation', v.engine)
    + l('Kilométrage',  v.km)
    + l('Immat.',       v.plate)
    + l('Calculateur',  e.ref)
    + l('N° Bosch',     e.numero)
    + l('Formule',      MODES_DEBLOCAGE[e.mode])
    + l('Prestations',  (lead.prestations || []).join(', '))
    + l('Message',      lead.message)
    + '</table>';
}

function escape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function devisDraftHtml(draft) {
  if (!draft) return '';
  const lignes = draft.lignes.map(function (l) {
    const prix = l.pu > 0 ? l.pu.toFixed(2) + ' €' : 'à tarifer';
    return `<tr><td style="padding:2px 12px 2px 0">${escape(l.label)}</td><td style="padding:2px 0;text-align:right">${prix}</td></tr>`;
  }).join('');
  return '<p style="margin:16px 0 4px;font-weight:bold">Devis brouillon (créé automatiquement) :</p>'
    + '<table style="font-family:sans-serif;font-size:14px;border-collapse:collapse;width:100%">' + lignes + '</table>'
    + `<p style="margin:6px 0 0"><strong>Total estimé : ${draft.total.toFixed(2)} €</strong>`
    + (draft.aTarifer ? ` — ${draft.aTarifer} ligne(s) à tarifer manuellement` : '') + '</p>';
}

async function notifier(lead) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn('lead-capture : notification ignorée (RESEND_API_KEY absente)');
    return false;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || RESEND_FROM,
      to: [NOTIF_TO_EMAIL],
      subject: lead.source === 'deblocage'
        ? `Déblocage calculateur ${lead.dossier} — ${lead.name || 'sans nom'}`
        : `Nouvelle demande — ${lead.name || 'sans nom'}`,
      html: resumeHtml(lead) + devisDraftHtml(lead.devisDraft),
    }),
  });
  if (!res.ok) throw new Error('Resend ' + res.status + ' : ' + (await res.text()).slice(0, 200));
  return true;
}

exports.handler = async (event) => {
  const origin = event.headers.origin || event.headers.Origin || '';
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Origine non autorisée' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch (e) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'JSON invalide' }) };
  }

  // Champ leurre : rempli uniquement par les robots, qui remplissent tout.
  if (body.website) {
    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true }) };
  }

  try {
    initFirebase();
  } catch (e) {
    console.error('lead-capture : Firebase non initialisé —', e.message);
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Configuration serveur invalide.' }) };
  }

  const rl = await checkRateLimit(admin.firestore(), event, 'lead-capture', { max: 8, windowMs: 10 * 60 * 1000 });
  if (rl.limited) {
    return { statusCode: 429, headers: cors, body: JSON.stringify({ error: 'Trop de demandes depuis cette connexion. Merci de réessayer dans quelques minutes.' }) };
  }

  const source = SOURCE_TEXTE[body.source] ? body.source : 'contact';
  const v = body.vehicle || {};
  const ecu = body.ecu || {};

  const lead = {
    source,
    name:    texte(body.name, MAX.court),
    phone:   texte(body.phone, 30),
    email:   texte(body.email, MAX.court),
    city:    texte(body.city, MAX.court),
    message: texte(body.message, MAX.long),
    vehicle: {
      brand:  texte(v.brand, MAX.court),
      model:  texte(v.model, MAX.court),
      year:   texte(v.year, 10),
      engine: texte(v.engine, MAX.moyen),
      km:     texte(v.km, 15),
      plate:  texte(v.plate, 15),
      // Carburant choisi dans le sélecteur véhicule des formulaires publics
      // (Diesel | Essence | Hybride | Électrique | GPL / E85) — chaîne libre.
      fuel:   texte(v.fuel, 20),
    },
    prestations: Array.isArray(body.prestations)
      ? body.prestations.slice(0, 20).map(p => texte(p, MAX.court)).filter(Boolean)
      : [],
    status: 'nouveau',
    page: texte(body.page, MAX.moyen),
    userAgent: texte(event.headers['user-agent'], MAX.moyen),
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  if (source === 'deblocage') {
    lead.ecu = {
      ref:    texte(ecu.ref, MAX.court),
      numero: texte(ecu.numero, MAX.court),
      mode:   ecu.mode === 'atelier' ? 'atelier' : 'postal',
    };
    lead.dossier = numeroDossier();
    if (!lead.prestations.length) {
      lead.prestations = ['Déblocage calculateur' + (lead.ecu.ref ? ' ' + lead.ecu.ref : '')];
    }
    // Le mail de prise en charge (instructions d'envoi) est tout l'objet du
    // formulaire : sans e-mail, il n'a pas lieu d'être.
    if (!lead.email) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'E-mail requis pour recevoir les instructions' }) };
    }
  }

  // Une demande sans aucun moyen de rappel n'a pas d'intérêt.
  if (!lead.phone && !lead.email) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Téléphone ou e-mail requis' }) };
  }
  if (!emailValide(lead.email)) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Adresse e-mail invalide' }) };
  }

  let id;
  try {
    initFirebase();
    const catalogue = await chargerCatalogue();
    const devisDraft = construireDevisDraft(lead.prestations, catalogue);
    if (devisDraft) lead.devisDraft = devisDraft;
    const ref = await admin.firestore().collection('leads').add(lead);
    id = ref.id;
  } catch (e) {
    console.error('lead-capture : écriture Firestore échouée —', e.message);
    return {
      statusCode: 500,
      headers: cors,
      body: JSON.stringify({ error: "L'enregistrement a échoué." }),
    };
  }

  // La demande est en base : une notification qui échoue ne doit pas la
  // transformer en erreur côté visiteur.
  let notified = false;
  try {
    notified = await notifier(lead);
  } catch (e) {
    console.error('lead-capture : notification échouée —', e.message);
  }

  let clientNotified = false;
  if (source === 'deblocage') {
    try {
      if (await mailClientAutorise(admin.firestore(), lead.email, 'lead-mail')) {
        clientNotified = await mailPriseEnCharge(lead);
      } else {
        console.warn('lead-capture : mail client non envoyé (limite par destinataire atteinte)');
      }
    } catch (e) {
      console.error('lead-capture : mail de prise en charge échoué —', e.message);
    }
    try {
      await admin.firestore().collection('leads').doc(id).update({ clientNotified });
    } catch (e) {
      console.warn('lead-capture : clientNotified non enregistré —', e.message);
    }
  }

  return {
    statusCode: 200,
    headers: cors,
    body: JSON.stringify({ ok: true, id, notified, clientNotified, dossier: lead.dossier || null }),
  };
};
