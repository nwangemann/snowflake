# Snowflake

Cut a folded paper wedge, then unfold it into a paper snowflake that is yours alone, and turn it in the light. Works on a phone and on a desktop.

**[Cut your own](https://nwangemann.github.io/snowflake/)**, or **[watch a finished one unfold](https://nwangemann.github.io/snowflake/#f=zAUsAtP8BBgQIBJTcAdgHuD0AAKh4yxnvOggG-qgB-gjsIwDsI94-rg_Ca-VM10fMGekjCATidZ4K3B4AlBzSMK0PlhwBBuZMvhTMGYACgAg)**: the whole snowflake is in that link.

It is free and made for fun, and it shows how a few folds and a pair of scissors make a snowflake: every cut in the folded paper comes back on every arm, mirrored and turned, the way it does with real paper.

![A folded sheet is cut three times with the scissors, then opens fold by fold into a snowflake with six arms](docs/images/snowflake.gif)

![The folded paper on a dark table, with four cuts in it and a fifth under way](docs/images/cutting.jpg)

![The same paper unfolded into a snowflake with six arms, beside a card with its name, Smitten Devotion](docs/images/snowflake.jpg)

## What you can do

- **Cut.** Drag the scissors across the paper, or draw a closed loop for a hole. Smooth tidies your line; Exact keeps it as you drew it.
- **Stamp.** Place one of twelve shapes, then move, turn and stretch it before you cut it.
- **Decorate.** One tap dresses the whole sheet: a scalloped rim, a row of beads, a field of dots, or a set that belongs together. You can also paint a patch of a pattern by hand.
- **Surprise.** Let the app make the next cut, in the calmest part of the paper.
- **Unfold.** Watch the paper open, then drag the snowflake to turn it. Keep cutting folds it up again.
- **Begin again.** The menu starts a sheet for 4, 5, 6, 8 or 12 points: plain, round or pointed.

<img src="docs/images/phone.jpg" alt="The same snowflake on a phone, over its card" width="300">

Each snowflake gets a name and a number, and is kept on your device. On its card you can:

- save it as a picture (with your initials, if you like), a phone wallpaper, a drawing for a cutting machine, or a template to fold and cut from real paper;
- share it as a link, which holds the snowflake itself and opens with the full unfolding;
- try a border on it, see the same cuts at another number of points, or watch it grow cut by cut.

Save a copy, in the menu, puts everything you have saved into one file. Open a copy brings it back, on the same device or another.

Added to a phone's home screen, or installed from the browser on a computer, Snowflake opens in a window of its own.

## Controls

On a touch screen, one finger uses the tool, two fingers move and zoom the paper, a tap with two fingers is Undo and a tap with three is Redo.

| Key                              | What it does                                       |
| -------------------------------- | -------------------------------------------------- |
| `S`, `T`, `P`                    | Scissors, Stamps, Decorate                         |
| `R`                              | Surprise                                           |
| `E`                              | Smooth or Exact                                    |
| `U`                              | Unfold                                             |
| `Enter`, `Esc`                   | Cut or drop what is waiting                        |
| Arrows, `[` `]`, `+` `-`         | Move, turn and resize a waiting stamp              |
| `Cmd/Ctrl+Z`, `Shift+Cmd/Ctrl+Z` | Undo, Redo                                         |
| Mouse wheel, `+` `-`, `0`        | Zoom in and out, and back to the whole paper       |
| Arrows, `+` `-`, `0`             | Turn and zoom the open snowflake, and send it back |
| Space and drag                   | Move the paper                                     |
| `M`                              | Sound on or off                                    |

You can make, unfold, save and share a snowflake with the keyboard alone. Cutting freehand, brushing a decoration onto one part of the paper and moving the paper need a mouse or a finger. [Features](docs/features.md) describes it all in detail.

## Privacy

No accounts, no server, no analytics and no cookies. Everything you make stays on your device. A link you share carries the snowflake in the link itself, and nothing is uploaded.

## Good to know

- **This is a demo.** An update may change how links and saved snowflakes open, or stop old ones from opening. A saved picture always lasts.
- **Saved snowflakes live in one browser on one device, and that browser can clear them.** On an iPhone, iPad or Mac, Safari clears what a site has kept after seven days of using Safari without opening that site. To keep them all, press Menu, See all and Save a copy now and then, and put the file somewhere safe: Open a copy brings everything in it back, on this device or a new one. Clearing your browsing data removes saved snowflakes too, and a private window forgets them when it closes.
- If your device is completely full, the browser can lose everything a site has saved. Keep some room free, and keep a copy somewhere else.
- The app needs the network to open, also from a home screen. On an iPhone or iPad, the app on the home screen keeps its snowflakes apart from Safari's: Save a copy in one and Open a copy in the other brings them over.
- A snowflake somebody sent you is not added to your saved ones. It stays through a reload, for as long as its link is in the address, so keep the link.
- A snowflake with a very large number of cuts does not fit in a link. The app says so, and its picture can still be saved.
- If a paper keeps the page from opening, the page offers Open a new sheet. The old paper is put aside on your device. To get it back, press Save a copy in the menu (under See all, once you have saved snowflakes), then Open a copy, and choose that file: the paper comes in among your saved snowflakes, folded.
- In Safari on a Mac, `Tab` passes over buttons unless you have changed that in Safari's settings. `Option+Tab` reaches them.
- It needs a current browser with WebGL 2. On phones it has been tried in Safari on an iPhone, but not yet on an Android phone. Saving and opening a copy has not yet been tried on a real phone, so look that the file is where you put it.

## How it is made

The paper is an exact shape made of points and lines, not a picture. The snowflake is that shape repeated by the symmetries of its folds and drawn in 3D, so it is sharp at any size. The paper, the snow and the sounds are made by the app as it runs, not loaded from picture or sound files.

Built with Vite, React, TypeScript and three.js, by an AI coding agent steered by a person: see [How it is built](docs/ai-workflow.md).

## Run it yourself

Requires Node 24 or newer.

```sh
npm install
npm run dev
```

Then open http://localhost:5185.

## Docs

- [Features](docs/features.md)
- [Architecture](docs/architecture.md)
- [File format](docs/file-format.md)
- [Development](docs/development.md)
- [Standards](docs/standards.md)
- [Dependencies](docs/dependencies.md) and [data sources](docs/data-sources.md)
- [Decisions](docs/adr/)
- [Changelog](CHANGELOG.md)

## License

MIT. See [LICENSE](LICENSE).
