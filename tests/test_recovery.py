import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from rizhi.config import Config
from rizhi.recovery import backup, verify


class RecoveryTest(unittest.TestCase):
    def test_copy(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {
                'RB_VAULT': tmp+'/notes', 'RB_DATA': tmp+'/data'}):
            cfg = Config({})
            cfg.vault.mkdir()
            cfg.data.mkdir()
            (cfg.vault/'book.md').write_text('demo')
            (cfg.vault/'.obsidian').mkdir()
            (cfg.vault/'.obsidian'/'plugin.json').write_text('secret')
            cfg.file('spaces.key').write_text('secret')
            cfg.file('weread').mkdir()
            cfg.file('weread/key.json').write_text('secret')
            cfg.file('userdata.json').write_text('{}')
            db = sqlite3.connect(cfg.file('spaces.sqlite3'))
            try:
                db.execute('PRAGMA journal_mode=WAL')
                db.execute('CREATE TABLE spaces(content TEXT)')
                db.execute("INSERT INTO spaces VALUES ('[]')")
                db.commit()
                dest = Path(tmp)/'copy'
                self.assertEqual(backup(cfg,dest),verify(dest))
            finally:
                db.close()
            self.assertEqual({p.name for p in (dest/'data').iterdir()},
                             {'spaces.sqlite3','userdata.json'})
            self.assertFalse((dest/'vault/.obsidian').exists())
            with self.assertRaises(FileExistsError):
                backup(cfg,dest)
            with self.assertRaises(ValueError):
                backup(cfg,cfg.vault/'copy')
            (dest/'vault/book.md').write_text('modified')
            with self.assertRaises(ValueError):
                verify(dest)
            self.assertEqual((cfg.vault/'book.md').read_text(),'demo')
