# @mattthehat/astro-cms

A config-driven admin CMS for Astro, built on
[`@mattthehat/astro-forms`](https://www.npmjs.com/package/@mattthehat/astro-forms).
One resource configuration object drives a complete list/create/edit/view/delete
admin screen: a sortable, searchable, filterable, paginated table; create and edit
forms rendered and validated by astro-forms; a read-only detail view; and lifecycle
hooks around persistence.

The database is reached through a small adapter interface, so the core is entirely
database-agnostic. An official [atlas-mysql](https://www.npmjs.com/package/atlas-mysql)
adapter ships as a subpath export, alongside an in-memory adapter for prototyping
and tests.

- One `defineResource` config: fields drive the forms, the table columns, the detail
  view, search and sort — no duplication between screens.
- Filters (select, date range, boolean, presence, set/unset) declared per resource
  and translated by the adapter.
- Lifecycle hooks: transform rows before insert/update, block deletes, override
  redirects, and register custom POST actions.
- `canCreate` gate and pluggable row actions for per-user permissions.
- Flash messages over a redirect (POST → redirect → GET), no client state.
- Zero runtime dependencies; icons are inline SVG. Styles ship precompiled; theming
  via `--ac-*` CSS custom properties.
- Works without client-side JavaScript: plain forms, links and redirects.
- Responsive list: rows become labelled cards on narrow screens.

## Installation

```sh
pnpm add @mattthehat/astro-cms @mattthehat/astro-forms
# or: npm install @mattthehat/astro-cms @mattthehat/astro-forms
```

Astro `^6.4.5 || ^7.0.0` and `@mattthehat/astro-forms ^0.2.0` are peer dependencies. The CMS
handles POSTs, so its pages must be server-rendered (`output: 'server'`, or
`prerender = false` on the page). `atlas-mysql` is an optional peer dependency —
install it only if you use the atlas adapter.

## Quick start

A complete admin screen. `runCmsResource` executes the request (list, form render,
create, update, delete, custom action) and either redirects or returns view state
for `<Cms />`.

```astro
---
// src/pages/admin/gigs.astro
import { Cms, runCmsResource, defineResource } from '@mattthehat/astro-cms';
import { atlasAdapter } from '@mattthehat/astro-cms/adapters/atlas-mysql';
import Admin from '../../layouts/Admin.astro';
import { orm } from '../../lib/db';
import '@mattthehat/astro-forms/styles.css';
import '@mattthehat/astro-cms/styles.css';

const gigs = defineResource({
  table: 'gigs',
  idColumn: 'id',
  basePath: '/admin/gigs',
  singular: 'gig',
  defaultSort: { column: 'date', dir: 'asc' },
  fields: {
    artist: { label: 'Artist', rules: { required: true }, list: true, search: true, sort: true },
    venue:  { label: 'Venue', rules: { required: true }, list: true, search: true },
    date:   { label: 'Date', type: 'datetime-local', rules: { required: true }, list: { format: 'datetime' }, sort: true },
    price:  { label: 'Price', type: 'number', step: '0.01', list: { format: 'currency' }, sort: true },
    sold_out: { label: 'Sold out', type: 'switch', list: { format: 'bool' } },
  },
  filters: [
    { type: 'dateRange', key: 'date', label: 'Date', column: 'date' },
    { type: 'bool', key: 'sold_out', label: 'Sold out only', column: 'sold_out' },
  ],
});

const result = await runCmsResource(gigs, {
  request: Astro.request,
  url: Astro.url,
  cookies: Astro.cookies,
  adapter: atlasAdapter(orm),
});

if ('redirect' in result) return Astro.redirect(result.redirect);
---

<Admin title="Gigs">
  <Cms config={gigs} state={result.state} url={Astro.url} />
</Admin>
```

That one page now serves the whole resource: `/admin/gigs` lists, `?action=new`
creates, `?action=edit&id=7` edits, `?action=view&id=7` shows the detail screen and
a POST to `?action=delete&id=7` deletes.

`<Cms />` renders bare — a single `div.ac-cms` with no app chrome — so you wrap it
in your own layout and navigation.

## Fields

A CMS field is an astro-forms
[`FieldConfig`](https://www.npmjs.com/package/@mattthehat/astro-forms) (label, type,
rules, options, widths…) plus flags that drive the admin screens:

| Flag | Effect |
| --- | --- |
| `list` | Show as a table column. `true`, or a `ColumnConfig` (below). |
| `search` | Include in the free-text search. |
| `sort` | Render the column header as a sort toggle. |
| `add` / `edit` | Include on the create / edit form. Default `true`. |
| `view` | Include on the detail screen. Default `true`. |
| `virtual` | Not a database column — excluded from SELECTs and persisted rows. |
| `compute` | Derive the value from the row after the read. Implies `virtual`, and stays off the forms. |
| `relation` | A foreign key: a select of the related rows, shown by label. See [Relations](#relations). |
| `loadOptions` | Load a select/radio/checkbox group's choices per request. See [Choices](#choices). |
| `hidden` | Listed, but off by default — users switch it on in the column picker. |
| `export` | Set `false` to keep a listed column out of the CSV export. |

Everything astro-forms supports works here: validation rules produce inline errors
with repopulated values, and custom field components keep working. `type: 'file'`
fields are saved through a storage — see [File uploads](#file-uploads).

### List columns

Pass an object to `list` to control the rendering:

```ts
price:  { label: 'Price', type: 'number', list: { format: 'currency' } },
status: { label: 'Status', type: 'select', options: statuses, list: { pill: 'primary' } },
fee:    { label: 'Fee', type: 'number', list: { suffix: '%' } },
owner:  { label: 'Owner', list: { decorate: (value, row) => ({ text: String(value), pill: row.active ? 'success' : 'neutral' }) } },
```

- `format` — `'text' | 'date' | 'datetime' | 'bool' | 'currency'`. `bool` renders a
  tick or cross icon; `date`/`datetime` format `Date` values; `currency` formats
  numbers.
- `pill`, `prefix`, `suffix` — wrap or annotate the formatted value.
- `decorate(value, row)` — full control; return a string or a
  `CellContent` (`{ text, pill, icon, iconVariant, prefix, suffix, label, href, image }`).
- `label` — override the column heading (defaults to the field label).

### Computed columns

`compute` derives a value from the row once it has been read. The field is never
selected from the database and never persisted, so it is how a virtual field earns
a place in the table, the detail screen and the CSV export:

```ts
billing: {
  label: 'Billing',
  list: true,
  compute: (row) => `${row.artist}, ${row.city}`,
},
```

### Choices

Selects, radios and checkbox groups take their choices from `options`, or from
`loadOptions` when the list lives somewhere else — a lookup table, an API, or
something that depends on the user:

```ts
city: {
  label: 'City',
  type: 'select',
  list: { pill: 'primary' },
  rules: { required: true },
  loadOptions: async ({ adapter, user, request, url }) => {
    const { rows } = await adapter.findMany({
      table: 'cities', idColumn: 'code', columns: ['code', 'name'],
      filters: [{ type: 'bool', column: 'active' }],
      order: [{ column: 'name', dir: 'asc' }], limit: 100, offset: 0,
    });
    return rows.map((row) => ({ value: String(row.code), label: String(row.name) }));
  },
},
```

The loader runs at most once per request, however many places use its choices.
Whether choices are static or loaded:

- **The submitted value must be one of them.** A forged value gets a field error
  instead of being saved; for checkbox groups every ticked value is checked.
- **Editing keeps a stored value that's no longer offered** (an inactive city), so
  saving an unrelated change doesn't fail or clear it.
- **The list and view show the label** instead of the stored value (`LDN` → London;
  checkbox groups join their labels). Rows, hooks and the CSV export keep the stored
  value, and sorting orders by it. A loader only runs for the list when its column
  is shown.
- **A select filter can reuse them** instead of repeating the options — see
  [Filters](#filters).

Use `loadOptions` for short lists that load in full. For a foreign key into a table
that grows, use a [relation](#relations), which labels only the rows on the page
and links to them.

### Relations

Give a foreign-key field a `relation` and it becomes a choice of rows from the other
table:

```ts
venue_id: {
  label: 'Venue',
  list: true,
  rules: { required: true },
  relation: {
    table: 'venues',
    labelColumn: 'name',
    basePath: '/admin/venues',                   // optional: labels link to the venue
    filters: [{ type: 'bool', column: 'open' }], // optional: narrow the choices
  },
},
```

- **Forms** render a select of the related rows, ordered by label (`sort` to change
  that). A required relation starts on a disabled "Choose…"; an optional one offers
  "— None —", which saves `null`. Set `type: 'radio'` for radio buttons instead.
- **The submitted id is checked** against the choices on the server, so a forged
  value — a row that doesn't exist, or one the `filters` exclude — gets a field
  error rather than being saved. Digit-only ids are saved as numbers.
- **Editing keeps a stored choice** that is no longer offered (a venue that has since
  closed), so saving an unrelated change doesn't clear it.
- **The list and view** show the related row's `labelColumn` instead of the id,
  linked to `basePath` when set. Labels for a page are fetched in one batch through
  the adapter's optional `findByIds`, or one `findOne` per distinct id without it.
  A `decorate` function receives the label. The row itself — and so hooks, row
  actions and the CSV export — keeps the raw id.

`idColumn` defaults to `'id'`, and `limit` (default 500) caps how many choices
are loaded, so a relation to a very large table wants `filters` or a different
control. Filter the list by a relation with a `relation` filter
([Filters](#filters)).

### File uploads

A `type: 'file'` field stores one uploaded file per row. The file goes to a
**storage** you pass to `runCmsResource`, and its column holds the string the
storage returns:

```ts
// src/resources/gigs.ts
poster: {
  label: 'Poster',
  type: 'file',
  accept: 'image/*',
  rules: { required: true, maxFileSize: 5 },   // megabytes
  list: true,
},
```

```astro
---
import { diskStorage } from '@mattthehat/astro-cms/storage/disk';

const storage = diskStorage({ directory: './uploads', publicPath: '/uploads' });

const result = await runCmsResource(gigs, {
  request: Astro.request, url: Astro.url, cookies: Astro.cookies, adapter, storage,
});
---
```

- **Validation runs first.** astro-forms checks `accept`, `maxFileSize` and
  `required` before anything is written, and the form switches to multipart on its
  own.
- **Editing:** leaving the input empty keeps the stored file, so a field that already
  has one stops being required. The form previews the current file (a thumbnail for
  images) with a **Remove this file** checkbox. Removing a required file without
  choosing a replacement is refused.
- **Clean-up:** when a file is replaced or removed, or its row is permanently deleted,
  the old file is deleted through `storage.remove`. A soft delete keeps it, since the
  row can be restored. If the row fails to save, this request's upload is deleted
  again.
- **The list and view** show images (`.png`, `.jpg`, `.webp`, `.gif`, `.avif`,
  `.svg`) as linked thumbnails and other files as a link.

A field with astro-forms' own `saveTo` still works without a storage: the saved path
is stored as-is. Upload fields hold a single file; `multiple` is refused.

#### Serving uploads

`diskStorage` writes to `directory/<table>/<name>-<random>.<ext>` and links to
`publicPath`, but serving that directory is up to you. Avoid `public/` — a built
server only serves what existed at build time. A small route works anywhere:

```ts
// src/pages/uploads/[...path].ts
import type { APIRoute } from 'astro';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf' };

export const GET: APIRoute = async ({ params }) => {
  const root = resolve('./uploads');
  const file = resolve(root, params.path ?? '');
  const type = TYPES[extname(file).toLowerCase()];
  if (!file.startsWith(root + sep) || !type) return new Response('Not found', { status: 404 });
  try {
    return new Response(await readFile(file), { headers: { 'content-type': type, 'x-content-type-options': 'nosniff' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
};
```

Serve only the types you expect, and never user uploads as HTML or SVG from your own
origin — that would let an uploaded file run script as your site.

#### Writing your own storage

Anything with `save` and `url` (plus `remove` for clean-up) will do — S3, R2, a CDN:

```ts
import type { CmsStorage } from '@mattthehat/astro-cms';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const s3 = new S3Client({});
const Bucket = 'my-uploads';

export const s3Storage: CmsStorage = {
  async save(file, { table }) {
    const Key = `${table}/${crypto.randomUUID()}-${file.name.replace(/[^\w.-]+/g, '-')}`;
    await s3.send(new PutObjectCommand({ Bucket, Key, Body: new Uint8Array(await file.arrayBuffer()), ContentType: file.type }));
    return Key;
  },
  url: (key) => `https://${Bucket}.s3.amazonaws.com/${key}`,
  async remove(key) {
    await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
  },
};
```

### Sorting

Clicking a `sort: true` header orders by that column; **shift-clicking** adds a
column to the ordering rather than replacing it, and each active header shows its
rank. The state lives in the query string as `?sort=city:asc,price:desc`, so a
sorted view is shareable. The older `?sort=city&dir=asc` form still works.

Adapters receive the full ordering as `order`, with `order[0]` mirrored into `sort`
so an adapter written before multi-column sort keeps working.

### Page size, columns and export

```ts
perPageOptions: [10, 25, 50],   // renders a page-size picker
csv: true,                      // or { filename: 'gigs.csv', maxRows: 5000 }
```

`?perPage=` only accepts a value from `perPageOptions`, so the query string cannot
ask for an unbounded page. Lists open with `perPage` rows, or the first choice if it
isn't set; a `perPage` missing from the choices is added to them. The column picker writes `?cols=`, and the CSV export
covers every row matching the current search, filters and ordering — not just the
page on screen. Enabling `csv` means `runCmsResource` can return a `Response`:

```ts
if ('redirect' in result) return Astro.redirect(result.redirect);
if ('response' in result) return result.response;
```

### Narrow screens

On a phone, or any container under about 40rem wide, the list table switches to
cards: each row stacks its cells, each headed by its column label, with the row
actions below. The header shrinks to the select-all checkbox and a row of sort
toggles. The switch uses a container query on the table's own wrapper, so a table
in a narrow sidebar or split pane gets cards too, whatever the viewport width.

To keep the table and scroll it sideways instead:

```ts
mobile: 'scroll',
```

Either way the table never widens the page. A table wider than its space scrolls
inside its own box, even when the host layout puts the CMS in a flex or grid column.
From 40rem up, the row actions stay pinned to the right edge while it scrolls.

## Filters

Declared per resource; the toolbar renders them and the adapter translates the
active ones. `column` always comes from your config, never from the URL.

```ts
filters: [
  { type: 'select', key: 'city', label: 'City', column: 'city', options: cities },
  { type: 'dateRange', key: 'date', label: 'Date', column: 'date' },
  { type: 'bool', key: 'live', label: 'Live only', column: 'live' },
  { type: 'present', key: 'paid', label: 'Has payment', column: 'paid_at' },
  { type: 'nonempty', key: 'bio', label: 'Bio', column: 'bio', setLabel: 'Has bio', unsetLabel: 'No bio' },
],
```

Leave `options` off a `select` filter to reuse a field's [choices](#choices), static
or loaded — the field named by `field`, or by the filter's `column` when omitted —
so they're defined once:

```ts
{ type: 'select', key: 'city', label: 'City', column: 'city' },
```

A `relation` filter offers the rows of a [relation](#relations) field and filters by
the chosen id; it reads the choices from the field named by `field` (default: the
filter's `column`):

```ts
{ type: 'relation', key: 'venue', label: 'Venue', column: 'venue_id' },
```

`filters` can also be an async function returning the array — useful when the
options come from the database.

## Hooks

Hooks wrap the default persistence. `before*` hooks can transform the row;
returning a path from any hook overrides the default redirect.

```ts
hooks: {
  beforeInsert: (row, ctx) => ({ ...row, created_by: ctx.user?.id ?? null }),
  afterInsert: (id, data, ctx) => {
    ctx.flash([{ variant: 'info', message: `Invite sent to ${data.email}` }]);
    return `/admin/users?action=view&id=${id}`;
  },
  beforeDelete: (id, ctx) => {
    if (id === ctx.user?.id) {
      ctx.flash([{ variant: 'error', message: 'You cannot delete yourself.' }]);
      return '/admin/users'; // returning a path blocks the delete
    }
  },
  // Custom POST handlers, keyed by ?action=
  actions: {
    resend: async (id, ctx) => {
      await resendInvite(id);
      ctx.flash([{ variant: 'success', message: 'Invite resent.' }]);
      return '/admin/users';
    },
  },
},
```

The `data` argument to `afterInsert`/`afterUpdate` is typed from your field map —
a `switch` field arrives as `boolean`, a multi-`select` as `string[]`.

### Permissions

```ts
canCreate: (ctx) => ctx.user?.role === 'admin',
canEdit: (ctx) => ctx.user?.role === 'admin',
canDelete: (ctx) => ctx.user?.role === 'admin',
rowActions: (ctx) => [
  { label: 'View', icon: 'lucide:eye', href: (row) => `/admin/gigs?action=view&id=${row.id}` },
  ...(ctx.user?.role === 'admin' ? defaultRowActions : []),
],
```

`canCreate` hides the "New" button and blocks the create form and its POST
server-side. `canEdit` does the same for editing: when it returns false the Edit
row action and the view screen's Edit CTA are hidden, and the edit form/POST is
blocked server-side — set `canEdit: () => false` for a read-only resource.
`canDelete` hides the Delete row action and rejects the delete POST before the
adapter is touched. Each gate is enforced server-side, not just in the UI, so a
hand-crafted POST is refused too.

`rowActions` replaces the default Edit/Delete pair; entries are links
(`href`) or POST forms (`formAction`, with optional `confirm`), and `show(row)`
hides an action per row. Note that a custom `rowActions` takes over completely —
it is not filtered by the gates, so apply them yourself as in the example above.

### Bulk actions

Selection checkboxes appear as soon as there is a bulk action to run. By default
that is a single Delete, offered whenever `canDelete` allows it. Replace the set to
add your own, and handle them in `hooks.bulk`:

```ts
bulkActions: () => [
  { key: 'delete', label: 'Delete selected', icon: 'lucide:trash-2', variant: 'danger',
    confirm: 'Delete {n} gigs? This cannot be undone.' },
  { key: 'publish', label: 'Publish', variant: 'primary' },
],
hooks: {
  bulk: {
    publish: async (ids, ctx) => {
      await publishAll(ids);
      ctx.flash([{ variant: 'success', message: `${ids.length} published.` }]);
    },
  },
},
```

Return `[]` from `bulkActions` to turn selection off entirely. `{n}` in a `confirm`
is replaced with the number selected. The `delete` key is handled for you unless
you define it in `hooks.bulk`. Bulk delete uses the adapter's optional `removeMany`
when it has one, and otherwise falls back to one `remove` per id.

### Soft delete

```ts
softDelete: { column: 'deleted_at' },
```

Deleting then stamps that column instead of issuing a DELETE. Those rows drop out
of the list, and a Deleted tab appears where they can be restored — or removed for
real. A soft-deleted row is treated as missing if someone reaches its view or edit
URL directly.

This rides on the existing `nonempty` filter rather than a new adapter concept, so
every adapter that implements `CmsAdapter` supports it without changes.

### Manual ordering

Let users arrange rows by hand — menu items, slides, FAQs — by naming the column
that holds each row's position:

```ts
export const menu = defineResource({
  table: 'menu',
  idColumn: 'id',
  basePath: '/admin/menu',
  singular: 'menu item',
  reorder: { column: 'position' },
  fields: {
    label: { label: 'Label', list: true, rules: { required: true } },
    href:  { label: 'Link', list: true, rules: { required: true } },
  },
});
```

Reordering is off unless `reorder` is set. With it, each row gains:

- **a drag handle** — drag rows within the page (mouse, pen or touch). The new
  order is saved in the background, with no page reload.
- **move up / move down buttons** — these work without JavaScript, give keyboard
  users a way to reorder, and cross page boundaries: moving the last row on a page
  down swaps it with the first row of the next page, and the list follows it there.

The list opens in manual order (lowest position first) unless you set a
`defaultSort`. The controls only appear while the list is in manual order, so
clicking another column's header hides them and offers a "Switch to manual order"
link back. They also need `canEdit` — enforced server-side — and are hidden in the
soft-delete trash.

`column` needn't be a field; the CMS manages it:

- A new row joins the end of the order (one past the highest position), unless
  a position was supplied.
- A move swaps position values between rows rather than renumbering the table, so
  positions can be sparse (10, 20, 30…) and only the rows that moved are written.
- Rows with a missing or shared position — say, ones that existed before you added
  `reorder` — are renumbered 1…n in their current order the first time someone
  reorders.
- With search or filters active, a move skips the rows the filter hides.
- On a [scoped child](#parentchild-resources), positions are per parent.

Run code after a change with the `afterReorder` hook, which receives the ids whose
position changed:

```ts
hooks: {
  afterReorder: async (ids, ctx) => {
    await purgeCache('menu');
  },
},
```

The drag handle posts with `Accept: application/json` and gets back a JSON
`Response`, so your page must return `result.response` when it is present — the
same line the CSV export already needs:

```ts
if ('response' in result) return result.response;
```

Adapters may implement the optional `reorder` method to write a batch of positions
together; the atlas-mysql adapter does so in a single transaction. Without it the
engine calls `update` once per changed row.

### Timestamps and concurrency

```ts
timestamps: { created: 'created_at', updated: 'updated_at' },
concurrency: { column: 'updated_at' },
```

`timestamps` stamps both columns on insert and `updated` on every edit.
`concurrency` guards against two people editing the same row: the edit form carries
the row's current version, and a save is refused if the row changed in the
meantime. The user gets their input back with an explanation and a fresh token
rather than silently overwriting the other person's work. Any column that changes
on write does the job — an `updated_at` timestamp or an integer version counter.

### Cross-site request forgery

Every mutation is a same-origin form POST to an on-demand rendered page, which
Astro's built-in `security.checkOrigin` already rejects when it comes from
another origin. That defaults to `true`, so there is nothing to configure and
this package adds no token of its own. If you have turned it off globally, turn
it back on for your admin routes.

### Identifiers

`idColumn` need not be an integer. Digit-only ids are passed to the adapter as
numbers; anything else — UUIDs, slugs — is passed through as a string and
escaped into the action URLs.

## Parent/child resources

A resource can be scoped to a parent row through a foreign key — an account's
users, a project's tasks. Declare the FK column with `scope`, and supply the
parent's id at run time:

```ts
// src/resources/users.ts
export const users = defineResource({
  table: 'users',
  idColumn: 'id',
  basePath: '/users',
  singular: 'user',
  scope: {
    column: 'account_id',
    parent: {
      table: 'accounts',
      idColumn: 'id',
      basePath: '/accounts',
      labelColumn: 'name',   // shown in the breadcrumb
      singular: 'account',
    },
  },
  fields: {
    name:  { label: 'Name', list: true, rules: { required: true } },
    email: { label: 'Email', type: 'email', list: true, rules: { required: true } },
  },
});
```

```astro
---
// src/pages/users.astro — the page decides where the scope comes from
const accountId = Astro.url.searchParams.get('account_id');
if (!accountId) return Astro.redirect('/accounts');

const result = await runCmsResource(users, {
  request: Astro.request,
  url: Astro.url,
  cookies: Astro.cookies,
  adapter,
  scope: { account_id: accountId },
});
if ('redirect' in result) return Astro.redirect(result.redirect);
if ('response' in result) return result.response;
---
<Cms config={users} state={result.state} url={Astro.url} />
```

Given a scope value, the engine:

- filters the list to that parent (a forced filter the query string cannot widen),
- stamps the FK onto every new row, so a child always lands under its parent,
- **guards every view/edit/delete/bulk against a forged `?id=`** belonging to a
  different parent — enforced server-side, so a hand-crafted request is refused,
  not merely hidden,
- hides the FK column from the create and edit forms,
- keeps the scope on every generated link and post-mutation redirect.

The scope value comes from the run context, so the page is free to read it from a
query param (as above), a route param (`/accounts/[id]/users` → `Astro.params`),
or the session. With no value supplied the resource is an ordinary, unscoped
list — access control is yours to enforce in the page.

### Linking parent to child

Give the parent resource `children` to render a link on each of its rows:

```ts
export const accounts = defineResource({
  // ...
  children: [
    { label: 'Users', icon: 'lucide:users', basePath: '/users', param: 'account_id' },
  ],
});
```

Each row then offers a "Users" action pointing at `/users?account_id=<id>`, and
the scoped child renders a breadcrumb (Accounts › Acme Ltd › Users) by fetching
the parent row to name it. `param` defaults to the parent's `idColumn`.

No adapter work is needed: scoping reuses the equality filter every adapter
already implements.

## Translating and customising text

Every piece of text the CMS shows, and the locale and currency its formatters use,
comes from a `CmsMessages` object. Override any part of it — once for the whole
app through the run context, or per resource. The rest falls back to English:

```ts
// src/lib/cms.ts
import type { CmsMessages } from '@mattthehat/astro-cms';

export const french: Partial<CmsMessages> = {
  locale: 'fr-FR',
  currency: 'EUR',
  plural: (singular) => `${singular}s`,
  yes: 'Oui',
  no: 'Non',
  search: 'Rechercher',
  searchPlaceholder: 'Rechercher…',
  newCta: (singular) => `+ Nouveau ${singular}`,
  showing: (start, end, total) => `${start}–${end} sur ${total}`,
  saved: (singular) => `${singular} enregistré.`,
  // …
};
```

```ts
const result = await runCmsResource(gigs, { request, url, cookies, adapter, messages: french });
```

```ts
defineResource({
  // …
  messages: { newCta: () => '+ Book a gig' },   // wins over the run context
});
```

Messages that mention a resource are functions of its noun — `singular` as
configured, and the plural from `config.plural` or `messages.plural` — so each
language can inflect and capitalise as it needs. The full list, with the English
defaults, is `defaultMessages` in `src/messages.ts`. `locale` drives the `date`,
`datetime` and `currency` column formats, and `currency` picks the currency. The
older `labels` (`newHeading`, `newCta`, `createSubmit`, `createNote`) still take
precedence for their one resource.

Field labels, filter labels and bulk action labels are already yours, in the
resource config.

## Adapters

The engine only ever talks to a `CmsAdapter`, so the core never emits SQL:

```ts
interface CmsAdapter {
  findMany(q: ListQuery): Promise<{ rows: CmsRow[]; total: number }>
  findOne(table: string, idColumn: string, id: CmsId, columns: string[]): Promise<CmsRow | null>
  create(table: string, data: CmsRow): Promise<CmsId>
  update(table: string, idColumn: string, id: CmsId, data: CmsRow): Promise<void>
  remove(table: string, idColumn: string, id: CmsId): Promise<void>
  mapError(err: unknown, fields: CmsFieldMap): MappedError

  // Optional
  removeMany?(table: string, idColumn: string, ids: CmsId[]): Promise<void>
  findByIds?(table: string, idColumn: string, ids: CmsId[], columns: string[]): Promise<CmsRow[]>
  reorder?(table: string, idColumn: string, column: string, updates: PositionUpdate[]): Promise<void>
}
```

`ListQuery` carries the SELECT columns, the trimmed search term and its columns, the
active `FilterState[]` (already parsed from the URL by the engine), the sort and the
page window. `mapError` turns a thrown persistence error into field-level errors
and/or a form-level message; return `{ errors: { email: ['Email is already in use'] } }`
to land a message on an input.

### atlas-mysql

```ts
import { atlasAdapter } from '@mattthehat/astro-cms/adapters/atlas-mysql';
import { MySQLORM } from 'atlas-mysql';

const orm = new MySQLORM({ host, user, password, database });
const adapter = atlasAdapter(orm);
```

Search and filters become fully parameterised WHERE clauses. MySQL constraint
errors are mapped onto the form: `ER_DUP_ENTRY` finds the field with
`rules: { unique: true }` whose name appears in the violated key; `ER_DATA_TOO_LONG`
lands on the named column.

### memory

```ts
import { memoryAdapter } from '@mattthehat/astro-cms/adapters/memory';

const adapter = memoryAdapter({
  gigs: [{ id: 1, artist: 'Slowdive', venue: 'Roundhouse' /* … */ }],
});
```

Plain arrays with search, all five filter types, sort and pagination — no database.
It powers this repo's playground and tests, and is handy for prototyping a resource
before the schema exists. State lives for the adapter instance's lifetime.

### Writing your own

Implement the six required methods for your backend (Postgres, SQLite, an HTTP
API…) and pass the instance to `runCmsResource`. The adapter contract test in
`packages/astro-cms/test/adapters.test.ts` shows the exact expected behaviour —
point it at your adapter to check it.

`removeMany` is optional: implement it to delete a selection in one statement,
or leave it out and the engine issues one `remove` per id instead.

`reorder` is optional too: implement it to write a batch of manual-ordering
positions together (ideally in a transaction), or leave it out and the engine
issues one `update` per row.

`findByIds` is optional as well: implement it to fetch a page's relation labels in
one query (`WHERE id IN (…)`), or leave it out and the engine calls `findOne` for
each distinct id.

In `findMany`, prefer `q.order` (the full ordering, most significant first) over
`q.sort` (its first term, kept so older adapters still work).

## Theming

Styles ship precompiled. Import once and override the `--ac-*` custom properties;
every value has a baked-in fallback, so nothing is required:

```astro
import '@mattthehat/astro-cms/styles.css';
```

```css
:root {
  --ac-primary: #0f766e;
  --ac-primary-dark: #115e59;
  --ac-on-primary: #ffffff;
  --ac-surface: #ffffff;
  --ac-border: #e5e7eb;
  --ac-text: #111827;
  --ac-text-muted: #6b7280;
  --ac-success: #16a34a;
  --ac-warning: #d97706;
  --ac-error: #dc2626;
  --ac-radius: 4px;
  --ac-radius-lg: 8px;
}
```

The SCSS source is also exported (`@mattthehat/astro-cms/styles.scss`) if you prefer
to compile it yourself. Pair it with astro-forms' `--af-*` variables to theme the
forms to match.

## API

### `runCmsResource(config, ctx)`

Executes the current request for a resource. `ctx` is
`{ request, url, cookies, adapter, user?, scope?, storage?, messages? }`. Returns
`{ redirect: string }` (act on it with `Astro.redirect`), `{ response: Response }`
(return it as-is — CSV exports and drag reordering) or `{ state: CmsState }` (pass to
`<Cms />`).

### `<Cms config state url />`

Renders the screen for a `CmsState`: the list (toolbar, table, pagination), the
create/edit form, or the detail view — plus any queued flash messages. Renders bare
inside `div.ac-cms`; bring your own layout.

### `defineResource(config)`

Identity helper that preserves the field map's type so hook `data` and adapter rows
are inferred.

### Flash messages

`runCmsResource` queues flash messages on its redirects, takes them from the cookie
before the next page renders, and `<Cms />` shows them once. The helpers are exported (`setFlash(cookies, items)` / `takeFlash(cookies)`)
if your hooks or surrounding pages want to queue their own.

## License

MIT
