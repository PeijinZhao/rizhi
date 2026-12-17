"""微信读书同步：只用官方 API Key。网络全部用假网关代替。"""
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from rizhi import weread


class FakeGateway:
    """按 api_name 回包，并记下每次请求的参数。"""

    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def __call__(self, api_name, key, **params):
        self.calls.append((api_name, dict(params)))
        r = self.routes.get(api_name, {})
        return r(**params) if callable(r) else r


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.vault = root / "vault"
        self.vault.mkdir()
        self.data = root / "data"
        cfg = root / "config.json"
        cfg.write_text(json.dumps({"vault": str(self.vault), "data_dir": str(self.data)}), encoding="utf-8")
        self.env = patch.dict(os.environ, {"RB_CONFIG": str(cfg)}, clear=False)
        self.env.start()
        for k in ("RB_VAULT", "RB_DATA", "WEREAD_API_KEY"):
            os.environ.pop(k, None)
        weread._upgrade_note = None
        self.sleep = patch.object(weread.time, "sleep")
        self.sleep.start()

    def tearDown(self):
        self.sleep.stop()
        self.env.stop()
        self.tmp.cleanup()

    def session_file(self):
        return self.data / "weread" / "session.json"


class KeyTests(Base):
    def test_old_scan_login_session_is_migrated(self):
        f = self.session_file()
        f.parent.mkdir(parents=True)
        f.write_text(json.dumps({"cookies": {"wr_vid": "1", "wr_skey": "secret"}, "vid": "1",
                                 "login_at": "2026-12-01T10:00:00", "name": "读者", "api_key": "wrk-old"}))
        s = weread.load_session()
        self.assertEqual(s["api_key"], "wrk-old")
        self.assertEqual(s["source"], "saved")
        on_disk = json.loads(f.read_text())
        self.assertNotIn("cookies", on_disk)
        self.assertNotIn("vid", on_disk)
        self.assertEqual(on_disk["saved_at"], "2026-12-01T10:00:00")

    def test_old_session_without_key_is_removed(self):
        f = self.session_file()
        f.parent.mkdir(parents=True)
        f.write_text(json.dumps({"cookies": {"wr_vid": "1", "wr_skey": "secret"}, "vid": "1"}))
        self.assertIsNone(weread.load_session())
        self.assertFalse(f.exists())

    def test_key_sources_in_order(self):
        self.assertEqual(weread.current_key(), (None, ""))
        with patch.dict(os.environ, {"WEREAD_API_KEY": " wrk-env "}):
            self.assertEqual(weread.current_key(), ("wrk-env", "env"))
            with patch.object(weread, "_gateway", FakeGateway({"/user": {"name": "读者"}})):
                weread.save_key("wrk-mine")
            self.assertEqual(weread.current_key(), ("wrk-mine", "saved"))

    def test_env_key_is_never_written_to_disk(self):
        with patch.dict(os.environ, {"WEREAD_API_KEY": "wrk-env"}):
            s = weread.load_session()
            s["last_sync"] = "2026-12-16T10:00:00"
            weread.save_session(s)
        on_disk = json.loads(self.session_file().read_text())
        self.assertNotIn("api_key", on_disk)
        self.assertEqual(on_disk["last_sync"], "2026-12-16T10:00:00")

    def test_plugin_key_only_when_configured(self):
        plugin = Path(self.tmp.name) / "data.json"
        plugin.write_text(json.dumps({"wereadApiKey": "wrk-plugin"}))
        self.assertEqual(weread.current_key(), (None, ""))
        cfg = json.loads(Path(os.environ["RB_CONFIG"]).read_text())
        cfg["weread_plugin_data"] = str(plugin)
        Path(os.environ["RB_CONFIG"]).write_text(json.dumps(cfg))
        self.assertEqual(weread.current_key(), ("wrk-plugin", "plugin"))

    def test_save_key_cleans_and_checks(self):
        gw = FakeGateway({"/user": {"name": "读者", "avatar": "a.png"}})
        with patch.object(weread, "_gateway", gw):
            u = weread.save_key("  export WEREAD_API_KEY='wrk-abc123'  ")
        self.assertEqual(u["name"], "读者")
        self.assertEqual(json.loads(self.session_file().read_text())["api_key"], "wrk-abc123")
        for bad in ("", "wrk abc", "   "):
            with self.assertRaises(weread.WeReadError):
                weread.save_key(bad)

    def test_rejected_key_is_not_saved(self):
        def deny(api_name, key, **params):
            raise weread.LoginExpired("apikey invalid")
        with patch.object(weread, "_gateway", deny):
            with self.assertRaises(weread.WeReadError):
                weread.save_key("wrk-bad")
        self.assertFalse(self.session_file().exists())


