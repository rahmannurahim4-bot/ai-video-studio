import test from "node:test";
import assert from "node:assert/strict";
import { compilePrompt } from "../src/lib/prompt-compiler";
import { createStarterProject } from "../src/lib/types";

test("compiler membawa identitas terkunci, lokasi, durasi, rasio dan kontinuitas ke prompt video", () => {
  const project = createStarterProject();
  const scene = project.scenes[0];
  const output = compilePrompt(project, scene);
  assert.match(output.video, /Nara/);
  assert.match(output.video, /costume locked/);
  assert.match(output.video, /environment locked/);
  assert.match(output.video, /8-second/);
  assert.match(output.video, /16:9/);
  assert.match(output.video, /lentera berada di tangan kanannya/i);
  assert.match(output.camera, /Medium shot/);
  assert.match(output.motion, /Mengangkat lentera/);
});

test("compiler menjaga prompt negatif dan audio tetap terpisah", () => {
  const project = createStarterProject();
  const output = compilePrompt(project, project.scenes[0]);
  assert.match(output.negative, /identity drift/);
  assert.match(output.audio, /Kalau cahayanya/);
  assert.match(output.audio, /Angin malam lembut/);
  assert.doesNotMatch(output.image, /Negative prompt:/);
});
