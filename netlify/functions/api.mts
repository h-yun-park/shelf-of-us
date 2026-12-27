import type { Config, Context } from "@netlify/functions"

import { type Book, type Comment, type Meet, type Req, type Who, Fail, byName, members, mutate, read, today, uid } from "../lib/store.mts"
import { called, dated, publicKey, send, subscribe, unsubscribe } from "../lib/push.mts"

// Pages that may call this server from another address (GitHub Pages).
const ORIGINS = ["https://h-yun-park.github.io"]
/** Thickness and colour of a drawn spine, for books that have no spine picture. */
const look = (x: any) => ({ t: num(x.t, 0.01, 0.6), color: /^#[0-9a-f]{6}$/.test(x.color) ? x.color as string : undefined })
const shelf = (w: Who) => read<Book[]>(`books/${w}`, [])
const editShelf = <R,>(w: Who, fn: (b: Book[]) => R) => mutate<Book[], R>(`books/${w}`, [], fn)
const editReqs = <R,>(fn: (r: Req[]) => R) => mutate<Req[], R>("requests", [], fn)
const editComments = <R,>(fn: (c: Record<string, Comment[]>) => R) => mutate<Record<string, Comment[]>, R>("comments", {}, fn)

const editMeets = <R,>(fn: (m: Meet[]) => R) => mutate<Meet[], R>("events", [], fn)
function meetFields(body: any) {
  const title = text(body.title, 40), date = String(body.date ?? ""), time = String(body.time ?? "")
  if (!title) throw new Fail(400, "약속 이름을 적어 주세요.")
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || new Date(date + "T00:00Z").toJSON()?.slice(0, 10) !== date) throw new Fail(400, "날짜를 골라 주세요.")
  const who = members().map((p) => p.key).filter((k) => Array.isArray(body.who) && body.who.includes(k))
  if (who.length < 2) throw new Fail(400, "만나는 사람을 둘 이상 골라 주세요.")
  return { title, date, who, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : undefined }
}
/** The id of a coming meet-up both people go to, or undefined when none was given. */
async function meetId(v: unknown, ...pair: Who[]) {
  if (v == null || v === "") return undefined
  const m = (await read<Meet[]>("events", [])).find((m) => m.id === v)
  if (!m) throw new Fail(404, "그 약속은 달력에서 지워졌어요.")
  if (m.date < today()) throw new Fail(400, "이미 지난 약속이에요.")
  if (!pair.every((k) => m.who.includes(k))) throw new Fail(400, "둘이 같이 만나는 약속이 아니에요.")
  return m.id
}

/** A book tied to a meet-up that is gone, or that one of the two no longer goes to, becomes an open request again. */
const release = (m: Meet, who: Who[]) => editReqs((rs) => { for (const r of rs) {
  if (who.includes(r.owner) && who.includes(r.by)) continue
  if (r.event === m.id) { delete r.event; if (r.status === "lent" && m.date > today()) { r.status = "pending"; delete r.since; delete r.back } }
  if (r.back === m.id) delete r.back
} })

/** Whether this person may set the day a book is handed over: the asker while waiting, either side once agreed. */
const canPlan = (r: Req, me: Who) => (r.status === "pending" ? r.by === me : r.status === "lent" && (r.by === me || r.owner === me))
/** The meet-up for handing over a book: one from the calendar, or a date, which adds a meet-up unless the two already meet that day. */
async function handover(id: string, me: Who, body: any) {
  const [reqs, meets] = await Promise.all([read<Req[]>("requests", []), read<Meet[]>("events", [])])
  const r = reqs.find((r) => r.id === id), old = meets.find((m) => m.id === r?.event)
  if (!r) throw new Fail(404, "이미 정리된 요청이에요.")
  if (!canPlan(r, me) || (r.status === "lent" && old && old.date < today())) throw new Fail(409, "이미 주고받은 책이에요.")
  let m: Meet | undefined
  if (body.event) { const e = await meetId(body.event, r.owner, r.by); m = meets.find((x) => x.id === e) }
  else {
    const next = meetFields({ title: "책 주고받기", date: body.date, who: [r.owner, r.by] })
    if (next.date < today()) throw new Fail(400, "이미 지난 날짜예요.")
    m = meets.find((x) => x.date === next.date && x.who.includes(r.owner) && x.who.includes(r.by))
    if (!m) { const made: Meet = { id: uid(), ...next, by: me, auto: true }; await editMeets((all) => { if (all.length >= 1000) throw new Fail(400, "약속이 너무 많아요."); if (!all.some((x) => x.id === made.id)) all.push(made) }); m = made }
  }
  if (!m) throw new Fail(404, "그 약속은 달력에서 지워졌어요.")
  const back = meets.find((x) => x.id === r.back)
  return { id: m.id, date: m.date, was: old, drop: back && back.date <= m.date ? back.id : undefined } // a return day before the hand-over makes no sense
}

/** A meet-up that was only made for a hand-over leaves the calendar once no book is tied to it. */
async function tidy(m: Meet | undefined) {
  if (!m?.auto || (await read<Req[]>("requests", [])).some((r) => r.event === m.id || r.back === m.id)) return
  await editMeets((all) => { const i = all.findIndex((x) => x.id === m.id && x.auto); if (i >= 0) all.splice(i, 1) })
}

async function find(id: string) {
  for (const p of members()) {
    const book = (await shelf(p.key)).find((b) => b.id === id)
    if (book) return { owner: p.key as Who, book }
  }
  throw new Fail(404, "책을 찾을 수 없어요. 책장에서 빠졌을 수 있어요.")
}
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max)
const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && v >= lo && v <= hi ? v : undefined)

