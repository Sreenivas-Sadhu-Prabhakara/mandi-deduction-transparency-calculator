"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../assets/mandi.js");

// The worked example used on the page and in the README.
function exampleRaw(over) {
  return Object.assign({
    rateBasis: "qtl", rate: "2400", bags: "50", weighed: "2512.4", tarePerBag: "0.6",
    moistureActual: "14", moistureStandard: "12", moistureMethod: "dry",
    dockageActual: "2", dockageAllowed: "1", received: "",
    charges: [
      { label: "Commission", basis: "pct", amount: "2", bearer: "farmer" },
      { label: "Hamali", basis: "bag", amount: "10", bearer: "farmer" },
      { label: "Weighing", basis: "bag", amount: "3", bearer: "farmer" },
      { label: "Market fee", basis: "pct", amount: "1", bearer: "buyer" }
    ]
  }, over || {});
}
function run(over) {
  const v = M.validate(exampleRaw(over));
  assert.deepEqual(v.errors, []);
  return { input: v.input, r: M.compute(v.input), notes: v.notes };
}

test("parsers are exact and reject bad input", () => {
  assert.equal(M.parseMoney("2,400.5"), 240050n);
  assert.equal(M.parseMoney("0.005"), 1n);
  assert.equal(M.parseMoney(""), 0n);
  assert.equal(M.parseMoney("-5"), null);
  assert.equal(M.parseMoney("1e3"), null);
  assert.equal(M.parseKg("2512.4"), 2512400n);
  assert.equal(M.parseKg("0.6"), 600n);
  assert.equal(M.parsePct("14"), 1400n);
  assert.equal(M.parsePct("1.25"), 125n);
  assert.equal(M.parseCount("50"), 50n);
  assert.equal(M.parseCount("2.5"), null);
});

test("formatters use Indian grouping without floats", () => {
  assert.equal(M.formatINR(5582523n), "₹55,825.23");
  assert.equal(M.formatINR(1234567890n), "₹1,23,45,678.90");
  assert.equal(M.formatINR(-150n), "-₹1.50");
  assert.equal(M.formatKg(2401158n), "2,401.158 kg");
  assert.equal(M.formatKg(2512400n), "2,512.4 kg");
  assert.equal(M.formatKg(30000n), "30 kg");
  assert.equal(M.formatPct(630n), "6.3%");
  assert.equal(M.formatPct(200n), "2%");
});

test("divRound rounds half away from zero", () => {
  assert.equal(M.divRound(5n, 2n), 3n);
  assert.equal(M.divRound(4n, 3n), 1n);
  assert.equal(M.divRound(-5n, 2n), -3n);
  assert.throws(() => M.divRound(1n, 0n), RangeError);
});

test("moisture cut: dry-matter vs flat method", () => {
  // 2482.4 kg at 14% vs 12% standard
  assert.equal(M.moistureCut(2482400n, 1400n, 1200n, "dry"), 56418n);  // W*2/88
  assert.equal(M.moistureCut(2482400n, 1400n, 1200n, "flat"), 49648n); // W*2/100
  assert.equal(M.moistureCut(2482400n, 1100n, 1200n, "dry"), 0n);      // under standard: no cut
  // Dry-matter check: 1000 kg at 20% dried to 10% leaves 888.889 kg of the same dry matter.
  assert.equal(M.moistureCut(1000000n, 2000n, 1000n, "dry"), 111111n);
});

test("worked example: weights, sale value, charges and net", () => {
  const { r } = run();
  assert.equal(r.weights.tare, 30000n);
  assert.equal(r.weights.produce, 2482400n);
  assert.equal(r.weights.moisture, 56418n);
  assert.equal(r.weights.dockage, 24824n);
  assert.equal(r.weights.payable, 2401158n);
  assert.equal(r.headlineValue, 5957760n);   // ₹59,577.60 for all produce at ₹2,400/qtl
  assert.equal(r.saleValue, 5762779n);       // ₹57,627.79 on payable weight
  assert.deepEqual(r.lines.map((l) => l.amount), [115256n, 50000n, 15000n, 57628n]);
  assert.equal(r.farmerTotal, 180256n);
  assert.equal(r.buyerTotal, 57628n);        // market fee shown, not deducted
  assert.equal(r.net, 5582523n);             // ₹55,825.23
  assert.equal(r.totalCut, 375237n);
  assert.equal(r.cutShareBp, 630n);
  assert.equal(r.realisedPerQtl, 224884n);   // ₹2,248.84 per quintal brought
  assert.equal(r.buyerPays, 5762779n + 57628n);
  // Identity: headline = net + weight cuts + farmer charges
  assert.equal(r.headlineValue, r.net + r.lostToWeight + r.farmerTotal);
});

