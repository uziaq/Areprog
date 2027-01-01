/* ═══════════════════════════════════════════
 AREPROG — nav.js V2
 Navigation (desktop + mobile), pied de page, barre d'action mobile,
 comportements partagés (FAQ .c-faq, révélation .reveal).
 Une seule source de liens : SITE_MAP. Ajouter une page = une entrée ici
 (+ _redirects + sitemap.xml).
 ═══════════════════════════════════════════ */

// Classe `js` sur <html> le plus tôt possible : shared.css ne masque les
// éléments .reveal (et ne replie les FAQ .c-faq) que si JS tourne.
document.documentElement.classList.add('js');

// ── Mesure d'audience Umami — sans cookie, sans donnée personnelle ─────────
// Remplacer la valeur ci-dessous par l'identifiant fourni par
// cloud.umami.is (une seule fois, ici) active le suivi sur tout le site.
// À faire en même temps : le déclarer dans /politique-confidentialite, qui dit
// aujourd'hui que le site n'utilise pas de mesure d'audience.
const UMAMI_WEBSITE_ID = 'UMAMI_WEBSITE_ID';
if (UMAMI_WEBSITE_ID && UMAMI_WEBSITE_ID !== 'UMAMI_WEBSITE_ID' && !document.querySelector('script[data-website-id]')) {
  const umamiScript = document.createElement('script');
  umamiScript.defer = true;
  umamiScript.src = 'https://cloud.umami.is/script.js';
  umamiScript.setAttribute('data-website-id', UMAMI_WEBSITE_ID);
  document.head.appendChild(umamiScript);
}

const SITE = {
  tel: '+33667924630',
  telDisplay: '06 67 92 46 30',
  wa: '33667924630',
};

/* Arborescence unique. `nav` : rubrique de la barre desktop / du menu mobile.
   `footer` : colonne du pied de page. `badge` : 'new' ou texte. */
