# Rizhi 日知

> 日知其所亡，月无忘其所能。 *Each day, learn what you lacked; each month, forget nothing you have mastered.* (Analects, 19.5)

**Where do the books you have read end up?**

Over the years I collected 353 books and more than 7,000 highlights in WeRead (微信读书).

But I gradually realized that I almost never went back to most of them.

Sometimes I remembered a line a philosopher had written but not which book it came from. Sometimes I suddenly noticed that two thinkers, centuries apart, seemed to be answering the same question.

So I built Rizhi.

It helps you rediscover what you have read, search your own highlights, connect the ideas of different authors, and gradually build a body of knowledge of your own.

Local storage, mind maps, a free-form whiteboard, two-way links and reading review.

The interface is in Simplified Chinese. It was built for highlights exported from WeRead, but any Markdown notes in the [simple format](docs/笔记格式.md) work, including English books.

![Today](docs/images/home.png)

## Features

**Echo: the same thought, across years and books**

- Type a theme and Rizhi gathers every matching highlight across books and years, laid out by month: bars show the count, the line shows its share of everything you highlighted that month.
- Highlights that say similar things are grouped into motifs; a motif spanning at least 3 books and 12 months is marked as an echo. Regroup by hand, or optionally ask Claude (with your own API key) to group by meaning.
- Write down "what I think now". Entries are append-only; a month later, Echo shows what you wrote last time and asks whether you still see it that way.
- Save a theme as a thinking space, or export it as Markdown. See [docs/回声.md](docs/回声.md) (Chinese).

![Echo](docs/images/echo.png)

**Find what you have read**

- **Today**: a short daily deck of old highlights, plus "on this day" and recent reading.
- **Search**: instant full-text search with filters (book, year, tag, annotated) and Markdown export.
- **Library and book pages**: cover wall, table of contents, in-book search, related books.
- **Insights**: reading heatmap, highlights per month and per hour, top books and authors, total reading time.
- **Graph**: books linked by shared vocabulary; annotate influence / rebuttal / dialogue between books yourself.

**Connect ideas: thinking spaces**

- Start from a question and arrange cards as a **mind map, whiteboard or outline**. Templates: research question, subject framework, comparative reading, argument map.
- Cards can **cite highlights**, and link to each other with `[[wiki links]]` or typed relations (supports / rebuts / responds).
- **Write** with sources on the left and your notes on the right, with Markdown and LaTeX.
- **Review**: give a card a date; when it is due, recall first, then check your notes and the source.
- Turn a topic into an editable map, or save an AI analysis as a topic.

**Also**: favorites, annotations, tags and shareable quote cards; similar sentences; your own notes and questions; command palette (⌘K / Ctrl+K), keyboard shortcuts, dark mode, focus mode, adjustable type size, line height and width.

| Mind map | Whiteboard |
| --- | --- |
| ![Mind map](docs/images/space-map.png) | ![Whiteboard](docs/images/space-board.png) |
| **Writing** | **Insights** |
| ![Writing](docs/images/space-write.png) | ![Insights](docs/images/insights.png) |

## Quick start

Requires **Python 3.10+**. No third-party packages.

```bash
git clone https://github.com/PeijinZhao/rizhi.git
cd rizhi
python3 -m rizhi      # on Windows: py -m rizhi
```

The first run builds the page from the bundled **sample data** (public-domain books) and opens it in your browser. You can also double-click `start-mac.command`, `start-windows.bat` or `start-linux.sh`.

## Use your own notes

Rizhi reads a folder of Markdown files, one file per book:

```bash
python3 -m rizhi use ~/path/to/your/notes
```

Where the folder comes from:

1. **Obsidian + Weread Plugin** (recommended for WeRead users): the plugin's default template works as is.
2. **Built-in WeRead sync (experimental)**: get an API key from WeRead's official page (https://weread.qq.com/r/weread-skills), paste it into Rizhi, and pull highlights and thoughts directly. It only uses WeRead's official agent API and never stores your WeChat login. See [docs/微信读书同步.md](docs/微信读书同步.md).
3. **Write or convert your own**: see [docs/笔记格式.md](docs/笔记格式.md). Kindle clippings and other exports can be converted to this format.

Switch back to the sample data with `python3 -m rizhi use --sample`.

## Where your data lives

- Your notes folder is only read (written only if you use the experimental sync).
- Thinking spaces are saved to `data/spaces.sqlite3` (the last 30 changed snapshots are kept).
- Echo themes and your "what I think now" entries live in the same database; entries are append-only.
- Favorites, annotations, tags and topics live in the browser and are backed up to `data/userdata.json`.
- The generated page is `data/日知.html`. It contains a local access key, so don't share it or the `data/` folder.
- The local server listens on `127.0.0.1` only and exits after 6 idle hours.

`data/` and `config.json` are git-ignored.

## Notes

- A personal project, maintained on a best-effort basis. Issues and pull requests are welcome.
- Not affiliated with WeRead, Tencent or Obsidian.
- Sample data: 论语, 道德经, 庄子, 世说新语 and 人间词话 are public domain (论语 text from [chinese-poetry](https://github.com/chinese-poetry/chinese-poetry)); *Walden* and *Meditations* (Meric Casaubon's translation) are from Project Gutenberg. Highlight dates and the sample "thoughts" were made up for the demo.
- The example topics were compiled by the author from books the author has read; every excerpt is attributed to its book and author and is included for demonstration.
- Math is rendered with [KaTeX](https://katex.org) (MIT), bundled in `rizhi/web/91_katex.js` with its copyright notice.

## License

[MIT](LICENSE)
