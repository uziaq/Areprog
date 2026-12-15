// Sendcloud (API v3) — outils partagés par les fonctions `livraison` (gestion,
// webhook Sendcloud) et `paiement` (acompte payé → étiquette d'envoi créée
// automatiquement et envoyée au client).
//
// Deux sens d'étiquette sur un dossier `leads` :
//   'retour' : de l'atelier vers le client (boîtier réparé, commande boutique).
//              Stockée dans `reparation.colis`, n° dans `reparation.suiviColis`.
//   'aller'  : du client vers l'atelier (le client colle l'étiquette prépayée
//              sur son colis). Stockée dans `reparation.colisAller`, n° dans
//              `reparation.suiviAller`. Créée une fois l'acompte payé (ou tout de suite pour un garage de confiance).
//   'sav'    : du client vers l'atelier aussi, pour un retour / une garantie accepté
//              sur une commande de la boutique : `reparation.sav.colis` / `.sav.suivi`,
//              n° de commande « …-R » (cf. _lib/mails-boutique.js).
//
// Env vars : SENDCLOUD_PUBLIC_KEY, SENDCLOUD_SECRET_KEY (requis),
//            SENDCLOUD_SENDER_ADDRESS_ID (optionnel, sinon l'adresse par défaut du compte),
//            ADRESSE_ENVOI_CALCULATEUR (adresse de réception des colis, « \n » ou « | »
//            entre les lignes, dont une ligne « 64200 Biarritz » ; à défaut, l'adresse
//            d'expédition Sendcloud sert d'adresse de réception).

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
  const errs = j.errors || (j.data && j.data.errors) || [];
  const lignes = (Array.isArray(errs) ? errs : [errs]).map((e) => (e && (e.detail || e.message || e.title)) || '').filter(Boolean);
  return lignes.join(' · ') || (j.error && (j.error.message || j.error)) || ('Sendcloud a répondu ' + r.status);
}

// « 12 bis rue de la Paix » → n° « 12 bis » + voie
function decouperAdresse(ligne) {
  const s = String(ligne || '').trim().replace(/\s+/g, ' ');
  const m = /^(\d+\s?(?:bis|ter|quater|[a-d])?)[,\s]+(.+)$/i.exec(s);
  if (m) return { rue: m[2].trim(), numero: m[1].replace(/\s+/g, ' ').trim() };
  const fin = /^(.+?)[,\s]+(\d+[a-z]?)$/i.exec(s); // « Rue X 12 »
  if (fin) return { rue: fin[1].trim(), numero: fin[2] };
  return { rue: s, numero: '' };
}

function telephone(t) {
  let s = String(t || '').replace(/[^\d+]/g, '');
  if (/^0\d{9}$/.test(s)) s = '+33' + s.slice(1);
  return s;
}

function poidsValide(p) {
  const n = Math.round((parseFloat(String(p).replace(',', '.')) || 0) * 1000) / 1000;
  return n > 0 && n <= 30 ? n : 0;
}

// Adresse au format Sendcloud depuis {nom, adresse, cp, ville}.
function adresseSendcloud(src, extra) {
  if (!src || !src.adresse || !src.cp || !src.ville) return null;
  const a = decouperAdresse(src.adresse);
  const out = {
    name: String(src.nom || '').slice(0, 75) || 'Client',
    address_line_1: a.rue.slice(0, 75),
    postal_code: String(src.cp).trim(),
    city: String(src.ville).trim().slice(0, 30),
    country_code: 'FR',
  };
  if (a.numero) out.house_number = a.numero;
  if (extra && extra.societe) out.company_name = String(extra.societe).slice(0, 50);
  const tel = telephone(extra && extra.tel);
  if (tel) out.phone_number = tel;
  if (extra && extra.email) out.email = extra.email;
  return out;
}

// Client : adresse de retour du dossier (sens retour) ou adresse du compte.
function adresseClient(lead, sens) {
  const r = lead.reparation || {};
  const ct = r.contact || {};
  const rt = sens === 'retour' && r.retour && r.retour.adresse ? r.retour : null;
  const src = rt ? { nom: rt.nom, adresse: rt.adresse, cp: rt.cp, ville: rt.ville }
    : { nom: `${ct.prenom || ''} ${ct.nom || ''}`.trim() || lead.name, adresse: ct.adresse, cp: ct.cp, ville: ct.ville };
  return adresseSendcloud(src, { societe: r.societe, tel: ct.tel || lead.phone, email: ct.email || lead.email });
}
// Compatibilité : destinataire d'une étiquette de retour.
const destinataire = (lead) => adresseClient(lead, 'retour');

