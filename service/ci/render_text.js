// render_text.js <base-url> <page>...  — used by pages_guard.py
//
// Loads each page of a static build the way a GitHub Pages visitor would and
// prints {page: visibleText} as JSON on the last line. Visible text (the
// browser's innerText) is the comparison: what a reader can actually see,
// independent of how the JSX that produced it is written.
const { chromium } = require("playwright");

(async () => {
  const [base, ...pages] = process.argv.slice(2);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const out = {};
  for (const page of pages) {
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(base + page, { waitUntil: "networkidle", timeout: 60000 });
    await p.waitForTimeout(2500);           // in-browser Babel + data fetches settle
    let text = await p.evaluate(() => document.body.innerText);
    if (errors.length) text += "\n[page errors] " + errors.join(" | ");
    out[page] = text;
    await p.close();
  }
  await browser.close();
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(e); process.exit(1); });
