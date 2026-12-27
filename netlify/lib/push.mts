import webpush from "web-push"
import { type Who, Fail, members, mutate, read } from "./store.mts"

type Sub = { who: Who; endpoint: string; keys: { p256dh: string; auth: string }; at: number }
type Note = { title: string; body: string; open?: "loans" | "calendar"; tag?: string }

// The signing keys are made by the server on first use and live only in its private store.
type Keys = { publicKey?: string; privateKey?: string }
let keys: Required<Keys> | undefined
async function vapid() {
  if (keys) return keys
  let k = await read<Keys>("vapid", {})
  if (!k.privateKey) { await mutate<Keys, void>("vapid", {}, (d) => { if (!d.privateKey) Object.assign(d, webpush.generateVAPIDKeys()) }); k = await read<Keys>("vapid", {}) }
  return (keys = k as Required<Keys>)
}
export const publicKey = async () => (await vapid()).publicKey

/** Only real browser push services: the server must not be made to call any other address. */
const SERVICES = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/
/** Remember a device. True when it is new for this person. */
export async function subscribe(who: Who, sub: any) {
  let host = ""; try { const u = new URL(sub?.endpoint); if (u.protocol === "https:" && !u.port) host = u.hostname } catch {}
  const p256dh = String(sub?.keys?.p256dh ?? ""), auth = String(sub?.keys?.auth ?? ""), endpoint = String(sub?.endpoint ?? "")
  if (!SERVICES.test(host) || endpoint.length > 1000 || !/^[\w-]{80,100}=*$/.test(p256dh) || !/^[\w-]{20,30}=*$/.test(auth)) throw new Fail(400, "이 기기에서는 알림을 켤 수 없어요.")
  return mutate<Sub[], boolean>("push", [], (all) => {
    const i = all.findIndex((s) => s.endpoint === endpoint), fresh = i < 0 || all[i].who !== who
    if (i >= 0) all.splice(i, 1)
    all.push({ who, endpoint, keys: { p256dh, auth }, at: Date.now() })
    const own = all.filter((s) => s.who === who); if (own.length > 8) all.splice(all.indexOf(own[0]), 1)
    return fresh
  })
}
export const unsubscribe = (...gone: string[]) => mutate<Sub[], void>("push", [], (all) => { for (let i = all.length; i--;) if (gone.includes(all[i].endpoint)) all.splice(i, 1) })

/** Notify every device of a person. Never throws: a failed notification must not undo what was just saved. */
export async function send(who: Who, note: Note): Promise<boolean> {
  try {
    const subs = (await read<Sub[]>("push", [])).filter((s) => s.who === who)
    if (!subs.length) return false
    const k = await vapid(), gone: string[] = []
    const ok = await Promise.all(subs.map(async (s) => {
      try {
        const d = webpush.generateRequestDetails(s, JSON.stringify(note), { vapidDetails: { subject: "https://h-yun-park.github.io/shelf-of-us/", ...k }, TTL: 86400, urgency: "high" })
        const res = await fetch(d.endpoint, { method: "POST", headers: d.headers as Record<string, string>, body: d.body as unknown as BodyInit, signal: AbortSignal.timeout(5000) })
        if (res.status === 404 || res.status === 410) gone.push(s.endpoint)
        else if (!res.ok) console.error("push", new URL(s.endpoint).hostname, res.status, (await res.text()).slice(0, 200))
        return res.ok
      } catch (e) { console.error("push", e); return false }
    }))
    if (gone.length) await unsubscribe(...gone)
    return ok.some(Boolean)
  } catch (e) { console.error("push", e); return false }
}

const nameOf = (k: Who) => members().find((p) => p.key === k)?.name ?? "?"
const batchim = (w: string) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 > 0 }
/** Name with its subject particle. */
export const called = (k: Who) => nameOf(k) + (batchim(nameOf(k)) ? "이" : "가")
export const dated = (d: string) => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`
export { nameOf }
