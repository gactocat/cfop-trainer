# The plans' frames one above another. python3 montage.py <frames dir> <out> <scale of css px> <dpr> <x,y,w,h css crop> <names...>
import subprocess, sys, glob
d, out, scale, dpr, crop, *names = sys.argv[1:]
scale, dpr = float(scale), int(dpr)
x, y, w, h = map(int, crop.split(','))
plans = [('now', 'NOW'), ('a', 'A'), ('b', 'B'), ('c', 'C'), ('ca', 'C+A'), ('d', 'D')]
W, H = int(w * scale) // 2 * 2, int(h * scale) // 2 * 2
inputs, fc, rows = [], '', []
i = 0
for p, label in plans:
    cells = ''
    for n in names:
        f = [g for g in glob.glob(f'{d}/{p}-[0-9][0-9]-{n}.png')]
        inputs += ['-i', f[0]]
        fc += f"[{i}]crop={w*dpr}:{h*dpr}:{x*dpr}:{y*dpr},scale={W}:{H}:flags=lanczos,pad={W+4}:{H+4}:2:2:color=0x3388ff[c{i}];"
        cells += f'[c{i}]'; i += 1
    fc += f'{cells}hstack=inputs={len(names)}[r{p}];'
    rows.append(f'[r{p}]')
fc += f"{''.join(rows)}vstack=inputs={len(rows)}"
subprocess.run(['ffmpeg', '-v', 'error', '-y', *inputs, '-filter_complex', fc, '-frames:v', '1', out], check=True)
