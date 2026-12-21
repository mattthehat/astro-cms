import { describe, expect, it } from 'vitest'
import { defineResource, runCmsResource } from '../src/cms-resource'
import type { ResourceConfig } from '../src/cms-resource'
import { memoryAdapter } from '../src/adapters/memory'
import { fakeCookies, follow, listState, load, submit, tick, visit } from './browser'

// These drive the rendered UI rather than hand-written URLs: every request here
// comes from a form or link the components actually emitted. A component that
// emits a shape the engine cannot read fails here even if the engine's own
// suite passes.

const seed = () => [
  { id: 1, name: 'Alpha', city: 'London', likes: 5, live: 1, notes: 'first' },
  { id: 2, name: 'Bravo', city: 'Glasgow', likes: 9, live: 0, notes: null },
  { id: 3, name: 'Charlie', city: 'London', likes: 1, live: 1, notes: '' },
  { id: 4, name: 'Delta', city: 'Leeds', likes: 7, live: 0, notes: 'later' },
]

const resource = (): ResourceConfig =>
  defineResource({
    table: 'things',
    idColumn: 'id',
    basePath: '/admin/things',
    singular: 'thing',
    perPage: 3,
    perPageOptions: [3, 10],
    csv: true,
    defaultSort: { column: 'id', dir: 'asc' },
    fields: {
      name: { label: 'Name', list: true, search: true, sort: true, rules: { required: true } },
      city: { label: 'City', list: true, sort: true },
      likes: { label: 'Likes', type: 'number', list: true, sort: true },
      live: { label: 'Live', type: 'switch', list: { format: 'bool' } },
      notes: { label: 'Notes' },
    },
    filters: [
      { type: 'select', key: 'city', label: 'City', column: 'city', options: [{ value: 'London', label: 'London' }] },
    ],
  }) as unknown as ResourceConfig

const adapter = () => memoryAdapter({ things: seed() })

const columnKeys = (result: Parameters<typeof listState>[0]) => listState(result).columns.map((c) => c.key)

describe('column picker', () => {
  it('applies the columns actually ticked in the rendered picker', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things', db)

    const form = document.querySelector('[data-ac-controls]')!
    const boxes = [...document.querySelectorAll('input[name="cols"]')]
    expect(boxes.length).toBeGreaterThan(2)

    // Untick everything, then choose two — exactly what a user does
    boxes.forEach((box) => tick(box, false))
    tick(boxes.find((b) => b.getAttribute('value') === 'city')!)
    tick(boxes.find((b) => b.getAttribute('value') === 'likes')!)

    const result = await submit(document, form, { adapter: db, config })
    expect(columnKeys(result)).toEqual(['city', 'likes'])
  })

  it('renders the current selection back as ticked boxes', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things?cols=city&cols=likes', db)

    const ticked = [...document.querySelectorAll('input[name="cols"]')]
      .filter((b) => b.hasAttribute('checked'))
      .map((b) => b.getAttribute('value'))
    expect(ticked).toEqual(['city', 'likes'])
  })

  it('round-trips: re-submitting the picker untouched keeps the same columns', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things?cols=city&cols=likes', db)

    const result = await submit(document, document.querySelector('[data-ac-controls]')!, { adapter: db, config })
    expect(columnKeys(result)).toEqual(['city', 'likes'])
  })
})

