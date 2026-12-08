/* Mandi deduction transparency calculator — pure logic, no DOM, no network.
   Money is BigInt paise. Weights are BigInt grams. Percentages are BigInt basis
   points (100n = 1.00%). Works as a browser global (window.Mandi) and as a
   CommonJS module for node --test. */
(function (root) {
  "use strict";

  var BP = 10000n;          // basis points in 100%
  var G_PER_QTL = 100000n;  // grams in one quintal (100 kg)
  var G_PER_KG = 1000n;

  // ---------- parsing (exact, no floats) ----------
  // Non-negative decimal string -> BigInt scaled by 10^dp. "" -> 0n; invalid -> null.
  function parseScaled(text, dp) {
    var t = String(text == null ? "" : text).trim().replace(/,/g, "");
    if (t === "") return 0n;
    var m = /^(\d*)(?:\.(\d*))?$/.exec(t);
    if (!m || (m[1] === "" && !m[2])) return null;
    var frac = m[2] || "";
    var v = BigInt((m[1] || "0") + (frac + "0".repeat(dp)).slice(0, dp));
    if (frac.length > dp && frac.charCodeAt(dp) >= 53) v += 1n; // half-up on first dropped digit
    return v;
  }
  function parseMoney(t) { return parseScaled(t, 2); } // rupees -> paise
  function parseKg(t) { return parseScaled(t, 3); }    // kg -> grams
  function parsePct(t) { return parseScaled(t, 2); }   // percent -> basis points
  function parseCount(t) {
    var s = String(t == null ? "" : t).trim();
    if (s === "") return 0n;
    return /^\d+$/.test(s) ? BigInt(s) : null;
  }

  // Integer division rounded half away from zero; d > 0.
  function divRound(n, d) {
    if (d <= 0n) throw new RangeError("divRound: divisor must be positive");
    if (n < 0n) return -divRound(-n, d);
    return (n * 2n + d) / (2n * d);
  }
  function max0(x) { return x < 0n ? 0n : x; }

  // ---------- formatting ----------
  function groupIN(digits) {
    if (digits.length <= 3) return digits;
    return digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + digits.slice(-3);
  }
  // Paise -> "₹1,23,456.78" (Indian digit grouping).
  function formatINR(paise, noSymbol) {
    var neg = paise < 0n, a = neg ? -paise : paise;
    var r = groupIN((a / 100n).toString()), p = (a % 100n).toString().padStart(2, "0");
    return (neg ? "-" : "") + (noSymbol ? "" : "₹") + r + "." + p;
  }
  // Grams -> "2,512.4 kg" (trailing zeros trimmed).
  function formatKg(g) {
    var neg = g < 0n, a = neg ? -g : g;
    var f = (a % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
    return (neg ? "-" : "") + groupIN((a / 1000n).toString()) + (f ? "." + f : "") + " kg";
  }
  // Basis points -> "2.5%".
  function formatPct(bp) {
    var neg = bp < 0n, a = neg ? -bp : bp;
    var f = (a % 100n).toString().padStart(2, "0").replace(/0+$/, "");
    return (neg ? "-" : "") + (a / 100n).toString() + (f ? "." + f : "") + "%";
  }

  // ---------- the calculation ----------
  var BASES = { pct: "% of sale value", qtl: "₹ per quintal", bag: "₹ per bag", flat: "₹ lump sum" };

  // Value of `g` grams at `rate` paise per quintal or per kg.
  function valueOf(g, rate, rateBasis) {
    return divRound(g * rate, rateBasis === "kg" ? G_PER_KG : G_PER_QTL);
  }

  // One charge line -> paise. pct uses bp on sale value; qtl uses weighed produce weight.
  function chargeAmount(d, ctx) {
    switch (d.basis) {
      case "pct": return divRound(ctx.saleValue * d.amount, BP);
      case "qtl": return divRound(ctx.produceG * d.amount, G_PER_QTL);
      case "bag": return ctx.bags * d.amount;
      default: return d.amount;
    }
  }

  // Moisture shrink on `produceG` for an excess over the standard.
  // dry: weight that would leave the lot drying down to standard = W*(Ma-Ms)/(100-Ms)
  // flat: W*(Ma-Ms)/100, one percent of weight per point of excess moisture.
  function moistureCut(produceG, actualBp, standardBp, method) {
    var excess = max0(actualBp - standardBp);
    if (excess === 0n) return 0n;
    return method === "flat" ? divRound(produceG * excess, BP) : divRound(produceG * excess, BP - standardBp);
  }

  /* input: { rateBasis:"qtl"|"kg", rate, bags, weighed, tarePerBag,
              moistureActual, moistureStandard, moistureMethod:"dry"|"flat",
              dockageActual, dockageAllowed,
              charges:[{label, basis, amount, bearer:"farmer"|"buyer"}], received|null }
     All numbers are BigInt in minor units. Assumes `input` already passed validate(). */
  function compute(input) {
    var tareG = input.bags * input.tarePerBag;
    var produceG = max0(input.weighed - tareG);
    var moistG = moistureCut(produceG, input.moistureActual, input.moistureStandard, input.moistureMethod);
    var dockG = divRound(produceG * max0(input.dockageActual - input.dockageAllowed), BP);
    var payableG = max0(produceG - moistG - dockG);

    var headlineValue = valueOf(produceG, input.rate, input.rateBasis); // every kg you brought, at the rate
    var saleValue = valueOf(payableG, input.rate, input.rateBasis);     // what the bill is built on
    var ctx = { saleValue: saleValue, produceG: produceG, bags: input.bags };

    var farmerTotal = 0n, buyerTotal = 0n;
    var lines = input.charges.map(function (d) {
      var amt = chargeAmount(d, ctx);
      if (d.bearer === "buyer") buyerTotal += amt; else farmerTotal += amt;
      return { label: d.label, basis: d.basis, rate: d.amount, bearer: d.bearer === "buyer" ? "buyer" : "farmer", amount: amt };
    });

    var net = saleValue - farmerTotal;
    var lostToWeight = headlineValue - saleValue;
    var totalCut = headlineValue - net; // weight cuts + money cuts, against the headline value
    return {
      weights: { weighed: input.weighed, tare: tareG, produce: produceG, moisture: moistG, dockage: dockG, payable: payableG },
      weightValues: { moisture: valueOf(moistG, input.rate, input.rateBasis), dockage: valueOf(dockG, input.rate, input.rateBasis) },
      headlineValue: headlineValue,
      saleValue: saleValue,
      lostToWeight: lostToWeight,
      lines: lines,
      farmerTotal: farmerTotal,
      buyerTotal: buyerTotal,
      buyerPays: saleValue + buyerTotal,
      net: net,
      totalCut: totalCut,
      cutShareBp: headlineValue > 0n ? divRound(totalCut * BP, headlineValue) : null,
      realisedPerQtl: produceG > 0n ? divRound(net * G_PER_QTL, produceG) : null,
      received: input.received,
      diff: input.received == null ? null : input.received - net
    };
  }

  // ---------- form strings -> validated input ----------
  /* raw: { rateBasis, rate, bags, weighed, tarePerBag, moistureActual, moistureStandard,
            moistureMethod, dockageActual, dockageAllowed, received,
            charges:[{label, basis, amount, bearer}] }  (all strings)
     -> { input, errors:[string], notes:[string] } ; input is null when errors exist. */
  function validate(raw) {
    var errors = [], notes = [];
    function need(v, msg) { if (v == null) errors.push(msg); return v == null ? 0n : v; }
    function pct(v, msg) { v = need(v, msg); if (v > BP) errors.push(msg); return v; }

    var rateBasis = raw.rateBasis === "kg" ? "kg" : "qtl";
    var rate = need(parseMoney(raw.rate), "Rate must be a number like 2400 or 2400.50.");
    var bags = need(parseCount(raw.bags), "Number of bags must be a whole number.");
    var weighed = need(parseKg(raw.weighed), "Weighed weight must be in kg, like 2512.4.");
    var tarePerBag = need(parseKg(raw.tarePerBag), "Bag weight (tare) must be in kg, like 0.6.");
    var ma = pct(parsePct(raw.moistureActual), "Measured moisture must be a percentage from 0 to 100.");
    var ms = pct(parsePct(raw.moistureStandard), "Standard moisture must be a percentage from 0 to 100.");
    var da = pct(parsePct(raw.dockageActual), "Measured dockage must be a percentage from 0 to 100.");
    var dl = pct(parsePct(raw.dockageAllowed), "Allowed dockage must be a percentage from 0 to 100.");
    var method = raw.moistureMethod === "flat" ? "flat" : "dry";

    if (rate === 0n && !errors.length) errors.push("Enter the rate you were quoted.");
    if (weighed === 0n && !errors.length) errors.push("Enter the weight shown on the weighing slip.");
    if (ms >= BP && method === "dry") errors.push("Standard moisture must be below 100% for the dry-matter method.");
    if (bags * tarePerBag > weighed && !errors.length) errors.push("Bag weight × bags (" + formatKg(bags * tarePerBag) + ") is more than the weighed weight.");
    if (ma > 0n && ma <= ms) notes.push("Measured moisture is within the standard, so no moisture cut applies.");
    if (da > 0n && da <= dl) notes.push("Measured dockage is within the allowance, so no dockage cut applies.");

    var charges = [];
    (raw.charges || []).forEach(function (c, i) {
      var label = String(c.label || "").trim() || "Charge " + (i + 1);
      var basis = BASES[c.basis] ? c.basis : "flat";
      var amt = basis === "pct" ? parsePct(c.amount) : parseMoney(c.amount);
      if (amt == null) { errors.push("“" + label + "”: amount must be a number."); return; }
      if (basis === "pct" && amt > BP) { errors.push("“" + label + "”: a percentage cannot exceed 100."); return; }
      if (amt === 0n) return; // blank rows are skipped, not shown on the slip
      charges.push({ label: label, basis: basis, amount: amt, bearer: c.bearer === "buyer" ? "buyer" : "farmer" });
    });

    var received = null;
    if (String(raw.received || "").trim() !== "") {
      received = parseMoney(raw.received);
      if (received == null) { errors.push("Amount actually paid must be a number."); received = null; }
    }

    if (errors.length) return { input: null, errors: errors, notes: notes };
    return {
      input: {
        rateBasis: rateBasis, rate: rate, bags: bags, weighed: weighed, tarePerBag: tarePerBag,
        moistureActual: ma, moistureStandard: ms, moistureMethod: method,
        dockageActual: da, dockageAllowed: dl, charges: charges, received: received
      },
      errors: errors, notes: notes
    };
  }

  // ---------- slip ----------
  function basisText(line) {
    if (line.basis === "pct") return formatPct(line.rate) + " of sale value";
    if (line.basis === "qtl") return formatINR(line.rate) + "/qtl";
    if (line.basis === "bag") return formatINR(line.rate) + "/bag";
    return "lump sum";
  }

  // Plain-text itemised slip for WhatsApp/SMS. meta: { farmer, trader, mandi, commodity, date, slipNo }
  function slipText(meta, input, r) {
    var L = [], m = meta || {};
    var rateTxt = formatINR(input.rate) + (input.rateBasis === "kg" ? "/kg" : "/quintal");
    L.push("MANDI SALE CHECK" + (m.commodity ? " — " + m.commodity : ""));
    if (m.mandi) L.push("Mandi: " + m.mandi);
    if (m.date) L.push("Date: " + m.date + (m.slipNo ? "   Slip/lot: " + m.slipNo : ""));
    else if (m.slipNo) L.push("Slip/lot: " + m.slipNo);
    if (m.farmer) L.push("Farmer: " + m.farmer);
    if (m.trader) L.push("Trader / commission agent: " + m.trader);
    L.push("");
    L.push("WEIGHT");
    L.push("Weighed: " + formatKg(r.weights.weighed) + (input.bags > 0n ? " (" + input.bags + " bags)" : ""));
    if (r.weights.tare > 0n) L.push("− Bag weight: " + formatKg(r.weights.tare));
    if (r.weights.moisture > 0n) L.push("− Moisture cut (" + formatPct(input.moistureActual) + " vs " + formatPct(input.moistureStandard) + "): " + formatKg(r.weights.moisture));
    if (r.weights.dockage > 0n) L.push("− Dockage cut (" + formatPct(input.dockageActual) + " vs " + formatPct(input.dockageAllowed) + " allowed): " + formatKg(r.weights.dockage));
    L.push("= Payable weight: " + formatKg(r.weights.payable));
    L.push("");
    L.push("MONEY");
    L.push("Sale value: " + formatKg(r.weights.payable) + " × " + rateTxt + " = " + formatINR(r.saleValue));
    r.lines.forEach(function (l) {
      if (l.bearer === "farmer") L.push("− " + l.label + " (" + basisText(l) + "): " + formatINR(l.amount));
    });
    L.push("= NET PAYABLE TO FARMER: " + formatINR(r.net));
    var buyer = r.lines.filter(function (l) { return l.bearer === "buyer"; });
    if (buyer.length) {
      L.push("");
      L.push("Paid by buyer, NOT to be cut from farmer:");
      buyer.forEach(function (l) { L.push("  " + l.label + " (" + basisText(l) + "): " + formatINR(l.amount)); });
    }
    L.push("");
    if (r.realisedPerQtl != null) L.push("Realised: " + formatINR(r.realisedPerQtl) + "/quintal on " + formatKg(r.weights.produce) + " of produce");
    if (r.cutShareBp != null) L.push("Total cuts: " + formatINR(r.totalCut) + " (" + formatPct(r.cutShareBp) + " of " + formatINR(r.headlineValue) + ")");
    if (r.diff != null) {
      L.push("Actually paid: " + formatINR(r.received));
      L.push(r.diff === 0n ? "Matches the calculation." : r.diff < 0n ? "SHORT by " + formatINR(-r.diff) : "Paid " + formatINR(r.diff) + " more than calculated");
    }
    L.push("");
    L.push("Worked out with Open MSME mandi deduction calculator. Rates are as entered — check your mandi's notified charges.");
    return L.join("\n");
  }

  // ---------- share link (state in the URL fragment; never sent to a server) ----------
  var KEYS = ["rateBasis", "rate", "bags", "weighed", "tarePerBag", "moistureActual", "moistureStandard",
    "moistureMethod", "dockageActual", "dockageAllowed", "received",
    "farmer", "trader", "mandi", "commodity", "date", "slipNo"];
  var MAX_CHARGES = 30, MAX_LEN = 120;

  function clip(v) { return String(v == null ? "" : v).slice(0, MAX_LEN); }

  // Keep only known string fields, length-capped. Safe on any parsed JSON.
  function sanitizeState(obj) {
    var out = {};
    if (!obj || typeof obj !== "object") return null;
    KEYS.forEach(function (k) { if (typeof obj[k] === "string" || typeof obj[k] === "number") out[k] = clip(obj[k]); });
    out.charges = Array.isArray(obj.charges) ? obj.charges.slice(0, MAX_CHARGES).filter(function (c) { return c && typeof c === "object"; }).map(function (c) {
      return { label: clip(c.label), basis: BASES[c.basis] ? c.basis : "flat", amount: clip(c.amount), bearer: c.bearer === "buyer" ? "buyer" : "farmer" };
    }) : [];
    return out;
  }
  function encodeState(state) { return "d=" + encodeURIComponent(JSON.stringify(sanitizeState(state))); }
  function decodeState(hash) {
    var h = String(hash || "").replace(/^#/, "");
    if (h.slice(0, 2) !== "d=") return null;
    try { return sanitizeState(JSON.parse(decodeURIComponent(h.slice(2)))); } catch (e) { return null; }
  }

  var api = {
    parseScaled: parseScaled, parseMoney: parseMoney, parseKg: parseKg, parsePct: parsePct, parseCount: parseCount,
    divRound: divRound, formatINR: formatINR, formatKg: formatKg, formatPct: formatPct,
    moistureCut: moistureCut, compute: compute, validate: validate, slipText: slipText, basisText: basisText,
    encodeState: encodeState, decodeState: decodeState, sanitizeState: sanitizeState, BASES: BASES
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Mandi = api;
})(typeof window !== "undefined" ? window : this);
