# filename: pi/trackflow_pi.py
"""
TrackFlow on a Raspberry Pi, using the Pi's own Bluetooth.

One small service that:
  * serves the TrackFlow app (same files as serve.py / GitHub Pages), and
  * holds the Bluetooth LE link to the Carrera AppConnect dongle itself (BlueZ
    via bleak), so no browser Web Bluetooth flag is needed.

The browser talks to it over a WebSocket at /cu. The app's PiLink (js/ble.js)
sends raw Control Unit command bytes; this service writes them to the dongle and
answers with the next notification, one request at a time — exactly what the
browser's own Web Bluetooth link does. The protocol stays in js/cu.js.

    {"id": 7, "tx": "3f", "timeout": 700}   ->   {"id": 7, "rx": "3f..." | null}
    server pushes {"state": "connected" | "searching" | "connecting" | "disconnected", "detail": "..."}

It finds the dongle by name (Control_Unit) or service UUID, connects at start-up,
and reconnects on its own if the link drops or the Control Unit is switched off.

Usage:
    python3 trackflow_pi.py                  # http://<pi>:8093, open to the LAN
    python3 trackflow_pi.py --host 127.0.0.1 # this Pi only
    python3 trackflow_pi.py --address AA:BB:CC:DD:EE:FF   # skip the scan

Needs: bleak, aiohttp (pi/install.sh puts them in a venv).
"""
import argparse
import asyncio
import json
import logging
import os
import posixpath

from aiohttp import web, WSMsgType
from bleak import BleakClient, BleakScanner

SERVICE_UUID = '39df7777-b1b4-b90b-57f1-7144ae4e4a6a'
OUTPUT_UUID = '39df8888-b1b4-b90b-57f1-7144ae4e4a6a'
NOTIFY_UUID = '39df9999-b1b4-b90b-57f1-7144ae4e4a6a'
DEVICE_NAME = 'Control_Unit'

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP_ROOTS = {'index.html', 'CHANGELOG.md', 'css', 'js', 'fonts'}
TYPES = {
    '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.json': 'application/json', '.md': 'text/markdown', '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2', '.png': 'image/png', '.txt': 'text/plain',
}

log = logging.getLogger('trackflow-pi')


class CULink:
    """Bluetooth LE link to the AppConnect dongle. One request in flight at a time."""

    def __init__(self, address=None):
        self.address = address
        self.client = None
        self.lock = asyncio.Lock()
        self.reply = None
        self.state, self.detail = 'searching', ''
        self.listeners = set()
        self.write_with_response = False

    def set_state(self, state, detail=''):
        self.state, self.detail = state, detail
        log.info('%s %s', state, detail)
        for q in list(self.listeners):
            q.put_nowait({'state': state, 'detail': detail})

    @property
    def connected(self):
        return bool(self.client and self.client.is_connected)

    def _on_notify(self, _char, data: bytearray):
        fut = self.reply
        if fut and not fut.done():
            fut.set_result(bytes(data))

    def _on_disconnect(self, _client):
        self.set_state('disconnected', 'Bluetooth link dropped — reconnecting.')

    async def find(self):
        if self.address:
            return self.address
        dev = await BleakScanner.find_device_by_filter(
            lambda d, ad: (d.name == DEVICE_NAME) or (SERVICE_UUID in (ad.service_uuids or [])),
            timeout=8.0)
        return dev

    async def run(self):
        """Keep a link up forever: scan, connect, wait for a drop, repeat."""
        while True:
            try:
                self.set_state('searching', 'Looking for the AppConnect (Control Unit switched on?)')
                target = await self.find()
                if not target:
                    await asyncio.sleep(2)
                    continue
                self.set_state('connecting', getattr(target, 'name', None) or str(target))
                client = BleakClient(target, disconnected_callback=self._on_disconnect, timeout=15.0)
                await client.connect()
                self.client = client
                char = client.services.get_characteristic(OUTPUT_UUID)
                props = set(char.properties) if char else set()
                self.write_with_response = 'write-without-response' not in props
                await client.start_notify(NOTIFY_UUID, self._on_notify)
                v = await self.request(b'0', 1.5)
                ver = v[1:5].decode('ascii', 'ignore') if v and len(v) >= 5 else ''
                self.set_state('connected', f'{DEVICE_NAME}{" · CU " + ver if ver else ""} · Pi Bluetooth')
                while client.is_connected:
                    await asyncio.sleep(1)
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001 — any BlueZ hiccup: back off and retry
                self.set_state('disconnected', f'{type(e).__name__}: {e}'.strip())
                await asyncio.sleep(3)
            finally:
                if self.client:
                    try:
                        await self.client.disconnect()
                    except Exception:  # noqa: BLE001
                        pass
                    self.client = None

    async def request(self, data: bytes, timeout: float = 0.7):
        """Write one command, return the next notification (or None on timeout / no link)."""
        async with self.lock:
            if not self.connected:
                return None
            loop = asyncio.get_running_loop()
            self.reply = loop.create_future()
            try:
                await self.client.write_gatt_char(OUTPUT_UUID, data, response=self.write_with_response)
                return await asyncio.wait_for(self.reply, timeout)
            except (asyncio.TimeoutError, Exception):  # noqa: BLE001
                return None
            finally:
                self.reply = None


