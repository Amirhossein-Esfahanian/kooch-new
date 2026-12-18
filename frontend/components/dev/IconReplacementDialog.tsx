"use client";

import { useEffect, useRef, useState } from "react";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochButton } from "@/components/KoochButton";
import { KoochCheckbox, KoochField, KoochInput, KoochSelect, KoochTextarea } from "@/components/KoochFormControls";
import { KoochSvgIcon, type KoochSvgIconSize } from "@/components/KoochSvgIcon";
import type { IconAssetReview, IconReplacementInfo } from "@/scripts/icon-import-server.mjs";
import { iconRequest, encodeIconFile } from "./icon-import-client";
import { previewColors, sizes } from "./icon-gallery-options";

export function IconReplacementDialog({ name, onClose, onSaved, dark = false }: { name: string | null; onClose: () => void; onSaved: () => void; dark?: boolean }) {
  const [info, setInfo] = useState<IconReplacementInfo | null>(null), [review, setReview] = useState<IconAssetReview | null>(null);
  const [file, setFile] = useState<File | null>(null), [license, setLicense] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [confirmed, setConfirmed] = useState(false);
  const [theme, setTheme] = useState(dark ? "dark" : "light"), [direction, setDirection] = useState("rtl");
  const [color, setColor] = useState<keyof typeof previewColors>("primary");
  const generation = useRef(0), pending = useRef(false);
  useEffect(() => {
    const current = ++generation.current, controller = new AbortController();
    setInfo(null); setReview(null); setFile(null); setLicense(""); setError(""); setConfirmed(false); setBusy(false); setTheme(dark ? "dark" : "light");
    if (name) void iconRequest<IconReplacementInfo>({ action: "replacementInfo", name }, controller.signal).then(result => {
      if (current === generation.current) setInfo(result);
    }).catch(failure => { if (!controller.signal.aborted && current === generation.current) setError(failure instanceof Error ? failure.message : "اطلاعات دریافت نشد."); });
    return () => { controller.abort(); generation.current++; };
  }, [name, dark]);

  async function act(rollback = false) {
    if (!name || pending.current || !info) return;
    pending.current = true; setBusy(true); setError(""); const current = generation.current;
    try {
      if (review) {
        if (!confirmed || review.noChange) return;
        await iconRequest({ action: "applyAsset", sessionId: review.sessionId, reviewHash: review.reviewHash, confirmed: true });
        if (current === generation.current) { onSaved(); onClose(); }
      } else {
        if (!rollback && (!file || !license.trim())) return;
        const request = rollback ? { action: "stageRollback", name } : { action: "stageReplacement", name, file: { filename: file!.name, base64: await encodeIconFile(file!) }, licenseReview: license };
        const result = await iconRequest<IconAssetReview>(request);
        if (current === generation.current) { setReview(result); setConfirmed(false); }
      }
    } catch (failure) { if (current === generation.current) setError(failure instanceof Error ? failure.message : "عملیات انجام نشد."); }
    finally { pending.current = false; if (current === generation.current) setBusy(false); }
  }
  const close = () => { if (!pending.current) onClose(); };
  return <KoochDialog open={name !== null} onOpenChange={open => { if (!open) close(); }} closeDisabled={busy} size="lg" rootClassName={theme === "dark" ? "dark" : ""}
    title={review?.kind === "rollback" ? "تأیید بازگردانی فایل آیکون" : `جایگزینی فایل آیکون ${name ?? ""}`}
    footer={<div className="flex flex-wrap gap-2">
      <KoochButton type="button" variant="outline" disabled={busy} onClick={() => review ? (setReview(null), setConfirmed(false)) : close()}>{review ? "بازگشت به بررسی" : "انصراف"}</KoochButton>
      <KoochButton type="button" loading={busy} disabled={busy || !info || (review ? !confirmed || review.noChange : !file || !license.trim())} onClick={() => void act()}>{review ? "تأیید و اعمال" : "بررسی جایگزینی"}</KoochButton>
    </div>}>
    <div className="grid min-w-0 gap-4 text-sm">
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!info && !error && <p role="status">در حال دریافت اطلاعات فایل…</p>}
      {info && <>
        <p className="text-muted-foreground">فقط نگاشت <bdi>{name}</bdi> تغییر می‌کند؛ نام، متادیتا، جهت و ارجاع‌های مؤلفه ثابت می‌مانند. هیچ SVG قبلی حذف یا بازنویسی نمی‌شود.</p>
        {info.assetLicenseReview && <p className="text-xs text-muted-foreground">بررسی مجوز فایل فعلی: {info.assetLicenseReview}</p>}
        {!review && <>
          {info.rollbackAvailable && <KoochButton type="button" variant="outline" className="w-fit" disabled={busy} onClick={() => void act(true)}>بررسی بازگردانی فایل قبلی</KoochButton>}
          <KoochField label="فایل SVG جایگزین" helperText="یک فایل معتبر تا ۲۵۶ کیلوبایت؛ فایل قبلی حفظ می‌شود.">
            <KoochInput type="file" accept=".svg,image/svg+xml" disabled={busy} onChange={event => {
              const next = event.target.files?.[0] ?? null; event.target.value = ""; setError("");
              if (next && (!next.size || next.size > 256 * 1024)) { setFile(null); setError("فایل باید غیرخالی و حداکثر ۲۵۶ کیلوبایت باشد."); } else setFile(next);
            }} />
          </KoochField>
          {file && <p dir="ltr" className="break-all text-xs text-muted-foreground">{file.name}</p>}
          <KoochField label="بررسی مجوز فایل جایگزین" required helperText="منبع، مجوز و حق استفاده را بررسی کنید؛ این یادداشت به عملیات تعلق دارد، نه فایل قبلی.">
            <KoochTextarea rows={2} maxLength={2000} value={license} disabled={busy} onChange={event => setLicense(event.target.value)} />
          </KoochField>
        </>}
        <div className="grid gap-3 sm:grid-cols-3">
          <KoochField label="رنگ مقایسه"><KoochSelect value={color} onChange={event => setColor(event.target.value as keyof typeof previewColors)}>{Object.entries(previewColors).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}</KoochSelect></KoochField>
          <KoochField label="پوستهٔ مقایسه"><KoochSelect value={theme} onChange={event => setTheme(event.target.value)}><option value="light">روشن</option><option value="dark">تیره</option></KoochSelect></KoochField>
          <KoochField label="جهت مقایسه"><KoochSelect value={direction} onChange={event => setDirection(event.target.value)}><option value="rtl">RTL</option><option value="ltr">LTR</option></KoochSelect></KoochField>
        </div>
        <section aria-label="مقایسهٔ فایل‌ها" dir={direction} className="grid min-w-0 grid-cols-2 gap-3 rounded-lg border border-border bg-background p-3">
          {[{ title: "فایل فعلی", src: review?.beforePreview ?? info.preview, path: review?.before.src ?? info.metadata.src }, { title: review?.kind === "rollback" ? "فایل پیشین" : "فایل جایگزین", src: review?.afterPreview, path: review?.after.src }].map(item => <div key={item.title} aria-label={item.title} className="grid min-w-0 content-start gap-3">
            <h3 className="font-medium">{item.title}</h3><bdi className="break-all text-xs text-muted-foreground">{item.path ?? "پس از اعتبارسنجی نمایش داده می‌شود."}</bdi>
            {item.src && <div className={`flex flex-wrap items-end gap-3 ${previewColors[color].className}`}>
              {(Object.entries(sizes) as [KoochSvgIconSize, number][]).map(([size, pixels]) => <div key={size} className="grid justify-items-center gap-2"><KoochSvgIcon src={item.src!} size={size} mirrorInRtl={info.metadata.mirrorInRtl} /><span className="text-xs text-muted-foreground">{pixels.toLocaleString("fa-IR")}</span></div>)}
            </div>}
          </div>)}
        </section>
      </>}
      {review && <>
        {review.noChange && <p role="status">فایل با فایل فعلی یکسان است؛ تغییری لازم نیست.</p>}
        <p className="text-xs">بررسی مجوز عملیات: {review.licenseReview}</p>
        <section aria-label="دارایی مشترک" className="grid gap-2"><h3 className="font-medium">نگاشت‌های مشترکِ بدون تغییر</h3><p className="break-words text-muted-foreground">{review.sharedAssets.join("، ") || "نگاشت مشترکی شناسایی نشد."}</p></section>
        <section aria-label="کاربردهای شناسایی‌شده" className="grid gap-2"><h3 className="font-medium">کاربردهای شناسایی‌شده</h3>
          <ul className="grid max-h-40 gap-2 overflow-y-auto text-xs">{review.references.map((reference, index) => <li key={index}><bdi>{reference.file}:{reference.line}</bdi> — {reference.kind === "unchanged asset path" ? "مسیر مستقیم؛ فایل قبلی را نگه می‌دارد" : "کاربرد معنایی؛ ارجاع بازنویسی نمی‌شود"}<code dir="ltr" className="block break-all text-muted-foreground">{reference.text}</code></li>)}</ul>
          {!review.references.length && <p className="text-xs text-muted-foreground">ارجاع قابل تشخیصی در محدودهٔ بررسی یافت نشد.</p>}
        </section>
        {review.unresolved.length > 0 && <section aria-label="کاربردهای نامشخص" className="grid gap-2 text-warning"><p>کاربردهای پویا ممکن است کامل قابل تشخیص نباشند؛ اثر تغییر نگاشت را بررسی کنید.</p><ul className="grid max-h-32 gap-2 overflow-y-auto text-xs">{review.unresolved.map((item, index) => <li key={index}><bdi>{item.file}:{item.line}</bdi> — {item.reason}</li>)}</ul></section>}
        <KoochCheckbox label={review.kind === "rollback" ? "بازگردانی نگاشت قبلی را تأیید می‌کنم." : "مجوز و اثر جایگزینی را بررسی و تأیید می‌کنم."} checked={confirmed} disabled={busy || review.noChange} onChange={event => setConfirmed(event.target.checked)} />
      </>}
    </div>
  </KoochDialog>;
}
