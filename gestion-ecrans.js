// ══════════════════════════════════════════════════════════════════════
//  GESTION : NAVIGATION ET ÉCRANS (chargé après gestion-ui.js et gestion.js)
//   1. Navigation        2. Recherche et raccourcis   3. Ventes
//   4. Demandes du site  5. À faire et accueil        6. Dossiers
//   7. Boutique          8. Clients                   9. Finances
//  10. Réglages            11. Fichiers
// ══════════════════════════════════════════════════════════════════════

// ── 1. NAVIGATION ─────────────────────────────────────────────────────
// Chaque écran est un <div class="tc" id="t-<nom>">.
//   titre   : affiché dans la barre du haut au téléphone
//   menu    : bouton du menu à allumer quand l'écran n'a pas le sien
//   ouvrir  : remplit l'écran à son ouverture
//   relire  : redessine l'écran quand les données changent (jamais les champs de saisie)
// Ajouter un écran : son <div> dans gestion.html, sa ligne ici, et un bouton
// data-tab dans le menu (ou une carte dans Réglages).
var ECRANS = {
  today:       { titre: 'Accueil', ouvrir: renderToday, relire: renderToday },
  envois:      { titre: 'Envois à valider', menu: 'today', ouvrir: renderEnvois, relire: renderEnvois },
  agenda:      { titre: 'Agenda', ouvrir: renderAgenda, relire: renderAgenda },
  reparations: { titre: 'Dossiers', ouvrir: ouvrirDossiers, relire: paintReparations },
  boutique:    { titre: 'Boutique', ouvrir: ouvrirBoutique, relire: paintBoutique },
  demandes:    { titre: 'Demandes du site', ouvrir: ouvrirDemandes, relire: paintDemandes },
  carnet:      { titre: 'Clients', ouvrir: renderCarnet, relire: renderCarnet },
  client:      { titre: 'Client', menu: 'carnet', relire: renderClient },
  fichiers:    { titre: 'Fichiers', ouvrir: ouvrirFichiers, relire: renderFichiers },
  form:        { titre: 'Document' },
  liste:       { titre: 'Ventes', ouvrir: ouvrirListe, relire: renderListe },
  stats:       { titre: 'Finances', ouvrir: renderStats, relire: renderStats },
  mail:        { titre: 'E-mails', ouvrir: initMailTab },
  envoyes:     { titre: 'E-mails', menu: 'mail', ouvrir: function() { loadSentMails(false); } },
  mailsauto:   { titre: 'E-mails', menu: 'mail', ouvrir: function() { chargerPush(); loadMailsAuto(false); } },
  parc:        { titre: 'Parc auto', ouvrir: renderParc, relire: renderParc },
  codage:      { titre: 'Options codage', ouvrir: initCodageTab },
  reglages:    { titre: 'Réglages', ouvrir: renderReglages },
  services:    { titre: 'Catalogue', menu: 'reglages', ouvrir: renderCatEditor },
  template:    { titre: 'Modèle de document', menu: 'reglages', ouvrir: function() { if (!_tplModifie) fillTplForm(loadTemplate()); } },
  search:      { titre: 'Recherche', ouvrir: ouvrirRecherche }
};

function ongletCourant() {
  var on = document.querySelector('.main > .tc.on');
  return on ? on.id.slice(2) : '';
}

function showTab(t) {
  if (t === 'dash') t = 'today'; // ancien tableau de bord
  if (!ECRANS[t]) return;
  var avant = ongletCourant(), venait = etatEcran();
  fermerMenu();
  fermerCoulisse();
  fermerPanneau();
  if (avant === 'mailsauto' && t !== avant) maArreterDirect();
  if (t === 'form' && avant !== 'form') _avantForm = venait;
  document.querySelectorAll('.main > .tc').forEach(function(x) { x.classList.toggle('on', x.id === 't-' + t); });
  if (ECRANS[t].ouvrir) ECRANS[t].ouvrir();
  peindreSegs();
  syncNav();
  majTitreEcran();
  if (t === 'form') formRetourTexte();
  if (avant !== t) window.scrollTo(0, 0);
  noterHistorique();
}

// Bouton du menu qui correspond à l'écran affiché : [onglet, vue]
function menuCourant() {
  var t = ongletCourant();
  if (t === 'form') return ['liste', { facture: 'factures', ordre: 'ordres' }[$('f-type').value] || 'devis'];
  if (t === 'liste') return VENTES[_ventes.vue].finances ? ['stats', ''] : ['liste', _ventes.vue];
  return [(ECRANS[t] || {}).menu || t, ''];
}

function syncNav() {
  var m = menuCourant();
  document.querySelectorAll('.side .nb[data-tab],.bn-item[data-tab]').forEach(function(b) {
    var on = b.dataset.groupe === 'ventes' ? (m[0] === 'liste' && m[1] !== 'ordres') || m[0] === 'demandes'
      : b.dataset.tab === m[0] && (b.dataset.view || '') === m[1];
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  if (document.querySelector('#side-plus .on')) $('side-plus').open = true;
  majBadgesNav();
}

function navGo(btn) {
  if (btn.dataset.groupe === 'ventes') { SEGS.ventes.aller(_venteDerniere); return; }
  if (btn.dataset.tab === 'liste') { ouvrirVentes(btn.dataset.view); return; }
  showTab(btn.dataset.tab);
}

function titreEcran() {
  var t = ongletCourant();
  if (t === 'form') return $('form-h').textContent;
  if (t === 'liste') return VENTES[_ventes.vue].titre;
  if (t === 'client') { var c = clientOuvert(); return c ? c.nom : 'Client'; }
  return (ECRANS[t] || {}).titre || '';
}

function majTitreEcran() { $('tb-titre').textContent = titreEcran(); }

// Pastilles du menu : ce qui attend une action de votre part
function majBadgesNav() {
  var n = { demandes: 0, reparations: 0, boutique: 0 };
  listeAFaire().forEach(function(x) { if (x.ecran in n) n[x.ecran]++; });
  Object.keys(n).forEach(function(k) {
    document.querySelectorAll('[data-badge="' + k + '"]').forEach(function(b) { b.textContent = n[k] > 99 ? '99+' : n[k]; b.hidden = !n[k]; });
  });
}

// ── Sous-vues d'un écran : <div class="seg" data-seg="<nom>"> ──
var SEGS = {
  ventes: {
    vues: [['demandes', 'Demandes'], ['devis', 'Devis'], ['factures', 'Factures']],
    courante: function() { return ongletCourant() === 'demandes' ? 'demandes' : _ventes.vue; },
    aller: function(v) { if (v === 'demandes') showTab('demandes'); else ouvrirVentes(v); },
    n: function(v) { return v === 'demandes' ? demandesNouvelles().length : 0; }
  },
  finances: {
    vues: [['bilan', 'Vue d\'ensemble'], ['impayes', 'À encaisser'], ['encaissements', 'Encaissements']],
    courante: function() { return ongletCourant() === 'stats' ? 'bilan' : _ventes.vue; },
    aller: function(v) { if (v === 'bilan') showTab('stats'); else ouvrirVentes(v); }
  },
  dossiers: {
    vues: [['dossiers', 'Dossiers'], ['comptes', 'Comptes clients'], ['mensuel', 'Facturation pro'], ['avis', 'Avis clients'], ['stats', 'Chiffres']],
    courante: function() { return _dossiers.vue; },
    aller: function(v) { _dossiers.vue = v; showTab('reparations'); },
    n: function(v) { return v === 'avis' ? avisEnAttente() : v === 'comptes' ? comptesProNouveaux().length : 0; }
  },
  boutique: {
    vues: [['commandes', 'Commandes'], ['stock', 'Stock'], ['pros', 'Pros à 30 jours'], ['bord', 'Chiffres']],
    courante: function() { return _boutique.vue; },
    aller: function(v) { _boutique.vue = v; showTab('boutique'); },
    n: function(v) { return v === 'stock' ? btqEpuises() : v === 'pros' ? btqRetards30j() : 0; }
  },
  emails: {
    vues: [['mail', 'Écrire'], ['envoyes', 'Envoyés'], ['mailsauto', 'Automatiques']],
    courante: ongletCourant,
    aller: function(v) { showTab(v); }
  }
};

function peindreSegs() {
  var t = ongletCourant();
  document.querySelectorAll('.tc.on .seg[data-seg]').forEach(function(el) {
    var nom = el.dataset.seg, s = SEGS[nom];
    // L'écran des listes sert aux ventes et aux finances ; les ordres n'ont pas de sous-vue
    if (t === 'liste' && (_ventes.vue === 'ordres' || (nom === 'finances') !== !!VENTES[_ventes.vue].finances)) { el.innerHTML = ''; return; }
    var c = s.courante();
    el.innerHTML = s.vues.map(function(v) {
      var n = s.n ? s.n(v[0]) : 0;
      return '<button type="button" class="seg-b' + (v[0] === c ? ' on' : '') + '"' + (v[0] === c ? ' aria-current="true"' : '')
        + ' onclick="SEGS.' + nom + '.aller(\'' + v[0] + '\')">' + v[1] + (n ? ' <span class="seg-n is-new">' + n + '</span>' : '') + '</button>';
    }).join('');
    var on = el.querySelector('.on');
    if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  });
}

// ── Mise à jour de l'affichage quand les données changent ──
var _rafraichirT = null, _panneauRelire = null;
function rafraichir() {
  clearTimeout(_rafraichirT);
  _rafraichirT = setTimeout(function() {
    var t = ongletCourant();
    if (!t || $('app').style.display !== 'block') return;
    if (t === 'form') formActualiser();
    else if (ECRANS[t].relire) ECRANS[t].relire();
    if (_panneauRelire && panneauOuvert(_panneauRelire.cle)) _panneauRelire.fn();
    relireFichiers();
    peindreSegs();
    majBadgesNav();
  }, 40);
}

// Fiche latérale qui se met à jour toute seule tant qu'elle est ouverte
function fiche(cle, fn) {
  _panneauRelire = { cle: cle, fn: fn };
  fn();
}

// ── Menu du téléphone ──
function ouvrirCoulisse() {
  document.body.classList.add('coulisse');
  document.querySelector('.side-x').focus();
}
function fermerCoulisse() {
  if (!document.body.classList.contains('coulisse')) return false;
  document.body.classList.remove('coulisse');
  return true;
}

// Bouton « + Nouveau ». Depuis la fiche d'un client, tout part déjà à son nom.
function menuNouveau(ancre) {
  var cl = ongletCourant() === 'client' ? clientOuvert() : null;
  var doc = function(type) { return function() { if (cl) selectClientAndGo(cl.id, type); else newDoc(type); }; };
  ouvrirMenu(ancre, [
    { texte: 'Devis', icone: 'file', fn: doc('devis') },
    { texte: 'Facture', icone: 'receipt', fn: doc('facture') },
    { texte: 'Rendez-vous', icone: 'calendar', fn: function() { nouveauRdv(cl); } },
    { texte: 'Dossier de réparation', icone: 'cpu', aide: 'Un boîtier confié à l\'atelier', fn: function() { ccNouveau('demande', cl); } },
    '-',
    { texte: 'Client', icone: 'user', fn: function() { openAddClientModal(); } },
    { texte: 'E-mail', icone: 'mail', fn: function() { showTab('mail'); if (cl) pickMailClient(cl.id); } }
  ], cl ? 'Nouveau pour ' + cl.nom : 'Nouveau');
}

function nouveauRdv(cl, date) {
  if (date) { calDate = new Date(date); calSelected = new Date(date); }
  openRdvModal(null);
  if (cl) pickRdvClient(cl.id);
}

// ── Bouton « retour » du téléphone et du navigateur ──
// Il ferme d'abord ce qui est ouvert par-dessus, puis revient à l'écran d'avant.
var _histPret = false, _histMuet = false;

function etatEcran() { return { ecran: ongletCourant(), vue: _ventes.vue, client: _clientId }; }

function allerEtat(e) {
  if (e.ecran === 'liste') ouvrirVentes(e.vue);
  else if (e.ecran === 'client' && e.client) ouvrirClient(e.client);
  else showTab(ECRANS[e.ecran] ? e.ecran : 'today');
}

function noterHistorique() {
  if (!_histPret || _histMuet) return;
  var e = etatEcran(), a = history.state || {};
  if (a.ecran === e.ecran && (e.ecran !== 'liste' || a.vue === e.vue) && (e.ecran !== 'client' || a.client === e.client)) return;
  history.pushState(e, '');
}

function initHistorique() {
  history.replaceState({ racine: true }, '');
  history.pushState({ ecran: 'today' }, '');
  _histPret = true;
  window.addEventListener('popstate', function(ev) {
    var e = ev.state || {};
    if (fermerPremierPlan()) { history.pushState(etatEcran(), ''); return; }
    if (e.racine) {
      if (ongletCourant() === 'today') { history.back(); return; } // vraiment quitter
      e = { ecran: 'today' };
      history.pushState(e, '');
    }
    _histMuet = true;
    allerEtat(e);
    _histMuet = false;
  });
}

// Lien d'une notification : /gestion?onglet=<écran>&vue=<sous-vue>
function ouvrirOngletDepuisUrl(url) {
  var p = new URLSearchParams(url ? String(url).split('?')[1] || '' : location.search);
  var t = p.get('onglet'), vue = p.get('vue');
  if (t === 'dash') t = 'today';
  if (!t || !ECRANS[t]) return;
  if (!url) history.replaceState(history.state, '', location.pathname);
  if (t === 'liste') ouvrirVentes(VENTES[vue] ? vue : 'factures');
  else if (t === 'reparations') SEGS.dossiers.aller(SEGS.dossiers.vues.some(function(v) { return v[0] === vue; }) ? vue : 'dossiers');
  else showTab(t);
}

// Lien direct depuis Claude : /gestion?envoi=<id du document>
function ouvrirEnvoiDepuisUrl() {
  var m = /[?&]envoi=(\d+)/.exec(location.search);
  if (!m) return;
  history.replaceState(history.state, '', location.pathname);
  showTab('envois');
  ouvrirEnvoiPropose(Number(m[1]));
}

// ── Lecture partagée ──
// loadDocs() relit toute la liste sur l'appareil : trop lent à refaire pour
// chaque ligne d'un écran. lecture() la garde le temps d'un affichage, en
// lecture seule. Pour modifier une fiche, toujours partir de loadDocs().
var _lecture = null;
var LECTURES = {
  docs: loadDocs, clients: loadClients, rdvs: loadRdvs,
  facturesDeDevis: function() { return indexFactures(lecture('docs')); },
  facturesDeDossier: function() {
    var o = {};
    lecture('docs').forEach(function(d) {
      if (d.type !== 'facture' || d.statut === 'annulé') return;
      (d.demandeRefs && d.demandeRefs.length ? d.demandeRefs : d.demandeRef ? [d.demandeRef] : []).forEach(function(r) { (o[r] = o[r] || []).push(d); });
    });
    return o;
  },
  clientsPar: indexClients,
  docsParClient: function() { return parClient(lecture('docs'), function(d) { return clientIndexe(d.clientId, d.cn, d.ct, d.ce); }); },
  rdvsParClient: function() { return parClient(lecture('rdvs'), function(r) { return clientIndexe(r.clientId, r.clientNom, r.clientTel, r.clientEmail); }); },
  demandesParClient: function() { return parClient(_demandes || [], function(d) { return clientIndexe(null, (d.reparation && d.reparation.societe) || (d.pro && d.pro.societe) || d.nom, d.tel, d.email); }); },
  aFaire: calculerAFaire
};
function lecture(cle) {
  if (!_lecture) { _lecture = {}; setTimeout(oublierLecture, 0); }
  if (!(cle in _lecture)) _lecture[cle] = LECTURES[cle]();
  return _lecture[cle];
}
function oublierLecture() { _lecture = null; }

// ── Petits outils communs aux écrans ──
function pluriel(n, un, plusieurs) { return n + ' ' + (n > 1 ? plusieurs || un + 's' : un); }

// Jours écoulés depuis une date (0 = aujourd'hui, 1 = hier, négatif = à venir)
function joursDepuis(d) {
  if (!d) return null;
  var x = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + 'T12:00') : new Date(d);
  if (isNaN(x)) return null;
  var a = new Date(); a.setHours(12, 0, 0, 0);
  x.setHours(12, 0, 0, 0);
  return Math.round((a - x) / 86400000);
}

// « il y a 5 min », « hier », « il y a 4 jours », « le 12/11/2026 »
function ilYA(d) {
  var x = new Date(d), min = Math.round((Date.now() - x) / 60000), j = joursDepuis(d);
  if (isNaN(x)) return '';
  if (j <= 0) return min < 1 ? 'à l\'instant' : min < 60 ? 'il y a ' + min + ' min' : 'il y a ' + Math.round(min / 60) + ' h';
  return j === 1 ? 'hier' : j < 31 ? 'il y a ' + j + ' jours' : 'le ' + x.toLocaleDateString('fr-FR');
}

// Date lisible d'un jour : « aujourd'hui », « demain », « jeudi 24 déc. »
function jourLisible(iso) {
  var j = joursDepuis(iso);
  if (j === null) return '';
  if (j === 0) return 'aujourd\'hui';
  if (j === -1) return 'demain';
  if (j === 1) return 'hier';
  return new Date(iso + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' });
}

// Numéro au format international, pour WhatsApp
function telInter(t) {
  var n = String(t || '').replace(/[^\d+]/g, '');
  if (n[0] === '+') return n.slice(1);
  if (n.indexOf('00') === 0) return n.slice(2);
  return n[0] === '0' ? '33' + n.slice(1) : n;
}

function lienTel(t, classe) { return t ? '<a class="' + (classe || 'btn-s') + '" href="tel:' + escHtml(String(t).replace(/[^\d+]/g, '')) + '">' + icone('phone') + '<span>' + escHtml(t) + '</span></a>' : ''; }

// Bloc « rien à afficher »
function vide(ic, titre, texte, bouton) {
  return '<div class="empty">' + icone(ic) + '<b>' + titre + '</b>' + (texte ? '<div>' + texte + '</div>' : '') + (bouton || '') + '</div>';
}

// Rangée de filtres : [[valeur, libellé, nombre]]
function filtres(liste, courant, fn) {
  return '<div class="filter-bar" role="group" aria-label="Filtrer">' + liste.map(function(f) {
    var on = f[0] === courant;
    return '<button type="button" class="filter-chip' + (on ? ' active' : '') + '" aria-pressed="' + on + '" onclick="' + fn + '(\'' + f[0] + '\')">' + f[1]
      + (f[2] != null ? ' <span class="filter-count">' + f[2] + '</span>' : '') + '</button>';
  }).join('') + '</div>';
}

// Périodes au calendrier : ce mois commence le 1er, cette année le 1er janvier.
// Un mois précis des deux dernières années se choisit aussi (« 2026-10 »).
var PERIODES = [['', 'Toutes les dates'], ['mois', 'Ce mois-ci'], ['mois-1', 'Le mois dernier'], ['annee', 'Cette année'], ['annee-1', 'L\'année dernière']];
var MOIS_PRECIS = /^\d{4}-\d{2}$/;
function dansPeriode(iso, p) {
  if (!p) return true;
  var s = String(iso || '').slice(0, 10), n = new Date(), a = n.getFullYear();
  if (MOIS_PRECIS.test(p)) return s.slice(0, 7) === p;
  if (p === 'mois') return s.slice(0, 7) === jourISO(n).slice(0, 7);
  if (p === 'mois-1') return s.slice(0, 7) === jourISO(new Date(a, n.getMonth() - 1, 1)).slice(0, 7);
  return s.slice(0, 4) === String(p === 'annee' ? a : a - 1);
}
function choixPeriode(courante, fn) {
  var n = new Date(), mois = [], option = function(p) { return '<option value="' + p[0] + '"' + (p[0] === courante ? ' selected' : '') + '>' + p[1] + '</option>'; };
  for (var i = 2; i < 24; i++) { var k = moisCle(new Date(n.getFullYear(), n.getMonth() - i, 1)); mois.push([k, moisLibelle(k)]); }
  return '<select aria-label="Période" onchange="' + fn + '(this.value)">' + PERIODES.map(option).join('')
    + '<optgroup label="Un mois précis">' + mois.map(option).join('') + '</optgroup></select>';
}

function champRecherche(id, valeur, placeholder, fn) {
  return '<div class="rech">' + icone('search') + '<input type="search" id="' + id + '" value="' + escHtml(valeur) + '" placeholder="' + placeholder + '" aria-label="Rechercher" autocomplete="off" oninput="' + fn + '(this.value)"/></div>';
}

function telechargerCSV(nom, lignes) {
  // Un texte venu du site ne doit pas devenir une formule dans Excel
  var sur = function(c) { c = String(c == null ? '' : c); return /^[=+\-@]/.test(c) && !/^[+-]?[\d\s.,]+$/.test(c) ? '\'' + c : c; };
  var csv = lignes.map(function(r) { return r.map(function(c) { return '"' + sur(c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\n');
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' }));
  a.download = 'AREPROG_' + nom + '_' + today() + '.csv';
  a.click();
  setTimeout(function() { URL.revokeObjectURL(a.href); }, 5000);
}
// Nombre au format attendu par Excel en français
function nbCSV(n) { return (Number(n) || 0).toFixed(2).replace('.', ','); }

// Une ligne de liste s'ouvre aussi au clavier
document.addEventListener('keydown', function(e) {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.lig[tabindex],.dos[tabindex],.faire-i[tabindex],.rdvj li[tabindex]')) { e.preventDefault(); e.target.click(); }
});

// ── 2. RECHERCHE ET RACCOURCIS ────────────────────────────────────────
// Sans accents ni majuscules
function normQs(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }

// Rend une fonction qui dit si un texte répond à la recherche : tous les mots
// tapés s'y trouvent, ou le numéro (téléphone, plaque, référence, montant)
// quels que soient les espaces, tirets et points.
function chercheur(q) {
  var n = normQs(q).replace(/€/g, ' ').trim(), mots = n.split(/\s+/).filter(Boolean);
  var serre = n.replace(/[^a-z0-9]/g, ''), tel = chiffresTel(n), chiffre = serre.length >= 4 && /\d/.test(serre);
  return function() {
    var t = normQs(Array.prototype.slice.call(arguments).join(' '));
    if (mots.every(function(m) { return t.indexOf(m) >= 0; })) return true;
    if (!chiffre) return false;
    var s = t.replace(/[^a-z0-9]/g, '');
    return s.indexOf(serre) >= 0 || (!!tel && s.indexOf(tel) >= 0);
  };
}

function texteClient(cl) {
  return [cl.nom, cl.tel, cl.email, cl.ville, cl.adr, cl.siret, vehsDe(cl).map(function(v) { return [v.vm, v.vmo, v.vmot, v.van, v.vim, v.vin].join(' '); }).join(' ')].join(' ');
}
function parNom(a, b) { return String(a.nom || '').localeCompare(String(b.nom || ''), 'fr', { sensitivity: 'base' }); }

// Clients du carnet qui répondent à la recherche, par ordre alphabétique
function chercherClients(q) {
  var ok = chercheur(q || '');
  return lecture('clients').filter(function(c) { return !q || ok(texteClient(c)); }).sort(parNom);
}

// Montants d'un document tels qu'on les lit sur un relevé : « 1234,50 » et « 1234.50 »
function texteDoc(d) {
  var m = [d.ttc || 0, d.ht || 0].concat(docReglements(d).map(function(p) { return p.montant || 0; }));
  return [d.num, d.cn, d.ct, d.ce, d.cv, d.vm, d.vmo, d.vmot, d.vim, DOC_NOMS[d.type], d.nint,
    (d.lines || []).map(function(l) { return l.label + ' ' + (l.ref || ''); }).join(' '),
    docReglements(d).map(function(p) { return [p.mode, p.ref, p.note].join(' '); }).join(' '),
    m.map(function(x) { return x.toFixed(2) + ' ' + x.toFixed(2).replace('.', ','); }).join(' ')].join(' ');
}

function texteDossier(d) {
  var r = d.reparation || {};
  return [d.dossier, d.nom, d.tel, d.email, d.marque, d.modele, d.immat, d.ville, d.prestations.join(' '), r.boitierNom, r.ref, r.vin, r.societe, r.siret,
    r.suiviColis, r.suiviAller, r.codes, d.ecu && [d.ecu.ref, d.ecu.numero].join(' '), d.pro && d.pro.societe].join(' ');
}

// Résultats dans toute la gestion : { groupe, icone, titre, sous, run }
function resultatsRecherche(q) {
  if (normQs(q).trim().length < 2) return [];
  var ok = chercheur(q), out = [];
  var ajouter = function(groupe, ic, titre, sous, run) { out.push({ groupe: groupe, icone: ic, titre: titre, sous: sous.filter(Boolean).join(' · '), run: run }); };
  chercherClients(q).forEach(function(c) {
    ajouter('Clients', c.type === 'pro' ? 'building' : 'user', c.nom || 'Sans nom', [c.tel, vehsDe(c).map(nomVeh).join(', ')], function() { ouvrirClient(c.id); });
  });
  (_demandes || []).filter(function(d) { return ok(texteDossier(d)); }).forEach(function(d) {
    var r = d.reparation, ref = refDemande(d);
    if (r) ajouter('Dossiers et commandes', estBoutique(d) ? 'bag' : 'cpu', (d.dossier || 'Dossier') + ' · ' + (r.societe || d.nom), [r.boitierNom, repLibelle(repEtape(d), d)], function() { ouvrirDossier(ref); });
    else ajouter('Demandes du site', 'inbox', d.nom || 'Sans nom', [SOURCES[d.source] || SOURCES.contact, nomVehDemande(d), d.quand ? ilYA(d.quand) : ''], function() { ouvrirDossier(ref); });
  });
  loadDocs().filter(function(d) { return ok(texteDoc(d)); })
    .sort(function(a, b) { return String(b.date || '').localeCompare(String(a.date || '')); }).forEach(function(d) {
      ajouter('Documents', d.type === 'facture' ? 'receipt' : 'file', (d.num || 'Sans numéro') + ' · ' + (d.cn || 'Sans client'), [fmtDate(d.date), fmt(d.ttc), etatDoc(d).texte], function() { ouvrirDoc(d.id); });
    });
  loadRdvs().filter(function(r) { return ok(r.title, r.lieu, r.notes, (clientDuRdv(r) || {}).nom); })
    .sort(function(a, b) { return String(b.date || '').localeCompare(String(a.date || '')); }).forEach(function(r) {
      ajouter('Rendez-vous', 'calendar', r.title || 'Rendez-vous', [fmtDate(r.date) + (r.heure ? ' à ' + r.heure : ''), (clientDuRdv(r) || {}).nom], function() { ouvrirRdv(r.id); });
    });
  loadVehicules().filter(function(v) { return ok(v.brand, v.model, v.plate, v.vin, v.year, v.notes, (v.expenses || []).map(function(e) { return e.label; }).join(' ')); }).forEach(function(v) {
    ajouter('Parc auto', 'car', vehLabel(v), [String(v.plate || '').toUpperCase(), (VEH_ST[v.status] || VEH_ST.en_stock).l], function() { showTab('parc'); openVehModal(String(v.id)); });
  });
  return out;
}

// Client d'un rendez-vous ; pris en ligne, il est reconnu à son nom, téléphone ou e-mail
function clientDuRdv(r) {
  var l = lecture('clients');
  if (r.clientId) return l.find(function(c) { return c.id === r.clientId; }) || null;
  return r.clientNom ? clientDuDoc({ cn: r.clientNom, ct: r.clientTel, ce: r.clientEmail }, l) : null;
}

// Écrans et actions proposés dans la recherche rapide
var QS_ACTIONS = [
  ['Nouveau devis', 'file', function() { newDoc('devis'); }, 'creer'],
  ['Nouvelle facture', 'receipt', function() { newDoc('facture'); }, 'creer'],
  ['Nouveau rendez-vous', 'calendar', function() { nouveauRdv(); }, 'agenda rdv creer'],
  ['Nouveau client', 'user', function() { openAddClientModal(); }, 'creer ajouter'],
  ['Nouveau dossier de réparation', 'cpu', function() { ccNouveau('demande'); }, 'creer boitier'],
  ['Accueil', 'home', function() { showTab('today'); }, 'a faire'],
  ['Agenda', 'calendar', function() { showTab('agenda'); }, 'rdv rendez-vous planning'],
  ['Dossiers', 'cpu', function() { SEGS.dossiers.aller('dossiers'); }, 'reparations boitiers'],
  ['Comptes clients', 'building', function() { SEGS.dossiers.aller('comptes'); }, 'espace client pro'],
  ['Avis clients', 'star', function() { SEGS.dossiers.aller('avis'); }, ''],
  ['Facturation pro du mois', 'receipt', function() { SEGS.dossiers.aller('mensuel'); }, 'groupee mensuelle'],
  ['Clients', 'users', function() { showTab('carnet'); }, 'carnet'],
  ['Fichiers', 'folder', function() { showTab('fichiers'); }, 'photos videos papiers documents carte grise'],
  ['Demandes du site', 'inbox', function() { showTab('demandes'); }, 'contact simulateur'],
  ['Devis', 'file', function() { ouvrirVentes('devis'); }, ''],
  ['Factures', 'receipt', function() { ouvrirVentes('factures'); }, ''],
  ['À encaisser', 'card', function() { ouvrirVentes('impayes'); }, 'impayes retard relance'],
  ['Encaissements', 'euro', function() { ouvrirVentes('encaissements'); }, 'paiements releve pointage'],
  ['Finances', 'chart', function() { showTab('stats'); }, 'chiffre affaires stats'],
  ['Boutique', 'bag', function() { SEGS.boutique.aller('commandes'); }, 'commandes'],
  ['Stock de la boutique', 'box', function() { SEGS.boutique.aller('stock'); }, ''],
  ['Écrire un e-mail', 'mail', function() { showTab('mail'); }, ''],
  ['E-mails envoyés', 'mail', function() { showTab('envoyes'); }, 'historique'],
  ['E-mails automatiques', 'bell', function() { showTab('mailsauto'); }, 'notifications'],
  ['Ordres de réparation', 'wrench', function() { ouvrirVentes('ordres'); }, ''],
  ['Parc auto', 'car', function() { showTab('parc'); }, 'achat revente'],
  ['Options codage', 'bolt', function() { showTab('codage'); }, 'vag'],
  ['Catalogue', 'tag', function() { showTab('services'); }, 'prestations prix'],
  ['Modèle de document', 'note', function() { showTab('template'); }, 'template entete cgv'],
  ['Réglages', 'settings', function() { showTab('reglages'); }, 'theme sombre raccourcis deconnexion']
];

var _qsItems = [], _qsSel = 0, _qsRetour = null;

function openQuickSearch() {
  var m = $('qs-modal');
  if (!m.hidden) { $('qs-input').select(); return; }
  fermerCoulisse();
  _qsRetour = document.activeElement;
  m.hidden = false;
  document.body.classList.add('qs-open');
  $('qs-input').value = '';
  qsRender();
  $('qs-input').focus();
}

function closeQuickSearch() {
  var m = $('qs-modal');
  if (m.hidden) return;
  m.hidden = true;
  document.body.classList.remove('qs-open');
  if (_qsRetour && document.contains(_qsRetour)) try { _qsRetour.focus({ preventScroll: true }); } catch (e) {}
  _qsRetour = null;
}

function qsRender() {
  var q = $('qs-input').value.trim(), ok = chercheur(q), vus = {};
  var res = resultatsRecherche(q).filter(function(r) { vus[r.groupe] = (vus[r.groupe] || 0) + 1; return vus[r.groupe] <= 6; });
  var aller = QS_ACTIONS.filter(function(a) { return ok(a[0], a[3]); }).slice(0, q ? 4 : 99)
    .map(function(a) { return { groupe: 'Aller à', icone: a[1], titre: a[0], sous: '', run: a[2] }; });
  _qsItems = res.concat(aller);
  var groupe = '';
  $('qs-list').innerHTML = (q.length > 1 && !res.length ? '<div class="qs-empty">Aucun résultat pour « ' + escHtml(q) + ' »</div>' : '')
    + _qsItems.map(function(it, i) {
      var tete = it.groupe !== groupe ? '<div class="qs-group" role="presentation">' + it.groupe + (vus[it.groupe] > 6 ? ' (' + vus[it.groupe] + ')' : '') + '</div>' : '';
      groupe = it.groupe;
      return tete + '<div class="qs-item" role="option" id="qs-opt-' + i + '" data-i="' + i + '" aria-selected="false"><span class="qs-ic">' + icone(it.icone) + '</span>'
        + '<span class="qs-txt"><span class="qs-t">' + escHtml(it.titre) + '</span>' + (it.sous ? '<span class="qs-s">' + escHtml(it.sous) + '</span>' : '') + '</span></div>';
    }).join('');
  $('qs-all').hidden = !res.length;
  $('qs-list').scrollTop = 0;
  qsSelect(0);
}

function qsSelect(i) {
  if (!_qsItems.length) { $('qs-input').removeAttribute('aria-activedescendant'); return; }
  _qsSel = (i + _qsItems.length) % _qsItems.length;
  document.querySelectorAll('#qs-list .qs-item').forEach(function(el, n) {
    el.classList.toggle('on', n === _qsSel);
    el.setAttribute('aria-selected', n === _qsSel ? 'true' : 'false');
    if (n === _qsSel) el.scrollIntoView({ block: 'nearest' });
  });
  $('qs-input').setAttribute('aria-activedescendant', 'qs-opt-' + _qsSel);
}

function qsOuvrir(i) {
  var it = _qsItems[i];
  if (!it) return;
  _qsRetour = null; // le focus suit le nouvel écran
  closeQuickSearch();
  it.run();
}

function qsVoirTout() {
  var q = $('qs-input').value;
  _qsRetour = null;
  closeQuickSearch();
  showTab('search');
  $('global-search').value = q;
  globalSearch(q);
}

// Écran « Recherche » : tous les résultats, sans limite par catégorie
var _rechResultats = [];
function ouvrirRecherche() {
  $('global-search').value = '';
  globalSearch('');
  if (!isTouchDevice()) $('global-search').focus();
}
function globalSearch(q) {
  _rechResultats = resultatsRecherche(q);
  var groupe = '';
  $('search-results').innerHTML = _rechResultats.length ? _rechResultats.map(function(r, i) {
    var tete = r.groupe !== groupe ? '<h2 class="titre-2">' + r.groupe + '</h2>' : '';
    groupe = r.groupe;
    return tete + '<button type="button" class="res" onclick="_rechResultats[' + i + '].run()">' + icone(r.icone) + '<span class="res-c"><span class="res-t">' + escHtml(r.titre) + '</span>'
      + (r.sous ? '<span class="res-s">' + escHtml(r.sous) + '</span>' : '') + '</span>' + icone('droite') + '</button>';
  }).join('') : normQs(q).trim().length < 2 ? '' : vide('search', 'Aucun résultat', 'Essayez un nom, un téléphone, une plaque ou un montant.');
}

document.addEventListener('DOMContentLoaded', function() {
  if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')) $('tb-search-kbd').textContent = '⌘ K';
  var liste = $('qs-list');
  liste.addEventListener('mousemove', function(e) {
    var it = e.target.closest('.qs-item');
    if (it && Number(it.dataset.i) !== _qsSel) qsSelect(Number(it.dataset.i));
  });
  liste.addEventListener('click', function(e) {
    var it = e.target.closest('.qs-item');
    if (it) qsOuvrir(Number(it.dataset.i));
  });
  $('qs-modal').addEventListener('keydown', function(e) {
    if (e.key === 'Tab') { // le focus reste dans la fenêtre
      var f = uiFocusables($('qs-modal')), i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (e.target.id !== 'qs-input') return;
    if (e.key === 'ArrowDown') { e.preventDefault(); qsSelect(_qsSel + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); qsSelect(_qsSel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); qsOuvrir(_qsSel); }
  });
});

// Raccourcis clavier (liste affichée avec « ? » : fenêtre #shortcuts-modal)
var _toucheG = 0;
function initKeyboardShortcuts() {
  window.addEventListener('keydown', function(e) {
    if ($('app').style.display !== 'block' || e.defaultPrevented) return;
    var k = String(e.key || '').toLowerCase(), ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (ctrl && k === 'k') {
      e.preventDefault();
      if ($('qs-modal').hidden) openQuickSearch(); else closeQuickSearch();
      return;
    }
    if (k === 'escape') { if (fermerPremierPlan()) e.preventDefault(); return; }
    if (document.querySelector('dialog[open],.fen.open,#modal.open') || !$('qs-modal').hidden) return;
    // Dans le formulaire, même en cours de frappe
    if (ctrl && ongletCourant() === 'form' && (k === 's' || k === 'p' || k === 'e')) {
      e.preventDefault();
      if (k === 's') saveDoc();
      else if (k === 'p') openPreview();
      else { var d = saveDoc(true); if (d) envoyerDocument(d.id); }
      return;
    }
    if (ctrl || e.altKey || /^(input|textarea|select)$/i.test(e.target.tagName)) return;
    if (e.key === '?') { $('shortcuts-modal').classList.add('open'); return; }
    if (Date.now() - _toucheG < 1500) {
      _toucheG = 0;
      var aller = { h: 'Accueil', a: 'Agenda', d: 'Dossiers', c: 'Clients', f: 'Factures' }[k];
      var x = aller && QS_ACTIONS.find(function(y) { return y[0] === aller; });
      if (x) { e.preventDefault(); x[2](); }
      return;
    }
    if (k === 'g') _toucheG = Date.now();
    else if (k === 'n') { e.preventDefault(); newDoc('devis'); }
  });
}

// ── 3. VENTES ─────────────────────────────────────────────────────────
// ── Formulaire : retour, liens, bouton principal, menu ──
var _avantForm = null; // écran affiché avant l'ouverture du formulaire

function formRetourCible() {
  if (_avantForm && ECRANS[_avantForm.ecran] && _avantForm.ecran !== 'form') return _avantForm;
  return { ecran: 'liste', vue: { facture: 'factures', ordre: 'ordres' }[$('f-type').value] || 'devis' };
}
function formRetourTexte() {
  var e = formRetourCible(), cl = e.ecran === 'client' && loadClients().find(function(c) { return c.id === e.client; });
  $('form-retour').textContent = cl ? cl.nom : e.ecran === 'liste' ? VENTES[e.vue].titre : ECRANS[e.ecran].titre;
}
function formRetour() { allerEtat(formRetourCible()); }

function docParId(id) { return loadDocs().find(function(d) { return d.id === id; }) || null; }

// Bandeau du formulaire : dossier, devis d'origine, facture créée, envoi préparé
function formLiens() {
  var el = $('form-lie'), docs = loadDocs(), d = editId ? docs.find(function(x) { return x.id === editId; }) : null, l = [];
  var ref = _complementActuel || _demandeActuelle || (d && d.demandeRef), dem = ref ? trouverDemande(ref) : null;
  var lien = function(texte, clic) { l.push('<button type="button" class="lien" onclick="' + clic + '">' + escHtml(texte) + '</button>'); };
  if (dem) lien((_complementActuel ? 'Devis complémentaire du dossier ' : dem.reparation ? 'Dossier ' : 'Demande du site ') + (dem.dossier || dem.nom), 'ouvrirDossier(\'' + escHtml(ref) + '\')');
  if (d && d.refDevis) { var dv = docs.find(function(x) { return x.type === 'devis' && x.num === d.refDevis; }); if (dv) lien('Créée depuis le devis ' + dv.num, 'ouvrirDoc(' + dv.id + ')'); }
  if (d && d.type === 'devis') { var f = indexFactures(docs)[d.num]; if (f) lien('Facturé : ' + f.num, 'ouvrirDoc(' + f.id + ')'); }
  var ic = l.length && !(d && d.envoiPropose) ? 'link' : 'send';
  if (d && d.envoiPropose) l.push('<span>Un envoi préparé par Claude attend votre accord.</span><button type="button" class="btn-s btn-sm" onclick="ouvrirEnvoiPropose(' + d.id + ')">Vérifier et envoyer</button>');
  else if (d && d.lastEmailAt) l.push('<span>Envoyé' + (d.type === 'facture' ? 'e' : '') + ' le ' + dateHeure(d.lastEmailAt) + (d.lastEmailTo ? ' à ' + escHtml(d.lastEmailTo) : '') + '</span>');
  el.hidden = !l.length;
  el.innerHTML = icone(ic) + l.join('<span aria-hidden="true">·</span>');
}

// Étape suivante logique du document ouvert
function suiteForm() {
  var type = $('f-type').value, st = $('f-statut').value;
  if (st === 'annulé') return { texte: 'Aperçu', fn: previewDoc };
  if (type === 'ordre') return { texte: 'Imprimer', fn: printDoc };
  if (type === 'devis') {
    var f = editId && indexFactures(loadDocs())[$('f-num').value];
    if (f) return { texte: 'Voir la facture', fn: function() { ouvrirDoc(f.id); } };
    return st === 'créé' ? { texte: 'Envoyer', fn: function(id) { envoyerDocument(id); } } : { texte: 'Facturer', fn: devisToFacture };
  }
  return st !== 'créé' && docResteDu(lireForm()) > 0.005 ? { texte: 'Encaisser', fn: openPaiementModal } : { texte: 'Envoyer', fn: function(id) { envoyerDocument(id); } };
}
function formBoutons() { texteBouton($('form-suite'), suiteForm().texte); }
function formSuite() {
  var s = suiteForm(), d = saveDoc(true);
  if (d) s.fn(d.id);
}

function menuFormulaire(ancre) {
  var type = $('f-type').value, d = editId ? docParId(editId) : null;
  var apres = function(fn) { return function() { var x = saveDoc(true); if (x) fn(x.id); }; };
  ouvrirMenu(ancre, [
    { texte: 'Aperçu', icone: 'eye', fn: openPreview },
    { texte: 'Imprimer ou PDF', icone: 'printer', fn: function() { printDoc(); } },
    { texte: 'Envoyer par e-mail', icone: 'send', fn: apres(function(id) { envoyerDocument(id); }) },
    '-',
    (type === 'devis' || currentAcompte) && { texte: 'Acompte reçu', icone: 'euro', fn: openAcompteModal },
    type === 'facture' && { texte: 'Paiements reçus', icone: 'card', fn: apres(openPaiementModal) },
    type === 'facture' && { texte: 'Copier le lien de paiement', icone: 'link', fn: apres(copierLienPaiement) },
    type === 'devis' && { texte: 'Transformer en facture', icone: 'receipt', fn: apres(devisToFacture) },
    d && { texte: 'Dupliquer', icone: 'copy', fn: apres(duplicateDoc) },
    '-',
    d && docSupprimable(d) ? { texte: 'Supprimer', icone: 'trash', danger: true, fn: function() { deleteDoc(d.id); } }
      : d && d.statut !== 'annulé' && { texte: 'Annuler la facture', icone: 'x', danger: true, fn: function() { annulerDoc(d.id); } }
  ], 'Actions');
}

// ── Relances et retards ──
var RELANCE_DEVIS = 5;       // devis sans réponse : première relance après 5 jours
var RELANCE_DEVIS_FIN = 45;  // au-delà, le devis est considéré comme sans suite
var RELANCE_DEVIS_MAX = 2;
var IMPAYE_JOURS = 15;       // facture d'un particulier : relance après 15 jours
var RELANCE_PAUSE = 7;       // jours entre deux relances

// Facture (non annulée) de chaque devis : { 'DEV-2026-012': facture }
function indexFactures(docs) {
  var o = {};
  docs.forEach(function(d) { if (d.type === 'facture' && d.refDevis && d.statut !== 'annulé') o[d.refDevis] = d; });
  return o;
}

function factureDue(d) { return d.type === 'facture' && d.statut !== 'annulé' && d.statut !== 'payé' && docResteDu(d) > 0.005; }

// Jours de retard sur la date « à régler avant le »
function retardFacture(d) {
  if (!factureDue(d) || d.statut === 'créé') return 0;
  return Math.max(0, d.ech ? joursDepuis(d.ech) : joursDepuis(d.date) - 30);
}

function relanceDue(d, idx) {
  var r = d.relances || [], dernier = r.length ? joursDepuis(r[r.length - 1].at) : null;
  if (d.type === 'devis') {
    // Un devis complémentaire ou avec acompte en ligne a déjà son propre suivi
    if (d.statut !== 'envoyé' || d.complementDe || d.acompteDemande || r.length >= RELANCE_DEVIS_MAX || (idx && idx[d.num])) return false;
    var depuis = joursDepuis(d.lastEmailAt || d.date);
    return depuis <= RELANCE_DEVIS_FIN && (dernier === null ? depuis : dernier) >= RELANCE_DEVIS;
  }
  if (!factureDue(d) || d.statut === 'créé' || (dernier !== null && dernier < RELANCE_PAUSE)) return false;
  return (d.csiret || d.source === 'boutique') && d.ech ? joursDepuis(d.ech) > 0 : joursDepuis(d.date) > IMPAYE_JOURS;
}

// ── État et action suivante d'un document ──
function etatDoc(d, idx) {
  if (d.statut === 'annulé') return { texte: libelleStatut('annulé', d.type), cls: 'st-off' };
  if (d.envoiPropose) return { texte: 'Envoi à valider', cls: 'st-att' };
  if (d.type === 'facture') {
    if (d.statut === 'payé' || (d.ttc > 0 && docResteDu(d) <= 0.005)) return { texte: 'Payée', cls: 'st-ok' };
    if (d.statut === 'créé' && !docEncaisse(d)) return { texte: 'Brouillon', cls: '' };
    var retard = retardFacture(d);
    if (retard) return { texte: 'En retard', cls: 'st-ko', detail: pluriel(retard, 'jour') };
    return { texte: docEncaisse(d) ? 'Payée en partie' : 'À encaisser', cls: 'st-info', detail: d.ech ? 'avant le ' + fmtDate(d.ech).slice(0, 5) : '' };
  }
  if (d.statut === 'créé') return { texte: 'Brouillon', cls: '' };
  if (d.type === 'devis' && d.statut === 'envoyé') {
    var n = (d.relances || []).length;
    return { texte: relanceDue(d, idx) ? 'À relancer' : 'Envoyé', cls: relanceDue(d, idx) ? 'st-att' : 'st-info', detail: n ? pluriel(n, 'relance') : ilYA(d.lastEmailAt || d.date + 'T12:00') };
  }
  if (d.type === 'devis' && d.statut === 'accepté') {
    var f = (idx || indexFactures(loadDocs()))[d.num];
    return f ? { texte: 'Facturé', cls: 'st-ok', detail: f.num } : { texte: 'Accepté', cls: 'st-ok' };
  }
  return { texte: libelleStatut(d.statut, d.type), cls: d.statut === 'accepté' ? 'st-ok' : 'st-info' };
}

function actionDoc(d, idx) {
  if (d.envoiPropose) return { texte: 'Vérifier l\'envoi', clic: 'ouvrirEnvoiPropose(' + d.id + ')', fort: true };
  if (d.statut === 'annulé') return null;
  if (d.type === 'ordre') return { texte: 'Imprimer', clic: 'printDoc(' + d.id + ')' };
  if (d.type === 'facture' && docResteDu(d) <= 0.005) return null;
  if (d.statut === 'créé') return { texte: 'Envoyer', clic: 'envoyerDocument(' + d.id + ')' };
  if (relanceDue(d, idx)) return { texte: 'Relancer', clic: 'relancerDocument(' + d.id + ')' };
  if (d.type === 'facture') return { texte: 'Encaisser', clic: 'openPaiementModal(' + d.id + ')' };
  if ((idx || indexFactures(loadDocs()))[d.num]) return null;
  return d.statut === 'accepté' ? { texte: 'Facturer', clic: 'devisToFacture(' + d.id + ')' }
    : { texte: 'Marquer accepté', clic: 'quickSetStatus(' + d.id + ',\'accepté\')' };
}

function menuDoc(id, ancre) {
  var d = docParId(id);
  if (!d) return;
  var vivant = d.statut !== 'annulé', fact = d.type === 'facture', devis = d.type === 'devis', reste = fact ? docResteDu(d) : 0;
  ouvrirMenu(ancre, [
    { texte: 'Modifier', icone: 'edit', fn: function() { loadDoc(id); } },
    { texte: 'Aperçu', icone: 'eye', fn: function() { previewDoc(id); } },
    { texte: 'Imprimer ou PDF', icone: 'printer', fn: function() { printDoc(id); } },
    vivant && { texte: d.lastEmailAt ? 'Renvoyer par e-mail' : 'Envoyer par e-mail', icone: 'send', fn: function() { envoyerDocument(id); } },
    vivant && ((devis && d.statut === 'envoyé') || (fact && d.statut !== 'créé' && reste > 0.005)) && { texte: 'Relancer', icone: 'bell', fn: function() { relancerDocument(id); } },
    '-',
    vivant && devis && d.statut !== 'accepté' && { texte: 'Marquer accepté', icone: 'coche', fn: function() { quickSetStatus(id, 'accepté'); } },
    vivant && devis && { texte: 'Transformer en facture', icone: 'receipt', fn: function() { devisToFacture(id); } },
    vivant && fact && { texte: reste > 0.005 ? 'Encaisser un paiement' : 'Paiements reçus', icone: 'card', fn: function() { openPaiementModal(id); } },
    fact && docPayableEnLigne(d) && { texte: 'Copier le lien de paiement', icone: 'link', fn: function() { copierLienPaiement(id); } },
    vivant && fact && reste <= 0.005 && d.ce && { texte: 'Demander un avis Google', icone: 'star', aide: d.avisEmailAt ? 'Déjà demandé le ' + new Date(d.avisEmailAt).toLocaleDateString('fr-FR') : '', fn: function() { openAvisModal(id); } },
    { texte: 'Dupliquer', icone: 'copy', fn: function() { duplicateDoc(id); } },
    '-',
    !vivant && { texte: 'Rétablir', icone: 'undo', fn: function() { quickSetStatus(id, d.lastEmailAt ? 'envoyé' : 'créé'); } },
    vivant && !fact && d.statut !== 'créé' && { texte: devis ? 'Classer sans suite' : 'Annuler', icone: 'x', fn: function() { quickSetStatus(id, 'annulé'); } },
    vivant && !docSupprimable(d) && { texte: 'Annuler la facture', icone: 'x', danger: true, fn: function() { annulerDoc(id); } },
    docSupprimable(d) && { texte: 'Supprimer', icone: 'trash', danger: true, fn: function() { deleteDoc(id); } }
  ], [d.num, d.cn].filter(Boolean).join(' · '));
}

// ── Listes : devis, factures, ordres, à encaisser, encaissements ──
var _ventes = { vue: 'devis', statut: '', q: '', periode: '', nb: 60 };
var _venteDerniere = 'devis'; // dernière liste ouverte, pour l'onglet « Ventes » du téléphone
var tousDocs = function() { return true; };
var VENTES = {
  devis: { titre: 'Devis', type: 'devis', nouveau: 'Devis', un: 'devis', plusieurs: 'devis', filtres: [
    ['', 'Tous', tousDocs],
    ['brouillons', 'Brouillons', function(d) { return d.statut === 'créé'; }],
    ['envoyes', 'Envoyés', function(d) { return d.statut === 'envoyé'; }],
    ['relancer', 'À relancer', relanceDue],
    ['acceptes', 'Acceptés', function(d) { return d.statut === 'accepté'; }],
    ['annules', 'Sans suite', function(d) { return d.statut === 'annulé'; }]] },
  factures: { titre: 'Factures', type: 'facture', nouveau: 'Facture', un: 'facture', plusieurs: 'factures', filtres: [
    ['', 'Toutes', tousDocs],
    ['envoyer', 'À envoyer', function(d) { return d.statut === 'créé'; }],
    ['encaisser', 'À encaisser', factureDue],
    ['payees', 'Payées', function(d) { return d.statut !== 'annulé' && !factureDue(d); }],
    ['annulees', 'Annulées', function(d) { return d.statut === 'annulé'; }]] },
  ordres: { titre: 'Ordres de réparation', type: 'ordre', nouveau: 'Ordre de réparation', un: 'ordre', plusieurs: 'ordres', filtres: [
    ['', 'Tous', tousDocs],
    ['brouillons', 'Brouillons', function(d) { return d.statut === 'créé'; }],
    ['envoyes', 'Envoyés', function(d) { return d.statut === 'envoyé'; }],
    ['acceptes', 'Acceptés', function(d) { return d.statut === 'accepté'; }],
    ['annules', 'Annulés', function(d) { return d.statut === 'annulé'; }]] },
  impayes: { titre: 'À encaisser', type: 'facture', finances: true, un: 'facture', plusieurs: 'factures', base: factureDue, filtres: [
    ['', 'Toutes', tousDocs],
    ['retard', 'En retard', function(d) { return retardFacture(d) > 0; }],
    ['relancer', 'À relancer', relanceDue]] },
  encaissements: { titre: 'Encaissements', finances: true }
};

function ouvrirVentes(vue, statut) {
  if (_ventes.vue !== vue) _ventes = { vue: vue, statut: '', q: '', periode: '', nb: 60 };
  if (statut !== undefined) _ventes.statut = statut;
  if (vue === 'devis' || vue === 'factures') _venteDerniere = vue;
  showTab('liste');
}

function ouvrirListe() {
  var v = VENTES[_ventes.vue], paie = _ventes.vue === 'encaissements';
  $('liste-titre').textContent = v.finances ? 'Finances' : v.titre;
  $('liste-actions').innerHTML = v.nouveau ? '<button class="btn-s sans-mobile" onclick="newDoc(\'' + v.type + '\')">' + icone('plus') + '<span>' + v.nouveau + '</span></button>'
    : paie ? '<button class="btn-s" onclick="exportEncaissements()">' + icone('download') + '<span>Exporter (CSV)</span></button>' : '';
  $('liste-outils').innerHTML = '<div class="barre-outils">'
    + champRecherche('ventes-q', _ventes.q, paie ? 'Montant, référence, client…' : 'Client, véhicule, plaque, numéro, montant…', 'chercherVentes')
    + choixPeriode(_ventes.periode, 'periodeVentes') + '</div><div id="liste-filtres"></div>';
  renderListe();
}
function chercherVentes(q) { _ventes.q = q; _ventes.nb = 60; renderListe(); }
function periodeVentes(p) { _ventes.periode = p; _ventes.nb = 60; renderListe(); }
function filtrerVentes(s) { _ventes.statut = s; _ventes.nb = 60; renderListe(); }
function plusDeVentes() { _ventes.nb += 60; renderListe(); }

function renderListe() {
  if (_ventes.vue === 'encaissements') { renderEncaissements(); return; }
  var v = VENTES[_ventes.vue], tous = loadDocs(), idx = indexFactures(tous), ok = chercheur(_ventes.q);
  var docs = tous.filter(function(d) { return d.type === v.type && (!v.base || v.base(d)) && dansPeriode(d.date, _ventes.periode) && (!_ventes.q || ok(texteDoc(d))); });
  var compte = v.filtres.map(function(f) { return [f[0], f[1], docs.filter(function(d) { return f[2](d, idx); }).length]; });
  $('liste-filtres').innerHTML = filtres(compte.filter(function(c) { return !c[0] || c[2] || c[0] === _ventes.statut; }), _ventes.statut, 'filtrerVentes');
  var f = v.filtres.find(function(x) { return x[0] === _ventes.statut; }) || v.filtres[0];
  var l = docs.filter(function(d) { return f[2](d, idx); });
  if (_ventes.vue === 'impayes') l.sort(function(a, b) { return String(a.ech || a.date).localeCompare(String(b.ech || b.date)); });
  else l.sort(function(a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || b.id - a.id; });
  if (!l.length) {
    $('liste-body').innerHTML = _ventes.q || _ventes.statut || _ventes.periode ? vide('search', 'Aucun résultat', 'Changez la recherche, la période ou le filtre.')
      : _ventes.vue === 'impayes' ? vide('check', 'Tout est encaissé', 'Aucune facture en attente de règlement.')
      : vide(v.type === 'facture' ? 'receipt' : 'file', 'Rien ici pour l\'instant', '', '<button class="btn-p" onclick="newDoc(\'' + v.type + '\')">' + icone('plus') + '<span>' + v.nouveau + '</span></button>');
    return;
  }
  var vivants = l.filter(function(d) { return d.statut !== 'annulé'; }), somme = function(fn) { return vivants.reduce(function(s, d) { return s + fn(d); }, 0); };
  var reste = v.type === 'facture' ? somme(function(d) { return factureDue(d) ? docResteDu(d) : 0; }) : 0;
  $('liste-body').innerHTML = '<div class="ligs"><div class="lig lig-doc lig-tete" aria-hidden="true"><span>Numéro</span><span>Client</span><span>État</span><span class="lig-m">Total TTC</span><span></span></div>'
    + l.slice(0, _ventes.nb).map(function(d) { return ligneDoc(d, idx); }).join('') + '</div>'
    + '<div class="liste-pied"><span>' + pluriel(l.length, v.un, v.plusieurs) + '</span><span>Total <b>' + fmt(somme(function(d) { return d.ht || 0; })) + '</b> HT · <b>' + fmt(somme(function(d) { return d.ttc || 0; })) + '</b> TTC'
    + (reste > 0.005 ? ' · reste à encaisser <b>' + fmt(reste) + '</b>' : '') + '</span></div>'
    + (l.length > _ventes.nb ? '<button type="button" class="btn-s liste-plus" onclick="plusDeVentes()">Afficher la suite (' + (l.length - _ventes.nb) + ')</button>' : '');
}

function resumePrestations(d) {
  return (d.lines || []).map(function(l) { return String(l.label || '').split(' — ')[0]; }).filter(Boolean).join(', ');
}

// `sansClient` : dans la fiche d'un client, son nom n'apporte rien
function ligneDoc(d, idx, sansClient) {
  var e = etatDoc(d, idx), a = actionDoc(d, idx), veh = [d.vm, d.vmo].filter(Boolean).join(' ');
  var reste = factureDue(d) && docEncaisse(d) ? docResteDu(d) : 0, acompte = d.type === 'devis' && d.acompte && d.acompte.recu;
  return '<div class="lig lig-doc' + (d.statut === 'annulé' ? ' is-off' : '') + '" tabindex="0" onclick="ouvrirDoc(' + d.id + ')">'
    + '<div class="lig-num"><span class="doc-num">' + escHtml(d.num || 'Sans numéro') + '</span><span class="lig-s">' + fmtDate(d.date) + '</span></div>'
    + '<div class="lig-qui"><div class="lig-t">' + escHtml(sansClient ? resumePrestations(d) || 'Sans prestation' : d.cn || 'Sans client') + '</div>'
      + '<div class="lig-s">' + escHtml(sansClient ? [nomDoc(d.type), veh].filter(Boolean).join(' · ') : [veh, resumePrestations(d)].filter(Boolean).join(' · ')) + '</div></div>'
    + '<div class="lig-etat"><span class="st ' + e.cls + '">' + e.texte + '</span>' + (e.detail ? '<div class="lig-s">' + escHtml(e.detail) + '</div>' : '') + '</div>'
    + '<div class="lig-m">' + fmt(d.ttc) + (reste ? '<small>reste ' + fmt(reste) + '</small>' : acompte ? '<small>acompte ' + fmt(d.acompte.montant) + '</small>' : '') + '</div>'
    + '<div class="lig-a">' + (a ? '<button type="button" class="' + (a.fort ? 'btn-p' : 'btn-s') + ' btn-sm" onclick="event.stopPropagation();' + a.clic + '">' + a.texte + '</button>' : '<span></span>')
      + '<button type="button" class="ibtn ibtn-s" aria-label="Autres actions" aria-haspopup="menu" onclick="event.stopPropagation();menuDoc(' + d.id + ',this)">' + icone('more') + '</button></div>'
    + '</div>';
}

// ── Encaissements : tous les règlements reçus, à pointer sur le relevé ──
// Un acompte versé sur un devis compte tant que ce devis n'est pas facturé
// (ensuite, il est repris sur la facture). Une facture payée sans détail compte à
// sa date, sans mode : le bouton « Préciser » permet de la compléter.
function encaissements(docs) {
  docs = docs || loadDocs();
  var idx = indexFactures(docs), groupes = {}, out = [];
  docs.forEach(function(d) { if (d.type === 'facture' && d.statut !== 'annulé') (d.demandeRefs || []).forEach(function(r) { groupes[r] = 1; }); });
  docs.forEach(function(d) {
    if (d.type === 'ordre' || (d.type === 'devis' && (idx[d.num] || d.acompteTransfere || groupes[d.demandeRef]))) return;
    docReglements(d).forEach(function(p) { out.push({ p: p, d: d }); });
    var flou = factureEmise(d) && d.statut === 'payé' ? docSansDetail(d) : 0;
    if (flou > 0.005) out.push({ p: { date: d.date, montant: flou, mode: '', sansDetail: true }, d: d });
  });
  return out.sort(function(a, b) { return String(b.p.date || '').localeCompare(String(a.p.date || '')); });
}

function encaissementsFiltres() {
  var ok = chercheur(_ventes.q);
  return encaissements().filter(function(e) {
    var m = (e.p.montant || 0).toFixed(2);
    return dansPeriode(e.p.date, _ventes.periode) && (!_ventes.q || ok(e.p.mode, e.p.ref, e.p.note, e.d.num, e.d.cn, e.d.vim, fmtDate(e.p.date), m, m.replace('.', ',')));
  });
}

function renderEncaissements() {
  var tous = encaissementsFiltres(), flous = tous.filter(function(e) { return e.p.sansDetail; }), aPointer = tous.filter(function(e) { return !e.p.pointe && !e.p.sansDetail; }), f = _ventes.statut;
  $('liste-filtres').innerHTML = filtres([['', 'Tous', tous.length], ['pointer', 'À pointer', aPointer.length]].concat(flous.length || f === 'preciser' ? [['preciser', 'Sans détail', flous.length]] : []), f, 'filtrerVentes');
  var l = f === 'pointer' ? aPointer : f === 'preciser' ? flous : tous;
  if (!l.length) { $('liste-body').innerHTML = f && tous.length ? vide('check', f === 'pointer' ? 'Tout est pointé' : 'Tout est détaillé') : vide('card', 'Aucun encaissement', 'Les paiements enregistrés sur vos factures apparaissent ici.'); return; }
  var total = 0, modes = {};
  l.forEach(function(e) { total += e.p.montant || 0; var m = e.p.mode || 'Mode non précisé'; modes[m] = (modes[m] || 0) + (e.p.montant || 0); });
  $('liste-body').innerHTML = '<div class="ligs"><div class="lig lig-paie lig-tete" aria-hidden="true"><span>Date</span><span>Client</span><span>Règlement</span><span class="lig-m">Montant</span><span class="lig-a">Pointé</span></div>'
    + l.slice(0, _ventes.nb).map(function(e) {
      return '<div class="lig lig-paie"><span class="num">' + fmtDate(e.p.date) + '</span>'
        + '<div><div class="lig-t">' + escHtml(e.d.cn || 'Sans client') + '</div><button type="button" class="lien" onclick="ouvrirDoc(' + e.d.id + ')">' + escHtml(e.d.num || 'Voir') + '</button></div>'
        + '<div><div>' + escHtml(e.p.mode || 'Mode non précisé') + '</div><div class="lig-s">' + (e.p.sansDetail ? '<button type="button" class="lien" onclick="openPaiementModal(' + e.d.id + ')">Préciser</button>' : escHtml([e.p.ref, e.p.note].filter(Boolean).join(' · '))) + '</div></div>'
        + '<div class="lig-m">' + fmt(e.p.montant) + '</div>'
        + (e.p.sansDetail ? '<div class="lig-a lig-vide"></div></div>' : '<div class="lig-a"><input type="checkbox" aria-label="Vu sur le relevé bancaire"' + (e.p.pointe ? ' checked' : '') + ' onchange="togglePointePaiement(' + e.d.id + ',\'' + escHtml(String(e.p.id)) + '\',this.checked)"/></div></div>');
    }).join('') + '</div>'
    + '<div class="liste-pied"><span>' + pluriel(l.length, 'encaissement') + ' · <b>' + fmt(total) + '</b></span><span>' + Object.keys(modes).sort(function(a, b) { return modes[b] - modes[a]; }).map(function(m) { return escHtml(m) + ' <b>' + fmt(modes[m]) + '</b>'; }).join(' · ') + '</span></div>'
    + (l.length > _ventes.nb ? '<button type="button" class="btn-s liste-plus" onclick="plusDeVentes()">Afficher la suite (' + (l.length - _ventes.nb) + ')</button>' : '');
}

function togglePointePaiement(docId, pid, val) {
  var docs = loadDocs(), d = docs.find(function(x) { return x.id === docId; });
  if (!d) return;
  if (pid === 'acompte') { if (d.acompte) d.acompte.pointe = val; }
  else (d.paiements || []).forEach(function(p) { if (String(p.id) === pid) p.pointe = val; });
  saveDocs(docs);
  rafraichir();
}

function exportEncaissements() {
  var l = encaissementsFiltres();
  telechargerCSV('encaissements', [['Date', 'Montant', 'Mode', 'Référence', 'Note', 'Document', 'Client', 'Total du document TTC', 'Pointé']].concat(l.map(function(e) {
    return [e.p.date, nbCSV(e.p.montant), e.p.mode || 'Non précisé', e.p.ref, e.p.note, e.d.num, e.d.cn, nbCSV(e.d.ttc), e.p.pointe ? 'Oui' : 'Non'];
  })));
  toast(pluriel(l.length, 'encaissement exporté', 'encaissements exportés'), 'ok');
}

// ── Fiche d'un document (panneau de droite) ──
function ouvrirDoc(id) { fiche('doc-' + id, function() { peindreDoc(id); }); }

function peindreDoc(id) {
  var docs = loadDocs(), d = docs.find(function(x) { return x.id === id; });
  if (!d) { if (panneauOuvert('doc-' + id)) fermerPanneau(); else toast('Ce document n\'existe plus', 'attention'); return; }
  var idx = indexFactures(docs), e = etatDoc(d, idx), a = actionDoc(d, idx), cl = clientDuDoc(d), fact = d.type === 'facture', regl = docReglements(d), flou = fact && d.statut === 'payé' ? docSansDetail(d) : 0;
  var titre = nomDoc(d.type) + ' ' + (d.num || '');
  var veh = nomVeh(d), dem = d.demandeRef || d.complementDe ? trouverDemande(d.complementDe || d.demandeRef) : null;
  var infos = [];
  infos.push(['Client', (cl ? '<button type="button" class="lien" onclick="ouvrirClient(' + cl.id + ')">' + escHtml(d.cn || cl.nom) + '</button>' : escHtml(d.cn || 'Sans client'))
    + ([d.ct, d.ce].filter(Boolean).length ? '<div class="lig-s">' + [d.ct && '<a href="tel:' + escHtml(d.ct.replace(/[^\d+]/g, '')) + '">' + escHtml(d.ct) + '</a>', d.ce && escHtml(d.ce)].filter(Boolean).join(' · ') + '</div>' : '')]);
  if (veh || d.vim) infos.push(['Véhicule', escHtml([veh, String(d.vim || '').toUpperCase(), fmtKm(d.vkm)].filter(Boolean).join(' · '))]);
  infos.push(['Date', fmtDate(d.date)]);
  if (d.ech) infos.push([d.type === 'devis' ? 'Valable jusqu\'au' : fact ? 'À régler avant le' : 'Restitution le', fmtDate(d.ech)]);
  if (dem) infos.push([dem.reparation ? 'Dossier' : 'Demande', '<button type="button" class="lien" onclick="ouvrirDossier(\'' + escHtml(refDemande(dem)) + '\')">' + escHtml(dem.dossier || 'Du site, ' + (dem.quand ? ilYA(dem.quand) : '')) + '</button>']);
  if (d.refDevis) { var dv = docs.find(function(x) { return x.type === 'devis' && x.num === d.refDevis; }); infos.push(['Devis', dv ? '<button type="button" class="lien" onclick="ouvrirDoc(' + dv.id + ')">' + escHtml(dv.num) + '</button>' : escHtml(d.refDevis)]); }
  if (d.type === 'devis' && idx[d.num]) infos.push(['Facture', '<button type="button" class="lien" onclick="ouvrirDoc(' + idx[d.num].id + ')">' + escHtml(idx[d.num].num) + '</button>']);
  loadRdvs().filter(function(r) { return docIdsDuRdv(r).indexOf(d.id) >= 0; }).forEach(function(r) {
    infos.push(['Rendez-vous', '<button type="button" class="lien" onclick="ouvrirRdv(' + JSON.stringify(r.id).replace(/"/g, '&quot;') + ')">' + escHtml(fmtDate(r.date) + (r.heure ? ' à ' + r.heure : '')) + '</button>']);
  });

  // Historique : ce qui s'est passé, du plus récent au plus ancien
  var h = [];
  if (d.lastEmailAt) h.push([d.lastEmailAt, 'Envoyé' + (fact ? 'e' : ''), d.lastEmailTo]);
  (d.relances || []).forEach(function(r) { h.push([r.at, 'Relance envoyée', r.to]); });
  if (d.avisEmailAt) h.push([d.avisEmailAt, 'Avis Google demandé', d.avisEmailTo]);
  if (d.accordUsage && d.accordUsage.ok) h.push([d.accordUsage.date, 'Usage hors voie publique accepté', d.accordUsage.mode]);

  var html = '<div class="recap"><div><span>Total TTC</span><b>' + fmt(d.ttc) + '</b></div><div><span>HT</span><b>' + fmt(d.ht) + '</b></div>'
      + (fact ? '<div><span>Encaissé</span><b>' + fmt(docRecu(d)) + '</b></div><div><span>Reste dû</span><b>' + fmt(d.statut === 'annulé' ? 0 : docResteDu(d)) + '</b></div>' : '') + '</div>'
    + '<section class="pan-s"><dl class="infos">' + infos.map(function(x) { return '<dt>' + x[0] + '</dt><dd>' + x[1] + '</dd>'; }).join('') + '</dl></section>'
    + '<section class="pan-s"><h3 class="pan-h">Prestations</h3>' + ((d.lines || []).length ? '<ul class="plig">' + d.lines.map(function(l) {
        return '<li><div><div>' + escHtml(l.label || 'Ligne sans titre') + (l.aValider ? ' <span class="tag tag-att">À vérifier</span>' : '') + '</div>'
          + '<div class="lig-s">' + escHtml([l.qte > 1 ? l.qte + ' × ' + fmt(l.pu) : '', l.desc].filter(Boolean).join(' · ')) + '</div></div><b>' + (l.offert ? 'Offert' : fmt(lineNetHT(l))) + '</b></li>';
      }).join('') + '</ul>' : '<p class="vide">Aucune prestation.</p>') + '</section>'
    + (regl.length || flou > 0.005 ? '<section class="pan-s"><h3 class="pan-h">Paiements reçus</h3><ul class="plig">' + regl.map(function(p) {
        return '<li><div><div>' + escHtml(p.mode || 'Règlement') + '</div><div class="lig-s">' + escHtml([fmtDate(p.date), p.ref, p.note].filter(Boolean).join(' · ')) + '</div></div><b>' + fmt(p.montant) + '</b></li>';
      }).join('') + (flou > 0.005 ? '<li><div><div>Mode non précisé</div><div class="lig-s"><button type="button" class="lien" onclick="openPaiementModal(' + d.id + ')">Préciser</button></div></div><b>' + fmt(flou) + '</b></li>' : '') + '</ul></section>' : '')
    + (h.length ? '<section class="pan-s"><h3 class="pan-h">Suivi</h3>' + frise(h) + '</section>' : '')
    + (d.nint ? '<section class="pan-s"><h3 class="pan-h">Notes internes</h3><p class="note-int">' + escHtml(d.nint).replace(/\n/g, '<br>') + '</p></section>' : '');
  ouvrirPanneau({
    cle: 'doc-' + id, titre: escHtml(titre), sous: '<span class="st ' + e.cls + '">' + e.texte + '</span>' + (e.detail ? ' · ' + escHtml(e.detail) : ''), html: html,
    pied: '<button type="button" class="btn-s" onclick="loadDoc(' + id + ')">' + icone('edit') + '<span>Modifier</span></button>'
      + '<button type="button" class="btn-s" onclick="previewDoc(' + id + ')">' + icone('eye') + '<span>Aperçu</span></button>'
      + '<button type="button" class="ibtn ibtn-b" aria-label="Autres actions" aria-haspopup="menu" onclick="menuDoc(' + id + ',this)">' + icone('more') + '</button>'
      + (a ? '<button type="button" class="btn-p" onclick="' + a.clic + '">' + a.texte + '</button>' : '')
  });
}

// Suite d'événements datés : [[date ISO, texte, détail, action]]
function frise(l) {
  return '<ol class="frise">' + l.slice().sort(function(a, b) { return String(b[0] || '').localeCompare(String(a[0] || '')); }).map(function(x) {
    var s = String(x[0] || '');
    return '<li' + (x[3] ? ' class="is-clic" onclick="' + x[3] + '"' : '') + '><time>' + (/^\d{4}-\d{2}-\d{2}$/.test(s) ? fmtDate(s) : dateHeure(s)) + '</time><div>' + escHtml(x[1]) + (x[2] ? '<div class="lig-s">' + escHtml(x[2]) + '</div>' : '') + '</div></li>';
  }).join('') + '</ol>';
}

// Envois préparés par Claude (connecteur) : rien ne part avant votre clic
function renderEnvois() {
  var docs = loadDocs(), l = docs.filter(function(d) { return d.envoiPropose; }), idx = indexFactures(docs);
  $('envois-body').innerHTML = l.length ? '<div class="ligs">' + l.map(function(d) { return ligneDoc(d, idx); }).join('') + '</div>' : vide('check', 'Aucun envoi à valider');
}

// ── 4. DEMANDES DU SITE ───────────────────────────────────────────────
// Tout arrive dans la collection `leads` : formulaire de contact, simulateur,
// déblocage, dossiers de réparation, comptes pro, commandes de la boutique.
var _demandes = [];               // fiches normalisées, les plus récentes d'abord
var _demandesEtat = 'attente';    // attente | ok | erreur
var _leads = {};                  // une liste par écoute, assemblées dans _demandes
var _ouvertLe = new Date();
var SOURCES = { contact: 'Formulaire de contact', simulateur: 'Simulateur', deblocage: 'Déblocage de calculateur', reparation: 'Réparation de boîtier', 'compte-pro': 'Compte pro', boutique: 'Boutique', retractation: 'Rétractation' };

// Écoute en direct : une demande, un paiement ou un colis reçu s'affiche sans
// recharger. Les dossiers sont tous suivis, même anciens : un dossier encore en
// cours ne doit pas sortir de la liste parce que 200 demandes sont arrivées depuis.
function ecouterDemandes() {
  var col = db.collection('leads');
  ecouterLeads('recentes', col.orderBy('createdAt', 'desc').limit(200));
  ecouterLeads('dossiers', col.where('source', 'in', ['reparation', 'boutique', 'compte-pro']));
  db.collection('config').doc('boutique').onSnapshot(function(s) {
    var c = (s.exists && s.data()) || {};
    _btqConfig = { stock: c.stock || {}, achat: c.achat || {}, comptes30j: c.comptes30j || {} };
    if (ongletCourant() === 'boutique') rafraichir();
  }, function(e) { console.warn('Réglages de la boutique :', e); });
}

function ecouterLeads(cle, requete) {
  requete.onSnapshot(function(snap) {
    var premiere = !_leads[cle];
    _leads[cle] = [];
    snap.forEach(function(x) { _leads[cle].push(normaliserDemande(x.id, x.data(), 'leads')); });
    var parId = {};
    Object.keys(_leads).forEach(function(k) { _leads[k].forEach(function(d) { parId[d.id] = d; }); });
    _demandes = Object.keys(parId).map(function(id) { return parId[id]; }).sort(function(a, b) { return (b.quand || 0) - (a.quand || 0); });
    if (_leads.recentes && _leads.dossiers) _demandesEtat = 'ok';
    if (!premiere && cle === 'recentes') snap.docChanges().forEach(function(c) { if (c.type === 'added') annoncerDemande(trouverDemande('leads:' + c.doc.id)); });
    rafraichir();
  }, function(e) {
    console.warn('Demandes :', e);
    if (!_demandes.length) _demandesEtat = 'erreur';
    rafraichir();
    setTimeout(function() { ecouterLeads(cle, requete); }, 60000);
  });
}

// Une demande arrive pendant que la gestion est ouverte (une commande n'est
// annoncée qu'une fois payée, par la notification)
function annoncerDemande(d) {
  if (!d || d.source === 'boutique' || d.statut !== 'nouveau' || !d.quand || d.quand < _ouvertLe || (d.reparation && d.reparation.creePar)) return;
  toast(d.retractation ? 'Un client se rétracte' : d.reparation ? 'Nouveau dossier de réparation' : d.pro ? 'Nouveau compte pro' : 'Nouvelle demande du site', 'info', {
    detail: [d.pro ? d.pro.societe : d.nom, d.reparation ? d.reparation.boitierNom : nomVehDemande(d)].filter(Boolean).join(' · '),
    action: { texte: 'Ouvrir', fn: function() { ouvrirDossier(refDemande(d)); } }
  });
}

function normaliserDemande(id, d, collection) {
  var veh = d.vehicle || {};
  var quand = d.createdAt && typeof d.createdAt.toDate === 'function' ? d.createdAt.toDate() : d.createdAt ? new Date(d.createdAt) : null;
  return {
    id: id, collection: collection,
    source: d.source || 'contact',
    nom: d.name || '', tel: d.phone || '', email: d.email || '', ville: d.city || '',
    message: d.message || '',
    marque: veh.brand || '', modele: veh.model || '', annee: veh.year || '', moteur: veh.engine || '', km: veh.km || '', immat: veh.plate || '',
    prestations: Array.isArray(d.prestations) ? d.prestations : Array.isArray(d.options) ? d.options.map(function(o) { return o && o.name ? o.name : String(o); }) : [],
    total: typeof d.total === 'number' ? d.total : null,
    statut: d.status || 'nouveau',
    quand: quand,
    devisDraft: d.devisDraft && Array.isArray(d.devisDraft.lignes) ? d.devisDraft : null,
    devisId: d.devisId || null,
    ecu: d.ecu || null,
    dossier: d.dossier || '',
    clientNotified: d.clientNotified,
    reparation: d.reparation || null,
    retractation: d.retractation || null,
    etapes: Array.isArray(d.etapes) ? d.etapes : [],
    pro: d.pro || null,
    compteId: d.compteId || '',
    avis: d.avis || null
  };
}

function refDemande(d) { return d.collection + ':' + d.id; }
function trouverDemande(ref) { return _demandes.find(function(d) { return refDemande(d) === ref; }) || null; }
function estReparation(d) { return d.source === 'reparation' || d.source === 'compte-pro' || d.source === 'boutique'; }
function estBoutique(d) { return d.source === 'boutique'; }
function nomVehDemande(d) { return [d.marque, d.modele, d.annee ? '(' + d.annee + ')' : ''].filter(Boolean).join(' '); }
function demandesNouvelles() { return _demandes.filter(function(d) { return d.statut === 'nouveau' && !estReparation(d); }); }
function comptesProNouveaux() { return _demandes.filter(function(d) { return d.statut === 'nouveau' && d.source === 'compte-pro'; }); }

// Écrit sur une demande ou un dossier. L'écran suit tout seul (écoute en direct).
function majDemande(ref, champs) {
  var i = ref.indexOf(':');
  return db.collection(ref.slice(0, i)).doc(ref.slice(i + 1)).update(champs).catch(function(e) {
    toast('Le changement n\'a pas été enregistré', 'erreur', { detail: messageErreur(e) });
    throw e;
  });
}

function marquerDemande(ref, statut) {
  majDemande(ref, { status: statut }).catch(function() {});
  toast(statut === 'traite' ? 'Demande classée' : 'Demande remise à traiter', 'ok', { action: { texte: 'Annuler', fn: function() { majDemande(ref, { status: statut === 'traite' ? 'nouveau' : 'traite' }).catch(function() {}); } } });
}

// Devis d'une demande (le devis complémentaire d'un dossier est à part)
function devisDeDemande(d, ref) {
  return lecture('docs').find(function(x) { return x.type === 'devis' && !x.complementDe && ((d.devisId && x.id === d.devisId) || x.demandeRef === ref); }) || null;
}

function clientDeDemande(d) {
  var r = d.reparation || {};
  return clientDuDoc({ cn: r.societe || (d.pro && d.pro.societe) || d.nom, ct: d.tel, ce: d.email }, lecture('clients'));
}

// ── De la demande au devis ──
// Remplit le formulaire (sans l'afficher). Ce que le client a écrit va dans les
// notes internes : elles ne sont jamais imprimées.
function remplirFormDemande(ref) {
  var d = trouverDemande(ref), r = d.reparation || {}, ct = r.contact || {}, cl = clientDeDemande(d);
  resetForm(false, 'devis');
  _demandeActuelle = ref;
  if (cl) selectClient(cl.id);
  var mettre = function(id, v) { if (v) $(id).value = v; };
  mettre('f-cnom', cl ? '' : r.societe || d.nom || d.email || d.tel);
  mettre('f-ctel', d.tel);
  mettre('f-cemail', d.email);
  mettre('f-cadr', ct.adresse);
  mettre('f-cville', ct.ville ? [ct.cp, ct.ville].filter(Boolean).join(' ') : $('f-cville').value ? '' : d.ville);
  mettre('f-csiret', r.siret);
  mettre('f-ctva', r.tva);
  if (d.marque || d.modele || d.immat) {
    ['f-vm', 'f-vmo', 'f-vmot', 'f-van', 'f-vim', 'f-vkm'].forEach(function(id) { $(id).value = ''; });
    mettre('f-vm', d.marque); mettre('f-vmo', d.modele); mettre('f-vmot', d.moteur); mettre('f-van', d.annee);
    mettre('f-vim', d.immat); mettre('f-vkm', d.km);
  }
  var brouillon = (d.devisDraft && d.devisDraft.lignes) || [];
  if (brouillon.length) lines = brouillon.map(function(l) {
    return { id: Date.now() + Math.random(), label: l.label || '', qte: l.qte || 1, pu: l.pu || 0, desc: l.desc || '', ref: l.ref || '', remise: l.remise || 0, remiseType: l.remiseType === 'eur' ? 'eur' : 'pct' };
  });
  $('f-nint').value = [d.prestations.length && 'Demandé sur le site : ' + d.prestations.join(', '), d.message && 'Message du client : ' + d.message, r.symptomes && 'Symptômes : ' + r.symptomes, r.codes && 'Codes défaut : ' + r.codes, r.vin && 'VIN : ' + r.vin].filter(Boolean).join('\n');
  renderLines();
  calcTotaux();
  formClientMontrer(true);
  formPret(true);
}

function demandeVersDevis(ref) {
  var d = trouverDemande(ref);
  if (!d) return;
  var existant = devisDeDemande(d, ref);
  if (existant) { loadDoc(existant.id); _demandeActuelle = ref; formLiens(); return; }
  showTab('form');
  remplirFormDemande(ref);
}

// Le devis de la demande, enregistré au besoin ; null s'il manque quelque chose
function devisEnregistre(ref) {
  var d = trouverDemande(ref);
  if (!d) return null;
  var existant = devisDeDemande(d, ref);
  if (existant) return existant;
  remplirFormDemande(ref);
  return saveDoc(true);
}

// Devis complet d'une demande : enregistré, puis présenté avant l'envoi
function envoyerDevisDemande(ref) {
  var doc = devisEnregistre(ref);
  if (doc) envoyerDocument(doc.id);
}

// ── Écran « Demandes du site » ──
var _demFilter = 'nouveau';
function ouvrirDemandes() { paintDemandes(); }
function setDemFilter(f) { _demFilter = f; paintDemandes(); }

function paintDemandes() {
  var web = _demandes.filter(function(d) { return !estReparation(d); }), nb = demandesNouvelles().length;
  $('demandes-filtres').innerHTML = filtres([['nouveau', 'À traiter', nb], ['traite', 'Traitées', web.length - nb], ['', 'Toutes', web.length]], _demFilter, 'setDemFilter');
  if (!web.length && _demandesEtat !== 'ok') { $('demandes-body').innerHTML = _demandesEtat === 'erreur' ? vide('alert', 'Demandes indisponibles', 'Vérifiez la connexion : l\'écran se mettra à jour tout seul.') : '<p class="vide">Chargement…</p>'; return; }
  var l = web.filter(function(d) { return !_demFilter || (d.statut === 'nouveau') === (_demFilter === 'nouveau'); });
  $('demandes-body').innerHTML = l.length ? '<div class="ligs"><div class="lig lig-doc lig-tete" aria-hidden="true"><span>Reçue</span><span>Client</span><span>État</span><span class="lig-m">Estimation HT</span><span></span></div>' + l.map(ligneDemande).join('') + '</div>'
    : vide('check', _demFilter === 'nouveau' ? 'Aucune demande à traiter' : 'Aucune demande');
}

// Prix de toutes les lignes connus : le devis peut partir après une relecture
function devisDemandePret(d) { return !!(d.devisDraft && d.devisDraft.lignes.length && !d.devisDraft.aTarifer && d.email); }

// ── Rétractation d'un particulier (page /retractation ou espace client) ──
// Dossier ou commande visé par une déclaration, s'il a été retrouvé
function dossierRetracte(d) { return d.retractation && d.retractation.leadId ? trouverDemande('leads:' + d.retractation.leadId) : null; }
function limiteRemboursement(iso) { return new Date(Date.parse(iso) + 14 * 864e5).toLocaleDateString('fr-FR'); }

// Travail non demandé tout de suite : date avant laquelle il ne commence pas (14 jours après
// le dernier accord, reportés au lundi). Même calcul dans _lib/retractation-info.js.
function finRetractation(d) {
  var r = d.reparation || {}, c = r.complement;
  if (r.debutImmediat !== false || !d.quand) return null;
  var fin = new Date(Math.max(+d.quand, Date.parse((r.acompte && r.acompte.payeLe) || '') || 0, Date.parse((c && c.statut === 'accepte' && c.reponduLe) || '') || 0) + 14 * 864e5);
  while (fin.getUTCDay() === 0 || fin.getUTCDay() === 6) fin.setUTCDate(fin.getUTCDate() + 1);
  return fin > new Date() ? fin : null;
}

function actionDemande(d) {
  if (d.retractation) return dossierRetracte(d) ? { texte: 'Ouvrir le dossier', clic: 'ouvrirDossier(\'leads:' + d.retractation.leadId + '\')' }
    : d.statut === 'nouveau' ? { texte: 'Classer', clic: 'marquerDemande(\'' + refDemande(d) + '\',\'traite\')' } : { texte: 'Voir', clic: 'ouvrirDossier(\'' + refDemande(d) + '\')' };
  var ref = refDemande(d), devis = devisDeDemande(d, ref);
  if (devis) return { texte: devis.statut === 'créé' ? 'Envoyer le devis' : 'Voir le devis', clic: devis.statut === 'créé' ? 'envoyerDocument(' + devis.id + ')' : 'ouvrirDoc(' + devis.id + ')' };
  return devisDemandePret(d) ? { texte: 'Envoyer le devis', clic: 'envoyerDevisDemande(\'' + ref + '\')' } : { texte: 'Créer le devis', clic: 'demandeVersDevis(\'' + ref + '\')' };
}

function ligneDemande(d) {
  var ref = escHtml(refDemande(d)), a = actionDemande(d), devis = devisDeDemande(d, refDemande(d));
  var e = devis ? etatDoc(devis, lecture('facturesDeDevis')) : d.statut === 'nouveau' ? { texte: 'À traiter', cls: 'st-att' } : { texte: 'Classée', cls: 'st-off' };
  return '<div class="lig lig-doc" tabindex="0" onclick="ouvrirDossier(\'' + ref + '\')">'
    + '<div class="lig-num"><span>' + escHtml(d.quand ? ilYA(d.quand) : '') + '</span><span class="lig-s">' + escHtml((SOURCES[d.source] || SOURCES.contact).replace('Formulaire de contact', 'Formulaire').replace(' de calculateur', '')) + '</span></div>'
    + '<div class="lig-qui"><div class="lig-t">' + escHtml(d.nom || d.email || d.tel || 'Sans nom') + '</div><div class="lig-s">' + escHtml([nomVehDemande(d), d.prestations.join(', ') || d.message].filter(Boolean).join(' · ')) + '</div></div>'
    + '<div class="lig-etat"><span class="st ' + e.cls + '">' + (devis ? 'Devis ' + e.texte.toLowerCase() : e.texte) + '</span></div>'
    + '<div class="lig-m">' + (d.devisDraft && d.devisDraft.total ? fmt(d.devisDraft.total) + (d.devisDraft.aTarifer ? '<small>' + d.devisDraft.aTarifer + ' à tarifer</small>' : '') : d.total ? fmt(d.total) : '') + '</div>'
    + '<div class="lig-a"><button type="button" class="btn-s btn-sm" onclick="event.stopPropagation();' + escHtml(a.clic) + '">' + a.texte + '</button>'
      + '<button type="button" class="ibtn ibtn-s" aria-label="Autres actions" aria-haspopup="menu" onclick="event.stopPropagation();menuDemande(\'' + ref + '\',this)">' + icone('more') + '</button></div></div>';
}

function menuDemande(ref, ancre) {
  var d = trouverDemande(ref);
  if (!d) return;
  var cl = clientDeDemande(d);
  ouvrirMenu(ancre, [
    !d.retractation && { texte: devisDeDemande(d, ref) ? 'Modifier le devis' : 'Préparer le devis', icone: 'edit', fn: function() { demandeVersDevis(ref); } },
    !d.retractation && { texte: 'Prendre un rendez-vous', icone: 'calendar', fn: function() { nouveauRdvPour(d); } },
    cl && { texte: 'Fiche du client', icone: 'user', fn: function() { ouvrirClient(cl.id); } },
    '-',
    d.statut === 'nouveau' ? { texte: d.retractation ? 'Classer' : 'Classer sans devis', icone: 'check', fn: function() { marquerDemande(ref, 'traite'); } } : { texte: 'Remettre à traiter', icone: 'undo', fn: function() { marquerDemande(ref, 'nouveau'); } }
  ], d.nom);
}

// Rendez-vous pour une demande : client du carnet, sinon ses coordonnées en note
function nouveauRdvPour(d) {
  var cl = clientDeDemande(d);
  nouveauRdv(cl);
  $('rdv-title').value = [d.nom, [d.marque, d.modele].filter(Boolean).join(' ')].filter(Boolean).join(' — ');
  if (!cl) $('rdv-notes').value = [d.tel && 'Tél. ' + d.tel, d.email, d.prestations.join(', ')].filter(Boolean).join('\n');
}

// ── Fiche d'une demande, d'un dossier ou d'une commande ──
function ouvrirDossier(ref) {
  var d = trouverDemande(ref);
  if (!d) { toast(_demandesEtat === 'ok' ? 'Ce dossier n\'existe plus' : 'Les dossiers sont en cours de chargement', 'attention'); return; }
  if (d.source === 'compte-pro') { ouvrirComptePro(d); return; }
  fiche('dossier-' + ref, function() {
    var x = trouverDemande(ref);
    if (!x) { fermerPanneau(); return; }
    if (x.reparation) peindreDossier(x, ref); else peindreDemande(x, ref);
  });
}

function infosDl(l) {
  l = l.filter(function(x) { return x && x[1]; });
  return l.length ? '<dl class="infos">' + l.map(function(x) { return '<dt>' + x[0] + '</dt><dd>' + (x[2] ? x[1] : escHtml(x[1]).replace(/\n/g, '<br>')) + '</dd>'; }).join('') + '</dl>' : '';
}

function boutonsContact(tel, email, sujet) {
  var mobile = /^33[67]/.test(telInter(tel));
  return (tel || email) ? '<div class="contacts">' + lienTel(tel)
    + (mobile ? '<a class="btn-s" href="https://wa.me/' + telInter(tel) + '" target="_blank" rel="noopener">' + icone('message') + '<span>WhatsApp</span></a>' : '')
    + (email ? '<a class="btn-s" href="mailto:' + escHtml(email) + (sujet ? '?subject=' + encodeURIComponent(sujet) : '') + '">' + icone('mail') + '<span>E-mail</span></a>' : '') + '</div>' : '';
}

function peindreDemande(d, ref) {
  var a = actionDemande(d), cl = clientDeDemande(d), b = d.devisDraft, devis = devisDeDemande(d, ref), r = escHtml(ref);
  var html = boutonsContact(d.tel, d.email, 'Votre demande AREPROG')
    + '<section class="pan-s">' + infosDl([
      ['Client', cl ? '<button type="button" class="lien" onclick="ouvrirClient(' + cl.id + ')">' + escHtml(cl.nom) + '</button>' : escHtml(d.nom) + ' <span class="tag">Nouveau client</span>', true],
      ['E-mail', d.email], ['Véhicule', nomVehDemande(d)], ['Motorisation', d.moteur], ['Kilométrage', fmtKm(d.km)], ['Plaque', String(d.immat || '').toUpperCase()], ['Ville', d.ville],
      !d.retractation && ['Prestations', d.prestations.join(', ')],
      d.retractation && ['Contrat indiqué', d.retractation.contrat],
      d.retractation && ['Déclarée', dateHeure(d.retractation.at)],
      d.retractation && ['À rembourser avant', limiteRemboursement(d.retractation.at)],
      d.retractation && ['Accusé de réception', d.retractation.accuse ? 'Envoyé au client' : '<span class="st st-ko">Non envoyé</span> Il est obligatoire : envoyez-le au client.', true],
      d.retractation && !dossierRetracte(d) && ['À savoir', 'Aucun dossier à ce numéro et cet e-mail. Cherchez le client dans vos devis et factures.'],
      d.ecu && ['Dossier', d.dossier], d.ecu && ['Calculateur', [d.ecu.ref, d.ecu.numero].filter(Boolean).join(' · ')], d.ecu && ['Prise en charge', d.ecu.mode === 'atelier' ? 'Dépôt à l\'atelier' : 'Envoi postal'],
      ['Estimation', d.total ? fmt(d.total) : ''],
      d.ecu && d.clientNotified === false && ['À savoir', '<span class="st st-att">E-mail d\'instructions non parti</span> Transmettez l\'adresse d\'envoi au client.', true]
    ]) + '</section>'
    + (d.message ? '<section class="pan-s"><h3 class="pan-h">Message</h3><blockquote class="note-int">' + escHtml(d.message).replace(/\n/g, '<br>') + '</blockquote></section>' : '')
    + (devis ? '<section class="pan-s"><h3 class="pan-h">Devis</h3>' + resDoc(devis) + '</section>'
      : b && b.lignes.length ? '<section class="pan-s"><h3 class="pan-h">Devis préparé automatiquement</h3><ul class="plig">' + b.lignes.map(function(l) { return '<li><div>' + escHtml(l.label) + '</div>' + (l.pu > 0 ? '<b>' + fmt(l.pu * (l.qte || 1)) + '</b>' : '<span class="tag tag-att">À tarifer</span>') + '</li>'; }).join('') + '<li class="plig-t"><div>Total HT</div><b>' + fmt(b.total) + '</b></li></ul></section>' : '');
  ouvrirPanneau({
    cle: 'dossier-' + ref, titre: escHtml(d.nom || d.email || 'Demande du site'), sous: escHtml([SOURCES[d.source] || SOURCES.contact, d.quand ? dateHeure(d.quand) : ''].filter(Boolean).join(' · ')), html: html,
    pied: (d.statut === 'nouveau' && a.texte !== 'Classer' ? '<button type="button" class="btn-s" onclick="marquerDemande(\'' + r + '\',\'traite\')">Classer</button>' : '')
      + (devisDemandePret(d) && !devis ? '<button type="button" class="btn-s" onclick="demandeVersDevis(\'' + r + '\')">Modifier le devis</button>' : '')
      + '<button type="button" class="ibtn ibtn-b" aria-label="Autres actions" aria-haspopup="menu" onclick="menuDemande(\'' + r + '\',this)">' + icone('more') + '</button>'
      + (a.texte === 'Voir' ? '' : '<button type="button" class="btn-p" onclick="' + escHtml(a.clic) + '">' + a.texte + '</button>')
  });
}

// Document cité dans une fiche
function resDoc(d) {
  var e = etatDoc(d, lecture('facturesDeDevis'));
  return '<button type="button" class="res" onclick="ouvrirDoc(' + d.id + ')">' + icone(d.type === 'facture' ? 'receipt' : 'file') + '<span class="res-c"><span class="res-t">' + escHtml(d.num || 'Sans numéro') + ' · ' + fmt(d.ttc) + '</span><span class="res-s">' + fmtDate(d.date) + '</span></span><span class="st ' + e.cls + '">' + e.texte + '</span></button>';
}

// ── 5. À FAIRE ET ACCUEIL ─────────────────────────────────────────────
// Une seule règle du jeu pour toute la gestion : suiteDossier() dit, pour un
// dossier ou une commande, qui doit agir et sur quoi. L'accueil, les colonnes
// et les pastilles du menu s'en servent tous.

// Relance d'un client silencieux : jours d'attente avant de la proposer
var RELANCE_DOSSIER = { attente_accord: 5, prete: 5, payee: 8, enregistree: 8, preparation: 10, non_reparee: 8 };
var RELANCE_DOSSIER_MAX = 2;

// Jours passés à l'étape en cours
function ageEtape(d) {
  var e = repEtape(d), at = '';
  (d.etapes || []).forEach(function(x) { if (x && x.etape === e && x.at > at) at = x.at; });
  return joursDepuis(at || (e === 'payee' && btqInfo(d).payeLe) || d.quand) || 0;
}

// Colis sans nouvelle depuis 5 jours (repéré par reparation-relances)
function colisImmobile(d) {
  var r = d.reparation || {}, e = repEtape(d);
  if (e === 'annulee') return false;
  return ['colisAller', 'colis'].some(function(k) { var c = r[k]; return !!c && !!c.alerteLe && c.alerteLe === (c.statutLe || c.creeLe) && (k === 'colis' || e === 'enregistree'); });
}

// → { qui: 'moi' | 'client' | 'colis' | 'fini' | 'abandon', texte, action: { texte, clic }, urgent }
function suiteDossier(d) {
  var r = d.reparation || {}, btq = estBoutique(d) ? btqInfo(d) : null, e = repEtape(d), ref = escHtml(refDemande(d)), age = ageEtape(d);
  var vers = function(k) { return { texte: verbeEtape(d, k), clic: 'majEtapeReparation(\'' + ref + '\',\'' + k + '\')' }; };
  var fn = function(texte, clic) { return { texte: texte, clic: clic }; };
  var moi = function(texte, action, urgent) { return { qui: 'moi', texte: texte, action: action, urgent: !!urgent }; };
  // Le client doit faire quelque chose ; sans nouvelles, une relance est proposée
  var client = function(texte, action, relance) {
    var l = (r.relances || []).filter(function(x) { return x.etape === e; }), dernier = l.length ? joursDepuis(l[l.length - 1].at) : null;
    if (relance && age >= RELANCE_DOSSIER[e] && l.length < RELANCE_DOSSIER_MAX && (dernier === null || dernier >= RELANCE_PAUSE)) return moi(texte + ' depuis ' + age + ' jours', fn('Relancer', relance === true ? 'relancerDossier(\'' + ref + '\')' : relance));
    return { qui: 'client', texte: texte, action: action };
  };
  var sendcloud = function(sens, programmer) { return 'etiquetteSendcloud(\'' + ref + '\'' + (sens ? ',\'' + sens + '\'' : '') + (programmer ? ',true' : '') + ')'; };

  if (btq && r.sav) {
    if (r.sav.statut === 'demandee') return moi('Retour demandé, à examiner', fn('Examiner', 'ouvrirDossier(\'' + ref + '\')'), true);
    if (r.sav.statut === 'acceptee') return { qui: 'colis', texte: 'Retour attendu', action: fn('Retour reçu', 'btqSav(\'' + ref + '\',\'recu\')') };
    if (r.sav.statut === 'recu') return moi('Retour reçu, à régler', fn('Clore', 'btqSav(\'' + ref + '\',\'close\')'), true);
  }
  if (e === 'attente_paiement') return { qui: 'abandon', texte: 'Paiement abandonné' };
  if (e === 'expediee' || e === 'annulee') return { qui: 'fini', texte: repLibelle(e, d) };
  // Rétractation : le travail s'arrête, on rembourse et on rend le boîtier s'il est arrivé.
  // Réparation finie (étape « prête ») : le droit est perdu, le dossier suit son cours.
  if (r.retractation && !(btq && r.sav) && e !== 'non_reparee' && e !== 'prete') {
    var rendu = !btq && e !== 'enregistree';
    var retract = moi(rendu ? 'Rétractation : arrêter et renvoyer le boîtier' : 'Rétractation : clore et rembourser', rendu ? vers('non_reparee') : fn('Clore', 'majEtapeReparation(\'' + ref + '\',\'annulee\')'), true);
    retract.retractation = true;
    return retract;
  }
  if (colisImmobile(d)) return moi('Colis immobile depuis plus de 5 jours', fn('Voir le colis', 'ouvrirDossier(\'' + ref + '\')'), true);

  // Rendre la pièce au client : règlement d'abord, étiquette ensuite
  var rendre = function(enMain) {
    var solde = repSolde(refDemande(d));
    var terme = r.factureMensuelle || (btq && btq.paiementMode === '30j');
    // À 30 jours, le clonage se facture aussi au renvoi : seul son règlement n'est pas attendu
    if (e !== 'non_reparee' && !r.factureMensuelle && !(btq && btq.option !== 'clonage')) {
      // La facture du calculateur, payée à la commande, ne compte pas pour le clonage
      if (!solde.factures.some(function(f) { return !btq || f.source !== 'boutique'; })) return moi(btq ? 'Clonage à facturer' : 'Réparé, à facturer', fn('Facturer', 'facturerDossier(\'' + ref + '\')'));
      if (complementManquant(d, solde.factures)) return moi('Devis complémentaire à facturer', fn('Facturer', 'facturerDossier(\'' + ref + '\')'));
    }
    if (solde.reste > 0.005 && !terme) {
      var f = solde.factures.find(factureDue) || solde.factures[0];
      return client(fmt(solde.reste) + ' à régler', enMain || (r.retourAuto && r.retourAuto.statut === 'attente') ? fn('Encaisser', 'openPaiementModal(' + f.id + ')') : fn('Étiquette au paiement', sendcloud('retour', true)), 'relancerDocument(' + f.id + ')');
    }
    if (enMain) return client(btq ? 'Prête, à retirer à l\'atelier' : 'Prêt, à récupérer à l\'atelier', vers('expediee'), e === 'preparation' || e === 'prete' || e === 'non_reparee');
    if (r.retourAuto && r.retourAuto.statut === 'erreur' && !(r.colis && r.colis.parcelId)) return moi('Étiquette de retour non créée', fn('Étiquette', sendcloud()), true);
    return r.colis && r.colis.parcelId ? moi('Étiquette prête, à expédier', vers('expediee')) : moi('À expédier', fn('Étiquette', sendcloud()));
  };

  if (btq) {
    var clonage = btq.option === 'clonage', retrait = btq.livraison === 'retrait';
    if (e === 'payee') return clonage ? client('Calculateur d\'origine attendu', vers('recue'), true) : moi('À préparer', vers('preparation'));
    if (e === 'recue') return finRetractation(d) ? client('Attendre le ' + finRetractation(d).toLocaleDateString('fr-FR') + ' (rétractation)', vers('clonage')) : moi('À cloner', vers('clonage'));
    if (e === 'clonage') return moi('Clonage en cours', vers('prete'));
    return rendre(retrait);
  }

  var ac = r.acompte, postal = r.envoi === 'postal', c = r.complement;
  if (e === 'enregistree') {
    if (!postal) return client('Boîtier attendu à l\'atelier', vers('recue'), true);
    if (r.colisAller && r.colisAller.parcelId) {
      var parti = r.colisAller.statutLe && !/ready|announc|label/i.test(r.colisAller.statut || '');
      return parti ? { qui: 'colis', texte: 'Colis en route', action: vers('recue') } : client('Étiquette envoyée, colis attendu', vers('recue'), true);
    }
    if (r.sansAcompte) return moi('Étiquette d\'envoi à créer', fn('Étiquette', sendcloud('aller')));
    if (!ac) return moi('Devis et acompte à envoyer', fn('Devis + acompte', 'demanderAcompte(\'' + ref + '\')'));
    // Enregistré mais jamais parti (fenêtre d'envoi fermée) : le client attend toujours
    var dv = ac.statut === 'demande' && lecture('docs').find(function(x) { return x.id === ac.devisId; });
    if (dv && dv.statut === 'créé') return moi('Devis prêt, pas encore envoyé', fn('Envoyer', 'demanderAcompte(\'' + ref + '\')'));
    if (ac.statut === 'paye') return ac.etiquette && !ac.etiquetteErreur && joursDepuis(ac.payeLe) < 1 ? { qui: 'colis', texte: 'Acompte payé, étiquette en cours', action: vers('recue') }
      : moi(ac.etiquetteErreur ? 'Étiquette du client non créée' : 'Acompte payé, étiquette à créer', fn('Étiquette', sendcloud('aller')), true);
    return client('Acompte de ' + fmtRond(ac.montant) + (ac.relanceLe ? ' relancé' : ' demandé'), vers('recue')); // relance automatique à 48 h
  }
  if (c && c.statut === 'brouillon' && (e === 'recue' || e === 'diagnostic' || e === 'attente_accord')) return moi('Devis complémentaire à soumettre', fn('Soumettre', 'soumettreComplement(\'' + ref + '\')'));
  if (e === 'recue') return finRetractation(d) ? client('Attendre le ' + finRetractation(d).toLocaleDateString('fr-FR') + ' (rétractation)', vers('diagnostic')) : moi('À diagnostiquer', vers('diagnostic'));
  if (e === 'diagnostic') return moi('Diagnostic en cours', vers('reparation'));
  if (e === 'attente_accord') return client('Accord du client attendu', vers('reparation'), true);
  if (e === 'reparation') return moi('En réparation', vers('prete'));
  return rendre(!postal);
}

// Ce que dit le bouton qui fait passer à l'étape suivante
function verbeEtape(d, k) {
  if (k === 'recue') return estBoutique(d) ? 'Original reçu' : 'Boîtier reçu';
  if (k === 'expediee') return (estBoutique(d) ? btqInfo(d).livraison === 'retrait' : d.reparation.envoi === 'atelier') ? 'Remis au client' : 'Expédié';
  return { diagnostic: 'Commencer', reparation: repEtape(d) === 'attente_accord' ? 'Accord reçu' : 'Réparer', prete: estBoutique(d) ? 'Clone prêt' : 'Réparé', preparation: 'Préparée', clonage: 'Cloner' }[k] || repLibelle(k, d);
}

// Tout ce qui attend une action de votre part, le plus pressé d'abord.
// { groupe, ecran, urgent, le, icone, titre, sous, action: { texte, clic }, ouvrir }
function listeAFaire() { return lecture('aFaire'); }

function calculerAFaire() {
  var l = [], docs = lecture('docs'), idx = lecture('facturesDeDevis'), rdvs = lecture('rdvs'), auj = today();
  var ajouter = function(groupe, x) { x.groupe = groupe; l.push(x); };

  _demandes.forEach(function(d) {
    var ref = escHtml(refDemande(d)), r = d.reparation;
    if (r) {
      var s = suiteDossier(d);
      if (s.qui !== 'moi') return;
      ajouter('dossiers', { ecran: estBoutique(d) ? 'boutique' : 'reparations', urgent: s.urgent, le: ageEtape(d), icone: estBoutique(d) ? 'bag' : 'cpu',
        titre: s.texte, sous: [r.societe || d.nom, r.boitierNom, d.dossier].filter(Boolean).join(' · '), action: s.action, ouvrir: 'ouvrirDossier(\'' + ref + '\')' });
    } else if (d.statut === 'nouveau' && d.source === 'compte-pro') {
      ajouter('clients', { ecran: 'reparations', le: joursDepuis(d.quand), icone: 'building', titre: 'Nouveau compte pro : ' + ((d.pro && d.pro.societe) || d.nom), sous: [d.pro && d.pro.activite, d.quand && ilYA(d.quand)].filter(Boolean).join(' · '),
        action: { texte: 'Voir', clic: 'ouvrirDossier(\'' + ref + '\')' }, ouvrir: 'ouvrirDossier(\'' + ref + '\')' });
    } else if (d.statut === 'nouveau' && d.retractation) {
      var vise = dossierRetracte(d), sv = vise && vise.reparation ? suiteDossier(vise) : null;
      if (sv && (sv.retractation || (vise.reparation.sav && sv.qui !== 'fini'))) return; // déjà signalée par le dossier
      ajouter('clients', { ecran: 'demandes', urgent: true, le: joursDepuis(d.quand), icone: 'undo', titre: 'Rétractation : ' + (d.nom || d.email), sous: d.retractation.contrat + ' · à rembourser avant le ' + limiteRemboursement(d.retractation.at),
        action: { texte: 'Examiner', clic: 'ouvrirDossier(\'' + ref + '\')' }, ouvrir: 'ouvrirDossier(\'' + ref + '\')' });
    } else if (d.statut === 'nouveau') {
      ajouter('clients', { ecran: 'demandes', le: joursDepuis(d.quand), icone: 'inbox', titre: d.nom || d.email || d.tel || 'Demande du site', sous: [nomVehDemande(d), d.prestations.join(', ') || d.message || SOURCES[d.source], d.quand && ilYA(d.quand)].filter(Boolean).join(' · '),
        action: actionDemande(d), ouvrir: 'ouvrirDossier(\'' + ref + '\')' });
    }
  });
  rdvs.filter(function(r) { return r.statut === 'a_confirmer' && r.date >= auj; }).forEach(function(r) {
    ajouter('clients', { ecran: 'agenda', urgent: joursDepuis(r.date) >= -2, avant: true, le: joursDepuis(r.date), icone: 'calendar', titre: 'Rendez-vous demandé : ' + (r.clientNom || r.title), sous: jourLisible(r.date) + (r.heure ? ' à ' + r.heure : ''),
      action: { texte: 'Confirmer', clic: 'confirmerRdv(\'' + escHtml(r.id) + '\')' }, ouvrir: 'ouvrirRdv(\'' + escHtml(r.id) + '\')' });
  });
  docs.filter(function(d) { return d.envoiPropose; }).forEach(function(d) {
    ajouter('clients', { ecran: 'today', le: joursDepuis(d.envoiPropose.at), icone: 'send', titre: 'Envoi préparé par Claude : ' + (d.num || ''), sous: [d.cn, fmt(d.ttc), d.envoiPropose.to].filter(Boolean).join(' · '),
      action: { texte: 'Vérifier', clic: 'ouvrirEnvoiPropose(' + d.id + ')' }, ouvrir: 'ouvrirDoc(' + d.id + ')' });
  });
  var avis = avisEnAttente();
  if (avis) ajouter('clients', { ecran: 'reparations', le: 0, icone: 'star', titre: avis > 1 ? avis + ' avis clients à publier' : 'Un avis client à publier', sous: 'Affiché sur le site après votre accord', action: { texte: 'Lire', clic: 'SEGS.dossiers.aller(\'avis\')' }, ouvrir: 'SEGS.dossiers.aller(\'avis\')' });

  // Facturation groupée : proposée au début du mois suivant
  var groupes = repAFacturer(moisCle(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)));
  if (groupes.length) {
    var nd = groupes.reduce(function(s, g) { return s + g.dossiers.length; }, 0);
    ajouter('ventes', { ecran: 'reparations', le: 0, icone: 'receipt', titre: 'Facturation pro du mois dernier', sous: pluriel(nd, 'dossier') + ' à facturer · ' + groupes.map(function(g) { return g.societe; }).join(', '), action: { texte: 'Facturer', clic: 'SEGS.dossiers.aller(\'mensuel\')' }, ouvrir: 'SEGS.dossiers.aller(\'mensuel\')' });
  }

  lireBrouillons().filter(function(b) { return b.doc && String(b.cle) !== String(_brouillonCle); }).forEach(function(b) {
    ajouter('ventes', { le: 0, icone: 'edit', titre: 'Saisie non terminée : ' + DOC_NOMS[b.doc.type] + (b.doc.cn ? ' pour ' + b.doc.cn : ''), sous: 'Commencé ' + ilYA(b.le), action: { texte: 'Reprendre', clic: 'reprendreBrouillon(\'' + escHtml(b.cle) + '\')' }, ouvrir: 'reprendreBrouillon(\'' + escHtml(b.cle) + '\')' });
  });
  docs.forEach(function(d) {
    if (d.type === 'ordre' || d.statut === 'annulé' || d.envoiPropose) return;
    var x = { le: 0, sous: [d.cn, [d.vm, d.vmo].filter(Boolean).join(' '), fmt(d.type === 'facture' ? docResteDu(d) : d.ttc)].filter(Boolean).join(' · '), ouvrir: 'ouvrirDoc(' + d.id + ')' };
    // Le devis ou la facture d'un dossier suit le dossier, plus haut
    var dossier = d.demandeRef && trouverDemande(d.demandeRef);
    if (relanceDue(d, idx)) {
      var fact = d.type === 'facture', retard = retardFacture(d);
      if (dossier && dossier.reparation && suiteDossier(dossier).qui !== 'fini') return;
      x.icone = fact ? 'receipt' : 'file';
      x.urgent = retard > 30;
      x.le = joursDepuis(d.date);
      x.titre = fact ? 'Facture ' + d.num + (retard ? ' en retard de ' + pluriel(retard, 'jour') : ' impayée depuis ' + pluriel(x.le, 'jour')) : 'Devis ' + d.num + ' sans réponse depuis ' + pluriel(joursDepuis(d.lastEmailAt || d.date), 'jour');
      x.action = { texte: 'Relancer', clic: 'relancerDocument(' + d.id + ')' };
      ajouter('ventes', x);
    } else if (d.statut === 'accepté' && d.type === 'devis' && !idx[d.num] && !(dossier && dossier.reparation) && joursDepuis(d.date) <= 60) {
      var lies = rdvs.filter(function(r) { return docIdsDuRdv(r).indexOf(d.id) >= 0; });
      if (lies.some(function(r) { return r.date > auj; })) return; // les travaux sont prévus
      x.icone = lies.length ? 'receipt' : 'calendar';
      x.titre = lies.length ? 'Devis ' + d.num + ' à facturer' : 'Devis ' + d.num + ' accepté, sans rendez-vous';
      x.action = lies.length ? { texte: 'Facturer', clic: 'devisToFacture(' + d.id + ')' } : { texte: 'Planifier', clic: 'rdvPourDoc(' + d.id + ')' };
      ajouter('ventes', x);
    } else if (d.statut === 'créé' && d.ce && !(dossier && dossier.reparation) && docResteDu(d) > 0.005 && joursDepuis(d.date) <= 30) {
      x.icone = 'send';
      x.titre = (d.type === 'facture' ? 'Facture ' : 'Devis ') + d.num + ' pas encore envoyé' + (d.type === 'facture' ? 'e' : '');
      x.action = { texte: 'Envoyer', clic: 'envoyerDocument(' + d.id + ')' };
      ajouter('ventes', x);
    }
  });
  // Les urgences, puis les rendez-vous demandés (le créneau attend), puis le plus ancien
  return l.sort(function(a, b) { return (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || (b.avant ? 1 : 0) - (a.avant ? 1 : 0) || (b.le || 0) - (a.le || 0); });
}

function ligneAFaire(x) {
  return '<li class="faire-i" tabindex="0" onclick="' + x.ouvrir + '"><span class="faire-ic' + (x.urgent ? ' is-ko' : '') + '">' + icone(x.urgent ? 'alert' : x.icone) + '</span>'
    + '<div class="faire-c"><div class="faire-t">' + escHtml(x.titre) + '</div><div class="faire-s">' + escHtml(x.sous) + '</div></div>'
    + '<button type="button" class="btn-s btn-sm" onclick="event.stopPropagation();' + x.action.clic + '">' + x.action.texte + '</button></li>';
}

// ── Accueil ──
var _accDeplie = {}, ACC_MAX = 5;
function deplierAFaire(g) { _accDeplie[g] = !_accDeplie[g]; renderToday(); }

function renderToday() {
  var maintenant = new Date(), l = listeAFaire(), charge = _demandesEtat === 'attente';
  $('accueil-bonjour').textContent = (maintenant.getHours() < 18 ? 'Bonjour' : 'Bonsoir') + ' Arthur';
  $('today-date').textContent = maintenant.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  var bloc = function(g, titre, ecran) {
    var x = l.filter(function(y) { return y.groupe === g; }), long = x.length > ACC_MAX + 1, vus = long && !_accDeplie[g] ? x.slice(0, ACC_MAX) : x;
    if (!x.length) return '';
    return '<section class="acc-bloc"><h2 class="acc-h">' + titre + ' <small>' + x.length + '</small>' + (ecran ? '<button type="button" class="lien" onclick="' + ecran[1] + '">' + ecran[0] + '</button>' : '') + '</h2>'
      + '<ul class="faire">' + vus.map(ligneAFaire).join('') + (long ? '<li><button type="button" class="faire-plus" onclick="deplierAFaire(\'' + g + '\')">' + (_accDeplie[g] ? 'Réduire' : 'Voir les ' + (x.length - ACC_MAX) + ' autres') + '</button></li>' : '') + '</ul></section>';
  };
  var listes = bloc('clients', 'Demandes et rendez-vous', ['Demandes du site', 'showTab(\'demandes\')'])
    + bloc('dossiers', 'Dossiers et commandes', ['Tous les dossiers', 'SEGS.dossiers.aller(\'dossiers\')'])
    + bloc('ventes', 'Devis et factures', ['À encaisser', 'ouvrirVentes(\'impayes\')']);
  $('today-body').innerHTML = '<div class="acc"><div class="acc-c">'
    + (listes || (charge ? '<p class="vide">Chargement…</p>' : vide('check', 'Tout est à jour', 'Rien n\'attend votre réponse.', '<button class="btn-s" onclick="newDoc(\'devis\')">Nouveau devis</button>')))
    + (_demandesEtat === 'erreur' ? '<p class="etat ko">Les demandes du site ne sont pas joignables : elles s\'afficheront au retour de la connexion.</p>' : '')
    + '</div><div class="acc-m">' + accueilRdvs(maintenant) + accueilChiffres() + '</div></div>';
}

function accueilRdvs(maintenant) {
  // Un rendez-vous reste « en cours » une heure après son début
  var auj = jourISO(maintenant), limite = new Date(maintenant - 3600000), hm = jourISO(limite) === auj ? ('0' + limite.getHours()).slice(-2) + ':' + ('0' + limite.getMinutes()).slice(-2) : '';
  var passe = function(r) { return !!r.heure && r.heure < hm; };
  var futurs = lecture('rdvs').filter(function(r) { return r.date >= auj; }).sort(function(a, b) { return (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')); });
  var jour = futurs.filter(function(r) { return r.date === auj; }), suite = futurs.find(function(r) { return r.date > auj; });
  return '<div class="card"><div class="card-tete"><h2 class="card-title">Aujourd\'hui à l\'atelier</h2><button type="button" class="lien" onclick="showTab(\'agenda\')">Agenda</button></div>'
    + (jour.length ? '<ul class="rdvj">' + jour.map(function(r) {
      var cl = clientDuRdv(r), docs = docsDuRdv(r, lecture('docs'));
      return '<li tabindex="0"' + (passe(r) ? ' class="is-past"' : '') + ' onclick="ouvrirRdv(\'' + escHtml(r.id) + '\')"><span class="rdvj-h">' + escHtml(r.heure || '—') + '</span><div class="res-c"><div class="res-t">' + escHtml(r.title || 'Rendez-vous') + '</div>'
        + '<div class="res-s">' + escHtml([cl && (r.title || '').indexOf(cl.nom) < 0 ? cl.nom : '', docs.map(function(x) { return x.num; }).join(', ')].filter(Boolean).join(' · ')) + '</div></div>' + (r.statut === 'a_confirmer' ? '<span class="st st-att">À confirmer</span>' : '') + '</li>';
    }).join('') + '</ul>' + (jour.every(passe) ? '<p class="rdvj-fin">Plus de rendez-vous aujourd\'hui.</p>' : '') : '<p class="vide">Aucun rendez-vous aujourd\'hui.</p>')
    + (suite ? '<p class="rdvj-suite">Ensuite : <button type="button" class="lien" onclick="ouvrirRdv(\'' + escHtml(suite.id) + '\')">' + escHtml(jourLisible(suite.date) + (suite.heure ? ' à ' + suite.heure : '') + ', ' + (suite.title || 'rendez-vous')) + '</button></p>' : '') + '</div>';
}

function accueilChiffres() {
  var c = chiffres(lecture('docs'), 'mois'), cache = isCaHidden(), dus = lecture('docs').filter(function(d) { return factureDue(d) && d.statut !== 'créé'; }), retard = dus.filter(retardFacture);
  var m = function(n) { return cache ? '•••' : fmtRond(n); }, somme = function(l) { return l.reduce(function(s, d) { return s + docResteDu(d); }, 0); };
  return '<div class="card"><div class="card-tete"><h2 class="card-title">Ce mois-ci</h2><button type="button" class="lien" onclick="showTab(\'stats\')">Finances</button></div><div class="chif">'
    + '<div><div class="chif-l">Facturé HT</div><div class="chif-v">' + m(c.ht) + '</div><div class="chif-s">' + pluriel(c.nb, 'facture') + '</div></div>'
    + '<div><div class="chif-l">Encaissé TTC</div><div class="chif-v">' + m(c.encaisse) + '</div><div class="chif-s">' + pluriel(c.nbEnc, 'paiement') + '</div></div>'
    + '<div><div class="chif-l">À encaisser TTC</div><div class="chif-v">' + m(somme(dus)) + '</div><div class="chif-s">' + pluriel(dus.length, 'facture') + '</div></div>'
    + '<div><div class="chif-l">Dont en retard</div><div class="chif-v' + (retard.length ? ' is-ko' : '') + '">' + m(somme(retard)) + '</div><div class="chif-s">' + pluriel(retard.length, 'facture') + '</div></div></div></div>';
}

// ── Messages relus avant l'envoi ──
// Rien ne part sans votre clic. Rend true si l'e-mail est parti.
async function ecrireAuClient(titre, o) {
  if (!o.email) {
    var m = await saisir(titre, { texte: 'Pas d\'adresse e-mail : copiez le message pour l\'envoyer par SMS ou WhatsApp.', type: 'textarea', lignes: 10, libelle: 'Message', valeur: o.message, ok: 'Copier', selection: false });
    if (m === null) return false;
    copierTexte(m, 'Message copié');
    return true;
  }
  var r = await saisirChamps(titre, { large: true, ok: 'Envoyer', selection: false, texte: 'À ' + o.email,
    champs: [{ cle: 'sujet', libelle: 'Objet', valeur: o.sujet }, { cle: 'message', libelle: 'Message', type: 'textarea', lignes: 11, valeur: o.message }],
    verifier: function(v) { return v.sujet && v.message ? '' : 'L\'objet et le message sont obligatoires.'; } });
  if (!r) return false;
  try {
    await envoyerEmail(o.email, r.sujet, '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1c1f">' + escHtml(r.message).replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>') + '</div>', NOTIF_EMAIL);
    toast('E-mail envoyé', 'ok', { detail: 'À ' + o.email });
    return true;
  } catch (e) {
    toast('L\'e-mail n\'est pas parti', 'erreur', { detail: messageErreur(e) });
    return false;
  }
}

function signature() {
  var t = loadTemplate(), contact = [t.tel, t.web].filter(Boolean).join(' · ');
  return 'Cordialement,\n' + (t.nom || 'AREPROG') + (contact ? '\n' + contact : '');
}

// Relance d'un client qui ne répond plus sur son dossier
async function relancerDossier(ref) {
  var d = trouverDemande(ref);
  if (!d) return;
  var r = d.reparation, e = repEtape(d), espace = 'https://areprog.fr/reparation/compte?dossier=' + encodeURIComponent(d.dossier), prenom = ((r.contact || {}).prenom || '').trim();
  var corps = e === 'attente_accord' ? 'Votre devis complémentaire' + (r.complement && r.complement.devisNum ? ' ' + r.complement.devisNum : '') + ' attend votre réponse. Vous pouvez l\'accepter ou le refuser depuis votre espace client :\n' + espace + '\n\nTant que nous n\'avons pas votre accord, la réparation reste en attente.'
    : e === 'payee' ? 'Nous attendons votre calculateur d\'origine pour réaliser le clonage de votre commande. L\'adresse et les consignes d\'envoi sont dans votre espace client :\n' + espace
    : e === 'enregistree' ? (r.envoi === 'postal' ? 'Votre étiquette d\'envoi prépayée est prête et nous n\'avons pas encore reçu votre boîtier. Vous pouvez la télécharger à nouveau depuis votre espace client :\n' + espace : 'Votre dossier de réparation est ouvert et nous n\'avons pas encore reçu votre boîtier à l\'atelier. Dites-nous quand vous pensez passer, ou si vous préférez l\'envoyer.')
    : 'Votre ' + (r.boitierNom || 'pièce') + ' est ' + (e === 'non_reparee' ? 'disponible' : 'prêt') + ' et vous attend à l\'atelier de Biarritz. Dites-nous quand vous pensez passer le récupérer.';
  var ok = await ecrireAuClient('Relancer ' + (r.societe || d.nom), { email: d.email, sujet: 'Votre dossier ' + d.dossier + ' : nous attendons de vos nouvelles', message: 'Bonjour' + (prenom ? ' ' + prenom : '') + ',\n\n' + corps + '\n\nUne question ? Répondez simplement à cet e-mail.\n\n' + signature() });
  if (ok) majDemande(ref, { 'reparation.relances': firebase.firestore.FieldValue.arrayUnion({ etape: e, at: new Date().toISOString() }) }).catch(function() {});
}

// ── Rendez-vous ──
function rdvParId(id) { return loadRdvs().find(function(r) { return String(r.id) === String(id); }) || null; }

function ouvrirRdv(id) {
  var r = rdvParId(id);
  if (!r) { toast('Ce rendez-vous n\'existe plus', 'attention'); return; }
  calDate = new Date(r.date + 'T12:00');
  calSelected = new Date(r.date + 'T12:00');
  showTab('agenda');
}

// Rendez-vous pour un devis : client, véhicule et document déjà rattachés
function rdvPourDoc(id) {
  var d = docParId(id), cl = d && clientDuDoc(d);
  if (!d) return;
  openRdvModal(null);
  $('rdv-title').value = [d.cn, resumePrestations(d)].filter(Boolean).join(' — ').slice(0, 120);
  rdvModalDocIds = [d.id];
  if (cl) rdvChoisirClient(cl.id, vehsDe(cl).findIndex(function(v) { return d.vim ? normPlaque(v.vim) === normPlaque(d.vim) : normQs(v.vmo) === normQs(d.vmo); }));
  renderRdvModalDocs();
}

// Demande de rendez-vous faite en ligne : confirmée ici, message relu avant l'envoi
async function confirmerRdv(id) {
  var r = rdvParId(id), cl = r && clientDuRdv(r);
  if (!r) return;
  var quand = new Date(r.date + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  if (!await ecrireAuClient('Confirmer le rendez-vous', { email: r.clientEmail || (cl && cl.email) || '', sujet: 'Votre rendez-vous du ' + quand + ' est confirmé', message: buildConfirmMsg(r) })) return;
  saveRdvs(loadRdvs().map(function(x) { return x.id !== r.id ? x : Object.assign(x, { statut: 'confirme' }, !x.clientId && cl ? { clientId: cl.id } : null); }));
  rafraichir();
}

// ── 6. DOSSIERS DE RÉPARATION ─────────────────────────────────────────
// Étapes vues par le client dans son espace : mêmes clés que ETAPES dans
// netlify/function/_lib/suivi.js.
var REP_ETAPES = [
  ['enregistree', 'Demande enregistrée'], ['recue', 'Pièce reçue'], ['diagnostic', 'Diagnostic en cours'],
  ['attente_accord', 'Devis en attente d\'accord'], ['reparation', 'Réparation en cours'],
  ['non_reparee', 'Retour sans réparation'], ['prete', 'Réparée, attente règlement'], ['expediee', 'Expédiée'], ['annulee', 'Dossier clos']
];
// Étapes d'une commande : mêmes clés que ETAPES dans netlify/function/_lib/boutique.js
var REP_ETAPES_BTQ = {
  vierge: [['attente_paiement', 'Paiement non finalisé'], ['payee', 'Payée, à vérifier'], ['preparation', 'En préparation'], ['expediee', 'Expédiée'], ['annulee', 'Annulée']],
  clonage: [['attente_paiement', 'Paiement non finalisé'], ['payee', 'Payée, attente de l\'original'], ['recue', 'Original reçu'], ['clonage', 'Clonage en cours'], ['prete', 'Clone prêt, clonage à régler'], ['expediee', 'Expédiée'], ['annulee', 'Annulée']]
};
var REP_SANS_MAIL = ['enregistree', 'attente_paiement', 'payee', 'annulee'];

function btqInfo(d) { return (d.reparation && d.reparation.boutique) || {}; }
function repEtapesDe(d) { return !estBoutique(d) ? REP_ETAPES : REP_ETAPES_BTQ[btqInfo(d).option === 'clonage' ? 'clonage' : 'vierge']; }
function repEtape(d) { return (d.reparation && d.reparation.etape) || (estBoutique(d) ? 'attente_paiement' : 'enregistree'); }
function repLibelle(k, d) { var e = (d ? repEtapesDe(d) : REP_ETAPES).find(function(x) { return x[0] === k; }); return e ? e[1] : k; }
function repFini(d) { var e = repEtape(d); return e === 'expediee' || e === 'annulee'; }
function repDateEtape(d, k) { var e = (d.etapes || []).find(function(x) { return x.etape === k && x.at; }); return e ? new Date(e.at) : null; }

// Règlement du dossier (règle : pas d'étiquette de retour avant le paiement ;
// le serveur revérifie, voir blocageRetour() dans _lib/suivi.js)
function facturesDuDossier(ref) { return lecture('facturesDeDossier')[ref] || []; }
function repSolde(ref) {
  var f = facturesDuDossier(ref).filter(function(x) { return x.demandeRef === ref; });
  return { factures: f, nb: f.length, reste: Math.round(f.reduce(function(s, x) { return s + docResteDu(x); }, 0) * 100) / 100 };
}
function repSoldeBloque(d, ref) {
  var s = repSolde(ref), e = repEtape(d);
  return s.reste > 0 || (!estBoutique(d) && !s.nb && e !== 'non_reparee' && e !== 'annulee');
}

// ── Changer d'étape ──
// Un clic suffit. L'e-mail au client part quelques secondes après : le temps
// d'annuler un mauvais clic.
var AVIS_CLIENT_MS = 7000, _avisClient = null;
function envoyerAvisClient() {
  var a = _avisClient;
  if (!a) return;
  _avisClient = null;
  clearTimeout(a.t);
  a.fn();
}
document.addEventListener('visibilitychange', function() { if (document.hidden) envoyerAvisClient(); });

// `choisi` : étape prise dans la liste (souvent une correction), on demande
// d'abord s'il faut prévenir le client.
async function majEtapeReparation(ref, etape, choisi) {
  var d = trouverDemande(ref);
  if (!d || !d.reparation || repEtape(d) === etape) return;
  var r = d.reparation, btq = estBoutique(d), enMain = btq ? btqInfo(d).livraison === 'retrait' : r.envoi === 'atelier';
  var mail = REP_SANS_MAIL.indexOf(etape) < 0 && !!d.email, champs = [];
  if (etape === 'expediee' && !enMain && !r.suiviColis) champs.push({ cle: 'suivi', libelle: 'Numéro de suivi du colis', facultatif: true });
  if (choisi && mail) champs.push({ cle: 'mail', type: 'case', libelle: 'Prévenir le client par e-mail', valeur: true });
  var v = {};
  if (champs.length) {
    v = await saisirChamps(repLibelle(etape, d), { champs: champs, texte: (d.dossier || '') + ' · ' + (r.societe || d.nom), ok: 'Enregistrer' });
    if (!v) return;
  } else if (etape === 'annulee' && !await confirmer('Clore le dossier ' + d.dossier + ' ?', { texte: 'Il quitte la liste des dossiers en cours. Le client n\'est pas prévenu.', ok: 'Clore' })) return;
  if (champs.length && choisi) mail = !!v.mail;
  var avant = repEtape(d), nouveau = d.statut === 'nouveau', trace = { etape: etape, at: new Date().toISOString() }, FV = firebase.firestore.FieldValue;
  var maj = { 'reparation.etape': etape, etapes: FV.arrayUnion(trace) };
  if (nouveau) maj.status = 'traite';
  if (v.suivi) maj['reparation.suiviColis'] = v.suivi.slice(0, 60);
  var c = r.complement, reponse = reponseComplement(d, etape);
  if (reponse) Object.assign(maj, { 'reparation.complement.statut': reponse.statut, 'reparation.complement.reponduLe': reponse.par ? trace.at : null, 'reparation.complement.par': reponse.par });
  envoyerAvisClient(); // celui du clic précédent
  var ecrit = majDemande(ref, maj);
  var devisAvant = reponse ? changerStatutDevis(c.devisId, reponse.devis) : '';
  if (mail) _avisClient = { t: setTimeout(envoyerAvisClient, AVIS_CLIENT_MS), fn: function() { ecrit.then(function() { return btq ? btqNotifier(ref, false) : notifierClientEtape(ref, etape); }).catch(function() {}); } };
  toast((d.dossier || 'Dossier') + ' : ' + repLibelle(etape, d).toLowerCase(), 'ok', {
    detail: mail ? 'Le client est prévenu par e-mail dans quelques secondes.' : '', duree: AVIS_CLIENT_MS,
    action: { texte: 'Annuler', fn: function() {
      if (_avisClient) { clearTimeout(_avisClient.t); _avisClient = null; }
      var retour = { 'reparation.etape': avant, etapes: FV.arrayRemove(trace) };
      if (nouveau) retour.status = 'nouveau';
      if (reponse) retour['reparation.complement'] = c;
      majDemande(ref, retour).catch(function() {});
      if (devisAvant) changerStatutDevis(c.devisId, devisAvant);
    } }
  });
}

// Ce que l'étape choisie dit du devis complémentaire soumis : la réponse donnée par
// téléphone, notée comme celle du client en ligne, ou son annulation si le dossier
// revient en attente d'accord. Même règle côté serveur : reponseAtelier() dans _lib/suivi.js.
function reponseComplement(d, etape) {
  var c = !estBoutique(d) && d.reparation.complement;
  if (!c) return null;
  if (etape === 'attente_accord') return c.par === 'atelier' ? { statut: 'propose', devis: 'envoyé', par: null } : null;
  if (c.statut !== 'propose' || repEtape(d) !== 'attente_accord') return null;
  if (etape === 'reparation' || etape === 'prete') return { statut: 'accepte', devis: 'accepté', par: 'atelier' };
  return etape === 'non_reparee' ? { statut: 'refuse', devis: 'annulé', par: 'atelier' } : null;
}

// Change le statut d'un devis sans rien afficher ; rend l'ancien ('' si rien n'a changé)
function changerStatutDevis(id, statut) {
  var docs = loadDocs(), x = docs.find(function(y) { return String(y.id) === String(id); }), avant = x ? x.statut : statut;
  if (avant === statut) return '';
  x.statut = statut;
  saveDocs(docs);
  return avant;
}

function choisirEtape(ref, ancre) {
  var d = trouverDemande(ref), e = repEtape(d);
  ouvrirMenu(ancre, repEtapesDe(d).map(function(x) {
    return { texte: x[1], icone: x[0] === e ? 'coche' : 'minus', inactif: x[0] === e, fn: function() { majEtapeReparation(ref, x[0], true); } };
  }), 'Étape du dossier');
}

// E-mail de suivi (fonction `livraison`, action `notifier`). Sans effet s'il est
// déjà parti pour ce passage à l'étape.
async function notifierClientEtape(ref, etape) {
  try {
    var j = await livraisonApi({ action: 'notifier', ref: ref, etape: etape });
    if (!j.envoye && j.raison && j.raison !== 'déjà envoyé' && j.raison !== 'pas d\'e-mail pour cette étape') toast('Le client n\'a pas été prévenu', 'attention', { detail: j.raison });
  } catch (e) { toast('Le client n\'a pas été prévenu', 'erreur', { detail: messageErreur(e) }); }
}
// Le même, renvoyé à la demande
async function renvoyerMailEtape(ref) {
  var d = trouverDemande(ref);
  if (!d || !await confirmer('Renvoyer l\'e-mail « ' + repLibelle(repEtape(d), d) + ' » ?', { texte: 'À ' + d.email, ok: 'Envoyer' })) return;
  try {
    var j = await livraisonApi({ action: 'notifier', ref: ref, force: true });
    toast(j.envoye ? 'E-mail envoyé au client' : 'E-mail non envoyé', j.envoye ? 'ok' : 'attention', { detail: j.envoye ? '' : j.raison });
  } catch (e) { toast('E-mail non envoyé', 'erreur', { detail: messageErreur(e) }); }
}

// ── Facturer un dossier ──
// Le forfait d'abord (son devis se prépare depuis la demande s'il n'existe pas),
// puis le devis complémentaire accepté.
function facturerDossier(ref) {
  var d = trouverDemande(ref);
  if (!d) return;
  var idx = lecture('facturesDeDevis'), devis = devisDeDemande(d, ref), comp = devisComplementAccepte(d);
  if (devis && devis.statut !== 'annulé' && !idx[devis.num]) devisToFacture(devis.id);
  else if (comp && !idx[comp.num] && (devis || facturesDuDossier(ref).length)) devisToFacture(comp.id);
  else demandeVersDevis(ref);
}

// Devis complémentaire accepté par le client, en ligne ou par téléphone. Avant le
// 24/12/2026, « Accord reçu » ne notait pas la réponse : un dossier parti en réparation
// avec un devis resté « soumis » compte comme accepté.
function devisComplementAccepte(d) {
  var c = d.reparation && d.reparation.complement;
  if (!c || !(c.statut === 'accepte' || (c.statut === 'propose' && ['reparation', 'prete', 'expediee'].indexOf(repEtape(d)) >= 0 && !repDateEtape(d, 'non_reparee')))) return null;
  return lecture('docs').find(function(x) { return String(x.id) === String(c.devisId) && x.statut !== 'annulé'; }) || null;
}
// Il s'ajoute au forfait : manque-t-il aux factures du dossier ? (non s'il a été
// ajouté à la main sur la première facture)
function complementManquant(d, factures) {
  var comp = devisComplementAccepte(d);
  return !!comp && !lecture('facturesDeDevis')[comp.num] && factures.reduce(function(s, x) { return s + (x.ht || 0); }, 0) + 0.01 < repHtDossier(d);
}

// ── Devis complémentaire : panne au-delà du forfait ──
// Un devis à part (complementDe). « Soumettre » met le dossier en attente
// d'accord : le client l'accepte ou le refuse dans son espace.
function devisComplementaire(ref) {
  var d = trouverDemande(ref);
  if (!d || !d.reparation) return;
  var c = d.reparation.complement, existant = loadDocs().find(function(x) { return c && c.devisId ? String(x.id) === String(c.devisId) : x.type === 'devis' && x.complementDe === ref && x.statut !== 'annulé'; });
  if (existant) { loadDoc(existant.id); return; }
  showTab('form');
  remplirFormDemande(ref);
  _demandeActuelle = null;
  _complementActuel = ref;
  lines = [{ id: Date.now() + Math.random(), label: 'RÉPARATION COMPLÉMENTAIRE — ' + (d.reparation.boitierNom || 'boîtier électronique'), qte: 1, pu: 0, desc: 'Dossier ' + (d.dossier || '') + ' · panne au-delà du forfait, constatée au diagnostic', ref: '', remise: 0, remiseType: 'pct' }];
  $('f-nint').value = 'Devis complémentaire du dossier ' + (d.dossier || '') + '. À soumettre au client depuis le dossier.';
  renderLines();
  calcTotaux();
  formPret(true);
}

function lierComplement(ref, doc) {
  var d = trouverDemande(ref);
  if (!d || !d.reparation || doc.type !== 'devis') return;
  var avant = d.reparation.complement || {}, meme = avant.devisId === doc.id;
  majDemande(ref, { 'reparation.complement': { devisId: doc.id, devisNum: doc.num || '', ttc: Math.round((doc.ttc || 0) * 100) / 100, statut: (meme && avant.statut) || 'brouillon', proposeLe: (meme && avant.proposeLe) || null, reponduLe: (meme && avant.reponduLe) || null, par: (meme && avant.par) || null } }).catch(function() {});
}

async function soumettreComplement(ref) {
  var d = trouverDemande(ref), c = d && d.reparation && d.reparation.complement;
  if (!c) return;
  var doc = loadDocs().find(function(x) { return String(x.id) === String(c.devisId); });
  if (!doc) { toast('Le devis complémentaire est introuvable', 'attention', { detail: 'Refaites-le depuis le dossier.' }); return; }
  if (!(doc.ttc > 0) || (doc.lines || []).some(function(l) { return l.label && !(l.pu > 0) && !l.offert; })) { toast('Le devis ' + doc.num + ' a des lignes sans prix', 'attention', { action: { texte: 'Compléter', fn: function() { loadDoc(doc.id); } } }); return; }
  if (!d.email) { toast('Pas d\'e-mail sur ce dossier', 'attention', { detail: 'Le client ne pourrait pas répondre au devis.' }); return; }
  if (!await confirmer('Soumettre le devis ' + doc.num + ' au client ?', { texte: fmt(doc.ttc) + ' TTC, à ' + d.email + '\nIl pourra l\'accepter ou le refuser dans son espace. En cas de refus, le boîtier repart sans réparation.', ok: 'Soumettre' })) return;
  var le = new Date().toISOString();
  try {
    await majDemande(ref, {
      'reparation.complement': { devisId: doc.id, devisNum: doc.num || '', ttc: Math.round(doc.ttc * 100) / 100, statut: 'propose', proposeLe: le, reponduLe: null },
      'reparation.etape': 'attente_accord', etapes: firebase.firestore.FieldValue.arrayUnion({ etape: 'attente_accord', at: le })
    });
  } catch (e) { return; }
  var docs = loadDocs(), x = docs.find(function(y) { return y.id === doc.id; });
  if (x && x.statut === 'créé') { x.statut = 'envoyé'; saveDocs(docs); }
  toast('Devis ' + doc.num + ' soumis au client', 'ok');
  notifierClientEtape(ref, 'attente_accord');
}

// ── Écran « Dossiers » ──
var _dossiers = { vue: 'dossiers', filtre: 'cours', q: '' };
var DOS_COLONNES = [
  ['À recevoir', ['enregistree']], ['Diagnostic', ['recue', 'diagnostic']], ['Attente client', ['attente_accord']], ['En réparation', ['reparation']], ['À rendre', ['prete', 'non_reparee']]
];

// Colonnes sur ordinateur, liste sur téléphone ; le choix est retenu par appareil
function formeDossiers() {
  var f = null;
  try { f = localStorage.getItem('ar_forme_dossiers'); } catch (e) {}
  return f || (estMobile() ? 'liste' : 'colonnes');
}
function changerForme(f) {
  try { localStorage.setItem('ar_forme_dossiers', f); } catch (e) {}
  ECRANS[ongletCourant()].ouvrir();
}
function boutonsForme() {
  var f = formeDossiers();
  return '<div class="seg seg-forme" role="group" aria-label="Affichage">' + [['colonnes', 'columns', 'Colonnes'], ['liste', 'list', 'Liste']].map(function(x) {
    return '<button type="button" class="seg-b' + (x[0] === f ? ' on' : '') + '" aria-pressed="' + (x[0] === f) + '" title="' + x[2] + '" aria-label="' + x[2] + '" onclick="changerForme(\'' + x[0] + '\')">' + icone(x[1]) + '</button>';
  }).join('') + '</div>';
}

function dossiersReparation() { return _demandes.filter(function(d) { return d.source === 'reparation'; }); }

function ouvrirDossiers() {
  var v = _dossiers.vue;
  $('rep-outils').innerHTML = v === 'dossiers' ? '<div class="barre-outils">' + champRecherche('dos-q', _dossiers.q, 'Client, n° de dossier, boîtier, référence, VIN…', 'chercherDossiers') + boutonsForme() + '</div><div id="dos-filtres"></div>'
    : v === 'comptes' ? '<div class="barre-outils">' + champRecherche('cc-q', _comptesQ, 'Nom, société, e-mail, SIRET…', 'chercherComptes') + '<button type="button" class="btn-s barre-fin" onclick="ccNouveau(\'compte\')">' + icone('plus') + '<span>Créer un compte</span></button></div>' : '';
  if (v === 'comptes' && !_comptesCharge) chargerComptes();
  paintReparations();
}
function chercherDossiers(q) { _dossiers.q = q; paintReparations(); }
function filtrerDossiers(f) { _dossiers.filtre = f; paintReparations(); }

function paintReparations() {
  var el = $('rep-body'), v = _dossiers.vue;
  if (v === 'comptes') { paintComptes(el); return; }
  if (_demandesEtat !== 'ok' && !_demandes.length) { el.innerHTML = _demandesEtat === 'erreur' ? vide('alert', 'Dossiers indisponibles', 'Vérifiez la connexion : l\'écran se mettra à jour tout seul.') : '<p class="vide">Chargement…</p>'; return; }
  if (v === 'stats') { paintRepStats(el); return; }
  if (v === 'mensuel') { paintRepMensuel(el); return; }
  if (v === 'avis') { el.innerHTML = listeAvis(); return; }
  var tous = dossiersReparation(), cours = tous.filter(function(d) { return !repFini(d); }), q = _dossiers.q.trim();
  $('dos-filtres').innerHTML = filtres([['cours', 'En cours', cours.length], ['termines', 'Terminés', tous.length - cours.length], ['tous', 'Tous', tous.length]], q ? '' : _dossiers.filtre, 'filtrerDossiers');
  var ok = chercheur(q), l = q ? tous.filter(function(d) { return ok(texteDossier(d)); }) : _dossiers.filtre === 'cours' ? cours : _dossiers.filtre === 'termines' ? tous.filter(repFini) : tous;
  el.innerHTML = !l.length ? (q ? vide('search', 'Aucun dossier trouvé') : _dossiers.filtre === 'cours' ? vide('check', 'Aucun dossier en cours', '', '<button class="btn-s" onclick="ccNouveau(\'demande\')">Nouveau dossier</button>') : vide('cpu', 'Aucun dossier'))
    : !q && _dossiers.filtre === 'cours' ? (formeDossiers() === 'colonnes' ? colonnes(DOS_COLONNES, l) : listeUrgence(l)) : listeDossiers(l);
}

// Colonnes : [[titre, étapes]] ; une colonne vide reste affichée, le regard garde ses repères
function colonnes(def, l, dans) {
  return '<div class="cols">' + def.map(function(c) {
    var x = l.filter(function(d) { return dans ? dans(d, c[1]) : c[1].indexOf(repEtape(d)) >= 0; }).map(function(d) { return { d: d, s: suiteDossier(d), age: ageEtape(d) }; }).sort(parUrgence);
    return '<section class="col"><h2 class="col-h">' + c[0] + ' <small>' + x.length + '</small></h2>' + (x.length ? x.map(carteDossier).join('') : '<p class="vide">Rien ici</p>') + '</section>';
  }).join('') + '</div>';
}
function parUrgence(a, b) {
  var rang = function(x) { return x.s.qui === 'moi' ? (x.s.urgent ? 0 : 1) : 2; };
  return rang(a) - rang(b) || b.age - a.age;
}

var SUITE_IC = { moi: 'droite', client: 'clock', colis: 'truck', fini: 'check', abandon: 'x' };
function texteSuite(s) { return '<div class="dos-p is-' + (s.urgent ? 'urgent' : s.qui) + '">' + icone(s.urgent ? 'alert' : SUITE_IC[s.qui]) + '<span>' + escHtml(s.texte) + '</span></div>'; }
function boutonSuite(s) { return s.action ? '<button type="button" class="' + (s.urgent ? 'btn-p' : 'btn-s') + ' btn-sm" onclick="event.stopPropagation();' + s.action.clic + '">' + s.action.texte + '</button>' : ''; }
function ageTexte(n) { return n < 1 ? 'aujourd\'hui' : n === 1 ? 'hier' : n + ' j'; }

function carteDossier(x) {
  var d = x.d, r = d.reparation, ref = escHtml(refDemande(d));
  return '<div class="dos" tabindex="0" onclick="ouvrirDossier(\'' + ref + '\')">'
    + '<div class="dos-h"><span>' + escHtml(d.dossier || '') + '</span><span title="Depuis le dernier changement d\'étape">' + ageTexte(x.age) + '</span></div>'
    + '<div class="dos-t">' + escHtml(r.boitierNom || 'Boîtier') + '</div><div class="dos-s">' + escHtml([r.societe || d.nom, [d.marque, d.modele].filter(Boolean).join(' ')].filter(Boolean).join(' · ')) + '</div>'
    + tagsDossier(d) + texteSuite(x.s) + boutonSuite(x.s) + '</div>';
}

function tagsDossier(d) {
  var r = d.reparation, b = estBoutique(d) ? btqInfo(d) : null, t = [];
  if (d.statut === 'nouveau') t.push('<span class="tag tag-info">Nouveau</span>');
  if (r.profil === 'pro') t.push('<span class="tag tag-v">Pro</span>');
  if (r.retractation) t.push('<span class="tag tag-ko">Rétractation</span>');
  if (b) t.push('<span class="tag">' + ({ clonage: 'Clonage', etat: 'Dans l\'état', vierge: 'Vierge' }[b.option] || 'Commande') + '</span>', b.livraison === 'retrait' ? '<span class="tag">Retrait</span>' : '', b.paiementMode === '30j' ? '<span class="tag">30 jours</span>' : '');
  else t.push('<span class="tag">' + (r.envoi === 'atelier' ? 'Dépôt atelier' : 'Par colis') + '</span>', r.acompte && r.acompte.statut === 'paye' ? '<span class="tag tag-ok">Acompte payé</span>' : '', r.factureMensuelle ? '<span class="tag">Facture mensuelle</span>' : '');
  return '<div class="dos-g">' + t.join('') + '</div>';
}

// Liste par urgence : ce qui dépend de vous, puis ce qui attend quelqu'un d'autre
function listeUrgence(l) {
  var x = l.map(function(d) { return { d: d, s: suiteDossier(d), age: ageEtape(d) }; }).sort(parUrgence);
  return [['moi', 'À vous d\'agir'], ['client', 'En attente du client'], ['colis', 'Colis en route']].map(function(g) {
    var y = x.filter(function(z) { return z.s.qui === g[0]; });
    return y.length ? '<h2 class="titre-2">' + g[1] + ' <small>' + y.length + '</small></h2><div class="ligs">' + y.map(ligneDossier).join('') + '</div>' : '';
  }).join('');
}
function listeDossiers(l) { return '<div class="ligs">' + l.slice(0, 200).map(function(d) { return ligneDossier({ d: d, s: suiteDossier(d), age: ageEtape(d) }); }).join('') + '</div>'; }

function ligneDossier(x) {
  var d = x.d, r = d.reparation, ref = escHtml(refDemande(d));
  return '<div class="lig lig-dos" tabindex="0" onclick="ouvrirDossier(\'' + ref + '\')">'
    + '<div class="lig-num"><span class="doc-num">' + escHtml(d.dossier || '') + '</span><span class="lig-s">' + escHtml(d.quand ? d.quand.toLocaleDateString('fr-FR') : '') + '</span></div>'
    + '<div class="lig-qui"><div class="lig-t">' + escHtml(r.boitierNom || 'Boîtier') + '</div><div class="lig-s">' + escHtml([r.societe || d.nom, [d.marque, d.modele].filter(Boolean).join(' ')].filter(Boolean).join(' · ')) + '</div></div>'
    + '<div class="lig-etat">' + texteSuite(x.s) + (x.s.qui === 'fini' ? '' : '<div class="lig-s">' + escHtml(repLibelle(repEtape(d), d)) + (x.age ? ' · ' + pluriel(x.age, 'jour') : '') + '</div>') + '</div>'
    + '<div class="lig-m">' + prixDossier(d) + '</div>'
    + '<div class="lig-a">' + boutonSuite(x.s) + '</div></div>';
}

function prixDossier(d) {
  var r = d.reparation, b = estBoutique(d) ? btqInfo(d) : null;
  if (b && b.prix) return fmt(b.prix.maintenant) + (b.prix.plusTard ? '<small>+ ' + fmtRond(b.prix.plusTard) + ' clonage</small>' : '<small>TTC</small>');
  if (!r.tarif) return '<small>à tarifer</small>';
  return (r.profil === 'pro' ? fmt(r.tarif.ht) + '<small>HT' : fmt(r.tarif.ttc) + '<small>TTC') + (r.tarif.aPartirDe ? ', à partir de' : '') + '</small>';
}

// ── Fiche d'un dossier ou d'une commande (panneau de droite) ──
function peindreDossier(d, ref) {
  var r = d.reparation, b = estBoutique(d) ? btqInfo(d) : null, e = repEtape(d), s = suiteDossier(d), rx = escHtml(ref), ct = r.contact || {}, cl = clientDeDemande(d);
  var jour = function(iso) { return iso ? new Date(iso).toLocaleDateString('fr-FR') : ''; };
  var adresse = function(a) { return a && a.adresse ? [a.nom && a !== ct ? a.nom : '', a.adresse, [a.cp, a.ville].filter(Boolean).join(' '), a.pays && a.pays !== 'France' ? a.pays : ''].filter(Boolean).join(', ') : ''; };
  var section = function(titre, corps) { return corps ? '<section class="pan-s"><h3 class="pan-h">' + titre + '</h3>' + corps + '</section>' : ''; };

  // Avancement : les étapes passées avec leur date, la suivante en évidence
  var refus = e === 'non_reparee' || (r.complement && r.complement.statut === 'refuse');
  var etapes = e === 'annulee' ? [] : repEtapesDe(d).filter(function(x) {
    if (x[0] === 'annulee' || (x[0] === 'attente_paiement' && e !== x[0])) return false;
    if (x[0] === 'attente_accord') return e === x[0] || (r.complement && r.complement.statut !== 'brouillon');
    return refus ? x[0] !== 'reparation' && x[0] !== 'prete' : x[0] !== 'non_reparee';
  });
  var pos = etapes.findIndex(function(x) { return x[0] === e; });
  var avance = etapes.length ? '<ol class="etapes">' + etapes.map(function(x, i) {
    var le = repDateEtape(d, x[0]);
    return '<li class="' + (i < pos ? 'ok' : i === pos ? 'cur' : '') + '"' + (i === pos ? ' aria-current="step"' : '') + '><span>' + escHtml(x[1]) + '</span>' + (le && i <= pos ? '<time>' + le.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + '</time>' : '') + '</li>';
  }).join('') + '</ol>' : '';

  // Argent : devis, acompte, factures
  var docs = lecture('docs').filter(function(x) { return x.demandeRef === ref || x.complementDe === ref || (d.devisId && x.id === d.devisId) || (x.demandeRefs || []).indexOf(ref) >= 0; });
  var ac = r.acompte, argent = docs.map(resDoc).join('');
  var infosArgent = infosDl([
    ['Prix annoncé', prixDossier(d).replace(/<small>/, ' ').replace(/<\/small>/, ''), true],
    b && b.paiement && ['Payé en ligne', fmt(b.paiement.montant) + ' TTC le ' + jour(b.payeLe)],
    b && b.paiementMode === '30j' && ['Règlement', btqReglement30j(b)],
    b && b.prix && b.prix.pro && ['Tarif pro', 'remise de ' + b.prix.remise + ' % sur le HT, prix public ' + fmt(b.prix.public) + ' TTC'],
    b && !b.factureId && (b.paiement || b.paiementMode === '30j') && ['Facture', '<span class="st st-ko">Non créée</span> Faites-la à la main.', true],
    ac && ['Acompte', ac.statut === 'paye' ? fmt(ac.montant) + ' payé en ligne le ' + jour(ac.payeLe)
      : ac.statut === 'abandonne' ? fmt(ac.montant) + ' jamais payé, dossier clos le ' + jour(ac.abandonLe)
      : fmt(ac.montant) + ' demandé le ' + jour(ac.demandeLe) + (ac.relanceLe ? ', rappel ' + (ac.relanceEnvoyee === false ? 'non envoyé' : 'envoyé') + ' le ' + jour(ac.relanceLe) : ', rappel automatique après 48 h')],
    r.sansAcompte && ['Conditions', 'Garage de confiance, sans acompte'],
    r.factureMensuelle && ['Facturation', r.factureGroupee ? 'Facture groupée ' + r.factureGroupee.num + ' (' + moisLibelle(r.factureGroupee.mois).toLowerCase() + ')' : 'Groupée en fin de mois'],
    r.complement && ['Devis complém.', repComplementTexte(r.complement, e === 'attente_accord')]
  ]);

  var colis = function(titre, c, suivi, sens) {
    return c || suivi ? '<div class="colis">' + icone('truck') + '<div class="res-c"><div class="res-t">' + titre + '</div><div class="res-s">' + escHtml([c && c.transporteur, suivi].filter(Boolean).join(' · ')) + '</div>' + (c && c.statut ? '<div class="res-s">' + escHtml(c.statut) + (c.statutLe ? ', ' + ilYA(c.statutLe) : '') + '</div>' : '') + '</div>'
      + (c && c.suiviUrl ? '<a class="ibtn ibtn-b" href="' + escHtml(c.suiviUrl) + '" target="_blank" rel="noopener" aria-label="Suivre le colis" title="Suivre le colis">' + icone('external') + '</a>' : '')
      + (c && c.parcelId ? '<button type="button" class="ibtn ibtn-b" aria-label="Étiquette" title="Étiquette" onclick="' + (sens === 'sav' ? 'btqPdfRetour(\'' + rx + '\')' : 'etiquetteSendcloudPdf(\'' + rx + '\',\'' + sens + '\')') + '">' + icone('printer') + '</button>' : '') + '</div>' : '';
  };
  var ra = r.retourAuto;
  var envois = colis('Du client vers l\'atelier', r.colisAller, r.suiviAller, 'aller') + colis('De l\'atelier vers le client', r.colis, r.suiviColis, 'retour')
    + infosDl([
      ac && ac.etiquette && !r.colisAller && ac.statut !== 'abandonne' && ['Envoi du client', (ac.statut !== 'paye' && (ac.options || []).length > 1 ? 'au choix : ' + ac.options.map(function(o) { return o.nom || o.code; }).join(', ') : ac.etiquette.nom || ac.etiquette.code) + (ac.statut === 'paye' ? '' : ', étiquette créée au paiement de l\'acompte')],
      ac && ac.etiquetteErreur && !r.colisAller && ['Étiquette client', '<span class="st st-ko">Non créée</span> ' + escHtml(ac.etiquetteErreur), true],
      ra && ra.statut === 'attente' && ['Retour', 'Étiquette programmée (' + [ra.nom || ra.code, ra.transporteur].filter(Boolean).join(', ') + '), créée au paiement du solde'],
      ra && ra.statut === 'erreur' && ['Retour', '<span class="st st-ko">Étiquette non créée</span> ' + escHtml(ra.erreur || ''), true],
      r.recueAuto && ['Réception', 'Notée toute seule à la livraison du colis, le ' + jour(r.recueAuto)]
    ]);

  // Ce que le client a reçu
  var mails = [];
  if (r.dernierMail) mails.push([r.dernierMail.at, repLibelle(r.dernierMail.etape, d)]);
  Object.keys(r.mails || {}).forEach(function(k) { mails.push([r.mails[k], BTQ_MAILS[k] || repLibelle(k, d)]); });
  (r.relances || []).forEach(function(x) { mails.push([x.at, 'Relance']); });

  var html = avance
    + (s.qui === 'fini' ? '' : '<div class="suite is-' + (s.urgent ? 'urgent' : s.qui) + '">' + icone(s.urgent ? 'alert' : SUITE_IC[s.qui]) + '<span>' + escHtml(s.texte) + '</span></div>')
    + (d.clientNotified === false ? '<p class="etat ko">L\'e-mail de prise en charge n\'est pas parti : transmettez la fiche et l\'adresse d\'envoi au client.</p>' : '')
    + (b ? btqBlocSav(d, ref) : '')
    + (r.retractation && !(r.sav && r.sav.motif === 'retractation') ? section('Rétractation', infosDl([['Déclarée', dateHeure(r.retractation.at)], ['À rembourser avant', limiteRemboursement(r.retractation.at)],
        ['À savoir', r.debutImmediat ? 'Le client avait demandé de commencer tout de suite : la part de travail déjà réalisée peut être retenue.' + (e === 'prete' || e === 'expediee' ? ' Travail terminé : il ne peut plus se rétracter.' : '') : r.debutImmediat === false ? 'Le client n\'avait pas demandé de commencer tout de suite : rien ne peut être retenu.' : r.profil === 'pro' ? 'Client professionnel : pas de droit de rétractation, sauf exception.' : 'Aucune demande de commencer tout de suite n\'est enregistrée.']])) : '')
    + boutonsContact(d.tel, d.email, 'Dossier ' + (d.dossier || ''))
    + section(b ? 'Commande' : 'Boîtier et panne', infosDl([
      [b ? 'Référence client' : 'Référence', r.ref], ['Véhicule', nomVehDemande(d)], ['Moteur', d.moteur], ['Plaque', String(d.immat || '').toUpperCase()], ['VIN', r.vin], ['Panne', r.permanente], ['Codes défaut', r.codes], ['Symptômes', r.symptomes], ['Message', d.message]
    ]))
    + section('Client', infosDl([
      ['Nom', cl ? '<button type="button" class="lien" onclick="ouvrirClient(' + cl.id + ')">' + escHtml(r.societe || d.nom) + '</button>' : escHtml(r.societe || d.nom), true],
      r.societe && ['Contact', d.nom], ['SIRET', r.siret], ['E-mail', d.email], ['Adresse', adresse(ct)],
      [b ? 'Livrer à' : 'Renvoyer à', r.retour ? adresse(r.retour) : ''],
      finRetractation(d) && ['Rétractation', 'Ne pas commencer avant le ' + finRetractation(d).toLocaleDateString('fr-FR') + ' : le client n\'a pas demandé de commencer tout de suite.'],
      ['Formule', b ? (b.livraison === 'retrait' ? 'Retrait à l\'atelier' : 'Envoi suivi') : r.envoi === 'atelier' ? 'Dépôt à l\'atelier' : 'Envoi postal']
    ]))
    + section('Devis et règlement', argent + infosArgent)
    + section('Colis', envois)
    + (mails.length ? section('E-mails envoyés au client', frise(mails)) : '');
  ouvrirPanneau({
    cle: 'dossier-' + ref, titre: escHtml(r.boitierNom || 'Dossier'),
    sous: escHtml(d.dossier || '') + ' · ' + escHtml(d.quand ? 'reçu le ' + d.quand.toLocaleDateString('fr-FR') : '') + tagsDossier(d), html: html,
    pied: '<button type="button" class="btn-s" aria-haspopup="menu" onclick="choisirEtape(\'' + rx + '\',this)">Étape ' + icone('chevron') + '</button>'
      + '<button type="button" class="ibtn ibtn-b" aria-label="Autres actions" aria-haspopup="menu" onclick="menuDossier(\'' + rx + '\',this)">' + icone('more') + '</button>'
      + (s.action && s.action.clic.indexOf('ouvrirDossier') < 0 ? '<button type="button" class="' + (s.qui === 'moi' ? 'btn-p' : 'btn-s') + '" onclick="' + s.action.clic + '">' + s.action.texte + '</button>' : '')
  });
}

function repComplementTexte(c, attendu) {
  var n = c.devisNum || 'devis', le = function(iso) { return iso ? new Date(iso).toLocaleDateString('fr-FR') : ''; };
  var quand = (c.par === 'atelier' ? ' (réponse notée à l\'atelier) le ' : ' en ligne le ') + le(c.reponduLe);
  return n + ({ propose: ' (' + fmt(c.ttc) + ' TTC) soumis le ' + le(c.proposeLe) + (attendu ? ', réponse attendue' : ''), accepte: ' accepté' + quand, refuse: ' refusé' + quand + ', retour sans réparation' }[c.statut] || ' en préparation, pas encore soumis');
}

function menuDossier(ref, ancre) {
  var d = trouverDemande(ref);
  if (!d) return;
  var r = d.reparation, b = estBoutique(d) ? btqInfo(d) : null, e = repEtape(d), ac = r.acompte, postal = b ? b.livraison === 'envoi' : r.envoi === 'postal', cl = clientDeDemande(d);
  var diag = !b && ['recue', 'diagnostic', 'attente_accord'].indexOf(e) >= 0, devis = devisDeDemande(d, ref);
  ouvrirMenu(ancre, [
    (!b || b.option === 'clonage') && { texte: devis ? 'Ouvrir le devis' : b ? 'Devis du clonage' : 'Créer le devis', icone: 'file', fn: function() { demandeVersDevis(ref); } },
    (!b || b.option === 'clonage') && e !== 'enregistree' && { texte: 'Facturer', icone: 'receipt', fn: function() { facturerDossier(ref); } },
    diag && !(r.complement && r.complement.statut === 'propose') && { texte: r.complement ? 'Ouvrir le devis complémentaire' : 'Devis complémentaire', icone: 'note', aide: 'Panne au-delà du forfait', fn: function() { devisComplementaire(ref); } },
    diag && r.complement && r.complement.statut === 'brouillon' && { texte: 'Soumettre le devis complémentaire', icone: 'send', fn: function() { soumettreComplement(ref); } },
    !b && postal && (e === 'enregistree' || (ac && e === 'annulee')) && !(ac && ac.statut === 'paye') && { texte: ac ? 'Renvoyer le devis + acompte' : 'Devis + acompte', icone: 'euro', fn: function() { demanderAcompte(ref); } },
    '-',
    !b && postal && e === 'enregistree' && !(r.colisAller && r.colisAller.parcelId) && ((ac && ac.statut === 'paye') || r.sansAcompte) && { texte: 'Étiquette d\'envoi du client', icone: 'truck', fn: function() { etiquetteSendcloud(ref, 'aller'); } },
    postal && !repFini(d) && !(r.colis && r.colis.parcelId) && { texte: !b && repSoldeBloque(d, ref) ? 'Étiquette de retour au paiement' : b ? 'Étiquette d\'envoi' : 'Étiquette de retour', icone: 'truck', fn: function() { if (!b && repSoldeBloque(d, ref)) etiquetteSendcloud(ref, 'retour', true); else etiquetteSendcloud(ref); } },
    { texte: 'Écrire au client', icone: 'mail', inactif: !d.email, fn: function() { ecrireAuClient('Écrire à ' + (r.societe || d.nom), { email: d.email, sujet: 'Votre dossier ' + d.dossier, message: 'Bonjour' + (r.contact && r.contact.prenom ? ' ' + r.contact.prenom : '') + ',\n\n\n\n' + signature() }); } },
    { texte: 'Renvoyer l\'e-mail de l\'étape', icone: 'refresh', inactif: !d.email || REP_SANS_MAIL.indexOf(e) >= 0, fn: function() { if (b) btqNotifier(ref, true); else renvoyerMailEtape(ref); } },
    '-',
    r.compteId && { texte: 'Compte en ligne du client', icone: 'building', fn: function() { ouvrirCompte(r.compteId); } },
    cl && { texte: 'Fiche du client', icone: 'user', fn: function() { ouvrirClient(cl.id); } }
  ], d.dossier);
}

// ── Avis clients ──
// Règle de la charte : on publie les bons comme les mauvais. Un refus ne se
// justifie que par un motif de la charte (art. L111-7-2 du Code de la consommation).
var AVIS_MOTIFS = ['propos injurieux ou diffamatoires', 'données personnelles (nom complet, téléphone, plaque, adresse…)', 'contenu sans rapport avec la réparation', 'publicité ou lien vers un autre site'];
function avisClients() { return _demandes.filter(function(d) { return d.avis && d.avis.statut; }).sort(function(a, b) { return String(b.avis.at || '').localeCompare(String(a.avis.at || '')); }); }
function avisEnAttente() { return avisClients().filter(function(d) { return d.avis.statut === 'attente'; }).length; }
function etoiles(n) { return '<span class="etoiles" role="img" aria-label="' + n + ' sur 5">' + '★★★★★'.slice(0, n) + '<i>' + '★★★★★'.slice(n) + '</i></span>'; }

function listeAvis() {
  var l = avisClients(), pub = l.filter(function(d) { return d.avis.statut === 'publie'; });
  var moy = pub.length ? pub.reduce(function(s, d) { return s + d.avis.note; }, 0) / pub.length : 0;
  return '<p class="tab-intro">' + (pub.length ? '<b>' + moy.toFixed(1).replace('.', ',') + ' sur 5</b>, ' + pluriel(pub.length, 'avis publié', 'avis publiés') + '. ' : '') + 'L\'avis est demandé tout seul 15 jours après l\'expédition. La loi impose de publier les bons comme les mauvais : on ne refuse que pour un motif de la charte.</p>'
    + (l.length ? l.map(function(d) {
      var a = d.avis, id = escHtml(d.id);
      return '<div class="card avis"><div class="card-tete"><div>' + etoiles(a.note) + ' <b>' + escHtml(a.auteur || d.nom) + '</b><div class="lig-s">' + escHtml([a.boitierNom, a.vehicule, d.dossier, a.at && new Date(a.at).toLocaleDateString('fr-FR')].filter(Boolean).join(' · ')) + '</div></div>'
        + '<span class="st ' + ({ publie: 'st-ok', refuse: 'st-off' }[a.statut] || 'st-att') + '">' + ({ publie: 'En ligne', refuse: 'Refusé' }[a.statut] || 'À publier') + '</span></div>'
        + '<p>' + (a.texte ? escHtml(a.texte).replace(/\n/g, '<br>') : '<span class="vide">Note seule, sans commentaire.</span>') + '</p>'
        + (a.reponse ? '<blockquote class="note-int"><b>Votre réponse</b><br>' + escHtml(a.reponse).replace(/\n/g, '<br>') + '</blockquote>' : '') + (a.statut === 'refuse' && a.motif ? '<p class="etat">Motif du refus : ' + escHtml(a.motif) + '</p>' : '')
        + '<div class="ligne-b">' + (a.statut === 'publie' ? '<button type="button" class="btn-s btn-sm" onclick="modererAvis(\'' + id + '\',\'attente\')">Retirer du site</button>' : '<button type="button" class="btn-p btn-sm" onclick="modererAvis(\'' + id + '\',\'publie\')">Publier</button>')
        + '<button type="button" class="btn-s btn-sm" onclick="repondreAvis(\'' + id + '\')">' + (a.reponse ? 'Modifier la réponse' : 'Répondre') + '</button>' + (a.statut === 'refuse' ? '' : '<button type="button" class="btn-s btn-sm" onclick="refuserAvis(\'' + id + '\')">Refuser</button>') + '</div></div>';
    }).join('') : vide('star', 'Aucun avis pour l\'instant'));
}

function majAvis(id, champs) {
  var maj = { 'avis.modereLe': new Date().toISOString() };
  Object.keys(champs).forEach(function(k) { maj['avis.' + k] = champs[k]; });
  return majDemande('leads:' + id, maj);
}
function modererAvis(id, statut) {
  majAvis(id, statut === 'publie' ? { statut: 'publie', motif: '' } : { statut: statut }).then(function() {
    toast(statut === 'publie' ? 'Avis publié sur le site' : 'Avis retiré du site', 'ok', { detail: 'Le site se met à jour en 5 minutes.' });
  }).catch(function() {});
}

async function refuserAvis(id) {
  var d = trouverDemande('leads:' + id);
  if (!d) return;
  var v = await saisirChamps('Refuser cet avis', { danger: true, ok: 'Refuser l\'avis', texte: 'Une mauvaise note ou une critique n\'est pas un motif de refus.' + (d.email ? '\nLe motif est envoyé au client, comme la loi le demande.' : '\nPas d\'e-mail connu : prévenez le client du motif par un autre moyen.'),
    champs: [{ cle: 'motif', libelle: 'Motif', type: 'select', valeur: AVIS_MOTIFS[0], options: AVIS_MOTIFS.map(function(m) { return [m, m.charAt(0).toUpperCase() + m.slice(1)]; }).concat([['', 'Autre motif']]) }, { cle: 'autre', libelle: 'Autre motif', facultatif: true }],
    verifier: function(x) { return x.motif || x.autre ? '' : 'Indiquez le motif du refus.'; } });
  if (!v) return;
  var motif = (v.autre || v.motif).slice(0, 300);
  try { await majAvis(id, { statut: 'refuse', motif: motif }); } catch (e) { return; }
  if (!d.email) { toast('Avis refusé', 'ok', { detail: 'Pensez à prévenir le client du motif.' }); return; }
  try {
    await envoyerEmail(d.email, 'Votre avis sur le dossier ' + d.dossier, '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55"><p>Bonjour,</p>'
      + '<p>Merci d\'avoir pris le temps de donner votre avis sur la réparation de votre ' + escHtml(d.avis.boitierNom || 'boîtier') + ' (dossier ' + escHtml(d.dossier) + ').</p>'
      + '<p>Nous ne pouvons pas le publier tel quel, pour le motif suivant : <strong>' + escHtml(motif) + '</strong>.</p>'
      + '<p>Si vous le souhaitez, répondez à cet e-mail avec une version modifiée : nous la publierons. Et si un problème persiste avec votre boîtier, appelez-nous au ' + escHtml(loadTemplate().tel || '06 67 92 46 30') + ', la réparation est garantie.</p><p>Cordialement,<br><strong>AREPROG</strong></p></div>', NOTIF_EMAIL);
    toast('Avis refusé', 'ok', { detail: 'Le client a reçu le motif.' });
  } catch (e) { toast('Avis refusé, mais l\'e-mail au client n\'est pas parti', 'attention', { detail: messageErreur(e) }); }
}

async function repondreAvis(id) {
  var d = trouverDemande('leads:' + id);
  var r = d && await saisir('Répondre à ' + (d.avis.auteur || d.nom), { type: 'textarea', lignes: 5, libelle: 'Réponse publique, affichée sous l\'avis', valeur: d.avis.reponse || '', facultatif: true, ok: 'Enregistrer', selection: false });
  if (r === null || !d) return;
  majAvis(id, { reponse: r.slice(0, 1000) }).then(function() { toast(r ? 'Réponse enregistrée' : 'Réponse retirée', 'ok'); }).catch(function() {});
}

// ── Chiffres des réparations ──
var REP_ABANDON_JOURS = 14; // jamais envoyé au-delà : compte comme abandonné
var _repPeriode = '90';
function repJours(a, b) { return (b - a) / 86400000; }
function moyenne(t) { return t.length ? t.reduce(function(a, b) { return a + b; }, 0) / t.length : null; }
function moisCle(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); }
function moisLibelle(cle) {
  if (!cle) return '';
  var s = new Date(cle + '-01T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function fmtJours(j) {
  if (j == null) return '—';
  if (j < 1) return Math.max(1, Math.round(j * 24)) + ' h';
  return (j < 10 ? (Math.round(j * 10) / 10).toString().replace('.', ',') : Math.round(j)) + ' j';
}
function kpi(libelle, valeur, detail, cls, bulle) { return '<div class="kpi' + (cls ? ' ' + cls : '') + '"' + (bulle ? ' title="' + escHtml(bulle) + '"' : '') + '><div class="kpi-l">' + libelle + '</div><div class="kpi-v">' + valeur + '</div>' + (detail ? '<div class="kpi-s">' + detail + '</div>' : '') + '</div>'; }

// Part HT d'une facture revenant à un dossier (facture groupée : répartition enregistrée à sa création)
function partHtDossier(f, ref) {
  if (!f.demandeRefs || !f.demandeRefs.length) return f.ht || 0;
  return f.repartition && typeof f.repartition[ref] === 'number' ? f.repartition[ref] : (f.ht || 0) / f.demandeRefs.length;
}

function choisirRepPeriode(p) { _repPeriode = p; paintReparations(); }
function paintRepStats(el) {
  var now = new Date(), debut = _repPeriode === 'tout' ? null : new Date(now - _repPeriode * 86400000), dans = function(dt) { return !!dt && (!debut || dt >= debut); };
  var tous = dossiersReparation(), crees = tous.filter(function(d) { return dans(d.quand); }), par = {}, dAtelier = [], dTotal = [];
  var ligne = function(d) { var n = d.reparation.boitierNom || 'Autre'; return par[n] || (par[n] = { nom: n, dossiers: 0, rendus: 0, ca: 0, delais: [] }); };
  crees.forEach(function(d) { ligne(d).dossiers++; });
  tous.forEach(function(d) {
    var fin = repDateEtape(d, 'expediee'), recue = repDateEtape(d, 'recue');
    if (repEtape(d) !== 'expediee' || !dans(fin || d.quand)) return;
    ligne(d).rendus++;
    if (fin && recue && fin >= recue) { dAtelier.push(repJours(recue, fin)); ligne(d).delais.push(repJours(recue, fin)); }
    if (fin && d.quand && fin >= d.quand) dTotal.push(repJours(d.quand, fin));
  });
  // Abandon : clos sans avoir été réparé, ou jamais envoyé après REP_ABANDON_JOURS
  var eligibles = crees.filter(function(d) { return repEtape(d) !== 'enregistree' || repJours(d.quand, now) >= REP_ABANDON_JOURS; });
  var abandons = eligibles.filter(function(d) { var e = repEtape(d); return e === 'enregistree' || (e === 'annulee' && !repDateEtape(d, 'reparation')); });
  var taux = eligibles.length ? Math.round(abandons.length / eligibles.length * 100) : null;
  var ca = 0, caPro = 0, encaisse = 0, vues = {};
  tous.forEach(function(d) {
    facturesDuDossier(refDemande(d)).forEach(function(f) {
      if (!dans(f.date ? new Date(f.date + 'T12:00') : null)) return;
      var part = partHtDossier(f, refDemande(d));
      ca += part; ligne(d).ca += part;
      if (d.reparation.profil === 'pro') caPro += part;
      if (!vues[f.id]) { vues[f.id] = 1; encaisse += docRecu(f); }
    });
  });
  var l = Object.keys(par).map(function(k) { return par[k]; }).sort(function(a, b) { return b.ca - a.ca || b.dossiers - a.dossiers; });
  el.innerHTML = filtres([['30', '30 jours'], ['90', '3 mois'], ['365', '12 mois'], ['tout', 'Depuis le début']], _repPeriode, 'choisirRepPeriode') + '<div class="kpis">'
    + kpi('Demandes reçues', crees.length, pluriel(crees.filter(function(d) { return d.reparation.profil === 'pro'; }).length, 'pro') + ' · ' + tous.filter(function(d) { return !repFini(d); }).length + ' en cours')
    + kpi('Facturé HT', fmtRond(ca), 'pros ' + fmtRond(caPro) + ' · particuliers ' + fmtRond(ca - caPro))
    + kpi('Encaissé TTC', fmtRond(encaisse), 'sur ces factures')
    + kpi('Délai atelier', fmtJours(moyenne(dAtelier)), 'total ' + fmtJours(moyenne(dTotal)) + ' · ' + pluriel(dAtelier.length, 'dossier'), '', 'De la réception du boîtier à son retour ; total : depuis la demande en ligne')
    + kpi('Abandons', taux == null ? '—' : taux + ' %', abandons.length + ' sur ' + eligibles.length, taux >= 30 ? 'is-warn' : '', 'Dossiers clos sans réparation, ou jamais envoyés ' + REP_ABANDON_JOURS + ' jours après la demande') + '</div>'
    + '<h2 class="titre-2">Par boîtier</h2>' + (l.length ? '<div class="tbl"><table><thead><tr><th>Boîtier</th><th class="n">Demandes</th><th class="n">Rendus</th><th class="n">Délai atelier</th><th class="n">Facturé HT</th></tr></thead><tbody>'
      + l.map(function(x) { return '<tr><td>' + escHtml(x.nom) + '</td><td class="n">' + x.dossiers + '</td><td class="n">' + x.rendus + '</td><td class="n">' + fmtJours(moyenne(x.delais)) + '</td><td class="n"><b>' + fmt(x.ca) + '</b></td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="vide">Aucun dossier sur cette période.</p>');
}

// ── Facturation groupée des comptes pro ──
// Dossiers pro réparés jusqu'à la fin du mois choisi et pas encore facturés : une
// facture par compte, une ligne par dossier.
var _repMois = null;
function repDateReparee(d) { return repDateEtape(d, 'prete') || repDateEtape(d, 'expediee'); }
// À facturer pour un dossier : le forfait, plus le devis complémentaire accepté
function repHtDossier(d) {
  var devis = devisDeDemande(d, refDemande(d)), comp = devisComplementAccepte(d);
  return (devis ? devis.ht || 0 : d.devisDraft ? d.devisDraft.total || 0 : 0) + (comp ? comp.ht || 0 : 0);
}
function repAFacturer(mois) {
  var p = mois.split('-'), fin = new Date(+p[0], +p[1], 1), g = {};
  dossiersReparation().forEach(function(d) {
    var r = d.reparation, e = repEtape(d), dt = repDateReparee(d);
    if (r.profil !== 'pro' || !r.factureMensuelle && mois !== _repMois || r.factureGroupee || (e !== 'prete' && e !== 'expediee') || !dt || dt >= fin || facturesDuDossier(refDemande(d)).length) return;
    var cle = r.compteId || r.siret || d.email;
    g[cle] = g[cle] || { cle: cle, compteId: r.compteId || '', societe: r.societe || d.nom, siret: r.siret || '', tva: r.tva || '', mensuel: false, dossiers: [] };
    if (r.factureMensuelle) g[cle].mensuel = true;
    g[cle].dossiers.push(d);
  });
  return Object.keys(g).map(function(k) { return g[k]; }).sort(function(a, b) { return b.mensuel - a.mensuel || String(a.societe).localeCompare(String(b.societe)); });
}

function choisirRepMois(m) { _repMois = m; paintReparations(); }
function paintRepMensuel(el) {
  var now = new Date(), mois = [];
  if (!_repMois) _repMois = moisCle(now.getDate() <= 15 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now);
  for (var i = 0; i < 12; i++) mois.push(moisCle(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  var g = repAFacturer(_repMois);
  el.innerHTML = '<p class="tab-intro">Dossiers des comptes pro réparés et pas encore facturés. La facture groupée se règle dans le compte de chaque client.</p>'
    + '<div class="barre-outils"><label class="ligne-b">Réparés jusqu\'à fin <select onchange="choisirRepMois(this.value)">' + mois.map(function(m) { return '<option value="' + m + '"' + (m === _repMois ? ' selected' : '') + '>' + moisLibelle(m) + '</option>'; }).join('') + '</select></label></div>'
    + (g.length ? g.map(function(x) {
      var total = x.dossiers.reduce(function(s, d) { return s + repHtDossier(d); }, 0), sansPrix = x.dossiers.filter(function(d) { return !repHtDossier(d); }).length;
      return '<div class="card"><div class="card-tete"><div><h2 class="card-title">' + escHtml(x.societe || 'Compte pro') + (x.mensuel ? ' <span class="tag">Mensuel</span>' : '') + '</h2><div class="lig-s">' + escHtml([x.siret && 'SIRET ' + x.siret, pluriel(x.dossiers.length, 'dossier')].filter(Boolean).join(' · ')) + '</div></div><b class="num">' + fmt(total) + ' HT</b></div>'
        + '<ul class="plig">' + x.dossiers.map(function(d) {
          var ht = repHtDossier(d), dt = repDateReparee(d);
          return '<li><button type="button" class="lien" onclick="ouvrirDossier(\'' + escHtml(refDemande(d)) + '\')">' + escHtml(d.dossier) + '</button><div>' + escHtml([d.reparation.boitierNom, d.reparation.ref].filter(Boolean).join(' · ')) + '<div class="lig-s">Réparé le ' + (dt ? dt.toLocaleDateString('fr-FR') : '') + '</div></div>' + (ht ? '<b>' + fmt(ht) + '</b>' : '<span class="tag tag-att">À tarifer</span>') + '</li>';
        }).join('') + '</ul><div class="ligne-b ligne-fin">' + (x.compteId ? '<button type="button" class="btn-s" onclick="ouvrirCompte(\'' + escHtml(x.compteId) + '\')">Compte du client</button>' : '')
        + '<button type="button" class="btn-p" onclick="creerFactureGroupee(\'' + escHtml(x.cle) + '\')">Créer la facture groupée</button></div>' + (sansPrix ? '<p class="etat">' + pluriel(sansPrix, 'dossier sans prix', 'dossiers sans prix') + ' : à compléter sur la facture.</p>' : '') + '</div>';
    }).join('') : vide('check', 'Rien à facturer', 'Aucun dossier pro réparé en attente de facture jusqu\'à fin ' + moisLibelle(_repMois).toLowerCase() + '.'));
}

async function creerFactureGroupee(cle) {
  var g = repAFacturer(_repMois).find(function(x) { return x.cle === cle; });
  if (!g) return;
  if (!await confirmer('Créer la facture de ' + g.societe + ' ?', { texte: pluriel(g.dossiers.length, 'dossier regroupé', 'dossiers regroupés') + ' sur une seule facture. Elle s\'ouvre pour vérification, rien n\'est envoyé.', ok: 'Créer la facture' })) return;
  var d0 = g.dossiers[0], ct = d0.reparation.contact || {}, nouvelles = [], paiements = [], repartition = {};
  g.dossiers.slice().sort(function(a, b) { return repDateReparee(a) - repDateReparee(b); }).forEach(function(d) {
    var ref = refDemande(d), devis = devisDeDemande(d, ref), comp = devisComplementAccepte(d), veh = [d.marque, d.modele].filter(Boolean).join(' ');
    (devis ? devis.lines : (d.devisDraft && d.devisDraft.lignes) || []).concat(comp ? comp.lines : []).forEach(function(l) {
      var desc = String(l.desc || '');
      if (desc.indexOf(d.dossier) < 0) desc = ['Dossier ' + d.dossier, desc].filter(Boolean).join(' · ');
      if (veh && desc.indexOf(veh) < 0) desc += ' · ' + veh;
      nouvelles.push({ id: Date.now() + Math.random(), label: l.label || '', qte: l.qte || 1, pu: l.pu || 0, desc: desc, ref: l.ref || '', remise: l.remise || 0, remiseType: l.remiseType === 'eur' ? 'eur' : 'pct', offert: !!l.offert });
    });
    repartition[ref] = Math.round(repHtDossier(d) * 100) / 100;
    // Acompte déjà payé sur le devis du dossier : règlement de la facture
    var ac = devis && devis.acompte;
    if (ac && ac.recu) paiements.push({ id: 'p' + Date.now() + Math.floor(Math.random() * 1000), date: ac.date || today(), montant: ac.montant || 0, mode: ac.mode || '', ref: ac.ref || '', note: 'Acompte du devis ' + (devis.num || '') + ' (' + d.dossier + ')', pointe: !!ac.pointe });
  });
  resetForm(false, 'facture');
  $('f-cnom').value = g.societe || d0.nom || '';
  $('f-cadr').value = ct.adresse || '';
  $('f-cville').value = [ct.cp, ct.ville].filter(Boolean).join(' ');
  $('f-ctel').value = d0.tel || '';
  $('f-cemail').value = d0.email || '';
  $('f-csiret').value = g.siret;
  $('f-ctva').value = g.tva;
  $('f-notes').value = 'Facture groupée des réparations de boîtiers terminées jusqu\'à fin ' + moisLibelle(_repMois).toLowerCase() + ' : dossiers ' + g.dossiers.map(function(d) { return d.dossier; }).join(', ') + '.';
  lines = nouvelles;
  currentPaiements = paiements;
  renderLines();
  calcTotaux();
  var doc = buildObj();
  doc.demandeRef = null;
  doc.demandeRefs = g.dossiers.map(refDemande);
  doc.repartition = repartition;
  doc.factureGroupee = { mois: _repMois, compteId: g.compteId, societe: g.societe || '', dossiers: g.dossiers.map(function(d) { return d.dossier; }) };
  rangerClient(doc);
  var docs = loadDocs();
  docs.unshift(doc);
  saveDocs(docs);
  g.dossiers.forEach(function(d) { majDemande(refDemande(d), { 'reparation.factureGroupee': { id: doc.id, num: doc.num || '', mois: _repMois } }).catch(function() {}); });
  loadDoc(doc.id);
  toast('Facture ' + doc.num + ' créée', 'ok', { detail: 'Vérifiez-la, puis envoyez-la à ' + g.societe + '.' });
}

// ── Fenêtre fabriquée à la volée ──
// o : { id, titre, sous, html, pied, classe ('fen-s1' étroite, 'fen-l' large), saisie, onFermer }.
// Rouverte avec le même id, seul son contenu change. `saisie` : un clic à côté ne la ferme pas.
function ouvrirFenetre(o) {
  var m = $(o.id);
  if (!m) {
    m = document.createElement('div');
    m.id = o.id;
    m.className = 'fen fen-h';
    m.addEventListener('mousedown', function(e) { if (e.target === m && !m._saisie) fermerFenetre(m.id); });
    document.body.appendChild(m);
  }
  m._saisie = !!o.saisie;
  m._fermer = o.onFermer;
  m.innerHTML = '<div class="fen-b ' + (o.classe || '') + '" role="dialog" aria-modal="true" aria-labelledby="' + o.id + '-t"><div class="fen-t"><div><h2 id="' + o.id + '-t">' + o.titre + '</h2>' + (o.sous ? '<div class="fen-sous">' + o.sous + '</div>' : '') + '</div>'
    + '<button type="button" class="ibtn" data-fermer aria-label="Fermer">' + icone('x') + '</button></div><div class="fen-c">' + o.html + '</div>' + (o.pied ? '<div class="fen-p">' + o.pied + '</div>' : '') + '</div>';
  m.querySelector('[data-fermer]').onclick = function() { fermerFenetre(o.id); };
  m.classList.add('open');
  return m;
}
function fermerFenetre(id) {
  var m = $(id);
  if (!m || !m.classList.contains('open')) return;
  m.classList.remove('open');
  if (m._fermer) m._fermer();
}

// ── Étiquettes Sendcloud ──
// Créées par la fonction `livraison` : les clés restent côté serveur, l'état du
// colis suit tout seul (webhook Sendcloud).
async function livraisonApi(corps) {
  var res = await authedFetch('/livraison', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  var j = await res.json().catch(function() { return {}; });
  if (!res.ok) { var e = new Error(j.error || 'Erreur ' + res.status); e.solde = !!j.solde; throw e; }
  return j;
}

function ouvrirPdfBase64(b64, nom) {
  var bin = atob(b64), buf = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  var url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
  if (!window.open(url, '_blank')) { var a = document.createElement('a'); a.href = url; a.download = nom || 'etiquette.pdf'; a.click(); }
  setTimeout(function() { URL.revokeObjectURL(url); }, 60000);
}

// Tarifs pour un poids : p = préfixe des champs (sc : étiquette, ac : acompte),
// voulus = codes à cocher d'avance, sinon le moins cher. Seuls les modes courants
// (`simple`, choisis par la fonction) et ceux qui sont cochés se voient, le reste est replié.
var _tarifs = [], _tarifsN = 0;
function poidsColis(p) { return parseFloat(String($(p + '-poids').value).replace(',', '.')) || 0; }
async function lireTarifs(p, type, voulus) {
  var n = ++_tarifsN, poids = poidsColis(p), zone = $(p + '-options'), gardes = tarifsCoches(p).map(function(x) { return x.code; });
  voulus = zone._voulus = gardes.length ? gardes : zone._voulus || voulus; // le poids change, pas les choix déjà faits
  _tarifs = [];
  $(p + '-err').textContent = '';
  if (!(poids > 0 && poids <= 30)) { zone.innerHTML = ''; $(p + '-err').textContent = 'Le poids doit être compris entre 0,1 et 30 kg.'; return; }
  zone.innerHTML = '<p class="vide">Lecture des tarifs…</p>';
  try {
    var l = (await livraisonApi({ action: 'options', poids: poids })).options || [];
    if (n !== _tarifsN) return;
    _tarifs = l;
    if (!l.length) { zone.innerHTML = '<p class="vide">Aucun transporteur actif pour ce poids : activez-en un dans Sendcloud.</p>'; return; }
    var courants = l.filter(function(x) { return x.simple; }), coches = l.filter(function(x) { return voulus.indexOf(x.code) >= 0; });
    if (!courants.length) courants = l.slice(0, 3);
    if (!coches.length) coches = [courants[0]];
    if (type === 'radio') coches = coches.slice(0, 1);
    var ligne = function(x) {
      return '<label class="tarif"><input type="' + type + '" name="' + p + '-opt" value="' + l.indexOf(x) + '"' + (coches.indexOf(x) >= 0 ? ' checked' : '') + '/><span><b>' + escHtml(x.nom) + '</b><small>' + escHtml(x.depot || x.transporteur || '') + '</small></span><em>' + (x.prix != null ? fmt(x.prix) + ' HT' : '—') + '</em></label>';
    };
    var vus = l.filter(function(x) { return courants.indexOf(x) >= 0 || coches.indexOf(x) >= 0; }), reste = l.filter(function(x) { return vus.indexOf(x) < 0; }).slice(0, 20);
    zone.innerHTML = vus.map(ligne).join('') + (reste.length ? '<details class="repli"><summary>Autres modes d\'envoi <small>' + reste.length + '</small></summary><div class="tarifs">' + reste.map(ligne).join('') + '</div></details>' : '');
  } catch (e) {
    if (n !== _tarifsN) return;
    zone.innerHTML = '';
    $(p + '-err').textContent = 'Tarifs indisponibles : ' + messageErreur(e);
  }
}
function tarifsCoches(p) { return Array.prototype.map.call(document.querySelectorAll('input[name="' + p + '-opt"]:checked'), function(c) { return _tarifs[+c.value]; }).filter(Boolean); }
function champPoids(p, valeur, clic) {
  return '<div class="fr"><label for="' + p + '-poids">Poids du colis, emballage compris</label><div class="unite"><input id="' + p + '-poids" type="number" min="0.1" max="30" step="0.1" inputmode="decimal" value="' + valeur + '" onchange="' + clic + '"/><span>kg</span></div></div><div id="' + p + '-options" class="tarifs"></div>';
}
function adresseCourte(a) { return [a.adresse, [a.cp, a.ville].filter(Boolean).join(' ')].filter(Boolean).join(', '); }

// sens 'retour' : atelier → client ; 'aller' : client → atelier, prépayée ;
// 'sav' : retour accepté d'une commande. programmer : le solde n'est pas réglé, le
// choix est noté (reparation.retourAuto) et l'étiquette sera créée au paiement.
var _envoi = null;
function etiquetteSendcloud(ref, sens, programmer) {
  var d = trouverDemande(ref);
  if (!d || !d.reparation) return;
  var r = d.reparation, ct = r.contact || {}, versClient = sens !== 'aller' && sens !== 'sav';
  var adr = r.retour && r.retour.adresse && sens !== 'aller' ? r.retour : { nom: [ct.prenom, ct.nom].filter(Boolean).join(' '), adresse: ct.adresse, cp: ct.cp, ville: ct.ville };
  var prevu = (sens === 'aller' ? (r.acompte || {}).etiquette : programmer && versClient ? r.retourAuto : null) || {};
  _envoi = { ref: ref, sens: versClient ? 'retour' : sens, programmer: !!programmer && versClient, voulus: prevu.code ? [prevu.code] : [] };
  ouvrirFenetre({
    id: 'sc-fen', classe: 'fen-s1',
    titre: sens === 'sav' ? 'Accepter le retour' : sens === 'aller' ? 'Étiquette d\'envoi du client' : _envoi.programmer ? 'Étiquette de retour au paiement' : 'Étiquette d\'envoi',
    sous: escHtml([d.dossier, r.boitierNom].filter(Boolean).join(' · ')),
    html: '<p class="envoi-adr">' + icone('truck') + '<span>' + (versClient ? 'Vers ' : 'De ') + '<b>' + escHtml(adr.nom || d.nom) + '</b><br>' + (escHtml(adresseCourte(adr)) || '<span class="ko">Adresse manquante</span>') + '</span></p>'
      + champPoids('sc', prevu.poids || '1.5', 'tarifsEtiquette()')
      + (sens === 'sav' ? '<div class="fr"><label for="sc-note">Message au client <span class="fr-opt">facultatif</span></label><textarea id="sc-note" rows="3" maxlength="600" placeholder="Joignez le câble, échange sous 48 h dès réception…"></textarea></div>' : '')
      + '<p class="fr-aide">' + (_envoi.programmer ? 'Rien n\'est créé ni payé maintenant. L\'étiquette vous arrive par e-mail dès que le client a réglé.' : versClient ? 'L\'étiquette est facturée par Sendcloud. Le client voit le suivi dans son espace.' : 'L\'étiquette est facturée par Sendcloud et envoyée au client par e-mail.') + '</p><p class="etat ko" id="sc-err" role="alert"></p>',
    pied: '<button type="button" class="btn-s" onclick="fermerFenetre(\'sc-fen\')">Annuler</button><button type="button" class="btn-p" id="sc-go" onclick="creerEtiquette()">' + (_envoi.programmer ? 'Programmer' : versClient ? 'Créer l\'étiquette' : 'Créer et envoyer au client') + '</button>'
  });
  tarifsEtiquette();
}
function tarifsEtiquette() { lireTarifs('sc', 'radio', _envoi.voulus); }

async function creerEtiquette(force) {
  var e = _envoi, d = trouverDemande(e.ref), o = tarifsCoches('sc')[0], poids = poidsColis('sc'), go = $('sc-go'), texte = go.textContent;
  if (!d || !o) { $('sc-err').textContent = 'Choisissez un mode d\'envoi.'; return; }
  var corps = { ref: e.ref, code: o.code, contrat: o.contrat, poids: poids }, j;
  go.disabled = true;
  go.textContent = 'Un instant…';
  $('sc-err').textContent = '';
  try {
    if (e.programmer) {
      await majDemande(e.ref, { 'reparation.retourAuto': { statut: 'attente', code: o.code, contrat: o.contrat || null, poids: poids, nom: o.nom || '', transporteur: o.transporteur || '', prix: o.prix == null ? null : o.prix, programmeLe: new Date().toISOString() } });
      fermerFenetre('sc-fen');
      toast('Étiquette de retour programmée', 'ok', { detail: 'Vous la recevrez par e-mail dès que le client aura réglé.' });
      return;
    }
    if (e.sens === 'sav') j = await livraisonApi(Object.assign(corps, { action: 'etiquetteRetour', note: $('sc-note').value.trim() }));
    else j = await livraisonApi(Object.assign(corps, { action: 'etiquette', sens: e.sens, force: !!force }));
  } catch (x) {
    go.disabled = false;
    go.textContent = texte;
    // Solde non réglé (402) : créer quand même, seulement après un accord explicite
    if (x.solde && !force && await confirmer('Créer l\'étiquette avant le paiement ?', { texte: x.message + '\nVotre règle : pas d\'étiquette de retour tant que le client n\'a pas réglé.', ok: 'Créer quand même', annuler: 'Attendre' })) return creerEtiquette(true);
    if (!x.solde) $('sc-err').textContent = messageErreur(x);
    return;
  }
  fermerFenetre('sc-fen');
  var envoye = e.sens === 'sav' ? j.mail : j.mailClient;
  if (e.sens === 'retour') toast('Étiquette créée', 'ok', { detail: j.suivi ? 'Suivi ' + j.suivi : '' });
  else toast(envoye ? 'Étiquette envoyée au client' : 'Étiquette créée, mais l\'e-mail au client n\'est pas parti', envoye ? 'ok' : 'attention', { detail: envoye ? '' : 'Transmettez-lui le PDF ; il peut aussi la télécharger dans son espace.' });
  if (j.pdf) ouvrirPdfBase64(j.pdf, (e.sens === 'sav' ? 'retour-' : '') + (d.dossier || 'etiquette') + '.pdf');
  else toast('Le PDF n\'est pas encore prêt', 'info', { detail: 'Rouvrez-le dans un instant depuis le dossier.', action: { texte: 'Réessayer', fn: function() { etiquetteSendcloudPdf(e.ref, e.sens); } } });
}

async function etiquetteSendcloudPdf(ref, sens) {
  var d = trouverDemande(ref);
  try { var j = await livraisonApi({ action: 'pdf', ref: ref, sens: sens || 'retour' }); ouvrirPdfBase64(j.pdf, ((d && d.dossier) || 'etiquette') + (sens === 'aller' ? '-envoi-client' : '') + '.pdf'); }
  catch (e) { toast('Étiquette indisponible', 'erreur', { detail: messageErreur(e) }); }
}

// ── Devis + acompte ──
// Le client reçoit son devis avec un bouton « Payer l'acompte ». Au paiement
// (webhook Stripe), l'acompte est noté sur le devis et l'étiquette d'envoi est créée
// puis envoyée au client. Rien n'est payé à Sendcloud avant.
var AC_DEFAUT_TTC = 30, _acompteRef = null;
function memo(cle, defaut) { try { return localStorage.getItem(cle) || defaut; } catch (e) { return defaut; } }

function demanderAcompte(ref) {
  var d = trouverDemande(ref);
  if (!d || !d.reparation) return;
  if (!d.email) { toast('Pas d\'e-mail sur ce dossier', 'attention', { detail: 'Le devis ne peut pas être envoyé.' }); return; }
  var r = d.reparation, ac = r.acompte || {}, devis = devisDeDemande(d, ref), l = devis ? devis.lines : (d.devisDraft && d.devisDraft.lignes) || [];
  if (!l.length) { toast('Le devis est encore vide', 'attention', { detail: 'Ajoutez la réparation, enregistrez, puis revenez ici.' }); demandeVersDevis(ref); return; }
  _acompteRef = ref;
  ouvrirFenetre({
    id: 'ac-fen', saisie: true, titre: 'Devis et acompte', sous: escHtml([d.dossier, r.societe || d.nom, devis && 'devis ' + devis.num].filter(Boolean).join(' · ')),
    html: '<ul class="plig">' + l.map(function(x, i) {
        return '<li><div>' + escHtml(x.label || '') + '</div>' + (x.pu > 0 || x.offert ? '<b>' + fmt(lineNetHT(x)) + ' HT</b>' : '<div class="unite"><input type="number" min="0" step="0.01" inputmode="decimal" data-i="' + i + '" aria-label="Prix HT de ' + escHtml(x.label || 'la ligne') + '" placeholder="Prix"/><span>€ HT</span></div>') + '</li>';
      }).join('') + '</ul>'
      + '<div class="fr"><label for="ac-montant">Acompte demandé, déduit de la facture</label><div class="unite"><input id="ac-montant" type="number" min="1" step="0.01" inputmode="decimal" value="' + (ac.montant || Number(memo('ar_acompte_rep', 0)) || AC_DEFAUT_TTC) + '"/><span>€ TTC</span></div></div>'
      + '<h3 class="fen-st">Envoi du boîtier vers l\'atelier</h3><p class="fr-aide">Si vous cochez plusieurs modes, le client choisit le sien avant de payer. L\'étiquette n\'est payée à Sendcloud qu\'une fois l\'acompte réglé.</p>'
      + champPoids('ac', (ac.etiquette && ac.etiquette.poids) || memo('ar_acompte_poids', '1'), 'tarifsAcompte()') + '<p class="etat ko" id="ac-err" role="alert"></p>',
    pied: '<button type="button" class="btn-s" onclick="fermerFenetre(\'ac-fen\')">Annuler</button><button type="button" class="btn-p" onclick="validerAcompte()">Relire l\'e-mail</button>'
  });
  tarifsAcompte();
}
// Cochés d'avance : les modes déjà proposés sur ce dossier, sinon ceux du dernier acompte
// demandé (lus dans les dossiers, donc les mêmes sur le téléphone et l'ordinateur)
function tarifsAcompte() {
  var modes = function(d) { return (((d.reparation || {}).acompte || {}).options || []).map(function(o) { return o.code; }); };
  var voulus = modes(trouverDemande(_acompteRef));
  if (!voulus.length) {
    var dernier = _demandes.filter(function(d) { return modes(d).length; }).sort(function(a, b) { return String(b.reparation.acompte.demandeLe || '').localeCompare(String(a.reparation.acompte.demandeLe || '')); })[0];
    if (dernier) voulus = modes(dernier);
  }
  lireTarifs('ac', 'checkbox', voulus);
}

// Totaux d'un document d'après ses lignes : mêmes règles que lireForm()
function recalculerDoc(d) {
  var somme = function(fn) { return d.lines.reduce(function(s, l) { return s + fn(l); }, 0); };
  var net = somme(lineNetHT), rg = d.remiseGlobale || { type: 'none', val: 0 }, v = Number(rg.val) || 0, t = (Number(d.tvaRate) || 0) / 100;
  var remise = rg.type === 'pct' ? net * Math.min(v, 100) / 100 : rg.type === 'eur' ? Math.min(v, net) : 0;
  d.htBrut = somme(lineGrossHT);
  d.remiseLignes = Math.max(0, d.htBrut - net);
  d.remiseGlobale = { type: rg.type, val: rg.val || 0, montant: remise };
  d.remiseTotale = d.remiseLignes + remise;
  d.ht = net - remise;
  d.tva = d.ht * t;
  d.ttc = d.ht + d.tva;
}

async function validerAcompte() {
  var ref = _acompteRef, d = trouverDemande(ref), err = $('ac-err'), prix = {}, manque = null;
  if (!d) return;
  err.textContent = '';
  document.querySelectorAll('#ac-fen .plig input').forEach(function(x) { var v = parseFloat(String(x.value).replace(',', '.')); if (v > 0) prix[x.dataset.i] = Math.round(v * 100) / 100; else manque = manque || x; });
  if (manque) { err.textContent = 'Indiquez le prix de chaque ligne.'; manque.focus(); return; }
  var montant = Math.round((parseFloat(String($('ac-montant').value).replace(',', '.')) || 0) * 100) / 100, poids = poidsColis('ac');
  if (!(montant >= 1)) { err.textContent = 'L\'acompte doit être d\'au moins 1 €.'; $('ac-montant').focus(); return; }
  var proposes = tarifsCoches('ac').map(function(x) { return { code: x.code, contrat: x.contrat || null, poids: poids, nom: x.nom || '', transporteur: x.transporteur || '', prix: x.prix == null ? null : x.prix }; });
  if (!proposes.length && !await confirmer('Continuer sans mode d\'envoi ?', { texte: 'L\'étiquette du client ne sera pas créée toute seule au paiement : vous la créerez à la main.', ok: 'Continuer' })) return;

  // Le devis est enregistré avec ses prix, sans quitter l'écran
  var doc = devisDeDemande(d, ref), docs;
  if (!doc) {
    remplirFormDemande(ref);
    Object.keys(prix).forEach(function(i) { lines[+i].pu = prix[i]; });
    renderLines();
    calcTotaux();
    doc = saveDoc(true);
    if (!doc) return;
  }
  docs = loadDocs();
  doc = docs.find(function(x) { return x.id === doc.id; });
  Object.keys(prix).forEach(function(i) { if (!(doc.lines[+i].pu > 0)) doc.lines[+i].pu = prix[i]; });
  recalculerDoc(doc);
  if (montant > doc.ttc + 0.005) { err.textContent = 'L\'acompte dépasse le total du devis (' + fmt(doc.ttc) + ' TTC).'; saveDocs(docs); return; }
  var le = new Date().toISOString();
  doc.acompteDemande = { montant: montant, leadId: d.id, dossier: d.dossier || '', demandeLe: le };
  saveDocs(docs);
  lienPaiementDoc(doc); // jeton de paiement, enregistré avec le devis
  lierDevisALaDemande(ref, doc);
  var maj = { 'reparation.acompte': { statut: 'demande', montant: montant, devisId: doc.id, devisNum: doc.num || '', demandeLe: le, etiquette: proposes[0] || null, options: proposes } };
  if (repEtape(d) === 'annulee') { // dossier clos faute d'acompte : le renvoyer le rouvre
    maj['reparation.etape'] = 'enregistree';
    maj.etapes = firebase.firestore.FieldValue.arrayUnion({ etape: 'enregistree', at: le });
  }
  try { await majDemande(ref, maj); } catch (e) { return; }
  try {
    localStorage.setItem('ar_acompte_rep', String(montant));
    localStorage.setItem('ar_acompte_poids', String(poids || 1));
  } catch (e) {}
  fermerFenetre('ac-fen');
  await envoyerDocument(doc.id);
  if (!$('send-email-modal').classList.contains('open')) return;
  var prenom = ((d.reparation.contact || {}).prenom || '').trim();
  $('send-subject').value = 'Devis ' + (doc.num || '') + ' — réparation ' + (d.reparation.boitierNom || 'boîtier') + ' (' + (d.dossier || '') + ')';
  $('send-message').value = 'Bonjour' + (prenom ? ' ' + prenom : '') + ',\n\n'
    + 'Voici notre devis pour la réparation de votre boîtier (dossier ' + (d.dossier || '') + ').\n\n'
    + 'Pour lancer la prise en charge, réglez l\'acompte de ' + fmt(montant) + ' par carte avec le bouton ci-dessous : il sera déduit de la facture. '
    + (proposes.length > 1 ? 'Juste avant le paiement, vous choisissez votre mode d\'envoi. ' : '')
    + (proposes.length ? 'Dès le paiement, vous recevez par e-mail votre étiquette d\'envoi prépayée et la fiche à glisser dans le colis.' : 'Nous vous enverrons ensuite les instructions pour nous faire parvenir le boîtier.') + '\n\n' + signature();
  $('send-opt-paie').checked = true;
  $('send-opt-paie-row').style.display = '';
}

// ── Comptes clients (espace client /reparation/compte) ──
// Firestore `comptesClients`, lisible seulement côté serveur (fonction
// `comptes-clients`). La liste complète est chargée une fois, puis tenue à jour ici.
var _comptes = null, _comptesCharge = false, _comptesErreur = '', _comptesQ = '';

async function comptesApi(corps) {
  var res = await authedFetch('/.netlify/functions/comptes-clients', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  var j = await res.json().catch(function() { return {}; });
  if (!res.ok) throw new Error(j.error || 'Erreur ' + res.status);
  return j;
}

async function chargerComptes() {
  _comptesCharge = true;
  _comptesErreur = '';
  try { _comptes = (await comptesApi({ action: 'liste' })).comptes || []; }
  catch (e) { _comptesErreur = messageErreur(e); }
  _comptesCharge = false;
  rafraichir();
}

function ccNom(c) { return c.type === 'pro' && c.societe ? c.societe : [c.prenom, c.nom].filter(Boolean).join(' ') || c.email; }
function ccCompte(id) { return (_comptes || []).find(function(c) { return c.id === id; }) || null; }
function ccDossiers(id) { return _demandes.filter(function(d) { return d.reparation && d.reparation.compteId === id && repEtape(d) !== 'attente_paiement'; }); }
function ccEtat(c) {
  return c.bloque ? '<span class="st st-off">Suspendu</span>' : c.mdpAChoisir ? '<span class="st st-att">' + (c.inviteLe ? 'Invité ' + escHtml(ilYA(c.inviteLe)) : 'Invitation à envoyer') + '</span>' : '<span class="st st-ok">Actif</span>';
}
// Dernière venue du client dans son espace. Un compte plus ancien que leur
// enregistrement, pas revenu depuis, n'a que `connuLe` : le dernier jour où il était
// forcément connecté (demande en ligne, inscription).
function ccConnexion(c) {
  var d = c.derniereConnexion, le = function(x) { return new Date(x).toLocaleDateString('fr-FR'); };
  if (d) return { liste: ilYA(d), jour: le(d), detail: 'à ' + new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) + (joursDepuis(d) < 31 ? ', ' + ilYA(d) : '') };
  if (c.mdpAChoisir) return { liste: 'jamais', jour: 'Jamais', detail: '' };
  return c.connuLe ? { liste: le(c.connuLe) + ' ou plus tard', jour: le(c.connuLe), detail: 'ou plus tard' } : { liste: 'inconnue', jour: 'Inconnue', detail: '' };
}
// Compte en ligne d'un client du carnet, et l'inverse
function ccCompteDuClient(cl) {
  var email = normQs(cl.email).trim();
  return (_comptes || []).find(function(c) { return (c.carnetId && c.carnetId === String(cl.id)) || (email && normQs(c.email) === email); }) || null;
}
function ccClientDuCompte(c) {
  var l = lecture('clients');
  return l.find(function(x) { return c.carnetId && String(x.id) === c.carnetId; }) || l.find(function(x) { return x.email && normQs(x.email).trim() === normQs(c.email); }) || null;
}
function ccMaj(id, champs) {
  var c = ccCompte(id);
  if (c) Object.assign(c, champs);
  rafraichir();
}

function chercherComptes(q) { _comptesQ = q; paintReparations(); }
// Vrai si la liste est là ; sinon écrit « Chargement… » ou l'erreur
function comptesPrets(el) {
  if (!_comptes) el.innerHTML = _comptesErreur ? vide('alert', 'Comptes indisponibles', escHtml(_comptesErreur), '<button type="button" class="btn-s" onclick="chargerComptes()">Réessayer</button>') : '<p class="vide">Chargement…</p>';
  return !!_comptes;
}
function paintComptes(el) {
  if (!comptesPrets(el)) return;
  var ok = chercheur(_comptesQ), l = _comptes.filter(function(c) { return ok(c.email, c.prenom, c.nom, c.societe, c.siret, c.tel, c.ville, c.cp); });
  el.innerHTML = l.length ? '<div class="ligs"><div class="lig lig-compte lig-tete" aria-hidden="true"><span>Client</span><span>État</span><span>Dernière connexion</span><span class="lig-fin">Dossiers</span></div>' + l.map(function(c) {
    var d = ccDossiers(c.id), cours = d.filter(function(x) { return !repFini(x); }).length;
    return '<div class="lig lig-compte" tabindex="0" onclick="ouvrirCompte(\'' + escHtml(c.id) + '\')"><div class="lig-qui"><div class="lig-t">' + escHtml(ccNom(c)) + (c.type === 'pro' ? ' <span class="tag tag-v">Pro</span>' : '') + '</div>'
      + '<div class="lig-s">' + escHtml([c.type === 'pro' && c.societe ? [c.prenom, c.nom].filter(Boolean).join(' ') : '', c.email, c.ville].filter(Boolean).join(' · ')) + '</div></div>'
      + '<div class="lig-etat">' + ccEtat(c) + '</div><div class="lig-s lig-cx"><span>Dernière connexion : </span>' + escHtml(ccConnexion(c).liste) + '</div><div class="lig-s lig-fin">' + (d.length ? pluriel(d.length, 'dossier') + (cours ? ', ' + cours + ' en cours' : '') : 'Aucun dossier') + '</div></div>';
  }).join('') + '</div>' : _comptes.length ? vide('search', 'Aucun compte trouvé') : vide('users', 'Aucun compte client', 'Vos clients ouvrent leur compte sur le site, ou vous le faites pour eux.');
}

// ── Fiche d'un compte (panneau de droite) ──
async function ouvrirCompte(id) {
  if (!ccCompte(id)) {
    toast('Ouverture du compte…', 'info', { duree: 1500 });
    await chargerComptes();
    if (!ccCompte(id)) { toast(_comptesErreur ? 'Comptes indisponibles' : 'Ce compte n\'existe plus', 'attention', { detail: _comptesErreur }); return; }
  }
  // Ouverture d'un compte pro : vue, elle quitte la liste « à faire »
  comptesProNouveaux().filter(function(d) { return d.compteId === id || normQs(d.email) === normQs(ccCompte(id).email); }).forEach(function(d) { majDemande(refDemande(d), { status: 'traite' }).catch(function() {}); });
  fiche('compte-' + id, function() { var c = ccCompte(id); if (c) peindreCompte(c); else fermerPanneau(); });
}
// Depuis l'annonce « nouveau compte pro »
function ouvrirComptePro(d) {
  idComptePro(d).then(function(id) { if (id) ouvrirCompte(id); else toast('Ce compte n\'a pas d\'e-mail', 'attention'); });
}

function peindreCompte(c) {
  var id = escHtml(c.id), pro = c.type === 'pro', dossiers = ccDossiers(c.id), refs = dossiers.map(refDemande), cl = ccClientDuCompte(c), cond = c.conditionsPro || {}, cx = ccConnexion(c);
  var docs = lecture('docs').filter(function(x) { return refs.indexOf(x.demandeRef) >= 0 || (x.demandeRefs || []).some(function(r) { return refs.indexOf(r) >= 0; }); }).sort(function(a, b) { return String(b.date).localeCompare(String(a.date)); });
  var fact = docs.filter(function(x) { return x.type === 'facture' && x.statut !== 'annulé'; }), somme = function(fn) { return fact.reduce(function(s, x) { return s + fn(x); }, 0); }, reste = somme(docResteDu);
  var section = function(titre, corps) { return '<section class="pan-s"><h3 class="pan-h">' + titre + '</h3>' + corps + '</section>'; };
  var html = boutonsContact(c.tel, c.email)
    + '<div class="kpis kpis-s kpis-2">' + kpi('Dossiers', dossiers.length, dossiers.filter(function(d) { return !repFini(d); }).length + ' en cours') + kpi('Facturé TTC', fmtRond(somme(function(x) { return x.ttc || 0; }))) + kpi('Reste dû', fmtRond(reste), '', reste > 0.005 ? 'is-warn' : '') + kpi('Dernière connexion', cx.jour, cx.detail) + '</div>'
    + section('Dossiers', dossiers.length ? dossiers.map(function(d) {
      return '<button type="button" class="res" onclick="ouvrirDossier(\'' + escHtml(refDemande(d)) + '\')">' + icone(estBoutique(d) ? 'bag' : 'cpu') + '<span class="res-c"><span class="res-t">' + escHtml(d.reparation.boitierNom || 'Boîtier') + '</span><span class="res-s">' + escHtml([d.dossier, d.quand && d.quand.toLocaleDateString('fr-FR')].filter(Boolean).join(' · ')) + '</span></span><span class="res-s">' + escHtml(repLibelle(repEtape(d), d)) + '</span></button>';
    }).join('') : '<p class="vide">Aucun dossier.</p>')
    + (docs.length ? section('Devis et factures', docs.map(resDoc).join('')) : '')
    + (pro ? section('Conditions', '<label class="case"><input type="checkbox"' + (cond.sansAcompte ? ' checked' : '') + ' onchange="ccConditions(\'' + id + '\',\'sansAcompte\',this)"/><span><b>Garage de confiance</b> : aucun acompte demandé</span></label>'
      + '<label class="case"><input type="checkbox"' + (cond.factureMensuelle ? ' checked' : '') + ' onchange="ccConditions(\'' + id + '\',\'factureMensuelle\',this)"/><span><b>Facture groupée</b> en fin de mois</span></label><p class="fr-aide">Valable pour ses prochains dossiers. Le paiement à 30 jours en boutique se règle dans Boutique › Pros à 30 jours.</p>') : '')
    + section('Coordonnées', infosDl([
      ['Contact', [c.prenom, c.nom].filter(Boolean).join(' ')], ['E-mail', c.email], ['Adresse', adresseCourte(c)],
      c.siret && ['SIRET', '<a href="https://annuaire-entreprises.data.gouv.fr/etablissement/' + encodeURIComponent(c.siret) + '" target="_blank" rel="noopener">' + escHtml(c.siret) + '</a>', true], ['N° TVA', c.tva],
      cl && ['Carnet', '<button type="button" class="lien" onclick="ouvrirClient(' + cl.id + ')">Fiche de ' + escHtml(cl.nom) + '</button>', true]
    ]));
  ouvrirPanneau({
    cle: 'compte-' + c.id, titre: escHtml(ccNom(c)), sous: ccEtat(c) + ' <span>' + (pro ? 'Compte pro' : 'Particulier') + (c.creeLe ? ', ouvert le ' + new Date(c.creeLe).toLocaleDateString('fr-FR') : '') + '</span>', html: html,
    pied: '<button type="button" class="btn-s" onclick="ccModifier(\'' + id + '\')">Modifier</button><button type="button" class="ibtn ibtn-b" aria-label="Autres actions" aria-haspopup="menu" onclick="menuCompte(\'' + id + '\',this)">' + icone('more') + '</button>'
      + (c.bloque ? '<button type="button" class="btn-p" onclick="ccBloquer(\'' + id + '\',false)">Réactiver</button>' : '<button type="button" class="btn-p" onclick="ccDemandeForm(\'' + id + '\')">Nouveau dossier</button>')
  });
}

function menuCompte(id, ancre) {
  var c = ccCompte(id);
  ouvrirMenu(ancre, [
    !c.bloque && { texte: !c.mdpAChoisir ? 'Envoyer un nouveau mot de passe' : c.inviteLe ? 'Renvoyer l\'invitation' : 'Envoyer l\'invitation', icone: 'send', fn: function() { ccReinit(id); } },
    c.bloque ? { texte: 'Réactiver le compte', icone: 'check', fn: function() { ccBloquer(id, false); } } : { texte: 'Suspendre le compte', icone: 'pause', aide: 'Le client ne peut plus se connecter', fn: function() { ccBloquer(id, true); } },
    '-',
    { texte: 'Supprimer le compte', icone: 'trash', danger: true, fn: function() { ccSupprimer(id); } }
  ], ccNom(c));
}

async function ccConditions(id, champ, caseEl) {
  var c = ccCompte(id), corps = Object.assign({ action: 'conditions', id: id, sansAcompte: false, factureMensuelle: false }, { sansAcompte: !!(c.conditionsPro || {}).sansAcompte, factureMensuelle: !!(c.conditionsPro || {}).factureMensuelle });
  corps[champ] = caseEl.checked;
  try { ccMaj(id, { conditionsPro: (await comptesApi(corps)).conditionsPro }); toast('Conditions enregistrées', 'ok'); }
  catch (e) { caseEl.checked = !caseEl.checked; toast('Conditions non enregistrées', 'erreur', { detail: messageErreur(e) }); }
}

async function ccReinit(id) {
  var c = ccCompte(id);
  if (!await confirmer(c.mdpAChoisir ? 'Envoyer l\'invitation ?' : 'Envoyer un lien de nouveau mot de passe ?', { texte: 'À ' + c.email + ', valable ' + (c.mdpAChoisir ? '7 jours.' : '1 heure.'), ok: 'Envoyer' })) return;
  try {
    var j = await comptesApi({ action: 'reinit', id: id });
    if (j.inviteLe) ccMaj(id, { inviteLe: j.inviteLe });
    toast('Lien envoyé', 'ok', { detail: 'À ' + c.email });
  } catch (e) { toast('Le lien n\'est pas parti', 'erreur', { detail: messageErreur(e) }); }
}

async function ccBloquer(id, bloque) {
  if (bloque && !await confirmer('Suspendre ce compte ?', { texte: ccNom(ccCompte(id)) + ' ne pourra plus se connecter ni confier de boîtier, jusqu\'à sa réactivation. Ses dossiers en cours continuent.', ok: 'Suspendre', danger: true })) return;
  try { await comptesApi({ action: 'bloquer', id: id, bloque: bloque }); ccMaj(id, { bloque: bloque }); toast(bloque ? 'Compte suspendu' : 'Compte réactivé', 'ok'); }
  catch (e) { toast('Le compte n\'a pas été modifié', 'erreur', { detail: messageErreur(e) }); }
}

async function ccSupprimer(id) {
  var c = ccCompte(id);
  var v = await saisir('Supprimer le compte de ' + ccNom(c) + ' ?', { danger: true, ok: 'Supprimer', texte: 'Il ne pourra plus se connecter. Ses dossiers, devis et factures sont conservés.', libelle: 'Pour confirmer, retapez son e-mail : ' + c.email, type: 'email', verifier: function(x) { return normQs(x).trim() === normQs(c.email) ? '' : 'L\'e-mail ne correspond pas.'; } });
  if (v === null) return;
  try {
    await comptesApi({ action: 'supprimer', id: id, email: v });
    _comptes = _comptes.filter(function(x) { return x.id !== id; });
    fermerPanneau();
    rafraichir();
    toast('Compte supprimé', 'ok');
  } catch (e) { toast('Le compte n\'a pas été supprimé', 'erreur', { detail: messageErreur(e) }); }
}

// ── Coordonnées : même formulaire pour créer et modifier ──
var CC_CHAMPS = ['email', 'prenom', 'nom', 'tel', 'adresse', 'cp', 'ville', 'pays', 'societe', 'siret', 'tva'];
function ccChamp(id, label, val, attrs) { return '<div class="fr"><label for="cc-' + id + '">' + label + '</label><input id="cc-' + id + '" autocomplete="off" value="' + escHtml(val || '') + '"' + (attrs || '') + '/></div>'; }
function ccFormulaire(c) {
  var pro = c.type === 'pro';
  return '<div class="fr2"><div class="fr"><label for="cc-type">Type de compte</label><select id="cc-type" onchange="ccTypeChange()"><option value="part">Particulier</option><option value="pro"' + (pro ? ' selected' : '') + '>Professionnel, tarif pro</option></select></div>'
    + ccChamp('email', 'E-mail, qui sert d\'identifiant', c.email, ' type="email"') + '</div>'
    + '<div id="cc-pro"' + (pro ? '' : ' hidden') + '><div class="fr2">' + ccChamp('societe', 'Raison sociale', c.societe) + ccChamp('siret', 'SIRET', c.siret, ' inputmode="numeric"') + '</div>' + ccChamp('tva', 'N° TVA <span class="fr-opt">facultatif</span>', c.tva) + '</div>'
    + '<div class="fr2">' + ccChamp('prenom', 'Prénom', c.prenom) + ccChamp('nom', 'Nom', c.nom) + '</div>'
    + '<div class="fr2">' + ccChamp('tel', 'Téléphone', c.tel, ' type="tel"') + ccChamp('adresse', 'Adresse, pour le retour des boîtiers', c.adresse) + '</div>'
    + '<div class="fr3">' + ccChamp('cp', 'Code postal', c.cp, ' inputmode="numeric"') + ccChamp('ville', 'Ville', c.ville) + ccChamp('pays', 'Pays', c.pays || 'France') + '</div><p class="etat ko" id="cc-err" role="alert"></p>';
}
function ccTypeChange() { $('cc-pro').hidden = $('cc-type').value !== 'pro'; }
function ccLire(corps) { corps.type = $('cc-type').value; CC_CHAMPS.forEach(function(k) { corps[k] = $('cc-' + k).value.trim(); }); return corps; }

function ccModifier(id) {
  var c = ccCompte(id);
  ouvrirFenetre({ id: 'cc-fen', classe: 'fen-l', saisie: true, titre: 'Coordonnées du compte', sous: escHtml(ccNom(c)), html: ccFormulaire(c) + '<p class="fr-aide">Si vous changez l\'e-mail, ses dossiers suivent et il se reconnecte avec la nouvelle adresse. Un compte passé en pro a le tarif pro sur ses prochains dossiers.</p>',
    pied: '<button type="button" class="btn-s" onclick="fermerFenetre(\'cc-fen\')">Annuler</button><button type="button" class="btn-p" id="cc-save" onclick="ccEnregistrer(\'' + escHtml(id) + '\')">Enregistrer</button>' });
}
async function ccEnregistrer(id) {
  var c = ccCompte(id), corps = ccLire({ action: 'maj', id: id });
  if (normQs(corps.email) !== normQs(c.email) && !await confirmer('Changer l\'identifiant de connexion ?', { texte: 'Le client se connectera avec ' + corps.email + ', son mot de passe ne change pas.', ok: 'Changer' })) return;
  $('cc-err').textContent = '';
  $('cc-save').disabled = true;
  try {
    var j = await comptesApi(corps);
    Object.assign(c, j.compte); // l'identifiant suit l'e-mail
    fermerFenetre('cc-fen');
    ouvrirCompte(c.id);
    toast('Coordonnées enregistrées', 'ok', { detail: j.deplace && c.mdpAChoisir ? 'Renvoyez-lui l\'invitation : l\'ancien lien ne marche plus.' : '' });
  } catch (e) { $('cc-err').textContent = messageErreur(e); $('cc-save').disabled = false; }
}

// ── Nouveau compte ou nouveau dossier ──
// mode 'compte' : ouvrir un compte. 'demande' : saisir un dossier au nom d'un client
// (son compte est ouvert au passage s'il n'en a pas).
var _ccMode = 'compte', _ccDem = null;
async function ccNouveau(mode, cl) {
  _ccMode = mode || 'compte';
  var dem = _ccMode === 'demande';
  ouvrirFenetre({ id: 'cc-fen', titre: dem ? 'Nouveau dossier de réparation' : 'Nouveau compte client', sous: dem ? 'Pour quel client ?' : 'Choisissez un client de votre carnet.',
    html: champRecherche('cc-cherche', '', 'Nom, téléphone, e-mail, plaque…', 'ccListe') + '<div id="cc-choix" class="choix"><p class="vide">Chargement…</p></div>',
    pied: '<button type="button" class="btn-s" onclick="ccNouveauForm(null)">' + icone('plus') + '<span>Nouveau client</span></button>' });
  if (!estMobile()) $('cc-cherche').focus();
  if (!_comptes) await chargerComptes();
  if (!$('cc-choix')) return;
  if (!_comptes) { $('cc-choix').innerHTML = '<p class="etat ko">Comptes indisponibles : ' + escHtml(_comptesErreur) + '</p>'; return; }
  if (cl) ccChoisir(cl.id); else ccListe('');
}

function ccListe(q) {
  var ok = chercheur(q), vus = {}, dem = _ccMode === 'demande', l = [];
  lecture('clients').forEach(function(cl) {
    var c = ccCompteDuClient(cl);
    if (c) vus[c.id] = true;
    if (ok(texteClient(cl), c ? ccNom(c) : '')) l.push({ nom: cl.nom || '', sous: [cl.email || 'pas d\'e-mail', cl.tel, cl.ville], compte: c, clic: 'ccChoisir(' + cl.id + ')' });
  });
  // Comptes ouverts en ligne par des clients absents du carnet
  if (dem) _comptes.forEach(function(c) { if (!vus[c.id] && ok(c.nom, c.prenom, c.societe, c.email, c.tel, c.ville)) l.push({ nom: ccNom(c), sous: [c.email, c.tel, c.ville], compte: c, clic: 'ccDemandeForm(\'' + escHtml(c.id) + '\')' }); });
  l.sort(function(a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
  $('cc-choix').innerHTML = l.length ? l.slice(0, 60).map(function(x) {
    return '<button type="button" class="res" onclick="' + x.clic + '"' + (x.compte && x.compte.bloque && dem ? ' disabled' : '') + '>' + icone('user') + '<span class="res-c"><span class="res-t">' + escHtml(x.nom) + '</span><span class="res-s">' + escHtml(x.sous.filter(Boolean).join(' · ')) + '</span></span>'
      + (x.compte ? (x.compte.bloque ? '<span class="tag tag-ko">Suspendu</span>' : dem ? '' : '<span class="tag tag-ok">A déjà un compte</span>') : dem ? '<span class="tag">Compte à ouvrir</span>' : '') + '</button>';
  }).join('') + (l.length > 60 ? '<p class="vide">Précisez la recherche pour voir les autres.</p>' : '') : '<p class="vide">Aucun client trouvé.</p>';
}
function ccChoisir(clientId) {
  var cl = loadClients().find(function(x) { return x.id === clientId; }), c = cl && ccCompteDuClient(cl);
  if (c && (_ccMode !== 'demande' || c.bloque)) { fermerFenetre('cc-fen'); ouvrirCompte(c.id); }
  else if (c) ccDemandeForm(c.id);
  else ccNouveauForm(clientId);
}

// Carnet (nom, adresse et ville en texte libre) → champs séparés du compte
function ccDepuisCarnet(cl) {
  var o = { type: cl.type === 'pro' ? 'pro' : 'part', email: String(cl.email || '').trim(), tel: cl.tel || '', pays: 'France', prenom: '', nom: '',
    adresse: String(cl.adr || '').trim(), cp: '', ville: String(cl.ville || '').trim(), societe: '', siret: cl.siret || '', tva: cl.tvaIntra || '' };
  var m = /^(\d{5})\s*(.*)$/.exec(o.ville) || /^(.*?)[\s,(]*(\d{5})\)?$/.exec(o.ville);
  if (m) { var cpDevant = /^\d{5}$/.test(m[1]); o.cp = cpDevant ? m[1] : m[2]; o.ville = (cpDevant ? m[2] : m[1]).trim(); }
  var a = /^(.*?)[\s,\-–]+(\d{5})\s+([^\d,]+?)(?:[\s,]+France)?$/i.exec(o.adresse.replace(/\s*\n\s*/g, ', '));
  if (a && (!o.cp || o.cp === a[2])) { o.adresse = a[1].trim(); o.cp = a[2]; o.ville = o.ville || a[3].trim(); }
  if (o.type === 'pro') { o.societe = cl.nom || ''; return o; }
  // « Prénom NOM » ou « NOM Prénom » : les mots en capitales sont le nom de famille
  var mots = String(cl.nom || '').trim().replace(/^(M\.|Mr|Mme|Mlle|Monsieur|Madame)\s+/i, '').split(/\s+/).filter(Boolean);
  var cap = function(w) { return w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase(); };
  var hauts = mots.filter(cap), bas = mots.filter(function(w) { return !cap(w); });
  if (hauts.length && bas.length) { o.prenom = bas.join(' '); o.nom = hauts.join(' '); }
  else if (mots.length > 1) { o.prenom = mots[0]; o.nom = mots.slice(1).join(' '); }
  else o.nom = mots[0] || '';
  return o;
}

function ccNouveauForm(clientId) {
  var cl = clientId ? loadClients().find(function(x) { return x.id === clientId; }) : null, tape = $('cc-cherche') ? $('cc-cherche').value.trim() : '';
  var c = ccDepuisCarnet(cl || { nom: tape });
  ouvrirFenetre({ id: 'cc-fen', classe: 'fen-l', saisie: true, titre: cl ? 'Compte de ' + escHtml(cl.nom) : 'Nouveau client', sous: _ccMode === 'demande' ? 'Étape 1 sur 2 : ses coordonnées' : '',
    html: ccFormulaire(c) + '<label class="case"><input type="checkbox" id="cc-inviter" checked/><span>L\'inviter par e-mail à choisir son mot de passe, pour suivre ses réparations en ligne</span></label>',
    pied: '<button type="button" class="btn-s" onclick="ccNouveau(_ccMode)">Retour</button><button type="button" class="btn-p" id="cc-save" onclick="ccCreer(' + (cl ? cl.id : 'null') + ')">' + (_ccMode === 'demande' ? 'Continuer' : 'Créer le compte') + '</button>' });
  var manque = ['email', 'prenom', 'nom', 'tel', 'adresse', 'cp', 'ville'].concat(c.type === 'pro' ? ['societe', 'siret'] : []).find(function(k) { return !$('cc-' + k).value.trim(); });
  if (manque) $('cc-' + manque).focus();
}

async function ccCreer(clientId) {
  var neuf = !clientId, corps = ccLire({ action: 'creer', carnetId: String(clientId || Date.now()), inviter: $('cc-inviter').checked });
  $('cc-err').textContent = '';
  $('cc-save').disabled = true;
  try {
    var j = await comptesApi(corps), c = j.compte, clients = loadClients(), cl = clients.find(function(x) { return String(x.id) === corps.carnetId; });
    _comptes.unshift(Object.assign({ dossiers: 0, enCours: 0, dernier: null }, c));
    if (neuf) clients.unshift({ id: Number(corps.carnetId), nom: ccNom(c), tel: c.tel || '', email: c.email, adr: c.adresse || '', ville: [c.cp, c.ville].filter(Boolean).join(' '), type: c.type === 'pro' ? 'pro' : 'particulier', siret: c.siret || '', tvaIntra: c.tva || '', vehs: [], documents: [] });
    else if (cl && !String(cl.email || '').trim()) cl.email = c.email; // ses factures le retrouvent par e-mail
    saveClients(clients);
    if (j.invite === false) toast('L\'invitation n\'est pas partie', 'attention', { detail: 'Renvoyez-la depuis la fiche du compte.' });
    else toast(neuf ? 'Client et compte créés' : 'Compte créé', 'ok', { detail: corps.inviter ? 'Invitation envoyée à ' + c.email : '' });
    if (_ccMode === 'demande') ccDemandeForm(c.id);
    else { fermerFenetre('cc-fen'); ouvrirCompte(c.id); }
  } catch (e) { $('cc-err').textContent = messageErreur(e); $('cc-save').disabled = false; }
}

// ── Dossier saisi par l'atelier : même dossier que /reparation/demande ──
function ccBoitier() { return window.REPARATION ? window.REPARATION.trouver($('cd-boitier').value) : null; }
function ccDemandeForm(id) {
  var c = ccCompte(id), REP = window.REPARATION;
  if (!c || !REP) { toast('Le catalogue des boîtiers n\'est pas chargé', 'erreur', { detail: 'Rechargez la page.' }); return; }
  _ccMode = 'demande';
  _ccDem = { compte: c, vehs: vehsDe(ccClientDuCompte(c)) };
  var champ = function(k, label, attrs) { return '<div class="fr"><label for="cd-' + k + '">' + label + '</label><input id="cd-' + k + '" autocomplete="off"' + (attrs || '') + '/></div>'; };
  var options = Object.keys(REP.CATEGORIES).map(function(k) {
    var l = REP.BOITIERS.filter(function(b) { return b.categorie === k; });
    return l.length ? '<optgroup label="' + escHtml(REP.CATEGORIES[k].nom) + '">' + l.map(function(b) { return '<option value="' + escHtml(b.slug) + '">' + escHtml(b.nom) + '</option>'; }).join('') + '</optgroup>' : '';
  }).join('');
  ouvrirFenetre({ id: 'cc-fen', classe: 'fen-l', saisie: true, titre: 'Nouveau dossier de réparation', sous: escHtml(ccNom(c)) + (c.type === 'pro' ? ' · tarif pro' : ''),
    html: '<h3 class="fen-st">Boîtier</h3><div class="fr2"><div class="fr"><label for="cd-boitier">Boîtier à réparer</label><select id="cd-boitier" onchange="ccBoitierChange()"><option value="">Choisir…</option>' + options + '<option value="autre">Autre boîtier, à identifier</option></select></div>' + champ('ref', 'Référence sur l\'étiquette <span class="fr-opt">facultatif</span>', ' maxlength="80"') + '</div><p class="fr-aide" id="cd-prix" hidden></p>'
      + '<h3 class="fen-st">Véhicule</h3>' + (_ccDem.vehs.length ? '<div class="fr"><label for="cd-veh">Véhicule du carnet</label><select id="cd-veh" onchange="ccVehChange()">' + _ccDem.vehs.map(function(v, i) { return '<option value="' + i + '">' + escHtml([nomVeh(v), v.vim].filter(Boolean).join(' · ') || 'Véhicule ' + (i + 1)) + '</option>'; }).join('') + '<option value="">Autre véhicule</option></select></div>' : '')
      + '<div class="fr3">' + champ('marque', 'Marque', ' maxlength="60"') + champ('modele', 'Modèle', ' maxlength="80"') + champ('moteur', 'Motorisation', ' maxlength="60"') + '</div>'
      + '<div class="fr3">' + champ('annee', 'Année', ' maxlength="10" inputmode="numeric"') + champ('immat', 'Plaque', ' maxlength="20"') + champ('vin', 'VIN', ' maxlength="17" autocapitalize="characters"') + '</div>'
      + '<h3 class="fen-st">Panne</h3><fieldset class="coches" id="cd-sympt" hidden></fieldset><div class="fr"><label for="cd-symptomes">Description</label><textarea id="cd-symptomes" rows="3" maxlength="1500"></textarea></div>'
      + '<div class="fr2">' + champ('codes', 'Codes défaut', ' maxlength="300"') + '<div class="fr"><label for="cd-permanente">La panne est</label><select id="cd-permanente"><option value="">Non précisé</option><option value="oui">Permanente</option><option value="non">Intermittente</option></select></div></div>'
      + '<h3 class="fen-st">Prise en charge</h3><div class="fr"><label for="cd-envoi">Le boîtier voyage</label><select id="cd-envoi"><option value="atelier">Dépôt et retrait à l\'atelier</option><option value="postal">Par colis</option></select></div>'
      + '<label class="case"><input type="checkbox" id="cd-recu"/><span>Le boîtier est déjà à l\'atelier</span></label><label class="case"><input type="checkbox" id="cd-prevenir" checked/><span>Envoyer le récapitulatif et les consignes au client</span></label><p class="etat ko" id="cc-err" role="alert"></p>',
    pied: '<button type="button" class="btn-s" onclick="ccNouveau(\'demande\')">Autre client</button><button type="button" class="btn-p" id="cc-save" onclick="ccDemandeCreer()">Créer le dossier</button>' });
  if (_ccDem.vehs.length) ccVehChange();
  $('cd-boitier').focus();
}

function ccVehChange() {
  var i = $('cd-veh').value, v = (i !== '' && _ccDem.vehs[+i]) || {};
  $('cd-marque').value = v.vm || '';
  $('cd-modele').value = v.vmo || '';
  $('cd-moteur').value = v.vmot || '';
  $('cd-annee').value = v.van || '';
  $('cd-immat').value = String(v.vim || '').toUpperCase();
}
function ccBoitierChange() {
  var b = ccBoitier(), p = b && window.REPARATION.tarif(b, _ccDem.compte.type === 'pro' ? 'pro' : 'part'), l = (b && b.symptomes) || [];
  $('cd-prix').hidden = !$('cd-boitier').value;
  $('cd-prix').innerHTML = p ? (p.aPartirDe ? 'À partir de ' : 'Forfait ') + '<b>' + (p.affiche === 'ht' ? fmt(p.ht) + ' HT' : fmt(p.ttc) + ' TTC') + '</b>, modifiable dans le devis.' : 'Prix à fixer dans le devis.';
  $('cd-sympt').hidden = !l.length;
  $('cd-sympt').innerHTML = '<legend class="lib">Symptômes constatés</legend>' + l.map(function(s) { return '<label class="case"><input type="checkbox" value="' + escHtml(s) + '"/><span>' + escHtml(s) + '</span></label>'; }).join('');
}

async function ccDemandeCreer() {
  var dem = _ccDem, val = function(k) { return $('cd-' + k).value.trim(); };
  var manque = !val('boitier') ? ['boitier', 'Choisissez le boîtier.'] : !val('marque') ? ['marque', 'Indiquez la marque du véhicule.'] : !val('modele') ? ['modele', 'Indiquez le modèle du véhicule.'] : null;
  $('cc-err').textContent = manque ? manque[1] : '';
  if (manque) { $('cd-' + manque[0]).focus(); return; }
  var prevenir = $('cd-prevenir').checked;
  $('cc-save').disabled = true;
  try {
    var j = await comptesApi({
      action: 'demande', id: dem.compte.id, boitier: val('boitier'), ref: val('ref'),
      vehicule: { marque: val('marque'), modele: val('modele'), annee: val('annee'), moteur: val('moteur'), immat: val('immat'), vin: val('vin') },
      symptomesCoches: Array.prototype.map.call(document.querySelectorAll('#cd-sympt input:checked'), function(i) { return i.value; }),
      symptomes: val('symptomes'), codes: val('codes'), permanente: val('permanente'), envoi: val('envoi'), dejaRecu: $('cd-recu').checked, prevenir: prevenir, page: '/gestion'
    });
    _ccDem.pdf = j.pdf;
    _ccDem.dossier = j.dossier;
    ouvrirFenetre({ id: 'cc-fen', classe: 'fen-s1', titre: 'Dossier ' + escHtml(j.dossier) + ' créé',
      html: '<p>' + (!prevenir ? 'Le client n\'a pas été prévenu.' : j.clientNotified ? 'Le récapitulatif est parti à ' + escHtml(dem.compte.email) + '.' : '<span class="etat ko">L\'e-mail au client n\'est pas parti : remettez-lui la fiche.</span>') + '</p>',
      pied: (j.pdf ? '<button type="button" class="btn-s" onclick="ouvrirPdfBase64(_ccDem.pdf,\'prise-en-charge-\'+_ccDem.dossier+\'.pdf\')">' + icone('printer') + '<span>Fiche à imprimer</span></button>' : '') + '<button type="button" class="btn-p" onclick="fermerFenetre(\'cc-fen\');ouvrirDossierNeuf(\'leads:' + escHtml(j.id) + '\')">Ouvrir le dossier</button>' });
  } catch (e) { $('cc-err').textContent = messageErreur(e); $('cc-save').disabled = false; }
}
// Le dossier vient d'être créé côté serveur : il arrive par l'écoute en direct
function ouvrirDossierNeuf(ref, essai) {
  if (trouverDemande(ref) || essai > 25) ouvrirDossier(ref);
  else setTimeout(function() { ouvrirDossierNeuf(ref, (essai || 0) + 1); }, 200);
}

// ── 7. BOUTIQUE ───────────────────────────────────────────────────────
// Commandes de /boutique : demandes `source: 'boutique'`, à part des réparations.
// Stock, prix d'achat et comptes à 30 jours vivent dans config/boutique.
var _btqConfig = null; // { stock, achat, comptes30j }, suivi en direct (ecouterDemandes)
var _boutique = { vue: 'commandes', filtre: 'cours', q: '', periode: 'mois' };
var BTQ_COLONNES = [['À préparer', 'preparer'], ['Original attendu', 'original'], ['Clonage', 'clonage'], ['À remettre', 'rendre'], ['Retours', 'retour']];
var BTQ_SAV_STATUTS = { demandee: 'Demandé, à examiner', acceptee: 'Accepté, colis attendu', recu: 'Reçu à l\'atelier', refusee: 'Refusé', close: 'Clos' };
var BTQ_SAV_MOTIFS = { retractation: 'Rétractation', defaut: 'Défectueux (garantie)', erreur: 'Ne correspond pas à la commande', autre: 'Autre' };
var BTQ_MAILS = { recue: 'Original reçu', preparation: 'Prête à retirer', prete: 'Clone prêt, à payer', expediee: 'Expédiée, avec le suivi' };

function commandesBoutique() { return _demandes.filter(estBoutique); }
function btqSavOuvert(d) { var s = (d.reparation || {}).sav; return !!s && ['demandee', 'acceptee', 'recu'].indexOf(s.statut) >= 0; }
function btqPlace(d) {
  var e = repEtape(d), clonage = btqInfo(d).option === 'clonage';
  if (btqSavOuvert(d)) return 'retour';
  return e === 'attente_paiement' ? 'abandon' : e === 'expediee' || e === 'annulee' ? 'fini' : e === 'payee' ? (clonage ? 'original' : 'preparer') : e === 'recue' || e === 'clonage' ? 'clonage' : 'rendre';
}

// Écrit un réglage de config/boutique. Seule la valeur changée part : envoyer
// { stock: {} } effacerait le stock de toutes les autres références.
function majConfigBoutique(champ, cle, valeur) {
  var maj = {};
  maj[champ] = {};
  maj[champ][cle] = valeur == null ? firebase.firestore.FieldValue.delete() : valeur;
  return db.collection('config').doc('boutique').set(maj, { merge: true }).catch(function(e) {
    toast('Le réglage n\'a pas été enregistré', 'erreur', { detail: messageErreur(e) });
    rafraichir();
  });
}

// Un champ en cours de saisie n'est jamais redessiné : l'écran se met à jour à sa sortie
function saisieDans(el) {
  var a = document.activeElement;
  if (!a || !el.contains(a) || !/^(INPUT|TEXTAREA)$/.test(a.tagName) || a.type === 'checkbox') return false;
  a.addEventListener('blur', rafraichir, { once: true });
  return true;
}

function ouvrirBoutique() {
  $('btq-outils').innerHTML = _boutique.vue === 'commandes' ? '<div class="barre-outils">' + champRecherche('btq-q', _boutique.q, 'Client, n° de commande, référence…', 'chercherCommandes') + boutonsForme() + '</div><div id="btq-filtres"></div>' : '';
  $('btq-body').innerHTML = '';
  if (_boutique.vue === 'pros' && !_comptesCharge) chargerComptes();
  paintBoutique();
}
function chercherCommandes(q) { _boutique.q = q; paintBoutique(); }
function filtrerCommandes(f) { _boutique.filtre = f; paintBoutique(); }

function paintBoutique() {
  var el = $('btq-body'), v = _boutique.vue;
  if (v !== 'commandes') {
    if (saisieDans(el)) return;
    if (!_btqConfig || !window.BOUTIQUE) { el.innerHTML = '<p class="vide">Chargement…</p>'; return; }
    if (v === 'stock') paintStockBoutique(el); else if (v === 'pros') paintProsBoutique(el); else paintBordBoutique(el);
    return;
  }
  var tous = commandesBoutique(), q = _boutique.q.trim(), f = _boutique.filtre;
  if (_demandesEtat !== 'ok' && !tous.length) { el.innerHTML = _demandesEtat === 'erreur' ? vide('alert', 'Commandes indisponibles', 'Vérifiez la connexion : l\'écran se mettra à jour tout seul.') : '<p class="vide">Chargement…</p>'; return; }
  var dans = { cours: function(d) { var p = btqPlace(d); return p !== 'fini' && p !== 'abandon'; }, finies: function(d) { return btqPlace(d) === 'fini'; }, abandon: function(d) { return btqPlace(d) === 'abandon'; } };
  var n = function(k) { return tous.filter(dans[k]).length; };
  $('btq-filtres').innerHTML = filtres([['cours', 'En cours', n('cours')], ['finies', 'Terminées', n('finies')], ['abandon', 'Paiement abandonné', n('abandon')]], q ? '' : f, 'filtrerCommandes');
  var ok = chercheur(q), l = q ? tous.filter(function(d) { return ok(texteDossier(d)); }) : tous.filter(dans[f]);
  el.innerHTML = !l.length ? (q ? vide('search', 'Aucune commande trouvée') : f === 'cours' ? vide('check', 'Aucune commande en cours', tous.length ? '' : 'Les commandes passées sur le site arrivent ici.') : vide('bag', 'Rien ici'))
    : !q && f === 'cours' ? (formeDossiers() === 'colonnes' ? colonnes(BTQ_COLONNES, l, function(d, c) { return btqPlace(d) === c; }) : listeUrgence(l))
    : (!q && f === 'abandon' ? '<p class="tab-intro">Le client n\'est pas allé au bout du paiement : rien n\'a été encaissé ni facturé, et le stock n\'a pas bougé.</p>' : '') + listeDossiers(l);
}

// ── Stock ──
function btqEpuises() { return _btqConfig ? Object.keys(_btqConfig.stock).filter(function(k) { return _btqConfig.stock[k] === 0; }).length : 0; }

function paintStockBoutique(el) {
  el.innerHTML = '<p class="tab-intro">Chaque commande payée retire 1 toute seule. <b>Case vide</b> : quantité non suivie, toujours commandable. <b>0</b> : la fiche du site affiche « Épuisé » et refuse la commande.</p>'
    + '<div class="ligs">' + BOUTIQUE.PRODUITS.map(function(p) {
      var q = _btqConfig.stock[p.slug], slug = escHtml(p.slug), nom = escHtml(p.marque + ' ' + p.famille);
      return '<div class="lig lig-stock"><img src="' + escHtml(p.image) + '-600.webp" alt="" loading="lazy" width="52" height="52"/>'
        + '<div class="lig-qui"><div class="lig-t">' + nom + '</div><div class="lig-s">Dans l\'état ' + fmt(p.prixEtat) + ' · vierge ' + fmt(p.prixVierge) + ' · <a href="/boutique/' + slug + '" target="_blank" rel="noopener">voir la fiche</a></div></div>'
        + '<span class="st ' + (q == null ? 'st-off' : q === 0 ? 'st-ko' : 'st-ok') + '">' + (q == null ? 'Non suivi' : q === 0 ? 'Épuisé' : 'En stock') + '</span>'
        + '<div class="pas"><button type="button" class="ibtn ibtn-b" aria-label="Retirer un ' + nom + '"' + (q ? '' : ' disabled') + ' onclick="stockBoutiquePas(\'' + slug + '\',-1)">' + icone('minus') + '</button>'
        + '<input type="number" min="0" step="1" inputmode="numeric" placeholder="–" aria-label="Quantité de ' + nom + '" value="' + (q == null ? '' : Number(q)) + '" onchange="majStockBoutique(\'' + slug + '\',this.value)"/>'
        + '<button type="button" class="ibtn ibtn-b" aria-label="Ajouter un ' + nom + '" onclick="stockBoutiquePas(\'' + slug + '\',1)">' + icone('plus') + '</button></div></div>';
    }).join('') + '</div>';
}
function majStockBoutique(slug, val) { var v = String(val).trim(); majConfigBoutique('stock', slug, v === '' ? null : Math.max(0, parseInt(v, 10) || 0)); }
// Ajouté ou retiré côté serveur : une vente payée au même moment n'est pas perdue
function stockBoutiquePas(slug, delta) { majConfigBoutique('stock', slug, firebase.firestore.FieldValue.increment(delta)); }

// ── Comptes pro : paiement à 30 jours ──
// comptes30j = { <compteId>: { plafondHT, depuis, societe } }, lu par la fonction
// `reparation` à la commande. compteId = sha256(e-mail)[0..32], comme dans compte.js.
var _compteIds = {};
function idComptePro(d) {
  if (d.compteId) return Promise.resolve(d.compteId);
  var email = String((d.pro && d.pro.email) || d.email || '').trim().toLowerCase();
  if (!email || !window.crypto || !crypto.subtle) return Promise.resolve('');
  if (_compteIds[email]) return Promise.resolve(_compteIds[email]);
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)).then(function(h) {
    return (_compteIds[email] = Array.prototype.map.call(new Uint8Array(h), function(b) { return ('0' + b.toString(16)).slice(-2); }).join('').slice(0, 32));
  });
}

function btqFacture(b) { return b && b.factureId ? lecture('docs').find(function(x) { return String(x.id) === String(b.factureId); }) || null : null; }
function btqReglement30j(b) {
  var f = btqFacture(b);
  if (!f) return 'À 30 jours, facture introuvable';
  var reste = docResteDu(f);
  return 'À 30 jours, facture ' + (f.num || '') + ' : ' + (reste > 0.005 ? 'reste ' + fmt(reste) + ' TTC, échéance ' + fmtDate(f.ech) + (f.ech < today() ? ' (en retard)' : '') : 'réglée');
}
// Reste dû (ramené au HT) des factures à 30 jours d'un compte
function btqEncoursHT(compteId) {
  return commandesBoutique().reduce(function(t, d) {
    var b = btqInfo(d), f = b.paiementMode === '30j' && d.reparation.compteId === compteId && btqFacture(b);
    return t + (f && f.statut !== 'annulé' ? docResteDu(f) / 1.2 : 0);
  }, 0);
}
function btqRetards30j() {
  return commandesBoutique().filter(function(d) { var b = btqInfo(d), f = b.paiementMode === '30j' && btqFacture(b); return f && f.statut !== 'annulé' && f.ech < today() && docResteDu(f) > 0.005; }).length;
}

function paintProsBoutique(el) {
  if (!comptesPrets(el)) return;
  var pros = _comptes.filter(function(c) { return c.type === 'pro'; }), defaut = BOUTIQUE.CONFIG.PLAFOND_ENCOURS_HT || 1500;
  if (!pros.length) { el.innerHTML = vide('building', 'Aucun compte pro', 'Les garages ouvrent leur compte depuis le site.'); return; }
  el.innerHTML = '<p class="tab-intro">Tous les comptes pro ont le tarif revendeur (' + BOUTIQUE.CONFIG.REMISE_PRO + ' % de remise sur le HT). Un garage de confiance peut en plus commander sur facture, payable à 30 jours, tant que ses factures non réglées restent sous le plafond.</p>'
    + '<div class="ligs">' + pros.map(function(c) {
      var id = escHtml(c.id), r = _btqConfig.comptes30j[c.id], nom = ccNom(c), enc = r ? btqEncoursHT(c.id) : 0, plafond = r && r.plafondHT > 0 ? r.plafondHT : defaut;
      return '<div class="lig lig-pro30" data-societe="' + escHtml(nom) + '"><div class="lig-qui"><div class="lig-t">' + escHtml(nom) + '</div><div class="lig-s">' + escHtml([c.prenom + ' ' + c.nom, c.ville, c.siret && 'SIRET ' + c.siret].filter(Boolean).join(' · ')) + '</div></div>'
        + '<div class="lig-etat">' + (r ? '<span class="st ' + (enc > plafond ? 'st-ko">Plafond dépassé' : 'st-ok">30 jours') + '</span><div class="lig-s">' + fmt(enc) + ' HT en cours</div>' : '<span class="st st-off">Carte uniquement</span>') + '</div>'
        + '<label class="pro30-p"' + (r ? '' : ' hidden') + '>Plafond HT <input type="number" min="0" step="100" inputmode="numeric" value="' + plafond + '" onchange="majPro30j(\'' + id + '\',this.value,this)"/></label>'
        + '<label class="tgl"><input type="checkbox"' + (r ? ' checked' : '') + ' aria-label="Paiement à 30 jours pour ' + escHtml(nom) + '" onchange="majPro30j(\'' + id + '\',this.checked?' + plafond + ':null,this)"/><span></span></label></div>';
    }).join('') + '</div>';
}
function majPro30j(id, plafond, champ) {
  var avant = _btqConfig.comptes30j[id];
  majConfigBoutique('comptes30j', id, plafond == null ? null : { plafondHT: Math.max(0, parseInt(plafond, 10) || 0), societe: champ.closest('[data-societe]').dataset.societe, depuis: (avant && avant.depuis) || new Date().toISOString() });
}

// ── Chiffres : ventes, marge par référence, délais ──
function btqDebutPeriode(p, now) {
  now = now || new Date();
  var y = now.getFullYear(), m = now.getMonth();
  var d = p === 'mois' ? new Date(y, m, 1) : p === 'trim' ? new Date(y, m - 2, 1) : p === 'an' ? new Date(y, m - 11, 1) : p === 'annee' ? new Date(y, 0, 1) : null;
  return d ? d.toISOString() : '';
}
// Date d'une étape (première fois qu'elle est atteinte) ; « payée » retombe sur payeLe
function btqDateEtape(d, k, derniere) {
  var l = (d.etapes || []).filter(function(e) { return e && e.etape === k && e.at; }).map(function(e) { return e.at; }).sort();
  if (!l.length && k === 'payee') return btqInfo(d).payeLe || null;
  return l.length ? (derniere ? l[l.length - 1] : l[0]) : null;
}
function btqDelai(d, de, a) {
  var t0 = btqDateEtape(d, de), t1 = btqDateEtape(d, a, true);
  if (!t0 || !t1) return null;
  var j = (new Date(t1) - new Date(t0)) / 86400000;
  return j >= 0 ? j : null;
}

// Calcul pur : cmds = commandes normalisées, docs = documents de la gestion,
// achat = { slug: prix d'achat }, debut = date ISO ('' : depuis toujours).
function statsBoutique(cmds, docs, achat, debut) {
  var TVA = 1.2;
  var r2 = function(n) { return Math.round(n * 100) / 100; };
  var dansPeriode = function(iso) { return !!iso && (!debut || String(iso) >= debut); };
  var payees = cmds.filter(function(d) { var b = btqInfo(d); return b.paiement && dansPeriode(b.payeLe); });
  var annulees = payees.filter(function(d) { return repEtape(d) === 'annulee'; });
  var ventes = payees.filter(function(d) { return repEtape(d) !== 'annulee'; });
  var creees = cmds.filter(function(d) { return d.quand && dansPeriode(d.quand.toISOString ? d.quand.toISOString() : d.quand); });
  var abandons = creees.filter(function(d) { return repEtape(d) === 'attente_paiement'; }).length;

  // Factures de clonage : celles liées à la commande, hors facture du calculateur
  var clonageDe = function(d) {
    var ref = 'leads:' + d.id;
    return (docs || []).filter(function(f) { return f.type === 'facture' && f.demandeRef === ref && f.source !== 'boutique' && f.statut !== 'annulé'; });
  };

  var parRef = {};
  var tot = { ttc: 0, ht: 0, clonageHT: 0, clonageTTC: 0, cout: 0, margeHT: 0, htAvecAchat: 0, sansAchat: 0, n: ventes.length };
  ventes.forEach(function(d) {
    var b = btqInfo(d), prix = b.prix || {};
    var calcTTC = Number(prix.calculateur) || 0, livTTC = Number(prix.livraison) || 0;
    var encTTC = Number(b.paiement.montant) || (calcTTC + livTTC);
    var clTTC = 0, clHT = 0;
    clonageDe(d).forEach(function(f) {
      var enc = docRecu(f);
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
  var refs = Object.keys(parRef).map(function(k) {
    var x = parRef[k];
    ['ttc', 'ht', 'clonageHT', 'cout', 'marge'].forEach(function(c) { x[c] = r2(x[c]); });
    x.tauxMarge = x.achat != null && x.ht ? x.marge / x.ht : null;
    return x;
  }).sort(function(a, b) { return b.ht - a.ht; });
  ['ttc', 'ht', 'clonageHT', 'clonageTTC', 'cout', 'margeHT', 'htAvecAchat'].forEach(function(c) { tot[c] = r2(tot[c]); });
  tot.tauxMarge = tot.htAvecAchat ? tot.margeHT / tot.htAvecAchat : null;
  tot.panier = ventes.length ? r2(tot.ttc / ventes.length) : 0;

  // Délais moyens (jours calendaires), sur les commandes payées de la période
  var moy = function(liste, de, a) {
    var v = liste.map(function(d) { return btqDelai(d, de, a); }).filter(function(j) { return j != null; });
    return { n: v.length, j: moyenne(v) };
  };
  var simples = ventes.filter(function(d) { return btqInfo(d).option !== 'clonage'; });
  var clonages = ventes.filter(function(d) { return btqInfo(d).option === 'clonage'; });
  var delais = [
    { t: 'Dans l\'état ou vierge : du paiement à l\'expédition', s: 'Annoncé : 48 h ouvrées', v: moy(simples, 'payee', 'expediee') },
    { t: 'Clonage : du paiement à l\'original reçu', s: 'Dépend du client', v: moy(clonages, 'payee', 'recue') },
    { t: 'Clonage : de l\'original reçu au clone prêt', s: 'Annoncé : 24 à 48 h ouvrées', v: moy(clonages, 'recue', 'prete') },
    { t: 'Clonage : du clone prêt à l\'expédition', s: 'Attente du règlement comprise', v: moy(clonages, 'prete', 'expediee') },
    { t: 'Clonage : du paiement à l\'expédition', s: 'Délai total vu par le client', v: moy(clonages, 'payee', 'expediee') }
  ];
  return { tot: tot, refs: refs, delais: delais, annulees: annulees.length, abandons: abandons, creees: creees.length };
}

function choisirBtqPeriode(p) { _boutique.periode = p; paintBoutique(); }
function paintBordBoutique(el) {
  var achat = _btqConfig.achat, s = statsBoutique(commandesBoutique(), lecture('docs'), achat, btqDebutPeriode(_boutique.periode)), t = s.tot;
  var pct = function(x) { return x == null ? '—' : Math.round(x * 100) + ' %'; };
  // Toutes les références du catalogue, vendues ou non : le prix d'achat se saisit dès la réception
  var vendues = {};
  s.refs.forEach(function(x) { vendues[x.slug] = x; });
  var l = BOUTIQUE.PRODUITS.map(function(p) {
    var nom = p.marque + ' ' + p.famille;
    return vendues[p.slug] ? Object.assign(vendues[p.slug], { nom: nom }) : { slug: p.slug, nom: nom, n: 0, ht: 0, achat: achat[p.slug] != null ? Number(achat[p.slug]) : null, cout: 0, marge: 0, tauxMarge: null };
  });
  s.refs.forEach(function(x) { if (l.indexOf(x) < 0) l.push(x); });
  l.sort(function(a, b) { return b.ht - a.ht || a.nom.localeCompare(b.nom); });
  el.innerHTML = filtres([['mois', 'Ce mois-ci'], ['trim', '3 mois'], ['an', '12 mois'], ['annee', String(new Date().getFullYear())], ['tout', 'Depuis le début']], _boutique.periode, 'choisirBtqPeriode')
    + '<div class="kpis">' + kpi('Encaissé HT', fmtRond(t.ht), fmtRond(t.ttc) + ' TTC, clonages compris')
    + kpi('Marge HT', t.htAvecAchat ? fmtRond(t.margeHT) : '—', (t.htAvecAchat ? pct(t.tauxMarge) : 'Saisissez vos prix d\'achat') + (t.sansAchat && t.htAvecAchat ? ' · ' + pluriel(t.sansAchat, 'vente') + ' sans prix d\'achat' : ''), t.sansAchat ? 'is-warn' : '')
    + kpi('Ventes', t.n, 'panier moyen ' + fmtRond(t.panier) + ' TTC' + (s.annulees ? ' · ' + pluriel(s.annulees, 'annulée') : ''))
    + kpi('Paiements abandonnés', s.creees ? Math.round(s.abandons / s.creees * 100) + ' %' : '—', s.abandons + ' sur ' + pluriel(s.creees, 'commande')) + '</div>'
    + '<h2 class="titre-2">Marge par référence</h2><p class="tab-intro">Le prix d\'achat est ce que vous coûte en moyenne un calculateur, port compris. Les frais d\'envoi au client ne sont pas déduits.</p>'
    + '<div class="tbl"><table><thead><tr><th>Référence</th><th class="n">Vendus</th><th class="n">Encaissé HT</th><th class="n">Prix d\'achat</th><th class="n">Marge HT</th><th class="n">Taux</th></tr></thead><tbody>'
    + l.map(function(x) {
      var detail = [x.etat && pluriel(x.etat, 'dans l\'état', 'dans l\'état'), x.clonage && pluriel(x.clonage, 'clonage'), x.vierge && pluriel(x.vierge, 'vierge')].filter(Boolean).join(', '), calc = x.n && x.achat != null;
      return '<tr' + (x.n ? '' : ' class="is-off"') + '><td>' + escHtml(x.nom) + (detail ? '<div class="lig-s">' + detail + '</div>' : '') + '</td><td class="n">' + x.n + '</td><td class="n">' + (x.n ? fmt(x.ht) : '—') + '</td>'
        + '<td class="n"><input type="number" min="0" step="1" inputmode="decimal" placeholder="–" aria-label="Prix d\'achat de ' + escHtml(x.nom) + '" value="' + (x.achat == null ? '' : x.achat) + '" onchange="majAchatBoutique(\'' + escHtml(x.slug) + '\',this.value)"/></td>'
        + '<td class="n"' + (calc && x.marge < 0 ? ' data-ko' : '') + '>' + (calc ? fmt(x.marge) : '—') + '</td><td class="n">' + (calc ? pct(x.tauxMarge) : '—') + '</td></tr>';
    }).join('') + '</tbody><tfoot><tr><td>Total</td><td class="n">' + t.n + '</td><td class="n">' + fmt(t.ht) + '</td><td></td><td class="n">' + (t.htAvecAchat ? fmt(t.margeHT) : '—') + '</td><td class="n">' + pct(t.tauxMarge) + '</td></tr></tfoot></table></div>'
    + '<h2 class="titre-2">Délais moyens</h2><div class="tbl"><table><thead><tr><th>Étape</th><th class="n">Délai</th><th class="n">Commandes</th></tr></thead><tbody>'
    + s.delais.map(function(x) { return '<tr' + (x.v.n ? '' : ' class="is-off"') + '><td>' + escHtml(x.t) + '<div class="lig-s">' + escHtml(x.s) + '</div></td><td class="n">' + fmtJours(x.v.j) + '</td><td class="n">' + x.v.n + '</td></tr>'; }).join('') + '</tbody></table></div>';
}
function majAchatBoutique(slug, val) { var v = String(val).trim().replace(',', '.'); majConfigBoutique('achat', slug, v === '' ? null : Math.max(0, Math.round((parseFloat(v) || 0) * 100) / 100)); }

// ── E-mails d'une commande et retours sous garantie ──
// Le serveur (fonction `livraison`, _lib/mails-boutique.js) choisit l'e-mail selon l'étape
async function btqNotifier(ref, force) {
  var d = trouverDemande(ref);
  if (!d) return;
  try {
    var j = await livraisonApi({ action: 'notifier', ref: ref, force: !!force });
    if (j.envoye) toast('E-mail envoyé au client', 'ok', { detail: (BTQ_MAILS[j.etape] || repLibelle(j.etape, d)) + ', à ' + d.email });
    else if (j.raison === 'desactive') toast('Le client n\'a pas été prévenu', 'attention', { detail: 'Cet e-mail est coupé dans E-mails › Automatiques.' });
    else if (j.raison === 'facture-clonage') toast('L\'e-mail « clone prêt » attend la facture du clonage', 'attention', { detail: j.message, action: { texte: 'Facturer', fn: function() { facturerDossier(ref); } } });
    else if (force) toast(j.raison === 'sans-email' ? 'Cette étape n\'envoie pas d\'e-mail au client' : j.raison === 'sans-adresse' ? 'Pas d\'adresse e-mail sur la commande' : 'E-mail non envoyé', 'attention');
  } catch (e) { toast('Le client n\'a pas été prévenu', 'erreur', { detail: messageErreur(e) }); }
}

function btqBlocSav(d, ref) {
  var r = d.reparation, s = r.sav, x = escHtml(ref);
  if (!s) return '';
  var c = s.colis || {}, le = function(iso) { return iso ? dateHeure(iso) : ''; }, b = function(texte, clic, fort) { return '<button type="button" class="' + (fort ? 'btn-p' : 'btn-s') + ' btn-sm" onclick="' + clic + '">' + texte + '</button>'; };
  var actions = s.statut === 'demandee' ? b('Accepter et envoyer l\'étiquette', 'etiquetteSendcloud(\'' + x + '\',\'sav\')', true) + b('Accepter sans étiquette', 'btqSav(\'' + x + '\',\'acceptee\')') + b('Refuser', 'btqSav(\'' + x + '\',\'refusee\')')
    : s.statut === 'acceptee' ? b('Retour reçu', 'btqSav(\'' + x + '\',\'recu\')', true) + (c.parcelId ? b('Étiquette retour', 'btqPdfRetour(\'' + x + '\')') + (c.suiviUrl ? '<a class="btn-s btn-sm" href="' + escHtml(c.suiviUrl) + '" target="_blank" rel="noopener">Suivre le colis</a>' : '') : b('Créer une étiquette', 'etiquetteSendcloud(\'' + x + '\',\'sav\')'))
    : s.statut === 'recu' ? b('Clore le retour', 'btqSav(\'' + x + '\',\'close\')', true) : '';
  return '<section class="pan-s sav is-' + escHtml(s.statut) + '"><h3 class="pan-h">Retour : ' + escHtml((BTQ_SAV_STATUTS[s.statut] || s.statut).toLowerCase()) + '</h3>' + infosDl([
    ['Motif', BTQ_SAV_MOTIFS[s.motif] || s.motif], ['Demandé', le(s.demandeLe)], s.motif === 'retractation' && s.demandeLe && ['À rembourser avant', limiteRemboursement(s.demandeLe) + ', ou au retour de la pièce'], ['Message', s.message], r.profil === 'pro' && ['Profil', 'Pro : pas de rétractation, garantie commerciale seulement'],
    ['Votre message', s.note], ['Résolution', s.resolution], c.parcelId && ['Colis', [c.transporteur, s.suivi, c.statut].filter(Boolean).join(' · ')]
  ]) + (actions ? '<div class="ligne-b">' + actions + '</div>' : '') + '</section>';
}

async function btqSav(ref, statut) {
  var d = trouverDemande(ref), corps = { action: 'sav', ref: ref, statut: statut };
  if (!d) return;
  if (statut === 'refusee') {
    corps.note = await saisir('Refuser le retour', { type: 'textarea', libelle: 'Motif, envoyé au client', ok: 'Refuser', danger: true });
    if (corps.note === null) return;
  } else if (statut === 'acceptee') {
    corps.note = await saisir('Accepter sans étiquette', { type: 'textarea', lignes: 5, libelle: 'Message au client', ok: 'Accepter', selection: false, facultatif: true, valeur: 'Vous pouvez déposer le calculateur à l\'atelier de Biarritz ou nous l\'envoyer en envoi suivi, avec le numéro de commande dans le colis.' });
    if (corps.note === null) return;
  } else if (statut === 'recu') {
    if (!await confirmer('Retour reçu à l\'atelier ?', { texte: 'Le client est prévenu par e-mail.', ok: 'Retour reçu' })) return;
  } else if (statut === 'close') {
    var v = await saisirChamps('Clore le retour', { ok: 'Clore', champs: [{ cle: 'resolution', libelle: 'Résolution', placeholder: 'Remboursé, échangé, réparé, renvoyé…' }, { cle: 'note', libelle: 'Message au client', type: 'textarea', lignes: 3, facultatif: true }], verifier: function(x) { return x.resolution ? '' : 'Indiquez comment le retour s\'est terminé.'; } });
    if (!v) return;
    corps.resolution = v.resolution;
    corps.note = v.note || 'Résolution : ' + v.resolution + '.';
  }
  try {
    var j = await livraisonApi(corps);
    toast('Retour : ' + BTQ_SAV_STATUTS[statut].toLowerCase(), j.mail ? 'ok' : 'attention', { detail: j.mail ? 'Le client est prévenu par e-mail.' : 'L\'e-mail au client n\'est pas parti.' });
  } catch (e) { toast('Le retour n\'a pas été mis à jour', 'erreur', { detail: messageErreur(e) }); }
}
async function btqPdfRetour(ref) {
  var d = trouverDemande(ref);
  try { var j = await livraisonApi({ action: 'pdf', ref: ref, sens: 'sav' }); ouvrirPdfBase64(j.pdf, 'retour-' + ((d && d.dossier) || 'etiquette') + '.pdf'); }
  catch (e) { toast('Étiquette indisponible', 'erreur', { detail: messageErreur(e) }); }
}

// ── 8. CLIENTS ────────────────────────────────────────────────────────
// À qui est ce document, ce dossier, ce rendez-vous ? Lien direct, sinon même nom,
// téléphone ou e-mail : la règle de clientDuDoc(), mais en une passe sur tout l'historique.
function indexClients() {
  var x = { id: {}, nom: {}, tel: {}, mail: {} };
  var noter = function(o, cle, c) { if (cle && !o[cle]) o[cle] = c; };
  lecture('clients').forEach(function(c) {
    noter(x.id, c.id, c);
    noter(x.nom, normQs(c.nom).trim(), c);
    noter(x.tel, chiffresTel(c.tel), c);
    noter(x.mail, normQs(c.email).trim(), c);
  });
  return x;
}
function clientIndexe(id, nom, tel, mail) {
  var x = lecture('clientsPar');
  return (id && x.id[id]) || x.nom[normQs(nom).trim()] || x.tel[chiffresTel(tel)] || x.mail[normQs(mail).trim()] || null;
}
function parClient(l, trouver) {
  var o = {};
  l.forEach(function(e) { var c = trouver(e); if (c) (o[c.id] = o[c.id] || []).push(e); });
  return o;
}
function docsDuClient(cl) { return (lecture('docsParClient')[cl.id] || []).slice().sort(function(a, b) { return String(b.date || '').localeCompare(String(a.date || '')) || String(b.num || '').localeCompare(String(a.num || '')); }); }
function rdvsDuClient(cl) { return (lecture('rdvsParClient')[cl.id] || []).slice().sort(function(a, b) { return (b.date + (b.heure || '')).localeCompare(a.date + (a.heure || '')); }); }
function demandesDuClient(cl) { return (lecture('demandesParClient')[cl.id] || []).slice().sort(function(a, b) { return (b.quand || 0) - (a.quand || 0); }); }
function resteDuClient(docs) { return docs.reduce(function(s, d) { return s + (factureDue(d) && d.statut !== 'créé' ? docResteDu(d) : 0); }, 0); }

// ── Liste ──
var _carnetN = 60, _carnetQ = null;
function activiteClient(cl) {
  var auj = today(), rdvs = lecture('rdvsParClient')[cl.id] || [], docs = lecture('docsParClient')[cl.id] || [], dates = docs.map(function(d) { return d.date || ''; });
  rdvs.forEach(function(r) { if (r.date <= auj) dates.push(r.date); });
  (lecture('demandesParClient')[cl.id] || []).forEach(function(d) { if (d.quand) dates.push(jourISO(d.quand)); });
  return {
    le: dates.sort().pop() || '', du: resteDuClient(docs),
    rdv: rdvs.filter(function(r) { return r.date >= auj; }).sort(function(a, b) { return (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')); })[0] || null
  };
}
function renderCarnet() {
  var q = $('carnet-search').value.trim(), l = chercherClients(q).map(function(c) { return { c: c, a: activiteClient(c) }; }), n = l.length;
  if (q !== _carnetQ) { _carnetQ = q; _carnetN = 60; }
  if ($('carnet-tri').value !== 'nom') l.sort(function(x, y) { return (y.a.rdv ? 1 : 0) - (x.a.rdv ? 1 : 0) || y.a.le.localeCompare(x.a.le); });
  $('carnet-n').textContent = n ? pluriel(n, 'client') : '';
  $('carnet-grid').innerHTML = n ? '<div class="ligs">' + l.slice(0, _carnetN).map(ligneClient).join('') + '</div>'
      + (n > _carnetN ? '<div class="liste-pied"><button type="button" class="btn-s" onclick="_carnetN+=100;renderCarnet()">Afficher la suite</button></div>' : '')
    : q ? vide('search', 'Aucun client trouvé', 'Vérifiez l\'orthographe, ou créez la fiche.', '<button type="button" class="btn-p" onclick="nouveauClient($(\'carnet-search\').value)">Créer ce client</button>')
    : vide('users', 'Votre carnet est vide', 'Un client s\'ajoute aussi tout seul quand vous enregistrez son premier devis.', '<button type="button" class="btn-p" onclick="openAddClientModal()">Ajouter un client</button>');
}
function ligneClient(x) {
  var c = x.c, a = x.a, vehs = vehsDe(c), v = vehs[0];
  return '<div class="lig lig-client" tabindex="0" onclick="ouvrirClient(' + c.id + ')">'
    + '<div class="lig-qui"><div class="lig-t">' + escHtml(c.nom || 'Sans nom') + (c.type === 'pro' ? ' <span class="tag tag-v">Pro</span>' : '') + '</div><div class="lig-s">' + escHtml([c.tel, c.ville].filter(Boolean).join(' · ') || c.email || 'Coordonnées à compléter') + '</div></div>'
    + '<div class="lig-veh">' + (v ? escHtml(nomVeh(v)) + (v.vim ? ' <span class="plaque">' + escHtml(v.vim.toUpperCase()) + '</span>' : '') + (vehs.length > 1 ? '<span class="lig-s"> + ' + pluriel(vehs.length - 1, 'autre') + '</span>' : '') : '') + '</div>'
    + '<div class="lig-quand' + (a.rdv ? ' is-rdv' : '') + '">' + (a.rdv ? icone('calendar') + escHtml(jourLisible(a.rdv.date) + (a.rdv.heure ? ' à ' + a.rdv.heure : '')) : a.le ? 'Vu ' + escHtml(ilYA(a.le + 'T12:00')) : '') + '</div>'
    + '<div class="lig-m">' + (a.du > 0.005 ? '<span class="ko">' + fmt(a.du) + '</span><small>à régler</small>' : '') + '</div>'
    + '<div class="lig-a">' + (c.tel ? '<a class="ibtn ibtn-s" href="tel:' + escHtml(String(c.tel).replace(/[^\d+]/g, '')) + '" aria-label="Appeler ' + escHtml(c.nom) + '" onclick="event.stopPropagation()">' + icone('phone') + '</a>' : '')
      + '<button type="button" class="ibtn ibtn-s" aria-label="Autres actions" aria-haspopup="menu" onclick="event.stopPropagation();menuClient(' + c.id + ',this)">' + icone('more') + '</button></div></div>';
}
function menuClient(id, ancre) {
  var cl = loadClients().find(function(c) { return c.id === id; });
  if (!cl) return;
  ouvrirMenu(ancre, [
    { texte: 'Nouveau devis', icone: 'file', fn: function() { selectClientAndGo(id, 'devis'); } },
    { texte: 'Nouvelle facture', icone: 'receipt', fn: function() { selectClientAndGo(id, 'facture'); } },
    { texte: 'Nouveau rendez-vous', icone: 'calendar', fn: function() { nouveauRdv(cl); } },
    { texte: 'Dossier de réparation', icone: 'cpu', fn: function() { ccNouveau('demande', cl); } },
    '-',
    { texte: 'Modifier la fiche', icone: 'edit', fn: function() { editClient(id); } },
    { texte: 'Supprimer le client', icone: 'trash', danger: true, fn: function() { deleteClient(id); } }
  ], cl.nom);
}
// Nouveau client, avec ce qui vient d'être tapé dans la recherche
function nouveauClient(tape) {
  tape = String(tape || '').trim();
  openAddClientModal();
  $(/@/.test(tape) ? 'ac-email' : chiffresTel(tape) ? 'ac-tel' : 'ac-nom').value = tape;
}

// ── Fiche ──
var _clientId = null, _clientTout = {};
function clientOuvert() { return lecture('clients').find(function(c) { return c.id === _clientId; }) || null; }
function ouvrirClient(id) {
  if (!loadClients().some(function(c) { return c.id === id; })) { toast('Cette fiche n\'existe plus', 'attention'); return; }
  if (_clientId !== id) _clientTout = {};
  _clientId = id;
  showTab('client');
  renderClient();
  window.scrollTo(0, 0);
  if (!_comptes && !_comptesCharge && !_comptesErreur) chargerComptes(); // son accès à l'espace client
}

function renderClient() {
  var el = $('client-body'), cl = clientOuvert(), retour = '<button type="button" class="retour" onclick="showTab(\'carnet\')">' + icone('back') + '<span>Clients</span></button>';
  if (!cl) { el.innerHTML = retour + vide('user', 'Cette fiche n\'existe plus'); return; }
  if (saisieDans(el)) return;
  var docs = docsDuClient(cl), idx = lecture('facturesDeDevis'), rdvs = rdvsDuClient(cl), dem = demandesDuClient(cl), auj = today();
  var fact = docs.filter(factureEmise), du = resteDuClient(docs), retard = fact.filter(retardFacture).length;
  var att = docs.filter(function(d) { return d.type === 'devis' && d.statut === 'envoyé' && !idx[d.num]; }), somme = function(l) { return l.reduce(function(s, d) { return s + (d.ttc || 0); }, 0); };
  var a = activiteClient(cl), premier = docs.map(function(d) { return d.date; }).concat(rdvs.map(function(r) { return r.date; })).filter(Boolean).sort()[0];
  var bloc = function(cle, titre, l, ligne, action, rien) {
    var tout = _clientTout[cle], max = 5;
    return '<section class="card fc-bloc"><div class="card-tete"><h2 class="card-title">' + titre + (l.length ? ' <small>' + l.length + '</small>' : '') + '</h2>' + (action || '') + '</div>'
      + (l.length ? (tout ? l : l.slice(0, max)).map(ligne).join('') + (l.length > max ? '<button type="button" class="faire-plus" onclick="_clientTout.' + cle + '=' + !tout + ';renderClient()">' + (tout ? 'Réduire' : 'Voir les ' + (l.length - max) + ' autres') + '</button>' : '') : '<p class="vide">' + rien + '</p>') + '</section>';
  };
  el.innerHTML = retour
    + '<div class="sh"><div><h1 class="sh-title">' + escHtml(cl.nom || 'Sans nom') + '</h1><div class="sh-sous">' + (cl.type === 'pro' ? '<span class="tag tag-v">Pro</span> ' : '') + escHtml([premier ? 'Client depuis ' + new Date(premier + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : 'Nouveau client', a.rdv ? 'attendu ' + jourLisible(a.rdv.date) + (a.rdv.heure ? ' à ' + a.rdv.heure : '') : ''].filter(Boolean).join(' · ')) + '</div></div>'
      + '<div class="sh-actions"><button type="button" class="btn-s" onclick="nouveauRdv(clientOuvert())">' + icone('calendar') + '<span>Rendez-vous</span></button><button type="button" class="btn-p" onclick="selectClientAndGo(' + cl.id + ',\'devis\')">' + icone('plus') + '<span>Devis</span></button>'
        + '<button type="button" class="ibtn ibtn-b" aria-label="Autres actions" aria-haspopup="menu" onclick="menuClient(' + cl.id + ',this)">' + icone('more') + '</button></div></div>'
    + '<div class="kpis kpis-s">' + kpi('Facturé TTC', fmtRond(somme(fact)), pluriel(fact.length, 'facture')) + kpi('À régler', fmtRond(du), retard ? pluriel(retard, 'facture') + ' en retard' : '', retard ? 'is-ko' : '')
      + kpi('Devis en attente', att.length ? fmtRond(somme(att)) : '0', att.length ? pluriel(att.length, 'devis', 'devis') : '') + kpi('Dernière activité', a.le ? fmtDate(a.le) : '—', a.le ? ilYA(a.le + 'T12:00') : '') + '</div>'
    + '<div class="fc"><div class="fc-g">'
      + bloc('docs', 'Devis et factures', docs, function(d) { return ligneDoc(d, idx, true); }, '', 'Aucun document pour l\'instant.')
      + (dem.length ? bloc('dem', 'Dossiers et demandes', dem, function(d) {
        var r = d.reparation, ref = escHtml(refDemande(d));
        return '<button type="button" class="res" onclick="ouvrirDossier(\'' + ref + '\')">' + icone(!r ? 'inbox' : estBoutique(d) ? 'bag' : 'cpu') + '<span class="res-c"><span class="res-t">' + escHtml(r ? r.boitierNom || 'Boîtier' : SOURCES[d.source] || SOURCES.contact) + '</span><span class="res-s">' + escHtml([d.dossier, d.quand && d.quand.toLocaleDateString('fr-FR'), nomVehDemande(d)].filter(Boolean).join(' · ')) + '</span></span><span class="res-s">' + escHtml(r ? repLibelle(repEtape(d), d) : d.statut === 'nouveau' ? 'À traiter' : 'Traitée') + '</span></button>';
      }) : '')
      + bloc('rdvs', 'Rendez-vous', rdvs, function(r) {
        return '<button type="button" class="res" onclick="ouvrirRdv(\'' + escHtml(r.id) + '\')">' + icone('calendar') + '<span class="res-c"><span class="res-t">' + escHtml(r.title || 'Rendez-vous') + '</span><span class="res-s">' + fmtDate(r.date) + (r.heure ? ' à ' + escHtml(r.heure) : '') + '</span></span>' + (r.statut === 'a_confirmer' ? '<span class="st st-att">À confirmer</span>' : r.date >= auj ? '<span class="st st-info">À venir</span>' : '') + '</button>';
      }, '', 'Aucun rendez-vous.')
      + clientMails(cl)
    + '</div><div class="fc-d">' + clientInfos(cl) + '</div></div>';
}

function clientInfos(cl) {
  var compte = ccCompteDuClient(cl), adr = [cl.adr, cl.ville].filter(Boolean).join(', '), vehs = vehsDe(cl), docs = cl.documents || [];
  var carte = function(titre, action, corps) { return '<section class="card"><div class="card-tete"><h2 class="card-title">' + titre + '</h2>' + action + '</div>' + corps + '</section>'; };
  var modifier = function(texte) { return '<button type="button" class="lien" onclick="editClient(' + cl.id + ')">' + texte + '</button>'; };
  return carte('Coordonnées', modifier('Modifier'), boutonsContact(cl.tel) + infosDl([
      ['Téléphone', cl.tel], cl.email && ['E-mail', '<button type="button" class="lien" onclick="mailAuClient(' + cl.id + ')">' + escHtml(cl.email) + '</button>', true],
      adr && ['Adresse', '<a href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(adr) + '" target="_blank" rel="noopener">' + escHtml(adr) + '</a>', true],
      cl.siret && ['SIRET', cl.siret], cl.tvaIntra && ['N° TVA', cl.tvaIntra],
      _comptes && ['Espace client', compte ? '<button type="button" class="lien" onclick="ouvrirCompte(\'' + escHtml(compte.id) + '\')">Voir le compte</button> ' + ccEtat(compte) : '<button type="button" class="lien" onclick="ccNouveau(\'compte\',clientOuvert())">Lui ouvrir un accès</button>', true],
      compte && ['Dernière connexion', [ccConnexion(compte).jour, ccConnexion(compte).detail].filter(Boolean).join(' ')]
    ]))
    + carte('Véhicules', modifier('Ajouter'), vehs.length ? vehs.map(function(v, i) {
      return '<div class="fc-veh"><div class="fc-veh-t">' + icone('car') + '<div class="res-c"><b>' + escHtml(nomVeh(v) || 'Véhicule') + '</b>' + (v.vim ? ' <span class="plaque">' + escHtml(v.vim.toUpperCase()) + '</span>' : '') + '</div><button type="button" class="btn-s btn-sm" onclick="selectClientAndGo(' + cl.id + ',\'devis\',' + i + ')">Devis</button></div>'
        + (v.notes ? '<p class="note-int">' + escHtml(v.notes).replace(/\n/g, '<br>') + '</p>' : '')
        + ((v.photos || []).length ? '<div class="veh-media">' + v.photos.map(function(p) { return '<a class="veh-thumb"' + attrFichier(p) + ' target="_blank" rel="noopener" aria-label="Ouvrir la photo"></a>'; }).join('') + '</div>' : '')
        + (v.videos || []).map(function(x) { return '<div class="veh-doc"><a' + attrFichier(x) + ' target="_blank" rel="noopener">' + escHtml(x.name || 'Vidéo') + '</a></div>'; }).join('') + '</div>';
    }).join('') : '<p class="vide">Aucun véhicule enregistré.</p>')
    + carte('Notes', '<span class="etat" id="cl-note-etat" role="status"></span>', '<textarea class="fc-note" rows="3" aria-label="Notes sur ce client" placeholder="Visibles par vous seul" onchange="noterClient(' + cl.id + ',this.value)">' + escHtml(cl.notes) + '</textarea>')
    + carte('Fichiers', modifier('Ajouter'), docs.length ? docs.map(function(d) {
      return '<div class="veh-doc"><a' + attrFichier(d) + ' target="_blank" rel="noopener">' + escHtml(d.name || 'Fichier') + '</a><span class="etat">' + escHtml(CLIENT_DOC_TYPES[d.type] || 'Autre') + '</span></div>';
    }).join('') : '<p class="vide">Carte grise, pièce d\'identité, devis signé…</p>');
}
function noterClient(id, texte) {
  var l = loadClients(), c = l.find(function(x) { return x.id === id; });
  texte = texte.trim();
  if (!c || (c.notes || '') === texte) return;
  c.notes = texte;
  saveClients(l);
  if ($('cl-note-etat')) direEtat($('cl-note-etat'), 'Enregistré', 'ok');
}

// E-mails envoyés à ce client : historique complet, lu à la demande
function clientMails(cl) {
  var email = normQs(cl.email).trim();
  if (!email) return '';
  var l = (_sentMails || []).filter(function(m) { return (m.to || []).some(function(t) { return normQs(t).indexOf(email) >= 0; }); }), max = _clientTout.mails ? 100 : 5;
  return '<section class="card fc-bloc"><div class="card-tete"><h2 class="card-title">E-mails envoyés' + (l.length ? ' <small>' + l.length + '</small>' : '') + '</h2><button type="button" class="lien" onclick="mailAuClient(' + cl.id + ')">Écrire</button></div>'
    + (!_sentMails ? '<button type="button" class="faire-plus" id="cl-mails" onclick="lireMailsClient()">Afficher l\'historique</button>' : l.length ? l.slice(0, max).map(function(m) {
      return '<button type="button" class="res" onclick="openSentMail(\'' + escHtml(m.id) + '\')">' + icone('mail') + '<span class="res-c"><span class="res-t">' + escHtml(m.subject || 'Sans objet') + '</span><span class="res-s">' + escHtml(fmtSentMailDate(m.createdAt)) + '</span></span>' + etatMail(m) + '</button>';
    }).join('') + (l.length > max ? '<button type="button" class="faire-plus" onclick="_clientTout.mails=true;renderClient()">Voir les ' + (l.length - max) + ' autres</button>' : '') : '<p class="vide">Aucun e-mail envoyé à cette adresse.</p>') + '</section>';
}
function lireMailsClient() {
  $('cl-mails').disabled = true;
  $('cl-mails').textContent = 'Chargement…';
  loadSentMails(false).then(function() {
    if (!_sentMails) toast('L\'historique des e-mails n\'est pas joignable', 'erreur');
    if (ongletCourant() === 'client') renderClient();
  });
}
function mailAuClient(id) { showTab('mail'); pickMailClient(id); }

// ── 9. FINANCES ───────────────────────────────────────────────────────
// Chiffre d'affaires : factures émises (ni brouillon, ni annulée), hors taxes, à leur date.
// Encaissé : règlements reçus, toutes taxes comprises, au jour du règlement.
function factureEmise(d) { return d.type === 'facture' && d.statut !== 'annulé' && (d.statut !== 'créé' || docEncaisse(d) > 0); }

// `periode` : une valeur de choixPeriode(), ou une fonction (date ISO) → vrai / faux
function chiffres(docs, periode) {
  var dans = typeof periode === 'function' ? periode : function(iso) { return dansPeriode(iso, periode); };
  var f = docs.filter(function(d) { return factureEmise(d) && dans(d.date); }), e = encaissements(docs).filter(function(x) { return dans(x.p.date); });
  return {
    factures: f, nb: f.length, ht: f.reduce(function(s, d) { return s + (d.ht || 0); }, 0),
    nbEnc: e.length, encaisse: e.reduce(function(s, x) { return s + (x.p.montant || 0); }, 0)
  };
}

// La période d'avant, coupée au même jour pour que la comparaison soit juste : [test, libellé]
function periodeAvant(p) {
  var n = new Date(), a = n.getFullYear(), m = n.getMonth(), j = n.getDate();
  var entre = function(du, au) { var x = jourISO(du), y = jourISO(au); return function(iso) { var s = String(iso || '').slice(0, 10); return s >= x && s <= y; }; };
  if (MOIS_PRECIS.test(p)) return [entre(new Date(+p.slice(0, 4), +p.slice(5) - 2, 1), new Date(+p.slice(0, 4), +p.slice(5) - 1, 0)), 'sur un mois', 'Comparé au mois d\'avant'];
  if (p === 'mois') return [entre(new Date(a, m - 1, 1), new Date(a, m - 1, Math.min(j, new Date(a, m, 0).getDate()))), 'sur un mois', 'Comparé au mois dernier, à la même date'];
  if (p === 'mois-1') return [entre(new Date(a, m - 2, 1), new Date(a, m - 1, 0)), 'sur un mois', 'Comparé au mois d\'avant'];
  if (p === 'annee') return [entre(new Date(a - 1, 0, 1), new Date(a - 1, m, j)), 'sur un an', 'Comparé à l\'an dernier, à la même date'];
  if (p === 'annee-1') return [entre(new Date(a - 2, 0, 1), new Date(a - 2, 11, 31)), 'sur un an', 'Comparé à l\'année d\'avant'];
  return null;
}
function evolution(val, avant, libelle) {
  if (!(avant > 0)) return '';
  var p = Math.round((val - avant) / avant * 100);
  return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + ' % ' + libelle;
}

var _finPeriode = 'annee', _finTable = false;
function choisirFinPeriode(p) { _finPeriode = p; renderStats(); }
function moisAffiches(p) {
  var n = new Date(), precis = MOIS_PRECIS.test(p), a = precis ? +p.slice(0, 4) : n.getFullYear() - (p === 'annee-1' ? 1 : 0), l = [], i;
  if (precis || p === 'annee' || p === 'annee-1') for (i = 0; i < 12; i++) l.push(moisCle(new Date(a, i, 1)));
  else for (i = 11; i >= 0; i--) l.push(moisCle(new Date(a, n.getMonth() - i, 1)));
  return l;
}

function toggleCaVisibility() {
  try { localStorage.setItem('ar_hide_ca', isCaHidden() ? '0' : '1'); } catch (e) {}
  rafraichir();
}

function renderStats() {
  var docs = lecture('docs'), p = _finPeriode, cache = isCaHidden(), m = function(n) { return cache ? '•••' : fmtRond(n); };
  var c = chiffres(docs, p), av = periodeAvant(p), a = av && chiffres(docs, av[0]), idx = lecture('facturesDeDevis');
  var dus = docs.filter(function(d) { return factureDue(d) && d.statut !== 'créé'; }), retard = dus.filter(retardFacture), reste = function(l) { return l.reduce(function(s, d) { return s + docResteDu(d); }, 0); };
  var devis = docs.filter(function(d) { return d.type === 'devis' && dansPeriode(d.date, p) && (d.statut !== 'créé' || idx[d.num]); }), oui = devis.filter(function(d) { return d.statut === 'accepté' || idx[d.num]; });
  $('ca-toggle-btn').innerHTML = icone(cache ? 'eye-off' : 'eye');
  $('ca-toggle-btn').setAttribute('aria-label', cache ? 'Afficher les montants' : 'Masquer les montants');

  // Ventes de la période, regroupées par prestation, client et marque
  var prest = {}, clients = {}, marques = {};
  var plus = function(o, cle, ht) { if (!cle) return; var k = normQs(cle).trim(); o[k] = o[k] || { nom: cle, ht: 0, nb: 0 }; o[k].ht += ht; o[k].nb++; };
  c.factures.forEach(function(d) {
    // La remise globale est répartie sur les lignes : leur total retombe sur le HT facturé
    var net = (d.lines || []).reduce(function(s, l) { return s + lineNetHT(l); }, 0), part = net > 0 ? (d.ht || 0) / net : 0;
    (d.lines || []).forEach(function(l) { if (!l.offert && lineNetHT(l) > 0) plus(prest, String(l.label || 'Autre').split(/ — | · /)[0].trim(), lineNetHT(l) * part); });
    plus(clients, d.cn, d.ht || 0);
    plus(marques, d.vm, d.ht || 0);
  });

  var parc = loadVehicules(), vendus = parc.filter(function(v) { return v.status === 'vendu'; }), titre = p === 'annee' || p === 'annee-1' || MOIS_PRECIS.test(p) ? 'CA HT par mois en ' + moisAffiches(p)[0].slice(0, 4) : 'CA HT par mois, sur 12 mois';
  $('stats-body').innerHTML = '<div class="barre-outils">' + choixPeriode(p, 'choisirFinPeriode') + '</div><div class="kpis">'
    + kpi('Chiffre d\'affaires HT', m(c.ht), a ? evolution(c.ht, a.ht, av[1]) || pluriel(c.nb, 'facture') : pluriel(c.nb, 'facture'), '', a ? av[2] : '')
    + kpi('Encaissé TTC', m(c.encaisse), a ? evolution(c.encaisse, a.encaisse, av[1]) || pluriel(c.nbEnc, 'paiement') : pluriel(c.nbEnc, 'paiement'), '', a ? av[2] : '')
    + kpi('À encaisser TTC', m(reste(dus)), retard.length ? (cache ? '' : fmtRond(reste(retard)) + ' ') + 'en retard' : dus.length ? pluriel(dus.length, 'facture') : 'Tout est réglé', retard.length ? 'is-warn' : '', 'À ce jour, quelle que soit la période')
    + kpi('Facture moyenne HT', c.nb ? m(c.ht / c.nb) : '—', pluriel(c.nb, 'facture'))
    + kpi('Devis acceptés', devis.length ? Math.round(oui.length / devis.length * 100) + ' %' : '—', oui.length + ' sur ' + devis.length + ' envoyés') + '</div>'
    + (cache ? vide('eye-off', 'Montants masqués', 'Les graphiques reviennent quand vous les affichez.', '<button type="button" class="btn-s" onclick="toggleCaVisibility()">Afficher les montants</button>')
      : graphMois(titre, moisAffiches(p), docs)
      + '<div class="fin-g">' + rangs('Prestations', prest, 'vente') + rangs('Clients', clients, 'facture') + rangs('Marques', marques, 'facture')
      + (parc.length ? '<section class="card"><div class="card-tete"><h2 class="card-title">Parc auto</h2><button type="button" class="lien" onclick="showTab(\'parc\')">Ouvrir</button></div>' + infosDl([['En cours', String(parc.length - vendus.length)], ['Vendus', String(vendus.length)], ['Marge réalisée', fmtRond(vendus.reduce(function(s, v) { return s + (vehMarge(v) || 0); }, 0))]]) + '</section>' : '') + '</div>')
    + '<p class="fr-aide">Le chiffre d\'affaires compte les factures émises, hors brouillons et factures annulées.</p>';
  var g = $('stats-body').querySelector('.graph');
  if (g) animerGraph(g);
}

// ── Colonnes par mois ──
// Graduations rondes : 0, 1 000, 2 000… quatre intervalles au plus
function graduations(max) {
  if (!(max > 0)) return [0, 100];
  var b = Math.pow(10, Math.floor(Math.log10(max / 4))), pas = [1, 2, 2.5, 5, 10].map(function(x) { return x * b; }).find(function(x) { return max / x <= 4; }), l = [0];
  while (l[l.length - 1] < max - 0.001) l.push(l[l.length - 1] + pas);
  return l;
}
function graphMois(titre, mois, docs) {
  var l = mois.map(function(k) { var c = chiffres(docs, function(iso) { return String(iso || '').slice(0, 7) === k; }); return { k: k, ht: c.ht, nb: c.nb, enc: c.encaisse }; });
  var g = graduations(Math.max.apply(null, l.map(function(x) { return x.ht; }))), haut = g[g.length - 1], ici = moisCle(new Date());
  return '<section class="card"><h2 class="card-title">' + titre + '</h2><div class="graph"><div class="graph-y" aria-hidden="true">' + g.map(function(v) { return '<span style="bottom:' + (v / haut * 100) + '%">' + v.toLocaleString('fr-FR') + ' €</span>'; }).join('') + '</div>'
    + '<div class="graph-z">' + g.map(function(v) { return '<i class="graph-l" style="bottom:' + (v / haut * 100) + '%"></i>'; }).join('')
      + l.map(function(x) {
        var texte = pluriel(x.nb, 'facture') + ' · encaissé ' + fmtRond(x.enc);
        return '<div class="graph-c' + (x.k > ici ? ' is-futur' : '') + '" tabindex="' + (x.k > ici ? -1 : 0) + '" role="img" aria-label="' + moisLibelle(x.k) + ' : ' + fmtRond(x.ht) + ' HT, ' + texte + '" data-t="' + fmtRond(x.ht) + ' HT" data-s="' + moisLibelle(x.k) + '" data-d="' + texte + '"><b style="height:' + (x.ht / haut * 100) + '%"></b><span>' + new Date(x.k + '-15T12:00').toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '') + '</span></div>';
      }).join('') + '<div class="graph-b" hidden><b></b><span></span><span></span></div></div></div>'
    + '<details class="repli"' + (_finTable ? ' open' : '') + ' ontoggle="_finTable=this.open"><summary>Voir le tableau</summary><div class="tbl"><table><thead><tr><th>Mois</th><th class="n">Factures</th><th class="n">CA HT</th><th class="n">Encaissé TTC</th></tr></thead><tbody>'
      + l.filter(function(x) { return x.k <= ici; }).reverse().map(function(x) { return '<tr><td>' + moisLibelle(x.k) + '</td><td class="n">' + x.nb + '</td><td class="n">' + fmt(x.ht) + '</td><td class="n">' + fmt(x.enc) + '</td></tr>'; }).join('') + '</tbody></table></div></details></section>';
}
// Bulle au survol, au toucher et au clavier
function animerGraph(g) {
  var zone = g.querySelector('.graph-z'), b = g.querySelector('.graph-b');
  var montrer = function(e) {
    var c = e.target.closest('.graph-c');
    if (!c || c.classList.contains('is-futur')) { b.hidden = true; return; }
    [c.dataset.t, c.dataset.s, c.dataset.d].forEach(function(t, i) { b.children[i].textContent = t; });
    b.hidden = false;
    var x = c.offsetLeft + c.offsetWidth / 2, demi = b.offsetWidth / 2;
    b.style.left = Math.max(demi, Math.min(zone.clientWidth - demi, x)) + 'px';
    b.style.bottom = 'calc(' + c.querySelector('b').style.height + ' + 8px)';
  };
  zone.addEventListener('pointerover', montrer);
  zone.addEventListener('focusin', montrer);
  zone.addEventListener('pointerleave', function() { b.hidden = true; });
  zone.addEventListener('focusout', function() { b.hidden = true; });
}

// Classement en barres horizontales, du plus gros au plus petit
function rangs(titre, o, mot) {
  var l = Object.keys(o).map(function(k) { return o[k]; }).sort(function(a, b) { return b.ht - a.ht; }), max = l.length ? l[0].ht : 1, vus = l.slice(0, 7);
  return '<section class="card"><h2 class="card-title">' + titre + ' <small>CA HT</small></h2>' + (l.length ? '<ol class="rangs">' + vus.map(function(x) {
    return '<li title="' + pluriel(x.nb, mot) + '"><span class="rang-l">' + escHtml(x.nom) + '</span><span class="rang-v">' + fmtRond(x.ht) + '</span><i style="width:' + Math.max(1, x.ht / max * 100) + '%"></i></li>';
  }).join('') + '</ol>' + (l.length > vus.length ? '<p class="fr-aide">Et ' + pluriel(l.length - vus.length, 'autre') + ', pour ' + fmtRond(l.slice(vus.length).reduce(function(s, x) { return s + x.ht; }, 0)) + '.</p>' : '') : '<p class="vide">Aucune vente sur cette période.</p>') + '</section>';
}

// Documents de la période affichée, pour le comptable
function exportCSV() {
  var l = lecture('docs').filter(function(d) { return dansPeriode(d.date, _finPeriode); }).sort(function(a, b) { return String(a.date || '').localeCompare(String(b.date || '')); });
  if (!l.length) { toast('Aucun document sur cette période', 'attention'); return; }
  telechargerCSV('documents', [['Numéro', 'Type', 'Date', 'Client', 'Véhicule', 'Immat', 'Montant HT', 'Remise totale', 'TVA', 'Montant TTC', 'Statut', 'Prestations', 'Encaissé', 'Reste dû', 'Paiements']].concat(l.map(function(d) {
    var f = d.type === 'facture';
    return [d.num, DOC_NOMS[d.type], fmtDate(d.date), d.cn, [d.vm, d.vmo].filter(Boolean).join(' '), d.vim, nbCSV(d.ht), nbCSV(d.remiseTotale), nbCSV(d.tva), nbCSV(d.ttc), libelleStatut(d.statut, d.type), resumePrestations(d),
      f ? nbCSV(docRecu(d)) : '', f && d.statut !== 'annulé' ? nbCSV(docResteDu(d)) : '',
      docReglements(d).map(function(r) { return [fmtDate(r.date), nbCSV(r.montant), r.mode, r.ref].filter(Boolean).join(' '); }).join(' | ')];
  })));
  toast(l.length > 1 ? l.length + ' documents exportés' : '1 document exporté', 'ok');
}

// ── 10. RÉGLAGES ──────────────────────────────────────────────────────
// Tout ce qui se règle une fois, et les outils peu utilisés.
var _iaTest = '', _fermeture = '';
function resultatReglage(ok, texte) { return '<p class="regl-r is-' + (ok ? 'ok' : 'ko') + '">' + icone(ok ? 'coche' : 'alert') + '<span>' + texte + '</span></p>'; }
function renderReglages() {
  var user = firebase.auth().currentUser;
  var ligne = function(ic, titre, texte, clic, fin) {
    return '<button type="button" class="regl" onclick="' + clic + '">' + icone(ic) + '<span class="res-c"><span class="res-t">' + titre + '</span><span class="res-s">' + texte + '</span></span>' + (fin || icone('droite')) + '</button>';
  };
  var inter = function(on) { return '<span class="tgl' + (on ? ' on' : '') + '" aria-hidden="true"></span>'; };
  var groupe = function(titre, l) { return '<section class="regl-g"><h2 class="titre-2">' + titre + '</h2><div class="regl-l">' + l.join('') + '</div></section>'; };
  $('reglages-body').innerHTML = groupe('Devis et factures', [
    ligne('tag', 'Catalogue', 'Prestations, prix, garanties', 'showTab(\'services\')'),
    ligne('file', 'Modèle de document', 'En-tête, mentions légales, conditions générales', 'showTab(\'template\')'),
    ligne('sparkles', 'Assistant IA', 'Prépare un devis à partir d\'un message reçu', 'testerIA()', '<span class="btn-s btn-sm" id="ia-test">Tester</span>') + '<div id="ia-res">' + _iaTest + '</div>'
  ]) + groupe('Atelier', [
    ligne('calendar', 'Rendez-vous en ligne', 'Jours, horaires et fermetures proposés sur le site', 'openRdvDispoModal()'),
    ligne('bell', 'E-mails automatiques et notifications', 'Ce qui part tout seul, et les alertes sur vos appareils', 'showTab(\'mailsauto\')')
  ]) + groupe('Sécurité', [
    ligne('lock', 'Fichiers des clients', 'Fermer les anciens liens publics des photos, papiers et devis', 'fermerFichiers()', '<span class="btn-s btn-sm" id="ferm-b">Fermer</span>') + _fermeture
  ]) + groupe('Autres outils', [
    ligne('folder', 'Fichiers', 'Toutes les photos, vidéos et papiers, au même endroit', 'showTab(\'fichiers\')'),
    ligne('car', 'Parc auto', 'Achat et revente de véhicules', 'showTab(\'parc\')'),
    ligne('bolt', 'Options codage', 'Ce qui peut être activé, par marque et modèle', 'showTab(\'codage\')'),
    ligne('wrench', 'Ordres de réparation', 'Vos ordres de réparation signés', 'ouvrirVentes(\'ordres\')'),
    ligne('gauge', 'Vitesse du site', 'Mesure Google des pages publiques', 'window.open(\'/perf\',\'_blank\',\'noopener\')', icone('external'))
  ]) + groupe('Cet appareil', [
    ligne('moon', 'Thème sombre', 'Plus reposant le soir', 'toggleTheme();renderReglages()', inter(themeSombre())),
    ligne('eye-off', 'Masquer les montants', 'Sur l\'accueil et dans Finances, quand un client regarde l\'écran', 'toggleCaVisibility();renderReglages()', inter(isCaHidden())),
    estMobile() ? '' : ligne('keyboard', 'Raccourcis clavier', 'Aller plus vite sans la souris', '$(\'shortcuts-modal\').classList.add(\'open\')'),
    ligne('logout', 'Se déconnecter', escHtml((user && user.email) || ''), 'doLogout()')
  ]);
}

// Appel réel, minuscule, qui dit si l'assistant répond et sinon pourquoi
async function testerIA() {
  var b = $('ia-test');
  if (b.classList.contains('is-off')) return;
  b.classList.add('is-off');
  b.textContent = 'Test…';
  try {
    var res = await authedFetch('/.netlify/functions/devis-ia'), j = await res.json().catch(function() { return {}; });
    if (!res.ok) throw new Error(j.error || 'Erreur ' + res.status);
    _iaTest = resultatReglage(j.ok, j.ok ? 'L\'assistant répond. Collez un message dans un nouveau devis pour l\'essayer.'
      : escHtml(j.message || 'L\'assistant ne répond pas.') + (j.detail ? '<small>' + escHtml(j.detail) + '</small>' : ''));
  } catch (e) { _iaTest = resultatReglage(false, escHtml(messageErreur(e, 'Le test n\'a pas abouti.'))); }
  if (ongletCourant() === 'reglages') renderReglages();
}

// Les fichiers d'avant le stockage privé gardent une adresse publique tant qu'elle n'a
// pas été fermée ici. Le serveur s'arrête de lui-même si les liens temporaires ne marchent pas.
async function fermerFichiers() {
  if ($('ferm-b').classList.contains('is-off')) return;
  if (!await confirmer('Fermer les anciens liens publics ?', {
    texte: 'Les photos et les papiers des clients ne s\'ouvriront plus que depuis la gestion. Les devis et factures envoyés par lien avant le 9 août 2026 ne s\'ouvriront plus : un client qui en a besoin devra vous le redemander.',
    ok: 'Fermer les liens'
  })) return;
  var total = 0, suite = '', dire = function(t) { var b = $('ferm-b'); if (b) { b.classList.add('is-off'); b.textContent = t; } };
  dire('Vérification…');
  try {
    do {
      var r = await appelFichiers({ action: 'fermer', suite: suite });
      total += r.traites;
      suite = r.suite;
      dire(pluriel(total, 'fichier'));
    } while (suite);
    _fermeture = resultatReglage(true, total ? pluriel(total, 'fichier') + (total > 1 ? ' ne sont plus lisibles' : ' n\'est plus lisible') + ' par un lien public. Une ancienne copie peut encore s\'ouvrir pendant une heure.' : 'Aucun fichier dans le stockage.');
  } catch (e) { _fermeture = resultatReglage(false, escHtml(messageErreur(e, 'La fermeture n\'a pas abouti.')) + (total ? '<small>' + pluriel(total, 'fichier') + ' déjà traité' + (total > 1 ? 's' : '') + '. Vous pouvez relancer.</small>' : '')); }
  if (ongletCourant() === 'reglages') renderReglages();
}

// ── 11. FICHIERS ──────────────────────────────────────────────────────
// Toutes les photos, vidéos et papiers, rangés par fiche. Les fiches disent ce qu'elles
// contiennent ; la liste du stockage y ajoute ce qu'aucune ne cite (application fermée pendant
// l'envoi, fichier retiré, fiche jamais enregistrée ou supprimée) : les fichiers « à ranger ».
// stock : [[chemin, empreinte]…], relu à chaque ouverture ; etat : '' (à lire), charge, ok, ko
var _fichiers = { genre: '', nb: 20, stock: [], etat: '', souci: '' };
var _cibles = {};   // dossier du stockage → sa fiche { col, id, veh, nom, sous, texte }
var _aRanger = [];  // un groupe par dossier du stockage : { cible (absente si la fiche n'existe pas), fichiers }
var EST_IMAGE = /\.(jpe?g|png|webp)$/i;

function ouvrirFichiers() {
  _fichiers.nb = 20;
  if (_fichiers.etat !== 'charge') _fichiers.etat = '';
  renderFichiers();
}
function filtrerFichiers(genre) { _fichiers.genre = genre; _fichiers.nb = 20; renderFichiers(); }

// Seulement une fois les fiches à jour : sinon, un fichier ajouté ailleurs semblerait à ranger
async function lireStockage() {
  var tous = [], suite = '';
  _fichiers.etat = 'charge';
  try {
    do {
      var r = await appelFichiers({ action: 'lister', suite: suite });
      tous = tous.concat(r.fichiers);
      suite = r.suite;
    } while (suite);
    _fichiers.stock = tous;
    _fichiers.etat = 'ok';
  } catch (e) {
    _fichiers.etat = 'ko';
    _fichiers.souci = e instanceof TypeError ? 'le réseau ne répond pas.' : e.message;
  }
  if (ongletCourant() === 'fichiers') renderFichiers();
}

// Un élément par fichier : { path, name, type, genre, le (date d'envoi), dossier, cible, hors }
function tousFichiers() {
  var l = [], cites = {}, vus = {};
  var dossier = function(chemin, n) { return chemin.split('/').slice(0, n).join('/'); };
  var date = function(chemin) { return Number((/\/(\d{13})-[^\/]*$/.exec(chemin) || [])[1]) || 0; };
  var fiche = function(d, cible, listes) {
    if (d) _cibles[d] = cible;
    Object.keys(listes).forEach(function(genre) {
      (listes[genre] || []).forEach(function(f) {
        cites[f.path] = true;
        l.push({ path: f.path, name: f.name, type: f.type, genre: genre, le: date(f.path), cible: cible });
      });
    });
  };
  _cibles = {};
  loadVehicules().forEach(function(v) {
    fiche('vehicules/' + v.id, { col: 'vehicules', id: v.id, nom: vehLabel(v), sous: ['Parc auto', v.plate].filter(Boolean).join(' · '), texte: [vehLabel(v), v.year, v.plate, v.vin, 'Parc auto'].join(' ') },
      { photos: v.photos, documents: v.documents });
  });
  loadClients().forEach(function(c) {
    var texte = texteClient(c);
    fiche('clients/' + c.id, { col: 'clients', id: c.id, nom: c.nom || 'Sans nom', sous: 'Fiche client', texte: texte }, { documents: c.documents });
    vehsDe(c).forEach(function(v) {
      fiche(v.id && 'vehicules/' + v.id, { col: 'clients', id: c.id, veh: { id: v.id, base: v }, nom: c.nom || 'Sans nom', sous: nomVeh(v) || 'Véhicule', texte: texte }, { photos: v.photos, videos: v.videos });
    });
  });
  // Un fichier envoyé deux fois au même endroit a la même empreinte : une seule copie suffit
  var cle = function(f) { return dossier(f[0], 3) + ' ' + (f[1] || f[0]); };
  _fichiers.stock.forEach(function(f) { if (cites[f[0]]) vus[cle(f)] = true; });
  _fichiers.stock.forEach(function(f) {
    if (cites[f[0]] || vus[cle(f)]) return;
    vus[cle(f)] = true;
    var p = f[0].split('/'), d = dossier(f[0], 2);
    l.push({ path: f[0], name: p[3].replace(/^\d{13}-/, ''), genre: p[2], le: date(f[0]), dossier: d, cible: _cibles[d], hors: true });
  });
  return l;
}

function typeFichier(f) {
  return f.genre === 'photos' ? 'Photo' : f.genre === 'videos' ? 'Vidéo' : f.hors ? 'Document' : (f.cible.col === 'vehicules' ? DOC_TYPES : CLIENT_DOC_TYPES)[f.type] || 'Autre';
}

function renderFichiers() {
  if (syncOk && !_fichiers.etat) lireStockage();
  var tous = tousFichiers(), ok = chercheur($('fic-q').value), genre = _fichiers.genre, etat = _fichiers.etat, groupes = {};
  var l = tous.filter(function(f) { return ok(f.name, typeFichier(f), f.hors ? 'à ranger' : '', f.cible ? f.cible.texte : 'sans fiche'); });

  // Ce qui n'est dans aucune fiche
  var n = tous.filter(function(f) { return f.hors; }).length, bouton = function(texte, clic) { return '<button type="button" class="btn-s" onclick="' + clic + '">' + texte + '</button>'; };
  var attend = !syncOk || !_fichiers.stock.length && etat === 'charge';
  var dire = navigator.onLine === false ? 'Vous êtes hors ligne : les fichiers s\'ouvriront au retour du réseau.'
    : attend ? 'Vérification…' : etat === 'ko' ? 'Vérification impossible : ' + _fichiers.souci
    : n ? (n > 1 ? n + ' fichiers ne sont' : '1 fichier n\'est') + ' dans aucune fiche.' : tous.length ? 'Tous sont dans une fiche.' : '';
  if ($('fic-etat').textContent !== dire) $('fic-etat').textContent = dire;
  $('fic-action').innerHTML = attend ? '' : etat === 'ko' ? bouton('Réessayer', 'lireStockage();renderFichiers()') : n ? bouton(n > 1 ? 'Les ranger' : 'Le ranger', 'ouvrirARanger()') : '';

  $('fic-filtres').innerHTML = tous.length ? filtres([['', 'Tous'], ['photos', 'Photos'], ['documents', 'Documents'], ['videos', 'Vidéos']].map(function(g) {
    return g.concat(l.filter(function(f) { return !g[0] || f.genre === g[0]; }).length);
  }).filter(function(g) { return !g[0] || g[2] || g[0] === genre; }), genre, 'filtrerFichiers') : '';

  l.forEach(function(f) {
    if (genre && f.genre !== genre) return;
    var c = f.cible, cle = c ? c.col + '/' + c.id : f.dossier, g = groupes[cle] = groupes[cle] || { cible: c, le: 0, fichiers: [] };
    g.fichiers.push(f);
    g.le = Math.max(g.le, f.le);
  });
  var liste = Object.keys(groupes).map(function(k) { return groupes[k]; }).sort(function(a, b) { return b.le - a.le; });
  var h = liste.slice(0, _fichiers.nb).map(carteFichiers).join('') + (liste.length > _fichiers.nb ? '<div class="liste-pied">' + bouton('Afficher la suite', '_fichiers.nb+=20;renderFichiers()') + '</div>' : '');
  if (!h) h = tous.length ? vide('search', 'Aucun fichier trouvé', 'Essayez le nom du client, une plaque ou un type de papier.')
    : attend ? '<p class="vide">Chargement…</p>' : vide('folder', 'Aucun fichier', 'Les photos, vidéos et papiers de vos clients et du parc auto se retrouvent ici.');
  if (_fichiers.vu === h) return; // rien de neuf : les images restent en place
  _fichiers.vu = h;
  $('fic-liste').innerHTML = h;
}

// Les fichiers d'une fiche ; pour un client, ses papiers puis ceux de chaque véhicule
function carteFichiers(g) {
  var c = g.cible, parc = c && c.col === 'vehicules', parts = {};
  g.fichiers.forEach(function(f) {
    var v = c && f.cible.veh, k = v ? v.id : '';
    (parts[k] = parts[k] || { nom: v ? f.cible.sous : '', l: [] }).l.push(f);
  });
  return '<section class="card fic"><div class="fic-qui"><h2 class="card-title">' + (c ? escHtml(c.nom) : 'Sans fiche') + '</h2>'
    + '<p class="lig-s">' + (!c ? 'Fiche jamais enregistrée ou supprimée' : parc ? escHtml(c.sous) : 'Client') + '</p>'
    + (g.le ? '<p class="lig-s">Dernier ajout ' + ilYA(g.le) + '</p>' : '')
    + (c ? '<button type="button" class="lien" onclick="' + (parc ? 'openVehModal(\'' + escHtml(c.id) + '\')' : 'ouvrirClient(' + c.id + ')') + '">Ouvrir la fiche</button>' : '') + '</div><div>'
    + Object.keys(parts).map(function(k) {
      var photos = '', lignes = '';
      parts[k].l.forEach(function(f) {
        var lien = attrFichier(f), nom = escHtml(f.name || typeFichier(f)), image = '<img loading="lazy" alt=""' + lien + '/>';
        if (f.genre === 'photos') photos += '<a class="veh-thumb"' + lien + ' target="_blank" rel="noopener" title="' + nom + '" aria-label="' + nom + '">' + image + (f.hors ? '<span class="veh-thumb-acts">À ranger</span>' : '') + '</a>';
        else lignes += '<a class="veh-doc"' + lien + ' target="_blank" rel="noopener" title="' + nom + '">' + (EST_IMAGE.test(f.path) ? image : icone(f.genre === 'videos' ? 'photo' : 'file'))
          + '<span class="res-t">' + nom + '</span><span class="' + (f.hors ? 'tag tag-att">À ranger' : 'etat">' + typeFichier(f)) + '</span></a>';
      });
      return (parts[k].nom ? '<h3 class="fic-veh">' + escHtml(parts[k].nom) + '</h3>' : '')
        + (photos ? '<div class="veh-media">' + photos + '</div>' : '') + (lignes ? '<div class="fic-docs">' + lignes + '</div>' : '');
    }).join('') + '</div></section>';
}

// ── Fichiers à ranger : chacun retourne dans sa fiche, ou dans celle qu'on choisit ──
function groupesARanger() {
  var groupes = {};
  tousFichiers().forEach(function(f) {
    if (f.hors) (groupes[f.dossier] = groupes[f.dossier] || { cible: f.cible, fichiers: [] }).fichiers.push(f);
  });
  // Les plus récents d'abord ; ceux qui n'ont plus de fiche à la fin
  return Object.keys(groupes).map(function(d) {
    var g = groupes[d];
    g.fichiers.sort(function(a, b) { return a.le - b.le; });
    return g;
  }).sort(function(a, b) { return !a.cible - !b.cible || b.fichiers[b.fichiers.length - 1].le - a.fichiers[a.fichiers.length - 1].le; });
}

function ouvrirARanger() {
  if (!syncOk) { toast('Vous êtes hors ligne', 'attention', { detail: 'Le rangement a besoin de vos fiches à jour.' }); return; }
  var jour = function(le) { return le ? new Date(le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : ''; };
  _aRanger = groupesARanger();
  var options = function(col, titre) {
    return '<optgroup label="' + titre + '">' + Object.keys(_cibles).filter(function(d) { return _cibles[d].col === col && !_cibles[d].veh; }).sort(function(a, b) { return _cibles[a].nom.localeCompare(_cibles[b].nom, 'fr'); })
      .map(function(d) { return '<option value="' + escHtml(d) + '">' + escHtml(_cibles[d].nom + (col === 'vehicules' ? _cibles[d].sous.replace('Parc auto', '') : '')) + '</option>'; }).join('') + '</optgroup>';
  }, choix = '<option value="">Choisir une fiche…</option>' + options('vehicules', 'Parc auto') + options('clients', 'Clients');
  var total = _aRanger.reduce(function(n, g) { return n + g.fichiers.length; }, 0);
  ouvrirFenetre({
    id: 'ranger', titre: 'Fichiers à ranger', classe: 'fen-l', saisie: true,
    sous: (total > 1 ? total + ' fichiers ne sont' : '1 fichier n\'est') + ' dans aucune fiche. Décochez ce que vous aviez retiré vous-même.',
    html: _aRanger.map(function(g, i) {
      var c = g.cible, de = jour(g.fichiers[0].le), a = jour(g.fichiers[g.fichiers.length - 1].le), images = '', lignes = '';
      g.fichiers.forEach(function(f, j) {
        var coche = '<input type="checkbox" checked data-g="' + i + '" data-f="' + j + '" aria-label="' + escHtml(f.name) + '" onchange="compterARanger()"/>', lien = attrFichier(f);
        if (EST_IMAGE.test(f.path)) images += '<label class="veh-thumb" title="' + escHtml(f.name) + '"><img loading="lazy" alt=""' + lien + '/>' + coche + '<span class="veh-thumb-acts"><a' + lien + ' target="_blank" rel="noopener">Ouvrir</a></span></label>';
        else lignes += '<label class="veh-doc">' + coche + icone('file') + '<span class="res-t">' + escHtml(f.name) + '</span><a class="lien"' + lien + ' target="_blank" rel="noopener">Ouvrir</a></label>';
      });
      return '<section class="fen-s"><h3 class="fen-st">' + (c ? escHtml(c.nom) + ' <small>' + escHtml(c.sous) + '</small>' : 'Sans fiche') + '</h3>'
        + '<p class="fr-aide">' + pluriel(g.fichiers.length, 'fichier') + (a ? g.fichiers.length > 1 ? ' envoyés ' : ' envoyé ' : '') + (!a ? '' : de && de !== a ? 'entre le ' + de + ' et le ' + a : 'le ' + a) + (c ? '' : ', dans une fiche jamais enregistrée ou supprimée depuis') + '.</p>'
        + (images ? '<div class="veh-media">' + images + '</div>' : '') + lignes
        + (c ? '' : '<div class="fr"><label for="ranger-' + i + '">Ranger dans</label><select id="ranger-' + i + '" onchange="compterARanger()">' + choix + '</select></div>') + '</section>';
    }).join(''),
    pied: '<button type="button" class="btn-s" onclick="fermerFenetre(\'ranger\')">Fermer</button><button type="button" class="btn-p" id="ranger-ok" onclick="rangerFichiers()"></button>'
  });
  compterARanger();
}

// Fichiers cochés dont on connaît la fiche
function choixARanger() {
  return Array.prototype.map.call(document.querySelectorAll('#ranger [data-f]:checked'), function(c) {
    var f = _aRanger[c.dataset.g].fichiers[c.dataset.f], choisie = $('ranger-' + c.dataset.g);
    return { cible: _cibles[choisie ? choisie.value : f.dossier], f: f };
  }).filter(function(x) { return x.cible; });
}

function compterARanger() {
  var n = choixARanger().length;
  $('ranger-ok').disabled = !n;
  $('ranger-ok').textContent = n ? 'Ranger ' + pluriel(n, 'fichier') : 'Ranger';
}

function rangerFichiers() {
  var l = choixARanger(), listes = {};
  if (!l.length) { compterARanger(); return; } // la fiche vient d'être supprimée ailleurs
  l.forEach(function(x) {
    // Seuls le parc auto et les véhicules des clients ont une liste de photos ; le reste va dans les documents
    var c = x.cible, genre = x.f.genre, champ = genre === 'photos' && (c.veh || c.col === 'vehicules') || genre === 'videos' && c.veh ? genre : 'documents';
    var veh = champ === 'documents' ? null : c.veh, cle = [c.col, c.id, veh ? veh.id : '', champ].join('/');
    listes[cle] = listes[cle] || { s: { col: c.col, id: c.id, veh: veh, champ: champ, neuf: [] }, ajouts: [] };
    listes[cle].ajouts.push(Object.assign({ path: x.f.path, name: x.f.name }, champ === 'documents' ? { type: 'autre' } : {}));
  });
  Object.keys(listes).forEach(function(k) {
    majFichiers(listes[k].s, function(liste) {
      // Déjà rangé depuis un autre appareil pendant que la fenêtre était ouverte
      return liste.concat(listes[k].ajouts.filter(function(a) { return !liste.some(function(f) { return f.path === a.path; }); }));
    });
  });
  fermerFenetre('ranger');
  toast(l.length > 1 ? l.length + ' fichiers rangés dans leurs fiches' : 'Fichier rangé dans sa fiche', 'ok');
  rafraichir();
}
