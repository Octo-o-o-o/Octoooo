from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from functools import partial
import argparse

p = argparse.ArgumentParser()
p.add_argument('--port',type=int,default=0)
args=p.parse_args()
root=Path(__file__).resolve().parent/'dist'
server=ThreadingHTTPServer(('127.0.0.1',args.port),partial(SimpleHTTPRequestHandler,directory=str(root)))
print(f'Anyvia demo: http://127.0.0.1:{server.server_port}',flush=True)
server.serve_forever()
