import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeImageText, paginate, wrapText, verticalColumns, imageFileName} from '../web/text-image.mjs';

test('text image: normalize keeps paragraphs and trims the default indent', () => {
  assert.equal(normalizeImageText('　　第一段  \n\n\n\n第二段\n'), '第一段\n\n第二段');
  assert.equal(normalizeImageText('　　第一段\n第二段'), '第一段\n第二段');
  assert.equal(normalizeImageText('　　第一段', {trimIndent:false}), '　　第一段');
});

test('text image: wrapping respects width and keeps closing punctuation on the line', () => {
  const measure = text => [...text].length * 10;
  assert.deepEqual(wrapText('一二三四五六', 32, measure), ['一二三', '四五六']);
  assert.deepEqual(wrapText('一二三。四', 32, measure), ['一二三。', '四']);
  assert.deepEqual(wrapText('一二三四。', 32, measure), ['一二三', '四。']);
  assert.deepEqual(wrapText('第一段\n\n第二段', 100, measure), ['第一段', '', '第二段']);
});

test('text image: vertical columns break at paragraphs and column length', () => {
  assert.deepEqual(verticalColumns('甲乙\n丙丁', 3), ['甲乙', '丙丁']);
  assert.deepEqual(verticalColumns('一二三四五', 2), ['一二', '三四', '五']);
});

test('text image: pagination never drops content', () => {
  assert.deepEqual(paginate([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(paginate([], 2), [[]]);
});

test('text image: export name is filesystem safe and numbered for multi-page', () => {
  const date = new Date(2026, 11, 1);
  assert.equal(imageFileName('第一章 / 雨夜', 0, 1, date), '第一章 _ 雨夜-文字图-20261201.png');
  assert.equal(imageFileName('第一章 / 雨夜', 1, 3, date), '第一章 _ 雨夜-文字图-20261201-2.png');
  assert.equal(imageFileName('   ', 0, 1, date), '文舟-文字图-20261201.png');
});
