import { act } from "@testing-library/react"
import { beforeAll, describe, expect, it, vi } from "vitest"

const getLayer = () => {
  const host = document.getElementById("snapLayer-host") as HTMLElement
  const fieldset = host.shadowRoot?.querySelector("fieldset") as HTMLFieldSetElement
  return { host, fieldset }
}

beforeAll(async () => {
  await import("@/content")
  const listener = vi.mocked(chrome.runtime.onMessage.addListener).mock.calls.at(-1)?.[0] as (message: unknown) => void
  await act(async () => listener({ type: "ADD_IMAGE", imageData: "data:image/png;base64,AAAA" }))
})

describe("content script layer host", () => {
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
})
