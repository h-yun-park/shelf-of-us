"use strict"
// The page can live on GitHub Pages; data always lives on the Netlify server.
const API = location.hostname.endsWith("github.io") ? "https://shelf-of-us.netlify.app" : ""
const COLORS = { s1: "#ffd43b", s2: "#9be564", s3: "#ff9eb5" }
const PAPER = ["#c9553d", "#2f6f73", "#e2b13c", "#3d4f8f", "#7a9a57", "#d98ba0", "#54606b", "#8a5a83"]
const $ = (s) => document.querySelector(s)
const app = $("#app"), peek = $("#peek"), dlg = $("#dialog"), toastEl = $("#toast")
const page = () => (location.hash === "#calendar" ? "calendar" : "shelves")
let who = localStorage.getItem("shelf-who"), S = null, raw = "", view = null, first = true, month = null

/* ---------- helpers ---------- */
function h(tag, props, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v)
    else if (k === "style") for (const [a, b] of Object.entries(v)) el.style.setProperty(a, b)
    else el.setAttribute(k, v === true ? "" : v)
  }
  el.append(...kids.flat(3).filter((k) => k != null && k !== false))
  return el
}
async function api(method, path, body) {
  let res
  try {
    res = await fetch(`${API}/api/${path}`, { method, headers: { ...(body && { "content-type": "application/json" }), ...(who && { "x-who": encodeURIComponent(who) }) }, body: body && JSON.stringify(body) })
  } catch { throw new Error("인터넷 연결을 확인해 주세요.") }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error ?? "잠시 후 다시 해 주세요."), { status: res.status })
  return data
}
let toastTimer
function toast(msg) {
  toastEl.textContent = msg
  if (toastEl.popover !== undefined) { toastEl.popover = "manual"; try { toastEl.hidePopover() } catch {} ; toastEl.showPopover() } // above an open dialog
  requestAnimationFrame(() => toastEl.classList.add("show"))
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2800)
}
/** Run a change, refresh, and say what happened. */
async function act(btn, fn, done) {
  if (btn) btn.disabled = true
  try { await fn(); await load(); if (done) toast(done); return true }
  catch (e) { toast(e.message); if (e.status === 409 || e.status === 404) await load().catch(() => {}); return false }
  finally { if (btn) btn.disabled = false }
}
const batchim = (w) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 > 0 }
const ga = (n) => n + (batchim(n) ? "이" : "가")
const name = (k) => S.people.find((p) => p.key === k)?.name ?? "?"
const tag = (k) => h("span", { class: "tag", style: { "--who": COLORS[k] } }, name(k))
const img = (id, kind, size = "L") => `https://image.yes24.com/goods/${id}/${kind === "side" ? "SIDE/" : ""}${size}`
const day = (t) => { const d = new Date(t); return `${d.getMonth() + 1}월 ${d.getDate()}일` }
const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
const colorOf = (b) => b.color ?? PAPER[hash(b.id ?? b.title ?? "") % PAPER.length]
function textOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= .04 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 })
  return .2126 * r + .7152 * g + .0722 * b > .3 ? "#15171a" : "#ffffff"
}
const paint = (b) => ({ "--c": colorOf(b), "--t": textOn(colorOf(b)) })
const find = (id) => { for (const p of S.people) { const b = p.books.find((b) => b.id === id); if (b) return { p, b } } }
// Meet-ups. A loan promised for a future meet-up is "booked": the book is still on its shelf.
const meet = (id) => id && S.events.find((e) => e.id === id)
const WEEK = "일월화수목금토"
const utc = (d) => new Date(d + "T00:00Z")
const dstr = (d) => { const t = utc(d), y = +d.slice(0, 4); return `${y === +S.today.slice(0, 4) ? "" : y + "년 "}${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 ${WEEK[t.getUTCDay()]}요일` }
const clock = (t) => { const [a, b] = t.split(":").map(Number); return `${a < 12 ? "오전" : "오후"} ${a % 12 || 12}시${b ? ` ${b}분` : ""}` }
const byDate = (a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? ""))
const upcoming = () => S.events.filter((e) => e.date >= S.today).sort(byDate)
const booked = (r) => { const e = meet(r.event); return !!e && e.date > S.today }
const outOf = (id) => { const r = lentOf(id); return r && !booked(r) ? r : null }
const start = (r) => { const e = meet(r.event); return e ? dstr(e.date) : day(r.since) }
/** Meet-ups as one-tap buttons. */
const together = (x, y) => upcoming().filter((e) => e.who.includes(x) && e.who.includes(y))
const stripes = (keys) => `linear-gradient(90deg,${keys.map((k, i) => `${COLORS[k]} ${(i * 100) / keys.length}% ${((i + 1) * 100) / keys.length}%`).join(",")})`
const meetPicks = (list, fn, done) => h("div", { class: "picks" }, list.slice(0, 8).map((e) => {
  const x = h("button", { class: "pick" }, h("b", {}, e.title), h("span", {}, dstr(e.date)))
  x.onclick = () => act(x, () => fn(e.id), done(e)); return x
}))
/** Not handed over yet: a day can still be set or changed. */
const openDate = (r) => r.status === "pending" || booked(r) || !meet(r.event)
/** Choose the day a book changes hands: a meet-up both go to, or any date, which then lands on the calendar. */
function planner(r, close) {
  const list = together(r.owner, r.by).filter((e) => e.id !== r.event), said = (d) => `${dstr(d)}에 주고받기로 했어요.`
  const set = async (body) => { await api("POST", `requests/${r.id}/when`, body); close(); el.remove() }
  const date = h("input", { class: "field", type: "date", required: true, min: S.today, "aria-label": "만나는 날짜" }), btn = h("button", { class: "btn" }, "이 날로 정하기")
  const el = h("div", { class: "plan" }, h("p", {}, list.length ? "언제 만나서 주고받을까요?" : "만나는 날을 골라 주세요."),
    list.length ? meetPicks(list, (event) => set({ event }), (e) => said(e.date)) : null,
    h("form", { class: "edit", onsubmit: (e) => { e.preventDefault(); const d = date.value; act(btn, () => set({ date: d }), said(d)) } }, list.length ? h("p", { class: "hint" }, "다른 날이면 날짜를 직접 골라요. 달력에도 들어가요.") : h("p", { class: "hint" }, "달력에도 같이 들어가요."), h("div", { class: "btns" }, date, btn)))
  return el
}
const lentOf = (id) => S.requests.find((r) => r.book === id && r.status === "lent")
const pendingOf = (id) => S.requests.filter((r) => r.book === id && r.status === "pending")
const isBlank = (im) => im.naturalWidth / im.naturalHeight === .7 // YES24's "이미지 준비중" picture
function cover(b, size) {
  const plain = () => h("div", { class: "plain" }, h("b", {}, b.title), h("span", {}, b.author))
  const box = h("div", { class: "cover", style: paint(b) })
  if (!b.yes24) { box.append(plain()); return box }
  const im = h("img", { src: img(b.yes24, "cover"), alt: "" })
  im.onload = () => {
    if (isBlank(im)) return im.replaceWith(plain())
    if (size) { const big = new Image(); big.onload = () => { if (Math.abs(big.naturalWidth / big.naturalHeight / (im.naturalWidth / im.naturalHeight) - 1) > .04) return; im.onload = null; im.src = big.src }; big.src = img(b.yes24, "cover", size); size = null } // sharp version once it arrives; YES24 sometimes keeps another book's picture there, which shows in its shape
  }
  im.onerror = () => im.replaceWith(plain())
  box.append(im); return box
}

