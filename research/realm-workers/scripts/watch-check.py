"""Watch-mode check for the shared module text prototype.

Starts Vitest in watch mode in the fixture, then edits src/dep.ts twice and checks
the value the test sees each time.
usage: watch-check.py <label> [--flag=-...]... [--config=...] [--env=K=V]...
"""
import json
import os
import signal
import subprocess
import sys
import time

LAB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIX = os.path.join(LAB, "watch", "fixture")
label = sys.argv[1]
flags = [a[len("--flag="):] for a in sys.argv[2:] if a.startswith("--flag=")]
config = next((a[len("--config="):] for a in sys.argv[2:] if a.startswith("--config=")), "vitest.config.mjs")
env = dict(os.environ, **dict(a[len("--env="):].split("=", 1) for a in sys.argv[2:] if a.startswith("--env=")))
env.pop("NODE_OPTIONS", None)
out = os.path.join(LAB, "watch", f"{label}.out.json")
log = open(os.path.join(LAB, "watch", f"{label}.log"), "w")
if os.path.exists(out):
    os.remove(out)
env["WATCH_OUT"] = out
cmd = ["node", "node_modules/vitest/vitest.mjs", "watch", "--config", config, *flags]
proc = subprocess.Popen(cmd, cwd=FIX, env=env, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)


def read():
    try:
        return json.load(open(out))
    except Exception:
        return None


def wait_value(value, timeout=30):
    end = time.time() + timeout
    while time.time() < end:
        seen = read()
        if seen and seen["value"] == value:
            return seen
        if proc.poll() is not None:
            break
        time.sleep(0.2)
    return read()


dep = os.path.join(FIX, "src", "dep.ts")
results = []
try:
    first = wait_value(1)
    results.append(("start", first))
    for value in (2, 3):
        time.sleep(1)
        with open(dep + ".tmp", "w") as fh:
            fh.write(f"export const value = {value};\n")
        os.replace(dep + ".tmp", dep)
        seen = wait_value(value)
        results.append((f"dep={value}", seen))
finally:
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except ProcessLookupError:
        pass
    try:
        proc.wait(10)
    except subprocess.TimeoutExpired:
        os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    log.close()
with open(dep, "w") as fh:
    fh.write("export const value = 1;\n")
print(label, json.dumps(results))
for name, seen in results:
    ok = seen is not None and seen["value"] == int(name.split("=")[-1]) if name != "start" else seen is not None and seen["value"] == 1
    print(f"  {name}: {'ok' if ok else 'FAIL'} {seen}")
