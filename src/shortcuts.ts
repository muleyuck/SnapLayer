export type ShortcutAction = "toggleVisibility" | "toggleFit"

export const SHORTCUTS: readonly { code: "KeyH" | "KeyF"; action: ShortcutAction }[] = [
  { code: "KeyH", action: "toggleVisibility" },
  { code: "KeyF", action: "toggleFit" },
]

export type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  "code" | "altKey" | "shiftKey" | "ctrlKey" | "metaKey" | "repeat" | "isComposing"
>

export function matchShortcut(event: ShortcutKeyEvent): ShortcutAction | null {
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return null
  if (event.repeat || event.isComposing) return null
  return SHORTCUTS.find((shortcut) => shortcut.code === event.code)?.action ?? null
}

export function isShortcutAction(value: unknown): value is ShortcutAction {
  return SHORTCUTS.some((shortcut) => shortcut.action === value)
}

function shortcutLetter(action: ShortcutAction): string {
  const shortcut = SHORTCUTS.find((candidate) => candidate.action === action)
  return shortcut ? shortcut.code.slice(3) : ""
}

export function shortcutLabel(action: ShortcutAction, isMac: boolean): string {
  const letter = shortcutLetter(action)
  return isMac ? `⌥⇧${letter}` : `Alt+Shift+${letter}`
}

export function shortcutAriaKeys(action: ShortcutAction): string {
  return `Alt+Shift+${shortcutLetter(action)}`
}

export function isMacPlatform(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  return (nav.userAgentData?.platform ?? nav.platform ?? "").toLowerCase().includes("mac")
}

export function isTrustedEvent(event: Event): boolean {
  return event.isTrusted
}
