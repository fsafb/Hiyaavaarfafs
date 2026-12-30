# Hiyaa

A private video player (and later browser) for the iPhone. Not published anywhere.

- `web/` — the screens: plain HTML, CSS and JavaScript, shown inside the app.
- `App/` — the iPhone side in Swift: keeps the videos in a private folder and answers what the screens ask for.
- `project.yml` — recipe for the Xcode project (`xcodegen generate`).
- `.github/workflows/build.yml` — every push builds the app on a Mac, tries it in an iPhone simulator
  and saves pictures of each screen, the self-test result and `Hiyaa.ipa` on the branch `ci-results`.

Version 0.2: video list (add from Files or Photos, sort, select, share, delete with undo), the player
(rotate, volume boost, checkpoints, queue, speed, clean view, lock, mixing with other audio) and downloads from X
(paste a post link, choose the quality, progress, retry; a copied link is offered when the app opens).
