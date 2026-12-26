// Stawka: zmyślone zespoły i kierowcy. Wszystkie auta są identyczne, wybór zespołu to tylko barwy.
export const TEAMS = [
  { id: 'husaria',  name: 'Husaria',  a: '#f6f5f1', b: '#d8232a', c: '#17181d', drivers: [['Jan Skrzydło', 'SKR', 12], ['Ola Hetman', 'HET', 83]] },
  { id: 'kometa',   name: 'Kometa',   a: '#1b3fd6', b: '#6ac7ff', c: '#ffd21f', drivers: [['Mateo Reyes', 'REY', 7], ['Ida Lindqvist', 'LIN', 21]] },
  { id: 'grzmot',   name: 'Grzmot',   a: '#ffd21f', b: '#17181d', c: '#ffffff', drivers: [['Tobi Okafor', 'OKA', 44], ['Nela Burza', 'BUR', 19]] },
  { id: 'vulcano',  name: 'Vulcano',  a: '#ff6a13', b: '#2b2d33', c: '#ffe2c2', drivers: [['Luca Ferrante', 'FER', 16], ['Ana Duarte', 'DUA', 55]] },
  { id: 'smok',     name: 'Smok',     a: '#0f8a4a', b: '#c6f04d', c: '#0b1f14', drivers: [['Leo Hartmann', 'HAR', 27], ['Mei Tan', 'TAN', 88]] },
  { id: 'nordwind', name: 'Nordwind', a: '#1fb8a6', b: '#e4eaec', c: '#16323a', drivers: [['Eero Laine', 'LAI', 77], ['Freya Dahl', 'DAH', 5]] },
  { id: 'flamingo', name: 'Flamingo', a: '#ff7fb0', b: '#20285c', c: '#ffffff', drivers: [['Remy Colbert', 'COL', 31], ['Zoe Marchetti', 'MAR', 10]] },
  { id: 'obsydian', name: 'Obsydian', a: '#202128', b: '#7a4dff', c: '#c9ff3b', drivers: [['Kaito Mori', 'MOR', 22], ['Sasha Volkov', 'VOL', 13]] },
  { id: 'mistral',  name: 'Mistral',  a: '#3aa0ff', b: '#ffffff', c: '#e3372c', drivers: [['Hugo Lambert', 'LAM', 3], ['Priya Nair', 'NAI', 64]] },
  { id: 'rubin',    name: 'Rubin',    a: '#9c1232', b: '#e7b14a', c: '#fff3dc', drivers: [['Omar Haddad', 'HAD', 18], ['Clara Novak', 'NOV', 91]] },
];
export const teamById = id => TEAMS.find(t => t.id === id) || TEAMS[0];
/** 20 aut w kolejności „siły” stawki. */
export const FIELD = [0, 1].flatMap(k => TEAMS.map(t => ({ team: t, name: t.drivers[k][0], tag: t.drivers[k][1], no: t.drivers[k][2], second: k === 1 })));
