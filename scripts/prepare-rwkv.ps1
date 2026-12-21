# Executado a partir da raiz por nagi.ps1. Os downloads sao exclusivos do build.
$ErrorActionPreference = 'Stop'
$assets = '.tools/rwkv-model'
$weights = "$assets/sm113_weights.int8.bin"
$sha = '87bce8dbb48a11dd599646547d241b39b6c881a8f7702aacd6284f6a9d1ecc54'

if (!(Test-Path -LiteralPath $weights)) {
    if (!(Test-Path -LiteralPath $assets)) { New-Item -Path $assets -ItemType Directory | Out-Null }
    $url = 'https://raw.githubusercontent.com/JSchoreels/anki/6cb164606984c14432ef5e9befdedd6cc070f539/qt/aqt/rwkv_inference/sm113/weights.int8.bin'
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $weights
}
if ((Get-FileHash -LiteralPath $weights -Algorithm SHA256).Hash -ne $sha) {
    throw "A verificacao do arquivo $weights falhou."
}
$dir = 'Motores/Core'
New-Item -Force -Path $dir -ItemType Directory | Out-Null
Copy-Item -LiteralPath $weights -Destination $dir -Force