describe('state survives the controls that do not own it', () => {
  it('keeps the chosen columns when the search form is submitted', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things?cols=city&cols=likes', db)

    const search = document.querySelector('form.ac-toolbar')!
    search.querySelector('input[name="q"]')!.setAttribute('value', 'Alpha')

    const result = await submit(document, search, { adapter: db, config })
    expect(columnKeys(result)).toEqual(['city', 'likes'])
    expect(listState(result).listing.rows.map((r) => r.name)).toEqual(['Alpha'])
  })

  it('keeps the chosen columns when the page size changes', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things?cols=city&cols=likes', db)

    const form = document.querySelector('[data-ac-controls]')!
    const select = form.querySelector('select[name="perPage"]')!
    select.querySelectorAll('option').forEach((o) => o.removeAttribute('selected'))
    select.querySelector('option[value="10"]')!.setAttribute('selected', '')

    const result = await submit(document, form, { adapter: db, config })
    expect(columnKeys(result)).toEqual(['city', 'likes'])
    expect(listState(result).listing.perPage).toBe(10)
  })

  it('keeps the chosen columns across sorting and paging links', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things?cols=city&cols=likes', db)

    const sortLink = document.querySelector('a[data-ac-sort="city"]')!.getAttribute('href')!
    expect(columnKeys(await follow(sortLink, config, db))).toEqual(['city', 'likes'])

    const pageLink = [...document.querySelectorAll('.ac-pagination a')]
      .map((a) => a.getAttribute('href')!)
      .find((href) => href.includes('page=2'))!
    expect(columnKeys(await follow(pageLink, config, db))).toEqual(['city', 'likes'])
  })

  it('clears the search without discarding the view around it', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things?cols=city&cols=likes&q=Alpha', db)

    const clear = document.querySelector('a.ac-toolbar__clear')!.getAttribute('href')!
    const result = await follow(clear, config, db)
    expect(columnKeys(result)).toEqual(['city', 'likes'])
    expect(listState(result).listing.total).toBe(4)
  })
})

describe('sort links', () => {
  it('emit hrefs the engine reads back as the same ordering', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things', db)

    const href = document.querySelector('a[data-ac-sort="likes"]')!.getAttribute('href')!
    const state = listState(await follow(href, config, db))
    expect(state.order).toEqual([{ column: 'likes', dir: 'asc' }])
    expect(state.listing.rows.map((r) => r.likes)).toEqual([1, 5, 7])
  })

  it('toggle direction when the column is already the active sort', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things?sort=likes:asc', db)

    const href = document.querySelector('a[data-ac-sort="likes"]')!.getAttribute('href')!
    expect(listState(await follow(href, config, db)).order).toEqual([{ column: 'likes', dir: 'desc' }])
  })
})

describe('bulk actions', () => {
  it('deletes exactly the rows ticked in the rendered table', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things', db)

    // The checkboxes live in the table and reach the form via `form=`
    const boxes = [...document.querySelectorAll('input[name="ids"]')]
    expect(boxes.map((b) => b.getAttribute('form'))).toEqual(['ac-bulk', 'ac-bulk', 'ac-bulk'])
    tick(boxes[0])
    tick(boxes[2])

    const form = document.querySelector('form#ac-bulk')!
    const button = form.querySelector('button[value="delete"]')!
    const result = await submit(document, form, { adapter: db, config, submitter: button })

    expect(result).toHaveProperty('redirect')
    expect(listState(await visit(config, '/admin/things', db)).listing.rows.map((r) => r.id)).toEqual([2, 4])
  })

  it('does nothing when nothing is ticked', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things', db)

    const form = document.querySelector('form#ac-bulk')!
    await submit(document, form, { adapter: db, config, submitter: form.querySelector('button[value="delete"]')! })
    expect(listState(await visit(config, '/admin/things', db)).listing.total).toBe(4)
  })
})

describe('row actions', () => {
  it('delete posts to a URL the engine acts on', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things', db)

    const form = [...document.querySelectorAll('form.ac-table__action-form')]
      .find((f) => f.getAttribute('action')!.includes('action=delete'))!
    await submit(document, form, { adapter: db, config })

    expect(listState(await visit(config, '/admin/things', db)).listing.rows.map((r) => r.id)).toEqual([2, 3, 4])
  })

  it('edit links reach the edit form for the right row', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things', db)

    const href = [...document.querySelectorAll('a.ac-table__action')]
      .map((a) => a.getAttribute('href')!)
      .find((h) => h.includes('action=edit'))!
    const result = await follow(href, config, db)
    const state = (result as { state: { mode: string; values: Record<string, unknown> } }).state
    expect(state.mode).toBe('form')
    expect(state.values.name).toBe('Alpha')
  })
})