const SITE_MAP = [
  { id: 'reprogrammation', label: 'Reprogrammation', href: '/reprogrammation', match: ['/reprogrammation', '/entretien'],
    groups: [
      { label: 'Performance', items: [
        { label: 'Stage 1', href: '/reprogrammation/stage1' },
        { label: 'Stage 2', href: '/reprogrammation/stage2' },
        { label: 'Conversion E85', href: '/reprogrammation/conversion-e85' },
        { label: 'Optimisation consommation', href: '/reprogrammation/optimisation-consommation' },
      ] },
      { label: 'Boîte de vitesses', items: [
        { label: 'Reprogrammation boîte (TCU)', href: '/reprogrammation/boite-vitesse', badge: 'new' },
        { label: 'Vidange boîte automatique', href: '/entretien/vidange-boite-automatique' },
      ] },
      { label: 'Antipollution', items: [
        { label: 'Désactivation EGR', short: 'EGR', href: '/reprogrammation/desactivation-egr' },
        { label: 'Désactivation FAP', short: 'FAP', href: '/reprogrammation/desactivation-fap' },
        { label: 'Désactivation AdBlue', short: 'AdBlue', href: '/reprogrammation/desactivation-adblue' },
      ] },
      { label: 'Calculateur', items: [
        { label: 'Déblocage calculateur', href: '/reprogrammation/deblocage-calculateur', badge: 'new' },
      ] },
    ],
    foot: [
      { label: 'Toutes les prestations →', href: '/reprogrammation' },
      { label: 'Tarifs →', href: '/tarifs' },
    ] },
  { id: 'diagnostic', label: 'Diagnostic', hubLabel: 'Diagnostic multimarque', href: '/diagnostic', match: ['/diagnostic', '/activation'],
    groups: [
      { label: 'Diagnostic', items: [
        { label: 'Diagnostic multimarque', href: '/diagnostic' },
        { label: 'Diagnostic VAG', href: '/diagnostic/vag', badge: 'ODIS' },
        { label: 'Diagnostic BMW · MINI', href: '/diagnostic/bmw', badge: 'ISTA' },
      ] },
      { label: 'Activations', items: [
        { label: 'Activation CarPlay', href: '/activation/carplay' },
      ] },
    ],
    foot: [
      { label: 'Diagnostic : toutes marques →', href: '/diagnostic' },
      { label: 'Tarifs →', href: '/tarifs' },
    ] },
  // Réparation : un lien par catégorie du hub (#cat-<clé> de reparation-data.js),
  // jamais un lien par boîtier.
  { id: 'reparation', label: 'Réparation', hubLabel: 'Tous les boîtiers réparés', href: '/reparation', match: ['/reparation', '/boutique'],
    groups: [
      { label: 'Par type de boîtier', items: [
        { label: 'Compteurs & cockpits', href: '/reparation#cat-compteur' },
        { label: 'Calculateurs moteur', href: '/reparation#cat-moteur' },
        { label: 'BCM, BSI & confort', href: '/reparation#cat-confort' },
        { label: 'Antidémarrage & accès', href: '/reparation#cat-acces' },
        { label: 'Boîtes de vitesses', href: '/reparation#cat-boite' },
      ] },
      { label: ' ', items: [
        { label: 'ABS, ESP & freinage', href: '/reparation#cat-freinage' },
        { label: 'Direction assistée', href: '/reparation#cat-direction' },
        { label: 'Airbag', href: '/reparation#cat-securite' },
        { label: 'AdBlue', href: '/reparation#cat-antipollution' },
      ] },
      { label: 'Votre réparation', items: [
        { label: 'Confier un boîtier', href: '/reparation/demande' },
        { label: 'Calculateurs d\'occasion', href: '/boutique', badge: 'new' },
        { label: 'Mon espace client', href: '/reparation/compte' },
        { label: 'Compte professionnel', href: '/reparation/pro' },
      ] },
    ],
    foot: [
      { label: 'Tous les boîtiers réparés →', href: '/reparation' },
      { label: 'Recherche par référence ou code défaut →', href: '/reparation#rep-q' },
    ] },
  { id: 'tarifs', label: 'Tarifs', href: '/tarifs', match: ['/tarifs'] },
  { id: 'atelier', label: 'Atelier', href: '/about', match: ['/about', '/rdv', '/faq', '/blog', '/guide-reprogrammation-moteur', '/contact', '/simulateur'],
    groups: [
      { label: "L'atelier", items: [
        { label: 'À propos', href: '/about' },
        { label: 'Prendre rendez-vous', href: '/rdv' },
        { label: 'Contact & devis', href: '/contact' },
      ] },
      { label: 'Ressources', items: [
        { label: 'FAQ', href: '/faq' },
        { label: 'Simulateur de gains', href: '/simulateur' },
        { label: 'Blog & conseils', href: '/blog' },
        { label: 'Guide reprogrammation', href: '/guide-reprogrammation-moteur' },
      ] },
    ] },
];

/* Pied de page : réutilise SITE_MAP (aucun lien du V1 n'est perdu). */
const FOOTER_COLS = [
  { title: 'Reprogrammation', from: 'reprogrammation' },
  { title: 'Diagnostic', from: 'diagnostic', group: 'Diagnostic', extra: [{ label: 'Activation CarPlay', href: '/activation/carplay' }],
    sub: { title: 'Réparation', from: 'reparation', group: 'Votre réparation', extra: [{ label: 'Tous les boîtiers réparés', href: '/reparation' }, { label: 'Calculateurs d\'occasion', href: '/boutique' }] } },
  { title: 'Atelier', links: [
    { label: 'Biarritz · Pays Basque', href: '/rdv' },
    { label: 'Sur rendez-vous, lun.–sam.', href: '/rdv' },
    { label: 'À propos', href: '/about' },
    { label: 'Blog & conseils', href: '/blog' },
  ] },
  { title: 'Navigation', links: [
    { label: 'Tarifs 2026', href: '/tarifs' },
    { label: 'Simulateur de gains', href: '/simulateur' },
    { label: 'FAQ', href: '/faq' },
    { label: 'Guide reprogrammation', href: '/guide-reprogrammation-moteur' },
    { label: 'Devis gratuit', href: '/contact' },
    { label: 'Prendre RDV', href: '/rdv' },
  ] },
];
const LEGAL_LINKS = [
  { label: 'Mentions légales', href: '/mentions-legales' },
  { label: 'Conditions atelier et réparation', href: '/conditions-atelier' },
  { label: 'CGV boutique', href: '/conditions-generales-de-vente' },
  { label: 'Renoncer au contrat ici', href: '/retractation' },
  { label: 'Confidentialité', href: '/politique-confidentialite' },
  { label: 'Plan du site', href: '/sitemap-visuel' },
];

