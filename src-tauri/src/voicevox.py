"""Single local VOICEVOX utterance. Receives UTF-8 on stdin and returns WAV on stdout."""
import ctypes as c
import os
import sys
from pathlib import Path

root = Path(sys.argv[1])
core = next(root.rglob('voicevox_core.dll'))
ort = next(root.rglob('voicevox_onnxruntime*.dll'))
dic = next(root.rglob('sys.dic')).parent
paths = [os.add_dll_directory(str(p)) for p in {ort.parent, core.parent}]
v = c.CDLL(str(core))

class Load(c.Structure):
    _fields_ = [('filename', c.c_char_p)]
class Init(c.Structure):
    _fields_ = [('mode', c.c_int32), ('threads', c.c_uint16)]
class Model(c.Structure):
    _fields_ = [('existing', c.c_int32)]
class Tts(c.Structure):
    _fields_ = [('upspeak', c.c_bool)]

def call(name, *args):
    code = getattr(v, 'voicevox_'+name)(*args)
    if code:
        raise RuntimeError(f'{name} ({code})')

def default(name, cls):
    fn = getattr(v, 'voicevox_make_default_'+name+'_options')
    fn.restype = cls
    return fn()

def encode(path):
    return str(path).encode('utf8')

runtime, jtalk, synth, model, wave = [c.c_void_p() for _ in range(5)]
size = c.c_size_t()
text = sys.stdin.buffer.read().decode('utf8').strip()
style = int(sys.argv[2])
call('onnxruntime_load_once', Load(encode(ort)), c.byref(runtime))
call('open_jtalk_rc_new', encode(dic), c.byref(jtalk))
options = default('initialize', Init)
options.threads = 3
call('synthesizer_new', runtime, jtalk, options, c.byref(synth))
v.voicevox_open_jtalk_rc_delete(jtalk)
call('voice_model_file_open', encode(root / '0.vvm'), c.byref(model))
call('synthesizer_load_voice_model', synth, model, default('load_voice_model', Model))
v.voicevox_voice_model_file_delete(model)
call('synthesizer_tts', synth, text.encode('utf8'), c.c_uint32(style), default('tts', Tts), c.byref(size), c.byref(wave))
sys.stdout.buffer.write(c.string_at(wave, size.value))
v.voicevox_bytes_free(wave)
v.voicevox_synthesizer_delete(synth)
