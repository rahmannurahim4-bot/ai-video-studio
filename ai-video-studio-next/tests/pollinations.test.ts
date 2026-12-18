import test from "node:test";
import assert from "node:assert/strict";
import { pollinationsEnabled, pollinationsImageSize, pollinationsTextModel } from "../src/lib/pollinations";

test("Pollinations gratis aktif secara default tanpa key dan dapat dimatikan", () => {
  assert.equal(pollinationsEnabled({} as NodeJS.ProcessEnv), true);
  assert.equal(pollinationsEnabled({ POLLINATIONS_ENABLED: "false" } as NodeJS.ProcessEnv), false);
  assert.equal(pollinationsTextModel({} as NodeJS.ProcessEnv), "openai-fast");
});

test("ukuran gambar Pollinations menjaga rasio dalam batas Classic", () => {
  assert.deepEqual(pollinationsImageSize("9:16"), { width: 432, height: 768 });
  assert.deepEqual(pollinationsImageSize("16:9"), { width: 768, height: 432 });
  assert.deepEqual(pollinationsImageSize("1:1"), { width: 768, height: 768 });
});
