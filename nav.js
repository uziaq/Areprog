/* ═══════════════════════════════════════════
 AREPROG — nav.js v3
 Navigation, footer, SEO schema, WhatsApp widget
 ═══════════════════════════════════════════ */

// ── Mesure d'audience Umami — sans cookie, sans donnée personnelle ─────────
// Point unique : avant, ce <script> (avec un ID factice "UMAMI_WEBSITE_ID")
// était dupliqué tel quel dans le <head> de chaque page, si bien que le vrai
// identifiant n'a jamais remplacé le texte d'exemple sur aucune des 29
// pages concernées — zéro donnée de trafic collectée depuis la mise en
// ligne. Remplacer la valeur ci-dessous par l'identifiant fourni par
// cloud.umami.is (une seule fois, ici) active le suivi sur tout le site.
const UMAMI_WEBSITE_ID = 'UMAMI_WEBSITE_ID';
if (UMAMI_WEBSITE_ID && UMAMI_WEBSITE_ID !== 'UMAMI_WEBSITE_ID' && !document.querySelector('script[data-website-id]')) {
  const umamiScript = document.createElement('script');
  umamiScript.defer = true;
  umamiScript.src = 'https://cloud.umami.is/script.js';
  umamiScript.setAttribute('data-website-id', UMAMI_WEBSITE_ID);
  document.head.appendChild(umamiScript);
}

