import { createRequire } from "node:module"
import { resolve } from "node:path"
import vm from "node:vm"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  forwardShortcuts,
  injectShortcutForwarder,
  isMacPlatform,
  isShortcutAction,
  matchShortcut,
  matchShortcutIn,
  SHORTCUTS,
  type ShortcutKeyEvent,
  shortcutAriaKeys,
  shortcutForwarderScript,
  shortcutLabel,
} from "@/shortcuts"

const keyEvent = (overrides: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
  code: "KeyH",
  altKey: true,
  shiftKey: true,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  isComposing: false,
  ...overrides,
})

describe("matchShortcut", () => {
  it("returns toggleVisibility for Alt+Shift+H", () => {
    expect(matchShortcut(keyEvent({ code: "KeyH" }))).toBe("toggleVisibility")
  })

  it("returns toggleFit for Alt+Shift+F", () => {
    expect(matchShortcut(keyEvent({ code: "KeyF" }))).toBe("toggleFit")
  })

  it.each([
    ["Alt is missing", { altKey: false }],
    ["Shift is missing", { shiftKey: false }],
    ["Ctrl is also held", { ctrlKey: true }],
    ["Meta is also held", { metaKey: true }],
    ["the key is not registered", { code: "KeyG" }],
    ["the key is auto-repeating", { repeat: true }],
    ["an IME composition is active", { isComposing: true }],
  ])("returns null when %s", (_, overrides) => {
    expect(matchShortcut(keyEvent(overrides))).toBeNull()
  })
})

describe("isShortcutAction", () => {
  it.each(["toggleVisibility", "toggleFit"])("accepts %s", (value) => {
    expect(isShortcutAction(value)).toBe(true)
  })

  it.each(["deleteLayer", undefined])("rejects %s", (value) => {
    expect(isShortcutAction(value)).toBe(false)
  })
})

describe("shortcut labels", () => {
  it("uses symbols on Mac", () => {
    expect(shortcutLabel("toggleFit", true)).toBe("⌥⇧F")
  })

  it("spells out modifiers on other platforms", () => {
    expect(shortcutLabel("toggleFit", false)).toBe("Alt+Shift+F")
  })

  it("always spells out modifiers for aria-keyshortcuts", () => {
    expect(shortcutAriaKeys("toggleVisibility")).toBe("Alt+Shift+H")
  })
})

describe("isMacPlatform", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    ["MacIntel", true],
    ["Win32", false],
  ])("returns the platform check for navigator.platform %s", (platform, expected) => {
    vi.stubGlobal("navigator", { platform })
    expect(isMacPlatform()).toBe(expected)
  })

  it.each([
    ["macOS", true],
    ["Windows", false],
  ])("returns the platform check for navigator.userAgentData.platform %s", (platform, expected) => {
    vi.stubGlobal("navigator", { userAgentData: { platform } })
    expect(isMacPlatform()).toBe(expected)
  })

  it("prefers navigator.userAgentData.platform over navigator.platform", () => {
    vi.stubGlobal("navigator", { userAgentData: { platform: "Windows" }, platform: "MacIntel" })
    expect(isMacPlatform()).toBe(false)
  })
})

describe("matchShortcutIn", () => {
  it("matches only against the shortcut table it is given", () => {
    const table = [{ code: "KeyF", action: "toggleVisibility" }] as unknown as typeof SHORTCUTS
    expect(matchShortcutIn(table, keyEvent({ code: "KeyF" }))).toBe("toggleVisibility")
    expect(matchShortcutIn(table, keyEvent({ code: "KeyH" }))).toBeNull()
  })
})

describe("injectShortcutForwarder", () => {
  const script = "window.marker = 1"
  const tag = `<script>${script}</script>`

  it.each([
    ["right after a DOCTYPE", "<!DOCTYPE html><h1>x</h1>", `<!DOCTYPE html>${tag}<h1>x</h1>`],
    [
      "after a lowercase DOCTYPE with leading whitespace",
      "  <!doctype html><h1>x</h1>",
      `  <!doctype html>${tag}<h1>x</h1>`,
    ],
    ["at the start when there is no DOCTYPE", "<h1>x</h1>", `${tag}<h1>x</h1>`],
  ])("places the script %s", (_name, html, expected) => {
    expect(injectShortcutForwarder(html, script)).toBe(expected)
  })

  it.each(["</script>", "</ScRiPt >"])("keeps a script containing %s as one script element", (closing) => {
    const injected = injectShortcutForwarder("<h1>x</h1>", `const s = "${closing}<b>"`)
    const parsed = new DOMParser().parseFromString(injected, "text/html")
    expect(parsed.querySelectorAll("script")).toHaveLength(1)
    expect(parsed.querySelector("script")?.textContent).toBe(`const s = "<\\/${closing.slice(2)}<b>"`)
    expect(parsed.querySelector("b")).toBeNull()
  })
})

