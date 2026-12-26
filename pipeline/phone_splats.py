"""Takes the splats trained anew from the phone recordings (_work/phone-train/results) into the site's data.

    python pipeline/phone_splats.py                 what is there, and what would happen; changes nothing
    python pipeline/phone_splats.py --take          every one whose position is sure; or name them: --take luma-vakner
    python pipeline/phone_splats.py --back luma-vakner    Luma's splat again

A new one stands in the axes of Luma's, so how the scan stands, everything saved for it and its five parts stay right. It is copied to
_work/prep/splats/<id>.spz: build_journey.py finds it there, and simple.py works the five parts out again from the new points.
Look at results/<id>/compare.jpg before taking one.
"""
import argparse, json, os, shutil

WORK = os.path.join(os.environ.get("CAMINO_FOOTAGE", os.path.join(os.path.expanduser("~"), "Videos", "Camino")), "_work")
RESULTS = os.environ.get("CAMINO_PHONES") or os.path.join(WORK, "phone-train", "results")
SPLATS = os.environ.get("CAMINO_PREP_SPLATS") or os.path.join(WORK, "prep", "splats")
DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "public", "data", "journey.json")


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("ids", nargs="*"); a.add_argument("--take", action="store_true"); a.add_argument("--back", action="store_true"); a = a.parse_args()
    known = {p["id"] for p in json.load(open(DATA, encoding="utf8"))["places"]}; done = []
    if a.back:
        for id in a.ids:
            f = os.path.join(SPLATS, id + ".spz")
            if id.startswith("luma-") and os.path.exists(f): os.remove(f); done.append(id)
    else:
        for id in a.ids or (sorted(os.listdir(RESULTS)) if os.path.isdir(RESULTS) else []):
            try: r = json.load(open(os.path.join(RESULTS, id, "result.json"), encoding="utf8"))
            except (OSError, ValueError): print(f"{id}: not finished"); continue
            f, to = os.path.join(RESULTS, id, r["file"]), os.path.join(SPLATS, id + ".spz")
            no = "it is a new place, which the journey does not have yet" if id not in known else "it does not stand in the axes of Luma's" if not r.get("same_frame_as_luma") \
                else "its position is not sure: look at position.jpg, then name it to take it all the same" if not r.get("position_sure") and id not in a.ids else None
            if no: print(f"{id}: not taken, {no}"); continue
            if os.path.exists(to) and os.path.getsize(to) == os.path.getsize(f) and os.path.getmtime(to) >= os.path.getmtime(f): print(f"{id}: taken before"); continue
            if a.take: shutil.copyfile(f, to + ".part"); os.replace(to + ".part", to); done.append(id)
            else: print(f"{id}: ready to take")
    if done: print("Done: " + ", ".join(done) + "\nNow: python pipeline/build_journey.py --stands, then the steps in INSTALL-SIMPLE.md, part 7")


if __name__ == "__main__": main()
