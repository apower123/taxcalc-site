// TaxCalc — country + US state tax data. Simplified brackets for estimation only.
// Currency labels and 2025 brackets. Sources: official revenue authorities —
// verify before publishing (see README). To add a country: copy one entry,
// adjust brackets, re-run generate-pages.js.

const TAX_DATA = {
  "united-states": {
    name: "United States (Federal)",
    currency: "USD",
    symbol: "$",
    standardDeduction: { single: 15000, married: 30000, head: 11250 },
    brackets: {
      single: [
        [11925, 0.10], [48475, 0.12], [103350, 0.22], [197300, 0.24],
        [250525, 0.32], [626350, 0.35], [Infinity, 0.37]
      ],
      married: [
        [23850, 0.10], [96950, 0.12], [206700, 0.22], [394600, 0.24],
        [501050, 0.32], [751600, 0.35], [Infinity, 0.37]
      ],
      head: [
        [16850, 0.10], [63700, 0.12], [98450, 0.22], [187300, 0.24],
        [226600, 0.32], [626350, 0.35], [Infinity, 0.37]
      ]
    }
  },
  "united-kingdom": {
    name: "United Kingdom",
    currency: "GBP",
    symbol: "£",
    standardDeduction: 12550,
    brackets: [
      [12550, 0.00], [50270, 0.20], [125140, 0.40], [Infinity, 0.45]
    ],
    note: "Personal allowance tapers above £100,000."
  },
  "canada": {
    name: "Canada (Federal)",
    currency: "CAD",
    symbol: "CA$",
    standardDeduction: 15705,
    brackets: [
      [57375, 0.15], [115000, 0.205], [150473, 0.26], [240000, 0.29],
      [Infinity, 0.33]
    ]
  },
  "germany": {
    name: "Germany",
    currency: "EUR",
    symbol: "€",
    standardDeduction: 11604,
    brackets: [
      [11604, 0.00], [18810, 0.14], [58596, 0.20], [277826, 0.23],
      [585602, 0.30], [Infinity, 0.42]
    ],
    note: "Solidarity surcharge and church tax not included."
  },
  "australia": {
    name: "Australia",
    currency: "AUD",
    symbol: "AU$",
    standardDeduction: 18200,
    brackets: [
      [18200, 0.00], [45000, 0.16], [135000, 0.30], [190000, 0.37],
      [Infinity, 0.45]
    ]
  },
  "india": {
    name: "India (New Regime)",
    currency: "INR",
    symbol: "₹",
    standardDeduction: 400000,
    brackets: [
      [400000, 0.00], [800000, 0.05], [1200000, 0.10], [1600000, 0.15],
      [2000000, 0.20], [5000000, 0.25], [Infinity, 0.30]
    ],
    note: "New tax regime; deductions not applied."
  },
  "china": {
    name: "China (Annual IIT)",
    currency: "CNY",
    symbol: "¥",
    standardDeduction: 60000,
    brackets: [
      [36000, 0.03], [144000, 0.10], [300000, 0.20], [420000, 0.25],
      [660000, 0.30], [960000, 0.35], [Infinity, 0.45]
    ]
  },
  "france": {
    name: "France",
    currency: "EUR",
    symbol: "€",
    standardDeduction: 11362,
    brackets: [
      [11362, 0.00], [26706, 0.11], [75584, 0.30], [192864, 0.41],
      [243218, 0.43], [627680, 0.45], [Infinity, 0.45]
    ],
    note: "Primes d'activité and other credits not included."
  },
  "japan": {
    name: "Japan",
    currency: "JPY",
    symbol: "¥",
    standardDeduction: 550000,
    brackets: [
      [550000, 0.00], [1800000, 0.05], [3300000, 0.10], [6950000, 0.20],
      [9000000, 0.23], [18000000, 0.33], [Infinity, 0.45]
    ]
  }
};

