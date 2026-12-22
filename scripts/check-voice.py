"""Smoke-test the same local engine and Japanese dictionary as Nagi."""
from pathlib import Path
import json, hashlib, subprocess, sys, tempfile
from urllib.request import urlopen

with tempfile.TemporaryDirectory() as dest:
    assets = json.loads(Path('src-tauri/src/components.json').read_text('utf8'))
    for item in assets['voicevox']:
        data = urlopen(item['url'], timeout=120).read()
        sha = hashlib.sha256(data).hexdigest()
        print("NAGI_VOICE", item['file'], sha, flush=True)
        if item['sha'] and sha != item['sha']:
            raise ValueError('Download divergente')
        file = Path(dest, item['file'])
        file.write_bytes(data)
        if file.suffix != '.vvm':
            subprocess.run(['tar.exe','-xf',str(file),'-C',dest], check=True)
    for speaker in [2,3]:
        wav = subprocess.check_output([sys.executable, '-I', '-B','src-tauri/src/voicevox.py',dest,str(speaker)],
                                      input='日本語の練習です。'.encode('utf8'))
        assert wav[:4] == b'RIFF' and wav[8:12] == b'WAVE' and len(wav) > 10000
        print('NAGI_TTS', speaker, len(wav))
