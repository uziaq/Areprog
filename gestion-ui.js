// ══════════════════════════════════════════════════════════════
//  KIT D'INTERFACE DE LA GESTION
//  Icônes, messages, fenêtres de confirmation, panneau latéral et menus
//  d'actions. Script classique chargé avant gestion.js : même portée globale.
//  Aucun accès aux données ici.
// ══════════════════════════════════════════════════════════════

// Icône du jeu de <symbol> placé en tête de gestion.html
function icone(nom, classe) {
  return '<svg class="ic' + (classe ? ' ' + classe : '') + '" aria-hidden="true"><use href="#i-' + nom + '"/></svg>';
}

function uiEchap(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function uiTexte(s) { return uiEchap(s).replace(/\n/g, '<br>'); }

function estMobile() { return window.matchMedia('(max-width:900px)').matches; }

// ── Messages (coin de l'écran) ────────────────────────────────
// type : 'ok' | 'info' | 'attention' | 'erreur'
// opts : { detail, icone, duree (ms, 0 = reste affiché), action: { texte, fn } }
var UI_TOAST = { ok: 'check', info: 'bell', attention: 'alert', erreur: 'alert' };

function uiZoneToasts() {
  var z = document.getElementById('toasts');
  if (!z) {
    z = document.createElement('div');
    z.id = 'toasts';
    z.className = 'toasts';
    z.setAttribute('role', 'status');
    z.setAttribute('aria-live', 'polite');
    if ('popover' in z) z.popover = 'manual';
    document.body.appendChild(z);
  }
  // Repasse au premier plan, au-dessus d'une fenêtre de confirmation ouverte
  if (z.showPopover) {
    try { if (z.matches(':popover-open')) z.hidePopover(); z.showPopover(); } catch (e) {}
  }
  return z;
}

function toast(msg, type, opts) {
  opts = opts || {};
  type = UI_TOAST[type] ? type : 'ok';
  var z = uiZoneToasts();
  // Un même message ne s'empile pas
  Array.prototype.slice.call(z.children).forEach(function(x) { if (x._msg === msg + (opts.detail || '')) x.remove(); });
  while (z.children.length >= 3) z.firstChild.remove();
  var t = document.createElement('div');
  t.className = 'toast toast-' + type;
  t._msg = msg + (opts.detail || '');
  t.innerHTML = icone(opts.icone || UI_TOAST[type])
    + '<div class="toast-c"><div class="toast-t">' + uiTexte(msg) + '</div>'
    + (opts.detail ? '<div class="toast-d">' + uiTexte(opts.detail) + '</div>' : '') + '</div>'
    + (opts.action ? '<button type="button" class="toast-a">' + uiEchap(opts.action.texte) + '</button>' : '')
    + '<button type="button" class="toast-x" aria-label="Fermer ce message">' + icone('x') + '</button>';
  var fermer = function() {
    clearTimeout(t._fin);
    t.classList.add('part');
    setTimeout(function() { t.remove(); }, 160);
  };
  t.querySelector('.toast-x').onclick = fermer;
  if (opts.action) t.querySelector('.toast-a').onclick = function() { fermer(); opts.action.fn(); };
  z.appendChild(t);
  var duree = opts.duree != null ? opts.duree : (type === 'erreur' ? 9000 : type === 'attention' ? 7000 : opts.action ? 7000 : 4200);
  var armer = function() { clearTimeout(t._fin); if (duree) t._fin = setTimeout(fermer, duree); };
  t.addEventListener('mouseenter', function() { clearTimeout(t._fin); });
  t.addEventListener('mouseleave', armer);
  armer();
  return { fermer: fermer };
}

// Saisie incomplète : message court et curseur dans le champ concerné
function champManquant(msg, id) {
  toast(msg, 'attention');
  var el = id && document.getElementById(id);
  if (!el) return;
  var repli = el.closest('details');
  if (repli) repli.open = true;
  try { el.focus(); el.scrollIntoView({ block: 'center' }); } catch (e) {}
}

// Petit texte d'avancement à côté d'un bouton. type : '' | 'ok' | 'ko'
function direEtat(el, msg, type) {
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('is-ok', type === 'ok');
  el.classList.toggle('is-ko', type === 'ko');
}

// ── Fenêtres de dialogue (promesses) ──────────────────────────
// Remplacent alert / confirm / prompt du navigateur.
var _dlgOuverts = 0;

function uiDialogue(o) {
  return new Promise(function(fin) {
    var retour = document.activeElement;
    var d = document.createElement('dialog');
    d.className = 'dlg' + (o.large ? ' dlg-l' : '');
    var id = 'dlg-t-' + Date.now();
    d.setAttribute('aria-labelledby', id);
    var champs = (o.champs || []).map(function(c, i) {
      var fid = id + '-' + i, attrs = ' id="' + fid + '" data-cle="' + uiEchap(c.cle || 'v') + '"';
      var corps;
      if (c.type === 'textarea') {
        corps = '<textarea rows="' + (c.lignes || 4) + '"' + attrs + ' placeholder="' + uiEchap(c.placeholder || '') + '">' + uiEchap(c.valeur || '') + '</textarea>';
      } else if (c.type === 'select') {
        corps = '<select' + attrs + '>' + c.options.map(function(x) {
          return '<option value="' + uiEchap(x[0]) + '"' + (String(x[0]) === String(c.valeur) ? ' selected' : '') + '>' + uiEchap(x[1]) + '</option>';
        }).join('') + '</select>';
      } else if (c.type === 'case') {
        return '<label class="dlg-case"><input type="checkbox"' + attrs + (c.valeur ? ' checked' : '') + '/> <span>' + uiEchap(c.libelle) + '</span></label>';
      } else {
        corps = '<input type="' + (c.type || 'text') + '"' + attrs + ' value="' + uiEchap(c.valeur || '') + '" placeholder="' + uiEchap(c.placeholder || '') + '" autocomplete="off"'
          + (c.mode ? ' inputmode="' + c.mode + '"' : '') + '/>';
      }
      return '<div class="fr"><label for="' + fid + '">' + uiEchap(c.libelle || '') + (c.facultatif ? ' <span class="fr-opt">facultatif</span>' : '') + '</label>' + corps
        + (c.aide ? '<div class="fr-aide">' + uiTexte(c.aide) + '</div>' : '') + '</div>';
    }).join('');
    d.innerHTML = '<form class="dlg-f" novalidate>'
      + '<h2 class="dlg-t" id="' + id + '">' + uiEchap(o.titre) + '</h2>'
      + (o.texte ? '<p class="dlg-x">' + uiTexte(o.texte) + '</p>' : '')
      + (o.html || '')
      + champs
      + '<p class="dlg-err" role="alert" hidden></p>'
      + '<div class="dlg-b">'
        + (o.annuler === false ? '' : '<button type="button" class="btn-s" data-role="non">' + uiEchap(o.annuler || 'Annuler') + '</button>')
        + '<button type="submit" class="' + (o.danger ? 'btn-danger' : 'btn-p') + '">' + uiEchap(o.ok || 'Confirmer') + '</button>'
      + '</div></form>';
    document.body.appendChild(d);

    var rendu = false;
    var rendre = function(v) {
      if (rendu) return;
      rendu = true;
      _dlgOuverts--;
      try { d.close(); } catch (e) {}
      d.remove();
      if (retour && retour.focus && document.contains(retour)) try { retour.focus({ preventScroll: true }); } catch (e) {}
      fin(v);
    };
    var lire = function() {
      if (!o.champs) return true;
      var r = {};
      d.querySelectorAll('[data-cle]').forEach(function(x) { r[x.dataset.cle] = x.type === 'checkbox' ? x.checked : x.value.trim(); });
      return r;
    };
    d.querySelector('form').addEventListener('submit', function(e) {
      e.preventDefault();
      var v = lire();
      var err = o.verifier ? o.verifier(v) : '';
      if (err) {
        var p = d.querySelector('.dlg-err');
        p.textContent = err; p.hidden = false;
        var prem = d.querySelector('[data-cle]');
        if (prem) prem.focus();
        return;
      }
      rendre(v);
    });
    var non = d.querySelector('[data-role=non]');
    if (non) non.onclick = function() { rendre(null); };
    d.addEventListener('cancel', function(e) { e.preventDefault(); rendre(null); });
    d.addEventListener('mousedown', function(e) { if (e.target === d) d._fond = true; });
    d.addEventListener('click', function(e) { if (e.target === d && d._fond && !o.champs) rendre(null); d._fond = false; });
    _dlgOuverts++;
    d._rendre = rendre;
    d.showModal();
    var focus = d.querySelector('[data-cle]') || (o.danger && non) || d.querySelector('button[type=submit]');
    if (focus) { focus.focus(); if (focus.select && o.selection !== false) try { focus.select(); } catch (e) {} }
  });
}

// Question oui / non → Promise<boolean>. opts : { texte, ok, annuler, danger }
function confirmer(titre, opts) {
  return uiDialogue(Object.assign({ titre: titre }, opts || {}, { champs: null })).then(function(v) { return v === true; });
}

// Une saisie → Promise<string|null> (null = annulé).
// opts : { texte, libelle, valeur, type, placeholder, options, lignes, aide, ok, facultatif, obligatoire (message) , verifier }
function saisir(titre, opts) {
  opts = opts || {};
  return uiDialogue({
    titre: titre, texte: opts.texte, ok: opts.ok || 'Valider', danger: opts.danger, large: opts.large, selection: opts.selection,
    champs: [{ cle: 'v', libelle: opts.libelle || '', valeur: opts.valeur, type: opts.type, placeholder: opts.placeholder, options: opts.options, lignes: opts.lignes, aide: opts.aide, facultatif: opts.facultatif, mode: opts.mode }],
    verifier: function(r) {
      if (opts.obligatoire && !r.v) return opts.obligatoire;
      return opts.verifier ? opts.verifier(r.v) : '';
    }
  }).then(function(r) { return r ? r.v : null; });
}

// Plusieurs champs → Promise<objet|null>. opts.champs : [{ cle, libelle, type, valeur, … }]
function saisirChamps(titre, opts) { return uiDialogue(Object.assign({ titre: titre }, opts)); }

// ── Panneau latéral (fiche d'un dossier, d'une commande…) ─────
// o : { cle, titre, sous, html, pied, entete, onFermer }. Rouvert avec la même
// clé, seul le contenu change et la position de lecture est gardée.
var _panneau = null;

function ouvrirPanneau(o) {
  var el = document.getElementById('panneau');
  if (!el) {
    el = document.createElement('div');
    el.id = 'panneau';
    el.className = 'pan';
    el.hidden = true;
    el.innerHTML = '<div class="pan-voile" data-role="voile"></div>'
      + '<aside class="pan-boite" role="dialog" aria-modal="true" aria-labelledby="pan-titre" tabindex="-1">'
      + '<header class="pan-tete"><div class="pan-tt"><h2 class="pan-titre" id="pan-titre"></h2><div class="pan-sous"></div></div>'
      + '<button type="button" class="ibtn" data-role="fermer" aria-label="Fermer la fiche">' + icone('x') + '</button></header>'
      + '<div class="pan-corps"></div><footer class="pan-pied"></footer></aside>';
    document.getElementById('app').appendChild(el);
    el.querySelector('[data-role=voile]').onclick = fermerPanneau;
    el.querySelector('[data-role=fermer]').onclick = fermerPanneau;
    el.addEventListener('keydown', function(e) {
      if (e.key !== 'Tab') return;
      var f = uiFocusables(el);
      if (!f.length) return;
      var i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    });
  }
  var meme = _panneau && _panneau.cle === o.cle && !el.hidden;
  var corps = el.querySelector('.pan-corps');
  var haut = meme ? corps.scrollTop : 0;
  var retour = _panneau ? _panneau.retour : document.activeElement;
  el.querySelector('.pan-titre').innerHTML = o.titre || '';
  el.querySelector('.pan-sous').innerHTML = o.sous || '';
  corps.innerHTML = o.html || '';
  var pied = el.querySelector('.pan-pied');
  pied.innerHTML = o.pied || '';
  pied.hidden = !o.pied;
  _panneau = { cle: o.cle, onFermer: o.onFermer, retour: retour };
  el.hidden = false;
  document.body.classList.add('pan-ouvert');
  corps.scrollTop = haut;
  if (!meme) el.querySelector('.pan-boite').focus({ preventScroll: true });
  return el;
}

function panneauOuvert(cle) {
  var el = document.getElementById('panneau');
  return !!(el && !el.hidden && _panneau && (cle === undefined || _panneau.cle === cle));
}

function fermerPanneau() {
  var el = document.getElementById('panneau');
  if (!el || el.hidden) return;
  el.hidden = true;
  document.body.classList.remove('pan-ouvert');
  var p = _panneau;
  _panneau = null;
  if (p && p.onFermer) p.onFermer();
  if (p && p.retour && p.retour.focus && document.contains(p.retour)) try { p.retour.focus({ preventScroll: true }); } catch (e) {}
}

function uiFocusables(el) {
  return Array.prototype.filter.call(el.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex="0"]'), function(x) {
    return !x.disabled && x.offsetParent !== null;
  });
}

