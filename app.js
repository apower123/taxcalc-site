// TaxCalc — client-side income tax calculator. No backend, no API key, no cost.

function pickCountry() {
  return document.getElementById("country").value;
}

function getBrackets(country) {
  const data = TAX_DATA[country];
  if (data.brackets.single) {
    const status = document.getElementById("status").value;
    return data.brackets[status] || data.brackets.single;
  }
  return data.brackets;
}

function getDeduction(country) {
  const data = TAX_DATA[country];
  if (typeof data.standardDeduction === "number") return data.standardDeduction;
  const status = document.getElementById("status").value;
  return data.standardDeduction[status] || data.standardDeduction.single;
}

function calculateTax(taxable, brackets) {
  let tax = 0;
  let lower = 0;
  const rows = [];
  for (const [cap, rate] of brackets) {
    if (taxable > lower) {
      const portion = Math.min(taxable, cap) - lower;
      const partTax = portion * rate;
      tax += partTax;
      rows.push({ lower, upper: Math.min(taxable, cap), rate, tax: partTax });
    }
    lower = cap;
    if (taxable <= cap) break;
  }
  return { tax, rows };
}

function fmt(amount, symbol) {
  return symbol + Math.round(amount).toLocaleString("en-US");
}

function fmtPct(rate) {
  return (rate * 100).toFixed(1) + "%";
}

function render() {
  const country = pickCountry();
  const data = TAX_DATA[country];
  const salary = Math.max(0, Number(document.getElementById("salary").value) || 0);
  const deduction = getDeduction(country);
  const brackets = getBrackets(country);
  const taxable = Math.max(0, salary - deduction);
  const { tax, rows } = calculateTax(taxable, brackets);
  const takeHome = salary - tax;

  document.getElementById("tax-out").textContent = fmt(tax, data.symbol);
  document.getElementById("home-out").textContent = fmt(takeHome, data.symbol);
  document.getElementById("eff-out").textContent =
    salary > 0 ? fmtPct(tax / salary) : "—";

  const table = document.getElementById("breakdown");
  table.innerHTML = "";
  rows.forEach((row) => {
    const tr = document.createElement("tr");
    tr.innerHTML =
      `<td>${fmt(row.lower, data.symbol)} – ${row.upper >= Infinity ? "∞" : fmt(row.upper, data.symbol)}</td>` +
      `<td>${fmtPct(row.rate)}</td>` +
      `<td>${fmt(row.tax, data.symbol)}</td>`;
    table.appendChild(tr);
  });

  const status = document.getElementById("status");
  status.hidden = !data.brackets;
  document.getElementById("status-label").hidden = !data.brackets;

  document.getElementById("results").hidden = false;
  document.getElementById("status").textContent =
    `Estimate for ${data.name} — 2025 simplified brackets. Not tax advice.` +
    (data.note ? " " + data.note : "");
}

document.getElementById("calculate").addEventListener("click", render);
document.getElementById("country").addEventListener("change", render);
document.getElementById("status").addEventListener("change", render);
document.getElementById("salary").addEventListener("input", render);
document.getElementById("copyResults").addEventListener("click", () => {
  const country = TAX_DATA[pickCountry()].name;
  const text = `${country}\n` +
    `Estimated tax: ${document.getElementById("tax-out").textContent}\n` +
    `Take-home pay: ${document.getElementById("home-out").textContent}\n` +
    `Effective rate: ${document.getElementById("eff-out").textContent}`;
  navigator.clipboard.writeText(text);
  document.getElementById("status").textContent = "Results copied to your clipboard.";
});
document.getElementById("year").textContent = new Date().getFullYear();
render(); // pre-render so the page never looks empty
