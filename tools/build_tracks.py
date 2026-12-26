#!/usr/bin/env python3
"""
Etap 1 budowy torów: geometria.

Wejście (otwarte dane):
  - linia środkowa i szerokości: TUMFTM/racetrack-database (LGPL-3.0)
  - wysokości, linia mety, położenie zakrętów: TracingInsights/2024, telemetria kwalifikacji (MIT)
Wyjście: data/tracks/<id>.js  (x, y, z, połowa szerokości, bariery, zakręty)

Zmiany względem rzeczywistości (świadome, dla zabawy): tor poszerzony,
nawroty lekko otwarte (promień środka min. RMIN), wysokości prawdziwe.

Użycie:  python3 tools/build_tracks.py <katalog-z-danymi-źródłowymi>
Potem:   node tools/bake.mjs   (krawężniki, optymalny tor jazdy)
"""
import json, sys, os, math
import numpy as np
from scipy.interpolate import splprep, splev
from scipy.spatial import cKDTree

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'tracks')
os.makedirs(OUT, exist_ok=True)
DS = 2.0
RMIN = 17.0

TRACKS = {
    # half = docelowa połowa szerokości, var = ile zostaje z naturalnych zwężeń/poszerzeń
    'austria': dict(tum='Spielberg', tel='aut_ver.json', corners='aut_corners.json', half=7.2, var=0.8, grid_half=7.6),
    'bahrain': dict(tum='Sakhir',    tel='bah_ver.json', corners='bah_corners.json', half=7.6, var=0.5, grid_half=8.0),
    'suzuka':  dict(tum='Suzuka',    tel='sue_ver.json', corners='sue_corners.json', half=6.7, var=0.5, grid_half=7.6,
                    cross=dict(low=1261, high=2449, sep=8.2)),
}

def hann(v, win):
    w = np.hanning(win + 2)[1:-1]; w /= w.sum(); k = len(w) // 2
    return np.convolve(np.r_[v[-k:], v, v[:k]], w, mode='valid')[:len(v)]

def curvature(C):
    t = np.roll(C, -1, 0) - np.roll(C, 1, 0)
    ds = np.linalg.norm(np.roll(C, -1, 0) - C, axis=1)
    h = np.arctan2(t[:, 1], t[:, 0])
    dh = (np.roll(h, -1) - np.roll(h, 1) + np.pi) % (2 * np.pi) - np.pi
    return dh / (ds + np.roll(ds, 1))

def resample(C, cols, ds):
    d = np.linalg.norm(np.roll(C, -1, 0) - C, axis=1); s = np.r_[0, np.cumsum(d)]; L = s[-1]
    tck, u = splprep([np.r_[C[:, 0], C[0, 0]], np.r_[C[:, 1], C[0, 1]]], u=s, s=0, per=True, k=3)
    N = int(round(L / ds)); q = np.arange(N) * L / N
    P = np.array(splev(q, tck)).T
    ex = [np.interp(q, s, np.r_[c, c[0]]) for c in cols]
    return P, ex, L, N, (lambda i: np.interp(i, np.arange(len(s)), s) / L * N)

def open_hairpins(C, rmin):
    """Rozsuwa zbyt ciasne łuki: lokalne wygładzanie tam, gdzie krzywizna przekracza 1/rmin."""
    C = C.copy(); kmax = 1 / rmin
    for it in range(40000):
        k = np.abs(curvature(C)); over = k > kmax
        if not over.any(): break
        m = hann(over.astype(float), 9); m = np.minimum(1, m * 3)[:, None]
        lap = (np.roll(C, 1, 0) + np.roll(C, -1, 0)) / 2 - C
        C += 0.45 * m * lap
        if it % 50 == 49:  # wyrównaj odstępy
            d = np.linalg.norm(np.roll(C, -1, 0) - C, axis=1); s = np.r_[0, np.cumsum(d)]
            q = np.arange(len(C)) * s[-1] / len(C)
            # zachowaj indeksy: przesuwamy tylko wzdłuż toru
            C = np.c_[np.interp(q, s, np.r_[C[:, 0], C[0, 0]]), np.interp(q, s, np.r_[C[:, 1], C[0, 1]])]
    return C, it

def align(P, Q):
    tree = cKDTree(Q); best = None
    for a0 in np.arange(0, 360, 10):
        a = math.radians(a0); R = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
        t = Q.mean(0) - R @ P.mean(0)
        for _ in range(40):
            T = P @ R.T + t; d, i = tree.query(T); keep = d < np.quantile(d, 0.9)
            A, B = P[keep], Q[i][keep]; ca, cb = A.mean(0), B.mean(0)
            U, S, Vt = np.linalg.svd((A - ca).T @ (B - cb))
            D = np.diag([1, np.sign(np.linalg.det(Vt.T @ U.T))]); R = Vt.T @ D @ U.T; t = cb - R @ ca
        d, i = tree.query(P @ R.T + t); e = np.sqrt((np.sort(d)[:int(len(d) * .95)]**2).mean())
        if best is None or e < best[0]: best = (e, R, t)
    return best

