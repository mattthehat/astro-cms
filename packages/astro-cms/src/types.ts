import type { FieldConfig, FieldErrors, FieldOption } from '@mattthehat/astro-forms/server'
import type { CellVariant, Decorator } from './components/types'

// ── Field configuration (extends astro-forms) ────────────────────────────────

/** Named formatters for list/view values */
export type ColumnFormat = 'text' | 'date' | 'datetime' | 'bool' | 'currency'

/** Per-column list configuration when `list` is an object rather than `true` */
export type ColumnConfig = {
  label?: string
  format?: ColumnFormat
  /** Wrap the value in a pill/badge of this colour */
  pill?: CellVariant
  prefix?: string
  suffix?: string
  /** Full control over the rendered cell — overrides format/pill/prefix/suffix */
  decorate?: Decorator
}

/**
 * A CMS field: an astro-forms field plus the CMS-only flags that drive the
 * list table, view screen, search and sort.
 */
export type CmsField = FieldConfig & {
  /** Show as a list column; pass a ColumnConfig to control the rendering */
  list?: true | ColumnConfig
  /** Include on the create form (default true) */
  add?: boolean
  /** Include on the edit form (default true) */
  edit?: boolean
  /** Include on the view screen (default true) */
  view?: boolean
  /** Not a DB column — excluded from SELECTs and persisted rows */
  virtual?: boolean
  /** Column participates in the free-text search */
  search?: boolean
  /** Column header renders as a sort toggle */
  sort?: boolean
  /**
   * Derive this column's value from the whole row instead of reading it from
   * the DB. Implies `virtual` — nothing is selected or persisted for it — so
   * it is how a virtual field earns a place in the list table or view screen.
   */
  compute?: (row: CmsRow) => unknown
  /** Hide this column from the list by default; users re-show it via the column picker */
  hidden?: boolean
  /** Exclude from the CSV export even when listed */
  export?: boolean
  /**
   * Make this a foreign key to another table. The form offers the related rows
   * as a select, the submitted id is checked against them, and the list and
   * view show the related row's label instead of the raw id.
   */
  relation?: RelationConfig
  /**
   * Load this field's choices at request time instead of listing them in
   * `options` — from a table, an API, or depending on the user. Called at most
   * once per request. The choices fill the form control, bound what may be
   * submitted, label stored values in the list and view, and can feed a select
   * filter (`field`).
   */
  loadOptions?: (context: OptionsContext) => FieldOption[] | Promise<FieldOption[]>
}

/** What a `loadOptions` loader receives */
export type OptionsContext = {
  adapter: CmsAdapter
  /** The signed-in user from the run context, if any */
  user: { id: CmsId; [key: string]: unknown } | null
  request: Request
  url: URL
}

/** Where a relation field's choices and labels come from */
export type RelationConfig = {
  table: string
  /** The related table's key column; defaults to 'id' */
  idColumn?: string
  /** The column that names a related row, e.g. 'name' */
  labelColumn: string
  /** The related resource's route; labels then link to its view screen */
  basePath?: string
  /** Narrow the choices, e.g. `[{ type: 'bool', column: 'active' }]` */
  filters?: FilterState[]
  /** Order of the choices; defaults to the label, ascending */
  sort?: SortSpec
  /** Most choices loaded into the select; defaults to 500 */
  limit?: number
}

export type CmsFieldMap = Record<string, CmsField>

// ── Adapter interface ─────────────────────────────────────────────────────────

export type CmsRow = Record<string, unknown>

export type CmsId = number | string

/**
 * DB-agnostic filter state, parsed from URLSearchParams by the engine.
 * Adapters translate these into their own query language. `column` always
 * comes from trusted resource config, never from user input.
 */
export type FilterState =
  | { type: 'dateRange'; column: string; from?: string; to?: string }
  | { type: 'present'; column: string }
  | { type: 'bool'; column: string }
  | { type: 'select'; column: string; value: string }
  | { type: 'nonempty'; column: string; state: 'set' | 'unset' }

/** One ordering term */
export type SortSpec = { column: string; dir: 'asc' | 'desc' }

/** Everything an adapter needs to produce one page of list results */
export type ListQuery = {
  table: string
  idColumn: string
  /** SELECT list: id plus every non-virtual field */
  columns: string[]
  /** Free-text search over these columns (already trimmed, non-empty) */
  search?: { columns: string[]; term: string }
  filters: FilterState[]
  /**
   * The primary ordering. Always mirrors `order[0]`, so an adapter written
   * before multi-column sort existed keeps working — it just sorts by the
   * most significant column only.
   */
  sort?: SortSpec
  /** The full ordering, most significant first. Prefer this over `sort`. */
  order?: SortSpec[]
  limit: number
  offset: number
}

/** One row's new value for the ordering column */
export type PositionUpdate = { id: CmsId; value: number }

/** A persistence error mapped to field-level errors and/or a form-level message */
export type MappedError = {
  errors?: FieldErrors
  message?: string
}

/**
 * The persistence seam. The engine only ever talks to this interface, so the
 * core stays DB-agnostic; ship or write an adapter per backend.
 */
export interface CmsAdapter {
  findMany(q: ListQuery): Promise<{ rows: CmsRow[]; total: number }>
  findOne(table: string, idColumn: string, id: CmsId, columns: string[]): Promise<CmsRow | null>
  /**
   * Optional batch lookup of rows by id, used to label relation fields. Without
   * it the engine falls back to `findOne` per distinct id on the page.
   */
  findByIds?(table: string, idColumn: string, ids: CmsId[], columns: string[]): Promise<CmsRow[]>
  /** Returns the new row's id */
  create(table: string, data: CmsRow): Promise<CmsId>
  update(table: string, idColumn: string, id: CmsId, data: CmsRow): Promise<void>
  remove(table: string, idColumn: string, id: CmsId): Promise<void>
  /**
   * Optional bulk delete. Implement it to remove a selection in one statement;
   * without it the engine falls back to `remove` per id, which is correct but
   * issues one query each.
   */
  removeMany?(table: string, idColumn: string, ids: CmsId[]): Promise<void>
  /**
   * Optional batch position write for manual reordering. Implement it to apply
   * every change together (ideally in one transaction); without it the engine
   * falls back to `update` per row.
   */
  reorder?(table: string, idColumn: string, column: string, updates: PositionUpdate[]): Promise<void>
  /** Turn a thrown persistence error into friendly field/form errors */
  mapError(err: unknown, fields: CmsFieldMap): MappedError
}

// ── Upload storage ────────────────────────────────────────────────────────────

/**
 * Where uploaded files go. The engine hands each validated upload to `save` and
 * stores the string it returns in the field's column — a key, a path or a URL,
 * whatever `url` can turn back into a link.
 */
export interface CmsStorage {
  /** Persist a file and return the value to store for it */
  save(file: File, context: { table: string; field: string }): Promise<string>
  /** A browser-reachable URL for a stored value, used for thumbnails and links */
  url(stored: string): string
  /**
   * Optional. Delete a stored file once nothing references it: when it is
   * replaced or removed on edit, or its row is permanently deleted. Without it
   * old files are left in place.
   */
  remove?(stored: string): Promise<void>
}
