# Building the site

The scripts in `build/` turn `authors.md` and `picks.md` into a site (`site/`, see [FORMAT.md](FORMAT.md)) and `versions.json`. They know nothing of any host. For what the lists are for and how to add your shaders, see [README.md](README.md).

## On your own computer

Anybody may run a list of their own: fork this repository, change `authors.md` and `picks.md`. The scripts know nothing of any host; they need Node 22.18+, `git` and Chrome (or Chromium; set `CHROME` to its path if it is not found). The only package is TypeScript, with the types of Node.

```sh
npm ci --ignore-scripts
npm run build
```

This reads `authors.md` and `picks.md`, clones every author, and writes the site to `site/` and `versions.json`. Serve `site/` with any web server. To try one author, put a single line in a file and pass it: `npm run build -- --authors mine.md --out /tmp/site`.

Options: `--previous <folder>` is the site as it was (see below), `--at-most <n>` draws at most `n` shaders in one run (the others keep their last good version or wait for the next), `--today <day>` is the day (UTC, `YYYY-MM-DD`) that `since` and `changed` are, so that a test can fix it; `--out <folder>` is emptied first, and is refused when it is not empty and holds no `index.json` of this build; `--talk <address>` is where the likes and comments are (below); `--only <file>` builds just the authors on the lines of a file and writes neither versions nor a complete site (a proposed change to the list; `--summary <file>` appends what happened as Markdown), `--repository <https address>` is where this list itself lives: the page links to it ("Add yours"), and has no such link without it; the workflow passes its own repository, so a fork's page leads to the fork. `--report <https address>` is where somebody reports a shader, with `{id}` in place of its id; it goes into `index.json` for whoever reads the site. `--work <folder>` keeps the clones. `npm run build -- --help` lists them.

Everything is TypeScript. Node runs `build/` and `test/` as they are; what runs in a browser (`gallery/`, `build/page/`) is compiled by `npm run compile`, file for file, into `dist/`, and `npm run build` and `npm test` do that first. `npm run check` checks the types. The tests build whole sites from git repositories made on the spot and reached through git's own `url.<base>.insteadOf`, so no host and no network is needed; the ones that draw need Chrome and skip without it.

## What a build costs, and how it stays small

- **`versions.json`** (committed by the build, one line for each author and each shader, sorted, so that a commit shows only what changed) holds the last good commit of every author, the version of the checks it was built by, and what hangs on a shader's id: `since`, `changed`, the counts and `talk`, and whether the wallpaper rule objects (`calm`).
- **An author whose commit is the one built before, by the same version of the checks, is taken over** from `--previous` (entries, pictures, ZIP) with one question to the host (`git ls-remote`) and no clone, no drawing. A shader whose files are the ones built before is taken over too, even if its author's commit is new.
- **At most `--at-most` shaders are drawn in a run.** The nightly run does 300; a first build of thousands of shaders takes a few nights, and in between the site shows what is built.
- **The index comes in pages.** `index.json` stays small whatever the number of shaders; `lists/` holds 50 entries to a page; `search.json` holds five short fields of each shader. With 5,000 made-up entries: `index.json` 4.9 KB, a page 40 KB, `search.json` 923 KB (185 KB for each thousand), 909 small files in `lists/`.
- **A renamed or moved shader keeps its past.** If a listed shader is gone from an author's new commit and another is new, `git diff -M` between the two commits says whether it is the same file; then `since`, the counts and `talk` go to the new id, and `moved-ids.json` leads the old id to the new one.
- **One author cannot fill a list:** in `new`, `popular` and the groups, after three shaders in a row of one author the next shader of another author goes first, if there is one.

The workflow keeps the site as the branch `site`, a single commit that is replaced every time, and publishes from that. Plain git, so any host can do it.

## Likes and comments

