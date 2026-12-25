// Droit de rétractation : fin du délai et information à joindre aux e-mails de
// confirmation (art. L.221-5 et L.221-13 C. conso). Si le client n'est pas informé,
// son délai passe de 14 jours à 12 mois de plus : garder ce bloc dans les e-mails.

const SITE = 'https://areprog.fr';
const JOURS = 14;
const lien = (n) => `${SITE}/retractation${n ? '?n=' + encodeURIComponent(n) : ''}`;

// Fin du délai pour une prestation : 14 jours après l'accord, reportée au lundi si elle
// tombe un week-end (art. L.221-19). Même calcul dans gestion-ecrans.js (finRetractation).
function finDelai(ms) {
  const d = new Date(ms + JOURS * 24 * 3600 * 1000);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

// Dernier accord donné par le client : demande, acompte payé, devis complémentaire accepté.
function finDelaiDossier(lead) {
  const r = lead.reparation || {}, c = lead.createdAt;
  const cree = c && c.toMillis ? c.toMillis() : Date.parse(c || '') || 0;
  const accord = Math.max(cree, Date.parse((r.acompte && r.acompte.payeLe) || '') || 0,
    Date.parse((r.complement && r.complement.statut === 'accepte' && r.complement.reponduLe) || '') || 0);
  return accord ? finDelai(accord) : null;
}

const jour = (d) => d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long', year: 'numeric' });

// `o` : { n (n° de dossier), vente (true = pièce achetée), clonage, attente (Date : travail non commencé avant) }
function bloc(o) {
  const p = (t) => `<p style="margin:0 0 8px">${t}</p>`;
  return '<div style="margin-top:22px;border-top:1px solid #dde1e6;padding-top:12px;font-size:12.5px;color:#555;line-height:1.5">'
    + (o.attente ? `<p style="margin:0 0 12px;font-size:14px;color:#1a1c1f;background:#fff6e5;border-radius:8px;padding:10px 14px">Vous n'avez pas demandé que le travail commence tout de suite : il commence après votre délai de rétractation, soit après le <strong>${jour(o.attente)}</strong>. Pour commencer plus tôt, répondez à cet e-mail : « Je demande que le travail commence sans attendre la fin du délai de rétractation. »</p>` : '')
    + p(`<strong>Droit de rétractation.</strong> Vous avez ${JOURS} jours pour vous rétracter sans donner de raison, à compter ${o.vente ? 'de la réception du calculateur (vous pouvez aussi le faire avant la livraison)' : 'de ce jour'}. `
      + `En ligne : <a href="${lien(o.n)}">renoncer au contrat ici</a>. Ou par écrit à contact@areprog.fr ou AREPROG, 47 rue Vivienne, 75002 Paris.`)
    + p(o.vente
      ? `La pièce est à renvoyer dans les 14 jours qui suivent, à vos frais, non montée. Le remboursement est fait dans les 14 jours, dès réception de la pièce ou de la preuve d'envoi.${o.clonage ? ' Une fois le clonage réalisé à votre demande, vous ne pouvez plus vous rétracter.' : ''}`
      : 'Si vous avez demandé que le travail commence tout de suite, vous payez la part déjà réalisée au jour de la rétractation. Une fois la prestation terminée, vous ne pouvez plus vous rétracter.')
    + p(`Modèle de formulaire : « À l'attention d'AREPROG : je vous notifie ma rétractation du contrat n° ${o.n || '…'}, commandé le … / reçu le …. Nom, adresse, date (et signature sur papier). »`)
    + p(`<a href="${SITE}/${o.vente ? 'conditions-generales-de-vente' : 'conditions-atelier'}">Conditions générales, garanties et réclamations</a>`)
    + '</div>';
}

module.exports = { bloc, finDelai, finDelaiDossier, lien };
