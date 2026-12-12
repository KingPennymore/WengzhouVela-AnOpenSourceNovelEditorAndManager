import test from 'node:test';
import assert from 'node:assert/strict';
import {recognizeWorkbenchGesture} from '../web/workbench-gesture.mjs';

const portrait = {orientation: 'portrait', side: 'leading', width: 360, height: 640, duration: 610};
const trace = [
  {x: 180, y: 26},
  {x: 218, y: 80},
  {x: 156, y: 141},
  {x: 217, y: 201},
  {x: 165, y: 267},
  {x: 188, y: 329},
];

test('serpentine workbench gesture follows the starting side on both physical axes', () => {
  assert.equal(recognizeWorkbenchGesture(trace, portrait), true);
  assert.equal(recognizeWorkbenchGesture(trace, {...portrait, side: 'trailing'}), false);
  const upward = trace.map(({x, y}) => ({x, y: portrait.height - y}));
  assert.equal(recognizeWorkbenchGesture(upward, {...portrait, side: 'trailing'}), true);

  const landscape = {...portrait, orientation: 'landscape', width: 640, height: 360};
  assert.equal(recognizeWorkbenchGesture(trace.map(({x, y}) => ({x: y, y: x})), landscape), true);
  assert.equal(recognizeWorkbenchGesture(upward.map(({x, y}) => ({x: y, y: x})), {...landscape, side: 'trailing'}), true);
});

test('ordinary scrolling, one turn and turns without forward progress are ignored', () => {
  const diagonal = trace.map(({y}, index) => ({x: 180 + index * 33, y}));
  const smallWiggles = trace.map(({x, y}) => ({x: 180 + (x - 180) / 6, y}));
  const oneTurn = [...trace.slice(0, 3), {x: 151, y: 329}];
  const turnsThenScroll = trace.map(({x, y}, index) => ({x, y: index === trace.length - 1 ? y : index * 3 + 26}));
  const backtracking = [...trace.slice(0, 5), {x: 120, y: 110}, trace.at(-1)];
  for (const input of [diagonal, smallWiggles, oneTurn, turnsThenScroll, backtracking]) {
    assert.equal(recognizeWorkbenchGesture(input, portrait), false);
  }
});

test('duration and calibrated distance thresholds are bounded', () => {
  assert.equal(recognizeWorkbenchGesture(trace, {...portrait, duration: 200}), false);
  assert.equal(recognizeWorkbenchGesture(trace, {...portrait, duration: 1501}), false);
  const shortTrace = trace.map(({x, y}) => ({x, y: (y - 26) * 0.68 + 26}));
  assert.equal(recognizeWorkbenchGesture(shortTrace, {...portrait, sensitivity: 0}), false);
  assert.equal(recognizeWorkbenchGesture(shortTrace, {...portrait, sensitivity: 1}), true);
});