function fields(body: any) {
  const title = text(body.title, 120)
  if (!title) throw new Fail(400, "제목을 적어 주세요.")
  return { title, author: text(body.author, 80), publisher: text(body.publisher, 60), ...("series" in body && { series: text(body.series, 60) || undefined }) }
}

const PRINTED = ["도서", "외서", "외국도서", "직수입양서", "직수입일서"] // how YES24 labels paper books
function writer(v: unknown) {
  const a = String(v ?? "").split("/")[0].replace(/\s*\(.*?\)/g, "").replace(/\s*(공저|원저|저|글|지음|편|편저)$/, "").trim()
  const flip = a.match(/^([^,가-힣]+), ([^,가-힣]+)$/) // "Miller, Arthur"
  return flip ? `${flip[2]} ${flip[1]}` : a
}
type Category = "ALL" | "BOOK" | "FOREIGN"
async function goods(query: string, category: Category): Promise<any[]> {
  const key = Netlify.env.get("YES24_API_KEY")
  if (!key) throw new Fail(503, "예스24 검색 키가 아직 없어요. 직접 입력으로 추가할 수 있어요.")
  const u = new URL("https://apis.yes24.com/v1/goods/itemList")
  u.search = new URLSearchParams({ query, category, sort: "RELATION", pageSize: "30" }).toString()
  const res = await fetch(u, { headers: { "X-Api-Key": key } })
  if (res.status === 404) return []
  if (!res.ok) throw new Fail(502, "예스24가 응답하지 않아요. 잠시 후 다시 검색해 주세요.")
  return (await res.json()).data?.items ?? []
}
async function yes24(query: string, category: Category) {
  return (await goods(query, category)).filter((i) => PRINTED.includes(i.goodsType)).map((i) => ({
    yes24: i.itemId, title: i.title, publisher: i.publisher, year: String(i.publishDate ?? "").slice(0, 4), author: writer(i.author) }))
}
async function search(q: string) {
  const isbn = q.replace(/[\s-]/g, "")
  if (/^(\d{13}|\d{9}[\dXx])$/.test(isbn)) return yes24(isbn, "ALL")
  if (/[가-힣]/.test(q)) {
    const books = await yes24(q, "BOOK")
    return (books.length ? books : await yes24(q, "FOREIGN")).slice(0, 18)
  }
  const [foreign, korean] = await Promise.all([yes24(q, "FOREIGN"), yes24(q, "BOOK")]) // an English title may be a translation too
  return [...foreign.slice(0, 18), ...korean.slice(0, 6)]
}

