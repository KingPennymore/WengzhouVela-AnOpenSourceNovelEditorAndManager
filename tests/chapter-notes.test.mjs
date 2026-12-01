import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_CHAPTER_SUMMARY,chapterKey,chapterKeys,normalizeChapterTitle,sanitizeChapterSummary,summaryMap,summaryText} from '../web/chapter-notes.mjs';

test('chapter notes: titles normalize whitespace and case for stable keys', () => {
  assert.equal(normalizeChapterTitle('  第一章   风起 '), '第一章 风起');
  assert.equal(normalizeChapterTitle('Chapter  One'), 'chapter one');
  assert.equal(chapterKey('第一章 风起'), chapterKey(' 第一章  风起 '));
});

test('chapter notes: duplicate headings get increasing occurrences', () => {
  const keys=chapterKeys({sections:[
    {title:'章前内容',kind:'preamble'},
    {title:'第一章 风起',kind:'chapter'},
    {title:'第一章 风起',kind:'chapter'},
    {title:'全文（未识别章节）',kind:'document'}
  ]});
  assert.equal(keys[0],null);
  assert.equal(keys[1],chapterKey('第一章 风起',0));
  assert.equal(keys[2],chapterKey('第一章 风起',1));
  assert.equal(keys[3],chapterKey('全文（未识别章节）',0));
});

test('chapter notes: summary sanitizing trims lines and caps length', () => {
  assert.equal(sanitizeChapterSummary('  第一行\r\n第二行  '), '第一行\n第二行');
  assert.equal([...sanitizeChapterSummary('字'.repeat(MAX_CHAPTER_SUMMARY+20))].length, MAX_CHAPTER_SUMMARY);
  assert.equal(sanitizeChapterSummary(null), '');
});

test('chapter notes: malformed maps and entries degrade safely', () => {
  assert.deepEqual(summaryMap(null), {});
  assert.deepEqual(summaryMap([]), {});
  assert.equal(summaryText({summary:'可读'}), '可读');
  assert.equal(summaryText({summary:3}), '');
});
