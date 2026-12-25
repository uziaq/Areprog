// Fiche de prise en charge (PDF, une page A4) d'une demande de réparation de
// boîtier : le client l'imprime et la glisse dans le colis. En-tête et
// mentions légales repris du modèle de document de gestion (config/template),
// comme netlify/function/mcp/pdf.js.
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const REP = require('../../../reparation-data.js');

const A4 = [595.28, 841.89];
const M = 36;

function hexColor(h, fallback) {
  const m = /^#([0-9a-f]{6})$/i.exec(h || '') || /^#([0-9a-f]{6})$/i.exec(fallback);
  const n = parseInt(m[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function eur(n) {
  const v = (Math.round((Number(n) || 0) * 100) / 100).toFixed(2).split('.');
  return v[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + v[1] + ' €';
}

const ETAPES_FICHE = [
  ['Emballez', 'Sachet antistatique puis carton rigide calé. N\'ouvrez pas le boîtier.'],
  ['Joignez la fiche', 'Imprimez cette fiche et glissez-la dans le colis.'],
  ['Expédiez', 'En envoi suivi, à l\'adresse ci-dessus. Gardez le n° de suivi.'],
  ['Diagnostic', 'À réception, le boîtier est sauvegardé et testé. Devis si la panne dépasse le forfait.'],
  ['Facture', 'Réparation et essais faits : facture par e-mail, paiement par virement ou lien CB.'],
  ['Retour', 'Le boîtier repart en envoi suivi dès le règlement reçu.'],
];

async function buildFiche(d, tpl, opts) {
  tpl = tpl || {};
  const pdf = await PDFDocument.create();
  pdf.setTitle('Prise en charge ' + d.dossier);
  pdf.setAuthor(tpl.nom || 'AREPROG');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const accent = hexColor(tpl.color, '#0d5baf');
  const green = rgb(0.043, 0.478, 0.322);
  const grey = rgb(0.42, 0.45, 0.5);
  const light = rgb(0.95, 0.96, 0.97);
  const black = rgb(0.1, 0.11, 0.12);
  const white = rgb(1, 1, 1);

  const okChar = new Map();
  function clean(s) {
    return String(s == null ? '' : s).replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/[  ]/g, ' ')
      .replace(/[–—]/g, '-').split('').map((ch) => {
        if (ch === '\n') return ch;
        if (!okChar.has(ch)) { try { font.encodeText(ch); okChar.set(ch, true); } catch (e) { okChar.set(ch, false); } }
        return okChar.get(ch) ? ch : '';
      }).join('');
  }
  function wrap(t, f, size, width, maxLines) {
    const out = [];
    clean(t).split('\n').forEach((para) => {
      let line = '';
      para.split(/\s+/).forEach((w) => {
        const x = line ? line + ' ' + w : w;
        if (f.widthOfTextAtSize(x, size) <= width || !line) line = x;
        else { out.push(line); line = w; }
      });
      out.push(line);
    });
    if (maxLines && out.length > maxLines) { out.length = maxLines; out[maxLines - 1] += ' […]'; }
    return out;
  }

  const page = pdf.addPage(A4);
  const W = A4[0];
  const T = (t, x, y, size, f, color) => page.drawText(clean(t), { x, y, size, font: f || font, color: color || black });
  const TR = (t, xr, y, size, f, color) => { const s = clean(t); page.drawText(s, { x: xr - (f || font).widthOfTextAtSize(s, size), y, size, font: f || font, color: color || black }); };

  // ── En-tête ──
  page.drawRectangle({ x: 0, y: A4[1] - 86, width: W, height: 86, color: accent });
  T('Demande de prise en charge', M, A4[1] - 38, 19, bold, white);
  T('Réparation de calculateur / boîtier électronique', M, A4[1] - 56, 9.5, font, white);
  const date = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
  T('Date : ' + date, M, A4[1] - 72, 8.5, font, white);
  TR(tpl.nom || 'AREPROG', W - M, A4[1] - 34, 13, bold, white);
  const contact = [tpl.adresse, [tpl.tel, tpl.email].filter(Boolean).join(' · '), tpl.web].filter(Boolean);
  contact.slice(0, 3).forEach((c, i) => TR(c, W - M, A4[1] - 50 - i * 10.5, 8, font, white));

  let y = A4[1] - 104;

  // ── N° de dossier ──
  page.drawRectangle({ x: M, y: y - 44, width: W - 2 * M, height: 44, color: light, borderColor: accent, borderWidth: 1.2 });
  T('N° DE DOSSIER', M + 14, y - 17, 8, bold, grey);
  T(d.dossier, M + 14, y - 36, 18, bold, accent);
  T('À reporter lisiblement sur le colis', W - M - 14 - font.widthOfTextAtSize('À reporter lisiblement sur le colis', 8.5), y - 26, 8.5, font, grey);
  y -= 60;

  // ── Deux colonnes : client / expédition ──
  const colW = (W - 2 * M - 16) / 2;
  function bloc(x, titre, lignes) {
    let yy = y;
    T(titre, x, yy, 8.5, bold, accent); yy -= 13;
    lignes.filter((l) => l && l[1]).forEach(([k, v]) => {
      const lab = k ? k + ' : ' : '';
      const lw = bold.widthOfTextAtSize(clean(lab), 8.5);
      const ls = wrap(v, font, 8.5, colW - lw, 3);
      if (lab) T(lab, x, yy, 8.5, bold);
      ls.forEach((l, i) => { T(l, x + lw, yy, 8.5); if (i < ls.length - 1) yy -= 11; });
      yy -= 12;
    });
    return yy;
  }
  const c = d.contact;
  const yA = bloc(M, 'CLIENT', [
    ['Société', d.profil === 'pro' ? d.societe : ''],
    ['SIRET', d.profil === 'pro' ? d.siret : ''],
    ['Nom', c.prenom + ' ' + c.nom],
    ['Adresse', [c.adresse, c.cp + ' ' + c.ville, c.pays].filter(Boolean).join(', ')],
    ['Téléphone', c.tel],
    ['E-mail', c.email],
  ]);
  const adr = opts && opts.adresseEnvoi && opts.adresseEnvoi.length ? opts.adresseEnvoi : null;
  const yB = bloc(M + colW + 16, d.envoi === 'postal' ? 'ADRESSE D\'EXPÉDITION DU COLIS' : 'DÉPÔT À L\'ATELIER', d.envoi === 'postal'
    ? [
      ['', adr ? adr.join('\n') : 'Communiquée par e-mail avec la confirmation de votre dossier.'],
      ['Retour à', d.retour ? [d.retour.nom, d.retour.adresse, d.retour.cp + ' ' + d.retour.ville].join(', ') : 'adresse du client'],
      ['Paiement', 'à réception de la facture (virement ou lien CB)'],
    ]
    : [
      ['', 'Atelier AREPROG, Biarritz. Nous vous appelons pour fixer le rendez-vous.'],
      ['Paiement', 'sur place'],
    ]);
  y = Math.min(yA, yB) - 6;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: rgb(0.83, 0.85, 0.87) });
  y -= 18;

  // ── Pièce ──
  T('Type de pièce : ', M, y, 12, bold);
  const piece = wrap(d.boitierNom, bold, 12, W - 2 * M - bold.widthOfTextAtSize('Type de pièce : ', 12), 2);
  piece.forEach((l, i) => T(l, M + bold.widthOfTextAtSize('Type de pièce : ', 12), y - i * 14, 12, font));
  y -= 14 * piece.length + 6;

  const leftX = M, rightX = M + colW + 16;
  let yl = y, yr = y;
  function kv(x, yy, k, v, w) {
    if (!v) return yy;
    const lab = k + ' : ';
    const lw = bold.widthOfTextAtSize(clean(lab), 8.8);
    const ls = wrap(v, font, 8.8, w - lw - 14, 4);
    T(lab, x, yy, 8.8, bold);
    ls.forEach((l, i) => T(l, x + lw, yy - i * 11, 8.8));
    return yy - 11 * ls.length - 3;
  }
  const v = d.vehicule;
  yl = kv(leftX, yl, 'Référence', d.ref, colW);
  yl = kv(leftX, yl, 'Véhicule', [v.marque, v.modele].filter(Boolean).join(' '), colW);
  yl = kv(leftX, yl, 'Année', v.annee, colW);
  yl = kv(leftX, yl, 'VIN', v.vin, colW);
  yl = kv(leftX, yl, 'Panne permanente', d.permanente === 'oui' ? 'Oui' : d.permanente === 'non' ? 'Non' : '', colW);
  yl = kv(leftX, yl, 'Codes défaut', d.codes, colW);
  yl = kv(leftX, yl, 'Symptômes', d.symptomes, colW);

  // Tarif
  const t = d.tarif;
  if (t) {
    const tva = Math.round(t.ht * 0.2 * 100) / 100;
    yr = kv(rightX, yr, 'Tarif' + (d.profil === 'pro' ? ' pro' : ''), (t.aPartirDe ? 'à partir de ' : '') + eur(t.ht) + ' HT', colW);
    yr = kv(rightX, yr, 'Retour', opts && opts.retourInclus && d.envoi === 'postal' ? 'inclus' : '-', colW);
    yr = kv(rightX, yr, 'TVA 20 %', eur(tva), colW);
    page.drawText(clean('Total : ' + eur(t.ht + tva) + ' TTC'), { x: rightX, y: yr - 2, size: 11, font: bold, color: accent });
    yr -= 18;
    yr = kv(rightX, yr, 'Si la panne dépasse le forfait', 'devis soumis avant intervention', colW);
  } else {
    yr = kv(rightX, yr, 'Tarif', 'Sur devis après diagnostic', colW);
  }
  // Instruction d'envoi
  if (d.instructions) {
    yr -= 4;
    const ls = wrap(d.instructions, font, 8.6, colW - 20, 6);
    const h = 22 + ls.length * 10.5;
    page.drawRectangle({ x: rightX, y: yr - h + 10, width: colW, height: h, color: rgb(0.93, 0.97, 0.95), borderColor: rgb(0.75, 0.89, 0.82), borderWidth: 0.8 });
    T('Instruction d\'envoi', rightX + 10, yr - 4, 9, bold, green);
    ls.forEach((l, i) => T(l, rightX + 10, yr - 17 - i * 10.5, 8.6));
    yr -= h + 4;
  }
  y = Math.min(yl, yr) - 8;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: rgb(0.83, 0.85, 0.87) });
  y -= 20;

  // ── Étapes ──
  T('Prise en charge de votre pièce', M, y, 13, bold);
  y -= 14;
  const bw = (W - 2 * M - 2 * 10) / 3, bh = 62;
  ETAPES_FICHE.forEach(([titre, txt], i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = M + col * (bw + 10), yy = y - row * (bh + 10);
    page.drawRectangle({ x, y: yy - bh, width: bw, height: bh, borderColor: black, borderWidth: 1, color: white });
    T(String(i + 1), x + 10, yy - 20, 16, bold, green);
    T(titre, x + 28, yy - 17, 9.5, bold);
    wrap(txt, font, 7.8, bw - 20, 3).forEach((l, j) => T(l, x + 10, yy - 34 - j * 9.5, 7.8, font, grey));
  });
  y -= 2 * (bh + 10) + 6;

  // ── Conditions + mentions ──
  const cond = 'Conditions : le forfait couvre le diagnostic, la réparation du boîtier décrit et ses essais. Si la panne dépasse le forfait ou si la pièce ne correspond pas à la demande, un devis est soumis au client avant toute intervention. '
    + `S'il le refuse, le boîtier est renvoyé sans réparation et seuls les frais de diagnostic (${eur(REP.CONFIG.FRAIS_DIAGNOSTIC_TTC)} TTC, acompte déduit) sont facturés. `
    + 'Si le boîtier est irréparable, un échange standard est proposé sur devis quand une pièce existe : même règle en cas de refus ou si aucun échange n\'est possible. '
    + 'Le colis voyage à l\'aller sous la responsabilité de l\'expéditeur : emballage soigné et envoi suivi recommandés. Le boîtier est renvoyé après règlement de la facture. '
    + 'Les données saisies servent uniquement au traitement de la demande. Avancement du dossier : espace client, areprog.fr/reparation/compte. Conditions complètes : areprog.fr/conditions-atelier.';
  wrap(cond, font, 7, W - 2 * M).forEach((l) => { if (y > M + 24) { T(l, M, y, 7, font, grey); y -= 8.6; } });
  const legal = [tpl.legal].filter(Boolean).join(' ');
  if (legal) {
    let fy = M + 4;
    wrap(legal, font, 6.5, W - 2 * M, 3).reverse().forEach((l) => { T(l, M, fy, 6.5, font, grey); fy += 8; });
  }

  return Buffer.from(await pdf.save()).toString('base64');
}

module.exports = { buildFiche };
