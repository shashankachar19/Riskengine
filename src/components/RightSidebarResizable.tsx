import CommandLog from './CommandLog';

interface RightSidebarResizableProps {
  children?: React.ReactNode;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export default function RightSidebarResizable({
  children,
  isCollapsed = false,
  onToggleCollapse,
}: RightSidebarResizableProps) {
  return (
    <div
      id="right-sidebar-container"
      className="h-full w-full flex flex-col relative overflow-hidden bg-[var(--re-surface-card)] font-sans text-[var(--re-ink)] rounded-2xl select-none"
    >
      <div className="flex-1 min-h-0 relative overflow-hidden flex flex-col">
        {children ?? <CommandLog
          isCollapsed={isCollapsed}
          onToggleCollapse={onToggleCollapse}
        />}
      </div>
    </div>
  );
}
