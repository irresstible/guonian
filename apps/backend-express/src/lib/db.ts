// 数据库层：node:sqlite（DatabaseSync）之上的 D1 兼容封装。
// 沿用原 Cloudflare D1 的调用习惯：prepare(...).bind(...).all/first/run、
// db.batch([...])，让路由层代码可以从 Workers 版近乎直译过来。
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export interface RunResult {
  meta: { changes: number; last_row_id?: number }
}

export class Stmt<T = Record<string, unknown>> {
  constructor(
    private readonly sqlite: DatabaseSync,
    private readonly sql: string,
    private readonly params: unknown[] = [],
  ) {}

  // 绑定参数后返回新语句，原语句不可变，与 D1 行为一致
  bind(...params: unknown[]): Stmt<T> {
    return new Stmt<T>(this.sqlite, this.sql, params)
  }

  async all<R = T>(): Promise<{ results: R[] }> {
    const stmt = this.sqlite.prepare(this.sql)
    const rows = stmt.all(...(this.params as never[])) as R[]
    return { results: rows }
  }

  async first<R = T>(): Promise<R | null> {
    const { results } = await this.all<R>()
    return results[0] ?? null
  }

  async run(): Promise<RunResult> {
    const stmt = this.sqlite.prepare(this.sql)
    const info = stmt.run(...(this.params as never[]))
    return { meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } }
  }
}

export class Db {
  constructor(public readonly sqlite: DatabaseSync) {}

  prepare<T = Record<string, unknown>>(sql: string): Stmt<T> {
    return new Stmt<T>(this.sqlite, sql)
  }

  // 事务内顺序执行一组语句；任何一条失败整体回滚，与 D1 batch 语义一致
  async batch(statements: Array<Stmt<never> | Stmt<unknown>>): Promise<RunResult[]> {
    const results: RunResult[] = []
    this.sqlite.exec('BEGIN IMMEDIATE')
    try {
      for (const stmt of statements) results.push(await stmt.run())
      this.sqlite.exec('COMMIT')
    } catch (error) {
      this.sqlite.exec('ROLLBACK')
      throw error
    }
    return results
  }
}

// 打开数据库并应用迁移。兼容两种来源：
// 1) 全新 SQLite 文件：按文件名顺序应用 migrations 目录全部 SQL；
// 2) 原 D1/Miniflare 导出的库（存在 d1_migrations 表）：已应用的迁移直接继承，避免重复执行。
export function openDatabase(dbPath: string, migrationsDir: string): Db {
  const sqlite = new DatabaseSync(dbPath)
  sqlite.exec('PRAGMA journal_mode = WAL')
  sqlite.exec('PRAGMA foreign_keys = ON')

  sqlite.exec(
    `CREATE TABLE IF NOT EXISTS backend_migrations (
       name TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL
     )`,
  )

  const applied = new Set(
    (sqlite.prepare('SELECT name FROM backend_migrations').all() as Array<{ name: string }>).map(
      (r) => r.name,
    ),
  )

  // 继承原 D1 的迁移记录（表存在且有名列时）
  if (!applied.size) {
    try {
      const legacy = sqlite
        .prepare('SELECT name FROM d1_migrations')
        .all() as Array<{ name: string }>
      for (const row of legacy) {
        const name = row.name.includes('/')
          ? (row.name.split('/').pop() as string)
          : row.name
        if (name.endsWith('.sql')) {
          applied.add(name)
          sqlite.prepare('INSERT OR IGNORE INTO backend_migrations (name, applied_at) VALUES (?, ?)').run(
            name,
            new Date().toISOString(),
          )
        }
      }
    } catch {
      // 没有 d1_migrations 表：全新库，忽略
    }
  }

  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()

  for (const file of files) {
    if (applied.has(file)) continue
    const sql = readFileSync(join(migrationsDir, file), 'utf8')
    sqlite.exec('BEGIN IMMEDIATE')
    try {
      sqlite.exec(sql)
      sqlite
        .prepare('INSERT INTO backend_migrations (name, applied_at) VALUES (?, ?)')
        .run(file, new Date().toISOString())
      sqlite.exec('COMMIT')
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw new Error(`迁移 ${file} 执行失败：${String(error)}`)
    }
  }

  return new Db(sqlite)
}
