// Each entry pairs a vehicle with one distinct slot on that map. No reserve list.
export const missions = [
  {
    map: 'donetsk', title: '顿涅茨克 · 剧院广场', enemies: [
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
