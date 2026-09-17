import { describe, expect, it } from 'vitest'
import { defineResource, runCmsResource } from '../src/cms-resource'
import type { CmsResult, CmsState, ResourceConfig } from '../src/cms-resource'
import { memoryAdapter } from '../src/adapters/memory'
import type { CmsAdapter, CmsId } from '../src/types'
import { fakeCookies, listState, load, submit } from './browser'

const seed = () => ({
  venues: [
    { id: 1, name: 'Roundhouse', open: 1 },
    { id: 2, name: 'Barrowland', open: 1 },
    { id: 3, name: 'Astoria', open: 0 }, // closed: not offered for new gigs
  ],
  gigs: [
    { id: 1, artist: 'Slowdive', venue_id: 1, support_id: null },
    { id: 2, artist: 'Mogwai', venue_id: 2, support_id: 1 },
    { id: 3, artist: 'Ride', venue_id: 3, support_id: null },
  ],
})

const resource = (): ResourceConfig =>
  defineResource({
    table: 'gigs',
    idColumn: 'id',
    basePath: '/gigs',
    singular: 'gig',
    fields: {
      artist: { label: 'Artist', list: true, rules: { required: true } },
      venue_id: {
        label: 'Venue',
        list: true,
        rules: { required: true },
        relation: { table: 'venues', labelColumn: 'name', basePath: '/venues', filters: [{ type: 'bool', column: 'open' }] },
      },
      // Optional, and pointing at the same table without the open filter
      support_id: { label: 'Support', relation: { table: 'venues', labelColumn: 'name' } },
    },
    filters: [{ type: 'relation', key: 'venue', label: 'Venue', column: 'venue_id' }],
  }) as unknown as ResourceConfig

const run = (config: ResourceConfig, path: string, adapter: CmsAdapter, body?: Record<string, string>): Promise<CmsResult> => {
  const url = new URL(`http://localhost${path}`)
  const request = new Request(url, body ? { method: 'POST', body: new URLSearchParams(body) } : {})
  return runCmsResource(config, { request, url, cookies: fakeCookies(), adapter })
}

const formState = (result: CmsResult) => {
  const state = (result as { state: CmsState }).state
  if (state?.mode !== 'form') throw new Error('expected a form')
  return state
}

describe('relations: forms', () => {
  it('turns a relation into a select of the related rows, ordered by label', async () => {
    const state = formState(await run(resource(), '/gigs?action=new', memoryAdapter(seed())))
    const venue = state.form.fields.venue_id
    expect(venue.type).toBe('select')
    // Filtered to open venues; required, so no empty choice but a placeholder
    expect(venue.options).toEqual([{ value: '2', label: 'Barrowland' }, { value: '1', label: 'Roundhouse' }])
    expect(venue.placeholder).toBe('Choose…')

    // Optional relations lead with an empty choice
    expect(state.form.fields.support_id.options?.[0]).toEqual({ value: '', label: '— None —' })
  })

  it('saves the chosen id as a number', async () => {
    const adapter = memoryAdapter(seed())
    const result = await run(resource(), '/gigs?action=new', adapter, { artist: 'Low', venue_id: '2', support_id: '' })
    expect(result).toHaveProperty('redirect')
    expect(await adapter.findOne('gigs', 'id', 4, ['venue_id', 'support_id'])).toEqual({ venue_id: 2, support_id: null })
  })

  it('refuses an id that is not one of the choices', async () => {
    const adapter = memoryAdapter(seed())
    // Venue 3 exists but is closed; 99 doesn't exist at all
    for (const forged of ['3', '99']) {
      const state = formState(await run(resource(), '/gigs?action=new', adapter, { artist: 'Low', venue_id: forged }))
      expect(state.errors.venue_id).toEqual(['Choose a valid venue'])
      expect(state.values.venue_id).toBe(forged)
    }
    expect(await adapter.findOne('gigs', 'id', 4, ['id'])).toBeNull()
  })

  it('keeps a stored choice that is no longer offered, so an unrelated edit still saves', async () => {
    const adapter = memoryAdapter(seed())
    const state = formState(await run(resource(), '/gigs?action=edit&id=3', adapter))
    expect(state.form.fields.venue_id.options?.[0]).toEqual({ value: '3', label: 'Astoria' })
    expect(state.values.venue_id).toBe('3')

    const result = await run(resource(), '/gigs?action=edit&id=3', adapter, { artist: 'Ride (reunion)', venue_id: '3' })
    expect(result).toHaveProperty('redirect')
    expect(await adapter.findOne('gigs', 'id', 3, ['artist', 'venue_id'])).toEqual({ artist: 'Ride (reunion)', venue_id: 3 })
  })
})

