# The format of the site

This is the contract between the build in this repository and whatever reads its result: the pages, and the app. Version 1. A reader of version 1 ignores fields and files it does not know; such may be added without a new version (`run`, `runs/`, the fifth field of `search.json`, `add`, `report` and `code` were). Everything is JSON in UTF-8, and **every address inside the site is relative** to the top of the site, the folder `index.json` is in, whichever file holds it, so the data can be copied to any host. (The only absolute addresses are the ones that point out of it: an author's `repository`, and `talk`, `moved`, `add`, `report` when they are set.)

```
index.json            what to show first, and how much there is
lists/<key>-<n>.json  the shaders, 50 to a page
search.json           id, name, sentence, author and square picture of every shader, nothing else
moved-ids.json        old id -> new id of shaders that were renamed or moved
pictures/*.webp       pictures: portrait 270x600 and square 144x144
runs/*.json           one file for each shader, as a browser runs it
zips/*.zip            one ZIP for each shader, as the app's Import library takes it
licences/*.txt        the licence texts, once each
```

Beside them are the pages, which are made from these files and are no part of the format, but for one address ([below](#the-page-of-a-shader)).

A client reads `index.json` first (a few KB, however many shaders there are), a list page when it shows a list, `search.json` once when somebody searches, and the ZIP when somebody takes a shader.

## index.json

```json
{"version":1,"moved":null,"shaders":1234,"authors":87,"page":50,
"add":"https://github.com/AntonPieper/shadereditor-community#add-your-shaders",
"report":"https://github.com/AntonPieper/shadereditor-community/issues/new?title=Report%3A%20{id}",
"groups":{"touch":120,"tilt":40,"sound":9,"camera":14,"clock":22,"phone":31,"multipass":210,"wallpaper":160},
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
| `picks` | hand-picked, in order, under their headings, with their full entries (`picks.md`; a pick that leads to no listed shader is left out) |

## lists/

`lists/<key>-<n>.json`, `n` from 1:

| key | holds |
| --- | --- |
| `new` | every shader, newest first (by `since`, then `changed`, then id); never more than three in a row of one author while another author's shader waits |
| `popular` | by `likes`, then as `new`. While nobody has liked anything, it is `new` |
| `touch`, `tilt`, `sound`, `camera`, `clock`, `phone`, `multipass`, `wallpaper` | the shaders of that group, in the order of `popular` |
| `by-<author>` | the shaders of one author, in the order of the author's README |

```json
{"list":"new","page":1,"pages":3,"total":120,"shaders":[ <entry>, ... ]}
```

## An entry

```json
{"id":"shadereditor/Ink","name":"Ink","line":"Tilt the phone; the ink drifts downhill","author":"shadereditor",
"repository":"https://github.com/AntonPieper/ShaderEditor/tree/integration/project-mode/app/src/debug/assets/examples",
"commit":"9df8ffba7b5a33adfebff59ce0dc3f8295f953cb",
"code":"https://github.com/AntonPieper/ShaderEditor/blob/9df8ffba7b5a33adfebff59ce0dc3f8295f953cb/app/src/debug/assets/examples/Ink/main.frag","licence":"MIT","licenceText":"licences/1b3d5f7a9c2e.txt",
"groups":["tilt","multipass","wallpaper"],"passes":2,
"picture":"pictures/shadereditor-ink-1a2b3c4d.webp","square":"pictures/shadereditor-ink-1a2b3c4d-sq.webp","run":"runs/shadereditor-ink-1a2b3c4d.json",
"zip":{"url":"zips/shadereditor-ink-1a2b3c4d.zip","bytes":4961,"sha256":"…64 hex…"},
"likes":0,"dislikes":0,"comments":0,"opens":0,"talk":null,"since":"2026-12-20","changed":"2026-12-20"}
```

| field | meaning |
| --- | --- |
| `id` | `<author>/<path>`: the author's name in our list, and the shader's file name without `.frag` (a folder: the folder's name, without `/main.frag`). The host is in no id, so an author who moves keeps everything. Unique; ids that differ only by case count as one |
| `name`, `line` | the text of the README's link and the sentence after it. Plain text, no HTML, no control or direction characters, at most 48 and 140 characters |
| `author` | the author's name in `authors.md` |
| `repository` | the address the author's line in `authors.md` gives, as the host's browser shows the folder |
| `commit` | the commit the shader was built from, which is the version everything else here belongs to |
| `code` | the address of the file that runs, at `commit`, in the author's repository, in the form of the author's host (GitHub, GitLab, Codeberg and Forgejo are known, by their name or by the `/tree/`, `/-/tree/`, `/src/branch/` of the author's address); `null` for any other host |
| `licence` | the SPDX name when the text of the nearest `LICENSE` upwards is a well-known one (`MIT`, `Apache-2.0`, `GPL-3.0`, `CC0-1.0`, `CC-BY-NC-SA-3.0`…; GPL and LGPL without `-only` or `-or-later`, as the file alone does not say), else `other` |
| `licenceText` | the text, `licences/<12 hex>.txt` |
| `groups` | from the code (below) |
| `passes` | passes drawn each frame |
| `picture`, `square` | WebP, 270x600 and 144x144, drawn at a moment that is neither black nor flat |
| `run` | what a browser runs (below); `null` for a shader that was last built before there were such files |
| `zip` | `url`, `bytes`, `sha256` of the ZIP |
| `likes`, `dislikes`, `comments`, `opens` | counts, 0 until there is somewhere to count them. As new as the last build. `dislikes` are for whoever keeps the list: a reader does not show them |
| `talk` | the address where people like and comment, `null` until there is one |
| `since`, `changed` | `YYYY-MM-DD` (UTC): the day of the first build that listed it, and of the last build in which its files differed (the day of the build, not of any commit: an old repository added today is new today). They hang on the id: a renamed shader keeps them |

## search.json

```json
{"version":1,"fields":["id","name","line","author","square"],"shaders":[["shadereditor/Ink","Ink","Tilt the phone; the ink drifts downhill","shadereditor","pictures/shadereditor-ink-1a2b3c4d-sq.webp"],...]}
```

Sorted by id. The browser filters it itself. A reader finds a field by its name in `fields`, not by a fixed place.

## moved-ids.json

`{"version":1,"moved":{"anna/Rain":"anna/Drizzle"}}`. When a shader is renamed or moved in its author's repository and git's own rename detection (`git diff -M` on the file that runs) says it is the same file, its likes, comments, `talk` and `since` go to the new id, and the old id leads to the new one here. A client that is asked for an id that is gone asks this file.

## Groups

They come from the code, never from a tag. A group is a uniform of the app that a shader's code (its passes, and what they include, comments left out) both declares and uses:

| group | the uniforms |
| --- | --- |
| `touch` | `touch`, `touchStart`, `mouse`, `pointerCount`, `pointers` |
| `tilt` | `gravity`, `linear`, `gyroscope`, `magnetic`, `rotationVector`, `rotationMatrix`, `orientation`, `inclinationMatrix`, `inclination` |
| `sound` | `micAmplitude` (the microphone) |
| `camera` | `cameraBack`, `cameraFront`, `cameraOrientation`, `cameraAddent` |
| `clock` | `date`, `daytime` |
| `phone` | `battery`, `powerConnected`, `notificationCount`, `lastNotificationTime`, `nightMode`, `mediaVolume`, `light`, `pressure`, `proximity` |
| `multipass` | more than one pass is drawn each frame |
| `wallpaper` | see below |

**Wallpaper** is said by the author and checked by the code. A shader is in `wallpaper` when it stands, in its author's README, under a heading that contains the word "wallpaper" (any case), and the rule does not object: no camera and no microphone; the shader shows something with no finger on it (it moves, or it rests, but it is not one flat colour until somebody touches it) and a finger does not change the picture much (it is not the touch that draws it: drawn twice, with and without the build's finger, no frame differs by more than 0.05 in brightness plus spread); and at most four passes are drawn each frame. The build cannot judge the real cost of a shader (BUILD.md says why), so "cheap" is only the number of passes.

## runs/

What the build itself drew the shader from, so that a browser needs no loader of its own: what the app's loader made of the files ([BUILD.md](BUILD.md#the-apps-loader)), with includes expanded, directives read, pictures packed in, and the camera as a `sampler2D`.

```json
{"version":1,"entry":"Ink/main.frag","order":["Ink/flow.frag","Ink/main.frag"],
"passes":[{"id":"Ink/main.frag","source":"…GLSL…","es3":false,"history":true,"target":{…},"inputs":[{"name":"flow","kind":"pass","ref":"Ink/flow.frag",…}],…}],
"images":{"Ink/paper.png":{"mime":"image/png","b64":"…"}}}
```

`order` is the order of the passes in a frame, `entry` the pass that is shown. The fields of a pass are those of `format/run.ts`, which the gallery's engine reads; both come from this repository, and a change that the old engine could not read is a new `version` of these files. The app does not need them: it takes the ZIP.

## The page of a shader

A shader has a page at `shaders/<id>/` under the top of the site, each part of the id percent-encoded: `shadereditor/GLES 3` is at `shaders/shadereditor/GLES%203/`. A few characters that a host or the pages' generator would read as part of an address are first written as `~` and their code: `%` is `~25`, `#` is `~23`, `~` is `~7E`, and the dot of a name that ends in `.html` is `~2E`. `format/addresses.ts` does both. The page of an id in `moved-ids.json` leads to the new one.

## ZIPs

Exactly what the app's *Import library* takes: the shader's files under their paths in the author's folder (so `#include "../lib/x.glsl"` still reaches), everything the entry reads transitively (includes, passes, pictures), and the nearest `LICENSE` as `LICENSE` at the top. No file with a dot name, no two names that differ only by case. The same files give the same bytes: sorted names, one fixed time (`since`), no extra fields.
