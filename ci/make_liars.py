# Builds three test streams out of ci/fixtures/cmaf whose pieces claim a longer video than they hold (6 s of picture and sound,
# 18 s claimed), the way X's pieces do. Pieces that stay as they are, are taken from ../cmaf/ by the lists.
#   liar-a: the lengths in the start pieces' headers (mvhd, tkhd, mdhd)
#   liar-b: a "whole length" entry for the pieces (mehd) in the start pieces
#   liar-c: the last picture and the last bit of sound claim to last 12 s longer
# Run from the repo's top folder: python3 ci/make_liars.py
import os, struct, re
SRC = 'ci/fixtures/cmaf/'
LIE = 18                                               # seconds

def boxes(b, a, e):
    while a + 8 <= e:
        n, t = struct.unpack('>I4s', b[a:a + 8])
        yield t.decode('latin1'), a, a + n
        a += n
def find(b, path, a=0, e=None):
    e = len(b) if e is None else e
    for t, p, q in boxes(b, a, e):
        if t == path[0]: return (p, q) if len(path) == 1 else find(b, path[1:], p + 8, q)
    raise KeyError(path)
def u32(b, at): return struct.unpack('>I', b[at:at + 4])[0]
def put(b, at, v): b[at:at + 4] = struct.pack('>I', v)
def grow(b, path, by):                                 # every box on the way gets longer
    for i in range(1, len(path) + 1):
        p, _ = find(b, path[:i]); put(b, p, u32(b, p) + by)

def header_lie(name):
    b = bytearray(open(SRC + name, 'rb').read())
    mv, _ = find(b, ['moov', 'mvhd']); tk, _ = find(b, ['moov', 'trak', 'tkhd']); md, _ = find(b, ['moov', 'trak', 'mdia', 'mdhd'])
    assert b[mv + 8] == 0 and b[tk + 8] == 0 and b[md + 8] == 0
    put(b, mv + 24, LIE * u32(b, mv + 20)); put(b, tk + 28, LIE * u32(b, mv + 20)); put(b, md + 24, LIE * u32(b, md + 20))
    return bytes(b)
def mehd_lie(name):
    b = bytearray(open(SRC + name, 'rb').read())
    mv, _ = find(b, ['moov', 'mvhd']); ex, _ = find(b, ['moov', 'mvex'])
    b[ex + 8:ex + 8] = struct.pack('>I4sII', 16, b'mehd', 0, LIE * u32(b, mv + 20))
    grow(b, ['moov', 'mvex'], 16)
    return bytes(b)
def last_lie(name, timescale):                         # the piece's samples get their lengths written out; the last one lies
    b = bytearray(open(SRC + name, 'rb').read())
    p, q = find(b, ['sidx']); del b[p:q]               # the piece's table of contents would no longer fit; nothing needs it
    tf, _ = find(b, ['moof', 'traf', 'tfhd']); tr, te = find(b, ['moof', 'traf', 'trun'])
    assert u32(b, tf + 8) & 0xFFFFFF == 0x020038
    usual = u32(b, tf + 16)
    flags = u32(b, tr + 8) & 0xFFFFFF; count = u32(b, tr + 12)
    assert flags & 1 and not flags & 0x100
    head = tr + 16 + 4 + (4 if flags & 4 else 0)
    each = (te - head) // count
    assert each * count == te - head
    rows = b''.join(struct.pack('>I', usual + (LIE - 6) * timescale if i == count - 1 else usual) + bytes(b[head + i * each:head + (i + 1) * each]) for i in range(count))
    b[head:te] = rows
    put(b, tr + 8, flags | 0x100); put(b, tr + 16, u32(b, tr + 16) + 4 * count)
    grow(b, ['moof', 'traf', 'trun'], 4 * count)
    return bytes(b)

def build(name, files):
    out = 'ci/fixtures/' + name + '/'
    os.makedirs(out, exist_ok=True)
    for f, data in files.items(): open(out + f, 'wb').write(data)
    for lst in ('master.m3u8', 'p_0.m3u8', 'p_1.m3u8'):
        text = open(SRC + lst).read()
        text = re.sub(r'(?m)^((?:init|s)_[\w.]+)$', lambda m: m.group(1) if m.group(1) in files else '../cmaf/' + m.group(1), text)
        text = re.sub(r'URI="(init_[\w.]+)"', lambda m: 'URI="%s"' % (m.group(1) if m.group(1) in files else '../cmaf/' + m.group(1)), text)
        open(out + lst, 'w').write(text)

build('liar-a', {f: header_lie(f) for f in ('init_0.mp4', 'init_1.mp4')})
build('liar-b', {f: mehd_lie(f) for f in ('init_0.mp4', 'init_1.mp4')})
build('liar-c', {'s_0_3.m4s': last_lie('s_0_3.m4s', 44100), 's_1_2.m4s': last_lie('s_1_2.m4s', 12288)})