// ── Menu d'actions « ⋯ » ──────────────────────────────────────
// items : [{ texte, icone, fn, danger, aide } | '-' | null]. Au téléphone,
// le menu s'ouvre en feuille au bas de l'écran.
var _menu = null;

function ouvrirMenu(ancre, items, titre) {
  if (_menu && _menu.ancre === ancre) { fermerMenu(); return; }
  fermerMenu();
  items = items.filter(Boolean).filter(function(x, i, a) { return x !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-'); });
  var m = document.createElement('div');
  m.className = 'menu-voile' + (estMobile() ? ' menu-bas' : '');
  m.innerHTML = '<div class="menu" role="menu"' + (titre ? ' aria-label="' + uiEchap(titre) + '"' : '') + '>'
    + (titre && estMobile() ? '<div class="menu-titre">' + uiEchap(titre) + '</div>' : '')
    + items.map(function(x, i) {
      return x === '-' ? '<div class="menu-sep" role="separator"></div>'
        : '<button type="button" role="menuitem" class="menu-i' + (x.danger ? ' is-danger' : '') + '" data-i="' + i + '"' + (x.inactif ? ' disabled' : '') + '>'
          + (x.icone ? icone(x.icone) : '<span class="ic"></span>')
          + '<span class="menu-tx">' + uiEchap(x.texte) + (x.aide ? '<small>' + uiEchap(x.aide) + '</small>' : '') + '</span></button>';
    }).join('') + '</div>';
  document.body.appendChild(m);
  var boite = m.firstChild;
  _menu = { el: m, ancre: ancre };
  if (ancre && ancre.setAttribute) ancre.setAttribute('aria-expanded', 'true');
  if (!estMobile() && ancre) {
    var r = ancre.getBoundingClientRect(), l = boite.offsetWidth, h = boite.offsetHeight;
    var x = Math.min(Math.max(8, r.right - l), window.innerWidth - l - 8);
    if (r.left + l < window.innerWidth - 8 && r.left < 280) x = r.left;
    var y = r.bottom + 4;
    if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 4);
    boite.style.left = x + 'px';
    boite.style.top = y + 'px';
  }
  m.addEventListener('mousedown', function(e) { if (e.target === m) { e.preventDefault(); fermerMenu(); } });
  boite.addEventListener('click', function(e) {
    var b = e.target.closest('.menu-i');
    if (!b) return;
    var it = items[Number(b.dataset.i)];
    fermerMenu();
    it.fn();
  });
  m.addEventListener('keydown', function(e) {
    var bs = Array.prototype.slice.call(boite.querySelectorAll('.menu-i:not([disabled])')), i = bs.indexOf(document.activeElement);
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); fermerMenu(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); (bs[i + 1] || bs[0]).focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (bs[i - 1] || bs[bs.length - 1]).focus(); }
    else if (e.key === 'Home') { e.preventDefault(); bs[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); bs[bs.length - 1].focus(); }
  });
  var prem = boite.querySelector('.menu-i:not([disabled])');
  if (prem) prem.focus({ preventScroll: true });
}

