"""For handles-ends.mjs: what the server's rules say to each of them. Writes nothing."""
import json, os, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
real = Path.home() / "OneDrive/Documents/Coding/ScaninoDeSantiago/pipeline"
sys.path[:0] = [str(ROOT / "pipeline"), str(real)]
os.environ["CAMINO_SCENES"] = str(Path(tempfile.gettempdir()) / "camino-ends-scenes.json")
g = {"__name__": "rules", "__file__": str(real / "progress.py")}
exec(compile((ROOT / "pipeline/progress.py").read_text(encoding="utf8"), "progress.py", "exec"), g)
bad = {}
for id, what, part in json.load(open(sys.argv[1], encoding="utf8")):
    try:
        for k, v in part.items():
            g["RULES"][k](v, k)
    except ValueError as e:
        bad.setdefault((what.split(" = ")[0], str(e)[:120]), []).append((id, what))
for k, v in bad.items():
    print(len(v), *k, v[:3])
sys.exit(bool(bad))
