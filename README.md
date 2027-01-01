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

   The heading also puts a shader in a folder of the app's Explore: Wallpapers, Touch & tilt, First steps, Patterns, 3D or Simulations (case, "&" and "and" do not matter; any other heading is fine, the shader is just in none of the six, and the build's report says so). A heading with the word "wallpaper" in it (any case) is how you say which of your shaders are meant for the home screen: they get the group `wallpaper`, unless the build finds that one cannot be a wallpaper (it listens or looks through the camera), and says so.

   A link leads to a `.frag` file, or to a folder with a `main.frag` (`Aurora/` and `Aurora/main.frag` are the same shader). What your README does not name is not listed, so unfinished work stays private. A link may also lead to a folder with no `main.frag` but a `README.md` of its own (`Patterns/` above), one level deep: the shaders that README lists are listed in its place, with the text of the link as their heading and whatever heading stands in either README ignored. Two shaders of one name in two folders are one id, so the first is listed and the other refused. A shader belongs with everything it reads: what it includes, its other passes, its pictures. A shader in a folder of its own can explain itself: its `README.md` (and `README.de.md` and so on) goes to the phone with it, with the pictures the text shows from inside that folder.

   To be found by what it is about, write a line of nothing but words with a `#` in a doc comment of the shader: `/// #water #night`. The search here and in the app finds it by them, common words in any of the app's languages. What the code itself says (touch, tilt, microphone, camera, …) you need not write.

   Code that others may include goes under the heading "Libraries", each a folder with at least one `.glsl` file: `- [noise](noise/) Smooth noise`. Somebody with the app adds it to a shader and later asks for a newer version; the number goes up by itself when you change its files. A `main.frag` in it is its demo: it is checked and drawn like a shader, its picture stands in the app's list, and the app runs it before somebody adds the library. It reads its own folder, so keep what it needs there. A library that uses another published one has a copy in its own `lib/` and says so in its `shader-project.json`: `{"libraries": {"hash": "bob/hash@2"}}`. A README that lists libraries and no shader is fine.

3. At GitHub, open the issue [Add your shaders](https://github.com/AntonPieper/shadereditor-community/issues/new?template=add.md), put your repository's address in, and send it:

   ```
   Add anna/shaders

   https://github.com/anna/shaders

   - [ ] Changed something? Tap this box. It is empty again when the answer below is new.
   ```

   A link can fill it in: `…/issues/new?title=Add%20anna%2Fshaders&body=` and the text. The repository must be your own, and the address may be that of a folder in it. Your name in our list is your account's; it is the first part of every id (`anna/Rain`). One repository for each account.

The list's bot has one comment under your issue. It says what is in the list and what to change, and is edited after every check. In your own text the bot only empties the box.

GitHub sends you a mail for the first comment, not when it is edited: look at the issue some minutes after your tap.

- **You changed something:** push it, then tap the box in your issue. Until then others see the version before. An edit of the issue's text checks again (the title alone does not).
- **Out:** close the issue. Reopen it, and you are back.

**Another host, or an organization:** open a pull request that adds one line to [`authors.md`](authors.md), `- [anna](https://codeberg.org/anna/shaders)`. The name is letters, digits and `-`, taken once. The address is that of the repository or of a folder in it, as the browser's address bar shows it (GitLab's `/-/tree/`, Forgejo's and Codeberg's `/src/branch/`), or any address `git clone` takes. Only https. Somebody looks at the pull request once. Its run shows what the build makes of your line. Changes of such a repository go online at the next build of the list.

## What is checked

