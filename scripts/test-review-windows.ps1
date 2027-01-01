# Windows only. Requires the built frontend, Rust, Node with node:sqlite and WebView2.
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$keys = @('NAGI_TEST_HOME', 'NAGI_TEST_HIDDEN', 'TAURI_CONFIG', 'WEBVIEW2_USER_DATA_FOLDER', 'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS')
$old = @{}
foreach ($key in $keys) { $old[$key] = [Environment]::GetEnvironmentVariable($key, 'Process') }
$client = $null
try {
    if (!(Test-Path -LiteralPath 'dist/index.html')) { throw 'Execute npm run build primeiro.' }
    $env:TAURI_CONFIG = '{"identifier":"local.nagi.immersao.studytest","productName":"Nagi Revisao Teste"}'
    cargo build --locked --offline --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol
    if ($LASTEXITCODE) { throw 'O aplicativo de teste não foi compilado.' }
    $folder = Join-Path (Get-Location) ('.tools/review-webview-' + [guid]::NewGuid().ToString())
    $env:NAGI_TEST_HOME = (New-Item -ItemType Directory -Path $folder).FullName
    $env:NAGI_TEST_HIDDEN = '1'
    $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $folder 'webview'
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=0 --remote-debugging-address=127.0.0.1'
    $client = Start-Process -FilePath (Resolve-Path 'src-tauri/target/debug/nagi.exe').Path -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $folder 'start.log')
    node scripts/test-review-windows.mjs
    if ($LASTEXITCODE) { throw "Falha no teste com perfil temporário em $folder." }
} finally {
    if ($null -ne $client -and !$client.HasExited) { Stop-Process -InputObject $client }
    foreach ($key in $keys) { [Environment]::SetEnvironmentVariable($key, $old[$key], 'Process') }
    Pop-Location
}
