// generate-pages.js — mass-generate SEO pages from tax-data.js
// Usage: node generate-pages.js
//
// Produces (all static, crawlable, computed answers pre-rendered in HTML):
//   country/<slug>.html            9 country pages (deep content)
//   country/us/<state>.html        50 US state pages (federal + state combined)
//   salary/<country>-<salary>.html 54 salary long-tail pages ("tax calculator for X salary")
//   compare/<a>-vs-<b>.html        8 comparison pages ("A vs B tax comparison")
//   states.html, salary-index.html, compare-index.html   internal-link hubs
//   sitemap.xml                    rebuilt automatically
//
// SEO strategy: every page = one keyword cluster from keyword-matrix.md,
// exact-match title, direct answer in first paragraph (crawlable text,
// snippet-friendly), calculator above the fold, schema JSON-LD.

const fs = require("fs");
const path = require("path");

const siteDir = __dirname;
const src = fs.readFileSync(path.join(siteDir, "tax-data.js"), "utf8");

const grab = (name) => {
  const mObj = src.match(new RegExp("const " + name + " = (\\{[\\s\\S]*?\\n\\});"));
  const mArr = src.match(new RegExp("const " + name + " = (\\[[\\s\\S]*?\\n\\]);"));
  const m = mObj || mArr;
  if (!m) throw new Error("cannot parse " + name);
  return eval("(" + m[1] + ")");
};

const TAX_DATA = grab("TAX_DATA");
const COUNTRY_OVERVIEW = grab("COUNTRY_OVERVIEW");
const SALARY_POINTS = grab("SALARY_POINTS");
const COMPARE_PAIRS = grab("COMPARE_PAIRS");
const US_STATES = grab("US_STATES");
const SELF_EMPLOYED_DATA = grab("SELF_EMPLOYED_DATA");
const CAPITAL_GAINS_DATA = grab("CAPITAL_GAINS_DATA");
const CRYPTO_DATA = grab("CRYPTO_DATA");
const REFUND_DATA = grab("REFUND_DATA");

const DOMAIN = "https://www.taxcalc.site";

// ---------- shared calculation (mirrors app.js) ----------
const SLUG = { "united-states": "us", "united-kingdom": "uk" };
const slugOf = (country) => SLUG[country] || country.split("-")[0];
const DISPLAY = { "united-states": "the United States", "united-kingdom": "the United Kingdom" };
const displayName = (country) => DISPLAY[country] || TAX_DATA[country].name.split(" (")[0];
const shortName = (country) => displayName(country).replace(/^the /, "");
function calcTax(taxable, brackets) {
  let tax = 0, lower = 0;
  for (const [cap, rate] of brackets) {
    if (taxable > lower) tax += (Math.min(taxable, cap) - lower) * rate;
    lower = cap;
    if (taxable <= cap) break;
  }
  return tax;
}
function getBrackets(country, status) {
  const d = TAX_DATA[country];
  return d.brackets.single ? d.brackets[status] : d.brackets;
}
function getDeduction(country, status) {
  const d = TAX_DATA[country];
  return typeof d.standardDeduction === "number"
    ? d.standardDeduction
    : d.standardDeduction[status];
}
function calcCountry(country, salary, status) {
  const d = TAX_DATA[country];
  const taxable = Math.max(0, salary - getDeduction(country, status));
  const tax = calcTax(taxable, getBrackets(country, status));
  return { tax, takeHome: salary - tax, eff: salary > 0 ? tax / salary : 0 };
}
function stateTax(state, salary) {
  const s = US_STATES[state];
  if (s.type === "none") return 0;
  const taxable = Math.max(0, salary - (s.deduction || 0));
  if (s.type === "flat") return taxable * s.rate;
  return calcTax(taxable, s.brackets);
}
function fmt(amount, symbol) {
  return symbol + Math.round(amount).toLocaleString("en-US");
}

// ---------- templates ----------
const HEAD = (title, desc, keywords, up = "../") => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <meta name="description" content="${desc}" />
  <meta name="keywords" content="${keywords}" />
  <meta property="og:title" content="${title}" />
  <link rel="stylesheet" href="${up}style.css" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"TaxCalc","url":"${DOMAIN}/"}</script>
</head>`;

const HEADER = (crumb, up = "../") => `<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="logo" href="/"><img src="/logo.svg" alt="TaxCalc" width="147" height="38" /></a>
      <nav><a href="${up}index.html">Home</a> · <a href="${up}tools.html">Tax tools</a> · <a href="${up}states.html">US states</a> · <a href="${up}salary-index.html">By salary</a> · <a href="${up}compare-index.html">Compare</a></nav>
    </div>
  </header>
  <main class="container section">
    <p style="color:var(--muted);font-size:.9rem"><a href="${up}index.html">All countries</a> › ${crumb}</p>`;

const FOOTER = `</main>
  <footer class="site-footer"><div class="container"><p>© <span id="year"></span> TaxCalc. Estimates only — not tax advice. Not affiliated with any government or tax authority.</p></div></footer>
  <script>document.getElementById("year").textContent = new Date().getFullYear();</script>