// ── Icônes (SVG trait 1,5 px, gabarits constants) ──
const ICON = {
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>',
  phone: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/></svg>',
  wa: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.39-1.47-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.6-.92-2.2-.24-.59-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.07c.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2-1.42.25-.7.25-1.29.18-1.41-.08-.13-.27-.2-.57-.35zM12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2z"/></svg>',
  doc: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M6 2h9l5 5v15H6z M14 2v6h6 M9 13h8 M9 17h6"/></svg>',
};

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const badgeHTML = (b, cls) => !b ? '' : (b === 'new'
  ? ` <span class="${cls} ${cls}--new${cls === 'nm-badge' ? ' nm-new' : ''}">NEW</span>`
  : ` <span class="${cls}">${esc(b)}</span>`);

function buildDesktopNav() {
  const items = SITE_MAP.map((sec, i) => {
    if (!sec.groups) return `<li><a href="${sec.href}" class="nav-top" data-section="${sec.id}">${esc(sec.label)}</a></li>`;
    const ddId = 'nav-dd-' + sec.id;
    const one = sec.groups.length < 2 ? ' nav-mega--1' : '';
    const cols = sec.groups.map(g => `<div class="nav-mega-group"><p class="dropdown-group-label">${esc(g.label)}</p><ul>${
      g.items.map(it => `<li><a href="${it.href}">${esc(it.label)}${badgeHTML(it.badge, 'nav-badge')}</a></li>`).join('')
    }</ul></div>`).join('');
    const foot = sec.foot ? `<div class="nav-mega-foot">${sec.foot.map(f => `<a href="${f.href}">${esc(f.label)}</a>`).join('')}</div>` : '';
    return `<li class="nav-dropdown">
 <a href="${sec.href}" class="nav-top" data-section="${sec.id}">${esc(sec.label)}</a>
 <button type="button" class="nav-dd-toggle" aria-expanded="false" aria-controls="${ddId}" aria-label="Sous-menu ${esc(sec.label)}">${ICON.chevron}</button>
 <div class="nav-dropdown-menu nav-mega${one}" id="${ddId}"><div class="nav-mega-cols">${cols}</div>${foot}</div>
</li>`;
  }).join('');
  return `
<a href="#contenu" class="skip-link">Aller au contenu</a>
<nav class="site-nav" aria-label="Navigation principale">
 <a href="/" class="nav-logo" aria-label="AREPROG — accueil">ARE<span>PROG</span></a>
 <ul class="nav-links">${items}</ul>
 <div class="nav-right">
  <a href="tel:${SITE.tel}" class="nav-tel" aria-label="Appeler le ${SITE.telDisplay}">${ICON.phone}<span class="nav-tel-num">${SITE.telDisplay}</span></a>
  <a href="/contact" class="nav-cta" data-devis>Devis gratuit</a>
  <button class="nav-burger" id="burger" type="button" aria-label="Ouvrir le menu" aria-expanded="false" aria-controls="navMobile">
   <span></span><span></span><span></span>
  </button>
 </div>
</nav>`;
}

function buildMobileNav() {
  const secs = SITE_MAP.filter(s => s.groups && s.id !== 'atelier').map(sec => `
 <details class="nm-group" data-section="${sec.id}">
  <summary>${esc(sec.label)}</summary>
  <div class="nm-panel">
   <a href="${sec.href}" class="nm-hub">${esc(sec.hubLabel || 'Toutes les prestations')} →</a>
   ${sec.groups.map(g => `${g.label.trim() ? `<div class="nm-label">${esc(g.label)}</div>` : ''}${
     g.items.filter(it => it.href !== sec.href).map(it => `<a href="${it.href}">${esc(it.label)}${badgeHTML(it.badge, 'nm-badge')}</a>`).join('')
   }`).join('')}
  </div>
 </details>`).join('');
  const atelier = SITE_MAP.find(s => s.id === 'atelier');
  const grid = [{ label: 'Tarifs', href: '/tarifs' }]
    .concat(...atelier.groups.map(g => g.items))
    .filter(it => it.href !== '/contact' && it.href !== '/rdv');
  return `
<div class="nav-mobile" id="navMobile">
 <div class="nm-body">
  <a href="/" class="nm-link">Accueil</a>
  ${secs}
  <div class="nm-grid">${grid.map(it => `<a href="${it.href}">${esc(it.label)}</a>`).join('')}</div>
 </div>
 <div class="nm-actions">
  <a href="/contact" class="nm-btn nm-btn-primary" data-devis>${ICON.doc}Devis</a>
  <a href="/rdv" class="nm-btn">RDV</a>
  <a href="#" class="nm-btn" data-wa target="_blank" rel="noopener">${ICON.wa}WhatsApp</a>
 </div>
</div>`;
}

