"""Runs the crok TUI in a pseudo-terminal against a local fake model, for the docs' screenshots.

Usage: python3 tui-run.py <binary> <lang> <out-dir> tui-script.json
script: [["wait", seconds] | ["type", text] | ["key", name] | ["shot", name] | ["until", text, timeout]]
Each "shot" writes <out-dir>/<name>.<lang>.bin (the terminal bytes so far) and <name>.<lang>.txt (pyte's screen).
"""
import fcntl, http.server, json, os, pty, select, shutil, struct, sys, tempfile, termios, threading, time
import pyte

COLS, ROWS = 118, 34
binary, lang, out_dir, script_path = sys.argv[1:5]
script = json.load(open(script_path))
os.makedirs(out_dir, exist_ok=True)

ANSWERS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "tui-answers.json")))
answer = ANSWERS.get(lang, ANSWERS["en"])

class Model(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_GET(self):
        body = json.dumps({"object": "list", "data": [{"id": "glm-5.3", "object": "model", "owned_by": "demo"}]}).encode()
        self.send_response(200); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_POST(self):
        try:
            self.answer()
        except (BrokenPipeError, ConnectionResetError):
            pass
    def answer(self):
        length = int(self.headers.get("content-length") or 0)
        request = json.loads(self.rfile.read(length) or b"{}")
        text = answer["reply"]
        system = " ".join(str(m.get("content")) for m in request.get("messages", []) if m.get("role") == "system").lower()
        # The agent's turn carries tools; the side calls (the session's title, the next-prompt suggestion) do not.
        if not request.get("tools"):
            text = answer["title"] if "title" in system else answer["suggestion"]
        if not request.get("stream"):
            body = json.dumps({"id": "demo", "object": "chat.completion", "created": int(time.time()), "model": "glm-5.3", "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 1200, "completion_tokens": 180, "total_tokens": 1380}}).encode()
            self.send_response(200); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(body))); self.end_headers(); self.wfile.write(body)
            return
        self.send_response(200); self.send_header("content-type", "text/event-stream"); self.send_header("cache-control", "no-cache"); self.end_headers()
        def send(obj):
            obj["created"] = int(time.time())
            self.wfile.write(b"data: " + json.dumps(obj, ensure_ascii=False).encode() + b"\n\n"); self.wfile.flush()
        for i in range(0, len(text), 12):
            send({"id": "demo", "object": "chat.completion.chunk", "model": "glm-5.3", "choices": [{"index": 0, "delta": {"content": text[i:i + 12]}, "finish_reason": None}]})
            time.sleep(0.01)
        send({"id": "demo", "object": "chat.completion.chunk", "model": "glm-5.3", "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}], "usage": {"prompt_tokens": 18240, "completion_tokens": 312, "total_tokens": 18552}})
        self.wfile.write(b"data: [DONE]\n\n"); self.wfile.flush()

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Model)
threading.Thread(target=server.serve_forever, daemon=True).start()
port = server.server_address[1]

home = tempfile.mkdtemp(prefix="crok-docs-tui-")
crok_home = os.path.join(home, ".crok")
project = os.path.join(home, "web-app")
os.makedirs(crok_home); os.makedirs(os.path.join(project, "src", "settings"))
open(os.path.join(project, "README.md"), "w").write("# web-app\n")
open(os.path.join(project, "src", "settings", "SettingsPage.tsx"), "w").write("export function SettingsPage() {\n  return null;\n}\n")
open(os.path.join(crok_home, "config.toml"), "w").write(f"""
[models]
default = "glm-5.3"

[model."glm-5.3"]
model = "glm-5.3"
name = "GLM-5.3"
base_url = "http://127.0.0.1:{port}/v1"
api_key = "local-demo"
api_backend = "chat_completions"
context_window = 200000

[ui]
ui_language = "{lang}"
""")
os.system(f"cd {project} && git init -q -b main && git add -A && git -c user.email=docs@example.com -c user.name=docs commit -qm init")

env = {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDE", "AI_AGENT", "XAI_", "OPENROUTER", "ANTHROPIC", "DEEPSEEK", "GROK", "CROK"))}
env.update({"CROK_FEEDBACK_PROMPT": "0", "HOME": home, "CROK_HOME": crok_home, "TERM": "xterm-256color", "COLORTERM": "truecolor", "LANG": "en_US.UTF-8", "TZ": "UTC"})
env.update(answer.get("env", {}))

pid, fd = pty.fork()
if pid == 0:
    os.chdir(project)
    os.execve(binary, [binary] + answer.get("args", []), env)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLS, 0, 0))

screen = pyte.Screen(COLS, ROWS)
stream = pyte.ByteStream(screen)
recorded = bytearray()

def pump(seconds):
    end = time.time() + seconds
    while time.time() < end:
        ready, _, _ = select.select([fd], [], [], 0.05)
        if ready:
            try:
                chunk = os.read(fd, 65536)
            except OSError:
                return False
            if not chunk:
                return False
            recorded.extend(chunk)
            stream.feed(chunk)
            # Answer the terminal queries a real terminal would (cursor position, device attributes).
            if b"\x1b[6n" in chunk:
                os.write(fd, f"\x1b[{screen.cursor.y + 1};{screen.cursor.x + 1}R".encode())
            if b"\x1b[c" in chunk or b"\x1b[0c" in chunk:
                os.write(fd, b"\x1b[?62;22c")
    return True

KEYS = {"enter": b"\r", "esc": b"\x1b", "tab": b"\t", "down": b"\x1b[B", "up": b"\x1b[A", "ctrl-c": b"\x03", "shift-tab": b"\x1b[Z", "backspace": b"\x7f"}
pump(0.5)
for step in script:
    kind = step[0]
    if kind == "wait":
        pump(step[1])
    elif kind == "type":
        for ch in step[1].replace("{prompt}", answer["prompt"]):
            os.write(fd, ch.encode()); pump(0.02)
    elif kind == "key":
        os.write(fd, KEYS[step[1]]); pump(0.1)
    elif kind == "until":
        end = time.time() + step[2]
        while time.time() < end and step[1] not in "\n".join(screen.display):
            pump(0.2)
    elif kind == "shot":
        pump(0.6)
        open(os.path.join(out_dir, f"{step[1]}.{lang}.bin"), "wb").write(bytes(recorded))
        open(os.path.join(out_dir, f"{step[1]}.{lang}.txt"), "w").write("\n".join(screen.display))
    elif kind == "dump":
        print("\n".join(line.rstrip() for line in screen.display))
os.write(fd, b"\x03"); pump(0.3); os.write(fd, b"\x03"); pump(0.5)
try:
    os.kill(pid, 9)
except OSError:
    pass
shutil.rmtree(home, ignore_errors=True)
