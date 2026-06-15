"""
Proxy CORS + Servidor HTTP estático
- Sirve archivos estáticos en el puerto 5001
- Proxy transparente a ComfyUI en el puerto 8188 con headers CORS
"""
import http.server
import socketserver
import socket
import json
import os
import sys
import urllib.parse

STATIC_PORT = 5001
COMFY_PORT = 8188
COMFY_HOST = '127.0.0.1'
PROXY_PREFIX = '/comfy-proxy'

class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

class CORSProxyHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        super().end_headers()

    def log_message(self, format, *args):
        try:
            sys.stderr.write(f"[{self.log_date_time_string()}] {format % args}\n")
            sys.stderr.flush()
        except:
            pass

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        if self.path.startswith(PROXY_PREFIX):
            self.proxy_request('GET')
        else:
            super().do_GET()

    def do_POST(self):
        if self.path.startswith(PROXY_PREFIX):
            self.proxy_request('POST')
        else:
            self.send_error(405)

    def do_PUT(self):
        if self.path.startswith(PROXY_PREFIX):
            self.proxy_request('PUT')
        else:
            self.send_error(405)

    def do_DELETE(self):
        if self.path.startswith(PROXY_PREFIX):
            self.proxy_request('DELETE')
        else:
            self.send_error(405)

    def proxy_request(self, method):
        # Quitar el prefijo del proxy
        target_path_with_query = self.path[len(PROXY_PREFIX):]
        if not target_path_with_query.startswith('/'):
            target_path_with_query = '/' + target_path_with_query

        # Leer body crudo (binario) si existe
        content_length = int(self.headers.get('Content-Length', 0) or 0)
        body = self.rfile.read(content_length) if content_length > 0 else b''

        # Construir headers para el request a ComfyUI
        proxy_headers = []
        for h, v in self.headers.items():
            hl = h.lower()
            if hl in {
                'host',
                'content-length',
                'connection',
                'accept-encoding',
                'transfer-encoding',
                'origin',
                'referer'
            }:
                continue
            proxy_headers.append(f'{h}: {v}'.encode('latin-1'))

        # Construir el request HTTP crudo
        request_lines = [f'{method} {target_path_with_query} HTTP/1.1']
        request_lines.append(f'Host: {COMFY_HOST}:{COMFY_PORT}')
        request_lines.append(f'Content-Length: {len(body)}')
        for h in proxy_headers:
            request_lines.append(h.decode('latin-1'))
        request_lines.append('')
        request_lines.append('')
        request_line = '\r\n'.join(request_lines).encode('latin-1')
        raw_request = request_line + body

        # Enviar a ComfyUI
        try:
            sock = socket.create_connection((COMFY_HOST, COMFY_PORT), timeout=300)
            sock.sendall(raw_request)

            # Leer respuesta
            response_data = b''
            while True:
                chunk = sock.recv(65536)
                if not chunk:
                    break
                response_data += chunk
                # Verificar si ya tenemos la respuesta completa
                if b'\r\n\r\n' in response_data:
                    header_end = response_data.find(b'\r\n\r\n') + 4
                    # Verificar si tenemos Content-Length
                    header_part = response_data[:header_end].decode('latin-1', errors='ignore')
                    if 'Content-Length:' in header_part or 'Transfer-Encoding: chunked' in header_part:
                        # Continuar leyendo
                        if 'Content-Length:' in header_part:
                            import re
                            m = re.search(r'Content-Length:\s*(\d+)', header_part, re.IGNORECASE)
                            if m:
                                expected = int(m.group(1))
                                body_received = len(response_data) - header_end
                                if body_received >= expected:
                                    break
                        # Si es chunked, seguir leyendo
            sock.close()

            # Parsear la respuesta
            header_end = response_data.find(b'\r\n\r\n') + 4
            headers_raw = response_data[:header_end - 4].decode('latin-1', errors='ignore')
            body_resp = response_data[header_end:]

            status_line = headers_raw.split('\r\n')[0]
            status_code = int(status_line.split(' ')[1]) if ' ' in status_line else 500

            # Enviar respuesta al cliente
            self.send_response(status_code)
            # Headers de CORS
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', '*')
            # Pasar headers clave de ComfyUI
            for line in headers_raw.split('\r\n')[1:]:
                if ':' in line:
                    h_name = line.split(':', 1)[0].strip().lower()
                    h_val = line.split(':', 1)[1].strip()
                    if h_name not in {'transfer-encoding', 'connection', 'content-length', 'content-encoding', 'access-control-allow-origin', 'access-control-allow-methods', 'access-control-allow-headers'}:
                        try:
                            self.send_header(h_name, h_val)
                        except:
                            pass
            # Calcular Content-Length del body
            self.send_header('Content-Length', str(len(body_resp)))
            self.end_headers()
            if body_resp:
                self.wfile.write(body_resp)

        except Exception as e:
            sys.stderr.write(f"Proxy error: {e}\n")
            sys.stderr.flush()
            try:
                self.send_response(502)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                self.wfile.write(json.dumps({'error': str(e)}).encode())
            except:
                pass

def run():
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    with ThreadingHTTPServer(("", STATIC_PORT), CORSProxyHandler) as httpd:
        print("=" * 60)
        print(f"  Extractor de Color Dominante")
        print(f"  Servidor: http://localhost:{STATIC_PORT}")
        print(f"  Proxy ComfyUI: {PROXY_PREFIX}/* -> http://{COMFY_HOST}:{COMFY_PORT}/*")
        print("=" * 60)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServidor detenido.")

if __name__ == '__main__':
    run()
