// Build from this checkout. No GitHub account, release or CI artifact is needed.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, delimiter } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const { version } = read('package.json')
const mode = process.argv[2] ?? 'check'
const env = process.env
const app = join(env.USERPROFILE ?? '', 'AppData', 'Local', 'Nagi')
const core = resolve('Motores/Core')
const source = resolve(env.NAGI_CORE || join(app, 'Motores', 'Core'))
const tools = resolve('.tools')
const cargoBin = join(env.CARGO_HOME || join(env.USERPROFILE ?? '', '.cargo'), 'bin')
env.PATH = [dirname(process.execPath), cargoBin, core, env.PATH].join(delimiter)
env.CARGO_HOME = join(tools, 'cargo-cache')
env.CARGO_BUILD_JOBS ??= '5'
env.CARGO_PROFILE_TEST_DEBUG = '0'
const vswhere = join(env['ProgramFiles(x86)'] ?? '', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
const vs = () => existsSync(vswhere) && spawnSync(vswhere, [
  '-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
  '-property', 'installationPath',
], { encoding: 'utf8' }).stdout?.trim()
const hasRust = () => /host: x86_64-pc-windows-msvc/.test(
  spawnSync('rustc.exe', ['-vV'], { encoding: 'utf8' }).stdout ?? '')

function run(program, ...args) {
  const result = spawnSync(program, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(program + ' terminou com código ' + result.status)
}
function stage(message) {
  console.log('\nNagi ' + version + ' · ' + message)
  writeFileSync(join(tools, 'windows-local.log'), new Date().toISOString() + ' ' + message + '\n', { flag: 'a' })
}
function nativeClient() {
  if (env.NAGI_GOOGLE_CLIENT_SECRET) return
  const file = join(dirname(app), 'local.nagi.immersao.dev', 'oauth-client.json')
  if (!existsSync(file)) return
  const client = read(file).installed
  if (client?.client_id?.endsWith('.apps.googleusercontent.com') && client.client_secret?.trim()) {
    env.NAGI_GOOGLE_CLIENT_ID = client.client_id
    env.NAGI_GOOGLE_CLIENT_SECRET = client.client_secret.trim()
  }
}
async function sha(path) {
  const hash = createHash('sha256')
  for await (const part of createReadStream(path)) hash.update(part)
  return hash.digest('hex')
}
async function resources() {
  const manifest = 'scripts/core-manifest.json'
  const expected = read(manifest)
  for (const [name, digest] of Object.entries(expected)) {
    if (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(name) || name.split('/').includes('..')) throw Error(name)
    const dest = join(core, name)
    if (!existsSync(dest)) {
      const file = join(source, name)
      if (await sha(file) !== digest) throw Error('Recurso incompatível em ' + file)
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(file, dest)
    }
    if (await sha(dest) !== digest) throw Error('Recurso local incompatível em ' + dest)
  }
  copyFileSync(manifest, join(core, 'manifest.json'))
  const model = 'sm113_weights.int8.bin'
  mkdirSync(join(tools, 'rwkv-model'), { recursive: true })
  copyFileSync(join(core, model), join(tools, 'rwkv-model', model))
  stage(Object.keys(expected).length + ' recursos locais verificados')
}
async function main() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Este comando requer Windows x64.')
  if (!['check', 'resources', 'reuse', 'setup', 'build', 'dev'].includes(mode)) throw Error('Modo desconhecido.')
  if (mode === 'reuse') {
    const local = env.LOCALAPPDATA
    if (!local) throw Error('Não foi possível localizar o perfil do Windows.')
    const python = join(local, 'local.nagi.immersao', 'componentes-022/runtime/Scripts/python.exe')
    if (!existsSync(python)) throw Error('O ambiente Python da Nagi instalada não foi encontrado.')
    stage('Conferindo os recursos dos perfis locais')
    return run(python, '-I', '-B', '-u', resolve('scripts/reuse-resources.py'), local)
  }
  if (version !== read('src-tauri/tauri.conf.json').version ||
    !readFileSync('src-tauri/Cargo.toml', 'utf8').startsWith('[package]') ||
    readFileSync('src-tauri/Cargo.toml', 'utf8').match(/^version\s*=\s*"([^"]+)"/m)?.[1] !== version)
    throw Error('As versões de Node, Rust e Tauri não coincidem.')
  stage('Node ' + process.version + ' · C++ ' + (vs() || 'ausente') +
    ' · Rust MSVC ' + (hasRust() ? 'disponível' : 'ausente'))
  if (mode === 'check') return
  await resources()
  if (mode === 'resources') return
  if (mode === 'setup') {
    const install = (id, options) => run('winget.exe', 'install', '--exact', '--source', 'winget',
      '--id', id, '--override', options)
    if (!vs()) {
      stage('Instalando as ferramentas C++ e o SDK do Windows')
      install('Microsoft.VisualStudio.2022.BuildTools',
        '--passive --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended')
    }
    if (!hasRust() && !existsSync(join(cargoBin, 'rustup.exe'))) {
      stage('Instalando Rust para Windows x64')
      const cache = env.CARGO_HOME
      env.CARGO_HOME = dirname(cargoBin)
      try { install('Rustlang.Rustup', '-y --profile minimal --default-toolchain stable-x86_64-pc-windows-msvc') }
      finally { env.CARGO_HOME = cache }
    }
    if (!hasRust()) {
      env.RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-msvc'
      run('rustup.exe', 'toolchain', 'install', env.RUSTUP_TOOLCHAIN, '--profile', 'minimal')
    }
  }
  if (!vs() || !hasRust()) throw Error('Faltam ferramentas nativas. Execute node scripts/windows-local.mjs setup.')
  mkdirSync(env.CARGO_HOME, { recursive: true })
  const cargoArgs = ['--locked', '--manifest-path', 'src-tauri/Cargo.toml']
  if (mode === 'setup') {
    stage('Preparando o cache local do Cargo')
    run('cargo.exe', 'fetch', ...cargoArgs, '--target', 'x86_64-pc-windows-msvc')
  }
  const cli = 'node_modules/@tauri-apps/cli/tauri.js'
  if (!existsSync(cli)) throw Error('Execute npm ci na raiz do projeto.')
  const config = 'src-tauri/tauri.local.conf.json'
  env.VITE_NAGI_LOCAL = '1'
  if (mode === 'dev') {
    nativeClient()
    return run(process.execPath, cli, 'dev', '--config', config)
  }
  stage('Testando a interface')
  run(process.execPath, 'node_modules/vitest/vitest.mjs', 'run')
  stage('Compilando o executável local')
  nativeClient()
  run(process.execPath, cli, 'build', '--ci', '--no-bundle', '--config', config, '--', '--locked')
  const file = resolve('src-tauri/target/release/nagi.exe')
  if (!statSync(file).isFile()) throw Error('Executável não encontrado.')
  const dest = resolve('Nagi.exe')
  const pending = join(tools, 'Nagi.next.exe')
  copyFileSync(file, pending)
  const digest = await sha(file)
  if (await sha(pending) !== digest) throw Error('A cópia do executável falhou.')
  try {
    renameSync(pending, dest)
  } catch (err) {
    if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err
    throw Error('Feche a Nagi local e execute npm run local:build novamente. A versão anterior foi preservada.')
  }
  stage('Executável pronto em ' + dest + ' · SHA-256 ' + digest)
}
mkdirSync(tools, { recursive: true })
main().catch(e => { stage('Falha · ' + e.message); process.exitCode = 1 })
