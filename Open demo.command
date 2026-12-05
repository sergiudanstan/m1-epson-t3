#!/bin/bash
# Serves this folder on 127.0.0.1 and opens the demo (ES modules need http://, not file://).
cd -- "$(dirname -- "$0")" || exit 1
exec python3 - <<'PY'
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import subprocess
with ThreadingHTTPServer(("127.0.0.1", 0), SimpleHTTPRequestHandler) as server:
    url = f"http://127.0.0.1:{server.server_port}/"
    print(f"M1 x Epson T3 demo: {url}\nKeep this window open while viewing.", flush=True)
    subprocess.run(["open", url], check=True)
    server.serve_forever()
PY
