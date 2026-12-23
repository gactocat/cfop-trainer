"""The report's tables for today against e: python3 report-e-tables.py <full dir> <final dir>

<full dir>: perf-e.mjs runs of every scenario (the four GPU configurations);
<final dir>: software GL's full runs and first/ (ONLY=first) for the others,
on the final build. First-cube rows come from the final build, the rest from
the full runs, except software GL, all from the final build. Each cell is
median / p95 / worst over the runs.
"""
import json, os, sys

full, final = sys.argv[1], sys.argv[2]
NAMES = {'gpu': 'Chrome GPU, 1440 @2x', 'mobile4x': 'Chrome, 375 @3x, 4x CPU throttling', 'webkit': 'WebKit, 1440 @2x', 'webkit-mobile': 'WebKit, 375 @3x', 'swiftshader': 'Software GL (SwiftShader), 1440 @2x'}
FIRST = [
    ('F2L page load: first 3D draw (ms)', lambda r: r['f2lLoadFirstDraw']),
    ('F2L page load: first cube frame (ms)', lambda r: r['f2lLoadFirstRender']),
    ('List to page morph: first 3D draw (ms)', lambda r: r['morphFirstCube']),
    ('Morph: dropped frames', lambda r: r['morphFrame']['dropped']),
    ('PLL case: first 3D draw after Play (ms)', lambda r: r['caseFirstCube']),
    ('PLL case: first cube frame (ms)', lambda r: r['caseFirstRender']),
    ('Scramble screen: first draw (ms)', lambda r: r['scrambleFirstDraw']),
]
REST = [
    ('T Perm playing: dropped frames (4 s)', lambda r: r['caseFrame']['dropped']),
    ('T Perm playing: renderer per frame, p95 (ms)', lambda r: r['caseRender']['p95']),
    ('Live cube 12 TPS: dropped frames (3.6 s)', lambda r: r['live12']['frame']['dropped']),
    ('Live cube 20 TPS: dropped frames (3.6 s)', lambda r: r['live20']['frame']['dropped']),
    ('Live cube 20 TPS: longest frame (ms)', lambda r: r['live20']['frame']['max']),
    ('Replay 1x: dropped frames (6 s)', lambda r: r['replay1x']['frame']['dropped']),
    ('Replay 5x: dropped frames (3 s)', lambda r: r['replay5x']['frame']['dropped']),
    ('20 page changes: first 3D draw, median (ms)', lambda r: r['changeFirstCube']['median']),
    ('20 page changes: dropped frames', lambda r: r['changeFrame']['dropped']),
    ('JS heap after 20 changes, after GC (MB)', lambda r: r['heapAfter']),
    ('Idle 5 s: main thread busy (ms)', lambda r: r['idle5s'].get('taskMs')),
]


def rows(path):
    return [json.loads(l) for l in open(path) if l.strip()] if os.path.exists(path) else []


def cell(xs):
    s = sorted(xs)
    if not s: return ''
    n = len(s)
    med = s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2
    f = lambda v: ('%d' % v) if float(v).is_integer() else ('%.0f' % v) if abs(v) >= 100 else ('%.1f' % v)
    return f'{f(med)} / {f(s[min(n - 1, int(0.95 * (n - 1)))])} / {f(s[-1])}'


for config, name in NAMES.items():
    if config == 'swiftshader':
        first_rows = rest_rows = rows(os.path.join(final, 'swiftshader.jsonl'))
    else:
        first_rows = rows(os.path.join(final, 'first', f'{config}.jsonl'))
        rest_rows = rows(os.path.join(full, f'{config}.jsonl'))
    if not first_rows and not rest_rows: continue
    print(f'{name}:\n')
    print('| | today | e |')
    print('|---|---|---|')
    for metrics, src in ((FIRST, first_rows), (REST, rest_rows)):
        for label, get in metrics:
            vals = {}
            for look in ('today', 'e'):
                xs = []
                for r in src:
                    if r['look'] != look: continue
                    try:
                        v = get(r)
                    except (KeyError, TypeError):
                        v = None
                    if v is not None: xs.append(v)
                vals[look] = cell(xs)
            if vals['today'] or vals['e']:
                print(f"| {label} | {vals['today']} | {vals['e']} |")
    print()
