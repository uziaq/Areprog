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

   Ajouter une référence : une entrée dans PRODUITS (modèles toujours avec la
   marque devant, « Peugeot 208 », pour le SEO ; `cible` = véhicules mis dans
   le titre de la page ; `note` = paragraphe propre à la fiche ; `annees` =
   '2010-2019' ou '2010 et après', seulement si `moteurs` ne donne pas les
   années : la page de commande ne propose que celles-là), son visuel dans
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

   Références (recherche par n° et fiche) :
     • refs : n° fabricant de la famille (Bosch 0 281… diesel / 0 261…
       essence, Continental A2C… / S18…, Delphi 28…), chacun vérifié
       (2026-12-14) dans le catalogue par famille du service de réparation
       Bosch (bosch-repair-service.com, URL = famille + n°) ou dans
       l'annonce d'un vendeur pro qui donne famille + n° ensemble ;
     • oem : paires [n° fabricant, n° constructeur] vues ensemble sur une
       annonce de vendeur pro (famille comprise).
   N'ajouter un numéro qu'après l'avoir vu sur une étiquette du stock ou dans
   une de ces sources : un n° faux enverrait le client sur la mauvaise pièce.
   Listes non exhaustives (une famille compte souvent plus de 50 n°).
   La disponibilité (stock) vit dans Firestore `config/boutique` et se règle
   depuis la gestion : rien à redéployer.
   ══════════════════════════════════════════════════════════════════════ */
