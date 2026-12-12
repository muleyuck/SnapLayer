import { spawn } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { createBuilder } from "vite"

let connection

export async function until(check, description, timeout = 5000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const result = await check()
    if (result) return result
    await delay(25)
  }
  throw new Error(`Timed out: ${description}`)
}

async function connect(url) {
  const socket = new WebSocket(url)
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true })
    socket.addEventListener("error", reject, { once: true })
  })
  let nextId = 0
  const pending = new Map()
  const listeners = new Map()
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data)
    if (message.id) {
      const request = pending.get(message.id)
      if (!request) return
      pending.delete(message.id)
      clearTimeout(request.timer)
      if (message.error) request.reject(new Error(JSON.stringify(message.error)))
      else request.resolve(message.result)
    } else {
      for (const listener of listeners.get(message.method) ?? []) listener(message)
    }
  })
  return {
    send(method, params = {}, sessionId) {
      const id = ++nextId
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`CDP command timed out: ${method}`))
        }, 10000)
        pending.set(id, { resolve, reject, timer })
        socket.send(JSON.stringify({ id, method, params, sessionId }))
      })
    },
    on(method, listener) {
      const set = listeners.get(method) ?? new Set()
      set.add(listener)
      listeners.set(method, set)
      return () => set.delete(listener)
    },
    close() {
      socket.close()
      for (const request of pending.values()) {
        clearTimeout(request.timer)
        request.reject(new Error("Browser connection closed"))
      }
      pending.clear()
    },
  }
}

export async function evaluate(sessionId, expression, contextId) {
  const result = await connection.send(
    "Runtime.evaluate",
    { expression, contextId, awaitPromise: true, returnByValue: true },
    sessionId,
  )
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  }
  return result.result.value
}

function findBrowser() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  if (process.platform === "darwin") {
    const cache = join(homedir(), "Library/Caches/ms-playwright")
    if (existsSync(cache)) {
      for (const directory of readdirSync(cache).sort().reverse()) {
        if (!/^chromium-\d+$/.test(directory)) continue
        const binary = join(
          cache,
          directory,
          `chrome-mac-${process.arch === "arm64" ? "arm64" : "x64"}`,
          "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        )
        if (existsSync(binary)) return binary
      }
    }
  }
  throw new Error("Set CHROME_PATH to a Chrome for Testing or Chromium executable (unpacked extensions required).")
}

/**
 * Builds the extension, opens a comparison page served from 127.0.0.1 in headless Chrome with the extension loaded,
 * runs `checks`, prints a report, and sets a failing exit code when any check did not pass.
 * `pages` maps extra server paths to functions that run as the whole script of that page.
 */