They are issues, one for each shader, in a repository of their own ([shadereditor-community-talk](https://github.com/AntonPieper/shadereditor-community-talk)), whose own workflow opens them, reads the thumbs and the number of comments, and commits them as `talk.json`. The build reads that file as plain data, from an https address or a file (`--talk`), and puts the counts on the shaders with the same id. It asks no host's API and needs no token for it. Neither repository writes to the other.

- **Order:** the talk workflow runs at 02:23 UTC, this build at 03:23. So tonight's counts are on the site tonight; a shader that is new tonight gets its issue the next night, and its link an hour later.
- **Nothing is lost when one fails.** Without the file, or when it cannot be read or is not valid, every shader keeps the counts it has in `versions.json`; a shader the file does not name does too. Every count is read anew each night, never added up, so the next good run is right again.
- **For a list of your own:** the workflow reads the address from the repository's variable `TALK`. Without it there are no likes and no comments.

## The page

`gallery/` is the top of the site, its scripts compiled: `index.html`, `gallery.css`, `gallery.ts` (the views), `player.ts` (one running shader, with `quality.ts` and `fingers.ts`) and `engine/`. The engine is the only code that draws a shader: the build's own page (`build/page.html`) uses it for the checks and the pictures, the player for what a visitor runs, so both show the same.

To read how a shader runs outside the app, start at `engine/engine.ts` (what a page asks of an engine), then `engine/shader.ts` (opening a shader and drawing its frames). Each other file there has one job, which its first lines say; what a shader consists of is in `format/run.ts`.

- **A shader runs after a tap, one at a time.** An address alone shows its picture and a button. Where motion is unwanted, opening a shader does not run it either.
- **A heavy shader slows itself, not the page.** At most two frames wait for the GPU (a fence says when one is done). Behind the picture the shader is tried at a sixteenth of the pixels, then at twice as many each time, as long as the GPU keeps up with the screen; it starts at the largest size that did. If it falls below half the screen's rate later, it gets half the pixels; if it cannot be held at the smallest size, or one frame takes two seconds, it is ended and its picture and a sentence are left.
- **Strangers' words are text** (never HTML), the page's `Content-Security-Policy` allows only the site itself, and only `https:` addresses lead out of it.

## What is not measured

Whether a shader is too heavy for a phone cannot be measured on a runner without a GPU. The cost of the examples was measured both ways (a Mac's GPU, and Chrome's software renderer, the one a runner has): the order does not agree (Spearman's rho 0.68 at the full size of the screen, 0.58 at a quarter; Texture, Skybox and Trails are 0.11-0.13 of Horizon on the GPU and 0.7-0.9 in software). So there is no `cost` in the index and no multiple to refuse above. The build only guards against what never ends: a shader that does not finish its pictures in a minute is killed with its Chrome and refused. For the same reason the rule that must not object to a `wallpaper` calls a shader cheap by what the code asks every frame (at most four passes), not by milliseconds.

## What a night does, and what it will not do

- **An author's result is worked out completely before anything is written.** Records, moves and entries of one author are written together, so an author whose new commit is broken, or whose build fails by a fault nobody foresaw, leaves the site and `versions.json` as they were, and the other authors are built as usual.
- **A shader that is renamed and then refused or not yet drawn stays under its old id** with its last good version; the rename happens when the new one is accepted. Going back to an earlier name leaves no `A -> A` in `moved`.
- **Only what a shader does is a refusal** (does not compile, flat, flashes, no licence, too big, does not finish). If drawing fails for any other reason (Chrome died), it is tried once more in a fresh Chrome; then the shader keeps its last good version, the author's commit is not recorded, and the next run tries again.
- **One author cannot use up the night.** After three shaders of one author that did not finish, the rest of its undrawn ones is refused in this run, with a sentence that says so.
- **`since` and `changed` are the day of the build**, not the commit's date: an old repository added today is new today, and a commit dated 2099 gains nothing.

## The workflow

`.github/workflows/build.yml` has no logic of its own; it calls the scripts. The job that draws strangers' shaders (`build`) can only read the repository and has no stored credentials; it hands `site/` and `versions.json` on as an artifact. The job that writes (`publish`) runs none of the authors' material: it commits `versions.json`, replaces the branch `site` with one commit, and uploads the pages. A pull request builds only the added or changed lines of `authors.md` and writes the result into its summary.
