#!/usr/bin/env node
/* Génère la boutique de calculateurs à partir de boutique-data.js :
 *   boutique/index.html          hub (recherche par véhicule / référence, filtres)
 *   boutique/<slug>.html         une fiche par calculateur
 *   boutique/commande.html       tunnel de commande (noindex)
 *   blocs BOUTIQUE de sitemap.xml et de _redirects
 *
 * Usage : node tools/build-boutique.js   (depuis la racine du dépôt)
 * Les pages générées portent un bandeau « généré » : modifier les données
 * ou ce script, jamais le HTML directement.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const B = require(path.join(ROOT, 'boutique-data.js'));
const { CONFIG, OPTIONS, PRODUITS, GROUPES } = B;

const SITE = 'https://areprog.fr';
const TEL = '+33667924630';
const TEL_TXT = '06 67 92 46 30';
const V = {                       // ?v= des assets (cf. CLAUDE.md, cache 24 h)
  shared: '20261211',
  rep: '20261225',
  css: '202612152',
  data: '20261225',
  cmd: '202612252',              // boutique-commande.js
  compte: '20261225',
  vsel: '20261225',
  nav: '20261225',
  wa: '20261207',
};
const TODAY = new Date().toISOString().slice(0, 10);
// Encart offre pro (fiches et hub) : comptes pro de l'espace client, cf. /reparation/pro.
const PRO_HTML = `<p class="bt-pro"><strong>Garage, revendeur ?</strong> Avec un <a href="/reparation/pro">compte pro</a> : −${CONFIG.REMISE_PRO} % sur le HT, factures au nom de votre société et paiement à ${CONFIG.ECHEANCE_JOURS} jours sur accord.</p>`;

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const euro = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')) + ' €';
const json = (o) => JSON.stringify(o, null, 2).replace(/</g, '\\u003c');
const url = (p) => `/boutique/${p.slug}`;
const nomCourt = (p) => `${p.marque} ${p.famille}`;

function fonts() {
  const u = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,300;0,600;0,700;0,800;1,300;1,600&family=Barlow:wght@300;400;500;600&display=swap';
  return `  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
  <link rel="preload" as="style" href="${u}"/>
  <link rel="stylesheet" media="print" onload="this.media='all'" href="${u}"/>
  <noscript><link rel="stylesheet" href="${u}"/></noscript>`;
}

function head({ title, description, canonical, ogTitle, schemas, robots, image, extraCss }) {
  const img = image || `${SITE}/og-image.jpg`;
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <!-- Généré par tools/build-boutique.js depuis boutique-data.js : ne pas modifier à la main. -->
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
${(schemas || []).map((s) => `  <script type="application/ld+json">\n${json(s)}\n  </script>`).join('\n')}
${fonts()}
  <link rel="stylesheet" href="/shared.css?v=${V.shared}"/>
${extraCss || ''}  <link rel="stylesheet" href="/reparation.css?v=${V.rep}"/>
  <link rel="stylesheet" href="/boutique.css?v=${V.css}"/>
</head>`;
}

function foot(extraScripts = '', sticky = '') {
  return `  <div id="footer-container"></div>
  <script src="/nav.js?v=${V.nav}"></script>
  <script src="/whatsapp-widget.js?v=${V.wa}"></script>
${extraScripts}${sticky || `  <a href="tel:${TEL}" class="mobile-call-bar" aria-label="Appeler AREPROG">
    <span>📞</span>
    <span>${TEL_TXT}<span class="mobile-call-bar-sub">Calculateurs moteur · Biarritz</span></span>
  </a>`}
</body>
</html>
`;
}

const VENDEUR = { '@type': 'AutoRepair', name: 'AREPROG', url: SITE, telephone: TEL,
  address: { '@type': 'PostalAddress', addressLocality: 'Biarritz', postalCode: '64200', addressCountry: 'FR' } };

function picture(p, { taille, alt, eager }) {
  const petit = taille === 'petit';
  return `<picture>
              <source srcset="${p.image}${petit ? '-600' : ''}.webp" type="image/webp"/>
              <img src="${p.image}.jpg" alt="${esc(alt)}" width="${petit ? 600 : 1200}" height="${petit ? 600 : 1200}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"/>
            </picture>`;
}

const prixMin = (p) => Math.min(p.prixVierge, p.prixEtat);

function carte(p) {
  const nums = B.numeros(p).map((n) => n.toLowerCase()).join(' ');
  return `        <a class="bt-card" href="${url(p)}" data-slug="${p.slug}" data-groupes="${B.groupes(p).join(' ')}"${nums ? ` data-refs="${esc(nums)}"` : ''}>
          <span class="bt-card-img">${picture(p, { taille: 'petit', alt: `Calculateur moteur ${nomCourt(p)} d'occasion` })}</span>
          <span class="bt-card-body">
            <span class="rep-card-brand">${esc(p.marque)}</span>
            <span class="rep-card-title">${esc(p.famille)}</span>
            <span class="rep-card-desc">${esc(p.moteurs)} : ${esc(p.modeles.slice(0, 4).join(', '))}${p.modeles.length > 4 ? '…' : ''}</span>
            <span class="bt-card-ref" hidden></span>
            <span class="bt-card-opts"><span>Vierge ${euro(p.prixVierge)}</span><span>Dans l'état ${euro(p.prixEtat)}</span></span>
            <span class="rep-card-foot"><span class="rep-card-price"><small style="margin:0 .25rem 0 0">dès</small>${euro(prixMin(p))}<small>TTC</small></span><span class="rep-card-go" data-dispo>Voir la fiche →</span></span>
          </span>
        </a>`;
}

function faqGenerale() {
  return [
    { q: 'Vierge immo off ou dans l\'état avec clonage : que choisir ?', a: `Avec le clonage, nous recopions les données de votre calculateur d'origine (logiciel, immobilisation, codage) sur le calculateur d'occasion : il se monte et démarre sans passage chez le concessionnaire. Il faut nous envoyer votre calculateur d'origine. Le calculateur vierge immo off est réinitialisé, antidémarrage désactivé (pas d'apprentissage de clé) ; il reste à charger le logiciel et le codage de votre véhicule, par votre garagiste ou par nous. À choisir si votre calculateur d'origine est illisible ou perdu. L'antidémarrage n'étant plus actif, renseignez-vous auprès de votre assureur.` },
    { q: 'Comment être sûr que le calculateur est compatible ?', a: 'Relevez sur l\'étiquette de votre calculateur d\'origine le numéro du fabricant (Bosch 0 281… en diesel, 0 261… en essence ; Continental A2C… ; Delphi 28…) et le numéro constructeur, et indiquez-les à la commande avec le VIN. Une même famille existe en plusieurs références, et le clonage demande la même référence matérielle : nous vérifions la compatibilité avant expédition et vous remboursons intégralement si nous ne pouvons pas fournir la bonne pièce.' },
    { q: 'Quand est payé le clonage ?', a: `Le calculateur est payé à la commande (envoi suivi offert). Le clonage (${euro(CONFIG.CLONAGE_TTC)} TTC) est payé seulement une fois le clone prêt, juste avant le renvoi : la facture apparaît dans votre espace client avec un bouton de paiement par carte.` },
    { q: 'Comment suivre ma commande ?', a: 'Chaque commande a un numéro BTQ-… et s\'affiche dans votre espace client, étape par étape : paiement, préparation ou réception de votre calculateur d\'origine, clonage, expédition avec le numéro de suivi.' },
    { q: 'Les photos correspondent-elles à la pièce livrée ?', a: 'Les visuels présentent la famille de calculateur, ils ne sont pas contractuels : la pièce livrée est un calculateur d\'occasion de la même famille, contrôlé à l\'atelier, dont les références exactes vous sont confirmées avant l\'envoi.' },
    { q: 'Le calculateur est-il garanti ?', a: `Oui. Pour les particuliers, la garantie légale de conformité s'applique pendant 2 ans (défaut présumé exister à la livraison pendant 12 mois pour une pièce d'occasion), ainsi que la garantie des vices cachés.${CONFIG.GARANTIE_MOIS ? ` S'y ajoute notre garantie commerciale de ${CONFIG.GARANTIE_MOIS} mois.` : ''} Hors dommages extérieurs (eau, choc, surtension, ouverture du boîtier) et erreur de montage ou de programmation.` },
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
const faqSchema = (items) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) });

function etapes(option) {
  const e = option === 'clonage' ? [
    ['La commande', `Vous choisissez « dans l'état + clonage », vous payez le calculateur (envoi offert). Vous recevez votre n° de commande et la fiche à joindre au colis.`],
    ['Votre calculateur', 'Vous nous envoyez votre calculateur d\'origine en envoi suivi, ou vous le déposez à l\'atelier de Biarritz.'],
    ['Le clonage', `Nous recopions ses données sur le calculateur d'occasion et contrôlons le résultat. La facture du clonage (${euro(CONFIG.CLONAGE_TTC)} TTC) apparaît dans votre espace.`],
    ['Le retour', 'Une fois le clonage réglé par carte, les deux calculateurs repartent ensemble en envoi suivi.'],
  ] : option === 'etat' ? [
    ['La commande', 'Vous choisissez « dans l\'état », vous payez en ligne le calculateur, l\'envoi suivi est offert.'],
    ['La vérification', 'Nous contrôlons la compatibilité avec les références de votre calculateur d\'origine et préparons la pièce.'],
    ['L\'expédition', `${CONFIG.DELAI_VIERGE}, en envoi suivi, ou retrait à l'atelier de Biarritz.`],
    ['L\'adaptation', 'Votre garagiste adapte le calculateur à votre véhicule (clonage ou programmation), ou confiez-nous ce travail à l\'atelier.'],
  ] : [
    ['La commande', 'Vous choisissez « vierge immo off », vous payez en ligne le calculateur, l\'envoi suivi est offert.'],
    ['La vérification', 'Nous contrôlons la compatibilité avec les références de votre calculateur d\'origine et préparons la pièce.'],
    ['L\'expédition', `${CONFIG.DELAI_VIERGE}, en envoi suivi, ou retrait à l'atelier de Biarritz.`],
    ['La programmation', 'Votre garagiste charge le logiciel de votre véhicule, ou confiez-nous la programmation à l\'atelier.'],
  ];
  return `      <div class="rep-steps rep-steps-4">
${e.map(([t, d]) => `        <div class="rep-step"><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join('\n')}
      </div>`;
}

// Validité affichée des prix (Google la recommande) : fin de l'année suivant la génération.
const VALIDITE = `${new Date().getFullYear() + 1}-12-31`;

// Numéros d'étiquette connus pour la famille (vérifiés, cf. boutique-data.js).
function sectionRefs(p, fab) {
  const refs = p.refs || [];
  const oem = p.oem || [];
  const nf = p.famille.split(' / ')[0];
  return `      <section class="rep-section" id="references">
        <div class="section-tag">Références</div>
        <h2 class="section-title">N° de pièce<br><em>${esc(nf)}</em></h2>
        <p class="rep-lead">Comparez avec l'étiquette de votre calculateur d'origine : le n° ${esc(fab)}${p.marque === 'Bosch' ? ' (10 caractères, 0 281… en diesel, 0 261… en essence)' : ''} et le n° du constructeur. ${refs.length ? 'Voici des références de cette famille relevées dans le catalogue du fabricant et chez des vendeurs professionnels.' : 'Les références de cette famille seront publiées à l\'arrivée du stock.'} La liste n'est pas complète : si votre numéro n'y est pas, indiquez-le à la commande ou <a href="/contact?service=calculateur">demandez-nous</a>, nous vérifions avant l'envoi.</p>
${refs.length ? `        <table class="rep-table bt-refs">
          <tr><th scope="row">N° ${esc(fab)}</th><td>${refs.map((r) => `<code>${esc(B.formatRef(r))}</code>`).join(' ')}</td></tr>
${oem.length ? `          <tr><th scope="row">Correspondances constructeur</th><td>${oem.map((o) => `<code>${esc(B.formatRef(o[0]))}</code> = ${esc(o[1])}`).join('<br>')}</td></tr>
` : ''}        </table>` : ''}
      </section>
`;
}

// ── Fiche produit ─────────────────────────────────────────────────────
function fiche(p) {
  const u = SITE + url(p);
  const n = nomCourt(p);
  const title = `Calculateur ${p.marque} ${p.famille.split(' / ')[0]} ${p.cible} | AREPROG`;
  const refs = p.refs || [];
  const oem = p.oem || [];
  const fab = p.marque;
  const description = `Calculateur ${n}${refs.length ? ` (n° ${B.formatRef(oem.length ? oem[0][0] : refs[0])}…)` : ''} d'occasion pour ${p.modeles.slice(0, 4).join(', ')}… (${p.moteurs}) : vierge immo off ${euro(p.prixVierge)} ou dans l'état ${euro(p.prixEtat)} + clonage ${euro(CONFIG.CLONAGE_TTC)}. Atelier AREPROG, Biarritz.`;
  const faq = faqGenerale();
  const commande = (o) => `/boutique/commande?p=${encodeURIComponent(p.slug)}&o=${o}`;
  // Disponibilité « limitée » : le stock réel vit dans Firestore et change sans régénérer les pages.
  const offre = (prix, nomOffre) => ({ '@type': 'Offer', name: nomOffre, price: prix.toFixed(2), priceCurrency: 'EUR',
    itemCondition: 'https://schema.org/UsedCondition', availability: 'https://schema.org/LimitedAvailability', url: u, seller: { '@type': 'Organization', name: 'AREPROG' },
    priceValidUntil: VALIDITE,
    shippingDetails: { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: CONFIG.LIVRAISON_TTC.toFixed(2), currency: 'EUR' },
      shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'FR' },
      deliveryTime: { '@type': 'ShippingDeliveryTime',
        handlingTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 2, unitCode: 'DAY' },
        transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 3, unitCode: 'DAY' } } },
    hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', applicableCountry: 'FR', returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: 14, returnMethod: 'https://schema.org/ReturnByMail', returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
      merchantReturnLink: SITE + '/conditions-generales-de-vente' } });
  const schemas = [
    // Pas de `mpn` : la fiche couvre une famille, pas une référence unique. Pas d'avis
    // ni de note : Google refuse les avis de l'établissement sur un produit, il faudra
    // de vrais avis clients sur ces calculateurs (affichés sur la page) pour en mettre.
    { '@context': 'https://schema.org', '@type': 'Product', '@id': u + '#produit', sku: p.slug, name: `Calculateur moteur ${n} d'occasion`, brand: { '@type': 'Brand', name: p.marque },
      model: p.famille, category: 'Calculateur moteur automobile', image: [SITE + p.image + '.jpg', SITE + p.image + '.webp'], description, url: u,
      offers: [offre(p.prixEtat, OPTIONS.etat.nom), offre(p.prixVierge, OPTIONS.vierge.nom)],
      additionalProperty: [{ '@type': 'PropertyValue', name: 'Moteurs', value: p.moteurs }, { '@type': 'PropertyValue', name: 'Véhicules', value: p.modeles.join(', ') },
        ...(refs.length ? [{ '@type': 'PropertyValue', name: `Références ${fab}`, value: refs.join(', ') }] : []),
        ...(oem.length ? [{ '@type': 'PropertyValue', name: 'Références constructeur', value: oem.map((o) => `${o[1]} (${o[0]})`).join(', ') }] : [])] },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Boutique calculateurs', item: SITE + '/boutique' },
      { '@type': 'ListItem', position: 3, name: n, item: u } ] },
    faqSchema(faq),
  ];
  const g = B.groupes(p);
  const related = PRODUITS.filter((x) => x.slug !== p.slug)
    .map((x) => ({ x, s: B.groupes(x).filter((k) => g.includes(k)).length }))
    .sort((a, b) => b.s - a.s).slice(0, 4).map((r) => r.x);

  const sticky = `  <div class="rep-sticky"><span class="p">dès ${euro(prixMin(p))}</span><a href="${commande('clonage')}" class="btn btn-primary" data-dispo-lien>Commander</a></div>
  <script>document.body.classList.add('has-rep-sticky');</script>
`;
  const pc = B.prix(p, 'clonage', 'envoi');

  return `${head({ title, description, canonical: u, ogTitle: `Calculateur ${n} d'occasion | AREPROG`, schemas, image: SITE + p.image + '.jpg' })}
<body data-page="boutique" data-universe="reparation" data-slug="${p.slug}">
  <div id="nav-container"></div>
  <div class="page-wrap" id="contenu">
    <div class="rep-wrap">
      <nav class="rep-crumbs" aria-label="Fil d'Ariane"><a href="/">Accueil</a> / <a href="/boutique">Boutique calculateurs</a> / <span aria-current="page">${esc(n)}</span></nav>

      <div class="bt-fiche-top">
        <figure class="bt-visuel">
          ${picture(p, { alt: `Calculateur moteur ${n} d'occasion (photo non contractuelle)`, eager: true })}
          <figcaption>Photo non contractuelle : références exactes confirmées avant l'envoi.</figcaption>
        </figure>
        <div>
          <div class="section-tag">Calculateur moteur d'occasion · ${esc(p.marque)}</div>
          <h1>Calculateur ${esc(n)}</h1>
          <p class="rep-lead">${esc(p.moteurs)} : ${esc(p.cible)} et autres modèles compatibles ci-dessous.</p>
          ${p.note ? `<p class="bt-note">${esc(p.note)}</p>` : ''}
          <p class="bt-dispo" data-dispo-texte hidden></p>

          <div class="bt-options" role="list">
            <a class="bt-option" role="listitem" href="${commande('etat')}" data-dispo-lien>
              <b>${esc(OPTIONS.etat.nom)}</b>
              <span class="bt-option-prix">${euro(p.prixEtat)} <small>TTC</small></span>
              <span class="bt-option-desc">${esc(OPTIONS.etat.desc)}</span>
              <span class="bt-option-go">Commander dans l'état →</span>
            </a>
            <a class="bt-option" role="listitem" href="${commande('clonage')}" data-dispo-lien>
              <span class="bt-option-tag">Le plus simple</span>
              <b>${esc(OPTIONS.clonage.nom)}</b>
              <span class="bt-option-prix">${euro(p.prixEtat)} <small>TTC</small> <em>+ clonage ${euro(CONFIG.CLONAGE_TTC)}</em></span>
              <span class="bt-option-desc">${esc(OPTIONS.clonage.desc)} Le clonage se paie avant le renvoi.</span>
              <span class="bt-option-go">Commander avec clonage →</span>
            </a>
            <a class="bt-option" role="listitem" href="${commande('vierge')}" data-dispo-lien>
              <b>${esc(OPTIONS.vierge.nom)}</b>
              <span class="bt-option-prix">${euro(p.prixVierge)} <small>TTC</small></span>
              <span class="bt-option-desc">${esc(OPTIONS.vierge.desc)} ${esc(OPTIONS.vierge.avertissement)}</span>
              <span class="bt-option-go">Commander vierge →</span>
            </a>
          </div>
          <p class="bt-port">${CONFIG.LIVRAISON_TTC ? `Envoi suivi ${euro(CONFIG.LIVRAISON_TTC)} TTC` : '<strong>Envoi suivi offert</strong> en France métropolitaine'}, ou retrait gratuit à l'atelier de Biarritz. Paiement par carte sécurisé (Stripe). Rétractation 14 jours pour les particuliers (calculateur non cloné). Garantie légale de conformité 2 ans${CONFIG.GARANTIE_MOIS ? ` + garantie commerciale ${CONFIG.GARANTIE_MOIS} mois` : ''}, voir les <a href="/conditions-generales-de-vente">CGV</a>.</p>
          ${PRO_HTML}
        </div>
      </div>
    </div>

    <div class="rep-wrap">
      <section class="rep-section">
        <div class="section-tag">Compatibilité</div>
        <h2 class="section-title">Véhicules<br><em>compatibles</em></h2>
        <table class="rep-table">
          <tr><th scope="row">Famille</th><td><code>${esc(p.famille)}</code> (${esc(p.marque)})</td></tr>
          <tr><th scope="row">Moteurs</th><td>${esc(p.moteurs)}</td></tr>
          ${refs.length ? `<tr><th scope="row">N° ${esc(fab)}</th><td>${refs.map((r) => `<code>${esc(B.formatRef(r))}</code>`).join(', ')} <a href="#references">et autres</a></td></tr>` : ''}
          <tr><th scope="row">Véhicules</th><td>${p.modeles.map(esc).join(', ')}</td></tr>
          <tr><th scope="row">Clonage</th><td>${esc(CONFIG.DELAI_CLONAGE)}</td></tr>
          <tr><th scope="row">Vierge</th><td>${esc(CONFIG.DELAI_VIERGE)}</td></tr>
        </table>
        <p class="rep-lead" style="font-size:.9rem">Une même famille couvre plusieurs références matérielles et logicielles, et les modèles marqués « à confirmer » n'ont pas encore été vérifiés sur une pièce. À la commande, indiquez les numéros de l'étiquette de votre calculateur d'origine (fabricant et constructeur) et votre VIN : nous confirmons la compatibilité avant l'expédition, ou nous vous remboursons.</p>
      </section>

${sectionRefs(p, fab)}
      <section class="rep-section">
        <div class="section-tag">Avec clonage</div>
        <h2 class="section-title">Dans l'état<br><em>+ clonage</em></h2>
        <p class="rep-lead">Total ${euro(pc.total)} TTC avec l'envoi suivi : ${euro(pc.maintenant)} à la commande, ${euro(pc.plusTard)} avant le renvoi.</p>
${etapes('clonage')}
        <div style="margin-top:1.6rem"><a href="${commande('clonage')}" class="btn btn-primary" data-dispo-lien>Commander avec clonage</a></div>
      </section>

      <section class="rep-section">
        <div class="section-tag">Dans l'état</div>
        <h2 class="section-title">Dans l'état<br><em>sans clonage</em></h2>
${etapes('etat')}
        <div style="margin-top:1.6rem"><a href="${commande('etat')}" class="btn btn-blue-outline" data-dispo-lien>Commander dans l'état</a></div>
      </section>

      <section class="rep-section">
        <div class="section-tag">Vierge</div>
        <h2 class="section-title">Vierge<br><em>immo off</em></h2>
${etapes('vierge')}
        <div style="margin-top:1.6rem"><a href="${commande('vierge')}" class="btn btn-blue-outline" data-dispo-lien>Commander vierge</a></div>
      </section>

      <section class="rep-section">
        <div class="section-tag">Questions fréquentes</div>
        <h2 class="section-title">${esc(p.famille)} :<br><em>vos questions</em></h2>
${faqHTML(faq)}
      </section>

      <section class="rep-section">
        <div class="section-tag">Autres calculateurs</div>
        <h2 class="section-title">Calculateurs<br><em>en boutique</em></h2>
        <div class="rep-related">
${related.map((x) => `          <a href="${url(x)}">${esc(nomCourt(x))}<small>${esc(x.moteurs)}</small></a>`).join('\n')}
          <a href="/boutique">Tous les calculateurs →<small>Recherche par véhicule</small></a>
        </div>
      </section>
    </div>
  </div>
${foot(scriptStock(), sticky)}`;
}

// Disponibilité : lue en direct (config/boutique, réglée dans la gestion).
// Sans réponse, la page reste commandable : le serveur revérifie à la commande.
function scriptStock() {
  return `  <script>
  (function () {
    fetch('/.netlify/functions/reparation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stock' }) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.stock) return;
        var epuise = function (slug) { return j.stock[slug] === 0; };
        var page = document.body.getAttribute('data-slug');
        if (page && epuise(page)) {
          var t = document.querySelector('[data-dispo-texte]');
          if (t) { t.hidden = false; t.textContent = 'Momentanément épuisé : appelez-nous au ${TEL_TXT}, nous en recevons régulièrement.'; }
          document.querySelectorAll('[data-dispo-lien]').forEach(function (a) { a.classList.add('bt-off'); a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); });
        }
        document.querySelectorAll('.bt-card[data-slug]').forEach(function (c) {
          if (epuise(c.getAttribute('data-slug'))) { c.classList.add('bt-epuise'); var g = c.querySelector('[data-dispo]'); if (g) g.textContent = 'Épuisé'; }
        });
      }, function () {});
  })();
  </script>
`;
}

// ── Hub ───────────────────────────────────────────────────────────────
function hub() {
  const u = SITE + '/boutique';
  const faq = faqGenerale();
  const title = 'Calculateurs moteur d\'occasion vierges ou clonés | Boutique AREPROG';
  const description = 'Calculateurs moteur d\'occasion Bosch, Continental et Delphi (EDC17, SID, MD1, DCM) : vierges immo off ou dans l\'état avec clonage de votre calculateur d\'origine. Paiement en ligne, suivi de commande, atelier à Biarritz.';
  const schemas = [
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Boutique de calculateurs moteur d\'occasion', url: u, description,
      mainEntity: { '@type': 'ItemList', itemListElement: PRODUITS.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: `Calculateur ${nomCourt(p)}`, url: SITE + url(p) })) } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Boutique calculateurs', item: u } ] },
    faqSchema(faq),
  ];
  const min = Math.min(...PRODUITS.map(prixMin));
  const filtres = [{ k: 'tous', nom: 'Tous' }, ...GROUPES.filter((g) => PRODUITS.some((p) => B.groupes(p).includes(g.k)))]
    .map((g, i) => `<button type="button" class="bt-filtre${i ? '' : ' is-on'}" data-groupe="${g.k}" aria-pressed="${i ? 'false' : 'true'}">${esc(g.nom)}</button>`).join('');

  const script = `  <script>
  (function () {
    var q = document.getElementById('bt-q'), cartes = [].slice.call(document.querySelectorAll('.bt-card')), vide = document.getElementById('bt-vide');
    var groupe = 'tous';
    var norm = function (s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); };
    var index = cartes.map(function (c) { return norm(c.textContent); });
    // N° fabricant / constructeur (0281…, 0261S…, A2C…, 9814182680, 04L906021CB…) : tapés avec ou sans espaces.
    var refs = cartes.map(function (c) { return (c.getAttribute('data-refs') || '').split(' ').filter(Boolean); });
    var videNum = document.getElementById('bt-vide-num');
    var fmt = function (n) { return /^0\\d{3}[0-9a-z]\\d{5}$/.test(n) ? (n.slice(0, 1) + ' ' + n.slice(1, 4) + ' ' + n.slice(4, 7) + ' ' + n.slice(7)).toUpperCase() : n.toUpperCase(); };
    function filtrer() {
      var mots = norm(q.value).split(' ').filter(Boolean), n = 0;
      var compact = mots.join('');
      // Un numéro de pièce : au moins 6 caractères dont 4 chiffres, sans mot de plus de 3 lettres (« golf 7 » n'en est pas un).
      var numero = compact.length >= 6 && (compact.match(/\\d/g) || []).length >= 4 && !mots.some(function (m) { return /^[a-z]{4,}$/.test(m); });
      cartes.forEach(function (c, i) {
        var trouve = numero ? refs[i].filter(function (r) { return r.indexOf(compact) === 0 || (compact.length >= 8 && r.indexOf(compact) >= 0); })[0] : null;
        var ok = (groupe === 'tous' || (' ' + c.getAttribute('data-groupes') + ' ').indexOf(' ' + groupe + ' ') >= 0)
          && (trouve || mots.every(function (m) { return index[i].indexOf(m) >= 0 || index[i].replace(/ /g, '').indexOf(m) >= 0; }));
        var badge = c.querySelector('.bt-card-ref');
        if (badge) { badge.hidden = !trouve; badge.textContent = trouve ? 'N° ' + fmt(trouve) + ' reconnu' : ''; }
        c.hidden = !ok; if (ok) n++;
      });
      vide.hidden = n > 0 || numero;
      videNum.hidden = n > 0 || !numero;
    }
    q.addEventListener('input', filtrer);
    document.getElementById('bt-form').addEventListener('submit', function (e) { e.preventDefault(); filtrer(); });
    document.querySelectorAll('.bt-filtre').forEach(function (b) {
      b.addEventListener('click', function () {
        groupe = b.getAttribute('data-groupe');
        document.querySelectorAll('.bt-filtre').forEach(function (x) { x.classList.toggle('is-on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
        filtrer();
      });
    });
    var p = new URLSearchParams(location.search).get('q'); if (p) { q.value = p; filtrer(); }
  })();
  </script>
${scriptStock()}`;

  return `${head({ title, description, canonical: u, ogTitle: 'Boutique de calculateurs moteur d\'occasion | AREPROG', schemas, image: SITE + PRODUITS[0].image + '.jpg' })}
<body data-page="boutique" data-universe="reparation">
  <div id="nav-container"></div>
  <div class="page-wrap" id="contenu">
    <header class="rep-hero">
      <div class="rep-wrap">
        <div class="section-tag">Boutique · envoi partout en France</div>
        <h1>Calculateurs moteur<br><em>d'occasion</em></h1>
        <p>Calculateurs contrôlés à l'atelier AREPROG de Biarritz, vendus vierges immo off, ou dans l'état avec le clonage de votre calculateur d'origine pour un remontage sans codage.</p>
        <div class="rep-search">
          <form class="rep-search-box" id="bt-form" role="search">
            <label for="bt-q" style="position:absolute;left:-9999px">Rechercher un véhicule, un calculateur ou un numéro de pièce</label>
            <input id="bt-q" type="search" autocomplete="off" placeholder="Véhicule, calculateur ou n° de pièce (308 BlueHDi, EDC17C64, 0 281 031 012…)"/>
            <button type="submit">Rechercher</button>
          </form>
        </div>
      </div>
    </header>

    <div class="rep-keys">
      <div class="rep-key"><b>Dès ${euro(min)}</b><span>TTC, prix affichés</span></div>
      <div class="rep-key"><b>2 options</b><span>vierge immo off ou clonage</span></div>
      <div class="rep-key"><b>+ ${euro(CONFIG.CLONAGE_TTC)}</b><span>le clonage, payé avant le renvoi</span></div>
      <div class="rep-key"><b>Suivi</b><span>de la commande en ligne</span></div>
    </div>
    ${PRO_HTML}

    <div class="rep-wrap">
      <section class="rep-section">
        <div class="section-tag">Le stock</div>
        <h2 class="section-title">Choisissez<br><em>votre calculateur</em></h2>
        <div class="bt-filtres" role="group" aria-label="Filtrer par constructeur">${filtres}</div>
        <div class="bt-grid">
${PRODUITS.map(carte).join('\n')}
        </div>
        <p class="rep-lead" id="bt-vide-num" hidden>Ce numéro n'est pas encore dans nos listes, qui ne sont pas complètes : une même famille compte souvent plus de 50 références. <a href="/contact?service=calculateur">Envoyez-nous le n° Bosch (ou Continental, Delphi) et le n° constructeur de l'étiquette</a>, nous vous disons quel calculateur convient.</p>
        <p class="rep-lead" id="bt-vide" hidden>Aucun calculateur en boutique pour cette recherche. <a href="/contact?service=calculateur">Demandez-nous</a> : nous en trouvons d'autres, ou <a href="/reparation">réparons le vôtre</a>.</p>
      </section>

      <section class="rep-section">
        <div class="section-tag">Comment ça marche</div>
        <h2 class="section-title">Avec clonage :<br><em>de la commande au remontage</em></h2>
${etapes('clonage')}
        <div style="display:flex;gap:1rem;margin-top:1.8rem;flex-wrap:wrap">
          <a href="/reparation/compte" class="btn btn-blue-outline">Mon espace client</a>
        </div>
      </section>

      <section class="rep-section">
        <div class="section-tag">Questions fréquentes</div>
        <h2 class="section-title">Calculateur d'occasion :<br><em>vos questions</em></h2>
${faqHTML(faq)}
      </section>
    </div>
  </div>
${foot(script)}`;
}

// ── Commande (noindex) ────────────────────────────────────────────────
function commande() {
  const u = SITE + '/boutique/commande';
  return `${head({ title: 'Commander un calculateur | AREPROG', description: 'Commande d\'un calculateur moteur d\'occasion AREPROG : option, véhicule, livraison et paiement par carte.', canonical: u, robots: 'noindex, follow',
    extraCss: `  <link rel="stylesheet" href="/vehicule-select.css?v=${V.vsel}"/>\n` })}
<body data-page="boutique" data-universe="reparation">
  <div id="nav-container"></div>
  <div class="page-wrap" id="contenu">
    <div class="rep-wrap">
      <nav class="rep-crumbs" aria-label="Fil d'Ariane"><a href="/">Accueil</a> / <a href="/boutique">Boutique calculateurs</a> / <span aria-current="page">Commande</span></nav>
      <header class="rd-tete">
        <div class="section-tag">Commande</div>
        <h1>Commander<br><em>un calculateur</em></h1>
      </header>

      <div class="bt-annule" id="bt-annule" hidden>Le paiement a été abandonné : rien n'a été débité. Vous pouvez reprendre la commande ci-dessous.</div>

      <div id="bt-form" class="rd-grid">
        <div class="rd-main">
          <section class="rd-bloc" aria-labelledby="t-calc">
            <h2 id="t-calc"><span class="rd-num">1</span>Calculateur et option</h2>
            <div class="rc-fg">
              <label for="f-produit" class="rd-label">Calculateur</label>
              <select id="f-produit" class="rc-input vp-select"></select>
            </div>
            <div class="rd-tuiles" id="f-options">
              <label class="rd-tuile"><input type="radio" name="option" value="etat"/><span><b>${esc(OPTIONS.etat.nom)}</b><small id="o-etat"></small></span></label>
              <label class="rd-tuile"><input type="radio" name="option" value="clonage" checked/><span><b>${esc(OPTIONS.clonage.nom)}</b><small id="o-clonage"></small></span></label>
              <label class="rd-tuile"><input type="radio" name="option" value="vierge"/><span><b>${esc(OPTIONS.vierge.nom)}</b><small id="o-vierge"></small></span></label>
            </div>
          </section>

          <section class="rd-bloc" aria-labelledby="t-veh">
            <h2 id="t-veh"><span class="rd-num">2</span>Votre véhicule et votre calculateur</h2>
            <div class="rc-row">
              <div class="rc-fg"><label for="f-marque">Marque <i aria-hidden="true">*</i></label><select id="f-marque" class="rc-input vp-select" required></select></div>
              <div class="rc-fg"><label for="f-modele">Modèle <i aria-hidden="true">*</i></label><select id="f-modele" class="rc-input vp-select" required></select></div>
            </div>
            <div class="rc-fg" id="modele-autre" hidden><label for="f-modele-autre">Précisez le modèle et la version <i aria-hidden="true">*</i></label><input id="f-modele-autre" class="rc-input" maxlength="80" placeholder="ex. Peugeot 308 SW 1.6 BlueHDi 120"/><small class="bt-aide">Seuls les véhicules compatibles avec ce calculateur sont proposés. Pour une autre version, nous vérifierons la compatibilité avec l'étiquette de votre calculateur avant l'expédition.</small></div>
            <div class="rc-row rd-row-3">
              <div class="rc-fg"><label for="f-annee">Année</label><select id="f-annee" class="rc-input vp-select"></select></div>
              <div class="rc-fg"><label for="f-moteur">Motorisation</label><input id="f-moteur" class="rc-input" maxlength="60" placeholder="ex. 1.6 BlueHDi 120"/></div>
              <div class="rc-fg"><label for="f-vin">N° de châssis (VIN)</label><input id="f-vin" class="rc-input" maxlength="17" placeholder="17 caractères" autocapitalize="characters"/></div>
            </div>
            <div class="rc-fg">
              <label for="f-ref">Références de l'étiquette de votre calculateur d'origine <i aria-hidden="true" id="ref-req">*</i></label>
              <input id="f-ref" class="rc-input" maxlength="120" placeholder="ex. Bosch 0 281 0xx xxx · PSA 98 xxx xxx 80"/>
              <small class="rc-aide">Le numéro du fabricant (Bosch 0 281… en diesel, 0 261… en essence ; Continental A2C… ; Delphi 28…) et le numéro constructeur : ils nous permettent de vérifier la compatibilité avant l'envoi.</small>
            </div>
          </section>

          <section class="rd-bloc" aria-labelledby="t-livr">
            <h2 id="t-livr"><span class="rd-num">3</span>Livraison</h2>
            <div class="rd-tuiles">
              <label class="rd-tuile"><input type="radio" name="livraison" value="envoi" checked/><span><b>Envoi suivi</b><small>${CONFIG.LIVRAISON_TTC ? euro(CONFIG.LIVRAISON_TTC) + ' TTC' : 'Offert'}, à l'adresse de votre espace client (ou une autre).</small></span></label>
              <label class="rd-tuile"><input type="radio" name="livraison" value="retrait"/><span><b>Retrait à Biarritz</b><small>Gratuit, à l'atelier, sur rendez-vous.</small></span></label>
            </div>
            <div id="adr-bloc">
              <label class="rd-check"><input type="checkbox" id="f-autre-adr"/><span>Livrer à une autre adresse que celle de mon espace</span></label>
              <div id="adr-champs" hidden>
                <div class="rc-fg"><label for="f-r-nom">Destinataire <i aria-hidden="true">*</i></label><input id="f-r-nom" class="rc-input" maxlength="120"/></div>
                <div class="rc-fg"><label for="f-r-adresse">Adresse <i aria-hidden="true">*</i></label><input id="f-r-adresse" class="rc-input" maxlength="160"/></div>
                <div class="rc-row rc-row-cp">
                  <div class="rc-fg"><label for="f-r-cp">Code postal <i aria-hidden="true">*</i></label><input id="f-r-cp" class="rc-input" maxlength="10"/></div>
                  <div class="rc-fg"><label for="f-r-ville">Ville <i aria-hidden="true">*</i></label><input id="f-r-ville" class="rc-input" maxlength="80"/></div>
                </div>
              </div>
            </div>
          </section>

          <section class="rd-bloc" id="b-compte" aria-labelledby="t-espace" hidden>
            <h2 id="t-espace"><span class="rd-num">4</span>Votre espace client</h2>
            <p class="rd-aide" style="margin-top:0">Il garde vos coordonnées et affiche le suivi de la commande. Ouverture immédiate.</p>
            <div id="acces"></div>
          </section>
        </div>

        <aside class="rd-ticket" aria-label="Récapitulatif">
          <div class="rd-ticket-in">
            <div class="rd-ticket-tag">Votre commande</div>
            <div class="rd-t-boitier" id="t-nom"></div>
            <div class="rd-t-veh" id="t-opt"></div>
            <table class="bt-t-lignes" id="t-lignes"></table>
            <div class="rd-t-prix" id="t-maintenant"></div>
            <div class="rd-t-note" id="t-plustard"></div>
            <p class="rd-t-note" id="t-pro">Garage ? <a href="/reparation/pro">Compte pro</a> : −${CONFIG.REMISE_PRO} % sur le HT.</p>
            <div class="rd-t-compte" id="t-compte"></div>
            <fieldset class="bt-paiement" id="t-paiement" hidden>
              <legend>Règlement</legend>
              <label><input type="radio" name="paiement" value="carte" checked/><span>Carte bancaire, maintenant</span></label>
              <label><input type="radio" name="paiement" value="30j"/><span>À ${CONFIG.ECHEANCE_JOURS} jours, sur facture <small id="t-encours"></small></span></label>
            </fieldset>
            <label class="rd-check rd-cond"><input type="checkbox" id="f-cgv"/><span>J'accepte les <a href="/conditions-generales-de-vente" target="_blank" rel="noopener">conditions générales de vente</a> et je confirme avoir vérifié la famille de mon calculateur.</span></label>
            <label class="rd-check rd-cgv" id="l-delai"><input type="checkbox" id="f-delai"/><span>Commencez sans attendre la fin de mon délai de rétractation de 14 jours. Je peux me rétracter tant que le clonage n'est pas terminé, en payant la part déjà réalisée. Ensuite, je perds ce droit.<small>Facultatif. Sans cette demande, le travail commence après 14 jours.</small></span></label>
            <input type="text" id="f-website" class="rd-leurre" tabindex="-1" autocomplete="off" aria-hidden="true"/>
            <button type="button" class="btn btn-primary rd-go" id="b-payer">Payer par carte</button>
            <p class="rc-err" id="t-err" role="alert"></p>
            <p class="rd-t-note" id="t-secu">Paiement sécurisé par Stripe. Vous êtes redirigé vers sa page de paiement.</p>
          </div>
        </aside>
      </div>
    </div>
  </div>
  <script src="/boutique-data.js?v=${V.data}"></script>
  <script src="/vehicules-data.js?v=${V.vsel}"></script>
  <script src="/vehicule-select.js?v=${V.vsel}"></script>
  <script src="/reparation-compte.js?v=${V.compte}"></script>
  <script src="/boutique-commande.js?v=${V.cmd}"></script>
${foot('', ' ')}`;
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
  const dir = path.join(ROOT, 'boutique');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), hub());
  fs.writeFileSync(path.join(dir, 'commande.html'), commande());
  PRODUITS.forEach((p) => {
    for (const ext of ['.jpg', '.webp', '-600.webp']) {
      if (!fs.existsSync(path.join(ROOT, p.image + ext))) throw new Error(`visuel manquant : ${p.image}${ext}`);
    }
    fs.writeFileSync(path.join(dir, p.slug + '.html'), fiche(p));
  });

  const urls = ['/boutique', ...PRODUITS.map(url)];
  remplacerBloc('sitemap.xml', '<!-- BOUTIQUE:START (tools/build-boutique.js) -->', '  <!-- BOUTIQUE:END -->',
    urls.map((x) => `  <url><loc>${SITE}${x}</loc><lastmod>${TODAY}</lastmod></url>`).join('\n') + '\n');

  const pages = ['index', ...PRODUITS.map((p) => p.slug), 'commande'];
  const pad = (s, n) => s + ' '.repeat(Math.max(1, n - s.length));
  remplacerBloc('_redirects', '# BOUTIQUE:START (tools/build-boutique.js)', '# BOUTIQUE:END',
    pages.map((s) => s === 'index'
      ? pad('/boutique', 45) + pad('/boutique/index.html', 49) + '200!'   // « ! » : sinon 301 vers /boutique/
      : pad('/boutique/' + s, 45) + pad('/boutique/' + s + '.html', 49) + '200').join('\n') + '\n');

  console.log(`hub + commande + ${PRODUITS.length} fiches générées, ${urls.length} URL dans le sitemap`);
}

main();
