/* eslint-disable @typescript-eslint/no-require-imports */
// Local development only: `npm run dev:dns`.
// Starts `next dev` with a DNS fallback for networks whose DNS server cannot
// resolve Neon hostnames. The system resolver is still tried first.
const dns = require('node:dns')

if (require.main === module) {
  const { spawn } = require('node:child_process')
  const preload = `--require "${__filename.replace(/\\/g, '/')}"`
  const child = spawn(
    process.execPath,
    [require.resolve('next/dist/bin/next'), 'dev', ...process.argv.slice(2)],
    {
      stdio: 'inherit',
      env: { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} ${preload}`.trim() },
    }
  )
  process.on('SIGINT', () => {}) // let next handle Ctrl+C
  child.on('exit', code => process.exit(code ?? 0))
} else {
  const resolver = new dns.Resolver()
  resolver.setServers(['8.8.8.8', '1.1.1.1'])
  const systemLookup = dns.lookup

  dns.lookup = function lookup(hostname, options, callback) {
    if (typeof options === 'function') {
      callback = options
      options = {}
    }
    if (!String(hostname).endsWith('.neon.tech')) return systemLookup(hostname, options, callback)

    systemLookup(hostname, options, (err, address, family) => {
      if (!err) return callback(null, address, family)
      resolver.resolve4(hostname, (fallbackErr, addresses) => {
        if (fallbackErr) return callback(err)
        if (options?.all) return callback(null, addresses.map(a => ({ address: a, family: 4 })))
        callback(null, addresses[0], 4)
      })
    })
  }
}