const COUNTRY_OVERVIEW = {
  "united-states": "The US federal income tax uses progressive brackets from 10% to 37%, applied after your standard deduction of $15,000 (single, 2025). State taxes vary — California tops out near 13.3%, while Texas and Florida collect none.",
  "united-kingdom": "The UK charges 20% basic rate up to £50,270, 40% higher rate to £125,140, and 45% additional rate above. Your £12,500 personal allowance is tax-free, but it tapers away above £100,000 of income.",
  "canada": "Canada's federal brackets run from 15% to 33% on taxable income after the basic personal amount of about CA$15,705. Provincial taxes add 5-20% depending on province.",
  "germany": "Germany's income tax starts at 14% after a €11,604 tax-free allowance, rising to 42% plus solidarity surcharge. The calculation below uses simplified federal brackets only.",
  "australia": "Australia taxes from 16% after an AU$18,200 tax-free threshold, up to 45%. The low-and-middle income tax offset can reduce your bill further in some years.",
  "india": "India's new tax regime exempts income up to ₹4,00,000 and applies 5-30% above it. Most salaried taxpayers now default to the new regime for its lower rates.",
  "china": "China's annual IIT applies 3-45% on taxable income after a ¥60,000 basic deduction (¥5,000/month) plus social insurance contributions, which are not modeled here.",
  "france": "France applies 11-45% after a roughly €11,362 allowance, with surcharges for high earners. This estimate excludes credits and local taxes.",
  "japan": "Japan's tax runs 5-45% after a ¥550,000 basic deduction, plus resident local tax of roughly 10% not shown here."
};

// Salary long-tail points per country (word type D: "tax calculator for X salary").
const SALARY_POINTS = {
  "united-states": [30000, 50000, 60000, 80000, 100000, 150000],
  "united-kingdom": [20000, 30000, 40000, 50000, 60000, 80000],
  "canada": [40000, 50000, 65000, 80000, 100000, 130000],
  "germany": [30000, 45000, 55000, 70000, 90000, 120000],
  "australia": [40000, 60000, 75000, 100000, 130000, 160000],
  "india": [300000, 500000, 800000, 1200000, 2000000, 5000000],
  "china": [80000, 150000, 200000, 300000, 500000, 1000000],
  "france": [25000, 35000, 45000, 60000, 80000, 120000],
  "japan": [3000000, 5000000, 7000000, 10000000, 15000000]
};

// Comparison pairs (word type J: "A vs B tax comparison").
const COMPARE_PAIRS = [
  ["united-states", "united-kingdom", "US vs UK"],
  ["united-states", "canada", "US vs Canada"],
  ["united-kingdom", "germany", "UK vs Germany"],
  ["united-kingdom", "australia", "UK vs Australia"],
  ["united-states", "australia", "US vs Australia"],
  ["india", "united-states", "India vs US"],
  ["germany", "france", "Germany vs France"],
  ["canada", "united-states", "Canada vs US"]
];