function fermerMenu() {
  if (!_menu) return;
  var a = _menu.ancre;
  _menu.el.remove();
  _menu = null;
  if (a && a.removeAttribute) { a.removeAttribute('aria-expanded'); if (document.contains(a)) try { a.focus({ preventScroll: true }); } catch (e) {} }
}
window.addEventListener('resize', fermerMenu);

// ── Presse-papiers ────────────────────────────────────────────
function copierTexte(txt, msg) {
  var ok = function() { toast(msg || 'Copié', 'ok', { icone: 'copy' }); };
  var secours = function() { saisir('Copiez ce texte', { type: txt.length > 80 ? 'textarea' : 'text', valeur: txt, ok: 'Fermer' }); };
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(txt).then(ok, secours);
  secours();
  return Promise.resolve();
}

// ── Fermeture de ce qui est au premier plan ───────────────────
// Rend true si quelque chose était ouvert (bouton « retour » du téléphone, Échap).
function fermerPremierPlan() {
  if (_menu) { fermerMenu(); return true; }
  var dlgs = document.querySelectorAll('dialog[open]');
  if (dlgs.length) { var d = dlgs[dlgs.length - 1]; if (d._rendre) d._rendre(null); else d.close(); return true; }
  var qs = document.getElementById('qs-modal');
  if (qs && !qs.hidden && typeof closeQuickSearch === 'function') { closeQuickSearch(); return true; }
  // Fenêtres classiques de la gestion (classe .open), la plus haute d'abord
  var ouvertes = Array.prototype.slice.call(document.querySelectorAll('.fen.open,#modal.open'));
  if (ouvertes.length) {
    ouvertes.sort(function(a, b) { return (parseInt(getComputedStyle(b).zIndex, 10) || 0) - (parseInt(getComputedStyle(a).zIndex, 10) || 0); });
    var f = ouvertes[0], x = f.querySelector('[data-fermer]');
    if (x) x.click(); else f.classList.remove('open');
    return true;
  }
  if (typeof fermerCoulisse === 'function' && fermerCoulisse()) return true;
  if (panneauOuvert()) { fermerPanneau(); return true; }
  return false;
}
