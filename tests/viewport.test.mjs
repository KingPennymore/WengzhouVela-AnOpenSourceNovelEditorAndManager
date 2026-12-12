import assert from 'node:assert/strict';
import test from 'node:test';
import {viewportGeometry, visibleViewport} from '../web/viewport.mjs';

test('uses the visible area once for overlay and native-resized keyboards', () => {
  assert.deepEqual(viewportGeometry(390, {height: 240, offsetTop: 14}), {
    height: 240, top: 14, insetBottom: 136, keyboard: true,
  });
  assert.deepEqual(viewportGeometry(240, {height: 240, offsetTop: 0}, 390), {
    height: 240, top: 0, insetBottom: 0, keyboard: true,
  });
  assert.deepEqual(viewportGeometry(390, {height: 390}, 390), {
    height: 390, top: 0, insetBottom: 0, keyboard: false,
  });
  assert.deepEqual(viewportGeometry(390, {height: 200, offsetTop: 90, scale: 2}), {
    height: 390, top: 0, insetBottom: 0, keyboard: false,
  });
});

test('overlay geometry uses the committed shell bounds while the keyboard animates', () => {
  const options = {'--app-height': '240px', '--visual-top': '0px'};
  const fakeWindow = {
    innerHeight: 390,
    innerWidth: 844,
    visualViewport: {height: 190, width: 820, offsetTop: 20, offsetLeft: 12},
    document: {documentElement: {style: {getPropertyValue: name => options[name]}}},
  };
  assert.deepEqual(visibleViewport(fakeWindow), {
    left: 12, top: 0, right: 832, bottom: 240, width: 820, height: 240,
  });
});
