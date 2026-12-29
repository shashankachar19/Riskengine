# RiskEngine V2 agent card

The following 13 answers use the project's existing prompt structure. Verify labels and character limits against the private Submit form.

## 1. Task

Help a multi-site logistics commander reconcile stock, allocate compatible backup capacity and prepare traceable preliminary evidence while a warehouse remains inaccessible.

## 2. Trigger

The user starts a fire exercise, investigates a single-product discrepancy, imports an export, requests a revised plan or approves a reviewed version. No alarm feed is connected.

## 3. Workflow

The system validates the command, reconciles the relevant records and verifies receipts. For a fire it computes exposure and backup options, proposes a service mix and pauses. A revised limit produces another version. A commander approves a saved plan before coordination generates tasks. Audit records the result. Inventory reviews finish without activating incident assignments.

## 4. Tools

A strict CSV reader, reconciliation functions, a pre-alarm evidence matcher, capacity arithmetic, a service allocation calculator, the model adapter, a role and revision gate, a SQL store and a printable evidence view. The model selects allowlisted actions. Application code executes them.

## 5. Data sources

Ten fictional Dubai warehouses. WH-02 uses a sample or authorised synthetic CSV. WH-04 uses an editable synthetic four-product stock schedule, invoices, client aliases, two movements and independent confirmation records. The 3D cutaway and interior use inventory locations from the run, with illustrative geometry and no sensor feed. Saved agent decisions can focus matching bins. The map is illustrative. Backup eligibility, demand and unit costs are assumptions.

## 6. Agent shape

Seven LangGraph nodes share a typed run. Data & Incident validates inputs. Inventory Intelligence prioritises controls. Evidence Verification chooses the next record. Risk & Recovery selects a feasible queue policy. Commander Approval checks the stored version. Coordination prioritises internal tasks. Audit & Insurance ranks missing evidence and records the outcome. The first and fifth stages use deterministic checks. The other five can use a model depending on the command.

## 7. Human oversight

The commander previews a capacity change, saves a revised plan, inspects the allocation and explicitly confirms it. The server rejects a stale revision or a non-commander write. An observer can read a run in the same demo tenant. Approval leaves the incident site restricted.

## 8. Failure handling

Duplicate, late or inconsistent evidence cannot reduce exposure. Invalid capacities fail validation. The model must return permitted action and evidence codes. A timed-out, missing or invalid model selection invokes a visible rules fallback. A lost stream requires checking the saved run. Concurrent approvals cannot both commit.

## 9. Data handling

The model receives aggregate features and permitted options. A separate capacity preview can send a short, vocabulary-checked instruction. The stock CSV, invoice and client identifiers, and insurance questions stay out of the prompt. The browser stores a demo tenant and run ID. SQL retains synthetic records and history. Self-issued demo roles are for local rehearsal only. Production requires real identity, operator permissions, retention controls and an approved hosting arrangement.

## 10. Cost per task

One investigation requests two model choices. A fire plan requests two, a replan one, approval two and a command preview one. An ordinary rehearsal therefore requests eight model outputs, with possible additional attempts on provider failure. Cost per case equals metered input and output charges plus compute, storage and allocated support. Billing data was unavailable. The [business canvas](business_canvas.md) labels cost assumptions separately.

## 11. Built and planned

Built locally with React, FastAPI, LangGraph, SQL persistence and the V1 provider adapters. Gemini ran both sample cases. The timeline identifies accepted models and fallback decisions. The product shows task drafts, review evidence and plan history. Read-only warehouse integrations, live alarms, booking, document retrieval, production identity and external notifications remain future work.

## 12. Limits

Synthetic exercises only. No theft inference, physical diagnosis, loss certification, settlement estimate or clearance decision. The backlog threshold assumes constant demand and capacity from zero backlog. A model selection is a recommendation. The assigned mix is calculated and reviewed. No dispatch or message leaves the system.

## 13. Links

[Local demonstration](http://127.0.0.1:8012/) · [Workflow and launch guide](../../logistics-demo.md) · [Rehearsal results](rehearsal.json) · [Dubai research](sources.md). The judge URL, corresponding QR code and unlisted presenter recording are pending. A loopback address will not work for judges.
