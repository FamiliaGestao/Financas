import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUserId } from "@/security/session";
import { resolvePersistenceMode } from "@/repositories/runtime-mode";
import { createSupabaseServerClient } from "@/security/supabase/server";
import { loadLocalDataset } from "@/repositories/local-store";
import { addHouseholdMemberService, updateHouseholdMemberRoleService, resolveDatasetSecurityContext } from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";
export const dynamic = "force-dynamic";

const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("invite"), householdId: z.string().min(1), displayName: z.string().trim().min(1).max(100), email: z.string().trim().email().max(254), role: z.enum(["partner","member","viewer"]) }),
  z.object({ action: z.literal("update"), householdId: z.string().min(1), memberId: z.string().min(1), role: z.enum(["partner","member","viewer"]), status: z.enum(["active","revoked"]) }),
  z.object({ action: z.literal("revoke_invite"), householdId: z.string().min(1), inviteId: z.string().uuid() }),
]);
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const manager = (role: string) => role === "owner" || role === "partner";

export async function GET(request: NextRequest) {
  try {
    const userId = await requireAuthenticatedUserId();
    const selected = request.nextUrl.searchParams.get("householdId");
    if (resolvePersistenceMode() === "local") {
      const d = loadLocalDataset();
      const ctx = resolveDatasetSecurityContext(d, userId);
      if (selected && selected !== d.householdId) return json({ error: "Família não autorizada." }, 403);
      return json({ families: [{id:d.householdId,name:d.householdName,role:ctx.role}], householdId:d.householdId, role:ctx.role, userId, members:d.members, invitations:[], mode:"local" });
    }
    const sb = await createSupabaseServerClient();
    const { data: links, error: linkErr } = await sb.from("household_members").select("household_id,role,households(name)").eq("user_id",userId).eq("status","active").order("created_at");
    if (linkErr) throw new Error("Não foi possível consultar vínculos familiares.");
    const families = (links ?? []).map(row => {
      const family = row.households as unknown as {name?:string} | null;
      return { id:String(row.household_id), name:family?.name ?? "Família", role:String(row.role) };
    });
    const family = selected ? families.find(f => f.id === selected) : families[0];
    if (!family) return json({error:"Nenhum vínculo familiar ativo ou família não autorizada."},403);
    const {data:members,error:memberErr}=await sb.from("household_members").select("id,user_id,display_name,role,status").eq("household_id",family.id).order("created_at");
    if (memberErr) throw new Error("Não foi possível consultar integrantes.");
    let invitations: unknown[]=[];
    if(manager(family.role)){
      const result=await sb.from("household_invitations").select("id,email,display_name,role,status,expires_at,invite_code").eq("household_id",family.id).order("created_at",{ascending:false});
      if(result.error)throw new Error("Não foi possível consultar convites.");
      invitations=(result.data??[]).map(i=>({id:i.id,email:i.email,displayName:i.display_name,role:i.role,status:i.status,expiresAt:i.expires_at,inviteCode:i.status==="pending"?i.invite_code:null}));
    }
    return json({families,householdId:family.id,role:family.role,userId,mode:"supabase",members:(members??[]).map(m=>({id:m.id,userId:m.user_id,displayName:m.display_name,role:m.role,status:m.status})),invitations});
  }catch(err){return apiErrorResponse(err);}
}

export async function POST(request: NextRequest) {
  try {
    const userId=await requireAuthenticatedUserId();
    const body=schema.parse(await request.json());
    if(resolvePersistenceMode()==="local"){
      const d=loadLocalDataset();const ctx=resolveDatasetSecurityContext(d,userId);
      if(body.householdId!==d.householdId||!manager(ctx.role))return json({error:"Gestão não autorizada."},403);
      if(body.action==="invite")return json(addHouseholdMemberService({displayName:body.displayName,role:body.role,sessionUserId:userId}),201);
      if(body.action==="update")return json(updateHouseholdMemberRoleService({...body,sessionUserId:userId}));
      return json({error:"Convites remotos indisponíveis no modo local."},400);
    }
    const sb=await createSupabaseServerClient();
    const {data:actor,error}=await sb.from("household_members").select("role").eq("household_id",body.householdId).eq("user_id",userId).eq("status","active").maybeSingle();
    if(error||!actor||!manager(actor.role))return json({error:"Gestão não autorizada para esta família."},403);
    if(body.action==="invite"){
      const inviteCode="VITA-"+crypto.randomBytes(16).toString("hex").toUpperCase();
      const result=await sb.from("household_invitations").insert({household_id:body.householdId,invite_code:inviteCode,email:body.email.toLowerCase(),display_name:body.displayName,role:body.role,invited_by:userId}).select("id,invite_code").single();
      if(result.error)return json({error:"Não foi possível criar o convite."},400);
      return json({ok:true,inviteId:result.data.id,inviteCode:result.data.invite_code},201);
    }
    if(body.action==="update"){
      const result=await sb.rpc("vita_update_member_role",{p_household_id:body.householdId,p_member_id:body.memberId,p_role:body.role,p_status:body.status});
      if(result.error)return apiErrorResponse(new Error(result.error.message));
      return json({ok:true});
    }
    const result=await sb.from("household_invitations").update({status:"revoked"}).eq("id",body.inviteId).eq("household_id",body.householdId).eq("status","pending").select("id").maybeSingle();
    if(result.error||!result.data)return json({error:"Convite inexistente, já utilizado ou não autorizado."},400);
    return json({ok:true});
  }catch(err){return apiErrorResponse(err);}
}
