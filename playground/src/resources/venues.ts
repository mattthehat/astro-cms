import { defineResource } from '@mattthehat/astro-cms'

export const venues = defineResource({
  table: 'venues',
  idColumn: 'id',
  basePath: '/venues',
  singular: 'venue',
  defaultSort: { column: 'name', dir: 'asc' },
  fields: {
    name: { label: 'Name', rules: { required: true }, list: true, search: true, sort: true },
    city: { label: 'City', rules: { required: true }, list: true, sort: true },
    open: { label: 'Open', type: 'switch', list: { format: 'bool' } },
  },
})
