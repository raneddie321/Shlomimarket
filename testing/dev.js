import './local-db.js'
const { setup, indexes } = await import('../db.js')
await setup()
await indexes()
await import('../dev.js')
