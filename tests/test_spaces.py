import io
import json
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from rizhi import server
from rizhi.spaces import snapshot


def payload(rev, text):
    node = dict(id='s1', title=text, type='概念', parent=None, refs=[], links=[], text='')
    return {'rev': rev, 'spaces': [{'id': 's2', 'nodes': [node]}]}


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.db = self.base / 'spaces.sqlite3'

    def test_versions(self):
        self.assertEqual(snapshot(self.db)[1]['rev'], 0)
        for i in range(34):
            body = payload(i, '思考' + str(i))
            self.assertEqual(snapshot(self.db, body), (200, {'rev': i+1}))
            self.assertEqual(snapshot(self.db, body), (200, {'rev': i+1}))
        self.assertEqual(len(snapshot(self.db)[1]['versions']), 30)
        self.assertEqual(snapshot(self.db, version=4)[0], 404)
        self.assertEqual(snapshot(self.db, version=5)[1]['spaces'], payload(4, '思考4')['spaces'])
        self.assertEqual(snapshot(self.db, {})[0], 400)

    def test_stale_writer(self):
        snapshot(self.db)
        with ThreadPoolExecutor(2) as pool:
            codes = list(pool.map(lambda title: snapshot(self.db, payload(0, title))[0], ['甲','乙']))
        self.assertEqual(sorted(codes), [200,409])
        self.assertEqual(snapshot(self.db)[1]['rev'], 1)

    def test_requests(self):
        key = self.base / 'spaces.key'
        key.write_text('local')
        def request(method, path, body=None, token='local'):
            handler = object.__new__(server.Handler)
            handler.path, handler.command = path, method
            raw = json.dumps(body).encode()
            handler.rfile = io.BytesIO(raw)
            handler.headers = {'Host': '127.0.0.1', 'X-RB':'1', 'X-Space-Key':token,
                               'Content-Length': str(len(raw))}
            result = []
            handler._send = lambda *args: result.extend(args)
            getattr(handler, 'do_'+method)()
            return result
        with patch.object(server, 'SPACES_DB', self.db), patch.object(server, 'CFG') as cfg:
            cfg.file.return_value = key
            url = '/api/spaces'
            self.assertEqual(request('GET', url, token='wrong')[0],403)
            self.assertEqual(request('POST', url, payload(0,'甲'))[0],200)
            self.assertEqual(request('POST', url, payload(0,'乙'))[0],409)
            self.assertEqual(request('POST', url, payload(1,'乙'))[0],200)
            self.assertEqual(request('GET', url+'?rev=1')[1]['spaces'],payload(0,'甲')['spaces'])
            self.assertEqual(request('GET', url)[1]['spaces'],payload(1,'乙')['spaces'])
