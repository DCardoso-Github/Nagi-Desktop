// Audit the same relative paths that would be eligible for git add, plus
// index-only entries. No collection files or environment values are printed.
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const paths = new Set(
  git('ls-files', '--cached', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean),
)
const dirty = new Set(
  git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean),
)
const errors = []
const forbidden =
  /(^|\/)(node_modules|target|\.tools|\.test-output|dist|release|Nagi-Sync|drive-cache|Motores|\.gradle|__pycache__)(\/|$)|(^|\/)(\.env(?:\..*)?|cloud-local\.json|oauth-client\.json|drive-account\.dat|local\.properties|signing\.txt|credentials\.json|id_rsa|Thumbs\.db|\.DS_Store)$|\.(?:nagi|apkg|zip|sqlite(?:3)?(?:-.*)?|db(?:-wal|-shm)?|part|tmp|bak|log|dmp|exe|pdb|pem|pfx|jks|keystore|apk|aab|idsig|tsbuildinfo)$/i
const secret =
  /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[a-zA-Z0-9_]{70,}|AIza[0-9A-Za-z_-]{35}|AKIA[0-9A-Z]{16}/
const audit = (name, bytes) => {
  if (bytes.includes(0)) return
  if (secret.test(bytes.toString('utf8'))) errors.push('Possível credencial em ' + name)
}
let total = 0
for (const file of paths) {
  if (forbidden.test(file)) errors.push('Dado local ou artefato em ' + file)
  if (!existsSync(file)) continue
  if (lstatSync(file).isSymbolicLink()) {
    errors.push('Link simbólico em ' + file)
    continue
  }
  const st = statSync(file)
  if (!st.isFile()) continue
  total += st.size
  if (st.size > 50 * 1024 * 1024) {
    errors.push('Mais de 50 MiB em ' + file)
    continue
  }
  audit(file, readFileSync(file))
}
for (const file of dirty) {
  const bytes = Number(git('cat-file', '-s', ':' + file))
  if (bytes > 50 * 1024 * 1024) {
    errors.push('Arquivo grande no índice em ' + file)
    continue
  }
  audit(file, execFileSync('git', ['show', ':' + file], { maxBuffer: 64 * 1024 * 1024 }))
}
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const version = json('package.json').version
const lock = json('package-lock.json')
const rust = readFileSync('src-tauri/Cargo.toml', 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1]
if (
  !version ||
  [lock.version, lock.packages[''].version, json('src-tauri/tauri.conf.json').version, rust].some(
    (v) => v !== version,
  )
)
  errors.push('Confira as versões do pacote, lockfile, Rust e Tauri.')
console.log(
  'Nagi ' + version + ' · ' + paths.size + ' caminhos · ' + (total / 1048576).toFixed(1) + ' MiB',
)
for (const error of errors) console.error(error)
if (errors.length) process.exitCode = 1
else console.log('Versões alinhadas. Nenhum resíduo ou credencial reconhecido na seleção do Git.')
