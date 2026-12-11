const assert = require("node:assert/strict");
const { chromium } = require("playwright");

(async () => {
  const base = "http://127.0.0.1:8000";
  const browser = await chromium.launch({
    executablePath: process.env.TRACEON_CHROMIUM || undefined,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
    await page.route("**/*", route => route.request().url().startsWith(base + "/")
      ? route.continue()
      : route.abort());
    // Use a clearly synthetic corpus so provider uptime and real manuscripts
    // cannot affect this browser-to-Groq integration check.
    const live = process.env.TRACEON_LIVE_SCHOLAR === "1";
    if (!live) await page.route(base + "/api/scholar**", async route => {
      const target = new URL(route.request().url()).searchParams.get("url") || "";
      if (!target.startsWith("https://www.ebi.ac.uk/europepmc/")) {
        await route.abort();
        return;
      }
      await route.fulfill({ json: { resultList: { result: [{
        id: "TRACEON-TEST-01", source: "MED", pubYear: "2024",
        title: "Synthetic fixture: Raman analysis of forensic ink on two papers",
        abstractText: "A controlled laboratory comparison of two ink formulations used Raman spectroscopy on two paper substrates. The experiment evaluated line intensity and background interference but did not investigate naturally aged documents or inter-laboratory repeatability.",
        authorString: "TRACEON Test Fixture",
      }] } } });
    });
    const scholarly = [];
    const ai = [];
    const pageErrors = [];
    page.on("pageerror", err => pageErrors.push(err.name));
    page.on("response", response => {
      const path = new URL(response.url()).pathname;
      if (path === "/api/scholar") scholarly.push(response.status());
      if (path === "/api/groq") ai.push(response.status());
    });
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.GROQ_SERVER_PROBE_RESULT !== null);
    assert.equal(await page.evaluate(() => window.GROQ_SERVER_PROBE_RESULT?.ok), true,
      "The TRACEON UI did not detect a configured backend");
    await page.evaluate((source) => {
      for (const input of document.querySelectorAll("#sourceChecks input")) {
        input.checked = input.value === source;
      }
    }, live ? "pmc" : "europepmc");
    await page.locator("#heroSearchInput").fill("forensic ink");
    await page.locator("#heroSearchBtn").click();
    // Wait for the real UI to finish rendering (including its Groq request).
    await page.locator("#results").waitFor({ state: "visible", timeout: 140000 });
    assert(scholarly.includes(200), "The scholarly source did not reach TRACEON");
    assert(ai.includes(200), "Groq did not return HTTP 200 (statuses: " + ai.join(", ") + ")");
    const gap = page.locator("#results .ai-gap p");
    await gap.waitFor({ state: "visible", timeout: 5000 });
    assert((await gap.innerText()).trim().length > 0, "The Groq gap statement was not rendered");
    assert.equal(await page.locator("#groqKey").inputValue(), "", "Browser key field must be empty");
    assert.deepEqual(pageErrors, [], "Unexpected uncaught browser errors");
    console.log(`PASS: Browser search → ${live ? "live PubMed" : "synthetic corpus"} → Groq → visible research gap.`);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
