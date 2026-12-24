import { createServer } from 'node:http'
import handler from './api/shop.js'
import { createServer as vite } from 'vite'
const server = await vite({
  server: {
    middlewareMode: true,
    hmr: { port: Number(process.env.PORT || 3000) + 22000 },
  },
})
createServer(async (req, res) => {
  if (!req.url.startsWith('/api/shop')) return server.middlewares(req, res)
  let body = ''
  for await (let c of req) body += c
  req.body = JSON.parse(body || '{}')
  req.query = Object.fromEntries(
    new URL(req.url, 'http://localhost').searchParams,
  )
  res.status = (n) => {
    res.statusCode = n
    return res
  }
  res.json = (data) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(data))
  }
  await handler(req, res)
}).listen(Number(process.env.PORT || 3000),'127.0.0.1')