/* ---------- login ---------- */
function login() {
  S = null; raw = ""; first = true; document.body.classList.remove("has-hand")
  const input = h("input", { id: "nick", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: 10, "aria-describedby": "login-msg" })
  const msg = h("p", { class: "msg", id: "login-msg", role: "alert" })
  const btn = h("button", { class: "btn" }, "들어가기")
  const form = h("form", { onsubmit: async (e) => {
    e.preventDefault(); const n = input.value.trim(); if (!n) return input.focus()
    btn.disabled = true
    try { who = (await api("POST", "login", { name: n })).name; localStorage.setItem("shelf-who", who); await load() }
    catch (err) {
      msg.textContent = err.message
      input.classList.remove("bad"); void input.offsetWidth; input.classList.add("bad"); navigator.vibrate?.(120)
      setTimeout(() => { input.classList.remove("bad"); if (err.status === 401) input.value = ""; input.focus() }, 450)
    } finally { btn.disabled = false }
  } }, h("label", { for: "nick" }, "닉네임"), input, msg, btn)
  input.addEventListener("input", () => { msg.textContent = "" })
  app.replaceChildren(h("section", { class: "login" }, h("h1", {}, "shelf of us"), form)); input.focus()
}
function logout() { bellOff().catch(() => {}); who = null; localStorage.removeItem("shelf-who"); dlg.close(); login() }

