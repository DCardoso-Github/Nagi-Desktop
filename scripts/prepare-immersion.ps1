# Preparacao opcional dos modelos locais do Nagi em Windows x64.
param([switch]$Check)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Join-Path $env:LOCALAPPDATA 'local.nagi.immersao'
$m = "$root\manga"
$py = "$m\runtime\Scripts\python.exe"
$sub = "$root\fushi-subs"
$exe = "$sub\fushi-subs\fushi-subs.exe"
$ort = "$sub\data\asr_runtime\onnxruntime-1.22.0-win-x64\onnxruntime.dll"
$assets = "$sub\data\asr_models\reazonspeech-k2-v2"
$files = @{
    'decoder-epoch-99-avg-1.int8.onnx' = '8F0BFF94D38797B03B762634ED03211A8E303D06CC4603CDD0CF4199D6EB1485'
    'encoder-epoch-99-avg-1.int8.onnx' = '2C7BD08A8A99F9DDD0D9E458456577B1F6279214E51426F114F9ECED44C54E1D'
    'joiner-epoch-99-avg-1.int8.onnx' = '49CC7EA1D3D35A40A27442DB5E89996DA64BF0E683A903DCE76E99E57A12E4DE'
    'silero_vad.onnx' = '9E2449E1087496D8D4CABA907F23E0BD3F78D91FA552479BB9C23AC09CBB1FD6'
    'tokens.txt' = '2C3AC659818A48A0C04010E0593BBC4D7C8A24A054340B01131499C05FD52DEF'
}
function Assert-NagiFile([string]$File, [string]$Hash) {
    if (!(Test-Path -LiteralPath $File -PathType Leaf) -or (Get-FileHash -LiteralPath $File).Hash -ne $Hash) {
        throw "Arquivo ausente ou diferente do esperado. Confira $File"
    }
}
Get-Command ffmpeg.exe,ffprobe.exe -ErrorAction Stop | Out-Null
if (!$Check) {
    New-Item -ItemType Directory -Path $m -Force | Out-Null
    if (!(Test-Path -LiteralPath $py)) {
        python -m venv "$m\runtime"
        if ($LASTEXITCODE -ne 0) {throw 'Confira a instalacao do Python x64.'}
    }
    & $py -m pip install --disable-pip-version-check --only-binary=:all: 'onnxruntime==1.32.0' 'pillow==13.0.0' 'numpy==2.5.5'
    if ($LASTEXITCODE -ne 0) {throw 'Falha ao preparar o OCR.'}
}
& $py -I -c "import PIL, numpy, onnxruntime; print('OCR local', PIL.__version__, numpy.__version__, onnxruntime.__version__)"
if ($LASTEXITCODE -ne 0) {throw 'O ambiente do OCR nao esta pronto.'}

$charspot="https://huggingface.co/muscgab/manga-ocr-charspot-small/resolve/72ca29202673880ca9c67b1c02c107535be4472b"
function Get-NagiModel([string]$Name,[string]$Url,[string]$Hash) {
    $output=Join-Path $m $Name
    if (!$Check -and !(Test-Path -LiteralPath $output)) {
        curl.exe --silent --show-error --fail --retry 2 -L $Url -o "$output.part"
        if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath "$output.part").Hash -ne $Hash) {throw "Falha ao baixar $Name"}
        Move-Item -LiteralPath "$output.part" -Destination $output
    }
    Assert-NagiFile $output $Hash
}
Get-NagiModel "detector.onnx" "https://huggingface.co/ogkalu/comic-text-and-bubble-detector/resolve/16e8a622f91fabc6b5b65c96d32d1183f8843546/detector-v4-s_int8.onnx" "5fe9e4f576e49d4e7e8b0e029d6d3cdc252abd4694113e1cae120e62c931ea79"
Get-NagiModel "model.onnx" "$charspot/model.onnx" "05fb79760f8e3dbc989b61f23a34c46b511818a2166573ce7e41d994f4403843"
Get-NagiModel "vocab.json" "$charspot/vocab.json" "9f72fc7852b1432bcb61b3b94b2e4cd8abef52b01e9051550a6a3070e2b314d5"


if (!$Check -and !(Test-Path -LiteralPath $exe)) {
    $tools = Join-Path (Split-Path $PSScriptRoot -Parent) '.tools'
    New-Item -ItemType Directory -Path $tools -Force | Out-Null
    $archive = "$tools\fushi-subs-0.1.1-windows-x64.zip"
    if (!(Test-Path -LiteralPath $archive)) {
        Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/hajisensai/fushi-subtitles/releases/download/v0.1.1/fushi-subs-0.1.1-windows-x64.zip' -OutFile $archive
    }
    Assert-NagiFile $archive 'ad78286920150304d27817d52480637f6eb6e333287b8a0ae6c5f87bc4754349'
    Expand-Archive -LiteralPath $archive -DestinationPath $sub
}
Assert-NagiFile $exe '3C476396A34467EF9FA856F8893197942643B099B24B623C39E57A07C835534F'
if (!$Check) {
    $original = @{}
    foreach ($key in 'ASR_DATA_DIR','ASR_ONNXRUNTIME_LIB','ASR_MODELS_MANIFEST','ASR_SERVER') {
        $original[$key] = [Environment]::GetEnvironmentVariable($key)
        [Environment]::SetEnvironmentVariable($key, $null)
    }
    try {
        $env:ASR_DATA_DIR = "$sub\data"
        if (!(Test-Path -LiteralPath $ort)) {
            & $exe doctor
            if ($LASTEXITCODE -ne 0) {throw 'Confira as dependencias do Fushi Subtitles.'}
        }
        $env:ASR_ONNXRUNTIME_LIB = $ort
        if ($files.Keys | Where-Object { !(Test-Path -LiteralPath "$assets\$_") }) {
            & $exe models pull -l ja
            if ($LASTEXITCODE -ne 0) {throw 'Falha ao preparar o reconhecimento japones.'}
        }
    } finally {
        foreach ($key in $original.Keys) { [Environment]::SetEnvironmentVariable($key, $original[$key]) }
    }
}
Assert-NagiFile $ort '95366724919F4E95ECC60010912ED538AD9804B6683FBD0AAD389749102834B9'
foreach ($key in $files.Keys) { Assert-NagiFile "$assets\$key" $files[$key] }
Write-Output 'Modelos de manga e narracao verificados.'
