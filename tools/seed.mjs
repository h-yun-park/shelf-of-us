// One-time import: node tools/seed.mjs <server-url> <seed.json> "<nickname>=<key in file>" ...
import fs from "node:fs"
const [url, file, ...pairs] = process.argv.slice(2), seed = JSON.parse(fs.readFileSync(file, "utf8"))
for (const p of pairs) {
  const [n, k] = p.split("=")
  const r = await fetch(`${url}/api/import`, { method: "POST", headers: { "content-type": "application/json", "x-who": encodeURIComponent(n) }, body: JSON.stringify({ books: seed[k] }) })
  console.log(k, r.status, await r.text())
}
