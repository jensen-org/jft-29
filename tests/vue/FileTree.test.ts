// @vitest-environment happy-dom
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { createMemoryProvider } from "../../src/core/memory";
import { createTree } from "../../src/core/model";
import { Problems } from "../../src/core/problems";
import { FileTree } from "../../src/vue";

const FILES = ["/p/src/a.ts", "/p/src/deep/er/b.ts", "/p/README.md", "/p/docs/"];

async function mounted(extra: Record<string, unknown> = {}) {
  const provider = createMemoryProvider(FILES, "/p");
  const tree = createTree({ provider, root: "/p", schedule: (run) => run() });
  await tree.start();
  const wrapper = mount(FileTree, {
    props: { tree, ...extra },
    attachTo: document.body,
  });
  await flushPromises();
  return { provider, tree, wrapper };
}

function fire(target: Element, type: string, transfer: object): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: transfer });
  target.dispatchEvent(event);
}

const rowNames = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll('[role="treeitem"]').map((row) => row.find(".jft-label").text());

describe("<FileTree>", () => {
  it("renders an ARIA tree with levels, set sizes and positions", async () => {
    const { wrapper } = await mounted();
    expect(wrapper.find('[role="tree"]').exists()).toBe(true);
    expect(rowNames(wrapper)).toEqual(["docs", "src", "README.md"]);
    const src = wrapper.findAll('[role="treeitem"]')[1];
    expect(src?.attributes()).toMatchObject({
      "aria-level": "1",
      "aria-setsize": "3",
      "aria-posinset": "2",
      "aria-expanded": "false",
    });
    const file = wrapper.findAll('[role="treeitem"]')[2];
    expect(file?.attributes("aria-expanded")).toBeUndefined();
  });

  it("draws indent guides only when asked, one level per row depth", async () => {
    const { wrapper, tree } = await mounted({ indentGuides: true });
    await tree.expand("/p/src");
    await flushPromises();
    expect(wrapper.find("[data-indent-guides]").exists()).toBe(true);
    const nested = wrapper.find('[data-path="/p/src/a.ts"]').element as HTMLElement;
    expect(nested.style.getPropertyValue("--jft-depth")).toBe("1");
    const plain = await mounted();
    expect(plain.wrapper.find("[data-indent-guides]").exists()).toBe(false);
  });

  it("renders no title and no toolbar unless the parent supplies one", async () => {
    const { wrapper } = await mounted();
    expect(wrapper.find(".jft-toolbar").exists()).toBe(false);
    expect(wrapper.find("[title]").exists()).toBe(false);
  });

  it("expands a folder on click and emits open for a file", async () => {
    const { wrapper } = await mounted();
    await wrapper.findAll('[role="treeitem"]')[1]?.trigger("click");
    await flushPromises();
    expect(rowNames(wrapper)).toEqual(["docs", "src", "deep", "a.ts", "README.md"]);
    await wrapper.findAll('[role="treeitem"]')[3]?.trigger("click");
    expect(wrapper.emitted("open")?.[0]).toEqual([{ path: "/p/src/a.ts", preview: true }]);
  });

  it("moves with the keyboard and points aria-activedescendant at the focused row", async () => {
    const { wrapper } = await mounted();
    const body = wrapper.find('[role="tree"]');
    await body.trigger("keydown", { key: "ArrowDown" });
    await body.trigger("keydown", { key: "ArrowDown" });
    const rows = wrapper.findAll('[role="treeitem"]');
    expect(body.attributes("aria-activedescendant")).toBe(rows[1]?.attributes("id"));
    expect(rows[1]?.attributes("aria-selected")).toBe("true");
  });

  it("reveals a nested file and keeps its row rendered", async () => {
    const { wrapper, tree } = await mounted();
    await tree.reveal("/p/src/deep/er/b.ts");
    await flushPromises();
    expect(rowNames(wrapper)).toContain("b.ts");
    const row = wrapper.find('[data-path="/p/src/deep/er/b.ts"]');
    expect(row.attributes("aria-selected")).toBe("true");
    expect(row.attributes("aria-level")).toBe("4");
  });

  it("follows the active path without being asked twice", async () => {
    const { wrapper, tree } = await mounted({ followActive: true, activePath: null });
    await wrapper.setProps({ activePath: "/p/src/a.ts" });
    await flushPromises();
    expect(tree.isExpanded("/p/src")).toBe(true);
    expect(tree.selection()).toEqual(["/p/src/a.ts"]);
  });

  it("only renders the rows in the window of a long list", async () => {
    const many = Array.from({ length: 500 }, (_, i) => `/p/f${String(i).padStart(3, "0")}.ts`);
    const provider = createMemoryProvider(many, "/p");
    const tree = createTree({ provider, root: "/p" });
    await tree.start();
    const wrapper = mount(FileTree, { props: { tree }, attachTo: document.body });
    await flushPromises();
    const rendered = wrapper.findAll('[role="treeitem"]').length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(100);
    expect(wrapper.find(".jft-sizer").attributes("style")).toContain("height: 12000px");
  });

  it("creates a file through the inline box and shows it", async () => {
    const { wrapper, tree, provider } = await mounted();
    await tree.startCreate("/p", "file");
    await flushPromises();
    const input = wrapper.find("input.jft-edit");
    expect(input.exists()).toBe(true);
    await input.setValue("fresh.ts");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(provider.exists("/p/fresh.ts")).toBe(true);
    expect(rowNames(wrapper)).toContain("fresh.ts");
    expect(wrapper.find("input.jft-edit").exists()).toBe(false);
  });

  it("renames inline and reports a clash as an error event", async () => {
    const { wrapper, tree } = await mounted();
    const errors: string[] = [];
    tree.on("error", (error) => errors.push(error.code));
    tree.startRename("/p/README.md");
    await flushPromises();
    const input = wrapper.find("input.jft-edit");
    await input.setValue("docs");
    await input.trigger("keydown", { key: "Enter" });
    await flushPromises();
    expect(errors).toEqual(["exists"]);
  });

  it("draws decorations and tints ancestor folders without a dot", async () => {
    const decorations = new Map([
      ["/p/src/a.ts", { badge: "M", tone: "modified", hint: "Modified" }],
    ]);
    const { wrapper, tree } = await mounted({ decorations });
    expect(wrapper.find('[data-path="/p/src"]').attributes("data-tone")).toBe("modified");
    expect(wrapper.find(".jft-dot").exists()).toBe(false);
    await tree.reveal("/p/src/a.ts");
    await flushPromises();
    const badge = wrapper.find('[data-path="/p/src/a.ts"] .jft-badge');
    expect(badge.text()).toBe("M");
    expect(badge.attributes("aria-label")).toBe("Modified");
  });

  it("renders a leading slot before the twist on every row", async () => {
    const { wrapper } = await mounted({});
    const withSlot = mount(FileTree, {
      props: { tree: wrapper.vm.tree as never },
      slots: { leading: '<i class="lead" />' },
      attachTo: document.body,
    });
    await flushPromises();
    expect(withSlot.findAll(".lead")).toHaveLength(3);
  });

  it("resolves icons from a manifest through the host url function", async () => {
    const { wrapper } = await mounted({
      iconTheme: { file: "file", folder: "folder", fileExtensions: { md: "markdown" } },
      iconUrl: (id: string) => `/icons/${id}.svg`,
    });
    expect(wrapper.find('[data-path="/p/README.md"] img').attributes("src")).toBe(
      "/icons/markdown.svg",
    );
    expect(wrapper.find('[data-path="/p/docs"] .jft-icon').exists()).toBe(false);
  });

  it("draws folder icons only when asked", async () => {
    const { wrapper } = await mounted({
      iconTheme: { file: "file", folder: "folder", fileExtensions: {} },
      iconUrl: (id: string) => `/icons/${id}.svg`,
      folderIcons: true,
    });
    expect(wrapper.find('[data-path="/p/docs"] img').attributes("src")).toBe("/icons/folder.svg");
  });

  it("tints a folder with the strongest tone of the decorations below it", async () => {
    const decorations = new Map([
      ["/p/src/a.ts", { tone: "modified" }],
      ["/p/src/deep/er/b.ts", { tone: "error" }],
    ]);
    const { wrapper, tree } = await mounted({ decorations });
    await tree.reveal("/p/src/deep/er/b.ts");
    await flushPromises();
    for (const path of ["/p/src", "/p/src/deep", "/p/src/deep/er"]) {
      expect(wrapper.find(`[data-path="${path}"]`).attributes("data-tone")).toBe("error");
    }
    expect(wrapper.find('[data-path="/p/src/a.ts"]').attributes("data-tone")).toBe("modified");
  });

  it("tints files and their folders from problem counts, errors over warnings", async () => {
    const problems = new Map([
      ["/p/src/a.ts", { errors: 0, warnings: 2 }],
      ["/p/src/deep/er/b.ts", { errors: 1, warnings: 3 }],
    ]);
    const { wrapper, tree } = await mounted({ problems });
    await tree.reveal("/p/src/deep/er/b.ts");
    await flushPromises();
    expect(wrapper.find('[data-path="/p/src/deep/er/b.ts"]').attributes("data-tone")).toBe("error");
    expect(wrapper.find('[data-path="/p/src/a.ts"]').attributes("data-tone")).toBe("warning");
    expect(wrapper.find('[data-path="/p/src"]').attributes("data-tone")).toBe("error");
  });

  it("follows a Problems source live as diagnostics are published", async () => {
    const problems = new Problems();
    const { wrapper } = await mounted({ problems });
    expect(wrapper.find('[data-path="/p/src"]').attributes("data-tone")).toBeUndefined();
    problems.publish("ra", { uri: "file:///p/src/a.ts", diagnostics: [{ severity: 1 }] });
    await flushPromises();
    expect(wrapper.find('[data-path="/p/src"]').attributes("data-tone")).toBe("error");
    problems.publish("ra", { uri: "file:///p/src/a.ts", diagnostics: [] });
    await flushPromises();
    expect(wrapper.find('[data-path="/p/src"]').attributes("data-tone")).toBeUndefined();
  });

  it("draws no problem tone when showProblems is false", async () => {
    const problems = new Map([["/p/src/a.ts", { errors: 1, warnings: 0 }]]);
    const { wrapper } = await mounted({ problems, showProblems: false });
    expect(wrapper.find('[data-path="/p/src"]').attributes("data-tone")).toBeUndefined();
  });

  it("lets an explicit decoration win over a problem on the same path", async () => {
    const problems = new Map([["/p/src/a.ts", { errors: 1, warnings: 0 }]]);
    const decorations = new Map([["/p/src/a.ts", { tone: "modified" }]]);
    const { wrapper, tree } = await mounted({ problems, decorations });
    await tree.reveal("/p/src/a.ts");
    await flushPromises();
    expect(wrapper.find('[data-path="/p/src/a.ts"]').attributes("data-tone")).toBe("modified");
  });

  it("indents each level by the indent prop", async () => {
    const { wrapper, tree } = await mounted({ indent: 8 });
    await tree.reveal("/p/src/a.ts");
    await flushPromises();
    const padding = (path: string) =>
      (wrapper.find(`[data-path="${path}"]`).element as HTMLElement).style.paddingLeft;
    expect(padding("/p/src")).toBe("4px");
    expect(padding("/p/src/a.ts")).toBe("12px");
  });

  it("reserves one status column on every row so letters share a right edge", async () => {
    const { wrapper } = await mounted();
    const rows = wrapper.findAll('[role="treeitem"]');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.find(".jft-status").exists()).toBe(true);
  });

  it("runs a row action on the row's node without toggling or opening it", async () => {
    const run: string[] = [];
    const { wrapper } = await mounted({
      rowActions: [
        {
          id: "rename",
          label: "Rename",
          icon: { render: () => null },
          run: (n: { path: string }) => run.push(n.path),
        },
        {
          id: "gone",
          label: "Hidden",
          icon: { render: () => null },
          run: () => {},
          when: () => false,
        },
      ],
    });
    const row = wrapper.find('[data-path="/p/src"]');
    expect(row.findAll(".jft-row-action")).toHaveLength(1);
    await row.find(".jft-row-action").trigger("click");
    expect(run).toEqual(["/p/src"]);
    expect(row.attributes("aria-expanded")).toBe("false");
    expect(wrapper.emitted("open")).toBeUndefined();
  });

  it("offers a read only mode: no actions, no dragging, no drops, no edits", async () => {
    const provider = createMemoryProvider(FILES, "/p");
    const tree = createTree({ provider, root: "/p", readOnly: true, schedule: (run) => run() });
    await tree.start();
    const wrapper = mount(FileTree, {
      props: {
        tree,
        rowActions: [{ id: "x", label: "X", icon: { render: () => null }, run: () => {} }],
      },
      attachTo: document.body,
    });
    await flushPromises();
    expect(wrapper.find('[role="tree"]').attributes("aria-label")).toBe("Files (read only)");
    expect(wrapper.find(".jft-row-action").exists()).toBe(false);
    const row = wrapper.find('[data-path="/p/README.md"]');
    expect(row.attributes("draggable")).toBe("false");
    const transfer = { types: ["application/x-jft-paths"], setData: () => {}, dropEffect: "" };
    fire(row.element, "dragstart", transfer);
    fire(wrapper.find('[data-path="/p/docs"]').element, "drop", transfer);
    await flushPromises();
    expect(wrapper.emitted("dragstart")).toBeUndefined();
    expect(wrapper.emitted("drop")).toBeUndefined();
    await row.trigger("click");
    expect(wrapper.emitted("open")?.[0]).toEqual([{ path: "/p/README.md", preview: true }]);
  });

  it("builds its own tree from provider and root", async () => {
    const provider = createMemoryProvider(FILES, "/p");
    const wrapper = mount(FileTree, { props: { provider, root: "/p" }, attachTo: document.body });
    await flushPromises();
    expect(rowNames(wrapper)).toEqual(["docs", "src", "README.md"]);
  });

  it("emits a contextmenu payload and lets the host own the menu", async () => {
    const { wrapper } = await mounted();
    await wrapper.find('[data-path="/p/README.md"]').trigger("contextmenu");
    const payload = wrapper.emitted("contextmenu")?.[0]?.[0] as { path: string; paths: string[] };
    expect(payload.path).toBe("/p/README.md");
    expect(payload.paths).toEqual(["/p/README.md"]);
  });

  it("renders the toolbar and settings menu from props", async () => {
    let ran = 0;
    const { wrapper } = await mounted({
      actions: [{ id: "new", label: "New file", run: () => (ran += 1) }],
      menu: [{ id: "hidden", label: "Show hidden", checked: true, run: () => (ran += 10) }],
    });
    await wrapper.find('button[aria-label="New file"]').trigger("click");
    await wrapper.find('button[aria-haspopup="menu"]').trigger("click");
    const item = wrapper.find('[role="menuitemcheckbox"]');
    expect(item.attributes("aria-checked")).toBe("true");
    await item.trigger("click");
    expect(ran).toBe(11);
    expect(wrapper.find('[role="menu"]').exists()).toBe(false);
  });

  it("moves a dragged file into a folder and refuses a folder into itself", async () => {
    const { wrapper, tree, provider } = await mounted();
    const store: Record<string, string> = {};
    const transfer = {
      types: [] as string[],
      effectAllowed: "",
      dropEffect: "",
      setData(type: string, value: string) {
        store[type] = value;
        this.types.push(type);
      },
      getData: (type: string) => store[type] ?? "",
    };
    fire(wrapper.find('[data-path="/p/README.md"]').element, "dragstart", transfer);
    fire(wrapper.find('[data-path="/p/docs"]').element, "dragover", transfer);
    fire(wrapper.find('[data-path="/p/docs"]').element, "drop", transfer);
    await flushPromises();
    expect(provider.exists("/p/docs/README.md")).toBe(true);
    expect(tree.get("/p/README.md")).toBeUndefined();

    const errors: string[] = [];
    tree.on("error", (error) => errors.push(error.code));
    fire(wrapper.find('[data-path="/p/docs"]').element, "dragstart", transfer);
    fire(wrapper.find('[data-path="/p/docs"]').element, "drop", transfer);
    await flushPromises();
    expect(errors).toEqual([]);
    expect(tree.get("/p/docs")).toBeDefined();
  });

  it("lets the host render the rename input through the edit slot", async () => {
    const provider = createMemoryProvider(FILES, "/p");
    const tree = createTree({ provider, root: "/p", schedule: (run) => run() });
    await tree.start();
    const wrapper = mount(FileTree, {
      props: { tree },
      slots: {
        "edit-input": `<template #edit-input="{ value, renaming }"><b class="host-input">{{ renaming }}:{{ value }}</b></template>`,
      },
      attachTo: document.body,
    });
    await flushPromises();
    tree.startRename("/p/README.md");
    await flushPromises();
    expect(wrapper.find(".host-input").text()).toBe("true:README.md");
    expect(wrapper.find("input.jft-edit").exists()).toBe(false);
  });
});

