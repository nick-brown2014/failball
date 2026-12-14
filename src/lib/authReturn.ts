export function safeAuthReturn(value: string | null): string {
  const origin = "https://failball.invalid";
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\s\u0000-\u001f\u007f]/.test(value)) {
    return "/dashboard";
  }

  const url = new URL(value, origin);
  return url.origin === origin && !url.pathname.startsWith("//") ? value : "/dashboard";
}
