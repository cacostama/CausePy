import {build} from 'esbuild'
import {cp,rm} from 'node:fs/promises'

await rm('dist', {recursive:true, force:true})
await cp('public','dist/public',{recursive:true})
await build({
  entryPoints:['app/main.tsx'], outfile:'dist/public/app.js',
  minify:true, bundle:true, external:['/fonts/*','/paraguay.svg'],
  target:'es2020', jsx:'automatic', legalComments:'eof',
  define:{'process.env.NODE_ENV':'"production"'}
})
await build({
  entryPoints:['server/index.ts'], outfile:'dist/server.mjs',
  target:'node24', bundle:true, platform:'node', format:'esm'
})
