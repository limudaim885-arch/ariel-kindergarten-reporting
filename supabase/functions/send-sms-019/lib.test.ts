// Run with Node 22+:  node --experimental-strip-types --test supabase/functions/send-sms-019/lib.test.ts
// (or with Deno: deno test supabase/functions/send-sms-019/lib.test.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildMessage,
  buildRequestBody,
  isValidSource,
  mapStatus,
  maskPhone,
  MAX_SINGLE_SMS_CHARS,
  toLocalIsraeliMobile,
} from "./lib.ts";

test("phone: Supabase and app formats become a local 05 number", () => {
  assert.equal(toLocalIsraeliMobile("972501234567"), "0501234567");
  assert.equal(toLocalIsraeliMobile("+972501234567"), "0501234567");
  assert.equal(toLocalIsraeliMobile("0501234567"), "0501234567");
  assert.equal(toLocalIsraeliMobile("+972 50-123-4567"), "0501234567");
});

test("phone: anything that is not an Israeli mobile is rejected", () => {
  assert.equal(toLocalIsraeliMobile(""), null);
  assert.equal(toLocalIsraeliMobile("97225092224"), null); // landline
  assert.equal(toLocalIsraeliMobile("+15551234567"), null);
  assert.equal(toLocalIsraeliMobile("97250123456"), null); // too short
  assert.equal(toLocalIsraeliMobile("9725012345678"), null); // too long
});

test("message fits in a single SMS for a 6-digit code", () => {
  const msg = buildMessage("123456");
  assert.ok(msg.includes("123456"));
  assert.ok(msg.length <= MAX_SINGLE_SMS_CHARS, `message is ${msg.length} chars`);
});

test("request body matches the 019 JSON format", () => {
  assert.deepEqual(buildRequestBody("user1", "Ariel", "0501234567", "hi"), {
    sms: {
      user: { username: "user1" },
      source: "Ariel",
      destinations: { phone: [{ _: "0501234567" }] },
      message: "hi",
    },
  });
});

test("sender name rules", () => {
  assert.ok(isValidSource("Ariel"));
  assert.ok(isValidSource("0546036451"));
  assert.ok(!isValidSource("Ariel Jerusalem")); // space and too long
  assert.ok(!isValidSource("אריאל"));
  assert.ok(!isValidSource(""));
});

test("019 status mapping", () => {
  assert.deepEqual(mapStatus(0), { ok: true });
  assert.deepEqual(mapStatus("0"), { ok: true });
  assert.equal((mapStatus(3) as { httpCode: number }).httpCode, 500);
  assert.equal((mapStatus(4) as { httpCode: number }).httpCode, 503);
  assert.equal((mapStatus(515) as { httpCode: number }).httpCode, 500);
  assert.equal((mapStatus(9) as { httpCode: number }).httpCode, 400);
  assert.equal((mapStatus(998) as { httpCode: number }).httpCode, 502);
  assert.equal((mapStatus(undefined) as { httpCode: number }).httpCode, 502);
});

test("logs never show the full phone", () => {
  assert.equal(maskPhone("972501234567"), "***567");
  assert.equal(maskPhone(""), "***");
});
