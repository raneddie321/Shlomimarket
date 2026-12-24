import { PGlite } from '@electric-sql/pglite'
const db = new PGlite()
export const neon = () => ({
  query: (text, params) => ({
    text,
    params,
    then: (ok, fail) =>
      db
        .query(text, params)
        .then((r) => r.rows)
        .then(ok, fail),
  }),
  transaction: (list) =>
    db.transaction(async (tx) => {
      const out = []
      for (const q of list) out.push((await tx.query(q.text, q.params)).rows)
      return out
    }),
})