/* ---------- shelves ---------- */
async function load() {
  let next
  try { next = await api("GET", "state") } catch (e) { if (e.status === 401) { who = null; localStorage.removeItem("shelf-who"); return login() } throw e }
  const text = JSON.stringify(next); if (text === raw) return
  raw = text; S = next; draw()
  if (view && dlg.open && !dlg.querySelector(".edit")) view.draw() // never wipe a form someone is typing in
}
const mm = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--mm"))
const isZmanz = (b) => plain(b.publisher) === "지만지드라마"
// The same edition on another shelf, or another volume of the same work, tells what a book itself does not.
const volume = (b) => plain(b.publisher) + "/" + plain(b.title.replace(/[\s\d]+$/, ""))
const twins = (b) => S.people.flatMap((p) => p.books).filter((x) => x !== b && ((b.yes24 && x.yes24 === b.yes24) || (/\d$/.test(b.title) && /\d$/.test(x.title) && volume(x) === volume(b)))).sort((x, y) => (y.yes24 === b.yes24) - (x.yes24 === b.yes24) || x.title.localeCompare(y.title, "ko", { numeric: true }))
const thick = (b) => b.r ?? b.t ?? (isZmanz(b) ? .045 : twins(b).map((x) => x.r ?? x.t).find(Boolean) ?? .09) // spine width as a share of its height
const wide = (b, k) => Math.max(11, Math.round((b.h ?? 212) * thick(b) * k))
const plain = (t) => (t ?? "").replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase()
const seriesOf = (b) => { const m = (b.series ?? "").match(/^(.*?)\s*(\d*)$/); return { name: plain(m[1]), no: m[2] ? +m[2] : Infinity } }
const houseOf = (b) => { const p = plain(b.publisher).replace(/출판사$/, ""); return p.startsWith("penguin") ? "penguin" : p }
/** Group key "publisher/series" of a book, or "". A series named after its author or publisher takes in all of their books. */
function sorter(all) {
  const known = new Set(all.filter((b) => seriesOf(b).name).map((b) => `${houseOf(b)}/${seriesOf(b).name}`))
  return (b) => { const n = seriesOf(b).name, a = `${houseOf(b)}/${plain(b.author)}`; const own = `${houseOf(b)}/${houseOf(b)}`; return n ? `${houseOf(b)}/${n}` : known.has(own) ? own : known.has(a) ? a : "" }
}
const groupBy = (list, key) => { const m = new Map(); for (const b of list) { const k = key(b); m.has(k) ? m.get(k).push(b) : m.set(k, [b]) } return m }
/** Shelf order: books of one publisher stand together, its series first and by number, then the rest by author. */
function arrange(books, setOf = sorter(books)) {
  const title = (a, b) => a.title.localeCompare(b.title, "ko", { numeric: true })
  const byNumber = (a, b) => { const p = seriesOf(a).no, q = seriesOf(b).no; return p === q ? title(a, b) : p - q }
  const houses = [...groupBy(books, (b) => houseOf(b) || b.id).values()].map((g) => [
    ...[...groupBy(g.filter(setOf), setOf).values()].flatMap((x) => x.sort(byNumber)),
    ...[...groupBy(g.filter((b) => !setOf(b)), (b) => plain(b.author) || b.id).values()].flatMap((x) => x.sort(title))])
  return [...houses.filter((g) => g.length > 1), ...houses.filter((g) => g.length === 1)].flat() // lone books at the end
}
/** Books of one series are equally tall on every shelf: the height most of them have. */
function level(all, setOf) {
  for (const [k, g] of groupBy(all, setOf)) {
    if (!k) continue
    const [[h]] = [...groupBy(g, (b) => b.h ?? 212)].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])
    for (const b of g) b.h = h
  }
}
const isMinumsa = (b) => plain(b.publisher) === "민음사" && /^세계문학전집 ?\d+$/.test(b.series ?? "")
const draw1 = (tag, attrs, ...kids) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e }
/** Colour of a YES24 picture around one point, or undefined where it is blank. Each picture is read once. */
const tints = new Map()
function tint(url, x, y) {
  if (!tints.has(url)) tints.set(url, new Promise((done) => {
    const im = new Image(); im.crossOrigin = "anonymous"; im.onerror = () => done()
    im.onload = () => { try {
      const c = document.createElement("canvas"), g = c.getContext("2d"); c.width = c.height = 1
      g.drawImage(im, im.naturalWidth * x - 1.5, im.naturalHeight * y - 1.5, 3, 3, 0, 0, 1, 1)
      const [r, v, b] = g.getImageData(0, 0, 1, 1).data; done(Math.min(r, v, b) > 215 ? undefined : `rgb(${r},${v},${b})`)
    } catch { done() } }
    im.src = url
  }))
  return tints.get(url)
}
/** Minumsa World Literature spine, drawn after the real ones, for books YES24 has no spine picture of. 1000 units tall. */
function minumsa(b) {
  if (!document.getElementById("myeongjo")) document.head.append(h("link", { id: "myeongjo", rel: "stylesheet", href: "https://cdn.jsdelivr.net/npm/@fontsource/nanum-myeongjo@5/400.css" }))
  const W = Math.max(45, Math.round(1000 * thick(b))), mid = W / 2, no = seriesOf(b).no, color = b.color ?? twins(b).map((x) => x.color).find(Boolean) ?? ["#1d5c56", "#8c2433", "#2f4a8a", "#6b3a7d", "#a0522d", "#3f6b3a"][no % 6]
  const col = (t, y, size, step, attrs) => { const g = draw1("g", { "font-size": size, "text-anchor": "middle", fill: "#fff", ...attrs }); for (const c of t) { if (c === " ") { y += step * .45; continue } g.append(draw1("text", { x: mid, y: y + size * .88 }, c)); y += step } return [g, y] }
  const n = [...b.title].length + [...b.author].length * .7, z = Math.min(1, 19 / n)
  const [title, y1] = col(b.title, 268, 35 * z, 34 * z, { "font-family": "'Nanum Myeongjo',AppleMyungjo,'Noto Serif KR',Batang,serif" })
  const [author, y2] = col(b.author, y1 + 30 * z, 23 * z, 24 * z, { "font-weight": 700 })
  const small = Math.min(1, W / 50), top = ["세계", "문학", "전집"].map((t, i) => draw1("text", { x: mid + (i - .5) * 3, y: 70 + i * 22, "font-size": 20 * small, "font-weight": 700 }, t))
  // The author's portrait: taken from another volume's spine if one stands on any shelf here, else from this book's cover.
  const kin = S.people.flatMap((p) => p.books).find((x) => x.r && x.yes24 && isMinumsa(x) && plain(x.author) === plain(b.author)), kw = kin && 1000 * kin.r
  const face = draw1("svg", { x: 0, y: 155, width: W, height: 95, viewBox: kin ? `0 167 ${kw} 82` : "26 3 54 54", preserveAspectRatio: "xMidYMid slice" },
    kin ? draw1("image", { href: img(kin.yes24, "side", "XL"), width: kw, height: 1000, preserveAspectRatio: "none" }) : !b.yes24 ? "" : draw1("image", { href: img(b.yes24, "cover"), width: 100, height: 150, preserveAspectRatio: "none", style: "filter:grayscale(1)" }))
  // Its colour: from another volume's spine, else from the band on this book's cover.
  const band = draw1("rect", { y: 250, width: W, height: y2 - 250 + 24, fill: color }), other = twins(b).find((x) => x.r && x.yes24 && x.yes24 !== b.yes24)
  ;(async () => { const c = (other && await tint(img(other.yes24, "side"), .12, .27)) || (b.yes24 && await tint(img(b.yes24, "cover"), .1, .487)); if (c) band.setAttribute("fill", c) })()
  return draw1("svg", { class: "drawn", viewBox: `0 0 ${W} 1000`, preserveAspectRatio: "none", "aria-hidden": "true" },
    draw1("rect", { width: W, height: 1000, fill: "#fbfbfa" }),
    draw1("g", { "text-anchor": "middle", fill: "#15171a" }, draw1("text", { x: mid, y: 38, "font-size": 25 * small, "font-weight": 700, "font-family": "Georgia,serif" }, no), ...top, draw1("text", { x: mid, y: 950, "font-size": Math.min(23, W * .34), "font-weight": 800 }, "민음사")),
    draw1("rect", { y: 155, width: W, height: 95, fill: "#33363a" }), face, band, title, author)
}
/** ZMANZ Drama spine, drawn after the real ones. The lettering lies on its side, so x runs down the spine. */
function zmanz(b) {
  const W = Math.max(55, Math.round(1000 * thick(b))), mid = W / 2, z = Math.min(1, 42 / ([...b.title].length * 1.4 + [...b.author].length))
  return draw1("svg", { class: "drawn", viewBox: `0 0 ${W} 1000`, preserveAspectRatio: "none", "aria-hidden": "true" },
    draw1("rect", { width: W, height: 1000, fill: "#e692b4" }),
    draw1("g", { transform: `translate(${W} 0) rotate(90)`, fill: "#0c0a0b" },
      draw1("text", { x: 40, y: mid - 2.5, "font-size": 15.5, "font-weight": 800 }, "ZMANZ"), draw1("text", { x: 40, y: mid + 13.5, "font-size": 15.5, "font-weight": 800 }, "DRAMA"),
      draw1("text", { x: 139, y: mid + 9 * z, "font-size": 27 * z, "font-weight": 750, "letter-spacing": "-.04em" }, b.title, draw1("tspan", { dx: 9, dy: -5 * z, "font-size": 17 * z, "font-weight": 300, "letter-spacing": "-.01em" }, b.author)),
      draw1("path", { transform: `translate(945 ${mid - 12})`, d: "M0 0h5v5h5V0h6v10h-2l2 3-4 4 4 4-3 3-6-5H5v5H0z" })))
}
function spineFace(b, w) {
  const text = () => isMinumsa(b) ? minumsa(b) : isZmanz(b) ? zmanz(b) : h("span", { class: "txt", style: { ...paint(b), "font-size": Math.max(9, Math.min(13, w * .5)) + "px" } }, h("b", {}, b.title), w > 17 && b.author ? h("i", {}, b.author) : null)
  if (!b.yes24 || !b.r) return text()
  const im = h("img", { src: img(b.yes24, "side"), alt: "", loading: "lazy", decoding: "async" })
  im.onerror = () => im.replaceWith(text()); im.onload = () => { if (isBlank(im)) im.replaceWith(text()) }
  return im
}
function spine(b, i, k) {
  const l = outOf(b.id), w = Math.max(l ? 18 : 0, wide(b, k))
  const el = h("button", {
    class: `spine${b.off ? " off" : ""}${l ? " lent" : ""}`, "data-id": b.id,
    style: { width: w + "px", height: Math.round((b.h ?? 212) * k) + "px", "--i": i, ...paint(b), ...(l && { "--who": COLORS[l.by] }) },
    "aria-label": `${b.title}, ${b.author}${l ? `, ${ga(name(l.by))} 빌려 감` : b.off ? ", 대여 불가" : ""}`,
    onclick: () => { hidePeek(); openBook(b.id) },
    onpointerenter: (e) => e.pointerType === "mouse" && showPeek(b.id, el), onpointerleave: hidePeek,
    onfocus: () => el.matches(":focus-visible") && showPeek(b.id, el), onblur: hidePeek,
  }, l ? h("span", { class: "to" }, name(l.by)) : spineFace(b, w))
  return el
}
function draw() {
  hidePeek()
  const y = scrollY
  const pad = Math.min(56, Math.max(18, innerWidth * .04)), room = document.documentElement.clientWidth - pad * 2
  const waiting = S.requests.filter((r) => r.owner === S.me && r.status === "pending").length
  document.documentElement.style.setProperty("--me", COLORS[S.me]); hand(COLORS[S.me])
  const top = h("header", { class: "top" }, h("h1", {}, "shelf of us"),
    h("nav", {}, [["shelves", "책장"], ["calendar", "달력"]].map(([k, t]) => h("a", { href: "#" + k, "aria-current": page() === k ? "page" : null }, t))),
    h("button", { class: "text", onclick: openLoans }, "대여 요청", waiting ? h("span", { class: "count" }, waiting) : null),
    h("button", { class: "btn", onclick: openAdd }, "책 추가"),
    h("span", { class: "me" }, tag(S.me), h("button", { class: "text", onclick: logout }, "나가기")))
  if (page() === "calendar") { app.replaceChildren(top, calendar()); return scrollTo(0, y) }
  const all = S.people.flatMap((p) => p.books), setOf = sorter(all)
  level(all, setOf)
  const shelves = S.people.map((p) => {
    const rows = [[]], books = arrange(p.books, setOf); let used = 0, i = 0, k = mm()
    // A few books spilling onto a new row look lost: shrink the shelf slightly so they fit.
    const full = p.books.reduce((a, b) => a + wide(b, k), 0) / room, n = Math.floor(full)
    if (n >= 1 && full / n < 1.12) k *= n / full * .985
    for (const b of books) {
      const w = Math.max(outOf(b.id) ? 18 : 0, wide(b, k))
      if (used + w > room && rows.at(-1).length) { rows.push([]); used = 0 }
      rows.at(-1).push(spine(b, i++, k)); used += w
    }
    const lent = p.books.filter((b) => outOf(b.id)).length, off = p.books.filter((b) => b.off).length
    return h("section", { class: `shelf${first ? " first" : ""}`, "aria-label": `${p.name} 책장` }, h("h2", {}, p.name),
      p.books.length ? rows.map((r) => h("div", { class: "row" }, r))
        : h("div", { class: "row empty" }, p.key === S.me ? h("button", { class: "btn line", onclick: openAdd }, "첫 책 꽂기") : "아직 꽂힌 책이 없어요."),
      h("p", { class: "sum" }, h("b", {}, `${p.books.length}권`), lent ? h("span", {}, `대여 중 ${lent}권`) : null, off ? h("span", {}, `대여 불가 ${off}권`) : null))
  })
  app.replaceChildren(top, ...shelves, h("footer", {}, "도서 정보와 이미지 제공: ", h("a", { href: "https://www.yes24.com", target: "_blank", rel: "noopener" }, "예스24")))
  first = false; scrollTo(0, y)
}
function hand(color) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='34' height='38' viewBox='0 0 34 38'><path d='M10.5 5a3 3 0 0 1 6 0v11.2c.5-.9 1.4-1.4 2.5-1.3 1.300.1 2.200.9 2.500 2 .5-.6 1.200-.9 2-.8 1.300.1 2.200 1 2.400 2.200.4-.3 1-.5 1.600-.4 1.500.2 2.500 1.400 2.500 3V27c0 5.200-3.600 9-9 9h-2.600c-3.200 0-5.600-1.300-7.400-4L4.700 25c-.9-1.400-.6-3 .6-3.900 1.200-.8 2.700-.5 3.700.6l1.500 1.700z' fill='${color}' stroke='white' stroke-width='2.500' stroke-linejoin='round'/></svg>`
  document.documentElement.style.setProperty("--hand", `url("data:image/svg+xml,${encodeURIComponent(svg)}") 13 3`); document.body.classList.add("has-hand")
}

/* ---------- hover card ---------- */
let peekTimer
function showPeek(id, el) {
  clearTimeout(peekTimer)
  const { p, b } = find(id), l = lentOf(id), out = outOf(id), n = S.comments[id]?.length
  const status = out ? `대여 중, ${ga(name(l.by))} 읽고 있어요` : l ? `${start(l)}에 ${ga(name(l.by))} 빌려 가요` : b.off ? "대여 불가" : n ? `감상평 ${n}개` : null
  peek.replaceChildren(cover(b), h("div", { class: "note" }, h("b", {}, b.title), h("span", {}, b.author), status ? h("p", { class: "st" }, status) : null))
  const r = el.getBoundingClientRect(), W = 250, H = 400
  let x = r.right + 14; if (x + W > innerWidth - 8) x = r.left - W - 14
  peek.style.left = Math.max(8, x) + "px"; peek.style.top = Math.max(8, Math.min(r.top + 24, innerHeight - H - 8)) + "px"
  requestAnimationFrame(() => peek.classList.add("show"))
}
function hidePeek() { clearTimeout(peekTimer); peekTimer = setTimeout(() => peek.classList.remove("show"), 40) }

/* ---------- dialogs ---------- */
function open(drawFn) { view = { draw: drawFn }; drawFn(); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0 }
const closeBtn = () => h("button", { class: "x", "aria-label": "닫기", onclick: () => dlg.close() }, "×")
dlg.addEventListener("close", () => { stopCam(); view = null; dlg.replaceChildren() })
dlg.addEventListener("click", (e) => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close() } })
const post = (path, body) => () => api("POST", path, body ?? {})

function openBook(id) {
  let draft = "", editing = false, removing = false, plan = false, stage
  open(function redraw() {
    if (view?.draw !== redraw) return // closed, or another window took over while saving
    const f = find(id); if (!f) return dlg.close()
    const { p, b } = f, mine = p.key === S.me, l = lentOf(id), waits = pendingOf(id), myReq = S.requests.find((r) => r.book === id && r.by === S.me)
    const keep = document.activeElement?.id === "say"
    const say = (kids, ...btns) => h("div", { class: "act" }, h("p", {}, kids), btns)
    const B = (label, cls, fn, done) => { const x = h("button", { class: `btn ${cls}` }, label); x.onclick = () => act(x, fn, done); return x }
    const acts = []
    const toPlan = (r) => h("button", { class: "btn line", "aria-expanded": String(plan), onclick: () => { plan = !plan; redraw() } }, plan ? "닫기" : meet(r.event) ? "날짜 바꾸기" : "만나는 날 정하기")
    const e = meet(myReq?.event)
    if (l && booked(l)) acts.push(say(`${start(l)}에 ${ga(name(l.by))} 빌려 가기로 했어요.`, mine || l.by === S.me ? toPlan(l) : null, mine || l.by === S.me ? B("약속 취소", "line", post(`requests/${l.id}/return`), "없던 일로 했어요.") : null))
    else if (l) acts.push(say([h("b", {}, "대여 중"), h("br"), `${start(l)}부터 ${ga(name(l.by))} 읽고 있어요.`], mine ? B("돌려받았어요", "", post(`requests/${l.id}/return`), "책장에 다시 꽂았어요.") : l.by === S.me ? B("반납했어요", "", post(`requests/${l.id}/return`), "반납했어요.") : null, openDate(l) && (mine || l.by === S.me) ? toPlan(l) : null))
    if (plan && l && openDate(l) && (mine || l.by === S.me)) acts.push(planner(l, () => { plan = false }))
    else if (l && !booked(l)) {
      const back = meet(l.back), party = mine || l.by === S.me
      if (back) acts.push(say(back.date < S.today ? `${dstr(back.date)}에 돌려주기로 했는데 지났어요.` : `${dstr(back.date)}에 돌려주기로 했어요.`, party ? B("날짜 바꾸기", "line", post(`requests/${l.id}/back`, {})) : null))
      else if (party) acts.push(together(l.owner, l.by).length ? h("div", { class: "when" }, h("p", {}, l.by === S.me ? "언제 돌려줄까요?" : "언제 돌려받을까요?"), meetPicks(together(l.owner, l.by), (event) => api("POST", `requests/${l.id}/back`, { event }), (e) => `${dstr(e.date)}에 돌려주기로 했어요.`)) : null)
    }
    if (mine && !l) for (const r of waits) acts.push(say([ga(name(r.by)), meet(r.event) ? ` ${dstr(meet(r.event).date)}에 빌리고 싶대요.` : " 빌리고 싶대요."], B("빌려주기", "", post(`requests/${r.id}/accept`), lentMsg(r)), B("거절", "line", post(`requests/${r.id}/decline`), "거절했어요.")))
    if (!mine && !l) {
      if (b.off) acts.push(say("대여 불가로 해 둔 책이에요."))
      else if (myReq?.status === "pending") acts.push(say(e ? `${dstr(e.date)}에 빌리겠다고 요청했어요.` : `${name(p.key)}에게 요청을 보냈어요.`, toPlan(myReq), B("요청 취소", "line", post(`requests/${myReq.id}/cancel`), "요청을 취소했어요.")), plan ? planner(myReq, () => { plan = false }) : null)
      else {
        const no = myReq?.status === "declined" ? h("p", {}, `지난 요청은 ${ga(name(p.key))} 거절했어요.`) : null, sent = `${name(p.key)}에게 요청을 보냈어요.`
        acts.push(together(S.me, p.key).length
          ? h("div", { class: "when" }, no, h("p", {}, "만나는 날을 누르면 그날 빌리겠다고 요청해요."), meetPicks(together(S.me, p.key), (event) => api("POST", `books/${id}/request`, { event }), (e) => `${dstr(e.date)}에 빌리겠다고 요청했어요.`), B("날짜 없이 요청하기", "line", post(`books/${id}/request`), sent))
          : h("div", { class: "when" }, no, B("빌려달라고 하기", "", post(`books/${id}/request`), sent), h("p", { class: "hint" }, h("a", { href: "#calendar", onclick: () => dlg.close() }, `달력에 ${name(p.key)}${batchim(name(p.key)) ? "과" : "와"} 만나는 날을 넣으면`), " 그날 빌리겠다고 할 수 있어요.")))
      }
    }
    let owner = null
    if (mine) {
      const sw = h("button", { class: "switch", role: "switch", "aria-checked": String(!!b.off) }, h("i", {}), "대여 불가")
      sw.onclick = () => act(sw, () => api("PATCH", `books/${id}`, { off: !b.off }), b.off ? "이제 빌릴 수 있어요." : "대여 불가로 바꿨어요.")
      const rm = h("button", { class: removing ? "btn" : "link" }, removing ? "정말 뺄게요" : "책장에서 빼기")
      rm.onclick = async () => { if (!removing) { removing = true; return redraw() } if (await act(rm, () => api("DELETE", `books/${id}`), `《${b.title}》 책을 뺐어요.`)) dlg.close() }
      owner = h("div", { class: "own" }, sw, h("button", { class: "link", onclick: () => { editing = !editing; redraw() } }, "정보 수정"), rm)
    }
    const input = h("input", { id: "say", class: "field", maxlength: 300, autocomplete: "off", placeholder: "짧은 감상평", "aria-label": "감상평" }); input.value = draft
    input.oninput = () => { draft = input.value }
    const send = h("button", { class: "btn" }, "남기기")
    const form = h("form", { class: "write", onsubmit: async (e) => { e.preventDefault(); const t = draft.trim(); if (!t) return input.focus(); draft = ""; if (!(await act(send, post(`books/${id}/comments`, { text: t })))) { draft = t; redraw() } } }, input, send)
    const says = h("section", { class: "says" }, h("h3", {}, "감상평"), h("ul", {}, (S.comments[id] ?? []).map((c) => {
      const del = c.by === S.me ? h("button", {}, "지우기") : null
      if (del) del.onclick = () => act(del, () => api("DELETE", `books/${id}/comments/${c.id}`))
      return h("li", {}, tag(c.by), h("span", {}, c.text), h("span", {}, h("time", {}, day(c.at)), del))
    })), form)
    // Keep the turning book in place while the text beside it changes.
    const kind = `${b.title}${b.yes24}${!!b.off}`
    if (stage?.kind !== kind) {
      const d = Math.max(8, Math.round(280 * thick(b)))
      stage = h("div", { class: `stage${b.off ? " off-look" : ""}` }, h("div", { class: "book", style: { "--d": d + "px", ...paint(b) } }, h("div", { class: "side" }, spineFace(b, d)), cover(b, "XL"))); stage.kind = kind
    }
    const body = editing ? bookForm(b, "저장", async (v, btn) => { if (await act(btn, () => api("PATCH", `books/${id}`, houseOf(v) === houseOf(b) ? v : { ...v, h: tall(v.publisher) }), "저장했어요.")) { editing = false; redraw() } }, () => { editing = false; redraw() })
      : [h("div", {}, h("h2", {}, b.title), h("p", { class: "meta" }, [b.author, b.publisher].filter(Boolean).join(", ")), h("p", { class: "meta" }, tag(p.key), " 책장",
          b.yes24 ? [" · ", h("a", { href: `https://www.yes24.com/product/goods/${b.yes24}`, target: "_blank", rel: "noopener" }, "예스24에서 보기")] : null)), ...acts, owner, says]
    dlg.replaceChildren(closeBtn(), h("div", { class: "detail" }, stage, h("div", { class: "info" }, body)))
    dlg.setAttribute("aria-label", b.title); if (keep) input.focus()
  })
}
function bookForm(b, label, save, cancel) {
  const f = (k, t, req, hint = "") => h("label", {}, t, Object.assign(h("input", { class: "field", name: k, required: req, maxlength: 120, placeholder: hint, autocomplete: "off" }), { value: b[k] ?? "" }))
  const btn = h("button", { class: "btn" }, label)
  return h("form", { class: "edit", onsubmit: (e) => { e.preventDefault(); save(Object.fromEntries(new FormData(e.target)), btn) } },
    f("title", "제목", true), f("author", "작가"), f("publisher", "출판사"), f("series", "시리즈와 번호", false, b.id ? "세계문학전집 174" : "비워 두면 자동으로 찾아요"), h("div", { class: "btns" }, btn, h("button", { type: "button", class: "btn line", onclick: cancel }, "취소")))
}

