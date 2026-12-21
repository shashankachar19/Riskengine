import { useSimulation } from '../store/SimContext';
import { computeResourceCategoryState } from '../utils/fleetSync';
import { getArchetypeMeta, resolveUnitArchetype } from '../utils/unitArchetypes';
import {
  MarkerIconType,
  TacticalMarkerIcon,
} from './icons/SvgIcons';

function ResourceIcon({
  type,
  size = 26,
  className,
}: {
  type: MarkerIconType;
  size?: number;
  className?: string;
}) {
  return <TacticalMarkerIcon type={type} size={size} className={className} />;
}

export default function ResourcePanel() {
  const { state, activeScenario, engineMode, liveSession } = useSimulation();
  const isLive = engineMode === 'live';

  return (
    <div
      data-testid="resource-panel-rail"
      className="h-full w-full flex flex-col items-center py-2.5 gap-2.5 font-sans bg-transparent overflow-visible select-none"
    >
      {activeScenario.resourcePanel.map((item, index) => {
        const categoryState = computeResourceCategoryState(
          item,
          liveSession.fleetManifest,
          isLive,
          state.step
        );
        const {
          displayCount,
          newlyDeployedUnits,
          stuckUnits,
          dispatchedUnits,
          badgeColorClass,
          hasAddedBadge,
          dynamicNote,
        } = categoryState;

        const isLastItem = index === activeScenario.resourcePanel.length - 1;

        return (
          <div
            key={item.id}
            data-testid={`resource-category-${item.id}`}
            className={`relative group cursor-pointer ${isLastItem ? 'mt-auto mb-1' : ''}`}
          >
            {/* Main Icon Button with hover spring animation */}
            <div
              className={`p-2 rounded-xl bg-[var(--re-surface-card)] text-[var(--re-ink-strong)] transition-all duration-200 shadow-[0_3px_10px_rgba(44,26,14,0.08)] group-hover:shadow-[0_8px_18px_rgba(44,26,14,0.16)] group-hover:-translate-y-0.5 group-hover:scale-105 border flex items-center justify-center ${
                hasAddedBadge
                  ? 'border-[var(--re-accent)] ring-2 ring-[var(--re-accent)]/35'
                  : stuckUnits.length > 0
                    ? 'border-[var(--re-danger-border)]'
                    : 'border-[var(--re-border)]'
              }`}
            >
              <ResourceIcon type={item.iconType} size={26} />
            </div>

            {/* Newly Deployed Pulse Dot */}
            {hasAddedBadge && (
              <span
                data-testid={`resource-added-pulse-${item.id}`}
                className="absolute -top-1 -left-1 px-1 py-0.5 rounded-full bg-[#CC9E4C] text-[#442C1B] border border-[#442C1B]/40 text-[7px] font-mono font-black leading-none shadow-sm animate-pulse"
              >
                +{newlyDeployedUnits.length}
              </span>
            )}

            {/* Badge Count */}
            <div
              data-testid={`resource-count-${item.id}`}
              className={`absolute -top-1 -right-1 min-w-[18px] h-4 px-1 ${badgeColorClass} ${badgeColorClass.startsWith('re-') ? '' : 'text-[#F6EFE2]'} rounded-full border-2 border-[var(--re-surface-card)] flex items-center justify-center text-[9px] font-mono font-bold shadow-sm transition-colors duration-200`}
            >
              {displayCount}
            </div>

            {/* Floating Tooltip with Live Manifest Unit Details */}
            <div className="absolute left-full ml-4 top-1/2 -translate-y-1/2 bg-[var(--re-surface)] backdrop-blur-xl p-4 rounded-2xl shadow-[0_25px_60px_rgba(44,26,14,0.22)] border border-[var(--re-border)] opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 w-76 z-[9999] translate-x-2 group-hover:translate-x-0 pointer-events-none">
              <div className="absolute top-1/2 -left-2 -translate-y-1/2 w-3.5 h-3.5 bg-[var(--re-surface-solid)] border-l border-b border-[var(--re-border)] rotate-45" />
              <div className="relative z-10 space-y-2">
                <div>
                  <span className="text-[var(--re-ink)] text-sm mb-1 font-black flex items-center gap-2">
                    <ResourceIcon type={item.iconType} size={18} className="shrink-0" />
                    <span>{item.tooltipTitle}</span>
                  </span>
                  <span className="text-xs font-semibold text-[var(--re-ink-muted)] leading-relaxed block">
                    {dynamicNote}
                  </span>
                </div>

                {(newlyDeployedUnits.length > 0 ||
                  stuckUnits.length > 0 ||
                  dispatchedUnits.length > 0) && (
                  <div className="pt-2 border-t border-[var(--re-border-subtle)] space-y-1.5 font-mono text-[10px]">
                    {newlyDeployedUnits.map((unit) => {
                      const archIcon = getArchetypeMeta(
                        resolveUnitArchetype(unit.name, unit.category, unit.unit_id)
                      ).markerIcon;
                      return (
                        <div
                          key={unit.unit_id}
                          className="px-2 py-1 rounded-lg bg-[var(--re-accent-soft)] border border-[var(--re-accent-border)] flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ResourceIcon type={archIcon} size={16} className="shrink-0" />
                            <div className="min-w-0">
                              <div className="font-black text-[#442C1B] truncate">
                                {unit.name}
                              </div>
                              {unit.reason && (
                                <div className="text-[9px] text-[#5C422E] truncate">
                                  {unit.reason}
                                </div>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#CC9E4C] text-[#442C1B] font-black text-[8px] uppercase">
                            Backup Added
                          </span>
                        </div>
                      );
                    })}
                    {dispatchedUnits.map((unit) => {
                      const archIcon = getArchetypeMeta(
                        resolveUnitArchetype(unit.name, unit.category, unit.unit_id)
                      ).markerIcon;
                      return (
                        <div
                          key={unit.unit_id}
                          className="px-2 py-1 rounded-lg bg-[var(--re-surface-alt)] border border-[var(--re-border)] flex items-center justify-between gap-2"
                        >
                          <span className="flex items-center gap-1.5 font-bold text-[#442C1B] truncate">
                            <ResourceIcon type={archIcon} size={15} className="shrink-0" />
                            <span className="truncate">{unit.name}</span>
                          </span>
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#442C1B] text-[#CC9E4C] font-black text-[8px] uppercase">
                            Assigned
                          </span>
                        </div>
                      );
                    })}
                    {stuckUnits.map((unit) => (
                      <div
                        key={unit.unit_id}
                        className="px-2 py-1 rounded-lg bg-[var(--re-danger-soft)] border border-[var(--re-danger-border)] flex items-center justify-between gap-2"
                      >
                        <span className="font-bold text-[#6B2717] truncate line-through">
                          {unit.name} ({unit.unit_id})
                        </span>
                        <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#6B2717] text-[#F6EFE2] font-black text-[8px] uppercase">
                          Unavailable
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
