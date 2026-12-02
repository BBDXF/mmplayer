#!/usr/bin/env python3
"""Overwrite DT_RUNPATH/DT_RPATH string of an ELF in place (new value must fit). Usage: set_runpath.py ELF VALUE"""
import struct, sys
path, val = sys.argv[1], sys.argv[2].encode()
d = bytearray(open(path, 'rb').read())
assert d[:4] == b'\x7fELF' and d[4] == 2, "ELF64 only"
shoff, shentsize, shnum = struct.unpack_from('<Q', d, 0x28)[0], *struct.unpack_from('<HH', d, 0x3a)
secs = [struct.unpack_from('<IIQQQQIIQQ', d, shoff + i * shentsize) for i in range(shnum)]
for s in secs:
    if s[1] == 6:  # SHT_DYNAMIC
        strtab = secs[s[6]]
        for o in range(s[4], s[4] + s[5], 16):
            tag, v = struct.unpack_from('<qQ', d, o)
            if tag in (15, 29):
                so = strtab[4] + v
                e = d.index(0, so)
                if len(val) > e - so:
                    sys.exit("new runpath longer than existing; install patchelf")
                d[so:e] = val + b'\0' * (e - so - len(val))
                struct.pack_into('<q', d, o, 29)
                open(path, 'wb').write(d); sys.exit(0)
sys.exit("no RPATH/RUNPATH entry found; install patchelf")