describe('narrow layout', () => {
  it('labels every data cell with its column header, for the card layout', async () => {
    const { document } = await load(resource(), '/admin/things', adapter())

    expect(document.querySelector('.ac-table-wrap')!.classList.contains('ac-table-wrap--cards')).toBe(true)
    const row = document.querySelector('tbody tr')!
    expect([...row.querySelectorAll('td[data-label]')].map((td) => td.getAttribute('data-label')))
      .toEqual(['Name', 'City', 'Likes', 'Live'])
    // Selection and actions cells carry no label: they aren't fields
    expect(row.querySelector('.ac-table__select')!.hasAttribute('data-label')).toBe(false)
    expect(row.querySelector('.ac-table__td--actions')!.hasAttribute('data-label')).toBe(false)
  })

  it('keeps the actions cell a table cell, with the buttons laid out inside it', async () => {
    const { document } = await load(resource(), '/admin/things', adapter())

    const td = document.querySelector('.ac-table__td--actions')!
    expect(td.children).toHaveLength(1)
    expect(td.children[0].classList.contains('ac-table__actions')).toBe(true)
    expect(td.querySelectorAll('.ac-table__actions > .ac-table__action, .ac-table__actions > form').length).toBeGreaterThan(0)
  })

  it('marks the headers that stay visible on cards', async () => {
    const { document } = await load(resource(), '/admin/things', adapter())

    expect([...document.querySelectorAll('th.ac-table__th--sortable a[data-ac-sort]')].map((a) => a.getAttribute('data-ac-sort')))
      .toEqual(['name', 'city', 'likes'])
    expect(document.querySelector('thead')!.classList.contains('ac-table__head--bare')).toBe(false)
  })

  it('drops the card header when it has no select-all and no sort toggles', async () => {
    const config = defineResource({
      table: 'things',
      idColumn: 'id',
      basePath: '/admin/things',
      singular: 'thing',
      canDelete: () => false,
      fields: { name: { label: 'Name', list: true } },
    }) as unknown as ResourceConfig
    const { document } = await load(config, '/admin/things', adapter())

    expect(document.querySelector('thead')!.classList.contains('ac-table__head--bare')).toBe(true)
  })

  it("keeps a sideways-scrolling table with mobile: 'scroll'", async () => {
    const config = { ...resource(), mobile: 'scroll' } as ResourceConfig
    const { document } = await load(config, '/admin/things', adapter())

    const wrap = document.querySelector('.ac-table-wrap')!
    expect(wrap.classList.contains('ac-table-wrap--scroll')).toBe(true)
    expect(wrap.classList.contains('ac-table-wrap--cards')).toBe(false)
  })
})

