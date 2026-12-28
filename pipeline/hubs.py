"""Towns where paths meet, and what each path stops at there: `hubs` and `paths[].visits` of the journey (docs/journey-format.md).

hubs.json is written by hand. The id of a building among the stops of a visit stands for all of its rooms, in their order: an order given in
the studio wins. Everything else follows from it here: the order of path.stops, and `when` of a building that is only seen once the path has
come back. Called right after buildings.lay by build_journey.py and progress.py.
"""
import json, os

HAND = os.path.join(os.environ.get("CAMINO_FITS") or os.path.dirname(os.path.abspath(__file__)), "hubs.json")


def lay(journey, hand=None, say=print):
    """Changes the journey. Twice is the same as once. A mistake in hubs.json stops it; what an answer in the studio can lead to is only said."""
    if hand is None:
        hand = json.load(open(HAND, encoding="utf8")) if os.path.exists(HAND) else {}
    towns, rooms = hand.get("hubs", []), {b["id"]: b for b in journey.get("buildings", [])}
    places = {p["id"]: p for p in journey["places"]}; days = {s["id"]: s for s in journey["stages"]}
    ids = [*places, *days, *rooms, *(h["id"] for h in towns), *(v["id"] for row in hand.get("visits", {}).values() for v in row if "id" in v)]
    if twice := sorted({i for i in ids if ids.count(i) > 1}): raise ValueError(f"the same id is there twice: {', '.join(twice)}")
    for b in rooms.values(): b["when"] = "passing"
    for path in journey["paths"]:
        path.pop("visits", None); order = {s: i for i, s in enumerate(path.get("stages", []))}; row, met = [], set()
        for v in hand.get("visits", {}).get(path.get("id"), []):
            day = v.get("after") or v.get("before")
            if v["hub"] not in {h["id"] for h in towns}: raise ValueError(f"no such town: {v['hub']}")
            if day not in order: raise ValueError(f"{path['id']} has no day {day}")
            if "before" in v and (order[day] or "after" in v or v.get("stops")): raise ValueError(f"{path['id']}: `before` is for the first day only, and has no stops: those belong to that day")
            stops = []
            for i in v.get("stops", []):
                if i not in rooms and i not in places: say(f"{i}: neither a scan nor a building that is there, so it is left out in {v['hub']}")
                for r in rooms[i]["stops"] if i in rooms else [i]:
                    if r in met: say(f"{r}: is in a visit already, the first one counts")
                    elif r in path["stops"]: stops.append(r); met.add(r)
                    elif r in places: say(f"{r}: not shown, so it is left out in {v['hub']}")
            if v.get("stops") and not stops:
                say(f"{v.get('id') or v['hub']}: nothing is left to see there after {day}")
                if v.get("id"): continue
            row.append({**{k: x for k, x in v.items() if k != "stops"}, **({"stops": stops} if stops else {})})
        for b in rooms.values():
            there = [r for r in b["stops"] if r in path["stops"]]
            if met & set(there) and not met >= set(there): say(f"{b['id']}: only some of its rooms belong to a visit, the others stand where the path passes")
        if not row: continue
        last = path["stages"][-1]
        # Each visit follows the last stop of its day. The stops themselves stay with the day that passed nearest to them.
        rest = [i for i in path["stops"] if i not in met]; stops = []
        for s in path["stages"]:
            stops += [i for i in rest if places[i].get("stage") == s] + [i for v in row if v.get("after") == s for i in v.get("stops", [])]
        path["stops"] = stops + [i for i in rest if places[i].get("stage") not in order]
        path["visits"] = row
        back = {i for v in row if v.get("after") == last for i in v.get("stops", [])}
        for b in rooms.values():
            if back & set(b["stops"]): b["when"] = "later"
        for i in path["stops"]:
            if i not in met and (places[i].get("date") or "")[:10] > days[last]["end"][:10]: say(f"{i}: made after the last day of {path['id']}, but in no visit, so it stands where the path passes")
    if towns: journey["hubs"] = [dict(h) for h in towns]
    else: journey.pop("hubs", None)
    return journey
