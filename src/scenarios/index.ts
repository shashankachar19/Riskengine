import { ScenarioConfig } from './types';
import { dubaiScenario } from './dubaiScenario';
import { mineScenario } from './mineScenario';
import { floodScenario } from './floodScenario';

export * from './types';
export { dubaiScenario } from './dubaiScenario';
export { mineScenario } from './mineScenario';
export { floodScenario } from './floodScenario';

export const ALL_SCENARIOS: ScenarioConfig[] = [
  dubaiScenario,
  mineScenario,
  floodScenario,
];

export function getScenarioById(id: string): ScenarioConfig {
  const found = ALL_SCENARIOS.find(s => s.id === id);
  return found || dubaiScenario;
}
