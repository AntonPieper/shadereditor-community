# Building the site

The scripts in `build/` turn `authors.md` and `picks.md` into a site (`site/`, see [FORMAT.md](FORMAT.md)) and `versions.json`. They know nothing of any host. For what the lists are for and how to add your shaders, see [README.md](README.md).

## On your own computer

Anybody may run a list of their own: fork this repository, change `authors.md` and `picks.md`. The scripts know nothing of any host; they need Node 22.18+, `git`, Chrome (or Chromium; set `CHROME` to its path if it is not found) and a JDK, version 17 or newer (`java` and `javac` on the `PATH`, or `JAVA_HOME` set to it), for the app's loader and engine ([below](#the-apps-loader)). The only package they need is TypeScript, with the types of Node.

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

Options: `--previous <folder>` is the site as it was (see below), `--at-most <n>` draws at most `n` shaders in one run (the others keep their last good version or wait for the next), `--turn <n>` starts at the `n`-th author, counted round the list (the lists keep their order; the workflow passes its run number), `--today <day>` is the day (UTC, `YYYY-MM-DD`) that `since` and `changed` are, so that a test can fix it; `--out <folder>` is emptied first, and is refused when it is not empty and holds no `index.json` of this build; `--result <file>` writes what was listed and refused as JSON; `--only <file>` builds just the authors on the lines of a file and writes neither versions nor a complete site (a proposed change to the list; `--summary <file>` appends what happened as Markdown), `--repository <https address>` is where this list itself lives: it goes into `index.json` as `add`, the pages link to it ("Add yours"), and have no such link without it; the workflow passes its own repository, so a fork's pages lead to the fork. `--report <https address>` is where somebody reports a shader, with `{id}` in place of its id; it goes into `index.json`, and each shader's page links to it. `--work <folder>` keeps the clones. `npm run build -- --help` lists them.

Everything is TypeScript, but for the reading and the drawing of shaders. Node runs `build/` and `test/` as they are; what runs in a browser (`gallery/`, `build/page/`) is compiled by `npm run compile`, file for file, into `dist/`, and `npm run build`, `npm run pages` and `npm test` do that first. `npm run loader` compiles the app's loader and `npm run engine` its engine; `npm run build` and `npm test` do that first too, and `npm run pages` the engine. `npm run check` checks the types, those of the pages too, after compiling the page's scripts and the engine, which the pages' types read. The tests need the packages of `pages/` as well. The tests build whole sites from git repositories made on the spot and reached through git's own `url.<base>.insteadOf`, so no host and no network is needed, once `npm run loader` and `npm run engine` have fetched the app's sources and the compiler; the ones that draw need Chrome and skip without it.

## The app's loader

What a shader is (its includes, its `#pragma se` lines, its passes and pictures, and every sentence about what is wrong with them) is decided by the app's own classes, unchanged, at the commit that `build/app.ts` names. `npm run loader` fetches that commit's sources into `dist/` and compiles them with `java/`: a small program that reads a shader through them (`java/reader`), and stand-ins for what they name of Android (`java/standins`).

- **One Java process reads all shaders of a build.** It opens no file: it asks `build/loader.ts` for each one, which answers through the sandbox (`build/sandbox.ts`). A shader it does not finish in 20 seconds, or that ends the process twice, is refused, and the next one gets a new process.
- **What goes into a ZIP is what the app's own Share takes** (`Sharing`): what the shader reads and, where it reads a library (`#include <noise/noise.glsl>`), the library's whole folder in `lib/`, and the `shader-project.json` that makes the include work in the app; a library's licence comes along when the manifest names the library. Otherwise a manifest is in it only where it makes the shader its folder's main shader.
- **What the site itself decides is in TypeScript:** no link is followed, a shader has at most 4 MiB, which files go into the ZIP, names, groups. Two things the app does only when it draws are checked in `build/project.ts`, in the app's words: the size of a picture, and its shape when a `samplerCube` reads it.
- **To move to another commit of the app, change `APP_COMMIT`.** If the loader then names something of Android that has no stand-in, `javac` says which. The next build reads every author's shaders again, because `versions.json` holds the loader each author was read by (made from the commit and `java/`), and draws only those whose file in `runs/` is no longer the same. A shader the new loader refuses keeps its last good version, as any other.

## The app's engine

