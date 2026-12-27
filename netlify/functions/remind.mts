import type { Config } from "@netlify/functions"
import { type Book, type Meet, type Req, type Who, members, mutate, read, today } from "../lib/store.mts"
import { nameOf, send } from "../lib/push.mts"

/** The evening before a meet-up, remind both sides of every book that changes hands there. */
export default async () => {
  const day = new Date(Date.parse(today() + "T00:00Z") + 86400e3).toISOString().slice(0, 10)
  const meets = (await read<Meet[]>("events", [])).filter((m) => m.date === day)
  if (!meets.length) return
  const [reqs, shelves] = await Promise.all([read<Req[]>("requests", []), Promise.all(members().map((p) => read<Book[]>(`books/${p.key}`, [])))])
  const title = (id: string) => shelves.flat().find((b) => b.id === id)?.title
  for (const m of meets) {
    const lines = new Map<Who, string[]>(), add = (who: Who, line: string) => lines.set(who, [...(lines.get(who) ?? []), line])
    for (const r of reqs) {
      const t = title(r.book); if (!t || r.status !== "lent") continue
      if (r.event === m.id) { add(r.owner, `${nameOf(r.by)}에게 《${t}》 빌려주기`); add(r.by, `${nameOf(r.owner)}에게 《${t}》 빌리기`) }
      if (r.back === m.id) { add(r.by, `${nameOf(r.owner)}에게 《${t}》 돌려주기`); add(r.owner, `${nameOf(r.by)}에게 《${t}》 돌려받기`) }
    }
    for (const [who, list] of lines) {
      const mark = `${day}/${m.id}/${who}`
      const first = await mutate<string[], boolean>("reminded", [], (all) => { if (all.includes(mark)) return false; all.push(mark); all.splice(0, all.length - 300); return true })
      if (first) await send(who, { title: `내일 ${m.time ? m.time + " " : ""}${m.title}`, body: list.join("\n"), open: "calendar", tag: `meet-${m.id}` })
    }
  }
}
export const config: Config = { schedule: "0 11 * * *" } // 20:00 in Korea