const NAV_HTML = `
<a href="#contenu" class="skip-link">Aller au contenu</a>
<nav>
 <a href="/" class="nav-logo">ARE<span>PROG</span></a>
 <ul class="nav-links">
 <li><a href="/" data-page="index">Accueil</a></li>
 <li class="nav-dropdown">
 <a href="#" class="nav-dropdown-toggle" data-page="diagnostic">Diagnostic ▾</a>
 <ul class="nav-dropdown-menu">
 <li><a href="/diagnostic">Diagnostic multimarque</a></li>
 <li><a href="/diagnostic/vag">Diagnostic VAG <span class="nav-badge">ODIS</span></a></li>
 <li><a href="/diagnostic/bmw">Diagnostic BMW <span class="nav-badge">ISTA</span></a></li>
 <li><a href="/activation/carplay">Activation CarPlay</a></li>
 </ul>
 </li>
 <li class="nav-dropdown">
 <a href="#" class="nav-dropdown-toggle" data-page="reparation">Réparation ▾</a>
 <ul class="nav-dropdown-menu">
 <li><a href="/reparation">Tous les boîtiers <span class="nav-badge" style="color:#10a36d;border-color:rgba(11,122,82,.4)">NEW</span></a></li>
 <li class="dropdown-divider"></li>
 <li class="dropdown-group-label">Accès &amp; démarrage</li>
 <li><a href="/reparation/cas3-bmw-mini">CAS3 BMW · MINI</a></li>
 <li><a href="/reparation/bcm2-audi">BCM2 Audi (J393)</a></li>
 <li><a href="/reparation/elv-esl-mercedes">ELV / ESL Mercedes</a></li>
 <li><a href="/reparation/bsi-peugeot-citroen">BSI Peugeot · Citroën</a></li>
 <li class="dropdown-group-label">Confort</li>
 <li><a href="/reparation/frm-bmw-mini">FRM BMW · MINI</a></li>
 <li><a href="/reparation/uch-renault">UCH Renault</a></li>
 <li class="dropdown-group-label">Boîte &amp; moteur</li>
 <li><a href="/reparation/tcu-7g-tronic-mercedes">TCU 7G-Tronic</a></li>
 <li><a href="/reparation/mecatronique-dq200-dsg7">Mécatronique DQ200</a></li>
 <li><a href="/reparation/calculateur-moteur-bosch-edc17-med17">Calculateur EDC17 / MED17</a></li>
 <li class="dropdown-divider"></li>
 <li><a href="/reparation/demande">Demander une prise en charge</a></li>
 <li><a href="/reparation/suivi">Suivre mon dossier</a></li>
 <li><a href="/reparation/pro">Compte professionnel</a></li>
 </ul>
 </li>
 <li class="nav-dropdown">
 <a href="#" class="nav-dropdown-toggle" data-page="reprogrammation">Reprogrammation ▾</a>
 <ul class="nav-dropdown-menu">
 <li><a href="/reprogrammation/stage1">Stage 1</a></li>
 <li><a href="/reprogrammation/stage2">Stage 2</a></li>
 <li><a href="/reprogrammation/conversion-e85">Conversion E85</a></li>
 <li><a href="/reprogrammation/optimisation-consommation">Optimisation consommation</a></li>
 <li><a href="/reprogrammation/deblocage-calculateur">Déblocage calculateur <span class="nav-badge" style="color:#10a36d;border-color:rgba(11,122,82,.4)">NEW</span></a></li>
 <li class="dropdown-divider"></li>
 <li class="dropdown-group-label">Désactivations</li>
 <li><a href="/reprogrammation/desactivation-egr">EGR</a></li>
 <li><a href="/reprogrammation/desactivation-fap">FAP</a></li>
 <li><a href="/reprogrammation/desactivation-adblue">AdBlue</a></li>
 <li class="dropdown-divider"></li>
 <li class="dropdown-group-label">Entretien</li>
 <li><a href="/entretien/vidange-boite-automatique">Vidange Boîte Auto</a></li>
 <li><a href="/reprogrammation/boite-vitesse">Reprog Boîte (TCU) <span class="nav-badge" style="color:#FCD34D;border-color:rgba(245,158,11,.4)">NEW</span></a></li>
 </ul>
 </li>
 <li><a href="/blog" data-page="blog">Blog</a></li>
 <li><a href="/simulateur" data-page="simulateur">Simulateur</a></li>
 <li><a href="/tarifs" data-page="tarifs">Tarifs</a></li>
 <li><a href="/about" data-page="about">À propos</a></li>
 <li><a href="/faq" data-page="faq">FAQ</a></li>
 <li><a href="/contact" data-page="contact">Contact</a></li>
 <li><a href="/rdv" data-page="rdv">Prendre RDV</a></li>
 </ul>
 <a href="/contact" class="nav-cta">Devis gratuit</a>
 <button class="nav-burger" id="burger" aria-label="Ouvrir le menu" aria-expanded="false" aria-controls="navMobile">
 <span></span><span></span><span></span>
 </button>
</nav>
<div class="nav-mobile" id="navMobile">
 <div class="nm-body">
 <a href="/" class="nm-link" data-page="index">Accueil</a>
 <details class="nm-group">
 <summary>Diagnostic</summary>
 <div class="nm-panel">
 <a href="/diagnostic" data-page="diagnostic">Diagnostic multimarque</a>
 <a href="/diagnostic/vag" data-page="diagnostic-vag">Diagnostic VAG <span class="nm-badge">ODIS</span></a>
 <a href="/diagnostic/bmw" data-page="diagnostic-bmw">Diagnostic BMW <span class="nm-badge">ISTA</span></a>
 <a href="/activation/carplay" data-page="activation-carplay">Activation CarPlay</a>
 </div>
 </details>
 <details class="nm-group">
 <summary>Réparation</summary>
 <div class="nm-panel">
 <a href="/reparation" data-page="reparation">Tous les boîtiers</a>
 <a href="/reparation/cas3-bmw-mini" data-page="reparation-cas3">CAS3 BMW · MINI</a>
 <a href="/reparation/bcm2-audi" data-page="reparation-bcm2">BCM2 Audi</a>
 <a href="/reparation/elv-esl-mercedes">ELV / ESL Mercedes</a>
 <a href="/reparation/bsi-peugeot-citroen">BSI Peugeot · Citroën</a>
 <a href="/reparation/frm-bmw-mini">FRM BMW · MINI</a>
 <a href="/reparation/uch-renault">UCH Renault</a>
 <a href="/reparation/tcu-7g-tronic-mercedes">TCU 7G-Tronic</a>
 <a href="/reparation/mecatronique-dq200-dsg7">Mécatronique DQ200</a>
 <a href="/reparation/calculateur-moteur-bosch-edc17-med17">Calculateur EDC17 / MED17</a>
 <div class="nm-label">Mon dossier</div>
 <a href="/reparation/demande">Demander une prise en charge</a>
 <a href="/reparation/suivi">Suivre mon dossier</a>
 <a href="/reparation/pro">Compte professionnel</a>
 </div>
 </details>
 <details class="nm-group">
 <summary>Reprogrammation</summary>
 <div class="nm-panel">
 <a href="/reprogrammation" data-page="reprogrammation">Toutes les prestations</a>
 <div class="nm-label">Moteur</div>
 <a href="/reprogrammation/stage1" data-page="stage1">Stage 1</a>
 <a href="/reprogrammation/stage2" data-page="stage2">Stage 2</a>
 <a href="/reprogrammation/conversion-e85" data-page="conversion-e85">Conversion E85</a>
 <a href="/reprogrammation/optimisation-consommation" data-page="optimisation-consommation">Optimisation consommation</a>
 <a href="/reprogrammation/deblocage-calculateur" data-page="deblocage-calculateur">Déblocage calculateur <span class="nm-badge nm-new">NEW</span></a>
 <div class="nm-label">Désactivations</div>
 <a href="/reprogrammation/desactivation-egr" data-page="desactivation-egr">EGR</a>
 <a href="/reprogrammation/desactivation-fap" data-page="desactivation-fap">FAP</a>
 <a href="/reprogrammation/desactivation-adblue" data-page="desactivation-adblue">AdBlue</a>
 <div class="nm-label">Boîte de vitesses</div>
 <a href="/entretien/vidange-boite-automatique" data-page="vidange-boite-automatique">Vidange boîte automatique</a>
 <a href="/reprogrammation/boite-vitesse" data-page="reprogrammation-boite-vitesse">Reprogrammation boîte (TCU)</a>
 </div>
 </details>
 <div class="nm-grid">
 <a href="/tarifs" data-page="tarifs">Tarifs</a>
 <a href="/simulateur" data-page="simulateur">Simulateur</a>
 <a href="/blog" data-page="blog">Blog</a>
 <a href="/faq" data-page="faq">FAQ</a>
 <a href="/about" data-page="about">À propos</a>
 <a href="/contact" data-page="contact">Contact</a>
 </div>
 </div>
 <div class="nm-actions">
 <a href="/rdv" class="nm-btn nm-btn-primary" data-page="rdv">Prendre RDV</a>
 <a href="tel:+33667924630" class="nm-btn nm-btn-call">📞 Appeler</a>
 </div>
</div>
`;

