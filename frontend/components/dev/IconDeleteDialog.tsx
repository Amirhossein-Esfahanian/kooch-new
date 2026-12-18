"use client";

import { useEffect, useRef, useState } from "react";
import { KoochDialog } from "@/components/KoochDialog";
import { KoochConfirmDialog } from "@/components/KoochConfirmDialog";
import { KoochButton } from "@/components/KoochButton";
import type { IconDeletionReview } from "@/scripts/icon-import-server.mjs";
import { iconRequest } from "./icon-import-client";

export function IconDeleteDialog({ name, onClose, onChanged, dark = false }: { name: string | null; onClose: () => void; onChanged: () => void; dark?: boolean }) {
  const [review, setReview] = useState<IconDeletionReview | null>(null);
  const [semanticSession, setSemanticSession] = useState<string | null>(null), [assetDeleted, setAssetDeleted] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [confirm, setConfirm] = useState(false);
  const generation = useRef(0), pending = useRef(false);
  useEffect(() => {
    const current = ++generation.current, controller = new AbortController();
    setReview(null); setSemanticSession(null); setAssetDeleted(false); setError(""); setConfirm(false); setBusy(Boolean(name));
    if (name) void iconRequest<IconDeletionReview>({ action: "stageDeletion", name }, controller.signal).then(result => {
      if (current === generation.current) setReview(result);
    }).catch(failure => { if (!controller.signal.aborted && current === generation.current) setError(failure instanceof Error ? failure.message : "بررسی وابستگی‌ها ممکن نیست."); })
      .finally(() => { if (current === generation.current) setBusy(false); });
    return () => { controller.abort(); generation.current++; };
  }, [name]);

  async function act(prepareAsset = false) {
    if (!review || pending.current || (prepareAsset ? !semanticSession : review.blockers.length > 0)) return;
    pending.current = true; setBusy(true); setError(""); const current = generation.current;
    try {
      if (prepareAsset) {
        const result = await iconRequest<IconDeletionReview>({ action: "stageAssetDeletion", sessionId: semanticSession });
        if (current === generation.current) { setReview(result); setConfirm(false); }
      } else {
        await iconRequest({ action: "applyDeletion", sessionId: review.sessionId, reviewHash: review.reviewHash, confirmed: true });
        if (current === generation.current) {
          if (review.kind === "deleteSemantic") setSemanticSession(review.sessionId); else setAssetDeleted(true);
          setConfirm(false); onChanged();
        }
      }
    } catch (failure) { if (current === generation.current) setError(failure instanceof Error ? failure.message : "حذف انجام نشد؛ دوباره بررسی کنید."); }
    finally { pending.current = false; if (current === generation.current) setBusy(false); }
  }
  const semanticDone = Boolean(semanticSession) && review?.kind === "deleteSemantic";
  const canApply = review && !review.blockers.length && !semanticDone && !assetDeleted;
  return <>
    <KoochDialog open={name !== null} onOpenChange={open => { if (!open && !busy) onClose(); }} closeDisabled={busy} size="md" rootClassName={dark ? "dark" : ""}
      title={`بررسی حذف آیکون ${name ?? ""}`}
      footer={<div className="flex flex-wrap gap-2">
        <KoochButton type="button" variant="outline" disabled={busy} onClick={onClose}>بستن</KoochButton>
        {semanticDone && <KoochButton type="button" variant="outline" disabled={busy} onClick={() => void act(true)}>بررسی جداگانهٔ حذف فایل SVG</KoochButton>}
        {!semanticDone && !assetDeleted && <KoochButton type="button" variant="destructive" disabled={busy || !canApply} onClick={() => setConfirm(true)}>{review?.kind === "deleteAsset" ? "حذف فایل SVG" : "حذف نام از رجیستری"}</KoochButton>}
      </div>}>
      <div className="grid min-w-0 gap-4 text-sm">
        {busy && <p role="status">در حال بررسی یا اعمال عملیات…</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {semanticDone && <p role="status">نام معنایی حذف شد؛ فایل SVG حفظ شده است. حذف فایل اختیاری و نیازمند بررسی و تأیید جداگانه است.</p>}
        {assetDeleted && <p role="status">فایل SVG پس از بررسی وابستگی‌ها و تأیید جداگانه حذف شد.</p>}
        {review && <>
          <p className="text-muted-foreground">{review.kind === "deleteSemantic" ? "این عملیات فقط نام معنایی و سطر مستندات آن را حذف می‌کند؛ فایل SVG دست‌نخورده می‌ماند." : "حذف فیزیکی فایل برگشت خودکار ندارد. وجود هر ارجاع یا ابهام حل‌نشده مانع حذف است."}</p>
          <bdi className="break-all text-xs text-muted-foreground">{review.src}</bdi>
          <section aria-label="ارجاع‌های شناسایی‌شده" className="grid gap-2">
            <h3 className="font-medium">ارجاع‌های شناسایی‌شده</h3>
            <ul className="grid max-h-40 gap-2 overflow-y-auto text-xs">{review.references.map((item, index) => <li key={index}><bdi>{item.file}:{item.line}</bdi> — {item.kind === "unchanged asset path" ? review.kind === "deleteSemantic" ? "مسیر فایل؛ با حذف نام حفظ می‌شود" : "وابستگی به فایل" : "وابستگی به نام معنایی"}<code dir="ltr" className="block break-all text-muted-foreground">{item.text}</code></li>)}</ul>
            {!review.references.length && <p className="text-xs text-muted-foreground">ارجاعی در محدودهٔ بررسی شناسایی نشد.</p>}
          </section>
          <section aria-label="دارایی مشترک" className="grid gap-2"><h3 className="font-medium">نگاشت‌های مشترک</h3><p className="break-words text-xs text-muted-foreground">{review.sharedAssets.join("، ") || "نگاشت مشترکی شناسایی نشد."}</p></section>
          <section aria-label="وابستگی تاریخچه" className="grid gap-2"><h3 className="font-medium">وابستگی تاریخچهٔ جایگزینی</h3>
            {review.historyDependencies.length ? <ul className="grid max-h-32 gap-2 overflow-y-auto text-xs">{review.historyDependencies.map(item => <li key={item.operationId}><bdi>{item.name} — {item.operationId}</bdi></li>)}</ul> : <p className="text-xs text-muted-foreground">وابستگی ثبت‌شده‌ای وجود ندارد.</p>}
          </section>
          {review.blockers.length > 0 && <section aria-label="موانع حذف" className="grid gap-2 text-destructive"><h3 className="font-medium">حذف مجاز نیست</h3><ul className="grid max-h-40 gap-2 overflow-y-auto text-xs">{review.blockers.map((item, index) => <li key={index}>{item.file && <bdi>{item.file}:{item.line} — </bdi>}{item.reason}</li>)}</ul></section>}
        </>}
      </div>
    </KoochDialog>
    <KoochConfirmDialog open={confirm && name !== null} onOpenChange={setConfirm} variant="destructive" loading={busy} disabled={!canApply} className={dark ? "dark" : ""}
      title={review?.kind === "deleteAsset" ? "فایل SVG حذف شود؟" : "نام معنایی حذف شود؟"}
      description={review?.kind === "deleteAsset" ? `حذف فیزیکی ${review.src} را تأیید می‌کنید؟ این عملیات فایل را از دیسک حذف می‌کند.` : `حذف ${name} از رجیستری و مستندات را تأیید می‌کنید؟ فایل SVG حفظ می‌شود.`}
      confirmText="تأیید حذف" cancelText="انصراف" onConfirm={() => act()} />
  </>;
}
