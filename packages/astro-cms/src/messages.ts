/**
 * Every piece of text the CMS shows, plus the locale and currency its
 * formatters use. Override any subset — app-wide through the run context's
 * `messages`, or per resource through `config.messages` — and the rest fall
 * back to these English defaults.
 *
 * Nouns arrive as configured (`singular` lower-case, `plural` derived through
 * `plural` unless the resource sets one); capitalise them in the message where
 * the language wants it.
 */
export type CmsMessages = {
  // ── Formatting ──────────────────────────────────────────────────────────────
  /** BCP 47 locale for dates and currency, e.g. 'en-GB', 'fr-FR' */
  locale: string
  /** ISO 4217 code used by the `currency` column format */
  currency: string
  /** Derives a plural noun when a resource doesn't set `plural` */
  plural: (singular: string) => string
  yes: string
  no: string
  /** Shown for an empty value */
  empty: string

  // ── Headings and calls to action ───────────────────────────────────────────
  newHeading: (singular: string) => string
  editHeading: (singular: string) => string
  viewHeading: (singular: string) => string
  listHeading: (plural: string) => string
  newCta: (singular: string) => string
  createSubmit: (singular: string) => string
  saveChanges: string
  edit: string
  /** The back link above a form or view; `list` is e.g. "gigs" or "Acme Ltd’s users" */
  backTo: (list: string) => string
  /** How a scoped child list is named, e.g. "Acme Ltd’s users" */
  childList: (parentLabel: string, plural: string) => string
  breadcrumb: string

  // ── Listing ─────────────────────────────────────────────────────────────────
  showing: (start: number, end: number, total: number) => string
  noneFound: (plural: string) => string
  noneMatch: (plural: string) => string
  noneDeleted: (plural: string) => string
  switchToManualOrder: string

  // ── Search and filters ─────────────────────────────────────────────────────
  searchPlaceholder: string
  search: string
  filters: string
  clearAll: string
  any: string
  set: string
  notSet: string
  reset: string
  applyFilters: string
  dateFrom: (label: string) => string
  dateTo: (label: string) => string

  // ── List controls ───────────────────────────────────────────────────────────
  activeOrDeleted: string
  active: string
  deleted: string
  columns: string
  apply: string
  rowsPerPage: string
  perPageOption: (n: number) => string
  exportCsv: string

  // ── Pagination ──────────────────────────────────────────────────────────────
  pagination: string
  previous: string
  next: string

  // ── Table ───────────────────────────────────────────────────────────────────
  actions: string
  order: string
  sortHint: string
  selectAll: string
  selectRow: (id: string) => string
  dragToReorder: string
  moveUp: string
  moveDown: string
  savingOrder: string
  orderSaved: string
  orderSaveFailed: string
  reloading: string

  // ── Row and bulk actions ───────────────────────────────────────────────────
  restore: string
  delete: string
  deletePermanently: string
  deleteSelected: string
  confirmDelete: (singular: string) => string
  confirmDeletePermanently: (singular: string) => string
  /** `{n}` is replaced with the number selected, in the browser */
  confirmBulkDelete: (plural: string) => string
  /** Follows the selection count, e.g. "3 selected" */
  selected: string
  clearSelection: string
  dismiss: string

  // ── Flash messages ─────────────────────────────────────────────────────────
  noPermissionCreate: (singular: string) => string
  noPermissionEdit: (singular: string) => string
  noPermissionDelete: (singular: string) => string
  noPermissionRestore: (singular: string) => string
  noPermissionReorder: (plural: string) => string
  notFound: (singular: string) => string
  saved: (singular: string) => string
  deletedOne: (singular: string) => string
  restoredOne: (singular: string) => string
  /** `noun` is already singular or plural to suit `count` */
  deletedMany: (count: number, noun: string) => string
  editConflict: (singular: string) => string
  trashReorder: string

  // ── Relations ───────────────────────────────────────────────────────────────
  /** First option of a required relation select */
  choose: string
  /** The empty option of an optional relation select */
  noneOption: string
  invalidOption: (label: string) => string

  // ── Uploads ─────────────────────────────────────────────────────────────────
  currentFile: string
  removeFile: string
  uploadFailed: string
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Naive English pluralisation — enough for resource nouns; override via `plural` */
export const pluralise = (s: string): string => {
  if (/[^aeiou]y$/i.test(s)) return `${s.slice(0, -1)}ies`
  if (/(s|x|z|ch|sh)$/i.test(s)) return `${s}es`
  return `${s}s`
}

export const defaultMessages: CmsMessages = {
  locale: 'en-GB',
  currency: 'GBP',
  plural: pluralise,
  yes: 'Yes',
  no: 'No',
  empty: '—',

  newHeading: (singular) => `New ${singular}`,
  editHeading: (singular) => `Edit ${singular}`,
  viewHeading: (singular) => `View ${singular}`,
  listHeading: (plural) => cap(plural),
  newCta: (singular) => `+ New ${singular}`,
  createSubmit: (singular) => `Create ${singular}`,
  saveChanges: 'Save changes',
  edit: 'Edit',
  backTo: (list) => `‹ Back to ${list}`,
  childList: (parentLabel, plural) => `${parentLabel}’s ${plural.toLowerCase()}`,
  breadcrumb: 'Breadcrumb',

  showing: (start, end, total) => `Showing ${start === end ? start : `${start}–${end}`} of ${total}`,
  noneFound: (plural) => `No ${plural.toLowerCase()} found`,
  noneMatch: (plural) => `No ${plural.toLowerCase()} match.`,
  noneDeleted: (plural) => `No deleted ${plural.toLowerCase()}.`,
  switchToManualOrder: 'Switch to manual order to rearrange',

  searchPlaceholder: 'Search…',
  search: 'Search',
  filters: 'Filters',
  clearAll: 'Clear all',
  any: 'Any',
  set: 'Set',
  notSet: 'Not set',
  reset: 'Reset',
  applyFilters: 'Apply filters',
  dateFrom: (label) => `${label} from`,
  dateTo: (label) => `${label} to`,

  activeOrDeleted: 'Show active or deleted rows',
  active: 'Active',
  deleted: 'Deleted',
  columns: 'Columns',
  apply: 'Apply',
  rowsPerPage: 'Rows per page',
  perPageOption: (n) => `${n} per page`,
  exportCsv: 'Export CSV',

  pagination: 'Pagination',
  previous: 'Prev',
  next: 'Next',

  actions: 'Actions',
  order: 'Order',
  sortHint: 'Shift-click to sort by more than one column',
  selectAll: 'Select all rows on this page',
  selectRow: (id) => `Select row ${id}`,
  dragToReorder: 'Drag to reorder',
  moveUp: 'Move up',
  moveDown: 'Move down',
  savingOrder: 'Saving order…',
  orderSaved: 'Order saved.',
  orderSaveFailed: 'The new order could not be saved.',
  reloading: 'Reloading…',

  restore: 'Restore',
  delete: 'Delete',
  deletePermanently: 'Delete permanently',
  deleteSelected: 'Delete selected',
  confirmDelete: (singular) => `Delete this ${singular}?`,
  confirmDeletePermanently: (singular) => `Permanently delete this ${singular}? This cannot be undone.`,
  confirmBulkDelete: (plural) => `Delete {n} ${plural.toLowerCase()}? This cannot be undone.`,
  selected: 'selected',
  clearSelection: 'Clear selection',
  dismiss: 'Dismiss',

  noPermissionCreate: (singular) => `You don’t have permission to add a ${singular}.`,
  noPermissionEdit: (singular) => `You don’t have permission to edit this ${singular}.`,
  noPermissionDelete: (singular) => `You don’t have permission to delete this ${singular}.`,
  noPermissionRestore: (singular) => `You don’t have permission to restore this ${singular}.`,
  noPermissionReorder: (plural) => `You don’t have permission to reorder ${plural.toLowerCase()}.`,
  notFound: (singular) => `That ${singular} no longer exists.`,
  saved: (singular) => `${cap(singular)} saved.`,
  deletedOne: (singular) => `${cap(singular)} deleted.`,
  restoredOne: (singular) => `${cap(singular)} restored.`,
  deletedMany: (count, noun) => `${count} ${noun.toLowerCase()} deleted.`,
  editConflict: (singular) =>
    `This ${singular} was changed by someone else while you were editing. Reload to see the current version — saving now would overwrite their changes.`,
  trashReorder: 'Deleted rows can’t be reordered.',

  choose: 'Choose…',
  noneOption: '— None —',
  invalidOption: (label) => `Choose a valid ${label.toLowerCase()}`,

  currentFile: 'Current file',
  removeFile: 'Remove this file',
  uploadFailed: 'The file could not be uploaded. Please try again.',
}

/** Layers overrides onto the defaults, later sources winning */
export const resolveMessages = (...overrides: (Partial<CmsMessages> | undefined)[]): CmsMessages =>
  Object.assign({}, defaultMessages, ...overrides.filter(Boolean))
