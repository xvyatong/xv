export type VaultId = 'tools' | 'materials' | 'demands';

export const VAULTS = [
  {
    id: 'tools' as const,
    nameZh: '工具仓',
    nameEn: 'Tools',
    href: '/tools/',
    blurb: '可用的工具与可再做成 web / exe / apk / bat 的点子',
  },
  {
    id: 'materials' as const,
    nameZh: '资料仓',
    nameEn: 'Materials',
    href: '/materials/',
    blurb: 'skills、prompts、项目摘要、窍门与参考',
  },
  {
    id: 'demands' as const,
    nameZh: '需求仓',
    nameEn: 'Demands',
    href: '/demands/',
    blurb: 'agent / 爬虫整理的候选；一点赞，看热度',
  },
] as const;

export function vaultById(id: VaultId) {
  return VAULTS.find((v) => v.id === id)!;
}

export const SITE = {
  nameZh: '新生活指南',
  nameEn: 'New Living Guide',
  tagline: '工具能用、资料能查、需求看热度',
  taglineEn: 'Things to use, knowledge to read, ranked wishes to boost',
} as const;
