"""回声页面的浏览器测试：示例数据、无头 Chromium、内存里的假服务。

本机没装 Playwright（或没装 Chromium）时跳过；CI 的 ubuntu 任务里一定会跑。
测试主题用「天」：示例数据里命中 11 条、来自 5 本书，跨 2023-02 到 2025-05。
"""
import os
import socket
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from rizhi import pipeline
from rizhi.config import Config, SAMPLE_VAULT

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover - 本机没装就跳过
    sync_playwright = None

# 内存里的假服务，照 tests/interaction.js 的做法替换 api() 和 bridgeConnect()。
# 数据放在 localStorage 的 __fake_server 里，刷新页面后还在，用来模拟本机数据库。
FAKE = """(online) => {
  const load = () => JSON.parse(localStorage.getItem('__fake_server') ||
    '{"rev":0,"themes":[],"reflections":[],"srev":0,"spaces":[],"calls":[]}');
  const keep = db => localStorage.setItem('__fake_server', JSON.stringify(db));
  const copy = x => JSON.parse(JSON.stringify(x));
  bridgeConnect = async () => online;
  api = async (method, path, body) => {
    if (!online) return {ok: false, status: 0, data: {error: 'offline'}};
    const db = load();
    db.calls.push(method + ' ' + path);
    let res = {ok: false, status: 404, data: {error: 'not found'}};
    if (path === '/api/echo' && method === 'GET')
      res = {ok: true, status: 200, data: {rev: db.rev, themes: db.themes, reflections: db.reflections}};
    else if (path === '/api/echo/reflections') {
      const have = new Set(db.reflections.map(r => r.id)), ids = [];
      for (const r of body.items) { ids.push(r.id); if (!have.has(r.id)) db.reflections.push(copy(r)); }
      res = {ok: true, status: 200, data: {saved: ids.length, ids}};
    } else if (path === '/api/echo/themes') {
      if (body.rev !== db.rev) res = {ok: false, status: 409, data: {error: '另一个窗口改过回声的主题'}};
      else { db.rev += 1; db.themes = copy(body.themes); res = {ok: true, status: 200, data: {rev: db.rev}}; }
    } else if (path === '/api/spaces') {
      if (method === 'POST') { db.srev += 1; db.spaces = copy(body.spaces); }
      res = {ok: true, status: 200, data: {rev: db.srev, spaces: db.spaces}};
    }
    keep(db);
    return res;
  };
}"""


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipIf(sync_playwright is None, "没装 Playwright")
class EchoBrowserTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        # 换一个没人用的端口，免得碰到本机正在运行的日知服务
        env = patch.dict(os.environ, {"RB_VAULT": str(SAMPLE_VAULT), "RB_DATA": tmp.name, "RB_PORT": str(free_port())})
        env.start()
        self.addCleanup(env.stop)
        cfg = Config({})
        pipeline.run(cfg, log=lambda _: None)
        self.url = cfg.page.resolve().as_uri()
        pw = sync_playwright().start()
        self.addCleanup(pw.stop)
        try:
            self.browser = pw.chromium.launch()
        except Exception as e:  # pragma: no cover - 装了包但没装浏览器
            self.skipTest("没装 Chromium：" + str(e).splitlines()[0])
        self.addCleanup(self.browser.close)
        self.errors = []

    def open(self, ctx, hash_, online, size=None):
        page = ctx.new_page()
        if size:
            page.set_viewport_size(size)
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.goto(self.url + "#home")
        page.evaluate(FAKE, online)
        page.evaluate("h => { location.hash = h; }", hash_)
        page.wait_for_selector("#view .echo-head, #view #echoStart, #view .ws-top, #view .ph", timeout=5000)
        page.wait_for_timeout(300)
        return page

    def motifs(self, page):
        return page.evaluate("JSON.parse(localStorage.getItem('rizhi_echo_v1')).themes.find(t => t.name === '天').motifs")

    def move_into(self, page, label):
        # 从「未归组」里拿第一条
        loose = page.locator("details.echo-loose")
        if not loose.evaluate("d => d.open"):
            loose.locator("summary").click()
        loose.locator(".echo-q [data-echo=move]").first.click()
        page.locator(".echo-pick [data-key]", has_text=label).first.click()
        page.wait_for_timeout(200)

    def test_echo_page(self):
        ctx = self.browser.new_context(viewport={"width": 1280, "height": 900})
        ctx.clock.install()
        page = self.open(ctx, "#echo", online=False)

        # 1. 输入「天」：11 条、时间图、母题卡片或「暂时归不成组」
        page.fill("#echoQ", "天")
        page.press("#echoQ", "Enter")
        page.wait_for_selector(".echo-stats")
        self.assertTrue(page.inner_text(".echo-stats").startswith("11 条 · 5 本书 · 2023-02 至 2025-05"))
        self.assertGreater(page.locator("svg.echo-chart rect.bar").count(), 0)
        self.assertTrue(page.locator(".echo-motif").count() or "暂时归不成组" in page.inner_text(".echo-main"))

        # 2. 本地服务没开时写一句：先暂存在浏览器，刷新后还在
        page.fill("#echoText", "离线时写的一句")
        page.click("[data-echo=save]")
        page.wait_for_timeout(300)
        self.assertIn("已暂存在浏览器", page.inner_text("#echoStatus"))
        page.close()
        page = self.open(ctx, "#echo/%E5%A4%A9", online=False)
        self.assertIn("离线时写的一句", page.inner_text(".echo-history"))

        # 3. 服务连上后（每 20 秒重试一次）自动补存，假服务收到那一条
        page.evaluate(FAKE, True)
        ctx.clock.fast_forward(21000)
        page.wait_for_timeout(500)
        db = page.evaluate("JSON.parse(localStorage.getItem('__fake_server'))")
        self.assertIn("POST /api/echo/reflections", db["calls"])
        self.assertEqual([r["body"] for r in db["reflections"]], ["离线时写的一句"])
        self.assertEqual(page.inner_text("#echoStatus"), "已保存至本机")

        # 4. 用「归到…」把两条划线放进新的一组：变成手动母题，刷新后保持
        self.move_into(page, "新建一组")
        self.move_into(page, "新的一组")
        motifs = self.motifs(page)
        self.assertEqual([(m["label"], m["source"], len(m["ids"])) for m in motifs], [("新的一组", "manual", 2)])
        # 放回它本来所在的组：什么也不变（以前会把整组弄丢）
        page.locator(".echo-motif .echo-q [data-echo=move]").first.click()
        page.locator(".echo-pick [data-key]", has_text="新的一组").first.click()
        page.wait_for_timeout(200)
        self.assertEqual(len(self.motifs(page)[0]["ids"]), 2)
        page.wait_for_timeout(800)
        page.close()
        page = self.open(ctx, "#echo/%E5%A4%A9", online=True)
        self.assertIn("已确认", page.inner_text(".echo-motif header"))
        self.assertEqual(len(self.motifs(page)[0]["ids"]), 2)

        # 未归组很多时，用书名或词找到要归组的那条
        page.locator("details.echo-loose summary").click()
        page.locator("#echoFilter").press_sequentially("人间词话")
        page.wait_for_timeout(500)
        self.assertEqual(page.locator("details.echo-loose .echo-q").count(), 1)
        self.assertIn("找到 1 条", page.inner_text("details.echo-loose"))
        self.assertEqual(page.evaluate("document.activeElement.id"), "echoFilter")
        page.locator("details.echo-loose .echo-q [data-echo=move]").click()
        page.locator(".echo-pick [data-key]", has_text="新的一组").first.click()
        page.wait_for_timeout(200)
        self.assertEqual(len(self.motifs(page)[0]["ids"]), 3)

        # 5. 存进思维空间：跳到新空间，根节点是「天」，母题节点的引用数等于组里的条数
        page.click("[data-echo=space]")
        page.wait_for_timeout(500)
        self.assertTrue(page.evaluate("location.hash").startswith("#spaces/"))
        nodes = page.evaluate("JSON.parse(localStorage.getItem('rizhi_spaces_v1')).spaces[0].nodes")
        self.assertEqual((nodes[0]["title"], nodes[0]["type"]), ("天", "问题"))
        motif = next(n for n in nodes if n["type"] == "观点")
        self.assertEqual((motif["title"], len(motif["refs"])), ("新的一组", 3))
        self.assertTrue(any(n["type"] == "思考" and "离线时写的一句" in n["text"] for n in nodes))
        page.close()

        # 6. 手机尺寸：没有横向滚动，「归到…」可用
        page = self.open(ctx, "#echo/%E5%A4%A9", online=True, size={"width": 390, "height": 844})
        self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth - innerWidth"), 0)
        before = len(self.motifs(page)[0]["ids"])
        self.move_into(page, "新的一组")
        self.assertEqual(len(self.motifs(page)[0]["ids"]), before + 1)

        # 7. 整个过程没有页面报错
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
