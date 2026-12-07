# MediSync - Medicine Supply Intelligence

PromptWars x Technical Community University submission: *"The Last-Mile Healthcare Crisis: Preventing Essential Medicine Stockouts Before They Happen."*

MediSync predicts which medicines will run out (and when), finds stock that will expire unused, proposes safe transfers between facilities, plans purchases, and explains every recommendation in plain language. It runs entirely on simulated data.

## Run it
```bash
npm install
npm test          # 40 tests, Node's built-in runner, zero test dependencies
npm start         # builds to dist/ and serves http://localhost:8080
```

## How it works (decision pipeline)
| Step | Module | What it does |
|---|---|---|
| Forecast | `src/forecast.js` | Exponentially-weighted level + damped linear trend over 30 days of consumption; returns rate, % change, volatility, confidence |
| Simulate | `src/simulate.js` | Day-by-day FEFO inventory simulation: stock-out day, expiry waste, projected stock curve |
| Redistribute | `src/redistribute.js` | Greedy matching of at-risk facilities to donors; honours distance, ETA before stock-out, min shelf life, recipient can consume before expiry, donor safety stock, vehicle cap |
| Verify | `src/verify.js` | Independent safety checks shown beside each Approve button |
| Procure | `src/procurement.js` | Order-up-to level (lead time + review + safety stock), rounded to packs, urgency vs lead time |
| Explain | `src/explain.js` | Why / who / what-to-do generated from computed evidence |
| Orchestrate | `src/engine.js` | Pure `analyze(dataset, scenario)` |

The worked example from the brief is reproduced: Facility A runs out of Medicine X in ~4 days, Facility B holds stock that will expire, and a B -> A transfer proposal is generated for approval.

## Mapping to the judging parameters
| Parameter | Evidence |
|---|---|
| **Code Quality** | Small single-purpose ES modules; pure functions; all thresholds in `src/config.js`; JSDoc on public functions; deterministic seeded data; no frameworks or global state in the engine |
| **Security** | Strict dataset validation (`validateDataset`); DOM built only with `textContent`/text nodes (no `innerHTML`), allow-listed attributes in `src/dom.js`; strict CSP (`default-src 'none'`, no inline scripts); scenario inputs clamped; human approval required for transfers; automated scan for unsafe sinks in `tests/security.test.js` |
| **Efficiency** | Whole pipeline runs in milliseconds (20 pairs x 180-day simulation); binary search for transfer quantity; ~28 KB minified bundle, zero runtime dependencies; no network calls |
| **Testing** | 40 tests: forecasting, FEFO simulation, validation, worked example, constraint/conservation invariants, what-if, security and accessibility checks |
| **Accessibility** | Semantic landmarks, skip link, labelled controls, table captions and `scope`, status never conveyed by colour alone (icon + text), `aria-live` announcements, focus management, 44 px targets, chart has text description and data table, reduced-motion and forced-colors support |
| **Problem Statement Alignment** | One section per core feature (stock-out, expiry, redistribution, procurement, AI explanation) plus a what-if demand-surge scenario and an approval workflow for authorised personnel |

## Honest limitations
- "AI" here is explainable statistical forecasting plus constraint-based optimisation, not a large language model. An LLM could be added server-side to rephrase explanations; the numbers should still come from this engine.
- Data is simulated; the demo date is fixed (`SIM_TODAY`) so results are reproducible.
- Matching is greedy, not globally optimal; good enough for a handful of facilities, and a MILP solver is the natural next step.
