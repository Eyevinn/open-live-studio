export interface TemplateProperty {
  id: string;
  label: string;
  type: 'select' | 'number' | 'boolean';
  default: string | number | boolean;
  unit?: string;
  min?: number;
  max?: number;
  options?: Array<{ value: string; label: string }>;
}

export const PRODUCTION_PROPERTIES: TemplateProperty[] = [
  {
    id: 'pgm_resolution',
    label: 'PGM Resolution',
    type: 'select',
    default: '1280x720',
    options: [
      { value: '3840x2160', label: '4K (3840×2160)' },
      { value: '1920x1080', label: 'HD (1920×1080)' },
      { value: '1280x720',  label: '720p (1280×720)' },
      { value: '720x576',   label: 'SD PAL (720×576)' },
      { value: '720x480',   label: 'SD NTSC (720×480)' },
      { value: '640x360',   label: 'Low (640×360)' },
      { value: '320x240',   label: 'Very Low (320×240)' },
    ],
  },
  {
    id: 'multiview_resolution',
    label: 'Multiview Resolution',
    type: 'select',
    default: '1280x720',
    options: [
      { value: '3840x2160', label: '4K (3840×2160)' },
      { value: '1920x1080', label: 'HD (1920×1080)' },
      { value: '1280x720',  label: '720p (1280×720)' },
      { value: '720x576',   label: 'SD PAL (720×576)' },
      { value: '720x480',   label: 'SD NTSC (720×480)' },
      { value: '640x360',   label: 'Low (640×360)' },
      { value: '320x240',   label: 'Very Low (320×240)' },
    ],
  },
  {
    id: 'pgm_framerate',
    label: 'PGM Frame Rate',
    type: 'select',
    // Must match open-live's behaviour when no frame rate is stored: the backend
    // then runs the program at 25/1 (Eyevinn/open-live#711, PM decision in
    // Eyevinn/open-live#710). Showing anything else here misreports what the
    // program actually runs at.
    default: '25/1',
    options: [
      { value: '10/1',       label: '10 fps' },
      { value: '15/1',       label: '15 fps' },
      { value: '24000/1001', label: '23.976 fps' },
      { value: '24/1',       label: '24 fps' },
      { value: '25/1',       label: '25 fps' },
      { value: '30000/1001', label: '29.97 fps' },
      { value: '30/1',       label: '30 fps' },
      { value: '50/1',       label: '50 fps' },
      { value: '60000/1001', label: '59.94 fps' },
      { value: '60/1',       label: '60 fps' },
    ],
  },
  {
    id: 'multiview_framerate',
    label: 'Multiview Frame Rate',
    type: 'select',
    // Same constraint as pgm_framerate: must match open-live's unset default (25/1).
    default: '25/1',
    options: [
      { value: '10/1',       label: '10 fps' },
      { value: '15/1',       label: '15 fps' },
      { value: '24000/1001', label: '23.976 fps' },
      { value: '24/1',       label: '24 fps' },
      { value: '25/1',       label: '25 fps' },
      { value: '30000/1001', label: '29.97 fps' },
      { value: '30/1',       label: '30 fps' },
      { value: '50/1',       label: '50 fps' },
      { value: '60000/1001', label: '59.94 fps' },
      { value: '60/1',       label: '60 fps' },
    ],
  },
  {
    id: 'bitrate',
    label: 'PGM Encoder Bitrate',
    type: 'number',
    default: 4000,
    unit: 'kbps',
    min: 100,
    max: 100000,
  },
  {
    id: 'multiview_bitrate',
    label: 'Multiview Encoder Bitrate',
    type: 'number',
    default: 4000,
    unit: 'kbps',
    min: 100,
    max: 100000,
  },
  {
    id: 'swap_pvw_pgm',
    label: 'Swap PVW/PGM positions',
    type: 'boolean',
    default: false,
  },
  {
    // Multiviewer tiles (OL-121, open-live docs/specs/multiviewer-tile-layout.md
    // §2.2): `values.multiview_layout`, applied from the next activation. Any
    // other value is a 400 from open-live. Absent means Standard.
    id: 'multiview_layout',
    label: 'Multiviewer Tiles',
    type: 'select',
    default: 'standard',
    options: [
      { value: 'standard', label: 'Standard' },
      { value: 'large',    label: 'Large' },
    ],
  },
  {
    id: 'num_aux_buses',
    label: 'AUX Buses',
    type: 'select',
    default: '2',
    // No '8': Strom's WHEP output carries at most PGM + MON + 6 AUX audio
    // tracks (MAX_WHEP_AUDIO_TRACKS in lib/whep.ts), so AUX7/AUX8 could never be
    // monitored. Productions saved earlier with '8' keep that value — the
    // select editor shows it as a legacy option (PropertyField) instead of
    // rewriting it.
    options: [
      { value: '0', label: 'None' },
      { value: '1', label: '1' },
      { value: '2', label: '2' },
      { value: '4', label: '4' },
      { value: '6', label: '6' },
    ],
  },
  {
    id: 'num_groups',
    label: 'Group Buses',
    type: 'select',
    default: '2',
    options: [
      { value: '0', label: 'None' },
      { value: '1', label: '1' },
      { value: '2', label: '2' },
      { value: '4', label: '4' },
      { value: '6', label: '6' },
      { value: '8', label: '8' },
    ],
  },
  {
    id: 'num_pips',
    label: 'PiP Slots',
    type: 'select',
    default: '0',
    options: [
      { value: '0', label: 'None' },
      { value: '1', label: '1' },
      { value: '2', label: '2' },
      { value: '3', label: '3' },
      { value: '4', label: '4' },
    ],
  },
  {
    id: 'ebu_main',
    label: 'EBU R128 Meter on Main',
    type: 'boolean',
    default: false,
  },
  {
    id: 'mix_latency',
    label: 'Mix Latency',
    type: 'number',
    default: 100,
    unit: 'ms',
    min: 0,
    max: 2000,
  },
  {
    id: 'clock',
    label: 'Flow Clock',
    type: 'select',
    default: '',
    options: [
      { value: '',    label: 'Default (monotonic)' },
      { value: 'tai', label: 'TAI — synchronise EFP sources by absolute timestamp' },
    ],
  },
];
