import React from 'react';
import { useSimulation } from '../store/SimContext';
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
  const { state, activeScenario } = useSimulation();

  return (
    <div className="h-full w-full flex flex-col items-center py-2.5 gap-2.5 font-sans bg-transparent overflow-visible select-none">
      {activeScenario.resourcePanel.map((item, index) => {
        let displayCount = item.count;
        let badgeColor = item.badgeColor;
        let dynamicStatusNote = item.tooltipDescription;

        if (item.role === 'primary_responder') {
          const ambAvailable = state.step >= 4 ? 0 : state.step >= 2 ? 1 : item.count;
          displayCount = ambAvailable;
          badgeColor = state.step === 3 ? 're-btn-danger' : state.step >= 2 ? 're-btn-warn' : item.badgeColor;

          if (state.step === 0) {
            dynamicStatusNote = `${item.count} units available for dispatch`;
          } else if (state.step === 1) {
            dynamicStatusNote = `${item.count} units on standby — awaiting orders`;
          } else if (state.step === 2) {
            dynamicStatusNote = 'Primary unit en route; backup on standby';
          } else if (state.step === 3) {
            dynamicStatusNote = 'Primary unit BLOCKED by secondary incident; backup awaiting replan';
          } else if (state.step >= 4) {
            dynamicStatusNote = 'Backup unit reached hazard zone — rescue active';
          }
        } else if (item.role === 'rescue_team') {
          const rescueAvail = state.step >= 2 ? item.count - 1 : item.count;
          displayCount = rescueAvail;
          if (state.step >= 2) {
            dynamicStatusNote = 'Team deployed to incident zone via primary route';
          }
        }

        const isLastItem = index === activeScenario.resourcePanel.length - 1;

        return (
          <div
            key={item.id}
            className={`relative group cursor-pointer ${isLastItem ? 'mt-auto mb-1' : ''}`}
          >
            {/* Main Icon Button with hover spring animation */}
            <div className="p-2 rounded-xl bg-[var(--re-surface-card)] text-[var(--re-ink-strong)] transition-all duration-200 shadow-[0_3px_10px_rgba(44,26,14,0.08)] group-hover:shadow-[0_8px_18px_rgba(44,26,14,0.16)] group-hover:-translate-y-0.5 group-hover:scale-105 border border-[var(--re-border)] flex items-center justify-center">
              <ResourceIcon type={item.iconType} size={26} />
            </div>

            {/* Badge Count */}
            <div className={`absolute -top-1 -right-1 min-w-[18px] h-4 px-1 ${badgeColor} ${badgeColor.startsWith('re-') ? '' : 'text-[#F6EFE2]'} rounded-full border-2 border-[var(--re-surface-card)] flex items-center justify-center text-[9px] font-mono font-bold shadow-sm transition-colors duration-200`}>
              {displayCount}
            </div>

            {/* Floating Tooltip with smooth enter animation */}
            <div className="absolute left-full ml-4 top-1/2 -translate-y-1/2 bg-[var(--re-surface)] backdrop-blur-xl p-4 rounded-2xl shadow-[0_25px_60px_rgba(44,26,14,0.22)] border border-[var(--re-border)] opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 w-72 z-[9999] translate-x-2 group-hover:translate-x-0 pointer-events-none">
              <div className="absolute top-1/2 -left-2 -translate-y-1/2 w-3.5 h-3.5 bg-[var(--re-surface-solid)] border-l border-b border-[var(--re-border)] rotate-45" />
              <div className="relative z-10">
                <span className="text-[var(--re-ink)] text-sm mb-1 font-black flex items-center gap-2">
                  <ResourceIcon type={item.iconType} size={18} className="shrink-0" />
                  <span>{item.tooltipTitle}</span>
                </span>
                <span className="text-xs font-semibold text-[var(--re-ink-muted)] leading-relaxed block">
                  {dynamicStatusNote}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
