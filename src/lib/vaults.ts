export type VaultId =
  | 'tools'
  | 'materials'
  | 'ideas'
  | 'experience'
  | 'entertainment'
  | 'demands';

/** Locked order: 工具仓 → 资料仓 → 创意仓 → 经验仓 → 娱乐仓 → 需求仓 */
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
    id: 'ideas' as const,
    nameZh: '创意仓',
    nameEn: 'Ideas',
    href: '/ideas/',
    blurb: '灵感、概念与可展开的创意草稿',
  },
  {
    id: 'experience' as const,
    nameZh: '经验仓',
    nameEn: 'Experience',
    href: '/experience/',
    blurb: '做过之后留下的教训、案例与实践笔记',
  },
  {
    id: 'entertainment' as const,
    nameZh: '娱乐仓',
    nameEn: 'Entertainment',
    href: '/entertainment/',
    blurb: '好看、好玩、轻松一刷的节目、游戏与片段',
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
  tagline: '工具能用、资料能查、创意可记、经验可复盘、娱乐可逛、需求看热度',
  taglineEn: 'Tools, materials, ideas, experience, entertainment, and ranked demands',
} as const;
