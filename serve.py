#!/usr/bin/env python3
"""
TrackFlow static dev server.

Serves the app that lives at the repo root (index.html, css/, js/, fonts/)
over HTTP so the ES-module app loads in a browser (file:// blocks modules).
Layouts and the parts shelf save in that browser's local storage — the same
as the GitHub Pages build.

Usage:
    python serve.py                         # 127.0.0.1:8093, this machine only
    python serve.py --host 0.0.0.0          # share on the LAN
    python serve.py --port 8080             # pick a port

If the port is busy it walks forward to the next free one and prints the URL.
"""
import argparse
import http.server
import os
import posixpath
import socket
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))

# Only the app's own files are served — not .git, README, serve.py, data/, etc.
APP_ROOTS = {'index.html', 'CHANGELOG.md', 'css', 'js', 'fonts'}

# Pin the types the app depends on. On Windows, Python's mimetypes can pick up a
# registry entry that maps .js to text/plain, and browsers refuse to run module
# scripts served that way (the app loads blank).
TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.md': 'text/markdown; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.png': 'image/png',
    '.txt': 'text/plain; charset=utf-8',
}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TYPES}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=HERE, **kw)

    def send_head(self):
        path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        top = posixpath.normpath(path).lstrip('/').split('/', 1)[0]
        if top not in ('', '.') and top not in APP_ROOTS:
            self.send_error(404, 'Not found')
            return None
        return super().send_head()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, fmt, *args):  # quieter logs
        print('[stairflow] %s %s' % (self.address_string(), fmt % args))


class Server(http.server.ThreadingHTTPServer):
    # Off on purpose: on Windows SO_REUSEADDR lets two servers share a busy port,
    # which would defeat the "next free port" search below.
    allow_reuse_address = False
    daemon_threads = True


def lan_ips():
    ips = set()
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))  # no packet is sent; just picks the outbound interface
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        ips.update(i for i in socket.gethostbyname_ex(socket.gethostname())[2] if not i.startswith('127.'))
    except OSError:
        pass
    return sorted(ips)


def main():
    ap = argparse.ArgumentParser(description='Serve the TrackFlow web app.')
    ap.add_argument('--host', default='127.0.0.1', help='127.0.0.1 = this machine only (default); 0.0.0.0 = share on the LAN')
    ap.add_argument('--port', type=int, default=8093, help='first port to try (default 8093)')
    args = ap.parse_args()

    last = None
    for port in range(args.port, args.port + 50):
        try:
            httpd = Server((args.host, port), Handler)
        except OSError as e:
            last = e
            continue  # port busy, try the next one
        print('\nTrackFlow (static) on port %d' % port)
        print('  local:  http://localhost:%d/' % port)
        if args.host in ('0.0.0.0', ''):
            for ip in lan_ips():
                print('  LAN:    http://%s:%d/' % (ip, port))
        else:
            print('  (bound to %s only - use --host 0.0.0.0 to share it on the LAN)' % args.host)
        print('  Layouts save in each browser. Ctrl+C to stop.\n')
        with httpd:
            try:
                httpd.serve_forever()
            except KeyboardInterrupt:
                print('\nStopped.')
        return
    print('No free port found near %d: %s' % (args.port, last))
    raise SystemExit(1)


if __name__ == '__main__':
    main()
