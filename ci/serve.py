#!/usr/bin/env python3
"""A small web server for the tests: serves a folder with byte ranges (videos need those) and lets any page fetch from it.
Usage: python3 ci/serve.py <folder> <port>"""
import http.server, os, re, sys, time
ROOT, PORT = os.path.abspath(sys.argv[1]), int(sys.argv[2])
TYPES = {'.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.m4s': 'video/iso.segment',
         '.ts': 'video/mp2t', '.m3u8': 'application/vnd.apple.mpegurl', '.webm': 'video/webm', '.json': 'application/json'}


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split('?')[0].split('#')[0]
        slow = path.startswith('/slow/')                 # the same files, handed out in eight sips over a good second: time to pause a download
        if slow: path = path[5:]
        own = path.startswith('/own/')                   # the same files, but only for the page itself (no permission for other pages)
        if own: path = path[4:]
        file = os.path.abspath(os.path.join(ROOT, path.lstrip('/') or 'index.html'))
        if not file.startswith(ROOT) or not os.path.isfile(file):
            self.send_response(404); self.send_header('Content-Type', 'text/html'); self.end_headers(); self.wfile.write(b'<html><body>not here</body></html>'); return
        size = os.path.getsize(file); a, b = 0, size - 1
        m = re.match(r'bytes=(\d+)-(\d*)', self.headers.get('Range', ''))
        if m: a = int(m[1]); b = min(int(m[2]), size - 1) if m[2] else size - 1
        self.send_response(206 if m else 200)
        self.send_header('Content-Type', TYPES.get(os.path.splitext(file)[1], 'application/octet-stream'))
        self.send_header('Accept-Ranges', 'bytes'); self.send_header('ETag', '"%d-%d"' % (size, os.path.getmtime(file))); self.send_header('Content-Length', str(b - a + 1))
        if not own: self.send_header('Access-Control-Allow-Origin', '*')
        if m: self.send_header('Content-Range', 'bytes %d-%d/%d' % (a, b, size))
        self.end_headers()
        with open(file, 'rb') as f:
            f.seek(a); data = f.read(b - a + 1)
        if not slow: self.wfile.write(data); return
        step = max(1, len(data) // 8)
        for i in range(0, len(data), step):
            self.wfile.write(data[i:i + step]); self.wfile.flush(); time.sleep(0.15)

    def log_message(self, *a): pass


http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
