/**
 * Speed testing only: stands between the app and the LOCAL Supabase stack, holds every
 * request for a set time, and counts them. The hold imitates the distance between the app's
 * servers and the database (about 70 ms a round trip from Washington DC to Oregon), which a
 * local stack otherwise hides. Used by e2e/speed.e2e.ts; never part of the app.
 *
 *   SPEED_DB_TARGET=http://127.0.0.1:55321 node scripts/speed/db-delay-proxy.mjs
 *
 * Listens on 127.0.0.1 only, and refuses a target that is not a local address.
 *
 *   GET /__speed/delay?ms=70   set the hold per request
 *   GET /__speed/reset         zero the counters
 *   GET /__speed/stats         { delayMs, server: { auth, data, other }, browser }
 */
import http from "node:http"

const target = new URL(process.env.SPEED_DB_TARGET ?? "http://127.0.0.1:55321")
if (!["127.0.0.1", "localhost"].includes(target.hostname)) {
  console.error("db-delay-proxy: local Supabase stack only")
  process.exit(1)
}
const port = Number(process.env.SPEED_DB_PORT ?? 55399)
const agent = new http.Agent({ keepAlive: true, maxSockets: 512 })

let delayMs = Number(process.env.SPEED_DB_DELAY_MS ?? 0)
let counts = fresh()

function fresh() {
  return { server: { auth: 0, data: 0, other: 0 }, browser: 0 }
}

function json(res, body) {
  res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" })
  res.end(JSON.stringify(body))
}

function control(req, res) {
  const url = new URL(req.url, "http://x")
  if (url.pathname === "/__speed/delay") {
    const ms = Number(url.searchParams.get("ms"))
    if (!Number.isFinite(ms) || ms < 0 || ms > 2000) {
      res.writeHead(400).end("ms must be 0 to 2000")
      return
    }
    delayMs = ms
  } else if (url.pathname === "/__speed/reset") {
    counts = fresh()
  } else if (url.pathname !== "/__speed/stats") {
    res.writeHead(404).end()
    return
  }
  json(res, { delayMs, ...counts })
}

function count(req) {
  // A browser sends Origin (the app and the database are different origins); the app's server
  // does not. (Node's own fetch sends sec-fetch-mode, so that header says nothing.)
  if (req.headers.origin) {
    counts.browser += 1
    return
  }
  if (req.url.startsWith("/auth/")) counts.server.auth += 1
  else if (req.url.startsWith("/rest/")) counts.server.data += 1
  else counts.server.other += 1
}

function forward(req, res) {
  const upstream = http.request(
    {
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: req.url,
      headers: req.headers,
      agent,
    },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(res)
    }
  )
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  req.pipe(upstream)
}

http
  .createServer((req, res) => {
    if (req.url.startsWith("/__speed/")) return control(req, res)
    if (req.method !== "OPTIONS") count(req)
    if (delayMs > 0) setTimeout(() => forward(req, res), delayMs)
    else forward(req, res)
  })
  .listen(port, "127.0.0.1", () => {
    console.log(`db-delay-proxy: 127.0.0.1:${port} -> ${target.origin}, holding ${delayMs} ms`)
  })
