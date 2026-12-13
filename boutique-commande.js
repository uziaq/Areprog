/* AREPROG — tunnel de commande de la boutique (/boutique/commande).
   Lit le catalogue (window.BOUTIQUE), l'espace client (window.RepCompte),
   puis demande à la fonction `reparation` (action 'commande') de créer la
   commande et la session de paiement Stripe : les montants sont recalculés
   côté serveur, ceux affichés ici ne servent qu'au récapitulatif. */
(function () {
  var B = window.BOUTIQUE, R = window.RepCompte;
  if (!B || !R) return;
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var eur = function (n) { return (Math.round(n) === n ? String(n) : n.toFixed(2).replace('.', ',')) + ' €'; };

  // ── 1. Calculateur et option ──
  var sel = $('f-produit');
  sel.innerHTML = B.PRODUITS.map(function (p) {
    return '<option value="' + p.slug + '">' + esc(p.marque + ' ' + p.famille + ' · ' + p.moteurs) + '</option>';
  }).join('');
  if (B.trouver(params.get('p'))) sel.value = params.get('p');
  if (params.get('o') === 'vierge') document.querySelector('input[name="option"][value="vierge"]').checked = true;
  if (params.get('paiement') === 'abandon') $('bt-annule').hidden = false;

  function produit() { return B.trouver(sel.value); }
  function option() { return document.querySelector('input[name="option"]:checked').value; }
  function livraison() { return document.querySelector('input[name="livraison"]:checked').value; }

  function options() {
    var p = produit();
    $('o-clonage').textContent = eur(p.prixEtat) + ' TTC + clonage ' + eur(B.CONFIG.CLONAGE_TTC) + ' payé avant le renvoi. Vous nous envoyez votre calculateur d\'origine.';
    $('o-vierge').textContent = eur(p.prixVierge) + ' TTC. Immo off, à programmer avec le logiciel de votre véhicule.';
    $('ref-req').hidden = option() !== 'clonage';
  }

  // ── 3. Livraison ──
  $('f-autre-adr').addEventListener('change', function () { $('adr-champs').hidden = !this.checked; });

  // ── Compte ──
  function blocCompte() {
    var c = R.connecte() && R.compte();
    $('b-compte').hidden = !!c;
    if (c) {
      $('t-compte').innerHTML = '<span>Au nom de</span><b>' + esc(c.prenom + ' ' + c.nom) + (c.type === 'pro' ? ' · ' + esc(c.societe) : '') + '</b>'
        + '<small>' + esc(c.adresse + ', ' + c.cp + ' ' + c.ville) + '</small><button type="button" class="rc-lien" id="b-sortir">Ce n\'est pas moi</button>';
      $('b-sortir').addEventListener('click', function () { R.deconnecter(); blocCompte(); });
    } else {
      $('t-compte').innerHTML = '<span>Espace client</span><b>À créer ou à ouvrir (étape 4)</b>';
      R.monterAcces($('acces'), {
        onConnecte: function () { blocCompte(); $('t-err').textContent = ''; $('t-compte').scrollIntoView({ block: 'center', behavior: 'smooth' }); },
      });
    }
  }

  // ── Récapitulatif ──
  function recap() {
    var p = produit(), o = option(), l = livraison(), m = B.prix(p, o, l);
    options();
    $('adr-bloc').hidden = l !== 'envoi';
    $('t-nom').textContent = B.nom(p);
    $('t-opt').textContent = B.OPTIONS[o].nom;
    $('t-lignes').innerHTML = '<tr><td>Calculateur ' + (o === 'clonage' ? 'dans l\'état' : 'vierge immo off') + '</td><td>' + eur(m.calculateur) + '</td></tr>'
      + '<tr><td>' + (l === 'envoi' ? 'Envoi suivi' : 'Retrait à l\'atelier') + '</td><td>' + (m.livraison ? eur(m.livraison) : 'offert') + '</td></tr>'
      + (m.plusTard ? '<tr class="later"><td>Clonage, payé avant le renvoi</td><td>' + eur(m.plusTard) + '</td></tr>' : '');
    $('t-maintenant').innerHTML = '<span>À payer maintenant</span><b>' + eur(m.maintenant) + ' TTC</b>';
    $('t-plustard').textContent = m.plusTard
      ? 'Puis ' + eur(m.plusTard) + ' TTC de clonage, réglés par carte depuis votre espace une fois le clone prêt. Total ' + eur(m.total) + ' TTC.'
      : 'Rien d\'autre à payer.';
  }
  sel.addEventListener('change', recap);
  document.querySelectorAll('input[name="option"], input[name="livraison"]').forEach(function (r) { r.addEventListener('change', recap); });

  // ── Paiement ──
  function erreur(msg, el) {
    $('t-err').textContent = msg;
    if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (el.focus) setTimeout(function () { el.focus({ preventScroll: true }); }, 300); }
    return false;
  }
  function cible(id) { return (window.AreprogVehicule && window.AreprogVehicule.cible) ? window.AreprogVehicule.cible(id) : $(id); }

  $('b-payer').addEventListener('click', function () {
    $('t-err').textContent = '';
    var o = option(), l = livraison();
    if (!$('f-marque').value.trim()) return erreur('Indiquez la marque du véhicule (étape 2).', cible('f-marque'));
    if (!$('f-modele').value.trim()) return erreur('Indiquez le modèle du véhicule (étape 2).', cible('f-modele'));
    if (o === 'clonage' && !$('f-ref').value.trim()) return erreur('Indiquez les références de votre calculateur d\'origine (étape 2) : elles sont nécessaires au clonage.', $('f-ref'));
    var autre = l === 'envoi' && $('f-autre-adr').checked;
    if (autre && ['f-r-nom', 'f-r-adresse', 'f-r-cp', 'f-r-ville'].some(function (id) { return !$(id).value.trim(); })) return erreur('Complétez l\'adresse de livraison (étape 3).', $('f-r-nom'));
    if (!R.connecte()) return erreur('Créez votre espace client ou connectez-vous (étape 4) : la commande est établie à votre nom.', $('b-compte'));
    if (!$('f-cgv').checked) return erreur('Merci d\'accepter les conditions de vente.', $('f-cgv'));
    var btn = $('b-payer'); btn.disabled = true; btn.textContent = 'Redirection vers le paiement…';
    R.api('commande', {
      produit: sel.value, option: o, livraison: l,
      ref: $('f-ref').value.trim(),
      vehicule: { marque: $('f-marque').value.trim(), modele: $('f-modele').value.trim(), annee: $('f-annee').value.trim(), moteur: $('f-moteur').value.trim(), vin: $('f-vin').value.trim() },
      adresse: autre ? { nom: $('f-r-nom').value.trim(), adresse: $('f-r-adresse').value.trim(), cp: $('f-r-cp').value.trim(), ville: $('f-r-ville').value.trim() } : null,
      cgv: true, website: $('f-website').value,
      page: location.pathname + location.search,
    }).then(function (j) {
      if (j.url) location.href = j.url;
      else throw new Error('Paiement indisponible pour le moment.');
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = 'Payer par carte';
      if (e.session === false) { blocCompte(); return erreur('Votre session a expiré : reconnectez-vous (étape 4).', $('b-compte')); }
      erreur(e.message && e.message !== 'Failed to fetch' ? e.message : 'La commande a échoué. Réessayez ou appelez-nous au 06 67 92 46 30.');
    });
  });

  blocCompte();
  recap();
})();
