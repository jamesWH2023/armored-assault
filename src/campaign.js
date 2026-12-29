// The original Tong'an map predates the enemySpawns field in the map files.
export const TONGAN_SPAWNS = [
  [-18, 248], [-76, 286], [-136, 322], [226, 114], [304, 78],
  [346, -18], [54, 102], [-42, 154], [-114, 158],
];

// Each entry pairs a vehicle with one distinct slot on that map. No reserve list.
export const missions = [
  {
    map: 'tongan', title: '同安家园', enemies: [
      ['afv6x6', 0], ['ifv', 1], ['afv8x8', 3], ['mbt', 4], ['afv6x6', 6],
    ],
  },
  {
    map: 'kyiv', title: '基辅郊区 · 伊尔平河谷', enemies: [
      ['mbt', 0], ['ifv', 1], ['spm', 2], ['afv6x6', 4], ['afv8x8', 7], ['ifv', 8],
    ],
  },
  {
    map: 'kharkiv', title: '哈尔科夫 · 自由广场', enemies: [
      ['mbt', 0], ['spm', 1], ['ifv', 3], ['mbt', 4], ['afv6x6', 5], ['afv8x8', 6], ['ifv', 7],
    ],
  },
];

export function campaignOutcome(allies, enemies) {
  if (!allies.some(u => !u.dead)) return 'gameover';
  if (!enemies.some(u => !u.dead)) return 'victory';
  return null;
}
