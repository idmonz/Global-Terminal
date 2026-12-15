"""Static research scenarios. No provider observations or vendor assets."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from lib.orbit_data import ROOT, canonical, iso, epoch
from lib.war_room_map import _build_marker

SCENARIOS = [
    ("Panama", 9, -79, "Freight", "Canal capacity review"),
    ("California", 36, -120, "Seismic", "Inland earthquake scenario"),
    ("Chile", -31, -71, "Seismic", "Copper corridor stress"),
    ("Iceland", 64, -19, "Volcano", "Air freight diversion"),
    ("North Sea", 58, 2, "Energy", "Offshore supply interruption"),
    ("Singapore", 1, 104, "Freight", "Strait congestion"),
    ("Japan", 36, 140, "Seismic", "Port capacity stress"),
    ("Australia", -23, 133, "Fire", "Rail corridor advisory"),
    ("West Africa", 5, 1, "Energy", "Terminal throughput review"),
    ("Indonesia", -7, 110, "Volcano", "Ash cloud scenario"),
    ("Gulf Coast", 28, -90, "Storm", "Refinery outage scenario"),
    ("Unknown", None, None, "Freight", "Unlocated transport report"),
]


def markers():
    result = []
    for i, (region, lat, lon, layer, title) in enumerate(SCENARIOS):
        t = epoch("2026-06-02T12:00:00Z") + 86400*i
        identity = f"scenario-v1-{i:02d}"
        family = "USGS" if layer == "Seismic" else "EONET" if layer in ("Volcano", "Storm", "Fire") else "Static"
        row = dict(event_id=identity, title=title, provider=family + " scenario", timestamp=iso(t),
                   lat=lat, lon=lon, region=region, domain=layer, source_status="proxy/static",
                   fetched_at=iso(t+1800), data_gap="Synthetic exercise. No provider observation or measured impact.")
        marker = _build_marker(row, [], {}) or {**row, "marker_id": None}
        marker.update(layer_ids=[layer], region=region, coordinate_method="Static proxy" if lat is not None else "Unknown",
                      available_at=iso(t+3600), related_asset_node_ids=[
                          "commodity:wti-crude" if layer in ("Energy", "Freight", "Storm") else "index:sp500"])
        result.append(marker)
    return result


if __name__ == "__main__":
    (ROOT/"static/orbit-world-v1.json").write_bytes(canonical(markers()) + b"\n")
