"""Read-only PAL3 RST archives. All paths inside a pack are display names only."""
from dataclasses import dataclass
from mmap import mmap, ACCESS_READ
from pathlib import Path
from struct import Struct

import lzokay

HEADER = Struct("<32I")
ROW = Struct("<7I")
MAX_DECODED = 64 * 1024 * 1024


@dataclass(frozen=True, slots=True)
class Entry:
    path: str
    offset: int
    packed: int
    size: int
    compressed: bool


def index(path: Path) -> list[Entry]:
    with path.open("rb") as f, mmap(f.fileno(), 0, access=ACCESS_READ) as data:
        if len(data) < HEADER.size:
            raise ValueError("文件头不完整")
        h = HEADER.unpack_from(data)
        table, start, count = h[2], h[3], h[8]
        if h[:2] != (0x1A545352, 1):
            raise ValueError("不是 PAL3 RST v1 资源包")
        if not (HEADER.size <= table <= table + count * ROW.size <= start <= len(data)):
            raise ValueError("索引表越界")
        names = {}
        files = []
        for i in range(count):
            key, flags, parent, pos, packed, size, extra = ROW.unpack_from(data, table + i * ROW.size)
            if not flags & 1 or flags & 0x10:
                continue
            end = pos + packed
            if pos < start or end + extra > len(data) or not 0 < extra <= 4096:
                raise ValueError(f"条目 {i} 越界")
            stop = data.find(b"\0", end, end + extra)
            if stop < 0 or key in names:
                raise ValueError(f"条目 {i} 名称无效或 CRC 冲突")
            names[key] = (parent, data[end:stop].decode("gb18030", errors="replace"))
            if not flags & 2:
                compressed = not flags & 0x10000
                files.append((key, pos, packed, size if compressed else packed, compressed))

    def full_name(key):
        parts = []
        seen = set()
        while key:
            if key in seen or key not in names:
                raise ValueError(f"目录链无效 {key:08x}")
            seen.add(key)
            key, name = names[key]
            parts.append(name)
        return "/".join(reversed(parts))

    return sorted((Entry(full_name(k), *fields) for k, *fields in files),
                  key=lambda e: e.path.casefold())


def read(path: Path, entry: Entry, start=0, end=None) -> bytes:
    """Read [start, end) without crossing the entry boundary."""
    if end is None:
        end = entry.size
    if not 0 <= start <= end <= entry.size:
        raise ValueError("读取范围无效")
    if entry.compressed and max(entry.size, entry.packed) > MAX_DECODED:
        raise ValueError("压缩条目过大")
    length = entry.packed if entry.compressed else end - start
    with path.open("rb") as f:
        f.seek(entry.offset + (0 if entry.compressed else start))
        block = f.read(length)
    if len(block) != length:
        raise ValueError("数据不完整")
    if not entry.compressed:
        return block
    decoded = lzokay.decompress(block, entry.size)
    if len(decoded) != entry.size:
        raise ValueError("解压长度不匹配")
    return decoded[start:end]
