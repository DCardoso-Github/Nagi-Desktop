"""Stage private runtimes. Never copy the user's books, databases, profiles or mpv settings."""
from pathlib import Path
import shutil, subprocess, json, hashlib, sys, os, argparse, zipfile

project = Path(__file__).resolve().parents[1]
root = project / "Motores"

def binary(name):
    exe = shutil.which(name)
    if not exe:
        raise SystemExit("Build dependency unavailable: "+name)
    return Path(exe).resolve()

def copy(src, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if src.resolve()!=dest.resolve():
        shutil.copy2(src, dest)

def digest(file):
    with file.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def manifest(base):
    path = base/'manifest.json'
    files = {p.relative_to(base).as_posix():digest(p) for p in sorted(base.rglob('*')) if p.is_file() and p!=path and 'asr_jobs' not in p.parts and '__pycache__' not in p.parts}
    path.write_text(json.dumps(files, indent=2)+'\n', encoding='utf8')
    print(base.name,len(files),'files',sum((base/p).stat().st_size for p in files)//1048576,'MiB')

def core():
    dest=root/'Core'
    mpv=binary('mpv.exe')
    seven=Path(os.environ.get('NAGI_7ZIP',Path.home()/'scoop/apps/7zip/current'))
    if not (seven/'7z.dll').exists():
        seven=binary('7z.exe').parent
    ff=binary('ffmpeg.exe')
    for file in [mpv,ff,binary('ffprobe.exe'),seven/'7z.exe',seven/'7z.dll',project/'.tools/rwkv-model/sm113_weights.int8.bin']:
        copy(file,dest/file.name)
    for name in ('Anime4K_Restore_CNN_Soft_VL','Anime4K_Upscale_CNN_x2_VL','FSRCNNX_x2_8-0-4-1_LineArt','adaptive-sharpen'):
        path=Path('shaders')/(name+'.glsl')
        copy(mpv.parent/path,dest/path)
    vendor=project/'src-tauri/vendor'
    notices=dest/'Avisos'
    for src,name in [(seven/'License.txt','7zip.txt'),(ff.parent.parent/'LICENSE','ffmpeg.txt'),(vendor/'fsrs/LICENSE','fsrs.txt'),(project/'docs/componentes.md','componentes.md'),(vendor/'FUSHI-LICENSE','FUSHI-LICENSE'),(vendor/'ADDITIONAL_TERMS.md','ADDITIONAL_TERMS.md'),(vendor/'fushi_rwkv/UPSTREAM.md','UPSTREAM.md')]:
        copy(src,notices/name)
    for exe,params in [('ffprobe',['-version']),('ffmpeg',['-version']),('mpv',['--no-config','--version']),('7z',['i'])]:
        result=subprocess.run([dest/(exe+'.exe'),*params],capture_output=True,check=True,env={**os.environ,'PATH':str(Path(os.environ['WINDIR'])/'System32')})
        (notices/(exe+'-build.txt')).write_bytes(result.stdout)
    manifest(dest)

def private_python(source,dest):
    # Package the standard library and native modules. Exclude user/site setup and virtualenv launchers.
    cfg=dict(line.split(' = ',1) for line in (source/'pyvenv.cfg').read_text().splitlines() if ' = ' in line)
    home=Path(cfg['home'])
    version='python'+''.join(cfg['version'].split('.')[:2])
    bin=dest/'Scripts'
    for lib in [version+'.dll','python3.dll','vcruntime140.dll','vcruntime140_1.dll','python.exe','LICENSE.txt']:
        copy(home/lib,bin/lib)
    for lib in (home/'DLLs').iterdir():
        if lib.suffix in ['.pyd','.dll'] and not lib.name.startswith(('_test','_tkinter','tk8','tcl8')):
            copy(lib,bin/lib.name)
    with zipfile.ZipFile(bin/(version+'.zip'),'w',zipfile.ZIP_DEFLATED) as archive:
        for lib in sorted((home/'Lib').rglob('*.py')):
            rel=lib.relative_to(home/'Lib')
            if rel.parts[0] not in ('site-packages','ensurepip','venv','idlelib','test','tkinter'):
                archive.write(lib,rel)
    (bin/(version+'._pth')).write_text(version+'.zip\n.\n../Lib/site-packages\n',encoding='ascii')
    packages=source/'Lib/site-packages'
    for p in sorted(packages.rglob('*')):
        rel=p.relative_to(packages)
        if p.is_file() and rel.parts[0].split('-')[0].split('.')[0].lower() in ('pillow','pil','numpy','onnxruntime','onnxruntime_gpu','flatbuffers','google','protobuf','packaging','nvidia') and '__pycache__' not in rel.parts and p.suffix not in ('.pyc','.pth') and p.name!='direct_url.json':
            copy(p,dest/'Lib/site-packages'/rel)
    check='import numpy,onnxruntime,PIL.Image,sys;print(sys.executable,onnxruntime.get_available_providers());assert all(x.startswith(sys.argv[1]) for x in sys.path)'
    subprocess.run([bin/'python.exe','-I','-B','-c',check,str(dest)],check=True,env={**os.environ,'PATH':str(Path(os.environ['WINDIR'])/'System32')})

def manga():
    dest=root/'Manga'
    source=Path(os.environ.get('NAGI_MANGA_MODELS',Path(os.environ['LOCALAPPDATA'])/'local.nagi.immersao/manga'))
    for name in ('detector.onnx','model.onnx','vocab.json'):
        copy(source/name,dest/name)
    private_python(source/'runtime',dest/'runtime')
    manifest(dest)

def speech():
    source=Path(os.environ.get('NAGI_VOICE_MODELS',Path(os.environ['LOCALAPPDATA'])/'local.nagi.immersao'))
    for p in (source/'speech').iterdir():
        if p.is_file() and (p.suffix=='.dll' or p.name in ('ggml-base.bin','whisper-cli.exe','LICENSE')):
            copy(p,root/'speech'/p.name)
    manifest(root/'speech')
    for rel in ('fushi-subs','data/asr_models/reazonspeech-k2-v2','data/asr_runtime/onnxruntime-1.22.0-win-x64'):
        # Never include asr_jobs (cached transcripts) or application state.
        for p in (source/'fushi-subs'/rel).iterdir():
            if p.is_file() and (p.suffix in ('.dll','.onnx','.txt') or p.name in ('fushi-subs.exe','LICENSE','README.md','greedy-int8.onnx.meta.json')):
                copy(p,root/'fushi-subs'/rel/p.name)
    manifest(root/'fushi-subs')

def stage():
    build=project/'.tools/installer-resources'
    if build.resolve() != project/'.tools/installer-resources':
        raise ValueError('Invalid staging path')
    if build.exists(): shutil.rmtree(build)
    for name in ('Core','Manga','speech','fushi-subs'):
        original=root/name
        manifest_file=original/'manifest.json'
        files=json.loads(manifest_file.read_text())
        for key,value in files.items():
            rel=Path(key)
            if rel.is_absolute() or '..' in rel.parts or 'asr_jobs' in rel.parts or rel.suffix in ('.sqlite','.srt','.apkg','.log'):
                raise ValueError(key)
            if digest(original/rel)!=value: raise ValueError('Arquivo alterado: '+key)
            copy(original/rel,build/name/rel)
        copy(manifest_file,build/name/'manifest.json')

def extra():
    base=project/'release/Nagi-IA/Motores'
    for engine in ('SubThx','Alinhamento'):
        for file in (root/engine).rglob('*'):
            if file.is_file() and (file.parent==root/engine or file.relative_to(root/engine).parts[0]=='models'):
                copy(file,base/file.relative_to(root))
        manifest(base/engine)
    copy(root/'CUDA/detector.onnx',base/'CUDA/detector.onnx')
    private_python(root/'CUDA/runtime',base/'CUDA/runtime')
    manifest(base/'CUDA')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--stage',action='store_true')
    parser.add_argument('--extra',action='store_true')
    args=parser.parse_args()
    if args.stage: stage()
    elif args.extra: extra()
    else: core();manga();speech()
