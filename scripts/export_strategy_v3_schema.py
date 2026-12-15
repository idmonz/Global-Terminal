"""Export the editor-facing structural schema. Python validator enforces cross-node rules."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if __name__ == "__main__":
    sys.path.insert(0, str(ROOT))

from lib.orbit_ast import CAPABILITIES, LOGIC, SCALARS, VERSION, example
from lib.orbit_data import CRYPTO

OUTPUT = ROOT / "static" / "strategy-v3.schema.json"


def _object(fields):
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


def _integer(lo, hi):
    return {"type": "integer", "minimum": lo, "maximum": hi}


def schema():
    caps = CAPABILITIES
    tf = {"enum": caps["frames"]}
    root = _object(
        {
            "schema_version": {"const": VERSION},
            "strategy_id": {"type": "string", "pattern": "^rule-[a-z0-9-]{1,26}$"},
            "title": {"type": "string", "pattern": "^[가-힣A-Za-z0-9 _-]{1,50}$"},
            "version": _integer(1, 32),
            "symbol": {"enum": list(CRYPTO)},
            "requires": {"const": caps["requires"]},
            "cadence": tf,
            "root": {"$ref": "#/$defs/node"},
        }
    )
    nodes = []
    scalars = []
    for kind in (*LOGIC, *SCALARS):
        fields = {"id": {"type": "string", "pattern": "^[a-z][a-z0-9_-]{0,31}$"}, "type": {"const": kind}}
        if kind in SCALARS:
            fields["unit"] = {"const": "ticks"}
            if kind == "literal":
                fields["value"] = _integer(0, 2**53 - 1)
            elif kind == "field_ref":
                fields.update(tf=tf, field={"enum": caps["fields"]})
            else:
                fields.update(
                    tf=tf,
                    indicator={"enum": caps["indicators"]},
                    period=_integer(2, caps["limits"]["period"]),
                )
            scalars.append(_object(fields))
        else:
            lower = upper = 1
            ref = "node"
            if kind in ("all", "any"):
                upper = caps["limits"]["nodes"]
            if kind in ("compare", "cross"):
                lower = upper = 2
                ref = "scalar"
                fields["op"] = {"enum": caps["operators"]}
            if kind == "sequence":
                lower = upper = 2
            if kind in ("sequence", "within"):
                fields["bars"] = _integer(1, caps["limits"]["bars"])
            fields["children"] = {
                "type": "array",
                "items": {"$ref": "#/$defs/" + ref},
                "minItems": lower,
                "maxItems": upper,
            }
            nodes.append(_object(fields))
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "ORBIT StrategySpec v3",
        "description": "Structural validation only. Server enforces id uniqueness, depth, budget, cadence and units.",
        **root,
        "$defs": {"node": {"oneOf": nodes}, "scalar": {"oneOf": scalars}},
        "examples": [example()],
    }


if __name__ == "__main__":
    OUTPUT.write_text(
        json.dumps(schema(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
