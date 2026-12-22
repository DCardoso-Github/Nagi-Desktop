"""Japanese speech alignment for the local Qwen3 ForcedAligner ONNX export."""
import json
import sys
import subprocess
import unicodedata
from pathlib import Path

import os
if "NAGI_ALIGNMENT_CUDA" in os.environ:
    local = Path(os.environ["NAGI_ALIGNMENT_CUDA"])
    sys.path.insert(0, str(local))
    # Python extensions use AddDllDirectory. ONNX Runtime also uses the
    # Windows loader directly, so expose package directories to this worker only.
    nv = local / "nvidia"
    cuda_bins = sorted({p.parent for p in nv.rglob("*.dll")})
    dll_dirs = [os.add_dll_directory(str(d)) for d in cuda_bins]
    if cuda_bins:
        os.environ["PATH"] = os.pathsep.join([*(str(d) for d in cuda_bins), os.environ.get("PATH", "")])

import numpy as np
import onnxruntime as ort


def mel_bank():
    # Slaney, 128 filters for the Whisper front end, 16 kHz, FFT length 400.
    step = np.log(6.4) / 27
    m = np.linspace(0, 15 + np.log(8) / step, 130)
    edges = np.where(m < 15, m * (200 / 3), 1000 * np.exp((m - 15) * step))
    ramps = edges[:, None] - np.arange(201) * 40
    d = np.diff(edges)[:, None]
    return (np.maximum(0, np.minimum(-ramps[:-2] / d[:-1], ramps[2:] / d[1:]))
            * 2 / (d[:-1] + d[1:])).astype(np.float32)


BANK = mel_bank()


def features(pcm):
    x = pcm.astype(np.float32) / 32768
    x = np.pad(x, (0, (-len(x)) % 160))
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, 200, mode='reflect'), 400)[::160][:-1]
    power = np.abs(np.fft.rfft(frames * np.hanning(401)[:-1], axis=1)) ** 2
    values = np.log10(np.maximum(BANK @ power.T, 1e-10))
    return ((np.maximum(values, values.max() - 8) + 4) / 4).astype(np.float32)[None]


def init(path, cuda=True):
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    opts.log_severity_level = 3
    providers = ['CPUExecutionProvider']
    if cuda and 'CUDAExecutionProvider' in ort.get_available_providers():
        providers.insert(0, ('CUDAExecutionProvider', {
            'arena_extend_strategy': 'kSameAsRequested',
            'cudnn_conv_algo_search': 'HEURISTIC', 'cudnn_conv_use_max_workspace': '0'}))
    engine = ort.InferenceSession(str(path / 'forced_aligner.onnx'), sess_options=opts, providers=providers)
    # Qwen byte vocabulary. Keep Japanese characters intact and ignore special
    # marker strings in books. Only this script can insert audio/timing tokens.
    vocab = json.loads((path / 'vocab.json').read_bytes())
    safe = set(range(33, 127)) | set(range(161, 173)) | set(range(174, 256))
    code = {j: chr(j) for j in safe}
    for n, j in enumerate(sorted(set(range(256)) - safe)):
        code[j] = chr(256 + n)

    def tokenize(text):
        ids = []
        for ch in unicodedata.normalize('NFKC', text):
            if unicodedata.category(ch)[0] not in 'LN':
                continue
            token = ''.join(code[b] for b in ch.encode())
            unit=[]
            while token:
                n = len(token)
                while n and token[:n] not in vocab:
                    n -= 1
                if not n:
                    raise ValueError('Invalid Qwen vocabulary')
                unit.append(vocab[token[:n]])
                token = token[n:]
            ids.append(unit)
        return ids

    return engine, tokenize


