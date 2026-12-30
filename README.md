# Speak Friend and Enter

A private Firefox extension. Opening Instagram or YouTube shows a gate page instead. To get in you type
the quote it shows, then choose how long you may stay. When the time is up, every tab of that site goes
back to the gate.

![The gate](docs/screenshots/gate.png)

## Load it in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on…**.
3. Pick `extension/manifest.json` in this folder.

**A temporary add-on disappears when Firefox restarts.** The sites are open until you load it again. In our test
the saved quotes and settings were still there after loading it again, but removing the add-on deletes them, so
keep an export (Settings → Export JSON). A copy that stays needs signing by Mozilla, which this version does not
do.

The extension ID is `wisdom-gate@wisdom-gate.local`, from the project's first name, Wisdom Gate. Don't change it:
Firefox stores your quotes, sites and passes under this ID, so a new one would start empty. Exported files keep
the format name `wisdom-gate-quotes` for the same reason, so older exports can still be imported.

Needs Firefox 140 or newer.

Loading a newer copy over a loaded one keeps the quotes and settings. Firefox closes the add-on's own tabs
(gate and settings) when that happens.

**Private windows** are only gated if you allow it: `about:addons` → Speak Friend and Enter → Run in Private
Windows → Allow. You set this once: in Firefox 162 it was still allowed after a restart and loading the temporary add-on
again. Removing the add-on in `about:addons` or `about:debugging` clears it, so then you set it again.

## How it behaves

- **Sites:** `instagram.com`, `youtube.com` (all subdomains except `accounts.youtube.com`) and `youtu.be`.
  Players embedded in other sites keep working. Add or change sites in Settings; Firefox asks you to allow each new address.
- **Typing:** capitals, punctuation, quote marks, dashes, accents and extra spaces don't matter. Words do.
  Pasting and dropping are off. Reloading keeps the same quote; “Different quote” is never shorter.
- **Leaving:** “Close this tab” is the main button while you type. Enter in the text field always submits the quote, and
  “Continue” is highlighted once every word matches.
- **Time:** 5, 10, 15 or 30 minutes, or 1 to 60. The badge shows time *passed*: seconds in the first minute,
  then minutes. A notification comes one minute before the end (not for a one-minute pass).
- **Longer each time:** the first pass of the day needs at least 80 typed characters, each later one 50 more,
  up to 480. The count is shared by all sites and starts over at local midnight.
- **Your quotes** are picked up to 70% of the time when they fit; short ones are joined. Quotes over 800
  characters are normally too long to be picked.
- **Books:** each book of the starter pack can be switched off or removed in Settings, one at a time or all at once.
  The gate never picks from a book that is off or removed. A gate already open keeps its quote; the next one follows
  the change. The passages stay inside the extension, so “Restore default books” brings removed books back, switched
  on. Without a quote of your own, the last book that is on can be neither switched off nor removed.
  Books added by an update start switched on, or switched off if you had every book off or removed.
- **Only your own quotes:** with all books off or removed, several are joined to reach the length needed. If all of them
  together are too short, the gate asks for what there is. If you delete your last quote then, the gate
  uses the whole starter pack until you add a quote, turn a book on or restore the books. Removed books stay off the list.
- **Appearance:** choose Light or Dark in Settings; it applies to every page of the extension at once. Until you choose,
  the pages follow Firefox. The color is a separate choice: Forest green, Moonlit blue, Parchment and bronze, or Fresh green.
  The toolbar icon and the time badge follow it; in the last minute the badge is red in every color. The icon in
  `about:addons` is fixed in the manifest and stays green, and so does the one on the extension's tabs and notifications.
- A typed quote is good for ten minutes, so passes can't be saved up. Setting the clock back ends a pass.

### Import format

Only JSON files can be imported. Settings explains the format under “What should the file look like?” and has this
example as a file to download and edit:

```json
[
  {
    "text": "Write your first quote here.",
    "source": "Who said it, or where it is from",
    "tags": ["time", "focus"]
  },
  {
    "text": "Write your second quote here. Only the text is required."
  }
]
```

