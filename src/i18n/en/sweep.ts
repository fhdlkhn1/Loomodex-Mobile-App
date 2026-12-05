// English for the fix-list 24/25 sweep: store hours card, appointment date / time pickers,
// "Nos offres" entries. Keyed by the French source string passed to t().
const dict: Record<string, string> = {
  // ── Store hours card ──
  "Horaires d'ouverture": 'Opening hours',
  'Ouvert maintenant': 'Open now',
  'Fermé maintenant': 'Closed now',
  'Fermé': 'Closed',
  'Afficher les horaires': 'Show opening hours',
  'Masquer les horaires': 'Hide opening hours',
  'Fermetures exceptionnelles': 'Exceptional closures',

  // ── Days / months ──
  'Lundi': 'Monday',
  'Mardi': 'Tuesday',
  'Mercredi': 'Wednesday',
  'Jeudi': 'Thursday',
  'Vendredi': 'Friday',
  'Samedi': 'Saturday',
  'Dimanche': 'Sunday',
  'Lun': 'Mon',
  'Mar': 'Tue',
  'Mer': 'Wed',
  'Jeu': 'Thu',
  'Ven': 'Fri',
  'Sam': 'Sat',
  'Dim': 'Sun',
  'Janvier': 'January',
  'Février': 'February',
  'Mars': 'March',
  'Avril': 'April',
  'Mai': 'May',
  'Juin': 'June',
  'Juillet': 'July',
  'Août': 'August',
  'Septembre': 'September',
  'Octobre': 'October',
  'Novembre': 'November',
  'Décembre': 'December',

  // ── Appointment date / time pickers ──
  'Date': 'Date',
  'Date souhaitée': 'Preferred date',
  'Heure souhaitée': 'Preferred time',
  'Choisir une date': 'Choose a date',
  'Choisir une heure': 'Choose a time',
  "Choisissez d'abord une date.": 'Choose a date first.',
  'Mois précédent': 'Previous month',
  'Mois suivant': 'Next month',
  'Les jours barrés sont fermés.': 'Crossed-out days are closed.',
  'Aucun créneau disponible ce jour-là.': 'No time slot available that day.',
  'Peu importe': 'Any time',
  'Choisissez la date souhaitée dans le calendrier.': 'Choose the preferred date in the calendar.',
  "Choisissez la date et l'heure du rendez-vous.": 'Choose the appointment date and time.',

  // ── "Nos offres" entries (home rail, account) ──
  'Boutiques partenaires, sur devis ou rendez-vous': 'Partner stores, on quotation or by appointment',
  'Une erreur est survenue': 'An error occurred',
};

export default dict;