describe('relations: display', () => {
  it('lists the related label, linked to the related resource', async () => {
    const state = listState(await run(resource(), '/gigs', memoryAdapter(seed())))
    const venue = state.columns.find((c) => c.key === 'venue_id')!
    expect(venue.format!(state.listing.rows[0].venue_id, state.listing.rows[0])).toEqual({ text: 'Roundhouse', href: '/venues?action=view&id=1' })
    // The row itself keeps the raw id for actions and hooks
    expect(state.listing.rows[0].venue_id).toBe(1)
  })

  it('shows the label on the view screen, and the raw id when the related row is gone', async () => {
    const data = seed()
    data.gigs[1].support_id = 42
    const result = await run(resource(), '/gigs?action=view&id=2', memoryAdapter(data))
    const state = (result as { state: CmsState }).state
    if (state.mode !== 'view') throw new Error('expected view')
    const byKey = Object.fromEntries(state.items.map((i) => [i.key, i.value]))
    expect(byKey.venue_id).toEqual({ text: 'Barrowland', href: '/venues?action=view&id=2' })
    expect(byKey.support_id).toBe('42')
  })

  it('looks labels up in one batch when the adapter can, one at a time when not', async () => {
    const base = memoryAdapter(seed())
    const calls: { findByIds: number; findOne: number } = { findByIds: 0, findOne: 0 }
    const counting = (withBatch: boolean): CmsAdapter => ({
      ...base,
      findOne: (...args) => (calls.findOne++, base.findOne(...args)),
      findByIds: withBatch ? (...args: [string, string, CmsId[], string[]]) => (calls.findByIds++, base.findByIds!(...args)) : undefined,
    })

    listState(await run(resource(), '/gigs', counting(true)))
    expect(calls).toEqual({ findByIds: 2, findOne: 0 }) // one per relation field

    calls.findByIds = 0
    const state = listState(await run(resource(), '/gigs', counting(false)))
    expect(calls.findOne).toBe(4) // three venues plus one support
    const venue = state.columns.find((c) => c.key === 'venue_id')!
    expect(venue.format!(3, {})).toMatchObject({ text: 'Astoria' })
  })
})

describe('relations: filter', () => {
  it('offers the related rows and filters by the chosen one', async () => {
    const adapter = memoryAdapter(seed())
    const state = listState(await run(resource(), '/gigs?venue=2', adapter))
    expect(state.filters[0]).toMatchObject({ type: 'select', options: [{ value: '2', label: 'Barrowland' }, { value: '1', label: 'Roundhouse' }] })
    expect(state.listing.rows.map((r) => r.artist)).toEqual(['Mogwai'])
  })

  it('complains clearly when the filter names a field without a relation', async () => {
    const config = { ...resource(), filters: [{ type: 'relation', key: 'x', label: 'X', column: 'artist' }] } as ResourceConfig
    await expect(run(config, '/gigs', memoryAdapter(seed()))).rejects.toThrow(/relation filter "x"/)
  })
})

describe('relations: rendered', () => {
  it('the rendered select round-trips a choice', async () => {
    const adapter = memoryAdapter(seed())
    const config = resource()
    const { document } = await load(config, '/gigs?action=edit&id=1', adapter)
    const select = document.querySelector('select[name="venue_id"]')!
    // The placeholder leads, disabled so a required relation can't be left on it
    expect([...select.querySelectorAll('option')].map((o) => [o.textContent, o.hasAttribute('disabled')])).toEqual([
      ['Choose…', true], ['Barrowland', false], ['Roundhouse', false],
    ])
    expect(select.querySelector('option[selected]')!.textContent).toBe('Roundhouse')

    // Choose Barrowland instead and submit the real form
    select.querySelectorAll('option').forEach((o) => o.removeAttribute('selected'))
    select.querySelector('option[value="2"]')!.setAttribute('selected', '')
    await submit(document, document.querySelector('form.af-form')!, { adapter, config, from: '/gigs?action=edit&id=1' })
    expect(await adapter.findOne('gigs', 'id', 1, ['venue_id'])).toEqual({ venue_id: 2 })

    const list = await load(config, '/gigs', adapter)
    const link = list.document.querySelector('a.ac-table-cell__link')!
    expect(link.getAttribute('href')).toBe('/venues?action=view&id=2')
    expect(link.textContent).toBe('Barrowland')
  })
})
