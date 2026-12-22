"""Summarize perf-e.mjs runs: python3 summarize-e.py <dir> [a=today] [b=e]

Per configuration and metric, each look's median, p95 and worst over runs,
the change in median, and a two-sided Mann-Whitney p (normal approximation,
tie-corrected) to tell a change from run-to-run noise. A row is flagged
when b is worse with p < 0.05.
"""
import json, math, sys, glob, os

d = sys.argv[1]
A = sys.argv[2] if len(sys.argv) > 2 else 'today'
B = sys.argv[3] if len(sys.argv) > 3 else 'e'

METRICS = [
    ('F2L page load: first 3D draw (ms from navigation)', lambda r: r['f2lLoadFirstDraw']),
    ('F2L page load: first render, compile (ms)', lambda r: r['f2lLoadFirstRender']),
    ('F2L list to page morph: first 3D draw (ms from tap)', lambda r: r['morphFirstCube']),
    ('Morph: dropped frames (>25 ms) in 2.5 s', lambda r: r['morphFrame']['dropped']),
    ('Morph: longest frame (ms)', lambda r: r['morphFrame']['max']),
    ('PLL case: first 3D draw after Play (ms)', lambda r: r['caseFirstCube']),
    ('PLL case: first render, compile (ms)', lambda r: r['caseFirstRender']),
    ('T Perm playing: dropped frames in 4 s', lambda r: r['caseFrame']['dropped']),
    ('T Perm playing: longest frame (ms)', lambda r: r['caseFrame']['max']),
    ('T Perm playing: render cost median (ms)', lambda r: r['caseRender']['median']),
    ('T Perm playing: render cost p95 (ms)', lambda r: r['caseRender']['p95']),
    ('Scramble screen: first draw (ms from navigation)', lambda r: r['scrambleFirstDraw']),
    ('Live cube 12 TPS: dropped frames in 3.6 s', lambda r: r['live12']['frame']['dropped']),
    ('Live cube 12 TPS: longest frame (ms)', lambda r: r['live12']['frame']['max']),
    ('Live cube 12 TPS: render cost p95 (ms)', lambda r: r['live12']['render']['p95']),
    ('Live cube 12 TPS: move handed late p95 (ms)', lambda r: r['live12']['inputLate']['p95']),
    ('Live cube 20 TPS: dropped frames in 3.6 s', lambda r: r['live20']['frame']['dropped']),
    ('Live cube 20 TPS: longest frame (ms)', lambda r: r['live20']['frame']['max']),
    ('Live cube 20 TPS: render cost p95 (ms)', lambda r: r['live20']['render']['p95']),
    ('Live cube 20 TPS: move handed late p95 (ms)', lambda r: r['live20']['inputLate']['p95']),
    ('Replay 1x: dropped frames in 6 s', lambda r: r['replay1x']['frame']['dropped']),
    ('Replay 1x: longest frame (ms)', lambda r: r['replay1x']['frame']['max']),
    ('Replay 1x: render cost p95 (ms)', lambda r: r['replay1x']['render']['p95']),
    ('Replay 5x: dropped frames in 3 s', lambda r: r['replay5x']['frame']['dropped']),
    ('Replay 5x: longest frame (ms)', lambda r: r['replay5x']['frame']['max']),
    ('Replay 5x: render cost p95 (ms)', lambda r: r['replay5x']['render']['p95']),
    ('20 page changes: first 3D draw median (ms from tap)', lambda r: r['changeFirstCube']['median']),
    ('20 page changes: first 3D draw worst (ms)', lambda r: r['changeFirstCube']['max']),
    ('20 page changes: dropped frames', lambda r: r['changeFrame']['dropped']),
    ('20 page changes: longest frame (ms)', lambda r: r['changeFrame']['max']),
    ('JS heap after GC, before (MB)', lambda r: r['heapBefore']),
    ('JS heap after GC, after 20 changes (MB)', lambda r: r['heapAfter']),
    ('JS heap growth over 20 changes (MB)', lambda r: None if r['heapAfter'] is None else round(r['heapAfter'] - r['heapBefore'], 2)),
    ('WebGL contexts alive after 20 changes', lambda r: r['heldAfter']['alive']),
    ('GPU buffers alive after 20 changes', lambda r: r['heldAfter']['buffers']),
    ('GPU buffer KB alive after 20 changes', lambda r: r['heldAfter']['bufferKB']),
    ('GPU programs alive after 20 changes', lambda r: r['heldAfter']['programs']),
    ('Triangles per frame', lambda r: r['triangles']),
    ('Idle 5 s on a case page: draws', lambda r: r['idle5s']['draws']),
    ('Idle 5 s: animation frames asked', lambda r: r['idle5s']['rafCalls']),
    ('Idle 5 s: main thread busy (ms)', lambda r: r['idle5s'].get('taskMs')),
    ('Idle 5 s: script (ms)', lambda r: r['idle5s'].get('scriptMs')),
    ('Idle draws in 3 s: scramble, live, replay, after changes', lambda r: r['scrambleIdleDraws3s'] + r['liveIdleDraws3s'] + r['replayIdleDraws3s'] + r['changeIdleDraws3s']),
]


