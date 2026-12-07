import { describe, expect, it } from "vitest";
import {
  assertActiveMember,
  assertAiConsentGranted,
  canAccessScopedRecord,
  canManageHouseholdRole,
  canWriteRole,
  filterAuthorizedRecords,
  type SecurityContext,
} from "@/security/auth";

describe("Security, Family Privacy & AI Consent Guards", () => {
  const ctxPartner: SecurityContext = {
    userId: "user-partner",
    householdId: "hh-1",
    role: "partner",
    aiConsentEnabled: false,
  };

  it("Caso H: blocks external AI calls when aiConsentEnabled is false by default", () => {
    expect(() => assertAiConsentGranted(ctxPartner.aiConsentEnabled)).toThrow(/AI_CONSENT_REQUIRED/);
    expect(() => assertAiConsentGranted(true)).not.toThrow();
  });

  it("prevents private records of one member from leaking into shared family views or other households", () => {
    const records = [
      { id: "1", householdId: "hh-1", visibility: "shared" as const, ownerUserId: "user-owner" },
      { id: "2", householdId: "hh-1", visibility: "private" as const, ownerUserId: "user-owner" },
      { id: "3", householdId: "hh-1", visibility: "private" as const, ownerUserId: "user-partner" },
      { id: "4", householdId: "hh-2", visibility: "shared" as const, ownerUserId: "user-stranger" },
    ];

    const visibleToPartner = filterAuthorizedRecords(ctxPartner, records);
    expect(visibleToPartner.map((r) => r.id)).toEqual(["1", "3"]);

    const sharedOnly = filterAuthorizedRecords(ctxPartner, records, { includePersonalOwned: false });
    expect(sharedOnly.map((r) => r.id)).toEqual(["1"]);

    expect(canAccessScopedRecord(ctxPartner, records[1]!)).toBe(false);
    expect(canAccessScopedRecord(ctxPartner, records[3]!)).toBe(false);
  });

  it("enforces role permissions and rejects revoked members", () => {
    expect(canWriteRole("owner")).toBe(true);
    expect(canWriteRole("partner")).toBe(true);
    expect(canWriteRole("member")).toBe(true);
    expect(canWriteRole("viewer")).toBe(false);
    expect(canManageHouseholdRole("member")).toBe(false);
    expect(canManageHouseholdRole("partner")).toBe(true);

    expect(() =>
      assertActiveMember(
        [
          { id: "m1", householdId: "hh-1", userId: "u1", displayName: "Ex", role: "member", status: "revoked" },
        ],
        "u1",
        "hh-1",
      ),
    ).toThrow(/AUTH_FORBIDDEN/);
  });
});