const lentMsg = (r) => (booked(r) ? `${start(r)}에 빌려주기로 했어요.` : `${name(r.by)}에게 빌려줬어요.`)

/* ---------- calendar ---------- */
/** Books changing hands at a meet-up. */
function handoffs(id) {
  const li = (r, from, to, what) => { const b = find(r.book)?.b; return b ? h("li", {}, h("button", { onclick: () => openBook(b.id) }, b.title), h("span", {}, tag(from), " → ", tag(to)), h("span", { class: "hint" }, what)) : null }
  return [
    ...S.requests.filter((r) => r.event === id && r.status !== "declined").map((r) => li(r, r.owner, r.by, r.status === "pending" ? "빌리기, 답 기다리는 중" : "빌리기")),
    ...S.requests.filter((r) => r.back === id && r.status === "lent").map((r) => li(r, r.by, r.owner, "돌려주기")),
  ].filter(Boolean)
}
function calendar() {
  month ??= S.today.slice(0, 7)
  const [Y, M] = month.split("-").map(Number), go = (n) => () => { month = new Date(Date.UTC(Y, M - 1 + n, 1)).toISOString().slice(0, 7); draw() }
  const lead = new Date(Date.UTC(Y, M - 1, 1)).getUTCDay(), len = new Date(Date.UTC(Y, M, 0)).getUTCDate(), cells = []
  for (let i = 0; i < Math.ceil((lead + len) / 7) * 7; i++) {
    const n = i - lead + 1
    if (n < 1 || n > len) { cells.push(h("div", { class: "day none" })); continue }
    const d = `${month}-${String(n).padStart(2, "0")}`, list = S.events.filter((e) => e.date === d).sort(byDate)
    cells.push(h("button", { class: `day${d === S.today ? " now" : ""}${d < S.today ? " past" : ""}${i % 7 ? "" : " sun"}`, "aria-label": `${dstr(d)}${list.length ? `, ${list.map((e) => `${e.title}(${e.who.map(name).join(", ")})`).join(", ")}` : ", 약속 추가"}`, onclick: () => openDay(d) },
      h("span", { class: "n" }, n), list.map((e) => { const k = handoffs(e.id).length; return h("span", { class: "ev", style: { "--stripes": stripes(e.who) } }, e.title, k ? h("small", {}, `책 ${k}권`) : null) })))
  }
  const next = upcoming()
  return h("section", { class: "cal" },
    h("div", {}, h("div", { class: "calbar" }, h("h2", {}, `${Y}년 ${M}월`), h("button", { "aria-label": "이전 달", onclick: go(-1) }, "‹"), h("button", { "aria-label": "다음 달", onclick: go(1) }, "›"), month !== S.today.slice(0, 7) ? h("button", { class: "link", onclick: () => { month = null; draw() } }, "이번 달") : null),
      h("div", { class: "week", "aria-hidden": "true" }, [...WEEK].map((w) => h("span", {}, w))), h("div", { class: "days" }, cells)),
    h("aside", {}, h("h2", {}, "다가오는 약속"), next.length ? next.map((e) => h("article", { class: "meet" }, h("button", { class: "mt", onclick: () => openDay(e.date) }, h("b", {}, e.title), h("span", {}, dstr(e.date) + (e.time ? `, ${clock(e.time)}` : "")), h("span", { class: "tags" }, e.who.map(tag))), h("ul", { class: "hand-list" }, handoffs(e.id)))) : h("p", { class: "hint" }, "날짜를 눌러 만나는 날을 넣어 보세요."),
      h("button", { class: "btn", onclick: () => openDay(S.today, true) }, "약속 추가")))
}
function openDay(date, adding = false) {
  let edit = null, drop = null
  open(function redraw() {
    if (view?.draw !== redraw) return
    const list = S.events.filter((e) => e.date === date).sort(byDate); dlg.setAttribute("aria-label", dstr(date))
    const form = (e) => {
      const f = (k, t, type, req) => h("label", {}, t, Object.assign(h("input", { class: "field", name: k, type, required: req, maxlength: type === "text" ? 40 : null, autocomplete: "off" }), { value: e?.[k] ?? (k === "date" ? date : "") }))
      const btn = h("button", { class: "btn" }, e ? "저장" : "달력에 넣기")
      return h("form", { class: "edit", onsubmit: async (ev) => { ev.preventDefault(); const v = { ...Object.fromEntries(new FormData(ev.target)), who: [...ev.target.querySelectorAll(".chip input:checked")].map((x) => x.value) }; if (v.who.length < 2) return toast("만나는 사람을 둘 이상 골라 주세요."); if (await act(btn, () => api(e ? "PATCH" : "POST", e ? `events/${e.id}` : "events", v), e ? "저장했어요." : "달력에 넣었어요.")) { edit = null; adding = false; date = v.date; month = v.date.slice(0, 7); draw(); redraw() } } },
        f("title", "약속 이름", "text", true),
        h("fieldset", {}, h("legend", {}, "만나는 사람"), S.people.map((p) => h("label", { class: "chip", style: { "--who": COLORS[p.key] } }, h("input", { type: "checkbox", value: p.key, checked: !e || e.who.includes(p.key) }), h("span", {}, p.name)))),
        h("div", { class: "two" }, f("date", "날짜", "date", true), f("time", "시간 (선택)", "time")),
        h("div", { class: "btns" }, btn, list.length ? h("button", { type: "button", class: "btn line", onclick: () => { edit = null; adding = false; redraw() } }, "취소") : null))
    }
    const open = adding || !list.length
    dlg.replaceChildren(closeBtn(), h("div", { class: "pane" }, h("h2", {}, open && !list.length ? "약속 추가" : dstr(date)),
      list.map((e) => {
        if (edit === e.id) return form(e)
        const del = h("button", { class: drop === e.id ? "btn" : "link" }, drop === e.id ? "정말 지울게요" : "지우기")
        del.onclick = async () => { if (drop !== e.id) { drop = e.id; return redraw() } if (await act(del, () => api("DELETE", `events/${e.id}`), "약속을 지웠어요.")) S.events.some((x) => x.date === date) ? redraw() : view && dlg.close() }
        return h("article", { class: "meet" }, h("div", { class: "mt" }, h("b", {}, e.title), e.time ? h("span", {}, clock(e.time)) : null, h("span", { class: "tags" }, e.who.map(tag))), h("ul", { class: "hand-list" }, handoffs(e.id)), h("div", { class: "own" }, h("button", { class: "link", onclick: () => { edit = e.id; adding = false; redraw() } }, "수정"), del))
      }), open ? form() : edit ? null : h("button", { class: "btn", onclick: () => { adding = true; redraw() } }, "약속 추가")))
    if (open) dlg.querySelector("[name=title]").focus()
  })
}

