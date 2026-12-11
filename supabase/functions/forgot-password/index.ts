// Supabase Edge Function — forgot-password (Deno / TypeScript)
// Called from the login page: {"email": "..."}.
//
// If the email belongs to a customer, it emails them a temporary 8-digit
// password, sets it as their password, and marks the account
// (user_metadata.must_change_password) so the app asks for a new password
// right after they sign in with it.
//
// - The answer is the same whether or not the email is registered, so the
//   page can't be used to find out who has an account.
// - Staff accounts (admins, the owner) are never reset this way.
// - Limits: one email every 10 minutes and 3 a day per address, 10 requests
//   an hour per IP (table password_reset_requests).
// - The email goes out before the password changes: if sending fails, the
//   old password still works.
//
// Sends through Gmail (port 465, an app password). Secrets, set in the
// Supabase dashboard (Edge Functions → Secrets):
//   SMTP_USER  the Gmail address that sends, e.g. shop@gmail.com
//   SMTP_PASS  its 16-letter app password
// Without them it answers 503 {"reason": "not_configured"} and changes nothing.

import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-fakha-branches",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function tempPassword(): string {
  const bytes = new Uint32Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => String(b % 10)).join("");
}

function emailHtml(name: string, password: string): string {
  const hello = name ? `أهلاً ${name}،` : "أهلاً،";
  return `<!DOCTYPE html><html dir="rtl" lang="ar"><body style="margin:0;background:#FBF1E4;font-family:Tahoma,Arial,sans-serif;">
<div style="max-width:480px;margin:0 auto;padding:24px 16px;">
  <div style="background:#ffffff;border-radius:20px;padding:28px 24px;text-align:right;color:#1B130D;">
    <h2 style="margin:0 0 12px;color:#C95A06;">50 فاكهة</h2>
    <p style="margin:0 0 12px;font-size:15px;">${hello}</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.8;">وصلنا طلب لاسترجاع الدخول لحسابك. دي كلمة مرور مؤقتة:</p>
    <div dir="ltr" style="background:#FDE9D3;border:2px dashed #F3760C;border-radius:14px;padding:14px;text-align:center;font-size:30px;font-weight:bold;letter-spacing:6px;color:#1B130D;">${password}</div>
    <ol style="margin:18px 0 0;padding-right:20px;font-size:14px;line-height:2;">
      <li>افتح التطبيق أو الموقع واختار «تسجيل الدخول».</li>
      <li>اكتب إيميلك وكلمة المرور المؤقتة دي.</li>
      <li>التطبيق بيطلب منك تعمل كلمة مرور جديدة.</li>
    </ol>
    <p style="margin:18px 0 0;font-size:13px;color:#6B5C4F;line-height:1.8;">لو ما طلبت استرجاع كلمة المرور، كلّم الفرع على الواتساب.</p>
  </div>
</div></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, reason: "method" }, 405);

  let email = "";
  try {
    email = String((await req.json())?.email ?? "").trim().toLowerCase();
  } catch {
    // treated as a bad email below
  }
  if (!EMAIL_RE.test(email) || email.length > 200) return json({ ok: false, reason: "bad_email" }, 400);

  const smtpUser = Deno.env.get("SMTP_USER") ?? "";
  const smtpPass = (Deno.env.get("SMTP_PASS") ?? "").replace(/\s/g, "");
  if (!smtpUser || !smtpPass) return json({ ok: false, reason: "not_configured" }, 503);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const log = (outcome: string) =>
    admin.from("password_reset_requests").insert({ email, ip, outcome }).then(() => undefined);
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const count = async (column: string, value: string, minutes: number, onlySent: boolean) => {
    let q = admin.from("password_reset_requests").select("id", { count: "exact", head: true })
      .eq(column, value).gte("created_at", ago(minutes));
    if (onlySent) q = q.eq("outcome", "sent");
    const { count: n } = await q;
    return n ?? 0;
  };

  try {
    // Old rows are not needed for the limits
    await admin.from("password_reset_requests").delete().lt("created_at", ago(7 * 24 * 60));

    if (ip && (await count("ip", ip, 60, false)) >= 10) {
      await log("ip_limit");
      return json({ ok: false, reason: "too_many" }, 429);
    }
    if ((await count("email", email, 10, true)) > 0 || (await count("email", email, 24 * 60, true)) >= 3) {
      await log("throttled");
      return json({ ok: true });
    }

    const { data: target, error: targetErr } = await admin.rpc("_reset_target", { p_email: email }).maybeSingle();
    if (targetErr) throw targetErr;
    if (!target) {
      await log("no_account");
      return json({ ok: true });
    }
    if ((target as any).blocked) {
      await log("staff");
      return json({ ok: true });
    }
    const userId = (target as any).user_id as string;

    const { data: found, error: getErr } = await admin.auth.admin.getUserById(userId);
    if (getErr || !found?.user) throw getErr ?? new Error("user not found");
    const meta = found.user.user_metadata ?? {};

    const password = tempPassword();

    // 1. Send first: if this fails, nothing has changed
    const transport = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: smtpUser, pass: smtpPass },
    });
    try {
      await transport.sendMail({
        from: { name: "50 فاكهة", address: smtpUser },
        to: found.user.email!,
        subject: "كلمة المرور المؤقتة لحسابك في 50 فاكهة",
        text: `كلمة المرور المؤقتة: ${password}\nادخل بيها، وبعدها التطبيق بيطلب منك كلمة مرور جديدة.`,
        html: emailHtml(String(meta.name ?? "").trim(), password),
      });
    } catch (e) {
      console.error("send failed:", String((e as any)?.message ?? e));
      await log("send_failed");
      return json({ ok: false, reason: "send_failed" }, 502);
    }

    // 2. Then set it, keeping the rest of the account's details
    const { error: updErr } = await admin.auth.admin.updateUserById(userId, {
      password,
      user_metadata: { ...meta, must_change_password: true },
    });
    if (updErr) {
      console.error("update failed:", updErr.message);
      await log("update_failed");
      return json({ ok: false, reason: "failed" }, 500);
    }

    await log("sent");
    return json({ ok: true });
  } catch (e) {
    console.error("forgot-password:", String((e as any)?.message ?? e));
    await log("error").catch(() => undefined);
    return json({ ok: false, reason: "failed" }, 500);
  }
});
