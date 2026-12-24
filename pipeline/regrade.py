"""Give a prepared place new colours, keeping its frames and camera line-up.

    python pipeline/regrade.py drone-0084 --shadows 1.2      writes images-new/ beside images/
    python pipeline/regrade.py drone-0084 --swap             puts it in use; the old set stays as images-before/
"""
import argparse, glob, os, re, subprocess, sys
import prepare
from concurrent.futures import ThreadPoolExecutor


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("place"); a.add_argument("--shadows", type=float, default=1.2); a.add_argument("--swap", action="store_true")
    a = a.parse_args(); d = os.path.join(prepare.PREP, a.place); at = lambda *p: os.path.join(d, *p)
    if a.swap:
        if os.path.exists(at("images-before")): sys.exit("already swapped once")
        same = lambda f: sorted(os.path.relpath(x, at(f)) for x in glob.glob(at(f, "*", "*.jpg")))
        if not same("images-new") or same("images") != same("images-new"): sys.exit("the new set is not complete")
        os.rename(at("images"), at("images-before")); os.rename(at("images-new"), at("images"))
        os.rename(at("place.cube"), at("place-before.cube")); os.rename(at("place-new.cube"), at("place.cube"))
        return print("swapped")
    stops = re.search(r"exposure ([+-][\d.]+)", open(at("place.cube")).readline())[1]
    subprocess.run([sys.executable, os.path.join(prepare.HERE, "make_place_lut.py"), prepare.LUT, d, at("place-new.cube"), "--stops", stops, "--shadows", str(a.shadows)], check=True)
    clips = {c[-6:-2]: c for c in prepare.load(d, "frames.json")["clips"]}
    work = [(clips[k], [int(f[:5]) for f in os.listdir(at("images", k))], at("images-new", k), at("place-new.cube"), prepare.WIDTH) for k in os.listdir(at("images"))]
    with ThreadPoolExecutor(2) as pool: list(pool.map(lambda w: prepare.grab(*w), work))
    print(a.place, sum(len(w[1]) for w in work), "frames")


if __name__ == "__main__": main()
