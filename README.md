# V2EX Reading Desk

A local reading layer for V2EX: search the feed, mark what you have read, and read topics with less clutter. Everything stays in your browser.

![The Reading Desk toolbar above the V2EX feed: topic search, unread markers and focus mode, with the ad slots removed](docs/feed.png)

A small, local-first userscript that makes V2EX easier to scan and read without changing the site’s content or sending data anywhere.

## Features

- **Topic search** — filter the current feed instantly with `/`.
- **Read/unread markers** — mark topics locally from the feed or topic page; state is stored in this browser only.
- **Unread/read filters** — quickly focus on topics you have not reviewed yet.
- **Ad cleanup** — removes AdSense slots (including the in-article and in-reply wrappers) and V2EX's promoted-campaign box from `#Main` and `#Rightbar`, so reading flow is uninterrupted and no empty ad shells are left behind.
- **Focus mode** — hide `#Rightbar` and widen the main column with `F` or the toolbar button.
- **Reply hierarchy** — replies keep their chronological order, while leading `@username` or `回复 @username` references are connected to the matching earlier reply.
- **Quote-aware reading** — detected quote blocks receive a clear visual treatment, and linked reply chips jump to the referenced comment and highlight it briefly.
- **Topic reading bar** — a sticky topic header keeps the title and reading controls available while replies scroll past.
- **Reader typography** — wider line-height, comfortable line length, responsive spacing, and persistent `A−` / `A+` text sizing for topic content and replies.
- **Reading progress** — a subtle top progress line on topic pages; reaching roughly 72% marks the topic read.
- **Responsive layout** — the injected controls collapse cleanly on narrow screens.

## Install

1. Install Tampermonkey or Violentmonkey.
2. Open `v2ex-reading-desk.user.js` in the extension editor, or drag it into the manager.
3. Visit [V2EX](https://www.v2ex.com/).

## Privacy

The script has `@grant none`, makes no network requests, and stores topic keys plus timestamps, the Focus-mode preference, and the reader text-size preference in page-visible `localStorage` under `v2ex-reading-desk:v1`. No sensitive data is stored.

## Compatibility

The script is intentionally defensive around V2EX’s classic server-rendered DOM. It prefers stable structural hooks (`#Main`, `#Rightbar`, `.cell.item`, `.cell[id^="r_"]`, `.topic_content`, `.reply_content`, and `/member/<name>` links), removes known ad containers (`ins.adsbygoogle` subtrees and `#pro-campaign-container`), and rescans after DOM changes/navigation so it remains useful if a page fragment is refreshed. `/` focuses the feed search, `F` toggles Focus mode, and `R` toggles read state on a topic page. Reply hierarchy is only inferred when a reply contains a leading `@username` or `回复 @username` reference that matches an earlier author; unreferenced replies remain chronological. Clearly quote-prefixed text and structured quote blocks receive quote styling. Browser shortcuts with Ctrl/Cmd/Alt are left untouched.

## Preview harness

`preview/` is an unpacked Chrome wrapper for repeatable local visual QA. It holds no screenshots. `preview/content.js` is a synchronized copy of the userscript body; after source changes, run `npm run sync-preview`. It is not required for installation.

## Development

- `npm run check` — syntax-check the userscript and the preview copy.
- `npm run lint` — run ESLint on the userscript.
- `npm run sync-version` — copy the version from `package.json` into the userscript `@version` metadata and `preview/manifest.json` (run after bumping the version).
- `npm run sync-preview` — copy the userscript body into `preview/content.js`.
- `npm run sync` — run both sync scripts.

## Scope

This is a client-side reading layer. It does not automate sign-in, votes, replies, check-ins, or any other account action.

## License

MIT — see [LICENSE](LICENSE).
