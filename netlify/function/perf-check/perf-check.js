// Netlify Function — proxy vers Google PageSpeed Insights
// GET /.netlify/functions/perf-check?path=/reprogrammation/stage1&strategy=mobile
//
// Outil interne : mesure les Core Web Vitals et les scores Lighthouse d'une
// page du site, sans exposer le site à un usage de proxy ouvert. Le
// paramètre `path` est donc validé contre une liste blanche des pages
// publiques réelles (mêmes routes que _redirects / sitemap.xml) — jamais une
// URL arbitraire fournie par l'appelant.
//
// Env var requise en pratique (Netlify dashboard) :
//   PAGESPEED_API_KEY : sans clé, le quota journalier de l'API keyless est à
//                        0 (vérifié en conditions réelles le 11/08/2026 —
//                        Google renvoie systématiquement 429), donc l'outil
//                        ne fonctionne pas sans elle. Clé gratuite, 25 000
//                        requêtes/jour : https://developers.google.com/speed/docs/insights/v5/get-started

const admin = require('firebase-admin');
const { checkRateLimit } = require('../_lib/rate-limit');

const SITE_ORIGIN = 'https://areprog.fr';

// Limite par IP : chaque appel consomme le quota PageSpeed (clé partagée) et
// une invocation Netlify. Un scan complet de /perf = une requête par page de
// ALLOWED_PATHS : 60/h laisse 2 scans complets par heure à un humain, mais
// coupe une boucle de script.
const RATE_LIMIT = { max: 60, windowMs: 60 * 60 * 1000 };

// Firestore n'est utilisé que pour le limiteur. Sans FIREBASE_SERVICE_ACCOUNT
// (ex. dev local), on renvoie null et le limiteur est sauté — même logique
// « laisser passer en cas de panne » que _lib/rate-limit.js.
function getDb() {
  try {
    if (!admin.apps.length) {
      const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
      if (!raw) return null;
      const creds = typeof raw === 'string' ? JSON.parse(raw) : raw;
      admin.initializeApp({ credential: admin.credential.cert(creds) });
    }
    return admin.firestore();
  } catch (e) {
    console.warn('perf-check : Firestore indisponible, limiteur sauté —', e.message);
    return null;
  }
}

const ALLOWED_ORIGINS = ['https://areprog.fr', 'https://www.areprog.fr'];

// Pages publiques du site (mêmes routes propres que _redirects / sitemap.xml).
const ALLOWED_PATHS = [
  '/',
  '/diagnostic',
  '/diagnostic/vag',
  '/diagnostic/bmw',
  '/reprogrammation',
  '/reprogrammation/stage1',
  '/reprogrammation/stage2',
  '/reprogrammation/conversion-e85',
  '/reprogrammation/desactivation-egr',
  '/reprogrammation/desactivation-fap',
  '/reprogrammation/desactivation-adblue',
  '/reprogrammation/optimisation-consommation',
  '/reprogrammation/boite-vitesse',
  '/entretien/vidange-boite-automatique',
  '/tarifs',
  '/simulateur',
  '/contact',
  '/rdv',
  '/about',
  '/faq',
  '/guide-reprogrammation-moteur',
  '/mentions-legales',
  '/politique-confidentialite',
  '/conditions-atelier', '/conditions-generales-de-vente', '/retractation',
];

const AUDITS_OF_INTEREST = [
  'largest-contentful-paint',
  'cumulative-layout-shift',
  'total-blocking-time',
  'speed-index',
  'first-contentful-paint',
  'interactive',
];

function scoreOf(categories, key) {
  const c = categories && categories[key];
  return c && typeof c.score === 'number' ? Math.round(c.score * 100) : null;
}

