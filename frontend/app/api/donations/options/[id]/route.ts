import { NextResponse } from "next/server";

import { getCurrentUserOrgWithRole } from "@/lib/auth";
import { canManageOptions } from "@/lib/giving/options";
import { qbNamePatch } from "@/lib/giving/options-service";
import { readJsonObject } from "@/lib/http";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/**
 * Renaming, reordering and deleting a label is for owners and admins. Anyone on
 * the team can still list labels and add one (GET and POST in ../route.ts).
 */
async function requireOptionManager(): Promise<
  { ok: true; orgId: string } | { ok: false; response: NextResponse }
> {
  const ctx = await getCurrentUserOrgWithRole();
  if (!ctx) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized", details: "Sign in and connect an organization." },
        { status: 401 }
      ),
    };
  }
  if (!canManageOptions(ctx.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Only owners and admins can change funds and categories." },
        { status: 403 }
      ),
    };
  }
  return { ok: true, orgId: ctx.orgId };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireOptionManager();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const parsed = await readJsonObject(request);
  if (!parsed.ok) return parsed.response;
  const body: { name?: unknown; sort_order?: unknown } = parsed.body;

  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ error: "Name cannot be empty." }, { status: 400 });
    }
    payload.name = body.name.trim();
  }

  if (body.sort_order !== undefined) {
    if (typeof body.sort_order !== "number") {
      return NextResponse.json({ error: "sort_order must be a number." }, { status: 400 });
    }
    payload.sort_order = body.sort_order;
  }

  const supabase = createAdminClient();
  // A renamed fund keeps the name QuickBooks knows it by, so the sync still finds it.
  if (typeof payload.name === "string") {
    Object.assign(payload, await qbNamePatch(supabase, auth.orgId, id, payload.name));
  }
  const { error } = await supabase
    .from("org_donation_options")
    .update(payload)
    .eq("id", id)
    .eq("org_id", auth.orgId);

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "An option with this name already exists." },
        { status: 409 }
      );
    }
    console.error("[donations/options PATCH]", error.message);
    return NextResponse.json({ error: "Failed to update option." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireOptionManager();
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const supabase = createAdminClient();
  const { error } = await supabase
    .from("org_donation_options")
    .delete()
    .eq("id", id)
    .eq("org_id", auth.orgId);

  if (error) {
    console.error("[donations/options DELETE]", error.message);
    return NextResponse.json({ error: "Failed to delete option." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
