// Espace client de la réparation (/reparation/compte et /reparation/demande).
//
// window.RepCompte :
//   api(action, donnees)      → Promise du JSON de netlify/function/reparation
//                               (jeton de session joint automatiquement ; une
//                               réponse 401 « session: false » efface le jeton)
//   connecte()                → true si un jeton est mémorisé
//   compte()                  → dernier compte connu (localStorage) ou null
//   deconnecter()
//   monterAcces(el, options)  → formulaire « Créer mon espace / Me connecter /
//                               Mot de passe oublié » dans el ; options :
//                               { onConnecte(compte), titre, typeInitial:'pro',
//                                 vueInitiale: 'inscription' | 'connexion' }
//
// Le jeton (signé côté serveur, 30 jours) est gardé dans localStorage : pas de
// cookie, donc rien à déclarer. Aucune autre donnée personnelle n'est stockée
// hors du compte affiché.
(function () {
  'use strict';
  var URL_FN = '/.netlify/functions/reparation';
  var CLE = 'areprog_rep_session';
  var CLE_COMPTE = 'areprog_rep_compte';

  function lire(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function ecrire(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* navigation privée */ } }

  function memoriser(j) {
    if (j && j.jeton) ecrire(CLE, j.jeton);
    if (j && j.compte) ecrire(CLE_COMPTE, JSON.stringify(j.compte));
  }

  function deconnecter() { ecrire(CLE, null); ecrire(CLE_COMPTE, null); }

  function api(action, donnees) {
    var corps = Object.assign({ action: action, page: location.pathname }, donnees || {});
    var h = { 'Content-Type': 'application/json' };
    var jeton = lire(CLE);
    if (jeton) h.Authorization = 'Bearer ' + jeton;
    return fetch(URL_FN, { method: 'POST', headers: h, body: JSON.stringify(corps) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401 && j.session === false) deconnecter();
          if (!r.ok) { var e = new Error(j.error || 'Erreur ' + r.status); e.status = r.status; e.session = j.session; throw e; }
          memoriser(j);
          return j;
        });
      });
  }

  function compte() { try { return JSON.parse(lire(CLE_COMPTE) || 'null'); } catch (e) { return null; } }

  // ── Formulaire d'accès ────────────────────────────────────────────────
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function champ(id, label, attrs, requis) {
    return '<div class="rc-fg"><label for="' + id + '">' + label + (requis ? ' <i aria-hidden="true">*</i>' : '') + '</label>'
      + '<input id="' + id + '" class="rc-input" ' + (attrs || '') + (requis ? ' required' : '') + '/></div>';
  }

  function monterAcces(el, o) {
    o = o || {};
    var uid = 'rc' + Math.random().toString(36).slice(2, 7);
    var $ = function (s) { return el.querySelector(s); };
    el.innerHTML =
      '<div class="rc-acces">'
      + (o.titre ? '<p class="rc-titre">' + esc(o.titre) + '</p>' : '')
      + '<div class="rc-onglets" role="tablist">'
      + '<button type="button" role="tab" data-vue="inscription">Créer mon espace</button>'
      + '<button type="button" role="tab" data-vue="connexion">J\'ai déjà un espace</button>'
      + '</div>'
      // Inscription
      + '<form class="rc-vue" data-vue="inscription" novalidate>'
      + '<div class="rc-types" role="radiogroup" aria-label="Type de compte">'
      + '<label><input type="radio" name="' + uid + '-type" value="part" checked/><span><b>Particulier</b><small>Prix TTC affichés</small></span></label>'
      + '<label><input type="radio" name="' + uid + '-type" value="pro"/><span><b>Professionnel</b><small>HT −10 %, facture société</small></span></label>'
      + '</div>'
      + '<div class="rc-pro" hidden>'
      + '<div class="rc-row">' + champ(uid + '-societe', 'Raison sociale', 'autocomplete="organization" maxlength="120"', true)
      + champ(uid + '-siret', 'SIRET', 'inputmode="numeric" maxlength="17" placeholder="14 chiffres"', true) + '</div>'
      + champ(uid + '-tva', 'N° de TVA intracommunautaire', 'maxlength="20" placeholder="FR…"')
      + '</div>'
      + '<div class="rc-row">' + champ(uid + '-prenom', 'Prénom', 'autocomplete="given-name" maxlength="60"', true)
      + champ(uid + '-nom', 'Nom', 'autocomplete="family-name" maxlength="60"', true) + '</div>'
      + '<div class="rc-row">' + champ(uid + '-email', 'E-mail', 'type="email" autocomplete="email" maxlength="120"', true)
      + champ(uid + '-tel', 'Téléphone', 'type="tel" autocomplete="tel" maxlength="30"', true) + '</div>'
      + champ(uid + '-adresse', 'Adresse', 'autocomplete="street-address" maxlength="160"', true)
      + '<div class="rc-row rc-row-cp">' + champ(uid + '-cp', 'Code postal', 'autocomplete="postal-code" inputmode="numeric" maxlength="10"', true)
      + champ(uid + '-ville', 'Ville', 'autocomplete="address-level2" maxlength="80"', true) + '</div>'
      + '<div class="rc-fg"><label for="' + uid + '-mdp">Mot de passe <i aria-hidden="true">*</i></label>'
      + '<div class="rc-mdp"><input id="' + uid + '-mdp" class="rc-input" type="password" autocomplete="new-password" minlength="8" maxlength="200" required/>'
      + '<button type="button" class="rc-voir" aria-label="Afficher le mot de passe">Voir</button></div>'
      + '<small class="rc-aide">8 caractères minimum.</small></div>'
      + '<p class="rc-err" role="alert"></p>'
      + '<button type="submit" class="btn btn-primary rc-go">Ouvrir mon espace</button>'
      + '<p class="rc-note">Ouverture immédiate. Vos coordonnées servent à la fiche de prise en charge et au retour du boîtier.</p>'
      + '</form>'
      // Connexion
      + '<form class="rc-vue" data-vue="connexion" novalidate hidden>'
      + champ(uid + '-lemail', 'E-mail', 'type="email" autocomplete="email" maxlength="120"', true)
      + '<div class="rc-fg"><label for="' + uid + '-lmdp">Mot de passe <i aria-hidden="true">*</i></label>'
      + '<div class="rc-mdp"><input id="' + uid + '-lmdp" class="rc-input" type="password" autocomplete="current-password" maxlength="200" required/>'
      + '<button type="button" class="rc-voir" aria-label="Afficher le mot de passe">Voir</button></div></div>'
      + '<p class="rc-err" role="alert"></p>'
      + '<button type="submit" class="btn btn-primary rc-go">Me connecter</button>'
      + '<button type="button" class="rc-lien" data-aller="oubli">Mot de passe oublié ?</button>'
      + '</form>'
      // Oubli
      + '<form class="rc-vue" data-vue="oubli" novalidate hidden>'
      + '<p class="rc-note" style="margin-top:0">Indiquez l\'e-mail de votre espace : vous recevez un lien pour choisir un nouveau mot de passe (valable 1 heure).</p>'
      + champ(uid + '-oemail', 'E-mail', 'type="email" autocomplete="email" maxlength="120"', true)
      + '<p class="rc-err" role="alert"></p><p class="rc-ok" role="status"></p>'
      + '<button type="submit" class="btn btn-primary rc-go">Recevoir le lien</button>'
      + '<button type="button" class="rc-lien" data-aller="connexion">← Retour à la connexion</button>'
      + '</form>'
      + '</div>';

    function vue(v) {
      el.querySelectorAll('.rc-vue').forEach(function (f) { f.hidden = f.getAttribute('data-vue') !== v; });
      el.querySelectorAll('.rc-onglets button').forEach(function (b) {
        var actif = b.getAttribute('data-vue') === v || (v === 'oubli' && b.getAttribute('data-vue') === 'connexion');
        b.setAttribute('aria-selected', actif ? 'true' : 'false');
      });
    }
    el.querySelectorAll('[data-vue]').forEach(function (b) { if (b.tagName === 'BUTTON') b.addEventListener('click', function () { vue(b.getAttribute('data-vue')); }); });
    el.querySelectorAll('[data-aller]').forEach(function (b) { b.addEventListener('click', function () { vue(b.getAttribute('data-aller')); }); });
    el.querySelectorAll('.rc-voir').forEach(function (b) {
      b.addEventListener('click', function () {
        var i = b.previousElementSibling; var montre = i.type === 'password';
        i.type = montre ? 'text' : 'password'; b.textContent = montre ? 'Masquer' : 'Voir';
      });
    });

    var proBox = $('.rc-pro');
    function typeChoisi() { var r = el.querySelector('input[name="' + uid + '-type"]:checked'); return r ? r.value : 'part'; }
    el.querySelectorAll('input[name="' + uid + '-type"]').forEach(function (r) {
      r.addEventListener('change', function () { proBox.hidden = typeChoisi() !== 'pro'; });
    });
    if (o.typeInitial === 'pro') { el.querySelector('input[name="' + uid + '-type"][value="pro"]').checked = true; proBox.hidden = false; }
    vue(o.vueInitiale === 'connexion' ? 'connexion' : 'inscription');

    function val(id) { var i = document.getElementById(uid + '-' + id); return i ? i.value.trim() : ''; }

    function envoyer(form, action, donnees, verifier) {
      var err = form.querySelector('.rc-err');
      var bouton = form.querySelector('.rc-go');
      err.textContent = '';
      form.querySelectorAll('.rc-input').forEach(function (i) { i.classList.remove('rc-invalide'); });
      var manque = verifier();
      if (manque) {
        err.textContent = manque.msg;
        if (manque.el) { manque.el.classList.add('rc-invalide'); manque.el.focus(); }
        return Promise.resolve(null);
      }
      bouton.disabled = true;
      var texte = bouton.textContent; bouton.textContent = 'Un instant…';
      return api(action, donnees).then(function (j) {
        bouton.disabled = false; bouton.textContent = texte;
        return j;
      }, function (e) {
        bouton.disabled = false; bouton.textContent = texte;
        err.textContent = e.message || 'Connexion impossible. Réessayez.';
        return null;
      });
    }

    function premierVide(form) {
      var vides = Array.prototype.filter.call(form.querySelectorAll('.rc-input[required]'), function (i) {
        return !i.closest('[hidden]') && !i.value.trim();
      });
      return vides.length ? { msg: 'Merci de compléter les champs marqués d\'un astérisque.', el: vides[0] } : null;
    }

    $('form[data-vue="inscription"]').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = ev.currentTarget;
      var type = typeChoisi();
      var d = {
        type: type, prenom: val('prenom'), nom: val('nom'), email: val('email'), tel: val('tel'),
        adresse: val('adresse'), cp: val('cp'), ville: val('ville'), motDePasse: document.getElementById(uid + '-mdp').value,
        societe: val('societe'), siret: val('siret').replace(/\s/g, ''), tva: val('tva'),
      };
      envoyer(f, 'inscription', d, function () {
        var v = premierVide(f); if (v) return v;
        if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(d.email)) return { msg: 'Adresse e-mail invalide.', el: document.getElementById(uid + '-email') };
        if (type === 'pro' && !/^\d{14}$/.test(d.siret)) return { msg: 'Le SIRET compte 14 chiffres.', el: document.getElementById(uid + '-siret') };
        if (d.motDePasse.length < 8) return { msg: 'Mot de passe : 8 caractères minimum.', el: document.getElementById(uid + '-mdp') };
        return null;
      }).then(function (j) { if (j && o.onConnecte) o.onConnecte(j.compte, true); });
    });

    $('form[data-vue="connexion"]').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = ev.currentTarget;
      envoyer(f, 'connexion', { email: val('lemail'), motDePasse: document.getElementById(uid + '-lmdp').value }, function () { return premierVide(f); })
        .then(function (j) { if (j && o.onConnecte) o.onConnecte(j.compte, false); });
    });

    $('form[data-vue="oubli"]').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var f = ev.currentTarget;
      f.querySelector('.rc-ok').textContent = ''; // pas de « le lien vient de partir » à côté d'un refus
      envoyer(f, 'oubli', { email: val('oemail') }, function () { return premierVide(f); }).then(function (j) {
        if (j) f.querySelector('.rc-ok').textContent = 'Si un espace existe avec cet e-mail, le lien vient de partir. Pensez à vérifier les indésirables.';
      });
    });
  }

  window.RepCompte = {
    api: api,
    connecte: function () { return !!lire(CLE); },
    compte: compte,
    deconnecter: deconnecter,
    monterAcces: monterAcces,
  };
})();