/* ---------- barcode ---------- */
let stopCam = () => {}, reader
/** The barcode reader is about 1 MB, so it loads only when someone scans. */
const loadReader = () => reader ??= new Promise((ok, no) => {
  const s = h("script", { src: "vendor/zxing.js", onload: () => { ZXingWASM.prepareZXingModule({ overrides: { locateFile: (f) => new URL(`vendor/${f}`, document.baseURI).href } }); ok(ZXingWASM) }, onerror: () => { reader = null; s.remove(); no(new Error("바코드 기능을 불러오지 못했어요.")) } })
  document.head.append(s)
})
async function readIsbn(src, w, hgt, max) {
  const k = Math.min(1, max / Math.max(w, hgt)), c = h("canvas", { width: Math.round(w * k), height: Math.round(hgt * k) }), g = c.getContext("2d", { willReadFrequently: true })
  g.drawImage(src, 0, 0, c.width, c.height)
  const codes = await (await loadReader()).readBarcodes(g.getImageData(0, 0, c.width, c.height), { formats: ["EAN13"], tryHarder: true, maxNumberOfSymbols: 4 })
  return codes.map((x) => x.text).find((t) => /^97[89]\d{10}$/.test(t))
}
/** `skip`: the ISBN just handled. The camera ignores it for a few seconds, so a book still in view does not pop up again. */
function scanner(found, back, skip) {
  const until = Date.now() + 5000
  const video = h("video", { muted: true, playsinline: true, "aria-label": "카메라 화면" }), msg = h("p", { class: "hint", role: "status" }, "카메라를 켜는 중이에요.")
  video.muted = true
  let on = true, stream
  stopCam = () => { on = false; stream?.getTracks().forEach((t) => t.stop()); stopCam = () => {} }
  const hit = (isbn) => { stopCam(); navigator.vibrate?.(60); found(isbn) }
  const file = h("input", { type: "file", accept: "image/*", onchange: async () => {
    const f = file.files[0]; if (!f) return
    msg.textContent = "사진에서 바코드를 찾는 중이에요."
    const im = new Image(), url = URL.createObjectURL(f)
    try { im.src = url; await im.decode(); const isbn = await readIsbn(im, im.naturalWidth, im.naturalHeight, 2400); if (isbn) return hit(isbn); msg.textContent = "바코드를 못 찾았어요. 978로 시작하는 바코드가 크고 또렷하게 나온 사진으로 해 주세요." }
    catch (e) { msg.textContent = e.message?.includes("바코드") ? e.message : "이 사진은 열 수 없어요. JPG나 PNG로 올려 주세요." }
    finally { URL.revokeObjectURL(url); file.value = "" }
  } })
  ;(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw 0
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } } })
      if (!on) return stream.getTracks().forEach((t) => t.stop())
      video.srcObject = stream; await video.play(); video.parentElement.classList.add("live"); await loadReader()
      msg.textContent = "책 뒷면의 978로 시작하는 바코드를 비춰 주세요."
    } catch (e) { if (on) msg.textContent = e?.message?.includes("바코드") ? e.message : "카메라를 쓸 수 없어요. 바코드 사진을 올려 주세요."; return }
    while (on) {
      const isbn = video.videoWidth ? await readIsbn(video, video.videoWidth, video.videoHeight, 1280).catch(() => null) : null
      if (isbn && on && (isbn !== skip || Date.now() > until)) return hit(isbn)
      await new Promise((r) => setTimeout(r, 180))
    }
  })()
  return h("div", { class: "scan" }, h("div", { class: "cam" }, video), msg, h("div", { class: "btns" }, h("label", { class: "btn" }, "사진 올리기", file), h("button", { class: "btn line", onclick: () => { stopCam(); back() } }, "제목으로 찾기")))
}