def align(model, pcm, texts, stride):
    engine, tokenize = model
    feat = features(pcm)
    n = feat.shape[2]
    ids = [151669] + [151676] * (n // 100 * 13 + (n % 100 + 7) // 8) + [151670]
    marks = []
    for text in texts:
        tokens = tokenize(text)
        if not tokens:
            return []
        words = [tokens[i:i+stride] for i in range(0, len(tokens), stride)]
        span = []
        for word in words:
            for unit in word:
                ids.extend(unit)
            span.extend([len(ids), len(ids)+1])
            ids.extend([151705, 151705])
        marks.append((span[0], span[-1]))
    inputs = dict(input_ids=np.array([ids], dtype=np.int64), attention_mask=np.ones((1,len(ids)),dtype=np.int64),
                  feature_attention_mask=np.ones((1,n),dtype=np.int64),input_features=feat)
    for key in engine.get_inputs():
        if key.type == 'tensor(int32)':
            inputs[key.name] = inputs[key.name].astype(np.int32)
    logits = engine.run(None, inputs)[0][0]
    scores = logits[np.array(marks).flatten()].astype(np.float32)
    times = scores.argmax(-1)
    result = []
    for j in range(len(texts)):
        result.append([int(times[2*j])*80, int(times[2*j+1])*80])
    return result


def extract(audio, start, stop):
    buf = subprocess.check_output(['ffmpeg.exe', '-nostdin','-v','error','-ss',str(start/1000),
            '-i',str(audio),'-t',str((stop-start)/1000),'-map','0:a:0','-ac','1','-ar','16000','-f','s16le','-'],
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    return np.frombuffer(buf,dtype='<i2')

def analyze(model, audio, rows, targets):
    # Each window starts and ends on a book sentence, with different decoder
    # offsets in each pass. Keep all predictions, including invalid ones, for review.
    clips = []
    for i in sorted(targets):
        if clips and i == clips[-1][-1]+1 and rows[i]['e'] - rows[clips[-1][0]]['s'] < 21:
            clips[-1].append(i)
        else:
            clips.append([i])
    results = {}
    for clip in clips:
        ids = list(clip)
        for j in [clip[0]-1,clip[-1]+1]:
            if 0<=j<len(rows) and not rows[j].get('skip') and rows[j]['e']-rows[j]['s']<14:
                if j<clip[0] and rows[clip[0]]['s']-rows[j]['e']<4:
                    ids.insert(0,j)
                elif j>clip[-1] and rows[j]['s']-rows[clip[-1]]['e']<4:
                    ids.append(j)
        a,b=round(rows[ids[0]]['s']*1000),round(rows[ids[-1]]['e']*1000)
        lo=max(0,a-680)
        if not 100<b-lo<51000 or len(ids)>36:
            continue
        pcm=extract(audio,lo,b+480)
        for pad,stride in [(120,1),(400,2),(680,1)]:
            origin=max(lo,a-pad)
            sound=pcm[(origin-lo)*16:(b-lo+pad//2)*16]
            texts=[rows[i]['body'] for i in ids]
            if sum(len(t) for t in texts)>480 or sound.size<3200:
                continue
            spans=align(model,sound,texts,stride)
            for i,(s,e) in zip(ids,spans):
                if i in clip:
                    results.setdefault(i,[]).append([origin+s,origin+e])
    return results


def intervals(signal, start, stop):
    """Speech islands between two unchanged book anchors, in 10 ms frames."""
    region = signal[start:stop]
    if len(region) == 0 or region.max() < 38:
        return []
    threshold = max(32, min(54, int(np.percentile(region, 95)) - 25))
    voiced = np.where(region >= threshold)[0] + start
    if not len(voiced):
        return []
    return [(int(run[0]), int(run[-1]+1))
            for run in np.split(voiced, np.where(np.diff(voiced) > 15)[0]+1)
            if run.size >= 5]


def resolve(rows, times, signal):
    # Only touch approximate rows. An anchor, the original text and a skip
    # marker must survive a refinement, including when a whole window fails.
    groups = []
    for i in sorted(times):
        if groups and groups[-1][-1] == i-1:
            groups[-1].append(i)
        else:
            groups.append([i])
    results = {}
    for ids in groups:
        first, last = ids[0], ids[-1]
        if first == 0 or last+1 >= len(rows):
            continue
        prev, nxt = rows[first-1], rows[last+1]
        if prev.get('skip') or nxt.get('skip'):
            continue
        lo, hi = int(np.ceil(prev['e']*100)), int(np.floor(nxt['s']*100))
        if not 0 <= lo < hi <= len(signal) or hi-lo > 5000:
            continue
        islands = intervals(signal, lo, hi)
        if not islands or len(ids) > 16:
            continue
        # A constant bed of sound cannot demonstrate either edge. Keep
        # the estimate if neither a pause nor a distinct onset was found.
        region = signal[lo:hi]
        if int(region.max()) - int(region.min()) < 22:
            continue
        if len(ids) == 1 and islands[0][0] == lo and islands[-1][1] == hi:
            continue
        # A boundary supported by multiple model passes can split continuous
        # speech. A distinct gap takes precedence over a nearby model offset.
        old = np.array([[rows[i]['s'],rows[i]['e']] for i in ids]) * 100
        estimates = np.array([times[i] for i in ids]) / 10
        med = np.median(estimates, axis=1)
        consistent = np.sum(np.abs(estimates-med[:,None,:]) <= 25, axis=1) >= 2
        cuts = []
        breaks = [(left[1],right[0]) for left,right in zip(islands,islands[1:])]
        for j in range(len(ids)-1):
            old_mid = (old[j,1]+old[j+1,0])/2
            end, start = med[j,1],med[j+1,0]
            agrees = (consistent[j,1] and consistent[j+1,0] and
                      -30 <= start-end <= 135 and abs(end-old_mid)<145 and abs(start-old_mid)<145)
            point = (end+start)/2 if agrees else old_mid
            boundary = None
            if len(islands)==len(ids) and abs(sum(breaks[j])/2-old_mid)<145:
                boundary=breaks[j]
            elif breaks:
                def score(pair):
                    a,b = pair
                    dist = abs((a+b)/2-point)
                    # ASR may assign a short interjection to the previous word.
                    # Prefer the acoustic break supported by either stable edge.
                    if consistent[j,1] and abs(end-a)<20:
                        dist=min(dist,abs(end-a)+abs((a+b)/2-old_mid)*.28)
                    if consistent[j+1,0] and abs(start-b)<20:
                        dist=min(dist,abs(start-b)+abs((a+b)/2-old_mid)*.28)
                    return dist
                best=min(breaks,key=score)
                if score(best)<(48 if agrees else 65) and abs(sum(best)/2-old_mid)<145:
                    boundary=best
            if not boundary and consistent[j+1,0] and abs(start-old_mid)<110:
                # The next token can begin at a plosive within a continuous
                # voice island. Require a distinct low point for this split.
                x=round(start)
                if lo+15 < x < hi-15 and signal[x-12:x+10].min()<39:
                    cut=int(x-12+signal[x-12:x+10].argmin())
                    if signal[cut-10:cut].max()>53 and signal[cut:cut+10].max()>53:
                        boundary=(cut,cut)
            if boundary:
                cuts.append((boundary,'gap' if boundary[1]>boundary[0] else 'tokens'))
            elif agrees and abs(start-end)<=35:
                at=round(point)
                # Locate a local energy minimum close to the model's transition.
                zone = np.arange(max(lo+1,at-11), min(hi-1,at+12))
                if len(zone):
                    cost = signal[zone].astype(float) + 1.4 * np.abs(zone-at)
                    at = int(zone[cost.argmin()])
                cuts.append(((at,at),'tokens'))
            else:
                cuts.append((None,None))
        def edge(j):
            if j<0: return (lo,islands[0][0]), 'gap'
            if j>=len(cuts): return (islands[-1][1],hi), 'gap'
            return cuts[j]
        for j,i in enumerate(ids):
            left,ltype=edge(j-1)
            right,rtype=edge(j)
            if not left or not right:continue
            head,tail=left[1],right[0]
            if tail-head<6 or not intervals(signal,head,tail):
                continue
            # A single very short word may be swallowed by ASR. It must be
            # isolated in the recording, not synthesized from character counts.
            s=max((sum(left)+1)//2,head-9)
            e=min(sum(right)//2,tail+11)
            if not lo<=s<e<=hi or e-s<10:
                continue
            if max(abs(head-old[j,0]),abs(tail-old[j,1]))>165:
                continue
            if (tail-head)>max(140, len(rows[i]['body'])*100):
                continue
            method='tokens' if 'tokens' in (ltype,rtype) else 'silence'
            results[i]=dict(s=s/100,e=e/100,method=method)
    return results

if __name__=='__main__':
    data=json.loads(sys.stdin.buffer.read())
    try:
        model=init(Path(sys.argv[1]),data.get('cuda',True))
        result=analyze(model,sys.argv[2],data['rows'],data['inferred'])
    except Exception:
        if not data.get('cuda',True):
            raise
        model=init(Path(sys.argv[1]),False)
        result=analyze(model,sys.argv[2],data['rows'],data['inferred'])
    signal=np.fromfile(sys.argv[3],dtype=np.uint8)
    measured=resolve(data['rows'],result,signal)
    print(json.dumps({'measured':measured,'device':model[0].get_providers()[0]}))
