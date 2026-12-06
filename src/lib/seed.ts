import type { Auth, Collection, Environment, Method, RequestItem, Workspace } from "../types";
import { EMPTY_BODY, kv } from "./util";

// Exemplos baseados na Fake Store API — https://fakestoreapi.com/docs

const noAuth: Auth = { type: "none", token: "", username: "", password: "" };
const json = (o: unknown) => JSON.stringify(o, null, 2);

function req(
  id: string,
  collectionId: string,
  method: Method,
  name: string,
  url: string,
  description: string,
  extra: Partial<RequestItem> = {},
): RequestItem {
  return { id, collectionId, method, name, url, description, params: [], headers: [], ...EMPTY_BODY, auth: noAuth, ...extra };
}

export const DEFAULT_WORKSPACE_ID = "default";

export const seedWorkspaces = (name: string): Workspace[] => [{ id: DEFAULT_WORKSPACE_ID, name, path: "" }];

export const seedCollections = (): Collection[] => [
  { id: "products", workspaceId: DEFAULT_WORKSPACE_ID, name: "Fake Store · Products", expanded: true },
  { id: "carts", workspaceId: DEFAULT_WORKSPACE_ID, name: "Carts & Users", expanded: false },
  { id: "auth", workspaceId: DEFAULT_WORKSPACE_ID, name: "Authentication", expanded: false },
];

export const seedRequests = (): RequestItem[] => [
  req("list-products", "products", "GET", "List products", "{{base_url}}/products", "Browse the catalog with a limit and sort order.", {
    params: [kv("limit", "5", "Max items returned"), kv("sort", "desc", "asc or desc")],
    headers: [kv("Accept", "application/json", "Response format")],
  }),
  req("get-product", "products", "GET", "Get product", "{{base_url}}/products/1", "Fetch a single product by ID."),
  req("categories", "products", "GET", "List categories", "{{base_url}}/products/categories", "All available product categories."),
  req(
    "by-category",
    "products",
    "GET",
    "Products by category",
    "{{base_url}}/products/category/jewelery",
    "Products in one category (electronics, jewelery, men's clothing, women's clothing).",
    { params: [kv("limit", "3", "Max items returned")] },
  ),
  req("create-product", "products", "POST", "Create product", "{{base_url}}/products", "Add a new product (simulated — returns id 21).", {
    body: json({
      title: "Dotted notebook",
      price: 39.9,
      description: "A5 dotted notebook, 160 pages.",
      image: "https://i.pravatar.cc",
      category: "electronics",
    }),
  }),
  req("update-product", "products", "PUT", "Update product", "{{base_url}}/products/7", "Replace a product (simulated).", {
    body: json({ title: "Orbital lamp", price: 149.9, description: "Desk lamp", image: "https://i.pravatar.cc", category: "electronics" }),
  }),
  req("patch-product", "products", "PATCH", "Update price", "{{base_url}}/products/7", "Partially update a product (simulated).", {
    body: json({ price: 99.9 }),
  }),
  req("delete-product", "products", "DELETE", "Delete product", "{{base_url}}/products/6", "Remove a product (simulated)."),
  req("user-carts", "carts", "GET", "User carts", "{{base_url}}/carts/user/2", "Carts that belong to a user."),
  req("list-carts", "carts", "GET", "List carts", "{{base_url}}/carts", "Recent carts.", {
    params: [kv("limit", "3", "Max items returned")],
  }),
  req("get-user", "carts", "GET", "Get user", "{{base_url}}/users/1", "Fetch a user's profile."),
  req("login", "auth", "POST", "Login", "{{base_url}}/auth/login", "Returns a JWT token for a test user.", {
    body: json({ username: "mor_2314", password: "83r5^_" }),
  }),
];

export const seedEnvironments = (): Environment[] => [
  {
    id: "sandbox",
    name: "Sandbox",
    variables: [
      kv("base_url", "https://fakestoreapi.com", "Base URL"),
      { ...kv("token", "", "Paste the token returned by Login"), secret: true },
    ],
  },
  {
    id: "prod",
    name: "Production",
    variables: [
      kv("base_url", "https://fakestoreapi.com", "Base URL"),
      { ...kv("token", "", "Paste the token returned by Login"), secret: true },
    ],
  },
];
