#!/usr/bin/env node
/* Génère la section Réparation à partir de reparation-data.js :
 *   reparation/index.html          hub (liste + recherche par référence)
 *   reparation/<slug>.html         une fiche par boîtier (sauf page: 'custom')
 *   bloc REPARATION de sitemap.xml et de _redirects
 *
 * Usage : node tools/build-reparation.js   (depuis la racine du dépôt)
 * Les pages générées portent un bandeau « généré » : modifier les données
 * ou ce script, jamais le HTML directement.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const R = require(path.join(ROOT, 'reparation-data.js'));
const { CONFIG, BOITIERS, CATEGORIES } = R;

const SITE = 'https://areprog.fr';
const TEL = '+33667924630';
const TEL_TXT = '06 67 92 46 30';
const V = {                       // ?v= des assets (cf. CLAUDE.md, cache 24 h)
  shared: '20261211',
  css: '20261226',
  avis: '20261214',
  data: '20261224',
  nav: '20261225',
  wa: '20261207',
};
const TODAY = new Date().toISOString().slice(0, 10);

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const euro = (n) => n.toFixed(2).replace('.', ',') + ' €';
const json = (o) => JSON.stringify(o, null, 2).replace(/</g, '\\u003c');

function fonts() {
  const url = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,300;0,600;0,700;0,800;1,300;1,600&family=Barlow:wght@300;400;500;600&display=swap';
  return `  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
  <link rel="preload" as="style" href="${url}"/>
  <link rel="stylesheet" media="print" onload="this.media='all'" href="${url}"/>
  <noscript><link rel="stylesheet" href="${url}"/></noscript>`;
}

function head({ title, description, canonical, ogTitle, schemas, robots, image }) {
  const img = image || `${SITE}/og-image.jpg`;
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <!-- Généré par tools/build-reparation.js depuis reparation-data.js : ne pas modifier à la main. -->
  <meta charset="UTF-8"/>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg"/>
  <link rel="icon" type="image/x-icon" href="/favicon.ico"/>
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png"/>
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}"/>
  <link rel="canonical" href="${canonical}"/>
  <meta name="robots" content="${robots || 'index, follow'}"/>
  <meta property="og:title" content="${esc(ogTitle || title)}"/>
  <meta property="og:description" content="${esc(description)}"/>
  <meta property="og:type" content="website"/>
  <meta property="og:url" content="${canonical}"/>
  <meta property="og:image" content="${img}"/>
  <meta property="og:locale" content="fr_FR"/>
  <meta property="og:site_name" content="AREPROG"/>
  <meta name="twitter:card" content="summary_large_image"/>
  <meta name="twitter:title" content="${esc(ogTitle || title)}"/>
  <meta name="twitter:description" content="${esc(description)}"/>
  <meta name="twitter:image" content="${img}"/>
${schemas.map((s) => `  <script type="application/ld+json">\n${json(s)}\n  </script>`).join('\n')}
${fonts()}
  <link rel="stylesheet" href="/shared.css?v=${V.shared}"/>
  <link rel="stylesheet" href="/reparation.css?v=${V.css}"/>
</head>`;
}

function foot(extraScripts = '', sticky = '') {
  return `  <div id="footer-container"></div>
  <script src="/nav.js?v=${V.nav}"></script>
  <script src="/whatsapp-widget.js?v=${V.wa}"></script>
${extraScripts}${sticky || `  <a href="tel:${TEL}" class="mobile-call-bar" aria-label="Appeler AREPROG">
    <span>📞</span>
    <span>${TEL_TXT}<span class="mobile-call-bar-sub">Réparation de calculateurs · Biarritz</span></span>
  </a>`}
</body>
</html>
`;
}

const PROVIDER = {
  '@type': 'AutoRepair', name: 'AREPROG', url: SITE, telephone: TEL,
  address: { '@type': 'PostalAddress', addressLocality: 'Biarritz', postalCode: '64200', addressCountry: 'FR' },
};

function prixCarte(b) {
  const t = R.tarif(b, 'part');
  return t ? `${t.aPartirDe ? '<small style="margin:0 .25rem 0 0">dès</small>' : ''}${euro(t.ttc)}<small>TTC</small>` : 'Sur devis';
}

function urlBoitier(b) { return `/reparation/${b.slug}`; }

function carte(b) {
  const refs = b.refs.slice(0, 4).map((r) => `<span>${esc(r)}</span>`).join('');
  return `        <a class="rep-card" href="${urlBoitier(b)}">
          <span class="rep-card-brand">${esc(b.marques.join(' · '))}</span>
          <span class="rep-card-title">${esc(b.nom)}</span>
          <span class="rep-card-desc">${esc(b.resume)}</span>
          <span class="rep-card-refs">${refs}</span>
          <span class="rep-card-foot"><span class="rep-card-price">${prixCarte(b)}</span><span class="rep-card-go">Voir la fiche →</span></span>
        </a>`;
}

function etapesHTML(court) {
  const retour = CONFIG.RETOUR_INCLUS ? ' Le retour en envoi suivi est compris dans le forfait.' : '';
  const e = [
    ['Votre espace', 'Ouvrez votre espace client (une minute, actif tout de suite), choisissez le boîtier et décrivez la panne. La fiche de colis se télécharge aussitôt.'],
    ['Le colis', 'Boîtier non ouvert, sachet antistatique, carton calé, fiche à l\'intérieur, envoi suivi. Près de Biarritz, vous pouvez aussi le déposer à l\'atelier.'],
    ['L\'établi', 'Sauvegarde des données, diagnostic sous 24 h ouvrées, réparation sur carte et essais. Hors forfait ? Devis d\'abord, rien sans votre accord.'],
    ['Le retour', 'Facture par e-mail, règlement par virement ou carte, puis départ en envoi suivi.' + retour + ' Chaque étape s\'affiche dans votre espace.'],
  ];
  return `      <div class="rep-steps rep-steps-4">
${e.map(([t, d]) => `        <div class="rep-step"><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join('\n')}
      </div>`;
}

function faqGenerale() {
  const g = CONFIG.GARANTIE_MOIS;
  return [
    { q: 'Comment envoyer mon boîtier ?', a: 'Faites votre demande en ligne : vous recevez par e-mail votre n° de dossier, la fiche de prise en charge à glisser dans le colis et l\'adresse d\'expédition. Emballez la pièce dans un sachet antistatique puis un carton rigide calé, et expédiez-la en envoi suivi.' },
    { q: 'Combien de temps dure une réparation ?', a: CONFIG.DELAI + ', hors temps de transport. Chaque étape (réception, diagnostic, réparation, expédition) s\'affiche, datée, dans votre espace client.' },
    { q: 'Que se passe-t-il si mon boîtier est irréparable ?', a: `Nous vous prévenons avant toute intervention et vous proposons une solution sur devis, par exemple un échange standard ou le clonage de vos données vers un boîtier de remplacement. Rien n'est fait sans votre accord. Si vous refusez ou si aucune solution n'existe, vous ne réglez que les frais de diagnostic : ${CONFIG.FRAIS_DIAGNOSTIC_TTC} € TTC, retour compris.` },
    { q: 'Quand et comment payer ?', a: 'Après la réparation : vous recevez la facture et réglez par virement ou par carte bancaire via un lien de paiement. Le boîtier repart dès réception du paiement. Au dépôt à l\'atelier, le paiement se fait sur place.' },
    ...(g ? [{ q: 'La réparation est-elle garantie ?', a: `Oui, la réparation effectuée est garantie ${g} mois, hors dommages extérieurs (infiltration d'eau, choc, surtension) et démontage du boîtier par un tiers.` }] : []),
    { q: 'Je suis garagiste, y a-t-il un tarif professionnel ?', a: `Oui : les professionnels de l'automobile bénéficient de ${CONFIG.REMISE_PRO} % de remise sur le tarif HT et d'une facturation HT. Ouvrez votre compte professionnel en ligne.` },
  ];
}

function faqHTML(items) {
  return `      <div class="rep-faq">
${items.map((f) => `        <details>
          <summary>${esc(f.q)}</summary>
          <p>${esc(f.a)}</p>
        </details>`).join('\n')}
      </div>`;
}

function faqSchema(items) {
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
}

// ── Réalisations (avant / après, photos de l'atelier) ─────────────────
const dateFr = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });

function realisationsHTML(b) {
  if (!b.realisations || !b.realisations.length) return '';
  return `      <section class="rep-section" id="realisations">
        <div class="section-tag">Réalisé à l'atelier</div>
        <h2 class="section-title">Avant / après :<br><em>un cas réel</em></h2>
${b.realisations.map((r) => `        <article class="rep-real">
          <header class="rep-real-head">
            <h3>${esc(r.titre)}</h3>
            <time datetime="${r.date}">${esc(dateFr(r.date))}</time>
          </header>
          <div class="rep-real-grid">
${r.photos.map((ph, i) => `            <figure class="rep-real-fig ${ph.avant ? 'avant' : 'apres'}">
              <picture>
                <source srcset="${ph.src}.webp" type="image/webp"/>
                <img src="${ph.src}.jpg" alt="${esc(ph.alt)}" width="1200" height="900" loading="lazy" decoding="async"/>
              </picture>
              <figcaption>${ph.avant ? 'Avant' : 'Après'}</figcaption>
            </figure>`).join('\n')}
          </div>
          <dl class="rep-real-info">
            <div><dt>Véhicule</dt><dd>${esc(r.vehicule)}</dd></div>
            <div><dt>Panne</dt><dd>${esc(r.panne)}</dd></div>
            <div><dt>Résultat</dt><dd>${esc(r.resultat)}</dd></div>
          </dl>
        </article>`).join('\n')}
      </section>

`;
}

// Avis clients : section vide, remplie par /reparation-avis.js avec les avis
// validés dans la gestion (cachée tant qu'il n'y en a aucun).
function avisHTML(slug, titre) {
  return `      <section class="rep-section av-section" id="avis" data-avis="${slug}" hidden>
        <div class="section-tag">Avis clients</div>
        <h2 class="section-title">${titre}</h2>
        <div class="av-resume"></div>
        <div class="av-liste"></div>
        <p class="av-charte-court">Avis vérifiés : seuls les clients dont le boîtier a été réparé peuvent en laisser un, avec un lien personnel reçu après le renvoi. Ils sont publiés après relecture, positifs comme négatifs, sans contrepartie, du plus récent au plus ancien. <a href="/reparation/avis#av-charte-t" rel="nofollow">Comment les avis sont gérés</a></p>
      </section>

`;
}
const AVIS_SCRIPT = `  <script src="/reparation-avis.js?v=${V.avis}" defer></script>\n`;

// ── Fiche boîtier ─────────────────────────────────────────────────────
function fiche(b) {
  const cat = CATEGORIES[b.categorie];
  const url = SITE + urlBoitier(b);
  const tPart = R.tarif(b, 'part');
  const tPro = R.tarif(b, 'pro');
  const refsTitre = b.refs.filter((r) => /\d/.test(r)).slice(0, 3);
  const title = `Réparation ${b.court}${refsTitre.length ? ' — ' + refsTitre.join(', ') : ''} | AREPROG`;
  const description = `${b.resume} Références ${b.refs.slice(0, 5).join(', ')}. Envoi postal ou dépôt à Biarritz${tPart ? ', ' + (tPart.aPartirDe ? 'dès ' : '') + euro(tPart.ttc) + ' TTC' : ''}.`;
  const faq = [...(b.faq || []), ...faqGenerale().slice(0, 3)];
  const demande = `/reparation/demande?b=${encodeURIComponent(b.slug)}`;

  const offer = tPart ? {
    offers: [
      { '@type': 'Offer', price: tPart.ttc.toFixed(2), priceCurrency: 'EUR', availability: 'https://schema.org/InStock', url, description: 'Particuliers, TTC' },
      { '@type': 'Offer', price: tPro.ht.toFixed(2), priceCurrency: 'EUR', availability: 'https://schema.org/InStock', url, description: 'Professionnels, HT', eligibleCustomerType: 'https://schema.org/Business',
        priceSpecification: { '@type': 'UnitPriceSpecification', price: tPro.ht.toFixed(2), priceCurrency: 'EUR', valueAddedTaxIncluded: false } },
    ],
  } : {};

  const schemas = [
    { '@context': 'https://schema.org', '@type': 'Service', name: `Réparation ${b.nom}`, serviceType: 'Réparation de calculateur électronique automobile',
      description: b.resume, provider: PROVIDER, areaServed: { '@type': 'Country', name: 'France' },
      category: cat.nom, url, ...offer,
      additionalProperty: [{ '@type': 'PropertyValue', name: 'Références', value: b.refs.join(', ') }]
        .concat(b.codes.some((c) => c.c) ? [{ '@type': 'PropertyValue', name: 'Codes défaut fréquents', value: b.codes.filter((c) => c.c).map((c) => c.c).join(', ') }] : []) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Réparation de calculateurs', item: SITE + '/reparation' },
      { '@type': 'ListItem', position: 3, name: b.nom, item: url } ] },
    faqSchema(faq),
  ];

  const related = BOITIERS.filter((x) => x.slug !== b.slug)
    .sort((x, y) => (y.categorie === b.categorie) - (x.categorie === b.categorie)).slice(0, 4);

  const des = tPart && tPart.aPartirDe ? 'À partir de ' : '';
  const prixBox = tPart ? `          <div class="rep-price-row"><span>Réparation, particuliers (TTC)</span><b>${des}${euro(tPart.ttc)}</b></div>
          <div class="rep-price-row pro"><span>Professionnels (HT, −${CONFIG.REMISE_PRO} %)</span><b>${des}${euro(tPro.ht)}</b></div>
          <div class="rep-price-note">${b.prixNote ? esc(b.prixNote) + ' ' : ''}${des ? '' : 'Forfait réparation' + (CONFIG.RETOUR_INCLUS ? ', retour en envoi suivi compris. ' : '. ')}Si la panne dépasse le forfait, devis avant toute intervention.</div>`
    : `          <div class="rep-price-row"><span>Tarif</span><b>Sur devis</b></div>
          <div class="rep-price-note">Diagnostic à réception puis devis détaillé avant toute intervention. Rien n'est réparé sans votre accord.</div>`;

  const sticky = `  <div class="rep-sticky"><span class="p">${tPart ? (tPart.aPartirDe ? 'dès ' : '') + euro(tPart.ttc) : 'Sur devis'}</span><a href="${demande}" class="btn btn-primary">Demander une prise en charge</a></div>
  <script>document.body.classList.add('has-rep-sticky');</script>
`;

  const r0 = (b.realisations || [])[0];
  const image = r0 ? SITE + (r0.photos.find((p) => !p.avant) || r0.photos[0]).src + '.jpg' : undefined;

  return `${head({ title, description, canonical: url, ogTitle: `Réparation ${b.court} | AREPROG`, schemas, image })}
<body data-page="reparation" data-universe="reparation">
  <div id="nav-container"></div>
  <div class="page-wrap" id="contenu">
    <div class="rep-wrap">
      <nav class="rep-crumbs" aria-label="Fil d'Ariane"><a href="/">Accueil</a> / <a href="/reparation">Réparations</a> / <span aria-current="page">${esc(b.court)}</span></nav>

      <div class="rep-fiche-top">
        <div>
          <div class="section-tag">${esc(cat.nom)} · ${esc(b.marques.join(' · '))}</div>
          <h1>Réparation ${esc(b.nom)}</h1>
          <p class="rep-lead">${esc(b.resume)}</p>
          <div class="rep-refs-inline" aria-label="Références couvertes">
            ${b.refs.map((r) => `<span>${esc(r)}</span>`).join('')}
          </div>
          <div style="display:flex;gap:1rem;margin-top:2rem;flex-wrap:wrap">
            <a href="${demande}" class="btn btn-primary">Demander une prise en charge</a>
            <a href="tel:${TEL}" class="btn btn-blue-outline">${TEL_TXT}</a>
          </div>
        </div>
        <aside>
          <div class="rep-label" aria-hidden="true">
            <div class="rep-label-sticker">
              <div class="l1">${esc(cat.nom)}</div>
              <div class="l2">${esc(b.court)}</div>
              <div class="l3">${esc(b.refs.slice(0, 4).join(' · '))}</div>
              <div class="rep-label-bars"></div>
            </div>
          </div>
          <div class="rep-pricebox">
${prixBox}
            <a href="${demande}" class="btn btn-primary">Demander une prise en charge</a>
          </div>
          <div class="rep-instr">
            <div class="rep-instr-ico" aria-hidden="true">📦</div>
            <div><b>Instruction d'envoi</b><p>${esc(b.envoi)}</p></div>
          </div>
        </aside>
      </div>
    </div>

    <div class="rep-wrap">
      <section class="rep-section">
        <div class="section-tag">Le boîtier</div>
        <h2 class="section-title">À quoi sert<br><em>${esc(b.court)} ?</em></h2>
        <div class="rep-cols">
          <div><p>${esc(b.role)}</p></div>
          <div>
            <p><strong>Ce que nous faisons sur votre boîtier :</strong></p>
            <ul class="rep-list ok">
${(b.travaux || []).map((t) => `              <li>${esc(t)}</li>`).join('\n')}
            </ul>
          </div>
        </div>
      </section>

      <section class="rep-section">
        <div class="section-tag">Symptômes</div>
        <h2 class="section-title">Les signes<br><em>d'une panne</em></h2>
        <div class="rep-cols">
          <ul class="rep-list">
${b.symptomes.map((s) => `            <li>${esc(s)}</li>`).join('\n')}
          </ul>
          <div>
            <p>Ces symptômes peuvent aussi venir d'une batterie faible, d'un faisceau abîmé ou d'un autre calculateur. Indiquez-nous les codes défaut relevés au diagnostic dans votre demande : nous vous disons avant l'envoi si le boîtier est probablement en cause.</p>
            <p>Pas encore de diagnostic ? <a href="/diagnostic">Notre diagnostic électronique à Biarritz</a> lit les défauts de tous les calculateurs.</p>
          </div>
        </div>
      </section>

${b.codes && b.codes.length ? `      <section class="rep-section" id="codes-defaut">
        <div class="section-tag">Codes défaut</div>
        <h2 class="section-title">Exemples de<br><em>codes défaut</em></h2>
        <p class="rep-lead">Codes souvent relevés au diagnostic quand ce boîtier est en cause. Un code seul ne suffit pas : il peut aussi venir d'un faisceau, d'une alimentation ou d'un autre calculateur. Notez ceux que vous avez dans votre demande, nous vous disons avant l'envoi si le boîtier est probablement en cause.</p>
        <table class="rep-table rep-codes">
          <thead><tr><th scope="col">Code</th><th scope="col">Signification</th></tr></thead>
          <tbody>
${b.codes.map((c) => `            <tr><td>${c.c ? `<code>${esc(c.c)}</code>` : '<span class="rep-codes-sans">sans code normalisé</span>'}</td><td>${esc(c.d)}</td></tr>`).join('\n')}
          </tbody>
        </table>
      </section>

` : ''}${realisationsHTML(b)}${avisHTML(b.slug, `Ils nous ont confié<br><em>leur ${esc(b.court)}</em>`)}      <section class="rep-section">
        <div class="section-tag">Références</div>
        <h2 class="section-title">Références et<br><em>véhicules compatibles</em></h2>
        <table class="rep-table">
          <tr><th scope="row">Références couvertes</th><td>${b.refs.map((r) => `<code>${esc(r)}</code>`).join(' ')}</td></tr>
          <tr><th scope="row">Marques</th><td>${esc(b.marques.join(', '))}</td></tr>
          <tr><th scope="row">Véhicules</th><td>${b.vehicules.map(esc).join('<br>')}</td></tr>
          <tr><th scope="row">Délai</th><td>${esc(CONFIG.DELAI)}</td></tr>
        </table>
        <p class="rep-lead" style="font-size:.9rem">Votre référence n'apparaît pas ? La liste n'est pas exhaustive : indiquez la référence de l'étiquette dans votre demande, nous vérifions la compatibilité avant l'envoi.</p>
      </section>

      <section class="rep-section">
        <div class="section-tag">Le déroulé</div>
        <h2 class="section-title">Comment se passe<br><em>la réparation</em></h2>
${etapesHTML(true)}
        <div style="margin-top:1.6rem"><a href="${demande}" class="btn btn-primary">Demander une prise en charge</a></div>
      </section>

      <section class="rep-section">
        <div class="section-tag">Questions fréquentes</div>
        <h2 class="section-title">${esc(b.court)} :<br><em>vos questions</em></h2>
${faqHTML(faq)}
      </section>

      <section class="rep-section">
        <div class="section-tag">Autres réparations</div>
        <h2 class="section-title">Boîtiers<br><em>que nous réparons aussi</em></h2>
        <div class="rep-related">
${related.map((x) => `          <a href="${urlBoitier(x)}">${esc(x.court)}<small>${esc(x.marques.join(' · '))}</small></a>`).join('\n')}
          <a href="/reparation">Tous les boîtiers →<small>Recherche par référence</small></a>
        </div>
      </section>
    </div>
  </div>
${foot(AVIS_SCRIPT, sticky)}`;
}

// ── Hub ───────────────────────────────────────────────────────────────
// Vidéo du hub : chargée seulement à l'approche de l'écran, en pause hors écran,
// jamais lancée d'elle-même si le visiteur a réduit les animations.
const FILM_SCRIPT = `  <script>
  (function () {
    var v = document.getElementById('rep-film'), btn = document.getElementById('rep-film-btn');
    if (!v || !btn) return;
    var auto = !matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator.connection && navigator.connection.saveData);
    function lire() {
      if (!v.src) v.src = matchMedia('(max-width: 900px)').matches ? v.dataset.petit : v.dataset.grand;
      var p = v.play(); if (p) p.catch(function () {});
    }
    function etat() { btn.classList.toggle('en-lecture', !v.paused); btn.setAttribute('aria-label', v.paused ? 'Lire la vidéo' : 'Mettre la vidéo en pause'); }
    v.muted = true; btn.hidden = false;
    v.addEventListener('play', etat); v.addEventListener('pause', etat);
    btn.addEventListener('click', function () { if (v.paused) { auto = true; lire(); } else { auto = false; v.pause(); } });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (e) { if (e[e.length - 1].isIntersecting) { if (auto) lire(); } else if (!v.paused) v.pause(); }, { threshold: .25 }).observe(v);
    }
  })();
  </script>
`;

function hub() {
  const url = SITE + '/reparation';
  const faq = faqGenerale();
  const title = 'Réparation de calculateurs et boîtiers électroniques auto | AREPROG';
  const description = 'Réparation de calculateurs automobiles par envoi postal partout en France ou en dépôt à Biarritz : CAS3 BMW, FRM, BSI, UCH, ELV Mercedes, 7G-Tronic, DQ200, EDC17. Recherche par référence ou code défaut, tarif affiché, espace client.';
  const schemas = [
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Réparation de calculateurs automobiles', url, description,
      mainEntity: { '@type': 'ItemList', itemListElement: BOITIERS.map((b, i) => ({ '@type': 'ListItem', position: i + 1, name: `Réparation ${b.nom}`, url: SITE + urlBoitier(b) })) } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Réparation de calculateurs', item: url } ] },
    faqSchema(faq),
  ];
  const groupes = Object.keys(CATEGORIES).map((k) => {
    const items = BOITIERS.filter((b) => b.categorie === k);
    if (!items.length) return '';
    return `      <div class="rep-cat" id="cat-${k}">
        <h3>${esc(CATEGORIES[k].nom)}</h3>
        <p>${esc(CATEGORIES[k].desc)}</p>
        <div class="rep-grid">
${items.map(carte).join('\n')}
        </div>
      </div>`;
  }).join('\n');

  const minTTC = Math.min(...BOITIERS.map((b) => R.tarif(b, 'part')).filter(Boolean).map((t) => t.ttc));

  const script = `  <script src="/reparation-data.js?v=${V.data}"></script>
  <script>
  (function () {
    var R = window.REPARATION; if (!R) return;
    var input = document.getElementById('rep-q'), box = document.getElementById('rep-results');
    var norm = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9+]/g, ''); };
    var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    var index = R.BOITIERS.map(function (b) {
      return { b: b, refs: b.refs.map(norm), txt: norm([b.nom, b.court, b.marques.join(' '), b.vehicules.join(' '), b.symptomes.join(' '), (b.codes || []).map(function (c) { return c.c + ' ' + c.d; }).join(' ')].join(' ')) };
    });
    function chercher(q) {
      var n = norm(q); if (n.length < 2) return [];
      var mots = q.toLowerCase().split(/\\s+/).map(norm).filter(Boolean);
      return index.map(function (it) {
        var score = 0;
        it.refs.forEach(function (r) { if (r === n) score += 100; else if (r.indexOf(n) === 0 || (n.length >= 5 && n.indexOf(r) === 0 && r.length >= 4)) score += 60; else if (r.indexOf(n) >= 0) score += 30; });
        mots.forEach(function (m) { if (m.length >= 2 && it.txt.indexOf(m) >= 0) score += 10; });
        return { b: it.b, score: score };
      }).filter(function (x) { return x.score > 0; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 6);
    }
    function prix(b) { var t = R.tarif(b, 'part'); return t ? (t.aPartirDe ? 'dès ' : '') + t.ttc.toFixed(2).replace('.', ',') + ' € TTC' : 'Sur devis'; }
    function afficher() {
      var q = input.value.trim();
      if (q.length < 2) { box.hidden = true; return; }
      var res = chercher(q);
      box.innerHTML = res.length ? res.map(function (r) {
        return '<a href="/reparation/' + r.b.slug + '"><span><strong>' + esc(r.b.nom) + '</strong><small>' + esc(r.b.refs.slice(0, 4).join(' · ')) + '</small></span><span class="rep-r-price">' + prix(r.b) + '</span></a>';
      }).join('') : '<div class="rep-r-empty">Aucun boîtier trouvé pour « ' + esc(q) + ' ». <a href="/reparation/demande?ref=' + encodeURIComponent(q) + '">Envoyez-nous la référence</a>, nous vérifions la compatibilité.</div>';
      box.hidden = false;
    }
    input.addEventListener('input', afficher);
    input.addEventListener('focus', afficher);
    document.getElementById('rep-search-form').addEventListener('submit', function (e) {
      e.preventDefault(); var res = chercher(input.value.trim());
      if (res.length) location.href = '/reparation/' + res[0].b.slug; else afficher();
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.rep-search')) box.hidden = true; });
    var help = document.getElementById('rep-help-btn'), panel = document.getElementById('rep-help');
    help.addEventListener('click', function () { panel.hidden = !panel.hidden; help.setAttribute('aria-expanded', String(!panel.hidden)); });
  })();
  </script>
`;

  return `${head({ title, description, canonical: url, ogTitle: 'Réparation de calculateurs automobiles | AREPROG', schemas })}
<body data-page="reparation" data-universe="reparation">
  <div id="nav-container"></div>
  <div class="page-wrap" id="contenu">
    <header class="rep-hero">
      <div class="rep-wrap">
        <div class="section-tag">Réparation électronique · envoi partout en France</div>
        <h1>Réparation de<br><em>calculateurs auto</em></h1>
        <p>Votre boîtier électronique est en panne ? Envoyez-le à l'atelier AREPROG de Biarritz ou déposez-le sur place : nous réparons la pièce d'origine, données et codage conservés, au tarif affiché.</p>
        <div class="rep-search">
          <form class="rep-search-box" id="rep-search-form" role="search">
            <label for="rep-q" class="sr-only" style="position:absolute;left:-9999px">Rechercher un boîtier ou une référence</label>
            <input id="rep-q" type="search" autocomplete="off" placeholder="Référence, boîtier ou véhicule (CAS3, A0335457332, Mégane 3…)" aria-controls="rep-results"/>
            <button type="submit">Rechercher</button>
          </form>
          <div class="rep-results" id="rep-results" hidden></div>
        </div>
        <button type="button" class="rep-search-help" id="rep-help-btn" aria-expanded="false" aria-controls="rep-help">ⓘ Où trouver la référence de ma pièce ?</button>
        <div class="rep-help-panel" id="rep-help" hidden>
          La référence est imprimée sur l'étiquette collée sur le boîtier. Relevez de préférence :
          <ul>
            <li>la <strong>référence constructeur</strong> (ex. A0335457332 chez Mercedes, 8K0907064 chez Audi) ;</li>
            <li>la <strong>référence du fabricant</strong> du boîtier (Bosch 0281…, Continental, Siemens VDO, Valeo…) ;</li>
            <li>à défaut, le <strong>nom du module</strong> (CAS3, FRM3, BSI, UCH…) et votre véhicule.</li>
          </ul>
          Une photo nette de l'étiquette suffit : vous pourrez nous l'envoyer après votre demande.
        </div>
      </div>
    </header>

    <div class="rep-keys">
      <div class="rep-key"><b>${isFinite(minTTC) ? 'Dès ' + euro(minTTC).replace(',00', '') : 'Prix affichés'}</b><span>forfait TTC, prix affiché</span></div>
      <div class="rep-key"><b>24 h</b><span>diagnostic après réception</span></div>
      <div class="rep-key"><b>${CONFIG.GARANTIE_MOIS ? CONFIG.GARANTIE_MOIS + ' mois' : 'Suivi'}</b><span>${CONFIG.GARANTIE_MOIS ? 'de garantie sur la réparation' : 'du dossier en ligne'}</span></div>
      <div class="rep-key"><b>−${CONFIG.REMISE_PRO} %</b><span>pour les professionnels</span></div>
    </div>

    <div class="rep-wrap">
      <section class="rep-section rep-film-section">
        <div class="section-tag">Dans l'atelier</div>
        <h2 class="section-title">Votre calculateur,<br><em>réparé sur carte</em></h2>
        <figure class="rep-film">
          <video id="rep-film" muted loop playsinline preload="none" width="1920" height="1080" poster="/videos/areprog-reparation-calculateur-poster.jpg" data-grand="/videos/areprog-reparation-calculateur.mp4" data-petit="/videos/areprog-reparation-calculateur-mobile.mp4" aria-label="Animation sans son : le calculateur est ouvert, ses données sont sauvegardées, un régulateur qui ne délivre que 0,3 V au lieu de 5 V est remplacé, la carte est testée puis le boîtier d'origine est refermé."></video>
          <button type="button" class="rep-film-btn" id="rep-film-btn" aria-label="Lire la vidéo" hidden></button>
          <figcaption>Vue d'illustration : la carte montrée ne correspond à aucun modèle précis.</figcaption>
        </figure>
      </section>

      <section class="rep-section">
        <div class="section-tag">Boîtiers réparés</div>
        <h2 class="section-title">Choisissez<br><em>votre boîtier</em></h2>
        <p class="rep-lead">Chaque fiche liste les références couvertes, les véhicules concernés, les symptômes et le tarif. Votre boîtier n'est pas dans la liste ? <a href="/reparation/demande">Faites une demande quand même</a> : nous vérifions s'il est réparable.</p>
${groupes}
      </section>

      <section class="rep-section">
        <div class="section-tag">Comment ça marche</div>
        <h2 class="section-title">De la demande<br><em>au retour du boîtier</em></h2>
${etapesHTML(false)}
        <div style="display:flex;gap:1rem;margin-top:1.8rem;flex-wrap:wrap">
          <a href="/reparation/demande" class="btn btn-primary">Demander une prise en charge</a>
          <a href="/reparation/compte" class="btn btn-blue-outline">Mon espace client</a>
        </div>
      </section>

${avisHTML('tous', 'Ce que disent<br><em>nos clients</em>')}      <section class="rep-section">
        <div class="rep-pro-band">
          <div>
            <h2>Garages, carrossiers,<br><em>électriciens auto</em></h2>
            <p>Ouvrez votre compte professionnel en une minute, actif tout de suite : tarifs HT remisés, facturation au nom de votre société et avancement de tous vos dossiers.</p>
            <a href="/reparation/pro" class="btn btn-primary">Ouvrir un compte pro</a>
          </div>
          <ul>
            <li>−${CONFIG.REMISE_PRO} % sur tous les forfaits HT</li>
            <li>Factures HT au nom de votre garage</li>
            <li>Diagnostic à réception sous 24 h ouvrées</li>
            <li>Un interlocuteur technique direct</li>
          </ul>
        </div>
      </section>

      <section class="rep-section">
        <div class="section-tag">Questions fréquentes</div>
        <h2 class="section-title">Réparation de calculateur :<br><em>vos questions</em></h2>
${faqHTML(faq)}
      </section>
    </div>
  </div>
${foot(script + FILM_SCRIPT + AVIS_SCRIPT)}`;
}

// ── Blocs sitemap / _redirects ────────────────────────────────────────
function remplacerBloc(fichier, debut, fin, contenu) {
  const p = path.join(ROOT, fichier);
  const src = fs.readFileSync(p, 'utf8');
  const i = src.indexOf(debut), j = src.indexOf(fin);
  if (i < 0 || j < 0) throw new Error(`${fichier} : marqueurs ${debut} / ${fin} introuvables`);
  fs.writeFileSync(p, src.slice(0, i + debut.length) + '\n' + contenu + src.slice(j));
}

function main() {
  const dir = path.join(ROOT, 'reparation');
  fs.writeFileSync(path.join(dir, 'index.html'), hub());
  const generes = BOITIERS.filter((b) => b.page !== 'custom');
  generes.forEach((b) => fs.writeFileSync(path.join(dir, b.slug + '.html'), fiche(b)));

  const urls = ['/reparation', ...BOITIERS.map(urlBoitier), '/reparation/pro'];
  remplacerBloc('sitemap.xml', '<!-- REPARATION:START (tools/build-reparation.js) -->', '  <!-- REPARATION:END -->',
    urls.map((u) => `  <url><loc>${SITE}${u}</loc><lastmod>${TODAY}</lastmod></url>`).join('\n') + '\n');

  const pages = ['index', ...BOITIERS.map((b) => b.slug), 'demande', 'compte', 'pro', 'avis'];
  const pad = (s, n) => s + ' '.repeat(Math.max(1, n - s.length));
  remplacerBloc('_redirects', '# REPARATION:START (tools/build-reparation.js)', '# REPARATION:END',
    pages.map((s) => s === 'index'
      ? pad('/reparation', 45) + pad('/reparation/index.html', 49) + '200!'   // « ! » : sinon 301 vers /reparation/
      : pad('/reparation/' + s, 45) + pad('/reparation/' + s + '.html', 49) + '200').join('\n') + '\n');

  console.log(`hub + ${generes.length} fiches générées, ${urls.length} URL dans le sitemap`);
}

main();
