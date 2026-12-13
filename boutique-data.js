/* ══════════════════════════════════════════════════════════════════════
   AREPROG — Catalogue de la boutique de calculateurs moteur d'occasion
   ----------------------------------------------------------------------
   Source unique, lue par :
     • le navigateur (window.BOUTIQUE) : recherche du hub /boutique,
       page de commande /boutique/commande ;
     • la fonction Netlify `reparation` (require) : prix recalculés côté
       serveur à la commande, jamais repris du navigateur ;
     • le générateur tools/build-boutique.js : le hub, une fiche statique
       par calculateur (SEO), les blocs du sitemap et des _redirects.

   Ajouter une référence : une entrée dans PRODUITS, son visuel dans
   boutique/img/<slug>.jpg + .webp (1200 × 1200), puis
       node tools/build-boutique.js
   et bumper ?v= sur boutique-data.js (cf. CLAUDE.md).

   Deux options par référence :
     • vierge  : calculateur vierge, immo off, à programmer (prixVierge TTC,
                 payé entièrement à la commande) ;
     • clonage : calculateur dans l'état (prixEtat TTC, payé à la commande)
                 + clonage de votre calculateur d'origine (CLONAGE_TTC, payé
                 juste avant le renvoi, facture émise quand le clone est prêt).
   Les numéros imprimés sur les étiquettes des visuels sont fictifs : ne pas
   les reprendre comme références.
   La disponibilité (stock) vit dans Firestore `config/boutique` et se règle
   depuis la gestion : rien à redéployer.
   ══════════════════════════════════════════════════════════════════════ */
