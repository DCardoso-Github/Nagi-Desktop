import { readFileSync as read, writeFileSync as write, copyFileSync as copy, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
const dir = 'release/Nagi-Mobile/'
mkdirSync(dir, { recursive: true })
const template = read('src-tauri/src/mobile.html', 'utf8').replaceAll('\r\n', '\n')
const [layout, logic] = template.split('<script>\nconst pack=__NAGI_DATA__\n')
if (!logic) throw Error('Confira o formato do exportador offline')
const body = layout
  .replace(
    "style-src 'unsafe-inline';",
    "style-src 'unsafe-inline'; worker-src 'self'; manifest-src 'self'; connect-src 'self';",
  )
  .replace('img-src data:', "img-src 'self' data:")
  .replace(
    '<title>',
    '<link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./192.png"><title>',
  )
  .replace(
    '<progress',
    `<section id="chooser"><article><h1>Revisão offline</h1><p>Abra a sessão exportada em Revisar no computador.</p><input id="file" type="file" accept=".html,text/html" hidden><div class="line"><button id="resume" hidden>Continuar</button><button onclick="document.getElementById('file').click()">Abrir sessão</button></div></article><p id="status" role="status"></p></section>
 <section id="session" hidden><progress`,
  )
  .replace(
    '</main>',
    `<div class="line" style="margin-top:20px"><button id="change">Trocar sessão</button><button id="remove" style="background:#38263c">Remover do aparelho</button></div></section></main>`,
  )
const output =
  body +
  '<script>\nfunction review(pack){\n' +
  logic.split('</script>')[0] +
  '}\n' +
  read('mobile/open.js', 'utf8') +
  '\n</script></body></html>'
write(dir + 'index.html', output)
copy('mobile/manifest.webmanifest', dir + 'manifest.webmanifest')
const key = createHash('sha256')
  .update(output)
  .update(read(dir + 'manifest.webmanifest'))
  .digest('hex')
  .slice(0, 12)
write(dir + 'worker.js', read('mobile/worker.js', 'utf8').replace('__BUILD__', key))
for (const [size, src] of [
  [192, 'android/mipmap-xxxhdpi/ic_launcher.png'],
  [512, 'icon.png'],
]) {
  const path = 'src-tauri/icons/' + src
  if (read(path).readUInt32BE(16) !== size) throw Error('Confira as dimensões de ' + src)
  copy(path, dir + size + '.png')
}
