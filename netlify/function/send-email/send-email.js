// Netlify Function — envoi d'email via Resend (remplace EmailJS)
// POST /.netlify/functions/send-email
//
// Réservée aux utilisateurs authentifiés (gestion.html) : rappels RDV,
// alertes factures impayées, envoi de devis/factures aux clients (avec le
// PDF en pièce jointe). La clé Resend ne doit jamais être exposée côté
// navigateur, d'où ce proxy. Chaque envoi réussi est archivé dans la
// collection Firestore `emailsEnvoyes` (historique de l'onglet Mail).
//
// Env vars (Netlify dashboard) :
//   FIREBASE_SERVICE_ACCOUNT : JSON du service account Firebase   (requis)
//   RESEND_API_KEY           : clé API Resend                     (requis)
//   RESEND_FROM              : adresse d'expédition vérifiée      (optionnel)

const admin = require('firebase-admin');
const MA = require('../_lib/mails-auto');

const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];
const DEFAULT_FROM = 'AREPROG <contact@areprog.fr>';
const MAX_HTML_LEN = 200 * 1024;
// Devis/facture en PDF + jusqu'à 7 photos jointes (existantes ou ajoutées
// pour l'envoi depuis la modale d'envoi de gestion.html).
const MAX_ATTACHMENTS = 8;
// Les fonctions Netlify (Lambda synchrone) refusent toute requête au-delà
// d'~6 Mo — souvent sans réponse HTTP propre, juste une coupure de connexion
// ("Load failed" / "Failed to fetch" côté navigateur). On reste large en
// dessous pour garder de la marge au JSON (sujet, HTML, en-têtes) et pour
// pouvoir renvoyer une vraie erreur 413 plutôt qu'une requête coupée.
const MAX_ATTACHMENT_B64_LEN = 4 * 1024 * 1024; // ~3 Mo par pièce jointe une fois décodée
// Plafond cumulé (PDF + toutes les photos) : le plafond par pièce jointe
// seul ne suffit pas à borner la requête totale une fois plusieurs photos
// ajoutées côté client.
const MAX_TOTAL_ATTACH_B64_LEN = 5 * 1024 * 1024;
const SAFE_FILENAME = /^[A-Za-z0-9 _.-]{1,150}$/;
const B64_RE = /^[A-Za-z0-9+/]+=*$/;

let ready = false;
function initAdmin() {
  if (ready) return;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  ready = true;
}

async function requireAuth(event) {
  const header = event.headers.authorization || event.headers.Authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  try {
    return await admin.auth().verifyIdToken(match[1]);
  } catch (e) {
    console.warn('send-email: jeton refusé —', e.code || e.message);
    return null;
  }
}

function emailValide(e) {
  return typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e);
}

exports.handler = async function (event) {
  const origin = event.headers.origin || event.headers.Origin || '';
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Origine non autorisée' }) };
  }

  try {
    initAdmin();

    const caller = await requireAuth(event);
    if (!caller) {
      return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Authentification requise' }) };
    }

    const body = JSON.parse(event.body || '{}');
    const to = body.to;
    const subject = typeof body.subject === 'string' ? body.subject.trim().slice(0, 200) : '';
    const html = typeof body.html === 'string' ? body.html : '';
    const replyTo = body.replyTo;
    const attachmentsIn = Array.isArray(body.attachments) ? body.attachments : [];
    // Mail automatique déclenché par la gestion (rappel RDV, alerte impayé) :
    // soumis à son interrupteur et inscrit au journal des mails auto.
    const auto = typeof body.auto === 'string' && MA.IDS.has(body.auto) ? body.auto : '';
    const autoRef = typeof body.autoRef === 'string' ? body.autoRef.slice(0, 120) : '';

    if (!emailValide(to)) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Destinataire invalide' }) };
    }
    if (!subject || !html) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Sujet et contenu requis' }) };
    }
    if (html.length > MAX_HTML_LEN) {
      return { statusCode: 413, headers: cors, body: JSON.stringify({ error: 'Contenu trop volumineux' }) };
    }
    if (attachmentsIn.length > MAX_ATTACHMENTS) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Trop de pièces jointes' }) };
    }

    const attachments = [];
    for (const a of attachmentsIn) {
      const filename = typeof a.filename === 'string' ? a.filename.trim() : '';
      const content = typeof a.content === 'string' ? a.content : '';
      if (!SAFE_FILENAME.test(filename)) {
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Nom de pièce jointe invalide' }) };
      }
      if (!content || content.length > MAX_ATTACHMENT_B64_LEN || !B64_RE.test(content)) {
        return { statusCode: 413, headers: cors, body: JSON.stringify({ error: 'Pièce jointe invalide ou trop volumineuse' }) };
      }
      attachments.push({ filename: filename, content: content });
    }
    const totalAttachLen = attachments.reduce(function (s, a) { return s + a.content.length; }, 0);
    if (totalAttachLen > MAX_TOTAL_ATTACH_B64_LEN) {
      return { statusCode: 413, headers: cors, body: JSON.stringify({ error: 'Pièces jointes trop volumineuses au total' }) };
    }

    // Push sur les téléphones de l'atelier, même si le mail est désactivé.
    if (auto) await MA.pousser(auto, { subject });

    if (auto && !(await MA.estActif(auto))) {
      await MA.journaliser({ type: auto, to: [to], subject, ref: autoRef, statut: 'desactive' });
      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, desactive: true }) };
    }

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'RESEND_API_KEY non configurée' }) };
    }

    const payload = {
      from: process.env.RESEND_FROM || DEFAULT_FROM,
      to: [to],
      subject: subject,
      html: html,
    };
    if (emailValide(replyTo)) payload.reply_to = replyTo;
    if (attachments.length) payload.attachments = attachments;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const txt = await res.text().catch(function () { return ''; });
      console.error('send-email: Resend', res.status, txt.slice(0, 300));
      if (auto) await MA.journaliser({ type: auto, to: [to], subject, ref: autoRef, statut: 'echec', erreur: 'Resend ' + res.status + ' ' + txt.slice(0, 200) });
      return { statusCode: 502, headers: cors, body: JSON.stringify({ error: "L'envoi a échoué." }) };
    }

    // Archive durable de l'envoi (onglet Mail → Emails envoyés, voir
    // emails-envoyes.js). Un échec d'archivage ne doit jamais faire croire
    // à un échec d'envoi : l'email est déjà parti.
    const sent = await res.json().catch(function () { return {}; });
    if (auto) await MA.journaliser({ type: auto, to: [to], subject, ref: autoRef, statut: 'envoye', resendId: sent && sent.id ? String(sent.id) : '' });
    if (sent && sent.id) {
      try {
        await admin.firestore().collection('emailsEnvoyes').doc(String(sent.id)).set({
          id: String(sent.id),
          to: [to],
          from: payload.from,
          subject: subject,
          html: html,
          createdAt: new Date().toISOString(),
          lastEvent: 'sent',
          attachments: attachments.map(function (a) { return a.filename; }),
          source: auto ? 'auto' : 'gestion',
          ...(auto ? { autoType: auto } : {}),
          sentBy: caller.email || caller.uid,
        }, { merge: true });
      } catch (e) {
        console.warn('send-email: archivage —', e.message);
      }
    }

    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, id: sent && sent.id }) };
  } catch (e) {
    console.error('send-email error:', e);
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: "L'envoi a échoué." }) };
  }
};