function buildFooter() {
  const byGroup = (secId, groupLabel) => {
    const sec = SITE_MAP.find(s => s.id === secId);
    const groups = groupLabel ? sec.groups.filter(g => g.label === groupLabel) : sec.groups;
    return [].concat(...groups.map(g => g.items));
  };
  const links = arr => arr.map(it => `<a href="${it.href}">${esc(it.label)}</a>`).join('');
  const cols = FOOTER_COLS.map(c => {
    let html = `<div class="footer-col"><p class="footer-col-title">${esc(c.title)}</p>`;
    html += links(c.links || byGroup(c.from, c.group));
    if (c.extra) html += links(c.extra);
    if (c.sub) html += `<p class="footer-col-title">${esc(c.sub.title)}</p>` + links((c.sub.extra || []).concat(byGroup(c.sub.from, c.sub.group)));
    return html + '</div>';
  }).join('');
  return `
<footer class="site-footer">
 <div class="c-gauge" aria-hidden="true"></div>
 <div class="footer-top">
  <div class="footer-brand">
   <a href="/" class="footer-logo">ARE<span>PROG</span></a>
   <p>Reprogrammation moteur et diagnostic électronique, dans notre atelier de Biarritz. Sur rendez-vous, du lundi au samedi.</p>
   <a href="tel:${SITE.tel}" class="footer-tel">${SITE.telDisplay}</a>
  </div>
  ${cols}
 </div>
 <div class="footer-bottom">
  <span>© ${new Date().getFullYear()} AREPROG — Reprogrammation moteur en atelier, Biarritz</span>
  <div class="footer-bottom-links">${links(LEGAL_LINKS)}</div>
 </div>
</footer>`;
}

// ── Page courante ──
function normPath(p) {
  p = (p || '/').replace(/\.html$/, '').replace(/\/index$/, '/');
  if (p.length > 1) p = p.replace(/\/$/, '');
  return p || '/';
}
const CURRENT_PATH = normPath(location.pathname);

function findItem(path) {
  for (const sec of SITE_MAP) {
    for (const g of (sec.groups || [])) for (const it of g.items) if (it.href === path) return it;
  }
  return null;
}

// ── Lien WhatsApp contextuel (réutilisé par whatsapp-widget.js) ──
function waUrl() {
  const it = findItem(CURRENT_PATH);
  const sujet = it && CURRENT_PATH !== '/' ? it.label : '';
  const msg = sujet
    ? `Bonjour AREPROG, je souhaite un devis pour : ${sujet}. Mon véhicule : `
    : "Bonjour AREPROG, je souhaite un renseignement / un devis pour mon véhicule : ";
  return `https://wa.me/${SITE.wa}?text=${encodeURIComponent(msg)}`;
}
/* Univers Réparation : la demande se fait sur /reparation/demande (dossier, prix,
   fiche d'envoi), jamais par le formulaire de contact. Renvoie null ailleurs. */
const REPARATION_ARTICLES = {
  '/blog/bsi-hs-symptomes': 'bsi-peugeot-citroen',
  '/blog/calculateur-moteur-hs-symptomes': '',
  '/blog/mecatronique-dsg7-dq200-hs': 'mecatronique-dq200-dsg7',
  '/blog/clonage-calculateur-moteur': 'calculateur-moteur-bosch-edc17-med17',
};
function reparationUrl() {
  const demande = '/reparation/demande';
  if (CURRENT_PATH === demande) return '#rd-form';   // ne pas recharger un formulaire en cours
  let slug = REPARATION_ARTICLES[CURRENT_PATH];
  if (slug === undefined) {
    if (CURRENT_PATH !== '/reparation' && !CURRENT_PATH.startsWith('/reparation/')) return null;
    slug = CURRENT_PATH.split('/')[2] || '';
    if (['compte', 'pro', 'avis'].includes(slug)) slug = '';
  }
  return demande + (slug ? '?b=' + encodeURIComponent(slug) : '');
}
function devisUrl() {
  const rep = reparationUrl();
  if (rep) return rep;
  const svc = (document.body && document.body.dataset.service || '').trim();
  return svc ? '/contact?service=' + encodeURIComponent(svc) : '/contact';
}
window.AREPROG = { SITE, SITE_MAP, waUrl, devisUrl };