for key, cfg in TRACKS.items():
    x, y, wr, wl = np.loadtxt(f"{SRC}/tum/{cfg['tum']}.csv", delimiter=',').T
    xc, yc = np.r_[x, x[0]], np.r_[y, y[0]]
    tck, u = splprep([xc, yc], s=0.35**2 * len(x), per=True, k=5)
    uu = np.linspace(0, 1, 40001); F = np.array(splev(uu, tck)).T
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(F, axis=0), axis=1))]; N = int(round(L[-1] / DS))
    us = np.interp(np.arange(N) * L[-1] / N, L, uu)
    C = np.array(splev(us, tck)).T
    W = np.interp(us, u, np.r_[wr + wl, (wr + wl)[0]]) / 2

    tel = json.load(open(f"{SRC}/ti/{cfg['tel']}"))['tel']
    P = np.c_[tel['x'], tel['y']] / 10.0
    err, R, t = align(P, C); T = P @ R.T + t
    tree = cKDTree(C); _, i0 = tree.query(T[0]); _, i1 = tree.query(T[8])
    if ((i1 - i0) % N) > N / 2:
        C, W = C[::-1].copy(), W[::-1].copy(); tree = cKDTree(C); _, i0 = tree.query(T[0])
    idx = [i0]
    for p in T[1:]:
        cand = (idx[-1] + np.arange(-5, 90)) % N
        idx.append(cand[np.argmin(np.hypot(*(C[cand] - p).T))])
    idx = np.array(idx); C = np.roll(C, -i0, 0); W = np.roll(W, -i0)
    k = np.maximum.accumulate(np.unwrap((idx - i0) % N, period=N).astype(float))
    ku, ui = np.unique(k, return_index=True)
    per = lambda a: np.interp(np.arange(N), np.r_[ku, N], np.r_[np.array(a, float)[ui], np.array(a, float)[0]])
    z = hann(hann(per(tel['z']) / 10.0, 45), 25)
    v = per(tel['speed'])

    cj = json.load(open(f"{SRC}/ti/{cfg['corners']}"))
    CP = np.c_[cj['X'], cj['Y']] / 10.0 @ R.T + t; lapd = tel['distance'][-1]; ci = []
    for p, dd in zip(CP, cj['Distance']):
        cand = np.arange(int(dd / lapd * N) - 60, int(dd / lapd * N) + 60) % N
        ci.append(int(cand[np.argmin(np.hypot(*(C[cand] - p).T))]))

    if 'cross' in cfg:  # rozsuń poziomy na skrzyżowaniu
        lo, hi, sep = cfg['cross']['low'], cfg['cross']['high'], cfg['cross']['sep']
        extra = sep - (z[hi] - z[lo]); q = np.arange(N)
        bump = lambda c, sig: np.exp(-0.5 * (((q - c + N / 2) % N - N / 2) / sig)**2)
        z = z - 0.7 * extra * bump(lo, 55) + 0.3 * extra * bump(hi, 55)

    kbefore = np.abs(curvature(C)).max()
    C2, its = open_hairpins(C, RMIN)
    C2, (z, W, v), Ln, Nn, remap = resample(C2, [z, W, v], DS)
    ci = [int(round(float(remap(i)))) % Nn for i in ci]
    z = hann(z, 9); z -= z.min()

    half = cfg['half'] + (hann(W, 41) - W.mean()) * cfg['var']
    q = np.arange(Nn); near = np.minimum(q, Nn - q)
    blend = np.clip((170 - near) / 60, 0, 1)
    half = half * (1 - blend) + np.maximum(half, cfg['grid_half']) * blend
    half = hann(half, 31)

    C2 -= (C2.max(0) + C2.min(0)) / 2
    kap = curvature(C2)
    print(f"{key}: L={Ln:.1f} n={Nn} rms={err:.2f} Rmin {1/kbefore:.1f}->{1/np.abs(kap).max():.1f} ({its} it) half {half.min():.2f}..{half.max():.2f} dz={z.max():.1f}")
    r = lambda a, d: [round(float(q), d) for q in a]
    data = dict(id=key, length=round(float(Ln), 3), n=Nn, x=r(C2[:, 0], 4), y=r(C2[:, 1], 4), z=r(z, 3), w=r(half, 3),
                corners=[[int(n), i] for n, i in zip(cj['CornerNumber'], ci)])
    if 'cross' in cfg:
        data['cross'] = [int(round(float(remap(cfg['cross']['low'])))), int(round(float(remap(cfg['cross']['high']))))]
    with open(f"{OUT}/{key}.js", 'w') as f:
        f.write(f"// Wygenerowane przez tools/build_tracks.py. Geometria: TUMFTM/racetrack-database (LGPL-3.0), wysokości: TracingInsights (MIT).\n")
        f.write("export default {\n")
        for kk, vv in data.items(): f.write(f'  "{kk}": {json.dumps(vv, separators=(",", ":"))},\n')
        f.write("};\n")
    np.savez(f"{SRC}/{key}_final.npz", C=C2, z=z, v=v, w=half, corners=np.array(ci), kap=kap)
