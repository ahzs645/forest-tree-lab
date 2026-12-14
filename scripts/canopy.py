"""Extract two 100 m BC canopy samples from LidarBC LAZ files, offline.

Usage: python scripts/canopy.py /path/to/directory/with/original/files
Requires laspy[lazrs], numpy, pyproj and scipy. See NOTICE.md for sources.
"""
import argparse
import hashlib
import json
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer
from scipy.interpolate import LinearNDInterpolator
from scipy.ndimage import distance_transform_edt

SITES = {
    "tabor": ((1228890, 992198), "093g088_3_4_2", "20240710_20240710",
              "aa707887aa9d24d0edc9b7af41838a00a69f0f9f143cc95e72b1a2ec89cdfe42"),
    "purden": ((1266552, 999241), "093h091_1_4_1", "20250525_20250528",
               "342856a3f31ab65cb12eef43d7470c9132aa180c7906f6c822deeee490d258ac"),
}


def extract(directory, centre, sheet, dates, digest):
    name = f"bc_{sheet}_xyes_8_utm10_{dates}.laz"
    url = f"https://nrs.objectstore.gov.bc.ca/gdwuts/093/{sheet[:4]}/{dates[:4]}/pointcloud/{name}"
    path = directory / name
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise ValueError(f"Unexpected bytes for {url}")
    # Crop before transforming the selected points back into the VRI grid.
    x0, y0 = Transformer.from_crs(3153, 3157, always_xy=True).transform(*centre)
    to_bc = Transformer.from_crs(3157, 3153, always_xy=True)
    points = []
    with laspy.open(path) as f:
        if f.header.parse_crs().sub_crs_list[0].to_epsg() != 3157:
            raise ValueError("Expected NAD83(CSRS) / UTM zone 10N")
        for c in f.chunk_iterator(1_000_000):
            mask = (np.abs(np.asarray(c.x)-x0) <= 80) & (np.abs(np.asarray(c.y)-y0) <= 80)
            if not mask.any():
                continue
            p = c[mask]
            x, y = to_bc.transform(p.x, p.y)
            x, y = x-centre[0], y-centre[1]
            keep = ((np.abs(x) < 60) & (np.abs(y) < 60) & (p.withheld == 0)
                    & ~np.isin(p.classification, [7, 18]))
            points.append(np.column_stack((x, y, p.z, p.classification))[keep])
    x, y, z, cls = np.concatenate(points).T
    col, row = (x+60).astype(int), (y+60).astype(int)
    cell = row*120+col
    # Average ground returns in each 1 m pixel. Interpolate inside the hull
    # only, within 4 m of classified ground. Unknown is distinct from a gap.
    ground = cls == 2
    counts = np.bincount(cell[ground], minlength=120**2)
    mean = np.bincount(cell[ground], z[ground], minlength=120**2) / np.maximum(1, counts)
    valid = counts.reshape(120, 120) > 0
    r, c = np.where(valid)
    surface = LinearNDInterpolator((c+.5, r+.5), mean[counts > 0])
    height = z - surface(x+60, y+60)
    good = np.isfinite(height) & (height < 80) & (height >= -1)
    chm = np.full(120**2, -np.inf)
    np.maximum.at(chm, cell[good], np.maximum(0, height[good]))
    chm = chm.reshape(120, 120)
    chm[(distance_transform_edt(~valid) > 4) | ~np.isfinite(chm)] = np.nan
    plot = chm[10:110, 10:110]
    # Every sample combines 25 pixels. Keep cells with at least 80% coverage.
    blocks = plot.reshape(20, 5, 20, 5).transpose(0, 2, 1, 3).reshape(400, 25)
    cells = []
    for block in blocks:
        measured = block[np.isfinite(block)]
        if len(measured) < 20:
            cells.append(None)
        else:
            cells.append([round(float(np.percentile(measured, 90))*10),
                          int((measured >= 4).sum()), len(measured)])
    return dict(centre3153=centre, source=url, sha256=digest, dates=dates.split('_'),
                measuredPixels=int(np.isfinite(plot).sum()), gapPixels=int((plot < 4).sum()),
                mask=["".join("?" if not np.isfinite(z) else "." if z < 4 else "#"
                              for z in row) for row in plot], cells=cells)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    destination = Path(__file__).resolve().parents[1] / "src" / "canopy.json"
    args = parser.parse_args()
    results = {}
    for site, config in SITES.items():
        result = extract(args.directory, *config)
        print(site, result["measuredPixels"], result["gapPixels"], result["cells"].count(None), flush=True)
        results[site] = result
    destination.write_text(json.dumps(results, separators=(",", ":"))+"\n")
