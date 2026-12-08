/* Mandi deduction calculator — DOM wiring. All arithmetic lives in mandi.js. No network. */
(function () {
  "use strict";
  var M = window.Mandi;
  var KEY = "omsme-mandi-deductions-v1";
  var $ = function (id) { return document.getElementById(id); };
  var FIELDS = ["farmer", "trader", "commodity", "mandi", "date", "slipNo", "rate", "bags", "weighed", "tarePerBag",
    "moistureActual", "moistureStandard", "moistureMethod", "dockageActual", "dockageAllowed", "received"];

  // Example sale only — every number is editable and none is a notified rate.
  function defaults() {
    return {
      rateBasis: "qtl", rate: "2400", bags: "50", weighed: "2512.4", tarePerBag: "0.6",
      moistureActual: "14", moistureStandard: "12", moistureMethod: "dry",
      dockageActual: "2", dockageAllowed: "1", received: "",
      farmer: "", trader: "", commodity: "", mandi: "", date: "", slipNo: "",
      charges: [
        { label: "Commission (arhat / adat)", basis: "pct", amount: "2", bearer: "farmer" },
        { label: "Hamali (loading / unloading)", basis: "bag", amount: "10", bearer: "farmer" },
        { label: "Weighing (tulai)", basis: "bag", amount: "3", bearer: "farmer" },
        { label: "Market fee (mandi shulk)", basis: "pct", amount: "1", bearer: "buyer" }
      ]
    };
  }

  function load() {
    var fromLink = M.decodeState(location.hash);
    if (fromLink) return Object.assign(defaults(), fromLink);
    try {
      var saved = M.sanitizeState(JSON.parse(localStorage.getItem(KEY)));
      if (saved) return Object.assign(defaults(), saved);
    } catch (e) { /* no or bad saved state: start from the example */ }
    return defaults();
  }
  var S = load();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage blocked: page still works */ } }

  // ---------- inputs ----------
  FIELDS.forEach(function (id) {
    var el = $(id);
    el.value = S[id] || "";
    el.addEventListener("input", function () { S[id] = el.value; update(); });
  });

  var basisBtns = document.querySelectorAll("[data-basis]");
  function paintBasis() {
    basisBtns.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-basis") === S.rateBasis ? "true" : "false"); });
    $("rate-suf").textContent = S.rateBasis === "kg" ? "/kg" : "/qtl";
  }
  basisBtns.forEach(function (b) {
    b.addEventListener("click", function () { S.rateBasis = b.getAttribute("data-basis"); paintBasis(); update(); });
  });

  // ---------- charges table (built with DOM nodes; user text never goes through innerHTML) ----------
  var tbody = document.querySelector("#charges tbody");
  function opt(sel, value, text, cur) {
    var o = document.createElement("option");
    o.value = value; o.textContent = text; o.selected = value === cur;
    sel.appendChild(o);
  }
  function renderCharges() {
    tbody.textContent = "";
    S.charges.forEach(function (c, i) {
      var tr = document.createElement("tr");
      var n = i + 1;

      var label = document.createElement("input");
      label.type = "text"; label.value = c.label; label.maxLength = 120; label.setAttribute("aria-label", "Charge " + n + " name");
      label.addEventListener("input", function () { c.label = label.value; update(); });

      var basis = document.createElement("select");
      basis.setAttribute("aria-label", "Charge " + n + " how charged");
      Object.keys(M.BASES).forEach(function (k) { opt(basis, k, M.BASES[k], c.basis); });
      basis.addEventListener("change", function () { c.basis = basis.value; update(); });

      var amt = document.createElement("input");
      amt.type = "text"; amt.inputMode = "decimal"; amt.value = c.amount; amt.setAttribute("aria-label", "Charge " + n + " rate or amount");
      amt.addEventListener("input", function () { c.amount = amt.value; update(); });

      var who = document.createElement("select");
      who.setAttribute("aria-label", "Charge " + n + " who pays");
      opt(who, "farmer", "Farmer", c.bearer); opt(who, "buyer", "Buyer", c.bearer);
      who.addEventListener("change", function () { c.bearer = who.value; update(); });

      var rm = document.createElement("button");
      rm.type = "button"; rm.className = "btn ghost rm"; rm.textContent = "✕";
      rm.setAttribute("aria-label", "Remove charge " + n);
      rm.addEventListener("click", function () { S.charges.splice(i, 1); renderCharges(); update(); });

      [label, basis, amt, who, rm].forEach(function (el, k) {
        var td = document.createElement("td");
        if (k === 2) td.className = "num";
        td.appendChild(el); tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    $("add").disabled = S.charges.length >= 30;
  }
  $("add").addEventListener("click", function () {
    S.charges.push({ label: "", basis: "flat", amount: "", bearer: "farmer" });
    renderCharges(); update();
    var inputs = tbody.querySelectorAll("tr:last-child input");
    if (inputs.length) inputs[0].focus();
  });

  // ---------- result ----------
  var bd = document.querySelector("#breakdown tbody");
  function row(label, value, cls, why) {
    var tr = document.createElement("tr");
    if (cls) tr.className = cls;
    var a = document.createElement("td"), b = document.createElement("td");
    a.textContent = label;
    if (why) { var s = document.createElement("span"); s.className = "why"; s.textContent = why; a.appendChild(s); }
    b.className = "num"; b.textContent = value;
    tr.appendChild(a); tr.appendChild(b); bd.appendChild(tr);
  }
  function list(el, items) {
    el.textContent = "";
    items.forEach(function (t) { var li = document.createElement("li"); li.textContent = t; el.appendChild(li); });
  }

  var lastSlip = "";
  function update() {
    save();
    var v = M.validate(S);
    var errBox = $("errors");
    bd.textContent = "";
    list($("notes"), v.notes);
    if (!v.input) {
      errBox.hidden = false; errBox.textContent = "Fix these to see the result:";
      var ul = document.createElement("ul"); errBox.appendChild(ul); list(ul, v.errors);
      $("net").textContent = "—"; $("net-sub").textContent = "—"; $("verdict").hidden = true;
      $("slip").textContent = ""; lastSlip = "";
      return;
    }
    errBox.hidden = true;
    var i = v.input, r = M.compute(i), f = M.formatINR, kg = M.formatKg, p = M.formatPct;
    var rateTxt = f(i.rate) + (i.rateBasis === "kg" ? "/kg" : "/qtl");

    $("net").textContent = f(r.net);
    $("net-sub").textContent = r.realisedPerQtl == null ? "—" :
      "Realised " + f(r.realisedPerQtl) + "/qtl on the produce you brought · total cuts " + f(r.totalCut) + (r.cutShareBp == null ? "" : " (" + p(r.cutShareBp) + ")");

    var vd = $("verdict");
    if (r.diff == null) vd.hidden = true;
    else {
      vd.hidden = false;
      vd.className = "verdict " + (r.diff < 0n ? "short" : "ok");
      vd.textContent = r.diff === 0n ? "You were paid exactly the calculated net." :
        r.diff < 0n ? "You were paid " + f(-r.diff) + " less than the calculated net." :
        "You were paid " + f(r.diff) + " more than the calculated net.";
    }

    row("Weight", "", "head");
    row("Weighed (with bags)", kg(r.weights.weighed));
    if (r.weights.tare > 0n) row("− Bag weight", kg(r.weights.tare), null, i.bags + " bags × " + kg(i.tarePerBag));
    row("Produce weight", kg(r.weights.produce), "sub");
    if (r.weights.moisture > 0n) row("− Moisture cut", kg(r.weights.moisture), null,
      p(i.moistureActual) + " vs " + p(i.moistureStandard) + " standard · worth " + f(r.weightValues.moisture));
    if (r.weights.dockage > 0n) row("− Dockage cut", kg(r.weights.dockage), null,
      p(i.dockageActual) + " vs " + p(i.dockageAllowed) + " allowed · worth " + f(r.weightValues.dockage));
    row("Payable weight", kg(r.weights.payable), "total");

    row("Money", "", "head");
    row("Sale value", f(r.saleValue), null, kg(r.weights.payable) + " × " + rateTxt);
    r.lines.forEach(function (l) {
      if (l.bearer === "farmer") row("− " + l.label, f(l.amount), null, M.basisText(l));
    });
    row("Net payable to farmer", f(r.net), "total" + (r.net < 0n ? " neg" : ""));
    var buyer = r.lines.filter(function (l) { return l.bearer === "buyer"; });
    if (buyer.length) {
      row("Paid by the buyer, not cut from you", "", "head");
      buyer.forEach(function (l) { row(l.label, f(l.amount), "buyer", M.basisText(l)); });
      row("Buyer's total cost", f(r.buyerPays), "sub");
    }
    if (r.net < 0n) list($("notes"), v.notes.concat(["Charges are larger than the sale value — check the amounts."]));

    lastSlip = M.slipText(S, i, r);
    $("slip").textContent = lastSlip;
  }

  // ---------- actions ----------
  function say(msg) { $("status").textContent = msg; }
  function copy(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { say(done); }, function () { say("Copy blocked — select the slip text below and copy it."); });
    } else say("Copy not available — select the slip text below and copy it.");
  }
  $("share").addEventListener("click", function () {
    if (!lastSlip) { say("Fix the inputs first."); return; }
    if (navigator.share) navigator.share({ text: lastSlip }).catch(function () { /* user closed the share sheet */ });
    else copy(lastSlip, "Slip copied — paste it into WhatsApp or SMS.");
  });
  $("link").addEventListener("click", function () {
    var url = location.href.split("#")[0] + "#" + M.encodeState(S);
    history.replaceState(null, "", url);
    copy(url, "Link copied. Anyone who opens it sees this calculation.");
  });
  $("print").addEventListener("click", function () { window.print(); });
  $("reset").addEventListener("click", function () {
    S = defaults();
    FIELDS.forEach(function (id) { $(id).value = S[id]; });
    if (location.hash) history.replaceState(null, "", location.href.split("#")[0]);
    paintBasis(); renderCharges(); update(); say("Reset to the example sale.");
  });

  paintBasis();
  renderCharges();
  update();
})();
