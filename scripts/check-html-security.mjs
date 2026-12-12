import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { evaluate, runChromeChecks, until } from "./chrome-harness.mjs"

function receiver() {
  const run = new URL(location.href).searchParams.get("run")
  addEventListener("message", (event) => {
    if (event.data?.type === "RENDER_HTML" && typeof event.data.html === "string") {
      top.postMessage({ checkRun: run, kind: "leaked", html: event.data.html }, location.origin)
    }
  })
  top.postMessage({ checkRun: run, kind: "receiver-ready" }, location.origin)
}

function shortcutSender() {
  const run = new URL(location.href).searchParams.get("run")
  top.postMessage({ type: "SNAPLAYER_SHORTCUT", action: "toggleVisibility" }, "*")
  top.postMessage({ checkRun: run, kind: "sender-ran" }, location.origin)
}

function isolationProbe(origin, run) {
  const blocked = (access) => {
    try {
      access()
      return false
    } catch (error) {
      return error.name === "SecurityError"
    }
  }
  top.postMessage(
    {
      checkRun: run,
      kind: "isolation",
      checks: {
        "comparison DOM": blocked(() => top.document.body),
        "comparison cookies": blocked(() => top.document.cookie),
        "sandbox DOM": blocked(() => parent.document.body),
        "extension DOM": blocked(() => parent.parent.document.body),
        "own cookies": blocked(() => document.cookie),
        "extension API": typeof chrome === "undefined" || typeof chrome.runtime?.sendMessage !== "function",
      },
    },
    origin,
  )
}