function buildActionBar() {
  const bar = document.createElement('div');
  bar.className = 'c-actionbar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Contact rapide');
  bar.innerHTML = `
 <a href="tel:${SITE.tel}" class="c-actionbar__call">${ICON.phone}Appeler</a>
 <a href="#" class="c-actionbar__wa" data-wa target="_blank" rel="noopener">${ICON.wa}WhatsApp</a>
 <a href="/contact" class="c-actionbar__devis" data-devis>${ICON.doc}Devis gratuit</a>`;
  return bar;
}

document.addEventListener('DOMContentLoaded', () => {
  const root = document.documentElement;

  // ── Injection nav + pied de page
  const navContainer = document.getElementById('nav-container');
  if (navContainer) navContainer.innerHTML = buildDesktopNav() + buildMobileNav();
  const footerContainer = document.getElementById('footer-container');
  if (footerContainer) footerContainer.innerHTML = buildFooter();

  // ── Barre d'action mobile (pages publiques avec nav)
  if (navContainer && document.body.dataset.actionbar !== 'off') {
    document.body.appendChild(buildActionBar());
    root.classList.add('has-actionbar');
  }

  // ── Liens contextuels Devis / WhatsApp
  const enReparation = !!reparationUrl();
  document.querySelectorAll('[data-devis]').forEach(a => {
    a.href = devisUrl();
    if (enReparation) a.lastChild.textContent = 'Faire réparer';
  });
  document.querySelectorAll('[data-wa]').forEach(a => { a.href = waUrl(); });

  // ── Cible du lien d'évitement
  if (!document.getElementById('contenu')) {
    const main = document.querySelector('main, .page-wrap, header.hero, .c-hero, .contact-hero');
    if (main) { main.id = 'contenu'; main.setAttribute('tabindex', '-1'); }
  }

  // ── Page active (par chemin, plus fiable que data-page)
  document.querySelectorAll('#nav-container a[href^="/"]').forEach(a => {
    if (normPath(a.getAttribute('href')) === CURRENT_PATH && !a.classList.contains('nav-logo') && !a.hasAttribute('data-devis')) {
      a.classList.add('active');
      a.setAttribute('aria-current', 'page');
    }
  });
  SITE_MAP.forEach(sec => {
    const on = sec.match && sec.match.some(m => CURRENT_PATH === m || CURRENT_PATH.startsWith(m + '/'));
    if (!on) return;
    document.querySelectorAll(`[data-section="${sec.id}"]`).forEach(el => {
      if (el.tagName === 'DETAILS') el.open = true; else el.classList.add('active');
    });
  });

  // ── Burger
  const burger = document.getElementById('burger');
  const mobile = document.getElementById('navMobile');
  if (burger && mobile) {
    const setMenu = isOpen => {
      mobile.classList.toggle('open', isOpen);
      burger.setAttribute('aria-expanded', isOpen);
      burger.setAttribute('aria-label', isOpen ? 'Fermer le menu' : 'Ouvrir le menu');
      root.classList.toggle('nav-mobile-open', isOpen);
    };
    burger.addEventListener('click', () => setMenu(!mobile.classList.contains('open')));
    mobile.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setMenu(false)));
    document.addEventListener('click', e => {
      if (mobile.classList.contains('open') && !mobile.contains(e.target) && !e.target.closest('.site-nav')) setMenu(false);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && mobile.classList.contains('open')) { setMenu(false); burger.focus(); }
    });
    // Passage en desktop avec le menu ouvert : on le referme.
    window.matchMedia('(min-width: 1024px)').addEventListener('change', e => { if (e.matches) setMenu(false); });
  }

  // ── Menus déroulants desktop (bouton séparé du lien de rubrique)
  const closeAllDropdowns = except => {
    document.querySelectorAll('.nav-dd-toggle[aria-expanded="true"]').forEach(t => {
      if (t === except) return;
      t.setAttribute('aria-expanded', 'false');
      document.getElementById(t.getAttribute('aria-controls'))?.classList.remove('open');
    });
  };
  document.querySelectorAll('.nav-dd-toggle').forEach(toggle => {
    const menu = document.getElementById(toggle.getAttribute('aria-controls'));
    if (!menu) return;
    toggle.addEventListener('click', e => {
      e.stopPropagation();
      const willOpen = toggle.getAttribute('aria-expanded') !== 'true';
      closeAllDropdowns(toggle);
      toggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      menu.classList.toggle('open', willOpen);
    });
    toggle.closest('.nav-dropdown').addEventListener('keydown', e => {
      if (e.key === 'Escape' && menu.classList.contains('open')) { closeAllDropdowns(); toggle.focus(); }
    });
    // Le focus clavier qui quitte la rubrique referme le panneau.
    toggle.closest('.nav-dropdown').addEventListener('focusout', e => {
      if (!e.currentTarget.contains(e.relatedTarget) && e.relatedTarget) closeAllDropdowns();
    });
  });
  document.addEventListener('click', e => { if (!e.target.closest('.nav-dropdown')) closeAllDropdowns(); }, { capture: true });
  document.addEventListener('touchstart', e => { if (!e.target.closest('.nav-dropdown')) closeAllDropdowns(); }, { passive: true });

  // ── Barre d'action masquée pendant la saisie (clavier ouvert)
  const isField = el => el && el.matches && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]), textarea, select');
  document.addEventListener('focusin', e => { if (isField(e.target)) root.classList.add('field-focus'); });
  document.addEventListener('focusout', e => { if (isField(e.target)) root.classList.remove('field-focus'); });
});

