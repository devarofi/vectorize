/** Brush presets: freehand options plus stroke appearance. Art/pattern brushes are approximated by presets + Scatter. */
export const BRUSH_PRESETS = [
  { id: 'round', name: 'Round 5pt', width: 5, taper: 'none', pressure: false, smoothing: 35, style: { strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: null } },
  { id: 'calligraphic', name: 'Calligraphic', width: 8, taper: 'both', taperAmount: 0.45, pressure: true, smoothing: 55, style: { strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: null } },
  { id: 'ink', name: 'Ink pen', width: 3, taper: 'end', taperAmount: 0.6, pressure: true, smoothing: 45, style: { strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: null } },
  { id: 'marker', name: 'Marker', width: 14, taper: 'none', pressure: false, smoothing: 60, style: { strokeLinecap: 'square', strokeLinejoin: 'round', strokeDasharray: null } },
  { id: 'dashed', name: 'Dashed pencil', width: 2, taper: 'none', pressure: false, smoothing: 20, style: { strokeLinecap: 'butt', strokeLinejoin: 'round', strokeDasharray: '8 6' } },
  { id: 'dotted', name: 'Dotted', width: 4, taper: 'none', pressure: false, smoothing: 20, style: { strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: '0.1 9' } },
  { id: 'hair', name: 'Fine hair', width: 1, taper: 'both', taperAmount: 0.8, pressure: true, smoothing: 30, style: { strokeLinecap: 'round', strokeLinejoin: 'round', strokeDasharray: null } },
];

export const brushById = (id) => BRUSH_PRESETS.find((b) => b.id === id) || null;
