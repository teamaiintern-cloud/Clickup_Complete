import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { render } from "@react-email/render";
import InvitationToWorkspace from "@/app/emails/InvitationToWorkspace";
import { createClient } from "@/lib/supabase/server";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    email?: string;
    userFullName?: string;
    userEmail?: string;
    workspaceName?: string;
    workspaceId?: string;
  } | null;

  if (!body || typeof body.email !== "string" || !EMAIL_RE.test(body.email.trim())) {
    return NextResponse.json({ error: "A valid recipient email is required." }, { status: 400 });
  }

  // Verify the caller is an ADMIN/OWNER of at least one workspace (or the specified workspace).
  const membershipQuery = supabase
    .from("workspace_members")
    .select("workspace_id, role")
    .eq("user_id", userData.user.id)
    .in("role", ["OWNER", "ADMIN"]);

  if (body.workspaceId) {
    membershipQuery.eq("workspace_id", body.workspaceId);
  }
  const { data: memberships } = await membershipQuery.limit(1);
  if (!memberships || memberships.length === 0) {
    return NextResponse.json(
      { error: "Only workspace admins can send invitations." },
      { status: 403 }
    );
  }

  if (!process.env.EMAIL_FROM || !process.env.PASS) {
    return NextResponse.json(
      { error: "Email delivery is not configured in this environment." },
      { status: 503 }
    );
  }

  const inviterName = String(body.userFullName ?? userData.user.email ?? "A teammate").slice(0, 120);
  const inviterEmail = String(userData.user.email ?? body.userEmail ?? "").slice(0, 200);
  const workspaceName = String(body.workspaceName ?? "Workspace").slice(0, 120);

  const emailHtml = await render(
    InvitationToWorkspace({
      userFullName: inviterName,
      userEmail: inviterEmail,
      name: workspaceName,
    })
  );

  const message = {
    from: `ClickUp Workspace <${process.env.EMAIL_FROM}>`,
    to: body.email.trim(),
    subject: `Join ${inviterName} Workspace`,
    html: emailHtml,
  };

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_FROM,
      pass: process.env.PASS,
    },
  });

  try {
    await transporter.sendMail(message);
    return NextResponse.json({ message: "Email Sent Successfully" }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to deliver invitation email." }, { status: 502 });
  }
}
