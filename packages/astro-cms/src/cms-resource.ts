import type { AstroCookies } from 'astro'
import type { FieldErrors, FormConfig } from '@mattthehat/astro-forms/server'
import { parseForm } from '@mattthehat/astro-forms/server'
import type { FieldOption } from '@mattthehat/astro-forms'
import type { CmsAdapter, CmsField, CmsFieldMap, CmsId, CmsRow, CmsStorage, FilterState, PositionUpdate, RelationConfig, SortSpec } from './types'
import type { CmsFilters, ResolvedFilters } from './filters'
import { filterStatesFrom } from './filters'
import { resolveMessages, pluralise, type CmsMessages } from './messages'
import CurrentFile from './components/CurrentFile.astro'
import type { Column, RowAction } from './components/types'
import {
  tableColumns, rowToFormValues, rowFromForm, formConfigFor, viewItemsFor,
  selectColumns, searchableColumns, sortableColumns, listableColumns,
  defaultVisibleColumns, applyComputed, exportColumns, toCsv, type ViewItem,
  type DisplayOptions, type RelationLabels,
} from './cms'
import { setFlash, takeFlash, type FlashItem } from './flash'

export type { FlashItem } from './flash'
export { pluralise } from './messages'

/** The signed-in user, if your app has one — passed through to hooks and gates */
export type CmsUser = { id: CmsId; [key: string]: unknown }

/** Request context handed to every hook */
export type CmsContext = {
  request: Request
  url: URL
  user: CmsUser | null
  /** Queue flash message(s) to show after the redirect */
  flash: (items: FlashItem[]) => void
}

// Best-effort form-value types for hook `data` (parsed values are strings/bools)
type FieldValueType<F extends CmsField> =
  F['type'] extends 'checkbox' ? (F['options'] extends object[] ? string[] : boolean)
  : F['type'] extends 'switch' ? boolean
  : F['type'] extends 'select' ? (F['multiple'] extends true ? string[] : string)
  : F['type'] extends 'file' ? File | string | null
  : string
export type ResourceData<FM extends CmsFieldMap> = { [K in keyof FM]: FieldValueType<FM[K]> }

/** Either nothing (use the default redirect) or a path to redirect to instead */
type HookRedirect = void | string | Promise<void | string>

/**
 * Lifecycle hooks wrap the default persistence operations. `before*` can
 * transform the row (insert/update) or short-circuit (delete, by returning a
 * redirect path). `after*` can queue flash and/or return a redirect to
 * override the default.
 */
export type CmsHooks<D> = {
  beforeInsert?: (row: CmsRow, ctx: CmsContext) => CmsRow | Promise<CmsRow>
  afterInsert?: (id: CmsId, data: D, ctx: CmsContext) => HookRedirect
  beforeUpdate?: (row: CmsRow, id: CmsId, ctx: CmsContext) => CmsRow | Promise<CmsRow>
  afterUpdate?: (id: CmsId, data: D, ctx: CmsContext) => HookRedirect
  beforeDelete?: (id: CmsId, ctx: CmsContext) => HookRedirect
  afterDelete?: (id: CmsId, ctx: CmsContext) => HookRedirect
  /** Custom POST handlers keyed by `?action=`, each returning a redirect path */
  actions?: Record<string, (id: CmsId | null, ctx: CmsContext) => string | Promise<string>>
  /**
   * Handlers for custom bulk actions, keyed by the BulkAction `key`. Receives
   * every selected id. The built-in 'delete' key is handled for you unless you
   * override it here.
   */
  bulk?: Record<string, (ids: CmsId[], ctx: CmsContext) => HookRedirect>
  /** Runs after a drag or move changed the manual order, with the ids whose position changed */
  afterReorder?: (ids: CmsId[], ctx: CmsContext) => void | Promise<void>
}

/**
 * Marks a resource as a child scoped to a parent row (e.g. users belonging to
 * an account). When a scope value is supplied at run time the list is filtered
 * to that parent, new rows are stamped with it, and every edit/view/delete is
 * refused for a row that belongs to a different parent.
 */
export type ScopeConfig = {
  /** The foreign-key column on this table, e.g. 'account_id'. Also the run-context scope key. */
  column: string
  /** Describe the parent for the breadcrumb and back links (navigation only) */
  parent?: {
    table: string
    idColumn: string
    /** The parent resource's route, e.g. '/admin/accounts' */
    basePath: string
    /** Column on the parent row to show in the breadcrumb; falls back to its id */
    labelColumn?: string
    /** Singular noun for the parent, e.g. 'account' */
    singular?: string
    /** Plural noun for the parent list link; derived from `singular` if omitted */
    plural?: string
  }
}

/** A link from a parent row to one of its scoped child resources */
export type ChildLink = {
  label: string
  /** The child resource's route, e.g. '/admin/users' */
  basePath: string
  /** Query param the child reads its scope from; defaults to the parent's id column */
  param?: string
  /** lucide icon name */
  icon?: string
}

/** Breadcrumb + heading context handed to the view when a child is scoped */
export type ScopeNav = {
  /** e.g. 'Acme Ltd' — how the parent row is named */
  parentLabel: string
  /** Link to the parent list, e.g. '/admin/accounts' */
  parentListHref: string
  /** Link to the parent's view screen */
  parentViewHref: string
  /** Parent list link text, e.g. 'Accounts' */
  parentListLabel: string
}

/** A button offered above the table once rows are selected */
export type BulkAction = {
  key: string
  label: string
  /** lucide icon name */
  icon?: string
  variant?: 'primary' | 'danger'
  /** Shown in a confirm() before the POST; `{n}` is replaced with the count */
  confirm?: string
}