async def ws_handler(request):
    link: CULink = request.app['link']
    ws = web.WebSocketResponse(heartbeat=20)
    await ws.prepare(request)
    q = asyncio.Queue()
    link.listeners.add(q)
    q.put_nowait({'state': link.state, 'detail': link.detail})

    async def pump():
        while True:
            await ws.send_json(await q.get())

    pusher = asyncio.create_task(pump())
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            try:
                m = json.loads(msg.data)
                tx = bytes.fromhex(m['tx'])
            except (ValueError, KeyError, TypeError):
                continue
            rx = await link.request(tx, min(5.0, max(0.05, float(m.get('timeout', 700)) / 1000)))
            await ws.send_json({'id': m.get('id'), 'rx': rx.hex() if rx is not None else None})
    finally:
        pusher.cancel()
        link.listeners.discard(q)
    return ws


async def status(request):
    link: CULink = request.app['link']
    return web.json_response({'pi': True, 'state': link.state, 'detail': link.detail})


async def static(request):
    path = posixpath.normpath('/' + request.match_info.get('path', '')).lstrip('/')
    if path in ('', '.'):
        path = 'index.html'
    if path.split('/', 1)[0] not in APP_ROOTS:
        raise web.HTTPNotFound()
    full = os.path.join(ROOT, *path.split('/'))
    if os.path.isdir(full):
        full = os.path.join(full, 'index.html')
    if not os.path.isfile(full):
        raise web.HTTPNotFound()
    ext = os.path.splitext(full)[1].lower()
    return web.FileResponse(full, headers={'Content-Type': TYPES.get(ext, 'application/octet-stream'), 'Cache-Control': 'no-cache'})


async def on_start(app):
    app['bt'] = asyncio.create_task(app['link'].run())


async def on_stop(app):
    app['bt'].cancel()


def main():
    ap = argparse.ArgumentParser(description='TrackFlow + Pi Bluetooth bridge to the Carrera AppConnect')
    ap.add_argument('--host', default='0.0.0.0')
    ap.add_argument('--port', type=int, default=8093)
    ap.add_argument('--address', help='AppConnect Bluetooth address (skips the scan)')
    ap.add_argument('-v', '--verbose', action='store_true')
    a = ap.parse_args()
    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO, format='%(asctime)s %(name)s %(message)s')
    app = web.Application()
    app['link'] = CULink(a.address)
    app.router.add_get('/cu', ws_handler)
    app.router.add_get('/pi/status', status)
    app.router.add_get('/{path:.*}', static)
    app.on_startup.append(on_start)
    app.on_cleanup.append(on_stop)
    print(f'TrackFlow (Pi Bluetooth) on http://{a.host}:{a.port}/')
    web.run_app(app, host=a.host, port=a.port, print=None)


if __name__ == '__main__':
    main()
