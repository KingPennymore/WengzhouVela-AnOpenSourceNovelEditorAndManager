import test from 'node:test';
import assert from 'node:assert/strict';
import {tidyChapter,mapChapterFormats} from '../web/chapter-tidy.mjs';

test('chapter tidy: one paragraph per non-empty line with blank lines and indents', () => {
  assert.equal(tidyChapter('第一段\n第二段').text, '　　第一段\n\n　　第二段');
});

test('chapter tidy: rebuilds inconsistent blank lines and indents without losing text', () => {
  const source = '\n\n　　第一段  \n\n\n第二段\n　　第三段\n\n';
  const result = tidyChapter(source);
  assert.equal(result.text, '　　第一段\n\n　　第二段\n\n　　第三段');
  assert.equal(result.paragraphs, 3);
  assert.equal(result.changed, true);
});

test('chapter tidy: both switches off still strips stray outer whitespace', () => {
  assert.equal(tidyChapter('　　第一段\n第二段\n\n第三段', {blankLines: false, indent: false}).text, '第一段\n第二段\n第三段');
});

test('chapter tidy: indentation only still closes up blank lines', () => {
  assert.equal(tidyChapter('第一段\n\n第二段', {blankLines: false}).text, '　　第一段\n　　第二段');
});

test('chapter tidy: scene separators stay on their own line and are not indented', () => {
  assert.equal(tidyChapter('第一段\n***\n第二段').text, '　　第一段\n\n***\n\n　　第二段');
  assert.equal(tidyChapter('第一段\n——\n第二段').text, '　　第一段\n\n——\n\n　　第二段');
});

test('chapter tidy: already tidy text reports no change', () => {
  const text = '　　第一段\n\n　　第二段';
  const result = tidyChapter(text);
  assert.equal(result.text, text);
  assert.equal(result.changed, false);
});

test('chapter tidy: empty and whitespace-only chapters become empty', () => {
  assert.equal(tidyChapter('').text, '');
  assert.equal(tidyChapter('\n\n　　\n').text, '');
  assert.equal(tidyChapter('').changed, false);
});

test('chapter tidy: CRLF input is normalized', () => {
  assert.equal(tidyChapter('第一段\r\n第二段').text, '　　第一段\n\n　　第二段');
});

test('chapter tidy: format remapping follows rebuilt lines and surrounding text', () => {
  const body = '第一段\n第二段';
  const result = tidyChapter(body);
  const first = result.segments[0];
  const prefix = 1;
  const insertLength = prefix + result.text.length;
  const formats = {
    entries: [
      {id: 'align', group: 'blocks', type: 'align', value: 'center', from: 0, to: 3},
      {id: 'bold', group: 'marks', type: 'strong', from: 0, to: 3},
      {id: 'after', group: 'blocks', type: 'align', value: 'right', from: body.length, to: body.length + 2}
    ]
  };
  const mapped = mapChapterFormats(formats, {
    bodyFrom: 0,
    bodyTo: body.length,
    segments: result.segments,
    prefixLength: prefix,
    newLength: result.text.length,
    insertLength
  });
  const align = mapped.entries.find(entry => entry.id === 'align');
  const bold = mapped.entries.find(entry => entry.id === 'bold');
  const after = mapped.entries.find(entry => entry.id === 'after');
  assert.equal(align.from, prefix + first.newLineFrom);
  assert.equal(align.to, prefix + first.newLineTo);
  assert.equal(bold.from, prefix + first.newTextFrom);
  assert.equal(bold.to, prefix + first.newTextTo);
  assert.equal(after.from, body.length + insertLength - body.length);
  assert.equal(after.to, body.length + 2 + insertLength - body.length);
});

test('chapter tidy: format remapping keeps entries before and after a shifted body', () => {
  const body = '第一段\n\n第二段';
  const result = tidyChapter(body);
  const formats = {
    entries: [
      {id: 'before', group: 'blocks', type: 'align', value: 'center', from: 2, to: 4},
      {id: 'after', group: 'blocks', type: 'align', value: 'right', from: 100, to: 104}
    ]
  };
  const mapped = mapChapterFormats(formats, {
    bodyFrom: 10,
    bodyTo: 10 + body.length,
    segments: result.segments,
    prefixLength: 1,
    newLength: result.text.length,
    insertLength: 1 + result.text.length
  });
  assert.deepEqual(mapped.entries.find(entry => entry.id === 'before'), {id: 'before', group: 'blocks', type: 'align', value: 'center', from: 2, to: 4});
  assert.equal(mapped.entries.find(entry => entry.id === 'after').from, 100 + (1 + result.text.length - body.length));
});
