# RiskEngine recording guide

These scripts are rehearsal material. They follow the team's 14-page outline, with a cover, 12 numbered topics and a closing page. The demo is topic 4 on physical page 5. Feedback is topic 7 on physical page 8. Check the numbering against the current private instructions before recording.

## Two-minute demo

Keep a real presenter visible in the corner. Use a clean synthetic run at [the local launcher](http://127.0.0.1:8012/). Hide private notifications, tokens and development tools. Keep the source labels visible. Mark any speed change or edited wait. When the model falls back, say so or record another complete take. Actual service splits can vary.

### 0:00–0:15 | Inventory Discrepancy

Launch the command centre. Open the inventory review and start **Investigate variance**.

> We’re running a fictional logistics network in Dubai. At Ras Al Khor, our ledger shows 1,080 units. Staff counted 1,050. Before we escalate the difference, let’s see which movements the receipts support.

### 0:15–0:34 | Count and quality review

Point at the two matched records, the unresolved amount and the inspection row. Return to the map.

> A dispatch explains 15 units. A transfer accounts for another ten. That leaves five for an independent recount. Eight counted units also failed inspection. Those stay on a separate quality hold. The records give us no basis to accuse anyone of theft.

### 0:34–0:52 | Warehouse Fire Recovery

Select the fire scenario, then **Simulate fire** and **Start fire drill**. Show the Activity Log.

> Now a different warehouse, Al Quoz, is inaccessible after a fire. Emergency response proceeds independently. RiskEngine works from records already available to the business. The activity log shows which stages used a model and which ran as calculations.

### 0:52–1:16 | Review plan

Show the three eligible sites and the service mix. Enter `Limit WH-01 to 40`, then **Preview instruction**.

> Three backup sites can handle 220 of 300 daily orders. Starting from zero backlog, we reach our review threshold of 240 pending orders in three days. That tells us when to escalate capacity. The building stays closed until clearance. What if Dubai South now has only 40 slots?

### 1:16–1:39 | Reject and replan

Show disabled approval. Save with **Reject & Replan**, inspect the revised service mix, then choose **Approve recovery** and **Approve plan**.

> Coverage drops to 170, leaving 130 orders per day uncovered. Our threshold is now less than two days away. I can’t approve an unsaved change. I review the revised priorities and confirm version two. The system creates local tasks and drafts. Nothing goes to a customer.

### 1:39–2:00 | Evidence

Open **View impact report**. Point out both movements and the assessment status.

> The warehouse ledger began at 820,000 dirhams. Receiving and pickup records show that goods worth 70,000 had left before the alarm. That leaves 750,000 in preliminary exposure. Actual damage still needs assessment. Our claims liaison can now see which records support the figure and which documents are missing.

## Six-minute pitch including the demo

Keep a presenter on screen throughout. Allow time to breathe and point at the evidence. The timings budget four minutes of narration plus the two-minute demo above. Do not read the headings aloud.

**0:00–0:14, cover**

> Imagine a customer calling after a warehouse fire. They want to know what stock was inside, and whether tomorrow’s orders will ship. RiskEngine helps a logistics manager answer both questions while the site stays closed.

**0:14–0:35, topic 1**

> A Dubai fire dispute reviewed in August 2026 illustrates the first problem. According to KH Legal’s account, the expert could not verify the inventory balance because accounting records disagreed. We asked what a manager could reconstruct from the records already outside the building.

**0:35–0:54, topic 2**

> Here’s a simulated example. Two movements change the amount at risk by 70,000 dirhams. The useful part is being able to show the receiving record and pickup confirmation behind that adjustment. A claims reviewer can check either decision.

**0:54–1:12, topic 3**

> We’re starting with Dubai operators that manage several clients across multiple sites. A new multi-user hub in Jafza illustrates the setting. Our buyer is the operations director who must keep client orders moving while the team verifies custody.

**1:12–3:12, topic 4**

Play the full demonstration above. Keep the webcam visible without covering the capacity controls or footer.

**3:12–3:32, topic 5**

> Five roles can ask a model to prioritise a check or select a permitted action. Our software calculates stock and capacity independently. The commander can challenge a recommendation, and only the current saved version can produce assignments. The timeline records who approved it.

**3:32–3:51, topic 6**

> In our recorded software replay, Gemini supplied all seven model decisions and interpreted the capacity command. We also tested failures. A model that invents an action triggers a visible fallback. A second approval using an outdated version fails.

**3:51–4:11, topic 7**

> Our mentor pointed out that responders may have restricted access for reasons outside the warehouse team’s control. We removed any fixed reopening date. Our next test is whether operators can interpret the backlog projection and trace evidence without our help.

Replace this section with the actual participants’ observations and retest results after the sessions. Do not present the mentor as multiple testers.

**4:11–4:30, topic 8**

> Daily discrepancies give teams a reason to use this between incidents. A count mismatch deserves a second look. A failed inspection needs quality review. Mixing them would distort the shortage and could lead to an unsupported accusation.

**4:30–4:51, topic 9**

> Oracle and Blue Yonder already use AI in warehouse operations. The comparison we want to run is specific. Given the same closure, can a team using its current tools produce a recovery plan and a defensible stock schedule with fewer errors or in less time?

**4:51–5:16, topic 10**

> Our proposed price is a thousand dirhams per active site each month. With 300 dirhams of direct costs, 50 sites would cover 35,000 in monthly fixed costs. At 500 dirhams of direct cost, that rises to 70 sites. We need to measure onboarding effort and test what buyers would pay.

**5:16–5:36, topic 11**

> We propose a four-week trial with one operator and two sites. We’ll use authorised exports, measure preparation time and count evidence errors. A successful pilot would justify a read-only connector. Then we would repeat the test with a second operator.

**5:36–5:53, topic 12**

> We’re Shashank, Misbah and Vaibhav. We’re seeking an introduction to a Dubai logistics operator willing to give a shift lead and a claims liaison the same exercise. Their decisions will tell us what needs to change.

**5:53–6:00, close**

> Thank you. Which decision would your team need to defend first?

## Capture checklist

- Run the live replay, check credentials privately and start a fresh simulation. If a previous plan appears, choose **Restart** then **Start fresh**.
- Before embedding the recording, ensure that the two-minute clip includes the actual presenter, readable figures and the simulated-data disclosure. Test the embedded clip on another machine with the original video file unavailable.
- Verify the final audio, visible face, six-minute duration and public judge link after publication is separately authorised. Test any unlisted video link while signed out. Never paste a local address into Howspace.
