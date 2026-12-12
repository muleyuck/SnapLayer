import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest"
import { HTML_PREVIEW_READY, HTML_PREVIEW_SHORTCUT, type HtmlPreviewRequest } from "@/htmlPreview"
import { HtmlPreview } from "./HtmlPreview"

const { isTrustedEventMock } = vi.hoisted(() => ({ isTrustedEventMock: vi.fn(() => true) }))
vi.mock("@/shortcuts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shortcuts")>()),
  isTrustedEvent: isTrustedEventMock,
}))

const EXTENSION_ORIGIN = "https://snaplayer-extension.test"

describe("HtmlPreview", () => {
  let replies: ((reply: unknown) => void)[]
  const onShortcut = vi.fn()

  beforeEach(() => {
    onShortcut.mockReset()
    isTrustedEventMock.mockReturnValue(true)
    vi.useFakeTimers()
    replies = []
    vi.mocked(chrome.runtime.sendMessage).mockImplementation(
      () => new Promise((resolve) => replies.push(resolve)) as never,
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function load() {
    const frame = screen.getByTitle("HTML preview") as HTMLIFrameElement
    fireEvent.load(frame)
    const calls = vi.mocked(chrome.runtime.sendMessage).mock.calls
    const request = calls.at(-1)?.[0] as unknown as HtmlPreviewRequest
    assert(request)
    return { frame, request, reply: replies.at(-1) as (reply: unknown) => void }
  }

  async function answer(reply: (reply: unknown) => void, value: unknown) {
    await act(async () => reply(value))
  }

  it("sends private HTML through the runtime to the preview page named by its request ID", async () => {
    const html = "<h1>Private design mock</h1>"
    render(
      <HtmlPreview html={html} width={640} height={480} opacity={100} visible interactive onShortcut={onShortcut} />,
    )
    const { frame, request, reply } = load()
    expect(request).toEqual({ type: "RENDER_HTML", html, requestId: expect.any(String) })
    expect(request.requestId).not.toBe("")
    expect(frame.src).toBe(`chrome-extension://snaplayer-test/html-preview.html?request=${request.requestId}`)
    expect(document.body.innerHTML).not.toContain("Private design mock")
    await answer(reply, { type: HTML_PREVIEW_READY })
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it.each([
    ["no reply", undefined],
    ["another type", { type: "FETCH" }],
  ])("reports a failed preview when the runtime returns %s", async (_invalid, value) => {
    render(
      <HtmlPreview
        html="<h1>Mock</h1>"
        width={640}
        height={480}
        opacity={100}
        visible
        interactive
        onShortcut={onShortcut}
      />,
    )
    const { reply } = load()
    await answer(reply, value)
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.getByRole("alert")).toBeInTheDocument()
  })

  it("reports a failed preview when no preview page receives the HTML", async () => {
    vi.mocked(chrome.runtime.sendMessage).mockRejectedValue(new Error("Receiving end does not exist."))
    render(
      <HtmlPreview
        html="<h1>Mock</h1>"
        width={640}
        height={480}
        opacity={100}
        visible
        interactive
        onShortcut={onShortcut}
      />,
    )
    load()
    await act(async () => {})
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.getByRole("alert")).toBeInTheDocument()
  })

  it("sends the HTML again when the preview document reloads", async () => {
    render(
      <HtmlPreview
        html="<h1>Mock</h1>"
        width={640}
        height={480}
        opacity={100}
        visible
        interactive
        onShortcut={onShortcut}
      />,
    )
    const first = load()
    await answer(first.reply, { type: HTML_PREVIEW_READY })
    const second = load()
    expect(second.request).toEqual(first.request)
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.getByRole("alert")).toBeInTheDocument()
    await answer(second.reply, { type: HTML_PREVIEW_READY })
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("ignores the previous request after switching HTML", async () => {
    const { rerender, unmount } = render(
      <HtmlPreview
        html="<h1>First</h1>"
        width={640}
        height={480}
        opacity={100}
        visible
        interactive
        onShortcut={onShortcut}
      />,
    )
    const first = load()
    rerender(
      <HtmlPreview
        html="<h1>Second</h1>"
        width={640}
        height={480}
        opacity={100}
        visible
        interactive
        onShortcut={onShortcut}
      />,
    )
    const second = load()
    expect(second.request.requestId).not.toBe(first.request.requestId)
    expect(vi.mocked(chrome.runtime.sendMessage)).toHaveBeenCalledTimes(2)
    await answer(first.reply, { type: HTML_PREVIEW_READY })
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.getByRole("alert")).toBeInTheDocument()
    await answer(second.reply, { type: HTML_PREVIEW_READY })
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    unmount()
  })

  it("reports a missing renderer acknowledgement instead of leaving a blank layer indefinitely", () => {
    const { unmount } = render(
      <HtmlPreview
        html="<h1>Mock</h1>"
        width={640}
        height={480}
        opacity={100}
        visible
        interactive
        onShortcut={onShortcut}
      />,
    )
    act(() => vi.advanceTimersByTime(10000))
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the HTML preview")
    unmount()
  })
  describe("hiding", () => {
    function renderPreview(visible: boolean) {
      return (
        <HtmlPreview
          html="<h1>Mock</h1>"
          width={640}
          height={480}
          opacity={100}
          visible={visible}
          interactive
          onShortcut={onShortcut}
        />
      )
    }

    it("returns focus to the page when the focused frame is hidden", () => {
      const { rerender } = render(renderPreview(true))
      const frame = screen.getByTitle("HTML preview")
      frame.focus()
      expect(document.activeElement).toBe(frame)
      rerender(renderPreview(false))
      expect(document.activeElement).toBe(document.body)
    })

    it("leaves focus on the page's own element when hiding an unfocused frame", () => {
      const input = document.createElement("input")
      document.body.append(input)
      try {
        const { rerender } = render(renderPreview(true))
        input.focus()
        rerender(renderPreview(false))
        expect(document.activeElement).toBe(input)
      } finally {
        input.remove()
      }
    })
  })

  describe("relayed shortcuts", () => {
    const valid = { type: HTML_PREVIEW_SHORTCUT, action: "toggleVisibility" }

    beforeEach(() => {
      vi.mocked(chrome.runtime.getURL).mockImplementation((path: string) => `${EXTENSION_ORIGIN}/${path}`)
    })

    afterEach(() => {
      vi.mocked(chrome.runtime.getURL).mockImplementation((path: string) => `chrome-extension://snaplayer-test/${path}`)
    })

    function relay(overrides: { data?: unknown; origin?: string; source?: "frame" | "window" } = {}) {
      const frame = screen.getByTitle("HTML preview") as HTMLIFrameElement
      const source = overrides.source === "window" ? window : frame.contentWindow
      act(() => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: overrides.data ?? valid,
            origin: overrides.origin ?? EXTENSION_ORIGIN,
            source,
          }),
        )
      })
    }

    function renderPreview() {
      return render(
        <HtmlPreview
          html="<h1>Mock</h1>"
          width={640}
          height={480}
          opacity={100}
          visible
          interactive
          onShortcut={onShortcut}
        />,
      )
    }

    it("runs the action of a trusted message from its own frame with the extension origin", () => {
      renderPreview()
      relay()
      expect(onShortcut).toHaveBeenCalledExactlyOnceWith("toggleVisibility")
    })

    it.each([
      ["another window", { source: "window" }],
      ["another origin", { origin: "https://comparison.example" }],
      ["an unknown action", { data: { type: HTML_PREVIEW_SHORTCUT, action: "deleteLayer" } }],
      ["another message type", { data: { type: "OTHER", action: "toggleVisibility" } }],
    ] as const)("ignores a message from %s", (_name, overrides) => {
      renderPreview()
      relay(overrides)
      expect(onShortcut).not.toHaveBeenCalled()
    })

    it("ignores an untrusted message", () => {
      isTrustedEventMock.mockReturnValue(false)
      renderPreview()
      relay()
      expect(onShortcut).not.toHaveBeenCalled()
    })

    it("removes the window message listener it added", () => {
      const add = vi.spyOn(window, "addEventListener")
      const remove = vi.spyOn(window, "removeEventListener")
      const { unmount } = renderPreview()
      const added = add.mock.calls.filter(([type]) => type === "message").map(([, listener]) => listener)
      expect(added).toHaveLength(1)
      unmount()
      expect(remove.mock.calls.filter(([type]) => type === "message").map(([, listener]) => listener)).toEqual(added)
    })
  })
})
