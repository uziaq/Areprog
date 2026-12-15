// Sendcloud API v3 — outils partagés par les fonctions `livraison` (gestion,
// webhook) et `reparation` (espace client : étiquette de retour à retélécharger).
// Authentification Basic avec les clés de l'intégration API (Netlify :
// SENDCLOUD_PUBLIC_KEY / SENDCLOUD_SECRET_KEY), `fetch` sans SDK.

const API = 'https://panel.sendcloud.sc/api/v3';

function cles() {
  const pub = (process.env.SENDCLOUD_PUBLIC_KEY || '').trim();
  const sec = (process.env.SENDCLOUD_SECRET_KEY || '').trim();
  if (!pub || !sec) { const e = new Error('Clés Sendcloud non configurées (SENDCLOUD_PUBLIC_KEY / SENDCLOUD_SECRET_KEY)'); e.status = 500; throw e; }
  return 'Basic ' + Buffer.from(pub + ':' + sec).toString('base64');
}

function actif() {
  return !!((process.env.SENDCLOUD_PUBLIC_KEY || '').trim() && (process.env.SENDCLOUD_SECRET_KEY || '').trim());
}

async function sendcloud(methode, chemin, corps) {
  const res = await fetch(API + chemin, {
    method: methode,
    headers: { Authorization: cles(), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const texte = await res.text();
  let json = null;
  try { json = texte ? JSON.parse(texte) : null; } catch (e) { /* PDF ou texte */ }
  return { status: res.status, ok: res.ok, json, texte };
}

function messageErreur(r) {
  const j = r.json || {};
  const errs = j.errors || (j.data && j.data.errors) || (j.error ? [j.error] : []);
  const lignes = (Array.isArray(errs) ? errs : [errs]).map((e) => (e && (e.detail || e.message || e.title)) || (typeof e === 'string' ? e : '')).filter(Boolean);
  return lignes.join(' · ') || ('Sendcloud a répondu ' + r.status);
}

// PDF (base64) de l'étiquette d'un colis, par lien direct ou par son id.
async function telechargerEtiquette(parcelId, lien) {
  const url = lien || `${API}/parcels/${encodeURIComponent(parcelId)}/documents/label`;
  const res = await fetch(url, { headers: { Authorization: cles(), Accept: 'application/pdf' } });
  if (!res.ok) return '';
  return Buffer.from(await res.arrayBuffer()).toString('base64');
}

// Adresses d'expédition du compte Sendcloud : celle de SENDCLOUD_SENDER_ADDRESS_ID,
// sinon celle par défaut, sinon la première.
async function adresseAtelierBrute() {
  const r = await sendcloud('GET', '/sender-addresses');
  const liste = (r.json && (r.json.data || r.json.sender_addresses)) || [];
  if (!r.ok || !liste.length) { const e = new Error('Aucune adresse d\'expédition dans Sendcloud : ajoutez-en une (Réglages › Adresses).'); e.status = 400; throw e; }
  const id = parseInt(process.env.SENDCLOUD_SENDER_ADDRESS_ID, 10);
  return (id && liste.find((a) => a.id === id)) || liste.find((a) => a.is_default || a.default) || liste[0];
}

async function adresseExpediteur() {
  const id = parseInt(process.env.SENDCLOUD_SENDER_ADDRESS_ID, 10);
  if (id) return id;
  return (await adresseAtelierBrute()).id;
}

// L'atelier comme destinataire d'un colis retour (format adresse v3).
async function adresseAtelier() {
  const a = await adresseAtelierBrute();
  const pick = (...k) => { for (const x of k) if (a[x]) return String(a[x]); return ''; };
  const out = {
    name: pick('contact_name', 'name', 'company_name') || 'AREPROG',
    company_name: pick('company_name') || 'AREPROG',
    address_line_1: pick('address_line_1', 'street', 'address'),
    house_number: pick('house_number'),
    postal_code: pick('postal_code'),
    city: pick('city'),
    country_code: pick('country_code', 'country') || 'FR',
  };
  if (a.email) out.email = a.email;
  if (a.phone_number || a.telephone) out.phone_number = a.phone_number || a.telephone;
  if (!out.house_number) delete out.house_number;
  return out;
}

module.exports = { API, cles, actif, sendcloud, messageErreur, telechargerEtiquette, adresseExpediteur, adresseAtelier };
