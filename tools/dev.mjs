// Local dev: static files + the function + a sandboxed blob store.  YES24_API_KEY=... npm run dev
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import os from "node:os"
import { build } from "esbuild"; import { BlobsServer } from "@netlify/blobs/server"
const root = path.resolve(import.meta.dirname, ".."), dir = process.env.BLOBS_DIR ?? fs.mkdtempSync(path.join(os.tmpdir(), "blobs-"))
const { port: bp } = await new BlobsServer({ directory: dir, token: "t" }).start()
process.env.NETLIFY_BLOBS_CONTEXT = Buffer.from(JSON.stringify({ edgeURL: `http://localhost:${bp}`, uncachedEdgeURL: `http://localhost:${bp}`, siteID: "local", token: "t" })).toString("base64")
globalThis.Netlify = { env: { get: (k) => process.env[k] } }
const out = path.join(root, `node_modules/.cache/api-${process.env.PORT ?? 8888}.mjs`)
await build({ entryPoints: [path.join(root, "netlify/functions/api.mts")], bundle: true, platform: "node", format: "esm", outfile: out, external: ["@netlify/blobs", "web-push"] })
const api = (await import(out)).default, T = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".txt": "text/plain", ".wasm": "application/wasm", ".png": "image/png", ".webmanifest": "application/manifest+json" }
const port = +(process.env.PORT ?? 8888)
http.createServer(async (q, s) => {
  if (q.url.startsWith("/api/")) {
    const ch = []; for await (const c of q) ch.push(c)
    const r = await api(new Request(`http://localhost:${port}${q.url}`, { method: q.method, headers: q.headers, body: ch.length ? Buffer.concat(ch) : undefined }))
    s.writeHead(r.status, Object.fromEntries(r.headers)); return s.end(await r.text())
  }
  const f = path.join(root, "docs", q.url.split("?")[0] === "/" ? "index.html" : path.normalize(q.url.split("?")[0]))
  if (!fs.existsSync(f)) { s.writeHead(404); return s.end() }
  s.writeHead(200, { "content-type": T[path.extname(f)] ?? "application/octet-stream" }); fs.createReadStream(f).pipe(s)
}).listen(port, () => console.log(`http://localhost:${port}`))
