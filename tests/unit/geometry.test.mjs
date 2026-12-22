import { test } from "node:test";
import assert from "node:assert/strict";
import { _geometry } from "../../custom_components/home_map/static/house3d.js";
const { subtractIv, segCross, segDist } = _geometry;

test("subtracting the middle of an interval leaves both ends", () => {
  assert.deepEqual(subtractIv([[0, 10]], 4, 6), [[0, 4], [6, 10]]);
});
test("subtracting a range that misses leaves the interval alone", () => {
  assert.deepEqual(subtractIv([[0, 10]], 12, 14), [[0, 10]]);
});
test("slivers left over by a subtraction are dropped", () => {
  assert.deepEqual(subtractIv([[0, 10]], 0.01, 10), []);
});
test("crossing segments are detected, parallel ones are not", () => {
  assert.equal(segCross(0, 0, 2, 2, 0, 2, 2, 0), true);
  assert.equal(segCross(0, 0, 2, 0, 0, 1, 2, 1), false);
});
test("distance to a segment is measured to its nearest point", () => {
  assert.equal(segDist(1, 1, 0, 0, 2, 0), 1);
  assert.equal(segDist(3, 0, 0, 0, 2, 0), 1);
});
