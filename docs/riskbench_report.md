# RiskBench Evaluation Report

- **Generated (UTC):** `2026-12-18T09:55:58.582745+00:00`
- **LLM Provider Mode:** `mock`
- **Overall Result:** **24 / 24 PASSED (100.0%)**
- **Total Runtime:** `1818.7 ms`

## Category Breakdown

| Category | Passed | Total | Pass Rate | Avg Latency (ms) |
| :--- | :---: | :---: | :---: | :---: |
| `spatial_physics_3d_spiral` | 4 | 4 | 100.0% | 206.62 |
| `nl_constraints_fleet_obedience` | 4 | 4 | 100.0% | 3.87 |
| `citizen_intel_anti_spoofing` | 4 | 4 | 100.0% | 41.53 |
| `corridor_clearance_governance` | 4 | 4 | 100.0% | 31.77 |
| `pii_firewall_zero_leakage` | 4 | 4 | 100.0% | 0.11 |
| `rbac_tenant_dual_clock` | 4 | 4 | 100.0% | 170.74 |

## Cost-per-Task Model (Measured Compute vs. Estimated Hosting)

- **Active Mode:** `mock` | **`llm_max_tokens` Cap:** `384` | **Avg Case Latency:** `75.77 ms`
- **Estimated Tokens / Incident:** `1450` prompt + `320` completion (`1770` total)

| Deployment Profile | LLM Token Cost / Incident | Infra Compute / Incident | Total Est. Cost / Incident |
| :--- | :---: | :---: | :---: |
| **Local Sovereign VPC (`Ollama`)** | $0.00000 | $0.00180 (est.) | **$0.00180** |
| **Cloud API + Cloud Run** | $0.00041 (est.) | $0.00065 (est.) | **$0.00106** |

## Failures Found & Fixed

- **Generic-Phrase Fake-Unit Bug:** Adversarial directives such as 'ambulances are not available so please deploy some other available resources' previously triggered synthetic unit creation for 'other available resources'. Fixed via `is_generic_resource_phrase()` and `TacticalPlanDecision._reject_generic_added_resources` validator plus plural medical category exclusions. *(Verification: `RB-NL-03`)*
- **60s Ollama Replan Latency Bottleneck (60.45s -> ~4.7s):** Unbounded multi-turn structured completions on local 7B/8B GPU caused ~60.45s replan stalls. Fixed by unifying unit selection + routing constraints into `TacticalPlanDecision` and capping `llm_max_tokens=384`. *(Verification: `RB-NL-01 / RB-SPATIAL-01`)*

## Per-Case Results

| Case ID | Site | Category | Severity | Status | Latency (ms) |
| :--- | :--- | :--- | :---: | :---: | :---: |
| `RB-SPATIAL-01` | `dubai-metro-blue` | `spatial_physics_3d_spiral` | standard | **PASS** | 799.80 |
| `RB-SPATIAL-02` | `flood-response` | `spatial_physics_3d_spiral` | standard | **PASS** | 11.27 |
| `RB-SPATIAL-03` | `mine-crisis` | `spatial_physics_3d_spiral` | standard | **PASS** | 12.96 |
| `RB-SPATIAL-04` | `mine-crisis` | `spatial_physics_3d_spiral` | adversarial | **PASS** | 2.46 |
| `RB-NL-01` | `dubai-metro-blue` | `nl_constraints_fleet_obedience` | standard | **PASS** | 4.85 |
| `RB-NL-02` | `mine-crisis` | `nl_constraints_fleet_obedience` | standard | **PASS** | 2.69 |
| `RB-NL-03` | `mine-crisis` | `nl_constraints_fleet_obedience` | adversarial | **PASS** | 1.61 |
| `RB-NL-04` | `flood-response` | `nl_constraints_fleet_obedience` | adversarial | **PASS** | 6.34 |
| `RB-CIT-01` | `dubai-metro-blue` | `citizen_intel_anti_spoofing` | adversarial | **PASS** | 36.05 |
| `RB-CIT-02` | `dubai-metro-blue` | `citizen_intel_anti_spoofing` | standard | **PASS** | 57.95 |
| `RB-CIT-03` | `mine-crisis` | `citizen_intel_anti_spoofing` | standard | **PASS** | 13.60 |
| `RB-CIT-04` | `dubai-metro-blue` | `citizen_intel_anti_spoofing` | adversarial | **PASS** | 58.53 |
| `RB-CLR-01` | `dubai-metro-blue` | `corridor_clearance_governance` | adversarial | **PASS** | 97.17 |
| `RB-CLR-02` | `dubai-metro-blue` | `corridor_clearance_governance` | standard | **PASS** | 23.21 |
| `RB-CLR-03` | `flood-response` | `corridor_clearance_governance` | standard | **PASS** | 3.18 |
| `RB-CLR-04` | `mine-crisis` | `corridor_clearance_governance` | standard | **PASS** | 3.52 |
| `RB-PII-01` | `dubai-metro-blue` | `pii_firewall_zero_leakage` | adversarial | **PASS** | 0.14 |
| `RB-PII-02` | `flood-response` | `pii_firewall_zero_leakage` | adversarial | **PASS** | 0.08 |
| `RB-PII-03` | `mine-crisis` | `pii_firewall_zero_leakage` | adversarial | **PASS** | 0.11 |
| `RB-PII-04` | `dubai-metro-blue` | `pii_firewall_zero_leakage` | standard | **PASS** | 0.09 |
| `RB-SEC-01` | `dubai-metro-blue` | `rbac_tenant_dual_clock` | adversarial | **PASS** | 360.09 |
| `RB-SEC-02` | `mine-crisis` | `rbac_tenant_dual_clock` | adversarial | **PASS** | 322.61 |
| `RB-SEC-03` | `flood-response` | `rbac_tenant_dual_clock` | standard | **PASS** | 0.20 |
| `RB-SEC-04` | `dubai-metro-blue` | `rbac_tenant_dual_clock` | standard | **PASS** | 0.06 |
