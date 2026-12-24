"""Second chances for a place whose frames did not line up. Used by process_all.py lineup.

    python pipeline/rescue.py <folder holding sparse pieces 0, 1, ...> <new folder>     join the pieces, print the verdict

Tries stronger line-up settings one by one, stops at the first good result, and keeps the best. A
line-up that came apart is put back together where GPS gives the pieces one common frame. GPS places a
piece only to about half a metre and one degree, so each piece is first fitted to the surfaces it
shares with the larger one. A piece that shares surfaces but does not fit is left out: it would show
everything twice.
"""
import json, math, os, shutil, struct, sys, time
import numpy as np

# "--overlap" only counts when pairs are sequential; the default pairing ignores it.
TRIES = {
    "high": ["--quality", "high"],
    "every-pair": ["--quality", "high", "--pairs", "exhaustive"],
    "in-order": ["--quality", "high", "--pairs", "sequential", "--overlap", "30"],
}
SIZES = {0: 3, 1: 4, 2: 4, 3: 5, 4: 8, 5: 8, 6: 12, 7: 5, 8: 4, 9: 5, 10: 12}  # numbers per COLMAP camera model
OBS = np.dtype([("xy", "<f8", 2), ("p", "<i8")])
SHARED = 0.05      # share of a piece's points lying on the larger piece before the two must fit
FIT, AGREE = 0.09, 0.8     # after fitting: median gap in metres, and share of points within 0.2 m. Two halves
                           # of a good model give 0.03 and 0.9, a false fit 0.15 and 0.6
MOVE, TURN = 3.0, 5.0      # most a piece may be moved to fit, metres and degrees; more is a false fit
APART, TWIST = 1.0, 3.0    # most that frames found in both pieces may disagree after fitting
VAGUE = 0.03       # relative scale error of the GPS fit above which GPS alone does not place a piece
SEAM = 0.02        # a joined piece never fits quite as well as one lined up in one go: worth this share of frames


def gauge(d):
    f = os.path.join(d, "gauge.txt")
    if not os.path.exists(f): return {}
    return {k: v.strip() for k, v in (l.split(None, 1) for l in open(f) if len(l.split()) > 1 and l[0] != "#")}


def frames(d):
    f = os.path.join(d, "images.bin")
    if not os.path.exists(f): return 0
    b = open(f, "rb").read(8)
    return struct.unpack("<Q", b)[0] if len(b) == 8 else 0


def placed(d):
    """True if GPS gave this line-up real metres and a position on Earth."""
    g = gauge(d)
    return g.get("metric") == "1" and "origin_lat" in g


def read(d):
    """cameras {id: rest of the record}, images [id, pose, camera, name, observations], points [id, xyz, rest, track]"""
    raw = lambda f: open(os.path.join(d, f), "rb").read()
    b, o, cams = raw("cameras.bin"), 8, {}
    for _ in range(struct.unpack_from("<Q", b)[0]):
        cid, model = struct.unpack_from("<Ii", b, o); e = o + 24 + 8 * SIZES[model]
        cams[cid] = b[o + 4:e]; o = e
    if o != len(b): raise ValueError(f"unexpected size of cameras.bin in {d}")
    b, o, ims = raw("images.bin"), 8, []
    for _ in range(struct.unpack_from("<Q", b)[0]):
        iid, *pose, cam = struct.unpack_from("<I7dI", b, o); e = b.index(b"\0", o + 64)
        n = struct.unpack_from("<Q", b, e + 1)[0]
        ims.append((iid, np.array(pose), cam, b[o + 64:e], np.frombuffer(b, OBS, n, e + 9))); o = e + 9 + 24 * n
    if o != len(b): raise ValueError(f"unexpected size of images.bin in {d}")
    b, o, pts = raw("points3D.bin"), 8, []
    for _ in range(struct.unpack_from("<Q", b)[0]):
        pid, *xyz = struct.unpack_from("<Q3d", b, o); n = struct.unpack_from("<Q", b, o + 43)[0]
        pts.append((pid, np.array(xyz), b[o + 32:o + 43], np.frombuffer(b, "<u4", 2 * n, o + 51).reshape(-1, 2))); o += 51 + 8 * n
    if o != len(b): raise ValueError(f"unexpected size of points3D.bin in {d}")
    return cams, ims, pts


