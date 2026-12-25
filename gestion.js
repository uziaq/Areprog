// AUTH — Appel direct API Netlify Identity (fetch natif, zéro dépendance)
function $(s) { return document.getElementById(s); }

// ── Auth : Firebase Authentication ──────────────────────────
function showApp() {
  $('login-screen').style.display = 'none';
  $('app').style.display = 'block';
  initApp();
}
function showLogin() {
  $('app').style.display = 'none';
  $('login-screen').style.display = 'flex';
}
function setLoginLoading(on) {
  var btn = $('login-btn');
  btn.disabled = on;
  btn.textContent = on ? 'Connexion…' : 'Se connecter';
}
function showLoginErr(msg) {
  var el = $('lerr');
  el.textContent = msg;
  el.style.display = 'block';
}

async function doLogin() {
  var email = $('l-email').value.trim();
  var pass  = $('l-pass').value;
  $('lerr').style.display = 'none';
  if (!email || !pass) { showLoginErr('Renseignez votre e-mail et votre mot de passe.'); return; }
  setLoginLoading(true);
  try {
    await firebase.auth().signInWithEmailAndPassword(email, pass);
    // onAuthStateChanged prend le relais automatiquement
  } catch(e) {
    setLoginLoading(false);
    showLoginErr(e.code === 'auth/too-many-requests' ? 'Trop de tentatives. Réessayez dans quelques minutes.'
      : e.code === 'auth/network-request-failed' ? 'Pas de connexion internet.'
      : 'E-mail ou mot de passe incorrect.');
    console.error(e);
  }
}

async function doLogout() {
  if (!await confirmer('Se déconnecter ?', { ok: 'Se déconnecter' })) return;
  firebase.auth().signOut();
}

// Couleur de la barre du navigateur, accordée au thème
function appliquerTheme() {
  var meta = $('theme-color-meta');
  if (meta) meta.setAttribute('content', themeSombre() ? '#1b1e23' : '#ffffff');
}

function themeSombre() { return document.documentElement.getAttribute('data-theme') === 'dark'; }

function toggleTheme() {
  var sombre = !themeSombre();
  if (sombre) document.documentElement.setAttribute('data-theme', 'dark');
  else document.documentElement.removeAttribute('data-theme');
  localStorage.setItem('ar_theme', sombre ? 'dark' : 'light');
  appliquerTheme();
  rafraichir();
}

// Appel d'une Netlify Function avec le jeton d'identité Firebase.
// Les fonctions refusent les requêtes non authentifiées.
async function authedFetch(url, options) {
  var opts = options || {};
  var user = firebase.auth().currentUser;
  if (!user) throw new Error('Session expirée : reconnectez-vous.');
  var idToken = await user.getIdToken();
  var headers = Object.assign({}, opts.headers || {}, { 'Authorization': 'Bearer ' + idToken });
  return fetch(url, Object.assign({}, opts, { headers: headers }));
}

// ── Fichiers privés (photos, vidéos, documents) ─────────────────────────────
// Un fichier n'a pas d'adresse publique : il s'ouvre par un lien temporaire demandé à
// upload-vehicule. L'élément porte data-fichier="<chemin>" (attrFichier) ; dès qu'il est
// dans la page, son lien est posé tout seul, en href ou en image de fond.
var LIEN_MARGE_MS = 10 * 60 * 1000; // renouvelé dix minutes avant sa fin
var _liens = {};                    // chemin → { url, fin }
var _liensEnCours = false;

function attrFichier(f) { return ' data-fichier="' + escHtml(f.path) + '"'; }

function appelFichiers(corps) {
  return authedFetch('/.netlify/functions/upload-vehicule', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(corps),
  }).then(function(r) {
    return r.json().catch(function(){ return {}; }).then(function(j) {
      if (!r.ok) throw new Error(j.error || 'Envoi impossible (erreur ' + r.status + ')');
      return j;
    });
  });
}

function suivreFichiers() {
  new MutationObserver(poserLiens).observe(document.body, { childList: true, subtree: true });
  setInterval(poserLiens, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', function() { if (!document.hidden) poserLiens(); });
}

function lienValable(chemin) { var l = _liens[chemin]; return l && l.fin > Date.now() ? l.url : ''; }

function poserLiens() {
  var limite = Date.now() + LIEN_MARGE_MS, manque = {};
  document.querySelectorAll('[data-fichier]').forEach(function(el) {
    var c = el.getAttribute('data-fichier'), url = lienValable(c);
    if (c && !(_liens[c] && _liens[c].fin > limite)) manque[c] = true;
    if (!url || el._lien === url) return;
    el._lien = url;
    if (el.tagName === 'A') el.href = url;
    if (el.tagName === 'IMG') el.src = url;
    if (el.matches('.veh-thumb, .veh-cover') && !el.style.backgroundImage && !el.querySelector('img')) el.style.backgroundImage = 'url("' + url + '")';
  });
  var chemins = Object.keys(manque).slice(0, 200);
  if (!chemins.length || _liensEnCours) return;
  _liensEnCours = true;
  appelFichiers({ action: 'liens', chemins: chemins }).then(function(j) {
    chemins.forEach(function(c) { _liens[c] = { url: j.liens[c] || '', fin: j.fin }; });
    _liensEnCours = false;
    poserLiens();
  }).catch(function(e) {
    console.warn('Liens des fichiers :', e);
    setTimeout(function() { _liensEnCours = false; poserLiens(); }, 30000); // hors ligne : on réessaie
  });
}

function ouvrirFichier(f) {
  var url = lienValable(f.path);
  if (url) window.open(url, '_blank', 'noopener');
  else toast('Le fichier arrive', 'info', { detail: 'Réessayez dans un instant.' });
}

// Contenu (base64) d'un fichier coché, pour le joindre à un e-mail
function contenuFichier(coche) {
  return appelFichiers({ action: 'contenu', chemin: coche.dataset.chemin }).then(function(j) { return j.contenu; }, function(e) {
    throw new Error('« ' + coche.dataset.name + ' » : ' + messageErreur(e));
  });
}

// ── Fichiers d'une fiche (parc auto, client, véhicule d'un client) ──────────
// Ajouté, retiré ou mis en couverture, un fichier l'est aussitôt dans la fiche, sans attendre
// « Enregistrer » : fermer la fenêtre ne perd rien, et une fenêtre restée ouverte sur un autre
// appareil n'efface rien. Seule une fiche pas encore enregistrée garde les siens dans `neuf`,
// repris à l'enregistrement.
// Chaque liste affichée a sa source, zone._s = { col, id, veh, champ, neuf, envois } ;
// veh = { id, base } pour le véhicule d'un client ; envois = fichiers en cours d'envoi.

// La fiche (ou le véhicule) de la source dans cette liste, s'il y est déjà
function porteur(s, liste) {
  var x = liste.find(function(f) { return String(f.id) === String(s.id); });
  if (!x || !s.veh) return x;
  x.vehs = vehsDe(x);
  return vehDeFiche(x.vehs, s.veh);
}

// Les véhicules les plus anciens n'ont pas d'identifiant : ils reçoivent celui du formulaire
function vehDeFiche(vehs, veh) {
  var v = vehs.find(function(x) { return x.id === veh.id; }) || vehs.find(function(x) {
    return !x.id && ['vm', 'vmo', 'vim'].every(function(k) { return (x[k] || '') === (veh.base[k] || ''); });
  });
  if (v) v.id = veh.id;
  return v;
}

function fichiersDe(s) {
  var x = porteur(s, lireListe(s.col));
  return x ? x[s.champ] || [] : s.neuf;
}

function majFichiers(s, modifier) {
  var l = lireListe(s.col), x = porteur(s, l);
  if (!x) { s.neuf = modifier(s.neuf); return; }
  x[s.champ] = modifier(x[s.champ] || []);
  ecrireListe(s.col, l);
}

function poserFichiers(zone, s) {
  zone.classList.add('fichiers');
  zone._s = Object.assign({ envois: 0 }, s);
  afficherFichiers(zone);
}

function afficherFichiers(zone) {
  var s = zone._s, l = fichiersDe(s), parc = s.col === 'vehicules', types = parc ? DOC_TYPES : CLIENT_DOC_TYPES, couv = parc && vehCover({ photos: l });
  var geste = function(fn, ic, texte, libelle, plus) {
    return '<button type="button" onclick="' + fn + '(this)" aria-label="' + libelle + '"' + (plus || '') + (parc ? ' title="' + texte + '">' + icone(ic) : '>' + texte) + '</button>';
  };
  zone._vu = JSON.stringify(l);
  zone.innerHTML = l.map(function(f) {
    if (s.champ === 'photos') return '<div class="veh-thumb' + (f === couv ? ' cover' : '') + '"' + attrFichier(f) + '><div class="veh-thumb-acts">'
      + (parc ? geste('couvrirFichier', 'star', 'Photo principale', 'Photo principale', ' aria-pressed="' + (f === couv) + '"') : '')
      + geste('voirFichier', 'external', 'Ouvrir', 'Ouvrir la photo') + geste('retirerFichier', 'trash', 'Retirer', 'Retirer la photo') + '</div></div>';
    return '<div class="veh-doc"><a' + attrFichier(f) + ' target="_blank" rel="noopener">' + escHtml(f.name || 'Fichier') + '</a>'
      + (s.champ === 'documents' ? '<span class="etat">' + escHtml(types[f.type] || 'Autre') + '</span>' : '')
      + '<button type="button" class="ibtn ibtn-s is-rouge" onclick="retirerFichier(this)" aria-label="Retirer ce fichier">' + icone('x') + '</button></div>';
  }).join('');
}

// Fichiers ajoutés ou retirés sur un autre appareil pendant que la fenêtre est ouverte
function relireFichiers() {
  document.querySelectorAll('.fen.open .fichiers').forEach(function(z) { if (JSON.stringify(fichiersDe(z._s)) !== z._vu) afficherFichiers(z); });
}

function fichierDuBouton(btn) {
  var e = btn.closest('.veh-thumb,.veh-doc'), chemin = (e.querySelector('a') || e).getAttribute('data-fichier');
  return { zone: e.parentNode, f: fichiersDe(e.parentNode._s).find(function(f) { return f.path === chemin; }) || { path: chemin } };
}

function voirFichier(btn) { ouvrirFichier(fichierDuBouton(btn).f); }

function couvrirFichier(btn) {
  var x = fichierDuBouton(btn);
  majFichiers(x.zone._s, function(l) { return l.map(function(p) { return Object.assign({}, p, { cover: p.path === x.f.path }); }); });
  afficherFichiers(x.zone);
}

function retirerFichier(btn) {
  var x = fichierDuBouton(btn), s = x.zone._s, rang;
  var changer = function(modifier) { majFichiers(s, modifier); if (x.zone._s === s) afficherFichiers(x.zone); };
  changer(function(l) { return l.filter(function(p, i) { if (p.path === x.f.path) rang = i; return p.path !== x.f.path; }); });
  toast('Fichier retiré de la fiche', 'info', { detail: x.f.name, action: { texte: 'Annuler', fn: function() { changer(function(l) { return l.slice(0, rang).concat([x.f], l.slice(rang)); }); } } });
}

// Envoie des fichiers l'un après l'autre et les inscrit dans la liste affichée par `zone` ;
// `etat` montre l'avancement. preparer(fichier) → { contentType, fileBase64, filename } ;
// `plus` : ce que la fiche garde avec le chemin et le nom.
async function envoyerFichiers(input, etat, zone, mots, preparer, plus) {
  var files = Array.prototype.slice.call(input.files || []), s = zone._s, i = 0;
  // Fenêtre fermée ou rouverte sur une autre fiche entre-temps : seul un échec est encore signalé
  var dire = function(msg, type) {
    if (zone._s === s && zone.closest('.fen.open')) direEtat(etat, msg, type);
    else if (type === 'ko') toast('Fichier non envoyé', 'erreur', { detail: msg });
  };
  input.value = '';
  if (!files.length) return;
  s.envois += files.length;
  try {
    for (; i < files.length; i++, s.envois--) {
      dire('Envoi ' + (i + 1) + ' sur ' + files.length + '…');
      var corps = await preparer(files[i]);
      var res = await uploadVehFile(Object.assign({ kind: s.champ.slice(0, -1), vehiculeId: String(s.veh ? s.veh.id : s.id) }, s.col === 'clients' && !s.veh ? { entity: 'client' } : {}, corps));
      majFichiers(s, function(l) { return l.concat([Object.assign({ path: res.path, name: corps.filename }, plus)]); });
      if (zone._s === s) afficherFichiers(zone);
    }
    dire((files.length > 1 ? files.length + ' ' + mots[1] : '1 ' + mots[0]) + (porteur(s, lireListe(s.col)) ? '' : ' : enregistrez la fiche pour ' + (files.length > 1 ? 'les' : 'le') + ' garder'), 'ok');
  } catch (e) {
    s.envois -= files.length - i;
    dire(e.message, 'ko');
  }
}

// Ferme une fenêtre de saisie. Des fichiers qui n'ont encore aucune fiche : la question est posée avant.
function fermerSaisie(id) {
  var m = $(id), n = 0, fermer = function() { m.classList.remove('open'); };
  m.querySelectorAll('.fichiers').forEach(function(z) { if (!porteur(z._s, lireListe(z._s.col))) n += z._s.neuf.length + z._s.envois; });
  if (!n) { fermer(); return; }
  confirmer('Fermer sans enregistrer ?', { texte: (n > 1 ? 'Les ' + n + ' fichiers ajoutés ne seront' : 'Le fichier ajouté ne sera') + ' dans aucune fiche.', ok: 'Fermer quand même', annuler: 'Revenir à la fiche', danger: true })
    .then(function(oui) { if (oui) fermer(); });
}

// Une fiche a pu changer ailleurs depuis l'ouverture de la fenêtre : seuls les champs modifiés
// ici (lus à l'ouverture, `depart`, puis à l'enregistrement, `lu`) remplacent ceux de la fiche du moment.
function reporter(fiche, depart, lu) {
  var r = Object.assign({}, fiche);
  Object.keys(lu).forEach(function(k) { if (JSON.stringify(lu[k]) !== JSON.stringify(depart[k])) r[k] = lu[k]; });
  return r;
}

// Au chargement : session encore valide → connecter directement
document.addEventListener('DOMContentLoaded', function() {
  appliquerTheme();
  // jsPDF et html2canvas : PDF des documents, chargés sans bloquer l'affichage
  ['jspdf/2.5.1/jspdf.umd.min.js', 'html2canvas/1.4.1/html2canvas.min.js'].forEach(function(f) {
    var s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/' + f;
    s.onerror = function() { console.warn('Script non chargé :', f); };
    document.head.appendChild(s);
  });

  if (!firebase.apps.length) firebase.initializeApp(FB_CONFIG);
  db = firebase.firestore();

  // Appelé à la connexion, à la déconnexion et à l'expiration de la session
  firebase.auth().onAuthStateChanged(function(user) {
    var ouverte = $('app').style.display === 'block';
    if (user) { if (!ouverte) showApp(); return; }
    // Repartir d'une page neuve : les écoutes en temps réel s'arrêtent avec elle
    if (ouverte) { location.reload(); return; }
    setLoginLoading(false);
    showLogin();
  });
});

// ============================================================
//  FIREBASE — Synchronisation cloud
// ============================================================
var FB_CONFIG = {
  apiKey:            "AIzaSyCAPjBtmwrcNUUg9Nlkn_2ltUa_P_90yV4",
  authDomain:        "areprog-devis.firebaseapp.com",
  projectId:         "areprog-devis",
  storageBucket:     "areprog-devis.firebasestorage.app",
  messagingSenderId: "1047582505562",
  appId:             "1:1047582505562:web:32cefe1cab9eeeb270f663",
};

var db = null;
var syncOk = false;

function initFirebase() {
  if (!db) db = firebase.firestore();
  if (!window._storage) window._storage = firebase.storage();
}

// État affiché au bas du menu
function setSyncStatus(ok, msg) {
  syncOk = ok;
  var dot = $('sync-dot'), lbl = $('sync-status'), last = $('sync-last');
  if (!dot || !lbl) return;
  var n = nbEnAttente();
  dot.className = 'sync-dot ' + (ok ? (n ? 'loading' : 'ok') : 'err');
  lbl.textContent = msg || (!ok ? 'Hors ligne' : n ? 'Envoi en attente' : 'Synchronisé');
  if (last) last.textContent = n ? n + (n > 1 ? ' modifications à envoyer' : ' modification à envoyer')
    : ok ? 'à ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
}

function setSyncLoading(msg) {
  var dot = $('sync-dot'), lbl = $('sync-status');
  if (dot) dot.className = 'sync-dot loading';
  if (lbl) lbl.textContent = msg || 'Synchronisation…';
}

// ── Copie locale et envois ──────────────────────────────────────────────────
// L'appareil garde une copie (localStorage) de chaque collection. À
// l'enregistrement, seuls les champs modifiés partent vers Firestore : réécrire
// toute la liste pouvait effacer une modification faite ailleurs entre-temps
// (paiement en ligne, Claude, autre appareil). Chaque modification reste notée
// « en attente » (ar_attente) jusqu'à la confirmation du serveur : si l'écran se
// ferme sans réseau, elle repart à la prochaine ouverture.
var SYNC_CLES = { docs: 'ar_docs', clients: 'ar_clients', rdvs: 'ar_rdvs', vehicules: 'ar_vehicules' };

function lireListe(col) {
  try { return JSON.parse(localStorage.getItem(SYNC_CLES[col]) || '[]'); } catch(e) { return []; }
}

function stockerListe(col, arr) {
  try { localStorage.setItem(SYNC_CLES[col], JSON.stringify(arr)); }
  catch(e) { toast('La mémoire de cet appareil est pleine', 'erreur', { detail: 'Vos données restent enregistrées en ligne, mais plus sur cet appareil.' }); }
  oublierLecture();
}

// Enregistre la liste : une fiche inchangée n'est pas renvoyée
function ecrireListe(col, arr) {
  var avant = {};
  lireListe(col).forEach(function(x) { avant[x.id] = x; });
  stockerListe(col, arr);
  arr.forEach(function(x) { envoyerFiche(col, x, avant[x.id]); });
}

function envoyerFiche(col, fiche, avant) {
  var x = JSON.parse(JSON.stringify(fiche)); // Firestore refuse les valeurs « undefined »
  var maj = {}, champs = [];
  if (avant) {
    Object.keys(Object.assign({}, avant, x)).forEach(function(k) {
      if (JSON.stringify(x[k]) === JSON.stringify(avant[k])) return;
      champs.push(k);
      maj[k] = k in x ? x[k] : firebase.firestore.FieldValue.delete();
    });
    if (!champs.length) return;
  }
  var n = noterAttente(col, x.id, avant ? champs : null);
  if (!db) return;
  var ref = db.collection(col).doc(String(x.id));
  (avant ? ref.update(maj) : ref.set(x))
    .catch(function(e) { if (avant && e && e.code === 'not-found') return ref.set(x); throw e; })
    .then(function() { finAttente(col, x.id, n); })
    .catch(function(e) { console.warn('Envoi ' + col + ' :', e); setSyncStatus(syncOk); });
}

function supprimerFiche(col, id) {
  stockerListe(col, lireListe(col).filter(function(x) { return String(x.id) !== String(id); }));
  var n = noterAttente(col, id, 'sup');
  if (!db) return;
  db.collection(col).doc(String(id)).delete()
    .then(function() { finAttente(col, id, n); })
    .catch(function(e) { console.warn('Suppression ' + col + ' :', e); setSyncStatus(syncOk); });
}

function lireAttente() {
  try { return JSON.parse(localStorage.getItem('ar_attente') || '{}'); } catch(e) { return {}; }
}

// champs : liste des champs modifiés, null = fiche entière, 'sup' = suppression
function noterAttente(col, id, champs) {
  var a = lireAttente(), c = a[col] = a[col] || {}, p = c[id];
  if (Array.isArray(champs) && p) champs = Array.isArray(p.champs) ? p.champs.concat(champs.filter(function(k) { return p.champs.indexOf(k) < 0; })) : null;
  var n = Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  c[id] = { champs: champs, n: n };
  localStorage.setItem('ar_attente', JSON.stringify(a));
  // Réseau lent ou coupé : au bout de trois secondes, le menu le dit
  clearTimeout(_attenteLongue);
  _attenteLongue = setTimeout(function() { if (nbEnAttente()) setSyncStatus(syncOk); }, 3000);
  return n;
}
var _attenteLongue = null;

function finAttente(col, id, n) {
  var a = lireAttente();
  if (!a[col] || !a[col][id] || a[col][id].n !== n) return; // modifiée de nouveau depuis
  delete a[col][id];
  localStorage.setItem('ar_attente', JSON.stringify(a));
  setSyncStatus(syncOk);
}

function nbEnAttente() {
  var a = lireAttente();
  return Object.keys(a).reduce(function(s, c) { return s + Object.keys(a[c]).length; }, 0) + Object.keys(CONFIGS).filter(function(n) { return localStorage.getItem('ar_config_' + n); }).length;
}

// Version du serveur → appareil, en gardant les modifications locales pas
// encore confirmées. `renvoyer` : au démarrage, relance leur envoi.
function recevoirListe(col, snap, renvoyer) {
  if (snap.empty && snap.metadata && snap.metadata.fromCache) return;
  var parId = {}, locale = {}, att = lireAttente()[col] || {};
  snap.forEach(function(d) { var x = d.data(); if (d.id !== 'all' && x && x.id != null) parId[x.id] = x; });
  lireListe(col).forEach(function(x) { locale[x.id] = x; });
  Object.keys(att).forEach(function(id) {
    var c = att[id].champs, l = locale[id], serveur = parId[id];
    if (renvoyer) finAttente(col, id, att[id].n); // l'envoi ci-dessous la note de nouveau
    if (c === 'sup') { delete parId[id]; if (renvoyer && serveur) supprimerFiche(col, id); return; }
    if (!l) return;
    if (!c || !serveur) { parId[id] = l; if (renvoyer) envoyerFiche(col, l, serveur); return; }
    var x = Object.assign({}, serveur);
    c.forEach(function(k) { if (k in l) x[k] = l[k]; else delete x[k]; });
    parId[id] = x;
    if (renvoyer) envoyerFiche(col, x, serveur);
  });
  stockerListe(col, Object.keys(parId).map(function(id) { return parId[id]; })
    .sort(function(a, b) { return (Number(b.id) || 0) - (Number(a.id) || 0); }));
}

// ── Synchronisation ─────────────────────────────────────────────────────────
var _syncPrete = false;     // première synchronisation faite, écoutes en place

var _syncEnCours = false;

var _syncReprise = null;

var _accesRefuse = false;   // déjà signalé

// `apres` est appelé une fois, que la connexion ait réussi ou non
function lancerSync(apres) {
  if (_syncPrete || _syncEnCours) return;
  _syncEnCours = true;
  setSyncLoading();
  var cols = Object.keys(SYNC_CLES);
  Promise.all(cols.map(function(c) { return db.collection(c).get(); }))
    .then(function(r) {
      if (r.some(function(s) { return s.metadata && s.metadata.fromCache; })) throw new Error('hors ligne');
      cols.forEach(function(c, i) { recevoirListe(c, r[i], true); });
      _syncPrete = true;
      setSyncStatus(true);
      Object.keys(CONFIGS).forEach(ecouterConfig);
      pushVerifier();
      cols.forEach(ecouterListe);
      rafraichir();
    })
    .catch(function(e) {
      console.warn('Synchronisation :', e);
      var refus = e.code === 'permission-denied';
      setSyncStatus(false, refus ? 'Accès refusé' : '');
      if (refus && !_accesRefuse) toast('Ce compte n\'a pas accès aux données', 'erreur', { detail: 'Vérifiez l\'adresse utilisée, ou l\'identifiant inscrit dans les règles Firestore.' });
      _accesRefuse = refus;
    })
    .then(function() {
      _syncEnCours = false;
      if (!_syncPrete) { clearTimeout(_syncReprise); _syncReprise = setTimeout(lancerSync, 20000); }
      if (typeof apres === 'function') apres();
    });
}

// Écoute en temps réel : un changement fait ailleurs s'affiche tout seul
function ecouterListe(col) {
  db.collection(col).onSnapshot(function(snap) {
    recevoirListe(col, snap);
    if (navigator.onLine !== false) setSyncStatus(true);
    if (col === 'rdvs') {
      cancelAllRdvTimers();
      loadRdvs().forEach(function(r) { scheduleRdvNotif(r); });
      runRappelCheck();
    }
    rafraichir();
  }, function(e) { console.warn('Écoute ' + col + ' :', e); });
}

window.addEventListener('offline', function() {
  setSyncStatus(false);
  rafraichir();
  if ($('app') && $('app').style.display === 'block') toast('Vous êtes hors ligne', 'info', { detail: 'Vous pouvez continuer : vos modifications partiront au retour du réseau.' });
});

window.addEventListener('online', function() {
  if (_syncPrete) { setSyncStatus(true); rafraichir(); } else if (db) lancerSync();
});

// ── DOCS ────────────────────────────────────────────────────────────────────
function loadDocs() { return lireListe('docs'); }

function saveDocs(arr) { ecrireListe('docs', arr); }

// ── VÉHICULES MULTIPLES ──────────────────────────────────────────────────────
var vehRowId = 0;
function removeVehRow(btn) {
  var row = btn.closest('.veh-row');
  if (row) row.remove();
}
function addVehicleRow(data) {
  data = data || {};
  var id = ++vehRowId;
  var vl = $('ac-veh-list');
  if (!vl) return;
  var div = document.createElement('div');
  div.className = 'vehc veh-row';
  div.dataset.vehId = data.id || ('cv' + Date.now() + id);
  div._base = data;
  var champ = function(cle, libelle, extra) {
    return '<div class="fr"><label for="vr-' + id + '-' + cle + '">' + libelle + '</label>'
      + '<input class="vr-' + cle + '" id="vr-' + id + '-' + cle + '" type="text" autocomplete="off" value="' + escHtml(data[cle]) + '"' + (extra || '') + '/></div>';
  };
  var plus = data.notes || (data.photos || []).length || (data.videos || []).length;
  div.innerHTML =
    '<div class="vehc-tete"><span>Véhicule</span><button type="button" class="ibtn ibtn-s is-rouge" onclick="removeVehRow(this)" aria-label="Retirer ce véhicule" title="Retirer ce véhicule">' + icone('trash') + '</button></div>'
    + '<div class="fr2">' + champ('vm', 'Marque') + champ('vmo', 'Modèle') + '</div>'
    + '<div class="veh-fg">' + champ('vmot', 'Motorisation') + champ('van', 'Année', ' inputmode="numeric"') + champ('vim', 'Immatriculation', ' autocapitalize="characters" style="text-transform:uppercase"') + '</div>'
    + '<details class="repli"' + (plus ? ' open' : '') + '><summary>Notes, photos et vidéos</summary>'
      + '<div class="fr"><label for="vr-' + id + '-notes">Notes internes</label><textarea class="vr-notes" id="vr-' + id + '-notes" rows="2" placeholder="État du véhicule, historique, remarques…">' + escHtml(data.notes) + '</textarea></div>'
      + '<div class="veh-media vr-photo-list"></div>'
      + '<div class="vr-video-list"></div>'
      + '<div class="ligne-b">'
        + '<label class="btn-s btn-sm">' + icone('photo') + '<span>Photos</span><input type="file" class="sr-only" accept="image/*" multiple onchange="uploadClientVehPhotos(this)"/></label>'
        + '<label class="btn-s btn-sm">' + icone('clip') + '<span>Vidéo (4 Mo max)</span><input type="file" class="sr-only" accept="video/mp4,video/quicktime" multiple onchange="uploadClientVehVideos(this)"/></label>'
        + '<span class="etat vr-etat" role="status"></span>'
      + '</div>'
    + '</details>';
  vl.appendChild(div);
  div._depart = lireVehRow(div);
  [['photos', '.vr-photo-list'], ['videos', '.vr-video-list']].forEach(function(x) {
    poserFichiers(div.querySelector(x[1]), { col: 'clients', id: acDraftId, veh: { id: div.dataset.vehId, base: data }, champ: x[0], neuf: data[x[0]] || [] });
  });
}

function lireVehRow(row) {
  var v = {};
  ['vm', 'vmo', 'vmot', 'van', 'vim', 'notes'].forEach(function(k) { v[k] = row.querySelector('.vr-' + k).value.trim(); });
  return v;
}

function uploadClientVehPhotos(input) {
  var row = input.closest('.veh-row');
  return envoyerFichiers(input, row.querySelector('.vr-etat'), row.querySelector('.vr-photo-list'), ['photo ajoutée', 'photos ajoutées'], preparerPhoto);
}

function uploadClientVehVideos(input) {
  var row = input.closest('.veh-row');
  return envoyerFichiers(input, row.querySelector('.vr-etat'), row.querySelector('.vr-video-list'), ['vidéo ajoutée', 'vidéos ajoutées'], preparerVideo);
}

// Fichiers rattachés au client lui-même, hors véhicule
function uploadClientDocs(input) {
  return envoyerFichiers(input, $('ac-doc-status'), $('ac-doc-list'), ['fichier ajouté', 'fichiers ajoutés'], preparerDoc, { type: $('ac-doc-type').value });
}

// Véhicules d'une fiche client (anciennes fiches : un seul véhicule à la racine)
function vehsDe(cl) {
  if (!cl) return [];
  return cl.vehs && cl.vehs.length ? cl.vehs
    : cl.vm || cl.vmo || cl.vim ? [{ vm: cl.vm || '', vmo: cl.vmo || '', vmot: cl.vmot || '', van: cl.van || '', vim: cl.vim || '' }] : [];
}

// Format d'origine, lu par le connecteur : les champs à plat reflètent le premier véhicule
function refleterVeh(cl) {
  ['vm', 'vmo', 'vmot', 'van', 'vim'].forEach(function(k) { cl[k] = (cl.vehs[0] || {})[k] || ''; });
}

function nomVeh(v) {
  return v ? [v.vm, v.vmo, v.vmot, v.van ? '(' + v.van + ')' : ''].filter(Boolean).join(' ') : '';
}

// Choix du véhicule d'un client dans le formulaire
function openVehSelect(clientId) {
  var vehs = vehsDe(loadClients().find(function(x) { return x.id === clientId; }));
  if (!vehs.length) return;
  if (vehs.length === 1) { applyVehicle(vehs[0]); return; }
  $('veh-select-list').innerHTML = vehs.map(function(v) {
    return '<button type="button" class="veh-item" onclick="applyVehicle(' + escHtml(JSON.stringify(v)) + ')">'
      + '<span class="veh-item-info"><span class="veh-item-name">' + escHtml(nomVeh(v) || 'Véhicule') + '</span>'
        + (v.vim ? '<br><span class="veh-item-sub">' + escHtml(v.vim.toUpperCase()) + '</span>' : '')
      + '</span>' + icone('droite') + '</button>';
  }).join('');
  $('veh-select-modal').classList.add('open');
}

function applyVehicle(v) {
  $('f-vm').value   = v.vm   || '';
  $('f-vmo').value  = v.vmo  || '';
  $('f-vmot').value = v.vmot || '';
  $('f-van').value  = v.van  || '';
  $('f-vim').value  = (v.vim || '').toUpperCase();
  $('veh-select-modal').classList.remove('open');
  onFormChange();
  formClientResume();
}

// ── CLIENTS ─────────────────────────────────────────────────────────────────
function loadClients() { return lireListe('clients'); }

function saveClients(arr) { ecrireListe('clients', arr); }

// ============================================================
//  CATALOGUE — extrait exact de tarifs.html
// ============================================================
var CAT_DEFAULT = [
  { g: 'Reprogrammation moteur', items: [
    { l: 'Stage 1 — Reprogrammation moteur (essence & diesel turbo) · 100% réversible', p: 330,
      gains: ['Meilleure réactivité moteur', 'Couple optimisé dès bas régimes', 'Agrément de conduite amélioré', '100% réversible'] },
    { l: 'Stage 2 — Reprogrammation haute performance (avec modifs mécaniques)', p: 460,
      gains: ['Cartographie sur-mesure', 'Couple & puissance maximisés', 'Suivi personnalisé', '100% réversible'] },
    { l: 'Conversion E85 — Bioéthanol natif ECU · Sans boîtier externe', p: 330,
      gains: ['Carburant E85 ≈ 0,75 €/L vs 1,80 €/L SP95', '−40% sur le coût carburant', 'Compatible toutes stations E85', 'Bilan carbone amélioré'] },
    { l: 'Optimisation consommation — Idéal grands rouleurs & flottes', p: 380,
      gains: ['−10 à −15% de carburant', 'Idéal grands rouleurs & flottes', 'Couple amélioré bas régime'] },
    { l: 'Retour à l\'origine — Restauration fichier constructeur (offert si reprog AREPROG)', p: 0, gains: [] },
  ]},
  { g: 'Désactivations — usage spécifique', items: [
    { l: 'EGR OFF — Désactivation vanne EGR · Diesel · Logiciel uniquement', p: 180,
      gains: ['Admission protégée de l\'encrassement', 'Moteur plus propre', 'Fiabilité accrue +80 000 km'] },
    { l: 'FAP / DPF OFF — Usage circuit & export uniquement (après retrait physique)', p: 280,
      gains: ['Régénérations forcées supprimées', 'Contre-pressions éliminées', 'Consommation stabilisée'] },
    { l: 'AdBlue / SCR OFF — Désactivation réduction catalytique · Hors homologation voie publique', p: 280,
      gains: ['Coût AdBlue supprimé', 'Système simplifié', 'Alertes défaillance supprimées'] },
    { l: 'Swirl OFF — Désactivation volets d\'admission · Diesel · Prévention défaillances', p: 140,
      gains: ['Prévention casse mécanique', 'Moteur protégé', 'Aucun impact sur les performances'] },
  ]},
  { g: 'Packs combinés — économies garanties', items: [
    { l: 'Pack Stage 1 + EGR OFF · Diesel — 2 prestations en 1 intervention', p: 370,
      gains: ['Performance + protection admission', 'Économie vs prestations séparées', '2 prestations en 1 déplacement'] },
    { l: 'Pack Stage 1 + FAP OFF · Diesel (après retrait physique du filtre)', p: 370,
      gains: ['Performance + suppression régénérations', 'Économie vs prestations séparées', '2 prestations en 1 déplacement'] },
    { l: 'Pack Stage 1 + EGR + FAP OFF — Préparation diesel complète ★', p: 390,
      gains: ['Performance + protection + flux échappement', 'Tout en une seule intervention', 'Économies maximales'] },
    { l: 'Pack Stage 1 + AdBlue OFF — Moteur optimisé + SCR désactivé', p: 400,
      gains: ['Performance moteur', 'Coût AdBlue supprimé', 'Économie vs prestations séparées'] },
  ]},
  { g: 'Diagnostic & spécialités VAG', items: [
    { l: 'Diagnostic ODIS VAG — VW · Audi · Seat · Skoda · Porsche · Outil officiel constructeur', p: 100,
      gains: ['Diagnostic officiel constructeur', 'Codages avancés disponibles', 'Mises à jour via serveurs VAG officiels'] },
  ]},
  { g: 'Options logicielles (en complément d\'une reprog, sinon +100 €)', items: [
    { l: 'Pop & Bang — Détonations à la décélération · Effet sonore agressif', p: 150, gains: ['Son sportif à la décélération'] },
    { l: 'Pop & Bang Sport Button — Pops actifs uniquement en mode Sport', p: 180, gains: ['Pops actifs en mode Sport uniquement'] },
    { l: 'DSG Farts — Crépitements à la décélération sur boîtes DSG', p: 150, gains: ['Crépitements DSG à la décélération'] },
    { l: 'Popcorn — Crépitements agressifs continus', p: 150, gains: ['Crépitements agressifs continus'] },
    { l: 'Launch Control — Optimisation départ arrêté · Meilleur 0-100', p: 150, gains: ['Départ arrêté optimisé', 'Meilleur chrono 0-100'] },
    { l: 'Octane Adaptation — Adaptation automatique selon indice d\'octane', p: 360, gains: ['Adaptation auto selon carburant utilisé'] },
    { l: 'Exhaust Flaps — Gestion des clapets d\'échappement selon le mode', p: 60, gains: ['Gestion des clapets par mode de conduite'] },
    { l: 'Start & Stop OFF — Désactivation définitive du Start & Stop', p: 60, gains: ['Start & Stop définitivement désactivé'] },
    { l: 'Vmax OFF — Suppression du limiteur de vitesse constructeur', p: 60, gains: ['Bridage vitesse supprimé'] },
    { l: 'Power on Driving Mode — Démarrage automatique en mode Sport', p: 60, gains: ['Démarre toujours en mode Sport'] },
    { l: 'Sport Display — Affichage données sportives au tableau de bord', p: 60, gains: ['Données sportives sur le tableau de bord'] },
    { l: 'Vmax 30 — Limitation à 30 km/h', p: 90, gains: ['Limitation à 30 km/h — chantier/logistique'] },
  ]},
  { g: 'Suppléments & options', items: [
{ l: 'Supplément fichier inconnu (reprise modif tiers)', p: 30, gains: [] },
    { l: 'Supplément intervention urgente (sous 24h)', p: 50, gains: [] },
    { l: 'Prestation personnalisée / Sur-mesure', p: 0, gains: [] },
  ]},
];

// ============================================================
//  CATALOGUE DYNAMIQUE — modifiable par l'utilisateur
// ============================================================
var CAT_KEY = 'ar_catalogue';

function loadCat() {
  try {
    var raw = localStorage.getItem(CAT_KEY);
    return raw ? JSON.parse(raw) : JSON.parse(JSON.stringify(CAT_DEFAULT));
  } catch(e) { return JSON.parse(JSON.stringify(CAT_DEFAULT)); }
}

function saveCat(cat) {
  localStorage.setItem(CAT_KEY, JSON.stringify(cat));
  envoyerConfig('catalogue');
}

// ── Catalogue ──
var _catReplie = {}; // catégories repliées, par nom

// CAT actif (rechargé à chaque renderLines)
var CAT = loadCat();


// ============================================================
//  ANNEXE — Détail des prestations & garanties (devis / factures)
// ============================================================
// Fiches par défaut, reconnues par mot-clé dans le libellé de la ligne (le
// catalogue réel vit dans localStorage/Firestore et les libellés viennent aussi
// de devis-ia / lead-capture, d'où un match souple plutôt qu'exact). Une
// prestation du catalogue dont les champs realise/inclus/garantie sont remplis
// remplace la fiche par défaut (cf. getFichesForLines).
var PRESTA_FICHES = [
  { key: 'stage1', titre: 'Stage 1 — Reprogrammation moteur', match: /stage\s*1\b/,
    realise: ['Lecture des défauts et contrôle moteur', 'Sauvegarde du fichier d\'origine', 'Optimisation de la cartographie (injection, turbo, allumage)', 'Essai routier avec relevé des données'],
    inclus: ['Ajustements après essai', 'Retour à l\'origine gratuit 2 ans'],
    garantie: ['2 ans sur la cartographie', 'Réinstallation après mise à jour concessionnaire'] },
  { key: 'stage2', titre: 'Stage 2 — Haute performance', match: /stage\s*2\b/,
    realise: ['Contrôle des pièces mécaniques montées', 'Sauvegarde du fichier d\'origine', 'Cartographie sur mesure', 'Essai routier et ajustements fins'],
    inclus: ['Suivi personnalisé', 'Retour à l\'origine gratuit 2 ans'],
    garantie: ['2 ans sur la cartographie', 'Pièces mécaniques : garantie de leur fabricant'] },
  { key: 'e85', titre: 'Conversion E85', match: /\be85\b|ethanol/,
    realise: ['Contrôle injecteurs, pompe et circuit carburant', 'Sauvegarde du fichier d\'origine', 'Adaptation native du calculateur (sans boîtier)', 'Essai au bioéthanol (richesse, températures)'],
    inclus: ['Retour à l\'origine gratuit 2 ans'],
    garantie: ['2 ans sur la cartographie', 'Fonctionne en E85, SP95 et SP98 en tout mélange'] },
  { key: 'conso', titre: 'Optimisation consommation', match: /optimisation\s+(de\s+la\s+)?conso|eco\s*(tuning|drive)/,
    realise: ['Contrôle moteur et lecture des défauts', 'Sauvegarde du fichier d\'origine', 'Cartographie orientée rendement et couple bas régime', 'Essai routier'],
    inclus: ['Retour à l\'origine gratuit 2 ans'],
    garantie: ['2 ans sur la cartographie', 'Gain selon conduite et usage'] },
  { key: 'tcu', titre: 'Reprogrammation boîte de vitesses (TCU)', match: /\btcu\b|reprog\w*\s+(de\s+)?(la\s+)?boite/, logiciel: true,
    realise: ['Diagnostic boîte et contrôle des adaptations', 'Sauvegarde du logiciel d\'origine', 'Recalibrage (passages, limiteurs de couple, pressions)', 'Essai routier'],
    inclus: ['Retour à l\'origine gratuit 2 ans'],
    garantie: ['2 ans sur le logiciel installé'] },
  { key: 'origine', titre: 'Retour à l\'origine', match: /retour\s+a\s+l.?origine|fichier\s+constructeur|remise\s+(au|en)\s+(stock|origine)/,
    realise: ['Réécriture du fichier constructeur', 'Effacement des défauts et contrôle'],
    inclus: ['Offert si reprogrammation AREPROG sous garantie'],
    garantie: ['Logiciel constructeur d\'origine restauré'] },
  { key: 'egr', titre: 'Désactivation EGR', match: /\begr\b/, logiciel: true, decharge: true,
    realise: ['Contrôle de la vanne et lecture des défauts', 'Sauvegarde du fichier d\'origine', 'Désactivation logicielle (vanne laissée en place)', 'Effacement des défauts et essai'],
    inclus: ['Aucune modification physique', 'Retour à l\'origine possible'],
    garantie: ['2 ans : pas de voyant ni mode dégradé lié à l\'EGR'] },
  { key: 'fap', titre: 'Désactivation FAP / DPF', match: /\bfap\b|\bdpf\b/, logiciel: true, decharge: true,
    realise: ['Contrôle colmatage et capteurs de pression', 'Sauvegarde du fichier d\'origine', 'Désactivation logicielle de la gestion FAP', 'Effacement des défauts et essai'],
    inclus: ['Diagnostic du système', 'Retrait physique du filtre seulement si indiqué au document'],
    garantie: ['2 ans : pas de voyant ni mode dégradé lié au FAP'] },
  { key: 'adblue', titre: 'Désactivation AdBlue / SCR', match: /adblue|\bscr\b/, logiciel: true, decharge: true,
    realise: ['Lecture des défauts AdBlue / SCR', 'Sauvegarde du fichier d\'origine', 'Désactivation logicielle de la gestion SCR', 'Effacement des défauts et essai'],
    inclus: ['Aucune modification physique', 'Retour à l\'origine possible'],
    garantie: ['2 ans : pas de compte à rebours ni blocage démarrage'] },
  { key: 'swirl', titre: 'Désactivation volets d\'admission (Swirl)', match: /swirl|volets?\s+d.?admission/, logiciel: true,
    realise: ['Contrôle des volets et lecture des défauts', 'Sauvegarde du fichier d\'origine', 'Désactivation logicielle des volets', 'Essai'],
    inclus: ['Retour à l\'origine possible'],
    garantie: ['2 ans sur le logiciel installé'] },
  { key: 'vidange-bva', titre: 'Vidange de boîte automatique', match: /vidange\s+(de\s+)?(la\s+)?(boite|bva|dsg)|boite\s+auto\w*.*vidange/,
    realise: ['Diagnostic OBD de la boîte', 'Vidange et remplissage au fluide homologué', 'Contrôle du niveau à chaud', 'Réinitialisation des adaptations et essai'],
    inclus: ['Fluide constructeur (quantité au document)', 'Filtre / joint si indiqué au document'],
    garantie: ['2 ans sur la main-d\'œuvre', 'Pièces et fluides : garantie fabricant'] },
  { key: 'diag', titre: 'Diagnostic électronique', match: /diagnostic|\bodis\b|\bista\b|codes?\s+defaut/,
    realise: ['Lecture de tous les calculateurs', 'Analyse des défauts et valeurs en temps réel', 'Tests selon le symptôme', 'Compte rendu au client'],
    inclus: ['Effacement des défauts', 'Codages / calibrations si indiqués au document'],
    garantie: ['Constat des défauts présents le jour de l\'intervention'] },
  { key: 'options', titre: 'Options logicielles', match: /pop\s*(&|and|et)?\s*bang|popcorn|dsg\s*farts|crepitement|launch\s*control|octane|exhaust\s*flaps|clapets|start\s*(&|and|et)?\s*stop|vmax|driving\s*mode|sport\s*display/, logiciel: true,
    realise: ['Sauvegarde du fichier d\'origine', 'Activation de la fonction demandée', 'Essai et validation'],
    inclus: ['Réglage selon préférences', 'Retour à l\'origine possible'],
    garantie: ['2 ans sur le logiciel installé', 'Effets sonores : sollicitent davantage l\'échappement'] },
];

var DECHARGE_TEXTE = 'Prestation(s) de désactivation (EGR / FAP / AdBlue) : réservée(s) aux véhicules qui ne circulent pas sur la voie publique (compétition, circuit ou terrain privé, export). Neutraliser un dispositif antipollution sur un véhicule routier est interdit (article L.318-3 du Code de la route). Le client atteste que le véhicule ne circulera pas sur la voie publique et remet à AREPROG un justificatif de cet usage. Sans ces deux éléments, AREPROG ne réalise pas la prestation.';

function _normLabel(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

// « Remplacement vanne EGR » ou « Diagnostic AdBlue » n'a rien d'une
// désactivation : ni fiche logicielle, ni mention d'usage hors voie publique.
// (Même règle dans netlify/function/mcp/pdf.js.)
var REPARATION_RE = /remplac|changement|echange|repar|nettoy|decalamin|regener|diagnos|controle|\bpose\b|montage|fourniture|\bpieces?\b|\bjoints?\b|\bsondes?\b|\bcapteurs?\b|\bpompes?\b|reservoir|injecteur|\bplein\b|\bneu(f|ve)\b/;
var LOGICIEL_RE = /\boff\b|desactiv|supprim|suppression|\bdelete\b|neutralis|\bstage\b|reprog|logiciel/;
function _estReparation(norm) { return REPARATION_RE.test(norm) && !LOGICIEL_RE.test(norm); }

// Fiches à imprimer pour les lignes du document, dédoublonnées (un pack
// « Stage 1 + EGR + FAP » donne les fiches Stage 1, EGR et FAP une seule fois).
function getFichesForLines(lines) {
  var cat = loadCat();
  var out = [], seen = {};
  (lines || []).forEach(function(l) {
    if (!l.label) return;
    var norm = _normLabel(l.label);
    var custom = null;
    for (var gi = 0; gi < cat.length && !custom; gi++) {
      for (var ii = 0; ii < cat[gi].items.length; ii++) {
        var it = cat[gi].items[ii];
        if (it.l === l.label && ((it.realise && it.realise.length) || (it.inclus && it.inclus.length) || (it.garantie && it.garantie.length))) { custom = it; break; }
      }
    }
    var rep = _estReparation(norm);
    var matched = PRESTA_FICHES.filter(function(f) { return f.match.test(norm) && !(rep && f.logiciel); });
    var decharge = matched.some(function(f) { return f.decharge; });
    if (custom) {
      var k = 'cat:' + custom.l;
      if (seen[k]) return;
      seen[k] = true;
      out.push({ key: k, titre: custom.l.split(' — ')[0], realise: custom.realise || [], inclus: custom.inclus || [], garantie: custom.garantie || [], decharge: decharge });
      return;
    }
    matched.forEach(function(f) {
      if (seen[f.key]) return;
      seen[f.key] = true;
      out.push(f);
    });
  });
  return out;
}

// Conditions générales imprimées en fin d'annexe (texte modifiable dans
// Modèle de document). Syntaxe : "## Titre", "### Sous-titre", une ligne vide
// sépare les paragraphes, "{validite}" = durée de validité du devis.
var CGV_DEFAULT = [
  '## I – Devis et ordre de réparation',
  '1 – À la demande du client, AREPROG établit un devis gratuit détaillant les prestations à réaliser sur son véhicule. Sauf mention contraire, le devis est valable {validite} jours à compter de sa date d\'émission.',
  '2 – Le devis accepté par le client (signature, ou « bon pour accord » transmis par écrit, e-mail ou SMS) vaut commande. Si, au cours de l\'intervention, des travaux ou fournitures non prévus s\'avéraient nécessaires, AREPROG s\'engage à n\'y procéder qu\'après accord préalable du client sur un devis complémentaire.',
  '3 – Avant toute reprogrammation, un contrôle du véhicule (lecture des codes défaut, état général) est réalisé. AREPROG peut refuser ou reporter l\'intervention si l\'état du véhicule ne permet pas de la réaliser dans de bonnes conditions ; seul le diagnostic éventuellement réalisé est alors facturé, après information du client.',
  '4 – Aucun acompte n\'est demandé pour les interventions standard : le règlement intervient après l\'intervention et la validation des résultats, par carte bancaire en ligne, virement, chèque ou espèces (1 000 € maximum). Un acompte peut être demandé pour les prestations sur mesure, une commande de pièces ou l\'envoi d\'un boîtier ; il est alors indiqué sur le devis. Le véhicule ou le boîtier est restitué après règlement complet.',
  '5 – Les gains de puissance, de couple et de consommation communiqués sont des estimations constatées sur des motorisations similaires. Les résultats réels dépendent de l\'état du moteur, de son entretien et du carburant utilisé. AREPROG s\'engage sur une amélioration mesurable et perceptible ; à défaut, un ajustement ou un retour au fichier d\'origine est réalisé sans frais. Le fichier d\'origine du calculateur est sauvegardé avant toute modification et conservé par AREPROG.',
  '## II – Garanties',
  '### A – Garantie contractuelle AREPROG',
  '1 – Indépendamment de la garantie contractuelle, AREPROG reste tenu, le cas échéant, de la garantie légale de conformité (articles L.217-3 à L.217-20 et L.224-25-1 à L.224-25-31 du Code de la consommation) et de la garantie des vices cachés (articles 1641 à 1649 et 2232 du Code civil).',
  '2 – Durée : la garantie contractuelle est de deux (2) ans à compter de la date d\'intervention indiquée sur la facture, sans limitation de kilométrage ; douze (12) mois pour la réparation ou l\'échange standard d\'un boîtier électronique.',
  '3 – Objet : sont garantis le logiciel (cartographie) installé par AREPROG et la main-d\'œuvre de l\'intervention. La garantie comprend la correction ou l\'ajustement de la cartographie, sa réinstallation après une mise à jour réalisée par un concessionnaire, et le retour au fichier d\'origine sur simple demande, sans frais. Les pièces fournies par AREPROG sont couvertes par la garantie de leur fabricant.',
  '4 – Mise en œuvre : la demande doit être adressée à AREPROG dès la constatation du défaut, accompagnée de la facture acquittée. L\'intervention sous garantie est réalisée en atelier AREPROG.',
  '5 – Avant toute intervention chez un concessionnaire ou au titre de la garantie constructeur, le client peut demander la remise du véhicule au fichier d\'origine : cette opération est incluse dans la garantie.',
  '6 – La garantie consiste en la reprise, la correction ou la réinstallation du logiciel concerné, ou en un retour à l\'origine. Une intervention réalisée au titre de la garantie ne prolonge pas sa durée et ne fait pas courir une nouvelle garantie.',
  '7 – La garantie ne s\'applique pas : aux pannes mécaniques, électriques ou électroniques préexistantes ou étrangères à l\'intervention ; à l\'usure normale des pièces ; lorsque le calculateur a été lu, modifié ou reprogrammé par un tiers après l\'intervention d\'AREPROG ; en cas de non-respect du plan d\'entretien constructeur ou d\'utilisation d\'un carburant inadapté ; en cas d\'utilisation en compétition, sauf prestation prévue à cet effet.',
  '8 – Le diagnostic identifie les défauts présents au jour de l\'intervention ; il ne garantit pas l\'absence de pannes ultérieures ni le résultat d\'une réparation réalisée par un tiers.',
  '9 – Pendant la durée de l\'intervention, AREPROG est responsable du véhicule confié ainsi que des accessoires et équipements qui y sont fixés.',
  '### B – Garantie légale',
  'Conformément aux articles D.211-2 et D.211-3 du Code de la consommation, il est rappelé au client agissant en qualité de consommateur que :',
  '• Le consommateur dispose d\'un délai de deux ans à compter de la délivrance du bien (ou de la fourniture du contenu ou service numérique) pour obtenir la mise en œuvre de la garantie légale de conformité en cas d\'apparition d\'un défaut de conformité. Durant ce délai (un an pour un contenu ou service numérique fourni de manière ponctuelle), le consommateur n\'est tenu d\'établir que l\'existence du défaut de conformité et non la date d\'apparition de celui-ci.',
  '• La garantie légale de conformité donne au consommateur droit à la réparation ou au remplacement du bien (ou à la mise en conformité du contenu numérique) dans un délai de trente jours suivant sa demande, sans frais et sans inconvénient majeur pour lui. Si le bien est réparé dans ce cadre, le consommateur bénéficie d\'une extension d\'au moins six mois de la garantie initiale. Pour un bien d\'occasion, la dispense de preuve ci-dessus dure douze mois.',
  '• Le consommateur peut obtenir une réduction du prix ou mettre fin au contrat contre remboursement intégral si le professionnel refuse la mise en conformité, si celle-ci intervient après trente jours ou occasionne un inconvénient majeur, si la non-conformité persiste, ou si le défaut est si grave qu\'il justifie une réduction de prix ou la résolution immédiate. La résolution est exclue si le défaut de conformité est mineur.',
  '• Toute période d\'immobilisation du bien en vue de sa réparation suspend la garantie qui restait à courir jusqu\'à la délivrance du bien remis en état.',
  '• Ces droits résultent de l\'application des articles L.217-1 à L.217-32 et L.224-25-1 à L.224-25-31 du Code de la consommation. Le professionnel qui fait obstacle de mauvaise foi à la mise en œuvre de la garantie légale de conformité encourt une amende civile d\'un montant maximal de 300 000 euros, qui peut être porté jusqu\'à 10 % du chiffre d\'affaires moyen annuel (articles L.241-5 et L.242-18-1 du Code de la consommation).',
  '• Le consommateur bénéficie également de la garantie légale des vices cachés en application des articles 1641 à 1649 du Code civil, pendant une durée de deux ans à compter de la découverte du défaut. Cette garantie donne droit à une réduction de prix si le bien est conservé, ou à un remboursement intégral contre restitution du bien.',
  '## III – Rétractation, restitution et litiges',
  '1 – Contrat conclu à distance (devis accepté par e-mail, SMS ou en ligne) : le client consommateur dispose de quatorze jours pour se rétracter sans motif, sur areprog.fr/retractation ou par écrit à contact@areprog.fr. S\'il demande expressément que le travail commence avant la fin de ce délai, il règle en cas de rétractation la part déjà réalisée ; une fois la prestation entièrement exécutée, il ne peut plus se rétracter (articles L.221-18 à L.221-28 du Code de la consommation).',
  '2 – Un véhicule ou un boîtier non récupéré malgré une relance écrite peut être vendu dans les conditions de la loi du 31 décembre 1903 (trois mois pour un véhicule, un an pour un autre objet). Aucun frais de garde n\'est facturé.',
  '3 – Client professionnel : tout retard de paiement entraîne des pénalités au taux de trois fois le taux d\'intérêt légal et une indemnité forfaitaire de 40 €. Pas d\'escompte pour paiement anticipé.',
  '4 – Réclamation : contact@areprog.fr ou 06 67 92 46 30. Sans solution, le client consommateur peut recourir gratuitement au médiateur de la consommation (articles L.611-1 et suivants) : CM2C, 49 rue de Ponthieu, 75008 Paris, www.cm2c.net. Conditions complètes : areprog.fr/conditions-atelier.',
].join('\n\n');

function renderCgvHTML(text, tpl) {
  var src = String(text || '').replace(/\{validite\}/g, String(tpl.validite || 30));
  return src.split(/\n\s*\n/).map(function(p) {
    p = p.trim();
    if (!p) return '';
    if (p.indexOf('### ') === 0) return '<h5>' + escHtml(p.slice(4)) + '</h5>';
    if (p.indexOf('## ') === 0) return '<h4>' + escHtml(p.slice(3)) + '</h4>';
    return '<p>' + escHtml(p).replace(/\n/g, '<br>') + '</p>';
  }).join('');
}

// Annexe imprimée après le document (devis et factures uniquement), sur une
// seule page : fiches compactes, mention d'usage, puis CGV en texte dense. Le
// bloc .pdf-newpage commence sur une nouvelle page (impression et PDF mail).
function buildAnnexeHTML(doc, tpl) {
  if (doc.type !== 'devis' && doc.type !== 'facture') return '';
  var fiches = tpl.showAnnexe !== false ? getFichesForLines(doc.lines) : [];
  var showCgv = tpl.showCgv !== false;
  if (!fiches.length && !showCgv) return '';
  var isDevis = doc.type === 'devis';
  var vehStr = [doc.vm, doc.vmo, doc.vmot].filter(Boolean).join(' ') + (doc.vim ? ' · ' + doc.vim.toUpperCase() : '');
  var ref = 'Annexe ' + (isDevis ? 'au devis' : 'à la facture') + ' n° ' + escHtml(doc.num || '—') + ' du ' + fmtDate(doc.date)
    + (doc.cn ? ' · ' + escHtml(doc.cn) : '') + (vehStr.trim() ? ' · ' + escHtml(vehStr) : '');
  function line(lbl, arr) {
    return arr && arr.length ? '<div class="d-fiche-line"><b>' + lbl + ' :</b> ' + arr.map(escHtml).join(' · ') + '</div>' : '';
  }
  var titre = fiches.length && showCgv ? 'Prestations, garanties &amp; conditions générales'
    : fiches.length ? 'Détail des prestations &amp; garanties' : 'Conditions générales de vente et de réparation';
  var html = '<div class="d-annexe pdf-newpage">'
    + '<div class="d-annexe-head"><div class="d-annexe-title">' + titre + '</div><div class="d-annexe-ref">' + ref + '</div>'
    + '<div class="d-annexe-gar">✓ Garantie AREPROG : 2 ans sur la reprogrammation, sans limite de kilométrage, 12 mois sur la réparation de boîtier — fichier d\'origine conservé, retour à l\'origine gratuit'
    + (showCgv ? ' (détail : article II des conditions ci-dessous)' : '') + '</div></div>';
  if (fiches.length) {
    html += '<div class="d-fiches">' + fiches.map(function(f) {
      return '<div class="d-fiche"><div class="d-fiche-title">' + escHtml(f.titre) + '</div>'
        + line('Réalisé', f.realise) + line('Inclus', f.inclus) + line('Garantie', f.garantie) + '</div>';
    }).join('') + '</div>';
    if (fiches.some(function(f) { return f.decharge; })) {
      var ac = doc.accordUsage || {};
      html += '<div class="d-decharge"><b>Mention d\'usage — </b>' + escHtml(DECHARGE_TEXTE)
        + (ac.ok
          ? '<div class="d-accord-ok">✓ Attestation du client enregistrée' + (ac.date ? ' le ' + fmtDate(ac.date) : '') + (ac.mode ? ' — ' + escHtml(ac.mode) : '') + (ac.justificatif ? ' — justificatif : ' + escHtml(ac.justificatif) : '') + '</div>'
          : '<div class="d-sign"><div>Justificatif remis :</div><div>Lu et approuvé, date et signature du client :</div></div>')
        + '</div>';
    }
  }
  if (showCgv) {
    html += '<div class="d-cgv-body">'
      + (fiches.length ? '<h4 class="d-cgv-h">Conditions générales de vente et de réparation</h4>' : '')
      + renderCgvHTML(tpl.cgv || CGV_DEFAULT, tpl) + '</div>';
  }
  return html + '</div>';
}

// « 197700 » → « 197 700 km » ; un texte libre (« env. 180 000 ») reste tel quel
function fmtKm(v) {
  var t = String(v == null ? '' : v).trim(), n = Number(t.replace(/\s|km/gi, ''));
  if (!t || n === 0) return '';
  return n ? n.toLocaleString('fr-FR') + ' km' : t;
}

// Montant en euros, milliers séparés : « 1 234,50 € » (espaces insécables)
function fmt(n) {
  return (Number(n) || 0).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + '\u00a0\u20ac';
}

// Même montant sans les centimes, pour les gros chiffres
function fmtRond(n) { return fmt(Math.round(Number(n) || 0)).replace(',00', ''); }
function fmtDate(d) {
  if (!d) return '\u2014';
  const [y,m,j] = String(d).split('T')[0].split('-');
  return j + '/' + m + '/' + y;
}

// Dates du jour en heure locale (et non UTC : après minuit, la veille)
function jourISO(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function today() { return jourISO(new Date()); }
function plusDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return jourISO(d);
}
// Numéro suivant : le plus grand de l'année + 1. Compter les documents
// redonnait un numéro déjà pris après une suppression.
function genNum(prefix) {
  const debut = prefix + '-' + new Date().getFullYear() + '-';
  const max = loadDocs().reduce(function(m, d) {
    const n = String(d.num || '').startsWith(debut) ? parseInt(String(d.num).slice(debut.length), 10) : 0;
    return n > m ? n : m;
  }, 0);
  return debut + String(max + 1).padStart(3, '0');
}

// ============================================================
//  FORM STATE
// ============================================================
var lines = [];
var editId = null;
var loadedType = null;
var loadedNum = null;

function initApp() {
  reprendreAncienBrouillon();
  resetForm(false);
  ['input', 'change'].forEach(function(e) { $('t-form').addEventListener(e, onFormChange); });
  initKeyboardShortcuts();
  initHistorique();
  initFirebase();
  suivreFichiers();
  showTab('today');
  lancerSync(function() {
    ouvrirEnvoiDepuisUrl();
    ouvrirOngletDepuisUrl();
  });
  // Demandes du site, dossiers et commandes, en direct
  ecouterDemandes();
  // Rappels de rendez-vous et alertes d'impayés
  setTimeout(checkTodayNotifs, 2000);
}

function resetForm(goToForm, type) {
  mettreDeCote();
  type = type || 'devis';
  editId = null;
  _demandeActuelle = null;
  _complementActuel = null;
  _rdvActuel = null;
  _clientActuel = null;
  _brouillonCle = 'neuf-' + Date.now();
  loadedType = type;
  loadedNum = null;
  lines = [];
  currentGains = null;
  currentAcompte = null;
  currentPaiements = [];
  ['f-cnom','f-cadr','f-cville','f-ctel','f-cemail','f-csiret','f-ctva','f-vm','f-vmo','f-vmot','f-van','f-vim','f-vkm','f-nint','f-gains','f-motif','f-delai'].forEach(function(i) { $(i).value = ''; });
  $('f-sigclient').checked = false;
  $('f-cnom-results').style.display = 'none';
  $('f-date').value = today();
  $('f-ech').value = plusDays(30);
  $('f-tva').value = String(TVA_RATE);
  $('f-notes').value = NOTES_DEFAUT[type];
  remplirStatuts(type, 'créé');
  _formStatut = 'créé';
  $('f-type').value = type;
  applyRemiseGlobaleFromDoc(null);
  previewGainsBadge();
  setAccordUsage(null);
  onTypeChange();
  addLine();
  formPret();
  if (goToForm) showTab('form');
}

function newDoc(type) { resetForm(true, type); }

// Accord du client sur la mention d'usage des désactivations (annexe du document)
function getAccordUsage() {
  if (!$('f-accord') || !$('f-accord').checked) return null;
  return { ok: true, mode: $('f-accord-mode').value, date: $('f-accord-date').value || today(), justificatif: $('f-accord-justif').value.trim() };
}
function setAccordUsage(ac) {
  $('f-accord').checked = !!(ac && ac.ok);
  $('f-accord-mode').value = (ac && ac.mode) || 'sur place';
  $('f-accord-date').value = (ac && ac.date) || '';
  $('f-accord-justif').value = (ac && ac.justificatif) || '';
}
function onAccordChange() {
  if ($('f-accord').checked && !$('f-accord-date').value) $('f-accord-date').value = today();
  formAccord();
  onFormChange();
}

// Carte « Accord du client » : seulement pour une désactivation EGR / FAP / AdBlue
function formAccord() {
  var besoin = $('f-accord').checked || getFichesForLines(lines).some(function(f) { return f.decharge; });
  $('form-accord').hidden = !besoin;
  $('f-accord-plus').hidden = !$('f-accord').checked;
}

function remplirStatuts(type, valeur) {
  var l = type === 'devis' ? ['créé', 'envoyé', 'accepté', 'annulé'] : type === 'facture' ? ['créé', 'envoyé', 'payé', 'annulé'] : ['créé', 'envoyé', 'accepté', 'payé', 'annulé'];
  if (valeur && l.indexOf(valeur) < 0) l.push(valeur);
  $('f-statut').innerHTML = l.map(function(s) { return '<option value="' + escHtml(s) + '">' + escHtml(libelleStatut(s, type)) + '</option>'; }).join('');
  $('f-statut').value = valeur || 'créé';
}

function onTypeChange() {
  var t = $('f-type').value;
  if (editId && t === loadedType) {
    $('f-num').value = loadedNum; // retour au type d'origine : son numéro
  } else {
    _formNum = genNum(DOC_PREFIXES[t]);
    $('f-num').value = _formNum;
  }
  // « Devis valable 30 jours » n'a rien à faire sur une facture
  if (Object.keys(NOTES_DEFAUT).some(function(k) { return NOTES_DEFAUT[k] === $('f-notes').value; })) $('f-notes').value = NOTES_DEFAUT[t];
  $('odr-fields').style.display = t === 'ordre' ? '' : 'none';
  $('f-ech-lbl').textContent = t === 'devis' ? 'Valable jusqu\'au' : t === 'facture' ? 'À régler avant le' : 'Restitution prévue le';
  remplirStatuts(t, $('f-statut').value);
  formTitre();
  formBoutons();
}

function formTitre() {
  var t = $('f-type').value;
  $('form-h').textContent = editId ? nomDoc(t) + ' ' + $('f-num').value
    : t === 'facture' ? 'Nouvelle facture' : t === 'ordre' ? 'Nouvel ordre de réparation' : 'Nouveau devis';
  majTitreEcran();
}

// À appeler une fois le formulaire rempli : ce qui est affiché devient la référence
function formPret(modifie) {
  _formRef = modifie ? '' : getFormHash();
  $('fc-pro').open = $('form-plus').open = false; // rouverts plus bas s'ils contiennent quelque chose
  formClientMontrer(true);
  formDepart();
  formAccord();
  formPlusEtat();
  formLiens();
  formTitre();
  formBoutons();
  setAutoSaveStatus(modifie ? 'modifie' : '');
}

function formModifie() { return _formRef !== null && getFormHash() !== _formRef; }

function formPlusEtat() {
  var gains = $('f-gains').value.split('\n').filter(function(g) { return g.trim(); }).length;
  $('form-plus-etat').textContent = [$('f-nint').value.trim() ? 'note interne' : '', gains ? gains + (gains > 1 ? ' gains' : ' gain') : ''].filter(Boolean).join(' · ');
  if ($('f-nint').value.trim()) $('form-plus').open = true;
}

// Le document ouvert a changé ailleurs (paiement en ligne, Claude, autre
// appareil) : ses règlements et son statut suivent, sans toucher à la saisie.
function formActualiser() {
  var d = editId && loadDocs().find(function(x) { return x.id === editId; });
  if (!d) return;
  var intact = !formModifie();
  currentPaiements = JSON.parse(JSON.stringify(d.paiements || []));
  if (d.acompte) currentAcompte = JSON.parse(JSON.stringify(d.acompte));
  if (d.statut !== _formStatut) {
    if ($('f-statut').value === _formStatut) remplirStatuts($('f-type').value, d.statut);
    _formStatut = d.statut;
  }
  if (intact) _formRef = getFormHash();
  formBoutons();
}

// ── Points de départ d'un devis neuf ────────────────────────────────────────
function formDepart() {
  var neuf = !editId && $('f-type').value === 'devis' && !$('f-cnom').value.trim() && !lines.some(function(l) { return l.label; });
  $('form-depart').hidden = !neuf;
  if (!neuf) return;
  var n = demandesNouvelles().length;
  $('dep-demande-n').textContent = n ? n + ' en attente' : 'Aucune en attente';
  choisirDepart('client', true);
}

function choisirDepart(x, discret) {
  document.querySelectorAll('.dep-c').forEach(function(b) {
    b.classList.toggle('on', b.dataset.dep === x);
    b.setAttribute('aria-pressed', b.dataset.dep === x ? 'true' : 'false');
  });
  $('dep-message').hidden = x !== 'message';
  $('dep-demande').hidden = x !== 'demande';
  if (x === 'demande') {
    var l = demandesNouvelles().slice(0, 12);
    $('dep-demande').innerHTML = l.length ? l.map(function(d) {
      return '<button type="button" class="res" onclick="demandeVersDevis(\'' + escHtml(refDemande(d)) + '\')"><span class="res-c"><span class="res-t">' + escHtml(d.nom || d.email || d.tel || 'Sans nom') + '</span>'
        + '<span class="res-s">' + escHtml([[d.marque, d.modele].filter(Boolean).join(' '), d.prestations.join(', ') || (d.message || '').slice(0, 90)].filter(Boolean).join(' · ')) + '</span></span>'
        + '<span class="etat">' + escHtml(d.quand ? ilYA(d.quand) : '') + '</span>' + icone('droite') + '</button>';
    }).join('') : '<p class="vide">Aucune demande du site en attente.</p>';
  }
  if (discret) return;
  var champ = x === 'message' ? 'ia-message' : x === 'client' ? 'f-cnom' : '';
  if (champ) $(champ).focus();
}

// ── Client et véhicule ──────────────────────────────────────────────────────
var _fcReplie = false;

function formClientMontrer(replie) {
  var nom = $('f-cnom').value.trim();
  _fcReplie = !!(replie && nom);
  $('fc-resume').hidden = !_fcReplie;
  $('fc-champs').hidden = _fcReplie;
  $('fc-bascule').hidden = !nom;
  $('fc-bascule').textContent = _fcReplie ? 'Modifier' : 'Replier';
  if ($('f-csiret').value || $('f-ctva').value) $('fc-pro').open = true;
  formClientResume();
}

function formClientBasculer() {
  formClientMontrer(!_fcReplie);
  if (!_fcReplie) $('f-cnom').focus();
}

function formClientResume() {
  if (!_fcReplie) return;
  var val = function(id) { return $(id).value.trim(); };
  var ligne = function(parts, sep) { var t = parts.filter(Boolean).join(sep || ' · '); return t ? '<div class="lig-s">' + escHtml(t) + '</div>' : ''; };
  var veh = nomVeh(vehiculeDuForm());
  $('fc-resume').innerHTML = '<div><b>' + escHtml(val('f-cnom')) + '</b>'
      + ligne([val('f-ctel'), val('f-cemail')])
      + ligne([val('f-cadr'), val('f-cville')], ', ')
      + (val('f-cemail') ? '' : '<div class="lig-s manque">Pas d\'e-mail : à compléter pour l\'envoyer</div>')
    + '</div><div>'
      + (veh ? '<b>' + escHtml(veh) + '</b>' : val('f-vim') ? '' : '<span class="manque">Véhicule non renseigné</span>')
      + ligne([val('f-vim').toUpperCase(), fmtKm(val('f-vkm'))])
    + '</div>';
}

// Fiche du carnet qui correspond à un document : lien direct, sinon nom exact,
// sinon téléphone ou e-mail identiques.
function clientDuDoc(doc, clients) {
  clients = clients || loadClients();
  var nom = normQs(doc.cn).trim(), tel = chiffresTel(doc.ct), mail = normQs(doc.ce).trim();
  return (doc.clientId && clients.find(function(c) { return c.id === doc.clientId; }))
    || (nom && clients.find(function(c) { return normQs(c.nom).trim() === nom; }))
    || (tel && clients.find(function(c) { return chiffresTel(c.tel) === tel; }))
    || (mail && clients.find(function(c) { return normQs(c.email).trim() === mail; }))
    || null;
}

// Neuf derniers chiffres d'un numéro (« +33 6 12… » et « 06 12… » se valent)
function chiffresTel(t) {
  var n = String(t || '').replace(/\D/g, '');
  return n.length >= 9 ? n.slice(-9) : '';
}

// ── Lignes ──────────────────────────────────────────────────────────────────
// Prestations du catalogue contenant tous les mots tapés, sans tenir compte des accents
function buildSuggestions(query) {
  var mots = normQs(query).split(/\s+/).filter(Boolean);
  if (!mots.length) return [];
  var results = [], vus = {};
  loadCat().forEach(function(group) {
    group.items.forEach(function(it) {
      var texte = normQs(it.l + ' ' + (it.ref || ''));
      if (vus[it.l] || !mots.every(function(m) { return texte.indexOf(m) >= 0; })) return;
      vus[it.l] = true;
      results.push({ label: it.l, price: it.p || 0, group: group.g, ref: it.ref || '', desc: it.desc || '' });
    });
  });
  return results.slice(0, 20);
}

function initLineAutocomplete(inputEl, lid, field) {
  field = field === 'ref' ? 'ref' : 'label';
  var wrap = document.createElement('div');
  wrap.className = 'ac-wrap';
  inputEl.parentNode.insertBefore(wrap, inputEl);
  wrap.appendChild(inputEl);
  var drop = document.createElement('div');
  drop.className = 'ac-drop';
  wrap.appendChild(drop);
  var liste = [], actif = -1;

  function fermer() { drop.classList.remove('open'); actif = -1; }
  function activer(i) {
    actif = i;
    drop.querySelectorAll('.ac-item').forEach(function(el, n) {
      el.classList.toggle('active', n === i);
      if (n === i) el.scrollIntoView({ block: 'nearest' });
    });
  }
  function choisir(s) {
    var line = ligneDe(lid);
    if (!line) return;
    line.label = s.label;
    line.pu = s.price;
    line.ref = s.ref;
    line.desc = s.desc;
    line.aValider = false;
    renderLines();
    onFormChange();
    // La suite logique : la quantité, ou le prix s'il est sur devis
    var suite = document.querySelector('.line-item[data-lid="' + lid + '"] ' + (s.price ? '.lf-qte' : '.lf-pu') + ' input');
    if (suite && !isTouchDevice()) { suite.focus(); suite.select(); }
  }
  inputEl.addEventListener('input', function() {
    var line = ligneDe(lid);
    if (line) line[field] = inputEl.value;
    liste = buildSuggestions(inputEl.value);
    var groupe = null;
    drop.innerHTML = liste.map(function(s, i) {
      var tete = s.group !== groupe ? '<div class="ac-sep">' + escHtml(s.group) + '</div>' : '';
      groupe = s.group;
      return tete + '<div class="ac-item" data-i="' + i + '"><span class="ac-main">' + escHtml(s.label) + (s.ref ? '<br><span class="ac-ref">Réf. ' + escHtml(s.ref) + '</span>' : '') + '</span>'
        + '<span class="ac-price">' + (s.price ? fmt(s.price) : 'Sur devis') + '</span></div>';
    }).join('');
    drop.classList.toggle('open', liste.length > 0);
    actif = -1;
  });
  drop.addEventListener('mousedown', function(e) {
    var it = e.target.closest('.ac-item');
    e.preventDefault();
    if (it) choisir(liste[Number(it.dataset.i)]);
  });
  inputEl.addEventListener('keydown', function(e) {
    var ouvert = drop.classList.contains('open');
    if (e.key === 'ArrowDown' && ouvert) { e.preventDefault(); activer(Math.min(actif + 1, liste.length - 1)); }
    else if (e.key === 'ArrowUp' && ouvert) { e.preventDefault(); activer(Math.max(actif - 1, 0)); }
    else if (e.key === 'Enter' && ouvert && actif >= 0) { e.preventDefault(); choisir(liste[actif]); }
    else if (e.key === 'Escape' && ouvert) { e.stopPropagation(); fermer(); }
  });
  inputEl.addEventListener('blur', function() { fermer(); formAccord(); });
}

function ligneDe(lid) { return lines.find(function(l) { return l.id === lid; }); }

function addLine(data) {
  data = data || {};
  lines.push({ id: Date.now() + Math.random(), label: data.label || '', qte: data.qte || 1, pu: data.pu || 0, desc: data.desc || '', ref: data.ref || '', remise: data.remise || 0, remiseType: data.remiseType === 'eur' ? 'eur' : 'pct', offert: !!data.offert, aValider: !!data.aValider });
  renderLines();
}

function focusDerniereLigne() {
  var l = document.querySelectorAll('#lines .line-label-input');
  if (l.length) l[l.length - 1].focus();
}

function removeLine(lid) {
  var i = lines.findIndex(function(l) { return l.id === lid; });
  if (i < 0) return;
  var ligne = lines.splice(i, 1)[0];
  if (!lines.length) addLine(); else renderLines();
  onFormChange();
  if (ligne.label || ligne.pu) toast('Ligne retirée', 'ok', { action: { texte: 'Annuler', fn: function() { lines.splice(i, 0, ligne); renderLines(); onFormChange(); } } });
}

var _lignesOuvertes = {}; // détail (description, remise…) déplié, par ligne

// Écrit un devis à partir d'un message libre (fonction Netlify devis-ia) :
// prix exacts du catalogue pour les prestations reconnues, estimation « à
// vérifier » pour tout le reste.
async function genererDevisIA() {
  var msg = $('ia-message').value.trim(), btn = $('ia-devis-btn'), etat = $('ia-devis-status');
  if (!msg) { champManquant('Collez le message du client ou décrivez son besoin', 'ia-message'); return; }
  btn.disabled = true;
  texteBouton(btn, 'Lecture du message…');
  direEtat(etat, '');
  try {
    var res = await authedFetch('/.netlify/functions/devis-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg })
    });
    var data = await res.json().catch(function() { return {}; });
    if (!res.ok) throw new Error(data.error || 'L\'IA n\'a pas répondu. Réessayez dans un instant.');

    lines = lines.filter(function(l) { return l.label || l.pu; }); // ligne vide d'un nouveau devis
    var lus = data.lignes || [];
    lus.forEach(function(l) { addLine({ label: l.label, qte: l.qte, pu: l.pu, ref: l.ref, desc: l.desc, aValider: l.aValider }); });
    if (!lines.length) addLine();

    // Coordonnées et véhicule lus dans le message, sans écraser une saisie
    var c = data.client || {}, v = data.vehicule || {};
    var remplir = function(l) { l.forEach(function(x) { if (x[1] && !$(x[0]).value) $(x[0]).value = x[1]; }); };
    remplir([['f-cnom', c.nom], ['f-ctel', c.telephone], ['f-cemail', c.email], ['f-cadr', c.adresse], ['f-cville', c.ville],
      ['f-vm', v.marque], ['f-vmo', v.modele], ['f-vmot', v.motorisation], ['f-van', v.annee], ['f-vim', v.immatriculation], ['f-vkm', v.kilometrage]]);
    var connu = clientDuDoc(lireForm());
    if (connu) {
      _clientActuel = connu.id;
      $('f-cnom').value = connu.nom;
      remplir([['f-ctel', connu.tel], ['f-cemail', connu.email], ['f-cadr', connu.adr], ['f-cville', connu.ville], ['f-csiret', connu.siret], ['f-ctva', connu.tvaIntra]]);
    }
    onFormChange();
    if (!lus.length) { direEtat(etat, data.warning || 'Aucune prestation reconnue dans ce message.', 'ko'); formClientMontrer(true); return; }
    var aVoir = lus.filter(function(l) { return l.aValider; }).length;
    $('ia-message').value = '';
    $('form-depart').hidden = true;
    formClientMontrer(true);
    toast(lus.length > 1 ? lus.length + ' lignes ajoutées' : '1 ligne ajoutée', aVoir ? 'attention' : 'ok',
      { detail: [aVoir ? aVoir + ' prix à vérifier' : 'Prix du catalogue', connu ? connu.nom + ' est déjà dans votre carnet' : ''].filter(Boolean).join(' · ') });
  } catch (e) {
    direEtat(etat, /load failed|failed to fetch|networkerror/i.test(e.message) ? 'Connexion interrompue. Réessayez.' : e.message, 'ko');
  } finally {
    btn.disabled = false;
    texteBouton(btn, 'Préparer le devis');
  }
}

function renderLines() {
  var c = $('lines');
  c.innerHTML = '';
  lines.forEach(function(line) { c.appendChild(ligneForm(line)); });
  formAccord();
  calcTotaux();
}

function ligneForm(line) {
  var id = line.id, off = line.offert ? ' disabled' : '', ouvert = !!_lignesOuvertes[id];
  var remise = parseFloat(line.remise) || 0, eur = line.remiseType === 'eur';
  var el = document.createElement('div');
  el.className = 'line-item';
  el.dataset.lid = id;
  el.innerHTML = '<div class="line-row">'
      + '<input type="text" class="line-label-input" aria-label="Désignation" placeholder="Désignation : tapez quelques lettres" value="' + escHtml(line.label) + '" autocomplete="off" autocorrect="off" spellcheck="false"/>'
      + '<div class="lf-qte"><span class="lf-lbl">Qté</span><input type="number" aria-label="Quantité" min="0" step="any" inputmode="decimal" value="' + line.qte + '" oninput="lineField(this,' + id + ',\'qte\')"' + off + '/></div>'
      + '<div class="lf-pu"><span class="lf-lbl">Prix HT</span><input type="number" aria-label="Prix unitaire hors taxes" min="0" step="0.01" inputmode="decimal" placeholder="0" value="' + (line.pu ? Number(line.pu).toFixed(2) : '') + '" oninput="lineField(this,' + id + ',\'pu\')"' + off + '/></div>'
      + '<div class="lt"></div>'
      + '<button type="button" class="ibtn rm-line" onclick="removeLine(' + id + ')" aria-label="Retirer cette ligne" title="Retirer cette ligne">' + icone('x') + '</button>'
    + '</div>'
    + (line.aValider ? '<div class="line-av"><span>Prix estimé par l\'IA, à vérifier avant l\'envoi.</span><button type="button" class="btn-s btn-sm" onclick="ligneVerifiee(' + id + ')">C\'est bon</button></div>' : '')
    + '<div class="line-opts"><button type="button" class="lien" aria-expanded="' + ouvert + '" onclick="ligneOptions(' + id + ')">' + (ouvert ? 'Masquer le détail' : 'Description, remise') + '</button>'
      + (ouvert ? '' : (line.offert ? '<span class="tag tag-ok">Offert</span>' : remise ? '<span class="tag tag-info">− ' + (eur ? fmt(remise) : String(remise).replace('.', ',') + '\u00a0%') + '</span>' : '')
        + (line.ref ? '<span class="tag">Réf. ' + escHtml(line.ref) + '</span>' : '')
        + (line.desc ? '<span class="etat">' + escHtml(line.desc) + '</span>' : ''))
    + '</div>'
    + (ouvert ? '<div class="line-plus">'
      + '<div class="fr"><label for="ld-' + id + '">Description imprimée sous la ligne</label><input type="text" id="ld-' + id + '" value="' + escHtml(line.desc) + '" oninput="lineDesc(this,' + id + ')"/></div>'
      + '<div class="fr"><label for="lr-' + id + '">Référence</label><input type="text" class="line-ref" id="lr-' + id + '" value="' + escHtml(line.ref) + '" autocomplete="off"/></div>'
      + '<div class="fr"><label for="lm-' + id + '">Remise</label><div class="lf-remise-controls"><input type="number" id="lm-' + id + '" min="0" step="0.01" inputmode="decimal" placeholder="0" value="' + (remise || '') + '" oninput="lineRemise(this,' + id + ')"' + off + '/>'
        + '<select aria-label="Remise en % ou en €" onchange="lineRemiseType(this,' + id + ')"' + off + '><option value="pct"' + (eur ? '' : ' selected') + '>%</option><option value="eur"' + (eur ? ' selected' : '') + '>€</option></select></div></div>'
      + '<label class="case"><input type="checkbox"' + (line.offert ? ' checked' : '') + ' onchange="lineOffert(this,' + id + ')"/> <span>Offert au client</span></label>'
    + '</div>' : '');
  initLineAutocomplete(el.querySelector('.line-label-input'), id);
  var ref = el.querySelector('.line-ref');
  if (ref) initLineAutocomplete(ref, id, 'ref');
  refreshLineRowTotal(el, line);
  return el;
}

function ligneOptions(lid) {
  _lignesOuvertes[lid] = !_lignesOuvertes[lid];
  renderLines();
  if (_lignesOuvertes[lid] && $('ld-' + lid)) $('ld-' + lid).focus();
}

function ligneVerifiee(lid) {
  ligneDe(lid).aValider = false;
  renderLines();
  onFormChange();
}

function lineOffert(chk, lid) {
  ligneDe(lid).offert = chk.checked;
  renderLines();
  onFormChange();
}


// HT net d'une ligne (quantit\u00e9 \u00d7 PU \u2212 remise de ligne ; 0 si offert)
function lineNetHT(l) {
  if (!l || l.offert) return 0;
  var base = (parseFloat(l.qte) || 0) * (parseFloat(l.pu) || 0);
  var r = parseFloat(l.remise) || 0;
  if (r > 0) base = (l.remiseType === 'eur') ? Math.max(0, base - r) : base * (1 - Math.min(r, 100) / 100);
  return base < 0 ? 0 : base;
}
function lineGrossHT(l) { return (!l || l.offert) ? 0 : (parseFloat(l.qte) || 0) * (parseFloat(l.pu) || 0); }
// SASU assujettie : TVA facturée sur chaque nouveau document (plus d'option 0 %).
// Un document existant garde le taux avec lequel il a été établi.
var TVA_RATE = 20;
function curTvaRate() { return parseFloat(($('f-tva')||{}).value) / 100 || 0; }
function refreshLineRowTotal(el, line) {
  var ht = lineNetHT(line);
  el.querySelector('.lt').innerHTML = '<span class="lf-lbl">Total HT</span>'
    + (line.offert ? '<s>' + fmt((parseFloat(line.qte) || 0) * (parseFloat(line.pu) || 0)) + '</s><small>Offert</small>'
      : fmt(ht) + '<small>' + fmt(ht * (1 + curTvaRate())) + ' TTC</small>');
}

function lineField(inp, lid, field) {
  var line = ligneDe(lid);
  if (!line) return;
  line[field] = parseFloat(inp.value) || 0;
  var el = inp.closest('.line-item'), av = el.querySelector('.line-av');
  if (field === 'pu' && line.aValider) { line.aValider = false; if (av) av.remove(); } // prix repris à la main
  refreshLineRowTotal(el, line);
  calcTotaux();
}

function lineRemise(inp, lid) {
  var line = ligneDe(lid);
  if (!line) return;
  line.remise = Math.max(0, parseFloat(inp.value) || 0);
  refreshLineRowTotal(inp.closest('.line-item'), line);
  calcTotaux();
}

function lineRemiseType(sel, lid) {
  var line = ligneDe(lid);
  if (!line) return;
  line.remiseType = sel.value === 'eur' ? 'eur' : 'pct';
  refreshLineRowTotal(sel.closest('.line-item'), line);
  calcTotaux();
}

// Remise globale appliqu\u00e9e sur le sous-total HT (apr\u00e8s remises de ligne)
function getRemiseGlobale(base) {
  var typeEl = $('f-remg-type'), valEl = $('f-remg-val');
  var type = typeEl ? typeEl.value : 'none';
  var val = Math.max(0, parseFloat(valEl ? valEl.value : '') || 0);
  if (type === 'pct') { var p = Math.min(val, 100); return { type: 'pct', val: p, eur: base * p / 100 }; }
  if (type === 'eur') { return { type: 'eur', val: val, eur: Math.min(val, base) }; }
  return { type: 'none', val: 0, eur: 0 };
}

function onRemiseGlobaleChange() {
  var typeEl = $('f-remg-type'), valEl = $('f-remg-val');
  if (typeEl && valEl) {
    valEl.style.display = (typeEl.value === 'none') ? 'none' : '';
    if (typeEl.value === 'none') valEl.value = '';
  }
  calcTotaux();
  onFormChange();
}

function applyRemiseGlobaleFromDoc(doc) {
  var typeEl = $('f-remg-type'), valEl = $('f-remg-val');
  if (!typeEl || !valEl) return;
  var rg = (doc && doc.remiseGlobale) || { type: 'none', val: 0 };
  var t = (rg.type === 'pct' || rg.type === 'eur') ? rg.type : 'none';
  typeEl.value = t;
  valEl.value = (t === 'none') ? '' : (rg.val || '');
  valEl.style.display = (t === 'none') ? 'none' : '';
}

function lineDesc(inp, lid) {
  var line = ligneDe(lid);
  if (line) line.desc = inp.value;
}

// Catalogue à côté du devis : un clic ajoute la ligne, le panneau reste ouvert
function ouvrirChoixCatalogue() {
  ouvrirPanneau({
    cle: 'catalogue', titre: 'Catalogue', sous: 'Prix hors taxes. Un clic ajoute la ligne au document.',
    html: '<div class="rech">' + icone('search') + '<input type="search" id="catch-q" placeholder="Rechercher une prestation, une pièce…" aria-label="Rechercher dans le catalogue" oninput="choixCatalogueRows()"/></div><div id="catch-l"></div>',
    pied: '<span class="etat" id="catch-n"></span><button type="button" class="btn-p" onclick="fermerPanneau()">Terminé</button>'
  });
  choixCatalogueRows();
  if (!isTouchDevice()) $('catch-q').focus();
}

function choixCatalogueRows() {
  var mots = normQs($('catch-q').value).split(/\s+/).filter(Boolean), html = '';
  loadCat().forEach(function(g, gi) {
    var rows = g.items.map(function(it, ii) {
      var texte = normQs(it.l + ' ' + (it.ref || '') + ' ' + g.g);
      if (!it.l || !mots.every(function(m) { return texte.indexOf(m) >= 0; })) return '';
      return '<button type="button" class="res" onclick="ajouterDepuisCatalogue(' + gi + ',' + ii + ',this)">' + icone('plus') + '<span class="res-c">' + escHtml(it.l) + '</span><span class="etat num">' + (it.p ? fmt(it.p) : 'Sur devis') + '</span></button>';
    }).join('');
    if (rows) html += '<div class="catch-g">' + escHtml(g.g) + '</div>' + rows;
  });
  $('catch-l').innerHTML = html || '<p class="vide">Aucune prestation ne correspond.</p>';
}

function ajouterDepuisCatalogue(gi, ii, btn) {
  var it = loadCat()[gi].items[ii];
  lines = lines.filter(function(l) { return l.label || l.pu; });
  addLine({ label: it.l, pu: it.p || 0, ref: it.ref || '', desc: it.desc || '' });
  onFormChange();
  btn.classList.add('on');
  btn.querySelector('use').setAttribute('href', '#i-check');
  var n = lines.length;
  $('catch-n').textContent = n + (n > 1 ? ' lignes · ' : ' ligne · ') + $('fb-ttc').textContent + ' TTC';
}

// ============================================================
//  ACOMPTE
// ============================================================
var currentAcompte = null;

// ── Acompte ─────────────────────────────────────────────────────────────────
function openAcompteModal() {
  var ttc = buildObj().ttc || 0;
  var ac = currentAcompte || {};
  var pct = ac.pct || 30, montant = ac.montant || Math.round(ttc * pct) / 100;
  $('acomp-ttc').textContent = fmt(ttc);
  $('acomp-pct').value = pct;
  $('acomp-montant').value = montant.toFixed(2);
  $('acomp-date').value = ac.date || today();
  if (ac.mode) $('acomp-mode').value = ac.mode;
  _acompTtc = ttc;
  updateAcompSolde(ttc, montant);
  $('acompte-modal').classList.add('open');
}

var _acompTtc = 0;

function closeAcompteModal() { $('acompte-modal').classList.remove('open'); }

function updateAcompSolde(ttc, montant) {
  $('acomp-solde').textContent = fmt(Math.max(0, ttc - montant));
}

function syncAcomptePct() {
  var pct = parseFloat($('acomp-pct').value) || 0;
  var montant = Math.round(_acompTtc * pct / 100 * 100) / 100;
  $('acomp-montant').value = montant.toFixed(2);
  updateAcompSolde(_acompTtc, montant);
}

function syncAcompteMontant() {
  var montant = parseFloat($('acomp-montant').value) || 0;
  $('acomp-pct').value = _acompTtc > 0 ? Math.round(montant / _acompTtc * 1000) / 10 : 0;
  updateAcompSolde(_acompTtc, montant);
}

function _getAcompteData() {
  var montant = parseFloat($('acomp-montant').value) || 0;
  return {
    montant: montant,
    pct: parseFloat($('acomp-pct').value) || 0,
    mode: $('acomp-mode').value,
    date: $('acomp-date').value,
    recu: true,
    ttc: _acompTtc,
    solde: Math.max(0, _acompTtc - montant)
  };
}

function previewAcomptePDF() {
  var doc = buildObj();
  $('preview').innerHTML = renderAcompteHTML(doc, _getAcompteData());
  $('send-email-btn').hidden = true; // un reçu s'imprime ou se partage, il ne part pas à la place du document
  $('modal').classList.add('open');
  resetMobilePrint();
  fitPreview();
  $('modal').dataset.printTitle = 'AREPROG_Acompte_' + (doc.num || 'doc').replace(/[^a-zA-Z0-9_-]/g,'-') + '_' + (doc.cn || 'client').replace(/\s+/g,'-');
}

var _apercuForm = false; // l'aperçu montre le formulaire, pas un document enregistré

function afficherApercu(doc, duForm) {
  _currentDocForEmail = doc;
  _apercuForm = !!duForm;
  $('preview').innerHTML = renderDocHTML(doc);
  $('send-email-btn').hidden = false;
  $('modal').classList.add('open');
  resetMobilePrint();
  fitPreview();
  $('modal').dataset.printTitle = buildPdfTitle(doc);
}

function validerAcompteRecu() {
  var ac = _getAcompteData();
  if (!(ac.montant > 0)) { champManquant('Indiquez le montant de l\'acompte', 'acomp-montant'); return; }
  var avant = currentAcompte;
  currentAcompte = ac;
  if ($('f-type').value === 'facture' && ac.solde <= 0.005) $('f-statut').value = 'payé';
  var doc = saveDoc(true);
  if (!doc) { currentAcompte = avant; closeAcompteModal(); return; }
  closeAcompteModal();
  toast('Acompte enregistré', 'ok', { detail: fmt(ac.montant) + ' · ' + ac.mode });
  previewAcomptePDF();
}

function renderAcompteHTML(doc, ac) {
  var tpl = loadTemplate();
  var accentColor = sanitizeCssColor(tpl.color || '#1E90FF');
  var vehStr = [escHtml(doc.vm||''), escHtml(doc.vmo||''), escHtml(doc.vmot||''), doc.van?'('+escHtml(doc.van)+')':''].filter(Boolean).join(' ');
  var linesHTML = (doc.lines||[]).filter(function(l){return !l.offert;}).map(function(l){
    var rVal = parseFloat(l.remise) || 0;
    var remStr = rVal > 0
      ? (l.remiseType === 'eur' ? '\u2212 '+fmt(rVal) : '\u2212 '+(Math.round(rVal*100)/100).toString().replace('.',',')+'\u00a0%')
      : '<span style="color:#bbb">\u2014</span>';
    return '<tr><td>'+escHtml(l.label||'—')+'</td><td style="text-align:center">'+(l.qte!=null?l.qte:1)+'</td><td style="text-align:right">'+fmt(l.pu)+'</td><td style="text-align:right">'+remStr+'</td><td style="text-align:right"><strong>'+fmt(lineNetHT(l))+'</strong></td></tr>';
  }).join('');
  return '<style>'
    + 'body,*{font-family:Arial,sans-serif;font-size:13px;color:#1a1a1a;box-sizing:border-box}'
    + '.ah{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:16px;border-bottom:2px solid '+accentColor+'33;margin-bottom:20px}'
    + '.ab{font-size:20px;font-weight:800;color:'+accentColor+'}'
    + '.ai{font-size:11px;color:#666;margin-top:4px;line-height:1.6}'
    + '.at{font-size:20px;font-weight:800;color:'+accentColor+';text-align:right}'
    + '.an{font-size:12px;color:#555;text-align:right}'
    + '.ap{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:18px 0}'
    + '.apl{font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#999;margin-bottom:3px}'
    + '.apn{font-size:15px;font-weight:700;margin-bottom:3px}'
    + '.api{font-size:12px;color:#555;line-height:1.6}'
    + '.adt{width:100%;border-collapse:collapse;margin:14px 0;font-size:12px}'
    + '.adt th{background:#f8f8f8;padding:7px 10px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.5px;color:#666;border-bottom:1px solid #eee}'
    + '.adt td{padding:7px 10px;border-bottom:1px solid #f5f5f5}'
    + '.abox{border:2px solid '+accentColor+'44;border-radius:8px;padding:18px;margin:18px 0}'
    + '.abox-t{font-size:10px;text-transform:uppercase;letter-spacing:1px;color:'+accentColor+';font-weight:700;margin-bottom:12px}'
    + '.ar{display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid #f0f0f0}'
    + '.ar:last-child{border:none}'
    + '.ar.big{font-weight:700;font-size:15px;color:'+accentColor+';padding-top:10px}'
    + '.ar.solde{font-weight:700;font-size:14px;color:#f97316;margin-top:6px;padding-top:8px;border-top:2px solid #f9731644}'
    + '.sig{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:28px}'
    + '.sig-b{border-top:1px solid #ccc;padding-top:8px}'
    + '.sig-l{font-size:11px;color:#888}'
    + '</style>'
    + '<div class="ah">'
      + '<div><div class="ab">'+buildLogoHTML(tpl)+'</div>'
        + '<div class="ai">'+escHtml(tpl.activite||'')+(tpl.tel?'<br>'+escHtml(tpl.tel):'')+(tpl.email?'<br>'+escHtml(tpl.email):'')+'</div></div>'
      + '<div><div class="at">RE\u00c7U D\u2019ACOMPTE</div>'
        + '<div class="an">R\u00e9f. '+escHtml(doc.num||'—')+'</div>'
        + '<div class="an">Date\u00a0: '+fmtDate(ac.date)+'</div></div>'
    + '</div>'
    + '<div class="ap">'
      + '<div><div class="apl">Prestataire</div><div class="apn">'+escHtml(tpl.nom||'AREPROG')+'</div>'
        + '<div class="api">'+escHtml(tpl.activite||'')+(tpl.adresse?'<br>'+escHtml(tpl.adresse):'')+(tpl.tel?'<br>'+escHtml(tpl.tel):'')+(tpl.email?'<br>'+escHtml(tpl.email):'')+(tpl.legal?'<br><small style="color:#aaa">'+escHtml(tpl.legal)+'</small>':'')+'</div></div>'
      + '<div><div class="apl">Client</div><div class="apn">'+escHtml(doc.cn||'—')+'</div>'
        + '<div class="api">'+(doc.ca?escHtml(doc.ca)+'<br>':'')+escHtml(doc.cv||'')+(doc.ct?'<br>'+escHtml(doc.ct):'')+(doc.ce?'<br>'+escHtml(doc.ce):'')+(doc.csiret?'<br>SIRET\u00a0: '+escHtml(doc.csiret):'')+(doc.ctva?'<br>TVA intracom.\u00a0: '+escHtml(doc.ctva):'')+(vehStr?'<br><br><strong>V\u00e9hicule\u00a0:</strong> '+vehStr:'')+(doc.vim?'<br>Immat.\u00a0: <strong>'+escHtml(doc.vim.toUpperCase())+'</strong>':'')+'</div></div>'
    + '</div>'
    + (linesHTML?'<table class="adt"><thead><tr><th>D\u00e9signation</th><th style="text-align:center">Qt\u00e9</th><th style="text-align:right">PU\u00a0HT</th><th style="text-align:right">Remise</th><th style="text-align:right">Total\u00a0HT</th></tr></thead><tbody>'+linesHTML+'</tbody></table>':'')
    + '<div class="abox"><div class="abox-t">D\u00e9tail de l\u2019acompte</div>'
      + '<div class="ar"><span>Total TTC du document</span><span>'+fmt(ac.ttc)+'</span></div>'
      + '<div class="ar big"><span>Acompte re\u00e7u</span><span>'+fmt(ac.montant)+'</span></div>'
      + '<div class="ar"><span>Mode de paiement</span><span>'+escHtml(ac.mode||'')+'</span></div>'
      + '<div class="ar solde"><span>Solde restant \u00e0 r\u00e9gler</span><span>'+fmt(ac.solde)+'</span></div>'
    + '</div>'
    + '<div class="sig">'
      + '<div class="sig-b"><div class="sig-l">Signature prestataire</div><div style="height:60px"></div></div>'
      + '<div class="sig-b"><div class="sig-l">Signature client (bon pour accord)</div><div style="height:60px"></div></div>'
    + '</div>'
    + (tpl.showFooter!==false&&tpl.footer?'<div style="margin-top:22px;padding-top:10px;border-top:1px solid #eee;font-size:11px;color:#888;text-align:center">'+escHtml(tpl.footer).replace(/\n/g,'<br>')+'</div>':'');
}

// ── Totaux et suivi de la saisie ────────────────────────────────────────────
function onFormChange() {
  if ($('t-form').classList.contains('on')) triggerAutoSave();
}

function calcTotaux() {
  var brut = lines.reduce(function(s, l) { return s + lineGrossHT(l); }, 0);
  var netLignes = lines.reduce(function(s, l) { return s + lineNetHT(l); }, 0);
  var remiseLignes = Math.max(0, brut - netLignes);
  var rg = getRemiseGlobale(netLignes);
  var ht = Math.max(0, netLignes - rg.eur), taux = curTvaRate();
  $('t-row-brut').style.display = remiseLignes > 0.005 || rg.eur > 0.005 ? '' : 'none';
  $('t-brut').textContent = fmt(brut);
  $('t-row-remlignes').style.display = remiseLignes > 0.005 ? '' : 'none';
  $('t-remlignes').textContent = '− ' + fmt(remiseLignes);
  $('t-remg-val').textContent = rg.eur > 0.005 ? '− ' + fmt(rg.eur) : '';
  $('t-ht').textContent = fmt(ht);
  $('t-tva-lbl').textContent = 'TVA (' + (parseFloat($('f-tva').value) || 0) + ' %)';
  $('t-tva').textContent = fmt(ht * taux);
  $('t-ttc').textContent = fmt(ht * (1 + taux));
  $('fb-ht').textContent = fmt(ht) + ' HT';
  $('fb-ttc').textContent = fmt(ht * (1 + taux));
}

// ============================================================
//  PAIEMENTS (règlements reçus sur une facture)
// ============================================================
// Le compte pro est tenu chez Legal Place : chaque encaissement (CB, virement,
// espèces…) est enregistré sur sa facture dans doc.paiements[] =
// {id, date, montant, mode, ref, note, pointe} pour pouvoir rapprocher une
// ligne du relevé bancaire de la facture correspondante (journal des
// encaissements dans l'onglet Liste, recherche par montant/référence).
// L'acompte (doc.acompte) compte comme un règlement.
var currentPaiements = [];
var _paieDocId = null;

function docReglements(d) {
  var list = [];
  if (d.acompte && d.acompte.recu) {
    list.push({ id: 'acompte', date: d.acompte.date, montant: d.acompte.montant || 0, mode: d.acompte.mode || '', ref: '', note: 'Acompte', pointe: !!d.acompte.pointe, acompte: true });
  }
  return list.concat(d.paiements || []);
}

function docEncaisse(d) {
  return docReglements(d).reduce(function(s, p) { return s + (p.montant || 0); }, 0);
}

// Part de la facture qu'aucun paiement enregistré n'explique
function docSansDetail(d) {
  return Math.max(0, Math.round(((d.ttc || 0) - docEncaisse(d)) * 100) / 100);
}
// Une facture marquée « payée » ne doit plus rien, même si son paiement n'a pas
// été détaillé (les anciennes, d'avant le suivi des paiements).
// Même règle côté serveur : _lib/paiement.js et mcp.js.
function docResteDu(d) { return d.statut === 'payé' ? 0 : docSansDetail(d); }
function docRecu(d) { return docEncaisse(d) + (d.statut === 'payé' ? docSansDetail(d) : 0); }

// `duJour` : la facture vient d'être marquée payée, le règlement est d'aujourd'hui.
// Sinon, un paiement jamais détaillé reste daté du jour de la facture.
function openPaiementModal(docId, duJour) {
  var doc = loadDocs().find(function(d) { return d.id === docId; });
  if (!doc) return;
  _paieDocId = docId;
  $('paie-titre').textContent = [doc.num || 'Facture', doc.cn].filter(Boolean).join(' · ');
  $('paie-date').value = doc.statut === 'payé' && doc.date && docSansDetail(doc) > 0.005 && duJour !== true ? doc.date : today();
  $('paie-mode').value = 'Carte bancaire';
  $('paie-ref').value = '';
  $('paie-note').value = '';
  renderPaiementModal(doc);
  $('paie-montant').value = docSansDetail(doc).toFixed(2);
  $('paiement-modal').classList.add('open');
}

// ── Paiement en ligne (Stripe, fonction netlify/function/paiement) ──
// Chaque facture payable reçoit un jeton aléatoire `payToken` ; le lien
// https://areprog.fr/payer?f=<id>&t=<jeton> mène à la page de paiement Stripe
// pour le reste dû (recalculé côté serveur), et le règlement s'ajoute tout seul
// à doc.paiements[] (mode « Carte bancaire (en ligne) ») via le webhook Stripe.
function docPayableEnLigne(doc) {
  // Le document doit être enregistré : le serveur le relit dans Firestore.
  if (!doc || doc.statut === 'annulé' || !loadDocs().some(function(d) { return d.id === doc.id; })) return false;
  if (doc.type === 'devis') return acompteAPayer(doc) > 0;
  return doc.type === 'facture' && docResteDu(doc) > 0;
}
// Acompte demandé sur un devis (bouton « 💶 Devis + acompte » des Réparations), pas encore payé.
function acompteAPayer(doc) {
  if (!doc || doc.type !== 'devis' || !doc.acompteDemande || (doc.acompte && doc.acompte.recu)) return 0;
  return Math.round((Number(doc.acompteDemande.montant) || 0) * 100) / 100;
}
// Montant que le lien de paiement fait régler : acompte (devis) ou reste dû (facture).
function montantEnLigne(doc) { return doc && doc.type === 'devis' ? acompteAPayer(doc) : docResteDu(doc); }

function lienPaiementDoc(doc) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(doc.payToken || '')) {
    var b = new Uint8Array(18);
    crypto.getRandomValues(b);
    var jeton = btoa(String.fromCharCode.apply(null, b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    var docs = loadDocs();
    var idx = docs.findIndex(function(d) { return d.id === doc.id; });
    if (idx >= 0) {
      docs[idx].payToken = jeton;
      saveDocs(docs);
    }
    doc.payToken = jeton;
  }
  return 'https://areprog.fr/payer?f=' + encodeURIComponent(doc.id) + '&t=' + encodeURIComponent(doc.payToken);
}

function copierLienPaiement(docId) {
  var doc = loadDocs().find(function(d) { return d.id === (docId || _paieDocId); });
  if (!docPayableEnLigne(doc)) { toast('Rien à régler en ligne sur cette facture', 'attention'); return; }
  copierTexte(lienPaiementDoc(doc), 'Lien de paiement copié : ' + fmt(montantEnLigne(doc)));
}

function closePaiementModal() {
  $('paiement-modal').classList.remove('open');
  _paieDocId = null;
}

function renderPaiementModal(doc) {
  var reste = docResteDu(doc), regl = docReglements(doc), flou = doc.statut === 'payé' ? docSansDetail(doc) : 0;
  $('paie-ttc').textContent = fmt(doc.ttc);
  $('paie-encaisse').textContent = fmt(docRecu(doc));
  $('paie-reste').textContent = fmt(reste);
  $('paie-reste').className = reste > 0.005 ? 'is-att' : 'is-ok';
  $('paie-lien-btn').style.display = reste > 0.005 && doc.statut !== 'annulé' ? '' : 'none';
  $('paie-list').innerHTML = regl.map(function(p) {
    return '<div class="paie-l"><div><b class="num">' + fmt(p.montant) + '</b> · ' + escHtml(p.mode || 'Mode non précisé') + '<div class="lig-s">' + escHtml([fmtDate(p.date), p.ref, p.note].filter(Boolean).join(' · ')) + '</div></div>'
      + (p.acompte ? '' : '<button type="button" class="ibtn ibtn-s is-rouge" onclick="deletePaiement(\'' + escHtml(String(p.id)) + '\')" aria-label="Supprimer ce paiement" title="Supprimer ce paiement">' + icone('trash') + '</button>') + '</div>';
  }).join('') + (flou > 0.005 ? '<p class="fr-aide paie-flou">' + (regl.length ? fmt(flou) + ' payés sans détail.' : 'Payée sans détail.') + ' Précisez la date et le mode pour retrouver ce paiement sur votre relevé.</p>' : '');
}

// Enregistre la facture modifiée par la fenêtre des paiements
function _savePaiementDoc(docs, idx) {
  saveDocs(docs);
  renderPaiementModal(docs[idx]);
  $('paie-montant').value = docSansDetail(docs[idx]).toFixed(2);
  rafraichir();
}

function ajouterPaiement() {
  var montant = Math.round((parseFloat(String($('paie-montant').value).replace(',', '.')) || 0) * 100) / 100;
  if (montant <= 0) { champManquant('Indiquez le montant reçu', 'paie-montant'); return; }
  if (!$('paie-date').value) { champManquant('Indiquez la date du paiement', 'paie-date'); return; }
  var docs = loadDocs();
  var idx = docs.findIndex(function(d) { return d.id === _paieDocId; });
  if (idx < 0) return;
  var doc = docs[idx];
  doc.paiements = (doc.paiements || []).concat([{ id: 'p' + Date.now(), date: $('paie-date').value, montant: montant, mode: $('paie-mode').value,
    ref: $('paie-ref').value.trim(), note: $('paie-note').value.trim(), pointe: false }]);
  var regle = docSansDetail(doc) <= 0.005;
  if (doc.statut !== 'annulé' && regle) doc.statut = 'payé';
  else if (doc.statut === 'créé') doc.statut = 'envoyé'; // un règlement partiel : la facture n'est plus un brouillon
  _savePaiementDoc(docs, idx);
  $('paie-ref').value = '';
  $('paie-note').value = '';
  toast('Paiement de ' + fmt(montant) + ' enregistré', 'ok', { detail: (doc.num || '') + (regle ? ' · facture réglée' : ' · reste ' + fmt(docSansDetail(doc)) + (doc.statut === 'payé' ? ' à préciser' : '')) });
  if (regle) closePaiementModal();
}

async function deletePaiement(pid) {
  if (!await confirmer('Supprimer ce paiement ?', { texte: 'La facture redevient à encaisser pour ce montant.', ok: 'Supprimer', danger: true })) return;
  var docs = loadDocs();
  var idx = docs.findIndex(function(d) { return d.id === _paieDocId; });
  if (idx < 0) return;
  var doc = docs[idx];
  doc.paiements = (doc.paiements || []).filter(function(p) { return String(p.id) !== pid; });
  if (doc.statut === 'payé' && docSansDetail(doc) > 0.005) doc.statut = 'envoyé';
  _savePaiementDoc(docs, idx);
}

// ── Lecture du formulaire et enregistrement ─────────────────────────────────
function lireForm() {
  var lignes = lines.filter(function(l) { return (l.label || '').trim() || l.pu || l.desc; });
  var brut = lignes.reduce(function(s, l) { return s + lineGrossHT(l); }, 0);
  var netLignes = lignes.reduce(function(s, l) { return s + lineNetHT(l); }, 0);
  var remiseLignes = Math.max(0, brut - netLignes);
  var rg = getRemiseGlobale(netLignes);
  var ht = Math.max(0, netLignes - rg.eur), taux = curTvaRate();
  var val = function(id) { return $(id).value.trim(); };
  return JSON.parse(JSON.stringify({
    id: editId || undefined,
    type: $('f-type').value,
    num: val('f-num'),
    date: $('f-date').value,
    ech: $('f-ech').value,
    statut: $('f-statut').value,
    clientId: _clientActuel || undefined,
    cn: val('f-cnom'),
    ca: val('f-cadr'),
    cv: val('f-cville'),
    ct: val('f-ctel'),
    ce: val('f-cemail'),
    csiret: val('f-csiret'),
    ctva: val('f-ctva'),
    vm: val('f-vm'),
    vmo: val('f-vmo'),
    vmot: val('f-vmot'),
    van: val('f-van'),
    vim: val('f-vim').toUpperCase(),
    vkm: val('f-vkm'),
    lines: lignes,
    gains: currentGains || null,
    customGains: $('f-gains').value.split('\n').map(function(g) { return g.trim(); }).filter(Boolean),
    tvaRate: parseFloat($('f-tva').value),
    htBrut: brut,
    remiseLignes: remiseLignes,
    remiseGlobale: { type: rg.type, val: rg.val, montant: rg.eur },
    remiseTotale: remiseLignes + rg.eur,
    ht: ht,
    tva: ht * taux,
    ttc: ht * (1 + taux),
    notes: $('f-notes').value,
    nint: $('f-nint').value,
    acompte: currentAcompte || null,
    paiements: currentPaiements || [],
    motif: $('f-motif').value,
    delai: $('f-delai').value,
    sigclient: $('f-sigclient').checked,
    accordUsage: getAccordUsage(),
    // Demande (« collection:id ») dont ce devis est issu
    demandeRef: _demandeActuelle || _complementActuel || null,
    // Devis complémentaire d'un dossier de réparation : même demandeRef (il
    // apparaît dans l'espace client), sans remplacer le devis initial.
    complementDe: _complementActuel || null
  }));
}

// ============================================================
//  SAVE / LOAD
// ============================================================
function buildObj() {
  var o = lireForm();
  if (!o.id) o.id = Date.now();
  return garderChampsServeur(o);
}

// Un document déjà enregistré garde tout ce que le formulaire n'affiche pas
// (trace des envois et des relances, lien de paiement, dossiers d'une facture
// groupée…) et ce qui a changé ailleurs pendant la saisie : règlements reçus en
// ligne, statut.
function garderChampsServeur(obj) {
  var avant = editId ? loadDocs().find(function(d) { return d.id === obj.id; }) : null;
  if (!avant) return obj;
  var r = Object.assign({}, avant, obj);
  r.paiements = avant.paiements || [];
  if (avant.acompte && avant.acompte.recu && (avant.acompte.enLigne || !(obj.acompte && obj.acompte.recu))) r.acompte = avant.acompte;
  if (avant.statut !== _formStatut && obj.statut === _formStatut) r.statut = avant.statut;
  if (obj.type !== avant.type) ['payToken', 'acompteDemande', 'reponseClient', 'envoiPropose', 'lastEmailAt', 'lastEmailTo', 'relances'].forEach(function(k) { delete r[k]; });
  return r;
}

// Enregistre le document affiché. Rend le document, ou null s'il manque le client.
function saveDoc(silencieux) {
  var doc = buildObj(), neuf = !editId;
  if (!doc.cn) { formClientMontrer(false); champManquant('Indiquez le nom du client', 'f-cnom'); return null; }
  var docs = loadDocs();
  var pris = docs.find(function(d) { return d.id !== doc.id && doc.num && d.num === doc.num; });
  if (pris && doc.num === _formNum) { doc.num = genNum(DOC_PREFIXES[doc.type]); $('f-num').value = doc.num; } // pris entre-temps
  else if (pris && doc.num !== loadedNum) { champManquant('Le numéro ' + doc.num + ' est déjà utilisé (' + (pris.cn || 'autre document') + ')', 'f-num'); return null; }
  var fait = rangerClient(doc);
  var i = docs.findIndex(function(d) { return d.id === doc.id; });
  if (i >= 0) docs[i] = doc; else docs.unshift(doc);
  editId = doc.id;
  loadedType = doc.type;
  loadedNum = doc.num;
  _clientActuel = doc.clientId;
  saveDocs(docs);
  if (_demandeActuelle && doc.type === 'devis') lierDevisALaDemande(_demandeActuelle, doc);
  if (_complementActuel) lierComplement(_complementActuel, doc);
  if (_rdvActuel && lierDocAuRdv(_rdvActuel, doc.id)) fait = [fait, 'Rattaché au rendez-vous'].filter(Boolean).join(' · ');
  clearTimeout(_autoSaveTimer);
  oublierBrouillon(_brouillonCle);
  _brouillonCle = String(doc.id);
  _formStatut = doc.statut;
  $('f-statut').value = doc.statut;
  _formRef = getFormHash();
  formTitre();
  formBoutons();
  formClientResume();
  setAutoSaveStatus('enregistre');
  rafraichir();
  if (!silencieux) toast((neuf ? nomDoc(doc.type) + ' ' + doc.num : doc.num) + (doc.type === 'facture' ? ' enregistrée' : ' enregistré'), 'ok', { detail: fait });
  return doc;
}

// Relie le devis enregistré à la demande dont il est issu : le même devis se rouvrira
// au lieu d'en créer un autre, et la demande quitte « À traiter ».
function lierDevisALaDemande(ref, doc) {
  var d = trouverDemande(ref);
  if (!d || !db) return;
  var maj = {
    devisId: doc.id,
    devisDraft: {
      lignes: (doc.lines || []).map(function(l) {
        return { label: l.label || '', qte: l.qte || 1, pu: l.pu || 0, desc: l.desc || '', ref: l.ref || '', remise: l.remise || 0, remiseType: l.remiseType || 'pct' };
      }),
      total: doc.ht,
      aTarifer: (doc.lines || []).filter(function(l) { return !l.pu && !l.offert; }).length
    }
  };
  if (d.statut === 'nouveau') maj.status = 'traite';
  majDemande(ref, maj).catch(function() {});
}

// Met un document dans le formulaire. `brouillon` : saisie non enregistrée reprise.
function loadDocData(doc, brouillon) {
  if (!doc) return;
  if (!brouillon || brouillon.cle !== _brouillonCle) mettreDeCote();
  editId = doc.id || null;
  _brouillonCle = brouillon ? brouillon.cle : String(doc.id);
  _complementActuel = doc.type === 'devis' && doc.complementDe ? doc.complementDe : null;
  _demandeActuelle = _complementActuel || doc.complementDe ? null : (doc.demandeRef || null);
  _rdvActuel = brouillon ? brouillon.rdv || null : null;
  _clientActuel = doc.clientId || null;
  loadedType = doc.type || 'devis';
  loadedNum = doc.num || '';
  $('f-type').value = loadedType;
  $('f-num').value = loadedNum;
  $('f-date').value = doc.date || today();
  $('f-ech').value = doc.ech || '';
  _formStatut = doc.statut || 'créé';
  remplirStatuts(loadedType, _formStatut);
  [['f-cnom', 'cn'], ['f-cadr', 'ca'], ['f-cville', 'cv'], ['f-ctel', 'ct'], ['f-cemail', 'ce'], ['f-csiret', 'csiret'], ['f-ctva', 'ctva'],
   ['f-vm', 'vm'], ['f-vmo', 'vmo'], ['f-vmot', 'vmot'], ['f-van', 'van'], ['f-vim', 'vim'], ['f-vkm', 'vkm'],
   ['f-notes', 'notes'], ['f-nint', 'nint'], ['f-motif', 'motif'], ['f-delai', 'delai']]
    .forEach(function(x) { $(x[0]).value = doc[x[1]] || ''; });
  $('f-cnom-results').style.display = 'none';
  $('f-sigclient').checked = !!doc.sigclient;
  $('f-tva').value = String(doc.tvaRate || 0);
  lines = JSON.parse(JSON.stringify(doc.lines || []));
  lines.forEach(function(l) { if (!l.id) l.id = Date.now() + Math.random(); });
  _lignesOuvertes = {};
  currentGains = doc.gains || null;
  currentAcompte = doc.acompte || null;
  currentPaiements = JSON.parse(JSON.stringify(doc.paiements || []));
  // Gains personnalisés, sinon ceux du catalogue
  $('f-gains').value = (doc.customGains && doc.customGains.length ? doc.customGains : buildGainsFromLines(doc.lines || [])).join('\n');
  previewGainsBadge();
  setAccordUsage(doc.accordUsage);
  applyRemiseGlobaleFromDoc(doc);
  onTypeChange();
  if (!editId) { $('f-num').value = _formNum = genNum(DOC_PREFIXES[loadedType]); }
  if (lines.length) renderLines(); else addLine();
  formPret(!!brouillon);
  showTab('form');
}

function loadDoc(docId) {
  var doc = loadDocs().find(function(d) { return d.id === docId; });
  if (!doc) { toast('Ce document n\'existe plus', 'erreur'); return; }
  // Une saisie non enregistrée de ce même document reprend où elle en était
  if (editId === docId && formModifie()) { showTab('form'); return; }
  loadDocData(doc);
}

// ── Supprimer, annuler, dupliquer, facturer ─────────────────────────────────
// Une facture remise au client ne se supprime pas, et un brouillon seulement
// s'il porte le dernier numéro : la numérotation doit rester continue.
function docSupprimable(d) {
  if (d.type !== 'facture') return true;
  if (d.statut !== 'créé' || d.lastEmailAt || docReglements(d).length) return false;
  var serie = String(d.num || '').replace(/\d+$/, ''), n = parseInt(String(d.num || '').slice(serie.length), 10) || 0;
  return !loadDocs().some(function(x) { return x.id !== d.id && String(x.num || '').indexOf(serie) === 0 && (parseInt(String(x.num).slice(serie.length), 10) || 0) > n; });
}

async function deleteDoc(docId) {
  var doc = loadDocs().find(function(d) { return d.id === docId; });
  if (!doc) return;
  if (!docSupprimable(doc)) { annulerDoc(docId); return; }
  if (!await confirmer('Supprimer ' + (doc.num || 'ce document') + ' ?', { texte: [doc.cn, fmt(doc.ttc)].filter(Boolean).join(' · ') + (doc.lastEmailAt ? '\nIl a déjà été envoyé au client.' : ''), ok: 'Supprimer', danger: true })) return;
  supprimerFiche('docs', docId);
  oublierBrouillon(String(docId));
  if (editId === docId) { _formRef = null; resetForm(false); if (ongletCourant() === 'form') formRetour(); }
  if (panneauOuvert('doc-' + docId)) fermerPanneau();
  rafraichir();
  toast((doc.num || 'Document') + ' supprimé' + (doc.type === 'facture' ? 'e' : ''), 'ok', { action: { texte: 'Annuler', fn: function() { saveDocs([doc].concat(loadDocs())); rafraichir(); } } });
}

async function annulerDoc(docId) {
  var doc = loadDocs().find(function(d) { return d.id === docId; });
  if (!doc) return;
  var facture = doc.type === 'facture';
  if (!await confirmer('Annuler ' + (doc.num || 'ce document') + ' ?', {
    texte: facture ? 'Une facture ne se supprime pas : elle garde son numéro et passe en « Annulée ». Elle ne compte plus dans vos chiffres.' : 'Le document reste consultable, en « Annulé ».',
    ok: facture ? 'Annuler la facture' : 'Annuler le document', annuler: 'Retour', danger: true })) return;
  quickSetStatus(docId, 'annulé');
}

// ============================================================
//  APERÇU / PRINT
// ============================================================
function renderDocHTML(doc, tplOverride) {
  var tpl = tplOverride || loadTemplate();
  var accentColor = sanitizeCssColor(tpl.color || '#1E90FF');
  var brutHT = (doc.lines || []).reduce(function(s,l){ return s + lineGrossHT(l); }, 0);
  var netLignesHT = (doc.lines || []).reduce(function(s,l){ return s + lineNetHT(l); }, 0);
  var remiseLignes = Math.max(0, brutHT - netLignesHT);
  var rgObj = doc.remiseGlobale || { type: 'none', val: 0, montant: 0 };
  var rgEur = (typeof rgObj.montant === 'number' && rgObj.montant > 0) ? rgObj.montant : 0;
  var ht = Math.max(0, netLignesHT - rgEur);
  var tvaRate = (doc.tvaRate || 0) / 100;
  var tva = ht * tvaRate;
  var ttc = ht + tva;
  var hasRemise = remiseLignes > 0.005 || rgEur > 0.005;
  var isDevis = doc.type === 'devis';
  var isOrdre = doc.type === 'ordre';
  var gains = buildGainsFromLines(doc.lines);
  var vehStr = [escHtml(doc.vm||''), escHtml(doc.vmo||''), escHtml(doc.vmot||''), doc.van ? '(' + escHtml(doc.van) + ')' : ''].filter(Boolean).join(' ');

  var acompteNotice = (doc.acompte && doc.acompte.recu)
    ? '<div class="d-notice" style="background:rgba(168,85,247,.12);border-left:3px solid #a855f7;color:#a855f7">'
      + '\ud83d\udcb6\u00a0Acompte re\u00e7u\u00a0: <strong>' + fmt(doc.acompte.montant) + '</strong>'
      + ' via ' + escHtml(doc.acompte.mode||'') + ' le ' + fmtDate(doc.acompte.date)
      + ' \u2014 Solde restant\u00a0: <strong>' + fmt(doc.acompte.solde) + '</strong></div>'
    : '';
  // Règlements enregistrés (voir PAIEMENTS) : ils remplacent la notice
  // d'acompte, l'acompte figurant déjà dans la liste des règlements.
  var regl = doc.type === 'facture' && (doc.paiements || []).length ? docReglements(doc) : null;
  if (regl) acompteNotice = '';
  var reglStr = regl ? regl.map(function(p) {
    return '<strong>' + fmt(p.montant || 0) + '</strong> par ' + escHtml(p.mode || '') + ' le ' + fmtDate(p.date);
  }).join(' · ') : '';
  var reste = regl ? docResteDu(doc) : 0;
  var noticeHTML = (regl && reste <= 0.005)
    ? '<div class="d-notice paye">✓ FACTURE RÉGLÉE — ' + reglStr + '</div>'
    : regl
    ? '<div class="d-notice facture">📄 Facture émise le ' + fmtDate(doc.date) + ' — Règlement à réception.</div>'
      + '<div class="d-notice" style="background:rgba(168,85,247,.12);border-left:3px solid #a855f7;color:#7e22ce">'
      + '💳\u00a0Règlements reçus\u00a0: ' + reglStr + ' — Reste à payer\u00a0: <strong>' + fmt(reste) + '</strong></div>'
    : doc.statut === 'payé'
    ? '<div class="d-notice paye">✓ FACTURE RÉGLÉE — Paiement reçu</div>'
    : (isOrdre
      ? '<div class="d-notice" style="background:rgba(234,88,12,.1);border-left:3px solid #ea580c;color:#ea580c;font-size:12px">🔧 Ordre de réparation établi conformément au Décret n°78-993 du 4 octobre 1978 et au Code de la consommation (art. R224-22). Travaux autorisés par le client. Kilométrage enregistré à l\'entrée du véhicule.</div>'
      : (isDevis
        ? '<div class="d-notice devis">⏳ Ce devis est valable ' + (tpl.validite||30) + ' jours à compter du ' + fmtDate(doc.date) + (doc.acompte && doc.acompte.recu ? '' : ' — Paiement après intervention.') + '</div>'
        : '<div class="d-notice facture">📄 Facture émise le ' + fmtDate(doc.date) + ' — Règlement à réception.</div>'))
    + acompteNotice;

  var linesHTML = doc.lines.map(function(l) {
    var rVal = parseFloat(l.remise) || 0;
    var puStr = l.offert ? '<span style="color:#22c55e;font-weight:700">Offert</span>' : fmt(l.pu);
    var remStr;
    if (l.offert || rVal <= 0) remStr = '<span style="color:#bbb">—</span>';
    else if (l.remiseType === 'eur') remStr = '− ' + fmt(rVal);
    else remStr = '− ' + (Math.round(rVal * 100) / 100).toString().replace('.', ',') + ' %';
    var htStr = l.offert ? '<span style="color:#22c55e;font-weight:700">Offert</span>' : fmt(lineNetHT(l));
    var ttcStr = l.offert ? '<span style="color:#22c55e;font-weight:700">Offert</span>' : '<strong>' + fmt(lineNetHT(l) * (1 + tvaRate)) + '</strong>';
    var refStr = l.ref ? 'Réf : ' + escHtml(l.ref) : '';
    var descRowText = [refStr, l.desc ? escHtml(l.desc) : ''].filter(Boolean).join(' — ');
    var descRow = descRowText ? '<tr><td colspan="6" style="padding-top:2px;padding-bottom:8px;font-size:12px;color:#888;font-style:italic">' + descRowText + '</td></tr>' : '';
    return '<tr><td>' + escHtml(l.label || '—') + '</td><td>' + (l.qte != null ? l.qte : 1) + '</td><td>' + puStr + '</td><td>' + remStr + '</td><td>' + htStr + '</td><td>' + ttcStr + '</td></tr>' + descRow;
  }).join('');

  var gainsHTML = '';
  // Priorité 1 : gains personnalisés du document
  // Priorité 2 : gains OLSX numériques
  // Priorité 3 : gains du catalogue par prestation
  var customGainsArr = doc.customGains && doc.customGains.length ? doc.customGains : null;
  if (customGainsArr && tpl.showGains !== false) {
    gainsHTML = '<div class="d-gains"><div class="d-gains-title">✦ Bénéfices de votre prestation</div><div class="d-gains-grid">'
      + customGainsArr.map(function(g){return '<div class="d-gain">'+escHtml(g)+'</div>';}).join('')
      + '</div></div>';
  } else if (doc.gains && (doc.gains.chOrig || doc.gains.ch || doc.gains.nm || doc.gains.conso)) {
    var g = doc.gains;
    var items = [];
    if (g.chOrig && g.ch) items.push({lbl:'Puissance', val:'+'+(g.ch-g.chOrig)+' ch', sub:g.chOrig+' → '+g.ch+' ch'});
    if (g.nmOrig && g.nm) items.push({lbl:'Couple', val:'+'+(g.nm-g.nmOrig)+' Nm', sub:g.nmOrig+' → '+g.nm+' Nm'});
    if (g.conso) items.push({lbl:'Consommation', val:g.conso, sub:'estimation'});
    if (items.length) {
      gainsHTML = '<div class="d-gains-olsx"><div class="d-gains-olsx-title">✦ Gains estimés pour ce véhicule</div><div class="d-gains-olsx-grid">'
        + items.map(function(it){ return '<div class="d-gains-olsx-item"><div class="d-gains-olsx-val">'+it.val+'</div><div class="d-gains-olsx-lbl">'+it.lbl+'</div></div>'; }).join('')
        + '</div></div>';
    }
  } else if (gains.length && tpl.showGains !== false) {
    gainsHTML = '<div class="d-gains"><div class="d-gains-title">✦ Bénéfices de votre prestation</div><div class="d-gains-grid">'
      + gains.map(function(g){return '<div class="d-gain">'+g+'</div>';}).join('')
      + '</div></div>';
  }
  if (customGainsArr && !tpl.showGains) gainsHTML = '';

  return '<div class="d-header" style="border-bottom:2px solid ' + accentColor + '22">'
    + '<div><div class="d-brand">' + buildLogoHTML(tpl) + '</div>'
    + '<div class="d-brand-info">' + escHtml(tpl.activite||'')
    + (tpl.zones ? '<br>' + escHtml(tpl.zones) : '')
    + (tpl.tel ? '<br>' + escHtml(tpl.tel) : '')
    + (tpl.email ? ' &nbsp;·&nbsp; ' + escHtml(tpl.email) : '')
    + (tpl.web ? ' &nbsp;·&nbsp; ' + escHtml(tpl.web) : '')
    + '</div></div>'
    + '<div class="d-right">'
    + '<div class="d-type">' + (isOrdre ? 'ORDRE DE RÉPARATION' : isDevis ? 'DEVIS' : 'FACTURE') + '</div>'
    + '<div class="d-num">' + (doc.num || '—') + '</div>'
    + '<div class="d-date">Émis le ' + fmtDate(doc.date) + '</div>'
    + (doc.ech ? '<div class="d-date">' + (isOrdre ? 'Restitution prévue le' : isDevis ? 'Valable jusqu\'au' : 'Échéance') + ' ' + fmtDate(doc.ech) + '</div>' : '')
    + '</div></div>'
    + '<div class="d-parties">'
    + '<div class="d-party"><div class="d-party-label">Prestataire</div><div class="d-party-name">' + escHtml(tpl.nom||'AREPROG') + '</div>'
    + '<div class="d-party-info">' + escHtml(tpl.activite||'')
    + (tpl.zones ? '<br>' + escHtml(tpl.zones) : '')
    + (tpl.adresse ? '<br>' + escHtml(tpl.adresse) : '')
    + (tpl.tel ? '<br>' + escHtml(tpl.tel) : '')
    + (tpl.email ? '<br>' + escHtml(tpl.email) : '')
    + (tpl.web ? '<br>' + escHtml(tpl.web) : '')
    + (tpl.legal ? '<br><small style="color:#aaa">' + escHtml(tpl.legal) + '</small>' : '')
    + '</div></div>'
    + '<div class="d-party"><div class="d-party-label">Client</div><div class="d-party-name">' + escHtml(doc.cn || '—') + '</div>'
    + '<div class="d-party-info">'
    + (doc.ca ? escHtml(doc.ca) + '<br>' : '') + escHtml(doc.cv || '')
    + (doc.ct ? '<br>' + escHtml(doc.ct) : '')
    + (doc.ce ? '<br>' + escHtml(doc.ce) : '')
    + (doc.csiret ? '<br>SIRET : ' + escHtml(doc.csiret) : '')
    + (doc.ctva ? '<br>TVA intracom. : ' + escHtml(doc.ctva) : '')
    + (vehStr ? '<br><br><strong>Véhicule :</strong> ' + vehStr : '')
    + (doc.vim ? '<br>Immatriculation : <strong>' + escHtml(doc.vim.toUpperCase()) + '</strong>' : '')
    + (doc.vkm ? '<br>Kilométrage : <strong>' + escHtml(fmtKm(doc.vkm)) + '</strong>' : '')
    + '</div></div></div>'
    + noticeHTML
    + (isOrdre && doc.motif ? '<div style="margin:14px 0;padding:12px 16px;background:#f9fafb;border-left:3px solid #ea580c;border-radius:4px"><strong style="font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:#ea580c">Motif d\'entrée</strong><p style="margin:6px 0 0;color:#333;font-size:13px">' + escHtml(doc.motif).replace(/\n/g,'<br>') + '</p></div>' : '')
    + (isOrdre && doc.delai ? '<div style="margin:8px 0 14px;font-size:13px;color:#555">⏱ <strong>Délai d\'immobilisation estimé :</strong> ' + escHtml(doc.delai) + '</div>' : '')
    + '<table class="d-table"><thead><tr>'
    + '<th style="width:32%">Désignation</th>'
    + '<th style="width:7%;text-align:right">Qté</th>'
    + '<th style="width:14%;text-align:right">PU HT</th>'
    + '<th style="width:12%;text-align:right">Remise</th>'
    + '<th style="width:16%;text-align:right">Total HT</th>'
    + '<th style="width:19%;text-align:right">Total TTC</th>'
    + '</tr></thead><tbody>' + linesHTML + '</tbody></table>'
    + '<div class="d-totaux"><div class="d-totaux-box">'
    + (hasRemise ? '<div class="d-tot-row"><span>Sous-total HT</span><span>' + fmt(brutHT) + '</span></div>' : '')
    + (remiseLignes > 0.005 ? '<div class="d-tot-row"><span>Remise sur prestations</span><span style="color:#16a34a">− ' + fmt(remiseLignes) + '</span></div>' : '')
    + (rgEur > 0.005 ? '<div class="d-tot-row"><span>Remise globale' + (rgObj.type === 'pct' ? ' (−' + (Math.round((rgObj.val||0)*100)/100).toString().replace('.', ',') + ' %)' : '') + '</span><span style="color:#16a34a">− ' + fmt(rgEur) + '</span></div>' : '')
    + '<div class="d-tot-row"><span>Total HT</span><span>' + fmt(ht) + '</span></div>'
    + '<div class="d-tot-row"><span>TVA (' + (doc.tvaRate || 0) + ' %)</span><span>' + fmt(tva) + '</span></div>'
    + '<div class="d-tot-row big" style="color:' + accentColor + '"><span>TOTAL TTC</span><span>' + fmt(ttc) + '</span></div>'
    + '</div></div>'
    + gainsHTML
    + (doc.notes ? '<div class="d-notes"><strong>Conditions & mentions</strong><p>' + escHtml(doc.notes).replace(/\n/g,'<br>') + '</p></div>' : '')
    + (isOrdre ? '<div style="margin-top:28px;display:flex;gap:40px;border-top:1px solid #e5e7eb;padding-top:20px">'
      + '<div style="flex:1"><div style="font-size:11px;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:12px">Signature du client</div>'
      + (doc.sigclient ? '<div style="font-size:12px;color:#16a34a;font-weight:600">✓ Accord client enregistré</div>' : '<div style="border-bottom:1px solid #ccc;height:40px;margin-bottom:6px"></div><div style="font-size:11px;color:#888">Lu et approuvé — Date : ___________</div>')
      + '</div>'
      + '<div style="flex:1"><div style="font-size:11px;text-transform:uppercase;letter-spacing:.8px;color:#888;margin-bottom:12px">Signature du technicien</div><div style="border-bottom:1px solid #ccc;height:40px"></div></div>'
      + '</div>' : '')
    + (tpl.showFooter !== false ? '<div class="d-footer">' + escHtml(tpl.footer||'').replace(/\n/g,'<br>') + '</div>' : '')
    + buildAnnexeHTML(doc, tpl);
}

// Construit le nom de fichier PDF : AREPROG_TYPE_NUMERO_CLIENT
function buildPdfTitle(doc) {
  var type = (doc.type === 'devis' ? 'Devis' : doc.type === 'ordre' ? 'OrdreReparation' : 'Facture');
  var num  = (doc.num || '').replace(/[^a-zA-Z0-9_-]/g, '-');
  var nom  = (doc.cn || 'Client').replace(/[^a-zA-Z0-9 _-]/g, '').trim().replace(/\s+/g, '-');
  return 'AREPROG_' + type + '_' + num + '_' + nom;
}

// Injecte le title dans la page (utilisé comme nom de fichier par le navigateur)
var _originalTitle = document.title;
function restoreTitle() {
  document.title = _originalTitle;
}

function openPreview() { afficherApercu(buildObj(), true); }
function previewDoc(docId) {
  var doc = loadDocs().find(function(d){ return d.id === docId; });
  if (doc) afficherApercu(doc);
}
function closeModal() {
  $('modal').classList.remove('open');
  resetMobilePrint();
  restoreTitle();
}
// Aperçu : le document garde sa largeur « papier » (780px) et on le réduit
// (CSS zoom) pour qu'il tienne dans l'écran, au lieu de tasser les colonnes.
function fitPreview() {
  var modal = $('modal'), inner = modal && modal.querySelector('.modal-inner');
  if (!inner || !modal.classList.contains('open')) return;
  var cs = getComputedStyle(modal);
  var avail = modal.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (avail > 0 && avail < 780) {
    inner.style.width = '780px';
    inner.style.maxWidth = 'none';
    inner.style.zoom = (avail / 780).toFixed(4);
  } else {
    inner.style.width = inner.style.maxWidth = inner.style.zoom = '';
  }
}
window.addEventListener('resize', fitPreview);

// Sur téléphone/tablette, window.print() ne fait rien dans l'app installée
// (mode standalone iOS) et imprime mal ailleurs : on génère le PDF et on
// l'ouvre via la feuille de partage (qui propose « Imprimer »).
function isTouchDevice() {
  return !!(window.matchMedia && window.matchMedia('(pointer:coarse)').matches);
}
var _mobilePdfFile = null;
async function printFromModal() {
  var title = $('modal').dataset.printTitle || _originalTitle;
  if (!isTouchDevice()) {
    document.title = title;
    window.print();
    setTimeout(restoreTitle, 2000); // après l'ouverture de la fenêtre d'impression
    return;
  }
  var btn = $('modal-print-btn');
  if (_mobilePdfFile) return partagerPdfMobile(btn);
  btn.disabled = true;
  texteBouton(btn, 'Préparation du PDF…');
  try {
    var b64 = await generatePdfBase64('preview');
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    _mobilePdfFile = new File([bytes], title.replace(/[\\/:*?"<>|]+/g, '-') + '.pdf', { type: 'application/pdf' });
  } catch (e) {
    toast('Le PDF n\'a pas pu être préparé', 'erreur', { detail: e.message });
    return;
  } finally {
    btn.disabled = false;
    texteBouton(btn, 'Imprimer / PDF');
  }
  partagerPdfMobile(btn);
}
async function partagerPdfMobile(btn) {
  var file = _mobilePdfFile;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // partage annulé
      // NotAllowedError : la préparation a pris trop de temps, le navigateur
      // exige un nouvel appui → le PDF est prêt, on le propose sur le bouton.
      if (e && e.name === 'NotAllowedError' && btn) { texteBouton(btn, 'Ouvrir le PDF'); return; }
    }
  }
  var a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 60000);
}
function resetMobilePrint() {
  _mobilePdfFile = null;
  var btn = $('modal-print-btn');
  btn.disabled = false;
  texteBouton(btn, 'Imprimer / PDF');
}

// ── Envoi d'un document au client ───────────────────────────────────────────
var _envoiRelance = false; // l'envoi en cours est une relance : autre message, et trace dans doc.relances
// Imprime le document du formulaire, ou celui demandé. Au téléphone, l'aperçu
// s'ouvre : son bouton prépare le PDF à partager ou imprimer.
function printDoc(docId) {
  if (docId) previewDoc(docId); else openPreview();
  if (isTouchDevice()) return;
  setTimeout(function() {
    document.title = $('modal').dataset.printTitle || _originalTitle;
    window.print();
    setTimeout(restoreTitle, 2000);
  }, 250);
}

// ============================================================
//  DASHBOARD
// ============================================================
// Masquer le CA sur le dashboard (page d'accueil) — utile quand l'écran est
// visible d'un client, sans perdre l'accès au chiffre pour soi-même.
function isCaHidden() {
  try { return localStorage.getItem('ar_hide_ca') === '1'; } catch(e) { return false; }
}
// ============================================================
//  CARNET CLIENTS
// ============================================================
// loadClients/saveClients définis dans le bloc Firebase ci-dessus

// ============================================================
//  CARNET CLIENTS
// ============================================================
var editClientId = null;
var acDraftId = null; // identifiant de la fiche ouverte ou à venir : ses fichiers sont rangés sous ce nom dès leur envoi
var acDepart = null;  // champs à l'ouverture (voir reporter)
var acVehs = [];      // véhicules présents à l'ouverture : { id, base }

function ouvrirFormClient(cl) {
  editClientId = cl ? cl.id : null;
  acDraftId = cl ? cl.id : Date.now();
  $('add-client-title').textContent = cl ? 'Modifier ' + cl.nom : 'Nouveau client';
  cl = cl || {};
  [['ac-nom', 'nom'], ['ac-tel', 'tel'], ['ac-email', 'email'], ['ac-adr', 'adr'], ['ac-ville', 'ville'], ['ac-siret', 'siret'], ['ac-tva', 'tvaIntra']]
    .forEach(function(x) { $(x[0]).value = cl[x[1]] || ''; });
  $('ac-type').value = cl.type === 'pro' ? 'pro' : 'particulier';
  toggleAcPro();
  $('ac-veh-list').innerHTML = '';
  if (vehsDe(cl).length) vehsDe(cl).forEach(addVehicleRow); else addVehicleRow();
  acVehs = Array.prototype.map.call(document.querySelectorAll('#ac-veh-list .veh-row'), function(row) { return { id: row.dataset.vehId, base: row._base }; });
  poserFichiers($('ac-doc-list'), { col: 'clients', id: acDraftId, champ: 'documents', neuf: cl.documents || [] });
  direEtat($('ac-doc-status'), '');
  acDepart = lireFormClient(editClientId ? cl : null);
  $('add-client-modal').classList.add('open');
  if (!editClientId && !estMobile()) $('ac-nom').focus();
}

function openAddClientModal() { ouvrirFormClient(null); }
function closeAddClientModal() { fermerSaisie('add-client-modal'); }

// Client professionnel : affiche SIRET / TVA intracom. (repris sur les devis/factures).
function toggleAcPro() {
  var pro = $('ac-type').value === 'pro';
  $('ac-pro-fields').style.display = pro ? '' : 'none';
  $('ac-nom-label').textContent = pro ? 'Raison sociale' : 'Nom';
  $('ac-nom').placeholder = pro ? 'Garage Dupont SARL' : 'Prénom NOM';
}

function editClient(cid) {
  var cl = loadClients().find(function(c) { return c.id === cid; });
  if (cl) ouvrirFormClient(cl);
}

// Ce que contient la fenêtre. cl : la fiche du moment (null : nouvelle fiche), d'où viennent les
// véhicules ajoutés ailleurs depuis l'ouverture.
function lireFormClient(cl) {
  var val = function(id) { return $(id).value.trim(); }, pro = $('ac-type').value === 'pro', enPlace = vehsDe(cl), vehs = [];
  var connus = acVehs.map(function(x) { return vehDeFiche(enPlace, x); });
  document.querySelectorAll('#ac-veh-list .veh-row').forEach(function(row) {
    var lu = lireVehRow(row), listes = [row.querySelector('.vr-photo-list')._s, row.querySelector('.vr-video-list')._s];
    var v = reporter(Object.assign({}, row._depart, row._base, vehDeFiche(enPlace, { id: row.dataset.vehId, base: row._base })), row._depart, lu);
    v.id = row.dataset.vehId;
    listes.forEach(function(s) { v[s.champ] = fichiersDe(s); });
    // Une ligne restée vide n'est pas un véhicule
    if (Object.keys(lu).some(function(k) { return v[k]; }) || listes.some(function(s) { return s.envois || v[s.champ].length; })) vehs.push(v);
  });
  enPlace.forEach(function(v) { if (connus.indexOf(v) < 0) vehs.push(v); });
  return {
    nom: val('ac-nom'), tel: val('ac-tel'), email: val('ac-email'), adr: val('ac-adr'), ville: val('ac-ville'),
    type: pro ? 'pro' : 'particulier', siret: pro ? val('ac-siret') : '', tvaIntra: pro ? val('ac-tva') : '', vehs: vehs
  };
}

async function saveClient() {
  var nom = $('ac-nom').value.trim(), neuf = !editClientId;
  if (!nom) { champManquant('Indiquez le nom du client', 'ac-nom'); return; }
  // Une fiche au même nom, téléphone ou e-mail existe peut-être déjà
  var jumeau = neuf && clientDuDoc({ cn: nom, ct: $('ac-tel').value.trim(), ce: $('ac-email').value.trim() }, loadClients()), recus = [];
  if (jumeau) document.querySelectorAll('#add-client-modal .fichiers').forEach(function(z) { recus = recus.concat(z._s.neuf); });
  if (jumeau && !await confirmer(jumeau.nom + ' est déjà dans votre carnet', { texte: [jumeau.tel, jumeau.email, jumeau.ville].filter(Boolean).join(' · ') + '\nCréer quand même une deuxième fiche ?' + (recus.length ? ' Si vous ouvrez la première, les fichiers ajoutés y seront rangés.' : ''), ok: 'Créer quand même', annuler: 'Ouvrir la fiche' })) {
    if (recus.length) majFichiers({ col: 'clients', id: jumeau.id, champ: 'documents' }, function(l) { return l.concat(recus.map(function(f) { return Object.assign({ type: 'autre' }, f); })); });
    $('add-client-modal').classList.remove('open');
    ouvrirClient(jumeau.id);
    return;
  }
  // Les champs absents du formulaire (notes, documents, dernier e-mail…) sont conservés
  var clients = loadClients(), ancien = clients.find(function(c) { return c.id === acDraftId; }), lu = lireFormClient(ancien);
  var cl = ancien ? reporter(ancien, acDepart, lu) : Object.assign({ id: acDraftId, documents: $('ac-doc-list')._s.neuf }, lu);
  cl.vehs = lu.vehs;
  refleterVeh(cl);
  saveClients(ancien ? clients.map(function(c) { return c.id === cl.id ? cl : c; }) : [cl].concat(clients));
  $('add-client-modal').classList.remove('open');
  toast(neuf ? 'Client ajouté' : 'Fiche enregistrée', 'ok', { detail: nom });
  if (neuf && (ongletCourant() === 'carnet' || ongletCourant() === 'client')) ouvrirClient(cl.id);
  else rafraichir();
}

async function deleteClient(cid) {
  var cl = loadClients().find(function(c) { return c.id === cid; });
  if (!cl || !await confirmer('Supprimer la fiche de ' + cl.nom + ' ?', { texte: 'Ses coordonnées, véhicules et notes sont effacés. Ses devis, factures et dossiers sont conservés.', ok: 'Supprimer', danger: true })) return;
  supprimerFiche('clients', cid);
  if (ongletCourant() === 'client') showTab('carnet'); else rafraichir();
  toast('Fiche supprimée', 'ok', { detail: cl.nom });
}

// Recherche client inline sur le champ "Nom / Société" du formulaire de
// document — même patron que renderRdvClientResults() / renderCodageClientResults().
function renderDocClientResults() {
  var box = $('f-cnom-results'), q = $('f-cnom').value.trim();
  if (_clientActuel) {
    var cl = loadClients().find(function(c) { return c.id === _clientActuel; });
    if (!cl || cl.nom !== $('f-cnom').value) _clientActuel = null; // nom retapé : autre client
  }
  $('fc-bascule').hidden = !q;
  if (!q || _clientActuel) { box.style.display = 'none'; box.innerHTML = ''; return; }
  var l = chercherClients(q).slice(0, 8);
  box.innerHTML = l.map(function(c) {
    return '<button type="button" class="res" onmousedown="event.preventDefault()" onclick="pickDocClient(' + c.id + ')"><span class="res-c"><span class="res-t">' + escHtml(c.nom) + '</span>'
      + '<span class="res-s">' + escHtml([c.tel, nomVeh(vehsDe(c)[0])].filter(Boolean).join(' · ') || 'Aucun véhicule enregistré') + '</span></span></button>';
  }).join('');
  box.style.display = l.length ? 'block' : 'none';
}

function pickDocClient(cid) {
  selectClient(cid);
  $('f-cnom-results').style.display = 'none';
  onFormChange();
}

// `veh` : son véhicule, sinon il est demandé quand il en a plusieurs
function selectClient(cid, veh) {
  var cl = loadClients().find(function(c){ return c.id === cid; });
  if (!cl) return;
  _clientActuel = cl.id;
  [['f-cnom', 'nom'], ['f-ctel', 'tel'], ['f-cemail', 'email'], ['f-cadr', 'adr'], ['f-cville', 'ville'], ['f-csiret', 'siret'], ['f-ctva', 'tvaIntra']]
    .forEach(function(x) { $(x[0]).value = cl[x[1]] || ''; });
  $('form-depart').hidden = true;
  formClientMontrer(true);
  if (veh) applyVehicle(veh); else openVehSelect(cid);
}

// Nouveau document pour ce client (i : rang de son véhicule)
function selectClientAndGo(cid, type, i) {
  resetForm(false, type);
  selectClient(cid, i == null ? null : vehsDe(loadClients().find(function(c) { return c.id === cid; }))[i]);
  formPret();
  showTab('form');
}

// Range le client et son véhicule dans le carnet à l'enregistrement d'un
// document. Rend ce qui a été ajouté, pour le dire.
function rangerClient(doc) {
  var clients = loadClients(), cl = clientDuDoc(doc, clients), fait = '';
  var vf = doc.vm || doc.vmo || doc.vim ? { vm: doc.vm, vmo: doc.vmo, vmot: doc.vmot, van: doc.van, vim: doc.vim } : null;
  if (!cl) {
    cl = { id: Date.now(), nom: doc.cn.trim(), tel: doc.ct, email: doc.ce, adr: doc.ca, ville: doc.cv,
      type: doc.csiret || doc.ctva ? 'pro' : 'particulier', siret: doc.csiret, tvaIntra: doc.ctva, vehs: [], documents: [] };
    clients.unshift(cl);
    fait = 'Client ajouté au carnet';
  }
  // Une fiche existante est complétée, jamais écrasée
  [['tel', doc.ct], ['email', doc.ce], ['adr', doc.ca], ['ville', doc.cv], ['siret', doc.csiret], ['tvaIntra', doc.ctva]]
    .forEach(function(x) { if (x[1] && !cl[x[0]]) cl[x[0]] = x[1]; });
  if (vf && !clientAVehicule(cl, vf)) {
    ajouterVehiculeAuClient(cl, vf);
    if (!fait) fait = 'Véhicule ajouté à la fiche de ' + cl.nom;
  }
  saveClients(clients);
  doc.clientId = cl.id;
  return fait;
}

// Véhicule saisi dans le formulaire de document (null si vide).
function vehiculeDuForm() {
  var v = { vm: $('f-vm').value.trim(), vmo: $('f-vmo').value.trim(), vmot: $('f-vmot').value.trim(),
            van: $('f-van').value.trim(), vim: $('f-vim').value.trim() };
  return (v.vm || v.vmo || v.vim) ? v : null;
}

// Même véhicule = même immat (normalisée) ; sans immat, même marque + modèle.
function clientAVehicule(cl, v) {
  return vehsDe(cl).some(function(e) {
    if (normPlaque(v.vim) || normPlaque(e.vim)) return normPlaque(v.vim) === normPlaque(e.vim);
    return normQs(e.vm).trim() === normQs(v.vm).trim() && normQs(e.vmo).trim() === normQs(v.vmo).trim();
  });
}

function ajouterVehiculeAuClient(cl, v) {
  cl.vehs = vehsDe(cl).concat([{ id: 'cv' + Date.now(), vm: v.vm, vmo: v.vmo, vmot: v.vmot, van: v.van, vim: v.vim, notes: '', photos: [], videos: [] }]);
  refleterVeh(cl);
}

// ============================================================
//  OLSX — GAINS MOTEUR
// ============================================================
var currentGains = null;
var olsxDetected = null;

// Retourne la liste des gains depuis les lignes via le catalogue
function buildGainsFromLines(linesArr) {
  var cat = loadCat();
  var set = new Set();
  linesArr.forEach(function(l) {
    if (!l.label) return;
    for (var gi = 0; gi < cat.length; gi++) {
      for (var ii = 0; ii < cat[gi].items.length; ii++) {
        var it = cat[gi].items[ii];
        if (it.l === l.label && it.gains && it.gains.length) {
          it.gains.forEach(function(g){ if(g) set.add(g); });
        }
      }
    }
  });
  return [...set].slice(0, 8);
}

// Pré-remplir f-gains depuis les prestations actuellement sélectionnées
function prefillGains() {
  var l = buildGainsFromLines(lines);
  if (!l.length) { toast('Aucun gain prévu au catalogue pour ces prestations', 'info'); return; }
  $('f-gains').value = l.join('\n');
  previewGainsBadge();
  onFormChange();
}

// Badges des gains sous la zone de saisie
function previewGainsBadge() {
  $('gains-badge-preview').innerHTML = $('f-gains').value.split('\n').map(function(g){ return g.trim(); }).filter(Boolean)
    .map(function(g) { return '<span class="tag tag-info">' + escHtml(g) + '</span>'; }).join('');
}

var _olsxUrl = null;

// ── Simulateur OLSX : gains du véhicule ──
function openOlsxModal() {
  olsxDetected = null;
  $('olsx-gains-preview').textContent = 'Choisissez un véhicule dans le simulateur.';
  $('olsx-import-btn').style.display = 'none';
  $('olsx-modal').classList.add('open');
  loadOlsxIframe();
}

function loadOlsxIframe() {
  var frame = $('olsx-iframe');
  if (frame.src.indexOf('api.olsx.eu') !== -1) return;
  if (_olsxUrl) { frame.src = _olsxUrl; return; }
  fetch('/.netlify/functions/olsx-token').then(function(r) { return r.json(); }).then(function(j) {
    if (!j.url) throw new Error(j.code || 'URL absente');
    frame.src = _olsxUrl = j.url;
  }).catch(function(e) {
    $('olsx-gains-preview').textContent = e.message === 'jeton' ? 'OLSX refuse la clé du simulateur. Demandez-leur une nouvelle clé, puis mettez-la dans OLSX_TOKEN sur Netlify.' : 'Le simulateur ne répond pas. Réessayez plus tard.';
  });
}

// Puissance, couple et consommation, avant → après
function textesGains(g, long) {
  var un = function(a, b, u) { return a && b ? (long ? a + ' ' + u + ' → ' + b + ' ' + u + ' (+' + (b - a) + ' ' + u + ')' : a + ' → ' + b + ' ' + u) : ''; };
  return [un(g.chOrig, g.ch, 'ch'), un(g.nmOrig, g.nm, 'Nm'), g.conso ? 'Consommation : ' + g.conso : ''].filter(Boolean);
}
function closeOlsxModal() { $('olsx-modal').classList.remove('open'); }

function importOlsxGains() {
  if (!olsxDetected) return;
  currentGains = olsxDetected;
  $('f-gains').value = [$('f-gains').value.trim()].concat(textesGains(olsxDetected, true)).filter(Boolean).join('\n');
  previewGainsBadge();
  onFormChange();
  closeOlsxModal();
}

// Le simulateur envoie les gains du véhicule choisi par postMessage
window.addEventListener('message', function(e) {
  var d = e.data, n = function(x) { return Math.round(Number(x)) || null; };
  if (!d || typeof d !== 'object' || !$('olsx-modal') || !$('olsx-modal').classList.contains('open')) return;
  if (!(d.type === 'olsx_data' || d.ch || d.power || d.horsepower)) return;
  olsxDetected = { ch: n(d.ch || d.power || d.horsepower), chOrig: n(d.chOrig || d.powerOrig || d.originalHorsepower), nm: n(d.nm || d.torque), nmOrig: n(d.nmOrig || d.torqueOrig), conso: d.conso || d.consumption ? String(d.conso || d.consumption).slice(0, 60) : null };
  var l = textesGains(olsxDetected);
  if (!l.length) return;
  $('olsx-gains-preview').textContent = l.join(' · ');
  $('olsx-import-btn').style.display = '';
});

// ============================================================
//  GESTIONNAIRE CATALOGUE
// ============================================================
var catEditingGroup = null;   // index groupe en cours d'édition
var catEditingItem  = null;   // index item en cours d'édition

function renderCatEditor() {
  var cat = loadCat();
  $('cat-editor').innerHTML = cat.length ? cat.map(function(g, gi) {
    var ferme = _catReplie[g.g], items = g.items || [];
    return '<section class="cat-group"><div class="cat-group-head"><button type="button" class="cat-group-name" aria-expanded="' + !ferme + '" onclick="toggleCatGroup(' + gi + ')">' + icone(ferme ? 'droite' : 'chevron') + '<span>' + escHtml(g.g) + '</span> <small>' + items.length + '</small></button>'
      + '<button type="button" class="ibtn" aria-label="Actions sur la catégorie" onclick="menuCatGroupe(this,' + gi + ')">' + icone('more') + '</button></div>'
      + (ferme ? '' : '<div class="cat-items">' + items.map(function(it, ii) {
        var gains = (it.gains || []).filter(Boolean).length;
        return '<div class="cat-item"><button type="button" class="cat-item-label" onclick="openCatModal(' + gi + ',' + ii + ')"><span>' + escHtml(it.l) + (it.type === 'piece' ? ' <span class="tag">Pièce</span>' : it.type === 'mo' ? ' <span class="tag">Main-d\'œuvre</span>' : '') + '</span>'
          + '<small>' + escHtml([it.ref ? 'Réf. ' + it.ref : '', gains ? pluriel(gains, 'gain affiché', 'gains affichés') : '', (it.realise || []).length || (it.inclus || []).length || (it.garantie || []).length ? 'fiche personnalisée' : ''].filter(Boolean).join(' · ')) + '</small></button>'
          + '<span class="cat-item-price">' + (it.p > 0 ? fmt(it.p) : '<span class="etat">Sur devis</span>') + '</span>'
          + '<button type="button" class="ibtn" aria-label="Actions sur la ligne" onclick="menuCatItem(this,' + gi + ',' + ii + ')">' + icone('more') + '</button></div>';
      }).join('') + '<button type="button" class="cat-add-item" onclick="openCatModal(' + gi + ',null)">' + icone('plus') + 'Ajouter une ligne</button></div>') + '</section>';
  }).join('') : vide('tag', 'Le catalogue est vide', 'Commencez par créer une catégorie.');
}

function toggleCatGroup(gi) {
  var g = loadCat()[gi].g;
  _catReplie[g] = !_catReplie[g];
  renderCatEditor();
}

// Enregistre le catalogue après `fn(cat)`, avec annulation possible
function majCat(fn, msg) {
  var cat = loadCat(), avant = JSON.stringify(cat);
  fn(cat);
  saveCat(cat);
  renderCatEditor();
  if (msg) toast(msg, 'ok', { action: { texte: 'Annuler', fn: function() { saveCat(JSON.parse(avant)); renderCatEditor(); } } });
}

function deplacer(l, i, sens) { l.splice(i + sens, 0, l.splice(i, 1)[0]); }

function menuCatGroupe(ancre, gi) {
  var n = loadCat().length;
  ouvrirMenu(ancre, [
    { texte: 'Renommer', icone: 'edit', fn: function() { renameCatGroup(gi); } },
    gi > 0 && { texte: 'Monter', icone: 'arrow', fn: function() { majCat(function(c) { deplacer(c, gi, -1); }); } },
    gi < n - 1 && { texte: 'Descendre', icone: 'arrow', fn: function() { majCat(function(c) { deplacer(c, gi, 1); }); } },
    '-',
    { texte: 'Supprimer', icone: 'trash', danger: true, fn: function() { deleteCatGroup(gi); } }
  ]);
}

function menuCatItem(ancre, gi, ii) {
  var n = loadCat()[gi].items.length;
  ouvrirMenu(ancre, [
    { texte: 'Modifier', icone: 'edit', fn: function() { openCatModal(gi, ii); } },
    { texte: 'Dupliquer', icone: 'copy', fn: function() { majCat(function(c) { var x = JSON.parse(JSON.stringify(c[gi].items[ii])); x.l += ' (copie)'; c[gi].items.splice(ii + 1, 0, x); }); } },
    ii > 0 && { texte: 'Monter', icone: 'arrow', fn: function() { majCat(function(c) { deplacer(c[gi].items, ii, -1); }); } },
    ii < n - 1 && { texte: 'Descendre', icone: 'arrow', fn: function() { majCat(function(c) { deplacer(c[gi].items, ii, 1); }); } },
    '-',
    { texte: 'Supprimer', icone: 'trash', danger: true, fn: function() { majCat(function(c) { c[gi].items.splice(ii, 1); }, 'Ligne supprimée du catalogue'); } }
  ]);
}

function escHtml(x) {
  return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ── Édition item ─────────────────────────────────────────────
function openCatModal(gi, ii) {
  var cat = loadCat(), it = ii === null ? {} : cat[gi].items[ii];
  catEditingGroup = gi;
  catEditingItem = ii;
  $('cat-modal-title').textContent = ii === null ? 'Nouvelle ligne' : 'Modifier la ligne';
  $('cat-item-group').innerHTML = cat.map(function(g, i) { return '<option value="' + i + '"' + (i === gi ? ' selected' : '') + '>' + escHtml(g.g) + '</option>'; }).join('');
  $('cat-item-label').value = it.l || '';
  $('cat-item-price').value = it.p != null ? it.p : '';
  $('cat-item-type').value = it.type || 'service';
  $('cat-item-ref').value = it.ref || '';
  $('cat-item-desc').value = it.desc || '';
  Object.keys(CAT_LISTES).forEach(function(k) { $(CAT_LISTES[k]).value = (it[k] || []).join('\n'); });
  $('cat-item-modal').classList.add('open');
  if (!estMobile()) $('cat-item-label').focus();
}

function closeCatModal() { $('cat-item-modal').classList.remove('open'); }

function saveCatItem() {
  var label = $('cat-item-label').value.trim(), g = Number($('cat-item-group').value), gi = catEditingGroup, ii = catEditingItem;
  if (!label) { champManquant('Donnez un nom à la ligne', 'cat-item-label'); return; }
  majCat(function(c) {
    var it = Object.assign({}, ii === null ? {} : c[gi].items[ii], { l: label, p: parseFloat($('cat-item-price').value) || 0, type: $('cat-item-type').value, ref: $('cat-item-ref').value.trim(), desc: $('cat-item-desc').value.trim() });
    Object.keys(CAT_LISTES).forEach(function(k) { it[k] = $(CAT_LISTES[k]).value.split('\n').map(function(x) { return x.trim(); }).filter(Boolean); });
    if (ii !== null && g === gi) { c[gi].items[ii] = it; return; }
    if (ii !== null) c[gi].items.splice(ii, 1);
    c[g].items.push(it);
  });
  closeCatModal();
  toast('Catalogue enregistré', 'ok', { detail: label });
}

// ── Groupes ───────────────────────────────────────────────────
async function addCatGroup() {
  var nom = await saisir('Nouvelle catégorie', { libelle: 'Nom', obligatoire: 'Donnez un nom à la catégorie.', ok: 'Créer' });
  if (nom) majCat(function(c) { c.push({ g: nom.trim(), items: [] }); });
}

async function renameCatGroup(gi) {
  var nom = await saisir('Renommer la catégorie', { libelle: 'Nom', valeur: loadCat()[gi].g, obligatoire: 'Donnez un nom à la catégorie.', ok: 'Renommer' });
  if (nom) majCat(function(c) { c[gi].g = nom.trim(); });
}

async function deleteCatGroup(gi) {
  var g = loadCat()[gi];
  if (g.items.length && !await confirmer('Supprimer « ' + g.g + ' » ?', { texte: 'Ses ' + pluriel(g.items.length, 'ligne') + ' ne seront plus proposées dans les devis. Vos documents déjà faits ne changent pas.', ok: 'Supprimer', danger: true })) return;
  majCat(function(c) { c.splice(gi, 1); }, 'Catégorie supprimée');
}

async function resetCatalogue() {
  if (await confirmer('Revenir au catalogue d\'origine ?', { texte: 'Vos prix et vos lignes ajoutées seront remplacés. Exportez d\'abord le catalogue si vous voulez en garder une copie.', ok: 'Revenir à l\'origine', danger: true }))
    majCat(function(c) { c.splice.apply(c, [0, c.length].concat(JSON.parse(JSON.stringify(CAT_DEFAULT)))); }, 'Catalogue d\'origine remis');
}

// Fenêtre d'une ligne ; ii = null pour une nouvelle ligne
var CAT_LISTES = { gains: 'cat-item-gains', realise: 'cat-item-realise', inclus: 'cat-item-inclus', garantie: 'cat-item-garantie' };

function exportCatalogue() {
  var cat = loadCat();
  var json = JSON.stringify(cat, null, 2);
  var blob = new Blob([json], {type:'application/json'});
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'catalogue-areprog.json';
  a.click();
}

// ============================================================
//  CRÉNEAUX RDV — disponibilité de la page publique /rdv
//  Lu par netlify/function/rdv-booking (config/rdvDispo). Mêmes
//  valeurs par défaut que la fonction si le document n'existe pas.
// ============================================================
var RDV_DISPO_KEY = 'ar_rdv_dispo';
var RDV_DISPO_DEFAULT = {
  jours: [1,2,3,4,5,6], // 0=dimanche … 6=samedi
  heures: ['08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00'],
  fermetures: [], // [{date:'2026-12-25', label:'Noël'}]
};
var DISPO_JOURS_LABELS = ['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];
var DISPO_HEURES_CANDIDATS = ['07:00','08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00','19:00'];

function loadRdvDispo() {
  try {
    var raw = localStorage.getItem(RDV_DISPO_KEY);
    var d = raw ? JSON.parse(raw) : null;
    if (!d || !Array.isArray(d.jours) || !Array.isArray(d.heures)) return JSON.parse(JSON.stringify(RDV_DISPO_DEFAULT));
    return { jours: d.jours, heures: d.heures, fermetures: Array.isArray(d.fermetures) ? d.fermetures : [] };
  } catch(e) { return JSON.parse(JSON.stringify(RDV_DISPO_DEFAULT)); }
}

// ── Rendez-vous en ligne : jours, heures, fermetures ──
function saveRdvDispo(dispo) {
  localStorage.setItem(RDV_DISPO_KEY, JSON.stringify(dispo));
  envoyerConfig('rdvDispo');
}

function peindreDispo() {
  var bouton = function(cls, on, fn, txt) { return '<button type="button" class="' + cls + (on ? ' on' : '') + '" aria-pressed="' + on + '" onclick="' + fn + '">' + txt + '</button>'; };
  $('dispo-days').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(function(i) { return bouton('dispo-day-btn', dispoDraft.jours.indexOf(i) >= 0, 'basculerDispo(\'jours\',' + i + ')', DISPO_JOURS_LABELS[i]); }).join('');
  $('dispo-hours').innerHTML = DISPO_HEURES_CANDIDATS.concat(dispoDraft.heures.filter(function(h) { return DISPO_HEURES_CANDIDATS.indexOf(h) < 0; })).sort()
    .map(function(h) { return bouton('dispo-hour-chip', dispoDraft.heures.indexOf(h) >= 0, 'basculerDispo(\'heures\',\'' + h + '\')', h); }).join('');
  // Jours de fermeture à venir : les jours qui se suivent avec le même motif forment une période
  var periodes = [];
  dispoDraft.fermetures.filter(function(f) { return f.date >= today(); }).sort(function(a, b) { return a.date.localeCompare(b.date); }).forEach(function(f) {
    var p = periodes[periodes.length - 1];
    if (p && p.label === (f.label || '') && jourPlus(p.fin, 1) === f.date) p.fin = f.date;
    else periodes.push({ debut: f.date, fin: f.date, label: f.label || '' });
  });
  $('dispo-closures-list').innerHTML = periodes.map(function(p) {
    return '<div class="dispo-closure-row"><span><b>' + (p.debut === p.fin ? fmtDate(p.debut) : 'Du ' + fmtDate(p.debut) + ' au ' + fmtDate(p.fin)) + '</b>' + (p.label ? ' · ' + escHtml(p.label) : '') + '</span>'
      + '<button type="button" class="ibtn ibtn-s" aria-label="Retirer cette fermeture" onclick="removeDispoClosure(\'' + p.debut + '\',\'' + p.fin + '\')">' + icone('x') + '</button></div>';
  }).join('') || '<p class="fr-aide">Aucune fermeture prévue.</p>';
}

function basculerDispo(champ, v) {
  var l = dispoDraft[champ], i = l.indexOf(v);
  if (i >= 0) l.splice(i, 1); else l.push(v);
  l.sort();
  peindreDispo();
}

// État en cours d'édition dans la modale (copie de travail, appliquée à
// l'enregistrement seulement au clic sur "Enregistrer").
var dispoDraft = null;

function openRdvDispoModal() {
  dispoDraft = loadRdvDispo();
  ['dispo-new-date', 'dispo-new-fin', 'dispo-new-label'].forEach(function(id) { $(id).value = ''; });
  peindreDispo();
  $('rdv-dispo-modal').classList.add('open');
}

function closeRdvDispoModal() {
  $('rdv-dispo-modal').classList.remove('open');
  dispoDraft = null;
}

function addDispoClosure() {
  var debut = $('dispo-new-date').value, fin = $('dispo-new-fin').value || debut, label = $('dispo-new-label').value.trim();
  if (!debut) { champManquant('Indiquez le premier jour de fermeture', 'dispo-new-date'); return; }
  if (fin < debut || fin > jourPlus(debut, 366)) { champManquant('Vérifiez le dernier jour de fermeture', 'dispo-new-fin'); return; }
  dispoDraft.fermetures = dispoDraft.fermetures.filter(function(f) { return f.date < debut || f.date > fin; });
  for (var d = debut; d <= fin; d = jourPlus(d, 1)) dispoDraft.fermetures.push({ date: d, label: label });
  ['dispo-new-date', 'dispo-new-fin', 'dispo-new-label'].forEach(function(id) { $(id).value = ''; });
  peindreDispo();
}

function removeDispoClosure(debut, fin) {
  dispoDraft.fermetures = dispoDraft.fermetures.filter(function(f) { return f.date < debut || f.date > fin; });
  peindreDispo();
}

function resetRdvDispo() {
  dispoDraft = Object.assign(JSON.parse(JSON.stringify(RDV_DISPO_DEFAULT)), { fermetures: dispoDraft.fermetures });
  peindreDispo();
}

function saveRdvDispoFromModal() {
  if (!dispoDraft.jours.length) { toast('Choisissez au moins un jour ouvert', 'attention'); return; }
  if (!dispoDraft.heures.length) { toast('Choisissez au moins un créneau', 'attention'); return; }
  if ($('dispo-new-date').value) addDispoClosure(); // période saisie, mais pas encore ajoutée
  saveRdvDispo(dispoDraft);
  closeRdvDispoModal();
  toast('Horaires enregistrés', 'ok', { detail: 'La page de rendez-vous du site est à jour.' });
}

// ============================================================
//  LOGO HTML pour les documents
// ============================================================
function sanitizeCssColor(c) {
  return /^#[0-9a-fA-F]{3,8}$|^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$|^rgba\(/.test(c||'') ? c : '#1E90FF';
}
function buildLogoHTML(tpl) {
  var nom = tpl.nom || 'AREPROG';
  var style = tpl.logoStyle || 'split';
  var color = sanitizeCssColor(tpl.color || '#1E90FF');
  if (style === 'split') {
    var half = Math.ceil(nom.length / 2);
    return escHtml(nom.slice(0,half)) + '<span style="color:' + color + '">' + escHtml(nom.slice(half)) + '</span>';
  } else if (style === 'full') {
    return '<span style="color:' + color + '">' + escHtml(nom) + '</span>';
  }
  return escHtml(nom);
}

// ============================================================
//  TEMPLATE — Modèle de document
// ============================================================
var TPL_KEY = 'ar_template';
// Mentions obligatoires sur devis/factures (Kbis du 01/10/2026).
var TPL_LEGAL_DEFAULT = 'AREPROG SASU au capital de 500 € · Siège : 47 rue Vivienne 75002 Paris · RCS Paris 130 785 355 · SIRET 130 785 355 00012 · TVA intracom. FR01 130 785 355';
var TPL_DEFAULT = {
  nom:'AREPROG', activite:'Reprogrammation moteur en atelier',
  zones:'Pays Basque (64) · Landes (40)',
  tel:'06 67 92 46 30', email:'contact@areprog.fr', web:'areprog.fr',
  adresse:'Atelier : Biarritz (64)', legal:TPL_LEGAL_DEFAULT,
  footer:'AREPROG — Reprogrammation moteur en atelier · Biarritz · Pays Basque (64) · Landes (40)\n06 67 92 46 30 · areprog.fr · Reprogrammation garantie 2 ans, 100% réversible',
  color:'#1E90FF', titleColor:'#111111', logoStyle:'split',
  showGains:true, showVeh:true, showFooter:true, showLegal:true,
  showAnnexe:true, showCgv:true, cgv:'',
  validite:30,
};

function loadTemplate() {
  try {
    var raw = localStorage.getItem(TPL_KEY);
    var tpl = raw ? Object.assign({},TPL_DEFAULT,JSON.parse(raw)) : Object.assign({},TPL_DEFAULT);
    // Mention légale vide = celle par défaut (décocher « Afficher les mentions légales » pour la masquer)
    if (!tpl.legal) tpl.legal = TPL_LEGAL_DEFAULT;
    return tpl;
  } catch(e) { return Object.assign({},TPL_DEFAULT); }
}
// ── Modèle de document ──
var _tplModifie = false; // réglages en cours, pas encore enregistrés

function saveTemplate() {
  localStorage.setItem(TPL_KEY, JSON.stringify(readTplForm()));
  localStorage.setItem('ar_modele_commun', '1');
  _tplModifie = false;
  envoyerConfig('template');
  toast('Modèle enregistré', 'ok', { detail: 'Il sert à vos prochains devis et factures, sur tous vos appareils.' });
}
async function resetTemplate() {
  if (!await confirmer('Revenir au modèle d\'origine ?', { texte: 'En-tête, couleurs, mentions et conditions générales reprennent leur texte d\'origine.', ok: 'Revenir à l\'origine', danger: true })) return;
  fillTplForm(TPL_DEFAULT);
  saveTemplate();
}

function readTplForm() {
  var v = function(k) { return $('tpl-' + k).value.trim(); }, ck = function(k) { return $('tpl-show-' + k).checked; }, cgv = v('cgv');
  return {
    nom: v('nom') || 'AREPROG', activite: v('activite'), zones: v('zones'), tel: v('tel'), email: v('email'), web: v('web'), adresse: v('adresse'), legal: v('legal'), footer: v('footer') || TPL_DEFAULT.footer,
    color: v('color-hex') || TPL_DEFAULT.color, titleColor: v('title-color-hex') || TPL_DEFAULT.titleColor, logoStyle: v('logo-style') || 'split',
    showGains: ck('gains'), showVeh: ck('veh'), showFooter: ck('footer'), showLegal: ck('legal'), showAnnexe: ck('annexe'), showCgv: ck('cgv'),
    cgv: cgv === CGV_DEFAULT.trim() ? '' : cgv, // vide = texte par défaut, pour suivre ses mises à jour
    validite: parseInt(v('validite'), 10) || 30
  };
}
function fillTplForm(tpl) {
  ['nom', 'activite', 'zones', 'tel', 'email', 'web', 'adresse', 'legal', 'footer'].forEach(function(k) { $('tpl-' + k).value = tpl[k] || ''; });
  [['color', tpl.color], ['title-color', tpl.titleColor]].forEach(function(c) { $('tpl-' + c[0] + '-hex').value = c[1]; $('tpl-' + c[0] + '-pick').value = c[1]; });
  $('tpl-logo-style').value = tpl.logoStyle || 'split';
  $('tpl-validite').value = tpl.validite || 30;
  $('tpl-cgv').value = tpl.cgv || CGV_DEFAULT;
  [['gains', 'showGains'], ['veh', 'showVeh'], ['footer', 'showFooter'], ['legal', 'showLegal'], ['annexe', 'showAnnexe'], ['cgv', 'showCgv']].forEach(function(c) { $('tpl-show-' + c[0]).checked = tpl[c[1]] !== false; });
  livePreview();
}

// Sélecteur de couleur ↔ code tapé
function couleurTpl(nom, el) {
  var hex = $('tpl-' + nom + '-hex'), pick = $('tpl-' + nom + '-pick');
  if (el === pick) hex.value = pick.value;
  else if (/^#[0-9a-fA-F]{6}$/.test(hex.value)) pick.value = hex.value;
}

// Document fictif, pour voir le modèle pendant qu'on le règle
function docExemple() {
  return {
    type: 'devis', num: 'DEV-' + new Date().getFullYear() + '-001', date: today(), ech: plusDays(readTplForm().validite), statut: 'envoyé',
    cn: 'Thomas Dupont', ca: '12 rue des Pins', cv: '64100 Bayonne', ct: '06 12 34 56 78', ce: 'thomas@exemple.fr',
    vm: 'Volkswagen', vmo: 'Golf 7 GTI', vmot: '2.0 TSI 220 ch', van: '2019', vim: 'AB-123-CD',
    lines: [{ label: 'Stage 1 — Reprogrammation moteur (essence & diesel turbo)', qte: 1, pu: 330, offert: false }, { label: 'Diagnostic ODIS VAG', qte: 1, pu: 0, offert: true }],
    tvaRate: 20, ht: 330, tva: 66, ttc: 396, notes: 'Prestation réalisée en atelier. Garantie 2 ans. Reprogrammation 100% réversible.', gains: { ch: 290, chOrig: 220, nm: 450, nmOrig: 350 }
  };
}
function livePreview() { $('tpl-mini-preview').innerHTML = renderDocHTML(docExemple(), readTplForm()); }

function apercuModele() {
  $('preview').innerHTML = renderDocHTML(docExemple(), readTplForm());
  $('send-email-btn').hidden = true;
  $('modal').classList.add('open');
  resetMobilePrint();
  fitPreview();
  $('modal').dataset.printTitle = 'AREPROG_Modele';
}

var calDate = new Date(); // mois affiché
var calSelected = new Date(); // jour sélectionné
var editingRdvId = null;

// ── Storage RDVs ─────────────────────────────────────────────
function loadRdvs() { return lireListe('rdvs'); }
function saveRdvs(arr) { ecrireListe('rdvs', arr); }

// ── Rendu calendrier ─────────────────────────────────────────
var DOW = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
var MONTHS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

// ── Rendu calendrier ─────────────────────────────────────────
function renderAgenda() {
  renderCalendar();
  renderRdvAConfirmer();
  renderSideEvents(calSelected);
}

function calPrev() { calDate.setDate(1); calDate.setMonth(calDate.getMonth() - 1); renderCalendar(); }
function calNext() { calDate.setDate(1); calDate.setMonth(calDate.getMonth() + 1); renderCalendar(); }
function calToday() { choisirJour(today()); }

function choisirJour(iso) {
  calSelected = new Date(iso + 'T12:00');
  calDate = new Date(iso + 'T12:00');
  renderCalendar();
  renderSideEvents(calSelected);
}

function parHeure(a, b) { return (a.date + (a.heure || '99:99')).localeCompare(b.date + (b.heure || '99:99')); }

function rdvAConfirmer(r) { return r.statut === 'a_confirmer'; }

function renderCalendar() {
  var m = calDate.getMonth(), docs = lecture('docs'), parJour = {}, auj = today(), choisi = toDateStr(calSelected);
  lecture('rdvs').forEach(function(r) { (parJour[r.date] = parJour[r.date] || []).push(r); });
  $('cal-month-label').textContent = MONTHS[m] + ' ' + calDate.getFullYear();
  var d = new Date(calDate.getFullYear(), m, 1, 12);
  d.setDate(1 - (d.getDay() + 6) % 7); // lundi de la première semaine
  var h = DOW.map(function(j) { return '<div class="cal-dow">' + j + '</div>'; }).join('');
  for (var i = 0; i < 42 && !(i > 27 && i % 7 === 0 && d.getMonth() !== m); i++) {
    var j = toDateStr(d), l = (parJour[j] || []).sort(parHeure), ca = l.length ? caDesRdvs(l, docs) : null;
    h += '<div class="cal-cell' + (j === auj ? ' today' : '') + (j === choisi ? ' selected' : '') + (d.getMonth() !== m ? ' other-month' : '')
      + (l.length ? ' has-event' : '') + (l.some(rdvAConfirmer) ? ' a-conf' : '') + '" onclick="choisirJour(\'' + j + '\')">'
      + '<button type="button" class="cal-day-num" aria-label="' + d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + (l.length ? ', ' + l.length + ' rendez-vous' : '') + '"' + (j === choisi ? ' aria-current="date"' : '') + '>' + d.getDate() + '</button>'
      + l.slice(0, 3).map(function(r) {
        return '<div class="cal-event ' + escHtml(r.type || 'rdv') + (rdvAConfirmer(r) ? ' a-conf' : '') + '" onclick="event.stopPropagation();openRdvModal(\'' + escHtml(r.id) + '\')" title="' + escHtml((rdvAConfirmer(r) ? 'À confirmer : ' : '') + (r.title || '')) + '">' + escHtml([r.heure, r.title].filter(Boolean).join(' ')) + '</div>';
      }).join('')
      + (l.length > 3 ? '<div class="cal-more">+ ' + (l.length - 3) + '</div>' : '')
      + (ca && ca.nb ? '<div class="cal-ca" title="Total des documents liés aux rendez-vous du jour">' + fmtRond(ca.ttc) + '</div>' : '') + '</div>';
    d.setDate(d.getDate() + 1);
  }
  $('cal-grid').innerHTML = h;
}

// Demandes de rendez-vous faites en ligne, à venir
function renderRdvAConfirmer() {
  var l = lecture('rdvs').filter(function(r) { return rdvAConfirmer(r) && r.date >= today(); }).sort(parHeure);
  $('agenda-confirmer').innerHTML = l.length ? '<div class="card"><h2 class="card-title">À confirmer <small>' + l.length + '</small></h2><ul class="rdvj">'
    + l.map(function(r) {
      return '<li onclick="choisirJour(\'' + escHtml(r.date) + '\')"><div class="res-c"><div class="res-t">' + escHtml(r.clientNom || r.title) + '</div><div class="res-s">' + escHtml(jourLisible(r.date) + (r.heure ? ' à ' + r.heure : '')) + '</div></div>'
        + '<button type="button" class="btn-p btn-sm" onclick="event.stopPropagation();confirmerRdv(\'' + escHtml(r.id) + '\')">Confirmer</button></li>';
    }).join('') + '</ul></div>' : '';
}

// Véhicule d'un rendez-vous : celui choisi, ou le seul du client
function vehDuRdv(r, cl) {
  var l = vehsDe(cl);
  return r.vehIdx != null && r.vehIdx !== '' ? l[r.vehIdx] || null : l.length === 1 ? l[0] : null;
}

var RDV_TYPES = { relance: 'Relance devis', impaye: 'Facture impayée', perso: 'Rappel personnel' };

function renderSideEvents(d) {
  var j = toDateStr(d), docs = lecture('docs'), l = lecture('rdvs').filter(function(r) { return r.date === j; }).sort(parHeure);
  $('side-date-label').textContent = (j === today() ? 'Aujourd\'hui, ' : '') + d.toLocaleDateString('fr-FR', j === today() ? { day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long' });
  if (!l.length) { $('side-events').innerHTML = '<p class="vide">Aucun rendez-vous ce jour.</p>'; return; }
  var ca = caDesRdvs(l, docs);
  $('side-events').innerHTML = (ca.nb ? '<div class="rdv-day-total"><div class="rdv-day-total-row"><span>Total de la journée</span><strong>' + fmt(ca.ttc) + '</strong></div>'
      + '<div class="rdv-day-total-sub">' + fmt(ca.ht) + ' HT · ' + pluriel(ca.nb, 'document') + (ca.paye > 0.005 ? ' · ' + fmt(ca.paye) + ' encaissés' : '') + '</div></div>' : '')
    + l.map(function(r) { return carteRdv(r, docs); }).join('');
}

function carteRdv(r, docs) {
  var cl = clientDuRdv(r), nom = cl ? cl.nom : r.clientNom || '', tel = r.clientTel || (cl && cl.tel) || '', veh = vehDuRdv(r, cl), id = escHtml(r.id), conf = rdvAConfirmer(r);
  var ligne = function(t) { return t ? '<div class="rdv-sub">' + t + '</div>' : ''; };
  return '<article class="rdv-item ' + escHtml(r.type || 'rdv') + '">'
    + '<div class="rdv-tete"><span class="rdv-time">' + escHtml(r.heure || '—') + '</span><div><div class="rdv-title">' + escHtml(r.title || 'Rendez-vous') + '</div>'
      + (conf ? '<span class="tag tag-att">À confirmer</span>' : RDV_TYPES[r.type] ? '<span class="tag">' + RDV_TYPES[r.type] + '</span>' : '')
      + ligne(nom && (r.title || '').indexOf(nom) < 0 ? cl ? '<button type="button" class="lien" onclick="ouvrirClient(' + cl.id + ')">' + escHtml(nom) + '</button>' : escHtml(nom) : '')
      + ligne(escHtml([nomVeh(veh), veh && veh.vim ? veh.vim.toUpperCase() : ''].filter(Boolean).join(' · ')))
      + ligne(r.lieu && r.lieu !== ADRESSE_GARAGE && !/^Atelier AREPROG/.test(r.lieu) ? escHtml(r.lieu) : '')
      + (r.notes ? '<div class="rdv-sub rdv-notes">' + escHtml(r.notes) + '</div>' : '')
    + '</div><button type="button" class="ibtn ibtn-s" aria-label="Actions" onclick="menuRdv(this,\'' + id + '\')">' + icone('more') + '</button></div>'
    + rdvDocsHTML(r, docs)
    + '<div class="rdv-bas">' + (conf ? '<button type="button" class="btn-p btn-sm" onclick="confirmerRdv(\'' + id + '\')">Confirmer</button>' : '')
      + (tel ? '<a class="btn-s btn-sm" href="tel:+' + telInter(tel) + '">' + icone('phone') + '<span>Appeler</span></a>' : '')
      + (docsDuRdv(r, docs).length || r.type === 'perso' ? '' : '<button type="button" class="btn-s btn-sm" onclick="ajouterDevisAuRdv(\'' + id + '\')">Faire le devis</button>') + '</div></article>';
}

function menuRdv(ancre, id) {
  var r = rdvParId(id), cl = r && clientDuRdv(r);
  if (!r) return;
  ouvrirMenu(ancre, [
    { texte: 'Modifier', icone: 'edit', fn: function() { openRdvModal(id); } },
    { texte: 'Nouveau devis', icone: 'file', aide: 'Rattaché à ce rendez-vous', fn: function() { ajouterDevisAuRdv(id); } },
    '-',
    { texte: 'Envoyer la confirmation', icone: 'send', fn: function() { confirmerRdv(id); } },
    { texte: 'Copier la confirmation', icone: 'copy', aide: 'Pour WhatsApp ou SMS', fn: function() { copyConfirmMsg(id); } },
    rdvAConfirmer(r) && { texte: 'Proposer une autre date', icone: 'undo', fn: function() { refuserRdv(id); } },
    '-',
    cl ? { texte: 'Fiche client', icone: 'user', fn: function() { ouvrirClient(cl.id); } }
      : r.clientNom && { texte: 'Ajouter au carnet', icone: 'user', fn: function() { ficheDepuisRdv(id); } },
    { texte: 'Supprimer', icone: 'trash', danger: true, fn: function() { deleteRdv(id); } }
  ], r.title || 'Rendez-vous');
}

// Client venu de la réservation en ligne, pas encore dans le carnet
function ficheDepuisRdv(id) {
  var r = rdvParId(id);
  openAddClientModal();
  $('ac-nom').value = r.clientNom || '';
  $('ac-tel').value = r.clientTel || '';
  $('ac-email').value = r.clientEmail || '';
}

// Créneau demandé impossible : message au client, puis la demande quitte l'agenda
async function refuserRdv(id) {
  var r = rdvParId(id);
  if (!r) return;
  var quand = new Date(r.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + (r.heure ? ' à ' + r.heure : '');
  var ok = await ecrireAuClient('Proposer une autre date', { email: r.clientEmail || '', sujet: 'Votre demande de rendez-vous du ' + quand,
    message: 'Bonjour ' + (r.clientNom || '').split(' ')[0] + ',\n\nMerci pour votre demande de rendez-vous le ' + quand + '. Ce créneau n\'est malheureusement pas disponible.\n\nQuels autres jours vous conviendraient ? Vous pouvez répondre à ce message ou choisir un nouveau créneau sur https://areprog.fr/rdv.\n\n' + signature() });
  if (!ok) return;
  supprimerFiche('rdvs', r.id);
  rafraichir();
  toast('Demande retirée de l\'agenda', 'ok', { detail: 'Le créneau est de nouveau libre.', action: { texte: 'Annuler', fn: function() { saveRdvs(loadRdvs().concat([r])); rafraichir(); } } });
}

// Documents liés à un RDV. Ancien format : un seul `docId` ; désormais `docIds[]`.
// `docId` reste écrit (premier document) pour les anciens RDV et le connecteur.
function docIdsDuRdv(r) {
  if (r.docIds && r.docIds.length) return r.docIds.slice();
  return r.docId ? [r.docId] : [];
}

function docsDuRdv(r, allDocs) {
  allDocs = allDocs || loadDocs();
  return docIdsDuRdv(r).map(function(id){
    return allDocs.find(function(d){ return d.id === id; });
  }).filter(Boolean);
}

// Chiffre d'affaires d'un ensemble de RDV, à partir des documents liés :
// - un document lié à plusieurs RDV ne compte qu'une fois ;
// - documents annulés et ordres de réparation exclus (un OR double le devis) ;
// - un devis déjà converti en facture (refDevis) ne compte que via la facture.
function caDesRdvs(rdvs, allDocs) {
  allDocs = allDocs || lecture('docs');
  var vus = {}, docs = [];
  rdvs.forEach(function(r) {
    docsDuRdv(r, allDocs).forEach(function(d) {
      if (vus[d.id]) return;
      vus[d.id] = true;
      if (d.statut === 'annulé' || d.type === 'ordre') return;
      docs.push(d);
    });
  });
  var factures = {};
  docs.forEach(function(d){ if (d.type === 'facture' && d.refDevis) factures[d.refDevis] = true; });
  docs = docs.filter(function(d){ return !(d.type === 'devis' && factures[d.num]); });
  var res = { ttc: 0, ht: 0, paye: 0, nb: docs.length };
  docs.forEach(function(d) {
    res.ttc += d.ttc || 0;
    res.ht  += d.ht  || 0;
    if (d.type === 'facture') res.paye += docRecu(d);
  });
  return res;
}

// Documents liés, sur la carte du RDV
function rdvDocsHTML(r, allDocs) {
  var docs = docsDuRdv(r, allDocs);
  return docs.length ? '<div class="rdv-docs">' + docs.map(function(d) {
    return '<button type="button" class="rdv-doc-line' + (d.statut === 'annulé' ? ' off' : '') + '" onclick="ouvrirDoc(' + d.id + ')"><span>' + escHtml(d.num || '') + ' · ' + escHtml(libelleStatut(d.statut, d.type).toLowerCase()) + '</span>'
      + '<span class="rdv-doc-amt">' + fmt(d.ttc || 0) + '</span></button>';
  }).join('') + '</div>' : '';
}

// RDV auquel rattacher le prochain document enregistré (devis créé depuis
// un rendez-vous). Remis à zéro par resetForm / loadDoc.
var _rdvActuel = null;

// Devis pré-rempli avec le client et le véhicule du RDV, rattaché à lui à l'enregistrement
function ajouterDevisAuRdv(rdvId) {
  var r = rdvParId(rdvId), cl = r && clientDuRdv(r);
  if (!r) return;
  resetForm(false, 'devis');
  _rdvActuel = r.id;
  if (cl) selectClient(cl.id, vehDuRdv(r, cl));
  else if (r.clientNom) {
    $('f-cnom').value = r.clientNom;
    $('f-ctel').value = r.clientTel || '';
    $('f-cemail').value = r.clientEmail || '';
    formClientMontrer(true);
  }
  formPret();
  showTab('form');
}

// Ajoute un document aux documents liés d'un RDV (idempotent).
function lierDocAuRdv(rdvId, docId) {
  var rdvs = loadRdvs();
  var r = rdvs.find(function(x){ return String(x.id) === String(rdvId); });
  if (!r) return false;
  var ids = docIdsDuRdv(r);
  if (ids.indexOf(docId) >= 0) return false;
  ids.push(docId);
  r.docIds = ids;
  r.docId = ids[0];
  saveRdvs(rdvs);
  return true;
}

// Facture créée depuis un devis : on la rattache aux mêmes RDV que le devis.
function lierFactureAuxRdvsDuDevis(devisId, factureId) {
  loadRdvs().forEach(function(r) {
    if (docIdsDuRdv(r).indexOf(devisId) >= 0) lierDocAuRdv(r.id, factureId);
  });
}

// ── Fenêtre du rendez-vous ───────────────────────────────────
// Lieu pré-rempli pour tout nouveau rendez-vous (modifiable dans le formulaire).
var ADRESSE_GARAGE = '9 boulevard Marcel Dassault, 64200 Biarritz';

function openRdvModal(rdvId) {
  var r = rdvId ? rdvParId(rdvId) : null;
  if (rdvId && !r) { toast('Ce rendez-vous n\'existe plus', 'attention'); return; }
  editingRdvId = r ? r.id : null;
  var cl = r && clientDuRdv(r);
  _rdvInvite = r && !cl && r.clientNom ? { clientNom: r.clientNom, clientTel: r.clientTel || '', clientEmail: r.clientEmail || '' } : null;
  $('rdv-modal-title').textContent = r ? 'Modifier le rendez-vous' : 'Nouveau rendez-vous';
  $('rdv-title').value = r ? r.title || '' : '';
  $('rdv-type').value = r ? r.type || 'rdv' : 'rdv';
  $('rdv-date').value = r ? r.date || '' : toDateStr(calSelected);
  $('rdv-heure').value = r ? r.heure || '' : '';
  $('rdv-lieu').value = r ? r.lieu || '' : ADRESSE_GARAGE;
  $('rdv-notes').value = r ? r.notes || '' : '';
  $('rdv-plus').open = !!r && r.type !== 'rdv';
  setRappels(r ? r.rappels || (r.rappel ? [r.rappel] : []) : [1440]);
  rdvModalDocIds = r ? docIdsDuRdv(r) : [];
  rdvChoisirClient(cl ? cl.id : '', r && r.vehIdx);
  renderRdvModalDocs();
  $('rdv-delete-btn').style.display = $('rdv-copy-btn').style.display = r ? '' : 'none';
  $('rdv-modal').classList.add('open');
  if (!estMobile()) $('rdv-title').focus();
}

function closeRdvModal() { $('rdv-modal').classList.remove('open'); }

function copyConfirmMsgFromModal() {
  if (editingRdvId) copyConfirmMsg(editingRdvId);
}

// Client du rendez-vous ouvert : son identifiant est dans #rdv-client
function clientRdvModal() {
  var id = $('rdv-client').value;
  return id ? lecture('clients').find(function(c) { return String(c.id) === id; }) || null : null;
}

function rdvChoisirClient(id, veh) {
  $('rdv-client').value = id || '';
  $('rdv-client-search').value = '';
  $('rdv-client-results').style.display = 'none';
  $('rdv-client-results').innerHTML = '';
  var cl = clientRdvModal(), vehs = vehsDe(cl), qui = cl || (_rdvInvite && { nom: _rdvInvite.clientNom, tel: _rdvInvite.clientTel });
  $('rdv-client-picked').style.display = qui ? '' : 'none';
  $('rdv-client-search').style.display = qui ? 'none' : '';
  $('rdv-client-picked-name').textContent = qui ? [qui.nom, qui.tel].filter(Boolean).join(' · ') : '';
  $('rdv-veh-row').style.display = vehs.length > 1 ? '' : 'none';
  $('rdv-vehicule').innerHTML = '<option value="">Non précisé</option>' + vehs.map(function(v, i) {
    return '<option value="' + i + '">' + escHtml([nomVeh(v), (v.vim || '').toUpperCase()].filter(Boolean).join(' · ')) + '</option>';
  }).join('');
  $('rdv-vehicule').value = veh != null && vehs[veh] ? String(veh) : '';
  fillRdvDocSelect();
}

// Recherche client pour le RDV — même patron que renderCodageClientResults() :
// le <select id="rdv-client"> reste la source de vérité (utilisée partout
// ailleurs dans le module RDV), la recherche ne fait que le piloter.
function renderRdvClientResults() { proposerClients('rdv-client-results', $('rdv-client-search').value, 'pickRdvClient'); }

function pickRdvClient(id) { _rdvInvite = null; rdvChoisirClient(id); }

function clearRdvClient() {
  pickRdvClient('');
  $('rdv-client-search').focus();
}

// Documents liés au RDV en cours d'édition dans la modale.
var rdvModalDocIds = [];   // documents liés au rendez-vous ouvert

var _rdvInvite = null;     // client venu de la réservation en ligne, pas dans le carnet

// Documents proposés : ceux du client choisi, sinon les plus récents
function fillRdvDocSelect() {
  var cl = clientRdvModal(), docs = (cl ? docsDuClient(cl) : lecture('docs').slice(0, 50)).filter(function(d) { return rdvModalDocIds.indexOf(d.id) < 0; });
  $('rdv-doc').innerHTML = '<option value="">' + (cl && !docs.length ? 'Aucun autre document pour ce client' : 'Ajouter un document…') + '</option>' + docs.map(function(d) {
    return '<option value="' + d.id + '">' + escHtml([d.num, cl ? '' : d.cn, fmt(d.ttc || 0)].filter(Boolean).join(' · ')) + '</option>';
  }).join('');
}

function ajouterDocRdvModal() {
  var id = Number($('rdv-doc').value);
  if (!id) return;
  rdvModalDocIds.push(id);
  // Le document donne le client s'il n'est pas encore choisi
  var d = docParId(id), cl = d && !$('rdv-client').value && !_rdvInvite && clientDuDoc(d);
  if (cl) rdvChoisirClient(cl.id); else fillRdvDocSelect();
  renderRdvModalDocs();
}

function retirerDocRdvModal(id) {
  rdvModalDocIds = rdvModalDocIds.filter(function(x) { return x !== id; });
  fillRdvDocSelect();
  renderRdvModalDocs();
}

function renderRdvModalDocs() {
  $('rdv-docs-list').innerHTML = rdvModalDocIds.map(function(id) {
    var d = docParId(id);
    return '<div class="rdv-doc-line"><span>' + escHtml(d ? [d.num, d.cn].filter(Boolean).join(' · ') : 'Document supprimé') + '</span><span class="rdv-doc-amt">' + (d ? fmt(d.ttc || 0) : '') + '</span>'
      + '<button type="button" class="ibtn ibtn-s" onclick="retirerDocRdvModal(' + id + ')" aria-label="Retirer">' + icone('x') + '</button></div>';
  }).join('');
}

function saveRdv() {
  var val = function(id) { return $(id).value.trim(); }, title = val('rdv-title'), date = val('rdv-date'), heure = val('rdv-heure');
  if (!title) { champManquant('Indiquez l\'objet du rendez-vous', 'rdv-title'); return; }
  if (!date) { champManquant('Choisissez une date', 'rdv-date'); return; }
  var ancien = editingRdvId ? rdvParId(editingRdvId) : null, cl = clientRdvModal(), rappels = getRappels();
  var deplace = ancien && (ancien.date !== date || (ancien.heure || '') !== heure);
  // Les champs absents de la fenêtre (demande en ligne, statut…) sont conservés
  var rdv = Object.assign({}, ancien, { clientNom: '', clientTel: '', clientEmail: '' }, _rdvInvite, {
    id: ancien ? ancien.id : String(Date.now()),
    title: title, type: $('rdv-type').value, date: date, heure: heure, rappels: rappels,
    // Rappels déjà partis, sauf si le rendez-vous change de moment
    rappelsSent: ancien && !deplace ? (ancien.rappelsSent || []).filter(function(m) { return rappels.indexOf(m) >= 0; }) : [],
    // Heure absolue, lue par les rappels envoyés côté serveur
    fireISO: heure ? new Date(date + 'T' + heure).toISOString() : null,
    clientId: cl ? cl.id : null,
    vehIdx: cl && $('rdv-vehicule').value !== '' ? Number($('rdv-vehicule').value) : null,
    docIds: rdvModalDocIds.slice(), docId: rdvModalDocIds[0] || null,
    lieu: val('rdv-lieu'), notes: val('rdv-notes')
  });
  if (cl) { rdv.clientNom = cl.nom; rdv.clientTel = cl.tel || ''; rdv.clientEmail = cl.email || ''; }
  delete rdv.rappel;
  var rdvs = loadRdvs();
  saveRdvs(ancien ? rdvs.map(function(r) { return r.id === rdv.id ? rdv : r; }) : rdvs.concat([rdv]));
  cancelRdvTimers(rdv.id);
  scheduleRdvNotif(rdv);
  runRappelCheck();
  closeRdvModal();
  calSelected = new Date(date + 'T12:00');
  calDate = new Date(date + 'T12:00');
  if (ongletCourant() === 'agenda') renderAgenda(); else rafraichir();
  toast(ancien ? 'Rendez-vous modifié' : 'Rendez-vous ajouté', 'ok', { detail: jourLisible(date) + (heure ? ' à ' + heure : ''),
    action: ongletCourant() === 'agenda' ? null : { texte: 'Agenda', fn: function() { ouvrirRdv(rdv.id); } } });
}

async function deleteRdv(id) {
  var r = rdvParId(id);
  if (!r || !await confirmer('Supprimer ce rendez-vous ?', { texte: (r.title || 'Rendez-vous') + '\n' + jourLisible(r.date) + (r.heure ? ' à ' + r.heure : ''), ok: 'Supprimer', danger: true })) return;
  cancelRdvTimers(r.id);
  supprimerFiche('rdvs', r.id);
  closeRdvModal();
  rafraichir();
  toast('Rendez-vous supprimé', 'ok', { action: { texte: 'Annuler', fn: function() { saveRdvs(loadRdvs().concat([r])); scheduleRdvNotif(r); rafraichir(); } } });
}

function deleteRdvFromModal() { if (editingRdvId) deleteRdv(editingRdvId); }

// ══════════════════════════════════════════════════════════════
//  EMAIL (Resend, via la fonction Netlify send-email) — Rappels RDV + Envoi devis/factures
// ══════════════════════════════════════════════════════════════
var NOTIF_EMAIL       = 'arthur@areprog.fr'; // destinataire des notifs internes + reply-to client
var _currentDocForEmail = null; // doc en cours d'affichage dans le modal

// État rappels RDV (timers live + boucle de rattrapage)
var _rdvTimers          = {};   // { rdvId: [timeoutId, ...] }
var _rappelLoopInterval = null; // setInterval id pour runRappelCheck
var _rappelInFlight     = {};   // "rdvId|minutes" → true (dédup intra-onglet)
var STALE_RAPPEL_MS     = 7 * 24 * 3600000; // rappels ratés depuis > 7j : on marque sans envoyer
var RAPPEL_LOOP_MS      = 60000; // boucle de rattrapage toutes les 60s

// ── Rappels multiples UI ──────────────────────────────────────
var RAPPEL_OPTIONS = [
  { v:'15',    l:'15 min avant' },
  { v:'30',    l:'30 min avant' },
  { v:'60',    l:'1 heure avant' },
  { v:'120',   l:'2 heures avant' },
  { v:'360',   l:'6 heures avant' },
  { v:'1440',  l:'La veille (24h)' },
  { v:'2880',  l:'2 jours avant' },
  { v:'4320',  l:'3 jours avant' },
  { v:'10080', l:'1 semaine avant' },
];

// ── Rappels (e-mails envoyés à l'atelier) ────────────────────
function addRappelRow(val) {
  var div = document.createElement('div');
  div.className = 'rappel-row';
  div.innerHTML = '<select aria-label="Rappel">' + RAPPEL_OPTIONS.map(function(o) {
    return '<option value="' + o.v + '"' + (o.v === String(val || 1440) ? ' selected' : '') + '>' + o.l + '</option>';
  }).join('') + '</select><button type="button" class="ibtn" onclick="this.parentElement.remove()" aria-label="Retirer ce rappel">' + icone('x') + '</button>';
  $('rdv-rappels-list').appendChild(div);
}

function getRappels() {
  var vals = [];
  document.querySelectorAll('#rdv-rappels-list select').forEach(function(sel) {
    var v = parseInt(sel.value);
    if (v > 0 && vals.indexOf(v) < 0) vals.push(v);
  });
  return vals;
}

function setRappels(arr) {
  $('rdv-rappels-list').innerHTML = '';
  arr.forEach(addRappelRow);
}

// ── Envoi email via la fonction Netlify send-email (Resend, authentifiée) ──
// auto : { type, ref } pour un mail automatique (rappel RDV, alerte impayé) —
// soumis à son interrupteur de l'onglet « Mails auto » ; la réponse dit
// { desactive: true } s'il n'est pas parti.
function envoyerEmail(to, subject, html, replyTo, attachments, auto) {
  return authedFetch('/.netlify/functions/send-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: to, subject: subject, html: html, replyTo: replyTo || undefined, attachments: attachments || undefined,
      auto: auto ? auto.type : undefined, autoRef: auto && auto.ref ? String(auto.ref) : undefined }),
  }).then(function(res) {
    if (!res.ok) return res.json().catch(function(){ return {}; }).then(function(j) {
      throw { status: res.status, text: j.error || ('HTTP ' + res.status) };
    });
    // Historique « Emails envoyés » périmé : rechargé à la prochaine ouverture
    // de l'onglet Mail, ou tout de suite s'il est affiché.
    _sentMails = null;
    if ($('t-envoyes').classList.contains('on')) loadSentMails(true);
    return res.json().catch(function(){ return {}; });
  });
}

// ── Envoi email rappel RDV ────────────────────────────────────
function sendReminderEmail(rdv, minutes) {
  var key = rdv.id + '|' + minutes;
  if (_rappelInFlight[key]) return Promise.resolve();
  _rappelInFlight[key] = true;
  var cl = clientDuRdv(rdv), opt = RAPPEL_OPTIONS.find(function(o){ return parseInt(o.v)===minutes; });
  var label = opt ? opt.l : minutes+' min avant';
  var row = function(l, v) { return v ? '<tr><td style="padding:4px 12px 4px 0;color:#666">'+l+'</td><td style="padding:4px 0"><strong>'+escHtml(v)+'</strong></td></tr>' : ''; };
  var subject = 'Rappel RDV — ' + (rdv.title||'Sans titre') + ' (' + label + ')';
  var html = '<table style="font-family:sans-serif;font-size:14px;border-collapse:collapse">'
    + row('Titre', rdv.title) + row('Date', rdv.date ? fmtDate(rdv.date) : '')
    + row('Heure', rdv.heure||'Non précisée') + row('Lieu', rdv.lieu||'Non précisé')
    + row('Client', (cl && cl.nom) || rdv.clientNom || 'Non précisé') + row('Téléphone', rdv.clientTel || (cl && cl.tel))
    + row('Véhicule', nomVeh(vehDuRdv(rdv, cl))||'Non précisé')
    + row('Notes', rdv.notes) + row('Rappel', label) + '</table>';
  return envoyerEmail(NOTIF_EMAIL, subject, html, null, null, { type: 'rdv-rappel', ref: rdv.title || '' }).then(function() {
    markRappelSent(rdv.id, minutes);
    delete _rappelInFlight[key];
  }).catch(function(e) {
    // Nouvel essai à la prochaine boucle ; le serveur envoie aussi ces rappels
    console.warn('Rappel de rendez-vous :', e);
    delete _rappelInFlight[key];
  });
}

// Marque un rappel comme envoyé dans la liste des rdvs (persisté Firebase + localStorage)
function markRappelSent(rdvId, minutes) {
  var rdvs = loadRdvs();
  var i = rdvs.findIndex(function(r){ return r.id === rdvId; });
  if (i < 0) return;
  rdvs[i].rappelsSent = rdvs[i].rappelsSent || [];
  if (rdvs[i].rappelsSent.indexOf(minutes) < 0) {
    rdvs[i].rappelsSent.push(minutes);
    saveRdvs(rdvs);
  }
}

function cancelRdvTimers(rdvId) {
  var ids = _rdvTimers[rdvId];
  if (!ids) return;
  ids.forEach(function(id){ clearTimeout(id); });
  delete _rdvTimers[rdvId];
}

function cancelAllRdvTimers() {
  Object.keys(_rdvTimers).forEach(cancelRdvTimers);
}

function scheduleRdvNotif(rdv) {
  cancelRdvTimers(rdv.id);
  var rappels = rdv.rappels && rdv.rappels.length ? rdv.rappels
    : (rdv.rappel && rdv.rappel>0 ? [rdv.rappel] : []);
  if (!rdv.heure || !rappels.length) return;
  var sent = rdv.rappelsSent || [];
  var rdvDT = new Date(rdv.date+'T'+rdv.heure);
  rappels.forEach(function(minutes) {
    if (sent.indexOf(minutes) >= 0) return;
    var delay = rdvDT.getTime() - minutes*60000 - Date.now();
    // delay < 0 → la boucle runRappelCheck s'en charge ; > 30j → trop loin
    if (delay < 0 || delay > 30*24*3600000) return;
    var tid = setTimeout(function() {
      sendReminderEmail(rdv, minutes);
    }, delay);
    (_rdvTimers[rdv.id] = _rdvTimers[rdv.id] || []).push(tid);
  });
}

// Boucle de rattrapage : envoie tous les rappels dont l'heure est passée et non encore marqués sent
function runRappelCheck() {
  if (!firebase.auth().currentUser) return;
  var now = Date.now();
  var rdvs = loadRdvs();
  var dirty = false;
  rdvs.forEach(function(rdv) {
    var rappels = rdv.rappels && rdv.rappels.length ? rdv.rappels
      : (rdv.rappel && rdv.rappel>0 ? [rdv.rappel] : []);
    if (!rdv.heure || !rappels.length) return;
    var fireBase = new Date(rdv.date+'T'+rdv.heure).getTime();
    if (isNaN(fireBase)) return;
    rdv.rappelsSent = rdv.rappelsSent || [];
    rappels.forEach(function(m) {
      if (rdv.rappelsSent.indexOf(m) >= 0) return;
      var fire = fireBase - m*60000;
      if (fire > now) return; // futur — géré par scheduleRdvNotif
      if (now - fire > STALE_RAPPEL_MS) {
        // trop vieux : on marque sans envoyer pour éviter un flood
        rdv.rappelsSent.push(m);
        dirty = true;
        return;
      }
      sendReminderEmail(rdv, m);
    });
  });
  if (dirty) saveRdvs(rdvs);
}

function checkTodayNotifs() {
  // Rappels manqués, puis ceux à venir pendant que la gestion est ouverte
  runRappelCheck();
  loadRdvs().forEach(scheduleRdvNotif);
  if (!_rappelLoopInterval) _rappelLoopInterval = setInterval(runRappelCheck, RAPPEL_LOOP_MS);

  // Factures impayées depuis 7, 14 ou 30 jours : un e-mail à l'atelier, une fois par jour
  if (!firebase.auth().currentUser || localStorage.getItem('ar_last_facture_alert_day') === today()) return;
  var l = loadDocs().filter(function(d) { return factureDue(d) && d.statut !== 'créé' && [7, 14, 30].indexOf(joursDepuis(d.date)) >= 0; });
  if (l.length) localStorage.setItem('ar_last_facture_alert_day', today());
  l.forEach(function(d) {
    setTimeout(function() {
      envoyerEmail(NOTIF_EMAIL, 'Facture impayée — ' + (d.cn || '') + ' — depuis ' + joursDepuis(d.date) + ' jours',
        '<p>Reste à payer : <strong>' + fmt(docResteDu(d)) + '</strong> · Réf. : ' + escHtml(d.num || '') + '</p><p>Véhicule : ' + escHtml([d.vm, d.vmo].filter(Boolean).join(' ') || 'non précisé') + '</p>',
        null, null, { type: 'impaye-alerte', ref: d.num || '' }).catch(function() {});
    }, 5000);
  });
}

function docTypeLabel(doc) {
  return doc && doc.type === 'facture' ? 'Facture' : doc && doc.type === 'ordre' ? 'Ordre de réparation' : 'Devis';
}

// Article + libellé accordés selon le type, pour les tournures "ce devis" /
// "cette facture" / "cet ordre de réparation".
function docTypeArticle(type) {
  if (type === 'Facture') return 'cette facture';
  if (type === 'Ordre de réparation') return 'cet ordre de réparation';
  return 'ce devis';
}

// Message par défaut, personnalisé avec les infos déjà connues du document
// (client, véhicule, montant, validité) — reste modifiable avant l'envoi.
function buildDefaultMessage(doc, tpl, type) {
  var prenom = (doc.cn || '').trim().split(/\s+/)[0] || '';
  var salutation = 'Bonjour' + (prenom ? ' ' + prenom : '') + ',';
  var vehicule = [doc.vm, doc.vmo].filter(Boolean).join(' ');
  var montant = fmt(doc.ttc || 0);
  var contact = [tpl.tel, tpl.web].filter(Boolean).join(' · ');
  var signature = 'Cordialement,\n' + (tpl.nom || 'AREPROG') + (contact ? '\n' + contact : '');

  if (type === 'Facture') {
    return salutation + '\n\n'
      + 'Merci pour votre confiance. Vous trouverez ci-joint votre facture ' + (doc.num || '')
      + (vehicule ? ' pour l\'intervention réalisée sur votre ' + vehicule : '') + ', d\'un montant de ' + montant + ' TTC.\n\n'
      + 'N\'hésitez pas à nous contacter pour toute question concernant cette facture.\n\n'
      + signature;
  }
  if (type === 'Ordre de réparation') {
    return salutation + '\n\n'
      + 'Vous trouverez ci-joint l\'ordre de réparation ' + (doc.num || '')
      + (vehicule ? ' pour votre ' + vehicule : '') + '.\n\n'
      + 'Merci de le relire avant votre venue à l\'atelier ; n\'hésitez pas à nous contacter pour toute question.\n\n'
      + signature;
  }
  var validite = doc.ech ? ' Il est valable jusqu\'au ' + fmtDate(doc.ech) + '.' : '';
  return salutation + '\n\n'
    + 'Merci pour votre demande. Vous trouverez ci-joint votre devis ' + (doc.num || '')
    + (vehicule ? ' pour votre ' + vehicule : '') + ', d\'un montant de ' + montant + ' TTC.' + validite + '\n\n'
    + 'Pour valider cette intervention, il vous suffit de répondre à cet email ou de nous appeler'
    + (tpl.tel ? ' au ' + tpl.tel : '') + ' : nous conviendrons ensemble d\'un créneau à l\'atelier.\n\n'
    + 'N\'hésitez pas à revenir vers nous pour toute question, nous restons à votre disposition.\n\n'
    + signature;
}

// Objet par défaut, modifiable avant l'envoi.
function buildDefaultSubject(doc, tpl, type) {
  return (tpl.nom || 'AREPROG') + ' — ' + type + ' ' + (doc.num || '') + ' — ' + fmt(doc.ttc || 0);
}

// Documents du même client, du plus récent au plus ancien
function clientDocsFor(doc) {
  var cl = doc && doc.id && clientDuDoc(doc);
  var l = cl ? docsDuClient(cl) : doc && doc.id ? [doc] : [];
  if (doc && doc.id && !l.some(function(d) { return d.id === doc.id; })) l.unshift(doc);
  return l;
}

// Photos du véhicule du document sur la fiche du client ; à défaut, celles de
// tous ses véhicules.
function findVehiclePhotosForDoc(doc) {
  var cl = doc && clientDuDoc(doc);
  if (!cl) return [];
  var plaque = normPlaque(doc.vim), vehs = vehsDe(cl);
  var v = (plaque && vehs.find(function(x) { return normPlaque(x.vim) === plaque; }))
    || ((doc.vm || doc.vmo) && vehs.find(function(x) { return normQs(x.vm) === normQs(doc.vm) && normQs(x.vmo) === normQs(doc.vmo); }));
  return (v ? [v] : vehs).reduce(function(l, x) { return l.concat(x.photos || []); }, []);
}

function normPlaque(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

// Photos ajoutées juste pour cet envoi (redimensionnées côté client, pas
// persistées sur la fiche véhicule) — {name, base64, contentType}.
var _sendAdHocPhotos = [];

function sendDocByEmail() {
  // Depuis l'aperçu du formulaire : enregistrer d'abord, l'envoi se rattache au document
  if (_apercuForm) {
    var doc = saveDoc(true);
    if (!doc) { closeModal(); return; }
    afficherApercu(doc);
  }
  populateSendEmailModal(_currentDocForEmail);
  $('send-email-modal').classList.add('open');
}

// Aperçu + fenêtre d'envoi. Rien ne part avant le clic sur « Envoyer ».
async function envoyerDocument(docId, relance) {
  var doc = loadDocs().find(function(d) { return d.id === docId; });
  if (!doc) return;
  if (!(doc.lines || []).length) { toast('Ajoutez au moins une prestation avant l\'envoi', 'attention'); return; }
  var aVoir = doc.lines.filter(function(l) { return l.aValider && !l.offert; });
  if (aVoir.length && !await confirmer(aVoir.length > 1 ? aVoir.length + ' prix sont encore à vérifier' : 'Un prix est encore à vérifier', {
    texte: 'Estimé par l\'IA :\n' + aVoir.map(function(l) { return '• ' + l.label + ' : ' + fmt(l.pu) + ' HT'; }).join('\n'),
    ok: 'Les prix sont bons', annuler: 'Vérifier' })) return;
  if (aVoir.length) {
    var docs = loadDocs(), i = docs.findIndex(function(d) { return d.id === docId; });
    docs[i].lines.forEach(function(l) { l.aValider = false; });
    saveDocs(docs);
    if (editId === docId) { lines.forEach(function(l) { l.aValider = false; }); renderLines(); _formRef = getFormHash(); }
  }
  _envoiRelance = !!relance;
  previewDoc(docId);
  sendDocByEmail();
}

// Relance d'un devis sans réponse ou d'une facture en retard : le message est
// prêt, vous le relisez et vous l'envoyez.
function relancerDocument(docId) { envoyerDocument(docId, true); }

function messageRelance(doc, tpl) {
  var bonjour = buildDefaultMessage(doc, tpl, '').split('\n')[0];
  var signature = 'Cordialement,\n' + (tpl.nom || 'AREPROG') + ([tpl.tel, tpl.web].filter(Boolean).length ? '\n' + [tpl.tel, tpl.web].filter(Boolean).join(' · ') : '');
  var veh = [doc.vm, doc.vmo].filter(Boolean).join(' '), n = (doc.relances || []).length;
  if (doc.type === 'facture') {
    var reste = docResteDu(doc);
    return bonjour + '\n\n'
      + (n ? 'Je reviens vers vous au sujet de la facture ' : 'Sauf erreur de notre part, la facture ') + doc.num + ' du ' + fmtDate(doc.date)
      + (n ? ' : ' : ', ') + (reste < (doc.ttc || 0) - 0.005 ? 'il reste ' + fmt(reste) + ' à régler sur ' + fmt(doc.ttc) + ' TTC.' : 'd\'un montant de ' + fmt(doc.ttc) + ' TTC, ' + (n ? 'reste à régler.' : 'n\'est pas encore réglée.')) + '\n\n'
      + 'Vous pouvez la payer par carte avec le bouton ci-dessous, ou par virement. Si votre règlement est déjà parti, ne tenez pas compte de ce message.\n\n'
      + signature;
  }
  return bonjour + '\n\n'
    + 'Je reviens vers vous au sujet du devis ' + doc.num + (veh ? ' pour votre ' + veh : '') + ', d\'un montant de ' + fmt(doc.ttc) + ' TTC.'
    + (doc.ech && doc.ech >= today() ? ' Il est valable jusqu\'au ' + fmtDate(doc.ech) + '.' : '') + '\n\n'
    + 'Souhaitez-vous que nous fixions une date à l\'atelier ? Si un point du devis est à revoir, dites-le-moi, nous l\'adapterons ensemble.\n\n'
    + signature;
}

// Ouvre la fenêtre d'envoi remplie avec l'e-mail préparé par Claude
// (doc.envoiPropose, écrit par netlify/function/mcp). Le connecteur ne peut pas
// envoyer lui-même : rien ne part avant le clic sur « Envoyer » ici.
function ouvrirEnvoiPropose(docId) {
  var doc = loadDocs().find(function(d){ return d.id === docId; });
  if (!doc) { toast('Document introuvable', 'attention', { detail: 'La synchronisation est peut-être encore en cours. Réessayez dans un instant.' }); return; }
  _envoiRelance = false;
  previewDoc(doc.id);
  sendDocByEmail();
  var p = doc.envoiPropose;
  if (!p) return;
  if (p.to) $('send-to-email').value = p.to;
  if (p.sujet) $('send-subject').value = p.sujet;
  if (p.message) $('send-message').value = p.message;
  $('send-last-info').textContent = 'Préparé par Claude le ' + dateHeure(p.at) + '. Vérifiez le document et le message avant d\'envoyer.'
    + (doc.lastEmailAt ? ' Déjà envoyé le ' + dateHeure(doc.lastEmailAt) + ' à ' + (doc.lastEmailTo || '') + '.' : '');
  $('send-last-info').style.display = 'block';
}

// « 22/12/2026 à 14:05 »
function dateHeure(d) {
  var x = new Date(d);
  return isNaN(x) ? '' : x.toLocaleDateString('fr-FR') + ' à ' + x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function onSendDocChange() {
  var id = Number($('send-doc-select').value);
  if (!loadDocs().some(function(d){ return d.id === id; })) return;
  _envoiRelance = false;
  previewDoc(id); // le PDF joint est celui affiché
  populateSendEmailModal(_currentDocForEmail);
}

function populateSendEmailModal(doc) {
  doc = doc || {};
  var tpl = loadTemplate(), type = docTypeLabel(doc);
  $('send-h').textContent = _envoiRelance ? 'Relancer ' + (doc.cn || 'le client') : 'Envoyer par e-mail';
  $('send-to-email').value = doc.ce || '';
  $('send-subject').value = _envoiRelance ? (tpl.nom || 'AREPROG') + ' — Votre ' + type.toLowerCase() + ' ' + (doc.num || '') : buildDefaultSubject(doc, tpl, type);
  $('send-message').value = _envoiRelance ? messageRelance(doc, tpl) : buildDefaultMessage(doc, tpl, type);
  $('send-opt-recap').checked = true;
  $('send-opt-pj').checked = true;
  $('send-opt-avis').checked = !_envoiRelance;
  $('send-opt-avis-row').style.display = type === 'Facture' && !_envoiRelance ? '' : 'none';
  $('send-opt-paie').checked = true;
  $('send-opt-paie-row').style.display = docPayableEnLigne(doc) ? '' : 'none';

  var traces = (doc.lastEmailAt ? ['Envoyé le ' + dateHeure(doc.lastEmailAt) + (doc.lastEmailTo ? ' à ' + doc.lastEmailTo : '')] : [])
    .concat((doc.relances || []).slice(-1).map(function(r) { return 'relancé le ' + dateHeure(r.at); }));
  $('send-last-info').textContent = traces.join(', ');
  $('send-last-info').style.display = traces.length ? 'block' : 'none';

  var docs = clientDocsFor(doc);
  $('send-doc-row').style.display = docs.length > 1 && !_envoiRelance ? 'block' : 'none';
  $('send-doc-select').innerHTML = docs.map(function(d) {
    return '<option value="' + d.id + '"' + (d.id === doc.id ? ' selected' : '') + '>' + escHtml([docTypeLabel(d) + ' ' + (d.num || ''), fmtDate(d.date), fmt(d.ttc)].join(' · ')) + '</option>';
  }).join('');

  _sendAdHocPhotos = [];
  renderSendAdHocPhotos();
  renderSendExistingPhotos(doc);
  etatBloc('send-email-status');
  direEtat($('send-photo-status'), '');
  $('send-email-confirm-btn').disabled = false;
  texteBouton($('send-email-confirm-btn'), 'Envoyer');
}

function renderSendExistingPhotos(doc) {
  $('send-photo-existing').innerHTML = findVehiclePhotosForDoc(doc).map(function(p) {
    return '<label class="veh-thumb veh-choix"' + attrFichier(p) + ' title="' + escHtml(p.name || '') + '">'
      + '<input type="checkbox" class="send-photo-cb" data-chemin="' + escHtml(p.path) + '" data-name="' + escHtml(p.name || 'photo.jpg') + '" aria-label="Joindre ' + escHtml(p.name || 'cette photo') + '"/></label>';
  }).join('');
}

async function addSendAdHocPhotos(input) {
  var files = Array.prototype.slice.call(input.files || []), etat = $('send-photo-status');
  input.value = '';
  for (var i = 0; i < files.length; i++) {
    direEtat(etat, 'Préparation ' + (i + 1) + ' sur ' + files.length + '…');
    try {
      var img = await resizeImage(files[i], 1200);
      if (!img) throw new Error('Image illisible : ' + (files[i].name || ''));
      _sendAdHocPhotos.push({ name: safeUploadName(files[i].name || 'photo', 'jpg'), base64: img.base64, contentType: img.contentType });
      renderSendAdHocPhotos();
    } catch(e) { direEtat(etat, e.message, 'ko'); return; }
  }
  direEtat(etat, '');
}

function renderSendAdHocPhotos() {
  $('send-photo-adhoc').innerHTML = _sendAdHocPhotos.map(function(p, i) {
    return '<div class="veh-thumb" style="background-image:url(\'data:' + p.contentType + ';base64,' + p.base64 + '\')">'
      + '<div class="veh-thumb-acts"><button type="button" onclick="removeSendAdHocPhoto(' + i + ')">Retirer</button></div></div>';
  }).join('');
}

function removeSendAdHocPhoto(i) {
  _sendAdHocPhotos.splice(i, 1);
  renderSendAdHocPhotos();
}

// Email "lettre à en-tête" : couleur/nom/activité/pied de page repris du
// template de document (onglet Réglages), montant et référence en résumé,
// PDF joint au lieu d'un lien à cliquer. opts permet de masquer les blocs
// générés automatiquement (récap, mention PJ, avis Google) depuis la modale.
function buildDocEmailHtml(doc, tpl, type, message, opts) {
  opts = opts || {};
  var color = /^#[0-9a-fA-F]{6}$/.test(tpl.color) ? tpl.color : '#2196F3';
  var row = function(label, val, accent) {
    if (!val) return '';
    return '<tr><td style="padding:5px 0;color:#6b7280;font-size:13px">' + label + '</td>'
      + '<td style="padding:5px 0;text-align:right;font-size:13px' + (accent ? ';font-weight:700;color:' + color : ';color:#111') + '">' + val + '</td></tr>';
  };
  var recap = '<table style="width:100%;border-collapse:collapse">'
    + row('Référence', escHtml(doc.num || ''))
    + row('Date', doc.date ? fmtDate(doc.date) : '')
    + (type === 'Devis' && doc.ech ? row('Valable jusqu\'au', fmtDate(doc.ech)) : '')
    + row('Montant TTC', fmt(doc.ttc || 0), true)
    + '</table>';

  return '<div style="background:#f4f5f7;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">'
    + '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb">'
      + '<div style="background:' + color + ';padding:22px 28px">'
        + '<div style="color:#fff;font-size:20px;font-weight:700;letter-spacing:.3px">' + escHtml(tpl.nom || 'AREPROG') + '</div>'
        + (tpl.activite ? '<div style="color:rgba(255,255,255,.85);font-size:12px;margin-top:2px">' + escHtml(tpl.activite) + '</div>' : '')
      + '</div>'
      + '<div style="padding:26px 28px">'
        + '<p style="margin:0 0 18px;font-size:14px;color:#111;line-height:1.6">' + escHtml(message).replace(/\n/g, '<br>') + '</p>'
        + (opts.recap ? '<div style="background:#f9fafb;border:1px solid #eef0f2;border-radius:8px;padding:14px 18px;margin:0 0 18px">' + recap + '</div>' : '')
        + (opts.pj ? '<p style="margin:0' + (type === 'Facture' ? ' 0 22px' : '') + ';font-size:13px;color:#374151">📎 Vous trouverez ' + docTypeArticle(type) + ' en pièce jointe, au format PDF.</p>' : '')
        + (opts.lienPaiement && doc.type === 'devis'
          ? '<div style="text-align:center;padding:18px 0 20px;border-top:1px solid #eef0f2">'
            + '<p style="margin:0 0 12px;font-size:13px;color:#374151">Réglez l\'acompte de <strong>' + fmt(opts.resteDu) + '</strong> par carte bancaire : il est déduit de la facture, et votre étiquette d\'envoi prépayée vous arrive par e-mail dès le paiement.</p>'
            + '<a href="' + escHtml(opts.lienPaiement) + '" style="display:inline-block;background:#0b7a52;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 30px;border-radius:8px">💳 Payer l\'acompte de ' + fmt(opts.resteDu) + '</a>'
            + '<p style="margin:10px 0 0;font-size:11px;color:#9ca3af">Paiement sécurisé par Stripe.</p>'
          + '</div>'
          : '')
        + (opts.lienPaiement && doc.type !== 'devis'
          ? '<div style="text-align:center;padding:18px 0 20px;border-top:1px solid #eef0f2">'
            + '<p style="margin:0 0 12px;font-size:13px;color:#374151">Réglez ' + (opts.resteDu < (doc.ttc || 0) ? 'le reste dû (' + fmt(opts.resteDu) + ')' : 'cette facture') + ' en ligne par carte bancaire, en toute sécurité :</p>'
            + '<a href="' + escHtml(opts.lienPaiement) + '" style="display:inline-block;background:#0b7a52;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 30px;border-radius:8px">💳 Payer ' + fmt(opts.resteDu) + ' par carte</a>'
            + '<p style="margin:10px 0 0;font-size:11px;color:#9ca3af">Paiement sécurisé par Stripe. Vous pouvez aussi régler par virement.</p>'
          + '</div>'
          : '')
        + (type === 'Facture' && opts.avis
          ? '<div style="text-align:center;padding-top:18px;border-top:1px solid #eef0f2">'
            + '<p style="margin:0 0 12px;font-size:13px;color:#374151">Si vous êtes satisfait(e) de notre intervention, un avis Google nous aiderait beaucoup à nous faire connaître :</p>'
            + '<a href="' + GOOGLE_REVIEW_URL + '" style="display:inline-block;background:' + color + ';color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 28px;border-radius:8px">★★★★★ Laisser un avis Google</a>'
          + '</div>'
          : '')
      + '</div>'
      + '<div style="background:#f9fafb;border-top:1px solid #eef0f2;padding:16px 28px;font-size:11px;color:#9ca3af;line-height:1.7">'
        + escHtml(tpl.footer || '').replace(/\n/g, '<br>')
      + '</div>'
    + '</div>'
  + '</div>';
}

async function confirmSendEmail() {
  var toEmail = $('send-to-email').value.trim(), subject = $('send-subject').value.trim();
  if (!/^\S+@\S+\.\S+$/.test(toEmail)) { etatBloc('send-email-status', 'ko', 'Indiquez une adresse e-mail valide.'); $('send-to-email').focus(); return; }
  if (!subject) { etatBloc('send-email-status', 'ko', 'L\'objet est obligatoire.'); $('send-subject').focus(); return; }
  var btn = $('send-email-confirm-btn');
  btn.disabled = true;
  etatBloc('send-email-status');
  texteBouton(btn, 'Préparation du PDF…');
  try {
    var doc = _currentDocForEmail || {};
    var pdfB64 = await generatePdfBase64();
    // Au-delà d'environ 6 Mo, la fonction Netlify coupe sans répondre : mêmes
    // limites que le serveur (send-email.js), pour un message clair.
    if (pdfB64.length > 4 * 1024 * 1024) throw new Error('Le PDF est trop lourd pour un e-mail. Réduisez le nombre de lignes, puis réessayez.');
    var attachments = [{ filename: buildPdfTitle(doc) + '.pdf', content: pdfB64 }];
    var cochees = Array.prototype.slice.call(document.querySelectorAll('#send-photo-existing .send-photo-cb:checked'));
    if (cochees.length) texteBouton(btn, 'Préparation des photos…');
    for (var i = 0; i < cochees.length; i++) {
      attachments.push({ filename: cochees[i].dataset.name || ('photo-' + (i + 1) + '.jpg'), content: await contenuFichier(cochees[i]) });
    }
    _sendAdHocPhotos.forEach(function(p) { attachments.push({ filename: p.name, content: p.base64 }); });
    if (attachments.reduce(function(s, a){ return s + a.content.length; }, 0) > 5 * 1024 * 1024) throw new Error('Le PDF et les photos sont trop lourds pour un seul e-mail. Retirez une photo, puis réessayez.');

    texteBouton(btn, 'Envoi…');
    var type = docTypeLabel(doc);
    var opts = { recap: $('send-opt-recap').checked, pj: $('send-opt-pj').checked, avis: $('send-opt-avis').checked };
    if ($('send-opt-paie').checked && docPayableEnLigne(doc)) {
      opts.lienPaiement = lienPaiementDoc(doc);
      opts.resteDu = montantEnLigne(doc);
    }
    await envoyerEmail(toEmail, subject, buildDocEmailHtml(doc, loadTemplate(), type, $('send-message').value, opts), NOTIF_EMAIL, attachments);

    // Trace de l'envoi sur le document ; un brouillon devient « envoyé »
    var docs = loadDocs(), d = docs.find(function(x){ return x.id === doc.id; });
    if (d) {
      var quand = new Date().toISOString();
      if (_envoiRelance) d.relances = (d.relances || []).concat([{ at: quand, to: toEmail, sujet: subject }]);
      else { d.lastEmailAt = quand; d.lastEmailTo = toEmail; }
      if (d.statut === 'créé') d.statut = 'envoyé';
      d.envoiPropose = null; // proposition de Claude traitée
      if (type === 'Facture' && opts.avis) { d.avisEmailAt = quand; d.avisEmailTo = toEmail; }
      saveDocs(docs);
      _currentDocForEmail = d;
    }
    $('send-email-modal').classList.remove('open');
    closeModal();
    rafraichir();
    toast(_envoiRelance ? 'Relance envoyée' : type + ' ' + (doc.num || '') + (type === 'Facture' ? ' envoyée' : ' envoyé'), 'ok', { detail: 'À ' + toEmail });
    _envoiRelance = false;
  } catch(e) {
    console.error('Envoi du document :', e);
    etatBloc('send-email-status', 'ko', messageErreur(e));
  } finally {
    btn.disabled = false;
    texteBouton(btn, 'Envoyer');
  }
}

// ── Demande d'avis Google (facture payée → e-mail avec lien vers l'avis) ──
// Réutilise la fonction générique send-email : pas de PDF joint, juste un
// bouton vers la fiche Google de l'atelier.
var GOOGLE_REVIEW_URL = 'https://g.page/r/CQNOwHcSQhflEBM/review';
var _currentDocForAvis = null;

function openAvisModal(docId) {
  var doc = loadDocs().find(function(d){ return d.id === docId; });
  if (!doc) return;
  _currentDocForAvis = doc;
  $('avis-to-email').value = doc.ce || '';
  $('avis-message').value = buildDefaultMessage(doc, {}, '').split('\n')[0] + '\n\n'
    + 'Merci d\'avoir fait confiance à AREPROG. Si vous êtes satisfait(e) de l\'intervention, '
    + 'un avis Google nous aiderait beaucoup à nous faire connaître.\n\n'
    + 'Cordialement,\nAREPROG';
  $('avis-last-info').textContent = doc.avisEmailAt ? 'Déjà demandé le ' + dateHeure(doc.avisEmailAt) + (doc.avisEmailTo ? ' à ' + doc.avisEmailTo : '') : '';
  $('avis-last-info').style.display = doc.avisEmailAt ? 'block' : 'none';
  etatBloc('avis-status');
  $('avis-confirm-btn').disabled = false;
  $('avis-confirm-btn').textContent = 'Envoyer';
  $('avis-modal').classList.add('open');
}

function buildAvisEmailHtml(tpl, message) {
  var color = /^#[0-9a-fA-F]{6}$/.test(tpl.color) ? tpl.color : '#2196F3';
  return '<div style="background:#f4f5f7;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">'
    + '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb">'
      + '<div style="background:' + color + ';padding:22px 28px">'
        + '<div style="color:#fff;font-size:20px;font-weight:700;letter-spacing:.3px">' + escHtml(tpl.nom || 'AREPROG') + '</div>'
      + '</div>'
      + '<div style="padding:26px 28px">'
        + '<p style="margin:0 0 22px;font-size:14px;color:#111;line-height:1.6">' + escHtml(message).replace(/\n/g, '<br>') + '</p>'
        + '<div style="text-align:center">'
          + '<a href="' + GOOGLE_REVIEW_URL + '" style="display:inline-block;background:' + color + ';color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 28px;border-radius:8px">★★★★★ Laisser un avis Google</a>'
        + '</div>'
      + '</div>'
      + '<div style="background:#f9fafb;border-top:1px solid #eef0f2;padding:16px 28px;font-size:11px;color:#9ca3af;line-height:1.7">'
        + escHtml(tpl.footer || '').replace(/\n/g, '<br>')
      + '</div>'
    + '</div>'
  + '</div>';
}

async function confirmSendAvis() {
  var toEmail = $('avis-to-email').value.trim(), btn = $('avis-confirm-btn');
  if (!/^\S+@\S+\.\S+$/.test(toEmail)) { etatBloc('avis-status', 'ko', 'Indiquez une adresse e-mail valide.'); $('avis-to-email').focus(); return; }
  btn.disabled = true;
  btn.textContent = 'Envoi…';
  etatBloc('avis-status');
  try {
    var tpl = loadTemplate();
    await envoyerEmail(toEmail, (tpl.nom || 'AREPROG') + ' — Votre avis compte pour nous', buildAvisEmailHtml(tpl, $('avis-message').value), NOTIF_EMAIL);
    var docs = loadDocs(), d = docs.find(function(x){ return x.id === (_currentDocForAvis || {}).id; });
    if (d) {
      d.avisEmailAt = new Date().toISOString();
      d.avisEmailTo = toEmail;
      saveDocs(docs);
      rafraichir();
    }
    $('avis-modal').classList.remove('open');
    toast('Demande d\'avis envoyée', 'ok', { detail: 'À ' + toEmail });
  } catch(e) {
    etatBloc('avis-status', 'ko', messageErreur(e));
  } finally {
    btn.disabled = false;
    btn.textContent = 'Envoyer';
  }
}

async function generatePdfBase64(elId, opts) {
  opts = opts || {};
  var scale = opts.scale || 2;
  var quality = opts.quality || 0.92;
  // Utiliser jsPDF + html2canvas pour capturer le document
  var original = $(elId || 'preview');
  if (!original) throw new Error('Aperçu non disponible');

  // Le #preview affiché à l'écran suit .modal-inner{max-width:100%}, donc sur
  // mobile / fenêtre étroite il est rétréci (colonnes tassées, texte coupé).
  // On clone le contenu dans des conteneurs hors-écran à largeur fixe "desktop"
  // pour que le PDF soit toujours généré avec la mise en page complète.
  // Chaque enfant .pdf-newpage (annexe prestations, CGV) ouvre une nouvelle
  // section, capturée à part pour commencer en haut d'une nouvelle page.
  var sections = [[]];
  Array.prototype.forEach.call(original.cloneNode(true).childNodes, function(n) {
    if (n.nodeType === 1 && n.classList.contains('pdf-newpage') && sections[sections.length - 1].length) sections.push([]);
    sections[sections.length - 1].push(n);
  });

  var { jsPDF } = window.jspdf;
  var pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  var imgW = 210; // A4 width mm
  var pageH = 297; // A4 height mm
  var contMargin = 12; // marge haute (mm) des pages de suite d'une section
  var firstPage = true;

  for (var si = 0; si < sections.length; si++) {
    var clone = document.createElement('div');
    clone.className = original.className;
    clone.style.width = '780px';
    clone.style.maxWidth = 'none';
    clone.style.padding = '44px 52px';
    sections[si].forEach(function(n) { clone.appendChild(n); });
    var first = clone.firstElementChild;
    if (first && first.classList.contains('pdf-newpage')) { first.style.marginTop = '0'; first.style.borderTop = 'none'; first.style.paddingTop = '0'; }

    var wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;top:0;left:-99999px;width:780px;background:#fff';
    wrap.appendChild(clone);
    document.body.appendChild(wrap);

    var canvas, cuts = [];
    try {
      // Positions (px CSS) où l'on peut couper sans trancher une ligne de texte :
      // entre deux blocs, deux lignes de tableau ou deux fiches prestation.
      var top0 = clone.getBoundingClientRect().top;
      clone.querySelectorAll(':scope > *, tr, .d-fiche, .d-decharge, .d-annexe-head').forEach(function(el) {
        var r = el.getBoundingClientRect();
        cuts.push(r.top - top0, r.bottom - top0);
      });
      var cssH = clone.offsetHeight;
      canvas = await html2canvas(clone, {
        scale: scale,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });
    } finally {
      document.body.removeChild(wrap);
    }

    var pxPerCss = canvas.height / cssH;
    var pxPerMm = canvas.width / imgW;
    cuts = cuts.map(function(c) { return Math.round(c * pxPerCss); }).sort(function(a, b) { return a - b; });

    // Section qui déborde de peu (≤ 25 %) : on la réduit pour la garder sur une
    // seule page (annexe garanties + CGV) plutôt que d'ajouter une page presque vide.
    var fullPage = Math.floor(pageH * pxPerMm);
    if (canvas.height > fullPage && canvas.height <= fullPage * 1.25) {
      var k = fullPage / canvas.height;
      if (!firstPage) pdf.addPage();
      firstPage = false;
      pdf.addImage(canvas.toDataURL('image/jpeg', quality), 'JPEG', imgW * (1 - k) / 2, 0, imgW * k, pageH);
      continue;
    }

    // Découpe en pages, en coupant au dernier bloc qui tient entièrement
    var pos = 0, pageOfSection = 0;
    while (pos < canvas.height - 2) {
      var marginMm = pageOfSection ? contMargin : 0;
      var avail = Math.floor((pageH - marginMm) * pxPerMm);
      var end = Math.min(canvas.height, pos + avail);
      if (end < canvas.height) {
        var best = 0;
        cuts.forEach(function(c) { if (c > pos + avail * 0.3 && c <= end) best = c; });
        if (best) end = best;
      }
      var slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = end - pos;
      var ctx = slice.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, pos, canvas.width, end - pos, 0, 0, canvas.width, end - pos);
      if (!firstPage) pdf.addPage();
      firstPage = false;
      pdf.addImage(slice.toDataURL('image/jpeg', quality), 'JPEG', 0, marginMm, imgW, (end - pos) / pxPerMm);
      pos = end;
      pageOfSection++;
    }
  }

  // Retourner en base64 sans le prefixe data:
  var b64 = pdf.output('datauristring');
  return b64.split(',')[1];
}

// ── Message de confirmation ──────────────────────────────────
function buildConfirmMsg(rdv) {
  var tpl = loadTemplate(), cl = clientDuRdv(rdv), v = vehDuRdv(rdv, cl) || vehsDe(cl)[0];
  var nom = (cl && cl.type !== 'pro' && cl.nom) || (!cl && rdv.clientNom) || '';
  var enLigne = rdv.source === 'client_booking', doc = docsDuRdv(rdv, lecture('docs'))[0];
  var objet = enLigne ? (doc ? resumePrestations(doc) : '') : rdv.title;
  return ['Bonjour ' + nom.split(' ')[0] + ' !', '', 'Je vous confirme notre rendez-vous' + (enLigne ? '' : ' pour l\'intervention') + ' :', '',
    '📅 ' + new Date(rdv.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    rdv.heure ? '🕐 ' + rdv.heure : null,
    '📍 ' + (enLigne || !rdv.lieu ? ADRESSE_GARAGE : rdv.lieu),
    objet ? '🔧 ' + objet : null, '',
    v && v.vm ? '🚗 Véhicule : ' + nomVeh(v) + '\n' : null,
    // Les notes d'une demande en ligne reprennent ce que le client a lui-même écrit
    rdv.notes && !enLigne ? '📝 ' + rdv.notes + '\n' : null,
    'N\'hésitez pas à me contacter si besoin.', '', 'À bientôt,', tpl.nom || 'AREPROG', tpl.tel || '06 67 92 46 30'
  ].filter(function(l) { return l !== null; }).join('\n').replace('Bonjour  !', 'Bonjour !');
}

function copyConfirmMsg(id) {
  var r = rdvParId(id);
  if (r) copierTexte(buildConfirmMsg(r), 'Message copié');
}

// ── Helpers ─────────────────────────────────────────────────
function toDateStr(d) {
  var y = d.getFullYear();
  var m = String(d.getMonth()+1).padStart(2,'0');
  var j = String(d.getDate()).padStart(2,'0');
  return y+'-'+m+'-'+j;
}

// ============================================================
//  TABS (complet avec agenda)
// ============================================================

// Fermer les dropdowns au clic extérieur
document.addEventListener('click', function() {
  document.querySelectorAll('.status-pill.open').forEach(function(p){ p.classList.remove('open'); });
});

function quickSetStatus(docId, statut) {
  var docs = loadDocs();
  var d = docs.find(function(x){ return x.id === docId; });
  if (!d || d.statut === statut) return;
  var avant = d.statut;
  d.statut = statut;
  saveDocs(docs);
  rafraichir();
  // Facture passée « payée » sans règlement : on ouvre la saisie du paiement,
  // pour pouvoir le retrouver ensuite sur le relevé.
  if (statut === 'payé' && d.type === 'facture' && docSansDetail(d) > 0.005) { openPaiementModal(docId, true); return; }
  toast((d.num || 'Document') + ' : ' + libelleStatut(statut, d.type).toLowerCase(), 'ok', { action: { texte: 'Annuler', fn: function() {
    var l = loadDocs(), x = l.find(function(y) { return y.id === docId; });
    if (x) { x.statut = avant; saveDocs(l); rafraichir(); }
  } } });
}

// Ce qu'un nouveau document reprend d'un autre : le client, le véhicule et les
// prestations. Ni envois, ni règlements, ni lien avec un dossier.
var CHAMPS_COPIES = ['type','clientId','cn','ca','cv','ct','ce','csiret','ctva','vm','vmo','vmot','van','vim','vkm','lines','gains','customGains','htBrut','remiseLignes','remiseGlobale','remiseTotale','ht','notes','nint','motif','delai'];

function copierDoc(orig, champs) {
  var c = {};
  CHAMPS_COPIES.forEach(function(k) { if (orig[k] !== undefined) c[k] = JSON.parse(JSON.stringify(orig[k])); });
  c.id = Date.now();
  c.date = today();
  c.ech = plusDays(30);
  c.statut = 'créé';
  c.paiements = [];
  c.acompte = null;
  c.tvaRate = TVA_RATE;
  Object.assign(c, champs || {});
  c.tva = (c.ht || 0) * c.tvaRate / 100;
  c.ttc = (c.ht || 0) + c.tva;
  if (!c.num) c.num = genNum(DOC_PREFIXES[c.type]);
  return c;
}

// ============================================================
//  DUPLIQUER UN DOCUMENT
// ============================================================
function duplicateDoc(docId) {
  var orig = loadDocs().find(function(d){ return d.id === docId; });
  if (!orig) return;
  var copie = copierDoc(orig);
  saveDocs([copie].concat(loadDocs()));
  rafraichir();
  fermerPanneau();
  loadDoc(copie.id);
  toast(copie.num + ' créé' + (copie.type === 'facture' ? 'e' : ''), 'ok', { detail: 'Copie de ' + orig.num });
}

// ============================================================
//  DEVIS → FACTURE EN 1 CLIC
// ============================================================
async function devisToFacture(docId) {
  var devis = loadDocs().find(function(d){ return d.id === docId; });
  if (!devis) return;
  var deja = loadDocs().find(function(d) { return d.type === 'facture' && d.refDevis && d.refDevis === devis.num && d.statut !== 'annulé'; });
  if (deja) {
    if (!await confirmer('Ce devis est déjà facturé', { texte: 'La facture ' + deja.num + ' a été créée depuis ' + devis.num + '.', ok: 'Ouvrir ' + deja.num, annuler: 'Fermer' })) return;
    ouvrirDoc(deja.id);
    return;
  }
  var r = await saisirChamps('Créer la facture', { ok: 'Créer la facture', texte: devis.num + ' · ' + devis.cn + ' · ' + fmt(devis.ttc) + ' TTC\nLe devis est conservé et passe en « Accepté ».',
    champs: [{ cle: 'date', libelle: 'Date de la facture', type: 'date', valeur: today() }],
    verifier: function(v) { return /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? '' : 'Indiquez la date de la facture.'; } });
  if (!r) return;
  var ech = new Date(r.date + 'T12:00');
  ech.setDate(ech.getDate() + 30);
  var facture = copierDoc(devis, {
    type: 'facture', date: r.date, ech: jourISO(ech), tvaRate: devis.tvaRate == null ? TVA_RATE : devis.tvaRate,
    acompte: devis.acompte && devis.acompte.recu ? devis.acompte : null, // payé sur le devis : déduit de la facture
    accordUsage: devis.accordUsage || null,
    refDevis: devis.num,
    demandeRef: devis.demandeRef || null // la facture s'affiche dans l'espace client du dossier
  });
  if (facture.notes === NOTES_DEFAUT.devis) facture.notes = NOTES_DEFAUT.facture;
  var docs = loadDocs(), dv = docs.find(function(d) { return d.id === docId; });
  if (dv.statut === 'envoyé' || dv.statut === 'créé') dv.statut = 'accepté';
  docs.unshift(facture);
  saveDocs(docs);
  lierFactureAuxRdvsDuDevis(devis.id, facture.id);
  rafraichir();
  if (ongletCourant() === 'form') loadDoc(facture.id); else ouvrirDoc(facture.id);
  toast('Facture ' + facture.num + ' créée', 'ok', { detail: 'Depuis le devis ' + devis.num });
}

// ══════════════════════════════════════════════════════════════
//  OPTIONS CODAGE — sélection client/véhicule + envoi email du
//  catalogue de codages (codages-data.js) correspondant au modèle.
// ══════════════════════════════════════════════════════════════
var _codageClient = null;
var _codageVehs = [];
var _codageVeh = null;
var _codageModelKey = null;

function initCodageTab() {
  $('codage-client-results').style.display = 'none';
}

function normCodageStr(s) {
  return (s || '').toString().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function renderCodageClientResults() { proposerClients('codage-client-results', $('codage-client-search').value, 'pickCodageClient'); }

// ── Options codage ──
function pickCodageClient(id) {
  var cl = lecture('clients').find(function(c) { return c.id === id; });
  if (!cl) return;
  _codageClient = cl;
  _codageVehs = vehsDe(cl);
  $('codage-client-results').style.display = 'none';
  $('codage-client-search').value = '';
  $('codage-client-row').style.display = 'none';
  $('codage-client-picked').style.display = '';
  $('codage-client-picked-name').textContent = [cl.nom, cl.email].filter(Boolean).join(' · ');
  $('codage-veh-select').innerHTML = _codageVehs.map(function(v, i) { return '<option value="' + i + '">' + escHtml(nomVeh(v) || 'Véhicule ' + (i + 1)) + '</option>'; }).join('');
  $('codage-veh-row').style.display = _codageVehs.length ? '' : 'none';
  onCodageVehChange();
}

function resetCodageClient() {
  _codageClient = null; _codageVeh = null; _codageVehs = [];
  ['codage-client-picked', 'codage-veh-row', 'codage-model-card', 'codage-options-card', 'codage-send-card'].forEach(function(id) { $(id).style.display = 'none'; });
  $('codage-client-row').style.display = '';
  $('codage-client-search').value = '';
  $('codage-client-search').focus();
}

function onCodageVehChange() {
  _codageVeh = _codageVehs[Number($('codage-veh-select').value || 0)] || null;
  $('codage-immat').value = (_codageVeh && _codageVeh.vim) || '';
  $('codage-finition').value = _codageVeh ? [_codageVeh.vmot, _codageVeh.van].filter(Boolean).join(' / ') : '';
  ['codage-model-card', 'codage-options-card', 'codage-send-card'].forEach(function(id) { $(id).style.display = ''; });
  populateCodageModelSelect(matchCodageModel(_codageVeh));
  renderCodageOptions();
  prefillCodageSend();
}

// Rapprochement marque/modèle libre (champ texte du carnet clients) avec
// une clé du catalogue codages-data.js : comparaison par mots-clés normalisés
// (accents/casse ignorés), pas de liste de marques figée côté app.
function matchCodageModel(veh) {
  var cat = window.CODAGES_CATALOGUE || {};
  var hay = normCodageStr(veh ? [veh.vm, veh.vmo].join(' ') : '');
  if (!hay) return null;
  var best = null, bestScore = 0;
  Object.keys(cat).forEach(function(key) {
    var m = cat[key];
    var needle = normCodageStr([m.marque, m.modele, key.replace(/-/g, ' ')].join(' '));
    var words = needle.split(' ').filter(function(w) { return w.length > 1; });
    var score = words.reduce(function(s, w) { return s + (hay.indexOf(w) >= 0 ? 1 : 0); }, 0);
    if (score > bestScore) { bestScore = score; best = key; }
  });
  return bestScore > 0 ? best : null;
}

function populateCodageModelSelect(preselectKey) {
  var cat = window.CODAGES_CATALOGUE || {}, sel = $('codage-model-select');
  sel.innerHTML = '<option value="">Choisir un modèle…</option>' + Object.keys(cat).map(function(k) {
    return '<option value="' + k + '">' + escHtml(cat[k].marque + ' ' + cat[k].modele + ' (' + cat[k].periode + ')') + '</option>';
  }).join('');
  sel.value = preselectKey || '';
  _codageModelKey = sel.value || null;
}

var FAISABILITE_TAGS = { OUI: ['ok', 'Oui'], COND: ['att', 'Sous condition'], RETROFIT: ['info', 'Pièce à ajouter'], ENTRETIEN: ['', 'Entretien'] };

var FAISABILITE_LABELS = { OUI: 'OUI', COND: 'SOUS CONDITION', RETROFIT: 'RETROFIT', ENTRETIEN: 'ENTRETIEN' };
var FAISABILITE_COLORS = {
  OUI:       { bg: '#dcfce7', fg: '#0b7a52' },
  COND:      { bg: '#fef3c7', fg: '#92610a' },
  RETROFIT:  { bg: '#dbeafe', fg: '#1d4ed8' },
  ENTRETIEN: { bg: '#e5e7eb', fg: '#374151' },
};

function renderCodageOptions() {
  _codageModelKey = $('codage-model-select').value || null;
  var m = _codageModelKey && (window.CODAGES_CATALOGUE || {})[_codageModelKey];
  $('codage-cats').innerHTML = m ? m.categories.map(function(cat, ci) {
    return '<section class="cdg-cat"><div class="card-tete"><h3 class="fen-st">' + escHtml(cat.nom) + ' <small>' + cat.items.length + '</small></h3><div class="ligne-b">'
      + '<button type="button" class="lien" onclick="setCatCodageChecks(' + ci + ',true)">Tout</button><button type="button" class="lien" onclick="setCatCodageChecks(' + ci + ',false)">Aucun</button></div></div>'
      + cat.items.map(function(it, ii) {
        var t = FAISABILITE_TAGS[it.faisabilite] || FAISABILITE_TAGS.OUI;
        return '<label class="case cdg-l"><input type="checkbox" id="codage-chk-' + ci + '-' + ii + '" checked/><span>' + escHtml(it.option) + '<small>' + escHtml(it.prerequis) + '</small></span><span class="tag' + (t[0] ? ' tag-' + t[0] : '') + '">' + t[1] + '</span></label>';
      }).join('') + '</section>';
  }).join('') : '<p class="vide">Choisissez d\'abord un modèle de catalogue.</p>';
}

function setAllCodageChecks(val) {
  document.querySelectorAll('#codage-cats input[type=checkbox]').forEach(function(cb) { cb.checked = val; });
}
function setCatCodageChecks(ci, val) {
  document.querySelectorAll('#codage-cats input[id^="codage-chk-' + ci + '-"]').forEach(function(cb) { cb.checked = val; });
}

function prefillCodageSend() {
  var m = _codageModelKey && (window.CODAGES_CATALOGUE || {})[_codageModelKey];
  $('codage-to-email').value = (_codageClient && _codageClient.email) || '';
  $('codage-subject').value = 'Vos options de codage — ' + (m ? m.marque + ' ' + m.modele : 'votre véhicule') + ' — AREPROG';
  $('codage-message').value = mailSalutation(_codageClient) + '\n\n'
    + 'Voici la liste des options personnalisables par codage sur votre véhicule, avec leur faisabilité et les prérequis éventuels. '
    + 'Cochez celles qui vous intéressent sur le document et faites-le nous savoir pour un devis.\n\n' + signature();
  etatBloc('codage-send-status', '', '');
}

// Un bouton pendant un traitement : texte d'attente, puis son texte d'origine
function occuper(btn, txt) {
  var span = btn.querySelector('span') || btn;
  if (!btn.dataset.texte) btn.dataset.texte = span.textContent;
  btn.disabled = !!txt;
  span.textContent = txt || btn.dataset.texte;
}

// Construit le document imprimable (capturé par html2canvas) à partir des
// lignes cochées uniquement.
function buildCodagePreviewHtml() {
  var m = window.CODAGES_CATALOGUE[_codageModelKey];
  var selectedCats = [];
  var counts = { OUI: 0, COND: 0, RETROFIT: 0, ENTRETIEN: 0 };
  m.categories.forEach(function(cat, ci) {
    var items = [];
    cat.items.forEach(function(it, ii) {
      var cb = $('codage-chk-' + ci + '-' + ii);
      if (cb && cb.checked) { items.push(it); counts[it.faisabilite]++; }
    });
    if (items.length) selectedCats.push({ nom: cat.nom, items: items });
  });
  var total = counts.OUI + counts.COND + counts.RETROFIT + counts.ENTRETIEN;

  var row = function(label, val) { return val ? '<tr><td style="padding:3px 0;color:#6b7280;font-size:12px">' + label + '</td><td style="padding:3px 0;font-size:12px;font-weight:600;color:#111">' + escHtml(val) + '</td></tr>' : ''; };

  var legend = [
    ['OUI', 'Codage simple, réalisable sans équipement optionnel requis.'],
    ['COND', 'Réalisable uniquement si le véhicule possède l’équipement précisé dans « Prérequis précis ».'],
    ['RETROFIT', 'Nécessite l’installation préalable d’une pièce physique. Le codage active la pièce une fois montée.'],
    ['ENTRETIEN', 'Procédure d’atelier/diagnostic liée à une intervention mécanique, pas une option de personnalisation.'],
  ].map(function(l) {
    var col = FAISABILITE_COLORS[l[0]];
    return '<tr><td style="padding:4px 8px;font-size:11px;font-weight:700;background:' + col.bg + ';color:' + col.fg + ';border-radius:4px;white-space:nowrap;vertical-align:top">' + FAISABILITE_LABELS[l[0]] + '</td><td style="padding:4px 0 4px 10px;font-size:11.5px;color:#374151">' + l[1] + '</td></tr>';
  }).join('');

  var catsHtml = selectedCats.map(function(cat) {
    var rows = cat.items.map(function(it) {
      var col = FAISABILITE_COLORS[it.faisabilite];
      return '<tr>'
        + '<td style="padding:6px 8px;font-size:11.5px;color:#111;border-bottom:1px solid #eef0f2">' + escHtml(it.option) + '</td>'
        + '<td style="padding:6px 8px;font-size:10.5px;font-weight:700;color:' + col.fg + ';background:' + col.bg + ';white-space:nowrap;border-bottom:1px solid #eef0f2">' + FAISABILITE_LABELS[it.faisabilite] + '</td>'
        + '<td style="padding:6px 8px;font-size:11px;color:#4b5563;border-bottom:1px solid #eef0f2">' + escHtml(it.prerequis) + '</td>'
        + '</tr>';
    }).join('');
    return '<div style="margin:16px 0 8px;font-size:14px;font-weight:700;color:#111">' + escHtml(cat.nom) + ' (' + cat.items.length + ')</div>'
      + '<table style="width:100%;border-collapse:collapse"><thead><tr>'
        + '<th style="text-align:left;padding:5px 8px;font-size:10.5px;color:#6b7280;border-bottom:1px solid #d1d5db">Option</th>'
        + '<th style="text-align:left;padding:5px 8px;font-size:10.5px;color:#6b7280;border-bottom:1px solid #d1d5db">Faisabilité</th>'
        + '<th style="text-align:left;padding:5px 8px;font-size:10.5px;color:#6b7280;border-bottom:1px solid #d1d5db">Prérequis précis</th>'
      + '</tr></thead><tbody>' + rows + '</tbody></table>';
  }).join('');

  var html = '<div style="font-family:Arial,Helvetica,sans-serif;color:#111;padding:0">'
    + '<h1 style="font-size:22px;margin:0 0 4px">' + escHtml(m.marque + ' ' + m.modele) + ' — Liste des codages et faisabilité</h1>'
    + '<div style="font-size:12.5px;color:#6b7280;margin-bottom:14px">' + escHtml(m.sousTitre) + '</div>'
    + '<table style="margin-bottom:16px">' + row('Date', fmtDate(today())) + row('Client', (_codageClient && _codageClient.nom) || '') + row('Immatriculation', $('codage-immat').value) + row('Finition / année', $('codage-finition').value) + '</table>'
    + '<div style="font-size:13px;font-weight:700;margin-bottom:6px">Comment lire ce document</div>'
    + '<p style="font-size:11.5px;color:#374151;line-height:1.6;margin:0 0 10px">Chaque option est classée selon sa faisabilité sur votre véhicule. Les codages se font par la prise OBD avec un outil officiel (VCDS, OBDeleven ou VCP), après sauvegarde complète des calculateurs concernés. Aucune pièce n’est modifiée sauf mention « Retrofit ».</p>'
    + '<table style="width:100%;border-collapse:collapse;margin-bottom:12px">' + legend + '</table>'
    + '<div style="background:#f9fafb;border:1px solid #eef0f2;border-radius:8px;padding:10px 14px;font-size:12px;color:#374151;margin-bottom:6px">'
      + '<b>Récapitulatif :</b> ' + total + ' option(s) sélectionnée(s) — ' + counts.OUI + ' réalisable(s) directement, ' + counts.COND + ' sous condition d’équipement, ' + counts.RETROFIT + ' avec pièce à ajouter, ' + counts.ENTRETIEN + ' procédure(s) d’entretien.'
    + '</div>'
    + catsHtml
    + '<div style="margin-top:22px;padding-top:14px;border-top:1px solid #eef0f2;font-size:10.5px;color:#6b7280;line-height:1.7">'
      + '• La faisabilité définitive est confirmée après lecture des calculateurs du véhicule (équipements, versions logicielles).<br/>'
      + '• Certains codages liés à l’éclairage doivent respecter la réglementation du pays d’immatriculation ; le client en assume la responsabilité.<br/>'
      + '• Une sauvegarde complète des valeurs d’origine est effectuée avant toute intervention ; chaque codage reste réversible.<br/>'
      + '• ' + escHtml(m.source)
    + '</div>'
    + '<div style="margin-top:28px;font-size:11.5px;color:#374151">Signature client : ______________________________ &nbsp;&nbsp; Date : ______________</div>'
  + '</div>';

  $('codage-preview').innerHTML = html;
  return { total: total };
}

// La liste de codages peut faire plusieurs dizaines de lignes (donc
// plusieurs pages A4), bien plus long que les devis/factures habituels —
// on réessaie donc à une résolution/qualité JPEG décroissante jusqu'à
// repasser sous la limite du serveur (send-email.js : 4 Mo en base64 par
// pièce jointe), plutôt que d'imposer d'office une qualité basse à tout
// le monde (le rendu par défaut de generatePdfBase64 reste inchangé pour
// les devis/factures).
var CODAGE_PDF_ATTEMPTS = [
  { scale: 2,    quality: 0.92 },
  { scale: 1.5,  quality: 0.82 },
  { scale: 1.15, quality: 0.65 },
  { scale: 0.85, quality: 0.5 },
];
var CODAGE_MAX_PDF_B64 = 4 * 1024 * 1024;

async function generateCodagePdfBase64() {
  var last;
  for (var i = 0; i < CODAGE_PDF_ATTEMPTS.length; i++) {
    last = await generatePdfBase64('codage-preview', CODAGE_PDF_ATTEMPTS[i]);
    if (last.length <= CODAGE_MAX_PDF_B64) return last;
  }
  throw new Error('Le PDF généré est trop volumineux pour être envoyé par email même en qualité réduite (~' + Math.round(last.length / 1024 / 1024 * 0.75) + ' Mo). Décoche des lignes ou des catégories entières, puis réessaie.');
}

async function previewCodagePdf(btn) {
  if (!_codageModelKey) { champManquant('Choisissez d\'abord un modèle de catalogue', 'codage-model-select'); return; }
  if (!buildCodagePreviewHtml().total) { toast('Cochez au moins une option', 'attention'); return; }
  occuper(btn, 'Préparation…');
  try { ouvrirPdfBase64(await generateCodagePdfBase64()); }
  catch (e) { toast('L\'aperçu n\'a pas pu être créé', 'erreur', { detail: e.message }); }
  occuper(btn, '');
}

function buildCodageEmailHtml(tpl, message) {
  var color = /^#[0-9a-fA-F]{6}$/.test(tpl.color) ? tpl.color : '#2196F3';
  return '<div style="background:#f4f5f7;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">'
    + '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb">'
      + '<div style="background:' + color + ';padding:22px 28px">'
        + '<div style="color:#fff;font-size:20px;font-weight:700;letter-spacing:.3px">' + escHtml(tpl.nom || 'AREPROG') + '</div>'
        + (tpl.activite ? '<div style="color:rgba(255,255,255,.85);font-size:12px;margin-top:2px">' + escHtml(tpl.activite) + '</div>' : '')
      + '</div>'
      + '<div style="padding:26px 28px">'
        + '<p style="margin:0 0 18px;font-size:14px;color:#111;line-height:1.6">' + escHtml(message).replace(/\n/g, '<br>') + '</p>'
        + '<p style="margin:0;font-size:13px;color:#374151">📎 Vous trouverez la liste complète en pièce jointe, au format PDF.</p>'
      + '</div>'
      + '<div style="background:#f9fafb;border-top:1px solid #eef0f2;padding:16px 28px;font-size:11px;color:#9ca3af;line-height:1.7">'
        + escHtml(tpl.footer || '').replace(/\n/g, '<br>')
      + '</div>'
    + '</div>'
  + '</div>';
}

async function confirmSendCodageEmail() {
  var to = $('codage-to-email').value.trim(), sujet = $('codage-subject').value.trim(), btn = $('codage-send-btn');
  if (!_codageModelKey) { champManquant('Choisissez d\'abord un modèle de catalogue', 'codage-model-select'); return; }
  if (!/.+@.+\..+/.test(to)) { champManquant('Indiquez l\'e-mail du client', 'codage-to-email'); return; }
  if (!sujet) { champManquant('Indiquez l\'objet de l\'e-mail', 'codage-subject'); return; }
  if (!buildCodagePreviewHtml().total) { toast('Cochez au moins une option', 'attention'); return; }
  etatBloc('codage-send-status', '', '');
  occuper(btn, 'Création du PDF…');
  try {
    var m = window.CODAGES_CATALOGUE[_codageModelKey], pdf = await generateCodagePdfBase64();
    occuper(btn, 'Envoi…');
    await envoyerEmail(to, sujet, buildCodageEmailHtml(loadTemplate(), $('codage-message').value), NOTIF_EMAIL,
      [{ filename: 'Options-codage-' + m.marque + '-' + m.modele.replace(/[^a-zA-Z0-9]+/g, '-') + '.pdf', content: pdf }]);
    etatBloc('codage-send-status', 'ok', 'Liste envoyée à ' + to);
    toast('Liste de codages envoyée', 'ok', { detail: 'À ' + to });
  } catch (e) {
    console.warn('Envoi codage :', e);
    etatBloc('codage-send-status', 'ko', messageErreur(e, 'L\'e-mail n\'est pas parti. Réessayez.'));
  }
  occuper(btn, '');
}

// ══════════════════════════════════════════════════════════════
//  MAIL — envoi email libre à un client (documents/photos/vidéos
//  liés + modèles prédéfinis), via la fonction générique envoyerEmail.
// ══════════════════════════════════════════════════════════════
var _mailClient = null;

// ── E-mail libre à un client ──
function vehLabelShort(v) { return v ? [v.vm, v.vmo, v.van ? '(' + v.van + ')' : ''].filter(Boolean).join(' ') : ''; }
function mailSalutation(cl) {
  var prenom = cl && cl.type !== 'pro' ? (cl.nom || '').trim().split(/\s+/)[0] : '';
  return 'Bonjour' + (prenom ? ' ' + prenom : '') + ',';
}
// Modèles de message : objet + corps à partir du client, du véhicule et du
// modèle de document. Tout reste modifiable avant l'envoi.
var MAIL_TEMPLATES = [
  {
    id: 'documents', label: 'Envoi de documents ou photos',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Documents' + (veh ? ' — ' + vehLabelShort(veh) : ''); },
    message: function(cl, veh) { return 'Vous trouverez ci-joint les documents' + (veh ? ' concernant votre ' + vehLabelShort(veh) : '') + '.\n\nN\'hésitez pas à revenir vers nous pour toute question.'; }
  },
  {
    id: 'diagnostic', label: 'Photos ou vidéos du diagnostic',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Diagnostic' + (veh ? ' — ' + vehLabelShort(veh) : ''); },
    message: function(cl, veh) { return 'Suite à notre intervention sur votre ' + (vehLabelShort(veh) || 'véhicule') + ', vous trouverez ci-joint les photos et vidéos de l\'anomalie constatée.\n\nN\'hésitez pas à nous contacter pour toute question ou pour convenir d\'un rendez-vous.'; }
  },
  {
    id: 'relance', label: 'Relance devis',
    subject: function(cl, veh, tpl) { var d = mailLatestDevis(cl); return (tpl.nom || 'AREPROG') + ' — Suivi de votre devis' + (d && d.num ? ' ' + d.num : ''); },
    message: function(cl, veh) {
      var d = mailLatestDevis(cl);
      var ref = d ? ' ' + (d.num || '') + (d.ttc ? ', d\'un montant de ' + fmt(d.ttc) : '') + (d.ech ? ' (valable jusqu\'au ' + fmtDate(d.ech) + ')' : '') : '';
      return 'Nous revenons vers vous concernant le devis' + ref + ' que nous vous avons transmis' + (veh ? ' pour votre ' + vehLabelShort(veh) : '') + '.\n\nN\'hésitez pas à nous contacter si vous avez des questions, ou pour convenir ensemble d\'un créneau à l\'atelier.';
    }
  },
  {
    id: 'rappel-rdv', label: 'Rappel de rendez-vous',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Rappel de votre rendez-vous'; },
    message: function(cl, veh) {
      var r = rdvsDuClient(cl).filter(function(x) { return x.date >= today(); }).pop();
      return 'Nous vous confirmons votre rendez-vous à l\'atelier' + (r ? ' le ' + new Date(r.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + (r.heure ? ' à ' + r.heure : '') : '')
        + (veh ? ' pour votre ' + vehLabelShort(veh) : '') + '.\n\nMerci de nous prévenir au plus vite en cas d\'empêchement.';
    }
  },
  {
    id: 'merci', label: 'Merci pour votre visite',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Merci pour votre visite'; },
    message: function(cl, veh) { return 'Merci pour votre confiance suite à l\'intervention réalisée sur votre ' + (vehLabelShort(veh) || 'véhicule') + '.\n\nN\'hésitez pas à revenir vers nous pour toute question, nous restons à votre disposition.'; }
  },
  {
    id: 'suivi-repro', label: 'Suivi après reprogrammation',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Suivi de votre reprogrammation'; },
    message: function(cl, veh) { return 'Nous espérons que votre ' + (vehLabelShort(veh) || 'véhicule') + ' vous donne pleinement satisfaction depuis la reprogrammation réalisée à l\'atelier.\n\nN\'hésitez pas à nous faire un retour ou à nous contacter en cas de besoin.'; }
  }
];

function initMailTab() {
  if ($('mail-template-select').options.length) return;
  $('mail-template-select').innerHTML = '<option value="">Message personnalisé</option>' + MAIL_TEMPLATES.map(function(t) { return '<option value="' + t.id + '">' + escHtml(t.label) + '</option>'; }).join('');
}

// ── Onglet « Envoyés » : historique des emails (Resend → Firestore, fonction emails-envoyes) ──
// Couvre tout ce qui part via Resend : envois depuis la gestion, rappels RDV
// automatiques, notifications de demandes. L'archive Firestore garde les
// emails au-delà de la durée de conservation de Resend.
var _sentMails = null;
// ── E-mails envoyés ──
var SENT_MAIL_STATUS = {
  sent: ['Envoyé', ''], delivered: ['Reçu', 'ok'], opened: ['Ouvert', 'info'], clicked: ['Lien ouvert', 'info'], bounced: ['Adresse refusée', 'ko'], complained: ['Signalé indésirable', 'ko'],
  failed: ['Échec', 'ko'], delivery_delayed: ['Retardé', 'att'], queued: ['En attente', 'att'], scheduled: ['Programmé', ''], canceled: ['Annulé', 'off']
};

function etatMail(m) {
  var st = SENT_MAIL_STATUS[m.lastEvent] || [m.lastEvent || 'Envoyé', ''];
  return '<span class="st' + (st[1] ? ' st-' + st[1] : '') + '">' + escHtml(st[0]) + '</span>';
}

// Historique, chargé une fois puis après chaque envoi. Rend une promesse.
var _sentMailsPromesse = null;

function fmtSentMailDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function loadSentMails(force) {
  if (_sentMailsPromesse) return _sentMailsPromesse;
  if (_sentMails && !force) { renderSentMails(); return Promise.resolve(_sentMails); }
  $('sent-mails-refresh').disabled = true;
  $('sent-mails-status').style.display = '';
  $('sent-mails-status').textContent = 'Chargement de l\'historique…';
  _sentMailsPromesse = authedFetch('/.netlify/functions/emails-envoyes').then(function(res) {
    return res.json().catch(function() { return {}; }).then(function(j) {
      if (!res.ok) throw new Error(j.error || 'Erreur ' + res.status);
      _sentMails = j.emails || [];
      $('sent-mails-status').textContent = j.syncError || '';
      $('sent-mails-status').style.display = j.syncError ? '' : 'none';
      renderSentMails();
      return _sentMails;
    });
  }).catch(function(e) {
    $('sent-mails-status').textContent = 'L\'historique n\'a pas pu être chargé : ' + messageErreur(e);
    return null;
  }).then(function(l) {
    _sentMailsPromesse = null;
    $('sent-mails-refresh').disabled = false;
    return l;
  });
  return _sentMailsPromesse;
}

function renderSentMails() {
  if (!_sentMails) { $('sent-mails-list').innerHTML = ''; return; }
  var ok = chercheur($('sent-mails-search').value), l = _sentMails.filter(function(m) { return ok(m.subject, [].concat(m.to || []).join(' ')); });
  $('sent-mails-list').innerHTML = l.length ? l.slice(0, 300).map(function(m) {
    return '<button type="button" class="mail-l" onclick="openSentMail(\'' + escHtml(m.id) + '\')"><span class="res-c"><span class="res-t">' + escHtml(m.subject || '(sans objet)') + '</span><span class="res-s">À ' + escHtml([].concat(m.to || []).join(', ')) + ((m.attachments || []).length ? ' · ' + pluriel(m.attachments.length, 'pièce jointe', 'pièces jointes') : '') + '</span></span>'
      + '<span class="mail-d"><span class="etat">' + escHtml(fmtSentMailDate(m.createdAt)) + '</span>' + etatMail(m) + '</span></button>';
  }).join('') : vide('mail', _sentMails.length ? 'Aucun e-mail trouvé' : 'Aucun e-mail envoyé', '');
}

function openSentMail(id) {
  var m = (_sentMails || []).find(function(x) { return x.id === id; }) || { id: id }, frame = $('sent-mail-frame');
  var peindre = function(e) {
    $('sent-mail-subject').textContent = e.subject || 'E-mail';
    $('sent-mail-meta').innerHTML = infosDl([['À', [].concat(e.to || []).join(', ')], ['Le', fmtSentMailDate(e.createdAt)], ['État', e.lastEvent ? etatMail(e) : '', true], ['Pièces jointes', (e.attachments || []).join(', ')]]);
  };
  var dire = function(t) { frame.srcdoc = '<p style="font-family:sans-serif;color:#5b6470">' + escHtml(t) + '</p>'; };
  peindre(m);
  dire('Chargement…');
  $('sent-mail-modal').classList.add('open');
  authedFetch('/.netlify/functions/emails-envoyes?id=' + encodeURIComponent(id)).then(function(res) {
    return res.json().catch(function() { return {}; }).then(function(j) {
      if (!res.ok) throw new Error(j.error || 'Erreur ' + res.status);
      var e = j.email || {};
      peindre(Object.assign({}, m, e));
      if (e.html) frame.srcdoc = e.html;
      else if (e.text) frame.srcdoc = '<pre style="white-space:pre-wrap;font-family:sans-serif">' + escHtml(e.text) + '</pre>';
      else dire('Le contenu de cet e-mail n\'est plus conservé.');
    });
  }).catch(function(err) { dire('Chargement impossible : ' + messageErreur(err)); });
}

// ── Onglet « Mails auto » : mails automatiques (catalogue, interrupteurs, journal en direct) ──
// Données servies par emails-envoyes (?auto=1, POST mailsAuto) depuis le
// catalogue de netlify/function/_lib/mails-auto.js et la collection Firestore
// `mailsAuto` (journal écrit par chaque fonction à chaque envoi, échec ou
// blocage). Rafraîchi toutes les MA_POLL_MS tant que l'onglet est affiché,
// en ne demandant que les lignes plus récentes que la dernière reçue.
var _ma = null;            // { types, off, journal }
var _maLoading = false;
var _maTimer = null;
var _maFiltre = '';
var _maNouveaux = {};      // id de ligne → arrivée pendant le direct (surlignée)
var MA_POLL_MS = 15000;
// ── E-mails automatiques ──
var MA_STATUT = { envoye: ['Envoyé', 'ok'], echec: ['Échec', 'ko'], desactive: ['Bloqué', 'off'] };

function maFetch(after) {
  return authedFetch('/.netlify/functions/emails-envoyes?auto=1' + (after ? '&after=' + encodeURIComponent(after) : ''))
    .then(function(res) {
      return res.json().catch(function(){ return {}; }).then(function(j) {
        if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
        return j;
      });
    });
}

function loadMailsAuto(force) {
  if (_maLoading) return;
  if (_ma && !force) { renderMailsAuto(); maDemarrerDirect(); return; }
  _maLoading = true;
  var st = $('ma-status');
  st.hidden = !!_ma;
  st.textContent = 'Chargement…';
  $('ma-refresh').disabled = true;
  maFetch('').then(function(j) {
    _ma = { types: j.types || [], off: j.off || {}, journal: j.journal || [] };
    _maNouveaux = {};
    st.hidden = true;
    remplirMaTypes();
    renderMailsAuto();
    maDemarrerDirect();
  }).catch(function(e) {
    st.hidden = false;
    st.textContent = 'Chargement impossible : ' + messageErreur(e);
  }).then(function() { _maLoading = false; $('ma-refresh').disabled = false; });
}

function maDemarrerDirect() {
  maArreterDirect();
  _maTimer = setInterval(maTick, MA_POLL_MS);
  $('ma-live').classList.add('on');
}

function maArreterDirect() {
  if (_maTimer) clearInterval(_maTimer);
  _maTimer = null;
  if ($('ma-live')) $('ma-live').classList.remove('on');
}

function maTick() {
  if (!$('t-mailsauto').classList.contains('on')) { maArreterDirect(); return; }
  if (document.hidden || _maLoading || !_ma) return;
  var dernier = _ma.journal.length ? _ma.journal[0].at : '';
  maFetch(dernier).then(function(j) {
    _ma.types = j.types || _ma.types;
    _ma.off = j.off || {};
    var connus = {};
    _ma.journal.forEach(function(e){ connus[e.id] = 1; });
    var neufs = (j.journal || []).filter(function(e){ return !connus[e.id]; });
    neufs.forEach(function(e){ _maNouveaux[e.id] = 1; });
    _ma.journal = neufs.concat(_ma.journal);
    renderMailsAuto();
  }).catch(function(e) { console.warn('Mails auto (direct) :', e.message); });
}

function maType(id) {
  return ((_ma && _ma.types) || []).find(function(t){ return t.id === id; }) || { id: id, titre: id, groupe: '' };
}

function remplirMaTypes() {
  var sel = $('ma-type-filtre'), v = sel.value;
  sel.innerHTML = '<option value="">Tous les e-mails</option>' + _ma.types.map(function(t) {
    return '<option value="' + escHtml(t.id) + '">' + escHtml(t.groupe + ' — ' + t.titre) + '</option>';
  }).join('');
  sel.value = v;
}

function renderMailsAuto() {
  if (!_ma) return;
  var now = Date.now(), J = 86400000, stats = {}, j24 = 0, j30 = 0, ech7 = 0;
  _ma.journal.forEach(function(e) {
    var s = stats[e.type] = stats[e.type] || { n30: 0, echecs: 0, bloques: 0, dernier: null }, age = now - new Date(e.at).getTime();
    if (e.statut === 'envoye') {
      if (age <= J) j24++;
      if (age <= 30 * J) { s.n30++; j30++; }
      s.dernier = s.dernier || e;
    } else if (e.statut === 'echec') {
      if (age <= 30 * J) s.echecs++;
      if (age <= 7 * J) ech7++;
    } else if (age <= 30 * J) s.bloques++;
  });
  var off = _ma.types.filter(function(t) { return _ma.off[t.id]; }).length;
  $('ma-kpis').innerHTML = kpi('Envoyés, 24 h', j24) + kpi('Envoyés, 30 jours', j30) + kpi('Échecs, 7 jours', ech7, '', ech7 ? 'is-ko' : '') + kpi('Désactivés', off + ' sur ' + _ma.types.length, '', off ? 'is-warn' : '');
  document.querySelectorAll('[data-badge="mailsauto"]').forEach(function(b) { b.textContent = ech7; b.hidden = !ech7; });
  var groupes = _ma.types.map(function(t) { return t.groupe; }).filter(function(g, i, l) { return l.indexOf(g) === i; });
  $('ma-types').innerHTML = groupes.map(function(g) {
    return '<h2 class="titre-2">' + escHtml(g) + '</h2><div class="card card-l">' + _ma.types.filter(function(t) { return t.groupe === g; }).map(function(t) {
      var actif = !_ma.off[t.id], s = stats[t.id] || { n30: 0 };
      return '<div class="ma-t' + (actif ? '' : ' off') + '"><div class="res-c"><div class="ma-titre">' + escHtml(t.titre) + ' <span class="tag' + (t.dest === 'client' ? ' tag-info' : '') + '">' + (t.dest === 'client' ? 'Au client' : 'À vous') + '</span>'
        + (t.essentiel ? ' <span class="tag" title="Le désactiver bloque une étape du parcours client">Essentiel</span>' : '') + '</div>'
        + '<div class="ma-quand">' + escHtml(t.quand) + '</div>'
        + '<div class="ma-bas">' + (s.n30 ? pluriel(s.n30, 'envoi') + ' en 30 jours' : 'Aucun envoi en 30 jours') + (s.echecs ? ' · <span class="ko">' + pluriel(s.echecs, 'échec') + '</span>' : '') + (s.bloques ? ' · ' + pluriel(s.bloques, 'bloqué') : '')
        + (s.dernier && s.dernier.resendId ? ' · <button type="button" class="lien" onclick="openSentMail(\'' + escHtml(s.dernier.resendId) + '\')">Voir le dernier</button>' : '')
        + (stats[t.id] ? ' · <button type="button" class="lien" onclick="voirJournalType(\'' + escHtml(t.id) + '\')">Historique</button>' : '') + '</div></div>'
        + '<label class="ma-switch"><input type="checkbox"' + (actif ? ' checked' : '') + ' aria-label="' + escHtml(t.titre) + '" onchange="basculerMailAuto(\'' + escHtml(t.id) + '\',this)"/><span></span></label></div>';
    }).join('') + '</div>';
  }).join('');
  renderMaJournal();
}

async function basculerMailAuto(id, el) {
  var t = maType(id), actif = el.checked;
  if (!actif && t.essentiel && !await confirmer('Désactiver « ' + t.titre + ' » ?', { texte: 'Cet e-mail est essentiel au parcours de vos clients.\n' + t.quand, ok: 'Désactiver', danger: true })) { el.checked = true; return; }
  el.disabled = true;
  try {
    var res = await authedFetch('/.netlify/functions/emails-envoyes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'mailsAuto', type: id, actif: actif }) });
    var j = await res.json().catch(function() { return {}; });
    if (!res.ok) throw new Error(j.error || 'Erreur ' + res.status);
    _ma.off = j.off || {};
    renderMailsAuto();
    toast(actif ? 'E-mail réactivé' : 'E-mail désactivé', 'ok', { detail: t.titre });
  } catch (e) {
    el.checked = !actif;
    el.disabled = false;
    toast('Le réglage n\'a pas été enregistré', 'erreur', { detail: messageErreur(e) });
  }
}

function setMaFiltre(btn) {
  _maFiltre = btn.dataset.maStatut || '';
  document.querySelectorAll('[data-ma-statut]').forEach(function(b){ b.classList.toggle('active', b === btn); });
  renderMaJournal();
}

function voirJournalType(id) {
  $('ma-type-filtre').value = id;
  renderMaJournal();
  $('ma-journal').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderMaJournal() {
  if (!_ma) return;
  var type = $('ma-type-filtre').value, ok = chercheur($('ma-search').value);
  var base = _ma.journal.filter(function(e) { return (!type || e.type === type) && ok(e.subject, [].concat(e.to || []).join(' '), e.ref, maType(e.type).titre); });
  ['', 'envoye', 'echec', 'desactive'].forEach(function(s) { $('ma-c-' + s).textContent = s ? base.filter(function(e) { return e.statut === s; }).length : base.length; });
  var l = base.filter(function(e) { return !_maFiltre || e.statut === _maFiltre; }).slice(0, 300);
  $('ma-journal').innerHTML = l.length ? l.map(function(e) {
    var st = MA_STATUT[e.statut] || [e.statut || '—', ''], t = maType(e.type);
    return '<button type="button" class="mail-l' + (_maNouveaux[e.id] ? ' neuf' : '') + '"' + (e.resendId ? ' onclick="openSentMail(\'' + escHtml(e.resendId) + '\')"' : ' disabled') + '><span class="res-c"><span class="res-t">' + escHtml(e.subject || '(sans objet)') + '</span>'
      + '<span class="res-s">' + escHtml([t.titre, e.ref, 'à ' + [].concat(e.to || []).join(', ')].filter(Boolean).join(' · ')) + '</span>' + (e.erreur ? '<span class="res-s ko">' + escHtml(e.erreur) + '</span>' : '') + '</span>'
      + '<span class="mail-d"><span class="etat">' + escHtml(fmtSentMailDate(e.at)) + '</span><span class="st' + (st[1] ? ' st-' + st[1] : '') + '">' + escHtml(st[0]) + '</span></span></button>';
  }).join('') : vide('mail', _ma.journal.length ? 'Aucun envoi trouvé' : 'Aucun e-mail automatique', 'Le journal couvre les 60 derniers jours.');
}

function renderMailClientResults() { proposerClients('mail-client-results', $('mail-client-search').value, 'pickMailClient'); }

function pickMailClient(id) {
  var cl = lecture('clients').find(function(c) { return c.id === id; });
  if (!cl) return;
  _mailClient = cl;
  $('mail-client-results').style.display = 'none';
  $('mail-client-search').value = '';
  $('mail-client-row').style.display = 'none';
  $('mail-client-picked').style.display = '';
  $('mail-client-picked-name').textContent = [cl.nom, cl.email].filter(Boolean).join(' · ');
  $('mail-last-info').textContent = cl.lastEmailAt ? 'Dernier e-mail ' + ilYA(cl.lastEmailAt) + (cl.lastEmailTo ? ', à ' + cl.lastEmailTo : '') : '';
  $('mail-last-info').style.display = cl.lastEmailAt ? '' : 'none';
  ['mail-files-card', 'mail-msg-card', 'mail-envoyer-row'].forEach(function(x) { $(x).style.display = ''; });
  var vehs = vehsDe(cl);
  $('mail-veh-select').innerHTML = '<option value="">Aucun en particulier</option>' + vehs.map(function(v, i) { return '<option value="' + i + '">' + escHtml(vehLabelShort(v) || 'Véhicule ' + (i + 1)) + '</option>'; }).join('');
  $('mail-veh-row').style.display = vehs.length > 1 ? '' : 'none';
  renderMailFiles();
  $('mail-to-email').value = cl.email || '';
  ['mail-template-select', 'mail-subject'].forEach(function(x) { $(x).value = ''; });
  $('mail-message').value = mailSalutation(cl) + '\n\n\n\n' + signature();
  etatBloc('mail-send-status', '', '');
}

function resetMailClient() {
  _mailClient = null;
  ['mail-client-picked', 'mail-files-card', 'mail-msg-card', 'mail-envoyer-row'].forEach(function(x) { $(x).style.display = 'none'; });
  $('mail-client-row').style.display = '';
  etatBloc('mail-send-status', '', '');
  $('mail-client-search').value = '';
  $('mail-client-search').focus();
}

function mailSelectedVeh() {
  var vehs = vehsDe(_mailClient), i = $('mail-veh-select').value;
  return vehs.length === 1 ? vehs[0] : i === '' ? null : vehs[Number(i)] || null;
}

function applyMailTemplate() {
  var t = MAIL_TEMPLATES.find(function(m) { return m.id === $('mail-template-select').value; });
  if (!t || !_mailClient) return;
  var veh = mailSelectedVeh();
  $('mail-subject').value = t.subject(_mailClient, veh, loadTemplate());
  $('mail-message').value = mailSalutation(_mailClient) + '\n\n' + t.message(_mailClient, veh) + '\n\n' + signature();
}

// Devis non annulé le plus récent du client, cité par le modèle « Relance devis »
function mailLatestDevis(cl) { return docsDuClient(cl).find(function(d) { return d.type === 'devis' && d.statut !== 'annulé'; }) || null; }

// Fichiers du client à joindre (une case chacun), devis et factures à envoyer
// depuis leur aperçu, rendez-vous à insérer dans le message.
function renderMailFiles() {
  var cl = _mailClient, bloc = function(t, l) { return l.length ? '<h3 class="fen-st">' + t + '</h3><div class="pile-s">' + l.join('') + '</div>' : ''; };
  var fichier = function(f, ic, type) {
    return '<label class="veh-doc"><input type="checkbox" class="mail-file-cb" data-chemin="' + escHtml(f.path) + '" data-name="' + escHtml(f.name || 'fichier') + '"/>' + icone(ic) + '<span class="res-t">' + escHtml(f.name || 'Fichier') + '</span>' + (type ? '<span class="etat">' + escHtml(type) + '</span>' : '') + '</label>';
  };
  var h = bloc('Documents du client', (cl.documents || []).map(function(d) { return fichier(d, 'file', CLIENT_DOC_TYPES[d.type] || 'Autre'); }));
  vehsDe(cl).forEach(function(v, i) {
    var photos = v.photos || [];
    if (!photos.length && !(v.videos || []).length) return;
    h += '<h3 class="fen-st">' + escHtml(vehLabelShort(v) || 'Véhicule ' + (i + 1)) + '</h3>'
      + (photos.length ? '<div class="veh-media">' + photos.map(function(p) {
        return '<label class="veh-thumb"' + attrFichier(p) + '><input type="checkbox" class="mail-file-cb" aria-label="' + escHtml(p.name || 'Photo') + '" data-chemin="' + escHtml(p.path) + '" data-name="' + escHtml(p.name || 'photo.jpg') + '"/></label>';
      }).join('') + '</div>' : '') + (v.videos || []).map(function(x) { return fichier(x, 'photo'); }).join('');
  });
  h += bloc('Devis et factures', docsDuClient(cl).slice(0, 12).map(function(d) {
    return '<div class="veh-doc"><span class="res-t">' + escHtml(d.num || '') + ' · ' + fmtDate(d.date) + ' · ' + fmt(d.ttc || 0) + '</span><button type="button" class="lien" onclick="envoyerDocument(' + d.id + ')">Envoyer</button></div>';
  }));
  h += bloc('Rendez-vous', rdvsDuClient(cl).slice(0, 5).map(function(r) {
    return '<div class="veh-doc"><span class="res-t">' + fmtDate(r.date) + (r.heure ? ' à ' + escHtml(r.heure) : '') + ' · ' + escHtml(r.title || 'Rendez-vous') + '</span><button type="button" class="lien" onclick="insertMailRdvLine(\'' + escHtml(r.id) + '\')">Insérer</button></div>';
  }));
  $('mail-files-list').innerHTML = h;
  $('mail-files-empty').style.display = h ? 'none' : '';
}

// Date et heure d'un rendez-vous, à l'endroit du curseur
function insertMailRdvLine(id) {
  var r = rdvParId(id), ta = $('mail-message');
  if (!r) return;
  ta.setRangeText('📅 ' + new Date(r.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + (r.heure ? ' à ' + r.heure : '') + (r.lieu ? ' — ' + r.lieu : ''), ta.selectionStart, ta.selectionEnd, 'end');
  ta.focus();
}

function setAllMailFileChecks(val) {
  document.querySelectorAll('#mail-files-list .mail-file-cb').forEach(function(cb) { cb.checked = val; });
}

// Nom de pièce jointe compatible avec le filtre du serveur (send-email.js :
// lettres/chiffres/espaces/._- uniquement) — même nettoyage que pour les
// uploads (safeUploadName), en conservant l'extension d'origine du fichier.
function safeAttachName(name) {
  var m = /\.([a-zA-Z0-9]{1,5})$/.exec(name || '');
  var ext = m ? m[1].toLowerCase() : 'bin';
  return safeUploadName(name, ext);
}

function buildMailHtml(cl, tpl, message) {
  var color = /^#[0-9a-fA-F]{6}$/.test(tpl.color) ? tpl.color : '#2196F3';
  return '<div style="background:#f4f5f7;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">'
    + '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb">'
      + '<div style="background:' + color + ';padding:22px 28px">'
        + '<div style="color:#fff;font-size:20px;font-weight:700;letter-spacing:.3px">' + escHtml(tpl.nom || 'AREPROG') + '</div>'
        + (tpl.activite ? '<div style="color:rgba(255,255,255,.85);font-size:12px;margin-top:2px">' + escHtml(tpl.activite) + '</div>' : '')
      + '</div>'
      + '<div style="padding:26px 28px">'
        + '<p style="margin:0;font-size:14px;color:#111;line-height:1.6">' + escHtml(message).replace(/\n/g, '<br>') + '</p>'
      + '</div>'
      + '<div style="background:#f9fafb;border-top:1px solid #eef0f2;padding:16px 28px;font-size:11px;color:#9ca3af;line-height:1.7">'
        + escHtml(tpl.footer || '').replace(/\n/g, '<br>')
      + '</div>'
    + '</div>'
  + '</div>';
}

async function confirmSendMail() {
  var cl = _mailClient, val = function(id) { return $(id).value.trim(); }, to = val('mail-to-email'), sujet = val('mail-subject'), message = val('mail-message'), btn = $('mail-send-btn');
  if (!cl) return;
  if (!/.+@.+\..+/.test(to)) { champManquant('Indiquez l\'e-mail du client', 'mail-to-email'); return; }
  if (!sujet) { champManquant('Indiquez l\'objet de l\'e-mail', 'mail-subject'); return; }
  if (!message) { champManquant('Écrivez votre message', 'mail-message'); return; }
  var coches = Array.from(document.querySelectorAll('#mail-files-list .mail-file-cb:checked')), MO = 1024 * 1024;
  if (coches.length > 8) { toast('8 fichiers au maximum par e-mail', 'attention', { detail: 'Décochez-en ' + (coches.length - 8) + '.' }); return; }
  etatBloc('mail-send-status', '', '');
  try {
    var pj = [], total = 0;
    for (var i = 0; i < coches.length; i++) {
      occuper(btn, 'Fichier ' + (i + 1) + ' sur ' + coches.length + '…');
      var x = { filename: safeAttachName(coches[i].dataset.name), content: await contenuFichier(coches[i]) };
      total += x.content.length;
      if (total > 5 * MO) throw new Error('Les fichiers dépassent la taille d\'un e-mail. Décochez-en quelques-uns.');
      pj.push(x);
    }
    occuper(btn, 'Envoi…');
    await envoyerEmail(to, sujet, buildMailHtml(cl, loadTemplate(), message), NOTIF_EMAIL, pj);
    saveClients(loadClients().map(function(c) { return c.id === cl.id ? (_mailClient = Object.assign(c, { lastEmailAt: new Date().toISOString(), lastEmailTo: to })) : c; }));
    etatBloc('mail-send-status', 'ok', 'E-mail envoyé à ' + to);
    toast('E-mail envoyé', 'ok', { detail: cl.nom + ' · ' + to });
  } catch (e) {
    console.warn('Envoi mail client :', e);
    etatBloc('mail-send-status', 'ko', messageErreur(e, 'L\'e-mail n\'est pas parti. Réessayez.'));
  }
  occuper(btn, '');
}

var _autoSaveTimer = null;
// ── Saisie en cours, gardée sur l'appareil ──────────────────────────────────
// Un document commencé et pas enregistré n'est jamais perdu : il est noté ici,
// puis proposé sur l'accueil (« Reprendre »).
function getFormHash() { return JSON.stringify(lireForm()); }

function lireBrouillons() {
  try {
    return JSON.parse(localStorage.getItem('ar_brouillons') || '[]').filter(function(b) { return Date.now() - b.le < 7 * 86400000; });
  } catch(e) { return []; }
}

// Saisie interrompue juste avant la mise à jour de la gestion : reprise une fois
function reprendreAncienBrouillon() {
  try {
    var d = JSON.parse(localStorage.getItem('ar_form_draft') || 'null');
    localStorage.removeItem('ar_form_draft');
    if (d && d._isDraft && (d.lines || []).some(function(l) { return l.label; }) && Date.now() - d._savedAt < 86400000 && !loadDocs().some(function(x) { return x.num === d.num; }))
      localStorage.setItem('ar_brouillons', JSON.stringify([{ cle: 'ancien-' + d._savedAt, le: d._savedAt, doc: d }].concat(lireBrouillons())));
  } catch(e) {}
}

function garderBrouillon() {
  var b = { cle: _brouillonCle, le: Date.now(), doc: lireForm(), rdv: _rdvActuel };
  localStorage.setItem('ar_brouillons', JSON.stringify([b].concat(lireBrouillons().filter(function(x) { return x.cle !== b.cle; })).slice(0, 5)));
}

function oublierBrouillon(cle) {
  localStorage.setItem('ar_brouillons', JSON.stringify(lireBrouillons().filter(function(x) { return x.cle !== cle; })));
}

function reprendreBrouillon(cle) {
  var b = lireBrouillons().find(function(x) { return x.cle === cle; });
  if (!b) return;
  if (b.doc.id && !loadDocs().some(function(d) { return d.id === b.doc.id; })) delete b.doc.id;
  loadDocData(b.doc, b);
}

function triggerAutoSave() {
  clearTimeout(_autoSaveTimer);
  _autoSaveTimer = setTimeout(function() {
    if (!formModifie()) { oublierBrouillon(_brouillonCle); setAutoSaveStatus(''); return; }
    garderBrouillon();
    setAutoSaveStatus('modifie');
  }, 600);
}

// Un autre document va s'ouvrir dans le formulaire : la saisie en cours est
// mise de côté, à un clic.
function mettreDeCote() {
  clearTimeout(_autoSaveTimer);
  if (!formModifie()) return;
  garderBrouillon();
  var cle = _brouillonCle, d = lireForm();
  toast('Saisie non enregistrée mise de côté', 'info', { detail: [nomDoc(d.type), d.cn || 'sans client'].join(' · '), action: { texte: 'Reprendre', fn: function() { reprendreBrouillon(cle); } } });
}

function setAutoSaveStatus(etat) {
  $('autosave-bar').className = 'autosave-bar' + (etat ? ' ' + etat : '');
  $('autosave-label').textContent = etat === 'modifie' ? 'Modifications non enregistrées' : etat === 'enregistre' ? 'Enregistré' : '';
}

// Demande (« collection:id ») dont le devis ouvert est issu : il lui est rattaché à
// l'enregistrement (lierDevisALaDemande).
var _demandeActuelle = null;
var _complementActuel = null; // « leads:<id> » du dossier dont le devis ouvert est le devis complémentaire

// ── Parc auto (achat et revente) ──
var VEH_ST = { en_stock: { l: 'En stock' }, en_reparation: { l: 'En réparation' }, a_vendre: { l: 'À vendre' }, vendu: { l: 'Vendu' } };

var EXP_CATS = {
  achat:       'Achat',
  reparation:  'Réparation',
  piece:       'Pièce',
  carte_grise: 'Carte grise',
  ct:          'Contrôle technique',
  transport:   'Transport / livraison',
  carburant:   'Carburant',
  esthetique:  'Esthétique / nettoyage',
  assurance:   'Assurance',
  annonce:     'Annonce / publicité',
  autre:       'Autre',
};

var DOC_TYPES = {
  carte_grise:   'Carte grise',
  ct:            'Contrôle technique',
  facture_achat: "Facture d'achat",
  facture_vente: 'Facture de vente',
  cession:       'Certificat de cession',
  autre:         'Autre',
};

var CLIENT_DOC_TYPES = {
  carte_id:    "Pièce d'identité",
  carte_grise: 'Carte grise',
  devis_signe: 'Devis signé',
  facture:     'Facture',
  contrat:     'Contrat',
  autre:       'Autre',
};

var parcFilter    = '';
var vehModalId    = null;   // id du véhicule ouvert (existant ou futur)
var vehIsNew      = true;
var vehDepart     = null;   // champs à l'ouverture (voir reporter)
var vehExpSeq     = 0;

// ── Persistance ──────────────────────────────────────────────
function loadVehicules() { return lireListe('vehicules'); }

function persistVehicule(v) {
  var arr = loadVehicules();
  var i = arr.findIndex(function(x){ return String(x.id) === String(v.id); });
  if (i >= 0) arr[i] = v; else arr.push(v);
  ecrireListe('vehicules', arr);
}

// ── Calculs ──────────────────────────────────────────────────
function vehFrais(v) {
  return (v.expenses || []).reduce(function(s, e){ return s + (parseFloat(e.amount) || 0); }, 0);
}
function vehRevient(v) {
  return (parseFloat(v.purchase_price) || 0) + vehFrais(v);
}
function vehMarge(v) {
  if (v.sale_price === null || v.sale_price === undefined || v.sale_price === '') return null;
  return (parseFloat(v.sale_price) || 0) - vehRevient(v);
}
function vehLabel(v) {
  return [v.brand, v.model].map(function(s){ return (s||'').trim(); }).filter(Boolean).join(' ') || 'Véhicule';
}
function vehCover(v) {
  var ph = v.photos || [];
  return ph.find(function(p){ return p.cover; }) || ph[0] || null;
}

// ── Rendu du parc ────────────────────────────────────────────
function setParcFilter(f, btn) {
  parcFilter = f;
  document.querySelectorAll('#t-parc .filter-chip').forEach(function(b){ b.classList.remove('active'); });
  if (btn) btn.classList.add('active');
  renderParc();
}

function renderParc() {
  var all = loadVehicules(), etat = function(v) { return VEH_ST[v.status] ? v.status : 'en_stock'; };
  $('vcount-').textContent = all.length;
  Object.keys(VEH_ST).forEach(function(s) { $('vcount-' + s).textContent = all.filter(function(v) { return etat(v) === s; }).length; });

  var somme = function(l, fn) { return l.reduce(function(s, v) { return s + (fn(v) || 0); }, 0); };
  var enParc = all.filter(function(v) { return etat(v) !== 'vendu'; }), vendus = all.filter(function(v) { return vehMarge(v) !== null; });
  var marge = somme(vendus, vehMarge), invest = somme(vendus, vehRevient);
  $('parc-kpis').innerHTML = kpi('En parc', enParc.length, 'sur ' + all.length + ' au total')
    + kpi('Argent immobilisé', fmtRond(somme(enParc, vehRevient)), 'achat et frais des véhicules non vendus')
    + kpi('Ventes', fmtRond(somme(vendus, function(v) { return parseFloat(v.sale_price); })), pluriel(vendus.length, 'véhicule vendu', 'véhicules vendus'))
    + kpi('Marge', fmtRond(marge), invest ? (marge / invest * 100).toFixed(1).replace('.', ',') + ' % du prix de revient' : '', marge < 0 ? 'is-ko' : '');

  var ok = chercheur($('parc-search').value);
  var l = all.filter(function(v) { return (!parcFilter || etat(v) === parcFilter) && ok(v.brand, v.model, v.plate, v.vin, v.notes, v.year); });
  l.sort(function(a, b) {
    return (etat(a) === 'vendu') - (etat(b) === 'vendu') || String(b.purchase_date || b.created_at || '').localeCompare(String(a.purchase_date || a.created_at || ''));
  });
  $('parc-grid').innerHTML = l.map(vehCard).join('') || (all.length ? vide('search', 'Aucun véhicule trouvé', '') : vide('car', 'Aucun véhicule', 'Ajoutez un véhicule pour suivre son achat, ses frais et sa marge.', '<button type="button" class="btn-p" onclick="openVehModal(null)">Ajouter un véhicule</button>'));
}

function vehCard(v) {
  var st = VEH_ST[v.status] ? v.status : 'en_stock', cover = vehCover(v), marge = vehMarge(v), n = (v.photos || []).length;
  var ligne = function(t, x) { return '<span class="veh-line"><span>' + t + '</span><b>' + x + '</b></span>'; };
  return '<button type="button" class="veh-card" onclick="openVehModal(\'' + escHtml(v.id) + '\')">'
    + '<span class="veh-cover"' + (cover ? attrFichier(cover) : '') + '>' + (cover ? '' : icone('car')) + '<span class="vst vst-' + st + '">' + VEH_ST[st].l + '</span>' + (n > 1 ? '<span class="veh-cover-count">' + n + ' photos</span>' : '') + '</span>'
    + '<span class="veh-card-body"><span class="veh-title">' + escHtml(vehLabel(v)) + '</span>'
    + '<span class="veh-sub">' + escHtml([v.year, v.plate, fmtKm(v.mileage)].filter(Boolean).join(' · ') || '—') + '</span>'
    + '<span class="veh-lines">' + ligne('Achat' + (v.purchase_date ? ', le ' + fmtDate(v.purchase_date) : ''), fmt(parseFloat(v.purchase_price) || 0)) + ligne('Frais (' + (v.expenses || []).length + ')', fmt(vehFrais(v))) + ligne('Prix de revient', fmt(vehRevient(v)))
      + (marge !== null ? ligne('Vente' + (v.sale_date ? ', le ' + fmtDate(v.sale_date) : ''), fmt(parseFloat(v.sale_price) || 0)) : '') + '</span>'
    + '<span class="veh-marge"><span class="veh-marge-lbl">' + (marge !== null ? 'Marge' : 'Rentable à partir de') + '</span><span class="veh-marge-val' + (marge === null ? '' : marge >= 0 ? ' is-ok' : ' is-ko') + '">' + (marge > 0 ? '+' : '') + fmt(marge === null ? vehRevient(v) : marge) + '</span></span></span></button>';
}

// ── Fiche véhicule ───────────────────────────────────────────
function openVehModal(id) {
  var v = id ? loadVehicules().find(function(x) { return String(x.id) === String(id); }) : null;
  vehIsNew = !v;
  vehModalId = v ? v.id : String(Date.now());
  v = v || { purchase_date: today() };
  $('veh-modal-title').textContent = vehIsNew ? 'Nouveau véhicule' : vehLabel(v);
  $('veh-delete-btn').style.display = vehIsNew ? 'none' : '';
  [['brand'], ['model'], ['year'], ['plate'], ['vin'], ['mileage'], ['status', 'status', 'en_stock'], ['purchase-date', 'purchase_date'], ['purchase-price', 'purchase_price'], ['sale-date', 'sale_date'], ['sale-price', 'sale_price'], ['notes']].forEach(function(c) {
    var x = v[c[1] || c[0]];
    $('v-' + c[0]).value = x != null && x !== '' ? x : c[2] || '';
  });
  poserFichiers($('veh-photo-list'), { col: 'vehicules', id: vehModalId, champ: 'photos', neuf: v.photos || [] });
  poserFichiers($('veh-doc-list'), { col: 'vehicules', id: vehModalId, champ: 'documents', neuf: v.documents || [] });
  direEtat($('veh-photo-status'), '');
  direEtat($('veh-doc-status'), '');
  $('veh-exp-list').innerHTML = '';
  vehExpSeq = 0;
  (v.expenses || []).forEach(function(e) { addExpRow(e); });
  vehDepart = lireFormVeh();
  refreshVehRecap();
  $('veh-modal').classList.add('open');
  $('veh-modal').querySelector('.fen-c').scrollTop = 0;
}

function closeVehModal() { fermerSaisie('veh-modal'); }

function onVehStatusChange() {
  if ($('v-status').value === 'vendu' && !$('v-sale-date').value) $('v-sale-date').value = today();
  refreshVehRecap();
}

// ── Frais ────────────────────────────────────────────────────
function addExpRow(e) {
  var div = document.createElement('div'), nouveau = !e;
  e = e || {};
  div.className = 'exp-row';
  div.id = 'exp' + (++vehExpSeq);
  div.innerHTML = '<select class="exp-cat" aria-label="Type de frais">' + Object.keys(EXP_CATS).map(function(k) { return '<option value="' + k + '"' + ((e.category || 'reparation') === k ? ' selected' : '') + '>' + EXP_CATS[k] + '</option>'; }).join('') + '</select>'
    + '<input class="exp-label" type="text" aria-label="Désignation" placeholder="Kit distribution" value="' + escHtml(e.label) + '"/>'
    + '<input class="exp-amount" type="number" min="0" step="0.01" aria-label="Montant" placeholder="0,00" value="' + escHtml(e.amount) + '" oninput="refreshVehRecap()"/>'
    + '<input class="exp-date" type="date" aria-label="Date" value="' + escHtml(e.date || e.expense_date || (nouveau ? today() : '')) + '"/>'
    + '<button type="button" class="ibtn" onclick="removeExpRow(\'' + div.id + '\')" aria-label="Supprimer ce frais">' + icone('trash') + '</button>';
  $('veh-exp-list').appendChild(div);
  refreshVehRecap();
}

function removeExpRow(id) {
  var el = $(id);
  if (el) el.remove();
  refreshVehRecap();
}

function collectExpenses() {
  var out = [];
  document.querySelectorAll('#veh-exp-list .exp-row').forEach(function(row) {
    var label  = row.querySelector('.exp-label').value.trim();
    var amount = parseFloat(row.querySelector('.exp-amount').value) || 0;
    if (!label && !amount) return;
    out.push({
      category: row.querySelector('.exp-cat').value,
      label:    label,
      amount:   amount,
      date:     row.querySelector('.exp-date').value || '',
    });
  });
  return out;
}

// ── Récapitulatif live ───────────────────────────────────────
function refreshVehRecap() {
  var nb = function(id) { return parseFloat($(id).value) || 0; };
  var frais = collectExpenses().reduce(function(s, e) { return s + e.amount; }, 0), rev = nb('v-purchase-price') + frais;
  var vendu = $('v-sale-price').value !== '', marge = nb('v-sale-price') - rev;
  $('veh-exp-total').textContent = $('vr-frais').textContent = fmt(frais);
  $('vr-achat').textContent = fmt(nb('v-purchase-price'));
  $('vr-revient').textContent = fmt(rev);
  $('vr-vente').textContent = vendu ? fmt(nb('v-sale-price')) : '—';
  $('vr-marge-lbl').textContent = vendu && marge < 0 ? 'Perte' : 'Marge';
  $('vr-marge').textContent = vendu ? (marge > 0 ? '+' : '') + fmt(marge) : '—';
  $('vr-marge').className = !vendu ? '' : marge >= 0 ? 'is-ok' : 'is-ko';
  $('vr-marge-pct').textContent = vendu && rev > 0 ? (marge / rev * 100).toFixed(1).replace('.', ',') + ' %' : '—';
}

// ── Enregistrement / suppression ─────────────────────────────
function lireFormVeh() {
  var txt = function(k) { return $('v-' + k).value.trim(); }, ent = function(k) { return txt(k) ? parseInt(txt(k), 10) : null; };
  return {
    brand: txt('brand'), model: txt('model'), year: ent('year'), plate: txt('plate').toUpperCase(), vin: txt('vin').toUpperCase(), mileage: ent('mileage'), status: txt('status'),
    purchase_date: txt('purchase-date'), purchase_price: parseFloat(txt('purchase-price')) || 0, sale_date: txt('sale-date'), sale_price: txt('sale-price') === '' ? null : parseFloat(txt('sale-price')) || 0,
    notes: txt('notes'), expenses: collectExpenses()
  };
}

function saveVehFromModal() {
  if (!$('v-brand').value.trim()) { champManquant('Indiquez la marque', 'v-brand'); return; }
  if (!$('v-model').value.trim()) { champManquant('Indiquez le modèle', 'v-model'); return; }
  if ($('v-sale-price').value.trim() && !$('v-sale-date').value) $('v-sale-date').value = today();
  var avant = loadVehicules().find(function(x) { return String(x.id) === String(vehModalId); });
  var v = avant ? reporter(avant, vehDepart, lireFormVeh())
    : Object.assign({ id: vehModalId, created_at: new Date().toISOString(), photos: $('veh-photo-list')._s.neuf, documents: $('veh-doc-list')._s.neuf }, lireFormVeh());
  persistVehicule(v);
  $('veh-modal').classList.remove('open');
  renderParc();
  var marge = vehMarge(v);
  toast(vehIsNew ? 'Véhicule ajouté' : 'Véhicule enregistré', 'ok', { detail: vehLabel(v) + ' · ' + (marge === null ? 'prix de revient ' + fmt(vehRevient(v)) : 'marge ' + fmt(marge)) });
}

async function deleteVehicule() {
  var v = loadVehicules().find(function(x) { return String(x.id) === String(vehModalId); });
  if (!v || !await confirmer('Supprimer ' + vehLabel(v) + ' ?', { texte: 'Ses frais, ses photos et ses documents seront supprimés aussi.', ok: 'Supprimer', danger: true })) return;
  supprimerFiche('vehicules', v.id);
  $('veh-modal').classList.remove('open');
  renderParc();
  toast('Véhicule supprimé', 'ok', { action: { texte: 'Annuler', fn: function() { persistVehicule(v); renderParc(); } } });
}

// ── Photos & documents (Firebase Storage via Netlify) ────────
function fileToBase64(file) {
  return new Promise(function(resolve, reject) {
    var r = new FileReader();
    r.onload  = function(){ resolve(String(r.result).split(',')[1]); };
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

// Redimensionne une image côté client (max 1600px, JPEG q0.82)
function resizeImage(file, maxDim) {
  return new Promise(function(resolve) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function() {
      var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      var w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      var dataUrl = cv.toDataURL('image/jpeg', 0.82);
      resolve({ base64: dataUrl.split(',')[1], contentType: 'image/jpeg' });
    };
    img.onerror = function() { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

// Extensions acceptées par la fonction upload-vehicule, par type MIME
var UPLOAD_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

// La fonction n'accepte que des noms simples (le nom compose le chemin de
// l'objet dans le bucket) : on nettoie accents, espaces et ponctuation.
function safeUploadName(name, ext) {
  var base = String(name || 'fichier').replace(/\.[^.]+$/, '');
  base = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
             .replace(/[^A-Za-z0-9 _-]+/g, '-')
             .replace(/-{2,}/g, '-')
             .trim()
             .slice(0, 60)
             .replace(/^[-\s]+|[-\s]+$/g, '');
  return (base || 'fichier') + '.' + ext;
}

// Les documents voyagent en base64 (+33 %) dans un corps JSON que Netlify
// coupe vers 6 Mo : au-delà de ~4 Mo bruts l'envoi échoue, même si la
// fonction accepte 8 Mo. Les images (photo de carte grise, facture prise au
// téléphone…) sont donc réduites en JPEG ; un PDF trop lourd est refusé
// avec un message clair plutôt qu'une erreur réseau.
var MAX_DOC_UPLOAD_BYTES = 4 * 1024 * 1024;

async function prepareDocUpload(file) {
  var label = file.name || 'Le document';
  if (file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(label))) {
    if (file.size > MAX_DOC_UPLOAD_BYTES) throw new Error(label + ' dépasse 4 Mo : compressez le PDF ou envoyez-le en photo.');
    return { base64: await fileToBase64(file), contentType: 'application/pdf' };
  }
  // Image (y compris HEIC si le navigateur sait la lire) : réduite à 2400 px,
  // assez pour garder un document lisible.
  var img = await resizeImage(file, 2400);
  if (img && img.base64) return img;
  throw new Error('Format non accepté : ' + label + ' (PDF ou image)');
}

// La fiche ne garde que le chemin (path) ; le lien reçu ne sert qu'à l'affichage immédiat
function uploadVehFile(payload) {
  return appelFichiers(payload).then(function(j) {
    _liens[j.path] = { url: j.url, fin: j.fin };
    return j;
  });
}

async function preparerPhoto(f) {
  var img = await resizeImage(f, 1600), ct = img ? img.contentType : f.type || '';
  if (!UPLOAD_EXT[ct]) throw new Error('Format non accepté : ' + (f.name || 'photo'));
  return { contentType: ct, fileBase64: img ? img.base64 : await fileToBase64(f), filename: safeUploadName(f.name || 'photo', UPLOAD_EXT[ct]) };
}

async function preparerDoc(f) {
  var prep = await prepareDocUpload(f);
  return { contentType: prep.contentType, fileBase64: prep.base64, filename: safeUploadName(f.name || 'document', UPLOAD_EXT[prep.contentType]) };
}

// La fonction Netlify reçoit le fichier en base64 dans un corps JSON plafonné à ~6 Mo :
// une vidéo, qu'on ne sait pas réduire ici, ne peut pas dépasser 4 Mo.
var UPLOAD_VIDEO_EXT = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
var MAX_VIDEO_UPLOAD_BYTES = 4 * 1024 * 1024;

async function preparerVideo(f) {
  var ct = f.type || '';
  if (!UPLOAD_VIDEO_EXT[ct]) throw new Error('Format non accepté : ' + (f.name || 'vidéo') + ' (MP4 ou MOV uniquement)');
  if (f.size > MAX_VIDEO_UPLOAD_BYTES) throw new Error((f.name || 'La vidéo') + ' dépasse 4 Mo : raccourcissez-la avant de l\'envoyer.');
  return { contentType: ct, fileBase64: await fileToBase64(f), filename: safeUploadName(f.name || 'video', UPLOAD_VIDEO_EXT[ct]) };
}

function uploadVehPhotos(input) {
  return envoyerFichiers(input, $('veh-photo-status'), $('veh-photo-list'), ['photo ajoutée', 'photos ajoutées'], preparerPhoto);
}

function uploadVehDocs(input) {
  return envoyerFichiers(input, $('veh-doc-status'), $('veh-doc-list'), ['document ajouté', 'documents ajoutés'], preparerDoc, { type: $('v-doc-type').value });
}

// ── Export CSV ───────────────────────────────────────────────
function exportParcCSV() {
  var vehs = loadVehicules();
  if (!vehs.length) { toast('Aucun véhicule à exporter', 'info'); return; }
  telechargerCSV('parc_auto', [['Marque', 'Modèle', 'Année', 'Immat', 'VIN', 'Km', 'Statut', 'Date achat', 'Prix achat', 'Total frais', 'Prix de revient', 'Date vente', 'Prix vente', 'Marge', 'Marge %', 'Détail frais', 'Notes']].concat(vehs.map(function(v) {
    var rev = vehRevient(v), marge = vehMarge(v);
    return [v.brand, v.model, v.year, v.plate, v.vin, v.mileage, (VEH_ST[v.status] || VEH_ST.en_stock).l, v.purchase_date, nbCSV(v.purchase_price), nbCSV(vehFrais(v)), nbCSV(rev), v.sale_date,
      marge === null ? '' : nbCSV(v.sale_price), marge === null ? '' : nbCSV(marge), marge !== null && rev > 0 ? nbCSV(marge / rev * 100) : '',
      (v.expenses || []).map(function(e) { return (EXP_CATS[e.category] || e.category) + (e.label ? ' (' + e.label + ')' : '') + ' : ' + fmt(parseFloat(e.amount) || 0); }).join(' | '), v.notes];
  })));
}

// ══════════════════════════════════════════════════════════════
//  NOTIFICATIONS PUSH (téléphone / ordinateur de l'atelier)
//  Serveur : netlify/function/notifications + _lib/push.js. Chaque mail
//  automatique « atelier » (RDV, demandes, réparations, commandes, paiements)
//  part aussi en notification sur les appareils abonnés ici.
//  iPhone/iPad : uniquement depuis la gestion ajoutée à l'écran d'accueil
//  (Safari → Partager → Sur l'écran d'accueil), iOS 16.4 ou plus.
// ══════════════════════════════════════════════════════════════
var PUSH_FN = '/.netlify/functions/notifications';
var _push = { info: null, endpoint: '', charge: false, occupe: false };

function pushSupporte() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function pushEstIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function pushEnAppli() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
}
function pushNomAppareil() {
  var ua = navigator.userAgent, os = 'Ordinateur', nav = 'navigateur';
  if (/iPhone/.test(ua)) os = 'iPhone'; else if (/iPad/.test(ua) || pushEstIOS()) os = 'iPad';
  else if (/Android/.test(ua)) os = 'Android'; else if (/Mac/.test(ua)) os = 'Mac'; else if (/Windows/.test(ua)) os = 'PC Windows';
  if (/Edg\//.test(ua)) nav = 'Edge'; else if (/Firefox\//.test(ua)) nav = 'Firefox';
  else if (/Chrome\//.test(ua)) nav = 'Chrome'; else if (/Safari\//.test(ua)) nav = 'Safari';
  return os + ' · ' + nav + (pushEnAppli() ? ' (appli)' : '');
}
function pushB64ToUint8(b64) {
  var pad = '='.repeat((4 - b64.length % 4) % 4);
  var raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  var out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function pushApi(body) {
  return authedFetch(PUSH_FN, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    .then(function(r) { return r.json().catch(function(){ return {}; }).then(function(j) { if (!r.ok) throw new Error(j.error || ('Erreur ' + r.status)); return j; }); });
}
function pushAbonnementLocal() {
  if (!pushSupporte()) return Promise.resolve(null);
  return navigator.serviceWorker.ready.then(function(reg) { return reg.pushManager.getSubscription(); }).catch(function(){ return null; });
}

// Au démarrage (connecté) : si cet appareil était abonné, on renvoie son
// abonnement au serveur (il peut changer ou avoir été purgé) ; si la clé
// serveur a changé, on se réabonne.
function pushVerifier() {
  if (!pushSupporte() || Notification.permission !== 'granted') { pushNudge(); return; }
  Promise.all([pushApi(), pushAbonnementLocal()]).then(function(res) {
    var info = res[0], sub = res[1];
    _push.info = info; _push.charge = true;
    if (!sub) { _push.endpoint = ''; pushNudge(); return; }
    var cle = sub.options && sub.options.applicationServerKey;
    var memeCle = !cle || btoa(String.fromCharCode.apply(null, new Uint8Array(cle))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'') === info.publicKey;
    var p = memeCle ? Promise.resolve(sub) : sub.unsubscribe().then(function(){ return pushSAbonner(info.publicKey); });
    return p.then(function(s) {
      _push.endpoint = s.endpoint;
      return pushApi({ action: 'abonner', subscription: s.toJSON(), appareil: pushNomAppareil() });
    }).then(function() { return pushApi(); }).then(function(i) { _push.info = i; pushNudge(); renderPush(); });
  }).catch(function(e) { console.warn('Notifications push :', e.message); });
}

function pushSAbonner(publicKey) {
  return navigator.serviceWorker.ready.then(function(reg) {
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushB64ToUint8(publicKey) });
  });
}

// ── Notifications sur cet appareil ──
// iPhone et iPad : seulement depuis la gestion ajoutée à l'écran d'accueil (iOS 16.4 ou plus)
function pushActiver() {
  if (_push.occupe) return;
  _push.occupe = true;
  renderPush();
  // requestPermission doit partir directement du clic (iOS)
  Notification.requestPermission().then(function(perm) {
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Autorisez-les dans les réglages de l\'appareil (Notifications, puis AREPROG), puis réessayez.' : 'L\'autorisation n\'a pas été donnée.');
    return _push.info || pushApi();
  }).then(function(info) {
    _push.info = info;
    return pushAbonnementLocal().then(function(old) { return old ? old.unsubscribe() : null; }).then(function() { return pushSAbonner(info.publicKey); });
  }).then(function(sub) {
    _push.endpoint = sub.endpoint;
    return pushApi({ action: 'abonner', subscription: sub.toJSON(), appareil: pushNomAppareil() });
  }).then(function() { return pushApi({ action: 'test', endpoint: _push.endpoint }).catch(function() {}); })
    .then(function() { return pushApi(); })
    .then(function(info) { _push.info = info; toast('Notifications activées', 'ok', { detail: 'Un essai vient d\'être envoyé sur cet appareil.' }); })
    .catch(function(e) { toast('Les notifications ne sont pas activées', 'erreur', { detail: messageErreur(e) }); })
    .then(function() { _push.occupe = false; pushNudge(); renderPush(); });
}

async function pushDesactiver() {
  if (!await confirmer('Couper les notifications sur cet appareil ?', { texte: 'Vos autres appareils continuent de les recevoir.', ok: 'Couper' })) return;
  try {
    var sub = await pushAbonnementLocal(), ep = (sub && sub.endpoint) || _push.endpoint;
    if (sub) await sub.unsubscribe();
    if (ep) await pushApi({ action: 'desabonner', endpoint: ep });
    _push.endpoint = '';
    _push.info = await pushApi();
  } catch (e) { toast('Les notifications n\'ont pas pu être coupées', 'erreur', { detail: messageErreur(e) }); }
  pushNudge();
  renderPush();
}

function pushTester() {
  pushApi({ action: 'test', endpoint: _push.endpoint })
    .then(function() { toast('Essai envoyé', 'ok', { detail: 'La notification arrive dans quelques secondes.' }); })
    .catch(function(e) { toast('L\'essai n\'est pas parti', 'erreur', { detail: messageErreur(e) }); });
}

function pushBasculerType(type, el) {
  el.disabled = true;
  pushApi({ action: 'type', endpoint: _push.endpoint, type: type, actif: el.checked })
    .then(function() { return pushApi(); }).then(function(i) { _push.info = i; })
    .catch(function(e) { toast('Le réglage n\'a pas été enregistré', 'erreur', { detail: messageErreur(e) }); })
    .then(renderPush);
}

// L'id serveur d'un abonnement est sha256(endpoint)[0..32] : calculé ici
// pour reconnaître « cet appareil » dans la liste.
var _pushIdLocal = { ep: '', id: '' };
function pushCalculerIdLocal() {
  if (!_push.endpoint || !window.crypto || !crypto.subtle) return Promise.resolve('');
  if (_pushIdLocal.ep === _push.endpoint) return Promise.resolve(_pushIdLocal.id);
  var ep = _push.endpoint;
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(ep)).then(function(h) {
    var hex = Array.prototype.map.call(new Uint8Array(h), function(b){ return ('0' + b.toString(16)).slice(-2); }).join('');
    _pushIdLocal = { ep: ep, id: hex.slice(0, 32) };
    return _pushIdLocal.id;
  });
}

function pushEtatTexte() {
  if (!pushSupporte()) return pushEstIOS() && !pushEnAppli()
    ? 'Sur iPhone, les notifications ne marchent que depuis l\'appli : dans Safari, touchez <b>Partager</b>, puis <b>Sur l\'écran d\'accueil</b>, et ouvrez AREPROG depuis son icône.' : 'Ce navigateur ne gère pas les notifications.';
  if (Notification.permission === 'denied') return 'Elles sont bloquées : autorisez-les dans les réglages du navigateur ou du téléphone.';
  return _push.endpoint ? 'Activées : vous êtes prévenu à chaque rendez-vous, demande, réparation, commande ou paiement.' : 'Coupées. Activez-les pour être prévenu sans passer par vos e-mails.';
}

function renderPush() {
  var info = _push.info, dispo = pushSupporte() && Notification.permission !== 'denied';
  $('push-etat').innerHTML = pushEtatTexte();
  $('push-actions').innerHTML = !dispo ? '' : _push.endpoint
    ? '<button type="button" class="btn-s btn-sm" onclick="pushTester()">Envoyer un essai</button><button type="button" class="btn-s btn-sm" onclick="pushDesactiver()">Couper</button>'
    : '<button type="button" class="btn-p" onclick="pushActiver()"' + (_push.occupe ? ' disabled' : '') + '>' + (_push.occupe ? 'Activation…' : 'Activer') + '</button>';
  if (!info) { $('push-types').innerHTML = $('push-appareils').innerHTML = ''; return; }
  pushCalculerIdLocal().then(function(idLocal) {
    var l = info.appareils || [], moi = l.find(function(a) { return a.id === idLocal; });
    $('push-types').innerHTML = moi ? '<details class="repli"><summary>Choisir ce qui arrive sur cet appareil</summary><div class="push-grid">' + info.types.map(function(t) {
      return '<label class="push-type"><span>' + escHtml(t.titre.replace(/^[^\wÀ-ÿ]+/, '')) + '</span><span class="ma-switch"><input type="checkbox"' + ((moi.off || {})[t.id] ? '' : ' checked') + ' onchange="pushBasculerType(\'' + escHtml(t.id) + '\',this)"/><span></span></span></label>';
    }).join('') + '</div></details>' : '';
    $('push-appareils').innerHTML = l.length ? '<details class="repli"><summary>Appareils prévenus <small>' + l.length + '</small></summary><ul class="push-liste">' + l.map(function(a) {
      return '<li><span>' + escHtml(a.appareil || 'Appareil') + (a.id === idLocal ? ' (celui-ci)' : '') + '<small>' + (a.lastOkAt ? 'Dernière notification ' + ilYA(a.lastOkAt) : 'Ajouté ' + ilYA(a.createdAt)) + (a.erreur ? ' · <span class="ko">' + escHtml(a.erreur) + '</span>' : '') + '</small></span>'
        + (a.id === idLocal ? '' : '<button type="button" class="lien" onclick="pushRetirer(\'' + escHtml(a.id) + '\')">Retirer</button>') + '</li>';
    }).join('') + '</ul></details>' : '';
  });
}

async function pushRetirer(id) {
  if (!await confirmer('Retirer cet appareil ?', { texte: 'Il ne recevra plus de notifications.', ok: 'Retirer' })) return;
  try { await pushApi({ action: 'retirer', id: id }); _push.info = await pushApi(); renderPush(); }
  catch (e) { toast('L\'appareil n\'a pas été retiré', 'erreur', { detail: messageErreur(e) }); }
}

function chargerPush() {
  renderPush();
  pushApi().then(function(i) { _push.info = i; _push.charge = true; })
    .then(pushAbonnementLocal).then(function(sub) { _push.endpoint = sub ? sub.endpoint : ''; return pushCalculerIdLocal(); })
    .then(function(id) {
      // Abonné sur l'appareil mais inconnu du serveur : on ne le compte pas comme actif
      if (!(_push.info.appareils || []).some(function(a) { return a.id === id; })) _push.endpoint = '';
      renderPush();
    }).catch(function(e) { $('push-etat').textContent = 'État des notifications indisponible : ' + messageErreur(e); });
}

// Proposition sur l'accueil, tant que cet appareil n'est pas prévenu
function pushNudge() {
  var el = $('push-nudge'), hors = pushEstIOS() && !pushEnAppli();
  var montrer = localStorage.getItem('ar_push_nudge') !== 'off' && !_push.endpoint && (hors || (pushSupporte() && Notification.permission !== 'denied'));
  el.hidden = !montrer;
  if (!montrer) return;
  el.innerHTML = icone('bell') + '<span><b>Soyez prévenu des rendez-vous et des demandes sur cet appareil</b>' + (hors ? 'Dans Safari, touchez Partager, puis « Sur l\'écran d\'accueil », et ouvrez AREPROG depuis son icône.' : '') + '</span>'
    + (hors ? '' : '<button type="button" class="btn-p btn-sm" onclick="pushActiver()">Activer</button>')
    + '<button type="button" class="lien" onclick="localStorage.setItem(\'ar_push_nudge\',\'off\');pushNudge()">Plus tard</button>';
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', function(e) {
    if (e.data && e.data.type === 'OUVRIR_URL') ouvrirOngletDepuisUrl(e.data.url);
  });
}

// Mentions imprimées par défaut
var NOTES_DEFAUT = {
  devis: 'Prestation réalisée en atelier. Garantie 2 ans. Reprogrammation 100% réversible. Paiement à réception. Devis valable 30 jours.',
  facture: 'Prestation réalisée en atelier. Garantie 2 ans. Reprogrammation 100% réversible. Paiement à réception.',
  ordre: 'Prestation réalisée en atelier. Garantie 2 ans. Reprogrammation 100% réversible.'
};

var DOC_PREFIXES = { devis: 'DEV', facture: 'FAC', ordre: 'ODR' };

var DOC_NOMS = { devis: 'devis', facture: 'facture', ordre: 'ordre de réparation' };
function nomDoc(type) { var n = DOC_NOMS[type]; return n.charAt(0).toUpperCase() + n.slice(1); }

var DOC_STATUTS = { 'créé': 'Brouillon', 'envoyé': 'Envoyé', 'accepté': 'Accepté', 'payé': 'Payé', 'annulé': 'Annulé' };

// Libellé affiché d'un statut : « Brouillon », « Envoyée », « Payée »…
function libelleStatut(statut, type) {
  var l = DOC_STATUTS[statut] || statut || '';
  return type === 'facture' && l && l !== 'Brouillon' ? l + 'e' : l;
}

// ── État du formulaire ──────────────────────────────────────────────────────
var _formRef = null;       // empreinte du document tel que chargé ou enregistré

var _formStatut = 'créé';  // statut chargé : s'il change ailleurs, le formulaire suit

var _formNum = '';         // numéro proposé automatiquement

var _clientActuel = null;  // fiche du carnet choisie pour ce document

var _brouillonCle = '';

// Change le texte d'un bouton sans toucher à son icône
function texteBouton(btn, txt) {
  if (btn) (btn.querySelector('span') || btn).textContent = txt;
}

// Message d'état dans une fenêtre. type : 'ok' | 'ko' ; sans message, il disparaît.
function etatBloc(id, type, msg) {
  var el = $(id);
  el.style.display = msg ? 'block' : 'none';
  direEtat(el, msg, type);
}

// Message lisible pour une erreur d'envoi
function messageErreur(e, defaut) {
  var msg = (e && (e.text || e.message)) || defaut || 'Réessayez.';
  return /load failed|failed to fetch|networkerror/i.test(msg)
    ? 'La connexion a été coupée pendant l\'envoi (réseau, ou pièces jointes trop lourdes). Réessayez.' : msg;
}

// Résultats de la recherche d'un client sous un champ ; choisir appelle fn(id)
function proposerClients(boxId, q, fn) {
  q = q.trim();
  $(boxId).style.display = q ? '' : 'none';
  $(boxId).innerHTML = q ? chercherClients(q).slice(0, 8).map(function(c) {
    return '<button type="button" class="res" onclick="' + fn + '(' + c.id + ')"><span class="res-c"><span class="res-t">' + escHtml(c.nom) + '</span><span class="res-s">'
      + escHtml([c.tel, nomVeh(vehsDe(c)[0])].filter(Boolean).join(' · ') || 'Aucun véhicule enregistré') + '</span></span></button>';
  }).join('') || '<p class="vide">Aucun client trouvé.</p>' : '';
}

// ── Réglages communs à tous les appareils : catalogue, horaires, modèle ──
// Chacun vit dans config/<nom>, avec une copie sur l'appareil. Une modification
// faite sans réseau reste notée (ar_config_<nom>) et part à la prochaine synchro.
var CONFIGS = {
  catalogue: { cle: 'ar_catalogue', recu: function(d) { return Array.isArray(d.cat) ? d.cat : null; }, envoi: function() { return { cat: loadCat() }; } },
  rdvDispo:  { cle: 'ar_rdv_dispo', recu: function(d) { return Array.isArray(d.jours) && Array.isArray(d.heures) ? d : null; }, envoi: function() { return loadRdvDispo(); } },
  template:  { cle: 'ar_template', recu: function(d) { var t = Object.assign({}, d); delete t.cgvDefault; delete t.updatedAt; return t; },
    envoi: function() { return Object.assign({}, loadTemplate(), { cgvDefault: CGV_DEFAULT, updatedAt: new Date().toISOString() }); } }
};

function envoyerConfig(nom) {
  localStorage.setItem('ar_config_' + nom, '1');
  if (!db || !syncOk) return;
  db.collection('config').doc(nom).set(CONFIGS[nom].envoi())
    .then(function() { localStorage.removeItem('ar_config_' + nom); setSyncStatus(syncOk); })
    .catch(function(e) { console.warn('Réglage ' + nom + ' :', e); });
}

function ecouterConfig(nom) {
  var c = CONFIGS[nom];
  db.collection('config').doc(nom).onSnapshot(function(snap) {
    if (snap.metadata && (snap.metadata.fromCache || snap.metadata.hasPendingWrites)) return;
    if (localStorage.getItem('ar_config_' + nom)) { envoyerConfig(nom); return; }
    var d = snap.exists ? c.recu(snap.data()) : null;
    if (nom === 'template') {
      if (!d) { envoyerConfig(nom); return; }
      if (snap.data().cgvDefault !== CGV_DEFAULT) snap.ref.update({ cgvDefault: CGV_DEFAULT }).catch(function() {});
      if (!localStorage.getItem('ar_modele_commun')) { choisirModele(d); return; }
    }
    if (!d) return;
    localStorage.setItem(c.cle, JSON.stringify(d));
    if (ongletCourant() === 'services') renderCatEditor();
    if (nom === 'template' && ongletCourant() === 'template' && !_tplModifie) fillTplForm(loadTemplate());
  }, function(e) { console.warn('Réglage ' + nom + ' :', e); });
}

// Le modèle de document n'était enregistré que sur l'appareil qui l'avait
// réglé. S'il diffère de celui en ligne, une seule question, une seule fois.
async function choisirModele(ligne) {
  var ici = null, garder = 'ligne';
  try { ici = JSON.parse(localStorage.getItem('ar_template')); } catch (e) {}
  if (ici) {
    var a = loadTemplate(), b = Object.assign({}, TPL_DEFAULT, ligne);
    if (!b.legal) b.legal = TPL_LEGAL_DEFAULT;
    var diff = Object.keys(TPL_DEFAULT).filter(function(k) { return JSON.stringify(a[k]) !== JSON.stringify(b[k]); });
    if (diff.length) {
      garder = await saisir('Quel modèle de document garder ?', {
        texte: 'Celui de cet appareil et celui de vos autres appareils ne sont pas identiques (' + diff.map(function(k) { return TPL_NOMS[k] || 'présentation'; }).filter(function(x, i, l) { return l.indexOf(x) === i; }).join(', ') + '). Il servira partout.',
        type: 'select', options: [['ici', 'Celui de cet appareil'], ['ligne', 'Celui des autres appareils']], valeur: 'ici', libelle: 'Modèle à garder', ok: 'Garder ce modèle'
      });
      if (!garder) return; // la question revient à la prochaine ouverture
    }
  }
  localStorage.setItem('ar_modele_commun', '1');
  if (garder === 'ici') envoyerConfig('template');
  else localStorage.setItem('ar_template', JSON.stringify(ligne));
  if (ongletCourant() === 'template') fillTplForm(loadTemplate());
}

var TPL_NOMS = { nom: 'nom', activite: 'activité', zones: 'zone', tel: 'téléphone', email: 'e-mail', web: 'site', adresse: 'adresse', legal: 'mentions légales', footer: 'pied de page', color: 'couleurs', titleColor: 'couleurs', cgv: 'conditions générales', validite: 'validité des devis' };

function jourPlus(iso, n) { var d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return jourISO(d); }
