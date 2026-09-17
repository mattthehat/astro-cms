import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineResource, runCmsResource } from '../src/cms-resource'
import type { CmsResult, CmsState, ResourceConfig } from '../src/cms-resource'
import { memoryAdapter } from '../src/adapters/memory'
import { diskStorage } from '../src/storage/disk'
import type { CmsAdapter, CmsStorage } from '../src/types'
import { fakeCookies, listState, load } from './browser'

/** Storage that keeps file contents in a map, and records removals */
const fakeStorage = () => {
  const files = new Map<string, string>()
  const removed: string[] = []
  let n = 0
  const storage: CmsStorage = {
    async save(file, { table, field }) {
      const key = `${table}/${field}-${++n}-${file.name}`
      files.set(key, await file.text())
      return key
    },
    url: (stored) => `/files/${stored}`,
    async remove(stored) {
      removed.push(stored)
      files.delete(stored)
    },
  }
  return { storage, files, removed }
}

const seed = () => [
  { id: 1, title: 'Poster', image: 'posts/image-old.png', brochure: null },
  { id: 2, title: 'No image', image: null, brochure: null },
]

const resource = (overrides: Partial<ResourceConfig> = {}): ResourceConfig =>
  ({
    ...defineResource({
      table: 'posts',
      idColumn: 'id',
      basePath: '/posts',
      singular: 'post',
      fields: {
        title: { label: 'Title', list: true, rules: { required: true } },
        image: { label: 'Image', type: 'file', accept: 'image/*', list: true, rules: { required: true } },
        brochure: { label: 'Brochure', type: 'file', accept: '.pdf' },
      },
    }),
    ...overrides,
  }) as unknown as ResourceConfig

const png = (name = 'new.png') => new File(['png-bytes'], name, { type: 'image/png' })

const run = (
  config: ResourceConfig,
  path: string,
  { adapter, storage, form }: { adapter: CmsAdapter; storage?: CmsStorage; form?: Record<string, string | File> }
): Promise<CmsResult> => {
  const url = new URL(`http://localhost${path}`)
  let request = new Request(url)
  if (form) {
    const body = new FormData()
    for (const [key, value] of Object.entries(form)) body.append(key, value)
    request = new Request(url, { method: 'POST', body })
  }
  return runCmsResource(config, { request, url, cookies: fakeCookies(), adapter, storage })
}

const formState = (result: CmsResult) => {
  const state = (result as { state: CmsState }).state
  if (state?.mode !== 'form') throw new Error(`expected a form, got ${JSON.stringify(result)}`)
  return state
}

describe('uploads: configuration', () => {
  it('insists on storage for a file field, but not for one astro-forms saves itself', async () => {
    const adapter = memoryAdapter({ posts: seed() })
    await expect(run(resource(), '/posts?action=new', { adapter })).rejects.toThrow(/"image" is a file field/)

    const selfSaving = resource()
    selfSaving.fields = { title: selfSaving.fields.title, image: { ...selfSaving.fields.image, saveTo: '/tmp/x' } }
    expect(formState(await run(selfSaving, '/posts?action=new', { adapter })).form.enctype).toBe('multipart/form-data')
  })

  it('refuses multiple, which a single column cannot hold', async () => {
    const config = resource()
    config.fields.brochure = { ...config.fields.brochure, multiple: true }
    await expect(run(config, '/posts?action=new', { adapter: memoryAdapter(), storage: fakeStorage().storage })).rejects.toThrow(/single file/)
  })
})

