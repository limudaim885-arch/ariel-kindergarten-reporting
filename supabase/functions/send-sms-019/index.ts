// Supabase Auth "Send SMS" hook (HTTPS) that sends the login code through 019.
// Replaces the temporary Postgres hook access.send_sms_hook.
// Setup and deploy steps: README.md in this folder.
//
// Secrets (Edge Function secrets in Supabase, never in the repo):
//   SEND_SMS_HOOK_SECRET  v1,whsec_... from Authentication > Hooks (several allowed, separated by "|")
//   SMS_019_USERNAME      the 019 account username
//   SMS_019_TOKEN         API token from the 019 site (Settings > API Token Management)
//   SMS_019_SOURCE        sender name, up to 11 English letters/digits (default: Ariel)
//   SMS_019_TEST_MODE     "true" = use 019's test endpoint, which does not really send

import { Webhook } from "npm:standardwebhooks@1.0.0";
import {
  API_TEST_URL,
  API_URL,
  buildMessage,
  buildRequestBody,
  hookError,
  isValidSource,
  mapStatus,
  maskPhone,
  toLocalIsraeliMobile,
} from "./lib.ts";

// Supabase Auth waits about 5 seconds for an HTTP hook, so 019 gets a bit less than that.
const PROVIDER_TIMEOUT_MS = 4000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function verifyPayload(payload: string, headers: Record<string, string>): { user: { phone?: string }; sms: { otp?: string } } {
  const raw = Deno.env.get("SEND_SMS_HOOK_SECRET");
  if (!raw) throw new Error("SEND_SMS_HOOK_SECRET is not set");
  let lastError: unknown;
  // Supports key rotation: "v1,whsec_new|v1,whsec_old".
  for (const secret of raw.split("|")) {
    try {
      const wh = new Webhook(secret.trim().replace("v1,whsec_", ""));
      return wh.verify(payload, headers) as { user: { phone?: string }; sms: { otp?: string } };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("signature verification failed");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(hookError(405, "Method not allowed"), 405);

  // 1. Only Supabase Auth may call this function: check the signature.
  let event: { user: { phone?: string }; sms: { otp?: string } };
  try {
    event = verifyPayload(await req.text(), Object.fromEntries(req.headers));
  } catch (e) {
    console.error("send-sms-019: rejected request (bad signature or missing secret)", String(e));
    return json(hookError(401, "Unauthorized"), 401);
  }

  const username = Deno.env.get("SMS_019_USERNAME");
  const token = Deno.env.get("SMS_019_TOKEN");
  const source = Deno.env.get("SMS_019_SOURCE") || "Ariel";
  const testMode = Deno.env.get("SMS_019_TEST_MODE") === "true";

  if (!username || !token) {
    console.error("send-sms-019: SMS_019_USERNAME or SMS_019_TOKEN is not set");
    return json(hookError(500, "SMS provider is not configured"), 500);
  }
  if (!isValidSource(source)) {
    console.error("send-sms-019: SMS_019_SOURCE must be 1-11 English letters or digits");
    return json(hookError(500, "SMS provider is not configured"), 500);
  }

  // 2. Phone and code from the event.
  const otp = event.sms?.otp ?? "";
  const phone = toLocalIsraeliMobile(event.user?.phone ?? "");
  if (!/^\d{4,10}$/.test(otp)) {
    console.error("send-sms-019: event has no valid OTP");
    return json(hookError(400, "Invalid request"), 400);
  }
  if (!phone) {
    console.error(`send-sms-019: not an Israeli mobile number (${maskPhone(event.user?.phone ?? "")})`);
    return json(hookError(400, "Invalid phone number"), 400);
  }

  // 3. Send through 019.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const res = await fetch(testMode ? API_TEST_URL : API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(buildRequestBody(username, source, phone, buildMessage(otp))),
      signal: controller.signal,
    });

    const text = await res.text();
    let data: { status?: unknown; message?: unknown; shipment_id?: unknown } = {};
    try {
      data = JSON.parse(text);
    } catch {
      console.error(`send-sms-019: non-JSON response from 019 (HTTP ${res.status})`);
      return json(hookError(502, "SMS provider error"), 502);
    }

    const result = mapStatus(data.status);
    if (!result.ok) {
      // 019's own message helps with debugging and does not contain the code or the full phone.
      console.error(`send-sms-019: ${result.reason} to ${maskPhone(phone)}: ${String(data.message ?? "")}`);
      return json(hookError(result.httpCode, "Failed to send SMS"), result.httpCode);
    }

    console.log(`send-sms-019: sent to ${maskPhone(phone)}${testMode ? " (test mode)" : ""}, shipment ${String(data.shipment_id ?? "-")}`);
    return json({});
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === "AbortError";
    console.error(`send-sms-019: ${timedOut ? "019 timed out" : "network error"} for ${maskPhone(phone)}`, timedOut ? "" : String(e));
    return json(hookError(504, "SMS provider unavailable"), 504);
  } finally {
    clearTimeout(timer);
  }
});
