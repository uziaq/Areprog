// Heure de l'atelier : les fonctions tournent en UTC, les rendez-vous sont
// saisis en heure de Paris (1 h de décalage l'hiver, 2 h l'été).

// "2026-10-18" + "14:30" (heure de Paris) → ISO UTC, comme le fireISO calculé
// par le navigateur dans gestion.js.
function parisToISO(date, heure) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = heure.split(':').map(Number);
  const wanted = Date.UTC(y, m - 1, d, hh, mm);
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
    const asParis = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    guess += wanted - asParis;
  }
  return new Date(guess).toISOString();
}

module.exports = { parisToISO };