export async function runChromeChecks({ title, pages = {}, checks }) {
  const extensionDir = realpathSync(mkdtempSync(join(tmpdir(), "snaplayer-check-extension-")))
  const profileDir = mkdtempSync(join(tmpdir(), "snaplayer-check-profile-"))
  const runId = randomUUID()
  const reports = []
  let browser
  let browserError = ""

  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1")
    const page = pages[url.pathname]
    if (request.method !== "GET" || (url.pathname !== "/" && !page)) {
      response.writeHead(404).end()
      return
    }
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    response.setHeader("Cache-Control", "no-store")
    response.end(
      page
        ? `<!doctype html><title>Replacement frame</title><script>(${page.toString()})()</script>`
        : '<!doctype html><title>SnapLayer check</title><p id="private-page-data">Comparison page data</p>',
    )
  })

  async function main() {
    const builder = await createBuilder({
      environments: { client: { build: { outDir: extensionDir } }, content: { build: { outDir: extensionDir } } },
    })
    await builder.buildApp()
    // Test build only: lets the driver inject content.js the way the popup does after a user gesture.
    const manifestPath = join(extensionDir, "manifest.json")
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
    manifest.host_permissions = ["http://127.0.0.1/*"]
    writeFileSync(manifestPath, JSON.stringify(manifest))
    await new Promise((resolve, reject) => {
      server.once("error", reject)
      server.listen(0, "127.0.0.1", resolve)
    })
    const origin = `http://127.0.0.1:${server.address().port}`
    const extensionId = createHash("sha256")
      .update(extensionDir)
      .digest("hex")
      .slice(0, 32)
      .replace(/[0-9a-f]/g, (character) => String.fromCharCode(97 + Number.parseInt(character, 16)))
    const extensionOrigin = `chrome-extension://${extensionId}`
    browser = spawn(findBrowser(), [
      "--headless=new",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      `--user-data-dir=${profileDir}`,
      "--remote-debugging-port=0",
      `--load-extension=${extensionDir}`,
      "about:blank",
    ])
    browser.stderr.on("data", (chunk) => {
      browserError = (browserError + chunk).slice(-10000)
    })
    let launchError
    browser.on("error", (error) => {
      launchError = error
    })
    const portFile = join(profileDir, "DevToolsActivePort")
    await until(
      () => {
        if (launchError) throw launchError
        if (browser.exitCode !== null || browser.signalCode !== null) {
          throw new Error(`Browser exited: ${browser.exitCode ?? browser.signalCode}\n${browserError}`)
        }
        return existsSync(portFile)
      },
      "browser startup",
      10000,
    )
    const [port, debuggerPath] = readFileSync(portFile, "utf8").trim().split("\n")
    connection = await connect(`ws://127.0.0.1:${port}${debuggerPath}`)
    const version = await connection.send("Browser.getVersion")
    console.log(`Browser: ${version.product}`)
    await connection.send("Target.setDiscoverTargets", { discover: true })
    const { targetId } = await connection.send("Target.createTarget", { url: origin })
    const { sessionId } = await connection.send("Target.attachToTarget", { targetId, flatten: true })
    await connection.send("Page.enable", {}, sessionId)
    await connection.send("Runtime.enable", {}, sessionId)
    await until(() => evaluate(sessionId, `location.href === ${JSON.stringify(`${origin}/`)}`), "comparison page")
    const { frameTree } = await connection.send("Page.getFrameTree", {}, sessionId)
    const { executionContextId } = await connection.send(
      "Page.createIsolatedWorld",
      { frameId: frameTree.frame.id, worldName: "snaplayer-check-driver" },
      sessionId,
    )
    const run = (expression) => evaluate(sessionId, expression, executionContextId)
    const extensionPage = await connection.send("Target.createTarget", { url: `${extensionOrigin}/index.html` })
    const { sessionId: extensionPageSession } = await connection.send("Target.attachToTarget", {
      targetId: extensionPage.targetId,
      flatten: true,
    })
    await connection.send("Runtime.enable", {}, extensionPageSession)
    await until(
      () =>
        evaluate(extensionPageSession, 'document.readyState === "complete" && typeof chrome.runtime?.id === "string"'),
      "extension page",
    )
    // Frames report to the driver with `checkRun` set to this run's ID; the driver collects them in `results`.
    await run(`globalThis.results = []; addEventListener("message", event => {
      if (event.isTrusted && event.data?.checkRun === ${JSON.stringify(runId)}) results.push(event.data);
    }); document.cookie = "snaplayer_check=page-only";`)

    async function check(name, body) {
      try {
        await body()
        reports.push({ name, result: "PASS" })
        console.log(`PASS ${name}`)
      } catch (error) {
        const result = error.code === "ERR_ASSERTION" ? "FAIL" : "ERROR"
        reports.push({ name, result, error: error.message })
        console.error(`${result} ${name}: ${error.message}`)
      }
    }

    // Sends a message to the content script in the comparison tab, as the popup does.
    const sendToTab = (message) =>
      evaluate(
        extensionPageSession,
        `(async () => {
          const [tab] = await chrome.tabs.query({ url: ${JSON.stringify(`${origin}/*`)} });
          await chrome.tabs.sendMessage(tab.id, ${JSON.stringify(message)});
        })()`,
      )
    // Injecting content.js twice runs two content scripts, so call this once per run.
    const injectContentScript = () =>
      evaluate(
        extensionPageSession,
        `(async () => {
          const [tab] = await chrome.tabs.query({ url: ${JSON.stringify(`${origin}/*`)} });
          await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
        })()`,
      )

    const shadow = 'document.getElementById("snapLayer-host").shadowRoot'
    const layerDisplay = () => evaluate(sessionId, `${shadow}.querySelector("iframe").style.display`)
    const pressShortcut = async (code, key, windowsVirtualKeyCode) => {
      const event = { modifiers: 9, code, key, windowsVirtualKeyCode }
      await connection.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event }, sessionId)
      await connection.send("Input.dispatchKeyEvent", { type: "keyUp", ...event }, sessionId)
    }
    const pressHide = () => pressShortcut("KeyH", "H", 72)
    const deleteLayer = async () => {
      await evaluate(
        sessionId,
        `document.getElementById("snapLayer-host")?.shadowRoot?.querySelector('[aria-label="Delete"]')?.click()`,
      )
      await until(() => evaluate(sessionId, '!document.getElementById("snapLayer-host")'), "layer removal")
      await delay(100)
    }
    // An HTML layer filled by one input, with a `parent` variable that must not break shortcut forwarding.
    const addShortcutHtml = async () => {
      await run("globalThis.results = []")
      const html = `<!doctype html><body style="margin:0"><input style="position:fixed;inset:0;width:100%;height:100%" aria-label="key target"><script>const report = (kind) => top.postMessage({ checkRun: ${JSON.stringify(runId)}, kind }, ${JSON.stringify(origin)}); document.querySelector("input").addEventListener("focus", () => report("input-focused")); report("shortcut-html-ready")</script><script>const parent = document.body</script>`
      await sendToTab({ type: "ADD_HTML", html })
      await until(() => run('results.some(result => result.kind === "shortcut-html-ready")'), "shortcut HTML layer")
      await delay(300)
    }

    await checks({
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
      pressShortcut,
      pressHide,
      deleteLayer,
      addShortcutHtml,
    })
    console.log(JSON.stringify({ browser: version.product, reports }, null, 2))
    if (reports.some((report) => report.result !== "PASS")) process.exitCode = 1
  }

  try {
    await main()
  } catch (error) {
    console.error(`${title} did not complete: ${error.message}`)
    process.exitCode = 1
  } finally {
    connection?.close()
    browser?.kill("SIGTERM")
    server.close()
    console.log(`Test extension: ${resolve(extensionDir)}`)
  }
}
