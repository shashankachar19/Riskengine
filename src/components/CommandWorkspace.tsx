import { useState, type ReactNode } from 'react';

export function CommandCanvas({ children, full=false }: { children: ReactNode; full?:boolean }) {
  return (
    <div className={(full ? "" : "p-2.5 ") + "h-screen w-screen max-h-screen bg-[var(--re-canvas)] overflow-clip font-sans text-[var(--re-ink)] flex flex-col relative box-border transition-colors duration-200"}>
      {/* Topographic Ambient Accents */}
      <div
        className="absolute inset-0 pointer-events-none opacity-30"
        style={{
          backgroundImage:
            'radial-gradient(var(--re-grid-dot) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
      <div
        className="absolute -top-24 right-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none"
        style={{ background: 'var(--re-glow-1)' }}
      />
      <div
        className="absolute -bottom-24 left-1/4 w-96 h-96 rounded-full blur-3xl pointer-events-none"
        style={{ background: 'var(--re-glow-2)' }}
      />

      {children}
    </div>
  );
}

export function ExecutiveWorkspace({header,navigation,banners,metrics,controls,children,feed}: {
  header:ReactNode; navigation:ReactNode; banners?:ReactNode; metrics:ReactNode
  controls:ReactNode; children:ReactNode; feed:ReactNode
}) {
  const [width,resize]=useState(340)
  const [collapsed,toggle]=useState(false)
  const adjust=(n:number)=>resize(Math.min(460,Math.max(295,n)))
  return <div className="ex-workspace">
    <div className="ex-shell">{header}</div>
    {banners}
    <div className="ex-body" style={{gridTemplateColumns:'minmax(0,1fr) '+(collapsed?'38px':'min('+width+'px,34vw)')}}>
      <main className="ex-main">
        <div className="ex-hud">{controls}{metrics}</div>
        <div className="ex-stage">{children}</div>
        {navigation}
      </main>
      <div className={'ex-rail'+(collapsed?' folded':'')}>
        {!collapsed && <div className="ex-resize" role="separator" aria-label="Resize agent panel" aria-orientation="vertical"
          aria-valuemin={295} aria-valuemax={460} aria-valuenow={width} tabIndex={0}
          onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))adjust(window.innerWidth-e.clientX)}}
          onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();adjust(width+(e.key==='ArrowLeft'?16:-16))}}}/>}
        <button className="ex-fold" aria-label={collapsed?'Expand agent panel':'Collapse agent panel'}
          aria-expanded={!collapsed} onClick={()=>toggle(!collapsed)}>{collapsed?'‹':'›'}</button>
        {collapsed?<button className="ex-spine" onClick={()=>toggle(false)}>Agent Feed</button>:feed}
      </div>
    </div>
  </div>
}

export function CommandWorkspace({ header, banners, resources, strip, children, sidebar, isLogsCollapsed }: {
  header: ReactNode;
  banners?: ReactNode;
  resources: ReactNode;
  strip: ReactNode;
  children: ReactNode;
  sidebar: ReactNode;
  isLogsCollapsed: boolean;
}) {
  return (
    <div className="relative z-10 w-full h-full flex flex-col gap-2.5 min-h-0 flex-1">
      {/* Header (Top Banner - spans full width) */}
      <div className="h-14 flex-none re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl overflow-visible border z-30">
        {header}
      </div>

      {banners}
      {/* 3-Column Work Area - Maximizes Map Canvas on 1280x580+ */}
      <div
        className={`flex-1 min-h-0 grid gap-2.5 transition-[grid-template-columns] duration-200 ease-out ${
          isLogsCollapsed
            ? 'grid-cols-[56px_minmax(0,1fr)_44px]'
            : 'grid-cols-[56px_minmax(0,1fr)_clamp(320px,29vw,400px)]'
        }`}
      >
        <div className="h-full re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl border z-20 overflow-visible">
          {resources}
        </div>

        <div className="h-full re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl relative border overflow-hidden flex flex-col">
          {strip}
          <div className="relative flex-1 min-h-0 overflow-hidden">
            {children}
          </div>
        </div>

        <div className="h-full min-h-0 re-panel transition-shadow duration-300 backdrop-blur-xl rounded-2xl overflow-hidden border">
          {sidebar}
        </div>
      </div>
    </div>
  );
}
