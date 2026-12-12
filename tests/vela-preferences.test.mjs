import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseVela,
  velaText,
  createVelaV2,
  effectiveVela,
  editorPreferences,
  setVelaPreference,
  projectWriter,
  rewriteVelaFiles,
} from '../web/vela.mjs';
const book = () =>
  Object.assign(createVelaV2('Book'), {
    editor: {
      lineNumbers: true,
      marginLeft: 8,
      marginRight: 10,
      fontFamily: 'serif',
      autoNouns: false,
      highlightTerms: true,
      glossaryPanel: true,
      snippets: [{ label: 'hello', text: 'hello world' }],
    },
    chapters: { countMode: 'letters', includeHeading: false, templates: [] },
  });
const workspace = (c) => ({
  settings: { novelLineNumbers: false, writer: { countMode: 'nonspace', includeHeading: true } },
  documents: [
    { id: 'c', name: '.vela', path: 'Book/.vela', text: velaText(c) },
    { id: 'b', name: 'a.txt', path: 'Book/a.txt', text: 'text' },
  ],
  activeId: 'b',
});
test('new preferences round trip without changing v2/v3 or unknown extension data', () => {
  for (const version of [2, 3]) {
    const c = { ...book(), version, extensions: { keep: { x: 1 } } };
    assert.deepEqual(parseVela(velaText(c)), c);
  }
});
test('preferences inherit globally, by work and by file, including explicit false', () => {
  const g = {
    ...createVelaV2('', { global: true }),
    editor: { lineNumbers: true, marginLeft: 30 },
  };
  const c = book();
  c.files = { 'a.txt': { editor: { lineNumbers: false } } };
  const result = effectiveVela(g, c, 'a.txt');
  assert.equal(result.editor.lineNumbers, false);
  assert.equal(result.editor.marginLeft, 8);
});
test('editor and writer consumers use project overrides and snippets', () => {
  const w = workspace(book()),
    p = editorPreferences(w, w.documents[1]);
  assert.equal(p.lineNumbers, true);
  assert.equal(p.autoNouns, false);
  assert.equal(p.snippets[0].label, 'hello');
  assert.equal(projectWriter(w, w.documents[1]).countMode, 'letters');
  assert.equal(projectWriter(w, w.documents[1]).includeHeading, false);
});
test('legacy documents without preferences preserve local defaults', () => {
  const w = workspace(createVelaV2('Book'));
  w.settings.novelLineNumbers = true;
  assert.equal(editorPreferences(w, w.documents[1]).lineNumbers, true);
  assert.equal(projectWriter(w, w.documents[1]).countMode, 'nonspace');
});
test('bounds, booleans and nested values are validated', () => {
  for (const patch of [
    { marginLeft: -1 },
    { marginRight: Infinity },
    { lineNumbers: 1 },
    { fontFamily: 'bad\nfont' },
    { snippets: [{ label: 'x', text: 1 }] },
  ])
    assert.throws(() => velaText({ ...book(), editor: patch }));
  assert.throws(() => velaText({ ...book(), files: { 'a.txt': { editor: { marginLeft: -1 } } } }));
  assert.throws(() => velaText({ ...book(), workspaceDefaults: { editor: { marginLeft: -1 } } }));
});
test('legacy AI preferences pass through regular edits and path rewrites as unknown fields', () => {
  const ai = {
    suggestions: true,
    models: { extract: 'legacy-model' },
    targets: { outline: 'notes/story.pcs' },
  };
  const w = workspace({ ...book(), ai });
  setVelaPreference(w, w.documents[1], 'editor', 'lineNumbers', false);
  const after = structuredClone(w);
  rewriteVelaFiles(w, after, 'move', 'Book/notes', 'Book/plan');
  const config = parseVela(after.documents[0].text);
  assert.deepEqual(config.ai, ai);
  assert.equal(config.editor.lineNumbers, false);
});

test('preference writers preserve unknown data and refuse invalid-config fallback overwrite', () => {
  const w = workspace(book());
  setVelaPreference(w, w.documents[1], 'editor', 'lineNumbers', false);
  assert.equal(parseVela(w.documents[0].text).editor.lineNumbers, false);
  w.documents[0].text = '{broken';
  assert.throws(() => setVelaPreference(w, w.documents[1], 'editor', 'lineNumbers', true));
  assert.equal(w.documents[0].text, '{broken');
});

test('new works copy supported defaults without carrying legacy AI preferences or reading lists', () => {
  const defaults = {
    editor: {lineNumbers: true},
    ai: {suggestions: false},
    formats: {outline: {showEditorMarkers: false}},
    reading: {items: [{path: 'other.txt'}], layout: {fontSize: 22}},
  };
  const config = createVelaV2('New', {defaults});
  assert.equal(Object.hasOwn(config, 'ai'), false);
  assert.equal(config.formats.outline.showEditorMarkers, false);
  assert.equal(config.reading.layout.fontSize, 22);
  assert.deepEqual(config.reading.items, []);
  config.editor.lineNumbers = false;
  assert.equal(defaults.editor.lineNumbers, true);
});
