"""Serve the production assets with isolation for shared audio memory."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from urllib.parse import urlsplit
from pathlib import Path
from fnmatch import fnmatchcase
import sys

rules = {}
for line in Path('dist/_headers').read_text().splitlines():
    if line.startswith('/'):
        headers = rules[line] = []
    elif line.strip() and not line.lstrip().startswith('#'):
        headers.append(tuple(part.strip() for part in line.split(':', 1)))


class Server(ThreadingHTTPServer):
    # Six parallel connections can overrun the default listen backlog.
    request_queue_size = 64


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def end_headers(self):
        for pattern, headers in rules.items():
            if fnmatchcase(urlsplit(self.path).path, pattern):
                for key, value in headers:
                    self.send_header(key, value)
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
Server(('127.0.0.1', port), partial(Handler, directory='dist')).serve_forever()