/** Height for a book of this publisher: what most of its books on our shelves have. Undefined for a new publisher. */
function tall(publisher) {
  const house = houseOf({ publisher }), g = house ? S.people.flatMap((p) => p.books).filter((b) => b.h && houseOf(b) === house) : []
  return [...groupBy(g, (b) => b.h)].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0]?.[0]
}
/** The same edition on my own shelf: same YES24 product, or, for a book typed in by hand, the same title, author and publisher. */
function mine(v, yes24) {
  const key = (b) => [b.title, b.author, b.publisher].map((t) => (t ?? "").replace(/\s/g, "").toLowerCase()).join("|")
  return S.people.find((p) => p.key === S.me)?.books.find((b) => (b.yes24 && yes24 ? b.yes24 === yes24 : key(b) === key(v)))
}
function openAdd() {
  let scan = false, q = "", hits = null, pick = null, busy = false, note = "", turn = 0
  const byIsbn = async (isbn) => {
    q = isbn; await run()
    if (view?.draw !== draw2) return
    if (hits?.length) { pick = { ...hits[0], scan: isbn }; scan = false; hits = null; q = "" }
    else if (hits) { scan = false; note ||= "예스24에 없는 책이에요. 직접 입력해 주세요." }
    draw2()
  }
  const run = async () => {
    const mine = ++turn; busy = true; note = ""; draw2()
    try { const r = await api("GET", `search?q=${encodeURIComponent(q)}`); if (mine !== turn) return; hits = r; if (!r.length) note = /^[\d\s-]+$/.test(q) ? "예스24에 없는 ISBN이에요. 직접 입력해 주세요." : "찾는 책이 없어요. 제목을 줄여 보거나 직접 입력해 주세요." }
    catch (e) { if (mine !== turn) return; hits = []; note = e.message }
    busy = false; draw2()
  }
  const choose = (x) => { turn++; busy = false; pick = x; draw2() } // a search still running must not redraw the form
  let draw2
  open(draw2 = function () {
    if (view?.draw !== draw2) return
    dlg.setAttribute("aria-label", "책 추가")
    if (scan) {
      if (dlg.querySelector(".scan")) return // keep the camera running
      return dlg.replaceChildren(closeBtn(), h("div", { class: "pane" }, h("h2", {}, "바코드 찍기"), scanner((isbn) => { scan = false; dlg.replaceChildren(closeBtn(), h("div", { class: "pane" }, h("h2", {}, "책을 찾는 중이에요."), h("p", { class: "hint" }, `ISBN ${isbn}`))); byIsbn(isbn) }, () => { scan = false; draw2() }, scan)))
    }
    if (pick) {
      const chosen = pick, side = pick.yes24 ? h("img", { src: img(pick.yes24, "side"), alt: "책등" }) : null
      if (side) side.onload = () => { if (isBlank(side)) { side.remove(); chosen.r = undefined } else chosen.r = +(side.naturalWidth / side.naturalHeight).toFixed(4) }
      let asked = false
      const form = bookForm(pick, "내 책장에 꽂기", async (v, btn) => {
        if (!asked && mine(v, chosen.yes24)) {
          asked = true; btn.textContent = "그래도 추가"
          return btn.parentElement.before(h("p", { class: "twice", role: "alert" }, h("b", {}, "이미 책장에 있는 책이에요."), " 그래도 추가할까요?"))
        }
        if (await act(btn, () => api("POST", "books", { ...v, h: tall(v.publisher), yes24: pick.yes24, r: pick.r }), `《${v.title}》 책을 꽂았어요.`)) { scan = pick.scan ?? false; pick = null; q = ""; hits = null; draw2(); $("#q")?.focus() }
      }, () => { scan = pick.scan ?? false; pick = null; draw2() })
      return dlg.replaceChildren(closeBtn(), h("div", { class: "pane" }, h("h2", {}, pick.yes24 ? "이 책이 맞나요?" : "직접 입력"),
        pick.yes24 ? h("div", { class: "confirm" }, h("div", { class: "duo" }, side, h("img", { src: img(pick.yes24, "cover"), alt: "표지" })), form) : form))
    }
    const focus = document.activeElement?.id === "q"
    const input = h("input", { id: "q", class: "field", type: "search", placeholder: "제목, 작가, ISBN", "aria-label": "책 검색", autocomplete: "off" }); input.value = q; input.oninput = () => { q = input.value }
    dlg.replaceChildren(closeBtn(), h("div", { class: "pane" }, h("h2", {}, "책 추가"),
      h("form", { class: "write", onsubmit: (e) => { e.preventDefault(); if (q.trim()) run() } }, input, h("button", { class: "btn", disabled: busy }, busy ? "찾는 중" : "검색")),
      h("button", { class: "btn line", style: { "margin-top": "12px" }, onclick: () => { scan = true; draw2() } }, "바코드 찍기"),
      note ? h("p", { class: "hint", style: { "margin-top": "14px" }, role: "status" }, note) : null,
      h("ul", { class: "hits" }, (hits ?? []).map((x) => h("li", {}, h("button", { onclick: () => choose({ ...x }) }, h("img", { src: img(x.yes24, "cover", "M"), alt: "", loading: "lazy" }), h("span", {}, h("b", {}, x.title), [x.author, x.publisher, x.year].filter(Boolean).join(", ")))))),
      h("button", { class: "link", style: { "margin-top": "10px" }, onclick: () => choose({ title: q.trim() }) }, "직접 입력하기")))
    if (focus || !hits) input.focus()
  })
}

