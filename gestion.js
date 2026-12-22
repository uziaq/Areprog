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
  btn.textContent = on ? 'Connexion…' : 'Se connecter →';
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
  if (!email || !pass) { showLoginErr('Renseigne ton email et mot de passe.'); return; }
  setLoginLoading(true);
  try {
    await firebase.auth().signInWithEmailAndPassword(email, pass);
    // onAuthStateChanged prend le relais automatiquement
  } catch(e) {
    setLoginLoading(false);
    var msg = 'Email ou mot de passe incorrect.';
    if (e.code === 'auth/too-many-requests') msg = 'Trop de tentatives. Réessaie dans quelques minutes.';
    showLoginErr(msg);
    console.error(e);
  }
}

function doLogout() {
  firebase.auth().signOut();
}

function applyThemeIcon() {
  var dark = document.documentElement.getAttribute('data-theme') === 'dark';
  var btn = $('theme-toggle-btn');
  if (btn) btn.innerHTML = '<svg class="ic" aria-hidden="true"><use href="#i-' + (dark ? 'sun' : 'moon') + '"/></svg>';
  var meta = $('theme-color-meta');
  if (meta) meta.setAttribute('content', dark ? '#14161a' : '#f4f5f7');
}

function toggleTheme() {
  var dark = document.documentElement.getAttribute('data-theme') === 'dark';
  if (dark) {
    document.documentElement.removeAttribute('data-theme');
    localStorage.setItem('ar_theme', 'light');
  } else {
    document.documentElement.setAttribute('data-theme', 'dark');
    localStorage.setItem('ar_theme', 'dark');
  }
  applyThemeIcon();
}

// Appel d'une Netlify Function avec le jeton d'identité Firebase.
// Les fonctions refusent les requêtes non authentifiées.
async function authedFetch(url, options) {
  var opts = options || {};
  var user = firebase.auth().currentUser;
  if (!user) throw new Error('Session expirée — reconnecte-toi.');
  var idToken = await user.getIdToken();
  var headers = Object.assign({}, opts.headers || {}, { 'Authorization': 'Bearer ' + idToken });
  return fetch(url, Object.assign({}, opts, { headers: headers }));
}

// Au chargement : session encore valide → connecter directement
document.addEventListener('DOMContentLoaded', function() {
  applyThemeIcon();
  // Charger jsPDF, html2canvas dynamiquement
  function loadScript(src, cb) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = cb || function(){};
    s.onerror = function(){ console.warn('Script non chargé:', src); };
    document.head.appendChild(s);
  }
  loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
  loadScript('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');

  // Touches clavier
  var lp = $('l-pass');
  if (lp) lp.addEventListener('keydown', function(e){ if(e.key==='Enter') doLogin(); });
  var le = $('l-email');
  if (le) le.addEventListener('keydown', function(e){ if(e.key==='Enter') $('l-pass').focus(); });

  // Initialiser Firebase avant tout appel à firebase.auth()
  if (!firebase.apps.length) firebase.initializeApp(FB_CONFIG);
  db = firebase.firestore();

  // Gestion de session via Firebase Auth
  // onAuthStateChanged est appelé à chaque changement d'état (login, logout, expiration)
  firebase.auth().onAuthStateChanged(function(user) {
    if (user) {
      showApp();
    } else {
      setLoginLoading(false);
      showLogin();
    }
  });

  // Relier le bouton proprement (évite tout souci de timing)
  var btn = $('login-btn');
  if (btn) btn.onclick = doLogin;
  // Enter dans les modals catalogue
  var cli = $('cat-item-label');
  if (cli) cli.addEventListener('keydown', function(e){ if(e.key==='Enter') saveCatItem(); });
  var cgi = $('cat-group-name-input');
  if (cgi) cgi.addEventListener('keydown', function(e){ if(e.key==='Enter') confirmAddGroup(); });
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
  try {
    // Firebase est déjà initialisé dans DOMContentLoaded avant onAuthStateChanged
    // On s'assure juste que db est disponible
    if (!db) db = firebase.firestore();
    if (!window._storage) window._storage = firebase.storage();
    // Test de connexion Firestore
    db.collection('docs').limit(1).get()
      .then(function() { setSyncStatus(true, 'Firebase connecté'); })
      .catch(function(e) { setSyncStatus(false, 'Firestore inaccessible'); console.warn(e); });
  } catch(e) {
    setSyncStatus(false, 'Firebase non disponible');
    console.warn('Firebase init failed:', e);
  }
}

function setSyncStatus(ok, msg) {
  syncOk = ok;
  var dot = $('sync-dot');
  var lbl = $('sync-status');
  if (!dot || !lbl) return;
  dot.className = 'sync-dot ' + (ok ? 'ok' : 'err');
  lbl.textContent = msg;
  if (ok) {
    var last = $('sync-last');
    if (last) last.textContent = 'Sync ' + new Date().toLocaleTimeString('fr-FR', {hour:'2-digit',minute:'2-digit'});
  }
}

function setSyncLoading(msg) {
  var dot = $('sync-dot');
  var lbl = $('sync-status');
  if (dot) dot.className = 'sync-dot loading';
  if (lbl) lbl.textContent = msg || 'Synchronisation…';
}

// ── DOCS ────────────────────────────────────────────────────────────────────
function loadDocs() {
  return JSON.parse(localStorage.getItem('ar_docs') || '[]');
}

function saveDocs(arr) {
  localStorage.setItem('ar_docs', JSON.stringify(arr));
  // Sync Firebase en arrière-plan
  if (db && syncOk) {
    arr.forEach(function(doc) {
      db.collection('docs').doc(String(doc.id)).set(doc)
        .catch(function(e){ console.warn('Firebase save doc:', e); });
    });
  }
}

// Sync Firebase → localStorage (appelé au démarrage)
function syncFromFirebase(callback) {
  if (!db) { if (callback) callback(); return; }
  setSyncLoading('Chargement depuis Firebase…');
  db.collection('docs').orderBy('date','desc').get()
    .then(function(snap) {
      if (!snap.empty) {
        var docs = [];
        snap.forEach(function(d){ docs.push(d.data()); });
        localStorage.setItem('ar_docs', JSON.stringify(docs));
      }
      // Sync clients
      return db.collection('clients').get();
    })
    .then(function(snap) {
      if (snap && !snap.empty) {
        var clients = [];
        snap.forEach(function(d){ clients.push(d.data()); });
        localStorage.setItem('ar_clients', JSON.stringify(clients));
      }
      syncCatalogueFromFirebase();
      syncRdvDispoFromFirebase();
      syncRdvsFromFirebase();
      setSyncStatus(true, 'Firebase synchronisé');
      renderDash();
      renderCarnet();
      if (callback) callback();
    })
    .catch(function(e) {
      setSyncStatus(false, 'Sync échouée — données locales');
      console.warn('Firebase sync:', e);
      if (callback) callback();
    });
}

// Listener temps réel — met à jour si un autre appareil modifie
function startRealtimeSync() {
  if (!db || !syncOk) return;
  db.collection('docs').onSnapshot(function(snap) {
    var docs = [];
    snap.forEach(function(d){ docs.push(d.data()); });
    docs.sort(function(a,b){ return (b.id||0)-(a.id||0); });
    localStorage.setItem('ar_docs', JSON.stringify(docs));
    renderDash();
    if ($('t-liste') && $('t-liste').classList.contains('on')) renderListe();
    setSyncStatus(true, 'Synchronisé en temps réel');
  }, function(e){ console.warn('Realtime sync err:', e); });

  db.collection('clients').onSnapshot(function(snap) {
    var clients = [];
    snap.forEach(function(d){ clients.push(d.data()); });
    localStorage.setItem('ar_clients', JSON.stringify(clients));
    if ($('t-carnet') && $('t-carnet').classList.contains('on')) renderCarnet();
  }, function(e){ console.warn('Clients sync err:', e); });
}

// ── VÉHICULES MULTIPLES ──────────────────────────────────────────────────────
var vehRowId = 0;
function removeVehRow(btn) {
  var row = btn.parentElement && btn.parentElement.parentElement;
  if (row && row.classList.contains('veh-row')) row.remove();
}
function addVehicleRow(data) {
  data = data || {};
  var id = ++vehRowId;
  var vl = $('ac-veh-list');
  if (!vl) return;
  var div = document.createElement('div');
  div.className = 'veh-row';
  div.dataset.vehId = data.id || ('cv' + Date.now() + id);
  div._photos = (data.photos || []).slice();
  div._videos = (data.videos || []).slice();
  div.style.cssText = 'background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:6px';
  div.innerHTML =
    '<div style="display:flex;gap:6px;margin-bottom:6px">'
    + '<input class="vr-vm" type="text" placeholder="Marque" value="'+escHtml(data.vm)+'" style="flex:1;padding:7px 9px;background:var(--bg4);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:13px"/>'
    + '<input class="vr-vmo" type="text" placeholder="Modèle" value="'+escHtml(data.vmo)+'" style="flex:1.5;padding:7px 9px;background:var(--bg4);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:13px"/>'
    + '<button onclick="removeVehRow(this)" style="width:28px;height:32px;background:transparent;border:1px solid var(--border);border-radius:6px;color:var(--text-dim);cursor:pointer;font-size:16px;flex-shrink:0">×</button>'
    + '</div>'
    + '<div style="display:flex;gap:6px">'
    + '<input class="vr-vmot" type="text" placeholder="Motorisation" value="'+escHtml(data.vmot)+'" style="flex:2;padding:7px 9px;background:var(--bg4);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:13px"/>'
    + '<input class="vr-van" type="text" placeholder="Année" value="'+escHtml(data.van)+'" style="flex:0.8;padding:7px 9px;background:var(--bg4);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:13px"/>'
    + '<input class="vr-vim" type="text" placeholder="Immat" value="'+escHtml(data.vim)+'" style="flex:1.2;padding:7px 9px;background:var(--bg4);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:13px;text-transform:uppercase"/>'
    + '</div>'
    + '<textarea class="vr-notes" placeholder="Notes internes (état du véhicule, historique, remarques...)" style="width:100%;margin-top:6px;padding:7px 9px;background:var(--bg4);border:1px solid var(--border);border-radius:6px;color:var(--text);font-size:12.5px;font-family:inherit;resize:vertical;min-height:40px;box-sizing:border-box">'+escHtml(data.notes)+'</textarea>'
    + '<div class="veh-media vr-photo-list" style="margin-top:8px"></div>'
    + '<div style="margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">'
    + '<label class="veh-upload" style="font-size:11px;padding:6px 10px">📷 Ajouter des photos<input type="file" accept="image/*" multiple style="display:none" onchange="uploadClientVehPhotos(this)"/></label>'
    + '<span class="vr-photo-status" style="font-size:11px"></span>'
    + '</div>'
    + '<div class="vr-video-list" style="margin-top:8px"></div>'
    + '<div style="margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">'
    + '<label class="veh-upload" style="font-size:11px;padding:6px 10px">🎥 Ajouter une vidéo (4 Mo max)<input type="file" accept="video/mp4,video/quicktime" multiple style="display:none" onchange="uploadClientVehVideos(this)"/></label>'
    + '<span class="vr-video-status" style="font-size:11px"></span>'
    + '</div>';
  vl.appendChild(div);
  renderVehRowPhotos(div);
  renderVehRowVideos(div);
}

function renderVehRowPhotos(row) {
  var el = row.querySelector('.vr-photo-list');
  if (!el) return;
  var photos = row._photos || [];
  el.innerHTML = photos.map(function(p, i) {
    return '<div class="veh-thumb" style="background-image:url(\''+escHtml(p.url)+'\')">'
      + '<div class="veh-thumb-acts">'
        + '<button type="button" onclick="openClientVehPhoto(this,'+i+')" title="Ouvrir">⤢</button>'
        + '<button type="button" onclick="removeClientVehPhoto(this,'+i+')" title="Retirer">🗑</button>'
      + '</div></div>';
  }).join('');
}

function openClientVehPhoto(btn, i) {
  var row = btn.closest('.veh-row');
  if (row && row._photos[i]) window.open(row._photos[i].url, '_blank', 'noopener');
}

function removeClientVehPhoto(btn, i) {
  var row = btn.closest('.veh-row');
  if (!row) return;
  row._photos.splice(i, 1);
  renderVehRowPhotos(row);
}

// Envoi des photos d'un véhicule client vers Firebase Storage (même fonction
// Netlify que le module Parc auto — resizeImage/fileToBase64/UPLOAD_EXT/
// safeUploadName/uploadVehFile sont définis plus bas dans ce même script).
async function uploadClientVehPhotos(input) {
  var row = input.closest('.veh-row');
  var files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length || !row) return;
  var status = row.querySelector('.vr-photo-status');
  for (var i = 0; i < files.length; i++) {
    status.textContent = 'Envoi ' + (i + 1) + '/' + files.length + '…';
    status.style.color = 'var(--text-dim)';
    try {
      var img = await resizeImage(files[i], 1600);
      var ct  = img ? img.contentType : (files[i].type || '');
      if (!UPLOAD_EXT[ct]) throw new Error('Format non accepté : ' + (files[i].name || 'photo'));
      var b64  = img ? img.base64 : await fileToBase64(files[i]);
      var name = safeUploadName(files[i].name || 'photo', UPLOAD_EXT[ct]);
      var res = await uploadVehFile({
        fileBase64: b64, contentType: ct, kind: 'photo',
        vehiculeId: row.dataset.vehId, filename: name,
      });
      row._photos.push({ url: res.url, path: res.path, name: name });
      renderVehRowPhotos(row);
    } catch(e) {
      status.textContent = '✗ ' + e.message;
      status.style.color = 'var(--red)';
      return;
    }
  }
  status.textContent = '✓ ' + files.length + ' photo' + (files.length > 1 ? 's' : '') + ' ajoutée' + (files.length > 1 ? 's' : '');
  status.style.color = 'var(--green)';
}

// Formats vidéo acceptés par upload-vehicule, et taille max associée : la
// fonction Netlify reçoit le fichier encodé en base64 dans le corps JSON de
// la requête, plafonné à ~6 Mo par Netlify — d'où cette limite bien plus
// basse que pour un fichier stocké tel quel.
var UPLOAD_VIDEO_EXT = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
var MAX_VIDEO_UPLOAD_BYTES = 4 * 1024 * 1024;

function renderVehRowVideos(row) {
  var el = row.querySelector('.vr-video-list');
  if (!el) return;
  var videos = row._videos || [];
  if (!videos.length) { el.innerHTML = ''; return; }
  el.innerHTML = videos.map(function(v, i) {
    return '<div class="veh-doc">'
      + '<span>🎥</span>'
      + '<a href="' + escHtml(v.url) + '" target="_blank" rel="noopener">' + escHtml(v.name || 'vidéo') + '</a>'
      + '<button type="button" class="exp-del" onclick="removeClientVehVideo(this,' + i + ')" title="Retirer">×</button>'
      + '</div>';
  }).join('');
}

function removeClientVehVideo(btn, i) {
  var row = btn.closest('.veh-row');
  if (!row) return;
  row._videos.splice(i, 1);
  renderVehRowVideos(row);
}

async function uploadClientVehVideos(input) {
  var row = input.closest('.veh-row');
  var files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length || !row) return;
  var status = row.querySelector('.vr-video-status');
  for (var i = 0; i < files.length; i++) {
    status.textContent = 'Envoi ' + (i + 1) + '/' + files.length + '…';
    status.style.color = 'var(--text-dim)';
    try {
      var ct = files[i].type || '';
      if (!UPLOAD_VIDEO_EXT[ct]) throw new Error('Format non accepté : ' + (files[i].name || 'vidéo') + ' (MP4 ou MOV uniquement)');
      if (files[i].size > MAX_VIDEO_UPLOAD_BYTES) throw new Error((files[i].name || 'Vidéo') + ' dépasse 4 Mo — raccourcis le clip ou compresse-le avant envoi');
      var name = safeUploadName(files[i].name || 'video', UPLOAD_VIDEO_EXT[ct]);
      var res = await uploadVehFile({
        fileBase64: await fileToBase64(files[i]), contentType: ct, kind: 'video',
        vehiculeId: row.dataset.vehId, filename: name,
      });
      row._videos.push({ url: res.url, path: res.path, name: name });
      renderVehRowVideos(row);
    } catch(e) {
      status.textContent = '✗ ' + e.message;
      status.style.color = 'var(--red)';
      return;
    }
  }
  status.textContent = '✓ ' + files.length + ' vidéo' + (files.length > 1 ? 's' : '') + ' ajoutée' + (files.length > 1 ? 's' : '');
  status.style.color = 'var(--green)';
}

// ── Fichiers rattachés directement à la fiche client (hors véhicule) ────────
// acDocs reflète le formulaire ouvert ; acDraftId identifie le dossier de
// stockage Firebase (id du client existant, ou un id généré à l'ouverture du
// formulaire pour un nouveau client — repris comme id définitif à l'enregistrement
// pour que les fichiers déjà envoyés restent associés au bon client).
var acDocs = [];
var acDraftId = null;

function renderAcDocs() {
  var el = $('ac-doc-list');
  if (!el) return;
  if (!acDocs.length) {
    el.innerHTML = '<div style="color:var(--text-muted);font-size:12px">Aucun fichier.</div>';
    return;
  }
  el.innerHTML = acDocs.map(function(d, i) {
    return '<div class="veh-doc">'
      + '<span>' + (String(d.name||'').toLowerCase().endsWith('.pdf') ? '📄' : '🖼️') + '</span>'
      + '<a href="' + escHtml(d.url) + '" target="_blank" rel="noopener">' + escHtml(d.name || 'fichier') + '</a>'
      + '<span style="color:var(--text-muted);font-size:11px">' + escHtml(CLIENT_DOC_TYPES[d.type] || 'Autre') + '</span>'
      + '<button type="button" class="exp-del" onclick="removeAcDoc(' + i + ')" title="Retirer">×</button>'
      + '</div>';
  }).join('');
}

function removeAcDoc(i) {
  acDocs.splice(i, 1);
  renderAcDocs();
}

async function uploadClientDocs(input) {
  var files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length) return;
  var status = $('ac-doc-status');
  var type = $('ac-doc-type').value;

  for (var i = 0; i < files.length; i++) {
    status.textContent = 'Envoi ' + (i + 1) + '/' + files.length + '…';
    status.style.color = 'var(--text-dim)';
    try {
      var prep = await prepareDocUpload(files[i]);
      var ct   = prep.contentType;
      var name = safeUploadName(files[i].name || 'fichier', UPLOAD_EXT[ct]);
      var res = await uploadVehFile({
        fileBase64: prep.base64,
        contentType: ct,
        kind: 'document',
        entity: 'client',
        vehiculeId: String(acDraftId),
        filename: name,
      });
      acDocs.push({ url: res.url, path: res.path, name: name, type: type });
      renderAcDocs();
    } catch(e) {
      status.textContent = '✗ ' + e.message;
      status.style.color = 'var(--red)';
      return;
    }
  }
  status.textContent = '✓ ' + files.length + ' fichier' + (files.length > 1 ? 's' : '') + ' ajouté' + (files.length > 1 ? 's' : '');
  status.style.color = 'var(--green)';
}

// Ouvrir le sélecteur de véhicule pour un client dans le formulaire devis
function openVehSelect(clientId) {
  var cl = loadClients().find(function(cl){ return cl.id === clientId; });
  if (!cl) return;
  var vehs = cl.vehs && cl.vehs.length ? cl.vehs
    : (cl.vm ? [{vm:cl.vm,vmo:cl.vmo||'',vmot:cl.vmot||'',van:cl.van||'',vim:cl.vim||''}] : []);
  if (vehs.length === 0) return;
  if (vehs.length === 1) { applyVehicle(vehs[0]); return; }
  // Plusieurs véhicules → afficher le sélecteur
  var list = $('veh-select-list');
  list.innerHTML = vehs.map(function(v, i) {
    var label = [v.vm,v.vmo,v.vmot,v.van?'('+v.van+')':''].filter(Boolean).join(' ');
    return '<div class="veh-item" onclick="applyVehicle('+JSON.stringify(v).replace(/"/g,'&quot;')+')">'
      + '<div class="veh-item-info">'
        + '<div class="veh-item-name">'+escHtml(label)+'</div>'
        + (v.vim ? '<div class="veh-item-sub">'+escHtml(v.vim.toUpperCase())+'</div>' : '')
      + '</div>'
      + '<span style="color:var(--blue);font-size:18px">→</span>'
      + '</div>';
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
}

// ── CLIENTS ─────────────────────────────────────────────────────────────────
function loadClients() {
  return JSON.parse(localStorage.getItem('ar_clients') || '[]');
}

function saveClients(arr) {
  localStorage.setItem('ar_clients', JSON.stringify(arr));
  if (db && syncOk) {
    arr.forEach(function(cl) {
      db.collection('clients').doc(String(cl.id)).set(cl)
        .catch(function(e){ console.warn('Firebase save client:', e); });
    });
  }
}

function deleteDocFirebase(docId) {
  if (db && syncOk) {
    db.collection('docs').doc(String(docId)).delete()
      .catch(function(e){ console.warn('Firebase delete:', e); });
  }
}

function deleteClientFirebase(clientId) {
  if (db && syncOk) {
    db.collection('clients').doc(String(clientId)).delete()
      .catch(function(e){ console.warn('Firebase delete client:', e); });
  }
}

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
  // Sync Firebase
  if (db && syncOk) {
    db.collection('config').doc('catalogue').set({ cat: cat })
      .catch(function(e){ console.warn('Firebase cat save:', e); });
  }
}

// CAT actif (rechargé à chaque renderLines)
var CAT = loadCat();

function reloadCat() {
  CAT = loadCat();
}


// Gains automatiques par mot-clé
// getGains — récupère les gains directement depuis le catalogue dynamique
function getGains(lines) {
  var cat = loadCat();
  var set = new Set();
  lines.forEach(function(l) {
    if (!l.label) return;
    // Cherche la prestation exacte dans le catalogue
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
  { key: 'tcu', titre: 'Reprogrammation boîte de vitesses (TCU)', match: /\btcu\b|reprog\w*\s+(de\s+)?(la\s+)?boite/,
    realise: ['Diagnostic boîte et contrôle des adaptations', 'Sauvegarde du logiciel d\'origine', 'Recalibrage (passages, limiteurs de couple, pressions)', 'Essai routier'],
    inclus: ['Retour à l\'origine gratuit 2 ans'],
    garantie: ['2 ans sur le logiciel installé'] },
  { key: 'origine', titre: 'Retour à l\'origine', match: /retour\s+a\s+l.?origine|fichier\s+constructeur|remise\s+(au|en)\s+(stock|origine)/,
    realise: ['Réécriture du fichier constructeur', 'Effacement des défauts et contrôle'],
    inclus: ['Offert si reprogrammation AREPROG sous garantie'],
    garantie: ['Logiciel constructeur d\'origine restauré'] },
  { key: 'egr', titre: 'Désactivation EGR', match: /\begr\b/, decharge: true,
    realise: ['Contrôle de la vanne et lecture des défauts', 'Sauvegarde du fichier d\'origine', 'Désactivation logicielle (vanne laissée en place)', 'Effacement des défauts et essai'],
    inclus: ['Aucune modification physique', 'Retour à l\'origine possible'],
    garantie: ['2 ans : pas de voyant ni mode dégradé lié à l\'EGR'] },
  { key: 'fap', titre: 'Désactivation FAP / DPF', match: /\bfap\b|\bdpf\b/, decharge: true,
    realise: ['Contrôle colmatage et capteurs de pression', 'Sauvegarde du fichier d\'origine', 'Désactivation logicielle de la gestion FAP', 'Effacement des défauts et essai'],
    inclus: ['Diagnostic du système', 'Retrait physique du filtre seulement si indiqué au document'],
    garantie: ['2 ans : pas de voyant ni mode dégradé lié au FAP'] },
  { key: 'adblue', titre: 'Désactivation AdBlue / SCR', match: /adblue|\bscr\b/, decharge: true,
    realise: ['Lecture des défauts AdBlue / SCR', 'Sauvegarde du fichier d\'origine', 'Désactivation logicielle de la gestion SCR', 'Effacement des défauts et essai'],
    inclus: ['Aucune modification physique', 'Retour à l\'origine possible'],
    garantie: ['2 ans : pas de compte à rebours ni blocage démarrage'] },
  { key: 'swirl', titre: 'Désactivation volets d\'admission (Swirl)', match: /swirl|volets?\s+d.?admission/,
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
  { key: 'options', titre: 'Options logicielles', match: /pop\s*(&|and|et)?\s*bang|popcorn|dsg\s*farts|crepitement|launch\s*control|octane|exhaust\s*flaps|clapets|start\s*(&|and|et)?\s*stop|vmax|driving\s*mode|sport\s*display/,
    realise: ['Sauvegarde du fichier d\'origine', 'Activation de la fonction demandée', 'Essai et validation'],
    inclus: ['Réglage selon préférences', 'Retour à l\'origine possible'],
    garantie: ['2 ans sur le logiciel installé', 'Effets sonores : sollicitent davantage l\'échappement'] },
];

var DECHARGE_TEXTE = 'Prestation(s) de désactivation (EGR / FAP / AdBlue) : le client déclare avoir été informé que la désactivation d\'un dispositif antipollution rend le véhicule non conforme à son homologation pour la circulation sur la voie publique. Cette prestation est réalisée à sa demande, pour un usage hors voie publique (circuit, compétition, export). Le client en assume seul l\'utilisation et les conséquences réglementaires, et dégage AREPROG de toute responsabilité à ce titre.';

function _normLabel(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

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
    var matched = PRESTA_FICHES.filter(function(f) { return f.match.test(norm); });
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
  '4 – Aucun acompte n\'est demandé pour les interventions standard : le règlement intervient après l\'intervention et la validation des résultats. Un acompte peut être demandé pour les prestations sur mesure ou nécessitant une commande de pièces ; il est alors indiqué sur le devis.',
  '5 – Les gains de puissance, de couple et de consommation communiqués sont des estimations constatées sur des motorisations similaires. Les résultats réels dépendent de l\'état du moteur, de son entretien et du carburant utilisé. AREPROG s\'engage sur une amélioration mesurable et perceptible ; à défaut, un ajustement ou un retour au fichier d\'origine est réalisé sans frais. Le fichier d\'origine du calculateur est sauvegardé avant toute modification et conservé par AREPROG.',
  '## II – Garanties',
  '### A – Garantie contractuelle AREPROG',
  '1 – Indépendamment de la garantie contractuelle, AREPROG reste tenu, le cas échéant, de la garantie légale de conformité (articles L.217-3 à L.217-20 et L.224-25-1 à L.224-25-31 du Code de la consommation) et de la garantie des vices cachés (articles 1641 à 1649 et 2232 du Code civil).',
  '2 – Durée : la garantie contractuelle est de deux (2) ans à compter de la date d\'intervention indiquée sur la facture, sans limitation de kilométrage.',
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
  '• La garantie légale de conformité donne au consommateur droit à la réparation ou au remplacement du bien (ou à la mise en conformité du contenu numérique) dans un délai de trente jours suivant sa demande, sans frais et sans inconvénient majeur pour lui. Si le bien est réparé dans ce cadre, le consommateur bénéficie d\'une extension de six mois de la garantie initiale.',
  '• Le consommateur peut obtenir une réduction du prix ou mettre fin au contrat contre remboursement intégral si le professionnel refuse la mise en conformité, si celle-ci intervient après trente jours ou occasionne un inconvénient majeur, si la non-conformité persiste, ou si le défaut est si grave qu\'il justifie une réduction de prix ou la résolution immédiate. La résolution est exclue si le défaut de conformité est mineur.',
  '• Toute période d\'immobilisation du bien en vue de sa réparation suspend la garantie qui restait à courir jusqu\'à la délivrance du bien remis en état.',
  '• Ces droits résultent de l\'application des articles L.217-1 à L.217-32 et L.224-25-1 à L.224-25-31 du Code de la consommation. Le professionnel qui fait obstacle de mauvaise foi à la mise en œuvre de la garantie légale de conformité encourt une amende civile d\'un montant maximal de 300 000 euros, qui peut être porté jusqu\'à 10 % du chiffre d\'affaires moyen annuel (articles L.241-5 et L.242-18-1 du Code de la consommation).',
  '• Le consommateur bénéficie également de la garantie légale des vices cachés en application des articles 1641 à 1649 du Code civil, pendant une durée de deux ans à compter de la découverte du défaut. Cette garantie donne droit à une réduction de prix si le bien est conservé, ou à un remboursement intégral contre restitution du bien.',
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
    + '<div class="d-annexe-gar">✓ Garantie AREPROG 2 ans sur chaque prestation, sans limite de kilométrage — fichier d\'origine conservé, retour à l\'origine gratuit'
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
          ? '<div class="d-accord-ok">✓ Accord du client enregistré' + (ac.date ? ' le ' + fmtDate(ac.date) : '') + (ac.mode ? ' — ' + escHtml(ac.mode) : '') + '</div>'
          : '<div class="d-sign"><div>Lu et approuvé — Date :</div><div>Signature du client :</div></div>')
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

// ============================================================
//  HELPERS
// ============================================================
function fmt(n) { return n.toFixed(2).replace('.', ',') + ' \u20ac'; }
function fmtDate(d) {
  if (!d) return '\u2014';
  const [y,m,j] = d.split('-');
  return j + '/' + m + '/' + y;
}
function today() { return new Date().toISOString().split('T')[0]; }
function plusDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().split('T')[0];
}
function genNum(prefix) {
  const y = new Date().getFullYear();
  const cnt = loadDocs().filter(d => d.num && d.num.startsWith(prefix + '-' + y)).length;
  return prefix + '-' + y + '-' + String(cnt + 1).padStart(3, '0');
}

// ============================================================
//  TABS
// ============================================================

// ============================================================
//  FORM STATE
// ============================================================
var lines = [];
var editId = null;
var loadedType = null;
var loadedNum = null;

function initApp() {
  resetForm(false);
  fillTplForm(loadTemplate());
  renderDash();
  renderCarnet();
  syncNav();
  initKeyboardShortcuts();
  // Firebase
  initFirebase();
  setTimeout(function() {
    syncFromFirebase(function() {
      startRealtimeSync();
      syncTemplateToFirebase();
      ouvrirEnvoiDepuisUrl();
      ouvrirOngletDepuisUrl();
      pushVerifier();
      syncRdvsFromFirebase();
      syncVehiculesFromFirebase();
      setTimeout(function() {
        startRdvsRealtimeSync();
        startVehiculesRealtimeSync();
        seedVehiculesOnce();
      }, 1000);
    });
  }, 500);
  // Vérifier rappels agenda
  setTimeout(checkTodayNotifs, 2000);
  // Vérifier si un brouillon existe
  setTimeout(checkAndRestoreDraft, 500);
  // Compter les demandes web en attente pour la pastille de l'onglet, sans
  // attendre que l'onglet soit ouvert.
  setTimeout(renderDemandes, 1500);
}

function resetForm(goToForm) {
  editId = null;
  _demandeActuelle = null;
  _complementActuel = null;
  _rdvActuel = null;
  loadedType = 'devis';
  loadedNum = null;
  lines = [];
  $('f-type').value = 'devis';
  $('f-num').value = genNum('DEV');
  $('f-date').value = today();
  $('f-ech').value = plusDays(30);
  $('f-statut').value = 'créé';
  ['f-cnom','f-cadr','f-cville','f-ctel','f-cemail','f-csiret','f-ctva','f-vm','f-vmo','f-vmot','f-van','f-vim','f-vkm','f-nint'].forEach(function(i) { $(i).value = ''; });
  if ($('f-cnom-results')) { $('f-cnom-results').style.display = 'none'; $('f-cnom-results').innerHTML = ''; }
  $('f-tva').value = String(TVA_RATE);
  applyRemiseGlobaleFromDoc(null);
  $('f-notes').value = 'Prestation réalisée en atelier. Garantie 2 ans. Reprogrammation 100% réversible. Paiement à réception. Devis valable 30 jours.';
  $('form-h').textContent = 'Nouveau devis';
  if ($('form-facturer-btn')) $('form-facturer-btn').style.display = 'none';
  currentGains = null;
  currentAcompte = null;
  currentPaiements = [];
  renderGainsBar();
  if ($('f-gains')) { $('f-gains').value = ''; previewGainsBadge(); }
  resetDeclaration();
  setAccordUsage(null);
  addLine();
  if (goToForm) showTab('form');
}

function newDoc() { resetForm(true); }

// Accord du client sur la mention d'usage des désactivations (annexe du document)
function getAccordUsage() {
  if (!$('f-accord') || !$('f-accord').checked) return null;
  return { ok: true, mode: $('f-accord-mode').value, date: $('f-accord-date').value || today() };
}
function setAccordUsage(ac) {
  if (!$('f-accord')) return;
  $('f-accord').checked = !!(ac && ac.ok);
  $('f-accord-mode').value = (ac && ac.mode) || 'sur place';
  $('f-accord-date').value = (ac && ac.date) || '';
}
function onAccordChange() {
  if ($('f-accord').checked && !$('f-accord-date').value) $('f-accord-date').value = today();
  onFormChange();
}

function onTypeChange() {
  var t = $('f-type').value;
  var labels = { devis: ['Modifier le devis', 'Nouveau devis'], facture: ['Modifier la facture', 'Nouvelle facture'], ordre: ['Modifier l\'ordre de réparation', 'Nouvel ordre de réparation'] };
  var l = labels[t] || labels['devis'];
  $('form-h').textContent = editId ? l[0] : l[1];
  if (!editId) {
    $('f-num').value = genNum(t === 'devis' ? 'DEV' : t === 'ordre' ? 'ODR' : 'FAC');
  } else if (t !== loadedType) {
    // Changement de type d'un document existant (ex: devis → facture) : nouveau numéro dans la série du nouveau type
    $('f-num').value = genNum(t === 'devis' ? 'DEV' : t === 'ordre' ? 'ODR' : 'FAC');
  } else {
    // Retour au type d'origine : on restaure le numéro d'origine du document
    $('f-num').value = loadedNum;
  }
  var odrFields = document.getElementById('odr-fields');
  if (odrFields) odrFields.style.display = t === 'ordre' ? '' : 'none';
  var facturerBtn = $('form-facturer-btn');
  if (facturerBtn) facturerBtn.style.display = (editId && t === 'devis') ? '' : 'none';
  var echLabel = document.querySelector('label[for="f-ech"]') || (function(){ var el = $('f-ech'); return el ? el.previousElementSibling : null; })();
  var echRow = $('f-ech') ? $('f-ech').closest ? $('f-ech').closest('.fr') : null : null;
  if (echRow) { var lbl = echRow.querySelector('label'); if (lbl) lbl.textContent = t === 'ordre' ? 'Date prévue de restitution' : (t === 'devis' ? 'Validité / Échéance' : 'Validité / Échéance'); }
}

// ============================================================
//  LINES
// ============================================================
function buildSuggestions(query) {
  var q = query.trim().toLowerCase();
  if (!q) return [];
  var results = [], seen = {};
  var cat = loadCat();
  cat.forEach(function(group) {
    group.items.forEach(function(it) {
      var matches = it.l.toLowerCase().indexOf(q) !== -1 || (it.ref && it.ref.toLowerCase().indexOf(q) !== -1);
      if (matches && !seen[it.l]) {
        seen[it.l] = true;
        results.push({ label: it.l, price: it.p || 0, group: group.g, ref: it.ref || '', desc: it.desc || '', type: it.type || 'service' });
      }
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
  var activeIdx = -1;

  function getItems() { return drop.querySelectorAll('.ac-item'); }
  function setActive(idx) {
    var items = getItems();
    items.forEach(function(el, i) { el.classList.toggle('active', i === idx); });
    activeIdx = idx;
  }
  function showDrop(suggestions) {
    drop.innerHTML = '';
    if (!suggestions.length) { drop.classList.remove('open'); return; }
    var lastGroup = null;
    suggestions.forEach(function(s) {
      if (s.group !== lastGroup) {
        var sep = document.createElement('div');
        sep.className = 'ac-sep';
        sep.textContent = s.group;
        drop.appendChild(sep);
        lastGroup = s.group;
      }
      var item = document.createElement('div');
      item.className = 'ac-item';
      var main = document.createElement('div');
      main.className = 'ac-main';
      var lbl = document.createElement('span');
      lbl.textContent = s.label;
      main.appendChild(lbl);
      if (s.ref) {
        var refEl = document.createElement('span');
        refEl.className = 'ac-ref';
        refEl.textContent = 'R\u00e9f. ' + s.ref;
        main.appendChild(refEl);
      }
      var pr = document.createElement('span');
      pr.className = 'ac-price';
      pr.textContent = s.price > 0 ? s.price.toFixed(2) + '\u00a0\u20ac' : '';
      item.appendChild(main);
      item.appendChild(pr);
      (function(suggestion) {
        item.addEventListener('mousedown', function(e) {
          e.preventDefault();
          selectSuggestion(suggestion);
        });
      })(s);
      drop.appendChild(item);
    });
    activeIdx = -1;
    drop.classList.add('open');
  }
  function hideDrop() { drop.classList.remove('open'); activeIdx = -1; }
  function selectSuggestion(s) {
    var line = lines.find(function(l) { return l.id === lid; });
    if (!line) return;
    line.label = s.label;
    line.pu = s.price || 0;
    line.ref = s.ref || '';
    line.desc = s.desc || '';
    inputEl.value = field === 'ref' ? line.ref : line.label;
    hideDrop();
    var wrapperEl = inputEl.closest('.line-item');
    if (wrapperEl) {
      var puInp = wrapperEl.querySelector('.lf-pu input');
      if (puInp) puInp.value = line.pu.toFixed(2);
      var ltVal = wrapperEl.querySelector('.lt-val');
      if (ltVal && !line.offert) ltVal.textContent = lineNetHT(line).toFixed(2) + '\u00a0\u20ac';
      var ltValTtc = wrapperEl.querySelector('.lt-val-ttc');
      if (ltValTtc && !line.offert) ltValTtc.textContent = lineNetTTC(line).toFixed(2) + '\u00a0\u20ac';
      var labelInp = wrapperEl.querySelector('.line-label-input');
      if (labelInp && labelInp !== inputEl) labelInp.value = line.label;
      var refInp = wrapperEl.querySelector('.line-ref');
      if (refInp && refInp !== inputEl) refInp.value = line.ref;
      var descInp = wrapperEl.querySelector('.line-desc');
      if (descInp) descInp.value = line.desc;
    }
    calcTotaux();
    onFormChange();
  }
  inputEl.addEventListener('input', function() {
    var line = lines.find(function(l) { return l.id === lid; });
    if (line) { line[field] = inputEl.value; onFormChange(); }
    if (inputEl.value.length >= 1) {
      showDrop(buildSuggestions(inputEl.value));
    } else {
      hideDrop();
    }
  });
  inputEl.addEventListener('keydown', function(e) {
    var items = getItems();
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(Math.min(activeIdx + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(Math.max(activeIdx - 1, 0)); }
    else if (e.key === 'Enter' && activeIdx >= 0 && items[activeIdx]) { e.preventDefault(); items[activeIdx].dispatchEvent(new MouseEvent('mousedown')); }
    else if (e.key === 'Escape' || e.key === 'Tab') { hideDrop(); }
  });
  inputEl.addEventListener('blur', function() { hideDrop(); });
}

function addLine(data) {
  data = data || {};
  lines.push({ id: Date.now() + Math.random(), label: data.label || '', qte: data.qte || 1, pu: data.pu || 0, desc: data.desc || '', ref: data.ref || '', remise: data.remise || 0, remiseType: data.remiseType === 'eur' ? 'eur' : 'pct', offert: !!data.offert, aValider: !!data.aValider });
  renderLines();
}

function removeLine(lid) {
  lines = lines.filter(function(l) { return l.id !== lid; });
  renderLines();
  calcTotaux();
}

// Génère des lignes de devis à partir d'un message libre, via la fonction
// Netlify devis-ia (Claude) : reprend le tarif exact du catalogue AREPROG
// pour les prestations reconnues, et propose une estimation « à valider »
// pour tout le reste (pièces, main d'œuvre...).
async function genererDevisIA() {
  var msgEl = $('ia-message');
  var msg = (msgEl.value || '').trim();
  if (!msg) { alert('Décris le besoin ou colle le message du client.'); return; }
  var btn = $('ia-devis-btn'), statusEl = $('ia-devis-status');
  btn.disabled = true; btn.textContent = '⏳ Génération…';
  statusEl.textContent = ''; statusEl.style.color = 'var(--text-muted)';
  try {
    var res = await authedFetch('/.netlify/functions/devis-ia', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: msg })
    });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Échec de la génération.');

    lines = lines.filter(function(l) { return l.label || l.pu; }); // ligne vide d'un nouveau devis
    (data.lignes || []).forEach(function(l) {
      addLine({ label: l.label, qte: l.qte, pu: l.pu, ref: l.ref || '', desc: l.desc || '', aValider: !!l.aValider });
    });

    // Coordonnées et véhicule lus dans le message : on complète, sans écraser une saisie.
    var c = data.client || {}, v = data.vehicule || {};
    [['f-cnom', c.nom], ['f-ctel', c.telephone], ['f-cemail', c.email], ['f-cadr', c.adresse], ['f-cville', c.ville],
     ['f-vm', v.marque], ['f-vmo', v.modele], ['f-vmot', v.motorisation], ['f-van', v.annee], ['f-vim', v.immatriculation], ['f-vkm', v.kilometrage]]
      .forEach(function(x) { if (x[1] && !$(x[0]).value) $(x[0]).value = x[1]; });

    var nb = (data.lignes || []).length;
    var nbAValider = (data.lignes || []).filter(function(l){ return l.aValider; }).length;
    if (!nb) {
      statusEl.textContent = data.warning || "Aucune ligne identifiée dans ce message.";
      statusEl.style.color = '#dc2626';
    } else {
      statusEl.textContent = nb + ' ligne(s) ajoutée(s)' + (nbAValider ? ' — ' + nbAValider + ' à vérifier' : '');
      statusEl.style.color = 'var(--green)';
    }
    onFormChange();
  } catch (e) {
    statusEl.textContent = e.message || 'Erreur';
    statusEl.style.color = '#dc2626';
  } finally {
    btn.disabled = false; btn.textContent = '✨ Générer les lignes';
  }
}

function renderLines() {
  var c = $('lines');
  c.innerHTML = '';
  lines.forEach(function(line) {
    var wrapper = document.createElement('div');
    wrapper.className = 'line-item';

    var div = document.createElement('div');
    div.className = 'line-row';
    div.dataset.lid = line.id;
    var isOffert = line.offert || false;
    var total = isOffert ? 'Offert' : lineNetHT(line).toFixed(2) + ' \u20ac';
    var totalTtc = isOffert ? 'Offert' : lineNetTTC(line).toFixed(2) + ' \u20ac';
    var disabledAttr = isOffert ? ' disabled' : '';
    var rType = line.remiseType === 'eur' ? 'eur' : 'pct';
    var rVal = parseFloat(line.remise) || 0;
    div.innerHTML =
      '<input type="text" class="line-label-input" placeholder="D\u00e9signation\u2026" value="' + (line.label || '').replace(/"/g,'&quot;') + '" autocomplete="off" autocorrect="off" spellcheck="false"/>' +
      '<div class="lf lf-qte"><span class="lf-lbl">Qt\u00e9</span><input type="number" min="1" step="1" value="' + line.qte + '" onchange="lineField(this,' + line.id + ',\'qte\')"' + disabledAttr + '/></div>' +
      '<div class="lf lf-pu"><span class="lf-lbl">PU\u00a0HT</span><input type="number" min="0" step="0.01" value="' + line.pu.toFixed(2) + '" onchange="lineField(this,' + line.id + ',\'pu\')"' + (isOffert ? ' style="opacity:.4"' : '') + disabledAttr + '/></div>' +
      '<div class="lf lf-remise"><span class="lf-lbl">Remise</span><div class="lf-remise-controls">' +
        '<input type="number" min="0" step="0.01" value="' + (rVal ? rVal : '') + '" placeholder="0" onchange="lineRemise(this,' + line.id + ')"' + (isOffert ? ' style="opacity:.4"' : '') + disabledAttr + ' title="Remise sur cette ligne"/>' +
        '<select onchange="lineRemiseType(this,' + line.id + ')"' + disabledAttr + ' title="Type de remise (% ou \u20ac)">' +
          '<option value="pct"' + (rType === 'pct' ? ' selected' : '') + '>%</option>' +
          '<option value="eur"' + (rType === 'eur' ? ' selected' : '') + '>\u20ac</option>' +
        '</select>' +
      '</div></div>' +
      '<label class="lf lf-offert" title="Offert"><span class="lf-lbl">Offert</span><input type="checkbox"' + (isOffert ? ' checked' : '') + ' onchange="lineOffert(this,' + line.id + ')" style="width:18px;height:18px;accent-color:var(--green);cursor:pointer"/></label>' +
      '<div class="lt"><span class="lf-lbl">Total HT</span><span class="lt-val" style="color:' + (isOffert ? 'var(--green)' : '') + '">' + total + '</span></div>' +
      '<div class="lt lt-ttc"><span class="lf-lbl">Total TTC</span><span class="lt-val-ttc" style="color:' + (isOffert ? 'var(--green)' : '') + '">' + totalTtc + '</span></div>' +
      '<button class="rm-line" onclick="removeLine(' + line.id + ')" title="Supprimer">\xd7</button>';

    var labelInput = div.querySelector('.line-label-input');
    (function(id) { initLineAutocomplete(labelInput, id); })(line.id);

    var descInput = document.createElement('input');
    descInput.type = 'text';
    descInput.className = 'line-desc';
    descInput.placeholder = 'Description (optionnel)';
    descInput.value = line.desc || '';
    (function(id) {
      descInput.addEventListener('input', function() { lineDesc(this, id); });
    })(line.id);

    var refInput = document.createElement('input');
    refInput.type = 'text';
    refInput.className = 'line-ref';
    refInput.placeholder = 'Réf. (optionnel)';
    refInput.value = line.ref || '';

    var descWrap = document.createElement('div');
    descWrap.className = 'line-desc-wrap';
    descWrap.appendChild(refInput);
    descWrap.appendChild(descInput);

    (function(id) { initLineAutocomplete(refInput, id, 'ref'); })(line.id);

    wrapper.appendChild(div);
    wrapper.appendChild(descWrap);
    c.appendChild(wrapper);
  });
  calcTotaux();
}

function lineOffert(chk, lid) {
  var line = lines.find(function(l){ return l.id === lid; });
  if (!line) return;
  line.offert = chk.checked;
  renderLines();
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
function lineNetTTC(l) { return lineNetHT(l) * (1 + curTvaRate()); }

function refreshLineRowTotal(rowEl, line) {
  if (!rowEl) return;
  var v = rowEl.querySelector('.lt-val');
  if (v) v.textContent = line.offert ? 'Offert' : lineNetHT(line).toFixed(2) + '\u00a0\u20ac';
  var vt = rowEl.querySelector('.lt-val-ttc');
  if (vt) vt.textContent = line.offert ? 'Offert' : lineNetTTC(line).toFixed(2) + '\u00a0\u20ac';
}

function lineField(inp, lid, field) {
  var line = lines.find(function(l) { return l.id === lid; });
  if (!line) return;
  line[field] = parseFloat(inp.value) || 0;
  refreshLineRowTotal(inp.closest('.line-row'), line);
  calcTotaux();
  onFormChange();
}

function lineRemise(inp, lid) {
  var line = lines.find(function(l) { return l.id === lid; });
  if (!line) return;
  line.remise = Math.max(0, parseFloat(inp.value) || 0);
  refreshLineRowTotal(inp.closest('.line-row'), line);
  calcTotaux();
  onFormChange();
}

function lineRemiseType(sel, lid) {
  var line = lines.find(function(l) { return l.id === lid; });
  if (!line) return;
  line.remiseType = sel.value === 'eur' ? 'eur' : 'pct';
  refreshLineRowTotal(sel.closest('.line-row'), line);
  calcTotaux();
  onFormChange();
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
  var line = lines.find(function(l) { return l.id === lid; });
  if (!line) return;
  line.desc = inp.value;
  onFormChange();
}

// ============================================================
//  ACOMPTE
// ============================================================
var currentAcompte = null;

function openAcompteModal() {
  var doc = buildObj();
  var ttc = doc.ttc || 0;
  $('acomp-ttc').textContent = fmt(ttc);
  var savedPct = (currentAcompte && currentAcompte.pct) ? currentAcompte.pct : 30;
  var savedMontant = (currentAcompte && currentAcompte.montant) ? currentAcompte.montant : Math.round(ttc * savedPct / 100 * 100) / 100;
  $('acomp-pct').value = savedPct;
  $('acomp-montant').value = savedMontant.toFixed(2);
  $('acomp-date').value = (currentAcompte && currentAcompte.date) ? currentAcompte.date : today();
  if (currentAcompte && currentAcompte.mode) $('acomp-mode').value = currentAcompte.mode;
  _acompTtc = ttc;
  updateAcompSolde(ttc, savedMontant);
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
  var ac = _getAcompteData();
  $('preview').innerHTML = renderAcompteHTML(doc, ac);
  $('modal').classList.add('open');
  resetMobilePrint();
  fitPreview();
  $('modal').dataset.printTitle = 'AREPROG_Acompte_' + (doc.num || 'doc').replace(/[^a-zA-Z0-9_-]/g,'-') + '_' + (doc.cn || 'client').replace(/\s+/g,'-');
}

function validerAcompteRecu() {
  var ac = _getAcompteData();
  if (!ac.montant) { alert('Saisissez un montant d\'acompte.'); return; }
  currentAcompte = ac;
  var doc = buildObj();
  if (!doc.cn) { alert('Renseignez le nom du client avant d\'enregistrer.'); return; }
  var docs = loadDocs();
  if (editId) {
    var i = docs.findIndex(function(d) { return d.id === editId; });
    if (i >= 0) docs[i] = doc; else docs.unshift(doc);
  } else { docs.unshift(doc); editId = doc.id; }
  saveDocs(docs);
  closeAcompteModal();
  renderDash();
  showNotifBanner('\ud83d\udcb6', 'Acompte enregistré', fmt(ac.montant) + ' — ' + ac.mode);
  previewAcomptePDF();
}

function renderAcompteHTML(doc, ac) {
  var tpl = loadTemplate();
  var accentColor = sanitizeCssColor(tpl.color || '#1E90FF');
  var vehStr = [escHtml(doc.vm||''), escHtml(doc.vmo||''), escHtml(doc.vmot||''), doc.van?'('+escHtml(doc.van)+')':''].filter(Boolean).join(' ');
  var linesHTML = (doc.lines||[]).filter(function(l){return !l.offert;}).map(function(l){
    var rVal = parseFloat(l.remise) || 0;
    var remStr = rVal > 0
      ? (l.remiseType === 'eur' ? '\u2212 '+rVal.toFixed(2)+'\u00a0\u20ac' : '\u2212 '+(Math.round(rVal*100)/100).toString().replace('.',',')+'\u00a0%')
      : '<span style="color:#bbb">\u2014</span>';
    return '<tr><td>'+escHtml(l.label||'—')+'</td><td style="text-align:center">'+(l.qte!=null?l.qte:1)+'</td><td style="text-align:right">'+(l.pu||0).toFixed(2)+'\u00a0\u20ac</td><td style="text-align:right">'+remStr+'</td><td style="text-align:right"><strong>'+lineNetHT(l).toFixed(2)+'\u00a0\u20ac</strong></td></tr>';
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
      + '<div class="ar"><span>Total TTC du document</span><span>'+(ac.ttc||0).toFixed(2)+'\u00a0\u20ac</span></div>'
      + '<div class="ar big"><span>Acompte re\u00e7u</span><span>'+(ac.montant||0).toFixed(2)+'\u00a0\u20ac</span></div>'
      + '<div class="ar"><span>Mode de paiement</span><span>'+escHtml(ac.mode||'')+'</span></div>'
      + '<div class="ar solde"><span>Solde restant \u00e0 r\u00e9gler</span><span>'+(ac.solde||0).toFixed(2)+'\u00a0\u20ac</span></div>'
    + '</div>'
    + '<div class="sig">'
      + '<div class="sig-b"><div class="sig-l">Signature prestataire</div><div style="height:60px"></div></div>'
      + '<div class="sig-b"><div class="sig-l">Signature client (bon pour accord)</div><div style="height:60px"></div></div>'
    + '</div>'
    + (tpl.showFooter!==false&&tpl.footer?'<div style="margin-top:22px;padding-top:10px;border-top:1px solid #eee;font-size:11px;color:#888;text-align:center">'+escHtml(tpl.footer).replace(/\n/g,'<br>')+'</div>':'');
}

// ============================================================
//  TOTAUX
// ============================================================
function onFormChange() {
  // Appelé par chaque changement de champ du formulaire
  if ($('t-form') && $('t-form').classList.contains('on')) {
    triggerAutoSave();
  }
}

function calcTotaux() {
  var brut = lines.reduce(function(s, l) { return s + lineGrossHT(l); }, 0);
  var netLignes = lines.reduce(function(s, l) { return s + lineNetHT(l); }, 0);
  var remiseLignes = Math.max(0, brut - netLignes);
  var rg = getRemiseGlobale(netLignes);
  var ht = Math.max(0, netLignes - rg.eur);
  var tvaRate = parseFloat($('f-tva').value) / 100 || 0;

  var showBrut = remiseLignes > 0.005 || rg.eur > 0.005;
  if ($('t-row-brut')) $('t-row-brut').style.display = showBrut ? '' : 'none';
  if ($('t-brut')) $('t-brut').textContent = fmt(brut);
  if ($('t-row-remlignes')) $('t-row-remlignes').style.display = remiseLignes > 0.005 ? '' : 'none';
  if ($('t-remlignes')) $('t-remlignes').textContent = '− ' + fmt(remiseLignes);
  if ($('t-remg-val')) $('t-remg-val').textContent = rg.eur > 0.005 ? '− ' + fmt(rg.eur) : '—';
  $('t-ht').textContent = fmt(ht);
  if ($('t-tva-lbl')) $('t-tva-lbl').textContent = 'TVA (' + (parseFloat($('f-tva').value) || 0) + ' %)';
  $('t-tva').textContent = fmt(ht * tvaRate);
  $('t-ttc').textContent = fmt(ht * (1 + tvaRate));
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

function docResteDu(d) {
  return Math.max(0, Math.round(((d.ttc || 0) - docEncaisse(d)) * 100) / 100);
}

function openPaiementModalFromForm() {
  if ($('f-type').value !== 'facture') { alert('Les paiements s\'enregistrent sur une facture.'); return; }
  if (!editId || !loadDocs().some(function(d) { return d.id === editId; })) {
    alert('Enregistrez d\'abord la facture (💾 Enregistrer).');
    return;
  }
  openPaiementModal(editId);
}

function openPaiementModal(docId) {
  var doc = loadDocs().find(function(d) { return d.id === docId; });
  if (!doc) return;
  _paieDocId = docId;
  $('paie-titre').textContent = (doc.num || 'Facture') + ' — ' + (doc.cn || '');
  $('paie-date').value = today();
  $('paie-mode').value = 'Carte bancaire';
  $('paie-ref').value = '';
  $('paie-note').value = '';
  renderPaiementModal(doc);
  $('paie-montant').value = docResteDu(doc).toFixed(2);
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

function copierLienPaiement() {
  var doc = loadDocs().find(function(d) { return d.id === _paieDocId; });
  if (!docPayableEnLigne(doc)) { alert('Rien à régler en ligne sur cette facture.'); return; }
  var lien = lienPaiementDoc(doc);
  var ok = function() { showNotifBanner('🔗', 'Lien de paiement copié', fmt(docResteDu(doc)) + ' — ' + (doc.num || '')); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(lien).then(ok, function() { prompt('Lien de paiement à envoyer au client :', lien); });
  } else {
    prompt('Lien de paiement à envoyer au client :', lien);
  }
}

function closePaiementModal() {
  $('paiement-modal').classList.remove('open');
  _paieDocId = null;
}

function renderPaiementModal(doc) {
  var reste = docResteDu(doc);
  $('paie-ttc').textContent = fmt(doc.ttc || 0);
  $('paie-encaisse').textContent = fmt(docEncaisse(doc));
  $('paie-reste').textContent = fmt(reste);
  $('paie-reste').style.color = reste > 0.005 ? 'var(--orange)' : 'var(--green)';
  $('paie-lien-btn').style.display = reste > 0.005 && doc.statut !== 'annulé' ? '' : 'none';
  var regl = docReglements(doc);
  $('paie-list').innerHTML = regl.length
    ? regl.map(function(p) {
        var del = p.acompte ? '<span style="font-size:11px;color:var(--text-dim)">via 💶 Acompte</span>'
          : '<button class="btn-d btn-sm" onclick="deletePaiement(\'' + escHtml(String(p.id)) + '\')" title="Supprimer ce paiement">🗑</button>';
        return '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border)">'
          + '<div><strong style="font-family:var(--fm)">' + fmt(p.montant || 0) + '</strong> · ' + escHtml(p.mode || '') + ' · ' + fmtDate(p.date)
          + ((p.ref || p.note) ? '<br><span style="font-size:11px;color:var(--text-dim)">' + escHtml([p.ref, p.note].filter(Boolean).join(' — ')) + '</span>' : '')
          + '</div>' + del + '</div>';
      }).join('')
    : '<div style="font-size:12px;color:var(--text-muted);padding:6px 0">Aucun paiement enregistré.</div>';
}

// Persiste la facture modifiée par la modale et répercute le changement sur
// le formulaire s'il l'affiche (sinon un 💾 Enregistrer écraserait les
// paiements avec l'ancienne liste).
function _savePaiementDoc(docs, idx) {
  saveDocs(docs);
  var doc = docs[idx];
  if (editId === doc.id) {
    currentPaiements = JSON.parse(JSON.stringify(doc.paiements || []));
    currentAcompte = doc.acompte || null;
    $('f-statut').value = doc.statut;
  }
  renderPaiementModal(doc);
  renderDash();
  if ($('t-liste').classList.contains('on')) renderListe();
}

function ajouterPaiement() {
  var montant = Math.round((parseFloat(String($('paie-montant').value).replace(',', '.')) || 0) * 100) / 100;
  var date = $('paie-date').value;
  if (montant <= 0) { alert('Saisissez le montant reçu.'); return; }
  if (!date) { alert('Saisissez la date du paiement.'); return; }
  var docs = loadDocs();
  var idx = docs.findIndex(function(d) { return d.id === _paieDocId; });
  if (idx < 0) return;
  var doc = docs[idx];
  doc.paiements = (doc.paiements || []).concat([{
    id: 'p' + Date.now(),
    date: date,
    montant: montant,
    mode: $('paie-mode').value,
    ref: $('paie-ref').value.trim(),
    note: $('paie-note').value.trim(),
    pointe: false
  }]);
  if (doc.statut !== 'annulé' && docResteDu(doc) <= 0.005) doc.statut = 'payé';
  _savePaiementDoc(docs, idx);
  $('paie-ref').value = '';
  $('paie-note').value = '';
  $('paie-montant').value = docResteDu(doc).toFixed(2);
  showNotifBanner('💳', 'Paiement enregistré', (doc.num || '') + ' — ' + fmt(montant) + ' (' + $('paie-mode').value + ')'
    + (doc.statut === 'payé' ? ' · facture réglée' : ' · reste ' + fmt(docResteDu(doc))));
}

function deletePaiement(pid) {
  if (!confirm('Supprimer ce paiement ?')) return;
  var docs = loadDocs();
  var idx = docs.findIndex(function(d) { return d.id === _paieDocId; });
  if (idx < 0) return;
  var doc = docs[idx];
  doc.paiements = (doc.paiements || []).filter(function(p) { return String(p.id) !== pid; });
  if (doc.statut === 'payé' && docResteDu(doc) > 0.005) doc.statut = 'envoyé';
  _savePaiementDoc(docs, idx);
  $('paie-montant').value = docResteDu(doc).toFixed(2);
}

// ── Journal des encaissements (onglet Liste) ──
var _listeVue = 'docs';
var _jpQuery = '';

function setListeVue(vue) {
  _listeVue = vue;
  if ($('fchip-paiements')) $('fchip-paiements').className = 'filter-chip' + (vue === 'paiements' ? ' active-green' : '');
}

function toggleJournalPaiements() {
  if (_listeVue === 'paiements') { setListeFilter('', $('fchip-all')); return; }
  ['all','devis','facture','ordre','cree','envoye','accepte','paye','impaye'].forEach(function(s) {
    if ($('fchip-'+s)) $('fchip-'+s).className = 'filter-chip';
  });
  setListeVue('paiements');
  renderListe();
}

function journalPaiements() {
  var entries = [];
  loadDocs().forEach(function(d) {
    if (d.type !== 'facture') return;
    docReglements(d).forEach(function(p) { entries.push({ p: p, d: d }); });
  });
  var fltPeriod = $('flt-period') ? parseInt($('flt-period').value) : 0;
  if (fltPeriod) {
    var cutoff = Date.now() - fltPeriod * 86400000;
    entries = entries.filter(function(e) { return new Date(e.p.date).getTime() >= cutoff; });
  }
  return entries.sort(function(a, b) { return String(b.p.date || '').localeCompare(String(a.p.date || '')); });
}

function renderJournalPaiements() {
  updateListeFilterCounts();
  $('liste-body').innerHTML = '<div class="carnet-search" style="margin-bottom:10px">'
      + '<input id="jp-search" type="text" placeholder="Montant (127,50), référence, client, n° de facture, mode…" value="' + escHtml(_jpQuery) + '" oninput="_jpQuery=this.value;renderJournalRows()"/>'
    + '</div>'
    + '<div style="display:flex;justify-content:flex-end;margin-bottom:10px"><button class="btn-s btn-sm" onclick="exportJournalPaiementsCSV()">⬇ Export CSV</button></div>'
    + '<div id="jp-rows"></div>';
  renderJournalRows();
}

function _journalFiltre() {
  var q = _jpQuery.toLowerCase().trim().replace(/\s*€$/, '');
  var entries = journalPaiements();
  if (!q) return entries;
  var qNum = q.replace(',', '.');
  return entries.filter(function(e) {
    var hay = [e.p.mode, e.p.ref, e.p.note, e.d.num, e.d.cn, e.d.vim, fmtDate(e.p.date)].join(' ').toLowerCase();
    return hay.indexOf(q) >= 0 || (e.p.montant || 0).toFixed(2).indexOf(qNum) >= 0;
  });
}

function renderJournalRows() {
  var entries = _journalFiltre();
  var total = entries.reduce(function(s, e) { return s + (e.p.montant || 0); }, 0);
  var parMode = {};
  entries.forEach(function(e) { parMode[e.p.mode || '—'] = (parMode[e.p.mode || '—'] || 0) + (e.p.montant || 0); });
  var nbNonPointes = entries.filter(function(e) { return !e.p.pointe; }).length;
  var resume = '<div style="font-size:12px;color:var(--text-muted);margin-bottom:10px">'
    + entries.length + ' encaissement' + (entries.length > 1 ? 's' : '') + ' · <strong style="color:var(--green)">' + fmt(total) + '</strong>'
    + (Object.keys(parMode).length ? ' — ' + Object.keys(parMode).map(function(m) { return escHtml(m) + ' ' + fmt(parMode[m]); }).join(' · ') : '')
    + (nbNonPointes ? ' — <span style="color:var(--orange)">' + nbNonPointes + ' non pointé' + (nbNonPointes > 1 ? 's' : '') + '</span>' : '')
    + '</div>';
  if (!entries.length) {
    $('jp-rows').innerHTML = resume + '<div class="empty"><div class="empty-icon">💳</div><div>Aucun encaissement trouvé. Enregistrez les paiements via le bouton 💳 Paiement d\'une facture.</div></div>';
    return;
  }
  var rows = entries.map(function(e) {
    var pid = escHtml(String(e.p.id));
    return '<tr>'
      + '<td>' + fmtDate(e.p.date) + '</td>'
      + '<td style="font-family:var(--fm);color:var(--green);font-weight:600">' + fmt(e.p.montant || 0) + '</td>'
      + '<td>' + escHtml(e.p.mode || '') + '</td>'
      + '<td style="font-size:12px">' + escHtml([e.p.ref, e.p.note].filter(Boolean).join(' — ')) + '</td>'
      + '<td><span class="doc-num">' + (escHtml(e.d.num) || '—') + '</span><br><strong style="font-size:12px">' + (escHtml(e.d.cn) || '—') + '</strong></td>'
      + '<td style="text-align:center"><input type="checkbox" title="Pointé sur le relevé Legal Place"' + (e.p.pointe ? ' checked' : '') + ' onchange="togglePointePaiement(' + e.d.id + ',\'' + pid + '\',this.checked)"/></td>'
      + '<td><div class="act-cell">'
        + '<button class="btn-s btn-sm" onclick="previewDoc(' + e.d.id + ')">👁 Facture</button>'
        + '<button class="btn-s btn-sm" onclick="openPaiementModal(' + e.d.id + ')">💳</button>'
      + '</div></td>'
      + '</tr>';
  }).join('');
  $('jp-rows').innerHTML = resume + '<table class="dt"><thead><tr><th>Date</th><th>Montant</th><th>Mode</th><th>Référence / note</th><th>Facture / client</th><th title="Pointé sur le relevé Legal Place">Pointé</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
}

function togglePointePaiement(docId, pid, val) {
  var docs = loadDocs();
  var idx = docs.findIndex(function(d) { return d.id === docId; });
  if (idx < 0) return;
  var doc = docs[idx];
  if (pid === 'acompte') { if (doc.acompte) doc.acompte.pointe = val; }
  else (doc.paiements || []).forEach(function(p) { if (String(p.id) === pid) p.pointe = val; });
  saveDocs(docs);
  if (editId === doc.id) {
    currentPaiements = JSON.parse(JSON.stringify(doc.paiements || []));
    currentAcompte = doc.acompte || null;
  }
  renderJournalRows();
}

function exportJournalPaiementsCSV() {
  var entries = _journalFiltre();
  var rows = [['Date','Montant','Mode','Référence','Note','Facture','Client','Total facture TTC','Pointé']];
  entries.forEach(function(e) {
    rows.push([e.p.date || '', (e.p.montant || 0).toFixed(2), e.p.mode || '', e.p.ref || '', e.p.note || '', e.d.num || '', e.d.cn || '', (e.d.ttc || 0).toFixed(2), e.p.pointe ? 'Oui' : 'Non']);
  });
  var csv = rows.map(function(r) {
    return r.map(function(cell) { return '"' + String(cell).replace(/"/g, '""') + '"'; }).join(';');
  }).join('\n');
  var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'AREPROG_encaissements_' + today() + '.csv';
  a.click();
  showNotifBanner('⬇', 'Export CSV', entries.length + ' encaissements exportés');
}

// ============================================================
//  SAVE / LOAD
// ============================================================
function buildObj() {
  var brut = lines.reduce(function(s, l) { return s + lineGrossHT(l); }, 0);
  var netLignes = lines.reduce(function(s, l) { return s + lineNetHT(l); }, 0);
  var remiseLignes = Math.max(0, brut - netLignes);
  var rg = getRemiseGlobale(netLignes);
  var ht = Math.max(0, netLignes - rg.eur);
  var tvaRate = parseFloat($('f-tva').value) / 100 || 0;
  var obj = {
    id: editId || Date.now(),
    type: $('f-type').value,
    num: $('f-num').value,
    date: $('f-date').value,
    ech: $('f-ech').value,
    statut: $('f-statut').value,
    cn: $('f-cnom').value,
    ca: $('f-cadr').value,
    cv: $('f-cville').value,
    ct: $('f-ctel').value,
    ce: $('f-cemail').value,
    csiret: $('f-csiret') ? $('f-csiret').value.trim() : '',
    ctva: $('f-ctva') ? $('f-ctva').value.trim() : '',
    vm: $('f-vm').value,
    vmo: $('f-vmo').value,
    vmot: $('f-vmot').value,
    van: $('f-van').value,
    vim: $('f-vim').value,
    vkm: $('f-vkm').value,
    lines: JSON.parse(JSON.stringify(lines)),
    gains: currentGains ? JSON.parse(JSON.stringify(currentGains)) : null,
    customGains: ($('f-gains') ? $('f-gains').value.split('\n').map(function(g){return g.trim();}).filter(Boolean) : []),
    declare: getDeclaration(),
    tvaRate: parseFloat($('f-tva').value),
    htBrut: brut,
    remiseLignes: remiseLignes,
    remiseGlobale: { type: rg.type, val: rg.val, montant: rg.eur },
    remiseTotale: remiseLignes + rg.eur,
    ht: ht,
    tva: ht * tvaRate,
    ttc: ht * (1 + tvaRate),
    notes: $('f-notes').value,
    nint: $('f-nint').value,
    acompte: currentAcompte ? JSON.parse(JSON.stringify(currentAcompte)) : null,
    paiements: JSON.parse(JSON.stringify(currentPaiements || [])),
    motif: $('f-motif') ? $('f-motif').value : '',
    delai: $('f-delai') ? $('f-delai').value : '',
    sigclient: $('f-sigclient') ? $('f-sigclient').checked : false,
    accordUsage: getAccordUsage(),
    // Demande ("collection:id") dont ce devis est issu — permet de le retrouver
    // localement sans dépendre du lien devisId écrit sur la demande.
    demandeRef: _demandeActuelle || _complementActuel || null,
    // Devis complémentaire d'un dossier de réparation (« 🧾 Devis complémentaire ») :
    // même demandeRef (il apparaît dans l'espace client), sans remplacer le devis initial.
    complementDe: _complementActuel || null,
  };
  return garderChampsServeur(obj);
}

// Champs posés hors du formulaire (lien de paiement, acompte demandé / payé en
// ligne par le webhook Stripe) : un nouvel enregistrement du formulaire ne doit
// pas les effacer.
function garderChampsServeur(obj) {
  var avant = editId ? loadDocs().find(function(d) { return d.id === obj.id; }) : null;
  if (!avant) return obj;
  if (avant.payToken && !obj.payToken) obj.payToken = avant.payToken;
  if (avant.acompteDemande && obj.type === 'devis') obj.acompteDemande = avant.acompteDemande;
  if (avant.reponseClient) obj.reponseClient = avant.reponseClient;
  if (avant.acompte && avant.acompte.enLigne && !(obj.acompte && obj.acompte.recu)) obj.acompte = avant.acompte;
  // Facture groupée de fin de mois (compte pro) : dossiers couverts et répartition du CA.
  if (avant.demandeRefs && !obj.demandeRefs) { obj.demandeRefs = avant.demandeRefs; obj.repartition = avant.repartition; obj.factureGroupee = avant.factureGroupee; }
  return obj;
}

function saveDoc() {
  var doc = buildObj();
  if (!doc.cn) { alert('Renseignez le nom du client avant d\'enregistrer.'); return; }
  var docs = loadDocs();
  if (editId) {
    var i = docs.findIndex(function(d) { return d.id === editId; });
    if (i >= 0) docs[i] = doc; else docs.unshift(doc);
  } else {
    docs.unshift(doc);
  }
  editId = doc.id;
  saveDocs(docs);
  if (_demandeActuelle) lierDevisALaDemande(_demandeActuelle, doc);
  if (_complementActuel) lierComplement(_complementActuel, doc);
  if (_rdvActuel && lierDocAuRdv(_rdvActuel, doc.id)) {
    showNotifBanner('📅', 'Document rattaché au RDV', doc.num || '');
    renderCalendar();
    renderSideEvents(calSelected);
  }
  renderDash();
  // Proposer d'enregistrer le client dans le carnet si nouveau
  var cn = $('f-cnom').value.trim();
  var clients = loadClients();
  var exists = cn && clients.some(function(cl){ return cl.nom.toLowerCase() === cn.toLowerCase(); });
  if (cn && !exists) {
    if (confirm('Enregistrer "' + cn + '" dans le carnet clients ?')) {
      saveCurrentClientToCarnet();
    }
  } else if (exists) {
    // Client connu : proposer d'ajouter à sa fiche le véhicule saisi sur le
    // devis s'il n'y figure pas encore (ex. devis pour un 2e véhicule).
    var cl = clients.find(function(c){ return c.nom.toLowerCase() === cn.toLowerCase(); });
    var vf = vehiculeDuForm();
    if (vf && !clientAVehicule(cl, vf)
        && confirm('Ajouter le véhicule « ' + libelleVehicule(vf) + ' » aux véhicules de ' + cl.nom + ' ?')) {
      ajouterVehiculeAuClient(cl, vf);
      saveClients(clients);
      if ($('t-carnet') && $('t-carnet').classList.contains('on')) renderCarnet();
    }
  }
  // Libellé du sous-onglet (« Document ouvert » une fois le document enregistré) — affichage seulement.
  try { if (typeof syncNav === 'function') syncNav(); } catch(e) {}
  alert('Document enregistré ✓');
}

// Relie le devis enregistré à sa demande d'origine : on retient son id
// (pour rouvrir le même devis au lieu d'en recréer un autre) et on
// rafraîchit l'aperçu affiché sur la carte "Demandes" avec le contenu
// réellement enregistré — sinon elle reste bloquée sur le brouillon
// auto-généré à la création de la demande.
function lierDevisALaDemande(ref, doc) {
  var d = trouverDemande(ref);
  if (!d || !db) return;
  var draft = {
    lignes: (doc.lines || []).map(function(l) {
      return { label: l.label || '', qte: l.qte || 1, pu: l.pu || 0, desc: l.desc || '', ref: l.ref || '', remise: l.remise || 0, remiseType: l.remiseType || 'pct' };
    }),
    total: doc.ht,
    aTarifer: (doc.lines || []).filter(function(l){ return !l.pu; }).length
  };
  // Mise à jour locale immédiate : un nouveau clic sur la demande avant la
  // réponse de Firestore doit déjà rouvrir ce devis, pas en créer un second.
  d.devisId = doc.id;
  d.devisDraft = draft;
  paintDemandes();
  db.collection(d.collection).doc(d.id).update({ devisId: doc.id, devisDraft: draft })
    .catch(function(e){
      console.warn('Lien devis→demande :', e);
      showNotifBanner('⚠️', 'Lien devis → demande non enregistré', e.message || String(e));
    });
}

// Charger un objet doc directement dans le formulaire (draft restore)
function loadDocData(doc) {
  if (!doc) return;
  editId = doc.id || null;
  loadedType = doc.type || 'devis';
  loadedNum = doc.num || '';
  $('f-type').value  = doc.type  || 'devis';
  $('f-num').value   = doc.num   || '';
  $('f-date').value  = doc.date  || today();
  $('f-ech').value   = doc.ech   || '';
  $('f-statut').value= doc.statut|| 'envoyé';
  $('f-cnom').value  = doc.cn    || '';
  $('f-cadr').value  = doc.ca    || '';
  $('f-cville').value= doc.cv    || '';
  $('f-ctel').value  = doc.ct    || '';
  $('f-cemail').value= doc.ce    || '';
  $('f-csiret').value= doc.csiret || '';
  $('f-ctva').value  = doc.ctva   || '';
  $('f-vm').value    = doc.vm    || '';
  $('f-vmo').value   = doc.vmo   || '';
  $('f-vmot').value  = doc.vmot  || '';
  $('f-van').value   = doc.van   || '';
  $('f-vim').value   = doc.vim   || '';
  $('f-vkm').value   = doc.vkm   || '';
  $('f-tva').value   = String(doc.tvaRate || 0);
  $('f-notes').value = doc.notes || '';
  $('f-nint').value  = doc.nint  || '';
  lines = doc.lines ? JSON.parse(JSON.stringify(doc.lines)) : [];
  currentGains = doc.gains ? JSON.parse(JSON.stringify(doc.gains)) : null;
  currentPaiements = doc.paiements ? JSON.parse(JSON.stringify(doc.paiements)) : [];
  if ($('f-gains')) {
    $('f-gains').value = (doc.customGains||[]).join('\n');
    previewGainsBadge();
  }
  setDeclaration(doc.declare !== false);
  if ($('f-motif')) $('f-motif').value = doc.motif || '';
  if ($('f-delai')) $('f-delai').value = doc.delai || '';
  if ($('f-sigclient')) $('f-sigclient').checked = doc.sigclient || false;
  setAccordUsage(doc.accordUsage);
  onTypeChange();
  applyRemiseGlobaleFromDoc(doc);
  renderLines();
  calcTotaux();
  renderGainsBar();
  fillTplForm(loadTemplate());
  showTab('form');
}

function loadDoc(docId) {
  var doc = loadDocs().find(function(d) { return d.id === docId; });
  if (!doc) return;
  editId = doc.id;
  _complementActuel = doc.type === 'devis' && doc.complementDe ? doc.complementDe : null;
  _demandeActuelle = (_complementActuel || doc.complementDe) ? null : (doc.demandeRef || null);
  _rdvActuel = null;
  loadedType = doc.type;
  loadedNum = doc.num;
  $('f-type').value = doc.type;
  $('f-num').value = doc.num;
  $('f-date').value = doc.date;
  $('f-ech').value = doc.ech || plusDays(30);
  $('f-statut').value = doc.statut;
  $('f-cnom').value = doc.cn || '';
  $('f-cadr').value = doc.ca || '';
  $('f-cville').value = doc.cv || '';
  $('f-ctel').value = doc.ct || '';
  $('f-cemail').value = doc.ce || '';
  $('f-csiret').value = doc.csiret || '';
  $('f-ctva').value = doc.ctva || '';
  $('f-vm').value = doc.vm || '';
  $('f-vmo').value = doc.vmo || '';
  $('f-vmot').value = doc.vmot || '';
  $('f-van').value = doc.van || '';
  $('f-vim').value = doc.vim || '';
  $('f-vkm').value = doc.vkm || '';
  $('f-tva').value = String(doc.tvaRate || 0);
  $('f-notes').value = doc.notes || '';
  $('f-nint').value = doc.nint || '';
  lines = JSON.parse(JSON.stringify(doc.lines));
  currentGains = doc.gains || null;
  currentAcompte = doc.acompte || null;
  currentPaiements = doc.paiements ? JSON.parse(JSON.stringify(doc.paiements)) : [];
  renderGainsBar();
  // Restaurer déclaration
  setDeclaration(doc.declare !== false);
  // Restaurer les gains personnalisés
  if ($('f-gains')) {
    if (doc.customGains && doc.customGains.length) {
      $('f-gains').value = doc.customGains.join('\n');
    } else {
      // Pré-remplir depuis le catalogue si pas de gains custom
      $('f-gains').value = buildGainsFromLines(doc.lines || []).join('\n');
    }
    previewGainsBadge();
  }
  applyRemiseGlobaleFromDoc(doc);
  renderLines();
  if ($('f-motif')) $('f-motif').value = doc.motif || '';
  if ($('f-delai')) $('f-delai').value = doc.delai || '';
  if ($('f-sigclient')) $('f-sigclient').checked = doc.sigclient || false;
  setAccordUsage(doc.accordUsage);
  onTypeChange();
  showTab('form');
}

function deleteDoc(docId) {
  if (!confirm('Supprimer définitivement ce document ?')) return;
  saveDocs(loadDocs().filter(function(d) { return d.id !== docId; }));
  deleteDocFirebase(docId);
  renderDash();
  renderListe();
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
  var gains = getGains(doc.lines);
  var vehStr = [escHtml(doc.vm||''), escHtml(doc.vmo||''), escHtml(doc.vmot||''), doc.van ? '(' + escHtml(doc.van) + ')' : ''].filter(Boolean).join(' ');

  var acompteNotice = (doc.acompte && doc.acompte.recu)
    ? '<div class="d-notice" style="background:rgba(168,85,247,.12);border-left:3px solid #a855f7;color:#a855f7">'
      + '\ud83d\udcb6\u00a0Acompte re\u00e7u\u00a0: <strong>' + (doc.acompte.montant||0).toFixed(2) + '\u00a0\u20ac</strong>'
      + ' via ' + escHtml(doc.acompte.mode||'') + ' le ' + fmtDate(doc.acompte.date)
      + ' \u2014 Solde restant\u00a0: <strong>' + (doc.acompte.solde||0).toFixed(2) + '\u00a0\u20ac</strong></div>'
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
    var puStr = l.offert ? '<span style="color:#22c55e;font-weight:700">Offert</span>' : (l.pu||0).toFixed(2) + ' €';
    var remStr;
    if (l.offert || rVal <= 0) remStr = '<span style="color:#bbb">—</span>';
    else if (l.remiseType === 'eur') remStr = '− ' + rVal.toFixed(2) + ' €';
    else remStr = '− ' + (Math.round(rVal * 100) / 100).toString().replace('.', ',') + ' %';
    var htStr = l.offert ? '<span style="color:#22c55e;font-weight:700">Offert</span>' : lineNetHT(l).toFixed(2) + ' €';
    var ttcStr = l.offert ? '<span style="color:#22c55e;font-weight:700">Offert</span>' : '<strong>' + (lineNetHT(l) * (1 + tvaRate)).toFixed(2) + ' €</strong>';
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
    + (doc.vkm ? '<br>Kilométrage : <strong>' + escHtml(doc.vkm) + '</strong>' : '')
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
    + (hasRemise ? '<div class="d-tot-row"><span>Sous-total HT</span><span>' + brutHT.toFixed(2) + ' €</span></div>' : '')
    + (remiseLignes > 0.005 ? '<div class="d-tot-row"><span>Remise sur prestations</span><span style="color:#16a34a">− ' + remiseLignes.toFixed(2) + ' €</span></div>' : '')
    + (rgEur > 0.005 ? '<div class="d-tot-row"><span>Remise globale' + (rgObj.type === 'pct' ? ' (−' + (Math.round((rgObj.val||0)*100)/100).toString().replace('.', ',') + ' %)' : '') + '</span><span style="color:#16a34a">− ' + rgEur.toFixed(2) + ' €</span></div>' : '')
    + '<div class="d-tot-row"><span>Total HT</span><span>' + ht.toFixed(2) + ' €</span></div>'
    + '<div class="d-tot-row"><span>TVA (' + (doc.tvaRate || 0) + ' %)</span><span>' + tva.toFixed(2) + ' €</span></div>'
    + '<div class="d-tot-row big" style="color:' + accentColor + '"><span>TOTAL TTC</span><span>' + ttc.toFixed(2) + ' €</span></div>'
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
function setPrintTitle(doc) {
  document.title = buildPdfTitle(doc);
}
function restoreTitle() {
  document.title = _originalTitle;
}

function openPreview() {
  var doc = buildObj();
  _currentDocForEmail = doc;
  $('preview').innerHTML = renderDocHTML(doc);
  $('modal').classList.add('open');
  resetMobilePrint();
  fitPreview();
  $('modal').dataset.printTitle = buildPdfTitle(doc);
}
function previewDoc(docId) {
  var doc = loadDocs().find(function(d){ return d.id === docId; });
  if (!doc) return;
  _currentDocForEmail = doc;
  $('preview').innerHTML = renderDocHTML(doc);
  $('modal').classList.add('open');
  resetMobilePrint();
  fitPreview();
  $('modal').dataset.printTitle = buildPdfTitle(doc);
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
    // Restaurer après impression (délai pour laisser le dialog s'ouvrir)
    setTimeout(restoreTitle, 2000);
    return;
  }
  var btn = $('modal-print-btn');
  if (_mobilePdfFile) return partagerPdfMobile(btn);
  var label = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Génération du PDF…'; }
  try {
    var b64 = await generatePdfBase64('preview');
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    _mobilePdfFile = new File([bytes], title.replace(/[\\/:*?"<>|]+/g, '-') + '.pdf', { type: 'application/pdf' });
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = label; }
    alert('Impossible de générer le PDF : ' + (e && e.message || e));
    return;
  }
  if (btn) { btn.disabled = false; btn.textContent = label; }
  partagerPdfMobile(btn);
}
async function partagerPdfMobile(btn) {
  var file = _mobilePdfFile;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // partage annulé par l'utilisateur
      // NotAllowedError : la génération a pris trop de temps, le navigateur
      // exige un nouveau tap → le PDF est prêt, on le propose sur le bouton.
      if (e && e.name === 'NotAllowedError' && btn) { btn.textContent = '📤 Ouvrir / imprimer le PDF'; return; }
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
  if (btn) { btn.disabled = false; btn.textContent = '🖨️ Imprimer / PDF'; }
}
function printDoc() {
  var doc = buildObj();
  _currentDocForEmail = doc;
  $('preview').innerHTML = renderDocHTML(doc);
  $('modal').classList.add('open');
  resetMobilePrint();
  fitPreview();
  $('modal').dataset.printTitle = buildPdfTitle(doc);
  if (isTouchDevice()) return; // sur mobile : l'aperçu s'ouvre, le bouton Imprimer génère le PDF
  setTimeout(function(){
    document.title = buildPdfTitle(doc);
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
function toggleCaVisibility() {
  var hidden = !isCaHidden();
  try { localStorage.setItem('ar_hide_ca', hidden ? '1' : '0'); } catch(e) {}
  renderDash();
}

function renderDash() {
  var docs = loadDocs();
  var devis = docs.filter(function(d){ return d.type === 'devis'; }).length;
  var factures = docs.filter(function(d){ return d.type === 'facture'; }).length;
  var ordres = docs.filter(function(d){ return d.type === 'ordre'; }).length;
  var caHidden = isCaHidden();
  var caTiles;
  if (caHidden) {
    caTiles = '<div class="sc"><div class="sc-label">Chiffre d\'affaires</div><div class="sc-val" style="color:var(--text-muted)">••••</div><div class="sc-sub">Masqué — <a href="#" onclick="toggleCaVisibility();return false" style="color:var(--blue)">afficher</a></div></div>';
  } else {
    var caEnc = docs.filter(function(d){ return d.type === 'facture' && d.statut === 'payé'; }).reduce(function(s,d){ return s+(d.ttc||0); }, 0);
    var caAtt = docs.filter(function(d){ return d.type === 'facture' && d.statut !== 'payé' && d.statut !== 'annulé'; }).reduce(function(s,d){ return s+(d.ttc||0); }, 0);
    caTiles = '<div class="sc"><div class="sc-label">CA encaissé</div><div class="sc-val green">'+fmt(caEnc)+'</div><div class="sc-sub">Factures payées</div></div>' +
      '<div class="sc"><div class="sc-label">En attente</div><div class="sc-val orange">'+fmt(caAtt)+'</div><div class="sc-sub">À encaisser</div></div>';
  }
  var caBtn = $('ca-toggle-btn');
  if (caBtn) caBtn.textContent = caHidden ? '👁 Afficher le CA' : '🙈 Masquer le CA';

  $('stats').innerHTML =
    '<div class="sc"><div class="sc-label">Devis créés</div><div class="sc-val blue">'+devis+'</div><div class="sc-sub">Total</div></div>' +
    '<div class="sc"><div class="sc-label">Factures</div><div class="sc-val">'+factures+'</div><div class="sc-sub">Émises</div></div>' +
    '<div class="sc"><div class="sc-label">OdR en cours</div><div class="sc-val" style="color:#ea580c">'+ordres+'</div><div class="sc-sub">Ordres de réparation</div></div>' +
    caTiles;

  var filterStatut = $('dash-filter-statut') ? $('dash-filter-statut').value : '';
  var filtered = filterStatut ? docs.filter(function(d){ return d.statut === filterStatut; }) : docs;
  var recent = filtered.slice(0, 15);
  $('dash-list').innerHTML = recent.length ? buildTable(recent, false)
    : '<div class="empty"><div class="empty-icon">📄</div><div>Aucun document trouvé.</div></div>';
  // Les données ont changé : écrans de lecture (Aujourd'hui, Envois) et pastilles
  refreshVuesLecture();
}

// ============================================================
//  LISTE
// ============================================================
function renderListe() {
  if (ongletCourant() === 'liste') syncNav('liste'); // vue Impayés / Encaissements / Documents
  if (_listeVue === 'paiements') { renderJournalPaiements(); return; }
  var all = loadDocs();
  var flt        = $('flt') ? $('flt').value : '';
  var fltStatut  = $('flt-statut') ? $('flt-statut').value : '';
  var fltPeriod  = $('flt-period') ? parseInt($('flt-period').value) : 0;
  var docs = all;
  if (flt) docs = docs.filter(function(d){ return d.type === flt; });
  if (fltStatut) {
    if (fltStatut === 'impayé') {
      docs = docs.filter(function(d){ return d.type==='facture' && d.statut!=='payé' && d.statut!=='annulé'; });
    } else {
      docs = docs.filter(function(d){ return d.statut === fltStatut; });
    }
  }
  if (fltPeriod) {
    var cutoff = Date.now() - fltPeriod * 86400000;
    docs = docs.filter(function(d){ return new Date(d.date).getTime() >= cutoff; });
  }
  updateListeFilterCounts();
  var countInfo = docs.length !== all.length
    ? '<div style="font-size:12px;color:var(--text-muted);margin-bottom:10px">'+docs.length+' document'+(docs.length>1?'s':'')+' sur '+all.length+'</div>'
    : '';
  $('liste-body').innerHTML = countInfo + (docs.length ? buildTable(docs, true)
    : '<div class="empty"><div class="empty-icon">📂</div><div>Aucun document trouvé pour ce filtre.</div></div>');
}

function buildTable(docs, withDelete) {
  var rows = docs.map(function(d) {
    var typeBadge = d.type === 'devis' ? '<span class="badge b-devis">Devis</span>' : d.type === 'ordre' ? '<span class="badge b-ordre">OdR</span>' : '<span class="badge b-facture">Facture</span>';
    var statBadge = d.statut === 'payé' ? '<span class="badge b-paye">Payé ✓</span>'
      : d.statut === 'annulé' ? '<span class="badge b-annule">Annulé</span>'
      : d.statut === 'créé' ? '<span class="badge b-cree">📝 Créé</span>'
      : d.statut === 'envoyé' ? '<span class="badge b-envoye">Envoyé</span>'
      : d.statut === 'accepté' ? '<span class="badge b-accepte">Accepté</span>'
      : '<span class="badge b-cree">'+escHtml(d.statut)+'</span>';
    var veh = escHtml([d.vm, d.vmo].filter(Boolean).join(' '));
    var declBadge = d.declare === false
      ? '<span class="badge-non-decl" style="font-size:10px">⚠ Non déclaré</span>'
      : '<span class="badge-decl" style="font-size:10px">✓ Déclaré</span>';
    var acompteBadge = (d.acompte && d.acompte.recu)
      ? '<br><span class="badge b-acompte" style="margin-top:3px">\ud83d\udcb6\u00a0' + fmt(d.acompte.montant) + ' vers\u00e9</span>'
      : '';
    var paieBadge = '';
    if (d.type === 'facture' && (d.paiements || []).length) {
      acompteBadge = '';
      var resteDu = docResteDu(d);
      var modes = docReglements(d).map(function(p){ return p.mode; }).filter(function(m, i, a){ return m && a.indexOf(m) === i; }).join(', ');
      paieBadge = '<br><span class="badge b-acompte" style="margin-top:3px" title="' + escHtml(docReglements(d).map(function(p){ return fmtDate(p.date) + ' · ' + fmt(p.montant || 0) + ' · ' + (p.mode || '') + (p.ref ? ' · ' + p.ref : ''); }).join('\n')) + '">💳\u00a0'
        + (resteDu > 0.005 ? fmt(docEncaisse(d)) + ' reçu · reste ' + fmt(resteDu) : escHtml(modes))
        + '</span>';
    }
    var paieBtn = d.type === 'facture'
      ? '<button class="btn-s btn-sm" onclick="openPaiementModal('+d.id+')" title="Enregistrer / voir les paiements reçus">💳 Paiement</button>'
      : '';
    var emailBadge = d.lastEmailAt
      ? ' <span title="Envoy\u00e9 par email le ' + escHtml(new Date(d.lastEmailAt).toLocaleString('fr-FR', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})) + ' \u00e0 ' + escHtml(d.lastEmailTo||'') + '" style="cursor:help;font-size:11px">\u2709\ufe0f</span>'
      : '';
    var delBtn = withDelete ? '<button class="btn-d btn-sm" onclick="deleteDoc('+d.id+')">🗑</button>' : '';
    // La demande d'avis est désormais intégrée directement à l'email de la
    // facture (voir buildDocEmailHtml). Ce bouton reste disponible comme
    // relance manuelle une fois la facture payée (prestation terminée) et si
    // on a une adresse à qui l'envoyer.
    var avisBtn = (d.type === 'facture' && d.statut === 'payé' && d.ce)
      ? '<button class="btn-s btn-sm" onclick="openAvisModal('+d.id+')" title="'+(d.avisEmailAt ? 'Déjà demandé le '+escHtml(new Date(d.avisEmailAt).toLocaleDateString('fr-FR')) : 'Demander un avis Google')+'">⭐'+(d.avisEmailAt ? '' : ' Avis')+'</button>'
      : '';
    // Envoi préparé par Claude (connecteur MCP) : rien n'est parti, il attend
    // la validation ici — le bouton ouvre la fenêtre d'envoi pré-remplie.
    var envoiBtn = d.envoiPropose
      ? '<button class="btn-p btn-sm" onclick="ouvrirEnvoiPropose('+d.id+')" title="Envoi préparé par Claude — à vérifier puis envoyer" style="background:#25d366">📧 Envoi à valider</button>'
      : '';
    var factureBtn = d.type === 'devis'
      ? '<button class="btn-s btn-sm" onclick="devisToFacture('+d.id+')" title="Transformer en facture">🧾 Facturer</button>'
      : '';
    return '<tr>'
      + '<td><span class="doc-num">'+(escHtml(d.num)||'—')+'</span></td>'
      + '<td>'+typeBadge+'</td>'
      + '<td>'+fmtDate(d.date)+'</td>'
      + '<td><strong>'+(escHtml(d.cn)||'—')+'</strong>'+(veh?'<br><span style="color:var(--text-dim);font-size:11px">'+veh+(d.van?' ('+escHtml(d.van)+')':'')+'</span>':'')+'</td>'
      + '<td style="font-family:var(--fm);color:var(--blue)">'+fmt(d.ttc||0)+'</td>'
      + '<td>'+statBadge+emailBadge+acompteBadge+paieBadge+'</td>'
      + '<td><div class="act-cell">'
        + '<button class="btn-s btn-sm" onclick="previewDoc('+d.id+')">👁 Aperçu</button>'
        + '<button class="btn-s btn-sm" onclick="loadDoc('+d.id+')">✏️ Modifier</button>'
        + envoiBtn
        + factureBtn
        + paieBtn
        + avisBtn
        + delBtn
      + '</div></td>'
      + '</tr>';
  }).join('');
  return '<table class="dt"><thead><tr><th>N°</th><th>Type</th><th>Date</th><th>Client / Véhicule</th><th>Montant TTC</th><th>Statut</th><th></th></tr></thead><tbody>'+rows+'</tbody></table>';
}

// ============================================================
//  CARNET CLIENTS
// ============================================================
// loadClients/saveClients définis dans le bloc Firebase ci-dessus

var editClientId = null;

function renderCarnet() {
  var q = ($('carnet-search') ? $('carnet-search').value : '').toLowerCase();
  var clients = loadClients().filter(function(cl) {
    return !q || (cl.nom+cl.vm+cl.vmo+cl.vim+cl.tel).toLowerCase().includes(q);
  });
  var grid = $('carnet-grid');
  if (!grid) return;
  grid.innerHTML = clients.length ? clients.map(function(cl) {
    return clientCard(cl, false);
  }).join('') : '<div class="carnet-empty">Aucun client enregistré.</div>';
}

function renderCarnetModal() {
  var q = ($('carnet-modal-search') ? $('carnet-modal-search').value : '').toLowerCase();
  var clients = loadClients().filter(function(cl) {
    return !q || (cl.nom+cl.vm+cl.vmo+cl.vim+cl.tel).toLowerCase().includes(q);
  });
  var grid = $('carnet-modal-grid');
  if (!grid) return;
  grid.innerHTML = clients.length ? clients.map(function(cl) {
    return clientCard(cl, true);
  }).join('') : '<div class="carnet-empty">Aucun client.</div>';
}

function clientCard(cl, selectable) {
  var onclick = selectable ? 'onclick="selectClient(' + cl.id + ')"' : '';
  // Construire la liste de tous les véhicules
  var vehs = cl.vehs && cl.vehs.length
    ? cl.vehs
    : (cl.vm ? [{ vm:cl.vm, vmo:cl.vmo||'', vmot:cl.vmot||'', van:cl.van||'', vim:cl.vim||'' }] : []);
  var vehsHTML = vehs.map(function(v) {
    var label = [v.vm, v.vmo, v.vmot, v.van ? '(' + v.van + ')' : ''].filter(Boolean).join(' ');
    var immat = v.vim ? ' <span style="font-family:var(--fm);font-size:10px;color:var(--text-muted)">' + escHtml(v.vim.toUpperCase()) + '</span>' : '';
    return label ? '<div class="carnet-card-veh">🚗 ' + escHtml(label) + immat + '</div>' : '';
  }).filter(Boolean).join('');
  return '<div class="carnet-card" ' + onclick + '>'
    + '<button class="carnet-card-del" onclick="event.stopPropagation();deleteClient(' + cl.id + ')" title="Supprimer">×</button>'
    + '<div class="carnet-card-name">' + escHtml(cl.nom || '—')
      + (cl.type === 'pro' ? ' <span style="font-size:10px;font-weight:700;color:var(--blue);border:1px solid var(--border-blue);border-radius:4px;padding:1px 5px;vertical-align:middle">PRO</span>' : '')
    + '</div>'
    + vehsHTML
    + (cl.tel ? '<div class="carnet-card-tel">📞 ' + escHtml(cl.tel) + '</div>' : '')
    + (!selectable ? '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap"><button class="btn-s btn-sm" onclick="editClient(' + cl.id + ')">✏️ Modifier</button><button class="btn-s btn-sm" onclick="showClientHistory(' + cl.id + ')">📋 Historique</button><button class="btn-p btn-sm" onclick="selectClientAndGo(' + cl.id + ')">→ Devis</button></div>' : '')
    + '</div>';
}

function openCarnetModal() {
  $('carnet-modal-search').value = '';
  renderCarnetModal();
  $('carnet-modal').classList.add('open');
}
function closeCarnetModal() { $('carnet-modal').classList.remove('open'); }

function openAddClientModal(fromCarnet) {
  editClientId = null;
  // Généré une seule fois ici et réutilisé comme id définitif à l'enregistrement
  // (saveClient) : les fichiers déjà envoyés pendant que le formulaire est
  // encore ouvert doivent pointer vers le même dossier de stockage que le
  // client une fois créé.
  acDraftId = Date.now();
  acDocs = [];
  $('add-client-title').textContent = 'Nouveau client';
  ['ac-nom','ac-tel','ac-email','ac-adr','ac-ville','ac-siret','ac-tva'].forEach(function(i){ $(i).value=''; });
  $('ac-type').value = 'particulier';
  toggleAcPro();
  var vl = $('ac-veh-list'); if(vl) vl.innerHTML = '';
  addVehicleRow();
  renderAcDocs();
  $('ac-doc-status').textContent = '';
  closeCarnetModal();
  $('add-client-modal').classList.add('open');
}
function closeAddClientModal() { $('add-client-modal').classList.remove('open'); }

// Client professionnel : affiche SIRET / TVA intracom. (repris sur les devis/factures).
function toggleAcPro() {
  var pro = $('ac-type').value === 'pro';
  $('ac-pro-fields').style.display = pro ? '' : 'none';
  $('ac-nom-label').textContent = pro ? 'Raison sociale' : 'Nom / Société';
  $('ac-nom').placeholder = pro ? 'Garage Dupont SARL' : 'Prénom NOM';
}

function editClient(cid) {
  var cl = loadClients().find(function(c){ return c.id === cid; });
  if (!cl) return;
  editClientId = cid;
  acDraftId = cid;
  acDocs = (cl.documents || []).slice();
  $('add-client-title').textContent = 'Modifier le client';
  $('ac-nom').value = cl.nom || '';
  $('ac-tel').value = cl.tel || '';
  $('ac-email').value = cl.email || '';
  $('ac-adr').value = cl.adr || '';
  $('ac-ville').value = cl.ville || '';
  $('ac-siret').value = cl.siret || '';
  $('ac-tva').value = cl.tvaIntra || '';
  $('ac-type').value = cl.type === 'pro' ? 'pro' : 'particulier';
  toggleAcPro();
  // Charger les véhicules multiples
  var vehList = $('ac-veh-list');
  if (vehList) {
    vehList.innerHTML = '';
    var clVehs = cl.vehs && cl.vehs.length ? cl.vehs : (cl.vm ? [{vm:cl.vm,vmo:cl.vmo||'',vmot:cl.vmot||'',van:cl.van||'',vim:cl.vim||''}] : []);
    clVehs.forEach(function(v){ addVehicleRow(v); });
  }
  renderAcDocs();
  $('ac-doc-status').textContent = '';
  $('add-client-modal').classList.add('open');
}

function saveClient() {
  var nom = $('ac-nom').value.trim();
  if (!nom) { alert('Le nom est obligatoire.'); return; }
  var clients = loadClients();
  // Collecter les véhicules depuis les lignes dynamiques
  var vehs = [];
  document.querySelectorAll('#ac-veh-list .veh-row').forEach(function(row) {
    var vm    = row.querySelector('.vr-vm').value.trim();
    var vmo   = row.querySelector('.vr-vmo').value.trim();
    var vmot  = row.querySelector('.vr-vmot').value.trim();
    var van   = row.querySelector('.vr-van').value.trim();
    var vim   = row.querySelector('.vr-vim').value.trim();
    var notes = row.querySelector('.vr-notes').value.trim();
    var photos = row._photos || [];
    var videos = row._videos || [];
    if (vm || vmo || vim) vehs.push({ id: row.dataset.vehId, vm:vm, vmo:vmo, vmot:vmot, van:van, vim:vim, notes:notes, photos:photos, videos:videos });
  });
  // Compatibilité rétro : conserver vm/vmo/etc sur le premier véhicule
  var firstVeh = vehs[0] || {};
  var cl = {
    id: editClientId || acDraftId || Date.now(),
    nom: nom, tel: $('ac-tel').value, email: $('ac-email').value,
    adr: $('ac-adr').value, ville: $('ac-ville').value,
    type: $('ac-type').value === 'pro' ? 'pro' : 'particulier',
    siret: $('ac-type').value === 'pro' ? $('ac-siret').value.trim() : '',
    tvaIntra: $('ac-type').value === 'pro' ? $('ac-tva').value.trim() : '',
    vm: firstVeh.vm||'', vmo: firstVeh.vmo||'', vmot: firstVeh.vmot||'',
    van: firstVeh.van||'', vim: firstVeh.vim||'',
    vehs: vehs,
    documents: acDocs,
  };
  if (editClientId) {
    var i = clients.findIndex(function(c){ return c.id === editClientId; });
    if (i >= 0) clients[i] = cl; else clients.unshift(cl);
  } else {
    clients.unshift(cl);
  }
  saveClients(clients);
  closeAddClientModal();
  renderCarnet();
}

function deleteClient(cid) {
  if (!confirm('Supprimer ce client ?')) return;
  saveClients(loadClients().filter(function(c){ return c.id !== cid; }));
  deleteClientFirebase(cid);
  renderCarnet();
  renderCarnetModal();
}

// Recherche client inline sur le champ "Nom / Société" du formulaire de
// document — même patron que renderRdvClientResults() / renderCodageClientResults().
function renderDocClientResults() {
  var input = $('f-cnom');
  var box = $('f-cnom-results');
  if (!input || !box) return;
  var q = normCodageStr(input.value);
  if (!q) { box.style.display = 'none'; box.innerHTML = ''; return; }
  var matches = loadClients().filter(function(c) {
    var hay = normCodageStr([c.nom, c.tel, c.email, c.vm, c.vmo, c.vim].join(' '));
    return hay.indexOf(q) >= 0;
  }).slice(0, 15);
  box.style.display = 'block';
  box.innerHTML = matches.length ? matches.map(function(c) {
    var veh = (c.vehs && c.vehs[0]) ? (c.vehs[0].vm + ' ' + (c.vehs[0].vmo||'')) : (c.vm ? (c.vm + ' ' + (c.vmo||'')) : '');
    return '<div class="search-result-item" onclick="pickDocClient(' + c.id + ')">'
      + '<div style="font-weight:600;font-size:13px">' + escHtml(c.nom) + '</div>'
      + '<div style="font-size:12px;color:var(--text-dim)">' + escHtml(veh || 'Aucun véhicule enregistré') + '</div>'
      + '</div>';
  }).join('') : '<div style="padding:12px;font-size:12.5px;color:var(--text-muted)">Aucun client trouvé.</div>';
}

function pickDocClient(cid) {
  selectClient(cid);
  $('f-cnom-results').style.display = 'none';
  $('f-cnom-results').innerHTML = '';
  onFormChange();
}

function selectClient(cid) {
  var cl = loadClients().find(function(c){ return c.id === cid; });
  if (!cl) return;
  $('f-cnom').value  = cl.nom   || '';
  $('f-ctel').value  = cl.tel   || '';
  $('f-cemail').value = cl.email || '';
  $('f-cadr').value  = cl.adr   || '';
  $('f-cville').value = cl.ville || '';
  $('f-csiret').value = cl.siret || '';
  $('f-ctva').value = cl.tvaIntra || '';
  closeCarnetModal();
  // Si plusieurs véhicules → afficher le sélecteur
  var vehs = cl.vehs && cl.vehs.length ? cl.vehs
    : (cl.vm ? [{vm:cl.vm,vmo:cl.vmo||'',vmot:cl.vmot||'',van:cl.van||'',vim:cl.vim||''}] : []);
  if (vehs.length > 1) {
    openVehSelect(cid);
  } else if (vehs.length === 1) {
    applyVehicle(vehs[0]);
  }
}

function selectClientAndGo(cid) {
  selectClient(cid);
  showTab('form');
}

// Véhicule saisi dans le formulaire de document (null si vide).
function vehiculeDuForm() {
  var v = { vm: $('f-vm').value.trim(), vmo: $('f-vmo').value.trim(), vmot: $('f-vmot').value.trim(),
            van: $('f-van').value.trim(), vim: $('f-vim').value.trim() };
  return (v.vm || v.vmo || v.vim) ? v : null;
}

function libelleVehicule(v) {
  return [v.vm, v.vmo, v.vim ? '(' + v.vim.toUpperCase() + ')' : ''].filter(Boolean).join(' ');
}

// Véhicules d'une fiche client, y compris l'ancien format à véhicule unique.
function vehiculesDuClient(cl) {
  return cl.vehs && cl.vehs.length ? cl.vehs
    : (cl.vm ? [{ vm:cl.vm, vmo:cl.vmo||'', vmot:cl.vmot||'', van:cl.van||'', vim:cl.vim||'' }] : []);
}

// Même véhicule = même immat (normalisée) ; sans immat, même marque + modèle.
function clientAVehicule(cl, v) {
  var norm = function(x){ return (x || '').toUpperCase().replace(/[\s-]/g, ''); };
  var low = function(x){ return (x || '').trim().toLowerCase(); };
  return vehiculesDuClient(cl).some(function(e) {
    if (norm(v.vim) || norm(e.vim)) return norm(v.vim) === norm(e.vim);
    return low(e.vm) === low(v.vm) && low(e.vmo) === low(v.vmo);
  });
}

function ajouterVehiculeAuClient(cl, v) {
  var vehs = vehiculesDuClient(cl).slice();
  vehs.push({ id: 'cv' + Date.now(), vm: v.vm, vmo: v.vmo, vmot: v.vmot, van: v.van, vim: v.vim, notes: '', photos: [], videos: [] });
  cl.vehs = vehs;
  // Compatibilité rétro : les champs plats reflètent le premier véhicule.
  var first = vehs[0];
  cl.vm = first.vm || ''; cl.vmo = first.vmo || ''; cl.vmot = first.vmot || '';
  cl.van = first.van || ''; cl.vim = first.vim || '';
}

// Enregistrer client depuis le formulaire courant
function saveCurrentClientToCarnet() {
  var nom = $('f-cnom').value.trim();
  if (!nom) { alert('Renseignez le nom du client d\'abord.'); return; }
  var clients = loadClients();
  // Chercher si déjà existant (même nom)
  var existing = clients.find(function(c){ return c.nom.toLowerCase() === nom.toLowerCase(); });
  if (existing && !confirm('Un client "' + nom + '" existe déjà. Mettre à jour ?')) return;
  var siret = $('f-csiret').value.trim(), tva = $('f-ctva').value.trim();
  var vf = vehiculeDuForm();
  if (existing) {
    // Fusion : on met à jour les coordonnées sans perdre véhicules, fichiers, etc.
    existing.tel = $('f-ctel').value; existing.email = $('f-cemail').value;
    existing.adr = $('f-cadr').value; existing.ville = $('f-cville').value;
    if (siret) existing.siret = siret;
    if (tva) existing.tvaIntra = tva;
    if (siret || tva) existing.type = 'pro';
    if (vf && !clientAVehicule(existing, vf)) ajouterVehiculeAuClient(existing, vf);
  } else {
    var cl = {
      id: Date.now(),
      nom: nom, tel: $('f-ctel').value, email: $('f-cemail').value,
      adr: $('f-cadr').value, ville: $('f-cville').value,
      type: (siret || tva) ? 'pro' : 'particulier',
      siret: siret, tvaIntra: tva,
      vehs: [], documents: [],
    };
    if (vf) ajouterVehiculeAuClient(cl, vf);
    clients.unshift(cl);
  }
  saveClients(clients);
  alert('Client enregistré dans le carnet ✓');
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
  var suggestions = buildGainsFromLines(lines);
  if (suggestions.length) {
    $('f-gains').value = suggestions.join('\n');
    previewGainsBadge();
  } else {
    $('f-gains').value = '';
    previewGainsBadge();
    // Feedback
    var btn = event.currentTarget;
    btn.textContent = 'Aucun gain trouvé';
    setTimeout(function(){ btn.textContent = '↺ Auto'; }, 1500);
  }
}

// Afficher les gains comme badges dans le formulaire
function previewGainsBadge() {
  var el = $('gains-badge-preview');
  if (!el) return;
  var raw = ($('f-gains') ? $('f-gains').value : '');
  var items = raw.split('\n').map(function(g){return g.trim();}).filter(Boolean);
  if (!items.length) { el.innerHTML = ''; return; }
  el.innerHTML = items.map(function(g) {
    return '<span style="display:inline-flex;align-items:center;gap:4px;padding:3px 10px;background:rgba(30,144,255,.1);border:1px solid rgba(30,144,255,.2);border-radius:20px;font-size:11px;color:var(--blue)">' + g + '</span>';
  }).join('');
}

var _olsxUrl = null;

function openOlsxModal() {
  olsxDetected = null;
  $('olsx-gains-preview').textContent = 'Sélectionne un véhicule dans le simulateur…';
  $('olsx-import-btn').style.display = 'none';
  $('olsx-modal').classList.add('open');
  loadOlsxIframe();
}

function loadOlsxIframe() {
  var frame = $('olsx-iframe');
  if (!frame || frame.src.indexOf('api.olsx.eu') !== -1) return;
  if (_olsxUrl) { frame.src = _olsxUrl; return; }
  fetch('/.netlify/functions/olsx-token')
    .then(function(r) { return r.json(); })
    .then(function(j) {
      if (!j.url) throw new Error('URL absente');
      _olsxUrl = j.url;
      frame.src = j.url;
    })
    .catch(function() {
      $('olsx-gains-preview').textContent = 'Simulateur indisponible — vérifie OLSX_TOKEN dans les variables Netlify.';
    });
}
function closeOlsxModal() { $('olsx-modal').classList.remove('open'); }

function importOlsxGains() {
  if (!olsxDetected) return;
  currentGains = olsxDetected;
  renderGainsBar();
  // Ajouter les gains numériques OLSX dans f-gains
  var g = olsxDetected;
  var parts = [];
  if (g.chOrig && g.ch) parts.push(g.chOrig + ' ch → ' + g.ch + ' ch (+' + (g.ch - g.chOrig) + ' ch)');
  if (g.nmOrig && g.nm) parts.push(g.nmOrig + ' Nm → ' + g.nm + ' Nm (+' + (g.nm - g.nmOrig) + ' Nm)');
  if (g.conso) parts.push('Consommation : ' + g.conso);
  if (parts.length && $('f-gains')) {
    var existing = $('f-gains').value.trim();
    $('f-gains').value = (existing ? existing + '\n' : '') + parts.join('\n');
    previewGainsBadge();
  }
  closeOlsxModal();
}

function clearGains() {
  currentGains = null;
  renderGainsBar();
}

function renderGainsBar() {
  var bar = $('gains-bar');
  if (!bar) return;
  if (!currentGains) {
    bar.style.display = 'none';
    return;
  }
  var g = currentGains;
  var items = [];
  if (g.chOrig && g.ch)   items.push({ lbl: 'Puissance', val: g.chOrig + ' → ' + g.ch + ' ch (+' + (g.ch - g.chOrig) + ')' });
  if (g.nmOrig && g.nm)   items.push({ lbl: 'Couple',    val: g.nmOrig + ' → ' + g.nm + ' Nm (+' + (g.nm - g.nmOrig) + ')' });
  if (g.conso)             items.push({ lbl: 'Conso',     val: g.conso });
  bar.style.display = 'block';
  $('gains-bar-vals').innerHTML = items.map(function(it) {
    return '<div style="font-size:13px"><strong style="color:var(--green)">' + it.val + '</strong> <span style="color:var(--text-dim);font-size:11px">' + it.lbl + '</span></div>';
  }).join('');
}

// Écouter les messages postMessage de l'iframe OLSX
window.addEventListener('message', function(e) {
  // OLSX envoie les données de gain via postMessage
  if (!e.data) return;
  var d = e.data;
  // Format OLSX : { type: 'olsx_data', ch: 220, chOrig: 180, nm: 380, nmOrig: 320, ... }
  // ou format alternatif selon la version de l'API
  if (d.type === 'olsx_data' || d.ch || d.power || d.horsepower) {
    olsxDetected = {
      ch:     d.ch || d.power || d.horsepower || null,
      chOrig: d.chOrig || d.powerOrig || d.originalHorsepower || null,
      nm:     d.nm || d.torque || null,
      nmOrig: d.nmOrig || d.torqueOrig || null,
      conso:  d.conso || d.consumption || null,
      raw:    d
    };
    // Construire le preview
    var parts = [];
    if (olsxDetected.chOrig && olsxDetected.ch) parts.push(olsxDetected.chOrig + '→' + olsxDetected.ch + ' ch');
    if (olsxDetected.nmOrig && olsxDetected.nm) parts.push(olsxDetected.nmOrig + '→' + olsxDetected.nm + ' Nm');
    if (olsxDetected.conso) parts.push(olsxDetected.conso);
    if (parts.length) {
      $('olsx-gains-preview').textContent = '✓ Gains détectés : ' + parts.join(' · ');
      $('olsx-gains-preview').style.color = 'var(--green)';
      $('olsx-import-btn').style.display = 'inline-flex';
    }
  }
});

// ============================================================
//  TABS (mis à jour avec carnet)
// ============================================================

// ============================================================
//  GESTIONNAIRE CATALOGUE
// ============================================================
var catEditingGroup = null;   // index groupe en cours d'édition
var catEditingItem  = null;   // index item en cours d'édition

function renderCatEditor() {
  var cat = loadCat();
  var el = $('cat-editor');
  if (!el) return;
  if (!cat.length) {
    el.innerHTML = '<div class="empty"><div class="empty-icon">📋</div>Aucun service. Clique sur "+ Ajouter une catégorie".</div>';
    return;
  }
  el.innerHTML = cat.map(function(grp, gi) {
    var items = (grp.items || []).map(function(it, ii) {
      var gainsCount = (it.gains || []).filter(Boolean).length;
      var typeLabel = it.type === 'piece' ? 'Pièce' : (it.type === 'mo' ? 'MO' : '');
      return '<div class="cat-item">'
        + '<div class="cat-item-label">' + escHtml(it.l)
          + (typeLabel ? ' <span class="cat-item-type ' + it.type + '">' + typeLabel + '</span>' : '')
          + (it.ref ? ' <span class="cat-item-ref">Réf. ' + escHtml(it.ref) + '</span>' : '')
          + (gainsCount > 0 ? ' <span style="font-size:10px;color:var(--green);margin-left:6px">✓ ' + gainsCount + ' gain' + (gainsCount>1?'s':'') + '</span>' : '') + '</div>'
        + '<div class="cat-item-price">' + (it.p > 0 ? it.p + ' €' : '<span style="color:var(--text-muted)">Sur devis</span>') + '</div>'
        + '<div class="cat-item-actions">'
          + '<button class="cat-icon-btn" onclick="editCatItem(' + gi + ',' + ii + ')" title="Modifier">✏️</button>'
          + '<button class="cat-icon-btn" onclick="moveCatItem(' + gi + ',' + ii + ',-1)" title="Monter">↑</button>'
          + '<button class="cat-icon-btn" onclick="moveCatItem(' + gi + ',' + ii + ',1)" title="Descendre">↓</button>'
          + '<button class="cat-icon-btn del" onclick="deleteCatItem(' + gi + ',' + ii + ')" title="Supprimer">×</button>'
        + '</div>'
      + '</div>';
    }).join('');
    return '<div class="cat-group">'
      + '<div class="cat-group-head" onclick="toggleCatGroup(this)">'
        + '<div class="cat-group-name">' + escHtml(grp.g) + '</div>'
        + '<div class="cat-group-count">' + (grp.items||[]).length + ' entrée' + ((grp.items||[]).length > 1 ? 's' : '') + '</div>'
        + '<div class="cat-group-actions" onclick="event.stopPropagation()">'
          + '<button class="cat-icon-btn" onclick="renameCatGroup(' + gi + ')" title="Renommer">✏️</button>'
          + '<button class="cat-icon-btn" onclick="moveCatGroup(' + gi + ',-1)" title="Monter">↑</button>'
          + '<button class="cat-icon-btn" onclick="moveCatGroup(' + gi + ',1)" title="Descendre">↓</button>'
          + '<button class="cat-icon-btn del" onclick="deleteCatGroup(' + gi + ')" title="Supprimer la catégorie">×</button>'
        + '</div>'
      + '</div>'
      + '<div class="cat-items" id="cat-group-' + gi + '">'
        + items
        + '<button class="cat-add-item" onclick="addCatItem(' + gi + ')">+ Ajouter une entrée</button>'
      + '</div>'
    + '</div>';
  }).join('');
}

function toggleCatGroup(head) {
  var items = head.nextElementSibling;
  items.style.display = items.style.display === 'none' ? '' : 'none';
}

function escHtml(str) {
  return (str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Édition item ─────────────────────────────────────────────
function openCatModal(gi, ii) {
  catEditingGroup = gi;
  catEditingItem  = ii;
  var cat = loadCat();
  var isNew = ii === null;
  $('cat-modal-title').textContent = isNew ? 'Nouvelle entrée' : 'Modifier l\'entrée';

  // Remplir le select des groupes
  var sel = $('cat-item-group');
  sel.innerHTML = cat.map(function(grp, i) {
    return '<option value="' + i + '"' + (i === gi ? ' selected' : '') + '>' + escHtml(grp.g) + '</option>';
  }).join('');

  if (!isNew) {
    var it = cat[gi].items[ii];
    $('cat-item-label').value = it.l;
    $('cat-item-price').value = it.p;
    $('cat-item-gains').value = (it.gains || []).join('\n');
    $('cat-item-type').value = it.type || 'service';
    $('cat-item-ref').value = it.ref || '';
    $('cat-item-desc').value = it.desc || '';
    $('cat-item-realise').value = (it.realise || []).join('\n');
    $('cat-item-inclus').value = (it.inclus || []).join('\n');
    $('cat-item-garantie').value = (it.garantie || []).join('\n');
  } else {
    $('cat-item-label').value = '';
    $('cat-item-price').value = '';
    $('cat-item-gains').value = '';
    $('cat-item-type').value = 'service';
    $('cat-item-ref').value = '';
    $('cat-item-desc').value = '';
    $('cat-item-realise').value = '';
    $('cat-item-inclus').value = '';
    $('cat-item-garantie').value = '';
  }
  $('cat-item-modal').classList.add('open');
  setTimeout(function(){ $('cat-item-label').focus(); }, 100);
}

function closeCatModal() { $('cat-item-modal').classList.remove('open'); }

function addCatItem(gi) { openCatModal(gi, null); }
function editCatItem(gi, ii) { openCatModal(gi, ii); }

function saveCatItem() {
  var label = $('cat-item-label').value.trim();
  if (!label) { alert('Le nom du service est obligatoire.'); return; }
  var price = parseFloat($('cat-item-price').value) || 0;
  var targetGroup = parseInt($('cat-item-group').value);
  var cat = loadCat();

  var gainsRaw = ($('cat-item-gains').value || '').split('\n').map(function(g){ return g.trim(); }).filter(Boolean);
  var type = $('cat-item-type').value || 'service';
  var ref = $('cat-item-ref').value.trim();
  var desc = $('cat-item-desc').value.trim();
  function lignes(id) { return ($(id).value || '').split('\n').map(function(g){ return g.trim(); }).filter(Boolean); }
  var item = { l: label, p: price, gains: gainsRaw, type: type, ref: ref, desc: desc,
    realise: lignes('cat-item-realise'), inclus: lignes('cat-item-inclus'), garantie: lignes('cat-item-garantie') };

  if (catEditingItem === null) {
    // Nouveau
    cat[targetGroup].items.push(item);
  } else {
    // Modifier — gérer le changement de groupe
    if (targetGroup === catEditingGroup) {
      cat[catEditingGroup].items[catEditingItem] = item;
    } else {
      cat[catEditingGroup].items.splice(catEditingItem, 1);
      cat[targetGroup].items.push(item);
    }
  }
  saveCat(cat);
  closeCatModal();
  renderCatEditor();
}

// ── Suppression / déplacement items ──────────────────────────
function deleteCatItem(gi, ii) {
  if (!confirm('Supprimer ce service ?')) return;
  var cat = loadCat();
  cat[gi].items.splice(ii, 1);
  saveCat(cat);
  renderCatEditor();
}

function moveCatItem(gi, ii, dir) {
  var cat = loadCat();
  var items = cat[gi].items;
  var ni = ii + dir;
  if (ni < 0 || ni >= items.length) return;
  var tmp = items[ii]; items[ii] = items[ni]; items[ni] = tmp;
  saveCat(cat);
  renderCatEditor();
}

// ── Groupes ───────────────────────────────────────────────────
function addCatGroup() {
  $('cat-group-name-input').value = '';
  $('cat-group-modal').classList.add('open');
  setTimeout(function(){ $('cat-group-name-input').focus(); }, 100);
}

function confirmAddGroup() {
  var name = $('cat-group-name-input').value.trim();
  if (!name) { alert('Nom de catégorie obligatoire.'); return; }
  var cat = loadCat();
  cat.push({ g: name, items: [] });
  saveCat(cat);
  $('cat-group-modal').classList.remove('open');
  renderCatEditor();
}

function renameCatGroup(gi) {
  var cat = loadCat();
  var name = prompt('Nouveau nom de la catégorie :', cat[gi].g);
  if (!name || !name.trim()) return;
  cat[gi].g = name.trim();
  saveCat(cat);
  renderCatEditor();
}

function deleteCatGroup(gi) {
  var cat = loadCat();
  if (cat[gi].items.length > 0 && !confirm('Supprimer la catégorie "' + cat[gi].g + '" et ses ' + cat[gi].items.length + ' services ?')) return;
  cat.splice(gi, 1);
  saveCat(cat);
  renderCatEditor();
}

function moveCatGroup(gi, dir) {
  var cat = loadCat();
  var ni = gi + dir;
  if (ni < 0 || ni >= cat.length) return;
  var tmp = cat[gi]; cat[gi] = cat[ni]; cat[ni] = tmp;
  saveCat(cat);
  renderCatEditor();
}

function resetCatalogue() {
  if (!confirm('Réinitialiser le catalogue aux services par défaut ?')) return;
  localStorage.removeItem(CAT_KEY);
  if (db && syncOk) db.collection('config').doc('catalogue').delete().catch(function(){});
  renderCatEditor();
}

function exportCatalogue() {
  var cat = loadCat();
  var json = JSON.stringify(cat, null, 2);
  var blob = new Blob([json], {type:'application/json'});
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'catalogue-areprog.json';
  a.click();
}

// Sync Firebase → catalogue
function syncCatalogueFromFirebase() {
  if (!db) return;
  db.collection('config').doc('catalogue').get()
    .then(function(doc) {
      if (doc.exists && doc.data().cat) {
        localStorage.setItem(CAT_KEY, JSON.stringify(doc.data().cat));
      }
    })
    .catch(function(){});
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

function saveRdvDispo(dispo) {
  localStorage.setItem(RDV_DISPO_KEY, JSON.stringify(dispo));
  if (db && syncOk) {
    db.collection('config').doc('rdvDispo').set(dispo)
      .catch(function(e){ console.warn('Firebase rdvDispo save:', e); });
  }
}

function syncRdvDispoFromFirebase() {
  if (!db) return;
  db.collection('config').doc('rdvDispo').get()
    .then(function(doc) {
      if (doc.exists) localStorage.setItem(RDV_DISPO_KEY, JSON.stringify(doc.data()));
    })
    .catch(function(){});
}

// État en cours d'édition dans la modale (copie de travail, appliquée à
// l'enregistrement seulement au clic sur "Enregistrer").
var dispoDraft = null;

function openRdvDispoModal() {
  dispoDraft = loadRdvDispo();
  renderDispoDays();
  renderDispoHours();
  renderDispoClosures();
  $('rdv-dispo-modal').classList.add('open');
}

function closeRdvDispoModal() {
  $('rdv-dispo-modal').classList.remove('open');
  dispoDraft = null;
}

function renderDispoDays() {
  var el = $('dispo-days');
  if (!el) return;
  el.innerHTML = DISPO_JOURS_LABELS.map(function(label, i) {
    var on = dispoDraft.jours.indexOf(i) >= 0;
    return '<button type="button" class="dispo-day-btn'+(on?' on':'')+'" onclick="toggleDispoDay('+i+')">'+label+'</button>';
  }).join('');
}

function toggleDispoDay(i) {
  var idx = dispoDraft.jours.indexOf(i);
  if (idx >= 0) dispoDraft.jours.splice(idx, 1);
  else dispoDraft.jours.push(i);
  renderDispoDays();
}

function renderDispoHours() {
  var el = $('dispo-hours');
  if (!el) return;
  el.innerHTML = DISPO_HEURES_CANDIDATS.map(function(h) {
    var on = dispoDraft.heures.indexOf(h) >= 0;
    return '<button type="button" class="dispo-hour-chip'+(on?' on':'')+'" onclick="toggleDispoHour(\''+h+'\')">'+h+'</button>';
  }).join('');
}

function toggleDispoHour(h) {
  var idx = dispoDraft.heures.indexOf(h);
  if (idx >= 0) dispoDraft.heures.splice(idx, 1);
  else dispoDraft.heures.push(h);
  dispoDraft.heures.sort();
  renderDispoHours();
}

function renderDispoClosures() {
  var el = $('dispo-closures-list');
  if (!el) return;
  if (!dispoDraft.fermetures.length) {
    el.innerHTML = '<div style="color:var(--text-muted);font-size:12px">Aucune fermeture exceptionnelle programmée.</div>';
    return;
  }
  var sorted = dispoDraft.fermetures.slice().sort(function(a,b){ return (a.date||'').localeCompare(b.date||''); });
  el.innerHTML = sorted.map(function(f) {
    var d = f.date ? f.date.split('-').reverse().join('/') : '?';
    return '<div class="dispo-closure-row"><span><strong>'+d+'</strong>'+(f.label ? ' — '+escHtml(f.label) : '')+'</span>'
      + '<button type="button" onclick="removeDispoClosure(\''+f.date+'\')" style="width:26px;height:26px;background:transparent;border:1px solid var(--border);border-radius:6px;color:var(--text-dim);cursor:pointer;font-size:14px">×</button></div>';
  }).join('');
}

function addDispoClosure() {
  var date = $('dispo-new-date').value;
  if (!date) { alert('Choisissez une date.'); return; }
  var label = $('dispo-new-label').value.trim();
  if (dispoDraft.fermetures.some(function(f){ return f.date === date; })) {
    alert('Cette date est déjà dans la liste.');
    return;
  }
  dispoDraft.fermetures.push({ date: date, label: label });
  $('dispo-new-date').value = '';
  $('dispo-new-label').value = '';
  renderDispoClosures();
}

function removeDispoClosure(date) {
  dispoDraft.fermetures = dispoDraft.fermetures.filter(function(f){ return f.date !== date; });
  renderDispoClosures();
}

function resetRdvDispo() {
  if (!confirm('Réinitialiser les créneaux aux valeurs par défaut (Lun–Sam, 8h–18h, aucune fermeture) ?')) return;
  dispoDraft = JSON.parse(JSON.stringify(RDV_DISPO_DEFAULT));
  renderDispoDays();
  renderDispoHours();
  renderDispoClosures();
}

function saveRdvDispoFromModal() {
  if (!dispoDraft.jours.length) { alert('Sélectionnez au moins un jour ouvert.'); return; }
  if (!dispoDraft.heures.length) { alert('Sélectionnez au moins un créneau horaire.'); return; }
  saveRdvDispo(dispoDraft);
  closeRdvDispoModal();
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
  footer:'AREPROG — Reprogrammation moteur en atelier · Biarritz · Pays Basque (64) · Landes (40)\n06 67 92 46 30 · areprog.fr · Garantie 2 ans sur chaque prestation · 100% réversible',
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
function saveTemplate() {
  localStorage.setItem(TPL_KEY, JSON.stringify(readTplForm()));
  pushTemplateToFirebase();
  alert('Template enregistré ✓');
}
function resetTemplate() {
  if (!confirm('Réinitialiser le template aux valeurs par défaut ?')) return;
  localStorage.removeItem(TPL_KEY);
  fillTplForm(TPL_DEFAULT);
  livePreview();
  pushTemplateToFirebase();
}

// Copie du modèle de document dans Firestore (config/template) : le
// connecteur Claude (netlify/function/mcp) en a besoin pour générer côté
// serveur le PDF des devis/factures qu'il envoie (en-tête, mentions, CGV).
function pushTemplateToFirebase() {
  if (!db || !syncOk) return;
  var tpl = Object.assign({}, loadTemplate(), { cgvDefault: CGV_DEFAULT, updatedAt: new Date().toISOString() });
  db.collection('config').doc('template').set(tpl)
    .catch(function(e){ console.warn('Firebase save template:', e); });
}
// Au démarrage : n'écrase pas un modèle déjà enregistré depuis un autre
// appareil, mais tient le texte des CGV par défaut à jour.
function syncTemplateToFirebase() {
  if (!db || !syncOk) return;
  db.collection('config').doc('template').get().then(function(snap) {
    if (!snap.exists) pushTemplateToFirebase();
    else if (snap.data().cgvDefault !== CGV_DEFAULT) snap.ref.update({ cgvDefault: CGV_DEFAULT });
  }).catch(function(e){ console.warn('Firebase template:', e); });
}
function syncTpl(key,val) {
  var map = {
    nom:['tpl-nom','tpl2-nom'], activite:['tpl-activite','tpl2-activite'],
    zones:['tpl-zones','tpl2-zones'], tel:['tpl-tel','tpl2-tel'],
    web:['tpl-web','tpl2-web'], legal:['tpl-legal','tpl2-legal'],
    footer:['tpl-footer','tpl2-footer'], color:['tpl-color-hex','tpl2-color-hex'],
  };
  if (map[key]) map[key].forEach(function(id){ var el=$(id); if(el&&el.value!==val)el.value=val; });
  livePreview();
}
function readTplForm() {
  function v(id,def){ var el=$(id); return el&&el.value?el.value:def; }
  function ck(id,def){ var el=$(id); return el?el.checked:def; }
  return {
    nom:v('tpl-nom','AREPROG'), activite:v('tpl-activite',TPL_DEFAULT.activite),
    zones:v('tpl-zones',''), tel:v('tpl-tel',''), email:v('tpl-email',''),
    web:v('tpl-web',''), adresse:v('tpl-adresse',''), legal:v('tpl-legal',''),
    footer:v('tpl-footer',TPL_DEFAULT.footer),
    color:v('tpl-color-hex','#1E90FF'), titleColor:v('tpl-title-color-hex','#111111'),
    logoStyle:v('tpl-logo-style','split'),
    showGains:ck('tpl-show-gains',true), showVeh:ck('tpl-show-veh',true),
    showFooter:ck('tpl-show-footer',true), showLegal:ck('tpl-show-legal',true),
    showAnnexe:ck('tpl-show-annexe',true), showCgv:ck('tpl-show-cgv',true),
    // Vide = texte par défaut (CGV_DEFAULT), pour profiter de ses mises à jour
    cgv:(function(){ var t=($('tpl-cgv')?$('tpl-cgv').value:'').trim(); return t===CGV_DEFAULT.trim()?'':t; })(),
    validite:parseInt(v('tpl-validite','30'))||30,
  };
}
function fillTplForm(tpl) {
  var fields=[
    ['tpl-nom',tpl.nom],['tpl-activite',tpl.activite],['tpl-zones',tpl.zones],
    ['tpl-tel',tpl.tel],['tpl-email',tpl.email],['tpl-web',tpl.web],
    ['tpl-adresse',tpl.adresse],['tpl-legal',tpl.legal],['tpl-footer',tpl.footer],
    ['tpl-color-hex',tpl.color],['tpl-color-pick',tpl.color],
    ['tpl-title-color-hex',tpl.titleColor],['tpl-title-color-pick',tpl.titleColor],
    ['tpl2-nom',tpl.nom],['tpl2-activite',tpl.activite],['tpl2-zones',tpl.zones],
    ['tpl2-tel',tpl.tel],['tpl2-web',tpl.web],['tpl2-legal',tpl.legal],
    ['tpl2-footer',tpl.footer],['tpl2-color-hex',tpl.color],['tpl2-color-pick',tpl.color],
  ];
  fields.forEach(function(f){ var el=$(f[0]); if(el) el.value=f[1]||''; });
  var ls=$('tpl-logo-style'); if(ls) ls.value=tpl.logoStyle||'split';
  var ve=$('tpl-validite'); if(ve) ve.value=tpl.validite||30;
  if($('tpl-show-gains'))  $('tpl-show-gains').checked  = tpl.showGains!==false;
  if($('tpl-show-veh'))    $('tpl-show-veh').checked    = tpl.showVeh!==false;
  if($('tpl-show-footer')) $('tpl-show-footer').checked = tpl.showFooter!==false;
  if($('tpl-show-legal'))  $('tpl-show-legal').checked  = tpl.showLegal!==false;
  if($('tpl-show-annexe')) $('tpl-show-annexe').checked = tpl.showAnnexe!==false;
  if($('tpl-show-cgv'))    $('tpl-show-cgv').checked    = tpl.showCgv!==false;
  if($('tpl-cgv'))         $('tpl-cgv').value           = tpl.cgv || CGV_DEFAULT;
}
function syncColorInput(){ var v=$('tpl-color-pick').value; $('tpl-color-hex').value=v; if($('tpl2-color-pick'))$('tpl2-color-pick').value=v; if($('tpl2-color-hex'))$('tpl2-color-hex').value=v; livePreview(); }
function syncColorPicker(){ var v=$('tpl-color-hex').value; if(/^#[0-9a-fA-F]{6}$/.test(v)){$('tpl-color-pick').value=v; if($('tpl2-color-pick'))$('tpl2-color-pick').value=v; if($('tpl2-color-hex'))$('tpl2-color-hex').value=v;} livePreview(); }
function syncTitleColorInput(){ var v=$('tpl-title-color-pick').value; $('tpl-title-color-hex').value=v; livePreview(); }
function syncTitleColorPicker(){ var v=$('tpl-title-color-hex').value; if(/^#[0-9a-fA-F]{6}$/.test(v))$('tpl-title-color-pick').value=v; livePreview(); }
function openTemplateModal(){ fillTplForm(readTplForm()); livePreview(); $('tpl-modal').classList.add('open'); }
function closeTplModal(){ $('tpl-modal').classList.remove('open'); }
function livePreview() {
  var tpl = readTplForm();
  var sampleDoc = {
    type:'devis',num:'DEV-2026-001',date:new Date().toISOString().split('T')[0],
    ech:new Date(Date.now()+30*86400000).toISOString().split('T')[0],statut:'envoyé',
    cn:'Dupont Thomas',ca:'12 rue des Pins',cv:'64100 Bayonne',
    ct:'06 12 34 56 78',ce:'thomas@email.fr',
    vm:'Volkswagen',vmo:'Golf 7 GTI',vmot:'2.0 TSI 220ch',van:'2019',vim:'AB-123-CD',
    lines:[
      {label:'Stage 1 — Reprogrammation moteur (essence & diesel turbo)',qte:1,pu:330,offert:false},
      {label:'Conversion E85 — Bioéthanol natif ECU',qte:1,pu:330,offert:false},
      {label:'Diagnostic ODIS VAG',qte:1,pu:0,offert:true},
    ],
    tvaRate:20,ht:660,tva:132,ttc:792,
    notes:'Prestation réalisée en atelier. Garantie 2 ans. 100% réversible.',
    gains:{ch:220,chOrig:180,nm:380,nmOrig:320},
  };
  var html = renderDocHTML(sampleDoc, tpl);
  var m=$('tpl-mini-preview'); if(m) m.innerHTML=html;
  var l=$('tpl-live-preview'); if(l) l.innerHTML=html;
}

// ============================================================
//  TABS (complet avec template)
// ============================================================
// ============================================================
//  AGENDA — Calendrier + Notifications
// ============================================================
var RDV_KEY = 'ar_rdvs';
var calDate = new Date(); // mois affiché
var calSelected = new Date(); // jour sélectionné
var editingRdvId = null;

// ── Storage RDVs ─────────────────────────────────────────────
function loadRdvs() {
  try { return JSON.parse(localStorage.getItem(RDV_KEY) || '[]'); } catch(e) { return []; }
}
function saveRdvs(arr) {
  localStorage.setItem(RDV_KEY, JSON.stringify(arr));
  if (db && syncOk) {
    // Sauvegarde chaque RDV dans son propre document pour éviter l'écrasement global
    var batch = db.batch();
    arr.forEach(function(rdv) {
      batch.set(db.collection('rdvs').doc(String(rdv.id)), rdv);
    });
    batch.commit().catch(function(e){ console.warn('Firebase rdvs batch:', e); });
  }
}

function saveOneRdv(rdv) {
  if (db && syncOk) {
    db.collection('rdvs').doc(String(rdv.id)).set(rdv)
      .catch(function(e){ console.warn('Firebase rdv save:', e); });
  }
}

function deleteOneRdvFirebase(rdvId) {
  if (db && syncOk) {
    db.collection('rdvs').doc(String(rdvId)).delete()
      .catch(function(e){ console.warn('Firebase rdv delete:', e); });
  }
}

// ── Rendu calendrier ─────────────────────────────────────────
var DOW = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
var MONTHS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

function renderAgenda() {
  renderCalendar();
  renderSideEvents(calSelected);
  renderAutoAlerts();
  fillRdvClientSelect();
}

function calPrev() { calDate.setMonth(calDate.getMonth()-1); renderCalendar(); }
function calNext() { calDate.setMonth(calDate.getMonth()+1); renderCalendar(); }
function calToday() { calDate = new Date(); calSelected = new Date(); renderCalendar(); renderSideEvents(calSelected); }

function renderCalendar() {
  var y = calDate.getFullYear(), m = calDate.getMonth();
  $('cal-month-label').textContent = MONTHS[m] + ' ' + y;

  // Premier lundi avant le 1er du mois
  var first = new Date(y, m, 1);
  var startDow = (first.getDay() + 6) % 7; // lundi=0
  var start = new Date(first); start.setDate(1 - startDow);

  var rdvs = loadRdvs();
  var allDocs = loadDocs();
  var grid = $('cal-grid');
  grid.innerHTML = DOW.map(function(d){ return '<div class="cal-dow">'+d+'</div>'; }).join('');
  var today = new Date(); today.setHours(0,0,0,0);

  for (var i = 0; i < 42; i++) {
    var d = new Date(start); d.setDate(start.getDate() + i);
    var isToday = d.getTime() === today.getTime();
    var isSel = d.toDateString() === calSelected.toDateString();
    var isOther = d.getMonth() !== m;
    var dStr = toDateStr(d);

    var dayRdvs = rdvs.filter(function(r){ return r.date === dStr; });

    var cls = 'cal-cell' + (isToday?' today':'') + (isSel?' selected':'') + (isOther?' other-month':'') + (dayRdvs.length?' has-event':'');
    var evHTML = dayRdvs.slice(0,3).map(function(r){
      return '<div class="cal-event '+r.type+'" onclick="event.stopPropagation();openRdvModal(\''+r.id+'\',null)" title="'+escHtml(r.title)+'">'+escHtml(r.heure?r.heure+' ':'')+escHtml(r.title)+'</div>';
    }).join('');
    if (dayRdvs.length > 3) evHTML += '<div class="cal-more">+' + (dayRdvs.length-3) + '</div>';
    var dayCa = dayRdvs.length ? caDesRdvs(dayRdvs, allDocs) : null;
    if (dayCa && dayCa.nb) evHTML += '<div class="cal-ca" title="CA des documents liés aux RDV du jour">' + fmtEurRond(dayCa.ttc) + '</div>';

    var cell = document.createElement('div');
    cell.className = cls;
    cell.innerHTML = '<div class="cal-day-num">'+d.getDate()+'</div>' + evHTML;
    cell.addEventListener('click', (function(dd){ return function(){ calSelected = new Date(dd); renderCalendar(); renderSideEvents(calSelected); }; })(d));
    grid.appendChild(cell);
  }
}

function renderSideEvents(d) {
  var dStr = toDateStr(d);
  var label = $('side-date-label');
  var today = new Date(); today.setHours(0,0,0,0);
  var isToday = d.getTime() === today.getTime();
  if (label) label.textContent = isToday ? 'Aujourd\'hui — ' + d.getDate() + ' ' + MONTHS[d.getMonth()] : d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();

  var rdvs = loadRdvs().filter(function(r){ return r.date === dStr; });
  rdvs.sort(function(a,b){ return (a.heure||'99:99').localeCompare(b.heure||'99:99'); });

  var el = $('side-events');
  if (!rdvs.length) { el.innerHTML = '<div style="color:var(--text-muted);font-size:13px">Aucun événement</div>'; return; }

  var allDocs = loadDocs();
  var jour = caDesRdvs(rdvs, allDocs);
  var totalHTML = '<div class="rdv-day-total">'
      + '<div class="rdv-day-total-row"><span>💶 CA de la journée</span><strong>' + fmt(jour.ttc) + '</strong></div>'
      + '<div class="rdv-day-total-sub">' + rdvs.length + ' RDV · ' + jour.nb + ' document' + (jour.nb > 1 ? 's' : '')
        + (jour.nb ? ' · ' + fmt(jour.ht) + ' HT' + (jour.paye ? ' · dont ' + fmt(jour.paye) + ' encaissé' : '') : '')
      + '</div>'
    + '</div>';

  el.innerHTML = totalHTML + rdvs.map(function(r) {
    var clientName = '';
    var rdvVehLabel = '';
    if (r.clientId) {
      var cl = loadClients().find(function(c){ return c.id === r.clientId; });
      if (cl) {
        clientName = cl.nom;
        var vehs = cl.vehs && cl.vehs.length ? cl.vehs : (cl.vm ? [{vm:cl.vm,vmo:cl.vmo||'',vmot:cl.vmot||'',van:cl.van||'',vim:cl.vim||''}] : []);
        if (r.vehIdx !== null && r.vehIdx !== undefined && vehs[r.vehIdx]) {
          var v = vehs[r.vehIdx];
          rdvVehLabel = [v.vm,v.vmo,v.vmot,v.van?'('+v.van+')':''].filter(Boolean).join(' ');
          if (v.vim) rdvVehLabel += ' · ' + v.vim.toUpperCase();
        }
      }
    }
    return '<div class="rdv-item '+escHtml(r.type)+'">'
      + '<button class="rdv-del" onclick="deleteRdv(\''+escHtml(r.id)+'\')" title="Supprimer">×</button>'
      + (r.heure ? '<div class="rdv-time">'+escHtml(r.heure)+'</div>' : '')
      + '<div class="rdv-title">'+escHtml(r.title)+'</div>'
      + (clientName ? '<div class="rdv-sub">👤 '+escHtml(clientName)+'</div>' : '')
      + (rdvVehLabel ? '<div class="rdv-sub">🚗 '+escHtml(rdvVehLabel)+'</div>' : '')

      + (r.lieu ? '<div class="rdv-sub">📍 '+escHtml(r.lieu)+'</div>' : '')
      + (r.notes ? '<div class="rdv-sub" style="margin-top:4px;font-style:italic">'+escHtml(r.notes.slice(0,80))+(r.notes.length>80?'…':'')+'</div>' : '')
      + rdvDocsHTML(r, allDocs)
      + '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">'
        + '<button class="btn-s btn-sm" onclick="openRdvModal(\''+r.id+'\',null)">✏️ Modifier</button>'
        + '<button class="btn-s btn-sm" onclick="ajouterDevisAuRdv(\''+escHtml(r.id)+'\')">＋ Devis</button>'
        + '<button class="rdv-confirm-btn" onclick="copyConfirmMsg(\''+r.id+'\')">📋 Copier confirmation</button>'
      + '</div>'
    + '</div>';
  }).join('');
}

// Documents liés à un RDV. Ancien format : un seul `docId` ; désormais
// `docIds[]` (plusieurs devis/factures par RDV). `docId` reste écrit (1er doc)
// pour compatibilité avec les RDV et appareils pas encore migrés.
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
  allDocs = allDocs || loadDocs();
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
    if (d.type === 'facture' && d.statut === 'payé') res.paye += d.ttc || 0;
  });
  return res;
}

function fmtEurRond(n) {
  return Math.round(n).toLocaleString('fr-FR') + ' €';
}

// Liste compacte des documents liés, affichée sur la carte du RDV.
function rdvDocsHTML(r, allDocs) {
  var docs = docsDuRdv(r, allDocs);
  if (!docs.length) return '';
  var ca = caDesRdvs([r], allDocs);
  return '<div class="rdv-docs">'
    + docs.map(function(d) {
        var off = d.statut === 'annulé' || d.type === 'ordre';
        return '<div class="rdv-doc-line' + (off ? ' off' : '') + '" onclick="event.stopPropagation();loadDoc(' + d.id + ')" title="Ouvrir">'
          + '<span>📄 ' + escHtml(RDV_DOC_TYPE_LABEL[d.type] || d.type || '') + ' ' + escHtml(d.num || '') + (d.statut ? ' · ' + escHtml(d.statut) : '') + '</span>'
          + '<span class="rdv-doc-amt">' + fmt(d.ttc || 0) + '</span>'
        + '</div>';
      }).join('')
    + (docs.length > 1 ? '<div class="rdv-doc-line total"><span>Total RDV</span><span class="rdv-doc-amt">' + fmt(ca.ttc) + '</span></div>' : '')
  + '</div>';
}

// RDV auquel rattacher le prochain document enregistré (devis créé depuis
// le bouton "＋ Devis" d'un RDV). Remis à zéro par resetForm / loadDoc.
var _rdvActuel = null;

// Nouveau devis pré-rempli avec le client et le véhicule du RDV ; il sera
// rattaché au RDV à son enregistrement.
function ajouterDevisAuRdv(rdvId) {
  var r = loadRdvs().find(function(x){ return String(x.id) === String(rdvId); });
  if (!r) return;
  resetForm(false);
  _rdvActuel = r.id;
  if (r.clientId) {
    var cl = loadClients().find(function(c){ return c.id === r.clientId; });
    if (cl) {
      $('f-cnom').value = cl.nom || ''; $('f-ctel').value = cl.tel || '';
      $('f-cemail').value = cl.email || ''; $('f-cadr').value = cl.adr || '';
      $('f-cville').value = cl.ville || '';
      $('f-csiret').value = cl.siret || ''; $('f-ctva').value = cl.tvaIntra || '';
      var vehs = vehiculesDuClient(cl);
      var v = (r.vehIdx !== null && r.vehIdx !== undefined && vehs[r.vehIdx]) ? vehs[r.vehIdx] : (vehs.length === 1 ? vehs[0] : null);
      if (v) applyVehicle(v);
    }
  }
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
  localStorage.setItem(RDV_KEY, JSON.stringify(rdvs));
  saveOneRdv(r);
  return true;
}

// Facture créée depuis un devis : on la rattache aux mêmes RDV que le devis.
function lierFactureAuxRdvsDuDevis(devisId, factureId) {
  loadRdvs().forEach(function(r) {
    if (docIdsDuRdv(r).indexOf(devisId) >= 0) lierDocAuRdv(r.id, factureId);
  });
}

function renderAutoAlerts() {
  var el = $('auto-alerts');
  if (!el) return;
  var docs = loadDocs();
  var alerts = [];
  var now = new Date(); now.setHours(0,0,0,0);

  // Devis en attente depuis + de 3 jours
  docs.filter(function(d){ return d.type==='devis' && (d.statut==='envoyé'||d.statut==='accepté'); }).forEach(function(d) {
    var dDate = new Date(d.date);
    var days = Math.floor((now - dDate) / 86400000);
    if (days >= 3) {
      alerts.push({ type:'orange', text: 'Devis '+d.num+' — '+d.cn+' en attente depuis '+days+' jour'+(days>1?'s':''), date: d.date });
    }
  });

  // Factures impayées depuis + de 7 jours
  docs.filter(function(d){ return d.type==='facture' && d.statut!=='payé' && d.statut!=='annulé'; }).forEach(function(d) {
    var dDate = new Date(d.date);
    var days = Math.floor((now - dDate) / 86400000);
    if (days >= 7) {
      alerts.push({ type:'red', text: 'Facture '+d.num+' — '+d.cn+' impayée depuis '+days+' jour'+(days>1?'s':''), date: d.date });
    }
  });

  if (!alerts.length) {
    el.innerHTML = '<div style="color:var(--green);font-size:12px">✓ Aucune alerte en cours</div>';
    return;
  }

  alerts.sort(function(a,b){ return a.type.localeCompare(b.type); });
  el.innerHTML = alerts.map(function(a) {
    return '<div class="alert-item">'
      + '<div class="alert-dot '+a.type+'"></div>'
      + '<div class="alert-text">'+escHtml(a.text)+'<div class="alert-date">'+fmtDate(a.date)+'</div></div>'
    + '</div>';
  }).join('');
}

// ── Modal RDV ────────────────────────────────────────────────
// Lieu pré-rempli pour tout nouveau rendez-vous (modifiable dans le formulaire).
var ADRESSE_GARAGE = '9 boulevard Marcel Dassault, 64200 Biarritz';

function openRdvModal(rdvId) {
  editingRdvId = rdvId;
  fillRdvClientSelect();
  $('rdv-client-search').value = '';
  $('rdv-client-results').style.display = 'none';
  $('rdv-client-results').innerHTML = '';

  if (rdvId) {
    var rdv = loadRdvs().find(function(r){ return r.id === rdvId; });
    if (!rdv) return;
    $('rdv-modal-title').textContent = 'Modifier le rendez-vous';
    $('rdv-title').value = rdv.title || '';
    $('rdv-type').value = rdv.type || 'rdv';
    $('rdv-date').value = rdv.date || '';
    $('rdv-heure').value = rdv.heure || '';
    setRappels(rdv.rappels || (rdv.rappel ? [rdv.rappel] : []));
    $('rdv-client').value = rdv.clientId || '';
    updateRdvVehSelect();
    refreshRdvClientPicked();

    if (rdv.vehIdx !== null && rdv.vehIdx !== undefined && $('rdv-vehicule')) {
      $('rdv-vehicule').value = String(rdv.vehIdx);
    }
    rdvModalDocIds = docIdsDuRdv(rdv);
    fillRdvDocSelect();
    renderRdvModalDocs();
    $('rdv-lieu').value = rdv.lieu || '';
    $('rdv-notes').value = rdv.notes || '';
    $('rdv-delete-btn').style.display = 'inline-flex';
    $('rdv-copy-btn').style.display = 'inline-flex';
  } else {
    $('rdv-modal-title').textContent = 'Nouveau rendez-vous';
    $('rdv-title').value = '';
    $('rdv-type').value = 'rdv';
    $('rdv-date').value = toDateStr(calSelected);
    $('rdv-heure').value = '';
    setRappels([]);
    $('rdv-client').value = '';
    updateRdvVehSelect();
    refreshRdvClientPicked();
    rdvModalDocIds = [];
    fillRdvDocSelect();
    renderRdvModalDocs();
    $('rdv-lieu').value = ADRESSE_GARAGE;
    $('rdv-notes').value = '';
    $('rdv-delete-btn').style.display = 'none';
    $('rdv-copy-btn').style.display = 'none';
  }
  $('rdv-modal').classList.add('open');
  setTimeout(function(){ $('rdv-title').focus(); }, 100);
}

function closeRdvModal() { $('rdv-modal').classList.remove('open'); }

function copyConfirmMsgFromModal() {
  if (editingRdvId) copyConfirmMsg(editingRdvId);
}

function fillRdvClientSelect() {
  var sel = $('rdv-client');
  if (!sel) return;
  var cur = sel.value;
  sel.innerHTML = '<option value="">— Aucun client —</option>'
    + loadClients().map(function(cl) {
        var vLabel = '';
        var vehs = cl.vehs && cl.vehs.length ? cl.vehs : (cl.vm ? [{vm:cl.vm,vmo:cl.vmo||''}] : []);
        if (vehs.length === 1 && vehs[0].vm) vLabel = ' — ' + vehs[0].vm + ' ' + (vehs[0].vmo||'');
        else if (vehs.length > 1) vLabel = ' — ' + vehs.length + ' véhicules';
        return '<option value="'+cl.id+'">' + escHtml(cl.nom) + vLabel + '</option>';
      }).join('');
  if (cur) sel.value = cur;
  updateRdvVehSelect();
}

// Recherche client pour le RDV — même patron que renderCodageClientResults() :
// le <select id="rdv-client"> reste la source de vérité (utilisée partout
// ailleurs dans le module RDV), la recherche ne fait que le piloter.
function renderRdvClientResults() {
  var q = normCodageStr($('rdv-client-search').value);
  var box = $('rdv-client-results');
  if (!q) { box.style.display = 'none'; box.innerHTML = ''; return; }
  var matches = loadClients().filter(function(c) {
    var hay = normCodageStr([c.nom, c.tel, c.email, c.vm, c.vmo, c.vim].join(' '));
    return hay.indexOf(q) >= 0;
  }).slice(0, 15);
  box.style.display = 'block';
  box.innerHTML = matches.length ? matches.map(function(c) {
    var veh = (c.vehs && c.vehs[0]) ? (c.vehs[0].vm + ' ' + (c.vehs[0].vmo||'')) : (c.vm ? (c.vm + ' ' + (c.vmo||'')) : '');
    return '<div class="search-result-item" onclick="pickRdvClient(' + c.id + ')">'
      + '<div style="font-weight:600;font-size:13px">' + escHtml(c.nom) + '</div>'
      + '<div style="font-size:12px;color:var(--text-dim)">' + escHtml(veh || 'Aucun véhicule enregistré') + '</div>'
      + '</div>';
  }).join('') : '<div style="padding:12px;font-size:12.5px;color:var(--text-muted)">Aucun client trouvé.</div>';
}

function pickRdvClient(id) {
  $('rdv-client').value = String(id);
  $('rdv-client-search').value = '';
  $('rdv-client-results').style.display = 'none';
  $('rdv-client-results').innerHTML = '';
  updateRdvVehSelect();
  refreshRdvClientPicked();
  fillRdvDocSelect();
}

function clearRdvClient() {
  $('rdv-client').value = '';
  updateRdvVehSelect();
  refreshRdvClientPicked();
  fillRdvDocSelect();
  $('rdv-client-search').focus();
}

// Affiche le client sélectionné sous forme de puce (nom + tél), à la place
// du <select> qui reste piloté par la recherche.
function refreshRdvClientPicked() {
  var clientId = $('rdv-client').value ? parseInt($('rdv-client').value) : null;
  var cl = clientId ? loadClients().find(function(c){ return c.id === clientId; }) : null;
  var picked = $('rdv-client-picked');
  if (cl) {
    picked.style.display = 'block';
    $('rdv-client-picked-name').textContent = cl.nom + (cl.tel ? ' — ' + cl.tel : '');
  } else {
    picked.style.display = 'none';
  }
}

function updateRdvVehSelect() {
  var clientId = parseInt($('rdv-client').value);
  var row = $('rdv-veh-row');
  var sel = $('rdv-vehicule');
  if (!row || !sel) return;
  if (!clientId) {
    row.style.display = 'none';
    sel.innerHTML = '<option value="">— Tous les véhicules —</option>';
    return;
  }
  var cl = loadClients().find(function(c){ return c.id === clientId; });
  if (!cl) { row.style.display = 'none'; return; }
  var vehs = cl.vehs && cl.vehs.length ? cl.vehs : (cl.vm ? [{vm:cl.vm,vmo:cl.vmo||'',vmot:cl.vmot||'',van:cl.van||'',vim:cl.vim||''}] : []);
  if (vehs.length <= 1) {
    row.style.display = 'none';
    return;
  }
  // Plusieurs véhicules → afficher le select
  row.style.display = 'block';
  sel.innerHTML = '<option value="">— Tous les véhicules —</option>'
    + vehs.map(function(v, i) {
        var label = [v.vm, v.vmo, v.vmot, v.van?'('+v.van+')':''].filter(Boolean).join(' ');
        return '<option value="'+i+'">' + escHtml(label) + (v.vim?' · '+escHtml(v.vim.toUpperCase()):'') + '</option>';
      }).join('');
}

var RDV_DOC_TYPE_LABEL = { devis: 'Devis', facture: 'Facture', ordre: 'Ordre' };

// Documents liés au RDV en cours d'édition dans la modale.
var rdvModalDocIds = [];

// Sélecteur "＋ Ajouter un document" de la modale. Une fois un client
// sélectionné, on ne propose que SES documents (même rapprochement par nom
// que showClientHistory, les docs n'ayant pas de clientId) — sinon les 50
// derniers documents, tous clients confondus. Les documents déjà liés sont
// masqués.
function fillRdvDocSelect() {
  var sel = $('rdv-doc');
  if (!sel) return;
  var clientId = $('rdv-client') && $('rdv-client').value ? parseInt($('rdv-client').value) : null;
  var cl = clientId ? loadClients().find(function(c){ return c.id === clientId; }) : null;
  var docs = cl
    ? loadDocs().filter(function(d){ return d.cn && d.cn.trim().toLowerCase() === (cl.nom || '').trim().toLowerCase(); })
    : loadDocs().slice(0, 50);
  docs = docs.filter(function(d){ return rdvModalDocIds.indexOf(d.id) < 0; });
  sel.innerHTML = (cl && !docs.length ? '<option value="">— Aucun autre document pour ce client —</option>' : '<option value="">＋ Ajouter un document…</option>')
    + docs.map(function(d){
        var label = escHtml(d.num) + ' — ' + (RDV_DOC_TYPE_LABEL[d.type] || d.type || '') + ' — ' + fmt(d.ttc || 0);
        if (!cl) label += ' — ' + escHtml(d.cn || '');
        return '<option value="'+d.id+'">' + label + '</option>';
      }).join('');
  sel.value = '';
}

function ajouterDocRdvModal() {
  var v = $('rdv-doc').value;
  if (!v) return;
  var id = parseInt(v);
  if (rdvModalDocIds.indexOf(id) < 0) rdvModalDocIds.push(id);
  fillRdvDocSelect();
  renderRdvModalDocs();
}

function retirerDocRdvModal(id) {
  rdvModalDocIds = rdvModalDocIds.filter(function(x){ return x !== id; });
  fillRdvDocSelect();
  renderRdvModalDocs();
}

function renderRdvModalDocs() {
  var box = $('rdv-docs-list');
  if (!box) return;
  if (!rdvModalDocIds.length) { box.innerHTML = '<div class="rdv-docs-empty">Aucun document lié</div>'; return; }
  var allDocs = loadDocs();
  var fake = { docIds: rdvModalDocIds };
  var ca = caDesRdvs([fake], allDocs);
  box.innerHTML = rdvModalDocIds.map(function(id) {
      var d = allDocs.find(function(x){ return x.id === id; });
      var label = d ? (RDV_DOC_TYPE_LABEL[d.type] || d.type || '') + ' ' + (d.num || '') + ' — ' + (d.cn || '') : 'Document introuvable';
      return '<div class="rdv-doc-line">'
        + '<span>📄 ' + escHtml(label) + '</span>'
        + '<span style="display:flex;align-items:center;gap:8px"><span class="rdv-doc-amt">' + (d ? fmt(d.ttc || 0) : '') + '</span>'
        + '<button type="button" class="rdv-doc-x" onclick="retirerDocRdvModal(' + id + ')" title="Retirer">×</button></span>'
      + '</div>';
    }).join('')
    + '<div class="rdv-doc-line total"><span>Total RDV</span><span class="rdv-doc-amt">' + fmt(ca.ttc) + '</span></div>';
}

function saveRdv() {
  var title = $('rdv-title').value.trim();
  if (!title) { alert('Le titre est obligatoire.'); return; }
  var rdvDate = $('rdv-date').value;
  if (!rdvDate) { alert('La date est obligatoire.'); return; }

  var rdvs = loadRdvs();
  var existing = editingRdvId ? rdvs.find(function(r){ return r.id === editingRdvId; }) : null;
  var rappels = getRappels();

  // Préserver rappelsSent existants, mais élaguer aux minutes toujours présentes dans rappels
  var prevSent = (existing && existing.rappelsSent) ? existing.rappelsSent : [];
  var rappelsSent = prevSent.filter(function(m){ return rappels.indexOf(m) >= 0; });

  var heure = $('rdv-heure').value;
  // fireISO : timestamp UTC absolu utilisé par le cron serveur (TZ-safe)
  var fireISO = heure ? new Date(rdvDate+'T'+heure).toISOString() : null;

  var rdvClientId = $('rdv-client').value ? parseInt($('rdv-client').value) : null;
  var rdvClient = rdvClientId ? loadClients().find(function(c){ return c.id === rdvClientId; }) : null;

  var rdv = {
    id:        editingRdvId || String(Date.now()),
    title:     title,
    type:      $('rdv-type').value,
    date:      rdvDate,
    heure:     heure,
    rappels:   rappels,
    rappelsSent: rappelsSent,
    fireISO:   fireISO,
    clientId:  rdvClientId,
    clientNom: rdvClient ? rdvClient.nom : '',
    clientTel: rdvClient ? (rdvClient.tel || '') : '',
    vehIdx:    $('rdv-vehicule') && $('rdv-vehicule').value !== '' ? parseInt($('rdv-vehicule').value) : null,
    docIds:    rdvModalDocIds.slice(),
    docId:     rdvModalDocIds.length ? rdvModalDocIds[0] : null,

    lieu:      $('rdv-lieu').value,
    notes:     $('rdv-notes').value,
  };

  if (editingRdvId) {
    // Annuler les timers existants pour ce rdv avant de reprogrammer
    cancelRdvTimers(editingRdvId);
    var i = rdvs.findIndex(function(r){ return r.id === editingRdvId; });
    if (i >= 0) rdvs[i] = rdv; else rdvs.push(rdv);
  } else {
    rdvs.push(rdv);
  }
  localStorage.setItem(RDV_KEY, JSON.stringify(rdvs));
  saveOneRdv(rdv);

  // Programmer le rappel (timers live) + rattrapage immédiat si besoin
  scheduleRdvNotif(rdv);
  runRappelCheck();

  closeRdvModal();
  renderCalendar();
  renderSideEvents(calSelected);
}

function deleteRdv(rdvId) {
  if (!confirm('Supprimer ce rendez-vous ?')) return;
  cancelRdvTimers(rdvId);
  var remaining = loadRdvs().filter(function(r){ return r.id !== rdvId; });
  localStorage.setItem(RDV_KEY, JSON.stringify(remaining));
  deleteOneRdvFirebase(rdvId);
  renderCalendar();
  renderSideEvents(calSelected);
}

function deleteRdvFromModal() {
  if (!editingRdvId) return;
  deleteRdv(editingRdvId);
  closeRdvModal();
}

// ══════════════════════════════════════════════════════════════
//  EMAIL (Resend, via la fonction Netlify send-email) — Rappels RDV + Envoi devis/factures
// ══════════════════════════════════════════════════════════════
var NOTIF_EMAIL       = 'arthur@areprog.fr'; // destinataire des notifs internes + reply-to client
var notifTimer        = null;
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

function addRappelRow(val) {
  var list = $('rdv-rappels-list');
  if (!list) return;
  var opts = RAPPEL_OPTIONS.map(function(o) {
    return '<option value="'+o.v+'"'+(o.v===(val||'1440')?' selected':'')+'>'+o.l+'</option>';
  }).join('');
  var div = document.createElement('div');
  div.className = 'rappel-row';
  div.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:4px';
  div.innerHTML = '<select style="flex:1;padding:8px 10px;background:var(--bg3);border:1px solid var(--border);border-radius:7px;color:var(--text);font-size:13px">'+opts+'</select>'
    + '<button type="button" onclick="this.parentElement.remove()" style="width:30px;height:32px;background:transparent;border:1px solid var(--border);border-radius:6px;color:var(--text-dim);cursor:pointer;font-size:16px">×</button>';
  list.appendChild(div);
}

function getRappels() {
  var vals = [];
  document.querySelectorAll('#rdv-rappels-list .rappel-row select').forEach(function(sel) {
    var v = parseInt(sel.value);
    if (v > 0 && vals.indexOf(v) < 0) vals.push(v);
  });
  return vals;
}

function setRappels(arr) {
  var list = $('rdv-rappels-list');
  if (!list) return;
  list.innerHTML = '';
  if (!arr || !arr.length) { addRappelRow('1440'); return; }
  arr.forEach(function(v) { addRappelRow(String(v)); });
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

  var cl = rdv.clientId ? loadClients().find(function(c){ return c.id===rdv.clientId; }) : null;
  var vehs = cl && cl.vehs && cl.vehs.length ? cl.vehs : (cl&&cl.vm?[{vm:cl.vm,vmo:cl.vmo||'',vmot:cl.vmot||'',van:cl.van||''}]:[]);
  var selV = (rdv.vehIdx!=null && vehs[rdv.vehIdx]) ? vehs[rdv.vehIdx] : vehs[0];
  var vehLabel = selV ? [selV.vm,selV.vmo,selV.vmot,selV.van?'('+selV.van+')':''].filter(Boolean).join(' ') : '';
  var opt = RAPPEL_OPTIONS.find(function(o){ return parseInt(o.v)===minutes; });
  var label = opt ? opt.l : minutes+' min avant';

  var row = function(l, v) { return v ? '<tr><td style="padding:4px 12px 4px 0;color:#666">'+l+'</td><td style="padding:4px 0"><strong>'+escHtml(v)+'</strong></td></tr>' : ''; };
  var subject = 'Rappel RDV — ' + (rdv.title||'Sans titre') + ' (' + label + ')';
  var html = '<table style="font-family:sans-serif;font-size:14px;border-collapse:collapse">'
    + row('Titre', rdv.title) + row('Date', rdv.date ? fmtDate(rdv.date) : '')
    + row('Heure', rdv.heure||'Non précisée') + row('Lieu', rdv.lieu||'Non précisé')
    + row('Client', cl ? cl.nom : 'Non précisé') + row('Véhicule', vehLabel||'Non précisé')
    + row('Notes', rdv.notes) + row('Rappel', label) + '</table>';

  return envoyerEmail(NOTIF_EMAIL, subject, html, null, null, { type: 'rdv-rappel', ref: rdv.title || '' }).then(function(r){
    markRappelSent(rdv.id, minutes);
    if (!(r && r.desactive)) showNotifBanner('📧', 'Rappel envoyé', rdv.title||'');
    delete _rappelInFlight[key];
  }).catch(function(e){
    console.error('Rappel email:', e);
    var msg = (e && (e.text || e.message)) || 'Erreur inconnue';
    showNotifBanner('⚠️', 'Erreur envoi rappel', msg);
    delete _rappelInFlight[key];
    throw e;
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
  updateRappelIndicator();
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

function updateRappelIndicator() {
  var el = document.getElementById('rappel-heartbeat');
  if (!el) return;
  var d = new Date();
  var hh = String(d.getHours()).padStart(2,'0');
  var mm = String(d.getMinutes()).padStart(2,'0');
  el.textContent = '⏱ Rappels : ' + hh + ':' + mm;
}

function maybeShowInstallHint() {} // supprimé

function checkTodayNotifs() {
  // 1. Rattrapage immédiat des rappels ratés (navigateur fermé, etc.)
  runRappelCheck();
  // 2. Timers live pour les rappels à venir dans cette session
  loadRdvs().forEach(function(r){ scheduleRdvNotif(r); });
  // 3. Démarrer la boucle de rattrapage périodique
  if (!_rappelLoopInterval) {
    _rappelLoopInterval = setInterval(runRappelCheck, RAPPEL_LOOP_MS);
  }

  // Alertes factures impayées — dédup journalier (évite un envoi à chaque reload)
  if (!firebase.auth().currentUser) return;
  var todayKey = new Date().toISOString().slice(0,10);
  if (localStorage.getItem('ar_last_facture_alert_day') === todayKey) return;
  var now = new Date(); now.setHours(0,0,0,0);
  var sent = false;
  loadDocs().filter(function(d){ return d.type==='facture'&&d.statut!=='payé'&&d.statut!=='annulé'; }).forEach(function(d) {
    var days = Math.floor((now - new Date(d.date))/86400000);
    if (days===7||days===14||days===30) {
      sent = true;
      setTimeout(function(){
        var subject = 'Facture impayée — '+(d.cn||'')+' — depuis '+days+' jours';
        var html = '<p>Montant : <strong>'+fmt(d.ttc||0)+'</strong> · Ref : '+escHtml(d.num||'')+'</p>'
          + '<p>Véhicule : '+escHtml([d.vm,d.vmo].filter(Boolean).join(' '))+'</p>';
        envoyerEmail(NOTIF_EMAIL, subject, html, null, null, { type: 'impaye-alerte', ref: d.num || '' }).catch(function(){});
      }, 5000);
    }
  });
  if (sent) localStorage.setItem('ar_last_facture_alert_day', todayKey);
}

// ══════════════════════════════════════════════════════════════
//  ENVOI DEVIS / FACTURES PAR EMAIL
// ══════════════════════════════════════════════════════════════
var _emailDocPdfB64 = null;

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

// Autres devis/factures/ordres du même client (rapproché par nom, comme
// showClientHistory), triés du plus récent au plus ancien — permet de
// changer de document à joindre sans quitter la modale d'envoi.
function clientDocsFor(doc) {
  var name = ((doc && doc.cn) || '').trim().toLowerCase();
  if (!name) return doc ? [doc] : [];
  return loadDocs()
    .filter(function(d){ return (d.cn||'').trim().toLowerCase() === name; })
    .sort(function(a,b){ return String(b.date||'').localeCompare(String(a.date||'')); });
}

// Photos déjà présentes sur la fiche véhicule du client (carnet clients),
// rapprochées via l'immatriculation puis marque+modèle du document ; à
// défaut de correspondance, on propose les photos de tous ses véhicules.
function findVehiclePhotosForDoc(doc) {
  if (!doc) return [];
  var cl = loadClients().find(function(c){ return (c.nom||'').trim().toLowerCase() === (doc.cn||'').trim().toLowerCase(); });
  if (!cl) return [];
  var vehs = cl.vehs && cl.vehs.length ? cl.vehs : (cl.vm ? [{vm:cl.vm,vmo:cl.vmo||'',vim:cl.vim||'',photos:cl.photos||[]}] : []);
  var match = null;
  if (doc.vim) match = vehs.find(function(v){ return v.vim && v.vim.toUpperCase() === doc.vim.toUpperCase(); });
  if (!match && (doc.vm || doc.vmo)) match = vehs.find(function(v){ return (v.vm||'') === (doc.vm||'') && (v.vmo||'') === (doc.vmo||''); });
  if (match) return match.photos || [];
  var all = [];
  vehs.forEach(function(v){ (v.photos||[]).forEach(function(p){ all.push(p); }); });
  return all;
}

// Photos ajoutées juste pour cet envoi (redimensionnées côté client, pas
// persistées sur la fiche véhicule) — {name, base64, contentType}.
var _sendAdHocPhotos = [];

function sendDocByEmail() {
  populateSendEmailModal(_currentDocForEmail);
  $('send-email-modal').classList.add('open');
}

// Ouvre la fenêtre d'envoi pré-remplie avec l'e-mail préparé par Claude
// (doc.envoiPropose, écrit par netlify/function/mcp). Le connecteur ne peut
// pas envoyer lui-même : l'envoi ne part qu'au clic sur « Envoyer » ici,
// avec le PDF officiel généré par la gestion.
function ouvrirEnvoiPropose(docId) {
  var doc = loadDocs().find(function(d){ return d.id === docId; });
  if (!doc) { alert('Document introuvable (synchronisation en cours ?).'); return; }
  previewDoc(doc.id);
  sendDocByEmail();
  var p = doc.envoiPropose;
  if (!p) return;
  if (p.to) $('send-to-email').value = p.to;
  if (p.sujet) $('send-subject').value = p.sujet;
  if (p.message) $('send-message').value = p.message;
  var info = $('send-last-info');
  info.textContent = '🤖 Préparé par Claude le ' + new Date(p.at).toLocaleString('fr-FR', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})
    + ' — vérifiez le PDF et le message, puis cliquez sur Envoyer.'
    + (doc.lastEmailAt ? ' (Déjà envoyé le ' + new Date(doc.lastEmailAt).toLocaleDateString('fr-FR') + ' à ' + (doc.lastEmailTo || '') + ')' : '');
  info.style.display = 'block';
}

// Lien direct depuis Claude : /gestion?envoi=<id du document>
function ouvrirEnvoiDepuisUrl() {
  var m = /[?&]envoi=(\d+)/.exec(location.search);
  if (!m) return;
  history.replaceState(null, '', location.pathname);
  showTab('envois');
  ouvrirEnvoiPropose(Number(m[1]));
}

function onSendDocChange() {
  var id = Number($('send-doc-select').value);
  var doc = loadDocs().find(function(d){ return d.id === id; });
  if (!doc) return;
  _currentDocForEmail = doc;
  populateSendEmailModal(doc);
}

function populateSendEmailModal(doc) {
  doc = doc || {};
  $('send-to-email').value = doc.ce || '';

  var tpl = loadTemplate();
  var type = docTypeLabel(doc);
  $('send-subject').value = buildDefaultSubject(doc, tpl, type);
  $('send-message').value = buildDefaultMessage(doc, tpl, type);
  $('send-opt-recap').checked = true;
  $('send-opt-pj').checked = true;
  $('send-opt-avis').checked = true;
  $('send-opt-avis-row').style.display = type === 'Facture' ? 'flex' : 'none';
  $('send-opt-paie').checked = true;
  $('send-opt-paie-row').style.display = docPayableEnLigne(doc) ? 'flex' : 'none';

  var lastInfo = $('send-last-info');
  if (doc.lastEmailAt) {
    lastInfo.textContent = '✉️ Déjà envoyé le ' + new Date(doc.lastEmailAt).toLocaleString('fr-FR', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}) + ' à ' + (doc.lastEmailTo || '');
    lastInfo.style.display = 'block';
  } else {
    lastInfo.style.display = 'none';
  }

  var docs = clientDocsFor(doc);
  var docRow = $('send-doc-row'), docSel = $('send-doc-select');
  if (docs.length > 1) {
    docSel.innerHTML = docs.map(function(d) {
      return '<option value="' + d.id + '"' + (d.id === doc.id ? ' selected' : '') + '>'
        + docTypeLabel(d) + ' ' + escHtml(d.num || '') + ' — ' + fmtDate(d.date) + ' — ' + fmt(d.ttc || 0) + '</option>';
    }).join('');
    docRow.style.display = 'block';
  } else {
    docRow.style.display = 'none';
  }

  _sendAdHocPhotos = [];
  renderSendAdHocPhotos();
  renderSendExistingPhotos(doc);

  $('send-email-status').style.display = 'none';
  $('send-photo-status').textContent = '';
  $('send-email-confirm-btn').disabled = false;
  $('send-email-confirm-btn').textContent = '📧 Envoyer';
}

function renderSendExistingPhotos(doc) {
  var el = $('send-photo-existing');
  var photos = findVehiclePhotosForDoc(doc);
  if (!photos.length) { el.innerHTML = ''; return; }
  el.innerHTML = photos.map(function(p) {
    return '<label style="position:relative;display:inline-block;width:64px;height:48px;border-radius:6px;overflow:hidden;border:1px solid var(--border);cursor:pointer;background:var(--bg3) center/cover no-repeat;background-image:url(\'' + escHtml(p.url) + '\')" title="' + escHtml(p.name || '') + '">'
      + '<input type="checkbox" class="send-photo-cb" data-url="' + escHtml(p.url) + '" data-name="' + escHtml(p.name || 'photo.jpg') + '" style="position:absolute;top:3px;left:3px;width:15px;height:15px;margin:0"/>'
      + '</label>';
  }).join('');
}

async function addSendAdHocPhotos(input) {
  var files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length) return;
  var status = $('send-photo-status');
  for (var i = 0; i < files.length; i++) {
    status.textContent = 'Préparation ' + (i + 1) + '/' + files.length + '…';
    status.style.color = 'var(--text-dim)';
    try {
      var img = await resizeImage(files[i], 1200);
      if (!img) throw new Error('Image illisible : ' + (files[i].name || ''));
      _sendAdHocPhotos.push({ name: safeUploadName(files[i].name || 'photo', 'jpg'), base64: img.base64, contentType: img.contentType });
      renderSendAdHocPhotos();
    } catch(e) {
      status.textContent = '✗ ' + e.message;
      status.style.color = 'var(--red)';
      return;
    }
  }
  status.textContent = '';
}

function renderSendAdHocPhotos() {
  var el = $('send-photo-adhoc');
  if (!_sendAdHocPhotos.length) { el.innerHTML = ''; return; }
  el.innerHTML = _sendAdHocPhotos.map(function(p, i) {
    return '<div class="veh-thumb" style="width:64px;height:48px;background-image:url(\'data:' + p.contentType + ';base64,' + p.base64 + '\')">'
      + '<div class="veh-thumb-acts"><button type="button" onclick="removeSendAdHocPhoto(' + i + ')" title="Retirer">🗑</button></div>'
      + '</div>';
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

// Télécharge une photo déjà hébergée (Firebase Storage) et la renvoie en
// base64, pour pouvoir la joindre à l'email au même titre que le PDF.
function urlToBase64(url) {
  return fetch(url).then(function(r) {
    if (!r.ok) throw new Error('Téléchargement d\'une photo jointe échoué');
    return r.blob();
  }).then(function(blob) { return fileToBase64(blob); });
}

async function confirmSendEmail() {
  var toEmail = $('send-to-email').value.trim();
  if (!toEmail || !toEmail.includes('@')) {
    showSendStatus('error', 'Email invalide.');
    return;
  }
  var subject = $('send-subject').value.trim();
  if (!subject) {
    showSendStatus('error', 'L\'objet du mail est obligatoire.');
    return;
  }

  var btn = $('send-email-confirm-btn');
  btn.disabled = true;
  btn.textContent = 'Génération PDF…';

  try {
    var pdfB64 = await generatePdfBase64();
    var doc = _currentDocForEmail || {};
    var filename = buildPdfTitle(doc) + '.pdf';

    // Les fonctions Netlify coupent la connexion (sans réponse HTTP propre,
    // juste "Load failed"/"Failed to fetch") au-delà d'~6 Mo de requête —
    // on vérifie donc ici, avant l'envoi, avec la même limite que le serveur
    // (send-email.js) pour donner un message clair plutôt qu'une erreur réseau.
    var MAX_PDF_B64 = 4 * 1024 * 1024;
    if (pdfB64.length > MAX_PDF_B64) {
      throw new Error('Le PDF généré est trop volumineux pour être envoyé par email (~' + Math.round(pdfB64.length / 1024 / 1024 * 0.75) + ' Mo). Réduisez le nombre de lignes/pages, ou retirez des images, puis réessayez.');
    }

    var attachments = [{ filename: filename, content: pdfB64 }];

    var checkedPhotos = Array.prototype.slice.call(document.querySelectorAll('#send-photo-existing .send-photo-cb:checked'));
    if (checkedPhotos.length) {
      btn.textContent = 'Préparation des photos…';
      for (var i = 0; i < checkedPhotos.length; i++) {
        var cb = checkedPhotos[i];
        attachments.push({ filename: cb.dataset.name || ('photo-' + (i + 1) + '.jpg'), content: await urlToBase64(cb.dataset.url) });
      }
    }
    _sendAdHocPhotos.forEach(function(p) { attachments.push({ filename: p.name, content: p.base64 }); });

    var MAX_TOTAL_B64 = 5 * 1024 * 1024;
    var totalB64 = attachments.reduce(function(s, a){ return s + a.content.length; }, 0);
    if (totalB64 > MAX_TOTAL_B64) {
      throw new Error('Le PDF et les photos jointes dépassent la taille maximale autorisée pour un envoi (~' + Math.round(totalB64 / 1024 / 1024 * 0.75) + ' Mo). Retirez une ou plusieurs photos, puis réessayez.');
    }

    btn.textContent = 'Envoi en cours…';
    var tpl = loadTemplate();
    var message = $('send-message').value;
    var type = docTypeLabel(doc);
    var opts = {
      recap: $('send-opt-recap').checked,
      pj:    $('send-opt-pj').checked,
      avis:  $('send-opt-avis').checked,
    };
    if ($('send-opt-paie').checked && docPayableEnLigne(doc)) {
      opts.lienPaiement = lienPaiementDoc(doc);
      opts.resteDu = montantEnLigne(doc);
    }
    var html = buildDocEmailHtml(doc, tpl, type, message, opts);

    await envoyerEmail(toEmail, subject, html, NOTIF_EMAIL, attachments);

    // Trace de l'envoi sur le document (visible dans la liste + réouverture
    // de cette fenêtre) et passage automatique "Créé" → "Envoyé".
    if (doc.id) {
      var docs = loadDocs();
      var idx = docs.findIndex(function(d){ return d.id === doc.id; });
      if (idx >= 0) {
        docs[idx].lastEmailAt = new Date().toISOString();
        docs[idx].lastEmailTo = toEmail;
        if (docs[idx].statut === 'créé') docs[idx].statut = 'envoyé';
        docs[idx].envoiPropose = null; // proposition de Claude traitée
        // La facture embarque désormais directement le lien d'avis Google
        // (voir buildDocEmailHtml) : on trace la demande comme pour l'envoi
        // manuel, pour que le bouton ⭐ de la liste reflète l'état réel — sauf
        // si le bloc a été décoché pour cet envoi, auquel cas il n'a pas été
        // proposé au client.
        if (type === 'Facture' && opts.avis) {
          docs[idx].avisEmailAt = new Date().toISOString();
          docs[idx].avisEmailTo = toEmail;
        }
        saveDocs(docs);
        _currentDocForEmail = docs[idx];
        renderDash();
        if ($('t-liste') && $('t-liste').classList.contains('on')) renderListe();
      }
    }

    showSendStatus('success', 'Email envoyé à '+toEmail+' ✓');
    btn.textContent = '✓ Envoyé !';
    setTimeout(function(){ $('send-email-modal').classList.remove('open'); }, 2000);
    showNotifBanner('📧', 'Email envoyé !', type+' '+doc.num+' → '+toEmail);

  } catch(e) {
    console.error('Envoi email doc:', e);
    var msg = e.text || e.message || 'Réessayez.';
    // "Load failed" (Safari) / "Failed to fetch" (Chrome) = échec réseau brut,
    // sans réponse du serveur : le message générique du navigateur n'aide pas
    // l'utilisateur, on l'oriente vers les causes les plus probables.
    if (/load failed|failed to fetch|networkerror/i.test(msg)) {
      msg = 'Connexion au serveur interrompue pendant l\'envoi (souvent : PDF trop volumineux, ou coupure réseau). Réessayez ; si ça persiste avec ce document, vérifiez son nombre de pages.';
    }
    showSendStatus('error', 'Erreur : ' + msg);
    btn.disabled = false;
    btn.textContent = '📧 Envoyer';
  }
}

function showSendStatus(type, msg) {
  var el = $('send-email-status');
  el.style.display = 'block';
  el.style.background = type==='success'?'rgba(34,197,94,.1)':'rgba(239,68,68,.1)';
  el.style.color = type==='success'?'var(--green)':'var(--red)';
  el.style.border = '1px solid '+(type==='success'?'rgba(34,197,94,.2)':'rgba(239,68,68,.2)');
  el.textContent = msg;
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
  var prenom = (doc.cn || '').split(' ')[0] || '';
  $('avis-message').value = 'Bonjour' + (prenom ? ' ' + prenom : '') + ',\n\n'
    + 'Merci d\'avoir fait confiance à AREPROG. Si vous êtes satisfait(e) de l\'intervention, '
    + 'un avis Google nous aiderait beaucoup à nous faire connaître.\n\n'
    + 'Cordialement,\nAREPROG';
  var lastInfo = $('avis-last-info');
  if (doc.avisEmailAt) {
    lastInfo.textContent = '⭐ Déjà demandé le ' + new Date(doc.avisEmailAt).toLocaleString('fr-FR', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}) + ' à ' + (doc.avisEmailTo || '');
    lastInfo.style.display = 'block';
  } else {
    lastInfo.style.display = 'none';
  }
  $('avis-status').style.display = 'none';
  $('avis-confirm-btn').disabled = false;
  $('avis-confirm-btn').textContent = '⭐ Envoyer';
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
  var toEmail = $('avis-to-email').value.trim();
  if (!toEmail || !toEmail.includes('@')) {
    showAvisStatus('error', 'Email invalide.');
    return;
  }
  var btn = $('avis-confirm-btn');
  btn.disabled = true;
  btn.textContent = 'Envoi en cours…';
  try {
    var doc = _currentDocForAvis || {};
    var tpl = loadTemplate();
    var message = $('avis-message').value;
    var subject = (tpl.nom || 'AREPROG') + ' — Votre avis compte pour nous';
    var html = buildAvisEmailHtml(tpl, message);

    await envoyerEmail(toEmail, subject, html, NOTIF_EMAIL);

    if (doc.id) {
      var docs = loadDocs();
      var idx = docs.findIndex(function(d){ return d.id === doc.id; });
      if (idx >= 0) {
        docs[idx].avisEmailAt = new Date().toISOString();
        docs[idx].avisEmailTo = toEmail;
        saveDocs(docs);
        _currentDocForAvis = docs[idx];
        if ($('t-liste') && $('t-liste').classList.contains('on')) renderListe();
      }
    }

    showAvisStatus('success', 'Demande envoyée à '+toEmail+' ✓');
    btn.textContent = '✓ Envoyé !';
    setTimeout(function(){ $('avis-modal').classList.remove('open'); }, 2000);
    showNotifBanner('⭐', 'Demande d\'avis envoyée !', toEmail);
  } catch(e) {
    console.error('Envoi demande avis:', e);
    var msg = e.text || e.message || 'Réessayez.';
    if (/load failed|failed to fetch|networkerror/i.test(msg)) {
      msg = 'Connexion au serveur interrompue pendant l\'envoi. Réessayez.';
    }
    showAvisStatus('error', 'Erreur : ' + msg);
    btn.disabled = false;
    btn.textContent = '⭐ Envoyer';
  }
}

function showAvisStatus(type, msg) {
  var el = $('avis-status');
  el.style.display = 'block';
  el.style.background = type==='success'?'rgba(34,197,94,.1)':'rgba(239,68,68,.1)';
  el.style.color = type==='success'?'var(--green)':'var(--red)';
  el.style.border = '1px solid '+(type==='success'?'rgba(34,197,94,.2)':'rgba(239,68,68,.2)');
  el.textContent = msg;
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

// Banner in-app (fallback ou iOS qui bloque Notification API)
function showNotifBanner(icon, title, msg) {
  $('notif-icon').textContent = icon;
  $('notif-title').textContent = title;
  $('notif-msg').textContent = msg;
  $('notif-banner').classList.add('show');
  if (notifTimer) clearTimeout(notifTimer);
  notifTimer = setTimeout(closeNotifBanner, 5000);
}
function closeNotifBanner() {
  $('notif-banner').classList.remove('show');
}

// ── Message de confirmation RDV ─────────────────────────────
function buildConfirmMsg(rdv) {
  var tpl = loadTemplate();
  var nomEntreprise = tpl.nom || 'AREPROG';
  var tel = tpl.tel || '06 67 92 46 30';
  var cl = rdv.clientId ? loadClients().find(function(c){ return c.id === rdv.clientId; }) : null;
  var clientPrenom = cl ? cl.nom.split(' ')[0] : '';

  var dateStr = rdv.date ? (function() {
    var d = new Date(rdv.date);
    var jours = ['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
    var mois = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
    return jours[d.getDay()] + ' ' + d.getDate() + ' ' + mois[d.getMonth()] + ' ' + d.getFullYear();
  })() : '';

  var lignes = [];
  lignes.push('Bonjour ' + (clientPrenom || '') + ' !');
  lignes.push('');
  lignes.push('Je vous confirme notre rendez-vous pour l\'intervention :');
  lignes.push('');
  lignes.push('📅 ' + (dateStr || rdv.date));
  if (rdv.heure) lignes.push('🕐 ' + rdv.heure);
  if (rdv.lieu)  lignes.push('📍 ' + rdv.lieu);
  if (rdv.title) lignes.push('🔧 ' + rdv.title);
  lignes.push('');
  // Infos véhicule du RDV (priorité au véhicule sélectionné, sinon premier)
  if (cl) {
    var vehs2 = cl.vehs && cl.vehs.length ? cl.vehs : (cl.vm ? [{vm:cl.vm,vmo:cl.vmo||'',vmot:cl.vmot||'',van:cl.van||''}] : []);
    var selV = (rdv.vehIdx !== null && rdv.vehIdx !== undefined && vehs2[rdv.vehIdx]) ? vehs2[rdv.vehIdx] : vehs2[0];
    if (selV && selV.vm) {
      lignes.push('🚗 Véhicule : ' + [selV.vm,selV.vmo,selV.vmot,selV.van?'('+selV.van+')':''].filter(Boolean).join(' '));
      lignes.push('');
    }
  }
  if (rdv.notes) {
    lignes.push('📝 ' + rdv.notes);
    lignes.push('');
  }
  lignes.push('N\'h\u00e9sitez pas \u00e0 me contacter si besoin.');
  lignes.push('');
  lignes.push('À bientôt,');
  lignes.push(nomEntreprise);
  lignes.push(tel);

  return lignes.join('\n');
}

function copyConfirmMsg(rdvId) {
  var rdv = loadRdvs().find(function(r){ return r.id === rdvId; });
  if (!rdv) return;
  var msg = buildConfirmMsg(rdv);

  // Copier dans le presse-papier
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(msg).then(function() {
      showNotifBanner('📋', 'Message copié !', 'Colle-le dans WhatsApp ou SMS.');
      // Mettre à jour le bouton visuellement
      document.querySelectorAll('.rdv-confirm-btn').forEach(function(btn) {
        if (btn.getAttribute('onclick') && btn.getAttribute('onclick').includes(rdvId)) {
          btn.textContent = '✓ Copié !';
          btn.classList.add('copied');
          setTimeout(function(){ btn.textContent = '📋 Copier confirmation'; btn.classList.remove('copied'); }, 2000);
        }
      });
    }).catch(function() { fallbackCopy(msg); });
  } else {
    fallbackCopy(msg);
  }
}

function fallbackCopy(text) {
  var ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  try {
    document.execCommand('copy');
    showNotifBanner('📋', 'Message copié !', 'Colle-le dans WhatsApp ou SMS.');
  } catch(e) {
    // Afficher le message dans une alerte pour copie manuelle
    prompt('Copie ce message :', text);
  }
  document.body.removeChild(ta);
}

// Aperçu du message de confirmation (dans le modal RDV)
function previewConfirmMsg(rdvId) {
  if (!rdvId) return '';
  var rdv = loadRdvs().find(function(r){ return r.id === rdvId; });
  if (!rdv) return '';
  return buildConfirmMsg(rdv);
}

// ── Helpers ─────────────────────────────────────────────────
function toDateStr(d) {
  var y = d.getFullYear();
  var m = String(d.getMonth()+1).padStart(2,'0');
  var j = String(d.getDate()).padStart(2,'0');
  return y+'-'+m+'-'+j;
}

// ── Sync Firebase rdvs ───────────────────────────────────────
function syncRdvsFromFirebase() {
  if (!db) return;
  db.collection('rdvs').get()
    .then(function(snapshot) {
      var rdvs = [];
      snapshot.forEach(function(doc) {
        var data = doc.data();
        // Ignorer l'ancien document monolithique 'all'
        if (doc.id === 'all') return;
        if (data && data.id) rdvs.push(data);
      });
      if (rdvs.length > 0) {
        localStorage.setItem(RDV_KEY, JSON.stringify(rdvs));
      }
    }).catch(function(){});
}

// ============================================================
//  TABS (complet avec agenda)
// ============================================================

// ============================================================
//  STATUT RAPIDE
// ============================================================
function toggleStatusDropdown(e, docId) {
  e.stopPropagation();
  var dd = $('sd-' + docId);
  if (!dd) return;
  var pill = dd.parentElement;
  var isOpen = pill.classList.contains('open');
  // Fermer tous les autres
  document.querySelectorAll('.status-pill.open').forEach(function(p){ p.classList.remove('open'); });
  if (!isOpen) pill.classList.add('open');
}
// Fermer les dropdowns au clic extérieur
document.addEventListener('click', function() {
  document.querySelectorAll('.status-pill.open').forEach(function(p){ p.classList.remove('open'); });
});

function quickSetStatus(docId, newStatus) {
  var docs = loadDocs();
  var idx = docs.findIndex(function(d){ return d.id === docId; });
  if (idx < 0) return;
  docs[idx].statut = newStatus;
  saveDocs(docs);
  renderDash();
  if ($('t-liste').classList.contains('on')) renderListe();
  showNotifBanner('✅', 'Statut mis à jour', docs[idx].num + ' → ' + newStatus);
  // Facture passée « payé » sans règlement enregistré : on ouvre directement
  // la saisie du paiement pour pouvoir la retrouver ensuite sur le relevé.
  if (newStatus === 'payé' && docs[idx].type === 'facture' && docResteDu(docs[idx]) > 0.005) openPaiementModal(docId);
}

// ============================================================
//  DUPLIQUER UN DOCUMENT
// ============================================================
function duplicateDoc(docId) {
  var docs = loadDocs();
  var orig = docs.find(function(d){ return d.id === docId; });
  if (!orig) return;
  var copy = JSON.parse(JSON.stringify(orig));
  copy.id = Date.now();
  copy.date = today();
  var ech = new Date(); ech.setDate(ech.getDate() + 30);
  copy.ech = ech.toISOString().split('T')[0];
  copy.statut = 'créé';
  copy.paiements = [];
  delete copy.payToken; // nouveau lien de paiement pour la copie
  delete copy.acompteDemande;
  if (copy.acompte && copy.acompte.enLigne) copy.acompte = null; // payé sur l'original
  copy.tvaRate = TVA_RATE;
  copy.tva = (copy.ht || 0) * TVA_RATE / 100;
  copy.ttc = (copy.ht || 0) + copy.tva;
  // Nouveau numéro
  var prefix = copy.type === 'devis' ? 'DEV' : 'FAC';
  copy.num = genNum(prefix);
  docs.unshift(copy);
  saveDocs(docs);
  // Charger dans le formulaire
  loadDoc(copy.id);
  showNotifBanner('⧉', 'Document dupliqué', copy.num + ' créé depuis ' + orig.num);
}

// ============================================================
//  DEVIS → FACTURE EN 1 CLIC
// ============================================================
function devisToFacture(docId) {
  var docs = loadDocs();
  var devis = docs.find(function(d){ return d.id === docId; });
  if (!devis) return;
  if (!confirm('Convertir ce devis en facture ? Le devis sera conservé.')) return;
  var dateEmission = prompt('Date d\'émission de la facture (AAAA-MM-JJ) :', today());
  if (dateEmission === null) return; // annulé
  dateEmission = dateEmission.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateEmission) || isNaN(new Date(dateEmission).getTime())) {
    alert('Date invalide, utilisez le format AAAA-MM-JJ.');
    return;
  }
  var facture = JSON.parse(JSON.stringify(devis));
  facture.id = Date.now();
  facture.type = 'facture';
  facture.num = genNum('FAC');
  facture.date = dateEmission;
  facture.statut = 'créé';
  facture.paiements = [];
  facture.refDevis = devis.num; // référence au devis d'origine
  // L'acompte payé sur le devis (doc.acompte) reste et se déduit de la facture ;
  // la demande d'acompte et le lien de paiement du devis, non.
  delete facture.acompteDemande;
  delete facture.payToken;
  delete facture.complementDe; // la facture garde demandeRef : elle s'affiche dans l'espace client
  delete facture.reponseClient;
  docs.unshift(facture);
  // Marquer le devis comme accepté
  var devisIdx = docs.findIndex(function(d){ return d.id === docId; });
  if (devisIdx >= 0 && (docs[devisIdx].statut === 'envoyé' || docs[devisIdx].statut === 'créé')) docs[devisIdx].statut = 'accepté';
  saveDocs(docs);
  lierFactureAuxRdvsDuDevis(devis.id, facture.id);
  loadDoc(facture.id);
  showNotifBanner('🧾', 'Facture créée', facture.num + ' depuis devis ' + devis.num);
}

// ============================================================
//  RECHERCHE GLOBALE
// ============================================================
// Résultats de la recherche globale (documents, clients, parc, RDV). Chaque
// résultat porte `action` (code onclick, pour l'onglet Recherche) et `run`
// (même action en fonction, pour la recherche rapide Ctrl/⌘+K).
function globalSearchResults(q) {
  q = (q || '').toLowerCase().trim();
  var results = [];
  if (!q || q.length < 2) return results;
  // Recherche dans les documents
  loadDocs().forEach(function(d) {
    var haystack = [d.num,d.cn,d.vm,d.vmo,d.vmot,d.vim,d.cv,d.type,d.statut].join(' ').toLowerCase();
    if (d.lines) d.lines.forEach(function(l){ haystack += ' ' + (l.label||'').toLowerCase(); });
    // Montants et références de paiement : retrouver une facture depuis une
    // ligne du relevé bancaire (« 127,50 », « 127.5 », libellé, n° de chèque…)
    var amounts = [d.ttc || 0];
    docReglements(d).forEach(function(p) {
      amounts.push(p.montant || 0);
      haystack += ' ' + [p.mode, p.ref, p.note].join(' ').toLowerCase();
    });
    amounts.forEach(function(a){ haystack += ' ' + a.toFixed(2) + ' ' + a.toFixed(2).replace('.', ','); });
    if (haystack.includes(q) || haystack.includes(q.replace(/\s*€$/, ''))) {
      results.push({ type:'doc', icon: d.type==='devis'?'📄':'🧾',
        title: d.num + ' — ' + (d.cn||'—'),
        sub: [d.type, fmtDate(d.date), fmt(d.ttc||0), d.statut].join(' · '),
        action: 'loadDoc(' + d.id + ')',
        run: function(){ loadDoc(d.id); showTab('form'); } });
    }
  });
  // Recherche dans les clients
  loadClients().forEach(function(cl) {
    var vehs = cl.vehs && cl.vehs.length ? cl.vehs : (cl.vm?[{vm:cl.vm,vmo:cl.vmo||'',vim:cl.vim||''}]:[]);
    var haystack = [cl.nom,cl.tel,cl.email,cl.ville].join(' ').toLowerCase();
    vehs.forEach(function(v){ haystack += ' ' + [v.vm,v.vmo,v.vmot,v.vim].join(' ').toLowerCase(); });
    if (haystack.includes(q)) {
      var vLabel = vehs.length ? vehs.map(function(v){return [v.vm,v.vmo].filter(Boolean).join(' ');}).join(', ') : '';
      results.push({ type:'client', icon:'👤',
        title: cl.nom,
        sub: (vLabel||'') + (cl.tel?' · '+cl.tel:''),
        action: 'showClientHistory(' + cl.id + ')',
        run: function(){ showClientHistory(cl.id); } });
    }
  });
  // Recherche dans le parc véhicules (achat / revente)
  loadVehicules().forEach(function(v) {
    var haystack = [v.brand,v.model,v.plate,v.vin,v.year,v.notes].join(' ').toLowerCase();
    (v.expenses||[]).forEach(function(e){ haystack += ' ' + (e.label||'').toLowerCase(); });
    if (haystack.includes(q)) {
      var marge = vehMarge(v);
      results.push({ type:'vehicule', icon:'🚗',
        title: vehLabel(v) + (v.plate ? ' — ' + String(v.plate).toUpperCase() : ''),
        sub: [(VEH_ST[v.status]||VEH_ST.en_stock).l, 'revient ' + fmt(vehRevient(v)), marge !== null ? 'marge ' + fmt(marge) : null].filter(Boolean).join(' · '),
        action: 'showTab(\'parc\');openVehModal(\'' + String(v.id).replace(/'/g, '') + '\')',
        run: function(){ showTab('parc'); openVehModal(String(v.id).replace(/'/g, '')); } });
    }
  });
  // Recherche dans les RDVs
  loadRdvs().forEach(function(r) {
    var haystack = [r.title,r.lieu,r.notes].join(' ').toLowerCase();
    if (haystack.includes(q)) {
      results.push({ type:'rdv', icon:'📅',
        title: r.title,
        sub: fmtDate(r.date) + (r.heure?' à '+r.heure:'') + (r.lieu?' · '+r.lieu:''),
        action: 'showTab(\'agenda\')',
        run: function(){ showTab('agenda'); } });
    }
  });

  return results;
}

function globalSearch(q) {
  var el = $('search-results');
  if (!el) return;
  q = (q || '').toLowerCase().trim();
  if (!q || q.length < 2) {
    el.innerHTML = '<div style="color:var(--text-muted);font-size:13px;text-align:center;padding:30px">Tape au moins 2 caractères…</div>';
    return;
  }
  var results = globalSearchResults(q);
  if (!results.length) {
    el.innerHTML = '<div style="color:var(--text-muted);font-size:13px;text-align:center;padding:30px">Aucun résultat pour "' + escHtml(q) + '"</div>';
    return;
  }
  el.innerHTML = '<div style="font-size:11px;color:var(--text-muted);margin-bottom:8px">' + results.length + ' résultat' + (results.length>1?'s':'') + '</div>'
    + results.map(function(r) {
      return '<div class="search-result-item" onclick="' + r.action + (r.type==='doc'?';showTab(\'form\')':'') + '">'
        + '<div class="search-result-icon">' + r.icon + '</div>'
        + '<div class="search-result-body">'
          + '<div class="search-result-title">' + escHtml(r.title) + '</div>'
          + '<div class="search-result-sub">' + escHtml(r.sub) + '</div>'
        + '</div>'
        + '<span style="color:var(--blue);font-size:16px">→</span>'
      + '</div>';
    }).join('');
}

function dashQuickSearch(q) {
  var res = $('dash-search-results');
  if (!q || q.length < 2) { res.style.display='none'; return; }
  res.style.display = 'block';
  globalSearch(q);
  res.innerHTML = $('search-results').innerHTML;
}

// ============================================================
//  HISTORIQUE CLIENT
// ============================================================
function showClientHistory(clientId) {
  var cl = loadClients().find(function(c){ return c.id === clientId; });
  if (!cl) return;
  var docs = loadDocs().filter(function(d){ return d.cn && d.cn.toLowerCase() === (cl.nom||'').toLowerCase(); });
  var rdvs = loadRdvs().filter(function(r){ return r.clientId === clientId; });

  $('client-history-title').textContent = '📋 ' + cl.nom;

  var vehs = cl.vehs && cl.vehs.length ? cl.vehs : (cl.vm?[{vm:cl.vm,vmo:cl.vmo||'',vmot:cl.vmot||'',van:cl.van||'',vim:cl.vim||''}]:[]);
  var vehsHTML = vehs.map(function(v){
    var label = [v.vm,v.vmo,v.van?'('+v.van+')':'',v.vim?'· '+v.vim:''].filter(Boolean).join(' ');
    var extra = '';
    if (v.notes) extra += '<div style="font-size:11px;color:var(--text-dim);margin-top:4px;white-space:pre-wrap">📝 '+escHtml(v.notes)+'</div>';
    if (v.photos && v.photos.length) {
      extra += '<div style="display:flex;gap:5px;margin-top:6px;flex-wrap:wrap">' + v.photos.map(function(p){
        return '<a href="'+escHtml(p.url)+'" target="_blank" rel="noopener" style="display:block;width:52px;height:40px;border-radius:5px;border:1px solid var(--border);background:var(--bg4) center/cover no-repeat;background-image:url(\''+escHtml(p.url)+'\')"></a>';
      }).join('') + '</div>';
    }
    if (v.videos && v.videos.length) {
      extra += '<div style="margin-top:6px">' + v.videos.map(function(vd){
        return '<a href="'+escHtml(vd.url)+'" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:4px;color:var(--blue);text-decoration:none;font-size:11px;margin-right:8px">🎥 '+escHtml(vd.name||'vidéo')+'</a>';
      }).join('') + '</div>';
    }
    return '<div style="display:inline-block;vertical-align:top;background:var(--bg3);border:1px solid var(--border);border-radius:6px;padding:6px 10px;font-size:11px;margin:0 6px 6px 0;min-width:160px">🚗 '+escHtml(label)+extra+'</div>';
  }).join('');

  var totalCA = docs.filter(function(d){return d.statut==='payé';}).reduce(function(s,d){return s+(d.ttc||0);},0);

  var html = '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px">'
    + (cl.tel?'<span style="font-size:13px;color:var(--text-dim)">📞 '+escHtml(cl.tel)+'</span>':'')
    + (cl.email?'<span style="font-size:13px;color:var(--text-dim)">✉️ '+escHtml(cl.email)+'</span>':'')
    + '</div>';
  if (vehsHTML) html += '<div style="margin-bottom:16px">' + vehsHTML + '</div>';

  if (cl.documents && cl.documents.length) {
    html += '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin-bottom:8px">📎 Fichiers du client</div>';
    html += '<div style="margin-bottom:16px">' + cl.documents.map(function(d) {
      return '<div class="veh-doc">'
        + '<span>' + (String(d.name||'').toLowerCase().endsWith('.pdf') ? '📄' : '🖼️') + '</span>'
        + '<a href="' + escHtml(d.url) + '" target="_blank" rel="noopener">' + escHtml(d.name || 'fichier') + '</a>'
        + '<span style="color:var(--text-muted);font-size:11px">' + escHtml(CLIENT_DOC_TYPES[d.type] || 'Autre') + '</span>'
        + '</div>';
    }).join('') + '</div>';
  }
  html += '<div style="display:flex;gap:16px;margin-bottom:18px;flex-wrap:wrap">'
    + '<div style="background:var(--bg3);border-radius:8px;padding:10px 14px;text-align:center"><div style="font-family:var(--fh);font-size:20px;color:var(--blue)">' + docs.length + '</div><div style="font-size:10px;color:var(--text-muted)">Documents</div></div>'
    + '<div style="background:var(--bg3);border-radius:8px;padding:10px 14px;text-align:center"><div style="font-family:var(--fh);font-size:20px;color:var(--green)">' + fmt(totalCA) + '</div><div style="font-size:10px;color:var(--text-muted)">CA total</div></div>'
    + '<div style="background:var(--bg3);border-radius:8px;padding:10px 14px;text-align:center"><div style="font-family:var(--fh);font-size:20px;color:var(--orange)">' + rdvs.length + '</div><div style="font-size:10px;color:var(--text-muted)">RDVs</div></div>'
    + '</div>';

  if (docs.length) {
    html += '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin-bottom:8px">Documents</div>';
    html += docs.map(function(d) {
      return '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(0,0,0,.06)">'
        + '<span class="badge ' + (d.type==='devis'?'b-devis':'b-facture') + '">' + d.type + '</span>'
        + '<span class="doc-num">' + escHtml(d.num) + '</span>'
        + '<span style="font-size:12px;color:var(--text-dim)">' + fmtDate(d.date) + '</span>'
        + '<span style="flex:1;font-size:12px;color:var(--text-dim)">' + (d.lines||[]).map(function(l){return l.label?l.label.split(' — ')[0]:'';}).filter(Boolean).slice(0,2).join(', ') + '</span>'
        + '<span style="font-family:var(--fm);color:var(--blue);font-size:13px">' + fmt(d.ttc||0) + '</span>'
        + '<button class="btn-s btn-sm" onclick="loadDoc('+d.id+');$(' + "'client-history-modal'" + ').classList.remove(' + "'open'" + ')">✏️</button>'
        + '</div>';
    }).join('');
  } else {
    html += '<div style="color:var(--text-muted);font-size:13px">Aucun document trouvé pour ce client.</div>';
  }

  $('client-history-content').innerHTML = html;
  $('client-history-modal').classList.add('open');
}

// Bouton historique depuis le carnet
function clientHistoryBtn(id) { showClientHistory(id); }

// ============================================================
//  STATISTIQUES
// ============================================================
function renderStats() {
  var period = parseInt($('stats-period') ? $('stats-period').value : '6') || 0;
  var now = new Date();
  var allDocs = loadDocs();
  var docs = allDocs;

  // Filtrer par période
  var cutoff = null;
  if (period > 0) {
    cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - period);
    docs = docs.filter(function(d){ return new Date(d.date) >= cutoff; });
  }

  var factures = docs.filter(function(d){ return d.type==='facture'; });
  var devis = docs.filter(function(d){ return d.type==='devis'; });
  var payees = factures.filter(function(d){ return d.statut==='payé'; });
  var caTotal = payees.reduce(function(s,d){ return s+(d.ttc||0); }, 0);
  var caAttente = factures.filter(function(d){ return d.statut!=='payé'&&d.statut!=='annulé'; }).reduce(function(s,d){ return s+(d.ttc||0); }, 0);
  var convRate = devis.length > 0 ? Math.round((factures.length / devis.length) * 100) : 0;
  var panierMoyen = payees.length > 0 ? caTotal / payees.length : 0;

  // CA moyen / jour sur la période affichée
  var periodStart = cutoff;
  if (!periodStart) {
    var oldestTs = allDocs.reduce(function(min,d){ var t = new Date(d.date).getTime(); return (!isNaN(t) && t < min) ? t : min; }, now.getTime());
    periodStart = new Date(oldestTs);
  }
  var joursPeriode = Math.max(1, Math.ceil((now - periodStart) / 86400000));
  var caMoyenJour = caTotal / joursPeriode;

  // CA du mois en cours (indépendant du filtre de période)
  var caMoisEnCours = allDocs.filter(function(d){
    var dt = new Date(d.date);
    return d.type === 'facture' && d.statut === 'payé' && dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  }).reduce(function(s,d){ return s+(d.ttc||0); }, 0);

  // KPIs
  var nbDeclare  = docs.filter(function(d){ return d.declare !== false; }).length;
  var nbNonDecl  = docs.filter(function(d){ return d.declare === false; }).length;

  var nbClients = loadClients().length;
  var rdvAVenir = loadRdvs().filter(function(r){ return r.date >= today(); }).length;
  var impayees = factures.filter(function(d){ return d.statut!=='payé' && d.statut!=='annulé'; }).length;

  var kpis = $('stats-kpis');
  if (kpis) kpis.innerHTML = [
    { val: fmt(caTotal),     lbl: 'CA encaissé' },
    { val: fmt(caAttente),   lbl: 'En attente' },
    { val: fmt(caMoisEnCours), lbl: 'CA du mois en cours' },
    { val: fmt(caMoyenJour), lbl: 'CA moyen / jour' },
    { val: convRate + '%',   lbl: 'Taux conversion' },
    { val: fmt(panierMoyen), lbl: 'Panier moyen' },
    { val: nbDeclare + '',   lbl: 'Déclarés', color: 'var(--green)' },
    { val: nbNonDecl + '',   lbl: 'Non déclarés', color: nbNonDecl > 0 ? 'var(--orange)' : 'var(--text-dim)' },
    { val: fmt(caTotal * 0.226), lbl: 'Cotis. estimées (22,6%)' },
    { val: nbClients + '',   lbl: 'Clients au carnet' },
    { val: impayees + '',    lbl: 'Factures impayées', color: impayees > 0 ? 'var(--orange)' : 'var(--text-dim)' },
    { val: rdvAVenir + '',   lbl: 'RDV à venir' },
  ].map(function(k) {
    return '<div class="kpi-item"><div class="kpi-val" style="color:'+(k.color||'var(--blue)')+'">'+k.val+'</div><div class="kpi-lbl">'+k.lbl+'</div></div>';
  }).join('');

  // Graphique CA par mois
  var mois6 = [];
  for (var i = 5; i >= 0; i--) {
    var d = new Date(now);
    d.setMonth(d.getMonth() - i);
    mois6.push({ y: d.getFullYear(), m: d.getMonth(), lbl: ['Jan','Fév','Mar','Avr','Mai','Jui','Jul','Aoû','Sep','Oct','Nov','Déc'][d.getMonth()] });
  }
  var maxCA = 0;
  var maxDocs = 0;
  var moisData = mois6.map(function(mo) {
    var moFacts = allDocs.filter(function(d){ return d.type==='facture' && d.statut==='payé' && new Date(d.date).getFullYear()===mo.y && new Date(d.date).getMonth()===mo.m; });
    var moAll = allDocs.filter(function(d){ return new Date(d.date).getFullYear()===mo.y && new Date(d.date).getMonth()===mo.m; });
    var ca = moFacts.reduce(function(s,d){ return s+(d.ttc||0); }, 0);
    if (ca > maxCA) maxCA = ca;
    if (moAll.length > maxDocs) maxDocs = moAll.length;
    return { lbl: mo.lbl, ca: ca, cnt: moAll.length };
  });

  var chartCA = $('chart-ca');
  if (chartCA) chartCA.innerHTML = moisData.map(function(mo) {
    var h = maxCA > 0 ? Math.max(4, Math.round((mo.ca / maxCA) * 90)) : 4;
    return '<div class="bar-col"><div class="bar-val">' + (mo.ca>0?Math.round(mo.ca)+'€':'') + '</div><div class="bar-fill" style="height:'+h+'px;background:var(--blue)"></div><div class="bar-label">' + mo.lbl + '</div></div>';
  }).join('');

  var chartDocs = $('chart-docs');
  if (chartDocs) chartDocs.innerHTML = moisData.map(function(mo) {
    var h = maxDocs > 0 ? Math.max(4, Math.round((mo.cnt / maxDocs) * 90)) : 4;
    return '<div class="bar-col"><div class="bar-val">' + (mo.cnt>0?mo.cnt:'') + '</div><div class="bar-fill" style="height:'+h+'px;background:var(--green)"></div><div class="bar-label">' + mo.lbl + '</div></div>';
  }).join('');

  // Prestations les plus vendues
  var prestCount = {};
  allDocs.forEach(function(d) {
    (d.lines||[]).forEach(function(l) {
      if (!l.label || l.offert) return;
      var key = l.label.split(' — ')[0].split(' · ')[0];
      prestCount[key] = (prestCount[key]||0) + 1;
    });
  });
  var topPrests = Object.keys(prestCount).sort(function(a,b){ return prestCount[b]-prestCount[a]; }).slice(0,6);
  var maxP = topPrests.length ? prestCount[topPrests[0]] : 1;
  var chartP = $('chart-prestations');
  if (chartP) chartP.innerHTML = topPrests.length ? topPrests.map(function(p) {
    var pct = Math.round((prestCount[p]/maxP)*100);
    return '<div style="margin-bottom:10px">'
      + '<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px"><span style="color:var(--text)">' + escHtml(p) + '</span><span style="color:var(--text-dim)">' + prestCount[p] + 'x</span></div>'
      + '<div style="height:6px;background:var(--bg3);border-radius:3px"><div style="height:100%;width:'+pct+'%;background:var(--blue);border-radius:3px"></div></div>'
    + '</div>';
  }).join('') : '<div style="color:var(--text-muted);font-size:13px">Pas encore de données.</div>';

  // Taux conversion
  var convEl = $('chart-conversion');
  if (convEl) convEl.innerHTML = '<div style="text-align:center">'
    + '<div style="font-family:var(--fh);font-size:48px;font-weight:700;color:' + (convRate>=50?'var(--green)':'var(--orange)') + '">' + convRate + '%</div>'
    + '<div style="color:var(--text-dim);font-size:13px;margin-top:4px">' + devis.length + ' devis → ' + factures.length + ' factures</div>'
    + '<div style="margin-top:16px;height:8px;background:var(--bg3);border-radius:4px"><div style="height:100%;width:'+Math.min(convRate,100)+'%;background:' + (convRate>=50?'var(--green)':'var(--orange)') + ';border-radius:4px"></div></div>'
  + '</div>';

  // Répartition par statut
  var statutsList = ['créé','envoyé','accepté','payé','annulé'];
  var statutColors = { 'créé':'var(--text-dim)', 'envoyé':'var(--blue)', 'accepté':'#8b5cf6', 'payé':'var(--green)', 'annulé':'#ef4444' };
  var statutCounts = statutsList.map(function(s){ return { s: s, n: docs.filter(function(d){ return d.statut === s; }).length }; });
  var maxStatut = Math.max.apply(null, statutCounts.map(function(x){ return x.n; }).concat([1]));
  var chartStatuts = $('chart-statuts');
  if (chartStatuts) chartStatuts.innerHTML = statutCounts.map(function(x) {
    var h = Math.max(4, Math.round((x.n / maxStatut) * 90));
    return '<div class="bar-col"><div class="bar-val">' + (x.n>0?x.n:'') + '</div><div class="bar-fill" style="height:'+h+'px;background:'+(statutColors[x.s]||'var(--blue)')+'"></div><div class="bar-label">' + x.s + '</div></div>';
  }).join('');

  // Top clients (CA)
  var caParClient = {};
  payees.forEach(function(d) { var cn = d.cn || 'Inconnu'; caParClient[cn] = (caParClient[cn]||0) + (d.ttc||0); });
  var topClients = Object.keys(caParClient).sort(function(a,b){ return caParClient[b]-caParClient[a]; }).slice(0,6);
  var maxClient = topClients.length ? caParClient[topClients[0]] : 1;
  var chartClients = $('chart-clients');
  if (chartClients) chartClients.innerHTML = topClients.length ? topClients.map(function(cn) {
    var pct = Math.round((caParClient[cn]/maxClient)*100);
    return '<div style="margin-bottom:10px">'
      + '<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px"><span style="color:var(--text)">' + escHtml(cn) + '</span><span style="color:var(--text-dim)">' + fmt(caParClient[cn]) + '</span></div>'
      + '<div style="height:6px;background:var(--bg3);border-radius:3px"><div style="height:100%;width:'+pct+'%;background:var(--green);border-radius:3px"></div></div>'
    + '</div>';
  }).join('') : '<div style="color:var(--text-muted);font-size:13px">Pas encore de données.</div>';

  // CA par marque de véhicule
  var caParMarque = {};
  payees.forEach(function(d) { var vm = d.vm || 'Non renseigné'; caParMarque[vm] = (caParMarque[vm]||0) + (d.ttc||0); });
  var topMarques = Object.keys(caParMarque).sort(function(a,b){ return caParMarque[b]-caParMarque[a]; }).slice(0,6);
  var maxMarque = topMarques.length ? caParMarque[topMarques[0]] : 1;
  var chartMarques = $('chart-marques');
  if (chartMarques) chartMarques.innerHTML = topMarques.length ? topMarques.map(function(vm) {
    var pct = Math.round((caParMarque[vm]/maxMarque)*100);
    return '<div style="margin-bottom:10px">'
      + '<div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px"><span style="color:var(--text)">' + escHtml(vm) + '</span><span style="color:var(--text-dim)">' + fmt(caParMarque[vm]) + '</span></div>'
      + '<div style="height:6px;background:var(--bg3);border-radius:3px"><div style="height:100%;width:'+pct+'%;background:var(--blue);border-radius:3px"></div></div>'
    + '</div>';
  }).join('') : '<div style="color:var(--text-muted);font-size:13px">Pas encore de données.</div>';

  // Parc auto (indépendant de la période sélectionnée)
  var allVehs = loadVehicules();
  var vendus = allVehs.filter(function(v){ return v.status === 'vendu'; });
  var enStock = allVehs.length - vendus.length;
  var margeTotale = vendus.reduce(function(s,v){ return s + (vehMarge(v)||0); }, 0);
  var chartParc = $('chart-parc');
  if (chartParc) chartParc.innerHTML = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;text-align:center">'
    + '<div><div style="font-family:var(--fh);font-size:28px;font-weight:700;color:var(--blue)">' + enStock + '</div><div style="color:var(--text-dim);font-size:12px">En cours (stock/répa/à vendre)</div></div>'
    + '<div><div style="font-family:var(--fh);font-size:28px;font-weight:700;color:var(--text-dim)">' + vendus.length + '</div><div style="color:var(--text-dim);font-size:12px">Vendus</div></div>'
    + '<div style="grid-column:1/3"><div style="font-family:var(--fh);font-size:28px;font-weight:700;color:' + (margeTotale>=0?'var(--green)':'#ef4444') + '">' + fmt(margeTotale) + '</div><div style="color:var(--text-dim);font-size:12px">Marge totale (véhicules vendus)</div></div>'
  + '</div>';

  renderMonthDetail();
}

// ============================================================
//  VUE MENSUELLE DÉTAILLÉE (comptabilité) — choisir n'importe quel
//  mois des 24 derniers mois et voir son détail (CA encaissé/facturé,
//  CA moyen/jour, panier moyen, évolution vs mois précédent).
// ============================================================
var MOIS_NOMS_LONGS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

function populateMonthPicker() {
  var sel = $('stats-month-picker');
  if (!sel || sel.options.length) return;
  var now = new Date();
  var opts = '';
  for (var i = 0; i < 24; i++) {
    var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    var val = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    opts += '<option value="' + val + '">' + MOIS_NOMS_LONGS[d.getMonth()] + ' ' + d.getFullYear() + '</option>';
  }
  sel.innerHTML = opts;
}

function renderMonthDetail() {
  populateMonthPicker();
  var sel = $('stats-month-picker');
  var kpisEl = $('stats-month-kpis');
  if (!sel || !sel.value || !kpisEl) return;
  var parts = sel.value.split('-');
  var y = parseInt(parts[0], 10), m = parseInt(parts[1], 10) - 1;
  var allDocs = loadDocs();
  function docsDuMois(yy, mm) {
    return allDocs.filter(function(d) { var dt = new Date(d.date); return dt.getFullYear() === yy && dt.getMonth() === mm; });
  }
  var moDocs = docsDuMois(y, m);
  var moFactures = moDocs.filter(function(d){ return d.type === 'facture'; });
  var moDevis = moDocs.filter(function(d){ return d.type === 'devis'; });
  var moPayees = moFactures.filter(function(d){ return d.statut === 'payé'; });
  var caEncMo = moPayees.reduce(function(s,d){ return s+(d.ttc||0); }, 0);
  var caEmisMo = moFactures.reduce(function(s,d){ return s+(d.ttc||0); }, 0);
  var panierMo = moPayees.length ? caEncMo / moPayees.length : 0;
  var convMo = moDevis.length ? Math.round((moFactures.length / moDevis.length) * 100) : 0;

  var now = new Date();
  var isCurrentMonth = (y === now.getFullYear() && m === now.getMonth());
  var joursDansMois = new Date(y, m + 1, 0).getDate();
  var joursEcoules = isCurrentMonth ? now.getDate() : joursDansMois;
  var caMoyenJourMo = caEncMo / joursEcoules;

  var prevD = new Date(y, m - 1, 1);
  var caEncPrev = docsDuMois(prevD.getFullYear(), prevD.getMonth())
    .filter(function(d){ return d.type === 'facture' && d.statut === 'payé'; })
    .reduce(function(s,d){ return s+(d.ttc||0); }, 0);
  var evolution = caEncPrev > 0 ? Math.round(((caEncMo - caEncPrev) / caEncPrev) * 100) : (caEncMo > 0 ? 100 : 0);

  kpisEl.innerHTML = [
    { val: fmt(caEncMo),        lbl: 'CA encaissé' + (isCurrentMonth ? ' (mois en cours)' : '') },
    { val: fmt(caEmisMo),       lbl: 'CA facturé (émis)' },
    { val: fmt(caMoyenJourMo),  lbl: 'CA moyen / jour' },
    { val: moFactures.length + '', lbl: 'Factures' },
    { val: moDevis.length + '',    lbl: 'Devis' },
    { val: convMo + '%',        lbl: 'Taux conversion' },
    { val: fmt(panierMo),       lbl: 'Panier moyen' },
    { val: (evolution >= 0 ? '+' : '') + evolution + '%', lbl: 'Vs mois précédent', color: evolution >= 0 ? 'var(--green)' : '#ef4444' },
  ].map(function(k) {
    return '<div class="kpi-item"><div class="kpi-val" style="color:'+(k.color||'var(--blue)')+'">'+k.val+'</div><div class="kpi-lbl">'+k.lbl+'</div></div>';
  }).join('');
}

// ============================================================
//  EXPORT CSV
// ============================================================
function exportCSV() {
  var docs = loadDocs();
  var rows = [['Numéro','Type','Date','Client','Véhicule','Immat','Montant HT','Remise totale','TVA','Montant TTC','Statut','Déclaré','Prestations','Encaissé','Reste dû','Paiements']];
  docs.forEach(function(d) {
    var prests = (d.lines||[]).map(function(l){ return l.label?l.label.split(' — ')[0]:''; }).filter(Boolean).join(' | ');
    rows.push([
      d.num||'', d.type||'', d.date||'', d.cn||'',
      [d.vm,d.vmo].filter(Boolean).join(' '), d.vim||'',
      (d.ht||0).toFixed(2), (d.remiseTotale||0).toFixed(2), (d.tva||0).toFixed(2), (d.ttc||0).toFixed(2),
      d.statut||'',
      d.declare === false ? 'Non déclaré' : 'Déclaré',
      prests,
      d.type === 'facture' ? docEncaisse(d).toFixed(2) : '',
      d.type === 'facture' ? docResteDu(d).toFixed(2) : '',
      docReglements(d).map(function(p){ return [p.date, (p.montant||0).toFixed(2), p.mode, p.ref].filter(Boolean).join(' '); }).join(' | ')
    ]);
  });
  var csv = rows.map(function(r){
    return r.map(function(cell){ return '"' + String(cell).replace(/"/g,'""') + '"'; }).join(';');
  }).join('\n');
  var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'AREPROG_export_' + today() + '.csv';
  a.click();
  showNotifBanner('⬇', 'Export CSV', docs.length + ' documents exportés');
}

// ============================================================
//  TABS (complet)
// ============================================================
// Chaque onglet est un <div class="tc" id="t-<nom>">. La navigation est
// regroupée en 5 rubriques (À traiter, Atelier, Ventes, Communication,
// Réglages) : chaque sous-onglet de .tb-nav porte data-tab="<nom>" (et
// data-view pour les vues filtrées de la Liste : impayes, encaissements).
// syncNav() déduit la rubrique et le sous-onglet actifs de l'onglet affiché,
// quel que soit le chemin (clic, showTab() appelé par le code, newDoc, lien
// /gestion?envoi=, raccourcis). Ajouter un onglet : son id ici + un bouton
// data-tab dans la bonne rubrique de gestion.html.
var TABS = ['today','envois','dash','demandes','reparations','boutique','form','liste','carnet','template','services','agenda','parc','stats','search','codage','mail','envoyes','mailsauto'];

function showTab(t) {
  TABS.forEach(function(x){ var el=$('t-'+x); if(el) el.classList.toggle('on',x===t); });
  syncNav(t);
  if(t==='today')    renderToday();
  if(t==='envois')   renderEnvois();
  if(t==='demandes' || t==='reparations' || t==='boutique') renderDemandes();
  if(t==='dash')     renderDash();
  if(t==='liste')    renderListe();
  if(t==='carnet')   renderCarnet();
  if(t==='template') { fillTplForm(loadTemplate()); livePreview(); }
  if(t==='services') renderCatEditor();
  if(t==='agenda')   renderAgenda();
  if(t==='parc')     renderParc();
  if(t==='stats')    renderStats();
  if(t==='search')   { $('global-search').value=''; $('search-results').innerHTML='<div style="color:var(--text-muted);font-size:13px;text-align:center;padding:30px">Tape pour rechercher…</div>'; setTimeout(function(){ $('global-search').focus(); }, 100); }
  if(t==='codage')   initCodageTab();
  if(t==='mail')     initMailTab();
  if(t==='envoyes')  loadSentMails(false);
  if(t==='mailsauto') chargerPush();
  if(t==='mailsauto') loadMailsAuto(false); else if (typeof maArreterDirect === 'function') maArreterDirect();
}

// ── Navigation par rubriques ──────────────────────────────────
var _navRubrique = 'traiter';   // rubrique affichée dans .tb-nav
var _navDernier = {};           // rubrique → dernier sous-onglet ouvert (bouton)

function ongletCourant() {
  var on = document.querySelector('.main > .tc.on');
  return on ? on.id.replace(/^t-/, '') : '';
}

// Vue de la Liste : journal des encaissements, filtre impayés, ou documents
function vueListeCourante() {
  if (typeof _listeVue !== 'undefined' && _listeVue === 'paiements') return 'encaissements';
  if ($('flt-statut') && $('flt-statut').value === 'impayé') return 'impayes';
  return '';
}

function syncNav(t) {
  t = t || ongletCourant();
  var vue = t === 'liste' ? vueListeCourante() : '';
  var boutons = Array.prototype.slice.call(document.querySelectorAll('.tb-sub .nb[data-tab]'));
  var actif = boutons.filter(function(b){ return b.dataset.tab === t && (b.dataset.view || '') === vue; })[0]
           || boutons.filter(function(b){ return b.dataset.tab === t && !b.dataset.view; })[0]
           || null;
  var rub = actif ? actif.closest('.tb-sub').dataset.rubric : null;
  if (rub) { _navRubrique = rub; _navDernier[rub] = actif; }
  boutons.forEach(function(b) {
    var on = b === actif;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  // Sous-onglet du formulaire : « Nouveau », ou « Document ouvert » en édition
  var nbForm = document.querySelector('.tb-sub .nb[data-tab="form"]');
  if (nbForm) nbForm.textContent = (t === 'form' && editId) ? 'Document ouvert' : 'Nouveau';
  document.querySelectorAll('.tb-sub').forEach(function(g) { g.classList.toggle('on', g.dataset.rubric === _navRubrique); });
  document.querySelectorAll('.nr[data-rubric]').forEach(function(b) {
    var on = b.dataset.rubric === rub;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
  var rubBas = (rub === 'comm' || rub === 'reglages') ? 'plus' : rub;
  document.querySelectorAll('.bn-item[data-rubric]').forEach(function(b) {
    var on = b.dataset.rubric === rubBas;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.ms-item[data-tab]').forEach(function(b) {
    var on = b.dataset.tab === t;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  // Barre de sous-onglets défilante (mobile) : garder le sous-onglet actif visible.
  var defil = actif && actif.closest('.tb-nav');
  if (defil && defil.scrollWidth > defil.clientWidth) {
    try { actif.scrollIntoView({ inline: 'nearest', block: 'nearest' }); } catch(e) {}
  }
  majBadgesNav();
}

// Clic sur un sous-onglet (bouton portant data-tab / data-view)
function navGo(btn) {
  var t = btn.dataset.tab, vue = btn.dataset.view || '';
  if (t === 'form') {
    if (ongletCourant() === 'form' && editId) return; // « Document ouvert » : ne pas réinitialiser
    newDoc(); return;
  }
  if (t === 'liste') {
    showTab('liste');
    if (vue === 'impayes') { _currentStatutFilter = ''; setStatutFilter('impayé', $('fchip-impaye')); }
    else if (vue === 'encaissements') { if (_listeVue !== 'paiements') toggleJournalPaiements(); }
    else if (vueListeCourante()) setListeFilter('', $('fchip-all'));
    return;
  }
  showTab(t);
}

// Clic sur une rubrique : rouvre son dernier sous-onglet (ou le premier)
function showRubrique(r) {
  var btn = _navDernier[r];
  if (!btn || btn.dataset.tab === 'form') btn = document.querySelector('.tb-sub[data-rubric="' + r + '"] .nb[data-tab]:not([data-tab="form"])');
  if (btn) navGo(btn);
}

function openMoreSheet() {
  var s = $('more-sheet');
  s._retour = document.activeElement;
  s.hidden = false;
  var first = s.querySelector('.ms-item.on') || s.querySelector('.ms-item');
  if (first) first.focus();
}
function closeMoreSheet() {
  var s = $('more-sheet');
  if (s.hidden) return;
  s.hidden = true;
  if (s._retour && s._retour.focus) try { s._retour.focus(); } catch(e) {}
}

// Pastilles de la navigation (lecture seule)
function majBadgesNav() {
  var d = donneesAujourdhui();
  var setB = function(nom, n) {
    document.querySelectorAll('[data-badge="' + nom + '"]').forEach(function(b) { b.textContent = n; b.hidden = !n; });
  };
  setB('envois', d.envois.length);
  setB('impayes', d.impayesTous);
  setB('reparations', d.reparations.filter(function(x){ return !estBoutique(x); }).length + avisEnAttente());
  setB('boutique', d.reparations.filter(estBoutique).length);
  setB('traiter', d.demandes.length + d.reparations.length + d.envois.length + d.impayes.length + avisEnAttente());
}

// ── Écran « Aujourd'hui » (lecture seule) ──────────────────────
var IMPAYE_JOURS = 15;
// État du chargement des demandes web (lu par l'écran Aujourd'hui)
var _demandesEtat = 'attente'; // attente | ok | erreur

function donneesAujourdhui() {
  var docs = loadDocs();
  var jour = toDateStr(new Date());
  var minuit = new Date(); minuit.setHours(0,0,0,0);
  var rdvs = loadRdvs().filter(function(r){ return r.date === jour; })
    .sort(function(a,b){ return (a.heure||'99:99').localeCompare(b.heure||'99:99'); });
  var impayesTous = 0;
  var impayes = docs.filter(function(d) {
    if (d.type !== 'facture' || d.statut === 'payé' || d.statut === 'annulé') return false;
    if (docResteDu(d) <= 0.005) return false;
    impayesTous++;
    return Math.floor((minuit - new Date(d.date)) / 86400000) > IMPAYE_JOURS;
  }).sort(function(a,b){ return String(a.date||'').localeCompare(String(b.date||'')); });
  return {
    rdvs: rdvs,
    demandes: (_demandes || []).filter(function(d){ return d.statut === 'nouveau' && !estReparation(d); }),
    reparations: (_demandes || []).filter(function(d){ return d.statut === 'nouveau' && estReparation(d); }),
    impayes: impayes,
    impayesTous: impayesTous,
    envois: docs.filter(function(d){ return d.envoiPropose; })
  };
}

function icone(nom) { return '<svg class="ic" aria-hidden="true"><use href="#i-' + nom + '"/></svg>'; }

function carteAujourdhui(id, titre, ico, n, corps, lien) {
  return '<section class="td-card" id="td-' + id + '" aria-labelledby="td-' + id + '-h">'
    + '<header class="td-head"><span class="td-ic">' + icone(ico) + '</span>'
      + '<h2 class="td-title" id="td-' + id + '-h">' + titre + '</h2>'
      + '<span class="td-count' + (n ? ' has' : '') + '">' + n + '</span></header>'
    + '<div class="td-body">' + corps + '</div>'
    + (lien ? '<footer class="td-foot">' + lien + '</footer>' : '')
    + '</section>';
}

function videAujourdhui(txt, action) {
  return '<div class="td-empty">' + icone('check') + '<span>' + txt + '</span>' + (action || '') + '</div>';
}

function renderToday() {
  var el = $('today-body');
  if (!el) return;
  var maintenant = new Date();
  if ($('today-date')) $('today-date').textContent = maintenant.toLocaleDateString('fr-FR', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
  var d = donneesAujourdhui();
  var clients = loadClients();
  var q = function(s) { return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); };

  // RDV du jour
  var hm = String(maintenant.getHours()).padStart(2,'0') + ':' + String(maintenant.getMinutes()).padStart(2,'0');
  var rdvHtml = d.rdvs.length ? '<ul class="td-list">' + d.rdvs.map(function(r) {
    var cl = r.clientId ? clients.find(function(c){ return c.id === r.clientId; }) : null;
    var sub = [cl ? cl.nom : '', r.lieu && r.lieu !== ADRESSE_GARAGE ? r.lieu : ''].filter(Boolean).join(' · ');
    var passe = r.heure && r.heure < hm;
    return '<li class="td-item' + (passe ? ' is-past' : '') + '">'
      + '<span class="td-time">' + escHtml(r.heure || '—') + '</span>'
      + '<div class="td-main"><div class="td-line1">' + escHtml(r.title || 'Rendez-vous') + '</div>'
        + (sub ? '<div class="td-line2">' + escHtml(sub) + '</div>' : '') + '</div>'
      + '<button class="btn-s btn-sm" onclick="todayOuvrirRdv(\'' + escHtml(q(r.id)) + '\')">Ouvrir</button>'
      + '</li>';
  }).join('') + '</ul>'
    : videAujourdhui('Aucun rendez-vous aujourd\'hui.', '<button class="btn-s btn-sm" onclick="showTab(\'agenda\');openRdvModal(null)">Planifier un RDV</button>');

  // Demandes web non traitées
  var demHtml;
  if (!d.demandes.length && _demandesEtat === 'attente') demHtml = '<div class="td-loading">Chargement des demandes…</div>';
  else if (!d.demandes.length && _demandesEtat === 'erreur') demHtml = '<div class="td-loading">Demandes indisponibles pour l\'instant (connexion ?).</div>';
  else demHtml = d.demandes.length ? '<ul class="td-list">' + d.demandes.slice(0, 8).map(function(x) {
    var src = SOURCE_LABEL[x.source] || SOURCE_LABEL.contact;
    var veh = [x.marque, x.modele].filter(Boolean).join(' ');
    var ref = escHtml(x.collection) + ':' + escHtml(x.id);
    return '<li class="td-item">'
      + '<div class="td-main"><div class="td-line1">' + (escHtml(x.nom) || 'Sans nom') + '</div>'
        + '<div class="td-line2">' + escHtml([src.txt.replace(/^\S+\s/, ''), veh, x.prestations.slice(0,2).join(', ')].filter(Boolean).join(' · ')) + '</div></div>'
      + '<span class="td-meta">' + (x.quand ? escHtml(x.quand.toLocaleDateString('fr-FR', {day:'2-digit', month:'2-digit'})) : '') + '</span>'
      + '<button class="btn-s btn-sm" onclick="todayOuvrirDemande(\'' + q(ref) + '\')">Ouvrir</button>'
      + '</li>';
  }).join('') + '</ul>' + (d.demandes.length > 8 ? '<div class="td-more">+ ' + (d.demandes.length - 8) + ' autre' + (d.demandes.length - 8 > 1 ? 's' : '') + '</div>' : '')
    : videAujourdhui('Aucune demande web en attente.');

  // Nouveaux dossiers de réparation de boîtier
  var repHtml = d.reparations.length ? '<ul class="td-list">' + d.reparations.slice(0, 8).map(function(x) {
    var r = x.reparation || {};
    var ref = escHtml(x.collection) + ':' + escHtml(x.id);
    return '<li class="td-item">'
      + '<div class="td-main"><div class="td-line1">' + escHtml(x.source === 'compte-pro' ? 'Compte pro — ' + ((x.pro && x.pro.societe) || x.nom) : (r.boitierNom || 'Boîtier')) + '</div>'
        + '<div class="td-line2">' + escHtml([x.dossier, x.source === 'compte-pro' ? '' : x.nom, r.envoi === 'atelier' ? 'dépôt atelier' : r.envoi ? 'colis' : ''].filter(Boolean).join(' · ')) + '</div></div>'
      + '<span class="td-meta">' + (x.quand ? escHtml(x.quand.toLocaleDateString('fr-FR', {day:'2-digit', month:'2-digit'})) : '') + '</span>'
      + '<button class="btn-s btn-sm" onclick="todayOuvrirReparation(\'' + q(ref) + '\')">Ouvrir</button>'
      + '</li>';
  }).join('') + '</ul>' + (d.reparations.length > 8 ? '<div class="td-more">+ ' + (d.reparations.length - 8) + ' autre' + (d.reparations.length - 8 > 1 ? 's' : '') + '</div>' : '')
    : (_demandesEtat === 'attente' ? '<div class="td-loading">Chargement…</div>' : videAujourdhui('Aucun nouveau dossier de réparation.'));

  // Factures impayées depuis plus de 15 jours
  var impHtml = d.impayes.length ? '<ul class="td-list">' + d.impayes.slice(0, 8).map(function(x) {
    var jours = Math.floor((new Date().setHours(0,0,0,0) - new Date(x.date)) / 86400000);
    return '<li class="td-item">'
      + '<div class="td-main"><div class="td-line1"><span class="doc-num">' + escHtml(x.num || '—') + '</span> ' + escHtml(x.cn || '—') + '</div>'
        + '<div class="td-line2">Émise le ' + fmtDate(x.date) + ' · <span class="td-late">' + jours + ' j</span></div></div>'
      + '<span class="td-amount">' + fmt(docResteDu(x)) + '</span>'
      + '<button class="btn-s btn-sm" onclick="openPaiementModal(' + Number(x.id) + ')" title="Enregistrer un paiement">' + icone('card') + 'Paiement</button>'
      + '</li>';
  }).join('') + '</ul>' + (d.impayes.length > 8 ? '<div class="td-more">+ ' + (d.impayes.length - 8) + ' autre' + (d.impayes.length - 8 > 1 ? 's' : '') + '</div>' : '')
    : videAujourdhui('Aucune facture impayée depuis plus de ' + IMPAYE_JOURS + ' jours.');

  // Envois préparés par Claude, à valider
  var envHtml = d.envois.length ? '<ul class="td-list">' + d.envois.map(function(x) {
    var p = x.envoiPropose || {};
    return '<li class="td-item">'
      + '<div class="td-main"><div class="td-line1"><span class="doc-num">' + escHtml(x.num || '—') + '</span> ' + escHtml(x.cn || '—') + '</div>'
        + '<div class="td-line2">' + escHtml([p.to, p.at ? 'préparé le ' + new Date(p.at).toLocaleDateString('fr-FR') : ''].filter(Boolean).join(' · ')) + '</div></div>'
      + '<span class="td-amount">' + fmt(x.ttc || 0) + '</span>'
      + '<button class="btn-p btn-sm" onclick="ouvrirEnvoiPropose(' + Number(x.id) + ')">' + icone('send') + 'Ouvrir l\'envoi</button>'
      + '</li>';
  }).join('') + '</ul>'
    : videAujourdhui('Aucun envoi en attente de validation.');

  el.innerHTML = '<div class="td-grid">'
    + carteAujourdhui('rdv', 'RDV du jour', 'calendar', d.rdvs.length, rdvHtml, '<button class="td-link" onclick="showTab(\'agenda\')">Agenda ' + icone('arrow') + '</button>')
    + carteAujourdhui('demandes', 'Demandes web à traiter', 'inbox', d.demandes.length, demHtml, '<button class="td-link" onclick="showTab(\'demandes\')">Toutes les demandes ' + icone('arrow') + '</button>')
    + carteAujourdhui('reparations', 'Nouvelles réparations', 'wrench', d.reparations.length, repHtml, '<button class="td-link" onclick="showTab(\'reparations\')">Tous les dossiers ' + icone('arrow') + '</button>')
    + carteAujourdhui('impayes', 'Impayés &gt; ' + IMPAYE_JOURS + ' jours', 'card', d.impayes.length, impHtml, '<button class="td-link" onclick="navGo(document.querySelector(\'.nb[data-view=impayes]\'))">Tous les impayés ' + icone('arrow') + '</button>')
    + carteAujourdhui('envois', 'Envois à valider', 'send', d.envois.length, envHtml, d.envois.length ? '<button class="td-link" onclick="showTab(\'envois\')">Vue détaillée ' + icone('arrow') + '</button>' : '')
    + '</div>';
}

function todayOuvrirRdv(id) {
  calDate = new Date(); calSelected = new Date();
  showTab('agenda');
  openRdvModal(id, null);
}

var _demandeFocus = null;
function todayOuvrirDemande(ref) {
  _demandeFocus = ref;
  if (_demFilter === 'traite') setDemFilter('nouveau', $('dchip-nouveau'));
  showTab('demandes');
}

// Onglet « Envois à valider » : documents ayant un envoiPropose
function renderEnvois() {
  var el = $('envois-body');
  if (!el) return;
  var docs = loadDocs().filter(function(d){ return d.envoiPropose; });
  el.innerHTML = docs.length ? buildTable(docs, false)
    : '<div class="empty"><div class="empty-icon">' + icone('check') + '</div><div>Aucun envoi en attente de validation.</div></div>';
}

// Rafraîchit les vues de lecture quand les données changent (sync temps réel)
function refreshVuesLecture() {
  var t = ongletCourant();
  if (t === 'today') renderToday();
  if (t === 'envois') renderEnvois();
  majBadgesNav();
}

// ── Recherche rapide Ctrl/⌘+K (réutilise la recherche globale) ──
var _qsItems = [];
var _qsSel = 0;
var _qsRetour = null;

var QS_NAV = [
  { t:'Nouveau document', s:'Ventes', run:function(){ newDoc(); } },
  { t:'Aujourd\'hui', s:'À traiter', tab:'today' },
  { t:'Tableau de bord', s:'À traiter', tab:'dash' },
  { t:'Demandes web', s:'À traiter', tab:'demandes' },
  { t:'Réparations', s:'À traiter', tab:'reparations' },
  { t:'Boutique', s:'À traiter', tab:'boutique' },
  { t:'Envois à valider', s:'À traiter', tab:'envois' },
  { t:'Impayés', s:'À traiter', tab:'liste', view:'impayes' },
  { t:'Agenda', s:'Atelier', tab:'agenda' },
  { t:'Clients', s:'Atelier', tab:'carnet' },
  { t:'Parc auto', s:'Atelier', tab:'parc' },
  { t:'Documents', s:'Ventes', tab:'liste' },
  { t:'Encaissements', s:'Ventes', tab:'liste', view:'encaissements' },
  { t:'Mail', s:'Communication', tab:'mail' },
  { t:'Envoyés', s:'Communication', tab:'envoyes' },
  { t:'Mails automatiques', s:'Communication', tab:'mailsauto' },
  { t:'Catalogue', s:'Réglages', tab:'services' },
  { t:'Template', s:'Réglages', tab:'template' },
  { t:'Options codage', s:'Réglages', tab:'codage' },
  { t:'Stats', s:'Réglages', tab:'stats' }
];

function qsNavRun(n) {
  if (n.run) { n.run(); return; }
  var sel = '.tb-sub .nb[data-tab="' + n.tab + '"]' + (n.view ? '[data-view="' + n.view + '"]' : ':not([data-view])');
  var b = document.querySelector(sel);
  if (b) navGo(b); else showTab(n.tab);
}

function openQuickSearch() {
  var m = $('qs-modal');
  if (!m) return;
  if (!m.hidden) { $('qs-input').focus(); $('qs-input').select(); return; }
  closeMoreSheet();
  _qsRetour = document.activeElement;
  m.hidden = false;
  document.body.classList.add('qs-open');
  $('qs-input').value = '';
  qsRender();
  $('qs-input').focus();
}

function closeQuickSearch() {
  var m = $('qs-modal');
  if (!m || m.hidden) return;
  m.hidden = true;
  document.body.classList.remove('qs-open');
  if (_qsRetour && document.contains(_qsRetour) && _qsRetour.focus) try { _qsRetour.focus(); } catch(e) {}
  _qsRetour = null;
}

function normQs(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

function qsRender() {
  var q = $('qs-input').value.trim();
  var nq = normQs(q);
  var nav = QS_NAV.filter(function(n){ return !nq || normQs(n.t + ' ' + n.s).indexOf(nq) >= 0; })
    .map(function(n){ return { groupe:'Aller à', icon:'arrow', title:n.t, sub:n.s, run:function(){ qsNavRun(n); } }; });
  var res = [];
  if (q.length >= 2) {
    res = globalSearchResults(q).slice(0, 40).map(function(r) {
      return { groupe:'Résultats', emoji:r.icon, title:r.title, sub:r.sub, run:r.run };
    });
    nav = nav.slice(0, 3);
  }
  _qsItems = res.concat(nav);
  _qsSel = 0;
  var html = '', groupe = '';
  _qsItems.forEach(function(it, i) {
    if (it.groupe !== groupe) { groupe = it.groupe; html += '<div class="qs-group" role="presentation">' + groupe + '</div>'; }
    html += '<div class="qs-item" role="option" id="qs-opt-' + i + '" data-i="' + i + '" aria-selected="false">'
      + '<span class="qs-ic">' + (it.emoji ? '<span aria-hidden="true">' + it.emoji + '</span>' : icone(it.icon)) + '</span>'
      + '<span class="qs-txt"><span class="qs-t">' + escHtml(it.title) + '</span>' + (it.sub ? '<span class="qs-s">' + escHtml(it.sub) + '</span>' : '') + '</span>'
      + '</div>';
  });
  if (q.length >= 2 && !res.length) html = '<div class="qs-empty">Aucun résultat pour « ' + escHtml(q) + ' »</div>' + html;
  if (q.length === 1) html = '<div class="qs-empty qs-empty-sm">Tapez au moins 2 caractères pour chercher dans les documents, clients, véhicules et RDV.</div>' + html;
  $('qs-list').innerHTML = html;
  $('qs-all').hidden = q.length < 2;
  qsSelect(0);
}

function qsSelect(i) {
  if (!_qsItems.length) { $('qs-input').removeAttribute('aria-activedescendant'); return; }
  _qsSel = (i + _qsItems.length) % _qsItems.length;
  document.querySelectorAll('#qs-list .qs-item').forEach(function(el) {
    var on = Number(el.dataset.i) === _qsSel;
    el.classList.toggle('on', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) { try { el.scrollIntoView({ block: 'nearest' }); } catch(e) {} }
  });
  $('qs-input').setAttribute('aria-activedescendant', 'qs-opt-' + _qsSel);
}

function qsOuvrir(i) {
  var it = _qsItems[i];
  if (!it) return;
  _qsRetour = null; // le focus suit la nouvelle vue
  closeQuickSearch();
  it.run();
}

function qsVoirTout() {
  var q = $('qs-input').value;
  _qsRetour = null;
  closeQuickSearch();
  showTab('search');
  setTimeout(function(){ $('global-search').value = q; globalSearch(q); $('global-search').focus(); }, 120);
}

(function initQuickSearch() {
  var mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  document.addEventListener('DOMContentLoaded', function() {
    if (mac && $('tb-search-kbd')) $('tb-search-kbd').textContent = '⌘K';
    var list = $('qs-list');
    if (list) {
      list.addEventListener('mousemove', function(e) {
        var it = e.target.closest('.qs-item');
        if (it && Number(it.dataset.i) !== _qsSel) qsSelect(Number(it.dataset.i));
      });
      list.addEventListener('click', function(e) {
        var it = e.target.closest('.qs-item');
        if (it) qsOuvrir(Number(it.dataset.i));
      });
    }
    var m = $('qs-modal');
    if (m) m.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeQuickSearch(); return; }
      if (e.target.id === 'qs-input') {
        if (e.key === 'ArrowDown') { e.preventDefault(); qsSelect(_qsSel + 1); return; }
        if (e.key === 'ArrowUp')   { e.preventDefault(); qsSelect(_qsSel - 1); return; }
        if (e.key === 'Enter')     { e.preventDefault(); qsOuvrir(_qsSel); return; }
      }
      if (e.key === 'Tab') { // focus piégé dans la fenêtre
        var f = Array.prototype.filter.call(m.querySelectorAll('input,button'), function(x){ return !x.hidden && x.offsetParent !== null; });
        if (!f.length) return;
        var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    });
    var ms = $('more-sheet');
    if (ms) ms.addEventListener('keydown', function(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMoreSheet(); return; }
      if (e.key === 'Tab') {
        var f = Array.prototype.slice.call(ms.querySelectorAll('button'));
        var i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    });
  });
  // Ctrl/⌘+K partout, y compris depuis un champ de saisie
  window.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && $('more-sheet') && !$('more-sheet').hidden) { e.stopPropagation(); closeMoreSheet(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
      if (!$('app') || getComputedStyle($('app')).display === 'none') return;
      e.preventDefault();
      e.stopPropagation();
      var m = $('qs-modal');
      if (m && !m.hidden) closeQuickSearch(); else openQuickSearch();
    }
  }, true);
})();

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

function renderCodageClientResults() {
  var q = normCodageStr($('codage-client-search').value);
  var box = $('codage-client-results');
  if (!q) { box.style.display = 'none'; box.innerHTML = ''; return; }
  var matches = loadClients().filter(function(c) {
    var hay = normCodageStr([c.nom, c.tel, c.email, c.vm, c.vmo, c.vim].join(' '));
    return hay.indexOf(q) >= 0;
  }).slice(0, 15);
  box.style.display = 'block';
  box.innerHTML = matches.length ? matches.map(function(c) {
    var veh = (c.vehs && c.vehs[0]) ? (c.vehs[0].vm + ' ' + c.vehs[0].vmo) : (c.vm ? (c.vm + ' ' + c.vmo) : '');
    return '<div class="search-result-item" onclick="pickCodageClient(' + c.id + ')">'
      + '<div style="font-weight:600;font-size:13px">' + escHtml(c.nom) + '</div>'
      + '<div style="font-size:12px;color:var(--text-dim)">' + escHtml(veh || 'Aucun véhicule enregistré') + '</div>'
      + '</div>';
  }).join('') : '<div style="padding:12px;font-size:12.5px;color:var(--text-muted)">Aucun client trouvé.</div>';
}

function pickCodageClient(id) {
  var cl = loadClients().find(function(c) { return c.id === id; });
  if (!cl) return;
  _codageClient = cl;
  $('codage-client-results').style.display = 'none';
  $('codage-client-search').value = '';
  $('codage-client-picked').style.display = 'block';
  $('codage-client-picked-name').textContent = cl.nom + (cl.email ? ' — ' + cl.email : '');

  _codageVehs = (cl.vehs && cl.vehs.length) ? cl.vehs : (cl.vm ? [{ vm: cl.vm, vmo: cl.vmo, vmot: cl.vmot, van: cl.van, vim: cl.vim }] : []);
  var vehRow = $('codage-veh-row'), vehSel = $('codage-veh-select');
  if (_codageVehs.length) {
    vehSel.innerHTML = _codageVehs.map(function(v, i) {
      return '<option value="' + i + '">' + escHtml([v.vm, v.vmo, v.van ? '(' + v.van + ')' : ''].filter(Boolean).join(' ') || 'Véhicule ' + (i + 1)) + '</option>';
    }).join('');
    vehRow.style.display = 'block';
    vehSel.selectedIndex = 0;
    onCodageVehChange();
  } else {
    vehRow.style.display = 'none';
    _codageVeh = null;
    $('codage-model-card').style.display = 'block';
    populateCodageModelSelect(null);
    $('codage-options-card').style.display = 'block';
    $('codage-send-card').style.display = 'block';
    renderCodageOptions();
    prefillCodageSend();
  }
}

function resetCodageClient() {
  _codageClient = null; _codageVeh = null; _codageVehs = [];
  $('codage-client-picked').style.display = 'none';
  $('codage-veh-row').style.display = 'none';
  $('codage-model-card').style.display = 'none';
  $('codage-options-card').style.display = 'none';
  $('codage-send-card').style.display = 'none';
  $('codage-client-search').value = '';
  $('codage-client-search').focus();
}

function onCodageVehChange() {
  var i = Number($('codage-veh-select').value || 0);
  _codageVeh = _codageVehs[i] || null;
  $('codage-immat').value = (_codageVeh && _codageVeh.vim) || '';
  $('codage-finition').value = (_codageVeh && _codageVeh.vmot) ? (_codageVeh.vmot + (_codageVeh.van ? ' / ' + _codageVeh.van : '')) : ((_codageVeh && _codageVeh.van) || '');

  $('codage-model-card').style.display = 'block';
  $('codage-options-card').style.display = 'block';
  $('codage-send-card').style.display = 'block';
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
  var cat = window.CODAGES_CATALOGUE || {};
  var sel = $('codage-model-select');
  var keys = Object.keys(cat);
  sel.innerHTML = '<option value="">— Choisir un modèle —</option>' + keys.map(function(k) {
    var m = cat[k];
    return '<option value="' + k + '">' + escHtml(m.marque + ' ' + m.modele + ' (' + m.periode + ')') + '</option>';
  }).join('');
  sel.value = preselectKey || '';
  _codageModelKey = sel.value || null;
}

var FAISABILITE_LABELS = { OUI: 'OUI', COND: 'SOUS CONDITION', RETROFIT: 'RETROFIT', ENTRETIEN: 'ENTRETIEN' };
var FAISABILITE_COLORS = {
  OUI:       { bg: '#dcfce7', fg: '#0b7a52' },
  COND:      { bg: '#fef3c7', fg: '#92610a' },
  RETROFIT:  { bg: '#dbeafe', fg: '#1d4ed8' },
  ENTRETIEN: { bg: '#e5e7eb', fg: '#374151' },
};

function renderCodageOptions() {
  var key = $('codage-model-select').value;
  _codageModelKey = key || null;
  var box = $('codage-cats');
  var m = key && window.CODAGES_CATALOGUE ? window.CODAGES_CATALOGUE[key] : null;
  if (!m) { box.innerHTML = '<p style="color:var(--text-muted);font-size:13px">Choisis un modèle de catalogue ci-dessus.</p>'; return; }

  box.innerHTML = m.categories.map(function(cat, ci) {
    var rows = cat.items.map(function(it, ii) {
      var col = FAISABILITE_COLORS[it.faisabilite] || FAISABILITE_COLORS.OUI;
      var id = 'codage-chk-' + ci + '-' + ii;
      return '<label style="display:grid;grid-template-columns:20px 1fr 130px;gap:10px;align-items:start;padding:7px 0;border-bottom:1px solid var(--border);cursor:pointer">'
        + '<input type="checkbox" id="' + id + '" checked style="margin-top:3px"/>'
        + '<span><span style="font-size:13px;color:var(--text)">' + escHtml(it.option) + '</span>'
        + '<span style="display:block;font-size:11.5px;color:var(--text-dim);margin-top:2px">' + escHtml(it.prerequis) + '</span></span>'
        + '<span style="justify-self:start;font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:20px;background:' + col.bg + ';color:' + col.fg + ';white-space:nowrap">' + FAISABILITE_LABELS[it.faisabilite] + '</span>'
        + '</label>';
    }).join('');
    return '<div style="margin-bottom:14px">'
      + '<div style="display:flex;align-items:center;justify-content:space-between;margin:10px 0 4px">'
        + '<div style="font-size:13.5px;font-weight:700;color:var(--text)">' + escHtml(cat.nom) + ' <span style="color:var(--text-muted);font-weight:400">(' + cat.items.length + ')</span></div>'
        + '<div style="display:flex;gap:6px">'
          + '<button type="button" class="btn-s btn-sm" onclick="setCatCodageChecks(' + ci + ',true)">Tout</button>'
          + '<button type="button" class="btn-s btn-sm" onclick="setCatCodageChecks(' + ci + ',false)">Aucun</button>'
        + '</div>'
      + '</div>'
      + rows
    + '</div>';
  }).join('');
}

function setAllCodageChecks(val) {
  document.querySelectorAll('#codage-cats input[type=checkbox]').forEach(function(cb) { cb.checked = val; });
}
function setCatCodageChecks(ci, val) {
  document.querySelectorAll('#codage-cats input[id^="codage-chk-' + ci + '-"]').forEach(function(cb) { cb.checked = val; });
}

function prefillCodageSend() {
  var m = _codageModelKey && window.CODAGES_CATALOGUE ? window.CODAGES_CATALOGUE[_codageModelKey] : null;
  $('codage-to-email').value = (_codageClient && _codageClient.email) || '';
  $('codage-subject').value = 'Vos options de codage — ' + (m ? (m.marque + ' ' + m.modele) : 'votre véhicule') + ' — AREPROG';
  $('codage-message').value = 'Bonjour ' + ((_codageClient && _codageClient.nom) ? _codageClient.nom.split(' ')[0] : '') + ',\n\n'
    + 'Voici la liste des options personnalisables par codage sur votre véhicule, avec leur faisabilité et les prérequis éventuels. '
    + 'Cochez celles qui vous intéressent sur le document et faites-le nous savoir pour un devis.\n\n'
    + 'Cordialement, AREPROG';
  $('codage-send-status').style.display = 'none';
  $('codage-send-btn').disabled = false;
  $('codage-send-btn').textContent = '📧 Envoyer';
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

async function previewCodagePdf() {
  if (!_codageModelKey) { alert('Choisis d’abord un modèle de catalogue.'); return; }
  buildCodagePreviewHtml();
  var b64 = await generateCodagePdfBase64();
  var bin = atob(b64);
  var bytes = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  var blob = new Blob([bytes], { type: 'application/pdf' });
  window.open(URL.createObjectURL(blob), '_blank');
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
  var toEmail = $('codage-to-email').value.trim();
  if (!toEmail || !toEmail.includes('@')) { showCodageSendStatus('error', 'Email invalide.'); return; }
  var subject = $('codage-subject').value.trim();
  if (!subject) { showCodageSendStatus('error', 'L’objet du mail est obligatoire.'); return; }
  if (!_codageModelKey) { showCodageSendStatus('error', 'Choisis d’abord un modèle de catalogue.'); return; }

  var btn = $('codage-send-btn');
  btn.disabled = true;
  btn.textContent = 'Génération PDF…';

  try {
    var m = window.CODAGES_CATALOGUE[_codageModelKey];
    var info = buildCodagePreviewHtml();
    if (!info.total) throw new Error('Aucune option cochée : sélectionne au moins une ligne à envoyer.');
    var pdfB64 = await generateCodagePdfBase64();

    var filename = 'Options-codage-' + m.marque + '-' + m.modele.replace(/[^a-zA-Z0-9]+/g, '-') + '.pdf';
    btn.textContent = 'Envoi en cours…';
    var tpl = loadTemplate();
    var html = buildCodageEmailHtml(tpl, $('codage-message').value);
    await envoyerEmail(toEmail, subject, html, NOTIF_EMAIL, [{ filename: filename, content: pdfB64 }]);

    showCodageSendStatus('success', 'Email envoyé à ' + toEmail + ' ✓');
    btn.textContent = '✓ Envoyé !';
    showNotifBanner('📧', 'Liste de codages envoyée !', m.marque + ' ' + m.modele + ' → ' + toEmail);
    setTimeout(function() { prefillCodageSend(); }, 2000);
  } catch (e) {
    console.error('Envoi email codage:', e);
    var msg = e.text || e.message || 'Réessaie.';
    if (/load failed|failed to fetch|networkerror/i.test(msg)) msg = 'Connexion au serveur interrompue pendant l’envoi. Réessaie ; si ça persiste, décoche quelques lignes pour réduire la taille du PDF.';
    showCodageSendStatus('error', 'Erreur : ' + msg);
    btn.disabled = false;
    btn.textContent = '📧 Envoyer';
  }
}

function showCodageSendStatus(type, msg) {
  var el = $('codage-send-status');
  el.style.display = 'block';
  el.style.background = type === 'success' ? 'rgba(34,197,94,.1)' : 'rgba(239,68,68,.1)';
  el.style.color = type === 'success' ? 'var(--green)' : 'var(--red)';
  el.style.border = '1px solid ' + (type === 'success' ? 'rgba(34,197,94,.2)' : 'rgba(239,68,68,.2)');
  el.textContent = msg;
}

// ══════════════════════════════════════════════════════════════
//  MAIL — envoi email libre à un client (documents/photos/vidéos
//  liés + modèles prédéfinis), via la fonction générique envoyerEmail.
// ══════════════════════════════════════════════════════════════
var _mailClient = null;

function vehLabelShort(v) {
  if (!v) return '';
  return [v.vm, v.vmo, v.van ? '(' + v.van + ')' : ''].filter(Boolean).join(' ');
}
function mailSalutation(cl) {
  var prenom = ((cl && cl.nom) || '').trim().split(/\s+/)[0] || '';
  return 'Bonjour' + (prenom ? ' ' + prenom : '') + ',';
}
function mailSignature(tpl) {
  var contact = [tpl.tel, tpl.web].filter(Boolean).join(' · ');
  return 'Cordialement,\n' + (tpl.nom || 'AREPROG') + (contact ? '\n' + contact : '');
}

// Modèles de message prédéfinis : chaque entrée génère objet + corps à
// partir du client / véhicule sélectionné et des coordonnées de l'atelier
// (onglet Template). Reste modifiable avant l'envoi.
var MAIL_TEMPLATES = [
  {
    id: 'documents', label: '📎 Envoi de documents / photos',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Documents' + (veh ? ' — ' + vehLabelShort(veh) : ''); },
    message: function(cl, veh, tpl) {
      return mailSalutation(cl) + '\n\n'
        + 'Vous trouverez ci-joint les documents' + (veh ? ' concernant votre ' + vehLabelShort(veh) : '') + '.\n\n'
        + 'N\'hésitez pas à revenir vers nous pour toute question.\n\n'
        + mailSignature(tpl);
    }
  },
  {
    id: 'diagnostic', label: '🔍 Photos/vidéos du diagnostic',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Diagnostic' + (veh ? ' — ' + vehLabelShort(veh) : ''); },
    message: function(cl, veh, tpl) {
      return mailSalutation(cl) + '\n\n'
        + 'Suite à notre intervention sur votre' + (veh ? ' ' + vehLabelShort(veh) : ' véhicule') + ', vous trouverez ci-joint les photos/vidéos de l\'anomalie constatée.\n\n'
        + 'N\'hésitez pas à nous contacter pour toute question ou pour convenir d\'un rendez-vous.\n\n'
        + mailSignature(tpl);
    }
  },
  {
    id: 'relance', label: '📄 Relance devis',
    subject: function(cl, veh, tpl) {
      var d = mailLatestDevis(cl);
      return (tpl.nom || 'AREPROG') + ' — Suivi de votre devis' + (d && d.num ? ' ' + d.num : '');
    },
    message: function(cl, veh, tpl) {
      var d = mailLatestDevis(cl);
      var ref = d ? ' ' + (d.num || '') + (d.ttc ? ', d\'un montant de ' + fmt(d.ttc) : '') + (d.ech ? ' (valable jusqu\'au ' + fmtDate(d.ech) + ')' : '') : '';
      return mailSalutation(cl) + '\n\n'
        + 'Nous revenons vers vous concernant le devis' + ref + ' que nous vous avons transmis' + (veh ? ' pour votre ' + vehLabelShort(veh) : '') + '.\n\n'
        + 'N\'hésitez pas à nous contacter si vous avez des questions, ou pour convenir ensemble d\'un créneau à l\'atelier.'
        + (d ? ' Vous trouverez ci-dessus le devis correspondant, accessible depuis la liste « Devis / factures / OdR » de cet onglet si vous souhaitez le renvoyer.' : '') + '\n\n'
        + mailSignature(tpl);
    }
  },
  {
    id: 'rappel-rdv', label: '📅 Rappel de rendez-vous',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Rappel de votre rendez-vous'; },
    message: function(cl, veh, tpl) {
      return mailSalutation(cl) + '\n\n'
        + 'Nous vous confirmons votre rendez-vous à l\'atelier' + (veh ? ' pour votre ' + vehLabelShort(veh) : '') + '.\n\n'
        + 'Merci de nous prévenir au plus vite en cas d\'empêchement.\n\n'
        + mailSignature(tpl);
    }
  },
  {
    id: 'merci', label: '🙏 Merci pour votre visite',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Merci pour votre visite'; },
    message: function(cl, veh, tpl) {
      return mailSalutation(cl) + '\n\n'
        + 'Merci pour votre confiance suite à l\'intervention réalisée sur votre' + (veh ? ' ' + vehLabelShort(veh) : ' véhicule') + '.\n\n'
        + 'N\'hésitez pas à revenir vers nous pour toute question, nous restons à votre disposition.\n\n'
        + mailSignature(tpl);
    }
  },
  {
    id: 'suivi-repro', label: '⚙️ Suivi après reprogrammation',
    subject: function(cl, veh, tpl) { return (tpl.nom || 'AREPROG') + ' — Suivi de votre reprogrammation'; },
    message: function(cl, veh, tpl) {
      return mailSalutation(cl) + '\n\n'
        + 'Nous espérons que votre' + (veh ? ' ' + vehLabelShort(veh) : ' véhicule') + ' vous donne pleinement satisfaction depuis la reprogrammation réalisée à l\'atelier.\n\n'
        + 'N\'hésitez pas à nous faire un retour ou à nous contacter en cas de besoin.\n\n'
        + mailSignature(tpl);
    }
  },
];

function initMailTab() {
  var sel = $('mail-template-select');
  if (sel && !sel.options.length) {
    sel.innerHTML = '<option value="">— Message personnalisé —</option>' + MAIL_TEMPLATES.map(function(t) {
      return '<option value="' + t.id + '">' + escHtml(t.label) + '</option>';
    }).join('');
  }
}

// ── Onglet « Envoyés » : historique des emails (Resend → Firestore, fonction emails-envoyes) ──
// Couvre tout ce qui part via Resend : envois depuis la gestion, rappels RDV
// automatiques, notifications de demandes. L'archive Firestore garde les
// emails au-delà de la durée de conservation de Resend.
var _sentMails = null;
var _sentMailsLoading = false;
var SENT_MAIL_STATUS = {
  sent:             ['Envoyé',     '#64748b'],
  delivered:        ['Délivré',    '#16a34a'],
  opened:           ['Ouvert',     '#0d5baf'],
  clicked:          ['Cliqué',     '#0d5baf'],
  bounced:          ['Rejeté',     '#dc2626'],
  complained:       ['Spam',       '#dc2626'],
  failed:           ['Échec',      '#dc2626'],
  delivery_delayed: ['Retardé',    '#d97706'],
  queued:           ['En attente', '#64748b'],
  scheduled:        ['Programmé',  '#64748b'],
  canceled:         ['Annulé',     '#64748b'],
};

function fmtSentMailDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function loadSentMails(force) {
  if (_sentMailsLoading) return;
  if (_sentMails && !force) { renderSentMails(); return; }
  _sentMailsLoading = true;
  var btn = $('sent-mails-refresh');
  btn.disabled = true;
  var status = $('sent-mails-status');
  status.style.display = 'block';
  status.textContent = 'Chargement de l\u2019historique…';
  authedFetch('/.netlify/functions/emails-envoyes')
    .then(function(res) {
      return res.json().catch(function(){ return {}; }).then(function(j) {
        if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
        return j;
      });
    })
    .then(function(j) {
      _sentMails = j.emails || [];
      status.textContent = j.syncError || '';
      status.style.display = j.syncError ? 'block' : 'none';
      renderSentMails();
    })
    .catch(function(e) {
      status.style.display = 'block';
      status.textContent = '⚠️ ' + (e.message || 'Chargement impossible.');
    })
    .then(function() { _sentMailsLoading = false; btn.disabled = false; });
}

function renderSentMails() {
  var box = $('sent-mails-list');
  if (!_sentMails) { box.innerHTML = ''; return; }
  var q = normCodageStr($('sent-mails-search').value);
  var list = _sentMails.filter(function(m) {
    return !q || normCodageStr([m.subject, (m.to || []).join(' ')].join(' ')).indexOf(q) >= 0;
  });
  if (!list.length) {
    box.innerHTML = '<div style="font-size:12.5px;color:var(--text-muted);padding:10px 0">' + (_sentMails.length ? 'Aucun email ne correspond.' : 'Aucun email envoyé pour l\u2019instant.') + '</div>';
    return;
  }
  box.innerHTML = list.map(function(m) {
    var st = SENT_MAIL_STATUS[m.lastEvent] || [m.lastEvent || '—', '#64748b'];
    var pj = (m.attachments && m.attachments.length) ? ' · 📎 ' + m.attachments.length : '';
    return '<div class="search-result-item" onclick="openSentMail(\'' + escHtml(m.id) + '\')" style="display:flex;gap:10px;align-items:flex-start;justify-content:space-between">'
      + '<div style="min-width:0">'
      +   '<div style="font-weight:600;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(m.subject || '(sans objet)') + '</div>'
      +   '<div style="font-size:12px;color:var(--text-dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">À ' + escHtml((m.to || []).join(', ')) + pj + '</div>'
      + '</div>'
      + '<div style="text-align:right;flex-shrink:0">'
      +   '<div style="font-size:11.5px;color:var(--text-muted)">' + escHtml(fmtSentMailDate(m.createdAt)) + '</div>'
      +   '<span style="display:inline-block;margin-top:3px;font-size:11px;font-weight:600;color:#fff;background:' + st[1] + ';border-radius:10px;padding:1px 8px">' + escHtml(st[0]) + '</span>'
      + '</div>'
      + '</div>';
  }).join('');
}

function openSentMail(id) {
  var m = (_sentMails || []).find(function(x){ return x.id === id; }) || { id: id };
  $('sent-mail-subject').textContent = m.subject || '(sans objet)';
  var meta = function(e) {
    var st = SENT_MAIL_STATUS[e.lastEvent] || [e.lastEvent || '—'];
    return '<div><b>À :</b> ' + escHtml((e.to || []).join(', ')) + '</div>'
      + (e.from ? '<div><b>De :</b> ' + escHtml(e.from) + '</div>' : '')
      + '<div><b>Date :</b> ' + escHtml(fmtSentMailDate(e.createdAt)) + ' · <b>Statut :</b> ' + escHtml(st[0]) + '</div>'
      + ((e.attachments && e.attachments.length) ? '<div><b>Pièces jointes :</b> ' + escHtml(e.attachments.join(', ')) + '</div>' : '');
  };
  $('sent-mail-meta').innerHTML = meta(m);
  var frame = $('sent-mail-frame');
  frame.srcdoc = '<p style="font-family:sans-serif;color:#64748b">Chargement…</p>';
  $('sent-mail-modal').classList.add('open');
  authedFetch('/.netlify/functions/emails-envoyes?id=' + encodeURIComponent(id))
    .then(function(res) {
      return res.json().catch(function(){ return {}; }).then(function(j) {
        if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
        return j.email;
      });
    })
    .then(function(e) {
      $('sent-mail-meta').innerHTML = meta(Object.assign({}, m, e));
      frame.srcdoc = e.html
        || (e.text ? '<pre style="white-space:pre-wrap;font-family:sans-serif">' + escHtml(e.text) + '</pre>'
                   : '<p style="font-family:sans-serif;color:#64748b">Contenu non disponible (plus conservé par Resend).</p>');
    })
    .catch(function(err) {
      frame.srcdoc = '<p style="font-family:sans-serif;color:#dc2626">' + escHtml(err.message || 'Chargement impossible.') + '</p>';
    });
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
var MA_STATUT = {
  envoye:    ['Envoyé',    'ma-ok'],
  echec:     ['Échec',     'ma-ko'],
  desactive: ['Bloqué',    'ma-off'],
};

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
  if (!_ma) { st.hidden = false; st.textContent = 'Chargement…'; }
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
    st.textContent = '⚠️ ' + (e.message || 'Chargement impossible.');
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
  sel.innerHTML = '<option value="">Tous les mails</option>' + _ma.types.map(function(t) {
    return '<option value="' + escHtml(t.id) + '">' + escHtml(t.groupe + ' — ' + t.titre) + '</option>';
  }).join('');
  sel.value = v;
}

function renderMailsAuto() {
  if (!_ma) return;
  var now = Date.now(), J = 86400000;
  var stats = {};
  _ma.journal.forEach(function(e) {
    var s = stats[e.type] = stats[e.type] || { n30: 0, n7: 0, echecs: 0, bloques: 0, dernier: null };
    var age = now - new Date(e.at).getTime();
    if (e.statut === 'envoye') {
      if (age <= 30 * J) s.n30++;
      if (age <= 7 * J) s.n7++;
      if (!s.dernier) s.dernier = e;
    } else if (e.statut === 'echec' && age <= 30 * J) s.echecs++;
    else if (e.statut === 'desactive' && age <= 30 * J) s.bloques++;
  });
  var j24 = _ma.journal.filter(function(e){ return e.statut === 'envoye' && now - new Date(e.at).getTime() <= J; }).length;
  var j30 = _ma.journal.filter(function(e){ return e.statut === 'envoye' && now - new Date(e.at).getTime() <= 30 * J; }).length;
  var ech7 = _ma.journal.filter(function(e){ return e.statut === 'echec' && now - new Date(e.at).getTime() <= 7 * J; }).length;
  var nbOff = _ma.types.filter(function(t){ return _ma.off[t.id]; }).length;
  $('ma-kpis').innerHTML =
      '<div class="btq-kpi"><b>' + j24 + '</b><span>envoyé' + (j24 > 1 ? 's' : '') + ' ces dernières 24 h</span></div>'
    + '<div class="btq-kpi"><b>' + j30 + '</b><span>envoyé' + (j30 > 1 ? 's' : '') + ' sur 30 jours</span></div>'
    + '<div class="btq-kpi' + (ech7 ? ' warn' : '') + '"><b>' + ech7 + '</b><span>échec' + (ech7 > 1 ? 's' : '') + ' sur 7 jours</span></div>'
    + '<div class="btq-kpi' + (nbOff ? ' warn' : '') + '"><b>' + nbOff + ' / ' + _ma.types.length + '</b><span>mail' + (nbOff > 1 ? 's' : '') + ' désactivé' + (nbOff > 1 ? 's' : '') + '</span></div>';
  document.querySelectorAll('[data-badge="mailsauto"]').forEach(function(b) { b.textContent = ech7; b.hidden = !ech7; });

  var groupes = [];
  _ma.types.forEach(function(t) { if (groupes.indexOf(t.groupe) < 0) groupes.push(t.groupe); });
  $('ma-types').innerHTML = groupes.map(function(g) {
    return '<div class="ma-groupe"><div class="ma-groupe-titre">' + escHtml(g) + '</div><div class="ma-grid">'
      + _ma.types.filter(function(t){ return t.groupe === g; }).map(function(t) {
        var actif = !_ma.off[t.id];
        var s = stats[t.id] || { n30: 0, n7: 0, echecs: 0, bloques: 0, dernier: null };
        var dernier = s.dernier
          ? 'Dernier : ' + escHtml(fmtSentMailDate(s.dernier.at)) + (s.dernier.resendId ? ' · <button class="ma-lien" onclick="openSentMail(\'' + escHtml(s.dernier.resendId) + '\')">voir le mail</button>' : '')
          : 'Aucun envoi sur 60 jours';
        return '<div class="ma-carte' + (actif ? '' : ' off') + '">'
          + '<div class="ma-carte-tete">'
          +   '<div style="min-width:0"><div class="ma-titre">' + escHtml(t.titre) + '</div>'
          +   '<span class="ma-dest ' + (t.dest === 'client' ? 'cl' : 'at') + '">' + (t.dest === 'client' ? 'Au client' : 'À vous (atelier)') + '</span>'
          +   (t.essentiel ? '<span class="ma-dest ess" title="Le désactiver bloque une étape du parcours client">Essentiel</span>' : '') + '</div>'
          +   '<label class="ma-switch" title="' + (actif ? 'Actif — cliquer pour désactiver' : 'Désactivé — cliquer pour réactiver') + '">'
          +     '<input type="checkbox"' + (actif ? ' checked' : '') + ' onchange="basculerMailAuto(\'' + escHtml(t.id) + '\', this)"/><span></span></label>'
          + '</div>'
          + '<div class="ma-quand">' + escHtml(t.quand) + '</div>'
          + '<div class="ma-chiffres"><span><b>' + s.n7 + '</b> sur 7 j</span><span><b>' + s.n30 + '</b> sur 30 j</span>'
          +   (s.echecs ? '<span class="ko"><b>' + s.echecs + '</b> échec' + (s.echecs > 1 ? 's' : '') + '</span>' : '')
          +   (s.bloques ? '<span class="off"><b>' + s.bloques + '</b> bloqué' + (s.bloques > 1 ? 's' : '') + '</span>' : '')
          + '</div>'
          + '<div class="ma-dernier">' + dernier + ' <button class="ma-lien" onclick="voirJournalType(\'' + escHtml(t.id) + '\')">historique</button></div>'
          + '</div>';
      }).join('') + '</div></div>';
  }).join('');
  renderMaJournal();
}

function basculerMailAuto(id, el) {
  var t = maType(id), actif = el.checked;
  if (!actif && t.essentiel && !confirm('« ' + t.titre + ' » est essentiel :\n' + t.quand + '\n\nLe désactiver quand même ?')) { el.checked = true; return; }
  el.disabled = true;
  authedFetch('/.netlify/functions/emails-envoyes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'mailsAuto', type: id, actif: actif }),
  }).then(function(res) {
    return res.json().catch(function(){ return {}; }).then(function(j) {
      if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
      _ma.off = j.off || {};
      renderMailsAuto();
      showNotifBanner(actif ? '✅' : '⏸', actif ? 'Mail réactivé' : 'Mail désactivé', t.titre);
    });
  }).catch(function(e) {
    el.checked = !actif; el.disabled = false;
    alert('Modification impossible : ' + (e.message || 'erreur'));
  });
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
  var type = $('ma-type-filtre').value;
  var q = normCodageStr($('ma-search').value);
  var base = _ma.journal.filter(function(e) {
    return (!type || e.type === type)
      && (!q || normCodageStr([e.subject, (e.to || []).join(' '), e.ref, maType(e.type).titre].join(' ')).indexOf(q) >= 0);
  });
  ['', 'envoye', 'echec', 'desactive'].forEach(function(s) {
    var n = s ? base.filter(function(e){ return e.statut === s; }).length : base.length;
    if ($('ma-c-' + s)) $('ma-c-' + s).textContent = n;
  });
  var list = base.filter(function(e){ return !_maFiltre || e.statut === _maFiltre; }).slice(0, 300);
  if (!list.length) {
    $('ma-journal').innerHTML = '<div style="font-size:12.5px;color:var(--text-muted);padding:10px 0">'
      + (_ma.journal.length ? 'Aucun envoi ne correspond.' : 'Aucun mail automatique sur les 60 derniers jours (le journal démarre avec cette mise à jour).') + '</div>';
    return;
  }
  $('ma-journal').innerHTML = list.map(function(e) {
    var st = MA_STATUT[e.statut] || [e.statut || '—', ''];
    var t = maType(e.type);
    var clic = e.resendId ? ' onclick="openSentMail(\'' + escHtml(e.resendId) + '\')" style="cursor:pointer"' : '';
    return '<div class="ma-ligne' + (_maNouveaux[e.id] ? ' neuf' : '') + '"' + clic + '>'
      + '<div class="ma-l-date">' + escHtml(fmtSentMailDate(e.at)) + '</div>'
      + '<div class="ma-l-corps">'
      +   '<div class="ma-l-type">' + escHtml(t.titre) + (e.ref ? ' · <span>' + escHtml(e.ref) + '</span>' : '') + '</div>'
      +   '<div class="ma-l-sujet">' + escHtml(e.subject || '(sans objet)') + '</div>'
      +   '<div class="ma-l-to">À ' + escHtml((e.to || []).join(', ')) + (e.erreur ? ' · <span class="ko">' + escHtml(e.erreur) + '</span>' : '') + '</div>'
      + '</div>'
      + '<span class="ma-badge ' + st[1] + '">' + escHtml(st[0]) + '</span>'
      + '</div>';
  }).join('');
}

function renderMailClientResults() {
  var q = normCodageStr($('mail-client-search').value);
  var box = $('mail-client-results');
  if (!q) { box.style.display = 'none'; box.innerHTML = ''; return; }
  var matches = loadClients().filter(function(c) {
    var hay = normCodageStr([c.nom, c.tel, c.email, c.vm, c.vmo, c.vim].join(' '));
    return hay.indexOf(q) >= 0;
  }).slice(0, 15);
  box.style.display = 'block';
  box.innerHTML = matches.length ? matches.map(function(c) {
    var veh = (c.vehs && c.vehs[0]) ? (c.vehs[0].vm + ' ' + c.vehs[0].vmo) : (c.vm ? (c.vm + ' ' + c.vmo) : '');
    return '<div class="search-result-item" onclick="pickMailClient(' + c.id + ')">'
      + '<div style="font-weight:600;font-size:13px">' + escHtml(c.nom) + '</div>'
      + '<div style="font-size:12px;color:var(--text-dim)">' + escHtml(veh || 'Aucun véhicule enregistré') + (c.email ? ' · ' + escHtml(c.email) : '') + '</div>'
      + '</div>';
  }).join('') : '<div style="padding:12px;font-size:12.5px;color:var(--text-muted)">Aucun client trouvé.</div>';
}

function mailVehs() {
  var cl = _mailClient;
  if (!cl) return [];
  return (cl.vehs && cl.vehs.length) ? cl.vehs
    : (cl.vm ? [{ vm: cl.vm, vmo: cl.vmo || '', van: cl.van || '', photos: cl.photos || [], videos: cl.videos || [] }] : []);
}

function pickMailClient(id) {
  var cl = loadClients().find(function(c) { return c.id === id; });
  if (!cl) return;
  _mailClient = cl;
  $('mail-client-results').style.display = 'none';
  $('mail-client-search').value = '';
  $('mail-client-picked').style.display = 'block';
  $('mail-client-picked-name').textContent = cl.nom + (cl.email ? ' — ' + cl.email : '');

  var lastInfo = $('mail-last-info');
  if (cl.lastEmailAt) {
    lastInfo.textContent = '✉️ Dernier email envoyé le ' + new Date(cl.lastEmailAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' à ' + (cl.lastEmailTo || '');
    lastInfo.style.display = 'block';
  } else {
    lastInfo.style.display = 'none';
  }

  $('mail-files-card').style.display = 'block';
  $('mail-msg-card').style.display = 'block';
  renderMailVehSelect();
  renderMailFiles();
  $('mail-to-email').value = cl.email || '';
  $('mail-template-select').value = '';
  $('mail-subject').value = '';
  $('mail-message').value = '';
  $('mail-send-status').style.display = 'none';
  $('mail-send-btn').disabled = false;
  $('mail-send-btn').textContent = '📧 Envoyer';
}

function resetMailClient() {
  _mailClient = null;
  $('mail-client-picked').style.display = 'none';
  $('mail-files-card').style.display = 'none';
  $('mail-msg-card').style.display = 'none';
  $('mail-client-search').value = '';
  $('mail-client-search').focus();
}

function renderMailVehSelect() {
  var vehs = mailVehs();
  var row = $('mail-veh-row'), sel = $('mail-veh-select');
  if (vehs.length > 1) {
    sel.innerHTML = '<option value="">— Aucun véhicule spécifique —</option>' + vehs.map(function(v, i) {
      return '<option value="' + i + '">' + escHtml(vehLabelShort(v) || ('Véhicule ' + (i + 1))) + '</option>';
    }).join('');
    row.style.display = 'block';
  } else {
    row.style.display = 'none';
    sel.innerHTML = '';
  }
}

function mailSelectedVeh() {
  var vehs = mailVehs();
  if (!vehs.length) return null;
  if (vehs.length === 1) return vehs[0];
  var sel = $('mail-veh-select');
  var i = sel && sel.value !== '' ? Number(sel.value) : -1;
  return i >= 0 ? vehs[i] : null;
}

function applyMailTemplate() {
  var id = $('mail-template-select').value;
  if (!id || !_mailClient) return;
  var t = MAIL_TEMPLATES.find(function(m) { return m.id === id; });
  if (!t) return;
  var tpl = loadTemplate();
  var veh = mailSelectedVeh();
  $('mail-subject').value = t.subject(_mailClient, veh, tpl);
  $('mail-message').value = t.message(_mailClient, veh, tpl);
}

// Liste des fichiers rattachés au client (documents divers + photos/vidéos
// de chacun de ses véhicules) avec une case à cocher par fichier — mêmes
// URLs Firebase Storage que dans l'historique client (showClientHistory).
// Devis/factures/ordres de réparation du client (même rapprochement par nom
// que showClientHistory/clientDocsFor), du plus récent au plus ancien.
function mailDocsFor(cl) {
  return loadDocs().filter(function(d) { return (d.cn || '').trim().toLowerCase() === (cl.nom || '').trim().toLowerCase(); })
    .sort(function(a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
}

// Devis non annulé le plus récent du client — utilisé pour personnaliser le
// modèle « Relance devis » (référence, montant, validité réels).
function mailLatestDevis(cl) {
  return mailDocsFor(cl).find(function(d) { return d.type === 'devis' && d.statut !== 'annulé'; }) || null;
}

// RDVs liés au client (agenda), du plus ancien au plus récent.
function mailRdvsFor(cl) {
  return loadRdvs().filter(function(r) { return r.clientId === cl.id; })
    .sort(function(a, b) { return (String(a.date || '') + (a.heure || '')).localeCompare(String(b.date || '') + (b.heure || '')); });
}

function renderMailFiles() {
  var cl = _mailClient;
  var box = $('mail-files-list');
  var empty = $('mail-files-empty');
  var html = '';

  var docs = mailDocsFor(cl);
  if (docs.length) {
    html += '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin:0 0 8px">🧾 Devis / factures / ordres de réparation</div>';
    html += docs.map(function(d) {
      var typeBadge = d.type === 'devis' ? '<span class="badge b-devis">Devis</span>' : d.type === 'ordre' ? '<span class="badge b-ordre">OdR</span>' : '<span class="badge b-facture">Facture</span>';
      var statBadge = d.statut === 'payé' ? '<span class="badge b-paye">Payé ✓</span>'
        : d.statut === 'annulé' ? '<span class="badge b-annule">Annulé</span>'
        : d.statut === 'créé' ? '<span class="badge b-cree">📝 Créé</span>'
        : '<span style="color:var(--text-dim);font-size:11px">' + escHtml(d.statut || '') + '</span>';
      return '<div class="veh-doc" style="flex-wrap:wrap">'
        + typeBadge
        + '<span style="flex:1;min-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(d.num || '') + ' — ' + fmtDate(d.date) + '</span>'
        + '<span style="font-family:var(--fm);color:var(--blue);font-size:12px">' + fmt(d.ttc || 0) + '</span>'
        + statBadge
        + '<button type="button" class="btn-s btn-sm" onclick="previewDoc(' + d.id + ')">👁 Aperçu &amp; envoi</button>'
        + '</div>';
    }).join('');
  }

  if (cl.documents && cl.documents.length) {
    html += '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin:0 0 8px">📎 Documents du client</div>';
    html += cl.documents.map(function(d) {
      var isPdf = String(d.name || '').toLowerCase().endsWith('.pdf');
      return '<label class="veh-doc" style="cursor:pointer">'
        + '<input type="checkbox" class="mail-file-cb" data-url="' + escHtml(d.url) + '" data-name="' + escHtml(d.name || 'document') + '" style="margin:0"/>'
        + '<span>' + (isPdf ? '📄' : '🖼️') + '</span>'
        + '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(d.name || 'fichier') + '</span>'
        + '<span style="color:var(--text-muted);font-size:11px">' + escHtml(CLIENT_DOC_TYPES[d.type] || 'Autre') + '</span>'
        + '</label>';
    }).join('');
  }

  mailVehs().forEach(function(v, vi) {
    var hasMedia = (v.photos && v.photos.length) || (v.videos && v.videos.length);
    if (!hasMedia) return;
    var label = vehLabelShort(v) || ('Véhicule ' + (vi + 1));
    html += '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin:16px 0 8px">🚗 ' + escHtml(label) + '</div>';
    if (v.photos && v.photos.length) {
      html += '<div class="veh-media" style="margin-bottom:8px">' + v.photos.map(function(p) {
        return '<label style="position:relative;display:inline-block;width:78px;height:58px;border-radius:6px;overflow:hidden;border:1px solid var(--border);cursor:pointer;background:var(--bg3) center/cover no-repeat;background-image:url(\'' + escHtml(p.url) + '\')" title="' + escHtml(p.name || '') + '">'
          + '<input type="checkbox" class="mail-file-cb" data-url="' + escHtml(p.url) + '" data-name="' + escHtml(p.name || 'photo.jpg') + '" style="position:absolute;top:4px;left:4px;width:16px;height:16px;margin:0"/>'
          + '</label>';
      }).join('') + '</div>';
    }
    if (v.videos && v.videos.length) {
      html += v.videos.map(function(vd) {
        return '<label class="veh-doc" style="cursor:pointer">'
          + '<input type="checkbox" class="mail-file-cb" data-url="' + escHtml(vd.url) + '" data-name="' + escHtml(vd.name || 'video.mp4') + '" style="margin:0"/>'
          + '<span>🎥</span>'
          + '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(vd.name || 'vidéo') + '</span>'
          + '</label>';
      }).join('');
    }
  });

  var rdvs = mailRdvsFor(cl);
  if (rdvs.length) {
    var now = new Date();
    html += '<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:var(--text-dim);margin:16px 0 8px">📅 Rendez-vous liés</div>';
    html += rdvs.map(function(r) {
      var futur = new Date(r.date + 'T' + (r.heure || '23:59')) >= now;
      return '<div class="veh-doc" style="flex-wrap:wrap">'
        + '<span>' + (futur ? '🟢' : '⚪') + '</span>'
        + '<span style="flex:1;min-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(r.title || 'Rendez-vous') + ' — ' + fmtDate(r.date) + (r.heure ? ' à ' + escHtml(r.heure) : '') + (r.lieu ? ' · ' + escHtml(r.lieu) : '') + '</span>'
        + '<button type="button" class="btn-s btn-sm" onclick="insertMailRdvLine(\'' + r.id + '\')">✏️ Insérer</button>'
        + '</div>';
    }).join('');
  }

  box.innerHTML = html;
  empty.style.display = html ? 'none' : 'block';
}

// Ajoute la ligne d'un rendez-vous dans le message en cours de rédaction
// (ex. pour un rappel de RDV manuel, avec la vraie date/heure/lieu).
function insertMailRdvLine(rdvId) {
  var rdv = loadRdvs().find(function(r) { return String(r.id) === String(rdvId); });
  if (!rdv) return;
  var line = '📅 Rendez-vous : ' + (rdv.title || 'Rendez-vous') + ' le ' + fmtDate(rdv.date) + (rdv.heure ? ' à ' + rdv.heure : '') + (rdv.lieu ? ' — ' + rdv.lieu : '');
  var ta = $('mail-message');
  ta.value = ta.value ? (ta.value.replace(/\s+$/, '') + '\n\n' + line + '\n') : (line + '\n');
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
  var cl = _mailClient;
  if (!cl) return;
  var toEmail = $('mail-to-email').value.trim();
  if (!toEmail || !toEmail.includes('@')) { showMailStatus('error', 'Email invalide.'); return; }
  var subject = $('mail-subject').value.trim();
  if (!subject) { showMailStatus('error', 'L\'objet du mail est obligatoire.'); return; }
  var message = $('mail-message').value.trim();
  if (!message) { showMailStatus('error', 'Le message ne peut pas être vide.'); return; }

  var checked = Array.prototype.slice.call(document.querySelectorAll('#mail-files-list .mail-file-cb:checked'));
  var MAX_FILES = 8;
  if (checked.length > MAX_FILES) {
    showMailStatus('error', 'Maximum ' + MAX_FILES + ' fichiers par envoi. Décoche-en ' + (checked.length - MAX_FILES) + '.');
    return;
  }

  var btn = $('mail-send-btn');
  btn.disabled = true;
  btn.textContent = checked.length ? 'Préparation des fichiers…' : 'Envoi en cours…';

  try {
    var attachments = [];
    var MAX_ATTACH_B64 = 4 * 1024 * 1024;
    for (var i = 0; i < checked.length; i++) {
      var cb = checked[i];
      btn.textContent = 'Préparation ' + (i + 1) + '/' + checked.length + '…';
      var content = await urlToBase64(cb.dataset.url);
      if (content.length > MAX_ATTACH_B64) {
        throw new Error('Le fichier « ' + cb.dataset.name + ' » est trop volumineux pour être joint par email (~3 Mo max).');
      }
      attachments.push({ filename: safeAttachName(cb.dataset.name), content: content });
    }
    var MAX_TOTAL_B64 = 5 * 1024 * 1024;
    var total = attachments.reduce(function(s, a) { return s + a.content.length; }, 0);
    if (total > MAX_TOTAL_B64) {
      throw new Error('Les fichiers sélectionnés dépassent la taille maximale autorisée pour un envoi (~5 Mo au total). Décoche-en quelques-uns.');
    }

    btn.textContent = 'Envoi en cours…';
    var tpl = loadTemplate();
    var html = buildMailHtml(cl, tpl, message);
    await envoyerEmail(toEmail, subject, html, NOTIF_EMAIL, attachments);

    var clients = loadClients();
    var idx = clients.findIndex(function(c) { return c.id === cl.id; });
    if (idx >= 0) {
      clients[idx].lastEmailAt = new Date().toISOString();
      clients[idx].lastEmailTo = toEmail;
      saveClients(clients);
      _mailClient = clients[idx];
    }

    showMailStatus('success', 'Email envoyé à ' + toEmail + ' ✓');
    btn.textContent = '✓ Envoyé !';
    showNotifBanner('📧', 'Email envoyé !', cl.nom + ' → ' + toEmail);
    setTimeout(function() { btn.disabled = false; btn.textContent = '📧 Envoyer'; }, 2000);
  } catch (e) {
    console.error('Envoi mail client:', e);
    var msg = (e && (e.text || e.message)) || 'Réessayez.';
    if (/load failed|failed to fetch|networkerror/i.test(msg)) {
      msg = 'Connexion au serveur interrompue pendant l\'envoi (souvent : fichiers trop volumineux, ou coupure réseau). Réessayez avec moins de pièces jointes si ça persiste.';
    }
    showMailStatus('error', 'Erreur : ' + msg);
    btn.disabled = false;
    btn.textContent = '📧 Envoyer';
  }
}

function showMailStatus(type, msg) {
  var el = $('mail-send-status');
  el.style.display = 'block';
  el.style.background = type === 'success' ? 'rgba(34,197,94,.1)' : 'rgba(239,68,68,.1)';
  el.style.color = type === 'success' ? 'var(--green)' : 'var(--red)';
  el.style.border = '1px solid ' + (type === 'success' ? 'rgba(34,197,94,.2)' : 'rgba(239,68,68,.2)');
  el.textContent = msg;
}

// ══════════════════════════════════════════════════════════════
//  AUTO-SAVE DU FORMULAIRE
// ══════════════════════════════════════════════════════════════
var AUTOSAVE_KEY  = 'ar_form_draft';
var _autoSaveTimer = null;
var _lastSavedHash = '';

function getFormHash() {
  // Hash simple pour détecter les changements
  var obj = buildObj();
  return JSON.stringify(obj.lines) + obj.cn + obj.type + obj.notes + (obj.gains||'');
}

function triggerAutoSave() {
  clearTimeout(_autoSaveTimer);
  setAutoSaveStatus('saving');
  _autoSaveTimer = setTimeout(function() {
    var hash = getFormHash();
    if (hash === _lastSavedHash) { setAutoSaveStatus('saved'); return; }
    try {
      var draft = buildObj();
      draft._isDraft = true;
      draft._savedAt = Date.now();
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(draft));
      _lastSavedHash = hash;
      setAutoSaveStatus('saved');
    } catch(e) {
      console.warn('Auto-save error:', e);
    }
  }, 800);
}

function setAutoSaveStatus(status) {
  var bar = $('autosave-bar');
  var lbl = $('autosave-label');
  if (!bar || !lbl) return;
  bar.className = 'autosave-bar ' + status;
  if (status === 'saving') lbl.textContent = 'Sauvegarde…';
  else if (status === 'saved') lbl.textContent = 'Brouillon sauvegardé';
  else if (status === 'restored') lbl.textContent = 'Brouillon restauré ↺';
  else lbl.textContent = 'Prêt';
}

function checkAndRestoreDraft() {
  var raw = localStorage.getItem(AUTOSAVE_KEY);
  if (!raw) return;
  try {
    var draft = JSON.parse(raw);
    if (!draft._isDraft || !draft.lines || !draft.lines.length) return;
    var age = Date.now() - (draft._savedAt || 0);
    if (age > 24 * 3600000) { // Ignorer les drafts > 24h
      localStorage.removeItem(AUTOSAVE_KEY);
      return;
    }
    var mins = Math.round(age / 60000);
    var ageLabel = mins < 1 ? 'il y a moins d\'1 min' : 'il y a ' + mins + ' min';
    if (confirm('Un brouillon non enregistré a été trouvé (' + ageLabel + '). Voulez-vous le restaurer ?')) {
      loadDocData(draft);
      setAutoSaveStatus('restored');
      showNotifBanner('↺', 'Brouillon restauré', draft.cn || 'Document sans client');
    } else {
      localStorage.removeItem(AUTOSAVE_KEY);
    }
  } catch(e) {}
}

function clearDraft() {
  localStorage.removeItem(AUTOSAVE_KEY);
  _lastSavedHash = '';
  setAutoSaveStatus('');
}

// ══════════════════════════════════════════════════════════════
//  FILTRES AVANCÉS LISTE
// ══════════════════════════════════════════════════════════════
var _currentListeFilter = '';
var _currentStatutFilter = '';

function setListeFilter(type, btn) {
  setListeVue('docs');
  _currentListeFilter = type;
  _currentStatutFilter = '';
  // Reset tous les chips statut
  ['cree','envoye','accepte','paye','impaye'].forEach(function(s) {
    var chip = $('fchip-'+s);
    if (chip) chip.className = 'filter-chip';
  });
  // Activer le bon chip type
  ['all','devis','facture'].forEach(function(t) {
    var chip = $('fchip-'+t);
    if (chip) chip.className = 'filter-chip' + (t === (type||'all') ? ' active' : '');
  });
  if ($('flt')) $('flt').value = type;
  if ($('flt-statut')) $('flt-statut').value = '';
  renderListe();
}

function setStatutFilter(statut, btn) {
  setListeVue('docs');
  var isActive = _currentStatutFilter === statut;
  _currentStatutFilter = isActive ? '' : statut;
  _currentListeFilter = '';
  // Reset chips type
  ['all','devis','facture'].forEach(function(t) {
    var chip = $('fchip-'+t);
    if (chip) chip.className = 'filter-chip' + (t === 'all' ? ' active' : '');
  });
  // Activer/désactiver chip statut
  var colorMap = { 'créé':'', 'envoyé':'', 'accepté':'active', 'payé':'active-green', 'impayé':'active-red active-orange' };
  ['cree','envoye','accepte','paye','impaye'].forEach(function(s) {
    var chipStatut = { 'cree':'créé', 'envoye':'envoyé', 'accepte':'accepté', 'paye':'payé', 'impaye':'impayé' }[s];
    var chip = $('fchip-'+s);
    if (!chip) return;
    if (chipStatut === _currentStatutFilter) {
      chip.className = 'filter-chip ' + (colorMap[chipStatut] || 'active');
    } else {
      chip.className = 'filter-chip';
    }
  });
  if ($('flt')) $('flt').value = '';
  if ($('flt-statut')) $('flt-statut').value = _currentStatutFilter;
  renderListe();
}

function updateListeFilterCounts() {
  var all = loadDocs();
  var cnt = function(fn) { return all.filter(fn).length; };
  [
    ['fcount-all',    function(){ return true; }],
    ['fcount-devis',  function(d){ return d.type==='devis'; }],
    ['fcount-facture',function(d){ return d.type==='facture'; }],
    ['fcount-ordre',  function(d){ return d.type==='ordre'; }],
  ].forEach(function(pair) {
    var el = $(pair[0]);
    if (el) el.textContent = cnt(pair[1]);
  });
}

// ══════════════════════════════════════════════════════════════
//  SYNC RDVS EN TEMPS RÉEL (Firebase onSnapshot)
// ══════════════════════════════════════════════════════════════
function startRdvsRealtimeSync() {
  if (!db || !syncOk) return;
  db.collection('rdvs').onSnapshot(function(snapshot) {
    var rdvs = [];
    snapshot.forEach(function(doc) {
      var data = doc.data();
      // Ignorer l'ancien document monolithique 'all'
      if (doc.id === 'all') return;
      if (data && data.id) rdvs.push(data);
    });
    localStorage.setItem(RDV_KEY, JSON.stringify(rdvs));
    // Rafraîchir l'agenda si ouvert
    if ($('t-agenda') && $('t-agenda').classList.contains('on')) {
      renderCalendar();
      renderSideEvents(calSelected);
    }
    refreshVuesLecture();
    // Reprogrammer les rappels
    cancelAllRdvTimers();
    rdvs.forEach(function(r){ scheduleRdvNotif(r); });
    runRappelCheck();
  }, function(err) {
    console.warn('RDV realtime sync error:', err);
  });
}

// ══════════════════════════════════════════════════════════════
//  RACCOURCIS CLAVIER
// ══════════════════════════════════════════════════════════════
var _gKeyPressed = false;
var _gKeyTimer = null;

function initKeyboardShortcuts() {
  document.addEventListener('keydown', function(e) {
    // Ignorer si dans un input/textarea/select
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    // Ignorer si modal ouverte (sauf Echap)
    var modalOpen = document.querySelector('.rdv-modal.open, .olsx-modal.open, .wa-modal.open');

    var key = e.key;
    var ctrl = e.ctrlKey || e.metaKey;

    // Fermer modaux avec Echap
    if (key === 'Escape') {
      document.querySelectorAll('.rdv-modal.open, .olsx-modal.open, .shortcuts-modal.open, .client-history-modal.open').forEach(function(m) {
        m.classList.remove('open');
      });
      return;
    }

    if (modalOpen) return;

    // Ctrl+S — Sauvegarder
    if (ctrl && key === 's') {
      e.preventDefault();
      if ($('t-form') && $('t-form').classList.contains('on')) {
        saveDoc();
        showNotifBanner('💾', 'Sauvegardé', 'Document enregistré');
      }
      return;
    }
    // Ctrl+P — Aperçu/Imprimer
    if (ctrl && key === 'p') {
      e.preventDefault();
      if ($('t-form') && $('t-form').classList.contains('on')) printDoc();
      return;
    }
    // Ctrl+E — Envoyer par email
    if (ctrl && (key === 'e' || key === 'E')) {
      e.preventDefault();
      if ($('t-form') && $('t-form').classList.contains('on')) {
        openPreview();
        setTimeout(sendDocByEmail, 300);
      }
      return;
    }
    // Ctrl+K — Recherche globale
    if (ctrl && key === 'k') {
      e.preventDefault();
      openQuickSearch();
      return;
    }
    // Ctrl++ — Ajouter une ligne prestation
    if (ctrl && (key === '+' || key === '=')) {
      e.preventDefault();
      if ($('t-form') && $('t-form').classList.contains('on')) addLine();
      return;
    }
    // ? — Raccourcis
    if (key === '?') {
      $('shortcuts-modal').classList.add('open');
      return;
    }
    // N — Nouveau devis
    if (key === 'n' || key === 'N') {
      newDoc();
      return;
    }
    // Navigation G+lettre (type Gmail)
    if (key === 'g' || key === 'G') {
      _gKeyPressed = true;
      clearTimeout(_gKeyTimer);
      _gKeyTimer = setTimeout(function(){ _gKeyPressed = false; }, 1500);
      return;
    }
    if (_gKeyPressed) {
      _gKeyPressed = false;
      clearTimeout(_gKeyTimer);
      var navMap = {
        'd': 'dash', 'D': 'dash',
        'l': 'liste', 'L': 'liste',
        'c': 'carnet', 'C': 'carnet',
        'a': 'agenda', 'A': 'agenda',
        's': 'stats', 'S': 'stats',
      };
      if (navMap[key]) { showTab(navMap[key]); return; }
    }
  });
}

// ══════════════════════════════════════════════════════════════
//  DÉCLARATION FISCALE
// ══════════════════════════════════════════════════════════════
function setDeclaration(declared) {
  var hdField = $('f-declare');
  if (hdField) hdField.value = declared ? 'true' : 'false';
  var btnOui = $('decl-oui');
  var btnNon = $('decl-non');
  if (btnOui) btnOui.className = 'decl-btn' + (declared ? ' active-decl' : '');
  if (btnNon) btnNon.className = 'decl-btn' + (!declared ? ' active-non' : '');
  onFormChange();
}

function getDeclaration() {
  var hdField = $('f-declare');
  return !hdField || hdField.value !== 'false';
}

function resetDeclaration() {
  setDeclaration(true);
}

// ══════════════════════════════════════════════════════════════
//  START — Netlify Identity gère l'auth
// ============================================================
// L'initialisation est gérée par netlifyIdentity.on('init') ci-dessus

// ══════════════════════════════════════════════════════════════
//  DEMANDES WEB — formulaire de contact, simulateur
//  Lecture directe de Firestore (pas de cache localStorage) : ces documents
//  sont écrits par le site public, jamais par ce back-office.
// ══════════════════════════════════════════════════════════════
var _demandes = [];
var _demFilter = 'nouveau';
// Référence ("collection:id") de la demande dont le devis est actuellement
// ouvert dans le formulaire — permet de relier le devis enregistré à la
// demande d'origine (voir lierDevisALaDemande).
var _demandeActuelle = null;
var _complementActuel = null; // "leads:<id>" du dossier dont le devis ouvert est le devis complémentaire

function setDemFilter(f, btn) {
  _demFilter = f;
  document.querySelectorAll('#t-demandes .filter-chip').forEach(function(b){ b.classList.remove('active'); });
  if (btn) btn.classList.add('active');
  paintDemandes();
}

// Normalise les documents de la collection `leads` (contact, simulateur et
// déblocage calculateur)
// vers une forme commune consommée par paintDemandes().
function normaliserDemande(id, d, collection) {
  var veh = d.vehicle || {};
  var prestations = Array.isArray(d.prestations) ? d.prestations
    : Array.isArray(d.options) ? d.options.map(function(o){ return o && o.name ? o.name : String(o); })
    : [];
  var quand = null;
  if (d.createdAt && typeof d.createdAt.toDate === 'function') quand = d.createdAt.toDate();
  else if (d.createdAt) quand = new Date(d.createdAt);
  return {
    id: id,
    collection: collection,
    source: d.source || 'contact',
    nom: d.name || '',
    tel: d.phone || '',
    email: d.email || '',
    ville: d.city || '',
    message: d.message || '',
    marque: veh.brand || '',
    modele: veh.model || '',
    annee: veh.year || '',
    moteur: veh.engine || '',
    km: veh.km || '',
    immat: veh.plate || '',
    prestations: prestations,
    total: typeof d.total === 'number' ? d.total : null,
    statut: d.status || 'nouveau',
    quand: quand,
    devisDraft: (d.devisDraft && Array.isArray(d.devisDraft.lignes)) ? d.devisDraft : null,
    devisId: d.devisId || null,
    ecu: d.ecu || null,
    dossier: d.dossier || '',
    clientNotified: d.clientNotified,
    reparation: d.reparation || null,
    etapes: Array.isArray(d.etapes) ? d.etapes : [],
    pro: d.pro || null,
    compteId: d.compteId || ''
  };
}

function renderDemandes() {
  var el = $('demandes-body');
  if (!el) return;
  if (!db) {
    el.innerHTML = '<div style="color:var(--text-muted);font-size:13px;text-align:center;padding:20px">Firebase non connecté</div>';
    return;
  }
  el.innerHTML = '<div style="color:var(--text-muted);font-size:13px;text-align:center;padding:20px">Chargement…</div>';

  chargerAvis();
  db.collection('leads').orderBy('createdAt', 'desc').limit(200).get()
    .then(function(snap) {
      var out = [];
      snap.forEach(function(doc){ out.push(normaliserDemande(doc.id, doc.data(), 'leads')); });
      _demandes = out.sort(function(a, b) {
        return (b.quand ? b.quand.getTime() : 0) - (a.quand ? a.quand.getTime() : 0);
      });
      _demandesEtat = 'ok';
      paintDemandes();
    })
    .catch(function(e) {
      _demandesEtat = 'erreur';
      refreshVuesLecture();
      el.innerHTML = '<div style="color:#ef4444;font-size:13px;padding:16px">Erreur : ' + escHtml(e.message) + '</div>';
    });
}

function paintDemandes() {
  var el = $('demandes-body');
  if (!el) return;

  paintReparations();
  paintBoutique();
  // Les demandes de réparation de boîtier (et les ouvertures de compte pro
  // de la même section) ont leur propre onglet « Réparations ».
  var web = _demandes.filter(function(d){ return !estReparation(d); });
  var nouveaux = web.filter(function(d){ return d.statut === 'nouveau'; }).length;
  var traites  = web.length - nouveaux;
  if ($('dcount-nouveau')) $('dcount-nouveau').textContent = nouveaux;
  if ($('dcount-traite'))  $('dcount-traite').textContent  = traites;
  if ($('dcount-'))        $('dcount-').textContent        = web.length;

  var badge = $('dem-badge');
  if (badge) { badge.textContent = nouveaux; badge.hidden = nouveaux === 0; }
  refreshVuesLecture();

  var liste = _demFilter === ''
    ? web
    : web.filter(function(d){
        return _demFilter === 'nouveau' ? d.statut === 'nouveau' : d.statut !== 'nouveau';
      });

  if (!liste.length) {
    el.innerHTML = '<div style="color:var(--text-muted);font-size:13px;text-align:center;padding:30px">'
      + (_demFilter === 'nouveau' ? 'Aucune demande en attente. 👌' : 'Aucune demande.') + '</div>';
    return;
  }
  el.innerHTML = liste.map(carteDemande).join('');
  // Ouverture depuis l'écran Aujourd'hui : amener la demande à l'écran
  if (_demandeFocus && ongletCourant() === 'demandes') {
    var carte = el.querySelector('[data-ref="' + _demandeFocus.replace(/"/g, '') + '"]');
    _demandeFocus = null;
    if (carte) {
      carte.classList.add('dem-focus');
      try { carte.scrollIntoView({ block: 'center' }); } catch(e) {}
      setTimeout(function(){ carte.classList.remove('dem-focus'); }, 2400);
    }
  }
}

var SOURCE_LABEL = {
  contact:    { txt: '📝 Formulaire', col: 'var(--blue)' },
  simulateur: { txt: '📊 Simulateur', col: 'var(--orange)' },
  deblocage:  { txt: '🔓 Déblocage calculateur', col: 'var(--green)' },
  reparation: { txt: '🛠️ Réparation boîtier', col: 'var(--green)' },
  'compte-pro': { txt: '🏢 Nouveau compte pro', col: 'var(--orange)' },
  boutique:   { txt: '🛒 Commande boutique', col: 'var(--blue)' }
};

// Étapes d'une réparation de boîtier, vues par le client dans son espace
// (/reparation/compte) —
// mêmes clés que ETAPES dans netlify/function/reparation/reparation.js.
var REP_ETAPES = [
  ['enregistree', 'Demande enregistrée'], ['recue', 'Pièce reçue'], ['diagnostic', 'Diagnostic en cours'],
  ['attente_accord', 'Devis en attente d\'accord'], ['reparation', 'Réparation en cours'],
  ['non_reparee', 'Retour sans réparation'], ['prete', 'Réparée, attente règlement'], ['expediee', 'Expédiée'], ['annulee', 'Dossier clos']
];

// Étapes d'une commande de la boutique (/boutique), selon l'option — mêmes clés
// que ETAPES dans netlify/function/_lib/boutique.js.
var REP_ETAPES_BTQ = {
  vierge: [['attente_paiement', 'Paiement non finalisé'], ['payee', 'Payée, à vérifier'], ['preparation', 'En préparation'], ['expediee', 'Expédiée'], ['annulee', 'Annulée']],
  clonage: [['attente_paiement', 'Paiement non finalisé'], ['payee', 'Payée, attente de l\'original'], ['recue', 'Original reçu'], ['clonage', 'Clonage en cours'],
    ['prete', 'Clone prêt, clonage à régler'], ['expediee', 'Expédiée'], ['annulee', 'Annulée']]
};
function estBoutique(d) { return d.source === 'boutique'; }
function btqInfo(d) { return (d.reparation && d.reparation.boutique) || {}; }
function repEtapesDe(d) {
  if (!estBoutique(d)) return REP_ETAPES;
  return REP_ETAPES_BTQ[btqInfo(d).option === 'clonage' ? 'clonage' : 'vierge'];
}

// `demander` (liste déroulante, souvent une correction) : on demande avant de prévenir
// le client ; le bouton « → étape suivante » le prévient directement.
function majEtapeReparation(ref, etape, demander) {
  var d = trouverDemande(ref);
  if (!d || !db || !d.reparation) return;
  var prevenir = estBoutique(d) || !demander || REP_SANS_MAIL.indexOf(etape) >= 0
    || confirm('Envoyer au client l\'e-mail de suivi « ' + repLibelle(etape, d) + ' » ?');
  var maj = { 'reparation.etape': etape, etapes: firebase.firestore.FieldValue.arrayUnion({ etape: etape, at: new Date().toISOString() }) };
  if (etape !== 'enregistree' && d.statut === 'nouveau') maj.status = 'traite';
  if (etape === 'expediee' && !(estBoutique(d) && btqInfo(d).livraison === 'retrait')) {
    var num = prompt('N° de suivi du colis ' + (estBoutique(d) ? '' : 'retour ') + '(facultatif) :', d.reparation.suiviColis || '');
    if (num !== null) maj['reparation.suiviColis'] = num.trim().slice(0, 60);
  }
  db.collection(d.collection).doc(d.id).update(maj)
    .then(function(){
      d.reparation.etape = etape;
      (d.etapes = d.etapes || []).push({ etape: etape, at: new Date().toISOString() });
      if (maj.status) d.statut = maj.status;
      if (maj['reparation.suiviColis'] !== undefined) d.reparation.suiviColis = maj['reparation.suiviColis'];
      paintDemandes();
      // Commande de la boutique : e-mail automatique de l'étape (_lib/mails-boutique.js, une fois par étape) ;
      // réparation : e-mail de suivi (_lib/suivi.js), demandé d'abord depuis la liste déroulante.
      if (estBoutique(d)) btqNotifier(ref, false);
      else if (prevenir && REP_SANS_MAIL.indexOf(etape) < 0) notifierClientEtape(ref, etape);
    })
    .catch(function(e){ alert('Impossible de mettre à jour : ' + e.message); });
}

// E-mail de suivi au client (fonction `livraison`, action `notifier` → _lib/suivi.js).
// Sans effet si l'e-mail de cette étape est déjà parti pour ce passage.
var REP_SANS_MAIL = ['enregistree', 'attente_paiement', 'payee'];
function notifierClientEtape(ref, etape) {
  var d = trouverDemande(ref);
  livraisonApi({ action: 'notifier', ref: ref, etape: etape })
    .then(function(j) {
      if (j.envoye) showNotifBanner('✉️', 'Client prévenu par e-mail', (d && d.dossier ? d.dossier + ' · ' : '') + repLibelle(etape, d));
      else if (j.raison && j.raison !== 'déjà envoyé' && j.raison !== 'pas d\'e-mail pour cette étape') showNotifBanner('⚠️', 'E-mail de suivi non envoyé', j.raison);
    })
    .catch(function(e) { showNotifBanner('⚠️', 'E-mail de suivi non envoyé', e.message || String(e)); });
}

function carteDemande(d) {
  var src = SOURCE_LABEL[d.source] || SOURCE_LABEL.contact;
  var veh = [d.marque, d.modele, d.annee ? '(' + d.annee + ')' : ''].filter(Boolean).join(' ');
  var quand = d.quand ? d.quand.toLocaleString('fr-FR') : '—';
  var ref = escHtml(d.collection) + ':' + escHtml(d.id);

  var lignes = '';
  var ajouter = function(label, valeur) {
    if (!valeur) return;
    lignes += '<div style="display:flex;gap:8px;font-size:12.5px;margin-top:3px">'
      + '<span style="color:var(--text-muted);min-width:88px">' + label + '</span>'
      + '<span>' + escHtml(valeur) + '</span></div>';
  };
  if (d.ecu) {
    ajouter('Dossier', d.dossier);
    ajouter('Calculateur', [d.ecu.ref, d.ecu.numero].filter(Boolean).join(' · '));
    ajouter('Formule', d.ecu.mode === 'atelier' ? 'Dépôt à l\'atelier' : 'Envoi postal');
    if (d.clientNotified === false) ajouter('Mail client', '⚠️ non envoyé — instructions à transmettre');
  }
  var r = d.reparation;
  if (r) {
    ajouter('Dossier', d.dossier);
    ajouter('Boîtier', r.boitierNom + (r.ref ? ' · réf. ' + r.ref : ''));
    ajouter('Profil', r.profil === 'pro' ? 'Pro — ' + r.societe + ' · SIRET ' + r.siret + (r.tva ? ' · TVA ' + r.tva : '') : 'Particulier');
    ajouter('Formule', r.envoi === 'atelier' ? 'Dépôt à l\'atelier' : 'Envoi postal');
    if (r.contact) ajouter('Adresse', r.contact.adresse + ', ' + r.contact.cp + ' ' + r.contact.ville + (r.contact.pays && r.contact.pays !== 'France' ? ', ' + r.contact.pays : ''));
    if (r.retour) ajouter('Retour à', r.retour.nom + ', ' + r.retour.adresse + ', ' + r.retour.cp + ' ' + r.retour.ville);
    ajouter('VIN', r.vin);
    ajouter('Permanente', r.permanente);
    ajouter('Codes défaut', r.codes);
    ajouter('Suivi colis', r.suiviColis);
    if (d.clientNotified === false) ajouter('Mail client', '⚠️ non envoyé — fiche et adresse à transmettre');
  }
  if (d.pro) {
    ajouter('Société', d.pro.societe + ' · SIRET ' + d.pro.siret + (d.pro.tva ? ' · TVA ' + d.pro.tva : ''));
    ajouter('Activité', d.pro.activite);
    ajouter('Volume', d.pro.volume);
  }
  ajouter('Véhicule', veh);
  ajouter('Motorisation', d.moteur);
  ajouter('Kilométrage', d.km);
  ajouter('Immat.', d.immat);
  ajouter('Zone', d.ville);
  ajouter('Prestations', d.prestations.join(', '));
  if (d.total !== null) ajouter('Total estimé', fmt(d.total));
  ajouter('Message', d.message);

  var contacts = '';
  if (d.tel) contacts += '<a href="tel:' + escHtml(d.tel) + '" class="btn-s btn-sm">📞 ' + escHtml(d.tel) + '</a>';
  if (d.email) contacts += '<a href="mailto:' + escHtml(d.email) + '" class="btn-s btn-sm">✉️ ' + escHtml(d.email) + '</a>';

  // Devis brouillon calculé automatiquement depuis le catalogue (lead-capture.js) :
  // affiché ici pour validation avant tout envoi.
  var devisPreview = '';
  if (d.devisDraft && d.devisDraft.lignes.length) {
    var lignesHtml = d.devisDraft.lignes.map(function(l) {
      return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;padding:2px 0">'
        + '<span>' + escHtml(l.label) + '</span>'
        + '<span style="white-space:nowrap;color:' + (l.pu > 0 ? 'var(--text)' : 'var(--orange)') + '">' + (l.pu > 0 ? fmt(l.pu) : 'à tarifer') + '</span>'
        + '</div>';
    }).join('');
    devisPreview = '<div style="background:var(--bg);border:1px dashed var(--border-blue);border-radius:8px;padding:10px 12px;margin-top:10px">'
      + '<div style="font-size:11px;font-weight:700;color:var(--blue);margin-bottom:4px">📄 Devis auto-généré'
        + (d.devisDraft.aTarifer ? ' — ' + d.devisDraft.aTarifer + ' ligne(s) à tarifer' : '') + '</div>'
      + lignesHtml
      + '<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-top:6px;border-top:1px solid var(--border);padding-top:6px"><span>Total estimé</span><span>' + fmt(d.devisDraft.total) + '</span></div>'
      + '</div>';
  }

  var creerLabel = d.devisDraft ? '✏️ Modifier le devis' : '→ Créer le devis';
  // Un brouillon avec des lignes « à tarifer » (prix 0) ne part pas en un clic.
  var confirmBtn = (d.devisDraft && d.email && !d.devisDraft.aTarifer)
    ? '<button class="btn-p btn-sm" onclick="confirmerEtEnvoyerDevis(\'' + ref + '\')" style="background:var(--green)">✅ Confirmer & envoyer</button>'
    : '';

  var actions = d.statut === 'nouveau'
    ? confirmBtn + '<button class="btn-s btn-sm" onclick="demandeVersDevis(\'' + ref + '\')">' + creerLabel + '</button>'
      + '<button class="btn-s btn-sm" onclick="marquerDemande(\'' + ref + '\',\'traite\')">✓ Marquer traitée</button>'
    : confirmBtn + '<button class="btn-s btn-sm" onclick="demandeVersDevis(\'' + ref + '\')">' + creerLabel + '</button>'
      + '<button class="btn-s btn-sm" onclick="marquerDemande(\'' + ref + '\',\'nouveau\')">↩ Rouvrir</button>';

  return '<div class="dem-card" data-ref="' + ref + '" style="background:var(--bg2);border:1px solid ' + (d.statut === 'nouveau' ? 'var(--border-blue)' : 'var(--border)') + ';border-radius:10px;padding:14px 16px;margin-bottom:10px">'
    + '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">'
      + '<div>'
        + '<span style="font-size:11px;font-weight:700;color:' + src.col + '">' + src.txt + '</span>'
        + (d.statut === 'nouveau' ? '' : '<span style="font-size:11px;color:var(--text-muted);margin-left:8px">traitée</span>')
        + '<div style="font-family:var(--fh);font-size:17px;font-weight:700;margin-top:2px">' + (escHtml(d.nom) || 'Sans nom') + '</div>'
      + '</div>'
      + '<div style="font-size:11px;color:var(--text-muted);white-space:nowrap">' + escHtml(quand) + '</div>'
    + '</div>'
    + '<div style="margin-top:8px">' + lignes + '</div>'
    + (d.reparation
      ? '<div style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:12.5px"><span style="color:var(--text-muted);min-width:88px">Étape suivi</span>'
        + '<select onchange="majEtapeReparation(\'' + ref + '\', this.value, true)" style="font-size:12.5px;padding:3px 6px">'
        + REP_ETAPES.map(function(e){ return '<option value="' + e[0] + '"' + ((d.reparation.etape || 'enregistree') === e[0] ? ' selected' : '') + '>' + escHtml(e[1]) + '</option>'; }).join('')
        + '</select></div>'
      : '')
    + devisPreview
    + '<div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap">' + contacts + actions + '</div>'
    + '</div>';
}

// ══════════════════════════════════════════════════════════════
//  RÉPARATIONS — dossiers « Confier un boîtier » (/reparation/demande)
//  Mêmes documents `leads` que les Demandes web (source 'reparation',
//  plus les ouvertures de compte pro 'compte-pro'), chargés par
//  renderDemandes() mais affichés ici, rangés par étape de l'atelier.
// ══════════════════════════════════════════════════════════════
var _repFilter = 'actifs';
var _repOuvert = null; // ref du dossier déplié

function estReparation(d) { return d.source === 'reparation' || d.source === 'compte-pro' || d.source === 'boutique'; }

// Groupes d'étapes → filtres de l'onglet
var REP_GROUPES = {
  recevoir: ['enregistree'],
  atelier:  ['recue', 'diagnostic', 'attente_accord', 'reparation'],
  expedier: ['prete', 'non_reparee'],
  termines: ['expediee', 'annulee']
};
// Étape suivante proposée en un clic (attente_accord reste au choix dans la liste)
var REP_SUIVANTE = { enregistree: 'recue', recue: 'diagnostic', diagnostic: 'reparation', attente_accord: 'reparation', reparation: 'prete', non_reparee: 'expediee', prete: 'expediee' };
var REP_SUIVANTE_BTQ = {
  vierge: { payee: 'preparation', preparation: 'expediee' },
  clonage: { payee: 'recue', recue: 'clonage', clonage: 'prete', prete: 'expediee' }
};
function repSuivante(d) {
  var e = repEtape(d);
  return estBoutique(d) ? REP_SUIVANTE_BTQ[btqInfo(d).option === 'clonage' ? 'clonage' : 'vierge'][e] : REP_SUIVANTE[e];
}
// Groupe de filtre d'un dossier (une commande payée « vierge » se prépare à l'atelier,
// une commande « clonage » payée attend le calculateur d'origine du client).
function repGroupe(d) {
  var e = repEtape(d);
  if (estBoutique(d)) {
    if (e === 'attente_paiement') return 'abandon';
    if (e === 'payee') return btqInfo(d).option === 'clonage' ? 'recevoir' : 'atelier';
    if (e === 'preparation' || e === 'prete') return 'expedier';
    if (e === 'recue' || e === 'clonage') return 'atelier';
    return 'termines';
  }
  for (var g in REP_GROUPES) if (REP_GROUPES[g].indexOf(e) >= 0) return g;
  return 'atelier';
}

function repEtape(d) { return (d.reparation && d.reparation.etape) || (estBoutique(d) ? 'attente_paiement' : 'enregistree'); }
function repLibelle(k, d) { var e = (d ? repEtapesDe(d) : REP_ETAPES).filter(function(x){ return x[0] === k; })[0]; return e ? e[1] : k; }
function repLibelleSuivante(d, k) {
  if (estBoutique(d)) {
    if (k === 'expediee') return btqInfo(d).livraison === 'retrait' ? 'Remise au client' : 'Expédiée';
    if (k === 'recue') return 'Original reçu';
    return repLibelle(k, d);
  }
  if (k === 'recue') return d.reparation.envoi === 'atelier' ? 'Pièce déposée' : 'Colis reçu';
  if (k === 'expediee') return d.reparation.envoi === 'atelier' ? 'Rendue au client' : 'Expédiée';
  return repLibelle(k);
}

function repDansFiltre(d, f) {
  if (d.source !== 'reparation' && !estBoutique(d)) return false;
  if (f === 'tous') return true;
  // Paiement abandonné : visible seulement sous « Boutique » et « Tous ».
  if (f === 'boutique') return estBoutique(d);
  var g = repGroupe(d);
  if (g === 'abandon') return false;
  if (f === 'actifs') return g !== 'termines';
  return g === f;
}

function setRepFilter(f) {
  _repFilter = f;
  if (f === 'comptes' && !_comptes && !_comptesCharge) chargerComptes();
  paintReparations();
}

function paintReparations() {
  var el = $('rep-body');
  var tous = (_demandes || []).filter(function(d){ return estReparation(d) && !estBoutique(d); });
  ['actifs', 'recevoir', 'atelier', 'expedier', 'termines', 'tous', 'comptes', 'stats', 'mensuel'].forEach(function(f) {
    var c = $('rcount-' + f);
    if (c) c.textContent = f === 'comptes' ? (_comptes ? _comptes.length : '') : tous.filter(function(d){ return repDansFiltre(d, f); }).length;
    var b = $('rchip-' + f);
    if (b) b.classList.toggle('active', f === _repFilter);
  });
  if ($('rcount-avis')) $('rcount-avis').textContent = avisEnAttente() || '';
  if ($('rchip-avis')) $('rchip-avis').classList.toggle('active', _repFilter === 'avis');
  if (!el) return;
  if ($('rep-search-row')) $('rep-search-row').hidden = _repFilter === 'stats' || _repFilter === 'mensuel';
  if (_repFilter === 'stats') { paintRepStats(el); return; }
  if (_repFilter === 'mensuel') { paintRepMensuel(el); return; }
  if (_repFilter === 'avis') { el.innerHTML = listeAvis(); return; }
  if (_demandesEtat === 'attente' && !tous.length) { el.innerHTML = '<div class="rep-vide">Chargement…</div>'; return; }

  var q = ($('rep-search') && $('rep-search').value || '').trim().toLowerCase();
  if (_repFilter === 'comptes') { paintComptes(el, q); return; }
  var liste = tous.filter(function(d){ return repDansFiltre(d, _repFilter); });
  if (q) liste = liste.filter(function(d) {
    var r = d.reparation || {};
    return [d.dossier, d.nom, d.email, d.tel, r.boitierNom, r.ref, r.vin, d.marque, d.modele, r.societe, r.suiviColis, (r.boutique || {}).produitNom]
      .join(' ').toLowerCase().indexOf(q) >= 0;
  });
  if (!liste.length) {
    el.innerHTML = '<div class="rep-vide">' + (q ? 'Aucun dossier ne correspond à « ' + escHtml(q) + ' ».'
      : _repFilter === 'comptes' ? 'Aucun compte pro ouvert.' : 'Aucun dossier ici. 👌') + '</div>';
    return;
  }
  el.innerHTML = liste.map(ligneReparation).join('');
  if (_demandeFocus && ongletCourant() === 'reparations') {
    var l = el.querySelector('[data-ref="' + _demandeFocus.replace(/"/g, '') + '"]');
    _demandeFocus = null;
    if (l) { l.classList.add('dem-focus'); try { l.scrollIntoView({ block: 'center' }); } catch(e) {} setTimeout(function(){ l.classList.remove('dem-focus'); }, 2400); }
  }
}

function repInfo(label, valeur) {
  if (!valeur) return '';
  return '<div class="rep-info"><span>' + label + '</span><div>' + escHtml(valeur).replace(/\n/g, '<br>') + '</div></div>';
}

function ligneReparation(d) {
  var r = d.reparation || {};
  var ref = escHtml(d.collection) + ':' + escHtml(d.id);
  var etape = repEtape(d);
  var annulee = etape === 'annulee';
  var ouvert = _repOuvert === d.collection + ':' + d.id;
  var veh = [d.marque, d.modele, d.annee ? '(' + d.annee + ')' : ''].filter(Boolean).join(' ');
  var btq = estBoutique(d) ? btqInfo(d) : null;
  var prix = btq && btq.prix
    ? fmt(btq.prix.maintenant) + ' TTC' + (btq.prix.plusTard ? ' + clonage ' + fmt(btq.prix.plusTard) : '') + (btq.paiementMode === '30j' ? ' · 🏢 30 j' : btq.prix.pro ? ' · tarif pro' : '')
    : r.tarif
    ? (r.tarif.aPartirDe ? 'dès ' : '') + (r.profil === 'pro' ? fmt(r.tarif.ht) + ' HT' : fmt(r.tarif.ttc) + ' TTC')
    : 'à tarifer';

  // Barre d'avancement (attente_accord n'apparaît que si le dossier y est passé)
  var refus = etape === 'non_reparee' || (r.complement && r.complement.statut === 'refuse');
  var etapes = repEtapesDe(d).filter(function(e){
    if (e[0] === 'annulee' || (e[0] === 'attente_accord' && etape !== 'attente_accord' && !(r.complement && r.complement.statut !== 'brouillon'))) return false;
    if (refus) return e[0] !== 'reparation' && e[0] !== 'prete';
    return e[0] !== 'non_reparee';
  });
  var pos = etapes.map(function(e){ return e[0]; }).indexOf(etape);
  var barre = '<div class="rep-barre' + (annulee ? ' is-annulee' : '') + '" title="' + escHtml(repLibelle(etape, d)) + '">'
    + etapes.map(function(e, i){ return '<span class="' + (i < pos ? 'ok' : i === pos ? 'cur' : '') + '"></span>'; }).join('') + '</div>';

  var suivante = repSuivante(d);
  var ac = r.acompte || null;
  var proposerAcompte = !btq && r.envoi === 'postal' && etape === 'enregistree' && !ac && !r.sansAcompte;
  // Garage de confiance (compte pro dispensé d'acompte) : l'étiquette d'envoi part tout de suite.
  var proposerEtiquette = !btq && r.envoi === 'postal' && etape === 'enregistree' && r.sansAcompte && !(r.colisAller && r.colisAller.parcelId);
  var btnSuivante = proposerAcompte
    ? '<button class="btn-p btn-sm" onclick="event.stopPropagation();demanderAcompte(\'' + ref + '\')">💶 Devis + acompte</button>'
    : proposerEtiquette
    ? '<button class="btn-p btn-sm" onclick="event.stopPropagation();etiquetteSendcloud(\'' + ref + '\',\'aller\')">📦 Étiquette d\'envoi client</button>'
    : suivante
    ? '<button class="btn-p btn-sm" onclick="event.stopPropagation();majEtapeReparation(\'' + ref + '\',\'' + suivante + '\')">→ ' + escHtml(repLibelleSuivante(d, suivante)) + '</button>'
    : '';
  var tagAcompte = !ac ? ''
    : ac.statut === 'paye' ? '<span class="rep-tag ok">💶 Acompte payé</span>'
    : ac.statut === 'abandonne' ? '<span class="rep-tag">💶 Acompte non payé, clos</span>'
    : '<span class="rep-tag wait">💶 Acompte ' + (ac.relanceLe ? 'relancé' : 'demandé') + '</span>';
  // Colis signalé par la relance automatique (statut Sendcloud inchangé depuis 5 jours).
  var immobile = ['colisAller', 'colis'].some(function(k) { var c = r[k]; return c && c.alerteLe && c.alerteLe === (c.statutLe || c.creeLe); });
  if (immobile && !annulee) tagAcompte += '<span class="rep-tag wait" title="Le statut Sendcloud n\'a pas bougé depuis 5 jours">📦 Colis immobile</span>';

  var detail = '';
  if (ouvert) {
    var ct = r.contact || {};
    detail = '<div class="rep-detail" onclick="event.stopPropagation()">'
      + '<div class="rep-cols"><div>'
        + (btq
          ? '<div class="rep-h">Commande</div>'
            + repInfo('Article', r.boitierNom) + repInfo('Réf. d\'origine du client', r.ref) + repInfo('Véhicule', veh) + repInfo('Moteur', d.moteur) + repInfo('VIN', r.vin)
            + (btq.paiementMode === '30j'
              ? repInfo('Règlement', btqReglement30j(btq))
              : repInfo('Payé', btq.paiement ? fmt(btq.paiement.montant) + ' TTC le ' + new Date(btq.payeLe).toLocaleDateString('fr-FR') + ' (Stripe ' + btq.paiement.ref + ')' : 'non, paiement non finalisé'))
            + repInfo('Tarif', btq.prix && btq.prix.pro ? 'pro −' + btq.prix.remise + ' % sur le HT (prix public ' + fmt(btq.prix.public) + ' TTC)' : '')
            + repInfo('Facture', btq.factureId ? ((loadDocs().filter(function(x){ return String(x.id) === String(btq.factureId); })[0] || {}).num || 'créée') : (btq.paiement || btq.paiementMode === '30j' ? '⚠️ non créée automatiquement : à faire à la main' : ''))
            + repInfo('Clonage', btq.option === 'clonage' ? fmt(btq.prix.plusTard) + ' TTC ' + (btq.paiementMode === '30j' ? 'à facturer au renvoi, échéance 30 jours (→ Devis clonage, puis facture)' : 'à facturer avant le renvoi (→ Devis clonage, puis facture)') : '')
          : '<div class="rep-h">Boîtier &amp; panne</div>'
            + repInfo('Boîtier', r.boitierNom) + repInfo('Référence', r.ref) + repInfo('Véhicule', veh) + repInfo('Moteur', d.moteur)
            + repInfo('VIN', r.vin) + repInfo('Panne permanente', r.permanente) + repInfo('Codes défaut', r.codes) + repInfo('Symptômes', r.symptomes))
      + '</div><div>'
        + '<div class="rep-h">Client &amp; logistique</div>'
        + repInfo('Client', d.nom) + repInfo('Profil', r.profil === 'pro' ? 'Pro — SIRET ' + r.siret + (r.tva ? ' · TVA ' + r.tva : '') : 'Particulier')
        + repInfo('Conditions pro', [r.sansAcompte && 'garage de confiance, sans acompte', r.factureMensuelle && 'facture groupée en fin de mois'].filter(Boolean).join(' · '))
        + (r.factureGroupee ? repInfo('Facture groupée', (r.factureGroupee.num || '') + ' (' + moisLibelle(r.factureGroupee.mois) + ')') : '')
        + repInfo('Adresse', ct.adresse ? ct.adresse + ', ' + ct.cp + ' ' + ct.ville + (ct.pays && ct.pays !== 'France' ? ', ' + ct.pays : '') : '')
 + repInfo(btq ? 'Livraison' : 'Formule', btq ? (btq.livraison === 'retrait' ? 'Retrait à l\'atelier' : 'Envoi suivi') : r.envoi === 'atelier' ? 'Dépôt à l\'atelier' : 'Envoi postal')
        + repInfo(btq ? 'Livrer à' : 'Retour à', r.retour ? r.retour.nom + ', ' + r.retour.adresse + ', ' + r.retour.cp + ' ' + r.retour.ville : '')
        + repInfo('Suivi colis', r.suiviColis ? r.suiviColis + (r.colis && r.colis.transporteur ? ' (' + r.colis.transporteur + ')' : '') : '')
        + (r.colis ? repInfo('État du colis', (r.colis.statut || '') + (r.colis.statutLe ? ' · ' + new Date(r.colis.statutLe).toLocaleString('fr-FR') : '')) : '')
        + repInfo('Tarif', prix)
        + (ac ? repInfo('Acompte', fmt(ac.montant || 0) + (ac.statut === 'paye'
            ? ' payé en ligne le ' + new Date(ac.payeLe).toLocaleDateString('fr-FR') + (ac.ref ? ' (Stripe ' + ac.ref + ')' : '')
            : ' demandé le ' + new Date(ac.demandeLe).toLocaleDateString('fr-FR') + ' avec le devis ' + (ac.devisNum || '')
              + (ac.statut === 'abandonne' ? ', jamais payé : dossier clos automatiquement le ' + new Date(ac.abandonLe).toLocaleDateString('fr-FR')
                : ', pas encore payé' + (ac.relanceLe ? ' (rappel ' + (ac.relanceEnvoyee === false ? 'non envoyé' : 'envoyé') + ' le ' + new Date(ac.relanceLe).toLocaleDateString('fr-FR') + ')' : '')))) : '')
        + (r.recueAuto ? repInfo('Réception', 'Colis livré à l\'atelier (Sendcloud) le ' + new Date(r.recueAuto).toLocaleString('fr-FR') + ' : étape passée toute seule à « Pièce reçue »') : '')
        + (ac && ac.etiquette ? repInfo('Envoi client', (ac.statut !== 'paye' && (ac.options || []).length > 1
              ? 'au choix du client : ' + ac.options.map(function(o){ return o.nom || o.code; }).join(', ')
              : (ac.etiquette.nom || ac.etiquette.code) + (ac.etiquette.transporteur ? ' · ' + ac.etiquette.transporteur : '') + (ac.choixClient ? ' (choisi par le client)' : ''))
            + ' · ' + String(ac.etiquette.poids).replace('.', ',') + ' kg'
            + (r.suiviAller ? ' — suivi ' + r.suiviAller : ac.statut === 'paye' ? '' : ' — étiquette créée au paiement')) : '')
        + (r.colisAller ? repInfo('Colis du client', (r.colisAller.statut || '') + (r.colisAller.statutLe ? ' · ' + new Date(r.colisAller.statutLe).toLocaleString('fr-FR') : '')) : '')
        + (ac && ac.etiquetteErreur && !r.colisAller ? repInfo('Étiquette client', '⚠️ non créée : ' + ac.etiquetteErreur) : '')
        + (d.clientNotified === false ? repInfo('Mail client', '⚠️ non envoyé — fiche et adresse d\'envoi à transmettre') : '')
        + (r.complement ? repInfo('Devis complément.', repComplementTexte(r.complement)) : '')
        + (!btq && ['reparation', 'non_reparee', 'prete', 'expediee'].indexOf(etape) >= 0 ? repInfo('Solde', repSoldeTexte(d, ref)) : '')
        + (r.retourAuto ? repInfo('Étiquette retour', repRetourAutoTexte(r)) : '')
        + (r.dernierMail ? repInfo('Dernier e-mail', repLibelle(r.dernierMail.etape, d) + ' · ' + new Date(r.dernierMail.at).toLocaleString('fr-FR')) : '')
      + '</div></div>'
      + (btq ? btqBlocMails(d, ref) + btqBlocSav(d, ref) : '')
      + '<div class="rep-actions">'
        + '<label class="rep-etape">Étape <select onchange="majEtapeReparation(\'' + ref + '\', this.value, true)">'
          + repEtapesDe(d).map(function(e){ return '<option value="' + e[0] + '"' + (etape === e[0] ? ' selected' : '') + '>' + escHtml(e[1]) + '</option>'; }).join('')
        + '</select></label>'
        + (!btq && r.envoi === 'postal' && (etape === 'enregistree' || ac) && !(ac && ac.statut === 'paye') && !(r.sansAcompte && !ac)
          ? '<button class="btn-p btn-sm" onclick="demanderAcompte(\'' + ref + '\')">💶 ' + (ac ? 'Renvoyer le devis + acompte' : 'Devis + acompte') + '</button>' : '')
        + (!btq && r.envoi === 'postal' && (r.colisAller && r.colisAller.parcelId
          ? '<button class="btn-s btn-sm" onclick="etiquetteSendcloudPdf(\'' + ref + '\',\'aller\')">🖨️ Étiquette du client</button>'
          : (ac && ac.statut === 'paye') || r.sansAcompte ? '<button class="btn-s btn-sm" onclick="etiquetteSendcloud(\'' + ref + '\',\'aller\')">📦 Étiquette d\'envoi client</button>' : ''))
        + (r.compteId && typeof ouvrirCompte === 'function' ? '<button class="btn-s btn-sm" onclick="ouvrirCompte(\'' + escHtml(r.compteId) + '\')">👤 Compte client</button>' : '')
        + (!btq && ['recue', 'diagnostic', 'attente_accord'].indexOf(etape) >= 0 && !(r.complement && r.complement.statut === 'propose')
          ? '<button class="btn-s btn-sm" onclick="devisComplementaire(\'' + ref + '\')">🧾 ' + (r.complement && r.complement.devisId ? 'Ouvrir le devis complémentaire' : 'Devis complémentaire') + '</button>' : '')
        + (!btq && r.complement && r.complement.statut === 'brouillon' && ['recue', 'diagnostic', 'attente_accord'].indexOf(etape) >= 0
          ? '<button class="btn-p btn-sm" onclick="soumettreComplement(\'' + ref + '\')">📨 Soumettre le devis au client</button>' : '')
        + (btq && btq.option !== 'clonage' ? '' : '<button class="btn-s btn-sm" onclick="demandeVersDevis(\'' + ref + '\')">' + (d.devisId ? '✏️ Ouvrir le devis' : btq ? '→ Devis clonage' : '→ Créer le devis') + '</button>')
        + (r.envoi === 'atelier' && !(btq && btq.livraison === 'envoi') ? '' : r.colis && r.colis.parcelId
          ? '<button class="btn-s btn-sm" onclick="etiquetteSendcloudPdf(\'' + ref + '\')">🖨️ Étiquette</button>'
            + (r.colis.suiviUrl ? '<a class="btn-s btn-sm" href="' + escHtml(r.colis.suiviUrl) + '" target="_blank" rel="noopener">📍 Suivi</a>' : '')
          : repSoldeBloque(d, ref) && !btq
          ? '<button class="btn-s btn-sm" onclick="etiquetteSendcloud(\'' + ref + '\',\'retour\',true)" title="Le client n\'a pas réglé le solde : l\'étiquette sera créée automatiquement au paiement">📦 ' + (r.retourAuto && r.retourAuto.statut === 'attente' ? 'Modifier l\'étiquette programmée' : 'Étiquette retour au paiement') + '</button>'
          : '<button class="btn-s btn-sm" onclick="etiquetteSendcloud(\'' + ref + '\')">📦 Étiquette Sendcloud</button>')
        + (r.compteId ? '<button class="btn-s btn-sm" onclick="ouvrirCompte(\'' + escHtml(r.compteId) + '\')">👤 Compte client</button>' : '')
        + (d.tel ? '<a href="tel:' + escHtml(d.tel) + '" class="btn-s btn-sm">📞 ' + escHtml(d.tel) + '</a>' : '')
        + (d.email ? '<a href="mailto:' + escHtml(d.email) + '?subject=' + encodeURIComponent('Dossier ' + (d.dossier || '')) + '" class="btn-s btn-sm">✉️ ' + escHtml(d.email) + '</a>' : '')
      + '</div></div>';
  }

  return '<div class="rep-ligne' + (ouvert ? ' is-open' : '') + (d.statut === 'nouveau' ? ' is-new' : '') + (annulee ? ' is-annulee' : '') + '" data-ref="' + ref + '" onclick="toggleReparation(\'' + ref + '\')">'
    + '<div class="rep-top">'
      + '<div class="rep-id"><span class="rep-num">' + escHtml(d.dossier || '—') + '</span>'
        + (d.statut === 'nouveau' ? '<span class="rep-tag new">Nouveau</span>' : '')
        + (r.profil === 'pro' ? '<span class="rep-tag pro">Pro</span>' : '')
        + (btq && btqSavOuvert(d) ? '<span class="rep-tag new">↩️ Retour</span>' : '')
        + (r.sansAcompte ? '<span class="rep-tag ok" title="Garage de confiance : pas d\'acompte">🤝 Sans acompte</span>' : '')
        + (r.factureMensuelle ? '<span class="rep-tag" title="Facture groupée en fin de mois">🗓️ Mensuel</span>' : '')
        + (btq ? '<span class="rep-tag">🛒 ' + (btq.option === 'clonage' ? 'Clonage' : btq.option === 'etat' ? 'Dans l\'état' : 'Vierge') + '</span>'
          : '<span class="rep-tag">' + (r.envoi === 'atelier' ? 'Dépôt' : 'Colis') + '</span>' + tagAcompte)
        + '<span class="rep-date">' + (d.quand ? escHtml(d.quand.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' })) : '') + '</span></div>'
      + '<div class="rep-main"><div class="rep-boitier">' + escHtml(r.boitierNom || 'Boîtier') + (r.ref ? ' <span>· ' + escHtml(r.ref) + '</span>' : '') + '</div>'
        + '<div class="rep-sub">' + escHtml([r.profil === 'pro' && r.societe ? r.societe : d.nom, veh].filter(Boolean).join(' · ')) + '</div></div>'
      + '<div class="rep-prix">' + escHtml(prix) + '</div>'
      + '<div class="rep-avance">' + barre + '<div class="rep-etat">' + escHtml(repLibelle(etape, d)) + '</div></div>'
      + '<div class="rep-go">' + btnSuivante + '</div>'
    + '</div>'
    + detail
    + '</div>';
}

// ── Solde du dossier (règle : pas d'étiquette retour avant le paiement) ──────────
// Mêmes règles que blocageRetour() dans netlify/function/_lib/suivi.js, appliquées
// sur les documents locaux pour choisir le bouton ; le serveur revérifie.
function repFactures(ref) {
  return loadDocs().filter(function(x){ return x.type === 'facture' && x.statut !== 'annulé' && x.demandeRef === ref; });
}
function repSolde(ref) {
  var f = repFactures(ref);
  return { reste: Math.round(f.reduce(function(s, x){ return s + docResteDu(x); }, 0) * 100) / 100, nb: f.length };
}
function repSoldeBloque(d, ref) {
  var s = repSolde(ref), e = repEtape(d);
  if (s.reste > 0) return true;
  return !estBoutique(d) && !s.nb && e !== 'non_reparee' && e !== 'annulee';
}
function repSoldeTexte(d, ref) {
  var s = repSolde(ref);
  if (!s.nb) return repEtape(d) === 'non_reparee' ? 'aucune facture (retour sans réparation : étiquette possible)' : 'aucune facture émise';
  return s.reste > 0 ? fmt(s.reste) + ' restent dus — étiquette retour créée au paiement' : '✅ factures réglées';
}
function repRetourAutoTexte(r) {
  var a = r.retourAuto || {};
  var opt = (a.nom || a.code || '') + (a.transporteur ? ' · ' + a.transporteur : '') + (a.poids ? ' · ' + String(a.poids).replace('.', ',') + ' kg' : '');
  if (a.statut === 'attente') return 'programmée (' + opt + '), créée dès le paiement du solde';
  if (a.statut === 'creee') return 'créée au paiement du solde (' + opt + ')';
  if (a.statut === 'erreur') return '⚠️ non créée au paiement : ' + (a.erreur || '') + ' — créez-la à la main';
  return a.statut || '';
}
function repComplementTexte(c) {
  var n = c.devisNum ? 'devis ' + c.devisNum : 'devis';
  var quand = function(iso) { return iso ? new Date(iso).toLocaleDateString('fr-FR') : ''; };
  if (c.statut === 'brouillon') return n + ' en préparation, pas encore soumis au client';
  if (c.statut === 'propose') return n + (c.ttc ? ' (' + fmt(c.ttc) + ' TTC)' : '') + ' soumis le ' + quand(c.proposeLe) + ', en attente de la réponse du client';
  if (c.statut === 'accepte') return '✅ ' + n + ' accepté en ligne le ' + quand(c.reponduLe);
  if (c.statut === 'refuse') return '↩️ ' + n + ' refusé le ' + quand(c.reponduLe) + ' : retour sans réparation';
  return n;
}

// ── Devis complémentaire (panne au-delà du forfait) ─────────────────────────
// « 🧾 Devis complémentaire » ouvre un devis à part (complementDe = dossier), lié au
// dossier sans remplacer le devis initial ; « 📨 Soumettre » le passe en « envoyé », met
// le dossier en « Devis en attente d'accord » et envoie l'e-mail au client, qui
// l'accepte (→ réparation) ou le refuse (→ retour sans réparation) dans son espace.
function devisComplementaire(ref) {
  var d = trouverDemande(ref);
  if (!d || !d.reparation) return;
  var r = d.reparation;
  var existant = r.complement && r.complement.devisId
    ? loadDocs().find(function(x){ return String(x.id) === String(r.complement.devisId); })
    : loadDocs().find(function(x){ return x.type === 'devis' && x.complementDe === ref && x.statut !== 'annulé'; });
  if (existant) { loadDoc(existant.id); showTab('form'); return; }
  resetForm(false);
  _complementActuel = ref;
  $('f-type').value = 'devis';
  $('f-cnom').value  = d.nom || '';
  $('f-ctel').value  = d.tel || '';
  $('f-cemail').value= d.email || '';
  $('f-cville').value= d.ville || '';
  $('f-vm').value    = d.marque || '';
  $('f-vmo').value   = d.modele || '';
  $('f-vmot').value  = d.moteur || '';
  $('f-van').value   = d.annee || '';
  lines = [{ id: Date.now() + Math.random(), label: 'RÉPARATION COMPLÉMENTAIRE — ' + (r.boitierNom || 'boîtier électronique'), qte: 1, pu: 0,
    desc: 'Dossier ' + (d.dossier || '') + ' · panne au-delà du forfait, constatée au diagnostic', ref: '', remise: 0, remiseType: 'pct' }];
  if ($('f-notes')) $('f-notes').value = 'Devis complémentaire du dossier ' + (d.dossier || '') + '. À soumettre au client depuis l\'onglet Réparations (« 📨 Soumettre le devis au client »).';
  onTypeChange();
  renderLines();
  calcTotaux();
  showTab('form');
  showNotifBanner('🧾', 'Devis complémentaire', 'Complétez les lignes, enregistrez, puis « 📨 Soumettre » dans l\'onglet Réparations.');
}
function lierComplement(ref, doc) {
  var d = trouverDemande(ref);
  if (!d || !db || !d.reparation || doc.type !== 'devis') return;
  var avant = d.reparation.complement || {};
  var c = { devisId: doc.id, devisNum: doc.num || '', ttc: Math.round((doc.ttc || 0) * 100) / 100,
    statut: avant.devisId === doc.id && avant.statut ? avant.statut : 'brouillon' };
  if (avant.devisId === doc.id) { c.proposeLe = avant.proposeLe || null; c.reponduLe = avant.reponduLe || null; }
  d.reparation.complement = c;
  db.collection(d.collection).doc(d.id).update({ 'reparation.complement': c })
    .catch(function(e){ showNotifBanner('⚠️', 'Devis complémentaire non lié au dossier', e.message || String(e)); });
}
function soumettreComplement(ref) {
  var d = trouverDemande(ref);
  if (!d || !db || !d.reparation || !d.reparation.complement) return;
  var c = d.reparation.complement;
  var doc = loadDocs().find(function(x){ return String(x.id) === String(c.devisId); });
  if (!doc) { alert('Devis complémentaire introuvable : rouvrez-le et enregistrez-le.'); return; }
  if (!(doc.ttc > 0) || (doc.lines || []).some(function(l){ return l.label && !(l.pu > 0); })) { alert('Le devis ' + (doc.num || '') + ' a des lignes sans prix : complétez-le avant de le soumettre.'); return; }
  if (!d.email) { alert('Pas d\'e-mail sur ce dossier : le client ne pourrait pas être prévenu.'); return; }
  if (!confirm('Soumettre le devis ' + (doc.num || '') + ' (' + fmt(doc.ttc) + ' TTC) au client ?\n\nLe dossier passe en « Devis en attente d\'accord » et le client reçoit un e-mail pour l\'accepter ou le refuser (retour sans réparation) dans son espace.')) return;
  var maintenant = new Date().toISOString();
  var maj = {
    'reparation.complement': { devisId: doc.id, devisNum: doc.num || '', ttc: Math.round(doc.ttc * 100) / 100, statut: 'propose', proposeLe: maintenant, reponduLe: null },
    'reparation.etape': 'attente_accord',
    etapes: firebase.firestore.FieldValue.arrayUnion({ etape: 'attente_accord', at: maintenant })
  };
  db.collection(d.collection).doc(d.id).update(maj).then(function() {
    d.reparation.complement = maj['reparation.complement'];
    d.reparation.etape = 'attente_accord';
    var docs = loadDocs(), i = docs.findIndex(function(x){ return x.id === doc.id; });
    if (i >= 0 && docs[i].statut === 'créé') { docs[i].statut = 'envoyé'; saveDocs(docs); }
    paintDemandes();
    notifierClientEtape(ref, 'attente_accord');
  }).catch(function(e){ alert('Impossible de soumettre le devis : ' + e.message); });
}

// ── Expédition Sendcloud (fonction `livraison`) : étiquette du colis aller (boutique)
// ou retour (réparation). Le n° de suivi est posé sur le dossier par la fonction, le
// statut du colis est mis à jour par le webhook Sendcloud.
async function livraisonApi(corps) {
  var res = await authedFetch('/livraison', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  var j = {};
  try { j = await res.json(); } catch (e) { /* réponse vide */ }
  if (!res.ok) { var err = new Error(j.error || ('Erreur ' + res.status)); err.solde = !!j.solde; throw err; }
  return j;
}
function ouvrirPdfBase64(b64, nom) {
  var bin = atob(b64), buf = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  var url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
  var w = window.open(url, '_blank');
  if (!w) { var a = document.createElement('a'); a.href = url; a.download = nom || 'etiquette.pdf'; a.click(); }
  setTimeout(function(){ URL.revokeObjectURL(url); }, 60000);
}
// Fenêtre « Étiquette Sendcloud » : poids → options avec prix → création + PDF.
var _scRef = null, _scOptions = [], _scSens = 'retour', _scProgrammer = false;
function scModal() {
  var m = $('sc-modal');
  if (m) return m;
  m = document.createElement('div');
  m.className = 'rdv-modal';
  m.id = 'sc-modal';
  m.style.zIndex = 330;
  m.onclick = function(e) { if (e.target === m) m.classList.remove('open'); };
  m.innerHTML = '<div class="rdv-box sc-box" role="dialog" aria-modal="true" aria-labelledby="sc-titre">'
    + '<div class="rdv-box-title" id="sc-titre">📦 Étiquette Sendcloud</div>'
    + '<div class="sc-dest" id="sc-dest"></div>'
    + '<div class="fr"><label for="sc-poids">Poids du colis, emballage compris (kg)</label>'
    + '<div class="sc-poids"><input id="sc-poids" type="number" min="0.1" max="30" step="0.1" inputmode="decimal" value="1.5"/>'
    + '<button type="button" class="btn-s" onclick="scChargerOptions()">Voir les tarifs</button></div></div>'
    + '<div id="sc-options" class="sc-options"></div>'
    + '<div class="fr" id="sc-note-row" hidden><label for="sc-note">Message au client avec l\'étiquette (facultatif)</label><textarea id="sc-note" rows="2" maxlength="600" placeholder="Ex. : joignez le câble, échange sous 48 h dès réception…"></textarea></div>'
    + '<div class="sc-err" id="sc-err" role="alert"></div>'
    + '<div class="sc-actions"><button type="button" class="btn-s" onclick="$(\'sc-modal\').classList.remove(\'open\')">Annuler</button>'
    + '<button type="button" class="btn-p" id="sc-go" onclick="scCreer()" disabled>Créer l\'étiquette</button></div>'
    + '<p class="btq-note">L\'étiquette est facturée par Sendcloud. Le n° de suivi est ajouté au dossier et visible par le client dans son espace.</p>'
    + '</div>';
  document.body.appendChild(m);
  return m;
}
// sens 'retour' (défaut) : atelier → client ; 'aller' : étiquette prépayée client → atelier ;
// 'sav' : retour accepté d'une commande de la boutique (client → atelier, envoyée au client).
// programmer : solde pas encore réglé → l'option est enregistrée sur le dossier
// (`reparation.retourAuto`) et l'étiquette est créée par le webhook Stripe au paiement.
function etiquetteSendcloud(ref, sens, programmer) {
  var d = trouverDemande(ref);
  if (!d || d.collection !== 'leads') return;
  _scRef = ref; _scOptions = []; _scSens = sens === 'aller' || sens === 'sav' ? sens : 'retour'; _scProgrammer = !!programmer && _scSens === 'retour';
  var m = scModal();
  var r = d.reparation || {}, ct = r.contact || {};
  var dest = r.retour && r.retour.adresse && _scSens === 'retour' ? r.retour : { nom: [ct.prenom, ct.nom].filter(Boolean).join(' '), adresse: ct.adresse, cp: ct.cp, ville: ct.ville };
  var sav = _scSens === 'sav';
  if (sav && r.retour && r.retour.adresse) dest = r.retour;
  $('sc-titre').textContent = sav ? '↩️ Accepter le retour : étiquette prépayée' : _scSens === 'aller' ? '📦 Étiquette d\'envoi du client (vers l\'atelier)' : _scProgrammer ? '📦 Étiquette retour, créée au paiement du solde' : '📦 Étiquette Sendcloud';
  if (_scProgrammer && r.retourAuto && r.retourAuto.poids) $('sc-poids').value = r.retourAuto.poids;
  $('sc-dest').innerHTML = '<span>' + escHtml(d.dossier || '') + ' · ' + escHtml(r.boitierNom || '') + (_scSens !== 'retour' ? ' · expéditeur :' : '') + '</span><b>' + escHtml(dest.nom || d.nom || '') + '</b>'
    + escHtml([dest.adresse, [dest.cp, dest.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'Adresse manquante') + (d.tel ? ' · ' + escHtml(d.tel) : '');
  $('sc-note-row').hidden = !sav;
  $('sc-note').value = '';
  $('sc-go').textContent = sav ? 'Créer et envoyer au client' : _scProgrammer ? 'Programmer l\'étiquette' : 'Créer l\'étiquette';
  $('sc-options').innerHTML = '';
  $('sc-err').textContent = '';
  $('sc-go').disabled = true;
  m.classList.add('open');
  scChargerOptions();
}
async function scChargerOptions() {
  var poids = parseFloat(String($('sc-poids').value).replace(',', '.'));
  $('sc-err').textContent = '';
  $('sc-go').disabled = true;
  if (!(poids > 0 && poids <= 30)) { $('sc-err').textContent = 'Poids invalide (entre 0,1 et 30 kg).'; return; }
  $('sc-options').innerHTML = '<div class="rep-vide" style="padding:14px">Chargement des tarifs…</div>';
  try {
    var o = await livraisonApi({ action: 'options', poids: poids });
    _scOptions = (o.options || []).slice(0, 20);
    if (!_scOptions.length) { $('sc-options').innerHTML = ''; $('sc-err').textContent = 'Aucune option d\'expédition active dans Sendcloud pour ce poids : activez un transporteur dans Sendcloud.'; return; }
    $('sc-options').innerHTML = _scOptions.map(function(x, i) {
      return '<label class="sc-opt"><input type="radio" name="sc-opt" value="' + i + '"' + (i === 0 ? ' checked' : '') + '/>'
        + '<span><b>' + escHtml(x.nom) + '</b><small>' + escHtml(x.transporteur || '') + '</small></span>'
        + '<em>' + (x.prix != null ? fmt(x.prix) + ' HT' : '—') + '</em></label>';
    }).join('');
    $('sc-go').disabled = false;
  } catch (err) { $('sc-options').innerHTML = ''; $('sc-err').textContent = 'Sendcloud : ' + err.message; }
}
async function scCreer(force) {
  var sel = document.querySelector('input[name="sc-opt"]:checked');
  var opt = sel && _scOptions[+sel.value];
  var poids = parseFloat(String($('sc-poids').value).replace(',', '.'));
  var d = trouverDemande(_scRef);
  if (!opt || !d) return;
  if (_scSens === 'sav') return scCreerRetour(opt, poids, d);
  if (_scProgrammer) {
    var ra = { statut: 'attente', code: opt.code, contrat: opt.contrat || null, poids: poids, nom: opt.nom || '', transporteur: opt.transporteur || '', prix: opt.prix, programmeLe: new Date().toISOString() };
    try {
      await db.collection(d.collection).doc(d.id).update({ 'reparation.retourAuto': ra });
      d.reparation.retourAuto = ra;
      $('sc-modal').classList.remove('open');
      paintDemandes();
      showNotifBanner('📦', 'Étiquette retour programmée', 'Elle sera créée et vous sera envoyée par e-mail dès que le client aura réglé le solde.');
    } catch (err) { $('sc-err').textContent = 'Enregistrement impossible : ' + err.message; }
    return;
  }
  $('sc-go').disabled = true;
  $('sc-go').textContent = 'Création…';
  $('sc-err').textContent = '';
  try {
    var e = await livraisonApi({ action: 'etiquette', ref: _scRef, sens: _scSens, code: opt.code, contrat: opt.contrat, poids: poids, force: !!force });
    if (_scSens === 'aller') {
      d.reparation.colisAller = e.colis; d.reparation.suiviAller = e.suivi;
      showNotifBanner(e.mailClient ? '✉️' : '⚠️', e.mailClient ? 'Étiquette envoyée au client' : 'Étiquette créée, e-mail au client non parti', e.mailClient ? 'avec la fiche de prise en charge' : 'transmettez-lui le PDF');
    }
    else { d.reparation.colis = e.colis; d.reparation.suiviColis = e.suivi; }
    $('sc-modal').classList.remove('open');
    paintDemandes();
    if (e.pdf) ouvrirPdfBase64(e.pdf, (d.dossier || 'etiquette') + '.pdf');
    else alert('Étiquette créée (suivi ' + (e.suivi || '—') + '), mais le PDF n\'est pas encore prêt : utilisez « 🖨️ Étiquette » dans un instant.');
  } catch (err) {
    $('sc-go').textContent = 'Créer l\'étiquette';
    // Solde non réglé (402) : créer quand même seulement sur confirmation explicite.
    if (err.solde && !force && confirm(err.message + '\n\nRègle de l\'atelier : pas d\'étiquette retour avant le paiement. Créer l\'étiquette quand même ?')) return scCreer(true);
    $('sc-err').textContent = (err.solde ? '' : 'Sendcloud : ') + err.message; $('sc-go').disabled = false;
  }
  $('sc-go').textContent = 'Créer l\'étiquette';
}
async function etiquetteSendcloudPdf(ref, sens) {
  var d = trouverDemande(ref);
  try { var j = await livraisonApi({ action: 'pdf', ref: ref, sens: sens || 'retour' }); ouvrirPdfBase64(j.pdf, ((d && d.dossier) || 'etiquette') + (sens === 'aller' ? '-envoi-client' : '') + '.pdf'); }
  catch (err) { alert('Sendcloud : ' + err.message); }
}

// ── « 💶 Devis + acompte » (Réparations) ─────────────────────────────────────
// Un clic sur une demande « envoi postal » : devis enregistré (repris du devis
// existant ou du brouillon de la demande), acompte demandé sur ce devis, option
// d'étiquette d'envoi choisie d'avance, puis fenêtre d'envoi du devis avec le
// bouton « Payer l'acompte ». Au paiement (webhook Stripe, paiement.js), l'acompte
// est enregistré sur le devis (déduit de la facture qui en sera tirée) et
// l'étiquette prépayée client → atelier est créée et envoyée au client.
// Aucune étiquette n'est payée tant que le client n'a rien réglé.
var _acRef = null, _acOptions = [];
var AC_DEFAUT_TTC = 30;
function acModal() {
  var m = $('ac-modal');
  if (m) return m;
  m = document.createElement('div');
  m.className = 'rdv-modal';
  m.id = 'ac-modal';
  m.style.zIndex = 330;
  m.onclick = function(e) { if (e.target === m) m.classList.remove('open'); };
  m.innerHTML = '<div class="rdv-box sc-box" role="dialog" aria-modal="true" aria-labelledby="ac-titre">'
    + '<div class="rdv-box-title" id="ac-titre">💶 Devis + acompte</div>'
    + '<div class="sc-dest" id="ac-dest"></div>'
    + '<div class="ac-devis" id="ac-devis"></div>'
    + '<div class="fr"><label for="ac-montant">Acompte à payer par carte (€ TTC, déduit de la facture)</label>'
    + '<input id="ac-montant" type="number" min="1" step="0.01" inputmode="decimal"/></div>'
    + '<div class="fr"><label for="ac-poids">Étiquette d\'envoi du client : poids du colis (kg)</label>'
    + '<p class="btq-note" style="margin:0 0 6px">Cochez les modes d\'envoi proposés : le client choisit le sien juste avant de payer l\'acompte (un seul coché = imposé).</p>'
    + '<div class="sc-poids"><input id="ac-poids" type="number" min="0.1" max="30" step="0.1" inputmode="decimal" value="1"/>'
    + '<button type="button" class="btn-s" onclick="acChargerOptions()">Voir les tarifs</button></div></div>'
    + '<div id="ac-options" class="sc-options"></div>'
    + '<div class="sc-err" id="ac-err" role="alert"></div>'
    + '<div class="sc-actions"><button type="button" class="btn-s" onclick="$(\'ac-modal\').classList.remove(\'open\')">Annuler</button>'
    + '<button type="button" class="btn-p" id="ac-go" onclick="acValider()">Créer le devis et l\'envoyer</button></div>'
    + '<p class="btq-note">Les prix affichés sont ceux de Sendcloud, payés par l\'atelier. Rien n\'est payé à Sendcloud maintenant : l\'étiquette n\'est créée (et facturée) qu\'une fois l\'acompte réglé, puis envoyée au client avec la fiche de prise en charge.</p>'
    + '</div>';
  document.body.appendChild(m);
  return m;
}
// Devis déjà enregistré pour la demande, sinon null.
function devisDeDemande(d, ref) {
  return loadDocs().find(function(doc){ return doc.type === 'devis' && ((d.devisId && doc.id === d.devisId) || (doc.demandeRef === ref && !doc.complementDe)); }) || null;
}
function demanderAcompte(ref) {
  var d = trouverDemande(ref);
  if (!d || d.collection !== 'leads' || !d.reparation) return;
  if (!d.email) { alert('Pas d\'e-mail sur ce dossier : impossible d\'envoyer le devis.'); return; }
  _acRef = ref; _acOptions = [];
  var m = acModal();
  var r = d.reparation, ct = r.contact || {};
  var devis = devisDeDemande(d, ref);
  var lignes = devis ? devis.lines : ((d.devisDraft && d.devisDraft.lignes) || []);
  $('ac-dest').innerHTML = '<span>' + escHtml(d.dossier || '') + ' · ' + escHtml(r.boitierNom || '') + (devis ? ' · devis ' + escHtml(devis.num || '') : ' · nouveau devis') + '</span>'
    + '<b>' + escHtml(d.nom || '') + '</b>' + escHtml([ct.adresse, [ct.cp, ct.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ') || 'Adresse manquante');
  $('ac-devis').innerHTML = lignes.map(function(l, i) {
    return '<div class="ac-ligne"><span>' + escHtml(l.label || '') + '</span>'
      + (l.pu > 0 ? '<b>' + fmt(l.pu * (l.qte || 1)) + ' HT</b>'
        : '<input type="number" min="0" step="0.01" inputmode="decimal" class="ac-prix" data-i="' + i + '" placeholder="Prix HT" aria-label="Prix HT de « ' + escHtml(l.label || '') + ' »"/>')
      + '</div>';
  }).join('') || '<div class="ac-ligne"><span>Aucune ligne : complétez le devis après coup.</span></div>';
  var deja = r.acompte && r.acompte.montant;
  $('ac-montant').value = (deja || parseFloat(localStorage.getItem('ar_acompte_rep')) || AC_DEFAUT_TTC).toFixed(2);
  var et = r.acompte && r.acompte.etiquette;
  $('ac-poids').value = et && et.poids ? et.poids : (localStorage.getItem('ar_acompte_poids') || '1');
  $('ac-options').innerHTML = '';
  $('ac-err').textContent = '';
  $('ac-go').disabled = false;
  $('ac-go').textContent = devis ? 'Enregistrer et envoyer le devis' : 'Créer le devis et l\'envoyer';
  m.classList.add('open');
  var dejaProposes = (r.acompte && r.acompte.options || []).map(function(o){ return o.code; });
  acChargerOptions(dejaProposes.length ? dejaProposes : et && et.code ? [et.code] : null);
}
async function acChargerOptions(codeVoulu) {
  var poids = parseFloat(String($('ac-poids').value).replace(',', '.'));
  $('ac-err').textContent = '';
  if (!(poids > 0 && poids <= 30)) { $('ac-err').textContent = 'Poids invalide (entre 0,1 et 30 kg).'; return; }
  $('ac-options').innerHTML = '<div class="rep-vide" style="padding:14px">Chargement des tarifs…</div>';
  try {
    var o = await livraisonApi({ action: 'options', poids: poids });
    _acOptions = (o.options || []).slice(0, 20);
    if (!_acOptions.length) { $('ac-options').innerHTML = ''; $('ac-err').textContent = 'Aucune option d\'expédition active dans Sendcloud pour ce poids.'; return; }
    // Cochés : ceux déjà proposés sur ce dossier, sinon ceux de la dernière fois, sinon les 3 moins chers.
    var voulus = Array.isArray(codeVoulu) ? codeVoulu : [];
    if (!voulus.length) { try { voulus = JSON.parse(localStorage.getItem('ar_acompte_options') || '[]'); } catch (e) { voulus = []; } }
    var coches = _acOptions.map(function(x){ return voulus.indexOf(x.code) >= 0; });
    if (coches.indexOf(true) < 0) coches = _acOptions.map(function(x, i){ return i < 3; });
    $('ac-options').innerHTML = _acOptions.map(function(x, i) {
      return '<label class="sc-opt"><input type="checkbox" name="ac-opt" value="' + i + '"' + (coches[i] ? ' checked' : '') + '/>'
        + '<span><b>' + escHtml(x.nom) + '</b><small>' + escHtml(x.transporteur || '') + '</small></span>'
        + '<em>' + (x.prix != null ? fmt(x.prix) + ' HT' : '—') + '</em></label>';
    }).join('');
  } catch (err) { $('ac-options').innerHTML = ''; $('ac-err').textContent = 'Sendcloud : ' + err.message; }
}
function acValider() {
  var ref = _acRef, d = trouverDemande(ref);
  if (!d || !db) return;
  var montant = Math.round((parseFloat(String($('ac-montant').value).replace(',', '.')) || 0) * 100) / 100;
  if (!(montant >= 1)) { $('ac-err').textContent = 'Montant d\'acompte invalide.'; return; }
  var prix = {}, manque = false;
  document.querySelectorAll('#ac-devis .ac-prix').forEach(function(inp) {
    var v = parseFloat(String(inp.value).replace(',', '.'));
    if (v > 0) prix[inp.dataset.i] = Math.round(v * 100) / 100; else manque = true;
  });
  if (manque) { $('ac-err').textContent = 'Indiquez le prix HT de chaque ligne à tarifer.'; return; }
  var poids = parseFloat(String($('ac-poids').value).replace(',', '.'));
  var proposes = Array.prototype.map.call(document.querySelectorAll('input[name="ac-opt"]:checked'), function(c) {
    var x = _acOptions[+c.value];
    return { code: x.code, contrat: x.contrat || null, poids: poids, nom: x.nom || '', transporteur: x.transporteur || '', prix: x.prix };
  });
  var opt = proposes[0] || null;
  if (!opt && !confirm('Aucun mode d\'envoi coché : l\'étiquette ne sera pas créée automatiquement au paiement (vous pourrez la créer à la main). Continuer ?')) return;

  // Devis : formulaire rempli depuis la demande (ou devis existant rouvert), prix complétés.
  demandeVersDevis(ref);
  Object.keys(prix).forEach(function(i) { if (lines[+i]) lines[+i].pu = prix[i]; });
  renderLines();
  calcTotaux();
  if (!$('f-cnom').value.trim()) { alert('Renseignez le nom du client avant de confirmer.'); return; }
  var doc = buildObj();
  if (montant > (doc.ttc || 0)) { showTab('reparations'); $('ac-err').textContent = 'L\'acompte dépasse le total du devis (' + fmt(doc.ttc || 0) + ' TTC).'; return; }
  var maintenant = new Date().toISOString();
  doc.acompteDemande = { montant: montant, leadId: d.id, dossier: d.dossier || '', demandeLe: maintenant };
  var docs = loadDocs();
  var i = docs.findIndex(function(x) { return x.id === doc.id; });
  if (i >= 0) docs[i] = doc; else docs.unshift(doc);
  editId = doc.id;
  saveDocs(docs);
  lienPaiementDoc(doc); // jeton de paiement enregistré avec le devis
  lierDevisALaDemande(ref, doc);
  var acompte = {
    statut: 'demande', montant: montant, devisId: doc.id, devisNum: doc.num || '', demandeLe: maintenant,
    // Étiquette par défaut (1er mode coché) ; le client choisit parmi `options` au paiement.
    etiquette: opt, options: proposes
  };
  d.reparation.acompte = acompte;
  var majAc = { 'reparation.acompte': acompte };
  // Dossier clos faute d'acompte (relance automatique) : renvoyer le devis le rouvre.
  if (repEtape(d) === 'annulee') {
    majAc['reparation.etape'] = 'enregistree';
    majAc.etapes = firebase.firestore.FieldValue.arrayUnion({ etape: 'enregistree', at: maintenant });
    d.reparation.etape = 'enregistree';
  }
  db.collection(d.collection).doc(d.id).update(majAc)
    .catch(function(e){ showNotifBanner('⚠️', 'Acompte non enregistré sur le dossier', e.message || String(e)); });
  localStorage.setItem('ar_acompte_rep', String(montant));
  localStorage.setItem('ar_acompte_poids', String(poids || 1));
  if (proposes.length) localStorage.setItem('ar_acompte_options', JSON.stringify(proposes.map(function(o){ return o.code; })));
  $('ac-modal').classList.remove('open');
  renderDash();
  paintDemandes();

  // Fenêtre d'envoi habituelle (PDF officiel), message et bouton d'acompte préremplis.
  previewDoc(doc.id);
  sendDocByEmail();
  var prenom = ((d.reparation.contact || {}).prenom || '').trim();
  $('send-subject').value = 'Devis ' + (doc.num || '') + ' — réparation ' + (d.reparation.boitierNom || 'boîtier') + ' (' + (d.dossier || '') + ')';
  $('send-message').value = 'Bonjour' + (prenom ? ' ' + prenom : '') + ',\n\n'
    + 'Voici notre devis pour la réparation de votre boîtier (dossier ' + (d.dossier || '') + ').\n\n'
    + 'Pour lancer la prise en charge, réglez l\'acompte de ' + fmt(montant) + ' par carte avec le bouton ci-dessous : il sera déduit de la facture. '
    + (proposes.length > 1 ? 'Juste avant le paiement, vous choisissez votre mode d\'envoi. ' : '')
    + 'Dès le paiement, vous recevez par e-mail votre étiquette d\'envoi prépayée et la fiche à glisser dans le colis.\n\n'
    + 'Cordialement,\nAREPROG';
  $('send-opt-paie').checked = true;
  $('send-opt-paie-row').style.display = 'flex';
}

// ── Boutique : e-mails automatiques au client et retours / garantie ──
// Le serveur (fonction `livraison`, _lib/mails-boutique.js) choisit l'e-mail selon
// l'étape : original reçu, prêt à retirer, clone prêt à payer, expédiée + suivi.
var BTQ_SAV_STATUTS = { demandee: 'Demandée, à examiner', acceptee: 'Acceptée, retour en route', recu: 'Reçu à l\'atelier', refusee: 'Refusée', close: 'Close' };
var BTQ_SAV_MOTIFS = { retractation: 'Rétractation (14 jours)', defaut: 'Défectueux (garantie)', erreur: 'Ne correspond pas à la commande', autre: 'Autre' };
var BTQ_MAILS = { recue: 'Original reçu', preparation: 'Prêt à retirer', prete: 'Clone prêt, à payer', expediee: 'Expédiée + suivi' };
function btqToast(msg) {
  var t = $('btq-toast');
  if (!t) { t = document.createElement('div'); t.id = 'btq-toast'; t.className = 'btq-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(btqToast._t); btqToast._t = setTimeout(function(){ t.classList.remove('on'); }, 4200);
}
async function btqNotifier(ref, force) {
  var d = trouverDemande(ref);
  if (!d || !estBoutique(d)) return;
  try {
    var j = await livraisonApi({ action: 'notifier', ref: ref, force: !!force });
    if (j.envoye) {
      d.reparation.mails = d.reparation.mails || {};
      d.reparation.mails[j.etape] = new Date().toISOString();
      btqToast('✉️ E-mail « ' + (BTQ_MAILS[j.etape] || repLibelle(j.etape, d)) + ' » envoyé à ' + (d.email || 'au client'));
      paintDemandes();
    } else if (j.raison === 'desactive') {
      btqToast('E-mail client non envoyé : il est désactivé dans Communication › Mails auto.');
    } else if (j.raison === 'facture-clonage') {
      alert('E-mail « clone prêt » non envoyé. ' + j.message);
    } else if (force) {
      btqToast(j.raison === 'sans-email' ? 'Cette étape n\'envoie pas d\'e-mail au client.' : j.raison === 'sans-adresse' ? 'Pas d\'adresse e-mail sur la commande.' : 'E-mail non envoyé (' + j.raison + ').');
    }
  } catch (err) { btqToast('⚠️ E-mail client non envoyé : ' + err.message); }
}
function btqBlocMails(d, ref) {
  var m = (d.reparation || {}).mails || {};
  var faits = Object.keys(m).sort(function(a, b){ return String(m[a]).localeCompare(String(m[b])); }).map(function(k) {
    return (BTQ_MAILS[k] || k) + ' (' + new Date(m[k]).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ')';
  });
  return '<div class="btq-mails"><span>✉️ E-mails auto : ' + (faits.length ? escHtml(faits.join(' · ')) : 'confirmation de paiement seulement') + '</span>'
    + '<button class="btn-s btn-sm" onclick="btqNotifier(\'' + ref + '\', true)" title="Renvoie au client l\'e-mail de l\'étape en cours">Renvoyer l\'e-mail de l\'étape</button></div>';
}
function btqBlocSav(d, ref) {
  var r = d.reparation || {}, s = r.sav;
  if (!s) return '';
  var c = s.colis || {};
  var dateFr = function(iso){ return iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; };
  var actions = '';
  if (s.statut === 'demandee') {
    actions = '<button class="btn-p btn-sm" onclick="etiquetteSendcloud(\'' + ref + '\', \'sav\')">📦 Accepter + étiquette retour</button>'
      + '<button class="btn-s btn-sm" onclick="btqSav(\'' + ref + '\', \'acceptee\')">✅ Accepter (dépôt atelier)</button>'
      + '<button class="btn-s btn-sm" onclick="btqSav(\'' + ref + '\', \'refusee\')">✖ Refuser</button>';
  } else if (s.statut === 'acceptee') {
    actions = (c.parcelId ? '<button class="btn-s btn-sm" onclick="btqPdfRetour(\'' + ref + '\')">🖨️ Étiquette retour</button>' : '<button class="btn-s btn-sm" onclick="etiquetteSendcloud(\'' + ref + '\', \'sav\')">📦 Étiquette retour</button>')
      + (c.suiviUrl ? '<a class="btn-s btn-sm" href="' + escHtml(c.suiviUrl) + '" target="_blank" rel="noopener">📍 Suivi retour</a>' : '')
      + '<button class="btn-p btn-sm" onclick="btqSav(\'' + ref + '\', \'recu\')">📥 Retour reçu</button>';
  } else if (s.statut === 'recu') {
    actions = '<button class="btn-p btn-sm" onclick="btqSav(\'' + ref + '\', \'close\')">✔ Clore le retour</button>';
  }
  return '<div class="btq-sav btq-sav--' + escHtml(s.statut) + '"><div class="rep-h">↩️ Retour / garantie — ' + escHtml(BTQ_SAV_STATUTS[s.statut] || s.statut) + '</div>'
    + repInfo('Motif', BTQ_SAV_MOTIFS[s.motif] || s.motif) + repInfo('Demandé le', dateFr(s.demandeLe)) + repInfo('Message du client', s.message)
    + repInfo('Profil', r.profil === 'pro' ? 'Pro : pas de rétractation, garantie commerciale seulement' : '')
    + repInfo('Note au client', s.note) + repInfo('Résolution', s.resolution)
    + (c.parcelId ? repInfo('Colis retour', [c.transporteur, s.suivi, c.statut].filter(Boolean).join(' · ') + (c.statutLe ? ' (' + dateFr(c.statutLe) + ')' : '')) : '')
    + (actions ? '<div class="rep-actions">' + actions + '</div>' : '')
    + '</div>';
}
async function btqSav(ref, statut) {
  var d = trouverDemande(ref);
  if (!d) return;
  var corps = { action: 'sav', ref: ref, statut: statut };
  if (statut === 'refusee') {
    var motif = prompt('Motif du refus (envoyé au client) :', '');
    if (motif === null) return;
    corps.note = motif;
  } else if (statut === 'acceptee') {
    var n = prompt('Retour accepté sans étiquette (le client dépose le calculateur à l\'atelier ou l\'envoie lui-même).\nMessage au client :', 'Vous pouvez déposer le calculateur à l\'atelier de Biarritz ou nous l\'envoyer en envoi suivi, avec le n° de commande dans le colis.');
    if (n === null) return;
    corps.note = n;
  } else if (statut === 'recu') {
    if (!confirm('Marquer le retour comme reçu à l\'atelier ? Le client est prévenu par e-mail.')) return;
  } else if (statut === 'close') {
    var res = prompt('Résolution (remboursé, échangé, réparé, renvoyé…) :', '');
    if (res === null) return;
    var note = prompt('Message au client (facultatif) :', res ? 'Résolution : ' + res + '.' : '');
    if (note === null) return;
    corps.resolution = res; corps.note = note;
  }
  try {
    var j = await livraisonApi(corps);
    d.reparation.sav.statut = statut;
    if (corps.note !== undefined) d.reparation.sav.note = corps.note;
    if (corps.resolution) d.reparation.sav.resolution = corps.resolution;
    paintDemandes();
    btqToast(j.mail ? '✉️ Retour « ' + BTQ_SAV_STATUTS[statut] + ' » : client prévenu par e-mail' : 'Retour mis à jour (e-mail non envoyé)');
  } catch (err) { alert('Retour : ' + err.message); }
}
async function btqPdfRetour(ref) {
  var d = trouverDemande(ref);
  try { var j = await livraisonApi({ action: 'pdf', ref: ref, sens: 'sav' }); ouvrirPdfBase64(j.pdf, 'retour-' + ((d && d.dossier) || 'etiquette') + '.pdf'); }
  catch (err) { alert('Sendcloud : ' + err.message); }
}
async function scCreerRetour(opt, poids, d) {
  $('sc-go').disabled = true;
  $('sc-go').textContent = 'Création…';
  $('sc-err').textContent = '';
  try {
    var e = await livraisonApi({ action: 'etiquetteRetour', ref: _scRef, code: opt.code, contrat: opt.contrat, poids: poids, note: $('sc-note').value.trim() });
    d.reparation.sav.statut = 'acceptee';
    d.reparation.sav.colis = e.colis;
    d.reparation.sav.suivi = e.suivi;
    d.reparation.sav.note = $('sc-note').value.trim();
    $('sc-modal').classList.remove('open');
    paintDemandes();
    btqToast(e.mail ? '✉️ Étiquette retour envoyée au client' : '⚠️ Étiquette créée, mais pas envoyée par e-mail : le client peut la télécharger depuis son espace');
    if (e.pdf) ouvrirPdfBase64(e.pdf, 'retour-' + (d.dossier || 'etiquette') + '.pdf');
  } catch (err) { $('sc-err').textContent = 'Sendcloud : ' + err.message; $('sc-go').disabled = false; }
  $('sc-go').textContent = 'Créer et envoyer au client';
}

// ── Onglet Boutique : commandes /boutique (leads source 'boutique'), stock, expéditions ──
var _btqFilter = 'actifs';
var _btqStockCharge = false;
function setBtqFilter(f) { _btqFilter = f; if (f === 'bord') _btqBord = null; paintBoutique(); }
function btqSavOuvert(d) { var s = (d.reparation || {}).sav; return !!s && ['demandee', 'acceptee', 'recu'].indexOf(s.statut) >= 0; }
function btqDansFiltre(d, f) {
  if (f === 'tous') return true;
  if (f === 'retours') return btqSavOuvert(d);
  var g = repGroupe(d);
  if (f === 'abandon') return g === 'abandon';
  if (g === 'abandon') return false;
  if (f === 'actifs') return g !== 'termines';
  return g === f;
}
function paintBoutique() {
  var el = $('btq-body');
  if (!el) return;
  var cmds = (_demandes || []).filter(estBoutique);
  ['actifs', 'atelier', 'recevoir', 'expedier', 'termines', 'abandon', 'retours'].forEach(function(f) {
    var c = $('bcount-' + f);
    if (c) c.textContent = cmds.filter(function(d){ return btqDansFiltre(d, f); }).length;
  });
  ['actifs', 'atelier', 'recevoir', 'expedier', 'termines', 'abandon', 'retours', 'stock', 'bord', 'pros'].forEach(function(f) {
    var b = $('bchip-' + f);
    if (b) b.classList.toggle('active', f === _btqFilter);
  });
  if (!_btqStock && db && !_btqStockCharge) {
    _btqStockCharge = true;
    db.collection('config').doc('boutique').get().then(function(x) { _btqStock = (x.exists && x.data().stock) || {}; paintBoutique(); }, function() { _btqStockCharge = false; });
  }
  var epuises = _btqStock ? Object.keys(_btqStock).filter(function(k){ return _btqStock[k] === 0; }).length : 0;
  if ($('bcount-stock')) $('bcount-stock').textContent = epuises ? epuises + ' épuisé' + (epuises > 1 ? 's' : '') : '';
  // Factures à 30 jours non réglées après l'échéance
  var auj = new Date().toISOString().slice(0, 10);
  var retards = cmds.filter(function(d){ var b = btqInfo(d), f = b.paiementMode === '30j' && btqFacture(b); return f && f.statut !== 'annulé' && f.ech < auj && docResteDu(f) > 0.005; }).length;
  if ($('bcount-pros')) $('bcount-pros').textContent = retards ? retards + ' en retard' : '';

  // Indicateurs : encaissé ce mois, commandes en cours, clonages à facturer
  var now = new Date(), mois = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  var payeesMois = cmds.filter(function(d){ var b = btqInfo(d); return b.paiement && String(b.payeLe || '').slice(0, 7) === mois; });
  var caMois = payeesMois.reduce(function(t, d){ return t + (Number(btqInfo(d).paiement.montant) || 0); }, 0);
  var enCours = cmds.filter(function(d){ return btqDansFiltre(d, 'actifs'); }).length;
  var aFacturer = cmds.filter(function(d){ return btqInfo(d).option === 'clonage' && repEtape(d) === 'prete'; }).length;
  var retoursATraiter = cmds.filter(function(d){ return ((d.reparation || {}).sav || {}).statut === 'demandee'; }).length;
  if ($('btq-kpis')) $('btq-kpis').innerHTML =
      '<div class="btq-kpi"><b>' + fmt(caMois) + '</b><span>encaissé ce mois (' + payeesMois.length + ' commande' + (payeesMois.length > 1 ? 's' : '') + ')</span></div>'
    + '<div class="btq-kpi"><b>' + enCours + '</b><span>commande' + (enCours > 1 ? 's' : '') + ' en cours</span></div>'
    + '<div class="btq-kpi' + (aFacturer ? ' warn' : '') + '"><b>' + aFacturer + '</b><span>clonage' + (aFacturer > 1 ? 's' : '') + ' prêt' + (aFacturer > 1 ? 's' : '') + ' à facturer</span></div>'
    + '<div class="btq-kpi' + (epuises ? ' warn' : '') + '"><b>' + (_btqStock ? epuises : '…') + '</b><span>référence' + (epuises > 1 ? 's' : '') + ' épuisée' + (epuises > 1 ? 's' : '') + '</span></div>'
    + '<div class="btq-kpi' + (retoursATraiter ? ' warn' : '') + '"><b>' + retoursATraiter + '</b><span>retour' + (retoursATraiter > 1 ? 's' : '') + ' à examiner</span></div>';

  var stock = _btqFilter === 'stock' || _btqFilter === 'bord' || _btqFilter === 'pros';
  if ($('btq-search-row')) $('btq-search-row').hidden = stock;
  el.hidden = stock;
  paintStockBoutique();
  paintBordBoutique();
  paintProsBoutique();
  if (stock) return;
  if (_demandesEtat === 'attente' && !cmds.length) { el.innerHTML = '<div class="rep-vide">Chargement…</div>'; return; }
  var q = ($('btq-search') && $('btq-search').value || '').trim().toLowerCase();
  var liste = cmds.filter(function(d){ return btqDansFiltre(d, q ? 'tous' : _btqFilter); });
  if (q) liste = liste.filter(function(d) {
    var r = d.reparation || {};
    return [d.dossier, d.nom, d.email, d.tel, r.boitierNom, r.ref, r.vin, d.marque, d.modele, r.societe, r.suiviColis, btqInfo(d).produitNom]
      .join(' ').toLowerCase().indexOf(q) >= 0;
  });
  if (!liste.length) {
    el.innerHTML = '<div class="rep-vide">' + (q ? 'Aucune commande ne correspond à « ' + escHtml(q) + ' ».'
      : _btqFilter === 'abandon' ? 'Aucun paiement abandonné.' : _btqFilter === 'retours' ? 'Aucun retour en cours.' : cmds.length ? 'Aucune commande ici. 👌' : 'Pas encore de commande sur la boutique.') + '</div>';
    return;
  }
  el.innerHTML = (_btqFilter === 'abandon' ? '<p class="btq-note" style="margin:0 0 10px">Commandes dont le paiement n\'a pas abouti : rien n\'a été encaissé ni facturé, le stock n\'a pas bougé. Vous pouvez relancer le client ou passer la commande en « Annulée ».</p>' : '')
    + liste.map(ligneReparation).join('');
  if (_demandeFocus && ongletCourant() === 'boutique') {
    var l = el.querySelector('[data-ref="' + _demandeFocus.replace(/"/g, '') + '"]');
    _demandeFocus = null;
    if (l) { l.classList.add('dem-focus'); try { l.scrollIntoView({ block: 'center' }); } catch(e) {} setTimeout(function(){ l.classList.remove('dem-focus'); }, 2400); }
  }
}

// ── Stock de la boutique (config/boutique.stock, lu par la fonction `reparation`) ──
// Vide = quantité non suivie (toujours commandable) ; 0 = épuisé (commande refusée,
// « Épuisé » sur le site) ; le webhook Stripe décompte 1 à chaque commande payée.
var _btqStock = null;
function paintStockBoutique() {
  var el = $('btq-stock');
  if (!el) return;
  el.hidden = _btqFilter !== 'stock' || !window.BOUTIQUE;
  if (el.hidden) return;
  if (!_btqStock) {
    el.innerHTML = '<div class="rep-vide">Chargement du stock…</div>';
    if (db) db.collection('config').doc('boutique').get().then(function(s) { _btqStock = (s.exists && s.data().stock) || {}; paintBoutique(); },
      function(e) { el.innerHTML = '<div class="rep-vide">Stock illisible : ' + escHtml(e.message) + '</div>'; });
    return;
  }
  el.innerHTML = '<p class="btq-note" style="margin:0 0 10px">Case vide = quantité non suivie (toujours commandable). 0 = épuisé : la fiche affiche « Épuisé » et la commande est refusée. Chaque commande payée retire 1 automatiquement.</p>'
    + '<div class="btq-stock-liste">' + window.BOUTIQUE.PRODUITS.map(function(p) {
      var q = _btqStock[p.slug];
      var etat = q == null ? 'non suivi' : q === 0 ? 'épuisé' : q + ' en stock';
      return '<div class="btq-st' + (q === 0 ? ' is-out' : '') + '">'
        + '<img src="' + escHtml(p.image) + '-600.webp" alt="" loading="lazy" width="56" height="56"/>'
        + '<div class="btq-st-nom"><b>' + escHtml(p.marque + ' ' + p.famille) + '</b><small>Dans l\'état ' + fmt(p.prixEtat) + ' · vierge ' + fmt(p.prixVierge) + ' · <a href="/boutique/' + escHtml(p.slug) + '" target="_blank" rel="noopener">fiche ↗</a></small><small class="btq-st-etat">' + etat + '</small></div>'
        + '<div class="btq-st-qte">'
          + '<button type="button" class="btn-s btn-sm" aria-label="Retirer 1" onclick="stockBoutiquePas(\'' + p.slug + '\', -1)">−</button>'
          + '<input type="number" min="0" step="1" inputmode="numeric" placeholder="—" aria-label="Stock ' + escHtml(p.famille) + '" value="' + (q == null ? '' : escHtml(String(q))) + '" onchange="majStockBoutique(\'' + p.slug + '\', this.value)"/>'
          + '<button type="button" class="btn-s btn-sm" aria-label="Ajouter 1" onclick="stockBoutiquePas(\'' + p.slug + '\', 1)">+</button>'
        + '</div></div>';
    }).join('') + '</div>';
  return;
}
function stockBoutiquePas(slug, delta) {
  var q = _btqStock && _btqStock[slug];
  majStockBoutique(slug, Math.max(0, (q == null ? 0 : q) + delta));
}
function majStockBoutique(slug, val) {
  if (!db) return;
  var v = String(val).trim();
  var maj = {};
  maj['stock.' + slug] = v === '' ? firebase.firestore.FieldValue.delete() : Math.max(0, parseInt(v, 10) || 0);
  db.collection('config').doc('boutique').set({ stock: {} }, { merge: true })
    .then(function() { return db.collection('config').doc('boutique').update(maj); })
    .then(function() { if (v === '') delete _btqStock[slug]; else _btqStock[slug] = maj['stock.' + slug]; paintBoutique(); })
    .catch(function(e) { alert('Stock non enregistré : ' + e.message); });
}

// ── Comptes pro de la boutique : paiement à 30 jours (config/boutique.comptes30j) ──
// { <compteId>: { plafondHT, depuis, societe } }, lu par la fonction `reparation` à la
// commande. compteId = sha256(e-mail en minuscules)[0..32], comme dans compte.js.
var _btqPro30 = null;
var _compteIds = {};
function btqFacture(b) { return b && b.factureId ? loadDocs().filter(function(x){ return String(x.id) === String(b.factureId); })[0] : null; }
function btqReglement30j(b) {
  var f = btqFacture(b);
  if (!f) return 'à 30 jours, facture non trouvée';
  var reste = docResteDu(f);
  var retard = reste > 0.005 && f.ech && f.ech < new Date().toISOString().slice(0, 10);
  return 'à 30 jours — ' + (f.num || '') + ', ' + (reste > 0.005 ? 'reste ' + fmt(reste) + ' TTC, échéance ' + new Date(f.ech + 'T12:00:00').toLocaleDateString('fr-FR') + (retard ? ' ⚠️ EN RETARD' : '') : 'réglée ✓');
}
function idComptePro(d) {
  if (d.compteId) return Promise.resolve(d.compteId);
  var email = String((d.pro && d.pro.email) || d.email || '').trim().toLowerCase();
  if (!email || !window.crypto || !crypto.subtle) return Promise.resolve('');
  if (_compteIds[email]) return Promise.resolve(_compteIds[email]);
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)).then(function(h) {
    var hex = Array.prototype.map.call(new Uint8Array(h), function(b){ return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, 32);
    _compteIds[email] = hex;
    return hex;
  });
}
// Encours HT d'un compte : reste dû (ramené au HT) des factures de ses commandes à 30 jours.
function btqEncoursHT(compteId) {
  return (_demandes || []).filter(function(d){ var b = btqInfo(d); return estBoutique(d) && b.paiementMode === '30j' && (d.reparation || {}).compteId === compteId; })
    .reduce(function(t, d) { var f = btqFacture(btqInfo(d)); return t + (f && f.statut !== 'annulé' ? docResteDu(f) / 1.2 : 0); }, 0);
}
function paintProsBoutique() {
  var el = $('btq-pros');
  if (!el) return;
  el.hidden = _btqFilter !== 'pros';
  if (el.hidden) return;
  if (!_btqPro30) {
    el.innerHTML = '<div class="rep-vide">Chargement…</div>';
    if (db) db.collection('config').doc('boutique').get().then(function(x) { _btqPro30 = (x.exists && x.data().comptes30j) || {}; paintBoutique(); },
      function(e) { el.innerHTML = '<div class="rep-vide">Réglages illisibles : ' + escHtml(e.message) + '</div>'; });
    return;
  }
  var pros = (_demandes || []).filter(function(d){ return d.source === 'compte-pro'; });
  var plafondDefaut = window.BOUTIQUE ? window.BOUTIQUE.CONFIG.PLAFOND_ENCOURS_HT : 1500;
  if (!pros.length) { el.innerHTML = '<div class="rep-vide">Aucun compte pro ouvert pour l\'instant.</div>'; return; }
  Promise.all(pros.map(idComptePro)).then(function(ids) {
    el.innerHTML = '<p class="btq-note" style="margin:0 0 10px">Les comptes pro ont tous le tarif revendeur (−' + (window.BOUTIQUE ? window.BOUTIQUE.CONFIG.REMISE_PRO : 10) + ' % HT). Cochez « 30 jours » pour un garage de confiance : il pourra commander sur facture, payable à 30 jours, tant que ses factures non réglées restent sous son plafond (HT).</p>'
      + pros.map(function(d, i) {
        var id = ids[i], p = d.pro || {}, reg = id && _btqPro30[id];
        var enc = id ? btqEncoursHT(id) : 0;
        var plafond = reg && Number(reg.plafondHT) > 0 ? Number(reg.plafondHT) : plafondDefaut;
        return '<div class="btq-st">'
          + '<div class="btq-st-nom"><b>' + escHtml(p.societe || d.nom || '—') + '</b><small>' + escHtml([d.nom, p.siret && 'SIRET ' + p.siret, d.ville].filter(Boolean).join(' · ')) + '</small>'
          + '<small class="btq-st-etat">' + (reg ? 'Encours ' + fmt(enc) + ' HT / ' + fmt(plafond) + ' HT' + (enc > plafond ? ' ⚠️' : '') : 'Paiement par carte uniquement') + '</small></div>'
          + '<div class="btq-st-qte">'
            + '<label style="display:flex;gap:6px;align-items:center;font-size:.85rem;white-space:nowrap"><input type="checkbox"' + (reg ? ' checked' : '') + (id ? '' : ' disabled') + ' onchange="majPro30j(\'' + id + '\', this.checked ? (this.closest(\'.btq-st\').querySelector(\'input[type=number]\').value || ' + plafondDefaut + ') : null, \'' + escHtml(String(p.societe || d.nom || '').replace(/['\\]/g, ' ')) + '\')"/> 30 jours</label>'
            + '<input type="number" min="0" step="100" inputmode="numeric" aria-label="Plafond HT" title="Plafond d\'encours HT" value="' + plafond + '"' + (reg ? '' : ' disabled') + ' onchange="majPro30j(\'' + id + '\', this.value, \'' + escHtml(String(p.societe || d.nom || '').replace(/['\\]/g, ' ')) + '\')"/>'
          + '</div></div>';
      }).join('');
  });
}
function majPro30j(id, plafond, societe) {
  if (!db || !id) return;
  var maj = {};
  maj['comptes30j.' + id] = plafond == null ? firebase.firestore.FieldValue.delete()
    : { plafondHT: Math.max(0, parseInt(plafond, 10) || 0), societe: societe || '', depuis: (_btqPro30[id] && _btqPro30[id].depuis) || new Date().toISOString() };
  db.collection('config').doc('boutique').set({ comptes30j: {} }, { merge: true })
    .then(function() { return db.collection('config').doc('boutique').update(maj); })
    .then(function() { if (plafond == null) delete _btqPro30[id]; else _btqPro30[id] = maj['comptes30j.' + id]; paintBoutique(); })
    .catch(function(e) { alert('Réglage non enregistré : ' + e.message); });
}

// ── Tableau de bord de la boutique : CA, marge par référence, délais ──
// Toutes les commandes boutique sont relues (pas seulement les 200 dernières
// demandes) ; le prix d'achat moyen par référence vit dans
// config/boutique.achat = { <slug>: € } — jamais lu par le site public
// (lireStock côté serveur ne prend que `stock`).
var _btqPeriode = 'mois';
var _btqBord = null;          // { cmds: [...], achat: {slug: €} } ou null = à charger
var _btqBordCharge = false;
function setBtqPeriode(p) { _btqPeriode = p; paintBoutique(); }
function chargerBordBoutique() {
  if (!db || _btqBordCharge) return;
  _btqBordCharge = true;
  Promise.all([
    db.collection('leads').where('source', '==', 'boutique').get(),
    db.collection('config').doc('boutique').get()
  ]).then(function(r) {
    var cmds = [];
    r[0].forEach(function(x){ cmds.push(normaliserDemande(x.id, x.data(), 'leads')); });
    var cfg = r[1].exists ? r[1].data() : {};
    _btqStock = cfg.stock || {};
    _btqBord = { cmds: cmds, achat: cfg.achat || {} };
    _btqBordCharge = false;
    paintBoutique();
  }, function(e) {
    _btqBordCharge = false;
    if ($('btq-bord')) $('btq-bord').innerHTML = '<div class="rep-vide">Tableau de bord illisible : ' + escHtml(e.message) + '</div>';
  });
}

// Début de la période (ISO) ; '' = depuis toujours.
function btqDebutPeriode(p, now) {
  now = now || new Date();
  var y = now.getFullYear(), m = now.getMonth();
  var d = p === 'mois' ? new Date(y, m, 1) : p === 'trim' ? new Date(y, m - 2, 1) : p === 'an' ? new Date(y, m - 11, 1) : p === 'annee' ? new Date(y, 0, 1) : null;
  return d ? d.toISOString() : '';
}

// Date d'une étape (première fois qu'elle est atteinte) ; 'payee' retombe sur payeLe.
function btqDateEtape(d, k, derniere) {
  var l = (d.etapes || []).filter(function(e){ return e && e.etape === k && e.at; }).map(function(e){ return e.at; }).sort();
  if (!l.length && k === 'payee') return (btqInfo(d).payeLe) || null;
  return l.length ? (derniere ? l[l.length - 1] : l[0]) : null;
}
function btqDelai(d, de, a) {
  var t0 = btqDateEtape(d, de), t1 = btqDateEtape(d, a, true);
  if (!t0 || !t1) return null;
  var j = (new Date(t1) - new Date(t0)) / 86400000;
  return j >= 0 ? j : null;
}

// Calcul pur (testable) : cmds = commandes normalisées, docs = factures de la
// gestion, achat = { slug: prix d'achat }, debut = ISO ('' = tout).
function statsBoutique(cmds, docs, achat, debut) {
  var TVA = 1.2;
  var r2 = function(n){ return Math.round(n * 100) / 100; };
  var dansPeriode = function(iso){ return !!iso && (!debut || String(iso) >= debut); };
  var payees = cmds.filter(function(d){ var b = btqInfo(d); return b.paiement && dansPeriode(b.payeLe); });
  var annulees = payees.filter(function(d){ return repEtape(d) === 'annulee'; });
  var ventes = payees.filter(function(d){ return repEtape(d) !== 'annulee'; });
  var creees = cmds.filter(function(d){ return d.quand && dansPeriode(d.quand.toISOString ? d.quand.toISOString() : d.quand); });
  var abandons = creees.filter(function(d){ return repEtape(d) === 'attente_paiement'; }).length;

  // Factures de clonage : celles liées à la commande, hors facture du calculateur.
  var clonageDe = function(d) {
    var ref = 'leads:' + d.id;
    return (docs || []).filter(function(f){ return f.type === 'facture' && f.demandeRef === ref && f.source !== 'boutique' && f.statut !== 'annulé'; });
  };

  var parRef = {};
  var tot = { ttc: 0, ht: 0, clonageHT: 0, clonageTTC: 0, cout: 0, margeHT: 0, htAvecAchat: 0, sansAchat: 0, n: ventes.length };
  ventes.forEach(function(d) {
    var b = btqInfo(d), prix = b.prix || {};
    var calcTTC = Number(prix.calculateur) || 0, livTTC = Number(prix.livraison) || 0;
    var encTTC = Number(b.paiement.montant) || (calcTTC + livTTC);
    var clTTC = 0, clHT = 0;
    clonageDe(d).forEach(function(f){
      var enc = docEncaisse(f);
      clTTC += enc;
      clHT += f.ttc ? enc * (f.ht || 0) / f.ttc : enc / TVA;
    });
    var ht = encTTC / TVA + clHT;
    var slug = b.produit || '?';
    var a = achat && achat[slug] != null && achat[slug] !== '' ? Number(achat[slug]) : null;
    var x = parRef[slug] || (parRef[slug] = { slug: slug, nom: b.produitNom || slug, n: 0, etat: 0, clonage: 0, vierge: 0, ttc: 0, ht: 0, clonageHT: 0, achat: a, cout: 0, marge: 0 });
    x.n++; x[b.option === 'clonage' ? 'clonage' : b.option === 'vierge' ? 'vierge' : 'etat']++;
    x.ttc += encTTC + clTTC; x.ht += ht; x.clonageHT += clHT;
    tot.ttc += encTTC + clTTC; tot.ht += ht; tot.clonageHT += clHT; tot.clonageTTC += clTTC;
    if (a != null) { x.cout += a; x.marge += ht - a; tot.cout += a; tot.margeHT += ht - a; tot.htAvecAchat += ht; }
    else tot.sansAchat++;
  });
  var refs = Object.keys(parRef).map(function(k){
    var x = parRef[k];
    ['ttc', 'ht', 'clonageHT', 'cout', 'marge'].forEach(function(c){ x[c] = r2(x[c]); });
    x.tauxMarge = x.achat != null && x.ht ? x.marge / x.ht : null;
    return x;
  }).sort(function(a, b){ return b.ht - a.ht; });
  ['ttc', 'ht', 'clonageHT', 'clonageTTC', 'cout', 'margeHT', 'htAvecAchat'].forEach(function(c){ tot[c] = r2(tot[c]); });
  tot.tauxMarge = tot.htAvecAchat ? tot.margeHT / tot.htAvecAchat : null;
  tot.panier = ventes.length ? r2(tot.ttc / ventes.length) : 0;

  // Délais moyens (jours calendaires), sur les commandes payées de la période.
  var moy = function(liste, de, a) {
    var v = liste.map(function(d){ return btqDelai(d, de, a); }).filter(function(j){ return j != null; });
    return { n: v.length, j: v.length ? v.reduce(function(s, j){ return s + j; }, 0) / v.length : null };
  };
  var simples = ventes.filter(function(d){ return btqInfo(d).option !== 'clonage'; });
  var clonages = ventes.filter(function(d){ return btqInfo(d).option === 'clonage'; });
  var delais = [
    { t: 'Dans l\'état / vierge : paiement → expédition', s: 'Délai annoncé : 48 h ouvrées', v: moy(simples, 'payee', 'expediee') },
    { t: 'Clonage : paiement → original reçu', s: 'Côté client (envoi de son calculateur)', v: moy(clonages, 'payee', 'recue') },
    { t: 'Clonage : original reçu → clone prêt', s: 'Côté atelier — annoncé 24 à 48 h ouvrées', v: moy(clonages, 'recue', 'prete') },
    { t: 'Clonage : clone prêt → expédition', s: 'Attente du règlement du clonage compris', v: moy(clonages, 'prete', 'expediee') },
    { t: 'Clonage : paiement → expédition', s: 'Délai total vu par le client', v: moy(clonages, 'payee', 'expediee') }
  ];
  return { tot: tot, refs: refs, delais: delais, annulees: annulees.length, abandons: abandons, creees: creees.length };
}

function fmtJours(j) {
  if (j == null) return '—';
  if (j < 1) return Math.max(1, Math.round(j * 24)) + ' h';
  return (Math.round(j * 10) / 10).toString().replace('.', ',') + ' j';
}

function paintBordBoutique() {
  var el = $('btq-bord');
  if (!el) return;
  el.hidden = _btqFilter !== 'bord';
  if (el.hidden) return;
  if (!_btqBord) { el.innerHTML = '<div class="rep-vide">Chargement du tableau de bord…</div>'; chargerBordBoutique(); return; }
  var achat = _btqBord.achat;
  var s = statsBoutique(_btqBord.cmds, loadDocs(), achat, btqDebutPeriode(_btqPeriode));
  var t = s.tot;
  var pct = function(x){ return x == null ? '—' : Math.round(x * 100) + ' %'; };
  var periodes = [['mois', 'Ce mois'], ['trim', '3 mois'], ['an', '12 mois'], ['annee', 'Année ' + new Date().getFullYear()], ['tout', 'Tout']];
  var html = '<div class="btq-periodes">' + periodes.map(function(p){
      return '<button type="button" class="filter-chip' + (p[0] === _btqPeriode ? ' active' : '') + '" onclick="setBtqPeriode(\'' + p[0] + '\')">' + p[1] + '</button>';
    }).join('') + '<button type="button" class="btn-s btn-sm" style="margin-left:auto" onclick="_btqBord=null;paintBoutique()">↻ Recalculer</button></div>'
    + '<div class="btq-kpis">'
      + '<div class="btq-kpi"><b>' + fmt(t.ttc) + '</b><span>CA encaissé TTC · ' + fmt(t.ht) + ' HT</span></div>'
      + '<div class="btq-kpi' + (t.sansAchat ? ' warn' : '') + '"><b>' + (t.htAvecAchat ? fmt(t.margeHT) : '—') + '</b><span>marge HT ' + pct(t.tauxMarge) + (t.sansAchat ? ' · ' + t.sansAchat + ' vente' + (t.sansAchat > 1 ? 's' : '') + ' sans prix d\'achat' : '') + '</span></div>'
      + '<div class="btq-kpi"><b>' + t.n + '</b><span>vente' + (t.n > 1 ? 's' : '') + ' · panier moyen ' + fmt(t.panier) + '</span></div>'
      + '<div class="btq-kpi' + (s.annulees ? ' warn' : '') + '"><b>' + fmt(t.clonageHT) + '</b><span>dont clonages HT' + (s.annulees ? ' · ' + s.annulees + ' annulée' + (s.annulees > 1 ? 's' : '') + ' après paiement (hors CA)' : '') + '</span></div>'
    + '</div>'
    + (s.creees ? '<p class="btq-note" style="margin:0 0 12px">' + s.creees + ' commande' + (s.creees > 1 ? 's' : '') + ' créée' + (s.creees > 1 ? 's' : '') + ' sur la période, dont ' + s.abandons + ' paiement' + (s.abandons > 1 ? 's' : '') + ' abandonné' + (s.abandons > 1 ? 's' : '') + ' (' + Math.round(s.abandons / s.creees * 100) + ' %).</p>' : '');

  // Marge par référence : toutes les références du catalogue, vendues ou non,
  // pour pouvoir saisir le prix d'achat dès la réception du stock.
  var vendues = {};
  s.refs.forEach(function(x){ vendues[x.slug] = x; });
  var lignes = (window.BOUTIQUE ? window.BOUTIQUE.PRODUITS : []).map(function(p){
    if (vendues[p.slug]) { vendues[p.slug].nom = p.marque + ' ' + p.famille; return vendues[p.slug]; }
    return { slug: p.slug, nom: p.marque + ' ' + p.famille, n: 0, etat: 0, clonage: 0, vierge: 0, ht: 0, achat: achat[p.slug] != null ? Number(achat[p.slug]) : null, cout: 0, marge: 0, tauxMarge: null };
  });
  s.refs.forEach(function(x){ if (!lignes.some(function(l){ return l.slug === x.slug; })) lignes.push(x); });
  lignes.sort(function(a, b){ return (b.ht - a.ht) || a.nom.localeCompare(b.nom); });
  html += '<h3 class="btq-h">Marge par référence</h3>'
    + '<p class="btq-note" style="margin:0 0 8px">Prix d\'achat = ce que vous coûte en moyenne un calculateur de cette référence (achat + port d\'achat). La marge compare ce coût au CA HT encaissé (calculateur, envoi et clonage). Les frais d\'envoi Sendcloud ne sont pas déduits.</p>'
    + '<div class="btq-table-wrap"><table class="btq-table"><thead><tr><th>Référence</th><th>Vendus</th><th>CA HT</th><th>Prix d\'achat</th><th>Coût</th><th>Marge HT</th><th>%</th></tr></thead><tbody>'
    + lignes.map(function(x){
      var detail = [x.etat && x.etat + ' état', x.clonage && x.clonage + ' clonage', x.vierge && x.vierge + ' vierge'].filter(Boolean).join(' · ');
      return '<tr' + (x.n ? '' : ' class="is-muted"') + '><td><b>' + escHtml(x.nom) + '</b>' + (detail ? '<small>' + escHtml(detail) + '</small>' : '') + '</td>'
        + '<td>' + x.n + '</td><td>' + (x.n ? fmt(x.ht) : '—') + '</td>'
        + '<td><input type="number" min="0" step="1" inputmode="decimal" placeholder="—" aria-label="Prix d\'achat ' + escHtml(x.nom) + '" value="' + (x.achat == null ? '' : escHtml(String(x.achat))) + '" onchange="majAchatBoutique(\'' + escHtml(x.slug) + '\', this.value)"/> €</td>'
        + '<td>' + (x.n && x.achat != null ? fmt(x.cout) : '—') + '</td>'
        + '<td class="' + (x.n && x.achat != null ? (x.marge >= 0 ? 'pos' : 'neg') : '') + '">' + (x.n && x.achat != null ? fmt(x.marge) : '—') + '</td>'
        + '<td>' + (x.n ? pct(x.tauxMarge) : '—') + '</td></tr>';
    }).join('')
    + '</tbody><tfoot><tr><td>Total</td><td>' + t.n + '</td><td>' + fmt(t.ht) + '</td><td></td><td>' + fmt(t.cout) + '</td><td class="' + (t.margeHT >= 0 ? 'pos' : 'neg') + '">' + (t.htAvecAchat ? fmt(t.margeHT) : '—') + '</td><td>' + pct(t.tauxMarge) + '</td></tr></tfoot></table></div>';

  html += '<h3 class="btq-h">Délais moyens de traitement</h3>'
    + '<p class="btq-note" style="margin:0 0 8px">Jours calendaires, mesurés sur les dates de changement d\'étape des commandes payées de la période.</p>'
    + '<div class="btq-delais">' + s.delais.map(function(x){
      return '<div class="btq-kpi"><b>' + fmtJours(x.v.j) + '</b><span>' + escHtml(x.t) + '</span><small>' + escHtml(x.s) + ' · ' + x.v.n + ' commande' + (x.v.n > 1 ? 's' : '') + '</small></div>';
    }).join('') + '</div>';
  el.innerHTML = html;
}

function majAchatBoutique(slug, val) {
  if (!db || !_btqBord) return;
  var v = String(val).trim().replace(',', '.');
  var n = v === '' ? null : Math.max(0, Math.round((parseFloat(v) || 0) * 100) / 100);
  var maj = {};
  maj['achat.' + slug] = n == null ? firebase.firestore.FieldValue.delete() : n;
  db.collection('config').doc('boutique').set({ achat: {} }, { merge: true })
    .then(function() { return db.collection('config').doc('boutique').update(maj); })
    .then(function() { if (n == null) delete _btqBord.achat[slug]; else _btqBord.achat[slug] = n; paintBoutique(); })
    .catch(function(e) { alert('Prix d\'achat non enregistré : ' + e.message); });
}

// ══════════════════════════════════════════════════════════════
//  COMPTES CLIENTS — espace client /reparation/compte (Firestore
//  `comptesClients`, lisible seulement côté serveur : fonction
//  `comptes-clients`). Liste sous le filtre « 👤 Comptes clients »
//  de l'onglet Réparations, fiche en fenêtre : dossiers, devis et
//  factures liés, coordonnées modifiables, mot de passe, suspension.
// ══════════════════════════════════════════════════════════════
var _comptes = null, _comptesCharge = false, _comptesErreur = '';
var _ccId = null, _ccData = null;

async function comptesApi(corps) {
  var res = await authedFetch('/.netlify/functions/comptes-clients', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  var j = {};
  try { j = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
  return j;
}

async function chargerComptes() {
  _comptesCharge = true; _comptesErreur = '';
  if (_repFilter === 'comptes') paintReparations();
  try { _comptes = (await comptesApi({ action: 'liste' })).comptes || []; }
  catch (e) { _comptesErreur = e.message; }
  _comptesCharge = false;
  paintReparations();
}

function ccNom(c) { return [c.prenom, c.nom].filter(Boolean).join(' ') || c.email; }
function ccDate(s) { return s ? new Date(s).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : ''; }
// Ouverture de compte pro encore « nouvelle » dans les demandes (lead 'compte-pro').
function ccLeadsPro(email) {
  email = String(email || '').toLowerCase();
  return (_demandes || []).filter(function(d){ return d.source === 'compte-pro' && d.statut === 'nouveau' && String(d.email).toLowerCase() === email; });
}

function paintComptes(el, q) {
  var bar = '<div class="cc-bar"><span>' + (_comptes ? _comptes.length + ' compte' + (_comptes.length > 1 ? 's' : '') + ' ouverts sur l\'espace client' : '') + '</span>'
    + '<span class="cc-bar-act">' + (_comptes ? '<button class="btn-p btn-sm" onclick="ccNouveau()">＋ Créer un compte</button>' : '')
    + '<button class="btn-s btn-sm" onclick="chargerComptes()"' + (_comptesCharge ? ' disabled' : '') + '>↻ Actualiser</button></span></div>';
  if (_comptesErreur) { el.innerHTML = bar + '<div class="rep-vide" style="color:var(--red)">Comptes clients : ' + escHtml(_comptesErreur) + '</div>'; return; }
  if (!_comptes) { el.innerHTML = '<div class="rep-vide">Chargement des comptes…</div>'; return; }
  var liste = _comptes.filter(function(c) {
    return !q || [c.email, c.prenom, c.nom, c.societe, c.siret, c.tel, c.ville, c.cp].join(' ').toLowerCase().indexOf(q) >= 0;
  });
  if (!liste.length) { el.innerHTML = bar + '<div class="rep-vide">' + (q ? 'Aucun compte ne correspond à « ' + escHtml(q) + ' ».' : 'Aucun compte client pour l\'instant.') + '</div>'; return; }
  el.innerHTML = bar + liste.map(function(c) {
    var nouveau = ccLeadsPro(c.email).length > 0;
    return '<div class="rep-ligne cc-ligne' + (nouveau ? ' is-new' : '') + (c.bloque ? ' is-annulee' : '') + '" onclick="ouvrirCompte(\'' + escHtml(c.id) + '\')">'
      + '<div class="rep-top">'
        + '<div class="rep-id">' + (c.type === 'pro' ? '<span class="rep-tag pro">Pro</span>' : '<span class="rep-tag">Particulier</span>')
          + (nouveau ? '<span class="rep-tag new">Nouveau</span>' : '') + (c.bloque ? '<span class="rep-tag wait">Suspendu</span>' : ccTagInvite(c))
          + '<span class="rep-date">depuis le ' + escHtml(ccDate(c.creeLe)) + '</span></div>'
        + '<div class="rep-main"><div class="rep-boitier">' + escHtml(c.type === 'pro' && c.societe ? c.societe : ccNom(c)) + '</div>'
          + '<div class="rep-sub">' + escHtml([c.type === 'pro' && c.societe ? ccNom(c) : '', c.email, c.tel, [c.cp, c.ville].filter(Boolean).join(' ')].filter(Boolean).join(' · ')) + '</div></div>'
        + '<div class="cc-stat"><b>' + c.dossiers + '</b> dossier' + (c.dossiers > 1 ? 's' : '') + (c.enCours ? '<small>' + c.enCours + ' en cours</small>' : '') + '</div>'
        + '<div class="rep-go"><button class="btn-s btn-sm">Ouvrir la fiche</button></div>'
      + '</div></div>';
  }).join('');
}

// ── Créer un compte pour un client du carnet ────────────────────────────
// 1. choix du client dans le carnet, 2. coordonnées préremplies à compléter,
// 3. le client reçoit une invitation et choisit lui-même son mot de passe.
function ccTagInvite(c) {
  if (!c.mdpAChoisir) return '';
  return '<span class="rep-tag wait">' + (c.inviteLe ? 'Invité le ' + escHtml(ccDate(c.inviteLe)) : 'Invitation à envoyer') + '</span>';
}
function ccCompteDuClient(cl) {
  var email = String(cl.email || '').trim().toLowerCase();
  return (_comptes || []).filter(function(c){ return (c.carnetId && c.carnetId === String(cl.id)) || (email && c.email === email); })[0];
}
function ccClientDuCompte(c) {
  var clients = loadClients();
  return clients.filter(function(x){ return c.carnetId && String(x.id) === c.carnetId; })[0]
    || clients.filter(function(x){ return x.email && String(x.email).trim().toLowerCase() === String(c.email).toLowerCase(); })[0];
}

// mode 'compte' : ouvrir un compte. mode 'demande' : saisir une demande de réparation
// au nom d'un client (son compte est d'abord ouvert s'il n'en a pas).
var _ccMode = 'compte', _ccDem = null;
async function ccNouveau(mode) {
  _ccMode = mode || 'compte';
  _ccId = null; _ccData = null; _ccDem = null;
  var dem = _ccMode === 'demande';
  ccModal().classList.add('open');
  $('cc-contenu').innerHTML = '<div class="cc-tete"><div class="rdv-box-title" id="cc-titre" style="margin:0">' + (dem ? 'Nouvelle demande de réparation' : 'Créer un compte client') + '</div>'
    + '<p class="btq-note">' + (dem ? 'Pour quel client ? S\'il n\'a pas encore de compte, vous l\'ouvrez à l\'étape suivante.' : 'Choisissez un client de votre carnet.') + '</p></div>'
    + '<div class="fr"><input id="cc-cherche" type="search" aria-label="Rechercher un client" placeholder="Nom, téléphone, e-mail, ville, immatriculation…" autocomplete="off" oninput="ccNouveauListe()"/></div>'
    + '<div class="cc-liste cc-choix" id="cc-choix"><div class="cc-vide">Chargement des comptes…</div></div>';
  $('cc-cherche').focus();
  if (!_comptes) {
    await chargerComptes();
    if (!$('cc-choix')) return;
    if (!_comptes) { $('cc-choix').innerHTML = '<div class="cc-vide" style="color:var(--red)">Comptes clients illisibles : ' + escHtml(_comptesErreur || 'réessayez') + '</div>'; return; }
  }
  ccNouveauListe();
}

function ccNouveauListe() {
  var el = $('cc-choix'); if (!el || !_comptes) return;
  var dem = _ccMode === 'demande';
  var q = normCodageStr($('cc-cherche').value), vus = {};
  var lignes = loadClients().map(function(cl) {
    var vehs = (cl.vehs || []).map(function(v){ return [v.vm, v.vmo, v.vim].join(' '); }).join(' ');
    var compte = ccCompteDuClient(cl);
    if (compte) vus[compte.id] = true;
    return { nom: cl.nom || '—', pro: cl.type === 'pro', infos: [cl.email || 'pas d\'e-mail', cl.tel, cl.ville], compte: compte, id: String(cl.id),
      cherche: [cl.nom, cl.tel, cl.email, cl.ville, cl.siret, cl.vm, cl.vmo, cl.vim, vehs, compte ? compte.nom + ' ' + compte.societe : ''].join(' ') };
  });
  // Comptes ouverts en ligne par des clients absents du carnet.
  if (dem) _comptes.forEach(function(c) {
    if (vus[c.id]) return;
    lignes.push({ nom: c.type === 'pro' && c.societe ? c.societe : ccNom(c), pro: c.type === 'pro', infos: [c.email, c.tel, c.ville], compte: c,
      cherche: [c.nom, c.prenom, c.societe, c.email, c.tel, c.ville, c.siret].join(' ') });
  });
  lignes = lignes.filter(function(l){ return !q || normCodageStr(l.cherche).indexOf(q) >= 0; })
    .sort(function(a, b){ return String(a.nom).localeCompare(String(b.nom), 'fr'); });
  if (!lignes.length) { el.innerHTML = '<div class="cc-vide">' + (q ? 'Aucun client ne correspond.' : 'Le carnet clients est vide.') + '</div>'; return; }
  el.innerHTML = lignes.map(function(l) {
    var clic = l.compte ? (dem && !l.compte.bloque ? 'ccDemandeForm' : 'ouvrirCompte') + '(\'' + escHtml(l.compte.id) + '\')' : 'ccNouveauForm(\'' + escHtml(l.id) + '\')';
    var fin = l.compte && l.compte.bloque ? '<span class="rep-tag wait">Suspendu</span>'
      : dem ? (l.compte ? '<span class="cc-fleche" aria-hidden="true">→</span>' : '<span class="rep-tag">Compte à ouvrir</span>')
      : (l.compte ? '<span class="rep-tag ok">A déjà un compte</span>' : '<span class="cc-fleche" aria-hidden="true">→</span>');
    return '<button type="button" class="cc-client" onclick="' + clic + '">'
      + '<span><b>' + escHtml(l.nom) + '</b>' + (l.pro ? ' <span class="rep-tag pro">Pro</span>' : '')
      + '<small>' + escHtml(l.infos.filter(Boolean).join(' · ')) + '</small></span>' + fin + '</button>';
  }).join('');
}

// ── Demande de réparation saisie par l'atelier (même dossier que /reparation/demande) ──
function ccBoitier() { var r = window.REPARATION; return r ? r.trouver($('cd-boitier').value) : null; }

function ccDemandeForm(compteId) {
  var c = (_comptes || []).concat(_ccData ? [_ccData.compte] : []).filter(function(x){ return x.id === compteId; })[0];
  if (!c) return;
  var REP = window.REPARATION;
  if (!REP) { alert('Le catalogue des réparations n\'est pas chargé. Rechargez la page.'); return; }
  _ccMode = 'demande'; _ccId = null; _ccData = null;
  var cl = ccClientDuCompte(c);
  var vehs = cl ? (cl.vehs && cl.vehs.length ? cl.vehs : cl.vm ? [cl] : []) : [];
  _ccDem = { compte: c, vehs: vehs };
  var champ = function(id, label, attrs) { return '<div class="fr"><label for="cd-' + id + '">' + label + '</label><input id="cd-' + id + '" autocomplete="off"' + (attrs || '') + '/></div>'; };
  var options = Object.keys(REP.CATEGORIES).map(function(k) {
    var l = REP.BOITIERS.filter(function(b){ return b.categorie === k; });
    return l.length ? '<optgroup label="' + escHtml(REP.CATEGORIES[k].nom) + '">' + l.map(function(b){ return '<option value="' + escHtml(b.slug) + '">' + escHtml(b.nom) + '</option>'; }).join('') + '</optgroup>' : '';
  }).join('');
  $('cc-contenu').innerHTML = '<div class="cc-tete"><div class="rdv-box-title" id="cc-titre" style="margin:0">Nouvelle demande de réparation</div>'
      + '<p class="btq-note">Pour <b>' + escHtml(c.type === 'pro' && c.societe ? c.societe : ccNom(c)) + '</b> · ' + escHtml(c.email) + (c.type === 'pro' ? ' · tarif pro' : '') + '</p></div>'
    + '<div class="rep-h">Boîtier</div>'
    + '<div class="cc-grille">'
      + '<div class="fr"><label for="cd-boitier">Boîtier à réparer *</label><select id="cd-boitier" onchange="ccBoitierChange()"><option value="">Choisir…</option>' + options + '<option value="autre">Autre boîtier, à identifier</option></select></div>'
      + champ('ref', 'Référence de l\'étiquette', ' maxlength="80"')
    + '</div><p class="cc-prix" id="cd-prix" hidden></p>'
    + '<div class="rep-h">Véhicule</div>'
    + '<div class="cc-grille">'
      + (vehs.length ? '<div class="fr cc-large"><label for="cd-veh">Véhicule du carnet</label><select id="cd-veh" onchange="ccVehChange()">'
        + vehs.map(function(v, i){ return '<option value="' + i + '">' + escHtml([v.vm, v.vmo, v.van && '(' + v.van + ')', v.vim].filter(Boolean).join(' ') || 'Véhicule ' + (i + 1)) + '</option>'; }).join('')
        + '<option value="">Autre véhicule</option></select></div>' : '')
      + champ('marque', 'Marque *', ' maxlength="60"') + champ('modele', 'Modèle *', ' maxlength="80"')
      + champ('annee', 'Année', ' maxlength="10" inputmode="numeric"') + champ('moteur', 'Motorisation', ' maxlength="60"')
      + champ('immat', 'Immatriculation', ' maxlength="20"') + champ('vin', 'VIN', ' maxlength="17" autocapitalize="characters"')
    + '</div>'
    + '<div class="rep-h">Panne</div>'
    + '<fieldset class="cc-champs" id="cd-sympt" hidden></fieldset>'
    + '<div class="fr"><label for="cd-symptomes">Description</label><textarea id="cd-symptomes" class="cc-zone" maxlength="1500"></textarea></div>'
    + '<div class="cc-grille">' + champ('codes', 'Codes défaut', ' maxlength="300"')
      + '<div class="fr"><label for="cd-permanente">La panne est</label><select id="cd-permanente"><option value="">Non précisé</option><option value="oui">Permanente</option><option value="non">Intermittente</option></select></div></div>'
    + '<div class="rep-h">Prise en charge</div>'
    + '<div class="fr"><label for="cd-envoi">Le boîtier voyage</label><select id="cd-envoi"><option value="postal">Par colis (retour chez le client)</option><option value="atelier">Dépôt et retrait à l\'atelier</option></select></div>'
    + '<div class="cc-champs"><label><input type="checkbox" id="cd-recu"/> <span>Le boîtier est déjà à l\'atelier</span></label>'
      + '<label><input type="checkbox" id="cd-prevenir" checked/> <span>Prévenir le client par e-mail (récapitulatif et consignes)</span></label></div>'
    + '<div class="sc-err" id="cc-err" role="alert"></div>'
    + '<div class="sc-actions"><button type="button" class="btn-s" onclick="ccNouveau(\'demande\')">← Autre client</button>'
      + '<button type="button" class="btn-p" id="cc-save" onclick="ccDemandeCreer()">Créer la demande</button></div>';
  ccModal().classList.add('open');
  if (vehs.length) ccVehChange();
  $('cd-boitier').focus();
}

function ccVehChange() {
  var v = _ccDem.vehs[$('cd-veh').value === '' ? -1 : +$('cd-veh').value] || {};
  $('cd-marque').value = v.vm || ''; $('cd-modele').value = v.vmo || ''; $('cd-moteur').value = v.vmot || '';
  $('cd-annee').value = v.van || ''; $('cd-immat').value = (v.vim || '').toUpperCase();
}

function ccBoitierChange() {
  var b = ccBoitier(), p = b && window.REPARATION.tarif(b, _ccDem.compte.type === 'pro' ? 'pro' : 'part');
  $('cd-prix').hidden = !$('cd-boitier').value;
  $('cd-prix').innerHTML = p ? (p.aPartirDe ? 'À partir de ' : 'Forfait ') + '<b>' + (p.affiche === 'ht' ? fmt(p.ht) + ' HT' : fmt(p.ttc) + ' TTC') + '</b>, modifiable ensuite dans le devis.' : 'Prix à fixer dans le devis.';
  var l = (b && b.symptomes) || [];
  $('cd-sympt').hidden = !l.length;
  $('cd-sympt').innerHTML = '<legend>Symptômes constatés</legend>' + l.map(function(s){ return '<label><input type="checkbox" value="' + escHtml(s) + '"/> <span>' + escHtml(s) + '</span></label>'; }).join('');
}

async function ccDemandeCreer() {
  var dem = _ccDem; if (!dem) return;
  var val = function(k){ return $('cd-' + k).value.trim(); };
  var manque = !val('boitier') ? ['boitier', 'Choisissez le boîtier.'] : !val('marque') ? ['marque', 'Indiquez la marque du véhicule.'] : !val('modele') ? ['modele', 'Indiquez le modèle du véhicule.'] : null;
  $('cc-err').textContent = manque ? manque[1] : '';
  if (manque) { $('cd-' + manque[0]).focus(); return; }
  var prevenir = $('cd-prevenir').checked;
  $('cc-save').disabled = true; $('cc-save').textContent = 'Création…';
  try {
    var j = await comptesApi({
      action: 'demande', id: dem.compte.id, boitier: val('boitier'), ref: val('ref'),
      vehicule: { marque: val('marque'), modele: val('modele'), annee: val('annee'), moteur: val('moteur'), immat: val('immat'), vin: val('vin') },
      symptomesCoches: Array.prototype.map.call(document.querySelectorAll('#cd-sympt input:checked'), function(i){ return i.value; }),
      symptomes: val('symptomes'), codes: val('codes'), permanente: val('permanente'),
      envoi: val('envoi'), dejaRecu: $('cd-recu').checked, prevenir: prevenir, page: '/gestion',
    });
    ccMajListe(dem.compte.id, { dossiers: (dem.compte.dossiers || 0) + 1, enCours: (dem.compte.enCours || 0) + 1 });
    renderDemandes();
    if (_ccDem !== dem) return; // fenêtre fermée entre-temps
    dem.pdf = j.pdf; dem.dossier = j.dossier;
    $('cc-contenu').innerHTML = '<div class="cc-tete"><div class="rdv-box-title" id="cc-titre" style="margin:0">Dossier ' + escHtml(j.dossier) + ' créé</div>'
      + '<p class="btq-note">' + (!prevenir ? 'Le client n\'a pas été prévenu.' : j.clientNotified ? 'E-mail envoyé à ' + escHtml(dem.compte.email) + '.' : '<b style="color:var(--red)">L\'e-mail au client n\'est pas parti</b> (voir l\'onglet Mails auto).') + '</p></div>'
      + '<div class="sc-actions">' + (j.pdf ? '<button type="button" class="btn-s" onclick="ouvrirPdfBase64(_ccDem.pdf, \'prise-en-charge-\' + _ccDem.dossier + \'.pdf\')">📄 Fiche de prise en charge</button>' : '')
      + '<button type="button" class="btn-p" onclick="if($(\'rep-search\'))$(\'rep-search\').value=\'\';ccOuvrirDossier(\'leads:' + escHtml(j.id) + '\')">Ouvrir le dossier</button></div>';
  } catch (e) {
    if (_ccDem !== dem || !$('cc-err')) { alert('Demande non créée : ' + e.message); return; }
    $('cc-err').textContent = e.message;
    $('cc-save').disabled = false; $('cc-save').textContent = 'Créer la demande';
  }
}

// Carnet (nom, adresse et ville en texte libre) → champs séparés du compte.
function ccDepuisCarnet(cl) {
  var o = { type: cl.type === 'pro' ? 'pro' : 'part', email: String(cl.email || '').trim(), tel: cl.tel || '', pays: 'France', prenom: '', nom: '',
    adresse: String(cl.adr || '').trim(), cp: '', ville: String(cl.ville || '').trim(), societe: '', siret: cl.siret || '', tva: cl.tvaIntra || '' };
  var m = /^(\d{5})\s*(.*)$/.exec(o.ville) || /^(.*?)[\s,(]*(\d{5})\)?$/.exec(o.ville);
  if (m) { var cpDevant = /^\d{5}$/.test(m[1]); o.cp = cpDevant ? m[1] : m[2]; o.ville = (cpDevant ? m[2] : m[1]).trim(); }
  var a = /^(.*?)[\s,\-–]+(\d{5})\s+([^\d,]+?)(?:[\s,]+France)?$/i.exec(o.adresse.replace(/\s*\n\s*/g, ', '));
  if (a && (!o.cp || o.cp === a[2])) { o.adresse = a[1].trim(); o.cp = a[2]; o.ville = o.ville || a[3].trim(); }
  if (o.type === 'pro') { o.societe = cl.nom || ''; return o; }
  // « Prénom NOM » ou « NOM Prénom » : les mots en capitales sont le nom de famille.
  var mots = String(cl.nom || '').trim().replace(/^(M\.|Mr|Mme|Mlle|Monsieur|Madame)\s+/i, '').split(/\s+/).filter(Boolean);
  var cap = function(w){ return w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase(); };
  var hauts = mots.filter(cap), bas = mots.filter(function(w){ return !cap(w); });
  if (hauts.length && bas.length) { o.prenom = bas.join(' '); o.nom = hauts.join(' '); }
  else if (mots.length > 1) { o.prenom = mots[0]; o.nom = mots.slice(1).join(' '); }
  else o.nom = mots[0] || '';
  return o;
}

function ccNouveauForm(carnetId) {
  var cl = loadClients().filter(function(x){ return String(x.id) === carnetId; })[0]; if (!cl) return;
  var c = ccDepuisCarnet(cl), pro = c.type === 'pro';
  $('cc-contenu').innerHTML = '<div class="cc-tete"><div class="rdv-box-title" id="cc-titre" style="margin:0">Compte de ' + escHtml(cl.nom || 'ce client') + '</div>'
      + '<p class="btq-note">Vérifiez les coordonnées reprises du carnet. L\'adresse sert au retour des boîtiers.</p></div>'
    + '<div class="cc-grille">'
      + '<div class="fr"><label for="cc-type">Type de compte</label><select id="cc-type" onchange="ccTypeChange()"><option value="part"' + (pro ? '' : ' selected') + '>Particulier</option><option value="pro"' + (pro ? ' selected' : '') + '>Professionnel (tarif pro)</option></select></div>'
      + ccChamp('email', 'E-mail (identifiant de connexion) *', c.email, ' type="email" autocomplete="off"')
      + ccChamp('prenom', 'Prénom *', c.prenom) + ccChamp('nom', 'Nom *', c.nom)
      + ccChamp('tel', 'Téléphone *', c.tel, ' type="tel"') + ccChamp('adresse', 'Adresse *', c.adresse)
      + ccChamp('cp', 'Code postal *', c.cp) + ccChamp('ville', 'Ville *', c.ville) + ccChamp('pays', 'Pays', c.pays)
      + '<div class="cc-pro"' + (pro ? '' : ' hidden') + '>' + ccChamp('societe', 'Raison sociale *', c.societe || (pro ? '' : cl.nom)) + ccChamp('siret', 'SIRET *', c.siret, ' inputmode="numeric"') + ccChamp('tva', 'N° TVA', c.tva) + '</div>'
    + '</div>'
    + '<div class="cc-cond"><label><input type="checkbox" id="cc-inviter" checked/> <span>Envoyer l\'invitation par e-mail maintenant</span></label></div>'
    + '<p class="btq-note">Le client choisit lui-même son mot de passe avec le lien reçu, valable 7 jours.</p>'
    + '<div class="sc-err" id="cc-err" role="alert"></div>'
    + '<div class="sc-actions"><button type="button" class="btn-s" onclick="ccNouveau(_ccMode)">← Autre client</button>'
      + '<button type="button" class="btn-p" id="cc-save" onclick="ccCreer(\'' + escHtml(carnetId) + '\')">' + (_ccMode === 'demande' ? 'Créer le compte et continuer' : 'Créer le compte') + '</button></div>';
  var vide = ['email', 'prenom', 'nom', 'tel', 'adresse', 'cp', 'ville'].concat(pro ? ['societe', 'siret'] : []).filter(function(k){ return !$('cc-' + k).value.trim(); })[0];
  if (vide) $('cc-' + vide).focus();
}

async function ccCreer(carnetId) {
  var corps = { action: 'creer', carnetId: carnetId, type: $('cc-type').value, inviter: $('cc-inviter').checked };
  ['email', 'prenom', 'nom', 'tel', 'adresse', 'cp', 'ville', 'pays', 'societe', 'siret', 'tva'].forEach(function(k){ corps[k] = $('cc-' + k).value; });
  $('cc-err').textContent = '';
  $('cc-save').disabled = true;
  try {
    var j = await comptesApi(corps);
    if (_comptes) _comptes.unshift(Object.assign({ dossiers: 0, enCours: 0, dernier: null }, j.compte));
    ccCompleterEmail(carnetId, j.compte.email);
    if (j.compte.type === 'pro') renderDemandes(); else paintReparations();
    if (_ccMode === 'demande') ccDemandeForm(j.compte.id); else await ouvrirCompte(j.compte.id);
    if (j.invite === false) alert('Le compte est créé, mais l\'invitation n\'est pas partie (voir l\'onglet Mails auto). Vous pouvez la renvoyer depuis la fiche.');
  } catch (e) {
    if ($('cc-err')) $('cc-err').textContent = e.message;
    if ($('cc-save')) $('cc-save').disabled = false;
  }
}

// Client du carnet sans e-mail : on y reporte celui du compte (les factures le retrouvent par e-mail).
function ccCompleterEmail(carnetId, email) {
  var clients = loadClients();
  var cl = clients.filter(function(x){ return String(x.id) === carnetId; })[0];
  if (!cl || String(cl.email || '').trim()) return;
  cl.email = email;
  localStorage.setItem('ar_clients', JSON.stringify(clients));
  if (db && syncOk) db.collection('clients').doc(carnetId).update({ email: email }).catch(function(e){ console.warn('Firebase save client:', e); });
}

function ccModal() {
  var m = $('cc-modal');
  if (m) return m;
  m = document.createElement('div');
  m.className = 'rdv-modal';
  m.id = 'cc-modal';
  m.style.zIndex = 325;
  m.onclick = function(e) { if (e.target === m) fermerCompte(); };
  m.innerHTML = '<div class="rdv-box cc-box" role="dialog" aria-modal="true" aria-labelledby="cc-titre">'
    + '<button type="button" class="cc-x" onclick="fermerCompte()" aria-label="Fermer">✕</button>'
    + '<div id="cc-contenu"></div></div>';
  document.body.appendChild(m);
  return m;
}
function fermerCompte() { var m = $('cc-modal'); if (m) m.classList.remove('open'); _ccId = null; _ccData = null; _ccDem = null; }

async function ouvrirCompte(id) {
  _ccId = id; _ccData = null;
  var m = ccModal();
  $('cc-contenu').innerHTML = '<div class="rep-vide">Chargement de la fiche…</div>';
  m.classList.add('open');
  try {
    var j = await comptesApi({ action: 'compte', id: id });
    if (_ccId !== id) return;
    // Dossiers absents de la liste chargée (au-delà des 200 dernières demandes) : ajoutés
    // pour que « Ouvrir » et les actions du dossier les trouvent.
    j.dossiers = j.dossiers.map(function(x) {
      var ref = 'leads:' + x.id;
      var d = trouverDemande(ref);
      if (!d) { d = normaliserDemande(x.id, x.data, 'leads'); _demandes.push(d); }
      return d;
    }).sort(function(a, b){ return (b.quand ? b.quand.getTime() : 0) - (a.quand ? a.quand.getTime() : 0); });
    _ccData = j;
    // Ouverture de compte pro vue : la demande d'information n'est plus « nouvelle ».
    ccLeadsPro(j.compte.email).forEach(function(d){ marquerDemande(d.collection + ':' + d.id, 'traite'); });
    paintCompte();
  } catch (e) {
    $('cc-contenu').innerHTML = '<div class="rep-vide" style="color:var(--red)">Impossible d\'ouvrir la fiche : ' + escHtml(e.message) + '</div>';
  }
}

function ccChamp(id, label, val, attrs) {
  return '<div class="fr"><label for="cc-' + id + '">' + label + '</label><input id="cc-' + id + '" value="' + escHtml(val || '') + '"' + (attrs || '') + '/></div>';
}

function paintCompte() {
  var j = _ccData; if (!j) return;
  var c = j.compte, dossiers = j.dossiers;
  var refs = dossiers.map(function(d){ return 'leads:' + d.id; });
  var docs = loadDocs().filter(function(x){ return x.demandeRef && refs.indexOf(x.demandeRef) >= 0; })
    .sort(function(a, b){ return String(b.date || '').localeCompare(String(a.date || '')); });
  var factures = docs.filter(function(x){ return x.type === 'facture' && x.statut !== 'annulé'; });
  var totalFact = factures.reduce(function(s, x){ return s + (+x.ttc || 0); }, 0);
  var reste = factures.reduce(function(s, x){ return s + (docResteDu(x) || 0); }, 0);
  var carnet = ccClientDuCompte(c);

  var lignesDossiers = dossiers.length ? dossiers.map(function(d) {
    var r = d.reparation || {}, ref = 'leads:' + d.id, btq = estBoutique(d);
    var etape = repEtape(d);
    return '<div class="cc-dos" onclick="ccOuvrirDossier(\'' + escHtml(ref) + '\')" title="Ouvrir le dossier">'
      + '<span class="rep-num">' + escHtml(d.dossier || '—') + '</span>'
      + '<span class="cc-dos-main"><b>' + (btq ? '🛒 ' : '') + escHtml(r.boitierNom || 'Boîtier') + '</b>' + escHtml([r.ref, [d.marque, d.modele].filter(Boolean).join(' ')].filter(Boolean).join(' · ') ? ' · ' + [r.ref, [d.marque, d.modele].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : '') + '</span>'
      + '<span class="cc-dos-etape' + (etape === 'annulee' || etape === 'attente_paiement' ? ' off' : etape === 'expediee' ? ' ok' : '') + '">' + escHtml(repLibelle(etape, d)) + '</span>'
      + '<span class="rep-date">' + escHtml(d.quand ? ccDate(d.quand.toISOString()) : '') + '</span></div>';
  }).join('') : '<div class="cc-vide">Aucun dossier pour l\'instant.</div>';

  var lignesDocs = docs.length ? docs.map(function(x) {
    var rd = x.type === 'facture' ? docResteDu(x) : 0;
    return '<div class="cc-dos" onclick="fermerCompte();loadDoc(' + JSON.stringify(x.id).replace(/"/g, '&quot;') + ')" title="Ouvrir le document">'
      + '<span class="rep-num">' + escHtml(x.num || '—') + '</span>'
      + '<span class="cc-dos-main"><b>' + (x.type === 'facture' ? 'Facture' : x.type === 'devis' ? 'Devis' : 'Ordre') + '</b> · ' + escHtml(x.date ? new Date(x.date).toLocaleDateString('fr-FR') : '') + '</span>'
      + '<span class="cc-dos-etape' + (x.statut === 'payé' ? ' ok' : x.statut === 'annulé' ? ' off' : '') + '">' + escHtml(x.statut || '') + (rd > 0.004 ? ' · reste ' + fmt(rd) : '') + '</span>'
      + '<span class="rep-prix">' + fmt(+x.ttc || 0) + '</span></div>';
  }).join('') : '<div class="cc-vide">Aucun devis ni facture lié à ses dossiers.</div>';

  var pro = c.type === 'pro';
  $('cc-contenu').innerHTML = ''
    + '<div class="cc-tete">'
      + '<div class="rdv-box-title" id="cc-titre" style="margin:0">👤 ' + escHtml(pro && c.societe ? c.societe : ccNom(c)) + '</div>'
      + '<div class="cc-tags">' + (pro ? '<span class="rep-tag pro">Pro</span>' : '<span class="rep-tag">Particulier</span>')
        + (c.bloque ? '<span class="rep-tag wait">Suspendu</span>' : ccTagInvite(c) || '<span class="rep-tag ok">Actif</span>')
        + '<span class="rep-date">Compte ouvert le ' + escHtml(c.creeLe ? new Date(c.creeLe).toLocaleDateString('fr-FR') : '—') + (c.majLe ? ' · modifié le ' + escHtml(new Date(c.majLe).toLocaleDateString('fr-FR')) : '') + '</span></div>'
      + '<div class="cc-contacts">'
        + (c.tel ? '<a href="tel:' + escHtml(c.tel) + '" class="btn-s btn-sm">📞 ' + escHtml(c.tel) + '</a>' : '')
        + '<a href="mailto:' + escHtml(c.email) + '" class="btn-s btn-sm">✉️ ' + escHtml(c.email) + '</a>'
        + (pro && c.siret ? '<a class="btn-s btn-sm" target="_blank" rel="noopener" href="https://annuaire-entreprises.data.gouv.fr/etablissement/' + encodeURIComponent(c.siret) + '">🏢 SIRET ' + escHtml(c.siret) + '</a>' : '')
        + (carnet ? '<button class="btn-s btn-sm" onclick="fermerCompte();showClientHistory(' + escHtml(JSON.stringify(carnet.id)) + ')">📋 Fiche carnet clients</button>' : '')
      + '</div>'
    + '</div>'
    + '<div class="cc-kpis">'
      + '<div><b>' + dossiers.length + '</b><span>dossier' + (dossiers.length > 1 ? 's' : '') + '</span></div>'
      + '<div><b>' + dossiers.filter(function(d){ return ['expediee', 'annulee', 'attente_paiement'].indexOf(repEtape(d)) < 0; }).length + '</b><span>en cours</span></div>'
      + '<div><b>' + fmt(totalFact) + '</b><span>facturé TTC</span></div>'
      + '<div' + (reste > 0.004 ? ' class="due"' : '') + '><b>' + fmt(reste) + '</b><span>reste dû</span></div>'
    + '</div>'
    + (c.bloque ? '' : '<div class="sc-actions" style="margin:0 0 14px"><button type="button" class="btn-p btn-sm" onclick="ccDemandeForm(\'' + escHtml(c.id) + '\')">＋ Nouvelle demande de réparation</button></div>')
    + '<div class="rep-h">Dossiers</div><div class="cc-liste">' + lignesDossiers + '</div>'
    + '<div class="rep-h">Devis &amp; factures</div><div class="cc-liste">' + lignesDocs + '</div>'
    + (pro ? '<div class="rep-h">Conditions pro</div><div class="cc-cond">'
        + '<label><input type="checkbox" id="cc-sansAcompte"' + (c.conditionsPro && c.conditionsPro.sansAcompte ? ' checked' : '') + ' onchange="ccConditions()"/> <span><b>Garage de confiance</b> : pas d\'acompte demandé</span></label>'
        + '<label><input type="checkbox" id="cc-factureMensuelle"' + (c.conditionsPro && c.conditionsPro.factureMensuelle ? ' checked' : '') + ' onchange="ccConditions()"/> <span><b>Facturation groupée</b> en fin de mois</span></label>'
        + '<small id="cc-cond-etat">' + (c.conditionsPro && c.conditionsPro.majLe ? 'Modifié le ' + escHtml(new Date(c.conditionsPro.majLe).toLocaleDateString('fr-FR')) + (c.conditionsPro.majPar ? ' par ' + escHtml(c.conditionsPro.majPar) : '') : '') + '</small>'
      + '</div>' : '')
    + '<details class="cc-edit"><summary class="rep-h">Coordonnées du compte</summary>'
      + '<div class="cc-grille">'
        + '<div class="fr"><label for="cc-type">Type de compte</label><select id="cc-type" onchange="ccTypeChange()"><option value="part"' + (pro ? '' : ' selected') + '>Particulier</option><option value="pro"' + (pro ? ' selected' : '') + '>Professionnel (tarif pro)</option></select></div>'
        + ccChamp('email', 'E-mail (identifiant de connexion)', c.email, ' type="email" autocomplete="off"')
        + ccChamp('prenom', 'Prénom', c.prenom) + ccChamp('nom', 'Nom', c.nom)
        + ccChamp('tel', 'Téléphone', c.tel, ' type="tel"') + ccChamp('adresse', 'Adresse', c.adresse)
        + ccChamp('cp', 'Code postal', c.cp) + ccChamp('ville', 'Ville', c.ville) + ccChamp('pays', 'Pays', c.pays)
        + '<div class="cc-pro"' + (pro ? '' : ' hidden') + '>' + ccChamp('societe', 'Raison sociale', c.societe) + ccChamp('siret', 'SIRET', c.siret, ' inputmode="numeric"') + ccChamp('tva', 'N° TVA', c.tva) + '</div>'
      + '</div>'
      + '<p class="btq-note">Changer l\'e-mail change l\'identifiant : ses dossiers suivent, et le client se reconnecte avec la nouvelle adresse (son mot de passe ne change pas). Passer un compte en pro applique le tarif pro à ses prochaines demandes seulement.</p>'
      + '<div class="sc-err" id="cc-err" role="alert"></div>'
      + '<div class="sc-actions"><button type="button" class="btn-p" id="cc-save" onclick="ccEnregistrer()">Enregistrer les coordonnées</button></div>'
    + '</details>'
    + '<div class="rep-h">Gérer le compte</div>'
    + '<div class="rep-actions cc-actions">'
      + (c.bloque ? '' : '<button class="btn-s btn-sm" onclick="ccReinit()">' + (c.mdpAChoisir ? '📨 ' + (c.inviteLe ? 'Renvoyer' : 'Envoyer') + ' l\'invitation' : '🔑 Envoyer un lien de nouveau mot de passe') + '</button>')
      + '<button class="btn-s btn-sm" onclick="ccBloquer(' + (c.bloque ? 'false' : 'true') + ')">' + (c.bloque ? '✅ Réactiver le compte' : '⛔ Suspendre le compte') + '</button>'
      + '<button class="btn-s btn-sm cc-danger" onclick="ccSupprimer()">🗑 Supprimer le compte</button>'
    + '</div>'
    + '<p class="btq-note">Suspendu : le client ne peut plus se connecter ni faire de demande, ses sessions ouvertes sont coupées. Supprimer efface le compte mais garde ses dossiers, devis et factures.</p>';
}

function ccTypeChange() { var p = document.querySelector('#cc-modal .cc-pro'); if (p) p.hidden = $('cc-type').value !== 'pro'; }

function ccOuvrirDossier(ref) {
  fermerCompte();
  todayOuvrirReparation(ref);
}

// Met à jour la ligne du compte dans la liste après une action.
function ccMajListe(id, champs, nouvelId) {
  if (!_comptes) return;
  _comptes.forEach(function(x){ if (x.id === id) { Object.assign(x, champs); if (nouvelId) x.id = nouvelId; } });
  paintReparations();
}

async function ccEnregistrer() {
  var c = _ccData && _ccData.compte; if (!c) return;
  var corps = { action: 'maj', id: c.id, type: $('cc-type').value };
  ['email', 'prenom', 'nom', 'tel', 'adresse', 'cp', 'ville', 'pays', 'societe', 'siret', 'tva'].forEach(function(k){ corps[k] = $('cc-' + k).value; });
  if (corps.email.trim().toLowerCase() !== c.email && !confirm('Changer l\'identifiant de connexion en « ' + corps.email.trim() + ' » ? Le client devra se reconnecter avec cette adresse.')) return;
  $('cc-err').textContent = '';
  $('cc-save').disabled = true;
  try {
    var j = await comptesApi(corps);
    var ancienId = c.id;
    _ccData.compte = j.compte; _ccId = j.compte.id;
    if (j.deplace) _ccData.dossiers.forEach(function(d){ if (d.reparation) d.reparation.compteId = j.compte.id; });
    ccMajListe(ancienId, j.compte, j.compte.id !== ancienId ? j.compte.id : null);
    paintCompte();
    var det = document.querySelector('#cc-modal .cc-edit'); if (det) det.open = true;
    $('cc-err').style.color = 'var(--green)';
    $('cc-err').textContent = '✓ Coordonnées enregistrées' + (j.deplace ? ' — identifiant changé, ' + j.deplace.dossiers + ' dossier(s) rattaché(s)' + (j.compte.mdpAChoisir ? ' ; renvoyez-lui l\'invitation, l\'ancien lien ne marche plus' : '') : '') + '.';
  } catch (e) {
    $('cc-err').style.color = '';
    $('cc-err').textContent = e.message;
    $('cc-save').disabled = false;
  }
}

async function ccConditions() {
  var c = _ccData && _ccData.compte; if (!c) return;
  var corps = { action: 'conditions', id: c.id, sansAcompte: $('cc-sansAcompte').checked, factureMensuelle: $('cc-factureMensuelle').checked };
  $('cc-cond-etat').textContent = 'Enregistrement…';
  try {
    var j = await comptesApi(corps);
    c.conditionsPro = j.conditionsPro;
    ccMajListe(c.id, { conditionsPro: j.conditionsPro });
    $('cc-cond-etat').textContent = '✓ Enregistré';
  } catch (e) {
    $('cc-sansAcompte').checked = !!(c.conditionsPro && c.conditionsPro.sansAcompte);
    $('cc-factureMensuelle').checked = !!(c.conditionsPro && c.conditionsPro.factureMensuelle);
    $('cc-cond-etat').textContent = 'Impossible : ' + e.message;
  }
}

async function ccReinit() {
  var c = _ccData && _ccData.compte; if (!c) return;
  if (!confirm(c.mdpAChoisir ? 'Envoyer à ' + c.email + ' l\'invitation à choisir son mot de passe (lien valable 7 jours) ?'
    : 'Envoyer à ' + c.email + ' un lien pour choisir un nouveau mot de passe (valable 1 heure) ?')) return;
  try {
    var j = await comptesApi({ action: 'reinit', id: c.id });
    if (j.inviteLe) { c.inviteLe = j.inviteLe; ccMajListe(c.id, { inviteLe: j.inviteLe }); if (_ccData && _ccData.compte === c) paintCompte(); }
    alert('Lien envoyé à ' + c.email + '.');
  }
  catch (e) { alert('Envoi impossible : ' + e.message); }
}

async function ccBloquer(bloque) {
  var c = _ccData && _ccData.compte; if (!c) return;
  if (bloque && !confirm('Suspendre le compte de ' + ccNom(c) + ' ? Il ne pourra plus se connecter ni confier de boîtier jusqu\'à sa réactivation.')) return;
  try {
    await comptesApi({ action: 'bloquer', id: c.id, bloque: bloque });
    c.bloque = bloque;
    ccMajListe(c.id, { bloque: bloque });
    paintCompte();
  } catch (e) { alert('Impossible : ' + e.message); }
}

async function ccSupprimer() {
  var c = _ccData && _ccData.compte; if (!c) return;
  var saisie = prompt('Supprimer définitivement le compte de ' + ccNom(c) + ' ?\nSes dossiers, devis et factures sont conservés, mais il ne pourra plus s\'y connecter.\n\nPour confirmer, retapez son e-mail : ' + c.email);
  if (saisie == null) return;
  try {
    await comptesApi({ action: 'supprimer', id: c.id, email: saisie.trim() });
    if (_comptes) _comptes = _comptes.filter(function(x){ return x.id !== c.id; });
    fermerCompte();
    paintReparations();
  } catch (e) { alert('Suppression impossible : ' + e.message); }
}

// ── Avis clients (leads.avis, déposés via /reparation/avis) ─────────────
// Publiés sur la fiche du boîtier une fois validés ici. Règle (art. L111-7-2 et
// D111-16 s. C. conso, rappelée sur le site) : on publie les avis négatifs comme
// les positifs ; un refus seulement pour injure, données personnelles, pub ou
// hors sujet, et le client reçoit le motif par e-mail.
var _avis = [];
var _avisEtat = 'attente';
var AVIS_MOTIFS = [
  'propos injurieux ou diffamatoires',
  'données personnelles (nom complet, téléphone, plaque, adresse…)',
  'contenu sans rapport avec la réparation',
  'publicité ou lien vers un autre site'
];

function chargerAvis() {
  if (!db) return;
  db.collection('leads').where('avis.statut', 'in', ['attente', 'publie', 'refuse']).get()
    .then(function(snap) {
      var out = [];
      snap.forEach(function(doc) {
        var x = doc.data();
        out.push({ id: doc.id, dossier: x.dossier || '', nom: x.name || '', email: x.email || ((x.reparation || {}).contact || {}).email || '', avis: x.avis });
      });
      _avis = out.sort(function(a, b) { return String(b.avis.at || '').localeCompare(String(a.avis.at || '')); });
      _avisEtat = 'ok';
      paintReparations();
      majBadgesNav();
    })
    .catch(function(e) { _avisEtat = 'erreur:' + e.message; paintReparations(); });
}

function avisEnAttente() {
  return (_avis || []).filter(function(x){ return x.avis.statut === 'attente'; }).length;
}

function etoilesTxt(n) { return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(n); }

function listeAvis() {
  if (_avisEtat === 'attente') return '<div class="rep-vide">Chargement…</div>';
  if (_avisEtat.indexOf('erreur:') === 0) return '<div class="rep-vide" style="color:#ef4444">Erreur : ' + escHtml(_avisEtat.slice(7)) + '</div>';
  var pub = _avis.filter(function(x){ return x.avis.statut === 'publie'; });
  var moy = pub.length ? pub.reduce(function(s, x){ return s + x.avis.note; }, 0) / pub.length : 0;
  var tete = '<div class="av-g-tete">' + (pub.length ? '<b>' + moy.toFixed(1).replace('.', ',') + ' / 5</b> sur ' + pub.length + ' avis publié' + (pub.length > 1 ? 's' : '') + ' · ' : '')
    + 'Demande automatique par e-mail 15 jours après « Expédiée ». À publier, que l\'avis soit bon ou mauvais : un refus ne se justifie que par un motif de la charte (injure, données personnelles, hors sujet, pub).</div>';
  if (!_avis.length) return tete + '<div class="rep-vide">Aucun avis pour l\'instant.</div>';
  return tete + _avis.map(ligneAvis).join('');
}

function ligneAvis(x) {
  var a = x.avis;
  var id = escHtml(x.id);
  var tag = a.statut === 'publie' ? '<span class="rep-tag ok">En ligne</span>'
    : a.statut === 'refuse' ? '<span class="rep-tag">Refusé</span>' : '<span class="rep-tag new">À valider</span>';
  var quand = a.at ? new Date(a.at).toLocaleDateString('fr-FR') : '';
  return '<div class="rep-ligne av-g' + (a.statut === 'attente' ? ' is-new' : '') + '" data-avis="' + id + '">'
    + '<div class="rep-top">'
      + '<div class="rep-id"><span class="rep-num">' + escHtml(x.dossier) + '</span>' + tag + '<span class="rep-date">' + escHtml(quand) + '</span></div>'
      + '<div class="rep-main"><div class="rep-boitier"><span class="av-g-stars" title="' + a.note + ' / 5">' + etoilesTxt(a.note) + '</span> ' + escHtml(a.auteur || '') + '</div>'
        + '<div class="rep-sub">' + escHtml([a.boitierNom, a.vehicule, x.nom].filter(Boolean).join(' · ')) + '</div></div>'
    + '</div>'
    + '<div class="av-g-texte">' + (a.texte ? escHtml(a.texte).replace(/\n/g, '<br>') : '<i>Sans commentaire, note seule.</i>') + '</div>'
    + (a.reponse ? '<div class="av-g-rep"><b>Votre réponse :</b> ' + escHtml(a.reponse).replace(/\n/g, '<br>') + '</div>' : '')
    + (a.statut === 'refuse' && a.motif ? '<div class="av-g-rep"><b>Motif du refus :</b> ' + escHtml(a.motif) + '</div>' : '')
    + '<div class="rep-actions">'
      + (a.statut !== 'publie' ? '<button class="btn-p btn-sm" onclick="modererAvis(\'' + id + '\',\'publie\')">✓ Publier</button>' : '<button class="btn-s btn-sm" onclick="modererAvis(\'' + id + '\',\'attente\')">Retirer du site</button>')
      + (a.statut !== 'refuse' ? '<button class="btn-s btn-sm" onclick="refuserAvis(\'' + id + '\')">✕ Refuser</button>' : '')
      + '<button class="btn-s btn-sm" onclick="repondreAvis(\'' + id + '\')">💬 ' + (a.reponse ? 'Modifier la réponse' : 'Répondre publiquement') + '</button>'
      + (a.boitier && a.boitier !== 'autre' ? '<a class="btn-s btn-sm" href="/reparation/' + escHtml(a.boitier) + '#avis" target="_blank" rel="noopener">Voir la fiche</a>' : '')
    + '</div></div>';
}

function trouverAvis(id) { return _avis.filter(function(x){ return x.id === id; })[0]; }

function majAvis(id, champs) {
  var x = trouverAvis(id);
  if (!x || !db) return Promise.reject(new Error('Avis introuvable'));
  var maj = {};
  Object.keys(champs).forEach(function(k){ maj['avis.' + k] = champs[k]; });
  maj['avis.modereLe'] = new Date().toISOString();
  return db.collection('leads').doc(id).update(maj).then(function() {
    Object.keys(champs).forEach(function(k){ x.avis[k] = champs[k]; });
    paintReparations();
    majBadgesNav();
  }).catch(function(e) { alert('Impossible d\'enregistrer : ' + e.message); throw e; });
}

function modererAvis(id, statut) {
  majAvis(id, statut === 'publie' ? { statut: 'publie', motif: '' } : { statut: statut });
}

function refuserAvis(id) {
  var x = trouverAvis(id);
  if (!x) return;
  var choix = prompt('Motif du refus (envoyé au client) :\n'
    + AVIS_MOTIFS.map(function(m, i){ return (i + 1) + '. ' + m; }).join('\n')
    + '\n\nTapez 1 à ' + AVIS_MOTIFS.length + ', ou écrivez un autre motif. Une note basse ou une critique n\'est pas un motif de refus.', '1');
  if (choix === null) return;
  choix = choix.trim();
  var motif = AVIS_MOTIFS[Number(choix) - 1] || choix;
  if (!motif) return;
  majAvis(id, { statut: 'refuse', motif: motif.slice(0, 300) }).then(function() {
    if (!x.email) { alert('Avis refusé. Pas d\'e-mail connu : prévenez le client du motif par un autre moyen.'); return; }
    var html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55">'
      + '<p>Bonjour,</p><p>Merci d\'avoir pris le temps de donner votre avis sur la réparation de votre ' + escHtml(x.avis.boitierNom || 'boîtier') + ' (dossier ' + escHtml(x.dossier) + ').</p>'
      + '<p>Nous ne pouvons pas le publier tel quel, pour le motif suivant : <strong>' + escHtml(motif) + '</strong>.</p>'
      + '<p>Si vous le souhaitez, répondez à cet e-mail avec une version modifiée : nous la publierons. Et si un problème persiste avec votre boîtier, appelez-nous au 06 67 92 46 30, la réparation est garantie.</p>'
      + '<p>Cordialement,<br><strong>AREPROG</strong></p></div>';
    envoyerEmail(x.email, 'Votre avis sur le dossier ' + x.dossier, html)
      .then(function(){ alert('Avis refusé, motif envoyé au client.'); })
      .catch(function(e){ alert('Avis refusé, mais l\'e-mail au client a échoué (' + (e.text || e.message) + ') : prévenez-le du motif.'); });
  }).catch(function(){});
}

function repondreAvis(id) {
  var x = trouverAvis(id);
  if (!x) return;
  var r = prompt('Réponse publique de l\'atelier, affichée sous l\'avis (vide = aucune) :', x.avis.reponse || '');
  if (r === null) return;
  majAvis(id, { reponse: r.trim().slice(0, 1000) }).catch(function(){});
}

function toggleReparation(ref) {
  _repOuvert = _repOuvert === ref ? null : ref;
  paintReparations();
  paintBoutique();
}

// ══════════════════════════════════════════════════════════════
//  RÉPARATIONS — tableau de bord et facturation pro de fin de mois
//  Lit TOUS les dossiers `leads` source 'reparation' (pas seulement les
//  200 dernières demandes chargées par renderDemandes), à la demande.
// ══════════════════════════════════════════════════════════════
var _repTous = null;          // dossiers de réparation normalisés (toute l'histoire)
var _repTousEtat = 'vide';    // vide | attente | ok | erreur
var _repPeriode = '90';       // jours, ou 'tout'
var _repMois = null;          // 'AAAA-MM' de la facturation groupée
var REP_ABANDON_JOURS = 14;   // une demande jamais envoyée au-delà compte comme abandonnée

function chargerRepTous(force) {
  if (!db || (_repTousEtat === 'attente') || (_repTousEtat === 'ok' && !force)) return;
  _repTousEtat = 'attente';
  db.collection('leads').where('source', '==', 'reparation').get()
    .then(function(snap) {
      var out = [];
      snap.forEach(function(doc){ out.push(normaliserDemande(doc.id, doc.data(), 'leads')); });
      _repTous = out;
      _repTousEtat = 'ok';
      paintReparations();
    })
    .catch(function(e) {
      _repTousEtat = 'erreur';
      var el = $('rep-body');
      if (el) el.innerHTML = '<div class="rep-vide" style="color:#ef4444">Erreur de chargement : ' + escHtml(e.message) + '</div>';
    });
}

// Date de la première arrivée d'un dossier à une étape (historique `etapes[]`).
function repDateEtape(d, k) {
  var e = (d.etapes || []).filter(function(x){ return x.etape === k && x.at; })[0];
  return e ? new Date(e.at) : null;
}
function repJours(a, b) { return (b.getTime() - a.getTime()) / 86400000; }
function moisCle(dt) { return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0'); }
function moisLibelle(cle) {
  if (!cle) return '';
  var p = String(cle).split('-');
  var s = new Date(+p[0], +p[1] - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function fmtJours(n) { return n == null ? '—' : (n < 10 ? n.toFixed(1).replace('.', ',') : Math.round(n)) + ' j'; }
function moyenne(t) { return t.length ? t.reduce(function(a, b){ return a + b; }, 0) / t.length : null; }

// Factures (non annulées) d'un dossier : la sienne (demandeRef) ou une facture groupée (demandeRefs).
function facturesDuDossier(ref) {
  return loadDocs().filter(function(x) {
    return x.type === 'facture' && x.statut !== 'annulé'
      && (x.demandeRef === ref || (Array.isArray(x.demandeRefs) && x.demandeRefs.indexOf(ref) >= 0));
  });
}
// Part HT d'une facture revenant à un dossier (facture groupée : répartition enregistrée à sa création).
function partHtDossier(f, ref) {
  if (Array.isArray(f.demandeRefs) && f.demandeRefs.length) {
    if (f.repartition && typeof f.repartition[ref] === 'number') return f.repartition[ref];
    return (f.ht || 0) / f.demandeRefs.length;
  }
  return f.ht || 0;
}

function repRefDe(d) { return d.collection + ':' + d.id; }

function paintRepStats(el) {
  if (_repTousEtat !== 'ok') { el.innerHTML = '<div class="rep-vide">Chargement de tous les dossiers…</div>'; chargerRepTous(); return; }
  var now = new Date();
  var debut = _repPeriode === 'tout' ? null : new Date(now.getTime() - (+_repPeriode) * 86400000);
  var dansPeriode = function(dt) { return dt && (!debut || dt >= debut); };
  var tous = _repTous || [];
  var crees = tous.filter(function(d){ return dansPeriode(d.quand); });

  // Délais : dossiers rendus (étape « expédiée ») pendant la période.
  var rendus = tous.filter(function(d){ return repEtape(d) === 'expediee' && dansPeriode(repDateEtape(d, 'expediee') || d.quand); });
  var dAtelier = [], dTotal = [];
  rendus.forEach(function(d) {
    var fin = repDateEtape(d, 'expediee'), recue = repDateEtape(d, 'recue');
    if (fin && recue && fin >= recue) dAtelier.push(repJours(recue, fin));
    if (fin && d.quand && fin >= d.quand) dTotal.push(repJours(d.quand, fin));
  });

  // Abandon : dossier clos sans avoir été réparé, ou jamais envoyé après REP_ABANDON_JOURS.
  var limite = new Date(now.getTime() - REP_ABANDON_JOURS * 86400000);
  var eligibles = crees.filter(function(d){ return !(repEtape(d) === 'enregistree' && d.quand > limite); });
  var abandons = { annule: 0, jamaisEnvoye: 0, acompteImpaye: 0 };
  eligibles.forEach(function(d) {
    var e = repEtape(d), ac = (d.reparation || {}).acompte;
    if (e === 'annulee' && !repDateEtape(d, 'reparation')) abandons.annule++;
    else if (e === 'enregistree') { if (ac && ac.statut === 'demande') abandons.acompteImpaye++; else abandons.jamaisEnvoye++; }
  });
  var nbAbandons = abandons.annule + abandons.jamaisEnvoye + abandons.acompteImpaye;
  var taux = eligibles.length ? nbAbandons / eligibles.length * 100 : null;

  // Chiffre d'affaires : factures liées aux dossiers, datées dans la période.
  var parBoitier = {}, caPro = 0, caPart = 0, caTotal = 0, encaisse = 0;
  var ligne = function(nom) {
    return parBoitier[nom] || (parBoitier[nom] = { nom: nom, dossiers: 0, rendus: 0, ca: 0, delais: [] });
  };
  crees.forEach(function(d){ ligne((d.reparation || {}).boitierNom || 'Autre').dossiers++; });
  rendus.forEach(function(d) {
    var b = ligne((d.reparation || {}).boitierNom || 'Autre');
    b.rendus++;
    var fin = repDateEtape(d, 'expediee'), recue = repDateEtape(d, 'recue');
    if (fin && recue && fin >= recue) b.delais.push(repJours(recue, fin));
  });
  var vues = {};
  tous.forEach(function(d) {
    var ref = repRefDe(d);
    facturesDuDossier(ref).forEach(function(f) {
      var dt = f.date ? new Date(f.date) : null;
      if (!dansPeriode(dt)) return;
      var part = partHtDossier(f, ref);
      ligne((d.reparation || {}).boitierNom || 'Autre').ca += part;
      if ((d.reparation || {}).profil === 'pro') caPro += part; else caPart += part;
      caTotal += part;
      if (!vues[f.id]) { vues[f.id] = 1; encaisse += docEncaisse(f); }
    });
  });
  var lignes = Object.keys(parBoitier).map(function(k){ return parBoitier[k]; })
    .sort(function(a, b){ return (b.ca - a.ca) || (b.dossiers - a.dossiers); });
  var caMax = Math.max.apply(null, lignes.map(function(l){ return l.ca; }).concat([1]));
  var enCours = tous.filter(function(d){ var g = repGroupe(d); return g !== 'termines'; }).length;

  var periodes = [['30', '30 jours'], ['90', '3 mois'], ['365', '12 mois'], ['tout', 'Depuis le début']];
  var kpi = function(val, lib, cls, titre) { return '<div class="btq-kpi' + (cls ? ' ' + cls : '') + '"' + (titre ? ' title="' + escHtml(titre) + '"' : '') + '><b>' + val + '</b><span>' + lib + '</span></div>'; };
  el.innerHTML = '<div class="rd-tete"><div class="rd-periodes">'
      + periodes.map(function(p){ return '<button class="filter-chip' + (p[0] === _repPeriode ? ' active' : '') + '" onclick="_repPeriode=\'' + p[0] + '\';paintReparations()">' + p[1] + '</button>'; }).join('')
    + '</div><button class="btn-s btn-sm" onclick="chargerRepTous(true)">↻ Recharger</button></div>'
    + '<div class="btq-kpis rd-kpis">'
      + kpi(crees.length, 'demandes reçues' + (crees.length ? ' · ' + crees.filter(function(d){ return (d.reparation || {}).profil === 'pro'; }).length + ' pro' : ''))
      + kpi(enCours, 'dossiers en cours (aujourd\'hui)')
      + kpi(fmtJours(moyenne(dAtelier)), 'délai atelier moyen · ' + dAtelier.length + ' dossier' + (dAtelier.length > 1 ? 's' : ''), '', 'De la réception du boîtier à son retour')
      + kpi(fmtJours(moyenne(dTotal)), 'délai total moyen', '', 'De la demande en ligne au retour du boîtier')
      + kpi(taux == null ? '—' : Math.round(taux) + ' %', 'taux d\'abandon · ' + nbAbandons + '/' + eligibles.length, taux != null && taux >= 30 ? 'warn' : '',
          'Dossiers clos sans réparation, ou jamais envoyés ' + REP_ABANDON_JOURS + ' jours après la demande. Les demandes plus récentes ne comptent pas encore.')
      + kpi(fmt(caTotal), 'CA réparations HT')
      + kpi(fmt(caPro) + ' / ' + fmt(caPart), 'pros / particuliers HT')
      + kpi(fmt(encaisse), 'encaissé TTC sur ces factures')
    + '</div>'
    + (nbAbandons ? '<p class="rd-note">Abandons : ' + [abandons.jamaisEnvoye && abandons.jamaisEnvoye + ' jamais envoyé' + (abandons.jamaisEnvoye > 1 ? 's' : ''),
        abandons.acompteImpaye && abandons.acompteImpaye + ' acompte non payé',
        abandons.annule && abandons.annule + ' clos sans réparation'].filter(Boolean).join(' · ') + '.</p>' : '')
    + '<div class="rd-h">Par type de boîtier</div>'
    + (lignes.length
      ? '<div class="rd-table"><div class="rd-row rd-head"><span>Boîtier</span><span>Demandes</span><span>Rendus</span><span>Délai atelier</span><span>CA HT</span></div>'
        + lignes.map(function(l) {
          return '<div class="rd-row"><span class="rd-nom">' + escHtml(l.nom) + '</span><span>' + l.dossiers + '</span><span>' + l.rendus + '</span><span>' + fmtJours(moyenne(l.delais)) + '</span>'
            + '<span class="rd-ca"><i style="width:' + Math.round(l.ca / caMax * 100) + '%"></i><b>' + fmt(l.ca) + '</b></span></div>';
        }).join('') + '</div>'
      : '<div class="rep-vide">Aucun dossier sur cette période.</div>')
    + '<p class="rd-note">CA = factures (hors annulées) liées aux dossiers et datées dans la période, facture groupée de fin de mois répartie par dossier. Délais calculés sur les dossiers rendus pendant la période.</p>';
}

// ── Facturation groupée des comptes pro ─────────────────────────────────
// Dossiers pro réparés (étape « prête » ou « expédiée ») jusqu'à la fin du mois choisi,
// sans facture : une facture par compte, une ligne par dossier.
function repDateReparee(d) { return repDateEtape(d, 'prete') || repDateEtape(d, 'expediee'); }
function repHtDossier(d) {
  var devis = devisDeDemande(d, repRefDe(d));
  if (devis) return devis.ht || 0;
  return d.devisDraft ? (d.devisDraft.total || 0) : 0;
}
function repAFacturer(mois) {
  var p = mois.split('-');
  var fin = new Date(+p[0], +p[1], 1); // 1er du mois suivant
  var groupes = {};
  (_repTous || []).forEach(function(d) {
    var r = d.reparation || {};
    if (r.profil !== 'pro' || r.factureGroupee) return;
    var e = repEtape(d);
    if (e !== 'prete' && e !== 'expediee') return;
    var dt = repDateReparee(d);
    if (!dt || dt >= fin) return;
    if (facturesDuDossier(repRefDe(d)).length) return;
    var cle = r.compteId || r.siret || d.email;
    var g = groupes[cle] || (groupes[cle] = { cle: cle, compteId: r.compteId || '', societe: r.societe || d.nom, siret: r.siret || '', tva: r.tva || '', mensuel: false, dossiers: [] });
    if (r.factureMensuelle) g.mensuel = true;
    g.dossiers.push(d);
  });
  return Object.keys(groupes).map(function(k){ return groupes[k]; })
    .sort(function(a, b){ return (b.mensuel - a.mensuel) || String(a.societe).localeCompare(String(b.societe)); });
}

function paintRepMensuel(el) {
  if (_repTousEtat !== 'ok') { el.innerHTML = '<div class="rep-vide">Chargement de tous les dossiers…</div>'; chargerRepTous(); return; }
  var now = new Date();
  if (!_repMois) _repMois = moisCle(now.getDate() <= 15 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now);
  var options = [];
  for (var i = 0; i < 12; i++) { var m = moisCle(new Date(now.getFullYear(), now.getMonth() - i, 1)); options.push('<option value="' + m + '"' + (m === _repMois ? ' selected' : '') + '>' + escHtml(moisLibelle(m)) + '</option>'); }
  var groupes = repAFacturer(_repMois);
  el.innerHTML = '<div class="rd-tete"><label class="rep-etape">Réparations terminées jusqu\'à la fin de <select onchange="_repMois=this.value;paintReparations()">' + options.join('') + '</select></label>'
    + '<button class="btn-s btn-sm" onclick="chargerRepTous(true)">↻ Recharger</button></div>'
    + '<p class="rd-note">Comptes pro avec des dossiers réparés et pas encore facturés. Les comptes en « facturation groupée en fin de mois » (🗓️) sont en tête ; le réglage se fait dans la fiche du compte client.</p>'
    + (groupes.length ? groupes.map(function(g) {
      var total = g.dossiers.reduce(function(s, d){ return s + repHtDossier(d); }, 0);
      var aTarifer = g.dossiers.filter(function(d){ return !repHtDossier(d); }).length;
      return '<div class="rd-groupe' + (g.mensuel ? ' is-mensuel' : '') + '">'
        + '<div class="rd-g-tete"><div><b>' + escHtml(g.societe || '—') + '</b>' + (g.mensuel ? ' <span class="rep-tag">🗓️ Mensuel</span>' : '')
          + '<small>' + escHtml([g.siret && 'SIRET ' + g.siret, g.dossiers.length + ' dossier' + (g.dossiers.length > 1 ? 's' : '')].filter(Boolean).join(' · ')) + '</small></div>'
          + '<div class="rd-g-total">' + fmt(total) + ' HT' + (aTarifer ? '<small>⚠️ ' + aTarifer + ' à tarifer</small>' : '') + '</div></div>'
        + g.dossiers.map(function(d) {
          var r = d.reparation || {}, dt = repDateReparee(d), ht = repHtDossier(d);
          return '<div class="rd-g-ligne"><span>' + escHtml(d.dossier || '') + '</span><span>' + escHtml(r.boitierNom || '') + (r.ref ? ' · ' + escHtml(r.ref) : '') + '</span>'
            + '<span>' + (dt ? dt.toLocaleDateString('fr-FR') : '') + '</span><b>' + (ht ? fmt(ht) + ' HT' : 'à tarifer') + '</b></div>';
        }).join('')
        + '<div class="rd-g-actions">'
          + (g.compteId && typeof ouvrirCompte === 'function' ? '<button class="btn-s btn-sm" onclick="ouvrirCompte(\'' + escHtml(g.compteId) + '\')">👤 Compte client</button>' : '')
          + '<button class="btn-p btn-sm" onclick="creerFactureGroupee(\'' + escHtml(g.cle) + '\')">🧾 Créer la facture groupée</button></div>'
        + '</div>';
    }).join('') : '<div class="rep-vide">Rien à facturer pour les comptes pro jusqu\'à fin ' + escHtml(moisLibelle(_repMois).toLowerCase()) + '. 👌</div>');
}

function creerFactureGroupee(cle) {
  var g = repAFacturer(_repMois).filter(function(x){ return x.cle === cle; })[0];
  if (!g || !g.dossiers.length) return;
  if (!confirm('Créer une facture pour ' + g.societe + ' regroupant ' + g.dossiers.length + ' dossier(s) ?\nElle s\'ouvre ensuite dans le formulaire pour vérification avant envoi.')) return;
  var d0 = g.dossiers[0], ct = (d0.reparation || {}).contact || {};
  var nouvelles = [], paiements = [], repartition = {};
  g.dossiers.slice().sort(function(a, b){ return (repDateReparee(a) || 0) - (repDateReparee(b) || 0); }).forEach(function(d) {
    var ref = repRefDe(d), r = d.reparation || {};
    var devis = devisDeDemande(d, ref);
    var src = devis ? devis.lines : ((d.devisDraft && d.devisDraft.lignes) || []);
    var veh = [d.marque, d.modele].filter(Boolean).join(' ');
    src.forEach(function(l) {
      var desc = String(l.desc || '');
      if (desc.indexOf(d.dossier) < 0) desc = ['Dossier ' + d.dossier, desc].filter(Boolean).join(' · ');
      if (veh && desc.indexOf(veh) < 0) desc += ' · ' + veh;
      nouvelles.push({ id: Date.now() + Math.random(), label: l.label || '', qte: l.qte || 1, pu: l.pu || 0, desc: desc, ref: l.ref || '', remise: l.remise || 0, remiseType: l.remiseType === 'eur' ? 'eur' : 'pct' });
    });
    repartition[ref] = Math.round(repHtDossier(d) * 100) / 100;
    // Acompte déjà payé sur le devis du dossier : il compte comme un règlement de la facture.
    if (devis && devis.acompte && devis.acompte.recu) {
      paiements.push({ id: 'p' + Date.now() + Math.floor(Math.random() * 1000), date: devis.acompte.date || today(), montant: devis.acompte.montant || 0,
        mode: devis.acompte.mode || '', ref: devis.acompte.ref || '', note: 'Acompte devis ' + (devis.num || '') + ' (' + d.dossier + ')', pointe: !!devis.acompte.pointe });
    }
  });
  resetForm(false);
  _demandeActuelle = null;
  $('f-type').value = 'facture';
  onTypeChange();
  $('f-date').value = today();
  $('f-cnom').value = g.societe || d0.nom || '';
  $('f-cadr').value = ct.adresse || '';
  $('f-cville').value = [ct.cp, ct.ville].filter(Boolean).join(' ');
  $('f-ctel').value = d0.tel || '';
  $('f-cemail').value = d0.email || '';
  if ($('f-csiret')) $('f-csiret').value = g.siret || '';
  if ($('f-ctva')) $('f-ctva').value = g.tva || '';
  if ($('f-notes')) $('f-notes').value = 'Facture groupée — réparations de boîtiers terminées jusqu\'à fin ' + moisLibelle(_repMois).toLowerCase()
    + ' : dossiers ' + g.dossiers.map(function(d){ return d.dossier; }).join(', ') + '.';
  lines = nouvelles;
  currentPaiements = paiements;
  renderLines();
  calcTotaux();
  var doc = buildObj();
  doc.demandeRef = null;
  doc.demandeRefs = g.dossiers.map(repRefDe);
  doc.repartition = repartition;
  doc.factureGroupee = { mois: _repMois, compteId: g.compteId || '', societe: g.societe || '', dossiers: g.dossiers.map(function(d){ return d.dossier; }) };
  var docs = loadDocs();
  docs.unshift(doc);
  editId = doc.id;
  saveDocs(docs);
  var lien = { id: doc.id, num: doc.num || '', mois: _repMois };
  g.dossiers.forEach(function(d) {
    d.reparation.factureGroupee = lien;
    var vu = trouverDemande(repRefDe(d));
    if (vu && vu.reparation) vu.reparation.factureGroupee = lien;
    db.collection(d.collection).doc(d.id).update({ 'reparation.factureGroupee': lien })
      .catch(function(e){ showNotifBanner('⚠️', 'Lien facture → dossier ' + d.dossier + ' non enregistré', e.message || String(e)); });
  });
  renderDash();
  loadDoc(doc.id);
  showTab('form');
  showNotifBanner('🧾', 'Facture groupée créée', (doc.num || '') + ' — ' + g.dossiers.length + ' dossier(s), à vérifier puis envoyer');
}

function todayOuvrirReparation(ref) {
  var dd = trouverDemande(ref);
  // Ouverture de compte pro : liste des comptes clients, filtrée sur son e-mail.
  if (dd && dd.source === 'compte-pro') {
    if ($('rep-search')) $('rep-search').value = dd.email || '';
    showTab('reparations');
    setRepFilter('comptes');
    return;
  }
  _demandeFocus = ref;
  _repOuvert = ref;
  if (dd && estBoutique(dd)) { _btqFilter = 'tous'; showTab('boutique'); return; }
  _repFilter = 'tous';
  showTab('reparations');
}

function trouverDemande(ref) {
  var i = ref.indexOf(':');
  var collection = ref.slice(0, i), id = ref.slice(i + 1);
  return _demandes.find(function(d){ return d.collection === collection && d.id === id; });
}

function marquerDemande(ref, statut) {
  var d = trouverDemande(ref);
  if (!d || !db) return;
  db.collection(d.collection).doc(d.id).update({ status: statut })
    .then(function(){ d.statut = statut; paintDemandes(); })
    .catch(function(e){ alert('Impossible de mettre à jour : ' + e.message); });
}

// Préremplit le formulaire de devis puis bascule dessus — même patron que
// selectClientAndGo() et loadDoc().
function demandeVersDevis(ref) {
  var d = trouverDemande(ref);
  if (!d) return;
  // Un devis a déjà été enregistré pour cette demande : on continue de
  // l'éditer (sinon "Modifier le devis" recréerait un devis en double à
  // chaque clic, et la demande n'aurait jamais connaissance des modifs).
  // Recherche aussi par demandeRef, posé sur le devis lui-même : couvre le
  // cas où le lien devisId n'a pas (encore) été écrit côté Firestore.
  var existant = loadDocs().find(function(doc){
    return (d.devisId && doc.id === d.devisId) || (doc.demandeRef === ref && !doc.complementDe && doc.type === 'devis');
  });
  if (existant) {
    loadDoc(existant.id);
    _demandeActuelle = ref;
    if (d.statut === 'nouveau') marquerDemande(ref, 'traite');
    return;
  }
  resetForm(false);
  _demandeActuelle = ref;
  $('f-type').value = 'devis';
  $('f-cnom').value  = d.nom || '';
  $('f-ctel').value  = d.tel || '';
  $('f-cemail').value= d.email || '';
  $('f-cville').value= d.ville || '';
  $('f-vm').value    = d.marque || '';
  $('f-vmo').value   = d.modele || '';
  $('f-vmot').value  = d.moteur || '';
  $('f-van').value   = d.annee || '';
  $('f-vim').value   = d.immat || '';
  $('f-vkm').value   = d.km || '';
  if (d.devisDraft && d.devisDraft.lignes.length) {
    lines = d.devisDraft.lignes.map(function(l) {
      return { id: Date.now() + Math.random(), label: l.label || '', qte: l.qte || 1, pu: l.pu || 0, desc: l.desc || '', ref: l.ref || '', remise: l.remise || 0, remiseType: l.remiseType === 'eur' ? 'eur' : 'pct' };
    });
  }
  var notes = [];
  if (d.prestations.length) notes.push('Prestations demandées : ' + d.prestations.join(', '));
  if (d.devisDraft && d.devisDraft.aTarifer) notes.push('⚠ ' + d.devisDraft.aTarifer + ' prestation(s) à tarifer manuellement.');
  if (d.message) notes.push(d.message);
  if ($('f-notes')) $('f-notes').value = notes.join('\n');
  onTypeChange();
  renderLines();
  calcTotaux();
  showTab('form');
  // La demande est prise en charge : elle sort de la file d'attente.
  if (d.statut === 'nouveau') marquerDemande(ref, 'traite');
}

// Enregistre le devis auto-rempli à partir d'une demande puis ouvre
// directement l'aperçu + l'envoi par email — il ne reste plus qu'à confirmer
// l'envoi (bouton "Envoyer" du modal), sans repasser par tout le formulaire.
function confirmerEtEnvoyerDevis(ref) {
  demandeVersDevis(ref);
  if (!$('f-cnom').value.trim()) { alert('Renseignez le nom du client avant de confirmer.'); return; }
  var doc = buildObj();
  var docs = loadDocs();
  if (editId) {
    var i = docs.findIndex(function(dd) { return dd.id === editId; });
    if (i >= 0) docs[i] = doc; else docs.unshift(doc);
  } else {
    docs.unshift(doc);
  }
  editId = doc.id;
  saveDocs(docs);
  lierDevisALaDemande(ref, doc);
  renderDash();
  previewDoc(doc.id);
  sendDocByEmail();
}

// ══════════════════════════════════════════════════════════════
//  PARC AUTO — achat / revente de véhicules
//  Stockage : localStorage 'ar_vehicules' + Firestore 'vehicules'
//  Modèle : { id, brand, model, year, plate, vin, mileage, status,
//             purchase_date, purchase_price, sale_date, sale_price,
//             notes, expenses[], photos[], documents[], created_at }
// ══════════════════════════════════════════════════════════════
var VEH_KEY = 'ar_vehicules';

var VEH_ST = {
  en_stock:      { l: 'En stock',      i: '📦' },
  en_reparation: { l: 'En réparation', i: '🔧' },
  a_vendre:      { l: 'À vendre',      i: '🏷️' },
  vendu:         { l: 'Vendu',         i: '✅' },
};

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
var vehPhotos     = [];
var vehDocs       = [];
var vehExpSeq     = 0;

// ── Persistance ──────────────────────────────────────────────
function loadVehicules() {
  try { return JSON.parse(localStorage.getItem(VEH_KEY) || '[]'); } catch(e) { return []; }
}

function storeVehicules(arr) {
  localStorage.setItem(VEH_KEY, JSON.stringify(arr));
}

function persistVehicule(v) {
  var arr = loadVehicules();
  var i = arr.findIndex(function(x){ return String(x.id) === String(v.id); });
  if (i >= 0) arr[i] = v; else arr.push(v);
  storeVehicules(arr);
  if (db && syncOk) {
    db.collection('vehicules').doc(String(v.id)).set(v)
      .catch(function(e){ console.warn('Firebase save véhicule:', e); });
  }
  return arr;
}

function syncVehiculesFromFirebase() {
  if (!db) return;
  db.collection('vehicules').get()
    .then(function(snap) {
      var arr = [];
      snap.forEach(function(d){ var v = d.data(); if (v && v.id != null) arr.push(v); });
      storeVehicules(arr);
      if ($('t-parc') && $('t-parc').classList.contains('on')) renderParc();
    })
    .catch(function(e){ console.warn('Sync véhicules:', e); });
}

function startVehiculesRealtimeSync() {
  if (!db || !syncOk) return;
  db.collection('vehicules').onSnapshot(function(snap) {
    var arr = [];
    snap.forEach(function(d){ var v = d.data(); if (v && v.id != null) arr.push(v); });
    storeVehicules(arr);
    if ($('t-parc') && $('t-parc').classList.contains('on') && !$('veh-modal').classList.contains('open')) renderParc();
  }, function(e){ console.warn('Realtime véhicules:', e); });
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
  var c = ph.find(function(p){ return p.cover; }) || ph[0];
  return c ? c.url : '';
}

// ── Rendu du parc ────────────────────────────────────────────
function setParcFilter(f, btn) {
  parcFilter = f;
  document.querySelectorAll('#t-parc .filter-chip').forEach(function(b){ b.classList.remove('active'); });
  if (btn) btn.classList.add('active');
  renderParc();
}

function renderParc() {
  var all = loadVehicules();
  var grid = $('parc-grid');
  if (!grid) return;

  // Compteurs par statut
  $('vcount-').textContent = all.length;
  Object.keys(VEH_ST).forEach(function(s) {
    var el = $('vcount-' + s);
    if (el) el.textContent = all.filter(function(v){ return (v.status||'en_stock') === s; }).length;
  });

  // KPIs
  var enParc = all.filter(function(v){ return (v.status||'en_stock') !== 'vendu'; });
  var vendus = all.filter(function(v){ return (v.status||'en_stock') === 'vendu' || vehMarge(v) !== null; });
  var immo   = enParc.reduce(function(s,v){ return s + vehRevient(v); }, 0);
  var ca     = vendus.reduce(function(s,v){ return s + (parseFloat(v.sale_price) || 0); }, 0);
  var marge  = vendus.reduce(function(s,v){ return s + (vehMarge(v) || 0); }, 0);
  var invest = vendus.reduce(function(s,v){ return s + vehRevient(v); }, 0);
  var rentab = invest > 0 ? (marge / invest * 100) : 0;

  $('parc-kpis').innerHTML =
      kpiCard('Véhicules en parc', String(enParc.length), enParc.length + ' / ' + all.length + ' au total', '')
    + kpiCard('Capital immobilisé', fmt(immo), 'Achat + frais des véhicules non vendus', 'orange')
    + kpiCard('CA revente', fmt(ca), vendus.length + ' véhicule' + (vendus.length > 1 ? 's' : '') + ' vendu' + (vendus.length > 1 ? 's' : ''), 'blue')
    + kpiCard('Marge réalisée', fmt(marge), rentab ? 'Rentabilité ' + rentab.toFixed(1).replace('.', ',') + ' %' : '—', marge >= 0 ? 'green' : 'orange');

  // Liste filtrée
  var q = ($('parc-search') && $('parc-search').value || '').toLowerCase().trim();
  var list = all.filter(function(v) {
    if (parcFilter && (v.status||'en_stock') !== parcFilter) return false;
    if (!q) return true;
    return [v.brand, v.model, v.plate, v.vin, v.notes, v.year].join(' ').toLowerCase().indexOf(q) !== -1;
  });
  list.sort(function(a, b) {
    var av = (a.status||'') === 'vendu', bv = (b.status||'') === 'vendu';
    if (av !== bv) return av ? 1 : -1;
    return String(b.purchase_date || b.created_at || '').localeCompare(String(a.purchase_date || a.created_at || ''));
  });

  if (!list.length) {
    grid.innerHTML = '<div class="parc-empty">'
      + (all.length ? 'Aucun véhicule ne correspond à ce filtre.' : '🚗 Aucun véhicule pour l\'instant.<br/>Clique sur « + Ajouter un véhicule » pour démarrer ton suivi achat / revente.')
      + '</div>';
    return;
  }
  grid.innerHTML = list.map(vehCard).join('');
}

function kpiCard(label, val, sub, color) {
  return '<div class="sc">'
    + '<div class="sc-label">' + escHtml(label) + '</div>'
    + '<div class="sc-val ' + (color||'') + '">' + escHtml(val) + '</div>'
    + '<div class="sc-sub">' + escHtml(sub||'') + '</div>'
    + '</div>';
}

function vehCard(v) {
  var st     = VEH_ST[v.status] || VEH_ST.en_stock;
  var cover  = vehCover(v);
  var marge  = vehMarge(v);
  var nPhoto = (v.photos || []).length;
  var sub    = [v.year, v.plate ? String(v.plate).toUpperCase() : '', v.mileage ? Number(v.mileage).toLocaleString('fr-FR') + ' km' : '']
                 .filter(Boolean).join(' · ');

  return '<div class="veh-card" onclick="openVehModal(\'' + escHtml(String(v.id)).replace(/'/g, '&#39;') + '\')">'
    + '<div class="veh-cover"' + (cover ? ' style="background-image:url(\'' + escHtml(cover) + '\')"' : '') + '>'
      + (cover ? '' : '🚗')
      + '<span class="vst vst-' + (v.status || 'en_stock') + '">' + st.i + ' ' + escHtml(st.l) + '</span>'
      + (nPhoto > 1 ? '<span class="veh-cover-count">📷 ' + nPhoto + '</span>' : '')
    + '</div>'
    + '<div class="veh-card-body">'
      + '<div class="veh-title">' + escHtml(vehLabel(v)) + '</div>'
      + '<div class="veh-sub">' + escHtml(sub || '—') + '</div>'
      + '<div class="veh-lines">'
        + '<div class="veh-line"><span>Achat' + (v.purchase_date ? ' · ' + fmtDate(v.purchase_date) : '') + '</span><b>' + fmt(parseFloat(v.purchase_price) || 0) + '</b></div>'
        + '<div class="veh-line"><span>Frais (' + (v.expenses || []).length + ')</span><b style="color:var(--orange)">' + fmt(vehFrais(v)) + '</b></div>'
        + '<div class="veh-line"><span>Prix de revient</span><b>' + fmt(vehRevient(v)) + '</b></div>'
        + (marge !== null ? '<div class="veh-line"><span>Vente' + (v.sale_date ? ' · ' + fmtDate(v.sale_date) : '') + '</span><b>' + fmt(parseFloat(v.sale_price) || 0) + '</b></div>' : '')
      + '</div>'
      + '<div class="veh-marge">'
        + '<span class="veh-marge-lbl">' + (marge !== null ? 'Marge nette' : 'À revendre à partir de') + '</span>'
        + '<span class="veh-marge-val" style="color:' + (marge === null ? 'var(--text)' : (marge >= 0 ? 'var(--green)' : 'var(--red)')) + '">'
          + (marge !== null ? (marge >= 0 ? '+' : '') + fmt(marge) : fmt(vehRevient(v)))
        + '</span>'
      + '</div>'
    + '</div>'
    + '</div>';
}

// ── Fiche véhicule ───────────────────────────────────────────
function openVehModal(id) {
  var v = id ? loadVehicules().find(function(x){ return String(x.id) === String(id); }) : null;
  vehIsNew   = !v;
  vehModalId = v ? v.id : String(Date.now());
  v = v || {};

  $('veh-modal-title').textContent = vehIsNew ? 'Nouveau véhicule' : '🚗 ' + vehLabel(v);
  $('veh-delete-btn').style.display = vehIsNew ? 'none' : '';

  $('v-brand').value          = v.brand || '';
  $('v-model').value          = v.model || '';
  $('v-year').value           = v.year || '';
  $('v-plate').value          = v.plate || '';
  $('v-vin').value            = v.vin || '';
  $('v-mileage').value        = v.mileage || '';
  $('v-status').value         = v.status || 'en_stock';
  $('v-purchase-date').value  = v.purchase_date || (vehIsNew ? today() : '');
  $('v-purchase-price').value = v.purchase_price != null ? v.purchase_price : '';
  $('v-sale-date').value      = v.sale_date || '';
  $('v-sale-price').value     = v.sale_price != null ? v.sale_price : '';
  $('v-notes').value          = v.notes || '';

  vehPhotos = (v.photos || []).slice();
  vehDocs   = (v.documents || []).slice();
  $('veh-photo-status').textContent = '';
  $('veh-doc-status').textContent   = '';

  $('veh-exp-list').innerHTML = '';
  vehExpSeq = 0;
  (v.expenses || []).forEach(function(e){ addExpRow(e); });

  renderVehPhotos();
  renderVehDocs();
  refreshVehRecap();
  $('veh-modal').classList.add('open');
}

function closeVehModal() {
  $('veh-modal').classList.remove('open');
}

function onVehStatusChange() {
  if ($('v-status').value === 'vendu' && !$('v-sale-date').value) $('v-sale-date').value = today();
  refreshVehRecap();
}

// ── Frais ────────────────────────────────────────────────────
function addExpRow(e) {
  e = e || {};
  var id = 'exp' + (++vehExpSeq);
  var div = document.createElement('div');
  div.className = 'exp-row';
  div.id = id;
  var opts = Object.keys(EXP_CATS).map(function(k) {
    return '<option value="' + k + '"' + ((e.category || 'reparation') === k ? ' selected' : '') + '>' + escHtml(EXP_CATS[k]) + '</option>';
  }).join('');
  div.innerHTML =
      '<select class="exp-cat">' + opts + '</select>'
    + '<input class="exp-label" type="text" placeholder="Désignation (ex : kit distribution)" value="' + escHtml(e.label || '') + '"/>'
    + '<input class="exp-amount" type="number" min="0" step="0.01" placeholder="0,00" value="' + (e.amount != null ? e.amount : '') + '" oninput="refreshVehRecap()"/>'
    + '<input class="exp-date" type="date" value="' + escHtml(e.date || e.expense_date || '') + '"/>'
    + '<button class="exp-del" onclick="removeExpRow(\'' + id + '\')" title="Supprimer">×</button>';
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
  var achat = parseFloat($('v-purchase-price').value) || 0;
  var frais = collectExpenses().reduce(function(s, e){ return s + e.amount; }, 0);
  var rev   = achat + frais;
  var vRaw  = $('v-sale-price').value;
  var vente = vRaw === '' ? null : (parseFloat(vRaw) || 0);

  $('veh-exp-total').textContent = fmt(frais);
  $('vr-achat').textContent   = fmt(achat);
  $('vr-frais').textContent   = fmt(frais);
  $('vr-revient').textContent = fmt(rev);
  $('vr-vente').textContent   = vente === null ? '—' : fmt(vente);

  var mEl = $('vr-marge'), pEl = $('vr-marge-pct');
  if (vente === null) {
    $('vr-marge-lbl').textContent = 'Marge nette';
    mEl.textContent = '—';
    mEl.style.color = 'var(--text-dim)';
    pEl.textContent = 'Renseigne un prix de vente';
    pEl.style.color = 'var(--text-dim)';
  } else {
    var marge = vente - rev;
    var pct   = rev > 0 ? (marge / rev * 100) : 0;
    $('vr-marge-lbl').textContent = marge >= 0 ? 'Marge nette' : 'Perte';
    mEl.textContent = (marge >= 0 ? '+' : '') + fmt(marge);
    mEl.style.color = marge >= 0 ? 'var(--green)' : 'var(--red)';
    pEl.textContent = (pct >= 0 ? '+' : '') + pct.toFixed(1).replace('.', ',') + ' %';
    pEl.style.color = marge >= 0 ? 'var(--green)' : 'var(--red)';
  }
}

// ── Enregistrement / suppression ─────────────────────────────
function saveVehFromModal() {
  var brand = $('v-brand').value.trim();
  var model = $('v-model').value.trim();
  if (!brand || !model) { alert('Marque et modèle sont obligatoires.'); return; }

  var existing = loadVehicules().find(function(x){ return String(x.id) === String(vehModalId); });
  var saleRaw  = $('v-sale-price').value;
  var status   = $('v-status').value;
  if (saleRaw !== '' && $('v-sale-date').value === '') $('v-sale-date').value = today();

  var v = {
    id:             vehModalId,
    brand:          brand,
    model:          model,
    year:           $('v-year').value ? parseInt($('v-year').value, 10) : null,
    plate:          $('v-plate').value.trim().toUpperCase(),
    vin:            $('v-vin').value.trim().toUpperCase(),
    mileage:        $('v-mileage').value ? parseInt($('v-mileage').value, 10) : null,
    status:         status,
    purchase_date:  $('v-purchase-date').value || '',
    purchase_price: parseFloat($('v-purchase-price').value) || 0,
    sale_date:      $('v-sale-date').value || '',
    sale_price:     saleRaw === '' ? null : (parseFloat(saleRaw) || 0),
    notes:          $('v-notes').value.trim(),
    expenses:       collectExpenses(),
    photos:         vehPhotos,
    documents:      vehDocs,
    created_at:     (existing && existing.created_at) || new Date().toISOString(),
  };

  persistVehicule(v);
  closeVehModal();
  renderParc();

  var marge = vehMarge(v);
  showNotifBanner('🚗', vehIsNew ? 'Véhicule ajouté' : 'Véhicule mis à jour',
    vehLabel(v) + ' — prix de revient ' + fmt(vehRevient(v)) + (marge !== null ? ' · marge ' + fmt(marge) : ''));
}

function deleteVehicule() {
  var v = loadVehicules().find(function(x){ return String(x.id) === String(vehModalId); });
  if (!v) { closeVehModal(); return; }
  if (!confirm('Supprimer définitivement ' + vehLabel(v) + ' ainsi que ses frais, photos et documents ?')) return;

  storeVehicules(loadVehicules().filter(function(x){ return String(x.id) !== String(vehModalId); }));
  if (db && syncOk) {
    db.collection('vehicules').doc(String(vehModalId)).delete()
      .catch(function(e){ console.warn('Firebase delete véhicule:', e); });
  }
  closeVehModal();
  renderParc();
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
  var label = file.name || 'document';
  var isPdf = file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(label));
  if (isPdf) {
    if (file.size > MAX_DOC_UPLOAD_BYTES) throw new Error(label + ' dépasse 4 Mo — compresse le PDF ou envoie-le en photo');
    return { base64: await fileToBase64(file), contentType: 'application/pdf' };
  }
  // Image (y compris HEIC si le navigateur sait la décoder) : réduite à
  // 2400 px, assez pour garder un document lisible.
  var img = await resizeImage(file, 2400);
  if (img && img.base64) return img;
  throw new Error('Format non accepté : ' + label + ' (PDF ou image JPEG/PNG)');
}

function uploadVehFile(payload) {
  return authedFetch('/.netlify/functions/upload-vehicule', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(payload),
  }).then(function(r) {
    return r.json().catch(function(){ return {}; }).then(function(j) {
      if (!r.ok) throw new Error(j.error || 'Upload échoué (' + r.status + ')');
      return j;
    });
  });
}

async function uploadVehPhotos(input) {
  var files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length) return;
  var status = $('veh-photo-status');

  for (var i = 0; i < files.length; i++) {
    status.textContent = 'Envoi ' + (i + 1) + '/' + files.length + '…';
    status.style.color = 'var(--text-dim)';
    try {
      // Le redimensionnement produit toujours du JPEG ; sinon on garde le
      // fichier tel quel, à condition que son type soit accepté.
      var img = await resizeImage(files[i], 1600);
      var ct  = img ? img.contentType : (files[i].type || '');
      if (!UPLOAD_EXT[ct]) throw new Error('Format non accepté : ' + (files[i].name || 'photo'));
      var b64  = img ? img.base64 : await fileToBase64(files[i]);
      var name = safeUploadName(files[i].name || 'photo', UPLOAD_EXT[ct]);
      var res = await uploadVehFile({
        fileBase64: b64, contentType: ct, kind: 'photo',
        vehiculeId: String(vehModalId), filename: name,
      });
      vehPhotos.push({ url: res.url, path: res.path, name: name, cover: vehPhotos.length === 0 });
      renderVehPhotos();
    } catch(e) {
      status.textContent = '✗ ' + e.message;
      status.style.color = 'var(--red)';
      return;
    }
  }
  status.textContent = '✓ ' + files.length + ' photo' + (files.length > 1 ? 's' : '') + ' ajoutée' + (files.length > 1 ? 's' : '') + ' — pense à enregistrer';
  status.style.color = 'var(--green)';
}

async function uploadVehDocs(input) {
  var files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  if (!files.length) return;
  var status = $('veh-doc-status');
  var type   = $('v-doc-type').value;

  for (var i = 0; i < files.length; i++) {
    status.textContent = 'Envoi ' + (i + 1) + '/' + files.length + '…';
    status.style.color = 'var(--text-dim)';
    try {
      var prep = await prepareDocUpload(files[i]);
      var ct   = prep.contentType;
      var name = safeUploadName(files[i].name || 'document', UPLOAD_EXT[ct]);
      var res = await uploadVehFile({
        fileBase64: prep.base64,
        contentType: ct,
        kind: 'document',
        vehiculeId: String(vehModalId),
        filename: name,
      });
      vehDocs.push({ url: res.url, path: res.path, name: name, type: type });
      renderVehDocs();
    } catch(e) {
      status.textContent = '✗ ' + e.message;
      status.style.color = 'var(--red)';
      return;
    }
  }
  status.textContent = '✓ ' + files.length + ' document' + (files.length > 1 ? 's' : '') + ' ajouté' + (files.length > 1 ? 's' : '') + ' — pense à enregistrer';
  status.style.color = 'var(--green)';
}

function renderVehPhotos() {
  var el = $('veh-photo-list');
  if (!vehPhotos.length) {
    el.innerHTML = '<div style="color:var(--text-muted);font-size:12px">Aucune photo.</div>';
    return;
  }
  el.innerHTML = vehPhotos.map(function(p, i) {
    return '<div class="veh-thumb' + (p.cover ? ' cover' : '') + '" style="background-image:url(\'' + escHtml(p.url) + '\')">'
      + '<div class="veh-thumb-acts">'
        + '<button onclick="setVehCover(' + i + ')" title="Photo principale">' + (p.cover ? '★' : '☆') + '</button>'
        + '<button onclick="openVehPhoto(' + i + ')" title="Ouvrir">⤢</button>'
        + '<button onclick="removeVehPhoto(' + i + ')" title="Retirer">🗑</button>'
      + '</div></div>';
  }).join('');
}

function openVehPhoto(i) {
  if (vehPhotos[i]) window.open(vehPhotos[i].url, '_blank', 'noopener');
}

function setVehCover(i) {
  vehPhotos.forEach(function(p, j){ p.cover = (i === j); });
  renderVehPhotos();
}

function removeVehPhoto(i) {
  var wasCover = vehPhotos[i] && vehPhotos[i].cover;
  vehPhotos.splice(i, 1);
  if (wasCover && vehPhotos.length) vehPhotos[0].cover = true;
  renderVehPhotos();
}

function renderVehDocs() {
  var el = $('veh-doc-list');
  if (!vehDocs.length) {
    el.innerHTML = '<div style="color:var(--text-muted);font-size:12px">Aucun document.</div>';
    return;
  }
  el.innerHTML = vehDocs.map(function(d, i) {
    return '<div class="veh-doc">'
      + '<span>' + (String(d.name||'').toLowerCase().endsWith('.pdf') ? '📄' : '🖼️') + '</span>'
      + '<a href="' + escHtml(d.url) + '" target="_blank" rel="noopener">' + escHtml(d.name || 'document') + '</a>'
      + '<span style="color:var(--text-muted);font-size:11px">' + escHtml(DOC_TYPES[d.type] || 'Autre') + '</span>'
      + '<button class="exp-del" onclick="removeVehDoc(' + i + ')" title="Retirer">×</button>'
      + '</div>';
  }).join('');
}

function removeVehDoc(i) {
  vehDocs.splice(i, 1);
  renderVehDocs();
}

// ── Export CSV ───────────────────────────────────────────────
function exportParcCSV() {
  var vehs = loadVehicules();
  if (!vehs.length) { alert('Aucun véhicule à exporter.'); return; }

  var rows = [['Marque','Modèle','Année','Immat','VIN','Km','Statut','Date achat','Prix achat','Total frais','Prix de revient','Date vente','Prix vente','Marge','Marge %','Détail frais','Notes']];
  vehs.forEach(function(v) {
    var frais = vehFrais(v), rev = vehRevient(v), marge = vehMarge(v);
    rows.push([
      v.brand||'', v.model||'', v.year||'', v.plate||'', v.vin||'', v.mileage||'',
      (VEH_ST[v.status] || VEH_ST.en_stock).l,
      v.purchase_date||'', (parseFloat(v.purchase_price)||0).toFixed(2),
      frais.toFixed(2), rev.toFixed(2),
      v.sale_date||'', v.sale_price != null ? (parseFloat(v.sale_price)||0).toFixed(2) : '',
      marge !== null ? marge.toFixed(2) : '',
      marge !== null && rev > 0 ? (marge / rev * 100).toFixed(1) : '',
      (v.expenses||[]).map(function(e){ return (EXP_CATS[e.category]||e.category) + ' : ' + (e.label||'') + ' = ' + (parseFloat(e.amount)||0).toFixed(2) + ' €'; }).join(' | '),
      v.notes||'',
    ]);
  });

  var csv = rows.map(function(r) {
    return r.map(function(c){ return '"' + String(c).replace(/"/g, '""') + '"'; }).join(';');
  }).join('\n');
  var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'AREPROG_parc_auto_' + today() + '.csv';
  a.click();
  showNotifBanner('⬇', 'Export CSV', vehs.length + ' véhicule' + (vehs.length > 1 ? 's' : '') + ' exporté' + (vehs.length > 1 ? 's' : ''));
}

// ── Reprise des données de vehicules.db (import unique) ──────
var VEH_SEED = [
  { id: 'seed-1', brand: 'FIAT', model: '500', year: 2013, plate: 'CX-084-LM', vin: 'ZFA3120000J037384',
    mileage: 119000, status: 'en_reparation', purchase_date: '2026-07-06', purchase_price: 350,
    sale_date: '', sale_price: null, notes: '', created_at: '2026-07-06T14:33:54.000Z',
    photos: [], documents: [],
    expenses: [
      { category: 'reparation',  label: 'Moteur occasion',              amount: 339,    date: '2026-07-06' },
      { category: 'reparation',  label: 'Bougies',                      amount: 36.96,  date: '2026-07-06' },
      { category: 'reparation',  label: 'Kit distribution + pompe à eau', amount: 45.24, date: '2026-07-06' },
      { category: 'reparation',  label: 'Essuie-glaces',                amount: 21.19,  date: '2026-07-06' },
      { category: 'reparation',  label: 'Filtres',                      amount: 30.88,  date: '2026-07-06' },
      { category: 'reparation',  label: 'Courroie accessoire',          amount: 12.36,  date: '2026-07-06' },
      { category: 'carte_grise', label: 'Carte grise',                  amount: 129.76, date: '2026-07-06' },
      { category: 'reparation',  label: 'Biellette de direction',       amount: 35.60,  date: '2026-07-06' },
      { category: 'reparation',  label: 'Amortisseur + coupelles',      amount: 134.16, date: '2026-07-07' },
      { category: 'transport',   label: 'Livraison',                    amount: 12,     date: '2026-07-07' },
      { category: 'reparation',  label: 'Pneus x4',                     amount: 164.02, date: '2026-07-07' },
      { category: 'assurance',   label: 'Assurance',                    amount: 58.47,  date: '2026-07-07' },
    ] },
  { id: 'seed-2', brand: 'SEAT', model: 'IBIZA', year: null, plate: '', vin: '',
    mileage: null, status: 'en_stock', purchase_date: '', purchase_price: 500,
    sale_date: '', sale_price: null, notes: '', created_at: '2026-07-08T22:31:56.000Z',
    photos: [], documents: [],
    expenses: [
      { category: 'reparation', label: 'Ligne d\'échappement', amount: 200, date: '2026-07-17' },
      { category: 'reparation', label: 'Autoradio',            amount: 60,  date: '2026-07-17' },
    ] },
];

// Importe les véhicules de l'ancienne base SQLite une seule fois.
// Le drapeau vit dans Firestore (config/vehicules_seed) pour éviter
// tout doublon si plusieurs appareils se connectent.
function seedVehiculesOnce() {
  if (!db || !syncOk) return;
  if (localStorage.getItem('ar_veh_seeded') === '1') return;

  db.collection('config').doc('vehicules_seed').get()
    .then(function(doc) {
      if (doc.exists) { localStorage.setItem('ar_veh_seeded', '1'); return null; }
      return db.collection('vehicules').limit(1).get().then(function(snap) {
        if (!snap.empty) {
          localStorage.setItem('ar_veh_seeded', '1');
          return db.collection('config').doc('vehicules_seed').set({ done: true, at: new Date().toISOString(), imported: 0 });
        }
        var batch = db.batch();
        VEH_SEED.forEach(function(v){ batch.set(db.collection('vehicules').doc(String(v.id)), v); });
        batch.set(db.collection('config').doc('vehicules_seed'), { done: true, at: new Date().toISOString(), imported: VEH_SEED.length });
        return batch.commit().then(function() {
          localStorage.setItem('ar_veh_seeded', '1');
          storeVehicules(VEH_SEED.slice());
          if ($('t-parc') && $('t-parc').classList.contains('on')) renderParc();
        });
      });
    })
    .catch(function(e){ console.warn('Seed véhicules:', e); });
}

// ── UI : hauteur réelle de la barre du haut (en-têtes de tableaux collants) ──
// Purement visuel : expose --tb-h pour que les en-têtes sticky se calent sous
// la barre, même quand les onglets passent sur deux lignes.
(function(){
  function majHauteurTopbar() {
    var tb = document.querySelector('#app .topbar');
    if (tb && tb.offsetHeight) document.documentElement.style.setProperty('--tb-h', tb.offsetHeight + 'px');
  }
  window.addEventListener('resize', majHauteurTopbar);
  document.addEventListener('DOMContentLoaded', function(){
    var tb = document.querySelector('#app .topbar');
    if (tb && window.ResizeObserver) new ResizeObserver(majHauteurTopbar).observe(tb);
    majHauteurTopbar();
  });
})();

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

function pushActiver() {
  if (_push.occupe) return;
  _push.occupe = true; renderPush();
  // requestPermission doit partir directement du clic (iOS).
  Notification.requestPermission().then(function(perm) {
    if (perm !== 'granted') throw new Error(perm === 'denied'
      ? 'Notifications refusées. Autorisez-les dans les réglages du téléphone (Notifications → AREPROG), puis réessayez.'
      : 'Autorisation non donnée.');
    return (_push.info ? Promise.resolve(_push.info) : pushApi());
  }).then(function(info) {
    _push.info = info;
    return pushAbonnementLocal().then(function(old) { return old ? old.unsubscribe() : null; }).then(function() { return pushSAbonner(info.publicKey); });
  }).then(function(sub) {
    _push.endpoint = sub.endpoint;
    return pushApi({ action: 'abonner', subscription: sub.toJSON(), appareil: pushNomAppareil() });
  }).then(function() {
    return pushApi({ action: 'test', endpoint: _push.endpoint }).catch(function(){});
  }).then(function() { return pushApi(); }).then(function(info) {
    _push.info = info;
    showNotifBanner('🔔', 'Notifications activées', 'Une notification d\'essai vient d\'être envoyée sur cet appareil.');
  }).catch(function(e) {
    alert('⚠️ ' + (e.message || 'Activation impossible.'));
  }).then(function() { _push.occupe = false; pushNudge(); renderPush(); });
}

function pushDesactiver() {
  if (!confirm('Ne plus recevoir de notifications sur cet appareil ?')) return;
  pushAbonnementLocal().then(function(sub) {
    var ep = (sub && sub.endpoint) || _push.endpoint;
    return (sub ? sub.unsubscribe() : Promise.resolve()).then(function() { return ep ? pushApi({ action: 'desabonner', endpoint: ep }) : null; });
  }).then(function() { _push.endpoint = ''; return pushApi(); })
    .then(function(i) { _push.info = i; pushNudge(); renderPush(); })
    .catch(function(e) { alert('⚠️ ' + e.message); });
}

function pushTester() {
  if (!_push.endpoint) return;
  pushApi({ action: 'test', endpoint: _push.endpoint })
    .then(function() { showNotifBanner('🔔', 'Essai envoyé', 'La notification doit arriver dans quelques secondes.'); })
    .catch(function(e) { alert('⚠️ ' + e.message); });
}

function pushBasculerType(type, el) {
  el.disabled = true;
  pushApi({ action: 'type', endpoint: _push.endpoint, type: type, actif: el.checked })
    .then(function() { return pushApi(); }).then(function(i) { _push.info = i; })
    .catch(function(e) { el.checked = !el.checked; alert('⚠️ ' + e.message); })
    .then(function() { el.disabled = false; renderPush(); });
}

// L'id serveur d'un abonnement est sha256(endpoint)[0..32] : calculé ici
// pour reconnaître « cet appareil » dans la liste.
var _pushIdLocal = { ep: '', id: '' };
function pushIdLocal() { return _pushIdLocal.ep === _push.endpoint ? _pushIdLocal.id : ''; }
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
  if (!pushSupporte()) {
    if (pushEstIOS() && !pushEnAppli()) return { ok: false, html: 'Sur iPhone, les notifications ne marchent que depuis l\'appli : dans Safari, touchez <b>Partager</b> → <b>Sur l\'écran d\'accueil</b>, puis ouvrez AREPROG depuis l\'icône et revenez ici.' };
    return { ok: false, html: 'Ce navigateur ne gère pas les notifications push.' };
  }
  if (Notification.permission === 'denied') return { ok: false, html: 'Notifications bloquées pour ce site : autorisez-les dans les réglages du navigateur / du téléphone.' };
  if (_push.endpoint) return { ok: true, html: '✅ Activées — vous êtes prévenu ici à chaque RDV, demande, réparation, commande ou paiement.' };
  return { ok: false, html: 'Désactivées sur cet appareil. Activez-les pour être prévenu sans passer par vos mails.' };
}

function renderPush() {
  if (!$('push-card')) return;
  var e = pushEtatTexte(), dispo = pushSupporte() && Notification.permission !== 'denied';
  $('push-etat').innerHTML = e.html;
  $('push-actions').innerHTML = !dispo ? ''
    : _push.endpoint
      ? '<button class="btn-s btn-sm" onclick="pushTester()">Envoyer un essai</button> <button class="btn-s btn-sm" onclick="pushDesactiver()">Désactiver</button>'
      : '<button class="btn-p btn-sm" onclick="pushActiver()"' + (_push.occupe ? ' disabled' : '') + '>' + (_push.occupe ? 'Activation…' : '🔔 Activer les notifications') + '</button>';
  var info = _push.info;
  if (!info) { $('push-types').innerHTML = ''; $('push-appareils').innerHTML = ''; return; }
  pushCalculerIdLocal().then(function(idLocal) {
    var moi = (info.appareils || []).find(function(a){ return a.id === idLocal; });
    $('push-types').innerHTML = moi ? '<div class="push-sous">Recevoir sur cet appareil :</div><div class="push-grid">' + info.types.map(function(t) {
      var actif = !(moi.off || {})[t.id];
      return '<label class="push-type"><span>' + escHtml(t.titre) + '</span><span class="ma-switch"><input type="checkbox"' + (actif ? ' checked' : '')
        + ' onchange="pushBasculerType(\'' + escHtml(t.id) + '\', this)"/><span></span></span></label>';
    }).join('') + '</div>' : '';
    var autres = info.appareils || [];
    $('push-appareils').innerHTML = autres.length ? '<div class="push-sous">Appareils abonnés (' + autres.length + ') :</div><ul class="push-liste">' + autres.map(function(a) {
      return '<li><span>' + escHtml(a.appareil || 'Appareil') + (a.id === idLocal ? ' <b>(celui-ci)</b>' : '')
        + '<small>' + (a.lastOkAt ? 'dernière notif. ' + escHtml(fmtSentMailDate(a.lastOkAt)) : 'depuis ' + escHtml(fmtSentMailDate(a.createdAt)))
        + (a.erreur ? ' · ⚠️ ' + escHtml(a.erreur) : '') + '</small></span>'
        + (a.id === idLocal ? '' : '<button class="ma-lien" onclick="pushRetirer(\'' + escHtml(a.id) + '\')">retirer</button>') + '</li>';
    }).join('') + '</ul>' : '';
  });
}

function pushRetirer(id) {
  if (!confirm('Retirer cet appareil ? Il ne recevra plus de notifications.')) return;
  pushApi({ action: 'retirer', id: id }).then(function() { return pushApi(); })
    .then(function(i) { _push.info = i; renderPush(); }).catch(function(e) { alert('⚠️ ' + e.message); });
}

function chargerPush() {
  renderPush();
  pushApi().then(function(i) { _push.info = i; _push.charge = true; })
    .then(pushAbonnementLocal).then(function(sub) {
      // Abonné localement mais inconnu du serveur : on ne le compte pas comme actif.
      _push.endpoint = sub && (_push.info.appareils || []).length ? sub.endpoint : '';
      return pushCalculerIdLocal();
    }).then(function(id) {
      if (_push.endpoint && !(_push.info.appareils || []).some(function(a){ return a.id === id; })) _push.endpoint = '';
      renderPush();
    }).catch(function(e) { $('push-etat').textContent = '⚠️ ' + e.message; });
}

// Rappel sur « Aujourd'hui » tant que cet appareil n'est pas abonné.
function pushNudge() {
  var el = $('push-nudge');
  if (!el) return;
  var masque = localStorage.getItem('ar_push_nudge') === 'off';
  var iosHorsAppli = pushEstIOS() && !pushEnAppli();
  var montrer = !masque && !_push.endpoint && (iosHorsAppli || (pushSupporte() && Notification.permission !== 'denied'));
  el.hidden = !montrer;
  if (!montrer) return;
  el.innerHTML = '<span>🔔 <b>Recevez les RDV et nouvelles demandes en notification sur ce téléphone</b>'
    + (iosHorsAppli ? ' — d\'abord : Safari → Partager → « Sur l\'écran d\'accueil », puis ouvrez AREPROG depuis l\'icône.' : '') + '</span>'
    + (iosHorsAppli ? '' : '<button class="btn-p btn-sm" onclick="pushActiver()">Activer</button>')
    + '<button class="ma-lien" onclick="localStorage.setItem(\'ar_push_nudge\',\'off\');pushNudge()">Plus tard</button>';
}

// Lien direct (notification) : /gestion?onglet=<id d'onglet>
function ouvrirOngletDepuisUrl(url) {
  var m = /[?&]onglet=([a-z]+)/.exec(url || location.search);
  if (!m || TABS.indexOf(m[1]) < 0) return;
  if (!url) history.replaceState(null, '', location.pathname);
  showTab(m[1]);
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', function(e) {
    if (e.data && e.data.type === 'OUVRIR_URL') ouvrirOngletDepuisUrl(e.data.url);
  });
}