def write(out, cams, ims, pts):
    files = {
        "cameras.bin": [struct.pack("<I", c) + b for c, b in cams.items()],
        "images.bin": [struct.pack("<I7dI", i, *pose, cam) + name + b"\0" + struct.pack("<Q", len(obs)) + obs.tobytes() for i, pose, cam, name, obs in ims],
        "points3D.bin": [struct.pack("<Q3d", i, *xyz) + b + struct.pack("<Q", len(t)) + np.asarray(t, "<u4").tobytes() for i, xyz, b, t in pts],
    }
    os.makedirs(out, exist_ok=True)
    for f, rows in files.items():
        with open(os.path.join(out, f), "wb") as h: h.write(struct.pack("<Q", len(rows)) + b"".join(rows))


def rotation(q):
    w, x, y, z = np.asarray(q) / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def degrees(r):
    return math.degrees(math.acos(max(-1, min(1, (np.trace(r) - 1) / 2))))


def times(p, q):
    a, b, c, d = p; w, x, y, z = q
    return np.array([a * w - b * x - c * y - d * z, a * x + b * w + c * z - d * y, a * y - b * z + c * w + d * x, a * z + b * y - c * x + d * w])


def move(model, q, t):
    """Turn (quaternion q) then shift (t) a whole model, cameras and points."""
    cams, ims, pts = model
    r, back = rotation(q), np.array([q[0], -q[1], -q[2], -q[3]])
    turned = []
    for i, pose, cam, name, obs in ims:
        p = times(pose[:4], back)
        turned.append((i, np.concatenate([p, pose[4:] - rotation(p) @ t]), cam, name, obs))
    return cams, turned, [(i, r @ x + t, b, k) for i, x, b, k in pts]


def fit(base, piece, reach=3.0, rounds=60):
    """Lay the piece's points on the surfaces of the base (point to plane). Finds a turn and a shift."""
    from scipy.spatial import cKDTree
    solid = lambda pts: np.array([x for _, x, b, t in pts if len(t) >= 3 and struct.unpack_from("<d", b, 3)[0] < 1.5]).reshape(-1, 3)
    a, b = solid(base[2]), solid(piece[2])
    if len(a) < 100 or len(b) < 100: return {"points": 0}
    tree = cKDTree(a)
    d, i = tree.query(a, 12)
    near = a[i] - a[i].mean(1, keepdims=True)
    w, v = np.linalg.eigh(np.einsum("nki,nkj->nij", near, near))
    normal, flat = v[:, :, 0], (d[:, -1] < 2) & (np.sqrt(np.maximum(w[:, 0], 0) / 12) < .25)
    off = tree.query(b)[0]
    res = {"shared": round(float((off < reach).mean()), 3), "points": 0}
    q, t = np.array([1., 0, 0, 0]), np.zeros(3)
    for k in range(rounds + 1):
        p = b @ rotation(q).T + t
        d, i = tree.query(p, workers=-1)
        loose = max(1 - k / rounds * 1.3, 0)  # start forgiving, end strict
        use = (d < max(reach * loose, 1)) & flat[i]
        if use.sum() < 100: return res
        p, m = p[use], normal[i[use]]
        r = ((a[i[use]] - p) * m).sum(1)
        if k == rounds: break
        c, s = p.mean(0), 1 / (1 + (r / max(.6 * loose, .1)) ** 2)
        j = np.hstack([np.cross(p - c, m), m])
        h = j.T @ (j * s[:, None])
        x = np.linalg.solve(h + np.eye(6) * 1e-6 * np.trace(h), j.T @ (s * r))
        angle = np.linalg.norm(x[:3])
        dq = np.array([math.cos(angle / 2), *(x[:3] / max(angle, 1e-12) * math.sin(angle / 2))])
        t = rotation(dq) @ (t - c) + c + x[3:]
        q = times(dq, q); q /= np.linalg.norm(q)
    centre = (p.mean(0) - t) @ rotation(q)  # where the shared surfaces were before the move
    return {**res, "points": int(use.sum()), "gap": round(float(np.median(abs(r))), 3), "agree": round(float((abs(r) < .2).mean()), 2), "q": q, "t": t,
            "moved": round(float(np.linalg.norm(p.mean(0) - centre)), 2), "turned": round(degrees(rotation(q)), 2),
            "firm": round(float(np.linalg.eigvalsh(m.T @ m / len(m))[0]), 3)}  # near 0: only flat ground, free to slide


