// Netlify Scheduled Function — demande d'avis client, une fois par jour (9 h UTC : 10 h ou 11 h à Paris).
//
// Pour chaque dossier de réparation (`leads`, source 'reparation') à l'étape
// « expédiée » depuis au moins 15 jours (et au plus 60, pour ne pas écrire à
// d'anciens clients au premier passage), sans avis ni demande déjà envoyée :
// un seul e-mail avec le lien personnel /reparation/avis?d=&t= (cf.
// reparation/avis.js), jamais de relance. Résultat dans `avisDemande`
// ({at, ok} ou {erreur, essais} : nouvel essai le lendemain, 3 au plus).
//
// Env vars : FIREBASE_SERVICE_ACCOUNT, RESEND_API_KEY, RESEND_FROM (optionnel),
//            REPARATION_SECRET (ou MCP_OAUTH_SECRET) pour signer les liens.

const { schedule } = require('@netlify/functions');
const admin = require('firebase-admin');
const AV = require('../reparation/avis');
const MA = require('../_lib/mails-auto');

const NOTIF_TO_EMAIL = 'contact@areprog.fr';
const MAX_PAR_PASSAGE = 25;
const JOUR = 24 * 3600 * 1000;

function initFirebase() {
  if (admin.apps.length) return;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT non configurée');
  admin.initializeApp({ credential: admin.credential.cert(typeof raw === 'string' ? JSON.parse(raw) : raw) });
}

// E-mail automatique : interrupteur + journal dans la gestion (onglet Mails auto).
async function envoyer(to, subject, html, ref) {
  return MA.envoyer('avis-demande-client', { to, subject, html, replyTo: NOTIF_TO_EMAIL, ref });
}

// Exportée pour les tests : choisit les dossiers à relancer aujourd'hui.
function aDemander(lead, maintenant) {
  if (!AV.eligible(lead) || lead.avis) return false;
  const d = lead.avisDemande;
  if (d && (d.ok || (d.essais || 0) >= 3)) return false;
  const exp = Date.parse(AV.dateExpedition(lead) || '');
  if (isNaN(exp)) return false;
  const age = maintenant - exp;
  return age >= AV.DELAI_JOURS * JOUR && age <= AV.FENETRE_JOURS * JOUR;
}

async function handler() {
  initFirebase();
  const db = admin.firestore();
  const snap = await db.collection('leads').where('reparation.etape', '==', 'expediee').get();
  const maintenant = Date.now();
  const cibles = snap.docs.filter((x) => aDemander(x.data(), maintenant)).slice(0, MAX_PAR_PASSAGE);
  let ok = 0;
  for (const x of cibles) {
    const lead = x.data();
    const email = (lead.reparation.contact || {}).email || lead.email;
    if (!email) { await x.ref.update({ avisDemande: { at: new Date().toISOString(), ok: false, erreur: 'pas d\'e-mail', essais: 3 } }); continue; }
    try {
      const r = await envoyer(email, `${lead.reparation.boitierNom || 'Votre boîtier'} : tout fonctionne ? Votre avis compte`, AV.mailDemande(lead, AV.lien(x.id)), lead.dossier);
      if (r.desactive) continue; // désactivé dans Mails auto : rien d'enregistré, nouvel essai demain si réactivé
      if (!r.envoye) throw new Error('RESEND_API_KEY non configurée');
      await x.ref.update({ avisDemande: { at: new Date().toISOString(), ok: true, resendId: r.id || null } });
      ok++;
    } catch (e) {
      console.error('avis-demande :', lead.dossier, e.message);
      const essais = ((lead.avisDemande || {}).essais || 0) + 1;
      await x.ref.update({ avisDemande: { at: new Date().toISOString(), ok: false, erreur: String(e.message).slice(0, 200), essais } });
    }
  }
  console.log(`avis-demande : ${ok}/${cibles.length} demande(s) envoyée(s)`);
  return { statusCode: 200 };
}

exports.aDemander = aDemander;
exports.handler = schedule('0 9 * * *', handler);
