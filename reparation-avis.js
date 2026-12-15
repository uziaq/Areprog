// Avis clients publiés, affichés sur les fiches boîtiers et le hub /reparation.
//
// Marque attendue dans la page : <section id="avis" data-avis="<slug>|tous" hidden>
//   (générée par tools/build-reparation.js, à la main sur les fiches 'custom').
// Lit GET /.netlify/functions/reparation?avis=<slug> (avis validés dans la
// gestion, cache 5 min) ; sans avis, la section reste cachée.
// Sur une fiche boîtier, ajoute review + aggregateRating au JSON-LD `Service`
// de la page (balisage visible = balisage déclaré, comme Google l'exige).
(function () {
  'use strict';
  var el = document.querySelector('[data-avis]');
  if (!el || !window.fetch) return;
  var slug = el.getAttribute('data-avis');
  var tous = slug === 'tous';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function etoiles(n) {
    var p = Math.round(n * 2) / 2;
    return '<span class="av-stars" role="img" aria-label="' + String(n).replace('.', ',') + ' sur 5">'
      + '<span class="av-stars-on" style="width:' + (p / 5 * 100) + '%">★★★★★</span>★★★★★</span>';
  }
  function dateFr(iso, mois) {
    if (!iso) return '';
    var d = new Date(iso + 'T12:00:00');
    return isNaN(d) ? '' : d.toLocaleDateString('fr-FR', mois ? { month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function carte(a) {
    return '<article class="av-carte">'
      + '<header>' + etoiles(a.note) + '<b>' + esc(a.auteur) + '</b>'
      + '<small>' + esc([a.vehicule, tous && a.boitierNom].filter(Boolean).join(' · ')) + '</small></header>'
      + (a.texte ? '<p>' + esc(a.texte).replace(/\n/g, '<br>') + '</p>' : '')
      + '<footer><time datetime="' + esc(a.date) + '">Avis du ' + esc(dateFr(a.date)) + '</time>'
      + (a.experience ? ' · réparation de ' + esc(dateFr(a.experience, true)) : '')
      + (tous && a.boitier && a.boitier !== 'autre' ? ' · <a href="/reparation/' + esc(a.boitier) + '">voir le boîtier</a>' : '') + '</footer>'
      + (a.reponse ? '<blockquote class="av-reponse"><b>Réponse de l\'atelier</b>' + esc(a.reponse).replace(/\n/g, '<br>') + '</blockquote>' : '')
      + '</article>';
  }

  // Nœud Service du JSON-LD : à la racine (fiches générées) ou dans un @graph (fiches à la main).
  function noeudService(racine) {
    if (!racine) return null;
    if (racine['@type'] === 'Service') return racine;
    return (racine['@graph'] || []).filter(function (n) { return n && n['@type'] === 'Service'; })[0] || null;
  }

  function balisage(j) {
    var s = null, racine = null, o = null;
    Array.prototype.some.call(document.querySelectorAll('script[type="application/ld+json"]'), function (x) {
      try { racine = JSON.parse(x.textContent); o = noeudService(racine); } catch (e) { o = null; }
      if (o) s = x;
      return !!o;
    });
    if (!s) return;
    o.aggregateRating = { '@type': 'AggregateRating', ratingValue: j.moyenne, reviewCount: j.nombre, bestRating: 5, worstRating: 1 };
    o.review = j.avis.slice(0, 10).map(function (a) {
      var r = { '@type': 'Review', author: { '@type': 'Person', name: a.auteur }, datePublished: a.date,
        reviewRating: { '@type': 'Rating', ratingValue: a.note, bestRating: 5, worstRating: 1 } };
      if (a.texte) r.reviewBody = a.texte;
      return r;
    });
    s.textContent = JSON.stringify(racine);
  }

  fetch('/.netlify/functions/reparation?avis=' + encodeURIComponent(slug))
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) {
      if (!j || !j.nombre) return;
      var liste = el.querySelector('.av-liste');
      var resume = el.querySelector('.av-resume');
      if (resume) resume.innerHTML = etoiles(j.moyenne) + '<b>' + String(j.moyenne).replace('.', ',') + ' / 5</b>'
        + '<span class="av-nb">' + j.nombre + ' avis client' + (j.nombre > 1 ? 's' : '') + ' vérifié' + (j.nombre > 1 ? 's' : '') + (tous && j.nombre > j.avis.length ? ', les ' + j.avis.length + ' derniers ci-dessous' : '') + '</span>';
      if (liste) liste.innerHTML = j.avis.map(carte).join('');
      el.hidden = false;
      if (!tous) balisage(j);
      if (location.hash === '#avis') el.scrollIntoView();
    })
    .catch(function () { /* section laissée cachée */ });
})();