class PagingTests(Base):
    def test_notebooks_follow_last_sort(self):
        pages = {None: {"books": [{"bookId": "1", "sort": 30}, {"bookId": "2", "sort": 20}], "hasMore": 1},
                 20: {"books": [{"bookId": "2", "sort": 20}, {"bookId": "3", "sort": 10}], "hasMore": 1},
                 10: {"books": [], "hasMore": 0}}
        gw = FakeGateway({"/user/notebooks": lambda count, lastSort=None: pages[lastSort]})
        with patch.object(weread, "_gateway", gw):
            books = weread.fetch_notebooks("wrk")
        self.assertEqual([b["bookId"] for b in books], ["1", "2", "3"])
        self.assertEqual([c[1].get("lastSort") for c in gw.calls], [None, 20, 10])
        self.assertTrue(all("params" not in c[1] for c in gw.calls))

    def test_reviews_follow_synckey(self):
        def page(bookid, synckey, count):
            n0 = {0: 0, 7: 20, 9: 40}[synckey]
            n = min(count, 45 - n0)
            return {"reviews": [{"review": {"reviewId": f"r{n0 + i}", "content": "x"}} for i in range(n)],
                    "hasMore": 1 if n0 + n < 45 else 0, "synckey": {0: 7, 7: 9, 9: 11}[synckey]}
        gw = FakeGateway({"/review/list/mine": lambda **p: page(**{k: p[k] for k in ("bookid", "synckey")}, count=20)})
        with patch.object(weread, "_gateway", gw):
            rv = weread.fetch_reviews("b1", "wrk")
        self.assertEqual(len(rv["reviews"]), 45)
        self.assertEqual([c[1]["synckey"] for c in gw.calls], [0, 7, 9])