describe('uploads: create', () => {
  it('saves the file through storage and stores what it returns', async () => {
    const adapter = memoryAdapter({ posts: seed() })
    const { storage, files } = fakeStorage()
    const result = await run(resource(), '/posts?action=new', { adapter, storage, form: { title: 'Gig', image: png() } })
    expect(result).toHaveProperty('redirect')
    const row = await adapter.findOne('posts', 'id', 3, ['image', 'brochure'])
    expect(row).toEqual({ image: 'posts/image-1-new.png', brochure: undefined })
    expect(files.get('posts/image-1-new.png')).toBe('png-bytes')
  })

  it('validates before saving anything', async () => {
    const adapter = memoryAdapter({ posts: seed() })
    const { storage, files } = fakeStorage()
    const wrongType = new File(['text'], 'notes.txt', { type: 'text/plain' })
    const state = formState(await run(resource(), '/posts?action=new', { adapter, storage, form: { title: 'Gig', image: wrongType } }))
    expect(state.errors.image?.[0]).toMatch(/not an accepted file type/)
    expect(files.size).toBe(0)
    // A File can't be refilled into the form, so it isn't handed back as a value
    expect(state.values).toEqual({ title: 'Gig' })
  })

  it('deletes the upload again when the row fails to save', async () => {
    const base = memoryAdapter({ posts: seed() })
    const failing: CmsAdapter = { ...base, create: async () => { throw new Error('db down') }, mapError: () => ({ message: 'Nope' }) }
    const { storage, files, removed } = fakeStorage()
    const state = formState(await run(resource(), '/posts?action=new', { adapter: failing, storage, form: { title: 'Gig', image: png() } }))
    expect(state.serverError).toBe('Nope')
    expect(removed).toEqual(['posts/image-1-new.png'])
    expect(files.size).toBe(0)
  })

  it('shows a field error when storage fails', async () => {
    const { storage } = fakeStorage()
    const broken: CmsStorage = { ...storage, save: async () => { throw new Error('bucket gone') } }
    const state = formState(await run(resource(), '/posts?action=new', { adapter: memoryAdapter({ posts: seed() }), storage: broken, form: { title: 'Gig', image: png() } }))
    expect(state.errors.image).toEqual(['The file could not be uploaded. Please try again.'])
  })
})

describe('uploads: edit', () => {
  it('previews the stored file, and stops requiring a new one', async () => {
    const { storage } = fakeStorage()
    const state = formState(await run(resource(), '/posts?action=edit&id=1', { adapter: memoryAdapter({ posts: seed() }), storage }))
    expect(state.form.fields.image.rules?.required).toBe(false)
    expect(state.form.fields.image__remove).toMatchObject({
      type: 'custom',
      props: { url: '/files/posts/image-old.png', fileName: 'image-old.png', image: true },
    })
    // Nothing stored for the brochure, so no preview
    expect(state.form.fields.brochure__remove).toBeUndefined()
  })

  it('keeps the stored file when no new one is chosen', async () => {
    const adapter = memoryAdapter({ posts: seed() })
    const { storage, removed } = fakeStorage()
    await run(resource(), '/posts?action=edit&id=1', { adapter, storage, form: { title: 'Renamed' } })
    expect(await adapter.findOne('posts', 'id', 1, ['title', 'image'])).toEqual({ title: 'Renamed', image: 'posts/image-old.png' })
    expect(removed).toEqual([])
  })

  it('replaces the file and removes the old one', async () => {
    const adapter = memoryAdapter({ posts: seed() })
    const { storage, removed } = fakeStorage()
    await run(resource(), '/posts?action=edit&id=1', { adapter, storage, form: { title: 'Poster', image: png() } })
    expect(await adapter.findOne('posts', 'id', 1, ['image'])).toEqual({ image: 'posts/image-1-new.png' })
    expect(removed).toEqual(['posts/image-old.png'])
  })

  it('clears an optional file when Remove is ticked', async () => {
    const adapter = memoryAdapter({ posts: [{ id: 1, title: 'Poster', image: 'posts/a.png', brochure: 'posts/b.pdf' }] })
    const { storage, removed } = fakeStorage()
    await run(resource(), '/posts?action=edit&id=1', { adapter, storage, form: { title: 'Poster', brochure__remove: 'on' } })
    expect(await adapter.findOne('posts', 'id', 1, ['image', 'brochure'])).toEqual({ image: 'posts/a.png', brochure: null })
    expect(removed).toEqual(['posts/b.pdf'])
  })

  it('will not remove a required file without a replacement', async () => {
    const adapter = memoryAdapter({ posts: seed() })
    const { storage, removed } = fakeStorage()
    const state = formState(await run(resource(), '/posts?action=edit&id=1', { adapter, storage, form: { title: 'Poster', image__remove: 'on' } }))
    expect(state.errors.image).toEqual(['Image is required'])
    expect(await adapter.findOne('posts', 'id', 1, ['image'])).toEqual({ image: 'posts/image-old.png' })
    expect(removed).toEqual([])
  })
})

