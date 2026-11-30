"use client";

import { useState } from "react";
import { KoochButton } from "@/components/KoochButton";

export function validPaymentLinkUrl(value: string): string | null {
  try {
    const local = value.startsWith("/") && !value.startsWith("//") && !value.includes("\\");
    const url = new URL(local ? `https://relative.invalid${value}` : value);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password ? value : null;
  } catch { return null; }
}

// Shared by the existing header and the order-link result; copies the exact saved URL.
export function ReservationPaymentLinkValue({ url }: { url: string }) {
  const [copying, setCopying] = useState(false);
  const [feedback, setFeedback] = useState<{ url: string; message: string } | null>(null);
  if (!validPaymentLinkUrl(url)) return null;
  async function copy() {
    if (copying) return;
    setCopying(true);
    try { await navigator.clipboard.writeText(url); setFeedback({ url, message: "لینک کپی شد." }); }
    catch { setFeedback({ url, message: "کپی انجام نشد؛ لینک را دستی کپی کنید." }); }
    finally { setCopying(false); }
  }
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <a className="min-w-0 flex-1 break-all text-primary underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" dir="ltr" href={url}>{url}</a>
    <KoochButton type="button" size="sm" variant="outline" loading={copying} onClick={() => void copy()}>کپی لینک</KoochButton>
    {feedback?.url === url && <span role="status">{feedback.message}</span>}
  </div>;
}
