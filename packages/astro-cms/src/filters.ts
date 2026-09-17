import type { FieldOption } from '@mattthehat/astro-forms/server'
import type { FilterState } from './types'

/**
 * A configurable CMS filter. `column` is a trusted DB column from the page's
 * config (never user input); adapters must bind values as parameters.
 */
export type FilterDef =
  | { type: 'dateRange'; key: string; label: string; column: string }
  | { type: 'present'; key: string; label: string; column: string }
  | { type: 'bool'; key: string; label: string; column: string }
  /**
   * A dropdown of choices. Give `options`, or name a `field` whose choices (static
   * `options` or `loadOptions`) to reuse — omitting both reuses the field named
   * by `column`.
   */
  | { type: 'select'; key: string; label: string; column: string; options?: FieldOption[]; field?: string }
  // Tri-state on a NOT-NULL text column: "set" (non-empty) vs "unset" (empty)
  | { type: 'nonempty'; key: string; label: string; column: string; setLabel?: string; unsetLabel?: string }
  /**
   * A select of the related rows for a relation field. `field` names the field
   * whose `relation` supplies the choices; it defaults to `column`.
   */
  | { type: 'relation'; key: string; label: string; column: string; field?: string }

export type CmsFilters = FilterDef[]

/** Filters as the view receives them: every select has its options, and relation filters are selects */
export type ResolvedFilters = (
  | Exclude<FilterDef, { type: 'relation' | 'select' }>
  | { type: 'select'; key: string; label: string; column: string; options: FieldOption[] }
)[]

/**
 * Translates the current query string into the DB-agnostic filter state the
 * adapter receives. Only filters that are actually active appear; the column
 * always comes from the trusted filter config, never from the URL.
 */
export const filterStatesFrom = (params: URLSearchParams, filters: CmsFilters = []): FilterState[] => {
  const states: FilterState[] = []

  for (const f of filters) {
    if (f.type === 'dateRange') {
      const from = params.get(`${f.key}_from`) || undefined
      const to = params.get(`${f.key}_to`) || undefined
      if (from || to) states.push({ type: 'dateRange', column: f.column, from, to })
    } else if (f.type === 'present') {
      // Checkbox: only narrows to rows that have a value when ticked
      if (params.get(f.key) === '1') states.push({ type: 'present', column: f.column })
    } else if (f.type === 'bool') {
      // Checkbox: only narrows to true rows when ticked
      if (params.get(f.key) === '1') states.push({ type: 'bool', column: f.column })
    } else if (f.type === 'select' || f.type === 'relation') {
      const v = params.get(f.key)
      if (v) states.push({ type: 'select', column: f.column, value: v })
    } else if (f.type === 'nonempty') {
      const v = params.get(f.key)
      if (v === 'set' || v === 'unset') states.push({ type: 'nonempty', column: f.column, state: v })
    }
  }

  return states
}

/** True when any search/filter param is currently set (for a "Clear" affordance) */
export const hasActiveFilters = (
  params: URLSearchParams,
  searchColumns: string[],
  filters: CmsFilters = []
): boolean => {
  if (searchColumns.length > 0 && params.get('q')?.trim()) return true
  return filters.some((f) =>
    f.type === 'dateRange'
      ? !!(params.get(`${f.key}_from`) || params.get(`${f.key}_to`))
      : !!params.get(f.key)
  )
}
