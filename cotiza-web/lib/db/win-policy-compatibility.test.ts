import { beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const database = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { $queryRaw: database.query } }));

import { getWinPolicy, requiresWinCircuit } from "./won-consolidation";

beforeEach(() => vi.resetAllMocks());

it("loads the saved customer-evidence policy used by the Proposals layout", async () => {
  database.query.mockResolvedValue([{ revision: 1, policy: {
    rules: [], procurementDraftsEnabled: false, customerEvidenceRequired: true,
  } }]);
  await expect(getWinPolicy("tenant-synthetic")).resolves.toMatchObject({
    revision: 1, rules: [], customerEvidenceRequired: true,
  });
  expect(database.query.mock.calls[0].slice(1)).toEqual(["tenant-synthetic"]);
});

it("preserves the required confirmation gate instead of dropping the new setting", async () => {
  database.query.mockResolvedValueOnce([{ revision: 1, policy: {
    rules: [], procurementDraftsEnabled: false, customerEvidenceRequired: true,
  } }]).mockResolvedValueOnce([]);
  await expect(requiresWinCircuit({ $queryRaw: database.query } as never,
    "tenant-synthetic", "proposal-synthetic")).resolves.toBe(true);
});

it("keeps prior tenant policies valid when customer evidence has not been configured", async () => {
  database.query.mockResolvedValue([{ revision: 2, policy: { rules: [] } }]);
  await expect(getWinPolicy("tenant-synthetic")).resolves.toEqual({ revision: 2, rules: [] });
});

it.each([
  { rules: [], customerEvidenceRequired: "true" },
  { rules: [], unrecognizedPolicyOption: true },
])("continues rejecting malformed and unknown policy settings", async policy => {
  database.query.mockResolvedValue([{ revision: 1, policy }]);
  await expect(getWinPolicy("tenant-synthetic")).rejects.toThrow();
});