/** One config object drives the whole resource: list, forms, view, persistence. */
export type ResourceConfig<FM extends CmsFieldMap = CmsFieldMap> = {
  table: string
  idColumn: string
  /** Route this resource lives at, e.g. '/admin/gigs' */
  basePath: string
  /** Lower-case singular noun, e.g. 'gig'. Plural is derived unless overridden. */
  singular: string
  plural?: string
  /** Field definitions — drive the forms, table columns, view, search and sort */
  fields: FM
  filters?: CmsFilters | (() => CmsFilters | Promise<CmsFilters>)
  defaultSort?: SortSpec | SortSpec[]
  /** Rows per page. Defaults to the first of `perPageOptions`, or 10 without them */
  perPage?: number
  /**
   * Offer a page-size picker with these choices. Only a value from this list is
   * accepted from `?perPage=`, so the query string can't ask for a huge page.
   * `perPage` is added to the choices if it isn't one of them.
   */
  perPageOptions?: number[]
  /**
   * How the list fits a narrow screen (under about 40rem of width): `cards`
   * (default) shows each row as a labelled card; `scroll` keeps the table and
   * scrolls it sideways.
   */
  mobile?: 'cards' | 'scroll'
  /** Offer a CSV export of the current filtered/sorted list */
  csv?: boolean | { filename?: string; maxRows?: number }
  /**
   * Turn deletes into a timestamp write on this column instead of a real
   * DELETE. The list then hides those rows and offers a Deleted view they can
   * be restored from.
   */
  softDelete?: { column: string }
  /** Columns to stamp with the current time on insert and update */
  timestamps?: { created?: string; updated?: string }
  /**
   * Reject an edit whose underlying row changed since the form was loaded,
   * comparing this column (a version number, or an updated-at timestamp).
   */
  concurrency?: { column: string }
  /**
   * Bulk actions offered once rows are selected. Return [] to disable
   * selection entirely. Defaults to a single Delete when `canDelete` allows it.
   */
  bulkActions?: (ctx: CmsContext) => BulkAction[]
  /**
   * Let users put rows in a manual order, by dragging or with move up/down
   * buttons. `column` holds each row's numeric position (lowest first) and need
   * not be a field. Without this, reordering is unavailable.
   */
  reorder?: { column: string }
  /** Make this a child resource scoped to a parent row (see ScopeConfig) */
  scope?: ScopeConfig
  /** Links from each row of this (parent) resource to its scoped children */
  children?: ChildLink[]
  hooks?: CmsHooks<ResourceData<FM>>
  /**
   * Gate creating new rows on the current user. When it returns false the
   * "new" CTA is hidden and the create form/submit is blocked server-side.
   */
  canCreate?: (ctx: CmsContext) => boolean
  /**
   * Gate editing existing rows on the current user. When it returns false the
   * Edit row action and the view screen's Edit CTA are hidden, and the edit
   * form/submit is blocked server-side. Use for read-only resources.
   */
  canEdit?: (ctx: CmsContext) => boolean
  /**
   * Gate deleting rows on the current user. When it returns false the Delete
   * row action is hidden and the delete POST is blocked server-side.
   */
  canDelete?: (ctx: CmsContext) => boolean
  /** Override the row actions; receives request context (for the current user) */
  rowActions?: (ctx: CmsContext) => RowAction[]
  labels?: { newHeading?: string; newCta?: string; createSubmit?: string; createNote?: string }
  /** Override any UI text for this resource; wins over the run context's `messages` */
  messages?: Partial<CmsMessages>
}

/** Identity helper so a resource's field types are inferred for its hooks */
export const defineResource = <FM extends CmsFieldMap>(config: ResourceConfig<FM>): ResourceConfig<FM> => config

/** Everything runCmsResource needs from the current request, plus the adapter */
export type CmsRunContext = {
  request: Request
  url: URL
  user?: CmsUser | null
  cookies: AstroCookies
  adapter: CmsAdapter
  /**
   * Scope values for a child resource, keyed by column, e.g. `{ account_id: 42 }`.
   * The consumer reads these from the request (a query param, a route param, the
   * session) and passes them in. Only the column named by `config.scope` is used.
   */
  scope?: Record<string, CmsId>
  /** Override any UI text (and the locale/currency) for every resource you run with it */
  messages?: Partial<CmsMessages>
  /** Where uploads from `type: 'file'` fields are saved; required when a resource has one */
  storage?: CmsStorage
}

export type ListingData = {
  rows: CmsRow[]
  page: number
  totalPages: number
  total: number
  perPage: number
}

/** Fields present in every mode so the view can preserve and describe a scope */
type ScopedState = {
  /**
   * The scope as a query string (e.g. `account_id=42`), or '' when unscoped.
   * The view appends it to the links it builds so navigating a child keeps the
   * parent context. Engine-built links (row actions, form action) already carry it.
   */
  scopeQuery: string
  /** Breadcrumb context when this is a scoped child; absent otherwise */
  scopeNav?: ScopeNav
  /** Every piece of UI text, already merged from defaults, run context and resource */
  messages: CmsMessages
  /** Queued flash messages, taken from the cookie by `runCmsResource` */
  flashes?: FlashItem[]
}

/** What the list view needs to offer manual reordering */
export type ReorderState = {
  /** The user may reorder here: they can edit, and this isn't the trash view */
  available: boolean
  /** Drag handles and move buttons are shown: available, and the list is in manual order */
  active: boolean
  /** POST target for a drag, sent the page's ids in their new order */
  action: string
  /** POST target for the move buttons; the view appends `&id=` */
  moveAction: string
  /** Switches the list back to manual order when sorted by something else */
  manualHref: string
}

export type CmsState =
  | (ScopedState & {
      mode: 'list'
      listing: ListingData
      /** Relation filters arrive resolved into selects with their options */
      filters: ResolvedFilters
      searchColumns: string[]
      /** The full ordering, most significant first */
      order: SortSpec[]
      actions: RowAction[]
      columns: Column[]
      canCreate: boolean
      /** Name of the id column, so the table can value its selection checkboxes */
      idColumn: string
      /** Every column that could be shown, for the column picker */
      allColumns: { key: string; label: string; hidden: boolean }[]
      /** The keys currently shown */
      visibleColumns: string[]
      /** Page-size choices; empty when no picker was configured */
      perPageOptions: number[]
      /** Bulk actions available; empty means no selection checkboxes */
      bulkActions: BulkAction[]
      /** Whether to offer the CSV export button */
      csv: boolean
      /** Soft delete is configured, so a Deleted/Active toggle is available */
      softDelete: boolean
      /** Currently showing soft-deleted rows */
      trash: boolean
      /** Manual ordering controls; absent unless the resource sets `reorder` */
      reorder?: ReorderState
    })
  | (ScopedState & {
      mode: 'form'
      formMode: 'create' | 'edit'
      form: ReturnType<typeof formConfigFor>
      values: Record<string, string | boolean>
      errors: FieldErrors
      serverError?: string
    })
  | (ScopedState & { mode: 'view'; id: CmsId; items: ViewItem[]; canEdit: boolean })

/**
 * A ready-made Response the page should return as-is — currently only the CSV
 * export. Pages handle it with `if ('response' in result) return result.response`.
 */
export type CmsResult = { redirect: string } | { response: Response } | { state: CmsState }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * Reads `?id=` while preserving non-numeric ids (UUIDs, slugs). Digit-only
 * values become numbers so integer-keyed tables behave exactly as before;
 * anything else — including ids too long to hold as a safe integer, e.g.
 * bigint keys — stays a string rather than being mangled by Number().
 */
const parseId = (raw: string | null): CmsId | null => {
  if (raw === null) return null
  const value = raw.trim()
  if (value === '') return null
  return /^-?\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : value
}

/**
 * Reads the ordering from `?sort=`. Accepts the multi-column form
 * (`city:asc,likes:desc`) and the original single-column form (`?sort=city&dir=asc`).
 * Unknown or non-sortable columns are dropped, so the query string can never
 * name a column the config didn't mark sortable.
 */
const parseOrder = (params: URLSearchParams, sortable: string[], fallback: SortSpec[]): SortSpec[] => {
  const raw = params.get('sort')
  if (!raw) return fallback

  const dirParam = params.get('dir')
  const order: SortSpec[] = []
  const seen = new Set<string>()

  for (const term of raw.split(',')) {
    const [column, dir] = term.split(':')
    const key = column?.trim()
    if (!key || seen.has(key) || !sortable.includes(key)) continue
    seen.add(key)
    // `?dir=` applies to the single-column form only
    const d = dir?.trim() ?? (order.length === 0 ? dirParam : null)
    order.push({ column: key, dir: d === 'desc' ? 'desc' : 'asc' })
  }

  return order.length > 0 ? order : fallback
}