For each shader, on the commit the build fetches: it compiles; it gives a picture (or, if the build cannot draw it in time, [you bring one](#a-shader-too-heavy-for-the-build)); it is no bigger than the app takes; it has a licence. Its groups are read from its code.

The build draws with the values of a phone held at rest, and, for a shader that reads a touch, with a finger that moves; the pictures are those of its third second, or of the last frame before that when it is slow to draw; a camera is a still picture with a face. It runs in headless Chrome without a GPU, with no network, an empty profile and no secrets. The only code of yours that runs is GLSL, in the browser; the repository is cloned shallow, without hooks, submodules or LFS, and only read.

## A shader too heavy for the build

The build has no graphics card, and a very large shader can take it longer than it may even when it runs well on a phone. Such a shader is taken with a picture of yours:

1. Give it a folder of its own with a `main.frag`.
2. Put a picture of it beside, as a screenshot from your phone: PNG, JPEG or WebP, both sides at least 144 pixels, upright. The middle of it is shown, cut to 270x600 and 144x144. With the rest of the shader it has to fit into 4 MiB.
3. Show it first in the folder's `README.md`:

   ```markdown
   # Cottage

   ![The house by the pond](picture.png)
   ```

Then push and tap the box. The build's own picture is used whenever it can make one, and your shader still has to compile there.

## What is refused

Each with a sentence that says what to change, in the build's log and, for a pull request, in its summary. One bad shader never stops the others, and one bad author never stops the others.

| refused | because |
| --- | --- |
| does not compile | with the line you wrote, through includes |
| a file, a directive or a setting the app does not take | the app's own loader reads your shader, so the sentence and the place are the ones the app shows |
| does not finish | its first frame takes more than 3 minutes (its programs are built for it), or its pictures more than a minute and a half after that, and you bring [no good picture](#a-shader-too-heavy-for-the-build); being slow is no reason ([BUILD.md](BUILD.md#what-is-not-measured)) |
| no licence | the nearest `LICENSE` file upwards from the shader's folder, to the top of the repository, counts; empty or missing is refused. A `THIRD-PARTY` or `NOTICE` file (any case, with or without `.md` or `.txt`) beside it, with the copyright notices MIT and others ask to travel with every copy, goes into the shader's ZIP with it |
| too big | the app's limits: 512 files read; 16 levels of includes, 20,000 includes and 16 MiB of source after the includes for each program; 512 draws of passes and 1,000,000 vertices a frame; a picture of as many pixels as 4096x4096, but an `.exr` of 64 MB once unpacked (2048x2048 pixels of four 32-bit floats); and a ZIP of 640 files. The site's own: the whole shader in 4 MiB, an `.exr` counted as the file is, packed |
| a name or a path the app would refuse | a character no folder holds, a name that starts with a dot (the app does not share it), two names that differ only by case or by how their letters are stored, a path that leaves the folder, an address or a drive letter, a name over 255 bytes |
| symbolic links | none is followed, anywhere |
| text that would break a reader | a name or sentence with `<` or `>`, control or direction characters, or too long (48 and 140 characters) |
| a library that others could not add | the app itself looks at it as when somebody adds it, so what is listed can be added. It needs a `.glsl` file directly in its folder. Its files, but for the demo `main.frag`, may name only files in the folder and libraries that its manifest names, and those have to be listed, not one of your own folders (`../glow`). With all it needs it may be 50 libraries and 16 MiB unpacked, and no two of them may have one name in `lib/`. One whose files include each other by its name (`<noise/...>`) can be needed under that name only |
| a library of the author `shadereditor` | the app brings the libraries of that name itself; take another author name |
| (not refused) older versions of a library that are together more than 8 MiB, zipped | the site keeps the newest of them that fit, for those who changed an older one and update; the build's report names the ones that go |
| more than 50 libraries | listed by one author: the first 50 are taken |
| more than 200 shaders | listed by one author |
| (not refused) what is left after 10 minutes of reading and drawing your shaders and then checking your libraries | it waits, keeping its last good version; tap the box in your issue and it goes on. The answer there names what nobody looked at yet; if that stays the same after a few taps, your files take too long to read: make them smaller, or fewer |

A shader is refused for what it does, never for a fault of the build: if drawing it fails for a reason that is not yours, its last good version stays and it is tried again when you tap the box. If a shader is refused in your new commit but was good before, its last good version stays listed until you fix it. If your repository is gone or your README lists nothing, the same holds for the whole author. Nothing is deleted that you did not remove.

## Likes and comments

They are at the author's repository: every shader's page leads there.

## How something is removed

- **A shader:** delete its line from your README, then tap the box in your issue.
- **Yourself:** close your issue. Without one, delete your line from `authors.md` (a pull request, or ask).
- **One shader of somebody else, or an offensive one:** every shader's page has "Report", which opens an issue here. When somebody who looks after this list labels it `hide`, that shader is taken off the site within minutes, with nobody having to look at anything else: it is on [`hidden.md`](hidden.md), and whatever its author pushes, it stays away, also under another name that git sees as a rename (the author's other shaders are untouched). Taking the label off brings it back as it was. Somebody who puts a hidden shader back under a name git does not see as a rename gets taken off the list.
- **Somebody else's whole work:** open an issue; the line in `authors.md` is removed (for an author who joined by an issue, closing the issue does that).

## More

To build the site on your own computer, run a list of your own, or see what a build costs and what it does not measure: [BUILD.md](BUILD.md). The files the build writes are described in [FORMAT.md](FORMAT.md).

## Licence

The build and the lists in this repository: MIT, see [LICENSE](LICENSE). Every shader keeps its author's licence, which is shown with it and travels in its ZIP.
