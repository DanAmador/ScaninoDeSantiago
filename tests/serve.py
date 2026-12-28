"""The studio server before it is installed: runs ../pipeline/progress.py as if it stood in the real pipeline folder, so
that viewer.html, the libraries and the drone names are found there. Notes and settings go to copies, never to the real files.

    python tests/serve.py [port, 5251] [folder for the copies, tests/data]
"""
import os, shutil, sys
from pathlib import Path
sys.dont_write_bytecode = True
here = Path(__file__).resolve().parent; mine = here.parent / "pipeline"; work = here.parent.parent
real = Path(os.environ.get("CAMINO_PIPELINE", Path.home() / "OneDrive/Documents/Coding/ScaninoDeSantiago/pipeline"))
port, data = sys.argv[1] if len(sys.argv) > 1 else "5251", Path(sys.argv[2] if len(sys.argv) > 2 else here / "data").resolve()
if port == "5230": raise SystemExit("5230 is the real page")
data.mkdir(parents=True, exist_ok=True)
if not (data / "comments.json").exists() and (work / "prep/comments.json").exists(): shutil.copyfile(work / "prep/comments.json", data / "comments.json")
os.environ.update(PROGRESS_PORT=port, PROGRESS_NOTES=str(data / "comments.json"), CAMINO_SCENES=str(data / "scenes.json"))
site = here.parent / "site"
os.environ.setdefault("CAMINO_SITE", str(site / ".studio" if (site / ".studio/index.html").exists() else site / "dist"))
os.environ.setdefault("CAMINO_FITS", str(mine))
os.environ.setdefault("CAMINO_GROUND", str(site / "scripts/ground.mjs"))
os.environ.setdefault("CAMINO_CACHE", str(data / "cache"))
# Versions that were cut before are taken over (as second names of the same files), so that no cut.py starts here: the night run
# waits when it sees one.
cuts, had = Path(os.environ["CAMINO_CACHE"]) / "cut", work / "cache/cut"
for d in had.iterdir() if had.is_dir() else ():
    if d.suffix == ".new" or not (d / "info.json").exists() or (cuts / d.name).exists(): continue
    (cuts / d.name).mkdir(parents=True)
    for x in d.iterdir(): os.link(x, cuts / d.name / x.name)
sys.path[:0] = [str(mine), str(real)]
import build_journey  # noqa: E402, F401  the new one, before run_place.py asks for it
exec(compile((mine / "progress.py").read_text(encoding="utf8"), str(mine / "progress.py"), "exec"), {"__name__": "__main__", "__file__": str(real / "progress.py")})
