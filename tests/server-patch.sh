#!/bin/bash
# Makes server-join.patch anew: what turns the project's present progress.py into pipeline/progress.py of this folder.
#   bash tests/server-patch.sh          writes the patch and tries it on a copy
#   bash tests/server-patch.sh sync     first takes over what has changed in the project's file since 95159c7 (three-way)
set -e
cd "$(dirname "$0")/.."; P=~/OneDrive/Documents/Coding/ScaninoDeSantiago/pipeline; T=$(mktemp -d); mkdir -p $T/{a,b,try}/pipeline
if [ "$1" = sync ]; then
  git show 95159c7:pipeline/progress.py | tr -d '\r' > $T/base; tr -d '\r' < pipeline/progress.py > $T/ours; tr -d '\r' < $P/progress.py > $T/theirs
  git merge-file $T/ours $T/base $T/theirs; cp $T/ours pipeline/progress.py
fi
cp $P/progress.py $T/a/pipeline/; cp $P/progress.py $T/try/pipeline/
# With the ends of lines that the project's file has, or every line would count as changed.
python -c "import sys; a=open(sys.argv[1],'rb').read(); b=open(sys.argv[2],'rb').read().replace(b'\r\n',b'\n'); open(sys.argv[3],'wb').write(b.replace(b'\n',b'\r\n') if b'\r\n' in a else b)" $P/progress.py pipeline/progress.py $T/b/pipeline/progress.py
if [ "$1" = sync ]; then cp $T/b/pipeline/progress.py pipeline/progress.py; fi
(cd $T && diff -u a/pipeline/progress.py b/pipeline/progress.py) > server-join.patch || true
(cd $T/try && patch --binary -p1 < "$OLDPWD/server-join.patch" >/dev/null) ; cmp $T/try/pipeline/progress.py $T/b/pipeline/progress.py && python -c "import ast,sys; ast.parse(open(sys.argv[1],encoding='utf8').read())" $T/try/pipeline/progress.py && echo "server-join.patch fits the project's present progress.py"
rm -r $T
