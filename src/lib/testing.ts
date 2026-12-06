import type { RequestItem } from "../types";
import { EMPTY_BODY } from "./util";

/** Requisição mínima para testes. */
export const makeRequest = (patch: Partial<RequestItem> = {}): RequestItem => ({
  id: "r1",
  collectionId: "c1",
  name: "Test",
  description: "",
  method: "GET",
  url: "https://api.test/items",
  params: [],
  headers: [],
  ...EMPTY_BODY,
  auth: { type: "none", token: "", username: "", password: "" },
  ...patch,
});
