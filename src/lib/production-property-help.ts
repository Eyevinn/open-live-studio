/**
 * Help text for each production setting, shown by both looks: Classic as an
 * "i" tooltip (`ProductionConfigFields`), the new look as an inline hint
 * (`NlPropertyFields`, #383). Kept in a plain module so the new look does not
 * import Classic UI components.
 */
export const PROP_TOOLTIPS: Record<string, string> = {
  mix_latency:          'Audio pipeline latency in milliseconds. Higher values improve stability; lower values reduce delay.',
  clock:                'GStreamer pipeline clock. Use TAI to synchronise EFP cameras by absolute timestamp.',
  pgm_resolution:       'Resolution of the programme output.',
  pgm_framerate:        'Frame rate of the programme output.',
  bitrate:              'Video encoding bitrate for the programme output, in kbps.',
  multiview_resolution: 'Resolution of the multiviewer output.',
  multiview_framerate:  'Frame rate of the multiviewer output.',
  multiview_bitrate:    'Video encoding bitrate for the multiviewer output, in kbps.',
  num_aux_buses:        'Number of auxiliary audio send buses. Each aux bus can feed monitors, IFB returns, or external recordings.',
  num_groups:           'Number of group (submix) buses for routing channels to shared processing before the main mix.',
  ebu_main:             'Enables EBU R128 integrated loudness metering on the main programme bus.',
  num_pips:             'Number of Picture-in-Picture slots available in the vision mixer.',
}