</body>
</html>`;

const TOOL = (defaultSalary, oninput) => `<div class="tool-card" style="margin-top:20px">
      <div class="tool-controls">
        <label>Annual salary<input type="number" min="0" step="500" value="${defaultSalary}" ${oninput} /></label>
        <button class="btn btn-primary" onclick="calc()">Calculate →</button>
      </div>
      <div id="results" class="results-card" style="margin-top:16px">
        <div class="results-grid">
          <div class="result-box"><span class="result-label">Tax</span><span class="result-value" id="tax-out">—</span></div>
          <div class="result-box"><span class="result-label">Take-home</span><span class="result-value" id="home-out">—</span></div>
          <div class="result-box"><span class="result-label">Effective rate</span><span class="result-value" id="eff-out">—</span></div>
        </div>
      </div>
    </div>`;

// Side-by-side tool for comparison pages (prefixed IDs so two calculators coexist).
const TOOL_SIDE = (defaultSalary, oninput, pfx) => `<div>
      <div class="tool-controls">
        <label>Annual salary<input type="number" min="0" step="500" value="${defaultSalary}" ${oninput} /></label>
        <button class="btn btn-primary" onclick="${oninput.replace("oninput=\"", "").replace("\"", "")}">Calculate →</button>
      </div>
      <div id="results-${pfx}" class="results-card" style="margin-top:16px">
        <div class="results-grid">
          <div class="result-box"><span class="result-label">Tax</span><span class="result-value" id="tax-out-${pfx}">—</span></div>
          <div class="result-box"><span class="result-label">Take-home</span><span class="result-value" id="home-out-${pfx}">—</span></div>
          <div class="result-box"><span class="result-label">Effective rate</span><span class="result-value" id="eff-out-${pfx}">—</span></div>
        </div>
      </div>
    </div>`;

// ---------- 1. country pages ----------
function countryPage(slug) {
  const d = TAX_DATA[slug];
  const overview = COUNTRY_OVERVIEW[slug] || `Calculate your income tax in ${d.name} instantly.`;
  const title = `${d.name} Income Tax Calculator (2025) — Free`;
  return HEAD(title,
    `Calculate ${d.name.toLowerCase()} income tax instantly. Take-home pay, effective rate and bracket breakdown. Free, no signup.`,
    `${d.name.toLowerCase()} income tax calculator, ${d.name.toLowerCase()} tax estimator 2025, take home pay ${d.name.toLowerCase()}`) +
    HEADER(d.name) +
    `<h1>${d.name} Income Tax Calculator</h1>
    <p>${overview}</p>
    <h2>2025 tax brackets${d.brackets.single ? " (single)" : ""}</h2>
    <table class="breakdown">
      <tr><th>Up to</th><th>Rate</th></tr>
      ${d.brackets.single
        ? d.brackets.single.map(([cap, rate]) => `<tr><td>${cap >= Infinity ? "Above" : fmt(cap, d.symbol)}</td><td>${(rate * 100).toFixed(rate * 100 % 1 ? 1 : 0)}%</td></tr>`).join("")
        : d.brackets.map(([cap, rate]) => `<tr><td>${cap >= Infinity ? "Above" : fmt(cap, d.symbol)}</td><td>${(rate * 100).toFixed(rate * 100 % 1 ? 1 : 0)}%</td></tr>`).join("")}
    </table>
    ${TOOL(60000, "oninput=\"calc()\"")}
    <h2>How the calculation works</h2>
    <p>Your gross salary minus the ${d.name.includes("United States") ? "standard deduction" : "standard allowance"} is taxable income. Each bracket slice is taxed at its own rate, so only the slice inside a bracket pays that bracket's rate. See <a href="../how-it-works.html">the full methodology</a>.</p>
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice.${d.note ? " " + d.note : ""}</p>
    <p><a href="../index.html">← All countries</a> · <a href="../salary-index.html">Calculate by salary</a> · <a href="../faq.html">FAQ</a></p>` +
    FOOTER +
    `<script src="../tax-data.js"></script>
    <script>
      function calc() {
        const data = TAX_DATA["${slug}"];
        const salary = Math.max(0, Number(document.querySelector('input[type=number]').value) || 0);
        const deduction = typeof data.standardDeduction === "number" ? data.standardDeduction : data.standardDeduction.single;
        const brackets = data.brackets.single ? data.brackets.single : data.brackets;
        const taxable = Math.max(0, salary - deduction);
        let tax = 0, lower = 0;
        for (const [cap, rate] of brackets) { if (taxable > lower) tax += (Math.min(taxable, cap) - lower) * rate; lower = cap; if (taxable <= cap) break; }
        document.getElementById("tax-out").textContent = data.symbol + Math.round(tax).toLocaleString("en-US");
        document.getElementById("home-out").textContent = data.symbol + Math.round(salary - tax).toLocaleString("en-US");
        document.getElementById("eff-out").textContent = salary > 0 ? (tax / salary * 100).toFixed(1) + "%" : "—";
      }
      calc();
    </script>`;
}

// ---------- 2. US state pages (federal + state combined) ----------
function statePage(state) {
  const s = US_STATES[state];
  const fed = TAX_DATA["united-states"];
  const sampleSalary = 60000;
  const fedRes = calcCountry("united-states", sampleSalary, "single");
  const stTax = stateTax(state, sampleSalary);
  const total = fedRes.tax + stTax;
  const stBrackets = s.type === "brackets" ? s.brackets : null;

  const title = `${s.name} Tax Calculator (2025) — Federal + State, Free`;
  return HEAD(title,
    `Calculate ${s.name} income tax instantly: federal brackets plus ${s.type === "none" ? "no state income tax" : s.type === "flat" ? "a flat " + (s.rate * 100).toFixed(2) + "% state rate" : "state brackets"}. Free, no signup.`,
    `${s.name} tax calculator, ${s.name.toLowerCase()} income tax, ${s.name.toLowerCase()} state tax 2025`, "../../") +
    HEADER(s.name, "../../") +
    `<h1>${s.name} Tax Calculator</h1>
    <p>${s.name} ${s.type === "none" ? "has no state income tax — you only pay federal tax." : s.type === "flat" ? "applies a flat " + (s.rate * 100).toFixed(2) + "% income tax on taxable income after a standard deduction of about $" + Math.round(s.deduction || 0).toLocaleString("en-US") + "." : "uses progressive brackets up to " + ((s.brackets[s.brackets.length - 1][1]) * 100).toFixed(1) + "%."} On a $${sampleSalary.toLocaleString("en-US")} salary (single, 2025), federal tax is about ${fmt(fedRes.tax, "$")} and state tax about ${fmt(stTax, "$")} — combined take-home roughly ${fmt(sampleSalary - total, "$")}.</p>
    <h2>Federal + ${s.name} brackets (single)</h2>
    <table class="breakdown">
      <tr><th>Federal up to</th><th>Federal rate</th><th>${s.name} up to</th><th>${s.name} rate</th></tr>
      ${fed.brackets.single.map(([cap, rate], i) => {
        const st = stBrackets && stBrackets[i] ? stBrackets[i] : [null, null];
        return `<tr><td>${cap >= Infinity ? "Above" : fmt(cap, "$")}</td><td>${(rate * 100).toFixed(0)}%</td><td>${st[0] >= Infinity ? "Above" : st[0] ? fmt(st[0], "$") : "—"}</td><td>${st[1] !== null ? (st[1] * 100).toFixed(1) + "%" : "—"}</td></tr>`;
      }).join("")}
    </table>
    ${TOOL(sampleSalary, "oninput=\"calc()\"")}
    <h2>Combined federal + ${s.name} calculation</h2>
    <p>This calculator adds federal tax and ${s.name} state tax on top of each other — the number most people actually want when comparing offers across states.</p>
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice. Simplified 2025 brackets; local taxes and credits excluded.</p>
    <p><a href="../../index.html">← All countries</a> · <a href="../../states.html">All 50 states</a> · <a href="../../salary-index.html">By salary</a></p>` +
    FOOTER +
    `<script src="../../tax-data.js"></script>
    <script>
      const STATE = ${JSON.stringify({ type: s.type, rate: s.rate || null, deduction: s.deduction || 0, brackets: stBrackets })};
      function calc() {
        const salary = Math.max(0, Number(document.querySelector('input[type=number]').value) || 0);
        const fedData = TAX_DATA["united-states"];
        const fedTaxable = Math.max(0, salary - fedData.standardDeduction.single);
        let fed = 0, lower = 0;
        for (const [cap, rate] of fedData.brackets.single) {
          if (fedTaxable > lower) fed += (Math.min(fedTaxable, cap) - lower) * rate;
          lower = cap; if (fedTaxable <= cap) break;
        }
        let st = 0;
        if (STATE.type === "flat") st = Math.max(0, salary - STATE.deduction) * STATE.rate;
        else if (STATE.type === "brackets") { const t = Math.max(0, salary - STATE.deduction); let l = 0;
          for (const [cap, rate] of STATE.brackets) { if (t > l) st += (Math.min(t, cap) - l) * rate; l = cap; if (t <= cap) break; } }
        const total = fed + st;
        document.getElementById("tax-out").textContent = "$" + Math.round(total).toLocaleString("en-US");
        document.getElementById("home-out").textContent = "$" + Math.round(salary - total).toLocaleString("en-US");
        document.getElementById("eff-out").textContent = salary > 0 ? (total / salary * 100).toFixed(1) + "%" : "—";
      }
      calc();
    </script>`;
}

// ---------- 3. salary long-tail pages ----------
function salaryPage(country, salary) {
  const d = TAX_DATA[country];
  const slug = slugOf(country);
  const res = calcCountry(country, salary, "single");
  const title = `${d.name.split(" (")[0]} Tax Calculator for ${fmt(salary, d.symbol)} Salary (2025) — Free`;
  return HEAD(title,
    `How much tax do you pay on ${fmt(salary, d.symbol)} in ${d.name.split(" (")[0]}? Instant answer: about ${fmt(res.tax, d.symbol)} in tax, ${fmt(res.takeHome, d.symbol)} take-home. Free calculator.`,
    `${d.name.split(" (")[0]} tax calculator for ${fmt(salary, d.symbol)} salary, how much tax on ${fmt(salary, d.symbol)}, ${d.name.split(" (")[0]} take home pay`) +
    HEADER(`Tax on ${fmt(salary, d.symbol)}`) +
    `<h1>Tax on ${fmt(salary, d.symbol)} Salary in ${displayName(country)}</h1>
    <p>On a ${fmt(salary, d.symbol)} salary in ${displayName(country)} (single, 2025), you would pay roughly <strong>${fmt(res.tax, d.symbol)}</strong> in income tax and take home about <strong>${fmt(res.takeHome, d.symbol)}</strong> — an effective rate of ${(res.eff * 100).toFixed(1)}%. Adjust the figure below for your exact situation.</p>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"HowTo","name":"Calculate tax on ${fmt(salary, d.symbol)} in ${displayName(country)}","step":[{"@type":"HowToStep","name":"Enter your gross salary in the calculator above","item":"${DOMAIN}/salary/${slug}-${salary}.html"}]}</script>
    ${TOOL(salary, "oninput=\"calc()\"")}
    <h2>What makes up the tax on ${fmt(salary, d.symbol)}</h2>
    <p>Your ${fmt(salary, d.symbol)} salary gets reduced by the standard allowance (${fmt(getDeduction(country, "single"), d.symbol)}), then split across brackets. The slice inside each bracket is taxed at that bracket's rate — see the <a href="../country/${country}.html">${d.name.split(" (")[0]} bracket table</a>.</p>
    <h2>Other salary levels</h2>
    <p><a href="../salary-index.html">All salary calculators for ${d.name.split(" (")[0]}</a> — plus <a href="../compare-index.html">country comparisons</a> if you're weighing a move.</p>
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice. 2025 simplified brackets.</p>` +
    FOOTER +
    `<script src="../tax-data.js"></script>
    <script>
      function calc() {
        const data = TAX_DATA["${country}"];
        const salary = Math.max(0, Number(document.querySelector('input[type=number]').value) || 0);
        const deduction = typeof data.standardDeduction === "number" ? data.standardDeduction : data.standardDeduction.single;
        const brackets = data.brackets.single ? data.brackets.single : data.brackets;
        const taxable = Math.max(0, salary - deduction);
        let tax = 0, lower = 0;
        for (const [cap, rate] of brackets) { if (taxable > lower) tax += (Math.min(taxable, cap) - lower) * rate; lower = cap; if (taxable <= cap) break; }
        document.getElementById("tax-out").textContent = data.symbol + Math.round(tax).toLocaleString("en-US");
        document.getElementById("home-out").textContent = data.symbol + Math.round(salary - tax).toLocaleString("en-US");
        document.getElementById("eff-out").textContent = salary > 0 ? (tax / salary * 100).toFixed(1) + "%" : "—";
      }
      calc();
    </script>`;
}

// ---------- 4. comparison pages ----------
function comparePage(a, b, label) {
  const da = TAX_DATA[a], db = TAX_DATA[b];
  const sample = 75000;
  const ra = calcCountry(a, sample, "single"), rb = calcCountry(b, sample, "single");
  const title = `${label} Tax Comparison 2025 — Which Country Takes More?`;
  return HEAD(title,
    `Compare ${label} income tax side by side. On ${fmt(sample, da.symbol)}, ${da.name.split(" (")[0]} takes about ${fmt(ra.tax, da.symbol)} while ${db.name.split(" (")[0]} takes about ${fmt(rb.tax, db.symbol)}. Free calculator.`,
    `${label.toLowerCase()} tax comparison, ${label.toLowerCase()} vs tax, cost of living ${label.toLowerCase()}`) +
    HEADER(label) +
    `<h1>${label} Tax Comparison</h1>
    <p>On a ${fmt(sample, da.symbol)} salary, ${displayName(a)} takes about <strong>${fmt(ra.tax, da.symbol)}</strong> in income tax (effective ${(ra.eff * 100).toFixed(1)}%), while ${displayName(b)} takes about <strong>${fmt(rb.tax, db.symbol)}</strong> (effective ${(rb.eff * 100).toFixed(1)}%). Enter your own salary below to compare your exact situation.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:16px" class="compare-grid">
      <div class="tool-card">
        <h3>${da.name.split(" (")[0]}</h3>
        ${TOOL_SIDE(sample, "oninput=\"calcA()\"", "a")}
      </div>
      <div class="tool-card">
        <h3>${db.name.split(" (")[0]}</h3>
        ${TOOL_SIDE(sample, "oninput=\"calcB()\"", "b")}
      </div>
    </div>
    <h2>Which is better for you?</h2>
    <p>${displayName(a)} offers a standard allowance of ${fmt(getDeduction(a, "single"), da.symbol)} with rates from ${(getBrackets(a, "single")[0][1] * 100).toFixed(0)}% to ${(getBrackets(a, "single").slice(-1)[0][1] * 100).toFixed(0)}%. ${displayName(b)} offers ${fmt(getDeduction(b, "single"), db.symbol)} with rates from ${(getBrackets(b, "single")[0][1] * 100).toFixed(0)}% to ${(getBrackets(b, "single").slice(-1)[0][1] * 100).toFixed(0)}%. For relocators, also factor social contributions and cost of living — <a href="../how-it-works.html">our methodology page</a> explains what this estimate excludes.</p>
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice. 2025 simplified brackets.</p>
    <p><a href="../compare-index.html">← All comparisons</a> · <a href="../salary-index.html">By salary</a></p>` +
    FOOTER +
    `<script src="../tax-data.js"></script>
    <script>
      function calcSide(country, prefix) {
        const data = TAX_DATA[country];
        const inputs = document.querySelectorAll('input[type=number]');
        const salary = Math.max(0, Number(inputs[prefix === "a" ? 0 : 1].value) || 0);
        const deduction = typeof data.standardDeduction === "number" ? data.standardDeduction : data.standardDeduction.single;
        const brackets = data.brackets.single ? data.brackets.single : data.brackets;
        const taxable = Math.max(0, salary - deduction);
        let tax = 0, lower = 0;
        for (const [cap, rate] of brackets) { if (taxable > lower) tax += (Math.min(taxable, cap) - lower) * rate; lower = cap; if (taxable <= cap) break; }
        document.getElementById("tax-out-" + prefix).textContent = data.symbol + Math.round(tax).toLocaleString("en-US");
        document.getElementById("home-out-" + prefix).textContent = data.symbol + Math.round(salary - tax).toLocaleString("en-US");
        document.getElementById("eff-out-" + prefix).textContent = salary > 0 ? (tax / salary * 100).toFixed(1) + "%" : "—";
      }
      function calcA() { calcSide("${a}", "a"); }
      function calcB() { calcSide("${b}", "b"); }
      calcA(); calcB();
    </script>`;
}

// ---------- 5. hub pages ----------
function statesHub() {
  const rows = Object.entries(US_STATES).map(([slug, s]) => {
    const t = stateTax(slug, 60000);
    return `<tr><td><a href="country/us/${slug}.html">${s.name}</a></td><td>${s.type === "none" ? "No state income tax" : s.type === "flat" ? (s.rate * 100).toFixed(2) + "% flat" : "up to " + (s.brackets[s.brackets.length - 1][1] * 100).toFixed(1) + "%"}</td><td>${fmt(t, "$")}</td></tr>`;
  }).join("");
  return HEAD("US State Tax Calculators — All 50 States (2025)",
    "Every US state income tax calculator in one place: federal plus state combined, with flat-rate and no-tax states clearly marked. Free.",
    "us state tax calculator, state income tax calculator, all 50 states tax", "") +
    HEADER("All 50 states", "") +
    `<h1>US State Tax Calculators — All 50 States</h1>
    <p>State income tax ranges from 0% in Texas, Florida and eight other states to a top marginal 13.3% in California. Each page below combines federal brackets with that state's own rates for a single number — useful when comparing job offers across states. Example tax shown for a $60,000 single salary.</p>
    <table class="breakdown" style="margin-top:16px">
      <tr><th>State</th><th>State income tax</th><th>Tax on $60k (single)</th></tr>
      ${rows}
    </table>
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice. Simplified 2025 brackets.</p>
    <p><a href="index.html">← All countries</a> · <a href="salary-index.html">By salary</a></p>` + FOOTER;
}

function salaryHub() {
  const groups = Object.entries(SALARY_POINTS).map(([country, points]) => {
    const d = TAX_DATA[country];
    const slug = slugOf(country);
    const rows = points.map((s) => `<tr><td><a href="salary/${slug}-${s}.html">${fmt(s, d.symbol)}</a></td><td>—</td><td><a href="salary/${slug}-${s}.html">Open calculator →</a></td></tr>`).join("");
    return `<h2>${d.name.split(" (")[0]}</h2>
    <table class="breakdown"><tr><th>Salary</th><th>Quick answer</th><th></th></tr>${rows}</table>`;
  }).join("");
  return HEAD("Tax Calculator by Salary — Every Common Salary Level",
    "Find your exact salary: pre-calculated take-home pay and tax for every common salary level in 9 countries. Free, instant.",
    "tax calculator by salary, how much tax on 60000, take home pay calculator", "") +
    HEADER("By salary", "") +
    `<h1>Tax Calculator by Salary</h1>
    <p>Pick your country and salary level — each page answers "how much tax do I pay on X?" directly, with a working calculator to adjust your situation. These are the exact questions people type into Google when payday approaches.</p>
    ${groups}
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice. 2025 simplified brackets.</p>
    <p><a href="index.html">← All countries</a> · <a href="tools.html">Tax tools</a> · <a href="states.html">US states</a> · <a href="compare-index.html">Compare</a></p>` + FOOTER;
}

function compareHub() {
  const rows = COMPARE_PAIRS.map(([a, b, label]) => {
    const url = `compare/${slugOf(a)}-vs-${slugOf(b)}.html`;
    return `<tr><td><a href="${url}">${label}</a></td><td><a href="${url}">Open comparison →</a></td></tr>`;
  }).join("");
  return HEAD("Country Tax Comparisons — Side-by-Side Calculators",
    "Compare income tax between countries: US vs UK, US vs Canada, UK vs Germany and more. Which country takes more of your salary?",
    "country tax comparison, us vs uk tax, which country has lower taxes", "") +
    HEADER("Compare countries", "") +
    `<h1>Country Tax Comparisons</h1>
    <p>Side-by-side calculators for people weighing a move abroad or comparing remote offers. Each page runs both countries on the same salary so the difference is obvious.</p>
    <table class="breakdown" style="margin-top:16px">
      <tr><th>Comparison</th><th></th></tr>${rows}
    </table>
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice.</p>
    <p><a href="index.html">← All countries</a> · <a href="salary-index.html">By salary</a></p>` + FOOTER;
}

// ---------- 6. Phase 2 tool pages ----------
function genericToolPage(kind, country) {
  const d = TAX_DATA[country];
  const name = displayName(country);
  const kindNames = {
    se: "Self-Employed Tax Calculator",
    cg: "Capital Gains Tax Calculator",
    crypto: "Crypto Tax Calculator",
    refund: "Tax Refund Calculator"
  };
  const kindDescs = {
    se: "Self-employed income gets hit with both income tax and self-employment contributions. This calculator adds both on top of your net profit so you see the real all-in cost of working for yourself.",
    cg: "Capital gains tax applies when you sell an asset for more than you paid. Long-term holdings usually get preferential rates — this calculator shows exactly what a gain costs you after the holding period.",
    crypto: "Every crypto disposal is a taxable event in most countries. This calculator prices your gains at the long-term rate if you held over a year, ordinary rates otherwise.",
    refund: "Your refund is simply what you overpaid through withholding versus your actual liability. Enter your salary and expected withheld tax to see whether you're due money back — and when it typically arrives."
  };
  const scriptSetup = {
    se: `const SE = ${JSON.stringify(SELF_EMPLOYED_DATA[country])};
      function calc() {
        const data = TAX_DATA["${country}"];
        const profit = Math.max(0, Number(document.querySelector('input[type=number]').value) || 0);
        let se = 0;
        if (SE.wageBase) { const ssBase = Math.min(profit, SE.wageBase); se = ssBase * SE.ssRate + profit * SE.medicareRate; }
        else if (SE.flat) { const f = SE.flat; if (f.weekly) se = f.weekly * 52 + Math.max(0, profit - f.threshold) * f.rate + Math.max(0, profit - f.highThreshold) * f.rateHigh; else if (f.monthly) se = f.monthly * 12; else if (f.turnoverRate) se = 0; else if (f.levyRate) se = profit * f.levyRate; else if (f.cppBase) se = Math.min(profit, f.cppBase) * f.cppRate + Math.min(profit, f.eiBase) * f.eiRate; else if (f.deductionRate) se = profit * f.deductionRate; else if (f.rate) se = profit * f.rate; }
        const deduction = typeof data.standardDeduction === "number" ? data.standardDeduction : data.standardDeduction.single;
        const brackets = data.brackets.single ? data.brackets.single : data.brackets;
        const taxable = Math.max(0, profit - deduction);
        let tax = 0, lower = 0;
        for (const [cap, rate] of brackets) { if (taxable > lower) tax += (Math.min(taxable, cap) - lower) * rate; lower = cap; if (taxable <= cap) break; }
        const total = tax + se;
        document.getElementById("tax-out").textContent = data.symbol + Math.round(total).toLocaleString("en-US");
        document.getElementById("home-out").textContent = data.symbol + Math.round(profit - total).toLocaleString("en-US");
        document.getElementById("eff-out").textContent = profit > 0 ? (total / profit * 100).toFixed(1) + "%" : "—";
      }`,
    cg: `function calc() {
        const data = TAX_DATA["${country}"];
        const gain = Math.max(0, Number(document.querySelector('input[type=number]').value) || 0);
        const cg = CAPITAL_GAINS_DATA["${country}"];
        const cgRates = cg.ltcg || cg.rates;
        let tax = 0;
        if (cgRates) { let lower = 0; for (const [cap, rate] of cgRates) { if (gain > lower) tax += (Math.min(gain, cap) - lower) * rate; lower = cap; if (gain <= cap) break; } }
        else if (cg.inclusion) tax = gain * cg.inclusion * 0.30;
        else if (cg.discount) tax = gain * (1 - cg.discount) * 0.30;
        else tax = gain * cg.rate;
        document.getElementById("tax-out").textContent = data.symbol + Math.round(tax).toLocaleString("en-US");
        document.getElementById("home-out").textContent = data.symbol + Math.round(gain - tax).toLocaleString("en-US");
        document.getElementById("eff-out").textContent = gain > 0 ? (tax / gain * 100).toFixed(1) + "%" : "—";
      }`,
    crypto: `function calc() {
        const data = TAX_DATA["${country}"];
        const gain = Math.max(0, Number(document.querySelector('input[type=number]').value) || 0);
        const heldLong = document.querySelector('select').value === "long";
        const cr = CRYPTO_DATA["${country}"];
        const crRates = cr.ltcg || cr.rates;
        let tax = 0;
        if (crRates) { if (heldLong) { let lower = 0; for (const [cap, rate] of crRates) { if (gain > lower) tax += (Math.min(gain, cap) - lower) * rate; lower = cap; if (gain <= cap) break; } } else { const deduction = typeof data.standardDeduction === "number" ? data.standardDeduction : data.standardDeduction.single; const brackets = data.brackets.single ? data.brackets.single : data.brackets; const t = Math.max(0, gain - deduction); let l = 0; for (const [cap, rate] of brackets) { if (t > l) tax += (Math.min(t, cap) - l) * rate; l = cap; if (t <= cap) break; } } }
        else if (cr.inclusion) tax = gain * cr.inclusion * 0.30;
        else if (cr.discount) tax = gain * (1 - cr.discount) * 0.30;
        else if (cr.specRate) tax = gain * cr.specRate;
        else tax = gain * cr.rate;
        document.getElementById("tax-out").textContent = data.symbol + Math.round(tax).toLocaleString("en-US");
        document.getElementById("home-out").textContent = data.symbol + Math.round(gain - tax).toLocaleString("en-US");
        document.getElementById("eff-out").textContent = gain > 0 ? (tax / gain * 100).toFixed(1) + "%" : "—";
      }`,
    refund: `function calc() {
        const data = TAX_DATA["${country}"];
        const rf = REFUND_DATA["${country}"];
        const salary = Math.max(0, Number(document.querySelector('input[type=number]').value) || 0);
        const withheld = salary * rf.flatWithholding;
        const deduction = typeof data.standardDeduction === "number" ? data.standardDeduction : data.standardDeduction.single;
        const brackets = data.brackets.single ? data.brackets.single : data.brackets;
        const taxable = Math.max(0, salary - deduction);
        let tax = 0, lower = 0;
        for (const [cap, rate] of brackets) { if (taxable > lower) tax += (Math.min(taxable, cap) - lower) * rate; lower = cap; if (taxable <= cap) break; }
        const refund = withheld - tax;
        document.getElementById("tax-out").textContent = data.symbol + Math.round(refund).toLocaleString("en-US");
        document.getElementById("home-out").textContent = data.symbol + Math.round(tax).toLocaleString("en-US");
        document.getElementById("eff-out").textContent = rf.processingWeeks + " weeks typical";
      }`
  };
  const title = `${shortName(country)} ${kindNames[kind]} (2025) — Free`;
  const firstPara = kind === "se"
    ? `Self-employed income in ${displayName(country)} attracts ${SELF_EMPLOYED_DATA[country].label}. On net profit of ${fmt(60000, d.symbol)}, that means roughly ${fmt(calcSeTotal(country, 60000), d.symbol)} all-in — income tax plus contributions.` 
    : kind === "cg"
    ? `A capital gain of ${fmt(20000, d.symbol)} in ${shortName(country)} is taxed at ${CG_RATE_TEXT(country)} — about ${fmt(calcCgTotal(country, 20000), d.symbol)} in tax. Long-term holdings get preferential rates almost everywhere.`
    : kind === "crypto"
    ? `Crypto gains in ${shortName(country)} are taxed at ${CRYPTO_DATA[country].treatment.split(" — ")[0].toLowerCase()}. On a ${fmt(20000, d.symbol)} gain held over a year, that's roughly ${fmt(calcCgTotal(country, 20000), d.symbol)} — long-term rates apply after the holding period.`
    : `In ${shortName(country)}, refunds typically arrive within about ${REFUND_DATA[country].processingWeeks} weeks of filing. On ${fmt(60000, d.symbol)} salary with average withholding, you'd expect roughly ${fmt(calcRefund(country, 60000), d.symbol)} back — see the estimate below.`;
  return HEAD(title,
    `Calculate ${kindNames[kind].toLowerCase()} for ${shortName(country).toLowerCase()} instantly. Free, no signup, 2025 rates.`,
    `${shortName(country).toLowerCase()} ${kindNames[kind].toLowerCase()}, ${kind} tax calculator ${shortName(country).toLowerCase()} 2025`) +
    HEADER(kindNames[kind]) +
    `<h1>${shortName(country)} ${kindNames[kind]}</h1>
    <p>${firstPara}</p>
    ${kind === "se" ? `<h2>${SELF_EMPLOYED_DATA[country].label}</h2><p style="color:var(--muted);font-size:.9rem">${SELF_EMPLOYED_DATA[country].note}</p>` : ""}
    ${kind === "cg" ? `<h2>${CG_RATE_TEXT(country)}</h2><p style="color:var(--muted);font-size:.9rem">${CAPITAL_GAINS_DATA[country].note}</p>` : ""}
    ${kind === "crypto" ? `<h2>${CRYPTO_DATA[country].treatment}</h2><p style="color:var(--muted);font-size:.9rem">${CRYPTO_DATA[country].note}</p>` : ""}
    ${kind === "refund" ? `<h2>Refund timeline</h2><p style="color:var(--muted);font-size:.9rem">${REFUND_DATA[country].note}</p>` : ""}
    ${kind === "crypto" ? `<div class="tool-controls" style="margin-top:12px"><label>Holding period<select><option value="long">Long-term (held >1 year)</option><option value="short">Short-term (held ≤1 year)</option></select></label></div>` : ""}
    ${TOOL(kind === "se" || kind === "refund" ? 60000 : 20000, "oninput=\"calc()\"").replace('<label>Annual salary', `<label>${kind === "se" ? "Annual net profit" : kind === "cg" || kind === "crypto" ? "Capital gain / crypto gain" : "Annual salary"}`)}
    <h2>Related calculators</h2>
    <p><a href="../tools/se-${slugOf(country)}.html">Self-employed tax</a> · <a href="../tools/cg-${slugOf(country)}.html">Capital gains</a> · <a href="../tools/crypto-${slugOf(country)}.html">Crypto tax</a> · <a href="../tools/refund-${slugOf(country)}.html">Refund</a> · <a href="../country/${country}.html">${name} income tax</a></p>
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice. 2025 simplified rates.</p>
    <p><a href="../tools.html">← All tax tools</a> · <a href="../index.html">Home</a></p>` +
    FOOTER +
    `<script src="../tax-data.js"></script>
    <script>${scriptSetup[kind]}
      calc();
    </script>`;
}