exports.handler = async (event) => {
  const origin = event.headers.origin || event.headers.Origin || '';
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'GET') {
    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  const qs = event.queryStringParameters || {};
  const path = qs.path || '/';
  const strategy = qs.strategy === 'desktop' ? 'desktop' : 'mobile';

  if (!ALLOWED_PATHS.includes(path)) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Page inconnue — cet outil ne peut analyser que les pages publiques du site AREPROG.' }) };
  }

  // Après la validation (une requête invalide ne coûte rien à Google), avant
  // l'appel PageSpeed (le seul coûteux).
  const db = getDb();
  if (db) {
    const rl = await checkRateLimit(db, event, 'perf-check', RATE_LIMIT);
    if (rl.limited) {
      return {
        statusCode: 429,
        headers: Object.assign({}, cors, { 'Retry-After': '3600' }),
        body: JSON.stringify({ error: 'Trop d\'analyses depuis cette connexion. Réessayez dans une heure.' }),
      };
    }
  }

  const targetUrl = SITE_ORIGIN + (path === '/' ? '/' : path);
  const apiUrl = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  apiUrl.searchParams.set('url', targetUrl);
  apiUrl.searchParams.set('strategy', strategy);
  ['performance', 'accessibility', 'best-practices', 'seo'].forEach((c) => apiUrl.searchParams.append('category', c));
  if (process.env.PAGESPEED_API_KEY) apiUrl.searchParams.set('key', process.env.PAGESPEED_API_KEY);

  // PageSpeed Insights peut prendre 15-30s pour une page, surtout en mobile.
  // On borne l'attente pour renvoyer une vraie erreur plutôt qu'un timeout
  // muet côté plateforme.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 28000);

  try {
    const res = await fetch(apiUrl.toString(), { signal: controller.signal });
    clearTimeout(timeout);

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      console.error('perf-check : PageSpeed API', res.status, txt.slice(0, 300));
      // Vérifié en conditions réelles (11/08/2026) : sans clé, le quota
      // journalier de l'API keyless n'est pas juste "réduit", il est à 0 —
      // Google renvoie systématiquement 429. La clé PAGESPEED_API_KEY n'est
      // donc pas une optimisation, elle est nécessaire pour que cet outil
      // fonctionne. https://developers.google.com/speed/docs/insights/v5/get-started
      const msg = res.status === 429
        ? "Quota PageSpeed Insights dépassé. Sans clé API, Google autorise très peu de requêtes — configurez PAGESPEED_API_KEY dans les variables d'environnement Netlify (clé gratuite, 25 000 requêtes/jour : https://developers.google.com/speed/docs/insights/v5/get-started)."
        : 'PageSpeed Insights indisponible (HTTP ' + res.status + ').';
      return { statusCode: 502, headers: cors, body: JSON.stringify({ error: msg }) };
    }

    const data = await res.json();
    const lh = data.lighthouseResult || {};
    const categories = lh.categories || {};
    const audits = lh.audits || {};

    const metrics = {};
    AUDITS_OF_INTEREST.forEach((id) => {
      const a = audits[id];
      if (a) metrics[id] = { value: a.displayValue || null, score: typeof a.score === 'number' ? Math.round(a.score * 100) : null };
    });

    return {
      statusCode: 200,
      headers: cors,
      body: JSON.stringify({
        path,
        strategy,
        analyzedUrl: lh.finalUrl || targetUrl,
        fetchedAt: lh.fetchTime || new Date().toISOString(),
        scores: {
          performance: scoreOf(categories, 'performance'),
          accessibility: scoreOf(categories, 'accessibility'),
          bestPractices: scoreOf(categories, 'best-practices'),
          seo: scoreOf(categories, 'seo'),
        },
        metrics,
      }),
    };
  } catch (e) {
    clearTimeout(timeout);
    const timedOut = e.name === 'AbortError';
    console.error('perf-check : échec —', e.message);
    return {
      statusCode: timedOut ? 504 : 500,
      headers: cors,
      body: JSON.stringify({ error: timedOut ? 'Le scan a dépassé le délai (page lente ou API surchargée). Réessayez.' : 'Analyse impossible pour le moment.' }),
    };
  }
};
