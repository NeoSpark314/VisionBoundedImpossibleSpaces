import { fileURLToPath } from 'node:url'
const path = s => fileURLToPath(new URL(s, import.meta.url))
export default {
  root: path('.'),
  resolve: { alias: {
    three: path('../web/node_modules/three'),
    '@vision-spaces/engine': path('../web/packages/engine/src/index.ts')
  }},
  server: { host: '127.0.0.1', fs: { allow: [path('.'), path('../web')] } },
  build: { outDir: 'output/dist' }
}
