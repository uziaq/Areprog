/* ══════════════════════════════════════════════════════════════════════
   AREPROG — Catalogue de la section Réparation de calculateurs
   ----------------------------------------------------------------------
   Source unique, lue par :
     • le navigateur (window.REPARATION) : recherche du hub /reparation,
       formulaire /reparation/demande ;
     • la fonction Netlify `reparation` (require) : prix et instructions
       recalculés côté serveur, jamais repris du navigateur ;
     • le générateur tools/build-reparation.js : une page statique par
       boîtier (SEO), le hub, le bloc du sitemap et des _redirects.

   Ajouter un boîtier : une entrée dans BOITIERS, puis
       node tools/build-reparation.js
   et bumper ?v= sur reparation-data.js si le fichier a changé (cf. CLAUDE.md).

   Prix : prixTTC = tarif particulier TTC. HT = TTC / 1,2 ; les pros paient
   HT − REMISE_PRO %. prixTTC: null → « sur devis ». aPartirDe: true →
   affiché « à partir de ». prixNote : précision affichée sous le prix.
   page: 'custom' → page écrite à la main (non générée), seulement listée.
   ══════════════════════════════════════════════════════════════════════ */
(function (root) {
  var CONFIG = {
    FORFAIT_HT: 220,          // « FORFAIT RÉPARATION BOITIER ÉLECTRONIQUE » du catalogue (BCM2, boîtiers sans prix public)
    TVA: 0.20,
    REMISE_PRO: 10,           // % sur le HT pour les comptes professionnels
    RETOUR_INCLUS: true,      // retour en envoi suivi compris dans le forfait
    GARANTIE_MOIS: 12,        // garantie sur la réparation effectuée
    DELAI: 'Diagnostic sous 24 h ouvrées après réception, réparation le plus souvent en 2 à 5 jours ouvrés',
  };

  var BOITIERS = [
    // ── Accès & démarrage ────────────────────────────────────────────
    {
      slug: 'cas3-bmw-mini',
      page: 'custom',
      nom: 'Boîtier CAS3 BMW / MINI',
      court: 'CAS3 BMW · MINI',
      marques: ['BMW', 'MINI'],
      categorie: 'acces',
      refs: ['CAS2', 'CAS3', 'CAS3+', 'CAS3++', 'Car Access System'],
      vehicules: ['BMW Série 1 E81 E82 E87 E88', 'BMW Série 3 E90 E91 E92 E93', 'BMW Série 5 E60 E61', 'BMW Série 6 E63 E64', 'BMW X1 E84', 'BMW X5 E70', 'BMW X6 E71', 'BMW Z4 E89', 'MINI R55 à R61'],
      symptomes: ['Clé non reconnue', 'Démarrage impossible', 'Verrouillage centralisé HS'],
      resume: 'Clé non reconnue, démarrage impossible, télécommande muette : réparation du module CAS3 d\'origine, clés et données conservées.',
      envoi: 'Envoyez le boîtier CAS avec au moins une clé du véhicule et, si votre modèle en est équipé, l\'antivol de colonne (ELV) pour que le système soit testé complet.',
      prixTTC: 200,
    },
    {
      slug: 'bcm2-audi',
      page: 'custom',
      nom: 'Module BCM2 Audi (J393)',
      court: 'BCM2 Audi J393',
      marques: ['Audi'],
      categorie: 'acces',
      refs: ['J393', '8K0907064', '8T0907064', 'BCM2'],
      vehicules: ['Audi A4 B8', 'Audi A5 8T', 'Audi Q5 8R'],
      symptomes: ['Clé non reconnue', 'Pas de contact', 'Défaut confort'],
      resume: 'Module confort et autorisation de démarrage des A4 B8, A5 et Q5 : réparation de carte, adaptation conservée.',
      envoi: 'Envoyez le module J393 seul, dans un sachet antistatique, avec une clé du véhicule.',
      prixTTC: 264,
    },
    {
      slug: 'elv-esl-mercedes',
      nom: 'Antivol de direction ELV / ESL Mercedes',
      court: 'ELV / ESL Mercedes',
      marques: ['Mercedes'],
      categorie: 'acces',
      refs: ['ELV', 'ESL', 'EZS', 'antivol électrique de colonne', 'verrou de colonne'],
      vehicules: ['Mercedes Classe C W204 / S204 / C204', 'Mercedes Classe E W212 / S212', 'Mercedes Classe E coupé et cabriolet C207 / A207', 'Mercedes Classe A W176', 'Mercedes Classe B W246', 'Mercedes CLA C117', 'Mercedes GLA X156'],
      symptomes: [
        'La clé est reconnue mais refuse de tourner dans le contacteur (EZS)',
        'Pas de contact, tableau de bord éteint, aucun bip',
        'Le volant reste bloqué',
        'Panne intermittente : il faut insister plusieurs fois avant que le contact passe',
        'Défaut ELV ou ESL lu au diagnostic',
      ],
      codes: ['Défauts ELV / ESL dans l\'EZS', 'Défaut de communication avec l\'antivol de direction'],
      role: 'L\'antivol électrique de direction (ELV, ou ESL selon la documentation Mercedes) verrouille la colonne quand le véhicule est à l\'arrêt. Au moment du contact, il dialogue avec le contacteur électronique (EZS) : tant que l\'ELV n\'a pas confirmé son déverrouillage, l\'EZS refuse de tourner et le moteur ne peut pas démarrer. Son petit moteur électrique et sa carte s\'usent avec les années : c\'est une panne très répandue sur les Classe C W204 et Classe E W212.',
      travaux: ['Contrôle du moteur, des contacts et de la carte de l\'ELV', 'Remplacement des éléments usés', 'Vérification du dialogue avec l\'EZS et de l\'appairage', 'Essais de verrouillage et de déverrouillage répétés'],
      resume: 'Clé qui ne tourne plus, volant bloqué, pas de contact : réparation de l\'antivol de colonne ELV / ESL des Classe C, E, A, B et CLA.',
      envoi: 'Envoyez l\'ELV/ESL démonté, le contacteur EZS et au moins une clé : les trois éléments sont appairés et se testent ensemble.',
      prixTTC: 400,
      faq: [
        { q: 'Comment savoir si c\'est l\'ELV et pas l\'EZS ?', a: 'Si la clé est reconnue (le contacteur l\'accepte) mais refuse de tourner, l\'ELV est le premier suspect. Une lecture des défauts de l\'EZS le confirme. En cas de doute, envoyez les deux : nous testons l\'ensemble.' },
        { q: 'Faut-il reprogrammer quelque chose après la réparation ?', a: 'Non. Nous réparons votre ELV d\'origine : il reste appairé à votre EZS et à vos clés, il suffit de le remonter.' },
      ],
    },
    {
      slug: 'bsi-peugeot-citroen',
      nom: 'Boîtier BSI Peugeot / Citroën / DS',
      court: 'BSI PSA',
      marques: ['Peugeot', 'Citroën', 'DS'],
      categorie: 'acces',
      refs: ['BSI', 'BSI 2004', 'BSI 2010', 'Boîtier de servitude intelligent', 'Valeo', 'Johnson Controls'],
      vehicules: ['Peugeot 207, 208, 307, 308, 3008, 407, 508, 5008, Partner', 'Citroën C3, C4, C4 Picasso, C5, Berlingo', 'DS3, DS4, DS5'],
      symptomes: [
        'Démarrage impossible, antidémarrage actif',
        'Essuie-glaces, clignotants ou éclairage qui fonctionnent seuls ou plus du tout',
        'Batterie vidée pendant la nuit',
        'Message « défaut BSI » ou perte de communication sur le réseau multiplexé',
        'Pannes apparues après une infiltration d\'eau ou un démarrage aux câbles',
      ],
      codes: ['U1000', 'Défauts de communication réseau CAN / VAN', 'Défaut antidémarrage'],
      role: 'Le BSI (boîtier de servitude intelligent) est le cœur du réseau électrique des Peugeot, Citroën et DS : il pilote l\'éclairage, les essuie-glaces, la fermeture centralisée, la gestion de la batterie et une partie de l\'antidémarrage. Il fait aussi passerelle entre les différents calculateurs. Placé sous la planche de bord ou dans le compartiment moteur, il souffre des infiltrations d\'eau et des surtensions.',
      travaux: ['Contrôle de la carte : relais, pistes, soudures, composants de puissance', 'Traitement de l\'oxydation', 'Remplacement des composants défaillants', 'Contrôle de la mémoire et des données d\'antidémarrage'],
      resume: 'Fonctions qui s\'affolent, antidémarrage, batterie vidée : réparation du BSI d\'origine des Peugeot, Citroën et DS, sans recodage.',
      envoi: 'Envoyez le BSI seul, avec une clé du véhicule si le défaut concerne le démarrage. Notez la référence complète figurant sur l\'étiquette.',
      prixTTC: 280,
      faq: [
        { q: 'Faut-il recoder le BSI après réparation ?', a: 'Non : c\'est votre BSI d\'origine qui revient, avec ses données. Il se remonte sans programmation, contrairement à un BSI d\'occasion.' },
      ],
    },
    // ── Confort & habitacle ──────────────────────────────────────────
    {
      slug: 'frm-bmw-mini',
      nom: 'Module FRM BMW / MINI (Footwell Module)',
      court: 'FRM BMW · MINI',
      marques: ['BMW', 'MINI'],
      categorie: 'confort',
      refs: ['FRM', 'FRM2', 'FRM3', 'FRM3R', 'Footwell Module', 'module de plancher'],
      vehicules: ['BMW Série 1 E81 E82 E87 E88', 'BMW Série 3 E90 E91 E92 E93', 'BMW X1 E84', 'BMW X5 E70', 'BMW X6 E71', 'BMW Z4 E89', 'MINI R55 R56 R57 R58 R59 R60 R61'],
      symptomes: [
        'Feux, clignotants ou éclairage intérieur qui ne s\'allument plus',
        'Lève-vitres et rétroviseurs électriques inopérants',
        'Panne survenue juste après un changement ou une recharge de batterie',
        'Module FRM qui ne communique plus au diagnostic',
        'Message de défaut d\'éclairage au tableau de bord',
      ],
      codes: ['FRM ne répond pas', 'Défauts d\'éclairage multiples'],
      role: 'Le FRM (Footwell Module, ou module de plancher) commande l\'éclairage extérieur et intérieur, les lève-vitres et les rétroviseurs. Sa mémoire contient le codage propre à votre voiture. Une baisse de tension pendant un démarrage, une recharge de batterie ou un codage interrompu peut corrompre cette mémoire : le module s\'éteint alors d\'un coup, et la voiture se retrouve sans feux ni vitres.',
      travaux: ['Lecture de la mémoire du module', 'Restauration des données corrompues', 'Contrôle et réparation de la carte si nécessaire', 'Test sur banc des sorties d\'éclairage'],
      resume: 'Plus de feux, de vitres ni de rétros après un souci de batterie : restauration du module FRM2 / FRM3 d\'origine des BMW et MINI.',
      envoi: 'Envoyez le module FRM seul. Il se trouve dans le passage de roue côté conducteur, derrière la garniture du pied avant.',
      prixTTC: 150,
      prixNote: 'Tarif FRM3 / FRM3R. FRM2 : 200,00 € TTC (clonage vers un module de remplacement).',
      faq: [
        { q: 'Mon FRM est mort après un changement de batterie, est-ce récupérable ?', a: 'Dans la très grande majorité des cas, oui : c\'est la mémoire qui est corrompue, pas la carte. Nous la restaurons et le module redevient fonctionnel avec votre codage.' },
        { q: 'Faut-il recoder le module à son retour ?', a: 'Non, il revient avec les données de votre véhicule et se remonte tel quel. Un contrôle des défauts au diagnostic après remontage reste conseillé.' },
      ],
    },
    {
      slug: 'uch-renault',
      nom: 'Boîtier UCH Renault (unité centrale habitacle)',
      court: 'UCH Renault',
      marques: ['Renault', 'Dacia'],
      categorie: 'confort',
      refs: ['UCH', 'unité centrale habitacle', 'lecteur de carte', 'carte mains libres'],
      vehicules: ['Renault Mégane 3', 'Renault Scénic 3 / Grand Scénic 3', 'Renault Fluence', 'Renault Laguna 3', 'Renault Clio 3 et 4', 'Renault Captur', 'Renault Kangoo 2'],
      symptomes: [
        'Message « carte non détectée » ou « badge non détecté »',
        'Le bouton Start ne réagit plus',
        'Ouverture et fermeture centralisées capricieuses',
        'Accessoires et éclairage intérieur qui restent allumés et vident la batterie',
        'Antidémarrage actif, voyant clé au tableau de bord',
      ],
      codes: ['Défauts antidémarrage UCH', 'Défaut de communication UCH'],
      role: 'L\'UCH (unité centrale habitacle) gère sur les Renault l\'accès mains libres, le lecteur de carte, l\'antidémarrage, la fermeture centralisée et une grande partie des équipements de confort. Elle mémorise les cartes du véhicule et le code d\'antidémarrage partagé avec le calculateur moteur.',
      travaux: ['Contrôle de la carte et des relais', 'Réparation des soudures et composants défaillants', 'Contrôle des données d\'antidémarrage et des cartes enregistrées', 'Tests de fonctionnement sur banc'],
      resume: '« Carte non détectée », Start sans réaction, batterie vidée : réparation de l\'UCH d\'origine des Mégane 3, Scénic 3, Laguna 3 et Clio.',
      envoi: 'Envoyez l\'UCH avec une carte du véhicule et, si possible, le lecteur de carte.',
      prixTTC: 250,
    },
    // ── Boîte de vitesses ────────────────────────────────────────────
    {
      slug: 'tcu-7g-tronic-mercedes',
      nom: 'Calculateur de boîte 7G-Tronic Mercedes (722.9, VGS)',
      court: 'TCU 7G-Tronic 722.9',
      marques: ['Mercedes'],
      categorie: 'boite',
      refs: ['A0335457332', 'A0034460310', 'A0335456732', '722.9', 'VGS', 'VGS2', 'VGS3', 'Y3/8n4', 'platine électrohydraulique'],
      vehicules: ['Mercedes Classe C W203 / W204', 'Mercedes Classe E W211 / W212', 'Mercedes CLK, CLS', 'Mercedes ML W164, GL, R', 'Mercedes GLK, Sprinter, Vito / Viano', 'Mercedes Classe S'],
      symptomes: [
        'Boîte bloquée en mode dégradé (souvent en 2e ou 3e)',
        'Passages de rapports brutaux ou avec à-coups',
        'Rapport qui ne se passe pas, ou passe trop tard',
        'Aucune marche avant ou arrière',
        'Pas d\'affichage du rapport engagé au tableau de bord',
        'Perte de communication avec le calculateur de boîte',
      ],
      codes: ['0717', '0718', '0721', '0722', '2201', 'P0717', 'P2759', 'P2810', 'U0101'],
      role: 'Sur la boîte automatique 7G-Tronic (722.9), le calculateur de boîte (TCU, appelé VGS chez Mercedes) est intégré à la platine électrohydraulique, à l\'intérieur du carter. Il lit les capteurs de vitesse de la boîte et pilote les électrovannes. Les capteurs de vitesse (Y3/8n1, n2, n3) et la carte du calculateur sont une cause de panne classique : la boîte passe alors en mode dégradé.',
      travaux: ['Lecture et sauvegarde des données du calculateur', 'Diagnostic des capteurs de vitesse intégrés', 'Réparation de la carte ou remplacement des capteurs défaillants', 'Restauration des données et contrôle de fonctionnement'],
      resume: 'Mode dégradé, à-coups, perte de communication : réparation du calculateur VGS de la boîte 7G-Tronic 722.9 Mercedes.',
      envoi: 'Envoyez la platine électrohydraulique (ou le calculateur VGS seul s\'il a été déposé), propre et égouttée de son huile, dans un sachet fermé puis un carton calé.',
      prixTTC: 480,
      faq: [
        { q: 'Faut-il démonter la boîte pour accéder au calculateur ?', a: 'Non : il suffit de vidanger la boîte et de déposer le carter d\'huile pour accéder à la platine. C\'est une opération que votre garage réalise sans dépose de la boîte.' },
        { q: 'Le calculateur doit-il être reprogrammé après réparation ?', a: 'Nous restaurons ses données d\'origine : il se remonte sur votre boîte sans codage. Une remise à zéro des adaptations au diagnostic est conseillée après remontage.' },
      ],
    },
    {
      slug: 'mecatronique-dq200-dsg7',
      nom: 'Mécatronique DSG7 DQ200 (0AM) VW / Audi / Seat / Skoda',
      court: 'Mécatronique DQ200 DSG7',
      marques: ['Volkswagen', 'Audi', 'Seat', 'Skoda'],
      categorie: 'boite',
      refs: ['DQ200', '0AM', '0AM927769', '0AM325065', 'DSG7', 'mécatronique', 'boîte S tronic 7'],
      vehicules: ['Volkswagen Golf 6 / Golf 7, Polo, Jetta, Passat, Touran, Scirocco', 'Audi A1, A3 8P / 8V, TT', 'Seat Ibiza, Leon', 'Skoda Fabia, Octavia, Superb'],
      symptomes: [
        'PRNDS qui clignote au tableau de bord',
        'Plus de marche avant ou de marche arrière',
        'Rapports impairs ou pairs indisponibles',
        'Voyant boîte ou EPC allumé, mode dégradé',
        'Perte de communication avec la mécatronique',
      ],
      codes: ['P17BF', 'P189C', 'P0841', 'P1895', 'P0562', 'P1604'],
      role: 'La boîte DSG à 7 rapports et double embrayage à sec DQ200 (code 0AM) est pilotée par une mécatronique : un ensemble qui réunit le calculateur de boîte, les capteurs, les électrovannes et l\'accumulateur de pression hydraulique. C\'est la pièce la plus fragile de cette boîte, montée sur la plupart des VW, Audi, Seat et Skoda à moteur de moins de 2 litres entre 2008 et 2019.',
      travaux: ['Diagnostic électronique et hydraulique de la mécatronique', 'Réparation du calculateur intégré', 'Contrôle de l\'accumulateur et des circuits de pression', 'Remise en état et tests'],
      resume: 'PRNDS qui clignote, plus de rapports, P17BF ou P189C : diagnostic et réparation de la mécatronique DSG7 DQ200 (0AM).',
      envoi: 'Envoyez la mécatronique complète, propre et égouttée, orifices obturés, dans un carton rigide bien calé. Joignez le relevé des codes défaut si vous l\'avez.',
      prixTTC: 690,
      faq: [
        { q: 'Que comprend le forfait mécatronique DQ200 ?', a: 'Le diagnostic, la réparation de la partie électronique de la mécatronique et ses essais. Si l\'inspection révèle un dommage hydraulique lourd (carter fissuré, pompe ou accumulateur hors d\'usage), vous recevez un devis complémentaire avant toute intervention.' },
        { q: 'L\'embrayage peut-il être en cause plutôt que la mécatronique ?', a: 'Oui : broutements ou patinage à l\'accélération pointent plutôt vers le double embrayage. Les codes défaut et vos symptômes nous aident à orienter le diagnostic avant envoi.' },
      ],
    },
    // ── Moteur ───────────────────────────────────────────────────────
    {
      slug: 'calculateur-moteur-bosch-edc17-med17',
      nom: 'Calculateur moteur Bosch EDC17 / MED17',
      court: 'Calculateur moteur EDC17 / MED17',
      marques: ['Volkswagen', 'Audi', 'Seat', 'Skoda', 'BMW', 'Mercedes', 'Peugeot', 'Citroën', 'Renault', 'Fiat', 'Ford'],
      categorie: 'moteur',
      refs: ['EDC17', 'EDC17C46', 'EDC17CP14', 'EDC17CP44', 'MED17', 'MED17.5', 'ME17', '0281', '0261', 'ECU', 'calculateur d\'injection'],
      vehicules: ['La plupart des diesels Bosch EDC17 depuis 2008', 'La plupart des essences Bosch MED17 / ME17 depuis 2008'],
      symptomes: [
        'Moteur qui ne démarre plus, aucune communication avec le calculateur',
        'Défaut d\'un circuit d\'injecteur ou d\'une sortie de puissance',
        'Voyant moteur et mode dégradé permanents',
        'Calculateur endommagé par une surtension ou une infiltration d\'eau',
        'Antidémarrage actif après remplacement d\'un calculateur',
      ],
      codes: ['U0100', 'P0201 à P0204', 'P0606', 'P060A', 'P0607'],
      role: 'Le calculateur moteur gère l\'injection, l\'allumage, la suralimentation et la dépollution. Les familles Bosch EDC17 (diesel) et MED17 / ME17 (essence) équipent une très grande partie du parc européen. Une surtension, une infiltration d\'eau ou un injecteur en court-circuit peut endommager un étage de puissance de la carte.',
      travaux: ['Lecture et sauvegarde complète (Flash et EEPROM)', 'Diagnostic de la carte sur banc', 'Réparation des étages de puissance et de l\'alimentation', 'Si irréparable : clonage des données vers un calculateur de remplacement, immobiliseur compris'],
      resume: 'Plus de communication, défaut injecteur, calculateur noyé : réparation des calculateurs moteur Bosch EDC17 et MED17, ou clonage.',
      envoi: 'Envoyez le calculateur seul, boîtier fermé, connecteurs propres, dans un sachet antistatique. Pour un clonage, joignez aussi le calculateur de remplacement.',
      prixTTC: 349,
      aPartirDe: true,
      prixNote: 'Prix de départ : le montant exact dépend de la panne et de la référence, confirmé avant toute intervention.',
      faq: [
        { q: 'Mon calculateur est irréparable, que faites-vous ?', a: 'Nous clonons ses données (programme, immobiliseur, numéro de châssis) vers un calculateur de remplacement de même référence. Il se monte ensuite sans programmation chez le concessionnaire.' },
        { q: 'Où trouver la référence de mon calculateur ?', a: 'Sur l\'étiquette du boîtier : une référence Bosch à 10 chiffres commençant par 0281 (diesel) ou 0261 (essence), et la référence constructeur.' },
      ],
    },
  ];

  var CATEGORIES = {
    acces:   { nom: 'Accès & démarrage',  desc: 'Antidémarrage, clés, contact, antivol de direction' },
    confort: { nom: 'Confort & habitacle', desc: 'Éclairage, vitres, fermeture centralisée, mains libres' },
    boite:   { nom: 'Boîte de vitesses',   desc: 'Calculateurs de boîte automatique et mécatroniques' },
    moteur:  { nom: 'Calculateurs moteur', desc: 'Injection diesel et essence' },
  };

  // Tarif affiché pour un boîtier selon le profil. null = sur devis.
  function arrondi(n) { return Math.round(n * 100) / 100; }
  function tarif(b, profil) {
    if (!b || b.prixTTC == null) return null;
    var ht = b.prixTTC / (1 + CONFIG.TVA);
    var des = !!b.aPartirDe;
    if (profil === 'pro') {
      ht = arrondi(ht * (100 - CONFIG.REMISE_PRO) / 100);
      return { ht: ht, ttc: arrondi(ht * (1 + CONFIG.TVA)), affiche: 'ht', aPartirDe: des };
    }
    return { ht: arrondi(ht), ttc: b.prixTTC, affiche: 'ttc', aPartirDe: des };
  }

  function trouver(slug) {
    for (var i = 0; i < BOITIERS.length; i++) if (BOITIERS[i].slug === slug) return BOITIERS[i];
    return null;
  }

  var DATA = { CONFIG: CONFIG, BOITIERS: BOITIERS, CATEGORIES: CATEGORIES, tarif: tarif, trouver: trouver };
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.REPARATION = DATA;
})(this);
