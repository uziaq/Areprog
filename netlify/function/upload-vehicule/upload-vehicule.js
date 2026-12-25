// Netlify Function — photos, vidéos & documents des véhicules et des clients
// (Firebase Storage), réservée à la gestion
// Env vars requises : FIREBASE_SERVICE_ACCOUNT (JSON service account)
//
// Les fichiers sont privés : on y trouve des cartes grises et des pièces
// d'identité. La gestion les ouvre par des liens temporaires signés ici, jamais
// par une adresse publique.
//
// POST {fileBase64, vehiculeId, filename, contentType, kind, entity}
//                                     → enregistre un fichier : {path, url, fin}
// POST {action:'liens', chemins:[…]}  → {liens: {<chemin>: <url>}, fin}
// POST {action:'contenu', chemin}     → {contenu} en base64, pour une pièce jointe
// POST {action:'lister', suite}       → {fichiers: [[<chemin>, <empreinte>]…], suite}, 1000 par
//                                       appel : la gestion y cherche ceux qu'aucune fiche ne cite
// POST {action:'fermer', suite}       → retire l'accès public à tout ce que contient déjà
//                                       le stockage, 100 fichiers par appel : {traites, suite}

const admin = require('firebase-admin');
const { verifierAcces } = require('../_lib/acces-gestion');

const BUCKET = 'areprog-devis.firebasestorage.app';
const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];
const MAX_BYTES = 8 * 1024 * 1024;
// Les fonctions Netlify classiques coupent la requête (sans réponse HTTP
// propre) au-delà d'~6 Mo de corps JSON — le fichier y voyage encodé en
// base64 (+33 %), d'où ce plafond vidéo nettement plus bas que sa taille
// brute finale sur disque.
const MAX_VIDEO_BYTES = 4 * 1024 * 1024;
const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,80}$/;
const SAFE_FILENAME = /^[A-Za-z0-9 _.-]{1,200}\.(jpe?g|png|webp|pdf|mp4|mov)$/i;
const VIDEO_TYPES = ['video/mp4', 'video/quicktime'];
// Durée d'un lien, et ce qu'une demande peut contenir
const LIEN_MS = 60 * 60 * 1000;
const MAX_LIENS = 200;
const CHEMIN = /^(clients|vehicules)\/[A-Za-z0-9._-]{1,80}\/(photos|documents|videos)\/[A-Za-z0-9 _.-]{1,250}$/;
const MAX_PIECE_JOINTE = 3 * 1024 * 1024; // comme send-email : 4 Mo une fois en base64
const PRIVE = 'projectPrivate';

