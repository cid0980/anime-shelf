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
- **Sync.** Optional Google sign-in shows the same list on any phone. It works offline and catches up later.
- **Yours.** Saved on the device, with file backup and restore.

## Pictures

The anime pictures are AI-generated fan art of Mahiru Shiina from *The Angel Next Door Spoils Me Rotten*, drawn
for this app. The character belongs to her creators; this is not official art. The font is
[Nunito](https://github.com/googlefonts/nunito) (`fonts/OFL.txt`).

## Layout

| Folder | What is in it |
| --- | --- |
| `lib/` | Logic without any screen code: list parsing, AniList, storage, search, sequels, totals |
| `ui/` | Small DOM helpers, sheets, preferences, install prompt |
| `views/` | One file per screen |
| `cloud/` | Google sign-in and Firestore, bundled into one file that loads only when sync is used |
| `tests/` | Unit tests (`npm test`), phone-sized browser tests, sync and security rules on the Firebase emulator |

No UI framework; the one library is the Firebase SDK, for sync. GitHub Actions runs the tests, builds the site with
`scripts/build.sh`, deploys it to GitHub Pages and then checks the deployed site. Each run keeps screenshots as artifacts.

## Sync

The browser keeps the shelf in IndexedDB; that copy is what the app reads and searches. When signed in, changes are
sent to `shelves/{uid}/anime/{entry}` in Firestore and changes from other devices are fetched; the newer change to an
entry wins and removals are carried as marks. `firestore.rules` lets each account read and write only its own shelf.
The web keys in `cloud/config.js` are public identifiers, not secrets.

## Privacy

The list stays on your device unless you sign in to sync it. Titles are sent to [AniList](https://anilist.co) to find
posters and details.
