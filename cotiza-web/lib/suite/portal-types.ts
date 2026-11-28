export const portalAreas = ["Inicio", "Comercial", "Fiscal", "Inteligencia", "Administración"] as const;
export type PortalArea = typeof portalAreas[number];
export type PortalOperation = {
  id: string; number: string; client: string; subject: string;
  opportunityId: string | null; draftId: string | null; uuid: string | null;
  total: string; currency: string; purpose: string; method: string | null;
  commercialStatus: string; outcome: string | null;
  fiscalStatus: string; stage: string; cancelled: boolean;
  fiscalAttention: "none" | "document" | "review";
  hasXml: boolean; cimaTotal: string | null; cimaCurrency: string | null;
  cimaStatus: string | null; statusCheckedAt: string | null;
  issues: string[]; events: { time: string; event: string; system: string }[];
};
export type PortalData = {
  company: string; name: string; role: string; tenantId: string;
  readAt: string; cutAt: string; hash: string;
  operations: PortalOperation[];
};
