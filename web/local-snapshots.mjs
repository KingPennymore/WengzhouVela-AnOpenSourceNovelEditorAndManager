// 本地快照：编辑中的文稿每隔一段时间留一份副本，崩溃、误删、误覆盖时可以找回。
// 只写 localStorage（应用私有），不参与工作区同步，也不影响 .vela 文件。

import {say} from './i18n.mjs';

const KEY = 'vela.localSnapshots';
const MAX = 40;
const DAYS = 7;
const MIN_GAP = 20 * 60 * 1000;

export function readSnapshots() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.filter((item) => item && typeof item.text === 'string') : [];
  } catch (error) {
    return [];
  }
}

export function writeSnapshots(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch (error) {
    // 存储满了就丢掉最旧的一半再试一次。
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(Math.ceil(list.length / 2))));
    } catch (ignored) { }
  }
}

export function pruneSnapshots(list, now = Date.now()) {
  const cutoff = now - DAYS * 86400000;
  return list.filter((item) => item && item.at > cutoff).slice(-MAX);
}

export function shouldSnapshot(list, { id, text, now = Date.now() }) {
  for (let index = list.length - 1; index >= 0; index--) {
    const item = list[index];
    if (item.id !== id) continue;
    if (item.text === text) return false;
    return now - item.at >= MIN_GAP;
  }
  return true;
}

export function addSnapshot(list, { id, name, text, now = Date.now() }) {
  const next = pruneSnapshots([...list, { id, name, at: now, chars: text.length, text }], now);
  writeSnapshots(next);
  return next;
}

export function snapshotTitle(item) {
  const when = new Date(item.at).toLocaleString();
  return `${when} · ${item.name} · ${item.chars.toLocaleString()} ${say('字','characters')}`;
}