describe("forwardShortcuts", () => {
  const TYPE = "TEST_SHORTCUT"
  const registered: [string, EventListener, AddEventListenerOptions][] = []

  afterEach(() => {
    vi.restoreAllMocks()
    for (const [type, listener, options] of registered.splice(0)) window.removeEventListener(type, listener, options)
  })

  function setup(trusted: (event: KeyboardEvent) => boolean = () => true) {
    const post = vi.fn()
    const add = window.addEventListener.bind(window)
    vi.spyOn(window, "addEventListener").mockImplementation(((
      type: string,
      listener: EventListener,
      options: AddEventListenerOptions,
    ) => {
      registered.push([type, listener, options])
      add(type, listener, options)
    }) as typeof window.addEventListener)
    forwardShortcuts(TYPE, SHORTCUTS, matchShortcutIn, window, post, trusted)
    const later = vi.fn()
    window.addEventListener("keydown", later, { capture: true })
    registered.push(["keydown", later, { capture: true }])
    return { post, later }
  }

  function press(init: KeyboardEventInit) {
    const event = new KeyboardEvent("keydown", {
      altKey: true,
      shiftKey: true,
      cancelable: true,
      bubbles: true,
      ...init,
    })
    window.dispatchEvent(event)
    return event
  }

  it("posts the matched action with the given message type", () => {
    const { post } = setup()
    press({ code: "KeyF" })
    expect(post).toHaveBeenCalledExactlyOnceWith({ type: TYPE, action: "toggleFit" })
  })

  it("consumes a matched key so later capture listeners never see it", () => {
    const { later } = setup()
    const event = press({ code: "KeyH" })
    expect(event.defaultPrevented).toBe(true)
    expect(later).not.toHaveBeenCalled()
  })

  it("posts nothing and leaves the event alone for an unmatched key", () => {
    const { post, later } = setup()
    const event = press({ code: "KeyZ" })
    expect(post).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
    expect(later).toHaveBeenCalledTimes(1)
  })

  it("ignores untrusted events", () => {
    const { post, later } = setup(() => false)
    const event = press({ code: "KeyH" })
    expect(post).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
    expect(later).toHaveBeenCalledTimes(1)
  })
})

describe("shortcutForwarderScript", () => {
  it("registers from its serialized source in a fresh window and rejects untrusted keys by default", () => {
    const { JSDOM } = createRequire(resolve("package.json"))("jsdom") as {
      JSDOM: new (html: string, options: { runScripts: "outside-only" }) => { window: Window & typeof globalThis }
    }
    const dom = new JSDOM("<!doctype html>", { runScripts: "outside-only" })
    try {
      const messages: unknown[] = []
      Object.defineProperty(dom.window, "parent", { value: { postMessage: (m: unknown) => messages.push(m) } })
      const script = shortcutForwarderScript("SERIALIZED_TYPE")
      expect(script).not.toContain("<script")
      const add = vi.spyOn(dom.window, "addEventListener")
      expect(() => dom.window.eval(script)).not.toThrow()
      expect(add).toHaveBeenCalledExactlyOnceWith("keydown", expect.any(Function), { capture: true })
      const event = new dom.window.KeyboardEvent("keydown", { code: "KeyF", altKey: true, shiftKey: true })
      dom.window.dispatchEvent(event)
      // jsdom synthetic events are untrusted, so the real isTrusted default must reject this one
      expect(messages).toEqual([])
    } finally {
      dom.window.close()
    }
  })

  it("still posts to the original parent when the page later declares its own top-level `parent`", () => {
    const { JSDOM } = createRequire(resolve("package.json"))("jsdom") as {
      JSDOM: new (
        html: string,
        options: { runScripts: "outside-only" },
      ) => { window: Window & typeof globalThis; getInternalVMContext(): vm.Context }
    }
    const dom = new JSDOM("<!doctype html>", { runScripts: "outside-only" })
    try {
      const messages: unknown[] = []
      Object.defineProperty(dom.window, "parent", { value: { postMessage: (m: unknown) => messages.push(m) } })
      const context = dom.getInternalVMContext()
      new vm.Script(
        `(${forwardShortcuts})("SHADOW_TYPE", ${JSON.stringify(SHORTCUTS)}, ${matchShortcutIn}, window, undefined, () => true)`,
      ).runInContext(context)
      new vm.Script("const parent = document.body").runInContext(context)
      dom.window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { code: "KeyH", altKey: true, shiftKey: true }))
      expect(messages).toEqual([{ type: "SHADOW_TYPE", action: "toggleVisibility" }])
    } finally {
      dom.window.close()
    }
  })
})