/* ---------- notifications ---------- */
const canPush = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
const iosTab = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? !(navigator.standalone || matchMedia("(display-mode: standalone)").matches) : false
let bellSub = null // this device's subscription, when notifications are on
const subscription = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null
/** On start: is it on here? Also hand the subscription to the server again, in case the browser renewed it. */
async function bellCheck() {
  if (!canPush || Notification.permission !== "granted") return
  bellSub = await subscription(); if (!bellSub) return
  if (dlg.open && dlg.querySelector(".bell")) view?.draw()
  await api("POST", "push", { sub: bellSub })
}
async function bellOn() {
  // Safari only asks while the tap is being handled, so this comes before anything else.
  if (await Notification.requestPermission() !== "granted") throw new Error("알림이 막혀 있어요. 휴대폰 설정에서 허용해 주세요.")
  await navigator.serviceWorker.register("sw.js"); const reg = await navigator.serviceWorker.ready
  const raw = atob(S.push.replace(/-/g, "+").replace(/_/g, "/")), key = Uint8Array.from(raw, (c) => c.charCodeAt(0))
  let sub
  try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }) }
  catch { await (await reg.pushManager.getSubscription())?.unsubscribe(); sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => { throw new Error("이 브라우저에서는 알림을 켤 수 없어요.") }) }
  const { sent } = await api("POST", "push", { sub }); bellSub = sub
  if (sent === false) throw new Error("켰는데 확인 알림을 보내지 못했어요. 잠시 후 껐다 켜 주세요.")
}
async function bellOff() {
  const sub = bellSub; bellSub = null; if (!sub) return
  await Promise.all([api("POST", "push/off", { endpoint: sub.endpoint }), sub.unsubscribe()])
}
function bell(redraw) {
  const row = (...x) => h("div", { class: "bell" }, x)
  if (iosTab) return row(h("b", {}, "알림 받기"), h("p", { class: "hint" }, "아이폰은 홈 화면에 추가한 앱에서 켤 수 있어요. 공유 버튼에서 \"홈 화면에 추가\"를 눌러 주세요."))
  if (!canPush || !S.push) return null
  const sw = h("button", { class: "switch", role: "switch", "aria-checked": String(!!bellSub) }, h("i", {}), "알림 받기")
  sw.onclick = async () => { const on = !bellSub; sw.disabled = true; try { await (on ? bellOn() : bellOff()); if (!on) toast("알림을 껐어요.") } catch (e) { toast(e.message) } redraw() }
  return row(sw, h("p", { class: "hint" }, "대여 요청과 답이 오면 바로, 책을 주고받는 약속은 전날 저녁 8시에 알려줘요."))
}
const openFrom = (to) => { if (to === "loans") openLoans(); else if (to === "calendar") location.hash = "calendar" }
if (canPush) navigator.serviceWorker.addEventListener("message", async (e) => { if (!who) return; await load().catch(() => {}); if (S && !dlg.querySelector(".edit")) openFrom(e.data?.open) })