// US state income tax, simplified 2025. type: "none" | "flat" | "brackets".
// Standard deduction approximations for states that have them.
const US_STATES = {
  alabama:     { name: "Alabama",       type: "brackets", deduction: 1000, brackets: [[500,0.02],[3000,0.04],[3000,0.05]] },
  alaska:      { name: "Alaska",        type: "none" },
  arizona:     { name: "Arizona",       type: "flat", rate: 0.0259 },
  arkansas:    { name: "Arkansas",      type: "brackets", deduction: 0, brackets: [[5000,0.02],[21000,0.04],[33000,0.06]] },
  california:  { name: "California",   type: "brackets", deduction: 5362, brackets: [[10412,0.01],[24684,0.02],[38929,0.04],[54072,0.06],[68369,0.08],[349137,0.093],[699254,0.103],[874539,0.113],[1042171,0.123],[1367281,0.133]] },
  colorado:    { name: "Colorado",      type: "flat", rate: 0.044 },
  connecticut: { name: "Connecticut",  type: "brackets", deduction: 20000, brackets: [[10000,0.03],[50000,0.05],[100000,0.06],[200000,0.065],[250000,0.065]] },
  delaware:    { name: "Delaware",     type: "brackets", deduction: 0, brackets: [[2000,0.00],[6000,0.02],[25000,0.03],[60000,0.05],[60000,0.055]] },
  florida:     { name: "Florida",      type: "none" },
  georgia:     { name: "Georgia",       type: "brackets", deduction: 0, brackets: [[750,0.01],[2250,0.02],[4250,0.03],[7000,0.04],[10000,0.05],[10000,0.06]] },
  hawaii:      { name: "Hawaii",        type: "brackets", deduction: 0, brackets: [[2400,0.01],[8400,0.03],[14400,0.06],[18400,0.07],[24400,0.08],[32400,0.09],[44400,0.10],[60400,0.11],[88400,0.12]] },
  idaho:       { name: "Idaho",         type: "flat", rate: 0.058 },
  illinois:    { name: "Illinois",      type: "flat", rate: 0.0495 },
  indiana:     { name: "Indiana",       type: "flat", rate: 0.03 },
  iowa:        { name: "Iowa",          type: "flat", rate: 0.038 },
  kansas:      { name: "Kansas",        type: "flat", rate: 0.055 },
  kentucky:    { name: "Kentucky",      type: "flat", rate: 0.04 },
  louisiana:   { name: "Louisiana",     type: "brackets", deduction: 0, brackets: [[12500,0.02],[25000,0.04],[50000,0.06]] },
  maine:       { name: "Maine",         type: "brackets", deduction: 0, brackets: [[2200,0.055],[21800,0.065],[51800,0.075],[77800,0.095],[81800,0.105]] },
  maryland:    { name: "Maryland",      type: "brackets", deduction: 2500, brackets: [[1000,0.02],[3000,0.03],[5000,0.04],[10000,0.05],[12500,0.06],[12500,0.065]] },
  massachusetts:{ name: "Massachusetts", type: "flat", rate: 0.0505 },
  michigan:    { name: "Michigan",      type: "flat", rate: 0.0425 },
  minnesota:   { name: "Minnesota",     type: "brackets", deduction: 0, brackets: [[28370,0.05],[86330,0.065],[165040,0.078],[275010,0.095],[275010,0.09685]] },
  mississippi: { name: "Mississippi",   type: "flat", rate: 0.048 },
  missouri:    { name: "Missouri",      type: "brackets", deduction: 0, brackets: [[1076,0.015],[16516,0.025],[21264,0.03],[25912,0.04]] },
  montana:     { name: "Montana",       type: "brackets", deduction: 0, brackets: [[4100,0.01],[9800,0.02],[14500,0.03],[20500,0.04]] },
  nebraska:    { name: "Nebraska",       type: "brackets", deduction: 0, brackets: [[3600,0.02],[27500,0.03],[42000,0.05],[42000,0.053]] },
  nevada:      { name: "Nevada",         type: "none" },
  "new-hampshire":{ name: "New Hampshire",type: "none" },
  "new-jersey":  { name: "New Jersey",    type: "brackets", deduction: 0, brackets: [[20000,0.015],[35000,0.035],[40000,0.0475],[75000,0.0595],[80000,0.0895],[1000000,0.109]] },
  "new-mexico":  { name: "New Mexico",   type: "flat", rate: 0.045 },
  "new-york":    { name: "New York",      type: "brackets", deduction: 8000, brackets: [[8500,0.04],[11700,0.045],[13900,0.0525],[21500,0.055],[1075000,0.0632],[5000000,0.0685],[25000000,0.099]] },
  "north-carolina":{ name: "North Carolina", type: "flat", rate: 0.0425 },
  "north-dakota":{ name: "North Dakota",  type: "flat", rate: 0.025 },
  ohio:        { name: "Ohio",          type: "brackets", deduction: 0, brackets: [[26000,0.02705]] },
  oklahoma:    { name: "Oklahoma",      type: "flat", rate: 0.0475 },
  oregon:      { name: "Oregon",        type: "brackets", deduction: 0, brackets: [[1900,0.05],[4600,0.07],[9300,0.09],[9300,0.099]] },
  pennsylvania:{ name: "Pennsylvania",  type: "flat", rate: 0.0307 },
  "rhode-island":{ name: "Rhode Island",  type: "brackets", deduction: 0, brackets: [[4900,0.03],[6800,0.04],[7800,0.05],[9200,0.055],[129500,0.058],[129500,0.059]] },
  "south-carolina":{ name: "South Carolina", type: "brackets", deduction: 0, brackets: [[3390,0.00],[16950,0.03],[84650,0.04],[84650,0.06],[169300,0.07]] },
  "south-dakota":{ name: "South Dakota", type: "none" },
  tennessee:   { name: "Tennessee",     type: "none" },
  texas:       { name: "Texas",         type: "none" },
  utah:        { name: "Utah",          type: "flat", rate: 0.0465 },
  vermont:     { name: "Vermont",       type: "brackets", deduction: 0, brackets: [[4500,0.038],[10500,0.0425],[16300,0.0525],[20500,0.06],[26300,0.065],[26300,0.0685]] },
  virginia:    { name: "Virginia",      type: "brackets", deduction: 0, brackets: [[5000,0.02],[17000,0.03],[17000,0.05],[17000,0.0575]] },
  washington:  { name: "Washington",    type: "none" },
  "west-virginia":{ name: "West Virginia", type: "brackets", deduction: 0, brackets: [[10000,0.03],[25000,0.04],[40000,0.045],[60000,0.06]] },
  wisconsin:   { name: "Wisconsin",     type: "brackets", deduction: 0, brackets: [[12960,0.038],[25730,0.055],[30430,0.0773],[30430,0.0873]] },
  wyoming:     { name: "Wyoming",       type: "none" }
};
