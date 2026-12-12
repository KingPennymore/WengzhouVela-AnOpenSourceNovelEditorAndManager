// Optional v2/v3 editing preferences.
import { say } from './i18n.mjs';
import { normalizeFontName } from './app-core/system-fonts.mjs';
const fail = (path) => {
  throw Error(
    say(
      `${path} 配置无效，请检查字段类型与范围。`,
      `${path} is invalid. Check its type and range.`,
    ),
  );
};
const bool = (value, key, path) => {
  if (value[key] !== undefined && typeof value[key] !== 'boolean') fail(path + '.' + key);
};
export function validatePreferences(value) {
  const editor = value.editor || {};
  for (const key of ['lineNumbers', 'autoNouns', 'highlightTerms', 'glossaryPanel'])
    bool(editor, key, 'editor');
  for (const key of ['marginLeft', 'marginRight'])
    if (
      editor[key] !== undefined &&
      (!Number.isFinite(editor[key]) || editor[key] < 0 || editor[key] > 120)
    )
      fail('editor.' + key);
  if (
    editor.fontFamily !== undefined &&
    (typeof editor.fontFamily !== 'string' ||
      normalizeFontName(editor.fontFamily) !== editor.fontFamily)
  )
    fail('editor.fontFamily');
  if (editor.snippets !== undefined) {
    if (!Array.isArray(editor.snippets) || editor.snippets.length > 256) fail('editor.snippets');
    for (const item of editor.snippets)
      if (
        !item ||
        typeof item.label !== 'string' ||
        !item.label.trim() ||
        item.label.length > 80 ||
        typeof item.text !== 'string' ||
        item.text.length > 8192
      )
        fail('editor.snippets');
  }
  const chapters = value.chapters || {};
  bool(chapters, 'includeHeading', 'chapters');
  if (chapters.countMode !== undefined && !['nonspace', 'letters'].includes(chapters.countMode))
    fail('chapters.countMode');
}
