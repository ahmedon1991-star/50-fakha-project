// Supabase Edge Function — branch-jobs (Deno / TypeScript)
// Run by the database's scheduled jobs (pg_cron + pg_net), never by the app.
//
//   {"task": "late"}     alerts each branch's admins and the owner about orders
//                        waiting more than 10 minutes, once per order.
//   {"task": "receipts"} deletes bank-transfer receipts that are due: the day
//                        after delivery, or 7 days for any other order. The
//                        order stays; receipt_deleted_at says the receipt is gone.
//
// Its URL is public (verify_jwt = false), so it takes nothing from the request
// but the task name. What to do is decided by the database (claim_late_orders,
// receipts_due), so calling it again early changes nothing and repeats no alert.

import { createClient } from "npm:@supabase/supabase-js@2";

const RECEIPTS_BUCKET = "receipts";

// ── JWT helper for Google OAuth2 (FCM v1 API) ──────────────────────────────
async function generateAccessToken(serviceAccount: any): Promise<string> {
  const privateKeyPem: string = serviceAccount.private_key;
  const clientEmail: string = serviceAccount.client_email;
  const tokenUrl = "https://oauth2.googleapis.com/token";

  const pemContents = privateKeyPem
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/g, "");

  const binaryDerString = atob(pemContents);
  const binaryDer = new Uint8Array(binaryDerString.length);
  for (let i = 0; i < binaryDerString.length; i++) {
    binaryDer[i] = binaryDerString.charCodeAt(i);
  }

  const key = await crypto.subtle.importKey(
    "pkcs8",
    binaryDer.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const header = { alg: "RS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: clientEmail,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: tokenUrl,
    exp: now + 3600,
    iat: now,
  };

  const textEncoder = new TextEncoder();
  const base64UrlEncode = (str: string | Uint8Array): string => {
    const bytes = typeof str === "string" ? textEncoder.encode(str) : str;
    const base64 = btoa(String.fromCharCode(...bytes));
    return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const dataToSign = textEncoder.encode(`${encodedHeader}.${encodedPayload}`);

  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, dataToSign);
  const encodedSignature = base64UrlEncode(new Uint8Array(signature));

  const jwt = `${encodedHeader}.${encodedPayload}.${encodedSignature}`;

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!res.ok) throw new Error(`OAuth token error: ${await res.text()}`);
  const data = await res.json();
  return data.access_token;
}

async function sendLateAlerts(supabase: any) {
  const { data: late, error } = await supabase.rpc("claim_late_orders", { p_minutes: 10 });
  if (error) throw new Error(`claim_late_orders: ${error.message}`);
  if (!late || late.length === 0) return { late: 0, sent: 0 };

  const serviceAccountStr = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
  if (!serviceAccountStr) throw new Error("FIREBASE_SERVICE_ACCOUNT secret not configured");
  const serviceAccount = JSON.parse(serviceAccountStr);
  const accessToken = await generateAccessToken(serviceAccount);
  const fcmUrl = `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`;

  let sent = 0;
  for (const order of late) {
    let adminQuery = supabase
      .from("profiles")
      .select("fcm_token")
      .eq("is_admin", true)
      .not("fcm_token", "is", null);
    if (typeof order.branch_id === "string" && /^[0-9a-f-]{36}$/i.test(order.branch_id)) {
      adminQuery = adminQuery.or(`is_owner.eq.true,admin_branch_id.eq.${order.branch_id}`);
    }
    const { data: admins } = await adminQuery;
    const tokens: string[] = [...new Set<string>((admins ?? []).map((a: any) => a.fcm_token).filter(Boolean))];

    for (const token of tokens) {
      const res = await fetch(fcmUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token,
            notification: {
              title: `⏰ طلب متأخر #${order.order_number}`,
              body: `الطلب منتظر القبول من ${order.waiting_minutes} دقيقة — القيمة ${order.total_amount} ج.س`,
            },
            data: { orderId: String(order.id), orderNumber: String(order.order_number), type: "late_order" },
            android: {
              priority: "high",
              notification: { sound: "app_alarm", channel_id: "new_orders", click_action: "OPEN_ADMIN_DASHBOARD" },
            },
          },
        }),
      });
      if (res.ok) {
        sent++;
        await res.body?.cancel();
      } else {
        console.error("FCM error:", res.status, await res.text());
      }
    }
  }
  return { late: late.length, sent };
}

async function deleteDueReceipts(supabase: any) {
  const { data: due, error } = await supabase.rpc("receipts_due", { p_limit: 200 });
  if (error) throw new Error(`receipts_due: ${error.message}`);
  if (!due || due.length === 0) return { due: 0, deleted: 0 };

  // Old receipts were public links whose files are already gone: just mark them
  const isPath = (v: string) => !/^https?:\/\//i.test(v);
  const done: string[] = due.filter((o: any) => !isPath(o.transfer_receipt)).map((o: any) => String(o.id));
  const files = due.filter((o: any) => isPath(o.transfer_receipt));

  for (let i = 0; i < files.length; i += 100) {
    const chunk = files.slice(i, i + 100);
    const { error: removeErr } = await supabase.storage
      .from(RECEIPTS_BUCKET)
      .remove(chunk.map((o: any) => o.transfer_receipt));
    if (removeErr) {
      console.error("Could not delete receipts:", removeErr.message);
      continue; // tried again at the next run
    }
    // A file that was already missing counts as deleted too
    done.push(...chunk.map((o: any) => String(o.id)));
  }

  if (done.length === 0) return { due: due.length, deleted: 0 };
  const { data: marked, error: markErr } = await supabase.rpc("mark_receipts_deleted", { p_ids: done });
  if (markErr) throw new Error(`mark_receipts_deleted: ${markErr.message}`);
  return { due: due.length, deleted: marked };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const payload = await req.json().catch(() => null);
  const task = payload?.task;
  if (task !== "late" && task !== "receipts") {
    return Response.json({ error: "Unknown task" }, { status: 400 });
  }
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const result = task === "late" ? await sendLateAlerts(supabase) : await deleteDueReceipts(supabase);
    console.log(task, JSON.stringify(result));
    return Response.json({ task, ...result });
  } catch (err: any) {
    console.error("branch-jobs error:", err?.message || err);
    return Response.json({ error: "Internal error" }, { status: 500 });
  }
});