describe("git status", () => {
  async function withGit(
    entries: Parameters<ReturnType<typeof createTree>["setGit"]>[0],
    ignored: string[] = [],
  ) {
    const provider = createMemoryProvider(FILES, "/p");
    const read = provider.readDir.bind(provider);
    provider.readDir = async (path) =>
      (await read(path)).map((entry) =>
        ignored.includes(`${path}/${entry.name}`) ? { ...entry, ignored: true } : entry,
      );
    const tree = createTree({ provider, root: "/p", schedule: (run) => run() });
    await tree.start();
    await tree.expand("/p/src");
    tree.setGit(entries);
    const wrapper = mount(FileTree, { props: { tree }, attachTo: document.body });
    await flushPromises();
    return { tree, wrapper };
  }

  it("draws the status letter and tone on a row", async () => {
    const { wrapper } = await withGit([
      { path: "/p/src/a.ts", status: "modified" },
      { path: "/p/README.md", status: "untracked" },
      { path: "/p/docs/x.md", status: "conflicted" },
    ]);
    const row = wrapper.find('[data-path="/p/src/a.ts"]');
    expect(row.find(".jft-badge").text()).toBe("M");
    expect(row.attributes("data-tone")).toBe("modified");
    expect(wrapper.find('[data-path="/p/README.md"] .jft-badge').text()).toBe("U");
  });

  it("marks a staged row", async () => {
    const { wrapper } = await withGit([{ path: "/p/src/a.ts", status: "added", staged: true }]);
    expect(wrapper.find('[data-path="/p/src/a.ts"]').attributes("data-staged")).toBe("true");
  });

  it("tints a folder with the worst status below it and draws no dot", async () => {
    const { wrapper } = await withGit([{ path: "/p/src/a.ts", status: "conflicted" }]);
    const folder = wrapper.find('[data-path="/p/src"]');
    expect(folder.attributes("data-tone")).toBe("conflicted");
    expect(folder.find(".jft-dot").exists()).toBe(false);
    expect(folder.find(".jft-badge").exists()).toBe(false);
  });

  it("dims ignored rows and gives them no badge", async () => {
    const { wrapper } = await withGit([], ["/p/docs"]);
    const row = wrapper.find('[data-path="/p/docs"]');
    expect(row.attributes("data-ignored")).toBe("true");
    expect(row.attributes("data-tone")).toBe("ignored");
    expect(row.find(".jft-badge").exists()).toBe(false);
    expect(wrapper.find('[data-path="/p/src"]').attributes("data-ignored")).toBeUndefined();
  });

  it("lets a decoration override the git badge", async () => {
    const provider = createMemoryProvider(FILES, "/p");
    const tree = createTree({ provider, root: "/p", schedule: (run) => run() });
    await tree.start();
    tree.setGit([{ path: "/p/README.md", status: "modified" }]);
    const decorations = new Map([["/p/README.md", { badge: "!", tone: "removed" }]]);
    const wrapper = mount(FileTree, { props: { tree, decorations }, attachTo: document.body });
    await flushPromises();
    const row = wrapper.find('[data-path="/p/README.md"]');
    expect(row.find(".jft-badge").text()).toBe("!");
    expect(row.attributes("data-tone")).toBe("removed");
  });

  it("passes the status to the badge slot", async () => {
    const provider = createMemoryProvider(FILES, "/p");
    const tree = createTree({ provider, root: "/p", schedule: (run) => run() });
    await tree.start();
    tree.setGit([{ path: "/p/README.md", status: "added" }]);
    const wrapper = mount(FileTree, {
      props: { tree },
      slots: { badge: '<template #badge="{ status }"><i class="mine">{{ status }}</i></template>' },
      attachTo: document.body,
    });
    await flushPromises();
    expect(wrapper.find('[data-path="/p/README.md"] .mine').text()).toBe("added");
  });
});