function openLoans() {
  let plan = null
  open(function redraw() {
    dlg.setAttribute("aria-label", "대여 요청")
    const R = S.requests, me = S.me, B = (label, cls, r, what, done) => { const x = h("button", { class: `btn ${cls}` }, label); x.onclick = () => act(x, post(`requests/${r.id}/${what}`), done); return x }
    const group = (title, items, line) => items.length ? [h("h3", {}, title), h("ul", { class: "list" }, items.map((r) => { const b = find(r.book)?.b; if (!b) return null; const [person, extra, ...btns] = line(r); return h("li", {}, tag(person), h("div", { class: "t" }, h("button", { onclick: () => openBook(b.id) }, b.title), extra ? h("div", { class: "hint" }, extra) : null), btns, plan === r.id ? planner(r, () => { plan = null }) : null) }))] : null
    const D = (r) => openDate(r) ? h("button", { class: "btn line", "aria-expanded": String(plan === r.id), onclick: () => { plan = plan === r.id ? null : r.id; redraw() } }, plan === r.id ? "닫기" : meet(r.event) ? "날짜 바꾸기" : "날짜 정하기") : null
    const span = (r) => { const b = meet(r.back); return `${start(r)}부터${b ? `, ${dstr(b.date)}에 ${b.date < S.today ? "돌려주기로 했는데 지났어요" : "돌려주기로 함"}` : ""}` }
    const parts = [
      group("받은 요청", R.filter((r) => r.owner === me && r.status === "pending"), (r) => [r.by, lentOf(r.book) ? `지금은 ${ga(name(lentOf(r.book).by))} 읽는 중` : meet(r.event) ? `${dstr(meet(r.event).date)}, ${meet(r.event).title} 때` : `${day(r.at)} 요청`, lentOf(r.book) ? null : B("빌려주기", "", r, "accept", lentMsg(r)), B("거절", "line", r, "decline", "거절했어요.")]),
      group("보낸 요청", R.filter((r) => r.by === me && r.status !== "lent"), (r) => [r.owner, r.status === "declined" ? "이번에는 빌리기 어렵대요" : `${meet(r.event) ? `${dstr(meet(r.event).date)}에 빌리기` : `${day(r.at)} 요청`}, 답 기다리는 중`, r.status === "pending" ? D(r) : null, B(r.status === "declined" ? "확인" : "요청 취소", "line", r, "cancel")]),
      group("빌리기로 한 책", R.filter((r) => (r.by === me || r.owner === me) && r.status === "lent" && booked(r)), (r) => [r.by === me ? r.owner : r.by, `${start(r)}에 ${r.by === me ? "빌려 오기" : "빌려주기"}`, D(r), B("약속 취소", "line", r, "return", "없던 일로 했어요.")]),
      group("빌려온 책", R.filter((r) => r.by === me && r.status === "lent" && !booked(r)), (r) => [r.owner, span(r), D(r), B("반납했어요", "line", r, "return", "반납했어요.")]),
      group("빌려준 책", R.filter((r) => r.owner === me && r.status === "lent" && !booked(r)), (r) => [r.by, span(r), D(r), B("돌려받았어요", "line", r, "return", "책장에 다시 꽂았어요.")]),
    ].filter(Boolean)
    dlg.replaceChildren(closeBtn(), h("div", { class: "pane" }, h("h2", {}, "대여 요청"), parts.length ? parts : h("p", { class: "hint" }, "오간 요청이 없어요. 친구 책장에서 책을 눌러 빌려달라고 해 보세요."), bell(redraw)))
  })
}

/* ---------- start ---------- */
addEventListener("hashchange", () => { if (dlg.open) dlg.close(); if (S) { draw(); scrollTo(0, 0) } })
let resizeTimer, lastW = innerWidth
addEventListener("resize", () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(resizeTimer); resizeTimer = setTimeout(() => S && draw(), 120) })
addEventListener("scroll", hidePeek, { passive: true })
const quiet = () => { if (S && document.visibilityState === "visible") load().catch(() => {}) }
setInterval(quiet, 30000); document.addEventListener("visibilitychange", quiet)
const from = new URLSearchParams(location.search).get("open")
if (from) history.replaceState(null, "", location.pathname + location.hash)
if (who) load().then(() => { if (from && S) openFrom(from); bellCheck().catch(() => {}) }, (e) => { login(); toast(e.message) }); else login()
