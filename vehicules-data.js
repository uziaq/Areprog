// Liste des marques/modèles proposés dans les formulaires publics
// (contact, rdv, simulateur). Données uniquement : le comportement est dans
// vehicule-select.js. Ajouter un modèle = l'ajouter au tableau, sans autre
// changement ; les valeurs envoyées restent des chaînes libres
// (vehicle.brand / vehicle.model de lead-capture et rdv-booking).
//
// Conventions :
// - clé de `marques` = libellé affiché ET valeur envoyée dans vehicle.brand ;
// - libellés en français usuel (« Classe C », « Série 3 »), sans génération
//   sauf quand elle est le nom courant ; l'année fait la distinction ;
// - l'ordre des tableaux est l'ordre affiché (modèles les plus courants
//   d'abord) ; les marques sont triées A→Z par le composant ;
// - `utilitaires` et `moteurs` sont facultatifs ; `moteurs` ne sert qu'aux
//   suggestions du champ Motorisation (saisie libre conservée).
window.AREPROG_VEHICULES = {
  version: '20261206',

  // Ordre du groupe « Les plus fréquentes » en tête de liste.
  populaires: ['Volkswagen', 'Peugeot', 'Renault', 'Audi', 'BMW', 'Mercedes-Benz', 'Citroën', 'Ford', 'Toyota', 'Seat'],

  // Saisies alternatives (minuscules, sans accents) → nom canonique.
  // Sert au pré-remplissage par URL et à reconnaître une saisie libre.
  alias: {
    'vw': 'Volkswagen', 'volkswagen utilitaires': 'Volkswagen', 'volks': 'Volkswagen',
    'mercedes': 'Mercedes-Benz', 'mercedes benz': 'Mercedes-Benz', 'mb': 'Mercedes-Benz', 'benz': 'Mercedes-Benz',
    'ds automobiles': 'DS', 'alfa': 'Alfa Romeo', 'alfaromeo': 'Alfa Romeo',
    'range rover': 'Land Rover', 'landrover': 'Land Rover', 'mini cooper': 'Mini',
    'seat cupra': 'Cupra', 'mg motor': 'MG', 'citroen ds': 'DS'
  },

  marques: {
    // ── Groupe Volkswagen ──────────────────────────────────────
    'Volkswagen': {
      voitures: ['Polo', 'Polo GTI', 'Golf', 'Golf SW', 'Golf GTI / R', 'Passat', 'Arteon', 'T-Roc', 'T-Cross', 'Tiguan', 'Touareg', 'Touran', 'Sharan', 'Scirocco', 'Up!', 'Taigo', 'ID.3', 'ID.4', 'ID.5', 'Beetle', 'Jetta', 'Eos'],
      utilitaires: ['Caddy', 'Transporter (T4/T5/T6)', 'Multivan', 'California', 'ID. Buzz', 'Crafter', 'Amarok'],
      moteurs: ['1.0 TSI', '1.2 TSI', '1.4 TSI', '1.5 TSI', '2.0 TSI', '1.6 TDI', '2.0 TDI', '3.0 TDI', '1.9 TDI']
    },
    'Audi': {
      voitures: ['A1', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'Q2', 'Q3', 'Q5', 'Q7', 'Q8', 'TT', 'S3', 'S4', 'S5', 'RS3', 'RS4', 'RS6', 'e-tron / Q4 e-tron'],
      moteurs: ['1.0 TFSI', '1.4 TFSI', '1.5 TFSI', '2.0 TFSI', '2.5 TFSI', '3.0 TFSI', '1.6 TDI', '2.0 TDI', '3.0 TDI']
    },
    'Seat': {
      voitures: ['Ibiza', 'Leon', 'Leon ST', 'Arona', 'Ateca', 'Tarraco', 'Alhambra', 'Altea', 'Toledo', 'Mii'],
      moteurs: ['1.0 TSI', '1.2 TSI', '1.4 TSI', '1.5 TSI', '2.0 TSI', '1.6 TDI', '2.0 TDI', '1.9 TDI']
    },
    'Cupra': {
      voitures: ['Formentor', 'Leon', 'Ateca', 'Born', 'Terramar', 'Tavascan'],
      moteurs: ['1.5 TSI', '2.0 TSI', '1.4 e-Hybrid']
    },
    'Škoda': {
      voitures: ['Fabia', 'Octavia', 'Octavia RS', 'Superb', 'Kamiq', 'Karoq', 'Kodiaq', 'Scala', 'Rapid', 'Yeti', 'Roomster', 'Enyaq'],
      moteurs: ['1.0 TSI', '1.2 TSI', '1.4 TSI', '1.5 TSI', '2.0 TSI', '1.6 TDI', '2.0 TDI']
    },
    'Porsche': {
      voitures: ['911', 'Cayenne', 'Macan', 'Panamera', 'Boxster / Cayman', 'Taycan'],
      moteurs: ['2.0 Turbo', '2.9 V6 Biturbo', '3.0 V6 Turbo', '4.0 V8', '3.0 V6 TDI', '4.2 V8 TDI']
    },

    // ── Groupe BMW ─────────────────────────────────────────────
    'BMW': {
      voitures: ['Série 1', 'Série 2', 'Série 3', 'Série 4', 'Série 5', 'Série 6', 'Série 7', 'Série 8', 'X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7', 'Z4', 'M2', 'M3', 'M4', 'M5', 'i3', 'i4', 'iX / iX1 / iX3'],
      moteurs: ['116d / 118d / 120d', '318d / 320d', '330d / 335d', '520d / 530d', '118i / 120i', '320i / 330i', '340i / M340i', '25d / 30d / 40d (X)']
    },
    'Mini': {
      voitures: ['Cooper / One (3 portes)', 'Cooper 5 portes', 'Cooper S', 'Clubman', 'Countryman', 'Cabriolet', 'Paceman', 'John Cooper Works'],
      moteurs: ['1.5 (Cooper)', '2.0 (Cooper S)', '1.6 (Cooper S, avant 2014)', '1.5 D / 2.0 D (Cooper D / SD)']
    },

    // ── Mercedes ───────────────────────────────────────────────
    'Mercedes-Benz': {
      voitures: ['Classe A', 'Classe B', 'Classe C', 'Classe E', 'Classe S', 'CLA', 'CLS', 'GLA', 'GLB', 'GLC', 'GLE / ML', 'GLS / GL', 'Classe G', 'SLK / SLC', 'AMG GT', 'EQA / EQB / EQC'],
      utilitaires: ['Citan', 'Vito', 'Classe V', 'Sprinter', 'Classe X'],
      moteurs: ['180d / 200d / 220d', '250d / 300d / 350d', '2.1 CDI', '3.0 CDI', 'A 180 / A 200 / A 250', 'C 200 / C 300', '1.3 / 1.5 / 2.0 essence']
    },
    'Smart': {
      voitures: ['Fortwo', 'Forfour', '#1', '#3'],
      moteurs: ['0.9 Turbo', '1.0']
    },

    // ── Stellantis ─────────────────────────────────────────────
    'Peugeot': {
      voitures: ['208', '2008', '308', '308 SW', '3008', '5008', '408', '508', '108', '107', '206', '207', '307', '407', '607', '807', 'RCZ', '4007'],
      utilitaires: ['Partner', 'Rifter', 'Bipper', 'Expert', 'Traveller', 'Boxer'],
      moteurs: ['1.2 PureTech', '1.6 THP', '1.6 VTi', '1.5 BlueHDi', '1.6 BlueHDi / HDi', '2.0 BlueHDi / HDi', '2.2 HDi']
    },
    'Citroën': {
      voitures: ['C1', 'C2', 'C3', 'C3 Aircross', 'C3 Picasso', 'C4', 'C4 Cactus', 'C4 Picasso / SpaceTourer', 'C5', 'C5 Aircross', 'C5 X', 'C-Elysée', 'C8', 'Xsara Picasso', 'Berlingo', 'DS3 (avant 2016)', 'DS4 (avant 2016)', 'DS5 (avant 2016)'],
      utilitaires: ['Berlingo Van', 'Nemo', 'Jumpy', 'SpaceTourer', 'Jumper'],
      moteurs: ['1.2 PureTech', '1.6 THP', '1.6 VTi', '1.5 BlueHDi', '1.6 BlueHDi / HDi', '2.0 BlueHDi / HDi', '2.2 HDi']
    },
    'DS': {
      voitures: ['DS 3 / DS 3 Crossback', 'DS 4', 'DS 5', 'DS 7', 'DS 9'],
      moteurs: ['1.2 PureTech', '1.6 PureTech', '1.6 THP', '1.5 BlueHDi', '2.0 BlueHDi']
    },
    'Opel': {
      voitures: ['Corsa', 'Astra', 'Insignia', 'Mokka', 'Crossland', 'Grandland', 'Zafira', 'Meriva', 'Adam', 'Karl', 'Vectra', 'Agila'],
      utilitaires: ['Combo', 'Vivaro', 'Movano'],
      moteurs: ['1.0 Turbo', '1.2 Turbo', '1.4 Turbo', '1.6 Turbo', '1.3 CDTI', '1.5 Diesel', '1.6 CDTI', '1.7 CDTI', '2.0 CDTI']
    },
    'Fiat': {
      voitures: ['500', '500X', '500L', 'Panda', 'Tipo', 'Punto / Grande Punto', 'Bravo', 'Qubo', 'Doblò', 'Freemont', '600', '124 Spider'],
      utilitaires: ['Fiorino', 'Doblò Cargo', 'Scudo', 'Talento', 'Ducato', 'Fullback'],
      moteurs: ['1.2', '0.9 TwinAir', '1.0 FireFly', '1.4 T-Jet / MultiAir', '1.3 MultiJet', '1.6 MultiJet', '2.0 MultiJet', '2.3 MultiJet']
    },
    'Abarth': {
      voitures: ['500 / 595 / 695', 'Grande Punto / Punto Evo', '124 Spider'],
      moteurs: ['1.4 T-Jet']
    },
    'Alfa Romeo': {
      voitures: ['Giulietta', 'Giulia', 'Stelvio', 'MiTo', 'Tonale', 'Junior', '147', '156', '159', 'GT', 'Brera'],
      moteurs: ['1.4 TB / MultiAir', '1.75 TBi', '2.0 Turbo', '2.9 V6', '1.6 JTDm', '1.9 JTDm', '2.0 JTDm', '2.2 JTDm']
    },
    'Jeep': {
      voitures: ['Renegade', 'Compass', 'Avenger', 'Cherokee', 'Grand Cherokee', 'Wrangler'],
      moteurs: ['1.0 T3', '1.3 T4', '1.4 MultiAir', '1.6 MultiJet', '2.0 MultiJet', '2.2 MultiJet', '3.0 CRD']
    },

    // ── Renault, Dacia, Alpine, Nissan ─────────────────────────
    'Renault': {
      voitures: ['Clio', 'Clio RS', 'Captur', 'Mégane', 'Mégane RS', 'Scénic / Grand Scénic', 'Kadjar', 'Austral', 'Arkana', 'Koleos', 'Rafale', 'Talisman', 'Laguna', 'Espace', 'Twingo', 'Modus', 'Fluence', 'Kangoo', 'Zoé'],
      utilitaires: ['Kangoo Express / Van', 'Trafic', 'Master'],
      moteurs: ['0.9 / 1.0 TCe', '1.2 TCe', '1.3 TCe', '1.6 TCe', '1.8 TCe (RS)', '1.5 dCi / Blue dCi', '1.6 dCi', '1.7 / 2.0 Blue dCi', '2.0 dCi', '2.3 dCi']
    },
    'Dacia': {
      voitures: ['Sandero', 'Sandero Stepway', 'Duster', 'Logan', 'Logan MCV', 'Jogger', 'Lodgy', 'Dokker', 'Bigster', 'Spring'],
      utilitaires: ['Dokker Van', 'Duster Commerciale'],
      moteurs: ['1.0 SCe / TCe', '1.2 TCe', '1.3 TCe', '1.5 dCi / Blue dCi', '1.6 SCe']
    },
    'Alpine': {
      voitures: ['A110'],
      moteurs: ['1.8 Turbo']
    },
    'Nissan': {
      voitures: ['Micra', 'Note', 'Juke', 'Qashqai', 'X-Trail', 'Pulsar', 'Leaf', 'Ariya', '370Z', 'Pathfinder'],
      utilitaires: ['NV200 / Townstar', 'NV300 / Primastar', 'NV400 / Interstar', 'Navara'],
      moteurs: ['1.0 IG-T / DIG-T', '1.2 DIG-T', '1.3 DIG-T', '1.5 dCi', '1.6 dCi', '2.0 dCi', '2.3 dCi', '2.5 dCi']
    },

    // ── Ford ───────────────────────────────────────────────────
    'Ford': {
      voitures: ['Fiesta', 'Fiesta ST', 'Focus', 'Focus ST / RS', 'Puma', 'Kuga', 'Mondeo', 'S-Max', 'Galaxy', 'C-Max', 'B-Max', 'EcoSport', 'Ka', 'Mustang', 'Mustang Mach-E'],
      utilitaires: ['Transit Courier', 'Transit Connect', 'Transit Custom / Tourneo Custom', 'Transit', 'Ranger'],
      moteurs: ['1.0 EcoBoost', '1.5 EcoBoost', '2.0 / 2.3 EcoBoost', '1.5 TDCi / EcoBlue', '1.6 TDCi', '2.0 TDCi / EcoBlue', '2.2 TDCi', '3.2 TDCi']
    },

    // ── Japonaises, coréennes, chinoises ───────────────────────
    'Toyota': {
      voitures: ['Yaris', 'Yaris Cross', 'Aygo / Aygo X', 'Corolla', 'Auris', 'C-HR', 'RAV4', 'Prius', 'Verso', 'Camry', 'Land Cruiser', 'GR Yaris', 'GR86', 'Supra'],
      utilitaires: ['Proace City', 'Proace', 'Hilux'],
      moteurs: ['1.0 VVT-i', '1.5 Hybrid', '1.8 Hybrid', '2.0 Hybrid', '2.5 Hybrid', '1.4 D-4D', '1.6 D-4D', '2.0 D-4D', '2.2 D-4D', '2.4 / 2.8 D-4D']
    },
    'Lexus': {
      voitures: ['CT', 'IS', 'ES', 'GS', 'UX', 'NX', 'RX', 'LBX'],
      moteurs: ['1.8 Hybrid', '2.5 Hybrid', '3.5 V6 Hybrid']
    },
    'Honda': {
      voitures: ['Jazz', 'Civic', 'Civic Type R', 'HR-V', 'CR-V', 'ZR-V', 'Accord'],
      moteurs: ['1.0 VTEC Turbo', '1.5 VTEC Turbo', '2.0 VTEC Turbo (Type R)', '1.5 / 2.0 Hybrid', '1.6 i-DTEC', '2.2 i-CTDi / i-DTEC']
    },
    'Mazda': {
      voitures: ['Mazda2', 'Mazda3', 'Mazda6', 'CX-3', 'CX-30', 'CX-5', 'CX-60', 'MX-5'],
      moteurs: ['1.5 Skyactiv-G', '2.0 Skyactiv-G / X', '2.5 Skyactiv-G', '1.5 / 1.8 Skyactiv-D', '2.2 Skyactiv-D / MZR-CD', '3.3 e-Skyactiv D']
    },
    'Mitsubishi': {
      voitures: ['Space Star', 'Colt', 'ASX', 'Eclipse Cross', 'Outlander', 'Pajero'],
      utilitaires: ['L200'],
      moteurs: ['1.6 DI-D', '2.2 DI-D', '2.4 DI-D', '2.0 / 2.4 essence', '2.4 PHEV']
    },
    'Suzuki': {
      voitures: ['Swift', 'Swift Sport', 'Ignis', 'Vitara', 'Grand Vitara', 'S-Cross / SX4 S-Cross', 'SX4', 'Jimny', 'Baleno'],
      moteurs: ['1.0 Boosterjet', '1.4 Boosterjet', '1.2 Dualjet', '1.6 VVT', '1.3 / 1.6 DDiS']
    },
    'Hyundai': {
      voitures: ['i10', 'i20', 'i20 N', 'i30', 'i30 N', 'Bayon', 'Kona', 'Tucson', 'ix35', 'ix20', 'Santa Fe', 'Ioniq', 'Ioniq 5'],
      utilitaires: ['H-1', 'H350'],
      moteurs: ['1.0 T-GDi', '1.6 T-GDi', '2.0 T-GDi (N)', '1.6 GDi Hybrid', '1.1 / 1.4 CRDi', '1.6 CRDi', '1.7 CRDi', '2.0 / 2.2 CRDi']
    },
    'Kia': {
      voitures: ['Picanto', 'Rio', 'Ceed', 'ProCeed', 'XCeed', 'Stonic', 'Niro', 'Sportage', 'Sorento', 'Venga', 'Carens', 'Soul', 'Stinger', 'EV6'],
      moteurs: ['1.0 T-GDi', '1.6 T-GDi', '1.6 GDi Hybrid', '1.4 / 1.6 CRDi', '1.7 CRDi', '2.0 / 2.2 CRDi', '3.3 V6 T-GDi']
    },
    'Subaru': {
      voitures: ['Impreza / WRX', 'Forester', 'XV / Crosstrek', 'Outback', 'Legacy', 'BRZ'],
      moteurs: ['1.6 Boxer', '2.0 Boxer', '2.5 Boxer', '2.0 D Boxer']
    },
    'MG': {
      voitures: ['MG3', 'MG4', 'MG5', 'ZS', 'HS', 'Marvel R', 'Cyberster'],
      moteurs: ['1.0 / 1.5 Turbo', '1.5 Hybrid+', '1.5 PHEV']
    },

    // ── Premium européens et autres ────────────────────────────
    'Volvo': {
      voitures: ['XC40', 'XC60', 'XC90', 'V40', 'V60', 'V90', 'S60', 'S90', 'V50', 'V70 / XC70', 'S40', 'C30'],
      moteurs: ['T2 / T3 / T4 / T5', 'B3 / B4 / B5 (mild hybrid)', 'D2 / D3', 'D4', 'D5', 'T6 / T8 Recharge']
    },
    'Land Rover': {
      voitures: ['Range Rover Evoque', 'Range Rover Sport', 'Range Rover Velar', 'Range Rover', 'Discovery Sport', 'Discovery', 'Defender', 'Freelander'],
      moteurs: ['2.0 TD4 / eD4', '2.0 SD4', '2.2 TD4 / SD4', '3.0 TDV6 / SDV6', '3.0 D250 / D300', '2.0 Si4 / P250']
    },
    'Jaguar': {
      voitures: ['XE', 'XF', 'XJ', 'F-Pace', 'E-Pace', 'F-Type', 'I-Pace'],
      moteurs: ['2.0 i4D (Ingenium)', '2.2 D', '3.0 V6 D', '2.0 P250 / P300', '3.0 V6 S/C']
    },
    'Tesla': {
      // Diagnostic / activation uniquement : pas de reprogrammation moteur.
      voitures: ['Model 3', 'Model Y', 'Model S', 'Model X']
    },
    'Iveco': {
      utilitaires: ['Daily'],
      moteurs: ['2.3 HPI / Multijet', '3.0 HPI / HPT']
    }
  }
};