test("moving a charge to the buyer raises the net by exactly that line", () => {
  const a = run().r;
  const raw = exampleRaw();
  raw.charges[0].bearer = "buyer";
  const b = M.compute(M.validate(raw).input);
  assert.equal(b.net - a.net, 115256n);
});

test("per-kg rate gives the same money as the equivalent per-quintal rate", () => {
  const q = run().r;
  const k = run({ rateBasis: "kg", rate: "24" }).r;
  assert.equal(k.saleValue, q.saleValue);
  assert.equal(k.net, q.net);
});

test("per-quintal charges use the weighed produce weight (after bag tare)", () => {
  const { r } = run({ charges: [{ label: "Weighing", basis: "qtl", amount: "5", bearer: "farmer" }] });
  assert.equal(r.lines[0].amount, 12412n); // 24.824 qtl × ₹5 = ₹124.12
});

test("amount actually paid is compared with the computed net", () => {
  assert.equal(run({ received: "55000" }).r.diff, 5500000n - 5582523n);
  assert.equal(run({ received: "55825.23" }).r.diff, 0n);
  assert.equal(run().r.diff, null);
});

test("validation: errors and notes", () => {
  assert.match(M.validate(exampleRaw({ rate: "" })).errors[0], /rate/i);
  assert.match(M.validate(exampleRaw({ weighed: "abc" })).errors[0], /kg/);
  assert.match(M.validate(exampleRaw({ bags: "4.5" })).errors[0], /whole/);
  assert.match(M.validate(exampleRaw({ moistureActual: "140" })).errors[0], /0 to 100/);
  assert.match(M.validate(exampleRaw({ tarePerBag: "60" })).errors[0], /more than the weighed/);
  assert.match(M.validate(exampleRaw({ charges: [{ label: "X", basis: "pct", amount: "120" }] })).errors[0], /exceed 100/);
  assert.match(M.validate(exampleRaw({ received: "lots" })).errors[0], /actually paid/);
  assert.equal(M.validate(exampleRaw({ rate: "" })).input, null);
  const v = M.validate(exampleRaw({ moistureActual: "11", dockageActual: "0.5" }));
  assert.equal(v.notes.length, 2);
  // Blank charge rows are dropped; unknown basis falls back to lump sum.
  const w = M.validate(exampleRaw({ charges: [{ label: "", basis: "pct", amount: "" }, { label: "Cash", basis: "zzz", amount: "100" }] }));
  assert.equal(w.input.charges.length, 1);
  assert.equal(w.input.charges[0].basis, "flat");
});

test("charges larger than the sale value give a negative net, not a crash", () => {
  const { r } = run({ charges: [{ label: "Advance recovery", basis: "flat", amount: "60000", bearer: "farmer" }] });
  assert.ok(r.net < 0n);
});

test("slip text itemises farmer cuts and lists buyer-borne charges separately", () => {
  const { input, r } = run({ received: "55000" });
  const s = M.slipText({ farmer: "R. Gowda", commodity: "Maize", mandi: "Davangere", date: "2026-12-08" }, input, r);
  assert.match(s, /Maize/);
  assert.match(s, /Payable weight: 2,401\.158 kg/);
  assert.match(s, /− Commission \(2% of sale value\): ₹1,152\.56/);
  assert.match(s, /− Hamali \(₹10\.00\/bag\): ₹500\.00/);
  assert.match(s, /NET PAYABLE TO FARMER: ₹55,825\.23/);
  assert.match(s, /NOT to be cut from farmer:\n  Market fee/);
  assert.match(s, /SHORT by ₹825\.23/);
  assert.ok(!/− Market fee/.test(s));
});

test("share state round-trips and is sanitised", () => {
  const state = exampleRaw({ farmer: "रमेश", received: "100" });
  const back = M.decodeState("#" + M.encodeState(state));
  assert.equal(back.farmer, "रमेश");
  assert.equal(back.charges.length, 4);
  assert.equal(back.charges[3].bearer, "buyer");
  assert.equal(M.decodeState("#d=%E0%A4"), null);           // malformed URI
  assert.equal(M.decodeState("#d=" + encodeURIComponent("[1")), null); // malformed JSON
  assert.equal(M.decodeState("#other"), null);
  const evil = M.decodeState("#d=" + encodeURIComponent(JSON.stringify({
    rate: "1".repeat(500), __proto__x: "x", charges: [{ label: "<b>", basis: "nope", amount: "1", bearer: "x" }, null]
  })));
  assert.equal(evil.rate.length, 120);
  assert.equal(evil.__proto__x, undefined);
  assert.deepEqual(evil.charges, [{ label: "<b>", basis: "flat", amount: "1", bearer: "farmer" }]);
});
