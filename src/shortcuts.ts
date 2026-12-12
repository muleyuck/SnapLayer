export type ShortcutAction = "toggleVisibility" | "toggleFit"

export const SHORTCUTS: readonly { code: "KeyH" | "KeyF"; action: ShortcutAction }[] = [
  { code: "KeyH", action: "toggleVisibility" },
  { code: "KeyF", action: "toggleFit" },
]

export type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  "code" | "altKey" | "shiftKey" | "ctrlKey" | "metaKey" | "repeat" | "isComposing"
>

// Serialized into the user's HTML by shortcutForwarderScript: reference only parameters and globals.
export function matchShortcutIn(shortcuts: typeof SHORTCUTS, event: ShortcutKeyEvent): ShortcutAction | null {
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey) return null
  if (event.repeat || event.isComposing) return null
  return shortcuts.find((shortcut) => shortcut.code === event.code)?.action ?? null
}

export function matchShortcut(event: ShortcutKeyEvent): ShortcutAction | null {
  return matchShortcutIn(SHORTCUTS, event)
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

// Serialized into the user's HTML by shortcutForwarderScript: reference only parameters and globals.
export function forwardShortcuts(
  messageType: string,
  shortcuts: typeof SHORTCUTS,
  match: typeof matchShortcutIn,
  target: Window = window,
  // The default is evaluated at registration, before user scripts can shadow `parent` with a lexical binding.
  post: (message: { type: string; action: ShortcutAction }) => void = (
    (owner: Window) => (message: unknown) =>
      owner.postMessage(message, "*")
  )(parent),
  trusted: (event: KeyboardEvent) => boolean = (event) => event.isTrusted,
): void {
  target.addEventListener(
    "keydown",
    (event) => {
      if (!trusted(event)) return
      const action = match(shortcuts, event)
      if (!action) return
      event.preventDefault()
      event.stopImmediatePropagation()
      post({ type: messageType, action })
    },
    { capture: true },
  )
}

export function shortcutForwarderScript(messageType: string): string {
  return `(${forwardShortcuts})(${JSON.stringify(messageType)}, ${JSON.stringify(SHORTCUTS)}, ${matchShortcutIn})`
}

export function injectShortcutForwarder(html: string, script: string): string {
  const tag = `<script>${script.replace(/<\/script/gi, (closing) => `<\\/${closing.slice(2)}`)}</script>`
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? ""
  return doctype + tag + html.slice(doctype.length)
}
