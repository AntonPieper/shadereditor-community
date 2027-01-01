# The format of the site

This is the contract between the build in this repository and whatever reads its result: the pages, and the app. Version 1. A reader of version 1 ignores fields and files it does not know; such may be added without a new version (`run`, `runs/`, the fifth field of `search.json`, `add`, `report`, `code`, and `subject`, `folder`, `subjects` the lists of subjects, `all.json`, `was`, `talk` in `all.json`, `entry`, `versions` of a library, `library/` with the `libraries` of `all.json`, and `tags` with the `words` of `search.json` were). Everything is JSON in UTF-8, and **every address inside the site is relative** to the top of the site, the folder `index.json` is in, whichever file holds it, so the data can be copied to any host. (The only absolute addresses are the ones that point out of it: an author's `repository`, and `talk`, `moved`, `add`, `report` when they are set.)

```
index.json            what to show first, and how much there is
lists/<key>-<n>.json  the shaders, 50 to a page
search.json           id, name, sentence, author, square picture, subject, folder and groups of every shader, nothing else
all.json              every shader with what a reader needs to list and fetch it, in one file, and every library by name
library/<id>.json     one small file for each library: its version, its ZIP, the libraries it needs
moved-ids.json        old id -> new id of shaders that were renamed or moved
pictures/*.webp       pictures: portrait 270x600 and square 144x144
runs/*.json           one file for each shader, as a browser runs it
zips/*.zip            one ZIP for each shader, as the app's Import library takes it, and one for each library
licences/*.txt        the licence texts, once each
```

Beside them are the pages, which are made from these files and are no part of the format, but for one address ([below](#the-page-of-a-shader)).

A client reads `index.json` first (a few KB, however many shaders there are), a list page when it shows a list, `search.json` once when somebody searches, and the ZIP when somebody takes a shader. A client that keeps the whole list, as the app does, reads `index.json` for `version` and `moved`, then `all.json`, and no list page.

## index.json

```json
{"version":1,"moved":null,"shaders":1234,"authors":87,"page":50,
"add":"https://github.com/AntonPieper/shadereditor-community#add-your-shaders",
"report":"https://github.com/AntonPieper/shadereditor-community/issues/new?title=Report%3A%20{id}",
"groups":{"touch":120,"tilt":40,"sound":9,"camera":14,"clock":22,"phone":31,"multipass":210,"wallpaper":160},
"subjects":{"wallpapers":160,"touch-and-tilt":97,"first-steps":210,"patterns":80,"3d":41,"simulations":33},
"picks":[{"heading":"For the home screen","shaders":[ <entry>, ... ]}]}
```

| field | meaning |
| --- | --- |
| `version` | 1. A reader that does not know the number says so and shows nothing. |
| `moved` | `null`; or the address of the site that takes over from this one, which the app follows. |
| `add` | `null`; or the page that says how to add shaders of one's own |
| `report` | `null`; or where a shader is reported. A reader puts the shader's id, percent-encoded, in place of `{id}` |
| `shaders`, `authors` | how many there are |
| `page` | entries on a page of a list |
| `groups` | how many shaders each group has |
| `subjects` | how many shaders each [subject](#subjects) has, in the order the app shows them, also where it is 0 |
| `picks` | hand-picked, in order, under their headings, with their full entries (`picks.md`; a pick that leads to no listed shader is left out) |

## lists/

`lists/<key>-<n>.json`, `n` from 1:

| key | holds |
| --- | --- |
| `new` | every shader, newest first (by `since`, then `changed`, then id); never more than three in a row of one author while another author's shader waits |
| `popular` | by `likes`, then as `new`. While nobody has liked anything, it is `new` |
| `touch`, `tilt`, `sound`, `camera`, `clock`, `phone`, `multipass`, `wallpaper` | the shaders of that group, in the order of `popular` |
| `name` | every shader, by `folder` (case does not matter), then id |
| `in-<subject>-new`, `in-<subject>-popular`, `in-<subject>-name` | the shaders of that [subject](#subjects) in the order of `new`, `popular` and `name`. `<subject>` is one of the six keys below; the first page of each exists, also where the subject has no shader (`total` 0, `shaders` empty) |
| `by-<author>` | the shaders of one author, in the order of the author's README |

```json
{"list":"new","page":1,"pages":3,"total":120,"shaders":[ <entry>, ... ]}
```

## An entry

```json
{"id":"shadereditor/Ink","name":"Ink","line":"Tilt the phone; the ink drifts downhill","author":"shadereditor",
"repository":"https://github.com/AntonPieper/ShaderEditor/tree/integration/project-mode/app/src/debug/assets/examples",
"commit":"9df8ffba7b5a33adfebff59ce0dc3f8295f953cb",
"code":"https://github.com/AntonPieper/ShaderEditor/blob/9df8ffba7b5a33adfebff59ce0dc3f8295f953cb/app/src/debug/assets/examples/Ink/main.frag","entry":"Ink/main.frag","licence":"MIT","licenceText":"licences/1b3d5f7a9c2e.txt",
"groups":["tilt","multipass","wallpaper"],"subject":"simulations","folder":"Ink","passes":2,
"picture":"pictures/shadereditor-ink-1a2b3c4d.webp","square":"pictures/shadereditor-ink-1a2b3c4d-sq.webp","run":"runs/shadereditor-ink-1a2b3c4d.json",
"zip":{"url":"zips/shadereditor-ink-1a2b3c4d.zip","bytes":4961,"sha256":"…64 hex…"},
"likes":0,"dislikes":0,"comments":0,"opens":0,"talk":"https://github.com/AntonPieper/ShaderEditor/tree/integration/project-mode/app/src/debug/assets/examples","since":"2026-12-20","changed":"2026-12-20"}
```

| field | meaning |
| --- | --- |
| `id` | `<author>/<path>`: the author's name in our list, and the shader's file name without `.frag` (a folder: the folder's name, without `/main.frag`). The host is in no id, so an author who moves keeps everything. A shader that lies in a folder of its author's README (README.md, step 2) has no folder in its id: `Wallpapers/Ink/main.frag` is `shadereditor/Ink`, and `code` and `versions.json` have the path in the repository. Unique; ids that differ only by case count as one, and of two shaders of one name in two folders the one listed first is taken |
| `name`, `line` | the text of the README's link and the sentence after it. Plain text, no HTML, no control or direction characters, at most 48 and 140 characters |
| `author` | the author's name in `authors.md` |
| `repository` | the address the author's line in `authors.md` gives, as the host's browser shows the folder |
| `commit` | the commit the shader was built from, which is the version everything else here belongs to |
| `code` | the address of the file that runs, at `commit`, in the author's repository, in the form of the author's host (GitHub, GitLab, Codeberg and Forgejo are known, by their name or by the `/tree/`, `/-/tree/`, `/src/branch/` of the author's address); `null` for any other host |
| `entry` | the path of the file that runs in the ZIP, which is its path in the author's folder: `Wallpapers/Ink/main.frag` for `shadereditor/Ink` in a folder of the README. A reader takes the file to run from here, never from the id |
| `licence` | the SPDX name when the text of the nearest `LICENSE` upwards is a well-known one (`MIT`, `Apache-2.0`, `GPL-3.0`, `CC0-1.0`, `CC-BY-NC-SA-3.0`…; GPL and LGPL without `-only` or `-or-later`, as the file alone does not say), else `other` |
| `licenceText` | the text, `licences/<12 hex>.txt` |
| `groups` | from the code (below) |
| `tags` | the words the search finds it by ([Tags](#tags)), strings; `[]` for none |
| `subject` | the folder of Explore in the app the shader is in, or `null` ([Subjects](#subjects)) |
| `folder` | the name of the shader's folder in the app, unique in its subject ([Subjects](#subjects)) |
| `passes` | passes drawn each frame |
| `picture`, `square` | WebP, 270x600 and 144x144, the shader after three seconds, a slow one after fewer. For a shader that the build cannot draw in time they are [its author's picture](BUILD.md#when-the-build-cannot-draw-a-shader), cut to these shapes and written anew |
| `run` | what a browser runs (below); `null` for a shader that was last built before there were such files |
| `zip` | `url`, `bytes`, `sha256` of the ZIP |
| `likes`, `dislikes`, `comments`, `opens` | counts, 0 while there is nowhere to count them. `dislikes` are for whoever keeps the list: a reader does not show them |
| `talk` | the address where people like and comment: the author's repository, as `repository` |
| `since`, `changed` | `YYYY-MM-DD` (UTC): the day of the first build that listed it, and of the last build in which its files differed (the day of the build, not of any commit: an old repository added today is new today). They hang on the id: a renamed shader keeps them |
| `was` | the old ids that lead to it, as `moved-ids.json` has them, sorted; `[]` for none. A reader that keeps the whole list follows a rename with it, without asking `moved-ids.json`: whatever it kept for an old id (hidden, say) holds for this one |

## search.json

```json
{"version":1,"fields":["id","name","line","author","square","subject","folder","groups","tags"],"shaders":[["shadereditor/Ink","Ink","Tilt the phone; the ink drifts downhill","shadereditor","pictures/shadereditor-ink-1a2b3c4d-sq.webp","simulations","Ink",["tilt","multipass","wallpaper"],["water","tilt","feedback"]],...],"words":{"water":["water","Wasser","вода","вода","水","水"],...}}
```

Sorted by id. The browser filters it itself. A reader finds a field by its name in `fields`, not by a fixed place. `subject` is a string or `null`, `groups` and `tags` lists of strings, so that a search can say why a shader matches ("in Simulations", "touch", "#water"). Beside `shaders` it has `words`: for each tag of the list that the app's table knows, its name in English, German, Russian, Ukrainian, Chinese and Chinese of Taiwan. With 5,000 entries of typical length it is 1,348 KB, 270 KB for each thousand (the five fields before were 185 KB).

## all.json

```json
{"version":1,"fields":["id","name","line","author","subject","folder","picture","zip","bytes","sha256","likes","since","changed","licence","repository","commit","was","talk","entry","tags"],"shaders":[["shadereditor/Ink","Ink","Tilt the phone; the ink drifts downhill","shadereditor","simulations","Ink","pictures/shadereditor-ink-1a2b3c4d.webp","zips/shadereditor-ink-1a2b3c4d.zip",4961,"…64 hex…",0,"2026-12-20","2026-12-20","MIT","https://github.com/AntonPieper/ShaderEditor/tree/integration/project-mode/app/src/debug/assets/examples","9df8ffba7b5a33adfebff59ce0dc3f8295f953cb",[],null,"Ink/main.frag",["water","tilt","feedback"]],...]}
```

In the order of `new`, so a reader that sorts it by `likes` and leaves equals as they are has nearly the order of `popular` (only that list also lets no author fill a row). A field is found by its name in `fields`, as in `search.json`, and means what it means in [an entry](#an-entry); `zip`, `bytes` and `sha256` are the three of its `zip`. The 44 shaders of December 2026 are 20 KB, 5 KB packed; 5,000 entries of typical length are 2,500 KB, 500 KB for each thousand.

Beside `shaders` it has `libraries`, one object for each library, by name: `{"id":"anna/noise","line":"Smooth noise","author":"anna","was":[],"square":"pictures/lib-anna-noise-1a2b3c4d-sq.webp"}` (no `square` without a picture). That is enough to list it; the rest is in its own file.

## Tags

The words a shader is found by beside its name, as the app's search finds it (the build asks the app's own code): first those its author writes, on a line of nothing but `#words` in a doc comment (`/// #water #night`), then those its code says (`touch`, `tilt`, `microphone`, `camera`, `clock`, `feedback`, `controls`, `vertices`, and each library it includes). A common word is kept as its English one whichever of the app's languages it was written in (`#wasser` is `water`), any other as written. They are read from the shader's `.frag`, `.vert`, `.glsl`, `.fs` and `.fsh` files outside `lib/`, the first 256 KB of each; at most 32 words of at most 40 characters are kept. A library has none: no search looks through them.

## Libraries

A library is code that others include, listed in its author's README under the heading "Libraries" (case does not matter). It is in no list of shaders, no count and no search, and has no page. It has a picture if it has a demo. A reader that wants one library, or wants to know whether there is a newer version, asks for one file, `library/<author>/<name>.json`, whose address is made from the id alone, each part percent-encoded:

```json
{"version":1,"library":{"id":"anna/noise","name":"noise","line":"Smooth noise","author":"anna",
"repository":"https://github.com/anna/shaders","commit":"9df8ffba7b5a33adfebff59ce0dc3f8295f953cb","licence":"MIT","licenceText":"licences/1b3d5f7a9c2e.txt",
"version":3,"zip":{"url":"zips/anna-noise-1a2b3c4d.zip","bytes":1961,"sha256":"…64 hex…"},
"libraries":{"hash":"bob/hash@2"},"since":"2026-12-24","changed":"2026-12-28","was":[],
"versions":{"1":{"url":"zips/anna-noise-0f1e2d3c.zip","bytes":1532,"sha256":"…64 hex…"},"2":{"url":"zips/anna-noise-9a8b7c6d.zip","bytes":1874,"sha256":"…64 hex…"}},
"demo":"noise/main.frag","picture":"pictures/lib-anna-noise-1a2b3c4d.webp","square":"pictures/lib-anna-noise-1a2b3c4d-sq.webp"}}
```

| field | meaning |
| --- | --- |
| the outer `version` | 1, as in every file. A reader that does not know the number needs to be newer |
| `id` | `<author>/<name>`. Shaders and libraries share the names: one name, one thing. It has no blank and no `@`, as a project's manifest says `anna/noise@3` |
| `name` | the folder, and so what an include says: `#include <noise/noise.glsl>` |
| `version` | a whole number from 1, one higher whenever its files change, and not given again when it was off the list for a while. Only the newest is offered to be added |
| `versions` | the ZIPs of older versions the site still has, by their numbers, each as `zip`; missing when there is none ([below](#older-versions)). Numbers may be missing |
| `libraries` | the libraries it needs, from its manifest: the folder in `lib/` to the id and version it was made with. Each is listed here too |
| `demo` | the path in the ZIP of the library's `main.frag`, a shader that shows what it does. Only where it passed the checks a shader passes (it loads, compiles and finishes in time): a reader that runs a library's demo runs this one. Missing without a demo or with one that is refused, and the build tells the author why |
| `picture`, `square` | of the demo, as an entry's; missing where `demo` is |
| the others | as in [an entry](#an-entry) |

An id that has no file asks `moved-ids.json`, as a shader's does; in neither, it was taken off the site.

A library is listed only if the app can add it: with all it needs it is at most 50 libraries and 16 MiB unpacked, no two of them have one name in `lib/`, and no author is called `shadereditor`, as the app brings the libraries of that name itself. One author has at most 50.

### Older versions

A reader that has version 2 with changes of its own takes `versions["2"]` to tell them apart from what version 3 changed. A number that is not there is simply not had: the reader updates as if the site kept none.

- The site keeps them from build to build, from the site as it was. It has only the versions that were published by a build that could keep them.
- A library that leaves the site (taken off its README, its author taken off the list, hidden, or not listed because one it needs is not) loses all of them, also when it comes back later under its next number.
- Of one library the older ZIPs are at most 8 MiB together. Beyond that the oldest go, and the build's report says which.
- A number has one ZIP: what the latest build said of it.
- A renamed library keeps them; such a ZIP holds its folder under the name of then.

The ZIP holds the whole folder, as `noise/…`: every file but those with a dot name and the libraries in its own `lib/`, with its manifest, its `main.frag` (the demo, if it has one; it reads the folder as its project, so what it includes lies in it), and, where its licence lies above the folder, that `LICENSE` and the notices beside it.

## moved-ids.json

`{"version":1,"moved":{"anna/Rain":"anna/Drizzle"}}`. When a shader is renamed or moved in its author's repository and git's own rename detection (`git diff -M` on the file that runs) says it is the same file, its `since` goes to the new id, and the old id leads to the new one here. A client that is asked for an id that is gone asks this file; one that keeps the whole list has the same in each entry's `was`. A shader that is hidden (`hidden.md`) is gone like that, and an id that led to it is not in this file either: asking for it gives the page that is not there.

## Subjects

The six folders of Explore in the app, which the author names by a heading. A shader is in the subject its heading in the author's README names (for a shader in a folder the README links, the text of that link), by the words of the heading: case does not matter, and "&" and "and" are the same. Any other heading, and no heading, gives `null`: the shader is listed as before, in no folder of the six, and the build's report tells its author which headings there are.

| `subject` | the heading |
| --- | --- |
| `wallpapers` | Wallpapers |
| `touch-and-tilt` | Touch & tilt |
| `first-steps` | First steps |
| `patterns` | Patterns |
| `3d` | 3D |
| `simulations` | Simulations |

Under "Wallpapers" the rule for the group `wallpaper` ([below](#groups)) has to agree; where it objects, the subject is `null`, and the report says why. (A heading that only contains the word, "Live wallpaper", still gives the group, and no subject.)

`folder` is the shader's `name` made valid by the app's rules for names (`build/names.ts`: what no folder holds becomes `_`, dots at the start go, at most 100 characters and 200 bytes), and unique in its subject whatever the case; the shaders of no subject are one subject for this. Of two with the same name the one listed first (`since`, then id) has it, and the other is "Rain by tomoko" (then "Rain by tomoko 2" and on). A shader keeps its folder while it is still one of these for its name and nobody listed before it has it, so it changes only when it must: when the shader is renamed, or an older one comes to the name. The build remembers the folder in `versions.json`.

## Groups

They come from the code, never from a tag. A group is a uniform of the app that a shader's code (its passes, and what they include, comments left out) both declares and uses:

| group | the uniforms |
| --- | --- |
| `touch` | `touch`, `touchStart`, `mouse`, `pointerCount`, `pointers` |
| `tilt` | `gravity`, `linear`, `gyroscope`, `magnetic`, `rotationVector`, `rotationMatrix`, `orientation`, `inclinationMatrix`, `inclination` |
| `sound` | `micAmplitude`, or `uniform sampler2D microphoneSamples` or `playbackSamples` (the microphone) |
| `camera` | `cameraBack`, `cameraFront`, `cameraOrientation`, `cameraAddent`, or `uniform vec4 cameraBackExposures[32]` or `cameraFrontExposures` |
| `clock` | `date`, `daytime` |
| `phone` | `battery`, `powerConnected`, `notificationCount`, `lastNotificationTime`, `nightMode`, `mediaVolume`, `light`, `pressure`, `proximity`, `location`, those of the weather (`weatherRain`), or `uniform vec4 notificationEvents[32]` or `batteryReadings` |
| `multipass` | more than one pass is drawn each frame |
| `wallpaper` | see below |

**Wallpaper** is said by the author and checked by the code. A shader is in `wallpaper` when it stands, in its author's README, under a heading that contains the word "wallpaper" (any case), and the rule does not object: no camera and no microphone. A finger that changes the picture, and any number of passes, are fine.

## runs/

What the build itself drew the shader from, so that a browser needs no loader of its own: what the app's loader made of the files ([BUILD.md](BUILD.md#the-apps-loader)), with includes expanded, directives read, and pictures packed in, the texts an input reads (`as=text`) among them, as `"mime":"text/plain"`, and OpenEXR files as `"mime":"image/x-exr"`.

```json
{"version":5,"plan":{"programs":[{"file":"Ink/main.frag","lines":["…GLSL…",…],"sourceMap":[{"file":"Ink/main.frag","line":1,"count":40}],…}],"passes":[…],…},
"pictures":[{"path":"Ink/paper.png","mime":"image/png","b64":"…"}]}
```

`plan` is the app's own record `RenderPlan`, with the names and the order its fields have in the commit of the app that the site is built with. Only the engine of the same site reads it ([BUILD.md](BUILD.md#the-apps-engine)), so it may change with every commit; a change of what is around it, or a field that the engine needs and an older plan lacks, is a new `version` of these files. A file of an older version may stay in the site until its shader is drawn again; the pages then show that shader without a Run. The app does not need them: it takes the ZIP.

## The page of a shader

A shader has a page at `shaders/<id>/` under the top of the site, each part of the id percent-encoded: `shadereditor/GLES 3` is at `shaders/shadereditor/GLES%203/`. A few characters that a host or the pages' generator would read as part of an address are first written as `~` and their code: `%` is `~25`, `#` is `~23`, `~` is `~7E`, and the dot of a name that ends in `.html` is `~2E`. `format/addresses.ts` does both. The page of an id in `moved-ids.json` leads to the new one.

That address is also what the app takes: shared to it, or opened by the page's own *Open in app* (on an Android phone only, where a script shows it), it opens that shader in the app, which reads the id back by the same two rules. The button is the page's address as an Android intent, `intent://<host><path>#Intent;scheme=https;package=<the app>;S.browser_fallback_url=<the page>;end` ([Chrome's documentation](https://developer.chrome.com/docs/android/intents)); where the app is not there, the browser comes back to the page with `#no-app`, and the page says in its status line that the test build is not on this phone, with where to get it. The package is the debug build's (`pages/src/open-in-app.ts`) while that is the only build that may use the network.

## ZIPs

Exactly what the app's *Import library* takes: the shader's files under their paths in the author's folder (so `#include "../lib/x.glsl"` still reaches), everything the entry reads transitively (includes, passes, pictures, its sound), each library it reads whole (`lib/noise/`, with its licence where the manifest names the library) and the `shader-project.json` beside `lib/`, the nearest `LICENSE` as `LICENSE` at the top, and the notices of others beside that `LICENSE`: files called `THIRD-PARTY` or `NOTICE` (any case, with or without `.md` or `.txt`), under their names at the top. A shader that is a folder also takes its explanation: the `README*.md` in that folder (any case), and the pictures these show as `![…](…)` that lie inside that folder. A shader that is a single file takes none, as the README beside it speaks of the whole folder. No link is followed, and the explanation never refuses a shader: what would pass the limits of a ZIP (4 MiB, 256 files), lies outside the folder, is missing or cannot be in a ZIP is left out, and the build's report says so. A new or changed explanation changes the ZIP, so its `sha256` and `changed`: an app that has the shader is offered the update, as for a change of the code. No file with a dot name, no two names that differ only by case. The same files give the same bytes: sorted names, one fixed time (`since`), no extra fields.
