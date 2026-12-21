# Anime Shelf

A phone-first web app for the list of anime you have watched. It installs from the browser like an app
and works offline.

**https://cid0980.github.io/anime-shelf/**

## What it does

- **Have I watched it?** Type part of a name (any language, or `#640`) and the answer shows at once.
- **Add in a tap.** Results come from AniList with posters; anything already on the shelf shows its number instead.
- **Bring your own list.** Paste a whole numbered note; the numbers are kept and the next one carries on.
- **New seasons.** Sequels of what you watched that are not on the shelf yet, airing ones first.
- **Tidy.** Possible duplicates, posters to check, scores, notes, totals.
- **Yours.** Saved on the device, with file backup and restore.

## Layout

| Folder | What is in it |
| --- | --- |
| `lib/` | Logic without any screen code: list parsing, AniList, storage, search, sequels, totals |
| `ui/` | Small DOM helpers, sheets, preferences, install prompt |
| `views/` | One file per screen |
| `tests/` | Unit tests (`node --test tests/*.test.mjs`) and a phone-sized browser test |

No framework and no runtime dependencies. GitHub Actions runs the tests, builds the site with
`scripts/build.sh` and deploys it to GitHub Pages; each run keeps screenshots as an artifact.

## Privacy

The list stays on your device. Titles are sent to [AniList](https://anilist.co) to find posters and details.
