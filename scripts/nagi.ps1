param(
  [ValidateSet("dev", "check", "release")] [string] $Mode = "dev"
)
$ErrorActionPreference = "Stop"
$env:CARGO_BUILD_JOBS = "5"
$base = Split-Path $PSScriptRoot -Parent
Push-Location $base
try {
  & "$PSScriptRoot\prepare-rwkv.ps1"
  if (Test-Path -LiteralPath "$base\.tools\cargo\bin\cargo.exe") {
    $env:CARGO_HOME = "$base\.tools\cargo"
    $env:RUSTUP_HOME = "$base\.tools\rustup"
    $env:Path = "$env:CARGO_HOME\bin;$env:Path"
  }
  $env:CARGO_NET_GIT_FETCH_WITH_CLI = "true"
  function Invoke-NagiTool {
    param([string] $Tool, [string[]] $Arguments)
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) {throw "$Tool falhou com código $LASTEXITCODE."}
  }
  if (!(Test-Path -LiteralPath "node_modules\.bin\vite.cmd")) {
    Invoke-NagiTool npm.cmd @("ci","--no-audit","--no-fund")
  }
  if ($Mode -eq "dev") {
    Invoke-NagiTool npm.cmd @("run","tauri","--","dev")
  } else {
    Invoke-NagiTool npm.cmd @("test")
    Invoke-NagiTool node.exe @("scripts/build-mobile.mjs")
    Invoke-NagiTool cargo @("test","--manifest-path","src-tauri/Cargo.toml","--lib")
    Invoke-NagiTool npm.cmd @("run","build")
    if ($Mode -eq "release") {
      Invoke-NagiTool cargo @("build","--manifest-path","src-tauri/Cargo.toml","--release","--features","tauri/custom-protocol")
      $destination = Join-Path $base 'Nagi.exe'
      if (Get-Process -Name Nagi -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $destination }) {
        $version = (Get-Content -Raw -LiteralPath "$base\package.json" | ConvertFrom-Json).version
        $destination = Join-Path $base "Nagi-$version.exe"
      }
      Copy-Item -LiteralPath "$base\src-tauri\target\release\nagi.exe" -Destination $destination -Force
      Get-FileHash -LiteralPath $destination
    }
  }
} finally {
  Pop-Location
}
