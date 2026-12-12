import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
import { evaluate, runChromeChecks, until } from "./chrome-harness.mjs"

await runChromeChecks({
  title: "Layer behavior verification",
  async checks({
    connection,
    targetId,
    sessionId,
    run,
    check,
    sendToTab,
    injectContentScript,
    shadow,
    layerDisplay,
    pressHide,
    deleteLayer,
    addShortcutHtml,
  }) {
    // Background tabs throttle timers; SnapLayer runs on the tab the user is looking at.
    await connection.send("Target.activateTarget", { targetId })
    await injectContentScript()

    // Records Alt+Shift+H seen by the page; capture on window, so it runs after SnapLayer's earlier-registered listener.
    const watchPageKeys = () =>
      evaluate(
        sessionId,
        `(() => {
          if (globalThis.pageKeyHandler) removeEventListener("keydown", pageKeyHandler, true);
          globalThis.pageKeys = [];
          globalThis.pageKeyHandler = (event) => { if (event.code === "KeyH") pageKeys.push(event.isTrusted) };
          addEventListener("keydown", pageKeyHandler, true);
        })()`,
      )
    const pageKeys = () => evaluate(sessionId, "pageKeys.length")

    await check("Alt+Shift+H reaches the page while no layer exists", async () => {
      await watchPageKeys()
      await pressHide()
      await until(async () => (await pageKeys()) === 1, "page keydown without a layer")
    })

    await check("a key pressed inside the HTML layer toggles it", async () => {
      // Registered before the layer mounts, so it runs ahead of SnapLayer's listener and sees any key that reaches the page.
      await watchPageKeys()
      await addShortcutHtml()
      const rect = await evaluate(
        sessionId,
        `(() => { const { left, top, width, height } = ${shadow}.querySelector("iframe").getBoundingClientRect(); return { left, top, width, height } })()`,
      )
      const point = { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
      const click = (type) =>
        connection.send("Input.dispatchMouseEvent", { type, ...point, button: "left", clickCount: 1 }, sessionId)
      await click("mousePressed")
      await click("mouseReleased")
      await until(
        () => run('results.some(result => result.kind === "input-focused")'),
        "focus inside the HTML layer's input",
      )
      await pressHide()
      await until(async () => (await layerDisplay()) === "none", "layer hidden by a key inside the HTML")
      assert.equal(await pageKeys(), 0, "a key reached the page's own document")
      await until(
        () => evaluate(sessionId, `${shadow}.activeElement === null && document.activeElement === document.body`),
        "focus back on the page after hiding",
      )
      // With focus back on the page, the second press reaches the page's document before SnapLayer shows the layer.
      await pressHide()
      await until(async () => (await layerDisplay()) === "block", "layer shown by a second key press")
      assert.equal(await pageKeys(), 1, "the second key did not reach the page's document")
    })

    await check("a key pressed in the page toggles the layer and is not seen by later page listeners", async () => {
      await evaluate(
        sessionId,
        `(() => { const input = document.createElement("input"); input.id = "page-input"; document.body.append(input); input.focus() })()`,
      )
      await watchPageKeys()
      await pressHide()
      await until(async () => (await layerDisplay()) === "none", "layer hidden by a page key")
      assert.equal(await pageKeys(), 0, "a later page listener saw the key")
      await pressHide()
      await until(async () => (await layerDisplay()) === "block", "layer shown again")
    })

    await check("Alt+Shift+H reaches the page again after the layer is deleted", async () => {
      await deleteLayer()
      await watchPageKeys()
      await pressHide()
      await until(async () => (await pageKeys()) === 1, "page keydown after deleting the layer")
    })

    await check("hidden move edges let page clicks through until the image layer is hovered", async () => {
      const image = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="teal"/></svg>')}`
      await sendToTab({ type: "ADD_IMAGE", imageData: image })
      await until(() => evaluate(sessionId, `${shadow}.querySelector("img")?.complete`), "image layer")
      await delay(100)
      const mouse = (x, y) => connection.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, sessionId)
      const layer = await evaluate(
        sessionId,
        `(() => { const { left, top, width, height } = ${shadow}.querySelector("fieldset").getBoundingClientRect(); return { left, top, width, height } })()`,
      )
      // A point in the band the top move edge covers, just outside the layer and away from the resize handles.
      const edge = { x: Math.round(layer.left + layer.width / 4), y: Math.round(layer.top - 4) }
      const hit = (root) =>
        evaluate(
          sessionId,
          `(() => { const element = ${root}.elementFromPoint(${edge.x}, ${edge.y}); return element?.id || element?.getAttribute("aria-label") || element?.localName })()`,
        )
      try {
        await mouse(2, 2)
        await delay(300)
        assert.notEqual(
          await hit("document"),
          "snapLayer-host",
          `a hidden edge caught the page click: ${await hit(shadow)}`,
        )
        await mouse(Math.round(layer.left + layer.width / 2), Math.round(layer.top + layer.height / 2))
        await delay(300)
        assert.equal(await hit(shadow), "Move from top edge", "hovering the image layer did not reveal its move edges")
      } finally {
        await evaluate(sessionId, 'document.getElementById("snapLayer-host")?.remove()')
      }
    })
  },
})
