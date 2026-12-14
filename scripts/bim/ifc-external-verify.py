#!/usr/bin/env python3
"""Independent, offline IFC4X3 reader check for the bounded Devisia fixture."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
from pathlib import Path
from typing import Any

import ifcopenshell
import ifcopenshell.geom
import ifcopenshell.util.element
import ifcopenshell.util.unit
import ifcopenshell.validate


def mesh_volume(shape: Any) -> float:
    vertices = shape.geometry.verts
    faces = shape.geometry.faces
    total = 0.0
    for index in range(0, len(faces), 3):
        a = faces[index] * 3
        b = faces[index + 1] * 3
        c = faces[index + 2] * 3
        ax, ay, az = vertices[a : a + 3]
        bx, by, bz = vertices[b : b + 3]
        cx, cy, cz = vertices[c : c + 3]
        total += (
            ax * (by * cz - bz * cy)
            - ay * (bx * cz - bz * cx)
            + az * (bx * cy - by * cx)
        ) / 6.0
    return abs(total)


def close(actual: float, expected: float, tolerance: float = 1e-5) -> bool:
    return math.isfinite(actual) and abs(actual - expected) <= max(tolerance, abs(expected) * 1e-6)


def quantity(psets: dict[str, Any], set_name: str, name: str) -> float:
    value = psets.get(set_name, {}).get(name)
    if not isinstance(value, (int, float)) or not math.isfinite(float(value)):
        raise ValueError(f"missing quantity {set_name}.{name}")
    return float(value)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("ifc", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    if args.output.exists() or args.output.is_symlink():
        parser.error("Choose an unused receipt file.")
    if not args.ifc.is_file() or args.ifc.is_symlink() or not 0 < args.ifc.stat().st_size <= 8 * 1024**2:
        parser.error("Bounded synthetic IFC file required.")
    digest = hashlib.sha256(args.ifc.read_bytes()).hexdigest()
    model = ifcopenshell.open(str(args.ifc))
    validation_logger = ifcopenshell.validate.json_logger()
    ifcopenshell.validate.validate(model, validation_logger, express_rules=True)
    settings = ifcopenshell.geom.settings()
    settings.set(settings.USE_WORLD_COORDS, True)
    products = [
        *model.by_type("IfcWall"), *model.by_type("IfcOpeningElement"),
        *model.by_type("IfcSlab"), *model.by_type("IfcRoof"), *model.by_type("IfcSpace"),
    ]
    checks: list[dict[str, Any]] = []
    volumes: dict[int, float] = {}
    failures: list[str] = []
    # World-space oracles from the two reference drawings, independent of IFC quantities.
    expected_bounds = {
        "sud": (0, 0, 0, 10.8, .2, 2.8),
        "est": (10.6, 0, 0, 10.8, 6.4, 2.8),
        "nord": (0, 6.2, 0, 10.8, 6.4, 2.8),
        "ouest": (0, 0, 0, .2, 6.4, 2.8),
        "sejour": (0, 0, 0, 10.8, 6.4, 2.8),
        "dalle": (0, 0, -.18, 10.8, 6.4, 0),
        "toit": (0, 0, 3.12, 10.8, 6.4, 3.28),
        "B01": (.85, -.01, 0, 4.45, .21, 2.38),
        "P01": (5.30, -.01, 0, 6.36, .21, 2.38),
        "B02": (7.15, -.01, .60, 9.85, .21, 2.38),
    }
    found = set()
    for product in products:
        shape = ifcopenshell.geom.create_shape(settings, product)
        volume = mesh_volume(shape)
        volumes[product.id()] = volume
        name = ifcopenshell.util.element.get_pset(product, "Pset_DevisiaExchange", "DevisiaId")
        vertices = shape.geometry.verts
        bounds = [round(op(vertices[i::3]), 6) for op in (min, max) for i in range(3)]
        if name in found or name not in expected_bounds or not all(
            close(measured, expected) for measured, expected in zip(bounds, expected_bounds[name])
        ):
            failures.append(f"world_bounds:{product.id()}")
        found.add(name)
        checks.append({"entity": product.is_a(), "stepId": product.id(), "guid": product.GlobalId,
                       "meshVolumeM3": volume, "boundsM": bounds, "elementId": name})

    if found != set(expected_bounds) or len(model.by_type("IfcBuildingStorey")) != 1:
        failures.append("expected_objects")
    if hashlib.sha256(args.ifc.read_bytes()).hexdigest() != digest:
        failures.append("ifc_changed")
    if validation_logger.statements:
        failures.append(f"schema_validation:{len(validation_logger.statements)}")
    schema = model.schema_identifier
    if schema != "IFC4X3_ADD2":
        failures.append(f"schema={schema}")
    unit_scale = ifcopenshell.util.unit.calculate_unit_scale(model)
    if not close(unit_scale, 1.0, 1e-12):
        failures.append(f"unit_scale={unit_scale}")

    roots = model.by_type("IfcRoot")
    guids = [root.GlobalId for root in roots]
    if len(guids) != len(set(guids)) or any(not re.fullmatch(r"[0-3][0-9A-Za-z_$]{21}", guid or "") for guid in guids):
        failures.append("invalid_or_duplicate_guid")

    openings = model.by_type("IfcOpeningElement")
    voids = model.by_type("IfcRelVoidsElement")
    if len(openings) != len(voids) or any(len(opening.VoidsElements) != 1 for opening in openings):
        failures.append("opening_void_relation")

    for wall in model.by_type("IfcWall"):
        psets = ifcopenshell.util.element.get_psets(wall, qtos_only=True)
        gross = quantity(psets, "Qto_WallBaseQuantities", "GrossArea")
        net = quantity(psets, "Qto_WallBaseQuantities", "NetArea")
        expected_net = gross - sum(
            quantity(ifcopenshell.util.element.get_psets(relation.RelatedOpeningElement, qtos_only=True),
                     "Qto_OpeningElementBaseQuantities", "Area")
            for relation in wall.HasOpenings
        )
        if not close(net, expected_net):
            failures.append(f"wall_net_area:{wall.id()}")
        expected_volume = quantity(psets, "Qto_WallBaseQuantities", "NetVolume")
        if not close(volumes[wall.id()], expected_volume):
            failures.append(f"wall_mesh_volume:{wall.id()}:{volumes[wall.id()]}:{expected_volume}")

    for plate in [*model.by_type("IfcSlab"), *model.by_type("IfcRoof")]:
        psets = ifcopenshell.util.element.get_psets(plate, qtos_only=True)
        expected_volume = quantity(psets, "Qto_SlabBaseQuantities", "NetVolume")
        thickness = quantity(psets, "Qto_SlabBaseQuantities", "Thickness")
        projected = quantity(psets, "Qto_SlabBaseQuantities", "ProjectedArea")
        if not close(expected_volume, thickness * projected) or not close(volumes[plate.id()], expected_volume):
            failures.append(f"plate_volume:{plate.id()}")

    for space in model.by_type("IfcSpace"):
        psets = ifcopenshell.util.element.get_psets(space, qtos_only=True)
        expected_volume = quantity(psets, "Qto_SpaceBaseQuantities", "NetVolume")
        if not close(volumes[space.id()], expected_volume):
            failures.append(f"space_mesh_volume:{space.id()}")

    report = {
        "reader": "IfcOpenShell",
        "sourceSha256": digest,
        "ifcopenshellVersion": ifcopenshell.version,
        "schemaIdentifier": schema,
        "unitScaleToMetre": unit_scale,
        "schemaValidationErrors": validation_logger.statements,
        "counts": {
            "storeys": len(model.by_type("IfcBuildingStorey")),
            "spaces": len(model.by_type("IfcSpace")),
            "walls": len(model.by_type("IfcWall")),
            "openings": len(openings),
            "slabs": len(model.by_type("IfcSlab")),
            "roofs": len(model.by_type("IfcRoof")),
            "voidRelations": len(voids),
        },
        "geometry": checks,
        "failures": failures,
        "status": "PASS" if not failures else "FAIL",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8", newline="\n") as receipt:
        json.dump(report, receipt, ensure_ascii=False, indent=2)
        receipt.write("\n")
    print(json.dumps({"status": report["status"], "output": str(args.output), "failures": failures}, ensure_ascii=False))
    return 0 if not failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