function calcSeTotal(country, profit) {
  const d = TAX_DATA[country], se = SELF_EMPLOYED_DATA[country];
  let s = 0;
  if (se.wageBase) { const ssBase = Math.min(profit, se.wageBase); s = ssBase * se.ssRate + profit * se.medicareRate; }
  else if (se.flat) { const f = se.flat; if (f.weekly) s = f.weekly * 52 + Math.max(0, profit - f.threshold) * f.rate + Math.max(0, profit - f.highThreshold) * f.rateHigh; else if (f.monthly) s = f.monthly * 12; else if (f.levyRate) s = profit * f.levyRate; else if (f.cppBase) s = Math.min(profit, f.cppBase) * f.cppRate + Math.min(profit, f.eiBase) * f.eiRate; else if (f.deductionRate) s = profit * f.deductionRate; }
  const taxable = Math.max(0, profit - (typeof d.standardDeduction === "number" ? d.standardDeduction : d.standardDeduction.single));
  const brackets = d.brackets.single ? d.brackets.single : d.brackets;
  let tax = 0, lower = 0;
  for (const [cap, rate] of brackets) { if (taxable > lower) tax += (Math.min(taxable, cap) - lower) * rate; lower = cap; if (taxable <= cap) break; }
  return tax + s;
}
function calcCgTotal(country, gain) {
  const cg = CAPITAL_GAINS_DATA[country];
  const rates = cg.ltcg || cg.rates;
  if (rates) { let tax = 0, lower = 0; for (const [cap, rate] of rates) { if (gain > lower) tax += (Math.min(gain, cap) - lower) * rate; lower = cap; if (gain <= cap) break; } return tax; }
  if (cg.inclusion) return gain * cg.inclusion * 0.30;
  if (cg.discount) return gain * (1 - cg.discount) * 0.30;
  return gain * cg.rate;
}
function calcRefund(country, salary) {
  const rf = REFUND_DATA[country];
  const withheld = salary * rf.flatWithholding;
  const d = TAX_DATA[country];
  const deduction = typeof d.standardDeduction === "number" ? d.standardDeduction : d.standardDeduction.single;
  const brackets = d.brackets.single ? d.brackets.single : d.brackets;
  const taxable = Math.max(0, salary - deduction);
  let tax = 0, lower = 0;
  for (const [cap, rate] of brackets) { if (taxable > lower) tax += (Math.min(taxable, cap) - lower) * rate; lower = cap; if (taxable <= cap) break; }
  return withheld - tax;
}
function CG_RATE_TEXT(country) {
  const cg = CAPITAL_GAINS_DATA[country];
  if (cg.ltcg || cg.rates) return "long-term rates of 0% / 15% / 20%";
  if (cg.inclusion) return "a 50% inclusion on gains";
  if (cg.discount) return `a ${Math.round(cg.discount * 100)}% CGT discount`;
  return `a flat ${Math.round(cg.rate * 100)}% rate`;
}

