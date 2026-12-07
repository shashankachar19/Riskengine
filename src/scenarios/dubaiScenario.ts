import { ScenarioConfig } from './types';

export const dubaiScenario: ScenarioConfig = {
  id: 'dubai-metro-blue',
  name: 'Dubai Metro Blue Line',
  subtitle: 'Dubai Creek / Festival City Tunnel (25.19°N, 55.38°E)',
  description:
    'Deep subterranean transit bore crossing beneath Dubai Creek sabkha formations. Piezometer arrays monitor saline groundwater ingress and Ras Al Khor surface logistics corridors.',
  hazardType: 'Sabkha Saline Ingress & E44 Arterial Closure',
  riskLevel: 'CRITICAL',
  badge: 'UAE FLAGSHIP INFRASTRUCTURE',
  backgroundImage:
    'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=2000&q=80',

  location: {
    name: 'RTA Metro Blue Line Underground TBM Corridor (Dubai Creek)',
    district: 'Dubai Creek / Festival City (UAE)',
    lat: 25.192,
    lng: 55.378,
    area: '30.0 km Metro Extension',
    elevation: '12m ASL (Sub-Creek Depth: -32m)',
    type: 'Subterranean Sabkha TBM Tunnel',
  },

  map: {
    center: [25.199, 55.385],
    zoom: 13,
    sectors: [
      {
        id: 'S1',
        label: 'Sector 1 — Creek Staging & Segment Yard',
        position: [25.2195, 55.3595],
        isHazardZone: false,
        workerCount: 38,
        iconType: 'crane',
        tooltipItems: [
          'Gantry Hoist GH-04 (Tunnel Segments)',
          'Dewatering Slurry Array Standby',
          '38 Surface Operations Crew Active',
        ],
      },
      {
        id: 'S4',
        label: 'Sector 4 — Sub-Creek TBM Cutting Face',
        position: [25.17839, 55.40698],
        isHazardZone: true,
        workerCount: 14,
        iconType: 'drill',
        tooltipItems: [
          'PIEZO-DUBAI-07 (Hydrostatic Monitor)',
          '14 Tunneling Engineers Inside Chamber',
        ],
        hazardTooltipItems: [
          'PIEZO-DUBAI-07 — Saline Surge 16.2 bar',
          '14 Tunneling Engineers Exposed at Face',
        ],
        hazardFooter: 'Immediate DCD extraction & bulkhead isolation required.',
      },
    ],

    primaryRoute: {
      label: 'BLUE-1 (RAS AL KHOR E44 CORRIDOR)',
      blockedLabel: 'BLUE-1 (E44 CLOSURE // SEVERED)',
      labelPosition: [25.2095, 55.412],
      path: [
        [25.22095, 55.35405],
        [25.22091, 55.35536],
        [25.22136, 55.35873],
        [25.22277, 55.36075],
        [25.22379, 55.36212],
        [25.22336, 55.36363],
        [25.21834, 55.37436],
        [25.2152, 55.37876],
        [25.21295, 55.38615],
        [25.21211, 55.40336],
        [25.21139, 55.41097],
        [25.20899, 55.41929],
        [25.20845, 55.42054],
        [25.20403, 55.41919],
        [25.2015, 55.41838],
        [25.19629, 55.41578],
        [25.19364, 55.4134],
        [25.19135, 55.40857],
        [25.19052, 55.40874],
        [25.18838, 55.40932],
        [25.18679, 55.40958],
        [25.18494, 55.40968],
        [25.18081, 55.40907],
        [25.17839, 55.40698],
      ],
    },

    alternateRoute: {
      label: 'BYPASS (FESTIVAL CITY / NAD AL HAMAR)',
      blockedLabel: 'BYPASS (BLOCKED)',
      labelPosition: [25.192, 55.376],
      path: [
        [25.22095, 55.35405],
        [25.22094, 55.35756],
        [25.22278, 55.36079],
        [25.22369, 55.36279],
        [25.21847, 55.3739],
        [25.21556, 55.37557],
        [25.21267, 55.37608],
        [25.20593, 55.37631],
        [25.19017, 55.37215],
        [25.18407, 55.36986],
        [25.18484, 55.37001],
        [25.18419, 55.37389],
        [25.18044, 55.39247],
        [25.17768, 55.39854],
        [25.18374, 55.3988],
        [25.19514, 55.39711],
        [25.19717, 55.39867],
        [25.19725, 55.40089],
        [25.19402, 55.40634],
        [25.19146, 55.40848],
        [25.19012, 55.40886],
        [25.18695, 55.40954],
        [25.18379, 55.40957],
        [25.17839, 55.40698],
      ],
    },

    depot: {
      iconType: 'hospital',
      label: 'DCD Creek Command & Trauma Station',
      position: [25.22095, 55.35405],
      tooltipTitle: 'DCD Creek Command Station',
      tooltipDescription:
        'Rapid mobilization hub for Dubai Civil Defence subterranean rescue and medical teams.',
    },

    primaryResponder: {
      iconType: 'ambulance',
      label: 'DCD Rescue Unit 1',
      position: [25.22095, 55.35405],
      tooltipTitle: 'Dubai Civil Defence Rescue Unit 1',
      tooltipDescription:
        'Lead hazardous-ingress ambulance & dewatering command unit.',
    },

    backupResponder: {
      iconType: 'ambulance',
      label: 'DCD Tunnel Rescue Unit 2',
      position: [25.22095, 55.35405],
      tooltipTitle: 'DCD Tunnel Rescue Unit 2',
      tooltipDescription:
        'Heavy urban search & subterranean extraction unit with positive-pressure breathing rigs.',
    },

    blockingVehicle: {
      iconType: 'truck',
      label: 'Segment Transporter D-12',
      position: [25.21139, 55.41097],
      tooltipTitle: 'Segment Transporter D-12',
      tooltipDescription: 'Supplying precast lining rings to Ras Al Khor shaft.',
      crashPosition: [25.20845, 55.42054],
      crashIconType: 'sinkhole',
      crashTooltipTitle: 'E44 Ras Al Khor Sub-Base Subsidence',
      crashTooltipDescription:
        'Saline utility cavity settlement severed direct Ras Al Khor arterial corridor.',
      crashTag: 'E44 ARTERIAL // SEVERED',
    },

    primaryResponderDriveToIndex: 8,
    primaryResponderHaltIndex: 10,

    sensorPanel: {
      title: 'Sabkha Hydrostatic Surge',
      sensorId: 'PIEZO-DUBAI-07 — Sub-Creek Cut',
      readings: [
        {
          offsetMin: 6,
          value: '4.1 bar',
          pct: '22%',
          color: 'bg-emerald-500',
          textColor: 'text-emerald-600',
        },
        {
          offsetMin: 4,
          value: '8.8 bar',
          pct: '48%',
          color: 'bg-amber-500',
          textColor: 'text-amber-600',
        },
        {
          offsetMin: 2,
          value: '12.6 bar',
          pct: '75%',
          color: 'bg-orange-500',
          textColor: 'text-orange-600',
        },
        {
          offsetMin: 0,
          value: '16.2 bar',
          pct: '96%',
          color: 'bg-red-500 animate-pulse',
          textColor: 'text-red-600',
        },
      ],
      footer: '12.0 bar threshold breached — DCD extraction triggered',
    },

    guidedTooltips: {
      1: {
        title: 'Saline Ingress Breach',
        text: 'PIEZO-DUBAI-07 reached 16.2 bar in Sector 4. 14 engineers exposed at -32m cutting face.',
        iconType: 'hazard',
        type: 'danger',
      },
      3: {
        title: 'E44 Corridor Severed',
        text: 'Ras Al Khor arterial closed by sabkha subsidence. Direct dispatch halted; bypass required.',
        iconType: 'sinkhole',
        type: 'danger',
      },
      4: {
        title: 'Bypass Dispatch Active',
        text: 'DCD Tunnel Rescue Unit 2 cleared via Festival City / Nad Al Hamar auxiliary corridor.',
        iconType: 'shield',
        type: 'success',
      },
    },
  },

  baselineTelemetry: [
    {
      label: 'Sabkha Hydrostatic Pressure',
      value: '2.1 bar',
      percentage: 14,
      status: 'nominal',
      iconType: 'hydrostatic',
    },
    {
      label: 'Creek Liner Convergence',
      value: '1.1 mm',
      percentage: 9,
      status: 'nominal',
      iconType: 'displacement',
    },
    {
      label: 'Subterranean Chamber O2',
      value: '20.9% O2',
      percentage: 10,
      status: 'nominal',
      iconType: 'structural',
    },
  ],

  crisisTelemetry: [
    {
      label: 'Sabkha Hydrostatic Pressure',
      value: '16.2 bar',
      percentage: 96,
      status: 'saturated',
      iconType: 'hydrostatic',
    },
    {
      label: 'Creek Liner Convergence',
      value: '19.4 mm',
      percentage: 89,
      status: 'critical',
      iconType: 'displacement',
    },
    {
      label: 'Subterranean Chamber O2',
      value: '19.6% O2',
      percentage: 62,
      status: 'elevated',
      iconType: 'structural',
    },
  ],

  telemetry: [
    {
      label: 'Sabkha Hydrostatic Pressure',
      value: '2.1 bar',
      percentage: 14,
      status: 'nominal',
      iconType: 'hydrostatic',
    },
    {
      label: 'Creek Liner Convergence',
      value: '1.1 mm',
      percentage: 9,
      status: 'nominal',
      iconType: 'displacement',
    },
    {
      label: 'Subterranean Chamber O2',
      value: '20.9% O2',
      percentage: 10,
      status: 'nominal',
      iconType: 'structural',
    },
  ],

  resourcePanel: [
    {
      id: 'slurry-pumps',
      label: 'Brine Pumps',
      iconType: 'pump',
      count: 4,
      badgeColor: 'bg-blue-500',
      iconColor: 'text-blue-500',
      tooltipTitle: 'High-Head Brine Pumps (4 Units)',
      tooltipDescription:
        'Corrosion-resistant dewatering array staged at Dubai Creek portal.',
      role: 'static',
    },
    {
      id: 'dcd-confined',
      label: 'DCD HazMat Squad',
      iconType: 'shield',
      count: 2,
      badgeColor: 'bg-blue-600',
      iconColor: 'text-blue-500',
      tooltipTitle: 'Dubai Civil Defence HazMat Units',
      tooltipDescription:
        'Rapid subterranean ventilation and compressed-air extraction specialists.',
      role: 'rescue_team',
    },
    {
      id: 'ambulances',
      label: 'DCD Rescue Units',
      iconType: 'ambulance',
      count: 2,
      badgeColor: 'bg-emerald-500',
      iconColor: 'text-emerald-500',
      tooltipTitle: 'DCD Medical & Tunnel Rescue (2 Units)',
      tooltipDescription:
        'DCD Rescue Unit 1 & DCD Tunnel Rescue Unit 2 with hyperbaric triage support.',
      role: 'primary_responder',
    },
    {
      id: 'crawlers',
      label: 'Inspection Drones',
      iconType: 'drone',
      count: 3,
      badgeColor: 'bg-purple-500',
      iconColor: 'text-purple-500',
      tooltipTitle: 'Sub-Surface LiDAR Crawlers (3 Units)',
      tooltipDescription:
        'Real-time segmental ring displacement telemetry along creek crossing.',
      role: 'static',
    },
    {
      id: 'personnel',
      label: 'Site Workforce',
      iconType: 'personnel',
      count: 52,
      badgeColor: 'bg-stone-700',
      iconColor: 'text-stone-500',
      tooltipTitle: 'Blue Line Crew (52 Total)',
      tooltipDescription: '14 inside Sector 4 cutting face — 38 on Sector 1 surface yard.',
      role: 'static',
    },
  ],

  resources: [
    {
      id: 'DCD-1',
      name: 'DCD Rescue Unit 1',
      type: 'ambulance',
      status: 'standby',
      location: 'Creek Command Base',
    },
    {
      id: 'DCD-2',
      name: 'DCD Tunnel Rescue Unit 2',
      type: 'ambulance',
      status: 'standby',
      location: 'Festival City Auxiliary Base',
    },
    {
      id: 'HAZ-1',
      name: 'DCD HazMat Squad',
      type: 'rescue_team',
      status: 'standby',
      location: 'Sector 1 Portal',
    },
    {
      id: 'TRN-12',
      name: 'Segment Transporter D-12',
      type: 'haul_truck',
      status: 'standby',
      location: 'E44 Ras Al Khor Rd',
    },
  ],

  logs: [
    {
      id: 'd0-1',
      timestamp: '14:05:00',
      level: 'system',
      source: '[Agent: Perception]',
      message:
        'Dubai Metro Blue Line telemetry online. PIEZO-DUBAI-07 monitoring Sector 4 creek crossing.',
      step: 0,
    },
    {
      id: 'd0-2',
      timestamp: '14:05:01',
      level: 'system',
      source: '[Agent: RiskAnalyst]',
      message:
        '52 crew members checked in across Sector 1 (38 surface) and Sector 4 (14 TBM chamber).',
      step: 0,
    },
    {
      id: 'd1-1',
      timestamp: '14:06:12',
      level: 'perception',
      source: '[PIEZO-DUBAI-07]',
      message:
        'TELEMETRY_BREACH: Hydrostatic pressure surged to 16.2 bar (limit 12.0 bar) in Sector 4.',
      step: 1,
    },
    {
      id: 'd1-2',
      timestamp: '14:06:13',
      level: 'risk',
      source: '[Agent: RiskAnalyst]',
      message:
        'CRITICAL EXPOSURE: 14 tunneling specialists in Sector 4 cutting face require immediate extraction.',
      step: 1,
    },
    {
      id: 'd1-3',
      timestamp: '14:06:14',
      level: 'routing',
      source: '[Agent: RouteNavigator]',
      message:
        'Primary extraction path BLUE-1 (E44 Ras Al Khor corridor) computed: 11.21 km, ETA 557s.',
      step: 1,
    },
    {
      id: 'd2-1',
      timestamp: '14:06:18',
      level: 'resource',
      source: '[Agent: FleetDispatcher]',
      message:
        'DCD Rescue Unit 1 dispatched from Creek Command Base along Ras Al Khor E44 arterial.',
      step: 2,
    },
    {
      id: 'd3-1',
      timestamp: '14:07:02',
      level: 'risk',
      source: '[Agent: RiskAnalyst]',
      message:
        'CORRIDOR FAILURE: E44 sabkha settlement severed BLUE-1. Rescue Unit 1 halted at safe perimeter.',
      step: 3,
    },
    {
      id: 'd3-2',
      timestamp: '14:07:03',
      level: 'routing',
      source: '[Agent: RouteNavigator]',
      message:
        'Alternate bypass via Festival City / Nad Al Hamar computed (14.72 km; 13 blocked edges avoided).',
      step: 3,
    },
    {
      id: 'd4-1',
      timestamp: '14:07:10',
      level: 'command',
      source: '[Agent: AuditSafety]',
      message:
        'HITL-409 authorized. DCD Tunnel Rescue Unit 2 dispatched cleanly under RTA / Dubai Civil Defence (DCD) protocol.',
      step: 4,
    },
  ],

  steps: [
    {
      navText: 'SYSTEM NOMINAL. DUBAI METRO BLUE LINE TUNNELING SECURE.',
      navButton: '[ INJECT HAZARD: SALINE INGRESS ]',
      explainerTitle: 'Phase 1: Hydrostatic Breach',
      explainerText:
        'Triggers PIEZO-DUBAI-07 hydrostatic pressure surge (16.2 bar) beneath Dubai Creek Sector 4.',
      siteStatus: 'OPERATIONAL',
      statusLabel: 'SITE OPERATIONAL',
      processingPhases: [
        {
          message: 'Perception: Validating PIEZO-DUBAI-07 hydrostatic reading',
          duration: 1400,
        },
        {
          message: 'RiskAnalyst: Querying Sector 4 exposed chamber roster (14 crew)',
          duration: 1200,
        },
      ],
    },
    {
      navText:
        'CRITICAL ALERT: PIEZO-DUBAI-07 at 16.2 bar. 14 engineers exposed in Sector 4.',
      navButton: '[ AUTHORIZE INITIAL DISPATCH ]',
      explainerTitle: 'Phase 2: E44 Dispatch',
      explainerText:
        'Dispatches Dubai Civil Defence Rescue Unit 1 toward Sector 4 via Ras Al Khor E44 arterial.',
      siteStatus: 'INCIDENT',
      statusLabel: 'CRITICAL ALERT',
      processingPhases: [
        {
          message: 'FleetDispatcher: Mobilizing DCD Rescue Unit 1 via BLUE-1',
          duration: 1400,
        },
      ],
    },
    {
      navText:
        'DISPATCH IN PROGRESS. DCD Rescue Unit 1 en route via Ras Al Khor E44.',
      navButton: '[ INJECT FAULT: E44 SUBSIDENCE ]',
      explainerTitle: 'Phase 3: Arterial Failure',
      explainerText:
        'Injects sabkha settlement along E44 corridor, severing direct ambulance route to Sector 4.',
      siteStatus: 'INCIDENT',
      statusLabel: 'EVACUATION ACTIVE',
      processingPhases: [
        {
          message: 'RouteNavigator: Recomputing non-blocked Dubai Creek bypass road graph',
          duration: 1400,
        },
      ],
    },
    {
      navText:
        'CORRIDOR SEVERED. Festival City / Nad Al Hamar bypass ready for HITL-409 review.',
      navButton: '[ REVIEW & AUTHORIZE REPLAN ]',
      explainerTitle: 'Phase 4: HITL-409 Override',
      explainerText:
        'Review bypass corridor metrics or enter commander constraints before deploying DCD Tunnel Rescue Unit 2.',
      siteStatus: 'AWAITING_APPROVAL',
      statusLabel: 'HITL-409 REQUIRED',
      processingPhases: [
        {
          message: 'FleetDispatcher: Clearing DCD Tunnel Rescue Unit 2 on bypass corridor',
          duration: 1200,
        },
      ],
    },
    {
      navText:
        'REPLAN SUCCESSFUL. DCD Tunnel Rescue Unit 2 extracted all 14 Sector 4 engineers.',
      navButton: '[ VIEW RTA / DCD AUDIT REPORT ]',
      explainerTitle: 'Phase 5: Mission Complete',
      explainerText:
        'All 52 project personnel verified safe under RTA / Dubai Civil Defence (DCD) compliance audit.',
      siteStatus: 'RESOLVED',
      statusLabel: 'INCIDENT RESOLVED',
      processingPhases: [
        {
          message: 'AuditSafety: Compiling verified RTA / DCD compliance record',
          duration: 1000,
        },
      ],
    },
  ],

  planPanel: {
    planSteps: [
      {
        title: '1. Bulkhead Isolation',
        description:
          'Engage Sector 4 TBM hyperbaric bulkhead gates and ramp brine pumps.',
        color: 'orange',
      },
      {
        title: '2. Personnel Extraction',
        description:
          'Extract 14 tunneling specialists from sub-creek Sector 4 shaft.',
        color: 'emerald',
      },
      {
        title: '3. RTA Green Wave',
        description:
          'Preempt signals along Ras Al Khor / Festival City DCD response corridor.',
        color: 'blue',
      },
    ],
    executionMessage: 'EXECUTING DISPATCH...',
    executionSubMessage: 'DCD RESCUE UNIT 1 EN ROUTE VIA E44 ARTERIAL',
    replanTitle: 'Dynamic Corridor Replan Required',
    replanDescription:
      'Ras Al Khor E44 corridor severed by sabkha subsidence. Deploy DCD Tunnel Rescue Unit 2 via Festival City / Nad Al Hamar bypass.',
  },

  impactReport: {
    totalWorkers: 52,
    exposedWorkers: 14,
    coordCycleTime: '18.4s',
    replanningTime: '2.1s',
    metrics: [
      {
        label: 'Hydrostatic Threshold Evaluation',
        simType: 'PIEZO-DUBAI-07 real-time stream',
        result: '16.2 bar confirmed breach',
        resultColor: 'text-emerald-600',
      },
      {
        label: 'Sub-Creek Exposure Roster',
        simType: 'Sector 4 chamber accountability',
        result: '52/52 personnel safe',
        resultColor: 'text-emerald-600',
      },
      {
        label: 'Arterial Bypass Solve',
        simType: 'Festival City / Nad Al Hamar detour',
        result: 'Bypass verified',
        resultColor: 'text-cyan-600',
      },
    ],
  },
};
