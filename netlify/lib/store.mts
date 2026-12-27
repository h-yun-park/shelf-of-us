// Shared by the site's API and the reminder job.
import { getStore } from "@netlify/blobs"

// Nicknames live in the MEMBERS env var (comma separated), never in this public repo.
// The nickname is the whole login: it tells three friends apart, it is not a password.
export type Who = string // "s1" | "s2" | "s3", by position in MEMBERS
export const members = () => (Netlify.env.get("MEMBERS") ?? "").split(",").map((n, i) => ({ key: `s${i + 1}`, name: n.normalize("NFC").trim() })).filter((p) => p.name)
export const byName = (n: unknown) => members().find((p) => p.name === String(n ?? "").normalize("NFC").trim())
export type Book = { id: string; title: string; author: string; publisher: string; series?: string; yes24?: number; r?: number; t?: number; h?: number; color?: string; off?: boolean }
export type Comment = { id: string; by: Who; text: string; at: number }
export type Req = { id: string; book: string; owner: Who; by: Who; status: "pending" | "lent" | "declined"; at: number; since?: number; event?: string; back?: string }
export type Meet = { id: string; date: string; time?: string; title: string; by: Who; who: Who[]; auto?: boolean }

export class Fail extends Error { constructor(public status: number, message: string) { super(message) } }
const store = () => getStore({ name: "shelf-of-us", consistency: "strong" })
export const uid = () => crypto.randomUUID().slice(0, 12)
// Every document is saved as { v: data, ops: ids of the latest writes }.
type Doc<T> = { v: T; ops: string[] }
const unwrap = <T,>(raw: any, init: T): Doc<T> => (raw?.ops ? raw : { v: raw ?? structuredClone(init), ops: [] })
export async function read<T>(key: string, init: T): Promise<T> {
  return unwrap(await store().get(key, { type: "json" }), init).v
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
/**
 * Compare-and-swap, then look again. On the live store, conditional writes that land in the same
 * instant were seen to overwrite each other, so a write only counts once its id is still there.
 */
export async function mutate<T, R>(key: string, init: T, fn: (doc: T) => R): Promise<R> {
  for (let i = 0; i < 14; i++) {
    const cur = await store().getWithMetadata(key, { type: "json" })
    const doc = unwrap(cur?.data, init), op = uid()
    const out = fn(doc.v)
    doc.ops = [...doc.ops, op].slice(-60)
    const { modified } = await store().setJSON(key, doc, cur ? { onlyIfMatch: cur.etag! } : { onlyIfNew: true })
    if (modified) {
      await pause(150)
      if (unwrap(await store().get(key, { type: "json" }), init).ops.includes(op)) return out
    }
    await pause(40 + Math.random() * 100 * (i + 1))
  }
  throw new Fail(409, "동시에 저장하다 겹쳤어요. 한 번만 다시 눌러 주세요.")
}
export const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10) // Korea
