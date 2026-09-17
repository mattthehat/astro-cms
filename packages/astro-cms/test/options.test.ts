import { describe, expect, it, vi } from 'vitest'
import { defineResource, runCmsResource } from '../src/cms-resource'
import type { CmsResult, CmsState, ResourceConfig } from '../src/cms-resource'
import { memoryAdapter } from '../src/adapters/memory'
import type { CmsAdapter, OptionsContext } from '../src/types'
import { tableColumns } from '../src/cms'
import { fakeCookies, listState, load, submit } from './browser'

const seed = () => ({
  cities: [
    { code: 'LDN', name: 'London', active: 1 },
    { code: 'GLA', name: 'Glasgow', active: 1 },
    { code: 'MAN', name: 'Manchester', active: 0 },
  ],
  gigs: [
    { id: 1, artist: 'Slowdive', city: 'LDN', tags: ['shoegaze'], status: 'on' },
    { id: 2, artist: 'Mogwai', city: 'GLA', tags: ['post-rock', 'loud'], status: 'off' },
    { id: 3, artist: 'Ride', city: 'MAN', tags: [], status: 'on' },
  ],
})

/** Active cities from the database, recording every call */
const citiesLoader = () =>
  vi.fn(async ({ adapter }: OptionsContext) => {
    const { rows } = await adapter.findMany({
      table: 'cities', idColumn: 'code', columns: ['code', 'name'],
      filters: [{ type: 'bool', column: 'active' }], order: [{ column: 'name', dir: 'asc' }], limit: 100, offset: 0,
    })
    return rows.map((r) => ({ value: String(r.code), label: String(r.name) }))
  })

const resource = (loadOptions = citiesLoader()): ResourceConfig =>
  defineResource({
    table: 'gigs',
    idColumn: 'id',
    basePath: '/gigs',
    singular: 'gig',
    fields: {
      artist: { label: 'Artist', list: true, rules: { required: true } },
      city: { label: 'City', type: 'select', list: { pill: 'primary' }, rules: { required: true }, loadOptions },
      // Static options, which are now checked and labelled too
      status: { label: 'Status', type: 'radio', list: true, options: [{ value: 'on', label: 'On sale' }, { value: 'off', label: 'Off sale' }] },
      tags: {
        label: 'Tags',
        type: 'checkbox',
        list: true,
        options: [{ value: 'shoegaze', label: 'Shoegaze' }, { value: 'post-rock', label: 'Post-rock' }, { value: 'loud', label: 'Loud' }],
      },
    },
    // No options: reuses the city field's loaded choices
    filters: [{ type: 'select', key: 'city', label: 'City', column: 'city' }],
  }) as unknown as ResourceConfig

const run = (config: ResourceConfig, path: string, adapter: CmsAdapter, body?: URLSearchParams | Record<string, string>): Promise<CmsResult> => {
  const url = new URL(`http://localhost${path}`)
  const request = new Request(url, body ? { method: 'POST', body: body instanceof URLSearchParams ? body : new URLSearchParams(body) } : {})
  return runCmsResource(config, { request, url, cookies: fakeCookies(), adapter, user: { id: 7, region: 'uk' } })
}

const formState = (result: CmsResult) => {
  const state = (result as { state: CmsState }).state
  if (state?.mode !== 'form') throw new Error(`expected a form, got ${JSON.stringify(result)}`)
  return state
}

describe('loadOptions: forms', () => {
  it('fills the control with the loaded choices, loading once with the request context', async () => {
    const loader = citiesLoader()
    const adapter = memoryAdapter(seed())
    const state = formState(await run(resource(loader), '/gigs?action=new', adapter))
    expect(state.form.fields.city.options).toEqual([{ value: 'GLA', label: 'Glasgow' }, { value: 'LDN', label: 'London' }])
    expect(loader).toHaveBeenCalledTimes(1)
    expect(loader.mock.calls[0][0]).toMatchObject({ adapter, user: { id: 7, region: 'uk' } })
    expect(loader.mock.calls[0][0].url.pathname).toBe('/gigs')
  })

  it('saves a loaded choice and refuses one that isn’t offered', async () => {
    const adapter = memoryAdapter(seed())
    expect(await run(resource(), '/gigs?action=new', adapter, { artist: 'Low', city: 'GLA', status: 'on' })).toHaveProperty('redirect')
    expect(await adapter.findOne('gigs', 'id', 4, ['city'])).toEqual({ city: 'GLA' })

    // Manchester is inactive; Paris doesn't exist
    for (const forged of ['MAN', 'PAR']) {
      const state = formState(await run(resource(), '/gigs?action=new', adapter, { artist: 'Low', city: forged, status: 'on' }))
      expect(state.errors.city).toEqual(['Choose a valid city'])
    }
  })

  it('checks static radios and checkbox groups too, value by value', async () => {
    const adapter = memoryAdapter(seed())
    let state = formState(await run(resource(), '/gigs?action=new', adapter, { artist: 'Low', city: 'LDN', status: 'maybe' }))
    expect(state.errors.status).toEqual(['Choose a valid status'])

    const body = new URLSearchParams({ artist: 'Low', city: 'LDN', status: 'on' })
    body.append('tags', 'loud')
    body.append('tags', 'jazz')
    state = formState(await run(resource(), '/gigs?action=new', adapter, body))
    expect(state.errors.tags).toEqual(['Choose a valid tags'])
    expect(state.errors.status).toBeUndefined()
  })

  it('keeps a stored value the choices no longer include, so editing still saves', async () => {
    const adapter = memoryAdapter(seed())
    const state = formState(await run(resource(), '/gigs?action=edit&id=3', adapter))
    expect(state.form.fields.city.options?.[0]).toEqual({ value: 'MAN', label: 'MAN' })
    expect(await run(resource(), '/gigs?action=edit&id=3', adapter, { artist: 'Ride', city: 'MAN', status: 'on' })).toHaveProperty('redirect')
  })
})

