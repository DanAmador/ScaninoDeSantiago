#!/bin/bash
# The screens with stand-ins: builds, then clicks through them.  bash tests/run-c.sh [phone]   (server: serve.py 5253, see screens.mjs)
cd "$(dirname "$0")/.." && node tests/stand-in/build.mjs && node tests/screens.mjs http://localhost:5253/camino/ "${OUT:-tests/pictures}" "$@"
