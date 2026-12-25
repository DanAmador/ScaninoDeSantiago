"""Videos from the phone to this laptop, over the home network. Used by progress.py at /bring.

The phone's own folders cannot be seen over USB. So its browser sends the files in pieces, and one that was cut off goes on
where it stopped. They land in <footage>/_work/phone-videos and nowhere else; nothing that is there is ever overwritten."""
import json, os, re, shutil, threading

HERE = os.path.dirname(os.path.abspath(__file__))
TO = os.environ.get("BRING_TO") or os.path.join(os.path.expanduser("~"), "Videos", "Camino", "_work", "phone-videos")
KINDS, PIECE, MOST, SPARE = (".mp4", ".mov", ".m4v", ".json", ".plist", ".zip", ".luma", ".jpg", ".jpeg", ".heic", ".png", ".hevc", ".bin", ".ply", ".txt", ".csv"), 8 << 20, 20 << 30, 40 << 30
lock = threading.Lock()


def spot(name, size, phone=""):
    """Where a file goes: its last three folders are kept, they say which scan it is. None: not a file we take."""
    if not re.fullmatch(r"[a-z0-9]{0,12}", phone): return None
    parts = [re.sub(r"[^\w .()+-]", "_", p).strip(" .")[:90] for p in name.replace("\\", "/").split("/")][-4:]
    if not all(parts) or not parts[-1].lower().endswith(KINDS) or not 0 < size <= MOST: return None
    # Every phone has a folder of its own: two may hold files of the same name and size.
    if phone: parts = ["phone-" + phone] + parts
    path = os.path.join(TO, *["_" + p if re.fullmatch(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?", p) else p for p in parts])
    base, end = os.path.splitext(path)
    # Many scans may hold a file of the same name. The size tells them apart.
    return f"{base}.{size}{end}"


def have(path, size):
    if os.path.exists(path): return size
    return os.path.getsize(path + ".part") if os.path.exists(path + ".part") else 0


def ask(q):
    try: path = spot(q.get("name", ""), int(q.get("size", "0")), q.get("phone", ""))
    except ValueError: path = None
    if not path: return {"error": "This is not a video."}
    return {"have": have(path, int(q["size"]))}


def take(q, body):
    """One piece. Answers how much is here now, so that both sides always agree."""
    try: size, at = int(q["size"]), int(q["at"])
    except (KeyError, ValueError): return {"error": "This piece came without its size."}
    path = spot(q.get("name", ""), size, q.get("phone", ""))
    if not path: return {"error": "This is not a video."}
    with lock:
        got = have(path, size)
        if got != at or at + len(body) > size: return {"have": got}
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if shutil.disk_usage(TO).free < SPARE + len(body): return {"error": "The laptop's disk is getting full, so it stopped here."}
        with open(path + ".part", "ab") as f: f.write(body)
        if at + len(body) == size: os.replace(path + ".part", path)
    return {"have": at + len(body)}


def page():
    with open(os.path.join(HERE, "bring.html"), "rb") as f: return f.read()