describe('loadOptions: display and filters', () => {
  it('lists and views labels instead of stored values', async () => {
    const adapter = memoryAdapter(seed())
    const state = listState(await run(resource(), '/gigs', adapter))
    const cell = (key: string, row = state.listing.rows[1]) => state.columns.find((c) => c.key === key)!.format!(row[key], row)
    expect(cell('city')).toEqual({ text: 'Glasgow', pill: 'primary' })
    expect(cell('status')).toBe('Off sale')
    expect(cell('tags')).toBe('Post-rock, Loud')
    // A value missing from the choices shows as itself
    expect(cell('city', state.listing.rows[2])).toEqual({ text: 'MAN', pill: 'primary' })
    // Rows keep the stored values
    expect(state.listing.rows[1].city).toBe('GLA')

    const view = (await run(resource(), '/gigs?action=view&id=1', adapter) as { state: CmsState }).state
    if (view.mode !== 'view') throw new Error('expected view')
    // The view screen doesn't draw pills, just the label
    expect(view.items.find((i) => i.key === 'city')!.value).toBe('London')
  })

  it('labels static options without any engine help', () => {
    const [status] = tableColumns({ status: { list: true, options: [{ value: 'on', label: 'On sale' }] } })
    expect(status.format!('on', {})).toBe('On sale')
  })

  it('reuses a field’s choices in a select filter, loading them once for the whole page', async () => {
    const loader = citiesLoader()
    const state = listState(await run(resource(loader), '/gigs?city=LDN', memoryAdapter(seed())))
    expect(state.filters[0]).toEqual({
      type: 'select', key: 'city', label: 'City', column: 'city',
      options: [{ value: 'GLA', label: 'Glasgow' }, { value: 'LDN', label: 'London' }],
    })
    expect(state.listing.rows.map((r) => r.artist)).toEqual(['Slowdive'])
    // The filter and the list column's labels shared one load
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('names the field explicitly with `field`, and complains when there is nothing to reuse', async () => {
    const config = resource()
    config.filters = [{ type: 'select', key: 'where', label: 'Where', column: 'city', field: 'status' }]
    expect(listState(await run(config, '/gigs', memoryAdapter(seed()))).filters[0]).toMatchObject({ options: [{ value: 'on' }, { value: 'off' }] })

    config.filters = [{ type: 'select', key: 'who', label: 'Who', column: 'artist' }]
    await expect(run(config, '/gigs', memoryAdapter(seed()))).rejects.toThrow(/select filter "who" has no options/)
  })

  it('doesn’t call a loader for a column that isn’t shown', async () => {
    const loader = citiesLoader()
    const config = resource(loader)
    config.filters = []
    await run(config, '/gigs?cols=artist', memoryAdapter(seed()))
    expect(loader).not.toHaveBeenCalled()
  })
})

describe('loadOptions: rendered', () => {
  it('the filter and form selects render the loaded choices and round-trip', async () => {
    const adapter = memoryAdapter(seed())
    const config = resource()

    const list = await load(config, '/gigs', adapter)
    const filter = list.document.querySelector('form.ac-toolbar select[name="city"]')!
    expect([...filter.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Any', 'Glasgow', 'London'])
    expect(list.document.querySelector('.ac-table-cell__pill')!.textContent!.trim()).toBe('London')

    const { document } = await load(config, '/gigs?action=edit&id=1', adapter)
    const select = document.querySelector('form.af-form select[name="city"]')!
    select.querySelectorAll('option').forEach((o) => o.removeAttribute('selected'))
    select.querySelector('option[value="GLA"]')!.setAttribute('selected', '')
    await submit(document, document.querySelector('form.af-form')!, { adapter, config, from: '/gigs?action=edit&id=1' })
    expect(await adapter.findOne('gigs', 'id', 1, ['city'])).toEqual({ city: 'GLA' })
  })
})
