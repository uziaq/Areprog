/* Aide partagée par build-reparation.js et build-boutique.js : écrire les
 * pages générées et tenir les <lastmod> du sitemap honnêtes.
 *
 * Une page ne prend la date du jour que si son contenu a vraiment changé ;
 * sinon elle garde le <lastmod> déjà présent dans sitemap.xml. Google ignore
 * les lastmod d'un site qui les remet tous à « aujourd'hui » à chaque build.
 * Un simple bump des ?v= d'assets (cache-busting) ne compte pas comme un
 * changement de contenu.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const TODAY = new Date().toISOString().slice(0, 10);
const sansVersions = (html) => html.replace(/\?v=\d+/g, '');

/** Écrit `fichier` si son contenu diffère ; renvoie true si le contenu
 *  (hors ?v=) a changé ou si le fichier n'existait pas. */
function ecrirePage(fichier, html) {
  const avant = fs.existsSync(fichier) ? fs.readFileSync(fichier, 'utf8') : null;
  if (avant !== html) fs.writeFileSync(fichier, html);
  return avant === null || sansVersions(avant) !== sansVersions(html);
}

/** <lastmod> actuels du sitemap : { 'https://areprog.fr/x': 'AAAA-MM-JJ' }. */
function lastmodsActuels(root) {
  const src = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  const map = {};
  const re = /<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g;
  let m;
  while ((m = re.exec(src))) map[m[1]] = m[2];
  return map;
}

/** Date à mettre dans le sitemap pour `loc` : aujourd'hui si la page a changé
 *  ou n'avait pas encore de lastmod, sinon l'ancienne date. */
function lastmod(anciens, loc, change) {
  return change || !anciens[loc] ? TODAY : anciens[loc];
}

module.exports = { TODAY, ecrirePage, lastmodsActuels, lastmod };