/** Page size, restricted to the configured choices so `?perPage=` can't ask for the whole table */
const parsePerPage = (params: URLSearchParams, options: number[], fallback: number): number => {
  const requested = Number(params.get('perPage'))
  return options.includes(requested) ? requested : fallback
}

/**
 * Visible column keys from `?cols=`, intersected with what's actually listable.
 * Accepts both the comma form (`?cols=a,b`, which is what a shared link looks
 * like) and the repeated form (`?cols=a&cols=b`), which is what the column
 * picker's checkbox group actually submits.
 */
const parseColumns = (params: URLSearchParams, listable: string[], fallback: string[]): string[] => {
  const raw = params.getAll('cols')
  if (raw.length === 0) return fallback
  const chosen = [...new Set(raw.flatMap((value) => value.split(',')).map((c) => c.trim()))]
    .filter((c) => listable.includes(c))
  // An empty or entirely bogus selection would render a table with no columns
  return chosen.length > 0 ? chosen : fallback
}

/**
 * Normalises a concurrency column's value into a short token safe to round-trip
 * through the form's action URL. Dates go via epoch millis so formatting
 * differences can't produce a spurious mismatch.
 */
const versionToken = (value: unknown): string =>
  value instanceof Date ? String(value.getTime()) : String(value ?? '')

/**
 * Points an edit form at a URL carrying the row's version token, so the token
 * comes back with the submission without needing a hidden field (which would
 * mean reading the request body before parseForm gets it).
 */
const versionedForm = (form: FormConfig, basePath: string, id: CmsId, token: string, scopeSuffix = ''): FormConfig => ({
  ...form,
  action: `${basePath}?action=edit&id=${encodeURIComponent(String(id))}&_v=${encodeURIComponent(token)}${scopeSuffix}`,
})

/** Drops the scope (FK) field from a form — it is set from the parent, not typed in */
const hideScopeField = (form: FormConfig, column: string | undefined): FormConfig => {
  if (!column || !(column in form.fields)) return form
  const { [column]: _removed, ...rest } = form.fields
  return { ...form, fields: rest }
}

/** The resource's plural noun: `plural` if set, else derived through the messages' `plural` */
export const resourcePlural = (config: ResourceConfig, messages?: CmsMessages): string =>
  config.plural ?? (messages?.plural ?? pluralise)(config.singular)

/** Ids reach the URL escaped, so slug/UUID keys survive the round trip */
const idParam = (row: CmsRow, idColumn: string) => encodeURIComponent(String(row[idColumn]))

const defaultActions = (
  config: Pick<ResourceConfig, 'basePath' | 'idColumn' | 'singular' | 'children'>,
  m: CmsMessages,
  canEdit: boolean,
  canDelete: boolean,
  trash = false,
  /** Appended to every self-link so a scoped child keeps its parent context */
  scopeQuery = ''
): RowAction[] => {
  const suffix = scopeQuery ? `&${scopeQuery}` : ''
  return [
  // Deleted rows are restored, not edited
  ...(trash && canDelete
    ? [{
        label: m.restore,
        icon: 'lucide:rotate-ccw',
        formAction: (row) => `${config.basePath}?action=restore&trash=1&id=${idParam(row, config.idColumn)}${suffix}`,
      } as RowAction]
    : []),
  // Edit is dropped for read-only resources (canEdit === false)
  ...(canEdit && !trash
    ? [{ label: m.edit, icon: 'lucide:pencil', href: (row) => `${config.basePath}?action=edit&id=${idParam(row, config.idColumn)}${suffix}` } as RowAction]
    : []),
  // Links into each child resource, scoped to this row (e.g. "Manage users")
  ...((config.children ?? []).map((child) => ({
    label: child.label,
    icon: child.icon,
    href: (row) => `${child.basePath}?${child.param ?? config.idColumn}=${idParam(row, config.idColumn)}`,
  } as RowAction))),
  // Likewise Delete, for resources the user may not remove from
  ...(canDelete
    ? [{
        label: trash ? m.deletePermanently : m.delete,
        icon: 'lucide:trash-2',
        variant: 'danger',
        // trash=1 tells the engine this is the real delete, not another soft one
        formAction: (row) => `${config.basePath}?action=delete${trash ? '&trash=1' : ''}&id=${idParam(row, config.idColumn)}${suffix}`,
        confirm: trash ? m.confirmDeletePermanently(config.singular) : m.confirmDelete(config.singular),
      } as RowAction]
    : []),
  ]
}

/**
 * Runs a CMS resource for the current request. Handles delete/create/edit and
 * custom actions (returning a redirect) or returns the view state for the
 * list/form/view. All logic lives here so resource pages stay declarative.
 */
export const runCmsResource = async <FM extends CmsFieldMap>(
  config: ResourceConfig<FM>,
  ctx: CmsRunContext
): Promise<CmsResult> => {
  const result = await runResource(config, ctx)
  // Taken here, in the page's frontmatter, not in <Cms />: Astro has sent the
  // headers by the time a component renders, too late to clear the cookie, and
  // the messages would show again on the next pages. Only when a page is about
  // to render, so messages queued before a redirect survive it.
  if ('state' in result) result.state.flashes = takeFlash(ctx.cookies)
  return result
}

