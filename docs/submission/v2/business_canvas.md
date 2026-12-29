# RiskEngine V2 business canvas

Working copy for the Best Business AI Agent entry. Section names follow the team's existing worksheet pending comparison with the authenticated form.

## 1. Customer and problem

A Dubai third-party logistics operator stores goods for several clients across multiple sites. After a fire, the operations lead has two questions while a warehouse remains inaccessible. Which customer orders can the network still fulfil? What stock can the team substantiate as present at the alarm? A dispatch, transfer or quality hold can change the answer.

## 2. Value proposition

RiskEngine puts the backup plan and preliminary stock schedule in the same review. An operations manager can see the daily shortfall, trace each exclusion to a receipt and approve a specific plan. The everyday entry point is a count discrepancy review. The same evidence discipline helps during a disruption.

## 3. Architecture and workflow

A React command centre sends an authenticated request to FastAPI. A LangGraph workflow reconciles movements, prioritises checks, computes eligible capacity and asks a model to choose between feasible fulfilment policies. A commander can reject the proposal and revise capacity. On approval, the system creates local assignments and drafts, orders outstanding evidence checks and records the decision in SQL.

## 4. Safety and oversight

A restricted warehouse contributes zero capacity. Reopening requires an independent authorised decision outside this product. The commander reviews saved quantities before any simulated assignment appears. Observers can inspect the result. Damage and insurance coverage remain unverified. The software neither investigates suspects nor contacts emergency teams, carriers, clients or insurers.

## 5. Data and integrations

The prototype accepts a single-product CSV with posted balances, counts, movement evidence and optional quality holds. The fire drill uses a separate synthetic snapshot for four products and two clients. A pilot would need an operator-authorised export, agreed field definitions and timestamps, access controls and an approved retention period. Start with read-only exports before evaluating any connector.

## 6. Evaluation and reliability

On 28 December 2026 the repository passed 192 backend and 93 frontend tests, including 28 backend and 17 frontend warehouse cases. In the [second saved replay](rehearsal.json), Gemini returned seven accepted decisions across four commands plus a checked instruction preview. Tests cover late receipts, invalid model choices, timeout fallback, cross-tenant access and stale approvals. These are software checks. Field accuracy, user adoption and time savings are unmeasured.

## 7. Market opportunity

Start with Dubai multi-client logistics operators that have spare compatible capacity at another location. A [May 2026 Jafza opening](https://www.mediaoffice.ae/en/news/2026/may/20-05/gallega-global-logistics-opens-logistics-hub-at-jafza) illustrates the operating model. Validate the reachable market by listing operators, verifying eligible sites and interviewing operations directors. Twenty operators with five sites each would represent 100 site subscriptions. That is a sales scenario, not a market census.

## 8. Customer validation

Mentor feedback redirected the project from emergency routing to business recovery. Site access now stays restricted without a fixed date, and a quality hold stays distinct from a count variance. The team has no recorded field trials or consented operator quotes yet. Use the [pilot worksheet](validation.md) to collect real reactions, obstacles and changes.

## 9. Business model and unit economics

Test AED 1,000 per active site per month for a standard export and shared support. This is a proposed price. At ten sites the illustrative subscription is AED 10,000 monthly or AED 120,000 annually.

| Illustrative monthly assumption | AED |
| --- | ---: |
| Model usage budget per site | 80 |
| Storage and hosting per site | 70 |
| Direct support per site | 150 |
| Contribution per site before fixed costs | 700 |
| Shared engineering, sales and administration | 35,000 |

At 50 active sites, 50 × AED 700 covers the assumed fixed monthly spend. At 100 sites, annual subscription revenue would be AED 1.2 million. Monthly contribution after the assumed fixed spend would be AED 35,000. At AED 500 variable cost per site, break-even rises to 70 sites. Figures exclude setup costs, discounts, taxes and churn. No revenue, verified cost or profitability is claimed. Track actual tokens, compute, storage, support time and onboarding effort in the pilot.

## 10. Go-to-market

Invite one Dubai operator to run a four-week, read-only pilot across two sites. Agree on a count review, a simulated closure and a baseline using the customer's current tools. Compare preparation time, incorrect exclusions, uncovered orders and approval errors. Ask the buyer to assess the proposed price against measured improvements. Expand within the same operator if the pilot meets agreed criteria.

## 11. Team and execution

Shashank S, Misbah and Vaibhav M S built the project around the existing RiskEngine command centre. The team can demonstrate a live agent workflow, traceable records and a versioned approval boundary. A logistics partner must still verify source data, service priorities and operational procedures.

## 12. Twelve-month roadmap

Months 1–3 focus on interviews, a data agreement and baseline tests. Months 4–6 cover a two-site pilot, measured costs and review of access controls. Months 7–9 add one approved read-only connector and event history if the pilot warrants it. Months 10–12 test repeatability with a second operator. Extend to further sectors only after validating their handling, valuation and evidence rules.
