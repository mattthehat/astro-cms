import { describe, expect, it } from 'vitest'
import { defineResource } from '../src/cms-resource'
import type { CmsState, ResourceConfig } from '../src/cms-resource'
import { memoryAdapter } from '../src/adapters/memory'
import { defaultMessages, resolveMessages } from '../src/messages'
import { tableColumns, viewItemsFor } from '../src/cms'
import { fakeCookies, listState, load } from './browser'
import { runCmsResource } from '../src/cms-resource'
import type { CmsMessages } from '../src/messages'

const seed = () => [
  { id: 1, name: 'Alpha', price: 12.5, live: 1 },
  { id: 2, name: 'Bravo', price: 3, live: 0 },
  { id: 3, name: 'Charlie', price: 7, live: 1 },
]

const resource = (messages?: Partial<CmsMessages>): ResourceConfig =>
  defineResource({
    table: 'things',
    idColumn: 'id',
    basePath: '/things',
    singular: 'chose',
    perPage: 2,
    messages,
    fields: {
      name: { label: 'Nom', list: true, search: true, rules: { required: true } },
      price: { label: 'Prix', type: 'number', list: { format: 'currency' } },
      live: { label: 'En ligne', type: 'switch', list: { format: 'bool' } },
    },
  }) as unknown as ResourceConfig

const french: Partial<CmsMessages> = {
  locale: 'fr-FR',
  currency: 'EUR',
  plural: (s) => `${s}s`,
  yes: 'Oui',
  no: 'Non',
  search: 'Rechercher',
  searchPlaceholder: 'Rechercher…',
  next: 'Suivant',
  newCta: (s) => `+ Nouvelle ${s}`,
  listHeading: (p) => p.charAt(0).toUpperCase() + p.slice(1),
  showing: (start, end, total) => `${start}–${end} sur ${total}`,
  deletedOne: (s) => `${s} supprimée.`,
  delete: 'Supprimer',
}

const run = (config: ResourceConfig, path: string, opts: { method?: string; messages?: Partial<CmsMessages>; cookies?: ReturnType<typeof fakeCookies> } = {}) => {
  const url = new URL(`http://localhost${path}`)
  const adapter = memoryAdapter({ things: seed() })
  return runCmsResource(config, {
    request: new Request(url, { method: opts.method ?? 'GET' }),
    url, cookies: opts.cookies ?? fakeCookies(), adapter, messages: opts.messages,
  })
}

describe('messages', () => {
  it('layers run-context and resource overrides onto the English defaults', () => {
    const m = resolveMessages({ search: 'Find', next: 'Onward' }, { next: 'Forward' })
    expect(m.search).toBe('Find')
    expect(m.next).toBe('Forward') // the resource wins
    expect(m.previous).toBe(defaultMessages.previous)
  })

  it('reaches engine text: row action labels and flash messages', async () => {
    const state = listState(await run(resource(), '/things', { messages: french }))
    expect(state.actions.map((a) => a.label)).toEqual(['Edit', 'Supprimer'])

    const cookies = fakeCookies()
    await run(resource(), '/things?action=delete&id=1', { method: 'POST', messages: french, cookies })
    expect(decodeURIComponent([...cookies.store.values()].join())).toContain('chose supprimée.')
  })

  it('formats currency, booleans and dates in the configured locale', () => {
    const m = resolveMessages(french)
    const [, price, live] = tableColumns(resource().fields, undefined, { messages: m })
    expect(price.format!(12.5, {})).toBe(new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(12.5))
    expect(live.format!(1, {})).toMatchObject({ label: 'Oui' })

    const items = viewItemsFor({ live: 0 }, { live: { label: 'En ligne', type: 'switch' } }, { messages: m })
    expect(items[0].value).toBe('Non')
  })

  it('reaches the rendered page', async () => {
    const config = resource(french)
    const { document } = await load(config, '/things', memoryAdapter({ things: seed() }))
    const state = listState(await run(config, '/things'))
    expect((state as CmsState).messages.search).toBe('Rechercher')

    expect(document.querySelector('h1')!.textContent).toBe('Choses')
    expect(document.querySelector('.ac-page__meta')!.textContent!.trim()).toBe('1–2 sur 3')
    expect(document.querySelector('input[name="q"]')!.getAttribute('placeholder')).toBe('Rechercher…')
    expect(document.querySelector('.ac-toolbar__search-btn')!.textContent).toBe('Rechercher')
    expect(document.querySelector('a.ac-page__cta')!.textContent!.trim()).toBe('+ Nouvelle chose')
    expect(document.querySelector('a[rel="next"]')!.textContent).toContain('Suivant')
  })
})