const runResource = async <FM extends CmsFieldMap>(
  config: ResourceConfig<FM>,
  ctx: CmsRunContext
): Promise<CmsResult> => {
  const { table, idColumn, basePath, singular, fields, hooks, softDelete, timestamps, concurrency } = config
  type D = ResourceData<FM>

  const { request, url, adapter, storage } = ctx
  const params = url.searchParams
  const m = resolveMessages(ctx.messages, config.messages)
  const plural = config.plural ?? m.plural(singular)

  // ── Scope (child resources) ───────────────────────────────────────────────
  // A scoped resource is pinned to a parent row: `config.scope.column` names the
  // FK, and the value comes from the run context. When absent the resource
  // behaves normally (an unscoped, all-rows view).
  const scopeColumn = config.scope?.column
  const scopeValue = scopeColumn ? ctx.scope?.[scopeColumn] : undefined
  const scoped = scopeColumn !== undefined && scopeValue !== undefined && scopeValue !== ''
  /** The scope as a query string, appended to self-links so navigation keeps it */
  const scopeQuery = scoped ? `${scopeColumn}=${encodeURIComponent(String(scopeValue))}` : ''
  const scopeSuffix = scopeQuery ? `&${scopeQuery}` : ''
  /**
   * The list URL to return to after a mutation: the current list state, with
   * the scope value from the run context pinned on. Pinning (rather than relying
   * on the URL to carry it) keeps the redirect correct however the consumer
   * supplied the scope — query param, route param or session.
   */
  const scopedList = (page?: number) => {
    const keep = new URLSearchParams(params)
    keep.delete('action')
    keep.delete('id')
    keep.delete('_v')
    if (scoped) keep.set(scopeColumn!, String(scopeValue))
    // A move can carry a row onto another page; follow it there
    if (page !== undefined) {
      if (page > 1) keep.set('page', String(page))
      else keep.delete('page')
    }
    const query = keep.toString()
    return query ? `${basePath}?${query}` : basePath
  }

  const reorderColumn = config.reorder?.column

  // The soft-delete, concurrency, scope and ordering columns are read back, so they must be selected
  const select = [...new Set([
    ...selectColumns(fields, idColumn),
    ...(softDelete ? [softDelete.column] : []),
    ...(concurrency ? [concurrency.column] : []),
    ...(scopeColumn ? [scopeColumn] : []),
    ...(reorderColumn ? [reorderColumn] : []),
  ])]
  const cms: CmsContext = { request, url, user: ctx.user ?? null, flash: (items) => setFlash(ctx.cookies, items) }
  const action = params.get('action') // null | 'new' | 'edit' | 'view' | 'delete' | 'restore' | 'bulk' | 'export' | custom
  const id = parseId(params.get('id'))
  const isFormView = action === 'new' || (action === 'edit' && id !== null)
  const post = request.method === 'POST'
  const canCreate = config.canCreate ? config.canCreate(cms) : true
  const canEdit = config.canEdit ? config.canEdit(cms) : true
  const canDelete = config.canDelete ? config.canDelete(cms) : true
  /** Viewing the soft-deleted rows rather than the live ones */
  const trash = softDelete !== undefined && params.get('trash') === '1'

  /** Whether a row read back from the adapter is soft-deleted */
  const isDeleted = (row: CmsRow): boolean =>
    softDelete !== undefined && row[softDelete.column] !== null && row[softDelete.column] !== undefined && row[softDelete.column] !== ''

  /**
   * Confirms a row belongs to the current scope. A forged `?id=` pointing at
   * another parent's row must not be editable, viewable or deletable, so every
   * single-row mutation runs this first. Unscoped resources always pass.
   */
  const inScope = async (rowId: CmsId): Promise<boolean> => {
    if (!scoped) return true
    const row = await adapter.findOne(table, idColumn, rowId, [idColumn, scopeColumn!])
    return row !== null && String(row[scopeColumn!]) === String(scopeValue)
  }

  // ── Manual ordering ───────────────────────────────────────────────────────
  // Positions are compared within the "group": the whole table, or just the
  // current parent's rows when scoped. Soft-deleted rows stay in the group so a
  // restored row keeps a distinct position.
  const groupFilters: FilterState[] = scoped ? [{ type: 'select', column: scopeColumn!, value: String(scopeValue) }] : []
  const manualOrder: SortSpec[] = reorderColumn
    ? [{ column: reorderColumn, dir: 'asc' }, { column: idColumn, dir: 'asc' }]
    : []
  const EVERY_ROW = Number.MAX_SAFE_INTEGER

  const writePositions = async (updates: PositionUpdate[]) => {
    if (updates.length === 0) return
    if (adapter.reorder) {
      await adapter.reorder(table, idColumn, reorderColumn!, updates)
    } else {
      for (const { id: rowId, value } of updates) await adapter.update(table, idColumn, rowId, { [reorderColumn!]: value })
    }
  }

  /**
   * Every row in the group with its position, keyed by stringified id. Reorders
   * work by swapping existing position values between rows, which needs them to
   * be distinct numbers — so a group with missing or shared positions (rows that
   * predate `reorder`, say) is first renumbered 1..n in its current order.
   */
  const loadPositions = async (): Promise<Map<string, { id: CmsId; value: number }>> => {
    const { rows } = await adapter.findMany({
      table, idColumn, columns: [idColumn, reorderColumn!], filters: groupFilters,
      sort: manualOrder[0], order: manualOrder, limit: EVERY_ROW, offset: 0,
    })
    const ranked = rows.map((row, i) => {
      const raw = row[reorderColumn!]
      const value = raw === null || raw === undefined || raw === '' ? NaN : Number(raw)
      return { id: row[idColumn] as CmsId, value, i }
    })
    const values = ranked.map((r) => r.value)
    const sound = values.every(Number.isFinite) && new Set(values).size === values.length

    if (!sound) {
      // Missing positions go last; otherwise keep the adapter's order (position, then id)
      ranked.sort((a, b) => {
        const fa = Number.isFinite(a.value)
        const fb = Number.isFinite(b.value)
        if (fa !== fb) return fa ? -1 : 1
        return (fa && a.value !== b.value ? a.value - b.value : 0) || a.i - b.i
      })
      const updates: PositionUpdate[] = []
      ranked.forEach((r, i) => {
        if (r.value !== i + 1) updates.push({ id: r.id, value: i + 1 })
        r.value = i + 1
      })
      await writePositions(updates)
    }

    return new Map(ranked.map((r) => [String(r.id), { id: r.id, value: r.value }]))
  }

  /** The position a new row takes: one past the group's highest */
  const nextPosition = async (): Promise<number> => {
    const { rows } = await adapter.findMany({
      table, idColumn, columns: [reorderColumn!],
      filters: [...groupFilters, { type: 'present', column: reorderColumn! }],
      sort: { column: reorderColumn!, dir: 'desc' }, order: [{ column: reorderColumn!, dir: 'desc' }],
      limit: 1, offset: 0,
    })
    const highest = Number(rows[0]?.[reorderColumn!])
    return Number.isFinite(highest) ? Math.floor(highest) + 1 : 1
  }

  /** Builds the breadcrumb for a scoped child, fetching the parent row to name it */
  const buildScopeNav = async (): Promise<ScopeNav | undefined> => {
    const parent = config.scope?.parent
    if (!scoped || !parent) return undefined
    const cols = [...new Set([parent.idColumn, ...(parent.labelColumn ? [parent.labelColumn] : [])])]
    const row = await adapter.findOne(parent.table, parent.idColumn, scopeValue!, cols)
    const label = parent.labelColumn && row ? String(row[parent.labelColumn] ?? scopeValue) : String(scopeValue)
    return {
      parentLabel: label,
      parentListHref: parent.basePath,
      parentListLabel: cap(parent.plural ?? (parent.singular ? m.plural(parent.singular) : 'parent')),
      parentViewHref: `${parent.basePath}?action=view&id=${encodeURIComponent(String(scopeValue))}`,
    }
  }

  // ── Relations ─────────────────────────────────────────────────────────────
  const relationFields = Object.entries(fields).filter(([, f]) => f.relation) as [string, CmsField & { relation: RelationConfig }][]
  const relationChoices = new Map<RelationConfig, Promise<FieldOption[]>>()

  /** A relation's choices, loaded once per request however many times they're needed */
  const optionsFor = (rel: RelationConfig): Promise<FieldOption[]> => {
    if (!relationChoices.has(rel)) {
      const relId = rel.idColumn ?? 'id'
      const sort = rel.sort ?? { column: rel.labelColumn, dir: 'asc' as const }
      relationChoices.set(rel, adapter.findMany({
        table: rel.table, idColumn: relId, columns: [relId, rel.labelColumn],
        filters: rel.filters ?? [], sort, order: [sort], limit: rel.limit ?? 500, offset: 0,
      }).then(({ rows }) => rows.map((row) => ({ value: String(row[relId]), label: String(row[rel.labelColumn] ?? row[relId]) }))))
    }
    return relationChoices.get(rel)!
  }

  /** Looks up the related rows' labels for every relation field the rows mention */
  const labelsFor = async (rows: CmsRow[]): Promise<RelationLabels> => {
    const labels: RelationLabels = {}
    for (const [key, field] of relationFields) {
      const rel = field.relation
      const relId = rel.idColumn ?? 'id'
      const ids = [...new Set(rows.map((row) => row[key]).filter((v) => v !== null && v !== undefined && v !== '').map(String))]
      const map = new Map<string, string>()
      if (ids.length > 0) {
        const typed = ids.map((each) => parseId(each)!)
        const found = adapter.findByIds
          ? await adapter.findByIds(rel.table, relId, typed, [relId, rel.labelColumn])
          : (await Promise.all(typed.map((each) => adapter.findOne(rel.table, relId, each, [relId, rel.labelColumn])))).filter((r): r is CmsRow => r !== null)
        for (const row of found) map.set(String(row[relId]), String(row[rel.labelColumn] ?? row[relId]))
      }
      labels[key] = map
    }
    return labels
  }

  /**
   * Turns relation fields on a form into selects of their choices. On edit a
   * current value the choices no longer include (filtered out, or past the
   * limit) is kept as an option, so saving unrelated changes doesn't clear it.
   */
  const withRelations = async (form: FormConfig, current: CmsRow | null): Promise<FormConfig> => {
    const next = { ...form, fields: { ...form.fields } }
    for (const [key, field] of relationFields) {
      if (!(key in next.fields)) continue
      const rel = field.relation
      const options = [...(await optionsFor(rel))]
      const stored = current?.[key]
      if (stored !== null && stored !== undefined && stored !== '' && !options.some((o) => o.value === String(stored))) {
        const labels = await labelsFor([current!])
        options.unshift({ value: String(stored), label: labels[key]?.get(String(stored)) ?? String(stored) })
      }
      const required = field.rules?.required === true
      next.fields[key] = {
        ...field,
        type: field.type === 'radio' ? 'radio' : 'select',
        options: required || field.type === 'radio' ? options : [{ value: '', label: m.noneOption }, ...options],
        placeholder: required ? field.placeholder ?? m.choose : field.placeholder,
      }
    }
    return next
  }

  // ── Choices (static, loaded and related) ─────────────────────────────────
  const loadedChoices = new Map<string, Promise<FieldOption[]>>()

  /** A field's `loadOptions` result, fetched at most once per request */
  const loadedOptionsFor = (key: string): Promise<FieldOption[]> => {
    if (!loadedChoices.has(key)) {
      loadedChoices.set(key, Promise.resolve(fields[key].loadOptions!({ adapter, user: cms.user, request, url })))
    }
    return loadedChoices.get(key)!
  }

  /** A field's choices wherever they come from, or undefined for a free-form field */
  const choicesFor = async (key: string): Promise<FieldOption[] | undefined> => {
    const field = fields[key]
    if (!field) return undefined
    if (field.relation) return optionsFor(field.relation)
    if (field.loadOptions) return loadedOptionsFor(key)
    return field.options
  }

  /** Loaded choices as value → label maps, so stored values show as labels */
  const optionLabelsFor = async (keys: string[]): Promise<RelationLabels> => {
    const labels: RelationLabels = {}
    for (const key of keys) {
      if (!fields[key]?.loadOptions || fields[key].relation) continue
      labels[key] = new Map((await loadedOptionsFor(key)).map((o) => [o.value, o.label]))
    }
    return labels
  }

  /** Controls whose submitted value must be one of their `options` */
  const CHOICE_TYPES = new Set(['select', 'radio', 'checkbox'])

  /**
   * Fills loaded choices into the form. On edit, a stored value the choices no
   * longer include is kept as an option, so an unrelated save doesn't clear it
   * or fail validation.
   */
  const withOptions = async (form: FormConfig, current: CmsRow | null): Promise<FormConfig> => {
    const next = { ...form, fields: { ...form.fields } }
    for (const [key, field] of Object.entries(next.fields)) {
      const source = fields[key]
      if (!source || source.relation || (!source.loadOptions && !field.options)) continue
      const options = source.loadOptions ? [...(await loadedOptionsFor(key))] : [...(field.options ?? [])]
      const stored = current?.[key]
      if (typeof stored === 'string' || typeof stored === 'number') {
        if (String(stored) !== '' && !options.some((o) => o.value === String(stored))) {
          options.unshift({ value: String(stored), label: String(stored) })
        }
      }
      next.fields[key] = { ...field, options }
    }
    return next
  }

  // ── Uploads ───────────────────────────────────────────────────────────────
  const fileKeys = Object.entries(fields).filter(([, f]) => f.type === 'file').map(([key]) => key)
  const isStored = (v: unknown): v is string => typeof v === 'string' && v !== ''
  const fileUrl = (stored: string) => (storage ? storage.url(stored) : stored)
  const removeKey = (key: string) => `${key}__remove`
  const display = (relationLabels?: RelationLabels, optionLabels?: RelationLabels): DisplayOptions =>
    ({ messages: m, relationLabels, optionLabels, fileUrl })

  /** Deletes stored files nothing references any more; a failure here must not undo the save */
  const discardFiles = async (stored: string[]) => {
    if (!storage?.remove) return
    for (const each of stored) {
      await storage.remove(each).catch((err) => console.error('astro-cms: could not remove file', each, err))
    }
  }

  /** The stored files of rows about to be permanently deleted */
  const storedFilesOf = async (ids: CmsId[]): Promise<string[]> => {
    if (fileKeys.length === 0 || !storage?.remove) return []
    const columns = [idColumn, ...fileKeys]
    const rows = adapter.findByIds
      ? await adapter.findByIds(table, idColumn, ids, columns)
      : (await Promise.all(ids.map((each) => adapter.findOne(table, idColumn, each, columns)))).filter((r): r is CmsRow => r !== null)
    return rows.flatMap((row) => fileKeys.map((key) => row[key]).filter(isStored))
  }

  /**
   * Readies upload fields on a form. Uploads not saved by astro-forms itself
   * (`saveTo`) need storage. On edit, a field that already holds a file stops
   * being required — leaving the input empty keeps it — and gains a preview with
   * a Remove checkbox.
   */
  const withUploads = (form: FormConfig, current: CmsRow | null): FormConfig => {
    const next: FormConfig = { ...form, fields: {} }
    for (const [key, field] of Object.entries(form.fields)) {
      if (field.type !== 'file') {
        next.fields[key] = field
        continue
      }
      if (!field.saveTo && !storage) {
        throw new Error(`astro-cms: "${key}" is a file field, so runCmsResource needs a \`storage\` (or set saveTo on the field).`)
      }
      if (field.multiple) {
        throw new Error(`astro-cms: "${key}" sets multiple, but upload fields hold a single file.`)
      }
      const stored = current?.[key]
      if (!isStored(stored)) {
        next.fields[key] = field
        continue
      }
      next.fields[key] = { ...field, rules: field.rules ? { ...field.rules, required: false } : undefined }
      next.fields[removeKey(key)] = {
        type: 'custom',
        label: m.currentFile,
        width: field.width,
        component: CurrentFile,
        props: {
          url: fileUrl(stored),
          fileName: stored.split('/').pop() ?? stored,
          image: /\.(avif|gif|jpe?g|png|svg|webp)$/i.test(stored),
          removeLabel: m.removeFile,
        },
        parse: (formData: FormData, name: string) => formData.get(name) === 'on',
      }
    }
    return next
  }

  const bulkActions: BulkAction[] = config.bulkActions
    ? config.bulkActions(cms)
    : canDelete
      ? [{
          key: 'delete',
          label: trash ? m.deletePermanently : m.deleteSelected,
          icon: 'lucide:trash-2',
          variant: 'danger',
          confirm: m.confirmBulkDelete(plural),
        }]
      : []

  // Block the create form (GET render and POST submit) when not permitted
  if (action === 'new' && !canCreate) {
    cms.flash([{ variant: 'error', message: m.noPermissionCreate(singular) }])
    return { redirect: basePath }
  }

  // Block the edit form (GET render and POST submit) when not permitted
  if (action === 'edit' && !canEdit) {
    cms.flash([{ variant: 'error', message: m.noPermissionEdit(singular) }])
    return { redirect: basePath }
  }

  // ── Mutations ──────────────────────────────────────────────────────────────

  if (post && action && hooks?.actions?.[action]) {
    return { redirect: await hooks.actions[action](id, cms) }
  }

  if (post && action === 'delete' && id !== null) {
    // Blocked server-side, not just hidden in the UI — the POST is forgeable
    if (!canDelete) {
      cms.flash([{ variant: 'error', message: m.noPermissionDelete(singular) }])
      return { redirect: scopedList() }
    }
    // A forged id belonging to another parent must not be deletable
    if (!(await inScope(id))) return { redirect: scopedList() }
    const blocked = await hooks?.beforeDelete?.(id, cms)
    if (typeof blocked === 'string') return { redirect: blocked }
    // In the trash view Delete means "really delete"; elsewhere soft delete stamps the column
    if (softDelete && !trash) {
      await adapter.update(table, idColumn, id, { [softDelete.column]: new Date() })
    } else {
      // A soft-deleted row can be restored, so its files only go with a real delete
      const orphans = await storedFilesOf([id])
      await adapter.remove(table, idColumn, id)
      await discardFiles(orphans)
    }
    const after = await hooks?.afterDelete?.(id, cms)
    if (typeof after === 'string') return { redirect: after }
    cms.flash([{ variant: 'success', message: m.deletedOne(singular) }])
    return { redirect: scopedList() }
  }

  if (post && action === 'restore' && id !== null && softDelete) {
    if (!canDelete) {
      cms.flash([{ variant: 'error', message: m.noPermissionRestore(singular) }])
      return { redirect: scopedList() }
    }
    if (!(await inScope(id))) return { redirect: scopedList() }
    await adapter.update(table, idColumn, id, { [softDelete.column]: null })
    cms.flash([{ variant: 'success', message: m.restoredOne(singular) }])
    return { redirect: scopedList() }
  }

  if (post && action === 'bulk') {
    // No parseForm here, so the body is ours to read directly
    const body = await request.formData()
    const submitted = body.getAll('ids').map((v) => parseId(String(v))).filter((v): v is CmsId => v !== null)
    const key = String(body.get('bulk') ?? '')
    const chosen = bulkActions.find((a) => a.key === key)

    // Drop any forged id that belongs to another parent before touching anything
    const ids = scoped
      ? (await Promise.all(submitted.map(async (each) => ((await inScope(each)) ? each : null)))).filter((v): v is CmsId => v !== null)
      : submitted

    if (!chosen || ids.length === 0) return { redirect: scopedList() }

    const custom = hooks?.bulk?.[key]
    if (custom) {
      const r = await custom(ids, cms)
      if (typeof r === 'string') return { redirect: r }
      return { redirect: scopedList() }
    }

    if (key === 'delete') {
      if (softDelete && !trash) {
        for (const each of ids) await adapter.update(table, idColumn, each, { [softDelete.column]: new Date() })
      } else {
        const orphans = await storedFilesOf(ids)
        if (adapter.removeMany) {
          await adapter.removeMany(table, idColumn, ids)
        } else {
          // Adapters may skip removeMany; one delete each is slower but correct
          for (const each of ids) await adapter.remove(table, idColumn, each)
        }
        await discardFiles(orphans)
      }
      cms.flash([{ variant: 'success', message: m.deletedMany(ids.length, ids.length === 1 ? singular : plural) }])
    }

    return { redirect: scopedList() }
  }

  if (isFormView) {
    const creating = action === 'new'
    const scopeNav = await buildScopeNav()
    const notFound = (): CmsResult => {
      cms.flash([{ variant: 'warning', message: m.notFound(singular) }])
      return { redirect: scopedList() }
    }

    // A forged edit id belonging to another parent must not resolve
    if (!creating && id !== null && !(await inScope(id))) return notFound()

    // The row as stored: prefills the form, previews its files, keeps its relation
    // choice valid, and is what the concurrency check compares against
    const current = creating || id === null ? null : await adapter.findOne(table, idColumn, id, select)
    if (!creating && (!current || isDeleted(current))) return notFound()

    // The scope column is set from the parent, never edited on the form
    const formCfg = withUploads(
      await withOptions(
        await withRelations(hideScopeField(formConfigFor(fields, creating ? 'add' : 'edit'), scoped ? scopeColumn : undefined), current),
        current
      ),
      current
    )
    let values: Record<string, string | boolean> = {}
    let errors: FieldErrors = {}
    let serverError: string | undefined

    /** Submitted values fit to hand back to the form — files can't be refilled */
    const formValues = (data: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(data).filter(([, v]) => typeof v === 'string' || typeof v === 'boolean')) as Record<string, string | boolean>

    const result = await parseForm({ request, config: formCfg })
    if (result?.success) {
      const data = result.data as unknown as D
      const submitted = result.data as Record<string, unknown>

      // A choice must be one of the options offered — selects, radios and
      // checkbox groups are trivially forged. Covers static, loaded and related choices.
      for (const [key, field] of Object.entries(formCfg.fields)) {
        if (!field.options || !CHOICE_TYPES.has(field.type ?? '')) continue
        const allowed = new Set(field.options.map((o) => o.value))
        const value = submitted[key]
        const chosen = Array.isArray(value) ? value : typeof value === 'string' && value !== '' ? [value] : []
        if (chosen.some((each) => !allowed.has(String(each)))) errors[key] = [m.invalidOption(field.label ?? key)]
      }
      // Ticking Remove on a required upload without choosing a replacement empties it
      for (const key of fileKeys) {
        if (submitted[removeKey(key)] === true && !submitted[key] && fields[key].rules?.required) {
          errors[key] = [`${fields[key].label ?? key} is required`]
        }
      }

      if (Object.keys(errors).length > 0) {
        values = formValues(submitted)
      } else {
        /** Files saved during this request, deleted again if the write fails */
        const saved: string[] = []
        /** Files this save stops referencing, deleted once it succeeds */
        const superseded: string[] = []
        try {
          let row = rowFromForm(submitted, fields)

          // Relation ids go to the adapter like `?id=` does: digit-only as numbers
          for (const [key] of relationFields) {
            if (typeof row[key] === 'string') row[key] = parseId(row[key] as string)
          }

          for (const key of fileKeys) {
            if (!(key in formCfg.fields)) continue
            const value = submitted[key]
            const previous = current?.[key]
            let upload: string | null = null
            if (value instanceof File) {
              try {
                upload = await storage!.save(value, { table, field: key })
              } catch (err) {
                console.error('astro-cms: upload failed', err)
                errors = { [key]: [m.uploadFailed] }
                throw err
              }
              saved.push(upload)
            } else if (isStored(value)) {
              upload = value // saved by astro-forms (`saveTo`)
            }

            if (upload !== null) {
              row[key] = upload
              if (isStored(previous)) superseded.push(previous)
            } else if (submitted[removeKey(key)] === true && isStored(previous)) {
              row[key] = null
              superseded.push(previous)
            } else {
              // Nothing chosen: keep what's stored (or leave the column to its default)
              delete row[key]
            }
          }

          const now = new Date()
          if (creating) {
            // Stamp the FK so a new child always lands under the current parent
            if (scoped) row[scopeColumn!] = scopeValue
            if (timestamps?.created) row[timestamps.created] = now
            if (timestamps?.updated) row[timestamps.updated] = now
            // New rows join the end of the manual order unless a position was given
            if (reorderColumn && (row[reorderColumn] === null || row[reorderColumn] === undefined || row[reorderColumn] === '')) {
              row[reorderColumn] = await nextPosition()
            }
            if (hooks?.beforeInsert) row = await hooks.beforeInsert(row, cms)
            const newId = await adapter.create(table, row)
            await discardFiles(superseded)
            const r = await hooks?.afterInsert?.(newId, data, cms)
            if (typeof r === 'string') return { redirect: r }
          } else if (id !== null) {
            // Refuse the write if someone else saved this row since the form loaded
            if (concurrency && versionToken(current![concurrency.column]) !== (params.get('_v') ?? '')) {
              await discardFiles(saved)
              return {
                state: {
                  mode: 'form',
                  formMode: 'edit',
                  form: versionedForm(formCfg, basePath, id, versionToken(current![concurrency.column]), scopeSuffix),
                  values: formValues(submitted),
                  errors: {},
                  serverError: m.editConflict(singular),
                  scopeQuery,
                  scopeNav,
                  messages: m,
                },
              }
            }
            if (timestamps?.updated) row[timestamps.updated] = now
            if (hooks?.beforeUpdate) row = await hooks.beforeUpdate(row, id, cms)
            await adapter.update(table, idColumn, id, row)
            await discardFiles(superseded)
            const r = await hooks?.afterUpdate?.(id, data, cms)
            if (typeof r === 'string') return { redirect: r }
          }
          cms.flash([{ variant: 'success', message: m.saved(singular) }])
          return { redirect: scopedList() }
        } catch (err) {
          // Nothing points at this request's uploads now, so don't leave them behind
          await discardFiles(saved)
          if (Object.keys(errors).length === 0) {
            const mapped = adapter.mapError(err, fields)
            errors = mapped.errors ?? {}
            serverError = mapped.message
          }
          values = formValues(submitted)
        }
      }
    } else if (result) {
      errors = result.errors
      values = formValues(result.data as Record<string, unknown>)
    }

    let form = formCfg
    // Prefill an edit form from the DB (unless a failed submit already set values)
    if (current && id !== null && !result) {
      values = rowToFormValues(current, fields)
      if (concurrency) form = versionedForm(formCfg, basePath, id, versionToken(current[concurrency.column]), scopeSuffix)
    } else if (current && id !== null && concurrency) {
      // Re-rendering after a failed submit — keep the token the form posted with
      form = versionedForm(formCfg, basePath, id, params.get('_v') ?? '', scopeSuffix)
    }

    return { state: { mode: 'form', formMode: creating ? 'create' : 'edit', form, values, errors, serverError, scopeQuery, scopeNav, messages: m } }
  }

  // ── View (read-only) ─────────────────────────────────────────────────────────

  if (action === 'view' && id !== null) {
    const row = await adapter.findOne(table, idColumn, id, select)
    if (!row || isDeleted(row) || !(await inScope(id))) {
      cms.flash([{ variant: 'warning', message: m.notFound(singular) }])
      return { redirect: scopedList() }
    }
    const shown = Object.keys(fields).filter((key) => fields[key].view !== false)
    const items = viewItemsFor(applyComputed(row, fields), fields, display(await labelsFor([row]), await optionLabelsFor(shown)))
    return { state: { mode: 'view', id, items, canEdit, scopeQuery, scopeNav: await buildScopeNav(), messages: m } }
  }

  // ── List ─────────────────────────────────────────────────────────────────────

  const configured = typeof config.filters === 'function' ? await config.filters() : config.filters ?? []
  // Selects without options reuse a field's choices; a relation filter is a
  // select of the related rows. Either way the view gets plain options.
  const filters: ResolvedFilters = await Promise.all(configured.map(async (f) => {
    if (f.type === 'relation') {
      const rel = fields[f.field ?? f.column]?.relation
      if (!rel) throw new Error(`astro-cms: relation filter "${f.key}" needs a field with \`relation\` (looked for "${f.field ?? f.column}").`)
      return { type: 'select' as const, key: f.key, label: f.label, column: f.column, options: await optionsFor(rel) }
    }
    if (f.type !== 'select') return f
    const source = f.field ?? f.column
    const options = f.options ?? await choicesFor(source)
    if (!options) throw new Error(`astro-cms: select filter "${f.key}" has no options, and field "${source}" has no choices to reuse.`)
    return { type: 'select' as const, key: f.key, label: f.label, column: f.column, options }
  }))
  const searchColumns = searchableColumns(fields)
  const sortable = sortableColumns(fields)
  const page = Math.max(1, Number(params.get('page')) || 1)

  const q = params.get('q')?.trim()
  const search = q && searchColumns.length > 0 ? { columns: searchColumns, term: q } : undefined

  // Only allow ordering by a column the config marks sortable (or the manual order column).
  // A reorderable resource opens in manual order unless it names another default.
  const fallbackOrder: SortSpec[] = config.defaultSort
    ? Array.isArray(config.defaultSort) ? config.defaultSort : [config.defaultSort]
    : reorderColumn ? manualOrder : [{ column: idColumn, dir: 'asc' }]
  const order = parseOrder(params, reorderColumn ? [...new Set([...sortable, reorderColumn])] : sortable, fallbackOrder)

  const choices = config.perPageOptions ?? []
  const defaultPerPage = config.perPage ?? choices[0] ?? 10
  // The picker has to be able to show the size in use: with the default missing
  // from it, the browser displays the first choice instead
  const perPageOptions = choices.length === 0 || choices.includes(defaultPerPage)
    ? choices
    : [...choices, defaultPerPage].sort((a, b) => a - b)
  const perPage = parsePerPage(params, perPageOptions, defaultPerPage)

  const listable = listableColumns(fields)
  const visibleColumns = parseColumns(params, listable.map((c) => c.key), defaultVisibleColumns(fields))

  // Soft delete rides on the existing `nonempty` filter, and scope on the
  // `select` (equality) filter — so every adapter that implements the interface
  // supports both without knowing the concepts exist. Scope is applied as a
  // forced filter the query string cannot remove.
  const listFilters: FilterState[] = [
    ...filterStatesFrom(params, filters),
    ...(softDelete ? [{ type: 'nonempty' as const, column: softDelete.column, state: (trash ? 'set' : 'unset') as 'set' | 'unset' }] : []),
    ...(scoped ? [{ type: 'select' as const, column: scopeColumn!, value: String(scopeValue) }] : []),
  ]

  const csvEnabled = config.csv !== undefined && config.csv !== false

  // ── Reorder (drag) and move (buttons) ───────────────────────────────────────
  if (post && reorderColumn && (action === 'reorder' || action === 'move')) {
    // The drag script asks for JSON so it can stay on the page; the buttons are plain forms
    const wantsJson = (request.headers.get('accept') ?? '').includes('application/json')
    const done = (changed: CmsId[], redirect = scopedList()): CmsResult =>
      wantsJson ? { response: Response.json({ ok: true, changed }) } : { redirect }
    const refuse = (message: string, status: number): CmsResult => {
      if (wantsJson) return { response: Response.json({ ok: false, error: message }, { status }) }
      cms.flash([{ variant: 'error', message }])
      return { redirect: scopedList() }
    }

    // Blocked server-side, not just hidden — the POST is forgeable
    if (!canEdit) return refuse(m.noPermissionReorder(plural), 403)
    if (trash) return refuse(m.trashReorder, 400)

    const body = await request.formData()
    // Ids outside the group (another parent's rows, or made up) are simply absent here
    const positions = await loadPositions()
    let updates: PositionUpdate[] = []
    let landedOnPage: number | undefined

    if (action === 'reorder') {
      // The submitted ids swap the positions they already hold among themselves,
      // so rows elsewhere in the list (other pages, filtered out) never move
      const keys = [...new Set(body.getAll('ids').map(String))].filter((key) => positions.has(key))
      const slots = keys.map((key) => positions.get(key)!.value).sort((a, b) => a - b)
      updates = keys
        .map((key, i) => ({ id: positions.get(key)!.id, value: slots[i] }))
        .filter((u) => positions.get(String(u.id))!.value !== u.value)
    } else {
      const dir = body.get('dir')
      const moving = id !== null ? positions.get(String(id)) : undefined
      if (!moving || (dir !== 'up' && dir !== 'down')) return done([])

      // The neighbour is the adjacent row as the user sees the list: same search
      // and filters, in manual order — which may sit on the next or previous page
      const { rows: visible } = await adapter.findMany({
        table, idColumn, columns: [idColumn], search, filters: listFilters,
        sort: manualOrder[0], order: manualOrder, limit: EVERY_ROW, offset: 0,
      })
      const index = visible.findIndex((row) => String(row[idColumn]) === String(id))
      const target = index + (dir === 'up' ? -1 : 1)
      const neighbour = index === -1 ? undefined : positions.get(String(visible[target]?.[idColumn]))
      if (!neighbour) return done([])

      updates = [
        { id: moving.id, value: neighbour.value },
        { id: neighbour.id, value: moving.value },
      ]
      landedOnPage = Math.floor(target / perPage) + 1
    }

    await writePositions(updates)
    const changed = updates.map((u) => u.id)
    if (changed.length > 0) await hooks?.afterReorder?.(changed, cms)
    return done(changed, scopedList(landedOnPage))
  }

  // The export reuses the current search/filter/order — just without paging
  if (action === 'export' && csvEnabled) {
    const opts = typeof config.csv === 'object' ? config.csv : {}
    const { rows: all } = await adapter.findMany({
      table, idColumn, columns: select, search, filters: listFilters,
      sort: order[0], order, limit: opts.maxRows ?? 10000, offset: 0,
    })
    const csv = toCsv(all.map((row) => applyComputed(row, fields)), exportColumns(fields))
    const filename = opts.filename ?? `${plural}.csv`
    return {
      response: new Response(csv, {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
        },
      }),
    }
  }

  /** Builds a link or form target from the current list URL, pinning the scope */
  const listUrl = (edit: (next: URLSearchParams) => void): string => {
    const next = new URLSearchParams(params)
    next.delete('id')
    next.delete('_v')
    if (scoped) next.set(scopeColumn!, String(scopeValue))
    edit(next)
    const query = next.toString()
    return query ? `${basePath}?${query}` : basePath
  }

  const reorder: ReorderState | undefined = reorderColumn
    ? {
        available: canEdit && !trash,
        active: canEdit && !trash && order[0]?.column === reorderColumn && order[0].dir === 'asc',
        action: listUrl((next) => next.set('action', 'reorder')),
        moveAction: listUrl((next) => next.set('action', 'move')),
        manualHref: listUrl((next) => {
          next.delete('action')
          next.delete('dir')
          next.delete('page')
          next.set('sort', `${reorderColumn}:asc`)
        }),
      }
    : undefined

  const { rows, total } = await adapter.findMany({
    table,
    idColumn,
    columns: select,
    search,
    filters: listFilters,
    // `sort` mirrors `order[0]` so adapters predating multi-column sort still work
    sort: order[0],
    order,
    limit: perPage,
    offset: (page - 1) * perPage,
  })

  const listed = rows.map((row) => applyComputed(row, fields))

  return {
    state: {
      mode: 'list',
      listing: { rows: listed, page, total, perPage, totalPages: Math.max(1, Math.ceil(total / perPage)) },
      filters,
      searchColumns,
      order,
      actions: config.rowActions ? config.rowActions(cms) : defaultActions(config, m, canEdit, canDelete, trash, scopeQuery),
      columns: tableColumns(fields, visibleColumns, display(await labelsFor(listed), await optionLabelsFor(visibleColumns))),
      canCreate,
      idColumn,
      allColumns: listable,
      visibleColumns,
      perPageOptions,
      bulkActions,
      csv: csvEnabled,
      softDelete: softDelete !== undefined,
      trash,
      reorder,
      scopeQuery,
      scopeNav: await buildScopeNav(),
      messages: m,
    },
  }
}
