import type { MySQLORM } from 'atlas-mysql'
import type { CmsAdapter, CmsFieldMap, CmsRow, ListQuery, MappedError } from '../types'

type DbValue = string | number | boolean | null
type DbError = { code?: string; message?: string }

// atlas-mysql selects via an alias→column fields map; the CMS always selects
// columns under their own name
const fieldsFor = (columns: string[]): Record<string, string> =>
  Object.fromEntries(columns.map((c) => [c, c]))

const asDbRow = (data: CmsRow): Record<string, DbValue> => data as Record<string, DbValue>

/** MySQL identifier quoting, so a column named `order` or the like is safe */
const escapeIdent = (name: string): string => `\`${name.replace(/`/g, '``')}\``

/**
 * Escapes a user's search term for use inside a LIKE pattern. Without this a
 * `%` or `_` in what they typed would act as a wildcard, and a trailing `\`
 * would escape our own delimiter. `\` is the default LIKE escape character.
 */
const escapeLike = (term: string): string => term.replace(/[\\%_]/g, (ch) => `\\${ch}`)

/**
 * Translates the engine's search + filter state into atlas WHERE clauses and
 * bound values. Everything is built as raw, fully-parameterised clauses in a
 * known order, so the values array lines up with the `?` placeholders exactly.
 * Column names come from trusted resource config, but are still quoted so a
 * reserved word or an odd column name can't break the SQL.
 */
export const buildListWhere = (q: ListQuery): { where: string[]; values: DbValue[] } => {
  const where: string[] = []
  const values: DbValue[] = []

  if (q.search) {
    where.push(`(${q.search.columns.map((c) => `${escapeIdent(c)} LIKE ?`).join(' OR ')})`)
    for (const _ of q.search.columns) values.push(`%${escapeLike(q.search.term)}%`)
  }

  for (const f of q.filters) {
    const col = escapeIdent(f.column)
    if (f.type === 'dateRange') {
      if (f.from) {
        where.push(`${col} >= ?`)
        values.push(`${f.from} 00:00:00`)
      }
      if (f.to) {
        where.push(`${col} <= ?`)
        values.push(`${f.to} 23:59:59`)
      }
    } else if (f.type === 'present') {
      where.push(`${col} IS NOT NULL`)
    } else if (f.type === 'bool') {
      where.push(`${col} = ?`)
      values.push(1)
    } else if (f.type === 'select') {
      where.push(`${col} = ?`)
      values.push(f.value)
    } else if (f.type === 'nonempty') {
      // "unset" covers both NULL and empty string; "set" is a real value
      if (f.state === 'set') {
        where.push(`(${col} IS NOT NULL AND ${col} <> ?)`)
        values.push('')
      } else {
        where.push(`(${col} IS NULL OR ${col} = ?)`)
        values.push('')
      }
    }
  }

  return { where, values }
}

/**
 * The ORDER BY terms for a list query. Prefers the full `order`, falling back
 * to the single `sort` and finally to the id column so paging stays stable.
 */
const orderFor = (q: ListQuery): { column: string; direction: 'ASC' | 'DESC' }[] => {
  const terms = q.order?.length ? q.order : q.sort ? [q.sort] : [{ column: q.idColumn, dir: 'asc' as const }]
  return terms.map((t) => ({ column: t.column, direction: t.dir === 'desc' ? 'DESC' : 'ASC' }))
}

/**
 * Turns MySQL constraint errors into friendly messages. Duplicate-key errors
 * are matched against fields with `rules.unique` so the message lands on the
 * right input instead of a generic banner.
 */
export const mapMysqlError = (err: unknown, fields: CmsFieldMap): MappedError => {
  const e = err as DbError

  if (e?.code === 'ER_DUP_ENTRY') {
    // Message looks like: Duplicate entry 'x' for key 'users.email' (or 'email')
    const key = /for key '([^']+)'/.exec(e.message ?? '')?.[1]?.split('.').pop() ?? ''
    for (const [name, field] of Object.entries(fields)) {
      if (field.rules?.unique && key.includes(name)) {
        return { errors: { [name]: [`${field.label ?? name} is already in use`] } }
      }
    }
    return { message: 'One of these values is already in use.' }
  }

  if (e?.code === 'ER_DATA_TOO_LONG') {
    const column = /for column '([^']+)'/.exec(e.message ?? '')?.[1] ?? ''
    const field = fields[column]
    if (field) return { errors: { [column]: [`${field.label ?? column} is too long`] } }
    return { message: 'One of these values is too long.' }
  }

  console.error('Unhandled database error:', err)
  return { message: 'Something went wrong saving your changes. Please try again.' }
}

/** CmsAdapter backed by an atlas-mysql MySQLORM instance */
export const atlasAdapter = (orm: MySQLORM): CmsAdapter => ({
  async findMany(q: ListQuery) {
    const { where, values } = buildListWhere(q)
    const { rows, count } = await orm.getData<CmsRow>(
      {
        table: q.table,
        idField: q.idColumn,
        fields: fieldsFor(q.columns),
        where,
        // atlas escapes these identifiers and applies each direction in turn
        orderBy: orderFor(q),
        limit: q.limit,
        offset: q.offset,
      },
      values
    )
    return { rows, total: count }
  },

  async findOne(table, idColumn, id, columns) {
    return orm.getFirst<CmsRow>({
      table,
      idField: idColumn,
      fields: fieldsFor(columns),
      where: [{ column: idColumn, op: '=', value: id }],
    })
  },

  async findByIds(table, idColumn, ids, columns) {
    if (ids.length === 0) return []
    const { rows } = await orm.getData<CmsRow>({
      table,
      idField: idColumn,
      fields: fieldsFor(columns),
      whereIn: { [idColumn]: ids as DbValue[] },
    })
    return rows
  },

  async create(table, data) {
    return orm.insertData(table, asDbRow(data))
  },

  async update(table, idColumn, id, data) {
    await orm.updateData({ table, data: asDbRow(data), where: [`${idColumn} = ?`], values: [id] })
  },

  async remove(table, idColumn, id) {
    await orm.deleteData(table, { [idColumn]: id })
  },

  async removeMany(table, idColumn, ids) {
    if (ids.length === 0) return
    // deleteData only takes equality pairs, so this one statement is built here.
    // Identifiers come from resource config and are quoted; ids are bound.
    const placeholders = ids.map(() => '?').join(', ')
    await orm.rawQuery(
      `DELETE FROM ${escapeIdent(table)} WHERE ${escapeIdent(idColumn)} IN (${placeholders})`,
      ids as DbValue[]
    )
  },

  async reorder(table, idColumn, column, updates) {
    if (updates.length === 0) return
    // One transaction, so a failure part-way can't leave two rows sharing a position
    await orm.withTransaction(async (tx) => {
      for (const { id, value } of updates) {
        await orm.updateData({ table, data: { [column]: value }, where: [`${escapeIdent(idColumn)} = ?`], values: [id] }, tx)
      }
    })
  },

  mapError: mapMysqlError,
})
