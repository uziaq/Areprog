// Marques, modèles, années et carburants proposés dans les formulaires publics
// (contact, rdv, simulateur, réparation, déblocage). Données uniquement : le
// comportement est dans vehicule-select.js, qui n'affiche que les années et les
// carburants possibles pour le modèle choisi.
//
// Un modèle = une ligne 'Nom|années|carburants' :
//   'Clio|1990-|E D H2020-'
//     1990-      vendu depuis 1990 et toujours en vente
//     2005-2011  vendu de 2005 à 2011 (les immatriculations de l'année
//                suivante sont acceptées par le formulaire)
//     1977-1985+2010-2020   nom repris après une interruption
//   Carburants : E essence (y compris GPL et E85), D diesel, H hybride (légère,
//   pleine ou rechargeable), W électrique. Une lettre seule vaut pour toutes les
//   années du modèle ; suivie d'années, elle a les siennes (H2020-, D2012-2018).
//   Dans le doute, élargir : le formulaire ne doit jamais refuser une vraie
//   voiture. « Autre modèle » reste toujours possible, sans contrainte.
//
// Conventions :
// - clé de `marques` = libellé affiché ET valeur envoyée dans vehicle.brand ;
//   le nom du modèle est envoyé tel quel dans vehicle.model ;
// - libellés en français usuel (« Classe C », « Série 3 ») ; les générations
//   (« Série 3 (E90/E91/E92/E93) », « Mégane 3 », « Classe C (W204) ») sont
//   ajoutées après le nom générique, car la réparation de calculateurs
//   (formulaire /reparation/demande) dépend souvent de la génération ;
// - l'ordre des tableaux est l'ordre affiché (modèles les plus courants
//   d'abord) ; les marques sont triées A→Z par le composant ;
// - `utilitaires` et `moteurs` sont facultatifs ; `moteurs` (par carburant, daté
//   comme les modèles : '1.6 TDI|2009-2021') ne sert qu'aux suggestions du champ
//   Motorisation (saisie libre conservée) ;
// - `autres` (facultatif) borne « Autre modèle » pour une marque qui n'a jamais
//   vendu que certains carburants ou qui est récente ('2008-|W' pour Tesla).
window.AREPROG_VEHICULES = {
  version: '20261225',

  // Ordre du groupe « Les plus fréquentes » en tête de liste.
  populaires: ['Volkswagen', 'Peugeot', 'Renault', 'Audi', 'BMW', 'Mercedes-Benz', 'Citroën', 'Ford', 'Toyota', 'Seat'],

  // Saisies alternatives (minuscules, sans accents) → nom canonique.
  // Sert au pré-remplissage par URL et à reconnaître une saisie libre.
  alias: {
    'vw': 'Volkswagen', 'volkswagen utilitaires': 'Volkswagen', 'volks': 'Volkswagen',
    'mercedes': 'Mercedes-Benz', 'mercedes benz': 'Mercedes-Benz', 'mb': 'Mercedes-Benz', 'benz': 'Mercedes-Benz',
    'ds automobiles': 'DS', 'ssangyong': 'SsangYong (KGM)', 'kgm': 'SsangYong (KGM)', 'rover': 'Rover / MG Rover', 'lynk': 'Lynk & Co', 'lynk and co': 'Lynk & Co', 'alfa': 'Alfa Romeo', 'alfaromeo': 'Alfa Romeo',
    'range rover': 'Land Rover', 'landrover': 'Land Rover', 'mini cooper': 'Mini',
    'seat cupra': 'Cupra', 'mg motor': 'MG', 'citroen ds': 'DS'
  },

  marques: {
    // ── Groupe Volkswagen ──────────────────────────────────────
    'Volkswagen': {
      voitures: [
        'Polo|1975-|E D1986-2020', 'Polo GTI|1995-|E', 'Golf|1974-|E D1976- H2014- W2014-2021', 'Golf SW|1993-|E D H2020-',
        'Golf GTI / R|1976-|E D1996-2004', 'Passat|1973-|E D1978- H2015-', 'Arteon|2017-2024|E D H2020-', 'T-Roc|2017-|E D2017-2025 H2025-',
        'T-Cross|2018-|E D2018-2021', 'Tiguan|2007-|E D H2020-', 'Touareg|2002-|D E H2010-', 'Touran|2003-|E D', 'Sharan|1995-2022|D E',
        'Scirocco|1974-1992+2008-2017|E D2008-2017', 'Up!|2011-2024|E W2013-', 'Taigo|2021-|E', 'ID.3|2020-|W', 'ID.4|2020-|W', 'ID.5|2021-|W', 'ID.7|2023-|W',
        'Tayron|2024-|E D H', 'Beetle / Coccinelle|1945-2019|E D1998-', 'Jetta|1979-1992+2005-2018|E D H2012-2016', 'Eos|2006-2015|E D', 'Bora|1998-2005|E D', 'Lupo|1998-2005|E D', 'Fox|2005-2011|E D',
        'Golf Plus|2004-2014|E D', 'Golf Sportsvan|2014-2020|E D', 'Passat CC|2008-2017|E D', 'Phaeton|2002-2016|D E', 'Corrado|1988-1995|E', 'New Beetle|1998-2011|E D', 'Polo Classic|1981-2002|E D',
        'Tiguan Allspace|2017-2024|E D', 'Vento|1992-1998|E D',
        'ID. Polo|2026-|W', 'ID. Cross|2026-|W'
      ],
      utilitaires: ['Caddy|1982-|D E W2019-2022 H2024-', 'Transporter (T4/T5/T6)|1990-2025|D E W2019-2022', 'Transporter (depuis 2025)|2024-|D H W', 'Multivan|1992-|D E H2021-', 'California|1988-|D E H2024-', 'ID. Buzz|2022-|W', 'Crafter|2006-|D W2018-2022', 'Amarok|2010-2020+2022-|D', 'LT|1975-2006|D E1975-1996', 'Combi (T1/T2/T3)|1950-1992|E D1981-'],
      moteurs: { E: ['1.0 TSI|2014-', '1.5 TSI|2017-', '1.4 TSI|2005-2020', '1.2 TSI|2009-2018', '2.0 TSI|2008-', '1.4 / 1.6 essence|1985-2010', '1.8 T|1997-2010', '2.0 TFSI / FSI|2003-2009'], D: ['2.0 TDI|2003-', '1.6 TDI|2009-2021', '1.9 TDI|1991-2010', '1.4 TDI|1999-2017', '3.0 TDI|2004-', '2.5 TDI|1990-2012', '1.9 D / SDI|1980-2010'], H: ['1.4 / 1.5 eHybrid (GTE)|2014-', '1.0 / 1.5 eTSI|2019-'] }
    },
    'Audi': {
      voitures: [
        'A1|2010-|E D2010-2018', 'A3|1996-|E D H2014-', 'A4|1994-2025|E D H2018-', 'A5|2007-|E D H2019-', 'A6|1994-|D E H2011- W2024-', 'A7|2010-2025|D E H2018-', 'A8|1994-|D1997- E H2012-',
        'Q2|2016-|E D2016-2024', 'Q3|2011-|E D H2019-', 'Q5|2008-|D E H2011-', 'Q7|2005-|D E H2015-', 'Q8|2018-|D E H W2022-2025', 'TT|1998-2023|E D2008-2018',
        'S3|1999-|E', 'S4|1991-1994+1997-2025|E D2019- H2019-', 'S5|2007-|E D2019-2024 H2019-', 'S6 / S7|1994-|E D2019- H2019- W2024-', 'RS3|2011-|E', 'RS4|2000-2001+2005-2008+2012-2015+2017-2025|E', 'RS5|2010-2015+2017-|E H2026-', 'RS6|2002-2004+2008-2010+2013-|E H2019-', 'RS7|2013-2025|E H2019-', 'RS Q3|2013-|E', 'RS Q8|2019-|E H',
        'e-tron|2018-2023|W', 'e-tron GT|2020-|W', 'Q4 e-tron|2021-|W', 'Q6 e-tron|2024-|W',
        'A2|1999-2005|E D', 'A3 Sportback|2004-|E D H2014-', 'A4 Allroad|2009-2025|D E H2019-', 'A6 Allroad|1999-|D E H2019-', 'A3 Cabriolet|2008-2020|E D', 'A5 Sportback|2009-|E D H2019-', 'SQ5|2012-|D E2016- H2019-', 'SQ7 / SQ8|2016-|D E2020- H2018- W2023-', 'R8|2006-2024|E', 'TT RS|2009-2023|E', 'S1|2014-2018|E',
        '80 / 90|1972-1996|E D', '100|1968-1994|E D', 'Cabriolet (80)|1991-2000|E D',
        'SQ2|2018-|E', 'S8|1996-|E H2019-', 'A2 e-tron|2026-|W'
      ],
      moteurs: { E: ['1.0 TFSI|2014-', '1.5 TFSI|2017-', '1.4 TFSI|2007-2020', '2.0 TFSI|2004-', '2.5 TFSI|2009-', '3.0 TFSI|2008-', '1.8 T / TFSI|1994-2018', '1.6 / 2.0 essence|1980-2010'], D: ['2.0 TDI|2003-', '1.6 TDI|2009-2020', '3.0 TDI|2003-', '1.9 TDI|1991-2010', '2.7 TDI|2004-2012', '2.5 TDI|1990-2006'], H: ['40 / 45 TFSI e|2019-', '50 / 55 TFSI e|2019-', '1.4 TFSI e-tron|2014-2019', '2.0 TFSI Hybrid|2011-2016'] }
    },
    'Seat': {
      voitures: [
        'Ibiza|1984-|E D1993-2020', 'Leon|1999-|E D H2020-', 'Leon ST|2013-|E D H2020-', 'Arona|2017-|E D2017-2020', 'Ateca|2016-|E D', 'Tarraco|2018-2024|D E H2020-', 'Alhambra|1996-2022|D E',
        'Altea|2004-2015|E D', 'Toledo|1991-2009+2012-2019|E D', 'Mii|2011-2021|E W2019-2021', 'Exeo|2008-2013|E D', 'Cordoba|1993-2009|E D', 'Leon Cupra|2000-2020|E D2001-2005', 'Ibiza ST|2010-2017|E D', 'Arosa|1997-2004|E D', 'Marbella|1986-1998|E'
      ],
      moteurs: { E: ['1.0 TSI|2015-', '1.5 TSI|2017-', '1.4 TSI|2007-2020', '1.2 TSI|2009-2018', '2.0 TSI|2007-', '1.4 / 1.6 essence|1985-2012', '1.8 T / TSI|1997-2018'], D: ['2.0 TDI|2004-', '1.6 TDI|2009-2021', '1.9 TDI|1991-2011', '1.4 TDI|2001-2018'], H: ['1.4 / 1.5 e-Hybrid|2020-', '1.0 / 1.5 eTSI|2020-'] }
    },
    'Cupra': {
      voitures: ['Formentor|2020-|E D2021- H2021-', 'Leon|2020-|E D2021- H', 'Ateca|2018-|E', 'Born|2021-|W', 'Terramar|2024-|E H', 'Tavascan|2024-|W', 'Raval|2026-|W'],
      moteurs: { E: ['1.5 TSI|2020-', '2.0 TSI'], D: ['2.0 TDI|2020-'], H: ['1.4 / 1.5 e-Hybrid|2020-', '1.5 eTSI|2020-'] },
      autres: '2018-|E D H W'
    },
    'Škoda': {
      voitures: [
        'Fabia|1999-|E D1999-2018', 'Octavia|1996-|E D H2020-', 'Octavia RS|2000-|E D2005- H2020-', 'Superb|2001-|D E H2019-', 'Kamiq|2019-|E D2019-2021', 'Karoq|2017-|E D', 'Kodiaq|2016-|D E H2024-', 'Scala|2019-|E D2019-2021', 'Rapid|2012-2019|E D', 'Yeti|2009-2017|D E', 'Roomster|2006-2015|E D', 'Enyaq|2020-|W',
        'Citigo|2011-2021|E W2019-2021', 'Octavia Combi|1997-|E D H2020-', 'Superb Combi|2009-|D E H2019-', 'Fabia Combi|2000-2022|E D', 'Kodiaq RS|2018-|D2018-2021 E2021-', 'Elroq|2024-|W', 'Epiq|2026-|W', 'Felicia|1994-2001|E D', 'Favorit|1988-1995|E'
      ],
      moteurs: { E: ['1.0 TSI|2015-', '1.5 TSI|2017-', '1.4 TSI|2008-2020', '1.2 TSI|2009-2018', '2.0 TSI|2008-', '1.4 / 1.6 essence|1990-2015', '1.8 T / TSI|1998-2018'], D: ['2.0 TDI|2004-', '1.6 TDI|2009-2021', '1.9 TDI|1996-2011', '1.4 TDI|2000-2018'], H: ['1.4 / 1.5 iV|2019-', '1.0 / 1.5 e-TEC|2020-'] }
    },
    'Porsche': {
      voitures: ['911|1963-|E H2024-', 'Cayenne|2002-|E D2009-2018 H2010- W2025-', 'Macan|2014-|E2014-2025 D2014-2018 W2024-', 'Panamera|2009-|E D2011-2018 H2011-', 'Boxster / Cayman|1996-2025|E', 'Taycan|2019-|W', 'Cayman|2005-2016|E', '718|2016-2025|E', 'Panamera Sport Turismo|2017-2023|E D2017-2018 H', '924 / 944 / 968|1976-1995|E', '928|1977-1995|E'],
      moteurs: { E: ['2.0 Turbo|2014-', '2.9 V6 Biturbo|2016-', '3.0 V6 Turbo|2014-', '4.0 V8|2016-', '3.6 V6|2003-2016', '4.5 / 4.8 V8|2002-2017', '3.4 / 3.6 / 3.8 (911)|1988-2019'], D: ['3.0 V6 TDI|2009-2018', '4.2 V8 TDI|2012-2018'], H: ['E-Hybrid|2013-', 'S Hybrid|2010-2015'] }
    },

    // ── Groupe BMW ─────────────────────────────────────────────
    'BMW': {
      voitures: [
        'Série 1|2004-|E D H2024-', 'Série 2|2013-|E D H2015-', 'Série 3|1975-|E D1985- H2012-', 'Série 4|2013-|E D H2020-', 'Série 5|1972-|E D1983- H2011-', 'Série 6|1976-1989+2003-2023|E D2007- H2020-', 'Série 7|1977-|E D1996- H2009-', 'Série 8|1989-1999+2018-2025|E D2018- H2019-',
        'X1|2009-|E D H2020-', 'X2|2017-|E D H2020-', 'X3|2003-|D E H2019-', 'X4|2014-2025|D E H2020-', 'X5|1999-|D2001- E H2015-', 'X6|2008-|D E H2009-', 'X7|2018-|D E H2020-', 'Z4|2002-2016+2018-2026|E',
        'M2|2015-|E', 'M3|1986-|E', 'M4|2014-|E', 'M5|1984-|E H2024-', 'M6 / M8|1983-1989+2005-2025|E', 'i3|2013-2022+2026-|W H2013-2018', 'i4|2021-|W', 'i5|2023-|W', 'i7|2022-|W', 'iX / iX1 / iX3|2020-|W', 'iX2|2023-|W', 'XM|2022-|H',
        'Série 1 (E81/E87)|2004-2013|E D', 'Série 3 (E46)|1998-2007|E D', 'Série 3 (E90/E91/E92/E93)|2004-2013|E D', 'Série 3 (F30/F31)|2011-2019|E D H2012-', 'Série 3 (G20/G21)|2018-|E D H2019-', 'Série 5 (E60/E61)|2003-2010|D E', 'Série 5 (F10/F11)|2009-2017|D E H2011-', 'Série 5 (G30/G31)|2016-2024|D E H2017-',
        'X1 (E84)|2009-2015|D E', 'X3 (E83)|2003-2010|D E', 'X3 (F25)|2010-2017|D E', 'X5 (E53)|1999-2006|D2001- E', 'X5 (E70)|2006-2013|D E', 'X5 (F15)|2013-2018|D E H2015-', 'X6 (E71)|2008-2014|D E H2009-',
        'Z3|1995-2002|E', 'Série 2 Active / Gran Tourer|2014-|E D H2015-', 'i8|2014-2020|H', 'M135i / M140i|2012-|E', 'X5 M / X6 M|2009-|E H2023-'
      ],
      moteurs: { E: ['118i / 120i|2004-', '320i / 330i', '340i / M340i|2015-', '316i / 318i|1983-', '520i / 530i'], D: ['318d / 320d|1998-', '116d / 118d / 120d|2004-', '520d / 530d|1998-', '330d / 335d|1999-', '25d / 30d / 40d (X)|2001-', '318 tds / 325 tds|1991-2000'], H: ['225e / 330e / 530e|2015-', '25e / 30e / 50e (X)|2019-'] }
    },
    'Mini': {
      voitures: [
        'Cooper / One (3 portes)|2001-|E D2003-2021 W2019-', 'Cooper 5 portes|2014-|E D2014-2021', 'Cooper S / SD / SE|2001-|E D2010-2021 W2019-', 'Clubman|2007-2024|E D', 'Countryman|2010-|E D H2017- W2023-', 'Cabriolet|2004-|E D2010-2018 W2023-2024', 'Paceman|2012-2016|E D', 'John Cooper Works|2006-|E W2024-',
        'Cooper (R50/R53)|2001-2006|E D2003-', 'Cooper (R56)|2006-2014|E D', 'Cooper (F56)|2013-2024|E D W2019-', 'Clubman (R55)|2007-2014|E D', 'Countryman (R60)|2010-2016|E D', 'Coupé / Roadster|2011-2015|E D', 'Aceman|2024-|W', 'Mini (avant 2001)|1959-2000|E'
      ],
      moteurs: { E: ['1.5 (Cooper)|2014-', '2.0 (Cooper S)|2014-', '1.6 (Cooper / Cooper S)|2001-2016'], D: ['1.5 D / 2.0 D (Cooper D / SD)|2011-', '1.6 D (Cooper D)|2007-2016', '1.4 D (One D)|2003-2010'], H: ['1.5 (Cooper S E ALL4)|2017-'] }
    },

    // ── Mercedes ───────────────────────────────────────────────
    'Mercedes-Benz': {
      voitures: [
        'Classe A|1997-|E D H2019-', 'Classe B|2005-|E D W2014-2018 H2019-', 'Classe C|1993-|D E H2014- W2026-', 'Classe E|1984-|D E H2012-', 'Classe S|1972-|D E H2009-', 'CLA|2013-|E D H2019- W2025-', 'CLS|2004-2023|D E H2018-', 'GLA|2013-|E D H2020-', 'GLB|2019-|E D H2023- W2025-', 'GLC|2015-|D E H2016- W2025-', 'GLE / ML|1997-|D E H2015-', 'GLS / GL|2006-|D E H2019-', 'Classe G|1979-|D E H2024- W2024-',
        'SLK / SLC|1996-2020|E D2011-2018', 'AMG GT|2014-|E H2021- W2026-', 'EQA / EQB / EQC|2019-|W', 'GLK|2008-2015|D E',
        'Classe A (W168)|1997-2004|E D', 'Classe A (W169)|2004-2012|E D', 'Classe A (W176)|2012-2018|E D', 'Classe B (W245)|2005-2011|E D', 'Classe C (W203)|2000-2007|D E', 'Classe C (W204)|2007-2015|D E', 'Classe C (W205)|2014-2023|D E H', 'Classe E (W211)|2002-2009|D E', 'Classe E (W212)|2009-2016|D E H2012-', 'Classe E (W213)|2016-2023|D E H',
        'Classe M (W163)|1997-2005|D E', 'ML (W164)|2005-2011|D E', 'GL (X164)|2006-2012|D E', 'Classe R|2005-2013|D E', 'CLK|1997-2010|E D', 'CLC|2008-2011|E D', 'SL|1954-|E H2022-', 'Vaneo|2001-2005|D E', 'EQE / EQS|2021-|W', '190|1982-1993|E D', 'CL|1992-2014|E'
      ],
      utilitaires: ['Citan|2012-|D E W2022-', 'Vito|1996-|D E1996-2014 W2010-', 'Classe V|1996-2003+2014-|D E W2020-', 'Viano|2003-2014|D E', 'Sprinter|1995-|D E1995-2018 W2019-', 'Classe X|2017-2020|D', 'Classe T|2022-|D E W'],
      moteurs: { E: ['A 180 / A 200 / A 250|2004-', 'C 200 / C 300|1993-', '1.3 / 1.5 / 2.0 essence|2012-', 'C 180 / C 200 Kompressor|1995-2014'], D: ['180d / 200d / 220d|2014-', '250d / 300d / 350d|2014-', '180 / 200 / 220 CDI|1997-2016', '300 / 320 / 350 CDI|1999-2016', '200 D / 250 D / 300 D|1970-1999'], H: ['250 e / 300 e|2018-', '300 de|2018-', '350 e / 500 e|2014-2019', '300 BlueTEC Hybrid|2012-2019', '400 Hybrid|2009-2016'] }
    },
    'Smart': {
      voitures: ['Fortwo|1998-2024|E1998-2020 D1999-2014 W2009-', 'Forfour|2004-2006+2014-2022|E2004-2020 D2004-2006 W2016-', '#1|2022-|W', '#3|2023-|W', '#5|2024-|W', 'Fortwo (450)|1998-2007|E D1999-', 'Fortwo (451)|2007-2014|E D W2009-', 'Fortwo (453)|2014-2024|E2014-2020 W2016-', 'Roadster|2003-2006|E'],
      moteurs: { E: ['0.9 Turbo|2014-2024', '1.0|2004-2024', '0.6 / 0.7 Turbo|1998-2007'], D: ['0.8 cdi|1999-2014'] },
      autres: '1998-|E D H W'
    },

    // ── Stellantis ─────────────────────────────────────────────
    'Peugeot': {
      voitures: [
        '208|2012-|E D2012-2024 W2019- H2023-', '2008|2013-|E D2013-2024 W2019- H2023-', '308|2007-|E D H2021- W2023-', '308 SW|2008-|E D H2021- W2023-', '3008|2008-|E2008-2024 D2008-2024 H2011- W2023-', '5008|2009-|E2009-2024 D2009-2024 H2023- W2024-', '408|2022-|E H W2024-', '508|2010-2025|D E H2011-', '108|2014-2021|E', '107|2005-2014|E D2005-2010',
        '206|1998-2012|E D', '207|2006-2014|E D', '307|2001-2009|E D', '407|2004-2011|D E', '607|1999-2010|D E', '807|2002-2014|D E', 'RCZ|2010-2015|E D', '4007|2007-2012|D', '106|1991-2004|E D W1995-2003', '306|1993-2002|E D', '406|1995-2005|D E', '1007|2005-2009|E D', '4008|2012-2017|D E', 'iOn|2010-2020|W', 'e-208 / e-2008|2019-|W', '207 CC / 307 CC / 308 CC|2003-2015|E D2005-', '206 CC|2000-2007|E D',
        '205|1983-1998|E D', '301|2012-2020|D E', '405|1987-1997|E D', '605|1989-1999|D E', '806|1994-2002|D E', '309|1985-1993|E D'
      ],
      utilitaires: ['Partner|1996-|D E W1998-2005+2013-', 'Rifter|2018-|D E W2021-', 'Bipper|2007-2018|D E', 'Expert|1995-|D E1995-2011 W2020-', 'Traveller|2016-|D W2020-', 'Boxer|1994-|D E1994-2006 W2020-'],
      moteurs: { E: ['1.2 PureTech|2012-', '1.6 PureTech / THP|2006-', '1.6 VTi|2007-2018', '1.0 / 1.2 VTi|2012-2019', '1.4 / 1.6 essence|1980-2016', '2.0 16V|1990-2011'], D: ['1.5 BlueHDi|2017-', '1.6 BlueHDi / HDi|2004-2019', '2.0 BlueHDi / HDi|1998-', '2.2 HDi|2000-', '1.4 HDi|2001-2015', '1.9 D / TD|1980-2006'], H: ['1.2 Hybrid|2023-', '1.6 Hybrid / Plug-in|2019-', '2.0 HYbrid4 (diesel)|2011-2016'] }
    },
    'Citroën': {
      voitures: [
        'C1|2005-2021|E D2005-2010', 'C2|2003-2009|E D', 'C3|2002-|E D2002-2024 H2024- W2024-', 'C3 Aircross|2017-|E D2017-2024 H2024- W2024-', 'C3 Picasso|2009-2017|E D', 'C4|2004-|E D H2023- W2020-', 'C4 Cactus|2014-2020|E D', 'C4 Picasso / SpaceTourer|2006-2022|D E', 'C5|2000-2017|D E', 'C5 Aircross|2018-|D2018-2025 E2018-2025 H2019- W2025-', 'C5 X|2021-2025|E H', 'C-Elysée|2012-2021|D E', 'C8|2002-2014|D E', 'Xsara Picasso|1999-2012|D E', 'Berlingo|1996-|D E W1998-2005+2013-',
        'DS3 (avant 2016)|2009-2016|E D', 'DS4 (avant 2016)|2010-2016|D E', 'DS5 (avant 2016)|2011-2016|D E H', 'Saxo|1996-2004|E D W1996-2003', 'Xsara|1997-2006|E D', 'C3 Pluriel|2003-2010|E D', 'C4 Aircross|2012-2017|D E', 'C4 X|2022-|E D H2024- W', 'C6|2005-2012|D E', 'C-Crosser|2007-2012|D E', 'C-Zero|2010-2020|W', 'ë-C4|2020-|W', 'Ami|1961-1979+2020-|E1961-1979 W2020-',
        'AX|1986-1998|E D', 'BX|1982-1994|E D', 'ZX|1991-1998|E D', 'Xantia|1993-2002|E D', 'XM|1989-2000|E D', 'Evasion|1994-2002|D E'
      ],
      utilitaires: ['Berlingo Van|1996-|D E W1998-2005+2013-', 'Nemo|2007-2017|D E', 'Jumpy|1994-|D E1994-2011 W2020-', 'SpaceTourer|2016-|D W2020-', 'Jumper|1994-|D E1994-2006 W2020-', 'C15|1984-2006|D E'],
      moteurs: { E: ['1.2 PureTech|2012-', '1.6 THP|2008-2019', '1.6 VTi|2008-2019', '1.0 / 1.2 VTi|2012-2019', '1.1 / 1.4 / 1.6 essence|1980-2016', '2.0 16V|1990-2011'], D: ['1.5 BlueHDi|2017-', '1.6 BlueHDi / HDi|2004-2019', '2.0 BlueHDi / HDi|1998-', '2.2 HDi|2000-', '1.4 HDi|2001-2015', '1.9 D / TD|1980-2006'], H: ['1.2 Hybrid|2023-', '1.6 Plug-in|2019-'] }
    },
    'DS': {
      voitures: ['DS 3 / DS 3 Crossback|2009-|E D H2023- W2019-', 'DS 4|2010-2018+2021-|E D H2021-', 'DS 5|2011-2018|D E H', 'DS 7|2017-|D E2017-2024 H2019-', 'DS 9|2020-2025|E H', 'DS 3 (2010-2016)|2009-2019|E D', 'DS 4 (2011-2018)|2010-2018|D E', 'DS 5 (2011-2018)|2011-2018|D E H', 'DS 4 Crossback|2015-2018|D E', 'N°4|2025-|H W', 'N°8|2025-|W', 'N°7|2026-|H W'],
      moteurs: { E: ['1.2 PureTech|2012-', '1.6 PureTech|2016-', '1.6 THP|2009-2018', '1.6 VTi|2009-2016'], D: ['1.5 BlueHDi|2017-', '2.0 BlueHDi|2013-', '1.6 HDi / BlueHDi|2009-2019', '2.0 HDi|2010-2016'], H: ['E-Tense 225 / 300 / 360|2019-', '1.2 Hybrid|2023-', 'Hybrid4 (diesel)|2011-2018'] },
      autres: '2009-|E D H W'
    },
    'Opel': {
      voitures: [
        'Corsa|1982-|E D H2023- W2019-', 'Astra|1991-|E D H2021- W2023-', 'Insignia|2008-2022|D E', 'Mokka|2012-|E D2012-2024 H2024- W2020-', 'Crossland|2017-2024|E D', 'Grandland|2017-|E D2017-2024 H2019- W2024-', 'Zafira|1999-|D E1999-2019 W2020-', 'Meriva|2003-2017|E D', 'Adam|2012-2019|E', 'Karl|2015-2019|E', 'Vectra|1988-2009|E D', 'Agila|2000-2014|E D',
        'Corsa C|2000-2006|E D', 'Corsa D|2006-2014|E D', 'Corsa E|2014-2019|E D', 'Astra H|2004-2010|E D', 'Astra J|2009-2018|E D', 'Astra K|2015-2021|E D', 'Zafira B|2005-2014|D E', 'Zafira Tourer|2011-2019|D E', 'Meriva B|2010-2017|E D', 'Tigra|1994-2001+2004-2009|E D2004-', 'Signum|2003-2008|D E', 'Antara|2006-2015|D E', 'Cascada|2013-2019|E D', 'Ampera|2011-2015|H', 'Frontera|1991-2004+2024-|E1991-2004 D1991-2004 H2024- W2024-', 'Omega|1986-2003|E D', 'Calibra|1989-1997|E',
        'Kadett|1973-1993|E D', 'Ampera-e|2016-2020|W'
      ],
      utilitaires: ['Combo|1993-|D E W2021-', 'Vivaro|2001-|D E2001-2012 W2020-', 'Movano|1998-|D W2021-'],
      moteurs: { E: ['1.2 Turbo|2017-', '1.4 Turbo|2009-2021', '1.0 Turbo|2014-2021', '1.6 Turbo|2006-2022', '1.2 / 1.4 / 1.6 essence|1980-2020'], D: ['1.5 Diesel|2018-', '1.6 CDTI|2012-2021', '1.7 CDTI|2003-2015', '1.3 CDTI|2003-2019', '2.0 CDTI|2006-2022', '1.9 CDTI|2004-2012', '1.7 / 2.0 / 2.2 DTI|1997-2006'], H: ['1.2 Hybrid|2023-', '1.6 Plug-in|2019-'] }
    },
    'Fiat': {
      voitures: [
        '500|1957-1975+2007-|E1957-2024 D2007-2018 H2020- W2020-', '500X|2014-2024|E D H2022-', '500L|2012-2022|E D', 'Panda|1980-|E D2003-2019 H2020-', 'Grande Panda|2024-|E H W', 'Tipo|1988-1995+2015-|E D H2021-', 'Punto / Grande Punto|1993-2018|E D', 'Bravo|1995-2001+2007-2014|E D', 'Qubo|2008-2020|D E', 'Doblò|2000-|D E W2021-', 'Freemont|2011-2016|D E', '600|1955-1969+2005-2010+2023-|E H2023- W2023-', '124 Spider|1966-1985+2016-2020|E',
        'Grande Punto|2005-2012|E D', 'Punto Evo|2009-2012|E D', 'Stilo|2001-2008|E D', 'Croma|1985-1996+2005-2011|D E', 'Idea|2003-2012|E D', 'Sedici|2005-2014|E D', 'Multipla|1998-2010|E D', 'Seicento|1998-2010|E', 'Ulysse|1994-2011+2021-|D E1994-2011 W2021-', 'Linea|2007-2015|E D', 'Fiorino Qubo|2007-2020|D E', '500C|2009-|E2009-2024 D2009-2018 H2020- W2020-',
        'Uno|1983-1995|E D', 'Cinquecento|1991-1998|E', 'Marea|1996-2003|E D', 'Barchetta|1995-2005|E', 'Coupé|1993-2000|E', 'Topolino|2023-|W'
      ],
      utilitaires: ['Fiorino|1977-|D E', 'Doblò Cargo|2000-|D E W2021-', 'Scudo|1995-2016+2021-|D E1995-2006 W2021-', 'Talento|1989-1994+2016-2021|D', 'Ducato|1981-|D E1981-2020 W2020-', 'Fullback|2016-2020|D'],
      moteurs: { E: ['1.2|1993-2021', '0.9 TwinAir|2010-2022', '1.0 FireFly|2018-', '1.4 T-Jet / MultiAir|2007-2020', '1.1 / 1.4 / 1.6 essence|1980-2020'], D: ['1.3 MultiJet|2003-', '1.6 MultiJet|2008-', '2.0 MultiJet|2008-2021', '2.3 MultiJet|2002-2022', '1.9 JTD|1998-2011'], H: ['1.0 Hybrid|2020-', '1.2 / 1.5 Hybrid|2022-'] }
    },
    'Abarth': {
      voitures: ['500 / 595 / 695|2008-|E2008-2024 W2023-', 'Grande Punto / Punto Evo|2007-2014|E', '124 Spider|2016-2020|E', '600e|2024-|W'],
      moteurs: { E: ['1.4 T-Jet'] },
      autres: '2007-|E W'
    },
    'Alfa Romeo': {
      voitures: [
        'Giulietta|1977-1985+2010-2021|E D2010-2021', 'Giulia|1962-1978+2016-|E D2016-', 'Stelvio|2016-|D E', 'MiTo|2008-2019|E D', 'Tonale|2022-|H D E', 'Junior|2024-|H W', '147|2000-2010|E D', '156|1997-2007|E D', '159|2005-2012|D E', 'GT|2003-2010|D E', 'Brera|2005-2011|D E', '166|1998-2007|D E', 'Spider|1966-1994+1995-2010|E D2006-2010', 'GTV|1974-1987+1994-2005|E', '4C|2013-2020|E', '8C|2007-2010|E',
        '145 / 146|1994-2001|E D', '155|1992-1998|E D', '164|1987-1998|E D'
      ],
      moteurs: { E: ['1.4 TB / MultiAir|2007-2021', '2.0 Turbo|2016-', '1.75 TBi|2009-2021', '2.9 V6|2016-', '1.6 / 1.8 / 2.0 Twin Spark|1987-2010'], D: ['1.6 JTDm|2007-', '2.2 JTDm|2016-', '2.0 JTDm|2009-2020', '1.9 JTDm|1997-2012', '2.4 JTDm|1997-2012'], H: ['1.5 Hybrid|2022-', '1.3 Plug-in Q4|2022-', '1.2 Hybrid|2024-'] }
    },
    'Jeep': {
      voitures: ['Renegade|2014-|E D2014-2022 H2020-', 'Compass|2006-|E D2006-2022 H2020- W2025-', 'Avenger|2022-|E2023- H2024- W', 'Cherokee|1984-2020|D E', 'Grand Cherokee|1992-|D1992-2022 E H2021-', 'Wrangler|1987-|E D2007-2021 H2020-', 'Patriot|2006-2016|D E', 'Commander|2005-2010|D E', 'Gladiator|2019-2024|D E'],
      moteurs: { E: ['1.0 T3|2018-', '1.3 T4|2018-', '1.4 MultiAir|2014-2020', '4.0|1986-2006'], D: ['1.6 MultiJet|2014-2023', '2.0 MultiJet|2013-2022', '2.2 MultiJet|2015-2021', '3.0 CRD|2005-2022', '2.5 / 2.8 CRD|2001-2018'], H: ['1.3 4xe|2020-', '2.0 4xe|2020-', '1.2 / 1.5 e-Hybrid|2022-'] }
    },

    // ── Renault, Dacia, Alpine, Nissan ─────────────────────────
    'Renault': {
      voitures: [
        'Clio|1990-|E D1990-2025 H2020-', 'Clio RS|1998-2019|E', 'Captur|2013-|E D2013-2023 H2020-', 'Mégane|1995-2024|E D H2016- W2022-', 'Mégane RS|2004-2023|E D2006-2009', 'Scénic / Grand Scénic|1996-|D1996-2022 E1996-2022 H2016-2019 W2023-', 'Kadjar|2015-2022|D E', 'Austral|2022-|E H', 'Arkana|2020-|E H', 'Koleos|2008-2016+2017-2024|D E', 'Rafale|2024-|H', 'Talisman|2015-2022|D E', 'Laguna|1993-2015|D E', 'Espace|1984-|D1984-2023 E1984-2021 H2023-', 'Twingo|1992-|E1992-2024 D2007-2014 W2020-', 'Modus|2004-2012|E D', 'Fluence|2009-2016|D E W2011-2014', 'Kangoo|1997-|D E W1999-2006+2011-', 'Zoé|2012-2024|W',
        'Clio 1|1990-1998|E D', 'Clio 2|1998-2012|E D', 'Clio 3|2005-2014|E D', 'Clio 4|2012-2020|E D', 'Clio 5|2019-|E D H2020-', 'Mégane 1|1995-2003|E D', 'Mégane 2|2002-2010|E D', 'Mégane 3|2008-2016|E D', 'Mégane 4|2015-2024|E D H2016-', 'Scénic 2|2003-2009|D E', 'Scénic 3|2009-2016|D E', 'Scénic 4|2016-2023|D E H2016-2019', 'Laguna 2|2000-2007|D E', 'Laguna 3|2007-2015|D E',
        'Vel Satis|2001-2009|D E', 'Safrane|1992-2000|E D', 'Latitude|2010-2015|D E', 'Wind|2010-2013|E', 'Twizy|2011-2023|W', 'Mégane E-Tech|2022-|W', 'Scénic E-Tech|2023-|W', 'Symbioz|2024-|E H', 'R5 E-Tech|2024-|W', 'R4 E-Tech|2025-|W', 'Avantime|2001-2003|E D',
        'R5 / Super 5|1972-1996|E D', 'R19|1988-2000|E D', 'R21|1986-1995|E D', 'R25|1984-1992|E D'
      ],
      utilitaires: ['Kangoo Express / Van|1997-|D E W1999-2006+2011-', 'Trafic|1980-|D E1980-2011 W2023-', 'Master|1980-|D E1980-2002 W2017-', 'Express|1985-2000+2021-|D E'],
      moteurs: { E: ['0.9 / 1.0 TCe|2012-', '1.3 TCe|2018-', '1.2 TCe|2007-2019', '1.6 TCe|2013-2019', '1.8 TCe (RS)|2017-2023', '1.2 16V|2000-2018', '1.4 / 1.6 16V|1998-2016', '2.0 16V|1990-2017'], D: ['1.5 dCi / Blue dCi|2001-', '1.6 dCi|2011-2021', '1.7 / 2.0 Blue dCi|2018-', '2.0 dCi|2005-2019', '2.3 dCi|2010-', '1.9 dCi|1999-2012', '1.9 D / dTi|1984-2003'], H: ['1.6 / 1.8 E-Tech|2020-', '1.2 E-Tech|2022-'] }
    },
    'Dacia': {
      voitures: ['Sandero|2008-|E D2008-2020', 'Sandero Stepway|2009-|E D2009-2020', 'Duster|2010-|D2010-2024 E H2024-', 'Logan|2004-|E D2004-2020', 'Logan MCV|2006-2021|E D', 'Jogger|2021-|E H2022-', 'Lodgy|2012-2022|D E', 'Dokker|2012-2021|D E', 'Bigster|2025-|E H', 'Spring|2020-|W', 'Logan (1re génération)|2004-2012|E D', 'Sandero (1re génération)|2008-2012|E D', 'Duster (1re génération)|2010-2018|D E', 'Striker|2026-|E H'],
      utilitaires: ['Dokker Van|2012-2021|D E', 'Duster Commerciale|2010-|D2010-2024 E H2024-'],
      moteurs: { E: ['1.0 SCe / TCe|2016-', '1.3 TCe|2018-', '1.2 TCe|2012-2019', '1.6 SCe|2015-2021', '1.2 / 1.4 / 1.6 essence|2004-2017'], D: ['1.5 dCi / Blue dCi|2005-'], H: ['Hybrid 140 / 155|2022-', '1.2 mild hybrid|2024-'] },
      autres: '2004-|E D H W'
    },
    'Alpine': {
      voitures: ['A110|1961-1977+2017-|E', 'A290|2024-|W', 'A390|2025-|W', 'A310 / GTA / A610|1971-1995|E'],
      moteurs: { E: ['1.8 Turbo|2017-'] },
      autres: '1955-|E W'
    },
    'Nissan': {
      voitures: [
        'Micra|1982-2023+2025-|E1982-2023 D1998-2010+2016-2020 W2025-', 'Note|2005-2017|E D', 'Juke|2010-|E D2010-2019 H2022-', 'Qashqai|2006-|E D2006-2022 H2021-', 'X-Trail|2001-|D2001-2022 E H2022-', 'Pulsar|2014-2018|E D', 'Leaf|2010-|W', 'Ariya|2022-|W', '370Z|2009-2021|E', '350Z|2002-2009|E', 'Pathfinder|1986-2015|D E', 'Primera|1990-2008|E D', 'Almera|1995-2007|E D', 'Almera Tino|2000-2006|E D', 'Murano|2003-2015|E D2010-', 'Cube|2009-2012|E D', 'Terrano|1986-2006|D E', 'Patrol|1980-2013|D E', 'GT-R|2008-2022|E',
        'Juke (1re génération)|2010-2019|E D', 'Qashqai (J10)|2006-2014|E D', 'Qashqai (J11)|2013-2021|E D', 'Townstar|2021-|E W',
        'Pixo|2009-2013|E', '200SX / Silvia|1988-2002|E', 'Serena|1992-2001|E D'
      ],
      utilitaires: ['NV200 / Townstar|2009-|D2009-2020 E W2014-', 'NV300 / Primastar|2002-|D E2002-2011', 'NV400 / Interstar|2002-|D W2023-', 'Navara|1986-2022|D', 'Kubistar|2003-2010|D E', 'NV250|2019-2021|D', 'Cabstar / NT400|1982-2019|D'],
      moteurs: { E: ['1.3 DIG-T|2018-', '1.0 IG-T / DIG-T|2017-', '1.2 DIG-T|2013-2019', '1.2 / 1.4 / 1.6 essence|1988-2020'], D: ['1.5 dCi|2003-', '1.6 dCi|2011-2020', '2.0 dCi|2006-2020', '2.3 dCi|2010-', '2.5 dCi|2002-2016', '2.2 dCi / Di|1998-2011'], H: ['e-Power|2022-', '1.3 mild hybrid|2021-', '1.6 Hybrid|2022-'] }
    },

    // ── Ford ───────────────────────────────────────────────────
    'Ford': {
      voitures: [
        'Fiesta|1976-2023|E D1983-2022 H2020-', 'Fiesta ST|2004-2023|E', 'Focus|1998-2025|E D H2020- W2013-2018', 'Focus ST / RS|2002-2025|E D2014-', 'Puma|1997-2002+2019-|E D2020-2022 H2019- W2024-', 'Kuga|2008-|D2008-2024 E H2019-', 'Mondeo|1993-2022|D E H2014-', 'S-Max|2006-2023|D E H2021-', 'Galaxy|1995-2023|D E H2021-', 'C-Max|2003-2019|D E', 'B-Max|2012-2017|E D', 'EcoSport|2013-2022|E D', 'Ka|1996-2016|E D2008-2016', 'Mustang|1964-|E', 'Mustang Mach-E|2020-|W', 'Capri|1969-1987+2024-|E1969-1987 W2024-', 'Fusion|2002-2012|E D', 'Edge|2016-2021|D', 'Explorer|1990-2010+2019-|E1990-2010 H2019- W2024-', 'Ka+|2016-2020|E D2018-', 'Grand C-Max|2010-2019|D E', 'Focus C-Max|2003-2007|D E',
        'Kuga (1re génération)|2008-2012|D E', 'Mondeo (Mk3/Mk4)|2000-2014|D E', 'Fiesta (Mk6/Mk7)|2002-2017|E D', 'Tourneo Connect|2002-|D E H2024-', 'Tourneo Courier|2014-|E D W2024-', 'Escort|1968-2000|E D', 'Maverick|1993-2008|E D', 'Cougar|1998-2002|E', 'StreetKa / SportKa|2003-2006|E'
      ],
      utilitaires: ['Transit Courier|2014-|D E W2024-', 'Transit Connect|2002-|D E H2024-', 'Transit Custom / Tourneo Custom|2012-|D H2019- W2023-', 'Transit|1965-|D E H2019- W2021-', 'Ranger|1998-|D E2022- H2025-', 'F-150|1975-|E D2018-2021 H2020- W2022-'],
      moteurs: { E: ['1.0 EcoBoost|2012-', '1.5 EcoBoost|2014-', '2.0 / 2.3 EcoBoost|2010-', '1.6 EcoBoost|2010-2018', '1.25 / 1.4 / 1.6 essence|1980-2018'], D: ['1.5 TDCi / EcoBlue|2012-', '1.6 TDCi|2003-2018', '2.0 TDCi / EcoBlue|2000-', '2.2 TDCi|2004-2022', '3.2 TDCi|2006-2022', '1.4 TDCi|2001-2013', '1.8 TDCi / TDdi|1998-2013'], H: ['1.0 EcoBoost mHEV|2019-', '2.5 FHEV / PHEV|2019-'] }
    },

    // ── Japonaises, coréennes, chinoises ───────────────────────
    'Toyota': {
      voitures: [
        'Yaris|1999-|E D2001-2017 H2012-', 'Yaris Cross|2020-|H E', 'Aygo / Aygo X|2005-|E D2005-2010 H2025-', 'Corolla|1966-|E D1984-2018 H2018-', 'Auris|2006-2019|E D H2010-', 'C-HR|2016-|E2016-2021 H W2025-', 'RAV4|1994-|E1994-2020 D2001-2018 H2015-', 'Prius|1997-|H', 'Verso|2009-2018|D E', 'Camry|1982-2004+2018-2024|E1982-2004 H2018-', 'Land Cruiser|1951-|D E H2025-', 'GR Yaris|2020-|E', 'GT86 / GR86|2012-2024|E', 'Supra|1978-2002+2019-2026|E', 'Avensis|1997-2018|D E', 'Corolla Verso|2001-2009|D E', 'Urban Cruiser|2008-2014+2025-|E D W2025-', 'iQ|2008-2015|E D', 'Highlander|2020-|H', 'Yaris (avant 2011)|1999-2011|E D2001-', 'Auris Touring Sports|2013-2019|E D H', 'Corolla Touring Sports|2018-|H E', 'bZ4X|2022-|W', 'Celica|1970-2006|E', 'MR2|1984-2007|E', 'Previa|1990-2006|E D',
        'Starlet|1978-1999|E D', 'Carina|1970-1998|E D'
      ],
      utilitaires: ['Proace City|2019-|D E W2021-', 'Proace|2013-|D W2020-', 'Hilux|1968-|D E1968-2005 H2024- W2025-', 'Hiace|1967-2012|D E'],
      moteurs: { E: ['1.0 VVT-i|1998-', '1.2 T|2015-2023', '1.3 / 1.5 / 1.6 VVT-i|1997-'], D: ['1.4 D-4D|2001-2020', '2.0 D-4D|1999-', '1.6 D-4D|2012-2021', '2.2 D-4D|2005-2018', '2.4 / 2.8 D-4D|2015-', '2.5 / 3.0 D-4D|2000-2017'], H: ['1.5 Hybrid|1997-', '1.8 Hybrid|2009-', '2.0 Hybrid|2018-', '2.5 Hybrid|2012-'] }
    },
    'Lexus': {
      voitures: ['CT|2010-2022|H', 'IS|1999-|E D2005-2013 H2013-', 'ES|2018-|H W2026-', 'GS|1993-2020|E H2006-', 'UX|2018-|H W2020-', 'NX|2014-|H E', 'RX|1998-|E1998-2020 H2005-', 'LBX|2023-|H', 'LS|1989-|E H2007-', 'LC|2017-|E H', 'RC|2014-|E H', 'RZ|2022-|W'],
      moteurs: { E: ['2.0 Turbo|2014-', '3.5 V6|2005-', '5.0 V8|2007-', '2.5 V6|2005-2015'], D: ['2.2 D-4D (IS)|2005-2013'], H: ['1.8 Hybrid|2010-2022', '2.5 Hybrid|2012-', '3.5 V6 Hybrid|2006-'] }
    },
    'Honda': {
      voitures: ['Jazz|2001-|E2001-2020 H2010-', 'Civic|1972-|E D2002-2021 H2002-2011+2021-', 'Civic Type R|1997-|E', 'HR-V|1998-2006+2015-|E1998-2006+2015-2021 D2015-2020 H2021-', 'CR-V|1995-|E1995-2023 D2004-2018 H2018-', 'ZR-V|2022-|H', 'Accord|1976-2015|E D2003-', 'FR-V|2004-2009|D E', 'Insight|1999-2006+2009-2014|H', 'CR-Z|2010-2016|H', 'Civic (2006-2011)|2005-2012|E D H', 'e|2020-2024|W', 'e:Ny1|2023-|W', 'S2000|1999-2009|E', 'Prelude|1978-2001+2025-|E1978-2001 H2025-', 'Stream|2000-2006|E'],
      moteurs: { E: ['1.5 VTEC Turbo|2017-', '1.0 VTEC Turbo|2017-2022', '2.0 VTEC Turbo (Type R)|2015-', '1.4 / 1.8 / 2.0 i-VTEC|2000-2022', '1.4 / 1.6 / 2.0 VTEC|1988-2006'], D: ['1.6 i-DTEC|2012-2021', '2.2 i-CTDi / i-DTEC|2003-2016'], H: ['1.5 / 2.0 Hybrid|2018-', '1.3 / 1.5 IMA|1999-2016'] }
    },
    'Mazda': {
      voitures: ['Mazda2|2002-|E D2003-2018 H2021-', 'Mazda3|2003-|E D2003-2021 H2019-', 'Mazda6|2002-2023|D2002-2021 E', 'CX-3|2015-2022|E D2015-2020', 'CX-30|2019-|E D2019-2021 H', 'CX-5|2011-|D2011-2025 E H2025-', 'CX-60|2022-|H D', 'CX-80|2024-|H D', 'MX-5|1989-|E', 'Mazda5|2005-2016|D E', 'CX-7|2006-2013|E D2009-', 'CX-9|2006-2015|E', 'RX-8|2003-2012|E', 'MX-30|2020-2025|W H2023-', 'Mazda6 (2002-2008)|2002-2008|D E', '6e|2025-|W', '323|1977-2004|E D', '626|1978-2002|E D', 'Premacy|1999-2005|E D', 'MPV|1989-2006|D E', 'CX-6e|2026-|W', 'Demio|1996-2003|E D'],
      utilitaires: ['BT-50|2006-2015|D'],
      moteurs: { E: ['2.0 Skyactiv-G / X|2012-', '1.5 Skyactiv-G|2013-', '2.5 Skyactiv-G|2012-', '1.3 / 1.6 / 1.8 / 2.0 essence|1980-2015'], D: ['2.2 Skyactiv-D / MZR-CD|2008-', '1.5 / 1.8 Skyactiv-D|2014-2023', '3.3 e-Skyactiv D|2022-', '1.6 MZ-CD|2003-2015', '2.0 MZR-CD|2002-2011'], H: ['1.5 Hybrid|2021-', '2.5 e-Skyactiv PHEV|2022-'] }
    },
    'Mitsubishi': {
      voitures: ['Space Star|1998-2005+2012-|E D2000-2005', 'Colt|1978-2013+2023-|E D2004-2010 H2023-', 'ASX|2010-|E D2010-2018 H2023-', 'Eclipse Cross|2017-|E2017-2021 D2018-2020 H2020- W2025-', 'Outlander|2003-|E2003-2021 D2006-2019 H2013-', 'Pajero|1982-2020|D E', 'Lancer|1973-2017|E D2008-', 'Grandis|2003-2011+2025-|E D2005-2011 H2025-', 'Outlander PHEV|2013-|H', 'i-MiEV|2010-2018|W', 'Carisma|1995-2005|E D', 'Galant|1969-2004|E D', 'Pajero Sport / Pinin|1998-2010|D E'],
      utilitaires: ['L200|1978-2024|D'],
      moteurs: { E: ['1.2 MIVEC|2013-', '2.0 / 2.4 essence', '1.3 / 1.5 / 1.6 essence|1985-2022'], D: ['2.2 DI-D|2007-2021', '1.6 DI-D|2013-2019', '2.4 DI-D|2015-', '1.8 DI-D|2009-2015', '2.5 / 3.2 DI-D|1999-2019'], H: ['2.0 / 2.4 PHEV|2013-', '1.6 Hybrid|2022-'] }
    },
    'Suzuki': {
      voitures: ['Swift|1983-|E D2005-2016 H2016-', 'Swift Sport|2005-2024|E H2020-', 'Ignis|2000-2008+2016-2025|E D2003-2008 H2016-', 'Vitara|1988-2005+2015-|E D1996-2005+2015-2018 H2019-', 'Grand Vitara|1998-2015|D E', 'S-Cross / SX4 S-Cross|2013-|E D2013-2018 H2019-', 'SX4|2006-2014|E D', 'Jimny|1998-|E D2003-2011', 'Baleno|1995-2002+2015-2020|E D1995-2002 H2015-', 'Alto|1979-2015|E', 'Splash|2008-2015|E D', 'Celerio|2014-2021|E', 'Liana|2001-2008|E D', 'Across|2020-|H', 'Swace|2020-|H', 'e Vitara|2025-|W', 'Wagon R+|1997-2008|E D', 'Samurai|1985-2004|E D'],
      moteurs: { E: ['1.2 Dualjet|2014-', '1.4 Boosterjet|2015-', '1.0 Boosterjet|2015-2022', '1.6 VVT|1998-2020', '1.3 / 1.5 essence|1984-'], D: ['1.3 / 1.6 DDiS|2003-2020', '1.9 DDiS|2005-2015'], H: ['1.2 / 1.4 Hybrid 48V|2016-', '1.5 Hybrid|2021-'] }
    },
    'Hyundai': {
      voitures: ['i10|2007-|E D2008-2013', 'i20|2008-|E D2008-2018 H2020-', 'i20 N|2020-2024|E', 'i30|2007-|E D H2020-', 'i30 N|2017-2024|E', 'Bayon|2021-|E H', 'Kona|2017-|E D2018-2021 H2019- W2018-', 'Tucson|2004-2010+2015-|D E H2018-', 'ix35|2009-2015|D E', 'ix20|2010-2019|E D', 'Santa Fe|2000-|D2000-2024 E2000-2024 H2020-', 'Ioniq|2016-2022|H W', 'Ioniq 5|2021-|W', 'Ioniq 6|2022-|W', 'Ioniq 9|2025-|W', 'Getz|2002-2011|E D', 'Matrix|2001-2010|E D', 'i40|2011-2019|D E', 'Accent|1994-2011|E D', 'Elantra|1990-2011|E D', 'Coupé|1996-2010|E', 'Terracan|2001-2007|D E', 'Inster|2024-|W', 'Atos|1997-2008|E', 'Trajet|1999-2008|D E', 'Veloster|2011-2017|E', 'ix55|2008-2012|D', 'Ioniq 3|2026-|W', 'Sonata|1988-2011|E D2005-'],
      utilitaires: ['H-1 / H100|1993-2021|D E', 'H350|2015-2021|D'],
      moteurs: { E: ['1.0 T-GDi|2014-', '1.6 T-GDi|2011-', '2.0 T-GDi (N)|2017-', '1.2 / 1.4 / 1.6 essence|1990-'], D: ['1.6 CRDi|2005-', '1.1 / 1.4 CRDi|2003-2020', '1.7 CRDi|2010-2019', '2.0 / 2.2 CRDi|2000-', '1.5 CRDi|2001-2012'], H: ['1.6 GDi Hybrid|2016-', '1.6 T-GDi Hybrid / PHEV|2020-'] }
    },
    'Kia': {
      voitures: ['Picanto|2004-|E D2005-2010', 'Rio|2000-2023|E D2003-2019 H2020-', 'Ceed|2006-|E D2006-2024 H2019-', 'ProCeed|2007-|E D', 'XCeed|2019-|E D H2020-', 'Stonic|2017-|E D2017-2020 H2020-', 'Niro|2016-|H W2018-', 'Sportage|1993-|D E H2018-', 'Sorento|2002-|D E2002-2015 H2020-', 'Venga|2009-2019|E D', 'Carens|1999-2019|D E', 'Soul|2008-|E D2008-2019 W2014-', 'Stinger|2017-2023|E D', 'EV6|2021-|W', "Cee'd (2006-2012)|2006-2012|E D", 'Sportage (2010-2015)|2010-2015|D E', 'Optima|2010-2020|D E H2012-', 'Magentis|2000-2011|E D', 'Carnival|1998-2015|D E', 'EV2|2026-|W', 'EV3|2024-|W', 'EV4|2025-|W', 'EV5|2025-|W', 'EV9|2023-|W', 'K4|2025-|E H', 'Cerato|2004-2009|E D'],
      utilitaires: ['PV5|2025-|W'],
      moteurs: { E: ['1.0 T-GDi|2015-', '1.6 T-GDi|2013-', '3.3 V6 T-GDi|2017-2023', '1.0 / 1.2 / 1.4 / 1.6 essence|1992-'], D: ['1.4 / 1.6 CRDi|2005-', '1.7 CRDi|2010-2019', '2.0 / 2.2 CRDi|2001-', '1.1 CRDi|2004-2017', '2.5 / 2.9 CRDi|2001-2015'], H: ['1.6 GDi Hybrid|2016-', '1.6 T-GDi Hybrid / PHEV|2020-'] }
    },
    'Subaru': {
      voitures: ['Impreza / WRX|1992-|E D2008-2013 H2019-', 'Forester|1997-|E1997-2020 D2008-2018 H2019-', 'XV / Crosstrek|2011-|E2011-2021 D2011-2017 H2019-', 'Outback|1995-2025|E D2008-2018', 'Legacy|1989-2015|E D2008-2014', 'BRZ|2012-2024|E', 'Levorg|2015-2021|E', 'Solterra|2022-|W', 'Justy|1984-2011|E D2003-2007', 'Trezia|2011-2014|E D', 'Tribeca|2006-2014|E', 'Uncharted|2026-|W', 'E-Outback|2026-|W'],
      moteurs: { E: ['2.0 Boxer', '2.5 Boxer|1995-', '1.6 Boxer|1990-'], D: ['2.0 D Boxer|2008-2019'], H: ['2.0 e-Boxer|2019-'] }
    },
    'MG': {
      voitures: ['MG3|2013-|E H2024-', 'MG4|2022-|W', 'MG5|2020-|W', 'ZS|2017-|E W2019- H2024-', 'HS / EHS|2019-|E H2020-', 'Marvel R|2021-|W', 'Cyberster|2024-|W', 'S5|2025-|W', 'MGF / TF|1995-2011|E', 'S6|2025-|W', 'S9|2025-|H', 'IM5 / IM6|2025-|W', 'ZR / ZS / ZT (2001-2005)|2001-2005|E D'],
      moteurs: { E: ['1.0 / 1.5 Turbo|2018-', '1.4 / 1.8 essence|1962-2010'], H: ['1.5 Hybrid+|2023-', '1.5 PHEV|2020-'] }
    },

    // ── Premium européens et autres ────────────────────────────
    'Volvo': {
      voitures: ['XC40|2017-|E D2017-2021 H2019- W2020-', 'XC60|2008-|D2008-2024 E H2017-', 'XC90|2002-|D2002-2024 E H2014-', 'V40|1995-2004+2012-2019|D E', 'V60|2010-|D2010-2023 E H2012-', 'V90|1996-1998+2016-|D1996-2024 E H2016-', 'S60|2000-2024|D2000-2018 E H2019-', 'S90|1996-1998+2016-|D1996-2023 E H2016-', 'V50|2003-2012|D E', 'V70 / XC70|1996-2016|D E', 'S40|1995-2012|D E', 'C30|2006-2013|D E', 'C70|1997-2013|E D2006-', 'S80|1998-2016|D E', 'V40 Cross Country|2012-2019|D E', 'XC90 (2002-2014)|2002-2014|D E', 'EX30|2023-|W', 'EX40 / C40|2021-|W', 'EX90|2024-|W', 'ES90|2025-|W', '850|1991-1997|E D', 'EX60|2026-|W', 'S70|1996-2000|E D', '240|1974-1993|E D', '440 / 460 / 480|1986-1997|E D', '940 / 960|1990-1998|E D'],
      moteurs: { E: ['T2 / T3 / T4 / T5|1994-', '1.6 / 1.8 / 2.0 / 2.4 essence|1980-2013'], D: ['D2 / D3|2010-2021', 'D4|2011-2022', 'D5|2001-2022', '1.6 D / 2.0 D / 2.4 D|2001-2013', '1.9 D / 2.5 TDI|1995-2005'], H: ['B3 / B4 / B5 (mild hybrid)|2019-', 'T6 / T8 Recharge|2014-', 'V60 / D6 Plug-in (diesel)|2012-2018'] }
    },
    'Land Rover': {
      voitures: ['Range Rover Evoque|2011-|D E H2019-', 'Range Rover Sport|2005-|D E H2013-', 'Range Rover Velar|2017-|D E H2020-', 'Range Rover|1970-|D E H2013-', 'Discovery Sport|2014-|D E H2019-', 'Discovery|1989-|D E H2020-', 'Defender|1983-2016+2019-|D E H2020-', 'Freelander|1997-2015|D E', 'Freelander 2|2006-2015|D E', 'Discovery 3|2004-2009|D E', 'Discovery 4|2009-2017|D E', 'Range Rover (L322)|2001-2012|D E', 'Range Rover Sport (L320)|2005-2013|D E'],
      moteurs: { E: ['2.0 Si4 / P250|2011-'], D: ['2.0 TD4 / eD4|2015-', '2.0 SD4|2015-', '2.2 TD4 / SD4|2006-2017', '3.0 TDV6 / SDV6|2009-2021', '3.0 D250 / D300|2020-', '2.7 TDV6|2004-2011', '2.0 TD4 (Freelander)|2000-2007', '2.5 TD5 / Tdi|1986-2007'], H: ['P300e|2020-', 'P400e / P460e|2017-'] }
    },
    'Jaguar': {
      voitures: ['XE|2015-2024|D E H2020-', 'XF|2007-2024|D E H2020-', 'XJ|1968-2019|E D2003-', 'F-Pace|2015-2025|D E H2020-', 'E-Pace|2017-2024|D E H2020-', 'F-Type|2013-2024|E', 'I-Pace|2018-2024|W', 'X-Type|2001-2010|D2003- E', 'S-Type|1999-2008|E D2004-', 'XK|1996-2014|E'],
      moteurs: { E: ['2.0 P250 / P300|2015-', '3.0 V6 S/C|2012-2020', '5.0 V8|2009-', '2.0 / 2.5 / 3.0 V6|1996-2012', '4.2 V8|2002-2010'], D: ['2.0 i4D (Ingenium)|2015-', '3.0 V6 D|2009-', '2.2 D|2005-2016', '2.7 V6 D|2004-2010', '2.0 D|2003-2010'], H: ['P300e|2020-', 'P400e|2020-'] }
    },
    'Tesla': {
      // Diagnostic / activation uniquement : pas de reprogrammation moteur.
      voitures: ['Model 3|2018-|W', 'Model Y|2020-|W', 'Model S|2012-|W', 'Model X|2015-|W', 'Cybertruck|2023-|W', 'Roadster|2008-2012|W'],
      autres: '2008-|W'
    },
    // ── Autres marques (véhicules anciens ou moins courants) ────
    'Lancia': {
      voitures: ['Ypsilon|1995-|E D2003-2015 H2020- W2024-', 'Delta|1979-1999+2008-2014|E D', 'Musa|2004-2012|E D', 'Thesis|2001-2009|D E', 'Phedra|2002-2010|D E', 'Lybra|1998-2006|D E', 'Voyager|2011-2015|D E']
    },
    'Chevrolet': {
      voitures: ['Spark|2005-2015|E', 'Matiz|1998-2010|E', 'Aveo|2004-2014|E D2011-', 'Kalos|2002-2011|E', 'Cruze|2009-2015|D E', 'Lacetti|2003-2011|E D', 'Captiva|2006-2015|D E', 'Orlando|2010-2015|D E', 'Trax|2013-2015|E D', 'Epica|2006-2011|D E', 'Camaro|1966-2002+2009-2024|E', 'Corvette|1953-|E H2023-', 'Tacuma / Rezzo|2000-2009|E', 'Nubira|1997-2009|E D', 'Volt|2011-2019|H']
    },
    'Saab': {
      voitures: ['9-3|1998-2014|E D', '9-3 Cabriolet|1998-2011|E D2005-', '9-5|1997-2012|E D2001-', '900|1978-1998|E', '9000|1984-1998|E']
    },
    'Chrysler': {
      voitures: ['Voyager / Grand Voyager|1988-2012|D E', 'PT Cruiser|2000-2010|E D', '300C|2004-2012|D E', 'Sebring|2000-2010|E D2006-', 'Crossfire|2003-2008|E', 'Neon|1994-2006|E']
    },
    'Dodge': {
      voitures: ['Caliber|2006-2012|D E', 'Journey|2008-2012|D E', 'Nitro|2006-2012|D E', 'Avenger|2007-2014|E D', 'RAM|1981-|E D']
    },
    'SsangYong (KGM)': {
      voitures: ['Tivoli|2015-|E D', 'Korando|1996-2006+2010-|D E W2021-', 'Rexton|2001-|D E', 'Kyron|2005-2014|D E', 'Actyon|2005-2018+2024-|D E', 'Torres|2022-|E H W', 'Rodius|2004-2019|D', 'Musso|1993-2005+2016-|D E1993-2005']
    },
    'Infiniti': {
      voitures: ['Q30|2015-2019|D E', 'Q50|2013-2020|D E H', 'QX30|2016-2019|D E', 'QX70|2013-2019|D E', 'FX|2003-2013|E D2010-', 'EX|2007-2013|E D2010-', 'Q70 / M|2010-2019|D E H', 'Q60 / G|2007-2020|E']
    },
    'Lynk & Co': {
      voitures: ['01|2020-|H', '02|2024-|W', '08|2025-|H'],
      autres: '2020-|H W'
    },
    'Polestar': {
      voitures: ['Polestar 2|2020-|W', 'Polestar 3|2023-|W', 'Polestar 4|2023-|W', 'Polestar 5|2026-|W'],
      autres: '2019-|H W'
    },
    'BYD': {
      voitures: ['Dolphin|2023-|W', 'Atto 3|2022-|W', 'Seal|2023-|W', 'Seal U|2023-|H W', 'Han|2022-|W', 'Tang|2021-|W', 'Dolphin Surf|2025-|W', 'Atto 2|2024-|W H', 'Sealion 7|2024-|W', 'Seal 6|2025-|H'],
      autres: '2021-|H W'
    },
    'Rover / MG Rover': {
      voitures: ['25|1999-2005|E D', '45|1999-2005|E D', '75|1998-2005|D E', 'MG ZR / ZS / ZT|2001-2005|E D', 'Streetwise|2003-2005|E D', '100 à 800|1984-1999|E D'],
      autres: '1950-2006|E D'
    },
    'Maserati': {
      voitures: ['Ghibli|1992-1998+2013-2024|E D2013-2021 H2020-', 'Levante|2016-2024|E D2016-2021 H2020-', 'Quattroporte|1963-2024|E D2013-2021', 'Grecale|2022-|E H W2023-', 'GranTurismo / GranCabrio|2007-2019+2022-|E W2022-', 'MC20|2021-|E', '3200 GT / 4200 / GranSport|1998-2007|E']
    },
    'Ferrari': {
      voitures: ['California|2008-2017|E', 'Portofino|2017-2023|E', 'Roma|2020-2024|E', '488|2015-2020|E', 'F8|2019-2023|E', '296|2022-|H', 'F430|2004-2009|E', '458|2009-2015|E', '812|2017-2024|E', '12Cilindri|2024-|E', 'Purosangue|2023-|E', 'SF90|2019-|H', 'Amalfi|2025-|E', 'F12|2012-2017|E', 'FF / GTC4Lusso|2011-2020|E', '360 / F355|1994-2005|E'],
      autres: '1947-|E H'
    },
    'Lamborghini': {
      voitures: ['Huracán|2014-2024|E', 'Urus|2018-|E H2024-', 'Gallardo|2003-2014|E', 'Aventador|2011-2022|E', 'Revuelto|2023-|H', 'Temerario|2024-|H', 'Murciélago|2001-2010|E'],
      autres: '1963-|E H'
    },
    'Bentley': {
      voitures: ['Continental GT|2003-|E H2024-', 'Flying Spur|2005-|E H2021-', 'Bentayga|2015-|E D2016-2019 H2018-', 'Mulsanne|2010-2020|E', 'Arnage|1998-2009|E']
    },
    'Iveco': {
      utilitaires: ['Daily|1978-|D E W2022-', 'Daily (avant 2014)|1978-2014|D', 'Massif|2007-2011|D'],
      moteurs: { D: ['2.3 HPI / Multijet|2002-', '3.0 HPI / HPT|2004-', '2.8 TD / HPI|1996-2007', '2.5 TD|1978-2000'] }
    }
  }
};
