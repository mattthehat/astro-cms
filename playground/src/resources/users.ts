import { defineResource } from '@mattthehat/astro-cms'

export const users = defineResource({
  table: 'users',
  idColumn: 'id',
  basePath: '/users',
  singular: 'user',
  defaultSort: { column: 'name', dir: 'asc' },
  perPageOptions: [10, 25],
  csv: true,
  // Scoped to a parent account: list is filtered to it, new users are stamped
  // with it, and no user of another account can be edited/viewed/deleted here.
  scope: {
    column: 'account_id',
    parent: {
      table: 'accounts',
      idColumn: 'id',
      basePath: '/accounts',
      labelColumn: 'name',
      singular: 'account',
    },
  },
  fields: {
    name: { label: 'Name', rules: { required: true }, list: true, search: true, sort: true },
    email: { label: 'Email', type: 'email', rules: { required: true }, list: true, search: true, sort: true },
    role: {
      label: 'Role',
      type: 'select',
      options: [
        { value: 'admin', label: 'Admin' },
        { value: 'member', label: 'Member' },
      ],
      rules: { required: true },
      list: { pill: 'neutral' },
      sort: true,
    },
    active: { label: 'Active', type: 'switch', list: { format: 'bool' } },
  },
})
