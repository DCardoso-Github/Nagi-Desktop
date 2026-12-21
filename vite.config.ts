import { copyFileSync, mkdirSync } from 'node:fs'
const ocr = 'public/ocr'
mkdirSync(ocr, { recursive: true })
for (const lang of ['jpn', 'jpn_vert']) {
  const file = lang + '.traineddata.gz'
  copyFileSync('node_modules/@tesseract.js-data/' + lang + '/4.0.0_best_int/' + file, ocr + '/' + file)
}
copyFileSync('node_modules/tesseract.js/dist/worker.min.js', ocr + '/worker.js')
copyFileSync('node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', ocr + '/core.js')
import { defineConfig } from 'vite'
export default defineConfig({
  server: { watch: { ignored: ['**/Motores/**','**/release/**','**/Baralhos/**','**/src-tauri/**', '**/.tools/**', '**/.test-output/**'] } },
  clearScreen: false,
  esbuild: { jsx: 'automatic' },
})
