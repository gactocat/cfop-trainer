# Medians and worst cases per config and look from perf/*.jsonl.
import json, glob, statistics as st, sys, os
rows = {}
for f in sorted(glob.glob(sys.argv[1] if len(sys.argv) > 1 else '/tmp/cfop-cube-texture/perf/*.jsonl')):
    name = os.path.basename(f)[:-6]
    if name.startswith('cubeguide'): continue
    for line in open(f):
        r = json.loads(line); rows.setdefault(name, {}).setdefault(r['look'], []).append(r)
def med(xs): return st.median(xs) if xs else float('nan')
print('| config | look | runs | scramble first draw ms (med / worst) | case first 3D cube ms (med / worst) | case frame p95 / max ms | case dropped (sum) | replay frame p95 / max ms | replay dropped (sum) | render ms med / p95 (worst run) | idle draws | triangles |')
print('|---|---|---|---|---|---|---|---|---|---|---|---|')
for name, looks in rows.items():
    for look in ['today', 'a', 'b', 'c', 'd']:
        rs = looks.get(look, [])
        if not rs: continue
        g = lambda k: [r[k] for r in rs]
        sfd = g('scrambleFirstDraw'); cfc = g('caseFirstCube')
        cp95 = max(r['caseFrame']['p95'] for r in rs); cmax = max(r['caseFrame']['max'] for r in rs)
        rp95 = max(r['replayFrame']['p95'] for r in rs); rmax = max(r['replayFrame']['max'] for r in rs)
        rend = [r['replayRender'].get('median', 0) for r in rs] + [r['caseRender'].get('median', 0) for r in rs]
        rendp95 = max([r['replayRender'].get('p95', 0) for r in rs] + [r['caseRender'].get('p95', 0) for r in rs])
        idle = sum(r['scrambleIdleDraws3s'] + r['replayIdleDraws3s'] for r in rs)
        tri = rs[-1]['memory']['triangles'] if rs[-1].get('memory') else ''
        print(f"| {name} | {look} | {len(rs)} | {med(sfd):.0f} / {max(sfd)} | {med(cfc):.0f} / {max(cfc)} | {cp95} / {cmax} | {sum(g('caseDropped'))} | {rp95} / {rmax} | {sum(g('replayDropped'))} | {med(rend):.2f} / {rendp95:.2f} | {idle} | {tri} |")
