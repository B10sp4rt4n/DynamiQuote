import { expect, it } from "vitest";
import { proposalListPage, proposalListReturnTo, proposalWorkspaceHref } from "./proposal-navigation";
it.each(["https://outside.example/", "//outside.example/", "/propuestas/other", "/propuestas-extra?x=y", "javascript:alert(1)"])("rejects an unsafe return target %s", target => expect(proposalListReturnTo(target)).toBe("/propuestas"));
it("preserves only known list state, including the page", () => {
  expect(proposalListReturnTo("/propuestas?status=draft&page=3&q=Fregadora&proposalId=foreign")).toBe("/propuestas?status=draft&page=3&q=Fregadora");
  expect(proposalWorkspaceHref("id /?", "/propuestas?page=2", true)).toBe("/propuestas/id%20%2F%3F/editar?returnTo=%2Fpropuestas%3Fpage%3D2");
});
it.each([["0", 1], ["-2", 1], ["3", 3], ["NaN", 1], ["99999999", 10000]])("bounds pagination %s", (input, expected) => expect(proposalListPage(String(input))).toBe(expected));
