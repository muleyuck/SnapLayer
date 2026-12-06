import { act, fireEvent } from "@testing-library/react"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

const getLayer = () => {
  const host = document.getElementById("snapLayer-host") as HTMLElement
  const fieldset = host.shadowRoot?.querySelector("fieldset") as HTMLFieldSetElement
  return { host, fieldset }
}

// jsdom implements neither the popover API nor modal dialogs.
const showPopover = vi.fn()
const hidePopover = vi.fn()

const openModal = (dialog: HTMLDialogElement) => {
  dialog.matches = (selector: string) => selector === ":modal" || Element.prototype.matches.call(dialog, selector)
  dialog.setAttribute("open", "")
  dialog.dispatchEvent(new Event("toggle"))
}

const closeModal = (dialog: HTMLDialogElement) => {
  dialog.matches = (selector: string) => selector !== ":modal" && Element.prototype.matches.call(dialog, selector)
  dialog.removeAttribute("open")
  dialog.dispatchEvent(new Event("toggle"))
}

const flushMutations = () => new Promise((resolve) => setTimeout(resolve, 0))

// The content script never disconnects its observer; stop it before jsdom tears the document down.
const observers: MutationObserver[] = []
let shownOnAdd: unknown[] = []
let addImage: () => Promise<void>

beforeAll(async () => {
  Object.assign(HTMLElement.prototype, { showPopover, hidePopover })
  vi.stubGlobal(
    "MutationObserver",
    class extends MutationObserver {
      constructor(callback: MutationCallback) {
        super(callback)
        observers.push(this)
      }
    },
  )
  await import("@/content")
  const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls.at(-1)?.[0] as (message: unknown) => void
  addImage = () => act(async () => listener({ type: "ADD_IMAGE", imageData: "data:image/png;base64,AAAA" }))
  await addImage()
  shownOnAdd = [...showPopover.mock.contexts]
})

afterAll(() => {
  for (const observer of observers) observer.disconnect()
})

describe("content script layer host", () => {
  it("shows the host as a manual popover so it renders in the top layer", () => {
    const { host } = getLayer()
    expect(host.parentElement).toBe(document.body)
    expect(host.popover).toBe("manual")
    expect(shownOnAdd).toContain(host)
  })

  it("does not report a press on the layer to document listeners", () => {
    const onPointerDown = vi.fn()
    document.addEventListener("pointerdown", onPointerDown)

    getLayer().fieldset.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }))

    document.removeEventListener("pointerdown", onPointerDown)
    expect(onPointerDown).not.toHaveBeenCalled()
  })

  it("blurs the page's focused element on a press without revealing that focus moved into the layer", () => {
    const pageButton = document.createElement("button")
    document.body.appendChild(pageButton)
    pageButton.focus()
    const onFocusIn = vi.fn()
    const onFocusOut = vi.fn()
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("focusout", onFocusOut)

    const { fieldset } = getLayer()
    let focusedWhenLayerHandlesPress: Element | null = null
    const recordFocus = () => {
      focusedWhenLayerHandlesPress = document.activeElement
    }
    fieldset.addEventListener("pointerdown", recordFocus)
    fieldset.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }))
    fieldset.removeEventListener("pointerdown", recordFocus)
    fieldset.focus()

    document.removeEventListener("focusin", onFocusIn)
    document.removeEventListener("focusout", onFocusOut)
    pageButton.remove()
    expect(focusedWhenLayerHandlesPress).toBe(document.body)
    expect(getLayer().host.shadowRoot?.activeElement).toBe(fieldset)
    expect(onFocusIn).not.toHaveBeenCalled()
    expect(onFocusOut).toHaveBeenCalledOnce()
  })

  it("still reports focus moving between page elements", () => {
    const first = document.createElement("button")
    const second = document.createElement("button")
    document.body.append(first, second)
    first.focus()
    const onFocusIn = vi.fn()
    const onFocusOut = vi.fn()
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("focusout", onFocusOut)

    second.focus()

    document.removeEventListener("focusin", onFocusIn)
    document.removeEventListener("focusout", onFocusOut)
    first.remove()
    second.remove()
    expect(onFocusIn).toHaveBeenCalledOnce()
    expect(onFocusOut).toHaveBeenCalledOnce()
  })

  it("moves the host into the topmost open modal dialog and back to body as they close", async () => {
    const outer = document.createElement("dialog")
    const inner = document.createElement("dialog")
    document.body.append(outer, inner)
    const { host } = getLayer()

    openModal(outer)
    await flushMutations()
    expect(host.parentElement).toBe(outer)
    openModal(inner)
    await flushMutations()
    expect(host.parentElement).toBe(inner)
    showPopover.mockClear()
    closeModal(inner)
    await flushMutations()
    expect(host.parentElement).toBe(outer)
    // Re-shown so it stacks above the dialog it moved into.
    expect(showPopover).toHaveBeenCalledOnce()
    closeModal(outer)
    await flushMutations()
    expect(host.parentElement).toBe(document.body)

    outer.remove()
    inner.remove()
  })

  it("returns the host to body when an open modal dialog is removed from the page", async () => {
    const dialog = document.createElement("dialog")
    document.body.append(dialog)
    const { host } = getLayer()
    openModal(dialog)
    await flushMutations()
    expect(host.parentElement).toBe(dialog)

    dialog.remove()
    await flushMutations()

    expect(host.parentElement).toBe(document.body)
  })

  it("leaves no host or dialog tracking behind when the layer is deleted and added again", async () => {
    await act(async () => fireEvent.keyDown(getLayer().fieldset, { key: "Delete" }))
    expect(document.getElementById("snapLayer-host")).toBeNull()
    await addImage()
    const dialog = document.createElement("dialog")
    document.body.append(dialog)
    showPopover.mockClear()

    openModal(dialog)
    await flushMutations()

    expect(document.querySelectorAll("#snapLayer-host")).toHaveLength(1)
    expect(getLayer().host.parentElement).toBe(dialog)
    expect(showPopover.mock.contexts).toEqual([getLayer().host])
    closeModal(dialog)
    dialog.remove()
  })

  it("puts the host back into an open modal dialog whose contents the page replaced", async () => {
    const dialog = document.createElement("dialog")
    document.body.append(dialog)
    openModal(dialog)
    await flushMutations()
    expect(getLayer().host.parentElement).toBe(dialog)

    dialog.replaceChildren(document.createElement("p"))
    await flushMutations()

    expect(getLayer().host.parentElement).toBe(dialog)
    closeModal(dialog)
    dialog.remove()
  })

  it("picks the modal dialog painted on top when several were opened before the layer", async () => {
    await act(async () => fireEvent.keyDown(getLayer().fieldset, { key: "Delete" }))
    const below = document.createElement("dialog")
    const top = document.createElement("dialog")
    // In DOM order `top` comes first, but it was opened last, so it is the one painted on top.
    document.body.append(top, below)
    openModal(below)
    openModal(top)
    await flushMutations()
    document.elementFromPoint = () => top

    await addImage()

    expect(getLayer().host.parentElement).toBe(top)
    closeModal(top)
    closeModal(below)
    top.remove()
    below.remove()
  })
})
