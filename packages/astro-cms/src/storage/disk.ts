import { randomBytes } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { basename, extname, join, resolve, sep } from 'node:path'
import type { CmsStorage } from '../types'

export type DiskStorageOptions = {
  /** Directory uploads are written into, e.g. './uploads'. Created if missing. */
  directory: string
  /** URL prefix the directory is served under, e.g. '/uploads' */
  publicPath: string
}

/** A filesystem-safe stem: no path parts, odd characters or runaway length */
const safeStem = (name: string): string =>
  basename(name, extname(name)).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'file'

/**
 * Stores uploads on the local disk under `directory/<table>/`, with a random
 * suffix so same-named files never collide. You still have to serve that
 * directory at `publicPath` — see the README for a production-safe route.
 * Needs a Node-compatible runtime.
 */
export const diskStorage = ({ directory, publicPath }: DiskStorageOptions): CmsStorage => {
  const root = resolve(directory)
  const prefix = publicPath.replace(/\/+$/, '')

  /** Resolves a stored value to a path, refusing anything that escapes the directory */
  const pathFor = (stored: string): string | null => {
    const full = resolve(root, stored)
    return full.startsWith(root + sep) ? full : null
  }

  return {
    async save(file, { table }) {
      const folder = safeStem(table)
      await mkdir(join(root, folder), { recursive: true })
      const ext = extname(file.name).toLowerCase().replace(/[^a-z0-9.]/g, '')
      const name = `${safeStem(file.name)}-${randomBytes(4).toString('hex')}${ext}`
      await writeFile(join(root, folder, name), new Uint8Array(await file.arrayBuffer()))
      return `${folder}/${name}`
    },

    url(stored) {
      return `${prefix}/${stored.split('/').map(encodeURIComponent).join('/')}`
    },

    async remove(stored) {
      const path = pathFor(stored)
      if (!path) return
      // Already gone is fine — the goal is that it doesn't exist
      await unlink(path).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err
      })
    },
  }
}
