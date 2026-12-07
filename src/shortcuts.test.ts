import { afterEach, describe, expect, it, vi } from "vitest"
import {
  isMacPlatform,
  isShortcutAction,
  matchShortcut,
  type ShortcutKeyEvent,
  shortcutAriaKeys,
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

  it.each(["deleteLayer", undefined, 42])("rejects %s", (value) => {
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
    ["Linux x86_64", false],
  ])("returns the platform check for navigator.platform %s", (platform, expected) => {
    vi.stubGlobal("navigator", { platform })
    expect(isMacPlatform()).toBe(expected)
  })

  it.each([
    ["macOS", true],
    ["Windows", false],
    ["Linux", false],
  ])("returns the platform check for navigator.userAgentData.platform %s", (platform, expected) => {
    vi.stubGlobal("navigator", { userAgentData: { platform } })
    expect(isMacPlatform()).toBe(expected)
  })

  it("prefers navigator.userAgentData.platform over navigator.platform", () => {
    vi.stubGlobal("navigator", { userAgentData: { platform: "Windows" }, platform: "MacIntel" })
    expect(isMacPlatform()).toBe(false)
  })
})
