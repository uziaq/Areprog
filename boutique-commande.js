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
  if (params.get('o') === 'vierge' || params.get('o') === 'etat') document.querySelector('input[name="option"][value="' + params.get('o') + '"]').checked = true;
  if (params.get('paiement') === 'abandon') $('bt-annule').hidden = false;

  function produit() { return B.trouver(sel.value); }
  function option() { return document.querySelector('input[name="option"]:checked').value; }
  function livraison() { return document.querySelector('input[name="livraison"]:checked').value; }

  // ── Compte pro : tarif revendeur (−REMISE_PRO % HT) et, si activé, paiement à 30 jours ──
  var cond = null; // réponse de l'action 'conditionsPro' pour le compte connecté
  function estPro() { var c = R.connecte() && R.compte(); return !!(c && c.type === 'pro'); }
  function profil() { return estPro() ? 'pro' : undefined; }
  function aTerme() { var r = document.querySelector('input[name="paiement"]:checked'); return !!(cond && cond.paiement30j && r && r.value === '30j'); }
  function chargerConditions() {
    cond = null;
    if (!estPro()) { recap(); return; }
    R.api('conditionsPro', {}).then(function (j) { cond = j; recap(); }).catch(function () { cond = null; recap(); });
  }
  function prixTexte(ttc) {
    // Compte pro : prix HT remisé en premier, c'est ce que compare un garage.
    if (!estPro()) return eur(ttc) + ' TTC';
    var r = B.remisePro(ttc, B.CONFIG.REMISE_PRO);
    return eur(r.ht) + ' HT pro (' + eur(r.ttc) + ' TTC)';
  }

  function options() {
    var p = produit(), pc = B.prix(p, 'clonage', 'envoi', profil());
    $('o-clonage').textContent = prixTexte(p.prixEtat) + ' + clonage ' + eur(pc.plusTard) + ' TTC ' + (aTerme() ? 'facturé au renvoi' : 'payé avant le renvoi') + '. Vous nous envoyez votre calculateur d\'origine.';
    $('o-etat').textContent = prixTexte(p.prixEtat) + '. Sans clonage : à adapter à votre véhicule par votre garagiste.';
    $('o-vierge').textContent = prixTexte(p.prixVierge) + '. Immo off, à programmer avec le logiciel de votre véhicule.';
    $('ref-req').hidden = option() !== 'clonage';
  }

  // ── 2. Véhicule : seulement les marques, modèles et années compatibles avec le calculateur choisi ──
  var AUTRE = '__autre';
  var MARQUES2 = ['Alfa Romeo', 'Land Rover'];
  function decouper(m) {
    if (/^DS\s?\d/.test(m)) return { marque: 'DS', modele: m };
    if (/^Camping-car/i.test(m)) return { marque: 'Camping-car', modele: m.replace(/^Camping-cars?\s*/i, '').replace(/^sur base\s*/i, 'Base ') || m };
    for (var i = 0; i < MARQUES2.length; i++) if (m.indexOf(MARQUES2[i] + ' ') === 0) return { marque: MARQUES2[i], modele: m.slice(MARQUES2[i].length + 1) };
    var k = m.indexOf(' ');
    return k < 0 ? { marque: m, modele: '' } : { marque: m.slice(0, k), modele: m.slice(k + 1) };
  }
  function vehicules() {
    var parMarque = {};
    produit().modeles.forEach(function (m) {
      var d = decouper(m);
      (parMarque[d.marque] = parMarque[d.marque] || []).push(d.modele || d.marque);
    });
    return parMarque;
  }
  function remplirMarques() {
    var v = vehicules(), avant = $('f-marque').value;
    var marques = Object.keys(v).sort(function (a, b) { return a.localeCompare(b, 'fr'); });
    $('f-marque').innerHTML = '<option value="">Choisir la marque</option>' + marques.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join('');
    if (v[avant]) $('f-marque').value = avant;
    remplirModeles();
  }
  function remplirModeles() {
    var v = vehicules(), m = $('f-marque').value, avant = $('f-modele').value;
    var liste = m ? v[m].slice().sort(function (a, b) { return a.localeCompare(b, 'fr', { numeric: true }); }) : [];
    $('f-modele').disabled = !m;
    $('f-modele').innerHTML = m
      ? '<option value="">Choisir le modèle</option>' + liste.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '<option value="' + AUTRE + '">Autre version de ' + esc(m) + '…</option>'
      : '<option value="">D\'abord la marque</option>';
    if (avant && (liste.indexOf(avant) >= 0 || avant === AUTRE)) $('f-modele').value = avant;
    $('modele-autre').hidden = $('f-modele').value !== AUTRE;
    remplirAnnees();
  }
  // Années où ce calculateur a été monté (un an de marge) et où le modèle a été
  // vendu (vehicules-data.js). « Je ne sais pas » reste toujours possible.
  function remplirAnnees() {
    var V = window.AreprogVehicule, modele = $('f-modele').value, avant = $('f-annee').value;
    var bornes = B.annees(produit()) || [1990, 9999], toutes = [], liste;
    for (var a = new Date().getFullYear(); a >= 1990; a--) toutes.push(String(a));
    function compatible(x) { return +x >= bornes[0] - 1 && +x <= bornes[1] + 1; }
    liste = (V ? V.annees($('f-marque').value, modele === AUTRE ? '' : modele) : toutes).filter(compatible);
    if (!liste.length) liste = toutes.filter(compatible);
    $('f-annee').disabled = !modele;
    $('f-annee').innerHTML = modele
      ? '<option value="">Choisir l\'année</option>' + liste.map(function (x) { return '<option>' + x + '</option>'; }).join('') + '<option value="">Je ne sais pas</option>'
      : '<option value="">D\'abord le modèle</option>';
    if (liste.indexOf(avant) >= 0) $('f-annee').value = avant;
  }
  $('f-marque').addEventListener('change', remplirModeles);
  $('f-modele').addEventListener('change', function () { $('modele-autre').hidden = this.value !== AUTRE; remplirAnnees(); if (!$('modele-autre').hidden) $('f-modele-autre').focus(); });
  function modeleChoisi() { return $('f-modele').value === AUTRE ? $('f-modele-autre').value.trim() : $('f-modele').value; }

  // ── 3. Livraison ──
  $('f-autre-adr').addEventListener('change', function () { $('adr-champs').hidden = !this.checked; });

  // ── Compte ──
  function blocCompte() {
    var c = R.connecte() && R.compte();
    $('b-compte').hidden = !!c;
    if (c) {
      $('t-compte').innerHTML = '<span>Au nom de</span><b>' + esc(c.prenom + ' ' + c.nom) + (c.type === 'pro' ? ' · ' + esc(c.societe) : '') + '</b>'
        + '<small>' + esc(c.adresse + ', ' + c.cp + ' ' + c.ville) + '</small><button type="button" class="rc-lien" id="b-sortir">Ce n\'est pas moi</button>';
      $('b-sortir').addEventListener('click', function () { R.deconnecter(); blocCompte(); chargerConditions(); });
    } else {
      $('t-compte').innerHTML = '<span>Espace client</span><b>À créer ou à ouvrir (étape 4)</b>';
      R.monterAcces($('acces'), {
        onConnecte: function () { blocCompte(); chargerConditions(); $('t-err').textContent = ''; $('t-compte').scrollIntoView({ block: 'center', behavior: 'smooth' }); },
      });
    }
  }

  // ── Récapitulatif ──
  function recap() {
    var p = produit(), o = option(), l = livraison(), m = B.prix(p, o, l, profil());
    var terme = aTerme();
    options();
    // Règlement : le choix « 30 jours » n'apparaît que pour un compte pro activé.
    $('t-pro').hidden = estPro();
    $('l-delai').hidden = estPro() || o !== 'clonage'; // délai de rétractation : particuliers, service de clonage
    $('t-paiement').hidden = !(cond && cond.paiement30j);
    var depasse = false;
    if (cond && cond.paiement30j) {
      var ajout = m.calculateurHT + B.ht(m.livraison);
      depasse = ajout > cond.disponibleHT + 0.005;
      $('t-encours').textContent = depasse
        ? 'Plafond atteint : ' + eur(cond.encoursHT) + ' HT en cours sur ' + eur(cond.plafondHT) + ' HT.'
        : 'Encours ' + eur(cond.encoursHT) + ' HT sur ' + eur(cond.plafondHT) + ' HT autorisés.';
      var r30 = document.querySelector('input[name="paiement"][value="30j"]');
      r30.disabled = depasse;
      r30.closest('label').classList.toggle('is-off', depasse);
      if (depasse && r30.checked) { document.querySelector('input[name="paiement"][value="carte"]').checked = true; terme = false; options(); }
    }
    $('adr-bloc').hidden = l !== 'envoi';
    $('t-nom').textContent = B.nom(p);
    $('t-opt').textContent = B.OPTIONS[o].nom;
    $('t-lignes').innerHTML = '<tr><td>Calculateur ' + (o === 'vierge' ? 'vierge immo off' : 'dans l\'état') + '</td><td>' + eur(m.calculateur) + '</td></tr>'
      + '<tr><td>' + (l === 'envoi' ? 'Envoi suivi' : 'Retrait à l\'atelier') + '</td><td>' + (m.livraison ? eur(m.livraison) : 'offert') + '</td></tr>'
      + (m.plusTard ? '<tr class="later"><td>Clonage, payé avant le renvoi</td><td>' + eur(m.plusTard) + '</td></tr>' : '');
    var htTotal = m.calculateurHT + B.ht(m.livraison);
    $('t-maintenant').innerHTML = terme
      ? '<span>Facturé à ' + B.CONFIG.ECHEANCE_JOURS + ' jours</span><b>' + eur(m.maintenant) + ' TTC</b>'
      : '<span>À payer maintenant</span><b>' + eur(m.maintenant) + ' TTC</b>';
    $('t-plustard').textContent = (m.pro ? 'Tarif pro −' + m.remise + ' % : ' + eur(Math.round(htTotal * 100) / 100) + ' HT. ' : '') + (m.plusTard
      ? (terme ? 'Puis ' + eur(m.plusTard) + ' TTC de clonage, facturés à ' + B.CONFIG.ECHEANCE_JOURS + ' jours au renvoi.'
        : 'Puis ' + eur(m.plusTard) + ' TTC de clonage, réglés par carte depuis votre espace une fois le clone prêt.') + ' Total ' + eur(m.total) + ' TTC.'
      : 'Rien d\'autre à payer.');
    $('b-payer').textContent = terme ? 'Commander à ' + B.CONFIG.ECHEANCE_JOURS + ' jours' : 'Payer par carte';
    $('t-secu').textContent = terme
      ? 'Rien n\'est débité : la facture, payable sous ' + B.CONFIG.ECHEANCE_JOURS + ' jours par virement ou par carte, arrive dans votre espace client.'
      : 'Paiement sécurisé par Stripe. Vous êtes redirigé vers sa page de paiement.';
  }
  sel.addEventListener('change', function () { remplirMarques(); recap(); });
  document.querySelectorAll('input[name="option"], input[name="livraison"], input[name="paiement"]').forEach(function (r) { r.addEventListener('change', recap); });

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
    if (!modeleChoisi()) return erreur('Indiquez le modèle du véhicule (étape 2).', cible($('f-modele').value === AUTRE ? 'f-modele-autre' : 'f-modele'));
    if (o === 'clonage' && !$('f-ref').value.trim()) return erreur('Indiquez les références de votre calculateur d\'origine (étape 2) : elles sont nécessaires au clonage.', $('f-ref'));
    var autre = l === 'envoi' && $('f-autre-adr').checked;
    if (autre && ['f-r-nom', 'f-r-adresse', 'f-r-cp', 'f-r-ville'].some(function (id) { return !$(id).value.trim(); })) return erreur('Complétez l\'adresse de livraison (étape 3).', $('f-r-nom'));
    if (!R.connecte()) return erreur('Créez votre espace client ou connectez-vous (étape 4) : la commande est établie à votre nom.', $('b-compte'));
    if (!$('f-cgv').checked) return erreur('Merci d\'accepter les conditions de vente.', $('f-cgv'));
    var terme = aTerme();
    var btn = $('b-payer'); btn.disabled = true; btn.textContent = terme ? 'Enregistrement de la commande…' : 'Redirection vers le paiement…';
    R.api('commande', {
      produit: sel.value, option: o, livraison: l,
      ref: $('f-ref').value.trim(),
      vehicule: { marque: $('f-marque').value.trim(), modele: modeleChoisi(), annee: $('f-annee').value.trim(), moteur: $('f-moteur').value.trim(), vin: $('f-vin').value.trim() },
      adresse: autre ? { nom: $('f-r-nom').value.trim(), adresse: $('f-r-adresse').value.trim(), cp: $('f-r-cp').value.trim(), ville: $('f-r-ville').value.trim() } : null,
      paiement: terme ? '30j' : 'carte',
      cgv: true, debutImmediat: $('f-delai').checked, website: $('f-website').value,
      page: location.pathname + location.search,
    }).then(function (j) {
      if (j.url) location.href = j.url;
      else throw new Error('Paiement indisponible pour le moment.');
    }).catch(function (e) {
      btn.disabled = false; recap();
      if (e.session === false) { blocCompte(); return erreur('Votre session a expiré : reconnectez-vous (étape 4).', $('b-compte')); }
      erreur(e.message && e.message !== 'Failed to fetch' ? e.message : 'La commande a échoué. Réessayez ou appelez-nous au 06 67 92 46 30.');
    });
  });

  blocCompte();
  remplirMarques();
  recap();
  chargerConditions();
})();