describe('export link', () => {
  it('carries the active search so the file matches the screen', async () => {
    const db = adapter()
    const config = resource()
    const { document } = await load(config, '/admin/things?q=Alpha', db)

    const href = [...document.querySelectorAll('a.ac-controls__button')]
      .map((a) => a.getAttribute('href')!)
      .find((h) => h.includes('action=export'))!
    const result = await follow(href, config, db)

    if (!('response' in result)) throw new Error('expected a CSV response')
    const lines = (await result.response.text()).split('\r\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('Alpha')
  })
})

// ── Scoped child resources, through the rendered UI ─────────────────────────────

const scopedDb = () =>
  memoryAdapter({
    accounts: [{ id: 1, name: 'Acme Ltd' }, { id: 2, name: 'Globex' }],
    users: [
      { id: 1, account_id: 1, name: 'Ada', email: 'ada@acme.test' },
      { id: 2, account_id: 1, name: 'Alan', email: 'alan@acme.test' },
      { id: 3, account_id: 2, name: 'Kay', email: 'kay@globex.test' },
    ],
  })

const parentResource = (): ResourceConfig =>
  defineResource({
    table: 'accounts',
    idColumn: 'id',
    basePath: '/accounts',
    singular: 'account',
    children: [{ label: 'Users', basePath: '/users', param: 'account_id' }],
    fields: { name: { label: 'Name', list: true } },
  }) as unknown as ResourceConfig

const childResource = (): ResourceConfig =>
  defineResource({
    table: 'users',
    idColumn: 'id',
    basePath: '/users',
    singular: 'user',
    defaultSort: { column: 'id', dir: 'asc' },
    scope: {
      column: 'account_id',
      parent: { table: 'accounts', idColumn: 'id', basePath: '/accounts', labelColumn: 'name', singular: 'account' },
    },
    fields: {
      name: { label: 'Name', list: true, rules: { required: true } },
      email: { label: 'Email', type: 'email', list: true, rules: { required: true } },
    },
  }) as unknown as ResourceConfig

describe('parent → child navigation', () => {
  it('renders a Manage-users link per parent row that carries its id', async () => {
    const db = scopedDb()
    const config = parentResource()
    const { document } = await load(config, '/accounts', db)

    const links = [...document.querySelectorAll('a.ac-table__action')]
      .map((a) => a.getAttribute('href'))
      .filter((h) => h?.startsWith('/users'))
    expect(links).toEqual(['/users?account_id=1', '/users?account_id=2'])
  })

  it('following one lands on the scoped child list', async () => {
    const db = scopedDb()
    const parent = parentResource()
    const { document } = await load(parent, '/accounts', db)
    const href = [...document.querySelectorAll('a.ac-table__action')]
      .map((a) => a.getAttribute('href')!)
      .find((h) => h.startsWith('/users'))!
    // The consumer page reads ?account_id and passes it as scope; mirror that
    const accountId = new URL(href, 'http://localhost').searchParams.get('account_id')!
    const state = listState(await visit(childResource(), href, db, { account_id: accountId }))
    expect(state.listing.rows.map((r) => r.name)).toEqual(['Ada', 'Alan'])
  })
})

describe('scoped child breadcrumb', () => {
  it('names the parent and links back through it', async () => {
    const db = scopedDb()
    const { document } = await load(childResource(), '/users?account_id=1', db, { account_id: 1 })

    const crumbs = [...document.querySelectorAll('.ac-breadcrumb__link')].map((a) => ({
      text: a.textContent?.trim(),
      href: a.getAttribute('href'),
    }))
    expect(crumbs).toEqual([
      { text: 'Accounts', href: '/accounts' },
      { text: 'Acme Ltd', href: '/accounts?action=view&id=1' },
      { text: 'Users', href: '/users?account_id=1' },
    ])
  })

  it('is absent on an unscoped resource', async () => {
    const db = adapter()
    const { document } = await load(resource(), '/admin/things', db)
    expect(document.querySelector('.ac-breadcrumb')).toBeNull()
  })
})

describe('scoped child controls keep the scope', () => {
  it('the New CTA, create form and generated links all carry account_id', async () => {
    const db = scopedDb()
    const { document } = await load(childResource(), '/users?account_id=1', db, { account_id: 1 })

    const cta = document.querySelector('a.ac-page__cta')!.getAttribute('href')
    expect(cta).toBe('/users?action=new&account_id=1')

    const editHref = [...document.querySelectorAll('a.ac-table__action')]
      .map((a) => a.getAttribute('href')!)
      .find((h) => h.includes('action=edit'))!
    expect(editHref).toContain('account_id=1')

    // The search form forwards the scope as a hidden input, not just in the URL
    const search = document.querySelector('form.ac-toolbar')!
    const hidden = [...search.querySelectorAll('input[type="hidden"][name="account_id"]')]
    expect(hidden.map((i) => i.getAttribute('value'))).toEqual(['1'])
  })
})

describe('manual ordering', () => {
  const orderedDb = () =>
    memoryAdapter({
      things: seed().map((row) => ({ ...row, position: [40, 10, 30, 20][row.id - 1] })),
    })
  // Manual order is Bravo(2), Delta(4), Charlie(3) | Alpha(1)
  const orderedResource = (): ResourceConfig =>
    ({ ...resource(), defaultSort: undefined, reorder: { column: 'position' } }) as ResourceConfig

  const idsInOrder = async (config: ResourceConfig, db: ReturnType<typeof orderedDb>) =>
    listState(await visit(config, '/admin/things?perPage=10', db)).listing.rows.map((r) => r.id)

  it('renders no handles or move buttons unless the resource sets reorder', async () => {
    const { document } = await load(resource(), '/admin/things', adapter())
    expect(document.querySelector('[data-ac-grip]')).toBeNull()
    expect(document.querySelector('form.ac-table__move')).toBeNull()
    expect(document.querySelector('tbody[data-ac-reorder]')).toBeNull()
  })

  it('renders a handle and move buttons per row, disabling only the list’s true ends', async () => {
    const db = orderedDb()
    const page1 = await load(orderedResource(), '/admin/things', db)
    expect(page1.document.querySelectorAll('[data-ac-grip]').length).toBe(3)
    const ups = [...page1.document.querySelectorAll('[data-ac-move="up"]')]
    const downs = [...page1.document.querySelectorAll('[data-ac-move="down"]')]
    expect(ups.map((b) => b.hasAttribute('disabled'))).toEqual([true, false, false])
    // More rows follow on page 2, so the last row here can still move down
    expect(downs.map((b) => b.hasAttribute('disabled'))).toEqual([false, false, false])

    const page2 = await load(orderedResource(), '/admin/things?page=2', db)
    expect(page2.document.querySelector('[data-ac-move="up"]')!.hasAttribute('disabled')).toBe(false)
    expect(page2.document.querySelector('[data-ac-move="down"]')!.hasAttribute('disabled')).toBe(true)
  })

  it('a rendered move button moves its row, across the page boundary', async () => {
    const db = orderedDb()
    const config = orderedResource()
    const { document } = await load(config, '/admin/things', db)

    // Charlie is last on page 1; moving it down swaps it with Alpha on page 2
    const form = [...document.querySelectorAll('form.ac-table__move')].at(-1)!
    const result = await submit(document, form, { adapter: db, config, submitter: form.querySelector('[data-ac-move="down"]')! })

    expect(result).toEqual({ redirect: '/admin/things?page=2' })
    expect(await idsInOrder(config, db)).toEqual([2, 4, 1, 3])
  })

  it('the drag target accepts the rendered row ids in a new order', async () => {
    const db = orderedDb()
    const config = orderedResource()
    const { document } = await load(config, '/admin/things', db)

    const target = document.querySelector('tbody[data-ac-reorder]')!.getAttribute('data-ac-reorder')!
    const ids = [...document.querySelectorAll('tr[data-ac-id]')].map((tr) => tr.getAttribute('data-ac-id')!)
    expect(ids).toEqual(['2', '4', '3'])

    // What the drag script sends after the user drops Charlie at the top
    const url = new URL(target, 'http://localhost')
    const body = new URLSearchParams()
    for (const id of ['3', '2', '4']) body.append('ids', id)
    const result = await runCmsResource(config, {
      request: new Request(url, { method: 'POST', body, headers: { accept: 'application/json' } }),
      url, cookies: fakeCookies(), adapter: db,
    })

    expect(await (result as { response: Response }).response.json()).toMatchObject({ ok: true })
    expect(await idsInOrder(config, db)).toEqual([3, 2, 4, 1])
  })

  it('when sorted by another column, offers a link back to manual order instead', async () => {
    const db = orderedDb()
    const config = orderedResource()
    const { document } = await load(config, '/admin/things?sort=name:asc', db)
    expect(document.querySelector('[data-ac-grip]')).toBeNull()

    const link = document.querySelector('a.ac-page__meta-link')!
    const { document: after } = await load(config, link.getAttribute('href')!, db)
    expect(after.querySelectorAll('[data-ac-grip]').length).toBe(3)
  })
})
