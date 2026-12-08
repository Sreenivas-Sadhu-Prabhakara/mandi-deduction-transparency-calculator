# Mandi deduction transparency calculator

A free, single-page calculator for farmers selling at APMC mandis in **India**. Enter the
rate you were quoted, the weight on the weighing slip and every cut — bag weight, moisture,
dockage, commission, hamali, weighing, market fee — and it works out the **net amount you
should actually be paid**, line by line, with an itemised slip you can share on WhatsApp,
send as a link, or print. Part of the **Open MSME** family of free, open-source tools for
micro and small businesses in India and the Philippines.

**Live tool:** <https://sreenivas-sadhu-prabhakara.github.io/mandi-deduction-transparency-calculator/>

## What it does

1. **Bag weight (tare)** — bags × weight of one empty bag is taken off the weighed weight,
   giving the *produce weight*.
2. **Moisture cut** — only moisture *above* the standard is cut. Two methods:
   - *Dry-matter equivalent*: `W × (measured − standard) ÷ (100 − standard)` — the water
     that would leave if the lot were dried to the standard.
   - *1% per point*: `W × (measured − standard) ÷ 100`.
3. **Dockage cut** — foreign matter above the allowance: `W × (measured − allowed) ÷ 100`.
   Moisture and dockage are both applied to the produce weight (both are measured on the
   produce as delivered).
4. **Sale value** = payable weight × rate (rate per quintal or per kg).
5. **Charges** — any number of lines, each charged as a % of sale value, ₹ per quintal of
   produce weight, ₹ per bag, or a lump sum, and each marked **Farmer** or **Buyer**. Only
   farmer-borne lines are deducted; buyer-borne lines are listed on the slip as "paid by
   buyer, not to be cut from farmer".
6. **Net payable** = sale value − farmer charges, plus the **realised rate** per quintal on
   the produce you brought and the **total cut** (weight + money) as a share of what the
   produce was worth at the quoted rate.
7. **Check what you were paid** — enter the amount actually received and it shows any
   shortfall or excess.

Worked example (the page's defaults): ₹2,400/qtl, 50 bags, 2,512.4 kg weighed, 0.6 kg per
bag, moisture 14% vs 12% (dry-matter), dockage 2% vs 1%, commission 2% and hamali ₹10/bag
and weighing ₹3/bag on the farmer, market fee 1% on the buyer → payable weight 2,401.158 kg,
sale value ₹57,627.79, **net payable ₹55,825.23**, realised ₹2,248.84/qtl.

All arithmetic is exact: money in integer paise, weight in grams, percentages in basis
points (BigInt), each line rounded half away from zero. Inputs are kept in this browser's
`localStorage`; the share link carries the calculation in the URL fragment (after `#`),
which browsers do not send to any server. The tool makes no network calls.

## Who it's for

Farmers and farmer producer organisations selling produce through commission agents or
traders at APMC mandis, and anyone helping them (extension workers, FPO staff) check a sale
bill before accepting payment.

## The named rules it implements

No rate is hard-coded. Charges and quality standards differ by state, market, crop and
season, so every one is a user input — check current rules at your mandi.

| Rule / source | What the tool does with it |
|---|---|
| Your **state's APMC Act and rules** (each state has its own Agricultural Produce Marketing Act) and the charges notified by the market committee | Market fee, commission, hamali and weighing are entered as you see them notified; each charge can be marked as borne by the farmer or the buyer, since who pays differs by state. |
| **Legal Metrology Act, 2009** (weights and measures used in trade must be verified) | Everything is computed from the weight on the weighing slip; the tool reminds that the scale should be verified and stamped. It cannot detect a wrong scale. |
| Moisture and foreign-matter standards in the buyer's / procurement specification | Entered as "standard" and "allowed" percentages (check current rules); only the excess is cut. |

## Install and run

Static page — no build step, no dependencies.

```sh
python3 -m http.server 8137   # then open http://localhost:8137/
```

Or open `index.html` directly. Tests (Node 18+):

```sh
node --test
```

The core logic is in `assets/mandi.js` (pure functions, also loadable as a CommonJS module);
`assets/app.js` wires it to the page; `test/mandi.test.cjs` covers parsing, rounding, both
moisture methods, the worked example, buyer/farmer allocation, per-kg vs per-quintal rates,
validation, the slip text and share-link sanitising.

## Scope and accuracy

- It is a **checking aid, not a legal document**. It computes what the numbers you enter
  imply; it does not know your state's notified rates or who must bear each charge.
- The default numbers are an **example sale**, not official rates.
- Moisture and dockage are applied to the same produce weight independently; some buyers
  apply them one after the other, which gives a slightly different figure. Grade-based price
  discounts, MSP procurement rules, GST, TDS and loan/advance adjustments are not modelled —
  add any such cut as its own lump-sum or per-quintal charge line.
- Per-quintal charges use the produce weight (weighed weight minus bag weight).
- One sale lot at a time; nothing is stored beyond this browser.

MIT licensed. Open MSME hub: <https://sreenivas-sadhu-prabhakara.github.io/openmsme/>