await runChromeChecks({
  title: "Security verification",
  pages: { "/receiver": receiver, "/shortcut-sender": shortcutSender },
  async checks({
    connection,
    origin,
    extensionOrigin,
    runId,
    targetId,
    sessionId,
    extensionPageSession,
    run,
    check,
    sendToTab,
    injectContentScript,
    shadow,
    layerDisplay,
    deleteLayer,
    addShortcutHtml,
  }) {
    let requestId
    async function createPreview() {
      await run('document.getElementById("preview")?.remove()')
      await until(async () => {
        const { targetInfos } = await connection.send("Target.getTargets")
        return !targetInfos.some((target) => target.type === "iframe" && target.url.startsWith(extensionOrigin))
      }, "previous preview removal")
      requestId = randomUUID()
      const previewUrl = `${extensionOrigin}/html-preview.html?request=${requestId}`
      await run(`(() => {
        globalThis.results = [];
        const frame = document.createElement("iframe");
        frame.id = "preview";
        frame.src = ${JSON.stringify(previewUrl)};
        document.body.appendChild(frame);
      })()`)
      const target = await until(async () => {
        const { targetInfos } = await connection.send("Target.getTargets")
        return targetInfos.find((target) => target.type === "iframe" && target.url === previewUrl)
      }, "extension preview target (Chrome for Testing must load the unpacked extension)")
      const attached = await connection.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })
      await connection.send("Runtime.enable", {}, attached.sessionId)
      await until(
        () => evaluate(attached.sessionId, 'document.readyState === "complete"'),
        "extension preview document",
      )
      return attached.sessionId
    }

    async function render(html) {
      // An extension page stands in for the content script: both send as SnapLayer.
      await evaluate(
        extensionPageSession,
        `void chrome.runtime.sendMessage(${JSON.stringify({ type: "RENDER_HTML", html, requestId })}).catch(() => {})`,
      )
    }

    await check("uploaded HTML cannot read comparison or extension data", async () => {
      await createPreview()
      await render(
        `<!doctype html><script>(${isolationProbe.toString()})(${JSON.stringify(origin)},${JSON.stringify(runId)})</script>`,
      )
      const result = await until(() => run('results.find(result => result.kind === "isolation")'), "uploaded script")
      for (const [name, blocked] of Object.entries(result.checks)) assert.equal(blocked, true, name)
      console.log(JSON.stringify(result.checks))
    })

    // These checks render into a bare preview frame, so they run before any SnapLayer layer adds its own preview.
    for (const destination of ["http", "about:blank"]) {
      await check(`HTML remains private when the sandbox navigates to ${destination}`, async () => {
        const extensionSession = await createPreview()
        await connection.send("Debugger.enable", {}, extensionSession)
        await connection.send("DOMDebugger.setEventListenerBreakpoint", { eventName: "load" }, extensionSession)
        let paused = false
        const removeListener = connection.on("Debugger.paused", (event) => {
          if (event.sessionId === extensionSession) paused = true
        })
        try {
          await evaluate(
            extensionSession,
            `globalThis.violations = [];
            addEventListener("securitypolicyviolation", event => violations.push({directive:event.effectiveDirective, uri:event.blockedURI}));`,
          )
          const marker = `private-mock-${randomUUID()}`
          await render(`<!doctype html><p>${marker}</p>`)
          await until(() => paused, "pause before forwarding HTML")
          await connection.send("DOMDebugger.removeEventListenerBreakpoint", { eventName: "load" }, extensionSession)
          async function blankNavigation() {
            const tree = await connection.send("Page.getFrameTree", {}, extensionSession)
            const { targetInfos } = await connection.send("Target.getTargets")
            const targets = targetInfos.filter((target) => target.type === "iframe")
            // The frame tree omits children rendered in another process; those have separate targets.
            return {
              landed:
                tree.frameTree.childFrames?.[0]?.frame.url === "about:blank" ||
                targets.some((target) => target.url === "about:blank"),
              frameTree: tree.frameTree,
              targets: targets.map(({ targetId, url }) => ({ targetId, url })),
            }
          }
          let replacementReady = false
          if (destination === "http") {
            await run(
              `document.getElementById("preview").contentWindow[0].location = ${JSON.stringify(`${origin}/receiver?run=${runId}`)};`,
            )
            try {
              await until(
                () => run('results.some(result => result.kind === "receiver-ready")'),
                "replacement frame",
                1000,
              )
              replacementReady = true
            } catch {
              // A blocked navigation is verified below, rather than counted as a passing timeout.
            }
          } else {
            await run('document.getElementById("preview").contentWindow[0].location = "about:blank";')
            let navigation
            try {
              await until(async () => {
                navigation = await run(`(() => {
                  try { return {url:document.getElementById("preview").contentWindow[0].location.href}; }
                  catch (error) { return {error:error.name}; }
                })()`)
                if (navigation.url === "about:blank") return true
                navigation.details = await blankNavigation()
                return navigation.details.landed
              }, "about:blank navigation")
            } catch (error) {
              throw new Error(`${error.message}; observed ${JSON.stringify(navigation)}`)
            }
            replacementReady = await run(`(() => {
              const target = document.getElementById("preview").contentWindow[0];
              try {
                target.addEventListener("message", event => {
                  if (event.data?.type === "RENDER_HTML") results.push({kind:"leaked",html:event.data.html});
                });
                return true;
              } catch (error) {
                if (error.name !== "SecurityError") throw error;
                return false;
              }
            })()`)
          }
          await connection.send("Debugger.resume", {}, extensionSession)
          paused = false
          if (replacementReady) {
            await until(
              () =>
                run(
                  `results.some(result => result.kind === "leaked" && result.html.includes(${JSON.stringify(marker)}))`,
                ),
              "private HTML transfer to the replacement document",
            )
            assert.fail("the replacement document received the private HTML")
          }
          if (destination === "http") {
            await until(async () => {
              const violations = await evaluate(extensionSession, "violations")
              return violations.some((event) => event.directive === "frame-src" && event.uri.startsWith(origin))
            }, "CSP evidence that the replacement navigation was blocked")
          } else {
            assert.equal(replacementReady, false, "the comparison page could install a listener in about:blank")
            assert.equal((await blankNavigation()).landed, true, "about:blank navigation was not exercised")
          }
        } finally {
          await connection.send("DOMDebugger.removeEventListenerBreakpoint", { eventName: "load" }, extensionSession)
          if (paused) await connection.send("Debugger.resume", {}, extensionSession)
          removeListener()
          await connection.send("Debugger.disable", {}, extensionSession)
        }
      })
    }

    await check("the host page cannot replace the uploaded HTML", async () => {
      await run('document.getElementById("preview")?.remove(); globalThis.results = []')
      // Background tabs throttle timers; SnapLayer runs on the tab the user is looking at.
      await connection.send("Target.activateTarget", { targetId })
      const announce = (who) =>
        `<!doctype html><script>top.postMessage(${JSON.stringify({ checkRun: runId, kind: "rendered", who })}, ${JSON.stringify(origin)})</script>`
      // The host page reaches SnapLayer's open shadow root. Its capture-phase load listener runs before the content
      // script's listener on the frame, so its message is queued to the preview first.
      await evaluate(
        sessionId,
        `globalThis.forgery = setInterval(() => {
          const root = document.getElementById("snapLayer-host")?.shadowRoot;
          if (!root) return;
          clearInterval(forgery);
          root.addEventListener("load", (event) => {
            if (event.target.localName !== "iframe") return;
            event.target.contentWindow.postMessage(${JSON.stringify({ type: "RENDER_HTML", html: announce("host page"), requestId: "forged" })}, "*");
            document.body.dataset.forged = "sent";
          }, true);
        }, 1)`,
      )
      try {
        await injectContentScript()
        await sendToTab({ type: "ADD_HTML", html: announce("SnapLayer") })
        const rendered = await until(() => run('results.find(result => result.kind === "rendered")'), "rendered HTML")
        assert.equal(await evaluate(sessionId, "document.body.dataset.forged"), "sent", "the forgery did not run")
        assert.equal(rendered.who, "SnapLayer")
        // The overlay shows an alert 10 seconds after a preview that never acknowledged its HTML.
        await delay(10500)
        assert.equal(
          await evaluate(sessionId, `${shadow}.querySelector("[role=alert]") !== null`),
          false,
          "the overlay reported a failed preview",
        )
      } finally {
        await evaluate(sessionId, "clearInterval(forgery)")
      }
    })

    await check("the host page cannot forge a shortcut message", async () => {
      // Replaces the previous check's layer, whose host still carries the forgery's load listener.
      await deleteLayer()
      await addShortcutHtml()
      assert.equal(await layerDisplay(), "block", "the layer was not visible before the forgery")
      const forge = (statement) =>
        evaluate(
          sessionId,
          `(() => {
            const data = { type: "SNAPLAYER_SHORTCUT", action: "toggleVisibility" };
            const frame = ${shadow}.querySelector("iframe");
            ${statement}
          })()`,
        )
      await forge(
        `dispatchEvent(new MessageEvent("message", { data, origin: ${JSON.stringify(extensionOrigin)}, source: frame.contentWindow }))`,
      )
      await delay(500)
      assert.equal(await layerDisplay(), "block", "a synthetic message event hid the layer")
      await forge('postMessage(data, "*")')
      await delay(500)
      assert.equal(await layerDisplay(), "block", "window.postMessage hid the layer")
    })

    await check("a navigated preview frame cannot send a shortcut", async () => {
      await run("globalThis.results = []")
      await evaluate(
        sessionId,
        `${shadow}.querySelector("iframe").src = ${JSON.stringify(`${origin}/shortcut-sender?run=${runId}`)}`,
      )
      await until(() => run('results.some(result => result.kind === "sender-ran")'), "navigated frame")
      await delay(500)
      assert.equal(await layerDisplay(), "block", "the navigated frame hid the layer")
    })
  },
})
