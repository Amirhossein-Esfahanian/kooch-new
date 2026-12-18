"use client";

import { useEffect, useRef, useState } from "react";
import { KoochButton } from "@/components/KoochButton";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochSvgIcon } from "@/components/KoochSvgIcon";
import type { IconEditChoice, IconEditReview, IconMetadata } from "@/scripts/icon-import-server.mjs";
import { IconMetadataFields } from "./IconMetadataFields";
import { iconRequest } from "./icon-import-client";
import { categoryLabels } from "./icon-gallery-options";

const fields: [keyof IconEditChoice, string][] = [["name", "نام معنایی"], ["category", "دسته‌بندی"], ["usage", "کاربرد"], ["mirrorInRtl", "آینه‌سازی در RTL"], ["licenseReview", "بررسی مجوز"]];
const display = (metadata: IconMetadata, field: keyof IconEditChoice) => field === "category" ? categoryLabels[metadata.category] : field === "mirrorInRtl" ? metadata.mirrorInRtl ? "فعال" : "غیرفعال" : metadata[field] || "ثبت نشده";

export function IconEditDialog({ name, onClose, onSaved, dark = false }: { name: string | null; onClose: () => void; onSaved: () => void; dark?: boolean }) {
  const [loaded, setLoaded] = useState<{ metadata: IconMetadata; preview: string } | null>(null);
  const [choice, setChoice] = useState<IconEditChoice | null>(null);
  const [review, setReview] = useState<IconEditReview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false), generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current, controller = new AbortController();
    setLoaded(null); setChoice(null); setReview(null); setError(""); setBusy(false);
    if (name) {
      void iconRequest<{ metadata: IconMetadata; preview: string }>({ action: "metadata", name }, controller.signal).then(result => {
        if (generation.current !== current) return;
        setLoaded(result);
        const { src: _src, ...editable } = result.metadata; setChoice(editable);
      }).catch(failure => { if (!controller.signal.aborted && generation.current === current) setError(failure instanceof Error ? failure.message : "اطلاعات دریافت نشد."); });
    }
    return () => { controller.abort(); generation.current++; };
  }, [name]);

  async function act() {
    if (!name || !choice || pending.current) return;
    pending.current = true; setBusy(true); setError(""); const current = generation.current;
    try {
      if (review) {
        if (review.blockers.length) return;
        await iconRequest({ action: "applyEdit", sessionId: review.sessionId, reviewHash: review.reviewHash, confirmed: true });
        if (generation.current === current) { onSaved(); onClose(); }
      } else {
        const result = await iconRequest<IconEditReview>({ action: "stageEdit", originalName: name, choice });
        if (generation.current === current) setReview(result);
      }
    } catch (failure) { if (generation.current === current) setError(failure instanceof Error ? failure.message : "ویرایش انجام نشد."); }
    finally { pending.current = false; if (generation.current === current) setBusy(false); }
  }
  const ready = Boolean(choice?.name.trim() && choice.usage.trim() && choice.licenseReview.trim());
  return <KoochDialog open={name !== null} onOpenChange={open => { if (!open && !pending.current) onClose(); }} closeDisabled={busy} size="lg" rootClassName={dark ? "dark" : ""}
    title={review ? "تأیید تغییرات آیکون" : `ویرایش آیکون ${name ?? ""}`}
    footer={<div className="flex flex-wrap gap-2">
      <KoochButton type="button" variant="outline" disabled={busy} onClick={() => review ? setReview(null) : onClose()}>{review ? "بازگشت به ویرایش" : "انصراف"}</KoochButton>
      <KoochButton type="button" loading={busy} disabled={busy || !ready || Boolean(review?.blockers.length)} onClick={() => void act()}>{review ? "تأیید و اعمال" : "بررسی تغییرات"}</KoochButton>
    </div>}>
    <div className="grid min-w-0 gap-4 text-sm">
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!loaded && !error && <p role="status">در حال دریافت اطلاعات آیکون…</p>}
      {loaded && choice && <>
        <p className="text-muted-foreground">فایل SVG و هندسه تغییر نمی‌کند: <bdi>{loaded.metadata.src}</bdi></p>
        {!review && <IconMetadataFields value={choice} suffix={name!} disabled={busy} onChange={change => { setChoice(previous => previous && ({ ...previous, ...change })); setError(""); }} />}
        <div dir="rtl" aria-label="پیش‌نمایش تغییر جهت در RTL" className="flex gap-6 border-y border-border py-3 text-primary">
          <div className="grid justify-items-center gap-2"><span className="text-xs text-muted-foreground">قبل در RTL</span><KoochSvgIcon src={loaded.preview} size="xl" mirrorInRtl={review?.before.mirrorInRtl ?? loaded.metadata.mirrorInRtl} /></div>
          <div className="grid justify-items-center gap-2"><span className="text-xs text-muted-foreground">بعد در RTL</span><KoochSvgIcon src={loaded.preview} size="xl" mirrorInRtl={review?.after.mirrorInRtl ?? choice.mirrorInRtl} /></div>
        </div>
      </>}
      {review && <>
        <section aria-label="مقایسهٔ قبل و بعد" className="grid gap-2">
          <div className="grid grid-cols-3 gap-3 text-xs text-muted-foreground"><span>مشخصه</span><span>قبل</span><span>بعد</span></div>
          {fields.map(([field, label]) => <div key={field} className="grid grid-cols-3 gap-3 border-t border-border pt-2"><span className="text-muted-foreground">{label}</span><bdi className="break-words">{display(review.before, field)}</bdi><bdi className="break-words">{display(review.after, field)}</bdi></div>)}
        </section>
        <section aria-label="فایل‌های تحت تأثیر" className="grid gap-2"><h3 className="font-medium">فایل‌های تحت تأثیر</h3>
          <ul className="grid gap-1 text-xs">{review.affectedFiles.map(file => <li key={file}><bdi className="break-all">{file}</bdi></li>)}</ul>
        </section>
        {review.references.length > 0 && <section aria-label="ارجاع‌های شناسایی‌شده" className="grid gap-2"><h3 className="font-medium">ارجاع‌های شناسایی‌شده</h3>
          <ul className="grid max-h-48 gap-2 overflow-y-auto text-xs">{review.references.map((reference, index) => <li key={index}><bdi className="break-all">{reference.file}:{reference.line}</bdi> — {reference.kind === "unchanged asset path" ? "مسیر فایل ثابت می‌ماند" : "ارجاع قابل اصلاح"}<code dir="ltr" className="block break-all text-muted-foreground">{reference.text}</code></li>)}</ul>
        </section>}
        {review.blockers.length > 0 && <section aria-label="موانع تغییر نام" className="grid gap-2 text-destructive"><p role="alert">تغییر نام ایمن نیست؛ ابتدا ارجاع‌های زیر را دستی روشن کنید و دوباره بررسی کنید.</p>
          <ul className="grid max-h-48 gap-2 overflow-y-auto text-xs">{review.blockers.map((blocker, index) => <li key={index}><bdi className="break-all">{blocker.file}:{blocker.line}</bdi> — {blocker.reason}</li>)}</ul>
        </section>}
        <p className="text-xs text-muted-foreground">تأیید، فقط همین طرح و ارجاع‌های مشخص‌شده را اعمال می‌کند. تغییر فایل‌ها نیازمند بررسی دوباره است.</p>
      </>}
    </div>
  </KoochDialog>;
}
