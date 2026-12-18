export async function iconRequest<T>(body: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/dev/icons/import", {
    method: "POST", credentials: "same-origin", cache: "no-store", signal,
    headers: { "Content-Type": "application/json", "X-Kooch-Icon-Import": "1" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "عملیات انجام نشد؛ اتصال و دسترسی محلی را بررسی کنید.");
  return data as T;
}
