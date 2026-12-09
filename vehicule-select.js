// Sélecteur véhicule des formulaires publics (contact, rdv, simulateur).
//
// Amélioration progressive : la page garde ses <input type="text"> marque /
// modèle / année / motorisation. Ce script insère des <select> natifs devant
// (marque → modèle en cascade, année), masque les inputs et y recopie la
// valeur choisie : le code d'envoi des pages (lecture de f-marque, f-modele…)
// ne change pas et vehicle.brand / vehicle.model restent des chaînes. Sans JS
// ou sans vehicules-data.js, les champs texte d'origine restent utilisables.
//
// Usage :
//   <div data-vehicule-picker data-marque="f-marque" data-modele="f-modele"
//        data-annee="f-annee" data-moteur="f-moteur" data-carburant="carburant"
//        data-required="true"> … champs … </div>
//   <script src="/vehicules-data.js?v=…"></script>
//   <script src="/vehicule-select.js?v=…"></script>
//
// Aussi exposé (window.AreprogVehicule) :
//   cible(id)               élément visible à marquer en erreur pour l'input id
//   appliquerServices(opts) coche les prestations demandées par ?service=
//   lireSession()           véhicule mémorisé (sessionStorage) ou null
//
// Pré-remplissage : URL (?marque=&modele=&annee=&carburant=&moteur=) >
// sessionStorage (clé areprog_vehicule, effacée à la fermeture de l'onglet) >
// valeurs déjà présentes. Aucune donnée personnelle n'est mémorisée.
(function () {
  'use strict';

  var CLE_SESSION = 'areprog_vehicule';
  var AUTRE = '__autre';
  var D = window.AREPROG_VEHICULES;

  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD')
      .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9#!.]+/g, ' ').trim();
  }

  function track(nom, donnees) {
    try { if (window.umami && typeof window.umami.track === 'function') window.umami.track(nom, donnees); } catch (e) { /* mesure facultative */ }
  }

  function params() {
    try { return new URLSearchParams(location.search); } catch (e) { return { get: function () { return null; } }; }
  }

  function lireSession() {
    try { return JSON.parse(sessionStorage.getItem(CLE_SESSION) || 'null'); } catch (e) { return null; }
  }

  function ecrireSession(veh) {
    try { sessionStorage.setItem(CLE_SESSION, JSON.stringify(veh)); } catch (e) { /* navigation privée */ }
  }

  function canonMarque(s) {
    if (!D) return null;
    var n = norm(s);
    if (!n) return null;
    if (D.alias && D.alias[n]) return D.alias[n];
    var noms = Object.keys(D.marques);
    for (var i = 0; i < noms.length; i++) if (norm(noms[i]) === n) return noms[i];
    return null;
  }

  function modelesDe(marque) {
    var m = D && D.marques[marque];
    return m ? (m.voitures || []).concat(m.utilitaires || []) : [];
  }

  // « golf » → Golf ; « golf gti » → Golf GTI / R ; « golf 7 » → Golf.
  function canonModele(marque, s) {
    var liste = modelesDe(marque);
    var n = norm(s);
    if (!n) return null;
    var i, j, parts, meilleur = null;
    for (i = 0; i < liste.length; i++) if (norm(liste[i]) === n) return liste[i];
    for (i = 0; i < liste.length; i++) {
      parts = liste[i].split('/');
      for (j = 0; j < parts.length; j++) if (norm(parts[j]) === n) return liste[i];
    }
    for (i = 0; i < liste.length; i++) {
      var c = norm(liste[i]);
      if (n.indexOf(c + ' ') === 0 && (!meilleur || c.length > norm(meilleur).length)) meilleur = liste[i];
    }
    return meilleur;
  }

  var CARBURANTS = { 'diesel': 'Diesel', 'gazole': 'Diesel', 'essence': 'Essence', 'hybride': 'Hybride',
    'electrique': 'Électrique', 'gpl e85': 'GPL / E85', 'gpl': 'GPL / E85', 'e85': 'GPL / E85', 'ethanol': 'GPL / E85' };

  function el(tag, attrs, texte) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (texte != null) e.textContent = texte;
    return e;
  }

  function option(valeur, texte) { return el('option', { value: valeur }, texte == null ? valeur : texte); }

  function signaler(input) {
    try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* vieux navigateur */ }
  }

  function nettoyerErreur(e) {
    if (!e) return;
    e.classList.remove('error');
    e.removeAttribute('aria-invalid');
  }

  // Label visible au-dessus de l'input « Autre » (Précisez la marque…).
  function labelAutre(input, texte) {
    var l = el('label', { 'for': input.id, 'class': 'vp-autre-label' }, texte);
    l.hidden = true;
    input.parentNode.insertBefore(l, input);
    return l;
  }

  function init(root) {
    if (root.__vp) return root.__vp;
    var $ = function (id) { return id ? document.getElementById(id) : null; };
    var marqueIn = $(root.getAttribute('data-marque'));
    var modeleIn = $(root.getAttribute('data-modele'));
    var anneeIn = $(root.getAttribute('data-annee'));
    var moteurIn = $(root.getAttribute('data-moteur'));
    var nomCarburant = root.getAttribute('data-carburant');
    var requis = root.getAttribute('data-required') === 'true';
    if (!marqueIn || !modeleIn) return null;

    var labelMarque = document.querySelector('label[for="' + marqueIn.id + '"]');
    var labelModele = document.querySelector('label[for="' + modeleIn.id + '"]');

    function creerSelect(input) {
      var s = el('select', { id: input.id + '-sel', 'class': (input.className + ' vp-select').trim() });
      var desc = input.getAttribute('aria-describedby');
      if (desc) s.setAttribute('aria-describedby', desc);
      if (!input.className && input.getAttribute('aria-label')) s.setAttribute('aria-label', input.getAttribute('aria-label'));
      input.parentNode.insertBefore(s, input);
      return s;
    }

    // ── Marque ────────────────────────────────────────────────
    var selMarque = creerSelect(marqueIn);
    if (requis) { selMarque.required = true; selMarque.setAttribute('aria-required', 'true'); }
    if (!marqueIn.className) selMarque.setAttribute('aria-label', 'Marque du véhicule');
    selMarque.appendChild(option('', 'Choisir la marque'));
    var gPop = el('optgroup', { label: 'Les plus fréquentes' });
    (D.populaires || []).forEach(function (m) { if (D.marques[m]) gPop.appendChild(option(m)); });
    selMarque.appendChild(gPop);
    var gTout = el('optgroup', { label: 'Toutes les marques (A → Z)' });
    Object.keys(D.marques).sort(function (a, b) { return a.localeCompare(b, 'fr'); })
      .forEach(function (m) { gTout.appendChild(option(m)); });
    selMarque.appendChild(gTout);
    selMarque.appendChild(option(AUTRE, 'Autre / je ne trouve pas'));
    var lblMarqueAutre = labelAutre(marqueIn, 'Précisez la marque');
    marqueIn.setAttribute('placeholder', 'Ex. Maserati, Lancia, Lada…');
    marqueIn.classList.add('vp-autre');
    marqueIn.hidden = true;
    if (labelMarque) labelMarque.setAttribute('for', selMarque.id);

    // ── Modèle ────────────────────────────────────────────────
    var selModele = creerSelect(modeleIn);
    if (requis) { selModele.required = true; selModele.setAttribute('aria-required', 'true'); }
    if (!modeleIn.className) selModele.setAttribute('aria-label', 'Modèle du véhicule');
    var lblModeleAutre = labelAutre(modeleIn, 'Précisez le modèle');
    var placeholderModele = modeleIn.getAttribute('placeholder') || '';
    modeleIn.classList.add('vp-autre');
    modeleIn.hidden = true;

    function remplirModeles(marque) {
      selModele.innerHTML = '';
      if (!marque) {
        selModele.appendChild(option('', 'Choisissez d\'abord la marque'));
        selModele.disabled = true;
        return;
      }
      var m = D.marques[marque];
      selModele.appendChild(option('', 'Choisir le modèle'));
      if (m.voitures && m.voitures.length) {
        var gV = el('optgroup', { label: m.utilitaires ? 'Voitures' : 'Modèles' });
        m.voitures.forEach(function (x) { gV.appendChild(option(x)); });
        selModele.appendChild(gV);
      }
      if (m.utilitaires && m.utilitaires.length) {
        var gU = el('optgroup', { label: 'Utilitaires & pick-up' });
        m.utilitaires.forEach(function (x) { gU.appendChild(option(x)); });
        selModele.appendChild(gU);
      }
      selModele.appendChild(option(AUTRE, 'Autre modèle / je ne trouve pas'));
      selModele.disabled = false;
    }

    // ── Motorisation : suggestions non contraignantes ─────────
    var liste = null;
    if (moteurIn) {
      liste = el('datalist', { id: moteurIn.id + '-list' });
      moteurIn.parentNode.appendChild(liste);
      moteurIn.setAttribute('list', liste.id);
      moteurIn.setAttribute('autocomplete', 'off');
    }
    function remplirMoteurs(marque) {
      if (!liste) return;
      liste.innerHTML = '';
      var m = marque && D.marques[marque];
      ((m && m.moteurs) || []).forEach(function (x) { liste.appendChild(option(x)); });
    }

    // ── Année ─────────────────────────────────────────────────
    var selAnnee = null;
    if (anneeIn) {
      selAnnee = creerSelect(anneeIn);
      if (!anneeIn.className) selAnnee.setAttribute('aria-label', 'Année du véhicule');
      selAnnee.appendChild(option('', 'Choisir l\'année'));
      var maxAn = new Date().getFullYear() + 1;
      for (var an = maxAn; an >= 1990; an--) selAnnee.appendChild(option(String(an)));
      selAnnee.appendChild(option('Avant 1990'));
      selAnnee.appendChild(option('', 'Je ne sais pas'));
      anneeIn.hidden = true;
      var labelAnnee = document.querySelector('label[for="' + anneeIn.id + '"]');
      if (labelAnnee) labelAnnee.setAttribute('for', selAnnee.id);
    }
    function setAnnee(v) {
      if (!selAnnee) return;
      v = String(v || '').trim();
      if (v && !Array.prototype.some.call(selAnnee.options, function (o) { return o.value === v; })) {
        if (!/^\d{4}$/.test(v)) v = '';
        else if (+v < 1990) v = 'Avant 1990';
        else selAnnee.insertBefore(option(v), selAnnee.options[1]);
      }
      selAnnee.value = v;
      anneeIn.value = v;
    }

    // ── États ─────────────────────────────────────────────────
    function afficherModeleLibre(libre, texte) {
      // libre = la marque est « Autre » : plus de liste de modèles.
      selModele.hidden = libre;
      modeleIn.hidden = false;
      lblModeleAutre.hidden = libre;
      if (labelModele) labelModele.setAttribute('for', libre ? modeleIn.id : selModele.id);
      modeleIn.setAttribute('placeholder', libre ? (placeholderModele || 'Modèle') : 'Ex. Golf 4 Cabriolet, 106 GTI…');
      modeleIn.value = texte || '';
    }

    function cacherModeleLibre() {
      selModele.hidden = false;
      modeleIn.hidden = true;
      lblModeleAutre.hidden = true;
      if (labelModele) labelModele.setAttribute('for', selModele.id);
    }

    function setMarque(valeur, texteLibre) {
      if (valeur === AUTRE) {
        selMarque.value = AUTRE;
        marqueIn.hidden = false;
        lblMarqueAutre.hidden = false;
        marqueIn.value = texteLibre || '';
        remplirModeles('');
        remplirMoteurs('');
        afficherModeleLibre(true, '');
      } else {
        selMarque.value = valeur || '';
        marqueIn.hidden = true;
        lblMarqueAutre.hidden = true;
        marqueIn.value = valeur || '';
        remplirModeles(valeur);
        remplirMoteurs(valeur);
        cacherModeleLibre();
        modeleIn.value = '';
      }
      nettoyerErreur(selMarque);
      nettoyerErreur(selModele);
      signaler(marqueIn);
      signaler(modeleIn);
    }

    function setModele(valeur, texteLibre) {
      if (selMarque.value === AUTRE) {
        modeleIn.value = texteLibre || (valeur === AUTRE ? '' : valeur || '');
      } else if (valeur === AUTRE) {
        selModele.value = AUTRE;
        afficherModeleLibre(false, texteLibre);
      } else {
        selModele.value = valeur || '';
        cacherModeleLibre();
        modeleIn.value = valeur || '';
      }
      nettoyerErreur(selModele);
      signaler(modeleIn);
    }

    function radios() {
      return nomCarburant ? root.querySelectorAll('input[type="radio"][name="' + nomCarburant + '"]') : [];
    }
    function carburant() {
      var r = Array.prototype.filter.call(radios(), function (x) { return x.checked; })[0];
      return r ? r.value : '';
    }
    function setCarburant(v) {
      var c = CARBURANTS[norm(v)] || v;
      Array.prototype.forEach.call(radios(), function (x) { x.checked = norm(x.value) === norm(c); });
      majNoteElec();
    }
    var noteElec = root.querySelector('[data-vp-note-elec]');
    function majNoteElec() { if (noteElec) noteElec.hidden = carburant() !== 'Électrique'; }

    function valeur() {
      return {
        marque: marqueIn.value.trim(),
        modele: modeleIn.value.trim(),
        annee: anneeIn ? anneeIn.value.trim() : '',
        carburant: carburant(),
        moteur: moteurIn ? moteurIn.value.trim() : ''
      };
    }
    // Pas d'écriture pendant l'initialisation : les remises à zéro du
    // départ écraseraient le véhicule mémorisé avant qu'on l'ait relu.
    var pret = false;
    function memoriser() { if (pret) ecrireSession(valeur()); }

    // ── Évènements ────────────────────────────────────────────
    selMarque.addEventListener('change', function () {
      setMarque(selMarque.value);
      if (selMarque.value === AUTRE) { marqueIn.focus(); track('vehicule-autre', { niveau: 'marque' }); }
      memoriser();
    });
    selModele.addEventListener('change', function () {
      setModele(selModele.value);
      if (selModele.value === AUTRE) { modeleIn.focus(); track('vehicule-autre', { niveau: 'modele' }); }
      memoriser();
    });
    if (selAnnee) selAnnee.addEventListener('change', function () { anneeIn.value = selAnnee.value; memoriser(); });
    [marqueIn, modeleIn, moteurIn].forEach(function (i) { if (i) i.addEventListener('input', memoriser); });
    Array.prototype.forEach.call(radios(), function (r) {
      r.addEventListener('change', function () { majNoteElec(); memoriser(); });
    });

    // ── Pré-remplissage : URL > session > valeurs présentes ───
    function appliquer(v) {
      if (!v) return;
      if (v.marque) {
        var cm = canonMarque(v.marque);
        setMarque(cm || AUTRE, cm ? '' : v.marque);
        if (v.modele) {
          var cmod = cm ? canonModele(cm, v.modele) : null;
          setModele(cmod || AUTRE, cmod ? '' : v.modele);
        }
      }
      if (v.annee) setAnnee(v.annee);
      if (v.carburant) setCarburant(v.carburant);
      if (v.moteur && moteurIn) moteurIn.value = v.moteur;
    }

    var p = params();
    var depuisUrl = {
      marque: p.get('marque'), modele: p.get('modele'), annee: p.get('annee'),
      carburant: p.get('carburant'), moteur: p.get('moteur')
    };
    var urlUtile = Object.keys(depuisUrl).some(function (k) { return depuisUrl[k]; });
    var existant = { marque: marqueIn.value, modele: modeleIn.value, annee: anneeIn && anneeIn.value, moteur: moteurIn && moteurIn.value };

    var session = lireSession();
    setMarque('');
    if (selAnnee) setAnnee('');
    if (urlUtile && session && depuisUrl.marque && norm(depuisUrl.marque) !== norm(session.marque)) session = null;
    appliquer(existant.marque ? existant : null);
    appliquer(session);
    appliquer(urlUtile ? depuisUrl : null);
    majNoteElec();
    pret = true;
    if (urlUtile) memoriser();

    var api = {
      valeur: valeur,
      setMarque: function (m) { var c = canonMarque(m); setMarque(c || AUTRE, c ? '' : m); memoriser(); },
      aMarque: function () { return !!marqueIn.value.trim(); }
    };
    root.__vp = api;
    return api;
  }

  // ── Prestations demandées par ?service= ──────────────────────
  // Valeurs = libellés EXACTS des cases à cocher (lead-capture s'appuie dessus
  // pour le brouillon de devis). `pack` : ajouté en tête du message pour que
  // l'atelier applique le tarif pack. `texte` : prestation sans case dédiée,
  // ajoutée au message. Inventaire des ?service= du site : stage1, stage2,
  // e85, conso, egr, fap, adblue, diagnostic, odis, bmw, swirl, pack-s1-e85,
  // pack-s1-egr, pack-s1-fap, pack-s1-adblue, pack-complet (+ slugs prévus
  // pour les pages qui n'en passent pas encore).
  var E85 = 'Conversion E85 bioéthanol (−40% carburant)';
  var SERVICES = {
    'stage1': { label: 'Stage 1', cases: ['Stage 1'] },
    'stage2': { label: 'Stage 2', cases: ['Stage 2'] },
    'e85': { label: 'Conversion E85', cases: [E85] },
    'conso': { label: 'Optimisation consommation', cases: ['Optimisation consommation (−15%)'] },
    'egr': { label: 'Désactivation EGR', cases: ['Désactivation EGR'] },
    'fap': { label: 'Désactivation FAP', cases: ['Désactivation FAP'] },
    'adblue': { label: 'Désactivation AdBlue', cases: ['Désactivation AdBlue'] },
    'diagnostic': { label: 'Diagnostic électronique', cases: ['Diagnostic électronique multimarque'] },
    'odis': { label: 'Diagnostic ODIS VAG', cases: ['Diagnostic ODIS VAG officiel'] },
    'bmw': { label: 'Diagnostic BMW (ISTA)', cases: ['Diagnostic électronique multimarque'], texte: 'Prestation : diagnostic BMW / Mini (ISTA)', marque: 'BMW' },
    'swirl': { label: 'Volets de turbulence (swirl)', texte: 'Prestation : volets de turbulence (swirl)' },
    'pack-s1-e85': { label: 'Pack Stage 1 + E85', cases: ['Stage 1', E85], pack: 'Stage 1 + E85' },
    'pack-s1-egr': { label: 'Pack Stage 1 + EGR', cases: ['Stage 1', 'Désactivation EGR'], pack: 'Stage 1 + EGR' },
    'pack-s1-fap': { label: 'Pack Stage 1 + FAP', cases: ['Stage 1', 'Désactivation FAP'], pack: 'Stage 1 + FAP' },
    'pack-s1-adblue': { label: 'Pack Stage 1 + AdBlue', cases: ['Stage 1', 'Désactivation AdBlue'], pack: 'Stage 1 + AdBlue' },
    'pack-complet': { label: 'Pack complet', cases: ['Stage 1', 'Désactivation EGR', 'Désactivation FAP'], pack: 'Stage 1 + EGR + FAP' },
    'tcu': { label: 'Reprogrammation boîte de vitesse', texte: 'Prestation : reprogrammation boîte de vitesse (TCU)' },
    'boite-vitesse': { label: 'Reprogrammation boîte de vitesse', texte: 'Prestation : reprogrammation boîte de vitesse (TCU)' },
    'carplay': { label: 'Activation CarPlay', texte: 'Prestation : activation CarPlay / Android Auto' },
    'bcm2': { label: 'Réparation BCM2 Audi', texte: 'Prestation : réparation BCM2 Audi (J393)' },
    'cas3': { label: 'Réparation CAS3 BMW / MINI', texte: 'Prestation : réparation module CAS3 BMW / MINI' },
    'vidange-bva': { label: 'Vidange boîte automatique', texte: 'Prestation : vidange boîte automatique' },
    'deblocage': { label: 'Déblocage calculateur', texte: 'Prestation : déblocage calculateur' }
  };

  // opts : { form, message (textarea), banner (élément masqué), picker (root) }
  // Renvoie la liste des libellés appliqués (vide si aucun ?service= reconnu).
  function appliquerServices(opts) {
    opts = opts || {};
    var brut = params().get('service');
    if (!brut) return [];
    var form = opts.form || document;
    var lignes = [];
    var labels = [];
    brut.split(',').forEach(function (slug) {
      var s = SERVICES[norm(slug).replace(/ /g, '-')];
      if (!s) return;
      labels.push(s.label);
      var manquantes = [];
      (s.cases || []).forEach(function (valeur) {
        var cb = Array.prototype.filter.call(form.querySelectorAll('input[type="checkbox"][name="prestation"]'),
          function (x) { return x.value === valeur; })[0];
        if (cb) {
          if (!cb.checked) {
            cb.checked = true;
            try { cb.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) { /* */ }
          }
        } else manquantes.push(valeur);
      });
      if (s.pack) lignes.push('Pack demandé : ' + s.pack);
      if (s.texte) lignes.push(s.texte);
      else if (manquantes.length) lignes.push('Prestation : ' + manquantes.join(', '));
      if (s.marque && opts.picker && opts.picker.__vp && !opts.picker.__vp.aMarque()) opts.picker.__vp.setMarque(s.marque);
    });
    if (!labels.length) return [];
    var msg = opts.message;
    if (msg && lignes.length) {
      var nouvelles = lignes.filter(function (l) { return msg.value.indexOf(l) === -1; });
      if (nouvelles.length) msg.value = nouvelles.join('\n') + (msg.value ? '\n' + msg.value : '');
    }
    if (opts.banner) {
      var b = opts.banner.querySelector('[data-vp-service]') || opts.banner;
      b.textContent = labels.join(' + ');
      opts.banner.hidden = false;
    }
    track('prefill', { service: brut.slice(0, 40) });
    return labels;
  }

  function cible(id) {
    var e = document.getElementById(id);
    if (e && e.hidden) return document.getElementById(id + '-sel') || e;
    return e;
  }

  window.AreprogVehicule = {
    init: init,
    cible: cible,
    appliquerServices: appliquerServices,
    lireSession: lireSession,
    services: SERVICES,
    canonMarque: canonMarque,
    canonModele: canonModele
  };

  if (D && D.marques) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-vehicule-picker]'), function (root) {
      try {
        init(root);
        root.classList.add('vp-pret');
      } catch (e) {
        // En cas de bug, on laisse les champs texte d'origine.
        if (window.console) console.warn('vehicule-select', e);
      }
    });
  }
})();
