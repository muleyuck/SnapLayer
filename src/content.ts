import { createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { ImageOverlay } from "@/components/ImageOverlay"
import contentCss from "@/index.css?inline"
import type { LayerSource } from "@/layer"
import type { SnapLayerMessage } from "@/types/messages"

let root: Root | null = null

// A modal <dialog> renders in the top layer above any z-index and makes everything outside it inert.
// The host is a popover so it also renders in the top layer, and it lives inside the most recently opened
// modal dialog while one is open. Top-layer elements are positioned against the viewport, so a dialog's
// transform does not shift the layer.
const openModals: HTMLDialogElement[] = []

const keepHostAboveModals = (host: HTMLElement) => {
  host.popover = "manual"
  // Undo the UA popover box so the host stays an invisible wrapper around the fixed layer.
  Object.assign(host.style, {
    inset: "0",
    width: "0",
    height: "0",
    margin: "0",
    padding: "0",
    border: "0",
    overflow: "visible",
    background: "transparent",
  })
  const track = (node: Node) => {
    if (node instanceof HTMLDialogElement && node.matches(":modal") && !openModals.includes(node)) openModals.push(node)
  }
  // An open dialog leaves the page only when it or one of its ancestors is removed from its parent, and the
  // host leaves it when the page replaces the dialog's children. So only the direct children of the dialogs and
  // their ancestors are watched, and only while a modal is open.
  const removalObserver = new MutationObserver(() => {
    if (!host.isConnected || openModals.some((dialog) => !dialog.isConnected)) place()
  })
  const place = () => {
    for (let i = openModals.length - 1; i >= 0; i--) {
      if (!openModals[i].isConnected || !openModals[i].matches(":modal")) openModals.splice(i, 1)
    }
    removalObserver.disconnect()
    for (const dialog of openModals) {
      for (let node: Node | null = dialog; node; node = node.parentNode)
        removalObserver.observe(node, { childList: true })
    }
    const parent = openModals.at(-1) ?? document.body
    if (host.parentNode === parent) return
    // moveBefore keeps the HTML preview iframe and focus intact; appendChild would reload the iframe.
    const movable = parent as HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }
    if (movable.moveBefore && host.isConnected) movable.moveBefore(host, null)
    else parent.appendChild(host)
    // Re-showing puts the host above the dialog (and its backdrop) that just opened.
    host.hidePopover()
    host.showPopover()
  }
  // Dialogs fire a non-bubbling toggle event on showModal() and close(); a capturing listener sees it without
  // the per-mutation cost of observing the whole document.
  const listeners = new AbortController()
  document.addEventListener(
    "toggle",
    (event) => {
      if (event.target instanceof Node) track(event.target)
      place()
    },
    { capture: true, signal: listeners.signal },
  )
  for (const dialog of document.querySelectorAll("dialog")) track(dialog)
  // Dialogs already open are recorded in DOM order, not open order; the one opened last is painted on top,
  // and its backdrop covers the viewport.
  if (openModals.length > 1) {
    const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest("dialog")
    if (top && openModals.includes(top)) openModals.push(...openModals.splice(openModals.indexOf(top), 1))
  }
  host.showPopover()
  place()
  return () => {
    listeners.abort()
    removalObserver.disconnect()
    host.remove()
  }
}

let removeHost: (() => void) | null = null

const handleDeleteImage = () => {
  root?.unmount()
  root = null
  removeHost?.()
  removeHost = null
}

const addLayer = (message: SnapLayerMessage) => {
  if (!root) {
    const snapLayerHost = document.createElement("div")
    snapLayerHost.id = "snapLayer-host"
    // Modal libraries such as Radix set `pointer-events: none` on body; the host would inherit it.
    snapLayerHost.style.pointerEvents = "auto"
    // Keep the page from treating a press on the layer as an outside click that dismisses its open modal.
    snapLayerHost.addEventListener("pointerdown", (event) => event.stopPropagation())
    // Focus traps in modals (MUI, Radix) pull focus back when they see it move into the layer.
    // Blurring the page's element before the layer takes focus gives its focusout no relatedTarget, which Radix ignores,
    // while the page still gets its blur handlers.
    snapLayerHost.addEventListener(
      "pointerdown",
      () => {
        if (document.activeElement !== snapLayerHost) (document.activeElement as HTMLElement | null)?.blur()
      },
      true,
    )
    snapLayerHost.addEventListener("focusin", (event) => event.stopPropagation())
    document.body.appendChild(snapLayerHost)
    removeHost = keepHostAboveModals(snapLayerHost)

    const shadowHost = snapLayerHost.attachShadow({ mode: "open" })

    const styleElem = document.createElement("style")
    styleElem.textContent = contentCss
    shadowHost.appendChild(styleElem)

    const snapLayerRoot = document.createElement("div")
    snapLayerRoot.id = "snapLayer-root"
    shadowHost.appendChild(snapLayerRoot)

    root = createRoot(snapLayerRoot)
  }
  const source: LayerSource =
    message.type === "ADD_IMAGE" ? { kind: "image", dataUrl: message.imageData } : { kind: "html", html: message.html }
  root.render(createElement(ImageOverlay, { source, key: source.kind, onDelete: handleDeleteImage }))
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "ADD_IMAGE") {
    addLayer(message as SnapLayerMessage)
  } else if (message?.type === "ADD_HTML" && typeof message.html === "string") {
    addLayer(message as SnapLayerMessage)
  }
})
