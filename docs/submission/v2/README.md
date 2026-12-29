# RiskEngine V2 submission checklist

**Local rehearsal build, 28 December 2026.** The team can rehearse the logistics demo today. The public entry remains unpublished. The project uses fictional warehouse records and keeps the commander responsible for the final decision.

[Dubai Chambers](https://www.dubaichambers.com/en/web/dubai-chamber-of-digital-economy/create-ai-agents) lists **28 December 2026** for the end of registration and **4 January 2027** for the end of the agent and pitch submission window. Check individual registrations today. The team brief gives a working cutoff of **11:59 pm GST on 4 January**, which is **1:29 am IST on 5 January**. Confirm the exact cutoff, required fields and media rules inside Howspace. The signed-in Submit form was unavailable for independent verification.

## Ready for rehearsal

| Material | Purpose |
| --- | --- |
| [Local launch and workflow](../../logistics-demo.md) | Run the app and check each role, scenario and expected result. |
| [14-slide rehearsal deck](RiskEngine-V2-Rehearsal.pptx) | Editable PowerPoint with speaker notes. The demo and tester sections still need real material. |
| [Recording scripts](video_scripts.md) | Two-minute demonstration and a six-minute pitch including the demonstration. |
| [Business canvas](business_canvas.md) | Twelve draft sections. Proposed price and costs are assumptions to test. |
| [Agent card](agent_card.md) | Thirteen draft answers, including implementation boundaries and provider usage. |
| [Dubai sources](sources.md) | Recent local evidence and direct competitor references with their limitations. |
| [Validation worksheet](validation.md) | A neutral four-task trial and a record for three to five consenting testers. |
| [First replay](live-replay.json) and [second replay](rehearsal.json) | Successful local Gemini rehearsals with a temporary database. Both capture only stage metadata. |

## What passed locally

On 28 December, **192 backend tests and 93 frontend tests** passed across the repository, including **28 backend and 17 frontend warehouse cases**. TypeScript and the production build passed. Vite warned about large chunks. The rehearsal slides reflect an earlier test checkpoint. The earlier V1 routing benchmarks do not measure warehouse recovery.

Both saved runs used Gemini 3.5 Flash Lite for seven decisions plus a separate successful capacity preview. During development other attempts used fallback. These selected examples demonstrate the live path. They do not estimate uptime or average response time.

| Synthetic command | First replay | Second replay |
| --- | ---: | ---: |
| Investigate discrepancy | 2.38 s | 7.94 s |
| Start fire drill | 4.20 s | 2.39 s |
| Replan | 0.93 s | 1.42 s |
| Confirm assignments | 2.31 s | 7.49 s |

The times measure individual API commands inside the test client. They exclude human review, browser rendering, the separate preview and network travel from a judge. The plan concerns business continuity. Emergency response runs independently.

## Remaining before submission

- [ ] Confirm every team member's registration. Compare the drafts against the current Howspace Submit page, including any length limits and the official slide numbering.
- [ ] Record three to five authentic reactions with permission. Replace the proposed tests in topic 7 with evidence, changes and retest results. The deck follows the repository outline of a cover, 12 topics and a closing page. Topic 7 is physical page 8.
- [ ] Record the real two-minute demo with the presenter visible. Embed it in topic 4, physical page 5. Verify playback on a second device.
- [ ] Confirm the buyer, pricing assumptions and budget with the team. Avoid unsupported claims about accuracy, profitability, time savings or insurance.
- [ ] With separate release approval, configure a public judge environment with isolated synthetic sessions, model spending limits and access controls. The local demo authentication setup is unsuitable for unrestricted production access. Check the hosting-through-6-May requirement against Howspace.
- [ ] After publication, test the judge URL signed out and generate the QR code from that exact URL. Use the same URL in the deck, project README, agent card, video and form. A loopback address is for local rehearsals only.
- [ ] Record the six-minute presenter pitch. Check sound, face visibility, duration and access to the unlisted link while signed out.
- [ ] Review the complete entry inside Howspace, submit with the team’s approval and retain the receipt. Aim to finish a day early.

## Rehearsal answers

**How do you get the data?** Use the operator's approved export. WH-02 accepts one product at a time. The WH-04 fire exercise loads editable synthetic records when a new run starts. Live ERP, warehouse and document connectors would require separate agreements and implementation.

**How long is the site closed?** The application has no reopening estimate. Three days is the projected time to a backlog of 240 orders at 80 uncovered per day. It changes when the available capacity changes.

**What does AI decide?** It recommends the next evidence or inspection priority, chooses between feasible service mixes and ranks follow-up tasks and evidence checks. The server computes totals, enforces permitted actions and checks human approval. The log labels fallbacks.

**Is this an insurance claim?** The printout is a preliminary internal schedule. The team must verify records and follow its normal notification process. The prototype confirms neither damage nor coverage.

**Why would someone pay?** The hypothesis is that one versioned record can reduce repeated reconciliation work between operations and claims staff. Measure it against the current workflow in the proposed pilot before quoting savings.