describe("<FileTree> at scale", () => {
  it("renders a window of a hundred thousand rows, not all of them", async () => {
    const entries = Array.from({ length: 100_000 }, (_, i) => ({
      name: `f-${String(i).padStart(6, "0")}.ts`,
      kind: "file" as const,
    }));
    const tree = createTree({
      provider: { readDir: async () => entries },
      root: "/p",
      schedule: (run) => run(),
    });
    await tree.start();
    const wrapper = mount(FileTree, { props: { tree }, attachTo: document.body });
    await flushPromises();
    expect(wrapper.findAll('[role="treeitem"]').length).toBeLessThan(120);
    expect(wrapper.find(".jft-sizer").attributes("style")).toContain("height: 2400000px");
    tree.focus("/p/f-099999.ts");
    await flushPromises();
    expect(wrapper.find('[data-path="/p/f-099999.ts"]').exists()).toBe(true);
    expect(wrapper.findAll('[role="treeitem"]').length).toBeLessThan(120);
  }, 30_000);
});

describe("<FileTree> default indent", () => {
  it("steps a nested row in by 4 px", async () => {
    const { wrapper, tree } = await mounted();
    await tree.reveal("/p/src/a.ts");
    await flushPromises();
    const padding = (path: string) =>
      (wrapper.find(`[data-path="${path}"]`).element as HTMLElement).style.paddingLeft;
    expect(padding("/p/src/a.ts")).toBe("8px");
  });
});