function toolsHub() {
  const rows = Object.entries(TAX_DATA).map(([country, d]) => {
    const slug = slugOf(country);
    return `<tr><td><a href="country/${country}.html">${displayName(country)}</a></td>
      <td><a href="tools/se-${slug}.html">Self-employed</a></td>
      <td><a href="tools/cg-${slug}.html">Capital gains</a></td>
      <td><a href="tools/crypto-${slug}.html">Crypto</a></td>
      <td><a href="tools/refund-${slug}.html">Refund</a></td></tr>`;
  }).join("");
  return HEAD("Tax Tools — Self-Employed, Capital Gains, Crypto & Refund Calculators",
    "Every tax tool in one place: self-employment, capital gains, crypto and refund calculators for 9 countries. Free, 2025 rates.",
    "self employed tax calculator, capital gains tax calculator, crypto tax calculator, tax refund calculator", "") +
    HEADER("All tax tools", "") +
    `<h1>Tax Tools</h1>
    <p>Four specialized calculators for each country — self-employment contributions, capital gains, crypto disposals and refund estimates. Each page answers its question directly and links back to the main income tax calculator.</p>
    <table class="breakdown" style="margin-top:16px">
      <tr><th>Country</th><th>Self-employed</th><th>Capital gains</th><th>Crypto</th><th>Refund</th></tr>
      ${rows}
    </table>
    <p style="color:var(--muted);font-size:.9rem">Estimate only — not tax advice. 2025 simplified rates.</p>
    <p><a href="index.html">← Home</a> · <a href="salary-index.html">By salary</a> · <a href="compare-index.html">Compare</a></p>` + FOOTER;
}