(function (root) {
  var CONFIG = {
    TVA: 0.20,
    CLONAGE_TTC: 50,          // clonage, en plus du calculateur dans l'état, payé avant le renvoi
    LIVRAISON_TTC: 12,        // envoi suivi en France métropolitaine (à confirmer)
    GARANTIE_MOIS: 3,         // garantie sur le calculateur vendu (à confirmer)
    DELAI_VIERGE: 'Expédition sous 48 h ouvrées après paiement',
    DELAI_CLONAGE: 'Clonage sous 24 à 48 h ouvrées après réception de votre calculateur d\'origine',
  };

  var OPTIONS = {
    vierge: { nom: 'Vierge, immo off', court: 'Vierge immo off',
      desc: 'Calculateur vierge, antidémarrage désactivé, prêt à être programmé avec le logiciel de votre véhicule.' },
    clonage: { nom: 'Dans l\'état + clonage', court: 'Avec clonage',
      desc: 'Calculateur d\'occasion dans l\'état, sur lequel nous recopions les données de votre calculateur d\'origine : il se monte sans codage ni passage chez le concessionnaire.' },
  };

  var PRODUITS = [
    { slug: "bosch-edc17c60", marque: "Bosch", famille: "EDC17C60", priorite: "A",
      moteurs: "PSA 1.6 BlueHDi 2014-2018",
      modeles: ["208", "308", "2008", "3008", "C4", "Berlingo", "Partner"],
      image: "/boutique/img/bosch-edc17c60",
      prixVierge: 390, prixEtat: 290 },
    { slug: "bosch-md1cs003", marque: "Bosch", famille: "MD1CS003", priorite: "A",
      moteurs: "PSA 1.5 BlueHDi 2017+",
      modeles: ["208 II", "308", "3008", "Expert", "Jumpy", "Berlingo K9", "Proace"],
      image: "/boutique/img/bosch-md1cs003",
      prixVierge: 650, prixEtat: 490 },
    { slug: "bosch-edc17c64", marque: "Bosch", famille: "EDC17C64", priorite: "A",
      moteurs: "VAG 1.6 / 2.0 TDI EA288 2012-2018",
      modeles: ["Golf 7", "Leon 3", "A3 8V", "Octavia 3", "Passat B8", "Tiguan 2"],
      image: "/boutique/img/bosch-edc17c64",
      prixVierge: 490, prixEtat: 350 },
    { slug: "continental-sid310", marque: "Continental", famille: "SID310", priorite: "A",
      moteurs: "Renault / Dacia / Nissan 1.5 dCi Euro 5",
      modeles: ["Clio 4", "Megane 3", "Captur", "Duster", "Kangoo", "Qashqai"],
      image: "/boutique/img/continental-sid310",
      prixVierge: 350, prixEtat: 250 },
    { slug: "bosch-edc17c74", marque: "Bosch", famille: "EDC17C74", priorite: "A",
      moteurs: "VAG 2.0 TDI utilitaires",
      modeles: ["Transporter T6", "Crafter", "Amarok"],
      image: "/boutique/img/bosch-edc17c74",
      prixVierge: 590, prixEtat: 450 },
    { slug: "bosch-edc17c46", marque: "Bosch", famille: "EDC17C46", priorite: "A",
      moteurs: "VAG 1.6 / 2.0 TDI EA189 2009-2013",
      modeles: ["Golf 6", "Passat B7", "Caddy", "Tiguan 1", "A3 8P"],
      image: "/boutique/img/bosch-edc17c46",
      prixVierge: 350, prixEtat: 250 },
    { slug: "bosch-edc17c84", marque: "Bosch", famille: "EDC17C84", priorite: "B",
      moteurs: "Renault 1.5 dCi Euro 6 2015-2019",
      modeles: ["Clio 4 ph2", "Captur", "Kangoo", "Megane 4"],
      image: "/boutique/img/bosch-edc17c84",
      prixVierge: 420, prixEtat: 300 },
    { slug: "bosch-edc17c10", marque: "Bosch", famille: "EDC17C10", priorite: "B",
      moteurs: "PSA / Ford 1.6 HDi Euro 5 2010-2014",
      modeles: ["207", "308", "3008", "Partner", "Berlingo", "C4"],
      image: "/boutique/img/bosch-edc17c10",
      prixVierge: 330, prixEtat: 230 },
    { slug: "continental-sid807", marque: "Continental", famille: "SID807 / SID807 EVO", priorite: "B",
      moteurs: "PSA / Ford 1.6 HDi - TDCi Euro 5 2010-2015",
      modeles: ["207", "308", "3008", "C4", "Partner", "Focus"],
      image: "/boutique/img/continental-sid807",
      prixVierge: 320, prixEtat: 220 },
    { slug: "bosch-edc16c34", marque: "Bosch", famille: "EDC16C34", priorite: "B",
      moteurs: "PSA 1.6 HDi 2004-2010",
      modeles: ["206", "207", "307", "Partner", "Berlingo", "C3"],
      image: "/boutique/img/bosch-edc16c34",
      prixVierge: 260, prixEtat: 180 },
    { slug: "delphi-dcm6-2", marque: "Delphi", famille: "DCM6.2", priorite: "B",
      moteurs: "PSA 2.0 BlueHDi",
      modeles: ["Expert", "Jumpy", "308 GT", "508", "5008"],
      image: "/boutique/img/delphi-dcm6-2",
      prixVierge: 590, prixEtat: 450 },
    { slug: "bosch-edc17c42", marque: "Bosch", famille: "EDC17C42", priorite: "B",
      moteurs: "Renault Trafic / Opel Vivaro / Nissan Primastar 2.0 dCi",
      modeles: [],
      image: "/boutique/img/bosch-edc17c42",
      prixVierge: 450, prixEtat: 350 },
    { slug: "bosch-edc17c49", marque: "Bosch", famille: "EDC17C49", priorite: "B",
      moteurs: "Fiat Ducato 2.3 Multijet, Iveco Daily (camping-cars)",
      modeles: [],
      image: "/boutique/img/bosch-edc17c49",
      prixVierge: 490, prixEtat: 390 },
    { slug: "bosch-mevd17-4-4", marque: "Bosch", famille: "MEVD17.4.4", priorite: "B",
      moteurs: "PSA 1.2 PureTech 2013-2018",
      modeles: ["208", "2008", "C3", "308"],
      image: "/boutique/img/bosch-mevd17-4-4",
      prixVierge: 390, prixEtat: 290 },
    { slug: "continental-sid208", marque: "Continental", famille: "SID208", priorite: "C",
      moteurs: "Ford Transit 2.2 TDCi, Jumper / Boxer 2.2 HDi",
      modeles: [],
      image: "/boutique/img/continental-sid208",
      prixVierge: 490, prixEtat: 390 },
    { slug: "bosch-edc17c69", marque: "Bosch", famille: "EDC17C69", priorite: "C",
      moteurs: "Fiat Ducato 2.3 Euro 5+, Iveco Daily",
      modeles: [],
      image: "/boutique/img/bosch-edc17c69",
      prixVierge: 490, prixEtat: 390 },
    { slug: "bosch-edc17cp57", marque: "Bosch / Delphi", famille: "EDC17CP57 / CRD3", priorite: "C",
      moteurs: "Mercedes OM651 2.1 / 2.2 CDI",
      modeles: ["Vito", "Sprinter", "Classe C", "E"],
      image: "/boutique/img/bosch-edc17cp57",
      prixVierge: 690, prixEtat: 490 },
    { slug: "bosch-med17-5", marque: "Bosch", famille: "MED17.5.x", priorite: "C",
      moteurs: "VAG 1.2 / 1.4 TSI",
      modeles: ["Polo", "Golf", "Ibiza", "Fabia (atout E85)"],
      image: "/boutique/img/bosch-med17-5",
      prixVierge: 390, prixEtat: 290 },
    { slug: "bosch-edc17cp44", marque: "Bosch", famille: "EDC17CP44", priorite: "C",
      moteurs: "Audi A6, A7, Q7, Touareg 3.0 TDI V6",
      modeles: [],
      image: "/boutique/img/bosch-edc17cp44",
      prixVierge: 690, prixEtat: 590 }, // prix « dans l'état » à confirmer (le CSV n'a qu'un prix)
  ];

  function arrondi(n) { return Math.round(n * 100) / 100; }
  function trouver(slug) {
    for (var i = 0; i < PRODUITS.length; i++) if (PRODUITS[i].slug === slug) return PRODUITS[i];
    return null;
  }
  function nom(p) { return 'Calculateur ' + p.marque + ' ' + p.famille; }
  // Montants d'une commande : `maintenant` est payé à la commande, `plusTard`
  // (clonage) juste avant le renvoi. livraison : 'envoi' | 'retrait'.
  function prix(p, option, livraison) {
    var calc = option === 'clonage' ? p.prixEtat : p.prixVierge;
    var port = livraison === 'retrait' ? 0 : CONFIG.LIVRAISON_TTC;
    var plusTard = option === 'clonage' ? CONFIG.CLONAGE_TTC : 0;
    return { calculateur: calc, livraison: port, maintenant: arrondi(calc + port), plusTard: plusTard, total: arrondi(calc + port + plusTard) };
  }
  // Familles de véhicules (filtres du hub), déduites des moteurs / modèles.
  var GROUPES = [
    { k: 'psa', nom: 'Peugeot · Citroën', re: /PSA|Jumper|Boxer/ },
    { k: 'vag', nom: 'VW · Audi · Seat · Skoda', re: /VAG|Audi|Touareg/ },
    { k: 'renault', nom: 'Renault · Dacia · Nissan', re: /Renault|Trafic/ },
    { k: 'fiat', nom: 'Fiat · Iveco', re: /Fiat|Iveco/ },
    { k: 'ford', nom: 'Ford', re: /Ford/ },
    { k: 'mercedes', nom: 'Mercedes', re: /Mercedes/ },
  ];
  function groupes(p) {
    var t = p.moteurs + ' ' + p.modeles.join(' ');
    return GROUPES.filter(function (g) { return g.re.test(t); }).map(function (g) { return g.k; });
  }
  function ht(ttc) { return arrondi(ttc / (1 + CONFIG.TVA)); }

  var API = { CONFIG: CONFIG, OPTIONS: OPTIONS, PRODUITS: PRODUITS, GROUPES: GROUPES, groupes: groupes, trouver: trouver, nom: nom, prix: prix, ht: ht };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.BOUTIQUE = API;
})(typeof window !== 'undefined' ? window : this);
