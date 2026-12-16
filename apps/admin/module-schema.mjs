const KEY = /^[a-z][A-Za-z0-9]{0,40}$/;

export function defaultSettings(schema) {
  const settings = {};
  for (const [key, prop] of Object.entries(schema?.properties || {})) {
    if (Object.hasOwn(prop, 'default')) settings[key] = prop.default;
  }
  return settings;
}

export function validateSettings(schema, value, mode = 'json') {
  if (!schema || schema.type !== 'object' || schema.additionalProperties !== false) {
    throw new Error('这个模块的设置格式不能用。');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('设置必须是一组字段。');
  }
  const allowed = schema.properties || {};
  const extra = Object.keys(value).filter((key) => !Object.hasOwn(allowed, key));
  if (extra.length) throw new Error('有不能识别的设置项。');
  const settings = {};
  for (const [key, prop] of Object.entries(allowed)) {
    if (!KEY.test(key)) throw new Error('有不能识别的设置项。');
    if (!Object.hasOwn(value, key) || value[key] === '') {
      if (!Object.hasOwn(prop, 'default')) throw new Error(`${label(prop, key)}不能空着。`);
      settings[key] = prop.default;
      continue;
    }
    settings[key] = checkValue(prop, value[key], mode, key);
  }
  return settings;
}

export function settingsFromForm(schema, form) {
  const raw = {};
  for (const key of Object.keys(schema?.properties || {})) {
    if (form && Object.hasOwn(form, key)) raw[key] = form[key];
  }
  return validateSettings(schema, raw, 'form');
}

export function settingsFromJson(schema, text) {
  if (typeof text !== 'string' || text.length > 4000) throw new Error('设置太长。');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error('设置里有不能使用的字符。');
  if (/"__proto__"|"constructor"|"prototype"/.test(text)) throw new Error('设置里有不能使用的字段。');
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('设置不是合法的 JSON。'); }
  return validateSettings(schema, value, 'json');
}

export function isSettingsSchema(schema) {
  if (!schema || schema.type !== 'object' || schema.additionalProperties !== false) return false;
  const properties = schema.properties || {};
  if (typeof properties !== 'object' || Array.isArray(properties)) return false;
  return Object.entries(properties).every(([key, prop]) => KEY.test(key) && isProp(prop));
}

function label(prop, key) {
  return prop?.title || key;
}

function isProp(prop) {
  if (!prop || typeof prop.title !== 'string' || prop.title.length > 40) return false;
  if (prop.help !== undefined && (typeof prop.help !== 'string' || prop.help.length > 120)) return false;
  if (prop.type === 'integer') {
    return Number.isInteger(prop.minimum) && Number.isInteger(prop.maximum) &&
      Number.isInteger(prop.default) && prop.minimum <= prop.default && prop.default <= prop.maximum &&
      prop.minimum >= 0 && prop.maximum <= 100000;
  }
  if (prop.type === 'string') {
    const max = prop.maxLength || 80;
    return Number.isInteger(max) && max >= 1 && max <= 80 && typeof prop.default === 'string' &&
      prop.default.length <= max && (prop.pattern === undefined || (typeof prop.pattern === 'string' && prop.pattern.length <= 80));
  }
  return false;
}

function checkValue(prop, value, mode, key) {
  if (prop.type === 'integer') {
    const number = mode === 'form' ? readInteger(value) : value;
    if (typeof number !== 'number' || !Number.isInteger(number) || number < prop.minimum || number > prop.maximum) {
      throw new Error(`${label(prop, key)}要填 ${prop.minimum} 到 ${prop.maximum} 的整数。`);
    }
    return number;
  }
  if (prop.type === 'string') {
    const text = typeof value === 'string' ? value : '';
    if (typeof value !== 'string' || text.length > (prop.maxLength || 80)) {
      throw new Error(`${label(prop, key)}格式不对。`);
    }
    if (prop.pattern && !new RegExp(`^(?:${prop.pattern})$`).test(text)) {
      throw new Error(`${label(prop, key)}格式不对。`);
    }
    return text;
  }
  throw new Error(`${label(prop, key)}不能使用。`);
}

function readInteger(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^\d{1,6}$/.test(value)) return Number(value);
  return Number.NaN;
}
