import { defineResource } from '@mattthehat/astro-cms'

export const gigs = defineResource({
  table: 'gigs',
  idColumn: 'id',
  basePath: '/',
  singular: 'gig',
  defaultSort: { column: 'date', dir: 'asc' },
  perPage: 5,
  perPageOptions: [5, 10, 25],
  csv: true,
  softDelete: { column: 'deleted_at' },
  timestamps: { updated: 'updated_at' },
  concurrency: { column: 'updated_at' },
  fields: {
    artist: {
      label: 'Artist',
      rules: { required: true },
      list: true,
      search: true,
      sort: true,
    },
    // A foreign key: the form offers open venues, the list shows the venue's name
    venue_id: {
      label: 'Venue',
      rules: { required: true },
      list: true,
      relation: {
        table: 'venues',
        labelColumn: 'name',
        basePath: '/venues',
        filters: [{ type: 'bool', column: 'open' }],
      },
    },
    // An upload, saved through the `storage` passed to runCmsResource
    poster: {
      label: 'Poster',
      type: 'file',
      accept: 'image/*',
      rules: { maxFileSize: 5 },
      list: true,
    },
    // Choices come from the cities table at request time; the column stores the code
    city: {
      label: 'City',
      type: 'select',
      rules: { required: true },
      list: { pill: 'primary' },
      sort: true,
      loadOptions: async ({ adapter }) => {
        const { rows } = await adapter.findMany({
          table: 'cities',
          idColumn: 'code',
          columns: ['code', 'name'],
          filters: [{ type: 'bool', column: 'active' }],
          order: [{ column: 'name', dir: 'asc' }],
          limit: 100,
          offset: 0,
        })
        return rows.map((row) => ({ value: String(row.code), label: String(row.name) }))
      },
    },
    date: {
      label: 'Date',
      type: 'datetime-local',
      rules: { required: true },
      list: { format: 'datetime' },
      sort: true,
    },
    price: {
      label: 'Ticket price',
      type: 'number',
      step: '0.01',
      min: 0,
      list: { format: 'currency' },
      sort: true,
    },
    sold_out: {
      label: 'Sold out',
      type: 'switch',
      list: { format: 'bool' },
    },
    notes: {
      label: 'Notes',
      type: 'textarea',
      rows: 3,
    },
    // Derived from the row rather than stored — never selected or persisted
    billing: {
      label: 'Billing',
      list: true,
      hidden: true,
      compute: (row) => `${row.artist}${row.sold_out ? ' (sold out)' : ''}`,
    },
    updated_at: { label: 'Updated', add: false, edit: false, view: false },
  },
  filters: [
    // No options listed: the filter reuses the city field's loaded choices
    { type: 'select', key: 'city', label: 'City', column: 'city' },
    { type: 'relation', key: 'venue', label: 'Venue', column: 'venue_id' },
    { type: 'dateRange', key: 'date', label: 'Date', column: 'date' },
    { type: 'bool', key: 'sold_out', label: 'Sold out only', column: 'sold_out' },
    { type: 'nonempty', key: 'notes', label: 'Notes', column: 'notes', setLabel: 'Has notes', unsetLabel: 'No notes' },
  ],
})
