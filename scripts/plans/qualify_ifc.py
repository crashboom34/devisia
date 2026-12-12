"""Check the reference IFC and optionally write its triangulated slab as a standalone GLB."""
import argparse
import json
import struct
import time
from pathlib import Path

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.shape


def write_fixture_glb(path, slab, storey, vertices, faces):
    # IFC world coordinates are Z-up. glTF uses metres and Y-up.
    points = [(float(x), float(z), -float(y)) for x, y, z in vertices]
    positions = b"".join(struct.pack("<3f", *point) for point in points)
    indices = b"".join(struct.pack("<3I", *tri) for tri in faces)
    binary = positions + indices
    mins = list(map(min, zip(*points)))
    maxs = list(map(max, zip(*points)))
    document = {
        "asset":{"version":"2.0","generator":"Devizia - synthetic IFC4 feasibility"},
        "scene":0, "scenes":[{"nodes":[0]}],
        "nodes":[{"name":slab.Name,"mesh":0,"extras":{"ifcGuid":slab.GlobalId,"storey":storey.Name}}],
        "meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1,"mode":4}]}],
        "buffers":[{"byteLength":len(binary)}],
        "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":len(positions),"target":34962},
                       {"buffer":0,"byteOffset":len(positions),"byteLength":len(indices),"target":34963}],
        "accessors":[{"bufferView":0,"componentType":5126,"count":len(points),"type":"VEC3","min":mins,"max":maxs},
                     {"bufferView":1,"componentType":5125,"count":len(faces)*3,"type":"SCALAR"}],
    }
    meta = json.dumps(document,ensure_ascii=True,separators=(",",":")).encode()
    meta += b" " * (-len(meta) % 4)
    data = struct.pack("<I4s",len(meta),b"JSON") + meta + struct.pack("<I4s",len(binary),b"BIN\0") + binary
    path.write_bytes(struct.pack("<4sII",b"glTF",2,12+len(data)) + data)
    return len(faces)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--glb",type=Path)
    args = parser.parse_args()
    start = time.perf_counter()
    model = ifcopenshell.open(str(Path(__file__).resolve().parents[2] / "tests/fixtures/plans/dalle-reference.ifc"))
    slab, = model.by_type("IfcSlab")
    storey, = model.by_type("IfcBuildingStorey")
    assert slab.ContainedInStructure[0].RelatingStructure == storey
    settings = ifcopenshell.geom.settings()
    settings.set("use-world-coords",True)
    shape = ifcopenshell.geom.create_shape(settings, slab)
    verts = ifcopenshell.util.shape.get_vertices(shape.geometry)
    dims = (verts.max(axis=0) - verts.min(axis=0)).tolist()
    volume = ifcopenshell.util.shape.get_volume(shape.geometry)
    assert all(abs(a-b)<1e-8 for a,b in zip(dims,[6,4,.2],strict=True))
    assert abs(volume-4.8)<1e-8
    triangles = None
    if args.glb:
        triangles = write_fixture_glb(args.glb,slab,storey,verts,ifcopenshell.util.shape.get_faces(shape.geometry))
    print(json.dumps({"schema":model.schema,"storey":storey.Name,"guid":slab.GlobalId,
        "dimensions_m":dims,"volume_m3":volume,"vertices":len(verts),"glb_triangles":triangles,
        "time_ms":round((time.perf_counter()-start)*1000,1),"provider_calls":0}))


if __name__ == "__main__":
    main()
