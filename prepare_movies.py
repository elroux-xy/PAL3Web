"""Warm the local cutscene cache from BIK, without starting a web server."""
import argparse
from time import perf_counter

from pal3.game import opening
import server
from pal3.game import title_games


def prepare(include_mp4=False):
    started = perf_counter()
    for crf in ([30, None] if include_mp4 else [30]):
        total = 0
        kind = "MP4" if crf is None else f"WebM CRF {crf}"
        for index, (name, pack) in enumerate(title_games.MOVIES.items(), 1):
            begin = perf_counter()
            path = opening.film(server.DATA, server.named_pack(pack), name, crf=crf)
            size = path.stat().st_size
            total += size
            if perf_counter()-begin >= 0.1:
                print(f"{index}/{len(title_games.MOVIES)} {name}{path.suffix} {size} bytes", flush=True)
        print(f"{kind}: {len(title_games.MOVIES)} files, {total} bytes, {perf_counter()-started:.1f}s elapsed", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--with-mp4", action="store_true", help="also prepare all compatibility copies")
    prepare(parser.parse_args().with_mp4)