A shader is drawn by the app's own `ShaderEngine`, of the same commit: the order of the passes, their targets and histories, what each sampler reads, the values of the uniforms, when a frame is due, and every sentence of a refusal. `npm run engine` compiles it, unchanged, with `java/page` (what ties it to a page) and `java/standins`, and [TeaVM](https://teavm.org) makes one script of the classes, `dist/gallery/engine-<hash>.js`. TeaVM comes from Maven Central; `build/compile-engine.ts` has the version and the SHA-256 of every file.

- **The stand-ins do what Android would, and decide nothing.** `GLES20` and `GLES30` hand each call to `gallery/gl.ts`, which makes it in WebGL 2. `SensorManager` has Android's documented formulas. `site.Phone` hands on the readings of a sensor. `PageEngine` is what `ShaderView` is in the app.
- **What is missing is an error of the compiler.** When a new commit of the app names a class, a method or a constant that has no stand-in, or has renamed one that `java/page` names, `javac` says which. When it reaches something of Java's library that TeaVM does not have, TeaVM says which, and by what way.
- **The plan is made by the build, not in the page.** `java/reader` writes the app's `RenderPlan` with the names of its fields into a file of `runs/`, and `PlanFile.java` reads it in the page. Both are compiled with the same commit; a field the app adds makes `PlanFile.java` fail to compile, as it makes every record with all its fields and never with a shorter constructor that the app keeps for its own callers. A shader whose file has an older `version` (its author could not be read since) keeps its page, picture and text, and has no Run until it is drawn again.
- **A shader's own sound (`#pragma se sound`) is not heard, nor made, and the page of a running shader says so.** It also reads nothing back of the passes that the sound reads. The app makes it on threads that wait for each other and for the loudspeaker, in a second GL context; a page has one thread and no such wait. `EngineSound` in `java/page` stands in: the picture runs, `soundSample` goes on with its time, and a pass that reads the sound (`uniform sampler2D rawSound`) reads silence. The sound's file is read and goes into the ZIP, but nobody has compiled it. The microphone's samples (`uniform sampler2D rawMicrophone`) are real: the page hands them on in each frame. What the phone plays (`uniform sampler2D rawPlayback`) a page cannot hear: the microphone stands in, asked for in the same way, and the page of a running shader says so.
- **A world (`world=`) is kept in memory only.** A page has no storage: land that leaves the window of an output with `keep=yes` is there again when the window comes back, as long as the shader runs; the app's engine holds up to 80 MB of it (64 MB packed and 16 MB unpacked), forgets what was left longest ago beyond that, and draws it new by `initial=`. After Stop or a reload the world starts anew. The page is an Android 7 to the engine (`java/page/android/os/Build.java`), so that it reads a window's place and a loop's `turns=` with fences, without waiting for the GPU.
- **What a browser does not have** is made up for in `gallery/gl.ts`: the camera's external texture is an ordinary one, and a shader of GLSL ES 1.00 that the browser refuses (a `while`, an extension that is part of 3.00) is tried as 3.00, as the driver of a phone takes it.

## What a build costs, and how it stays small

