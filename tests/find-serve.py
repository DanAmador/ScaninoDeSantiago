"""The site with the scans that are finished so far (see pipeline/preview.py), from any build, for tests/find.mjs.

    python tests/find-serve.py 5341 out/find        out/find/dist: a build with OPEN=1 (vite.slice.config.ts)
"""
import os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "pipeline"))
import preview

preview.SITE = os.path.abspath(sys.argv[2])
preview.show(int(sys.argv[1]))
