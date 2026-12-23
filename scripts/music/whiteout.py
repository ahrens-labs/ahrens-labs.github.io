"""Whiteout Station: a slow 6/8 Arctic pulse in E minor. Low strings and a bassoon hold the station under
swaying harp figures; a vibraphone carries the tune like lights on ice, celesta crystals mark phrase ends,
and the middle lifts briefly into G major before the storm theme returns."""
import sys

from render import Score, n, render

S = Score(bpm=132)
HARP, VIB, STR, BASS, BSN, CEL, PAD = 0, 1, 2, 3, 4, 5, 6
BAR = 6

H = {
    'Em9': ('E2', ['E3', 'B3', 'D4', 'F#4', 'G4', 'B4'], ['G3', 'B3', 'D4']),
    'Cmaj7': ('C2', ['C3', 'G3', 'B3', 'E4', 'G4', 'D5'], ['E3', 'G3', 'B3']),
    'B7': ('B1', ['B2', 'F#3', 'A3', 'D#4', 'F#4', 'A4'], ['D#3', 'F#3', 'A3']),
    'Am9': ('A1', ['A2', 'E3', 'G3', 'B3', 'C4', 'E4'], ['G3', 'B3', 'E4']),
    'D9': ('D2', ['D3', 'A3', 'C4', 'E4', 'F#4', 'A4'], ['A3', 'C4', 'F#4']),
    'G': ('G2', ['G2', 'D3', 'G3', 'B3', 'D4', 'G4'], ['B3', 'D4', 'G4']),
    'F#m7': ('F#2', ['F#3', 'C#4', 'E4', 'A4', 'C#5', 'F#5'], ['A3', 'C#4', 'E4']),
    'B7alt': ('B1', ['B2', 'F#3', 'A3', 'C4', 'D#4', 'F#4'], ['A3', 'C4', 'D#4']),
}

A_CH = ['Em9', 'Cmaj7', 'B7', 'Em9', 'Am9', 'D9', 'B7', 'Em9']
B_CH = ['G', 'D9', 'Em9', 'Cmaj7', 'G', 'F#m7', 'B7alt', 'Em9']

A_MEL = [
    [(0, 3, 'B4'), (3, 2, 'E5'), (5, 1, 'G5')],
    [(0, 3, 'G5'), (3, 1, 'E5'), (4, 1, 'D5'), (5, 1, 'B4')],
    [(0, 4, 'D#5'), (4, 1, 'B4'), (5, 1, 'A4')],
    [(0, 6, 'E5')],
    [(0, 3, 'C5'), (3, 2, 'E5'), (5, 1, 'G5')],
    [(0, 3, 'F#5'), (3, 1, 'E5'), (4, 1, 'D5'), (5, 1, 'B4')],
    [(0, 3, 'A4'), (3, 2, 'G4'), (5, 1, 'F#4')],
    [(0, 6, 'E4')],
]
B_MEL = [
    [(0, 3, 'D5'), (3, 3, 'B4')],
    [(0, 3, 'F#5'), (3, 2, 'E5'), (5, 1, 'D5')],
    [(0, 3, 'G5'), (3, 3, 'E5')],
    [(0, 3, 'E5'), (3, 3, 'D5')],
    [(0, 3, 'B5'), (3, 1, 'A5'), (4, 1, 'G5'), (5, 1, 'F#5')],
    [(0, 3, 'E5'), (3, 3, 'D5')],
    [(0, 3, 'D#5'), (3, 3, 'F#5')],
    [(0, 4, 'E5'), (4, 2, 'B4')],
]


def sway(bar, ch, harp=38, strings=28, bass=50, pad=0):
    b, arp, bed = H[ch]
    t0 = bar * BAR
    S.note(t0, BAR - 0.1, BASS, b, bass)
    seq = [arp[0], arp[1], arp[2], arp[4], arp[5], arp[3]]
    for i, k in enumerate(seq):
        S.note(t0 + i, 2.4, HARP, k, harp - (3 if i % 2 else 0))
    for k in bed:
        S.note(t0, BAR - 0.05, STR, k, strings)
        if pad:
            S.note(t0, BAR - 0.05, PAD, n(k) + 12, pad)


def melody(bar, cells, chan, vel, octave=0):
    for beat, dur, k in cells:
        S.note(bar * BAR + beat, dur - 0.05, chan, n(k) + 12 * octave, vel + (4 if beat == 0 else 0))


def crystals(bar, top='B6', vel=28):
    t = bar * BAR + 4.5
    for i, off in enumerate([-7, -3, 0]):
        S.note(t + i * 0.35, 0.45, CEL, n(top) + off, vel - i * 2)


bar = 0
for i in range(8):
    sway(bar, A_CH[i])
    melody(bar, A_MEL[i], VIB, 48)
    melody(bar, A_MEL[i], BSN, 36, octave=-1)
    if i in (3, 7):
        crystals(bar, 'G6' if i == 3 else 'E6')
    bar += 1
for i in range(8):
    sway(bar, A_CH[i], harp=34, strings=32, pad=18)
    melody(bar, A_MEL[i], VIB, 44)
    if i % 2 == 1:
        melody(bar, A_MEL[i][-1:], BSN, 32, octave=-1)
    bar += 1
for i in range(8):
    sway(bar, B_CH[i], harp=40, strings=34, pad=20)
    melody(bar, B_MEL[i], VIB, 50)
    melody(bar, B_MEL[i], CEL, 24, octave=1)
    bar += 1
for i in range(8):
    sway(bar, A_CH[i], harp=36, strings=30)
    melody(bar, A_MEL[i], VIB, 46)
    melody(bar, A_MEL[i], BSN, 34, octave=-1)
    if i == 7:
        for j, k in enumerate(['G5', 'E5', 'D5', 'B4', 'A4', 'G4']):
            S.note(bar * BAR + 3 + j * 0.45, 0.9, HARP, k, 32)
    bar += 1

loop_beats = bar * BAR
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/whiteout.mp3'
L, pad_s = render(
    S,
    {HARP: 46, VIB: 11, STR: 49, BASS: 43, BSN: 70, CEL: 8, PAD: 52},
    loop_beats,
    out,
    rt60=2.2,
    wet=0.32,
    pans={HARP: 44, VIB: 72, STR: 64, BASS: 58, BSN: 48, CEL: 88, PAD: 76},
    vols={HARP: 96, VIB: 88, STR: 72, BASS: 84, BSN: 78, CEL: 66, PAD: 58},
    warmth=5,
    even=0.45,
)
print(f'whiteout: {bar} bars, loop {L:.3f}s, pad {pad_s}s')