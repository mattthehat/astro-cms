import { diskStorage } from '@mattthehat/astro-cms/storage/disk'

// Uploads land in ./uploads (gitignored) and are served by src/pages/uploads/[...path].ts.
// Kept out of public/ because a built server only serves what existed at build time.
export const UPLOAD_DIR = './uploads'

export const storage = diskStorage({ directory: UPLOAD_DIR, publicPath: '/uploads' })
