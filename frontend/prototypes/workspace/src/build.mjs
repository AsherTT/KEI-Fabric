// Run from workspace/ with the frontend node_modules path as the argument.
import { resolve, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
const modules = resolve(process.argv[2] || '../../node_modules')
const { rolldown } = await import(pathToFileURL(join(modules, 'rolldown/dist/index.mjs')))
const bundle = await rolldown({
  input: 'src/main.jsx',
  onLog(level, log, handler) {
    if (log.code !== 'MODULE_LEVEL_DIRECTIVE') handler(level, log)
  },
  platform: 'browser',
  resolve: { modules: [modules, 'node_modules'] },
  transform: { define: { 'process.env.NODE_ENV': '"production"' }, jsx: { runtime: 'automatic' } },
})
const result = await bundle.generate({
  file: 'workspace.js',
  format: 'iife',
  minify: true,
  comments: { legal: true },
})
const chunk = result.output[0]
// Preserve the cooked CSS while avoiding space-only output lines in react-remove-scroll-bar.
const scrollLockCss = chunk.code.match(/\n    overscroll-behavior: contain;\n[\s\S]*?\n  body\[\$\{[\w$]+\}\] \{/)?.[0]
if (scrollLockCss?.match(/^  $/gm)?.length !== 5) {
  throw Error('Unexpected react-remove-scroll-bar CSS template')
}
const workspaceCode = chunk.code.replace(scrollLockCss, () => scrollLockCss.replace(/^  $/gm, '\\x20\\x20'))
const licenses = new Set(['shadcn/ui\n' + fs.readFileSync('src/shadcn-LICENSE.txt', 'utf8')])
for (const id of Object.keys(chunk.modules)) {
  if (!id.includes('node_modules')) continue
  let dir = dirname(id)
  while (dir !== dirname(dir) && !fs.existsSync(join(dir, 'package.json'))) dir = dirname(dir)
  const info = JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8'))
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE.MIT'].find((f) =>
    fs.existsSync(join(dir, f)),
  )
  if (file) licenses.add(info.name + ' ' + info.version + '\n' + fs.readFileSync(join(dir, file), 'utf8'))
  else if (info.name === 'react-remove-scroll-bar')
    licenses.add(info.name + ' ' + info.version + '\n' + fs.readFileSync('src/scroll-LICENSE.txt', 'utf8'))
  else throw Error('Check license for ' + info.name)
}
fs.writeFileSync(chunk.fileName, workspaceCode)
fs.writeFileSync('NOTICE.txt', [...licenses].sort().join('\n\n'))
await bundle.close()
