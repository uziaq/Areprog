// Facture remise au client sans passer par la gestion : jointe aux e-mails de la
// boutique (commande payée, commande à 30 jours, clonage à régler puis réglé) et
// téléchargée dans l'espace client (action `facture` de la fonction `reparation`).
// PDF et modèle de document : ../mcp/pdf.js.

const { buildDocPdf, chargerModele, nomFichier } = require('../mcp/pdf');

// → [{ filename, content (base64) }], ou null : un PDF raté ne doit jamais bloquer
// l'e-mail, ni le paiement qui l'a déclenché. À l'appelant de prévenir l'atelier.
async function piece(db, doc) {
  if (!doc) return null;
  try {
    const { tpl } = await chargerModele(db);
    return [{ filename: nomFichier(doc), content: await buildDocPdf(doc, tpl) }];
  } catch (e) {
    console.error(`facture ${doc.num || doc.id} : PDF non généré —`, e.message);
    return null;
  }
}

// Même trace qu'un envoi depuis la gestion : « Envoyée le … à … », et une facture
// « créée » devient « envoyée » (relue ici : elle a pu être payée entre-temps).
async function noterEnvoi(db, doc, to) {
  const ref = db.collection('docs').doc(String(doc.id));
  try {
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) return;
      const maj = { lastEmailAt: new Date().toISOString(), lastEmailTo: to };
      if (s.data().statut === 'créé') maj.statut = 'envoyé';
      tx.update(ref, maj);
    });
  } catch (e) { console.warn(`facture ${doc.num || doc.id} : envoi non noté —`, e.message); }
}

module.exports = { piece, noterEnvoi };
