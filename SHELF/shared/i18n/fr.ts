import { frUi } from './fr-ui'

// French interface texts, keyed by the English text. Keep entries grouped by area; a missing entry shows English.

/** Singular / plural forms for counted nouns (see plural()). */
export const FR_NOUNS: Record<string, [string, string]> = {
  document: ['document', 'documents'],
  folder: ['dossier', 'dossiers'],
  tag: ['étiquette', 'étiquettes'],
  day: ['jour', 'jours'],
  session: ['session', 'sessions'],
  page: ['page', 'pages'],
  'scanned page': ['page scannée', 'pages scannées'],
  highlight: ['surlignage', 'surlignages'],
  result: ['résultat', 'résultats'],
  match: ['occurrence', 'occurrences'],
  character: ['caractère', 'caractères'],
  note: ['note', 'notes'],
  bookmark: ['signet', 'signets'],
  collection: ['collection', 'collections'],
  file: ['fichier', 'fichiers'],
  chapter: ['chapitre', 'chapitres'],
  minute: ['minute', 'minutes'],
  hour: ['heure', 'heures'],
  book: ['livre', 'livres'],
  theme: ['thème', 'thèmes'],
  problem: ['problème', 'problèmes']
}

export const fr: Record<string, string> = {
  ...frUi,
  /* ---------- Common ---------- */
  'Today, {time}': "Aujourd'hui, {time}",
  'Yesterday, {time}': 'Hier, {time}',
  never: 'jamais',
  'just now': "à l'instant",
  Cancel: 'Annuler',
  Save: 'Enregistrer',
  Delete: 'Supprimer',
  Remove: 'Retirer',
  Rename: 'Renommer',
  Close: 'Fermer',
  Open: 'Ouvrir',
  Apply: 'Appliquer',
  Reset: 'Réinitialiser',
  Clear: 'Effacer',
  Create: 'Créer',
  Edit: 'Modifier',
  Done: 'Terminé',
  None: 'Aucun',
  Back: 'Retour',
  Dismiss: 'Ignorer',
  Search: 'Rechercher',
  Settings: 'Paramètres',
  Name: 'Nom',
  Color: 'Couleur',
  Loading: 'Chargement',
  'Loading…': 'Chargement…',
  'System language': 'Langue du système',

  /* ---------- Document types ---------- */
  PDF: 'PDF',
  EPUB: 'EPUB',
  Word: 'Word',
  Text: 'Texte',
  Markdown: 'Markdown',
  'Word document': 'Document Word',
  'Text file': 'Fichier texte',
  'EPUB book': 'Livre EPUB',
  'Markdown file': 'Fichier Markdown',
  'PDF document': 'Document PDF'
}