const FOOTER_HTML = `
<footer>
 <div class="footer-top">
 <div class="footer-brand">
 <a href="/" class="footer-logo">ARE<span>PROG</span></a>
 <p>Votre moteur mérite mieux.<br>Venez à notre atelier, avec le bon matériel.</p>
 <a href="tel:+33667924630" class="footer-tel"> 06 67 92 46 30</a>
 </div>
 <div class="footer-col">
 <div class="footer-col-title">Diagnostic</div>
 <a href="/diagnostic">Diagnostic multimarque</a>
 <a href="/diagnostic/vag">Diagnostic VAG (ODIS)</a>
 <a href="/diagnostic/bmw">Diagnostic BMW (ISTA)</a>
 <a href="/activation/carplay">Activation CarPlay</a>
 <div class="footer-col-title" style="margin-top:1.4rem">Réparation</div>
 <a href="/reparation">Réparation de calculateurs</a>
 <a href="/reparation/cas3-bmw-mini">Réparation CAS3 BMW · MINI</a>
 <a href="/reparation/frm-bmw-mini">Réparation FRM BMW · MINI</a>
 <a href="/reparation/tcu-7g-tronic-mercedes">Réparation TCU 7G-Tronic</a>
 <a href="/reparation/pro">Compte professionnel</a>
 </div>
 <div class="footer-col">
 <div class="footer-col-title">Reprogrammation</div>
 <a href="/reprogrammation/stage1">Stage 1</a>
 <a href="/reprogrammation/stage2">Stage 2</a>
 <a href="/reprogrammation/conversion-e85">Conversion E85</a>
 <a href="/reprogrammation/optimisation-consommation">Optimisation consommation</a>
 <a href="/reprogrammation/deblocage-calculateur">Déblocage calculateur</a>
 <a href="/reprogrammation/desactivation-egr">Désactivation EGR</a>
 <a href="/reprogrammation/desactivation-fap">Désactivation FAP</a>
 <a href="/reprogrammation/desactivation-adblue">Désactivation AdBlue</a>
 <a href="/entretien/vidange-boite-automatique">Vidange Boîte Automatique</a>
 <a href="/reprogrammation/boite-vitesse">Reprogrammation Boîte (TCU)</a>
 </div>
 <div class="footer-col">
 <div class="footer-col-title">Atelier</div>
 <a href="/rdv">Biarritz · Pays Basque</a>
 <a href="/rdv">Sur rendez-vous, lun.–sam.</a>
 <a href="/blog">Blog &amp; conseils</a>
 </div>
 <div class="footer-col">
 <div class="footer-col-title">Navigation</div>
 <a href="/tarifs">Tarifs 2026</a>
 <a href="/simulateur">Simulateur de gains</a>
 <a href="/faq">FAQ</a>
 <a href="/about">À propos</a>
 <a href="/guide-reprogrammation-moteur">Guide reprogrammation</a>
 <a href="/contact">Devis gratuit</a>
 <a href="/rdv">Prendre RDV</a>
 </div>
 </div>
 <div class="footer-bottom">
 <span>© ${new Date().getFullYear()} AREPROG — Reprogrammation moteur en atelier</span>
 <div class="footer-bottom-links">
 <a href="/mentions-legales">Mentions légales</a>
   <a href="/politique-confidentialite">Confidentialité</a>
 <a href="/sitemap-visuel">Plan du site</a>
 </div>
 </div>
</footer>
`;

