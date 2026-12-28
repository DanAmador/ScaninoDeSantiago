"""For check-public.mjs: one place with every setting that progress.py can store, as build_journey.py gives it to visitors."""
import json, os, sys, tempfile
from pathlib import Path
sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent; real = Path.home() / "OneDrive/Documents/Coding/ScaninoDeSantiago/pipeline"
sys.path[:0] = [str(ROOT / "pipeline"), str(real)]
os.environ["CAMINO_SCENES"] = str(Path(tempfile.gettempdir()) / "camino-none-scenes.json")
g = {"__name__": "rules", "__file__": str(real / "progress.py")}
exec(compile((ROOT / "pipeline/progress.py").read_text(encoding="utf8"), "progress.py", "exec"), g)


def full(rule):
    """Any value of the right form: a group has all of its fields, a list one thing."""
    own = dict(zip(rule.__code__.co_freevars, [c.cell_contents for c in rule.__closure__ or ()]))
    if "fields" in own: return {k: full(r) for k, r in own["fields"].items()}
    if "item" in own: return [full(own["item"])]
    names = {"shape": "FORM", "water": "WATER"}
    if rule.__name__ in names: return full(g[names[rule.__name__]])
    if rule.__name__ == "keys": return [{"t": 0, "eye": [0, 0, 0], "look": [0, 0, 0], "fov": 40}]
    return 1


from build_journey import approved  # noqa: E402
print(json.dumps(approved({"places": {"x": {k: full(r) for k, r in g["RULES"].items()}}})["places"]["x"]))
