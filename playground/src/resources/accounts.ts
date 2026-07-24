import { defineResource } from '@mattthehat/astro-cms'

export const accounts = defineResource({
  table: 'accounts',
  idColumn: 'id',
  basePath: '/accounts',
  singular: 'account',
  defaultSort: { column: 'name', dir: 'asc' },
  // Each account row links through to its scoped users
  children: [
    { label: 'Users', icon: 'lucide:users', basePath: '/users', param: 'account_id' },
  ],
  fields: {
    name: {
      label: 'Account name',
      rules: { required: true },
      list: true,
      search: true,
      sort: true,
    },
    plan: {
      label: 'Plan',
      type: 'select',
      options: [
        { value: 'free', label: 'Free' },
        { value: 'pro', label: 'Pro' },
        { value: 'enterprise', label: 'Enterprise' },
      ],
      rules: { required: true },
      list: { pill: 'primary' },
      sort: true,
    },
    created_at: { label: 'Created', add: false, edit: false, list: { format: 'datetime' }, sort: true },
  },
})
