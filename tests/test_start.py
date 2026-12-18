"""双击启动时，程序或笔记索引更新过就重新生成检索台。"""
import os
import tempfile
import unittest
from unittest.mock import patch

from rizhi import __main__ as cli
from rizhi import app, pipeline
from rizhi.config import Config, SAMPLE_VAULT


class StalePageTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, {"RB_VAULT": str(SAMPLE_VAULT), "RB_DATA": tmp.name})
        env.start()
        self.addCleanup(env.stop)
        self.cfg = Config({})
        pipeline.run(self.cfg, log=lambda *_: None)

    def test_fresh_page_is_not_stale(self):
        self.assertFalse(cli._page_stale(self.cfg))

    def test_older_page_is_stale_until_rebuilt(self):
        os.utime(self.cfg.page, (0, 0))
        self.assertTrue(cli._page_stale(self.cfg))
        app.build_app(self.cfg, log=lambda *_: None)
        self.assertFalse(cli._page_stale(self.cfg))

    def test_newer_index_makes_page_stale(self):
        later = self.cfg.page.stat().st_mtime + 60
        os.utime(self.cfg.entries, (later, later))
        self.assertTrue(cli._page_stale(self.cfg))

    def test_missing_page_is_stale(self):
        self.cfg.page.unlink()
        self.assertTrue(cli._page_stale(self.cfg))


if __name__ == "__main__":
    unittest.main()
