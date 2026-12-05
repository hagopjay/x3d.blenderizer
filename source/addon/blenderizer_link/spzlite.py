"""SPZ (versions 2 and 3) to arrays: count, positions, opacities, colour (SH), scales and, with full=True, rotations
(x y z w) and the higher SH. Blender's proxy needs only the first group; the hub's USD splat layer needs all of it. Version 3 changed only the rotation encoding (4 bytes
"smallest three" instead of 3 bytes x y z), so the other fields read the same in both. Used for files x3dnv.spz
(version 2 only) refuses, such as World Labs Marble's v3 exports. Layout as x3d.wgpu's spz.rs documents it."""
import gzip
import struct

import numpy as np

MAGIC = 0x5053474E


class Cloud:
    def __init__(self, **kw):
        self.__dict__.update(kw)


def _smallest_three(u):
    """v3 rotations: per u32, 2 bits name the largest component, then three 10-bit (sign + 9-bit magnitude / sqrt 2)
    values for the others, highest index first; the largest is sqrt(1 - sum of squares). As x3d.wgpu's spz.rs."""
    u = u.astype(np.uint64)
    largest = (u >> np.uint64(30)).astype(np.int64)
    q = np.zeros((len(u), 4))
    comp, mask = u.copy(), np.uint64(511)
    ssum = np.zeros(len(u))
    for i in (3, 2, 1, 0):
        skip = largest == i
        mag = (comp & mask).astype(np.float64)
        neg = ((comp >> np.uint64(9)) & np.uint64(1)).astype(bool)
        v = (1 / np.sqrt(2)) * mag / 511.0
        v = np.where(neg, -v, v)
        q[:, i] = np.where(skip, 0.0, v)
        ssum += np.where(skip, 0.0, v * v)
        comp = np.where(skip, comp, comp >> np.uint64(10))
    q[np.arange(len(u)), largest] = np.sqrt(np.maximum(0.0, 1.0 - ssum))
    return q


def decode(data, full=False):
    raw = gzip.decompress(data)
    magic, version, n, degree, fbits, flags, _ = struct.unpack_from("<IIIBBBB", raw, 0)
    if magic != MAGIC:
        raise ValueError("not SPZ: magic %#x" % magic)
    if version not in (2, 3):
        raise ValueError("SPZ version %d: 2 and 3 are read here" % version)
    k = (degree + 1) ** 2 - 1
    rot = 4 if version >= 3 else 3
    sizes = [n * 9, n, n * 3, n * 3, n * rot, n * k * 3]
    if 16 + sum(sizes) != len(raw):
        raise ValueError("SPZ body is %d bytes, expected %d" % (len(raw) - 16, sum(sizes)))
    at, parts = 16, []
    for s in sizes:
        parts.append(np.frombuffer(raw, np.uint8, s, at))
        at += s
    pos_b, alpha, color, scale, rot_b, sh_b = parts
    pb = pos_b.reshape(n, 3, 3).astype(np.int32)
    v = pb[..., 0] | (pb[..., 1] << 8) | (pb[..., 2] << 16)
    v = np.where(v & 0x800000, v - (1 << 24), v)
    dc = (color.reshape(n, 3).astype(np.float64) / 255 - 0.5) / 0.15
    extra = {}
    if full:
        if version >= 3:
            rotations = _smallest_three(rot_b.view("<u4"))
        else:
            xyz = rot_b.reshape(n, 3).astype(np.float64) / 127.5 - 1.0
            rotations = np.concatenate([xyz, np.sqrt(np.maximum(0.0, 1.0 - (xyz * xyz).sum(1, keepdims=True)))], 1)
        rest = (sh_b.astype(np.float64) - 128) / 128
        extra = {"rotations": rotations, "sh_rest": rest.reshape(n, k, 3)}
    return Cloud(**extra, n=n, version=version, degree=degree, positions=v.astype(np.float64) / (1 << fbits),
                 opacities=alpha.astype(np.float64) / 255, sh=dc[:, None, :],
                 scales=np.exp(scale.reshape(n, 3).astype(np.float64) / 16 - 10))
