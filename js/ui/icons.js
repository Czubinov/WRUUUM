// Znaki power-upów: te same w HUD, na przycisku dotykowym i w pomocy.
export const ITEM_COLORS = { turbo: '#ff8a1f', tarcza: '#2a8fff', olej: '#7b4dff', rakieta: '#f0303f', impuls: '#0fae86' };
const S = d => `<svg viewBox="0 0 48 48" aria-hidden="true">${d}</svg>`;
export const ITEM_ICONS = {
  turbo: S('<path d="M7 9h9l11 15-11 15H7l11-15z"/><path d="M22 9h9l11 15-11 15h-9l11-15z" opacity=".72"/>'),
  tarcza: S('<path d="M24 4 41 10v13c0 10.5-7 17.500-17 21C14 40.500 7 33.500 7 23V10z"/><path d="M24 11.500v24.700c6.600-2.700 10.500-7 10.500-13.400v-8z" fill="#fff" opacity=".42" style="fill:#fff"/>'),
  olej: S('<path d="M24 4c7 9.500 13 16.500 13 24.500a13 13 0 0 1-26 0C11 20.500 17 13.500 24 4z"/><path d="M17 29a7.500 7.500 0 0 0 7 7.500" fill="none" stroke="#fff" stroke-width="3.200" stroke-linecap="round" style="fill:none"/>'),
  rakieta: S('<path d="M42 6c-10 0-18 4.500-23.500 12.500L10 19.500 5 27l8.500 1 6.500 6.500 1 8.500 7.500-5 1-8.500C37.500 24 42 16 42 6z"/><circle cx="30.500" cy="17.500" r="4" style="fill:#fff" opacity=".8"/><path d="M10 34c-3 1.500-4.500 5-5 9 4-.5 7.500-2 9-5z" opacity=".72"/>'),
  impuls: S('<path d="M27 5 13 26h9l-3 17 16-23H25z"/><path d="M8 12a21 21 0 0 0 0 24M40 12a21 21 0 0 1 0 24" fill="none" stroke-width="3.600" stroke-linecap="round" style="fill:none;stroke:currentColor"/>'),
};
