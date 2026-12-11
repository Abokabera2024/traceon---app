const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const browsers = require("playwright");

const base = "http://127.0.0.1:8000";
const abstract = "Synthetic experimental research compares Raman spectra of forensic ink on two paper substrates. Limited sample diversity leaves a gap in interlaboratory repeatability and environmental aging.";
const ar = { en: "Synthetic gap: substrate and specimen aging", ar: "فجوة تجريبية: أثر تقادم الورق" };
const attempts = new Set();
let behavior = "normal";
let groqMode = "normal";
const items = {
  europe: { resultList: { result: [{ id: "01", source: "MED", title: "Fixture Europe PMC", abstractText: abstract, pubYear: 2024 }] } },
  esearch: { esearchresult: { idlist: ["02"] } },
  plos: { response: { docs: [{ id:"10.0000/fixture-p", title_display:"Fixture PLOS", abstract:[abstract], publication_date:"2024-01-01" }] } },
  semantic: { data: [{ paperId:"04", title:"Fixture Semantic Scholar", abstract, year:2024 }] },
  doaj: { results: [{ id:"05", bibjson:{title:"Fixture DOAJ", abstract, year:"2024"} }] },
  openalex: { results: [{ id:"https://openalex.org/W06", title:"Fixture OpenAlex", publication_year:2024, abstract_inverted_index:{Raman:[0],ink:[1],substrates:[2]} }] },
  crossref: { message: { items:[{ DOI:"10.0000/fixture-c", title:["Fixture Crossref"], abstract, published:{"date-parts":[[2024]]} }] } }
};
const xml = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>02</PMID><Article><ArticleTitle>Fixture PubMed</ArticleTitle><Abstract><AbstractText>'+abstract+'</AbstractText></Abstract><Journal><JournalIssue><PubDate><Year>2024</Year></PubDate></JournalIssue></Journal></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>';
function provider(url) {
  if (url.hostname === "www.ebi.ac.uk") return "europe";
  if (url.pathname.endsWith("esearch.fcgi")) return "esearch";
  if (url.pathname.endsWith("efetch.fcgi")) return "efetch";
  return { "api.plos.org":"plos","api.semanticscholar.org":"semantic","doaj.org":"doaj","api.openalex.org":"openalex","api.crossref.org":"crossref" }[url.hostname];
}
async function main() {
  const engine = process.env.TRACEON_BROWSER || "chromium";
  const browser = await browsers[engine].launch();
  try {
    const page = await browser.newPage({
      viewport: engine === "chromium" ? {width:412,height:915} : {width:1280,height:900}, acceptDownloads:true
    });
    const errors = [];
    const markers = [];
    page.on("pageerror", err => errors.push(err.name));
    await page.addInitScript(() => { window.print = () => { window.__traceonPrinted = true; }; });
    await page.route("**/*", async route => {
      const u = new URL(route.request().url());
      if (u.origin !== base) return route.abort();
      if (u.pathname === "/api/scholar") {
        const p = provider(new URL(u.searchParams.get("url")));
        attempts.add(p);
        if ((behavior === "partial" && p === "semantic") || behavior === "empty") {
          if (behavior === "partial") return route.fulfill({status:429,headers:{"retry-after":"0"},json:{error:{message:"Fixture quota"}}});
          return route.fulfill({json:{resultList:{result:[]}}});
        }
        if (p === "efetch") return route.fulfill({contentType:"application/xml",body:xml});
        assert(p && items[p], "unexpected scholarly request");
        return route.fulfill({json:items[p]});
      }
      if (u.pathname === "/api/groq") {
        assert(!route.request().headers().authorization, "browser leaked authorization");
        const message = route.request().postDataJSON().messages.at(-1).content;
        let result = {gap_statement:ar, evidence:[{paper_id:"P1",insight:ar}]};
        if (message.startsWith("Arabic topic:")) {
          markers.push("translated");
          result = {boolean_query:"forensic ink",keywords:"forensic ink"};
        }
        if (message.startsWith("Review this manuscript")) {
          markers.push("manuscript");
          result = {document_summary:ar,overall_gap_score:50,confidence:"medium",gaps:[{title:ar,statement:ar,recommended_action:ar}]};
        }
        if (groqMode === "unavailable") return route.fulfill({status:503,json:{error:{message:"Fixture outage"}}});
        return route.fulfill({json:{choices:[{message:{content:JSON.stringify(result)}}]}});
      }
      return route.continue();
    });
    await page.goto(base, {waitUntil:"domcontentloaded"});
    await page.waitForFunction(() => window.GROQ_SERVER_PROBE_RESULT?.ok === true);
    await page.locator("#apiKeysToggle").click();
    assert(await page.locator("#apiKeysPanel").isVisible());
    await page.locator("#apiKeysToggle").click();
    const previousTheme = await page.locator("html").getAttribute("data-theme");
    await page.locator("#themeToggle").click();
    assert.notEqual(await page.locator("html").getAttribute("data-theme"), previousTheme);
    await page.locator("#langToggle").click();
    assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
    await page.locator("#langToggle").click();
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    await page.locator("#focusInput").fill("forensic ink");
    await page.locator("#yearFrom").fill("2025");
    await page.locator("#yearTo").fill("2024");
    await page.locator("#analyzeBtn").click();
    assert.match(await page.locator("#statusBox").innerText(), /Invalid year range/);
    await page.locator("#yearFrom, #yearTo").evaluateAll(nodes => nodes.forEach(n=>n.value=""));
    await page.locator("#heroSearchInput").fill("forensic ink");
    await page.locator("#heroSearchBtn").click();
    await page.locator("#results .ai-gap p").waitFor({state:"visible",timeout:60000});
    assert.equal(await page.locator("#badgePapers").innerText(), "7");
    assert.equal(attempts.size, 8); // All seven providers; PubMed uses two calls.
    for (const tab of ["Gaps","Matrix","Plan","Unis","Papers"]) {
      await page.locator("#tabBtn"+tab).click();
      assert(await page.locator("#tab"+tab).isVisible(), tab);
    }
    await page.locator("#paperSearchInput").fill("Fixture Crossref");
    assert.equal(await page.locator("#papersList .paper-card").count(),1);
    await page.locator("#paperSearchInput").fill("no match at all");
    assert.match(await page.locator("#papersList").innerText(), /No matching papers/);
    await page.locator("#paperSearchInput").fill("");
    for (const [btn,ext,pattern] of [
      ["Bibtex","bib",/Fixture Crossref/],["Ris","ris",/Fixture PubMed/],["Csv","csv",/Fixture Semantic Scholar/],["Md","md",/Fixture Crossref|TRACEON/]
    ]) {
      const [download] = await Promise.all([page.waitForEvent("download"),page.locator("#export"+btn+"Btn").click()]);
      assert(download.suggestedFilename().endsWith("."+ext));
      assert.match(await fs.readFile(await download.path(),"utf8"),pattern);
    }
    await page.locator("#printReportBtn").click();
    assert(await page.evaluate(()=>window.__traceonPrinted));
    for (const label of ["europepmc","semanticscholar"]) {
      assert(await page.locator("#sourceChecks input[value="+label+"]").count());
    }
    behavior = "partial";
    await page.locator("#tabBtnGaps").click();
    await page.locator("#langToggle").click();
    await page.locator("#heroSearchInput").fill("تحليل الحبر");
    await page.locator("#heroSearchBtn").click();
    await page.locator("#results .ai-gap p").waitFor({state:"visible",timeout:60000});
    assert(markers.includes("translated"));
    assert.equal(await page.locator("#badgePapers").innerText(),"6");
    assert.match(await page.locator("#results .ai-gap p").innerText(),/فجوة تجريبية/);
    const sample = ("Synthetic manuscript about Raman spectroscopy, comparative ink testing, and a limited number of samples. ").repeat(10);
    await page.locator("#msFile").setInputFiles({name:"traceon-synthetic.txt",mimeType:"text/plain",buffer:Buffer.from(sample)});
    await page.waitForFunction(() => document.querySelector("#msText").value.length > 400);
    await page.locator("#msAnalyzeBtn").click();
    await page.locator("#msResult").waitFor({state:"visible"});
    assert(markers.includes("manuscript"));
    assert.match(await page.locator("#msResult").innerText(), /فجوة تجريبية/);
    await page.locator("#msClearBtn").click();
    assert.equal(await page.locator("#msResult").isVisible(),false);
    behavior = "normal";
    groqMode = "unavailable";
    await page.locator("#heroSearchInput").fill("forensic ink");
    await page.locator("#heroSearchBtn").click();
    await page.locator("#results .ai-off").waitFor({state:"visible",timeout:60000});
    assert.equal(await page.locator("#badgePapers").innerText(),"7");
    behavior = "empty";
    await page.locator("#sourceChecks input").evaluateAll(nodes => nodes.forEach(n=>n.checked=n.value==="europepmc"));
    await page.locator("#heroSearchBtn").click();
    await page.locator("#results").waitFor({state:"visible",timeout:60000});
    assert.equal(await page.locator("#badgePapers").innerText(),"0");
    assert.deepEqual(errors,[]);
    console.log(engine + ": PASS, seven connectors, Arabic/English, filters, five tabs, four exports, print hook, text manuscript, validation and service fallbacks.");
  } finally { await browser.close(); }
}
main().catch(error=>{ console.error(error.message); process.exitCode=1; });
