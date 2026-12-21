"""
Alinhamento por eventos: acha os ataques (notas tocadas) na gravação, dá a cada um a altura
(pyin), e casa a sequência de notas do caderno com a sequência de eventos (edição: casar,
evento a mais = barulho/repique, nota esperada que não aparece). Começo e fim livres.

Uso: python3 eventos.py <audio.wav> <esperado.json> <voz> <saida.json> [--bpm-guess 100]
"""
import json
import sys

import librosa
import numpy as np

HOP = 256


def analyse(path, bpm_guess):
    y, sr = librosa.load(path, sr=22050, mono=True)
    y_h, _ = librosa.effects.hpss(y, margin=(1.0, 3.0))
    f0, _, vprob = librosa.pyin(y_h, fmin=55, fmax=1100, sr=sr, hop_length=HOP, frame_length=2048)
    midi = librosa.hz_to_midi(f0)
    rms = librosa.feature.rms(y=y_h, frame_length=1024, hop_length=HOP)[0]
    n = min(len(midi), len(rms))
    midi, vprob, rms = midi[:n], vprob[:n], rms[:n]
    db = librosa.amplitude_to_db(rms, ref=np.max)
    import scipy.signal as ss
    m = np.where((vprob > 0.5) & ~np.isnan(midi), np.round(midi), np.nan)
    # altura estável: filtro de mediana (tira bicos de 1–2 quadros)
    mf = m.copy()
    for t in range(2, n - 2):
        w = m[t - 2:t + 3]
        w = w[~np.isnan(w)]
        mf[t] = np.median(w) if len(w) >= 3 else np.nan
    mf = np.round(mf)
    HOLD = 4  # ~46 ms
    cand = []
    for t in range(1, n - HOLD):
        cur = mf[t]
        if np.isnan(cur) or not np.all(mf[t:t + HOLD] == cur):
            continue
        if np.isnan(mf[t - 1]) or mf[t - 1] != cur:
            cand.append((t, 1.0))  # nota nova: começou a soar ou mudou de altura
    # reataque da mesma altura: o volume cai e volta a subir
    sm = ss.medfilt(db, 3)
    mins = ss.argrelmin(sm, order=3)[0]
    for k in mins:
        rise = sm[min(n - 1, k + 4)] - sm[k]
        if rise >= 4 and not np.isnan(mf[min(n - 1, k + 3)]):
            cand.append((k + 1, min(1.0, rise / 10)))
    cand.sort()
    peaks, strength = [], []
    for t, sgt in cand:
        if peaks and t - peaks[-1] < 6:  # ~70 ms: mesmo ataque
            strength[-1] = max(strength[-1], sgt)
            continue
        peaks.append(t)
        strength.append(sgt)
    events = []
    for i, k in enumerate(peaks):
        end = peaks[i + 1] if i + 1 < len(peaks) else n
        seg = mf[k:max(k + 2, k + int((end - k) * 0.8))]
        seg = seg[~np.isnan(seg)]
        if len(seg) < 2:
            continue
        p = float(np.median(seg))
        v = vprob[k + 1:end]
        q = np.where(v < 0.3)[0]
        off = k + 1 + int(q[0]) if len(q) and q[0] > 2 else end
        events.append({'t': float(librosa.frames_to_time(k, sr=sr, hop_length=HOP)), 'off': float(librosa.frames_to_time(off, sr=sr, hop_length=HOP)), 'p': p, 's': float(strength[i])})
    # pulso (metrônomo/percussão) no áudio inteiro
    env_all = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)
    tempo, frames = librosa.beat.beat_track(onset_envelope=env_all, sr=sr, hop_length=HOP, start_bpm=bpm_guess, tightness=200, units='frames')
    beats = librosa.frames_to_time(frames, sr=sr, hop_length=HOP)
    return events, float(np.atleast_1d(tempo)[0]), [float(b) for b in beats]


def align(events, pitches, shift):
    """Edição com começo/fim livres nos eventos. Devolve custo médio e, por nota, o índice do evento (ou -1)."""
    E = len(events)
    N = len(pitches)
    pc = np.array([round(e['p']) % 12 for e in events])
    st = np.array([e['s'] for e in events])
    want = (np.array(pitches) + shift) % 12
    INF = 1e9
    D = np.full((N + 1, E + 1), INF)
    B = np.zeros((N + 1, E + 1), dtype=np.int8)  # 1 casa, 2 evento a mais, 3 nota sem evento
    D[0, :] = 0  # começo livre
    for i in range(1, N + 1):
        D[i, 0] = D[i - 1, 0] + 1.0
        B[i, 0] = 3
        for j in range(1, E + 1):
            mc = D[i - 1, j - 1] + (0.0 if want[i - 1] == pc[j - 1] else 1.0) + 0.25 * (1 - st[j - 1])
            ins = D[i, j - 1] + 0.25 + 0.6 * st[j - 1]  # evento que não é nota do caderno
            dele = D[i - 1, j] + 1.0
            best = min(mc, ins, dele)
            D[i, j] = best
            B[i, j] = 1 if best == mc else (2 if best == ins else 3)
    j = int(np.argmin(D[N, 1:])) + 1  # fim livre
    cost = D[N, j]
    i = N
    take = [-1] * N
    while i > 0 and j > 0:
        b = B[i, j]
        if b == 1:
            take[i - 1] = j - 1
            i, j = i - 1, j - 1
        elif b == 2:
            j -= 1
        else:
            i -= 1
    return cost / N, take


def main():
    audio, exp_path, voice_id, out = sys.argv[1:5]
    bpm_guess = float(sys.argv[sys.argv.index('--bpm-guess') + 1]) if '--bpm-guess' in sys.argv else 100.0
    exp = json.load(open(exp_path))
    voice = next(v for v in exp['voices'] if v['id'] == voice_id)
    events, tempo, beats = analyse(audio, bpm_guess)
    secs = [s for s in voice['sections'] if len(s['notes']) >= 3]
    shift = min(range(12), key=lambda k: sum(align(events, [n['pitch'] for n in s['notes']], k)[0] for s in secs))
    res = []
    for s in voice['sections']:
        if len(s['notes']) < 3:
            res.append({'id': s['id'], 'name': s['name'], 'skipped': 'poucas notas'})
            continue
        cost, take = align(events, [n['pitch'] for n in s['notes']], shift)
        notes = []
        for n, k in zip(s['notes'], take):
            if k < 0:
                notes.append({'id': n['id'], 'skipped': True})
            else:
                e = events[k]
                notes.append({'id': n['id'], 'on': e['t'], 'off': e['off']})
        heard = [x for x in notes if 'on' in x]
        fit = round(1 - cost, 3)
        res.append({'id': s['id'], 'name': s['name'], 'pending': s['pending'], 'fit': fit, 'skipped': len(notes) - len(heard), 'start': heard[0]['on'] if heard else None, 'notes': notes})
        print(f"{s['name']:>10}  {'*' if s['pending'] else ' '} encaixe {fit:.2f}  sem evento {len(notes) - len(heard):2d}/{len(notes)}  {heard[0]['on'] if heard else 0:6.1f}s–{heard[-1]['off'] if heard else 0:6.1f}s", file=sys.stderr)
    json.dump({'audio': audio, 'voice': voice_id, 'shift': shift, 'tempo': tempo, 'beats': beats, 'events': len(events), 'sections': res}, open(out, 'w'))
    print(f'tom: {shift:+d} · pulso {tempo:.1f} bpm · {len(beats)} batidas · {len(events)} eventos', file=sys.stderr)


if __name__ == '__main__':
    main()
