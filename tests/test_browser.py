import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from rizhi import pipeline
from rizhi.config import Config, SAMPLE_VAULT

HERE = Path(__file__).resolve().parent


class BrowserTest(unittest.TestCase):
    @unittest.skipUnless(sys.platform == "darwin" and shutil.which("clang"), "macOS WebKit")
    def test_gestures(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {
            "RB_VAULT": str(SAMPLE_VAULT), "RB_DATA": tmp,
        }):
            cfg = Config({})
            pipeline.run(cfg, log=lambda _: None)
            html = cfg.page.read_text(encoding="utf-8")
            setup = """<script>
              /*SERVER*/
              window.onerror=msg=>window.result='FAIL '+msg;
              const memory=new Map();
              Object.defineProperty(window,'localStorage',{value:{
                getItem:k=>memory.get(k)??null, setItem:(k,v)=>memory.set(k,String(v)),
                removeItem:k=>memory.delete(k), clear:()=>memory.clear()
              }});
            </script>"""
            html = html.replace("<head>", "<head>" + setup, 1)
            test = (HERE / "interaction.js").read_text(encoding="utf-8")
            cfg.page.write_text(html.replace("</body>", "<script>"+test+"</script></body>"), encoding="utf-8")
            exe = Path(tmp) / "webkit"
            subprocess.run(["clang","-fobjc-arc","-Wno-deprecated-declarations",str(HERE/"webkit.m"),
                            "-framework","Cocoa","-framework","WebKit","-o",str(exe)],check=True)
            p = subprocess.run([str(exe),str(cfg.page)],capture_output=True,text=True,timeout=30)
            self.assertEqual(p.returncode, 0, p.stderr[-1200:])
