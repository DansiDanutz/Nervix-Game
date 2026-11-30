import { test } from "node:test";
import assert from "node:assert/strict";
import { exitStackIndex, shelfFrameParts, SHELF_FRAME } from "./shelfFrame.ts";
import type { ShelfBoard } from "../world/interiorLayout.ts";

const boards: ShelfBoard[] = [
  { id: "shelf_a_0", position: [2, 0.6, -1], size: [1.4, 0.04, 0.4] },
  { id: "shelf_a_1", position: [2, 1.2, -1], size: [1.4, 0.04, 0.4] },
];

test("posts are at most 4 cm thick in both x and z", () => {
  const { posts } = shelfFrameParts(boards);
  assert.equal(posts.length, 2);
  for (const p of posts) {
    assert.ok(p.size[0] <= 0.04 && p.size[2] <= 0.04, `${p.size}`);
  }
  assert.ok(SHELF_FRAME.post <= 0.04);
});

test("no upright reaches the open front half of the shelf", () => {
  const { posts } = shelfFrameParts(boards);
  for (const p of posts) assert.ok(p.at[2] + p.size[2] / 2 <= -1 - 0.4 / 2 + 0.04 + 1e-9, `post front at ${p.at[2] + p.size[2] / 2}`);
});

test("posts flank the boards without overlapping them and span the stack", () => {
  const { posts } = shelfFrameParts(boards);
  const [left, right] = [...posts].sort((a, b) => a.at[0] - b.at[0]);
  assert.ok(left.at[0] + left.size[0] / 2 <= 2 - 0.7 + 1e-9);
  assert.ok(right.at[0] - right.size[0] / 2 >= 2 + 0.7 - 1e-9);
  const top = left.at[1] + left.size[1] / 2;
  assert.ok(top >= 1.2 && left.at[1] - left.size[1] / 2 >= 0);
});

test("one lip per board, on the board's front edge, and boards are not moved", () => {
  const before = JSON.stringify(boards);
  const { lips, cap } = shelfFrameParts(boards);
  assert.equal(lips.length, boards.length);
  lips.forEach((l, i) => assert.ok(l.at[2] > boards[i].position[2] + boards[i].size[2] / 2));
  assert.ok(cap.at[1] > 1.2);
  assert.equal(JSON.stringify(boards), before);
});

test("the stack nearest the exit is open: lips only, no posts or cap across the view in", () => {
  const near: ShelfBoard[] = [{ id: "shelf_n_0", position: [0, 0.6, -3], size: [2, 0.04, 0.4] }];
  const stacks = [boards, near];
  assert.equal(exitStackIndex(stacks, [0, -4]), 1);
  assert.equal(exitStackIndex(stacks, [2, 0]), 0);
  assert.equal(exitStackIndex([], [0, 0]), -1);
  const open = shelfFrameParts(near, true);
  assert.deepEqual(open.posts, []);
  assert.equal(open.cap, null);
  assert.equal(open.lips.length, 1);
  assert.notEqual(shelfFrameParts(boards).cap, null);
});
