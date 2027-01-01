import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
if (!existsSync('node_modules/vite/package.json')) {
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, 'ci', '--no-fund', '--no-audit', '--cache', 'tmp/npm'],
    { stdio: 'inherit' },
  )
}
const { build, preview } = await import('vite')
await build()
export const server = await preview({
  preview: {
    host: '127.0.0.1',
    port: 4817,
    strictPort: true,
    open: !process.argv.includes('--sem-janela'),
  },
})
server.printUrls()

