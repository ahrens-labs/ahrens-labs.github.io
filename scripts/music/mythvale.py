"""Mythvale: a sunny fantasy map march in D mixolydian. Pizzicato strings bounce the beat, a recorder
carries the first verse, a pan flute answers in the second, the bridge lifts into G major with glockenspiel
sparkles, and the last verse brings everyone home before the loop."""
import sys

from render import Score, n, render

S = Score(bpm=108)
PIZZ, REC, FLT, STR, BASS, GLOCK = 0, 1, 2, 3, 4, 5
BAR = 4

H = {
    'D': ('D2', ['D3', 'F#3', 'A3', 'C4']),
    'G': ('G2', ['G3', 'B3', 'D4', 'F#4']),
    'A7': ('A1', ['G3', 'C#4', 'E4', 'G4']),
    'Bm': ('B1', ['B2', 'D4', 'F#4', 'A4']),
    'Em': ('E2', ['E3', 'G3', 'B3', 'D4']),
    'F#m': ('F#2', ['F#3', 'A3', 'C#4', 'E4']),
}

A_CH = ['D', 'G', 'A7', 'D', 'Bm', 'Em', 'A7', 'D']
B_CH = ['G', 'D', 'Em', 'G', 'Bm', 'F#m', 'G', 'A7']

A_MEL = [
    [(0, 1, 'A4'), (1, 1, 'D5'), (2, 1, 'E5'), (3, 1, 'F#5')],
    [(0, 2, 'G5'), (2, 1, 'E5'), (3, 1, 'D5')],
    [(0, 1, 'C#5'), (1, 1, 'E5'), (2, 1, 'G5'), (3, 1, 'A5')],
    [(0, 3, 'D5'), (3, 1, 'A4')],
    [(0, 1, 'F#5'), (1, 1, 'E5'), (2, 1, 'D5'), (3, 1, 'B4')],
    [(0, 2, 'G5'), (2, 1, 'B4'), (3, 1, 'A4')],
    [(0, 1.5, 'G5'), (1.5, 0.5, 'F#5'), (2, 1, 'E5'), (3, 1, 'C#5')],
    [(0, 4, 'D5')],
]
B_MEL = [
    [(0, 1, 'B4'), (1, 1, 'D5'), (2, 1, 'G5'), (3, 1, 'B5')],
    [(0, 2, 'A5'), (2, 1, 'F#5'), (3, 1, 'D5')],
    [(0, 1, 'G5'), (1, 1, 'B4'), (2, 1, 'A4'), (3, 1, 'G4')],
    [(0, 2, 'D5'), (2, 2, 'B4')],
    [(0, 1, 'D5'), (1, 1, 'F#5'), (2, 1, 'A5'), (3, 1, 'B5')],
    [(0, 2, 'A5'), (2, 1, 'G5'), (3, 1, 'F#5')],
    [(0, 1, 'G5'), (1, 1, 'B5'), (2, 1, 'D5'), (3, 1, 'G5')],
    [(0, 2, 'E5'), (2, 1, 'C#5'), (3, 1, 'A4')],
]


def bounce(bar, ch, pizz=50, bass=56, bed=24, glock=0):
    b, chord = H[ch]
    t = bar * BAR
    S.note(t, 0.9, BASS, b, bass)
    for beat in range(4):
        v = pizz - (4 if beat % 2 else 0)
        for k in chord:
            S.note(t + beat, 0.35, PIZZ, k, v)
    for k in chord:
        S.note(t, BAR - 0.05, STR, k, bed)
    if glock:
        S.note(t + 3.25, 0.4, GLOCK, n(chord[-1]) + 12, glock)


def melody(bar, cells, chan, vel, octave=0):
    for beat, dur, k in cells:
        S.note(bar * BAR + beat, dur - 0.05, chan, n(k) + 12 * octave, vel + (4 if beat == 0 else 0))


bar = 0
for i in range(8):
    bounce(bar, A_CH[i])
    melody(bar, A_MEL[i], REC, 56)
    bar += 1
for i in range(8):
    bounce(bar, A_CH[i], pizz=52, bed=28)
    melody(bar, A_MEL[i], FLT, 54)
    if i % 2 == 1:
        melody(bar, A_MEL[i][-1:], REC, 38, octave=-1)
    bar += 1
for i in range(8):
    bounce(bar, B_CH[i], pizz=54, bed=30, glock=28 if i % 2 == 0 else 0)
    melody(bar, B_MEL[i], REC, 58)
    melody(bar, B_MEL[i], GLOCK, 26, octave=1)
    bar += 1
for i in range(8):
    bounce(bar, A_CH[i], pizz=48, bed=26)
    melody(bar, A_MEL[i], REC, 52)
    melody(bar, A_MEL[i], FLT, 44, octave=-1)
    if i == 7:
        for j, k in enumerate(['F#5', 'E5', 'D5', 'B4', 'A4']):
            S.note(bar * BAR + 2.5 + j * 0.25, 0.3, PIZZ, k, 44)
    bar += 1

loop_beats = bar * BAR
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/mythvale.mp3'
L, pad_s = render(
    S,
    {PIZZ: 45, REC: 74, FLT: 75, STR: 49, BASS: 43, GLOCK: 9},
    loop_beats,
    out,
    rt60=1.7,
    wet=0.26,
    pans={PIZZ: 58, REC: 42, FLT: 74, STR: 66, BASS: 60, GLOCK: 86},
    vols={PIZZ: 94, REC: 100, FLT: 82, STR: 68, BASS: 90, GLOCK: 64},
    warmth=4,
    even=0.4,
)
print(f'mythvale: {bar} bars, loop {L:.3f}s, pad {pad_s}s')