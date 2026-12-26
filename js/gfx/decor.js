// Rozmieszczenie obiektów przy torach. s w metrach od mety, side: L/R, gap: metry za barierą.
export const DECOR = {
  austria: {
    pits: { from: 4150, to: 250, side: 'R', gap: 9 }, gantries: [1180, 2560, 3480],
    stands: [{ s: 60, side: 'L', len: 230, rows: 12, roof: 1 }, { s: 4180, side: 'L', len: 130, rows: 9, roof: 1 }, { s: 470, side: 'L', len: 90, rows: 10 }, { s: 1395, side: 'L', len: 120, rows: 14, roof: 1 }, { s: 1250, side: 'L', len: 80, rows: 8 }, { s: 2215, side: 'L', len: 110, rows: 11 }, { s: 2700, side: 'R', len: 100, rows: 9 }, { s: 3850, side: 'L', len: 110, rows: 12, roof: 1 }],
    brake: [1, 3, 4, 6, 9], landmark: { type: 'arch', x: 120, y: -140 },
  },
  bahrain: {
    pits: { from: 5110, to: 380, side: 'R', gap: 9 }, gantries: [1180, 3150, 4560],
    stands: [{ s: 120, side: 'L', len: 260, rows: 14, roof: 1 }, { s: 5230, side: 'L', len: 180, rows: 12, roof: 1 }, { s: 735, side: 'L', len: 130, rows: 13, roof: 1 }, { s: 1540, side: 'L', len: 90, rows: 9 }, { s: 2700, side: 'R', len: 100, rows: 10 }, { s: 4920, side: 'L', len: 110, rows: 12, roof: 1 }],
    brake: [1, 4, 8, 10, 11, 14], landmark: { type: 'tower', s: 620, side: 'R', gap: 46 },
  },
  suzuka: {
    pits: { from: 5650, to: 390, side: 'R', gap: 9 }, gantries: [1760, 3560, 4600],
    stands: [{ s: 110, side: 'L', len: 260, rows: 14, roof: 1 }, { s: 5690, side: 'L', len: 150, rows: 11, roof: 1 }, { s: 760, side: 'L', len: 150, rows: 11 }, { s: 1250, side: 'L', len: 90, rows: 9 }, { s: 1590, side: 'L', len: 100, rows: 8 }, { s: 2935, side: 'R', len: 110, rows: 10, roof: 1 }, { s: 3900, side: 'R', len: 110, rows: 9 }, { s: 5390, side: 'L', len: 120, rows: 12, roof: 1 }],
    brake: [1, 8, 9, 11, 13, 16], landmark: { type: 'wheel', s: 5560, side: 'L', gap: 62 },
  },
};
