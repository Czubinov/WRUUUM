// Palety i nastrój trzech torów. Kolory są zwykłym #hex (sRGB).
export const THEMES = {
  alps: {
    night: false, ui: { main: '#0f7a4a', soft: '#dff3d8', ink: '#08261a', hot: '#ff4326' },
    sky: { top: '#2a78cf', mid: '#7dbfee', low: '#e4f4f2', sun: '#fff4d2', dir: [0.42, 0.74, -0.46], glow: 0.55, stars: 0 },
    fog: ['#cfe9ee', 380, 3400],
    light: { sun: '#fff0cf', sunI: 3.1, sky: '#d6edff', ground: '#93b56c', hemi: 1.75 },
    asphalt: '#747781', patch: '#6a6d78', groove: '#50525c', line: '#f7f7f2',
    kerb: ['#e3372c', '#faf8f1'], grass: ['#6fbb47', '#62ae3e'], gravel: '#dfcda2', tarmac: '#777a84', paint: ['#e3372c', '#f7f5ee'], sand: '#d9c08c',
    terrain: ['#78bf4c', '#5aa23c', '#8cc95a'], high: '#6d9a55', rock: '#8d929b', wall: '#eef0f2', wallTop: '#c9ced4', tyre: ['#23242a', '#e3372c', '#f7f5ee'],
    seats: ['#e3372c', '#f2f2ee', '#1f6fc4'], building: '#f4f5f3', glass: '#3c5f7a', roof: '#d7dbe0',
  },
  desert: {
    night: true, ui: { main: '#3a2a7a', soft: '#e9e1ff', ink: '#120c30', hot: '#ff8a1f' },
    sky: { top: '#0c1038', mid: '#2a1f5e', low: '#6d3f74', sun: '#dfe6ff', dir: [0.5, 0.72, 0.34], glow: 0.18, stars: 1 },
    fog: ['#4a2f62', 300, 2700],
    light: { sun: '#e9ecff', sunI: 1.9, sky: '#e4e4ff', ground: '#b0906e', hemi: 2.35 },
    asphalt: '#767985', patch: '#6d707c', groove: '#4f515b', line: '#ffffff',
    kerb: ['#e23b2e', '#ffffff'], grass: ['#c89a63', '#bd8f59'], gravel: '#cfa873', tarmac: '#6f7280', paint: ['#1d8f93', '#f3eee2'], sand: '#c89a63',
    terrain: ['#c39360', '#a97a4d', '#d3a670'], high: '#8a5f48', rock: '#7a5648', wall: '#f1eee6', wallTop: '#c8c2b6', tyre: ['#1d1e24', '#1d8f93', '#f3eee2'],
    seats: ['#1d8f93', '#f3eee2', '#d9503c'], building: '#f3eee2', glass: '#ffd98a', roof: '#e6dfd2',
  },
  sakura: {
    night: false, ui: { main: '#c2355e', soft: '#ffe3ea', ink: '#3a0f22', hot: '#ff5a36' },
    sky: { top: '#3f6fc0', mid: '#f0a9a0', low: '#ffe2b6', sun: '#ffd9a0', dir: [-0.72, 0.36, 0.48], glow: 0.95, stars: 0 },
    fog: ['#f7cdb4', 340, 3200],
    light: { sun: '#ffd3a1', sunI: 3.3, sky: '#dedcff', ground: '#b0946f', hemi: 1.85 },
    asphalt: '#75727e', patch: '#6b6874', groove: '#504c57', line: '#fbf7ef',
    kerb: ['#df3a3a', '#fbf7ef'], grass: ['#86b651', '#79a948'], gravel: '#d8c4a4', tarmac: '#757380', paint: ['#2f7f5b', '#fbf7ef'], sand: '#d8c4a4',
    terrain: ['#83b24e', '#6b9b40', '#98c05e'], high: '#7a9a58', rock: '#8f8791', wall: '#f5f0ea', wallTop: '#cfc6c0', tyre: ['#25232b', '#df3a3a', '#fbf7ef'],
    seats: ['#df3a3a', '#fbf7ef', '#3f6fc0'], building: '#f5f0ea', glass: '#5b6f94', roof: '#ddd3cc',
  },
  // --- tory arcade ---
  lunapark: {
    night: false, ui: { main: '#c2267a', soft: '#ffe3f1', ink: '#3a0f2c', hot: '#ff4f5e' },
    sky: { top: '#3a2f8f', mid: '#d8609c', low: '#ffc98a', sun: '#ffe0a8', dir: [-0.62, 0.30, 0.52], glow: 0.85, stars: 0.5 },
    fog: ['#f0a08e', 420, 3400], light: { sun: '#ffd2a0', sunI: 2.9, sky: '#d9c8ff', ground: '#9a6f8a', hemi: 2.1 },
    road: ['#5d5488', '#665d94'], roadM: ['#e2456f', '#f0608a'], edge: '#ffe45a', dash: '#ffffff', kerb: ['#ff4f5e', '#fff6e8'], wall: ['#fff6e8', '#ff4f5e'], glow: ['#ffd23f', '#ff7ac0'], deck: '#4a3f86', under: '#6c5fb4', pad: ['#ff8a1f', '#fff27a'], post: '#fff6e8',
  },
  wulkan: {
    night: false, ui: { main: '#8a2413', soft: '#ffe2d3', ink: '#2c0c06', hot: '#ff6a13' },
    sky: { top: '#2b1226', mid: '#8a3126', low: '#ff9a45', sun: '#ffcf8a', dir: [0.55, 0.42, -0.5], glow: 0.8, stars: 0 },
    fog: ['#c65a30', 380, 2900], light: { sun: '#ffc08a', sunI: 2.7, sky: '#ffb08a', ground: '#a8442a', hemi: 1.9 }, trail: '#ff7a1f',
    road: ['#46434d', '#4d4a55'], roadM: ['#6a3a34', '#76433b'], edge: '#ff9a2f', dash: '#ffcf6a', kerb: ['#ffc21f', '#2a2830'], wall: ['#ffc21f', '#2a2830'], glow: ['#ff6a13', '#ffb03a'], deck: '#36333c', under: '#4b4550', pad: ['#1fb6ff', '#c8f6ff'], post: '#4a4148',
  },
  orbita: {
    night: true, ui: { main: '#1b2f8f', soft: '#dfe8ff', ink: '#070b22', hot: '#ff3fb4' },
    sky: { top: '#050716', mid: '#0b1030', low: '#1a1446', sun: '#ffffff', dir: [0.45, 0.62, 0.55], glow: 0.35, stars: 1 },
    fog: ['#0b1030', 2600, 9000], light: { sun: '#f4f6ff', sunI: 2.6, sky: '#c4ceff', ground: '#7a68c8', hemi: 2.3 }, trail: '#59e8ff',
    road: ['#44559c', '#4c5eaa'], roadM: ['#6a45b8', '#7850c8'], edge: '#42e6ff', dash: '#d5deff', kerb: ['#ff3fb4', '#3b2a7a'], wall: ['#e8edff', '#6a7be0'], glow: ['#42e6ff', '#ff3fb4'], deck: '#1a2250', under: '#3a4a94', pad: ['#ff3fb4', '#ffe0f4'], post: '#7f8fd8',
  },
};

// Zmyślone marki na bandach: żadnych prawdziwych sponsorów.
export const BRANDS = [
  ['GRZMOT', '#ffd21f', '#16130f'], ['PIEROGI+', '#ffffff', '#d8232a'], ['ORBITA', '#1b3fd6', '#ffffff'], ['BOLID', '#ff4326', '#ffffff'],
  ['KOMPOT', '#7a1f5c', '#ffd7ea'], ['VOLTA', '#12a36b', '#ffffff'], ['BURZA', '#17181d', '#7fe3ff'], ['TURBO-SER', '#ffb300', '#5a1a00'],
];
