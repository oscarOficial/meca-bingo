#!/usr/bin/env python3
"""Start and stop `npx wrangler dev` for this checkout, so no server is left running.

    python3 tools/dev_server.py start [--port 8787]   # returns once the server answers
    python3 tools/dev_server.py stop                  # kills it and all its child processes
    python3 tools/dev_server.py status

A server left running keeps files in .wrangler/state open, which blocks `git worktree remove`
on Windows. The PID and the log live in .wrangler/ (gitignored).

WRANGLER_VERSION=4.170.0 pins the wrangler that npx runs (default: the latest). Useful when a new
release's workerd.exe won't start, e.g. Windows Smart App Control blocks it until it has reputation.
"""
import argparse, os, re, shutil, signal, subprocess, sys, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, '.wrangler')
PID = os.path.join(DIR, 'dev-server.pid')
LOG = os.path.join(DIR, 'dev-server.log')
WIN = os.name == 'nt'


def read_pid():
    try:
        with open(PID, encoding='utf-8') as f:
            pid, port = f.read().split()
        return int(pid), int(port)
    except (OSError, ValueError):
        return None, None


def alive(pid):
    if WIN:
        out = subprocess.run(['tasklist', '/FI', f'PID eq {pid}', '/NH'], capture_output=True, text=True).stdout
        return str(pid) in out
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def answers(port):
    try:
        urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=2)
        return True
    except urllib.error.HTTPError:
        return True   # any HTTP reply means it is up
    except OSError:
        return False


def kill_tree(pid):
    if WIN:   # /T: npx -> node -> workerd
        subprocess.run(['taskkill', '/PID', str(pid), '/T', '/F'], capture_output=True)
    else:
        try:
            os.killpg(pid, signal.SIGTERM)
        except OSError:
            pass


def start(port):
    pid, old = read_pid()
    if pid and alive(pid):
        sys.exit(f'Already running (PID {pid}, port {old}). Stop it first: python tools/dev_server.py stop')
    if answers(port):
        sys.exit(f'Port {port} is taken by another process. Use --port <other>.')
    npx = shutil.which('npx')
    if not npx:
        sys.exit('npx not found: install Node.js.')
    ver = os.environ.get('WRANGLER_VERSION', '').strip()
    if ver and not re.fullmatch(r'[0-9A-Za-z.\-]+', ver):
        sys.exit(f'WRANGLER_VERSION={ver!r} is not a version (e.g. 4.170.0).')
    wrangler = f'wrangler@{ver}' if ver else 'wrangler'
    os.makedirs(DIR, exist_ok=True)
    log = open(LOG, 'w', encoding='utf-8')
    kw = {'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP} if WIN else {'start_new_session': True}
    p = subprocess.Popen([npx, wrangler, 'dev', '--port', str(port)], cwd=ROOT, stdout=log,
                         stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, **kw)
    with open(PID, 'w', encoding='utf-8') as f:
        f.write(f'{p.pid} {port}')
    for _ in range(120):
        if p.poll() is not None:
            break
        if answers(port):
            print(f'{wrangler} dev running on http://localhost:{port} (PID {p.pid}). Log: {LOG}')
            print('Stop it before you finish: python tools/dev_server.py stop')
            return
        time.sleep(0.5)
    kill_tree(p.pid)
    os.remove(PID)
    with open(LOG, encoding='utf-8', errors='replace') as f:
        tail = f.read()[-2000:]
    sys.exit(f'wrangler dev did not start.\n{tail}')


def stop():
    pid, port = read_pid()
    if not pid:
        print('Not running.')
        return
    if alive(pid):
        kill_tree(pid)
        for _ in range(20):
            if not alive(pid):
                break
            time.sleep(0.25)
    os.remove(PID)
    if answers(port):
        sys.exit(f'Stopped PID {pid}, but something still answers on port {port}.')
    print(f'Stopped (PID {pid}).')


def status():
    pid, port = read_pid()
    up = pid and alive(pid)
    print(f'Running (PID {pid}, port {port}).' if up else 'Not running.')
    sys.exit(0 if up else 1)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('cmd', choices=['start', 'stop', 'status'])
    ap.add_argument('--port', type=int, default=8787)
    a = ap.parse_args()
    {'start': lambda: start(a.port), 'stop': stop, 'status': status}[a.cmd]()
