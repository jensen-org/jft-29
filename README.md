# jft-29

**Jensen file tree 29.** A small, event driven file tree for the web, with a Vue 3 component on top of a
framework agnostic core. The name is a nod to TF-29 from Deus Ex.

jft-29 started inside the [Jensen](https://github.com/jensen-org) code editor, where the explorer had to stay
correct while agents, formatters and git rewrote files underneath it. It is now its own library, built so that
anyone can drop a fast, accessible tree next to CodeMirror, Monaco or any other editor.

## Why another file tree

Most tree components render a nested structure from data you already hold. A file tree is different: the data
lives on disk, changes without asking, and is far larger than what is on screen. jft-29 is built around that.

- **It listens, it does not poll.** You hand it a provider that can list a folder and emit change events. The
  tree coalesces bursts, applies them once per frame, and ignores folders you never opened.
- **Created files just appear.** A file written by a script, an agent or an atomic save shows up without a manual
  refresh. A rename that only reports one path is resolved against the real file system.
- **It follows your editor.** Open a file anywhere and the tree expands its parent folders and selects the row,
  like Always Select Opened File in JetBrains or `explorer.autoReveal` in VS Code, without stealing focus.
- **Writes are optimistic and honest.** Create, rename, move and delete update the tree at once, then roll back
  and report a typed error if the provider fails. Nothing fails silently.
- **No dependencies.** The core has no runtime dependencies and knows nothing about your editor, your file system
  or your UI kit. Vue is the only peer, and only the `/vue` entry needs it.
- **Dynamic, not bloated.** Icons, languages, decorations, menus, settings and the edit input all come from the
  parent through props, slots and plugins. Anything you do not use costs nothing.

## Features

| Area | What you get |
|---|---|
| Loading | Lazy folders, one read per folder, refreshes that keep expansion, selection and focus |
| Events | Provider `watch`, VS Code style coalescing, per frame batching, held back while you type a name |
| Following | `reveal(path)`, `followActivePath`, `followMonaco`, `followActive` on the component |
| Writes | Create, rename, move, delete with rollback, cancel support and typed errors |
| Structure | Compact folders, file nesting hook, sort, filter, selection with ranges |
| Icons | Any VS Code file icon theme manifest, resolved the way VS Code resolves it, plus an opt in Material theme |
| Git | Per file status with a letter and tone, folders take the worst status below them, ignored rows dim or hide, all fed by your own source |
| Languages | Optional plugin that gives each file a VS Code language id from its name and extension |
| Accessibility | Roles, levels, set sizes, `aria-activedescendant`, full keyboard, reduced motion |
| Scale | A virtualized flat list, so thousands of rows stay smooth |
| Theming | CSS variables only, light and dark, no framework styles |

## Install

```sh
npm install @jensen-org/jft-29
```

`vue` 3.4 or newer is an optional peer dependency, needed only for `@jensen-org/jft-29/vue`.

| Entry | Contents |
|---|---|
| `@jensen-org/jft-29` | The core: `createTree`, the provider types, the icon resolver, a memory provider for tests |
| `@jensen-org/jft-29/vue` | The `FileTree` component |
| `@jensen-org/jft-29/editor` | `followActivePath` and `followMonaco`, with no editor import |
| `@jensen-org/jft-29/git` | `attachGit`, which keeps the tree's git status in sync with a source you provide |
| `@jensen-org/jft-29/languages` | The optional language plugin |
| `@jensen-org/jft-29/icons/material` | The optional Material icon theme and its svg files |
| `@jensen-org/jft-29/icons/symbols` | The optional Symbols icon theme, outline folders with small accents, and its svg files |
| `@jensen-org/jft-29/style.css` | The stylesheet for the component |

## Quick start

```vue
<script setup lang="ts">
import { FileTree } from "@jensen-org/jft-29/vue";
import "@jensen-org/jft-29/style.css";
import { languagePlugin } from "@jensen-org/jft-29/languages";

const provider = {
  readDir: (path) => api.list(path),
  watch: (emit) => api.onChange((events) => emit(events)),
  create: (parent, name, kind) => api.create(parent, name, kind),
  rename: (from, to) => api.rename(from, to),
  remove: (path) => api.remove(path),
};
</script>

<template>
  <FileTree
    :provider="provider"
    root="/project"
    :plugins="[languagePlugin()]"
    :active-path="activeFile"
    follow-active
    @open="({ path }) => editor.open(path)"
  />
</template>
```

Without Vue, use the core directly:

```ts
import { createTree } from "@jensen-org/jft-29";

const tree = createTree({ provider, root: "/project" });
tree.on("change", () => render(tree.rows()));
tree.on("error", (error) => report(error.code, error.path));
await tree.start();
await tree.reveal("/project/src/index.ts");
```

## The provider

The provider is the only thing that touches your file system. Paths are absolute and use `/`.

```ts
interface TreeProvider {
  readDir(path: string): Promise<{ name: string; kind: "file" | "dir" }[]>;
  watch?(emit: (batch: FsEvent[]) => void): { dispose(): void };
  create?(parent: string, name: string, kind: "file" | "dir"): Promise<void>;
  rename?(from: string, to: string): Promise<void>;
  move?(from: string, toDir: string): Promise<void>;
  remove?(path: string): Promise<void>;
}

type FsEvent =
  | { type: "add"; path: string; kind: "file" | "dir" }
  | { type: "change"; path: string }
  | { type: "delete"; path: string }
  | { type: "rename"; from: string; to: string; kind?: "file" | "dir" }
  | { type: "rescan"; path: string };
```

- A write the provider does not implement hides its UI and reports an `unsupported` error if called anyway.
- Throw `TreeCancel` from a write to roll back without an error, for example when the user declines a
  confirmation.
- Events are coalesced: a create followed by a delete cancels out, a delete followed by a create becomes a
  change, and deletes under a deleted folder are dropped. Events for folders that were never loaded are ignored.
- `watch` is subscribed before the first read, so no event is lost while the root loads.

## Following the editor

Pass `:active-path` and `follow-active` to the component, or use the helpers:

```ts
import { followActivePath, followMonaco } from "@jensen-org/jft-29/editor";

const stop = followActivePath(tree, (listener) => editorStore.subscribeActivePath(listener));
const stopMonaco = followMonaco(monacoEditor, tree);
```

`follow-active="focusNoScroll"` moves the selection without scrolling. A file opened from the tree itself is not
revealed a second time, and a path outside the root is ignored. The helpers describe an editor by its shape, so
there is no import of Monaco or CodeMirror. CodeMirror 6 has no notion of a document path, so give
`followActivePath` whatever path your app keeps for the open file.

## Icons

Pass any VS Code file icon theme manifest and a function that turns a definition id into a URL. The core never
injects markup and imports no icon pack.

```ts
<FileTree :icon-theme="manifest" :icon-url="(id) => `/icons/${id}.svg`" />
```

Resolution follows VS Code: file name, then the longest extension (`d.ts` before `ts`), then the language id, then
the default icon. Folders use their name and expansion state, and the root folder its own tables. A `light` or
`highContrast` block overrides the base theme one entry at a time, so every name it does not list keeps its base
icon. `icon-variant="light"` applies it. For full control, fill the `icon` slot.

### Bundled icon themes

Two optional entries carry an icon theme as data: `@jensen-org/jft-29/icons/material` (Material Icon Theme, colorful and
comprehensive) and `@jensen-org/jft-29/icons/symbols` (Symbols, minimal outline folders in a muted gray with a small
accent, about 210 icons). Pick one, the other costs nothing. Each entry carries the theme as data, with its svg files
shipped in the package under `dist/icons/material`. Nothing loads unless you import it, and each svg is requested
only when a row shows it.

```ts
import { symbolsIcons } from "@jensen-org/jft-29/icons/symbols";

const { iconTheme, iconUrl } = symbolsIcons(); // or materialIcons()
```

```vue
<FileTree :icon-theme="iconTheme" :icon-url="iconUrl" />
```

`symbolsIcons()` and `materialIcons()` find the svg files next to the module, which works with native ESM and dev servers. When a
bundler does not copy them, serve `node_modules/@jensen-org/jft-29/dist/icons/material` yourself, from your
public folder or a CDN, and pass its url: `symbolsIcons("/icons/symbols")`. The theme data and svg files are generated from
`material-icon-theme` and `vscode-symbols` (both MIT, each license shipped next to its svg files).

## Git

The core never runs git. The host says which paths changed and which are ignored, and the tree draws it.

```ts
import { attachGit } from "@jensen-org/jft-29/git";

const stop = attachGit(tree, {
  read: async () => [
    { path: "/project/src/a.ts", status: "modified", staged: true },
    { path: "/project/notes.md", status: "untracked" },
  ],
  watch: (onChange) => api.onGitChange(onChange),
});
```

- **Status** is `modified`, `added`, `deleted`, `renamed`, `untracked` or `conflicted`, with a `staged` flag.
  `tree.setGit(entries)` replaces the whole set, and the rows carry `status`, `staged`, `inherited` and `ignored`.
- **Folders** take the worst status below them, in the order conflicted, deleted, modified, added, renamed,
  untracked. A deleted file has no row but still tints its folder. Ignored files never count.
- **Ignored** comes from `readDir`: return `ignored: true` on an entry and everything under it is ignored too, the
  way git treats an ignored folder. Ignored rows are dimmed (`--jft-ignored-opacity`), or removed with
  `hideIgnored: true`, which `tree.configure` changes live. A revealed path stays visible.
- **Renames and moves** carry the status along. A rescan re-reads every open folder, so a changed `.gitignore`
  only needs the host to emit `{ type: "rescan", path: root }`.
- **`attachGit`** reads once, then again after the source calls `onChange`, after the watcher applies file events
  and after the tree itself creates, renames, moves or deletes. Refreshes are debounced (`debounce`, default 150 ms),
  never overlap, and a failed read is emitted as a `TreeError` with the code `git`.
- **Badges** are the VS Code letters M, A, D, R, U and C. The `badge` slot receives `status` and `staged`, so
  you can attach a tooltip.

## Languages

```ts
import { languagePlugin } from "@jensen-org/jft-29/languages";

createTree({ provider, root, plugins: [languagePlugin({ extensions: { foo: "foolang" } })] });
```

Files get a VS Code language id, and the `open` event carries it, so an editor can pick a mode with no lookup of
its own. Nothing is loaded unless you import it.

The table is generated from GitHub Linguist data (`linguist-languages`), not written by hand. Where Linguist lists
several languages for one extension, the generator ranks them (primary extension, then type, then Linguist id)
and a short list in `scripts/language-rules.mjs` settles the ones that matter, such as `.ts`, `.md` and `.h`.
That file also holds the few Linguist names whose VS Code id differs, like `Shell` to `shellscript`. Use the
plugin's `extensions` and `fileNames` options for anything project specific.

## Component reference

**Props:** `tree`, `provider`, `root`, `iconTheme`, `iconUrl`, `iconVariant`, `decorations`, `problems`, `showProblems`, `filter`, `sort`,
`nest`, `plugins`, `compactFolders`, `multiSelect`, `readOnly`, `followActive`, `activePath`, `actions`, `rowActions`,
`menu`, `folderIcons`, `rowHeight`, `indent` (4 px a level), `indentGuides` (a line down each open folder, coloured by `--jft-guide`), `label`.

**Events:** `open`, `select`, `contextmenu`, `error`, `dragstart`, `drop`, `created`, `renamed`, `moved`,
`removed`, `deleteRequest`, `changed`.

**Slots:** `toolbar`, `leading`, `icon`, `label`, `badge`, `row`, `edit-input`, `empty`, `error`.

**Exposed:** `tree`, `scrollToPath`, `focus`.

`problems` takes either a `Map<path, { errors, warnings }>` or a `Problems` source. `Problems` is the language server side: call `problems.publish(serverId, params)` with the params of every `textDocument/publishDiagnostics` notification and `problems.clear(serverId)` when a server stops, and the tree follows live. It keeps one answer per server and file (a new publish replaces the old one, an empty list clears it), adds the servers up, treats a missing severity as an error like VS Code does, and ignores URIs that are not `file:`. Pass `toPath` to map other schemes. Nothing in the tree talks to a server, so the same source works for any editor. A file with errors takes the `error` tone and a file with only warnings the `warning` tone, with a "2 errors" style hint on the `badge` slot, and every folder above it takes the strongest tone below it. `showProblems` (default `true`) turns the tint off without clearing the map, so a host setting can hide it. A decoration on the same path wins over a problem.

`decorations` is a `Map<path, { badge, tone, hint }>`, for problems or anything else that is not git. A decoration with a `tone` tints every folder above it in the strongest tone below it (`error` beats git
statuses, which beat `info`) unless `propagate` is `false`, and a decoration wins over a git badge on the same path.
There are no dots: the colored name is the signal. Folders draw no icon unless `folderIcons` is set. The status
letter sits in one fixed column at the right edge, and the `row` slot is laid out just left of it, so host columns
line up from row to row. The library sets no native `title` attributes except on `rowActions`, so you attach tooltips from
the `badge` slot. `contextmenu` hands you the event and the selected paths, and you render the menu. Deleting is a
request: confirm it, then call `tree.remove(path)`. The toolbar renders only when you pass `actions`, `menu` or a
`toolbar` slot, and there is no built in title.

`rowActions` is a list of `{ id, label, icon, run(node), when?(node), danger? }`. They are plain icon buttons, hidden
at rest. On hover the status letter slides left to make room for them (`--jft-actions-width`, `--jft-slide`).

`readOnly` (also `createTree({ readOnly })` and `tree.configure({ readOnly })`) turns the tree into a viewer:
create, rename, move and delete are refused with a `TreeError` (`unsupported`, "this tree is read only"), F2 and
Delete do nothing, rows are not draggable, drops are ignored, `rowActions` are not drawn and the tree label gets
"(read only)". Selection, keyboard navigation, expand and `open` still work.

Theme with CSS variables: `--jft-fg`, `--jft-fg-muted`, `--jft-hover`, `--jft-selected`, `--jft-focus`,
`--jft-border`, `--jft-font`, `--jft-status-width` and the `--jft-tone-*` set (including `--jft-tone-error`).

Light and dark colors follow the CSS `color-scheme` of the page, through `light-dark()`, not the operating system
preference. Set `color-scheme: light dark` on `:root` to follow the system, or `light` or `dark` on any parent to
force one. A host that paints its own background should declare the scheme it paints.

## Keyboard

| Key | Action |
|---|---|
| Up, Down, Home, End | Move focus, selection follows, Shift extends a range |
| Right, Left | Open or close a folder, step into or out of it |
| Enter, Space | Open a file, toggle a folder, toggle selection in multi select |
| F2 | Rename |
| Delete | Ask to delete |
| `*` | Open all sibling folders |
| Letters | Jump to the next name that starts with what you typed |

## Not included

Icon packs other than Material, a problems source, a context menu, search, multi root workspaces and variable row
heights. The package never reads git or parses a `.gitignore`: your host already knows both, and it hands the answers over. They are inputs or events, so you stay in control.

## Develop

```sh
bun install
bun run dev      # playground: open a real folder, switch icon packs
bun run check    # typecheck, lint, test, generated data, build, dependency guard, package lint
bun run gen      # regenerate the language table and the Material theme
```

The language table and the Material theme are generated from pinned dev dependencies (`linguist-languages`,
`material-icon-theme`, `vscode-symbols`). Bump one on purpose, run `bun run gen`, and commit the regenerated files, because
`bun run gen:check` fails when they are stale.

`develop` is the working branch. Changes reach `main` by pull request, and a pull request needs green checks (the
full check, CodeQL, the dependency audit, dependency review and the workflow audit) plus a code owner approval
of its `approve` job. A release is a `v*` tag on a commit that is already on `main`. The publish job refuses any
other tag, waits for approval of the `release` environment, runs the full check, and publishes to npm through
trusted publishing with provenance, with no token stored in the repository.

`bun install` points git at `.githooks`: `commit-msg` enforces Conventional Commits, `pre-commit` runs Biome on
staged files, the typecheck, the generated data check and the dependency guard, and `pre-push` runs the full
check and refuses a push to `main`. `bun run review` lists what to review with `ocr` in delegate mode. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

MIT, see [LICENSE](LICENSE).
