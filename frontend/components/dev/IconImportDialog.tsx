"use client";

import { useEffect, useRef, useState } from "react";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochButton } from "@/components/KoochButton";
import { KoochCheckbox, KoochField, KoochInput, KoochSelect, KoochTextarea } from "@/components/KoochFormControls";
import { koochIconRegistry } from "@/components/KoochIcon";
import { KoochSvgIcon, type KoochSvgIconSize } from "@/components/KoochSvgIcon";
import type { IconImportChoice, IconImportEntry, IconImportReview, IconImportResult } from "@/scripts/icon-import-server.mjs";
import { categoryLabels, sizes } from "./icon-gallery-options";

const statusLabels = { new: "فایل جدید", reuse: "استفاده از فایل موجود؛ نام تازه لازم است", invalid: "SVG نامعتبر", "filename-conflict": "تعارض نام فایل؛ قابل واردکردن نیست" };
const toChoice = ({ source, name, category, usage, mirrorInRtl, licenseReview, approved }: IconImportEntry): IconImportChoice =>
  ({ source, name, category, usage, mirrorInRtl, licenseReview, approved });

function encodeFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("خواندن فایل ممکن نیست."));
    reader.readAsDataURL(file);
  });
}

async function request<T>(body: object): Promise<T> {
  const response = await fetch("/dev/icons/import", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Kooch-Icon-Import": "1" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? "عملیات انجام نشد؛ اتصال و دسترسی محلی را بررسی کنید.");
  return data as T;
}

export function IconImportDialog({ open, onOpenChange, onImported, dark = false }: {
  open: boolean; onOpenChange: (open: boolean) => void; onImported: () => void; dark?: boolean;
}) {
  const [review, setReview] = useState<IconImportReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<IconImportChoice[] | null>(null);
  const pending = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    if (!open) { generation.current++; setReview(null); setConfirmation(null); setError(""); setBusy(false); }
  }, [open]);
  useEffect(() => () => { generation.current++; }, []);

  const selected = review?.entries.filter(entry => entry.approved) ?? [];
  const nameConflict = (entry: IconImportEntry) => Object.keys(koochIconRegistry).some(name => name.toLowerCase() === entry.name.toLowerCase()) ||
    selected.some(other => other !== entry && other.name.toLowerCase() === entry.name.toLowerCase());
  const ready = selected.length > 0 && selected.every(entry => ["new", "reuse"].includes(entry.status) &&
    entry.name.trim() && entry.usage.trim() && entry.licenseReview.trim() && !nameConflict(entry));

  async function stage(files: FileList | null) {
    if (!files?.length || pending.current) return;
    setError(""); setReview(null); setConfirmation(null);
    const batch = Array.from(files);
    if (batch.length > 8 || batch.some(file => !file.size || file.size > 256 * 1024)) {
      setError("حداکثر ۸ فایل غیرخالی، هرکدام تا ۲۵۶ کیلوبایت انتخاب کنید."); return;
    }
    pending.current = true; setBusy(true); const current = ++generation.current;
    try {
      const inputs = await Promise.all(batch.map(async file => ({ filename: file.name, base64: await encodeFile(file) })));
      const result = await request<IconImportReview>({ action: "stage", files: inputs });
      if (generation.current === current) setReview(result);
    } catch (failure) { if (generation.current === current) setError(failure instanceof Error ? failure.message : "بارگذاری انجام نشد."); }
    finally { pending.current = false; if (generation.current === current) setBusy(false); }
  }

  function edit(source: string, change: Partial<IconImportChoice>) {
    setReview(previous => previous && ({ ...previous, entries: previous.entries.map(entry => entry.source === source ? { ...entry, ...change } : entry) }));
    setError("");
  }

  async function apply() {
    if (!review || !confirmation || pending.current) return;
    pending.current = true; setBusy(true); setError(""); const current = ++generation.current;
    try {
      await request<IconImportResult>({ action: "apply", sessionId: review.sessionId, entries: confirmation, confirmed: true });
      if (generation.current === current) { onOpenChange(false); onImported(); }
    } catch (failure) { if (generation.current === current) setError(failure instanceof Error ? failure.message : "واردکردن انجام نشد."); }
    finally { pending.current = false; if (generation.current === current) setBusy(false); }
  }

  return <KoochDialog open={open} onOpenChange={value => { if (!pending.current) onOpenChange(value); }} size="lg"
    title={confirmation ? "تأیید واردکردن آیکون‌ها" : "افزودن آیکون"} rootClassName={dark ? "dark" : ""} closeDisabled={busy}
    footer={<div className="flex flex-wrap justify-end gap-2">
      <KoochButton type="button" variant="outline" disabled={busy} onClick={() => confirmation ? setConfirmation(null) : onOpenChange(false)}>{confirmation ? "بازگشت به بررسی" : "انصراف"}</KoochButton>
      <KoochButton type="button" loading={busy} disabled={busy || !ready} onClick={() => confirmation ? void apply() : setConfirmation(selected.map(toChoice))}>
        {confirmation ? "تأیید و واردکردن" : "بررسی نهایی"}
      </KoochButton>
    </div>}>
    <div className="grid min-w-0 gap-4 text-sm">
      <p className="text-muted-foreground">فقط توسعهٔ محلی؛ فایل‌ها ابتدا اعتبارسنجی می‌شوند. فایل و نگاشت موجود جایگزین نمی‌شود. مسئولیت بررسی مجوز استفاده با تأییدکننده است.</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {confirmation ? <div className="grid gap-3">
        <p>نام‌ها، کاربرد و مجوز {confirmation.length.toLocaleString("fa-IR")} آیکون بررسی شده است. با تأیید، فایل‌های مجاز، رجیستری و مستندات به‌روزرسانی می‌شوند.</p>
        <ul className="list-inside list-disc">{confirmation.map(entry => <li key={entry.source}><bdi>{entry.name}</bdi> — <bdi>{entry.source}</bdi></li>)}</ul>
        <p className="text-muted-foreground">در صورت تغییر فایل‌ها، طرح رد می‌شود و بارگذاری و بررسی دوباره لازم است.</p>
      </div> : <>
        <KoochField label="فایل‌های SVG" helperText="۱ تا ۸ فایل، هرکدام حداکثر ۲۵۶ کیلوبایت؛ نام انگلیسی کوچک با خط تیره.">
          <KoochInput type="file" multiple accept=".svg,image/svg+xml" disabled={busy} onChange={event => { void stage(event.target.files); event.target.value = ""; }} />
        </KoochField>
        {busy && <p role="status">در حال اعتبارسنجی و آماده‌سازی طرح…</p>}
        {review?.entries.map(entry => <section key={entry.source} aria-label={`بررسی ${entry.source}`} className="grid min-w-0 gap-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><bdi className="break-all font-medium">{entry.source}</bdi><span className={entry.status === "invalid" || entry.status === "filename-conflict" ? "text-destructive" : "text-muted-foreground"}>{statusLabels[entry.status]}</span></div>
          {entry.error && <p role="alert" dir="auto" className="break-words text-destructive">{entry.error}</p>}
          {entry.preview && <div aria-label={`پیش‌نمایش معتبر ${entry.source}`} className="flex flex-wrap items-end gap-5 rounded-lg bg-muted p-3 text-primary">
            {(Object.entries(sizes) as [KoochSvgIconSize, number][]).map(([size, pixels]) => <div key={size} className="grid justify-items-center gap-2">
              <KoochSvgIcon src={entry.preview!} size={size} mirrorInRtl={entry.mirrorInRtl} /><span className="text-xs text-muted-foreground">{pixels.toLocaleString("fa-IR")}</span>
            </div>)}
          </div>}
          {entry.warnings.length > 0 && <p className="text-warning" dir="auto">اطلاعات مجوز یا سازگاری نیازمند بررسی: {entry.warnings.join("؛ ")}</p>}
          {entry.matches.length > 0 && <p className="break-all text-muted-foreground">فایل یکسان یا هم‌هندسهٔ موجود: {entry.matches.join("، ")}</p>}
          {entry.duplicates.length > 0 && <p className="break-all text-warning">تکرار بین فایل‌های بارگذاری‌شده: {entry.duplicates.join("، ")}؛ فقط یک مورد را تأیید کنید.</p>}
          {entry.nameConflicts.length > 0 && <p className="break-all text-destructive">تعارض نام پیشنهادی: {entry.nameConflicts.join("، ")}</p>}
          {["new", "reuse"].includes(entry.status) && <>
            <div className="grid gap-3 sm:grid-cols-2">
              <KoochField label={`نام معنایی ${entry.source}`} required error={nameConflict(entry) ? "نام معنایی تکراری است؛ یک نام تازه انتخاب کنید." : undefined}>
                <KoochInput dir="ltr" value={entry.name} maxLength={64} disabled={busy} onChange={event => edit(entry.source, { name: event.target.value })} />
              </KoochField>
              <KoochField label={`دسته‌بندی ${entry.source}`}><KoochSelect value={entry.category} disabled={busy} onChange={event => edit(entry.source, { category: event.target.value as IconImportChoice["category"] })}>
                {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </KoochSelect></KoochField>
              <KoochField label={`کاربرد ${entry.source}`} required><KoochTextarea rows={2} maxLength={500} value={entry.usage} disabled={busy} onChange={event => edit(entry.source, { usage: event.target.value })} /></KoochField>
              <KoochField label={`بررسی مجوز ${entry.source}`} required helperText="منبع، نوع مجوز و نتیجهٔ بررسی مجازبودن استفاده را ثبت کنید."><KoochTextarea rows={2} maxLength={2000} value={entry.licenseReview} disabled={busy} onChange={event => edit(entry.source, { licenseReview: event.target.value })} /></KoochField>
            </div>
            <KoochCheckbox label={`آینه‌سازی در RTL — ${entry.source}`} checked={entry.mirrorInRtl} disabled={busy} onChange={event => edit(entry.source, { mirrorInRtl: event.target.checked })} />
            <KoochCheckbox label={`تأیید این آیکون — ${entry.source}`} checked={entry.approved} disabled={busy} onChange={event => edit(entry.source, { approved: event.target.checked })} />
          </>}
        </section>)}
      </>}
    </div>
  </KoochDialog>;
}