- **`versions.json`** (committed by the build, one line for each author and each shader, sorted, so that a commit shows only what changed) holds the last good commit of every author, the version of the checks it was built by, the loader it was read by, and what hangs on a shader's id: `since`, `changed`, and whether the wallpaper rule objects (`calm`).
- **An author whose commit is the one built before, by the same version of the checks and the same loader, is taken over** from `--previous` (entries, pictures, ZIP) with one question to the host (`git ls-remote`) and no clone, no drawing. A shader whose files are the ones built before is taken over too, even if its author's commit is new.
- **Older versions of libraries** ([FORMAT.md](FORMAT.md#older-versions)) live only in the site: each build takes them from `--previous`. A build without it starts with none, and one whose `--previous` names an older ZIP that is not there fails. The workflow builds from nothing only while the branch `site` does not exist; when it cannot be fetched, the run fails and the site stays. Deleting the branch loses them for good. They add at most 8 MiB to the site for each library.
- **At most `--at-most` shaders are drawn in a run.** The workflow sets no limit.
- **The index comes in pages.** `index.json` stays small whatever the number of shaders; `lists/` holds 50 entries to a page; `search.json` holds nine short fields of each shader; `all.json` holds what the app needs to keep the whole list itself. With 5,000 made-up entries: `index.json` 6.0 KB, a page 48 KB, `search.json` 1,348 KB (270 KB for each thousand), `all.json` 2,500 KB (500 KB), 1,279 small files in `lists/`.
- **A renamed or moved shader keeps its past.** If a listed shader is gone from an author's new commit and another is new, `git diff -M` between the two commits says whether it is the same file; then `since` goes to the new id, and `moved-ids.json` leads the old id to the new one.
- **One author cannot fill a list:** in `new`, `popular` and the groups, after three shaders in a row of one author the next shader of another author goes first, if there is one.

The workflow keeps the site as the branch `site`, a single commit that is replaced every time, and publishes from that. Plain git, so any host can do it.

## Hiding a shader

`hidden.md` (`--hidden`) has one line for each shader that is taken off: `- anna/Rain https://github.com/…/issues/7`, the id and, if there is one, the address of the report. A hidden shader is in no list, search, pick or count, has no page, picture, ZIP or run file, and is not drawn, whatever its author pushes. Its record in `versions.json` stays, so that it is back as it was (`since`) when its line goes; one that its author renames stays hidden when `moved` knows the rename, and its old id leads nowhere. The author's other shaders are built as always.

- **With the label:** on a report (`Report: anna/Rain`, which the "Report" of a shader's page opens) the label `hide` runs `.github/workflows/hide.yml`: it adds the line, commits it and starts the build at once (a push with the workflow's own token starts nothing, a `workflow_dispatch` does); taking the label off removes the line and does the same. Only who may set labels can do it. An id that `versions.json` does not know changes nothing, and a comment says so. The title is only ever in an `env:` of the job, and `build/hide.ts` writes only an id of `versions.json`.
- **By hand, on any host:** `node build/hide.ts hide --title "Report: anna/Rain" --report <address>` (`show` to bring it back; it prints `hidden`, `shown`, `same` or `unknown`), or edit `hidden.md` and run the build.

## Joining by an issue

`build/join.ts` decides, `build/comment.ts` has the words of the bot's comment, `build/issue.ts` is their command line, and the workflow fetches the issues (`build/issues.graphql`) and writes. A line of `authors.md` that ends in an issue's number (`- [anna](https://github.com/anna/shaders) #12`) was asked for by that issue; closing the issue removes it. An issue is a sign-up when its title is `Add <owner>/<repository>`, it holds the box, or a line of `authors.md` has its number. Each issue has one comment of the bot, which every later result edits. It ends in a hidden `<!-- checked <time> -->`, the moment of the last request it answers: an issue waits when somebody opened, edited, closed or reopened it after that. The bot finds its comment by that mark and by its author, takes the newest if there are several, and makes a new one if there is none. The part after `<!-- list <commit> <count> -->` says how things stand. Only a run that went through writes it; any other result puts a warning above and leaves it. `versions.json` does not record what was refused, so `plan` takes the commit out of an author's record when their comment is not about it, and the next build builds that author again. A build that finds a new commit nobody asked for edits the comment too.

In the issue itself the bot only empties the box, once the comment is written: it reads the issue again right before, and writes nothing when the ticked line is not there as the template has it, or somebody asked again meanwhile. That starts no run, as GitHub starts none for what a workflow's own token does, and it is no request, as the bot's own edits do not count.

So every run answers all that wait. The published site holds `built-from`, the commit it was made from: while `main` is at another, any run builds, whatever started it. So a replaced push, and a run that broke, are caught up by the next. The runs of `hide` each do their own event, so they queue instead of replacing each other (`queue: max`).

- **`plan --issues issues.json --comments comments.json [--made <commit> --head <commit>]`** takes the issues and the comments as GitHub gives them. It writes the lines into `authors.md`, `versions.json` and `requests.json` (one issue, one line), and prints `build=true` when there is something to build. The address must be one of a repository at GitHub that the issue's author owns. A commit that is the one checked before is found here, with `git ls-remote` alone.
- **`settle --result result.json --after versions.json`**, after the build: a new or changed line that gave no shader and no library at the commit that was built is taken out again, and what was there before comes back.
- **`reply --comments comments.json --site <address> --result result.json --after versions.json`** (`result.json`: the build's `--result`) writes `replies/<number>.md`, and `<number>.id` with the comment it replaces. `--broke` says that the run failed. A run that is run again leaves the answer to a newer request alone.
- **`empty --issue issue.json --reply replies/<number>.md`** writes `body.md`, the issue's text with its box emptied, if that is to be written.

To try it, put an array of issues in a file, or see `test/join.test.ts`.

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

`gallery/` is what a browser adds to the app's engine: `player.ts` (one running shader, with `quality.ts` and `fingers.ts`) and `engine.ts` with the context, the pictures and the senses. Astro copies these files as `npm run compile` and `npm run engine` wrote them. A shader's page loads them when it is at rest, so that Run finds them there, and at Run for a visitor who asked the browser to save data. The app's engine is the only code that draws a shader: the build's own page (`build/page.html`) uses it for the pictures, the player for what a visitor runs, so both show the same.

**What the pages cost.** With 5,000 made-up shaders of 500 authors: 5,811 HTML files (4.4 KB for a shader, 20 KB for a page of a list), 32 MB in all and 2.5 MB packed, made in 4 seconds with 0.5 GB of memory on an Apple M1 Pro (a runner is slower). Every page is made anew in every run; next to drawing, that costs nothing.

The app's engine says which sensors a shader needs, and `senses.ts` opens them: the sources in `sources/` (one small module each) are loaded then, tell what they have as readings of Android's sensors, in its units and axes, and are closed when the engine lets go of them. The camera and the microphone are never open in a hidden page. What the app makes of a reading is the app's. Until a source speaks, and for what no browser has, `senses.ts` says what a phone held still would.

To read how a shader runs outside the app, start at `gallery/engine.ts` (opening a shader and drawing its frames), then `PageEngine.java` in `java/page` (the app's engine behind it). Each other file there has one job, which its first lines say; what a shader consists of is in `format/run.ts`.

- **A shader runs after a tap, one at a time.** An address alone shows its picture and a button. Where motion is unwanted, opening a shader does not run it either.
- **A shader that takes long to build says so.** Where the browser says when a program is made (`KHR_parallel_shader_compile`), all are started at once and the page goes on between them; elsewhere they are built one after another with a pause between, and each holds the page. What a graphics driver leaves to the first draw holds it in both. So the player lets the page be drawn first: a ring where Run was, moved only by what a browser animates without the page, and "Preparing the shader" for a screen reader. A shader that is ready at once shows none. Stop and leaving the page end it between two programs: what is not built yet is never drawn.
- **A heavy shader slows itself, not the page.** At most two frames wait for the GPU (a fence says when one is done). Behind the picture the shader is tried at a sixteenth of the pixels, then at twice as many each time, as long as the GPU keeps up with the screen; it starts at the largest size that did. If it falls below half the screen's rate later, it gets half the pixels, and goes on: its time, its `frame` and its histories are kept over a new size (`setGoesOnOverResize`; the app itself starts again when a phone is turned); if it cannot be held at the smallest size, or one frame takes two seconds, it is ended and its picture and a sentence are left. The time the card takes to build a program is not counted, on the first visit or when a pass is drawn for the first time: that first draw goes into no pixel with a fence of its own, and the two seconds begin when it signals (`gl.ts`). A GPU that hangs at a frame may give the page no more frames of the screen, so a timer looks too; and the context of such a shader, or of one stopped while the card builds its programs, is ended only once that is done, because ending it holds the page up until then. A running shader whose frame never ends before it builds a further program is not stopped by this limit, only by the browser.
- **A browser that refuses WebGL is not one without it.** After a hang Chrome gives no context for some minutes, to any site; a reload or a new tab does not help. It says so in `webglcontextcreationerror`, and the site remembers that it once had a context: then the sentence says that the browser stopped 3D graphics, and Run tries again each time.
- **Strangers' words are text** (never HTML), the pages' `Content-Security-Policy` allows only files of the site itself and no script or style written into a page, and only `https:` addresses lead out of it.

## What is not measured

Whether a shader is too heavy for a phone cannot be measured on a runner without a GPU. The cost of the examples was measured both ways (a Mac's GPU, and Chrome's software renderer, the one a runner has): the order does not agree (Spearman's rho 0.68 at the full size of the screen, 0.58 at a quarter; Texture, Skybox and Trails are 0.11-0.13 of Horizon on the GPU and 0.7-0.9 in software). So there is no `cost` in the index and no multiple to refuse above. Nor is a shader looked at for what it shows: it runs only after a tap, and every page has "Report". The build only guards against what never ends. Without a GPU the programs of a large shader take long to build, when its first frame is drawn (83 passes: 13 s on a GitHub runner, minutes on a busy Mac), and they are built once: both pictures are drawn by one opened engine, the second after a restart at the other size. So the first frame may take 3 minutes, and the pictures 90 s after it, of which each gets 25 s; else the shader is killed with its Chrome and refused. A loop that never ends is met in the first frame, so it costs 3 minutes, once for a commit, and three of them still fit into the ten minutes an author has of a run. One that is slow gets the last frame it came to.

## When the build cannot draw a shader

The software renderer compiles a program when it is first drawn with, not when it is linked, and one very large fragment shader can take it longer than any limit, at any size. Measured with a shader of 106 passes: compiling and linking all of them took under 1 s; one pass then needed more than 400 s for its first draw at 270x600, until the context was lost, and at 27x60 no first frame came either. So the limit is not raised, and fewer pixels do not help.

Such a shader is taken with its author's picture: the first one that the `README.md` of its folder shows, which is in its ZIP with the explanation anyway. Only when its first frame or its pictures do not come in time, and then:

- The app's engine builds all its programs in a fresh Chrome, with every draw left out: what does not compile is refused as ever. What only running would show (a loop that never ends) is not looked for.
- The picture is looked at as a stranger's file before anybody decodes it: PNG, JPEG or WebP by its first bytes, both sides at least 144, at most as many pixels as 4096x4096, and in the ZIP, which holds 4 MiB.
- Chrome decodes it and writes it anew as the two WebP pictures, the middle of it, cut to their shapes. Nothing else of the file becomes a picture of the site.

The report of the build names these shaders. Their picture is drawn by the build again when their files change or the checks do.

## What a run does, and what it will not do

- **An author's result is worked out completely before anything is written.** Records, moves and entries of one author are written together, so an author whose new commit is broken, or whose build fails by a fault nobody foresaw, leaves the site and `versions.json` as they were, and the other authors are built as usual.
- **A shader that is renamed and then refused or not yet drawn stays under its old id** with its last good version; the rename happens when the new one is accepted. Going back to an earlier name leaves no `A -> A` in `moved`.
- **Only what a shader does is a refusal** (does not compile, no licence, too big, does not finish). If drawing fails for any other reason (Chrome died), it is tried once more in a fresh Chrome; then the shader keeps its last good version, the author's commit is not recorded, and the next run tries again.
- **One author cannot use up a run.** After three shaders of one author that did not finish, being read or being drawn, the rest is refused in this run, with a sentence that says so. One author's shaders are drawn for ten minutes of a run, a run draws for two hours; what is left waits as with `--at-most`: the author's commit stays open, shaders built before keep their last good version, what was drawn is not drawn again, and the next build (a tap in the issue) goes on. Each run starts at another author (`--turn`), so that slow ones at the head of the list cannot keep the others out.
- **`since` and `changed` are the day of the build**, not the commit's date: an old repository added today is new today, and a commit dated 2099 gains nothing.

## The workflow

`.github/workflows/build.yml` has no logic of its own; it calls the scripts (`hide.yml` is [above](#hiding-a-shader)). It runs on a push to `main`, for an issue event and by hand; there is no nightly run. The job `intake` reads the issues and `reply` writes the comments and empties the boxes (the only one with `issues: write`); neither clones an author's repository. The job that draws strangers' shaders (`build`) can only read the repository and has no stored credentials; it hands `site/` and `versions.json` on as an artifact. The job `pages` makes the pages from that artifact: it is the only one that installs Astro, it can only read too, and it hands on the pages alone. The job that writes (`publish`) runs none of the authors' material and no package: it puts the data over the pages, so that no page can replace a file of the data, commits `authors.md` and `versions.json`, replaces the branch `site` with one commit, and uploads the whole. It waits for both, so when either fails the site and `versions.json` stay as they were and the next run starts from there. A pull request builds only the added or changed lines of `authors.md` and writes the result into its summary.

The pages are made for `https://<owner>.github.io/<repository>/`. If the site has another address (a domain of its own, a repository called `<owner>.github.io`), set the repository's variable `SITE` to it.
