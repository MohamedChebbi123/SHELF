import type { HelpPage } from '@/stores/ui'
import type { TourStep } from './PageTour'

const anchor = (selector: string, title: string, description: string): TourStep => ({ selector, title, description })
const control = (id: string, title: string, description: string): TourStep => anchor(`[data-tour="${id}"]`, title, description)
const setting = (title: string, description: string) => control(`settings-${title}`, title, description)
const appearance = (id: string, title: string, description: string) => control(`appearance-${id}`, title, description)

const readerMore = control('reader-more', 'More', 'Open document actions such as details, tags, collections, and rotation when available.')

export const pageTours: Record<Exclude<HelpPage, 'tutorials'>, TourStep[]> = {
  library: [
    anchor('[data-shelf="sidebar-search"]', 'Search everything', 'Use quotes around an exact phrase, such as "reading list".'),
    anchor('[data-shelf="sidebar"] nav', 'Library', 'Browse your library by view, file type, folder, tag, or collection.'),
    control('open', 'Open', 'Open individual files from your computer in the reader.'),
    control('add-folder', 'Add folder', 'Add a folder to index its supported documents, or open individual files from your computer.'),
    control('name-filter', 'Filter by name…', 'Narrow the current view by file name, title, or author.'),
    control('content-search', 'Search contents', 'Narrow results by file type, folder, or tag. Open a result to jump to its match.'),
    control('subfolders', 'Folders', 'Switch between browsing one folder at a time and showing documents in all subfolders.'),
    control('filter', 'Filter', 'Limit this view by file type, tags, author, language, or other criteria.'),
    control('save-view', 'Save library view', 'Filter or sort the library, then save the view to reuse those settings from the sidebar.'),
    control('sort', 'Sort', 'Change the order of the documents in this view.'),
    anchor('[data-shelf="toolbar"] [data-shelf="segmented"]', 'Default view', 'Switch between cover thumbnails and a compact list.'),
    control('bulk', 'Select all', 'Select several documents to tag them or edit their metadata together.'),
    anchor('[data-tour="library-items"] :is([data-shelf="document-card"], [data-shelf="list-row"])', 'Documents', 'Open a document from the library or select several to work with them together.')
  ],
  reader: [
    control('reader-results', 'Back to results', 'Return to your last library search and its results.'),
    control('reader-navigation', 'Page number', 'Use the page or chapter controls to move through the document.'),
    control('reader-size', 'Text size', 'Adjust the size of the text or zoom the page.'),
    control('reader-appearance', 'Reading appearance', 'Change reading theme, typography, and spacing where the format supports it.'),
    control('reader-split', 'Split view', 'Drag a document tab onto a reading pane or choose a document in the pane picker.'),
    control('reader-find', 'Find in document', 'Use Find in document to search the open file. Use Search documents to search the whole library.'),
    control('reader-bookmark', 'Add bookmark', 'Save your current reading position so you can return to it later.'),
    control('reader-favorite', 'Favorites', 'Mark this document as a favorite to find it from the sidebar.'),
    control('reader-panel', 'Outline, bookmarks & details', 'Open the side panel to navigate the document or find bookmarks, highlights, and notes.'),
    control('reader-fullscreen', 'Full screen', 'Expand the reader to fill the screen.'),
    readerMore,
    control('reader-ocr', 'Make a scan searchable', 'If a scanned PDF or image has no searchable text, use the OCR banner to choose a language and start recognition.')
  ],
  split: [
    anchor('[data-shelf="split-picker"]', 'Split view', 'Drag a document tab onto a reading pane or choose a document in the pane picker.'),
    anchor('[data-split-pane][data-focused="true"] [data-shelf="reader-toolbar"]', 'Split view', 'Drag the divider to resize panes. Click a pane before using reading shortcuts.'),
    anchor('[data-shelf="split-view"] [role="separator"][aria-orientation="vertical"]', 'Resize split view', 'Drag to resize · double-click to make both sides equal'),
    anchor('[data-shelf="split-view"] [role="separator"][aria-orientation="horizontal"]', 'Resize split view rows', 'Drag to resize · double-click to make both sides equal'),
    control('split-add', 'Add split pane', 'Add a reading pane to compare another document.'),
    control('split-close', 'Close this side (the tab stays open)', 'Close a pane to return to fewer documents. Its document stays open in a tab.'),
    readerMore
  ],
  highlights: [
    control('highlights-search', 'Search highlights', 'Search or filter your saved highlights to find a passage or note.'),
    control('highlights-color', 'Filter by color', 'Show only highlights with the selected colors.'),
    control('highlights-doc', 'Source document', 'Limit highlights to a single document.'),
    control('highlights-date', 'Created', 'Limit highlights to the selected date range.'),
    control('highlights-export', 'Export…', 'Export your highlights and notes as Markdown to use them outside Shelf.'),
    control('highlight-item', 'Highlights', 'Open a highlight to return to the passage in its document.')
  ],
  stats: [
    anchor('main [data-shelf="page-title"]', 'Reading statistics', 'Shelf counts active reading time. Time spent away from the reader is excluded.'),
    control('stats-totals', 'Total reading time', 'Review your reading time, pages read, completed documents, and streak.'),
    control('stats-chart', 'Reading statistics', 'Use the reading activity chart to see how your reading changes over time.'),
    control('stats-most', 'Most read', 'See which documents you read most and open them again.'),
    control('stats-recent', 'Recent sessions', 'Review the duration and date of your latest reading sessions.'),
    control('stats-reset', 'Reset statistics', 'All recorded reading sessions and completion marks are deleted. Reading positions, bookmarks and highlights are kept.')
  ],
  settings: [
    setting('Language', 'Change the language used in Shelf menus and controls.'),
    setting('Appearance', 'Open Appearance Studio to customize themes and the way Shelf looks.'),
    setting('Library', 'Use Library settings to manage watched folders and choose optional file types to index.'),
    setting('Reader', 'Change how Shelf opens documents and remembers your reading position.'),
    setting('OCR', 'Manage the languages available for recognizing text in scans.'),
    setting('Tags', 'Create, rename, recolor, or remove tags used to organize documents.'),
    setting('Backup', 'Use Backup and restore to save your library data and settings. Keep a separate copy of the original documents.'),
    setting('Storage', 'Review how much space Shelf uses and find maintenance tools.'),
    setting('Shortcuts', 'Use Keyboard shortcuts to change bindings or restore their defaults.'),
    setting('Updates', 'Check for a newer version and manage automatic update checks.'),
    setting('About', 'Find your Shelf version and project information.')
  ],
  appearance: [
    appearance('themes', 'Themes', 'Preview a theme before applying it. Cancel the preview to return to your current theme.'),
    appearance('colors', 'Colors', 'Change interface colors such as backgrounds, text, and the accent.'),
    appearance('typography', 'Typography', 'Adjust interface fonts, text size, and heading scale.'),
    appearance('layout', 'Layout', 'Adjust spacing, density, and corner shapes.'),
    appearance('effects', 'Effects', 'Adjust decorative effects, shadows, and motion.'),
    appearance('background', 'Background', 'Customize the background with a color, gradient, or image.'),
    appearance('reader', 'Reader', 'Use the Reader section to adjust the reading theme and typography independently from the app.'),
    appearance('css', 'Custom CSS', 'Use the CSS editor for advanced appearance customization.'),
    appearance('profiles', 'Profiles', 'Save and switch between your own appearance profiles.'),
    control('theme-import', 'Import theme', 'Load a Shelf theme profile from a file.'),
    control('theme-export', 'Export theme', 'Save the current theme to a file you can share or import later.'),
    control('theme-reset', 'Reset theme', 'Restore the theme defaults for customized appearance settings.'),
    control('theme-card', 'Themes', 'Preview a theme before applying it. Cancel the preview to return to your current theme.')
  ]
}

export const searchTour: TourStep[] = [
  control('search-query', 'Search documents', 'Use quotes around an exact phrase, such as "reading list".'),
  control('search-types', 'File type', 'Choose the file types to include in your search.'),
  control('search-folder', 'All folders', 'Limit the search to documents in one library folder.'),
  control('search-tags', 'Any tag', 'Limit the search to documents with the selected tags.'),
  anchor('[data-tour="search-results"] [data-idx]', 'Results', 'Narrow results by file type, folder, or tag. Open a result to jump to its match.'),
  control('search-passages', 'Matching passages', 'Expand a document to browse individual matches and jump to a specific passage.'),
  control('search-passage-link', 'Copy Shelf link', 'Copy a link you can paste into a note and reopen in this Shelf library.'),
  control('search-recent', 'Recent searches', 'Run one of your earlier searches again.')
]
