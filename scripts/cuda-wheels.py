"""List Windows packages for review before pinning a private ONNX GPU component."""
import json
from urllib.request import urlopen

for name in ['onnxruntime-gpu/1.32.0', 'nvidia-cublas', 'nvidia-cuda-runtime',
             'nvidia-cudnn-cu13', 'nvidia-cufft', 'nvidia-cuda-nvrtc',
             'nvidia-nvjitlink', 'nvidia-curand']:
    with urlopen(f'https://pypi.org/pypi/{name}/json', timeout=30) as response:
        data = json.load(response)
    for item in data['urls']:
        if item['filename'].endswith('win_amd64.whl') and any(
                tag in item['filename'] for tag in ['cp314-cp314-', 'py3-none-']) and not item['yanked']:
            print('NAGI_WHEEL', item['url'], item['digests']['sha256'], item['size'])
    if name.startswith('onnx'):
        print('NAGI_DEPS', data['info']['requires_dist'])
