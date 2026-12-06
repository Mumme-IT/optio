#!/usr/bin/env python3
"""Credential-free OpenCode v2 smoke, run via exec in a disposable pod."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MARKER = "OPTIO_EPHEMERAL_V2_OK"


class Model(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        size = int(self.headers.get("Content-Length", "0"))
        if self.path != "/v1/chat/completions" or not 0 < size < 262144:
            self.send_error(400)
            return
        body = json.loads(self.rfile.read(size))
        if body.get("model") != "smoke":
            self.send_error(400)
            return
        base = {"id": "chatcmpl-smoke", "object": "chat.completion.chunk", "created": 1796500000, "model": "smoke"}
        events = [
            {**base, "choices": [{"index": 0, "delta": delta, "finish_reason": end}]}
            for delta, end in [({"role": "assistant", "content": MARKER}, None), ({}, "stop")]
        ]
        events.append({**base, "choices": [], "usage": {"prompt_tokens": 10, "completion_tokens": 3, "total_tokens": 13}})
        data = ("".join("data: " + json.dumps(event) + "\n\n" for event in events) + "data: [DONE]\n\n").encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


with ThreadingHTTPServer(("127.0.0.1", 0), Model) as server, tempfile.TemporaryDirectory() as home:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    project = Path(home, "project")
    project.mkdir()
    config = project / "opencode.json"
    config.write_text(json.dumps({"providers": {"smoke": {
        "name": "Smoke",
        "env": ["SMOKE_API_KEY"],
        "package": "@opencode/ai/providers/openai-compatible",
        "settings": {"baseURL": f"http://127.0.0.1:{server.server_port}/v1"},
        "models": {"smoke": {"name": "Smoke"}},
    }}}))
    env = {
        "PATH": os.environ["PATH"], "HOME": home, "SMOKE_API_KEY": "synthetic-loopback-only",
        "OPENCODE_CONFIG": str(config), "OPENCODE_DISABLE_MODELS_FETCH": "true",
        "OPENCODE_DISABLE_AUTOUPDATE": "true", "OPENCODE_DISABLE_TELEMETRY": "true",
    }
    version = subprocess.run(["opencode", "--version"], env=env, stdin=subprocess.DEVNULL,
                             capture_output=True, text=True, timeout=15, check=True)
    if version.stdout.strip() != "opencode v2.4.4":
        raise RuntimeError("unexpected OpenCode version")
    run = subprocess.run([
        "opencode", "--standalone", "run", "--format", "json", "--model", "smoke/smoke",
        "--", "Return the synthetic marker only; do not use tools.",
    ], env=env, cwd=project, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60, check=True)
    events = [json.loads(line) for line in run.stdout.splitlines() if line.startswith("{")]
    if not any(event.get("part", {}).get("text") == MARKER for event in events):
        raise RuntimeError("OpenCode did not return the synthetic marker")
    print("OPENCODE_V2_LOOPBACK_OK version=2.4.4")
