import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const integrations = ['worldgen', 'nanite', 'smartimposter'].filter((id) =>
  existsSync('public/engines/' + id + '/pgmaps-engine.js'),
)
if (existsSync('public/treegen/generator.js') && existsSync('public/treegen/catalog.json')) integrations.push('treegen')

if (existsSync('public/shared/bank/index.json')) integrations.push('shared')
if (existsSync('public/trial/bank/index.json')) integrations.push('trial')
export default defineConfig({
  define: { __INTEGRATIONS__: JSON.stringify(integrations) },
  plugins: [
    {
      name: 'notices',
      generateBundle() {
        for (const fileName of ['LICENSE', 'NOTICE.md'])
          this.emitFile({ type: 'asset', fileName, source: readFileSync(fileName) })
      },
    },
  ],
  build: { license: true, target: 'es2022' },
  server: { watch: { ignored: ['**/artifacts/**', '**/.cache/**'] } },
})