def place_piece(base, piece, sigma):
    """Decide whether a piece may join. Returns (piece, moved to fit, or None; note)."""
    f = fit(base, piece)
    q, t = f.pop("q", None), f.pop("t", None)
    no = lambda why: (None, {**f, "verdict": "left out", "why": why})
    how = "GPS only, shares no surfaces with the rest"
    if "shared" not in f: return no("too few points to check the fit")
    if f["shared"] >= SHARED:
        if q is None: return no("too few shared surfaces to check the fit")
        if f["gap"] > FIT or f["agree"] < AGREE: return no("shared surfaces do not match")
        if f["firm"] < .01: return no("could slide along flat ground")
        if f["moved"] > MOVE or f["turned"] > TURN: return no("would have to move too far")
        piece, how = move(piece, q, t), "fitted to shared surfaces"
    elif sigma > VAGUE: return no("shares no surfaces, and GPS does not place it well enough")
    here, both = {im[3]: im for im in base[1]}, []
    for im in piece[1]:
        if im[3] not in here: continue
        (r1, c1), (r2, c2) = ((rotation(x[1][:4]), -rotation(x[1][:4]).T @ x[1][4:]) for x in (here[im[3]], im))
        both.append((float(np.linalg.norm(c1 - c2)), degrees(r1 @ r2.T)))
    if both:
        gap, turn = np.median(both, 0)
        f |= {"frames_in_both": len(both), "frame_gap": round(float(gap), 2), "frame_turn": round(float(turn), 2)}
        if gap > APART or turn > TWIST: return no("frames found in both pieces disagree")
    return piece, {**f, "verdict": "joined", "why": how}


def combine(a, b):
    """One model from two. A frame in both stays in a. Points seen by fewer than two frames are dropped."""
    seen = {im[3] for im in a[1]}
    cid = {c: max(a[0], default=0) + i + 1 for i, c in enumerate(b[0])}
    iid = {im[0]: max((x[0] for x in a[1]), default=0) + i + 1 for i, im in enumerate(x for x in b[1] if x[3] not in seen)}
    pts, pid, top = [], {}, max((x[0] for x in a[2]), default=0)
    for old, xyz, body, track in b[2]:
        t = [(iid[i], k) for i, k in track.tolist() if i in iid]
        if len({i for i, _ in t}) < 2: continue
        pid[old] = top + len(pts) + 1
        pts.append((pid[old], xyz, body, t))
    ims = []
    for old, pose, cam, name, obs in b[1]:
        if old not in iid: continue
        obs = obs.copy(); obs["p"] = [pid.get(p, -1) for p in obs["p"].tolist()]
        ims.append((iid[old], pose, cid[cam], name, obs))
    used = {im[2] for im in ims}
    return {**a[0], **{cid[c]: v for c, v in b[0].items() if cid[c] in used}}, a[1] + ims, a[2] + pts


