import { defineResource } from '@mattthehat/astro-cms'

// A manually ordered resource: drag the handle or use the arrows to rearrange.
// `position` isn't a field — the CMS manages it.
export const menu = defineResource({
  table: 'menu',
  idColumn: 'id',
  basePath: '/menu',
  singular: 'menu item',
  perPage: 5,
  reorder: { column: 'position' },
  fields: {
    label: {
      label: 'Label',
      rules: { required: true },
      list: true,
      search: true,
      sort: true,
    },
    href: {
      label: 'Link',
      rules: { required: true },
      list: true,
    },
    visible: {
      label: 'Visible',
      type: 'switch',
      list: { format: 'bool' },
    },
  },
  filters: [{ type: 'bool', key: 'visible', label: 'Visible only', column: 'visible' }],
})
