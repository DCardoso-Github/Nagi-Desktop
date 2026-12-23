param([Parameter(Mandatory=$true)][string]$CoreDirectory)
$ErrorActionPreference='Stop'
$source=(Resolve-Path -LiteralPath $CoreDirectory).Path
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $dest=Join-Path (Get-Location) '.tools/installer-resources/Core'
    $null=New-Item -ItemType Directory -Force -Path $dest
    $known=Get-Content -LiteralPath 'scripts/core-manifest.json' -Raw | ConvertFrom-Json
    foreach($entry in $known.PSObject.Properties) {
        $file=Join-Path $source $entry.Name
        if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $entry.Value){throw "Arquivo incompatível: $file"}
        $target=Join-Path $dest $entry.Name
        $null=New-Item -ItemType Directory -Force -Path (Split-Path $target -Parent)
        Copy-Item -LiteralPath $file -Destination $target -Force
    }
    $extra=Get-ChildItem -LiteralPath $dest -Recurse -File | Where-Object {
        $rel=$_.FullName.Substring((Get-Item -LiteralPath $dest).FullName.Length+1).Replace('\','/')
        $rel -ne 'manifest.json' -and $rel -notin $known.PSObject.Properties.Name
    }
    if($extra){throw "A pasta de preparação contém arquivos alheios ao manifesto."}
    Copy-Item -LiteralPath 'scripts/core-manifest.json' -Destination (Join-Path $dest 'manifest.json') -Force
    $nativeGoogle=$env:NAGI_GOOGLE_CLIENT_SECRET
    if([string]::IsNullOrWhiteSpace($nativeGoogle)){throw 'Cadastro do Google Drive ausente. Instalador interrompido.'}
    $env:NAGI_GOOGLE_CLIENT_SECRET=$null
    npm.cmd ci
    if($LASTEXITCODE){throw 'Falha ao instalar dependências de desenvolvimento.'}
    $env:NAGI_GOOGLE_CLIENT_SECRET=$nativeGoogle.Trim()
    & '.\node_modules\.bin\tauri.cmd' build --bundles nsis --config src-tauri/tauri.public.conf.json
    if($LASTEXITCODE){throw 'Falha ao compilar o instalador do Windows.'}
} finally {
    if ($nativeGoogle) { $env:NAGI_GOOGLE_CLIENT_SECRET=$nativeGoogle }
    Pop-Location
}