(function (root) {
  var CONFIG = {
    TVA: 0.20,
    CLONAGE_TTC: 50,          // clonage, en plus du calculateur dans l'état, payé avant le renvoi
    LIVRAISON_TTC: 0,         // envoi suivi offert en France métropolitaine (Arthur, 2026-12-13)
    GARANTIE_MOIS: 3,         // garantie sur le calculateur vendu (à confirmer)
    DELAI_VIERGE: 'Expédition sous 48 h ouvrées après paiement',
    DELAI_CLONAGE: 'Clonage sous 24 à 48 h ouvrées après réception de votre calculateur d\'origine',
    // Offre pro / garages (compte pro = SIRET vérifié, cf. /reparation/pro).
    REMISE_PRO: 10,           // % sur le HT du calculateur pour les comptes pro (à confirmer par Arthur)
    REMISE_PRO_CLONAGE: 0,    // % sur le HT du clonage pour les comptes pro (0 = prix fixe)
    // Paiement à 30 jours : réservé aux comptes pro activés à la main dans la
    // gestion (config/boutique.comptes30j), dans la limite de leur plafond d'encours.
    ECHEANCE_JOURS: 30,       // facture payable à 30 jours date de facture
    PLAFOND_ENCOURS_HT: 1500, // plafond d'encours par défaut (factures 30 j non réglées), HT
  };

  var OPTIONS = {
    etat: { nom: 'Dans l\'état', court: 'Dans l\'état',
      desc: 'Calculateur d\'occasion tel que démonté, avec les données de son véhicule d\'origine. Il est à adapter à votre véhicule (clonage ou programmation) par votre garagiste, ou ajoutez notre clonage.' },
    vierge: { nom: 'Vierge, immo off', court: 'Vierge immo off',
      desc: 'Calculateur réinitialisé (vierge), antidémarrage désactivé (immo off) : pas d\'apprentissage de clé. Il reste à charger le logiciel et le codage de votre véhicule, par votre garagiste ou par nous.',
      avertissement: 'L\'antidémarrage n\'est plus actif : renseignez-vous auprès de votre assureur.' },
    clonage: { nom: 'Dans l\'état + clonage AREPROG', court: 'Avec clonage',
      desc: 'Calculateur d\'occasion dans l\'état, sur lequel nous recopions les données de votre calculateur d\'origine : il se monte sans codage ni passage chez le concessionnaire. Le clonage demande la même référence matérielle (même n° fabricant) : nous la vérifions avec votre étiquette avant l\'envoi.' },
  };

  var PRODUITS = [
    { slug: 'bosch-edc17c60', marque: 'Bosch', famille: 'EDC17C60', priorite: 'A',
      moteurs: 'PSA 1.6 BlueHDi 75 à 120 ch (DV6), 2014-2018',
      cible: 'Peugeot 208, 308 1.6 BlueHDi',
      modeles: ['Peugeot 208', 'Peugeot 2008', 'Peugeot 308 II', 'Peugeot 3008', 'Peugeot 508', 'Peugeot 5008', 'Peugeot Partner', 'Peugeot Expert 1.6 BlueHDi', 'Citroën C3', 'Citroën C3 Picasso', 'Citroën C3 Aircross', 'Citroën C4', 'Citroën C4 Cactus', 'Citroën C4 Picasso', 'Citroën C4 Grand Picasso', 'Citroën C-Elysée', 'Citroën Berlingo', 'Citroën Jumpy 1.6 BlueHDi', 'Citroën SpaceTourer 1.6 BlueHDi', 'DS3', 'DS4', 'DS5', 'Opel Combo 1.6', 'Opel Crossland X 1.6', 'Opel Grandland X 1.6', 'Toyota Proace 1.6'],
      groupes: ['psa', 'opel', 'toyota'],
      note: 'Le calculateur des 1.6 BlueHDi Euro 6 de PSA, l\'un des diesels les plus vendus en France. Certains modèles listés ici sont à confirmer par le n° de pièce : envoyez-nous l\'étiquette de votre calculateur avant de commander.',
      refs: ['0281031327', '0281031864', '0281032456', '0281032606', '0281034188', '0281034189', '0281034578'],
      oem: [['0281032456', 'PSA 9814182680']],
      image: '/boutique/img/bosch-edc17c60', prixVierge: 390, prixEtat: 290 },
    { slug: 'bosch-md1cs003', marque: 'Bosch', famille: 'MD1CS003', priorite: 'A',
      moteurs: 'PSA / Stellantis 1.5 BlueHDi (DV5), 2017 et après',
      cible: 'Peugeot 208, 3008 1.5 BlueHDi',
      modeles: ['Peugeot 208 II', 'Peugeot 2008', 'Peugeot 308', 'Peugeot 3008', 'Peugeot 5008', 'Peugeot 508', 'Peugeot Expert', 'Peugeot Traveller', 'Peugeot Partner', 'Peugeot Rifter', 'Citroën C3', 'Citroën C3 Aircross', 'Citroën C4', 'Citroën C4 Cactus', 'Citroën C4 Picasso 1.5', 'Citroën C4 SpaceTourer', 'Citroën C5 Aircross', 'Citroën Jumpy', 'Citroën Berlingo', 'DS3 Crossback', 'DS7 Crossback', 'Opel Astra', 'Opel Combo', 'Opel Corsa F', 'Opel Crossland', 'Opel Grandland', 'Opel Mokka', 'Opel Vivaro', 'Opel Zafira Life', 'Toyota Proace City', 'Fiat Scudo (2022)'],
      groupes: ['psa', 'opel', 'toyota', 'fiat'],
      note: 'Le calculateur du 1.5 BlueHDi, commun à presque tout le groupe Stellantis. Il doit être déverrouillé avant lecture et écriture : comptez un délai de clonage un peu plus long que sur les autres familles.',
      refs: ['0281035365', '0281037198', '0281039285', '0281039555'],
      oem: [['0281035365', 'PSA 9832694380'], ['0281037198', 'PSA 9841351080']],
      image: '/boutique/img/bosch-md1cs003', prixVierge: 650, prixEtat: 490 },
    { slug: 'bosch-edc17c64', marque: 'Bosch', famille: 'EDC17C64', priorite: 'A',
      moteurs: 'VAG 1.6 et 2.0 TDI EA288, 2012-2018',
      cible: 'VW Golf 7, Audi A3 8V 1.6 / 2.0 TDI',
      modeles: ['VW Golf 7', 'VW Golf Sportsvan', 'VW Caddy 4', 'VW Tiguan 2 2.0 TDI 184 / BiTDI', 'VW Scirocco', 'VW Sharan', 'VW CC', 'VW Jetta', 'VW Beetle', 'VW Crafter 2.0 TDI', 'Audi A3 8V', 'Audi A4 2.0 TDI', 'Audi A5 2.0 TDI', 'Audi A6 2.0 TDI', 'Audi Q2 2.0 TDI', 'Audi Q3 2.0 TDI', 'Audi Q5 2.0 TDI', 'Audi TT 2.0 TDI', 'Seat Leon 3', 'Seat Leon SC / ST', 'Seat Alhambra', 'Skoda Octavia 3', 'Skoda Octavia RS', 'Skoda Yeti'],
      groupes: ['vag'],
      note: 'Selon la version, un même modèle peut être équipé d\'un EDC17C64 ou, à partir de 2015, d\'un EDC17C74 (Passat B8 1.6 TDI, Touran 2 notamment) : vérifiez le n° Bosch sur l\'étiquette.',
      refs: ['0281018511', '0281018526', '0281019173', '0281019641', '0281030170', '0281030369', '0281030371', '0281030942', '0281031012', '0281031017', '0281031412', '0281033540', '0281033781'],
      oem: [['0281031012', 'VW 04L906021CB'], ['0281031412', 'VW 04L906021FR']],
      image: '/boutique/img/bosch-edc17c64', prixVierge: 490, prixEtat: 350 },
    { slug: 'continental-sid310', marque: 'Continental', famille: 'SID310', priorite: 'A',
      moteurs: 'Renault / Dacia / Nissan / Mercedes 1.5 dCi 110 (K9K), 2010-2018',
      cible: 'Renault Clio 4, Dacia Duster 1.5 dCi',
      modeles: ['Renault Clio 4', 'Renault Captur', 'Renault Kangoo 2', 'Renault Mégane 3', 'Renault Scénic 1.5 dCi 110', 'Renault Kadjar', 'Renault Talisman', 'Dacia Duster', 'Dacia Lodgy', 'Nissan Qashqai', 'Mercedes Classe A 160 / 180 CDI', 'Mercedes Classe B 160 / 180 CDI', 'Mercedes CLA 180 CDI', 'Infiniti Q30'],
      groupes: ['renault', 'mercedes'],
      note: 'Règle utile : un 1.5 dCi 110 ch est en général en Continental SID310, un 1.5 dCi 75 ou 90 ch en Bosch (EDC17C84 ou EDC17C42). Sur les 1.5 dCi de 2015-2016, le même modèle peut avoir l\'un ou l\'autre : l\'année ne suffit pas, vérifiez l\'étiquette.',
      refs: ['A2C12510102', 'A2C13071801'],
      oem: [['A2C12510102', 'Renault 237109855R'], ['A2C13071801', 'Renault 237100827S']],
      image: '/boutique/img/continental-sid310', prixVierge: 350, prixEtat: 250 },
    { slug: 'bosch-edc17c74', marque: 'Bosch', famille: 'EDC17C74', priorite: 'A',
      moteurs: 'VAG 1.6 et 2.0 TDI EA288, 2015-2019',
      cible: 'VW Golf 7, Passat B8 1.6 / 2.0 TDI',
      modeles: ['VW Golf 7 1.6 / 2.0 TDI', 'VW Golf GTD', 'VW Golf Alltrack', 'VW Golf Sportsvan', 'VW Passat B8', 'VW Passat Alltrack', 'VW Arteon', 'VW Tiguan 2', 'VW Touran 2', 'VW T-Roc', 'Audi A3', 'Audi A4', 'Audi A5', 'Audi Q2', 'Audi Q3', 'Audi Q5', 'Seat Ateca', 'Seat Leon', 'Skoda Karoq', 'Skoda Kodiaq', 'Skoda Octavia', 'Skoda Superb'],
      groupes: ['vag'],
      note: 'Le calculateur des 1.6 et 2.0 TDI EA288 des voitures du groupe VW à partir de 2015 (par exemple n° Bosch 0 281 031 483, VW 04L 907 309 P). Les utilitaires Transporter T5 / T6, Crafter et Amarok utilisent en général un EDC17CP20 : ce n\'est pas cette pièce.',
      refs: ['0281030258', '0281030259', '0281030462', '0281031066', '0281031483', '0281031604', '0281031926'],
      oem: [['0281031066', 'VW 04L907309R']],
      image: '/boutique/img/bosch-edc17c74', prixVierge: 590, prixEtat: 450 },
    { slug: 'bosch-edc17c46', marque: 'Bosch', famille: 'EDC17C46', priorite: 'A',
      moteurs: 'VAG 2.0 TDI common rail EA189, 2008-2015',
      cible: 'VW Golf 6, Passat B7 2.0 TDI',
      modeles: ['VW Golf 6 2.0 TDI', 'VW Golf 6 GTD', 'VW Golf Plus', 'VW Passat B7', 'VW CC', 'VW Eos', 'VW Jetta', 'VW Scirocco', 'VW Beetle', 'VW Tiguan 5N', 'VW Touran 2.0 TDI', 'VW Sharan 2.0 TDI', 'VW Caddy 3 2.0 TDI', 'Audi A1 2.0 TDI', 'Audi A3 8P 2.0 TDI', 'Audi A4 2.0 TDI', 'Audi A6 2.0 TDI', 'Audi Q3 2.0 TDI', 'Audi Q5 2.0 TDI', 'Audi TT 2.0 TDI', 'Seat Leon 2', 'Seat Ibiza', 'Seat Altea', 'Seat Alhambra', 'Seat Exeo', 'Skoda Octavia 2', 'Skoda Superb 2', 'Skoda Yeti'],
      groupes: ['vag'],
      note: 'Uniquement sur 2.0 TDI : les 1.6 TDI EA189 de la même époque utilisent un Continental PCR2.1, et certains 2.0 TDI un Bosch EDC17CP14. Vérifiez l\'étiquette.',
      refs: ['0281016310', '0281016402', '0281016406', '0281016885', '0281016901', '0281016991', '0281017285', '0281017838', '0281018139', '0281018370'],
      oem: [['0281016402', 'VW 03L906018AH']],
      image: '/boutique/img/bosch-edc17c46', prixVierge: 350, prixEtat: 250 },
    { slug: 'bosch-edc17c84', marque: 'Bosch', famille: 'EDC17C84', priorite: 'B',
      moteurs: 'Renault / Dacia / Nissan 1.5 dCi 75 / 90, 1.6 et 2.0 dCi, 2015-2019',
      cible: 'Renault Clio 4, Dacia Sandero 1.5 dCi',
      modeles: ['Renault Clio 4 phase 2', 'Renault Captur', 'Renault Kangoo', 'Renault Kadjar 1.6 dCi', 'Renault Mégane 4 1.6 dCi', 'Renault Scénic', 'Renault Espace', 'Renault Talisman', 'Renault Koleos', 'Renault Trafic 3', 'Dacia Duster', 'Dacia Dokker', 'Dacia Lodgy', 'Dacia Logan', 'Dacia Sandero', 'Nissan Qashqai', 'Nissan Micra', 'Nissan NV200', 'Nissan NV300', 'Nissan X-Trail', 'Opel Vivaro B', 'Fiat Talento', 'Mercedes Citan'],
      groupes: ['renault', 'opel', 'fiat', 'mercedes'],
      note: 'Surtout les 1.5 dCi 75 et 90 ch, ainsi que des 1.6 et 2.0 dCi (Trafic 3, Koleos, Espace). Les 1.5 dCi 110 ch sont en général en Continental SID310 : sur un Duster 2015-2016 notamment, vérifiez l\'étiquette.',
      refs: ['0281031099', '0281031332', '0281032227', '0281032939', '0281033006', '0281033357', '0281033886', '0281034009', '0281036377', '0281036422'],
      oem: [],
      image: '/boutique/img/bosch-edc17c84', prixVierge: 420, prixEtat: 300 },
    { slug: 'bosch-edc17c10', marque: 'Bosch', famille: 'EDC17C10', priorite: 'B',
      moteurs: 'PSA 1.4 / 1.6 HDi et Ford 1.5 / 1.6 TDCi Euro 5, 2010-2015',
      cible: 'Peugeot 207, 308 1.6 HDi 92',
      modeles: ['Peugeot 207', 'Peugeot 208', 'Peugeot 2008', 'Peugeot 301', 'Peugeot 308', 'Peugeot 3008', 'Peugeot 508', 'Peugeot Partner', 'Peugeot Expert', 'Citroën C3', 'Citroën C3 Picasso', 'Citroën C4', 'Citroën C4 Aircross', 'Citroën C5', 'Citroën Berlingo', 'Citroën Jumpy', 'DS3', 'DS4', 'Ford Fiesta 1.6 TDCi', 'Ford Focus 1.6 TDCi', 'Ford C-Max 1.6 TDCi', 'Ford Grand C-Max 1.6 TDCi', 'Ford B-Max 1.6 TDCi', 'Ford Mondeo 1.6 TDCi', 'Ford Transit Connect 1.5 TDCi', 'Ford Tourneo Connect 1.5 TDCi', 'Ford Transit Courier 1.5 TDCi', 'Ford EcoSport 1.5 TDCi', 'Mazda 2 1.6', 'Opel Combo 1.6', 'Fiat Scudo'],
      groupes: ['psa', 'ford', 'opel', 'fiat'],
      note: 'Le calculateur de nombreux HDi et TDCi Euro 5, de 70 à 115 ch. Les 1.6 HDi 112 de la même époque peuvent être en EDC17C10 ou en Continental SID807 : vérifiez l\'étiquette.',
      refs: ['0281015848', '0281016778', '0281017334', '0281018936', '0281019817', '0281030282', '0281030430', '0281030846', '0281030889', '0281030890'],
      oem: [['0281019817', 'PSA 9805947380']],
      image: '/boutique/img/bosch-edc17c10', prixVierge: 330, prixEtat: 230 },
    { slug: 'continental-sid807', marque: 'Continental', famille: 'SID807 / SID807 EVO', priorite: 'B',
      moteurs: 'PSA 1.6 HDi 112 et Ford 1.6 TDCi Euro 5, 2010-2015',
      cible: 'Peugeot 308, 3008 1.6 HDi 112',
      modeles: ['Peugeot 207', 'Peugeot 208', 'Peugeot 308 1.6 HDi 112', 'Peugeot 3008', 'Peugeot 4008', 'Peugeot 5008', 'Peugeot 508', 'Peugeot Partner', 'Citroën C3', 'Citroën C3 Picasso', 'Citroën C4', 'Citroën C4 Aircross', 'Citroën C4 Picasso e-HDi', 'Citroën C5', 'Citroën Berlingo', 'DS3', 'DS4', 'DS5', 'Ford Focus 3 1.6 TDCi', 'Ford C-Max 1.6 TDCi', 'Ford S-Max 1.6 TDCi', 'Ford Transit 1.6 TDCi', 'Ford Transit Connect 1.6 TDCi', 'Ford Tourneo 1.6 TDCi', 'Mazda 3 1.6', 'Mitsubishi ASX 1.6', 'Volvo V40 1.6D', 'Volvo V50 1.6D'],
      groupes: ['psa', 'ford'],
      note: 'Le calculateur des 1.6 HDi 112 Euro 5, moteur partagé avec Ford (1.6 TDCi), Volvo, Mazda et Mitsubishi. Certains 1.6 HDi 112 sont en Bosch EDC17C10 : vérifiez l\'étiquette.',
      refs: ['S180075002'],
      oem: [['S180075002', 'PSA 9666571380'], ['S180075002', 'PSA 9676587780']],
      image: '/boutique/img/continental-sid807', prixVierge: 320, prixEtat: 220 },
    { slug: 'bosch-edc16c34', marque: 'Bosch', famille: 'EDC16C34', priorite: 'B',
      moteurs: 'PSA 1.6 HDi 90 / 110 et Ford 1.6 TDCi, 2004-2010',
      cible: 'Peugeot 207, Ford Fiesta 1.6 HDi',
      modeles: ['Peugeot 206', 'Peugeot 207', 'Peugeot 307', 'Peugeot 407', 'Peugeot 1007', 'Peugeot Bipper', 'Peugeot Partner', 'Citroën C2', 'Citroën C3', 'Citroën C4', 'Citroën C5', 'Citroën Xsara Picasso', 'Citroën Nemo', 'Citroën Jumpy', 'Citroën Berlingo', 'Fiat Scudo', 'Ford Fiesta 1.6 TDCi', 'Ford Fusion 1.6 TDCi', 'Ford Focus 2 1.6 TDCi', 'Ford C-Max 1.6 TDCi', 'Volvo S40 / V50 / C30 1.6D', 'Mazda 3 1.6', 'Suzuki SX4 1.6'],
      groupes: ['psa', 'ford', 'fiat'],
      note: 'Le 1.6 HDi / TDCi est commun à PSA, Ford, Volvo, Mazda et Suzuki : la même famille de calculateur se retrouve sur ces marques. La Mini Cooper D R56 utilise un EDC16C35 : ce n\'est pas cette pièce.',
      refs: ['0281011559', '0281011612', '0281011967', '0281011995', '0281012465', '0281016536', '0281016891'],
      oem: [],
      image: '/boutique/img/bosch-edc16c34', prixVierge: 260, prixEtat: 180 },
    { slug: 'delphi-dcm6-2', marque: 'Delphi', famille: 'DCM6.2A', priorite: 'B',
      moteurs: 'PSA 2.0 BlueHDi 120, 150 et 180 ch (plateforme EMP2)', annees: '2013 et après',
      cible: 'Peugeot 308, 508, Expert 2.0 BlueHDi',
      modeles: ['Peugeot 308 II 2.0 BlueHDi', 'Peugeot 508', 'Peugeot 3008', 'Peugeot 5008', 'Peugeot Expert', 'Peugeot Traveller', 'Peugeot RCZ 2.0 HDi 163', 'Peugeot Boxer 2.0 BlueHDi', 'Citroën C4', 'Citroën C4 Picasso', 'Citroën C4 Grand Picasso', 'Citroën C5', 'Citroën SpaceTourer', 'Citroën Jumpy', 'DS4', 'DS5', 'Opel Vivaro C', 'Opel Zafira Life', 'Toyota Proace 2.0', 'Toyota Proace Verso'],
      groupes: ['psa', 'opel', 'toyota'],
      note: 'Les 2.0 BlueHDi plus récents (Citroën C5 Aircross, DS7) utilisent un Delphi DCM7.1A, et certains Boxer un DCM6.2C : ils ne sont pas compatibles avec cette pièce. Modèles exacts à confirmer avec votre étiquette.',
      refs: ['28447158'],
      oem: [['28447158', 'PSA 9810764880']],
      image: '/boutique/img/delphi-dcm6-2', prixVierge: 590, prixEtat: 450 },
    { slug: 'bosch-edc17c42', marque: 'Bosch', famille: 'EDC17C42', priorite: 'B',
      moteurs: 'Renault / Dacia / Nissan 1.5, 1.6, 2.0 et 2.3 dCi', annees: '2010-2019',
      cible: 'Renault Trafic, Clio, Mégane dCi',
      modeles: ['Renault Trafic II', 'Renault Trafic III 1.6 dCi (2014-2015)', 'Opel Vivaro A', 'Renault Clio 1.5 dCi 75 / 90', 'Renault Captur 1.5 dCi 90', 'Renault Kangoo 1.5 dCi', 'Renault Symbol', 'Renault Mégane 1.6 dCi', 'Renault Scénic 1.6 dCi', 'Renault Fluence', 'Renault Laguna 2.0 dCi 180', 'Renault Espace 2.0 dCi', 'Renault Master 2.3 dCi', 'Opel Movano', 'Dacia Logan', 'Dacia Sandero', 'Dacia Duster', 'Dacia Dokker', 'Nissan Note', 'Nissan Qashqai 1.6 dCi', 'Mercedes Citan'],
      groupes: ['renault', 'opel', 'mercedes'],
      note: 'Une famille très répandue chez Renault : 1.5 dCi 75 / 90 ch, 1.6 dCi, 2.0 dCi (Trafic, Vivaro, Laguna 180 ch) et 2.3 dCi (Master). Les Nissan Primastar et la plupart des Laguna 3 2.0 dCi utilisent un autre calculateur : vérifiez l\'étiquette.',
      refs: ['0281019035', '0281019471', '0281030439', '0281030661', '0281030899', '0281030991', '0281031363'],
      oem: [['0281030991', 'Renault 237103888R'], ['0281031363', 'Renault 237105202R']],
      image: '/boutique/img/bosch-edc17c42', prixVierge: 450, prixEtat: 350 },
    { slug: 'bosch-edc17c49', marque: 'Bosch', famille: 'EDC17C49', priorite: 'B',
      moteurs: 'Fiat 1.6 / 2.0 Multijet et Iveco 2.3, Euro 5, 2010-2016',
      cible: 'Fiat Doblo, 500L, Ducato 2.0 Multijet',
      modeles: ['Fiat Doblo', 'Fiat 500L', 'Fiat Bravo', 'Fiat Ducato III 2.0 Multijet 115', 'Iveco Daily', 'Alfa Romeo Giulietta', 'Alfa Romeo MiTo', 'Jeep Cherokee', 'Lancia Delta', 'Opel Combo 1.6', 'Suzuki S-Cross'],
      groupes: ['fiat', 'opel'],
      note: 'Sur le Fiat Ducato, seul le 2.0 Multijet 115 est en EDC17C49. Les Ducato 2.3 (et la plupart des camping-cars) utilisent un EDC16C39, un SID208, un Marelli ou un EDC17C69 : vérifiez l\'étiquette, et voyez nos fiches EDC17C69 et SID208.',
      refs: ['0281017719', '0281018130', '0281019154', '0281019222', '0281030093', '0281030519', '0281030791', '0281030837', '0281035648'],
      oem: [['0281030837', 'Fiat 55259270']],
      image: '/boutique/img/bosch-edc17c49', prixVierge: 490, prixEtat: 390 },
    { slug: 'bosch-mevd17-4-4', marque: 'Bosch', famille: 'MEVD17.4.4', priorite: 'B',
      moteurs: 'PSA 1.6 THP essence 205 à 270 ch (EP6), 2013-2018',
      cible: 'Peugeot 208 GTi, 308 GTi 1.6 THP',
      modeles: ['Peugeot 208 GTi', 'Peugeot 308 GTi'],
      groupes: ['psa'],
      note: 'Le calculateur essence des 1.6 THP sportifs. Ce n\'est pas celui du 1.2 PureTech, qui utilise un Valeo VD46.1, un Continental V46.1 ou un Valeo VD56.1.',
      refs: ['0261S10950'],
      oem: [['0261S10950', 'PSA 9812108480']],
      image: '/boutique/img/bosch-mevd17-4-4', prixVierge: 390, prixEtat: 290 },
    { slug: 'continental-sid208', marque: 'Continental', famille: 'SID208', priorite: 'C',
      moteurs: 'Ford 2.2 / 3.2 TDCi et PSA / Fiat 2.2 et 2.3 diesel, 2011-2017',
      cible: 'Ford Transit, Peugeot Boxer 2.2',
      modeles: ['Ford Transit', 'Ford Transit Custom', 'Ford Tourneo Custom', 'Ford Ranger 2.2 / 3.2', 'Mazda BT-50 3.2', 'Land Rover Defender', 'Peugeot Boxer', 'Peugeot Manager', 'Citroën Jumper', 'Fiat Ducato 2.2 / 2.3 (130, 150 ch)'],
      groupes: ['ford', 'psa', 'fiat', 'landrover'],
      note: 'Le calculateur du 2.2 diesel Ford, partagé avec les Boxer et Jumper 2.2 HDi, le Land Rover Defender de la même époque et certains Fiat Ducato 2.2 et 2.3.',
      refs: [],
      oem: [],
      image: '/boutique/img/continental-sid208', prixVierge: 490, prixEtat: 390 },
    { slug: 'bosch-edc17c69', marque: 'Bosch', famille: 'EDC17C69', priorite: 'C',
      moteurs: 'Fiat / Iveco 2.3 Multijet et Fiat 1.6 / 2.0 Multijet, Euro 5+ et Euro 6, 2014-2019',
      cible: 'Fiat Ducato, Iveco Daily Euro 6',
      modeles: ['Fiat Ducato III', 'Iveco Daily', 'Camping-cars sur base Ducato', 'Fiat 500L', 'Fiat 500X', 'Fiat Doblo', 'Fiat Tipo', 'Alfa Romeo Giulia', 'Alfa Romeo Stelvio', 'Alfa Romeo Giulietta', 'Jeep Compass', 'Jeep Renegade', 'Jeep Cherokee', 'Jeep Wrangler', 'Opel Combo 1.6', 'Suzuki Vitara 1.6'],
      groupes: ['fiat', 'opel'],
      note: 'Sur un Ducato Euro 6, vérifiez l\'étiquette : beaucoup de versions sont en Marelli 9DF, et certaines en EDC17C49.',
      refs: ['0281031203', '0281031204', '0281032557', '0281033438', '0281033494', '0281034149', '0281036172'],
      oem: [],
      image: '/boutique/img/bosch-edc17c69', prixVierge: 490, prixEtat: 390 },
    { slug: 'bosch-edc17cp57', marque: 'Bosch', famille: 'EDC17CP57', priorite: 'C',
      moteurs: 'Mercedes 2.2 et 3.0 diesel (générations récentes)', annees: '2010 et après',
      cible: 'Mercedes Sprinter, Classe E diesel',
      modeles: ['Mercedes Sprinter 3.0 V6', 'Mercedes Classe E', 'Mercedes CLS', 'Mercedes Classe S 350 BlueTEC / 300 h', 'Mercedes GLC 220d / 250d', 'Mercedes GLE', 'Mercedes GLS', 'Mercedes Classe X'],
      groupes: ['mercedes'],
      note: 'Attention : les OM651 2.1 / 2.2 CDI plus anciens (Classe C W204, CLA, Sprinter W906, Vito W639, Classe E W212) utilisent le plus souvent un Delphi CRD3, qui ne s\'échange pas avec ce Bosch. Vérifiez la marque du calculateur sur l\'étiquette.',
      refs: ['0281019731', '0281019929', '0281030556', '0281031183', '0281031184', '0281031612'],
      oem: [],
      image: '/boutique/img/bosch-edc17cp57', prixVierge: 690, prixEtat: 490 },
    { slug: 'bosch-med17-5', marque: 'Bosch', famille: 'MED17.5.21 / MED17.5.25', priorite: 'C',
      moteurs: 'VAG 1.0, 1.2 et 1.4 TSI EA211 essence, 2013 et après',
      cible: 'VW Golf 7, Polo 1.0 / 1.2 / 1.4 TSI',
      modeles: ['VW Golf 7 1.2 / 1.4 TSI', 'VW Golf Sportsvan', 'VW Passat B8 1.4 TSI', 'VW Caddy 4 1.4 TSI', 'VW Tiguan 2 1.4 TSI', 'VW Touran 1.4 TSI 150', 'VW Polo 1.0 TSI', 'VW Polo 6C', 'VW Up 1.0 TSI', 'VW T-Roc 1.0 TSI', 'Seat Ibiza', 'Seat Leon 3', 'Seat Ateca 1.0 TSI', 'Seat Toledo', 'Seat Alhambra 1.4 TSI', 'Skoda Fabia 3', 'Skoda Rapid', 'Skoda Octavia 3', 'Skoda Superb 1.4 TSI', 'Skoda Yeti 1.4 TSI', 'Skoda Kodiaq 1.4 TSI', 'Audi A1 1.4 TFSI', 'Audi A3 8V', 'Audi Q2 1.4 TFSI', 'Audi Q3 1.4 TFSI'],
      groupes: ['vag'],
      note: 'Uniquement les sous-familles MED17.5.21 et 17.5.25 (moteurs EA211) : les MED17.5.5 et 17.5.20 (1.4 TSI EA111) et le Simos 10 (1.2 TSI EA111) ne s\'échangent pas avec elles. Ces moteurs se prêtent bien à la conversion E85.',
      refs: ['0261S07969', '0261S07972'],
      oem: [],
      image: '/boutique/img/bosch-med17-5', prixVierge: 390, prixEtat: 290 },
    { slug: 'bosch-edc17cp44', marque: 'Bosch', famille: 'EDC17CP44', priorite: 'C',
      moteurs: 'VAG 3.0 TDI V6 et 4.2 TDI V8', annees: '2008-2018',
      cible: 'Audi A6, Q7 3.0 TDI',
      modeles: ['Audi A6 C7', 'Audi A7', 'Audi A8', 'Audi Q7 4L', 'Audi A4 B8 3.0 TDI', 'Audi A5 3.0 TDI', 'Audi Q5 3.0 TDI', 'Audi SQ5', 'VW Touareg 7P', 'Porsche Cayenne Diesel', 'Porsche Cayenne S Diesel 4.2', 'Porsche Macan', 'Porsche Panamera'],
      groupes: ['vag'],
      note: 'Le calculateur des 3.0 TDI V6 et 4.2 TDI V8 du groupe VW (Audi, VW, Porsche) : forte valeur, références nombreuses. Envoyez-nous l\'étiquette de votre calculateur avant de commander.',
      refs: ['0281016651', '0281017124', '0281017722', '0281018300', '0281019321', '0281030554', '0281030833', '0281032524', '0281033544', '0281030986'],
      oem: [],
      image: '/boutique/img/bosch-edc17cp44', prixVierge: 690, prixEtat: 590 }, // prix « dans l'état » à confirmer (le CSV n'a qu'un prix)
  ];

  function arrondi(n) { return Math.round(n * 100) / 100; }
  function trouver(slug) {
    for (var i = 0; i < PRODUITS.length; i++) if (PRODUITS[i].slug === slug) return PRODUITS[i];
    return null;
  }
  function nom(p) { return 'Calculateur ' + p.marque + ' ' + p.famille; }
  // Années de montage du calculateur : [première, dernière], ou null si inconnues.
  function annees(p) {
    var m = /(\d{4})(?:\s*-\s*(\d{4})| et après)/.exec(p.annees || p.moteurs);
    return m && [+m[1], m[2] ? +m[2] : 9999];
  }
  // Prix pro d'un montant TTC public : remise en % sur le HT, TTC recalculé.
  function remisePro(ttc, pct) {
    var h = arrondi(arrondi(ttc / (1 + CONFIG.TVA)) * (100 - pct) / 100);
    return { ht: h, ttc: arrondi(h * (1 + CONFIG.TVA)) };
  }
  // Montants d'une commande : `maintenant` est payé à la commande, `plusTard`
  // (clonage) juste avant le renvoi. livraison : 'envoi' | 'retrait'.
  // profil 'pro' : tarif revendeur (REMISE_PRO sur le HT). Les montants HT
  // (`calculateurHT`, `clonageHT`) servent aux lignes de facture.
  function prix(p, option, livraison, profil) {
    var pro = profil === 'pro';
    var calc = option === 'vierge' ? p.prixVierge : p.prixEtat;
    var c = pro ? remisePro(calc, CONFIG.REMISE_PRO) : { ht: ht(calc), ttc: calc };
    var port = livraison === 'retrait' ? 0 : CONFIG.LIVRAISON_TTC;
    var cl = option !== 'clonage' ? { ht: 0, ttc: 0 } : pro ? remisePro(CONFIG.CLONAGE_TTC, CONFIG.REMISE_PRO_CLONAGE) : { ht: ht(CONFIG.CLONAGE_TTC), ttc: CONFIG.CLONAGE_TTC };
    return {
      calculateur: c.ttc, calculateurHT: c.ht, livraison: port, maintenant: arrondi(c.ttc + port),
      plusTard: cl.ttc, clonageHT: cl.ht, total: arrondi(c.ttc + port + cl.ttc),
      pro: pro, remise: pro ? CONFIG.REMISE_PRO : 0, public: calc,
    };
  }
  // Échéance (AAAA-MM-JJ) d'une facture à 30 jours émise le `date` (AAAA-MM-JJ).
  function echeance(date) {
    var d = new Date(date + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + CONFIG.ECHEANCE_JOURS);
    return d.toISOString().slice(0, 10);
  }
  // Constructeurs (filtres du hub). Chaque produit liste les siens dans `groupes`.
  var GROUPES = [
    { k: 'psa', nom: 'Peugeot · Citroën · DS' },
    { k: 'vag', nom: 'VW · Audi · Seat · Skoda' },
    { k: 'renault', nom: 'Renault · Dacia · Nissan' },
    { k: 'opel', nom: 'Opel' },
    { k: 'toyota', nom: 'Toyota' },
    { k: 'fiat', nom: 'Fiat · Iveco' },
    { k: 'ford', nom: 'Ford' },
    { k: 'mercedes', nom: 'Mercedes' },
    { k: 'landrover', nom: 'Land Rover' },
  ];
  function groupes(p) { return p.groupes || []; }
  // « 0281032456 » → « 0 281 032 456 » (forme imprimée sur les étiquettes Bosch).
  function formatRef(n) {
    return /^0\d{3}[0-9A-Z]\d{5}$/.test(n) ? n.slice(0, 1) + ' ' + n.slice(1, 4) + ' ' + n.slice(4, 7) + ' ' + n.slice(7) : n;
  }
  // Tous les numéros d'une fiche (fabricant + constructeur), sans espaces, pour la recherche.
  function numeros(p) {
    var out = [];
    (p.refs || []).forEach(function (n) { out.push(n); });
    (p.oem || []).forEach(function (o) { out.push(o[0]); out.push(o[1].replace(/^\S+ /, '')); });
    return out.filter(function (n, i) { return out.indexOf(n) === i; });
  }
  function ht(ttc) { return arrondi(ttc / (1 + CONFIG.TVA)); }

  var API = { CONFIG: CONFIG, OPTIONS: OPTIONS, PRODUITS: PRODUITS, GROUPES: GROUPES, groupes: groupes, formatRef: formatRef, numeros: numeros, trouver: trouver, nom: nom, annees: annees, prix: prix, ht: ht, remisePro: remisePro, echeance: echeance };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.BOUTIQUE = API;
})(typeof window !== 'undefined' ? window : this);