Only `text` is required: at least one word, up to 2,000 characters. `source` can have up to 300 characters; `tags` up to
20 tags of up to 40 characters each. A file can have up to 5 million characters, and you can have up to 5,000 quotes.
Importing adds to your quotes and replaces nothing; quotes you already have are skipped, and entries that cannot be
read are listed. If the whole file cannot be read, Settings says why, with the line if Firefox gives one, and opens the help.

An exported file has the same list inside `{ "format": "wisdom-gate-quotes", "version": 1, "quotes": [...] }`.

## Privacy

No analytics and no network requests; the content security policy only allows files from the extension
itself. Sites, quotes, passes, the theme and the color live in local extension storage. The addresses you visit are never stored, in
private windows or elsewhere. What is kept is which site has a pass and when it began, and today's count, so a
pass taken in a private window counts too.

| Permission | Why |
| --- | --- |
| Access to the gated sites | Redirect them, and see which tabs show them |
| `webRequest`, `webRequestBlocking` | Replace the page before it loads |
| `storage`, `notifications` | Keep your data; warn one minute before the end |
| Any other site (optional) | Only asked for the address you add in Settings |

## Why Manifest V2 and `webRequest`

Firefox supports both manifest versions. Version 2 fits here because site access is granted at installation
instead of being a switch that can be off, and its background page keeps running, which the ticking badge
and exact endings need. The blocking `webRequest` listener checks the clock on every page load, so a
finished pass never works even if a timer was late, and Firefox holds restored tabs until it answers. Tab
events and a sweep every 15 seconds cover what makes no request: tabs already open, in-page navigation and
the history cache. If access to a site is missing, Settings, the popup and a red `!` badge say so.

## Quotes in the starter pack

442 passages, extracted by `tools/build-quotes.mjs` from Project Gutenberg texts; none are typed from memory.
Each has a precise reference. `extension/data/starter.json` records edition, address and SHA-256 of each source.

| Work | Translation | Source |
| --- | --- | --- |
| The Bible | King James Version | [#10](https://www.gutenberg.org/ebooks/10) |
| Marcus Aurelius, Thoughts | George Long | [#15877](https://www.gutenberg.org/ebooks/15877) |
| Thomas à Kempis, The Imitation of Christ | William Benham | [#1653](https://www.gutenberg.org/ebooks/1653) |
| Arnold Bennett, How to Live on 24 Hours a Day | written in English | [#2274](https://www.gutenberg.org/ebooks/2274) |
| Henry David Thoreau, Walden | written in English | [#205](https://www.gutenberg.org/ebooks/205) |
| Blaise Pascal, Pensées | W. F. Trotter | [#18269](https://www.gutenberg.org/ebooks/18269) |

All are in the public domain in the USA. The Gutenberg file of the Pensées does not name its translator; comparing passages with
scans of the 1910 Harvard Classics showed it is Trotter's. Introductions and notes by modern editors are left out.

To change the selection, edit `tools/selections.json` and run `npm run quotes`.

## Development

Plain JavaScript, HTML and CSS without a build step. The rules are in `extension/lib/` and use no browser
APIs; `extension/background/background.js` connects them to Firefox.

```sh
npm install           # web-ext, the only development dependency
npm test              # rules: matching, selection, escalation, URLs, timers
npm run lint          # web-ext lint
npm run test:e2e      # real Firefox, throwaway profile, about 4 minutes; needs geckodriver and internet
npm run test:private  # the same for private windows, about 90 seconds
npm run screenshots   # the same, and renews docs/screenshots
GATE_FIREFOX=/path/to/devedition/firefox npm run test:restart
```

The restart test needs Firefox Developer Edition, because release Firefox does not install unsigned add-ons.
The browser tests work in `e2e-tmp/` and never use your own profile.

## Known limits

- Removing a site, or the extension, takes effect at once.
- With no book in use and only a short quote or two of your own, there is little to type and passages cannot get longer.
- A page that asks “Leave this page?” can hold its tab open; the gate asks again every 15 seconds.
- `accounts.youtube.com`, and only that exact host, is never gated, because sign-ins to Gmail and other Google
  services pass through it. The gate does not lead there, and going on from it to YouTube meets the gate.