const plain = (t: string) => t.replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase()
/** Series written on the book's YES24 page, such as "민음사 세계문학전집-497". The API has no field for it. */
async function onPage(id: number): Promise<string[]> {
  const res = await fetch(`https://www.yes24.com/product/goods/${id}`, { signal: AbortSignal.timeout(9000) })
  if (!res.ok || !res.body) return []
  let html = ""
  const text = new TextDecoder()
  for await (const part of res.body as any) { html += text.decode(part, { stream: true }); if (html.includes("infoset_specific")) break } // the series stands above this; the rest is long and slow
  return [...html.matchAll(/\/product\/category\/series\/\d+\?SeriesNumber=\d+["'][^>]*>\s*([^<\s][^<]{1,60}?)\s*</g)].map((m) => m[1])
}
/** Name and number of a series, under the name that the shelves already use for it. */
function named(raw: string, title: string, known: string[]) {
  const m = raw.replace(/-?시즌\s*\d+$/, "").match(/^(.*?)(?:\s*-\s*(\d{1,4}))?$/)!, key = plain(m[1])
  if (!key || key === plain(title)) return
  const same = known.filter((k) => key.endsWith(plain(k))).sort((a, b) => plain(b).length - plain(a).length)[0]
  return `${same ?? m[1].trim()}${m[2] ? ` ${+m[2]}` : ""}`
}
/** The series a book belongs to, such as "세계문학전집 174": from its page, else from e-book titles that end with it ("분노의 포도 1 - 세계문학전집 174"). */
async function seriesOf(title: string, publisher: string, id?: number) {
  if (!title || !publisher) return
  const house = plain(publisher), all = (await Promise.all(members().map((p) => shelf(p.key)))).flat()
  const twin = all.find((b) => id && b.yes24 === id && b.series)
  if (twin) return twin.series
  const known = [...new Set(all.filter((b) => b.series && plain(b.publisher) === house).map((b) => b.series!.replace(/\s*\d+$/, "")).filter(plain))]
  const found = id ? (await onPage(id).catch(() => [])).map((x) => named(x, title, known)).filter((x) => x !== undefined) : []
  if (found.length) return found.find((x) => /\d$/.test(x)) ?? found[0]
  const items = (await Promise.all([goods(`${title} ${publisher}`, "ALL"), goods(title, "ALL")])).flat()
  for (const i of items) {
    if (plain(i.publisher ?? "") !== house) continue
    const m = String(i.title).match(/^(.*?)\s*[-–|:(]\s*([^-–|()]*?[^\s\d\-–|()])[\s.\-]*(\d{1,3})\s*권?\)?$/)
    if (m && plain(m[1]) === plain(title)) return named(`${m[2]}-${+m[3]}`, title, known)
  }
}

async function route(req: Request): Promise<unknown> {
  const parts = new URL(req.url).pathname.replace(/^\/api\//, "").split("/").map(decodeURIComponent)
  const [a, b, c] = parts
  const at = `${req.method} ${a}`
  const body: any = req.method === "POST" || req.method === "PATCH" ? await req.json().catch(() => ({})) : {}

  if (at === "POST login") {
    const p = byName(body.name)
    if (!p) throw new Fail(401, "없는 닉네임이에요.")
    return { name: p.name }
  }

  const me = byName(decodeURIComponent(req.headers.get("x-who") ?? ""))?.key
  if (!me) throw new Fail(401, "닉네임을 먼저 알려 주세요.")

  if (at === "GET state") {
    const people = members()
    const [shelves, comments, requests, events, push] = await Promise.all([
      Promise.all(people.map((p) => shelf(p.key))), read<Record<string, Comment[]>>("comments", {}), read<Req[]>("requests", []), read<Meet[]>("events", []), publicKey().catch(() => undefined),
    ])
    return { me, people: people.map((p, i) => ({ ...p, books: shelves[i] })), comments, requests, events, today: today(), push }
  }
  if (at === "POST push") {
    if (b === "off") { await unsubscribe(String(body.endpoint)); return { ok: true } }
    const fresh = await subscribe(me, body.sub)
    return { sent: fresh ? await send(me, { title: "알림을 켰어요", body: "대여 요청이 오거나 책 주고받는 날이 다가오면 여기로 알려줄게요.", tag: "hello" }) : undefined }
  }
  if (at === "GET search") {
    const q = text(new URL(req.url).searchParams.get("q"), 80)
    return q ? await search(q) : []
  }
  if (at === "POST books" && !b) {
    const book: Book = { id: uid(), ...fields(body), yes24: num(body.yes24, 1, 1e12), r: num(body.r, 0.01, 0.6), ...look(body), h: num(body.h, 100, 320) ?? 200 + Math.floor(Math.random() * 28) }
    if (!book.series) book.series = await seriesOf(book.title, book.publisher, book.yes24).catch(() => undefined)
    await editShelf(me, (s) => { if (s.length >= 2000) throw new Fail(400, "책장이 꽉 찼어요."); s.push(book) })
    return book
  }
  // One-time import of a photographed shelf; refuses once the shelf has anything on it.
  if (at === "POST import") {
    const list = (Array.isArray(body.books) ? body.books : []).slice(0, 500).map((x: any): Book => ({
      id: uid(), ...fields(x), yes24: num(x.yes24, 1, 1e12), r: num(x.r, 0.01, 0.6), ...look(x), h: num(x.h, 100, 320) }))
    await editShelf(me, (s) => { if (s.length) throw new Fail(409, "이미 책이 있는 책장이에요."); s.push(...list) })
    return { added: list.length }
  }
  if (a === "events") {
    if (req.method === "POST" && !b) {
      const m: Meet = { id: uid(), ...meetFields(body), by: me }
      await editMeets((all) => { if (all.length >= 1000) throw new Fail(400, "약속이 너무 많아요."); all.push(m) })
      return m
    }
    if (req.method === "PATCH" && b) {
      const next = meetFields(body), old = (await read<Meet[]>("events", [])).find((m) => m.id === b)
      await editMeets((all) => { const m = all.find((m) => m.id === b); if (!m) throw new Fail(404, "이미 지워진 약속이에요."); Object.assign(m, next); delete m.auto })
      if (old?.who.some((k) => !next.who.includes(k))) await release(old, next.who)
      return { ok: true }
    }
    if (req.method === "DELETE" && b) {
      const gone = (await read<Meet[]>("events", [])).find((m) => m.id === b)
      await editMeets((all) => { const i = all.findIndex((m) => m.id === b); if (i >= 0) all.splice(i, 1) })
      if (gone) await release(gone, [])
      return { ok: true }
    }
  }
  if (a === "books" && b) {
    const { owner, book } = await find(b)
    if (req.method === "POST" && c === "comments") {
      const t = text(body.text, 300)
      if (!t) throw new Fail(400, "감상평을 적어 주세요.")
      await editComments((all) => { (all[b] ??= []).push({ id: uid(), by: me, text: t, at: Date.now() }) })
      return { ok: true }
    }
    if (req.method === "DELETE" && c === "comments") {
      await editComments((all) => { all[b] = (all[b] ?? []).filter((x) => !(x.id === parts[3] && x.by === me)) })
      return { ok: true }
    }
    if (req.method === "POST" && c === "request") {
      if (owner === me) throw new Fail(400, "내 책이에요.")
      if (book.off) throw new Fail(409, "대여 불가로 바뀐 책이에요.")
      const event = await meetId(body.event, owner, me)
      await editReqs((rs) => {
        if (rs.some((r) => r.book === b && r.status === "lent")) throw new Fail(409, "방금 다른 친구가 빌리기로 했어요.")
        const old = rs.findIndex((r) => r.book === b && r.by === me); if (old >= 0) rs.splice(old, 1)
        rs.push({ id: uid(), book: b, owner, by: me, status: "pending", at: Date.now(), event })
      })
      const when = event && (await read<Meet[]>("events", [])).find((m) => m.id === event)
      await send(owner, { title: "대여 요청이 왔어요", body: `${called(me)} 《${book.title}》 책을 빌리고 싶대요.${when ? ` ${dated(when.date)}, ${when.title} 때요.` : ""}`, open: "loans", tag: `req-${b}-${me}` })
      return { ok: true }
    }
    if (owner !== me) throw new Fail(403, "책 주인만 바꿀 수 있어요.")
    if (req.method === "PATCH") {
      const next = "title" in body ? fields(body) : {}
      await editShelf(me, (s) => {
        const x = s.find((x) => x.id === b); if (!x) return
        Object.assign(x, next); if (typeof body.off === "boolean") x.off = body.off || undefined
        if (num(body.yes24, 1, 1e12)) { x.yes24 = body.yes24; x.r = num(body.r, 0.01, 0.6) }
        if (typeof body.series === "string") x.series = text(body.series, 60) || undefined
        if (look(body).color) x.color = body.color
        x.h = num(body.h, 100, 320) ?? x.h
        x.t = look(body).t ?? x.t
      })
      if (body.off === true) await editReqs((rs) => { for (const r of rs) if (r.book === b && r.status === "pending") r.status = "declined" })
      return { ok: true }
    }
    if (req.method === "DELETE") {
      await editReqs((rs) => {
        if (rs.some((r) => r.book === b && r.status === "lent")) throw new Fail(409, "빌려준 책이에요. 돌려받은 다음에 뺄 수 있어요.")
        for (let i = rs.length; i--;) if (rs[i].book === b) rs.splice(i, 1)
      })
      await editShelf(me, (s) => { const i = s.findIndex((x) => x.id === b); if (i >= 0) s.splice(i, 1) })
      await editComments((all) => { delete all[b] })
      return { ok: true }
    }
  }
  if (req.method === "POST" && a === "requests" && b) {
    const loan = c === "back" ? (await read<Req[]>("requests", [])).find((r) => r.id === b) : undefined
    const back = loan ? await meetId(body.event, loan.owner, loan.by) : undefined
    const day = c === "when" ? await handover(b, me, body) : undefined
    const answered = await editReqs((rs) => {
      const i = rs.findIndex((r) => r.id === b), r = rs[i]
      if (!r) throw new Fail(404, "이미 정리된 요청이에요.")
      const mine = r.by === me, own = r.owner === me
      if (c === "accept" && own && r.status === "pending") {
        if (rs.some((x) => x.book === r.book && x.status === "lent")) throw new Fail(409, "이미 다른 친구에게 빌려준 책이에요.")
        r.status = "lent"; r.since = Date.now()
      } else if (c === "decline" && own && r.status === "pending") r.status = "declined"
      else if (c === "cancel" && mine && r.status !== "lent") rs.splice(i, 1)
      else if (c === "back" && (mine || own) && r.status === "lent") r.back = back
      else if (day && canPlan(r, me)) { r.event = day.id; if (day.drop && r.back === day.drop) delete r.back }
      else if (c === "return" && (mine || own) && r.status === "lent") rs.splice(i, 1)
      else throw new Fail(409, "그 사이 상태가 바뀌었어요.")
      return { ...r }
    })
    if (day && day.was?.id !== day.id) await tidy(day.was)
    if ((c === "cancel" || c === "return") && answered.event) await tidy((await read<Meet[]>("events", [])).find((m) => m.id === answered.event && m.date > today()))
    if (day) {
      const other = answered.by === me ? answered.owner : answered.by, book = (await shelf(answered.owner)).find((x) => x.id === answered.book)
      if (book) await send(other, { title: "책 주고받는 날이 정해졌어요", body: `${called(me)} 《${book.title}》 책 주고받는 날을 ${dated(day.date)}로 정했어요.`, open: "loans", tag: `when-${book.id}` })
    }
    if (c === "accept" || c === "decline") {
      const book = (await shelf(me)).find((x) => x.id === answered.book), when = answered.event && (await read<Meet[]>("events", [])).find((m) => m.id === answered.event)
      if (book) await send(answered.by, c === "accept"
        ? { title: "책을 빌려준대요", body: `${called(me)} 《${book.title}》 책을 빌려주기로 했어요.${when ? ` ${dated(when.date)}, ${when.title} 때 받아요.` : ""}`, open: "loans", tag: `req-${book.id}` }
        : { title: "이번에는 어렵대요", body: `${called(me)} 《${book.title}》 책은 지금 빌려주기 어렵대요.`, open: "loans", tag: `req-${book.id}` })
    }
    return { ok: true }
  }
  throw new Fail(404, "없는 주소예요.")
}

export default async (req: Request, _ctx: Context) => {
  const origin = req.headers.get("origin") ?? ""
  const headers: Record<string, string> = { "cache-control": "private, no-store", vary: "Origin" }
  if (ORIGINS.includes(origin)) Object.assign(headers, {
    "access-control-allow-origin": origin, "access-control-allow-headers": "content-type, x-who",
    "access-control-allow-methods": "GET, POST, PATCH, DELETE", "access-control-max-age": "86400" })
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers })
  try { return Response.json(await route(req), { headers }) }
  catch (e) {
    if (e instanceof Fail) return Response.json({ error: e.message }, { status: e.status, headers })
    console.error(e)
    return Response.json({ error: "서버에서 문제가 생겼어요. 잠시 후 다시 해 주세요." }, { status: 500, headers })
  }
}
export const config: Config = { path: "/api/*" }
