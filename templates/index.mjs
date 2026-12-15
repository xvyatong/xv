import * as demands from './vaults/demands.mjs';
import * as entertainment from './vaults/entertainment.mjs';
import * as experience from './vaults/experience.mjs';
import * as ideas from './vaults/ideas.mjs';
import * as materials from './vaults/materials.mjs';
import * as tools from './vaults/tools.mjs';

/** 访客站和管理预览都只调用这一棵模板树。 */
const BY_VAULT = { tools, materials, ideas, experience, entertainment, demands };

export function templateFor(vault) {
  const mod = BY_VAULT[vault];
  if (!mod) throw new Error(`未知仓：${vault}`);
  return mod;
}

export function renderCard(entry, opts = {}) {
  return templateFor(entry.vault).renderCard(entry, opts);
}

export function renderDetail(entry, opts = {}) {
  return templateFor(entry.vault).renderDetail(entry, opts);
}

export function renderEmpty(vault) {
  return templateFor(vault).renderEmpty();
}

export function renderList(vault, entries, opts = {}) {
  if (!entries.length) return renderEmpty(vault);
  return entries.map((entry) => renderCard(entry, opts)).join('\n');
}

export const templateIds = Object.keys(BY_VAULT);