describe('uploads: delete', () => {
  it('removes the files of a permanently deleted row, single or bulk', async () => {
    const adapter = memoryAdapter({ posts: [...seed(), { id: 3, title: 'Third', image: 'posts/c.png', brochure: 'posts/c.pdf' }] })
    const { storage, removed } = fakeStorage()
    await run(resource(), '/posts?action=delete&id=1', { adapter, storage, form: {} })
    expect(removed).toEqual(['posts/image-old.png'])

    await run(resource(), '/posts?action=bulk', { adapter, storage, form: { bulk: 'delete', ids: '3' } })
    expect(removed).toEqual(['posts/image-old.png', 'posts/c.png', 'posts/c.pdf'])
  })

  it('keeps files through a soft delete, which can be undone', async () => {
    const adapter = memoryAdapter({ posts: seed() })
    const { storage, removed } = fakeStorage()
    await run(resource({ softDelete: { column: 'deleted_at' } }), '/posts?action=delete&id=1', { adapter, storage, form: {} })
    expect(removed).toEqual([])
  })
})

describe('uploads: display', () => {
  it('lists an image as a linked thumbnail and anything else as a link', async () => {
    const adapter = memoryAdapter({ posts: [{ id: 1, title: 'Poster', image: 'posts/a.png', brochure: 'posts/guide.pdf' }] })
    const { storage } = fakeStorage()
    const state = listState(await run(resource(), '/posts', { adapter, storage }))
    const image = state.columns.find((c) => c.key === 'image')!
    expect(image.format!('posts/a.png', {})).toEqual({ image: '/files/posts/a.png', label: 'a.png', href: '/files/posts/a.png' })

    const view = (await run(resource(), '/posts?action=view&id=1', { adapter, storage }) as { state: CmsState }).state
    if (view.mode !== 'view') throw new Error('expected view')
    expect(view.items.find((i) => i.key === 'brochure')!.value).toEqual({ text: 'guide.pdf', href: '/files/posts/guide.pdf' })
  })
})

describe('uploads: rendered', () => {
  it('renders a multipart edit form with the current file and a remove box', async () => {
    const adapter = memoryAdapter({ posts: seed() })
    const { storage } = fakeStorage()
    const url = new URL('http://localhost/posts?action=edit&id=1')
    const result = await runCmsResource(resource(), { request: new Request(url), url, cookies: fakeCookies(), adapter, storage })
    expect(result).toHaveProperty('state')

    // load() doesn't pass storage, so render through a resource that previews without needing it
    const config = resource()
    config.fields = { ...config.fields, image: { ...config.fields.image, saveTo: '/tmp/unused' }, brochure: { ...config.fields.brochure, saveTo: '/tmp/unused' } }
    const { document } = await load(config, '/posts?action=edit&id=1', adapter)
    expect(document.querySelector('form.af-form')!.getAttribute('enctype')).toBe('multipart/form-data')
    expect(document.querySelector('.ac-current-file img')!.getAttribute('src')).toBe('posts/image-old.png')
    expect(document.querySelector('input[type="checkbox"][name="image__remove"]')).not.toBeNull()
  })

  it('shows thumbnails in the rendered list', async () => {
    const { document } = await load(resource({ fields: { image: { label: 'Image', type: 'file', list: true } } }), '/posts', memoryAdapter({ posts: seed() }))
    const img = document.querySelector('a.ac-table-cell__link img.ac-table-cell__image')!
    expect(img.getAttribute('src')).toBe('posts/image-old.png')
  })
})

describe('diskStorage', () => {
  it('saves under the table, links under the public path, and removes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ac-disk-'))
    try {
      const storage = diskStorage({ directory: dir, publicPath: '/uploads/' })
      const stored = await storage.save(new File(['hello'], '../../My Poster!.PNG'), { table: 'posts', field: 'image' })
      expect(stored).toMatch(/^posts\/My-Poster-[0-9a-f]{8}\.png$/)
      expect(await readFile(join(dir, stored), 'utf8')).toBe('hello')
      expect(storage.url(stored)).toBe(`/uploads/${stored}`)

      await storage.remove!(stored)
      await expect(stat(join(dir, stored))).rejects.toThrow()
      // Removing again is not an error
      await storage.remove!(stored)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('refuses to remove anything outside its directory', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'ac-disk-'))
    try {
      const outside = join(parent, 'keep.txt')
      await writeFile(outside, 'precious')
      const storage = diskStorage({ directory: join(parent, 'uploads'), publicPath: '/uploads' })
      await storage.remove!('../keep.txt')
      expect(await readFile(outside, 'utf8')).toBe('precious')
    } finally {
      await rm(parent, { recursive: true, force: true })
    }
  })
})
