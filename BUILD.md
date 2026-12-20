# Building the site

The scripts in `build/` turn `authors.md` and `picks.md` into a site (`site/`, see [FORMAT.md](FORMAT.md)) and `versions.json`. They know nothing of any host. For what the lists are for and how to add your shaders, see [README.md](README.md).

## On your own computer

Anybody may run a list of their own: fork this repository, change `authors.md` and `picks.md`. The scripts know nothing of any host; they need Node 22.18+, `git`, Chrome (or Chromium; set `CHROME` to its path if it is not found) and a JDK, version 17 or newer (`java` and `javac` on the `PATH`, or `JAVA_HOME` set to it), for the app's loader ([below](#the-apps-loader)). The only package they need is TypeScript, with the types of Node.

```sh
npm ci --ignore-scripts
npm run build
```

This reads `authors.md` and `picks.md`, clones every author, and writes the site to `site/` and `versions.json`. That is all the data. The pages are made from it in a second step, with [Astro](https://astro.build), which is a package of its own in `pages/` so that nothing of it is there when strangers' repositories are cloned and drawn:

```sh
npm ci --ignore-scripts --prefix pages
SITE=http://localhost:8000/ DATA="$PWD/site" npm run pages
cp -R pages/dist/. site/
```

`SITE` is the address the site will have, with its path (`https://anna.example/shaders/`): links hold the path, and what a chat shows of a link needs the whole address. `DATA` is the folder of the data, `OUT` where the pages go (`pages/dist` unless given; it is emptied first). Serve `site/` at that address with any web server that shows `index.html` for a folder, and `404.html` for what is not there if it can. Astro asks for Node 22.23.4 or newer.

To try one author, put a single line in a file and pass it: `npm run build -- --authors mine.md --out /tmp/site`.

Options: `--previous <folder>` is the site as it was (see below), `--at-most <n>` draws at most `n` shaders in one run (the others keep their last good version or wait for the next), `--today <day>` is the day (UTC, `YYYY-MM-DD`) that `since` and `changed` are, so that a test can fix it; `--out <folder>` is emptied first, and is refused when it is not empty and holds no `index.json` of this build; `--talk <address>` is where the likes and comments are (below); `--only <file>` builds just the authors on the lines of a file and writes neither versions nor a complete site (a proposed change to the list; `--summary <file>` appends what happened as Markdown), `--repository <https address>` is where this list itself lives: it goes into `index.json` as `add`, the pages link to it ("Add yours"), and have no such link without it; the workflow passes its own repository, so a fork's pages lead to the fork. `--report <https address>` is where somebody reports a shader, with `{id}` in place of its id; it goes into `index.json`, and each shader's page links to it. `--work <folder>` keeps the clones. `npm run build -- --help` lists them.

Everything is TypeScript, but for the reading of shaders. Node runs `build/` and `test/` as they are; what runs in a browser (`gallery/`, `build/page/`) is compiled by `npm run compile`, file for file, into `dist/`, and `npm run build`, `npm run pages` and `npm test` do that first. `npm run loader` compiles the app's loader; `npm run build` and `npm test` do that first too. `npm run check` checks the types, those of the pages too. The tests need the packages of `pages/` as well. The tests build whole sites from git repositories made on the spot and reached through git's own `url.<base>.insteadOf`, so no host and no network is needed, once `npm run loader` has fetched the app's sources; the ones that draw need Chrome and skip without it.

## The app's loader

What a shader is (its includes, its `#pragma se` lines, its passes and pictures, and every sentence about what is wrong with them) is decided by the app's own classes, unchanged, at the commit that `build/app.ts` names. `npm run loader` fetches that commit's sources into `dist/` and compiles them with `java/`: a small program that reads a shader through them (`java/reader`), and stand-ins for what they name of Android (`java/standins`).

- **One Java process reads all shaders of a build.** It opens no file: it asks `build/loader.ts` for each one, which answers through the sandbox (`build/sandbox.ts`). A shader it does not finish in 20 seconds, or that ends the process twice, is refused, and the next one gets a new process.
- **What the site itself decides is in TypeScript:** no link is followed, a shader has at most 4 MiB, which files go into the ZIP, names, groups. Two things the app does only when it draws are checked in `build/project.ts`, in the app's words: the size of a picture, and its shape when a `samplerCube` reads it.
- **To move to another commit of the app, change `APP_COMMIT`.** If the loader then names something of Android that has no stand-in, `javac` says which. The next build reads every author's shaders again, because `versions.json` holds the loader each author was read by (made from the commit and `java/`), and draws only those whose file in `runs/` is no longer the same. A shader the new loader refuses keeps its last good version, as any other.

## What a build costs, and how it stays small

- **`versions.json`** (committed by the build, one line for each author and each shader, sorted, so that a commit shows only what changed) holds the last good commit of every author, the version of the checks it was built by, the loader it was read by, and what hangs on a shader's id: `since`, `changed`, the counts and `talk`, and whether the wallpaper rule objects (`calm`).
- **An author whose commit is the one built before, by the same version of the checks and the same loader, is taken over** from `--previous` (entries, pictures, ZIP) with one question to the host (`git ls-remote`) and no clone, no drawing. A shader whose files are the ones built before is taken over too, even if its author's commit is new.
- **At most `--at-most` shaders are drawn in a run.** The nightly run does 300; a first build of thousands of shaders takes a few nights, and in between the site shows what is built.
- **The index comes in pages.** `index.json` stays small whatever the number of shaders; `lists/` holds 50 entries to a page; `search.json` holds eight short fields of each shader; `all.json` holds what the app needs to keep the whole list itself. With 5,000 made-up entries: `index.json` 6.0 KB, a page 48 KB, `search.json` 1,183 KB (237 KB for each thousand), `all.json` 2,335 KB (467 KB), 1,279 small files in `lists/`.
- **A renamed or moved shader keeps its past.** If a listed shader is gone from an author's new commit and another is new, `git diff -M` between the two commits says whether it is the same file; then `since`, the counts and `talk` go to the new id, and `moved-ids.json` leads the old id to the new one.
- **One author cannot fill a list:** in `new`, `popular` and the groups, after three shaders in a row of one author the next shader of another author goes first, if there is one.

The workflow keeps the site as the branch `site`, a single commit that is replaced every time, and publishes from that. Plain git, so any host can do it.

## Hiding a shader

`hidden.md` (`--hidden`) has one line for each shader that is taken off: `- anna/Rain https://github.com/…/issues/7`, the id and, if there is one, the address of the report. A hidden shader is in no list, search, pick or count, has no page, picture, ZIP or run file, and is not drawn, whatever its author pushes. Its record in `versions.json` stays, so that it is back as it was (`since`, likes, comments) when its line goes; one that its author renames stays hidden when `moved` knows the rename, and its old id leads nowhere. The author's other shaders are built as always.

- **With the label:** on a report (`Report: anna/Rain`, which the "Report" of a shader's page opens) the label `hide` runs `.github/workflows/hide.yml`: it adds the line, commits it and starts the build at once (a push with the workflow's own token starts nothing, a `workflow_dispatch` does); taking the label off removes the line and does the same. Only who may set labels can do it. An id that `versions.json` does not know changes nothing, and a comment says so. The title is only ever in an `env:` of the job, and `build/hide.ts` writes only an id of `versions.json`.
- **By hand, on any host:** `node build/hide.ts hide --title "Report: anna/Rain" --report <address>` (`show` to bring it back; it prints `hidden`, `shown`, `same` or `unknown`), or edit `hidden.md` and run the build.

## Likes and comments

They are issues, one for each shader, in a repository of their own ([shadereditor-community-talk](https://github.com/AntonPieper/shadereditor-community-talk)), whose own workflow opens them, reads the thumbs and the number of comments, and commits them as `talk.json`. The build reads that file as plain data, from an https address or a file (`--talk`), and puts the counts on the shaders with the same id. It asks no host's API and needs no token for it. Neither repository writes to the other.

- **Order:** the talk workflow runs at 02:23 UTC, this build at 03:23. So tonight's counts are on the site tonight; a shader that is new tonight gets its issue the next night, and its link an hour later.
- **Nothing is lost when one fails.** Without the file, or when it cannot be read or is not valid, every shader keeps the counts it has in `versions.json`; a shader the file does not name does too. Every count is read anew each night, never added up, so the next good run is right again.
- **For a list of your own:** the workflow reads the address from the repository's variable `TALK`. Without it there are no likes and no comments.

## The pages

`pages/` is an Astro project that reads the finished data and writes HTML, one file for each address:

| address | shows |
| --- | --- |
| `/` | the picks |
| `/new/`, `/touch/`, … `/new/2/` | a page of a list; only lists that hold something |
| `/by/<author>/`, `/by/<author>/2/` | the shaders of one author |
| `/shaders/<id>/` | one shader: it runs there, and leads to its code, its author, its lists and where to report it ([FORMAT.md](FORMAT.md#the-page-of-a-shader) has the exact rule); for an old id, the way to the new one |
| `/search/?q=<words>` | what a search finds |
| `/404.html` | what a host shows for anything else |

They can be read without JavaScript. Scripts (`pages/src/scripts/`) add three things: the search, which shows what it finds in the page that is open and reads `search.json` when the first letter is typed; running a shader; and the old addresses from when the site was one page (`#anna/Rain`, `#list:touch:2`, `#search:ink`), which lead to the new ones. The picture that grows into the stage is the browser's own view transition between two pages, in CSS; a browser without it just changes the page.

`gallery/` is what draws: `player.ts` (one running shader, with `quality.ts` and `fingers.ts`) and `engine/`. Astro copies these files as `npm run compile` wrote them, and a page loads them when the first shader is run. The engine is the only code that draws a shader: the build's own page (`build/page.html`) uses it for the checks and the pictures, the player for what a visitor runs, so both show the same.

**What the pages cost.** With 5,000 made-up shaders of 500 authors: 5,811 HTML files (4.4 KB for a shader, 20 KB for a page of a list), 32 MB in all and 2.5 MB packed, made in 4 seconds with 0.5 GB of memory on an Apple M1 Pro (a runner is slower). Every page is made anew every night; next to drawing, that costs nothing.

What the phone's sensors say comes from `engine/sensing.ts`: the sources in `engine/sources/` (one small module each) are loaded and opened when a shader that reads their uniforms is run, and closed when it ends; what a source does not have is what `engine/phone.ts` says.

To read how a shader runs outside the app, start at `engine/engine.ts` (what a page asks of an engine), then `engine/shader.ts` (opening a shader and drawing its frames). Each other file there has one job, which its first lines say; what a shader consists of is in `format/run.ts`.

- **A shader runs after a tap, one at a time.** An address alone shows its picture and a button. Where motion is unwanted, opening a shader does not run it either.
- **A heavy shader slows itself, not the page.** At most two frames wait for the GPU (a fence says when one is done). Behind the picture the shader is tried at a sixteenth of the pixels, then at twice as many each time, as long as the GPU keeps up with the screen; it starts at the largest size that did. If it falls below half the screen's rate later, it gets half the pixels; if it cannot be held at the smallest size, or one frame takes two seconds, it is ended and its picture and a sentence are left.
- **Strangers' words are text** (never HTML), the pages' `Content-Security-Policy` allows only files of the site itself and no script or style written into a page, and only `https:` addresses lead out of it.

## What is not measured

Whether a shader is too heavy for a phone cannot be measured on a runner without a GPU. The cost of the examples was measured both ways (a Mac's GPU, and Chrome's software renderer, the one a runner has): the order does not agree (Spearman's rho 0.68 at the full size of the screen, 0.58 at a quarter; Texture, Skybox and Trails are 0.11-0.13 of Horizon on the GPU and 0.7-0.9 in software). So there is no `cost` in the index and no multiple to refuse above. The build only guards against what never ends: a shader that does not finish its pictures in a minute is killed with its Chrome and refused.

## What a night does, and what it will not do

- **An author's result is worked out completely before anything is written.** Records, moves and entries of one author are written together, so an author whose new commit is broken, or whose build fails by a fault nobody foresaw, leaves the site and `versions.json` as they were, and the other authors are built as usual.
- **A shader that is renamed and then refused or not yet drawn stays under its old id** with its last good version; the rename happens when the new one is accepted. Going back to an earlier name leaves no `A -> A` in `moved`.
- **Only what a shader does is a refusal** (does not compile, flat, flashes, no licence, too big, does not finish). If drawing fails for any other reason (Chrome died), it is tried once more in a fresh Chrome; then the shader keeps its last good version, the author's commit is not recorded, and the next run tries again.
- **One author cannot use up the night.** After three shaders of one author that did not finish, being read or being drawn, the rest is refused in this run, with a sentence that says so.
- **`since` and `changed` are the day of the build**, not the commit's date: an old repository added today is new today, and a commit dated 2099 gains nothing.

## The workflow

`.github/workflows/build.yml` has no logic of its own; it calls the scripts (`hide.yml` is [above](#hiding-a-shader)). The job that draws strangers' shaders (`build`) can only read the repository and has no stored credentials; it hands `site/` and `versions.json` on as an artifact. The job `pages` makes the pages from that artifact: it is the only one that installs Astro, it can only read too, and it hands on the pages alone. The job that writes (`publish`) runs none of the authors' material and no package: it puts the data over the pages, so that no page can replace a file of the data, commits `versions.json`, replaces the branch `site` with one commit, and uploads the whole. It waits for both, so when either fails the site and `versions.json` stay as they were and the next run starts from there. A pull request builds only the added or changed lines of `authors.md` and writes the result into its summary.

The pages are made for `https://<owner>.github.io/<repository>/`. If the site has another address (a domain of its own, a repository called `<owner>.github.io`), set the repository's variable `SITE` to it.