// Adresse de réception de l'atelier, lue dans ADRESSE_ENVOI_CALCULATEUR :
// la ligne « 64200 Biarritz » donne CP + ville, celle d'avant la rue, la première le nom.
function adresseReceptionEnv() {
  const lignes = (process.env.ADRESSE_ENVOI_CALCULATEUR || '').trim().split(/\\n|\n|\|/).map((l) => l.trim()).filter(Boolean);
  const i = lignes.findIndex((l) => /^\d{5}\s+\S/.test(l));
  if (i < 1) return null;
  const m = /^(\d{5})\s+(.+)$/.exec(lignes[i]);
  const nom = i >= 2 ? lignes[0] : 'AREPROG';
  const out = adresseSendcloud({ nom, adresse: lignes[i - 1], cp: m[1], ville: m[2] });
  if (out && i >= 3) out.address_line_2 = lignes.slice(1, i - 1).join(', ').slice(0, 75);
  if (out) out.company_name = 'AREPROG';
  return out;
}

async function idAdresseExpediteur() {
  const id = parseInt(process.env.SENDCLOUD_SENDER_ADDRESS_ID, 10);
  if (id) return id;
  const r = await sendcloud('GET', '/sender-addresses');
  const liste = (r.json && (r.json.data || r.json.sender_addresses)) || [];
  if (!r.ok || !liste.length) { const e = new Error('Aucune adresse d\'expédition dans Sendcloud : ajoutez-en une (Réglages › Adresses).'); e.status = 400; throw e; }
  const def = liste.find((a) => a.is_default || a.default) || liste[0];
  return def.id;
}

// À défaut d'ADRESSE_ENVOI_CALCULATEUR exploitable : l'adresse d'expédition Sendcloud.
async function adresseAtelier() {
  const env = adresseReceptionEnv();
  if (env) return env;
  const id = await idAdresseExpediteur();
  const r = await sendcloud('GET', '/sender-addresses/' + encodeURIComponent(id));
  const a = (r.json && (r.json.data || r.json.sender_address)) || null;
  if (!r.ok || !a) { const e = new Error('Adresse de réception introuvable : renseignez ADRESSE_ENVOI_CALCULATEUR sur Netlify.'); e.status = 400; throw e; }
  const out = {
    name: String(a.contact_name || a.name || a.company_name || 'AREPROG').slice(0, 75),
    company_name: String(a.company_name || 'AREPROG').slice(0, 50),
    address_line_1: String(a.address_line_1 || a.street || '').slice(0, 75),
    house_number: String(a.house_number || ''),
    postal_code: String(a.postal_code || ''),
    city: String(a.city || '').slice(0, 30),
    country_code: a.country_code || (typeof a.country === 'string' ? a.country : '') || 'FR',
  };
  if (!out.house_number) delete out.house_number;
  if (a.email) out.email = a.email;
  if (a.phone_number || a.telephone) out.phone_number = telephone(a.phone_number || a.telephone);
  if (!out.address_line_1 || !out.postal_code || !out.city) { const e = new Error('Adresse de réception incomplète : renseignez ADRESSE_ENVOI_CALCULATEUR sur Netlify.'); e.status = 400; throw e; }
  return out;
}

// Options d'expédition FR → FR avec leur prix pour un poids.
async function options(poids) {
  const r = await sendcloud('POST', '/shipping-options', {
    from_country_code: 'FR', to_country_code: 'FR',
    parcels: [{ weight: { value: poids, unit: 'kg' } }],
    calculate_quotes: true,
  });
  if (!r.ok) { const e = new Error(messageErreur(r)); e.status = 502; throw e; }
  return ((r.json && r.json.data) || []).map((o) => {
    const q = (o.quotes || [])[0];
    const prix = q && q.price && q.price.total ? parseFloat(q.price.total.value) : null;
    return {
      code: o.code, nom: o.name || o.code,
      transporteur: (o.carrier && (o.carrier.name || o.carrier.code)) || '',
      contrat: o.contract && o.contract.id ? o.contract.id : null,
      prix: Number.isFinite(prix) ? prix : null,
    };
  }).filter((o) => o.code).sort((a, b) => (a.prix == null) - (b.prix == null) || (a.prix || 0) - (b.prix || 0));
}

async function telechargerEtiquette(parcelId, lien) {
  const url = lien || `${API}/parcels/${encodeURIComponent(parcelId)}/documents/label`;
  const res = await fetch(url, { headers: { Authorization: cles(), Accept: 'application/pdf' } });
  if (!res.ok) return '';
  return Buffer.from(await res.arrayBuffer()).toString('base64');
}

// 'sav' : retour accepté d'une commande de la boutique (client → atelier), rangé dans le
// dossier de retour `reparation.sav` (n° de commande « …-R »).
const champs = (sens) => (sens === 'aller'
  ? { colis: 'colisAller', suivi: 'suiviAller' }
  : sens === 'sav' ? { colis: 'sav.colis', suivi: 'sav.suivi' }
  : { colis: 'colis', suivi: 'suiviColis' });
const lire = (o, chemin) => chemin.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);