def problems(model):
    """What is wrong with a model, as a list of sentences; empty for a sound one."""
    cams, ims, pts = model
    out, ids, points = [], {im[0]: im[4]["p"] for im in ims}, {p[0]: p[3] for p in pts}
    if len(ids) < len(ims) or len({im[3] for im in ims}) < len(ims): out.append("repeated frames")
    if len(points) < len(pts): out.append("repeated point numbers")
    if any(im[2] not in cams for im in ims): out.append("frames without a camera")
    bad = sum(i not in ids or k >= len(ids[i]) or ids[i][k] != p for p, t in points.items() for i, k in np.asarray(t).tolist())
    if bad: out.append(f"{bad} track entries that no frame confirms")
    loose = sum(p >= 0 and p not in points for v in ids.values() for p in v.tolist())
    if loose: out.append(f"{loose} dangling point numbers")
    if any(len(t) < 2 for t in points.values()): out.append("points seen only once")
    return out


def join(sparse, out):
    """Put pieces with the same GPS origin into one model in out. Returns (frames, [a note for each piece])."""
    parts = [os.path.join(sparse, k) for k in sorted(os.listdir(sparse), key=lambda k: (len(k), k)) if k.isdigit()] if os.path.isdir(sparse) else []
    groups, notes = {}, []
    for p in parts:
        g, n = gauge(p), frames(p)
        note = {"piece": os.path.basename(p), "frames": n}
        if not placed(p): notes.append({**note, "verdict": "left out", "why": "no GPS position"}); continue
        groups.setdefault((g["origin_lat"], g.get("origin_lon"), g.get("origin_alt")), []).append((n, p, float(g.get("scale_sigma", 1)), note))
    if not groups: return 0, notes
    best = max(groups.values(), key=lambda g: sum(x[0] for x in g))
    for g in groups.values():
        if g is not best: notes += [{**x[3], "verdict": "left out", "why": "different GPS origin"} for x in g]
    best.sort(key=lambda x: -x[0])
    base = read(best[0][1])
    notes.insert(0, {**best[0][3], "verdict": "base"})
    for n, p, sigma, note in best[1:]:
        piece, how = place_piece(base, read(p), sigma)
        notes.append({**note, **how})
        if piece: base = combine(base, piece)
    wrong = problems(base)
    if wrong: raise ValueError(f"joined model of {sparse} is broken: {', '.join(wrong)}")
    write(out, *base)
    shutil.copy(os.path.join(best[0][1], "gauge.txt"), out)
    return len(base[1]), notes


def aside(path):
    """Keep an old folder under a new name (-before, -before2, ...). Returns that name."""
    n = 1
    while os.path.exists(to := f"{path}-before{n if n > 1 else ''}"): n += 1
    if os.path.exists(path): os.rename(path, to)
    return to


def settle(d):
    """Finish swapping in a rescued line-up if that was interrupted halfway."""
    ds, new = os.path.join(d, "ds"), os.path.join(d, "ds-rescued")
    if not os.path.exists(ds) and os.path.exists(os.path.join(new, "ready")): os.rename(new, ds)


def adopt(d, images, model, spz):
    """Make model the place's line-up. The old one, and a splat trained from it, are kept beside it."""
    ds, new = os.path.join(d, "ds"), os.path.join(d, "ds-rescued")
    if os.path.exists(new): aside(new)
    shutil.copytree(model, os.path.join(new, "sparse", "0"))
    shutil.copytree(images, os.path.join(new, "images"), copy_function=os.link)
    open(os.path.join(new, "ready"), "w").close()
    runs = os.path.join(d, "runs", "web")
    if os.path.exists(runs):
        old = aside(runs)
        if os.path.exists(spz): shutil.copy2(spz, old)
        if os.path.exists(os.path.join(d, "result.json")): os.replace(os.path.join(d, "result.json"), os.path.join(old, "result.json"))
    if os.path.exists(ds): aside(ds)
    settle(d)


def load(d):
    f = os.path.join(d, "rescue.json")
    return json.load(open(f)) if os.path.exists(f) else {}


def save(d, note):
    f = os.path.join(d, "rescue.json")
    with open(f + ".part", "w") as h: json.dump(note, h, indent=1)
    os.replace(f + ".part", f)


