# Community shaders for ShaderEditor

A list of people's shader repositories, and a build that turns it into a small static site: pictures, a ZIP for each shader, and JSON that a gallery page or the ShaderEditor app can read. There is no server, no account here and no hosting cost; the shaders stay in their authors' own repositories.

**This is an experiment. It is not an official part of ShaderEditor.**

## Add your shaders

1. Make a repository (at any git host that serves it over https) with a `README.md`, a `LICENSE` and your shaders. It is the folder as it is on a phone:

   ```
   README.md
   LICENSE
   Rain.frag
   Aurora/main.frag
   Aurora/ripple.frag
   lib/noise.glsl
   textures/stars.png
   ```

2. List your shaders in the README, under headings, one line each: a link, then one sentence. This is what the app's drawer reads too:

   ```markdown
   ## Calm
   - [Rain](Rain.frag) Raindrops on a window, lit by passing cars
   - [Aurora](Aurora/) Three passes of green light
   ```

   A link leads to a `.frag` file, or to a folder with a `main.frag`. What your README does not name is not listed, so unfinished work stays private. A shader belongs with everything it reads: what it includes, its other passes, its pictures.

3. Open a pull request that adds one line to [`authors.md`](authors.md):

   ```markdown
   - [anna](https://github.com/anna/shaders)
   ```

   `anna` is your name in our list: letters, digits and `-`, taken once. It is the first part of every id (`anna/Rain`). The address is that of the repository or of a folder in it, as the browser's address bar shows it (`https://github.com/anna/shaders/tree/main/glsl`, GitLab's `/-/tree/`, Forgejo's and Codeberg's `/src/branch/`), or any address `git clone` takes (the default branch, the whole repository). Only https. Somebody looks at the pull request once. After that you change your repository as you like; no more pull requests.

Your shaders appear after the next build, which runs every night and on every change here.

## What is checked

For each shader, on the commit the build fetches: it compiles; it draws something (not one flat colour, with the stand-ins below); it does not flash (no more than three flashes a second over a quarter of the picture, over its first ten seconds, at 30 frames a second); it does not take forever to draw; it is no bigger than the app takes; it has a licence. Then its pictures are drawn and its groups are read from its code.

The build draws with the values of a phone held at rest, and, for a shader that reads a touch, with a finger that moves twice; a camera is a still picture with a face. It runs in headless Chrome without a GPU, with no network, an empty profile and no secrets. The only code of yours that runs is GLSL, in the browser; the repository is cloned shallow, without hooks, submodules or LFS, and only read.

## What is refused

Each with a sentence that says what to change, in the build's log and, for a pull request, in its summary. One bad shader never stops the others, and one bad author never stops the others.

| refused | because |
| --- | --- |
| does not compile | with the line you wrote, through includes |
| draws one flat colour | at every moment tried (every frame of the first 10 s), with the stand-in inputs |
| flashes | more than three opposite pairs of changes of brightness a second over a quarter of the picture (after WCAG 2.x's general flash threshold: a change of 0.1 in relative luminance, the darker side below 0.8) |
| much too heavy | Chrome's software renderer does not finish 300 small pictures in a minute. See "What is not measured" |
| no licence | the nearest `LICENSE` file upwards from the shader's folder, to the top of the repository, counts; empty or missing is refused |
| too big | the app's limits: 64 files, 16 passes, 16 levels of includes, 1 MiB of source after the includes, a 4096x4096 picture; and the whole shader in 4 MiB |
| a name or a path the app would refuse | a character no folder holds, a name that starts with a dot (the app does not share it), two names that differ only by case, a path that leaves the folder, an address or a drive letter, a name over 255 bytes |
| symbolic links | none is followed, anywhere |
| text that would break a reader | a name or sentence with `<` or `>`, control or direction characters, or too long (48 and 140 characters) |
| more than 200 shaders | listed by one author |

If a shader is refused in your new commit but was good before, its last good version stays listed until you fix it. If your repository is gone or your README lists nothing, the same holds for the whole author. Nothing is deleted that you did not remove.

## How something is removed

- **A shader:** delete its line from your README. It goes at the next build.
- **Yourself:** delete your line from `authors.md` (a pull request, or ask). Everything of yours goes at the next build.
- **Somebody else's work or an offensive one:** open an issue; the line is removed.

## Build it on your own computer

Anybody may run a list of their own: fork this repository, change `authors.md` and `picks.md`. The scripts know nothing of any host; they need Node 22+, `git` and Chrome (or Chromium; set `CHROME` to its path if it is not found), and no package.

```sh
node build/cli.js
```

This reads `authors.md` and `picks.md`, clones every author, and writes the site to `site/` and `versions.json`. Serve `site/` with any web server. To try one author, put a single line in a file and pass it: `node build/cli.js --authors mine.md --out /tmp/site`.

Options: `--previous <folder>` is the site as it was (see below), `--at-most <n>` draws at most `n` shaders in one run (the others keep their last good version or wait for the next), `--only <file>` builds just the authors on the lines of a file and writes neither versions nor a complete site (a proposed change to the list; `--summary <file>` appends what happened as Markdown), `--work <folder>` keeps the clones. `node build/cli.js --help` lists them.

`node --test` runs the tests. They build whole sites from git repositories made on the spot and reached through git's own `url.<base>.insteadOf`, so no host and no network is needed; the ones that draw need Chrome and skip without it.

## What a build costs, and how it stays small

- **`versions.json`** (committed by the build, one line for each author and each shader, sorted, so that a commit shows only what changed) holds the last good commit of every author, the version of the checks it was built by, and what hangs on a shader's id: `since`, `changed`, the counts and `talk`.
- **An author whose commit is the one built before, by the same version of the checks, is taken over** from `--previous` (entries, pictures, ZIP) with one question to the host (`git ls-remote`) and no clone, no drawing. A shader whose files are the ones built before is taken over too, even if its author's commit is new.
- **At most `--at-most` shaders are drawn in a run.** The nightly run does 300; a first build of thousands of shaders takes a few nights, and in between the site shows what is built.
- **The index comes in pages.** `index.json` stays small whatever the number of shaders; `lists/` holds 50 entries to a page; `search.json` holds four short fields of each shader. With 5,000 made-up entries: `index.json` 4.6 KB, a page 37 KB, `search.json` 640 KB (128 KB for each thousand), 909 small files in `lists/`.
- **A renamed or moved shader keeps its past.** If a listed shader is gone from an author's new commit and another is new, `git diff -M` between the two commits says whether it is the same file; then `since`, the counts and `talk` go to the new id, and `moved-ids.json` leads the old id to the new one.
- **One author cannot fill a list:** in `new`, `popular` and the groups, after three shaders in a row of one author the next shader of another author goes first, if there is one.

The workflow keeps the site as the branch `site`, a single commit that is replaced every time, and publishes from that. Plain git, so any host can do it.

## What is not measured

Whether a shader is too heavy for a phone cannot be measured on a runner without a GPU. The cost of the examples was measured both ways (a Mac's GPU, and Chrome's software renderer, the one a runner has): the order does not agree (Spearman's rho 0.68 at the full size of the screen, 0.58 at a quarter; Texture, Skybox and Trails are 0.11-0.13 of Horizon on the GPU and 0.7-0.9 in software). So there is no `cost` in the index and no multiple to refuse above. The build only guards against what never ends: a shader that does not finish its pictures in a minute is killed with its Chrome and refused. For the same reason `wallpaper` is told by what the code asks every frame, not by milliseconds.

## Licence

The build and the lists in this repository: MIT, see [LICENSE](LICENSE). Every shader keeps its author's licence, which is shown with it and travels in its ZIP.
