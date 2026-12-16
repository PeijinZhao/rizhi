# Rizhi 日知

> 日知其所亡，月无忘其所能。 *Each day, learn what you lacked; each month, forget nothing you have mastered.* (Analects, 19.5)

A personal, offline library of your book highlights: search them, revisit a few every day, and organize them by theme.

It is a single offline web page. Everything stays on your computer; there is no account to create.

The interface is in Simplified Chinese. It was built for highlights exported from WeRead (微信读书), but any Markdown notes in the [simple format](docs/笔记格式.md) work, including English books.

![Today](docs/images/home.png)

## Features

- **Today**: a short daily deck of old highlights, set vertically like a page from a book, plus "on this day" and recent reading.
- **Search**: instant full-text search with filters (book, year, tag, annotated) and Markdown export.
- **Library and book pages**: cover wall, table of contents, in-book search, related books.
- **Insights**: reading heatmap, highlights per month and per hour, top books and authors, yearly summary.
- **Graph**: books linked by shared vocabulary; annotate influence / rebuttal / dialogue between books yourself.
- **Topics**: highlights on one theme grouped into viewpoints, each with a counter-perspective book; card, mind-map and outline views. Eleven example topics are included.
- **Favorites, notes, tags, quote cards**, "similar sentences", your own notes and questions.
- **AI analysis** (optional): bring your own Claude API key to summarize viewpoints on a theme and save the result as a topic.
- Command palette (⌘K / Ctrl+K), keyboard shortcuts, dark mode.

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
2. **Built-in WeRead sync (experimental)**: log in by scanning a QR code and pull highlights directly. It relies on interfaces WeRead does not publicly guarantee; it may break at any time and account restrictions cannot be ruled out. See [docs/微信读书同步.md](docs/微信读书同步.md).
3. **Write or convert your own**: see [docs/笔记格式.md](docs/笔记格式.md). Kindle clippings and other exports can be converted to this format.

Switch back to the sample data with `python3 -m rizhi use --sample`.

## Where your data lives

- Your notes folder is only read (written only if you use the experimental sync).
- The generated page is `data/日知.html`.
- Favorites, annotations, tags and topics live in the browser and are backed up to `data/userdata.json` while the local server runs.
- The local server listens on `127.0.0.1` only and exits after 6 idle hours.

`data/` and `config.json` are git-ignored.

## Notes

- A personal project, maintained on a best-effort basis. Issues and pull requests are welcome.
- Not affiliated with WeRead, Tencent or Obsidian.
- Sample data: 论语, 道德经, 庄子, 世说新语 and 人间词话 are public domain (论语 text from [chinese-poetry](https://github.com/chinese-poetry/chinese-poetry)); *Walden* and *Meditations* (Meric Casaubon's translation) are from Project Gutenberg. Highlight dates and the sample "thoughts" were made up for the demo.
- The example topics were compiled by the author from books the author has read; every excerpt is attributed to its book and author and is included for demonstration.

## License

[MIT](LICENSE)