def rescue(place, work, align, enough, minutes=90, reason=None, extract=None, retry=False):
    """Try everything for one place; carries on where a stopped run left off. Returns rescue.json.

    align(name, flags, images, seconds) lines images up and returns the folder of its pieces.
    extract(seconds) writes more and sharper frames and returns their folder; used when reason is given.
    """
    d = os.path.join(work, "places", place)
    settle(d)
    note = load(d)
    if note.get("state") == "done" and not retry: return note
    if retry: note.update(tries=[t for t in note.get("tries", []) if "error" not in t], spent=0)
    note = {"state": "running", "spent": 0, "tries": [], **note, "state": "running"}
    note.pop("stopped", None)
    done = lambda name: next((t for t in note["tries"] if t["try"] == name), {})
    count = lambda images: sum(len(f) for _, _, f in os.walk(images))
    ds = os.path.join(d, "ds")
    now = os.path.join(ds, "sparse", "0")
    share = frames(now) / max(count(os.path.join(ds, "images")), 1)
    best = {"share": share if placed(now) else 0, "worth": share if placed(now) else 0}
    if share >= enough and not placed(now):  # stronger matching cannot add the missing GPS
        note.update(state="done", share=round(share, 4), stopped="lined up, but GPS does not say where; needs placing by hand")
        save(d, note)
        return note

    def attempt(name, run):
        """Time one step, and write down what came of it even if it fails."""
        left, start = minutes * 60 - note["spent"], time.time()
        if left <= 0 and name != "first": note["stopped"] = "out of time"; return None
        try: t = run(left)
        except (SystemExit, Exception) as e: t = {"error": (str(e).strip().splitlines() or [type(e).__name__])[0][:200]}
        note["spent"] = round(note["spent"] + time.time() - start)
        note["tries"] = [x for x in note["tries"] if x["try"] != name] + [{"try": name, **t, "minutes": round((time.time() - start) / 60, 1)}]
        save(d, note)
        print(f"   {place} {name}: {t.get('error') or t.get('text') or format(t['share'], '.0%')}", flush=True)
        return t

    def lineup(name, images, sparse):
        nonlocal best
        out = os.path.join(work, "lab", place, "joined", name)
        t = done(name)
        if "error" in t: return
        def run(left):
            n, pieces = join(sparse(left), out)
            total = count(images)
            strange = [im[3] for im in read(out)[1] if not os.path.exists(os.path.join(images, im[3].decode()))] if n else []
            if strange: raise ValueError(f"{len(strange)} frames are not in {images}; an older run is in the way")
            return {"share": round(n / max(total, 1), 4), "frames": n, "of": total, "pieces": pieces}
        if t.get("of") != count(images) or not frames(out) and t["share"]: t = attempt(name, run)
        if not t or not t.get("share"): return
        worth = t["share"] - SEAM * sum(x["verdict"] == "joined" for x in t["pieces"])
        if worth > best["worth"] + 1e-4: best = {"share": t["share"], "worth": worth, "model": out, "images": images, "try": name}

    save(d, note)
    images, prefix = os.path.join(ds, "images"), ""
    lineup("first", images, lambda left: os.path.join(ds, "sparse"))
    if best["share"] < enough and reason and extract:
        def run(left):
            to = extract(left)
            return {"folder": to, "text": f"{count(to)} frames ({reason})"}
        t = done("more frames") or attempt("more frames", run)
        if t and os.path.exists(t.get("folder", "")): images, prefix = t["folder"], "more-"
    for n, flags in TRIES.items():
        if best["share"] >= enough: break
        lineup(prefix + n, images, lambda left: align(prefix + n, flags, images, left))
    if "model" in best:
        note["best"] = best["try"]; save(d, note)
        adopt(d, best["images"], best["model"], os.path.join(work, "splats", place + ".spz"))
    note.update(state="done", share=round(best["share"], 4)); save(d, note)
    return note


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    n, pieces = join(*sys.argv[1:])
    print(n, "frames"); print(*map(json.dumps, pieces), sep="\n")
