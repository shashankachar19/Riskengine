# RiskEngine 3D Assets Attribution

All external `.glb` models in `public/models/` are sourced from **Mint 3D Free Models** ([mintdotgg/free-3d-models](https://github.com/mintdotgg/free-3d-models)) under the **CC0 1.0 Universal (Public Domain)** license, requiring zero login gates or proprietary licensing.

## Downloaded `.glb` Assets (`public/models/`)

| File | Slug | License | Triangles | Source URL |
| :--- | :--- | :--- | ---: | :--- |
| `rescue_vehicle.glb` | `off-road-ambulance` | CC0 1.0 Universal | 19,412 | https://cdn.mint.gg/owned-artifacts/c4407a90efc27df38d13edaf4aea033cbd765295ee212ba520e9a164fd623a06 |
| `rescue_helicopter.glb` | `air-ambulance-helicopter` | CC0 1.0 Universal | 19,324 | https://cdn.mint.gg/owned-artifacts/9731ae1116c33ee1f2c65d37c69adc4165bdfec34ebf4ee94788e0fd384a8d99 |
| `mining_haul_truck.glb` | `mining-haul-truck` | CC0 1.0 Universal | 19,934 | https://cdn.mint.gg/owned-artifacts/0bf60d4a7d9acc6b0ddb3a88f6208cf96a15b378947b59285c818b99e35325cf |
| `bucket_wheel_excavator.glb` | `bucket-wheel-excavator` | CC0 1.0 Universal | 19,892 | https://cdn.mint.gg/owned-artifacts/5a4ec3fc169d2b7438bfa4d1e43709f471727526a9421c714e94d1192c188e2b |
| `conveyor_belt.glb` | `conveyor-belt` | CC0 1.0 Universal | 19,904 | https://cdn.mint.gg/owned-artifacts/359d7c96e1ba589830a93b334bddea17c4cb13563d5926532c18dc6ffd696f13 |

## Quarry Terrain (`mine_terrain.glb` Drop-In Support)

No genuine full-scale open-pit iron-ore mine `.glb` (matching the Sandur/Ballari road network) is available on public unauthenticated repositories without login/CAPTCHA gates. Accordingly, RiskEngine renders a high-relief procedural **3D Open-Cast Quarry & Surrounding Sandur Mountain Range** with procedural PBR rock strata, normal/roughness maps, `PCFSoftShadowMap` shadows, and full industrial complexes (`bucket_wheel_excavator.glb`, `mining_haul_truck.glb`, `conveyor_belt.glb`, `rescue_vehicle.glb`), while wiring the full `GLTFLoader` + `DRACOLoader` surface-raycast pipeline in `public/models/manifest.json` (`"terrainGlb": "/models/mine_terrain.glb"`).