class SyncTests(Base):
    def setUp(self):
        super().setUp()
        f = self.session_file()
        f.parent.mkdir(parents=True)
        f.write_text(json.dumps({"api_key": "wrk-test"}))

    def routes(self, reviews):
        return {
            "/user/notebooks": {"books": [{"bookId": "b1", "sort": 5, "noteCount": 2, "reviewCount": 1,
                                           "book": {"title": "测试书", "author": "某人"}}], "hasMore": 0},
            "/book/bookmarklist": {"updated": [
                {"bookmarkId": "b1_1_0-5", "chapterUid": 1, "range": "0-5", "markText": "第一句", "createTime": 1700000000},
                {"bookmarkId": "b1_1_9-15", "chapterUid": 1, "range": "9-15", "markText": "第二句", "createTime": 1700000100}]},
            "/review/list/mine": reviews,
            "/book/chapterinfo": {"chapters": [{"chapterUid": 1, "chapterIdx": 1, "title": "第一章", "level": 1}]},
            "/book/info": {"bookId": "b1", "title": "测试书", "author": "某人"},
            "/book/getprogress": {"book": {"progress": 40, "recordReadingTime": 0, "startReadingTime": 0}},
            "/book/readinfo": {"readingTime": 3720, "readingBookDate": 1700000000},
        }

    def test_full_sync_writes_thoughts_and_dates(self):
        reviews = {"reviews": [{"review": {"reviewId": "r1", "type": 1, "chapterUid": 1, "range": "0-5",
                                           "content": "我的想法", "createTime": 1700000050}}], "hasMore": 0}
        with patch.object(weread, "_gateway", FakeGateway(self.routes(reviews))):
            r = weread.sync(log=lambda *_: None)
        self.assertEqual(r["created"], ["测试书"])
        md = (self.vault / "测试书.md").read_text(encoding="utf-8")
        self.assertIn("> 💭 我的想法", md)
        self.assertIn("readingTime: 1小时2分钟", md)
        self.assertNotIn("1969", md)
        self.assertNotIn("1970-01-01", md)
        state = json.loads((self.data / "weread" / "sync_state.json").read_text())
        self.assertEqual(state["b1"]["api"], "agent")

    def test_book_kept_when_thoughts_fail(self):
        reviews_ok = {"reviews": [{"review": {"reviewId": "r1", "type": 1, "chapterUid": 1, "range": "0-5",
                                              "content": "我的想法"}}], "hasMore": 0}
        with patch.object(weread, "_gateway", FakeGateway(self.routes(reviews_ok))):
            weread.sync(log=lambda *_: None)
        before = (self.vault / "测试书.md").read_text(encoding="utf-8")

        def broken(**p):
            raise weread.WeReadError("网关超时")
        with patch.object(weread, "_gateway", FakeGateway(self.routes(broken))):
            r = weread.sync(full=True, log=lambda *_: None)
        self.assertEqual(r["failed"], ["测试书"])
        self.assertEqual((self.vault / "测试书.md").read_text(encoding="utf-8"), before)

    def test_old_state_compares_counts_only(self):
        (self.vault / "测试书.md").write_text('---\nbookId: "b1"\nnoteCount: 2\n---\n> 📌 a\n> 📌 b\n', encoding="utf-8")
        st = self.data / "weread" / "sync_state.json"
        st.write_text(json.dumps({"b1": {"sort": 999, "noteCount": 2, "reviewCount": 1, "file": "测试书.md"}}))
        gw = FakeGateway(self.routes({"reviews": [], "hasMore": 0}))
        with patch.object(weread, "_gateway", gw):
            r = weread.sync(log=lambda *_: None)
        self.assertEqual(r["checked"], 0)
        self.assertNotIn("/book/bookmarklist", [c[0] for c in gw.calls])

    def test_bad_key_stops_sync(self):
        def deny(api_name, key, **params):
            raise weread.LoginExpired("apikey expired")
        with patch.object(weread, "_gateway", deny):
            with self.assertRaises(weread.LoginExpired):
                weread.sync(log=lambda *_: None)

    def test_no_key(self):
        self.session_file().unlink()
        with self.assertRaises(weread.LoginExpired):
            weread.sync(log=lambda *_: None)


class GatewayTests(unittest.TestCase):
    def test_request_is_flat_and_versioned(self):
        seen = {}

        class Resp:
            status = 200
            headers = {}

            def read(self):
                return b'{"errcode":0,"name":"x"}'

        def fake_urlopen(req, timeout=0):
            seen["body"] = json.loads(req.data)
            seen["auth"] = req.get_header("Authorization")
            return Resp()
        with patch.object(weread.urllib.request, "urlopen", fake_urlopen):
            weread._gateway("/user/notebooks", "wrk-k", count=100, lastSort=5)
        self.assertEqual(seen["body"], {"api_name": "/user/notebooks", "skill_version": weread.SKILL_VERSION,
                                        "count": 100, "lastSort": 5})
        self.assertEqual(seen["auth"], "Bearer wrk-k")

    def test_auth_errors(self):
        self.assertTrue(weread._looks_like_auth(-1, "apikey invalid"))
        self.assertTrue(weread._looks_like_auth(401, ""))
        self.assertFalse(weread._looks_like_auth(-1, "参数无效"))

    def test_zero_timestamp_has_no_date(self):
        self.assertEqual(weread.fmt_date(0), "")
        self.assertEqual(weread.fmt_date(None), "")
        self.assertTrue(weread.fmt_date(1700000000).startswith("2023-11-1"))


if __name__ == "__main__":
    unittest.main()
