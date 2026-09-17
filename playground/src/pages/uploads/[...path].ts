import type { APIRoute } from 'astro'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { UPLOAD_DIR } from '../../lib/storage'

const TYPES: Record<string, string> = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

// Serves stored uploads. Only known types are served, and never as HTML or SVG,
// so an uploaded file can't run script on this origin.
export const GET: APIRoute = async ({ params }) => {
  const root = resolve(UPLOAD_DIR)
  const file = resolve(root, params.path ?? '')
  const type = TYPES[extname(file).toLowerCase()]
  if (!file.startsWith(root + sep) || !type) return new Response('Not found', { status: 404 })

  try {
    return new Response(await readFile(file), {
      headers: { 'content-type': type, 'x-content-type-options': 'nosniff' },
    })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