/* ══════════════════════════════════════
   Barre d'action / d'appel — masquage au défilement vers le bas.
   Pose `callbar-hidden` sur <html> (lu par shared.css et whatsapp-widget.js).
══════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  if (!document.querySelector('.c-actionbar, .mobile-call-bar')) return;
  const root = document.documentElement;
  const SEUIL = 8, ZONE_HAUTE = 80, ZONE_BASSE = 60;
  let dernierY = window.scrollY;
  let enAttente = false;
  window.addEventListener('scroll', () => {
    if (enAttente) return;
    enAttente = true;
    requestAnimationFrame(() => {
      const y = Math.max(0, window.scrollY);
      const enBas = (y + window.innerHeight) >= (document.body.scrollHeight - ZONE_BASSE);
      if (Math.abs(y - dernierY) > SEUIL) {
        root.classList.toggle('callbar-hidden', y > ZONE_HAUTE && y > dernierY && !enBas);
        dernierY = y;
      }
      enAttente = false;
    });
  }, { passive: true });
});

/* ══════════════════════════════════════
   FAQ accordéon — uniquement .c-faq (les anciennes FAQ de page gardent
   leur propre script : pas de double binding).
══════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  let n = 0;
  document.querySelectorAll('.c-faq').forEach(faq => {
    if (faq.dataset.faqBound) return;
    faq.dataset.faqBound = '1';
    faq.querySelectorAll('.c-faq__item').forEach(item => {
      const btn = item.querySelector('.c-faq__q button');
      const panel = item.querySelector('.c-faq__a');
      if (!btn || !panel) return;
      if (!panel.id) panel.id = 'c-faq-a-' + (++n);
      btn.setAttribute('aria-controls', panel.id);
      const open = btn.getAttribute('aria-expanded') === 'true';
      item.classList.toggle('is-open', open);
      btn.addEventListener('click', () => {
        const willOpen = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        item.classList.toggle('is-open', willOpen);
      });
    });
  });
});

/* ══════════════════════════════════════
   Révélation au défilement (.reveal → .visible). Sans IntersectionObserver
   ou avec prefers-reduced-motion : tout est affiché d'emblée.
══════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  const els = document.querySelectorAll('.reveal:not(.visible)');
  if (!els.length) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !('IntersectionObserver' in window)) {
    els.forEach(el => el.classList.add('visible'));
    return;
  }
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) { en.target.classList.add('visible'); io.unobserve(en.target); }
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  els.forEach(el => io.observe(el));
});
