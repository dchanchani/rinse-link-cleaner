# Rinse – Link Cleaner

Copy. Rinse. Paste.

When you copy a link, Rinse strips out the share IDs and tracking tags, so the link you paste doesn't say who shared it or where it came from.

```
open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=a1b2c3d4e5f6   →  open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT
youtu.be/dQw4w9WgXcQ?si=Xy12AbCdEf34&t=42                       →  youtu.be/dQw4w9WgXcQ?t=42 (t= is the start time)
instagram.com/reel/C9abcDEF123/?igsh=MWx0bXJ3cnd                →  instagram.com/reel/C9abcDEF123/
x.com/someone/status/1866012345678901234?a=Gh7kQ2xVb9-LmP&s=46  →  x.com/someone/status/1866012345678901234
reddit.com/r/mac/s/AbCdEf123                                    →  reddit.com/r/mac/comments/1h2x3y4/some_title/
music.apple.com/us/album/…/1499378108?i=1499378615              →  unchanged (i= is the song)
```

It knows 200+ sites, using the [ClearURLs](https://github.com/ClearURLs/Rules) rules plus a few of my own for share links.

| Mac | iPhone | Windows | Android |
|---|---|---|---|
| Ready | Ready | Beta | Beta |

## Mac

1. Download `Rinse-Mac.zip` from the [latest release](https://github.com/dchanchani/rinse-link-cleaner/releases/latest), open it, and drag Rinse into your Applications folder.
2. Open Rinse. macOS says Apple couldn't check it for malware, because Rinse doesn't come from a paid, registered developer. Close that message (don't move it to the Trash).
3. Go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to the note about Rinse. You only do this once. If the message keeps coming back, see [If Rinse won't open](#if-rinse-wont-open).
4. Rinse's icon, a link with a drop, shows up in your menu bar. If macOS asks whether Rinse can paste from other apps, pick Always Allow.

Then just copy links like normal. The icon flashes a checkmark when it cleans one, and the menu lets you see or undo the last change. It opens when you log in, which you can turn off with **Open at Login** in the menu.

Some apps hide the share ID in the link itself (`reddit.com/r/x/s/…`, `vm.tiktok.com/…`). Rinse opens those to find the real address and cleans that instead. It sends no cookies, so the site only sees a visit from your IP address, like any page you open. You can turn this off with **Expand Short Share Links** in the menu.

To remove it, turn off **Open at Login** in its menu, choose **Quit Rinse**, and drag Rinse from Applications to the Trash.

Rather build it yourself?

1. Click **Code → Download ZIP** at the top of this page and unzip it.
2. Open Terminal, type `bash ` (with a space), drag in `install-mac.sh`, and press Return.
3. If a window offers to install Apple's Command Line Tools (free tools for building apps), click **Install**, then run `install-mac.sh` again.

## iPhone

On your iPhone, tap [Add Rinse](https://www.icloud.com/shortcuts/751a23ed1d22441ab13c9c7bcca9baa5), then **Add Shortcut**.

iPhones don't let apps watch your clipboard, so you run it yourself. Tap **Share → Rinse** in any app and the share sheet opens again with the clean link, ready to send. Or copy a link and run Rinse from your home screen, a widget, Siri, Back Tap, or the Action Button. Either way, the clean link gets copied.

Tip: tap **Edit Actions** at the bottom of the share sheet and add Rinse to Favorites, so it's near the top.

## Windows

1. Download `Rinse.exe` from the [latest release](https://github.com/dchanchani/rinse-link-cleaner/releases/latest) and move it somewhere it can stay, like your Documents folder.
2. Double-click it. Windows says "Windows protected your PC" because Rinse doesn't come from a paid, registered developer. Click **More info → Run anyway**. You only do this once. No **Run anyway**? See [If Rinse won't open](#if-rinse-wont-open).
3. Rinse's icon shows up in the system tray, by the clock. Windows may hide it under the **^** arrow (**Show hidden icons**) at first. Drag it onto the taskbar if you want to see it.

It works like the Mac version: copy links like normal, and the menu shows the last change with undo. It starts with Windows, which you can turn off with **Start with Windows** in the menu.

To remove it, turn off **Start with Windows** in its menu, click **Exit**, and delete `Rinse.exe`.

## Android

1. On your phone, download `Rinse.apk` from the [latest release](https://github.com/dchanchani/rinse-link-cleaner/releases/latest) and open it.
2. Android asks whether your browser can install apps. Tap **Settings**, turn on **Allow from this source**, then go back and tap **Install**. You can turn it off again afterward. Can't turn it on? See [If Rinse won't open](#if-rinse-wont-open).
3. If Play Protect says it doesn't recognize the app, tap **More details → Install anyway**.

Android doesn't let apps watch your clipboard either, so it works like the iPhone version. Tap **Share → Rinse** in any app and the share menu opens again with the clean link. You can also select a link and pick **Rinse** from the menu with Copy and Paste, or copy a link and open the app.

The Windows and Android versions are new. They pass the same tests as the others, but haven't been tried on many real computers and phones yet. If something's off, [open an issue](https://github.com/dchanchani/rinse-link-cleaner/issues).

## If Rinse won't open

Apple, Microsoft, and Google check apps from developers who pay to register with them. Rinse isn't registered, so your Mac, PC, or phone warns you the first time and asks you to confirm. The warning means Rinse wasn't checked, not that anything was found. To see what Rinse does, read [Privacy and security](#privacy-and-security). The iPhone version is a Shortcut, so it doesn't get these warnings.

Some devices don't let you confirm at all:

- **Work or school Mac:** **Open Anyway** is missing, or the same message comes back after you click it. Your organization only allows registered apps, so ask your IT team. If they're OK with it, you can build Rinse yourself (see [Mac](#mac)), since macOS usually doesn't check apps built on the same Mac. Installing Apple's Command Line Tools may need an admin password.
- **Windows with no Run anyway:** either your organization blocks unregistered apps (ask your IT team), or Smart App Control is on, which is common on new Windows 11 PCs. You can turn it off in **Windows Security → App & browser control → Smart App Control settings**, but that turns it off for every app, not just Rinse.
- **Work or school Android phone:** **Allow from this source** is greyed out, or a message says your admin doesn't allow it. If your work apps are in a separate work profile (they have a briefcase badge), try downloading Rinse in a browser outside it. Otherwise, ask your IT team.

## Updates

Rinse never checks for updates on its own. New versions go on the [Releases](https://github.com/dchanchani/rinse-link-cleaner/releases) page, and checking for updates from inside Rinse just opens that page. If you want an email when one comes out, click **Watch → Custom → Releases** at the top of this page.

To update:

- On a Mac, quit Rinse and drag the new one into Applications to replace it (or run the new `install-mac.sh` if that's how you installed). macOS may ask you to click **Open Anyway** again.
- On iPhone, you only need a new one when the release notes say so. Add it, then delete the old one.
- On Windows, exit Rinse and replace `Rinse.exe` with the new one. Windows may show its warning again.
- On Android, install the new `Rinse.apk` over the old one.

On Mac, Windows, and Android, your settings stay.

## Privacy and security

- It's open source. Every line of code is right here.
- The iPhone version is an Apple Shortcut. Open it in the Shortcuts app and you can see every step.
- The downloads (`Rinse-Mac.zip`, `Rinse.exe`, and `Rinse.apk`) are built by GitHub from this code, not on my computer. Each comes with a public record of the exact code it was built from, which you can check with GitHub's command-line tool: `gh attestation verify Rinse-Mac.zip --repo dchanchani/rinse-link-cleaner`.
- On a Mac you can skip the download and build Rinse yourself with `install-mac.sh`, so there's nothing prebuilt to trust.
- No accounts, analytics, ads, or servers. What you copy stays on your device, except short share links, which get opened to find the real address (you can turn that off).
- It never changes which website a link points to. If a rule would, it's skipped. The exceptions are redirect links like `google.com/url?q=…` and short share links, which get swapped for the address they lead to.
- On Mac and Windows, it skips anything a password manager marks as private, plus files, images, formatted text (unless it's a single link), and anything over 100,000 characters.
- It leaves links to your own network (`localhost`, `192.168…`) and link shorteners like `bit.ly` alone.
- Every code change is tested automatically: all four versions have to pass the same before/after examples.

Found a problem? See [SECURITY.md](SECURITY.md).

## How it works

- `core/scrub.js` is the cleaner. It's plain JavaScript, so the Mac, Windows, and Android apps all run the same code and rules.
- `core/rules/` has the ClearURLs rules as downloaded, my additions (`extra.json`), and the short links it opens (`short-links.json`).
- `mac/` is the menu bar app. `mac/build-app.sh` puts it together; `install-mac.sh` and GitHub both use it.
- `windows/` is the tray app. It runs `scrub.js` with [Jint](https://github.com/sebastienros/jint), a JavaScript engine that's packed inside `Rinse.exe`.
- `android/` is the Android app. It runs `scrub.js` in Android's built-in web engine, in a blank page that can't load anything.
- `icons/` draws the app, menu bar, and tray icons (`node icons/build-icons.js --png`). Small sizes get a bolder version so they don't blur.
- `iphone/` builds the Shortcut from the same rules (`node iphone/build-shortcut.js`), with a simulator for testing it without an iPhone.
- `tests/` has the before/after examples every version must pass: `node tests/test.js` and `node tests/shortcut-test.js`.

To add a site, add it to `core/rules/extra.json`:

```json
"extra: Example": {
  "urlPattern": "^https?:\\/\\/(?:[a-z0-9-]+\\.)*?example\\.com",
  "rules": ["share_id", "ref_user"]
}
```

`rules` are the parameter names to remove (the `name` in `?name=value`). Add a before/after example to `tests/cases.json`, run `node iphone/build-shortcut.js`, then run the tests.

To release a new version:

1. In `mac/Info.plist`, set `CFBundleShortVersionString` to the new version and add 1 to `CFBundleVersion`. The Mac, Windows, and Android apps all use this version number.
2. Run `node iphone/build-shortcut.js`. If `iphone/Rinse-unsigned.shortcut` changed (new rules or steps), the iPhone needs a new link: set `VERSION` in `iphone/build-shortcut.js` to the new version and run it again. Then on a Mac, run `bash iphone/sign-shortcut.sh`, Control-click Rinse in Shortcuts, choose **Share → Copy iCloud Link**, and swap the link in the iPhone section above and in the release notes. If the file didn't change, keep the current link.
3. Add `release-notes/v<version>.md` with what changed. Once it's on `main`, GitHub publishes the release and attaches `Rinse-Mac.zip`, `Rinse.exe`, and `Rinse.apk`. Edit the file later and the notes update too.

## License

MIT. The ClearURLs rules are LGPL v3 (`core/rules/CLEARURLS-LICENSE.txt`).