// ---------- run ----------
const pages = [];
function write(rel, html) {
  const abs = path.join(siteDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, html);
  pages.push("/" + rel);
}

for (const slug of Object.keys(TAX_DATA)) write(`country/${slug}.html`, countryPage(slug));
for (const [state, s] of Object.entries(US_STATES)) write(`country/us/${state}.html`, statePage(state));
for (const [country, points] of Object.entries(SALARY_POINTS)) {
  const slug = slugOf(country);
  for (const salary of points) write(`salary/${slug}-${salary}.html`, salaryPage(country, salary));
}
for (const [a, b, label] of COMPARE_PAIRS) {
  write(`compare/${slugOf(a)}-vs-${slugOf(b)}.html`, comparePage(a, b, label));
}
write("states.html", statesHub());
write("salary-index.html", salaryHub());
write("compare-index.html", compareHub());
write("tools.html", toolsHub());
for (const kind of ["se", "cg", "crypto", "refund"]) {
  for (const country of Object.keys(TAX_DATA)) {
    write(`tools/${kind}-${slugOf(country)}.html`, genericToolPage(kind, country));
  }
}

// static pages
for (const f of ["index.html", "how-it-works.html", "faq.html", "privacy.html", "terms.html"]) pages.push("/" + f);

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((u) => `  <url><loc>${DOMAIN}${u}</loc></url>`).join("\n")}
</urlset>
`;
fs.writeFileSync(path.join(siteDir, "sitemap.xml"), sitemap);

console.log(`Generated ${pages.length} pages total:`);
console.log(`  country: ${Object.keys(TAX_DATA).length}`);
console.log(`  states:  ${Object.keys(US_STATES).length}`);
console.log(`  salary:  ${Object.values(SALARY_POINTS).reduce((n, p) => n + p.length, 0)}`);
console.log(`  compare: ${COMPARE_PAIRS.length}`);
console.log(`  hubs:    3`);
console.log(`  sitemap.xml rebuilt with ${pages.length} URLs`);
