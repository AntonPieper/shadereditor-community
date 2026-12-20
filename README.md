# Community shaders for ShaderEditor

A list of people's shader repositories, and a build that turns it into a small static site: a page for each shader, which runs it in the browser, a ZIP for each shader, and JSON that the ShaderEditor app can read. There is no server, no account here and no hosting cost; the shaders stay in their authors' own repositories.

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

   ## Wallpapers
   - [Dusk](Dusk.frag) Slow colour for the home screen
   - [Patterns](Patterns/)
   ```

   The heading also puts a shader in a folder of the app's Explore: Wallpapers, Touch & tilt, First steps, Patterns, 3D or Simulations (case, "&" and "and" do not matter; any other heading is fine, the shader is just in none of the six, and the build's report says so). A heading with the word "wallpaper" in it (any case) is how you say which of your shaders are meant for the home screen: they get the group `wallpaper`, unless the build finds that one cannot be a wallpaper (it listens, looks through the camera, or shows nothing until it is touched), and says so.

   A link leads to a `.frag` file, or to a folder with a `main.frag` (`Aurora/` and `Aurora/main.frag` are the same shader). What your README does not name is not listed, so unfinished work stays private. A link may also lead to a folder with no `main.frag` but a `README.md` of its own (`Patterns/` above), one level deep: the shaders that README lists are listed in its place, with the text of the link as their heading and whatever heading stands in either README ignored. Two shaders of one name in two folders are one id, so the first is listed and the other refused. A shader belongs with everything it reads: what it includes, its other passes, its pictures.

3. Open a pull request that adds one line to [`authors.md`](authors.md):

   ```markdown
   - [anna](https://github.com/anna/shaders)
   ```

   `anna` is your name in our list: letters, digits and `-`, taken once. It is the first part of every id (`anna/Rain`). The address is that of the repository or of a folder in it, as the browser's address bar shows it (`https://github.com/anna/shaders/tree/main/glsl`, GitLab's `/-/tree/`, Forgejo's and Codeberg's `/src/branch/`), or any address `git clone` takes (the default branch, the whole repository). Only https. Somebody looks at the pull request once. After that you change your repository as you like; no more pull requests.

Your shaders appear after the next build, which runs every night and on every change here. Your pull request shows what the build makes of your line, and fails if the line is not valid, the folder or the README is not there, or none of your shaders is accepted.

## What is checked

For each shader, on the commit the build fetches: it compiles; it draws something (not one flat colour, with the stand-ins below); it does not flash (no more than three flashes a second over a quarter of the picture, over its first ten seconds, at 30 frames a second); it does not take forever to draw; it is no bigger than the app takes; it has a licence. Then its pictures are drawn and its groups are read from its code.

The build draws with the values of a phone held at rest, and, for a shader that reads a touch, with a finger that moves twice; a camera is a still picture with a face. It runs in headless Chrome without a GPU, with no network, an empty profile and no secrets. The only code of yours that runs is GLSL, in the browser; the repository is cloned shallow, without hooks, submodules or LFS, and only read.

## What is refused

Each with a sentence that says what to change, in the build's log and, for a pull request, in its summary. One bad shader never stops the others, and one bad author never stops the others.

| refused | because |
| --- | --- |
| does not compile | with the line you wrote, through includes |
| a file, a directive or a setting the app does not take | the app's own loader reads your shader, so the sentence and the place are the ones the app shows |
| draws one flat colour | at every moment tried (every frame of the first 10 s), with the stand-in inputs |
| flashes | more than three opposite pairs of changes of brightness a second over a quarter of the picture (after WCAG 2.x's general flash threshold: a change of 0.1 in relative luminance, the darker side below 0.8) |
| much too heavy | Chrome's software renderer does not finish 300 small pictures in a minute. See [BUILD.md](BUILD.md) |
| no licence | the nearest `LICENSE` file upwards from the shader's folder, to the top of the repository, counts; empty or missing is refused. A `THIRD-PARTY` or `NOTICE` file (any case, with or without `.md` or `.txt`) beside it, with the copyright notices MIT and others ask to travel with every copy, goes into the shader's ZIP with it |
| too big | the app's limits: 64 files, 16 passes, 16 levels of includes, 1 MiB of source after the includes, a picture of as many pixels as 4096x4096; and the whole shader in 4 MiB |
| a name or a path the app would refuse | a character no folder holds, a name that starts with a dot (the app does not share it), two names that differ only by case, a path that leaves the folder, an address or a drive letter, a name over 255 bytes |
| symbolic links | none is followed, anywhere |
| text that would break a reader | a name or sentence with `<` or `>`, control or direction characters, or too long (48 and 140 characters) |
| more than 200 shaders | listed by one author |

A shader is refused for what it does, never for a fault of the build: if drawing it fails for a reason that is not yours, it is tried again the next night and its last good version stays. If a shader is refused in your new commit but was good before, its last good version stays listed until you fix it. If your repository is gone or your README lists nothing, the same holds for the whole author. Nothing is deleted that you did not remove.

## Likes and comments

Each shader gets an issue in [shadereditor-community-talk](https://github.com/AntonPieper/shadereditor-community-talk), opened by a script a night after the shader appears: a thumb up is a like, and the gallery links to it. You get no mail when the issues of your shaders are opened. With the first comment on one, the issue names you (when your repository is at GitHub, under your own account), and from then on GitHub tells you of every comment there.

## How something is removed

- **A shader:** delete its line from your README. It goes at the next build.
- **Yourself:** delete your line from `authors.md` (a pull request, or ask). Everything of yours goes at the next build.
- **One shader of somebody else, or an offensive one:** every shader's page has "Report", which opens an issue here. When somebody who looks after this list labels it `hide`, that shader is taken off the site within minutes, with nobody having to look at anything else: it is on [`hidden.md`](hidden.md), and whatever its author pushes, it stays away, also under another name that git sees as a rename (the author's other shaders are untouched). Taking the label off brings it back as it was. Somebody who puts a hidden shader back under a name git does not see as a rename gets taken off the list.
- **Somebody else's whole work:** open an issue; the line in `authors.md` is removed.

## More

To build the site on your own computer, run a list of your own, or see what a build costs and what it does not measure: [BUILD.md](BUILD.md). The files the build writes are described in [FORMAT.md](FORMAT.md).

## Licence

The build and the lists in this repository: MIT, see [LICENSE](LICENSE). Every shader keeps its author's licence, which is shown with it and travels in its ZIP.