// nav.js v4 — Schema injecté statiquement dans chaque page HTML
// Le schema LocalBusiness global a été retiré ici pour éviter les doublons
// avec les schemas spécifiques définis dans chaque page.

document.addEventListener('DOMContentLoaded', () => {

 // ── Inject nav
 const navContainer = document.getElementById('nav-container');
 if (navContainer) navContainer.innerHTML = NAV_HTML;

 // ── Inject footer
 const footerContainer = document.getElementById('footer-container');
 if (footerContainer) footerContainer.innerHTML = FOOTER_HTML;

 // ── Cible du lien d'évitement : premier bloc de contenu de la page
 if (!document.getElementById('contenu')) {
 const main = document.querySelector('main, .page-wrap, header.hero, .contact-hero');
 if (main) {
 main.id = 'contenu';
 main.setAttribute('tabindex', '-1');
 }
 }

 // ── Active page highlight
 const page = document.body.dataset.page;
 document.querySelectorAll('[data-page]').forEach(el => {
 if (el.dataset.page === page) el.classList.add('active');
 });
 // Menu mobile : la section qui contient la page en cours s'ouvre d'office.
 document.querySelectorAll('#navMobile details').forEach(d => {
 if (d.querySelector('.active')) d.open = true;
 });

 // ── Burger menu
 const burger = document.getElementById('burger');
 const mobile = document.getElementById('navMobile');
 if (burger && mobile) {
 const setMenu = isOpen => {
   mobile.classList.toggle('open', isOpen);
   burger.setAttribute('aria-expanded', isOpen);
   burger.setAttribute('aria-label', isOpen ? 'Fermer le menu' : 'Ouvrir le menu');
   // La barre d'appel et la bulle WhatsApp flottent par-dessus le bas de
   // l'écran : sans ça, elles masquent les derniers liens du menu mobile.
   // La même classe voile la page et bloque son défilement.
   document.documentElement.classList.toggle('nav-mobile-open', isOpen);
 };
 burger.addEventListener('click', () => setMenu(!mobile.classList.contains('open')));
 mobile.querySelectorAll('a').forEach(a => {
 a.addEventListener('click', () => setMenu(false));
 });
 // Toucher le voile (hors menu et hors barre de navigation) ferme le menu.
 document.addEventListener('click', e => {
   if (mobile.classList.contains('open') && !mobile.contains(e.target) && !e.target.closest('nav')) setMenu(false);
 });
 document.addEventListener('keydown', e => {
   if (e.key === 'Escape' && mobile.classList.contains('open')) { setMenu(false); burger.focus(); }
 });
 }

 // ── Dropdown menus (Services + Zones)
 document.querySelectorAll('.nav-dropdown-toggle').forEach((toggle, i) => {
 const menu = toggle.closest('.nav-dropdown').querySelector('.nav-dropdown-menu');
 if (!menu) return;

 // Le lecteur d'écran doit annoncer qu'il s'agit d'un sous-menu, et son état.
 const menuId = menu.id || ('nav-dropdown-menu-' + i);
 menu.id = menuId;
 toggle.setAttribute('role', 'button');
 toggle.setAttribute('aria-haspopup', 'true');
 toggle.setAttribute('aria-controls', menuId);
 toggle.setAttribute('aria-expanded', 'false');

 const setOpen = (open) => {
 menu.classList.toggle('open', open);
 toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
 };

 toggle.addEventListener('click', (e) => {
 e.preventDefault();
 const willOpen = !menu.classList.contains('open');
 closeAllDropdowns();
 setOpen(willOpen);
 });

 // Échap referme et rend le focus au déclencheur.
 toggle.closest('.nav-dropdown').addEventListener('keydown', (e) => {
 if (e.key === 'Escape' && menu.classList.contains('open')) {
 setOpen(false);
 toggle.focus();
 }
 });
 });

 function closeAllDropdowns() {
 document.querySelectorAll('.nav-dropdown-menu.open').forEach(m => {
 m.classList.remove('open');
 const t = m.closest('.nav-dropdown')?.querySelector('.nav-dropdown-toggle');
 if (t) t.setAttribute('aria-expanded', 'false');
 });
 }
 // Fermer les dropdowns au clic en dehors (capture:true pour iOS Safari)
 document.addEventListener('click', (e) => {
 if (!e.target.closest('.nav-dropdown')) closeAllDropdowns();
 }, { capture: true });
 // Fermer également au touch (mobile sans délai 300ms)
 document.addEventListener('touchstart', (e) => {
 if (!e.target.closest('.nav-dropdown')) closeAllDropdowns();
 }, { passive: true });

 // WhatsApp widget : chargé directement via <script src="whatsapp-widget.js"> dans chaque page HTML

});