// Le type déclaré par le navigateur n'engage à rien : on vérifie aussi la
// signature binaire avant d'enregistrer le fichier.
// MP4 et QuickTime (.mov) partagent le conteneur ISO base media file format :
// une boîte "ftyp" (ou, pour les .mov plus anciens, "moov"/"free"/"wide"/
// "mdat") à l'offset 4 suffit à écarter un fichier qui n'est pas de la vidéo.
const SIGNATURES = {
  'image/jpeg':      (b) => b.subarray(0, 3).toString('hex') === 'ffd8ff',
  'image/png':       (b) => b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
  'image/webp':      (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'video/mp4':       (b) => b.length > 8 && b.subarray(4, 8).toString('latin1') === 'ftyp',
  'video/quicktime': (b) => b.length > 8 && ['ftyp', 'moov', 'free', 'wide', 'mdat'].indexOf(b.subarray(4, 8).toString('latin1')) !== -1,
};

let ready = false;

function initAdmin() {
  if (ready) return;
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({ credential: admin.credential.cert(sa), storageBucket: BUCKET });
  ready = true;
}

async function signer(file, fin) {
  return (await file.getSignedUrl({ version: 'v4', action: 'read', expires: fin }))[0];
}

async function liens(chemins) {
  if (!Array.isArray(chemins) || chemins.length > MAX_LIENS) return { status: 400, body: { error: 'Liste de fichiers invalide' } };
  // Un chemin inattendu reste sans lien, sans priver les autres du leur.
  const valides = chemins.filter((c) => typeof c === 'string' && CHEMIN.test(c));
  const bucket = admin.storage().bucket();
  const fin = Date.now() + LIEN_MS;
  const urls = await Promise.all(valides.map((c) => signer(bucket.file(c), fin)));
  return { status: 200, body: { liens: Object.fromEntries(valides.map((c, i) => [c, urls[i]])), fin } };
}

async function contenu(chemin) {
  if (!CHEMIN.test(String(chemin || ''))) return { status: 400, body: { error: 'Fichier invalide' } };
  const file = admin.storage().bucket().file(chemin);
  const [meta] = await file.getMetadata();
  if (Number(meta.size) > MAX_PIECE_JOINTE) return { status: 413, body: { error: 'Ce fichier est trop lourd pour un e-mail (3 Mo au maximum).' } };
  const [octets] = await file.download();
  return { status: 200, body: { contenu: octets.toString('base64') } };
}

// L'empreinte (md5) sert à reconnaître un même fichier envoyé deux fois
async function lister(suite) {
  const [files, reste] = await admin.storage().bucket().getFiles({ maxResults: 1000, autoPaginate: false, pageToken: suite || undefined });
  return { status: 200, body: { fichiers: files.filter((f) => CHEMIN.test(f.name)).map((f) => [f.name, f.metadata.md5Hash]), suite: (reste && reste.pageToken) || '' } };
}

// Avant de fermer quoi que ce soit : un fichier d'essai privé doit s'ouvrir avec un lien
// temporaire et rester fermé sans lien. Renvoie ce qui cloche, ou ''.
async function essaiPrive(bucket) {
  const file = bucket.file('essais/' + Date.now() + '.txt');
  await file.save('essai', { metadata: { contentType: 'text/plain' }, predefinedAcl: PRIVE, resumable: false });
  try {
    const avec = await fetch(await signer(file, Date.now() + LIEN_MS));
    if (!avec.ok) return 'Les liens temporaires ne s\'ouvrent pas (réponse ' + avec.status + '). Aucun fichier n\'a été modifié.';
    const sans = await fetch(file.publicUrl());
    if (sans.ok) return 'Un réglage Google Cloud rend tout le stockage public. Aucun fichier n\'a été modifié.';
    return '';
  } finally {
    await file.delete({ ignoreNotFound: true }).catch((e) => console.warn('upload-vehicule : fichier d\'essai non supprimé —', e.message));
  }
}

// Reprend les fichiers enregistrés avant que le stockage ne soit privé (dossier
// devis-partages compris). Lancé à la main depuis Réglages, sans risque à relancer.
async function fermer(suite) {
  const bucket = admin.storage().bucket();
  if (!suite) {
    const souci = await essaiPrive(bucket);
    if (souci) return { status: 502, body: { error: souci } };
  }
  const [files, reste] = await bucket.getFiles({ maxResults: 100, autoPaginate: false, pageToken: suite || undefined });
  for (let i = 0; i < files.length; i += 20) {
    await Promise.all(files.slice(i, i + 20).map((f) => f
      // Efface aussi le jeton des liens « firebasestorage », valables même sur un fichier privé
      .makePrivate({ metadata: { metadata: { firebaseStorageDownloadTokens: null } } })
      .catch((e) => { if (e.code !== 404) throw e; })));
  }
  return { status: 200, body: { traites: files.length, suite: (reste && reste.pageToken) || '' } };
}

exports.handler = async function(event) {
  const origin = event.headers.origin || event.headers.Origin || '';
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: cors, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Origine non autorisée' }) };
  }

  try {
    initAdmin();

    const { user, status, error } = await verifierAcces(admin.auth(), event.headers.authorization || event.headers.Authorization);
    if (!user) return { statusCode: status, headers: cors, body: JSON.stringify({ error }) };

    const body        = JSON.parse(event.body || '{}');
    if (body.action) {
      const suite = typeof body.suite === 'string' ? body.suite : '';
      const r = body.action === 'liens' ? await liens(body.chemins)
        : body.action === 'contenu' ? await contenu(body.chemin)
        : body.action === 'lister' ? await lister(suite)
        : body.action === 'fermer' ? await fermer(suite)
        : { status: 400, body: { error: 'Action inconnue' } };
      return { statusCode: r.status, headers: Object.assign({ 'Cache-Control': 'no-store' }, cors), body: JSON.stringify(r.body) };
    }

    const fileBase64  = body.fileBase64;
    const vehiculeId  = body.vehiculeId;
    const filename    = body.filename;
    const contentType = body.contentType;
    const kind        = body.kind === 'document' ? 'documents' : body.kind === 'video' ? 'videos' : 'photos';
    const isVideo     = VIDEO_TYPES.indexOf(contentType) !== -1;
    // Réutilisé tel quel pour les fichiers rattachés à un client (fiche
    // client, hors véhicule) : seul le préfixe du chemin de stockage change.
    const entity      = body.entity === 'client' ? 'clients' : 'vehicules';

    if (!fileBase64 || !vehiculeId || !filename) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Paramètres manquants' }) };
    }
    // vehiculeId et filename composent le chemin de l'objet : sans validation,
    // un « ../ » ou un « / » permettrait d'écraser les fichiers d'un autre
    // véhicule — ou n'importe quel objet du bucket.
    if (!SAFE_SEGMENT.test(String(vehiculeId))) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Identifiant de véhicule invalide' }) };
    }
    if (!SAFE_FILENAME.test(String(filename))) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Nom de fichier invalide' }) };
    }
    if (!Object.prototype.hasOwnProperty.call(SIGNATURES, contentType)) {
      return { statusCode: 415, headers: cors, body: JSON.stringify({ error: 'Type de fichier non autorisé' }) };
    }

    const buffer  = Buffer.from(fileBase64, 'base64');
    const maxByte = isVideo ? MAX_VIDEO_BYTES : MAX_BYTES;
    if (buffer.length === 0 || buffer.length > maxByte) {
      return { statusCode: 413, headers: cors, body: JSON.stringify({ error: 'Fichier vide ou trop volumineux (' + Math.round(maxByte / 1024 / 1024) + ' Mo max)' }) };
    }
    if (!SIGNATURES[contentType](buffer)) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Le contenu ne correspond pas au type annoncé' }) };
    }

    const path = entity + '/' + vehiculeId + '/' + kind + '/' + Date.now() + '-' + filename;
    const file = admin.storage().bucket().file(path);

    await file.save(buffer, {
      metadata: { contentType: contentType },
      predefinedAcl: PRIVE,
      resumable: false,
    });

    const fin = Date.now() + LIEN_MS;
    return { statusCode: 200, headers: cors, body: JSON.stringify({ path: file.name, url: await signer(file, fin), fin }) };
  } catch (e) {
    // Les messages du SDK Firebase citent le bucket, le projet et le service
    // account : ils restent dans les logs Netlify.
    console.error('upload-vehicule error:', e);
    return {
      statusCode: 500,
      headers: cors,
      body: JSON.stringify({ error: "L'opération sur le fichier a échoué. Réessayez." }),
    };
  }
};
