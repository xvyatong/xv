/** Locked order: 工具仓 → 资料仓 → 创意仓 → 经验仓 → 娱乐仓 → 需求仓 */

export const VAULT_IDS = [
  'tools',
  'materials',
  'ideas',
  'experience',
  'entertainment',
  'demands',
];

export const VAULTS = [
  {
    id: 'tools',
    nameZh: '工具仓',
    nameEn: 'Tools',
    href: '/tools/',
    blurb: '可用的工具与可再做成 web / exe / apk / bat 的点子',
  },
  {
    id: 'materials',
    nameZh: '资料仓',
    nameEn: 'Materials',
    href: '/materials/',
    blurb: 'skills、prompts、项目摘要、窍门与参考',
  },
  {
    id: 'ideas',
    nameZh: '创意仓',
    nameEn: 'Ideas',
    href: '/ideas/',
    blurb: '灵感、概念与可展开的创意草稿',
  },
  {
    id: 'experience',
    nameZh: '经验仓',
    nameEn: 'Experience',
    href: '/experience/',
    blurb: '做过之后留下的教训、案例与实践笔记',
  },
  {
    id: 'entertainment',
    nameZh: '娱乐仓',
    nameEn: 'Entertainment',
    href: '/entertainment/',
    blurb: '好看、好玩、轻松一刷的节目、游戏与片段',
  },
  {
    id: 'demands',
    nameZh: '需求仓',
    nameEn: 'Demands',
    href: '/demands/',
    blurb: 'agent / 爬虫整理的候选；一点赞，看热度',
  },
];

export const SITE = {
  nameZh: '新生活指南',
  nameEn: 'New Living Guide',
  tagline: '工具能用、资料能查、创意可记、经验可复盘、娱乐可逛、需求看热度',
  taglineEn: 'Tools, materials, ideas, experience, entertainment, and ranked demands',
};

export const KINDS = {
  tools: [
    { id: 'tool', label: '工具' },
    { id: 'script', label: '脚本' },
    { id: 'idea', label: '点子' },
  ],
  materials: [
    { id: 'skill', label: '技能' },
    { id: 'prompt', label: '提示词' },
    { id: 'project', label: '项目' },
    { id: 'tip', label: '窍门' },
    { id: 'reference', label: '参考' },
  ],
  ideas: [
    { id: 'concept', label: '概念' },
    { id: 'sketch', label: '草稿' },
    { id: 'prompt-seed', label: '提示词种子' },
    { id: 'other', label: '其他' },
  ],
  experience: [
    { id: 'lesson', label: '教训' },
    { id: 'case', label: '案例' },
    { id: 'reflection', label: '复盘' },
    { id: 'practice', label: '实践' },
  ],
  entertainment: [
    { id: 'show', label: '节目' },
    { id: 'game', label: '游戏' },
    { id: 'music', label: '音乐' },
    { id: 'clip', label: '片段' },
    { id: 'other', label: '其他' },
  ],
  demands: [
    { id: 'feature', label: '功能' },
    { id: 'customize', label: '定制' },
    { id: 'improvement', label: '改进' },
    { id: 'other', label: '其他' },
  ],
};

export const PUBLISH_STATUSES = [
  { id: 'draft', label: '草稿' },
  { id: 'published', label: '已发布' },
  { id: 'archived', label: '已归档' },
];

export const DEMAND_STATUSES = [
  { id: 'open', label: '待看' },
  { id: 'accepted', label: '采纳' },
  { id: 'done', label: '已做' },
  { id: 'deferred', label: '以后' },
];

export const ARTIFACT_TYPES = [
  { id: 'web-local', label: '网页' },
  { id: 'exe', label: 'Windows 安装包' },
  { id: 'apk', label: 'Android 安装包' },
  { id: 'bat', label: '脚本' },
  { id: 'docs-only', label: '说明 / 源码' },
];

export const ARTIFACT_STATUSES = [
  { id: 'ready', label: '可用' },
  { id: 'trying', label: '尝试中' },
  { id: 'planned', label: '规划中' },
  { id: 'unsupported', label: '暂不支持' },
  { id: 'failed', label: '未成功' },
];

export function vaultById(id) {
  const vault = VAULTS.find((item) => item.id === id);
  if (!vault) throw new Error(`未知仓：${id}`);
  return vault;
}

export function kindLabel(vault, kind) {
  return KINDS[vault]?.find((item) => item.id === kind)?.label || kind || '';
}

export function entryTitleField(vault) {
  return vault === 'demands' ? 'title_zh' : 'name_zh';
}
