# Windows only. Requires the built frontend, Rust, Node with node:sqlite and WebView2.
param(
    [switch]$Benchmark,
    [switch]$Production,
    [ValidateSet(20000, 40000)][int]$CardCount = 20000
)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$keys = @('NAGI_BENCH_ORIGIN', 'NAGI_TEST_HOME', 'NAGI_TEST_HIDDEN', 'TAURI_CONFIG', 'WEBVIEW2_USER_DATA_FOLDER', 'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS')
$old = @{}
foreach ($key in $keys) { $old[$key] = [Environment]::GetEnvironmentVariable($key, 'Process') }
$client = $null
$pointer = $null
try {
    if (!(Test-Path -LiteralPath 'dist/index.html')) { throw 'Execute npm run build primeiro.' }
    $run = [guid]::NewGuid().ToString()
    $folder = Join-Path (Get-Location) ('.tools/review-webview-' + $run)
    $env:NAGI_TEST_HOME = (New-Item -ItemType Directory -Path $folder).FullName
    $env:NAGI_TEST_HIDDEN = '1'
    if ($Production) {
        # Release builds ignore NAGI_TEST_HOME. Give this run its own Tauri
        # identifier and the same profile pointer used for a relocated library.
        $id = "local.nagi.immersao.test-$run"
        $config = Get-Content src-tauri/tauri.conf.json -Encoding utf8 -Raw | ConvertFrom-Json
        $config.app.windows[0] | Add-Member -MemberType NoteProperty -Name visible -Value $false -Force
        $env:TAURI_CONFIG = @{identifier=$id;app=@{windows=$config.app.windows}} | ConvertTo-Json -Depth 10 -Compress
        $target = '.tools/review-build'
        cargo build --release --locked --offline --target-dir $target --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol --bin nagi
        if ($LASTEXITCODE) { throw 'Falha na compilação de produção.' }
        $exe = (Resolve-Path "$target/release/nagi.exe").Path
        if (![Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($exe)).Contains($id)) {
            throw 'Identificador do teste ausente. Execução cancelada.'
        }
        $name = 'sm113_weights.int8.bin'
        $model = Join-Path 'Motores/Core' $name
        $manifest = Get-Content scripts/core-manifest.json -Raw | ConvertFrom-Json
        if ((Get-FileHash -LiteralPath $model).Hash -ne $manifest.$name) { throw 'Modelo sm113 divergente.' }
        $core = New-Item -ItemType Directory -Force -Path "$target/release/Motores/Core"
        Copy-Item -LiteralPath $model -Destination $core.FullName -Force
        foreach ($db in 'study.sqlite','lexicon.sqlite') {
            [IO.File]::Open((Join-Path $folder $db), [IO.FileMode]::CreateNew).Close()
        }
        $local = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) $id
        $null = New-Item -ItemType Directory -Path $local
        $pointer = Join-Path $local 'nagi-profile.json'
        [IO.File]::WriteAllText($pointer, (ConvertTo-Json -InputObject $folder -Compress))
    } else {
        $env:TAURI_CONFIG = '{"identifier":"local.nagi.immersao.studytest","productName":"Nagi Revisao Teste"}'
        cargo build --config "profile.dev.package.fushi_rwkv.opt-level=2" --locked --offline --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol
        if ($LASTEXITCODE) { throw 'O aplicativo de teste não foi compilado.' }
        $exe = (Resolve-Path 'src-tauri/target/debug/nagi.exe').Path
    }
    Write-Host "Perfil de teste em $folder"
    $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=0 --remote-debugging-address=127.0.0.1'
    $cases = if ($Benchmark) { 'seed','cold','warm' } else { 'review' }
    foreach ($case in $cases) {
        $view = if ($Benchmark) { "webview-$case" } else { 'webview' }
        $env:WEBVIEW2_USER_DATA_FOLDER = Join-Path $folder $view
        $env:NAGI_BENCH_ORIGIN = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $client = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $folder "$case.log")
        if ($Benchmark) { node scripts/test-review-windows.mjs $case $CardCount }
        else { node scripts/test-review-windows.mjs }
        if ($LASTEXITCODE) { throw "Falha no teste com perfil temporário em $folder." }
        if (!$client.HasExited) { Stop-Process -InputObject $client }
        $client.WaitForExit()
    }
} finally {
    if ($null -ne $client -and !$client.HasExited) { Stop-Process -InputObject $client }
    foreach ($key in $keys) { [Environment]::SetEnvironmentVariable($key, $old[$key], 'Process') }
    Pop-Location
    if ($pointer -and (Test-Path -LiteralPath $pointer)) {
        Remove-Item -LiteralPath $pointer
        # Leave any unexpected files untouched.
        if (!(Get-ChildItem -LiteralPath $local -Force)) { [IO.Directory]::Delete($local) }
    }
}
