"""Convert Natural Earth 110m public-domain land polygons to a compact SVG path."""
from hashlib import sha256
from pathlib import Path
import struct
import sys
import zipfile

DIGEST = "1926c621afd6ac67c3f36639bb1236134a48d82226dc675d3e3df53d02d2a3de"


def convert(archive: Path) -> str:
    if sha256(archive.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Unexpected Natural Earth archive")
    with zipfile.ZipFile(archive) as source:
        data = source.read("ne_110m_land.shp")
    offset = 100
    rings = []
    while offset < len(data):
        size = struct.unpack_from(">i", data, offset + 4)[0] * 2
        start = offset + 8
        offset = start + size
        if struct.unpack_from("<i", data, start)[0] != 5:
            raise ValueError("Expected land polygons")
        parts, count = struct.unpack_from("<ii", data, start + 36)
        indices = (*struct.unpack_from(f"<{parts}i", data, start + 44), count)
        points = struct.iter_unpack("<dd", data[start + 44 + 4 * parts:offset])
        coords = [f"{round((180 + lon)*10)},{round((90 - lat)*10)}" for lon, lat in points]
        for a, b in zip(indices, indices[1:]):
            rings.append("M" + " ".join(coords[a:b]) + "Z")
    return "".join(rings)


if __name__ == "__main__":
    target = Path("apps/web/src/lib/land.json")
    target.write_text('"' + convert(Path(sys.argv[1])) + '"\n', encoding="ascii", newline="\n")
