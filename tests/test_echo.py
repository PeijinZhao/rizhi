"""回声的存储：主题设置按版本存，「我现在怎么看」只追加。"""
import http.client
import json
import os
import re
import sqlite3
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from rizhi import echo, recovery, server
from rizhi.config import Config


def note(rid, body="还是觉得天地无私", **kw):
    return dict({"id": rid, "theme": "爱情", "motif": "", "body": body, "refs": ["b1-1-0-5"],
                 "created": "2026-12-18T10:30:00-05:00"}, **kw)


def theme(name="爱情", **kw):
    return dict({"name": name, "terms": ["爱情", "恋爱"], "exclude_terms": ["可爱"], "excluded": [],
                 "motifs": [{"id": "mabc", "label": "天地无私", "ids": ["b1-1-0-5"], "source": "manual"}],
                 "opened": ["2026-12-18"]}, **kw)


class Base(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.db = self.dir / "spaces.sqlite3"

    def rows(self):
        echo.load(self.db)          # 建表
        with sqlite3.connect(self.db) as db:
            return db.execute("SELECT id, body, replaces FROM echo_reflections ORDER BY id").fetchall()


class ReflectionTests(Base):
    def test_round_trip_in_time_order(self):
        later = note("rbbbbbbbb", "后来又想", created="2026-12-20T09:00:00Z")
        code, out = echo.add_reflections(self.db, {"items": [later, note("raaaaaaaa")]})
        self.assertEqual((code, out["saved"]), (200, 2))
        got = echo.load(self.db)["reflections"]
        self.assertEqual([r["id"] for r in got], ["raaaaaaaa", "rbbbbbbbb"])
        self.assertEqual(got[0]["refs"], ["b1-1-0-5"])
        self.assertEqual(got[0]["body"], "还是觉得天地无私")

    def test_same_id_is_saved_once(self):
        echo.add_reflections(self.db, {"items": [note("raaaaaaaa")]})
        code, out = echo.add_reflections(self.db, {"items": [note("raaaaaaaa", "换了内容也不覆盖")]})
        self.assertEqual((code, out["saved"]), (200, 0))
        self.assertEqual(self.rows(), [("raaaaaaaa", "还是觉得天地无私", None)])

    def test_one_bad_item_rejects_the_whole_batch(self):
        bad = [note("rgood0001"), note("BAD")]
        self.assertEqual(echo.add_reflections(self.db, {"items": bad})[0], 400)
        for broken in (note("rgood0002", "长" * 1001), note("rgood0003", refs="x"),
                       note("rgood0004", created="2026-12-18 10:00"), note("rgood0005", "")):
            self.assertEqual(echo.add_reflections(self.db, {"items": [broken]})[0], 400, broken)
        self.assertEqual(self.rows(), [])

    def test_edit_and_withdraw_only_append(self):
        echo.add_reflections(self.db, {"items": [note("roriginal")]})
        echo.add_reflections(self.db, {"items": [note("redited01", "改了一下", replaces="roriginal")]})
        echo.add_reflections(self.db, {"items": [note("rwithdraw", "", replaces="redited01")]})
        self.assertEqual(len(self.rows()), 3)
        self.assertIn(("roriginal", "还是觉得天地无私", None), self.rows())

    def test_module_never_updates_or_deletes_reflections(self):
        src = Path(echo.__file__).read_text(encoding="utf-8")
        self.assertIsNone(re.search(r"(UPDATE|DELETE FROM)\s+echo_reflections", src))


class ThemeTests(Base):
    def test_versions_and_conflicts(self):
        self.assertEqual(echo.save_themes(self.db, {"rev": 0, "themes": [theme()]}), (200, {"rev": 1}))
        self.assertEqual(echo.save_themes(self.db, {"rev": 0, "themes": [theme(terms=["爱"])]})[0], 409)
        self.assertEqual(echo.save_themes(self.db, {"rev": 0, "themes": [theme()]}), (200, {"rev": 1}))
        self.assertEqual(echo.load(self.db)["themes"][0]["motifs"][0]["label"], "天地无私")

    def test_keeps_last_30_versions(self):
        for i in range(35):
            code, out = echo.save_themes(self.db, {"rev": i, "themes": [theme(opened=[f"2026-12-{i % 28 + 1:02d}"],
                                                                              terms=["爱情", f"词{i}"])]})
            self.assertEqual(code, 200)
        with sqlite3.connect(self.db) as db:
            revs = [r[0] for r in db.execute("SELECT rev FROM echo_themes")]
        self.assertEqual((len(revs), max(revs)), (30, 35))

    def test_validation(self):
        for bad in ([theme(name="")], [theme(), theme()], [theme(terms=["太长的一个主题词超过十二个字了"])],
                    [theme(motifs=[{"id": "x", "label": "a", "ids": [], "source": "manual"}])],
                    [theme(motifs=[{"id": "mab", "label": "a", "ids": [], "source": "magic"}])],
                    [theme(opened=["12/18"])], "not a list"):
            self.assertEqual(echo.save_themes(self.db, {"rev": 0, "themes": bad})[0], 400, bad)
        self.assertEqual(echo.load(self.db)["rev"], 0)


class ServerTests(Base):
    def setUp(self):
        super().setUp()
        (self.dir / "spaces.key").write_text("k" * 64, encoding="ascii")
        env = patch.dict(os.environ, {"RB_DATA": str(self.dir)})
        env.start()
        self.addCleanup(env.stop)
        cfg = Config({})
        for name, value in (("CFG", cfg), ("SPACES_DB", self.db)):
            p = patch.object(server, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)

    def call(self, method, path, body=None, key=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.httpd.server_address[1], timeout=5)
        headers = {"Content-Type": "application/json", "X-RB": "1"}
        if key:
            headers["X-Space-Key"] = key
        conn.request(method, path, body=json.dumps(body or {}).encode(), headers=headers)
        r = conn.getresponse()
        out = (r.status, json.loads(r.read() or b"{}"))
        conn.close()
        return out

    def test_every_echo_route_needs_the_key(self):
        for method, path in (("GET", "/api/echo"), ("POST", "/api/echo/themes"), ("POST", "/api/echo/reflections")):
            self.assertEqual(self.call(method, path)[0], 403, path)
            self.assertEqual(self.call(method, path, key="wrong")[0], 403, path)

    def test_with_the_key(self):
        k = "k" * 64
        self.assertEqual(self.call("POST", "/api/echo/reflections", {"items": [note("raaaaaaaa")]}, k),
                         (200, {"saved": 1, "ids": ["raaaaaaaa"]}))
        self.assertEqual(self.call("POST", "/api/echo/themes", {"rev": 0, "themes": [theme()]}, k), (200, {"rev": 1}))
        status, data = self.call("GET", "/api/echo", key=k)
        self.assertEqual((status, data["rev"], len(data["reflections"])), (200, 1, 1))


class BackupTests(Base):
    def test_backup_includes_echo_and_verify_checks_it(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {
                "RB_VAULT": tmp + "/notes", "RB_DATA": tmp + "/data"}):
            cfg = Config({})
            cfg.vault.mkdir()
            cfg.data.mkdir()
            (cfg.vault / "book.md").write_text("demo")
            db = cfg.file("spaces.sqlite3")
            echo.add_reflections(db, {"items": [note("raaaaaaaa")]})
            echo.save_themes(db, {"rev": 0, "themes": [theme()]})
            dest = Path(tmp) / "copy"
            recovery.backup(cfg, dest)
            self.assertGreater(recovery.verify(dest), 0)
            self.assertEqual(len(echo.load(dest / "data" / "spaces.sqlite3")["reflections"]), 1)
            with sqlite3.connect(dest / "data" / "spaces.sqlite3") as conn:
                conn.execute("UPDATE echo_reflections SET refs='{\"no\":1}'")
            with sqlite3.connect(dest / "data" / "spaces.sqlite3") as conn:
                with self.assertRaises(ValueError):
                    echo.check(conn)


if __name__ == "__main__":
    unittest.main()
