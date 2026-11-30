import type { Settings } from "./types";

export const credentials = (base: string) => {
  try {
    return JSON.parse(sessionStorage.getItem(`moko-auth|${base}`) || "{}") as {
      gateway?: string;
      bika?: string;
    };
  } catch {
    return {};
  }
};
export const saveCredentials = (
  base: string,
  value: { gateway?: string; bika?: string },
) => sessionStorage.setItem(`moko-auth|${base}`, JSON.stringify(value));
export const endpoint = (s: Settings, path: string) => `${s.base}${path}`;
export function headers(s: Settings) {
  const auth = credentials(s.base);
  return {
    ...(auth.gateway ? { Authorization: `Bearer ${auth.gateway}` } : {}),
    ...(auth.bika ? { "X-Bika-Token": auth.bika } : {}),
  };
}
export async function api<T>(
  s: Settings,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(endpoint(s, path), {
    ...options,
    headers: { ...headers(s), ...options.headers },
    signal: options.signal ?? AbortSignal.timeout(90000),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(
      typeof body.detail === "string"
        ? body.detail
        : `请求失败 (${response.status})`,
    );
  }
  return response.json();
}
export async function asset(s: Settings, path: string, signal?: AbortSignal) {
  const response = await fetch(endpoint(s, path), {
    headers: headers(s),
    signal: signal ?? AbortSignal.timeout(45000),
  });
  if (!response.ok) throw new Error(`图片加载失败 (${response.status})`);
  return response.blob();
}
export function normalizeBase(value: string): string {
  if (!value.trim()) return "";
  const url = new URL(value.trim());
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  )
    throw new Error("请输入网关根地址，例如 https://reader.example.com");
  return url.origin;
}
