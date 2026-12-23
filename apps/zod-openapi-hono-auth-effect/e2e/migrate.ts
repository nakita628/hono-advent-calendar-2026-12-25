import { readdirSync, readFileSync } from 'node:fs'

type Database = { prepare: (sql: string) => { run: () => Promise<unknown> } }

/** Runs the SQL of migrations/ in order, so that the D1 of the E2E has the real schema. */
export async function migrate(db: Database) {
  const dir = new URL('../migrations/', import.meta.url)
  for (const name of readdirSync(dir).toSorted()) {
    const sql = readFileSync(new URL(`${name}/migration.sql`, dir), 'utf8')
    for (const statement of sql.split('--> statement-breakpoint')) {
      if (statement.trim()) {
        await db.prepare(statement).run()
      }
    }
  }
}