def q(xs, p):
    s = sorted(xs)
    return s[min(len(s) - 1, int(p * (len(s) - 1)))]


def median(xs):
    s = sorted(xs); n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def mann_whitney(a, b):
    allv = sorted([(v, 0) for v in a] + [(v, 1) for v in b])
    ranks = [0.0] * len(allv); i = 0; ties = 0.0
    while i < len(allv):
        j = i
        while j + 1 < len(allv) and allv[j + 1][0] == allv[i][0]: j += 1
        r = (i + j) / 2 + 1
        for k in range(i, j + 1): ranks[k] = r
        t = j - i + 1; ties += t ** 3 - t; i = j + 1
    n1, n2 = len(a), len(b); n = n1 + n2
    r1 = sum(r for r, (_, g) in zip(ranks, allv) if g == 0)
    u = r1 - n1 * (n1 + 1) / 2
    var = n1 * n2 / 12 * ((n + 1) - ties / (n * (n - 1)))
    if var <= 0: return 1.0
    z = (abs(u - n1 * n2 / 2) - 0.5) / math.sqrt(var)
    return max(0.0, min(1.0, math.erfc(max(z, 0) / math.sqrt(2))))


fmt = lambda v: ('%d' % v) if float(v).is_integer() else ('%.0f' % v) if abs(v) >= 100 else ('%.1f' % v) if abs(v) >= 10 else ('%.2f' % v).rstrip('0').rstrip('.') if v else '0'

for path in sorted(glob.glob(os.path.join(d, '*.jsonl'))):
    rows = [json.loads(l) for l in open(path) if l.strip()]
    config = os.path.basename(path)[:-6]
    ra = [r for r in rows if r['look'] == A]; rb = [r for r in rows if r['look'] == B]
    print(f'### {config} ({len(ra)} runs {A}, {len(rb)} runs {B})\n')
    print(f'| Metric | {A} median / p95 / worst | {B} median / p95 / worst | Change in median | p |')
    print('| --- | --- | --- | --- | --- |')
    for name, get in METRICS:
        try:
            xa = [v for v in map(get, ra) if v is not None]; xb = [v for v in map(get, rb) if v is not None]
        except (KeyError, TypeError):
            continue
        if not xa or not xb: continue
        ma, mb = median(xa), median(xb)
        p = mann_whitney(xa, xb)
        flag = ' (worse)' if p < 0.05 and mb > ma else ''
        delta = mb - ma
        print(f'| {name} | {fmt(ma)} / {fmt(q(xa, .95))} / {fmt(max(xa))} | {fmt(mb)} / {fmt(q(xb, .95))} / {fmt(max(xb))} | {"+" if delta > 0 else ""}{fmt(delta)}{flag} | {p:.2f} |')
    print()
