import mongoose from 'mongoose'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Config } from './config.js'
import { type User, type Incident, summary, Problem } from './domain.js'
export interface Store {
  addUser(u: User): Promise<void>
  user(key: 'email' | 'id', v: string): Promise<User | null>
  grant(id: string): Promise<boolean>
  revokeSession(digest:string, expires:number): Promise<void>
  sessionRevoked(digest:string): Promise<boolean>
  add(i: Incident): Promise<void>
  get(id: string): Promise<Incident | null>
  save(i: Incident): Promise<void>
  list(owner: string): Promise<ReturnType<typeof summary>[]>
  interrupted(): Promise<Incident[]>
  close(): Promise<void>
}
const conflict = () => new Problem(409, 'The investigation changed. Refresh and try again.')
export async function openStore(c: Config, memory = false): Promise<Store> {
  if (c.STORE === 'mongo') {
    const db = await mongoose
      .createConnection(c.MONGODB_URI!, { serverSelectionTimeoutMS: 8000 })
      .asPromise()
    const users = db.model(
      'User',
      new mongoose.Schema(
        {
          id: { type: String, unique: true },
          email: { type: String, unique: true },
          hash: String,
          approver: Boolean,
        },
        { versionKey: false },
      ),
    )
    const schema = new mongoose.Schema(
      {
        id: { type: String, unique: true },
        owner: String,
        rev: Number,
        updated: String,
        phase: String,
        payload: mongoose.Schema.Types.Mixed,
      },
      { versionKey: false },
    )
    schema.index({ owner: 1, updated: -1 })
    const incidents = db.model('Incident', schema)
    const revoked = db.model('RevokedSession',new mongoose.Schema({
      _id:String, expires:{type:Date,expires:0},
    },{versionKey:false}))
    await Promise.all([users.init(), incidents.init(), revoked.init()])
    const doc = (i: Incident) => ({
      id: i.id,
      owner: i.owner,
      rev: i.rev,
      updated: i.updated,
      phase: i.phase,
      payload: i,
    })
    return {
      async addUser(u) {
        try {
          await users.create(u)
        } catch (e) {
          if ((e as { code?: number }).code === 11000)
            throw new Problem(409, 'This email is already registered.')
          throw e
        }
      },
      async user(key, v) {
        return (await users.findOne({ [key]: v }).lean()) as User | null
      },
      async grant(id) {
        return (await users.updateOne({ id }, { $set: { approver: true } })).matchedCount === 1
      },
      async revokeSession(digest, expires) {
        await revoked.updateOne({_id:digest},{$set:{expires:new Date(expires)}},{upsert:true})
      },
      async sessionRevoked(digest) {
        return Boolean(await revoked.exists({_id:digest}))
      },
      async add(i) {
        await incidents.create(doc(i))
      },
      async get(id) {
        return (await incidents.findOne({ id }).lean())?.payload ?? null
      },
      async save(i) {
        const next = { ...i, updated: new Date().toISOString(), rev: i.rev + 1 }
        if (!(await incidents.updateOne({ id: i.id, rev: i.rev }, { $set: doc(next) })).matchedCount)
          throw conflict()
        Object.assign(i, next)
      },
      async list(owner) {
        const rows = await incidents
          .find({ owner }, { 'payload.events': 0, 'payload.evidence': 0 })
          .sort({ updated: -1 })
          .limit(200)
          .lean()
        return rows.map((r) => summary(r.payload))
      },
      async interrupted() {
        return (
          await incidents
            .find({
              $or: [
                { phase: { $in: ['planning', 'investigating'] } },
                { 'payload.issue.state': 'sending' },
              ],
            })
            .lean()
        ).map((r) => r.payload)
      },
      async close() {
        await db.close()
      },
    }
  }
  if (!memory) mkdirSync('.local', { recursive: true })
  const db = new DatabaseSync(memory ? ':memory:' : '.local/deploydoctor.sqlite')
  db.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,hash TEXT,approver INTEGER); CREATE TABLE IF NOT EXISTS incidents(id TEXT PRIMARY KEY,owner TEXT,rev INTEGER,updated TEXT,payload TEXT); CREATE INDEX IF NOT EXISTS history ON incidents(owner,updated DESC)',
  )
  const unpack = (row: { payload: unknown }) => JSON.parse(String(row.payload)) as Incident
  db.exec('CREATE TABLE IF NOT EXISTS revoked_sessions(digest TEXT PRIMARY KEY,expires INTEGER NOT NULL)')
  return {
    async addUser(u) {
      try {
        db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(u.id, u.email, u.hash, Number(u.approver))
      } catch (e) {
        if (String(e).includes('UNIQUE constraint'))
          throw new Problem(409, 'This email is already registered.')
        throw e
      }
    },
    async user(key, v) {
      const row = db
        .prepare('SELECT * FROM users WHERE ' + (key === 'id' ? 'id' : 'email') + '=?')
        .get(v)
      return row
        ? {
            id: String(row.id),
            email: String(row.email),
            hash: String(row.hash),
            approver: !!row.approver,
          }
        : null
    },
    async grant(id) {
      return !!db.prepare('UPDATE users SET approver=1 WHERE id=?').run(id).changes
    },
    async revokeSession(digest, expires) {
      db.prepare('DELETE FROM revoked_sessions WHERE expires<=?').run(Date.now())
      db.prepare('INSERT OR IGNORE INTO revoked_sessions VALUES(?,?)').run(digest,expires)
    },
    async sessionRevoked(digest) {
      return Boolean(db.prepare('SELECT 1 FROM revoked_sessions WHERE digest=?').get(digest))
    },
    async add(i) {
      db.prepare('INSERT INTO incidents VALUES(?,?,?,?,?)').run(
        i.id,
        i.owner,
        i.rev,
        i.updated,
        JSON.stringify(i),
      )
    },
    async get(id) {
      const row = db.prepare('SELECT payload FROM incidents WHERE id=?').get(id)
      return row ? unpack({ payload: row.payload }) : null
    },
    async save(i) {
      const next = { ...i, updated: new Date().toISOString(), rev: i.rev + 1 }
      if (
        !db
          .prepare('UPDATE incidents SET rev=?,updated=?,payload=? WHERE id=? AND rev=?')
          .run(next.rev, next.updated, JSON.stringify(next), i.id, i.rev).changes
      )
        throw conflict()
      Object.assign(i, next)
    },
    async list(owner) {
      return db
        .prepare('SELECT payload FROM incidents WHERE owner=? ORDER BY updated DESC LIMIT 200')
        .all(owner)
        .map((r) => summary(unpack({ payload: r.payload })))
    },
    async interrupted() {
      return db
        .prepare(
          "SELECT payload FROM incidents WHERE json_extract(payload,'$.phase') IN ('planning','investigating') OR json_extract(payload,'$.issue.state')='sending'",
        )
        .all()
        .map((r) => unpack({ payload: r.payload }))
    },
    async close() {
      db.close()
    },
  }
}