// Crée l'étiquette d'un dossier et l'enregistre dessus.
// → { status, body: { ok, suivi, suiviUrl, transporteur, colis, pdf } | { error } }
async function creerEtiquette(db, leadId, o) {
  const sens = o.sens === 'aller' || o.sens === 'sav' ? o.sens : 'retour';
  const vers = sens !== 'retour'; // vers l'atelier
  const code = String(o.code || '').trim().slice(0, 200);
  const poids = poidsValide(o.poids);
  if (!leadId || !code || !poids) return { status: 400, body: { error: 'Dossier, option d\'expédition et poids requis' } };
  const ref = db.collection('leads').doc(leadId);
  const snap = await ref.get();
  if (!snap.exists) return { status: 404, body: { error: 'Dossier introuvable' } };
  const lead = snap.data();
  const r = lead.reparation || {};
  const f = champs(sens);
  const existant = lire(r, f.colis);
  if (existant && existant.sendcloudId && !o.nouvelle) {
    return { status: 409, body: { error: 'Une étiquette ' + (sens === 'sav' ? 'de retour client' : sens) + ' existe déjà pour ce dossier (' + (existant.transporteur || 'Sendcloud') + ', ' + (lire(r, f.suivi) || 'sans n°') + '). Retéléchargez-la ou annulez-la dans Sendcloud.' } };
  }
  const client = adresseClient(lead, sens === 'sav' ? 'retour' : sens);
  if (!client) return { status: 400, body: { error: 'Adresse du client incomplète sur le dossier' } };
  const dossier = lead.dossier || leadId;
  const shipWith = { type: 'shipping_option_code', properties: { shipping_option_code: code } };
  if (o.contrat) shipWith.properties.contract_id = parseInt(o.contrat, 10);
  const suffixe = sens === 'aller' ? '-ALLER' : sens === 'sav' ? '-R' : '';
  const envoi = {
    label_details: { mime_type: 'application/pdf', dpi: 72 },
    from_address: vers ? client : { sender_address_id: await idAdresseExpediteur() },
    to_address: vers ? await adresseAtelier() : client,
    ship_with: shipWith,
    order_number: String(dossier + suffixe).slice(0, 35),
    reference: String(dossier + suffixe).slice(0, 50),
    // Unique par étiquette : une 2e tentative identique renvoie l'expédition existante (409).
    external_reference_id: String(dossier) + suffixe + (o.nouvelle ? '-' + Date.now().toString(36) : ''),
    parcels: [{ weight: { value: poids, unit: 'kg' } }],
  };
  let res = await sendcloud('POST', '/shipments/announce', envoi);
  if (res.status === 409 && res.json && res.json.data) res = { ...res, ok: true };
  const d = res.json && res.json.data;
  const echec = d && ((d.status && d.status.code === 'ANNOUNCEMENT_FAILED') || (d.parcels || []).some((p) => p.status && p.status.code === 'ANNOUNCEMENT_FAILED'));
  if (!res.ok || !d || echec) return { status: 502, body: { error: messageErreur(res) } };

  const p = (d.parcels || [])[0] || {};
  const suivi = p.tracking_number || d.tracking_number || '';
  const suiviUrl = p.tracking_url || d.tracking_url || '';
  const transporteur = (d.carrier && (d.carrier.name || d.carrier.code)) || (d.ship_with && d.ship_with.properties && d.ship_with.properties.shipping_option_code) || '';
  const lien = ((p.documents || d.documents || []).find((x) => x.type === 'label' || x.document_type === 'label') || {}).link || '';
  const maintenant = new Date().toISOString();
  const colis = {
    sendcloudId: d.id || null, parcelId: p.id || null, transporteur, option: code,
    suiviUrl, statut: (p.status && p.status.message) || 'Étiquette créée', statutLe: maintenant,
    creeLe: maintenant, poids, par: o.auteur || '',
  };
  const maj = { ['reparation.' + f.colis]: colis, ['reparation.' + f.suivi]: suivi };
  if (sens === 'retour' && lead.source === 'boutique') { maj['reparation.boutique.transporteur'] = transporteur; maj['reparation.boutique.etiquette'] = lien || 'sendcloud:' + (p.id || d.id); }
  await ref.update(maj);

  let pdf = p.label_file || d.label_file || '';
  if (!pdf && p.id) pdf = await telechargerEtiquette(p.id, lien);
  return { status: 200, body: { ok: true, sens, suivi, suiviUrl, transporteur, colis, pdf } };
}

// Statuts Sendcloud d'un colis (parcel.status.id) : 11 = livré, 93 = retiré par le
// destinataire au point relais ; 2000/1999/1002 = annulé ou annonce échouée.
const STATUTS_LIVRE = [11, 93];
const STATUTS_CLOS = [11, 93, 1002, 1999, 2000];
function estLivre(statutId) { return STATUTS_LIVRE.includes(Number(statutId)); }
// Plus rien à attendre de ce colis (livré, annulé…) : pas d'alerte « colis immobile ».
function estClos(statutId) { return STATUTS_CLOS.includes(Number(statutId)); }

module.exports = {
  estLivre, estClos,
  API, actif, sendcloud, messageErreur, decouperAdresse, telephone, poidsValide, adresseClient, destinataire,
  adresseReceptionEnv, adresseAtelier, idAdresseExpediteur, options, telechargerEtiquette, creerEtiquette, champs, lire,
};