/* ══════════════════════════════════════
   BARRE D'APPEL MOBILE — masquage au défilement
   Pose ou retire `callbar-hidden` sur <html>. Ce contrat est lu par
   shared.css (transform de .mobile-call-bar) et par whatsapp-widget.js
   (position du bouton flottant). Isolé dans son propre listener : une
   erreur ici ne doit pas emporter la nav ni le pied de page.
══════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  if (!document.querySelector('.mobile-call-bar')) return; // absente de 12 pages

  const root = document.documentElement;
  const SEUIL = 8;        // absorbe le micro-défilement et le rebond iOS
  const ZONE_HAUTE = 80;  // toujours visible en haut de page
  const ZONE_BASSE = 60;  // et en bas, où le pied de page réserve déjà la place
  let dernierY = window.scrollY;
  let enAttente = false;

  window.addEventListener('scroll', () => {
    if (enAttente) return;
    enAttente = true;
    requestAnimationFrame(() => {
      const y = Math.max(0, window.scrollY); // iOS renvoie des valeurs négatives
      const enBas = (y + window.innerHeight) >= (document.body.scrollHeight - ZONE_BASSE);
      if (Math.abs(y - dernierY) > SEUIL) {
        root.classList.toggle('callbar-hidden', y > ZONE_HAUTE && y > dernierY && !enBas);
        dernierY = y;
      }
      enAttente = false;
    });
  }, { passive: true });
});
